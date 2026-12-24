import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { PART, repoOf } from './api'
import Busy from './Busy'
import { openKeyDialog, wantsKey } from './key'
import type { Stage, StageKind } from './three/stage'
import { useReducedMotion } from './useReducedMotion'
import { useWaking } from './useWaking'

// Small, well-known Python repos: under 100 nodes each, so one embedding batch.
const EXAMPLES = ['pallets/itsdangerous', 'pallets/markupsafe', 'pallets-eco/blinker']

type Part = { path: string; files: number }
// parts: too big for one city, so its folders. changed: how many files a finished refresh found different.
export type Progress = { stage: string; done?: number; total?: number; files?: number; error?: string; parts?: Part[]; changed?: number }

// The live scene (three/stage.ts) over its still render, which shows until three.js loads, or where WebGL is missing.
// `built`: how much of the city stands, 0 to 1 (indexing only).
function Scene({ image, built = 0, bare = false, children }: { image: StageKind; built?: number; bare?: boolean; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const stage = useRef<Stage | null>(null)
  const share = useRef(built)
  const reduced = useReducedMotion()
  useEffect(() => {
    if (!('WebGL2RenderingContext' in window)) return
    let gone = false
    import('./three/stage').then(({ createStage }) => {
      if (gone || !box.current) return
      stage.current = createStage(box.current, image, { reduced })
      stage.current.setBuilt(share.current)
    }).catch(() => {})  // no 3D: the still render stays
    return () => { gone = true; stage.current?.dispose(); stage.current = null }
  }, [image, reduced])
  useEffect(() => {
    share.current = built
    stage.current?.setBuilt(built)
  }, [built])
  return (
    <section
      className="relative grid min-h-[80vh] flex-1 place-items-end justify-items-center bg-bg bg-cover bg-center bg-no-repeat p-4 [image-rendering:pixelated] lg:place-items-center lg:justify-items-end lg:bg-[length:max(130%,160dvh)_auto] lg:bg-right lg:pr-16"
      style={{ backgroundImage: `url(/screens/${image}.png)` }}
    >
      <div ref={box} aria-hidden className="absolute inset-0" />
      {bare ? (
        // No card: the steps sit down the left over a dark gradient that fades into the scene.
        <div className="absolute inset-y-0 left-0 w-full max-w-lg bg-linear-to-r from-bg via-bg/85 to-transparent">
          <div className="max-w-sm space-y-5 p-8 pt-12">{children}</div>
        </div>
      ) : <div className="panel relative w-full max-w-md space-y-4 p-5">{children}</div>}
    </section>
  )
}

function Examples({ disabled, onPick }: { disabled: boolean; onPick: (repo: string) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm text-light">
      <span className="label">Try</span>
      {EXAMPLES.map((e) => (
        <button key={e} type="button" disabled={disabled} className="min-h-11 border-2 border-stone bg-slate px-2 font-mono text-sm hover:border-ink disabled:opacity-40" onClick={() => onPick(e)}>
          {e}
        </button>
      ))}
    </div>
  )
}

// `starting`: the server was asked for a city and hasn't answered yet, so a second click would ask twice.
export function Start({ url, onUrl, onBuild, starting = false }: { url: string; onUrl: (url: string) => void; onBuild: (url: string) => void; starting?: boolean }) {
  const server = useWaking()
  const closed = server !== 'up' || starting
  function submit(e: FormEvent) {
    e.preventDefault()
    if (!starting) onBuild(url)
  }
  return (
    <Scene image="start">
      <h2 className="flex items-center gap-3 text-2xl"><img src="/favicon.svg" alt="" className="size-12" />Understand any codebase</h2>
      <p className="text-soft">Paste a public repo on GitHub: code, docs or skills. Ariadne builds it into a city you can explore, then answers questions by lighting up the thread through the code.</p>
      <form onSubmit={submit} className="flex flex-col gap-2 sm:flex-row">
        <label htmlFor="url" className="sr-only">GitHub repo link</label>
        <input id="url" className="field min-h-11 min-w-0 flex-1" placeholder="https://github.com/owner/repo" maxLength={300} value={url} onChange={(e) => onUrl(e.target.value)} required />
        <button className="btn-primary min-h-11 whitespace-nowrap" disabled={closed} aria-busy={starting}>Build the city</button>
      </form>
      <Examples disabled={closed} onPick={(r) => onBuild(`https://github.com/${r}`)} />
      {starting && <Busy label="Opening the city…" delay={0} />}
      <div role="status">
        {server !== 'up' && (
          <div className="border-t-2 border-slate pt-4">
            <Stepper label="Waking the server" current={1} steps={[
              ['Knock', 'The server naps when nobody is visiting'],
              ['Wake', server === 'waking' ? 'Waking up the server, about a minute' : 'This is taking longer than usual. Still trying; you can also come back later.'],
              ['Ready', 'Then pick an example or build your own city'],
            ]} />
          </div>
        )}
      </div>
    </Scene>
  )
}

// Each phase in plain words: [stage, name, while waiting, while it runs, once done]. Only real numbers.
type Line = string | ((p: Progress) => string)
const STEPS: [string, string, Line, Line, Line][] = [
  ['fetching', 'Fetch', 'Download the files from GitHub', 'Reading the file list from GitHub', (p) => `${p.files} files from GitHub`],
  ['parsing', 'Parse', 'Read every file into classes and functions', 'Reading every file into classes and functions', (p) => `${p.files} files parsed`],
  ['embedding', 'Embed', 'Turn the code into searchable pieces', (p) => (p.total ? `${p.done ?? 0} of ${p.total} pieces indexed` : 'Turning the code into searchable pieces'), 'Ready for questions'],
  ['linking', 'Link', 'Imports, calls and inheritance', 'Connecting imports and calls', 'Imports and calls connected'],
  ['ready', 'Ready', 'Your city opens here', 'The city is built. Opening it…', 'The city is built. Opening it…'],
]
// Fixed tips about using the app, one every few seconds.
const TIPS = [
  'Taller keeps are bigger files. Each floor is a class.',
  'Press Ctrl K to jump to any file or function.',
  'After you ask, follow the red thread: each knot is one function in the answer.',
  'Blast radius shows what may break if a file changes.',
]
const TIP_MS = 6000

// How much of the city stands at each step; embedding is the long one, so it counts its pieces.
function builtShare(p: Progress | null) {
  if (p?.stage === 'embedding') return 0.2 + 0.7 * (p.total ? (p.done ?? 0) / p.total : 0)
  return p?.stage === 'parsing' ? 0.1 : p?.stage === 'linking' || p?.stage === 'ready' ? 1 : 0
}

// A vertical stepper: a dot per [name, text] step on a line that fills as it goes.
function Stepper({ label, steps, current }: { label: string; steps: [string, string][]; current: number }) {
  return (
    <ol aria-label={label}>
      {steps.map(([name, text], i) => {
        const state = i < current ? 'Done' : i === current ? 'Now' : 'Waiting'
        return (
          <li key={name} aria-current={state === 'Now' ? 'step' : undefined} className="relative flex gap-4 pb-5 last:pb-0">
            {i < steps.length - 1 && <span aria-hidden className={`absolute top-4 left-[7px] h-full w-0.5 ${i < current ? 'bg-thread' : 'bg-stone'}`} />}
            <span aria-hidden className={`relative mt-1 size-4 shrink-0 rounded-full border-2 ${state === 'Done' ? 'border-thread bg-thread' : state === 'Now' ? 'knot-pulse border-impact bg-impact' : 'border-stone bg-bg'}`} />
            <span className={state === 'Waiting' ? 'text-light' : 'text-ink'}>
              <span className="sr-only">{state}: </span>
              <strong className="font-display">{name}</strong>
              <span className="block text-sm text-soft">{text}</span>
            </span>
          </li>
        )
      })}
    </ol>
  )
}

// Down the left over a dark gradient, no card.
export function Indexing({ repo, progress }: { repo: string; progress: Progress | null }) {
  const current = STEPS.findIndex(([stage]) => stage === progress?.stage)  // -1 while pending: nothing started yet
  const [tip, setTip] = useState(0)
  useEffect(() => {
    const t = setInterval(() => setTip((i) => (i + 1) % TIPS.length), TIP_MS)
    return () => clearInterval(t)
  }, [])
  const say = (l: Line) => (typeof l === 'string' ? l : l(progress ?? { stage: '' }))
  return (
    <Scene image="indexing" built={builtShare(progress)} bare>
      <h2 className="text-2xl">Building the city</h2>
      <p className="font-mono text-sm break-all text-soft">{repo}</p>
      {progress?.stage === 'pending' && <p role="status">Waiting for its turn: Ariadne builds one city at a time.</p>}
      <Stepper label="Indexing steps" current={current}
        steps={STEPS.map(([, name, waiting, now, done], i) => [name, say(i < current ? done : i === current ? now : waiting)])} />
      <p className="border-t-2 border-slate pt-3 text-sm text-soft" aria-live="polite"><span className="label mr-2 text-impact">Tip</span>{TIPS[tip]}</p>
    </Scene>
  )
}

// Over about 20,000 files: which part first? Each button builds that folder as a city of its own.
export function PickPart({ url, error, parts, onPick, onRetry }: { url: string; error: string; parts: Part[]; onPick: (url: string) => void; onRetry: () => void }) {
  return (
    <Scene image="problem">
      <h2 className="text-2xl">Which part should I build first?</h2>
      <p role="status">{error}</p>
      <ul aria-label="Folders, biggest first" className="max-h-[40vh] space-y-2 overflow-y-auto p-1">
        {parts.map((p) => (
          <li key={p.path}>
            <button className="btn flex min-h-11 w-full items-center justify-between gap-4 text-left normal-case" onClick={() => onPick(repoOf(url) + PART + p.path)}>
              <span className="font-mono break-all">{p.path}/</span>
              <span className="shrink-0 text-soft">{p.files.toLocaleString('en')} files</span>
            </button>
          </li>
        ))}
      </ul>
      <button className="btn min-h-11 self-start" onClick={onRetry}>Try another link</button>
    </Scene>
  )
}

// One clear sentence per problem the backend reports; anything else falls through with its own message.
const PROBLEMS: [RegExp, string][] = [
  [/folder not found/i, "That folder isn't in this repo. It may have moved, or the link may have a typo."],
  [/not found|missing or private/i, "We couldn't find that repo on GitHub. It may be private, or the link may have a typo."],
  [/no readable text files/i, "There's nothing Ariadne can read here: this repo has no code or text files."],
  [/not a github repo url/i, "That doesn't look like a GitHub repo link."],
  [/too many requests/i, "Too many new repos just now. Wait a little and try again, or open an example."],
]

export function Problem({ error, onAgain, onRetry, onExample }: { error: string; onAgain: () => void; onRetry: () => void; onExample: (url: string) => void }) {
  // Nothing wrong with the repo: the message says what happened and what to do.
  const keyless = wantsKey(error), unbuilt = /build it now/i.test(error), passing = unbuilt || /try again/i.test(error)  // unbuilt: from a shared link
  const sentence = PROBLEMS.find(([re]) => re.test(error))?.[1] ?? (keyless || passing ? error : "Ariadne couldn't build this city.")
  return (
    <Scene image="problem">
      <h2 className="text-2xl">{keyless ? 'This city needs a Gemini key' : passing ? "This city isn't built yet" : "This city can't be built"}</h2>
      <p role="alert">{sentence}</p>
      {!passing && !keyless && (
        <div className="text-sm text-light">
          <p className="label mb-1">Other common reasons</p>
          <ul className="list-disc space-y-0.5 pl-5">
            <li>The repo is private (Ariadne reads public repos only)</li>
            <li>The owner or repo name has a typo</li>
            <li>The repo holds only binaries (images, archives, builds)</li>
          </ul>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {keyless && <button className="btn-primary min-h-11" onClick={openKeyDialog}>Add your Gemini key</button>}
        {passing && <button className={`${keyless ? 'btn' : 'btn-primary'} min-h-11`} onClick={onAgain}>{unbuilt ? 'Build the city' : 'Try again'}</button>}
        <button className={`${passing || keyless ? 'btn' : 'btn-primary'} min-h-11`} onClick={onRetry}>Try another link</button>
        <button className="btn min-h-11" onClick={() => onExample(`https://github.com/${EXAMPLES[0]}`)}>Open an example</button>
      </div>
    </Scene>
  )
}
