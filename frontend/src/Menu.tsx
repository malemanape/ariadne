import { useEffect, useRef, useState, type KeyboardEvent } from 'react'

export type MenuItem = { name: string; go: () => void; checked?: boolean }

const ITEM = '[role^="menuitem"]'

// The top bar's Menu: a button that opens a short list of actions (WAI-ARIA menu button).
// Up / Down / Home / End move, Tab moves on too; Esc closes and focus goes back to the button.
export default function Menu({ items }: { items: MenuItem[] }) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  useEffect(() => { if (open) root.current?.querySelector<HTMLElement>(ITEM)?.focus() }, [open])
  useEffect(() => {
    if (!open) return
    const away = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false) }
    addEventListener('pointerdown', away)
    return () => removeEventListener('pointerdown', away)
  }, [open])

  const close = () => {
    setOpen(false)
    button.current?.focus()
  }
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && open) close()
    else if (!open && e.key === 'ArrowDown') setOpen(true)
    else if (open) {
      const all = [...root.current!.querySelectorAll<HTMLElement>(ITEM)]
      const at = all.indexOf(document.activeElement as HTMLElement)
      const to = ({ ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: -1 } as Record<string, number>)[e.key]
      if (to === undefined) return
      all[(to + all.length) % all.length].focus()
    } else return
    e.preventDefault()
    e.stopPropagation()
  }

  return (
    <div ref={root} className="relative" onKeyDown={onKey}
      onBlur={(e) => { if (!root.current?.contains(e.relatedTarget as Node | null)) setOpen(false) }}>
      <button ref={button} className="btn flex min-h-11 items-center gap-2" aria-haspopup="menu" aria-expanded={open} aria-controls="menu"
        onClick={() => setOpen(!open)}>
        <span aria-hidden>☰</span>Menu
      </button>
      {open && (
        <div id="menu" role="menu" aria-label="Menu" className="panel absolute top-full right-0 z-50 mt-1 flex w-56 flex-col py-1">
          {items.map((it) => (
            <button key={it.name} role={it.checked === undefined ? 'menuitem' : 'menuitemcheckbox'} aria-checked={it.checked}
              className="label flex min-h-11 items-center px-3 text-left text-ink hover:bg-slate focus-visible:bg-slate"
              onClick={() => { close(); it.go() }}>
              {it.name}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
