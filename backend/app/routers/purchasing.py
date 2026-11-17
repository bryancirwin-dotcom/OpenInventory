from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from sqlalchemy.orm import Session
from ..database import get_db
from .. import models, schemas
from ..services import apply_stock, next_number
from ..pdf import generate_po_pdf
from ..emailer import send_po_email, SMTPNotConfigured

router = APIRouter(prefix="/api/purchase-orders", tags=["purchasing"])


def po_out(po: models.PurchaseOrder) -> schemas.POOut:
    out = schemas.POOut(
        id=po.id, po_number=po.po_number, vendor_id=po.vendor_id,
        vendor_name=po.vendor.name if po.vendor else None,
        status=po.status, note=po.note,
        terms=getattr(po, "terms", "Net 30") or "Net 30",
        required_date=getattr(po, "required_date", "") or "",
        promised_date=getattr(po, "promised_date", "") or "",
        created_at=po.created_at,
        lines=[], total=0.0,
    )
    for line in po.lines:
        lo = schemas.POLineOut(
            id=line.id, item_id=line.item_id,
            sku=line.item.sku if line.item else None,
            item_name=line.item.name if line.item else None,
            qty_ordered=line.qty_ordered, qty_received=line.qty_received,
            unit_cost=line.unit_cost,
        )
        out.lines.append(lo)
        out.total += line.qty_ordered * line.unit_cost
    return out


@router.get("", response_model=list[schemas.POOut])
def list_pos(status: str = "", db: Session = Depends(get_db)):
    q = db.query(models.PurchaseOrder)
    if status:
        q = q.filter(models.PurchaseOrder.status == status)
    return [po_out(p) for p in q.order_by(models.PurchaseOrder.id.desc()).all()]


@router.get("/{po_id}", response_model=schemas.POOut)
def get_po(po_id: int, db: Session = Depends(get_db)):
    po = db.query(models.PurchaseOrder).get(po_id)
    if not po:
        raise HTTPException(404, "Purchase order not found")
    return po_out(po)


@router.post("", response_model=schemas.POOut, status_code=201)
def create_po(payload: schemas.POIn, db: Session = Depends(get_db)):
    if not payload.lines:
        raise HTTPException(400, "A purchase order needs at least one line")
    vendor = db.query(models.Vendor).get(payload.vendor_id)
    if not vendor:
        raise HTTPException(404, "Vendor not found")
    po = models.PurchaseOrder(
        po_number=next_number(db, models.PurchaseOrder, "po_number", "PO"),
        vendor_id=payload.vendor_id, status="ordered", note=payload.note,
        terms=payload.terms or "Net 30",
        required_date=payload.required_date or "",
        promised_date=payload.promised_date or "",
    )
    db.add(po)
    db.flush()
    for line in payload.lines:
        if line.qty_ordered <= 0:
            raise HTTPException(400, "Line qty must be positive")
        if not db.query(models.Item).get(line.item_id):
            raise HTTPException(404, f"Item {line.item_id} not found")
        db.add(models.PurchaseOrderLine(
            po_id=po.id, item_id=line.item_id,
            qty_ordered=line.qty_ordered, unit_cost=line.unit_cost,
        ))
    db.commit()
    db.refresh(po)
    return po_out(po)


@router.post("/{po_id}/receive", response_model=schemas.POOut)
def receive_po(po_id: int, payload: schemas.POReceiveIn, db: Session = Depends(get_db)):
    po = db.query(models.PurchaseOrder).get(po_id)
    if not po:
        raise HTTPException(404, "Purchase order not found")
    if po.status in ("received", "cancelled"):
        raise HTTPException(400, f"PO is already {po.status}")
    if not payload.warehouse_id or not db.query(models.Warehouse).get(payload.warehouse_id):
        raise HTTPException(400, "A valid warehouse_id is required")

    receipt_map = payload.receipts  # {line_id: qty} or None = receive all outstanding
    for line in po.lines:
        outstanding = line.qty_ordered - line.qty_received
        if outstanding <= 0:
            continue
        qty = outstanding if receipt_map is None else float(receipt_map.get(line.id, 0))
        if qty < 0 or qty > outstanding + 1e-9:
            raise HTTPException(400, f"Invalid receipt qty {qty} for line {line.id} (outstanding {outstanding})")
        if qty == 0:
            continue
        line.qty_received += qty
        apply_stock(db, line.item_id, payload.warehouse_id, qty,
                    "receipt", reference=po.po_number, note=f"Receipt against {po.po_number}")
        # simple moving-average cost update
        item = db.query(models.Item).get(line.item_id)
        if item and line.unit_cost > 0:
            # keep latest cost; a full weighted average needs balance introspection
            item.unit_cost = line.unit_cost

    po.status = "received" if all(l.qty_received >= l.qty_ordered for l in po.lines) else po.status
    db.commit()
    db.refresh(po)
    return po_out(po)


@router.post("/{po_id}/cancel", response_model=schemas.POOut)
def cancel_po(po_id: int, db: Session = Depends(get_db)):
    po = db.query(models.PurchaseOrder).get(po_id)
    if not po:
        raise HTTPException(404, "Purchase order not found")
    if any(l.qty_received > 0 for l in po.lines):
        raise HTTPException(400, "Cannot cancel a PO with received lines")
    po.status = "cancelled"
    db.commit()
    db.refresh(po)
    return po_out(po)


@router.put("/{po_id}", response_model=schemas.POOut)
def update_po(po_id: int, payload: schemas.POUpdateIn, db: Session = Depends(get_db)):
    po = db.query(models.PurchaseOrder).get(po_id)
    if not po:
        raise HTTPException(404, "Purchase order not found")
    if payload.note is not None:
        po.note = payload.note
    if payload.terms is not None:
        po.terms = payload.terms
    if payload.required_date is not None:
        po.required_date = payload.required_date
    if payload.promised_date is not None:
        po.promised_date = payload.promised_date
    db.commit()
    db.refresh(po)
    return po_out(po)


def _po_pdf_lines(po: models.PurchaseOrder):
    return [
        {"sku": l.item.sku if l.item else "", "item_name": l.item.name if l.item else "",
         "qty_ordered": l.qty_ordered, "unit": l.item.unit if l.item else "ea",
         "unit_cost": l.unit_cost}
        for l in po.lines
    ]


def _render_po_pdf(po: models.PurchaseOrder) -> bytes:
    v = po.vendor
    return generate_po_pdf(
        po, _po_pdf_lines(po),
        vendor_name=v.name if v else "",
        vendor_contact=v.contact if v else None,
        vendor_email=v.email if v else None,
        vendor_address=v.address if v else None,
        vendor_phone=getattr(v, "phone", None) if v else None,
    )


@router.get("/{po_id}/pdf")
def po_pdf(po_id: int, download: bool = False, db: Session = Depends(get_db)):
    po = db.query(models.PurchaseOrder).get(po_id)
    if not po:
        raise HTTPException(404, "Purchase order not found")
    pdf = _render_po_pdf(po)
    disposition = "attachment" if download else "inline"
    return Response(content=pdf, media_type="application/pdf",
                    headers={"Content-Disposition": f'{disposition}; filename="{po.po_number}.pdf"'})


@router.post("/{po_id}/email")
def po_email(po_id: int, db: Session = Depends(get_db)):
    po = db.query(models.PurchaseOrder).get(po_id)
    if not po:
        raise HTTPException(404, "Purchase order not found")
    v = po.vendor
    if not v or not (v.email or "").strip():
        raise HTTPException(400, f"Vendor {v.name if v else ''} has no email address on file")
    pdf = _render_po_pdf(po)
    try:
        send_po_email(v.email.strip(), po.po_number, pdf)
    except SMTPNotConfigured as exc:
        raise HTTPException(400, str(exc))
    except Exception as exc:
        raise HTTPException(502, f"SMTP send failed: {exc}")
    return {"ok": True, "sent_to": v.email.strip()}
