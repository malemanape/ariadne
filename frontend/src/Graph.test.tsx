import { render, screen } from '@testing-library/react'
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
    const badges = () => [...document.querySelectorAll('.react-flow__node span.rounded-full')].map((b) => b.textContent)
    expect(badges()).toEqual(['1'])
    rerender(<Graph {...props} as="3D" />)
    expect(screen.getByText('3D at step 1')).toBeTruthy()
    rerender(<Graph {...props} />)
    await screen.findByText('a.py')
    expect(badges()).toEqual(['1'])
  })
})

describe('Graph 2D cards', () => {
  it('shows file names, keeping the path for the hover card', async () => {
    vi.mocked(fetch).mockResolvedValueOnce({ ok: true, json: async () => ({ nodes: [{ ...NODES[0], path: 'pkg/deep/a.py', name: 'pkg/deep/a.py' }], edges: [] }) } as Response)
    render(<Graph repoId="r" level="file" onLevel={() => {}} selectedId={null} onSelect={() => {}} thread={[]} />)
    expect(await screen.findByText('a.py')).toBeTruthy()
    expect(screen.queryByText('pkg/deep/a.py')).toBeNull()
    expect(screen.getByText('pkg/deep')).toBeTruthy()  // its folder's group
  })
})
