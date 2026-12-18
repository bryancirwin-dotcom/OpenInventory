"""Send purchase orders via SMTP. Configuration is read from the database
(app_settings) with environment-variable fallback — both paths are fine."""
import os
import smtplib
import ssl
from email.message import EmailMessage

from .settings_store import get as settings_get, get_bool as settings_get_bool, get_int as settings_get_int
from .database import SessionLocal


class SMTPNotConfigured(RuntimeError):
    pass


def _cfg(key: str, env_default: str | None = None, db_default: str = "") -> str:
    try:
        with SessionLocal() as db:
            v = settings_get(db, key, db_default)
            if v:
                return v
    except Exception:
        pass
    return os.environ.get(key.upper(), env_default or db_default or "")


def _cfg_int(key: str, default: int) -> int:
    try:
        with SessionLocal() as db:
            return settings_get_int(db, key, default)
    except Exception:
        try:
            return int(os.environ.get(key.upper(), str(default)))
        except ValueError:
            return default


def _cfg_bool(key: str, default: bool) -> bool:
    try:
        with SessionLocal() as db:
            return settings_get_bool(db, key, default)
    except Exception:
        return os.environ.get(key.upper(), "true" if default else "false").strip().lower() in ("1", "true", "yes", "on")


def send_po_email(to_address: str, po_number: str, pdf_bytes: bytes):
    host = _cfg("smtp_host", "smtp.office365.com")
    port = _cfg_int("smtp_port", 587)
    user = _cfg("smtp_user")
    pwd = _cfg("smtp_password")
    from_addr = _cfg("smtp_from", "") or user
    from_name = _cfg("smtp_from_name", "OpenInventory")
    use_tls = _cfg_bool("smtp_use_tls", True)
    company = _cfg("company_name", "OpenInventory")
    contact_email = _cfg("company_email", "")

    if not pwd:
        raise SMTPNotConfigured(
            "SMTP password not set — open Settings → Email and save your SMTP credentials.")

    msg = EmailMessage()
    msg["From"] = f"{from_name} <{from_addr}>"
    msg["To"] = to_address
    msg["Subject"] = f"Purchase Order {po_number} — {company}"
    text = (
        f"Good day,\n\n"
        f"Please find attached purchase order {po_number} from {company}.\n\n"
        f"Please confirm receipt and your quoted lead time. Reference {po_number} on all "
        f"invoices and packing lists.\n\n"
        f"Thank you,\n"
        f"{company}\n"
        f"{contact_email}\n"
    )
    msg.set_content(text)
    msg.add_attachment(pdf_bytes, maintype="application", subtype="pdf",
                       filename=f"{po_number}.pdf")

    with smtplib.SMTP(host, port, timeout=30) as smtp:
        if use_tls:
            smtp.ehlo()
            context = ssl.create_default_context()
            smtp.starttls(context=context)
            smtp.ehlo()
        if user and pwd:
            smtp.login(user, pwd)
        smtp.send_message(msg)


def send_rfq_email(to_address: str, rfq_number: str, vendor_name: str, lines: list[dict],
                   note: str = "", due_date: str = ""):
    host = _cfg("smtp_host", "smtp.office365.com")
    port = _cfg_int("smtp_port", 587)
    user = _cfg("smtp_user")
    pwd = _cfg("smtp_password")
    from_addr = _cfg("smtp_from", "") or user
    from_name = _cfg("smtp_from_name", "OpenInventory")
    use_tls = _cfg_bool("smtp_use_tls", True)
    company = _cfg("company_name", "OpenInventory")
    contact_email = _cfg("company_email", "")

    if not pwd:
        raise SMTPNotConfigured(
            "SMTP password not set — open Settings → Email and save your SMTP credentials.")

    msg = EmailMessage()
    msg["From"] = f"{from_name} <{from_addr}>"
    msg["To"] = to_address
    msg["Subject"] = f"Request for Quote {rfq_number} — {company}"

    rows = ["SKU | Item | Qty | Target unit price | Vendor part #",
            "----|------|-----|-------------------|--------------"]
    for line in lines:
        rows.append(
            f"{line.get('sku', '')} | {line.get('item_name', '')} | "
            f"{line.get('qty', '')} {line.get('unit', 'ea')} | "
            f"${float(line.get('target_price') or 0):,.2f} | "
            f"{line.get('vendor_part_number', '') or '—'}"
        )
    due = f"\nPlease respond by {due_date}.\n" if due_date else "\n"
    text = (
        f"Good day {vendor_name},\n\n"
        f"Please provide a quotation for the following items (reference {rfq_number}):\n\n"
        + "\n".join(rows) + "\n"
        + due
        + (f"Notes: {note}\n\n" if note else "")
        + "Please include your unit price, lead time and any minimum order quantities.\n\n"
        f"Thank you,\n{company}\n{contact_email}\n"
    )
    msg.set_content(text)

    with smtplib.SMTP(host, port, timeout=30) as smtp:
        if use_tls:
            smtp.ehlo()
            context = ssl.create_default_context()
            smtp.starttls(context=context)
            smtp.ehlo()
        if user and pwd:
            smtp.login(user, pwd)
        smtp.send_message(msg)
