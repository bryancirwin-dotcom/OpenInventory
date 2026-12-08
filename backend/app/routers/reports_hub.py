"""Reports hub — read-side aggregates for sales, purchasing, part activity,
production cost, stock aging, and customer/vendor scorecards.

All endpoints are read-only and parameterised with optional from/to dates.
"""
from datetime import datetime, date, time
from fastapi import APIRouter, Depends, Query
from sqlalchemy import func
from sqlalchemy.orm import Session
from ..database import get_db
from .. import models

router = APIRouter(prefix="/api/reports", tags=["reports"])


def _parse(d: str | None):
    if not d:
        return None
    return datetime.fromisoformat(d)


def _since(q, col, d):
    ts = _parse(d)
    return q.filter(col >= ts) if ts else q


def _until(q, col, d, default=None):
    ts = _parse(d)
    if ts:
        return q.filter(col < ts)
    return q.filter(col <= datetime.combine(date.today(), time.max)) if default is not None else q


# ---------- sales ----------

@router.get("/sales")
def report_sales(from_date: str = "", to_date: str = "", customer_id: int = 0,
                 status: str = "", db: Session = Depends(get_db)):
    q = db.query(models.SalesOrder)
    if from_date:
        q = q.filter(models.SalesOrder.created_at >= datetime.fromisoformat(from_date))
    if to_date:
        q = q.filter(models.SalesOrder.created_at < datetime.fromisoformat(to_date))
    if customer_id:
        q = q.filter(models.SalesOrder.customer_id == customer_id)
    if status:
        q = q.filter(models.SalesOrder.status == status)
    sos = q.order_by(models.SalesOrder.created_at.desc()).all()

    def _amt(so):
        return sum(l.qty_ordered * (l.unit_price or 0) for l in so.lines)

    total_sales = sum(_amt(s) for s in sos)
    order_count = len(sos)
    avg = total_sales / order_count if order_count else 0.0

    top_customers: dict[str, dict] = {}
    top_parts: dict[str, dict] = {}
    orders = []
    for so in sos:
        amt = _amt(so)
        cname = so.customer.name if so.customer else "?"
        top_customers.setdefault(cname, {"customer": cname, "orders": 0, "sales": 0.0})
        top_customers[cname]["orders"] += 1
        top_customers[cname]["sales"] += amt
        orders.append({
            "so_number": so.so_number,
            "created_at": so.created_at.isoformat() if so.created_at else None,
            "customer": cname,
            "status": so.status,
            "lines": len(so.lines),
            "total": round(amt, 2),
        })
        for line in so.lines:
            sku = line.item.sku if line.item else "?"
            top_parts.setdefault(sku, {"sku": sku, "qty": 0.0, "sales": 0.0})
            top_parts[sku]["qty"] += line.qty_ordered
            top_parts[sku]["sales"] += line.qty_ordered * (line.unit_price or 0)

    return {
        "orders": orders,
        "total_sales": round(total_sales, 2),
        "order_count": order_count,
        "avg_order_value": round(avg, 2),
        "top_customers": sorted(top_customers.values(), key=lambda x: x["sales"], reverse=True),
        "top_parts": sorted(top_parts.values(), key=lambda x: x["sales"], reverse=True),
    }


# ---------- purchasing ----------

@router.get("/purchasing")
def report_purchasing(from_date: str = "", to_date: str = "", vendor_id: int = 0,
                      status: str = "", db: Session = Depends(get_db)):
    q = db.query(models.PurchaseOrder)
    if from_date:
        q = q.filter(models.PurchaseOrder.created_at >= datetime.fromisoformat(from_date))
    if to_date:
        q = q.filter(models.PurchaseOrder.created_at < datetime.fromisoformat(to_date))
    if vendor_id:
        q = q.filter(models.PurchaseOrder.vendor_id == vendor_id)
    if status:
        q = q.filter(models.PurchaseOrder.status == status)
    pos = q.order_by(models.PurchaseOrder.created_at.desc()).all()

    def _amt(po):
        return sum(l.qty_ordered * (l.unit_cost or 0) for l in po.lines)

    total_spend = sum(_amt(p) for p in pos)

    top_vendors: dict[str, dict] = {}
    top_parts: dict[str, dict] = {}
    orders = []
    for po in pos:
        amt = _amt(po)
        vname = po.vendor.name if po.vendor else "?"
        top_vendors.setdefault(vname, {"vendor": vname, "orders": 0, "spend": 0.0})
        top_vendors[vname]["orders"] += 1
        top_vendors[vname]["spend"] += amt
        orders.append({
            "po_number": po.po_number,
            "created_at": po.created_at.isoformat() if po.created_at else None,
            "vendor": vname,
            "status": po.status,
            "lines": len(po.lines),
            "total": round(amt, 2),
        })
        for line in po.lines:
            sku = line.item.sku if line.item else "?"
            top_parts.setdefault(sku, {"sku": sku, "qty": 0.0, "spend": 0.0})
            top_parts[sku]["qty"] += line.qty_ordered
            top_parts[sku]["spend"] += line.qty_ordered * (line.unit_cost or 0)

    return {
        "orders": orders,
        "total_spend": round(total_spend, 2),
        "order_count": len(pos),
        "avg_po_value": round(total_spend / len(pos), 2) if pos else 0.0,
        "top_vendors": sorted(top_vendors.values(), key=lambda x: x["spend"], reverse=True),
        "top_parts": sorted(top_parts.values(), key=lambda x: x["spend"], reverse=True),
    }


# ---------- part activity ----------

@router.get("/part-activity")
def report_part_activity(from_date: str = "", to_date: str = "", db: Session = Depends(get_db)):
    q = db.query(models.StockTransaction)
    if from_date:
        q = q.filter(models.StockTransaction.created_at >= datetime.fromisoformat(from_date))
    if to_date:
        q = q.filter(models.StockTransaction.created_at < datetime.fromisoformat(to_date))
    q = q.filter(models.StockTransaction.qty != 0)
    txns = q.all()

    agg: dict[int, dict] = {}
    for t in txns:
        d = agg.setdefault(t.item_id, {
            "item_id": t.item_id, "sku": t.item.sku if t.item else None,
            "name": t.item.name if t.item else None,
            "qty_in": 0.0, "qty_out": 0.0, "txn_count": 0,
        })
        if t.qty > 0:
            d["qty_in"] += t.qty
        else:
            d["qty_out"] += -t.qty
        d["txn_count"] += 1

    rows = sorted(agg.values(), key=lambda r: r["qty_out"], reverse=True)
    for r in rows:
        r["net"] = round(r["qty_in"] - r["qty_out"], 2)
        r["qty_in"] = round(r["qty_in"], 2)
        r["qty_out"] = round(r["qty_out"], 2)
    return {"rows": rows}


# ---------- production cost ----------

@router.get("/production-cost")
def report_production_cost(db: Session = Depends(get_db)):
    # cost per assembly = sum of component costs (× qty) from BOM + labor cost
    rows = []
    for assembly in db.query(models.Item).filter(models.Item.item_type == "assembly").all():
        bom = db.query(models.BOMLine).filter(models.BOMLine.assembly_id == assembly.id).all()
        if not bom:
            continue
        parts = sum((l.component.unit_cost or 0) * l.qty for l in bom)
        labor = sum(l.labor_cost or 0 for l in bom)
        hours = sum(l.labor_hours or 0 for l in bom)
        rows.append({
            "sku": assembly.sku,
            "name": assembly.name,
            "parts_cost": round(parts, 2),
            "labor_hours": round(hours, 2),
            "labor_cost": round(labor, 2),
            "total_cost": round(parts + labor, 2),
            "unit_price": assembly.unit_price,
            "margin": round(float(assembly.unit_price or 0) - (parts + labor), 2),
        })
    rows.sort(key=lambda r: r["total_cost"], reverse=True)
    return {"rows": rows}


# ---------- stock aging ----------

@router.get("/stock-aging")
def report_stock_aging(db: Session = Depends(get_db)):
    balances = db.query(models.StockBalance).filter(models.StockBalance.qty > 0).all()
    items_map = {i.id: i for i in db.query(models.Item).all()}
    rows = []
    buckets = {"0-30": 0.0, "31-90": 0.0, "91-180": 0.0, "181-365": 0.0, "365+": 0.0}
    for b in balances:
        item = items_map.get(b.item_id)
        if not item or item.item_type == "service":
            continue
        # age = age of oldest positive-qty transaction for this item×warehouse
        first_txn = (db.query(models.StockTransaction)
                     .filter(models.StockTransaction.item_id == b.item_id,
                             models.StockTransaction.warehouse_id == b.warehouse_id,
                             models.StockTransaction.qty > 0)
                     .order_by(models.StockTransaction.id.asc())
                     .first())
        age_days = (datetime.utcnow() - first_txn.created_at).days if first_txn else 0
        if age_days <= 30:
            bucket = "0-30"
        elif age_days <= 90:
            bucket = "31-90"
        elif age_days <= 180:
            bucket = "91-180"
        elif age_days <= 365:
            bucket = "181-365"
        else:
            bucket = "365+"
        value = b.qty * (item.unit_cost or 0)
        buckets[bucket] = round(buckets[bucket] + value, 2)
        rows.append({
            "sku": item.sku,
            "name": item.name,
            "warehouse_code": b.warehouse.code,
            "qty": b.qty,
            "value": round(value, 2),
            "age_days": age_days,
            "bucket": bucket,
        })
    rows.sort(key=lambda r: r["age_days"], reverse=True)
    return {"buckets": buckets, "rows": rows}


# ---------- scorecard ----------

@router.get("/scorecard")
def report_scorecard(db: Session = Depends(get_db)):
    # customers
    cust_rows = []
    for c in db.query(models.Customer).all():
        sos = db.query(models.SalesOrder).filter(models.SalesOrder.customer_id == c.id).all()
        sales = sum(sum(l.qty_ordered * (l.unit_price or 0) for l in so.lines) for so in sos)
        cust_rows.append({
            "name": c.name, "type": "customer",
            "orders": len(sos),
            "spend": round(sales, 2),
            "avg_order": round(sales / len(sos), 2) if sos else 0.0,
        })
    # vendors
    vend_rows = []
    for v in db.query(models.Vendor).all():
        pos = db.query(models.PurchaseOrder).filter(models.PurchaseOrder.vendor_id == v.id).all()
        spend = sum(sum(l.qty_ordered * (l.unit_cost or 0) for l in po.lines) for po in pos)
        vend_rows.append({
            "name": v.name, "type": "vendor",
            "orders": len(pos),
            "spend": round(spend, 2),
            "avg_order": round(spend / len(pos), 2) if pos else 0.0,
        })
    rows = cust_rows + vend_rows
    rows.sort(key=lambda r: r["spend"], reverse=True)
    return {"rows": rows}
