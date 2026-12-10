import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import BlastRadius from './BlastRadius'
import { api } from './api'

vi.mock('./api', () => ({ api: vi.fn() }))

const AFFECTED = [
  { id: 'g', kind: 'function', name: 'sign', path: 'pkg/signer.py', hops: 1, via: 'calls', from: 'f' },
  { id: 'h', kind: 'file', name: 'api.py', path: 'pkg/api.py', hops: 2, via: 'imports', from: 'x' },
]

describe('BlastRadius', () => {
  beforeEach(() => vi.mocked(api).mockReset())

  it('loads what may be affected, shows it on the graph, and hides it', async () => {
    vi.mocked(api).mockResolvedValue({ node_id: 'f', max_hops: 3, affected: AFFECTED, truncated: false })
    const onShow = vi.fn()
    render(<BlastRadius repoId="r" root={{ id: 'f', path: 'pkg/enc.py' }} onSelect={() => {}} onShow={onShow} />)
    fireEvent.click(screen.getByText('Show what may be affected'))
    expect(await screen.findByText('May be affected (2)')).toBeTruthy()
    expect(api).toHaveBeenCalledWith('/repos/r/nodes/f/impact')
    expect(onShow).toHaveBeenLastCalledWith({
      root: { id: 'f', path: 'pkg/enc.py' },
      affected: [{ id: 'g', path: 'pkg/signer.py', hops: 1 }, { id: 'h', path: 'pkg/api.py', hops: 2 }],
    })
    fireEvent.click(screen.getByText('Hide'))
    expect(onShow).toHaveBeenLastCalledWith(null)
  })

  it('asks for reasons on request and shows them', async () => {
    vi.mocked(api)
      .mockResolvedValueOnce({ node_id: 'f', max_hops: 3, affected: AFFECTED, truncated: false })
      .mockResolvedValueOnce({ node_id: 'f', max_hops: 3, affected: [{ ...AFFECTED[0], reason: 'Calls it to sign.' }], truncated: false })
    render(<BlastRadius repoId="r" root={{ id: 'f', path: 'pkg/enc.py' }} onSelect={() => {}} onShow={() => {}} />)
    fireEvent.click(screen.getByText('Show what may be affected'))
    fireEvent.click(await screen.findByText('Explain why'))
    expect(await screen.findByText('Calls it to sign.')).toBeTruthy()
    expect(api).toHaveBeenLastCalledWith('/repos/r/nodes/f/impact?explain=true')
  })

  it('says when nothing depends on the node', async () => {
    vi.mocked(api).mockResolvedValue({ node_id: 'f', max_hops: 3, affected: [], truncated: false })
    render(<BlastRadius repoId="r" root={{ id: 'f', path: 'x.py' }} onSelect={() => {}} onShow={() => {}} />)
    fireEvent.click(screen.getByText('Show what may be affected'))
    expect(await screen.findByText('Nothing depends on this')).toBeTruthy()
  })
})
