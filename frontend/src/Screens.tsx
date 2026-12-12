import type { FormEvent, ReactNode } from 'react'

// Small, well-known Python repos: under 100 nodes each, so one embedding batch.
const EXAMPLES = ['pallets/itsdangerous', 'pallets/markupsafe', 'pallets-eco/blinker']

export type Progress = { stage: string; done?: number; total?: number; files?: number; error?: string }

// shortcut: the renders in docs/design/screens stand in for the live scenes until Phase 7 (7.1, 7.7) builds them.
function Scene({ image, children }: { image: string; children: ReactNode }) {
  return (
    <section
      className="grid min-h-[80vh] place-items-center bg-bg bg-cover bg-center p-4 [image-rendering:pixelated]"
      style={{ backgroundImage: `url(/screens/${image}.png)` }}
    >
      <div className="panel w-full max-w-md space-y-4 p-5">{children}</div>
    </section>
  )
}

function Examples({ onPick }: { onPick: (repo: string) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm text-light">
      <span className="label">Try</span>
      {EXAMPLES.map((e) => (
        <button key={e} type="button" className="min-h-11 border-2 border-stone bg-slate px-2 font-mono text-xs hover:border-ink" onClick={() => onPick(e)}>
          {e}
        </button>
      ))}
    </div>
  )
}

export function Start({ url, onUrl, onBuild }: { url: string; onUrl: (url: string) => void; onBuild: (url: string) => void }) {
  function submit(e: FormEvent) {
    e.preventDefault()
    onBuild(url)
  }
  return (
    <Scene image="start">
      <h2 className="text-2xl">Understand any codebase</h2>
      <p className="text-soft">Paste a public repo on GitHub: code, docs or skills. Ariadne builds it into a city you can explore, then answers questions by lighting up the thread through the code.</p>
      <form onSubmit={submit} className="flex flex-col gap-2 sm:flex-row">
        <label htmlFor="url" className="sr-only">GitHub repo link</label>
        <input id="url" className="field min-h-11 flex-1" placeholder="https://github.com/owner/repo" value={url} onChange={(e) => onUrl(e.target.value)} required />
        <button className="btn-primary min-h-11">Build the city</button>
      </form>
      <Examples onPick={(r) => onBuild(`https://github.com/${r}`)} />
    </Scene>
  )
}

const STEPS = [
  ['fetching', 'Fetch', 'Download the code and text files from GitHub'],
  ['parsing', 'Parse', 'Read every file into classes and functions'],
  ['embedding', 'Embed', 'Index the code so questions can find it'],
  ['linking', 'Link', 'Connect imports, calls and routes'],
] as const

export function Indexing({ repo, progress }: { repo: string; progress: Progress | null }) {
  const current = STEPS.findIndex(([stage]) => stage === progress?.stage)  // -1 while pending: nothing started yet
  const embedding = progress?.stage === 'embedding' && progress.total
  return (
    <Scene image="indexing">
      <h2 className="text-2xl">Building the city</h2>
      <p className="font-mono text-sm break-all text-soft">{repo}</p>
      <ol aria-label="Indexing steps" className="space-y-2">
        {STEPS.map(([stage, name, what], i) => {
          const state = i < current ? 'Done' : i === current ? 'Now' : 'Waiting'
          return (
            <li key={stage} aria-current={state === 'Now' ? 'step' : undefined} className="flex items-baseline gap-3">
              <span className={`label w-16 shrink-0 ${state === 'Now' ? 'bg-thread px-1 text-bg' : state === 'Done' ? 'text-lime' : 'text-light'}`}>{state}</span>
              <span className={state === 'Waiting' ? 'text-light' : 'text-ink'}>
                <strong className="font-display">{name}</strong> · {what}
              </span>
            </li>
          )
        })}
      </ol>
      {progress?.files !== undefined && (
        <div className="space-y-1">
          <p className="label text-soft">
            {progress.files} files{embedding ? ` · ${progress.done} of ${progress.total} pieces indexed` : ''}
          </p>
          <progress className="h-2 w-full accent-thread" value={embedding ? progress.done : current >= 3 ? 1 : undefined} max={embedding ? progress.total : 1}>
            {progress.files} files
          </progress>
        </div>
      )}
    </Scene>
  )
}

// One clear sentence per problem the backend reports; anything else falls through with its own message.
const PROBLEMS: [RegExp, string][] = [
  [/not found|missing or private/i, "We couldn't find that repo on GitHub. It may be private, or the link may have a typo."],
  [/no readable text files/i, "There's nothing Ariadne can read here: this repo has no code or text files."],
  [/not a github repo url/i, "That doesn't look like a GitHub repo link."],
  [/too many requests/i, "Too many new repos just now. Wait a little and try again, or open an example."],
]

function problemSentence(error: string) {
  return PROBLEMS.find(([re]) => re.test(error))?.[1] ?? "Ariadne couldn't build this city."
}

export function Problem({ error, onRetry, onExample }: { error: string; onRetry: () => void; onExample: (url: string) => void }) {
  return (
    <Scene image="problem">
      <h2 className="text-2xl">This city can't be built</h2>
      <p role="alert">{problemSentence(error)}</p>
      <div className="text-sm text-light">
        <p className="label mb-1">Other common reasons</p>
        <ul className="list-disc space-y-0.5 pl-5">
          <li>The repo is private (Ariadne reads public repos only)</li>
          <li>The owner or repo name has a typo</li>
          <li>The repo holds only binaries (images, archives, builds)</li>
        </ul>
        <p className="mt-2 font-mono text-xs break-all">Details: {error}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button className="btn-primary min-h-11" onClick={onRetry}>Try another link</button>
        <button className="btn min-h-11" onClick={() => onExample(`https://github.com/${EXAMPLES[0]}`)}>Open an example</button>
      </div>
    </Scene>
  )
}
