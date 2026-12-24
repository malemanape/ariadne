// One mood per mode (docs/design/spec.md, "Moods"): golden hour for the map, tour and thread; night for hotspots;
// dusk for the blast radius. A mood is a sky (sky.ts), a light rig, and the colours that glow in it.
// The sky and the light turn from one mood to the next over a second (`createTurn`).
import * as THREE from 'three'
import { C } from './palette'

export type Mood = 'golden' | 'night' | 'dusk'

export const moodFor = ({ impact, heat }: { impact: boolean; heat: boolean }): Mood => (impact ? 'dusk' : heat ? 'night' : 'golden')

export const LIGHTS: Record<Mood, { sky: string; fill: number; sun: string; sunPower: number; rim: number }> = {
  golden: { sky: C.cream, fill: 1.0, sun: C.impact, sunPower: 2.8, rim: 1.1 },
  night: { sky: C.light, fill: 1.3, sun: C.light, sunPower: 1.2, rim: 0.6 },  // cool and dim: the moon
  dusk: { sky: C.thread, fill: 1.1, sun: C.wine, sunPower: 2.6, rim: 0.8 },  // a red low sun
}

// How much of each mood shows, adding up to 1. Colours and strengths are mixed from it.
export type Blend = Record<Mood, number>
const MOODS = Object.keys(LIGHTS) as Mood[]
export const only = (m: Mood): Blend => ({ golden: 0, night: 0, dusk: 0, [m]: 1 })
export const level = (b: Blend, of: (m: Mood) => number) => MOODS.reduce((sum, m) => sum + b[m] * of(m), 0)
const part = new THREE.Color()
export function tint(color: THREE.Color, b: Blend, of: (m: Mood) => string) {
  color.setRGB(0, 0, 0)
  for (const m of MOODS) color.add(part.set(of(m)).multiplyScalar(b[m]))
}

export function light(b: Blend, { fill, sun, rim }: { fill: THREE.HemisphereLight; sun: THREE.DirectionalLight; rim: THREE.DirectionalLight }) {
  tint(fill.color, b, (m) => LIGHTS[m].sky)
  tint(sun.color, b, (m) => LIGHTS[m].sun)
  fill.intensity = level(b, (m) => LIGHTS[m].fill)
  sun.intensity = level(b, (m) => LIGHTS[m].sunPower)
  rim.intensity = level(b, (m) => LIGHTS[m].rim)
}

// Turns a scene from the mood it shows to the one last asked for. A change of mind on the way starts from what shows
// then, so nothing jumps. The first mood asked for is there at once (a view opened on Hotspots opens at night), and so
// is every one with reduced motion.
const TURN_S = 1
export function createTurn(reduced: boolean, apply: (b: Blend) => void) {
  let to: Mood = 'golden', shows = only(to), first = true
  let turn: { from: Blend; start: number | null } | null = null  // it starts with the next frame: switching modes can hold one up
  apply(shows)
  return {
    set(m: Mood) {
      const cut = first || reduced
      first = false
      if (m === to) return
      to = m
      if (cut) apply(shows = only(m))
      else turn = { from: shows, start: null }
    },
    move(t: number) {
      if (!turn) return
      const { from } = turn, u = THREE.MathUtils.smoothstep(t - (turn.start ??= t), 0, TURN_S), end = only(to)
      const mix = (m: Mood) => from[m] * (1 - u) + end[m] * u
      if (u === 1) turn = null
      apply(shows = { golden: mix('golden'), night: mix('night'), dusk: mix('dusk') })
    },
  }
}

// Window glass when lit: [colour, emissive].
export const GLOW: Record<Mood, [string, string]> = {
  golden: [C.impact, C.sunset],  // the floor the thread reached
  night: [C.glow, C.sky],  // windows by commit count
  dusk: [C.impact, C.thread],  // may be affected
}

// The sky through an interior's windows: [colour, emissive].
export const PANE: Record<Mood, [string, string]> = { golden: [C.sunset, C.thread], night: [C.navy, C.navy], dusk: [C.wine, C.wine] }
