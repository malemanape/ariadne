import { useState } from 'react'
import type { ThreadStep } from './Graph'
import { fileName, stepName } from './steps'
import type { RepoMap } from './three/scene'

// Under an answer: what it was based on (click to light those files in the view), then three follow-ups made from
// the parsed graph, never by the LLM: who calls the current function, what may break if it changes, and its file.
export default function NextSteps({ read, steps, current, map, lit, onLight, onBlast, onInside, onOpen }: {
  read?: { chunks: number; files: string[] }
  steps: ThreadStep[]; current: number  // 0-based
  map: RepoMap | null; lit: boolean
  onLight: () => void; onBlast: (id: string) => void; onInside: (path: string) => void; onOpen: (id: string) => void
}) {
  const [callers, setCallers] = useState(false)
  const here = steps[current]
  const fn = here?.kind === 'function' ? here : [...steps].reverse().find((s) => s.kind === 'function')
  const names = new Map((map?.files ?? []).flatMap((f) => f.sections.flatMap((s) => s.functions.map((x) => [x.id, { name: s.class ? `${s.class.name}.${x.name}` : x.name, path: f.path }] as const))))
  const calledBy = fn ? (map?.calls ?? []).filter((e) => e.target_id === fn.node_id).flatMap((e) => (names.has(e.source_id) ? [{ id: e.source_id, ...names.get(e.source_id)! }] : [])) : []
  const button = 'flex min-h-11 w-full items-center gap-2 border-2 bg-bg px-3 py-2 text-left text-sm hover:bg-slate'
  return (
    <div className="space-y-3">
      {read && read.chunks > 0 && (
        <button className="flex items-center gap-2 text-left text-sm text-impact hover:text-ink aria-pressed:underline" aria-pressed={lit} onClick={onLight}
          title={lit ? 'Stop lighting these files' : 'Light these files in the view'}>
          <span aria-hidden>≡</span>Based on {read.chunks} {read.chunks === 1 ? 'piece' : 'pieces'} of code in {read.files.length} {read.files.length === 1 ? 'file' : 'files'}
        </button>
      )}
      {here && (
        <div className="space-y-2">
          <p className="label text-light">Next</p>
          {fn && (
            <>
              <button className={`${button} border-sky`} aria-expanded={callers} onClick={() => setCallers(!callers)}>
                <span aria-hidden className="size-2.5 shrink-0 bg-sky" /><span className="min-w-0">What calls <code className="font-mono wrap-anywhere">{stepName(fn)}</code>?</span>
              </button>
              {callers && (calledBy.length ? (
                <ul className="ml-4 space-y-1 font-mono text-sm" aria-label={`What calls ${stepName(fn)}`}>
                  {calledBy.map((c) => <li key={c.id}><button className="link" onClick={() => onOpen(c.id)}>{c.name}()</button> <span className="text-light">in {fileName(c.path)}</span></li>)}
                </ul>
              ) : <p className="ml-4 text-sm text-soft">No call to it was found in the parsed code (it may be called from outside the repo).</p>)}
            </>
          )}
          <button className={`${button} border-impact`} onClick={() => onBlast((fn ?? here).node_id)}>
            <span aria-hidden className="size-2.5 shrink-0 bg-impact" />What breaks if this changes?
          </button>
          <button className={`${button} border-lime`} onClick={() => onInside(here.file_path)}>
            <span aria-hidden className="size-2.5 shrink-0 bg-lime" /><span className="min-w-0">Show me inside <code className="font-mono wrap-anywhere">{fileName(here.file_path)}</code></span>
          </button>
        </div>
      )}
    </div>
  )
}
