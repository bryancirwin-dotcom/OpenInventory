"""Stock movement helpers - the single place that mutates balances and writes transactions."""
from sqlalchemy.orm import Session
from fastapi import HTTPException
from . import models


def apply_stock(db: Session, item_id: int, warehouse_id: int, delta: float,
                txn_type: str, reference: str = "", note: str = "") -> models.StockTransaction:
    bal = (
        db.query(models.StockBalance)
        .filter(models.StockBalance.item_id == item_id,
                models.StockBalance.warehouse_id == warehouse_id)
        .first()
    )
    if bal is None:
        bal = models.StockBalance(item_id=item_id, warehouse_id=warehouse_id, qty=0.0)
        db.add(bal)
    new_qty = bal.qty + delta
    if new_qty < 0:
        item = db.query(models.Item).get(item_id)
        raise HTTPException(status_code=400, detail=(
            f"Insufficient stock for {item.sku if item else item_id}: "
            f"have {bal.qty}, need {-delta}"))
    bal.qty = new_qty
    txn = models.StockTransaction(
        item_id=item_id, warehouse_id=warehouse_id, qty=delta,
        type=txn_type, reference=reference, note=note,
    )
    db.add(txn)
    return txn


def total_qty(db: Session, item_id: int, warehouse_id: int | None = None) -> float:
    q = db.query(models.StockBalance).filter(models.StockBalance.item_id == item_id)
    if warehouse_id is not None:
        q = q.filter(models.StockBalance.warehouse_id == warehouse_id)
    return sum(b.qty for b in q.all())


def next_number(db: Session, model, field: str, prefix: str) -> str:
    last = db.query(model).order_by(model.id.desc()).first()
    n = (last.id + 1) if last else 1
    return f"{prefix}-{n:04d}"
