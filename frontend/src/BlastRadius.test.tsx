import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import BlastRadius from './BlastRadius'
import { api } from './api'

vi.mock('./api', () => ({ api: vi.fn() }))

const ROOT = { id: 'f', kind: 'file', name: 'pkg/enc.py', path: 'pkg/enc.py' }
const AFFECTED = [
  { id: 'g', kind: 'function', name: 'sign', path: 'pkg/signer.py', hops: 1, via: 'calls', from: 'f' },
  { id: 'h', kind: 'file', name: 'api.py', path: 'pkg/api.py', hops: 2, via: 'imports', from: 'x' },
]
const result = (affected: object[]) => ({ node_id: 'f', max_hops: 3, affected, truncated: false })
const answer = (impact: object, explained?: object) => vi.mocked(api).mockImplementation(async (url: string) =>
  url.endsWith('/impact') ? impact : url.endsWith('explain=true') ? explained : ROOT)

describe('BlastRadius', () => {
  beforeEach(() => { vi.mocked(api).mockReset() })

  it('finds what may be affected by the picked node and shows it in the views', async () => {
    answer(result(AFFECTED))
    const onShow = vi.fn(), onSelect = vi.fn()
    render(<BlastRadius repoId="r" rootId="f" onSelect={onSelect} onShow={onShow} />)
    expect(await screen.findByText('May be affected (2)')).toBeTruthy()
    expect(screen.getByText('enc.py')).toBeTruthy()
    expect(onShow).toHaveBeenLastCalledWith({
      root: { id: 'f', path: 'pkg/enc.py' },
      affected: [{ id: 'g', path: 'pkg/signer.py', hops: 1 }, { id: 'h', path: 'pkg/api.py', hops: 2 }],
    })
    fireEvent.click(screen.getByText('sign'))
    expect(onSelect).toHaveBeenCalledWith('g')
  })

  it('asks for reasons on request and shows them', async () => {
    answer(result(AFFECTED), result([{ ...AFFECTED[0], reason: 'Calls it to sign.' }]))
    render(<BlastRadius repoId="r" rootId="f" onSelect={() => {}} onShow={() => {}} />)
    fireEvent.click(await screen.findByText('Explain why'))
    expect(await screen.findByText('Calls it to sign.')).toBeTruthy()
    expect(api).toHaveBeenLastCalledWith('/repos/r/nodes/f/impact?explain=true')
  })

  it('says when nothing depends on the node', async () => {
    answer(result([]))
    render(<BlastRadius repoId="r" rootId="f" onSelect={() => {}} onShow={() => {}} />)
    expect(await screen.findByText('Nothing depends on this')).toBeTruthy()
  })
})
