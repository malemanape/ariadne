/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'

// The colours as index.css defines them, so this checks what ships. (Vitest stubs CSS imports, so read the file.)
const css = readFileSync('src/index.css', 'utf8')
const color = Object.fromEntries([...css.matchAll(/--color-([\w-]+):\s*(#[0-9a-f]{6})/g)].map((m) => [m[1], m[2]]))

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a: string, b: string) => {
  const [x, y] = [luminance(color[a]), luminance(color[b])].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}

// [text, background] pairs the UI uses.
const PAIRS = [
  ['ink', 'bg'], ['light', 'bg'], ['mid', 'bg'], ['error', 'bg'],
  ['ink', 'navy'], ['soft', 'navy'], ['light', 'navy'], ['error', 'navy'], ['lime', 'navy'],
  ['ink', 'slate'], ['ink', 'stone'], ['bg', 'ink'], ['bg', 'thread'], ['bg', 'impact'], ['bg', 'lime'],
  ['ink', 'heat-1'], ['ink', 'plum'], ['light', 'plum'], ['ink', 'heat-2'], ['ink', 'heat-3'],
]

test.each(PAIRS)('%s text on %s meets 4.5:1', (text, bg) => {
  expect(contrast(text, bg)).toBeGreaterThanOrEqual(4.5)
})

test('every colour ships, also one that no class name uses', () => {
  expect(css).toContain('@theme static {')  // Portrait.tsx reads its colours by variable, which Tailwind can't see
})
