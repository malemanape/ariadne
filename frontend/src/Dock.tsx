import { useState } from 'react'
import type { Move } from './moves'

const BUTTONS: [Move, string, string, string][] = [
  ['zoom-in', 'Zoom in', '+', '+'],
  ['zoom-out', 'Zoom out', '−', '−'],
  ['turn-left', 'Turn left', 'Q', '⟲'],
  ['turn-right', 'Turn right', 'E', '⟳'],
  ['home', 'Show everything', 'Home', '⌂'],
]
const SEEN = 'ariadne.moves'

// The on-screen controls of the 3D view, bottom right, with the corner map beside them. "How to move" opens by itself
// the first time and stays behind the ? after.
export default function Dock({ onMove, children }: { onMove: (move: Move) => void; children?: React.ReactNode }) {
  const [help, setHelp] = useState(() => localStorage.getItem(SEEN) !== 'seen')
  const close = () => {
    setHelp(false)
    localStorage.setItem(SEEN, 'seen')
  }
  return (
    <div className="pointer-events-none absolute right-3 bottom-3 z-20 flex items-end gap-3 *:pointer-events-auto">
      <div className="flex flex-col items-end gap-3">
        {help && (
          <section id="how-to-move" aria-label="How to move" className="w-72 border-2 border-bg bg-ink px-3.5 py-3 text-sm leading-normal text-bg shadow-[4px_4px_0_var(--color-bg)]">
            <h2 className="label mb-2 text-wine">How to move</h2>
            <ul className="space-y-1.5">
              <li><b>Drag</b> to move around</li>
              <li><b>Scroll</b> or pinch to zoom</li>
              <li><b>Click</b> a building or island to open it</li>
              <li><b>Esc</b> or Back to go up a level</li>
              <li><b aria-hidden>⟲ ⟳</b> <span className="sr-only">Q and E</span> to turn the view</li>
            </ul>
            <p className="mt-2 border-t border-light pt-2">Keys: arrows or WASD move, + and − zoom, Q and E turn, Home shows everything, Tab and Enter open.</p>
            <button className="btn-primary mt-2 min-h-11" onClick={close}>Got it</button>
          </section>
        )}
        {children}
      </div>
      <div role="toolbar" aria-label="View controls" aria-orientation="vertical" className="flex flex-col gap-1.5 border-2 border-stone bg-bg/90 p-1.5">
        {BUTTONS.map(([move, name, key, icon]) => (
          <button key={move} aria-label={name} title={`${name} (${key})`} onClick={() => onMove(move)}
            className="grid size-11 place-items-center border-2 border-stone bg-navy font-display text-lg font-bold hover:border-ink">
            <span aria-hidden>{icon}</span>
          </button>
        ))}
        <button aria-label="How to move" title="How to move" aria-expanded={help} aria-controls="how-to-move" onClick={() => (help ? close() : setHelp(true))}
          className="grid size-11 place-items-center border-2 border-stone bg-slate font-display text-lg font-bold hover:border-ink">
          <span aria-hidden>?</span>
        </button>
      </div>
    </div>
  )
}
