import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { Background, BackgroundVariant, Controls, getSmoothStepPath, MarkerType, Panel, Position, ReactFlow, ViewportPortal, type Edge, type EdgeProps, type Node, type ReactFlowInstance } from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { api } from './api'
import Busy from './Busy'
import { H, landmarks, languageDot, layoutGraph, loners, shortNames, spread, W, type Arranged, type GraphEdge, type GraphNode } from './arrange'
import { TINT, type What } from './compared'
import type { Film } from './exportThread'
import type { RepoMap } from './three/scene'
import ListView from './ListView'
import HoverCard from './HoverCard'
import Knot, { KnotGroup } from './Knot'
import { buildingFor, buildingLabel } from './three/layout'
import { fileName } from './steps'

// three.js is most of the code: load the 3D view only when someone opens it.
const Graph3D = lazy(() => import('./Graph3D'))
import { useReducedMotion } from './useReducedMotion'

// `kind` and `name`: what the step is, for an answer's steps (a tour's stops are files).
export type ThreadStep = { node_id: string; file_path: string; kind?: string; name?: string }
export type Mode = 'thread' | 'hotspots' | 'blast'

const FONT = 14  // a card's name, at zoom 1
const MIN_PX = 12  // no name is ever drawn smaller; below that, only the ones that matter show, over the cards
const TAG_PX = 13
const READABLE = MIN_PX / FONT
const KNOT_ROOM = 80  // knots sit left of their cards: room for them when fitting the graph in view
const THREAD = 'var(--color-thread)'
const IMPACT = 'var(--color-impact)'
const WINE = 'var(--color-wine)'
const SKY = 'var(--color-sky)'
const HOVER = 'var(--color-blue)'
const HEAT = ['var(--color-heat-1)', 'var(--color-heat-2)', 'var(--color-heat-3)']

export type Hotspots = { commits: number; since: string | null; until: string | null; files: Record<string, number> }

// Shade by share of the busiest file's changes: thirds, so a quiet repo still shows where work went.
function heatColor(count: number | undefined, max: number) {
  if (!count || !max) return undefined
  return HEAT[Math.min(2, Math.floor((count / max) * 3 - 1e-9))]
}

// A step or an affected place lands on its own node, or on its file when the graph shows files only.
const landsOn = (n: GraphNode, id: string, path: string) => id === n.id || (n.kind === 'file' && path === n.path)
const onNode = (s: ThreadStep, n: GraphNode) => landsOn(n, s.node_id, s.file_path)

export type Level = 'file' | 'function'

// "GET /users" -> a method chip and the path, so routes stand out among functions.
function RouteLabel({ name }: { name: string }) {
  const [method, ...path] = name.split(' ')
  return (
    <>
      <span className="mr-1 bg-ink px-1 font-mono text-[0.7em] font-semibold text-bg">{method}</span>
      <span className="font-mono">{path.join(' ')}</span>
    </>
  )
}

type Place = { id: string; path: string }
export type Impact = { root: Place; affected: (Place & { hops: number })[] }
// A pull request: every place it changes, and the blast radius of them together. Unlike an Impact it shows with a thread.
export type Change = { changed: Place[]; affected: Impact['affected'] }

// Nearest hop per graph node (0 = a changed node).
function hopsByNode(nodes: GraphNode[], { changed, affected }: Change) {
  const at = (n: GraphNode, p: Place) => landsOn(n, p.id, p.path)
  const hops = new Map<string, number>()
  for (const n of nodes) {
    const near = changed.some((c) => at(n, c)) ? 0 : Math.min(...affected.filter((a) => at(n, a)).map((a) => a.hops))
    if (Number.isFinite(near)) hops.set(n.id, near)
  }
  return hops
}

// The short verb on a link, by edge kind.
const VERB: Record<string, string> = { imports: 'imports', calls: 'calls', links: 'links to', uses: 'uses', handles: 'handles' }

// "Signs values and checks signatures." -> "Signs values and checks signatures": the summary's first clause.
const plainName = (summary?: string | null) => summary?.split(/[.:;]\s|—|\n/)[0].replace(/\.$/, '').trim() || null

// A tiny pixel icon per building type (the same types as the 3D city), 5×5 pixels.
const ICONS: Record<string, string[]> = {
  keep: ['1.1.1', '11111', '11111', '11.11', '11.11'],
  hall: ['.....', '..1..', '11111', '1.1.1', '11111'],
  office: ['11111', '1.1.1', '11111', '1.1.1', '11111'],
  vault: ['.....', '.111.', '11.11', '1...1', '11111'],
  windmill: ['1...1', '.1.1.', '..1..', '.111.', '.111.'],
  theatre: ['..1..', '11111', '1.1.1', '1.1.1', '11111'],
  dyeworks: ['11111', '1...1', '.....', '1.1.1', '11111'],
  yard: ['.1.1.', '11111', '.1.1.', '11111', '.1.1.'],
  library: ['11111', '1...1', '11111', '1...1', '11111'],
  skill: ['..1..', '.111.', '11111', '.111.', '..1..'],
  workshop: ['..1..', '.111.', '11111', '1.1.1', '11111'],
  house: ['..1..', '.111.', '11111', '1...1', '11.11'],
  crate: ['11111', '11.11', '1.1.1', '11.11', '11111'],
  dock: ['.....', '11111', '1.1.1', '1.1.1', '.....'],
  desk: ['.....', '11111', '1...1', '1...1', '.....'],
}
function PixelIcon({ kind, size, color, title }: { kind: string; size: number; color: string; title?: string }) {
  const rows = ICONS[kind] ?? ICONS.keep
  return (
    <svg viewBox="0 0 5 5" width={size} height={size} shapeRendering="crispEdges" className="shrink-0" role="img" aria-label={title}>
      {rows.flatMap((r, y) => [...r].map((c, x) => (c === '1' ? <rect key={`${x}${y}`} x={x} y={y} width={1} height={1} fill={color} /> : null)))}
    </svg>
  )
}

// A link of the thread: thick, with a dark outline so it reads on anything; walked in `thread` with an `impact` glow
// flowing toward the current step, not walked yet thinner in `wine`. Widths stay the same on screen at any zoom.
function ThreadEdge({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, data }: EdgeProps) {
  const [d] = getSmoothStepPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition })
  const walked = !!data?.walked, grow = data?.thick ? 1.4 : 1
  const line = (stroke: string, width: number, className?: string) => (
    <path d={d} fill="none" stroke={stroke} strokeWidth={width * grow} strokeLinecap="round" vectorEffect="non-scaling-stroke" className={className} />
  )
  return (
    <g data-thread={walked ? 'walked' : 'next'}>
      {line('var(--color-bg)', walked ? 15 : 10)}
      {line(walked ? THREAD : WINE, walked ? 11 : 6)}
      {walked && line(IMPACT, 4, 'thread-flow')}
      <path d={d} fill="none" stroke="transparent" strokeWidth={26} className="react-flow__edge-interaction" />
    </g>
  )
}
const EDGE_TYPES = { thread: ThreadEdge }

// The 2D graph, the 3D city, or the same structure as a plain list (chosen in the top bar; thread and step carry over).
export type View = '2D' | '3D' | 'List'

export default function Graph({ repoId, level, onLevel, selectedId, onSelect, thread, step, impact = null, change, versions, heat = null, mode = 'thread', as = '2D', onStep, focus = false, past, map, jump, lit, presenting, onPresent, onFrame }: {
  repoId: string; level: Level; onLevel: (l: Level) => void
  as?: View
  mode?: Mode  // picks what the 3D click does; what shows comes from thread, impact and heat
  selectedId: string | null; onSelect: (id: string) => void; thread: ThreadStep[]
  step?: number  // show only the first `step` steps of the thread; all of them when undefined
  impact?: Impact | null  // a blast radius to show
  change?: Change  // the pull request the thread runs through
  versions?: Map<string, What>  // two versions compared: file path -> what happened to it
  heat?: Hotspots | null  // commits per file to show
  onStep?: (step: number) => void  // a click on a knot
  focus?: boolean  // dim everything but the thread
  past?: ThreadStep[][]  // other questions' threads, faded (3D)
  map?: RepoMap | null  // the city's map, when the parent already has it
  jump?: { id: string; n: number } | null  // Jump to: go to this file, class or function
  lit?: string[]  // file paths to light up: what an answer was based on
  presenting?: boolean; onPresent?: () => void  // presenter mode (3D)
  onFrame?: Film['frame']  // a clip being recorded (3D)
}) {
  const [line, setLine] = useState(false)  // the pointer is on the thread: it thickens
  const [legend, setLegend] = useState(false)
  const [graph, setGraph] = useState<Arranged | null>(null)
  const [error, setError] = useState('')
  // The zoom, in steps and rounded down, so names redraw now and then rather than on every wheel tick.
  const [zoom, setZoom] = useState(1)
  const onZoom = (z: number) => setZoom(Math.min(READABLE, z) === READABLE ? 1 : 2 ** (Math.floor(Math.log2(z) * 4) / 4))
  const [flow, setFlow] = useState<ReactFlowInstance | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const reduced = useReducedMotion()
  // Hover card: shown on hover or keyboard focus; a short delay lets the pointer move from the node onto the card.
  const [hover, setHover] = useState<string | null>(null)
  const hideTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const show = (id: string | null | undefined) => { clearTimeout(hideTimer.current); if (id) setHover(id) }
  const hideSoon = () => { clearTimeout(hideTimer.current); hideTimer.current = setTimeout(() => setHover(null), 500) }  // time to reach the info box in its corner
  const nodeIdOf = (el: EventTarget) => (el as HTMLElement).closest?.('.react-flow__node')?.getAttribute('data-id')

  const marked = useMemo(() => {
    if (!graph) return null
    const marks = landmarks(graph.nodes, graph.edges)
    return { names: shortNames(graph.nodes), landmarks: marks, loners: loners(graph.nodes, level, marks) }
  }, [graph, level])
  const close = zoom >= READABLE  // every card is near enough to read

  const filesAt = useMemo(() => new Map(map?.files.map((f) => [f.path, f])), [map])
  const view = useMemo(() => {
    if (!graph || !marked) return null
    // A blast radius takes over the graph while shown; otherwise the thread (if any) does, with a pull request's blast.
    const blast = impact ? hopsByNode(graph.nodes, { changed: [impact.root], affected: impact.affected }) : change ? hopsByNode(graph.nodes, change) : null
    const changes = heat ? heat.files : null
    const busiest = changes ? Math.max(0, ...graph.nodes.map((n) => changes[n.path] ?? 0)) : 0
    const active = blast !== null || thread.length > 0 || (!!versions && graph.nodes.some((n) => versions.has(n.path)))
    const read = lit ? new Set(lit) : null
    const shown = impact ? [] : thread
    const cur = (step ?? shown.length) - 1  // the current step, 0-based: walked up to here
    // Graph node each step lands on: the thread runs between them.
    const path = shown.map((s) => graph.nodes.find((n) => onNode(s, n))?.id)
    // Hover or focus: the node and its neighbours stay lit, everything else fades.
    const near = hover ? new Set([hover, ...graph.edges.flatMap((e) => (e.source_id === hover ? [e.target_id] : e.target_id === hover ? [e.source_id] : []))]) : null
    const tagged: { n: (typeof graph.nodes)[number]; badge: string | null; color: string | null }[] = []  // on the thread or in the blast
    const dot = Math.min(H * 0.6, 8 / zoom)
    const nodes: Node[] = graph.nodes.map((n) => {
      const steps = shown.flatMap((s, i) => (onNode(s, n) ? [i + 1] : []))
      const hop = blast?.get(n.id)
      const label = n.kind === 'file' ? marked.names.get(n.id) : n.kind === 'route' ? <RouteLabel name={n.name} />
        : n.kind === 'skill' ? <><span className="mr-1 bg-lime px-1 text-[0.7em] text-bg">SKILL</span>{n.name}</> : n.name
      // Thread steps carry a knot beside the card instead of a badge; the blast radius keeps its hop badges.
      // Versions are compared by file: of a function in a changed one, only that is known.
      const what = versions?.get(n.path)
      const badge = what ? (what === 'changed' && n.kind !== 'file' ? 'file changed' : what) : hop === 0 ? 'changed' : hop !== undefined ? `+${hop}` : null
      const color = what ? `var(--color-${TINT[what]})` : steps.length ? (steps[0] - 1 <= cur ? THREAD : WINE) : hop !== undefined ? IMPACT : null
      if (badge || steps.length) tagged.push({ n, badge, color })
      const [dotColor, language] = languageDot(n.path)
      const file = n.kind === 'file' || n.kind === 'skill' ? filesAt.get(n.path) ?? { path: n.path } : null  // its category comes from /map
      const shade = changes ? heatColor(changes[n.path], busiest) : undefined
      // A plain name from the summary when there is one, the file name under it.
      const plain = n.kind === 'file' && plainName(n.summary)
      return {
        id: n.id,
        position: { x: n.x, y: n.y },
        // The layout runs top down, so links leave from the bottom and arrive at the top.
        sourcePosition: Position.Bottom,
        targetPosition: Position.Top,
        selected: n.id === selectedId,
        className: `notch ${n.id === hover ? 'card-lift' : ''}`,
        data: {
          label: (
            <span className="flex h-full items-center gap-2">
              <PixelIcon kind={file ? buildingFor(file) : 'desk'} size={Math.max(10, dot * 1.6)} color={dotColor} title={file ? buildingLabel(file) : language} />
              {close && badge && <span className="shrink-0 rounded-full px-1.5 font-semibold text-bg" style={{ background: color ?? undefined }}>{badge}</span>}
              <span className={close ? 'min-w-0 leading-tight' : 'sr-only'}>
                <span className="block truncate">{!close && badge && `${badge} `}{plain || label}</span>
                {plain && <span className="block truncate font-mono text-[11px] font-normal text-light">{fileName(n.path)}</span>}
              </span>
              {steps.length > 0 && <span className="sr-only">, step {steps.join(' and ')}</span>}
              {shade && <span className="sr-only">, changed in {changes?.[n.path]} of the latest {heat?.commits} commits</span>}
            </span>
          ),
        },
        style: {
          width: W,
          height: H,
          fontSize: FONT,
          padding: '0 10px',
          textAlign: 'left',
          ...(shade ? { background: shade } : {}),
          ...(color ? { borderColor: color, borderWidth: hop === 0 ? 3 : 2 } : {}),
          ...(!color && read?.has(n.path) ? { borderColor: SKY, borderWidth: 3 } : {}),
          ...(n.id === selectedId ? { borderColor: 'var(--color-ink)', borderWidth: 3 } : {}),
          ...((near ? !near.has(n.id) : active && !color && !read?.has(n.path)) ? { opacity: near ? 0.4 : focus && !impact ? 0.1 : 0.3 } : {}),
        },
      }
    })
    const edges: Edge[] = graph.edges.map((e) => {
      const onBlast = blast !== null && blast.has(e.source_id) && blast.has(e.target_id)
      const touching = hover !== null && (e.source_id === hover || e.target_id === hover)
      const color = onBlast ? IMPACT : touching ? HOVER : undefined
      return {
        id: `${e.source_id}->${e.target_id}`,
        source: e.source_id,
        target: e.target_id,
        type: 'smoothstep',  // right angles: calm, easy to follow
        // A short verb on each link, once the cards are near enough to read.
        ...(close ? { label: VERB[e.kind ?? ''] ?? e.kind, labelStyle: { fill: 'var(--color-light)', fontSize: 11 }, labelBgStyle: { fill: 'var(--color-bg)' }, labelBgPadding: [4, 2] as [number, number] } : {}),
        markerEnd: { type: MarkerType.ArrowClosed, color },
        // Flowing dashes run from importer (source) to imported, like the calls they stand for.
        animated: touching && !reduced,
        style: {
          ...(color ? { stroke: color, strokeWidth: 2 } : {}),
          ...((near ? !touching : active && !color) ? { opacity: focus && !impact ? 0.05 : 0.15 } : {}),
        },
        zIndex: color ? 1 : 0,
      }
    })
    // The thread itself: one thick, outlined link per pair of steps, drawn over everything.
    path.forEach((to, i) => {
      const from = path[i - 1]
      if (!i || !from || !to || from === to) return
      edges.push({ id: `thread:${i}`, source: from, target: to, type: 'thread', zIndex: 2, data: { walked: i <= cur, thick: line } })
    })
    // Knots: one per card on the thread, left of it so its name stays readable; several steps share one badge.
    const knots = [...new Set(path)].flatMap((id) => {
      const n = id ? graph.nodes.find((g) => g.id === id) : undefined
      return n ? [{ n, steps: path.flatMap((p, i) => (p === id ? [i] : [])) }] : []
    })
    // What to bring into view: the whole blast radius, or the thread / tour step being played.
    const goTo = step !== undefined && path[cur] ? [path[cur]!] : blast ? [...blast.keys()] : versions ? tagged.map((t) => t.n.id) : []
    return { nodes, edges, focus: goTo, tagged, knots, cur }
  }, [graph, marked, thread, step, impact, change, versions, heat, selectedId, hover, reduced, zoom, close, focus, line, lit, filesAt])

  // Zoomed out: names over the cards, at a fixed size on screen. What's shown right now first, then the landmarks,
  // then the folders; ones that would cover another move aside.
  const tags = useMemo(() => {
    if (!graph || !view || !marked) return []
    const byId = new Map(graph.nodes.map((n) => [n.id, n]))
    const width = (text: string) => text.length * TAG_PX * 0.62 + 12
    const on = new Map(view.tagged.map((t) => [t.n.id, t]))
    const cards = close ? [] : [...new Set([hover, selectedId, ...(heat ? [] : on.keys()), ...marked.landmarks, ...marked.loners])].flatMap((id) => {
      const n = id && byId.get(id)
      if (!n) return []
      const text = marked.names.get(n.id) ?? n.name, badge = on.get(n.id)?.badge ?? null
      return [{ id: n.id, text, badge, color: on.get(n.id)?.color ?? null, folder: false, x: n.x * zoom, y: n.y * zoom, w: width(text) + (badge ? width(badge) : 0), h: 22 }]
    })
    const folders = graph.groups.map((g) => {
      const text = width(g.name) > g.w * zoom ? fileName(g.name) : g.name  // a narrow folder: just its own name, not the way there
      return { id: `folder:${g.id}`, text, badge: null, color: null, folder: true, x: (g.x + 8) * zoom, y: (g.y + 6) * zoom, w: width(text), h: 22 }
    })
    const all = [...cards, ...folders], placed = new Map(spread(all).map((t) => [t.id, t]))
    // Folders always keep their name; a file's name over its functions gives way where it doesn't fit.
    return all.map((t) => ({ ...t, y: placed.get(t.id)!.y, moved: placed.get(t.id)!.y !== t.y })).filter((t) => !t.folder || !t.moved || level === 'file')
  }, [graph, view, marked, hover, selectedId, heat, zoom, close, level])

  // Everything in view, again when the space changes, until the reader moves the graph themselves.
  const moved = useRef(false)
  useEffect(() => {
    if (!flow || !graph || !box.current) return
    const left = Math.min(...graph.groups.map((g) => g.x)) - KNOT_ROOM, top = Math.min(...graph.groups.map((g) => g.y))
    const whole = { x: left, y: top, width: Math.max(...graph.groups.map((g) => g.x + g.w)) - left, height: Math.max(...graph.groups.map((g) => g.y + g.h)) - top }
    const observer = new ResizeObserver(() => requestAnimationFrame(() => { if (!moved.current) flow.fitBounds(whole, { padding: 0.08 }) }))  // a frame later: React Flow measures itself first
    observer.observe(box.current)
    return () => observer.disconnect()
  }, [flow, graph])

  const focusKey = view?.focus.join(',') ?? ''
  useEffect(() => {
    if (!flow || !focusKey || !graph) return
    const ids = focusKey.split(',')
    const duration = reduced ? 0 : 400
    const one = ids.length === 1 && graph.nodes.find((n) => n.id === ids[0])
    if (!one) { flow.fitView({ nodes: ids.map((id) => ({ id })), padding: 0.3, maxZoom: 1, duration }); return }  // a blast radius: all of it
    // One step: pan to it at the current zoom, unless it's already in view.
    const r = box.current?.getBoundingClientRect(), p = flow.flowToScreenPosition({ x: one.x + W / 2, y: one.y + H / 2 })
    if (r && p.x > r.left + 60 && p.x < r.right - 60 && p.y > r.top + 60 && p.y < r.bottom - 60) return
    flow.setCenter(one.x + W / 2, one.y + H / 2, { zoom: flow.getZoom(), duration })
  }, [flow, focusKey, graph, reduced])

  useEffect(() => {
    api<{ nodes: GraphNode[]; edges: GraphEdge[] }>(`/repos/${repoId}/graph?level=${level}`).then(
      (g) => setGraph(layoutGraph(g.nodes, g.edges, level)),
      (e: Error) => setError(e.message),
    )
  }, [repoId, level])  // the parent remounts this per level, so state starts fresh

  const toggle = (
    <div role="group" aria-label="Graph level" className="flex overflow-hidden border-2 border-stone">
      {(['file', 'function'] as const).map((l) => (
        <button
          key={l}
          aria-pressed={level === l}
          onClick={() => onLevel(l)}
          className={`label min-h-10 px-3 ${level === l ? 'bg-ink text-bg' : 'bg-slate text-ink hover:bg-stone'}`}
        >
          {l === 'file' ? 'Files' : 'Functions'}
        </button>
      ))}
    </div>
  )
  const tools = (
    <div className="flex flex-wrap items-center gap-2 border-b-2 border-slate px-3 py-2">
      {toggle}
      {heat && (
        <span className="flex items-center gap-1 bg-bg px-2 py-1 text-sm text-soft">
          Commits, few to many
          {HEAT.map((c) => <i key={c} aria-hidden className="inline-block size-3 border border-light" style={{ background: c }} />)}
        </span>
      )}
      {level === 'function' && view?.edges.length === 0 && (
        <span className="bg-bg px-2 py-1 text-sm text-soft">No call edges stored for this repo yet; re-index it.</span>
      )}
    </div>
  )

  const hovered = hover ? graph?.nodes.find((n) => n.id === hover) : undefined

  if (as === 'List') {
    return (
      <div className="flex h-full flex-col">
        <ListView repoId={repoId} thread={thread} step={step} impact={impact} change={change} versions={versions} heat={heat?.files ?? null} onSelect={onSelect} />
      </div>
    )
  }
  if (as === '3D') {
    return (
      <Suspense fallback={<div className="relative h-full"><Busy label="Raising the city…" overlay /></div>}>
        <Graph3D repoId={repoId} thread={thread} step={step} impact={impact} change={change} versions={versions} heat={heat} selectedId={selectedId} onSelect={onSelect} stepIn={mode !== 'blast'} onStep={onStep} focus={focus} past={past} map={map} jump={jump} lit={lit} presenting={presenting} onPresent={onPresent} onFrame={onFrame} />
      </Suspense>
    )
  }
  if (error || !view || view.nodes.length === 0) {
    return (
      <div className="flex h-full flex-col">
        {tools}
        {error ? <p role="alert" className="p-3 text-error">{error}</p>
          : view ? <p className="p-3">Nothing indexed at this level.</p>
          : <div className="relative min-h-40 flex-1"><Busy label="Loading graph…" overlay /></div>}
      </div>
    )
  }
  return (
    <div className="flex h-full flex-col">
    {tools}
    <div ref={box} className="min-h-0 flex-1">
    <ReactFlow
      nodes={view.nodes}
      edges={view.edges}
      edgeTypes={EDGE_TYPES}
      onEdgeMouseEnter={(_, e) => e.type === 'thread' && setLine(true)}
      onEdgeMouseLeave={() => setLine(false)}
      nodesDraggable={false}
      nodesConnectable={false}
      onNodeClick={(_, n) => onSelect(n.id)}
      onNodeMouseEnter={(_, n) => show(n.id)}
      onNodeMouseLeave={hideSoon}
      onFocus={(e) => show(nodeIdOf(e.target))}
      onBlur={hideSoon}
      onKeyDown={(e) => { const id = e.key === 'Enter' && nodeIdOf(e.target); if (id) onSelect(id) }}
      onInit={(f) => { setFlow(f); onZoom(f.getZoom()) }}
      onMove={(e, v) => { if (e) moved.current = true; onZoom(v.zoom) }}
      minZoom={0.04}
      maxZoom={2}
    >
      <ViewportPortal>
        {graph!.groups.map((g) => (
          <div key={g.id} aria-hidden className="pointer-events-none absolute -z-10 border-slate bg-slate/30"
            style={{ transform: `translate(${g.x}px, ${g.y}px)`, width: g.w, height: g.h, borderWidth: 2 / zoom }} />
        ))}
        {tags.map((t) => (
          <div key={t.id} aria-hidden data-tag={t.folder ? 'folder' : 'card'}
            className={`pointer-events-none absolute z-10 flex h-[22px] origin-top-left items-center gap-1 whitespace-nowrap px-1.5 font-display font-semibold ${t.folder ? 'bg-slate text-soft' : 'border border-light bg-bg text-ink'}`}
            style={{ transform: `translate(${t.x / zoom}px, ${t.y / zoom}px) scale(${1 / zoom})`, fontSize: TAG_PX, borderColor: t.color ?? undefined }}>
            {t.badge && <span className="rounded-full px-1.5 text-bg" style={{ background: t.color ?? undefined }}>{t.badge}</span>}
            {t.text}
          </div>
        ))}
        {view.knots.map(({ n, steps }) => {
          const state = (i: number) => (i < view.cur ? 'done' : i === view.cur ? 'current' : 'next')
          return (
            <div key={n.id} className="absolute z-30 flex origin-top-left items-center pr-1.5"
              style={{ transform: `translate(${n.x}px, ${n.y + H / 2}px) scale(${1 / zoom}) translate(-100%, -50%)` }}>
              {steps.length === 1
                ? <Knot at="flow" n={steps[0] + 1} step={thread[steps[0]]} summary={n.summary} state={state(steps[0])} onGo={() => onStep?.(steps[0] + 1)} />
                : <KnotGroup at="flow" steps={steps.map((i) => ({ n: i + 1, step: thread[i], state: state(i) }))} summary={n.summary} onGo={(k) => onStep?.(k)} />}
            </div>
          )
        })}
      </ViewportPortal>
      {hovered && (
        // The info box sits in a fixed corner, so it never covers a card.
        <Panel position="top-right" onMouseEnter={() => show(hovered.id)} onMouseLeave={hideSoon}>
          <HoverCard name={hovered.kind === 'file' ? marked!.names.get(hovered.id)! : hovered.name} path={hovered.path} summary={hovered.summary}
            lines={hovered.end_line - hovered.start_line + 1} onOpen={() => { setHover(null); onSelect(hovered.id) }} />
        </Panel>
      )}
      {/* Folded by default, so it never covers the cards in its corner. */}
      <Panel position="bottom-left" className="flex flex-col items-start gap-2">
        {legend && (
          <ul id="graph-legend" aria-label="Legend" className="space-y-1 border-2 border-slate bg-bg/90 px-3 py-2 text-sm text-soft">
            <li className="flex items-center gap-2"><PixelIcon kind="keep" size={12} color="var(--color-ink)" /> a code file</li>
            <li className="flex items-center gap-2"><PixelIcon kind="library" size={12} color="var(--color-ink)" /> a doc</li>
            <li className="flex items-center gap-2"><span aria-hidden className="inline-block h-0.5 w-4 bg-stone" />▸ imports or calls</li>
            <li className="flex items-center gap-2"><span aria-hidden className="inline-block h-1 w-4 bg-thread" /> the thread</li>
          </ul>
        )}
        <button className="btn min-h-11" aria-expanded={legend} aria-controls="graph-legend" onClick={() => setLegend(!legend)}>Legend</button>
      </Panel>
      <Background variant={BackgroundVariant.Dots} gap={18} size={1.5} />
      <Controls showInteractive={false} position="bottom-right" />
    </ReactFlow>
    </div>
    </div>
  )
}
