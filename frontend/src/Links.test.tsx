import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import App from './App'

vi.mock('./Graph', () => ({ default: ({ thread }: { thread: unknown[] }) => <p>view: {thread.length} steps</p> }))
vi.mock('./three/stage', () => ({ createStage: () => ({ setBuilt: () => {}, dispose: () => {} }) }))

// The backend: every city is there except the `unbuilt` ones, until something builds them.
const NOT_BUILT = 'Nobody has built this city yet, or it was cleared away after a quiet month. You can build it now.'
const step = { node_id: 'a', kind: 'file', name: 'a.py', file_path: 'a.py', start_line: 1, end_line: 1 }
const ANSWER = { answer: 'By [1].', sources: [step], node_ids: ['a'] }
let saved: unknown = null, unbuilt: string[] = []
const calls: { path: string; body: { url?: string; build?: boolean; question?: string } }[] = []
const asked = (path: string) => calls.filter((c) => c.path.endsWith(path)).map((c) => c.body)
vi.stubGlobal('fetch', vi.fn(async (path: string, init?: RequestInit) => {
  const body = init?.body ? JSON.parse(String(init.body)) : {}
  calls.push({ path, body })
  const ok = (json: unknown) => ({ ok: true, headers: new Headers(), json: async () => json })
  if (path.endsWith('/repos')) {
    if (unbuilt.includes(body.url) && body.build === false) return { ok: false, json: async () => ({ detail: NOT_BUILT }) }
    return ok({ id: 'r', url: body.url, status: 'ready', error: null })
  }
  return ok(path.endsWith('/health') ? { status: 'ok' } : path.endsWith('/saved-answer') ? saved
    : path.endsWith('/ask') ? ANSWER : path.endsWith('/map') ? { files: [], imports: [], calls: [] } : {})
}))
beforeEach(() => {
  localStorage.clear()
  calls.length = 0
  saved = null
  unbuilt = []
})
const openAt = (address: string) => {
  history.replaceState(null, '', address)
  return render(<App />)
}
const box = async () => await screen.findByLabelText('Question') as HTMLInputElement
const city = (name: string) => screen.findByTitle(`https://github.com/${name}`)

it('opens the city in a link with its question ready, and asks only when told to', async () => {
  localStorage.setItem('ariadne.panel', 'closed')  // folded on an earlier visit: the question must still show
  openAt('/r/pallets/itsdangerous?ask=How%20does%20signing%20work%3F')
  expect((await box()).value).toBe('How does signing work?')
  expect(screen.getByRole('button', { name: 'Fold the side panel' })).toBeTruthy()
  await waitFor(() => expect(asked('/saved-answer')).toEqual([{ question: 'How does signing work?' }]))
  await act(async () => {})
  expect((await box()).value).toBe('How does signing work?')
  expect(asked('/repos')).toEqual([{ url: 'https://github.com/pallets/itsdangerous', build: false }])
  expect(asked('/ask')).toEqual([])  // nobody's allowance is spent yet
  fireEvent.click(screen.getByRole('button', { name: 'Ask' }))
  expect(await screen.findByRole('button', { name: 'Go to step 1' })).toBeTruthy()
  expect(asked('/ask')).toEqual([{ question: 'How does signing work?' }])
})

it('shows a saved answer and its thread at once', async () => {
  saved = ANSWER
  openAt('/r/pallets/itsdangerous?ask=How%3F')
  expect(await screen.findByRole('heading', { name: 'How?' })).toBeTruthy()
  expect(await screen.findByText('view: 1 steps')).toBeTruthy()
  expect((await box()).value).toBe('')
  expect(asked('/ask')).toEqual([])
})

it('offers to build a city that is not there, and keeps the question', async () => {
  unbuilt = ['https://github.com/o/new']
  openAt('/r/o/new?ask=How%3F')
  expect((await screen.findByRole('alert')).textContent).toBe(NOT_BUILT)
  fireEvent.click(screen.getByRole('button', { name: 'Build the city' }))
  expect((await box()).value).toBe('How?')
  expect(asked('/repos').map((b) => b.build)).toEqual([false, undefined])
  expect(location.pathname + location.search).toBe('/r/o/new?ask=How%3F')
})

it('gives each city its address, and follows Back and Forward', async () => {
  openAt('/?dev=1')
  expect(asked('/repos')).toEqual([])
  fireEvent.click(screen.getByText('pallets/itsdangerous'))
  await city('pallets/itsdangerous')
  expect(location.pathname + location.search).toBe('/r/pallets/itsdangerous?dev=1')
  fireEvent.click(screen.getByRole('button', { name: 'Menu' }))
  fireEvent.click(screen.getByRole('menuitem', { name: 'Open another repo' }))
  expect(location.pathname).toBe('/')
  fireEvent.click(screen.getByText('pallets/markupsafe'))
  await city('pallets/markupsafe')

  act(() => history.back())
  expect(await screen.findByLabelText('GitHub repo link')).toBeTruthy()
  act(() => history.back())
  await city('pallets/itsdangerous')
  act(() => history.go(2))
  await city('pallets/markupsafe')
  expect(location.pathname).toBe('/r/pallets/markupsafe')
  expect(asked('/repos').map((b) => b.build)).toEqual([undefined, undefined, false, false])
})

it('copies a link to the city and to an answer, or shows it where copying is refused', async () => {
  const writeText = vi.fn<(text: string) => Promise<void>>(async () => {})
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })  // jsdom has none
  try {
    openAt('/')
    fireEvent.click(screen.getByText('pallets/itsdangerous'))
    fireEvent.click(await screen.findByRole('button', { name: 'Copy link to this city' }))
    expect(await screen.findByRole('button', { name: 'Link copied' })).toBeTruthy()
    expect(writeText).toHaveBeenLastCalledWith(`${location.origin}/r/pallets/itsdangerous`)

    fireEvent.change(await box(), { target: { value: 'How & why?' } })
    fireEvent.click(screen.getByRole('button', { name: 'Ask' }))
    writeText.mockRejectedValueOnce(new Error('denied'))
    fireEvent.click(await screen.findByRole('button', { name: 'Copy link' }))
    const link = `${location.origin}/r/pallets/itsdangerous?ask=How%20%26%20why%3F`
    expect((await screen.findByLabelText('Link to copy') as HTMLInputElement).value).toBe(link)
    expect(writeText).toHaveBeenLastCalledWith(link)
  } finally {
    Reflect.deleteProperty(navigator, 'clipboard')
  }
})
