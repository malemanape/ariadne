import { render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import ErrorBoundary from './ErrorBoundary'

it('shows a friendly page with a way forward when the app crashes, without the raw error', () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})  // React logs the crash
  const Broken = () => { throw new Error('x is not a function') }
  render(<ErrorBoundary><Broken /></ErrorBoundary>)
  expect(screen.getByRole('alert').textContent).toMatch(/lost the thread/)
  expect(screen.getByRole('button', { name: 'Reload' })).toBeTruthy()
  expect(screen.getByRole('link', { name: 'Back to the start' }).getAttribute('href')).toBe('/')
  expect(document.body.textContent).not.toMatch(/not a function/)
  vi.restoreAllMocks()
})
