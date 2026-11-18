from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from ..database import get_db
from .. import models, schemas
from ..services import apply_stock, next_number
from .purchasing import _match_lines

router = APIRouter(prefix="/api/sales-orders", tags=["sales"])


def so_out(so: models.SalesOrder) -> schemas.SOOut:
    out = schemas.SOOut(
        id=so.id, so_number=so.so_number, customer_id=so.customer_id,
        customer_name=so.customer.name if so.customer else None,
        status=so.status, note=so.note, created_at=so.created_at,
        lines=[], total=0.0,
        revisions=[
            schemas.SORevisionOut(id=r.id, changed_at=r.changed_at, summary=r.summary)
            for r in (so.revisions or [])
        ],
    )
    for line in so.lines:
        lo = schemas.SOLineOut(
            id=line.id, item_id=line.item_id,
            sku=line.item.sku if line.item else None,
            item_name=line.item.name if line.item else None,
            qty_ordered=line.qty_ordered, qty_shipped=line.qty_shipped,
            unit_price=line.unit_price,
        )
        out.lines.append(lo)
        out.total += line.qty_ordered * line.unit_price
    return out


@router.get("", response_model=list[schemas.SOOut])
def list_sos(status: str = "", db: Session = Depends(get_db)):
    q = db.query(models.SalesOrder)
    if status:
        q = q.filter(models.SalesOrder.status == status)
    return [so_out(s) for s in q.order_by(models.SalesOrder.id.desc()).all()]


@router.get("/{so_id}", response_model=schemas.SOOut)
def get_so(so_id: int, db: Session = Depends(get_db)):
    so = db.query(models.SalesOrder).get(so_id)
    if not so:
        raise HTTPException(404, "Sales order not found")
    return so_out(so)


@router.post("", response_model=schemas.SOOut, status_code=201)
def create_so(payload: schemas.SOIn, db: Session = Depends(get_db)):
    if not payload.lines:
        raise HTTPException(400, "A sales order needs at least one line")
    if not db.query(models.Customer).get(payload.customer_id):
        raise HTTPException(404, "Customer not found")
    so = models.SalesOrder(
        so_number=next_number(db, models.SalesOrder, "so_number", "SO"),
        customer_id=payload.customer_id, status="confirmed", note=payload.note,
    )
    db.add(so)
    db.flush()
    for line in payload.lines:
        if line.qty_ordered <= 0:
            raise HTTPException(400, "Line qty must be positive")
        if not db.query(models.Item).get(line.item_id):
            raise HTTPException(404, f"Item {line.item_id} not found")
        db.add(models.SalesOrderLine(
            so_id=so.id, item_id=line.item_id,
            qty_ordered=line.qty_ordered, unit_price=line.unit_price,
        ))
    db.commit()
    db.refresh(so)
    return so_out(so)


@router.post("/{so_id}/ship", response_model=schemas.SOOut)
def ship_so(so_id: int, payload: schemas.SOShipIn, db: Session = Depends(get_db)):
    so = db.query(models.SalesOrder).get(so_id)
    if not so:
        raise HTTPException(404, "Sales order not found")
    if so.status in ("shipped", "cancelled"):
        raise HTTPException(400, f"SO is already {so.status}")
    if not payload.warehouse_id or not db.query(models.Warehouse).get(payload.warehouse_id):
        raise HTTPException(400, "A valid warehouse_id is required")

    ship_map = payload.shipments
    shipped_entries = []
    for line in so.lines:
        outstanding = line.qty_ordered - line.qty_shipped
        if outstanding <= 0:
            continue
        qty = outstanding if ship_map is None else float(ship_map.get(line.id, 0))
        if qty < 0 or qty > outstanding + 1e-9:
            raise HTTPException(400, f"Invalid ship qty {qty} for line {line.id} (outstanding {outstanding})")
        if qty == 0:
            continue
        apply_stock(db, line.item_id, payload.warehouse_id, -qty,
                    "issue", reference=so.so_number, note=f"Shipment against {so.so_number}")
        shipped_entries.append(f"{line.item.sku if line.item else line.item_id} ×{qty:g}")
        line.qty_shipped += qty

    if shipped_entries:
        shown = shipped_entries[:8]
        suffix = f" (+{len(shipped_entries) - 8} more)" if len(shipped_entries) > 8 else ""
        db.add(models.SalesOrderRevision(so_id=so.id, summary="Shipped: " + "; ".join(shown) + suffix))

    so.status = "shipped" if all(l.qty_shipped >= l.qty_ordered for l in so.lines) else so.status
    db.commit()
    db.refresh(so)
    return so_out(so)


@router.post("/{so_id}/cancel", response_model=schemas.SOOut)
def cancel_so(so_id: int, db: Session = Depends(get_db)):
    so = db.query(models.SalesOrder).get(so_id)
    if not so:
        raise HTTPException(404, "Sales order not found")
    if any(l.qty_shipped > 0 for l in so.lines):
        raise HTTPException(400, "Cannot cancel an SO with shipped lines")
    so.status = "cancelled"
    db.add(models.SalesOrderRevision(so_id=so.id, summary="Cancelled"))
    db.commit()
    db.refresh(so)
    return so_out(so)


@router.put("/{so_id}", response_model=schemas.SOOut)
def update_so(so_id: int, payload: schemas.SOUpdateIn, db: Session = Depends(get_db)):
    so = db.query(models.SalesOrder).get(so_id)
    if not so:
        raise HTTPException(404, "Sales order not found")
    if so.status == "cancelled":
        raise HTTPException(400, "Cannot edit a cancelled sales order")

    changes = []

    if payload.customer_id is not None and payload.customer_id != so.customer_id:
        new_cust = db.query(models.Customer).get(payload.customer_id)
        if not new_cust:
            raise HTTPException(404, "Customer not found")
        old_name = so.customer.name if so.customer else str(so.customer_id)
        changes.append(f"customer {old_name} → {new_cust.name}")
        so.customer_id = payload.customer_id

    if payload.note is not None and payload.note != (so.note or ""):
        changes.append("note updated")
        so.note = payload.note

    if payload.lines is not None:
        old_lines = list(so.lines)
        for nl in payload.lines:
            if nl.qty_ordered <= 0:
                raise HTTPException(400, "Line qty must be positive")
            if not db.query(models.Item).get(nl.item_id):
                raise HTTPException(404, f"Item {nl.item_id} not found")
        pairs, removed = _match_lines(old_lines, payload.lines)

        for old, nl in pairs:
            if old is None:
                continue
            if nl.qty_ordered < old.qty_shipped - 1e-9:
                item = db.query(models.Item).get(old.item_id)
                raise HTTPException(400, f"Cannot lower {item.sku if item else old.item_id} below its shipped qty ({old.qty_shipped})")
        blocked = [l for l in removed if l.qty_shipped > 0]
        if blocked:
            item = db.query(models.Item).get(blocked[0].item_id)
            raise HTTPException(400, f"Cannot remove line {item.sku if item else blocked[0].item_id} — it has shipped qty")

        for old, nl in pairs:
            sku = old.item.sku if old is not None and old.item else (db.query(models.Item).get(nl.item_id).sku if nl.item_id else "?")
            if old is None:
                changes.append(f"+{sku} ×{nl.qty_ordered:g} @ ${nl.unit_price:,.2f}")
            else:
                if abs(old.qty_ordered - nl.qty_ordered) > 1e-9:
                    changes.append(f"{sku} qty {old.qty_ordered:g}→{nl.qty_ordered:g}")
                if abs((old.unit_price or 0) - (nl.unit_price or 0)) > 1e-9:
                    changes.append(f"{sku} price ${(old.unit_price or 0):,.2f}→${nl.unit_price:,.2f}")
        for l in removed:
            sku = l.item.sku if l.item else str(l.item_id)
            changes.append(f"-{sku} ×{l.qty_ordered:g}")

        so.lines = []
        db.flush()
        for old, nl in pairs:
            so.lines.append(models.SalesOrderLine(
                item_id=nl.item_id, qty_ordered=nl.qty_ordered,
                qty_shipped=old.qty_shipped if old else 0.0,
                unit_price=nl.unit_price,
            ))
        if so.lines and all(l.qty_shipped >= l.qty_ordered for l in so.lines):
            so.status = "shipped"
        elif so.status == "shipped":
            so.status = "confirmed"

    if changes:
        db.add(models.SalesOrderRevision(so_id=so.id, summary="Edited: " + "; ".join(changes)))
        db.commit()
        db.refresh(so)
    return so_out(so)
