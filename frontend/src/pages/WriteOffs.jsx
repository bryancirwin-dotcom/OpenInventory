import { useEffect, useState } from 'react'
import { api } from '../api.js'
import { useSortable, SortTh } from '../components/sortable.jsx'

const COMMON_REASONS = ['', 'OTHER', 'DAMAGE', 'THEFT', 'EXPIRED', 'SHRINKAGE', 'SCRAP', 'RECALL', 'COUNT_ERROR', 'PRODUCTION_SCRAP']

export default function WriteOffs() {
  const [rows, setRows] = useState([])
  const [summary, setSummary] = useState([])
  const [totalQty, setTotalQty] = useState(0)
  const [totalValue, setTotalValue] = useState(0)
  const [fromDate, setFromDate] = useState('')
  const [toDate, setToDate] = useState('')
  const [reasonCode, setReasonCode] = useState('')
  const [error, setError] = useState('')
  const sort = useSortable('created_at', 'desc')

  async function refresh() {
    try {
      const d = await api.writeoffs({ from_date: fromDate, to_date: toDate, reason_code: reasonCode })
      setRows(d.rows)
      setSummary(d.summary)
      setTotalQty(d.total_qty)
      setTotalValue(d.total_value)
      setError('')
    } catch (e) { setError(e.message) }
  }

  useEffect(() => { refresh() }, [fromDate, toDate, reasonCode])

  function downloadCsv() {
    const header = 'Date,SKU,Item,Warehouse,Qty,Unit Cost,Value,Reason,Reference,Note\n'
    const body = sort.sort(rows).map((r) =>
      [r.created_at, r.sku, `"${String(r.item_name).replaceAll('"', '""')}"`, r.warehouse_code, r.qty, r.unit_cost, r.value, r.reason_code || '', r.reference, `"${String(r.note).replaceAll('"', '""')}"`].join(',')).join('\n')
    const blob = new Blob([header + body], { type: 'text/csv' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'writeoffs.csv'
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div>
      <h1>Write-offs</h1>
      <p className="subtitle">Stock removed from inventory, grouped by reason — damage, theft, scrap, expiry, etc.</p>

      <div className="toolbar">
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, margin: 0 }}>
          <span className="muted">From</span>
          <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
        </label>
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, margin: 0 }}>
          <span className="muted">To</span>
          <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} />
        </label>
        <select value={reasonCode} onChange={(e) => setReasonCode(e.target.value)}>
          <option value="">All reasons</option>
          {COMMON_REASONS.filter(Boolean).map((r) => <option key={r} value={r}>{r}</option>)}
        </select>
        <button className="btn secondary" onClick={downloadCsv}>Download CSV</button>
      </div>

      {error && <div className="error">{error}</div>}

      <div className="cards">
        <div className="card"><div className="label">Write-off events</div><div className="value">{rows.length}</div></div>
        <div className="card"><div className="label">Units written off</div><div className="value">{totalQty}</div></div>
        <div className="card"><div className="label">Estimated value</div><div className="value">${totalValue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div></div>
      </div>

      <div className="panel">
        <h2>By reason</h2>
        {summary.length === 0 ? <p className="muted">No write-offs recorded.</p> : (
          <table>
            <thead><tr><th>Reason</th><th className="num">Count</th><th className="num">Qty</th><th className="num">Value</th></tr></thead>
            <tbody>
              {summary.sort((a, b) => b.total_value - a.total_value).map((s) => (
                <tr key={s.reason_code}><td><strong>{s.reason_code || '(none)'}</strong></td><td className="num">{s.count}</td><td className="num">{s.total_qty}</td><td className="num">${Number(s.total_value).toFixed(2)}</td></tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="panel" style={{ padding: 0 }}>
        <table>
          <thead><tr>
            <SortTh label="When" col="created_at" sort={sort} />
            <SortTh label="SKU" col="sku" sort={sort} />
            <SortTh label="Item" col="item_name" sort={sort} />
            <SortTh label="Qty" col="qty" sort={sort} align="right" />
            <SortTh label="Value" col="value" sort={sort} align="right" />
            <SortTh label="Reason" col="reason_code" sort={sort} />
            <SortTh label="Reference" col="reference" sort={sort} />
            <th>Note</th>
          </tr></thead>
          <tbody>
            {sort.sort(rows).map((r) => (
              <tr key={r.id}>
                <td>{r.created_at ? new Date(r.created_at).toLocaleString() : ''}</td>
                <td>{r.sku}</td>
                <td>{r.item_name}</td>
                <td className="num">{r.qty}</td>
                <td className="num">${Number(r.value).toFixed(2)}</td>
                <td>{r.reason_code || <span className="muted">—</span>}</td>
                <td>{r.reference}</td>
                <td className="muted">{r.note}</td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={8} className="muted" style={{ padding: 20, textAlign: 'center' }}>No write-off events in this range.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  )
}
