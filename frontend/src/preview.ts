// Dev only, see preview.html: build the city for ?repo= and apply the query's state, so a headless browser can
// screenshot any scene. Sets document.title to "ready" once the first frames are drawn.
import './index.css'
import { api } from './api'
import { createCity, type RepoMap } from './three/scene'
import { marks, strands } from './three/marks'
import type { Category } from './three/layout'
import { createStage, type StageKind } from './three/stage'
import type { Impact } from './Graph'

const q = new URLSearchParams(location.search)
// ?stage=start|indexing|problem (&built=0..1): a first screen's scene instead of a city.
const stage = q.get('stage') as StageKind | null
if (stage) {
  createStage(document.getElementById('city')!, stage, { reduced: q.get('reduced') !== '0' }).setBuilt(Number(q.get('built') ?? 0))
  await new Promise(() => {})
}
// ?paths=a.py:3:20,docs/x.md,... builds a made-up map instead (path:floors:functions on the last floor[:category]), to see any shape without indexing.
const fake = (q.get('paths') ?? '').split(',').filter(Boolean).map((p) => p.split(':'))
const map: RepoMap = fake.length
  ? { files: fake.map(([path, n, fns, category]) => ({ id: path, path, lines: 10, category: (category || undefined) as Category | undefined, sections: Array.from({ length: Number(n ?? 1) }, (_, i) => ({ class: i ? { id: `${path}#${i}`, name: `C${i}` } : null, functions: Array.from({ length: i === Number(n ?? 1) - 1 ? Number(fns ?? 0) : Math.min(3, Number(fns ?? 0)) }, (_, k) => ({ id: `${path}#${i}.${k}`, name: `do_thing_${k}` })) })) })), code: [], documented: [], decorated: [], overloads: [], routes: [], imports: [], calls: [], inherits: [], links: [], embeds: [] }
  : q.get('map') ? await (await fetch(q.get('map')!)).json()  // a /map saved as a file under frontend/
  : await api<RepoMap>(`/repos/${q.get('repo')}/map`)
// ?imports=<path>><path>,... adds imports (roads and bridges) to it.
for (const pair of (q.get('imports') ?? '').split(',').filter(Boolean)) {
  const [source_id, target_id] = pair.split('>')
  map.imports.push({ source_id, target_id })
}
const byPath = new Map(map.files.map((f) => [f.path, f.id]))
const city = createCity(document.getElementById('city')!, map, {
  reduced: q.get('reduced') !== '0',  // still by default: screenshots shouldn't depend on timing
  onPick: () => {},
  onHover: () => {},
})
// ?thread=<path>,<path> (each step on the file, or <path>@<function name>), ?heat=<path>:<commits>,... (hotspots), ?impact=<root path> (affected: ?thread)
const thread = (q.get('thread') ?? '').split(',').filter(Boolean).map((step) => {
  const [p, fn] = step.split('@')
  const desk = map.files.find((f) => f.path === p)?.sections.flatMap((s) => s.functions).findLast((f) => f.name === fn)
  return { node_id: desk?.id ?? byPath.get(p) ?? '', file_path: p }
})
const heat = q.get('heat') ? Object.fromEntries(q.get('heat')!.split(',').map((kv) => [kv.split(':')[0], Number(kv.split(':')[1] ?? 1)])) : null
const root = q.get('impact')
const impact = root ? { root: { path: root }, affected: thread.map((s) => ({ path: s.file_path, hops: 1 })) } as unknown as Impact : null
const m = marks(map, { thread: impact ? [] : thread, impact, heat })
city.setMood(m.mood)
city.show(m)
city.setThread(impact ? [] : m.walk)
city.pulse(m.pulse)
// ?past=<path>,<path>;<path>,<path>,... (earlier questions' threads)
city.setStrands(strands(map, (q.get('past') ?? '').split(';').map((t) => t.split(',').map((p) => ({ node_id: '', file_path: p })))))
const enter = byPath.get(q.get('enter') ?? '')
if (enter) city.enter(enter)
if (q.has('floor')) city.focus(Number(q.get('floor')))  // ?enter=...&floor=<n>
if (q.has('calls')) city.setDesk(null, true)
if (q.has('island')) city.flyTo(q.get('island'))  // ?island=<folder path>
requestAnimationFrame(() => requestAnimationFrame(() => { document.title = 'ready' }))
