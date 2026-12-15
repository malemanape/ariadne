import { expect, it } from 'vitest'
import { createPace } from './pace'

it('drops one thing at a time while most frames are slow, in order, and nothing on a fast device', () => {
  const run = (frame: number, n: number) => {
    const levels: number[] = [], pace = createPace((l) => levels.push(l))
    for (let i = 1; i <= n; i++) pace(i * frame)
    return levels
  }
  expect(run(1 / 60, 1000)).toEqual([])
  expect(run(1 / 15, 130)).toEqual([1, 2])
  expect(run(1 / 15, 1000)).toEqual([1, 2, 3, 4])
  expect(run(2, 500)).toEqual([])  // a tab in the background
})
