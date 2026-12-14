import { useEffect, useState } from 'react'
import type { City } from './three/scene'

// Explore (spec: Design pass 2): the Explored counter, the corner map and the breadcrumb over the city.
export function ExploredCounter({ folders, totalFolders, files, totalFiles }: { folders: number; totalFolders: number; files: number; totalFiles: number }) {
  return (
    <div className="pointer-events-auto absolute top-3 left-3 z-20 min-w-52 border-2 border-lime bg-navy px-3 py-2">
      <p className="label text-light">Explored</p>
      <p className="font-display font-bold">{folders} of {totalFolders} folders · {files} of {totalFiles} files</p>
      <div className="mt-1.5 h-2 bg-slate" role="progressbar" aria-label="Files explored" aria-valuemin={0} aria-valuemax={totalFiles} aria-valuenow={files}>
        <div className="h-full bg-lime" style={{ width: `${totalFiles ? (files / totalFiles) * 100 : 0}%` }} />
      </div>
    </div>
  )
}

const MAP_W = 168, MAP_H = 120, PAD = 8

// One circle per top-level folder (explored ones green, the rest dashed), a box for what the camera sees. Click to fly.
export function CornerMap({ city, explored }: { city: City; explored: Set<string> }) {
  const [view, setView] = useState(() => city.view())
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
    <div className="absolute right-3 bottom-3 z-20">
      <p className="label mb-1 text-light">Map</p>
      <div className="relative overflow-hidden border-2 border-stone bg-bg/85" style={{ width: MAP_W, height: MAP_H }} aria-label={`Map of the repo: ${done} of ${isl.length} folders explored`} role="group">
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
    </div>
  )
}

// Archipelago › src/itsdangerous › signer.py › class Signer. Every part is a link; the last is plain text.
export function Breadcrumb({ parts }: { parts: { name: string; go?: () => void }[] }) {
  return (
    <nav aria-label="Where you are" className="min-w-0 flex-1">
      <ol className="flex flex-wrap items-center gap-1 font-display text-sm font-semibold">
        {parts.map((p, i) => (
          <li key={i} className="flex items-center gap-1">
            {i > 0 && <span aria-hidden className="text-light">›</span>}
            {i < parts.length - 1 && p.go
              ? <button className="link min-h-11 px-1" onClick={p.go}>{p.name}</button>
              : <span aria-current="location" className="px-1">{p.name}</span>}
          </li>
        ))}
      </ol>
    </nav>
  )
}
