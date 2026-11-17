# OpenInventory

An open-source inventory management system with purchasing, sales, multi-warehouse stock and light manufacturing — a clean-room, MIT-licensed alternative in the spirit of **Almyta Inventory System**.

> **Not affiliated with Almyta Systems.** This is an independent open-source project that implements similar ideas (item master, stock ledger, purchase/sales orders, bills of materials, production orders). No Almyta code, assets or documentation were used.

## What it does

| Area | Features |
| --- | --- |
| **Items** | SKU catalog with barcode, category, unit of measure, cost/price, reorder level, soft delete; barcode-scanner-friendly search |
| **Stock** | Per-warehouse balances, low-stock alerts, adjustments/counts (signed qty), inter-warehouse transfers |
| **Ledger** | Immutable transaction history (receipts, issues, transfers, adjustments, production) with reference numbers |
| **Purchasing** | Vendors, purchase orders with line-level partial receiving, automatic stock-in and cost update; **PDF generation with company letterhead and "email PO to vendor" (Microsoft 365 SMTP)** |
| **Sales** | Customers, sales orders, one-click ship/issue, order totals |
| **Manufacturing** | Multi-component BOM editor; production orders that consume components and produce the assembly — all-or-nothing with an availability pre-check |
| **Dashboard & reports** | KPIs, low-stock list, recent transactions, stock valuation report with CSV export |

Stack: **FastAPI + SQLAlchemy + SQLite** backend, **React + Vite** frontend, REST API, MIT license.

## Quickstart

### Single process (simplest)

```bash
# Backend
cd backend
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/python -m app.seed     # demo data: 2 warehouses, 7 items, BOM, vendor, customer (skips if DB exists)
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
SMTP_USER=ap@muddy-river.com
SMTP_PASSWORD=<app password>
SMTP_FROM=ap@muddy-river.com
SMTP_FROM_NAME=Muddy River Outdoors
```

Without `SMTP_PASSWORD`, the "Email to vendor" button returns a clear "not configured" error; PDF download always works.

## Project layout

```
backend/app/
  main.py            FastAPI app, router wiring, static frontend mount
  models.py          SQLAlchemy models (items, warehouses, stock, PO/SO, BOM, production)
  services.py        apply_stock(): the single code path that mutates balances + writes ledger rows
  seed.py            demo data seeder
  routers/           items, warehouses, stock, parties, purchasing, sales, manufacturing, production, dashboard
frontend/src/
  pages/             Dashboard, Items, Stock, Transactions, Purchasing, Sales, Manufacturing, Reports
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
- Quotes and invoicing (print/PDF), packing slips
- Barcode labels, print templates
- Accounting integration export (CSV/QuickBooks), multi-currency, tax
- Multi-level/phantom BOMs, work orders with routings
- Import/export (CSV), backup/restore

## License

MIT — see [LICENSE](LICENSE).
