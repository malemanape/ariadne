import { useState, type CSSProperties, type Ref } from 'react'
import type { ThreadStep } from './Graph'
import { fileName, stepName, stepPlace, stepRuns } from './steps'

type State = 'done' | 'current' | 'next'
// pin: placed by left/top and centred there (3D); flow: laid out by its parent (2D, beside the card).
type At = 'pin' | 'flow'
const AT: Record<At, string> = { pin: 'knot absolute top-0 left-0', flow: 'relative' }
const FILL: Record<State, string> = { done: 'bg-thread', current: 'knot-pulse bg-impact', next: 'bg-cream' }

// One numbered knot on the thread, HTML over the view so it stays crisp and clickable (spec: The thread stands out).
// Done knots in `thread`, the current one bigger in `impact` with a pulsing ring, upcoming ones cream.
// Hover or focus shows "Step N · file", the name and its summary when known; click goes to the step.
export default function Knot({ n, step, state, summary, onGo, style, ref, at = 'pin' }: {
  n: number; step: ThreadStep; state: State
  summary?: string | null; onGo: () => void; style?: CSSProperties; ref?: Ref<HTMLButtonElement>; at?: At
}) {
  const [open, setOpen] = useState(false)
  const current = state === 'current'
  const file = fileName(step.file_path)
  return (
    <button ref={ref} type="button" onClick={onGo} data-knot={n}
      onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)} onFocus={() => setOpen(true)} onBlur={() => setOpen(false)}
      aria-label={`Step ${n}: ${stepPlace(step)}${current ? ' (current)' : ''}`} aria-current={current ? 'step' : undefined}
      className={`${AT[at]} pointer-events-auto grid place-items-center rounded-full border-3 border-bg p-0 font-display font-bold text-bg ${FILL[state]} ${current ? 'size-10 text-[17px]' : 'size-7 text-sm'}`}
      style={style}>
      {n}
      {open && (
        <span role="tooltip" className="absolute top-1/2 left-full ml-3 w-64 -translate-y-1/2 border-2 border-bg bg-ink px-3 py-2 text-left font-sans text-sm font-normal text-bg shadow-[4px_4px_0_var(--color-bg)]">
          <span className="label block text-wine">Step {n} · {file}</span>
          <span className="my-0.5 block font-mono text-sm font-semibold">{stepName(step)}</span>
          <span className="block leading-snug text-slate">{summary || (current ? 'You are here.' : 'Click to go here.')}</span>
        </span>
      )}
    </button>
  )
}

export type KnotStep = { n: number; step: ThreadStep; state: State }

// Several steps on one place: a single badge ("1·3–6") instead of knots piled on each other. Click it to pick a step.
export function KnotGroup({ steps, summary, onGo, style, ref, at = 'pin' }: {
  steps: KnotStep[]; summary?: string | null; onGo: (n: number) => void; style?: CSSProperties; ref?: Ref<HTMLDivElement>; at?: At
}) {
  const [open, setOpen] = useState(false)
  const here = steps.find((s) => s.state === 'current')
  const state: State = here ? 'current' : steps.some((s) => s.state === 'done') ? 'done' : 'next'
  const runs = stepRuns(steps.map((s) => s.n), here?.n)
  const file = fileName(steps[0].step.file_path)
  const go = (n: number) => { setOpen(false); onGo(n) }
  return (
    <div ref={ref} className={`${AT[at]} pointer-events-auto`} style={style}
      onKeyDown={(e) => { if (e.key === 'Escape' && open) { e.stopPropagation(); setOpen(false) } }}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false) }}>
      <button type="button" aria-expanded={open} aria-current={here ? 'step' : undefined} onClick={() => setOpen(!open)}
        aria-label={`Steps ${runs.join(', ')}: ${file}${here ? ` (step ${here.n} current)` : ''}`}
        className={`flex h-8 items-center gap-0.5 rounded-full border-3 border-bg px-2 font-display text-sm font-bold whitespace-nowrap text-bg ${FILL[state]}`}>
        {runs.map((r, i) => (
          <span key={r} className="flex items-center gap-0.5">
            {i > 0 && <span aria-hidden>·</span>}
            <span className={String(here?.n) === r ? 'rounded-full bg-bg px-1.5 text-impact' : ''}>{r}</span>
          </span>
        ))}
      </button>
      {open && (
        <ul aria-label={`Steps on ${file}`} className="absolute top-full left-0 z-10 mt-2 w-64 border-2 border-bg bg-ink p-1 text-bg shadow-[4px_4px_0_var(--color-bg)]">
          {summary && <li className="px-2 py-1 text-sm leading-snug text-slate">{summary}</li>}
          {steps.map((s) => (
            <li key={s.n}>
              <button type="button" onClick={() => go(s.n)} aria-current={s.state === 'current' ? 'step' : undefined}
                className="flex min-h-11 w-full items-center gap-2 px-2 text-left text-sm hover:bg-cream aria-[current=step]:bg-impact">
                <span className={`grid size-6 shrink-0 place-items-center rounded-full font-display font-bold ${FILL[s.state].replace('knot-pulse ', '')}`}>{s.n}</span>
                <span className="truncate font-mono font-semibold">{stepName(s.step)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
