"""Seed the database with demo data. Safe to run repeatedly (no-op if items exist)."""
from .database import SessionLocal, engine, Base, migrate
from . import models
from .services import apply_stock

Base.metadata.create_all(bind=engine)
migrate()


def seed():
    db = SessionLocal()
    try:
        if db.query(models.Item).count() > 0:
            print("Database already contains data - skipping seed.")
            return

        main = models.Warehouse(code="MAIN", name="Main Warehouse")
        west = models.Warehouse(code="WEST", name="West Distribution Center")
        db.add_all([main, west])
        db.flush()

        items = [
            models.Item(sku="WID-001", name="Widget Standard", category="widgets", unit="ea",
                        barcode="850000000001", unit_cost=4.50, unit_price=9.99, reorder_level=50,
                        description="General purpose widget"),
            models.Item(sku="WID-002", name="Widget Deluxe", category="widgets", unit="ea",
                        barcode="850000000002", unit_cost=7.25, unit_price=14.99, reorder_level=30),
            models.Item(sku="GEAR-010", name="Gear 10mm", category="components", unit="ea",
                        barcode="850000000010", unit_cost=1.20, unit_price=2.50, reorder_level=100),
            models.Item(sku="GEAR-012", name="Gear 12mm", category="components", unit="ea",
                        barcode="850000000012", unit_cost=1.45, unit_price=2.95, reorder_level=100),
            models.Item(sku="HSNG-100", name="Housing Assembly Housing", category="components",
                        unit="ea", unit_cost=3.10, unit_price=6.00, reorder_level=80),
            models.Item(sku="ASM-1000", name="Super Widget Assembly", category="assemblies",
                        item_type="assembly", unit="ea", barcode="850000001000",
                        unit_cost=8.80, unit_price=29.99, reorder_level=20,
                        description="Finished assembly: 10mm gear + housing"),
            models.Item(sku="CONS-099", name="Consulting Hour", category="services",
                        item_type="service", unit="hr", unit_cost=0, unit_price=150.0,
                        reorder_level=0),
        ]
        db.add_all(items)
        db.flush()

        # BOM: ASM-1000 = 2x GEAR-010 + 1x HSNG-100
        by_sku = {i.sku: i for i in items}
        db.add(models.BOMLine(assembly_id=by_sku["ASM-1000"].id,
                              component_id=by_sku["GEAR-010"].id, qty=2))
        db.add(models.BOMLine(assembly_id=by_sku["ASM-1000"].id,
                              component_id=by_sku["HSNG-100"].id, qty=1))

        # Opening stock
        opening = [("WID-001", 500, "MAIN"), ("WID-002", 180, "MAIN"),
                   ("GEAR-010", 900, "MAIN"), ("GEAR-012", 120, "MAIN"),
                   ("HSNG-100", 300, "MAIN"), ("ASM-1000", 40, "MAIN"),
                   ("WID-001", 120, "WEST")]
        for sku, qty, wh_code in opening:
            wh = main if wh_code == "MAIN" else west
            apply_stock(db, by_sku[sku].id, wh.id, qty, "adjust",
                        reference="OPENING", note="Opening balance")

        vendor = models.Vendor(name="Acme Components Co.", contact="Pat Acme",
                               email="sales@acme.example.com", phone="555-0100",
                               address="1 Industrial Way, Springfield")
        customer = models.Customer(name="Retail Partners LLC", contact="Sam Retail",
                                   email="orders@retailpartners.example.com",
                                   phone="555-0200", address="88 Commerce Blvd, Shelbyville")
        db.add_all([vendor, customer])
        db.commit()
        print("Seeded demo data: 2 warehouses, 7 items, BOM, opening stock, 1 vendor, 1 customer.")
    finally:
        db.close()


if __name__ == "__main__":
    seed()
