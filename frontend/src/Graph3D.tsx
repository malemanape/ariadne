import { useEffect, useRef, useState } from 'react'
import { api } from './api'
import type { Impact, ThreadStep } from './Graph'
import { createCity, type City, type RepoMap } from './three/scene'
import { C } from './three/voxels'
import { useReducedMotion } from './useReducedMotion'

type Hotspots = { files: Record<string, number> }

// The pixel-art 3D view: the same thread, blast radius and hotspots as the 2D graph, drawn as a city of keeps.
// Click a keep to open it (floors are classes, rooms are functions) and see it in the side panel.
export default function Graph3D({ repoId, thread, step, impact, heat, onSelect }: {
  repoId: string; thread: ThreadStep[]; step?: number; impact?: Impact | null
  heat: Hotspots | null; onSelect: (id: string) => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const [map, setMap] = useState<RepoMap | null>(null)
  const [error, setError] = useState('')
  const [city, setCity] = useState<City | null>(null)
  const [tip, setTip] = useState<{ text: string; x: number; y: number } | null>(null)
  const [insideId, setInsideId] = useState<string | null>(null)
  const reduced = useReducedMotion()
  const select = useRef(onSelect)
  useEffect(() => { select.current = onSelect })

  useEffect(() => {
    api<RepoMap>(`/repos/${repoId}/map`).then(setMap, (e: Error) => setError(e.message))
  }, [repoId])

  useEffect(() => {
    if (!map || !box.current) return
    const fileIds = new Set(map.files.map((f) => f.id))
    const c = createCity(box.current, map, {
      reduced,
      onPick: (id) => {
        if (fileIds.has(id)) c.enter(id)  // a keep: step inside; a room: just select it
        select.current(id)
      },
      onHover: (text, x, y) => setTip(text ? { text, x, y } : null),
      onInside: setInsideId,
    })
    setCity(c)
    return () => { c.dispose(); setCity(null) }
  }, [map, reduced])

  // Thread, tour step or blast radius -> colors, yarn and Ariadne. Steps land on their file.
  useEffect(() => {
    if (!city || !map) return
    const byPath = new Map(map.files.map((f) => [f.path, f.id]))
    if (impact) {
      const colors = new Map<string, string>()
      for (const a of impact.affected) { const id = byPath.get(a.path); if (id) colors.set(id, C.impact) }
      const root = byPath.get(impact.root.path)
      if (root) colors.set(root, C.ink)
      city.paint(colors, true, C.impact)
      city.setThread([])
      city.pulse(root ?? null)
      return
    }
    const lit = (step === undefined ? thread : thread.slice(0, step)).map((s) => byPath.get(s.file_path)).filter((id): id is string => !!id)
    const path = lit.filter((id, i) => id !== lit[i - 1])  // consecutive steps in one file are one stop
    city.paint(new Map(path.map((id) => [id, C.thread])), path.length > 0)
    city.setThread(path)
    city.pulse(null)
  }, [city, map, thread, step, impact])

  useEffect(() => {
    if (!city || !map) return
    city.setHeat(heat ? new Map(map.files.map((f) => [f.id, heat.files[f.path] ?? 0])) : null)
  }, [city, map, heat])

  useEffect(() => {
    if (!city || !insideId) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') city.exit() }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [city, insideId])

  const inside = map?.files.find((f) => f.id === insideId)
  return (
    <div className="relative h-full w-full bg-[#1a1c2c]">
      <div ref={box} className="h-full w-full" aria-label="3D view of the repo: each file is a building, each folder a platform" role="img" />
      {!map && <p className="absolute inset-0 grid place-items-center text-sm text-neutral-300">{error || 'Building the city…'}</p>}
      {inside && (
        <div className="absolute bottom-2 right-2 max-w-64 border-2 border-neutral-100 bg-[#29366f] p-2 font-mono text-xs text-neutral-100 shadow-[3px_3px_0_#000]">
          <p className="mb-1 break-all">Inside {inside.path}</p>
          <p className="mb-2 text-[#94b0c2]">Floors are classes, rooms are functions. Click a desk to open it.</p>
          <button className="border-2 border-neutral-100 bg-[#1a1c2c] px-2 py-0.5 hover:bg-[#333c57]" onClick={() => city?.exit()}>
            Back to the map
          </button>
        </div>
      )}
      {tip && (
        <div className="pointer-events-none fixed z-10 border-2 border-neutral-100 bg-[#1a1c2c] px-2 py-0.5 font-mono text-xs text-neutral-100"
          style={{ left: tip.x + 14, top: tip.y + 14 }}>
          {tip.text}
        </div>
      )}
    </div>
  )
}
