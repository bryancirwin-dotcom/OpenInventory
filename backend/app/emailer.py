"""Send purchase orders via SMTP (Microsoft 365 by default)."""
import os
import smtplib
from email.message import EmailMessage

SMTP_HOST = os.environ.get("SMTP_HOST", "smtp.office365.com")
SMTP_PORT = int(os.environ.get("SMTP_PORT", "587"))
SMTP_USER = os.environ.get("SMTP_USER", "ap@muddy-river.com")
SMTP_PASSWORD = os.environ.get("SMTP_PASSWORD", "")
SMTP_FROM = os.environ.get("SMTP_FROM", SMTP_USER)
SMTP_FROM_NAME = os.environ.get("SMTP_FROM_NAME", "Muddy River Outdoors")


class SMTPNotConfigured(RuntimeError):
    pass


def _send(msg: EmailMessage):
    if not SMTP_PASSWORD:
        raise SMTPNotConfigured(
            "SMTP password not set — define SMTP_PASSWORD (and optionally SMTP_HOST/PORT/USER) "
            "in the environment of the app.")
    with smtplib.SMTP(SMTP_HOST, SMTP_PORT, timeout=30) as smtp:
        smtp.ehlo()
        smtp.starttls()
        smtp.ehlo()
        smtp.login(SMTP_USER, SMTP_PASSWORD)
        smtp.send_message(msg)


def send_po_email(to_address: str, po_number: str, pdf_bytes: bytes):
    msg = EmailMessage()
    msg["From"] = f"{SMTP_FROM_NAME} <{SMTP_FROM}>"
    msg["To"] = to_address
    msg["Subject"] = f"Purchase Order {po_number} — Muddy River Outdoors"
    text = (
        f"Good day,\n\n"
        f"Please find attached purchase order {po_number} from Muddy River Outdoors.\n\n"
        f"Please confirm receipt and your quoted lead time. Reference {po_number} on all "
        f"invoices and packing lists.\n\n"
        f"Thank you,\n"
        f"Muddy River Outdoors\n"
        f"ap@muddy-river.com\n"
    )
    msg.set_content(text)
    msg.add_attachment(pdf_bytes, maintype="application", subtype="pdf",
                       filename=f"{po_number}.pdf")
    _send(msg)
