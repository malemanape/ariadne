// The 26-colour palette (Sweetie 16 plus warm ramps, docs/design/spec.md). The pixel pass snaps every pixel to it.
export const C = {
  bg: '#1a1c2c', plum: '#5d275d', wine: '#b13e53', thread: '#ef7d57', impact: '#ffcd75', lime: '#a7f070',
  green: '#38b764', teal: '#257179', navy: '#29366f', blue: '#3b5dc9', sky: '#41a6f6', glow: '#73eff7',
  ink: '#f4f4f4', light: '#94b0c2', stone: '#566c86', slate: '#333c57', skin: '#e8b796', cream: '#fff1c1',
  sand: '#d9a066', terra: '#a8604a', brown: '#7a3f3a', dusk: '#8a4f6b', sunset: '#f2a65a', mid: '#7590ab',
  deep: '#3e2b3f',
} as const

// A web route's gate and label, by HTTP method (spec: blue for GET, green for POST).
export const methodColor = (route: string) =>
  ({ GET: C.blue, POST: C.green, PUT: C.terra, PATCH: C.terra, DELETE: C.wine })[route.split(' ')[0] as 'GET'] ?? C.plum

export const PALETTE: readonly string[] = Object.values(C)
