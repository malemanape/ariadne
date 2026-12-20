import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import App from './App'
import { api } from './api'

vi.mock('./three/stage', () => ({ createStage: () => ({ setBuilt: () => {}, dispose: () => {} }) }))

const KEY = 'AIza-my_own.key0123456789'
const NEEDS = 'Building a new city needs your own free Gemini key.'
const fetched = vi.fn()
const reply = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body })
const keyOf = (call: unknown[]) => (call[1] as RequestInit).headers as Record<string, string>

beforeEach(() => {
  localStorage.clear()
  fetched.mockReset()
  vi.stubGlobal('fetch', fetched)
})

it('a build that needs a key offers the dialog, checks the key once, saves it here only and carries on', async () => {
  let keyWorks = false
  fetched.mockImplementation(async (url: string, init?: RequestInit) => {
    if (url.endsWith('/health')) return reply(200, { status: 'ok' })
    if (url.endsWith('/key/check')) return keyWorks ? reply(200, { ok: true }) : reply(400, { detail: "That Gemini key doesn't work." })
    return new Headers(init?.headers).has('X-Gemini-Key') ? reply(400, { detail: 'Not found on GitHub' }) : reply(403, { detail: NEEDS })
  })
  render(<App />)
  fireEvent.change(screen.getByLabelText('GitHub repo link'), { target: { value: 'https://github.com/o/r' } })
  fireEvent.click(screen.getByText('Build the city'))
  expect((await screen.findByRole('alert')).textContent).toBe(NEEDS)
  fireEvent.click(screen.getByText('Add your Gemini key'))

  fireEvent.change(screen.getByLabelText('Paste your key'), { target: { value: ` ${KEY} ` } })
  fireEvent.click(screen.getByText('Check and save'))
  await screen.findByText("That Gemini key doesn't work.")
  expect(localStorage.length).toBe(0)  // a key that fails isn't kept

  keyWorks = true
  fireEvent.click(screen.getByText('Check and save'))
  await screen.findByText(/couldn't find that repo/)  // the build went on by itself, past the key
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(Object.values({ ...localStorage })).toEqual([KEY])
  const calls = fetched.mock.calls.filter(([url]) => !url.endsWith('/health'))
  expect(calls.map(([url]) => url)).toEqual(['/api/repos', '/api/key/check', '/api/key/check', '/api/repos'])
  expect(calls.every(([url, init]) => !url.includes(KEY) && !String(init.body).includes(KEY))).toBe(true)  // the header only
})

it('removes the key, and then sends none', async () => {
  localStorage.setItem('ariadne.geminiKey', KEY)
  fetched.mockImplementation(async () => reply(200, { status: 'ok' }))
  render(<App />)
  await api('/repos/x')
  expect(keyOf(fetched.mock.lastCall!)['X-Gemini-Key']).toBe(KEY)
  fireEvent.click(screen.getByRole('button', { name: 'Menu' }))
  fireEvent.click(screen.getByRole('menuitem', { name: 'Gemini key' }))
  expect(screen.getByText('6789')).toBeTruthy()
  fireEvent.click(screen.getByText('Remove key'))
  await waitFor(() => expect(localStorage.length).toBe(0))
  await api('/repos/x')
  expect('X-Gemini-Key' in keyOf(fetched.mock.lastCall!)).toBe(false)
})
