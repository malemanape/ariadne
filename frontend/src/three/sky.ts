// The sky, ported from `skyMat` and `cloud` in docs/design/pixel-smooth-scenes.html: a gradient drawn by the camera,
// whose horizon follows its tilt; a sea of clouds far below the islands; a few clouds between them; and the warm
// light that bounces up off that sea. One set of colours per mood.
import * as THREE from 'three'
import { instances } from './bake'
import { rng } from './builders'
import { level, tint, type Blend, type Mood } from './mood'
import { C } from './palette'

type Ramp = { above: [string, string, string, string, string]; below: [string, string, string, string]; disc: [string, string]; moon: boolean }
// above: the top of the sky down to the horizon; below: the haze under it, sinking into the sea; disc: the sun (or
// moon) and its ring.
const RAMPS: Record<Mood, Ramp> = {
  golden: { above: [C.navy, C.plum, C.wine, C.thread, C.impact], below: [C.cream, C.impact, C.sunset, C.dusk], disc: [C.cream, C.impact], moon: false },
  night: { above: [C.bg, C.bg, C.navy, C.blue, C.teal], below: [C.teal, C.blue, C.navy, C.bg], disc: [C.cream, C.light], moon: true },
  dusk: { above: [C.deep, C.plum, C.wine, C.terra, C.thread], below: [C.thread, C.terra, C.wine, C.deep], disc: [C.wine, C.terra], moon: false },
}
// Clouds in three tones, [colour, glow] each: lit top, warm middle, cool shadow. `sea`: the ones far below.
type Tones = [string, string][]
const CLOUDS: Record<Mood, { near: Tones; sea: Tones; bounce: [string, number] }> = {
  golden: { near: [[C.cream, C.sunset], [C.impact, C.thread], [C.dusk, C.plum]], sea: [[C.sunset, C.wine], [C.thread, C.plum], [C.plum, C.plum]], bounce: [C.sunset, 1.1] },
  night: { near: [[C.light, C.navy], [C.stone, C.navy], [C.navy, C.bg]], sea: [[C.mid, C.navy], [C.navy, C.navy], [C.slate, C.bg]], bounce: [C.teal, 0.9] },
  dusk: { near: [[C.sunset, C.wine], [C.terra, C.wine], [C.plum, C.deep]], sea: [[C.terra, C.wine], [C.wine, C.plum], [C.deep, C.deep]], bounce: [C.wine, 1.2] },
}

const FRAGMENT = `varying vec2 vUv; uniform float horizon, aspect, moon; uniform vec2 sun; uniform vec3 above[5]; uniform vec3 below[4]; uniform vec3 disc, ring;
  vec3 ramp(float t, vec3 a, vec3 b, vec3 c, vec3 d, vec3 e) {
    t = clamp(t, 0.0, 1.0) * 4.0;
    return t < 1.0 ? mix(a, b, t) : t < 2.0 ? mix(b, c, t - 1.0) : t < 3.0 ? mix(c, d, t - 2.0) : mix(d, e, t - 3.0);
  }
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  void main() {
    float d = vUv.y - horizon;
    vec3 col = d > 0.0 ? ramp(1.0 - d / max(0.05, 1.25 - horizon), above[0], above[1], above[2], above[3], above[4])
                       : ramp(-d / max(0.05, horizon + 0.1), below[0], below[1], below[2], below[3], below[3] * 0.85);
    vec2 p = vec2((vUv.x - sun.x) * aspect, vUv.y - horizon - sun.y);
    float r = length(p), dark = moon * smoothstep(0.062, 0.058, length(p - vec2(0.03, 0.016)));  // a bite out of the moon
    vec2 cell = floor(vec2(vUv.x * aspect, d) * 46.0), in_ = fract(vec2(vUv.x * aspect, d) * 46.0) - 0.5;
    float star = moon * step(0.02, d) * step(0.93, hash(cell)) * smoothstep(0.16, 0.1, length(in_));
    col = mix(col, disc, star);
    col = mix(col, ring, smoothstep(0.1, 0.085, r) * (1.0 - moon));
    col = mix(col, disc, smoothstep(0.075, 0.06, r) * (1.0 - dark));
    gl_FragColor = vec4(col, 1.0);
  }`

// Where the horizon sits on screen (0 bottom, 1 top) for a camera looking down by `pitch`: lower the flatter it looks.
export const horizonAt = (pitch: number) => Math.min(1.15, 0.42 + Math.sin(pitch) * 0.95)
export const seaDepth = (span: number) => 14 + 10 * Math.max(1, span / 40)  // how far below the plazas the cloud sea lies

// A flat-bottomed cluster of puffs: a long base row in shadow, warm bodies over it, lit billows on top.
export function cloud(seed: number, [top, mid, low]: THREE.Material[]) {
  const R = rng(seed), g = new THREE.Group(), n = 6 + Math.floor(R() * 4)
  const puff = (r: number, m: THREE.Material, x: number, y: number, z: number, flat: number) => {
    const b = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 8), m)
    b.position.set(x, y, z)
    b.scale.y = flat
    g.add(b)
  }
  for (let i = 0; i < n; i++) {
    const x = (i - (n - 1) / 2) * 0.9 + (R() - 0.5) * 0.4, z = (R() - 0.5) * 1.4, r = 0.7 + R() * 0.5
    puff(r, low, x, -0.15, z, 0.5)
    puff(r * 0.95, mid, x, 0.2, z, 0.7)
  }
  for (let i = 0; i < Math.ceil(n / 2); i++) puff(0.8 + R() * 0.6, top, (i - (n / 2 - 1) / 2) * 1.1 + (R() - 0.5) * 0.6, 0.55 + R() * 0.4, (R() - 0.5) * 0.8, 0.85)
  return g
}

type Circle = { x: number; z: number; r: number }
// Open sky between (and around) the islands: spots no island is near, so a cloud there never covers one.
export function gaps(islands: Circle[], span: number, n: number) {
  const out: { x: number; z: number }[] = []
  for (let i = 3; i < 400 && out.length < n; i++) {
    const d = 3.2 * Math.sqrt(i), x = Math.sin(i * 2.39996) * d * 1.2, z = Math.cos(i * 2.39996) * d * 1.2
    if (d > span * 0.8 + 14) break
    if (islands.every((c) => Math.hypot(c.x - x, c.z - z) > c.r + 10) && out.every((c) => Math.hypot(c.x - x, c.z - z) > 12)) out.push({ x, z })
  }
  return out
}

const SEA = 34, SHAPES = 4  // clouds in the sea, and how many different ones
// islands: where they are, around the origin; span: how wide they spread.
export function createSky(scene: THREE.Scene, islands: Circle[], span: number) {
  const color = () => new THREE.Color()
  const uniforms = {
    horizon: { value: 0.9 }, aspect: { value: 1.6 }, moon: { value: 0 }, sun: { value: new THREE.Vector2(0.72, 0) },
    above: { value: Array.from({ length: 5 }, color) }, below: { value: Array.from({ length: 4 }, color) }, disc: { value: color() }, ring: { value: color() },
  }
  const back = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    depthTest: false, depthWrite: false, uniforms, fragmentShader: FRAGMENT,
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.9999, 1.0); }',
  }))
  back.frustumCulled = false
  back.renderOrder = -10
  const bounce = new THREE.DirectionalLight()  // up off the sea, so the undersides read
  bounce.position.set(6, -20, 10)

  const tones = () => Array.from({ length: 3 }, () => new THREE.MeshLambertMaterial())
  const seaTones = tones(), nearTones = tones(), k = Math.max(1, span / 40), y = -seaDepth(span)
  const sea = new THREE.Group(), near = new THREE.Group()
  const at = (x: number, py: number, z: number, s: number, turn: number) => new THREE.Matrix4().compose(new THREE.Vector3(x, py, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), turn), new THREE.Vector3(s, s, s))
  for (let shape = 0; shape < SHAPES; shape++) {
    const spots: THREE.Matrix4[] = []
    for (let i = shape; i < SEA; i += SHAPES) {
      const a = i * 2.39996, d = (8 + 6.5 * Math.sqrt(i)) * 1.3 * k
      spots.push(at(Math.sin(a) * d, y - (i % 3) * 1.5, Math.cos(a) * d, (1.7 + (i % 4) * 0.3) * k, a))
    }
    sea.add(instances(cloud(100 + shape, seaTones), spots))
  }
  // Between the islands: their tops stay below the plazas.
  gaps(islands, span, 5).forEach(({ x, z }, i) => near.add(instances(cloud(3 + i, nearTones), [at(x, -5, z, 0.9 + (i % 3) * 0.15, i * 1.7)])))
  sea.traverse((o) => { o.frustumCulled = false })
  const feet = new THREE.Group()  // these don't drift
  scene.add(back, bounce, sea, near, feet)

  const puffs = (mats: THREE.MeshLambertMaterial[], b: Blend, of: (m: Mood) => Tones) => mats.forEach((mat, i) => {
    tint(mat.color, b, (m) => of(m)[i][0])
    tint(mat.emissive, b, (m) => of(m)[i][1])
    mat.emissiveIntensity = i === 2 ? 0.3 : 0.15
  })
  const away = new THREE.Vector3()
  return {
    near, sea,
    // A cloud of the sea at the foot of each waterfall, so it disappears into it.
    catchFalls(at0: [number, number][]) {
      if (at0.length) feet.add(instances(cloud(107, seaTones), at0.map(([x, z], i) => at(x, y + 1, z, 1.6, i))))
    },
    // Cloud banks under the regions of a huge repo (three/regions.ts): [x, y, z, size] each.
    bank(at0: [number, number, number, number][]) {
      feet.add(instances(cloud(211, seaTones), at0.map(([x, py, z, s], i) => at(x, py, z, s, i * 1.7))))
    },
    paint(b: Blend) {
      uniforms.above.value.forEach((c, i) => tint(c, b, (m) => RAMPS[m].above[i]))
      uniforms.below.value.forEach((c, i) => tint(c, b, (m) => RAMPS[m].below[i]))
      tint(uniforms.disc.value, b, (m) => RAMPS[m].disc[0])
      tint(uniforms.ring.value, b, (m) => RAMPS[m].disc[1])
      uniforms.moon.value = level(b, (m) => (RAMPS[m].moon ? 1 : 0))  // the stars come out with it
      puffs(nearTones, b, (m) => CLOUDS[m].near)
      puffs(seaTones, b, (m) => CLOUDS[m].sea)
      tint(bounce.color, b, (m) => CLOUDS[m].bounce[0])
      bounce.intensity = level(b, (m) => CLOUDS[m].bounce[1])
    },
    follow(camera: THREE.OrthographicCamera) {
      uniforms.horizon.value = horizonAt(Math.asin(-camera.getWorldDirection(away).y))
      uniforms.aspect.value = (camera.right - camera.left) / (camera.top - camera.bottom)
    },
    drift(t: number) {  // slowly: you notice only that it isn't still
      sea.rotation.y = t * 0.004
      near.children.forEach((c, i) => { c.position.x = Math.sin(t * 0.05 + i * 2) * 1.2 })
    },
    // Half the clouds in the sea, for a slow device.
    thin(on: boolean) { sea.traverse((o) => { if (o instanceof THREE.InstancedMesh) o.count = on ? Math.ceil(o.instanceMatrix.count / 2) : o.instanceMatrix.count }) },
  }
}
