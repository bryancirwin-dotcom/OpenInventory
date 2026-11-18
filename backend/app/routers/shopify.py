"""Shopify integration endpoints — only available if SHOPIFY_SHOP + credentials are set."""
from datetime import datetime
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session
from ..database import get_db
from .. import models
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
            if not item:
                item = models.Item(
                    sku=sku, name=name, description="", item_type="stock",
                    category=p_type or "", unit=unit,
                    barcode=barcode, unit_cost=0.0, unit_price=price,
                    reorder_level=0.0, is_active=True,
                )
                db.add(item)
                db.flush()
                created.append(sku)
                was_new = True
            else:
                item.name = name
                item.unit_price = price
                if barcode:
                    item.barcode = barcode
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
    return {
        "created": created,
        "updated": updated,
        "stock_rows": len(stock_rows),
        "locations_mapped": len(sid_to_wh),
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
