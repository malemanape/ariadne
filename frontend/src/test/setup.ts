import { cleanup } from '@testing-library/react'
import { afterEach, vi } from 'vitest'

afterEach(cleanup)

// jsdom has no matchMedia; tests flip `matches` to simulate prefers-reduced-motion.
export const motion = { reduced: false }
Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: vi.fn((query: string) => ({
    matches: query.includes('reduce') && motion.reduced,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })),
})
