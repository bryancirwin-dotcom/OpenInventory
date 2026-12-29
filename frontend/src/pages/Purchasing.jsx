import { useEffect, useState } from 'react'
import { api } from '../api.js'
import Modal from '../components/Modal.jsx'
import { useSortable, SortTh } from '../components/sortable.jsx'

const money = (n) => `$${Number(n || 0).toFixed(2)}`
const signedMoney = (n) => `${Number(n) < 0 ? '-' : '+'}${money(Math.abs(Number(n || 0)))}`
const coBadge = (s) => ({ draft: 'amber', approved: 'green', rejected: 'red' }[s] ?? 'gray')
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
  const rfqSort = useSortable('rfq_number')
  const [pos, setPos] = useState([])
  const [vendors, setVendors] = useState([])
  const [items, setItems] = useState([])
  const [warehouses, setWarehouses] = useState([])
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [rfqs, setRfqs] = useState([])
  const [rfqFilter, setRfqFilter] = useState('open')
  const [rfqCreating, setRfqCreating] = useState(null)   // {vendor_id, due_date, note, lines:[...]}
  const [rfqView, setRfqView] = useState(null)           // fetched RFQ being viewed / edited
  const [rfqBusy, setRfqBusy] = useState(false)

  const [creating, setCreating] = useState(false)          // PO draft {vendor_id, job_number, note, lines:[{item_id, qty_ordered, unit_cost}]}
  const [catalogVendor, setCatalogVendor] = useState(null)  // vendor whose catalog is being managed
  const [catalogParts, setCatalogParts] = useState([])
  const [catalogForm, setCatalogForm] = useState(null)      // add/edit form state
  const [catalogBusy, setCatalogBusy] = useState(false)
  const [vendorCatalog, setVendorCatalog] = useState({})    // {vendorId: {item_id: unit_cost}}
  const [receiving, setReceiving] = useState(null)         // po being received + warehouse_id
  const [receiptQtys, setReceiptQtys] = useState({})        // {line_id: string qty}
  const [receivingWh, setReceivingWh] = useState('')
  const [vendorForm, setVendorForm] = useState(null)         // {id?, name, contact, email, phone, address, website}
  const [vendorImportBusy, setVendorImportBusy] = useState(false)
  const [formError, setFormError] = useState('')
  const [coCreating, setCoCreating] = useState(null)       // {reason, note, lines:[{item_id, qty_after, cost_after, ...}]}
  const [coBusy, setCoBusy] = useState(false)
  const draftCO = viewingPO?.change_orders?.find((c) => c.status === 'draft') ?? null

  async function refresh() {
    try {
      const [p, v, i, w, r] = await Promise.all([
        api.listPOs(), api.listVendors(), api.listItems(), api.listWarehouses(), api.listRFQs(),
      ])
      setPos(p); setVendors(v); setItems(i); setWarehouses(w); setRfqs(r); setError('')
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

  function syncPOEditor(p) {
    setPoEdit({ vendor_id: p.vendor_id, job_number: p.job_number || '', terms: p.terms, required_date: p.required_date, promised_date: p.promised_date, note: p.note, ship_to_address: p.ship_to_address || '' })
    setPoLinesEdit(p.lines.map((l) => ({
      key: `l${l.id}`, item_id: l.item_id, qty_ordered: l.qty_ordered, unit_cost: l.unit_cost,
      qty_received: l.qty_received, sku: l.sku, item_name: l.item_name,
    })))
  }

  async function openPO(poId) {
    setFormError('')
    try {
      const p = await api.getPO(poId)
      setViewingPO(p)
      setShowPdf(false)
      setPoMode('view')
      setCoCreating(null)
      ensureVendorCatalog(p.vendor_id)
      syncPOEditor(p)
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
        job_number: poEdit.job_number,
        terms: poEdit.terms,
        required_date: poEdit.required_date,
        promised_date: poEdit.promised_date,
        note: poEdit.note,
        ship_to_address: poEdit.ship_to_address || '',
        lines: poLinesEdit.map((l) => ({ item_id: Number(l.item_id), qty_ordered: Number(l.qty_ordered), unit_cost: Number(l.unit_cost) })),
      })
      setViewingPO(updated)
      setPoMode('view')
      syncPOEditor(updated)
      setNotice('Purchase order saved. Edit logged with a timestamp.')
      refresh()
    } catch (e) { setFormError(e.message) }
  }

  async function discardPOEdit() {
    if (viewingPO) await openPO(viewingPO.id)
  }

  function openChangeOrder() {
    setFormError('')
    setCoCreating({
      reason: '', note: '',
      lines: viewingPO.lines.map((l) => ({
        key: `co${l.id}`, item_id: l.item_id, sku: l.sku, item_name: l.item_name,
        qty_before: l.qty_ordered, qty_after: l.qty_ordered,
        cost_before: l.unit_cost, cost_after: l.unit_cost,
      })),
    })
  }

  function setCoLine(key, patch) {
    setCoCreating((c) => ({ ...c, lines: c.lines.map((l) => (l.key === key ? { ...l, ...patch } : l)) }))
  }

  function addCoLine() {
    const used = new Set((coCreating?.lines ?? []).map((l) => Number(l.item_id)))
    const it = items.find((i) => i.is_active && !used.has(i.id)) ?? items.find((i) => !used.has(i.id))
    setCoCreating((c) => ({ ...c, lines: [...c.lines, {
      key: `conew${Date.now()}`, item_id: it?.id ?? '', sku: it?.sku ?? '', item_name: it?.name ?? '',
      qty_before: 0, qty_after: 1, cost_before: 0,
      cost_after: catalogCost(viewingPO.vendor_id, it?.id) ?? it?.unit_cost ?? 0,
    }] }))
  }

  async function submitChangeOrder() {
    setFormError('')
    if (!(coCreating.reason || '').trim()) { setFormError('Enter a reason for this change order'); return }
    if (!coCreating.lines.length) { setFormError('A change order needs at least one line'); return }
    const seen = new Set()
    for (const l of coCreating.lines) {
      const id = Number(l.item_id)
      if (!id) { setFormError('Every line needs an item'); return }
      if (seen.has(id)) { setFormError('An item can only appear once on a change order'); return }
      seen.add(id)
      if (!(Number(l.qty_after) >= 0)) { setFormError('New qty must be zero or greater'); return }
      if (!(Number(l.cost_after) >= 0)) { setFormError('New cost must be zero or greater'); return }
    }
    setCoBusy(true)
    try {
      const co = await api.createPOChangeOrder(viewingPO.id, {
        reason: coCreating.reason.trim(), note: coCreating.note || '',
        lines: coCreating.lines.map((l) => ({
          item_id: Number(l.item_id), qty_after: Number(l.qty_after), cost_after: Number(l.cost_after),
        })),
      })
      setViewingPO(await api.getPO(viewingPO.id))
      setCoCreating(null)
      setNotice(`${co.change_number} created as a draft — approve it to apply the changes.`)
      refresh()
    } catch (e) { setFormError(e.message) } finally { setCoBusy(false) }
  }

  async function actChangeOrder(co, action) {
    setFormError('')
    const words = { approve: 'Approve and apply', reject: 'Reject', delete: 'Discard' }
    if (action !== 'delete' && !window.confirm(`${words[action]} change order ${co.change_number}?`)) return
    try {
      let updated
      if (action === 'approve') updated = await api.approvePOChangeOrder(viewingPO.id, co.id)
      else if (action === 'reject') updated = await api.rejectPOChangeOrder(viewingPO.id, co.id)
      else updated = await api.deletePOChangeOrder(viewingPO.id, co.id)
      setViewingPO(updated)
      if (action === 'approve') {
        syncPOEditor(updated)
        setNotice(`${co.change_number} approved — the purchase order has been updated.`)
      } else if (action === 'reject') {
        setNotice(`${co.change_number} rejected. The purchase order is unchanged.`)
      } else {
        setNotice(`${co.change_number} discarded.`)
      }
      refresh()
    } catch (e) { setFormError(e.message) }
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

  function startRFQ() {
    setFormError('')
    const first = vendors[0]?.id ?? ''
    ensureVendorCatalog(first)
    setRfqCreating({
      vendor_id: first,
      due_date: '',
      note: '',
      lines: [{
        item_id: items[0]?.id ?? '',
        qty_requested: 1,
        target_price: items[0]?.unit_cost ?? 0,
        lead_time_days: 0,
        vendor_part_number: '',
        note: '',
      }],
    })
  }

  function setRfqCreateLine(idx, patch) {
    setRfqCreating((cur) => {
      const lines = [...cur.lines]
      lines[idx] = { ...lines[idx], ...patch }
      return { ...cur, lines }
    })
  }

  async function submitRFQ() {
    setFormError('')
    for (const l of rfqCreating.lines) {
      if (!(Number(l.qty_requested) > 0)) { setFormError('Every line needs a qty greater than zero'); return }
    }
    try {
      await api.createRFQ({
        vendor_id: Number(rfqCreating.vendor_id),
        due_date: rfqCreating.due_date,
        note: rfqCreating.note,
        lines: rfqCreating.lines.map((l) => ({
          item_id: Number(l.item_id),
          qty_requested: Number(l.qty_requested),
          target_price: Number(l.target_price) || 0,
          lead_time_days: Number(l.lead_time_days) || 0,
          vendor_part_number: l.vendor_part_number || '',
          note: l.note || '',
        })),
      })
      setRfqCreating(null)
      setNotice('Request for quote created.')
      setTab('rfqs')
      refresh()
    } catch (e) { setFormError(e.message) }
  }

  async function openRFQ(id) {
    setFormError('')
    try { setRfqView(await api.getRFQ(id)) } catch (e) { setError(e.message) }
  }

  function setRfqLine(idx, patch) {
    setRfqView((cur) => {
      const lines = [...cur.lines]
      lines[idx] = { ...lines[idx], ...patch }
      return { ...cur, lines }
    })
  }

  async function saveRFQ() {
    setFormError('')
    for (const l of rfqView.lines) {
      if (!(Number(l.qty_requested) > 0)) { setFormError('Every line needs a qty greater than zero'); return }
    }
    try {
      const updated = await api.updateRFQ(rfqView.id, {
        vendor_id: Number(rfqView.vendor_id),
        due_date: rfqView.due_date,
        note: rfqView.note,
        lines: rfqView.lines.map((l) => ({
          item_id: Number(l.item_id),
          qty_requested: Number(l.qty_requested),
          target_price: Number(l.target_price) || 0,
          quoted_price: l.quoted_price === '' || l.quoted_price === null || l.quoted_price === undefined
            ? null : Number(l.quoted_price),
          lead_time_days: Number(l.lead_time_days) || 0,
          vendor_part_number: l.vendor_part_number || '',
          note: l.note || '',
        })),
      })
      setRfqView(updated)
      setNotice(`${updated.rfq_number} saved.`)
      refresh()
    } catch (e) { setFormError(e.message) }
  }

  async function emailRFQ() {
    if (!window.confirm(`Email quote request ${rfqView.rfq_number} to ${rfqView.vendor_name}?`)) return
    setRfqBusy(true)
    setFormError('')
    try {
      const updated = await api.sendRFQ(rfqView.id)
      setRfqView(updated)
      setNotice(`Emailed ${updated.rfq_number} to ${updated.vendor_name}.`)
      refresh()
    } catch (e) { setFormError(e.message) } finally { setRfqBusy(false) }
  }

  async function closeRFQ() {
    if (!window.confirm(`Close ${rfqView.rfq_number}?`)) return
    setRfqBusy(true)
    setFormError('')
    try {
      const updated = await api.closeRFQ(rfqView.id)
      setRfqView(updated)
      setNotice(`${updated.rfq_number} closed.`)
      refresh()
    } catch (e) { setFormError(e.message) } finally { setRfqBusy(false) }
  }

  async function convertRFQ() {
    const quoted = rfqView.lines.filter((l) => l.quoted_price !== null && l.quoted_price !== '' && Number(l.quoted_price) > 0)
    if (!quoted.length) { setFormError('Enter at least one quoted price before converting to a PO'); return }
    const number = rfqView.rfq_number
    if (!window.confirm(`Create a purchase order for ${quoted.length} quoted line(s)?`)) return
    setRfqBusy(true)
    setFormError('')
    try {
      const po = await api.convertRFQ(rfqView.id)
      setRfqView(null)
      setNotice(`Purchase order ${po.po_number} created from ${number}.`)
      setTab('pos')
      refresh()
    } catch (e) { setFormError(e.message) } finally { setRfqBusy(false) }
  }

  function startCreate() {
    setFormError('')
    const firstVendorId = vendors[0]?.id ?? ''
    ensureVendorCatalog(firstVendorId)
    setCreating({ vendor_id: firstVendorId, job_number: '', note: '', ship_to_address: '', terms: 'Net 30', required_date: '', promised_date: '', lines: [{ item_id: items[0]?.id ?? '', qty_ordered: 1, unit_cost: items[0]?.unit_cost ?? 0 }] })
  }

  async function submitPO() {
    setFormError('')
    try {
      await api.createPO({
        vendor_id: Number(creating.vendor_id),
        job_number: creating.job_number,
        note: creating.note,
        terms: creating.terms,
        required_date: creating.required_date,
        promised_date: creating.promised_date,
        ship_to_address: creating.ship_to_address || '',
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
      if (vendorForm.id) await api.updateVendor(vendorForm.id, vendorForm)
      else await api.createVendor(vendorForm)
      setNotice(vendorForm.id ? `Updated vendor ${vendorForm.name}.` : `Created vendor ${vendorForm.name}.`)
      setVendorForm(null)
      refresh()
    } catch (e) { setFormError(e.message) }
  }

  async function importVendorFields() {
    setFormError('')
    setVendorImportBusy(true)
    try {
      const info = await api.importVendorContact((vendorForm.website || '').trim())
      const keys = ['contact', 'email', 'phone', 'address']
      const filled = keys.filter((k) => !(vendorForm[k] || '').trim() && info[k])
      if (filled.length) {
        setVendorForm({ ...vendorForm, ...Object.fromEntries(filled.map((k) => [k, info[k]])) })
        setNotice(`Imported ${filled.join(', ')} from the website — review and save.`)
      } else {
        setNotice(`No new contact details found on the website (checked ${info.pages_checked} page(s)).`)
      }
    } catch (e) { setFormError(e.message) } finally { setVendorImportBusy(false) }
  }

  async function importExistingVendor(v) {
    try {
      await api.fetchVendorContact(v.id)
      await refresh()
      setNotice(`Imported contact info for ${v.name} from ${v.website}.`)
    } catch (e) { setError(e.message) }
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

  const rfqStatusBadge = (s) => ({ draft: 'gray', sent: 'amber', received: 'green', closed: 'gray', cancelled: 'red' }[s] ?? 'gray')
  const rfqCounts = {
    open: rfqs.filter((r) => r.status !== 'closed' && r.status !== 'cancelled').length,
    received: rfqs.filter((r) => r.status === 'received').length,
    closed: rfqs.filter((r) => r.status === 'closed').length,
    all: rfqs.length,
  }
  const filteredRFQs = rfqs.filter((r) => {
    if (rfqFilter === 'open') return r.status !== 'closed' && r.status !== 'cancelled'
    if (rfqFilter === 'all') return true
    return r.status === rfqFilter
  })

  return (
    <div>
      <h1>Purchasing</h1>
      <p className="subtitle">Raise purchase orders, receive goods, manage vendors</p>

      <div className="toolbar">
        <button className={`btn ${tab === 'pos' ? '' : 'secondary'}`} onClick={() => setTab('pos')}>Purchase orders</button>
        <button className={`btn ${tab === 'rfqs' ? '' : 'secondary'}`} onClick={() => setTab('rfqs')}>Quote requests ({rfqs.length})</button>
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
                <SortTh label="Job #" col="job_number" sort={poSort} />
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
                    <td>{po.job_number || '—'}</td>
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
                {filteredPOs.length === 0 && <tr><td colSpan={8} className="muted" style={{ padding: 20, textAlign: 'center' }}>No purchase orders in this category.</td></tr>}
              </tbody>
            </table>
          </div>
        </>
      )}

      {tab === 'vendors' && (
        <>
          <div className="toolbar"><button className="btn" onClick={() => { setFormError(''); setVendorForm({ name: '', contact: '', email: '', phone: '', address: '', website: '' }) }}>+ New vendor</button></div>
          <div className="panel" style={{ padding: 0, overflow: 'auto' }}>
            <table>
              <thead><tr>
                <SortTh label="Name" col="name" sort={vendorSort} />
                <SortTh label="Contact" col="contact" sort={vendorSort} />
                <SortTh label="Email" col="email" sort={vendorSort} />
                <SortTh label="Phone" col="phone" sort={vendorSort} />
                <SortTh label="Website" col="website" sort={vendorSort} />
                <th></th>
              </tr></thead>
              <tbody>
                {vendorSort.sort(vendors).map((v) => (
                  <tr key={v.id}>
                    <td><strong>{v.name}</strong></td>
                    <td>{v.contact}</td><td>{v.email}</td><td>{v.phone}</td>
                    <td>{v.website
                      ? <a href={/^https?:\/\//i.test(v.website) ? v.website : `https://${v.website}`} target="_blank" rel="noreferrer">{v.website}</a>
                      : <span className="muted">—</span>}</td>
                    <td className="btn-row" style={{ flexWrap: 'nowrap' }}>
                      <button className="btn small secondary" onClick={() => { setFormError(''); setVendorForm({ ...v }) }}>Edit</button>
                      {v.website && <button className="btn small secondary" disabled={vendorImportBusy} title="Import missing contact info from this vendor's website" onClick={() => importExistingVendor(v)}>Import</button>}
                      <button className="btn small secondary" onClick={() => openCatalog(v)}>Catalog</button>
                    </td>
                  </tr>
                ))}
                {vendors.length === 0 && <tr><td colSpan={6} className="muted" style={{ padding: 20, textAlign: 'center' }}>No vendors yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </>
      )}

      {tab === 'rfqs' && (
        <>
          <div className="toolbar">
            <button className="btn" onClick={startRFQ} disabled={!vendors.length || !items.length}>+ New quote request</button>
            <div className="filter-group" role="tablist" aria-label="Quote request category">
              {[['open', 'Open'], ['received', 'Quoted'], ['all', 'All'], ['closed', 'Closed']].map(([key, label]) => (
                <button key={key} role="tab" aria-selected={rfqFilter === key}
                        className={`chip ${rfqFilter === key ? 'active' : ''}`}
                        onClick={() => setRfqFilter(key)}>
                  {label} <span className="chip-count">{rfqCounts[key]}</span>
                </button>
              ))}
            </div>
          </div>
          <div className="panel" style={{ padding: 0, overflow: 'auto' }}>
            <table>
              <thead><tr>
                <SortTh label="RFQ #" col="rfq_number" sort={rfqSort} />
                <SortTh label="Vendor" col="vendor_name" sort={rfqSort} />
                <SortTh label="Created" col="created_at" sort={rfqSort} />
                <SortTh label="Respond by" col="due_date" sort={rfqSort} />
                <SortTh label="Status" col="status" sort={rfqSort} />
                <th>Lines</th>
                <th></th>
              </tr></thead>
              <tbody>
                {rfqSort.sort(filteredRFQs).map((r) => (
                  <tr key={r.id}>
                    <td><button className="linklike" onClick={() => openRFQ(r.id)}>{r.rfq_number}</button></td>
                    <td>{r.vendor_name}</td>
                    <td>{new Date(r.created_at).toLocaleDateString()}</td>
                    <td>{r.due_date || '—'}</td>
                    <td><span className={`badge ${rfqStatusBadge(r.status)}`}>{r.status}</span></td>
                    <td>{r.lines.map((l) => `${l.sku} ×${l.qty_requested}`).join(', ')}</td>
                    <td><button className="btn small secondary" onClick={() => openRFQ(r.id)}>Open</button></td>
                  </tr>
                ))}
                {filteredRFQs.length === 0 && <tr><td colSpan={7} className="muted" style={{ padding: 20, textAlign: 'center' }}>No quote requests in this category.</td></tr>}
              </tbody>
            </table>
          </div>
        </>
      )}

      {rfqCreating && (
        <Modal title="New request for quote" onClose={() => setRfqCreating(null)} size="wide"
          footer={<><button className="btn secondary" onClick={() => setRfqCreating(null)}>Cancel</button>
            <button className="btn" onClick={submitRFQ}>Create request</button></>}>
          {formError && <div className="error">{formError}</div>}
          <div className="form-grid">
            <div style={{ gridColumn: '1 / -1' }}><label>Vendor *</label>
              <select style={{ width: '100%' }} value={rfqCreating.vendor_id}
                      onChange={(e) => { ensureVendorCatalog(e.target.value); setRfqCreating({ ...rfqCreating, vendor_id: e.target.value }) }}>
                {vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
              </select>
            </div>
            <div><label>Respond by</label><input type="date" style={{ width: '100%' }} value={rfqCreating.due_date} onChange={(e) => setRfqCreating({ ...rfqCreating, due_date: e.target.value })} /></div>
            <div style={{ gridColumn: '1 / -1' }}><label>Note to vendor</label><input style={{ width: '100%' }} value={rfqCreating.note} onChange={(e) => setRfqCreating({ ...rfqCreating, note: e.target.value })} placeholder="Delivery requirements, alternates acceptable, etc." /></div>
          </div>
          <label className="mt">Lines</label>
          <div style={{ overflow: 'auto' }}>
            <table>
              <thead><tr><th>Item</th><th className="num">Qty</th><th className="num">Target price</th><th className="num">Lead days</th><th>Vendor part #</th><th></th></tr></thead>
              <tbody>
                {rfqCreating.lines.map((l, idx) => (
                  <tr key={idx}>
                    <td>
                      <select value={l.item_id} onChange={(e) => {
                        const it = items.find((i) => i.id === Number(e.target.value))
                        setRfqCreateLine(idx, {
                          item_id: e.target.value,
                          target_price: catalogCost(rfqCreating.vendor_id, it?.id) ?? it?.unit_cost ?? 0,
                        })
                      }}>{items.map((i) => <option key={i.id} value={i.id}>{i.sku} — {i.name}</option>)}</select>
                    </td>
                    <td className="num"><input type="number" min="0" step="any" style={{ width: 80 }} value={l.qty_requested} onChange={(e) => setRfqCreateLine(idx, { qty_requested: e.target.value })} /></td>
                    <td className="num"><input type="number" min="0" step="0.01" style={{ width: 100 }} value={l.target_price} onChange={(e) => setRfqCreateLine(idx, { target_price: e.target.value })} /></td>
                    <td className="num"><input type="number" min="0" step="1" style={{ width: 80 }} value={l.lead_time_days} onChange={(e) => setRfqCreateLine(idx, { lead_time_days: e.target.value })} /></td>
                    <td><input style={{ width: 140 }} value={l.vendor_part_number} onChange={(e) => setRfqCreateLine(idx, { vendor_part_number: e.target.value })} /></td>
                    <td><button className="btn small danger" onClick={() => setRfqCreating({ ...rfqCreating, lines: rfqCreating.lines.filter((_, i) => i !== idx) })}>✕</button></td>
                  </tr>
                ))}
                {rfqCreating.lines.length === 0 && <tr><td colSpan={6} className="muted" style={{ padding: 12, textAlign: 'center' }}>No lines — add one below.</td></tr>}
              </tbody>
            </table>
          </div>
          <button className="btn small secondary mt" onClick={() => setRfqCreating({ ...rfqCreating, lines: [...rfqCreating.lines, { item_id: items[0]?.id ?? '', qty_requested: 1, target_price: 0, lead_time_days: 0, vendor_part_number: '', note: '' }] })}>+ Add line</button>
        </Modal>
      )}

      {rfqView && (
        <Modal title={`${rfqView.rfq_number} — ${rfqView.vendor_name}`} onClose={() => { setRfqView(null); setFormError('') }} size="wide"
          footer={<>
            <button className="btn secondary" disabled={rfqBusy || rfqView.status === 'closed'} onClick={emailRFQ}>{rfqBusy ? 'Working…' : 'Email to vendor'}</button>
            <button className="btn secondary" disabled={rfqBusy || rfqView.status === 'closed'} onClick={saveRFQ}>Save</button>
            <button className="btn secondary" disabled={rfqBusy || rfqView.status === 'closed'} onClick={convertRFQ}>Convert to PO</button>
            <button className="btn danger" disabled={rfqBusy || rfqView.status === 'closed'} onClick={closeRFQ}>Close RFQ</button>
            <button className="btn" onClick={() => { setRfqView(null); setFormError('') }}>Done</button>
          </>}>
          {formError && <div className="error">{formError}</div>}
          <div className="detail-grid">
            <div><label>Status</label><span className={`badge ${rfqStatusBadge(rfqView.status)}`}>{rfqView.status}</span></div>
            <div><label>Created</label>{new Date(rfqView.created_at).toLocaleString()}</div>
            <div><label>Sent</label>{rfqView.sent_at ? new Date(rfqView.sent_at).toLocaleString() : '—'}</div>
            <div><label>Responded</label>{rfqView.responded_at ? new Date(rfqView.responded_at).toLocaleString() : '—'}</div>
            <div><label>Respond by</label><input type="date" value={rfqView.due_date || ''} disabled={rfqView.status === 'closed'} onChange={(e) => setRfqView({ ...rfqView, due_date: e.target.value })} /></div>
            <div><label>Vendor</label>
              <select value={rfqView.vendor_id} disabled={rfqView.status === 'closed'} onChange={(e) => setRfqView({ ...rfqView, vendor_id: Number(e.target.value) })}>
                {vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
              </select>
            </div>
            <div style={{ gridColumn: '1 / -1' }}><label>Note</label><input style={{ width: '100%' }} value={rfqView.note || ''} disabled={rfqView.status === 'closed'} onChange={(e) => setRfqView({ ...rfqView, note: e.target.value })} /></div>
          </div>
          <p className="muted" style={{ marginBottom: 4 }}>Enter the vendor's quoted price and lead time against each line. A line only becomes part of a PO once it has a quoted price above zero.</p>
          <div style={{ overflow: 'auto' }}>
            <table>
              <thead><tr><th>Item</th><th className="num">Qty</th><th className="num">Target</th><th className="num">Quoted price</th><th className="num">Lead days</th><th>Vendor part #</th><th className="num">Ext. cost</th></tr></thead>
              <tbody>
                {rfqView.lines.map((l, idx) => (
                  <tr key={l.id}>
                    <td>{l.sku} — {l.item_name}</td>
                    <td className="num">{l.qty_requested}</td>
                    <td className="num">{money(l.target_price)}</td>
                    <td className="num"><input type="number" min="0" step="0.01" style={{ width: 100 }} value={l.quoted_price ?? ''} placeholder="—" disabled={rfqView.status === 'closed'} onChange={(e) => setRfqLine(idx, { quoted_price: e.target.value })} /></td>
                    <td className="num"><input type="number" min="0" step="1" style={{ width: 80 }} value={l.lead_time_days ?? 0} disabled={rfqView.status === 'closed'} onChange={(e) => setRfqLine(idx, { lead_time_days: e.target.value })} /></td>
                    <td><input style={{ width: 140 }} value={l.vendor_part_number || ''} disabled={rfqView.status === 'closed'} onChange={(e) => setRfqLine(idx, { vendor_part_number: e.target.value })} /></td>
                    <td className="num">{money(Number(l.qty_requested || 0) * Number(l.quoted_price || 0))}</td>
                  </tr>
                ))}
                {rfqView.lines.length === 0 && <tr><td colSpan={7} className="muted" style={{ padding: 12, textAlign: 'center' }}>No lines on this request.</td></tr>}
              </tbody>
              <tfoot>
                <tr><td colSpan={6} style={{ textAlign: 'right', fontWeight: 700 }}>Quoted total</td>
                  <td className="num" style={{ fontWeight: 700 }}>{money(rfqView.lines.reduce((a, l) => a + Number(l.qty_requested || 0) * Number(l.quoted_price || 0), 0))}</td></tr>
              </tfoot>
            </table>
          </div>
        </Modal>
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
          <div className="form-row"><label>Job #</label><input style={{ width: '100%' }} value={creating.job_number} onChange={(e) => setCreating({ ...creating, job_number: e.target.value })} placeholder="Job or work order number" /></div>
          <div className="form-row"><label>Ship-to address (optional)</label>
            <textarea style={{ width: '100%', minHeight: 60 }} value={creating.ship_to_address} onChange={(e) => setCreating({ ...creating, ship_to_address: e.target.value })} placeholder="Leave blank to use the company address from Settings" />
            <span className="muted" style={{ fontSize: 11 }}>Overrides the company address in the PO PDF; billing stays at the company address.</span>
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
        <Modal title={`${viewingPO.po_number}${viewingPO.job_number ? ` · Job ${viewingPO.job_number}` : ''} — ${viewingPO.vendor_name}`} onClose={() => setViewingPO(null)}
          size={showPdf || poMode === 'edit' ? 'wide' : 'default'}
          footer={poMode === 'edit' ? <>
            <button className="btn secondary" onClick={discardPOEdit}>Discard changes</button>
            <button className="btn" onClick={savePOEdit}>Save PO</button>
          </> : <>
            <button className="btn secondary" onClick={() => setShowPdf((v) => !v)}>{showPdf ? 'Hide PDF' : 'View PDF'}</button>
            <a className="btn secondary" href={`/api/purchase-orders/${viewingPO.id}/pdf?download=1`}>Download PDF</a>
            <button className="btn secondary" disabled={emailing} onClick={emailPurchaseOrder}>{emailing ? 'Sending…' : 'Email to vendor'}</button>
            <button className="btn secondary" disabled={!!draftCO || viewingPO.status === 'cancelled'}
              title={draftCO ? 'Approve or discard the draft change order first' : ''}
              onClick={() => setPoMode('edit')}>Edit PO</button>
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
            <div><label>Job #</label><input style={{ width: '100%' }} value={poEdit?.job_number ?? ''} onChange={(e) => setPoEdit({ ...poEdit, job_number: e.target.value })} placeholder="Job or work order number" /></div>
            <div><label>Required by</label><input type="date" style={{ width: '100%' }} value={poEdit?.required_date ?? ''} onChange={(e) => setPoEdit({ ...poEdit, required_date: e.target.value })} /></div>
            <div><label>Promised date</label><input type="date" style={{ width: '100%' }} value={poEdit?.promised_date ?? ''} onChange={(e) => setPoEdit({ ...poEdit, promised_date: e.target.value })} /></div>
            <div><label>Terms</label>
              <select style={{ width: '100%' }} value={poEdit?.terms ?? 'Net 30'} onChange={(e) => setPoEdit({ ...poEdit, terms: e.target.value })}>
                {termOptions(poEdit?.terms ?? 'Net 30').map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </div>
            <div><label>Note</label><input style={{ width: '100%' }} value={poEdit?.note ?? ''} onChange={(e) => setPoEdit({ ...poEdit, note: e.target.value })} placeholder="Delivery instructions, references…" /></div>
            <div style={{ gridColumn: '1 / -1' }}>
              <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 }}>
                <label>Ship-to address</label>
                <button className="linklike" style={{ fontSize: 12 }} disabled={!poEdit?.ship_to_address}
                  onClick={() => setPoEdit({ ...poEdit, ship_to_address: '' })}>Use company address</button>
              </div>
              <textarea style={{ width: '100%', minHeight: 64, resize: 'vertical' }} value={poEdit?.ship_to_address ?? ''}
                onChange={(e) => setPoEdit({ ...poEdit, ship_to_address: e.target.value })}
                placeholder="Leave blank to use the company address from Settings" />
              <span className="muted" style={{ fontSize: 11 }}>Shown as “SHIP TO” on the PO PDF; “BILL TO” stays at the company address.</span>
            </div>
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
            <div><label>Job #</label>{viewingPO.job_number || '—'}</div>
            <div><label>Required by</label>{viewingPO.required_date || '—'}</div>
            <div><label>Promised</label>{viewingPO.promised_date || '—'}</div>
            <div><label>Terms</label>{viewingPO.terms}</div>
            <div><label>Note</label>{viewingPO.note || '—'}</div>
            <div style={{ gridColumn: '1 / -1' }}><label>Ship to</label>
              {viewingPO.ship_to_address
                ? <span style={{ whiteSpace: 'pre-line' }}>{viewingPO.ship_to_address}</span>
                : <span className="muted">Company address (from Settings)</span>}
            </div>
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
          <div className="panel revisions mt">
            <div className="panel-head">
              <h2>Change orders</h2>
              <button className="btn small" disabled={!!draftCO || viewingPO.status === 'cancelled'}
                title={draftCO ? 'Approve or discard the draft change order first' : ''}
                onClick={openChangeOrder}>New change order</button>
            </div>
            {viewingPO.change_orders?.length ? (
              <ul className="revisions-list">
                {viewingPO.change_orders.map((co) => (
                  <li key={co.id}>
                    <span className="rev-time">{new Date(co.created_at).toLocaleString()}</span>
                    <span className="rev-summary">
                      <strong>{co.change_number}</strong>{' '}
                      <span className={`badge ${coBadge(co.status)}`}>{co.status}</span>
                      {' — '}{co.reason || 'No reason given'}<br />
                      <span className="muted">
                        {co.lines.map((l) => `${l.sku}: ${l.qty_before} → ${l.qty_after} @ ${money(l.cost_before)} → ${money(l.cost_after)}`).join('; ')}
                      </span><br />
                      Net change: <strong>{signedMoney(co.total_delta)}</strong>
                      {co.note ? ` · ${co.note}` : ''}
                      {co.decided_at ? ` · decided ${new Date(co.decided_at).toLocaleString()}` : ''}
                    </span>
                    {co.status === 'draft' && (
                      <span className="co-actions">
                        <button className="btn small" onClick={() => actChangeOrder(co, 'approve')}>Approve &amp; apply</button>
                        <button className="btn small secondary" onClick={() => actChangeOrder(co, 'reject')}>Reject</button>
                        <button className="btn small danger" onClick={() => actChangeOrder(co, 'delete')}>Discard</button>
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">No change orders yet. Create one to record a formal amendment to this PO.</p>
            )}
          </div>
          </>
        )}
        </Modal>
      )}

      {coCreating && viewingPO && (
        <Modal title={`New change order — ${viewingPO.po_number}`} onClose={() => setCoCreating(null)} size="wide"
          footer={<> 
            <button className="btn secondary" onClick={() => setCoCreating(null)}>Cancel</button>
            <button className="btn" disabled={coBusy} onClick={submitChangeOrder}>{coBusy ? 'Saving…' : 'Create change order'}</button>
          </>}>
          {formError && <div className="error">{formError}</div>}
          <div className="notice amber-notice">This is saved as a draft. The PO is not changed until you choose <strong>Approve &amp; apply</strong> on the PO detail.</div>
          <div className="detail-grid">
            <div style={{ gridColumn: '1 / -1' }}><label>Reason *</label>
              <input style={{ width: '100%' }} value={coCreating.reason}
                onChange={(e) => setCoCreating({ ...coCreating, reason: e.target.value })}
                placeholder="e.g. Customer requested extra units; vendor price increase" />
            </div>
            <div style={{ gridColumn: '1 / -1' }}><label>Note</label>
              <input style={{ width: '100%' }} value={coCreating.note}
                onChange={(e) => setCoCreating({ ...coCreating, note: e.target.value })}
                placeholder="Reference, approval contact…" />
            </div>
          </div>
          <label className="mt">Lines — enter the resulting quantity and unit cost</label>
          <div style={{ overflow: 'auto' }}>
            <table>
              <thead><tr><th>Part</th><th className="num">PO qty</th><th className="num">New qty</th><th className="num">PO cost</th><th className="num">New cost</th><th className="num">Line Δ</th><th></th></tr></thead>
              <tbody>
                {coCreating.lines.map((l) => (
                  <tr key={l.key}>
                    <td>
                      <select value={l.item_id} onChange={(e) => {
                        const it = items.find((i) => i.id === Number(e.target.value))
                        setCoLine(l.key, {
                          item_id: e.target.value, sku: it?.sku ?? '', item_name: it?.name ?? '',
                          cost_after: catalogCost(viewingPO.vendor_id, it?.id) ?? l.cost_after ?? it?.unit_cost ?? 0,
                        })
                      }}>
                        {items.map((i) => <option key={i.id} value={i.id}>{i.sku} — {i.name}</option>)}
                      </select>
                    </td>
                    <td className="num">{l.qty_before}</td>
                    <td className="num"><input type="number" min="0" step="any" style={{ width: 70 }} value={l.qty_after}
                      onChange={(e) => setCoLine(l.key, { qty_after: e.target.value })} /></td>
                    <td className="num">{money(l.cost_before)}</td>
                    <td className="num"><input type="number" min="0" step="0.01" style={{ width: 90 }} value={l.cost_after}
                      onChange={(e) => setCoLine(l.key, { cost_after: e.target.value })} /></td>
                    <td className="num">{signedMoney(Number(l.qty_after || 0) * Number(l.cost_after || 0) - Number(l.qty_before || 0) * Number(l.cost_before || 0))}</td>
                    <td><button className="btn small danger" title="Remove line"
                      onClick={() => setCoCreating({ ...coCreating, lines: coCreating.lines.filter((x) => x.key !== l.key) })}>✕</button></td>
                  </tr>
                ))}
                {coCreating.lines.length === 0 && <tr><td colSpan={7} className="muted" style={{ padding: 12, textAlign: 'center' }}>No lines — add one below.</td></tr>}
              </tbody>
            </table>
          </div>
          <button className="btn small secondary mt" onClick={addCoLine}>+ Add line</button>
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

      {vendorForm && (
        <Modal title={vendorForm.id ? 'Edit vendor' : 'New vendor'} onClose={() => setVendorForm(null)}
          footer={<><button className="btn secondary" onClick={() => setVendorForm(null)}>Cancel</button>
            <button className="btn" onClick={submitVendor}>{vendorForm.id ? 'Save changes' : 'Create vendor'}</button></>}>
          {formError && <div className="error">{formError}</div>}
          <div className="form-grid">
            <div style={{ gridColumn: '1 / -1' }}><label>Name *</label><input style={{ width: '100%' }} value={vendorForm.name} onChange={(e) => setVendorForm({ ...vendorForm, name: e.target.value })} autoFocus /></div>
            <div><label>Contact</label><input value={vendorForm.contact} onChange={(e) => setVendorForm({ ...vendorForm, contact: e.target.value })} /></div>
            <div><label>Email</label><input value={vendorForm.email} onChange={(e) => setVendorForm({ ...vendorForm, email: e.target.value })} /></div>
            <div><label>Phone</label><input value={vendorForm.phone} onChange={(e) => setVendorForm({ ...vendorForm, phone: e.target.value })} /></div>
            <div style={{ gridColumn: '1 / -1' }}><label>Address</label><input style={{ width: '100%' }} value={vendorForm.address} onChange={(e) => setVendorForm({ ...vendorForm, address: e.target.value })} /></div>
            <div style={{ gridColumn: '1 / -1' }}><label>Website</label>
              <div style={{ display: 'flex', gap: 8 }}>
                <input style={{ flex: 1 }} placeholder="https://www.example.com" value={vendorForm.website ?? ''} onChange={(e) => setVendorForm({ ...vendorForm, website: e.target.value })} />
                <button type="button" className="btn secondary" disabled={vendorImportBusy || !(vendorForm.website ?? '').trim()} onClick={importVendorFields}>
                  {vendorImportBusy ? 'Importing…' : 'Import contact info'}
                </button>
              </div>
              <p className="muted" style={{ margin: '6px 0 0', fontSize: 12 }}>
                Fetches the website (and its contact page) to fill empty contact, email, phone and address fields. Review before saving.
              </p>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}
