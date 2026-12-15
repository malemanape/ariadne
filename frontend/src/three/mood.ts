// One mood per mode (docs/design/spec.md, "Moods"): golden hour for the map, tour and thread; night for hotspots;
// dusk for the blast radius. A mood is a sky (sky.ts), a light rig, and the colours that glow in it.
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
