import { useEffect, useState } from 'react'
import { api } from '../api.js'
import { useSortable, SortTh } from '../components/sortable.jsx'

const money = (n) => `$${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

export default function PartDetail({ itemId, onNavigate }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [warehouses, setWarehouses] = useState([])
  const [adjustModal, setAdjustModal] = useState(false)
  const [adjWh, setAdjWh] = useState('')
  const [adjQty, setAdjQty] = useState('')
  const [adjRef, setAdjRef] = useState('')
  const [adjNote, setAdjNote] = useState('')
  const [adjReason, setAdjReason] = useState('')
  const [adjError, setAdjError] = useState('')
  const [adjSaving, setAdjSaving] = useState(false)
  const [notice, setNotice] = useState('')
  const stockSort = useSortable('warehouse_code')
  const bomSort = useSortable('sku')
  const whereUsedSort = useSortable('sku')
  const poSort = useSortable('po_number')
  const soSort = useSortable('so_number')
  const txnSort = useSortable('created_at', 'desc')

  useEffect(() => {
    setData(null)
    api.itemDetail(itemId).then(setData).catch((e) => setError(e.message))
  }, [itemId])

  useEffect(() => {
    api.listWarehouses().then(setWarehouses).catch(() => {})
  }, [])

  async function submitAdjust() {
    setAdjError('')
    const qty = Number(adjQty)
    if (!Number.isFinite(qty) || qty === 0) { setAdjError('Enter a non-zero signed quantity'); return }
    if (!adjWh) { setAdjError('Pick a warehouse'); return }
    setAdjSaving(true)
    try {
      await api.adjustStock({ item_id: itemId, warehouse_id: Number(adjWh), qty, reference: adjRef.trim(), note: adjNote.trim(), reason_code: Number(adjQty) < 0 ? adjReason : '' })
      setAdjustModal(false)
      setNotice('Stock adjusted.')
      setData(null)
      api.itemDetail(itemId).then(setData).catch((e) => setError(e.message))
    } catch (e) { setAdjError(e.message) }
    finally { setAdjSaving(false) }
  }

  if (error) return (
    <div><button className="btn small secondary" onClick={() => onNavigate('items')}>← Back to items</button>
      <div className="error mt">Failed to load part: {error}</div></div>
  )
  if (!data) return <p className="muted">Loading part…</p>

  const { item, stock, bom, assembly_cost, where_used, supersedes = [], open_pos, open_sos, recent_transactions, build_outputs = [] } = data
  const go = (id) => onNavigate('partDetail', id)

  return (
    <div>
      <div className="detail-header">
        <button className="btn small secondary" onClick={() => onNavigate('items')}>← Items</button>
        <div className="detail-title">
          <h1>{item.sku}</h1>
          <p className="subtitle" style={{ margin: 0 }}>{item.name}</p>
        </div>
        <button className="btn" onClick={() => onNavigate('items', item.id)}>Edit</button>
      </div>

      {item.trackable && (
        <div className="panel">
          <h2>Serial numbers {build_outputs.length > 0 ? `(${build_outputs.length})` : ''}</h2>
          {build_outputs.length === 0 ? (
            <p className="muted">This part is marked trackable — one serial will be required at production completion.</p>
          ) : (
            <div className="serial-chips">
              {build_outputs.map((o) => (
                <span key={o.id} className="serial-chip"><span className="muted">From PROD-{String(o.production_order_id).padStart(4, '0')}</span> {o.serial_number}</span>
              ))}
            </div>
          )}
        </div>
      )}

      {item.has_photo && (
        <div className="panel photo-panel">
          <h2>Photo</h2>
          <a href={`/api/items/${item.id}/photo?v=${item.photo_size}`} target="_blank" rel="noreferrer" title="Open full size">
            <img className="part-photo" src={`/api/items/${item.id}/photo?v=${item.photo_size}`} alt={`${item.sku} photo`} />
          </a>
          <p className="muted" style={{ marginTop: 8 }}>Tap/click to open at full size.</p>
        </div>
      )}

      <div className="cards">
        <div className="card"><div className="label">Type</div><div className="value" style={{ fontSize: 18, textTransform: 'capitalize' }}>{item.item_type}</div></div>
        <div className="card"><div className="label">Category</div><div className="value" style={{ fontSize: 18 }}>{item.category || '—'}</div></div>
        <div className="card"><div className="label">On hand</div><div className="value">{item.total_qty}</div></div>
        <div className="card"><div className="label">Unit cost</div><div className="value">{money(item.unit_cost)}</div></div>
        <div className="card"><div className="label">Unit price</div><div className="value">{money(item.unit_price)}</div></div>
        <div className="card"><div className="label">Reorder level</div><div className="value">{item.reorder_level}</div></div>
      </div>

      {item.barcode && <p className="muted">Barcode: <code>{item.barcode}</code></p>}
      {(item.primary_vendor_name || item.secondary_vendor_name) && (
        <p className="muted">
          {item.primary_vendor_name && <>Primary supplier: <strong>{item.primary_vendor_name}</strong></>}
          {item.primary_vendor_name && item.secondary_vendor_name && ' · '}
          {item.secondary_vendor_name && <>Backup supplier: <strong>{item.secondary_vendor_name}</strong></>}
        </p>
      )}
      {item.description && <p style={{ whiteSpace: 'pre-wrap' }}>{item.description}</p>}
      {item.superseded_by && (
        <div className="supersede-banner">
          <strong>This item was superseded by</strong>{' '}
          <button className="linklike" onClick={() => onNavigate('partDetail', item.superseded_by)}>
            {item.superseded_by_sku ?? `item #${item.superseded_by}`}
          </button>
          . Consider using the replacement part.
        </div>
      )}
      {supersedes.length > 0 && (
        <div className="panel">
          <h2>Supersedes</h2>
          <table>
            <thead><tr><th>SKU</th><th>Name</th></tr></thead>
            <tbody>
              {supersedes.map((s) => (
                <tr key={s.id}>
                  <td><button className="linklike" onClick={() => go(s.id)}>{s.sku}</button></td>
                  <td>{s.name}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="panel">
        <h2 style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
          <span>Stock by warehouse</span>
          <button className="btn small secondary" onClick={() => { setAdjWh(warehouses[0]?.id ?? ''); setAdjQty(''); setAdjRef(''); setAdjNote(''); setAdjError(''); setAdjReason(''); setAdjustModal(true) }}>± Adjust stock</button>
        </h2>
        {notice && <div className="notice" onClick={() => setNotice('')}>{notice} (click to dismiss)</div>}
        {stock.length === 0 ? <p className="muted">No stock on hand anywhere.</p> : (
          <table>
            <thead><tr>
              <SortTh label="Warehouse" col="warehouse_code" sort={stockSort} />
              <SortTh label="Qty" col="qty" sort={stockSort} align="right" />
            </tr></thead>
            <tbody>{stockSort.sort(stock).map((s) => <tr key={s.warehouse_id}><td>{s.warehouse_code} — {s.warehouse_name}</td><td className="num">{s.qty}</td></tr>)}</tbody>
          </table>
        )}
      </div>

      {bom.length > 0 && (
        <div className="panel">
          <h2>Components (BOM)</h2>
          <table>
            <thead><tr>
              <SortTh label="SKU" col="sku" sort={bomSort} />
              <SortTh label="Component" col="name" sort={bomSort} />
              <SortTh label="Qty" col="qty" sort={bomSort} align="right" />
              <SortTh label="Unit cost" col="unit_cost" sort={bomSort} align="right" />
              <SortTh label="Ext. cost" col="ext_cost" sort={bomSort} align="right" />
              <SortTh label="Labor hrs" col="labor_hours" sort={bomSort} align="right" />
              <SortTh label="Labor $" col="labor_cost" sort={bomSort} align="right" />
            </tr></thead>
            <tbody>
              {bomSort.sort(bom.map((l) => ({ ...l, ext_cost: l.qty * (l.unit_cost || 0) }))).map((l) => (
                <tr key={l.component_id}>
                  <td><button className="linklike" onClick={() => go(l.component_id)}>{l.sku}</button></td>
                  <td>{l.name}</td>
                  <td className="num">{l.qty}</td>
                  <td className="num">{money(l.unit_cost)}</td>
                  <td className="num">{money(l.ext_cost)}</td>
                  <td className="num">{l.labor_hours}</td>
                  <td className="num">{money(l.labor_cost)}</td>
                </tr>
              ))}
            </tbody>
            {assembly_cost && (
              <tfoot>
                <tr>
                  <td colSpan={4} style={{ textAlign: 'right', fontWeight: 700 }}>Assembly total</td>
                  <td className="num" style={{ fontWeight: 700 }}>{money(assembly_cost.parts_cost)}</td>
                  <td className="num" style={{ fontWeight: 700 }}>{assembly_cost.labor_hours}</td>
                  <td className="num" style={{ fontWeight: 700 }}>{money(assembly_cost.labor_cost)}</td>
                </tr>
                <tr>
                  <td colSpan={6} style={{ textAlign: 'right', fontWeight: 700 }}>Parts + Labor</td>
                  <td className="num" style={{ fontWeight: 700 }}>{money(assembly_cost.total_cost)}</td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}

      {where_used.length > 0 && (
        <div className="panel">
          <h2>Where used (parent assemblies)</h2>
          <table>
            <thead><tr>
              <SortTh label="SKU" col="sku" sort={whereUsedSort} />
              <SortTh label="Assembly" col="name" sort={whereUsedSort} />
              <SortTh label="Qty per assembly" col="qty" sort={whereUsedSort} align="right" />
            </tr></thead>
            <tbody>
              {whereUsedSort.sort(where_used).map((l) => (
                <tr key={l.assembly_id}>
                  <td><button className="linklike" onClick={() => go(l.assembly_id)}>{l.sku}</button></td>
                  <td>{l.name}</td>
                  <td className="num">{l.qty}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {open_pos.length > 0 && (
        <div className="panel">
          <h2>Open purchase orders</h2>
          <table>
            <thead><tr>
              <SortTh label="PO #" col="po_number" sort={poSort} />
              <SortTh label="Vendor" col="vendor_name" sort={poSort} />
              <SortTh label="Status" col="status" sort={poSort} />
              <SortTh label="Ordered" col="qty_ordered" sort={poSort} align="right" />
              <SortTh label="Received" col="qty_received" sort={poSort} align="right" />
              <SortTh label="Unit cost" col="unit_cost" sort={poSort} align="right" />
            </tr></thead>
            <tbody>
              {poSort.sort(open_pos).map((l, i) => (
                <tr key={i}><td><strong>{l.po_number}</strong></td><td>{l.vendor_name}</td><td><span className="badge amber">{l.status}</span></td>
                  <td className="num">{l.qty_ordered}</td><td className="num">{l.qty_received}</td><td className="num">{money(l.unit_cost)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {open_sos.length > 0 && (
        <div className="panel">
          <h2>Open sales orders</h2>
          <table>
            <thead><tr>
              <SortTh label="SO #" col="so_number" sort={soSort} />
              <SortTh label="Customer" col="customer_name" sort={soSort} />
              <SortTh label="Status" col="status" sort={soSort} />
              <SortTh label="Ordered" col="qty_ordered" sort={soSort} align="right" />
              <SortTh label="Shipped" col="qty_shipped" sort={soSort} align="right" />
              <SortTh label="Unit price" col="unit_price" sort={soSort} align="right" />
            </tr></thead>
            <tbody>
              {soSort.sort(open_sos).map((l, i) => (
                <tr key={i}><td><strong>{l.so_number}</strong></td><td>{l.customer_name}</td><td><span className="badge amber">{l.status}</span></td>
                  <td className="num">{l.qty_ordered}</td><td className="num">{l.qty_shipped}</td><td className="num">{money(l.unit_price)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="panel">
        <h2>Recent transactions</h2>
        {recent_transactions.length === 0 ? <p className="muted">No transactions yet.</p> : (
          <table>
            <thead><tr>
              <SortTh label="When" col="created_at" sort={txnSort} />
              <SortTh label="Type" col="type" sort={txnSort} />
              <SortTh label="WH" col="warehouse_code" sort={txnSort} />
              <SortTh label="Qty" col="qty" sort={txnSort} align="right" />
              <SortTh label="Reference" col="reference" sort={txnSort} />
            </tr></thead>
            <tbody>
              {txnSort.sort(recent_transactions).map((t) => (
                <tr key={t.id}><td>{t.created_at ? new Date(t.created_at).toLocaleString() : ''}</td><td><span className="badge gray">{t.type}</span></td>
                  <td>{t.warehouse_code}</td><td className="num">{t.qty > 0 ? `+${t.qty}` : t.qty}</td><td>{t.reference}</td></tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {adjustModal && (
        <div className="modal-backdrop" onMouseDown={() => setAdjustModal(false)}>
          <div className="modal" onMouseDown={(e) => e.stopPropagation()}>
            <h3>Adjust stock — {item.sku}</h3>
            {adjError && <div className="error">{adjError}</div>}
            <div className="form-row"><label>Warehouse *</label>
              <select style={{ width: '100%' }} value={adjWh} onChange={(e) => setAdjWh(e.target.value)}>
                {warehouses.map((w) => <option key={w.id} value={w.id}>{w.code} — {w.name}</option>)}
              </select>
            </div>
            <div className="form-grid">
              <div><label>Qty (signed) *</label><input type="number" step="any" value={adjQty} onChange={(e) => setAdjQty(e.target.value)} autoFocus placeholder="+10 or -3" /></div>
              <div><label>Reference</label><input value={adjRef} onChange={(e) => setAdjRef(e.target.value)} placeholder="count / PO-0001 / …" /></div>
            </div>
            {Number(adjQty) < 0 && (
              <div className="form-row"><label>Write-off reason</label>
                <select style={{ width: '100%' }} value={adjReason} onChange={(e) => setAdjReason(e.target.value)}>
                  <option value="">— pick one —</option>
                  {['OTHER', 'DAMAGE', 'THEFT', 'EXPIRED', 'SHRINKAGE', 'SCRAP', 'RECALL', 'COUNT_ERROR', 'PRODUCTION_SCRAP'].map((r) => <option key={r} value={r}>{r}</option>)}
                </select>
              </div>
            )}
            <div className="form-row"><label>Note</label><input style={{ width: '100%' }} value={adjNote} onChange={(e) => setAdjNote(e.target.value)} /></div>
            <p className="muted" style={{ fontSize: 12 }}>Positive qty = add to stock (receipt). Negative qty = remove from stock (issue). Goes to the same ledger as PO receives and SO shipments.</p>
            <div className="btn-row">
              <button className="btn secondary" onClick={() => setAdjustModal(false)}>Cancel</button>
              <button className="btn" disabled={adjSaving} onClick={submitAdjust}>{adjSaving ? 'Saving…' : 'Apply'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
