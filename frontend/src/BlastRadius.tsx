import { useCallback, useEffect, useState } from 'react'
import { api } from './api'
import Busy from './Busy'
import ErrorNote from './ErrorNote'
import type { Impact } from './Graph'
import { fileName } from './steps'

export type Affected = { id: string; kind: string; name: string; path: string; hops: number; via: string; reason?: string | null }
type ImpactResult = { node_id: string; max_hops: number; affected: Affected[]; truncated: boolean }
type Root = { id: string; kind: string; name: string; path: string }

// "via" is how the affected place links to the one before it, read from its side.
const VIA: Record<string, string> = { calls: 'calls it', imports: 'imports it', contains: 'contains it', handles: 'is served by it' }

// What may be affected if a file or function changes: parsed edges walked backwards (no LLM), with optional one-line
// LLM reasons on request, since those cost quota. Mounted per root (key), so a new pick starts fresh.
export default function BlastRadius({ repoId, rootId, onSelect, onShow }: {
  repoId: string; rootId: string
  onSelect: (id: string) => void; onShow: (impact: Impact | null) => void
}) {
  const [root, setRoot] = useState<Root | null>(null)
  const [result, setResult] = useState<ImpactResult | null>(null)
  const [explaining, setExplaining] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback((explain: boolean) => api<ImpactResult>(`/repos/${repoId}/nodes/${rootId}/impact${explain ? '?explain=true' : ''}`), [repoId, rootId])

  useEffect(() => {
    let gone = false
    Promise.all([api<Root>(`/repos/${repoId}/nodes/${rootId}`), load(false)]).then(([node, r]) => {
      if (gone) return
      setRoot(node)
      setResult(r)
      onShow({ root: { id: node.id, path: node.path }, affected: r.affected.map(({ id, path, hops }) => ({ id, path, hops })) })
    }, (e: Error) => { if (!gone) setError(e.message) })
    return () => { gone = true }
  }, [repoId, rootId, load, onShow])

  async function explain() {
    setExplaining(true)
    setError('')
    try {
      setResult(await load(true))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setExplaining(false)
    }
  }

  if (!root || !result) return error ? <p role="alert" className="text-sm text-error">{error}</p> : <Busy label="Finding what may be affected…" />

  const explained = result.affected.some((a) => a.reason)
  return (
    <section aria-label="Blast radius" className="space-y-3 text-sm">
      <div>
        <p className="label text-light">If this changes</p>
        <button className="link font-mono text-base break-all" onClick={() => onSelect(root.id)}>{root.kind === 'file' ? fileName(root.path) : root.name}</button>
      </div>
      <h2 className="text-base">
        {result.affected.length ? `May be affected (${result.affected.length}${result.truncated ? '+' : ''})` : 'Nothing depends on this'}
      </h2>
      <p className="text-soft">
        From imports, calls and containment, up to {result.max_hops} steps away. Static analysis can miss dynamic calls.
      </p>
      {result.affected.length > 0 && !explained && (
        <button className="btn min-h-11" onClick={explain} disabled={explaining} aria-busy={explaining}>{explaining ? 'Explaining…' : 'Explain why'}</button>
      )}
      {explaining && <Busy label="Writing why each one may break…" />}
      {error && <ErrorNote text={error} />}
      <AffectedList affected={result.affected} onSelect={onSelect} />
    </section>
  )
}

export function AffectedList({ affected, onSelect }: { affected: Affected[]; onSelect: (id: string) => void }) {
  return (
    <ul className="space-y-2">
      {affected.map((a) => (
        <li key={a.id}>
          <span className="mr-1 rounded-full bg-impact px-1.5 font-semibold text-bg">+{a.hops}</span>
          <button className="link font-mono break-all" onClick={() => onSelect(a.id)}>
            {a.kind === 'file' ? a.path : a.name}
          </button>
          <span className="text-light"> · {VIA[a.via] ?? a.via}</span>
          {a.reason && <p className="mt-0.5 pl-6 text-soft">{a.reason}</p>}
        </li>
      ))}
    </ul>
  )
}
