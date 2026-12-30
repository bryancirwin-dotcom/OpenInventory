# OpenInventory — Comprehensive Instruction Manual

*Self-hosted inventory, purchasing, sales, and light manufacturing. MIT-licensed.*
**Manual edition: v0.5.6**

OpenInventory is a local-first system for a small shop: one catalog of parts,
stock tracked per warehouse, an immutable stock ledger, purchase orders with
formal change orders, sales orders, bills of materials and production orders,
reports, and optional one-way Shopify import. It is a clean-room implementation
inspired by incumbents like Almyta Inventory System — **not affiliated with
Almyta Systems**, and uses no Almyta code or documentation.

- Runs as one Docker container with SQLite embedded; your data never leaves your machine
- Ships an optional `DEMO-`-prefixed sample dataset you can purge safely
- No cloud account, subscription, or external database required

> **Current behavior / version notes (v0.5.6)**
> - **No user accounts or login screen yet.** Anyone who can reach the web UI
>   can view and change everything. Bind to `127.0.0.1` (the default) or a
>   trusted LAN, or put an authenticating reverse proxy in front of it.
> - **Shopify integration is read-only** (Shopify → OpenInventory only).
> - **QuickBooks integration is CSV hand-off only** (no live connection).
> - The *Admin email* / *Admin password* entered at install time are reserved
>   for the upcoming accounts feature; they are not used for login today.

---

## Start here: 15-minute first run

Complete these steps in order on a fresh install (default URL:
**http://localhost:8410**):

| # | Task | Where | Why |
| --- | --- | --- | --- |
| 1 | Confirm the app is healthy | `http://localhost:8410/api/health` | Should return `{"status":"ok"}` |
| 2 | Set your company name, address, contact, phone, and email | **Settings → Company** | Printed on every PO PDF and used in emails |
| 3 | Configure SMTP and click **Send test email** | **Settings → Email** | Required before **Email to vendor** works |
| 4 | Add your vendors (or edit the `DEMO-` ones) | **Purchasing → Vendors** | POs and RFQs require a vendor record |
| 5 | Create your first item | **Items → + New item** | SKU, cost, price, reorder level, vendor, barcode |
| 6 | Set opening stock with an adjustment | **Stock & Warehouses → Adjust / count** | Creates the first ledger entry and balance |
| 7 | Create and email/download your first PO | **Purchasing → + New purchase order** | Verifies letterhead, ship-to, and PDF |
| 8 | Receive the PO | **Purchasing → open PO → Receive** | Adds stock at cost in the ledger |
| 9 | Download a backup | **Settings → Maintenance → Download database** | Store a copy outside the host |
| 10 | (Optional) Purge demo data | `python -m app.seed_demo --purge` | Removes only `DEMO-` rows; see [1.6](manual/01-install.md#16-demo-data--what-it-is-and-how-to-remove-it) |

If you installed with demo data, every step above works out of the box on the
`DEMO-` records so you can practice before entering real inventory.

---

## Table of contents

**Read first**

- [Start here: 15-minute first run](#start-here-15-minute-first-run)
- [Core concepts and glossary](#core-concepts-and-glossary)
- [How this manual is organized](#how-this-manual-is-organized)

**Task-oriented chapters**

1. [Installation and first run](manual/01-install.md) — Docker/installer, every flag and first-run prompt, other run modes, demo data, uninstall, verification
2. [Settings and configuration](manual/02-settings.md) — every settings tab, keys and defaults, SMTP, branding, secrets, test buttons
3. [Items and vendors](manual/03-items-vendors.md) — create/edit items, barcodes, photos, vendor records, website contact import, vendor catalogs
4. [Stock and warehouse operations](manual/04-stock.md) — adjustments, transfers, transactions ledger, write-offs, bulk inventory, purchase suggestions, MRP
5. [Purchasing end-to-end](manual/05-purchasing.md) — RFQs → POs → receiving → PDF/email, Job #, Ship-to address, PO change orders, worked example
6. [Sales and manufacturing](manual/06-sales-manufacturing.md) — customers, sales orders, shipping, BOMs, production orders, production cost
7. [Reports, exports, and Shopify](manual/07-reports-exports.md) — all seven report tabs, QuickBooks CSV hand-off, Shopify setup and read-only import
8. [Backup, restore, and upgrading](manual/08-backup-upgrade.md) — data locations, backup/restore, standard and remote no-git upgrades, release checklist, version history
9. [Troubleshooting and FAQ](manual/09-troubleshooting.md) — common errors, logs, diagnostics, security and access guidance

**Reference**

10. [Appendix: architecture, API, and local development](manual/10-appendix.md) — data model, API overview, local build/test, deployment notes

---

## Core concepts and glossary

| Term | Meaning in OpenInventory |
| --- | --- |
| **Item / SKU** | One row in the catalog, identified by a unique SKU (part number). Has a type, unit of measure, cost, price, reorder level, max qty, barcode, optional photo, and primary/secondary vendor. |
| **Item type** | `stock` (normal physical part), `assembly` (built from a BOM), or `service` (no physical stock). |
| **Vendor** | Supplier record holding contact info, address, phone, email, and website. Used on RFQs, POs, PDFs, and vendor emails. |
| **Primary / secondary vendor** | Preferred and backup supplier for an item. The primary vendor can be set from the item editor; preferred-vendor assignments also exist in the vendor-parts catalog. |
| **Warehouse** | Physical location with a unique code (`MAIN`, `WEST`, …). Balances are tracked per **item per warehouse**. |
| **On hand** | Total quantity across all warehouses (or the balance in one warehouse on the item detail page). |
| **Reorder level / max qty** | Thresholds that drive low-stock / overstock highlighting, purchase suggestions, and MRP. |
| **Stock transaction (ledger)** | One signed row for every quantity change (`receipt`, `issue`, `adjust`, `transfer_out`/`transfer_in`, `production_consume`, `production`). The ledger is the history behind every balance. |
| **Adjustment** | Manual count/correction of stock in a warehouse (positive or negative). The UI offers a write-off reason on negative adjustments (see the version note in [2.5](manual/02-settings.md#25-inventory)). |
| **Transfer** | Moves a quantity of one item from one warehouse to another in a single atomic operation. |
| **Write-off** | A negative adjustment with a reason code (damaged, obsolete, theft, …), reported on the Write-offs page. |
| **RFQ (quote request)** | A request to a vendor for prices/lead times on one or more lines before committing to a PO. Lifecycle: `draft` → `sent` → `received` → `closed`. |
| **PO (purchase order)** | An order to a vendor. Created directly as `ordered` → `received` / `cancelled`, with line-level partial receiving. Carries an optional Job # and Ship-to address. |
| **Job #** | Optional free-text job or work-order number attached to a PO; shown in the PO list, detail, edit history, and PDF. |
| **Ship-to address** | Optional multi-line delivery address on a PO. Blank uses `company_address` from Settings; custom renders separate **SHIP TO** and **BILL TO** blocks on the PDF. |
| **PO change order (`CO-####`)** | A numbered formal amendment to an ordered PO with a reason, line deltas, before/after totals, and an approve/reject/discard workflow. |
| **Receiving** | Recording the quantity actually received on PO lines; posts a `receipt` ledger row and updates stock at cost. |
| **BOM (bill of materials)** | The list of components and quantities needed to build one assembly. |
| **Production order** | Builds an assembly: pre-checks all components, consumes them, produces the assembly, and writes `production` ledger rows. |
| **Sales order (SO)** | A customer order; shipping it issues stock and writes `issue` ledger rows. |
| **Settings** | Configuration stored in the app's own SQLite `app_settings` table. Takes effect immediately — no restart needed. |

### The one rule that keeps stock honest

```text
Item  →  StockBalance (per warehouse)  ←  StockTransaction (every change)
```

All quantity changes pass through one code path (`services.apply_stock()`),
which updates the balance and writes a signed ledger entry in the **same**
database transaction. Stock can never silently drift, and negative balances are
rejected.

---

## How this manual is organized

Chapters are **task-based**: each starts with the outcome you want, gives
numbered steps using the exact button and tab names from the UI, and ends with
the rules, limits, and caveats that matter. Reference tables (every settings
key, every report tab, API endpoints) are collected where you would look for
them. Screenshots are intentionally omitted so the manual stays small and
version-stable; the UI labels are quoted verbatim to make each step easy to
find.

- **New to OpenInventory?** Follow the [15-minute first run](#start-here-15-minute-first-run),
  then chapters [1](manual/01-install.md), [2](manual/02-settings.md), and [3](manual/03-items-vendors.md).
- **Running a shop day to day?** Bookmark chapters [4](manual/04-stock.md),
  [5](manual/05-purchasing.md), [6](manual/06-sales-manufacturing.md), and [7](manual/07-reports-exports.md).
- **Maintaining the instance?** Chapter [8](manual/08-backup-upgrade.md) and
  [9](manual/09-troubleshooting.md) cover backups, upgrades, and recovery.
- **Integrating or developing?** Chapter [10](manual/10-appendix.md).

Project overview and quickstart: [README.md](../README.md).
Releases and source archives: https://github.com/bryancirwin-dotcom/OpenInventory/releases

---

*OpenInventory is MIT-licensed. See [LICENSE](../LICENSE). Not affiliated with
Almyta Systems. Shopify is a trademark of Shopify Inc. QuickBooks is a
trademark of Intuit Inc.*
