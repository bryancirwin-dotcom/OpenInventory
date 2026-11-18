import { useEffect, useState } from 'react'
import { api } from '../api.js'
import Modal from '../components/Modal.jsx'
import { useSortable, SortTh } from '../components/sortable.jsx'

const money = (n) => `$${Number(n || 0).toFixed(2)}`
const TERM_PRESETS = ['Net 30', 'Net 45', 'Net 60', 'Net 90', 'Due on receipt']
const emptyCatalogForm = { item_id: '', vendor_part_number: '', unit_cost: 0, lead_time_days: 0, is_preferred: false, pack_quantity: 1, price_breaks: [] }
const termOptions = (current) => TERM_PRESETS.includes(current) ? TERM_PRESETS : [...TERM_PRESETS, current]

export default function Purchasing({ onNavigate }) {
  const [tab, setTab] = useState('pos')
  const [viewingPO, setViewingPO] = useState(null)
  const [poFilter, setPoFilter] = useState('open')
  const [poEdit, setPoEdit] = useState(null)
  const [poLinesEdit, setPoLinesEdit] = useState([])
  const [poMode, setPoMode] = useState('view')
  const [emailing, setEmailing] = useState(false)
  const [showPdf, setShowPdf] = useState(false)
  const poSort = useSortable('po_number')
  const vendorSort = useSortable('name')
  const poLineSort = useSortable('sku')
  const [pos, setPos] = useState([])
  const [vendors, setVendors] = useState([])
  const [items, setItems] = useState([])
  const [warehouses, setWarehouses] = useState([])
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const [creating, setCreating] = useState(false)          // PO draft {vendor_id, note, lines:[{item_id, qty_ordered, unit_cost}]}
  const [catalogVendor, setCatalogVendor] = useState(null)  // vendor whose catalog is being managed
  const [catalogParts, setCatalogParts] = useState([])
  const [catalogForm, setCatalogForm] = useState(null)      // add/edit form state
  const [catalogBusy, setCatalogBusy] = useState(false)
  const [vendorCatalog, setVendorCatalog] = useState({})    // {vendorId: {item_id: unit_cost}}
  const [receiving, setReceiving] = useState(null)         // po being received + warehouse_id
  const [receiptQtys, setReceiptQtys] = useState({})        // {line_id: string qty}
  const [receivingWh, setReceivingWh] = useState('')
  const [newVendor, setNewVendor] = useState(null)         // {name, contact, email, phone, address}
  const [formError, setFormError] = useState('')

  async function refresh() {
    try {
      const [p, v, i, w] = await Promise.all([api.listPOs(), api.listVendors(), api.listItems(), api.listWarehouses()])
      setPos(p); setVendors(v); setItems(i); setWarehouses(w); setError('')
    } catch (e) { setError(e.message) }
  }

  useEffect(() => { refresh() }, [])

  async function ensureVendorCatalog(vendorId) {
    if (!vendorId) return
    if (vendorCatalog[vendorId]) return
    try {
      const rows = await api.listVendorParts(vendorId)
      setVendorCatalog((c) => ({ ...c, [vendorId]: Object.fromEntries(rows.map((r) => [r.item_id, r.unit_cost])) }))
    } catch { /* non-fatal */ }
  }

  function catalogCost(vendorId, itemId) {
    return vendorCatalog[vendorId]?.[itemId]
  }

  async function openCatalog(vendor) {
    setFormError('')
    setCatalogVendor(vendor)
    setCatalogForm(null)
    try {
      setCatalogParts(await api.listVendorParts(vendor.id))
    } catch (e) { setFormError(e.message) }
  }

  async function saveCatalogEntry() {
    if (!catalogForm || !catalogVendor) return
    setCatalogBusy(true)
    setFormError('')
    try {
      const payload = {
        item_id: Number(catalogForm.item_id),
        vendor_part_number: catalogForm.vendor_part_number.trim(),
        unit_cost: Number(catalogForm.unit_cost) || 0,
        lead_time_days: Number(catalogForm.lead_time_days) || 0,
        is_preferred: !!catalogForm.is_preferred,
        pack_quantity: Number(catalogForm.pack_quantity) || 1,
        price_breaks: (catalogForm.price_breaks ?? [])
          .map((b) => ({ min_qty: Number(b.min_qty), unit_cost: Number(b.unit_cost) }))
          .filter((b) => Number.isFinite(b.min_qty) && b.min_qty > 0),
      }
      if (catalogForm.id) await api.updateVendorPart(catalogVendor.id, catalogForm.id, payload)
      else await api.addVendorPart(catalogVendor.id, payload)
      setCatalogForm(null)
      setCatalogParts(await api.listVendorParts(catalogVendor.id))
      setVendorCatalog((c) => { const next = { ...c }; delete next[catalogVendor.id]; return next })
      setNotice('Vendor catalog saved.')
    } catch (e) { setFormError(e.message) } finally { setCatalogBusy(false) }
  }

  async function removeCatalogEntry(partId) {
    if (!confirm('Remove this part from the vendor catalog?')) return
    setFormError('')
    try {
      await api.deleteVendorPart(catalogVendor.id, partId)
      setCatalogParts(await api.listVendorParts(catalogVendor.id))
      setVendorCatalog((c) => {
        const next = { ...c }
        delete next[catalogVendor.id]
        return next
      })
    } catch (e) { setFormError(e.message) }
  }

  async function openPO(poId) {
    setFormError('')
    try {
      const p = await api.getPO(poId)
      setViewingPO(p)
      setShowPdf(false)
      setPoMode('view')
      ensureVendorCatalog(p.vendor_id)
      setPoEdit({ vendor_id: p.vendor_id, terms: p.terms, required_date: p.required_date, promised_date: p.promised_date, note: p.note })
      setPoLinesEdit(p.lines.map((l) => ({
        key: `l${l.id}`, item_id: l.item_id, qty_ordered: l.qty_ordered, unit_cost: l.unit_cost,
        qty_received: l.qty_received, sku: l.sku, item_name: l.item_name,
      })))
    } catch (e) { setError(e.message) }
  }

  async function savePOEdit() {
    setFormError('')
    for (const l of poLinesEdit) {
      if (!(Number(l.qty_ordered) > 0)) { setFormError('Every line needs a qty greater than zero'); return }
      if (Number(l.qty_ordered) < Number(l.qty_received || 0)) { setFormError(`${l.sku} cannot go below its received qty (${l.qty_received})`); return }
    }
    try {
      const updated = await api.updatePO(viewingPO.id, {
        vendor_id: poEdit.vendor_id ? Number(poEdit.vendor_id) : undefined,
        terms: poEdit.terms,
        required_date: poEdit.required_date,
        promised_date: poEdit.promised_date,
        note: poEdit.note,
        lines: poLinesEdit.map((l) => ({ item_id: Number(l.item_id), qty_ordered: Number(l.qty_ordered), unit_cost: Number(l.unit_cost) })),
      })
      setViewingPO(updated)
      setPoMode('view')
      setPoEdit({ vendor_id: updated.vendor_id, terms: updated.terms, required_date: updated.required_date, promised_date: updated.promised_date, note: updated.note })
      setPoLinesEdit(updated.lines.map((l) => ({
        key: `l${l.id}`, item_id: l.item_id, qty_ordered: l.qty_ordered, unit_cost: l.unit_cost,
        qty_received: l.qty_received, sku: l.sku, item_name: l.item_name,
      })))
      setNotice('Purchase order saved. Edit logged with a timestamp.')
      refresh()
    } catch (e) { setFormError(e.message) }
  }

  async function discardPOEdit() {
    if (viewingPO) await openPO(viewingPO.id)
  }

  function setPoLine(key, patch) {
    setPoLinesEdit((rows) => rows.map((l) => (l.key === key ? { ...l, ...patch } : l)))
  }

  function addPoLine() {
    const it = items.find((i) => i.is_active) ?? items[0]
    setPoLinesEdit((rows) => [...rows, {
      key: `new${Date.now()}`, item_id: it?.id ?? '', qty_ordered: 1,
      unit_cost: it?.unit_cost ?? 0, qty_received: 0, sku: it?.sku ?? '', item_name: it?.name ?? '',
    }])
  }

  function removePoLine(key) {
    setPoLinesEdit((rows) => rows.filter((l) => l.key !== key))
  }

  async function emailPurchaseOrder() {
    if (!window.confirm(`Email purchase order ${viewingPO.po_number} to ${viewingPO.vendor_name}?`)) return
    setEmailing(true)
    setFormError('')
    try {
      await api.emailPO(viewingPO.id)
      setNotice(`Emailed ${viewingPO.po_number} to the vendor.`)
    } catch (e) { setFormError(e.message) } finally { setEmailing(false) }
  }

  function startCreate() {
    setFormError('')
    const firstVendorId = vendors[0]?.id ?? ''
    ensureVendorCatalog(firstVendorId)
    setCreating({ vendor_id: firstVendorId, note: '', terms: 'Net 30', required_date: '', promised_date: '', lines: [{ item_id: items[0]?.id ?? '', qty_ordered: 1, unit_cost: items[0]?.unit_cost ?? 0 }] })
  }

  async function submitPO() {
    setFormError('')
    try {
      await api.createPO({
        vendor_id: Number(creating.vendor_id),
        note: creating.note,
        terms: creating.terms,
        required_date: creating.required_date,
        promised_date: creating.promised_date,
        lines: creating.lines.map((l) => ({ item_id: Number(l.item_id), qty_ordered: Number(l.qty_ordered), unit_cost: Number(l.unit_cost) })),
      })
      setCreating(false)
      setNotice('Purchase order created.')
      refresh()
    } catch (e) { setFormError(e.message) }
  }

  function openReceive(po) {
    setFormError('')
    setReceiving(po)
    setReceivingWh(warehouses[0]?.id ?? '')
    setReceiptQtys(Object.fromEntries(po.lines.map((l) => [l.id, String(l.qty_ordered - l.qty_received)])))
  }

  async function submitReceive() {
    setFormError('')
    const receipts = {}
    for (const l of receiving.lines) {
      const outstanding = l.qty_ordered - l.qty_received
      const raw = receiptQtys[l.id]
      const qty = raw === '' ? 0 : Number(raw)
      if (!Number.isFinite(qty) || qty < 0) {
        setFormError(`Invalid qty for ${l.sku}`)
        return
      }
      if (qty > outstanding + 1e-9) {
        setFormError(`Cannot receive ${qty} of ${l.sku} — only ${outstanding} outstanding`)
        return
      }
      if (qty > 0) receipts[l.id] = qty
    }
    if (Object.keys(receipts).length === 0) {
      setFormError('Enter at least one line to receive')
      return
    }
    try {
      const updated = await api.receivePO(receiving.id, Number(receivingWh), receipts)
      const got = Object.values(receipts).reduce((a, b) => a + b, 0)
      setReceiving(null)
      setNotice(`Received ${got} unit(s) against ${updated.po_number}.`)
      refresh()
    } catch (e) { setFormError(e.message) }
  }

  async function submitVendor() {
    try {
      await api.createVendor(newVendor)
      setNewVendor(null)
      refresh()
    } catch (e) { setFormError(e.message) }
  }

  const statusBadge = (s) => ({ draft: 'gray', ordered: 'amber', received: 'green', cancelled: 'red' }[s] ?? 'gray')

  // Category counts for the PO filter tabs ("open" = draft + ordered)
  const poCounts = {
    open: pos.filter((p) => p.status === 'draft' || p.status === 'ordered').length,
    received: pos.filter((p) => p.status === 'received').length,
    cancelled: pos.filter((p) => p.status === 'cancelled').length,
    all: pos.length,
  }
  const filteredPOs = pos.filter((p) => {
    if (poFilter === 'open') return p.status === 'draft' || p.status === 'ordered'
    if (poFilter === 'all') return true
    return p.status === poFilter
  })

  return (
    <div>
      <h1>Purchasing</h1>
      <p className="subtitle">Raise purchase orders, receive goods, manage vendors</p>

      <div className="toolbar">
        <button className={`btn ${tab === 'pos' ? '' : 'secondary'}`} onClick={() => setTab('pos')}>Purchase orders</button>
        <button className={`btn ${tab === 'vendors' ? '' : 'secondary'}`} onClick={() => setTab('vendors')}>Vendors ({vendors.length})</button>
      </div>

      {error && <div className="error">{error}</div>}
      {notice && <div className="notice" onClick={() => setNotice('')}>{notice} (click to dismiss)</div>}

      {tab === 'pos' && (
        <>
          <div className="toolbar">
            <button className="btn" onClick={startCreate} disabled={!vendors.length || !items.length}>+ New purchase order</button>
            <div className="filter-group" role="tablist" aria-label="PO category">
              {[['open', 'Open'], ['received', 'Received'], ['all', 'All'], ['cancelled', 'Cancelled']].map(([key, label]) => (
                <button key={key} role="tab" aria-selected={poFilter === key}
                        className={`chip ${poFilter === key ? 'active' : ''}`}
                        onClick={() => setPoFilter(key)}>
                  {label} <span className="chip-count">{poCounts[key]}</span>
                </button>
              ))}
            </div>
          </div>
          <div className="panel" style={{ padding: 0, overflow: 'auto' }}>
            <table>
              <thead><tr>
                <SortTh label="PO #" col="po_number" sort={poSort} />
                <SortTh label="Vendor" col="vendor_name" sort={poSort} />
                <SortTh label="Created" col="created_at" sort={poSort} />
                <SortTh label="Status" col="status" sort={poSort} />
                <th>Lines</th>
                <SortTh label="Total" col="total" sort={poSort} align="right" />
                <th></th>
              </tr></thead>
              <tbody>
                {poSort.sort(filteredPOs).map((po) => (
                  <tr key={po.id}>
                    <td><button className="linklike" onClick={() => openPO(po.id)}>{po.po_number}</button></td>
                    <td>{po.vendor_name}</td>
                    <td>{new Date(po.created_at).toLocaleDateString()}</td>
                    <td><span className={`badge ${statusBadge(po.status)}`}>{po.status}</span></td>
                    <td>{po.lines.map((l) => `${l.sku} ×${l.qty_ordered} (recd ${l.qty_received})`).join(', ')}</td>
                    <td className="num">{money(po.total)}</td>
                    <td className="btn-row" style={{ flexWrap: 'nowrap' }}>
                      {po.status === 'ordered' && <>
                        <button className="btn small" onClick={() => openReceive(po)}>Receive</button>
                        <button className="btn small danger" onClick={() => api.cancelPO(po.id).then(refresh).catch((e) => setError(e.message))}>Cancel</button>
                      </>}
                    </td>
                  </tr>
                ))}
                {filteredPOs.length === 0 && <tr><td colSpan={7} className="muted" style={{ padding: 20, textAlign: 'center' }}>No purchase orders in this category.</td></tr>}
              </tbody>
            </table>
          </div>
        </>
      )}

      {tab === 'vendors' && (
        <>
          <div className="toolbar"><button className="btn" onClick={() => { setFormError(''); setNewVendor({ name: '', contact: '', email: '', phone: '', address: '' }) }}>+ New vendor</button></div>
          <div className="panel" style={{ padding: 0, overflow: 'auto' }}>
            <table>
              <thead><tr>
                <SortTh label="Name" col="name" sort={vendorSort} />
                <SortTh label="Contact" col="contact" sort={vendorSort} />
                <SortTh label="Email" col="email" sort={vendorSort} />
                <SortTh label="Phone" col="phone" sort={vendorSort} />
                <th></th>
              </tr></thead>
              <tbody>
                {vendorSort.sort(vendors).map((v) => (
                  <tr key={v.id}>
                    <td><strong>{v.name}</strong></td>
                    <td>{v.contact}</td><td>{v.email}</td><td>{v.phone}</td>
                    <td><button className="btn small secondary" onClick={() => openCatalog(v)}>Catalog</button></td>
                  </tr>
                ))}
                {vendors.length === 0 && <tr><td colSpan={5} className="muted" style={{ padding: 20, textAlign: 'center' }}>No vendors yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </>
      )}

      {creating && (
        <Modal title="New purchase order" onClose={() => setCreating(false)}
          footer={<><button className="btn secondary" onClick={() => setCreating(false)}>Cancel</button>
            <button className="btn" onClick={submitPO}>Create PO</button></>}>
          {formError && <div className="error">{formError}</div>}
          <div className="form-row"><label>Vendor *</label>
            <select style={{ width: '100%' }} value={creating.vendor_id} onChange={(e) => { ensureVendorCatalog(e.target.value); setCreating({ ...creating, vendor_id: e.target.value }) }}>
              {vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
            </select>
          </div>
          <div className="form-grid">
            <div><label>Required by</label><input type="date" style={{ width: '100%' }} value={creating.required_date} onChange={(e) => setCreating({ ...creating, required_date: e.target.value })} /></div>
            <div><label>Promised date</label><input type="date" style={{ width: '100%' }} value={creating.promised_date} onChange={(e) => setCreating({ ...creating, promised_date: e.target.value })} /></div>
            <div><label>Terms</label>
              <select style={{ width: '100%' }} value={creating.terms} onChange={(e) => setCreating({ ...creating, terms: e.target.value })}>
                {TERM_PRESETS.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </div>
          </div>
          <label>Lines</label>
          {creating.lines.map((line, idx) => (
            <div key={idx} className="form-grid" style={{ marginBottom: 6, alignItems: 'end' }}>
              <div><select value={line.item_id} onChange={(e) => {
                const it = items.find((i) => i.id === Number(e.target.value))
                const lines = [...creating.lines]; lines[idx] = { ...line, item_id: e.target.value, unit_cost: catalogCost(creating.vendor_id, it?.id) ?? it?.unit_cost ?? 0 }; setCreating({ ...creating, lines })
              }}>{items.map((i) => <option key={i.id} value={i.id}>{i.sku} — {i.name}</option>)}</select></div>
              <div><input type="number" min="0" step="any" placeholder="Qty" value={line.qty_ordered} onChange={(e) => { const lines = [...creating.lines]; lines[idx] = { ...line, qty_ordered: e.target.value }; setCreating({ ...creating, lines }) }} /></div>
              <div><input type="number" min="0" step="0.01" placeholder="Unit cost" value={line.unit_cost} onChange={(e) => { const lines = [...creating.lines]; lines[idx] = { ...line, unit_cost: e.target.value }; setCreating({ ...creating, lines }) }} /></div>
              <div><button className="btn small danger" onClick={() => setCreating({ ...creating, lines: creating.lines.filter((_, i) => i !== idx) })}>✕</button></div>
            </div>
          ))}
          <button className="btn small secondary" onClick={() => setCreating({ ...creating, lines: [...creating.lines, { item_id: items[0]?.id ?? '', qty_ordered: 1, unit_cost: 0 }] })}>+ Add line</button>
          <div className="form-row mt"><label>Note</label><input style={{ width: '100%' }} value={creating.note} onChange={(e) => setCreating({ ...creating, note: e.target.value })} /></div>
        </Modal>
      )}

      {viewingPO && (
        <Modal title={`${viewingPO.po_number} — ${viewingPO.vendor_name}`} onClose={() => setViewingPO(null)}
          size={showPdf || poMode === 'edit' ? 'wide' : 'default'}
          footer={poMode === 'edit' ? <>
            <button className="btn secondary" onClick={discardPOEdit}>Discard changes</button>
            <button className="btn" onClick={savePOEdit}>Save PO</button>
          </> : <>
            <button className="btn secondary" onClick={() => setShowPdf((v) => !v)}>{showPdf ? 'Hide PDF' : 'View PDF'}</button>
            <a className="btn secondary" href={`/api/purchase-orders/${viewingPO.id}/pdf?download=1`}>Download PDF</a>
            <button className="btn secondary" disabled={emailing} onClick={emailPurchaseOrder}>{emailing ? 'Sending…' : 'Email to vendor'}</button>
            <button className="btn secondary" onClick={() => setPoMode('edit')}>Edit PO</button>
            <button className="btn" onClick={() => setViewingPO(null)}>Close</button>
          </>}>
          {showPdf ? (
            <iframe src={`/api/purchase-orders/${viewingPO.id}/pdf`} title="Purchase order PDF" className="pdf-frame" />
          ) : poMode === 'edit' ? (
          <>
          {formError && <div className="error">{formError}</div>}
          {viewingPO.lines?.some((l) => l.qty_received > 0) && (
            <div className="notice amber-notice">This PO has received quantities — received lines can't be removed or reduced below the received qty.</div>
          )}
          <div className="detail-grid">
            <div style={{ gridColumn: '1 / -1' }}><label>Vendor *</label>
              <select style={{ width: '100%' }} value={poEdit?.vendor_id ?? ''} onChange={(e) => { ensureVendorCatalog(e.target.value); setPoEdit({ ...poEdit, vendor_id: e.target.value }) }}>
                {vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
              </select>
            </div>
            <div><label>Required by</label><input type="date" style={{ width: '100%' }} value={poEdit?.required_date ?? ''} onChange={(e) => setPoEdit({ ...poEdit, required_date: e.target.value })} /></div>
            <div><label>Promised date</label><input type="date" style={{ width: '100%' }} value={poEdit?.promised_date ?? ''} onChange={(e) => setPoEdit({ ...poEdit, promised_date: e.target.value })} /></div>
            <div><label>Terms</label>
              <select style={{ width: '100%' }} value={poEdit?.terms ?? 'Net 30'} onChange={(e) => setPoEdit({ ...poEdit, terms: e.target.value })}>
                {termOptions(poEdit?.terms ?? 'Net 30').map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </div>
            <div><label>Note</label><input style={{ width: '100%' }} value={poEdit?.note ?? ''} onChange={(e) => setPoEdit({ ...poEdit, note: e.target.value })} placeholder="Delivery instructions, references…" /></div>
          </div>

          <label>Lines</label>
          <div style={{ overflow: 'auto' }}>
            <table>
              <thead><tr><th>Part</th><th className="num">Qty</th><th className="num">Recd</th><th className="num">Unit cost</th><th className="num">Amount</th><th></th></tr></thead>
              <tbody>
                {poLinesEdit.map((l) => (
                  <tr key={l.key}>
                    <td>
                      <select
                        value={l.item_id}
                        disabled={Number(l.qty_received) > 0}
                        onChange={(e) => {
                          const it = items.find((i) => i.id === Number(e.target.value))
                          setPoLine(l.key, { item_id: e.target.value, sku: it?.sku ?? '', item_name: it?.name ?? '', unit_cost: catalogCost(poEdit?.vendor_id, it?.id) ?? l.unit_cost ?? it?.unit_cost ?? 0 })
                        }}>
                        {items.map((i) => <option key={i.id} value={i.id}>{i.sku} — {i.name}</option>)}
                      </select>
                    </td>
                    <td className="num"><input type="number" min="0" step="any" style={{ width: 70 }} value={l.qty_ordered}
                      onChange={(e) => setPoLine(l.key, { qty_ordered: e.target.value })} /></td>
                    <td className="num">{l.qty_received ?? 0}</td>
                    <td className="num"><input type="number" min="0" step="0.01" style={{ width: 90 }} value={l.unit_cost}
                      onChange={(e) => setPoLine(l.key, { unit_cost: e.target.value })} /></td>
                    <td className="num">{money(Number(l.qty_ordered || 0) * Number(l.unit_cost || 0))}</td>
                    <td><button className="btn small danger" disabled={Number(l.qty_received) > 0} title={Number(l.qty_received) > 0 ? 'Line has received qty' : 'Remove line'} onClick={() => removePoLine(l.key)}>✕</button></td>
                  </tr>
                ))}
                {poLinesEdit.length === 0 && <tr><td colSpan={6} className="muted" style={{ padding: 12, textAlign: 'center' }}>No lines — add one below.</td></tr>}
              </tbody>
              <tfoot>
                <tr><td colSpan={4} style={{ textAlign: 'right', fontWeight: 700 }}>Total</td>
                  <td className="num" style={{ fontWeight: 700 }}>{money(poLinesEdit.reduce((a, l) => a + Number(l.qty_ordered || 0) * Number(l.unit_cost || 0), 0))}</td><td /></tr>
              </tfoot>
            </table>
          </div>
          <button className="btn small secondary mt" onClick={addPoLine}>+ Add line</button>
          </>
        ) : (
          <>
          {formError && <div className="error">{formError}</div>}
          <div className="detail-grid">
            <div><label>Status</label><span className={`badge ${statusBadge(viewingPO.status)}`}>{viewingPO.status}</span></div>
            <div><label>Created</label>{new Date(viewingPO.created_at).toLocaleString()}</div>
            <div><label>Required by</label>{viewingPO.required_date || '—'}</div>
            <div><label>Promised</label>{viewingPO.promised_date || '—'}</div>
            <div><label>Terms</label>{viewingPO.terms}</div>
            <div><label>Note</label>{viewingPO.note || '—'}</div>
          </div>
          <table className="mt">
            <thead><tr>
              <SortTh label="SKU" col="sku" sort={poLineSort} />
              <SortTh label="Item" col="item_name" sort={poLineSort} />
              <SortTh label="Qty" col="qty_ordered" sort={poLineSort} align="right" />
              <SortTh label="Recd" col="qty_received" sort={poLineSort} align="right" />
              <SortTh label="Unit cost" col="unit_cost" sort={poLineSort} align="right" />
              <th className="num">Amount</th>
            </tr></thead>
            <tbody>
              {poLineSort.sort(viewingPO.lines).map((l) => (
                <tr key={l.id}>
                  <td><button className="linklike" onClick={() => { setViewingPO(null); onNavigate?.('partDetail', l.item_id) }}>{l.sku}</button></td>
                  <td>{l.item_name}</td>
                  <td className="num">{l.qty_ordered}</td>
                  <td className="num">{l.qty_received}</td>
                  <td className="num">{money(l.unit_cost)}</td>
                  <td className="num">{money(l.qty_ordered * l.unit_cost)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr><td colSpan={5} style={{ textAlign: 'right', fontWeight: 700 }}>Total</td><td className="num" style={{ fontWeight: 700 }}>{money(viewingPO.total)}</td></tr>
            </tfoot>
          </table>
          <div className="panel revisions mt">
            <h2>Edit history</h2>
            {viewingPO.revisions?.length ? (
              <ul className="revisions-list">
                {viewingPO.revisions.map((r) => (
                  <li key={r.id}>
                    <span className="rev-time">{new Date(r.changed_at).toLocaleString()}</span>
                    <span className="rev-summary">{r.summary}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">No edits yet — this matches the original version.</p>
            )}
          </div>
          </>
        )}
        </Modal>
      )}

      {catalogVendor && (
        <Modal title={`Vendor catalog — ${catalogVendor.name}`} onClose={() => setCatalogVendor(null)} size="wide"
          footer={<button className="btn secondary" onClick={() => setCatalogVendor(null)}>Close</button>}>
          {formError && <div className="error">{formError}</div>}

          <div className="panel" style={{ marginTop: 0 }}>
            <h2>{catalogForm?.id ? 'Edit catalog entry' : 'Add part to this vendor'}</h2>
            <div className="form-grid">
              <div style={{ gridColumn: '1 / -1' }}><label>Item *</label>
                <select style={{ width: '100%' }} value={catalogForm?.item_id ?? ''} onChange={(e) => setCatalogForm({ ...(catalogForm ?? emptyCatalogForm), item_id: e.target.value })}>
                  <option value="">Pick an item…</option>
                  {items.map((i) => <option key={i.id} value={i.id}>{i.sku} — {i.name}</option>)}
                </select>
              </div>
              <div><label>Vendor part #</label><input value={catalogForm?.vendor_part_number ?? ''} onChange={(e) => setCatalogForm({ ...(catalogForm ?? emptyCatalogForm), vendor_part_number: e.target.value })} /></div>
              <div><label>Unit cost ($)</label><input type="number" step="0.01" min="0" value={catalogForm?.unit_cost ?? 0} onChange={(e) => setCatalogForm({ ...(catalogForm ?? emptyCatalogForm), unit_cost: e.target.value })} /></div>
              <div><label>Pack quantity</label><input type="number" step="any" min="0.01" value={catalogForm?.pack_quantity ?? 1} onChange={(e) => setCatalogForm({ ...(catalogForm ?? emptyCatalogForm), pack_quantity: e.target.value })} /></div>
              <div><label>Lead time (days)</label><input type="number" min="0" step="1" value={catalogForm?.lead_time_days ?? 0} onChange={(e) => setCatalogForm({ ...(catalogForm ?? emptyCatalogForm), lead_time_days: e.target.value })} /></div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, paddingTop: 18 }}>
                <input type="checkbox" id="pref" checked={!!catalogForm?.is_preferred} onChange={(e) => setCatalogForm({ ...(catalogForm ?? emptyCatalogForm), is_preferred: e.target.checked })} />
                <label htmlFor="pref" style={{ margin: 0 }}>Preferred vendor for this item</label>
              </div>
            </div>

            <div className="form-row">
              <label>Price breaks (optional)</label>
              {(catalogForm?.price_breaks ?? []).map((b, i) => (
                <div key={i} className="form-grid" style={{ marginBottom: 6, alignItems: 'end' }}>
                  <div><label>Min qty</label><input type="number" step="any" min="0" value={b.min_qty} onChange={(e) => { const pb = [...(catalogForm?.price_breaks ?? [])]; pb[i] = { ...pb[i], min_qty: e.target.value }; setCatalogForm({ ...(catalogForm ?? emptyCatalogForm), price_breaks: pb }) }} /></div>
                  <div><label>Unit cost at that break</label><input type="number" step="0.01" min="0" value={b.unit_cost} onChange={(e) => { const pb = [...(catalogForm?.price_breaks ?? [])]; pb[i] = { ...pb[i], unit_cost: e.target.value }; setCatalogForm({ ...(catalogForm ?? emptyCatalogForm), price_breaks: pb }) }} /></div>
                  <div><button className="btn small danger" onClick={() => setCatalogForm({ ...(catalogForm ?? emptyCatalogForm), price_breaks: (catalogForm?.price_breaks ?? []).filter((_, j) => j !== i) })}>✕</button></div>
                </div>
              ))}
              <button className="btn small secondary" onClick={() => setCatalogForm({ ...(catalogForm ?? emptyCatalogForm), price_breaks: [...(catalogForm?.price_breaks ?? []), { min_qty: 100, unit_cost: 0 }] })}>+ Add price break</button>
            </div>
            <div className="btn-row">
              <button className="btn" disabled={!catalogForm?.item_id || catalogBusy} onClick={saveCatalogEntry}>
                {catalogBusy ? 'Saving…' : (catalogForm?.id ? 'Save changes' : 'Add to catalog')}
              </button>
              {catalogForm && <button className="btn secondary" onClick={() => setCatalogForm(null)}>Clear form</button>}
            </div>
          </div>

          <div className="panel" style={{ padding: 0, overflow: 'auto' }}>
            <table>
              <thead><tr><th>SKU</th><th>Part #</th><th className="num">Cost</th><th className="num">Pack qty</th><th className="num">Price breaks</th><th className="num">Lead (days)</th><th>Preferred</th><th></th></tr></thead>
              <tbody>
                {catalogParts.map((p) => (
                  <tr key={p.id}>
                    <td><button className="linklike" onClick={() => onNavigate?.('partDetail', p.item_id)}>{p.sku}</button></td>
                    <td>{p.vendor_part_number || <span className="muted">—</span>}</td>
                    <td className="num">${Number(p.unit_cost).toFixed(2)}</td>
                    <td className="num">{p.pack_quantity && p.pack_quantity !== 1 ? p.pack_quantity : '—'}</td>
                    <td className="num">{(p.price_breaks ?? []).length ? (p.price_breaks).map((b) => `≥${b.min_qty} → $${Number(b.unit_cost).toFixed(2)}`).join(', ') : <span className="muted">—</span>}</td>
                    <td className="num">{p.lead_time_days}</td>
                    <td>{p.is_preferred ? <span className="badge green">preferred</span> : ''}</td>
                    <td className="btn-row" style={{ flexWrap: 'nowrap' }}>
                      <button className="btn small secondary" onClick={() => setCatalogForm({ ...p })}>Edit</button>
                      <button className="btn small danger" onClick={() => removeCatalogEntry(p.id)}>✕</button>
                    </td>
                  </tr>
                ))}
                {catalogParts.length === 0 && <tr><td colSpan={8} className="muted" style={{ padding: 20, textAlign: 'center' }}>No parts in this vendor's catalog yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </Modal>
      )}

      {receiving && (
        <Modal title={`Receive ${receiving.po_number} — partial receipts supported`} onClose={() => setReceiving(null)} size="wide"
          footer={<><button className="btn secondary" onClick={() => setReceiving(null)}>Cancel</button>
            <button className="btn" onClick={submitReceive}>Receive entered quantities</button></>}>
          {formError && <div className="error">{formError}</div>}
          <p className="muted" style={{ marginTop: 0 }}>Enter the quantity you're receiving today per line — full or partial. Lines left at 0 won't be received.</p>
          <div className="toolbar" style={{ marginBottom: 8 }}>
            <button type="button" className="btn small secondary" onClick={() => setReceiptQtys(Object.fromEntries(receiving.lines.map((l) => [l.id, String(l.qty_ordered - l.qty_received)])))}>Fill all outstanding</button>
            <button type="button" className="btn small secondary" onClick={() => setReceiptQtys(Object.fromEntries(receiving.lines.map((l) => [l.id, '0'])))}>Clear all</button>
          </div>
          <div style={{ overflow: 'auto' }}>
            <table>
              <thead><tr><th>SKU</th><th>Item</th><th className="num">Ordered</th><th className="num">Received</th><th className="num">Outstanding</th><th className="num">Receiving now</th></tr></thead>
              <tbody>
                {receiving.lines.map((l) => {
                  const outstanding = l.qty_ordered - l.qty_received
                  return (
                    <tr key={l.id} style={outstanding <= 0 ? { opacity: 0.45 } : undefined}>
                      <td><strong>{l.sku}</strong></td>
                      <td>{l.item_name}</td>
                      <td className="num">{l.qty_ordered}</td>
                      <td className="num">{l.qty_received}</td>
                      <td className="num">{outstanding}</td>
                      <td className="num">
                        <input
                          type="number" step="any" min="0" max={outstanding}
                          style={{ width: 90 }}
                          disabled={outstanding <= 0}
                          value={receiptQtys[l.id] ?? ''}
                          onChange={(e) => setReceiptQtys({ ...receiptQtys, [l.id]: e.target.value })}
                        />
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <div className="form-row mt"><label>Receive into warehouse</label>
            <select style={{ width: '100%' }} value={receivingWh} onChange={(e) => setReceivingWh(e.target.value)}>
              {warehouses.map((w) => <option key={w.id} value={w.id}>{w.code} — {w.name}</option>)}
            </select>
          </div>
        </Modal>
      )}

      {newVendor && (
        <Modal title="New vendor" onClose={() => setNewVendor(null)}
          footer={<><button className="btn secondary" onClick={() => setNewVendor(null)}>Cancel</button>
            <button className="btn" onClick={submitVendor}>Create vendor</button></>}>
          {formError && <div className="error">{formError}</div>}
          <div className="form-grid">
            <div style={{ gridColumn: '1 / -1' }}><label>Name *</label><input style={{ width: '100%' }} value={newVendor.name} onChange={(e) => setNewVendor({ ...newVendor, name: e.target.value })} autoFocus /></div>
            <div><label>Contact</label><input value={newVendor.contact} onChange={(e) => setNewVendor({ ...newVendor, contact: e.target.value })} /></div>
            <div><label>Email</label><input value={newVendor.email} onChange={(e) => setNewVendor({ ...newVendor, email: e.target.value })} /></div>
            <div><label>Phone</label><input value={newVendor.phone} onChange={(e) => setNewVendor({ ...newVendor, phone: e.target.value })} /></div>
            <div style={{ gridColumn: '1 / -1' }}><label>Address</label><input style={{ width: '100%' }} value={newVendor.address} onChange={(e) => setNewVendor({ ...newVendor, address: e.target.value })} /></div>
          </div>
        </Modal>
      )}
    </div>
  )
}
