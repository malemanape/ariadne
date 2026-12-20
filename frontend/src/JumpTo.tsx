import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import Busy from './Busy'
import { fileName } from './steps'
import { trapTab } from './trap'
import type { RepoMap } from './three/scene'

export type Hit = { id: string; kind: 'FILE' | 'CLASS' | 'FUNCTION'; name: string; path: string }
const MAX = 8

// One search box over the dimmed view (Ctrl K / Cmd K): file, class and function names from /map, no network call.
// ↑ ↓ choose, Enter goes there, Esc closes.
export default function JumpTo({ map, loading = false, onGo, onClose }: {
  map: RepoMap | null; loading?: boolean  // loading: /map isn't here yet, so there is nothing to search
  onGo: (hit: Hit) => void; onClose: () => void
}) {
  const [q, setQ] = useState('')
  const [at, setAt] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null  // focus goes back where it was on close
    input.current?.focus()
    return () => back?.focus?.()
  }, [])

  const all = useMemo(() => (map?.files ?? []).flatMap((f): Hit[] => [
    { id: f.id, kind: 'FILE', name: fileName(f.path), path: f.path },
    ...f.sections.flatMap((s): Hit[] => [
      ...(s.class ? [{ id: s.class.id, kind: 'CLASS' as const, name: s.class.name, path: f.path }] : []),
      ...s.functions.map((fn) => ({ id: fn.id, kind: 'FUNCTION' as const, name: s.class ? `${s.class.name}.${fn.name}` : fn.name, path: f.path })),
    ]),
  ]), [map])
  const needle = q.trim().toLowerCase()
  // Names that start with it first, then any that contain it; shorter names first.
  const hits = needle ? all.filter((h) => h.name.toLowerCase().includes(needle))
    .sort((a, b) => Number(!a.name.toLowerCase().startsWith(needle)) - Number(!b.name.toLowerCase().startsWith(needle)) || a.name.length - b.name.length)
    .slice(0, MAX) : []
  const pick = Math.min(at, Math.max(0, hits.length - 1))

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') onClose()
    else if (e.key === 'ArrowDown') setAt((pick + 1) % Math.max(1, hits.length))
    else if (e.key === 'ArrowUp') setAt((pick - 1 + hits.length) % Math.max(1, hits.length))
    else if (e.key === 'Enter' && hits[pick]) onGo(hits[pick])
    else return trapTab(e)
    e.preventDefault()
  }
  const mark = (name: string) => {
    const i = name.toLowerCase().indexOf(needle)
    return i < 0 ? name : <>{name.slice(0, i)}<mark className="bg-impact text-bg">{name.slice(i, i + needle.length)}</mark>{name.slice(i + needle.length)}</>
  }

  return (
    <div className="fixed inset-0 z-50 bg-bg/60 pt-[15vh]" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div role="dialog" aria-modal="true" aria-label="Jump to a file or function" onKeyDown={onKey}
        className="mx-auto w-[min(600px,92vw)] border-2 border-impact bg-navy shadow-[6px_6px_0_var(--color-bg)]">
        <label className="flex items-center gap-3 border-b-2 border-slate px-4 py-3">
          <span aria-hidden className="text-lg text-impact">⌕</span>
          <span className="sr-only">Search</span>
          <input ref={input} value={q} onChange={(e) => { setQ(e.target.value); setAt(0) }} aria-label="Search files, classes and functions"
            role="combobox" aria-expanded={hits.length > 0} aria-controls="jump-results" aria-activedescendant={hits[pick] ? `jump-${pick}` : undefined}
            placeholder="A file, class or function name" className="min-h-8 flex-1 bg-transparent font-display text-lg font-semibold text-ink outline-none placeholder:text-light" />
        </label>
        <ul id="jump-results" role="listbox" aria-label="Results" className="max-h-[50vh] overflow-y-auto">
          {hits.map((h, i) => (
            <li key={h.id} id={`jump-${i}`} role="option" aria-selected={i === pick} onMouseEnter={() => setAt(i)} onClick={() => onGo(h)}
              className={`flex cursor-pointer items-baseline gap-3 px-4 py-2 ${i === pick ? 'bg-slate' : ''}`}>
              <span className="label w-20 shrink-0 text-light">{h.kind}</span>
              <span className="font-mono font-semibold">{mark(h.name)}</span>
              <span className="ml-auto truncate font-mono text-sm text-light">{h.path}</span>
            </li>
          ))}
          {loading && <li className="px-4 py-3"><Busy label="Reading the file list…" /></li>}
          {needle && hits.length === 0 && !loading && <li className="px-4 py-3 text-sm text-soft">No file, class or function named like “{q.trim()}”.</li>}
        </ul>
        <div className="flex gap-4 border-t-2 border-slate px-4 py-2.5 text-sm text-light">
          <span>↑ ↓ choose</span><span>Enter: go there</span><span>Esc: close</span>
        </div>
      </div>
    </div>
  )
}
