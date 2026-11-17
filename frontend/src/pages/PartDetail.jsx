import { useEffect, useState } from 'react'
import { api } from '../api.js'

const money = (n) => `$${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

export default function PartDetail({ itemId, onNavigate }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    setData(null)
    api.itemDetail(itemId).then(setData).catch((e) => setError(e.message))
  }, [itemId])

  if (error) return (
    <div><button className="btn small secondary" onClick={() => onNavigate('items')}>← Back to items</button>
      <div className="error mt">Failed to load part: {error}</div></div>
  )
  if (!data) return <p className="muted">Loading part…</p>

  const { item, stock, bom, where_used, open_pos, open_sos, recent_transactions } = data
  const go = (id) => onNavigate('partDetail', id)

  return (
    <div>
      <div className="detail-header">
        <button className="btn small secondary" onClick={() => onNavigate('items')}>← Items</button>
        <div className="detail-title">
          <h1>{item.sku}</h1>
          <p className="subtitle" style={{ margin: 0 }}>{item.name}</p>
        </div>
      </div>

      <div className="cards">
        <div className="card"><div className="label">Type</div><div className="value" style={{ fontSize: 18, textTransform: 'capitalize' }}>{item.item_type}</div></div>
        <div className="card"><div className="label">Category</div><div className="value" style={{ fontSize: 18 }}>{item.category || '—'}</div></div>
        <div className="card"><div className="label">On hand</div><div className="value">{item.total_qty}</div></div>
        <div className="card"><div className="label">Unit cost</div><div className="value">{money(item.unit_cost)}</div></div>
        <div className="card"><div className="label">Unit price</div><div className="value">{money(item.unit_price)}</div></div>
        <div className="card"><div className="label">Reorder level</div><div className="value">{item.reorder_level}</div></div>
      </div>

      {item.barcode && <p className="muted">Barcode: <code>{item.barcode}</code></p>}
      {item.description && <p style={{ whiteSpace: 'pre-wrap' }}>{item.description}</p>}

      <div className="panel">
        <h2>Stock by warehouse</h2>
        {stock.length === 0 ? <p className="muted">No stock on hand anywhere.</p> : (
          <table>
            <thead><tr><th>Warehouse</th><th className="num">Qty</th></tr></thead>
            <tbody>{stock.map((s) => <tr key={s.warehouse_id}><td>{s.warehouse_code} — {s.warehouse_name}</td><td className="num">{s.qty}</td></tr>)}</tbody>
          </table>
        )}
      </div>

      {bom.length > 0 && (
        <div className="panel">
          <h2>Components (BOM)</h2>
          <table>
            <thead><tr><th>SKU</th><th>Component</th><th className="num">Qty per assembly</th></tr></thead>
            <tbody>
              {bom.map((l) => (
                <tr key={l.component_id}>
                  <td><button className="linklike" onClick={() => go(l.component_id)}>{l.sku}</button></td>
                  <td>{l.name}</td>
                  <td className="num">{l.qty}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {where_used.length > 0 && (
        <div className="panel">
          <h2>Where used (parent assemblies)</h2>
          <table>
            <thead><tr><th>SKU</th><th>Assembly</th><th className="num">Qty per assembly</th></tr></thead>
            <tbody>
              {where_used.map((l) => (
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
            <thead><tr><th>PO #</th><th>Vendor</th><th>Status</th><th className="num">Ordered</th><th className="num">Received</th><th className="num">Unit cost</th></tr></thead>
            <tbody>
              {open_pos.map((l, i) => (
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
            <thead><tr><th>SO #</th><th>Customer</th><th>Status</th><th className="num">Ordered</th><th className="num">Shipped</th><th className="num">Unit price</th></tr></thead>
            <tbody>
              {open_sos.map((l, i) => (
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
            <thead><tr><th>When</th><th>Type</th><th>WH</th><th className="num">Qty</th><th>Reference</th></tr></thead>
            <tbody>
              {recent_transactions.map((t) => (
                <tr key={t.id}><td>{t.created_at ? new Date(t.created_at).toLocaleString() : ''}</td><td><span className="badge gray">{t.type}</span></td>
                  <td>{t.warehouse_code}</td><td className="num">{t.qty > 0 ? `+${t.qty}` : t.qty}</td><td>{t.reference}</td></tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}
