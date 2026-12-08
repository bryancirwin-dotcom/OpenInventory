import { useEffect, useState } from 'react'
import { api } from '../api.js'
import { useSortable, SortTh } from '../components/sortable.jsx'

const money = (n) => `$${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

export default function Dashboard({ onNavigate }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const lowSort = useSortable('sku')
  const txnSort = useSortable('created_at', 'desc')
  const overstockSort = useSortable('sku')

  useEffect(() => {
    api.dashboard().then(setData).catch((e) => setError(e.message))
  }, [])

  if (error) return <div className="error">Failed to load dashboard: {error}</div>
  if (!data) return <p className="muted">Loading…</p>

  return (
    <div>
      <h1>Dashboard</h1>
      <p className="subtitle">Live snapshot of your inventory</p>

      <div className="cards">
        <div className="card"><div className="label">Active items</div><div className="value">{data.item_count}</div></div>
        <div className="card"><div className="label">Warehouses</div><div className="value">{data.warehouse_count}</div></div>
        <div className="card"><div className="label">Stock value</div><div className="value">{money(data.stock_value)}</div></div>
        <div className="card"><div className="label">Low stock</div><div className={`value ${data.low_stock_count ? 'warn' : ''}`}>{data.low_stock_count}</div></div>
        <div className="card"><div className="label">Overstock</div><div className={`value ${data.overstock_count ? 'warn' : ''}`}>{data.overstock_count}</div></div>
        <div className="card"><div className="label">Open POs</div><div className="value">{data.pending_pos}</div></div>
        <div className="card"><div className="label">Open SOs</div><div className="value">{data.open_sos}</div></div>
        <div className="card"><div className="label">Prod. orders</div><div className="value">{data.draft_production_orders}</div></div>
      </div>

      <div className="panel">
        <h2>Low stock (at or below reorder level)</h2>
        {data.low_stock.length === 0 ? <p className="muted">Nothing below reorder level. 🎉</p> : (
          <table>
            <thead><tr>
              <SortTh label="SKU" col="sku" sort={lowSort} />
              <SortTh label="Name" col="name" sort={lowSort} />
              <SortTh label="On hand" col="total_qty" sort={lowSort} align="right" />
              <SortTh label="Reorder level" col="reorder_level" sort={lowSort} align="right" />
            </tr></thead>
            <tbody>
              {lowSort.sort(data.low_stock).map((i) => (
                <tr key={i.id} className="low"><td><button className="linklike" onClick={() => onNavigate?.('partDetail', i.id)}>{i.sku}</button></td><td>{i.name}</td><td className="num">{i.total_qty}</td><td className="num">{i.reorder_level}</td></tr>
              ))}
            </tbody>
          </table>
        )}
        <button className="btn small secondary mt" onClick={() => onNavigate('stock')}>Go to stock →</button>
      </div>

      {data.overstock.length > 0 && (
        <div className="panel">
          <h2>Overstock (above max level)</h2>
          <table>
            <thead><tr>
              <SortTh label="SKU" col="sku" sort={overstockSort} />
              <SortTh label="Name" col="name" sort={overstockSort} />
              <SortTh label="On hand" col="total_qty" sort={overstockSort} align="right" />
              <SortTh label="Max qty" col="max_qty" sort={overstockSort} align="right" />
            </tr></thead>
            <tbody>
              {overstockSort.sort(data.overstock).map((i) => (
                <tr key={i.id}><td><button className="linklike" onClick={() => onNavigate?.('partDetail', i.id)}>{i.sku}</button></td><td>{i.name}</td><td className="num">{i.total_qty}</td><td className="num">{i.max_qty}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="panel">
        <h2>Recent transactions</h2>
        <table>
          <thead><tr>
            <SortTh label="When" col="created_at" sort={txnSort} />
            <SortTh label="Type" col="type" sort={txnSort} />
            <SortTh label="SKU" col="sku" sort={txnSort} />
            <SortTh label="Warehouse" col="warehouse_code" sort={txnSort} />
            <SortTh label="Qty" col="qty" sort={txnSort} align="right" />
            <SortTh label="Reference" col="reference" sort={txnSort} />
          </tr></thead>
          <tbody>
            {txnSort.sort(data.recent_transactions).map((t) => (
              <tr key={t.id}>
                <td>{t.created_at ? new Date(t.created_at).toLocaleString() : ''}</td>
                <td><span className="badge gray">{t.type}</span></td>
                <td>{t.sku}</td>
                <td>{t.warehouse_code}</td>
                <td className="num">{t.qty > 0 ? `+${t.qty}` : t.qty}</td>
                <td>{t.reference}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
