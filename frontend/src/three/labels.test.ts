import { expect, it } from 'vitest'
import { declutter } from './labels'

it('keeps the first of two labels that would cover each other', () => {
  const boxes = [{ x: 0, y: 0, w: 80, h: 20 }, { x: 40, y: 10, w: 80, h: 20 }, { x: 0, y: 30, w: 80, h: 20 }]
  expect(declutter(boxes)).toEqual([boxes[0], null, boxes[2]])
})

it('moves a file name a little out of the way rather than hide it', () => {
  const name = { x: 0, y: 100, w: 80, h: 20, nudge: true }
  expect(declutter([name, name, name]).map((b) => b!.y)).toEqual([100, 76, 124])
  expect(declutter(Array(6).fill(name))[5]).toBeNull()  // only so far
})
