const BASE = '/api'

async function request(path, { method = 'GET', body } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  if (!res.ok) {
    let detail = res.statusText
    try {
      const data = await res.json()
      detail = data.detail ?? JSON.stringify(data)
    } catch { /* non-JSON error */ }
    throw new Error(typeof detail === 'string' ? detail : JSON.stringify(detail))
  }
  if (res.status === 204) return null
  return res.json()
}

export const api = {
  dashboard: () => request('/dashboard'),
  valuation: () => request('/dashboard/reports/valuation'),

  listItems: (search = '', includeInactive = false) =>
    request(`/items?search=${encodeURIComponent(search)}&include_inactive=${includeInactive}`),
  getItem: (id) => request(`/items/${id}`),
  itemDetail: (id) => request(`/items/${id}/detail`),
  suggestSku: (params) => {
    const qs = new URLSearchParams()
    for (const [k, v] of Object.entries(params)) if (v) qs.set(k, v)
    return request(`/items/suggest-sku?${qs.toString()}`)
  },
  suggestBarcode: () => request('/items/suggest-barcode'),
  listCategories: () => request('/items/categories'),
  createItem: (item) => request('/items', { method: 'POST', body: item }),
  updateItem: (id, item) => request(`/items/${id}`, { method: 'PUT', body: item }),
  patchItem: (id, body) => request(`/items/${id}`, { method: 'PATCH', body }),
  uploadPhoto: (id, file) => {
    const fd = new FormData()
    fd.append('file', file)
    return fetch(`${BASE}/items/${id}/photo`, { method: 'POST', body: fd }).then(async (res) => {
      if (!res.ok) {
        let detail = res.statusText
        try { detail = (await res.json()).detail ?? detail } catch { /* non-JSON */ }
        throw new Error(typeof detail === 'string' ? detail : JSON.stringify(detail))
      }
      return res.json()
    })
  },
  photoFromUrl: (id, url) => request(`/items/${id}/photo-from-url`, { method: 'POST', body: { url } }),
  deletePhoto: (id) => request(`/items/${id}/photo`, { method: 'DELETE' }),
  deleteItem: (id) => request(`/items/${id}`, { method: 'DELETE' }),

  listWarehouses: () => request('/warehouses'),
  createWarehouse: (wh) => request('/warehouses', { method: 'POST', body: wh }),

  balances: (warehouseId, lowOnly = false) =>
    request(`/stock/balances${warehouseId ? `?warehouse_id=${warehouseId}` : ''}${lowOnly ? (warehouseId ? '&' : '?') + 'low_stock_only=true' : ''}`),
  adjustStock: (payload) => request('/stock/adjust', { method: 'POST', body: payload }),
  bulkAdjust: (payload) => request('/stock/bulk-adjust', { method: 'POST', body: payload }),
  bulkCurrent: () => request('/stock/bulk-template'),
  writeoffs: (params = {}) => {
    const qs = new URLSearchParams()
    for (const [k, v] of Object.entries(params)) if (v) qs.set(k, v)
    const s = qs.toString()
    return request(`/dashboard/reports/writeoffs${s ? `?${s}` : ''}`)
  },
  transferStock: (payload) => request('/stock/transfer', { method: 'POST', body: payload }),
  transactions: (params = {}) => {
    const qs = new URLSearchParams()
    for (const [k, v] of Object.entries(params)) if (v) qs.set(k, v)
    const s = qs.toString()
    return request(`/stock/transactions${s ? `?${s}` : ''}`)
  },

  listVendors: () => request('/vendors'),
  listVendorParts: (vendorId) => request(`/vendors/${vendorId}/parts`),
  addVendorPart: (vendorId, body) => request(`/vendors/${vendorId}/parts`, { method: 'POST', body }),
  updateVendorPart: (vendorId, partId, body) => request(`/vendors/${vendorId}/parts/${partId}`, { method: 'PUT', body }),
  deleteVendorPart: (vendorId, partId) => request(`/vendors/${vendorId}/parts/${partId}`, { method: 'DELETE' }),
  createVendor: (v) => request('/vendors', { method: 'POST', body: v }),
  updateVendor: (id, v) => request(`/vendors/${id}`, { method: 'PUT', body: v }),
  importVendorContact: (website) => request('/vendors/import-contact', { method: 'POST', body: { website } }),
  fetchVendorContact: (id) => request(`/vendors/${id}/import-contact`, { method: 'POST', body: {} }),
  listCustomers: () => request('/customers'),
  createCustomer: (c) => request('/customers', { method: 'POST', body: c }),

  listPOs: () => request('/purchase-orders'),
  listSuggestions: () => request('/purchase-suggestions'),
  mrpRequirements: () => request('/mrp/requirements'),
  reportSales: (params = {}) => {
    const qs = new URLSearchParams()
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') qs.set(k, v)
    const s = qs.toString()
    return request(`/reports/sales${s ? `?${s}` : ''}`)
  },
  reportPurchasing: (params = {}) => {
    const qs = new URLSearchParams()
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') qs.set(k, v)
    const s = qs.toString()
    return request(`/reports/purchasing${s ? `?${s}` : ''}`)
  },
  reportPartActivity: (params = {}) => {
    const qs = new URLSearchParams()
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') qs.set(k, v)
    const s = qs.toString()
    return request(`/reports/part-activity${s ? `?${s}` : ''}`)
  },
  reportProductionCost: () => request('/reports/production-cost'),
  reportStockAging: () => request('/reports/stock-aging'),
  reportScorecard: () => request('/reports/scorecard'),
  uploadLogo: (file) => {
    const fd = new FormData()
    fd.append('file', file)
    return fetch(`${BASE}/settings/branding/logo`, { method: 'POST', body: fd }).then(async (res) => {
      if (!res.ok) { let detail = res.statusText; try { detail = (await res.json()).detail ?? detail } catch { } throw new Error(typeof detail === 'string' ? detail : JSON.stringify(detail)) }
      return res.json()
    })
  },
  logoFromUrl: (url) => request('/settings/branding/logo-from-url', { method: 'POST', body: { url } }),
  getBranding: () => request('/settings/branding'),
  deleteLogo: () => request('/settings/branding/logo', { method: 'DELETE' }),

  getBackups: () => request('/settings/backups'),
  runBackup: () => request('/settings/backup/run', { method: 'POST' }),
  restoreBackup: (name) => request('/settings/backup/restore', { method: 'POST', body: { name } }),
  deleteBackup: (name) => request(`/settings/backups/${encodeURIComponent(name)}`, { method: 'DELETE' }),
  uploadRestore: (file) => {
    const fd = new FormData()
    fd.append('file', file)
    return fetch('/api/settings/backup/restore-upload', { method: 'POST', body: fd }).then(async (res) => {
      if (!res.ok) {
        let detail = res.statusText
        try {
          const data = await res.json()
          detail = data.detail ?? data.message ?? JSON.stringify(data)
        } catch { /* non-JSON */ }
        throw new Error(typeof detail === 'string' ? detail : JSON.stringify(detail))
      }
      return res.json()
    })
  },
  getSettings: () => request('/settings'),
  updateSettings: (values) => request('/settings', { method: 'PUT', body: { values } }),
  testSmtp: () => request('/settings/test-smtp', { method: 'POST' }),
  testShopify: () => request('/settings/test-shopify', { method: 'POST' }),
  shopifyStatus: () => request('/shopify/status'),
  shopifyLocations: () => request('/shopify/locations'),
  shopifyMapLocation: (shopify_location_id, warehouse_id) => request('/shopify/locations/map', { method: 'POST', body: { shopify_location_id, warehouse_id } }),
  shopifyImport: (dry_run = false) => request(`/shopify/import${dry_run ? '?dry_run=true' : ''}`, { method: 'POST' }),
  shopifyImports: (params = {}) => {
    const qs = new URLSearchParams()
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') qs.set(k, v)
    const s = qs.toString()
    return request(`/shopify/imports${s ? `?${s}` : ''}`)
  },
  shopifyImportVendors: () => request('/shopify/import-vendors'),
  qbItemsUrl: () => `${BASE}/quickbooks/items.csv`,
  qbVendorsUrl: () => `${BASE}/quickbooks/vendors.csv`,
  qbCustomersUrl: () => `${BASE}/quickbooks/customers.csv`,
  qbOpenPOsUrl: () => `${BASE}/quickbooks/open-purchase-orders.csv`,
  qbOpenSOsUrl: () => `${BASE}/quickbooks/open-sales-orders.csv`,
  getPO: (id) => request(`/purchase-orders/${id}`),
  updatePO: (id, body) => request(`/purchase-orders/${id}`, { method: 'PUT', body }),
  emailPO: (id) => request(`/purchase-orders/${id}/email`, { method: 'POST' }),
  createPO: (po) => request('/purchase-orders', { method: 'POST', body: po }),
  listPOChangeOrders: (id) => request(`/purchase-orders/${id}/change-orders`),
  createPOChangeOrder: (id, body) => request(`/purchase-orders/${id}/change-orders`, { method: 'POST', body }),
  approvePOChangeOrder: (id, coId) => request(`/purchase-orders/${id}/change-orders/${coId}/approve`, { method: 'POST' }),
  rejectPOChangeOrder: (id, coId) => request(`/purchase-orders/${id}/change-orders/${coId}/reject`, { method: 'POST' }),
  deletePOChangeOrder: (id, coId) => request(`/purchase-orders/${id}/change-orders/${coId}`, { method: 'DELETE' }),
  listRFQs: (status = '') => request(`/quote-requests${status ? `?status=${encodeURIComponent(status)}` : ''}`),
  getRFQ: (id) => request(`/quote-requests/${id}`),
  createRFQ: (rfq) => request('/quote-requests', { method: 'POST', body: rfq }),
  updateRFQ: (id, body) => request(`/quote-requests/${id}`, { method: 'PUT', body }),
  sendRFQ: (id) => request(`/quote-requests/${id}/send`, { method: 'POST' }),
  closeRFQ: (id) => request(`/quote-requests/${id}/close`, { method: 'POST' }),
  convertRFQ: (id) => request(`/quote-requests/${id}/convert-to-po`, { method: 'POST' }),
  receivePO: (id, warehouseId, receipts) =>
    request(`/purchase-orders/${id}/receive`, { method: 'POST', body: receipts ? { warehouse_id: warehouseId, receipts } : { warehouse_id: warehouseId } }),
  cancelPO: (id) => request(`/purchase-orders/${id}/cancel`, { method: 'POST' }),

  listSOs: () => request('/sales-orders'),
  getSO: (id) => request(`/sales-orders/${id}`),
  updateSO: (id, body) => request(`/sales-orders/${id}`, { method: 'PUT', body }),
  createSO: (so) => request('/sales-orders', { method: 'POST', body: so }),
  shipSO: (id, warehouseId) => request(`/sales-orders/${id}/ship`, { method: 'POST', body: { warehouse_id: warehouseId } }),
  cancelSO: (id) => request(`/sales-orders/${id}/cancel`, { method: 'POST' }),

  listBOMs: () => request('/bom'),
  getBOM: (assemblyId) => request(`/bom/${assemblyId}`),
  setBOM: (assemblyId, lines) => request(`/bom/${assemblyId}`, { method: 'PUT', body: { lines } }),

  listProds: () => request('/production-orders'),
  createProd: (p) => request('/production-orders', { method: 'POST', body: p }),
  completeProd: (id, serials) => request(`/production-orders/${id}/complete`, { method: 'POST', body: serials ? { serials } : {} }),
  allocateProd: (id) => request(`/production-orders/${id}/allocate`, { method: 'POST' }),
  deallocateProd: (id) => request(`/production-orders/${id}/deallocate`, { method: 'POST' }),
  cancelProd: (id) => request(`/production-orders/${id}/cancel`, { method: 'POST' }),
}
