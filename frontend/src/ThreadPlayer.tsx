import { useEffect, useState } from 'react'
import { useReducedMotion } from './useReducedMotion'

const TICK_MS = 1200
const BTN = 'rounded border border-neutral-300 px-2 text-xs text-neutral-600 hover:bg-neutral-100 disabled:opacity-40'

// Steps through an answer's thread on the graph. `step` undefined = the whole thread is shown.
// With reduced motion there is no autoplay: the whole thread shows, and back / next still work.
export default function ThreadPlayer({ total, step, onStep }: {
  total: number; step: number | undefined; onStep: (step: number | undefined) => void
}) {
  const reduced = useReducedMotion()
  const [playing, setPlaying] = useState(false)
  const current = step ?? total
  const running = playing && !reduced && current < total

  useEffect(() => {
    if (!running) return
    const t = setTimeout(() => onStep(current + 1), TICK_MS)
    return () => clearTimeout(t)
  }, [running, current, onStep])

  const go = (s: number | undefined) => {
    setPlaying(false)
    onStep(s)
  }
  const play = () => {
    if (current >= total) onStep(1)  // replay from the start
    setPlaying(true)
  }

  return (
    <div role="group" aria-label="Play the thread" className="flex flex-wrap items-center gap-1">
      <button className={BTN} onClick={() => go(Math.max(1, current - 1))} disabled={current <= 1} aria-label="Previous step">‹</button>
      {!reduced && (running
        ? <button className={BTN} onClick={() => setPlaying(false)}>Pause</button>
        : <button className={BTN} onClick={play}>Play</button>)}
      <button className={BTN} onClick={() => go(Math.min(total, current + 1))} disabled={current >= total} aria-label="Next step">›</button>
      <span aria-live="polite" className="text-xs text-neutral-500">
        {step === undefined ? `All ${total} steps` : `Step ${current} of ${total}`}
      </span>
      {step !== undefined && <button className={BTN} onClick={() => go(undefined)}>Show all</button>}
    </div>
  )
}
