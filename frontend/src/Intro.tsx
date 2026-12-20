import { useEffect, useRef, useState } from 'react'

// First visit: three short speech bubbles from Ariadne over the view. Next and Skip are always visible, dots show
// progress. Shown once (localStorage); "How it works" in the Menu opens it again.
const INTRO_KEY = 'ariadne.intro'  // App.tsx reads it too
const BUBBLES = [
  ['The city', 'This is the repo as a city. Each island is a folder, each building a file, and the floors inside are its classes.'],
  ['Ask', 'Type a question about the code in the side panel, like “How does a token get signed?”.'],
  ['The thread', 'The answer lights up a thread: a numbered path through the code. Follow it knot by knot with the , and . keys or the step bar.'],
] as const

export default function Intro({ onClose }: { onClose: () => void }) {
  const [at, setAt] = useState(0)
  const next = useRef<HTMLButtonElement>(null)
  useEffect(() => next.current?.focus(), [at])
  const done = () => {
    localStorage.setItem(INTRO_KEY, 'seen')
    onClose()
  }
  const [title, text] = BUBBLES[at]
  const last = at === BUBBLES.length - 1
  return (
    <div role="dialog" aria-modal="false" aria-labelledby="intro-title" onKeyDown={(e) => e.key === 'Escape' && done()}
      className="absolute bottom-24 left-1/2 z-40 w-[min(340px,90%)] -translate-x-1/2 border-2 border-bg bg-ink p-4 text-bg shadow-[4px_4px_0_var(--color-bg)]">
      <span aria-hidden className="absolute -bottom-4 left-10 border-x-[10px] border-t-[16px] border-x-transparent border-t-ink" />
      <p id="intro-title" className="label text-wine">{at + 1} of {BUBBLES.length} · {title}</p>
      <p className="mt-2 text-[15px] leading-normal">{text}</p>
      <div className="mt-3 flex items-center gap-2">
        {BUBBLES.map((_, i) => <span key={i} aria-hidden className={`size-2.5 ${i <= at ? 'bg-thread' : 'bg-soft'}`} />)}
        <button className="ml-auto min-h-10 px-3 text-sm font-semibold text-navy underline-offset-2 hover:underline" onClick={done}>Skip</button>
        <button ref={next} className="min-h-10 border-2 border-bg bg-thread px-4 font-display text-sm font-bold text-bg" onClick={() => (last ? done() : setAt(at + 1))}>
          {last ? 'Done' : 'Next'}
        </button>
      </div>
    </div>
  )
}
