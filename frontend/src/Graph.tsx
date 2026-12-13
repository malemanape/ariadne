import { useEffect, useMemo, useRef, useState } from 'react'
import { Background, Controls, MarkerType, Position, ReactFlow, ViewportPortal, type Edge, type Node, type ReactFlowInstance } from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { api } from './api'
import { H, landmarks, languageDot, layoutGraph, shortNames, spread, W, type Arranged, type GraphEdge, type GraphNode } from './arrange'
import Graph3D from './Graph3D'
import ListView from './ListView'
import HoverCard from './HoverCard'
import { fileName } from './steps'
import { useReducedMotion } from './useReducedMotion'

// `kind` and `name`: what the step is, for an answer's steps (a tour's stops are files).
export type ThreadStep = { node_id: string; file_path: string; kind?: string; name?: string }
export type Mode = 'thread' | 'hotspots' | 'blast'

const FONT = 14  // a card's name, at zoom 1
const MIN_PX = 12  // no name is ever drawn smaller; below that, only the ones that matter show, over the cards
const TAG_PX = 13
const READABLE = MIN_PX / FONT
const THREAD = 'var(--color-thread)'
const IMPACT = 'var(--color-impact)'
const HOVER = 'var(--color-blue)'
const HEAT = ['var(--color-heat-1)', 'var(--color-heat-2)', 'var(--color-heat-3)']

export type Hotspots = { commits: number; since: string | null; until: string | null; files: Record<string, number> }

// Shade by share of the busiest file's changes: thirds, so a quiet repo still shows where work went.
function heatColor(count: number | undefined, max: number) {
  if (!count || !max) return undefined
  return HEAT[Math.min(2, Math.floor((count / max) * 3 - 1e-9))]
}

// A thread step lands on its own node, or on its file when the graph shows files only.
const onNode = (s: ThreadStep, n: GraphNode) => s.node_id === n.id || (n.kind === 'file' && s.file_path === n.path)

export type Level = 'file' | 'function'

// "GET /users" -> a method chip and the path, so routes stand out among functions.
export function RouteLabel({ name }: { name: string }) {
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

// Nearest hop per graph node (0 = the changed node). Like the thread, an affected function lands on its file
// when the graph shows files only.
function hopsByNode(nodes: GraphNode[], impact: Impact) {
  const at = (n: GraphNode, p: Place) => p.id === n.id || (n.kind === 'file' && p.path === n.path)
  const hops = new Map<string, number>()
  for (const n of nodes) {
    const near = at(n, impact.root) ? 0 : Math.min(...impact.affected.filter((a) => at(n, a)).map((a) => a.hops))
    if (Number.isFinite(near)) hops.set(n.id, near)
  }
  return hops
}

// The 2D graph, the 3D city, or the same structure as a plain list (chosen in the top bar; thread and step carry over).
export type View = '2D' | '3D' | 'List'

export default function Graph({ repoId, level, onLevel, selectedId, onSelect, thread, step, impact = null, heat = null, mode = 'thread', as = '2D' }: {
  repoId: string; level: Level; onLevel: (l: Level) => void
  as?: View
  mode?: Mode  // picks what the 3D click does; what shows comes from thread, impact and heat
  selectedId: string | null; onSelect: (id: string) => void; thread: ThreadStep[]
  step?: number  // show only the first `step` steps of the thread; all of them when undefined
  impact?: Impact | null  // a blast radius to show
  heat?: Hotspots | null  // commits per file to show
}) {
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
  const hideSoon = () => { clearTimeout(hideTimer.current); hideTimer.current = setTimeout(() => setHover(null), 200) }
  const nodeIdOf = (el: EventTarget) => (el as HTMLElement).closest?.('.react-flow__node')?.getAttribute('data-id')

  const marked = useMemo(() => (graph ? { names: shortNames(graph.nodes), landmarks: landmarks(graph.nodes, graph.edges) } : null), [graph])
  const close = zoom >= READABLE  // every card is near enough to read

  const view = useMemo(() => {
    if (!graph || !marked) return null
    // A blast radius takes over the graph while shown; otherwise the thread (if any) does.
    const blast = impact ? hopsByNode(graph.nodes, impact) : null
    const changes = heat ? heat.files : null
    const busiest = changes ? Math.max(0, ...graph.nodes.map((n) => changes[n.path] ?? 0)) : 0
    const active = blast !== null || thread.length > 0
    const lit = blast || step === undefined ? thread : thread.slice(0, step)
    const shown = blast ? [] : lit
    // Graph node each step lands on, so consecutive steps can light up the edge between them.
    const path = shown.map((s) => graph.nodes.find((n) => onNode(s, n))?.id)
    const hops = new Set(path.slice(1).map((t, i) => `${path[i]}->${t}`))
    // Hover or focus: the node and its neighbours stay lit, everything else fades.
    const near = hover ? new Set([hover, ...graph.edges.flatMap((e) => (e.source_id === hover ? [e.target_id] : e.target_id === hover ? [e.source_id] : []))]) : null
    const tagged: { n: (typeof graph.nodes)[number]; badge: string | null; color: string | null }[] = []  // on the thread or in the blast
    const dot = Math.min(H * 0.6, 8 / zoom)
    const nodes: Node[] = graph.nodes.map((n) => {
      const steps = shown.flatMap((s, i) => (onNode(s, n) ? [i + 1] : []))
      const hop = blast?.get(n.id)
      const label = n.kind === 'file' ? marked.names.get(n.id) : n.kind === 'route' ? <RouteLabel name={n.name} />
        : n.kind === 'skill' ? <><span className="mr-1 bg-lime px-1 text-[0.7em] text-bg">SKILL</span>{n.name}</> : n.name
      const badge = steps.length ? steps.join('·') : hop === 0 ? 'changed' : hop !== undefined ? `+${hop}` : null
      const color = steps.length ? THREAD : hop !== undefined ? IMPACT : null
      if (badge) tagged.push({ n, badge, color })
      const [dotColor, language] = languageDot(n.path)
      const shade = changes ? heatColor(changes[n.path], busiest) : undefined
      return {
        id: n.id,
        position: { x: n.x, y: n.y },
        // The layout runs left to right, so edges leave from the right side and arrive on the left.
        sourcePosition: Position.Right,
        targetPosition: Position.Left,
        selected: n.id === selectedId,
        className: n.id === hover && !reduced ? 'pulse-soft' : undefined,
        data: {
          label: (
            <span className="flex h-full items-center gap-1.5">
              <i aria-hidden title={language} className="shrink-0 rounded-full" style={{ width: dot, height: dot, background: dotColor }} />
              {close && badge && <span className="shrink-0 rounded-full px-1.5 font-semibold text-bg" style={{ background: color ?? undefined }}>{badge}</span>}
              <span className={close ? 'truncate' : 'sr-only'}>{!close && badge && `${badge} `}{label}</span>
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
          ...((near ? !near.has(n.id) : active && !color) ? { opacity: 0.3 } : {}),
        },
      }
    })
    const edges: Edge[] = graph.edges.map((e) => {
      const onThread = hops.has(`${e.source_id}->${e.target_id}`) || hops.has(`${e.target_id}->${e.source_id}`)
      const onBlast = blast !== null && blast.has(e.source_id) && blast.has(e.target_id)
      const touching = hover !== null && (e.source_id === hover || e.target_id === hover)
      const color = onThread ? THREAD : onBlast ? IMPACT : touching ? HOVER : undefined
      return {
        id: `${e.source_id}->${e.target_id}`,
        source: e.source_id,
        target: e.target_id,
        markerEnd: { type: MarkerType.ArrowClosed, color },
        // Flowing dashes run from importer (source) to imported, like the calls they stand for.
        animated: touching && !reduced,
        style: {
          ...(color ? { stroke: color, strokeWidth: onThread ? 4 : 2 } : {}),
          ...((near ? !touching : active && !color) ? { opacity: 0.15 } : {}),
        },
        zIndex: color ? 1 : 0,
      }
    })
    // What to bring into view: the whole blast radius, or the thread / tour step being played.
    const focus = blast ? [...blast.keys()] : step !== undefined ? path.slice(-1).filter((id): id is string => !!id) : []
    return { nodes, edges, focus, tagged }
  }, [graph, marked, thread, step, impact, heat, selectedId, hover, reduced, zoom, close])

  // Zoomed out: names over the cards, at a fixed size on screen. What's shown right now first, then the landmarks,
  // then the folders; ones that would cover another move aside.
  const tags = useMemo(() => {
    if (!graph || !view || !marked) return []
    const byId = new Map(graph.nodes.map((n) => [n.id, n]))
    const width = (text: string) => text.length * TAG_PX * 0.62 + 12
    const on = new Map(view.tagged.map((t) => [t.n.id, t]))
    const cards = close ? [] : [...new Set([hover, selectedId, ...(heat ? [] : on.keys()), ...marked.landmarks])].flatMap((id) => {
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
    const left = Math.min(...graph.groups.map((g) => g.x)), top = Math.min(...graph.groups.map((g) => g.y))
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
        <span className="flex items-center gap-1 bg-bg px-2 py-1 text-[13px] text-soft">
          Commits, few to many
          {HEAT.map((c) => <i key={c} aria-hidden className="inline-block size-3 border border-light" style={{ background: c }} />)}
        </span>
      )}
      {level === 'function' && view?.edges.length === 0 && (
        <span className="bg-bg px-2 py-1 text-[13px] text-soft">No call edges stored for this repo yet; re-index it.</span>
      )}
    </div>
  )

  const hovered = hover ? graph?.nodes.find((n) => n.id === hover) : undefined

  if (as === 'List') {
    return (
      <div className="flex h-full flex-col">
        <ListView repoId={repoId} thread={thread} step={step} impact={impact} heat={heat?.files ?? null} onSelect={onSelect} />
      </div>
    )
  }
  if (as === '3D') return <Graph3D repoId={repoId} thread={thread} step={step} impact={impact} heat={heat} selectedId={selectedId} onSelect={onSelect} stepIn={mode !== 'blast'} />
  if (error || !view || view.nodes.length === 0) {
    return (
      <div>
        {tools}
        {error ? <p role="alert" className="p-3 text-error">{error}</p> : <p className="p-3">{view ? 'Nothing indexed at this level.' : 'Loading graph…'}</p>}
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
      </ViewportPortal>
      {hovered && (
        <ViewportPortal>
          <div className="absolute z-20 origin-top-left" style={{ transform: `translate(${hovered.x}px, ${hovered.y + H + 8 / zoom}px) scale(${1 / zoom})` }}
            onMouseEnter={() => show(hovered.id)} onMouseLeave={hideSoon}>
            <HoverCard name={hovered.kind === 'file' ? marked!.names.get(hovered.id)! : hovered.name} path={hovered.path} summary={hovered.summary}
              lines={hovered.end_line - hovered.start_line + 1} onOpen={() => { setHover(null); onSelect(hovered.id) }} />
          </div>
        </ViewportPortal>
      )}
      <Background />
      <Controls showInteractive={false} position="top-right" />
    </ReactFlow>
    </div>
    </div>
  )
}
