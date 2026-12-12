import { expect, it } from 'vitest'
import { builtOf } from './stage'

it('the city rises one keep after another', () => {
  expect(builtOf(0, 4)).toEqual([0, 0, 0, 0])
  expect(builtOf(0.375, 4)).toEqual([1, 0.5, 0, 0])
  expect(builtOf(1, 4)).toEqual([1, 1, 1, 1])
})
