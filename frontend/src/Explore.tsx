import { useEffect, useId, useState } from 'react'
import type { City } from './three/scene'

// Explore (spec: Design pass 2): the corner map, with how much you've explored, and the breadcrumb over the city.

const MAP_W = 168, MAP_H = 120, PAD = 8

// One circle per top-level folder (explored ones green, the rest dashed), a box for what the camera sees. Click to fly.
// Its caption counts the files explored and folds it away; folded at first on phones, where it would cover the scene.
export function CornerMap({ city, explored, files, totalFiles }: { city: City; explored: Set<string>; files: number; totalFiles: number }) {
  const [view, setView] = useState(() => city.view())
  const [open, setOpen] = useState(() => matchMedia('(min-width: 768px)').matches)
  const id = useId()
  useEffect(() => {
    const t = setInterval(() => setView(city.view()), 300)
    return () => clearInterval(t)
  }, [city])
  const isl = city.islands
  if (!isl.length) return null
  const minX = Math.min(...isl.map((i) => i.x - i.r)), maxX = Math.max(...isl.map((i) => i.x + i.r))
  const minZ = Math.min(...isl.map((i) => i.z - i.r)), maxZ = Math.max(...isl.map((i) => i.z + i.r))
  const k = Math.min((MAP_W - PAD * 2) / (maxX - minX || 1), (MAP_H - PAD * 2) / (maxZ - minZ || 1))
  const ox = (MAP_W - (maxX - minX) * k) / 2, oz = (MAP_H - (maxZ - minZ) * k) / 2
  const at = (x: number, z: number) => [ox + (x - minX) * k, oz + (z - minZ) * k]
  const [vx, vz] = at(view.x - view.w / 2, view.z - view.h / 2)
  const done = isl.filter((i) => explored.has(i.path)).length
  return (
    <div className="border-2 border-stone bg-bg" style={{ width: MAP_W + 4 }}>
      <button className="label flex min-h-11 w-full items-center justify-between gap-2 px-2 text-ink hover:bg-slate" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
        Map · {files}/{totalFiles} files
        <span aria-hidden>{open ? '▾' : '▸'}</span>
      </button>
      {open && (
        <div id={id} className="relative overflow-hidden border-t-2 border-stone bg-bg/85" style={{ width: MAP_W, height: MAP_H }} aria-label={`Map of the repo: ${done} of ${isl.length} folders explored`} role="group">
          {isl.map((i) => {
            const [x, z] = at(i.x, i.z), d = Math.max(12, i.r * 2 * k), seen = explored.has(i.path)
            return (
              <button key={i.path} title={`${i.name}${seen ? '' : ' (not explored yet)'}`} aria-label={`Fly to ${i.name}${seen ? '' : ' (not explored yet)'}`}
                onClick={() => city.flyTo(i.path)}
                className={`absolute rounded-full border-2 ${seen ? 'border-lime bg-green' : 'border-dashed border-light bg-slate'}`}
                style={{ left: x - d / 2, top: z - d / 2, width: d, height: d }} />
            )
          })}
          <span aria-hidden className="pointer-events-none absolute border-2 border-impact"
            style={{ left: vx, top: vz, width: Math.min(MAP_W, view.w * k), height: Math.min(MAP_H, view.h * k) }} />
        </div>
      )}
    </div>
  )
}

// Archipelago › src/itsdangerous › signer.py › class Signer. Every part is a link; the last is plain text.
// A part marked `wide` is left out on phones, where the bar has no room for it (Home in the dock does the same).
export function Breadcrumb({ parts }: { parts: { name: string; go?: () => void; wide?: boolean }[] }) {
  const phone = (i: number) => (parts[i].wide ? 'max-sm:hidden' : '')
  const first = parts.findIndex((p) => !p.wide)  // the first part a phone shows: no › before it
  return (
    <nav aria-label="Where you are" className={`min-w-0 flex-1 ${first < 0 ? 'max-sm:hidden' : ''}`}>
      <ol className="flex flex-wrap items-center gap-1 font-display text-sm font-semibold">
        {parts.map((p, i) => (
          <li key={i} className={`flex items-center gap-1 ${phone(i)}`}>
            {i > 0 && <span aria-hidden className={`text-light ${i === first ? 'max-sm:hidden' : ''}`}>›</span>}
            {i < parts.length - 1 && p.go
              ? <button className="link min-h-11 px-1" onClick={p.go}>{p.name}</button>
              : <span aria-current="location" className="px-1">{p.name}</span>}
          </li>
        ))}
      </ol>
    </nav>
  )
}
