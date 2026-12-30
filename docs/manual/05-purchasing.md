# 5. Purchasing end-to-end

> **Applies to:** v0.5.6 · **Skill level:** beginner to intermediate

**Purchasing** has three tabs: **Purchase orders**, **Quote requests (N)**, and
**Vendors (N)**. The typical path is **vendor → RFQ (optional) → PO → PDF/email
→ receive into stock**. Vendors are set up in [3.4](03-items-vendors.md#34-how-to-add-a-vendor).

---

## 5.1 How to create a quote request (RFQ)

Use an RFQ when you want prices, lead times, and vendor part numbers before
committing to a PO.

1. **Purchasing → Quote requests → + New quote request** (needs at least one
   vendor and one item).
2. Fill in **Vendor \***, **Response by** (due date), and an optional **Note**.
3. For each line, choose **Item**, set **Qty**, **Target price**,
   **Lead (days)**, and **Vendor part #**; use **+ Add line** / **✕** as needed.
   Every line needs a quantity greater than zero.
4. Click **Create quote request** (`RFQ-0001`, status `draft`).

### Email, record quotes, and convert to a PO

1. Click the **RFQ #** link to open the detail dialog.
2. Click **Email to vendor** (confirm: `Email quote request RFQ-0001 to <vendor>?`).
   This requires SMTP setup ([2.3](02-settings.md#23-email-smtp)) and a vendor
   email address; it sets status `sent` and records `sent_at`.
3. When the vendor replies, click **Save** in the RFQ detail after entering
   **Quoted** prices (and optionally quoted lead times / vendor part numbers).
   Entering any quoted price automatically sets status `received` and records
   `responded_at`.
4. Click **Convert to PO** (confirm: `Create a purchase order for N quoted
   line(s)?`). Only lines with a quoted price **> 0** are copied at that price
   and quantity. The new PO has terms `Net 30`; the RFQ status becomes `closed`,
   and matching vendor-catalog parts get the quoted price, lead time, and vendor
   part number. The UI switches to the **Purchase orders** tab.
5. **Close RFQ** manually closes an RFQ without creating a PO (confirm
   `Close RFQ-0001?`). Closed RFQs cannot be edited or emailed.

Filter chips on the RFQ tab: **Open**, **Received**, **Closed**, **All**.

---

## 5.2 How to create a purchase order (PO)

1. **Purchasing → Purchase orders → + New purchase order** (needs at least one
   vendor and one item).
2. Fill in the header fields:

| Field | Notes |
| --- | --- |
| **Vendor \*** | Must exist in Purchasing → Vendors |
| **Job #** | Optional free-text job or work-order number; shown on list, detail, edit history, and PDF |
| **Required by / Promised** | Optional dates |
| **Terms** | `Net 30`, `Net 45`, `Net 60`, `Net 90`, `Due on receipt`; custom values are preserved |
| **Ship-to address** | Optional multi-line delivery address (see [5.3](#53-ship-to-address-and-the-po-pdf)); blank uses the company address from Settings |
| **Note** | Delivery instructions or internal references |

3. Add one or more lines with **Item**, **Qty** (must be positive), and
   **Unit cost**. When the item exists in that vendor's catalog, the unit cost
   is auto-filled from the catalog. Use **+ Add line** / **✕** to adjust lines.
4. Click **Create PO**. The PO is numbered `PO-####` and starts in status
   `ordered` (the list's **Open** filter includes `draft` and `ordered`).

> Need to buy several items below reorder level at once? See
> **Purchase Suggestions** in [4.7](04-stock.md#47-purchase-suggestions-and-mrp):
> it groups shortages by vendor and creates one PO per vendor.

---

## 5.3 Ship-to address and the PO PDF

The per-PO **Ship-to address** (v0.5.4+) overrides `company_address` from
Settings → Company for that one order:

| PO ship-to | PO PDF address blocks |
| --- | --- |
| Blank | One combined **SHIP TO / BILL TO** block with your company address |
| Set | Separate **SHIP TO** (the PO's address) and **BILL TO** (the company address) blocks |

The PO PDF also prints the logo (PNG/JPEG custom logo if uploaded, otherwise
the built-in wordmark), company letterhead, vendor contact details, Job #,
terms, required/promised dates, lines, total, note, and any **approved** change
orders. **SVG** custom logos fall back to the built-in letterhead on PDFs.

To view or download it: open the PO → **View PDF** (inline), **Download PDF**
(`PO-####.pdf`), or `GET /api/purchase-orders/{id}/pdf?download=1`.

### Email the PO to the vendor

Open the PO → **Email to vendor** → confirm `Email purchase order PO-0001 to
<vendor>?`. Requirements: vendor email on file and working SMTP
([2.3](02-settings.md#23-email-smtp)). The PDF is attached. Errors you may see:
`Vendor <name> has no email address on file`, `SMTP password is not set`, or
`SMTP send failed: …`.

---

## 5.4 How to edit a PO and read its edit history

1. Click the **PO #** link, then **Edit PO**.
   - **Edit PO** is disabled while a draft change order exists (approve, reject,
     or discard it first) or the PO is cancelled.
2. Edit vendor, Job #, dates, terms, note, lines, and ship-to address.
   - **Use company address** clears the ship-to back to blank.
   - Lines with received quantity **cannot be removed** or reduced below
     `qty_received`; their item dropdown is disabled.
3. Click **Save PO** (or **Discard changes**).
4. Every actual change is recorded as a timestamped **Edit history** summary on
   the PO detail (e.g. `ship-to address updated`, `job JOB-12 → JOB-14`,
   `PART-1 qty 10→12`).

---

## 5.5 How to receive a PO

Partial receipts are supported — you can receive different quantities across
several deliveries.

1. On the **Purchase orders** tab, click **Receive** on an `ordered` PO, or open
   the PO and use **Receive**.
2. In **Receive PO-#### — partial receipts supported**:
   - **Fill all outstanding** fills every line's remaining quantity.
   - **Clear all** resets all receiving quantities to 0.
   - Enter the **Receiving now** quantity per line (capped at outstanding; lines
     already fully received are disabled).
   - Choose **Receive into warehouse** (your real warehouse, not just a name).
3. Click **Receive entered quantities**.

Effects of receiving:

- Each received line writes a `receipt` ledger row with the PO number as
  reference ([Chapter 4](04-stock.md)) and increases that warehouse balance.
- The item's **unit cost** is updated to the line's PO cost when cost > 0
  (latest-cost update, not a weighted average).
- When all lines are fully received, PO status becomes `received`; partial
  receipts leave it `ordered`.
- Receiving into the wrong warehouse is corrected with a transfer
  ([4.3](04-stock.md#43-how-to-move-stock-between-warehouses-transfer)).

**Cancel** on an open PO sets status `cancelled`, but is rejected if any line
has received quantity.

---

## 5.6 PO change orders

A change order is a formal, numbered amendment to an `ordered` PO: it records
the reason, per-line before/after quantities and costs, total delta, and an
approval workflow.

1. Open the PO and scroll to **Change orders → New change order** (disabled if a
   draft CO already exists or the PO is cancelled).
2. Fill **Reason \*** and optional **Note**, then edit the lines:
   - **Part**, **PO qty**, **New qty**, **PO cost**, **New cost**, **Line Δ**,
     **+ Add line**, **✕**.
   - Set **New qty** to `0` to remove a line; negative qty/cost are rejected,
   - and new qty cannot go below any quantity already received.
3. Click **Create change order**. It starts as a **draft** with number
   `CO-0001` (per-PO sequence); **the PO is not changed yet**.
4. On the PO detail, choose:
   - **Approve & apply** (confirm `Approve and apply…`): updates the PO lines,
     writes an edit-history entry, and stamps the CO `approved` with a decision
     time. Approved COs appear on the PO PDF.
   - **Reject** (confirm `Reject…`): stamps the CO `rejected`, PO unchanged.
   - **Discard**: deletes the draft CO, PO unchanged.

> **Stale-draft guard:** if the PO's lines are edited after a draft CO was
> created, **Approve & apply** returns HTTP 409
> (`The purchase order changed since this change order was created — discard it
> and create a new one`). Discard the draft and recreate it against the current
> PO. Only one draft CO can exist per PO at a time.

---

## 5.7 Worked example: RFQ → PO with a custom ship-to → receiving

> **Scenario:** Buy 20 `WIDGET-1` from Acme Supply for a job shipping directly
> to a customer site.
>
> 1. **Purchasing → Vendors**: add `Acme Supply` with email and phone
>    ([3.4](03-items-vendors.md#34-how-to-add-a-vendor)).
> 2. **Quote requests → + New quote request**: vendor `Acme Supply`, `WIDGET-1`
>    qty 20, target price `4.50`, response by next Friday → **Create quote
>    request** → **Email to vendor**.
> 3. Enter `4.25` in **Quoted** and save → status `received` → **Convert to PO**
>    → `PO-0001` at `$4.25` each.
> 4. Open `PO-0001` → **Edit PO** → set **Job #** `JOB-102`, paste the
>    customer's address into **Ship-to address**, click **Save PO**. The edit
>    history records both changes; **View PDF** shows **SHIP TO** (customer)
>    and **BILL TO** (your company address).
> 5. **Email to vendor**, then **Receive**: fill 12 units into `MAIN` → PO stays
>    `ordered`, ledger gets `receipt +12 MAIN`. When the remaining 8 arrive,
>    **Receive** → `receipt +8 MAIN`, PO becomes `received`.
> 6. If Acme adds a 10-unit rush at `$4.10`, create `CO-0001` with reason
>    `Customer rush order`, set `WIDGET-1` **New qty** `30` and **New cost**
>    `4.10`, **Create change order**, then **Approve & apply**. Download the PDF
>    again to include the approved CO.

---

Next: [Chapter 6 — Sales and manufacturing](06-sales-manufacturing.md).
