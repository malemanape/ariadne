/// <reference types="node" />
import { render } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import Portrait from './Portrait'

it("draws Ariadne in the palette's colours, her thread running from the ball out of the right edge", () => {
  const { container } = render(<Portrait />), css = readFileSync('src/index.css', 'utf8')
  const pixels = [...container.querySelectorAll('rect')].map((r) => ({ x: Number(r.getAttribute('x')), y: Number(r.getAttribute('y')), fill: r.getAttribute('fill')! }))
  for (const { x, y, fill } of pixels) {
    expect(Math.max(x, y)).toBeLessThan(16)
    expect(css).toContain(`${fill.slice(4, -1)}: #`)
  }
  const strand = pixels.filter((p) => p.y === 15 && p.fill === 'var(--color-thread)').map((p) => p.x)
  expect(strand).toEqual(Array.from({ length: 15 }, (_, i) => i + 1))  // unbroken
})
