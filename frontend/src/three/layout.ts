// Where everything goes in the archipelago, from file paths alone (no three.js, so it is testable).
// Folders are islands; subfolders are islands up to 2 levels deep, deeper ones districts on their island (a big flat
// folder splits into districts by category instead);
// single-child folder chains collapse into one island; each island's front-door file stands at its centre.
// Positions are deterministic, so a repo always looks the same.
import { C } from './palette'

// r: its building's footprint, where it needs more than a SLOT; category: from /map, for districts in a big flat folder
type FileRef = { id: string; path: string; r?: number; category?: string }
export type Spot = { id: string; path: string; x: number; z: number }  // x, z relative to the island centre
// A part of a big island: a deeper subfolder (folder: true, name "v1"), or one kind of file in a flat folder ("tests").
// corner: a small folder that stands here instead of on an island of its own.
export type District = { name: string; folder: boolean; corner?: boolean; x: number; z: number; r: number; files: Spot[] }
export type Island = {
  path: string  // folder ('' for the repo root)
  name: string  // label: the folder path, or the repo root's "/"
  parent: string | null  // the island this one hangs off (its folder's parent island)
  x: number; z: number; r: number
  frontDoor: string | null  // file id at the centre
  files: Spot[]
  districts: District[]
}

export const SLOT = 2  // a building's footprint radius
const GAP = 0.5  // between buildings
const SEA = 5  // between islands: room for a bridge
const RIM = 1  // plaza edge to the island's rim
const MAX_DEPTH = 2  // deeper folders become districts

// Front doors, best first: the file a folder is entered through.
const DOORS = ['skill.md', '__init__.py', 'index.ts', 'index.tsx', 'index.js', 'index.jsx', 'index.mjs', 'mod.rs', 'lib.rs', 'main.rs', 'main.go', 'main.py', 'readme.md', 'readme', 'index.md']
export const doorRank = (path: string) => {
  const i = DOORS.indexOf(path.slice(path.lastIndexOf('/') + 1).toLowerCase())
  return i < 0 ? DOORS.length : i
}

type Folder = { path: string; files: FileRef[]; kids: Map<string, Folder> }

function tree(files: FileRef[]) {
  const root: Folder = { path: '', files: [], kids: new Map() }
  for (const f of files) {
    const parts = f.path.split('/')
    let node = root
    for (const part of parts.slice(0, -1)) {
      if (!node.kids.has(part)) node.kids.set(part, { path: node.path ? `${node.path}/${part}` : part, files: [], kids: new Map() })
      node = node.kids.get(part)!
    }
    node.files.push(f)
  }
  return root
}

// A folder with no files of its own and one subfolder is the same place as that subfolder.
function collapse(f: Folder): Folder {
  while (!f.files.length && f.kids.size === 1) f = [...f.kids.values()][0]
  return f
}
const kids = (f: Folder) => [...f.kids.values()].map(collapse).sort((a, b) => a.path.localeCompare(b.path))
const everyFile = (f: Folder): FileRef[] => [...f.files, ...kids(f).flatMap(everyFile)]

// Golden-angle spiral packing: each circle takes the first spot, spiralling out from `from`, that clears the others.
// tried: for circles packed around one point, how far along the spiral each size got: no spot before that is free for
// anything as big, so the search goes on from there.
function place(r: number, taken: { x: number; z: number; r: number }[], gap: number, step: number, from = { x: 0, z: 0 }, tried = new Map<number, number>()) {
  for (let i = Math.max(0, ...[...tried].map(([size, at]) => (size <= r ? at : 0))); i < 20000; i++) {
    const a = i * 2.399963, d = step * Math.sqrt(i)
    const x = from.x + Math.sin(a) * d, z = from.z + Math.cos(a) * d
    if (taken.every((t) => Math.hypot(t.x - x, t.z - z) >= t.r + r + gap)) {
      tried.set(r, i)
      return { x, z }
    }
  }
  throw new Error('layout: no room')  // unreachable: the spiral always finds open space
}

// Pack circles around a centre, then move that centre to the middle of what was placed, so the radius returned hugs
// them: one big circle beside small ones would otherwise leave an empty field on the other side.
function pack<T extends { r: number }>(items: T[]) {
  const taken: (T & { x: number; z: number })[] = [], tried = new Map<number, number>()
  for (const it of items) taken.push({ ...it, ...place(it.r, taken, GAP, 0.6, undefined, tried) })
  const reach = (x: number, z: number) => Math.max(0, ...taken.map((t) => Math.hypot(t.x - x, t.z - z) + t.r))
  let cx = 0, cz = 0
  for (let i = 1; i <= 400 && taken.length > 1; i++) {  // step towards the farthest rim, less each time: the smallest circle around them all
    const far = taken.reduce((a, b) => (Math.hypot(b.x - cx, b.z - cz) + b.r > Math.hypot(a.x - cx, a.z - cz) + a.r ? b : a))
    const dx = far.x - cx, dz = far.z - cz, d = Math.hypot(dx, dz) || 1
    cx += (dx + (dx / d) * far.r) / (i + 1)
    cz += (dz + (dz / d) * far.r) / (i + 1)
  }
  if (reach(cx, cz) >= reach(0, 0)) cx = cz = 0
  return { placed: taken.map((t) => ({ ...t, x: t.x - cx, z: t.z - cz })), r: reach(cx, cz) }
}

const byDoorThenPath = (a: FileRef, b: FileRef) => doorRank(a.path) - doorRank(b.path) || a.path.localeCompare(b.path)

// Which files go in which district: deeper subfolders (below MAX_DEPTH) always; a big flat folder (over BIG files)
// by category, for each category with at least FEW files, when that makes two districts or more.
const BIG = 15, FEW = 3
const under = (folder: Folder, f: Folder) => (folder.path ? f.path.slice(folder.path.length + 1) : f.path)
function districtsOf(folder: Folder, depth: number, loose: FileRef[]) {
  const deep = depth >= MAX_DEPTH ? kids(folder) : []
  if (deep.length) return { groups: deep.map((d) => ({ name: under(folder, d), folder: true, files: everyFile(d) })), loose }
  const by = new Map<string, FileRef[]>()
  for (const f of loose) if (f.category) by.set(f.category, [...(by.get(f.category) ?? []), f])
  const big = [...by].filter(([, fs]) => fs.length >= FEW).sort(([a], [b]) => a.localeCompare(b))
  if (folder.files.length <= BIG || big.length < 2) return { groups: [], loose }
  const grouped = new Set(big.flatMap(([, fs]) => fs))
  return { groups: big.map(([name, files]) => ({ name, folder: false, files })), loose: loose.filter((f) => !grouped.has(f)) }
}

// corners: small subfolders that stand on this island instead of their own.
function buildIsland(folder: Folder, depth: number, parent: string | null, corners: Folder[]): Island {
  const own = [...folder.files].sort(byDoorThenPath)
  const door = own.length && doorRank(own[0].path) < DOORS.length ? own[0] : null
  const { groups, loose } = districtsOf(folder, depth, own.filter((f) => f !== door))
  const all = [...groups.map((g) => ({ ...g, corner: false })), ...corners.map((c) => ({ name: under(folder, c), folder: true, corner: true, files: everyFile(c) }))]
  const districts = all.map((g) => {
    const inner = pack([...g.files].sort(byDoorThenPath).map((f) => ({ r: f.r ?? SLOT, f })))
    return { name: g.name, folder: g.folder, corner: g.corner, r: inner.r + 0.4, files: inner.placed.map((p) => ({ id: p.f.id, path: p.f.path, x: p.x, z: p.z })) }
  })
  // The front door first (the centre), then districts (big, so they go in early), then the rest by path.
  const items = [
    ...(door ? [{ r: door.r ?? SLOT, file: door, district: null }] : []),
    ...districts.map((d) => ({ r: d.r, file: null, district: d })),
    ...loose.map((f) => ({ r: f.r ?? SLOT, file: f, district: null })),
  ]
  const { placed, r } = pack(items)
  return {
    path: folder.path,
    name: folder.path || '/',
    parent,
    x: 0, z: 0, r: Math.max(3, r + RIM),
    frontDoor: door?.id ?? null,
    files: placed.filter((p) => p.file).map((p) => ({ id: p.file!.id, path: p.file!.path, x: p.x, z: p.z })),
    districts: placed.filter((p) => p.district).map((p) => ({ ...p.district!, x: p.x, z: p.z })),
  }
}

// Small folders don't get an island: under FEW_FILES files, or only config and plain files, and nothing outside imports
// them. They become a corner of their parent's island. Skills and submodules always keep their own.
const FEW_FILES = 4
const QUIET = new Set<Building>(['workshop', 'house', 'crate'])
function cornerTest(imports: { source_id: string; target_id: string }[]) {
  const importers = new Map<string, string[]>()
  for (const e of imports) importers.set(e.target_id, [...(importers.get(e.target_id) ?? []), e.source_id])
  return (f: Folder) => {
    const all = everyFile(f), ids = new Set(all.map((x) => x.id))
    if (all.some((x) => ['skill', 'dock'].includes(buildingOf(x.path)) || importers.get(x.id)?.some((s) => !ids.has(s)))) return false
    return all.length < FEW_FILES || (all.length <= BIG && all.every((x) => QUIET.has(buildingFor(x as { path: string; category?: Category }))))
  }
}

// imports: what tells a corner from an island; without them every folder gets its island.
export function layout(files: FileRef[], imports?: { source_id: string; target_id: string }[]): Island[] {
  const root = tree(files)
  const islands: Island[] = []
  const isCorner = imports ? cornerTest(imports) : () => false
  // A folder with files is an island; one without (but with several subfolders) only passes its depth on.
  const walk = (f: Folder, depth: number, parent: string | null) => {
    const has = f.files.length > 0 || depth >= MAX_DEPTH
    const subs = depth < MAX_DEPTH ? kids(f) : [], corners = has ? subs.filter(isCorner) : []
    if (has) islands.push(buildIsland(f, depth, parent, corners))
    for (const k of subs) if (!corners.includes(k)) walk(k, depth + 1, has ? f.path : parent)
  }
  walk(collapse(root), 0, null)  // a repo whose code all lives in src/pkg starts there
  // Islands in the sky: each one spirals out from its parent island until it clears every other.
  const at = new Map<string, Island>()
  const taken: Island[] = []
  for (const isl of islands) {
    const from = isl.parent !== null ? at.get(isl.parent) : undefined
    Object.assign(isl, place(isl.r, taken, SEA, 1.5, from ?? { x: 0, z: 0 }))
    taken.push(isl)
    at.set(isl.path, isl)
  }
  return islands
}

// A repo with more than CROWD files is shown as regions first: one per top folder, each an archipelago of its own.
const CROWD = 1500
export type Region<F extends FileRef = FileRef> = { path: string; name: string; files: F[]; folders: number; x: number; z: number; r: number }
export function regionsOf<F extends FileRef>(files: F[], crowd = CROWD): Region<F>[] {
  if (files.length <= crowd) return []
  const root = collapse(tree(files)), name = (f: Folder) => `${f.path}/`
  const folders = (fs: FileRef[]) => new Set(fs.map((f) => f.path.slice(0, f.path.lastIndexOf('/') + 1))).size
  const all = [...(root.files.length ? [{ path: root.path, name: name(root), files: root.files }] : []), ...kids(root).map((k) => ({ path: k.path, name: name(k), files: everyFile(k) }))]
  if (all.length < 2) return []  // one flat folder: nothing to split by
  const taken: Region<F>[] = []
  for (const g of all.sort((a, b) => b.files.length - a.files.length || a.path.localeCompare(b.path))) {  // the biggest in the middle
    const n = folders(g.files), r = 3 + 2.75 * Math.sqrt(Math.min(n, MAX_ISLETS))
    taken.push({ ...g, files: g.files as F[], folders: n, r, ...place(r, taken, SEA * 2, 3) })
  }
  return taken
}
export const MAX_ISLETS = 14  // islands drawn per region, at most: it is a sketch, its label has the count

export const filesOn =(isl: Island) => [...isl.files, ...isl.districts.flatMap((d) => d.files)]

// Where you start, clear of mist: the repo root, or else the biggest island.
export const startOf = (islands: Island[]) =>
  islands.find((i) => i.path === '') ?? islands.reduce<Island | undefined>((a, b) => (a && filesOn(a).length >= filesOn(b).length ? a : b), undefined)

// A stable seed from a folder path, so each island keeps its own vines, falls and trees.
export function seedOf(path: string) {
  let h = 2166136261
  for (let i = 0; i < path.length; i++) h = Math.imul(h ^ path.charCodeAt(i), 16777619)
  return h >>> 0
}

type Bridge = { a: string; b: string; count: number; kind: 'rope' | 'wood' | 'stone' }

// The bridges from one island to another, fewest first (breadth-first), each with the island you step on from.
// Empty when no chain of bridges joins them.
export function route<B extends { a: string; b: string }>(from: string, to: string, bridges: B[]): { bridge: B; from: string }[] {
  const came = new Map<string, { bridge: B; from: string } | null>([[from, null]])
  for (const at of came.keys()) {  // a Map keeps visiting keys added while it loops
    if (at === to) break
    for (const bridge of bridges) {
      const next = bridge.a === at ? bridge.b : bridge.b === at ? bridge.a : null
      if (next !== null && !came.has(next)) came.set(next, { bridge, from: at })
    }
  }
  const legs: { bridge: B; from: string }[] = []
  for (let leg = came.get(to); leg; leg = came.get(leg.from)) legs.unshift(leg)
  return legs
}

// Where gates stand on a rim of radius r: each as near as it can be to the angle it wants (its handler's side), with
// room between neighbours; evenly all the way round when the rim is full. Returns the angles in the order given.
export const GATE = 2.8  // a gate's share of the rim
export function gateAngles(wanted: number[], r: number) {
  const n = wanted.length, gap = Math.min(GATE / r, (Math.PI * 2) / n)
  const order = wanted.map((_, i) => i).sort((a, b) => wanted[a] - wanted[b])
  // Push neighbours apart one way, then the other, and take the middle: both keep the gap, so the middle does.
  const up = order.map((i) => wanted[i]), down = [...up]
  for (let k = 1; k < n; k++) up[k] = Math.max(up[k], up[k - 1] + gap)
  for (let k = n - 2; k >= 0; k--) down[k] = Math.min(down[k], down[k + 1] - gap)
  const full = n > 1 && (up[n - 1] + down[n - 1] - up[0] - down[0]) / 2 > Math.PI * 2 - gap
  const out: number[] = []
  order.forEach((i, k) => { out[i] = full ? up[0] + (k * Math.PI * 2) / n : (up[k] + down[k]) / 2 })
  return out
}

// Imports within an island are roads; imports across islands are one bridge per island pair, sturdier with more
// imports: rope (1), wood (2 to 9), stone (10 or more).
export function connections(islands: Island[], imports: { source_id: string; target_id: string }[]) {
  const home = new Map<string, string>()
  for (const isl of islands) for (const f of filesOn(isl)) home.set(f.id, isl.path)
  const roads: { source_id: string; target_id: string }[] = []
  const pairs = new Map<string, Bridge>()
  for (const e of imports) {
    const a = home.get(e.source_id), b = home.get(e.target_id)
    if (a === undefined || b === undefined || e.source_id === e.target_id) continue
    if (a === b) { roads.push(e); continue }
    const [x, y] = a < b ? [a, b] : [b, a]
    const key = `${x}\n${y}`
    const br = pairs.get(key) ?? { a: x, b: y, count: 0, kind: 'rope' }
    br.count++
    br.kind = br.count >= 10 ? 'stone' : br.count >= 2 ? 'wood' : 'rope'
    pairs.set(key, br)
  }
  return { roads, bridges: [...pairs.values()], home }
}

// Always connected: every island has a way to its parent folder's island (to the first island when it has no parent).
// An import bridge between the two is that way; otherwise floating stepping stones are.
export function walkways(islands: Island[], bridges: { a: string; b: string }[]) {
  const joined = new Set(bridges.flatMap((b) => [`${b.a}\n${b.b}`, `${b.b}\n${b.a}`]))
  return islands.slice(1).flatMap((isl) => {
    const parent = isl.parent ?? islands[0].path
    return joined.has(`${parent}\n${isl.path}`) ? [] : [{ a: parent, b: isl.path }]
  })
}

type Circle = { x: number; z: number; r: number }
const CLEAR = 1  // how far a way keeps from an island's rim
// Distance from c to the segment a-b, and where along it (0..1) that is.
function nearest(a: [number, number], b: [number, number], c: Circle) {
  const dx = b[0] - a[0], dz = b[1] - a[1], len2 = dx * dx + dz * dz || 1
  const t = Math.max(0, Math.min(1, ((c.x - a[0]) * dx + (c.z - a[1]) * dz) / len2))
  const px = a[0] + dx * t, pz = a[1] + dz * t
  return { t, px, pz, d: Math.hypot(c.x - px, c.z - pz) }
}
// Corners that take a-b around every island in the way, each pushed out sideways from the island it clears.
function detour(a: [number, number], b: [number, number], others: Circle[], depth: number): [number, number][] {
  const hits = others.map((c) => ({ c, ...nearest(a, b, c) })).filter((h) => h.d < h.c.r + CLEAR).sort((p, q) => p.t - q.t)
  if (!hits.length || depth > 5) return []  // shortcut: a tangle deeper than 5 islands crosses one; spread islands out if it shows
  const { c, px, pz, d } = hits[0]
  const sx = a[1] - b[1], sz = b[0] - a[0], sl = Math.hypot(sx, sz) || 1  // dead centre: go left
  const [nx, nz] = d > 1e-6 ? [(px - c.x) / d, (pz - c.z) / d] : [sx / sl, sz / sl]
  const w: [number, number] = [c.x + nx * (c.r + CLEAR * 2), c.z + nz * (c.r + CLEAR * 2)]
  return [...detour(a, w, others, depth + 1), w, ...detour(w, b, others, depth + 1)]
}
// The way from island `from` to island `to`: rim to rim, curving around any island in between. Points in world x, z.
export function wayBetween(from: Island, to: Island, islands: Island[]): [number, number][] {
  const others = islands.filter((i) => i !== from && i !== to)
  const mid = detour([from.x, from.z], [to.x, to.z], others, 0)
  const rim = (isl: Island, toward: [number, number]): [number, number] => {
    const dx = toward[0] - isl.x, dz = toward[1] - isl.z, d = Math.hypot(dx, dz) || 1
    return [isl.x + (dx / d) * (isl.r - 0.4), isl.z + (dz / d) * (isl.r - 0.4)]
  }
  return [rim(from, mid[0] ?? [to.x, to.z]), ...mid, rim(to, mid[mid.length - 1] ?? [from.x, from.z])]
}

export type Building = 'keep' | 'hall' | 'office' | 'vault' | 'windmill' | 'theatre' | 'dyeworks' | 'yard' | 'library' | 'skill' | 'workshop' | 'house' | 'crate' | 'dock'
export type Category = 'tests' | 'types' | 'data' | 'scripts' | 'pages' | 'styles' | 'config' | 'docs' | 'classes' | 'functions' | 'other'

// What each building is called and what it holds, and its main colour (the Key's swatch), in the Key's order.
export const BUILDINGS: Record<Building, { name: string; job: string; color: string }> = {
  keep: { name: 'Keep', job: 'classes', color: C.mid },
  hall: { name: 'Guild hall', job: 'functions only', color: C.sand },
  office: { name: 'Drawing office', job: 'types', color: C.blue },
  vault: { name: 'Vault', job: 'data', color: C.stone },
  windmill: { name: 'Windmill', job: 'scripts', color: C.cream },
  theatre: { name: 'Theatre', job: 'pages', color: C.dusk },
  dyeworks: { name: 'Dye works', job: 'styles', color: C.teal },
  yard: { name: 'Training yard', job: 'tests', color: C.lime },
  workshop: { name: 'Workshop', job: 'config', color: C.terra },
  library: { name: 'Library', job: 'docs', color: C.sand },
  skill: { name: 'Library with a banner', job: 'a skill', color: C.lime },
  house: { name: 'House', job: 'other text', color: C.light },
  crate: { name: 'Crate', job: 'binary', color: C.brown },
  dock: { name: 'Ferry dock', job: 'a submodule', color: C.wine },
}
const BY_CATEGORY: Record<Exclude<Category, 'docs' | 'other'>, Building> = {
  tests: 'yard', types: 'office', data: 'vault', scripts: 'windmill', pages: 'theatre', styles: 'dyeworks', config: 'workshop', classes: 'keep', functions: 'hall',
}
// Buildings with no floors to walk: they stay shut.
const SHUT = new Set<Building>(['workshop', 'house', 'crate', 'dock'])
export const canEnter = (b: Building) => !SHUT.has(b)
export const isDocs = (b: Building) => b === 'library' || b === 'skill'

// A file's building from the category /map gives it; from its name alone when there is none (older maps).
export function buildingFor(file: { path: string; category?: Category }): Building {
  const c = file.category
  if (!c) return buildingOf(file.path)
  if (c === 'docs') return basename(file.path) === 'SKILL.md' ? 'skill' : 'library'
  if (c === 'other') return buildingOf(file.path) === 'keep' ? 'house' : buildingOf(file.path)
  return BY_CATEGORY[c]
}

// The pennant on a building's roof: its language, in the design's colours (Sweetie 16).
const PENNANTS: [RegExp, string, string][] = [
  [/\.(py|ipynb)$/i, C.blue, 'Python'], [/\.java$/i, C.sunset, 'Java'], [/\.kts?$/i, C.dusk, 'Kotlin'],
  [/\.[cm]?tsx?$/i, C.sky, 'TypeScript'], [/\.[cm]?jsx?$/i, C.impact, 'JavaScript'], [/\.go$/i, C.glow, 'Go'],
  [/\.rs$/i, C.terra, 'Rust'], [/\.[ch]$/i, C.stone, 'C'], [/\.(cc|cpp|hpp)$/i, C.navy, 'C++'], [/\.cs$/i, C.plum, 'C#'],
  [/\.swift$/i, C.thread, 'Swift'], [/\.rb$/i, C.wine, 'Ruby'], [/\.php$/i, C.mid, 'PHP'], [/(\.(sh|bash)|(^|\/)(Makefile|Dockerfile))$/, C.lime, 'Bash'],
  [/\.sql$/i, C.teal, 'SQL'], [/\.html$/i, C.thread, 'HTML'], [/\.s?css$/i, C.sky, 'CSS'],
]
export function pennantOf(path: string): { color: string; language: string } | null {
  const p = PENNANTS.find(([re]) => re.test(path))
  return p ? { color: p[1], language: p[2] } : null
}

// "Guild hall · functions only · Go": what the hover card says about a file.
export function buildingLabel(file: { path: string; category?: Category }) {
  const b = BUILDINGS[buildingFor(file)], lang = pennantOf(file.path)?.language
  return [b.name, b.job, lang].filter(Boolean).join(' · ')
}

const CODE = new Set(['py', 'js', 'jsx', 'mjs', 'cjs', 'ts', 'tsx', 'mts', 'cts', 'go', 'java', 'kt', 'kts', 'rs', 'c', 'h', 'cpp', 'cc', 'hpp', 'cs',
  'rb', 'php', 'swift', 'scala', 'lua', 'sh', 'bash', 'html', 'vue', 'svelte', 'ipynb'])
const DOCS = new Set(['md', 'markdown', 'rst'])
const CONFIG = new Set(['json', 'yaml', 'yml', 'toml', 'ini', 'cfg', 'xml'])
const BINARY = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'ico', 'bmp', 'pdf', 'zip', 'gz', 'tgz', 'tar', 'jar', 'whl', 'woff', 'woff2',
  'ttf', 'otf', 'mp3', 'mp4', 'wav', 'webm', 'mov', 'db', 'sqlite'])  // as backend/app/languages.py
const SQUARE = new Set(['java', 'kt', 'kts', 'scala', 'cs'])  // Java-style islands get square keeps

// The file names a program usually starts from, for both views.
export const ENTRY_NAMES = new Set(['__main__.py', 'main.py', 'app.py', 'cli.py', 'manage.py', 'server.py', 'wsgi.py', 'asgi.py'])
export const basename = (path: string) => path.slice(path.lastIndexOf('/') + 1)
const extOf = (path: string) => {
  const name = basename(path), dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : ''
}

// File -> building: keep (code), library (docs), library with a banner (skill), workshop (config), house (other
// text), crate (binary), ferry dock (a git submodule, listed as its path plus "/").
export function buildingOf(path: string): Building {
  if (path.endsWith('/')) return 'dock'
  const name = path.slice(path.lastIndexOf('/') + 1), ext = extOf(path)
  if (name === 'SKILL.md') return 'skill'
  if (DOCS.has(ext) || /^readme$/i.test(name)) return 'library'
  if (CODE.has(ext)) return 'keep'
  if (CONFIG.has(ext)) return 'workshop'
  if (BINARY.has(ext)) return 'crate'
  return 'house'
}

// Most of the island's code is Java-style (Java, Kotlin, Scala, C#): its keeps are square.
export function squareKeeps(paths: string[]) {
  const code = paths.filter((p) => buildingOf(p) === 'keep')
  return code.length > 0 && code.filter((p) => SQUARE.has(extOf(p))).length * 2 > code.length
}
