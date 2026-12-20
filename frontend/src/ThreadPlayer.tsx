import { useEffect, useState } from 'react'
import type { ThreadStep } from './Graph'
import { notForUs } from './moves'
import { stepPlace } from './steps'
import { useReducedMotion } from './useReducedMotion'

const TICK_MS = 2600  // long enough for the camera to settle and the step's name to be read
const JUMP_MS = 5000  // in 3D, a step in another folder: out to the islands, across and in again
const folder = (s?: ThreadStep) => s?.file_path.slice(0, s.file_path.lastIndexOf('/') + 1)

// The yarn ribbon under the view: where the thread is, a knot per step, and the controls. `step` undefined = the
// whole thread is shown. With reduced motion there is no autoplay: the whole thread shows, and back / next still work.
export default function ThreadPlayer({ steps, step, onStep, autoplay = false, focus = false, onFocus, arrows = true }: {
  steps: ThreadStep[]; step: number | undefined; onStep: (step: number | undefined) => void
  autoplay?: boolean  // start playing on mount
  focus?: boolean; onFocus?: (on: boolean) => void  // dim everything but the thread
  arrows?: boolean  // ← → step too; off in the 3D view, where they move the camera
}) {
  const total = steps.length
  const reduced = useReducedMotion()
  const [playing, setPlaying] = useState(autoplay)
  const current = step ?? total
  const running = playing && !reduced && current < total

  const jumped = !arrows && current > 1 && folder(steps[current - 2]) !== folder(steps[current - 1])
  useEffect(() => {
    if (!running) return
    const t = setTimeout(() => onStep(current + 1), jumped ? JUMP_MS : TICK_MS)
    return () => clearTimeout(t)
  }, [running, current, onStep, jumped])

  const go = (s: number | undefined) => {
    setPlaying(false)
    onStep(s)
  }
  // , and . or Page Up and Page Down (what clickers send) walk the steps, F focuses the thread; never while typing.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (notForUs(e)) return
      const prev = e.key === ',' || e.key === 'PageUp' || (arrows && e.key === 'ArrowLeft')
      const next = e.key === '.' || e.key === 'PageDown' || (arrows && e.key === 'ArrowRight')
      if (prev && current > 1) { setPlaying(false); onStep(current - 1) }
      else if (next && current < total) { setPlaying(false); onStep(current + 1) }
      else if ((e.key === 'f' || e.key === 'F') && onFocus) onFocus(!focus)
      else return
      e.preventDefault()
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [current, total, onStep, focus, onFocus, arrows])

  const play = () => {
    if (current >= total) onStep(1)  // replay from the start
    setPlaying(true)
  }

  return (
    <div role="group" aria-label="Play the thread" className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t-2 border-ink bg-navy px-3 py-1">
      <div className="flex items-center gap-1">
        <button className="btn min-h-11 min-w-11" onClick={() => go(Math.max(1, current - 1))} disabled={current <= 1} aria-label="Previous step">‹</button>
        {!reduced && (running
          ? <button className="btn-primary min-h-11 min-w-20" onClick={() => setPlaying(false)}>Pause</button>
          : <button className="btn-primary min-h-11 min-w-20" onClick={play}>Play</button>)}
        <button className="btn min-h-11 min-w-11" onClick={() => go(Math.min(total, current + 1))} disabled={current >= total} aria-label="Next step">›</button>
      </div>
      <p aria-live="polite" className="text-sm font-semibold">
        {step === undefined ? `All ${total} steps` : `Step ${current} of ${total} · ${stepPlace(steps[current - 1])}`}
      </p>
      {/* Never narrower than its dots: on a narrow bar they wrap to their own row instead of sliding under the buttons. */}
      <div className="flex min-w-fit flex-1 items-center">
        {steps.map((s, i) => {
          const n = i + 1, done = n <= current
          return (
            <div key={i} className={`flex items-center ${i ? 'flex-1' : ''}`}>
              {i > 0 && <span aria-hidden className={`h-1 flex-1 ${done ? 'bg-thread' : 'bg-stone'}`} />}
              <button onClick={() => go(n)} aria-label={`Step ${n}: ${stepPlace(s)}`} title={stepPlace(s)} className="grid size-11 place-items-center">
                <span aria-hidden className={`grid place-items-center rounded-full border-2 font-display text-sm leading-none font-bold ${n === step ? 'size-8 border-ink bg-thread text-bg' : done ? 'size-6 border-thread bg-thread text-bg' : 'size-6 border-light bg-navy text-ink'}`}>{n}</span>
              </button>
            </div>
          )
        })}
      </div>
      {step !== undefined && <button className="btn min-h-11" onClick={() => go(undefined)}>Show all</button>}
      {onFocus && (
        <button className={`min-h-11 ${focus ? 'btn-primary border-impact bg-impact' : 'btn'}`} aria-pressed={focus} onClick={() => onFocus(!focus)} title="Dim everything but the thread (F)" aria-keyshortcuts="F">
          Only the thread <kbd aria-hidden className="ml-1 font-mono text-sm">F</kbd>
        </button>
      )}
    </div>
  )
}
