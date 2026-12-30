# 7. Reports, exports, and Shopify

> **Applies to:** v0.5.6 · **Skill level:** beginner

OpenInventory provides built-in operational reports, CSV hand-off exports for
accounting, and a **read-only** import from Shopify.

---

## 7.1 Reports page — seven tabs

Open **Reports** in the sidebar and choose a tab:

| Tab | Shows |
| --- | --- |
| **Valuation** | On-hand inventory value at cost and at price, per item, with **Download valuation CSV** (`stock-valuation.csv`) for balance-sheet/accounting work |
| **Sales** | Sales over a date range and top sellers |
| **Purchasing** | Purchases over a date range |
| **Part Activity** | Transaction activity per part over a date range |
| **Production Cost** | Component + labor cost roll-up for assemblies |
| **Stock Aging** | How long stock has been sitting |
| **Scorecard** | Process KPIs (fill rate, receipts on time, …) |

Other views: **Dashboard** (KPIs, low-stock list, recent transactions),
**Write-offs** (reason-code summary with CSV export — see
[4.5](04-stock.md#45-write-offs)), and **QuickBooks** (CSV exports).

---

## 7.2 How to export inventory valuation

1. Open **Reports → Valuation**.
2. Review total value at cost and at price and the per-item breakdown.
3. Click **Download valuation CSV** and save the file for your accountant or
   spreadsheet.

---

## 7.3 QuickBooks and CSV exports

**Phase 0 = CSV hand-off; there is no live QuickBooks connection** in v0.5.6.
The buttons live in both **Settings → Maintenance → Exports** and the
**QuickBooks** page.

| Export | Contents | Use in QuickBooks |
| --- | --- | --- |
| **Items CSV** | Item master in QB-import layout: Item Name, Type, Cost, Sales Price, Quantity On Hand, Reorder Point, Preferred Vendor, Unit of Measure, Manufacturer's Part Number, Barcode, Class, COGS/Income/Asset accounts | Import list of Product/Service items |
| **Vendors CSV** | Vendor list: name, contact split, address lines, phone, email | Import vendor list |
| **Customers CSV** | Customer list, same layout | Import customer list |
| **Open POs CSV** | Open purchase orders, line-level | Reference for manual bill entry |
| **Open SOs CSV** | Open sales orders, line-level | Reference for manual invoice entry |

Account names and service-item inclusion are configured in
**Settings → QuickBooks** (see [2.7](02-settings.md#27-quickbooks)). The
**QuickBooks export** feature switch in Settings → Features hides the
QuickBooks page.

In QuickBooks Desktop: **File → Utilities → Import → Excel Files**. In
QuickBooks Online: **Settings → Import Data**. Column names match the import
wizards where possible; you can remap the COGS/Income/Asset account columns in
the wizard. Transactions (bills/invoices) are still entered manually in
QuickBooks; see [docs/QUICKBOOKS-SCOPE.md](../QUICKBOOKS-SCOPE.md) for design notes.

---

## 7.4 Shopify integration (read-only)

OpenInventory can **import** finished-goods products and stock levels from a
Shopify store you own. **The import direction is one-way: Shopify →
OpenInventory. OpenInventory never writes to your store.**

### Step 1 — Create a custom app in Shopify

1. In Shopify Admin: **Settings → Apps and sales channels → Develop apps →
   Create an app**.
2. Configure **Admin API access scopes** with at least
   `read_products`, `read_inventory`, and `read_locations`.
3. Install the app and note the **Client ID** and **Client Secret**.

### Step 2 — Connect in OpenInventory

1. Open **Settings → Shopify** and enter:
   - **Shop**: `your-store.myshopify.com` (the myshopify domain, not your public domain)
   - **Admin API version**: default `2025-10`
   - **Client ID** and **Client secret**
2. Click **Save changes**, then **Test Shopify connection**.
3. Success looks like `Connection OK — Shopify returned N location(s)`.

### Step 3 — Map Shopify locations to warehouses

1. Open **Shopify** in the sidebar to see the **Location → warehouse mapping**
   table (location name, type, active flag, warehouse dropdown).
2. Choose the matching OpenInventory **warehouse** for each Shopify location.
3. Unmapped locations are skipped for stock writes, but their products still
   import as items.

### Step 4 — Preview, then import

1. Click **Preview import** (dry run). It reports counts of products, variants
   with/without SKU, unknown vs already-known SKUs, and mapped locations.
   **Nothing is written.**
2. Click **Import from Shopify now** to run the import:

| What | Behavior |
| --- | --- |
| Variants | One OI item per variant; name from product title (+ variant title when not "Default Title"), SKU, barcode, price, Shopify vendor string, category = Shopify product type, `item_type = stock`. Hidden/draft products are imported too if the variant has a SKU. |
| Missing items | Created with `source = 'shopify'` and `source_vendor` set to Shopify's vendor string |
| Existing items | Matched by SKU and updated in place — never duplicated |
| Stock | For each mapped location, Shopify on-hand is reconciled into the mapped warehouse (zero-movement if already in sync; adjustment transaction if not; first import creates balances as receipts) |

Re-running the import is safe: it reconciles to Shopify's current counts.

### Step 5 — Review imported items and history

- **Shopify Imports** in the sidebar lists everything with `source = 'shopify'`,
  grouped into color-coded **vendor tabs** plus **Uncategorized**. Its empty
  state offers one-click **Import from Shopify now** and **Preview import**.
- Imported items carry a small **`shopify`** badge in the regular **Items** list.
- Each import run is recorded in the imports ledger (`GET /api/shopify/imports`)
  with product count, stock rows written, timestamp, and mapped locations.

### The read-only guarantee

`backend/app/shopify_client.py` only issues **HTTP GET** requests to the
Shopify Admin API over TLS with a short-lived token minted from your client
credentials. There is no POST/PUT/DELETE code path — prices, products, and
inventory in your Shopify store cannot be modified by OpenInventory. If you
clear the credentials, the buttons report "not configured".

> Feature switch: **Settings → Features → Shopify sync** disables the Shopify
> page when off.
