import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { api, askStream, repoName, repoOf } from './api'
import Answer from './Answer'
import AnswerStats, { type Stats } from './AnswerStats'
import BlastRadius from './BlastRadius'
import Busy from './Busy'
import { marksOf, type Compared } from './compared'
import CopyLink from './CopyLink'
import ErrorNote from './ErrorNote'
import { canRecord, download, filmThread, threadPicture, type Film, type Thread } from './exportThread'
import KeyDialog from './KeyDialog'
import Menu from './Menu'
import { OPEN_KEY, openKeyDialog, wantsKey } from './key'
import { linkTo, MAX_QUESTION, readLink } from './link'
import type { Hotspots, Impact, Level, Mode, ThreadStep, View } from './Graph'
import HotspotList from './HotspotList'
import JumpTo, { type Hit } from './JumpTo'
import NextSteps from './NextSteps'
import Intro from './Intro'
import StartHere from './StartHere'
import type { RepoMap } from './three/scene'
import { notForUs } from './moves'
import NodePanel, { type NodeDetail, type Source } from './NodePanel'
import Portrait from './Portrait'
import PullFiles, { type Pull } from './PullFiles'
import RefreshNote from './RefreshNote'
import { follow } from './follow'
import StepList from './StepList'
import { starters } from './starters'
import { fileName, stepName, stepPlace } from './steps'
import ThreadPlayer from './ThreadPlayer'
import Tour, { type TourStop } from './Tour'
import { Indexing, PickPart, Problem, Start, type Progress } from './Screens'
import Versions, { CompareForm } from './Versions'

// The graph views (React Flow, three.js) load once a city is ready, so the Start screen opens fast.
const Graph = lazy(() => import('./Graph'))

type Repo = { id: string; url: string; status: 'pending' | 'indexing' | 'ready' | 'failed'; error: string | null; commit_sha?: string | null }
type Answered = { answer: string; sources: Source[]; node_ids: string[]; read?: { chunks: number; files: string[] }; stats?: Stats }
type Turn = Partial<Answered> & { question: string; about?: string; pull?: Pull; compared?: Compared; error?: string }  // about: the code that "this" was

// The mode tabs, each in its mood's colour (spec: Shared parts).
const MODES: [Mode, string, string][] = [
  ['thread', 'Thread', 'bg-thread'],
  ['hotspots', 'Hotspots', 'bg-glow'],
  ['blast', 'Blast radius', 'bg-impact'],
]
const PULL_LINK = /github\.com\/[^/]+\/[^/]+\/pull\/(\d+)/
const NO_STEPS: Source[] = []
const MAX_PAST = 5  // with more earlier threads than this, the ground is all lines
const THINKING = 'Thinking about your question…'
const COMPARING = 'Comparing the two versions…'  // the one wait without the AI
const isDev = () => new URLSearchParams(location.search).get('dev') === '1'  // the backend sends `stats` only for this
// A new address in the bar, so Back returns to the one before. None when we are there already.
const setAddress = (path: string) => { if (path !== location.pathname) history.pushState(null, '', path + (isDev() ? '?dev=1' : '')) }
// A pixel speech bubble for Ask on the folded rail.
const SPEECH = (
  <svg viewBox="0 0 8 8" className="size-4" fill="currentColor" shapeRendering="crispEdges"><path d="M0 1h8v5H4L2 8V6H0z" /></svg>
)
// An answer's thread: its sources, in the order the answer cites them. None when it cites nothing.
const stepsOf = (t: Turn | undefined) => (t?.node_ids?.length ? t.sources ?? NO_STEPS : NO_STEPS)

// A name for the code panel's title before the code arrives: from the thread, else from the repo map.
function nameOf(id: string, thread: Source[] | TourStop[], map: RepoMap | null) {
  const s = thread.find((t) => t.node_id === id)
  if (s) return stepName(s)
  for (const f of map?.files ?? []) {
    if (f.id === id) return fileName(f.path)
    for (const sec of f.sections) {
      if (sec.class?.id === id) return sec.class.name
      const fn = sec.functions.find((x) => x.id === id)
      if (fn) return sec.class ? `${sec.class.name}.${fn.name}` : fn.name
    }
  }
}

// The 3 files most other files import (from the parsed import edges): a good place to start a blast radius.
function mostImported(map: RepoMap | null) {
  const by = new Map<string, Set<string>>()
  for (const e of map?.imports ?? []) by.set(e.target_id, (by.get(e.target_id) ?? new Set()).add(e.source_id))
  const count = (id: string) => by.get(id)?.size ?? 0
  return (map?.files ?? []).filter((f) => count(f.id)).sort((a, b) => count(b.id) - count(a.id) || a.path.localeCompare(b.path)).slice(0, 3)
    .map((f) => ({ id: f.id, path: f.path, note: `Imported by ${count(f.id)} ${count(f.id) === 1 ? 'file' : 'files'}` }))
}

// A new question goes under the earlier ones: bring it to the top of the panel (on a phone, of the page) once, when it
// appears, so you see its answer being written.
const toTop = (el: HTMLElement | null) => el?.scrollIntoView?.({ block: 'start' })

export default function App() {
  const [url, setUrl] = useState('')
  const [repo, setRepo] = useState<Repo | null>(null)
  const [repoError, setRepoError] = useState('')
  const [question, setQuestion] = useState('')
  const [turns, setTurns] = useState<Turn[]>([])
  const [asking, setAsking] = useState<string | null>(null)  // the question waiting for its answer
  const [pullLink, setPullLink] = useState<string | null>(null)  // in the pull request field; null: folded away
  const [comparing, setComparing] = useState(false)  // the form to compare two versions is open
  const [waitNote, setWaitNote] = useState(THINKING)  // what `asking` waits for
  const [written, setWritten] = useState('')  // the answer to `asking` so far, as it streams in
  const [announced, setAnnounced] = useState('')  // said once to screen readers when an answer is done, not per piece
  const [starting, setStarting] = useState(false)  // asked the server for a city, no answer yet
  const [selected, setSelected] = useState<string | null>(null)
  const [level, setLevel] = useState<Level>('file')
  const [view, setView] = useState<View>('2D')  // lives here so the top bar can switch views without losing the step
  const [mode, setMode] = useState<Mode>('thread')  // one at a time, the same in 2D, 3D and the list
  const [heat, setHeat] = useState<Hotspots | null>(null)
  const [heatError, setHeatError] = useState('')
  const [blastRoot, setBlastRoot] = useState<string | null>(null)  // the file or function a blast radius starts from
  const [shown, setShown] = useState<number | null>(null)  // turn whose thread is on the graph
  const [impact, setImpact] = useState<Impact | null>(null)  // what the blast radius panel found
  // Bumped whenever the repo changes, so a reply that was on its way for the old one is dropped, not shown in the new one.
  const visit = useRef(0)
  const asked = useRef<AbortController | null>(null)  // the question being answered, stopped when you leave its repo
  const unfollow = useRef(() => {})  // stops following a refresh, which goes on at the server
  const leave = () => {
    visit.current++
    asked.current?.abort()
    asked.current = null
    unfollow.current()
    setRefreshed(null)
    setAsking(null)
    setWritten('')
  }

  const thread = stepsOf(shown === null ? undefined : turns[shown])
  // While a turn shows, the threads of the other questions stay on the ground, faded (3D).
  const past = useMemo(() => (shown === null ? undefined : turns.filter((_, i) => i !== shown).map(stepsOf).filter((t) => t.length > 1).slice(-MAX_PAST)), [turns, shown])
  // A pull request shows with its thread: every place it changes, and their blast radius.
  const pull = shown === null ? undefined : turns[shown]?.pull
  const change = useMemo(() => pull && { changed: pull.files.flatMap((f) => f.places), affected: pull.affected }, [pull])
  // Two versions compared: what happened to each file.
  const compared = shown === null ? undefined : turns[shown]?.compared
  const versions = useMemo(() => compared && marksOf(compared), [compared])
  // Player position, tied to the turn it was set for so switching threads starts from "all steps".
  const [play, setPlay] = useState<{ turn: number; step: number | undefined } | null>(null)
  const step = play && play.turn === shown ? play.step : undefined
  // "Play the thread" in the code panel: remount the player already playing; picking a step remounts it paused.
  const [player, setPlayer] = useState({ key: 0, auto: false })
  const restart = (auto: boolean) => setPlayer((p) => ({ key: p.key + 1, auto }))
  const onStep = useCallback((s: number | undefined) => setPlay(shown === null ? null : { turn: shown, step: s }), [shown])
  // A guided tour drives the graph like an answer's thread, one stop at a time.
  const [tour, setTour] = useState<{ stops: TourStop[]; step: number } | null>(null)
  const [touring, setTouring] = useState(false)
  const [tourError, setTourError] = useState('')
  const graphThread = tour ? tour.stops : thread
  const graphStep = tour ? tour.step : step
  // What "this" is in a question: the code that is open, else the step the thread or tour is at. The chip above the Ask
  // box names it and can take it away, until you look at something else.
  const [opened, setOpened] = useState<NodeDetail | null>(null)
  const viewed: ThreadStep | undefined = !selected ? (graphStep === undefined ? undefined : graphThread[graphStep - 1])
    : opened?.id === selected ? { node_id: opened.id, kind: opened.kind, name: opened.name, file_path: opened.path } : undefined
  const [notThis, setNotThis] = useState(false)
  useEffect(() => setNotThis(false), [viewed?.node_id])
  const about = notThis ? undefined : viewed
  const aboutName = about && stepPlace(about, ' · ')
  const [focus, setFocus] = useState(false)  // dim everything but the thread (F)
  // The side column folds to a 48 px rail; it remembers your choice and opens by itself when there is something new.
  const [panel, setPanel] = useState(() => localStorage.getItem('ariadne.panel') !== 'closed')
  const togglePanel = useCallback((open: boolean) => {
    setPanel(open)
    localStorage.setItem('ariadne.panel', open ? 'open' : 'closed')
  }, [])
  useEffect(() => { if (selected || turns.length) setPanel(true) }, [selected, turns.length])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== ']' || (e.target as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable="true"]')) return
      togglePanel(!panel)
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [panel, togglePanel])

  const [progress, setProgress] = useState<Progress | null>(null)

  const busy = repo?.status === 'pending' || repo?.status === 'indexing'
  const repoId = repo?.id
  const ready = repo?.status === 'ready'

  // The repo's files, classes and functions, once per repo: the city, Jump to and the empty states share it.
  const [map, setMap] = useState<{ repo: string; map: RepoMap | null } | null>(null)  // null map: it failed
  useEffect(() => {
    if (!repoId || !ready) return
    api<RepoMap>(`/repos/${repoId}/map`).then((m) => setMap({ repo: repoId, map: m }), () => setMap({ repo: repoId, map: null }))
  }, [repoId, ready])
  const repoMap = map && map.repo === repoId ? map.map : null
  const fileIds = useMemo(() => repoMap && new Map(repoMap.files?.map((f) => [f.path, f.id])), [repoMap])
  const mapLoading = ready && map?.repo !== repoId
  const firstQuestions = starters(repoMap)
  // Jump to: Ctrl K / Cmd K or the Search button.
  const [jumping, setJumping] = useState(false)
  const [jump, setJump] = useState<{ id: string; n: number } | null>(null)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && ready) {
        e.preventDefault()
        setJumping(true)
      }
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [ready])
  const goJump = (hit: Pick<Hit, 'id'>) => {
    setJumping(false)
    setSelected(hit.id)
    setJump((j) => ({ id: hit.id, n: (j?.n ?? 0) + 1 }))
  }
  const [lit, setLit] = useState<number | null>(null)  // the answer whose files are lit ("Based on N pieces of code")
  const mac = /Mac|iPhone|iPad/.test(navigator.platform)
  const [intro, setIntro] = useState(() => localStorage.getItem('ariadne.intro') !== 'seen')  // first visit only

  // Follow indexing over Server-Sent Events until ready / failed.
  useEffect(() => {
    if (!repoId || !busy) return
    return follow(repoId, (p) => {
      setProgress(p)
      if (p.stage === 'ready' || p.stage === 'failed') setRepo((r) => r && { ...r, status: p.stage as Repo['status'], error: p.error ?? null })
    }, () => setRepoError('Lost touch with the server while it was building this city. Try again in a minute.'))
  }, [repoId, busy])

  // Refresh: re-index what changed on GitHub, while this city stays open.
  const [refreshed, setRefreshed] = useState<Progress | null>(null)  // how far it is, and how it ended
  const refreshing = !!refreshed && refreshed.stage !== 'ready' && refreshed.stage !== 'failed'
  async function refresh() {
    if (!repo) return
    const v = visit.current
    const failed = (error: string) => { if (v === visit.current) setRefreshed({ stage: 'failed', error }) }
    setRefreshed({ stage: 'pending' })
    try {
      await api(`/repos/${repo.id}/refresh`, {})
      if (v === visit.current) unfollow.current = follow(repo.id, setRefreshed, () => failed('Lost touch with the server during the refresh. Try again in a minute.'))
    } catch (err) {
      failed((err as Error).message)
    }
  }

  // `ask`: what goes in the Ask box. `linked`: opened from the address, which never builds a city that isn't there.
  async function build(target: string, { ask = question, linked = false } = {}) {
    leave()
    const v = visit.current
    setUrl(target)
    setQuestion(ask)
    // The link of a pull request opens its repo's city, with the pull request ready to explain.
    const pr = PULL_LINK.test(target)
    setPullLink(pr ? target : null)
    if (pr) setPanel(true)
    setComparing(false)
    setRepo(null)
    setStarting(true)
    setRepoError('')
    setMap(null)  // it may be the same city, refreshed
    setTurns([])
    setSelected(null)
    setShown(null)
    setImpact(null)
    setBlastRoot(null)
    setHeat(null)
    setMode('thread')
    setTour(null)
    setTourError('')
    setProgress(null)
    setLit(null)
    try {
      const r = await api<Repo>('/repos', { url: target, ...(linked && { build: false }) })
      if (v !== visit.current) return
      setRepo(r)
      if (!linked) setAddress(linkTo(r.url))
      if (ask.trim() && r.status === 'ready') showSaved(r.id, ask)
    } catch (err) {
      if (v !== visit.current) return
      setRepo(null)
      setRepoError((err as Error).message)
    } finally {
      if (v === visit.current) setStarting(false)
    }
  }

  // The Gemini key dialog: from the top bar, or any message a key would fix.
  const [keying, setKeying] = useState(false)
  useEffect(() => {
    const open = () => setKeying(true)
    addEventListener(OPEN_KEY, open)
    return () => removeEventListener(OPEN_KEY, open)
  }, [])
  function keySaved() {
    setKeying(false)
    if (wantsKey(repoError || (repo?.status === 'failed' && repo.error) || '')) build(url)  // carry on with what needed it
    else if (wantsKey(refreshed?.error ?? '')) refresh()
  }

  // Back to the start screen; the link stays in the field to edit.
  function reset() {
    leave()
    setStarting(false)
    setRepo(null)
    setRepoError('')
    setProgress(null)
    setQuestion('')
    setAddress('/')
  }

  // The address names a city (/r/owner/repo?ask=…): open it at the start, and again on Back and Forward.
  const openAddress = () => {
    const link = readLink(location)
    if (!link) return false
    build(link.url, { ask: link.ask, linked: true })
    if (link.ask) setPanel(true)  // the question waits there
    return true
  }
  useEffect(() => {
    openAddress()
    const onMove = () => { if (!openAddress()) reset() }
    addEventListener('popstate', onMove)
    return () => removeEventListener('popstate', onMove)
  }, [])

  // A question already answered in this city shows its answer at once. Any other waits in the box for the Ask button,
  // so opening a link never uses up a question.
  async function showSaved(repoId: string, q: string) {
    const v = visit.current
    const saved = await api<Answered | null>(`/repos/${repoId}/saved-answer`, { question: q, dev: isDev() || undefined }).catch(() => null)
    if (!saved || v !== visit.current || asked.current) return  // asked.current: they pressed Ask meanwhile
    setQuestion('')
    showAnswer({ question: q, ...saved }, 0)
  }
  function showAnswer(turn: Turn, at: number) {
    setShown(at)
    restart(false)
    setSelected(null)
    setTour(null)
    setTurns((t) => [...t, turn])
    setAnnounced(turn.compared ? 'Comparison ready' : 'Answer ready')
  }

  async function takeTour() {
    if (!repo) return
    const v = visit.current
    setTouring(true)
    setTourError('')
    try {
      const r = await api<{ stops: TourStop[] }>(`/repos/${repo.id}/tour`)
      if (v !== visit.current) return
      if (r.stops.length === 0) return setTourError('No files to tour in this repo.')
      setTour({ stops: r.stops, step: 1 })
      setShown(null)
      setSelected(null)
    } catch (err) {
      if (v === visit.current) setTourError((err as Error).message)
    } finally {
      setTouring(false)
    }
  }

  // Its answer lands in a new, longer article: again to the top. Not for one a shared link came with: that opens on the city.
  const toAsked = useCallback((el: HTMLElement | null) => { if (asked.current) toTop(el) }, [])
  const ask = (e: FormEvent) => {
    e.preventDefault()
    send(question)
  }
  function send(q: string) {
    if (!repo || !q.trim() || asking !== null) return
    setQuestion('')
    answerTo(q, async (onDelta, signal) => ({
      question: q, about: about?.node_id,
      ...await askStream<Answered>(`/repos/${repo.id}/ask`, { question: q, node_id: about?.node_id, dev: isDev() || undefined }, { onDelta, signal }),
    }))
  }
  function explainPull(e: FormEvent) {
    e.preventDefault()
    if (!repo || !pullLink?.trim() || asking !== null) return
    const n = PULL_LINK.exec(pullLink)?.[1]
    answerTo(n ? `Pull request #${n}` : 'Pull request', async () => {
      const res = await api<Answered & { pull: Pull }>(`/repos/${repo.id}/pr`, { link: pullLink.trim() })
      return { question: `Pull request #${res.pull.number}: ${res.pull.title}`, ...res }
    }, 'Reading the pull request…').then((done) => { if (done) setPullLink(null) })  // after an error the link stays, to try again
  }
  function compare(older: string, newer: string) {
    if (!repo || asking !== null) return
    const question = `Compare ${older} with ${newer}`
    answerTo(question, async () => ({ question, compared: await api<Compared>(`/repos/${repo.id}/compare?${new URLSearchParams({ old: older, new: newer })}`) }),
      COMPARING).then((done) => { if (done) setComparing(false) })
  }
  // One at a time: `title` waits in the panel until `work` has its answer. Resolves to whether it got one.
  async function answerTo(title: string, work: (onDelta: (text: string) => void, signal: AbortSignal) => Promise<Turn>, note = THINKING) {
    const v = visit.current, stop = new AbortController()
    asked.current = stop
    setAsking(title)
    setWaitNote(note)
    setAnnounced('')
    setMode('thread')  // asked from the code panel: the answer is written where the code was
    setSelected(null)
    try {
      const turn = await work((text) => { if (v === visit.current) setWritten((w) => w + text) }, stop.signal)
      if (v === visit.current) showAnswer(turn, turns.length)
      return v === visit.current
    } catch (err) {
      if (v === visit.current) setTurns((t) => [...t, { question: title, error: (err as Error).message }])
      return false
    } finally {
      if (v === visit.current) {
        setAsking(null)
        setWritten('')
      }
    }
  }

  function changeMode(next: Mode) {
    setMode(next)
    setSelected(null)  // the side column shows the mode's own panel
    if (next === 'blast' && selected && selected !== blastRoot) startBlast(selected)
    if (next === 'hotspots' && !heat) loadHeat()
  }

  function loadHeat() {
    if (!repo) return
    const v = visit.current
    setHeatError('')
    api<Hotspots>(`/repos/${repo.id}/hotspots`).then((h) => { if (v === visit.current) setHeat(h) }, (e: Error) => { if (v === visit.current) setHeatError(e.message) })
  }

  function startBlast(id: string) {
    setMode('blast')
    setImpact(null)
    setBlastRoot(id)
    setSelected(null)
  }

  // A click in the view: opens the code, except in blast radius mode, where it picks what changes.
  const pick = (id: string) => (mode === 'blast' ? startBlast(id) : setSelected(id))

  const [opening, setOpening] = useState(false)  // looking up a file by its path
  async function openFile(path: string) {
    if (!repo || opening) return
    const v = visit.current
    setOpening(true)
    try {
      const { nodes } = await api<{ nodes: { id: string; kind: string; path: string }[] }>(`/repos/${repo.id}/graph?level=file`)
      if (v !== visit.current) return
      const file = nodes.find((n) => n.kind === 'file' && n.path === path)
      if (file) setSelected(file.id)
      else setHeatError(`${path} isn't in this city: it was deleted since, or it's a file Ariadne skips.`)
    } catch (err) {
      if (v === visit.current) setHeatError((err as Error).message)
    } finally {
      setOpening(false)
    }
  }

  const goTo = (turn: number, s: number) => {
    stopFilm()  // a clip walks the thread by itself
    setShown(turn)
    setTour(null)
    setPlay({ turn, step: s })
    restart(false)
  }

  // Save a thread: as a picture, or as a clip of the 3D view playing it, recorded while you watch. Whatever takes the
  // view away from the thread stops the recording, and nothing is saved.
  const [film, setFilm] = useState<{ turn: number; reel: Film } | null>(null)
  const [saveError, setSaveError] = useState<{ turn: number; text: string } | null>(null)
  const filming = !!film && ready && view === '3D' && mode === 'thread' && shown === film.turn && !tour && !selected
  function stopFilm() {
    film?.reel.cancel()
    setFilm(null)
  }
  useEffect(() => { if (film && !filming) stopFilm() })
  async function save(turn: number, make: (t: Thread) => Promise<Blob | null>, ending: 'png' | 'webm') {
    if (!repo) return
    const v = visit.current, t: Thread = { repo: repoName(repo.url), question: turns[turn].question, steps: stepsOf(turns[turn]) }
    setSaveError(null)
    setAnnounced('')
    try {
      const blob = await make(t)
      if (!blob || v !== visit.current) return
      download(blob, t, ending)
      setAnnounced(ending === 'png' ? 'Picture saved' : 'Clip saved')
    } catch (err) {
      if (v === visit.current) setSaveError({ turn, text: (err as Error).message })
    }
  }
  const record = (turn: number) => save(turn, (t) => {
    goTo(turn, 1)
    setView('3D')
    const reel = filmThread(t, (s) => setPlay({ turn, step: s }))
    setFilm({ turn, reel })
    return reel.done.finally(() => setFilm((f) => (f?.reel === reel ? null : f)))
  }, 'webm')

  const playable = mode === 'thread' && !tour && thread.length > 1
  const canAsk = mode === 'thread' || !!selected  // the Ask box, under the answers and under any open code

  // Presenter mode (P): the 3D scene and the yarn ribbon, nothing else. It starts at the first step.
  const [presenting, setPresenting] = useState(false)
  const present = (on: boolean) => {
    setPresenting(on)
    if (!on) return
    setView('3D')
    if (playable && step === undefined) onStep(1)
  }
  useEffect(() => {
    if (!ready) return
    const onKey = (e: KeyboardEvent) => { if (e.key.toLowerCase() === 'p' && !notForUs(e)) present(!presenting) }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  })
  useEffect(() => {  // the cursor hides after 2 s without moving
    if (!presenting) return
    const root = document.documentElement
    let t = 0
    const wake = () => {
      root.classList.remove('idle')
      clearTimeout(t)
      t = window.setTimeout(() => root.classList.add('idle'), 2000)
    }
    wake()
    addEventListener('pointermove', wake)
    return () => {
      removeEventListener('pointermove', wake)
      clearTimeout(t)
      root.classList.remove('idle')
    }
  }, [presenting])

  const answers = (
    <>
      {turns.length === 0 && !tour && asking === null && (
        <div className="space-y-3">
          <p className="text-sm text-soft">Ask how something works. The answer lights up the thread: a numbered path through the code.</p>
          {firstQuestions.length > 0 && (
            <ul aria-label="Questions to start with" className="space-y-2">
              {firstQuestions.map((q) => (
                <li key={q}>
                  <button className="flex min-h-11 w-full items-center gap-2 border-2 border-thread bg-bg px-3 py-2 text-left text-sm hover:bg-slate" onClick={() => send(q)}>
                    <span aria-hidden className="size-2.5 shrink-0 bg-thread" />{q}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {tour ? (
        <Tour stops={tour.stops} step={tour.step} onStep={(s) => setTour({ ...tour, step: s })}
          onEnd={() => setTour(null)} onSelect={setSelected} />
      ) : (
        <div className="space-y-1">
          <div className="flex flex-wrap gap-x-4">
            <button className="link min-h-11 text-sm text-soft hover:text-ink" onClick={takeTour} disabled={touring} aria-busy={touring}>
              {touring ? 'Preparing the tour…' : 'Take the tour'}
            </button>
            {repo && <CopyLink path={linkTo(repo.url)} label="Copy link to this city" className="link min-h-11 text-sm text-soft hover:text-ink" />}
            <button className="link min-h-11 text-sm text-soft hover:text-ink" aria-expanded={pullLink !== null} onClick={() => setPullLink(pullLink === null ? '' : null)}>Explain a pull request</button>
            <button className="link min-h-11 text-sm text-soft hover:text-ink" aria-expanded={comparing} onClick={() => setComparing(!comparing)}>Compare two versions</button>
          </div>
          {pullLink !== null && (
            <form onSubmit={explainPull} className="flex flex-wrap gap-2">
              <label htmlFor="pull" className="label w-full text-light">Pull request link</label>
              <input id="pull" className="field min-h-11 min-w-0 flex-1" placeholder="https://github.com/owner/repo/pull/12" maxLength={300} value={pullLink} onChange={(e) => setPullLink(e.target.value)} required />
              <button className="btn min-h-11" disabled={asking !== null}>Explain</button>
            </form>
          )}
          {comparing && repo && <CompareForm repoId={repo.id} disabled={asking !== null} onCompare={compare} />}
          {touring && <Busy label="Picking the stops for your tour…" />}
          {tourError && <ErrorNote text={tourError} />}
        </div>
      )}
      {turns.map((t, i) => {
        const path = stepsOf(t)
        return (
          <article key={i} ref={toAsked} className="space-y-3 border-t-2 border-slate pt-3">
            <div className="flex items-start justify-between gap-2">
              <h2 className="text-base">{t.question}</h2>
              {(path.length > 0 || t.compared) && (
                <button
                  className="btn shrink-0"
                  aria-pressed={shown === i}
                  onClick={() => { setShown(shown === i ? null : i); setTour(null); restart(false) }}
                >
                  {shown === i ? 'Hide' : 'Show'} {t.compared ? 'marks' : 'thread'}
                </button>
              )}
            </div>
            {path.length > 0 && <StepList steps={path} current={shown === i ? step : undefined} onStep={(s) => goTo(i, s)} onOpen={setSelected} />}
            {t.error && <ErrorNote text={t.error} />}
            {t.answer && (
              <details open>
                <summary className="label cursor-pointer py-1 text-light">Answer</summary>
                <Answer text={t.answer} steps={path.length} onStep={(s) => goTo(i, s)} />
              </details>
            )}
            {t.pull && <PullFiles pull={t.pull} onOpen={setSelected} />}
            {t.compared && <Versions compared={t.compared} files={fileIds} onOpen={setSelected} />}
            {t.answer && (
              <NextSteps read={t.read} steps={path} current={((shown === i ? step : undefined) ?? path.length) - 1} map={repoMap}
                lit={lit === i} onLight={() => setLit(lit === i ? null : i)} onBlast={startBlast} onOpen={setSelected}
                onInside={(p) => { const f = repoMap?.files.find((x) => x.path === p); if (f) goJump(f); else openFile(p) }} />
            )}
            {t.answer && path.length > 0 && (
              <div role="group" aria-label="Save this thread" className="flex flex-wrap gap-2">
                <button className="btn min-h-11" onClick={() => save(i, threadPicture, 'png')}>Save as picture</button>
                {canRecord() && (filming && film.turn === i
                  ? <button className="btn min-h-11" onClick={stopFilm}>Cancel the clip</button>
                  : <button className="btn min-h-11" onClick={() => record(i)} title="Records the 3D view while the thread plays">Save as clip</button>)}
              </div>
            )}
            {saveError?.turn === i && <ErrorNote text={saveError.text} />}
            {/* None for a question about open code, as the link can't say what its "this" was, nor for a pull request. */}
            {t.answer && !t.about && !t.pull && repo && <div className="flex flex-wrap gap-2"><CopyLink path={linkTo(repo.url, t.question)} label="Copy link" className="btn min-h-11" /></div>}
            {path.length === 0 && t.sources && t.sources.length > 0 && (
              <div className="text-sm">
                <p className="label text-light">Read for this answer</p>
                <ul className="font-mono">
                  {t.sources.map((s) => (
                    <li key={s.node_id}>
                      <button className="link break-all" title={s.file_path} onClick={() => setSelected(s.node_id)}>{fileName(s.file_path)}:{s.start_line}</button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {t.stats && <AnswerStats stats={t.stats} />}
          </article>
        )
      })}
      {asking !== null && (
        <article ref={toTop} aria-label={written ? 'The answer so far' : 'Waiting for the answer'} aria-busy className="space-y-3 border-t-2 border-slate pt-3">
          <h2 className="text-base">{asking}</h2>
          {/* Citations stay plain numbers until the answer is done and its thread is known. */}
          {written ? <Answer text={written} /> : <Busy label={waitNote} slow={waitNote === COMPARING ? undefined : "Still thinking. The free AI can take a minute when it's busy…"} />}
        </article>
      )}
      <p role="status" aria-live="polite" className="sr-only">{announced}</p>
    </>
  )

  return (
    <main className="flex min-h-dvh flex-col md:h-dvh">
      <header hidden={presenting && ready} className="flex flex-wrap items-center gap-x-2 gap-y-2 border-b-2 border-slate px-4 py-2">
        <h1 className="flex items-center gap-2 font-pixel text-2xl font-normal max-sm:order-first"><img src="/favicon.svg" alt="" className="size-8" />Ariadne</h1>
        {repo && <span className="max-w-36 truncate xl:max-w-64 border-2 border-stone bg-slate px-2 font-mono text-sm" title={repo.url}>{repoName(repo.url)}</span>}
        {ready && (
          <div role="group" aria-label="Mode" className="flex border-2 border-stone">
            {MODES.map(([id, name, color]) => (
              <button key={id} aria-pressed={mode === id} onClick={() => changeMode(id)}
                className={`label min-h-11 px-2.5 ${mode === id ? `${color} text-bg` : 'bg-slate text-ink hover:bg-stone'}`}>
                {name}
              </button>
            ))}
          </div>
        )}
        {ready && (
          <button className="btn flex min-h-11 min-w-11 items-center justify-center gap-2 normal-case sm:ml-auto" onClick={() => setJumping(true)}
            aria-label="Search files and functions" title={`Search (${mac ? '⌘ K' : 'Ctrl K'})`} aria-keyshortcuts={mac ? 'Meta+K' : 'Control+K'}>
            <span aria-hidden className="text-xl leading-none">⌕</span>
            {/* The shortcut only helps with a keyboard, and only wide screens have room for it. */}
            <kbd aria-hidden className="hidden border border-stone px-1 font-mono text-sm text-light xl:pointer-fine:inline">{mac ? '⌘ K' : 'Ctrl K'}</kbd>
          </button>
        )}
        {ready && (
          <div role="group" aria-label="View" className="flex border-2 border-stone">
            {(['2D', '3D', 'List'] as const).map((name) => (
              <button key={name} aria-pressed={view === name} onClick={() => setView(name)}
                className={`label min-h-11 px-3 ${view === name ? 'bg-ink text-bg' : 'bg-slate text-ink hover:bg-stone'}`}>
                {name}
              </button>
            ))}
          </div>
        )}
        <div className={`max-sm:order-first max-sm:ml-auto ${ready ? '' : 'sm:ml-auto'}`}>
          <Menu items={[
            ...(ready ? [{ name: 'How it works', go: () => setIntro(!intro), checked: intro }] : []),
            // Offered when the server can do it: its database then has a commit for each repo.
            ...(ready && repo.commit_sha !== undefined && !refreshing ? [{ name: 'Refresh from GitHub', go: refresh }] : []),
            { name: 'Gemini key', go: openKeyDialog },
            ...(repo || repoError ? [{ name: 'Open another repo', go: reset }] : []),
          ]} />
        </div>
      </header>

      {ready && refreshed && !presenting && <RefreshNote progress={refreshed} onOpen={() => build(repo.url)} onClose={() => setRefreshed(null)} />}
      {keying && <KeyDialog onSaved={keySaved} onClose={() => setKeying(false)} />}
      {jumping && ready && <JumpTo map={repoMap} loading={mapLoading} onGo={goJump} onClose={() => setJumping(false)} />}
      {!repo && !repoError && <Start url={url} onUrl={setUrl} onBuild={build} starting={starting} />}
      {repo?.status === 'failed' && !repoError && progress?.parts?.length ? (
        <PickPart url={repo.url} error={repo.error ?? ''} parts={progress.parts} onPick={build} onRetry={reset} />
      ) : (repoError || repo?.status === 'failed') && (
        <Problem error={repoError || repo?.error || 'Indexing failed.'} onAgain={() => build(url)} onRetry={reset} onExample={(u) => build(u, { ask: '' })} />
      )}
      {busy && !repoError && <Indexing repo={repo.url} progress={progress} />}

      {ready && (
        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          <section aria-label="Code graph" className="relative flex h-[70dvh] min-w-0 flex-col md:h-auto md:flex-1">
            {presenting && <button autoFocus className="btn absolute top-3 right-3 z-30 min-h-11" onClick={() => present(false)} aria-keyshortcuts="P">Exit presenter mode <kbd aria-hidden className="ml-1 font-mono">P</kbd></button>}
            {intro && !presenting && <Intro onClose={() => setIntro(false)} />}
            <div className="relative min-h-0 flex-1">
              <Suspense fallback={<Busy label="Raising the city…" overlay />}>
                <Graph key={`${repo.id}:${level}`} repoId={repo.id} level={level} onLevel={setLevel} onSelect={pick} as={view} mode={mode}
                  selectedId={selected ?? (mode === 'blast' ? blastRoot : null)}
                  thread={mode === 'thread' ? graphThread : NO_STEPS} step={graphStep}
                  impact={mode === 'blast' ? impact : null} change={mode === 'thread' && !tour ? change : undefined} versions={mode === 'thread' && !tour ? versions : undefined} heat={mode === 'hotspots' ? heat : null}
                  map={repoMap} jump={jump} lit={lit !== null && mode === 'thread' ? turns[lit]?.read?.files : undefined}
                  presenting={presenting} onPresent={() => present(true)} onFrame={filming ? film.reel.frame : undefined}
                  past={mode === 'thread' && !presenting && !filming ? past : undefined}
                  focus={focus && mode === 'thread'} onStep={(s) => (tour ? setTour({ ...tour, step: s }) : shown !== null && goTo(shown, s))} />
              </Suspense>
              {filming && <div className="absolute inset-0 z-20" />}{/* a stray click or drag would end up in the clip */}
            </div>
            {filming && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t-2 border-ink bg-navy px-3 py-1">
                <p role="status" className="text-sm font-semibold">Recording the clip: step {step} of {thread.length}. Keep this tab open.</p>
                <button className="btn min-h-11 sm:ml-auto" onClick={stopFilm}>Cancel the clip</button>
              </div>
            )}
            {playable && !filming && <ThreadPlayer key={player.key} autoplay={player.auto} steps={thread} step={step} onStep={onStep} focus={focus} onFocus={setFocus} arrows={view !== '3D'} />}
            {presenting && tour && <ThreadPlayer steps={tour.stops} step={tour.step} onStep={(s) => setTour({ ...tour, step: s ?? tour.stops.length })} arrows={false} />}
          </section>
          {!panel && !presenting && (
            <nav aria-label="Side panel" className="flex shrink-0 items-center gap-1.5 border-stone bg-navy p-0.5 max-md:border-t-2 md:w-12 md:flex-col md:border-l-2 md:py-1.5">
              <button className="btn grid size-11 place-items-center bg-bg p-0" aria-label="Open the side panel" title="Open the side panel ( ] )" onClick={() => togglePanel(true)}>
                <span aria-hidden className="md:hidden">⌃</span><span aria-hidden className="max-md:hidden">‹</span>
              </button>
              {([
                ['Ask', SPEECH, () => { setMode('thread'); setTimeout(() => document.getElementById('q')?.focus()) }],
                ['Steps', '≡', () => setSelected(null)],
                ...(selected ? [['Code', '</>', () => {}] as const] : []),
              ] as const).map(([name, icon, go]) => (
                <button key={name} className="relative flex size-11 flex-col items-center justify-center font-mono text-soft hover:bg-slate" title={name} aria-label={name === 'Steps' && thread.length ? `Steps, ${step ?? thread.length} of ${thread.length}` : name}
                  onClick={() => { go(); togglePanel(true) }}>
                  <span aria-hidden>{icon}</span>
                  {name === 'Ask' && <span aria-hidden className="font-display text-xs leading-none font-semibold">Ask</span>}
                  {name === 'Steps' && thread.length > 0 && (
                    <span aria-hidden className="absolute -top-0.5 -right-0.5 bg-thread px-1 font-display text-sm font-bold text-bg">{step ?? thread.length}/{thread.length}</span>
                  )}
                </button>
              ))}
            </nav>
          )}
          <aside aria-label={selected ? 'Code' : 'Ask and answers'} hidden={!panel || presenting}
            className={`flex min-h-0 flex-col border-ink bg-navy max-md:border-t-2 md:w-90 md:shrink-0 md:border-l-2 motion-safe:animate-[panel-in_200ms_ease-out] ${canAsk ? (about ? 'max-md:pb-40' : 'max-md:pb-20') : ''}`}>
            <div className="flex shrink-0 items-end justify-end">
              {mode === 'thread' && !selected && (
                <div className="flex min-w-0 flex-1 items-end pl-4">
                  <Portrait />
                  <h2 className="label flex-1 border-b-3 border-thread pb-2 pl-3">Ask Ariadne</h2>{/* the line is the thread she holds */}
                </div>
              )}
              <button className="btn m-1 min-h-11 min-w-11" aria-label="Fold the side panel" title="Fold the side panel ( ] )" onClick={() => togglePanel(false)}>›</button>
            </div>
            {selected ? (
              <NodePanel key={selected} repoId={repo.id} repoUrl={repoOf(repo.url)} nodeId={selected} title={nameOf(selected, graphThread, repoMap)} onSelect={setSelected} onClose={() => setSelected(null)} onImpact={startBlast} onLoaded={setOpened}
                thread={graphThread} onPlay={playable ? () => { onStep(1); restart(true) } : undefined} />
            ) : (
              <div className="relative min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
                {opening && <Busy label="Opening the code…" />}
                {mode === 'thread' && answers}
                {mode === 'hotspots' && heat && (
                  <StartHere text="Pick a file to read its code. These changed most often, a good place to start:" onPick={(f) => openFile(f.path)}
                    items={Object.entries(heat.files).sort(([a, x], [b, y]) => y - x || a.localeCompare(b)).slice(0, 3)
                      .map(([path, n]) => ({ id: path, path, note: `Changed in ${n} of the latest ${heat.commits} commits` }))} />
                )}
                {mode === 'hotspots' && <HotspotList heat={heat} error={heatError} onOpen={openFile} onRetry={loadHeat} onBlast={() => changeMode('blast')} />}
                {mode === 'blast' && (blastRoot
                  ? <BlastRadius key={blastRoot} repoId={repo.id} rootId={blastRoot} onSelect={setSelected} onShow={setImpact} />
                  : mapLoading ? <Busy label="Reading the file list…" />
                  : <StartHere text="Pick a file or function to see what may break if it changes. These are the most imported, a good place to start:"
                      items={mostImported(repoMap)} onPick={(f) => startBlast(f.id)} />)}
              </div>
            )}
            {canAsk && (
              // On phones the side column is below the view, so the Ask box stays pinned to the bottom of the screen.
              <form onSubmit={ask} className="flex flex-wrap gap-2 border-t-2 border-stone bg-navy p-4 max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:z-30">
                {about && (
                  <div className="flex w-full items-center gap-2 border-2 border-stone bg-slate pl-2 text-sm" title={about.file_path}>
                    <p id="about" className="min-w-0 flex-1 break-words">Asking about: <span className="font-display font-semibold">{aboutName}</span></p>
                    <button type="button" className="min-h-11 min-w-11 shrink-0 hover:bg-stone" aria-label={`Don't ask about ${aboutName}`} title="Ask about the whole repo"
                      onClick={() => { setNotThis(true); document.getElementById('q')?.focus() }}>✕</button>
                  </div>
                )}
                <label htmlFor="q" className="sr-only">Question</label>
                <input
                  id="q"
                  className="field min-h-11 min-w-0 flex-1 text-base"
                  placeholder="How does … work?"
                  maxLength={MAX_QUESTION}
                  aria-describedby={about && 'about'}
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                />
                <button className="btn-primary min-h-11" disabled={asking !== null} aria-busy={asking !== null}>{asking !== null ? 'Asking…' : 'Ask'}</button>
              </form>
            )}
          </aside>
        </div>
      )}
    </main>
  )
}
