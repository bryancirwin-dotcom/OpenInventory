import { useState } from 'react'
import Dashboard from './pages/Dashboard.jsx'
import Items from './pages/Items.jsx'
import Stock from './pages/Stock.jsx'
import Transactions from './pages/Transactions.jsx'
import Purchasing from './pages/Purchasing.jsx'
import Sales from './pages/Sales.jsx'
import Manufacturing from './pages/Manufacturing.jsx'
import Reports from './pages/Reports.jsx'

const PAGES = [
  { id: 'dashboard', label: 'Dashboard', component: Dashboard },
  { id: 'items', label: 'Items', component: Items },
  { id: 'stock', label: 'Stock & Warehouses', component: Stock },
  { id: 'transactions', label: 'Transactions', component: Transactions },
  { id: 'purchasing', label: 'Purchasing', component: Purchasing },
  { id: 'sales', label: 'Sales', component: Sales },
  { id: 'manufacturing', label: 'Manufacturing', component: Manufacturing },
  { id: 'reports', label: 'Reports', component: Reports },
]

export default function App() {
  const [page, setPage] = useState('dashboard')
  const active = PAGES.find((p) => p.id === page) ?? PAGES[0]
  const Active = active.component

  return (
    <div className="layout">
      <aside className="sidebar">
        <div className="brand">OpenInventory<small>open-source stock control</small></div>
        <nav className="nav">
          {PAGES.map((p) => (
            <button key={p.id} className={p.id === page ? 'active' : ''} onClick={() => setPage(p.id)}>
              {p.label}
            </button>
          ))}
        </nav>
        <footer>OpenInventory v0.1.0 · MIT License</footer>
      </aside>
      <main className="content">
        <Active onNavigate={setPage} />
      </main>
    </div>
  )
}
