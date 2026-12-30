# OpenInventory

An open-source inventory management system with purchasing, sales, multi-warehouse stock and light manufacturing — a clean-room, MIT-licensed alternative in the spirit of **Almyta Inventory System**.

> **Not affiliated with Almyta Systems.** This is an independent open-source project that implements similar ideas (item master, stock ledger, purchase/sales orders, bills of materials, production orders). No Almyta code, assets or documentation were used.

**Current release: v0.5.6** — see [Release notes](#release-notes) and [GitHub releases](https://github.com/bryancirwin-dotcom/OpenInventory/releases).

## What it does

| Area | Features |
| --- | --- |
| **Items** | SKU catalog with barcode, category, unit of measure, cost/price, reorder level, soft delete; barcode-scanner-friendly search |
| **Stock** | Per-warehouse balances, low-stock alerts, adjustments/counts (signed qty), inter-warehouse transfers |
| **Ledger** | Immutable transaction history (receipts, issues, transfers, adjustments, production) with reference numbers |
| **Purchasing** | Vendors (create/edit, website + **import contact info from website**, part catalogs), quote requests (RFQs), purchase orders with Job # and **editable ship-to address**, formal **change orders**, line-level partial receiving, automatic stock-in and cost update; **PDF generation with company letterhead and "email PO to vendor" (Microsoft 365 SMTP)** |
| **Sales** | Customers, sales orders, one-click ship/issue, order totals |
| **Manufacturing** | Multi-component BOM editor; production orders that consume components and produce the assembly — all-or-nothing with an availability pre-check |
| **Dashboard & reports** | KPIs, low-stock list, recent transactions, stock valuation report with CSV export |

Stack: **FastAPI + SQLAlchemy + SQLite** backend, **React + Vite** frontend, REST API, MIT license.

## One-click install (recommended)

**Linux:**
```bash
git clone <your fork/remote of this repo> openinventory && cd openinventory
./installer/install.sh              # interactive
./installer/install.sh --yes        # unattended (same defaults)
```

**Windows:** double-click `installer\install.bat`, or run `installer\Install.ps1` in PowerShell.

The installer checks Docker + compose + port + disk space (asking before installing
anything), walks you through a first-run setup (admin credentials, port, bind address,
timezone, optional Shopify, demo data), builds the containers **from source** (no
registry images), seeds a `DEMO-` demo dataset if you want it, waits for
`/api/health` to return HTTP 200, and prints a summary card. See
the [comprehensive instruction manual](docs/MANUAL.md) (chapters in
[docs/manual/](docs/manual/)) and [installer/](installer/) for details, updates,
uninstall, and troubleshooting.

## Quickstart

### Single process (simplest)

```bash
# Backend
cd backend
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/python -m app.seed_demo   # DEMO- demo data: 2 DEMO warehouses, 39 DEMO- products, BOMs, vendors, PO history (skips if present)
.venv/bin/uvicorn app.main:app --host 0.0.0.0 --port 8410
```

Then open http://localhost:8410 — the backend serves the API **and** the built frontend from `frontend/dist` (run `cd frontend && npm install && npm run build` first, or use Docker which builds it for you).

Interactive API docs: http://localhost:8410/docs

### Development mode (hot reload)

Terminal 1: `cd backend && .venv/bin/uvicorn app.main:app --port 8410 --reload`
Terminal 2: `cd frontend && npm install && npm run dev` → http://localhost:5173 (proxies `/api` to :8410)

### Docker

```bash
docker compose up --build
# → http://localhost:8410 (SQLite persisted in the openinventory-data volume)
```

### Email for vendor PO emails (optional)

Create `.env` next to `docker-compose.yml` (it is read automatically):

```
SMTP_HOST=smtp.office365.com
SMTP_PORT=587
SMTP_USER=your-email@example.com
SMTP_PASSWORD=<app password>
SMTP_FROM=your-email@example.com
SMTP_FROM_NAME=OpenInventory
```

Without `SMTP_PASSWORD`, the "Email to vendor" button returns a clear "not configured" error; PDF download always works.

## Documentation

- **[Comprehensive instruction manual](docs/MANUAL.md)** — start-here checklist, glossary, and links to all task-oriented chapters in [docs/manual/](docs/manual/): installation, settings, items & vendors, stock, purchasing/RFQs/POs/change orders, sales & manufacturing, reports/exports/Shopify, backup & upgrades, troubleshooting, and the API appendix.
- [QuickBooks CSV scope](docs/QUICKBOOKS-SCOPE.md) — current Phase 0 export layout and future plans.

## Project layout

```
backend/app/
  main.py            FastAPI app, router wiring, static frontend mount
  models.py          SQLAlchemy models (items, warehouses, stock, PO/SO, RFQs, change orders, BOM, production)
  contact_import.py  SSRF-hardened vendor website contact scraper (JSON-LD, mailto/tel, address)
  database.py        SQLite engine + additive idempotent migrations
  services.py        apply_stock(): the single code path that mutates balances + writes ledger rows
  seed_demo.py       DEMO- demo data seeder (used by the installer)
  routers/           items, warehouses, stock, parties, purchasing, quotes, sales, manufacturing,
                     production, mrp, dashboard, settings, branding, shopify, qbexport, reports_hub,
                     suggestions, vendor_parts
frontend/src/
  pages/             Dashboard, Items, PartDetail, Stock, Transactions, Purchasing, Sales,
                     Manufacturing, MRP, Reports, WriteOffs, QuickBooks, BulkInventory,
                     Shopify, ShopImports, Settings
  api.js             fetch wrapper for the REST API
```

## Design notes

- **Stock integrity** — all quantity changes go through `apply_stock()`, which updates the balance row and writes a signed ledger entry in the same transaction, and refuses to let stock go negative.
- **Production orders** pre-check component availability across the whole BOM before consuming anything, so a build never half-consumes materials.
- **Soft delete** for items preserves transaction history.
- SQLite keeps the default install zero-config; `DATABASE_URL` env var can point SQLAlchemy elsewhere.

## Roadmap

- User accounts & role-based permissions, audit log
- Unit-of-measure conversions (buy in case / sell in each)
- Moving average / FIFO costing, cost layers
- Lot & serial number tracking, expiry dates
- Sales invoices (print/PDF) and packing slips
- Barcode labels, print templates
- Multi-currency, tax
- Multi-level/phantom BOMs, work orders with routings

## Release notes

- **v0.5.6** — Complete, task-oriented **[instruction manual](docs/MANUAL.md)** (glossary, 15-minute first run, and 11 chapters covering installation, settings, items/vendors, stock, purchasing/RFQs/POs/change orders, sales/manufacturing, reports/exports/Shopify, backup/upgrade, troubleshooting, and API appendix), verified against actual UI/API behavior; version aligned.
- **v0.5.5** — Pinned **FastAPI 0.170.3** (dependency security/feature update); installer and docs aligned.
- **v0.5.4** — Editable per-PO **Ship-to address** (create/edit/detail/API) with
  separate **SHIP TO** / **BILL TO** blocks on PO PDFs and emailed PDFs; blank
  uses the company address from Settings.
- **v0.5.3** — Vendor **Website** field and **Import contact info** from a website
  (homepage + Contact/About links; fills missing contact/email/phone/address;
  SSRF-hardened); installer tool version aligned.
- **v0.5.2** — **Edit vendor** from Purchasing → Vendors with trimmed, unique name validation.
- **v0.5.1** — PO **Job #**, PO **change orders** (`CO-####`), quote requests (RFQs),
  vendor/barcode improvements, update/upgrade procedure docs.
- **v0.5.0** — Formal PO change-order workflow.
- **v0.4.0** — One-click Linux/Windows installer, user manual, pinned builds, custom
  branding, maintenance backups, CSV/QuickBooks exports.

Full details and source archives: https://github.com/bryancirwin-dotcom/OpenInventory/releases

## License

MIT — see [LICENSE](LICENSE).
