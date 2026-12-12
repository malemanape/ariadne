import { useState } from 'react'
import { api } from './api'
import type { Impact } from './Graph'

type Affected = { id: string; kind: string; name: string; path: string; hops: number; via: string; reason?: string | null }
type ImpactResult = { node_id: string; max_hops: number; affected: Affected[]; truncated: boolean }

// "via" is how the affected place links to the one before it, read from its side.
const VIA: Record<string, string> = { calls: 'calls it', imports: 'imports it', contains: 'contains it', handles: 'is served by it' }
const BTN = 'btn'

// What may be affected if this node changes: parsed edges walked backwards (no LLM), with optional
// one-line LLM reasons on request, since those cost quota.
export default function BlastRadius({ repoId, root, onSelect, onShow }: {
  repoId: string; root: { id: string; path: string }
  onSelect: (id: string) => void; onShow: (impact: Impact | null) => void
}) {
  const [result, setResult] = useState<ImpactResult | null>(null)
  const [loading, setLoading] = useState<'graph' | 'reasons' | null>(null)
  const [error, setError] = useState('')

  async function load(explain: boolean) {
    setLoading(explain ? 'reasons' : 'graph')
    setError('')
    try {
      const r = await api<ImpactResult>(`/repos/${repoId}/nodes/${root.id}/impact${explain ? '?explain=true' : ''}`)
      setResult(r)
      onShow({ root, affected: r.affected.map(({ id, path, hops }) => ({ id, path, hops })) })
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(null)
    }
  }

  function hide() {
    setResult(null)
    onShow(null)
  }

  if (!result) {
    return (
      <section className="space-y-1">
        <button className={BTN} onClick={() => load(false)} disabled={loading !== null}>
          {loading ? 'Finding…' : 'Show what may be affected'}
        </button>
        {error && <p role="alert" className="text-error">{error}</p>}
      </section>
    )
  }

  const explained = result.affected.some((a) => a.reason)
  return (
    <section aria-label="Blast radius" className="space-y-2 border-2 border-impact p-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="label text-soft">
          {result.affected.length ? `May be affected (${result.affected.length}${result.truncated ? '+' : ''})` : 'Nothing depends on this'}
        </h3>
        <div className="flex gap-1">
          {result.affected.length > 0 && !explained && (
            <button className={BTN} onClick={() => load(true)} disabled={loading !== null}>
              {loading === 'reasons' ? 'Explaining…' : 'Explain why'}
            </button>
          )}
          <button className={BTN} onClick={hide}>Hide</button>
        </div>
      </div>
      <p className="text-xs text-light">
        From imports, calls and containment, up to {result.max_hops} steps away. Static analysis can miss dynamic calls.
      </p>
      {error && <p role="alert" className="text-error">{error}</p>}
      <ul className="space-y-1 text-xs">
        {result.affected.map((a) => (
          <li key={a.id}>
            <span className="mr-1 rounded-full bg-impact px-1.5 font-semibold text-bg">+{a.hops}</span>
            <button className="link font-mono" onClick={() => onSelect(a.id)}>
              {a.kind === 'file' ? a.path : a.name}
            </button>
            <span className="text-light"> · {VIA[a.via] ?? a.via}</span>
            {a.reason && <p className="mt-0.5 pl-6 text-soft">{a.reason}</p>}
          </li>
        ))}
      </ul>
    </section>
  )
}
