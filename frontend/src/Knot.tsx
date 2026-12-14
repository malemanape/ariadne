import { useState, type CSSProperties, type Ref } from 'react'
import type { ThreadStep } from './Graph'
import { fileName, stepName, stepPlace } from './steps'

// One numbered knot on the thread, HTML over the view so it stays crisp and clickable (spec: The thread stands out).
// Done knots in `thread`, the current one bigger in `impact` with a pulsing ring, upcoming ones cream.
// Hover or focus shows "Step N · file", the name and its summary when known; click goes to the step.
export default function Knot({ n, step, state, summary, onGo, style, ref }: {
  n: number; step: ThreadStep; state: 'done' | 'current' | 'next'
  summary?: string | null; onGo: () => void; style?: CSSProperties; ref?: Ref<HTMLButtonElement>
}) {
  const [open, setOpen] = useState(false)
  const current = state === 'current'
  const file = fileName(step.file_path)
  return (
    <button ref={ref} type="button" onClick={onGo} data-knot={n}
      onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)} onFocus={() => setOpen(true)} onBlur={() => setOpen(false)}
      aria-label={`Step ${n}: ${stepPlace(step)}${current ? ' (current)' : ''}`} aria-current={current ? 'step' : undefined}
      className={`knot pointer-events-auto absolute top-0 left-0 grid place-items-center rounded-full border-3 border-bg p-0 font-display font-bold text-bg ${current ? 'knot-pulse size-10 bg-impact text-[17px]' : `size-7 text-[13px] ${state === 'done' ? 'bg-thread' : 'bg-cream'}`}`}
      style={style}>
      {n}
      {open && (
        <span role="tooltip" className="absolute top-1/2 left-full ml-3 w-64 -translate-y-1/2 border-2 border-bg bg-ink px-3 py-2 text-left font-sans text-[13px] font-normal text-bg shadow-[4px_4px_0_var(--color-bg)]">
          <span className="label block text-wine">Step {n} · {file}</span>
          <span className="my-0.5 block font-mono text-sm font-semibold">{stepName(step)}</span>
          <span className="block leading-snug text-slate">{summary || (current ? 'You are here.' : 'Click to go here.')}</span>
        </span>
      )}
    </button>
  )
}
