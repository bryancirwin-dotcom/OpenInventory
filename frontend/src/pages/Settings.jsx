import { useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../api.js'

const GROUP_ORDER = ['Company', 'Email', 'Shopify', 'Inventory', 'Images', 'QuickBooks', 'Branding', 'Features', 'Maintenance']

export default function Settings() {
  const [data, setData] = useState(null)
  const [activeGroup, setActiveGroup] = useState('Company')
  const [form, setForm] = useState({})
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [backups, setBackups] = useState(null)
  const [backupBusy, setBackupBusy] = useState(false)
  const restoreInputRef = useRef(null)
  const [branding, setBranding] = useState(null)
  const [logoUrl, setLogoUrl] = useState('')
  const [logoBusy, setLogoBusy] = useState(false)
  const [logoError, setLogoError] = useState('')

  async function refresh() {
    try {
      const d = await api.getSettings()
      setData(d)
      setForm({ ...d.values })
      setDirty(false)
      setError('')
    } catch (e) { setError(e.message) }
  }

  useEffect(() => { refresh() }, [])
  useEffect(() => { if (activeGroup === 'Maintenance') loadBackups() }, [activeGroup])
  useEffect(() => { if (activeGroup === 'Branding') loadBranding() }, [activeGroup])

  async function loadBackups() {
    try { setBackups(await api.getBackups()) } catch (e) { setError(e.message) }
  }

  async function restoreFromFile(file) {
    if (!file) return
    if (!file.name.toLowerCase().endsWith('.db')) { setError('Backup file must end in .db'); return }
    if (!confirm(`Restore the selected file "${file.name}"?\n\nThis REPLACES the live database. All current data is overwritten with the contents of the uploaded file.`)) return
    setBackupBusy(true)
    try {
      const r = await api.uploadRestore(file)
      setNotice(`Restored from uploaded file: ${r.restored_from}.`)
      await refresh()
      await loadBackups()
    } catch (e) { setError(e.message) } finally {
      setBackupBusy(false)
      if (restoreInputRef.current) restoreInputRef.current.value = ''
    }
  }

  async function loadBranding() {
    try { setBranding(await api.getBranding()) } catch (e) { setLogoError(e.message) }
  }

  async function uploadLogo(file) {
    if (!file) return
    setLogoBusy(true)
    setLogoError('')
    try {
      const b = await api.uploadLogo(file)
      setBranding(b)
      window.dispatchEvent(new Event('branding-changed'))
      setNotice('Logo updated.')
    } catch (e) { setLogoError(e.message) } finally { setLogoBusy(false) }
  }

  async function fetchLogoFromUrl() {
    const url = logoUrl.trim()
    if (!/^https?:\/\//i.test(url)) { setLogoError('URL must start with http:// or https://'); return }
    setLogoBusy(true)
    setLogoError('')
    try {
      const b = await api.logoFromUrl(url)
      setBranding(b)
      setLogoUrl('')
      window.dispatchEvent(new Event('branding-changed'))
      setNotice('Logo updated.')
    } catch (e) { setLogoError(e.message) } finally { setLogoBusy(false) }
  }

  async function resetLogo() {
    if (!confirm('Remove the custom logo and restore the default branding?')) return
    setLogoBusy(true)
    setLogoError('')
    try {
      await api.deleteLogo()
      await loadBranding()
      window.dispatchEvent(new Event('branding-changed'))
      setNotice('Custom logo removed — default branding restored.')
    } catch (e) { setLogoError(e.message) } finally { setLogoBusy(false) }
  }

  const groups = useMemo(() => {
    if (!data) return []
    // Branding is a fully custom tab (upload/URL/preview) — no catalog entries
    return GROUP_ORDER.filter((g) => g === 'Branding' || data.catalog.some((c) => c.group === g))
  }, [data])

  const fields = useMemo(() => {
    if (!data) return []
    return data.catalog.filter((c) => c.group === activeGroup)
  }, [data, activeGroup])

  function setField(key, value) {
    setForm((f) => ({ ...f, [key]: value }))
    setDirty(true)
    setNotice('')
  }

  async function save() {
    setSaving(true)
    try {
      const res = await api.updateSettings(form)
      if (res.errors?.length) setError(res.errors.join(' · '))
      else setNotice('Settings saved.')
      await refresh()
    } catch (e) { setError(e.message) } finally { setSaving(false) }
  }

  async function testSmtp() {
    setSaving(true)
    try {
      const res = await api.testSmtp()
      setNotice(`Test email sent to ${res.sent_to}.`)
    } catch (e) { setError(e.message) } finally { setSaving(false) }
  }

  async function testShopify() {
    setSaving(true)
    try {
      const res = await api.testShopify()
      setNotice(`Connection OK — Shopify returned ${res.location_count} location(s).`)
    } catch (e) { setError(e.message) } finally { setSaving(false) }
  }

  async function previewImport() {
    setSaving(true)
    try {
      const res = await api.shopifyImport(true)
      setNotice(`Preview: ${res.product_count} products, ${res.variants_with_sku} variants with SKU, ${res.variants_no_sku} without, ${res.unmapped_skus_in_oi} unknown in OI, ${res.locations_total} locations (${res.locations_mapped} mapped).`)
    } catch (e) { setError(e.message) } finally { setSaving(false) }
  }

  async function importNow() {
    if (!confirm('Import all Shopify products and inventory into OpenInventory?\nThis will create items for unknown SKUs and set stock for mapped warehouses.')) return
    setSaving(true)
    try {
      const res = await api.shopifyImport(false)
      setNotice(`Imported: ${res.created?.length ?? 0} new items, ${res.updated?.length ?? 0} updated, ${res.stock_rows} stock rows written.${res.locations_mapped ? ` Locations mapped: ${res.locations_mapped}` : ''}`)
      await refresh()
    } catch (e) { setError(e.message) } finally { setSaving(false) }
  }

  if (!data) return <p className="muted">Loading settings…</p>

  return (
    <div className="settings-page">
      <h1>Settings</h1>
      <p className="subtitle">All configurable options for this OpenInventory instance — stored in the database, applied immediately.</p>

      {error && <div className="error">{error}</div>}
      {notice && <div className="notice" onClick={() => setNotice('')}>{notice} (click to dismiss)</div>}

      <div className="settings-layout">
        <nav className="settings-nav">
          {groups.map((g) => (
            <button key={g} className={g === activeGroup ? 'active' : ''} onClick={() => { setActiveGroup(g); setNotice('') }}>
              {g}
            </button>
          ))}
        </nav>

        <div className="settings-body">
          {activeGroup === 'Company' && (
            <p className="muted" style={{ marginTop: 0 }}>Shown on outgoing purchase-order PDFs. Change these once and every new PO picks them up automatically.</p>
          )}
          {activeGroup === 'Email' && (
            <p className="muted" style={{ marginTop: 0 }}>Used for vendor emails from purchase orders. Weekly POs needs this to actually reach vendors.</p>
          )}
          {activeGroup === 'Images' && (
            <p className="muted" style={{ marginTop: 0 }}>Controls how item photos are stored when you upload a file or fetch one from a URL (Items → edit an item → Photo). Changes apply to new photos only.</p>
          )}
          {activeGroup === 'QuickBooks' && (
            <p className="muted" style={{ marginTop: 0 }}>Account names written into the QuickBooks Items CSV, and whether service items are included. Download the CSVs from Settings → Maintenance → Exports.</p>
          )}
          {activeGroup === 'Branding' && (
            <p className="muted" style={{ marginTop: 0 }}>Upload a logo (or point at one on the web) to replace the built-in OpenInventory wordmark in the sidebar. Stored on your server, never in the container image. PNG, SVG or JPEG, max 2 MB.</p>
          )}

          {activeGroup === 'Branding' && (
            <>
              <div className="branding-preview">
                {branding === null ? (
                  <p className="muted">Loading…</p>
                ) : branding.custom ? (
                  <>
                    <img src={branding.url} alt="Custom logo preview" />
                    <p className="muted" style={{ marginBottom: 0 }}>Current custom logo ({branding.type.toUpperCase()})</p>
                  </>
                ) : (
                  <>
                    <div className="wordmark">OpenInventory<small>open-source stock control</small></div>
                    <p className="muted" style={{ marginBottom: 0 }}>No custom logo set — the built-in wordmark is used everywhere.</p>
                  </>
                )}
              </div>

              <div className="btn-row">
                <label className="btn secondary" style={{ margin: 0, cursor: logoBusy ? 'wait' : 'pointer' }}>
                  {logoBusy ? 'Working…' : (branding?.custom ? 'Replace logo…' : 'Upload logo…')}
                  <input type="file" accept=".png,.jpg,.jpeg,.svg,image/png,image/jpeg,image/svg+xml" style={{ display: 'none' }} disabled={logoBusy}
                    onChange={(e) => { uploadLogo(e.target.files?.[0]); e.target.value = '' }} />
                </label>
                {branding?.custom && (
                  <button className="btn small danger" disabled={logoBusy} onClick={resetLogo}>Reset to default</button>
                )}
              </div>
              <p className="muted" style={{ fontSize: 12, marginTop: 6 }}>PNG, SVG or JPEG · max 2 MB · transparent PNG recommended.</p>

              <div className="url-fetch-row" style={{ display: 'flex', gap: 6, marginTop: 14 }}>
                <input
                  type="url"
                  placeholder="…or paste an image URL (your CDN, website, GitHub…)"
                  value={logoUrl}
                  disabled={logoBusy}
                  onChange={(e) => setLogoUrl(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); fetchLogoFromUrl() } }}
                  style={{ flex: 1 }}
                />
                <button className="btn small secondary" disabled={logoBusy || !logoUrl.trim()} onClick={fetchLogoFromUrl}>
                  {logoBusy ? 'Working…' : 'Fetch'}
                </button>
              </div>
              {logoError && <div className="error" style={{ marginTop: 8 }}>{logoError}</div>}

              <p className="muted" style={{ fontSize: 12, marginTop: 14, marginBottom: 0 }}>
                Your logo is stored on the server (next to the database / in the /data volume) and is never baked into the container image.
                It appears in the sidebar and browser tab icon. PDF letterheads use the custom logo only when it is a PNG or JPEG — SVGs can't be drawn into PDFs, so those fall back to the built-in letterhead.
                <strong> Reset to default</strong> deletes the stored file and restores the built-in branding everywhere.
              </p>
            </>
          )}

          {fields.map((field) => {
            const key = field.key
            const val = form[key]
            if (field.type === 'bool') {
              const on = val === true || val === 'true'
              return (
                <div key={key} className="setting-row">
                  <div>
                    <div className="setting-label">{field.label}</div>
                    {field.help && <div className="setting-help">{field.help}</div>}
                  </div>
                  <label className="toggle">
                    <input type="checkbox" checked={on} onChange={(e) => setField(key, e.target.checked)} />
                    <span className="slider" />
                  </label>
                </div>
              )
            }
            if (field.type === 'int') {
              return (
                <div key={key} className="setting-row">
                  <div>
                    <div className="setting-label">{field.label}</div>
                    {field.help && <div className="setting-help">{field.help}</div>}
                  </div>
                  <input className="setting-input small" type="number" value={val ?? ''} onChange={(e) => setField(key, e.target.value)} />
                </div>
              )
            }
            if (field.type === 'password') {
              const isSet = data.secrets_set?.[key]
              return (
                <div key={key} className="setting-row">
                  <div>
                    <div className="setting-label">{field.label}</div>
                    {field.help && <div className="setting-help">{field.help}</div>}
                    {isSet && <div className="setting-help ok">✓ saved</div>}
                  </div>
                  <input
                    className="setting-input"
                    type="password"
                    placeholder={isSet ? 'Leave blank to keep existing' : 'Enter password'}
                    value={val ?? ''}
                    onChange={(e) => setField(key, e.target.value)}
                    autoComplete="new-password"
                  />
                </div>
              )
            }
            if (field.type === 'textarea') {
              return (
                <div key={key} className="setting-row stacked">
                  <div>
                    <div className="setting-label">{field.label}</div>
                    {field.help && <div className="setting-help">{field.help}</div>}
                  </div>
                  <textarea className="setting-input" rows={4} value={val ?? ''} onChange={(e) => setField(key, e.target.value)} />
                </div>
              )
            }
            return (
              <div key={key} className="setting-row">
                <div>
                  <div className="setting-label">{field.label}</div>
                  {field.help && <div className="setting-help">{field.help}</div>}
                </div>
                <input className="setting-input" type="text" value={val ?? ''} onChange={(e) => setField(key, e.target.value)} />
              </div>
            )
          })}

          {/* Test buttons for email / shopify */}
          {activeGroup === 'Email' && (
            <div className="btn-row" style={{ marginTop: 8 }}>
              <button className="btn secondary" onClick={testSmtp} disabled={saving}>Send test email</button>
              <span className="muted" style={{ fontSize: 12 }}>Sends to the configured From address itself.</span>
            </div>
          )}
          {activeGroup === 'Shopify' && (
            <>
              <div className="btn-row" style={{ marginTop: 8 }}>
                <button className="btn secondary" onClick={testShopify} disabled={saving}>Test Shopify connection</button>
                <span className="muted" style={{ fontSize: 12 }}>Exchanges the client credentials for a token and lists locations.</span>
              </div>
              <div className="btn-row" style={{ marginTop: 0 }}>
                <button className="btn secondary" onClick={previewImport} disabled={saving}>Preview import</button>
                <button className="btn" onClick={importNow} disabled={saving}>Import from Shopify now</button>
              </div>
            </>
          )}

          {activeGroup === 'Maintenance' && (
            <>
              <p className="muted" style={{ marginTop: 0 }}>Back up the database and restore previous backups, or download exports to bring into other tools. Backups live on the same Docker volume as the data, so they persist across rebuilds.</p>

              <h2 style={{ fontSize: 15, margin: '4px 0 8px' }}>Exports</h2>
              <p className="muted" style={{ marginTop: 0, fontSize: 13 }}>QuickBooks-importable CSVs. Account mapping is set in the QuickBooks tab. For the full valuation and reports, open Reports in the sidebar.</p>
              <div className="btn-row" style={{ marginBottom: 16 }}>
                <a className="btn secondary" href="/api/quickbooks/items.csv" download>Items CSV</a>
                <a className="btn secondary" href="/api/quickbooks/vendors.csv" download>Vendors CSV</a>
                <a className="btn secondary" href="/api/quickbooks/customers.csv" download>Customers CSV</a>
                <a className="btn secondary" href="/api/quickbooks/open-purchase-orders.csv" download>Open POs CSV</a>
                <a className="btn secondary" href="/api/quickbooks/open-sales-orders.csv" download>Open SOs CSV</a>
              </div>

              <h2 style={{ fontSize: 15, margin: '4px 0 8px' }}>Backups</h2>
              <div className="cards" style={{ marginBottom: 12 }}>
                <div className="card"><div className="label">Database</div><div className="value" style={{ fontSize: 16 }}>openinventory.db</div></div>
                <div className="card"><div className="label">On server</div><div className="value" style={{ fontSize: 16 }}>{backups ? `${backups.length} backup(s)` : '…'}</div></div>
              </div>

              <div className="btn-row" style={{ marginBottom: 14 }}>
                <a className="btn secondary" href="/api/settings/backup/download" download="openinventory.db">Download database</a>
                <button className="btn" disabled={backupBusy} onClick={async () => {
                  setBackupBusy(true)
                  try {
                    const r = await api.runBackup()
                    setNotice(`Backup created: ${r.name} (${Math.round(r.bytes / 1024)} KB). Retention setting: ${r.kept}.`)
                    await loadBackups()
                  } catch (e) { setError(e.message) } finally { setBackupBusy(false) }
                }}>{backupBusy ? 'Backing up…' : 'Backup now'}</button>
              </div>

              <div className="btn-row" style={{ marginBottom: 14, alignItems: 'center' }}>
                <input
                  ref={restoreInputRef}
                  type="file"
                  accept=".db"
                  style={{ display: 'none' }}
                  onChange={(e) => restoreFromFile(e.target.files?.[0])}
                />
                <button className="btn secondary" disabled={backupBusy} onClick={() => restoreInputRef.current?.click()}>Restore from file…</button>
                <span className="muted" style={{ fontSize: 13 }}>Select a <code>.db</code> backup from this computer (one you downloaded earlier, for example) and restore it as the live database.</span>
              </div>

              <table>
                <thead><tr><th>Backup</th><th className="num">Size</th><th>Created</th><th></th></tr></thead>
                <tbody>
                  {(backups ?? []).map((b) => (
                    <tr key={b.name}>
                      <td><code>{b.name}</code></td>
                      <td className="num">{(b.bytes / 1024).toFixed(0)} KB</td>
                      <td>{new Date(b.mtime).toLocaleString()}</td>
                      <td className="btn-row" style={{ flexWrap: 'nowrap' }}>
                        <button className="btn small danger" onClick={async () => {
                          if (!confirm(`Restore ${b.name}?\n\nThis REPLACES the live database on the next save. Unsaved counts are overwritten.`)) return
                          setBackupBusy(true)
                          try {
                            await api.restoreBackup(b.name)
                            setNotice(`Restored from ${b.name}.`)
                            await refresh()
                            await loadBackups()
                          } catch (e) { setError(e.message) } finally { setBackupBusy(false) }
                        }}>Restore</button>
                        <button className="btn small secondary" onClick={async () => {
                          if (!confirm(`Delete backup ${b.name}?`)) return
                          setBackupBusy(true)
                          try {
                            await api.deleteBackup(b.name)
                            setNotice(`Deleted ${b.name}.`)
                            await loadBackups()
                          } catch (e) { setError(e.message) } finally { setBackupBusy(false) }
                        }}>Delete</button>
                      </td>
                    </tr>
                  ))}
                  {backups && backups.length === 0 && <tr><td colSpan={4} className="muted" style={{ padding: 20, textAlign: 'center' }}>No backups yet. Click "Backup now" above.</td></tr>}
                </tbody>
              </table>
            </>
          )}

          <div className="btn-row" style={{ marginTop: 16, justifyContent: 'flex-end' }}>
            <button className="btn secondary" onClick={refresh} disabled={saving}>Discard changes</button>
            <button className="btn" onClick={save} disabled={!dirty || saving}>{saving ? 'Saving…' : 'Save changes'}</button>
          </div>
        </div>
      </div>
    </div>
  )
}
