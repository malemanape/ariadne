import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import Busy from './Busy'
import { motion } from './test/setup'

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => {
  vi.useRealTimers()
  motion.reduced = false
})

const dots = () => document.querySelectorAll('.busy-dot').length

it('waits a moment before it shows, so quick answers do not flicker', () => {
  render(<Busy label="Reading the code…" />)
  const status = screen.getByRole('status')
  expect(status.getAttribute('aria-live')).toBe('polite')  // there from the start, so the words are announced
  expect(status.textContent).toBe('')
  act(() => { vi.advanceTimersByTime(149) })
  expect(status.textContent).toBe('')
  act(() => { vi.advanceTimersByTime(1) })
  expect(status.textContent).toBe('Reading the code…')
  expect(dots()).toBe(3)
})

it('shows at once with no delay, centred over the area as an overlay', () => {
  render(<Busy label="Building the city…" overlay delay={0} />)
  expect(screen.getByRole('status').textContent).toBe('Building the city…')
  expect(screen.getByRole('status').className).toContain('place-items-center')
})

it('keeps its words but stops blinking with reduced motion', () => {
  motion.reduced = true
  render(<Busy label="Thinking about your question…" delay={0} />)
  expect(screen.getByRole('status').textContent).toBe('Thinking about your question…')
  expect(dots()).toBe(0)
  expect(screen.getByRole('status').querySelectorAll('[aria-hidden] > span')).toHaveLength(3)
})

it('changes its words when the wait gets long, so it does not look stuck', () => {
  render(<Busy label="Thinking…" slow="Still thinking…" />)
  act(() => { vi.advanceTimersByTime(9_999) })
  expect(screen.getByRole('status').textContent).toBe('Thinking…')
  act(() => { vi.advanceTimersByTime(1) })
  expect(screen.getByRole('status').textContent).toBe('Still thinking…')
})
