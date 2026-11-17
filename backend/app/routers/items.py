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
