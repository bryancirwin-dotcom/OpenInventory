"""Auto Purchasing: compute purchase suggestions from reorder levels vs stock."""
from fastapi import APIRouter, Depends
from sqlalchemy import func
from sqlalchemy.orm import Session
from ..database import get_db
from .. import models

router = APIRouter(prefix="/api/purchase-suggestions", tags=["purchasing"])


@router.get("")
def suggestions(db: Session = Depends(get_db)):
    items = (db.query(models.Item)
             .filter(models.Item.is_active.is_(True),
                     models.Item.item_type != "service",
                     models.Item.reorder_level > 0)
             .order_by(models.Item.sku)
             .all())

    balances = {}
    for b in db.query(models.StockBalance).all():
        balances[b.item_id] = balances.get(b.item_id, 0.0) + max(0.0, (b.qty or 0) - (b.reserved or 0))

    # outstanding qty on open purchase orders, per item
    open_po = {}
    for line in (db.query(models.PurchaseOrderLine)
                 .join(models.PurchaseOrder, models.PurchaseOrder.id == models.PurchaseOrderLine.po_id)
                 .filter(models.PurchaseOrder.status.in_(["draft", "ordered"]))
                 .all()):
        outstanding = max(0.0, line.qty_ordered - line.qty_received)
        open_po[line.item_id] = open_po.get(line.item_id, 0.0) + outstanding

    # last vendor we bought each item from (most recent PO line)
    last_vendor = {}
    for line in (db.query(models.PurchaseOrderLine)
                 .order_by(models.PurchaseOrderLine.po_id.desc())
                 .all()):
        if line.item_id not in last_vendor:
            po = db.query(models.PurchaseOrder).get(line.po_id)
            v = po.vendor if po else None
            last_vendor[line.item_id] = (v.id, v.name) if v else (None, None)

    rows = []
    for item in items:
        on_hand = balances.get(item.id, 0.0)
        on_order = open_po.get(item.id, 0.0)
        shortfall = item.reorder_level - on_hand - on_order
        if shortfall <= 0:
            continue
        vendor_id, vendor_name = last_vendor.get(item.id, (None, None))
        rows.append({
            "item_id": item.id,
            "sku": item.sku,
            "name": item.name,
            "unit": item.unit,
            "on_hand": on_hand,
            "reorder_level": item.reorder_level,
            "open_po_outstanding": on_order,
            "suggested_qty": float(-int(-shortfall)),  # ceil for whole units
            "unit_cost": item.unit_cost,
            "vendor_id": vendor_id,
            "vendor_name": vendor_name,
        })
    return rows
