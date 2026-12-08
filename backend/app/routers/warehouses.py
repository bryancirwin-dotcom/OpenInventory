from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from ..database import get_db
from .. import models, schemas

router = APIRouter(prefix="/api/warehouses", tags=["warehouses"])


@router.get("", response_model=list[schemas.WarehouseOut])
def list_warehouses(db: Session = Depends(get_db)):
    return db.query(models.Warehouse).order_by(models.Warehouse.code).all()


@router.post("", response_model=schemas.WarehouseOut, status_code=201)
def create_warehouse(payload: schemas.WarehouseIn, db: Session = Depends(get_db)):
    if db.query(models.Warehouse).filter(models.Warehouse.code == payload.code).first():
        raise HTTPException(400, f"Warehouse code {payload.code} already exists")
    wh = models.Warehouse(**payload.model_dump())
    db.add(wh)
    db.commit()
    db.refresh(wh)
    return wh


@router.delete("/{warehouse_id}", status_code=204)
def delete_warehouse(warehouse_id: int, db: Session = Depends(get_db)):
    wh = db.query(models.Warehouse).get(warehouse_id)
    if not wh:
        raise HTTPException(404, "Warehouse not found")
    bal = db.query(models.StockBalance).filter(models.StockBalance.warehouse_id == warehouse_id,
                                               models.StockBalance.qty != 0).first()
    if bal:
        raise HTTPException(400, "Warehouse still holds stock; move or adjust it to zero first")
    db.query(models.StockBalance).filter(models.StockBalance.warehouse_id == warehouse_id).delete()
    db.delete(wh)
    db.commit()
