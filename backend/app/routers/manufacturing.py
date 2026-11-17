from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from ..database import get_db
from .. import models, schemas
from ..services import apply_stock, next_number, total_qty

router = APIRouter(prefix="/api/bom", tags=["manufacturing"])


@router.get("/{assembly_id}")
def get_bom(assembly_id: int, db: Session = Depends(get_db)):
    assembly = db.query(models.Item).get(assembly_id)
    if not assembly:
        raise HTTPException(404, "Assembly item not found")
    lines = db.query(models.BOMLine).filter(models.BOMLine.assembly_id == assembly_id).all()
    return {
        "assembly_id": assembly.id,
        "assembly_sku": assembly.sku,
        "assembly_name": assembly.name,
        "lines": [
            {"id": l.id, "component_id": l.component_id, "sku": l.component.sku,
             "name": l.component.name, "qty": l.qty, "unit": l.component.unit}
            for l in lines
        ],
    }


@router.put("/{assembly_id}")
def set_bom(assembly_id: int, payload: schemas.BOMSetIn, db: Session = Depends(get_db)):
    assembly = db.query(models.Item).get(assembly_id)
    if not assembly:
        raise HTTPException(404, "Assembly item not found")
    if assembly.item_type not in ("assembly",):
        assembly.item_type = "assembly"
    seen = set()
    for line in payload.lines:
        if line.component_id == assembly_id:
            raise HTTPException(400, "An assembly cannot contain itself")
        if line.component_id in seen:
            raise HTTPException(400, "Duplicate component in BOM")
        if line.qty <= 0:
            raise HTTPException(400, "Component qty must be positive")
        if not db.query(models.Item).get(line.component_id):
            raise HTTPException(404, f"Component item {line.component_id} not found")
        seen.add(line.component_id)
    db.query(models.BOMLine).filter(models.BOMLine.assembly_id == assembly_id).delete()
    for line in payload.lines:
        db.add(models.BOMLine(assembly_id=assembly_id, component_id=line.component_id, qty=line.qty))
    db.commit()
    return get_bom(assembly_id, db)


@router.get("")
def list_boms(db: Session = Depends(get_db)):
    assembly_ids = [r[0] for r in db.query(models.BOMLine.assembly_id).distinct().all()]
    out = []
    for aid in assembly_ids:
        item = db.query(models.Item).get(aid)
        count = db.query(models.BOMLine).filter(models.BOMLine.assembly_id == aid).count()
        if item:
            out.append({"assembly_id": item.id, "sku": item.sku, "name": item.name, "components": count})
    return out
