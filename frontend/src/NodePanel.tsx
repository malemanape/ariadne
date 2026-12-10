import { useEffect, useState } from 'react'
import { api } from './api'
import BlastRadius from './BlastRadius'
import type { Impact } from './Graph'

type Link = { id: string; kind: string; name: string; path: string; edge: string }
type NodeDetail = {
  id: string; kind: string; name: string; path: string
  start_line: number; end_line: number; code: string; out: Link[]; in: Link[]
}

// Edge kind -> [label for outgoing, label for incoming].
const LABELS: Record<string, [string, string]> = {
  imports: ['Imports', 'Imported by'], calls: ['Calls', 'Called by'], handles: ['Handled by', 'Serves routes'],
}

// Made by the LLM on first open, then cached server-side; loads after the code so the panel never waits on it.
function Summary({ repoId, nodeId }: { repoId: string; nodeId: string }) {
  const [summary, setSummary] = useState<string | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    api<{ summary: string }>(`/repos/${repoId}/nodes/${nodeId}/summary`).then((r) => setSummary(r.summary), (e: Error) => setError(e.message))
  }, [repoId, nodeId])
  if (error) return <p className="text-neutral-500">Summary unavailable: {error}</p>
  return <p className={summary ? 'text-neutral-800' : 'text-neutral-500'}>{summary ?? 'Summarizing…'}</p>
}

export default function NodePanel({ repoId, repoUrl, nodeId, onSelect, onClose, onImpact }: {
  repoId: string; repoUrl: string; nodeId: string; onSelect: (id: string) => void; onClose: () => void
  onImpact: (impact: Impact | null) => void
}) {
  const [node, setNode] = useState<NodeDetail | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    api<NodeDetail>(`/repos/${repoId}/nodes/${nodeId}`).then(setNode, (e: Error) => setError(e.message))
  }, [repoId, nodeId])

  const groups = node
    ? Object.entries(LABELS).flatMap(([edge, [outLabel, inLabel]]) => [
        [outLabel, node.out.filter((l) => l.edge === edge)] as const,
        [inLabel, node.in.filter((l) => l.edge === edge)] as const,
      ]).filter(([, links]) => links.length > 0)
    : []

  return (
    <aside aria-label="Node details" className="flex h-full flex-col gap-3 overflow-y-auto border-l border-neutral-200 bg-white p-3 text-sm">
      <div className="flex items-start justify-between gap-2">
        <h2 className="font-mono font-medium break-all">{node ? (node.kind === 'file' ? node.path : node.name) : '…'}</h2>
        <button onClick={onClose} aria-label="Close details" className="rounded px-1 text-neutral-500 hover:bg-neutral-100">✕</button>
      </div>
      {error && <p role="alert" className="text-red-700">{error}</p>}
      {node && (
        <>
          <p className="text-neutral-600">
            {node.kind} ·{' '}
            <a className="underline" href={`${repoUrl}/blob/HEAD/${node.path}#L${node.start_line}-L${node.end_line}`} target="_blank" rel="noreferrer">
              {node.path}:{node.start_line}–{node.end_line}
            </a>
          </p>
          <Summary repoId={repoId} nodeId={node.id} />
          <BlastRadius repoId={repoId} root={{ id: node.id, path: node.path }} onSelect={onSelect} onShow={onImpact} />
          <pre className="max-h-72 overflow-auto rounded border border-neutral-200 bg-neutral-50 p-2 text-xs">{node.code}</pre>
          {groups.map(([label, links]) => (
            <section key={label}>
              <h3 className="mb-1 font-medium text-neutral-700">{label} ({links.length})</h3>
              <ul className="space-y-0.5 font-mono text-xs">
                {links.map((l) => (
                  <li key={l.id}>
                    <button className="text-left underline decoration-neutral-300 hover:decoration-neutral-700" onClick={() => onSelect(l.id)}>
                      {l.kind === 'file' ? l.path : l.name}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </>
      )}
    </aside>
  )
}
