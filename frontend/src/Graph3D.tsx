import { useEffect, useMemo, useRef, useState } from 'react'
import { api } from './api'
import { afterPaint } from './afterPaint'
import Busy from './Busy'
import type { Impact, ThreadStep } from './Graph'
import { createCity, type City, type MapFile, type Place, type RepoMap } from './three/scene'
import { fileName, stepName } from './steps'
import { BUILDINGS, buildingFor, canEnter, filesOn, isDocs, layout, regionsOf, startOf, type Building, type Island } from './three/layout'
import { moodFor } from './three/mood'
import RegionMap from './RegionMap'
import Dock from './Dock'
import { Breadcrumb, CornerMap, ExploredCounter } from './Explore'
import { useExplored } from './useExplored'
import Knot from './Knot'
import { moveFor } from './moves'
import type { Section } from './three/builders'
import { marks, routesOn, stops } from './three/marks'
import { C, methodColor } from './three/palette'
import { keyOf, MAX_FLOORS, roomOf } from './three/room'
import { useReducedMotion } from './useReducedMotion'

const floorName = (s: Section) => (s.class ? `class ${s.class.name}` : 'Functions')

const ALL = '\n'  // the select's value for no island; a folder path can be "" (the root)
const PLAIN = 'ariadne.plain'
const ARCHIPELAGO: Place= { island: null, file: null, floor: null }

// What a screen reader hears when you move to another level.
const many = (n: number, thing: string) => `${n} ${thing}${n === 1 ? '' : 's'}`
const announce = (island?: Island, file?: MapFile, block?: string) => (file ? `Opened ${fileName(file.path)}: ${many(file.sections.length, 'floor')}`
  : block ? `Opened ${block.split('\n').slice(1).join(' › ')}`
  : island ? `Opened ${island.name}: ${many(filesOn(island).length, 'file')}` : 'Showing the whole archipelago')

type Hotspots = { files: Record<string, number> }
const NO_THREAD: ThreadStep[] = []

type Props = {
  repoId: string; thread: ThreadStep[]; step?: number; impact?: Impact | null
  heat: Hotspots | null; selectedId?: string | null; onSelect: (id: string) => void
  stepIn?: boolean  // a click on a keep goes inside; off while it picks a blast radius
  onStep?: (step: number) => void  // a click on a knot
  focus?: boolean  // dim everything but the thread
  map?: RepoMap | null  // the parent's copy of /map; fetched here when not given
  jump?: { id: string; n: number } | null  // Jump to: fly to this file, class or function and step inside
  lit?: string[]  // file paths to ring in `sky`: what an answer was based on
  presenting?: boolean; onPresent?: () => void  // presenter mode: only the scene, its names and the thread
}

// The pixel-art 3D view: the same thread, blast radius and hotspots as the 2D graph, drawn as a city of keeps.
// A repo too big for one archipelago starts a level higher: pick a region (a top folder), and that is the archipelago.
// A step, a search or a blast in another region takes you there.
export default function Graph3D({ map: given, ...props }: Props) {
  const { repoId, thread, step, impact, jump } = props
  const [fetched, setMap] = useState<RepoMap | null>(null)
  const map = given ?? fetched
  const [error, setError] = useState('')
  const has = !!given
  useEffect(() => {
    if (!has) api<RepoMap>(`/repos/${repoId}/map`).then(setMap, (e: Error) => setError(e.message))
  }, [repoId, has])

  const regions = useMemo(() => regionsOf(map?.files ?? []), [map])
  const of = useMemo(() => {
    const by = new Map(regions.flatMap((r) => r.files.map((f) => [f.path, r.path] as const)))
    return (path: string) => by.get(path)
  }, [regions])
  const [at, setAt] = useState<string | null>(null)
  const region = regions.find((r) => r.path === at)
  const part = useMemo(() => (map && region ? { ...map, files: region.files } : map), [map, region])
  const [spent, setSpent] = useState(0)  // the last search already followed: choosing a region yourself doesn't replay it
  const leaveFor = (path: string | null) => {
    setSpent(jump?.n ?? 0)
    setAt(path)
  }
  // Where the newest of a search, a blast or a step is. Set while rendering, so the wrong region is never built first.
  const now = { of, jump: jump ?? null, impact: impact ?? null, thread, step }
  const [last, setLast] = useState<typeof now | null>(null)
  if (regions.length && (last?.of !== of || last.jump !== now.jump || last.impact !== now.impact || last.thread !== thread || last.step !== step)) {
    setLast(now)
    const is = (id: string) => (f: MapFile) => f.id === id || f.sections.some((s) => s.class?.id === id || s.functions.some((fn) => fn.id === id))
    const path = jump && last?.jump !== jump ? map?.files.find(is(jump.id))?.path : impact && last?.impact !== impact ? impact.root.path : step === undefined ? undefined : thread[step - 1]?.file_path
    const to = path === undefined ? undefined : of(path)
    if (to !== undefined) setAt(to)
  }

  if (regions.length && !region) {
    return <RegionMap regions={regions} of={of} thread={impact ? NO_THREAD : thread} step={step} mood={moodFor({ impact: !!impact, heat: !!props.heat })} presenting={!!props.presenting} plain={localStorage.getItem(PLAIN) === 'on'} onOpen={leaveFor} />
  }
  return <Archipelago key={at} {...props} map={part} error={error} jump={jump && jump.n > spent ? jump : null} region={region && { name: region.name, leave: () => leaveFor(null) }} />
}

// Click a keep to step inside (floors are classes, desks are functions). Its controls sit in a bar above the scene and
// its code in the side column, so nothing covers the room.
function Archipelago({ repoId, thread, step, impact, heat, selectedId = null, onSelect, stepIn = true, onStep, focus = false, map, error, jump, lit, presenting = false, onPresent, region }: Props & {
  error: string; region?: { name: string; leave: () => void }  // the region this is, and the way back out of it
}) {
  const box = useRef<HTMLDivElement>(null)
  const [city, setCity] = useState<City | null>(null)
  const [tip, setTip] = useState<{ text: string; x: number; y: number } | null>(null)
  const [place, setPlace] = useState<Place>(ARCHIPELAGO)
  const [moved, setMoved] = useState(false)  // nothing to announce before that
  const [allCalls, setAllCalls] = useState(false)
  const [keyOpen, setKeyOpen] = useState(false)
  const reduced = useReducedMotion()
  const pick = useRef({ onSelect, stepIn })
  useEffect(() => { pick.current = { onSelect, stepIn } })

  // Building the city blocks the page for a moment, so it waits until the Busy overlay has been painted.
  useEffect(() => {
    const el = box.current
    if (!map || !el) return
    const fileIds = new Set(map.files.map((f) => f.id))
    let c: City | null = null
    const cancel = afterPaint(() => {
      const built = createCity(el, map, {
        reduced,
        onPick: (id) => {
          if (fileIds.has(id) && pick.current.stepIn) built.enter(id)  // a keep: step inside; a desk: just open it
          pick.current.onSelect(id)
        },
        onHover: (text, x, y) => setTip(text ? { text, x, y } : null),
        onPlace: (p) => { setPlace(p); setMoved(true) },
      })
      c = built
      setCity(built)
    })
    return () => { cancel(); c?.dispose(); setCity(null); setPlace(ARCHIPELAGO) }
  }, [map, reduced])

  // The mode picks the mood and what glows: thread or tour steps, hotspots, or a blast radius (three/marks.ts).
  useEffect(() => {
    if (!city || !map) return
    const m = marks(map, { thread, step, impact, heat: heat?.files ?? null })
    for (const f of map.files) if (lit?.includes(f.path) && !m.rings.has(f.id)) m.rings.set(f.id, C.sky)  // what an answer read
    city.setMood(m.mood)
    city.show(m)
    city.setThread(impact ? [] : m.walk)
    city.pulse(m.pulse)
  }, [city, map, thread, step, impact, heat, lit])

  // The plaque names the step on the keep it reached. While stepping through, the camera goes there too.
  useEffect(() => {
    if (!city || !map) return
    const s = thread[(step ?? thread.length) - 1], file = s && map.files.find((f) => f.path === s.file_path)
    city.follow(file ? { file: file.id, node: s.node_id, small: `Step ${step ?? thread.length} of ${thread.length}`, name: stepName(s) } : null, C.thread, step !== undefined)
  }, [city, map, thread, step])

  // The thread stands out: raised arcs between its steps, a knot per step (HTML, pinned by the city each frame).
  const knotEls = useRef<(HTMLButtonElement | null)[]>([])
  const current = (step ?? thread.length) - 1
  const knotted = !impact && thread.length > 0
  useEffect(() => {
    if (!city || !map) return
    city.setKnots(knotted ? stops(map, thread) : [], current)
    city.pinKnots(knotEls.current)
  }, [city, map, thread, current, knotted])
  useEffect(() => { city?.setFocus(focus && knotted) }, [city, focus, knotted])

  useEffect(() => { city?.setDesk(selectedId, allCalls) }, [city, selectedId, allCalls])
  useEffect(() => { city?.setPresenting(presenting) }, [city, presenting])
  const [plain, setPlain] = useState(() => localStorage.getItem(PLAIN) === 'on')  // less scenery
  useEffect(() => { city?.setScenery(!plain) }, [city, plain])
  const togglePlain = () => {
    setPlain(!plain)
    localStorage.setItem(PLAIN, plain ? 'off' : 'on')
  }

  useEffect(() => {
    if (!city) return
    const onKey = (e: KeyboardEvent) => {
      const move = moveFor(e)
      const out = move === 'back' && place.island === null
      if (!move || (out && !region)) return
      e.preventDefault()
      if (out) region!.leave()
      else city.steer(move)
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [city, place, region])

  const inside = map?.files.find((f) => f.id === place.file)
  const islands = useMemo(() => (map ? layout(map.files, map.imports) : []), [map])
  const island = islands.find((i) => i.path === place.island)
  const room = inside && roomOf(inside, map!, isDocs(buildingFor(inside)))
  // One key row per method: every PUT or PATCH gate shares a colour, so they share a row.
  const methods = new Map<string, string[]>()
  for (const r of island && map ? routesOn(map, island) : []) {
    const m = r.name.split(' ')[0], same = methods.get(methodColor(r.name)) ?? []
    if (!same.includes(m)) methods.set(methodColor(r.name), [...same, m])
  }
  // Outside, the Key names the buildings this repo has (in the Key's order), then the gates.
  const kinds = new Set(map?.files.map(buildingFor))
  const buildings = (Object.keys(BUILDINGS) as Building[]).filter((b) => kinds.has(b)).map((b): [string, string] => [BUILDINGS[b].color, `${BUILDINGS[b].name}: ${BUILDINGS[b].job}`])
  const key: [string, string][] = inside ? keyOf(inside, room!) : [...buildings, ...[...methods].map(([color, names]): [string, string] => [color, `Gate: ${names.join(' or ')} route`])]

  // Explore: what you've opened, or a thread passed through, clears its mist.
  const [seen, see] = useExplored(repoId)
  const fileOf = useMemo(() => {
    const of = new Map<string, string>()
    for (const f of map?.files ?? []) for (const id of [f.id, ...f.sections.flatMap((s) => [s.class?.id ?? f.id, ...s.functions.map((fn) => fn.id)])]) of.set(id, f.id)
    return of
  }, [map])
  const islandOf = useMemo(() => new Map(islands.flatMap((i) => filesOn(i).map((f) => [f.id, i.path]))), [islands])
  useEffect(() => { if (place.island !== null) see(place.file ? [place.file] : [], [place.island]) }, [place, see])
  useEffect(() => { const f = selectedId && fileOf.get(selectedId); if (f) see([f]) }, [selectedId, fileOf, see])
  useEffect(() => { if (map) see(stops(map, thread).flatMap((s) => (s ? [s.file] : []))) }, [map, thread, see])
  // The island you start on is clear from the start.
  const exploredFolders = useMemo(() => new Set([startOf(islands)?.path ?? '', ...seen.folders, ...seen.files.flatMap((f) => islandOf.get(f) ?? [])]), [seen, islands, islandOf])
  const exploredFiles = map ? seen.files.filter((id) => islandOf.has(id)).length : 0
  // Jump to: step inside its building (one without floors: fly to its island); a class or function opens its floor.
  useEffect(() => {
    if (!city || !map || !jump) return
    const file = map.files.find((f) => f.id === fileOf.get(jump.id))
    if (!file) return
    if (!canEnter(buildingFor(file))) return city.flyTo(islandOf.get(file.id) ?? null)
    const floor = file.sections.findIndex((s) => s.class?.id === jump.id || s.functions.some((fn) => fn.id === jump.id))
    city.enter(file.id, jump.id !== file.id && floor >= 0 ? Math.min(floor, MAX_FLOORS - 1) : undefined)
  }, [city, map, jump, fileOf, islandOf])
  useEffect(() => { city?.setFog(new Set(islands.map((i) => i.path).filter((p) => !exploredFolders.has(p)))) }, [city, islands, exploredFolders])
  return (
    <div className="flex h-full w-full flex-col bg-bg">
      {city && !presenting && (
        <div className="relative z-20 flex flex-wrap items-center gap-2 border-b-2 border-slate bg-bg px-3 py-2 text-sm">
          <Breadcrumb parts={[
            ...(region ? [{ name: 'Regions', go: region.leave }] : []),
            { name: region?.name ?? 'Archipelago', go: () => city.flyTo(null) },
            ...(island ? [{ name: island.name, go: () => city.flyTo(island.path) }] : []),
            ...(place.block?.split('\n').slice(1).map((name, i) => ({ name, go: () => city.flyTo(place.block!.split('\n').slice(0, i + 2).join('\n')) })) ?? []),  // walled blocks
            ...(inside ? [{ name: fileName(inside.path), go: () => city.focus(null) }] : []),
            ...(inside && place.floor !== null && inside.sections[place.floor] ? [{ name: floorName(inside.sections[place.floor]) }] : []),
          ]} />
          {inside ? (
            room!.strings.length > 0 && (
              <button className="btn min-h-11 aria-pressed:bg-ink aria-pressed:text-bg" aria-pressed={allCalls} onClick={() => setAllCalls(!allCalls)}>Show all calls</button>
            )
          ) : (
            <>
              <label className="flex items-center gap-2">
                <span className="label text-light">Fly to an island</span>
                <select className="field min-h-11 max-w-60" value={place.island ?? ALL} onChange={(e) => city.flyTo(e.target.value === ALL ? null : e.target.value)}>
                  <option value={ALL}>The whole archipelago</option>
                  {islands.map((i) => <option key={i.path} value={i.path}>{i.name}</option>)}
                </select>
              </label>
            </>
          )}
          <button className="btn ml-auto min-h-11 aria-pressed:bg-ink aria-pressed:text-bg" aria-pressed={plain} onClick={togglePlain} title="Hide trees, clouds and animals">Less scenery</button>
          {key.length > 0 && (
            <div className="relative">
              <button className="btn min-h-11" aria-expanded={keyOpen} onClick={() => setKeyOpen(!keyOpen)}>Key</button>
              {keyOpen && (
                <ul className="absolute top-full right-0 z-10 mt-2 w-72 space-y-1 panel p-3" aria-label="Key">
                  {key.map(([color, text]) => (
                    <li key={text} className="flex items-start gap-2">
                      <span className="mt-1 size-3 shrink-0 border border-ink" style={{ background: color }} aria-hidden />
                      {text}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}
      <div className="relative min-h-0 flex-1">
        <div ref={box} className="absolute inset-0" />
        {city && map && !inside && !presenting && (
          <ExploredCounter folders={islands.filter((i) => exploredFolders.has(i.path)).length} totalFolders={islands.length} files={exploredFiles} totalFiles={map.files.length} />
        )}
        {city && !presenting && <Dock onMove={city.steer}>{!inside && <CornerMap city={city} explored={exploredFolders} />}</Dock>}
        {city && !presenting && onPresent && (
          <button className="btn-primary absolute bottom-3 left-3 z-20 min-h-11 border-bg bg-impact px-4" onClick={onPresent} aria-keyshortcuts="P">
            <span aria-hidden>▶</span> Presenter mode <kbd aria-hidden className="ml-1 border border-bg px-1 font-mono">P</kbd>
          </button>
        )}
        <p className="sr-only" aria-live="polite">{moved && announce(island, inside, place.block)}</p>
        {city && knotted && (
          <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
            {thread.map((s, i) => (
              <Knot key={i} ref={(el) => { knotEls.current[i] = el }} n={i + 1} step={s} state={i < current ? 'done' : i === current ? 'current' : 'next'}
                onGo={() => onStep?.(i + 1)} style={{ visibility: 'hidden' }} />
            ))}
          </div>
        )}
        {error && !map && <p role="alert" className="absolute inset-0 grid place-items-center text-sm text-soft">{error}</p>}
        {!error && !city && <Busy label="Building the city…" overlay delay={0} />}
      </div>
      {tip && (
        <div className="pointer-events-none fixed z-30 border-2 border-ink bg-bg px-2 py-0.5 font-display text-sm font-semibold text-ink"
          style={{ left: tip.x + 14, top: tip.y + 14 }}>
          {tip.text}
        </div>
      )}
    </div>
  )
}
