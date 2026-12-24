import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import Graph from './Graph'

// The 3D city needs WebGL; stand in for it and show the step it was given.
vi.mock('./Graph3D', () => ({ default: ({ step }: { step?: number }) => <p>3D at step {step}</p> }))

const NODES = [
  { id: 'a', kind: 'file', name: 'a.py', path: 'a.py', start_line: 1, end_line: 9 },
  { id: 'b', kind: 'file', name: 'b.py', path: 'b.py', start_line: 1, end_line: 9 },
]
const THREAD = [{ node_id: 'a', file_path: 'a.py' }, { node_id: 'b', file_path: 'b.py' }]

vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ nodes: NODES, edges: [{ source_id: 'a', target_id: 'b' }] }) })))
afterEach(() => { vi.clearAllMocks() })

describe('Graph 2D / 3D', () => {
  it('keeps the same thread step when switching to 3D and back', async () => {
    const props = { repoId: 'r', level: 'file' as const, onLevel: () => {}, selectedId: null, onSelect: () => {}, thread: THREAD, step: 1 }
    const { rerender } = render(<Graph {...props} />)
    await screen.findByText('a.py')
    const current = async () => (await screen.findByRole('button', { current: 'step' })).textContent
    expect(await current()).toBe('1')
    rerender(<Graph {...props} as="3D" />)
    expect(await screen.findByText('3D at step 1')).toBeTruthy()  // the 3D view loads on demand
    rerender(<Graph {...props} />)
    await screen.findByText('a.py')
    expect(await current()).toBe('1')
  })

  it('draws a knot per step, walked and not yet walked, and a click on one goes to that step', async () => {
    const onStep = vi.fn()
    render(<Graph repoId="r" level="file" onLevel={() => {}} selectedId={null} onSelect={() => {}} thread={THREAD} step={1} onStep={onStep} />)
    const knots = await screen.findAllByRole('button', { name: /^Step \d/ })
    expect(knots.map((k) => k.getAttribute('aria-label'))).toEqual(['Step 1: a.py (current)', 'Step 2: b.py'])
    knots[1].click()
    expect(onStep).toHaveBeenCalledWith(2)
  })

  it('collapses several steps on one card into one badge beside it, the current step highlighted', async () => {
    const onStep = vi.fn()
    const thread = [THREAD[0], THREAD[1], THREAD[0], THREAD[0], THREAD[0]]
    render(<Graph repoId="r" level="file" onLevel={() => {}} selectedId={null} onSelect={() => {}} thread={thread} step={2} onStep={onStep} />)
    const badge = await screen.findByRole('button', { name: 'Steps 1, 3–5: a.py' })
    expect(badge.textContent).toBe('1·3–5')
    expect(screen.getAllByRole('button', { name: /^Steps? \d/ })).toHaveLength(2)
    fireEvent.click(badge)
    fireEvent.click(screen.getAllByRole('button', { name: /a\.py/ }).at(-1)!)
    expect(onStep).toHaveBeenCalledWith(5)
  })
})

it('shows a pull request with its thread: changed files, how far its blast reaches, and the knots', async () => {
  const files = ['a.py', 'b.py', 'c.py', 'd.py'].map((path) => ({ ...NODES[0], id: path[0], name: path, path }))
  vi.mocked(fetch).mockResolvedValueOnce({ ok: true, json: async () => ({ nodes: files, edges: [{ source_id: 'c', target_id: 'a' }] }) } as Response)
  // f is a function in a.py, so its file lights up; b.py isn't on the thread, but it's changed too.
  const change = { changed: [{ id: 'f', path: 'a.py' }, { id: 'b', path: 'b.py' }], affected: [{ id: 'g', path: 'c.py', hops: 1 }, { id: 'x', path: 'a.py', hops: 1 }] }
  const { container } = render(<Graph repoId="r" level="file" onLevel={() => {}} selectedId={null} onSelect={() => {}} thread={[{ node_id: 'f', file_path: 'a.py' }]} change={change} />)
  expect(await screen.findByRole('button', { name: /^Step 1/ })).toBeTruthy()
  const card = (id: string) => container.querySelector<HTMLElement>(`.react-flow__node[data-id="${id}"]`)!
  expect(['a', 'b', 'c', 'd'].map((id) => card(id).textContent)).toEqual([
    expect.stringContaining('changed'), expect.stringContaining('changed'), expect.stringContaining('+1'), 'd.py',
  ])
  expect(['a', 'b', 'c', 'd'].map((id) => card(id).style.opacity)).toEqual(['', '', '', '0.3'])
})

it('writes added, removed or changed on the cards that differ between two versions, and dims the rest', async () => {
  const reply = (nodes: unknown[]) => vi.mocked(fetch).mockResolvedValueOnce({ ok: true, json: async () => ({ nodes, edges: [] }) } as Response)
  const file = (path: string) => ({ ...NODES[0], id: path[0], name: path, path })
  const card = (box: HTMLElement, id: string) => box.querySelector<HTMLElement>(`.react-flow__node[data-id="${id}"]`)!
  const props = { repoId: 'r', onLevel: () => {}, selectedId: null, onSelect: () => {}, thread: [] }
  const versions = new Map([['a.py', 'added'], ['b.py', 'removed'], ['c.py', 'changed'], ['z.py', 'added']] as const)

  reply(['a.py', 'b.py', 'c.py', 'd.py'].map(file))
  const files = render(<Graph {...props} level="file" versions={versions} />)
  await screen.findByText('d.py')
  expect(['a', 'b', 'c', 'd'].map((id) => card(files.container, id).textContent)).toEqual(['addeda.py', 'removedb.py', 'changedc.py', 'd.py'])
  expect(['a', 'b', 'c', 'd'].map((id) => card(files.container, id).style.opacity)).toEqual(['', '', '', '0.3'])
  files.unmount()

  reply([{ ...file('c.py'), id: 'f', kind: 'function', name: 'sign' }])
  const functions = render(<Graph {...props} level="function" versions={versions} />)
  await screen.findByText('sign')
  expect(card(functions.container, 'f').textContent).toBe('file changedsign')  // which of its functions changed isn't known
  functions.unmount()

  reply([file('d.py')])
  const none = render(<Graph {...props} level="file" versions={versions} />)
  await screen.findByText('d.py')
  expect(card(none.container, 'd').style.opacity).toBe('')  // nothing to point at: nothing dims
})

describe('Graph 2D cards', () => {
  it('shows file names, keeping the path for the hover card', async () => {
    vi.mocked(fetch).mockResolvedValueOnce({ ok: true, json: async () => ({ nodes: [{ ...NODES[0], path: 'pkg/deep/a.py', name: 'pkg/deep/a.py' }], edges: [] }) } as Response)
    render(<Graph repoId="r" level="file" onLevel={() => {}} selectedId={null} onSelect={() => {}} thread={[]} />)
    expect(await screen.findByText('a.py')).toBeTruthy()
    expect(screen.queryByText('pkg/deep/a.py')).toBeNull()
    expect(screen.getByText('pkg/deep')).toBeTruthy()  // its folder's group
  })

  it('names a card in plain words from its summary, with the file name under it', async () => {
    vi.mocked(fetch).mockResolvedValueOnce({ ok: true, json: async () => ({ nodes: [{ ...NODES[0], summary: 'Signs values and checks signatures. Uses HMAC.' }], edges: [] }) } as Response)
    render(<Graph repoId="r" level="file" onLevel={() => {}} selectedId={null} onSelect={() => {}} thread={[]} />)
    expect(await screen.findByText('Signs values and checks signatures')).toBeTruthy()
    expect(screen.getByText('a.py')).toBeTruthy()
  })

  it('keeps the legend folded behind its button', async () => {
    render(<Graph repoId="r" level="file" onLevel={() => {}} selectedId={null} onSelect={() => {}} thread={[]} />)
    const button = await screen.findByRole('button', { name: 'Legend' })
    expect(screen.queryByRole('list', { name: 'Legend' })).toBeNull()
    fireEvent.click(button)
    expect(screen.getByRole('list', { name: 'Legend' }).textContent).toMatch(/a doc/)
  })
})
