// Where everything goes on a folder's city plate (no three.js, so it is testable): a square board with the entry file in
// the middle, the other files on lots along the streets around it, and a park straight behind the entry. Seen from the
// front corner (+x, +z). Positions are deterministic, relative to the plate's centre.

export type PlateFile = { id: string; path: string; r: number; h: number; job?: string }  // r: its footprint with a margin; h: its height; job: what its building is for ("classes")
export type Lot = { id: string; x: number; z: number; y?: number }
export type Rect = { x: number; z: number; w: number; d: number }
export type District = { name: string; x: number; z: number; w: number; files: number }
export type Block = District & { ids: string[]; base: string }  // a district too big to show: it opens as a plate of its own. base: the folder its files are in
export type Plan = {
  half: number  // half the board's side, in whole units: one TILE is two of them
  entry: string | null
  lots: Lot[]
  districts: District[]
  blocks: Block[]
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

// Up to PLAIN files stand on one plain plate; up to FULL in districts; over that, each district is a walled block.
export const PLAIN = 25, FULL = 120
const FEW = 3, CHUNK = 100  // smallest district of one job; most files in an alphabetical part of a folder

type Group = { name: string; base: string; files: PlateFile[] }
// The parts of a big folder: its subfolders; or, if it's flat, what its files are for; or, if they're all alike, the
// alphabet. Always two or more, so a block is smaller than the folder it's in.
export function groupsOf(files: PlateFile[], base: string): Group[] {
  const by = (key: (f: PlateFile) => string) => {
    const m = new Map<string, PlateFile[]>()
    for (const f of files) m.set(key(f), [...(m.get(key(f)) ?? []), f])
    return [...m].sort(([a], [b]) => a.localeCompare(b))
  }
  const rest = (f: PlateFile) => f.path.slice(base ? base.length + 1 : 0), here = 'this folder'
  const folders = by((f) => (rest(f).includes('/') ? rest(f).split('/')[0] : here))
  const inside = (name: string) => (base ? `${base}/${name}` : name)
  if (folders.length === 1 && folders[0][0] !== here) return groupsOf(files, inside(folders[0][0]))
  if (folders.length > 1) return folders.map(([name, fs]) => (name === here ? { name, base, files: fs } : { name: `${name}/`, base: inside(name), files: fs }))
  const jobs = by((f) => f.job ?? 'files'), big = jobs.filter(([, fs]) => fs.length >= FEW), small = jobs.filter(([, fs]) => fs.length < FEW).flatMap(([, fs]) => fs)
  if (big.length + (small.length ? 1 : 0) > 1) return [...big.map(([name, fs]) => ({ name, base, files: fs })), ...(small.length ? [{ name: 'the rest', base, files: small }] : [])]
  const sorted = [...files].sort((a, b) => a.path.localeCompare(b.path)), parts = Math.max(2, Math.ceil(files.length / (files.length > FULL ? CHUNK : PLAIN)))
  return Array.from({ length: parts }, (_, i) => sorted.slice(Math.round((i * sorted.length) / parts), Math.round(((i + 1) * sorted.length) / parts)))
    .map((fs) => ({ name: `${rest(fs[0])} – ${rest(fs[fs.length - 1])}`, base, files: fs }))
}

type Square = { x: number; z: number; w: number }
// The lowest and highest edge of some squares along x and z.
const bounds = (all: Square[]) => [(s: Square) => s.x, (s: Square) => s.z].map((at) => [Math.min(...all.map((s) => at(s) - s.w / 2)), Math.max(...all.map((s) => at(s) + s.w / 2))])
// Squares round the entry's, big ones first, each where it keeps the board smallest, a street apart.
function pack(taken: Square[], sides: number[]) {
  const all = [...taken], gap = STREET + 0.4
  return sides.map((w) => {
    let best = { x: 0, z: 0, w }, cost = Infinity
    const [[x0, x1], [z0, z1]] = bounds(all), room = Math.ceil(w / 2 + gap)
    for (let x = Math.floor(x0) - room; x <= x1 + room; x++) for (let z = Math.floor(z0) - room; z <= z1 + room; z++) {
      const side = Math.max(Math.max(x1, x + w / 2) - Math.min(x0, x - w / 2), Math.max(z1, z + w / 2) - Math.min(z0, z - w / 2))
      const c = side * 1000 + Math.hypot(x, z) + (x + z) / 1000  // a small board first, then near the entry, then the back
      if (c < cost && all.every((t) => Math.max(Math.abs(t.x - x), Math.abs(t.z - z)) >= (t.w + w) / 2 + gap)) [best, cost] = [{ x, z, w }, c]
    }
    all.push(best)
    return best
  })
}

function bigPlan(middle: PlateFile, others: PlateFile[], base: string): Plan {
  const walled = others.length + 1 > FULL, w0 = Math.max(MIN_LOT, middle.r * 2), gap = STREET + 0.4
  const behind = -(w0 / 2 + gap + MIN_LOT / 2)
  const groups = groupsOf(others, base).map((g) => {
    const k = Math.ceil(Math.sqrt(g.files.length)), pitch = Math.max(4, ...g.files.map((f) => f.r * 2))
    return { ...g, k, pitch, w: walled ? Math.min(12, 5 + Math.sqrt(g.files.length) * 0.5) : k * pitch + 1 }
  }).sort((a, b) => b.w - a.w || a.name.localeCompare(b.name))
  const first = [{ x: 0, z: 0, w: w0 }, { x: behind, z: behind, w: MIN_LOT }], packed = [...first, ...pack(first, groups.map((g) => g.w))]
  const [[x0, x1], [z0, z1]] = bounds(packed), half = Math.ceil(Math.max(x1 - x0, z1 - z0) / 2 + MARGIN)
  const squares = packed.map((s) => ({ ...s, x: s.x - (x0 + x1) / 2, z: s.z - (z0 + z1) / 2 })), [mid, park, ...spots] = squares  // centred on the board
  const open = ([x, z]: [number, number]) => squares.every((s) => Math.max(Math.abs(s.x - x), Math.abs(s.z - z)) > s.w / 2 + 1.6)
  const tiles = Array.from({ length: half * half }, (_, i): [number, number] => [(i % half) * 2 - half + 1, Math.floor(i / half) * 2 - half + 1])
  const named = groups.map((g, i) => ({ name: g.name, files: g.files.length, ...spots[i] }))
  return {
    half, entry: middle.id, park, beds: [],
    lots: [{ id: middle.id, x: mid.x, z: mid.z }, ...(walled ? [] : groups.flatMap((g, i) => {
      const back = cells(g.k, g.pitch).sort(([a, b], [c, d]) => a + b - c - d)  // tall ones at the back, so none is hidden
      return [...g.files].sort(tallFirst).map((f, n) => ({ id: f.id, x: spots[i].x + back[n][0], z: spots[i].z + back[n][1], y: GROUND }))
    }))],
    districts: walled ? [] : named,
    blocks: walled ? named.map((n, i) => ({ ...n, ids: groups[i].files.map((f) => f.id), base: groups[i].base })) : [],
    streets: squares.map((s) => ({ x: s.x, z: s.z, w: s.w + STREET * 2, d: s.w + STREET * 2 })),
    lamps: [1, -1].map((s): [number, number] => [mid.x + s * (w0 / 2 + 0.6), mid.z - s * (w0 / 2 + 0.6)]),
    trees: tiles.filter((t) => Math.max(Math.abs(t[0]), Math.abs(t[1])) < half - 2 && open(t)).filter((_, i) => i % 3 === 0),
  }
}
export const GROUND = 0.09  // a district's ground above the streets: its buildings stand on it

// base: the folder the files are in, which names the parts of a big one.
export function plan(files: PlateFile[], entry: string | null, base = ''): Plan {
  const middle = files.find((f) => f.id === entry) ?? [...files].sort(tallFirst)[0]
  const others = files.filter((f) => f !== middle).sort(tallFirst)
  if (middle && files.length > PLAIN) return bigPlan(middle, others, base)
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
    half, entry: middle?.id ?? null, lots, districts: [], blocks: [],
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
