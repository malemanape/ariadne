// The real city without WebGL: the pixel renderer is a stand-in, and `frames` runs the loop by hand.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type * as THREE from 'three'
import type { Category } from './layout'
import type { Place, RepoMap } from './scene'

let loop: (() => void) | null = null
let seen: { scene: THREE.Scene; camera: THREE.OrthographicCamera }
vi.mock('./pixel', () => ({
  createPixelRenderer: (box: HTMLElement) => {
    const domElement = box.appendChild(document.createElement('canvas'))
    return { renderer: { domElement, setAnimationLoop: (f: () => void) => { loop = f } }, resize() {}, setEdge() {}, dispose() {}, render: (scene: THREE.Scene, camera: THREE.OrthographicCamera) => { seen = { scene, camera } } }
  },
}))
const { createCity } = await import('./scene')
const { LIGHTS } = await import('./mood')
const { C } = await import('./palette')

const file = (path: string, floors = 1) => ({ id: path, path, lines: 9, sections: Array.from({ length: floors }, (_, i) => ({ class: i ? { id: `${path}#${i}`, name: `C${i}` } : null, functions: [{ id: `${path}#f${i}`, name: `f${i}` }] })) })
const repo = (paths: string[], imports: [string, string][] = []): RepoMap => ({
  files: paths.map((p, i) => file(p, (i % 3) + 1)), imports: imports.map(([source_id, target_id]) => ({ source_id, target_id })),
  code: [], documented: [], decorated: [], overloads: [], routes: [], calls: [], inherits: [], links: [], embeds: [],
})
const PATHS = ['main.py', 'README.md', ...['a', 'b', 'c', 'd', 'e'].map((f) => `src/${f}.py`), ...['x', 'y', 'z', 'w'].map((f) => `lib/${f}.py`)]

const open: { dispose: () => void }[] = []
function build(map = repo(PATHS, [['src/a.py', 'lib/x.py']]), reduced = false) {
  const box = document.body.appendChild(document.createElement('div')), places: Place[] = [], onPick = vi.fn()
  const city = createCity(box, map, { reduced, onPick, onHover: () => {}, onPlace: (p) => places.push(p) })
  open.push(city)
  return { box, city, places, onPick }
}
// Half a second a frame, so a fade and the glide after it are done in a few.
const frames = (n = 6) => { for (let i = 0; i < n; i++) { vi.advanceTimersByTime(500); loop!() } }
const stops = (box: HTMLElement) => [...box.querySelectorAll<HTMLButtonElement>('[role="group"] button')]

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['performance', 'Date', 'setTimeout', 'clearTimeout'] })
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })})
afterEach(() => {
  for (const c of open.splice(0)) c.dispose()
  document.body.replaceChildren()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it('starts still, turns in 45° steps, zooms, and comes home', () => {
  const { city } = build()
  frames(3)
  const at = () => seen.camera.position.clone()
  const start = at(), facing = () => Math.atan2(seen.camera.position.x, seen.camera.position.z)
  frames(4)
  expect(at().distanceTo(start)).toBeLessThan(1e-6)  // no auto-rotate
  city.steer('turn-right')
  city.steer('turn-right')  // quick presses add up
  frames()
  expect(facing()).toBeCloseTo(Math.PI * 0.75)
  city.steer('zoom-in')
  frames()
  expect(seen.camera.zoom).toBeGreaterThan(1.2)
  for (let i = 0; i < 60; i++) city.steer('pan-right')
  frames()
  expect(Math.hypot(city.view().x, city.view().z)).toBeLessThan(200)  // it can't lose the city
  city.steer('home')
  frames()
  expect(at().distanceTo(start)).toBeLessThan(1e-3)
  expect(seen.camera.zoom).toBeCloseTo(1)
})

it('hides the greenery with less scenery, and keeps every building', () => {
  const { city } = build()
  const shown = () => {
    let all = 0
    seen.scene.traverseVisible(() => { all++ })
    return { files: standing().length, all }
  }
  frames(1)
  const before = shown()
  city.setScenery(false)
  const after = shown()
  expect(after.files).toBe(PATHS.length)
  expect(after.all).toBeLessThan(before.all)
  city.setScenery(true)
  expect(shown()).toEqual(before)
})

// The files whose buildings you can see, and the names shown over them.
const standing = () => {
  const ids = new Set<string>()  // on an island a building is one of a batch (userData.files); on a plate its own group
  seen.scene.traverseVisible((o) => { for (const id of o.userData.files ?? [o.userData.fileId]) if (id) ids.add(id) })
  return [...ids].sort()
}
const SRC = PATHS.filter((p) => p.startsWith('src/'))

it('opens a folder as a plate with only its files, goes through a gate to the next, and back out', () => {
  const { box, city } = build()
  frames(1)
  expect(standing()).toEqual([...PATHS].sort())
  city.flyTo('src')
  frames()
  expect(standing()).toEqual(SRC)
  const names = () => [...box.querySelectorAll('div, button')].filter((e) => !e.children.length && e.textContent).map((e) => e.textContent)
  expect(names()).toEqual(expect.arrayContaining(['a.py', 'e.py', '→ lib']))
  stops(box).find((b) => b.textContent === '→ lib')!.click()
  frames(10)
  expect(standing()).toEqual(PATHS.filter((p) => p.startsWith('lib/')).sort())
  city.back()
  frames()
  expect(standing()).toEqual([...PATHS].sort())
  expect(names()).not.toContain('x.py')
  expect(seen.camera.zoom).toBeCloseTo(1)
})

it('writes what happened to a building over it, on the islands and on a plate, until the marks go', () => {
  const { box, city } = build()
  const tags = () => [...box.querySelectorAll('div')].filter((e) => !e.children.length && / · \w+\.py$/.test(e.textContent!)).map((e) => e.textContent)
  city.show({ tags: new Map([['src/a.py', 'added'], ['lib/x.py', 'removed']]) })
  frames(1)
  expect(tags()).toEqual(['added · a.py', 'removed · x.py'])
  city.flyTo('src')
  frames()
  expect(tags()).toEqual(['added · a.py'])  // the other isn't on this plate
  city.show({})
  expect(tags()).toEqual([])
})

it('says how many files differ in a walled block of a plate', () => {
  const many = (dir: string, n: number) => Array.from({ length: n }, (_, i) => `app/pages/deep/${dir}/f${i}.py`)
  const { box, city } = build(repo(['app/main.py', 'app/pages/x.py', ...many('ui', 100), ...many('lib', 30)]))
  city.show({ tags: new Map([['app/pages/deep/ui/f5.py', 'changed'], ['app/pages/deep/ui/f6.py', 'added'], ['app/pages/deep/lib/f7.py', 'removed']]) })
  city.flyTo('app/pages/deep')
  frames()
  expect(box.textContent).toContain('2 files differ')
  expect(box.textContent).toContain('1 file differs')
})

it('opens the plate first when a file is opened from afar, and keeps up with commands given on the way', () => {
  const { city, places } = build()
  city.enter('src/a.py', 1)
  expect(places.at(-1)).toEqual({ island: 'src', file: 'src/a.py', floor: null })
  frames(10)
  expect(places.at(-1)).toEqual({ island: 'src', file: 'src/a.py', floor: 1 })
  city.back()  // from the floor to the building, then to its folder
  city.back()
  city.flyTo('lib')  // before any of that has played
  city.flyTo('src')
  frames(12)
  expect(places.at(-1)).toEqual({ island: 'src', file: null, floor: null })
  expect(standing()).toEqual(SRC)
  city.enter('lib/x.py')
  city.flyTo(null)
  frames(12)
  expect(standing()).toEqual([...PATHS].sort())
})

it('opens a walled block of a huge folder as its own plate, and climbs back out through it', () => {
  const many = (dir: string, n: number) => Array.from({ length: n }, (_, i) => `app/pages/deep/${dir}/f${i}.py`)
  const { box, city, places } = build(repo(['app/main.py', 'app/pages/x.py', ...many('ui', 100), ...many('lib', 30)]))
  const island = 'app/pages/deep'
  city.flyTo(island)
  frames()
  expect(standing()).toHaveLength(1)  // its entry; the rest is behind walls
  stops(box).find((b) => b.textContent === 'ui/')!.click()
  frames(8)
  expect(standing()).toEqual(many('ui', 100).sort())
  expect(places.at(-1)).toEqual({ island, block: `${island}\nui/`, file: null, floor: null })
  city.enter('app/pages/deep/lib/f7.py')  // on another block: that one opens first
  frames(12)
  expect(places.at(-1)).toMatchObject({ block: `${island}\nlib/`, file: 'app/pages/deep/lib/f7.py' })
  city.back()
  frames()
  city.back()
  frames()
  expect(places.at(-1)).toEqual({ island, file: null, floor: null })
  city.back()
  frames()
  expect(standing()).toHaveLength(132)
})

it('follows a thread into another folder by way of the islands, and stays on the plate within one', () => {
  const { city, places } = build()
  const step = (file: string, n: number) => ({ file, node: file, small: `Step ${n} of 3`, name: file })
  city.setKnots(['src/a.py', 'src/b.py', 'lib/x.py'].map((file) => ({ file, floor: 0 })), 2)
  city.follow(step('src/a.py', 1), '#fff', true)
  frames(8)
  expect(standing()).toEqual(SRC)
  city.follow(step('src/b.py', 2), '#fff', true)
  const within = Array.from({ length: 8 }, () => { frames(1); return standing().length })
  expect(new Set(within)).toEqual(new Set([SRC.length]))
  const near = seen.camera.zoom
  city.follow(step('lib/x.py', 3), '#fff', true)
  const out = Array.from({ length: 14 }, () => { frames(1); return { files: standing().length, zoom: seen.camera.zoom } })
  expect(out.some((f) => f.files === PATHS.length && f.zoom < near / 2)).toBe(true)  // back out over both islands
  expect(standing()).toEqual(PATHS.filter((p) => p.startsWith('lib/')).sort())
  expect(places.at(-1)).toEqual({ island: 'lib', file: null, floor: null })
  // Cut short on the way, it still ends where the last step is.
  city.follow(step('src/a.py', 1), '#fff', true)
  frames(2)
  city.follow(step('lib/x.py', 3), '#fff', true)
  frames(14)
  expect(standing()).toEqual(PATHS.filter((p) => p.startsWith('lib/')).sort())
})

it('leaves earlier threads on the ground as one mesh, on the islands and on a plate, but not inside a building', () => {
  const strands = () => {
    const found: THREE.Mesh[] = []
    seen.scene.traverseVisible((o) => {
      const m = (o as THREE.Mesh).material as THREE.MeshBasicMaterial | undefined
      if (m?.type === 'MeshBasicMaterial' && `#${m.color.getHexString()}` === C.plum) found.push(o as THREE.Mesh)
    })
    return found
  }
  const size = () => strands()[0].geometry.getAttribute('position').count
  const { city } = build()
  frames(1)
  expect(strands()).toHaveLength(0)
  city.setStrands([['src/a.py', 'src/b.py'], ['src/b.py', 'lib/x.py'], ['lib/x.py', 'lib/y.py']])
  expect(strands()).toHaveLength(1)
  city.flyTo('src')
  frames()
  expect(strands()).toHaveLength(1)
  const withGate = size()
  city.setStrands([['src/a.py', 'src/b.py'], ['lib/x.py', 'lib/y.py']])  // the second is on another plate
  expect(size()).toBeLessThan(withGate)
  city.enter('src/a.py')
  frames()
  expect(strands()).toHaveLength(0)
  city.flyTo(null)
  frames(10)
  expect(strands()).toHaveLength(1)
  city.setStrands([])
  expect(strands()).toHaveLength(0)
})

// The sun's colour and the strength of the moon in the sky, as they are now.
const weather = () => {
  let sun = '', moon = -1
  seen.scene.traverse((o) => {
    if ((o as THREE.DirectionalLight).isDirectionalLight && o.castShadow) sun = `#${(o as THREE.DirectionalLight).color.getHexString()}`
    moon = ((o as THREE.Mesh).material as THREE.ShaderMaterial | undefined)?.uniforms?.moon?.value ?? moon
  })
  return { sun, moon }
}

it('turns the sunset to night and the sun red over a second', () => {
  const { city } = build(), day = { sun: LIGHTS.golden.sun, moon: 0 }, night = { sun: LIGHTS.night.sun, moon: 1 }
  city.setMood('golden')
  frames(1)
  expect(weather()).toEqual(day)
  city.setMood('night')
  frames(2)
  expect(weather().moon).toBeCloseTo(0.5)
  frames(1)
  expect(weather()).toEqual(night)
  city.setMood('dusk')
  frames(3)
  expect(weather()).toEqual({ sun: LIGHTS.dusk.sun, moon: 0 })
})

it('opens on its mood without a turn, and cuts to every other with reduced motion', () => {
  build().city.setMood('night')
  frames(1)
  expect(weather().moon).toBe(1)
  const { city } = build(undefined, true)
  city.setMood('golden')
  city.setMood('dusk')
  frames(1)
  expect(weather().sun).toBe(LIGHTS.dusk.sun)
})

const guide = () => seen.scene.getObjectByName('ariadne')!
const lookingUp = () => guide().getObjectByName('head')!.rotation.x < -0.4
// What Graph3D does with a mode's marks.
const mark = (city: ReturnType<typeof build>['city'], marks: Parameters<typeof city.show>[0]) => {
  city.show(marks)
  city.setThread(marks.walk ?? [])
}

it('makes Ariadne look up at a building that lights up, once she is there', () => {
  const { city } = build(), one = { floors: new Map([['src/a.py', [0]]]), walk: ['src/a.py'] }
  const looks = (n: number) => Array.from({ length: n }, () => { frames(1); return lookingUp() })
  mark(city, {})
  expect(looks(3)).not.toContain(true)
  mark(city, one)
  expect(looks(6)).toEqual([false, true, true, false, false, false])  // about a second and a half
  mark(city, { ...one })  // the same floors, still lit
  expect(looks(4)).not.toContain(true)
  mark(city, { floors: new Map([['src/a.py', [0, 1]]]), walk: ['src/a.py'] })  // another floor
  expect(looks(3)).toContain(true)
  mark(city, { floors: new Map([['src/a.py', [0]], ['src/b.py', [0]]]), walk: ['src/a.py', 'src/b.py'] })
  expect(looks(1)).toEqual([false])  // on her way
  const from = guide().position.clone()
  expect(looks(12)).toContain(true)
  expect(guide().position.distanceTo(from)).toBeGreaterThan(1)
  city.follow({ file: 'lib/x.py', node: 'lib/x.py', small: '', name: '' }, '#fff', true)  // the next step is in another folder
  mark(city, { floors: new Map([['lib/x.py', [0]]]), walk: ['src/a.py', 'src/b.py', 'lib/x.py'] })
  const onPlate = Array.from({ length: 24 }, () => { frames(1); return lookingUp() && standing().length === 4 })
  expect(onPlate).toContain(true)  // she waits for the plate to come up
})

it('makes Ariadne step back from a blast, facing it, and return after it', () => {
  const { city } = build()
  mark(city, {})
  frames(1)
  const home = guide().position.clone()  // by the entry
  for (const origin of PATHS) {  // the one she stands at too
    mark(city, { pulse: origin })
    loop!()
    expect(guide().position.distanceTo(home)).toBeLessThan(0.01)  // the axe isn't down yet
    frames(3)
    const step = guide().position.clone().sub(home), { x: lean, y } = guide().rotation
    expect(step.length()).toBeCloseTo(0.7)
    expect(step.x * Math.sin(y) + step.z * Math.cos(y)).toBeLessThanOrEqual(1e-6)  // never towards it
    expect(step.x + step.z).toBeGreaterThanOrEqual(-1e-6)  // nor into the building behind her
    expect(lean).toBeLessThan(-0.1)
    mark(city, {})
    frames(1)
    expect(guide().position.distanceTo(home)).toBeCloseTo(0)
    expect(guide().rotation.x).toBeCloseTo(0)
  }
})

it('keeps Ariadne still with reduced motion', () => {
  const { city } = build(undefined, true)
  mark(city, { floors: new Map([['src/a.py', [0]]]), walk: ['src/a.py'] })
  const at = guide().position.clone()
  for (let i = 0; i < 4; i++) { frames(1); expect(lookingUp()).toBe(false) }
  mark(city, { pulse: 'src/a.py' })
  const post = guide().position.clone()
  frames(4)
  expect(guide().position).toEqual(post)
  expect(at.y).toBe(0)
})

it('draws a big repo in few calls: buildings that look the same are one batch, and far islands plain roofs', () => {
  const { city } = build(repo(Array.from({ length: 300 }, (_, i) => `pkg${i % 6}/f${i}.py`)))
  const calls = () => {
    let n = 0
    seen.scene.traverseVisible((o) => { if ((o as THREE.Mesh).isMesh) n++ })
    return n
  }
  city.steer('zoom-in')
  frames()
  const near = calls()
  expect(standing()).toHaveLength(300)
  expect(near).toBeLessThan(700)  // it was about 40 per building
  city.setStrands(Array.from({ length: 40 }, (_, i) => [`pkg${i % 6}/f${i}.py`, `pkg${(i + 1) % 6}/f${i + 1}.py`]))
  expect(calls()).toBe(near + 1)  // all the earlier threads: one more
  for (let i = 0; i < 8; i++) city.steer('zoom-out')
  frames()
  expect(standing()).toHaveLength(0)
  expect(calls()).toBeLessThan(near / 2)
})

// The categories the backend gives, by file name.
const sorted = (map: RepoMap, category: (path: string) => Category): RepoMap => ({ ...map, files: map.files.map((f) => ({ ...f, category: category(f.path) })) })

it('lets a drawbridge down from the entry, a keep or a guild hall, and Ariadne stands at its foot', () => {
  // How far a building on the plate reaches towards the front, near the ground.
  const front = (id: string) => {
    let at: THREE.Object3D | undefined, far = 0
    seen.scene.traverseVisible((o) => { if (o.userData.fileId === id) at = o })
    at!.updateWorldMatrix(true, true)
    const middle = at!.getWorldPosition(at!.position.clone()), v = middle.clone()
    at!.traverse((o) => {
      const points = (o as THREE.Mesh).geometry?.getAttribute('position')
      for (let i = 0; i < (points?.count ?? 0); i++) {
        v.fromBufferAttribute(points as THREE.BufferAttribute, i).applyMatrix4(o.matrixWorld).sub(middle)
        if (v.y < 0.2) far = Math.max(far, (v.x + v.z) / Math.SQRT2)
      }
    })
    return { far, guide: guide().getWorldPosition(v).sub(middle).setY(0).length() }
  }
  const plate = (paths: string[], category: Category) => {
    const { city } = build(sorted(repo(paths), (p) => (p.endsWith('.md') ? 'docs' : category)))
    city.flyTo(paths[0].split('/')[0])
    frames()
    return front
  }
  for (const [category, entry] of [['classes', 'src/__init__.py'], ['functions', 'src/__init__.py'], ['functions', 'src/index.js']] as const) {
    const of = plate([entry, ...SRC], category), { far, guide: post } = of(entry)
    expect(far).toBeGreaterThan(of('src/a.py').far + 0.5)
    expect(Math.abs(post - far)).toBeLessThan(0.1)
  }
  const docs = plate(['src/README.md', 'src/guide.md', ...SRC], 'classes')  // an entry, but no code
  expect(docs('src/README.md').far).toBeCloseTo(docs('src/guide.md').far)
  const square = plate(['src/index.js', 'src/A.java', 'src/B.java'], 'classes')  // its corner faces the front
  expect(square('src/index.js').far).toBeCloseTo(square('src/A.java').far)
})

it('draws the drawbridges of a big repo in few calls: one look, however many folders have one', () => {
  const calls = (folders: number) => {
    const paths = Array.from({ length: 300 }, (_, i) => `pkg${i % folders}/${i < folders ? '__init__' : `f${i}`}.py`)
    const { city } = build(sorted(repo(paths), () => 'functions'))
    city.steer('zoom-in')
    frames()
    let all = 0, buildings = 0
    seen.scene.traverseVisible((o) => {
      if (!(o as THREE.Mesh).isMesh) return
      all++
      if (o.userData.files) buildings++
    })
    expect(standing()).toHaveLength(300)
    return { all, buildings }
  }
  const six = calls(6)
  expect(six.all).toBeLessThan(700)
  expect(calls(12).buildings).toBe(six.buildings)
})

it('has critters on the islands and on a plate, but none when presenting, with less scenery, reduced motion or a slow device', () => {
  const critters = () => {
    let n = 0
    seen.scene.traverseVisible((o) => { if ((o as THREE.Mesh).isMesh && o.renderOrder === 40) n++ })
    return n
  }
  const { city } = build()
  frames(1)
  expect(critters()).toBeGreaterThan(0)
  city.setPresenting(true)
  expect(critters()).toBe(0)
  city.setPresenting(false)
  city.setScenery(false)
  expect(critters()).toBe(0)
  city.setScenery(true)
  city.flyTo('src')
  frames()
  expect(critters()).toBeGreaterThan(0)
  for (let i = 0; i < 70; i++) { vi.advanceTimersByTime(100); loop!() }  // 10 frames a second
  expect(critters()).toBe(0)
  build(undefined, true)
  frames(1)
  expect(critters()).toBe(0)
})

it('gives its canvas to a watcher after each frame, until told to stop', () => {
  const { box, city } = build(), each = vi.fn()
  city.watch(each)
  frames(3)
  expect(each.mock.calls).toEqual(Array(3).fill([box.querySelector('canvas')]))
  city.watch(null)
  frames(1)
  expect(each).toHaveBeenCalledTimes(3)
})

it('cuts to the plate with reduced motion', () => {
  const { city } = build(undefined, true)
  city.flyTo('src')
  frames(2)
  expect(standing()).toEqual(SRC)
})

it('goes through islands, then buildings, with Tab, and comes back to where it was', () => {
  const { box, places, city, onPick } = build()
  const labels = stops(box).map((b) => b.getAttribute('aria-label'))
  expect(labels).toHaveLength(3)
  expect(labels).toEqual(expect.arrayContaining(['Open src: 5 files', 'Open lib: 4 files']))
  const src = stops(box).find((b) => b.textContent === 'src')!
  src.focus()
  src.click()
  expect(places.at(-1)).toEqual({ island: 'src', file: null, floor: null })
  expect(stops(box).map((b) => b.textContent)).toEqual(expect.arrayContaining(['a.py', 'e.py', '→ /', '→ lib']))  // its buildings, then its gates
  expect(stops(box)).toContain(document.activeElement)  // the focus came along
  ;(document.activeElement as HTMLElement).click()
  expect(onPick).toHaveBeenCalledTimes(1)
  frames()
  city.back()
  expect(document.activeElement?.textContent).toBe('src')
})
