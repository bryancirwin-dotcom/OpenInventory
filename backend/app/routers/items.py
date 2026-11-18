from fastapi import APIRouter, Depends, HTTPException, Query, File, UploadFile
from fastapi.responses import Response
from sqlalchemy.orm import Session
from sqlalchemy import func
from ..database import get_db
from .. import models, schemas
from ..services import total_qty

router = APIRouter(prefix="/api/items", tags=["items"])


def item_out(db: Session, item: models.Item) -> schemas.ItemOut:
    out = schemas.ItemOut.model_validate(item)
    out.total_qty = total_qty(db, item.id)
    out.superseded_by_sku = None
    if getattr(item, "superseded_by", None):
        tgt = db.query(models.Item).get(item.superseded_by)
        out.superseded_by_sku = tgt.sku if tgt else None
    size = db.query(func.length(models.Item.photo)).filter(models.Item.id == item.id).scalar()
    out.photo_size = int(size or 0)
    out.has_photo = bool(size)
    return out


def check_supersession(db: Session, item_id: int | None, target_id):
    if target_id is None:
        return None
    if target_id == item_id:
        raise HTTPException(400, "An item cannot supersede itself")
    target = db.query(models.Item).get(target_id)
    if not target:
        raise HTTPException(404, "Superseding item not found")
    # reject loops A -> B -> A (or longer)
    seen = 0
    cur = target
    while cur.superseded_by is not None:
        if cur.superseded_by == item_id:
            raise HTTPException(400, "That would create a supersession loop")
        cur = db.query(models.Item).get(cur.superseded_by)
        if cur is None:
            break
        seen += 1
        if seen > 1000:
            break
    return target_id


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


@router.get("/{item_id}/photo")
def item_photo(item_id: int, db: Session = Depends(get_db)):
    row = db.query(models.Item.photo).filter(models.Item.id == item_id).first()
    if not row or row.photo is None:
        raise HTTPException(404, "No photo for this item")
    return Response(content=row.photo, media_type="image/jpeg",
                    headers={"Cache-Control": "public, max-age=300"})


def _process_photo(db: Session, data: bytes) -> bytes:
    """Decode raw image bytes, apply settings (max dimension + JPEG quality), return JPEG bytes."""
    from io import BytesIO
    from PIL import Image
    try:
        img = Image.open(BytesIO(data))
        img.load()
    except Exception:
        raise HTTPException(400, "That file is not a readable image")
    img = img.convert("RGB")
    try:
        from ..settings_store import get_int as settings_get_int
        max_w = max(64, settings_get_int(db, "image_max_width", 1600))
        quality = max(50, min(95, settings_get_int(db, "image_quality", 85)))
    except Exception:
        max_w, quality = 1600, 85
    if max(img.size) > max_w:
        img.thumbnail((max_w, max_w), Image.LANCZOS)
    buf = BytesIO()
    img.save(buf, "JPEG", quality=quality, optimize=True)
    return buf.getvalue()


@router.post("/{item_id}/photo", response_model=schemas.ItemOut)
async def upload_item_photo(item_id: int, file: UploadFile = File(...), db: Session = Depends(get_db)):
    item = db.query(models.Item).get(item_id)
    if not item:
        raise HTTPException(404, "Item not found")
    data = await file.read()
    item.photo = _process_photo(db, data)
    db.commit()
    db.refresh(item)
    return item_out(db, item)


@router.post("/{item_id}/photo-from-url", response_model=schemas.ItemOut)
def upload_item_photo_from_url(item_id: int,
                                payload: dict,
                                db: Session = Depends(get_db)):
    """Download an image from a URL and set it as the item's photo. Supported: http/https URLs."""
    item = db.query(models.Item).get(item_id)
    if not item:
        raise HTTPException(404, "Item not found")
    url = str(payload.get("url") or "").strip()
    if not (url.startswith("http://") or url.startswith("https://")):
        raise HTTPException(400, "url must be http:// or https://")
    import httpx
    try:
        r = httpx.get(url, timeout=20.0, follow_redirects=True, headers={"User-Agent": "OpenInventory/1.0"})
        r.raise_for_status()
    except httpx.HTTPStatusError as exc:
        raise HTTPException(400, f"The URL returned HTTP {exc.response.status_code}")
    except Exception as exc:
        raise HTTPException(400, f"Failed to fetch that URL: {exc}")
    content_type = (r.headers.get("content-type") or "").split(";")[0].strip().lower()
    data = r.content
    if not content_type.startswith("image/"):
        raise HTTPException(400, f"That URL returned {content_type or 'an unknown content type'}, not an image")
    if len(data) > 15_000_000:
        raise HTTPException(400, f"Image is too large ({len(data) // 1_000_000} MB > 15 MB limit)")
    if len(data) < 64:
        raise HTTPException(400, "That URL returned a suspiciously small file")
    item.photo = _process_photo(db, data)
    db.commit()
    db.refresh(item)
    return item_out(db, item)


@router.delete("/{item_id}/photo", response_model=schemas.ItemOut)
def delete_item_photo(item_id: int, db: Session = Depends(get_db)):
    item = db.query(models.Item).get(item_id)
    if not item:
        raise HTTPException(404, "Item not found")
    item.photo = None
    db.commit()
    db.refresh(item)
    return item_out(db, item)


@router.get("/suggest-sku", response_model=dict)
def suggest_sku(prefix: str = "", supersede_sku: str = "", db: Session = Depends(get_db)):
    """Suggest the next sequential SKU for a prefix (or for the same family as a superseded part)."""
    import re
    if supersede_sku:
        ref = db.query(models.Item).filter(models.Item.sku == supersede_sku).first()
        if not ref:
            raise HTTPException(404, f"SKU {supersede_sku!r} not found")
        # derive prefix from reference SKU
        m = re.match(r"^([A-Za-z0-9]+)-", ref.sku)
        if not m:
            raise HTTPException(400, "SKU must start with PREFIX-")
        prefix = m.group(1)
    if not prefix:
        raise HTTPException(400, "prefix or supersede_sku required")

    pattern = re.compile(rf"^{re.escape(prefix)}-(\d+)")
    max_base = 0
    for sku, in db.query(models.Item.sku).all():
        m = pattern.match(sku)
        if m:
            max_base = max(max_base, int(m.group(1)))
    new_base = max_base + 1 if max_base else 1
    # keep consistent width: 4 digits for big families, shorter if family uses 3-digit base and max>=100
    width = max(4, len(str(max_base)) if max_base else 4)
    if max_base and len(str(max_base)) <= 3 and max_base < 100:
        width = 3
    return {"prefix": prefix, "sku": f"{prefix}-{new_base:0{width}d}", "base": new_base}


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
    bom_lines = db.query(models.BOMLine).filter(models.BOMLine.assembly_id == item_id).all()
    bom = [
        {"component_id": l.component_id, "sku": l.component.sku, "name": l.component.name,
         "qty": l.qty, "unit": l.component.unit,
         "unit_cost": l.component.unit_cost,
         "labor_hours": l.labor_hours or 0.0, "labor_cost": l.labor_cost or 0.0}
        for l in bom_lines
    ]
    parts_cost = sum(l["qty"] * (l["unit_cost"] or 0) for l in bom)
    labor_hours = sum(l["labor_hours"] for l in bom)
    labor_cost = sum(l["labor_cost"] for l in bom)
    where_used = [
        {"assembly_id": l.assembly_id, "sku": l.assembly.sku, "name": l.assembly.name,
         "qty": l.qty}
        for l in db.query(models.BOMLine).filter(models.BOMLine.component_id == item_id).all()
    ]
    supersedes = [
        {"id": i.id, "sku": i.sku, "name": i.name}
        for i in db.query(models.Item).filter(models.Item.superseded_by == item_id).all()
    ]
    outputs = (db.query(models.BuildOutput)
               .order_by(models.BuildOutput.id.desc())
               .filter(models.BuildOutput.item_id == item_id)
               .all())
    build_outputs = [{"id": o.id, "serial_number": o.serial_number,
                      "production_order_id": o.production_order_id,
                      "created_at": o.created_at.isoformat() if o.created_at else None} for o in outputs]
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
        "assembly_cost": {
            "parts_cost": round(parts_cost, 2),
            "labor_hours": round(labor_hours, 2),
            "labor_cost": round(labor_cost, 2),
            "total_cost": round(parts_cost + labor_cost, 2),
        },
        "where_used": where_used,
        "supersedes": supersedes,
        "build_outputs": build_outputs,
        "open_pos": open_pos,
        "open_sos": open_sos,
        "recent_transactions": recent,
    }


@router.post("", response_model=schemas.ItemOut, status_code=201)
def create_item(payload: schemas.ItemIn, db: Session = Depends(get_db)):
    if db.query(models.Item).filter(models.Item.sku == payload.sku).first():
        raise HTTPException(400, f"SKU {payload.sku} already exists")
    payload.superseded_by = check_supersession(db, None, payload.superseded_by)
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
    payload.superseded_by = check_supersession(db, item_id, payload.superseded_by)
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


@router.patch("/{item_id}", response_model=schemas.ItemOut)
def patch_item(item_id: int, payload: schemas.ItemPatchIn, db: Session = Depends(get_db)):
    item = db.query(models.Item).get(item_id)
    if not item:
        raise HTTPException(404, "Item not found")
    data = payload.model_dump(exclude_unset=True)
    if "superseded_by" in data and data["superseded_by"] == -1:
        data["superseded_by"] = None
    if "superseded_by" in data:
        data["superseded_by"] = check_supersession(db, item_id, data["superseded_by"])
    for k, v in data.items():
        setattr(item, k, v)
    db.commit()
    db.refresh(item)
    return item_out(db, item)
