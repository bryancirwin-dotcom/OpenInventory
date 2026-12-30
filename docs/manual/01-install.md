# 1. Installation and first run

> **Applies to:** v0.5.6 · **Time required:** 10–20 minutes (mostly the Docker build) · **Skill level:** beginner

OpenInventory is built **from source** into a single Docker image: a React frontend, a
FastAPI backend, and a SQLite database stored on a host volume. There is no
prebuilt image to pull and no external database to configure.

> **Current behavior / version notes**
> - v0.5.6 has **no user accounts or login screen**. Anyone who can reach the
>   port can read and change data. Keep the default `127.0.0.1` binding on a
>   shared machine, or put an authenticating reverse proxy in front of a LAN
>   deployment.
> - The installer's *Admin email* and *Admin password* fields are stored for
>   the future accounts feature; **they do not log you in today**.
> - Demo data is optional and always `DEMO-` prefixed so it can be removed
>   without touching real records.

---

## 1.1 Before you start

| Requirement | Linux | Windows |
| --- | --- | --- |
| Container runtime | Docker Engine + Docker Compose v2 plugin (`docker compose version`) | Docker Desktop, running |
| Disk space | ~1.5 GB free (installer checks) | ~1.5 GB free |
| Source tree | A clone of the OpenInventory repo or a released source archive | Same |

The installers check for Docker and Compose, then **ask your permission before
installing anything missing**. Decline and they print exactly what to install
and stop. Nothing is installed silently.

Verify Docker is ready:

```bash
docker --version
docker compose version
```

---

## 1.2 Install on Linux (one-click)

From the repository root:

```bash
./installer/install.sh              # interactive — asks each question
./installer/install.sh --yes        # unattended — accepts defaults
```

The installer:

1. Checks Docker, Compose, port availability, and free disk space.
2. Detects whether this is a fresh install or an upgrade (see [Chapter 8](08-backup-upgrade.md)).
3. Asks for port, bind address, admin credentials, data directory, timezone,
   Shopify setup, and demo data.
4. Writes `.env` (mode `600`) and `docker-compose.installer.yml`.
5. Builds the image from source and starts the container.
6. Optionally seeds the `DEMO-` dataset.
7. Waits for `GET /api/health` to return `{"status":"ok"}`, then prints a
   summary card with the URL, data location, and useful commands.

Open the printed URL — normally **http://localhost:8410**.

### Unattended examples

```bash
# Start on port 8420, bound to localhost, no demo data
./installer/install.sh --yes --port=8420 --no-demo

# Allow other machines on your LAN to connect (you are explicitly consenting)
./installer/install.sh --yes --bind=0.0.0.0 --port=8410

# Install from a GitHub source archive instead of a git clone
./installer/install.sh --yes --source-archive=/path/to/openinventory-v0.5.6-source.zip

# Configure Shopify during installation
./installer/install.sh --yes --shopify-shop=your-store.myshopify.com \
  --shopify-client-id=ID --shopify-client-secret=SECRET
```

---

## 1.3 Install on Windows (one-click)

Double-click **`installer\install.bat`**, or from PowerShell:

```powershell
powershell -ExecutionPolicy Bypass -File installer\Install.ps1
```

You get the same prompts and the same outcome as the Linux installer. If Docker
Desktop is missing, the installer offers to install it through `winget` after
you approve.

PowerShell example:

```powershell
powershell -ExecutionPolicy Bypass -File installer\Install.ps1 -Yes -Port 8420 -NoDemo
```

---

## 1.4 Every installer option

| Linux flag | Windows switch | Default | Meaning |
| --- | --- | --- | --- |
| `--yes`, `-y` | `-Yes` | off | Unattended: accept defaults and pre-authorize installing missing dependencies |
| `--port=N` | `-Port N` | `8410` | Host port (auto-detects a free port in 8410–8420 if taken) |
| `--bind=ADDR` | `-Bind ADDR` | `127.0.0.1` | Bind address; `0.0.0.0` exposes the app to the LAN and needs confirmation |
| `--admin-email=ADDR` | `-AdminEmail ADDR` | `admin@localhost` | Stored in `.env` for the future accounts feature |
| `--admin-pass=PASS` | `-AdminPass PASS` | random 20-char | Stored in `.env` for the future accounts feature; generated value is printed once |
| `--data-dir=PATH` | `-DataDir PATH` | `./data` | Host directory bind-mounted to `/data` (SQLite DB + backups + branding) |
| `--tz=TZ` | `-Tz TZ` | auto (Linux) / `Etc/UTC` (Windows) | Container timezone, IANA name such as `America/New_York` |
| `--source-dir=PATH` | `-SourceDir PATH` | current checkout | Use an existing source tree |
| `--source-url=URL` | `-SourceUrl URL` | — | `git clone --depth 1` from a URL |
| `--source-archive=FILE` | `-SourceArchive FILE` | — | Unpack a `.tar`, `.tar.gz`, `.tgz`, or `.zip` source archive |
| `--no-demo` | `-NoDemo` | demo ON | Start with an empty catalog |
| `--shopify` / `--no-shopify` | `-Shopify` / `-NoShopify` | asked | Configure Shopify now or later in Settings |
| `--shopify-shop=NAME` | `-ShopifyShop NAME` | — | Shopify `your-store.myshopify.com` domain (implies Shopify setup) |
| `--shopify-client-id=ID` | `-ShopifyClientId ID` | — | Shopify custom-app client ID |
| `--shopify-client-secret=S` | `-ShopifyClientSecret S` | — | Shopify custom-app client secret |
| `--no-open` | `-NoOpen` | off | Don't open the browser when finished |
| `--help` | `-Help` | — | Print usage |
| `--version` | — | — | Print the installer version |

### First-run prompts explained

| Prompt | Default | What it controls |
| --- | --- | --- |
| **Port** | `8410` | Host port mapped to container port `8410`. If 8410 is busy and you did not force a port, the installer finds a free one in 8410–8420. An explicitly requested port that is busy aborts with exit code 3. |
| **Bind address** | `127.0.0.1` | `127.0.0.1` = this computer only (recommended without login). `0.0.0.0` = all network interfaces; the installer prints a warning and asks you to type `yes` to confirm. |
| **Admin email** | `admin@localhost` | Written to `.env` as `OI_ADMIN_EMAIL`; reserved for the future accounts feature. |
| **Admin password** | generated | 20 random characters, shown **once** in the summary; written to `.env` as `OI_ADMIN_PASSWORD`. Not used for login today. |
| **Data directory** | `./data` | Contains `openinventory.db`, `backups/`, and `branding/`. Bind-mounted into the container at `/data`; survives rebuilds and upgrades. |
| **Timezone** | auto-detected on Linux | Used for displayed dates and PDF order dates. Linux detects from `TZ`, `timedatectl`, or `/etc/localtime`; Windows defaults to `Etc/UTC` unless `-Tz` is given. |
| **Shopify now / skip** | skip | Enter shop domain, client ID, and client secret now, or configure later under **Settings → Shopify**. |
| **Demo data** | yes | Loads the `DEMO-` sample catalog so you can try everything immediately; --no-demo starts empty. |

### Installer exit codes

| Code | Meaning |
| --- | --- |
| 0 | Success |
| 1 | Unexpected build/start error |
| 2 | Missing or declined Docker dependency |
| 3 | Port conflict |
| 4 | Bad flags or invalid source |
| 5 | LAN binding requested but not confirmed |
| 6 | Health check failed (`/api/health` never returned HTTP 200) |
| 7 | Demo seed failed (the app is still running; real data untouched) |

Every run writes a complete per-step log to **`installer/install.log`**. On
failure the installer prints the last ~25–50 log lines and the log path.
**Re-running the installer is the supported way to continue after a failure** —
your data is never deleted or modified by the installer.

---

## 1.5 Other ways to run OpenInventory

### Plain Docker Compose (no installer)

```bash
docker compose up --build -d
# → http://localhost:8410 ; SQLite in the openinventory-data volume
```

`docker-compose.yml` reads optional `.env` values for `TZ`, `SMTP_*`,
`SHOPIFY_*`, and `OI_ADMIN_*`. Create `.env` from
[`installer/.env.example`](../../installer/.env.example) and fill in what you
need. The image sets `DATABASE_URL=sqlite:////data/openinventory.db` and
declares the `/data` volume.

### Single process (Python only, simplest local demo)

```bash
cd backend
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/python -m app.seed_demo
.venv/bin/uvicorn app.main:app --host 0.0.0.0 --port 8410
```

The backend serves the API and the built frontend from `frontend/dist` when it
exists. To build the frontend:

```bash
cd frontend && npm install && npm run build
```

### Development mode (hot reload)

- Terminal 1: `cd backend && .venv/bin/uvicorn app.main:app --port 8410 --reload`
- Terminal 2: `cd frontend && npm install && npm run dev` → http://localhost:5173
  (proxies `/api` to port 8410)

Interactive API documentation (Swagger UI): **http://localhost:8410/docs**

---

## 1.6 Demo data — what it is and how to remove it

The `DEMO-` dataset lets you try every screen right away. It contains 5
vendors, 39 products (`DEMO-FSH-001`, …), 3 assemblies with BOMs, 2 warehouses
(`DEMO-MAIN`, `DEMO-WEST`), 6 purchase orders (`DEMO-PO-0001` …) including one
partially received, and opening stock posted through the normal ledger.

Everything in the demo set is prefixed `DEMO-`. **Fresh installs never mix demo
rows with real data** — real rows are only checked for SKU collisions.

To remove all demo rows (safe, surgical, refuses to touch non-`DEMO-` rows):

```bash
# Installer-based install
docker compose -f docker-compose.yml -f docker-compose.installer.yml \
  exec -T openinventory python -m app.seed_demo --purge

# Plain Docker Compose
docker compose exec -T openinventory python -m app.seed_demo --purge

# Local Python/venv install
python -m app.seed_demo --purge
```

This deletes `DEMO-` items and their balances/transactions, BOM lines touching
them, `DEMO-PO-*` orders with lines/revisions, `DEMO-%` warehouses, and
`DEMO-%` vendors.

---

## 1.7 Uninstall

| Action | Linux | Windows |
| --- | --- | --- |
| Remove app, **keep data** | `./installer/uninstall.sh` | `installer\Uninstall.ps1` |
| Remove app **and delete all data** | `./installer/uninstall.sh --purge` | `installer\Uninstall.ps1 -Purge` |

Both ask for confirmation (`y`/`yes`). `--purge` refuses to delete a path that
does not contain `openinventory.db` or `backups/`, and refuses obviously unsafe
paths (drive root, home directory, `/`). Uninstall removes the containers, the
locally built image, and the generated `docker-compose.installer.yml` and
`.env`; your source checkout is never deleted.

---

## 1.8 Verify your installation

1. `curl -fsS http://localhost:8410/api/health` → `{"status":"ok"}`
2. `curl -fsS http://localhost:8410/openapi.json` → check `info.version` matches
   the release you installed (`0.5.6`).
3. Open the app in a browser: sidebar pages load, footer shows
   `OpenInventory v0.5.6 · MIT License`.
4. Check container logs: `docker logs --tail 50 openinventory-openinventory-1`.

Next: continue with the [15-minute first-run checklist](../MANUAL.md#start-here-15-minute-first-run)
and then [Chapter 2 — Settings and configuration](02-settings.md).
