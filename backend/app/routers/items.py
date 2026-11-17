from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session
from sqlalchemy import func
from ..database import get_db
from .. import models, schemas
from ..services import total_qty

router = APIRouter(prefix="/api/items", tags=["items"])


def item_out(db: Session, item: models.Item) -> schemas.ItemOut:
    out = schemas.ItemOut.model_validate(item)
    out.total_qty = total_qty(db, item.id)
    return out


@router.get("", response_model=list[schemas.ItemOut])
def list_items(search: str = Query(default=""), category: str = Query(default=""),
               include_inactive: bool = Query(default=False), db: Session = Depends(get_db)):
    q = db.query(models.Item)
    if not include_inactive:
        q = q.filter(models.Item.is_active.is_(True))
    if search:
        like = f"%{search}%"
        q = q.filter((models.Item.sku.ilike(like)) | (models.Item.name.ilike(like)) |
                     (models.Item.barcode == search) | (models.Item.description.ilike(like)))
    if category:
        q = q.filter(models.Item.category == category)
    return [item_out(db, i) for i in q.order_by(models.Item.sku).all()]


@router.get("/categories", response_model=list[str])
def list_categories(db: Session = Depends(get_db)):
    rows = db.query(models.Item.category).distinct().order_by(models.Item.category).all()
    return [r[0] for r in rows if r[0]]


@router.get("/by-barcode/{barcode}", response_model=schemas.ItemOut)
def by_barcode(barcode: str, db: Session = Depends(get_db)):
    item = db.query(models.Item).filter(models.Item.barcode == barcode).first()
    if not item:
        raise HTTPException(404, "No item with that barcode")
    return item_out(db, item)


@router.get("/{item_id}", response_model=schemas.ItemOut)
def get_item(item_id: int, db: Session = Depends(get_db)):
    item = db.query(models.Item).get(item_id)
    if not item:
        raise HTTPException(404, "Item not found")
    return item_out(db, item)


@router.get("/{item_id}/detail")
def item_detail(item_id: int, db: Session = Depends(get_db)):
    """Aggregate 'inquiry screen' for one part: stock, BOM, where-used, orders, ledger."""
    item = db.query(models.Item).get(item_id)
    if not item:
        raise HTTPException(404, "Item not found")
    out = item_out(db, item)

    stock = [
        {"warehouse_id": b.warehouse_id, "warehouse_code": b.warehouse.code,
         "warehouse_name": b.warehouse.name, "qty": b.qty}
        for b in db.query(models.StockBalance).filter(models.StockBalance.item_id == item_id).all()
    ]
    bom = [
        {"component_id": l.component_id, "sku": l.component.sku, "name": l.component.name,
         "qty": l.qty, "unit": l.component.unit}
        for l in db.query(models.BOMLine).filter(models.BOMLine.assembly_id == item_id).all()
    ]
    where_used = [
        {"assembly_id": l.assembly_id, "sku": l.assembly.sku, "name": l.assembly.name,
         "qty": l.qty}
        for l in db.query(models.BOMLine).filter(models.BOMLine.component_id == item_id).all()
    ]
    open_pos = [
        {"po_number": po.po_number, "vendor_name": po.vendor.name if po.vendor else None,
         "status": po.status, "qty_ordered": line.qty_ordered, "qty_received": line.qty_received,
         "unit_cost": line.unit_cost}
        for line, po in db.query(models.PurchaseOrderLine, models.PurchaseOrder)
        .join(models.PurchaseOrder, models.PurchaseOrder.id == models.PurchaseOrderLine.po_id)
        .filter(models.PurchaseOrderLine.item_id == item_id,
                models.PurchaseOrder.status.in_(["draft", "ordered"]))
        .all()
    ]
    open_sos = [
        {"so_number": so.so_number, "customer_name": so.customer.name if so.customer else None,
         "status": so.status, "qty_ordered": line.qty_ordered, "qty_shipped": line.qty_shipped,
         "unit_price": line.unit_price}
        for line, so in db.query(models.SalesOrderLine, models.SalesOrder)
        .join(models.SalesOrder, models.SalesOrder.id == models.SalesOrderLine.so_id)
        .filter(models.SalesOrderLine.item_id == item_id,
                models.SalesOrder.status.in_(["draft", "confirmed"]))
        .all()
    ]
    recent = [
        {"id": t.id, "type": t.type, "qty": t.qty,
         "warehouse_code": t.warehouse.code if t.warehouse else None,
         "reference": t.reference, "note": t.note,
         "created_at": t.created_at.isoformat() if t.created_at else None}
        for t in db.query(models.StockTransaction)
        .filter(models.StockTransaction.item_id == item_id)
        .order_by(models.StockTransaction.id.desc()).limit(20).all()
    ]

    return {
        "item": out.model_dump(),
        "stock": stock,
        "bom": bom,
        "where_used": where_used,
        "open_pos": open_pos,
        "open_sos": open_sos,
        "recent_transactions": recent,
    }


@router.post("", response_model=schemas.ItemOut, status_code=201)
def create_item(payload: schemas.ItemIn, db: Session = Depends(get_db)):
    if db.query(models.Item).filter(models.Item.sku == payload.sku).first():
        raise HTTPException(400, f"SKU {payload.sku} already exists")
    item = models.Item(**payload.model_dump())
    db.add(item)
    db.commit()
    db.refresh(item)
    return item_out(db, item)


@router.put("/{item_id}", response_model=schemas.ItemOut)
def update_item(item_id: int, payload: schemas.ItemIn, db: Session = Depends(get_db)):
    item = db.query(models.Item).get(item_id)
    if not item:
        raise HTTPException(404, "Item not found")
    clash = db.query(models.Item).filter(models.Item.sku == payload.sku, models.Item.id != item_id).first()
    if clash:
        raise HTTPException(400, f"SKU {payload.sku} already used by another item")
    for k, v in payload.model_dump().items():
        setattr(item, k, v)
    db.commit()
    db.refresh(item)
    return item_out(db, item)


@router.delete("/{item_id}", status_code=204)
def delete_item(item_id: int, db: Session = Depends(get_db)):
    item = db.query(models.Item).get(item_id)
    if not item:
        raise HTTPException(404, "Item not found")
    # Soft delete to preserve transaction history
    item.is_active = False
    db.commit()
