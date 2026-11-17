import { useEffect, useState } from 'react'
import { api } from '../api.js'
import Modal from '../components/Modal.jsx'
import { useSortable, SortTh } from '../components/sortable.jsx'

const money = (n) => `$${Number(n || 0).toFixed(2)}`

export default function Sales({ onNavigate }) {
  const [tab, setTab] = useState('sos')
  const [viewingSO, setViewingSO] = useState(null)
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
  const [newCustomer, setNewCustomer] = useState(null)
  const [formError, setFormError] = useState('')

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
                    <td><button className="linklike" onClick={() => api.getSO(so.id).then(setViewingSO).catch((e) => setError(e.message))}>{so.so_number}</button></td>
                    <td>{so.customer_name}</td>
                    <td>{new Date(so.created_at).toLocaleDateString()}</td>
                    <td><span className={`badge ${statusBadge(so.status)}`}>{so.status}</span></td>
                    <td>{so.lines.map((l) => `${l.sku} ×${l.qty_ordered} (ship ${l.qty_shipped})`).join(', ')}</td>
                    <td className="num">{money(so.total)}</td>
                    <td className="btn-row" style={{ flexWrap: 'nowrap' }}>
                      {so.status === 'confirmed' && <>
                        <button className="btn small" onClick={() => { setFormError(''); setShipping(so); setShippingWh(warehouses[0]?.id ?? '') }}>Ship</button>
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
          footer={<button className="btn secondary" onClick={() => setViewingSO(null)}>Close</button>}>
          <div className="detail-grid">
            <div><label>Status</label><span className={`badge ${statusBadge(viewingSO.status)}`}>{viewingSO.status}</span></div>
            <div><label>Created</label>{new Date(viewingSO.created_at).toLocaleString()}</div>
          </div>
          {viewingSO.note && <p className="muted">{viewingSO.note}</p>}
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
        </Modal>
      )}

      {shipping && (
        <Modal title={`Ship ${shipping.so_number}`} onClose={() => setShipping(null)}
          footer={<><button className="btn secondary" onClick={() => setShipping(null)}>Cancel</button>
            <button className="btn" onClick={submitShip}>Ship all outstanding</button></>}>
          {formError && <div className="error">{formError}</div>}
          <p className="muted" style={{ marginTop: 0 }}>Stock will be issued for every outstanding line from:</p>
          <select style={{ width: '100%' }} value={shippingWh} onChange={(e) => setShippingWh(e.target.value)}>
            {warehouses.map((w) => <option key={w.id} value={w.id}>{w.code} — {w.name}</option>)}
          </select>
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
