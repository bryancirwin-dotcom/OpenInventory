from datetime import datetime
from typing import Optional, List
from pydantic import BaseModel, ConfigDict


class SuggestSkuIn(BaseModel):
    prefix: str = ""
    supersede_sku: Optional[str] = None


class ItemIn(BaseModel):
    sku: str
    name: str
    description: str = ""
    item_type: str = "stock"
    category: str = ""
    unit: str = "ea"
    barcode: str = ""
    unit_cost: float = 0.0
    unit_price: float = 0.0
    reorder_level: float = 0.0
    max_qty: float = 0.0
    is_active: bool = True
    superseded_by: Optional[int] = None
    trackable: bool = False
    source_vendor: str = ""       # vendor / manufacturer / supplier name
    primary_vendor_id: Optional[int] = None
    secondary_vendor_id: Optional[int] = None


class ItemPatchIn(BaseModel):
    unit_cost: Optional[float] = None
    unit_price: Optional[float] = None
    reorder_level: Optional[float] = None
    max_qty: Optional[float] = None
    is_active: Optional[bool] = None
    superseded_by: Optional[int] = None  # -1 clears
    trackable: Optional[bool] = None
    source_vendor: Optional[str] = None
    primary_vendor_id: Optional[int] = None
    secondary_vendor_id: Optional[int] = None


class ItemOut(ItemIn):
    model_config = ConfigDict(from_attributes=True)
    id: int
    total_qty: float = 0.0
    superseded_by_sku: Optional[str] = None
    has_photo: bool = False
    photo_size: int = 0
    source: str = "manual"
    vendor_name: str = ""
    primary_vendor_name: Optional[str] = None
    secondary_vendor_name: Optional[str] = None



class WarehouseIn(BaseModel):
    code: str
    name: str


class WarehouseOut(WarehouseIn):
    model_config = ConfigDict(from_attributes=True)
    id: int


class StockAdjustIn(BaseModel):
    item_id: int
    warehouse_id: int
    qty: float  # signed
    reference: str = ""
    note: str = ""
    reason_code: str = ""


class BulkAdjustLineIn(BaseModel):
    sku: str
    warehouse_code: str
    new_qty: float = 0.0          # mode == "set"
    delta_qty: float | None = None  # mode == "delta"
    note: str = ""
    reason_code: str = ""


class BulkAdjustIn(BaseModel):
    lines: list[BulkAdjustLineIn]
    mode: str = "set"               # "set" = absolute on-hand, "delta" = signed adjustment
    reference: str = "BULK"
    default_reason_code: str = "COUNT_ERROR"  # used for negative adjustments when line has no reason


class StockTransferIn(BaseModel):
    item_id: int
    from_warehouse_id: int
    to_warehouse_id: int
    qty: float  # positive
    note: str = ""
    reason_code: str = ""


class TransactionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    item_id: int
    warehouse_id: int
    qty: float
    type: str
    reference: str
    note: str
    reason_code: str = ""
    created_at: datetime
    sku: Optional[str] = None
    item_name: Optional[str] = None
    warehouse_code: Optional[str] = None


class VendorIn(BaseModel):
    name: str
    contact: str = ""
    email: str = ""
    phone: str = ""
    address: str = ""
    website: str = ""


class VendorContactImportIn(BaseModel):
    website: str


class VendorWebsiteIn(BaseModel):
    website: str = ""


class VendorContactImportOut(BaseModel):
    contact: str = ""
    email: str = ""
    phone: str = ""
    address: str = ""
    pages_checked: int = 0


class VendorOut(VendorIn):
    model_config = ConfigDict(from_attributes=True)
    id: int


class CustomerIn(BaseModel):
    name: str
    contact: str = ""
    email: str = ""
    phone: str = ""
    address: str = ""


class CustomerOut(CustomerIn):
    model_config = ConfigDict(from_attributes=True)
    id: int


class VendorPriceBreakIn(BaseModel):
    min_qty: float
    unit_cost: float


class VendorPartIn(BaseModel):
    item_id: int
    vendor_part_number: str = ""
    unit_cost: float = 0.0
    lead_time_days: int = 0
    is_preferred: bool = False
    pack_quantity: float = 1.0
    price_breaks: List[VendorPriceBreakIn] = []


class VendorPartOut(VendorPartIn):
    id: int
    vendor_id: int
    sku: Optional[str] = None
    name: Optional[str] = None
    unit: str = "ea"
    price_breaks: List[VendorPriceBreakIn] = []


class POLineIn(BaseModel):
    item_id: int
    qty_ordered: float
    unit_cost: float = 0.0


class POIn(BaseModel):
    vendor_id: int
    job_number: str = ""
    note: str = ""
    ship_to_address: str = ""
    terms: str = "Net 30"
    required_date: str = ""
    promised_date: str = ""
    lines: List[POLineIn]


class POUpdateIn(BaseModel):
    job_number: Optional[str] = None
    note: Optional[str] = None
    ship_to_address: Optional[str] = None
    terms: Optional[str] = None
    required_date: Optional[str] = None
    promised_date: Optional[str] = None
    vendor_id: Optional[int] = None
    lines: Optional[List[POLineIn]] = None


class POReceiveIn(BaseModel):
    warehouse_id: int
    # optional partial receipt: {line_id: qty}; if omitted, receive all outstanding
    receipts: Optional[dict[int, float]] = None


class POLineOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    item_id: int
    sku: Optional[str] = None
    item_name: Optional[str] = None
    qty_ordered: float
    qty_received: float
    unit_cost: float


class PORevisionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    changed_at: datetime
    summary: str


class POChangeLineIn(BaseModel):
    """Desired resulting qty/unit cost for an item on the PO."""
    item_id: int
    qty_after: float
    cost_after: float


class POChangeOrderIn(BaseModel):
    reason: str
    note: str = ""
    lines: List[POChangeLineIn]


class POChangeLineOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    item_id: int
    sku: Optional[str] = None
    item_name: Optional[str] = None
    action: str
    qty_before: float
    qty_after: float
    cost_before: float
    cost_after: float


class POChangeOrderOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    po_id: int
    change_number: str
    reason: str
    note: str
    status: str
    total_before: float
    total_after: float
    total_delta: float
    created_at: datetime
    decided_at: Optional[datetime] = None
    lines: List[POChangeLineOut] = []


class POOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    po_number: str
    job_number: str = ""
    vendor_id: int
    vendor_name: Optional[str] = None
    status: str
    note: str
    ship_to_address: str = ""
    terms: str = "Net 30"
    required_date: str = ""
    promised_date: str = ""
    created_at: datetime
    lines: List[POLineOut] = []
    total: float = 0.0
    revisions: List[PORevisionOut] = []
    change_orders: List[POChangeOrderOut] = []


class RFQLineIn(BaseModel):
    item_id: int
    qty_requested: float
    target_price: float = 0.0
    quoted_price: Optional[float] = None
    lead_time_days: int = 0
    vendor_part_number: str = ""
    note: str = ""


class RFQIn(BaseModel):
    vendor_id: int
    note: str = ""
    due_date: str = ""
    lines: List[RFQLineIn]


class RFQUpdateIn(BaseModel):
    vendor_id: Optional[int] = None
    note: Optional[str] = None
    due_date: Optional[str] = None
    status: Optional[str] = None
    lines: Optional[List[RFQLineIn]] = None


class RFQLineOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    item_id: int
    sku: Optional[str] = None
    item_name: Optional[str] = None
    unit: str = "ea"
    qty_requested: float
    target_price: float
    quoted_price: Optional[float] = None
    lead_time_days: int
    vendor_part_number: str
    note: str


class RFQOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    rfq_number: str
    vendor_id: int
    vendor_name: Optional[str] = None
    status: str
    note: str
    due_date: str = ""
    created_at: datetime
    sent_at: Optional[datetime] = None
    responded_at: Optional[datetime] = None
    lines: List[RFQLineOut] = []


class SOLineIn(BaseModel):
    item_id: int
    qty_ordered: float
    unit_price: float = 0.0


class SOUpdateIn(BaseModel):
    note: Optional[str] = None
    customer_id: Optional[int] = None
    lines: Optional[List[SOLineIn]] = None


class SOIn(BaseModel):
    customer_id: int
    note: str = ""
    lines: List[SOLineIn]


class SOShipIn(BaseModel):
    warehouse_id: int
    shipments: Optional[dict[int, float]] = None


class SOLineOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    item_id: int
    sku: Optional[str] = None
    item_name: Optional[str] = None
    qty_ordered: float
    qty_shipped: float
    unit_price: float


class SORevisionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    changed_at: datetime
    summary: str


class SOOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    so_number: str
    customer_id: int
    customer_name: Optional[str] = None
    status: str
    note: str
    created_at: datetime
    lines: List[SOLineOut] = []
    total: float = 0.0
    revisions: List[SORevisionOut] = []


class BOMLineIn(BaseModel):
    component_id: int
    qty: float
    labor_hours: float = 0.0
    labor_cost: float = 0.0


class BOMSetIn(BaseModel):
    lines: List[BOMLineIn]


class ProductionOrderCompleteIn(BaseModel):
    serials: Optional[List[str]] = None


class ProductionOrderIn(BaseModel):
    item_id: int
    warehouse_id: int
    qty: float


class ProductionOrderOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    prod_number: str
    item_id: int
    item_name: Optional[str] = None
    warehouse_id: int
    warehouse_code: Optional[str] = None
    qty: float
    status: str
    created_at: datetime
