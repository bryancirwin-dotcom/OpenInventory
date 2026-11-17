import { useState } from 'react'

const cmp = (a, b) => {
  if (a == null && b == null) return 0
  if (a == null) return 1
  if (b == null) return -1
  if (typeof a === 'number' && typeof b === 'number') return a - b
  if (typeof a === 'boolean' || typeof b === 'boolean') return Number(a) - Number(b)
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' })
}

export function sortRows(rows, key, dir) {
  if (!key) return rows
  const mul = dir === 'desc' ? -1 : 1
  return [...rows].sort((r1, r2) => mul * cmp(r1?.[key], r2?.[key]))
}

export function useSortable(defaultKey, defaultDir = 'asc') {
  const [key, setKey] = useState(defaultKey)
  const [dir, setDir] = useState(defaultDir)
  const toggle = (k) => {
    if (k === key) {
      setDir((d) => (d === 'asc' ? 'desc' : 'asc'))
    } else {
      setKey(k)
      setDir('asc')
    }
  }
  const sort = (rows) => sortRows(rows, key, dir)
  return { key, dir, toggle, sort }
}

export function SortTh({ label, col, sort, align = 'left', className = '' }) {
  const active = sort.key === col
  return (
    <th className={`${className} sortable-th`} style={{ textAlign: align }}>
      <button type="button" className="sort-btn" onClick={() => sort.toggle(col)}
              title={`Sort by ${label}`}>
        {label}
        <span className={`sort-arrow ${active ? 'active' : ''}`}>{active ? (sort.dir === 'asc' ? '▲' : '▼') : '↕'}</span>
      </button>
    </th>
  )
}
