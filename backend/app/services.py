"""Stock movement helpers - the single place that mutates balances and writes transactions."""
from sqlalchemy.orm import Session
from fastapi import HTTPException
from . import models


def apply_stock(db: Session, item_id: int, warehouse_id: int, delta: float,
                txn_type: str, reference: str = "", note: str = "", reason_code: str = "") -> models.StockTransaction:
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
    if new_qty < 0 or (delta < 0 and new_qty < (bal.reserved or 0.0) - 1e-9):
        item = db.query(models.Item).get(item_id)
        raise HTTPException(status_code=400, detail=(
            f"Insufficient stock for {item.sku if item else item_id}: "
            f"have {bal.qty} (reserved {bal.reserved}), need {-delta}"))
    bal.qty = new_qty
    txn = models.StockTransaction(
        item_id=item_id, warehouse_id=warehouse_id, qty=delta,
        type=txn_type, reference=reference, note=note, reason_code=reason_code,
    )
    db.add(txn)
    return txn


def available_qty(balance) -> float:
    """Free-to-use quantity (excludes reserved stock)."""
    return max(0.0, (balance.qty or 0.0) - (balance.reserved or 0.0))


def reserve(db: Session, bal: models.StockBalance, qty: float) -> None:
    available = (bal.qty or 0.0) - (bal.reserved or 0.0)
    if qty > available + 1e-9:
        raise HTTPException(status_code=400, detail=(
            f"Insufficient free stock to reserve {qty}: available {available} (on hand {bal.qty}, reserved {bal.reserved})"))
    bal.reserved = (bal.reserved or 0.0) + qty


def release(db: Session, bal: models.StockBalance, qty: float) -> None:
    bal.reserved = max(0.0, (bal.reserved or 0.0) - qty)


def total_qty(db: Session, item_id: int, warehouse_id: int | None = None) -> float:
    q = db.query(models.StockBalance).filter(models.StockBalance.item_id == item_id)
    if warehouse_id is not None:
        q = q.filter(models.StockBalance.warehouse_id == warehouse_id)
    return sum(b.qty for b in q.all())


def next_number(db: Session, model, field: str, prefix: str) -> str:
    last = db.query(model).order_by(model.id.desc()).first()
    n = (last.id + 1) if last else 1
    return f"{prefix}-{n:04d}"


# ---------------------------------------------------------------------------
# Internal barcodes
# ---------------------------------------------------------------------------
# EAN-13 values beginning with 200 are reserved for in-store / internal use.
# We allocate them sequentially and compute the real EAN-13 check digit so the
# codes can be printed and scanned later.
BARCODE_PREFIX = "200"


def ean13_check_digit(data12: str) -> int:
    """Check digit for a 12-digit EAN-13 payload (odd positions ×1, even ×3)."""
    if len(data12) != 12 or not data12.isdigit():
        raise ValueError("EAN-13 payload must be 12 digits")
    total = sum(int(ch) * (1 if i % 2 == 0 else 3) for i, ch in enumerate(data12))
    return (10 - total % 10) % 10


def _format_barcode(sequence: int) -> str:
    if sequence < 1 or sequence > 999_999_999:
        raise HTTPException(500, "Barcode sequence exhausted")
    payload = f"{BARCODE_PREFIX}{sequence:09d}"
    return payload + str(ean13_check_digit(payload))


def _barcode_sequence(db: Session) -> int:
    max_seq = 0
    rows = db.query(models.Item.barcode).filter(models.Item.barcode.like(f"{BARCODE_PREFIX}%")).all()
    for (code,) in rows:
        if not code or len(code) != 13 or not code.isdigit():
            continue
        try:
            max_seq = max(max_seq, int(code[3:12]))
        except ValueError:
            continue
    return max_seq


def generate_barcode(db: Session) -> str:
    return _format_barcode(_barcode_sequence(db) + 1)


def backfill_barcodes(db: Session) -> int:
    """Give every item without a barcode a generated EAN-13. Idempotent."""
    missing = (db.query(models.Item)
               .filter((models.Item.barcode.is_(None)) | (models.Item.barcode == ""))
               .order_by(models.Item.id)
               .all())
    if not missing:
        return 0
    seq = _barcode_sequence(db)
    for item in missing:
        seq += 1
        item.barcode = _format_barcode(seq)
    db.commit()
    return len(missing)


def backfill_item_vendors(db: Session) -> int:
    """Turn free-text item vendors into vendor records and link them as primary.

    Existing vendor names are matched case-insensitively; missing names are
    created so every item vendor can be chosen from the vendor dropdown.
    Idempotent: items that already have a primary vendor are left alone.
    """
    vendors = db.query(models.Vendor).order_by(models.Vendor.id).all()
    by_name: dict[str, int] = {}
    for v in vendors:
        key = (v.name or "").strip().lower()
        if key:
            by_name.setdefault(key, v.id)

    items = (db.query(models.Item)
             .filter(models.Item.primary_vendor_id.is_(None),
                     models.Item.source_vendor.isnot(None),
                     models.Item.source_vendor != "")
             .order_by(models.Item.id)
             .all())
    linked = 0
    for item in items:
        name = (item.source_vendor or "").strip()
        if not name:
            continue
        key = name.lower()
        vendor_id = by_name.get(key)
        if not vendor_id:
            vendor = models.Vendor(name=name)
            db.add(vendor)
            db.flush()
            vendor_id = vendor.id
            by_name[key] = vendor_id
        item.primary_vendor_id = vendor_id
        linked += 1
    if linked:
        db.commit()
    return linked
