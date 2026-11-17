import { useEffect, useState } from 'react'
import { api } from '../api.js'

const money = (n) => `$${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

export default function Reports() {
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
    <div>
      <h1>Reports</h1>
      <p className="subtitle">Inventory valuation (qty on hand × unit cost) with CSV export</p>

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
    </div>
  )
}
