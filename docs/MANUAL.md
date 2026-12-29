# OpenInventory — User Manual

*Self-hosted inventory management. MIT-licensed.*

OpenInventory is a local-first inventory management system with purchasing,
multi-warehouse stock, light manufacturing (bills of materials and production
orders), sales orders, reports and optional Shopify integration. It is a
clean-room implementation inspired by incumbents like Almyta Inventory
System — it is **not affiliated with Almyta Systems**, and uses no Almyta code
or documentation.

- Runs in a single Docker container (SQLite embedded)
- Ships a working demo dataset (`DEMO-` items only — see [Demo data](#demo-data))
- MIT license; your data never leaves your machine

> **Honest status:** OpenInventory v0.5.5 has **no user accounts or login
> screen yet**. Anyone who can reach the web UI can use it. Keep it on
> `127.0.0.1` (the default) or a trusted network, or put it behind a reverse
> proxy that adds authentication. See [Security](#security).

## Table of contents

1. [Installing](#installing)
   - [Linux — one-click install](#linux--one-click-install)
   - [Windows — one-click install](#windows--one-click-install)
   - [Unattended (scripted) installs](#unattended-scripted-installs)
   - [Every first-run dialog field explained](#every-first-run-dialog-field-explained)
   - [Updating an existing installation](#updating-an-existing-installation)
   - [Uninstalling](#uninstalling)
2. [Getting started walkthrough](#getting-started-walkthrough)
3. [Core concepts](#core-concepts)
   - [Items (and categories)](#items-and-categories)
   - [Vendors](#vendors)
   - [Warehouses](#warehouses)
   - [Stock levels](#stock-levels)
   - [Transactions (the stock ledger)](#transactions-the-stock-ledger)
   - [Purchase orders](#purchase-orders)
   - [Requests for quote](#requests-for-quote)
   - [Sales orders](#sales-orders)
   - [Manufacturing (BOM and production orders)](#manufacturing-bom-and-production-orders)
   - [Write-offs](#write-offs)
4. [Shopify integration](#shopify-integration)
   - [Connecting](#connecting)
   - [Mapping locations to warehouses](#mapping-locations-to-warehouses)
   - [Running the import](#running-the-import)
   - [The Shopify Imports page](#the-shopify-imports-page)
   - [The read-only guarantee](#the-read-only-guarantee)
5. [Settings page — every group and option](#settings-page--every-group-and-option)
   - [Company](#company)
   - [Email](#email)
   - [Shopify](#shopify)
   - [Inventory](#inventory)
   - [Images](#images)
   - [QuickBooks](#quickbooks)
   - [Features](#features)
   - [Maintenance](#maintenance)
   - [Branding](#branding)
   - [How secrets are stored](#how-secrets-are-stored)
   - [Test buttons](#test-buttons)
6. [QuickBooks and CSV exports](#quickbooks-and-csv-exports)
7. [Reports](#reports)
8. [Demo data](#demo-data)
9. [Backup and restore](#backup-and-restore)
10. [Upgrade and uninstall](#upgrade-and-uninstall)
11. [Troubleshooting](#troubleshooting)
12. [Architecture and API](#architecture-and-api)
13. [Security](#security)
14. [Version history](#version-history)

---

## Installing

The installer builds OpenInventory **from source** with Docker. Nothing is
pulled from a container registry; no prebuilt image of OpenInventory exists.
Everything you need ships in this repository (`installer/`).

### Linux — one-click install

```bash
# inside a clone of this repository
./installer/install.sh              # interactive
./installer/install.sh --yes        # unattended (accepts defaults)
```

**Prerequisite:** Docker Engine + the Docker Compose v2 plugin. The installer
detects them and, if they are missing, **asks for your permission before
installing anything** — it never installs silently. If you decline, it tells
you exactly what to install and stops.

### Windows — one-click install

Double-click **`installer\install.bat`**, or run it from PowerShell:

```powershell
powershell -ExecutionPolicy Bypass -File installer\Install.ps1
```

**Prerequisite:** Docker Desktop (running). If missing, the installer offers
to install it via `winget` — again, only after you say yes.

### Unattended (scripted) installs

All interactive prompts have a flag equivalent. `--yes`/`-Yes` makes the run
fully unattended (accepts defaults and pre-authorizes installing missing
dependencies):

| Linux flag | Windows switch | Default | Meaning |
| --- | --- | --- | --- |
| `--yes`, `-y` | `-Yes` | off | Unattended; pre-authorize installing missing dependencies |
| `--port=N` | `-Port N` | `8410` | Port to listen on (auto-detects a free port if taken) |
| `--bind=ADDR` | `-Bind ADDR` | `127.0.0.1` | Address to bind; non-loopback requires explicit confirmation |
| `--admin-email=ADDR` | `-AdminEmail ADDR` | `admin@localhost` | Admin email for the future accounts feature |
| `--admin-pass=PASS` | `-AdminPass PASS` | random 20-char | Admin password — blank prints a generated one **once** |
| `--data-dir=PATH` | `-DataDir PATH` | `./data` | Where the SQLite database and backups live |
| `--tz=TZ` | `-Tz TZ` | auto-detected (Linux) / `Etc/UTC` (Windows) | Container timezone, IANA name e.g. `America/New_York` |
| `--source-dir=PATH` | `-SourceDir PATH` | the checkout | Use an existing source tree instead of the bundled one |
| `--source-url=URL` | `-SourceUrl URL` | — | `git clone --depth 1` the source |
| `--source-archive=TAR` | `-SourceArchive TAR` | — | Unpack a source archive (`.tar`/`.tar.gz`/`.tgz`/`.zip`) |
| `--no-demo` | `-NoDemo` | demo ON | Don't load the DEMO- dataset |
| `--shopify` / `--no-shopify` | `-Shopify` / `-NoShopify` | asked | Configure Shopify now / skip (configure later in Settings) |
| `--no-open` | `-NoOpen` | off | Don't auto-open the browser at the end |

**Exit codes**

| Code | Meaning |
| --- | --- |
| 0 | Success |
| 1 | Unexpected error during build/start |
| 2 | Missing or declined dependencies |
| 3 | Port conflict (explicit `--port` in use, or no free port in 8410–8420) |
| 4 | Configuration problem (bad flags, missing/invalid source) |
| 5 | LAN binding requested but not confirmed |
| 6 | Health check failed (`/api/health` never returned HTTP 200) |
| 7 | Demo seed failed (the app itself is running) |

Every run writes a complete log with per-step output to
**`installer/install.log`** (next to the scripts). On failure the installer
stops at the exact step, prints the last ~25–50 log lines and the log path.
**Your data is never deleted or modified by the installer** — re-running it
after a failure is the supported way to continue, and it is also the upgrade
path (see [Updating](#updating-an-existing-installation)).

### Every first-run dialog field explained

| Field | Default | What it does |
| --- | --- | --- |
| **Port** | `8410` | Host port mapped to the container's internal 8410. If 8410 is busy, a free port in 8410–8420 is auto-detected and displayed. An explicitly requested `--port` that is busy aborts with exit code 3. |
| **Bind address** | `127.0.0.1` | Which host addresses can reach OpenInventory. `127.0.0.1` = only this machine (recommended, since there is no login). `0.0.0.0` = every interface — the installer prints a loud warning and asks you to type `yes`. Unattended runs can pass e.g. `--bind=0.0.0.0` and are considered to have consented explicitly. |
| **Admin email** | `admin@localhost` | Stored in `.env` as `OI_ADMIN_EMAIL`, reserved for the upcoming accounts feature. Not used to log in today — there is no login screen yet. |
| **Admin password** | generated | 20 random characters (A–Z, a–z, 0–9), printed **once** in the summary card. If you press Enter, one is generated for you. Stored in `.env` as `OI_ADMIN_PASSWORD` (file mode 600 on Linux). Not used to log in today. |
| **Data directory** | `./data` | Host folder bind-mounted to the container's `/data`. Holds `openinventory.db` (SQLite) and `backups/`. Never baked into the image; survives container replacement and upgrades. |
| **Timezone** | auto | Linux: detected from `TZ`, `timedatectl`, or `/etc/localtime`. Windows containers get `Etc/UTC` unless you pass `-Tz` (Windows timezone IDs don't translate to IANA). |
| **Shopify now/skip** | skip | If you say yes: shop domain (e.g. `your-store.myshopify.com`), client ID and client secret are written to `.env` (later readable in Settings → Shopify). If you skip, both are simply empty until you configure them in-app — you can test the connection any time. |
| **Demo data** | yes | Loads the `DEMO-` dataset ([details](#demo-data)) — 5 vendors, 39 products, 2 warehouses, PO history. Purgable at any time. Choose `--no-demo` to start with a completely empty catalog. |

### Updating an existing installation

Re-run the installer — it detects `.env` / `docker-compose.installer.yml` /
`data/openinventory.db` and switches to **upgrade mode**: your existing
`.env` is backed up (never silently overwritten), your `data/` directory is
untouched, the container is rebuilt from the updated source, and the demo
seed is skipped if demo rows already exist.

Manual equivalent (if you manage Docker yourself):

```bash
git pull            # or unpack a newer source archive
docker compose up -d --build
```

The SQLite schema migrates itself additively on startup (columns are added
with `ALTER TABLE`; nothing is dropped).

### Uninstalling

| Action | Linux | Windows |
| --- | --- | --- |
| Remove app, keep data | `./installer/uninstall.sh` | `installer\Uninstall.ps1` |
| Remove app **and delete all data** | `./installer/uninstall.sh --purge` | `installer\Uninstall.ps1 -Purge` |

Both ask for confirmation (type `y`/`yes`). `--purge` refuses to delete a
path that does not look like an OpenInventory data directory (must contain
`openinventory.db` or `backups/`) and refuses obviously unsafe paths (drive
root, home directory, `/`). Uninstall removes: the containers, the locally
built image, and the generated `docker-compose.installer.yml` and `.env`.
The source checkout is never deleted.

---

## Getting started walkthrough

After installing, open the URL printed in the summary card
(default **http://localhost:8410**). The sidebar on the left lists every
page: Dashboard, Items, Stock & Warehouses, Transactions, Purchase
Suggestions, MRP, Sales, Manufacturing, Reports, Write-offs, QuickBooks,
Bulk Inventory, Shopify, Shopify Imports, Settings.

A sensible first session:

1. **Settings → Company** — replace the sample company identity with yours
   (name, address, phone, email). These show up on purchase-order PDFs and
   in emails to vendors.
2. **Settings → Email** — enter your SMTP details (e.g. Microsoft 365:
   `smtp.office365.com`, port `587`, STARTTLS). Click **Test email** — it
   sends a real message to your own From address; if it arrives, outbound
   mail works.
3. **Items** — if you installed with demo data, browse the `DEMO-` catalog
   (search any name containing `DEMO-`, e.g. `DEMO-FSH-001`). Click a SKU to
   open the full item view, or **View** in the list.
4. **Items → + New item** — choose *New part number* (or *Supersession* when
   replacing a part), or start from a blank form. Save, then add a photo by
   uploading a file or pasting an image URL (max size/quality are set in
   **Settings → Images**).
5. **Stock & Warehouses** — see the per-warehouse balances, add stock with
   an adjustment, or move stock between warehouses with a transfer.
6. **Purchasing** — send a request for quote when you need bids, turn the
   quoted lines into a purchase order, receive it partially or fully, and
   optionally generate the PO PDF and email it to the vendor.
7. **Reports** — the Valuation tab shows inventory value at cost/price;
   download the CSV for accounting.

If you loaded demo data, everything in this walkthrough works out of the box.

---

## Core concepts

Inventory data is intentionally simple to follow:

**Item → StockBalance (per warehouse) ← StockTransaction (every change)**

All quantity moves pass through one code path that updates the balance and
writes a signed ledger entry in the same database transaction — stock can
never silently drift. Negative balances are rejected.

### Items (and categories)

Items are your catalog: SKU (unique), name, category, unit of measure,
cost, price, reorder level, max qty, type, barcode, description, photo.

- **Types:** `stock` (normal part), `assembly` (has a BOM, built from parts),
  `service` (no physical stock).
- **Categories** are free-text; the Items page groups no tabs — filter via
  search. The Bulk Inventory and Shopify Imports pages provide category/
  vendor-style grouping where it makes sense.
- **Search** matches SKU, name, description and barcode; scanners work as
  keyboards (scan → type is already complete).
- **Primary / secondary vendor:** each item has a primary vendor and an
  optional secondary (backup) vendor, both chosen from a dropdown in the item
  editor. Pick **＋ Add new vendor…** in the dropdown to create a supplier
  without leaving the item. The Items list shows the primary vendor in a
  sortable column; free-text vendors from older imports are converted to
  vendor records automatically at startup.
- **Barcodes:** new items get an internal EAN-13 barcode (prefix `200`)
  automatically when the barcode field is left blank. Items created before
  this feature are backfilled at startup. **Generate** in the item editor
  previews or replaces the code.
- **Inline editing:** in the list you can edit *cost* and *price* directly
  via the number cells.
- **View vs Edit:** **View** opens the item's detail page (stock per
  warehouse, BOM, where-used, open POs/SOs, recent transactions, serial
  numbers). The **Edit** button on that page opens the editor. In the list,
  **Off** soft-deletes (deactivates) an item — transaction history is kept.
- **Photos:** upload JPEG/PNG/WebP (any readable image; converted to JPEG,
  resized to `image_max_width` (default 1600 px), quality `image_quality`
  (default 85)) — or paste an image URL; OpenInventory downloads, validates
  and re-encodes it. 15 MB cap; never upscaled.

### Vendors

Vendors hold contact info used on POs (PDF + email). **Purchase Suggestions**
uses reorder level vs on-hand to propose what to buy, from preferred
vendors (preferred vendor per item lives in the vendor-parts table and can
be flagged from purchasing flows).

In **Purchasing → Vendors**, use **＋ New vendor** to add a supplier, or
**Edit** on any row to change its name, contact, email, phone, address or
website. Names are trimmed and must be unique (case-insensitive); edits take
effect immediately on existing POs, quote requests and PDFs because they
reference the vendor record. **Catalog** opens that vendor's part catalog
(see [Purchasing](#purchasing)).

**Import contact info from website:** enter a vendor's website in the
New/Edit form and click **Import contact info** — OpenInventory fetches the
site (plus up to two linked Contact/About pages on the same host) and fills
*empty* contact, email, phone and address fields for review before saving.
For an existing vendor with a saved website, the **Import** button on the
Vendors row fills missing fields directly. Only public `http(s)` URLs are
allowed; local/private network addresses are blocked, and requests are
size- and timeout-limited. Existing values are never overwritten.

### Warehouses

Warehouses are physical locations (e.g. `MAIN`, `WEST`). Each has a unique
`code` and a display name. Stock is tracked per item per warehouse.
Transfers move quantity between warehouses atomically, with a reference.

### Stock levels

`on hand` = sum across warehouses (or the number shown per warehouse on the
detail page). `reorder level` triggers low-stock highlighting and feeds
Purchase Suggestions. `max qty` feeds overstock alerts. Test these in the
Items list and on the Dashboard.

### Transactions (the stock ledger)

Every receipt, issue, adjustment, transfer and production move writes one
signed `StockTransaction` row with type, reference and note:

| Type | Created by |
| --- | --- |
| `receipt` | Receiving a PO line |
| `issue` | Shipping a sales order |
| `adjust` | Manual adjustment (counts, corrections, opening balances) |
| `transfer` | Inter-warehouse move |
| `production` | Consuming components / producing assemblies |
| write-off | Negative adjustment with a reason code |

View them on the **Transactions** page (filterable by item/warehouse). The
**Write-offs** page exists for negative adjustments with reason codes
(damaged, obsolete, theft…), with CSV export.

### Purchase orders

Draft → ordered → received/cancelled, with line-level partial receiving.
Each PO includes an optional **Job #** (shown next to the PO number, in the PO
detail, and on the PDF) for tying the order to a job/work order.
Receiving updates stock with a moving-average cost. POs support revision
history (every edit is logged) and **PDF output with letterhead** (Company
settings) plus **email to vendor** (Email settings). Statuses shown depend on
the tabs on the Purchasing page (Open / Received / All / Cancelled).

#### Ship-to address

Each PO has an optional **Ship-to address** (multi-line). Leave it blank on
creation or click **Use company address** while editing to fall back to
`company_address` from Settings → Company. When set, the PO PDF shows separate
**SHIP TO** (your custom address) and **BILL TO** (company name, address and
contact) blocks; when blank, the PDF keeps the combined **SHIP TO / BILL TO**
company block as before. Changing or clearing the ship-to address is recorded
in the PO's edit history and appears in emailed PDFs too.

#### Change orders

Open a PO to see its **Change orders** panel. A change order is a numbered,
formal amendment (`CO-0001`, `CO-0002`, …) that records a **reason**, optional
note, and the resulting quantity/unit cost for each affected item, together with
the before/after PO total and the net change.

- **New change order** starts a draft pre-filled with the PO's current lines.
  Edit the new qty/cost, add an item, or set a qty to `0` to remove a line, then
  create the draft. The PO is **not** changed yet.
- **Approve & apply** applies the draft to the PO, logs it in the edit history,
  and includes it in the PO PDF (and therefore in an emailed PDF).
- **Reject** records the decision without changing the PO; **Discard** deletes
  a draft entirely.

Only one draft per PO is allowed, and direct "Edit PO" is disabled while a
draft exists. You cannot reduce a line below its already-received quantity or
remove a line that has been received. If the PO is edited elsewhere after a
draft is created, approval is blocked so the draft cannot overwrite newer
values — discard it and create a fresh one.

### Requests for quote

The **Quote requests** tab on the Purchasing page records the prices you ask
vendors to bid on before committing to a purchase order. Each request has a
vendor, an optional response-by date and one or more lines with the item,
quantity, target price, lead time and the vendor's part number.

Lifecycle: `draft` → `sent` → `received` → `closed`. Email the request to the
vendor from the request dialog (Email settings), then enter their quoted unit
prices and lead times as they reply. Saving any quoted price moves the request
to `received`. **Convert to PO** creates an ordered purchase order from every
line that has a quoted price above zero and updates the vendor's catalog with
the part number, lead time and price. Lines without a quoted price are left
out of the PO.

### Sales orders

Draft → confirmed → shipped/cancelled. Shipping issues stock (FIFO-ish
moving average pricing), decrements balances and writes ledger rows.

### Manufacturing (BOM and production orders)

Assemblies (`item_type = assembly`) hold a multi-component BOM (editable in
Manufacturing). A production order pre-checks component availability across
the whole BOM — all-or-nothing; a build never half-consumes materials. It
consumes components and produces the assembly, and writes
`production` ledger rows. Production cost reports roll component + labor
cost forward.

### Write-offs

Negative stock adjustments may require a reason code
(`stock_adjust_require_reason` in Settings → Inventory, default on). The
Write-offs page summarizes them by date range and reason, with CSV export.

---

## Shopify integration

OpenInventory can **import** finished-goods products and stock levels from a
Shopify store you own. **The import direction is one-way: Shopify →
OpenInventory. OpenInventory never writes to your store.** (See
[the read-only guarantee](#the-read-only-guarantee).)

### Connecting

1. In Shopify Admin, create a **custom app** (Settings → Apps and sales
   channels → Develop apps) and note the **Client ID** and **Client Secret**.
   Grant at least `read_products`, `read_inventory`, `read_locations`.
2. In OpenInventory, open **Settings → Shopify**:
   - **Shop**: your `your-store.myshopify.com` domain
   - **Admin API version**: default `2025-10`
   - **Client ID** / **Client Secret**
3. Click **Test Shopify connection** — it exchanges your client credentials
   for an access token (client-credentials grant) and lists your locations.
   If it works you will see `Connection OK — Shopify returned N location(s).`
   The token is kept in memory/env; the client secret is stored in the local
   database only (see [secrets](#how-secrets-are-stored)).

### Mapping locations to warehouses

After connecting, open **Shopify** in the sidebar. The page shows the
**Location → warehouse mapping** table: each Shopify location (name, type,
active flag) with a warehouse dropdown. Pick the matching OpenInventory
warehouse per location. Imported stock is written into those warehouses.
Unmapped locations are simply skipped for stock writes (their products still
import as items).

### Running the import

On the Shopify page:

1. **Preview import** — dry run: counts of products, variants with/without
   SKU, unknown SKUs (created fresh) vs already-known SKUs, and how many
   locations are mapped. Nothing is written.
2. **Import from Shopify now** — runs the import:
   - One OI item per variant: name from product title (+ variant title when
     not "Default Title"), SKU, barcode, price, vendor string; `item_type`
     is always `stock` and the Shopify product type is stored as the item
     category. Hidden/draft products are imported too, as long as the variant
     carries a SKU.
   - Missing items are **created** with `source = 'shopify'` and
     `source_vendor = <their vendor>`; existing items are updated in place.
   - **Stock**: for each mapped location, the variant's Shopify on-hand is
     reconciled into the mapped warehouse — a zero-movement if already in
     sync, an adjustment transaction if not (first import creates the balance
     rows as receipts).
   - Re-running the import is safe: balances are reconciled to Shopify's
     counts; items are matched by SKU, never duplicated.

### The Shopify Imports page

**Shopify Imports** in the sidebar lists everything with `source = 'shopify'`,
grouped into **vendor tabs** (color-coded) plus an "Uncategorized" tab. Each
row shows the item with its Shopify vendor. The empty state offers a
one-click **Import from Shopify now** button (with a **Preview import**
companion). In the regular Items list, imported items carry a small
**`shopify`** badge next to the SKU.

**History:** each import run is recorded (the **imports** ledger, visible via
the API at `GET /api/shopify/imports`) — product count, stock rows written,
timestamps, mapped locations.

### The read-only guarantee

OpenInventory's Shopify client (`backend/app/shopify_client.py`) only ever
issues **HTTP GET** requests against the Shopify Admin API, over TLS, with a
short-lived access token minted from your client credentials. There is no
code path that POSTs/PUTs/DELETEs to Shopify — prices, inventory, and
products in your store cannot be modified by this app. If you disconnect or
delete the app credentials, the import buttons simply report
"not configured".

---

## Settings page — every group and option

Settings are stored in the application's own database (table `app_settings`)
and take effect immediately — **no restart required**. Options are grouped;
changes are saved with **Save changes** (there is a discard button too).

### Company

Used on PO PDFs and emails.

| Key | What it stores |
| --- | --- |
| `company_name` | Printed on every PO PDF and in email bodies |
| `company_contact` | Contact name on the letterhead |
| `company_address` | Multi-line address (textarea) |
| `company_phone` | Phone number |
| `company_email` | Address used for outgoing mail if Email settings are absent |

> The shipped defaults are neutral sample values (`OpenInventory` letterhead,
> a fictional address). Replace all of these with your company details before
> sending POs.

### Email

| Key | Default | Notes |
| --- | --- | --- |
| `smtp_host` | `smtp.office365.com` | Your SMTP server |
| `smtp_port` | `587` | STARTTLS port |
| `smtp_user` | *(empty)* | Login (usually your email address) |
| `smtp_password` | *(empty)* | Password / app password — shown as a password field |
| `smtp_from` | *(empty)* | Envelope From; defaults to `smtp_user` if unset |
| `smtp_from_name` | sample value | Display name in the From header |
| `smtp_use_tls` | on | STARTTLS before authentication |

**The Test email button really sends** a message (`Subject: OpenInventory
SMTP test`) from `smtp_from` to `smtp_from`. If you receive it, SMTP works —
test it before emailing vendors. Without a saved password the button fails
with `SMTP password is not set — save the SMTP settings first`.

### Shopify

See [Shopify integration](#shopify-integration). Keys: `shopify_shop`,
`shopify_api_version` (`2025-10`), `shopify_client_id`, `shopify_client_secret`.

### Inventory

| Key | Default | Notes |
| --- | --- | --- |
| `low_stock_enabled` | on | Highlight items at/below reorder level + Dashboard list |
| `overstock_enabled` | on | Flag items above max qty |
| `default_reorder_level` | `0` | Pre-filled on new items |
| `default_warehouse_code` | `MAIN` | Pre-selected in stock/adjust modals |
| `stock_adjust_require_reason` | on | Negative adjustments require a write-off reason code |

### Images

| Key | Default | Notes |
| --- | --- | --- |
| `image_max_width` | `1600` | Longest-side cap on save; smaller images are kept as-is |
| `image_quality` | `85` (50–95) | JPEG quality for stored photos |

### QuickBooks

| Key | Default | Notes |
| --- | --- | --- |
| `export_qbo_cogs_account` | `Cost of Goods Sold` | Written into the Items CSV COGS column |
| `export_qbo_income_account` | `Sales` | Income column |
| `export_qbo_asset_account` | `Inventory Asset` | Asset column |
| `export_qbo_include_services` | on | When off, service items (e.g. labor) are excluded from the Items CSV |

The CSV download buttons live in **Settings → Maintenance → Exports** (and on
the **QuickBooks** page).

### Features

Feature switches hide/show pages:

| Key | Controls |
| --- | --- |
| `feature_shopify_sync` | Shopify + Shopify Imports pages |
| `feature_quickbooks_export` | QuickBooks page |
| `feature_bulk_operations` | Bulk Inventory page |
| `feature_writeoffs` | Write-offs page |

### Maintenance

| Key | Default | Notes |
| --- | --- | --- |
| `backup_retention` | `10` | Keep newest N backups in `/data/backups` (`0` = keep all) |
| `backup_on_start` | on | On every app start, create a backup if none exists for today |

The **Maintenance** tab also has an **Exports** section (one-click CSV
downloads for Items, Vendors, Customers, Open POs, Open SOs) and the
**Backups** panel (see [Backup](#backup-and-restore)): Download database,
Backup now, per-backup Restore/Delete, and a live list.

### Branding

Replace the built-in **OpenInventory** wordmark that appears in the sidebar
(and in the browser tab icon) with your own logo, or revert at any time.

- **Upload logo** — PNG, SVG or JPEG, max 2 MB (validated by content, not by
  file extension; SVGs containing scripts, `foreignObject`, event handlers or
  external hrefs are rejected outright)
- **Fetch from URL** — same validation after download (≤ 2 MB, must be an
  image); supported http/https
- **Preview** — shows the currently active logo (or the built-in wordmark
  when none is set)
- **Reset to default** — deletes the stored file and restores the built-in
  branding everywhere

The logo file lives in your data directory (`/data/branding/logo.<ext>` in
Docker; the directory holding the SQLite file in development) — never in the
container image. PDF letterheads render the custom logo only when it is a
PNG or JPEG (reports can't draw SVGs); SVG logos fall back to the built-in
letterhead for POs.

### How secrets are stored

Secrets (`smtp_password`, `shopify_client_secret`, `shopify_access_token`)
are stored in the same SQLite `app_settings` table but are **base64-encoded
with a `b64:` prefix** and **never returned to the browser** — the API only
reports whether each secret is set. Honest framing: base64 is **encoding, not
encryption** — the SQLite file itself is the trust boundary. Anyone with file
read access to `/data` can decode these values. Protect the directory; treat
`openinventory.db` as sensitive. (Real encryption at rest is on the roadmap.)

Non-secret settings are stored and returned in plain text so the UI can
show them.

### Test buttons

| Button | Where | What happens |
| --- | --- | --- |
| **Test email** | Settings → Email | Sends a real test email to your `smtp_from`; reports `SMTP failed: <reason>` on problems (wrong password, blocked TLS, unreachable host). |
| **Test Shopify connection** | Settings → Shopify | Exchanges client credentials for a token and lists locations. Read-only. |
| **Discard changes** | Every settings tab | Reloads saved values, discarding edits |

## QuickBooks and CSV exports

**Settings → Maintenance → Exports** and the **QuickBooks** page both offer:

| Export | Contents |
| --- | --- |
| Items CSV | Item master in a QuickBooks-importable layout (name, type, cost, price, qty on hand, reorder, preferred vendor, UOM, barcode, class, COGS/Income/Asset accounts) |
| Vendors CSV | Vendor list (name, contact split, address lines, phone, email) |
| Customers CSV | Customer list, same layout |
| Open POs CSV | Open purchase orders, line-level (reference for manual bill entry in QB) |
| Open SOs CSV | Open sales orders, line-level (reference for manual invoice entry) |

Phase 0 = CSV hand-off to QuickBooks; there is **no live QBO connection**.
Account mapping is configured in **Settings → QuickBooks** (see above).

Valuation and standard report CSVs (valuation, write-offs) are downloaded
from the **Reports** and **Write-offs** pages respectively.

---

## Reports

The **Reports** sidebar page has seven tabs:

| Tab | Shows |
| --- | --- |
| Valuation | On-hand value at cost and at price, per item, with a **Download valuation CSV** button |
| Sales | Sales over a date range, top sellers |
| Purchasing | Purchases over a date range |
| Part Activity | Transaction activity per part over a range |
| Production Cost | Component + labor roll-up for assemblies |
| Stock Aging | How long stock has been sitting |
| Scorecard | Process KPIs (fill rate, receipts on time…) |

Plus **Write-offs** (its own page, with reason-code filter and CSV export),
the **Dashboard** (KPIs, low-stock list, recent transactions) and the
**QuickBooks** export page.

---

## Demo data

The `DEMO-` dataset is **optional, off-able at install time, and strictly
separable from real data**. It contains:

- **5 vendors** (`DEMO- Acme Fishing Tackle Co.` etc.)
- **39 products** across Fishing / Hunting / Camping / Accessories / Apparel,
  every SKU prefixed `DEMO-` (`DEMO-FSH-001` …), all with cost, price,
  reorder levels and barcodes (`DEMO…`)
- **3 assemblies** with small BOMs (`DEMO-ASM-001` Beginner Fishing Kit …)
- **2 warehouses** (`DEMO-MAIN`, `DEMO-WEST`)
- **6 purchase orders** (`DEMO-PO-0001`…: a mix of received, ordered and one
  partially received) with matching receipt ledger rows
- Opening stock posted through the normal stock ledger (type `adjust`)

**Purging demo data** — safe, surgical, deletes only `DEMO-` rows:

```bash
# from the source directory (installer-based installs)
docker compose -f docker-compose.yml -f docker-compose.installer.yml exec -T openinventory python -m app.seed_demo --purge
# plain development/venv installs
python -m app.seed_demo --purge
```

The purge deletes: `DEMO-` items, their stock balances/transactions, BOM
lines touching them, demo POs (`DEMO-PO-*`) with lines/revisions, demo
warehouses (`DEMO-%`) and demo vendors (`DEMO-%`). It refuses to touch
anything that is not prefixed `DEMO-`.

**Real data safety:** the seeder reads real rows only to check for SKU
collisions and never writes outside the `DEMO-` namespace. Fresh installs
from the one-click installer never contain anything but `DEMO-` sample data;
choosing `--no-demo` installs an empty catalog.

---

## Backup and restore

Delivered in **Settings → Maintenance**:

- **Auto-backup on start** (`backup_on_start`, default on): once per day, on
  app start, a timestamped copy `/data/backups/openinventory-YYYYMMDD-HHMMSS.db`
  is written; retention (`backup_retention`, default 10) prunes older ones.
- **Backup now**: immediate same-format backup, then retention pruning.
- **Download database**: streams the live `openinventory.db` as an
  attachment (read-only copy).
- **Restore (per listed backup)**: validates the file first
  (`PRAGMA integrity_check` + required tables `items`, `warehouses`,
  `stock_balances`, `stock_transactions`), then replaces the live database
  in place. **This overwrites live data. Read the confirmation dialog.**
- **Restore from upload** (`POST /api/settings/backup/restore-upload`,
  multipart `.db` file): same validation, then swap.
- **Delete**: removes a listed backup.
- All backups live inside your data directory (`/data/backups` →
  `./data/backups` on installer-based installs) — they survive rebuilds.

> Backups are only as safe as the disk. Copy `./data` (or snapshot the
> `openinventory-data` volume) to another machine for real disaster recovery.

---

## Upgrade and uninstall

**Upgrade (standard / host has the source checkout)**

1. Back up first (Settings → Maintenance → **Backup now**, or copy `./data` / the `openinventory-data` volume).
2. Get the new source (`git pull` if you cloned the repo, or download/unpack the new source archive/installer snapshot).
3. Rebuild and restart:
   - Installer-based install: re-run `./installer/install.sh` (same flags as before). It rebuilds and restarts in place.
   - Manual Docker: `docker compose up -d --build`
4. Verify: open the app and confirm the footer/API version, and check `GET /api/health` returns `{"status":"ok"}`.

Schema migrations are additive and run automatically on startup, so existing data is preserved. Keep `./data` / the `openinventory-data` volume — do not delete it.

**Upgrade (remote host, no git on host — SFTP/upload workflow)**

Use this when the host runs Docker but does not have the repo as a git checkout (example: source lives in `/opt/openinventory`).

1. Back up the live DB/volume on the host.
2. Upload only the source files that changed (or the full source) to the host's source directory (e.g. `/opt/openinventory`). Do **not** upload/copy `.env`, `data/`, `*.db`, `backups/`, `node_modules/`, `frontend/dist/`, or `.venv/`.
3. On the host, from the source directory:
   ```bash
   docker build --network=host -t openinventory-openinventory .
   docker compose up -d --force-recreate
   ```
   (`--network=host` is needed on hosts where Docker's default build DNS cannot reach package registries.)
4. Verify:
   ```bash
   curl -fsS http://127.0.0.1:8410/api/health
   docker logs --tail 50 openinventory-openinventory-1
   ```
5. Confirm the reported version in the UI footer / OpenAPI (`/openapi.json` → `info.version`).

**Release/update checklist (maintainers)**

1. Make and test changes locally (`python -m compileall -q backend/app`, `cd frontend && npm run build`).
2. Bump version in `backend/app/main.py`, `frontend/package.json`, `frontend/package-lock.json`, `frontend/src/App.jsx`, and installer version text as needed.
3. Update `docs/MANUAL.md` / README for user-visible behavior.
4. Deploy to the target host and verify health + version + a real smoke test.
5. Refresh the installer/source snapshot (exclude `.git`, `node_modules`, `frontend/dist`, `.venv`, `__pycache__`, DB/backups, `.env`, install logs), commit, and push to GitHub.

**Uninstall** — see [Uninstalling](#uninstalling). Keeps data by default;
`--purge` deletes `./data` after two checks (path safety + "looks like an OI
data directory").

---

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| **Port already in use** | Pick another: `./installer/install.sh --port=8420` (explicit port busy → exit 3). Auto-detect covers 8410–8420. |
| **docker: command not found** | Install Docker Desktop (Windows/macOS) or Docker Engine + Compose v2 plugin via your distro's packages; the installer offers `winget`/`apt-get`/`dnf`/`pacman` installs with your consent. |
| **docker daemon not reachable / permission denied** | Start Docker Desktop, or `sudo systemctl start docker`. On Linux your user must be in the `docker` group: `sudo usermod -aG docker $USER` then log out/in (or re-run the installer with `sudo`). |
| **Health check times out** | `docker compose logs --tail 100 openinventory` (installer prints this automatically, exit 6). Look for Python tracebacks; verify `DATABASE_URL` points at `/data/openinventory.db`; verify the volume mounted. |
| **Health check OK but page is blank** | Hard-refresh (Ctrl/Cmd+Shift+R); confirm the frontend was built in the image (build log line `vite v6 … built`). |
| **SMTP test fails "authentication unsuccessful"** | Use an *app password* (Microsoft 365) not your interactive password; confirm port 587 + STARTTLS; confirm the From address is allowed to send. |
| **Shopify "not configured"** | Fill Settings → Shopify; re-test. Token is minted via client-credentials grant; no scopes to check beyond read_products/inventory/locations. |
| **Shopify import shows 0 items** | Your variants may have no SKU — set SKUs in Shopify first. Preview shows the exact counts. |
| **Stock negative errors** | By design: `apply_stock()` refuses negative balances. Create an adjustment to correct the count, with a write-off reason if negative. |
| **Restore fails "not a valid SQLite database"** | The file failed `integrity_check` or lacks required tables — pick another backup. |
| **Installer can't write log** | `install.sh` falls back to console-only when `installer/` is read-only. |
| **Custom logo doesn't change** | The logo URL is versioned (`?v=<timestamp>`), so browsers pick up changes immediately — hard-refresh anyway. If uploads succeed but the sidebar still shows the wordmark, the Branding tab preview is the source of truth. |

**Where the logs live:** installer → `installer/install.log`; container →
`docker logs openinventory-openinventory-1` (compose project name
`openinventory`).

---

## Architecture and API

- **Backend** — FastAPI + SQLAlchemy 2 + SQLite. Single code path for stock
  mutation (`services.apply_stock`), API routers per domain.
- **Frontend** — React + Vite, no framework beyond React; hash-less push
  state navigation.
- **Data** — SQLite at `/data/openinventory.db` (volume). Tables include
  items, warehouses, stock_balances, stock_transactions (immutable ledger),
  purchase/sales orders + lines + revisions, BOM lines, production orders,
  vendors, customers, write-off reasons, app_settings, shopify_locations.
- **Backup** — `/data/backups/`.

Interactive API documentation is at **`/docs`** on any instance (Swagger UI).
Useful endpoints: `GET /api/health`, `GET/POST /api/items`,
`GET /api/dashboard`, `GET /api/dashboard/reports/valuation`,
`GET/POST/PUT /api/vendors`, `POST /api/vendors/import-contact`,
`POST /api/vendors/{id}/import-contact`, `/api/quote-requests`,
`GET/POST/PUT /api/purchase-orders`, `/api/purchase-orders/{id}/change-orders`,
`/api/quickbooks/*.csv`,
`GET/PUT /api/settings`, `POST /api/settings/backup/run`.

---

## Security

- **No authentication is built in.** Bind to `127.0.0.1` (default) or a
  trusted LAN only; put a reverse proxy with auth in front for anything
  else. LAN binding requires explicit confirmation in the installer.
- `.env` (with any secrets) is gitignored and written mode `600`.
- Base64 in `app_settings` is encoding, not encryption — restrict file
  access to `/data`.
- The Shopify client is read-only (GET) toward your store; it cannot modify
  products, inventory or prices.
- Demo data is `DEMO-`-prefixed and carries no real information.
- Source builds pin all dependencies (Python `requirements.txt` `==`-pinned;
  Docker base images fully pinned; frontend built via `npm ci` from
  `package-lock.json`).

---

## Version history

| Version | Changes |
| --- | --- |
| **v0.5.5** | Dependency update: pinned **FastAPI 0.170.3** (from 0.163.2); local tooling pip 26.3.1 / pypdf 7.4.2 aligned. |
| **v0.5.4** | Per-PO **Ship-to address** field (create/edit/detail/API, editable or clearable to use company address), separate **SHIP TO** / **BILL TO** blocks in PO PDFs and emailed PDFs, edit-history logging, automatic DB migration. |
| **v0.5.3** | Vendor **Website** field (API/form/sortable column) plus **Import contact info** from a vendor's website (homepage + Contact/About links; contact name, email, phone, address; SSRF-hardened). Installer tool version aligned; docs/API notes updated. |
| **v0.5.2** | **Edit vendor** in Purchasing → Vendors (shared create/edit form, trimmed unique name validation). |
| **v0.5.1** | PO **Job #** field (list/detail/edit/PDF, revision history); PO **change orders** (`CO-####` draft/approve/reject/discard with line deltas, before/after totals, stale-draft guard, PDF/email visibility); quote requests (RFQs); vendor/barcode improvements; backup/restore and update-procedure docs; installer/source snapshot aligned. |
| **v0.5.0** | First release of the formal PO change-order workflow. |
| **v0.4.0** | Installer package (Linux + Windows), user manual, pinned builds, custom branding/logo, maintenance backups, CSV/QuickBooks exports. |

Releases and source archives: https://github.com/bryancirwin-dotcom/OpenInventory/releases

---

*OpenInventory is MIT-licensed. See LICENSE. Not affiliated with Almyta
Systems. Shopify is a trademark of Shopify Inc. QuickBooks is a trademark of
Intuit Inc.*
