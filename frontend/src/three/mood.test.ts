import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { createTurn, LIGHTS, moodFor, only, tint, type Blend, type Mood } from './mood'

describe('moods', () => {
  it('pick one mood per mode: blast radius over hotspots over the map', () => {
    expect(moodFor({ impact: false, heat: false })).toBe('golden')
    expect(moodFor({ impact: false, heat: true })).toBe('night')
    expect(moodFor({ impact: true, heat: true })).toBe('dusk')
  })
})

describe('turning from one mood to the next', () => {
  const turning = (reduced = false) => {
    const seen: Blend[] = [], turn = createTurn(reduced, (b) => seen.push(b))
    turn.set('golden')  // the first one a view asks for
    return { seen, turn, now: () => seen.at(-1)! }
  }
  it('takes a second from the first frame after the switch, then does nothing more', () => {
    const { seen, turn, now } = turning()
    turn.set('night')
    expect(now()).toEqual(only('golden'))
    turn.move(7)  // however long the switch itself took
    expect(now()).toEqual(only('golden'))
    turn.move(7.5)
    expect(now()).toEqual({ golden: 0.5, night: 0.5, dusk: 0 })
    turn.set('night')  // a step or a filter asks for the same mood again: no restart
    turn.move(8)
    expect(now()).toEqual(only('night'))
    const n = seen.length
    turn.move(9)
    expect(seen).toHaveLength(n)
  })
  it('carries on from what shows when you change your mind', () => {
    const { turn, now } = turning()
    turn.set('night')
    turn.move(0)
    turn.move(0.5)
    turn.set('dusk')
    turn.move(1)
    expect(now()).toEqual({ golden: 0.5, night: 0.5, dusk: 0 })
    turn.move(1.5)
    expect(now()).toEqual({ golden: 0.25, night: 0.25, dusk: 0.5 })
    turn.set('golden')
    turn.move(2)
    turn.move(3)
    expect(now()).toEqual(only('golden'))
  })
  it('is there at once for the first mood, and for every one with reduced motion', () => {
    const seen: Blend[] = [], opened = createTurn(false, (b) => seen.push(b))
    opened.set('night')
    expect(seen.at(-1)).toEqual(only('night'))
    const { turn, now } = turning(true)
    turn.set('dusk')
    expect(now()).toEqual(only('dusk'))
  })
  it('mixes colours, and lands exactly on a mood\'s own', () => {
    const c = new THREE.Color(), of = (m: Mood) => LIGHTS[m].sun
    tint(c, only('dusk'), of)
    expect(`#${c.getHexString()}`).toBe(LIGHTS.dusk.sun)
    tint(c, { golden: 0.5, night: 0, dusk: 0.5 }, of)
    expect(c.r).toBeCloseTo((new THREE.Color(LIGHTS.golden.sun).r + new THREE.Color(LIGHTS.dusk.sun).r) / 2)
  })
})
