from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session
from sqlalchemy import func
from ..database import get_db
from .. import models
from ..services import total_qty

router = APIRouter(prefix="/api/dashboard", tags=["dashboard"])


@router.get("")
def dashboard(db: Session = Depends(get_db)):
    items = db.query(models.Item).filter(models.Item.is_active.is_(True)).all()
    balances = db.query(models.StockBalance).all()
    totals = {}
    available = {}
    for b in balances:
        totals[b.item_id] = totals.get(b.item_id, 0.0) + b.qty
        available[b.item_id] = available.get(b.item_id, 0.0) + max(0.0, (b.qty or 0) - (b.reserved or 0))
    low = [i for i in items if i.item_type != "service" and i.reorder_level > 0
           and available.get(i.id, 0.0) <= i.reorder_level]
    overstock = [i for i in items if i.item_type != "service" and i.max_qty > 0
                 and available.get(i.id, 0.0) > i.max_qty]
    stock_value = sum(i.unit_cost * totals.get(i.id, 0.0) for i in items)
    pending_pos = db.query(models.PurchaseOrder).filter(
        models.PurchaseOrder.status.in_(["draft", "ordered"])).count()
    open_sos = db.query(models.SalesOrder).filter(
        models.SalesOrder.status.in_(["draft", "confirmed"])).count()
    draft_prod = db.query(models.ProductionOrder).filter(
        models.ProductionOrder.status == "draft").count()
    recent = (db.query(models.StockTransaction)
              .order_by(models.StockTransaction.id.desc()).limit(10).all())
    return {
        "item_count": len(items),
        "warehouse_count": db.query(models.Warehouse).count(),
        "stock_value": round(stock_value, 2),
        "low_stock_count": len(low),
        "low_stock": [{"id": i.id, "sku": i.sku, "name": i.name,
                       "total_qty": totals.get(i.id, 0.0),
                       "reorder_level": i.reorder_level} for i in low],
        "overstock_count": len(overstock),
        "overstock": [{"id": i.id, "sku": i.sku, "name": i.name,
                       "total_qty": totals.get(i.id, 0.0),
                       "max_qty": i.max_qty} for i in overstock],
        "pending_pos": pending_pos,
        "open_sos": open_sos,
        "draft_production_orders": draft_prod,
        "recent_transactions": [{
            "id": t.id, "sku": t.item.sku if t.item else None,
            "item_name": t.item.name if t.item else None,
            "warehouse_code": t.warehouse.code if t.warehouse else None,
            "qty": t.qty, "type": t.type, "reference": t.reference,
            "created_at": t.created_at.isoformat() if t.created_at else None,
        } for t in recent],
    }


@router.get("/reports/valuation")
def stock_valuation(db: Session = Depends(get_db)):
    items = db.query(models.Item).filter(models.Item.is_active.is_(True)).order_by(models.Item.sku).all()
    totals = {}
    for b in db.query(models.StockBalance).all():
        totals[b.item_id] = totals.get(b.item_id, 0.0) + b.qty
    rows = []
    grand = 0.0
    for i in items:
        qty = totals.get(i.id, 0.0)
        value = qty * i.unit_cost
        grand += value
        rows.append({"sku": i.sku, "name": i.name, "qty": qty,
                     "unit_cost": i.unit_cost, "value": round(value, 2)})
    return {"lines": rows, "grand_total": round(grand, 2)}
