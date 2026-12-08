"""Seed DEMO data: 5 vendors, ~40 DEMO-prefixed products, 2 warehouses, PO history.

Safety rules (enforced by construction):
  * Every demo SKU starts with DEMO- . Every demo vendor/customer/warehouse name or
    code carries the DEMO- prefix. Deleting demo data only ever touches DEMO- rows.
  * This module NEVER reads or modifies real (non-DEMO) rows. It only queries for
    existence checks (idempotence + SKU uniqueness) and writes DEMO- rows.
  * Stock goes through services.apply_stock() so the ledger stays consistent.

Usage:
    python -m app.seed_demo            # seed demo data (no-op if already present)
    python -m app.seed_demo --purge    # delete ONLY DEMO- rows; real data untouched
"""
import sys
from datetime import datetime, timedelta

from .database import SessionLocal, engine, Base, migrate
from . import models
from .services import apply_stock

Base.metadata.create_all(bind=engine)
migrate()

DEMO = "DEMO-"


def _already_seeded(db) -> bool:
    return db.query(models.Item).filter(models.Item.sku.like(DEMO + "%")).count() > 0


# (sku, name, category, unit_cost, unit_price, reorder, item_type)
PRODUCTS = [
    # Fishing
    ("DEMO-FSH-001", "Casting Rod 7' Medium",       "Fishing",     28.50, 59.99, 15, "stock"),
    ("DEMO-FSH-002", "Spinning Reel 3000",          "Fishing",     18.75, 39.99, 20, "stock"),
    ("DEMO-FSH-003", "Braided Line 15 lb 300 yd",   "Fishing",      6.20, 14.99, 40, "stock"),
    ("DEMO-FSH-004", "Fluorocarbon Leader 12 lb",   "Fishing",      4.10,  9.99, 30, "stock"),
    ("DEMO-FSH-005", "Tackle Box 3600",             "Fishing",      9.50, 19.99, 25, "stock"),
    ("DEMO-FSH-006", "Soft Plastic Paddle Tail 4in","Fishing",      0.90,  4.49, 60, "stock"),
    ("DEMO-FSH-007", "Crankbait 2.5in Chartreuse",  "Fishing",      3.40,  8.99, 35, "stock"),
    ("DEMO-FSH-008", "Topwater Popper 3in",         "Fishing",      3.10,  8.49, 30, "stock"),
    ("DEMO-FSH-009", "Jig Head 1/2 oz (6-pk)",      "Fishing",      1.80,  5.99, 50, "stock"),
    ("DEMO-FSH-010", "Minnow Bucket w/ Aerator",    "Fishing",     12.40, 29.99, 10, "stock"),
    # Hunting
    ("DEMO-HNT-001", "Trail Camera 20MP",           "Hunting",     42.00, 89.99, 10, "stock"),
    ("DEMO-HNT-002", "Rangefinder 6x",              "Hunting",     55.00, 119.99, 8, "stock"),
    ("DEMO-HNT-003", "Binoculars 10x42",            "Hunting",     68.00, 149.99, 10, "stock"),
    ("DEMO-HNT-004", "Game Calls Combo",            "Hunting",     14.00, 29.99, 20, "stock"),
    ("DEMO-HNT-005", "Scent Eliminator 16 oz",      "Hunting",      7.30, 15.99, 25, "stock"),
    ("DEMO-HNT-006", "Hunting Blind 2-Person",      "Hunting",     75.00, 169.99, 6, "stock"),
    ("DEMO-HNT-007", "Tree Stand Climber",          "Hunting",     95.00, 219.99, 6, "stock"),
    ("DEMO-HNT-008", "Field Dressing Kit",          "Hunting",     16.50, 34.99, 15, "stock"),
    # Camping
    ("DEMO-CMP-001", "2-Person Tent",               "Camping",     58.00, 129.99, 12, "stock"),
    ("DEMO-CMP-002", "Sleeping Bag 20F",            "Camping",     34.00, 74.99, 15, "stock"),
    ("DEMO-CMP-003", "Sleeping Pad Insulated",      "Camping",     21.00, 49.99, 15, "stock"),
    ("DEMO-CMP-004", "Camp Stove Propane Single",   "Camping",     22.50, 44.99, 12, "stock"),
    ("DEMO-CMP-005", "Cookware Set 8 pc",           "Camping",     38.00, 84.99, 10, "stock"),
    ("DEMO-CMP-006", "Headlamp 300 lm",             "Camping",      9.50, 22.99, 30, "stock"),
    ("DEMO-CMP-007", "Cooler 45 qt",                "Camping",     55.00, 119.99, 10, "stock"),
    ("DEMO-CMP-008", "Camp Chair Folding",          "Camping",     13.50, 29.99, 20, "stock"),
    # Accessories
    ("DEMO-ACC-001", "Stringer Clip-Lock 24in",     "Accessories",  1.50,  4.99, 50, "stock"),
    ("DEMO-ACC-002", "Pliers 6.5in Split Ring",     "Accessories",  7.80, 16.99, 30, "stock"),
    ("DEMO-ACC-003", "Fish Grip Scale 50 lb",       "Accessories",  9.00, 19.99, 25, "stock"),
    ("DEMO-ACC-004", "Waterproof Bag 10L",          "Accessories",  6.00, 14.99, 40, "stock"),
    ("DEMO-ACC-005", "Dry Box for Electronics",     "Accessories",  8.40, 17.99, 25, "stock"),
    ("DEMO-ACC-006", "NRS Whistle + Compass",       "Accessories",  2.20,  6.99, 40, "stock"),
    # Apparel
    ("DEMO-APP-001", "Polarized Sunglasses",        "Apparel",      6.50, 14.99, 35, "stock"),
    ("DEMO-APP-002", "Neck Gaiter UV",              "Apparel",      2.80,  8.99, 45, "stock"),
    ("DEMO-APP-003", "Field Hat Vented",            "Apparel",      5.20, 12.99, 40, "stock"),
    ("DEMO-APP-004", "Wading Belt",                 "Apparel",      6.80, 15.99, 25, "stock"),
    # Assemblies (demo BOM)
    ("DEMO-ASM-001", "Beginner Fishing Kit",        "Fishing",     45.00, 109.99, 10, "assembly"),
    ("DEMO-ASM-002", "Weekend Camping Kit",         "Camping",     96.00, 229.99, 8, "assembly"),
    ("DEMO-ASM-003", "Deer Season Starter Kit",     "Hunting",     97.00, 229.99, 8, "assembly"),
]

VENDORS = [
    ("DEMO- Acme Fishing Tackle Co.", "Bob Acme",  "sales@acme-demo.example.com", "555-0401", "12 Tackle Row, Demo City"),
    ("DEMO- Trailhead Outdoor Supply", "Dana Hill", "orders@trailhead-demo.example.com", "555-0402", "88 Ridge Road, Demo City"),
    ("DEMO- Lakeshore Bait & Tackle", "Pat Shore","pat@lakeshore-demo.example.com", "555-0403", "3 Pier Street, Demo City"),
    ("DEMO- Northwoods Distribution",  "Lee North", "lee@northwoods-demo.example.com", "555-0404", "400 Timber Lane, Demo City"),
    ("DEMO- CampCraft Manufacturing",  "Rae Craft", "rae@campcraft-demo.example.com", "555-0405", "27 Assembly Park, Demo City"),
]

# demo purchase-order history: (vendor_index, [(sku, qty, cost)], po_status, qty_received_ratio)
PO_HISTORY = [
    (0, [("DEMO-FSH-001", 40, 28.50), ("DEMO-FSH-002", 50, 18.75)], "received", 1.0),
    (1, [("DEMO-HNT-003", 25, 68.00), ("DEMO-HNT-004", 40, 14.00)], "received", 1.0),
    (2, [("DEMO-FSH-003", 120, 6.20), ("DEMO-FSH-004", 90, 4.10), ("DEMO-FSH-005", 60, 9.50)], "received", 1.0),
    (3, [("DEMO-CMP-001", 30, 58.00), ("DEMO-CMP-002", 40, 34.00)], "ordered", 0.0),
    (0, [("DEMO-FSH-006", 240, 0.90), ("DEMO-FSH-009", 150, 1.80)], "ordered", 0.0),
    (4, [("DEMO-ASM-001", 25, 45.00), ("DEMO-ASM-002", 15, 96.00)], "partial", 0.5),
]


def seed() -> int:
    db = SessionLocal()
    try:
        if _already_seeded(db):
            print("Demo data already present (DEMO- SKUs found) — skipping.")
            return 0
        # exists-check to avoid SKU collision with real data (never modify it)
        skus = [p[0] for p in PRODUCTS]
        clashes = db.query(models.Item.sku).filter(models.Item.sku.in_(skus)).all()
        if clashes:
            print(f"Refusing to seed: SKUs already exist: {[c[0] for c in clashes]}")
            return 1

        main = db.query(models.Warehouse).filter(models.Warehouse.code == "DEMO-MAIN").first()
        if not main:
            main = models.Warehouse(code="DEMO-MAIN", name="DEMO Main Warehouse")
            db.add(main)
        west = db.query(models.Warehouse).filter(models.Warehouse.code == "DEMO-WEST").first()
        if not west:
            west = models.Warehouse(code="DEMO-WEST", name="DEMO West Warehouse")
            db.add(west)
        db.flush()

        # vendors
        vendors = []
        for name, contact, email, phone, address in VENDORS:
            v = models.Vendor(name=name, contact=contact, email=email, phone=phone, address=address)
            db.add(v)
            vendors.append(v)
        db.flush()

        # products
        items = {}
        for sku, name, category, cost, price, reorder, item_type in PRODUCTS:
            it = models.Item(sku=sku, name=name, category=category, unit="ea",
                             item_type=item_type, unit_cost=cost, unit_price=price,
                             reorder_level=reorder, barcode="DEMO" + sku[-3:] + "0000",
                             description=f"DEMO ITEM — {name}")
            db.add(it)
            items[sku] = it
        db.flush()

        # BOMs for assemblies (components must be DEMO too)
        boms = [
            ("DEMO-ASM-001", [("DEMO-FSH-001", 1), ("DEMO-FSH-002", 1), ("DEMO-FSH-005", 1)]),
            ("DEMO-ASM-002", [("DEMO-CMP-001", 1), ("DEMO-CMP-002", 1), ("DEMO-CMP-003", 1), ("DEMO-CMP-004", 1)]),
            ("DEMO-ASM-003", [("DEMO-HNT-001", 1), ("DEMO-HNT-003", 1), ("DEMO-HNT-004", 1)]),
        ]
        for asm_sku, components in boms:
            for comp_sku, qty in components:
                db.add(models.BOMLine(assembly_id=items[asm_sku].id,
                                      component_id=items[comp_sku].id, qty=qty))
        db.flush()

        # opening stock (MAIN gets the bulk; WEST gets a smaller pool)
        for sku, _n, _c, _p, _r, item_type in PRODUCTS:
            if item_type == "assembly":
                continue
            wh_qty = 120 if sku.startswith(("DEMO-FSH", "DEMO-ACC")) else 60
            apply_stock(db, items[sku].id, main.id, wh_qty, "adjust",
                        reference="DEMO-OPENING", note="DEMO opening balance")
            if sku in ("DEMO-FSH-001", "DEMO-FSH-002", "DEMO-CMP-001", "DEMO-HNT-001"):
                apply_stock(db, items[sku].id, west.id, wh_qty // 2, "adjust",
                            reference="DEMO-OPENING", note="DEMO opening balance")
        # assemblies get a small ready-stock pool
        apply_stock(db, items["DEMO-ASM-001"].id, main.id, 15, "adjust",
                    reference="DEMO-OPENING", note="DEMO opening balance")
        db.flush()

        # purchase-order history (DEMO-PO-0001 …)
        po_seq = 1
        for v_idx, lines, true_status, ratio in PO_HISTORY:
            po_number = f"DEMO-PO-{po_seq:04d}"
            po_seq += 1
            age = timedelta(days=(len(PO_HISTORY) - po_seq + 2) * 3)
            created = datetime.utcnow() - age
            po = models.PurchaseOrder(po_number=po_number, vendor_id=vendors[v_idx].id,
                                      status=("received" if true_status == "received" else "ordered"),
                                      terms="Net 30", created_at=created,
                                      note="DEMO purchase order")
            db.add(po)
            db.flush()
            for sku, qty, cost in lines:
                line = models.PurchaseOrderLine(po_id=po.id, item_id=items[sku].id,
                                                qty_ordered=qty, qty_received=0.0,
                                                unit_cost=cost)
                db.add(line)
                db.flush()
                recv = qty * ratio
                if recv > 0:
                    line.qty_received = recv
                    apply_stock(db, items[sku].id, main.id, recv, "receipt",
                                reference=po_number, note=f"DEMO receipt against {po_number}")
            if ratio >= 1.0:
                po.status = "received"
            elif ratio > 0:
                po.status = "ordered"  # partial receipts are still open orders
            db.add(models.PurchaseOrderRevision(po_id=po.id, changed_at=created,
                                                summary="DEMO: order created"))
        db.commit()
        print(f"Seeded DEMO data: 2 warehouses, {len(PRODUCTS)} products, "
              f"{len(VENDORS)} vendors, {len(PO_HISTORY)} purchase orders, opening stock.")
        return 0
    finally:
        db.close()


def _delete_demo(db) -> int:
    """Delete ONLY DEMO- rows. Returns count of deleted items."""
    demo_items = db.query(models.Item).filter(models.Item.sku.like(DEMO + "%")).all()
    if not demo_items:
        print("No DEMO items found — nothing to purge.")
        return 0
    demo_item_ids = [i.id for i in demo_items]

    # 1. stock ledger + balances for demo items
    db.query(models.StockTransaction).filter(models.StockTransaction.item_id.in_(demo_item_ids)).delete(synchronize_session=False)
    db.query(models.StockBalance).filter(models.StockBalance.item_id.in_(demo_item_ids)).delete(synchronize_session=False)
    # 2. demo POs and their lines/revisions (by DEMO-PO- number or demo lines)
    demo_lines = db.query(models.PurchaseOrderLine).filter(models.PurchaseOrderLine.item_id.in_(demo_item_ids)).all()
    demo_po_ids = {l.po_id for l in demo_lines}
    demo_pos = db.query(models.PurchaseOrder).filter(models.PurchaseOrder.po_number.like("DEMO-PO-%")).all()
    demo_po_ids |= {p.id for p in demo_pos}
    if demo_po_ids:
        db.query(models.PurchaseOrderRevision).filter(models.PurchaseOrderRevision.po_id.in_(demo_po_ids)).delete(synchronize_session=False)
        db.query(models.PurchaseOrderLine).filter(models.PurchaseOrderLine.po_id.in_(demo_po_ids)).delete(synchronize_session=False)
        db.query(models.PurchaseOrder).filter(models.PurchaseOrder.id.in_(demo_po_ids)).delete(synchronize_session=False)
    # 3. BOM lines touching demo items
    db.query(models.BOMLine).filter(
        (models.BOMLine.assembly_id.in_(demo_item_ids)) | (models.BOMLine.component_id.in_(demo_item_ids))
    ).delete(synchronize_session=False)
    # 4. any remaining demo-referencing revisions/items themselves
    db.query(models.Item).filter(models.Item.id.in_(demo_item_ids)).delete(synchronize_session=False)
    # 5. demo warehouses (only those with code DEMO-)
    db.query(models.Warehouse).filter(models.Warehouse.code.like("DEMO-%")).delete(synchronize_session=False)
    # 6. demo vendors
    db.query(models.Vendor).filter(models.Vendor.name.like("DEMO-%")).delete(synchronize_session=False)
    db.commit()
    print(f"Purged DEMO data: {len(demo_item_ids)} items, "
          f"{len(demo_po_ids)} purchase orders, DEMO warehouses and vendors removed.")
    return 0


def purge() -> int:
    db = SessionLocal()
    try:
        return _delete_demo(db)
    finally:
        db.close()


if __name__ == "__main__":
    if "--purge" in sys.argv[1:]:
        raise SystemExit(purge())
    raise SystemExit(seed())
