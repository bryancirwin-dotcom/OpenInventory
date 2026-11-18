from fastapi import APIRouter, Depends, HTTPException, Query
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
                      txn_type, reference=payload.reference, note=payload.note,
                      reason_code=payload.reason_code)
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
                "transfer_out", reference="", note=payload.note, reason_code=payload.reason_code)
    apply_stock(db, payload.item_id, payload.to_warehouse_id, payload.qty,
                "transfer_in", reference="", note=payload.note, reason_code=payload.reason_code)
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


@router.post("/bulk-adjust", status_code=201)
def bulk_adjust(payload: schemas.BulkAdjustIn, db: Session = Depends(get_db)):
    """Apply a list of stock corrections (absolute on-hand or signed deltas), all-or-nothing."""
    if payload.mode not in ("set", "delta"):
        raise HTTPException(status_code=400, detail="mode must be 'set' or 'delta'")

    # validate all lines first (all-or-nothing)
    resolved = []
    for i, line in enumerate(payload.lines):
        item = db.query(models.Item).filter(models.Item.sku == line.sku).first()
        wh = db.query(models.Warehouse).filter(models.Warehouse.code == line.warehouse_code).first()
        if not item:
            raise HTTPException(status_code=400, detail=f"Line {i + 1}: unknown SKU {line.sku!r}")
        if not wh:
            raise HTTPException(status_code=400, detail=f"Line {i + 1}: unknown warehouse code {line.warehouse_code!r}")
        bal = (db.query(models.StockBalance)
               .filter(models.StockBalance.item_id == item.id,
                       models.StockBalance.warehouse_id == wh.id)
               .first())
        current = bal.qty if bal else 0.0
        reserved = bal.reserved if bal else 0.0
        if payload.mode == "set":
            delta = line.new_qty - current
        else:
            delta = line.delta_qty if line.delta_qty is not None else 0.0
        if delta < 0 and current + delta < reserved - 1e-9:
            raise HTTPException(
                status_code=400,
                detail=(f"Line {i + 1} ({line.sku}): new qty {current + delta:.4f} would be "
                        f"below reserved qty {reserved:.4f}"))
        resolved.append((item, wh, bal, delta, line.note, line.reason_code))

    # apply
    applied = []
    for item, wh, bal, delta, note, reason_code in resolved:
        txn_type = "receipt" if delta >= 0 else "issue"
        apply_stock(db, item.id, wh.id, delta, txn_type,
                    reference=payload.reference, note=note,
                    reason_code=reason_code or payload.default_reason_code)
        applied.append({"sku": item.sku, "warehouse": wh.code, "delta": delta})

    db.commit()
    return {"applied": len(applied), "lines": applied}


@router.get("/bulk-template")
def bulk_template(db: Session = Depends(get_db)):
    """CSV-ready list of every active part and on-hand per warehouse — use to pre-fill a count sheet."""
    rows = []
    balances = db.query(models.StockBalance).join(models.Item).filter(models.Item.is_active.is_(True)).all()
    for b in balances:
        rows.append({
            "sku": b.item.sku,
            "name": b.item.name,
            "warehouse_code": b.warehouse.code,
            "current_qty": b.qty,
            "reserved_qty": b.reserved,
            "free_qty": b.qty - b.reserved,
        })
    rows.sort(key=lambda r: (r["sku"], r["warehouse_code"]))
    return rows
