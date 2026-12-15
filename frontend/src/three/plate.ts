// Where everything goes on a folder's city plate (no three.js, so it is testable): a square board with the entry file in
// the middle, the other files on lots along the streets around it, and a park straight behind the entry. Seen from the
// front corner (+x, +z). Positions are deterministic, relative to the plate's centre.

export type PlateFile = { id: string; path: string; r: number; h: number }  // r: its footprint with a margin; h: its height
export type Lot = { id: string; x: number; z: number }
export type Rect = { x: number; z: number; w: number; d: number }
export type Plan = {
  half: number  // half the board's side, in whole units: one TILE is two of them
  entry: string | null
  lots: Lot[]
  streets: Rect[]
  park: { x: number; z: number; w: number }
  lamps: [number, number][]; trees: [number, number][]; beds: [number, number][]
}

export const TILE = 2, STREET = 1.3
const MIN_LOT = 5, MARGIN = 2  // around the outer lots: room for the gates

// The eight lots around the entry, best places for tall buildings first: the side corners, then the back edges, the
// front edges, and the front corner last. The back corner is the park.
const AROUND: [number, number][] = [[1, -1], [-1, 1], [0, -1], [-1, 0], [1, 0], [0, 1], [1, 1]]

const tallFirst = (a: PlateFile, b: PlateFile) => b.h - a.h || a.path.localeCompare(b.path)

// A k x k block of cells around a middle, tall places first: the sides, then the back, then the front.
export function cells(k: number, pitch: number): [number, number][] {
  const at = Array.from({ length: k * k }, (_, i): [number, number] => [(i % k) - (k - 1) / 2, Math.floor(i / k) - (k - 1) / 2])
  return at.sort(([a, b], [c, d]) => Math.abs(c - d) - Math.abs(a - b) || a + b - c - d || a - c).map(([x, z]) => [x * pitch, z * pitch])
}

// How many of `n` things go in each of `slots`, as evenly as can be, the first ones getting the odd ones out.
const share = (n: number, slots: number) => Array.from({ length: slots }, (_, i) => Math.floor(n / slots) + (i < n % slots ? 1 : 0))

export function plan(files: PlateFile[], entry: string | null): Plan {
  const middle = files.find((f) => f.id === entry) ?? [...files].sort(tallFirst)[0]
  const others = files.filter((f) => f !== middle).sort(tallFirst)
  const pitch = Math.max(4, ...others.map((f) => f.r * 2)), k = Math.max(1, Math.ceil(Math.sqrt(others.length / AROUND.length)))
  const lot = Math.max(MIN_LOT, k * pitch, (middle?.r ?? 0) * 2), step = lot + STREET + 0.4
  const half = Math.ceil(step + lot / 2 + MARGIN)
  const lots: Lot[] = middle ? [{ id: middle.id, x: 0, z: 0 }] : []
  const free: [number, number][] = []  // lots with nothing on them
  const counts = share(others.length, AROUND.length)
  let next = 0
  AROUND.forEach(([x, z], i) => {
    const spots = counts[i] === 1 ? [[0, 0]] : cells(k, pitch)
    if (!counts[i]) free.push([x * step, z * step])
    for (const [dx, dz] of spots.slice(0, counts[i])) lots.push({ id: others[next++].id, x: x * step + dx, z: z * step + dz })
  })
  const crossings = [-step / 2, step / 2], road = half * 2 - 0.4
  // A tree or a flower bed only where no building stands.
  const radius = new Map(files.map((f) => [f.id, f.r])), clear = ([x, z]: [number, number], r: number) => lots.every((l) => Math.hypot(l.x - x, l.z - z) >= radius.get(l.id)! + r)
  const corner = lot / 2 - 0.5
  const corners = AROUND.flatMap(([x, z]) => [[-1, 1], [1, -1]].map(([dx, dz]): [number, number] => [x * step + dx * corner, z * step + dz * corner]))
  return {
    half, entry: middle?.id ?? null, lots,
    streets: crossings.flatMap((c) => [{ x: 0, z: c, w: road, d: STREET }, { x: c, z: 0, w: STREET, d: road }]),
    park: { x: -step, z: -step, w: lot - 0.6 },
    lamps: crossings.flatMap((x) => crossings.map((z): [number, number] => [x + 0.9, z + 0.9])),
    trees: [...corners, ...free.map(([x, z]): [number, number] => [x - 1, z - 1])].filter((p) => clear(p, 0.1)),
    beds: [...free.map(([x, z]): [number, number] => [x + 0.8, z + 0.8]), [corner, -corner] as [number, number], [-corner, corner] as [number, number]].filter((p) => clear(p, 0.3)),
  }
}

// A spot on the plate's edge, looking out, at an angle from its middle (0 faces +z): where a gate stands.
export function edgeAt(angle: number, half: number) {
  const s = Math.sin(angle), c = Math.cos(angle), k = half / Math.max(Math.abs(s), Math.abs(c))
  return { x: s * k, z: c * k, turn: Math.abs(s) > Math.abs(c) ? (Math.sign(s) * Math.PI) / 2 : c < 0 ? Math.PI : 0 }
}
