import { expect, it } from 'vitest'
import { moveFor } from './moves'

const press = (key: string, init: KeyboardEventInit = {}, on: Element = document.body) => {
  const e = new KeyboardEvent('keydown', { key, ...init })
  Object.defineProperty(e, 'target', { value: on })
  return moveFor(e)
}

it('maps the camera keys, with caps lock on or off', () => {
  expect(['ArrowLeft', 'W', '+', '-', 'q', 'E', 'Home', '0', 'Escape'].map((k) => press(k)))
    .toEqual(['pan-left', 'pan-up', 'zoom-in', 'zoom-out', 'turn-left', 'turn-right', 'home', 'home', 'back'])
  expect(press('f')).toBeNull()
})

it('leaves typing, browser shortcuts and dialogs alone', () => {
  expect(press('a', {}, document.createElement('input'))).toBeNull()
  expect(press('-', { ctrlKey: true })).toBeNull()
  const dialog = document.createElement('div')
  dialog.setAttribute('role', 'dialog')
  expect(press('Escape', {}, dialog.appendChild(document.createElement('button')))).toBeNull()
})
