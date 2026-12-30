# 3. Items and vendors

> **Applies to:** v0.5.6 · **Skill level:** beginner

The **Items** page is your part catalog; **Purchasing → Vendors** holds your
suppliers. Items link to vendors (primary and secondary), and vendors hold the
contact details printed on RFQs, POs, and PO PDFs.

---

## 3.1 How to create an item

1. Open **Items** in the sidebar and click **+ New item**.
2. In **Create item**, choose how to start:
   - **New part number** — pick a prefix (e.g. `20`, `21`, `30`, …) or type a
     custom prefix, see the **Suggested part number**, then **Continue →**.
   - **Supersession (existing part is being replaced)** — search for the part
     to replace, see **New part number (auto)** and **Will supersede: …**, then
     **Continue →**. The new item records `superseded_by` and links back to the
     old part. *(The chooser dialog heading reads "Superseason - replace an
     existing part" in v0.5.6.)*
   - **Blank form (enter everything manually)** — open an empty editor.
3. Fill in the fields:

| Field | Notes |
| --- | --- |
| **SKU / part number** | Unique identifier. Barcode scanners search this field. |
| **Name** | Display name |
| **Category** | Free text (Fishing, Hardware, etc.); filter from the Items search box |
| **Unit of measure** | `ea`, `hr`, `ft`, `box`, … |
| **Cost / Price** | Can also be edited inline from the Items list number cells |
| **Reorder level / Max qty** | Drive low-stock / overstock alerts, Purchase Suggestions, and MRP |
| **Type** | `Stock / raw part`, `Assembly (has BOM)`, or `Service (no stock)` |
| **Trackable (serial per unit)** | `No` or `Yes - assign serials at completion` — prompts for one serial per unit on production completion |
| **Barcode** | Auto-generated internal EAN-13 (prefix `200`) if left blank; click **Generate** to preview or replace |
| **Primary vendor / supplier** and **Secondary / backup vendor** | Pick from the dropdown; **`+ Add new vendor.`** creates a supplier without leaving the form |
| **Superseded by (optional)** | Link to a replacement item |
| **Description / Photo** | Optional; see [3.3](#33-item-photos-and-barcodes) |

4. Click **Save item**. The item appears in the catalog with its barcode.

> New items get a default reorder level from **Settings → Inventory → Default
> reorder level for new items**; existing items without a barcode are
> backfilled automatically at startup.

---

## 3.2 Finding, viewing, editing, and deactivating items

- **Search** matches SKU, name, description, and barcode. A barcode scanner
  acts like a keyboard, so scanning into the search box finds the item
  instantly.
- **View** opens the item detail page: per-warehouse stock, BOM, where-used,
  open POs/SOs, recent transactions, and serial numbers. Click **Edit** there
  to open the editor.
- **Inline editing:** cost and price can be changed directly in the list's
  number cells.
- **Off** in the Items list **soft-deletes (deactivates)** an item: its
  transaction history is preserved and it disappears from active lists (tick
  **Show inactive** to see it again). Hard deletion via the API is blocked if
  the item has stock transactions or PO/SO lines.
- Items imported from Shopify carry a small **`shopify`** badge next to the SKU.
- The Items list shows the **primary vendor** in a sortable column. Free-text
  vendor names from older imports are converted to vendor records
  automatically on startup.

---

## 3.3 Item photos and barcodes

### Photos

On the item form (or detail → Edit):

- **Upload** a JPEG/PNG/WebP (any readable image), **or** paste an **image URL**
  and let OpenInventory fetch it.
- Both uploads and fetched URLs are converted to JPEG, capped at the longest
  side by **Settings → Images → Max image size (px)** (default `1600`), and
  encoded at **JPEG quality** (default `85`); smaller images are never
  upscaled. EXIF orientation is normalized.
- URL fetches require `http://` or `https://`, an image content type, and a
  size between 64 bytes and 15 MB.
- **Remove** deletes the stored photo; new items must be saved first before a
  photo can be added.

### Barcodes

- Leaving **Barcode** blank assigns an internal **EAN-13** starting with `200`.
- Click **Generate** in the item editor to preview a code or replace the
  existing one.
- On startup, any item missing a barcode is backfilled idempotently.

---

## 3.4 How to add a vendor

1. Go to **Purchasing → Vendors** and click **＋ New vendor**.
2. Enter the vendor's **Name** (trimmed; must be unique, case-insensitive),
   plus any of **Contact**, **Email**, **Phone**, **Address**, and **Website**.
3. Click **Save**. The vendor is immediately available for RFQs, POs, and item
   primary/secondary vendor assignments.

### How to edit a vendor

Click **Edit** on the vendor row, change any field (including **Website**), and
**Save**. Names are trimmed and checked for uniqueness. Because POs, quote
requests, and PDFs reference the vendor record, edits take effect immediately
on those documents.

### How to import contact info from a vendor's website

1. In **＋ New vendor** or **Edit vendor**, enter a public `http(s)`
   **Website** URL (for example `https://example.com`).
2. Click **Import contact info**. OpenInventory fetches the homepage plus up to
   two linked **Contact**/**About** pages on the same host, parsing structured
   data (JSON-LD), `mailto:`/`tel:` links, and address text.
3. **Empty** contact, email, phone, and address fields are filled for your
   review; **existing values are never overwritten**.
4. Review the filled fields and click **Save**.

For an existing vendor with a saved website, click **Import** on the Vendors
row to fill missing fields directly.

> **Safety limits:** only public `http(s)` URLs are allowed — local/private/loopback
> addresses are blocked (SSRF protection). Redirects are validated, and the
> fetch is capped at 1.5 MB, 12 seconds, and 3 pages.

### Vendor catalog

Click **Catalog** on a vendor row to open **Vendor catalog - <name>**. Add or
edit a vendor part with **Item \***, **Vendor part #**, **Unit cost ($)**,
**Pack quantity**, **Lead time (days)**, optional **Price breaks** (**Min qty** /
**Unit cost at that break**, **+ Add price break**), and the **Preferred vendor
for this item** checkbox. A vendor's catalog cost auto-fills the PO line cost
when you pick that item for a PO to that vendor, and is updated automatically
when an RFQ is converted to a PO.

---

## 3.5 Typical next steps

- Set opening or received stock: [Chapter 4](04-stock.md)
- Create an RFQ or purchase order for the vendor: [Chapter 5](05-purchasing.md)
- Set the company letterhead used on PO PDFs: [2.2](02-settings.md#22-company-do-this-first)
