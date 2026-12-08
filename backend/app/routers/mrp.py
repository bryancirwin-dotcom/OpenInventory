"""MRP-lite: net component demand from open sales orders and draft production orders."""
from collections import defaultdict
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session
from ..database import get_db
from .. import models

router = APIRouter(prefix="/api/mrp", tags=["mrp"])


def _sku(db, item_id):
    item = db.query(models.Item).get(item_id)
    return item.sku if item else str(item_id)


def _explode(demand: dict, drivers: dict, item_id: int, qty: float, source: str, db):
    bom = db.query(models.BOMLine).filter(models.BOMLine.assembly_id == item_id).all()
    if not bom:
        demand[item_id] += qty
        drivers[item_id].append(f"{source} ×{qty:g}")
        return
    # demand the assembly itself (we need to build it), then its components
    demand[item_id] += qty
    drivers[item_id].append(f"{source} ×{qty:g}")
    for line in bom:
        need = qty * line.qty
        demand[line.component_id] += need
        drivers[line.component_id].append(f"{source} (BOM {_sku(db, item_id)}) ×{need:g}")


@router.get("/requirements")
def requirements(db: Session = Depends(get_db)):
    demand = defaultdict(float)
    drivers = defaultdict(list)

    # Open sales orders (confirmed or draft) drive demand
    for so in db.query(models.SalesOrder).filter(
            models.SalesOrder.status.in_(["draft", "confirmed"])).all():
        for line in so.lines:
            _explode(demand, drivers, line.item_id, line.qty_ordered, so.so_number, db)

    # Draft production orders also drive component demand
    for po in db.query(models.ProductionOrder).filter(
            models.ProductionOrder.status == "draft").all():
        _explode(demand, drivers, po.item_id, po.qty, po.prod_number, db)

    # Inventory and open purchase order coverage per item
    balances = {}
    for b in db.query(models.StockBalance).all():
        balances[b.item_id] = balances.get(b.item_id, 0.0) + max(0.0, (b.qty or 0) - (b.reserved or 0))

    open_po = {}
    for line in (db.query(models.PurchaseOrderLine)
                 .join(models.PurchaseOrder, models.PurchaseOrder.id == models.PurchaseOrderLine.po_id)
                 .filter(models.PurchaseOrder.status.in_(["draft", "ordered"]))
                 .all()):
        outstanding = max(0.0, line.qty_ordered - line.qty_received)
        open_po[line.item_id] = open_po.get(line.item_id, 0.0) + outstanding

    ids = list(demand.keys())
    items = {i.id: i for i in db.query(models.Item).filter(models.Item.id.in_(ids)).all()} if ids else {}

    rows = []
    for item_id, qty in sorted(demand.items(), key=lambda kv: items[kv[0]].sku if kv[0] in items else str(kv[0])):
        item = items.get(item_id)
        if item is None or item.item_type == "service":
            continue
        on_hand = balances.get(item_id, 0.0)
        on_order = open_po.get(item_id, 0.0)
        shortage = qty - on_hand - on_order
        rows.append({
            "item_id": item_id,
            "sku": item.sku,
            "name": item.name,
            "unit": item.unit,
            "demand": qty,
            "on_hand": on_hand,
            "open_po": on_order,
            "shortage": shortage,
            "is_assembly": item.item_type == "assembly",
            "drivers": drivers[item_id],
        })
    return rows
