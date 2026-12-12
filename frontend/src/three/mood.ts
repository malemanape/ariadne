// One mood per mode (docs/design/spec.md, "Moods"): golden hour for the map, tour and thread; night for hotspots;
// dusk for the blast radius. A mood is a sky, a light rig, and the colours that glow in it.
import * as THREE from 'three'
import { C } from './palette'

export type Mood = 'golden' | 'night' | 'dusk'

export const moodFor = ({ impact, heat }: { impact: boolean; heat: boolean }): Mood => (impact ? 'dusk' : heat ? 'night' : 'golden')

export const LIGHTS: Record<Mood, { sky: string; fill: number; sun: string; sunPower: number; rim: number }> = {
  golden: { sky: C.cream, fill: 1.0, sun: C.impact, sunPower: 2.8, rim: 1.1 },
  night: { sky: C.light, fill: 1.3, sun: C.light, sunPower: 1.2, rim: 0.6 },  // cool and dim: the moon
  dusk: { sky: C.thread, fill: 1.1, sun: C.wine, sunPower: 2.6, rim: 0.8 },  // a red low sun
}

// Window glass when lit: [colour, emissive].
export const GLOW: Record<Mood, [string, string]> = {
  golden: [C.impact, C.sunset],  // the floor the thread reached
  night: [C.glow, C.sky],  // windows by commit count
  dusk: [C.impact, C.thread],  // may be affected
}

// The sky through an interior's windows: [colour, emissive].
export const PANE: Record<Mood, [string, string]> = { golden: [C.sunset, C.thread], night: [C.navy, C.navy], dusk: [C.wine, C.wine] }

const STOPS: Record<Mood, [number, string][]> = {
  golden: [[0, C.navy], [0.32, C.plum], [0.55, C.wine], [0.74, C.thread], [0.88, C.impact], [1, C.cream]],
  night: [[0, C.bg], [0.5, C.navy], [0.85, C.blue], [1, C.teal]],
  dusk: [[0, C.deep], [0.35, C.plum], [0.65, C.wine], [0.9, C.terra], [1, C.thread]],
}

// The sky as a canvas gradient with a sun (or moon and stars) and a few clouds; the pixel pass dithers it.
export function sky(mood: Mood) {
  const c = document.createElement('canvas')
  c.width = 512
  c.height = 288
  paintSky(c, mood, 0)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

// The clouds pass: redraw the sky with them `shift` canvas pixels further on.
export function driftSky(t: THREE.CanvasTexture<HTMLCanvasElement>, mood: Mood, shift: number) {
  paintSky(t.image, mood, shift)
  t.needsUpdate = true
}

function paintSky(c: HTMLCanvasElement, mood: Mood, shift: number) {
  const g = c.getContext('2d')!
  const grad = g.createLinearGradient(0, 0, 0, c.height)
  for (const [at, col] of STOPS[mood]) grad.addColorStop(at, col)
  g.fillStyle = grad
  g.fillRect(0, 0, c.width, c.height)
  const disc = (x: number, y: number, r: number, col: string) => {
    g.fillStyle = col
    g.beginPath()
    g.arc(x, y, r, 0, Math.PI * 2)
    g.fill()
  }
  if (mood === 'night') {
    g.fillStyle = C.ink
    for (let i = 0; i < 70; i++) g.fillRect((i * 137) % 512, (i * 71) % 180, 2, 2)
    disc(400, 70, 22, C.light)
    disc(410, 64, 20, C.bg)  // a crescent
  } else {
    const y = mood === 'dusk' ? 250 : 196
    disc(380, y, 44, mood === 'dusk' ? C.thread : C.impact)
    disc(380, y, 32, mood === 'dusk' ? C.sunset : C.cream)
  }
  g.fillStyle = mood === 'night' ? C.navy : C.dusk
  for (const [x, y, w] of [[60, 70, 120], [110, 58, 70], [300, 110, 150], [350, 98, 80], [440, 40, 90]]) {
    g.beginPath()
    g.roundRect(((x + shift + 160) % (c.width + 160)) - 160, y, w, 14, 7)  // off the right edge, back in from the left
    g.fill()
  }
}
