import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { api } from './api'
import Graph, { type Impact, type Level } from './Graph'
import NodePanel from './NodePanel'
import ThreadPlayer from './ThreadPlayer'
import Tour, { type TourStop } from './Tour'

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

// Small, well-known Python repos: under 100 nodes each, so one embedding batch.
const EXAMPLES = ['pallets/itsdangerous', 'pallets/markupsafe', 'pallets-eco/blinker']

type Progress ={ stage: string; done?: number; total?: number; files?: number; error?: string }
const STAGES = ['fetching', 'parsing', 'embedding', 'ready']

// Fetching → Parsing → Embedding (12/155) → Ready, current stage in bold.
function Stages({ progress }: { progress: Progress | null }) {
  const current = STAGES.indexOf(progress?.stage ?? '')
  return (
    <>
      {STAGES.map((s, i) => (
        <span key={s} className={i === current ? 'font-semibold text-neutral-900' : i < current ? 'text-neutral-500' : 'text-neutral-400'}>
          {i > 0 && ' → '}
          {s[0].toUpperCase() + s.slice(1)}
          {s === 'embedding' && i === current && progress?.total ? ` (${progress.done}/${progress.total})` : ''}
          {s === 'parsing' && i <= current && progress?.files ? ` (${progress.files} files)` : ''}
        </span>
      ))}
    </>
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
  const [impact, setImpact] = useState<Impact | null>(null)  // a blast radius replaces the thread while shown

  const active = shown === null ? undefined : turns[shown]
  const thread = active?.node_ids?.length ? active.sources ?? [] : []
  // Player position, tied to the turn it was set for so switching threads starts from "all steps".
  const [play, setPlay] = useState<{ turn: number; step: number | undefined } | null>(null)
  const step = play && play.turn === shown ? play.step : undefined
  const onStep = useCallback((s: number | undefined) => setPlay(shown === null ? null : { turn: shown, step: s }), [shown])
  // A guided tour drives the graph like an answer's thread, one stop at a time.
  const [tour, setTour] = useState<{ stops: TourStop[]; step: number } | null>(null)
  const [touring, setTouring] = useState(false)
  const [tourError, setTourError] = useState('')
  const graphThread = tour ? tour.stops : thread
  const graphStep = tour ? tour.step : step

  const [progress, setProgress] = useState<Progress | null>(null)

  const busy = repo?.status === 'pending' || repo?.status === 'indexing'
  const repoId = repo?.id

  // Follow indexing over Server-Sent Events until ready / failed.
  useEffect(() => {
    if (!repoId || !busy) return
    const events = new EventSource(`/api/repos/${repoId}/events`)
    events.onmessage = (e) => {
      const p: Progress = JSON.parse(e.data)
      setProgress(p)
      if (p.stage === 'ready' || p.stage === 'failed') {
        events.close()  // else the browser reconnects when the server ends the stream
        setRepo((r) => r && { ...r, status: p.stage as Repo['status'], error: p.error ?? null })
      }
    }
    events.onerror = () => {
      if (events.readyState === EventSource.CLOSED) setRepoError('Lost the indexing progress stream; reload to retry.')
    }
    return () => events.close()
  }, [repoId, busy])

  async function index(e: FormEvent) {
    e.preventDefault()
    setRepoError('')
    setTurns([])
    setSelected(null)
    setShown(null)
    setImpact(null)
    setTour(null)
    setTourError('')
    setProgress(null)
    try {
      setRepo(await api<Repo>('/repos', { url }))
    } catch (err) {
      setRepo(null)
      setRepoError((err as Error).message)
    }
  }

  async function takeTour() {
    if (!repo) return
    setTouring(true)
    setTourError('')
    try {
      const r = await api<{ stops: TourStop[] }>(`/repos/${repo.id}/tour`)
      if (r.stops.length === 0) return setTourError('No files to tour in this repo.')
      setTour({ stops: r.stops, step: 1 })
      setShown(null)
      setImpact(null)
    } catch (err) {
      setTourError((err as Error).message)
    } finally {
      setTouring(false)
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
      setImpact(null)
      setTour(null)
      setTurns((t) => [...t, { question: q, ...res }])
    } catch (err) {
      setTurns((t) => [...t, { question: q, error: (err as Error).message }])
    } finally {
      setAsking(false)
    }
  }

  return (
    <main className="space-y-6 p-4">
      <header>
        <h1 className="text-2xl font-semibold">Ariadne</h1>
        <p className="text-neutral-600">Follow the thread through any codebase. Paste a public Python repo on GitHub, explore its graph, ask how it works.</p>
      </header>

      <div className="space-y-2">
        <form onSubmit={index} className="flex gap-2">
          <label htmlFor="url" className="sr-only">GitHub repo URL</label>
          <input
            id="url"
            className="flex-1 rounded border border-neutral-300 px-2 py-1"
            placeholder="https://github.com/owner/repo"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            required
          />
          <button className="rounded border border-neutral-300 px-3 py-1 hover:bg-neutral-100" disabled={busy}>Index</button>
        </form>
        <p className="flex flex-wrap items-center gap-2 text-sm text-neutral-600">
          Try:
          {EXAMPLES.map((e) => (
            <button
              key={e}
              type="button"
              className="rounded border border-neutral-300 px-2 font-mono text-xs hover:bg-neutral-100"
              onClick={() => setUrl(`https://github.com/${e}`)}
            >
              {e}
            </button>
          ))}
        </p>
      </div>

      {repoError && <p role="alert" className="text-red-700">{repoError}</p>}
      {repo && (
        <p role="status" className="text-sm text-neutral-600">
          {repo.url}:{' '}
          {busy ? <Stages progress={progress} /> : <strong className="text-neutral-900">{repo.status}</strong>}
          {repo.status === 'failed' && repo.error && <> ({repo.error})</>}
        </p>
      )}

      {repo?.status === 'ready' && (
        <div className="flex flex-col gap-6 md:flex-row">
        <section aria-label="Code graph" className="flex h-[70vh] overflow-hidden rounded border border-neutral-200 md:flex-3">
          <div className="min-w-0 flex-1">
            <Graph key={`${repo.id}:${level}`} repoId={repo.id} level={level} onLevel={setLevel} selectedId={selected} onSelect={setSelected} thread={graphThread} step={graphStep}
              impact={impact} onClearImpact={() => setImpact(null)} />
          </div>
          {selected && (
            <div className="w-80 shrink-0">
              <NodePanel key={selected} repoId={repo.id} repoUrl={repo.url} nodeId={selected} onSelect={setSelected} onClose={() => setSelected(null)} onImpact={setImpact} />
            </div>
          )}
        </section>
        <section className="space-y-4 md:flex-2">
          {tour ? (
            <Tour stops={tour.stops} step={tour.step} onStep={(s) => setTour({ ...tour, step: s })}
              onEnd={() => setTour(null)} onSelect={setSelected} />
          ) : (
            <div className="space-y-1">
              <button className="rounded border border-neutral-300 px-3 py-1 text-sm hover:bg-neutral-100" onClick={takeTour} disabled={touring}>
                {touring ? 'Preparing the tour…' : 'Take the tour'}
              </button>
              {tourError && <p role="alert" className="text-sm text-red-700">{tourError}</p>}
            </div>
          )}
          {turns.map((t, i) => (
            <article key={i} className="space-y-2 border-t border-neutral-200 pt-3">
              <div className="flex items-start justify-between gap-2">
                <p className="font-medium">{t.question}</p>
                {t.node_ids && t.node_ids.length > 0 && (
                  <button
                    className="shrink-0 rounded border border-neutral-300 px-2 text-xs text-neutral-600 hover:bg-neutral-100"
                    aria-pressed={shown === i}
                    onClick={() => { setShown(shown === i ? null : i); setImpact(null); setTour(null) }}
                  >
                    {shown === i ? 'Hide thread' : 'Show thread'}
                  </button>
                )}
              </div>
              {shown === i && thread.length > 1 && <ThreadPlayer total={thread.length} step={step} onStep={onStep} />}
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
