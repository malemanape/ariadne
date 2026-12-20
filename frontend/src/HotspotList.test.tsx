import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import HotspotList from './HotspotList'

it('offers to try again or open Blast radius when the commit history cannot be read', () => {
  const onRetry = vi.fn(), onBlast = vi.fn()
  render(<HotspotList heat={null} error="GitHub is busy." onOpen={() => {}} onRetry={onRetry} onBlast={onBlast} />)
  expect(screen.getByRole('alert').textContent).toContain('GitHub is busy.')
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  fireEvent.click(screen.getByRole('button', { name: 'Open Blast radius instead' }))
  expect(onRetry).toHaveBeenCalledOnce()
  expect(onBlast).toHaveBeenCalledOnce()
})

it('keeps the list when a later error comes, and offers no retry then', () => {
  render(<HotspotList heat={{ commits: 3, since: null, until: null, files: { 'a.py': 2 } }} error="a.py isn't in this city."
    onOpen={() => {}} onRetry={() => {}} onBlast={() => {}} />)
  expect(screen.getByText('a.py')).toBeTruthy()
  expect(screen.getByRole('alert')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
})
