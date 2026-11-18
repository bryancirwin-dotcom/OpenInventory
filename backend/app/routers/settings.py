from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from ..database import get_db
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
        "name": settings_store.get(db, "company_name", "Muddy River Outdoors"),
        "contact": settings_store.get(db, "company_contact", ""),
        "address": settings_store.get(db, "company_address", ""),
        "phone": settings_store.get(db, "company_phone", ""),
        "email": settings_store.get(db, "company_email", ""),
    }
