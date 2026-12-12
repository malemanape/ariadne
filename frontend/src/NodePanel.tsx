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
  if (error) return <p className="text-light">Summary unavailable: {error}</p>
  return <p className={summary ? 'text-ink' : 'text-light'}>{summary ?? 'Summarizing…'}</p>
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
    <aside aria-label="Node details" className="flex h-full flex-col gap-3 overflow-y-auto border-l-2 border-ink bg-navy p-3 text-sm">
      <div className="flex items-start justify-between gap-2">
        <h2 className="font-mono font-medium break-all">{node ? (node.kind === 'file' ? node.path : node.name) : '…'}</h2>
        <button onClick={onClose} aria-label="Close details" className="px-1 text-light hover:text-ink">✕</button>
      </div>
      {error && <p role="alert" className="text-error">{error}</p>}
      {node && (
        <>
          <p className="text-soft">
            {node.kind} ·{' '}
            <a className="underline" href={`${repoUrl}/blob/HEAD/${node.path}#L${node.start_line}-L${node.end_line}`} target="_blank" rel="noreferrer">
              {node.path}:{node.start_line}–{node.end_line}
            </a>
          </p>
          <Summary repoId={repoId} nodeId={node.id} />
          <BlastRadius repoId={repoId} root={{ id: node.id, path: node.path }} onSelect={onSelect} onShow={onImpact} />
          <pre className="max-h-72 overflow-auto border-2 border-slate bg-bg p-2 font-mono text-xs">{node.code}</pre>
          {groups.map(([label, links]) => (
            <section key={label}>
              <h3 className="mb-1 label text-soft">{label} ({links.length})</h3>
              <ul className="space-y-0.5 font-mono text-xs">
                {links.map((l) => (
                  <li key={l.id}>
                    <button className="link" onClick={() => onSelect(l.id)}>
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
