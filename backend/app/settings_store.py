"""Single source of truth for configurable application settings.

Values are stored in `app_settings` as strings (bools as 'true'/'false',
numbers as decimal strings). Secrets are base64-encoded at rest and masked
in the API (never returned in clear).
"""
import base64
from datetime import datetime
from typing import Any
from .database import SessionLocal
from . import models


def _enc(v: str) -> str:
    if not v:
        return ""
    return "b64:" + base64.b64encode(v.encode("utf-8")).decode("ascii")


def _dec(v: str) -> str:
    if not v:
        return ""
    if v.startswith("b64:"):
        try:
            return base64.b64decode(v[4:]).decode("utf-8")
        except Exception:
            return ""
    return v


SECRET_KEYS = {
    "smtp_password",
    "shopify_client_secret",
    "shopify_access_token",
}


def get(db, key: str, default: str = "") -> str:
    row = db.query(models.AppSetting).filter(models.AppSetting.key == key).first()
    if not row:
        return default
    return _dec(row.value) if row.value else default


def get_bool(db, key: str, default: bool = False) -> bool:
    v = get(db, key, "true" if default else "false").strip().lower()
    return v in ("1", "true", "yes", "on")


def get_int(db, key: str, default: int = 0) -> int:
    try:
        return int(get(db, key, str(default)))
    except (ValueError, TypeError):
        return default


def set_value(db, key: str, value: str) -> None:
    value = "" if value is None else str(value)
    if key in SECRET_KEYS:
        value = _enc(value) if value else ""
    row = db.query(models.AppSetting).filter(models.AppSetting.key == key).first()
    if row:
        row.value = value
        row.updated_at = datetime.utcnow()
    else:
        db.add(models.AppSetting(key=key, value=value))


def get_all(db) -> dict[str, str]:
    rows = db.query(models.AppSetting).all()
    return {r.key: ("" if r.key in SECRET_KEYS and r.value else _dec(r.value)) for r in rows}


CATALOG: list[dict[str, Any]] = [
    # ---- Company ----
    {"key": "company_name",    "group": "Company", "type": "text", "label": "Company name", "default": "Muddy River Outdoors", "help": "Shown on PO letterhead, PDFs, and print templates."},
    {"key": "company_contact", "group": "Company", "type": "text", "label": "Contact person", "default": "", "help": "Person listed on outgoing POs (e.g. Rob Reeve). Leave blank to omit."},
    {"key": "company_address","group": "Company", "type": "textarea", "label": "Address", "default": "201 North Pleasant Street\nEdinburgh, IN 46124", "help": "Street / city / state / zip."},
    {"key": "company_phone",  "group": "Company", "type": "text", "label": "Phone", "default": "", "help": "Optional; shown on PDFs and POs."},
    {"key": "company_email",  "group": "Company", "type": "text", "label": "Contact email", "default": "ap@muddy-river.com", "help": "Email for vendor correspondence. Used on POs."},

    # ---- Email / SMTP ----
    {"key": "smtp_host",      "group": "Email",   "type": "text", "label": "SMTP host", "default": "smtp.office365.com", "help": "e.g. smtp.office365.com, smtp.gmail.com, mail.yourdomain.com"},
    {"key": "smtp_port",      "group": "Email",   "type": "int",  "label": "SMTP port", "default": "587", "help": "587 for STARTTLS (recommended); 465 for SSL."},
    {"key": "smtp_user",      "group": "Email",   "type": "text", "label": "SMTP user", "default": "", "help": "Usually your full email address."},
    {"key": "smtp_password",  "group": "Email",   "type": "password", "label": "SMTP password", "default": "", "secret": True, "help": "Leave blank to keep the existing one. Only needed if changing."},
    {"key": "smtp_from",      "group": "Email",   "type": "text", "label": "From address", "default": "", "help": "What recipients see as the sender. Usually the same as SMTP user."},
    {"key": "smtp_from_name", "group": "Email",   "type": "text", "label": "From name", "default": "Muddy River Outdoors", "help": "What recipients see as the display name."},
    {"key": "smtp_use_tls",   "group": "Email",   "type": "bool", "label": "Use STARTTLS", "default": "true", "help": "Recommended for Office 365 and Gmail. Turn off only for plaintext relays on a trusted LAN."},

    # ---- Shopify ----
    {"key": "shopify_shop",         "group": "Shopify", "type": "text",     "label": "Shop (myshopify.com domain)", "default": "", "help": "e.g. 1ubskr-g1.myshopify.com — not your public domain."},
    {"key": "shopify_api_version",  "group": "Shopify", "type": "text",     "label": "Admin API version", "default": "2025-10", "help": "Leave blank for default (2025-10)."},
    {"key": "shopify_client_id",    "group": "Shopify", "type": "text",     "label": "Client ID", "default": "", "help": "From the custom app in Shopify → Settings → Apps and sales channels."},
    {"key": "shopify_client_secret","group": "Shopify", "type": "password", "label": "Client secret", "default": "", "secret": True, "help": "Leave blank to keep the existing one."},

    # ---- Inventory ----
    {"key": "low_stock_enabled", "group": "Inventory", "type": "bool", "label": "Low stock alerts", "default": "true", "help": "Highlight items at or below reorder level on the dashboard."},
    {"key": "overstock_enabled", "group": "Inventory", "type": "bool", "label": "Overstock alerts", "default": "true", "help": "Highlight items above max qty on the dashboard."},
    {"key": "default_reorder_level", "group": "Inventory", "type": "int", "label": "Default reorder level for new items", "default": "0", "help": "Reorder level to pre-fill when creating new items."},
    {"key": "default_warehouse_code", "group": "Inventory", "type": "text", "label": "Default warehouse code", "default": "MAIN", "help": "Pre-selected warehouse in stock/adjust modals."},
    {"key": "stock_adjust_require_reason", "group": "Inventory", "type": "bool", "label": "Require write-off reason on negative stock adjustments", "default": "true", "help": "When off, negative adjustments on issues/scratch go through without a reason code."},

    # ---- Features ----
    {"key": "feature_shopify_sync",      "group": "Features", "type": "bool", "label": "Shopify sync",       "default": "true",  "help": "If off, the Shopify page shows a disabled state."},
    {"key": "feature_quickbooks_export", "group": "Features", "type": "bool", "label": "QuickBooks export",  "default": "true",  "help": "If off, the QuickBooks export page is hidden."},
    {"key": "feature_bulk_operations",   "group": "Features", "type": "bool", "label": "Bulk operations",    "default": "true",  "help": "If off, the Bulk Inventory page is hidden."},
    {"key": "feature_writeoffs",         "group": "Features", "type": "bool", "label": "Write-off tracking", "default": "true",  "help": "If off, the Write-offs page is hidden."},

    # ---- Images ----
    {"key": "image_max_width", "group": "Images", "type": "int", "label": "Max image size (px)", "default": "1600", "help": "Photos larger than this (uploaded or fetched from a URL) are scaled down to fit within this many pixels on the longest side. Smaller images are never enlarged."},
    {"key": "image_quality",   "group": "Images", "type": "int", "label": "JPEG quality",       "default": "85",   "help": "JPEG quality used when saving item photos (50–95). Lower = smaller file."},

    # ---- QuickBooks ----
    {"key": "export_qbo_cogs_account",    "group": "QuickBooks", "type": "text", "label": "COGS account",        "default": "Cost of Goods Sold", "help": "Account used as the COGS account in the Items CSV export."},
    {"key": "export_qbo_income_account",  "group": "QuickBooks", "type": "text", "label": "Income / sales account", "default": "Sales",             "help": "Account used as the Income account in the Items CSV export."},
    {"key": "export_qbo_asset_account",   "group": "QuickBooks", "type": "text", "label": "Inventory asset account", "default": "Inventory Asset",  "help": "Account used as the Asset account in the Items CSV export."},
    {"key": "export_qbo_include_services","group": "QuickBooks", "type": "bool", "label": "Include services in Items CSV", "default": "true",   "help": "When off, service-type items (labor etc.) are omitted from the QuickBooks Items CSV."},

    # ---- Maintenance ----
    {"key": "backup_retention",     "group": "Maintenance", "type": "int", "label": "Backups to keep", "default": "10", "help": "When creating a new backup, the /data/backups folder is pruned to this many most-recent files. Set to 0 to disable pruning."},
    {"key": "backup_on_start",      "group": "Maintenance", "type": "bool", "label": "Auto-backup on container start", "default": "true", "help": "Create/refresh a timestamped backup in /data/backups each time the app starts, if one doesn't already exist for today."},
]

GROUPS = ["Company", "Email", "Shopify", "Inventory", "Images", "QuickBooks", "Features", "Maintenance"]


def catalog() -> list[dict]:
    return CATALOG


def public_settings(db) -> dict:
    values = get_all(db)
    out: dict[str, Any] = {}
    for c in CATALOG:
        v = values.get(c["key"], c["default"])
        if c["type"] == "bool":
            out[c["key"]] = v.lower() in ("1", "true", "yes", "on")
        elif c["type"] == "int":
            try:
                out[c["key"]] = int(v)
            except (ValueError, TypeError):
                out[c["key"]] = int(c["default"] or 0)
        else:
            out[c["key"]] = v
    return out
