import { useEffect, useState } from 'react'
import { api } from '../api.js'
import Modal from '../components/Modal.jsx'
import InlineNumber from '../components/InlineNumber.jsx'
import { useSortable, SortTh } from '../components/sortable.jsx'

const emptyItem = {
  sku: '', name: '', description: '', item_type: 'stock', category: '', unit: 'ea',
  barcode: '', unit_cost: 0, unit_price: 0, reorder_level: 0, max_qty: 0, is_active: true, superseded_by: null,
  source_vendor: '', primary_vendor_id: null, secondary_vendor_id: null,
}

export default function Items({ onNavigate, param }) {
  const [items, setItems] = useState([])
  const [search, setSearch] = useState('')
  const [includeInactive, setIncludeInactive] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [skuHelper, setSkuHelper] = useState(null) // null | 'choose' | 'new' | 'super'
  const [skuPrefix, setSkuPrefix] = useState('20')
  const [skuSuggest, setSkuSuggest] = useState('')
  const [supersearch, setSupersearch] = useState('')
  const [superItem, setSuperItem] = useState(null)
  const [editing, setEditing] = useState(null)
  const [formError, setFormError] = useState('')
  const [saving, setSaving] = useState(false)
  const sort = useSortable('sku')

  useEffect(() => {
    if (skuHelper === 'new' && skuPrefix.trim()) {
      api.suggestSku({ prefix: skuPrefix.trim() }).then((d) => setSkuSuggest(d.sku)).catch(() => setSkuSuggest(''))
    }
  }, [skuHelper, skuPrefix])

  useEffect(() => {
    if (skuHelper === 'super' && superItem) {
      api.suggestSku({ supersede_sku: superItem.sku }).then((d) => setSkuSuggest(d.sku)).catch(() => setSkuSuggest(''))
    }
  }, [skuHelper, superItem])

  const [allItems, setAllItems] = useState([])
  const [photoBusy, setPhotoBusy] = useState(false)
  const [photoError, setPhotoError] = useState('')
  const [photoUrl, setPhotoUrl] = useState('')
  const [vendors, setVendors] = useState([])
  const [vendorDialog, setVendorDialog] = useState(null) // {target, name, contact, email, phone, address}
  const [vendorError, setVendorError] = useState('')

  useEffect(() => {
    api.listVendors().then(setVendors).catch(() => {})
  }, [])

  useEffect(() => {
    if (editing) api.listItems('', true).then(setAllItems).catch(() => {})
  }, [editing])

  // Open the editor for a specific item when navigated to with a param (e.g. from the item view page)
  useEffect(() => {
    if (param == null) return
    const id = Number(param)
    if (!id) return
    setFormError('')
    setPhotoError('')
    api.getItem(id).then((item) => {
      setPhotoUrl('')
      setEditing({ ...item })
    }).catch(() => setError(`Failed to load item ${id}`))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [param])

  async function pickPhoto(e) {
    const file = e.target.files?.[0]
    if (!file || !editing?.id) return
    setPhotoBusy(true)
    setPhotoError('')
    try {
      const fresh = await api.uploadPhoto(editing.id, file)
      setEditing((cur) => cur ? { ...cur, has_photo: fresh.has_photo, photo_size: fresh.photo_size } : cur)
      refresh()
    } catch (err) {
      setPhotoError(err.message)
    } finally {
      setPhotoBusy(false)
      e.target.value = ''
    }
  }

  async function fetchPhotoFromUrl() {
    const url = photoUrl.trim()
    if (!url || !editing?.id) return
    if (!/^https?:\/\//i.test(url)) { setPhotoError('URL must start with http:// or https://'); return }
    setPhotoBusy(true)
    setPhotoError('')
    try {
      const fresh = await api.photoFromUrl(editing.id, url)
      setEditing((cur) => cur ? { ...cur, has_photo: fresh.has_photo, photo_size: fresh.photo_size } : cur)
      setPhotoUrl('')
      refresh()
    } catch (err) {
      setPhotoError(err.message)
    } finally {
      setPhotoBusy(false)
    }
  }

  async function removePhoto() {
    if (!editing?.id || !confirm('Remove this photo?')) return
    setPhotoBusy(true)
    setPhotoError('')
    try {
      await api.deletePhoto(editing.id)
      setEditing((cur) => cur ? { ...cur, has_photo: false, photo_size: 0 } : cur)
      refresh()
    } catch (err) {
      setPhotoError(err.message)
    } finally {
      setPhotoBusy(false)
    }
  }

  async function refresh() {
    setLoading(true)
    try {
      setItems(await api.listItems(search, includeInactive))
      setError('')
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    const t = setTimeout(refresh, 200)
    return () => clearTimeout(t)
  }, [search, includeInactive])

  async function save() {
    setSaving(true)
    setFormError('')
    try {
      const payload = {
        ...editing,
        unit_cost: Number(editing.unit_cost) || 0,
        unit_price: Number(editing.unit_price) || 0,
        reorder_level: Number(editing.reorder_level) || 0,
        max_qty: Number(editing.max_qty) || 0,
        superseded_by: editing.superseded_by ? Number(editing.superseded_by) : null,
      }
      if (editing.id) await api.updateItem(editing.id, payload)
      else await api.createItem(payload)
      setEditing(null)
      await refresh()
    } catch (e) {
      setFormError(e.message)
    } finally {
      setSaving(false)
    }
  }

  async function deactivate(item) {
    if (!confirm(`Deactivate ${item.sku}? (history is preserved)`)) return
    await api.deleteItem(item.id)
    refresh()
  }

  const saveField = (itemId, field) => async (value) => {
    await api.patchItem(itemId, { [field]: value })
    await refresh()
  }

  async function generateBarcode() {
    setFormError('')
    try {
      const d = await api.suggestBarcode()
      setEditing((cur) => cur ? { ...cur, barcode: d.barcode } : cur)
    } catch (e) {
      setFormError(e.message)
    }
  }

  function openNewVendor(target) {
    setVendorError('')
    const seedName = target === 'primary' ? (editing?.source_vendor || '') : ''
    setVendorDialog({ target, name: seedName, contact: '', email: '', phone: '', address: '' })
  }

  function pickVendor(target, raw) {
    if (raw === '__new__') { openNewVendor(target); return }
    const id = raw ? Number(raw) : null
    const vendor = id ? vendors.find((v) => v.id === id) : null
    setEditing((cur) => cur ? {
      ...cur,
      [`${target}_vendor_id`]: id,
      ...(target === 'primary' ? { source_vendor: vendor?.name || '' } : {}),
    } : cur)
  }

  async function submitVendor() {
    if (!vendorDialog) return
    const name = vendorDialog.name.trim()
    if (!name) { setVendorError('Vendor name is required'); return }
    setVendorError('')
    try {
      const v = await api.createVendor({
        name,
        contact: vendorDialog.contact,
        email: vendorDialog.email,
        phone: vendorDialog.phone,
        address: vendorDialog.address,
      })
      setVendors((cur) => {
        const next = cur.filter((x) => x.id !== v.id)
        next.push(v)
        return next.sort((a, b) => a.name.localeCompare(b.name))
      })
      setEditing((cur) => cur ? {
        ...cur,
        [`${vendorDialog.target}_vendor_id`]: v.id,
        ...(vendorDialog.target === 'primary' ? { source_vendor: v.name } : {}),
      } : cur)
      setVendorDialog(null)
    } catch (e) {
      setVendorError(e.message)
    }
  }

  return (
    <div>
      <h1>Items</h1>
      <p className="subtitle">Your product and component catalog — type or scan into the search box (barcode scanners act as keyboards)</p>

      <div className="toolbar">
        <input type="search" placeholder="Search SKU, name, description or barcode…" value={search} onChange={(e) => setSearch(e.target.value)} autoFocus />
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, margin: 0 }}>
          <input type="checkbox" checked={includeInactive} onChange={(e) => setIncludeInactive(e.target.checked)} /> Show inactive
        </label>
        <button className="btn" onClick={() => { setFormError(''); setPhotoError(''); setSkuHelper('choose'); setSkuSuggest(''); setSuperItem(null); setSupersearch('') }}>+ New item</button>
      </div>

      {error && <div className="error">{error}</div>}

      <div className="panel" style={{ padding: 0, overflow: 'auto' }}>
        <table>
          <thead>
            <tr>
              <SortTh label="SKU" col="sku" sort={sort} />
              <SortTh label="Name" col="name" sort={sort} />
              <SortTh label="Type" col="item_type" sort={sort} />
              <SortTh label="Category" col="category" sort={sort} />
              <SortTh label="Vendor / supplier" col="vendor_name" sort={sort} />
              <SortTh label="Unit" col="unit" sort={sort} />
              <SortTh label="Barcode" col="barcode" sort={sort} />
              <SortTh label="On hand" col="total_qty" sort={sort} align="right" />
              <SortTh label="Cost" col="unit_cost" sort={sort} align="right" />
              <SortTh label="Price" col="unit_price" sort={sort} align="right" />
              <th></th>
            </tr>
          </thead>
          <tbody>
            {sort.sort(items).map((i) => (
              <tr key={i.id} style={i.is_active ? undefined : { opacity: 0.45 }}>
                <td>
                  <button className="linklike" onClick={() => onNavigate?.('partDetail', i.id)}>{i.sku}</button>
                  {i.superseded_by_sku && <span className="badge amber" style={{ marginLeft: 6 }} title={`Superseded by ${i.superseded_by_sku}`}>→ {i.superseded_by_sku}</span>}
                  {i.source === 'shopify' && <span className="badge gray" style={{ marginLeft: 6 }} title={`Imported from Shopify (${i.source_vendor || 'no vendor'})`}>shopify</span>}
                </td>
                <td>{i.name}</td>
                <td><span className="badge gray">{i.item_type}</span></td>
                <td>{i.category}</td>
                <td>{i.vendor_name || <span className="muted">—</span>}</td>
                <td>{i.unit}</td>
                <td>{i.barcode}</td>
                <td className="num">{i.total_qty}</td>
                <td className="num"><InlineNumber value={i.unit_cost} onSave={saveField(i.id, 'unit_cost')} /></td>
                <td className="num"><InlineNumber value={i.unit_price} onSave={saveField(i.id, 'unit_price')} /></td>
                <td className="btn-row" style={{ flexWrap: 'nowrap' }}>
                  <button className="btn small secondary" onClick={() => onNavigate?.('partDetail', i.id)}>View</button>
                  {i.is_active && <button className="btn small danger" onClick={() => deactivate(i)}>Off</button>}
                </td>
              </tr>
            ))}
            {!loading && items.length === 0 && (
              <tr><td colSpan={11} className="muted" style={{ padding: 20, textAlign: 'center' }}>No items match.</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {skuHelper === 'choose' && (
        <Modal title="Create item" onClose={() => setSkuHelper(null)}>
          <p className="muted" style={{ marginTop: 0 }}>Is this a new part number, or a supersession of an existing one?</p>
          <div className="btn-row" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
            <button className="btn" onClick={() => { setSkuHelper('new'); setSkuSuggest('') }}>New part number</button>
            <button className="btn secondary" onClick={() => { setSkuHelper('super'); setSuperItem(null); setSupersearch(''); setSkuSuggest('') }}>Supersession (existing part is being replaced)</button>
            <button className="btn secondary" onClick={() => { setSkuHelper(null); setSkuSuggest(''); setEditing({ ...emptyItem }) }}>Blank form (enter everything manually)</button>
          </div>
        </Modal>
      )}

      {skuHelper === 'new' && (
        <Modal title="New part number" onClose={() => setSkuHelper(null)}
          footer={<>
            <button className="btn secondary" onClick={() => setSkuHelper('choose')}>Back</button>
            <button className="btn" disabled={!skuSuggest} onClick={() => { setEditing({ ...emptyItem, sku: skuSuggest }); setSkuHelper(null) }}>Continue →</button>
          </>}>
          <p className="muted" style={{ marginTop: 0 }}>Pick a prefix — the system will suggest the next sequential number in that family.</p>
          <div className="form-grid">
            <div><label>Prefix</label>
              <select style={{ width: '100%' }} value={skuPrefix} onChange={(e) => setSkuPrefix(e.target.value)}>
                {['20', '21', '23', '25', '26', '27', '28', '29', '30', '31', '40', '41', '50', '51', '00'].map((p) => <option key={p} value={p}>{p}</option>)}
                <option value={skuPrefix}>{skuPrefix} (custom)</option>
              </select>
            </div>
            <div><label>Or type a custom prefix</label><input value={skuPrefix} onChange={(e) => setSkuPrefix(e.target.value)} /></div>
          </div>
          <div className="form-row"><label>Suggested part number</label>
            <code style={{ fontSize: 20, display: 'block', padding: '8px 10px', background: '#eef3ff', border: '1px solid #cdd9f0', borderRadius: 6 }}>{skuSuggest || '—'}</code>
          </div>
        </Modal>
      )}

      {skuHelper === 'super' && (
        <Modal title="Superseason — replace an existing part" onClose={() => setSkuHelper(null)}
          footer={<>
            <button className="btn secondary" onClick={() => setSkuHelper('choose')}>Back</button>
            <button className="btn" disabled={!superItem || !skuSuggest} onClick={() => { setEditing({ ...emptyItem, sku: skuSuggest, superseded_by: superItem.id }); setSkuHelper(null) }}>Continue →</button>
          </>}>
          <p className="muted" style={{ marginTop: 0 }}>Pick the part this one supersedes. The new part number picks up in the same prefix family.</p>
          <div className="form-row"><label>Search part to supersede</label>
            <input value={supersearch} onChange={(e) => setSupersearch(e.target.value)} placeholder="Type SKU or name…" autoFocus />
          </div>
          <div style={{ maxHeight: 220, overflow: 'auto' }}>
            {allItems.filter((i) => {
              if (!supersearch.trim()) return true
              const q = supersearch.toLowerCase()
              return i.sku.toLowerCase().includes(q) || i.name.toLowerCase().includes(q)
            }).slice(0, 30).map((i) => (
              <button key={i.id} className={`super-pick${superItem?.id === i.id ? ' active' : ''}`} onClick={() => setSuperItem(i)}>
                <span className="linklike">{i.sku}</span>
                <span className="muted" style={{ fontSize: 12 }}>{i.name}</span>
              </button>
            ))}
          </div>
          <div className="form-row" style={{ marginTop: 10 }}><label>New part number (auto)</label>
            <code style={{ fontSize: 20, display: 'block', padding: '8px 10px', background: '#eef3ff', border: '1px solid #cdd9f0', borderRadius: 6 }}>{superItem ? (skuSuggest || 'Computing…') : '—'}</code>
            {superItem && <p className="muted" style={{ fontSize: 12 }}>Will supersede: {superItem.sku} — {superItem.name}</p>}
          </div>
        </Modal>
      )}

      {editing && (
        <Modal title={editing.id ? `Edit ${editing.sku}` : 'New item'} onClose={() => setEditing(null)}
          footer={<>
            <button className="btn secondary" onClick={() => setEditing(null)}>Cancel</button>
            <button className="btn" disabled={saving} onClick={save}>{saving ? 'Saving…' : 'Save item'}</button>
          </>}>
          {formError && <div className="error">{formError}</div>}
          {editing.id ? (
            <div className="photo-editor">
              <label>Photo</label>
              <div className="photo-editor-inner">
                {editing.has_photo
                  ? <img className="photo-thumb" src={`/api/items/${editing.id}/photo?v=${editing.photo_size}`} alt="part" />
                  : <div className="photo-drop">No photo yet</div>}
                <div className="btn-row">
                  <label className="btn small secondary" style={{ margin: 0, cursor: 'pointer' }}>
                    {editing.has_photo ? 'Replace photo' : 'Add photo'}
                    <input type="file" accept="image/*" capture="environment" style={{ display: 'none' }} disabled={photoBusy} onChange={pickPhoto} />
                  </label>
                  {editing.has_photo && (
                    <button className="btn small danger" disabled={photoBusy} onClick={removePhoto}>
                      {photoBusy ? 'Working…' : 'Remove'}
                    </button>
                  )}
                </div>
              </div>
              {editing.id && (
                <div className="url-fetch-row" style={{ marginTop: 8, display: 'flex', gap: 6 }}>
                  <input
                    type="url"
                    placeholder="Paste image URL (e.g. vendor or Shopify CDN link)…"
                    value={photoUrl}
                    disabled={photoBusy}
                    onChange={(e) => setPhotoUrl(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); fetchPhotoFromUrl() } }}
                    style={{ flex: 1 }}
                  />
                  <button className="btn small secondary" type="button" disabled={photoBusy || !photoUrl.trim()} onClick={fetchPhotoFromUrl}>
                    {photoBusy ? 'Working…' : 'Fetch'}
                  </button>
                </div>
              )}
              {photoError && <div className="error">{photoError}</div>}
            </div>
          ) : (
            <p className="muted">Save the item first, then add a photo.</p>
          )}
          <div className="form-grid">
            <div><label>SKU *</label><input value={editing.sku} onChange={(e) => setEditing({ ...editing, sku: e.target.value })} /></div>
            <div><label>Name *</label><input value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} /></div>
            <div><label>Type</label>
              <select value={editing.item_type} onChange={(e) => setEditing({ ...editing, item_type: e.target.value })}>
                <option value="stock">Stock / raw part</option>
                <option value="assembly">Assembly (has BOM)</option>
                <option value="service">Service (no stock)</option>
              </select>
            </div>
            <div><label>Trackable (serial per unit)</label>
              <select value={editing.trackable ? 'yes' : 'no'} onChange={(e) => setEditing({ ...editing, trackable: e.target.value === 'yes' })}>
                <option value="no">No</option>
                <option value="yes">Yes — assign serials at completion</option>
              </select>
            </div>
            <div><label>Category</label><input value={editing.category} onChange={(e) => setEditing({ ...editing, category: e.target.value })} /></div>
            <div><label>Unit</label><input value={editing.unit} onChange={(e) => setEditing({ ...editing, unit: e.target.value })} /></div>
            <div>
              <label>Barcode</label>
              <div style={{ display: 'flex', gap: 6 }}>
                <input style={{ flex: 1 }} value={editing.barcode || ''} onChange={(e) => setEditing({ ...editing, barcode: e.target.value })} placeholder="Auto-generated if left blank" />
                <button type="button" className="btn small secondary" onClick={generateBarcode}>Generate</button>
              </div>
              <p className="muted" style={{ fontSize: 12, margin: '4px 0 0' }}>
                An internal EAN-13 barcode is created automatically when this is left blank.
              </p>
            </div>
            <div>
              <label>Primary vendor / supplier</label>
              <select style={{ width: '100%' }} value={editing.primary_vendor_id ?? ''} onChange={(e) => pickVendor('primary', e.target.value)}>
                <option value="">— None —</option>
                {vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
                <option value="__new__">＋ Add new vendor…</option>
              </select>
              {!editing.primary_vendor_id && editing.source_vendor && (
                <p className="muted" style={{ fontSize: 12, margin: '4px 0 0' }}>
                  Current text: {editing.source_vendor}. Pick “＋ Add new vendor…” to add it to the vendor list.
                </p>
              )}
            </div>
            <div>
              <label>Secondary / backup vendor</label>
              <select style={{ width: '100%' }} value={editing.secondary_vendor_id ?? ''} onChange={(e) => pickVendor('secondary', e.target.value)}>
                <option value="">— None —</option>
                {vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
                <option value="__new__">＋ Add new vendor…</option>
              </select>
              <p className="muted" style={{ fontSize: 12, margin: '4px 0 0' }}>
                Optional backup supplier used when the primary cannot supply.
              </p>
            </div>
            <div><label>Unit cost ($)</label><input type="number" step="0.01" min="0" value={editing.unit_cost} onChange={(e) => setEditing({ ...editing, unit_cost: e.target.value })} /></div>
            <div><label>Unit price ($)</label><input type="number" step="0.01" min="0" value={editing.unit_price} onChange={(e) => setEditing({ ...editing, unit_price: e.target.value })} /></div>
            <div><label>Reorder level</label><input type="number" step="1" min="0" value={editing.reorder_level} onChange={(e) => setEditing({ ...editing, reorder_level: e.target.value })} /></div>
            <div><label>Max qty</label><input type="number" step="1" min="0" value={editing.max_qty} onChange={(e) => setEditing({ ...editing, max_qty: e.target.value })} /></div>
            <div style={{ gridColumn: '1 / -1' }}>
              <label>Superseded by (optional)</label>
              <select style={{ width: '100%' }} value={editing.superseded_by ?? ''} onChange={(e) => setEditing({ ...editing, superseded_by: e.target.value ? Number(e.target.value) : null })}>
                <option value="">— None —</option>
                {allItems.filter((x) => x.id !== editing.id).map((x) => (
                  <option key={x.id} value={x.id}>{x.sku} — {x.name}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="form-row"><label>Description</label><textarea rows={2} style={{ width: '100%' }} value={editing.description} onChange={(e) => setEditing({ ...editing, description: e.target.value })} /></div>
        </Modal>
      )}

      {vendorDialog && (
        <Modal title="New vendor" onClose={() => setVendorDialog(null)}
          footer={<>
            <button className="btn secondary" onClick={() => setVendorDialog(null)}>Cancel</button>
            <button className="btn" onClick={submitVendor}>Create vendor</button>
          </>}>
          {vendorError && <div className="error">{vendorError}</div>}
          <p className="muted" style={{ marginTop: 0 }}>Add a supplier to your vendor list and select it for this item.</p>
          <div className="form-grid">
            <div style={{ gridColumn: '1 / -1' }}><label>Name *</label><input style={{ width: '100%' }} value={vendorDialog.name} onChange={(e) => setVendorDialog({ ...vendorDialog, name: e.target.value })} autoFocus /></div>
            <div><label>Contact</label><input value={vendorDialog.contact} onChange={(e) => setVendorDialog({ ...vendorDialog, contact: e.target.value })} /></div>
            <div><label>Email</label><input value={vendorDialog.email} onChange={(e) => setVendorDialog({ ...vendorDialog, email: e.target.value })} /></div>
            <div><label>Phone</label><input value={vendorDialog.phone} onChange={(e) => setVendorDialog({ ...vendorDialog, phone: e.target.value })} /></div>
            <div style={{ gridColumn: '1 / -1' }}><label>Address</label><input style={{ width: '100%' }} value={vendorDialog.address} onChange={(e) => setVendorDialog({ ...vendorDialog, address: e.target.value })} /></div>
          </div>
        </Modal>
      )}
    </div>
  )
}
