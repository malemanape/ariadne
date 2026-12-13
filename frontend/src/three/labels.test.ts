import { expect, it } from 'vitest'
import { declutter } from './labels'

it('keeps the first of two labels that would cover each other', () => {
  expect(declutter([{ x: 0, y: 0, w: 80, h: 20 }, { x: 40, y: 10, w: 80, h: 20 }, { x: 0, y: 30, w: 80, h: 20 }])).toEqual([true, false, true])
})
