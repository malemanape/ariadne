import { useEffect, useState } from 'react'
import { api } from './api'
import Busy from './Busy'
import ErrorNote from './ErrorNote'
import type { ThreadStep } from './Graph'
import { fileName } from './steps'

export type Source = ThreadStep & { start_line: number; end_line?: number }  // a step with the lines it cites
type Link = { id: string; kind: string; name: string; path: string; edge: string }
export type NodeDetail = {
  id: string; kind: string; name: string; path: string
  start_line: number; end_line: number; code: string; out: Link[]; in: Link[]
}

// Edge kind -> [label for outgoing, label for incoming].
const LABELS: Record<string, [string, string]> = {
  imports: ['Imports', 'Imported by'], calls: ['Calls', 'Called by'], handles: ['Handled by', 'Serves routes'],
  contains: ['Contains', 'Inside'], links: ['Links to', 'Linked from'], embeds: ['Embeds', 'Embedded in'],
  mentions: ['Mentions', 'Mentioned in'], uses: ['Uses', 'Used by skill'],
}

// Made by the LLM on first open, then cached server-side; loads after the code so the panel never waits on it.
function Summary({ repoId, nodeId }: { repoId: string; nodeId: string }) {
  const [summary, setSummary] = useState<string | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    api<{ summary: string }>(`/repos/${repoId}/nodes/${nodeId}/summary`).then((r) => setSummary(r.summary), (e: Error) => setError(e.message))
  }, [repoId, nodeId])
  if (error) return <ErrorNote text={`No summary yet. ${error}`} />
  return summary ? <p className="text-ink">{summary}</p> : <Busy label="Summarizing…" />
}

// Lines the thread cites inside this node: its own steps (all of it), or the steps that fall in this file.
// A step that is this whole file says nothing about which lines matter, so it lights none.
function citedLines(node: NodeDetail, thread: Source[]) {
  const lit = new Set<number>()
  for (const s of thread) {
    const own = s.node_id === node.id
    if (own && node.kind === 'file') continue
    if (!own && !(node.kind === 'file' && s.file_path === node.path)) continue
    const [from, to] = own ? [node.start_line, node.end_line] : [s.start_line, s.end_line ?? s.start_line]
    for (let l = from; l <= to; l++) lit.add(l)
  }
  return lit
}

export default function NodePanel({ repoId, repoUrl, nodeId, title, onSelect, onClose, onImpact, onLoaded, thread = [], onPlay }: {
  repoId: string; repoUrl: string; nodeId: string; onSelect: (id: string) => void; onClose: () => void
  title?: string  // the name already known (a step, the repo map), shown while the code loads
  onImpact: (id: string) => void  // show what may be affected if this changes
  onLoaded?: (node: NodeDetail) => void  // the code is here; keep it the same between renders
  thread?: Source[]  // the answer or tour shown, to highlight cited lines
  onPlay?: () => void  // play the answer's thread from the start
}) {
  const [node, setNode] = useState<NodeDetail | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let open = true  // a slow reply for code closed since must not replace what is open now
    api<NodeDetail>(`/repos/${repoId}/nodes/${nodeId}`).then((n) => {
      if (!open) return
      setNode(n)
      onLoaded?.(n)
    }, (e: Error) => setError(e.message))
    return () => { open = false }
  }, [repoId, nodeId, onLoaded])

  const groups = node
    ? Object.entries(LABELS).flatMap(([edge, [outLabel, inLabel]]) => [
        [outLabel, node.out.filter((l) => l.edge === edge)] as const,
        [inLabel, node.in.filter((l) => l.edge === edge)] as const,
      ]).filter(([, links]) => links.length > 0)
    : []

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4 text-sm">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="label text-light">{node?.kind ?? 'Code'}</p>
          <h2 className="font-mono text-base break-all">{node ? (node.kind === 'file' ? fileName(node.path) : node.name) : title ?? 'Reading…'}</h2>
        </div>
        <button onClick={onClose} className="btn shrink-0">Back</button>
      </div>
      {onPlay && <button className="btn-primary self-start" onClick={onPlay}>Play the thread</button>}
      {error && <p role="alert" className="text-error">{error}</p>}
      {!node && !error && <Busy label="Reading the code…" />}
      {node && (
        <>
          <p>
            <a className="font-mono break-all text-soft underline" href={`${repoUrl}/blob/HEAD/${node.path}#L${node.start_line}-L${node.end_line}`} target="_blank" rel="noreferrer">
              {node.path}:{node.start_line}–{node.end_line}
            </a>
          </p>
          <Summary repoId={repoId} nodeId={node.id} />
          <button className="btn min-h-11 self-start" onClick={() => onImpact(node.id)}>Show what may be affected</button>
          <Code node={node} cited={citedLines(node, thread)} />
          {groups.map(([label, links]) => (
            <section key={label}>
              <h3 className="mb-1 label text-soft">{label} ({links.length})</h3>
              <ul className="space-y-1 font-mono">
                {links.map((l) => (
                  <li key={l.id}>
                    <button className="link break-all" onClick={() => onSelect(l.id)}>
                      {l.kind === 'file' ? l.path : l.name}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </>
      )}
    </div>
  )
}

// Line-numbered code; cited lines get a plum background and a thread-coloured left bar.
function Code({ node, cited }: { node: NodeDetail; cited: Set<number> }) {
  return (
    <pre aria-label={`Code, ${cited.size} cited lines highlighted`} className="max-h-[55vh] shrink-0 overflow-auto border-2 border-slate bg-bg py-2 font-mono text-sm">
      {node.code.split('\n').map((text, i) => {
        const n = node.start_line + i
        const lit = cited.has(n)
        return (
          <div key={n} data-cited={lit || undefined} className={`flex border-l-4 pr-2 ${lit ? 'border-thread bg-plum' : 'border-transparent'}`}>
            <span className="w-10 shrink-0 pr-2 text-right text-light select-none">{n}</span>
            <span>{text || ' '}</span>
          </div>
        )
      })}
    </pre>
  )
}
