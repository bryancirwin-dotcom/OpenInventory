import { useEffect, useState } from 'react'
import { api } from '../api.js'
import Modal from '../components/Modal.jsx'
import { useSortable, SortTh } from '../components/sortable.jsx'

const money = (n) => `$${Number(n || 0).toFixed(2)}`

export default function Sales({ onNavigate }) {
  const [tab, setTab] = useState('sos')
  const [viewingSO, setViewingSO] = useState(null)
  const [soEdit, setSoEdit] = useState(null)
  const [soLinesEdit, setSoLinesEdit] = useState([])
  const [soMode, setSoMode] = useState('view')
  const [soFilter, setSoFilter] = useState('open')
  const soSort = useSortable('so_number')
  const customerSort = useSortable('name')
  const soLineSort = useSortable('sku')
  const [sos, setSos] = useState([])
  const [customers, setCustomers] = useState([])
  const [items, setItems] = useState([])
  const [warehouses, setWarehouses] = useState([])
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const [creating, setCreating] = useState(false)
  const [shipping, setShipping] = useState(null)
  const [shippingWh, setShippingWh] = useState('')
  const [scanInput, setScanInput] = useState('')
  const [scanned, setScanned] = useState({})
  const [scanFlash, setScanFlash] = useState('')
  const [newCustomer, setNewCustomer] = useState(null)
  const [formError, setFormError] = useState('')

  async function openSO(soId) {
    setFormError('')
    try {
      const s = await api.getSO(soId)
      setViewingSO(s)
      setSoMode('view')
      setSoEdit({ customer_id: s.customer_id, note: s.note })
      setSoLinesEdit(s.lines.map((l) => ({
        key: `l${l.id}`, item_id: l.item_id, qty_ordered: l.qty_ordered, unit_price: l.unit_price,
        qty_shipped: l.qty_shipped, sku: l.sku, item_name: l.item_name,
      })))
    } catch (e) { setError(e.message) }
  }

  async function saveSOEdit() {
    setFormError('')
    for (const l of soLinesEdit) {
      if (!(Number(l.qty_ordered) > 0)) { setFormError('Every line needs a qty greater than zero'); return }
      if (Number(l.qty_ordered) < Number(l.qty_shipped || 0)) { setFormError(`${l.sku} cannot go below its shipped qty (${l.qty_shipped})`); return }
    }
    try {
      const updated = await api.updateSO(viewingSO.id, {
        customer_id: soEdit?.customer_id ? Number(soEdit.customer_id) : undefined,
        note: soEdit?.note,
        lines: soLinesEdit.map((l) => ({ item_id: Number(l.item_id), qty_ordered: Number(l.qty_ordered), unit_price: Number(l.unit_price) })),
      })
      setViewingSO(updated)
      setSoMode('view')
      setSoEdit({ customer_id: updated.customer_id, note: updated.note })
      setSoLinesEdit(updated.lines.map((l) => ({
        key: `l${l.id}`, item_id: l.item_id, qty_ordered: l.qty_ordered, unit_price: l.unit_price,
        qty_shipped: l.qty_shipped, sku: l.sku, item_name: l.item_name,
      })))
      setNotice('Sales order saved. Edit logged with a timestamp.')
      refresh()
    } catch (e) { setFormError(e.message) }
  }

  async function discardSOEdit() {
    if (viewingSO) await openSO(viewingSO.id)
  }

  function setSoLine(key, patch) {
    setSoLinesEdit((rows) => rows.map((l) => (l.key === key ? { ...l, ...patch } : l)))
  }

  function addSoLine() {
    const it = items.find((i) => i.is_active) ?? items[0]
    setSoLinesEdit((rows) => [...rows, {
      key: `new${Date.now()}`, item_id: it?.id ?? '', qty_ordered: 1,
      unit_price: it?.unit_price ?? 0, qty_shipped: 0, sku: it?.sku ?? '', item_name: it?.name ?? '',
    }])
  }

  function removeSoLine(key) {
    setSoLinesEdit((rows) => rows.filter((l) => l.key !== key))
  }

  async function shipSOOpen(so) {
    setFormError('')
    setShipping(so)
    setShippingWh(warehouses[0]?.id ?? '')
    setScanned({})
    setScanInput('')
    setScanFlash('')
  }

  function scanBarcode() {
    const code = scanInput.trim().toLowerCase()
    if (!code) return
    const lines = shipping?.lines ?? []
    const target = lines.find((l) => {
      const item = items.find((i) => i.id === l.item_id)
      const match = (item?.barcode?.toLowerCase() === code) || (l.sku.toLowerCase() === code)
      return match && l.qty_ordered - l.qty_shipped - (scanned[l.id] ?? 0) > 0
    })
    if (!target) {
      setScanFlash(`No outstanding line matches "${code}" on this order`)
      setScanInput('')
      return
    }
    setScanned((s) => ({ ...s, [target.id]: (s[target.id] ?? 0) + 1 }))
    setScanFlash('')
    setScanInput('')
  }

  const shipmentRows = () => (shipping?.lines ?? []).map((l) => {
    const outstanding = l.qty_ordered - l.qty_shipped
    const got = scanned[l.id] ?? 0
    return { ...l, outstanding, got, remaining: Math.max(0, outstanding - got), done: got >= outstanding }
  })
  const allPicked = (shipping?.lines ?? []).length > 0 && shipmentRows().every((l) => l.done || l.outstanding <= 0)

  async function refresh() {
    try {
      const [s, c, i, w] = await Promise.all([api.listSOs(), api.listCustomers(), api.listItems(), api.listWarehouses()])
      setSos(s); setCustomers(c); setItems(i); setWarehouses(w); setError('')
    } catch (e) { setError(e.message) }
  }

  useEffect(() => { refresh() }, [])

  function startCreate() {
    setFormError('')
    setCreating({ customer_id: customers[0]?.id ?? '', note: '', lines: [{ item_id: items[0]?.id ?? '', qty_ordered: 1, unit_price: items[0]?.unit_price ?? 0 }] })
  }

  async function submitSO() {
    setFormError('')
    try {
      await api.createSO({
        customer_id: Number(creating.customer_id),
        note: creating.note,
        lines: creating.lines.map((l) => ({ item_id: Number(l.item_id), qty_ordered: Number(l.qty_ordered), unit_price: Number(l.unit_price) })),
      })
      setCreating(false)
      setNotice('Sales order created.')
      refresh()
    } catch (e) { setFormError(e.message) }
  }

  async function submitShip() {
    try {
      await api.shipSO(shipping.id, Number(shippingWh))
      setShipping(null)
      setNotice('Order shipped; stock issued.')
      refresh()
    } catch (e) { setFormError(e.message) }
  }

  async function submitCustomer() {
    try {
      await api.createCustomer(newCustomer)
      setNewCustomer(null)
      refresh()
    } catch (e) { setFormError(e.message) }
  }

  const statusBadge = (s) => ({ draft: 'gray', confirmed: 'amber', shipped: 'green', cancelled: 'red' }[s] ?? 'gray')

  // Category counts for the SO filter tabs ("open" = draft + confirmed)
  const soCounts = {
    open: sos.filter((s) => s.status === 'draft' || s.status === 'confirmed').length,
    shipped: sos.filter((s) => s.status === 'shipped').length,
    cancelled: sos.filter((s) => s.status === 'cancelled').length,
    all: sos.length,
  }
  const filteredSOs = sos.filter((s) => {
    if (soFilter === 'open') return s.status === 'draft' || s.status === 'confirmed'
    if (soFilter === 'all') return true
    return s.status === soFilter
  })

  return (
    <div>
      <h1>Sales</h1>
      <p className="subtitle">Create sales orders, ship against them, manage customers</p>

      <div className="toolbar">
        <button className={`btn ${tab === 'sos' ? '' : 'secondary'}`} onClick={() => setTab('sos')}>Sales orders</button>
        <button className={`btn ${tab === 'customers' ? '' : 'secondary'}`} onClick={() => setTab('customers')}>Customers ({customers.length})</button>
      </div>

      {error && <div className="error">{error}</div>}
      {notice && <div className="notice" onClick={() => setNotice('')}>{notice} (click to dismiss)</div>}

      {tab === 'sos' && (
        <>
          <div className="toolbar">
            <button className="btn" onClick={startCreate} disabled={!customers.length || !items.length}>+ New sales order</button>
            <div className="filter-group" role="tablist" aria-label="SO category">
              {[['open', 'Open'], ['shipped', 'Shipped'], ['all', 'All'], ['cancelled', 'Cancelled']].map(([key, label]) => (
                <button key={key} role="tab" aria-selected={soFilter === key}
                        className={`chip ${soFilter === key ? 'active' : ''}`}
                        onClick={() => setSoFilter(key)}>
                  {label} <span className="chip-count">{soCounts[key]}</span>
                </button>
              ))}
            </div>
          </div>
          <div className="panel" style={{ padding: 0, overflow: 'auto' }}>
            <table>
              <thead><tr>
                <SortTh label="SO #" col="so_number" sort={soSort} />
                <SortTh label="Customer" col="customer_name" sort={soSort} />
                <SortTh label="Created" col="created_at" sort={soSort} />
                <SortTh label="Status" col="status" sort={soSort} />
                <th>Lines</th>
                <SortTh label="Total" col="total" sort={soSort} align="right" />
                <th></th>
              </tr></thead>
              <tbody>
                {soSort.sort(filteredSOs).map((so) => (
                  <tr key={so.id}>
                    <td><button className="linklike" onClick={() => openSO(so.id)}>{so.so_number}</button></td>
                    <td>{so.customer_name}</td>
                    <td>{new Date(so.created_at).toLocaleDateString()}</td>
                    <td><span className={`badge ${statusBadge(so.status)}`}>{so.status}</span></td>
                    <td>{so.lines.map((l) => `${l.sku} ×${l.qty_ordered} (ship ${l.qty_shipped})`).join(', ')}</td>
                    <td className="num">{money(so.total)}</td>
                    <td className="btn-row" style={{ flexWrap: 'nowrap' }}>
                      {so.status === 'confirmed' && <>
                        <button className="btn small" onClick={() => shipSOOpen(so)}>Ship</button>
                        <button className="btn small danger" onClick={() => api.cancelSO(so.id).then(refresh).catch((e) => setError(e.message))}>Cancel</button>
                      </>}
                    </td>
                  </tr>
                ))}
                {filteredSOs.length === 0 && <tr><td colSpan={7} className="muted" style={{ padding: 20, textAlign: 'center' }}>No sales orders in this category.</td></tr>}
              </tbody>
            </table>
          </div>
        </>
      )}

      {tab === 'customers' && (
        <>
          <div className="toolbar"><button className="btn" onClick={() => { setFormError(''); setNewCustomer({ name: '', contact: '', email: '', phone: '', address: '' }) }}>+ New customer</button></div>
          <div className="panel" style={{ padding: 0, overflow: 'auto' }}>
            <table>
              <thead><tr>
                <SortTh label="Name" col="name" sort={customerSort} />
                <SortTh label="Contact" col="contact" sort={customerSort} />
                <SortTh label="Email" col="email" sort={customerSort} />
                <SortTh label="Phone" col="phone" sort={customerSort} />
              </tr></thead>
              <tbody>
                {customerSort.sort(customers).map((c) => <tr key={c.id}><td><strong>{c.name}</strong></td><td>{c.contact}</td><td>{c.email}</td><td>{c.phone}</td></tr>)}
                {customers.length === 0 && <tr><td colSpan={4} className="muted" style={{ padding: 20, textAlign: 'center' }}>No customers yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </>
      )}

      {creating && (
        <Modal title="New sales order" onClose={() => setCreating(false)}
          footer={<><button className="btn secondary" onClick={() => setCreating(false)}>Cancel</button>
            <button className="btn" onClick={submitSO}>Create SO</button></>}>
          {formError && <div className="error">{formError}</div>}
          <div className="form-row"><label>Customer *</label>
            <select style={{ width: '100%' }} value={creating.customer_id} onChange={(e) => setCreating({ ...creating, customer_id: e.target.value })}>
              {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <label>Lines</label>
          {creating.lines.map((line, idx) => (
            <div key={idx} className="form-grid" style={{ marginBottom: 6, alignItems: 'end' }}>
              <div><select value={line.item_id} onChange={(e) => {
                const lines = [...creating.lines]; lines[idx] = { ...line, item_id: e.target.value, unit_price: items.find((i) => i.id === Number(e.target.value))?.unit_price ?? 0 }; setCreating({ ...creating, lines })
              }}>{items.map((i) => <option key={i.id} value={i.id}>{i.sku} — {i.name}</option>)}</select></div>
              <div><input type="number" min="0" step="any" placeholder="Qty" value={line.qty_ordered} onChange={(e) => { const lines = [...creating.lines]; lines[idx] = { ...line, qty_ordered: e.target.value }; setCreating({ ...creating, lines }) }} /></div>
              <div><input type="number" min="0" step="0.01" placeholder="Unit price" value={line.unit_price} onChange={(e) => { const lines = [...creating.lines]; lines[idx] = { ...line, unit_price: e.target.value }; setCreating({ ...creating, lines }) }} /></div>
              <div><button className="btn small danger" onClick={() => setCreating({ ...creating, lines: creating.lines.filter((_, i) => i !== idx) })}>✕</button></div>
            </div>
          ))}
          <button className="btn small secondary" onClick={() => setCreating({ ...creating, lines: [...creating.lines, { item_id: items[0]?.id ?? '', qty_ordered: 1, unit_price: 0 }] })}>+ Add line</button>
          <div className="form-row mt"><label>Note</label><input style={{ width: '100%' }} value={creating.note} onChange={(e) => setCreating({ ...creating, note: e.target.value })} /></div>
        </Modal>
      )}

      {viewingSO && (
        <Modal title={`${viewingSO.so_number} — ${viewingSO.customer_name}`} onClose={() => setViewingSO(null)}
          size={soMode === 'edit' ? 'wide' : 'default'}
          footer={soMode === 'edit' ? <>
            <button className="btn secondary" onClick={discardSOEdit}>Discard changes</button>
            <button className="btn" onClick={saveSOEdit}>Save SO</button>
          </> : <>
            <button className="btn secondary" onClick={() => setSoMode('edit')}>Edit SO</button>
            <button className="btn" onClick={() => setViewingSO(null)}>Close</button>
          </>}>
          {soMode === 'edit' ? (
          <>
          {formError && <div className="error">{formError}</div>}
          {viewingSO.lines?.some((l) => l.qty_shipped > 0) && (
            <div className="amber-notice">This SO has shipped quantities — shipped lines can't be removed or reduced below shipped qty.</div>
          )}
          <div className="detail-grid">
            <div style={{ gridColumn: '1 / -1' }}><label>Customer *</label>
              <select style={{ width: '100%' }} value={soEdit?.customer_id ?? ''} onChange={(e) => setSoEdit({ ...soEdit, customer_id: e.target.value })}>
                {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div style={{ gridColumn: '1 / -1' }}><label>Note</label>
              <input style={{ width: '100%' }} value={soEdit?.note ?? ''} onChange={(e) => setSoEdit({ ...soEdit, note: e.target.value })} placeholder="Delivery instructions, references…" />
            </div>
          </div>

          <label>Lines</label>
          <div style={{ overflow: 'auto' }}>
            <table>
              <thead><tr><th>Part</th><th className="num">Qty</th><th className="num">Shipped</th><th className="num">Unit price</th><th className="num">Amount</th><th></th></tr></thead>
              <tbody>
                {soLinesEdit.map((l) => (
                  <tr key={l.key}>
                    <td>
                      <select
                        value={l.item_id}
                        disabled={Number(l.qty_shipped) > 0}
                        onChange={(e) => {
                          const it = items.find((i) => i.id === Number(e.target.value))
                          setSoLine(l.key, { item_id: e.target.value, sku: it?.sku ?? '', item_name: it?.name ?? '', unit_price: l.unit_price || it?.unit_price || 0 })
                        }}>
                        {items.map((i) => <option key={i.id} value={i.id}>{i.sku} — {i.name}</option>)}
                      </select>
                    </td>
                    <td className="num"><input type="number" min="0" step="any" style={{ width: 70 }} value={l.qty_ordered}
                      onChange={(e) => setSoLine(l.key, { qty_ordered: e.target.value })} /></td>
                    <td className="num">{l.qty_shipped ?? 0}</td>
                    <td className="num"><input type="number" min="0" step="0.01" style={{ width: 90 }} value={l.unit_price}
                      onChange={(e) => setSoLine(l.key, { unit_price: e.target.value })} /></td>
                    <td className="num">{money(Number(l.qty_ordered || 0) * Number(l.unit_price || 0))}</td>
                    <td><button className="btn small danger" disabled={Number(l.qty_shipped) > 0} title={Number(l.qty_shipped) > 0 ? 'Line has shipped qty' : 'Remove line'} onClick={() => removeSoLine(l.key)}>✕</button></td>
                  </tr>
                ))}
                {soLinesEdit.length === 0 && <tr><td colSpan={6} className="muted" style={{ padding: 12, textAlign: 'center' }}>No lines — add one below.</td></tr>}
              </tbody>
              <tfoot>
                <tr><td colSpan={4} style={{ textAlign: 'right', fontWeight: 700 }}>Total</td>
                  <td className="num" style={{ fontWeight: 700 }}>{money(soLinesEdit.reduce((a, l) => a + Number(l.qty_ordered || 0) * Number(l.unit_price || 0), 0))}</td><td /></tr>
              </tfoot>
            </table>
          </div>
          <button className="btn small secondary mt" onClick={addSoLine}>+ Add line</button>
          </>
        ) : (
          <>
          {formError && <div className="error">{formError}</div>}
          <div className="detail-grid">
            <div><label>Status</label><span className={`badge ${statusBadge(viewingSO.status)}`}>{viewingSO.status}</span></div>
            <div><label>Created</label>{new Date(viewingSO.created_at).toLocaleString()}</div>
            <div style={{ gridColumn: '1 / -1' }}><label>Note</label>{viewingSO.note || '—'}</div>
          </div>
          <table className="mt">
            <thead><tr>
              <SortTh label="SKU" col="sku" sort={soLineSort} />
              <SortTh label="Item" col="item_name" sort={soLineSort} />
              <SortTh label="Qty" col="qty_ordered" sort={soLineSort} align="right" />
              <SortTh label="Shipped" col="qty_shipped" sort={soLineSort} align="right" />
              <SortTh label="Unit price" col="unit_price" sort={soLineSort} align="right" />
              <th className="num">Amount</th>
            </tr></thead>
            <tbody>
              {soLineSort.sort(viewingSO.lines).map((l) => (
                <tr key={l.id}>
                  <td><button className="linklike" onClick={() => { setViewingSO(null); onNavigate?.('partDetail', l.item_id) }}>{l.sku}</button></td>
                  <td>{l.item_name}</td>
                  <td className="num">{l.qty_ordered}</td>
                  <td className="num">{l.qty_shipped}</td>
                  <td className="num">{money(l.unit_price)}</td>
                  <td className="num">{money(l.qty_ordered * l.unit_price)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr><td colSpan={5} style={{ textAlign: 'right', fontWeight: 700 }}>Total</td><td className="num" style={{ fontWeight: 700 }}>{money(viewingSO.total)}</td></tr>
            </tfoot>
          </table>
          <div className="panel revisions mt">
            <h2>Edit history</h2>
            {viewingSO.revisions?.length ? (
              <ul className="revisions-list">
                {viewingSO.revisions.map((r) => (
                  <li key={r.id}>
                    <span className="rev-time">{new Date(r.changed_at).toLocaleString()}</span>
                    <span className="rev-summary">{r.summary}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">No changes yet — this matches the original version.</p>
            )}
          </div>
          </>
        )}
        </Modal>
      )}
      )}

      {shipping && (
        <Modal title={`Ship ${shipping.so_number}`} onClose={() => setShipping(null)} size="wide"
          footer={<>
            <button className="btn secondary" onClick={() => setShipping(null)}>Cancel</button>
            <button className="btn secondary" onClick={submitShip}>Ship anyway</button>
            <button className="btn" disabled={!allPicked} onClick={submitShip}>Complete shipment</button>
          </>}>
          {formError && <div className="error">{formError}</div>}
          {scanFlash && <div className="error" role="status">{scanFlash}</div>}
          <p className="muted" style={{ marginTop: 0 }}>Pick each line by scanning its barcode (or typing its SKU + Enter), then complete the shipment — stock is issued from:</p>
          <div className="pickpack-controls">
            <select value={shippingWh} onChange={(e) => setShippingWh(e.target.value)}>
              {warehouses.map((w) => <option key={w.id} value={w.id}>{w.code} — {w.name}</option>)}
            </select>
            <input
              autoFocus
              className="scan-input"
              type="text"
              inputMode="numeric"
              placeholder="Scan barcode / type SKU + Enter…"
              value={scanInput}
              onChange={(e) => setScanInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); scanBarcode() } }}
            />
          </div>
          <div className="pickpack-progress">Picked {shipmentRows().filter((l) => l.done).length} of {shipmentRows().filter((l) => l.outstanding > 0).length} line(s)</div>
          <table>
            <thead><tr><th>SKU</th><th>Item</th><th className="num">Outstanding</th><th className="num">Scanned</th><th className="num">Pick</th></tr></thead>
            <tbody>
              {shipmentRows().map((l) => (
                <tr key={l.id} className={l.done ? 'packed-row' : ''}>
                  <td><strong>{l.sku}</strong></td>
                  <td>{l.item_name}</td>
                  <td className="num">{l.outstanding}</td>
                  <td className="num">{l.got}</td>
                  <td className="num">
                    <div className="qty-stepper">
                      <button className="btn small secondary" onClick={() => setScanned((s) => ({ ...s, [l.id]: Math.max(0, (s[l.id] ?? 0) - 1) }))}>−</button>
                      <span className="qty-value">{l.remaining}</span>
                      <button className="btn small secondary" disabled={l.remaining <= 0} onClick={() => setScanned((s) => ({ ...s, [l.id]: Math.min(l.outstanding, (s[l.id] ?? 0) + 1) }))}>+</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Modal>
      )}

      {newCustomer && (
        <Modal title="New customer" onClose={() => setNewCustomer(null)}
          footer={<><button className="btn secondary" onClick={() => setNewCustomer(null)}>Cancel</button>
            <button className="btn" onClick={submitCustomer}>Create customer</button></>}>
          {formError && <div className="error">{formError}</div>}
          <div className="form-grid">
            <div style={{ gridColumn: '1 / -1' }}><label>Name *</label><input style={{ width: '100%' }} value={newCustomer.name} onChange={(e) => setNewCustomer({ ...newCustomer, name: e.target.value })} autoFocus /></div>
            <div><label>Contact</label><input value={newCustomer.contact} onChange={(e) => setNewCustomer({ ...newCustomer, contact: e.target.value })} /></div>
            <div><label>Email</label><input value={newCustomer.email} onChange={(e) => setNewCustomer({ ...newCustomer, email: e.target.value })} /></div>
            <div><label>Phone</label><input value={newCustomer.phone} onChange={(e) => setNewCustomer({ ...newCustomer, phone: e.target.value })} /></div>
            <div style={{ gridColumn: '1 / -1' }}><label>Address</label><input style={{ width: '100%' }} value={newCustomer.address} onChange={(e) => setNewCustomer({ ...newCustomer, address: e.target.value })} /></div>
          </div>
        </Modal>
      )}
    </div>
  )
}
