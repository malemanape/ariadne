import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import App from './App'
import type { Mode } from './Graph'

// The views need a canvas or React Flow's measuring; stand in for them and show what they were given.
vi.mock('./Graph', () => ({
  default: ({ mode, thread, heat, impact }: { mode: Mode; thread: unknown[]; heat: unknown; impact: unknown }) => (
    <p>view: {mode}, {thread.length} steps, heat {heat ? 'on' : 'off'}, blast {impact ? 'on' : 'off'}</p>
  ),
}))
vi.mock('./three/stage', () => ({ createStage: () => ({ setBuilt: () => {}, dispose: () => {} }) }))
let answer: (res: unknown) => void = () => {}  // /ask waits until a test answers
vi.stubGlobal('fetch', vi.fn(async (url: string) => url.endsWith('/ask') ? new Promise((done) => { answer = done }) : ({
  ok: true,
  json: async () => url.endsWith('/repos') ? { id: 'r', url: 'https://github.com/o/r', status: 'ready', error: null }
    : url.endsWith('/health') ? { status: 'ok' }
    : url.endsWith('/hotspots') ? { commits: 30, since: null, until: null, files: { 'pkg/a.py': 4, 'pkg/b.py': 2 } }
    : url.endsWith('/impact') ? { affected: [] }
    : url.endsWith('/nodes/a') ? { id: 'a', kind: 'file', name: 'pkg/a.py', path: 'pkg/a.py' }
    : url.endsWith('/map') ? { files: [{ id: 'a', path: 'pkg/a.py', lines: 1, sections: [] }, { id: 'b', path: 'pkg/b.py', lines: 1, sections: [] }], imports: [{ source_id: 'b', target_id: 'a' }], calls: [] } : {},
})))

it('switches modes with the top-bar tabs, each with its own side panel', async () => {
  render(<App />)
  fireEvent.click(screen.getByText('pallets/itsdangerous'))
  await screen.findByText('view: thread, 0 steps, heat off, blast off')
  const tab = (name: string) => screen.getByRole('button', { name })
  expect(tab('Thread').getAttribute('aria-pressed')).toBe('true')
  expect(screen.getByLabelText('Question')).toBeTruthy()

  fireEvent.click(tab('Hotspots'))
  await screen.findByText('view: hotspots, 0 steps, heat on, blast off')
  expect(screen.getByText('Where work happens')).toBeTruthy()
  expect(screen.getByText('Changed in 4 of the latest 30 commits')).toBeTruthy()  // the busiest files as a way in
  expect(screen.queryByLabelText('Question')).toBeNull()

  fireEvent.click(tab('Blast radius'))
  expect(screen.getByText(/Pick a file or function to see what may break/)).toBeTruthy()
  fireEvent.click(await screen.findByRole('button', { name: /^a\.py\s*Imported by 1 file$/ }))  // the most imported file
  await screen.findByText('view: blast, 0 steps, heat off, blast off')
  expect(screen.queryByRole('group', { name: 'Pixel size' })).toBeNull()
})

it('presents with P: only the view stays, until P or the exit button', async () => {
  localStorage.clear()
  render(<App />)
  fireEvent.keyDown(window, { key: 'p' })  // nothing to present yet
  fireEvent.click(screen.getByText('pallets/itsdangerous'))
  const asking = await screen.findByLabelText('Question')
  await act(async () => {})  // the panel is in the page just before the key listener is
  fireEvent.keyDown(asking, { key: 'p' })  // typing
  expect(screen.queryByRole('button', { name: /Exit presenter mode/ })).toBeNull()
  fireEvent.keyDown(window, { key: 'p' })
  expect(screen.queryByRole('button', { name: 'Fold the side panel' })).toBeNull()
  expect(screen.queryByRole('group', { name: 'Mode' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: /Exit presenter mode/ }))
  expect(screen.getByRole('group', { name: 'Mode' })).toBeTruthy()
  expect(screen.getByRole('button', { name: '3D' }).getAttribute('aria-pressed')).toBe('true')
})

it('folds the side panel to a rail, remembers it, and ] opens it again', async () => {
  localStorage.clear()
  render(<App />)
  fireEvent.click(screen.getByText('pallets/itsdangerous'))
  fireEvent.click(await screen.findByRole('button', { name: 'Fold the side panel' }))
  expect(screen.getByRole('navigation', { name: 'Side panel' })).toBeTruthy()
  expect(localStorage.getItem('ariadne.panel')).toBe('closed')
  fireEvent.keyDown(window, { key: ']' })
  expect(screen.queryByRole('navigation', { name: 'Side panel' })).toBeNull()
  expect(screen.getByLabelText('Question')).toBeTruthy()
})

it('shows the question with a thinking note while it waits for the answer, and asks once', async () => {
  localStorage.clear()
  render(<App />)
  fireEvent.click(screen.getByText('pallets/itsdangerous'))
  fireEvent.change(await screen.findByLabelText('Question'), { target: { value: 'How does signing work?' } })
  fireEvent.click(screen.getByRole('button', { name: 'Ask' }))
  const waiting = screen.getByRole('article', { name: 'Waiting for the answer' })
  expect(waiting.textContent).toContain('How does signing work?')
  expect(await screen.findByText('Thinking about your question…')).toBeTruthy()
  const button = screen.getByRole('button', { name: 'Asking…' }) as HTMLButtonElement
  expect(button.disabled).toBe(true)
  expect(button.getAttribute('aria-busy')).toBe('true')
  act(() => answer({ ok: true, json: async () => ({ answer: 'It signs.', sources: [], node_ids: [] }) }))
  await screen.findByText('It signs.')
  expect(screen.queryByRole('article', { name: 'Waiting for the answer' })).toBeNull()
  await waitFor(() => expect(screen.getByRole('button', { name: 'Ask' }).getAttribute('aria-busy')).toBe('false'))
})

it('shows that the city is opening after an example is picked, and takes no second click', async () => {
  localStorage.clear()
  render(<App />)
  const example = screen.getByText('pallets/itsdangerous') as HTMLButtonElement
  fireEvent.click(example)
  expect(screen.getByText('Opening the city…')).toBeTruthy()
  expect(example.disabled).toBe(true)
  expect(screen.getByRole('button', { name: 'Build the city' }).getAttribute('aria-busy')).toBe('true')
  await screen.findByLabelText('Question')
})
