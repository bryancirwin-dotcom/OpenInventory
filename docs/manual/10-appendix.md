# 10. Appendix: architecture, API, and local development

> **Applies to:** v0.5.6 · **Audience:** admins, integrators, developers

This chapter is reference material for people maintaining or extending
OpenInventory. End users can stop at [Chapter 9](09-troubleshooting.md).

---

## 10.1 Stack and project layout

| Layer | Technology |
| --- | --- |
| Backend | FastAPI (`0.170.3`), SQLAlchemy 2, SQLite, ReportLab (PO PDFs), `smtplib` (SMTP) |
| Frontend | React + Vite 6, plain CSS; no heavy UI framework |
| Runtime | Single Docker container: `node:20.20.2-alpine3.23` build stage → `python:3.12.16-slim-trixie` runtime |
| Data | SQLite file on a Docker volume (`/data/openinventory.db`) |

```text
backend/app/
  main.py            FastAPI app, startup migrations/backups, static frontend mount
  models.py          SQLAlchemy models (items, stock, POs/SOs, RFQs, change orders, BOM, production)
  database.py        SQLite engine + additive idempotent migrations
  services.py        apply_stock(): single code path mutating balances + ledger
  schemas.py         Pydantic request/response models
  pdf.py             PO PDF rendering (letterhead, SHIP TO / BILL TO, change orders)
  emailer.py         SMTP delivery for vendor emails
  contact_import.py  SSRF-hardened vendor website contact scraper
  shopify_client.py  Read-only (GET) Shopify Admin API client
  settings_store.py  app_settings helpers (including b64 secret encoding)
  seed_demo.py       DEMO- demo data seeder and --purge
  routers/           items, warehouses, stock, parties, purchasing, quotes, sales,
                     manufacturing, production, mrp, suggestions, vendor_parts,
                     dashboard, reports_hub, qbexport, shopify, settings, branding
frontend/src/
  App.jsx            navigation shell, footer/version
  api.js             fetch wrapper
  pages/             Dashboard, Items, PartDetail, Stock, Transactions, Purchasing,
                     Sales, Manufacturing, MRP, Reports, WriteOffs, QuickBooks,
                     BulkInventory, Shopify, ShopImports, Suggestions, Settings
  components/        Modal, InlineNumber, sortable helpers, vendorColor
installer/           install.sh / install.bat / Install.ps1 / uninstall.sh / Uninstall.ps1
docs/                this manual + scope notes
```

---

## 10.2 Data model highlights

- **Items & catalog:** `items` (SKU, name, category, unit, cost, price, reorder
  level, max qty, item_type, barcode, photo, primary/secondary vendor IDs,
  soft-delete active flag, Shopify source fields), `vendors`, `customers`,
  `vendor_parts` (vendor catalog / preferred vendor).
- **Stock:** `warehouses`, `stock_balances` (one row per item + warehouse),
  `stock_transactions` (immutable signed ledger with type, qty, reference, note),
  `writeoff_reasons`.
- **Purchasing:** `purchase_orders` (po_number, status, job_number,
  ship_to_address, vendor_id, terms, required/promised dates, note, co_seq,
  created_at), `po_lines`, `po_revisions` (timestamped edit history),
  `po_change_orders`, `po_change_order_lines`, `quote_requests`,
  `quote_request_lines`.
- **Sales & manufacturing:** `sales_orders`, `sales_order_lines`, `bom_lines`,
  `production_orders`, `production_order_lines`.
- **Configuration & integration:** `app_settings`, `shopify_locations`,
  `shopify_imports`.

Migrations in `database.py` are additive and idempotent (`ALTER TABLE` for new
columns, `CREATE TABLE IF NOT EXISTS` for new tables). On startup, `main.py`
also backfills missing internal EAN-13 barcodes, links legacy free-text vendors
to vendor records, and performs the optional daily backup.

---

## 10.3 API overview

Interactive Swagger UI is served at **`/docs`** on every instance; the OpenAPI
JSON at **`/openapi.json`** contains `info.version` (the app version).

| Area | Endpoints (all under `/api` unless noted) |
| --- | --- |
| Health / version | `GET /api/health`, `GET /openapi.json` |
| Items | `GET/POST /api/items`, `GET/PUT/PATCH/DELETE /api/items/{id}`, `GET /api/items/categories`, `GET /api/items/suggest-barcode`, `GET /api/items/suggest-sku`, `GET /api/items/by-barcode/{barcode}`, `GET /api/items/{id}/detail`, `GET/POST/DELETE /api/items/{id}/photo`, `POST /api/items/{id}/photo-from-url` |
| Warehouses & stock | `GET/POST /api/warehouses`, `DELETE /api/warehouses/{id}`; `GET /api/stock/balances`, `POST /api/stock/adjust`, `POST /api/stock/transfer`, `GET /api/stock/transactions`, `POST /api/stock/bulk-adjust`, `GET /api/stock/bulk-template` |
| Parties & vendor catalog | `GET/POST /api/vendors`, `PUT/DELETE /api/vendors/{id}`, `POST /api/vendors/import-contact`, `POST /api/vendors/{id}/import-contact`; `GET/POST/PUT/DELETE /api/customers`; `GET/POST /api/vendors/{id}/parts`, `PUT/DELETE /api/vendors/{id}/parts/{part_id}` |
| Purchasing | `GET/POST /api/purchase-orders`, `GET/PUT /api/purchase-orders/{id}`, `POST /api/purchase-orders/{id}/receive`, `/cancel`, `GET /api/purchase-orders/{id}/pdf?download=bool`, `POST /api/purchase-orders/{id}/email`; change orders `GET/POST /api/purchase-orders/{id}/change-orders`, `POST .../change-orders/{co_id}/approve`, `/reject`, `DELETE .../change-orders/{co_id}` |
| Quotes (RFQs) | `GET/POST /api/quote-requests`, `GET/PUT /api/quote-requests/{id}`, `POST /api/quote-requests/{id}/send`, `/close`, `/convert-to-po` |
| Sales & manufacturing | `GET/POST /api/sales-orders`, `GET/PUT /api/sales-orders/{id}`, `POST /api/sales-orders/{id}/ship`, `/cancel`; `GET/PUT /api/bom`, `GET /api/bom/{assembly_id}`; `GET/POST /api/production-orders`, `GET /api/production-orders/{id}/allocation`, `POST .../allocate`, `/deallocate`, `/complete`, `/cancel` |
| Planning | `GET /api/purchase-suggestions`, `GET /api/mrp/requirements` |
| Dashboard & reports | `GET /api/dashboard`, `GET /api/dashboard/reports/valuation`, `GET /api/dashboard/reports/writeoffs`; `GET /api/reports/{sales,purchasing,part-activity,production-cost,stock-aging,scorecard}` |
| QuickBooks / CSV | `GET /api/quickbooks/{items,vendors,customers,open-purchase-orders,open-sales-orders}.csv` |
| Settings & branding | `GET/PUT /api/settings`, `POST /api/settings/test-smtp`, `POST /api/settings/test-shopify`, `GET /api/settings/company-for-pdf`; `GET /api/settings/branding`, `GET/POST/DELETE /api/settings/branding/logo`, `POST /api/settings/branding/logo-from-url`; `GET /api/settings/backup/download`, `POST /api/settings/backup/run`, `GET /api/settings/backups`, `POST /api/settings/backup/restore-upload`, `POST /api/settings/backup/restore`, `DELETE /api/settings/backups/{name}` |
| Shopify | `GET /api/shopify/status`, `GET /api/shopify/locations`, `POST /api/shopify/locations/map`, `POST /api/shopify/import?dry_run=bool`, `GET /api/shopify/import-vendors`, `GET /api/shopify/imports` |

> All API calls are unauthenticated, same as the UI. Do not expose the API to
> untrusted networks without an authenticating proxy.

---

## 10.4 Local development and test

```bash
# Backend
cd backend
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/python -m compileall -q app
.venv/bin/uvicorn app.main:app --reload --port 8410

# Frontend (hot reload; proxies /api to :8410)
cd frontend
npm ci
npm run dev                 # http://localhost:5173
npm run build               # production bundle in frontend/dist (used by Docker)
```

To test against an isolated SQLite database so real data is untouched:
`DATABASE_URL=sqlite:////tmp/test.db uvicorn app.main:app --port 8411` (the app
creates and migrates the database on startup).

Live host checks (from [8.8](08-backup-upgrade.md#88-verify-after-an-upgrade)):
`curl -fsS http://127.0.0.1:8410/api/health`, OpenAPI version, and
`docker logs --tail 50 openinventory-openinventory-1`.

---

## 10.5 Deployment notes

- The Dockerfile builds the frontend with `npm ci` and installs pinned Python
  requirements, then fails the build if `import app.main` raises — so a bad
  build never ships a crash-looping container.
- `docker-compose.yml` maps host port `8410` (override in `.env` / installer
  override file), binds volume `openinventory-data` to `/data`, and uses
  `restart: unless-stopped`.
- The installer generates `docker-compose.installer.yml` for custom port, bind
  address, and data directory; it composes that with `docker-compose.yml`.
- On hosts where Docker's default build DNS cannot reach PyPI/npm, build with
  `docker build --network=host -t openinventory-openinventory .` and recreate
  with `docker compose up -d --force-recreate`.
- Uploaded shell scripts from Windows must have CRLF stripped
  (`sed -i 's/\r$//' installer/install.sh`) and executable permission set.
- Release archives are built with `git archive` so no `.git`, venvs, build
  output, `.env`, or database files are included.

See [Chapter 8](08-backup-upgrade.md) for the full upgrade and release
procedure, and [Chapter 9](09-troubleshooting.md) for diagnostics.
