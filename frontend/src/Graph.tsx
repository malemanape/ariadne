import { useEffect, useState } from 'react'
import { Background, Controls, MarkerType, ReactFlow, type Edge, type Node } from '@xyflow/react'
import dagre from '@dagrejs/dagre'
import '@xyflow/react/dist/style.css'
import { api } from './api'

type GraphNode = { id: string; path: string }
type GraphEdge = { source_id: string; target_id: string }

const W = 180
const H = 36

function layout(nodes: GraphNode[], edges: GraphEdge[]): { nodes: Node[]; edges: Edge[] } {
  const g = new dagre.graphlib.Graph()
  g.setGraph({ rankdir: 'LR' })
  g.setDefaultEdgeLabel(() => ({}))
  nodes.forEach((n) => g.setNode(n.id, { width: W, height: H }))
  edges.forEach((e) => g.setEdge(e.source_id, e.target_id))
  dagre.layout(g)
  return {
    nodes: nodes.map((n) => {
      const { x, y } = g.node(n.id)
      return { id: n.id, position: { x: x - W / 2, y: y - H / 2 }, data: { label: n.path }, style: { width: W } }
    }),
    edges: edges.map((e) => ({
      id: `${e.source_id}->${e.target_id}`,
      source: e.source_id,
      target: e.target_id,
      markerEnd: { type: MarkerType.ArrowClosed },
    })),
  }
}

export default function Graph({ repoId }: { repoId: string }) {
  const [graph, setGraph] = useState<{ nodes: Node[]; edges: Edge[] } | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    api<{ nodes: GraphNode[]; edges: GraphEdge[] }>(`/repos/${repoId}/graph`).then(
      (g) => setGraph(layout(g.nodes, g.edges)),
      (e: Error) => setError(e.message),
    )
  }, [repoId])

  if (error) return <p role="alert" className="text-red-700">{error}</p>
  if (!graph) return <p>Loading graph…</p>
  if (graph.nodes.length === 0) return <p>No files indexed.</p>
  return (
    <ReactFlow nodes={graph.nodes} edges={graph.edges} nodesDraggable={false} nodesConnectable={false} fitView>
      <Background />
      <Controls showInteractive={false} />
    </ReactFlow>
  )
}
