// What the city shows for the current mode, worked out from the map alone (no three.js, so it is testable):
// the mood, the floors that glow, rings around keeps, the files the thread walks through and the keep that pulses.
import { TINT, type What } from '../compared'
import type { Change, Impact, ThreadStep } from '../Graph'
import type { Island } from './layout'
import { moodFor, type Mood } from './mood'
import { C } from './palette'
import { MAX_FLOORS } from './room'
import type { RepoMap } from './scene'


type Marks = {
  mood: Mood
  floors: Map<string, number[]>  // file id -> lit floor indexes
  rings: Map<string, string>  // file id -> ring colour
  tags: Map<string, What>  // file id -> a word over its building: what happened to it between two versions
  hops: Map<string, number>  // file id -> how many hops from a blast's origin: its ring arrives in that order
  linked: Set<string>  // files whose import paths between each other light up
  pathColor: string
  walk: string[]  // file ids the thread visits, in order (consecutive steps in one file are one stop)
  pulse: string | null
  warmth: Map<string, number>  // night: file id -> its commits as a share of the busiest file's, 0 to 1
  hottest: string | null  // night: the busiest file, where Ariadne holds her lantern
  yarn: number  // how much of her ball is left, 1 (nothing unrolled) to 0.3 (the whole thread)
  visited: string | null  // the function or section the last step reached: its desk glows inside the building
}

// Files whose code calls or imports another's, as "a\nb" pairs: which way beads flow along the thread.
export function flows(map: RepoMap) {
  const fileOf = new Map(map.files.flatMap((f) => f.sections.flatMap((s) => s.functions.map((fn) => [fn.id, f.id]))))
  return new Set([
    ...map.imports.map((e) => `${e.source_id}\n${e.target_id}`),
    ...map.calls.map((e) => `${fileOf.get(e.source_id)}\n${fileOf.get(e.target_id)}`),
  ])
}

// The routes whose gates stand on an island: those handled in its files.
export const routesOn = (map: RepoMap, isl: Island) => {
  const paths = new Set([...isl.files, ...isl.districts.flatMap((d) => d.files)].map((f) => f.path))
  return map.routes.filter((r) => paths.has(r.path))
}

// Where each step's knot sits: its file, and the floor of the class that holds it (null: the whole file).
export type Stop = { file: string; floor: number | null } | null
export function stops(map: RepoMap, thread: ThreadStep[]): Stop[] {
  const byPath = new Map(map.files.map((f) => [f.path, f]))
  return thread.map((s) => {
    const f = byPath.get(s.file_path)
    if (!f) return null
    const i = f.sections.findIndex((sec) => sec.class?.id === s.node_id || sec.functions.some((fn) => fn.id === s.node_id))
    return { file: f.id, floor: i < 0 ? null : Math.min(i, MAX_FLOORS - 1) }
  })
}

// The ways other questions' threads went, file to file. Each way once, whichever threads took it and in either direction.
export function strands(map: RepoMap, past: ThreadStep[][]) {
  const ways = new Map<string, [string, string]>()
  for (const thread of past) {
    const files = stops(map, thread).flatMap((s) => (s ? [s.file] : []))
    files.slice(1).forEach((to, i) => { if (to !== files[i]) ways.set([files[i], to].sort().join('\n'), [files[i], to]) })
  }
  return [...ways.values()]
}

export function marks(map: RepoMap, { thread, step, impact, change, versions, heat }: {
  thread: ThreadStep[]; step?: number; impact?: Impact | null; change?: Change; versions?: Map<string, What>; heat?: Record<string, number> | null
}): Marks {
  const byPath = new Map(map.files.map((f) => [f.path, f]))
  const floorOf = new Map<string, number>()  // class or function id -> its floor
  for (const f of map.files) f.sections.forEach((s, i) => {
    for (const id of [s.class?.id, ...s.functions.map((fn) => fn.id)]) if (id) floorOf.set(id, Math.min(i, MAX_FLOORS - 1))
  })
  const all = (path: string) => Array.from({ length: Math.min(MAX_FLOORS, Math.max(1, byPath.get(path)?.sections.length ?? 1)) }, (_, i) => i)
  const out: Marks = { mood: moodFor({ impact: !!impact, heat: !!heat }), floors: new Map(), rings: new Map(), tags: new Map(), hops: new Map(), linked: new Set(), pathColor: C.sky, walk: [], pulse: null, warmth: new Map(), hottest: null, yarn: 1, visited: null }

  if (impact) {  // dusk: a thread ring at the origin, impact rings on everything that may be affected
    const root = byPath.get(impact.root.path)
    for (const a of impact.affected) {
      const f = byPath.get(a.path)
      if (!f) continue
      out.rings.set(f.id, C.impact)
      out.hops.set(f.id, Math.min(a.hops, out.hops.get(f.id) ?? a.hops))
      out.floors.set(f.id, all(a.path))
      out.linked.add(f.id)
    }
    if (root) {
      out.rings.set(root.id, C.thread)
      out.hops.set(root.id, 0)
      out.linked.add(root.id)
      out.pulse = root.id
    }
    out.pathColor = C.impact
    return out
  }
  if (heat) {  // night: windows by commit count, bottom up, the busiest file lit on every floor
    const busiest = Math.max(0, ...Object.values(heat))
    for (const f of map.files) {
      const n = all(f.path).length, lit = busiest ? Math.round(((heat[f.path] ?? 0) / busiest) * n) : 0
      if (busiest && heat[f.path] === busiest) out.hottest ??= f.id
      if (heat[f.path]) out.warmth.set(f.id, heat[f.path] / busiest)
      if (lit) out.floors.set(f.id, all(f.path).slice(0, lit))
    }
  }
  // Golden hour (or the thread at night): the floor each step reached glows; a step on the file itself lights the ground.
  for (const s of step === undefined ? thread : thread.slice(0, step)) {
    out.visited = s.node_id
    const f = byPath.get(s.file_path)
    if (!f) continue
    if (out.walk[out.walk.length - 1] !== f.id) out.walk.push(f.id)
    if (out.mood === 'golden') out.floors.set(f.id, [...new Set([...(out.floors.get(f.id) ?? []), floorOf.get(s.node_id) ?? 0])])
  }
  // A pull request, with its thread: rings as in a blast, and light in every floor it changes, also those off the thread.
  for (const a of change?.affected ?? []) {
    const f = byPath.get(a.path)
    if (f) out.rings.set(f.id, C.impact)
  }
  for (const c of change?.changed ?? []) {
    const f = byPath.get(c.path)
    if (!f) continue
    out.rings.set(f.id, C.thread)
    out.floors.set(f.id, [...new Set([...(out.floors.get(f.id) ?? []), ...(floorOf.has(c.id) ? [floorOf.get(c.id)!] : all(c.path))])])
  }
  for (const f of versions ? map.files : []) {
    const what = versions!.get(f.path)
    if (!what) continue
    out.rings.set(f.id, C[TINT[what]])
    out.tags.set(f.id, what)
  }
  if (thread.length) out.yarn = 1 - 0.7 * ((step ?? thread.length) / thread.length)
  if (out.hottest && !out.walk.length) out.walk = [out.hottest]
  out.linked = new Set(out.walk)
  out.pathColor = C.thread
  return out
}
