import { useState } from 'react'
import { useEffect } from 'react'
import { api } from './api.js'
import Dashboard from './pages/Dashboard.jsx'
import Items from './pages/Items.jsx'
import PartDetail from './pages/PartDetail.jsx'
import Stock from './pages/Stock.jsx'
import Transactions from './pages/Transactions.jsx'
import Purchasing from './pages/Purchasing.jsx'
import Suggestions from './pages/Suggestions.jsx'
import MRP from './pages/MRP.jsx'
import Reports from './pages/Reports.jsx'
import WriteOffs from './pages/WriteOffs.jsx'
import BulkInventory from './pages/BulkInventory.jsx'
import QuickBooks from './pages/QuickBooks.jsx'
import Shopify from './pages/Shopify.jsx'
import ShopImports from './pages/ShopImports.jsx'
import Settings from './pages/Settings.jsx'
import Sales from './pages/Sales.jsx'
import Manufacturing from './pages/Manufacturing.jsx'

const PAGES = [
  { id: 'dashboard', label: 'Dashboard', component: Dashboard },
  { id: 'items', label: 'Items', component: Items },
  { id: 'stock', label: 'Stock & Warehouses', component: Stock },
  { id: 'transactions', label: 'Transactions', component: Transactions },
  { id: 'purchasing', label: 'Purchasing', component: Purchasing },
  { id: 'suggestions', label: 'Purchase Suggestions', component: Suggestions },
  { id: 'mrp', label: 'MRP', component: MRP },
  { id: 'sales', label: 'Sales', component: Sales },
  { id: 'manufacturing', label: 'Manufacturing', component: Manufacturing },
  { id: 'reports', label: 'Reports', component: Reports },
  { id: 'writeoffs', label: 'Write-offs', component: WriteOffs },
  { id: 'quickbooks', label: 'QuickBooks', component: QuickBooks },
  { id: 'bulk-inventory', label: 'Bulk Inventory', component: BulkInventory },
  { id: 'shopify', label: 'Shopify', component: Shopify },
  { id: 'shop-imports', label: 'Shopify Imports', component: ShopImports },
  { id: 'settings', label: 'Settings', component: Settings },
]

export default function App() {
  const [route, setRoute] = useState({ page: 'dashboard', param: null })
  const [branding, setBranding] = useState({ custom: false, url: '' })
  const onNavigate = (page, param = null) => setRoute({ page, param })

  useEffect(() => {
    const load = () => api.getBranding().then(setBranding).catch(() => setBranding({ custom: false, url: '' }))
    load()
    window.addEventListener('branding-changed', load)
    return () => window.removeEventListener('branding-changed', load)
  }, [])

  // keep the favicon in sync with a custom logo
  useEffect(() => {
    let link = document.querySelector('link[rel="icon"]#branding-icon')
    if (branding?.custom && branding?.url) {
      if (!link) {
        link = document.createElement('link')
        link.rel = 'icon'
        link.id = 'branding-icon'
        document.head.appendChild(link)
      }
      link.href = branding.url
      link.type = branding.type === 'svg' ? 'image/svg+xml' : `image/${branding.type}`
    } else if (link) {
      link.remove()
    }
  }, [branding])

  if (route.page === 'partDetail') {
    return (
      <div className="layout">
        <Nav route={route} onNavigate={onNavigate} branding={branding} />
        <main className="content"><PartDetail itemId={route.param} onNavigate={onNavigate} /></main>
      </div>
    )
  }

  const active = PAGES.find((p) => p.id === route.page) ?? PAGES[0]
  const Active = active.component

  return (
    <div className="layout">
      <Nav route={route} onNavigate={onNavigate} branding={branding} />
      <main className="content">
        <Active onNavigate={onNavigate} param={route.param} />
      </main>
    </div>
  )
}

function Nav({ route, onNavigate, branding }) {
  return (
    <aside className="sidebar">
      {branding?.custom && branding?.url ? (
        <div className="brand brand-custom" title="Custom logo (Settings → Branding)">
          <img className="brand-logo" src={branding.url} alt="Company logo" />
        </div>
      ) : (
        <div className="brand">OpenInventory<small>open-source stock control</small></div>
      )}
      <nav className="nav">
        {PAGES.map((p) => (
          <button key={p.id} className={p.id === route.page ? 'active' : ''} onClick={() => onNavigate(p.id)}>
            {p.label}
          </button>
        ))}
      </nav>
      <footer>OpenInventory v0.4.0 · MIT License</footer>
    </aside>
  )
}
