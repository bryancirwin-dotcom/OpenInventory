from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from sqlalchemy.orm import Session
from ..database import get_db
from .. import models, schemas
from ..services import apply_stock, next_number
from ..pdf import generate_po_pdf
from ..emailer import send_po_email, SMTPNotConfigured

router = APIRouter(prefix="/api/purchase-orders", tags=["purchasing"])


def co_out(co: models.PurchaseOrderChangeOrder) -> schemas.POChangeOrderOut:
    out = schemas.POChangeOrderOut(
        id=co.id, po_id=co.po_id, change_number=co.change_number,
        reason=co.reason or "", note=co.note or "", status=co.status,
        total_before=co.total_before or 0.0, total_after=co.total_after or 0.0,
        total_delta=co.total_delta or 0.0,
        created_at=co.created_at, decided_at=co.decided_at, lines=[],
    )
    for line in (co.lines or []):
        item = line.item
        out.lines.append(schemas.POChangeLineOut(
            id=line.id, item_id=line.item_id,
            sku=item.sku if item else None,
            item_name=item.name if item else None,
            action=line.action or "update",
            qty_before=line.qty_before or 0.0, qty_after=line.qty_after or 0.0,
            cost_before=line.cost_before or 0.0, cost_after=line.cost_after or 0.0,
        ))
    return out


def po_out(po: models.PurchaseOrder) -> schemas.POOut:
    out = schemas.POOut(
        id=po.id, po_number=po.po_number,
        job_number=getattr(po, "job_number", "") or "",
        vendor_id=po.vendor_id,
        vendor_name=po.vendor.name if po.vendor else None,
        status=po.status, note=po.note,
        ship_to_address=getattr(po, "ship_to_address", "") or "",
        terms=getattr(po, "terms", "Net 30") or "Net 30",
        required_date=getattr(po, "required_date", "") or "",
        promised_date=getattr(po, "promised_date", "") or "",
        created_at=po.created_at,
        lines=[], total=0.0,
        revisions=[
            schemas.PORevisionOut(id=r.id, changed_at=r.changed_at, summary=r.summary)
            for r in (po.revisions or [])
        ],
        change_orders=[co_out(c) for c in (po.change_orders or [])],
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
        job_number=payload.job_number or "",
        vendor_id=payload.vendor_id, status="ordered", note=payload.note,
        ship_to_address=(payload.ship_to_address or "").strip(),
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
    db.add(models.PurchaseOrderRevision(po_id=po.id, summary="Cancelled"))
    db.commit()
    db.refresh(po)
    return po_out(po)


def _match_lines(old_lines, new_lines):
    """Pair old DB lines with incoming lines by item_id, in order."""
    used_old = set()
    pairs = []  # (old_line_or_None, new_line)
    for nl in new_lines:
        match = None
        for i, l in enumerate(old_lines):
            if i not in used_old and l.item_id == nl.item_id:
                match = i
                break
        if match is not None:
            used_old.add(match)
            pairs.append((old_lines[match], nl))
        else:
            pairs.append((None, nl))
    removed = [l for i, l in enumerate(old_lines) if i not in used_old]
    return pairs, removed


@router.put("/{po_id}", response_model=schemas.POOut)
def update_po(po_id: int, payload: schemas.POUpdateIn, db: Session = Depends(get_db)):
    po = db.query(models.PurchaseOrder).get(po_id)
    if not po:
        raise HTTPException(404, "Purchase order not found")
    if po.status == "cancelled":
        raise HTTPException(400, "Cannot edit a cancelled purchase order")

    changes = []

    if payload.vendor_id is not None and payload.vendor_id != po.vendor_id:
        new_vendor = db.query(models.Vendor).get(payload.vendor_id)
        if not new_vendor:
            raise HTTPException(404, "Vendor not found")
        old_name = po.vendor.name if po.vendor else str(po.vendor_id)
        changes.append(f"vendor {old_name} → {new_vendor.name}")
        po.vendor_id = payload.vendor_id

    if payload.job_number is not None and payload.job_number != (po.job_number or ""):
        changes.append(f"job {po.job_number or '—'} → {payload.job_number or '—'}")
        po.job_number = payload.job_number

    if payload.note is not None and payload.note != (po.note or ""):
        changes.append("note updated")
        po.note = payload.note

    if payload.ship_to_address is not None:
        new_ship_to = payload.ship_to_address.strip()
        if new_ship_to != (getattr(po, "ship_to_address", "") or ""):
            changes.append("ship-to address updated" if new_ship_to else "ship-to address cleared (using company address)")
            po.ship_to_address = new_ship_to

    if payload.terms is not None and payload.terms != (po.terms or "Net 30"):
        changes.append(f"terms {po.terms or 'Net 30'} → {payload.terms}")
        po.terms = payload.terms

    for field in ("required_date", "promised_date"):
        v = getattr(payload, field)
        if v is not None and v != (getattr(po, field) or ""):
            changes.append(f"{field.replace('_', ' ')} {getattr(po, field) or '—'} → {v or '—'}")
            setattr(po, field, v)

    if payload.lines is not None:
        old_lines = list(po.lines)
        for nl in payload.lines:
            if nl.qty_ordered <= 0:
                raise HTTPException(400, "Line qty must be positive")
            if not db.query(models.Item).get(nl.item_id):
                raise HTTPException(404, f"Item {nl.item_id} not found")
        pairs, removed = _match_lines(old_lines, payload.lines)

        for old, nl in pairs:
            if old is None:
                continue
            if nl.qty_ordered < old.qty_received - 1e-9:
                item = db.query(models.Item).get(old.item_id)
                raise HTTPException(400, f"Cannot lower {item.sku if item else old.item_id} below its received qty ({old.qty_received})")
        if removed:
            blocked = [l for l in removed if l.qty_received > 0]
            if blocked:
                item = db.query(models.Item).get(blocked[0].item_id)
                raise HTTPException(400, f"Cannot remove line {item.sku if item else blocked[0].item_id} — it has received qty")

        for old, nl in pairs:
            sku = old.item.sku if old is not None and old.item else (db.query(models.Item).get(nl.item_id).sku if nl.item_id else "?")
            if old is None:
                changes.append(f"+{sku} ×{nl.qty_ordered:g} @ ${nl.unit_cost:,.2f}")
            else:
                if abs(old.qty_ordered - nl.qty_ordered) > 1e-9:
                    changes.append(f"{sku} qty {old.qty_ordered:g}→{nl.qty_ordered:g}")
                if abs((old.unit_cost or 0) - (nl.unit_cost or 0)) > 1e-9:
                    changes.append(f"{sku} cost ${(old.unit_cost or 0):,.2f}→${nl.unit_cost:,.2f}")
        for l in removed:
            sku = l.item.sku if l.item else str(l.item_id)
            changes.append(f"-{sku} ×{l.qty_ordered:g}")

        # rebuild the lines, carrying over received quantities for matched items
        po.lines = []
        db.flush()
        for old, nl in pairs:
            po.lines.append(models.PurchaseOrderLine(
                item_id=nl.item_id, qty_ordered=nl.qty_ordered,
                qty_received=old.qty_received if old else 0.0,
                unit_cost=nl.unit_cost,
            ))
        # keep status consistent with fulfillment
        if po.lines and all(l.qty_received >= l.qty_ordered for l in po.lines):
            po.status = "received"
        elif po.status == "received":
            po.status = "ordered"

    if changes:
        db.add(models.PurchaseOrderRevision(
            po_id=po.id, summary="Edited: " + "; ".join(changes)))
        db.commit()
        db.refresh(po)
    return po_out(po)


# ---------- Purchase order change orders ----------

def _po_snapshot(po: models.PurchaseOrder) -> str:
    """Fingerprint of every PO line, used to detect edits made after a draft was created."""
    return ";".join(
        f"{l.item_id}:{(l.qty_ordered or 0):g}@{(l.unit_cost or 0):g}"
        for l in sorted(po.lines, key=lambda x: x.item_id)
    )


def _get_co(db: Session, po_id: int, co_id: int):
    co = db.query(models.PurchaseOrderChangeOrder).filter(
        models.PurchaseOrderChangeOrder.id == co_id,
        models.PurchaseOrderChangeOrder.po_id == po_id).first()
    if not co:
        raise HTTPException(404, "Change order not found")
    return co


@router.get("/{po_id}/change-orders", response_model=list[schemas.POChangeOrderOut])
def list_change_orders(po_id: int, db: Session = Depends(get_db)):
    po = db.query(models.PurchaseOrder).get(po_id)
    if not po:
        raise HTTPException(404, "Purchase order not found")
    return [co_out(c) for c in po.change_orders]


@router.post("/{po_id}/change-orders", response_model=schemas.POChangeOrderOut, status_code=201)
def create_change_order(po_id: int, payload: schemas.POChangeOrderIn, db: Session = Depends(get_db)):
    po = db.query(models.PurchaseOrder).get(po_id)
    if not po:
        raise HTTPException(404, "Purchase order not found")
    if po.status == "cancelled":
        raise HTTPException(400, "Cannot change a cancelled purchase order")
    if any(c.status == "draft" for c in (po.change_orders or [])):
        raise HTTPException(400, "A draft change order already exists — approve or discard it first")
    if not (payload.reason or "").strip():
        raise HTTPException(400, "A reason is required for a change order")
    if not payload.lines:
        raise HTTPException(400, "A change order needs at least one line")

    existing = {l.item_id: l for l in po.lines}
    seen = set()
    for cl in payload.lines:
        if cl.item_id in seen:
            raise HTTPException(400, f"Item {cl.item_id} appears more than once")
        seen.add(cl.item_id)
        if cl.qty_after < 0 or cl.cost_after < 0:
            raise HTTPException(400, "Change order qty and cost must not be negative")
        if not db.query(models.Item).get(cl.item_id):
            raise HTTPException(404, f"Item {cl.item_id} not found")
        old = existing.get(cl.item_id)
        if old and cl.qty_after < (old.qty_received or 0) - 1e-9:
            item = db.query(models.Item).get(cl.item_id)
            raise HTTPException(400, f"Cannot lower {item.sku} below its received qty ({old.qty_received})")

    total_before = sum((l.qty_ordered or 0) * (l.unit_cost or 0) for l in po.lines)
    after = {iid: ((l.qty_ordered or 0), (l.unit_cost or 0)) for iid, l in existing.items()}
    for cl in payload.lines:
        after[cl.item_id] = (cl.qty_after, cl.cost_after)
    total_after = sum(q * c for q, c in after.values())

    seq = getattr(po, "co_seq", 0) or 0
    if not seq:  # back-compat: derive from existing CO numbers on older rows
        nums = []
        for c in (po.change_orders or []):
            suffix = (c.change_number or "").rsplit("-", 1)[-1]
            if suffix.isdigit():
                nums.append(int(suffix))
        seq = max(nums, default=0)
    seq += 1
    po.co_seq = seq
    change_number = f"CO-{seq:04d}"

    co = models.PurchaseOrderChangeOrder(
        po_id=po.id, change_number=change_number,
        reason=payload.reason.strip(), note=payload.note or "",
        status="draft", total_before=total_before, total_after=total_after,
        total_delta=total_after - total_before, lines_snapshot=_po_snapshot(po),
    )
    for cl in payload.lines:
        old = existing.get(cl.item_id)
        if old is None:
            action = "added"
        elif cl.qty_after <= 1e-9:
            action = "removed"
        else:
            action = "updated"
        co.lines.append(models.PurchaseOrderChangeOrderLine(
            item_id=cl.item_id, action=action,
            qty_before=(old.qty_ordered or 0) if old else 0.0,
            qty_after=cl.qty_after,
            cost_before=(old.unit_cost or 0) if old else 0.0,
            cost_after=cl.cost_after,
        ))
    db.add(co)
    db.commit()
    db.refresh(co)
    return co_out(co)


@router.post("/{po_id}/change-orders/{co_id}/approve", response_model=schemas.POOut)
def approve_change_order(po_id: int, co_id: int, db: Session = Depends(get_db)):
    po = db.query(models.PurchaseOrder).get(po_id)
    if not po:
        raise HTTPException(404, "Purchase order not found")
    co = _get_co(db, po_id, co_id)
    if co.status != "draft":
        raise HTTPException(400, f"Change order is already {co.status}")
    if po.status == "cancelled":
        raise HTTPException(400, "Cannot apply a change order to a cancelled purchase order")

    if _po_snapshot(po) != (co.lines_snapshot or ""):
        raise HTTPException(409, "The purchase order changed since this change order was created — discard it and create a new one")

    by_item = {l.item_id: l for l in po.lines}
    applied = []
    for cl in (co.lines or []):
        item = db.query(models.Item).get(cl.item_id)
        sku = item.sku if item else str(cl.item_id)
        line = by_item.get(cl.item_id)
        if cl.action == "removed" or (cl.qty_after or 0) <= 1e-9:
            if line is None:
                continue
            if (line.qty_received or 0) > 1e-9:
                raise HTTPException(400, f"Cannot remove {sku} — it has received qty")
            po.lines.remove(line)
            applied.append(f"-{sku} ×{cl.qty_before:g}")
            continue
        if (cl.qty_after or 0) < ((line.qty_received or 0) if line else 0) - 1e-9:
            raise HTTPException(400, f"Cannot lower {sku} below its received qty")
        if line is None:
            po.lines.append(models.PurchaseOrderLine(
                item_id=cl.item_id, qty_ordered=cl.qty_after,
                qty_received=0.0, unit_cost=cl.cost_after))
            applied.append(f"+{sku} ×{cl.qty_after:g} @ ${cl.cost_after:,.2f}")
        else:
            old_qty, old_cost = line.qty_ordered, line.unit_cost
            line.qty_ordered = cl.qty_after
            line.unit_cost = cl.cost_after
            if abs((old_qty or 0) - cl.qty_after) > 1e-9:
                applied.append(f"{sku} qty {old_qty:g}→{cl.qty_after:g}")
            if abs((old_cost or 0) - (cl.cost_after or 0)) > 1e-9:
                applied.append(f"{sku} cost ${(old_cost or 0):,.2f}→${cl.cost_after:,.2f}")

    if po.lines and all((l.qty_received or 0) >= (l.qty_ordered or 0) - 1e-9 for l in po.lines):
        po.status = "received"
    elif po.status == "received":
        po.status = "ordered"

    co.status = "approved"
    co.decided_at = datetime.utcnow()
    db.add(models.PurchaseOrderRevision(
        po_id=po.id,
        summary=f"Change order {co.change_number} approved: " + ("; ".join(applied) or "no line changes")
                + (f" — {co.reason}" if co.reason else "")))
    db.commit()
    db.refresh(po)
    return po_out(po)


@router.post("/{po_id}/change-orders/{co_id}/reject", response_model=schemas.POOut)
def reject_change_order(po_id: int, co_id: int, db: Session = Depends(get_db)):
    po = db.query(models.PurchaseOrder).get(po_id)
    if not po:
        raise HTTPException(404, "Purchase order not found")
    co = _get_co(db, po_id, co_id)
    if co.status != "draft":
        raise HTTPException(400, f"Change order is already {co.status}")
    co.status = "rejected"
    co.decided_at = datetime.utcnow()
    db.add(models.PurchaseOrderRevision(
        po_id=po.id, summary=f"Change order {co.change_number} rejected"
                + (f" — {co.reason}" if co.reason else "")))
    db.commit()
    db.refresh(po)
    return po_out(po)


@router.delete("/{po_id}/change-orders/{co_id}", response_model=schemas.POOut)
def delete_change_order(po_id: int, co_id: int, db: Session = Depends(get_db)):
    po = db.query(models.PurchaseOrder).get(po_id)
    if not po:
        raise HTTPException(404, "Purchase order not found")
    co = _get_co(db, po_id, co_id)
    if co.status != "draft":
        raise HTTPException(400, "Only draft change orders can be discarded")
    db.delete(co)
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
    co_pdf = []
    for co in (po.change_orders or []):
        if co.status != "approved":
            continue
        co_pdf.append({
            "change_number": co.change_number,
            "reason": co.reason or "",
            "total_delta": co.total_delta or 0.0,
            "lines": [{
                "sku": l.item.sku if l.item else "",
                "action": l.action or "update",
                "qty_before": l.qty_before or 0.0, "qty_after": l.qty_after or 0.0,
                "cost_before": l.cost_before or 0.0, "cost_after": l.cost_after or 0.0,
            } for l in (co.lines or [])],
        })
    return generate_po_pdf(
        po, _po_pdf_lines(po),
        vendor_name=v.name if v else "",
        vendor_contact=v.contact if v else None,
        vendor_email=v.email if v else None,
        vendor_address=v.address if v else None,
        vendor_phone=getattr(v, "phone", None) if v else None,
        ship_to_address=getattr(po, "ship_to_address", "") or None,
        change_orders=co_pdf,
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
