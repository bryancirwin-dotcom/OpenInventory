import { useEffect, useMemo, useState } from 'react'
import { api } from '../api.js'
import { useSortable, SortTh } from '../components/sortable.jsx'

const money = (n) => `$${Number(n || 0).toFixed(2)}`

export default function Suggestions({ onNavigate }) {
  const [rows, setRows] = useState(null)
  const [vendors, setVendors] = useState([])
  const [selected, setSelected] = useState({})
  const [qty, setQty] = useState({})
  const [vendorSel, setVendorSel] = useState({})
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const sort = useSortable('sku')

  async function refresh() {
    try {
      const [s, v] = await Promise.all([api.listSuggestions(), api.listVendors()])
      setRows(s)
      setVendors(v)
      const sel = {}, q = {}, vs = {}
      for (const r of s) {
        sel[r.item_id] = true
        q[r.item_id] = String(r.suggested_qty)
        vs[r.item_id] = r.vendor_id ?? ''
      }
      setSelected(sel)
      setQty(q)
      setVendorSel(vs)
      setError('')
    } catch (e) {
      setError(e.message)
    }
  }

  useEffect(() => { refresh() }, [])

  const selectedRows = useMemo(
    () => (rows ?? []).filter((r) => selected[r.item_id]),
    [rows, selected]
  )
  const selectedQty = (id) => Math.max(0, Number(qty[id] || 0))
  const allReady = selectedRows.length > 0 && selectedRows.every((r) => vendorSel[r.item_id] && selectedQty(r.item_id) > 0)

  async function createPOs() {
    if (!allReady) {
      setError('Every selected line needs a vendor and a quantity greater than zero.')
      return
    }
    setBusy(true)
    setError('')
    const groups = new Map()
    for (const r of selectedRows) {
      const vid = Number(vendorSel[r.item_id])
      if (!groups.has(vid)) groups.set(vid, [])
      groups.get(vid).push({ item_id: r.item_id, qty_ordered: selectedQty(r.item_id), unit_cost: r.unit_cost })
    }
    const created = []
    const failures = []
    for (const [vendorId, lines] of groups) {
      try {
        const po = await api.createPO({ vendor_id: vendorId, note: 'Auto-purchasing: reorder shortage', terms: 'Net 30', lines })
        created.push(po.po_number)
      } catch (e) {
        failures.push(`vendor #${vendorId}: ${e.message}`)
      }
    }
    setBusy(false)
    setNotice(created.length
      ? `Created ${created.length} purchase order(s): ${created.join(', ')}${failures.length ? ` · failures: ${failures.join('; ')}` : ''}`
      : `No POs created. ${failures.join('; ')}`)
    refresh()
  }

  if (error && !rows) return <div className="error">Failed to load suggestions: {error}</div>
  if (!rows) return <p className="muted">Loading suggestions…</p>

  return (
    <div>
      <h1>Purchase Suggestions</h1>
      <p className="subtitle">Items below their reorder level, net of what's already on open POs — creates one PO per vendor</p>

      {error && <div className="error">{error}</div>}
      {notice && <div className="notice" onClick={() => setNotice('')}>{notice} (click to dismiss)</div>}

      {rows.length === 0 ? (
        <div className="panel">
          <h2>Nothing to order right now</h2>
          <p className="muted" style={{ marginBottom: 0 }}>
            No active items are below their reorder level (net of open POs). If you expected suggestions, set a
            reorder level on the item first — Items → Edit → Reorder level. Items with zero reorder level are never
            suggested.
          </p>
        </div>
      ) : (
        <>
          <div className="toolbar">
            <span className="muted">{selectedRows.length} of {rows.length} selected</span>
            <button className="btn" disabled={!allReady || busy} onClick={createPOs}>
              {busy ? 'Creating…' : `Create PO(s) for ${selectedRows.length} item(s)`}
            </button>
            <button className="btn secondary" onClick={() => setSelected(Object.fromEntries(rows.map((r) => [r.item_id, true])))}>Select all</button>
            <button className="btn secondary" onClick={() => setSelected({})}>Select none</button>
          </div>

          <div className="panel" style={{ padding: 0, overflow: 'auto' }}>
            <table>
              <thead><tr>
                <th></th>
                <SortTh label="SKU" col="sku" sort={sort} />
                <SortTh label="Name" col="name" sort={sort} />
                <SortTh label="On hand" col="on_hand" sort={sort} align="right" />
                <SortTh label="Reorder" col="reorder_level" sort={sort} align="right" />
                <SortTh label="On order" col="open_po_outstanding" sort={sort} align="right" />
                <SortTh label="Suggest" col="suggested_qty" sort={sort} align="right" />
                <th className="num">Order qty</th>
                <th className="num">Unit cost</th>
                <th>Vendor (last PO)</th>
              </tr></thead>
              <tbody>
                {sort.sort(rows).map((r) => (
                  <tr key={r.item_id}>
                    <td>
                      <input type="checkbox" checked={!!selected[r.item_id]}
                             onChange={(e) => setSelected({ ...selected, [r.item_id]: e.target.checked })} />
                    </td>
                    <td><button className="linklike" onClick={() => onNavigate?.('partDetail', r.item_id)}>{r.sku}</button></td>
                    <td>{r.name}</td>
                    <td className="num">{r.on_hand}</td>
                    <td className="num">{r.reorder_level}</td>
                    <td className="num">{r.open_po_outstanding}</td>
                    <td className="num">{r.suggested_qty}</td>
                    <td className="num">
                      <input type="number" min="0" step="any" style={{ width: 70 }}
                             value={qty[r.item_id] ?? ''}
                             onChange={(e) => setQty({ ...qty, [r.item_id]: e.target.value })} />
                    </td>
                    <td className="num">{money(r.unit_cost)}</td>
                    <td>
                      <select value={vendorSel[r.item_id] ?? ''} onChange={(e) => setVendorSel({ ...vendorSel, [r.item_id]: e.target.value })}>
                        <option value="">— pick vendor —</option>
                        {vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  )
}
