import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import Intro from './Intro'

it('walks three bubbles with Next, and remembers it was seen', () => {
  localStorage.clear()
  const onClose = vi.fn()
  render(<Intro onClose={onClose} />)
  expect(screen.getByText('1 of 3 · The city')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Next' }))
  fireEvent.click(screen.getByRole('button', { name: 'Next' }))
  expect(screen.getByText('3 of 3 · The thread')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Skip' })).toBeTruthy()  // always there
  fireEvent.click(screen.getByRole('button', { name: 'Done' }))
  expect(onClose).toHaveBeenCalled()
  expect(localStorage.getItem('ariadne.intro')).toBe('seen')
})
