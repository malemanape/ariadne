import { useEffect, useState, type FormEvent } from 'react'
import { api } from './api'
import Graph, { type Level } from './Graph'
import NodePanel from './NodePanel'

type Repo = { id: string; url: string; status: 'pending' | 'indexing' | 'ready' | 'failed'; error: string | null }
type Source = { node_id: string; file_path: string; start_line: number }
type Turn = { question: string; answer?: string; sources?: Source[]; node_ids?: string[]; error?: string }

// "[2]" / "[1, 3]" in an answer -> accent badges matching the numbered steps on the graph.
function Answer({ text }: { text: string }) {
  return (
    <p className="whitespace-pre-wrap">
      {text.split(/(\[\d+(?:,\s*\d+)*\])/).map((part, i) =>
        i % 2 ? <span key={i} className="mx-0.5 rounded-full bg-thread px-1.5 text-xs font-semibold text-white">{part.slice(1, -1)}</span> : part,
      )}
    </p>
  )
}

export default function App() {
  const [url, setUrl] = useState('')
  const [repo, setRepo] = useState<Repo | null>(null)
  const [repoError, setRepoError] = useState('')
  const [question, setQuestion] = useState('')
  const [turns, setTurns] = useState<Turn[]>([])
  const [asking, setAsking] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)
  const [level, setLevel] = useState<Level>('file')
  const [shown, setShown] = useState<number | null>(null)  // turn whose thread is on the graph

  const active = shown === null ? undefined : turns[shown]
  const thread = active?.node_ids?.length ? active.sources ?? [] : []

  const busy = repo?.status === 'pending' || repo?.status === 'indexing'

  // Poll while indexing.
  useEffect(() => {
    if (!repo || !busy) return
    const timer = setTimeout(() => {
      api<Repo>(`/repos/${repo.id}`).then(setRepo, (e: Error) => setRepoError(e.message))
    }, 2000)
    return () => clearTimeout(timer)
  }, [repo, busy])

  async function index(e: FormEvent) {
    e.preventDefault()
    setRepoError('')
    setTurns([])
    setSelected(null)
    setShown(null)
    try {
      setRepo(await api<Repo>('/repos', { url }))
    } catch (err) {
      setRepo(null)
      setRepoError((err as Error).message)
    }
  }

  async function ask(e: FormEvent) {
    e.preventDefault()
    if (!repo || !question.trim()) return
    const q = question
    setQuestion('')
    setAsking(true)
    try {
      const res = await api<{ answer: string; sources: Source[]; node_ids: string[] }>(`/repos/${repo.id}/ask`, { question: q })
      setShown(turns.length)
      setTurns((t) => [...t, { question: q, ...res }])
    } catch (err) {
      setTurns((t) => [...t, { question: q, error: (err as Error).message }])
    } finally {
      setAsking(false)
    }
  }

  return (
    <main className="space-y-6 p-4">
      <h1 className="text-2xl font-semibold">Ariadne</h1>

      <form onSubmit={index} className="flex gap-2">
        <label htmlFor="url" className="sr-only">GitHub repo URL</label>
        <input
          id="url"
          className="flex-1 rounded border px-2 py-1"
          placeholder="https://github.com/owner/repo"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          required
        />
        <button className="rounded border px-3 py-1" disabled={busy}>Index</button>
      </form>

      {repoError && <p role="alert" className="text-red-700">{repoError}</p>}
      {repo && (
        <p role="status">
          {repo.url}: <strong>{repo.status}</strong>
          {repo.status === 'failed' && repo.error && <> ({repo.error})</>}
        </p>
      )}

      {repo?.status === 'ready' && (
        <div className="flex flex-col gap-6 md:flex-row">
        <section aria-label="Code graph" className="flex h-[70vh] overflow-hidden rounded border border-neutral-200 md:flex-3">
          <div className="min-w-0 flex-1">
            <Graph key={`${repo.id}:${level}`} repoId={repo.id} level={level} onLevel={setLevel} selectedId={selected} onSelect={setSelected} thread={thread} />
          </div>
          {selected && (
            <div className="w-80 shrink-0">
              <NodePanel key={selected} repoId={repo.id} repoUrl={repo.url} nodeId={selected} onSelect={setSelected} onClose={() => setSelected(null)} />
            </div>
          )}
        </section>
        <section className="space-y-4 md:flex-2">
          {turns.map((t, i) => (
            <article key={i} className="space-y-2 border-t border-neutral-200 pt-3">
              <div className="flex items-start justify-between gap-2">
                <p className="font-medium">{t.question}</p>
                {t.node_ids && t.node_ids.length > 0 && (
                  <button
                    className="shrink-0 rounded border border-neutral-300 px-2 text-xs text-neutral-600 hover:bg-neutral-100"
                    aria-pressed={shown === i}
                    onClick={() => setShown(shown === i ? null : i)}
                  >
                    {shown === i ? 'Hide thread' : 'Show thread'}
                  </button>
                )}
              </div>
              {t.error && <p className="text-red-700">{t.error}</p>}
              {t.answer && <Answer text={t.answer} />}
              {t.sources && t.sources.length > 0 && (
                <ol className="list-decimal pl-6 font-mono text-sm">
                  {t.sources.map((s) => (
                    <li key={s.node_id}>
                      <button className="text-left underline decoration-neutral-300 hover:decoration-neutral-700" onClick={() => setSelected(s.node_id)}>
                        {s.file_path}:{s.start_line}
                      </button>
                    </li>
                  ))}
                </ol>
              )}
            </article>
          ))}
          <form onSubmit={ask} className="flex gap-2">
            <label htmlFor="q" className="sr-only">Question</label>
            <input
              id="q"
              className="flex-1 rounded border px-2 py-1"
              placeholder="How does … work?"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
            />
            <button className="rounded border px-3 py-1" disabled={asking}>{asking ? 'Asking…' : 'Ask'}</button>
          </form>
        </section>
        </div>
      )}
    </main>
  )
}
