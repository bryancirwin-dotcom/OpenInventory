import os
import shutil
import sqlite3
import tempfile
from datetime import datetime
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session
from ..database import get_db, DATABASE_URL
from .. import models, settings_store
from pydantic import BaseModel

router = APIRouter(prefix="/api/settings", tags=["settings"])


class SettingsPayload(BaseModel):
    values: dict[str, str | bool | int]


def _public(db) -> dict:
    values = settings_store.get_all(db)
    out: dict[str, object] = {}
    for c in settings_store.CATALOG:
        raw = values.get(c["key"], c["default"])
        if c["type"] == "bool":
            out[c["key"]] = str(raw).strip().lower() in ("1", "true", "yes", "on")
        elif c["type"] == "int":
            try:
                out[c["key"]] = int(raw)
            except (ValueError, TypeError):
                out[c["key"]] = int(c["default"] or 0)
        else:
            # for secrets, do not return the value — return masked marker
            out[c["key"]] = "" if c.get("secret") else raw
    return out


@router.get("")
def list_settings(db: Session = Depends(get_db)):
    return {
        "catalog": settings_store.CATALOG,
        "groups": settings_store.GROUPS,
        "values": _public(db),
        "secrets_set": {
            c["key"]: bool(settings_store.get(db, c["key"], ""))
            for c in settings_store.CATALOG if c.get("secret")
        },
    }


@router.put("")
def update_settings(payload: SettingsPayload, db: Session = Depends(get_db)):
    catalog_map = {c["key"]: c for c in settings_store.CATALOG}
    saved = []
    errors = []
    for key, value in payload.values.items():
        c = catalog_map.get(key)
        if c is None:
            errors.append(f"Unknown setting: {key}")
            continue
        t = c["type"]
        if t == "bool":
            s = str(value).strip().lower() if value is not None else ""
            if s in ("1", "true", "yes", "on"):
                value = "true"
            elif s in ("0", "false", "no", "off"):
                value = "false"
            else:
                errors.append(f"{key}: expected true/false, got {value!r}")
                continue
        elif t == "int":
            try:
                int(value)
                value = str(int(value))
            except (ValueError, TypeError):
                errors.append(f"{key}: expected integer, got {value!r}")
                continue
        else:
            value = str(value) if value is not None else ""
        if c.get("secret"):
            if not str(value).strip():
                continue  # blank = keep existing
        settings_store.set_value(db, key, str(value))
        saved.append(key)
    db.commit()
    return {"saved": saved, "errors": errors}


@router.post("/test-smtp")
def test_smtp(db: Session = Depends(get_db)):
    import smtplib
    import ssl
    host = settings_store.get(db, "smtp_host", "smtp.office365.com")
    port = settings_store.get_int(db, "smtp_port", 587)
    user = settings_store.get(db, "smtp_user")
    pwd = settings_store.get(db, "smtp_password")
    from_addr = settings_store.get(db, "smtp_from", user or "openinventory@localhost")
    from_name = settings_store.get(db, "smtp_from_name", "OpenInventory")
    use_tls = settings_store.get_bool(db, "smtp_use_tls", True)

    if not pwd:
        raise HTTPException(400, "SMTP password is not set — save the SMTP settings first")
    msg_text = (
        f"From: {from_name} <{from_addr}>\n"
        f"To: {from_addr}\n"
        f"Subject: OpenInventory SMTP test\n"
        f"\nThis is a test email sent from OpenInventory at "
        f"{from_addr}. If you received it, your SMTP settings work.\n"
    )
    try:
        if use_tls:
            context = ssl.create_default_context()
            with smtplib.SMTP(host, port, timeout=15) as server:
                server.starttls(context=context)
                server.login(user, pwd)
                server.sendmail(from_addr, [from_addr], msg_text)
        else:
            with smtplib.SMTP(host, port, timeout=15) as server:
                if user and pwd:
                    server.login(user, pwd)
                server.sendmail(from_addr, [from_addr], msg_text)
    except Exception as exc:
        raise HTTPException(400, f"SMTP failed: {exc}")
    return {"ok": True, "sent_to": from_addr}


@router.post("/test-shopify")
def test_shopify(db: Session = Depends(get_db)):
    shop = settings_store.get(db, "shopify_shop")
    client_id = settings_store.get(db, "shopify_client_id")
    client_secret = settings_store.get(db, "shopify_client_secret")
    api_ver = settings_store.get(db, "shopify_api_version", "2025-10") or "2025-10"

    if not (shop and client_id and client_secret):
        raise HTTPException(400, "Shopify settings incomplete — save Shop, Client ID and Client secret first")

    import httpx, time
    try:
        with httpx.Client(timeout=20) as c:
            r = c.post(
                f"https://{shop}/admin/oauth/access_token",
                headers={"Content-Type": "application/x-www-form-urlencoded"},
                auth=(client_id, client_secret),
                content="grant_type=client_credentials",
            )
            r.raise_for_status()
            token = r.json().get("access_token")
            if not token:
                raise RuntimeError("no access_token in response")
            r2 = c.get(
                f"https://{shop}/admin/api/{api_ver}/locations.json",
                headers={"X-Shopify-Access-Token": token},
            )
            r2.raise_for_status()
            locations = r2.json().get("locations", [])
    except Exception as exc:
        raise HTTPException(400, f"Shopify failed: {exc}")
    return {"ok": True, "location_count": len(locations)}


@router.get("/company-for-pdf")
def company_for_pdf(db: Session = Depends(get_db)):
    """Internal use: company info pulled together for PDFs."""
    return {
        "name": settings_store.get(db, "company_name", "OpenInventory"),
        "contact": settings_store.get(db, "company_contact", ""),
        "address": settings_store.get(db, "company_address", ""),
        "phone": settings_store.get(db, "company_phone", ""),
        "email": settings_store.get(db, "company_email", ""),
    }


# ---------- Backups ----------

def _db_path() -> str:
    from sqlalchemy.engine import make_url
    url = make_url(DATABASE_URL)
    if url.drivername != "sqlite":
        raise HTTPException(400, "Backup only supported for SQLite databases")
    db_path = url.database
    if not db_path or db_path == ":memory:":
        raise HTTPException(400, "In-memory SQLite is not supported for backup")
    return os.path.abspath(db_path)


def _backups_dir() -> str:
    # Backups live next to the database file (the configured data directory):
    # /data/backups in Docker, alongside openinventory.db in development.
    base = os.path.dirname(_db_path())
    d = os.path.join(base, "backups")
    os.makedirs(d, exist_ok=True)
    return d


def _prune_old_backups(keep: int) -> None:
    d = _backups_dir()
    if keep <= 0:
        return
    try:
        files = sorted(
            [os.path.join(d, f) for f in os.listdir(d) if f.endswith(".db")],
            key=os.path.getmtime,
            reverse=True,
        )
    except OSError:
        return
    for path in files[keep:]:
        try:
            os.remove(path)
        except OSError:
            pass


@router.get("/backup/download")
def export_database():
    """Stream the live database file as a download (read-only copy)."""
    path = _db_path()
    if not os.path.isfile(path):
        raise HTTPException(404, "Database file not found")
    return FileResponse(path, media_type="application/vnd.sqlite3",
                        filename=os.path.basename(path))


@router.post("/backup/run")
def run_backup(db: Session = Depends(get_db)):
    """Create a timestamped copy under the data directory's backups/ folder and prune old ones per settings."""
    path = _db_path()
    ts = datetime.now().strftime("%Y%m%d-%H%M%S")
    dest = os.path.join(_backups_dir(), f"openinventory-{ts}.db")
    shutil.copy2(path, dest)
    size = os.path.getsize(dest)
    retention = settings_store.get_int(db, "backup_retention", 10)
    _prune_old_backups(retention)
    return {"ok": True, "name": os.path.basename(dest), "bytes": size, "kept": retention}


@router.get("/backups")
def list_backups():
    out = []
    d = _backups_dir()
    try:
        names = sorted(os.listdir(d))
    except OSError:
        names = []
    for name in names:
        if name.endswith(".db"):
            p = os.path.join(d, name)
            if not os.path.isfile(p):
                continue
            out.append({
                "name": name,
                "bytes": os.path.getsize(p),
                "mtime": datetime.fromtimestamp(os.path.getmtime(p)).isoformat(),
            })
    return out


@router.post("/backup/restore-upload")
async def restore_upload(file: UploadFile = File(...)):
    """Upload a .db file (multipart) and replace the live database."""
    if not file.filename or not file.filename.lower().endswith(".db"):
        raise HTTPException(400, "Upload must be a .db file")
    path = _db_path()
    raw = await file.read()
    if not raw:
        raise HTTPException(400, "Uploaded file is empty")
    tmp = tempfile.NamedTemporaryFile(delete=False, suffix=".db")
    try:
        tmp.write(raw)
        tmp.close()
        # validate before touching the live database
        try:
            con = sqlite3.connect(tmp.name)
            try:
                if con.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
                    raise HTTPException(400, "Backup file failed integrity_check")
                tables = {r[0] for r in con.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()}
            finally:
                con.close()
            required = {"items", "warehouses", "stock_balances", "stock_transactions"}
            missing = required - tables
            if missing:
                raise HTTPException(400, f"Backup is missing expected tables: {sorted(missing)}")
        except HTTPException:
            raise
        except Exception as exc:
            raise HTTPException(400, f"Not a valid SQLite database: {exc}")
        # release pooled connections, then overwrite in place
        try:
            from ..database import engine
            engine.dispose()
        except Exception:
            pass
        with open(tmp.name, "rb") as src, open(path, "wb") as dst:
            shutil.copyfileobj(src, dst)
            dst.flush()
            try:
                os.fsync(dst.fileno())
            except OSError:
                pass
        # re-create any missing tables / columns for the restored (possibly older) DB
        try:
            from ..database import migrate
            migrate()
        except Exception:
            pass
    finally:
        try:
            os.unlink(tmp.name)
        except OSError:
            pass
    return {"ok": True, "restored_from": file.filename}


@router.delete("/backups/{name}")
def delete_backup(name: str):
    # guard against path traversal — only simple filenames allowed
    if "/" in name or "\\" in name or ".." in name:
        raise HTTPException(400, "Invalid backup name")
    path = os.path.join(_backups_dir(), name)
    if not os.path.isfile(path):
        raise HTTPException(404, "Backup not found")
    os.remove(path)
    return {"ok": True}


@router.post("/backup/restore")
def restore_from_backup(name: str = None, payload: dict = None):
    if not name and isinstance(payload, dict):
        name = payload.get("name")
    name = str(name or "").strip()
    if not name:
        raise HTTPException(400, "Backup name is required")
    if "/" in name or "\\" in name or ".." in name:
        raise HTTPException(400, "Invalid backup name")
    src = os.path.join(_backups_dir(), name)
    if not os.path.isfile(src):
        raise HTTPException(404, "Backup not found")
    path = _db_path()
    # validate the backup before replacing
    try:
        con = sqlite3.connect(src)
        try:
            if con.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
                raise HTTPException(400, "Backup file failed integrity_check")
            tables = {r[0] for r in con.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()}
        finally:
            con.close()
        required = {"items", "warehouses", "stock_balances", "stock_transactions"}
        missing = required - tables
        if missing:
            raise HTTPException(400, f"Backup is missing expected tables: {sorted(missing)}")
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(400, f"Not a valid SQLite database: {exc}")
    try:
        from ..database import engine
        engine.dispose()
    except Exception:
        pass
    with open(src, "rb") as s, open(path, "wb") as dst:
        shutil.copyfileobj(s, dst)
        dst.flush()
        try:
            os.fsync(dst.fileno())
        except OSError:
            pass
    try:
        from ..database import migrate
        migrate()
    except Exception:
        pass
    return {"ok": True, "restored_from": name}

