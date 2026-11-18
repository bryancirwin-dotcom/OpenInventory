import os
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from .database import engine, Base, migrate
from .routers import (
    items, warehouses, stock, parties, purchasing, sales,
    manufacturing, production, dashboard, suggestions, mrp, vendor_parts, qbexport, reports_hub, shopify, settings,
)

Base.metadata.create_all(bind=engine)
migrate()

app = FastAPI(
    title="OpenInventory API",
    description="Open source inventory, purchasing, sales and light manufacturing API.",
    version="0.1.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # dev-friendly; tighten in production via reverse proxy
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

for r in (items.router, warehouses.router, stock.router, parties.router,
          purchasing.router, sales.router, manufacturing.router,
          production.router, dashboard.router, suggestions.router,
          mrp.router, vendor_parts.router, qbexport.router, reports_hub.router,
          shopify.router, settings.router):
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
