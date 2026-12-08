"""Shopify integration endpoints — only available if SHOPIFY_SHOP + credentials are set."""
from datetime import datetime
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session
from ..database import get_db
from .. import models
from ..services import generate_barcode, backfill_item_vendors
from ..shopify_client import (
    is_configured, list_locations, list_products, get_inventory_levels,
)

router = APIRouter(prefix="/api/shopify", tags=["shopify"])


class LocationMapIn(BaseModel):
    shopify_location_id: str
    # 0 removes mapping
    warehouse_id: int = 0


def _require_shopify():
    if not is_configured():
        raise HTTPException(503, "Shopify is not configured")


@router.get("/status")
def status():
    if not is_configured():
        return {"configured": False, "connected": False, "error": "Shopify not configured"}
    try:
        locs = list_locations()
        return {"configured": True, "connected": True, "location_count": len(locs)}
    except Exception as exc:
        return {"configured": True, "connected": False, "error": str(exc)}


@router.get("/locations")
def shopify_locations(db: Session = Depends(get_db)):
    _require_shopify()
    locs = list_locations()
    out = []
    for loc in locs:
        sid = str(loc["id"])
        row = db.query(models.ShopifyLocation).filter_by(shopify_location_id=sid).first()
        out.append({
            "shopify_location_id": sid,
            "name": loc.get("name") or {},
            "city": loc.get("city", ""),
            "country": loc.get("country", ""),
            "legacy": loc.get("legacy", False),
            "active": loc.get("active", False),
            "warehouse_id": row.warehouse_id if row else None,
        })
    return out


@router.post("/locations/map")
def shopify_map_location(payload: LocationMapIn, db: Session = Depends(get_db)):
    _require_shopify()
    loc = db.query(models.ShopifyLocation).filter_by(shopify_location_id=payload.shopify_location_id).first()
    if payload.warehouse_id == 0:
        if loc:
            db.delete(loc)
            db.commit()
        return {"ok": True, "mapped": False}
    if not db.query(models.Warehouse).get(payload.warehouse_id):
        raise HTTPException(404, "Warehouse not found")
    if not loc:
        locs = list_locations()
        match = next((l for l in locs if str(l["id"]) == payload.shopify_location_id), None)
        if not match:
            raise HTTPException(404, "Shopify location not found")
        loc = models.ShopifyLocation(
            shopify_location_id=str(match["id"]),
            shopify_location_name=match.get("name") or "")
        db.add(loc)
    loc.warehouse_id = payload.warehouse_id
    db.commit()
    return {"ok": True, "mapped": True, "warehouse_id": loc.warehouse_id}


def _fetch_all_inventory_levels():
    locs = list_locations()
    location_ids = [int(l["id"]) for l in locs if l.get("active", False)]
    return get_inventory_levels(location_ids)


@router.post("/import")
def shopify_import(dry_run: bool = False, db: Session = Depends(get_db)):
    _require_shopify()
    if dry_run:
        return _import_preview(db)

    products = list_products()
    locs = list_locations()
    sid_to_wh = {}
    for row in db.query(models.ShopifyLocation).filter(models.ShopifyLocation.warehouse_id.is_not(None)).all():
        sid_to_wh[str(row.shopify_location_id)] = row.warehouse_id

    all_inventory = _fetch_all_inventory_levels()
    inv_by_item: dict[int, list] = {}
    for lv in all_inventory:
        iid = lv.get("inventory_item_id")
        if iid is not None:
            inv_by_item.setdefault(int(iid), []).append(lv)

    created = []
    updated = []
    stock_rows = []
    for product in products:
        p_title = product.get("title", "").strip()
        p_handle = product.get("handle", "").strip()
        p_vendor = product.get("vendor", "").strip()
        p_type = product.get("product_type", "").strip()
        for variant in product.get("variants", []):
            sku = (variant.get("sku") or "").strip()
            if not sku:
                continue
            variant_title = (variant.get("title") or "").strip()
            name = p_title if not variant_title or variant_title == "Default Title" else f"{p_title} — {variant_title}"
            price = float(variant.get("price") or 0)
            barcode = (variant.get("barcode") or "").strip()
            inventory_item_id = variant.get("inventory_item_id")
            weight = variant.get("weight") or 0.0
            unit = "ea"  # Shopify does not give us unit of measure per variant consistently

            item = db.query(models.Item).filter(models.Item.sku == sku).first()
            was_new = False
            if not barcode:
                barcode = item.barcode if item and item.barcode else generate_barcode(db)
            base_kwargs = dict(
                name=name,
                item_type="stock",
                category=p_type or "",
                unit=unit,
                barcode=barcode,
                unit_price=price,
                reorder_level=0.0,
                is_active=True,
                source="shopify",
                source_vendor=p_vendor or "",
            )
            if not item:
                item = models.Item(sku=sku, description="", unit_cost=0.0, **base_kwargs)
                db.add(item)
                db.flush()
                created.append(sku)
                was_new = True
            else:
                for k, v in base_kwargs.items():
                    setattr(item, k, v)
                updated.append(sku)

            for lv in inv_by_item.get(inventory_item_id, []):
                sid = str(lv.get("location_id"))
                wh_id = sid_to_wh.get(sid)
                if wh_id is None:
                    continue
                available = float(lv.get("available") or 0.0)
                bal = (db.query(models.StockBalance)
                       .filter(models.StockBalance.item_id == item.id,
                               models.StockBalance.warehouse_id == wh_id)
                       .first())
                if bal:
                    from ..services import apply_stock
                    apply_stock(db, item.id, wh_id, available - bal.qty,
                                "adjust", reference="SHOPIFY-IMPORT",
                                note="Imported from Shopify inventory")
                else:
                    db.add(models.StockBalance(item_id=item.id, warehouse_id=wh_id, qty=available))
                    db.add(models.StockTransaction(
                        item_id=item.id, warehouse_id=wh_id, qty=available,
                        type="receipt", reference="SHOPIFY-IMPORT",
                        note="Initial stock from Shopify import"))
                stock_rows.append({"sku": sku, "warehouse_id": wh_id, "qty": available})

    db.commit()
    vendor_links = backfill_item_vendors(db)
    return {
        "created": created,
        "updated": updated,
        "stock_rows": len(stock_rows),
        "locations_mapped": len(sid_to_wh),
        "vendor_links": vendor_links,
    }


def _import_preview(db: Session):
    products = list_products()
    skus = set()
    variants_with_sku = 0
    variants_no_sku = 0
    for p in products:
        for v in p.get("variants", []):
            sku = (v.get("sku") or "").strip()
            if sku:
                variants_with_sku += 1
                skus.add(sku)
            else:
                variants_no_sku += 1
    locs = list_locations()
    mapped = (db.query(models.ShopifyLocation)
              .filter(models.ShopifyLocation.warehouse_id.is_not(None))
              .count())
    return {
        "product_count": len(products),
        "variants_with_sku": variants_with_sku,
        "variants_no_sku": variants_no_sku,
        "unique_skus": len(skus),
        "locations_total": len(locs),
        "locations_mapped": mapped,
        "unmapped_skus_in_oi": sum(
            1 for s in skus if db.query(models.Item).filter(models.Item.sku == s).first() is None
        ),
    }


@router.get("/import-vendors")
def import_vendors(db: Session = Depends(get_db)):
    """Distinct source vendors for Shopify-imported items, with counts and stock stats."""
    rows = (db.query(models.Item.source_vendor, models.Item.id)
            .filter(models.Item.source == "shopify")
            .all())
    ids_by_vendor: dict[str, list[int]] = {}
    for vendor, item_id in rows:
        ids_by_vendor.setdefault(vendor or "", []).append(item_id)

    out = []
    for vendor, id_list in ids_by_vendor.items():
        if not id_list:
            continue
        balances = db.query(models.StockBalance).filter(models.StockBalance.item_id.in_(id_list)).all()
        items = db.query(models.Item).filter(models.Item.id.in_(id_list)).all()
        cost_by_id = {i.id: i.unit_cost for i in items}
        total_qty = sum(b.qty for b in balances)
        total_value = sum(b.qty * cost_by_id.get(b.item_id, 0) for b in balances)
        out.append({
            "vendor": vendor,
            "count": len(id_list),
            "total_qty": total_qty,
            "total_value": round(total_value, 2),
        })
    return sorted(out, key=lambda v: v["vendor"].lower())


@router.get("/imports")
def shopify_imports(vendor: str = "all", search: str = "", limit: int = 1000,
                    db: Session = Depends(get_db)):
    """List Shopify-imported items, optionally filtered by source vendor."""
    q = db.query(models.Item).filter(models.Item.source == "shopify")
    if vendor and vendor != "all":
        q = q.filter(models.Item.source_vendor == vendor)
    if search:
        like = f"%{search}%"
        q = q.filter((models.Item.sku.ilike(like)) |
                     (models.Item.name.ilike(like)) |
                     (models.Item.barcode == search))
    out = []
    for item in q.order_by(models.Item.sku).limit(limit).all():
        total = sum(b.qty for b in item.stock)
        out.append({
            "id": item.id,
            "sku": item.sku,
            "name": item.name,
            "source_vendor": item.source_vendor,
            "category": item.category,
            "unit": item.unit,
            "barcode": item.barcode,
            "unit_price": item.unit_price,
            "unit_cost": item.unit_cost,
            "on_hand": total,
            "has_photo": bool(item.photo),
            "is_active": item.is_active,
        })
    return out
