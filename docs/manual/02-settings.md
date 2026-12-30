# 2. Settings and configuration

> **Applies to:** v0.5.6 · **Skill level:** beginner

Settings live in the app's own SQLite database (`app_settings` table), **not**
in `.env` (except optional initial SMTP/Shopify values passed by Docker). Every
change takes effect immediately — no restart required.

---

## 2.1 How to change a setting

1. Open **Settings** in the left sidebar.
2. Choose a tab: **Company**, **Email**, **Shopify**, **Inventory**, **Images**,
   **QuickBooks**, **Branding**, **Features**, or **Maintenance**.
3. Edit the fields and click **Save changes**.
   - Leave a **password** field blank to keep the existing secret.
   - Click **Discard changes** to reload the saved values and abandon edits.
4. For Email and Shopify, click the relevant **Test** button *after* saving to
   confirm the connection works.

---

## 2.2 Company (do this first)

These details appear on every PO PDF letterhead, in the **SHIP TO / BILL TO**
block, and in outgoing emails.

| Field | Default | Notes |
| --- | --- | --- |
| **Company name** | `OpenInventory` | Printed on every PO PDF and in email bodies |
| **Contact person** | *(blank)* | Contact name on outgoing POs; leave blank to omit |
| **Address** | `123 Main Street\nSpringfield, IL 62701` | Multi-line text area; used as the default **SHIP TO / BILL TO** address and the **BILL TO** block when a PO has a custom ship-to |
| **Phone** | *(blank)* | Optional; shown on PDFs/POs |
| **Contact email** | *(blank)* | Used for vendor correspondence and shown on POs |

> Replace all sample values with your real company details before emailing any
> purchase order.

---

## 2.3 Email (SMTP)

Needed only for **Email to vendor** on a purchase order or quote request;
PDF download works without it.

| Field | Default | Notes |
| --- | --- | --- |
| **SMTP host** | `smtp.office365.com` | e.g. `smtp.office365.com`, `smtp.gmail.com`, `mail.yourdomain.com` |
| **SMTP port** | `587` | `587` for STARTTLS (recommended); `465` for SSL |
| **SMTP user** | *(blank)* | Usually your full email address |
| **SMTP password** | *(blank)* | Password or **app password**; blank keeps the saved password |
| **From address** | *(blank)* | Envelope From; defaults to SMTP user |
| **From name** | `OpenInventory` | Display name in the From header |
| **Use STARTTLS** | on | Recommended for Office 365 and Gmail; turn off only for a plaintext relay on a trusted LAN |

### How to test email

1. Fill in host, port, user, password, and From address; **Save changes**.
2. Click **Send test email**. This **really sends** a message with subject
   `OpenInventory SMTP test` from your From address **to your From address**.
3. If it arrives, SMTP works and you can email POs to vendors.

Common errors: `SMTP password is not set — save the SMTP settings first`
(password was blank or unsaved); `SMTP failed: … authentication unsuccessful`
(use an app password for Microsoft 365/Gmail, check port 587 + STARTTLS).

> You can also set `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`,
> `SMTP_FROM`, and `SMTP_FROM_NAME` in `.env` before starting Docker; see
> [1.5](01-install.md#15-other-ways-to-run-openinventory). When sending mail,
> the backend reads the database setting first and falls back to the environment
> variable if the database value is empty. **Send test email** checks the
> database values only — so set SMTP in Settings (or save a value there) before
> relying on the test button.

---

## 2.4 Shopify

Connection details for the read-only Shopify import. See
[7.4](07-reports-exports.md#74-shopify-integration-read-only) for the full
setup and import procedure.

| Field | Default | Notes |
| --- | --- | --- |
| **Shop** | *(blank)* | Your `your-store.myshopify.com` domain (not your public domain) |
| **Admin API version** | `2025-10` | Leave blank for the default |
| **Client ID** | *(blank)* | From your Shopify custom app |
| **Client secret** | *(blank)* | Blank keeps the saved secret |

Click **Test Shopify connection** after saving: it mints a short-lived access
token via client-credentials grant and lists your locations
(`Connection OK — Shopify returned N location(s)`).

> The Shopify client also accepts `SHOPIFY_SHOP`, `SHOPIFY_CLIENT_ID`,
> `SHOPIFY_CLIENT_SECRET`, `SHOPIFY_ACCESS_TOKEN`, and `SHOPIFY_API_VERSION`
> from the environment when database values are empty, but **Test Shopify
> connection** checks the database-stored shop/client ID/client secret only.

---

## 2.5 Inventory

| Field | Default | Notes |
| --- | --- | --- |
| **Low stock alerts** | on | Highlight items at/below reorder level and list them on the Dashboard |
| **Overstock alerts** | on | Flag items above max qty |
| **Default reorder level for new items** | `0` | Pre-filled on the new-item form |
| **Default warehouse code** | `MAIN` | Pre-selected in stock adjustment/transfer dialogs |
| **Require write-off reason on negative stock adjustments** | on | UI shows a **Write-off reason** dropdown for negative adjustments (`OTHER`, `DAMAGE`, `THEFT`, `EXPIRED`, `SHRINKAGE`, `SCRAP`, `RECALL`, `COUNT_ERROR`, `PRODUCTION_SCRAP`) |

> **Current behavior / version notes (v0.5.6):** the UI offers the reason
> dropdown on negative adjustments, but the backend does **not** enforce this
> switch yet — an API call can still post a negative adjustment without a
> reason code. You can still always tag reasons in the UI for accurate
> Write-offs reports.

---

## 2.6 Images

Controls item photo storage (see [3.3](03-items-vendors.md#33-item-photos-and-barcodes)).

| Field | Default | Notes |
| --- | --- | --- |
| **Max image size (px)** | `1600` | Longest-side cap when saving uploaded/fetched photos; smaller images are kept as-is and never upscaled |
| **JPEG quality** | `85` (50–95) | Lower = smaller file |

---

## 2.7 QuickBooks

Account names written into the Items CSV export (see
[7.3](07-reports-exports.md#73-quickbooks-and-csv-exports)). There is **no live
QuickBooks connection** in v0.5.6.

| Field | Default | Notes |
| --- | --- | --- |
| **COGS account** | `Cost of Goods Sold` | COGS column in Items CSV |
| **Income / sales account** | `Sales` | Income column |
| **Inventory asset account** | `Inventory Asset` | Asset column |
| **Include services in Items CSV** | on | When off, service-type items (e.g. labor) are excluded |

---

## 2.8 Branding (custom logo)

Replace the built-in **OpenInventory** wordmark in the sidebar and browser tab
icon:

1. Open **Settings → Branding**.
2. Choose **Upload logo** (PNG, SVG, or JPEG, max 2 MB) or **Fetch from URL**
   (http/https, max 2 MB).
3. Content is validated, not just the file extension. SVGs containing scripts,
   `foreignObject`, event handlers, or external `href`s are rejected.
4. **Preview** shows the active logo (or the built-in wordmark).
5. **Reset to default** deletes the stored file and restores the built-in branding.

The logo is stored in your data directory (`/data/branding/logo.<ext>` in
Docker) — never baked into the image. PO PDF letterheads render the custom logo
only for **PNG or JPEG**; SVG logos fall back to the built-in letterhead on PDFs.

---

## 2.9 Features (show / hide pages)

| Switch | Intended effect |
| --- | --- |
| **Shopify sync** | Shopify / Shopify Imports disabled state |
| **QuickBooks export** | QuickBooks page visibility |
| **Bulk operations** | Bulk Inventory page visibility |
| **Write-off tracking** | Write-offs page visibility |

> **Current behavior / version notes (v0.5.6):** these four switches are saved
> in the database, but the v0.5.6 frontend navigation does **not** yet read
> them — all sidebar pages remain visible regardless of their values. Treat them
> as configuration for upcoming gating, not an access control mechanism.

---

## 2.10 Maintenance

| Field | Default | Notes |
| --- | --- | --- |
| **Backups to keep** | `10` | Prunes `/data/backups` to the newest N `.db` files; `0` keeps all |
| **Auto-backup on container start** | on | Creates one timestamped backup per day at startup if none exists for today |

This tab also contains the **Exports** section (one-click CSV downloads for
Items, Vendors, Customers, Open POs, Open SOs) and the **Backups** panel
(**Download database**, **Backup now**, and per-backup **Restore** / **Delete**).
Full procedures are in [Chapter 8](08-backup-upgrade.md).

---

## 2.11 How settings secrets are stored

`smtp_password`, `shopify_client_secret`, and `shopify_access_token` are stored
in `app_settings` with a `b64:` prefix and are **never returned to the browser**
— the API only reports `secrets_set: true/false`, and blank password fields
mean "keep the existing value".

> **Honest framing:** base64 is **encoding, not encryption**. The SQLite file
> itself is the trust boundary. Anyone with read access to `openinventory.db`
> can decode these values. Protect your data directory and encrypt off-host
> backup copies.

---

## 2.12 Test buttons summary

| Button | Where | What it does |
| --- | --- | --- |
| **Send test email** | Settings → Email | Sends a real test email to your From address; reports `SMTP failed: <reason>` on error |
| **Test Shopify connection** | Settings → Shopify | Exchanges client credentials for a token and lists locations (read-only) |
| **Discard changes** | Every settings tab | Reloads saved values |
| **Save changes** | Every settings tab | Persists edits immediately (no restart) |
