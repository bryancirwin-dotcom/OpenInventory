# 9. Troubleshooting, FAQ, and security

> **Applies to:** v0.5.6 · **Skill level:** beginner

Most problems are one of four things: Docker isn't running, the port is busy,
SMTP credentials are wrong, or a stale browser tab is showing an old bundle.
Work down this page in order.

---

## 9.1 First checks (do these before anything else)

```bash
# 1. Is the container running?
docker ps --filter name=openinventory

# 2. Is the app healthy?
curl -fsS http://127.0.0.1:8410/api/health        # {"status":"ok"}

# 3. What version is running?
curl -fsS http://127.0.0.1:8410/openapi.json | python3 -c \
  "import json,sys; print(json.load(sys.stdin)['info']['version'])"

# 4. What does the container say?
docker logs --tail 100 openinventory-openinventory-1
```

**Where logs live**

| Install | Log location |
| --- | --- |
| Linux installer | `installer/install.log` (complete per-step output) |
| Windows installer | `installer\install.log` |
| Container runtime | `docker logs --tail 100 openinventory-openinventory-1` (or `docker compose logs --tail 100 openinventory`) |

---

## 9.2 Installation and Docker problems

| Symptom | Cause / fix |
| --- | --- |
| **Port already in use** | Let the installer auto-detect a free port in 8410–8420, or pass `--port=8420` / `-Port 8420`. An explicitly requested busy port aborts with exit code 3. |
| **`docker: command not found`** | Install Docker Desktop (Windows/macOS) or Docker Engine + Compose v2 plugin via your distro's packages. The installer offers `winget`/`apt-get`/`dnf`/`pacman` installation after you approve. |
| **Docker daemon not reachable / permission denied** | Start Docker Desktop, or `sudo systemctl start docker`. On Linux add your user to the `docker` group: `sudo usermod -aG docker $USER`, then log out and back in (or re-run the installer with `sudo`). |
| **Health check times out (exit 6)** | `docker compose logs --tail 100 openinventory`. Look for Python tracebacks; verify `DATABASE_URL=sqlite:////data/openinventory.db`, that the `/data` volume is mounted, and that port 8410 is not blocked by a firewall. |
| **Health OK but page is blank** | Hard-refresh (Ctrl/Cmd+Shift+R). Confirm the frontend was built into the image (build log shows `vite v6 … built`). |
| **Can't reach the app from another computer** | Default bind is `127.0.0.1` (local only). Re-run with `--bind=0.0.0.0` (confirm the LAN warning) and open the host's LAN IP. **Do not expose an unauthenticated instance to the internet** — see [9.6](#96-security-and-access). |
| **Installer can't write its log** | `install.sh` falls back to console-only when `installer/` is read-only. |

---

## 9.3 Email, Shopify, and website-import problems

| Symptom | Cause / fix |
| --- | --- |
| **SMTP test fails "authentication unsuccessful"** | Use an **app password** (Microsoft 365), not your interactive password. Confirm port `587` + STARTTLS and that `smtp_from` is allowed to send. |
| **"SMTP password is not set — save the SMTP settings first"** | Enter and **Save changes** in Settings → Email before clicking **Send test email**. Alternatively set `SMTP_PASSWORD` in `.env` and recreate the container (sending reads env as a fallback, but the test button checks saved settings). |
| **"Email to vendor" says not configured** | SMTP must be configured either in Settings → Email or `.env`. PDF download always works without SMTP. |
| **Shopify says "not configured"** | Fill in shop domain, client ID, and client secret under **Settings → Shopify**, then click **Test Shopify connection**. |
| **Shopify test fails** | Create a Shopify **custom app** with `read_products`, `read_inventory`, `read_locations`; check the shop domain (`your-store.myshopify.com`) and client credentials. |
| **Shopify import shows 0 items** | Variants must have a SKU set in Shopify. Use **Preview import** to see the exact counts before importing. |
| **Imported stock isn't in the right warehouse** | Map each Shopify location to an OpenInventory warehouse on the **Shopify** page, then re-run the import. Unmapped locations are skipped for stock writes. |
| **Vendor website contact import returns nothing or fails** | Only public `http(s)` URLs are allowed; private/local/loopback addresses are blocked. The fetch is limited to 1.5 MB, 12 s, and 3 pages (homepage plus up to two Contact/About links). Pages without structured contact info yield no new fields. Existing field values are never overwritten. |

---

## 9.4 Data, stock, and document problems

| Symptom | Cause / fix |
| --- | --- |
| **"Insufficient stock for <SKU>"** | By design, `apply_stock()` refuses to let a balance go below zero or below **reserved** stock (e.g. components reserved by production orders). Count the physical stock and post a positive or negative **Adjust / count** (choose a write-off reason for negative quantities). |
| **Can't edit a PO directly** | A **change order draft** exists on that PO. Approve, reject, or discard the draft first (see [5.6](05-purchasing.md#56-po-change-orders)). |
| **Change order approval is blocked as "stale"** | The PO was edited elsewhere after the draft was created. Discard the draft and create a fresh one against the current PO. |
| **Can't reduce a PO line below received qty / remove a received line** | By design, change orders and edits cannot take a line below what has already been received. |
| **PO PDF shows the wrong ship-to or company address** | Check Settings → Company for the bill-to/company address; on the PO, a custom **Ship-to address** overrides it. Clear the ship-to field to fall back to the company address. |
| **Custom logo doesn't affect the PO PDF** | PDF letterheads draw the custom logo only for PNG or JPEG uploads; SVGs are used in the UI but fall back to the built-in letterhead on PDFs. |
| **Restore fails "not a valid SQLite database"** | The file failed `PRAGMA integrity_check` or lacks required tables. Pick another backup; see [8.4](08-backup-upgrade.md#84-how-to-restore). |
| **Accidentally loaded demo data** | Run `python -m app.seed_demo --purge` (inside the container via `docker compose exec -T openinventory …`). It deletes only `DEMO-` rows. |

---

## 9.5 Frequently asked questions

**Does OpenInventory have login / users / permissions?**
Not in v0.5.6. The installer collects an admin email and password for a future
accounts feature; today there is no login screen. Treat network access as full
admin access.

**Where is my data stored?**
In one SQLite file: `/data/openinventory.db` in Docker (bind-mounted to `./data`
by the installer, or inside the `openinventory-data` volume for plain Compose).
Backups and uploaded branding live beside it in `/data/backups` and
`/data/branding`. See [8.1](08-backup-upgrade.md#81-where-your-data-lives).

**Can I run OpenInventory without Docker?**
Yes — install `backend/requirements.txt` into a Python venv, build the frontend
with `npm ci && npm run build`, and run `uvicorn app.main:app --port 8410`.
See [1.5 — Other ways to run OpenInventory](01-install.md#15-other-ways-to-run-openinventory).

**Does OpenInventory talk to QuickBooks or Shopify automatically?**
No. QuickBooks is CSV export only (Phase 0). Shopify is a one-way, read-only
import from your store into OpenInventory; the app only issues HTTP GETs to
Shopify and can never change products, prices, or inventory there.

**How are prices/costs calculated when receiving a PO?**
Receiving writes a `receipt` row to the stock ledger referencing the PO and sets
the item's `unit_cost` to the PO line cost (when cost > 0). This is a
**latest-cost** update, not a weighted-average calculation.

**Can I use a barcode scanner?**
Yes. Scanners act like keyboards; the **Items** search box matches SKU, name,
description, and barcode, so scanning a code finds the item immediately. New
items get an internal EAN-13 barcode (prefix `200`) automatically.

**How do I move or correct existing stock?**
Use **Stock & Warehouses → Adjust / count** for counts/corrections and
**Stock & Warehouses → Transfer** to move between warehouses. Every move writes
a ledger row on the **Transactions** page.

**What happens when I upgrade?**
Schema migrations are additive and automatic; your database is preserved.
Back up first, get the new source, rebuild the image, restart, and verify
`/api/health` and the version. See [Chapter 8](08-backup-upgrade.md).

---

## 9.6 Security and access

- **Authentication:** none built in. Bind to `127.0.0.1` (default) or a trusted
  network; for LAN or remote access place a reverse proxy that adds
  authentication (e.g. Authelia, oauth2-proxy, Basic Auth in nginx/Caddy) and
  TLS in front. Never expose port 8410 directly to the internet.
- **LAN binding confirmation:** the installer requires explicit confirmation
  before binding to `0.0.0.0`.
- **`.env`:** gitignored and written mode `600` on Linux; holds optional SMTP
  and Shopify credentials.
- **Settings secrets:** `smtp_password`, `shopify_client_secret`, and
  `shopify_access_token` are `b64:`-encoded in `app_settings` and never sent
  to the browser (the API reports only whether each is set). **Base64 is
  encoding, not encryption** — the SQLite file is the trust boundary. Restrict
  access to `/data` and include it in your backup encryption.
- **Shopify client:** read-only (HTTP GET over TLS); cannot modify your store.
- **Pinned builds:** Python dependencies are `==`-pinned in
  `backend/requirements.txt`, Docker base images are fully pinned, and the
  frontend uses `npm ci` with `package-lock.json`.

For any issue not listed here, collect the container log tail, the installer
log, the URL/version from `/openapi.json`, and the exact steps that triggered
the problem before asking for help or filing an issue.
