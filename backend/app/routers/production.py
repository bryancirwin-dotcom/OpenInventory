from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from ..database import get_db
from .. import models, schemas
from ..services import apply_stock, next_number, total_qty

router = APIRouter(prefix="/api/production-orders", tags=["production"])


def prod_out(p: models.ProductionOrder) -> schemas.ProductionOrderOut:
    return schemas.ProductionOrderOut(
        id=p.id, prod_number=p.prod_number, item_id=p.item_id,
        item_name=p.item.name if p.item else None,
        warehouse_id=p.warehouse_id,
        warehouse_code=p.warehouse.code if p.warehouse else None,
        qty=p.qty, status=p.status, created_at=p.created_at,
    )


@router.get("", response_model=list[schemas.ProductionOrderOut])
def list_production_orders(status: str = "", db: Session = Depends(get_db)):
    q = db.query(models.ProductionOrder)
    if status:
        q = q.filter(models.ProductionOrder.status == status)
    return [prod_out(p) for p in q.order_by(models.ProductionOrder.id.desc()).all()]


@router.post("", response_model=schemas.ProductionOrderOut, status_code=201)
def create_production_order(payload: schemas.ProductionOrderIn, db: Session = Depends(get_db)):
    if payload.qty <= 0:
        raise HTTPException(400, "Qty must be positive")
    if not db.query(models.Item).get(payload.item_id):
        raise HTTPException(404, "Item not found")
    if not db.query(models.Warehouse).get(payload.warehouse_id):
        raise HTTPException(404, "Warehouse not found")
    bom_count = db.query(models.BOMLine).filter(models.BOMLine.assembly_id == payload.item_id).count()
    if bom_count == 0:
        raise HTTPException(400, "Item has no bill of materials — define one first")
    p = models.ProductionOrder(
        prod_number=next_number(db, models.ProductionOrder, "prod_number", "PROD"),
        item_id=payload.item_id, warehouse_id=payload.warehouse_id,
        qty=payload.qty, status="draft",
    )
    db.add(p)
    db.commit()
    db.refresh(p)
    return prod_out(p)


@router.post("/{order_id}/complete", response_model=schemas.ProductionOrderOut)
def complete_production_order(order_id: int, db: Session = Depends(get_db)):
    p = db.query(models.ProductionOrder).get(order_id)
    if not p:
        raise HTTPException(404, "Production order not found")
    if p.status != "draft":
        raise HTTPException(400, f"Order is already {p.status}")
    bom = db.query(models.BOMLine).filter(models.BOMLine.assembly_id == p.item_id).all()
    if not bom:
        raise HTTPException(400, "Item has no bill of materials")

    # pre-check component availability so completion is all-or-nothing
    for line in bom:
        need = line.qty * p.qty
        on_hand = total_qty(db, line.component_id, p.warehouse_id)
        if on_hand < need:
            comp = db.query(models.Item).get(line.component_id)
            raise HTTPException(400,
                f"Insufficient {comp.sku if comp else line.component_id}: need {need}, have {on_hand} in warehouse")

    for line in bom:
        apply_stock(db, line.component_id, p.warehouse_id, -line.qty * p.qty,
                    "production_consume", reference=p.prod_number,
                    note=f"Consumed by {p.prod_number}")
    apply_stock(db, p.item_id, p.warehouse_id, p.qty,
                "production", reference=p.prod_number,
                note=f"Produced by {p.prod_number}")
    p.status = "completed"
    db.commit()
    db.refresh(p)
    return prod_out(p)


@router.post("/{order_id}/cancel", response_model=schemas.ProductionOrderOut)
def cancel_production_order(order_id: int, db: Session = Depends(get_db)):
    p = db.query(models.ProductionOrder).get(order_id)
    if not p:
        raise HTTPException(404, "Production order not found")
    if p.status != "draft":
        raise HTTPException(400, f"Cannot cancel a {p.status} order")
    p.status = "cancelled"
    db.commit()
    db.refresh(p)
    return prod_out(p)
