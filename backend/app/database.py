import os
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker, declarative_base

DATABASE_URL = os.environ.get(
    "DATABASE_URL",
    f"sqlite:///{os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'openinventory.db')}",
)

engine = create_engine(DATABASE_URL, connect_args={"check_same_thread": False})
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()


def migrate():
    """Tiny idempotent migrations for existing SQLite files (no-op when up to date)."""
    # ensure any new tables exist first (create_all is idempotent)
    from . import models  # noqa: F401 - registers models in Base.metadata
    Base.metadata.create_all(bind=engine)
    with engine.connect() as conn:
        rows = conn.exec_driver_sql("PRAGMA table_info(purchase_orders)").fetchall()
        cols = {r[1] for r in rows}
        for col, ddl in (
            ("terms", "ALTER TABLE purchase_orders ADD COLUMN terms VARCHAR DEFAULT 'Net 30'"),
            ("required_date", "ALTER TABLE purchase_orders ADD COLUMN required_date VARCHAR DEFAULT ''"),
            ("promised_date", "ALTER TABLE purchase_orders ADD COLUMN promised_date VARCHAR DEFAULT ''"),
            ("co_seq", "ALTER TABLE purchase_orders ADD COLUMN co_seq INTEGER DEFAULT 0"),
            ("job_number", "ALTER TABLE purchase_orders ADD COLUMN job_number VARCHAR DEFAULT ''"),
            ("ship_to_address", "ALTER TABLE purchase_orders ADD COLUMN ship_to_address TEXT DEFAULT ''"),
        ):
            if col not in cols:
                conn.exec_driver_sql(ddl)

        rows = conn.exec_driver_sql("PRAGMA table_info(vendor_parts)").fetchall()
        vp_cols = {r[1] for r in rows}
        if "pack_quantity" not in vp_cols:
            conn.exec_driver_sql("ALTER TABLE vendor_parts ADD COLUMN pack_quantity FLOAT DEFAULT 1.0")

        if "reserved" not in ({r[1] for r in conn.exec_driver_sql("PRAGMA table_info(stock_balances)").fetchall()}):
            conn.exec_driver_sql("ALTER TABLE stock_balances ADD COLUMN reserved FLOAT DEFAULT 0.0")

        rows = conn.exec_driver_sql("PRAGMA table_info(stock_transactions)").fetchall()
        txn_cols = {r[1] for r in rows}
        if "reason_code" not in txn_cols:
            conn.exec_driver_sql("ALTER TABLE stock_transactions ADD COLUMN reason_code VARCHAR DEFAULT ''")

        rows = conn.exec_driver_sql("PRAGMA table_info(bom_lines)").fetchall()
        bom_cols = {r[1] for r in rows}
        if "labor_hours" not in bom_cols:
            conn.exec_driver_sql("ALTER TABLE bom_lines ADD COLUMN labor_hours FLOAT DEFAULT 0.0")
        if "labor_cost" not in bom_cols:
            conn.exec_driver_sql("ALTER TABLE bom_lines ADD COLUMN labor_cost FLOAT DEFAULT 0.0")

        rows = conn.exec_driver_sql("PRAGMA table_info(items)").fetchall()
        item_cols = {r[1] for r in rows}
        if "superseded_by" not in item_cols:
            conn.exec_driver_sql("ALTER TABLE items ADD COLUMN superseded_by INTEGER REFERENCES items(id)")
        if "trackable" not in item_cols:
            conn.exec_driver_sql("ALTER TABLE items ADD COLUMN trackable BOOLEAN DEFAULT 0")
        if "photo" not in item_cols:
            conn.exec_driver_sql("ALTER TABLE items ADD COLUMN photo BLOB")
        if "source" not in item_cols:
            conn.exec_driver_sql("ALTER TABLE items ADD COLUMN source VARCHAR DEFAULT 'manual'")
        if "source_vendor" not in item_cols:
            conn.exec_driver_sql("ALTER TABLE items ADD COLUMN source_vendor VARCHAR DEFAULT ''")
        if "max_qty" not in item_cols:
            conn.exec_driver_sql("ALTER TABLE items ADD COLUMN max_qty FLOAT DEFAULT 0.0")
        if "primary_vendor_id" not in item_cols:
            conn.exec_driver_sql("ALTER TABLE items ADD COLUMN primary_vendor_id INTEGER REFERENCES vendors(id)")
        if "secondary_vendor_id" not in item_cols:
            conn.exec_driver_sql("ALTER TABLE items ADD COLUMN secondary_vendor_id INTEGER REFERENCES vendors(id)")

        rows = conn.exec_driver_sql("PRAGMA table_info(vendors)").fetchall()
        vendor_cols = {r[1] for r in rows}
        if "website" not in vendor_cols:
            conn.exec_driver_sql("ALTER TABLE vendors ADD COLUMN website VARCHAR DEFAULT ''")
        conn.commit()


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
