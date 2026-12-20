import { useEffect, useRef, useState } from 'react'
import { afterPaint } from './afterPaint'
import Busy from './Busy'
import Dock from './Dock'
import { Breadcrumb } from './Explore'
import type { ThreadStep } from './Graph'
import { moveFor } from './moves'
import type { Region } from './three/layout'
import type { Mood } from './three/mood'
import { createRegions, jumpsOf, type Regions } from './three/regions'
import { useReducedMotion } from './useReducedMotion'

// Said instead of a scene when the browser gives three.js no WebGL; the other views need none.
export const NO_WEBGL = "The 3D view needs WebGL, which this browser has turned off or doesn't support. Try 2D or List instead."

const NONE = '\n'  // the select's value for no region; a region's path can be "" (the root's own files)

// The level above the archipelago, for repos with more files than one can hold: pick a region to open it.
export default function RegionMap({ regions, of, thread, step, mood, presenting, plain = false, onOpen }: {
  regions: Region[]
  of: (path: string) => string | undefined  // the region a file is in
  thread: ThreadStep[]; step?: number; mood: Mood; presenting: boolean
  plain?: boolean  // "Less scenery", as set inside a region
  onOpen: (path: string) => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const [map, setMap] = useState<Regions | null>(null)
  const [noGl, setNoGl] = useState(false)
  const reduced = useReducedMotion()
  const go = useRef(onOpen)
  useEffect(() => { go.current = onOpen })
  // Like the city, the regions are built once the Busy overlay has been painted.
  useEffect(() => {
    const el = box.current
    if (!el) return
    let m: Regions | null = null
    const cancel = afterPaint(() => {
      try {
        m = createRegions(el, regions, { reduced, plain, onOpen: (path) => go.current(path) })
      } catch {  // no WebGL context
        return setNoGl(true)
      }
      setMap(m)
    })
    return () => { cancel(); m?.dispose(); setMap(null) }
  }, [regions, reduced, plain])
  useEffect(() => { map?.setMood(mood) }, [map, mood])
  useEffect(() => { map?.setThread(jumpsOf(thread, of, step)) }, [map, thread, of, step])
  useEffect(() => { map?.setPresenting(presenting) }, [map, presenting])
  useEffect(() => {
    if (!map) return
    const onKey = (e: KeyboardEvent) => {
      const move = moveFor(e)
      if (!move || move === 'back') return
      e.preventDefault()
      map.steer(move)
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [map])
  return (
    <div className="flex h-full w-full flex-col bg-bg">
      {map && !presenting && (
        <div className="relative z-20 flex flex-wrap items-center gap-2 border-b-2 border-slate bg-bg px-3 py-2 text-sm">
          <Breadcrumb parts={[{ name: 'Regions' }]} />
          <label className="flex items-center gap-2">
            <span className="label text-light">Fly to a region</span>
            <select className="field min-h-11 max-w-60" value={NONE} onChange={(e) => map.open(e.target.value)}>
              <option value={NONE} disabled>All {regions.length} regions</option>
              {regions.map((r) => <option key={r.path} value={r.path}>{r.name}</option>)}
            </select>
          </label>
        </div>
      )}
      <div className="relative min-h-0 flex-1">
        <div ref={box} className="absolute inset-0" />
        {map && !presenting && <Dock onMove={map.steer} />}
        {noGl && <p role="alert" className="absolute inset-0 grid place-items-center p-4 text-center text-sm text-soft">{NO_WEBGL}</p>}
        {!map && !noGl && <Busy label="Building the regions…" overlay delay={0} />}
        <p className="sr-only" aria-live="polite">Showing {regions.length} regions</p>
      </div>
    </div>
  )
}
