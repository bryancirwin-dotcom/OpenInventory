# 4. Stock and warehouse operations

> **Applies to:** v0.5.6 · **Skill level:** beginner

Every quantity change in OpenInventory goes through one code path
(`apply_stock`) that writes a **signed ledger row** and updates the per-warehouse
balance in the same transaction. You can always explain current stock by
reading the ledger; balances never drift silently and cannot go negative.

---

## 4.1 Concepts

| Term | Meaning |
| --- | --- |
| **Warehouse** | A physical location with a unique code (`MAIN`, `WEST`, …) |
| **On hand** | Sum of balances across all warehouses (or a single warehouse balance on the item detail page) |
| **Reorder level / max qty** | Thresholds used for low-stock and overstock alerts, Purchase Suggestions, and MRP |
| **Ledger transaction** | One signed entry with a type, quantity, reference, and note |

| Ledger type | Created by |
| --- | --- |
| `receipt` | PO receiving, positive manual adjustment/bulk load, first Shopify import |
| `issue` | Shipping a sales order, negative manual adjustment/bulk load/write-off |
| `adjust` | Shopify import reconciliation (and demo seed data) |
| `transfer_out` / `transfer_in` | The two signed rows of a warehouse transfer |
| `production_consume` | Consuming BOM components on production completion |
| `production` | Producing the finished assembly on production completion |

---

## 4.2 How to add opening stock or correct a count (Adjustment)

1. Open **Stock & Warehouses** (or the item's detail page) and click **Adjust**.
2. Pick the **Item** (scan the barcode or search by SKU/name) and the
   **Warehouse** (default from Settings → Inventory).
3. Enter a **signed quantity**:
   - Positive (`+50`) adds stock, e.g. opening balance or found overage.
   - Negative (`-3`) removes stock, e.g. damage, loss, or cycle-count shrink.
4. Add a **Reference** and **Note**. For a negative quantity, the form also
   shows a **Write-off reason** dropdown (e.g. `DAMAGE`, `COUNT_ERROR`).
5. Click **Apply**. A `receipt` (positive) or `issue` (negative) transaction
   appears on **Transactions** and the warehouse balance updates.

> Negative adjustments are **rejected if they would drive the balance below
> zero or below reserved stock** (e.g. components reserved by production
> orders). Count physical stock and correct with a positive adjustment first.

---

## 4.3 How to move stock between warehouses (Transfer)

1. Go to **Stock & Warehouses → Transfer**.
2. Choose the **Item**, **From** warehouse, **To** warehouse, and **Quantity**.
3. Add a **Reference / note** (e.g. a move ticket number).
4. Save. Both balances change atomically and a `transfer` ledger row is written.

---

## 4.4 Viewing balances and the transaction ledger

- **Stock & Warehouses**: per-item, per-warehouse balances; filter by item or
  warehouse; buttons for adjustments and transfers.
- **Part detail** (click a SKU → **View**): stock breakdown by warehouse, BOM,
  where-used, open POs/SOs, and recent transactions.
- **Transactions**: the full ledger, filterable by item and warehouse, with
  type, signed quantity, reference, and note.

---

## 4.5 Write-offs

Negative stock movements with a reason code (damaged, obsolete, theft, …) are
summarized on the **Write-offs** page (from the `reason_code` on negative
transactions):

1. Filter by **From** / **To** dates and/or **reason** (`OTHER`, `DAMAGE`,
   `THEFT`, `EXPIRED`, `SHRINKAGE`, `SCRAP`, `RECALL`, `COUNT_ERROR`,
   `PRODUCTION_SCRAP`).
2. Review **Write-off events**, **Units written off**, **Estimated value**,
   the **By reason** summary, and the detail table.
3. Click **Download CSV** (`writeoffs.csv`) for accounting or review.

> **Current behavior / version notes (v0.5.6):**
> **Settings → Inventory → Require write-off reason on negative stock
> adjustments** is on by default, but the backend does not enforce it yet —
> always choose a reason in the UI if you want the item counted here. The
> **Write-off tracking** feature switch is stored but does not currently hide
> the page (see [2.9](02-settings.md#29-features-show--hide-pages)).

---

## 4.6 Bulk Inventory

**Bulk Inventory — Load / Correction** (toggle in **Settings → Features → Bulk
operations**) applies a count sheet or delta list in one all-or-nothing pass:

1. Click **Download template CSV** (`inventory-load-template.csv`) to pre-fill
   a count sheet of active parts and per-warehouse on-hand quantities, or paste
   rows directly into **Paste count sheet** / **Paste deltas** in the format
   `sku,warehouse_code,on_hand|delta` (`#` comment lines are ignored).
2. Choose **Set on-hand (count sheet)** (absolute target quantities) or
   **Add / remove (delta)** (signed changes; negative deltas default reason
   `COUNT_ERROR`).
3. Review the **Preview** table (`SKU`, `Warehouse`, `Current`, `New on-hand` /
   `Delta`, `Change`) and click **Apply N line(s)**.

All lines are validated before anything is written (unknown SKU or warehouse
code rejects the whole batch), and no line may go below zero or reserved stock.
Applied lines write `receipt` or `issue` ledger rows with reference
`BULK-YYYY-MM-DD`.

---

## 4.7 Purchase Suggestions and MRP

- **Purchase Suggestions** lists active non-service items with a reorder level
  > 0 whose **free on hand** (on hand minus reserved) plus outstanding quantity
  on open POs is below the reorder level. It shows the suggested order quantity,
  unit cost, and the vendor from the item's most recent PO; select lines and
  click **Create PO(s) for N item(s)** to create one PO per vendor (`note:
  "Auto-purchasing: reorder shortage"`, terms `Net 30`).
- **MRP - Requirements** explodes demand from open sales orders and draft
  production orders recursively through BOMs, nets against free on hand and
  open POs, and lists shortages with their **Drivers**. Filter **Shortages
  only** or click **Export CSV** (`mrp-requirements.csv`).
- **Dashboard** shows KPIs, low-stock and overstock lists (toggles in
  Settings → Inventory), and recent transactions.

---

## 4.8 Typical stock workflow example

> **Scenario:** You received 25 `PART-1` widgets from a PO into `MAIN`, then
> moved 5 to `WEST`, then found 2 damaged during a count.
>
> 1. Receiving the PO posts `receipt +25 MAIN` (see [5.5](05-purchasing.md#55-how-to-receive-a-po)).
> 2. **Stock & Warehouses → Transfer**: `PART-1`, `MAIN → WEST`, qty `5` → `transfer_out -5 MAIN`, `transfer_in +5 WEST`.
> 3. **Stock & Warehouses → Adjust / count**: `PART-1`, `MAIN`, qty `-2`, reason
>    `DAMAGE` → `issue -2 MAIN` + a Write-offs row.
> 4. **Transactions** now shows all four signed ledger rows; on hand =
>    `18 MAIN + 5 WEST = 23`.

---

Next: [Chapter 5 — Purchasing end-to-end](05-purchasing.md).
