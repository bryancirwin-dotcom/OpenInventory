from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func
from sqlalchemy.orm import Session
from ..contact_import import import_contact_info
from ..database import get_db
from .. import models, schemas

router = APIRouter(prefix="/api", tags=["parties"])


@router.get("/vendors", response_model=list[schemas.VendorOut])
def list_vendors(db: Session = Depends(get_db)):
    return db.query(models.Vendor).order_by(models.Vendor.name).all()


@router.post("/vendors/import-contact", response_model=schemas.VendorContactImportOut)
def preview_vendor_contact(payload: schemas.VendorContactImportIn):
    try:
        info = import_contact_info(payload.website)
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    return schemas.VendorContactImportOut(**{k: info[k] for k in ("contact", "email", "phone", "address", "pages_checked")})


@router.post("/vendors/{vendor_id}/import-contact", response_model=schemas.VendorOut)
def import_vendor_contact(vendor_id: int, payload: schemas.VendorWebsiteIn | None = None,
                          db: Session = Depends(get_db)):
    v = db.query(models.Vendor).get(vendor_id)
    if not v:
        raise HTTPException(404, "Vendor not found")
    website = (payload.website if payload and payload.website else "").strip() or (v.website or "").strip()
    try:
        info = import_contact_info(website)
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    added = {key: info[key] for key in ("contact", "email", "phone", "address")
             if not (getattr(v, key) or "").strip() and info.get(key)}
    if not added and (v.website or "").strip():
        raise HTTPException(400, "No new contact details found (existing fields are kept)")
    if website and not (v.website or "").strip():
        v.website = website
    for key, value in added.items():
        setattr(v, key, value)
    db.commit()
    db.refresh(v)
    return v


@router.post("/vendors", response_model=schemas.VendorOut, status_code=201)
def create_vendor(payload: schemas.VendorIn, db: Session = Depends(get_db)):
    name = (payload.name or "").strip()
    if not name:
        raise HTTPException(400, "Vendor name is required")
    existing = (db.query(models.Vendor)
                .filter(func.lower(models.Vendor.name) == name.lower())
                .first())
    if existing:
        return existing
    body = payload.model_dump()
    body["name"] = name
    v = models.Vendor(**body)
    db.add(v)
    db.commit()
    db.refresh(v)
    return v


@router.put("/vendors/{vendor_id}", response_model=schemas.VendorOut)
def update_vendor(vendor_id: int, payload: schemas.VendorIn, db: Session = Depends(get_db)):
    v = db.query(models.Vendor).get(vendor_id)
    if not v:
        raise HTTPException(404, "Vendor not found")
    body = payload.model_dump()
    name = (body.get("name") or "").strip()
    if not name:
        raise HTTPException(400, "Vendor name is required")
    existing = (db.query(models.Vendor)
                .filter(func.lower(models.Vendor.name) == name.lower(),
                        models.Vendor.id != vendor_id)
                .first())
    if existing:
        raise HTTPException(400, "A vendor with this name already exists")
    body["name"] = name
    for k, val in body.items():
        setattr(v, k, val)
    db.commit()
    db.refresh(v)
    return v


@router.delete("/vendors/{vendor_id}", status_code=204)
def delete_vendor(vendor_id: int, db: Session = Depends(get_db)):
    v = db.query(models.Vendor).get(vendor_id)
    if v:
        # Keep items consistent when their supplier is deleted.
        (db.query(models.Item)
         .filter(models.Item.primary_vendor_id == vendor_id)
         .update({models.Item.primary_vendor_id: None}, synchronize_session=False))
        (db.query(models.Item)
         .filter(models.Item.secondary_vendor_id == vendor_id)
         .update({models.Item.secondary_vendor_id: None}, synchronize_session=False))
        db.delete(v)
        db.commit()


@router.get("/customers", response_model=list[schemas.CustomerOut])
def list_customers(db: Session = Depends(get_db)):
    return db.query(models.Customer).order_by(models.Customer.name).all()


@router.post("/customers", response_model=schemas.CustomerOut, status_code=201)
def create_customer(payload: schemas.CustomerIn, db: Session = Depends(get_db)):
    c = models.Customer(**payload.model_dump())
    db.add(c)
    db.commit()
    db.refresh(c)
    return c


@router.put("/customers/{customer_id}", response_model=schemas.CustomerOut)
def update_customer(customer_id: int, payload: schemas.CustomerIn, db: Session = Depends(get_db)):
    c = db.query(models.Customer).get(customer_id)
    if not c:
        from fastapi import HTTPException
        raise HTTPException(404, "Customer not found")
    for k, val in payload.model_dump().items():
        setattr(c, k, val)
    db.commit()
    db.refresh(c)
    return c


@router.delete("/customers/{customer_id}", status_code=204)
def delete_customer(customer_id: int, db: Session = Depends(get_db)):
    c = db.query(models.Customer).get(customer_id)
    if c:
        db.delete(c)
        db.commit()
