# 6. Sales and manufacturing

> **Applies to:** v0.5.6 · **Skill level:** beginner to intermediate

**Sales** manages customers and sales orders; shipping an order issues stock
through the ledger. **Manufacturing** manages bills of materials (BOMs) and
production orders that turn components into finished assemblies.

---

## 6.1 Sales — tabs and lifecycle

**Sales** has two tabs: **Sales orders** and **Customers (N)**.

Sales-order filters: **Open**, **Shipped**, **All**, **Cancelled**.

Status lifecycle: `draft` / `confirmed` → `shipped` or `cancelled`. Shipping
issues stock (`issue` ledger rows) and decrements balances; it cannot drive
stock negative.

---

## 6.2 How to add a customer

1. **Sales → Customers** → **+ New customer**.
2. Fill **Name \***, **Contact**, **Email**, **Phone**, and **Address**.
3. Click **Create customer**. Customers appear in the dropdown on the new
   sales-order form.

---

## 6.3 How to create a sales order

1. **Sales → Sales orders → + New sales order** (needs at least one customer
   and one item).
2. Choose **Customer \***.
3. Under **Lines**, for each line pick an item, enter **Qty** and **Unit price**,
   or click **+ Add line** / **✕** to add or remove lines.
4. Add an optional **Note** (delivery instructions, references).
5. Click **Create SO**.

### Edit, view, or cancel a sales order

- Click the **SO #** link to open the order. Use **Edit SO** to change fields or
  lines (lines with shipped quantity cannot be removed), then **Save SO** or
  **Discard changes**; **Close** returns to the list.
- On an open (`confirmed`) order, click **Cancel** to cancel it.

---

## 6.4 How to ship a sales order

1. On the **Sales orders** tab, click **Ship** on a `confirmed` order.
2. In the **Ship <SO #>** dialog, choose the source warehouse, then pick each
   line using the **−** / **+** quantity steppers, or scan a barcode / type a
   SKU into **Scan barcode / type SKU + Enter…** to pick a line quickly.
   The dialog shows **Picked x of y line(s)**.
3. Click **Complete shipment** (enabled once every line is picked) for a full
   shipment, or **Ship anyway** to submit a partial shipment with only the
   lines/quantities you picked.
4. Shipping writes `issue` ledger rows with the SO number as reference and
   updates balances. If stock is insufficient (or below reserved stock), the
   server rejects the shipment with `Insufficient stock for <SKU>`. When all
   lines are fully shipped, status becomes `shipped`; a partial shipment leaves
   it `confirmed`.

> **Cancel** is rejected if any line has already shipped.

---

## 6.5 Manufacturing — tabs

**Manufacturing** has two tabs: **Bill of materials** and **Production orders**.

- An **assembly** item (`item_type = assembly`) has a BOM. Editing a stock item
  as an assembly in the BOM editor **converts it** to an assembly.
- The **Bill of materials** tab lists assembly SKUs, names, and component
  counts, with **Edit BOM** buttons and a **Select assembly item…** dropdown
  for creating or editing a BOM.
- The **Production orders** tab lists `Prod #`, item, warehouse, qty, status,
  and created date with **Allocate**, **Deallocate**, **Complete**, and
  **Cancel** actions.

---

## 6.6 How to create or edit a BOM

1. **Manufacturing → Bill of materials**.
2. Pick an assembly from **Select assembly item…**, or click **Edit BOM** on an
   existing row.
3. In the **BOM: <SKU> — <name>** dialog, for each component line set:
   - **Component** (dropdown)
   - **Qty** (units per assembly)
   - **Labor hrs** and **Labor $** (used in the Production Cost report)
   - **✕** to remove a line, **+ Add component** to add one
4. Review the BOM summary (**Parts $**, **Labor hr**, **Labor $**, **Total**)
   and click **Save BOM**.

BOM rules: the parent must be an `assembly` item; no duplicate components, no
self-reference, and every component quantity must be positive. Saving a BOM
replaces the assembly's component list.

---

## 6.7 How to build an assembly (production order)

1. First ensure the assembly has a BOM and the components are in stock;
   otherwise **+ New production order** is disabled with the hint
   *"Create an 'assembly'-type item with a BOM first."*
2. **Manufacturing → Production orders → + New production order**.
3. In **New production order**, choose:
   - **Assembly to build** (trackable assemblies are marked `(trackable)`)
   - **Warehouse**
   - **Qty to build**
4. Click **Create** — the order starts as `draft`.
5. Optional: click **Allocate** to reserve components (`allocated` status) — it
   checks **free** stock (on hand minus reserved) across all BOM lines
   all-or-nothing — or **Deallocate** to release them back to `draft`.
6. Click **Complete**:
   - The server **pre-checks component availability across the entire BOM**
     before consuming anything, so a build never half-consumes materials.
   - On completion it consumes components and produces the assembly in one
     all-or-nothing step, writing `production` ledger rows.
   - If the assembly is marked **trackable**, a **Serial numbers — <Prod #>**
     dialog asks for one **Serial number** per unit (**Unit 1**, **Unit 2**, …),
     then **Complete order**. Exactly one unique serial per unit is required
     (serials are checked globally for uniqueness); they appear on the part
     detail page.
7. **Cancel** is available on `draft` and `allocated` orders only.

Production component + labor costs roll forward into **Reports → Production
Cost**.

---

## 6.8 Current scope / what's not here yet

- No invoices, packing slips, or sales PDFs (on the roadmap).
- No routings or multi-level/phantom BOMs.
- No lot/expiry tracking; serial numbers are collected on trackable production
  completions.

Next: [Chapter 7 — Reports, exports, and Shopify](07-reports-exports.md).
