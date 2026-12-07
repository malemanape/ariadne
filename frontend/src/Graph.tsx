import { useEffect, useMemo, useState } from 'react'
import { Background, Controls, MarkerType, ReactFlow, type Edge, type Node } from '@xyflow/react'
import dagre from '@dagrejs/dagre'
import '@xyflow/react/dist/style.css'
import { api } from './api'

type GraphNode = { id: string; kind: string; name: string; path: string }
type GraphEdge = { source_id: string; target_id: string }
export type ThreadStep = { node_id: string; file_path: string }

const W = 180
const H = 36
const THREAD = 'var(--color-thread)'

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

export default function Graph({ repoId, selectedId, onSelect, thread }: {
  repoId: string; selectedId: string | null; onSelect: (id: string) => void; thread: ThreadStep[]
}) {
  const [graph, setGraph] = useState<ReturnType<typeof layout> | null>(null)
  const [error, setError] = useState('')

  const view = useMemo(() => {
    if (!graph) return null
    const active = thread.length > 0
    // Graph node each step lands on, so consecutive steps can light up the edge between them.
    const path = thread.map((s) => graph.nodes.find((n) => onNode(s, n))?.id)
    const hops = new Set(path.slice(1).map((t, i) => `${path[i]}->${t}`))
    const nodes: Node[] = graph.nodes.map((n) => {
      const steps = thread.flatMap((s, i) => (onNode(s, n) ? [i + 1] : []))
      const label = n.kind === 'file' ? n.path : n.name
      return {
        id: n.id,
        position: { x: n.x, y: n.y },
        selected: n.id === selectedId,
        data: {
          label: steps.length ? (
            <><span className="mr-1 rounded-full bg-thread px-1.5 font-semibold text-white">{steps.join('·')}</span>{label}</>
          ) : label,
        },
        style: { width: W, ...(steps.length ? { borderColor: THREAD, borderWidth: 2 } : active ? { opacity: 0.3 } : {}) },
      }
    })
    const edges: Edge[] = graph.edges.map((e) => {
      const on = hops.has(`${e.source_id}->${e.target_id}`) || hops.has(`${e.target_id}->${e.source_id}`)
      const color = on ? THREAD : undefined
      return {
        id: `${e.source_id}->${e.target_id}`,
        source: e.source_id,
        target: e.target_id,
        markerEnd: { type: MarkerType.ArrowClosed, color },
        style: on ? { stroke: THREAD, strokeWidth: 2 } : active ? { opacity: 0.15 } : undefined,
        zIndex: on ? 1 : 0,
      }
    })
    return { nodes, edges }
  }, [graph, thread, selectedId])

  useEffect(() => {
    api<{ nodes: GraphNode[]; edges: GraphEdge[] }>(`/repos/${repoId}/graph`).then(
      (g) => setGraph(layout(g.nodes, g.edges)),
      (e: Error) => setError(e.message),
    )
  }, [repoId])

  if (error) return <p role="alert" className="p-3 text-red-700">{error}</p>
  if (!view) return <p className="p-3">Loading graph…</p>
  if (view.nodes.length === 0) return <p className="p-3">No files indexed.</p>
  return (
    <ReactFlow
      nodes={view.nodes}
      edges={view.edges}
      nodesDraggable={false}
      nodesConnectable={false}
      onNodeClick={(_, n) => onSelect(n.id)}
      fitView
    >
      <Background />
      <Controls showInteractive={false} />
    </ReactFlow>
  )
}
