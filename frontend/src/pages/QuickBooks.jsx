import { api } from '../api.js'

const LINKS = [
  { url: api.qbItemsUrl(), label: 'Items', desc: 'Products, costs, prices, reorder points, preferred vendors — for QB item-list import.' },
  { url: api.qbVendorsUrl(), label: 'Vendors', desc: 'Vendor names and addresses for QB vendor-list import.' },
  { url: api.qbCustomersUrl(), label: 'Customers', desc: 'Customer names and addresses for QB customer-list import.' },
  { url: api.qbOpenPOsUrl(), label: 'Open purchase orders', desc: 'Reference list of open POs for manual bill entry (QB does not import these directly).' },
  { url: api.qbOpenSOsUrl(), label: 'Open sales orders', desc: 'Reference list of open SOs for manual invoice entry.' },
]

export default function QuickBooks() {
  return (
    <div>
      <h1>QuickBooks Export</h1>
      <p className="subtitle">Phase 0: CSV files for manual import into QuickBooks — no live connection, no OAuth, nothing breaks if your QB setup changes</p>

      <div className="panel">
        <h2>How to use (QuickBooks Desktop or Online)</h2>
        <ol className="muted" style={{ marginTop: 0, paddingLeft: 18 }}>
          <li>Download the CSV for the list you want (Items, Vendors, or Customers).</li>
          <li>In QuickBooks: <strong>File → Utilities → Import → Excel Files</strong> (Desktop) or <strong>Settings → Import Data</strong> (Online), pick the CSV, and map the columns — ours already align with QB's expected column names.</li>
          <li>Items: map <em>Item Name, Type, Cost, Sales Price, Quantity On Hand, Reorder Point, Preferred Vendor, Unit of Measure, Barcode, Category</em>. The COGS / Income / Asset account columns default to standard names — change them in the wizard if your chart of accounts differs.</li>
          <li>Vendors / Customers: map <em>Name, Company, contact, address, phone, email</em>. Leave Terms blank and set them in QB if you use per-customer terms.</li>
          <li>Open POs / SOs: not importable — use them as a reference to key in bills and invoices, or paste them into an Excel template your accountant likes.</li>
          <li>Stock valuation: the Reports page already exports a value CSV for balance-sheet entry.</li>
        </ol>
        <p className="muted" style={{ marginBottom: 0 }}>A live two-way sync is deliberately a separate project — see <code>docs/QUICKBOOKS-SCOPE.md</code> in the repository.</p>
      </div>

      <div className="panel">
        <h2>Downloads</h2>
        {LINKS.map((l) => (
          <div key={l.url} className="qb-link">
            <div>
              <div><strong>{l.label}</strong></div>
              <div className="muted" style={{ fontSize: 13 }}>{l.desc}</div>
            </div>
            <a className="btn" href={l.url} download>Download CSV</a>
          </div>
        ))}
      </div>
    </div>
  )
}
