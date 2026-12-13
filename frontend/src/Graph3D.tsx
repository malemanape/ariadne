import { useEffect, useMemo, useRef, useState } from 'react'
import { api } from './api'
import type { Impact, ThreadStep } from './Graph'
import { createCity, type City, type Place, type RepoMap } from './three/scene'
import { buildingOf, layout } from './three/layout'
import { marks, routesOn } from './three/marks'
import { methodColor } from './three/palette'
import { keyOf, roomOf } from './three/room'
import { useReducedMotion } from './useReducedMotion'

const ALL = '\n'  // the select's value for no island; a folder path can be "" (the root)
const ARCHIPELAGO: Place = { island: null, file: null }

type Hotspots = { files: Record<string, number> }

// The pixel-art 3D view: the same thread, blast radius and hotspots as the 2D graph, drawn as a city of keeps.
// Click a keep to open it (floors are classes, rooms are functions) and see it in the side panel.
export default function Graph3D({ repoId, thread, step, impact, heat, onSelect, pixel = 2 }: {
  repoId: string; thread: ThreadStep[]; step?: number; impact?: Impact | null
  heat: Hotspots | null; onSelect: (id: string) => void; pixel?: number
}) {
  const box = useRef<HTMLDivElement>(null)
  const [map, setMap] = useState<RepoMap | null>(null)
  const [error, setError] = useState('')
  const [city, setCity] = useState<City | null>(null)
  const [tip, setTip] = useState<{ text: string; x: number; y: number } | null>(null)
  const [place, setPlace] = useState<Place>(ARCHIPELAGO)
  const reduced = useReducedMotion()
  const select = useRef(onSelect)
  useEffect(() => { select.current = onSelect })
  const pixelRef = useRef(pixel)  // the city starts at the current size; later changes go through setPixel
  useEffect(() => { pixelRef.current = pixel })

  useEffect(() => {
    api<RepoMap>(`/repos/${repoId}/map`).then(setMap, (e: Error) => setError(e.message))
  }, [repoId])

  useEffect(() => {
    if (!map || !box.current) return
    const fileIds = new Set(map.files.map((f) => f.id))
    const c = createCity(box.current, map, {
      reduced,
      pixel: pixelRef.current,
      onPick: (id) => {
        if (fileIds.has(id)) c.enter(id)  // a keep: step inside; a room: just select it
        select.current(id)
      },
      onHover: (text, x, y) => setTip(text ? { text, x, y } : null),
      onPlace: setPlace,
    })
    setCity(c)
    return () => { c.dispose(); setCity(null); setPlace(ARCHIPELAGO) }
  }, [map, reduced])

  // The mode picks the mood and what glows: thread or tour steps, hotspots, or a blast radius (three/marks.ts).
  useEffect(() => {
    if (!city || !map) return
    const m = marks(map, { thread, step, impact, heat: heat?.files ?? null })
    city.setMood(m.mood)
    city.show(m)
    city.setThread(impact ? [] : m.walk)
    city.pulse(m.pulse)
  }, [city, map, thread, step, impact, heat])

  useEffect(() => { city?.setPixel(pixel) }, [city, pixel])

  useEffect(() => {
    if (!city || place.island === null) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') city.back() }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [city, place])

  const inside = map?.files.find((f) => f.id === place.file)
  const islands = useMemo(() => (map ? layout(map.files) : []), [map])
  const island = islands.find((i) => i.path === place.island)
  // One key row per method: every PUT or PATCH gate shares a colour, so they share a row.
  const methods = new Map<string, string[]>()
  for (const r of island && map ? routesOn(map, island) : []) {
    const m = r.name.split(' ')[0], same = methods.get(methodColor(r.name)) ?? []
    if (!same.includes(m)) methods.set(methodColor(r.name), [...same, m])
  }
  return (
    <div className="relative h-full w-full bg-bg">
      <div ref={box} className="h-full w-full" aria-label="3D view of the repo: each file is a building, each folder a platform" role="img" />
      {!map && <p className="absolute inset-0 grid place-items-center text-sm text-soft">{error || 'Building the city…'}</p>}
      {city && !inside && (
        <div className="absolute bottom-2 right-2 flex max-w-64 flex-col items-start gap-2 panel p-2 text-xs text-ink">
          <label className="flex flex-col gap-1">
            <span className="label text-light">Fly to an island</span>
            <select className="field min-h-11" value={place.island ?? ALL} onChange={(e) => city.flyTo(e.target.value === ALL ? null : e.target.value)}>
              <option value={ALL}>The whole archipelago</option>
              {islands.map((i) => <option key={i.path} value={i.path}>{i.name}</option>)}
            </select>
          </label>
          {methods.size > 0 && (
            <ul className="font-mono text-light" aria-label="Gates">
              {[...methods].map(([color, names]) => (
                <li key={color} className="flex items-center gap-2">
                  <span className="size-3 shrink-0 border border-ink" style={{ background: color }} aria-hidden />
                  Gate: {names.join(' or ')} route
                </li>
              ))}
            </ul>
          )}
          {island && <button className="btn" onClick={() => city.back()}>Back to the archipelago</button>}
        </div>
      )}
      {inside && (
        <div className="absolute bottom-2 right-2 max-w-64 panel p-2 font-mono text-xs text-ink">
          <p className="mb-1 break-all">Inside {inside.path}</p>
          <ul className="mb-2 text-light" aria-label="Key">
            {keyOf(inside, roomOf(inside, map!, buildingOf(inside.path) !== 'keep')).map(([color, text]) => (
              <li key={text} className="flex items-center gap-2">
                <span className="size-3 shrink-0 border border-ink" style={{ background: color }} aria-hidden />
                {text}
              </li>
            ))}
          </ul>
          <p className="mb-2 text-light">Click a {buildingOf(inside.path) === 'keep' ? 'desk' : 'table'} to open it.</p>
          <button className="btn" onClick={() => city?.back()}>
            Back to {island?.name ?? 'the island'}
          </button>
        </div>
      )}
      {tip && (
        <div className="pointer-events-none fixed z-10 border-2 border-ink bg-bg px-2 py-0.5 font-mono text-xs text-ink"
          style={{ left: tip.x + 14, top: tip.y + 14 }}>
          {tip.text}
        </div>
      )}
    </div>
  )
}
