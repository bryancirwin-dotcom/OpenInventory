import { useEffect, useMemo, useState } from 'react'
import { api } from '../api.js'
import { useSortable, SortTh } from '../components/sortable.jsx'
import { vendorColor } from '../components/vendorColor.js'

export default function ShopImports({ onNavigate }) {
  const [vendors, setVendors] = useState(null)
  const [active, setActive] = useState('all')
  const [search, setSearch] = useState('')
  const [rows, setRows] = useState([])
  const [error, setError] = useState('')
  const [importing, setImporting] = useState(false)
  const [notice, setNotice] = useState('')
  const sort = useSortable('sku')

  async function refreshVendors() {
    try {
      const v = await api.shopifyImportVendors()
      setVendors(v)
      const named = v.filter((x) => x.vendor)
      const total = v.reduce((a, x) => a + x.count, 0)
      if (active === 'all' && named.length === 1) setActive(named[0].vendor)
      else if (v.length === 0) setActive('all')
      else if (active !== 'all' && !v.some((x) => x.vendor === active || (active === '__uncat__' && x.vendor === ''))) {
        setActive(v[0]?.vendor ?? 'all')
      }
    } catch (e) { setError(e.message) }
  }

  async function importNow() {
    if (!confirm('Import finished goods from Shopify now?\nNew items will be created for unknown SKUs; mapped warehouses will receive the counts.')) return
    setImporting(true)
    setError('')
    try {
      const res = await api.shopifyImport(false)
      setNotice(`Imported: ${res.created?.length ?? 0} new, ${res.updated?.length ?? 0} updated, ${res.stock_rows} stock rows.`)
      await refreshVendors()
      await refreshRows()
    } catch (e) { setError(e.message) } finally { setImporting(false) }
  }

  async function refreshRows() {
    try {
      const param = { search }
      if (active === 'all') param.vendor = 'all'
      else if (active === '__uncat__') param.vendor = ''
      else param.vendor = active
      const d = await api.shopifyImports(param)
      setRows(d)
      setError('')
    } catch (e) { setError(e.message) }
  }

  useEffect(() => { refreshVendors() }, [])
  useEffect(() => { refreshRows() }, [active, search])

  const namedVendors = useMemo(() => (vendors ?? []).filter((v) => v.vendor), [vendors])
  const uncategorized = useMemo(() => (vendors ?? []).find((v) => v.vendor === ''), [vendors])
  const summary = useMemo(() => {
    const vs = vendors ?? []
    return {
      items: vs.reduce((a, v) => a + v.count, 0),
      qty: vs.reduce((a, v) => a + v.total_qty, 0),
      value: vs.reduce((a, v) => a + v.total_value, 0),
      vendors: namedVendors.length,
    }
  }, [vendors, namedVendors.length])

  if (!vendors) return <p className="muted">Loading Shopify imports…</p>

  const totalShopifyItems = summary.items

  return (
    <div>
      <h1>Shopify Imports</h1>
      <p className="subtitle">Finished-goods items imported from your Shopify store — grouped by source vendor</p>

      {error && <div className="error">{error}</div>}

      {totalShopifyItems === 0 ? (
        <EmptyState onNavigate={onNavigate} onImport={importNow} importing={importing} />
      ) : (
        <>
          <div className="cards">
            <div className="card"><div className="label">Imported items</div><div className="value">{summary.items}</div></div>
            <div className="card"><div className="label">Vendors</div><div className="value">{summary.vendors}</div></div>
            <div className="card"><div className="label">On hand</div><div className="value">{summary.qty.toLocaleString()}</div></div>
            <div className="card"><div className="label">Stock value</div><div className="value">${summary.value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div></div>
          </div>

          <div className="settings-layout">
            <div className="settings-body" style={{ padding: 0, overflow: 'auto' }}>
              <div className="shop-tabs-bar">
                <nav className="shop-import-tabs">
                  <button
                    style={{ borderBottom: active === 'all' ? '3px solid var(--navy)' : '3px solid transparent',
                             color: active === 'all' ? 'var(--navy)' : 'inherit' }}
                    onClick={() => setActive('all')}
                  >
                    All vendors <span className="tab-count">{summary.items}</span>
                  </button>
                  {namedVendors.map((v) => {
                    const c = vendorColor(v.vendor)
                    return (
                      <button
                        key={v.vendor}
                        style={{ borderBottom: active === v.vendor ? `3px solid ${c.accent}` : '3px solid transparent',
                                 color: active === v.vendor ? c.fg : 'inherit' }}
                        onClick={() => setActive(v.vendor)}
                        title={v.vendor}
                      >
                        <span className="tab-dot" style={{ background: c.dot }} />
                        <span className="tab-name">{v.vendor}</span>
                        <span className="tab-count" style={{ background: active === v.vendor ? c.accent : 'rgba(0,0,0,0.06)', color: active === v.vendor ? '#fff' : 'inherit' }}>{v.count}</span>
                      </button>
                    )
                  })}
                  {uncategorized && uncategorized.count > 0 && (
                    <button
                      style={{ borderBottom: active === '__uncat__' ? '3px solid var(--muted)' : '3px solid transparent',
                               color: active === '__uncat__' ? 'var(--text)' : 'inherit' }}
                      onClick={() => setActive('__uncat__')}
                    >
                      (Unspecified) <span className="tab-count">{uncategorized.count}</span>
                    </button>
                  )}
                </nav>
                <input type="search" className="shop-import-search" placeholder="Search SKU, name, barcode…" value={search} onChange={(e) => setSearch(e.target.value)} />
              </div>
              <table>
                <thead><tr>
                  <SortTh label="SKU" col="sku" sort={sort} />
                  <SortTh label="Name" col="name" sort={sort} />
                  <SortTh label="Vendor / supplier" col="source_vendor" sort={sort} />
                  <SortTh label="Category" col="category" sort={sort} />
                  <SortTh label="On hand" col="on_hand" sort={sort} align="right" />
                  <SortTh label="Cost" col="unit_cost" sort={sort} align="right" />
                  <SortTh label="Price" col="unit_price" sort={sort} align="right" />
                </tr></thead>
                <tbody>
                  {sort.sort(rows).map((r) => {
                    const c = vendorColor(r.source_vendor)
                    return (
                    <tr key={r.id}>
                      <td>
                        <span className="tag-dot" style={{ background: c.dot }} title={`Source vendor: ${r.source_vendor || 'unspecified'}`} />
                        <button className="linklike" onClick={() => onNavigate?.('partDetail', r.id)}>{r.sku}</button>
                      </td>
                      <td>{r.name}</td>
                      <td>{r.source_vendor || <span className="muted">—</span>}</td>
                      <td className="muted">{r.category || '—'}</td>
                      <td className="num">{r.on_hand}</td>
                      <td className="num">${Number(r.unit_cost).toFixed(2)}</td>
                      <td className="num">${Number(r.unit_price).toFixed(2)}</td>
                    </tr>
                    )
                  })}
                  {rows.length === 0 && <tr><td colSpan={7} className="muted" style={{ padding: 20, textAlign: 'center' }}>No imported items in this vendor tab — try a different one.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  )
}

function EmptyState({ onNavigate, onImport, importing }) {
  return (
    <div className="panel" style={{ textAlign: 'center', padding: 40 }}>
      <div style={{ fontSize: 48, lineHeight: 1 }}>🛒</div>
      <h2 style={{ marginTop: 12 }}>No Shopify items yet</h2>
      <p className="muted" style={{ maxWidth: 520, margin: '8px auto 16px' }}>
        Once you connect Shopify and import finished-goods, they'll appear here — organized by the
        <strong> source vendor </strong>stored on each product in Shopify (e.g. Tembo Wholesale, PahaQue, VARGO, etc.).
      </p>
      <div className="btn-row" style={{ justifyContent: 'center' }}>
        <button className="btn" disabled={importing} onClick={onImport}>{importing ? 'Importing…' : '→ Import from Shopify now'}</button>
        <button className="btn secondary" onClick={() => onNavigate?.('shopify')}>Go to Shopify page</button>
      </div>
    </div>
  )
}
