from datetime import datetime
from sqlalchemy import (
    Column, Integer, String, Float, Boolean, DateTime, ForeignKey, UniqueConstraint, Text, LargeBinary,
)
from sqlalchemy.orm import relationship
from .database import Base


class Item(Base):
    __tablename__ = "items"
    id = Column(Integer, primary_key=True, index=True)
    sku = Column(String, unique=True, nullable=False, index=True)
    name = Column(String, nullable=False)
    description = Column(Text, default="")
    item_type = Column(String, default="stock")  # stock | assembly | service
    category = Column(String, default="")
    unit = Column(String, default="ea")
    barcode = Column(String, default="", index=True)
    unit_cost = Column(Float, default=0.0)
    unit_price = Column(Float, default=0.0)
    reorder_level = Column(Float, default=0.0)
    max_qty = Column(Float, default=0.0)
    is_active = Column(Boolean, default=True)
    trackable = Column(Boolean, default=False)
    superseded_by = Column(Integer, ForeignKey("items.id"), nullable=True)
    photo = Column(LargeBinary, nullable=True)
    source = Column(String, default="manual")        # manual | shopify | ...
    source_vendor = Column(String, default="")      # e.g. "Tembo Wholesale"
    primary_vendor_id = Column(Integer, ForeignKey("vendors.id"), nullable=True)
    secondary_vendor_id = Column(Integer, ForeignKey("vendors.id"), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    primary_vendor = relationship("Vendor", foreign_keys=[primary_vendor_id])
    secondary_vendor = relationship("Vendor", foreign_keys=[secondary_vendor_id])

    stock = relationship("StockBalance", back_populates="item", cascade="all, delete-orphan")
    transactions = relationship("StockTransaction", back_populates="item")


class Warehouse(Base):
    __tablename__ = "warehouses"
    id = Column(Integer, primary_key=True, index=True)
    code = Column(String, unique=True, nullable=False)
    name = Column(String, nullable=False)

    stock = relationship("StockBalance", back_populates="warehouse")


class StockBalance(Base):
    __tablename__ = "stock_balances"
    id = Column(Integer, primary_key=True)
    item_id = Column(Integer, ForeignKey("items.id"), nullable=False)
    warehouse_id = Column(Integer, ForeignKey("warehouses.id"), nullable=False)
    qty = Column(Float, default=0.0)
    reserved = Column(Float, default=0.0)
    __table_args__ = (UniqueConstraint("item_id", "warehouse_id", name="uq_item_warehouse"),)

    item = relationship("Item", back_populates="stock")
    warehouse = relationship("Warehouse", back_populates="stock")


class StockTransaction(Base):
    __tablename__ = "stock_transactions"
    id = Column(Integer, primary_key=True, index=True)
    item_id = Column(Integer, ForeignKey("items.id"), nullable=False)
    warehouse_id = Column(Integer, ForeignKey("warehouses.id"), nullable=False)
    qty = Column(Float, nullable=False)  # signed: + into warehouse, - out of warehouse
    type = Column(String, nullable=False)  # receipt|issue|adjust|transfer_out|transfer_in|production_consume|production
    reference = Column(String, default="")  # PO/SO/PROD number or free text
    note = Column(Text, default="")
    reason_code = Column(String, default="")  # write-off reason for issues (damage/scrap/theft/...)
    created_at = Column(DateTime, default=datetime.utcnow, index=True)

    item = relationship("Item", back_populates="transactions")
    warehouse = relationship("Warehouse")


class Vendor(Base):
    __tablename__ = "vendors"
    id = Column(Integer, primary_key=True, index=True)
    name = Column(String, nullable=False)
    contact = Column(String, default="")
    email = Column(String, default="")
    phone = Column(String, default="")
    address = Column(Text, default="")
    website = Column(String, default="")


class VendorPart(Base):
    __tablename__ = "vendor_parts"
    id = Column(Integer, primary_key=True, index=True)
    vendor_id = Column(Integer, ForeignKey("vendors.id", ondelete="CASCADE"), nullable=False)
    item_id = Column(Integer, ForeignKey("items.id"), nullable=False)
    vendor_part_number = Column(String, default="")
    unit_cost = Column(Float, default=0.0)
    lead_time_days = Column(Integer, default=0)
    is_preferred = Column(Boolean, default=False)
    pack_quantity = Column(Float, default=1.0)
    __table_args__ = (UniqueConstraint("vendor_id", "item_id", name="uq_vendor_item"),)

    vendor = relationship("Vendor")
    item = relationship("Item")
    price_breaks = relationship("VendorPriceBreak", back_populates="vendor_part",
                                cascade="all, delete-orphan", order_by="VendorPriceBreak.min_qty")


class VendorPriceBreak(Base):
    __tablename__ = "vendor_price_breaks"
    id = Column(Integer, primary_key=True)
    vendor_part_id = Column(Integer, ForeignKey("vendor_parts.id", ondelete="CASCADE"), nullable=False)
    min_qty = Column(Float, nullable=False)
    unit_cost = Column(Float, nullable=False)

    vendor_part = relationship("VendorPart", back_populates="price_breaks")


class Customer(Base):
    __tablename__ = "customers"
    id = Column(Integer, primary_key=True, index=True)
    name = Column(String, nullable=False)
    contact = Column(String, default="")
    email = Column(String, default="")
    phone = Column(String, default="")
    address = Column(Text, default="")


class PurchaseOrder(Base):
    __tablename__ = "purchase_orders"
    id = Column(Integer, primary_key=True, index=True)
    po_number = Column(String, unique=True, nullable=False, index=True)
    job_number = Column(String, default="", index=True)
    vendor_id = Column(Integer, ForeignKey("vendors.id"), nullable=False)
    status = Column(String, default="draft")  # draft | ordered | received | cancelled
    note = Column(Text, default="")
    ship_to_address = Column(Text, default="")  # per-PO override; blank = company address
    terms = Column(String, default="Net 30")
    required_date = Column(String, default="")   # ISO YYYY-MM-DD
    promised_date = Column(String, default="")  # ISO YYYY-MM-DD
    created_at = Column(DateTime, default=datetime.utcnow)
    co_seq = Column(Integer, default=0)  # never-reused change-order counter

    vendor = relationship("Vendor")
    lines = relationship("PurchaseOrderLine", back_populates="po", cascade="all, delete-orphan")
    revisions = relationship("PurchaseOrderRevision", back_populates="po",
                             cascade="all, delete-orphan", order_by="PurchaseOrderRevision.changed_at.desc()")
    change_orders = relationship("PurchaseOrderChangeOrder", back_populates="po",
                                 cascade="all, delete-orphan", order_by="PurchaseOrderChangeOrder.id.desc()")


class PurchaseOrderRevision(Base):
    __tablename__ = "purchase_order_revisions"
    id = Column(Integer, primary_key=True, index=True)
    po_id = Column(Integer, ForeignKey("purchase_orders.id", ondelete="CASCADE"), nullable=False, index=True)
    changed_at = Column(DateTime, default=datetime.utcnow)
    summary = Column(Text, default="")

    po = relationship("PurchaseOrder", back_populates="revisions")


class PurchaseOrderLine(Base):
    __tablename__ = "purchase_order_lines"
    id = Column(Integer, primary_key=True)
    po_id = Column(Integer, ForeignKey("purchase_orders.id"), nullable=False)
    item_id = Column(Integer, ForeignKey("items.id"), nullable=False)
    qty_ordered = Column(Float, nullable=False)
    qty_received = Column(Float, default=0.0)
    unit_cost = Column(Float, default=0.0)

    po = relationship("PurchaseOrder", back_populates="lines")
    item = relationship("Item")


class PurchaseOrderChangeOrder(Base):
    """A formal, numbered amendment to a purchase order (draft → approved/rejected)."""
    __tablename__ = "purchase_order_change_orders"
    id = Column(Integer, primary_key=True, index=True)
    po_id = Column(Integer, ForeignKey("purchase_orders.id", ondelete="CASCADE"), nullable=False, index=True)
    change_number = Column(String, nullable=False, default="", index=True)
    reason = Column(Text, default="")
    note = Column(Text, default="")
    status = Column(String, default="draft")  # draft | approved | rejected
    total_before = Column(Float, default=0.0)
    total_after = Column(Float, default=0.0)
    total_delta = Column(Float, default=0.0)
    lines_snapshot = Column(Text, default="")  # PO line state when the draft was created
    created_at = Column(DateTime, default=datetime.utcnow)
    decided_at = Column(DateTime, nullable=True)

    po = relationship("PurchaseOrder", back_populates="change_orders")
    lines = relationship("PurchaseOrderChangeOrderLine", back_populates="co",
                         cascade="all, delete-orphan")


class PurchaseOrderChangeOrderLine(Base):
    """One proposed resulting line on a change order, with before/after values."""
    __tablename__ = "purchase_order_change_order_lines"
    id = Column(Integer, primary_key=True)
    co_id = Column(Integer, ForeignKey("purchase_order_change_orders.id", ondelete="CASCADE"), nullable=False)
    item_id = Column(Integer, ForeignKey("items.id"), nullable=False)
    action = Column(String, default="update")  # added | updated | removed
    qty_before = Column(Float, default=0.0)
    qty_after = Column(Float, default=0.0)
    cost_before = Column(Float, default=0.0)
    cost_after = Column(Float, default=0.0)

    co = relationship("PurchaseOrderChangeOrder", back_populates="lines")
    item = relationship("Item")


class QuoteRequest(Base):
    __tablename__ = "quote_requests"
    id = Column(Integer, primary_key=True, index=True)
    rfq_number = Column(String, unique=True, nullable=False, index=True)
    vendor_id = Column(Integer, ForeignKey("vendors.id"), nullable=False)
    status = Column(String, default="draft")  # draft | sent | received | closed | cancelled
    note = Column(Text, default="")
    due_date = Column(String, default="")  # ISO YYYY-MM-DD
    created_at = Column(DateTime, default=datetime.utcnow)
    sent_at = Column(DateTime, nullable=True)
    responded_at = Column(DateTime, nullable=True)

    vendor = relationship("Vendor")
    lines = relationship("QuoteRequestLine", back_populates="rfq", cascade="all, delete-orphan")


class QuoteRequestLine(Base):
    __tablename__ = "quote_request_lines"
    id = Column(Integer, primary_key=True)
    rfq_id = Column(Integer, ForeignKey("quote_requests.id", ondelete="CASCADE"), nullable=False)
    item_id = Column(Integer, ForeignKey("items.id"), nullable=False)
    qty_requested = Column(Float, nullable=False)
    target_price = Column(Float, default=0.0)
    quoted_price = Column(Float, nullable=True)
    lead_time_days = Column(Integer, default=0)
    vendor_part_number = Column(String, default="")
    note = Column(String, default="")

    rfq = relationship("QuoteRequest", back_populates="lines")
    item = relationship("Item")


class SalesOrder(Base):
    __tablename__ = "sales_orders"
    id = Column(Integer, primary_key=True, index=True)
    so_number = Column(String, unique=True, nullable=False, index=True)
    customer_id = Column(Integer, ForeignKey("customers.id"), nullable=False)
    status = Column(String, default="draft")  # draft | confirmed | shipped | cancelled
    note = Column(Text, default="")
    created_at = Column(DateTime, default=datetime.utcnow)

    customer = relationship("Customer")
    lines = relationship("SalesOrderLine", back_populates="so", cascade="all, delete-orphan")
    revisions = relationship("SalesOrderRevision", back_populates="so",
                             cascade="all, delete-orphan", order_by="SalesOrderRevision.changed_at.desc()")


class SalesOrderRevision(Base):
    __tablename__ = "sales_order_revisions"
    id = Column(Integer, primary_key=True, index=True)
    so_id = Column(Integer, ForeignKey("sales_orders.id", ondelete="CASCADE"), nullable=False, index=True)
    changed_at = Column(DateTime, default=datetime.utcnow)
    summary = Column(Text, default="")

    so = relationship("SalesOrder", back_populates="revisions")


class SalesOrderLine(Base):
    __tablename__ = "sales_order_lines"
    id = Column(Integer, primary_key=True)
    so_id = Column(Integer, ForeignKey("sales_orders.id"), nullable=False)
    item_id = Column(Integer, ForeignKey("items.id"), nullable=False)
    qty_ordered = Column(Float, nullable=False)
    qty_shipped = Column(Float, default=0.0)
    unit_price = Column(Float, default=0.0)

    so = relationship("SalesOrder", back_populates="lines")
    item = relationship("Item")


class BOMLine(Base):
    __tablename__ = "bom_lines"
    id = Column(Integer, primary_key=True)
    assembly_id = Column(Integer, ForeignKey("items.id"), nullable=False)
    component_id = Column(Integer, ForeignKey("items.id"), nullable=False)
    qty = Column(Float, nullable=False)
    labor_hours = Column(Float, default=0.0)
    labor_cost = Column(Float, default=0.0)
    __table_args__ = (UniqueConstraint("assembly_id", "component_id", name="uq_bom_line"),)

    assembly = relationship("Item", foreign_keys=[assembly_id])
    component = relationship("Item", foreign_keys=[component_id])


class ProductionOrder(Base):
    __tablename__ = "production_orders"
    id = Column(Integer, primary_key=True, index=True)
    prod_number = Column(String, unique=True, nullable=False, index=True)
    item_id = Column(Integer, ForeignKey("items.id"), nullable=False)
    warehouse_id = Column(Integer, ForeignKey("warehouses.id"), nullable=False)
    qty = Column(Float, nullable=False)
    status = Column(String, default="draft")  # draft | allocated | completed | cancelled
    created_at = Column(DateTime, default=datetime.utcnow)

    item = relationship("Item")
    warehouse = relationship("Warehouse")
    allocations = relationship("ProductionOrderAllocation", back_populates="order",
                               cascade="all, delete-orphan")
    outputs = relationship("BuildOutput", back_populates="production_order",
                           cascade="all, delete-orphan")


class ProductionOrderAllocation(Base):
    __tablename__ = "production_order_allocations"
    id = Column(Integer, primary_key=True)
    order_id = Column(Integer, ForeignKey("production_orders.id", ondelete="CASCADE"),
                      nullable=False, index=True)
    item_id = Column(Integer, ForeignKey("items.id"), nullable=False)
    warehouse_id = Column(Integer, ForeignKey("warehouses.id"), nullable=False)
    qty = Column(Float, nullable=False)
    allocated_at = Column(DateTime, default=datetime.utcnow)
    consumed_at = Column(DateTime, nullable=True)

    order = relationship("ProductionOrder", back_populates="allocations")
    item = relationship("Item")
    warehouse = relationship("Warehouse")


class BuildOutput(Base):
    __tablename__ = "build_outputs"
    id = Column(Integer, primary_key=True)
    production_order_id = Column(Integer, ForeignKey("production_orders.id", ondelete="CASCADE"),
                                 nullable=False, index=True)
    item_id = Column(Integer, ForeignKey("items.id"), nullable=False)
    serial_number = Column(String, default="")
    created_at = Column(DateTime, default=datetime.utcnow)

    production_order = relationship("ProductionOrder", back_populates="outputs")
    item = relationship("Item")


class ShopifyLocation(Base):
    __tablename__ = "shopify_locations"
    id = Column(Integer, primary_key=True)
    shopify_location_id = Column(String, unique=True, nullable=False)
    shopify_location_name = Column(String, default="")
    warehouse_id = Column(Integer, ForeignKey("warehouses.id"), nullable=True)
    last_synced_at = Column(DateTime, nullable=True)


class AppSetting(Base):
    __tablename__ = "app_settings"
    id = Column(Integer, primary_key=True)
    key = Column(String, unique=True, nullable=False, index=True)
    value = Column(Text, default="")  # strings only; parse at use site
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)
