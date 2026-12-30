# 8. Backup, restore, and upgrading

> **Applies to:** v0.5.6 · **Skill level:** beginner for backup/restore; admin for remote upgrades

Your entire OpenInventory database is **one SQLite file**. That makes backup
and recovery simple — but it also means you should keep a second copy off the
host. Backups on the same disk do not protect against disk failure.

---

## 8.1 Where your data lives

| Install type | Database | Backups | Branding |
| --- | --- | --- | --- |
| One-click installer | `<data-dir>/openinventory.db` (default `./data`) | `<data-dir>/backups/` | `<data-dir>/branding/` |
| Plain Docker Compose | `openinventory-data` volume → `/data/openinventory.db` | `/data/backups/` | `/data/branding/` |
| Local Python / venv | Path in `DATABASE_URL` (typically `backend/openinventory.db`) | `<db-dir>/backups/` | `<db-dir>/branding/` |

Inside Docker the container always uses `/data/openinventory.db` (set by the
Dockerfile's `DATABASE_URL`). Backups are named
`openinventory-YYYYMMDD-HHMMSS.db`.

> **Protect this directory.** SMTP passwords, Shopify secrets, and access tokens
> are stored in `app_settings` as `b64:`-encoded values (encoding, **not**
> encryption). Anyone who can read `openinventory.db` can read those secrets.
> Restrict filesystem access and never publish the database file.

---

## 8.2 Settings that control backups

In **Settings → Maintenance**:

| Setting | Default | Effect |
| --- | --- | --- |
| `backup_on_start` | on | On each app start, create a timestamped backup if none exists for today |
| `backup_retention` | `10` | Keep the newest N backups in `/data/backups`; `0` keeps all |

Changes take effect immediately; no restart is needed.

---

## 8.3 How to back up

### In the app (recommended)

1. Go to **Settings → Maintenance → Backups**.
2. Click **Backup now** to create an immediate timestamped copy in
   `/data/backups` (retention pruning runs too).
3. Click **Download database** to save the live `openinventory.db` to your
   computer — this is the copy to store off-host (external drive, NAS,
   cloud backup).
4. Optional: click **Delete** beside an old backup to remove it.

### On the host (disaster-recovery copy)

```bash
# Installer-based install (data dir is ./data by default)
cp -p ./data/openinventory.db /path/to/off-host/backup-$(date +%Y%m%d).db

# Plain Docker Compose: copy out of the named volume via the container
docker compose exec -T openinventory cat /data/openinventory.db > backup-$(date +%Y%m%d).db
```

**Recommended habit:** download a database copy before every upgrade, and keep
at least one copy on a different physical machine.

---

## 8.4 How to restore

> **Warning:** Restore **overwrites live data**. Always make a fresh backup
> first, even if you think the current database is bad.

### Restore a listed backup

1. **Settings → Maintenance → Backups** → click **Restore** on the backup you
   want.
2. Confirm the dialog.
3. The server first validates the file (`PRAGMA integrity_check` plus required
   tables `items`, `warehouses`, `stock_balances`, `stock_transactions`), then
   replaces the live database in place.

### Restore an uploaded `.db` file

Use **Restore from file.** (a `.db` file picker calling
`POST /api/settings/backup/restore-upload`) in the Backups panel; the
confirmation warns that it **replaces the live database**. The same integrity
checks run before the swap.

### If the app won't start

1. Stop the container: `docker compose down` (or
   `docker compose -f docker-compose.yml -f docker-compose.installer.yml down`).
2. Copy a known-good backup over the database file in your data directory:
   `cp -p ./data/backups/openinventory-YYYYMMDD-HHMMSS.db ./data/openinventory.db`
3. Start again: `docker compose up -d --build`.

If a restore reports **"not a valid SQLite database"**, the file failed
`integrity_check` or is missing required tables — choose another backup.

---

## 8.5 Upgrading an existing installation

Schema migrations are **additive and idempotent**: on startup, `database.py`
adds new columns/tables with `ALTER TABLE` / `CREATE TABLE IF NOT EXISTS` and
never drops existing data. Still, **always back up before upgrading**.

### Standard upgrade (installer or source checkout)

1. Back up (Settings → Maintenance → **Backup now**, or download/copy `./data`).
2. Get the new source:
   - `git pull` in your checkout, **or**
   - download and unpack the new source archive / installer snapshot from
     [GitHub releases](https://github.com/bryancirwin-dotcom/OpenInventory/releases).
3. Rebuild and restart:
   - Installer-based install: re-run the installer with the same flags — it
     detects existing `.env` / `docker-compose.installer.yml` / `data/` and
     switches to **upgrade mode** (backs up `.env`, leaves `data/` untouched,
     skips demo seeding if demo rows already exist).
   - Plain Docker: `docker compose up -d --build`.
4. Verify (see [8.8](#88-verify-after-an-upgrade)).

### Remote host with no git — SFTP/upload workflow

Use this when the host has Docker but no git checkout (for example source in
`/opt/openinventory`, database in the `openinventory-data` volume).

1. Back up the live database on the host first:
   ```bash
   docker exec openinventory-openinventory-1 \
     cp /data/openinventory.db /data/backups/pre-upgrade-$(date +%Y%m%d-%H%M%S).db
   ```
2. Upload the changed source files (or the full release archive) to
   `/opt/openinventory` over SFTP. **Do not** upload or overwrite `.env`,
   `data/`, `*.db`, `backups/`, `node_modules/`, `frontend/dist/`, or `.venv/`.
3. On the host, from `/opt/openinventory`:
   ```bash
   sed -i 's/\r$//' installer/install.sh && chmod +x installer/install.sh installer/uninstall.sh
   docker build --network=host -t openinventory-openinventory .
   docker compose up -d --force-recreate
   ```
   `--network=host` is needed on hosts where Docker's default build DNS cannot
   reach package registries. Strip CRLF from uploaded shell scripts so Linux
   can execute them.
4. Verify (see below).

> **Container image note:** Docker Desktop 4.103+ defaults to the containerd
> image store. Older classic-daemon images may appear hidden until the classic
> daemon is re-enabled; local backups of the WSL VHDX are prudent before a
> Docker Desktop major upgrade.

---

## 8.6 Version history

| Version | Changes |
| --- | --- |
| **v0.5.6** | Complete task-oriented instruction manual (index + 11 chapters), audited against UI/API behavior; version/installer/docs aligned. |
| **v0.5.5** | Pinned **FastAPI 0.170.3** (up from 0.163.2); version/ installer/docs aligned. |
| **v0.5.4** | Per-PO **Ship-to address** (create/edit/detail/API; clear to use company address), separate **SHIP TO** / **BILL TO** PDF blocks, edit-history logging, automatic DB migration. |
| **v0.5.3** | Vendor **Website** field and **Import contact info** from website (homepage + Contact/About links, SSRF-hardened). |
| **v0.5.2** | **Edit vendor** in Purchasing → Vendors with trimmed, unique-name validation. |
| **v0.5.1** | PO **Job #**, PO **change orders** (`CO-####`), quote requests (RFQs), vendor/barcode improvements, backup/update docs. |
| **v0.5.0** | First release of the formal PO change-order workflow. |
| **v0.4.0** | One-click Linux/Windows installer, user manual, pinned builds, custom branding, maintenance backups, CSV/QuickBooks exports. |

Releases and clean `git archive` source archives:
https://github.com/bryancirwin-dotcom/OpenInventory/releases

---

## 8.7 Maintainer release checklist

1. Make and test changes locally: `python -m compileall -q backend/app`, run
   backend API tests, and `cd frontend && npm run build`.
2. Bump the version in `backend/app/main.py`, `backend/app/contact_import.py`
   (User-Agent), `frontend/package.json`, `frontend/package-lock.json`,
   `frontend/src/App.jsx`, and `installer/install.sh` (`VERSION=`), plus
   `installer/.env.example` and manual/README version references.
3. Update this manual and `README.md` for user-visible behavior.
4. Commit, tag `vX.Y.Z`, and push to `master` and `main` plus the tag.
5. Build a clean source archive with
   `git archive --format=zip --prefix=openinventory-vX.Y.Z/ -o openinventory-vX.Y.Z-source.zip vX.Y.Z`
   and publish a GitHub Release with that zip.
6. Deploy to the target host and verify health, version, and a real smoke test
   (including PDF output and edit-history/revision behavior).
7. Refresh the installer/source snapshot repository (`openinventory-installer`)
   to the released commit, excluding `.git`, `node_modules`, `frontend/dist`,
   `.venv`, `__pycache__`, DB/backups, `.env`, and install logs.

---

## 8.8 Verify after an upgrade

```bash
curl -fsS http://127.0.0.1:8410/api/health          # {"status":"ok"}
curl -fsS http://127.0.0.1:8410/openapi.json | python3 -c \
  "import json,sys; print(json.load(sys.stdin)['info']['version'])"
docker logs --tail 50 openinventory-openinventory-1
./installer/install.sh --version                     # on host with source
```

In the browser: confirm the footer shows the new version, pick an existing PO
and open its PDF, and check that your record counts are unchanged.
