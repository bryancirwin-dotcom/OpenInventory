import { useEffect, useState } from 'react'
import { api } from '../api.js'

export default function Shopify() {
  const [status, setStatus] = useState(null)
  const [locations, setLocations] = useState(null)
  const [warehouses, setWarehouses] = useState([])
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)

  async function refresh() {
    try {
      const s = await api.shopifyStatus()
      setStatus(s)
      if (s.connected) {
        const [locs, whs] = await Promise.all([api.shopifyLocations(), api.listWarehouses()])
        setLocations(locs)
        setWarehouses(whs)
      }
    } catch (e) { setError(e.message) }
  }

  useEffect(() => { refresh() }, [])

  async function mapLocation(shopifyLocationId, warehouseId) {
    setBusy(true)
    setError('')
    try {
      await api.shopifyMapLocation(shopifyLocationId, warehouseId)
      await refresh()
    } catch (e) { setError(e.message) } finally { setBusy(false) }
  }

  async function importNow() {
    if (!confirm('Import all Shopify products and inventory into OpenInventory?\nThis will create new items for unknown SKUs and set stock for mapped warehouses.')) return
    setBusy(true)
    setError('')
    try {
      const res = await api.shopifyImport(false)
      setNotice(`Imported: ${res.created?.length ?? 0} new items, ${res.updated?.length ?? 0} updated, ${res.stock_rows} stock rows written.${res.locations_mapped ? ` Locations mapped: ${res.locations_mapped}` : ''}`)
      await refresh()
    } catch (e) { setError(e.message) } finally { setBusy(false) }
  }

  async function previewImport() {
    setBusy(true)
    try {
      const res = await api.shopifyImport(true)
      setNotice(`Preview: ${res.product_count} products, ${res.variants_with_sku} variants with SKU, ${res.variants_no_sku} without, ${res.unmapped_skus_in_oi} SKUs not yet in OI, ${res.locations_total} locations (${res.locations_mapped} mapped).`)
    } catch (e) { setError(e.message) } finally { setBusy(false) }
  }

  if (!status) return <p className="muted">Checking Shopify connection…</p>

  return (
    <div>
      <h1>Shopify</h1>
      <p className="subtitle">Import finished-goods products and inventory from your store, mapped by location to warehouses</p>

      {error && <div className="error">{error}</div>}
      {notice && <div className="notice" onClick={() => setNotice('')}>{notice} (click to dismiss)</div>}

      <div className="cards">
        <div className="card">
          <div className="label">Connection</div>
          <div className="value" style={{ fontSize: 18, color: status.connected ? 'var(--green)' : 'var(--red)' }}>
            {status.connected ? 'Connected' : (status.configured ? 'Configured, not reachable' : 'Not configured')}
          </div>
        </div>
        {status.location_count != null && (
          <div className="card"><div className="label">Locations</div><div className="value">{status.location_count}</div></div>
        )}
      </div>

      {!status.configured && (
        <div className="panel">
          <h2>How to connect</h2>
          <p className="muted" style={{ marginTop: 0 }}>Open <strong>Settings → Shopify</strong> and enter:</p>
          <pre style={{ background: '#0a0f1a', color: '#e0e7ff', padding: 12, borderRadius: 8, overflow: 'auto' }}><code>Shop:         your-store.myshopify.com
Client ID:    from your Shopify custom app
Client Secret: from your Shopify custom app</code></pre>
          <p className="muted">The access token is exchanged automatically via the client-credentials grant and is never stored in the database as plain text. You can also set SHOPIFY_SHOP / SHOPIFY_CLIENT_ID / SHOPIFY_CLIENT_SECRET as environment variables — they are used as fallbacks.</p>
        </div>
      )}

      {status.connected && locations && (
        <>
          <div className="panel">
            <h2>Import finished goods</h2>
            <p className="muted" style={{ marginTop: 0 }}>Import all Shopify variants that have a SKU into OI items (any product type). Stock will be reconciled per mapped warehouse.</p>
            <div className="btn-row">
              <button className="btn secondary" disabled={busy} onClick={previewImport}>Preview import</button>
              <button className="btn" disabled={busy} onClick={importNow}>Import from Shopify now</button>
            </div>
          </div>

          <div className="panel">
            <h2>Location → warehouse mapping</h2>
            <p className="muted" style={{ marginTop: 0 }}>Map each Shopify location to an OI warehouse; those warehouses will receive the location's stock on import.</p>
            <table>
              <thead><tr><th>Shopify location</th><th>Type</th><th>Active</th><th>Warehouse</th></tr></thead>
              <tbody>
                {locations.map((loc) => (
                  <tr key={loc.shopify_location_id}>
                    <td><strong>{loc.name}</strong>{loc.city ? <span className="muted"> · {loc.city}{loc.country ? `, ${loc.country}` : ''}</span> : ''}</td>
                    <td><span className="badge gray">{loc.legacy ? 'legacy' : 'native'}</span></td>
                    <td>{loc.active ? '✓' : ''}</td>
                    <td>
                      <select value={loc.warehouse_id ?? ''} onChange={(e) => mapLocation(loc.shopify_location_id, Number(e.target.value) || 0)} disabled={busy}>
                        <option value="">— not mapped —</option>
                        {warehouses.map((w) => <option key={w.id} value={w.id}>{w.code} — {w.name}</option>)}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  )
}
