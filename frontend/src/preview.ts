// Dev only, see preview.html: build the city for ?repo= and apply the query's state, so a headless browser can
// screenshot any scene. Sets document.title to "ready" once the first frames are drawn.
import { api } from './api'
import { createCity, type RepoMap } from './three/scene'
import { C } from './three/palette'

const q = new URLSearchParams(location.search)
const map = await api<RepoMap>(`/repos/${q.get('repo')}/map`)
const byPath = new Map(map.files.map((f) => [f.path, f.id]))
const city = createCity(document.getElementById('city')!, map, {
  reduced: q.get('reduced') !== '0',  // still by default: screenshots shouldn't depend on timing
  pixel: Number(q.get('pixel') ?? 2),
  onPick: () => {},
  onHover: () => {},
})
const thread = (q.get('thread') ?? '').split(',').map((p) => byPath.get(p)).filter((id): id is string => !!id)
if (thread.length) {
  city.paint(new Map(thread.map((id) => [id, C.thread])), true)
  city.setThread(thread)
}
const enter = byPath.get(q.get('enter') ?? '')
if (enter) city.enter(enter)
requestAnimationFrame(() => requestAnimationFrame(() => { document.title = 'ready' }))
