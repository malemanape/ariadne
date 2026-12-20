import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import JumpTo from './JumpTo'
import KeyDialog from './KeyDialog'

it('keeps Tab inside the key dialog, both ways round', () => {
  render(<KeyDialog onSaved={() => {}} onClose={() => {}} />)
  const dialog = screen.getByRole('dialog', { name: 'Gemini key' })
  const close = screen.getByRole('button', { name: 'Close' }), link = screen.getByRole('link', { name: 'Google AI Studio' })
  close.focus()
  fireEvent.keyDown(dialog, { key: 'Tab' })
  expect(document.activeElement).toBe(link)  // the first control
  fireEvent.keyDown(dialog, { key: 'Tab', shiftKey: true })
  expect(document.activeElement).toBe(close)
  screen.getByLabelText('Paste your key').focus()
  fireEvent.keyDown(dialog, { key: 'Tab' })
  expect(document.activeElement).toBe(screen.getByLabelText('Paste your key'))  // the middle: left to the browser
})

it('keeps Tab on the search box of Jump to', () => {
  render(<JumpTo map={null} onGo={vi.fn()} onClose={vi.fn()} />)
  const box = screen.getByRole('combobox')
  expect(document.activeElement).toBe(box)
  const tab = fireEvent.keyDown(box, { key: 'Tab' })
  expect(tab).toBe(false)  // default prevented: focus doesn't leave for the page behind
  expect(document.activeElement).toBe(box)
})
