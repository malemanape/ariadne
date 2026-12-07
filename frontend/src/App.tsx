import { useEffect, useState, type FormEvent } from 'react'
import { api } from './api'
import Graph from './Graph'
import NodePanel from './NodePanel'

type Repo = { id: string; url: string; status: 'pending' | 'indexing' | 'ready' | 'failed'; error: string | null }
type Source = { node_id: string; file_path: string; start_line: number }
type Turn = { question: string; answer?: string; sources?: Source[]; error?: string }

export default function App() {
  const [url, setUrl] = useState('')
  const [repo, setRepo] = useState<Repo | null>(null)
  const [repoError, setRepoError] = useState('')
  const [question, setQuestion] = useState('')
  const [turns, setTurns] = useState<Turn[]>([])
  const [asking, setAsking] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)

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
      const res = await api<{ answer: string; sources: Source[] }>(`/repos/${repo.id}/ask`, { question: q })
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
        <section aria-label="File graph" className="flex h-[70vh] overflow-hidden rounded border border-neutral-200 md:flex-3">
          <div className="min-w-0 flex-1">
            <Graph key={repo.id} repoId={repo.id} selectedId={selected} onSelect={setSelected} />
          </div>
          {selected && (
            <div className="w-80 shrink-0">
              <NodePanel key={selected} repoId={repo.id} repoUrl={repo.url} nodeId={selected} onSelect={setSelected} onClose={() => setSelected(null)} />
            </div>
          )}
        </section>
        <section className="space-y-4 md:flex-2">
          {turns.map((t, i) => (
            <article key={i} className="space-y-2 border-t pt-3">
              <p className="font-medium">{t.question}</p>
              {t.error && <p className="text-red-700">{t.error}</p>}
              {t.answer && <p className="whitespace-pre-wrap">{t.answer}</p>}
              {t.sources && t.sources.length > 0 && (
                <ol className="list-decimal pl-6 font-mono text-sm">
                  {t.sources.map((s) => (
                    <li key={s.node_id}>
                      <a className="underline" href={`${repo.url}/blob/HEAD/${s.file_path}#L${s.start_line}`} target="_blank" rel="noreferrer">
                        {s.file_path}:{s.start_line}
                      </a>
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
              placeholder="How does â€¦ work?"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
            />
            <button className="rounded border px-3 py-1" disabled={asking}>{asking ? 'Askingâ€¦' : 'Ask'}</button>
          </form>
        </section>
        </div>
      )}
    </main>
  )
}
