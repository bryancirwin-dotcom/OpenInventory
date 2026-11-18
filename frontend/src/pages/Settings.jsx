import { useEffect, useMemo, useState } from 'react'
import { api } from '../api.js'

const GROUP_ORDER = ['Company', 'Email', 'Shopify', 'Inventory', 'Features']

export default function Settings() {
  const [data, setData] = useState(null)
  const [activeGroup, setActiveGroup] = useState('Company')
  const [form, setForm] = useState({})
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')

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

  const groups = useMemo(() => {
    if (!data) return []
    return GROUP_ORDER.filter((g) => data.catalog.some((c) => c.group === g))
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

          <div className="btn-row" style={{ marginTop: 16, justifyContent: 'flex-end' }}>
            <button className="btn secondary" onClick={refresh} disabled={saving}>Discard changes</button>
            <button className="btn" onClick={save} disabled={!dirty || saving}>{saving ? 'Saving…' : 'Save changes'}</button>
          </div>
        </div>
      </div>
    </div>
  )
}
