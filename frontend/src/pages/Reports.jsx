import { useEffect, useState } from 'react'
import { api } from '../api.js'

const money = (n) => `$${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

const TABS = [
  { id: 'valuation', label: 'Valuation' },
  { id: 'sales', label: 'Sales' },
  { id: 'purchasing', label: 'Purchasing' },
  { id: 'activity', label: 'Part Activity' },
  { id: 'production', label: 'Production Cost' },
  { id: 'aging', label: 'Stock Aging' },
  { id: 'scorecard', label: 'Scorecard' },
]

export default function Reports() {
  const [tab, setTab] = useState('valuation')

  return (
    <div>
      <h1>Reports</h1>
      <p className="subtitle">Inventory, sales, purchasing, production and scorecards — all read-only, all exportable</p>

      <div className="toolbar">
        {TABS.map((t) => (
          <button key={t.id} className={`btn ${tab === t.id ? '' : 'secondary'}`} onClick={() => setTab(t.id)}>{t.label}</button>
        ))}
      </div>

      {tab === 'valuation' && <ValuationTab />}
      {tab === 'sales' && <SalesTab />}
      {tab === 'purchasing' && <PurchasingTab />}
      {tab === 'activity' && <PartActivityTab />}
      {tab === 'production' && <ProductionCostTab />}
      {tab === 'aging' && <StockAgingTab />}
      {tab === 'scorecard' && <ScorecardTab />}
    </div>
  )
}

function ValuationTab() {
  const [report, setReport] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    api.valuation().then(setReport).catch((e) => setError(e.message))
  }, [])

  function downloadCsv() {
    if (!report) return
    const header = 'SKU,Name,Qty,Unit Cost,Value\n'
    const body = report.lines.map((l) => [l.sku, `"${String(l.name).replaceAll('"', '""')}"`, l.qty, l.unit_cost, l.value].join(',')).join('\n')
    const blob = new Blob([header + body], { type: 'text/csv' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'stock-valuation.csv'
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <>
      {error && <div className="error">{error}</div>}
      <div className="toolbar">
        <button className="btn" onClick={downloadCsv} disabled={!report}>Download valuation CSV</button>
      </div>
      {!report ? <p className="muted">Loading…</p> : (
        <div className="panel" style={{ padding: 0, overflow: 'auto' }}>
          <table>
            <thead><tr><th>SKU</th><th>Name</th><th className="num">Qty</th><th className="num">Unit cost</th><th className="num">Value</th></tr></thead>
            <tbody>
              {report.lines.map((l) => (
                <tr key={l.sku}><td><strong>{l.sku}</strong></td><td>{l.name}</td><td className="num">{l.qty}</td><td className="num">{money(l.unit_cost)}</td><td className="num">{money(l.value)}</td></tr>
              ))}
            </tbody>
            <tfoot>
              <tr><td colSpan={4} style={{ textAlign: 'right', fontWeight: 700, borderTop: '2px solid var(--border)' }}>Grand total</td>
                <td className="num" style={{ fontWeight: 700, borderTop: '2px solid var(--border)' }}>{money(report.grand_total)}</td></tr>
            </tfoot>
          </table>
        </div>
      )}
    </>
  )
}

function SalesTab() {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [customerId, setCustomerId] = useState('')
  const [customers, setCustomers] = useState([])

  useEffect(() => { api.listCustomers().then(setCustomers).catch(() => {}) }, [])
  useEffect(() => {
    api.reportSales({ from_date: from, to_date: to, customer_id: customerId }).then(setData).catch((e) => setError(e.message))
  }, [from, to, customerId])

  return (
    <>
      <div className="toolbar">
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, margin: 0 }}><span className="muted">From</span><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, margin: 0 }}><span className="muted">To</span><input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
        <select value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
          <option value="">All customers</option>
          {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </div>
      {error && <div className="error">{error}</div>}
      {!data ? <p className="muted">Loading…</p> : (
        <>
          <div className="cards">
            <div className="card"><div className="label">Orders</div><div className="value">{data.order_count}</div></div>
            <div className="card"><div className="label">Total sales</div><div className="value">{money(data.total_sales)}</div></div>
            <div className="card"><div className="label">Avg order</div><div className="value">{money(data.avg_order_value)}</div></div>
          </div>
          <div className="two-panel">
            <div className="panel" style={{ padding: 0, flex: 1.4, overflow: 'auto' }}>
              <table>
                <thead><tr><th>SO #</th><th>Date</th><th>Customer</th><th>Status</th><th className="num">Lines</th><th className="num">Total</th></tr></thead>
                <tbody>
                  {data.orders.map((o) => (
                    <tr key={o.so_number}><td><strong>{o.so_number}</strong></td><td>{o.created_at ? new Date(o.created_at).toLocaleDateString() : ''}</td><td>{o.customer}</td><td><span className="badge gray">{o.status}</span></td><td className="num">{o.lines}</td><td className="num">{money(o.total)}</td></tr>
                  ))}
                  {data.orders.length === 0 && <tr><td colSpan={6} className="muted" style={{ padding: 20, textAlign: 'center' }}>No sales orders in range.</td></tr>}
                </tbody>
              </table>
            </div>
            <div className="panel" style={{ flex: 1 }}>
              <h2>Top customers</h2>
              <table><tbody>{data.top_customers.slice(0, 10).map((c) => <tr key={c.customer}><td>{c.customer}</td><td className="num">{c.orders} orders</td><td className="num">{money(c.sales)}</td></tr>)}</tbody></table>
              <h2 style={{ marginTop: 16 }}>Top parts</h2>
              <table><tbody>{data.top_parts.slice(0, 10).map((p) => <tr key={p.sku}><td>{p.sku}</td><td className="num">{p.qty} sold</td><td className="num">{money(p.sales)}</td></tr>)}</tbody></table>
            </div>
          </div>
        </>
      )}
    </>
  )
}

function PurchasingTab() {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [vendorId, setVendorId] = useState('')
  const [vendors, setVendors] = useState([])

  useEffect(() => { api.listVendors().then(setVendors).catch(() => {}) }, [])
  useEffect(() => {
    api.reportPurchasing({ from_date: from, to_date: to, vendor_id: vendorId }).then(setData).catch((e) => setError(e.message))
  }, [from, to, vendorId])

  return (
    <>
      <div className="toolbar">
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, margin: 0 }}><span className="muted">From</span><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, margin: 0 }}><span className="muted">To</span><input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
        <select value={vendorId} onChange={(e) => setVendorId(e.target.value)}>
          <option value="">All vendors</option>
          {vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
        </select>
      </div>
      {error && <div className="error">{error}</div>}
      {!data ? <p className="muted">Loading…</p> : (
        <>
          <div className="cards">
            <div className="card"><div className="label">POs</div><div className="value">{data.order_count}</div></div>
            <div className="card"><div className="label">Total spend</div><div className="value">{money(data.total_spend)}</div></div>
            <div className="card"><div className="label">Avg PO</div><div className="value">{money(data.avg_po_value)}</div></div>
          </div>
          <div className="two-panel">
            <div className="panel" style={{ padding: 0, flex: 1.4, overflow: 'auto' }}>
              <table>
                <thead><tr><th>PO #</th><th>Date</th><th>Vendor</th><th>Status</th><th className="num">Lines</th><th className="num">Total</th></tr></thead>
                <tbody>
                  {data.orders.map((o) => (
                    <tr key={o.po_number}><td><strong>{o.po_number}</strong></td><td>{o.created_at ? new Date(o.created_at).toLocaleDateString() : ''}</td><td>{o.vendor}</td><td><span className="badge gray">{o.status}</span></td><td className="num">{o.lines}</td><td className="num">{money(o.total)}</td></tr>
                  ))}
                  {data.orders.length === 0 && <tr><td colSpan={6} className="muted" style={{ padding: 20, textAlign: 'center' }}>No purchase orders in range.</td></tr>}
                </tbody>
              </table>
            </div>
            <div className="panel" style={{ flex: 1 }}>
              <h2>Top vendors</h2>
              <table><tbody>{data.top_vendors.slice(0, 10).map((v) => <tr key={v.vendor}><td>{v.vendor}</td><td className="num">{v.orders} POs</td><td className="num">{money(v.spend)}</td></tr>)}</tbody></table>
              <h2 style={{ marginTop: 16 }}>Top purchased parts</h2>
              <table><tbody>{data.top_parts.slice(0, 10).map((p) => <tr key={p.sku}><td>{p.sku}</td><td className="num">{p.qty} ordered</td><td className="num">{money(p.spend)}</td></tr>)}</tbody></table>
            </div>
          </div>
        </>
      )}
    </>
  )
}

function PartActivityTab() {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')

  useEffect(() => {
    api.reportPartActivity({ from_date: from, to_date: to }).then(setData).catch((e) => setError(e.message))
  }, [from, to])

  return (
    <>
      <div className="toolbar">
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, margin: 0 }}><span className="muted">From</span><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, margin: 0 }}><span className="muted">To</span><input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
      </div>
      {error && <div className="error">{error}</div>}
      {!data ? <p className="muted">Loading…</p> : (
        <div className="panel" style={{ padding: 0, overflow: 'auto' }}>
          <table>
            <thead><tr><th>SKU</th><th>Name</th><th className="num">Qty in</th><th className="num">Qty out</th><th className="num">Net</th><th className="num">Txns</th></tr></thead>
            <tbody>
              {data.rows.map((r) => (
                <tr key={r.item_id}><td><strong>{r.sku}</strong></td><td>{r.name}</td><td className="num">{r.qty_in}</td><td className="num">{r.qty_out}</td><td className="num" style={r.net < 0 ? { color: 'var(--red)' } : undefined}>{r.net > 0 ? `+${r.net}` : r.net}</td><td className="num">{r.txn_count}</td></tr>
              ))}
              {data.rows.length === 0 && <tr><td colSpan={6} className="muted" style={{ padding: 20, textAlign: 'center' }}>No transactions in range.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}

function ProductionCostTab() {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => { api.reportProductionCost().then(setData).catch((e) => setError(e.message)) }, [])

  return (
    <>
      {error && <div className="error">{error}</div>}
      {!data ? <p className="muted">Loading…</p> : (
        <div className="panel" style={{ padding: 0, overflow: 'auto' }}>
          <table>
            <thead><tr><th>SKU</th><th>Assembly</th><th className="num">Parts $</th><th className="num">Labor hrs</th><th className="num">Labor $</th><th className="num">Total cost</th><th className="num">Price</th><th className="num">Margin</th></tr></thead>
            <tbody>
              {data.rows.map((r) => (
                <tr key={r.sku}><td><strong>{r.sku}</strong></td><td>{r.name}</td><td className="num">{money(r.parts_cost)}</td><td className="num">{r.labor_hours}</td><td className="num">{money(r.labor_cost)}</td><td className="num">{money(r.total_cost)}</td><td className="num">{money(r.unit_price)}</td><td className="num" style={r.margin < 0 ? { color: 'var(--red)' } : { color: 'var(--green)' }}>{money(r.margin)}</td></tr>
              ))}
              {data.rows.length === 0 && <tr><td colSpan={8} className="muted" style={{ padding: 20, textAlign: 'center' }}>No assemblies with BOMs yet.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}

function StockAgingTab() {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => { api.reportStockAging().then(setData).catch((e) => setError(e.message)) }, [])

  return (
    <>
      {error && <div className="error">{error}</div>}
      {!data ? <p className="muted">Loading…</p> : (
        <>
          <div className="cards">
            {Object.entries(data.buckets).map(([k, v]) => (
              <div className="card" key={k}><div className="label">{k}d</div><div className="value">{money(v)}</div></div>
            ))}
          </div>
          <div className="panel" style={{ padding: 0, overflow: 'auto' }}>
            <table>
              <thead><tr><th>SKU</th><th>Name</th><th>Warehouse</th><th className="num">Qty</th><th className="num">Value</th><th className="num">Age (days)</th><th>Bucket</th></tr></thead>
              <tbody>
                {data.rows.map((r, i) => (
                  <tr key={i}><td><strong>{r.sku}</strong></td><td>{r.name}</td><td>{r.warehouse_code}</td><td className="num">{r.qty}</td><td className="num">{money(r.value)}</td><td className="num">{r.age_days}</td><td>{r.bucket}</td></tr>
                ))}
                {data.rows.length === 0 && <tr><td colSpan={7} className="muted" style={{ padding: 20, textAlign: 'center' }}>No stock on hand.</td></tr>}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  )
}

function ScorecardTab() {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => { api.reportScorecard().then(setData).catch((e) => setError(e.message)) }, [])

  return (
    <>
      {error && <div className="error">{error}</div>}
      {!data ? <p className="muted">Loading…</p> : (
        <div className="panel" style={{ padding: 0, overflow: 'auto' }}>
          <table>
            <thead><tr><th>Name</th><th>Type</th><th className="num">Orders</th><th className="num">Spend</th><th className="num">Avg</th></tr></thead>
            <tbody>
              {data.rows.map((r, i) => (
                <tr key={i}><td><strong>{r.name}</strong></td><td><span className="badge gray">{r.type}</span></td><td className="num">{r.orders}</td><td className="num">{money(r.spend)}</td><td className="num">{money(r.avg_order)}</td></tr>
              ))}
              {data.rows.length === 0 && <tr><td colSpan={5} className="muted" style={{ padding: 20, textAlign: 'center' }}>No data yet.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}
