from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session
from ..database import get_db
from .. import models, schemas
from ..services import apply_stock

router = APIRouter(prefix="/api/stock", tags=["stock"])


@router.get("/balances")
def balances(warehouse_id: int | None = Query(default=None),
             low_stock_only: bool = Query(default=False),
             db: Session = Depends(get_db)):
    q = db.query(models.StockBalance).join(models.Item)
    if warehouse_id is not None:
        q = q.filter(models.StockBalance.warehouse_id == warehouse_id)
    rows = []
    for bal in q.all():
        total = sum(b.qty for b in
                    db.query(models.StockBalance).filter(models.StockBalance.item_id == bal.item_id).all())
        rows.append({
            "item_id": bal.item_id, "sku": bal.item.sku, "name": bal.item.name,
            "category": bal.item.category, "unit": bal.item.unit,
            "warehouse_id": bal.warehouse_id, "warehouse_code": bal.warehouse.code,
            "qty": bal.qty, "total_qty": total,
            "reorder_level": bal.item.reorder_level,
            "max_qty": bal.item.max_qty,
            "qty": bal.qty,
            "reserved": bal.reserved or 0.0,
            "free": max(0.0, (bal.qty or 0.0) - (bal.reserved or 0.0)),
            "low": bal.item.reorder_level > 0 and total <= bal.item.reorder_level and bal.item.is_active,
            "overstock": bal.item.max_qty > 0 and total > bal.item.max_qty and bal.item.is_active,
        })
    if low_stock_only:
        rows = [r for r in rows if r["low"]]
    rows.sort(key=lambda r: (r["sku"], r["warehouse_code"]))
    return rows


@router.post("/adjust", response_model=schemas.TransactionOut, status_code=201)
def adjust(payload: schemas.StockAdjustIn, db: Session = Depends(get_db)):
    txn_type = "receipt" if payload.qty >= 0 else "issue"
    txn = apply_stock(db, payload.item_id, payload.warehouse_id, payload.qty,
                      txn_type, reference=payload.reference, note=payload.note)
    db.commit()
    db.refresh(txn)
    return txn_out(txn)


@router.post("/transfer", status_code=201)
def transfer(payload: schemas.StockTransferIn, db: Session = Depends(get_db)):
    if payload.qty <= 0:
        from fastapi import HTTPException
        raise HTTPException(400, "Transfer qty must be positive")
    if payload.from_warehouse_id == payload.to_warehouse_id:
        from fastapi import HTTPException
        raise HTTPException(400, "Source and destination warehouses must differ")
    apply_stock(db, payload.item_id, payload.from_warehouse_id, -payload.qty,
                "transfer_out", reference="", note=payload.note)
    apply_stock(db, payload.item_id, payload.to_warehouse_id, payload.qty,
                "transfer_in", reference="", note=payload.note)
    db.commit()
    return {"ok": True}


@router.get("/transactions", response_model=list[schemas.TransactionOut])
def transactions(item_id: int | None = Query(default=None),
                 warehouse_id: int | None = Query(default=None),
                 txn_type: str = Query(default=""),
                 limit: int = Query(default=200, le=1000),
                 db: Session = Depends(get_db)):
    q = db.query(models.StockTransaction)
    if item_id is not None:
        q = q.filter(models.StockTransaction.item_id == item_id)
    if warehouse_id is not None:
        q = q.filter(models.StockTransaction.warehouse_id == warehouse_id)
    if txn_type:
        q = q.filter(models.StockTransaction.type == txn_type)
    rows = q.order_by(models.StockTransaction.created_at.desc(),
                      models.StockTransaction.id.desc()).limit(limit).all()
    return [txn_out(t) for t in rows]


def txn_out(t: models.StockTransaction) -> schemas.TransactionOut:
    out = schemas.TransactionOut.model_validate(t)
    out.sku = t.item.sku if t.item else None
    out.item_name = t.item.name if t.item else None
    out.warehouse_code = t.warehouse.code if t.warehouse else None
    return out
