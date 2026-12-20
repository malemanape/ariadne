import { expect, it } from 'vitest'
import { clearOf, declutter } from './labels'

it('keeps the first of two labels that would cover each other', () => {
  const boxes = [{ x: 0, y: 0, w: 80, h: 20 }, { x: 40, y: 10, w: 80, h: 20 }, { x: 0, y: 30, w: 80, h: 20 }]
  expect(declutter(boxes)).toEqual([boxes[0], null, boxes[2]])
})

it('moves a file name a little out of the way rather than hide it', () => {
  const name = { x: 0, y: 100, w: 80, h: 20, nudge: true }
  expect(declutter([name, name, name]).map((b) => b!.y)).toEqual([100, 76, 124])
  expect(declutter(Array(6).fill(name))[5]).toBeNull()  // only so far
})

it('moves a name off the dock: to its left, or above it where the left has no room', () => {
  const dock = { x: 300, y: 200, w: 100, h: 150 }
  expect(clearOf({ x: 280, y: 250, w: 80, h: 20 }, [dock])).toEqual({ x: 216, y: 250, w: 80, h: 20 })
  expect(clearOf({ x: 10, y: 250, w: 80, h: 20 }, [dock])).toEqual({ x: 10, y: 250, w: 80, h: 20 })  // clear already
  expect(clearOf({ x: 20, y: 250, w: 80, h: 20 }, [{ x: 30, y: 200, w: 100, h: 150 }])).toEqual({ x: 20, y: 176, w: 80, h: 20 })
})
