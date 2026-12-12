import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { api } from './api'
import Graph, { type Impact, type Level } from './Graph'
import NodePanel from './NodePanel'
import ThreadPlayer from './ThreadPlayer'
import Tour, { type TourStop } from './Tour'
import { Indexing, Problem, Start, type Progress } from './Screens'

type Repo = { id: string; url: string; status: 'pending' | 'indexing' | 'ready' | 'failed'; error: string | null }
type Source = { node_id: string; file_path: string; start_line: number; end_line?: number }
type Turn = { question: string; answer?: string; sources?: Source[]; node_ids?: string[]; error?: string }

// "[2]" / "[1, 3]" in an answer -> accent badges matching the numbered steps on the graph.
function Answer({ text }: { text: string }) {
  return (
    <p className="whitespace-pre-wrap">
      {text.split(/(\[\d+(?:,\s*\d+)*\])/).map((part, i) =>
        i % 2 ? <span key={i} className="mx-0.5 rounded-full bg-thread px-1.5 text-xs font-semibold text-bg">{part.slice(1, -1)}</span> : part,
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
  const [threeD, setThreeD] = useState(false)  // lives here so the top bar can switch views without losing the step
  const [pixel, setPixel] = useState(2)  // 3D: screen pixels per rendered pixel
  const [shown, setShown] = useState<number | null>(null)  // turn whose thread is on the graph
  const [impact, setImpact] = useState<Impact | null>(null)  // a blast radius replaces the thread while shown

  const active = shown === null ? undefined : turns[shown]
  const thread = active?.node_ids?.length ? active.sources ?? [] : []
  // Player position, tied to the turn it was set for so switching threads starts from "all steps".
  const [play, setPlay] = useState<{ turn: number; step: number | undefined } | null>(null)
  const step = play && play.turn === shown ? play.step : undefined
  // "Play the thread" in the code panel: remount the player already playing (cleared when the thread changes).
  const [autoplay, setAutoplay] = useState(0)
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

  async function build(target: string) {
    setUrl(target)
    setRepoError('')
    setTurns([])
    setSelected(null)
    setShown(null)
    setImpact(null)
    setTour(null)
    setTourError('')
    setProgress(null)
    try {
      setRepo(await api<Repo>('/repos', { url: target }))
    } catch (err) {
      setRepo(null)
      setRepoError((err as Error).message)
    }
  }

  // Back to the start screen; the link stays in the field to edit.
  function reset() {
    setRepo(null)
    setRepoError('')
    setProgress(null)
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
      setAutoplay(0)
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
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h1 className="font-pixel text-2xl font-normal">Ariadne</h1>
        {repo && <span className="border-2 border-stone bg-slate px-2 font-mono text-xs">{repo.url.replace('https://github.com/', '')}</span>}
        {repo?.status === 'ready' && (
          <div role="group" aria-label="View" className="flex border-2 border-stone">
            {([[false, '2D'], [true, '3D']] as const).map(([on, name]) => (
              <button key={name} aria-pressed={threeD === on} onClick={() => setThreeD(on)}
                className={`label min-h-11 px-3 ${threeD === on ? 'bg-ink text-bg' : 'bg-slate text-ink hover:bg-stone'}`}>
                {name}
              </button>
            ))}
          </div>
        )}
        {repo?.status === 'ready' && threeD && (
          <div role="group" aria-label="Pixel size" className="flex items-center border-2 border-stone">
            <span className="label px-2 text-light" aria-hidden>Pixel</span>
            {[1, 2, 3, 4].map((p) => (
              <button key={p} aria-pressed={pixel === p} aria-label={`Pixel size ${p}`} onClick={() => setPixel(p)}
                className={`label min-h-11 min-w-11 ${pixel === p ? 'bg-ink text-bg' : 'bg-slate text-ink hover:bg-stone'}`}>
                {p}
              </button>
            ))}
          </div>
        )}
        {(repo || repoError) && <button className="btn" onClick={reset}>New repo</button>}
      </header>

      {!repo && !repoError && <Start url={url} onUrl={setUrl} onBuild={build} />}
      {(repoError || repo?.status === 'failed') && (
        <Problem error={repoError || repo?.error || 'Indexing failed.'} onRetry={reset} onExample={build} />
      )}
      {busy && <Indexing repo={repo.url} progress={progress} />}

      {repo?.status === 'ready' && (
        <div className="flex flex-col gap-6 md:flex-row">
        <section aria-label="Code graph" className="flex h-[70vh] overflow-hidden panel md:flex-3">
          <div className="min-w-0 flex-1">
            <Graph key={`${repo.id}:${level}`} repoId={repo.id} level={level} onLevel={setLevel} selectedId={selected} onSelect={setSelected} thread={graphThread} step={graphStep}
              impact={impact} onClearImpact={() => setImpact(null)} threeD={threeD} pixel={pixel} />
          </div>
          {selected && (
            <div className="w-80 shrink-0">
              <NodePanel key={selected} repoId={repo.id} repoUrl={repo.url} nodeId={selected} onSelect={setSelected} onClose={() => setSelected(null)} onImpact={setImpact}
                thread={graphThread} onPlay={!tour && thread.length > 1 ? () => { onStep(1); setAutoplay((n) => n + 1) } : undefined} />
            </div>
          )}
        </section>
        <section className="space-y-4 md:flex-2">
          {tour ? (
            <Tour stops={tour.stops} step={tour.step} onStep={(s) => setTour({ ...tour, step: s })}
              onEnd={() => setTour(null)} onSelect={setSelected} />
          ) : (
            <div className="space-y-1">
              <button className="btn" onClick={takeTour} disabled={touring}>
                {touring ? 'Preparing the tour…' : 'Take the tour'}
              </button>
              {tourError && <p role="alert" className="text-sm text-error">{tourError}</p>}
            </div>
          )}
          {turns.map((t, i) => (
            <article key={i} className="space-y-2 border-t-2 border-slate pt-3">
              <div className="flex items-start justify-between gap-2">
                <p className="font-medium">{t.question}</p>
                {t.node_ids && t.node_ids.length > 0 && (
                  <button
                    className="btn shrink-0"
                    aria-pressed={shown === i}
                    onClick={() => { setShown(shown === i ? null : i); setImpact(null); setTour(null); setAutoplay(0) }}
                  >
                    {shown === i ? 'Hide thread' : 'Show thread'}
                  </button>
                )}
              </div>
              {shown === i && thread.length > 1 && <ThreadPlayer key={autoplay} autoplay={autoplay > 0} total={thread.length} step={step} onStep={onStep} />}
              {t.error && <p className="text-error">{t.error}</p>}
              {t.answer && <Answer text={t.answer} />}
              {t.sources && t.sources.length > 0 && (
                <ol className="list-decimal pl-6 font-mono text-sm">
                  {t.sources.map((s) => (
                    <li key={s.node_id}>
                      <button className="link" onClick={() => setSelected(s.node_id)}>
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
              className="field flex-1"
              placeholder="How does … work?"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
            />
            <button className="btn-primary" disabled={asking}>{asking ? 'Asking…' : 'Ask'}</button>
          </form>
        </section>
        </div>
      )}
    </main>
  )
}
