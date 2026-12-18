from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from ..database import get_db
from .. import models, schemas
from ..services import next_number
from ..emailer import send_rfq_email, SMTPNotConfigured

router = APIRouter(prefix="/api/quote-requests", tags=["purchasing"])


def rfq_out(rfq: models.QuoteRequest) -> schemas.RFQOut:
    out = schemas.RFQOut(
        id=rfq.id,
        rfq_number=rfq.rfq_number,
        vendor_id=rfq.vendor_id,
        vendor_name=rfq.vendor.name if rfq.vendor else None,
        status=rfq.status,
        note=rfq.note or "",
        due_date=rfq.due_date or "",
        created_at=rfq.created_at,
        sent_at=rfq.sent_at,
        responded_at=rfq.responded_at,
        lines=[],
    )
    for line in rfq.lines:
        out.lines.append(schemas.RFQLineOut(
            id=line.id,
            item_id=line.item_id,
            sku=line.item.sku if line.item else None,
            item_name=line.item.name if line.item else None,
            unit=line.item.unit if line.item else "ea",
            qty_requested=line.qty_requested,
            target_price=line.target_price or 0.0,
            quoted_price=line.quoted_price,
            lead_time_days=line.lead_time_days or 0,
            vendor_part_number=line.vendor_part_number or "",
            note=line.note or "",
        ))
    return out


def _validate_lines(db: Session, lines):
    if not lines:
        raise HTTPException(400, "A request for quote needs at least one line")
    for line in lines:
        if not (line.qty_requested > 0):
            raise HTTPException(400, "Every line needs a quantity greater than zero")
        if not db.query(models.Item).get(line.item_id):
            raise HTTPException(404, f"Item {line.item_id} not found")
        if line.quoted_price is not None and line.quoted_price < 0:
            raise HTTPException(400, "Quoted price cannot be negative")


def _add_lines(db: Session, rfq: models.QuoteRequest, lines):
    for line in lines:
        db.add(models.QuoteRequestLine(
            rfq_id=rfq.id,
            item_id=line.item_id,
            qty_requested=line.qty_requested,
            target_price=line.target_price or 0.0,
            quoted_price=line.quoted_price,
            lead_time_days=line.lead_time_days or 0,
            vendor_part_number=line.vendor_part_number or "",
            note=line.note or "",
        ))


@router.get("", response_model=list[schemas.RFQOut])
def list_rfqs(status: str = "", db: Session = Depends(get_db)):
    q = db.query(models.QuoteRequest)
    if status:
        q = q.filter(models.QuoteRequest.status == status)
    return [rfq_out(r) for r in q.order_by(models.QuoteRequest.id.desc()).all()]


@router.get("/{rfq_id}", response_model=schemas.RFQOut)
def get_rfq(rfq_id: int, db: Session = Depends(get_db)):
    rfq = db.query(models.QuoteRequest).get(rfq_id)
    if not rfq:
        raise HTTPException(404, "Request for quote not found")
    return rfq_out(rfq)


@router.post("", response_model=schemas.RFQOut, status_code=201)
def create_rfq(payload: schemas.RFQIn, db: Session = Depends(get_db)):
    vendor = db.query(models.Vendor).get(payload.vendor_id)
    if not vendor:
        raise HTTPException(404, "Vendor not found")
    _validate_lines(db, payload.lines)
    rfq = models.QuoteRequest(
        rfq_number=next_number(db, models.QuoteRequest, "rfq_number", "RFQ"),
        vendor_id=payload.vendor_id,
        status="draft",
        note=payload.note or "",
        due_date=payload.due_date or "",
    )
    db.add(rfq)
    db.flush()
    _add_lines(db, rfq, payload.lines)
    db.commit()
    db.refresh(rfq)
    return rfq_out(rfq)


@router.put("/{rfq_id}", response_model=schemas.RFQOut)
def update_rfq(rfq_id: int, payload: schemas.RFQUpdateIn, db: Session = Depends(get_db)):
    rfq = db.query(models.QuoteRequest).get(rfq_id)
    if not rfq:
        raise HTTPException(404, "Request for quote not found")
    if rfq.status == "closed":
        raise HTTPException(400, "Cannot edit a closed request for quote")
    if payload.vendor_id is not None:
        if not db.query(models.Vendor).get(payload.vendor_id):
            raise HTTPException(404, "Vendor not found")
        rfq.vendor_id = payload.vendor_id
    if payload.note is not None:
        rfq.note = payload.note
    if payload.due_date is not None:
        rfq.due_date = payload.due_date
    if payload.lines is not None:
        _validate_lines(db, payload.lines)
        rfq.lines = []
        db.flush()
        _add_lines(db, rfq, payload.lines)
    if payload.status is not None:
        if payload.status not in ("draft", "sent", "received", "closed", "cancelled"):
            raise HTTPException(400, f"Unknown status {payload.status}")
        rfq.status = payload.status
        if payload.status == "sent" and not rfq.sent_at:
            rfq.sent_at = datetime.utcnow()
        if payload.status == "received":
            rfq.responded_at = datetime.utcnow()

    # entering any quoted price marks the response as received
    effective_lines = payload.lines if payload.lines is not None else rfq.lines
    if any(l.quoted_price is not None for l in effective_lines):
        if rfq.status in ("draft", "sent"):
            rfq.status = "received"
        if not rfq.responded_at:
            rfq.responded_at = datetime.utcnow()

    db.commit()
    db.refresh(rfq)
    return rfq_out(rfq)


@router.post("/{rfq_id}/send", response_model=schemas.RFQOut)
def send_rfq(rfq_id: int, db: Session = Depends(get_db)):
    rfq = db.query(models.QuoteRequest).get(rfq_id)
    if not rfq:
        raise HTTPException(404, "Request for quote not found")
    if rfq.status == "closed":
        raise HTTPException(400, "This request for quote is closed")
    v = rfq.vendor
    if not v or not (v.email or "").strip():
        raise HTTPException(400, f"Vendor {v.name if v else ''} has no email address on file")
    lines = [
        {"sku": l.item.sku if l.item else "", "item_name": l.item.name if l.item else "",
         "qty": l.qty_requested, "unit": l.item.unit if l.item else "ea",
         "target_price": l.target_price or 0.0, "vendor_part_number": l.vendor_part_number or ""}
        for l in rfq.lines
    ]
    try:
        send_rfq_email(v.email.strip(), rfq.rfq_number, v.name, lines,
                       note=rfq.note or "", due_date=rfq.due_date or "")
    except SMTPNotConfigured as exc:
        raise HTTPException(400, str(exc))
    except Exception as exc:
        raise HTTPException(502, f"SMTP send failed: {exc}")
    rfq.status = "sent"
    rfq.sent_at = datetime.utcnow()
    db.commit()
    db.refresh(rfq)
    return rfq_out(rfq)


@router.post("/{rfq_id}/close", response_model=schemas.RFQOut)
def close_rfq(rfq_id: int, db: Session = Depends(get_db)):
    rfq = db.query(models.QuoteRequest).get(rfq_id)
    if not rfq:
        raise HTTPException(404, "Request for quote not found")
    rfq.status = "closed"
    db.commit()
    db.refresh(rfq)
    return rfq_out(rfq)


@router.post("/{rfq_id}/convert-to-po", response_model=schemas.POOut, status_code=201)
def convert_to_po(rfq_id: int, db: Session = Depends(get_db)):
    from .purchasing import po_out
    rfq = db.query(models.QuoteRequest).get(rfq_id)
    if not rfq:
        raise HTTPException(404, "Request for quote not found")
    quoted = [l for l in rfq.lines if l.quoted_price is not None and l.quoted_price > 0]
    if not quoted:
        raise HTTPException(400, "Enter at least one quoted price before converting to a purchase order")
    po = models.PurchaseOrder(
        po_number=next_number(db, models.PurchaseOrder, "po_number", "PO"),
        vendor_id=rfq.vendor_id,
        status="ordered",
        note=(rfq.note or "") or f"From quote request {rfq.rfq_number}",
        terms="Net 30",
    )
    db.add(po)
    db.flush()
    for line in quoted:
        db.add(models.PurchaseOrderLine(
            po_id=po.id, item_id=line.item_id,
            qty_ordered=line.qty_requested, unit_cost=line.quoted_price,
        ))
        part = db.query(models.VendorPart).filter(
            models.VendorPart.vendor_id == rfq.vendor_id,
            models.VendorPart.item_id == line.item_id,
        ).first()
        if part:
            if line.vendor_part_number:
                part.vendor_part_number = line.vendor_part_number
            if line.lead_time_days:
                part.lead_time_days = line.lead_time_days
            part.unit_cost = line.quoted_price
    rfq.status = "closed"
    db.commit()
    db.refresh(po)
    return po_out(po)
