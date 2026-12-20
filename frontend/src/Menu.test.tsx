import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import Menu from './Menu'

it('opens a menu of actions, moves with the arrow keys, and closes with Esc back on the button', () => {
  const help = vi.fn(), key = vi.fn()
  render(<Menu items={[{ name: 'How it works', go: help, checked: false }, { name: 'Gemini key', go: key }]} />)
  const button = screen.getByRole('button', { name: 'Menu' })
  expect(button.getAttribute('aria-haspopup')).toBe('menu')
  fireEvent.click(button)
  expect(button.getAttribute('aria-expanded')).toBe('true')
  const items = [...screen.getByRole('menu').children] as HTMLElement[]
  expect(items.map((i) => i.textContent)).toEqual(['How it works', 'Gemini key'])
  expect(document.activeElement).toBe(items[0])
  fireEvent.keyDown(items[0], { key: 'ArrowDown' })
  expect(document.activeElement).toBe(items[1])
  fireEvent.keyDown(items[1], { key: 'ArrowDown' })  // wraps around
  expect(document.activeElement).toBe(items[0])
  fireEvent.keyDown(items[0], { key: 'End' })
  expect(document.activeElement).toBe(items[1])
  fireEvent.keyDown(items[1], { key: 'Escape' })
  expect(screen.queryByRole('menu')).toBeNull()
  expect(document.activeElement).toBe(button)
  expect(key).not.toHaveBeenCalled()
})

it('runs an item, closes, and closes on a click elsewhere', () => {
  const key = vi.fn()
  render(<><Menu items={[{ name: 'Gemini key', go: key }]} /><p>elsewhere</p></>)
  const button = screen.getByRole('button', { name: 'Menu' })
  fireEvent.keyDown(button, { key: 'ArrowDown' })
  fireEvent.click(screen.getByRole('menuitem', { name: 'Gemini key' }))
  expect(key).toHaveBeenCalledOnce()
  expect(screen.queryByRole('menu')).toBeNull()
  expect(document.activeElement).toBe(button)
  fireEvent.click(button)
  fireEvent.pointerDown(screen.getByText('elsewhere'))
  expect(screen.queryByRole('menu')).toBeNull()
})
