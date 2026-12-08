from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from ..database import get_db
from .. import models, schemas

router = APIRouter(prefix="/api/vendors/{vendor_id}/parts", tags=["vendor-catalog"])


def part_out(db: Session, vp: models.VendorPart) -> schemas.VendorPartOut:
    return schemas.VendorPartOut(
        id=vp.id, vendor_id=vp.vendor_id, item_id=vp.item_id,
        vendor_part_number=vp.vendor_part_number or "",
        unit_cost=vp.unit_cost, lead_time_days=vp.lead_time_days,
        is_preferred=vp.is_preferred,
        sku=vp.item.sku if vp.item else None,
        name=vp.item.name if vp.item else None,
        unit=vp.item.unit if vp.item else "ea",
        pack_quantity=vp.pack_quantity or 1.0,
        price_breaks=[schemas.VendorPriceBreakIn(min_qty=b.min_qty, unit_cost=b.unit_cost)
                      for b in (vp.price_breaks or [])],
    )


def _check_vendor_item(db: Session, vendor_id: int, item_id: int):
    if not db.query(models.Vendor).get(vendor_id):
        raise HTTPException(404, "Vendor not found")
    if not db.query(models.Item).get(item_id):
        raise HTTPException(404, "Item not found")


@router.get("", response_model=list[schemas.VendorPartOut])
def list_vendor_parts(vendor_id: int, db: Session = Depends(get_db)):
    if not db.query(models.Vendor).get(vendor_id):
        raise HTTPException(404, "Vendor not found")
    rows = (db.query(models.VendorPart)
            .filter(models.VendorPart.vendor_id == vendor_id)
            .join(models.Item)
            .order_by(models.Item.sku)
            .all())
    return [part_out(db, r) for r in rows]


@router.post("", response_model=schemas.VendorPartOut, status_code=201)
def add_vendor_part(vendor_id: int, payload: schemas.VendorPartIn, db: Session = Depends(get_db)):
    _check_vendor_item(db, vendor_id, payload.item_id)
    if db.query(models.VendorPart).filter(
            models.VendorPart.vendor_id == vendor_id,
            models.VendorPart.item_id == payload.item_id).first():
        raise HTTPException(400, "That item is already in this vendor's catalog — edit it instead")
    vp = models.VendorPart(vendor_id=vendor_id, **payload.model_dump(exclude={"price_breaks"}))
    db.add(vp)
    db.flush()  # need vp.id for price breaks
    for b in payload.price_breaks:
        if b.min_qty <= 0:
            raise HTTPException(400, "Price break quantity must be positive")
        db.add(models.VendorPriceBreak(vendor_part_id=vp.id, min_qty=b.min_qty, unit_cost=b.unit_cost))
    if payload.is_preferred:
        db.query(models.VendorPart).filter(
            models.VendorPart.item_id == payload.item_id,
            models.VendorPart.vendor_id != vendor_id).update({"is_preferred": False})
    db.commit()
    db.refresh(vp)
    return part_out(db, vp)


@router.put("/{part_id}", response_model=schemas.VendorPartOut)
def update_vendor_part(vendor_id: int, part_id: int, payload: schemas.VendorPartIn,
                       db: Session = Depends(get_db)):
    vp = db.query(models.VendorPart).get(part_id)
    if not vp or vp.vendor_id != vendor_id:
        raise HTTPException(404, "Vendor catalog entry not found")
    _check_vendor_item(db, vendor_id, payload.item_id)
    # renaming the item on the row — guard against duplicates
    dup = db.query(models.VendorPart).filter(
        models.VendorPart.vendor_id == vendor_id,
        models.VendorPart.item_id == payload.item_id,
        models.VendorPart.id != part_id).first()
    if dup:
        raise HTTPException(400, "That item is already in this vendor's catalog")
    for k, v in payload.model_dump(exclude={"price_breaks"}).items():
        setattr(vp, k, v)
    # replace the price-break set entirely — simpler semantics for the UI
    db.query(models.VendorPriceBreak).filter(
        models.VendorPriceBreak.vendor_part_id == vp.id).delete()
    for b in payload.price_breaks:
        if b.min_qty <= 0:
            raise HTTPException(400, "Price break quantity must be positive")
        db.add(models.VendorPriceBreak(vendor_part_id=vp.id, min_qty=b.min_qty, unit_cost=b.unit_cost))
    if payload.is_preferred:
        db.query(models.VendorPart).filter(
            models.VendorPart.item_id == payload.item_id,
            models.VendorPart.id != part_id).update({"is_preferred": False})
    db.commit()
    db.refresh(vp)
    return part_out(db, vp)


@router.delete("/{part_id}", status_code=204)
def delete_vendor_part(vendor_id: int, part_id: int, db: Session = Depends(get_db)):
    vp = db.query(models.VendorPart).get(part_id)
    if not vp or vp.vendor_id != vendor_id:
        raise HTTPException(404, "Vendor catalog entry not found")
    db.delete(vp)
    db.commit()
