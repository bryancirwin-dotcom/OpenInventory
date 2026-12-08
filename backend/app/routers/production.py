from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session, aliased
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


def _bom_requirements(db, order):
    bom = db.query(models.BOMLine).filter(models.BOMLine.assembly_id == order.item_id).all()
    return [(l.component_id, l.qty * order.qty) for l in bom]


@router.get("/{order_id}/allocation")
def get_allocation(order_id: int, db: Session = Depends(get_db)):
    p = db.query(models.ProductionOrder).get(order_id)
    if not p:
        raise HTTPException(404, "Production order not found")
    allocations = db.query(models.ProductionOrderAllocation).filter(
        models.ProductionOrderAllocation.order_id == order_id).all()
    allocated = {}
    for a in allocations:
        allocated[a.item_id] = allocated.get(a.item_id, 0.0) + a.qty

    out = []
    for component_id, need in _bom_requirements(db, p):
        item = db.query(models.Item).get(component_id)
        bal = (db.query(models.StockBalance)
               .filter(models.StockBalance.item_id == component_id,
                       models.StockBalance.warehouse_id == p.warehouse_id)
               .first())
        on_hand = bal.qty if bal else 0.0
        reserved = bal.reserved if bal else 0.0
        out.append({
            "item_id": component_id,
            "sku": item.sku if item else None,
            "name": item.name if item else None,
            "unit": item.unit if item else "ea",
            "need": need,
            "on_hand": on_hand,
            "reserved_total": reserved,
            "free": on_hand - reserved,
            "allocated_for_order": allocated.get(component_id, 0.0),
        })
    return {"order_id": order_id, "status": p.status, "lines": out}


@router.post("/{order_id}/allocate", response_model=schemas.ProductionOrderOut)
def allocate_production_order(order_id: int, db: Session = Depends(get_db)):
    p = db.query(models.ProductionOrder).get(order_id)
    if not p:
        raise HTTPException(404, "Production order not found")
    if p.status != "draft":
        raise HTTPException(400, f"Order is already {p.status}")

    bom_lines = db.query(models.BOMLine).filter(models.BOMLine.assembly_id == p.item_id).all()
    if not bom_lines:
        raise HTTPException(400, "Item has no bill of materials")

    # all-or-nothing allocation
    needs = [(l.component_id, l.qty * p.qty) for l in bom_lines]
    balances = {}
    for component_id, need in needs:
        bal = (db.query(models.StockBalance)
               .filter(models.StockBalance.item_id == component_id,
                       models.StockBalance.warehouse_id == p.warehouse_id)
               .first())
        free = (bal.qty if bal else 0.0) - (bal.reserved if bal else 0.0)
        if free < need - 1e-9:
            item = db.query(models.Item).get(component_id)
            raise HTTPException(400,
                f"Insufficient free {item.sku if item else component_id}: need {need}, have {free}")
        balances[component_id] = bal

    for component_id, need in needs:
        bal = balances[component_id]
        bal.reserved = (bal.reserved or 0.0) + need
        db.add(models.ProductionOrderAllocation(
            order_id=p.id, item_id=component_id,
            warehouse_id=p.warehouse_id, qty=need,
        ))
    p.status = "allocated"
    db.commit()
    db.refresh(p)
    return prod_out(p)


@router.post("/{order_id}/deallocate", response_model=schemas.ProductionOrderOut)
def deallocate_production_order(order_id: int, db: Session = Depends(get_db)):
    p = db.query(models.ProductionOrder).get(order_id)
    if not p:
        raise HTTPException(404, "Production order not found")
    if p.status != "allocated":
        raise HTTPException(400, "Order is not allocated")

    allocations = db.query(models.ProductionOrderAllocation).filter(
        models.ProductionOrderAllocation.order_id == order_id).all()
    for a in allocations:
        bal = (db.query(models.StockBalance)
               .filter(models.StockBalance.item_id == a.item_id,
                       models.StockBalance.warehouse_id == a.warehouse_id)
               .first())
        if bal:
            bal.reserved = max(0.0, (bal.reserved or 0.0) - a.qty)
    for a in allocations:
        db.delete(a)
    p.status = "draft"
    db.commit()
    db.refresh(p)
    return prod_out(p)


@router.post("/{order_id}/complete", response_model=schemas.ProductionOrderOut)
def complete_production_order(order_id: int,
                              payload: schemas.ProductionOrderCompleteIn | None = None,
                              db: Session = Depends(get_db)):
    p = db.query(models.ProductionOrder).get(order_id)
    if not p:
        raise HTTPException(404, "Production order not found")
    if p.status not in ("draft", "allocated"):
        raise HTTPException(400, f"Order is already {p.status}")
    bom = db.query(models.BOMLine).filter(models.BOMLine.assembly_id == p.item_id).all()
    if not bom:
        raise HTTPException(400, "Item has no bill of materials")
    item = db.query(models.Item).get(p.item_id)
    provided = bool(payload and payload.serials)
    if item and item.trackable:
        if not provided:
            raise HTTPException(400,
                f"{item.sku} is trackable — provide one serial per unit ({int(p.qty)} expected)")
        if len(payload.serials) != int(p.qty):
            raise HTTPException(400,
                f"Serials count mismatch: expected {int(p.qty)}, got {len(payload.serials)}")
        for s in payload.serials:
            if db.query(models.BuildOutput).filter(
                    models.BuildOutput.serial_number == s).first():
                raise HTTPException(400, f"Serial {s} already in use")

    if p.status == "allocated":
        # Consume previously allocated stock — reservation drops with it
        allocations = db.query(models.ProductionOrderAllocation).filter(
            models.ProductionOrderAllocation.order_id == order_id).all()
        for a in allocations:
            bal = (db.query(models.StockBalance)
                   .filter(models.StockBalance.item_id == a.item_id,
                           models.StockBalance.warehouse_id == a.warehouse_id)
                   .first())
            if bal and bal.qty >= a.qty and bal.reserved >= a.qty:
                bal.qty -= a.qty
                bal.reserved -= a.qty
                # write ledger entries the same as normal consume
                db.add(models.StockTransaction(
                    item_id=a.item_id, warehouse_id=a.warehouse_id, qty=-a.qty,
                    type="production_consume", reference=p.prod_number,
                    note=f"Consumed by {p.prod_number}"))
                a.consumed_at = __import__("datetime").datetime.utcnow()
            else:
                raise HTTPException(400,
                    f"Allocated stock for item {a.item_id} no longer exists — cancel and re-allocate")
    else:
        # direct consume from free stock (all-or-nothing pre-check)
        for line in bom:
            need = line.qty * p.qty
            bal = (db.query(models.StockBalance)
                   .filter(models.StockBalance.item_id == line.component_id,
                           models.StockBalance.warehouse_id == p.warehouse_id)
                   .first())
            on_hand = bal.qty if bal else 0.0
            free = (bal.qty if bal else 0.0) - (bal.reserved if bal else 0.0)
            if free < need - 1e-9:
                item = db.query(models.Item).get(line.component_id)
                raise HTTPException(400,
                    f"Insufficient free {item.sku if item else line.component_id}: need {need}, have {free}")
        for line in bom:
            apply_stock(db, line.component_id, p.warehouse_id, -line.qty * p.qty,
                        "production_consume", reference=p.prod_number,
                        note=f"Consumed by {p.prod_number}")

    apply_stock(db, p.item_id, p.warehouse_id, p.qty,
                "production", reference=p.prod_number,
                note=f"Produced by {p.prod_number}")

    # Build outputs: one row per finished unit when serials provided / required
    if provided:
        for serial in payload.serials:
            db.add(models.BuildOutput(
                production_order_id=p.id, item_id=p.item_id,
                serial_number=serial))
    p.status = "completed"
    db.commit()
    db.refresh(p)
    return prod_out(p)


@router.post("/{order_id}/cancel", response_model=schemas.ProductionOrderOut)
def cancel_production_order(order_id: int, db: Session = Depends(get_db)):
    p = db.query(models.ProductionOrder).get(order_id)
    if not p:
        raise HTTPException(404, "Production order not found")
    if p.status not in ("draft", "allocated"):
        raise HTTPException(400, f"Cannot cancel a {p.status} order")
    # deallocate first if allocated
    allocations = db.query(models.ProductionOrderAllocation).filter(
        models.ProductionOrderAllocation.order_id == order_id).all()
    for a in allocations:
        bal = (db.query(models.StockBalance)
               .filter(models.StockBalance.item_id == a.item_id,
                       models.StockBalance.warehouse_id == a.warehouse_id)
               .first())
        if bal:
            bal.reserved = max(0.0, (bal.reserved or 0.0) - a.qty)
    for a in allocations:
        db.delete(a)
    p.status = "cancelled"
    db.commit()
    db.refresh(p)
    return prod_out(p)
