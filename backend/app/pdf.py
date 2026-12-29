"""Purchase-order PDF generation (ReportLab)."""
import os
from io import BytesIO
from datetime import datetime

from reportlab.lib import colors
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import inch
from reportlab.platypus import (
    SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, Image, HRFlowable,
)

ACCENT = colors.HexColor("#C1520F")          # default accent (customizable branding on the roadmap)
DARK = colors.HexColor("#1F3040")
GREY = colors.HexColor("#6B7280")

ASSETS = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), "assets")
LOGO = os.path.join(ASSETS, "logo.png")


def _logo_path() -> str:
    """Custom logo if one is uploaded (PNG/JPEG only — reportlab can't draw SVG); else the default asset."""
    try:
        from .routers.branding import custom_logo_path
        custom = custom_logo_path((".png", ".jpg", ".jpeg"))
        if custom:
            return custom
    except Exception:
        pass
    return LOGO

DEFAULT_COMPANY = {
    "name": "OpenInventory",
    "address_lines": [],
    "email": "",
    "contact": "",
}


def _company() -> dict:
    try:
        from .settings_store import get as settings_get
        from .database import SessionLocal
        with SessionLocal() as db:
            name = settings_get(db, "company_name", DEFAULT_COMPANY["name"])
            addr = settings_get(db, "company_address", "").replace("\r\n", "\n")
            addr_lines = [l for l in addr.split("\n") if l.strip()] if addr else list(DEFAULT_COMPANY["address_lines"])
            email = settings_get(db, "company_email", "") or DEFAULT_COMPANY["email"]
            phone = settings_get(db, "company_phone", "")
            contact = settings_get(db, "company_contact", "")
            email_line = f"{phone} · {email}" if phone else email
            return {
                "name": name or DEFAULT_COMPANY["name"],
                "address_lines": addr_lines or DEFAULT_COMPANY["address_lines"],
                "email": email,
                "contact": contact or email_line,
            }
    except Exception:
        # settings unavailable — fall back to defaults so PDFs still render
        return DEFAULT_COMPANY


def _styles():
    base = ParagraphStyle("base", fontName="Helvetica", fontSize=9, textColor=DARK, leading=12)
    h_title = ParagraphStyle("title", fontName="Helvetica-Bold", fontSize=18, textColor=ACCENT, leading=22)
    h_meta = ParagraphStyle("meta", fontName="Helvetica", fontSize=9, textColor=GREY, leading=12)
    h_label = ParagraphStyle("label", fontName="Helvetica-Bold", fontSize=8, textColor=ACCENT, leading=10, spaceBefore=2)
    h_th = ParagraphStyle("th", fontName="Helvetica-Bold", fontSize=8, textColor=colors.white, leading=10)
    h_body = ParagraphStyle("body", parent=base, spaceBefore=2)
    f_note = ParagraphStyle("note", parent=base, textColor=GREY, fontSize=8)
    return base, h_title, h_meta, h_label, h_body, f_note, h_th


def _esc(s):
    return (str(s or "")
            .replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;"))


def generate_po_pdf(po, lines, vendor_name, vendor_contact=None, vendor_email=None,
                    vendor_address=None, vendor_phone=None, ship_to_address=None,
                    change_orders=None) -> bytes:
    base, h_title, h_meta, h_label, h_body, f_note, h_th = _styles()
    comp = _company()
    buf = BytesIO()
    doc = SimpleDocTemplate(
        buf, pagesize=letter,
        leftMargin=0.6 * inch, rightMargin=0.6 * inch,
        topMargin=0.55 * inch, bottomMargin=0.55 * inch,
        title=f"Purchase Order {po.po_number}", author="OpenInventory",
    )

    flow = []

    # ---------- Header: logo + company block ----------
    header_cells = []
    logo_path = _logo_path()
    if os.path.exists(logo_path):
        try:
            img = Image(logo_path)
            ratio = img.imageHeight / img.imageWidth
            img.drawWidth = 1.9 * inch
            img.drawHeight = 1.9 * inch * ratio
            header_cells.append(img)
        except Exception:
            header_cells.append(Paragraph(_esc(comp["name"]), h_title))
    else:
        header_cells.append(Paragraph(_esc(comp["name"]), h_title))

    company_block = [
        Paragraph(_esc(comp["name"].upper()), h_label),
        Paragraph("<br/>".join(_esc(l) for l in comp["address_lines"]), base),
        Paragraph(f"Contact: {_esc(comp['contact'])}", base),
    ]
    header_cells.append(company_block)
    flow.append(Table([header_cells], colWidths=[3.4 * inch, 3.3 * inch],
                      style=TableStyle([
                          ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                          ("LEFTPADDING", (0, 0), (-1, -1), 0),
                          ("RIGHTPADDING", (0, 0), (-1, -1), 0),
                      ])))
    flow.append(Spacer(1, 4))
    flow.append(HRFlowable(width="100%", thickness=2, color=ACCENT, spaceAfter=10))

    # ---------- Title row: PURCHASE ORDER + meta ----------
    created = po.created_at.strftime("%B %d, %Y") if po.created_at else ""
    job_number = getattr(po, "job_number", "") or "—"
    right_meta = Table(
        [
            [Paragraph("ORDER DATE", h_label), Paragraph(created, base)],
            [Paragraph("JOB #", h_label), Paragraph(_esc(job_number), base)],
            [Paragraph("REQUIRED", h_label), Paragraph(_esc(po.required_date or "—"), base)],
            [Paragraph("PROMISED", h_label), Paragraph(_esc(po.promised_date or "—"), base)],
            [Paragraph("TERMS", h_label), Paragraph(_esc(po.terms or "Net 30"), base)],
        ],
        colWidths=[0.95 * inch, 1.6 * inch],
        style=TableStyle([
            ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
            ("TOPPADDING", (0, 0), (-1, -1), 0),
            ("LINEBELOW", (0, 0), (-1, -2), 0.5, colors.HexColor("#E5E7EB")),
        ]),
    )
    title_cell = [
        Paragraph("PURCHASE ORDER", h_title),
        Paragraph("No.&nbsp;" + _esc(po.po_number),
                  ParagraphStyle("ponum", fontName="Helvetica-Bold", fontSize=17, textColor=DARK, leading=20, spaceBefore=2)),
    ]
    if getattr(po, "job_number", ""):
        title_cell.append(Paragraph("Job #&nbsp;" + _esc(po.job_number),
                                    ParagraphStyle("jobnum", fontName="Helvetica-Bold", fontSize=11, textColor=DARK, leading=14, spaceBefore=2)))
    title_row = Table(
        [[title_cell, right_meta]],
        colWidths=[3.4 * inch, 3.3 * inch],
        style=TableStyle([
            ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ("LEFTPADDING", (0, 0), (-1, -1), 0),
            ("RIGHTPADDING", (0, 0), (-1, -1), 0),
        ]),
    )
    flow.append(title_row)
    flow.append(Spacer(1, 10))

    # ---------- Vendor + Ship/Bill blocks ----------
    vendor_lines = [Paragraph("VENDOR", h_label), Paragraph(f"<b>{_esc(vendor_name)}</b>", base)]
    if vendor_contact:
        vendor_lines.append(Paragraph(_esc(vendor_contact), base))
    if vendor_address:
        for l in str(vendor_address).replace("\r\n", "\n").split("\n"):
            if l.strip():
                vendor_lines.append(Paragraph(_esc(l), base))
    if vendor_phone:
        vendor_lines.append(Paragraph(_esc(vendor_phone), base))
    if vendor_email:
        vendor_lines.append(Paragraph(_esc(vendor_email), base))

    bill_lines = [Paragraph(f"<b>{_esc(comp['name'])}</b>", base)]
    for l in comp["address_lines"]:
        bill_lines.append(Paragraph(_esc(l), base))
    bill_lines.append(Paragraph(f"Contact: {_esc(comp['contact'])}", base))

    custom_ship_lines = [l.strip() for l in str(ship_to_address or "").replace("\r\n", "\n").split("\n") if l.strip()]
    if custom_ship_lines:
        ship_block = [Paragraph("SHIP TO", h_label)] + [Paragraph(_esc(l), base) for l in custom_ship_lines]
        blocks = [vendor_lines, ship_block, [Paragraph("BILL TO", h_label)] + bill_lines]
        widths = [2.75 * inch, 2.25 * inch, 2.30 * inch]
    else:
        blocks = [vendor_lines, [Paragraph("SHIP TO / BILL TO", h_label)] + bill_lines]
        widths = [3.3 * inch, 3.4 * inch]

    block_style = [
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("BACKGROUND", (0, 0), (0, 0), colors.HexColor("#FBF3EC")),
        ("BOX", (0, 0), (0, 0), 0.75, ACCENT),
        ("INNERGRID", (0, 0), (-1, -1), 0, colors.white),
        ("LEFTPADDING", (0, 0), (-1, -1), 10),
        ("RIGHTPADDING", (0, 0), (-1, -1), 10),
        ("TOPPADDING", (0, 0), (-1, -1), 8),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 8),
    ]
    for col in range(1, len(blocks)):
        block_style += [
            ("BACKGROUND", (col, 0), (col, 0), colors.HexColor("#F4F6F8")),
            ("BOX", (col, 0), (col, 0), 0.75, colors.HexColor("#D8DEE9")),
        ]

    flow.append(Table([blocks], colWidths=widths, style=TableStyle(block_style)))
    flow.append(Spacer(1, 14))

    # ---------- Line items ----------
    rows = [
        [Paragraph("#", h_th), Paragraph("PART", h_th), Paragraph("DESCRIPTION", h_th),
         Paragraph("QTY", h_th), Paragraph("UNIT", h_th), Paragraph("PRICE", h_th), Paragraph("EXT", h_th)],
    ]
    total = 0.0
    for i, l in enumerate(lines, start=1):
        ext = l["qty_ordered"] * l["unit_cost"]
        total += ext
        rows.append([
            Paragraph(str(i), base),
            Paragraph(_esc(l["sku"]), base),
            Paragraph(_esc(l["item_name"]), base),
            Paragraph(f"{l['qty_ordered']:g}", base),
            Paragraph(_esc(l.get("unit", "ea")), base),
            Paragraph(f"${l['unit_cost']:,.2f}", base),
            Paragraph(f"${ext:,.2f}", base),
        ])
    rows.append(["", "", "", "", "",
                 Paragraph("TOTAL", ParagraphStyle("tot", parent=h_label, alignment=2)),
                 Paragraph(f"${total:,.2f}", ParagraphStyle("totv", parent=base, fontName="Helvetica-Bold", fontSize=10, alignment=2))])

    table = Table(rows, colWidths=[0.3 * inch, 1.05 * inch, 2.2 * inch, 0.45 * inch, 0.55 * inch, 0.75 * inch, 0.85 * inch],
                  repeatRows=1)
    table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), DARK),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("LEFTPADDING", (0, 0), (-1, -1), 6),
        ("RIGHTPADDING", (0, 0), (-1, -1), 6),
        ("TOPPADDING", (0, 0), (-1, -1), 5),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
        ("ROWBACKGROUNDS", (0, 1), (-1, -2), [colors.white, colors.HexColor("#FAF7F5")]),
        ("LINEBELOW", (0, 0), (-1, 0), 1, ACCENT),
        ("LINEABOVE", (0, -1), (-1, -1), 0.75, DARK),
        ("ALIGN", (3, 1), (-1, -1), "RIGHT"),
    ]))

    flow.append(table)
    flow.append(Spacer(1, 14))

    # ---------- Approved change orders (amendments to the original PO) ----------
    if change_orders:
        for co in change_orders:
            delta = float(co.get("total_delta", 0.0) or 0.0)
            delta_text = ("+" if delta >= 0 else "-") + f"${abs(delta):,.2f}"
            head = Table([[
                Paragraph("CHANGE ORDER " + _esc(co.get("change_number", "")), h_label),
                Paragraph("REASON: " + _esc(co.get("reason", "")), base),
                Paragraph("NET: " + delta_text, base),
            ]], colWidths=[1.8 * inch, 3.9 * inch, 1.6 * inch],
                style=TableStyle([
                    ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#FBF3EC")),
                    ("BOX", (0, 0), (-1, -1), 0.75, ACCENT),
                    ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                    ("LEFTPADDING", (0, 0), (-1, -1), 6),
                    ("TOPPADDING", (0, 0), (-1, -1), 4),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
                ]))
            detail_rows = [[
                Paragraph("PART", h_th), Paragraph("CHANGE", h_th),
                Paragraph("QTY", h_th), Paragraph("PRICE", h_th),
            ]]
            for cl in co.get("lines", []):
                detail_rows.append([
                    Paragraph(_esc(cl.get("sku", "")), base),
                    Paragraph(_esc((cl.get("action") or "update").title()), base),
                    Paragraph(f"{float(cl.get('qty_before', 0) or 0):g} -&gt; {float(cl.get('qty_after', 0) or 0):g}", base),
                    Paragraph(f"${float(cl.get('cost_before', 0) or 0):,.2f} -&gt; ${float(cl.get('cost_after', 0) or 0):,.2f}", base),
                ])
            detail_table = Table(detail_rows,
                                 colWidths=[1.2 * inch, 0.9 * inch, 2.1 * inch, 3.1 * inch],
                                 repeatRows=1,
                                 style=TableStyle([
                                     ("BACKGROUND", (0, 0), (-1, 0), DARK),
                                     ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                                     ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                                     ("LEFTPADDING", (0, 0), (-1, -1), 6),
                                     ("TOPPADDING", (0, 0), (-1, -1), 3),
                                     ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
                                     ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#FAF7F5")]),
                                 ]))
            flow.append(head)
            flow.append(detail_table)
            flow.append(Spacer(1, 8))

    # ---------- Terms + notes ----------
    if po.note:
        flow.append(Paragraph("NOTES / INSTRUCTIONS", h_label))
        flow.append(Paragraph(_esc(po.note).replace("\n", "<br/>"), f_note))
        flow.append(Spacer(1, 8))

    flow.append(Paragraph("TERMS", h_label))
    flow.append(Paragraph(
        _esc(po.terms or "Net 30") + ". Please reference <b>" + _esc(po.po_number) +
        "</b> on all invoices, packing lists and correspondence. Partial shipments require our prior approval. "
        "Notify us of any backorders or changes to required/promised dates as soon as they are known.",
        f_note))
    flow.append(Spacer(1, 16))

    flow.append(HRFlowable(width="100%", thickness=0.75, color=colors.HexColor("#E5E7EB"), spaceBefore=2, spaceAfter=6))
    flow.append(Paragraph(
        f"{comp['name']} &nbsp;·&nbsp; {_esc(comp['email'])} &nbsp;·&nbsp; "
        f"Generated {datetime.utcnow().strftime('%Y-%m-%d')}",
        f_note))

    doc.build(flow)
    return buf.getvalue()
