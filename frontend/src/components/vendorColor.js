// Color-coded vendor palette for Shopify imports.
// Explicit mapping for known vendors; hash-based fallback for the rest.

const PALETTE = {
  blue:   { accent: '#0B5ED7', dot: '#0B5ED7', bg: '#E6F0FF', fg: '#0846B0' },
  orange: { accent: '#C1520F', dot: '#C1520F', bg: '#FDEBE2', fg: '#9A3B0A' },
  green:  { accent: '#18794E', dot: '#18794E', bg: '#E7F6EE', fg: '#0F5433' },
  purple: { accent: '#7C3AED', dot: '#7C3AED', bg: '#F4E9FF', fg: '#5B21B6' },
  gold:   { accent: '#B08800', dot: '#B08800', bg: '#FFF6DB', fg: '#734D00' },
  teal:   { accent: '#0E7490', dot: '#0E7490', bg: '#E0F7FA', fg: '#0B556B' },
  rose:   { accent: '#BE185D', dot: '#BE185D', bg: '#FDE7EF', fg: '#831541' },
  amber:  { accent: '#A16207', dot: '#A16207', bg: '#FEF3C7', fg: '#713F12' },
  slate:  { accent: '#475569', dot: '#475569', bg: '#EEF1F5', fg: '#334155' },
}

const EXPLICIT = {
  'pahaque wilderness': PALETTE.blue,
  'tembo wholesale': PALETTE.orange,
  'vargo': PALETTE.green,
  'muddy river outdoors': PALETTE.rose,
  'muddy river': PALETTE.rose,
  'overland expedition outfitters': PALETTE.purple,
  'kakadu': PALETTE.gold,
}

const FALLBACK_ORDER = [PALETTE.blue, PALETTE.green, PALETTE.orange, PALETTE.purple,
                        PALETTE.gold, PALETTE.teal, PALETTE.rose, PALETTE.amber,
                        PALETTE.slate]

export function vendorColor(name) {
  const key = String(name || '').trim().toLowerCase()
  if (EXPLICIT[key]) return EXPLICIT[key]
  let h = 0
  for (let i = 0; i < key.length; i++) h = ((h * 31) + key.charCodeAt(i)) | 0
  return FALLBACK_ORDER[Math.abs(h) % FALLBACK_ORDER.length]
}

export default vendorColor
