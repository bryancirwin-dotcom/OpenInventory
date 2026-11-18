import { useEffect, useState } from 'react'
import { api } from '../api.js'
import { useSortable, SortTh } from '../components/sortable.jsx'

export default function MRP({ onNavigate }) {
  const [rows, setRows] = useState(null)
  const [error, setError] = useState('')
  const [shortagesOnly, setShortagesOnly] = useState(true)
  const sort = useSortable('sku')

  useEffect(() => {
    api.mrpRequirements().then(setRows).catch((e) => setError(e.message))
  }, [])

  function exportCsv() {
    const header = 'SKU,Name,Unit,Demand,On Hand,Open PO,Net Shortage,Drivers\n'
    const body = (rows ?? []).map((r) =>
      [r.sku, `"${String(r.name).replaceAll('"', '""')}"`, r.unit, r.demand, r.on_hand, r.open_po,
       r.shortage, `"${r.drivers.join('; ').replaceAll('"', '""')}"`].join(',')).join('\n')
    const blob = new Blob([header + body], { type: 'text/csv' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'mrp-requirements.csv'
    a.click()
    URL.revokeObjectURL(url)
  }

  if (error) return <div className="error">Failed to load MRP report: {error}</div>
  if (!rows) return <p className="muted">Exploding bills of materials…</p>

  const shown = rows.filter((r) => !shortagesOnly || r.shortage > 0)
  const shortages = rows.filter((r) => r.shortage > 0)
  const shortAssembly = shortages.filter((r) => r.is_assembly).length

  return (
    <div>
      <h1>MRP — Requirements</h1>
      <p className="subtitle">Demand exploded from open sales orders and draft production orders through the BOMs, netted against stock and open POs</p>

      <div className="cards">
        <div className="card"><div className="label">Lines demanded</div><div className="value">{rows.length}</div></div>
        <div className="card"><div className="label">Lines short</div><div className={`value ${shortages.length ? 'warn' : ''}`}>{shortages.length}</div></div>
        <div className="card"><div className="label">Assemblies short</div><div className={`value ${shortAssembly ? 'warn' : ''}`}>{shortAssembly}</div></div>
        <div className="card"><div className="label">Units short (total)</div><div className={`value ${shortages.length ? 'warn' : ''}`}>{shortages.reduce((a, r) => a + Math.max(0, r.shortage), 0).toLocaleString()}</div></div>
      </div>

      <div className="toolbar">
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, margin: 0 }}>
          <input type="checkbox" checked={shortagesOnly} onChange={(e) => setShortagesOnly(e.target.checked)} /> Shortages only
        </label>
        <button className="btn secondary" onClick={exportCsv} disabled={!rows.length}>Export CSV</button>
      </div>

      {rows.length === 0 ? (
        <div className="panel">
          <h2>No open demand</h2>
          <p className="muted" style={{ marginBottom: 0 }}>MRP covers open sales orders (confirmed/draft) and draft production orders. Add demand in those screens and the requirements appear here.</p>
        </div>
      ) : (
        <div className="panel" style={{ padding: 0, overflow: 'auto' }}>
          <table>
            <thead><tr>
              <SortTh label="SKU" col="sku" sort={sort} />
              <SortTh label="Component" col="name" sort={sort} />
              <SortTh label="Demand" col="demand" sort={sort} align="right" />
              <SortTh label="On hand" col="on_hand" sort={sort} align="right" />
              <SortTh label="Open PO" col="open_po" sort={sort} align="right" />
              <SortTh label="Net shortage" col="shortage" sort={sort} align="right" />
              <th>Drivers</th>
            </tr></thead>
            <tbody>
              {sort.sort(shown).map((r) => (
                <tr key={r.item_id} className={r.shortage > 0 ? 'low' : ''}>
                  <td>
                    <button className="linklike" onClick={() => onNavigate?.('partDetail', r.item_id)}>{r.sku}</button>
                    {r.is_assembly && <span className="badge gray" style={{ marginLeft: 6 }}>assembly</span>}
                  </td>
                  <td>{r.name}</td>
                  <td className="num">{r.demand}</td>
                  <td className="num">{r.on_hand}</td>
                  <td className="num">{r.open_po}</td>
                  <td className="num" style={r.shortage > 0 ? { color: 'var(--red)', fontWeight: 700 } : undefined}>
                    {r.shortage > 0 ? `${r.shortage}` : '—'}
                  </td>
                  <td className="muted" style={{ fontSize: 11, maxWidth: 280 }}>{r.drivers.join(' · ')}</td>
                </tr>
              ))}
              {shown.length === 0 && <tr><td colSpan={7} className="muted" style={{ padding: 20, textAlign: 'center' }}>Everything is covered by stock and open POs. 🎉</td></tr>}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
