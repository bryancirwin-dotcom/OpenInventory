import os
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from .database import engine, Base, migrate, SessionLocal, DATABASE_URL
from .routers import (
    items, warehouses, stock, parties, purchasing, quotes, sales,
    manufacturing, production, dashboard, suggestions, mrp, vendor_parts, qbexport, reports_hub, shopify, settings, branding,
)

Base.metadata.create_all(bind=engine)
migrate()
# Give every item an internal EAN-13 barcode if it has none (idempotent)
try:
    from . import services
    with SessionLocal() as db:
        filled = services.backfill_barcodes(db)
        if filled:
            print(f"Assigned internal barcodes to {filled} item(s)")
        linked = services.backfill_item_vendors(db)
        if linked:
            print(f"Linked {linked} item(s) to vendor records")
except Exception:
    import traceback
    traceback.print_exc()
# Optional daily backup on startup, if enabled in settings
try:
    from . import settings_store
    import shutil
    from datetime import datetime
    from sqlalchemy.engine import make_url
    from .database import DATABASE_URL as _DB_URL
    url = make_url(_DB_URL)
    db_path = os.path.abspath(url.database) if url.drivername == "sqlite" and url.database else None
    if db_path:
        with SessionLocal() as db:
            if settings_store.get_bool(db, "backup_on_start", True):
                backup_dir = os.path.join(os.path.dirname(db_path), "backups")
                today = datetime.now().strftime("%Y%m%d")
                existing = [f for f in os.listdir(backup_dir) if f.startswith(f"openinventory-{today}") and f.endswith(".db")] if os.path.isdir(backup_dir) else []
                if not existing:
                    os.makedirs(backup_dir, exist_ok=True)
                    if os.path.isfile(db_path):
                        dest = os.path.join(backup_dir, f"openinventory-{datetime.now().strftime('%Y%m%d-%H%M%S')}.db")
                        shutil.copy2(db_path, dest)
                        retention = settings_store.get_int(db, "backup_retention", 10)
                        files = sorted([os.path.join(backup_dir, f) for f in os.listdir(backup_dir) if f.endswith(".db")],
                                       key=os.path.getmtime, reverse=True)
                        for old in files[retention:]:
                            try:
                                os.remove(old)
                            except OSError:
                                pass
except Exception:
    import traceback
    traceback.print_exc()

app = FastAPI(
    title="OpenInventory API",
    description="Open source inventory, purchasing, sales and light manufacturing API.",
    version="0.4.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # dev-friendly; tighten in production via reverse proxy
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

for r in (items.router, warehouses.router, stock.router, parties.router,
          purchasing.router, quotes.router, sales.router, manufacturing.router,
          production.router, dashboard.router, suggestions.router,
          mrp.router, vendor_parts.router, qbexport.router, reports_hub.router,
          shopify.router, settings.router, branding.router):
    app.include_router(r)


@app.get("/api/health")
def health():
    return {"status": "ok"}


# If the frontend has been built (frontend/dist exists), serve it from the same
# process so a single uvicorn instance is the whole app. API routes are matched first.
_FRONTEND_DIST = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))),
                              "frontend", "dist")
if os.path.isdir(_FRONTEND_DIST):
    app.mount("/", StaticFiles(directory=_FRONTEND_DIST, html=True), name="frontend")
