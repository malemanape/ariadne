import { describe, expect, it } from 'vitest'
import { moodFor } from './mood'

describe('moods', () => {
  it('pick one mood per mode: blast radius over hotspots over the map', () => {
    expect(moodFor({ impact: false, heat: false })).toBe('golden')
    expect(moodFor({ impact: false, heat: true })).toBe('night')
    expect(moodFor({ impact: true, heat: true })).toBe('dusk')
  })
})
