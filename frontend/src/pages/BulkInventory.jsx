import { useEffect, useState } from 'react'
import { api } from '../api.js'

const COVID = 'BULK'

export default function BulkInventory() {
  const [mode, setMode] = useState('set')
  const [raw, setRaw] = useState('')
  const [current, setCurrent] = useState({}) // { "sku|wh": qty }
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [applying, setApplying] = useState(false)

  async function refreshCurrent() {
    try {
      const rows = await api.bulkCurrent()
      const map = {}
      for (const r of rows) map[`${r.sku}|${r.warehouse_code}`] = r.current_qty
      setCurrent(map)
    } catch (e) { setError(e.message) }
  }

  useEffect(() => { refreshCurrent() }, [])

  const parsed = (() => {
    const out = []
    for (const line of raw.split('\n')) {
      const trimmed = line.trim()
      if (!trimmed || trimmed.startsWith('#')) continue
      const parts = trimmed.split(',').map((p) => p.trim())
      if (parts.length < 2) continue
      const [sku, warehouse, value] = parts
      if (!sku || !warehouse) continue
      const qty = Number(value ?? 0)
      if (!Number.isFinite(qty)) continue
      const key = `${sku}|${warehouse}`
      const cur = current[key] ?? 0
      if (mode === 'set') out.push({ sku, warehouse, current: cur, new_qty: qty, delta: qty - cur })
      else out.push({ sku, warehouse, current: cur, delta: qty })
    }
    return out
  })()

  async function apply() {
    setApplying(true)
    setError('')
    try {
      const payload = {
        mode,
        lines: parsed.map((p) => ({
          sku: p.sku,
          warehouse_code: p.warehouse,
          ...(mode === 'set' ? { new_qty: p.new_qty } : { delta_qty: p.delta }),
          reason_code: p.delta < 0 ? 'COUNT_ERROR' : '',
        })),
        reference: `${COVID}-${new Date().toISOString().slice(0, 10)}`,
        default_reason_code: 'COUNT_ERROR',
      }
      const result = await api.bulkAdjust(payload)
      setNotice(`Applied ${result.applied} line(s). Your ledger is updated.`)
      setRaw('')
      await refreshCurrent()
    } catch (e) { setError(e.message) }
    finally { setApplying(false) }
  }

  function downloadTemplate() {
    const header = 'sku,warehouse_code,on_hand\n'
    const body = Object.entries(current).map(([k, v]) => {
      const [sku, wh] = k.split('|')
      return `${sku},${wh},${v}`
    }).join('\n')
    const blob = new Blob([header + body], { type: 'text/csv' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'inventory-load-template.csv'
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div>
      <h1>Bulk Inventory Load / Correction</h1>
      <p className="subtitle">Paste a count sheet (CSV: sku, warehouse_code, on_hand or delta) — preview every change before applying. Applies to all warehouses at once, writes to the ledger, refuses anything that would take stock below reserved qty.</p>

      <div className="toolbar">
        <button className={`btn ${mode === 'set' ? '' : 'secondary'}`} onClick={() => setMode('set')}>Set on-hand (count sheet)</button>
        <button className={`btn ${mode === 'delta' ? '' : 'secondary'}`} onClick={() => setMode('delta')}>Add / remove (delta)</button>
        <button className="btn secondary" onClick={downloadTemplate}>Download template CSV</button>
      </div>

      {error && <div className="error">{error}</div>}
      {notice && <div className="notice" onClick={() => setNotice('')}>{notice} (click to dismiss)</div>}

      <div className="panel">
        <h2>{mode === 'set' ? 'Paste count sheet' : 'Paste deltas'}</h2>
        <p className="muted" style={{ marginTop: 0 }}>
          Format: <code>SKU,WAREHOUSE,{'On Hand'}</code> or <code>SKU,WAREHOUSE,delta</code>. Lines that start with # are ignored. Negative deltas require a reason (defaults to COUNT_ERROR).
        </p>
        <textarea rows={10} style={{ width: '100%', fontFamily: 'monospace' }} value={raw} onChange={(e) => setRaw(e.target.value)} placeholder="20-3001,MAIN,12\n20-3002,MAIN,7\n# 20-1001,MAIN,3" />
      </div>

      {parsed.length > 0 && (
        <div className="panel" style={{ padding: 0 }}>
          <table>
            <thead><tr><th>SKU</th><th>Warehouse</th><th className="num">Current</th><th className="num">{mode === 'set' ? 'New on-hand' : 'Delta'}</th><th className="num">Change</th></tr></thead>
            <tbody>
              {parsed.map((p, i) => (
                <tr key={i} className={p.delta < 0 ? 'low' : ''}>
                  <td>{p.sku}</td>
                  <td>{p.warehouse}</td>
                  <td className="num">{p.current}</td>
                  <td className="num">{mode === 'set' ? p.new_qty : p.delta}</td>
                  <td className="num" style={{ color: p.delta < 0 ? 'var(--red)' : 'var(--green)' }}>{p.delta >= 0 ? `+${p.delta}` : p.delta}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="btn-row" style={{ padding: 12 }}>
            <button className="btn" disabled={applying} onClick={apply}>{applying ? 'Applying…' : `Apply ${parsed.length} line(s)`}</button>
          </div>
        </div>
      )}
    </div>
  )
}
