// Dev only, see preview.html: build the city for ?repo= and apply the query's state, so a headless browser can
// screenshot any scene. Sets document.title to "ready" once the first frames are drawn.
import { api } from './api'
import { createCity, type RepoMap } from './three/scene'
import { marks } from './three/marks'
import type { Impact } from './Graph'

const q = new URLSearchParams(location.search)
const map = await api<RepoMap>(`/repos/${q.get('repo')}/map`)
const byPath = new Map(map.files.map((f) => [f.path, f.id]))
const city = createCity(document.getElementById('city')!, map, {
  reduced: q.get('reduced') !== '0',  // still by default: screenshots shouldn't depend on timing
  pixel: Number(q.get('pixel') ?? 2),
  onPick: () => {},
  onHover: () => {},
})
// ?thread=<path>,<path> (each step on the file), ?heat=<path>:<commits>,... (hotspots), ?impact=<root path> (affected: ?thread)
const thread = (q.get('thread') ?? '').split(',').filter(Boolean).map((p) => ({ node_id: byPath.get(p) ?? '', file_path: p }))
const heat = q.get('heat') ? Object.fromEntries(q.get('heat')!.split(',').map((kv) => [kv.split(':')[0], Number(kv.split(':')[1] ?? 1)])) : null
const root = q.get('impact')
const impact = root ? { root: { path: root }, affected: thread.map((s) => ({ path: s.file_path, hops: 1 })) } as unknown as Impact : null
const m = marks(map, { thread: impact ? [] : thread, impact, heat })
city.setMood(m.mood)
city.show(m)
city.setThread(impact ? [] : m.walk)
city.pulse(m.pulse)
const enter = byPath.get(q.get('enter') ?? '')
if (enter) city.enter(enter)
requestAnimationFrame(() => requestAnimationFrame(() => { document.title = 'ready' }))
