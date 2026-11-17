import { useEffect, useState } from 'react'
import { api } from '../api.js'
import { useSortable, SortTh } from '../components/sortable.jsx'

const TYPES = ['', 'receipt', 'issue', 'adjust', 'transfer_in', 'transfer_out', 'production_consume', 'production']

export default function Transactions({ onNavigate }) {
  const [rows, setRows] = useState([])
  const [warehouses, setWarehouses] = useState([])
  const [txnType, setTxnType] = useState('')
  const [warehouseId, setWarehouseId] = useState('')
  const [error, setError] = useState('')
  const sort = useSortable('created_at', 'desc')

  useEffect(() => {
    api.listWarehouses().then(setWarehouses).catch(() => {})
  }, [])

  useEffect(() => {
    api.transactions({ txn_type: txnType, warehouse_id: warehouseId, limit: 300 })
      .then(setRows)
      .catch((e) => setError(e.message))
  }, [txnType, warehouseId])

  return (
    <div>
      <h1>Transactions</h1>
      <p className="subtitle">Immutable ledger of every stock movement</p>

      <div className="toolbar">
        <select value={txnType} onChange={(e) => setTxnType(e.target.value)}>
          {TYPES.map((t) => <option key={t} value={t}>{t || 'All types'}</option>)}
        </select>
        <select value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)}>
          <option value="">All warehouses</option>
          {warehouses.map((w) => <option key={w.id} value={w.id}>{w.code}</option>)}
        </select>
      </div>

      {error && <div className="error">{error}</div>}

      <div className="panel" style={{ padding: 0, overflow: 'auto' }}>
        <table>
          <thead><tr>
            <SortTh label="#" col="id" sort={sort} />
            <SortTh label="When" col="created_at" sort={sort} />
            <SortTh label="Type" col="type" sort={sort} />
            <SortTh label="SKU" col="sku" sort={sort} />
            <SortTh label="Item" col="item_name" sort={sort} />
            <SortTh label="WH" col="warehouse_code" sort={sort} />
            <SortTh label="Qty" col="qty" sort={sort} align="right" />
            <SortTh label="Reference" col="reference" sort={sort} />
            <th>Note</th>
          </tr></thead>
          <tbody>
            {sort.sort(rows).map((t) => (
              <tr key={t.id}>
                <td className="muted">{t.id}</td>
                <td>{t.created_at ? new Date(t.created_at).toLocaleString() : ''}</td>
                <td><span className="badge gray">{t.type}</span></td>
                <td><button className="linklike" onClick={() => onNavigate?.('partDetail', t.item_id)}>{t.sku}</button></td>
                <td>{t.item_name}</td>
                <td>{t.warehouse_code}</td>
                <td className="num" style={{ color: t.qty >= 0 ? 'var(--green)' : 'var(--red)' }}>{t.qty > 0 ? `+${t.qty}` : t.qty}</td>
                <td>{t.reference}</td>
                <td className="muted">{t.note}</td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={9} className="muted" style={{ padding: 20, textAlign: 'center' }}>No transactions.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  )
}
