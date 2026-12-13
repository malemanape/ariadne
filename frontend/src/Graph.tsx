import { useEffect, useMemo, useRef, useState } from 'react'
import { Background, Controls, MarkerType, Panel, Position, ReactFlow, ViewportPortal, type Edge, type Node, type ReactFlowInstance } from '@xyflow/react'
import dagre from '@dagrejs/dagre'
import '@xyflow/react/dist/style.css'
import { api } from './api'
import Graph3D from './Graph3D'
import ListView from './ListView'
import HoverCard from './HoverCard'
import { useReducedMotion } from './useReducedMotion'

type GraphNode = { id: string; kind: string; name: string; path: string; start_line: number; end_line: number; summary?: string | null }
type GraphEdge = { source_id: string; target_id: string }
export type ThreadStep = { node_id: string; file_path: string }

const W = 180
const H = 36
const THREAD = 'var(--color-thread)'
const IMPACT = 'var(--color-impact)'
const HOVER = 'var(--color-blue)'
const HEAT = ['var(--color-heat-1)', 'var(--color-heat-2)', 'var(--color-heat-3)']

type Hotspots = { commits: number; since: string | null; until: string | null; files: Record<string, number> }

// Shade by share of the busiest file's changes: thirds, so a quiet repo still shows where work went.
function heatColor(count: number | undefined, max: number) {
  if (!count || !max) return undefined
  return HEAT[Math.min(2, Math.floor((count / max) * 3 - 1e-9))]
}

function layout(nodes: GraphNode[], edges: GraphEdge[]) {
  const g = new dagre.graphlib.Graph()
  g.setGraph({ rankdir: 'LR' })
  g.setDefaultEdgeLabel(() => ({}))
  nodes.forEach((n) => g.setNode(n.id, { width: W, height: H }))
  edges.forEach((e) => g.setEdge(e.source_id, e.target_id))
  dagre.layout(g)
  return { nodes: nodes.map((n) => ({ ...n, x: g.node(n.id).x - W / 2, y: g.node(n.id).y - H / 2 })), edges }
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

export default function Graph({ repoId, level, onLevel, selectedId, onSelect, thread, step, impact, onClearImpact, as = '2D', pixel }: {
  repoId: string; level: Level; onLevel: (l: Level) => void
  as?: View
  pixel?: number  // the 3D pixel size, 1–4 (top bar)
  selectedId: string | null; onSelect: (id: string) => void; thread: ThreadStep[]
  step?: number  // show only the first `step` steps of the thread; all of them when undefined
  impact?: Impact | null  // a blast radius to show instead of the thread
  onClearImpact?: () => void
}) {
  const [graph, setGraph] = useState<ReturnType<typeof layout> | null>(null)
  const [error, setError] = useState('')
  const [heatOn, setHeatOn] = useState(false)
  const [heat, setHeat] = useState<Hotspots | null>(null)
  const [heatError, setHeatError] = useState('')
  const [flow, setFlow] = useState<ReactFlowInstance | null>(null)
  const reduced = useReducedMotion()
  // Hover card: shown on hover or keyboard focus; a short delay lets the pointer move from the node onto the card.
  const [hover, setHover] = useState<string | null>(null)
  const hideTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const show = (id: string | null | undefined) => { clearTimeout(hideTimer.current); if (id) setHover(id) }
  const hideSoon = () => { clearTimeout(hideTimer.current); hideTimer.current = setTimeout(() => setHover(null), 200) }
  const nodeIdOf = (el: EventTarget) => (el as HTMLElement).closest?.('.react-flow__node')?.getAttribute('data-id')

  function toggleHeat() {
    setHeatOn(!heatOn)
    if (heatOn || heat) return
    setHeatError('')
    api<Hotspots>(`/repos/${repoId}/hotspots`).then(setHeat, (e: Error) => setHeatError(e.message))
  }

  const view = useMemo(() => {
    if (!graph) return null
    // A blast radius takes over the graph while shown; otherwise the thread (if any) does.
    const blast = impact ? hopsByNode(graph.nodes, impact) : null
    const changes = heatOn && heat ? heat.files : null
    const busiest = changes ? Math.max(0, ...graph.nodes.map((n) => changes[n.path] ?? 0)) : 0
    const active = blast !== null || thread.length > 0
    const lit = blast || step === undefined ? thread : thread.slice(0, step)
    const shown = blast ? [] : lit
    // Graph node each step lands on, so consecutive steps can light up the edge between them.
    const path = shown.map((s) => graph.nodes.find((n) => onNode(s, n))?.id)
    const hops = new Set(path.slice(1).map((t, i) => `${path[i]}->${t}`))
    // Hover or focus: the node and its neighbours stay lit, everything else fades.
    const near = hover ? new Set([hover, ...graph.edges.flatMap((e) => (e.source_id === hover ? [e.target_id] : e.target_id === hover ? [e.source_id] : []))]) : null
    const nodes: Node[] = graph.nodes.map((n) => {
      const steps = shown.flatMap((s, i) => (onNode(s, n) ? [i + 1] : []))
      const hop = blast?.get(n.id)
      const label = n.kind === 'file' ? n.path : n.kind === 'route' ? <RouteLabel name={n.name} />
        : n.kind === 'skill' ? <><span className="mr-1 bg-lime px-1 text-[0.7em] text-bg">SKILL</span>{n.name}</> : n.name
      const badge = steps.length ? steps.join('·') : hop === 0 ? 'changed' : hop !== undefined ? `+${hop}` : null
      const color = steps.length ? THREAD : hop !== undefined ? IMPACT : null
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
            <>
              {badge && <span className="mr-1 rounded-full px-1.5 font-semibold text-bg" style={{ background: color ?? undefined }}>{badge}</span>}
              {label}
              {shade && <span className="sr-only">, changed in {changes?.[n.path]} of the latest {heat?.commits} commits</span>}
            </>
          ),
        },
        style: {
          width: W,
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
    return { nodes, edges, focus }
  }, [graph, thread, step, impact, heatOn, heat, selectedId, hover, reduced])

  const focusKey = view?.focus.join(',') ?? ''
  useEffect(() => {
    if (!flow || !focusKey || !graph) return
    const ids = focusKey.split(',')
    const duration = reduced ? 0 : 400
    const one = ids.length === 1 && graph.nodes.find((n) => n.id === ids[0])
    // One step: pan to it at the current zoom. A blast radius: fit all of it.
    if (one) flow.setCenter(one.x + W / 2, one.y + H / 2, { zoom: flow.getZoom(), duration })
    else flow.fitView({ nodes: ids.map((id) => ({ id })), padding: 0.3, maxZoom: 1, duration })
  }, [flow, focusKey, graph, reduced])

  useEffect(() => {
    api<{ nodes: GraphNode[]; edges: GraphEdge[] }>(`/repos/${repoId}/graph?level=${level}`).then(
      (g) => setGraph(layout(g.nodes, g.edges)),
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
          className={`label px-2 py-1 ${level === l ? 'bg-ink text-bg' : 'bg-slate text-ink hover:bg-stone'}`}
        >
          {l === 'file' ? 'Files' : 'Functions'}
        </button>
      ))}
    </div>
  )
  const tools = (
    <>
      {as === '2D' && toggle}
      <button
        aria-pressed={heatOn}
        onClick={toggleHeat}
        className={`btn ${heatOn ? 'bg-ink text-bg' : ''}`}
      >
        Hotspots
      </button>
      {heatOn && (
        <span className="flex items-center gap-1 bg-bg/90 px-1 text-xs text-light">
          {heatError ? <span className="text-error">{heatError}</span> : !heat ? 'Reading commit history…' : (
            <>
              Changed in the latest {heat.commits} commits{heat.since && ` (${heat.since.slice(0, 10)} to ${heat.until?.slice(0, 10)})`}:
              {HEAT.map((c, i) => <i key={c} aria-label={['some', 'more', 'most'][i]} className="inline-block h-3 w-3 border border-light" style={{ background: c }} />)}
            </>
          )}
        </span>
      )}
      {impact && onClearImpact && (
        <button className="btn" onClick={onClearImpact}>
          Clear blast radius
        </button>
      )}
      {as === '2D' && level === 'function' && view?.edges.length === 0 && (
        <span className="text-xs text-light">No call edges stored for this repo yet; re-index it.</span>
      )}
    </>
  )

  const hovered = hover ? graph?.nodes.find((n) => n.id === hover) : undefined

  if (as === 'List') {
    return (
      <div className="flex h-full flex-col">
        <div className="flex flex-wrap items-center gap-2 border-b-2 border-stone p-2">{tools}</div>
        <ListView repoId={repoId} thread={thread} step={step} impact={impact} heat={heatOn && heat ? heat.files : null} onSelect={onSelect} />
      </div>
    )
  }
  if (as === '3D') {
    return (
      <div className="relative h-full">
        <Graph3D repoId={repoId} thread={thread} step={step} impact={impact} heat={heatOn && heat ? heat : null} onSelect={onSelect} pixel={pixel} />
        <div className="absolute left-2 top-2 flex flex-wrap items-center gap-2">{tools}</div>
      </div>
    )
  }
  if (error || !view || view.nodes.length === 0) {
    return (
      <div className="flex flex-col items-start gap-2 p-3">
        {toggle}
        {error ? <p role="alert" className="text-error">{error}</p> : <p>{view ? 'Nothing indexed at this level.' : 'Loading graph…'}</p>}
      </div>
    )
  }
  return (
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
      onInit={setFlow}
      fitView
    >
      <Panel position="top-left" className="flex flex-wrap items-center gap-2">
        {tools}
      </Panel>
      {hovered && (
        <ViewportPortal>
          <div className="absolute z-10" style={{ transform: `translate(${hovered.x}px, ${hovered.y + H + 8}px)` }}
            onMouseEnter={() => show(hovered.id)} onMouseLeave={hideSoon}>
            <HoverCard name={hovered.kind === 'file' ? hovered.path : hovered.name} summary={hovered.summary}
              lines={hovered.end_line - hovered.start_line + 1} onOpen={() => { setHover(null); onSelect(hovered.id) }} />
          </div>
        </ViewportPortal>
      )}
      <Background />
      <Controls showInteractive={false} />
    </ReactFlow>
  )
}
