import { useEffect, useState } from 'react'
import { useReducedMotion } from './useReducedMotion'

const DOTS = ['bg-thread', 'bg-impact', 'bg-glow']

// Three pixels that blink in turn, in the thread's colours; still with reduced motion.
function Dots() {
  const reduced = useReducedMotion()
  return (
    <span aria-hidden className="flex shrink-0 gap-1">
      {DOTS.map((color, i) => (
        <span key={color} className={`size-2 ${color} ${reduced ? '' : 'busy-dot'}`} style={{ animationDelay: `${i * 160}ms` }} />
      ))}
    </span>
  )
}

// Says Ariadne is working, in plain words. It waits `delay` ms before showing, so quick answers don't flicker;
// the live region is there from the start, so screen readers hear the words when they appear.
// `slow` replaces the words after SLOW_MS, so a long wait doesn't look stuck.
// `overlay` centres it over a big area (the graph, the 3D view); otherwise it sits inline in a panel.
const SLOW_MS = 10_000

export default function Busy({ label, slow, overlay = false, delay = 150 }: { label: string; slow?: string; overlay?: boolean; delay?: number }) {
  const [shown, setShown] = useState(delay <= 0)
  useEffect(() => {
    if (delay <= 0) return
    const t = setTimeout(() => setShown(true), delay)
    return () => clearTimeout(t)
  }, [delay])
  const [late, setLate] = useState(false)
  useEffect(() => {
    if (!slow) return
    const t = setTimeout(() => setLate(true), SLOW_MS)
    return () => clearTimeout(t)
  }, [slow])
  const body = shown && <><Dots /><span>{late && slow ? slow : label}</span></>
  if (overlay) {
    return (
      <div role="status" aria-live="polite" className="pointer-events-none absolute inset-0 z-20 grid place-items-center">
        {shown && <p className="panel flex items-center gap-3 px-4 py-3 font-display font-semibold">{body}</p>}
      </div>
    )
  }
  return <p role="status" aria-live="polite" className="flex min-h-6 items-center gap-2 text-sm text-soft">{body}</p>
}
