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
    with engine.connect() as conn:
        rows = conn.exec_driver_sql("PRAGMA table_info(purchase_orders)").fetchall()
        cols = {r[1] for r in rows}
        for col, ddl in (
            ("terms", "ALTER TABLE purchase_orders ADD COLUMN terms VARCHAR DEFAULT 'Net 30'"),
            ("required_date", "ALTER TABLE purchase_orders ADD COLUMN required_date VARCHAR DEFAULT ''"),
            ("promised_date", "ALTER TABLE purchase_orders ADD COLUMN promised_date VARCHAR DEFAULT ''"),
        ):
            if col not in cols:
                conn.exec_driver_sql(ddl)
        conn.commit()


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
