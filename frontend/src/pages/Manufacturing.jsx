import { useEffect, useState } from 'react'
import { api } from '../api.js'
import Modal from '../components/Modal.jsx'
import { useSortable, SortTh } from '../components/sortable.jsx'

export default function Manufacturing({ onNavigate }) {
  const [tab, setTab] = useState('bom')
  const [boms, setBoms] = useState([])
  const [items, setItems] = useState([])
  const [warehouses, setWarehouses] = useState([])
  const [prods, setProds] = useState([])
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const [bomEdit, setBomEdit] = useState(null)  // {assembly_id, sku, name, lines:[{component_id, qty}]}
  const [newProd, setNewProd] = useState(null)  // {item_id, warehouse_id, qty}
  const [savingComplete, setSavingComplete] = useState(false)
  const [completing, setCompleting] = useState(null)
  const [formError, setFormError] = useState('')
  const bomSort = useSortable('sku')
  const prodSort = useSortable('prod_number', 'desc')

  async function refresh() {
    try {
      const [b, i, w, p] = await Promise.all([api.listBOMs(), api.listItems(), api.listWarehouses(), api.listProds()])
      setBoms(b); setItems(i); setWarehouses(w); setProds(p); setError('')
    } catch (e) { setError(e.message) }
  }

  useEffect(() => { refresh() }, [])

  async function openBomEditor(assemblyId) {
    setFormError('')
    try {
      const bom = await api.getBOM(assemblyId)
      setBomEdit({ assembly_id: bom.assembly_id, sku: bom.assembly_sku, name: bom.assembly_name,
                   lines: bom.lines.map((l) => ({ component_id: l.component_id, qty: l.qty,
                                                  labor_hours: l.labor_hours ?? 0, labor_cost: l.labor_cost ?? 0 })) })
    } catch (e) { setError(e.message) }
  }


  async function submitBom() {
    setFormError('')
    try {
      await api.setBOM(bomEdit.assembly_id, bomEdit.lines.map((l) => ({ component_id: Number(l.component_id), qty: Number(l.qty),
                                                                         labor_hours: Number(l.labor_hours) || 0,
                                                                         labor_cost: Number(l.labor_cost) || 0 })))
      setBomEdit(null)
      setNotice('Bill of materials saved.')
      refresh()
    } catch (e) { setFormError(e.message) }
  }

  async function submitProd() {
    setFormError('')
    try {
      await api.createProd({ item_id: Number(newProd.item_id), warehouse_id: Number(newProd.warehouse_id), qty: Number(newProd.qty) })
      setNewProd(null)
      setNotice('Production order created.')
      refresh()
    } catch (e) { setFormError(e.message) }
  }

  const componentOptions = () => items.filter((i) => i.id !== bomEdit?.assembly_id).map((i) => <option key={i.id} value={i.id}>{i.sku} — {i.name}</option>)
  const statusBadge = (s) => ({ draft: 'amber', allocated: 'amber', completed: 'green', cancelled: 'red' }[s] ?? 'gray')
  const assemblyItems = items.filter((i) => i.item_type === 'assembly')

  function bomSummary() {
    const unitCostOf = (id) => items.find((i) => i.id === Number(id))?.unit_cost ?? 0
    const parts = bomEdit.lines.reduce((a, l) => a + Number(l.qty || 0) * unitCostOf(l.component_id), 0)
    const hrs = bomEdit.lines.reduce((a, l) => a + Number(l.labor_hours || 0), 0)
    const labor = bomEdit.lines.reduce((a, l) => a + Number(l.labor_cost || 0), 0)
    return <>Parts ${parts.toFixed(2)} &nbsp;·&nbsp; Labor {hrs} hr &nbsp;·&nbsp; Labor ${labor.toFixed(2)} &nbsp;·&nbsp; <strong>Total ${(parts + labor).toFixed(2)}</strong></>
  }

  const completeOrder = (p) => {
    const item = items.find((i) => i.id === p.item_id)
    if (item?.trackable) {
      setFormError('')
      setCompleting({ order: p, serials: Array(Math.round(p.qty)).fill('') })
      return
    }
    api.completeProd(p.id).then(refresh).catch((e) => setError(e.message))
  }

  const submitComplete = async () => {
    if (!completing) return
    setFormError('')
    const serials = completing.serials.map((s) => s.trim())
    if (serials.some((s) => !s)) { setFormError('Fill in every serial'); return }
    if (new Set(serials).size !== serials.length) { setFormError('Serial numbers must be unique'); return }
    setSavingComplete(true)
    try {
      await api.completeProd(completing.order.id, serials)
      setCompleting(null)
      refresh()
    } catch (e) { setFormError(e.message) }
    finally { setSavingComplete(false) }
  }

  return (
    <div>
      <h1>Manufacturing</h1>
      <p className="subtitle">Bills of materials and production orders — build finished goods from components</p>

      <div className="toolbar">
        <button className={`btn ${tab === 'bom' ? '' : 'secondary'}`} onClick={() => setTab('bom')}>Bill of materials</button>
        <button className={`btn ${tab === 'orders' ? '' : 'secondary'}`} onClick={() => setTab('orders')}>Production orders</button>
      </div>

      {error && <div className="error">{error}</div>}
      {notice && <div className="notice" onClick={() => setNotice('')}>{notice} (click to dismiss)</div>}

      {tab === 'bom' && (
        <>
          <div className="panel">
            <h2>Create / edit a BOM</h2>
            <p className="muted" style={{ marginTop: 0 }}>Pick an assembly item to edit its component list. Any "assembly" item can have a BOM; editing a stock item as an assembly converts it.</p>
            <select style={{ width: '100%', maxWidth: 480 }} value="" onChange={(e) => e.target.value && openBomEditor(Number(e.target.value))}>
              <option value="">Select assembly item…</option>
              {items.map((i) => <option key={i.id} value={i.id}>{i.sku} — {i.name} ({i.item_type})</option>)}
            </select>
          </div>
          <div className="panel" style={{ padding: 0, overflow: 'auto' }}>
            <table>
              <thead><tr>
                <SortTh label="Assembly" col="sku" sort={bomSort} />
                <SortTh label="Name" col="name" sort={bomSort} />
                <SortTh label="Components" col="components" sort={bomSort} align="right" />
                <th></th>
              </tr></thead>
              <tbody>
                {bomSort.sort(boms).map((b) => (
                  <tr key={b.assembly_id}>
                    <td><button className="linklike" onClick={() => onNavigate?.('partDetail', b.assembly_id)}>{b.sku}</button></td>
                    <td>{b.name}</td>
                    <td className="num">{b.components}</td>
                    <td><button className="btn small secondary" onClick={() => openBomEditor(b.assembly_id)}>Edit BOM</button></td>
                  </tr>
                ))}
                {boms.length === 0 && <tr><td colSpan={4} className="muted" style={{ padding: 20, textAlign: 'center' }}>No bills of materials defined yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </>
      )}

      {tab === 'orders' && (
        <>
          <div className="toolbar">
            <button className="btn" disabled={assemblyItems.length === 0}
              onClick={() => { setFormError(''); setNewProd({ item_id: assemblyItems[0]?.id ?? '', warehouse_id: warehouses[0]?.id ?? '', qty: 1 }) }}>
              + New production order
            </button>
            {assemblyItems.length === 0 && <span className="muted">Create an "assembly"-type item with a BOM first.</span>}
          </div>
          <div className="panel" style={{ padding: 0, overflow: 'auto' }}>
            <table>
              <thead><tr>
                <SortTh label="Prod #" col="prod_number" sort={prodSort} />
                <SortTh label="Item" col="item_name" sort={prodSort} />
                <SortTh label="Warehouse" col="warehouse_code" sort={prodSort} />
                <SortTh label="Qty" col="qty" sort={prodSort} align="right" />
                <SortTh label="Status" col="status" sort={prodSort} />
                <SortTh label="Created" col="created_at" sort={prodSort} />
                <th></th>
              </tr></thead>
              <tbody>
                {prodSort.sort(prods).map((p) => (
                  <tr key={p.id}>
                    <td><strong>{p.prod_number}</strong></td>
                    <td>{p.item_name}</td>
                    <td>{p.warehouse_code}</td>
                    <td className="num">{p.qty}</td>
                    <td><span className={`badge ${statusBadge(p.status)}`}>{p.status}</span></td>
                    <td>{new Date(p.created_at).toLocaleString()}</td>
                    <td className="btn-row" style={{ flexWrap: 'nowrap' }}>
                      {p.status === 'draft' && <>
                        <button className="btn small secondary" onClick={() => api.allocateProd(p.id).then(refresh).catch((e) => setError(e.message))}>Allocate</button>
                        <button className="btn small" onClick={() => completeOrder(p)}>Complete</button>
                        <button className="btn small danger" onClick={() => api.cancelProd(p.id).then(refresh).catch((e) => setError(e.message))}>Cancel</button>
                      </>}
                      {p.status === 'allocated' && <>
                        <button className="btn small secondary" onClick={() => api.deallocateProd(p.id).then(refresh).catch((e) => setError(e.message))}>Deallocate</button>
                        <button className="btn small" onClick={() => completeOrder(p)}>Complete</button>
                        <button className="btn small danger" onClick={() => api.cancelProd(p.id).then(refresh).catch((e) => setError(e.message))}>Cancel</button>
                      </>}
                    </td>
                  </tr>
                ))}
                {prods.length === 0 && <tr><td colSpan={7} className="muted" style={{ padding: 20, textAlign: 'center' }}>No production orders yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </>
      )}

      {bomEdit && (
        <Modal title={`BOM: ${bomEdit.sku} — ${bomEdit.name}`} onClose={() => setBomEdit(null)}
          footer={<><button className="btn secondary" onClick={() => setBomEdit(null)}>Cancel</button>
            <button className="btn" onClick={submitBom}>Save BOM</button></>}>
          {formError && <div className="error">{formError}</div>}
          <div className="bom-summary">
            {bomSummary()}
          </div>
          {bomEdit.lines.map((line, idx) => (
            <div key={idx} className="bom-line-row">
              <div>
                <label>Component</label>
                <select style={{ width: '100%' }} value={line.component_id} onChange={(e) => { const lines = [...bomEdit.lines]; lines[idx] = { ...line, component_id: e.target.value }; setBomEdit({ ...bomEdit, lines }) }}>
                  {componentOptions()}
                </select>
              </div>
              <div><label>Qty</label><input type="number" min="0" step="any" value={line.qty} onChange={(e) => { const lines = [...bomEdit.lines]; lines[idx] = { ...line, qty: e.target.value }; setBomEdit({ ...bomEdit, lines }) }} /></div>
              <div><label>Labor hrs</label><input type="number" min="0" step="any" value={line.labor_hours ?? 0} onChange={(e) => { const lines = [...bomEdit.lines]; lines[idx] = { ...line, labor_hours: e.target.value }; setBomEdit({ ...bomEdit, lines }) }} /></div>
              <div><label>Labor $</label><input type="number" min="0" step="0.01" value={line.labor_cost ?? 0} onChange={(e) => { const lines = [...bomEdit.lines]; lines[idx] = { ...line, labor_cost: e.target.value }; setBomEdit({ ...bomEdit, lines }) }} /></div>
              <div><button className="btn small danger" onClick={() => setBomEdit({ ...bomEdit, lines: bomEdit.lines.filter((_, i) => i !== idx) })}>✕</button></div>
            </div>
          ))}
          <button className="btn small secondary" onClick={() => {
            const first = items.find((i) => i.id !== bomEdit.assembly_id)
            setBomEdit({ ...bomEdit, lines: [...bomEdit.lines, { component_id: first?.id ?? '', qty: 1, labor_hours: 0, labor_cost: 0 }] })
          }}>+ Add component</button>
        </Modal>
      )}

      {newProd && (
        <Modal title="New production order" onClose={() => setNewProd(null)}
          footer={<><button className="btn secondary" onClick={() => setNewProd(null)}>Cancel</button>
            <button className="btn" onClick={submitProd}>Create</button></>}>
          {formError && <div className="error">{formError}</div>}
          <div className="form-row"><label>Assembly to build</label>
            <select style={{ width: '100%' }} value={newProd.item_id} onChange={(e) => setNewProd({ ...newProd, item_id: e.target.value })}>
              {assemblyItems.map((i) => <option key={i.id} value={i.id}>{i.sku} — {i.name}{i.trackable ? ' (trackable)' : ''}</option>)}
            </select>
          </div>
          <div className="form-grid">
            <div><label>Warehouse</label>
              <select style={{ width: '100%' }} value={newProd.warehouse_id} onChange={(e) => setNewProd({ ...newProd, warehouse_id: e.target.value })}>
                {warehouses.map((w) => <option key={w.id} value={w.id}>{w.code} — {w.name}</option>)}
              </select>
            </div>
            <div><label>Qty to build</label><input type="number" min="1" step="any" value={newProd.qty} onChange={(e) => setNewProd({ ...newProd, qty: e.target.value })} autoFocus /></div>
          </div>
          <p className="muted">Completing the order consumes the BOM components and produces the assembly, in one all-or-nothing step. If the assembly is marked <em>trackable</em>, you'll be asked for one serial per unit at completion.</p>
        </Modal>
      )}

      {completing && (
        <Modal title={`Serial numbers — ${completing.order.prod_number}`} onClose={() => setCompleting(null)}
          footer={<><button className="btn secondary" onClick={() => setCompleting(null)}>Cancel</button>
            <button className="btn" disabled={savingComplete} onClick={submitComplete}>{savingComplete ? 'Completing…' : 'Complete order'}</button></>}>
          {formError && <div className="error">{formError}</div>}
          <p className="muted" style={{ marginTop: 0 }}>Assign one serial per unit. They will be printed on the completion report and shown on the part detail page.</p>
          <div className="serial-grid">
            {completing.serials.map((s, i) => (
              <div key={i}><label>Unit {i + 1}</label>
                <input style={{ width: '100%' }} placeholder="Serial number" value={s}
                       onChange={(e) => { const next = [...completing.serials]; next[i] = e.target.value; setCompleting({ ...completing, serials: next }) }} autoFocus={i === 0} />
              </div>
            ))}
          </div>
        </Modal>
      )}
    </div>
  )
}
