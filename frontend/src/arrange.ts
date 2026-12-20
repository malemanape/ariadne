// Where the 2D graph's cards go and which of them keep a name when zoomed out (no React, so it is testable).
import dagre from '@dagrejs/dagre'
import { fileName } from './steps'
import { doorRank, ENTRY_NAMES } from './three/layout'
import { C } from './three/palette'

export type GraphNode = { id: string; kind: string; name: string; path: string; start_line: number; end_line: number; summary?: string | null }
export type GraphEdge = { source_id: string; target_id: string; kind?: string }
type Box = { id: string; w: number; h: number }
type Spot = { x: number; y: number; w: number; h: number }
export type Group = Spot & { id: string; name: string }  // a folder's files, or a file's functions
export type Arranged = { nodes: (GraphNode & { x: number; y: number })[]; edges: GraphEdge[]; groups: Group[] }

export const W = 180
export const H = 52  // two lines: a plain name, and the file name under it
const GAP = 24, PAD = 20, HEAD = 58  // between cards; inside a group; room for its name, zoomed out too
const ASPECT = 2  // about the shape of the view, so fitting everything wastes little

// Items linked to each other run top down (dagre); the clusters that makes are then set in rows, big ones first.
export function arrange(items: Box[], links: [string, string][]) {
  const at = new Map<string, Spot>()
  const near = new Map(items.map((i) => [i.id, [] as string[]]))
  for (const [a, b] of links) if (a !== b && near.has(a) && near.has(b)) { near.get(a)!.push(b); near.get(b)!.push(a) }
  const byId = new Map(items.map((i) => [i.id, i])), seen = new Set<string>()
  const clusters: { ids: string[]; w: number; h: number }[] = []
  for (const { id } of items) {
    if (seen.has(id)) continue
    const ids = [id]
    seen.add(id)
    for (const i of ids) for (const n of near.get(i)!) if (!seen.has(n)) { seen.add(n); ids.push(n) }
    const g = new dagre.graphlib.Graph()
    g.setGraph({ rankdir: 'TB', nodesep: GAP * 2, ranksep: 56 })
    g.setDefaultEdgeLabel(() => ({}))
    const key = (i: string) => `:${i}`  // dagre breaks on an empty name, which the top folder has
    for (const i of ids) g.setNode(key(i), { width: byId.get(i)!.w, height: byId.get(i)!.h })
    const own = new Set(ids)
    for (const [a, b] of links) if (a !== b && own.has(a) && own.has(b)) g.setEdge(key(a), key(b))
    dagre.layout(g)
    let w = 0, h = 0
    for (const i of ids) {
      const n = g.node(key(i)), b = byId.get(i)!
      at.set(i, { x: n.x - b.w / 2, y: n.y - b.h / 2, w: b.w, h: b.h })
      w = Math.max(w, n.x + b.w / 2)
      h = Math.max(h, n.y + b.h / 2)
    }
    clusters.push({ ids, w, h })
  }
  clusters.sort((a, b) => b.h - a.h || b.w - a.w)
  const area = clusters.reduce((sum, c) => sum + (c.w + GAP) * (c.h + GAP), 0)
  const row = Math.max(Math.sqrt(area * ASPECT), ...clusters.map((c) => c.w))
  let x = 0, y = 0, tall = 0, wide = 0
  for (const c of clusters) {
    if (x > 0 && x + c.w > row) { x = 0; y += tall + GAP; tall = 0 }
    for (const i of c.ids) { const s = at.get(i)!; s.x += x; s.y += y }
    x += c.w + GAP
    tall = Math.max(tall, c.h)
    wide = Math.max(wide, x - GAP)
  }
  return { at, w: wide, h: y + tall }
}

const folderOf = (path: string) => path.replace(/\/$/, '').split('/').slice(0, -1).join('/')

// Files sit in their folder's group, functions in their file's.
export function layoutGraph(nodes: GraphNode[], edges: GraphEdge[], level: 'file' | 'function'): Arranged {
  const groupOf = new Map(nodes.map((n) => [n.id, level === 'file' ? folderOf(n.path) : n.path]))
  const members = new Map<string, GraphNode[]>()
  for (const n of nodes) members.set(groupOf.get(n.id)!, [...(members.get(groupOf.get(n.id)!) ?? []), n])
  const inside = new Map([...members].map(([id, ns]) => [id, arrange(ns.map((n) => ({ id: n.id, w: W, h: H })), edges.map((e) => [e.source_id, e.target_id]))]))
  const across = new Map<string, [string, string]>()
  for (const e of edges) {
    const a = groupOf.get(e.source_id), b = groupOf.get(e.target_id)
    if (a !== undefined && b !== undefined && a !== b) across.set(`${a}\n${b}`, [a, b])
  }
  const outer = arrange([...inside].map(([id, g]) => ({ id, w: g.w + PAD * 2, h: g.h + PAD + HEAD })), [...across.values()])
  return {
    edges,
    groups: [...outer.at].map(([id, s]) => ({ ...s, id, name: level === 'file' ? id || 'Top folder' : fileName(id) })),
    nodes: nodes.map((n) => {
      const g = outer.at.get(groupOf.get(n.id)!)!, s = inside.get(groupOf.get(n.id)!)!.at.get(n.id)!
      return { ...n, x: g.x + PAD + s.x, y: g.y + HEAD + s.y }
    }),
  }
}

// Cards that always show their name: the entry file first, then the most-connected ones.
const MOST = 10
export function landmarks(nodes: GraphNode[], edges: GraphEdge[]) {
  const depth = (n: GraphNode) => n.path.split('/').length
  const files = nodes.filter((n) => n.kind === 'file')
  const named = files.filter((n) => ENTRY_NAMES.has(fileName(n.path)))
  const front = files.filter((n) => doorRank(n.path) < doorRank(''))
  const entry = (named.length ? named : front).sort((a, b) => depth(a) - depth(b) || doorRank(a.path) - doorRank(b.path) || a.path.localeCompare(b.path))[0]
  const links = new Map<string, number>()
  for (const e of edges) if (e.source_id !== e.target_id) for (const id of [e.source_id, e.target_id]) links.set(id, (links.get(id) ?? 0) + 1)
  const top = nodes.filter((n) => n !== entry && links.has(n.id)).sort((a, b) => links.get(b.id)! - links.get(a.id)! || a.path.localeCompare(b.path)).slice(0, MOST)
  return [...(entry ? [entry.id] : []), ...top.map((n) => n.id)]
}

// Cards in a small group with no landmark, such as a docs folder's one file: they keep their name too, so no group
// shows only icons when zoomed out.
const FEW = 3
export function loners(nodes: GraphNode[], level: 'file' | 'function', marked: string[]) {
  const groups = new Map<string, GraphNode[]>()
  for (const n of nodes) {
    const g = level === 'file' ? folderOf(n.path) : n.path
    groups.set(g, [...(groups.get(g) ?? []), n])
  }
  const named = new Set(marked)
  return [...groups.values()].filter((g) => g.length <= FEW && !g.some((n) => named.has(n.id))).flat().map((n) => n.id)
}

// A file's name, with its folder in front only where two files share it.
export function shortNames(nodes: GraphNode[]) {
  const files = nodes.filter((n) => n.kind === 'file'), seen = new Map<string, number>()
  for (const n of files) seen.set(fileName(n.path), (seen.get(fileName(n.path)) ?? 0) + 1)
  return new Map(files.map((n) => {
    const name = fileName(n.path), folder = fileName(folderOf(n.path))
    return [n.id, seen.get(name)! > 1 && folder ? `${folder}/${name}` : name]
  }))
}

// Names drawn over a zoomed-out graph, in screen pixels: each stays by its card, moved up or down a line or more where
// it would cover one placed before it. Give the important ones first.
type Tag = { id: string; x: number; y: number; w: number; h: number }
export function spread(tags: Tag[]) {
  const out: Tag[] = []
  for (const t of tags) {
    for (let k = 0; ; k++) {
      const y = t.y + (k % 2 ? -1 : 1) * Math.ceil(k / 2) * (t.h / 2)
      if (out.every((o) => t.x + t.w <= o.x || o.x + o.w <= t.x || y + t.h <= o.y || o.y + o.h <= y)) { out.push({ ...t, y }); break }
    }
  }
  return out
}

// A card's dot: its language, in colours that the thread, the blast radius and the hotspots don't use.
const DOTS: [RegExp, string, string][] = [
  [/\.(py|ipynb)$/i, C.sky, 'Python'],
  [/\.[cm]?tsx?$/i, C.glow, 'TypeScript'],
  [/\.([cm]?jsx?|vue|svelte)$/i, C.cream, 'JavaScript'],
  [/\.go$/i, C.green, 'Go'],
  [/\.(rs|c|h|cc|cpp|hpp)$/i, C.sand, 'Rust or C'],
  [/\.(java|kts?|scala|cs|swift)$/i, C.skin, 'Java family'],
  [/\.(rb|php|lua|sh|bash)$/i, C.lime, 'Scripts'],
  [/(\.(md|markdown|rst)|readme)$/i, C.ink, 'Docs'],
]
export const languageDot = (path: string): [string, string] => {
  const d = DOTS.find(([re]) => re.test(path))
  return d ? [d[1], d[2]] : [C.mid, 'Other']
}
