import { useEffect, useState } from 'react'
import { api } from '../api.js'
import Modal from '../components/Modal.jsx'
import { useSortable, SortTh } from '../components/sortable.jsx'

export default function Stock({ onNavigate }) {
  const [warehouses, setWarehouses] = useState([])
  const [items, setItems] = useState([])
  const [warehouseId, setWarehouseId] = useState('')
  const [lowOnly, setLowOnly] = useState(false)
  const [rows, setRows] = useState([])
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const [adjust, setAdjust] = useState(null)   // {item_id, warehouse_id, qty, reference, note, reason_code}
  const [transfer, setTransfer] = useState(null) // {item_id, from_warehouse_id, to_warehouse_id, qty, note}
  const [newWh, setNewWh] = useState(null)      // {code, name}
  const sort = useSortable('sku')
  const [formError, setFormError] = useState('')

  async function refresh() {
    try {
      const [whs, its] = await Promise.all([api.listWarehouses(), api.listItems()])
      setWarehouses(whs)
      setItems(its)
      setRows(await api.balances(warehouseId || undefined, lowOnly))
      setError('')
    } catch (e) {
      setError(e.message)
    }
  }

  useEffect(() => { refresh() }, [warehouseId, lowOnly])

  async function submitAdjust() {
    setFormError('')
    try {
      await api.adjustStock({ ...adjust, item_id: Number(adjust.item_id), warehouse_id: Number(adjust.warehouse_id), qty: Number(adjust.qty) })
      setNotice('Stock adjusted.')
      setAdjust(null)
      refresh()
    } catch (e) { setFormError(e.message) }
  }

  async function submitTransfer() {
    setFormError('')
    try {
      await api.transferStock({ ...transfer, item_id: Number(transfer.item_id), from_warehouse_id: Number(transfer.from_warehouse_id), to_warehouse_id: Number(transfer.to_warehouse_id), qty: Number(transfer.qty) })
      setNotice('Stock transferred.')
      setTransfer(null)
      refresh()
    } catch (e) { setFormError(e.message) }
  }

  async function submitWarehouse() {
    setFormError('')
    try {
      await api.createWarehouse(newWh)
      setNewWh(null)
      refresh()
    } catch (e) { setFormError(e.message) }
  }

  const itemOptions = items.map((i) => <option key={i.id} value={i.id}>{i.sku} — {i.name}</option>)

  return (
    <div>
      <h1>Stock &amp; Warehouses</h1>
      <p className="subtitle">On-hand quantities per location; receive, issue, count or move stock</p>

      <div className="toolbar">
        <select value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)}>
          <option value="">All warehouses</option>
          {warehouses.map((w) => <option key={w.id} value={w.id}>{w.code} — {w.name}</option>)}
        </select>
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, margin: 0 }}>
          <input type="checkbox" checked={lowOnly} onChange={(e) => setLowOnly(e.target.checked)} /> Low stock only
        </label>
        <button className="btn" onClick={() => { setFormError(''); setAdjust({ item_id: items[0]?.id ?? '', warehouse_id: warehouses[0]?.id ?? '', qty: '', reference: '', note: '', reason_code: '' }) }}>± Adjust / count</button>
        <button className="btn secondary" onClick={() => { setFormError(''); setTransfer({ item_id: items[0]?.id ?? '', from_warehouse_id: warehouses[0]?.id ?? '', to_warehouse_id: warehouses[1]?.id ?? '', qty: '', note: '' }) }}>⇄ Transfer</button>
        <button className="btn secondary" onClick={() => { setFormError(''); setNewWh({ code: '', name: '' }) }}>+ Warehouse</button>
      </div>

      {error && <div className="error">{error}</div>}
      {notice && <div className="notice" onClick={() => setNotice('')}>{notice} (click to dismiss)</div>}

      <div className="panel" style={{ padding: 0, overflow: 'auto' }}>
        <table>
          <thead><tr>
            <SortTh label="SKU" col="sku" sort={sort} />
            <SortTh label="Name" col="name" sort={sort} />
            <SortTh label="Warehouse" col="warehouse_code" sort={sort} />
            <SortTh label="Qty" col="qty" sort={sort} align="right" />
            <SortTh label="Total (all wh)" col="total_qty" sort={sort} align="right" />
            <SortTh label="Reorder level" col="reorder_level" sort={sort} align="right" />
            <SortTh label="Max qty" col="max_qty" sort={sort} align="right" />
            <SortTh label="Status" col="overstock" sort={sort} />
          </tr></thead>
          <tbody>
            {sort.sort(rows).map((r) => (
              <tr key={`${r.item_id}-${r.warehouse_id}`} className={r.low ? 'low' : ''}>
                <td><button className="linklike" onClick={() => onNavigate?.('partDetail', r.item_id)}>{r.sku}</button></td>
                <td>{r.name}</td>
                <td>{r.warehouse_code}</td>
                <td className="num">{r.qty}</td>
                <td className="num">{r.total_qty}</td>
                <td className="num">{r.reorder_level}</td>
                <td className="num">{r.max_qty}</td>
                <td>{r.low ? <span className="badge red">low</span> : r.overstock ? <span className="badge amber">overstock</span> : <span className="badge green">ok</span>}</td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={8} className="muted" style={{ padding: 20, textAlign: 'center' }}>No stock rows.</td></tr>}
          </tbody>
        </table>
      </div>

      {adjust && (
        <Modal title="Adjust stock (receive / issue / count correction)" onClose={() => setAdjust(null)}
          footer={<><button className="btn secondary" onClick={() => setAdjust(null)}>Cancel</button>
            <button className="btn" onClick={submitAdjust}>Apply</button></>}>
          {formError && <div className="error">{formError}</div>}
          <p className="muted" style={{ marginTop: 0 }}>Positive qty = received/added; negative qty = issued/removed.</p>
          <div className="form-row"><label>Item</label><select style={{ width: '100%' }} value={adjust.item_id} onChange={(e) => setAdjust({ ...adjust, item_id: e.target.value })}>{itemOptions}</select></div>
          <div className="form-row"><label>Warehouse</label><select style={{ width: '100%' }} value={adjust.warehouse_id} onChange={(e) => setAdjust({ ...adjust, warehouse_id: e.target.value })}>{warehouses.map((w) => <option key={w.id} value={w.id}>{w.code} — {w.name}</option>)}</select></div>
          <div className="form-grid">
            <div><label>Qty (signed) *</label><input type="number" step="any" value={adjust.qty} onChange={(e) => setAdjust({ ...adjust, qty: e.target.value })} autoFocus /></div>
            <div><label>Reference</label><input placeholder="PO-0001 / count / …" value={adjust.reference} onChange={(e) => setAdjust({ ...adjust, reference: e.target.value })} /></div>
          </div>
          <div className="form-row"><label>Note</label><input style={{ width: '100%' }} value={adjust.note} onChange={(e) => setAdjust({ ...adjust, note: e.target.value })} /></div>
          {Number(adjust.qty) < 0 && (
            <div className="form-row"><label>Write-off reason</label>
              <select style={{ width: '100%' }} value={adjust.reason_code} onChange={(e) => setAdjust({ ...adjust, reason_code: e.target.value })}>
                <option value="">— pick one —</option>
                {['OTHER', 'DAMAGE', 'THEFT', 'EXPIRED', 'SHRINKAGE', 'SCRAP', 'RECALL', 'COUNT_ERROR', 'PRODUCTION_SCRAP'].map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
            </div>
          )}
        </Modal>
      )}

      {transfer && (
        <Modal title="Transfer between warehouses" onClose={() => setTransfer(null)}
          footer={<><button className="btn secondary" onClick={() => setTransfer(null)}>Cancel</button>
            <button className="btn" onClick={submitTransfer}>Transfer</button></>}>
          {formError && <div className="error">{formError}</div>}
          <div className="form-row"><label>Item</label><select style={{ width: '100%' }} value={transfer.item_id} onChange={(e) => setTransfer({ ...transfer, item_id: e.target.value })}>{itemOptions}</select></div>
          <div className="form-grid">
            <div><label>From</label><select style={{ width: '100%' }} value={transfer.from_warehouse_id} onChange={(e) => setTransfer({ ...transfer, from_warehouse_id: e.target.value })}>{warehouses.map((w) => <option key={w.id} value={w.id}>{w.code}</option>)}</select></div>
            <div><label>To</label><select style={{ width: '100%' }} value={transfer.to_warehouse_id} onChange={(e) => setTransfer({ ...transfer, to_warehouse_id: e.target.value })}>{warehouses.map((w) => <option key={w.id} value={w.id}>{w.code}</option>)}</select></div>
            <div><label>Qty</label><input type="number" step="any" min="0" value={transfer.qty} onChange={(e) => setTransfer({ ...transfer, qty: e.target.value })} /></div>
          </div>
          <div className="form-row"><label>Note</label><input style={{ width: '100%' }} value={transfer.note} onChange={(e) => setTransfer({ ...transfer, note: e.target.value })} /></div>
        </Modal>
      )}

      {newWh && (
        <Modal title="Add warehouse" onClose={() => setNewWh(null)}
          footer={<><button className="btn secondary" onClick={() => setNewWh(null)}>Cancel</button>
            <button className="btn" onClick={submitWarehouse}>Create</button></>}>
          {formError && <div className="error">{formError}</div>}
          <div className="form-grid">
            <div><label>Code *</label><input placeholder="EAST" value={newWh.code} onChange={(e) => setNewWh({ ...newWh, code: e.target.value })} /></div>
            <div><label>Name *</label><input placeholder="East warehouse" value={newWh.name} onChange={(e) => setNewWh({ ...newWh, name: e.target.value })} /></div>
          </div>
        </Modal>
      )}
    </div>
  )
}
