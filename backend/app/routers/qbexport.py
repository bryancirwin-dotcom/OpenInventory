"""Phase 0 QuickBooks export: QB-importable CSVs of our lists, plus reference
exports for manual transaction entry. No live connection to QuickBooks.

Column layouts follow what QB Desktop / QBO can ingest (items, customers,
vendors); transactions are reference-only — enter them by hand or paste into
an accountant-prepared template.
"""
import csv
import io
from datetime import datetime
from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session
from ..database import get_db
from .. import models
from ..services import total_qty
from ..settings_store import get as settings_get, get_bool as settings_get_bool

router = APIRouter(prefix="/api/quickbooks", tags=["quickbooks"])


def _csv_response(filename: str, rows: list[list]):
    buf = io.StringIO()
    w = csv.writer(buf)
    for row in rows:
        w.writerow(row)
    buf.seek(0)
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


def _money(n):
    return f"{float(n or 0):.2f}"


@router.get("/items.csv")
def export_items(db: Session = Depends(get_db)):
    items_q = db.query(models.Item).filter(models.Item.is_active.is_(True))
    if not settings_get_bool(db, "export_qbo_include_services", True):
        items_q = items_q.filter(models.Item.item_type != "service")
    items_q = items_q.order_by(models.Item.sku)
    cogs = settings_get(db, "export_qbo_cogs_account", "Cost of Goods Sold") or "Cost of Goods Sold"
    income = settings_get(db, "export_qbo_income_account", "Sales") or "Sales"
    asset = settings_get(db, "export_qbo_asset_account", "Inventory Asset") or "Inventory Asset"
    rows = [[
        "Item Name", "Item Type", "Description", "Cost", "Sales Price",
        "Quantity On Hand", "Reorder Point", "Preferred Vendor",
        "Unit of Measure", "Manufacturer's Part Number", "Barcode",
        "Class", "COGS Account", "Income Account", "Asset Account",
    ]]
    items = items_q.all()
    for i in items:
        # preferred vendor = vendor with a preferred flag for this item, else last PO vendor
        pv = db.query(models.VendorPart).filter(
            models.VendorPart.item_id == i.id,
            models.VendorPart.is_preferred.is_(True)).first()
        if not pv:
            pv = db.query(models.VendorPart).filter(models.VendorPart.item_id == i.id).first()
        vendor_name = pv.vendor.name if pv and pv.vendor else ""
        rows.append([
            i.name,
            "Inventory Part" if i.item_type == "stock" else
            ("Inventory Assembly" if i.item_type == "assembly" else
             ("Service" if i.item_type == "service" else "Non-Inventory Part")),
            i.description.replace("\n", " ") if i.description else i.name,
            _money(i.unit_cost), _money(i.unit_price),
            f"{total_qty(db, i.id):g}", f"{i.reorder_level:g}",
            vendor_name,
            i.unit or "ea",
            "",
            i.barcode or "",
            i.category or "",
            cogs, income, asset,
        ])
    return _csv_response(f"quickbooks-items-{datetime.utcnow():%Y%m%d}.csv", rows)


@router.get("/vendors.csv")
def export_vendors(db: Session = Depends(get_db)):
    rows = [[
        "Vendor Name", "Company Name", "First Name", "Last Name",
        "Street Address", "City", "State", "ZIP", "Country",
        "Phone", "Email", "Terms", "Account Number", "Tax ID",
    ]]
    for v in db.query(models.Vendor).order_by(models.Vendor.name).all():
        # naive single-line address split — QB wizard maps freely
        addr = (v.address or "").replace("\r\n", "\n").split("\n")
        street = addr[0] if addr else ""
        city_state = addr[1] if len(addr) > 1 else ""
        rows.append([
            v.name, v.name,
            (v.contact or "").split(" ", 1)[0],
            (v.contact or "").split(" ", 1)[1] if " " in (v.contact or "") else "",
            street, city_state, "", "", "",
            v.phone or "", v.email or "", "", "", "",
        ])
    return _csv_response(f"quickbooks-vendors-{datetime.utcnow():%Y%m%d}.csv", rows)


@router.get("/customers.csv")
def export_customers(db: Session = Depends(get_db)):
    rows = [[
        "Customer Name", "Company Name", "First Name", "Last Name",
        "Street Address", "City", "State", "ZIP", "Country",
        "Phone", "Email", "Terms", "Account Number",
    ]]
    for c in db.query(models.Customer).order_by(models.Customer.name).all():
        addr = (c.address or "").replace("\r\n", "\n").split("\n")
        street = addr[0] if addr else ""
        city_state = addr[1] if len(addr) > 1 else ""
        rows.append([
            c.name, c.name,
            (c.contact or "").split(" ", 1)[0],
            (c.contact or "").split(" ", 1)[1] if " " in (c.contact or "") else "",
            street, city_state, "", "", "",
            c.phone or "", c.email or "", "", "",
        ])
    return _csv_response(f"quickbooks-customers-{datetime.utcnow():%Y%m%d}.csv", rows)


@router.get("/open-purchase-orders.csv")
def export_open_pos(db: Session = Depends(get_db)):
    """Reference list for manual bill entry (QB does not import these directly)."""
    rows = [[
        "PO Number", "Vendor", "Order Date", "Required", "Promised",
        "Terms", "Part", "Description", "Qty", "Unit Price", "Amount",
    ]]
    pos = (db.query(models.PurchaseOrder)
           .filter(models.PurchaseOrder.status.in_(["draft", "ordered"]))
           .order_by(models.PurchaseOrder.created_at)
           .all())
    for po in pos:
        for line in po.lines:
            amt = line.qty_ordered * line.unit_cost
            rows.append([
                po.po_number, po.vendor.name if po.vendor else "",
                po.created_at.strftime("%Y-%m-%d") if po.created_at else "",
                po.required_date or "", po.promised_date or "",
                po.terms or "Net 30",
                line.item.sku if line.item else "",
                line.item.name if line.item else "",
                f"{line.qty_ordered:g}", _money(line.unit_cost), _money(amt),
            ])
    return _csv_response(f"quickbooks-open-pos-{datetime.utcnow():%Y%m%d}.csv", rows)


@router.get("/open-sales-orders.csv")
def export_open_sos(db: Session = Depends(get_db)):
    """Reference list for manual invoice entry."""
    rows = [[
        "SO Number", "Customer", "Order Date",
        "Part", "Description", "Qty", "Unit Price", "Amount",
    ]]
    sos = (db.query(models.SalesOrder)
           .filter(models.SalesOrder.status.in_(["draft", "confirmed"]))
           .order_by(models.SalesOrder.created_at)
           .all())
    for so in sos:
        for line in so.lines:
            amt = line.qty_ordered * line.unit_price
            rows.append([
                so.so_number, so.customer.name if so.customer else "",
                so.created_at.strftime("%Y-%m-%d") if so.created_at else "",
                line.item.sku if line.item else "",
                line.item.name if line.item else "",
                f"{line.qty_ordered:g}", _money(line.unit_price), _money(amt),
            ])
    return _csv_response(f"quickbooks-open-sos-{datetime.utcnow():%Y%m%d}.csv", rows)
