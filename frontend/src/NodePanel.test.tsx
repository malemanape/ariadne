import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import HoverCard from './HoverCard'
import NodePanel from './NodePanel'

const FILE = {
  id: 'f', kind: 'file', name: 'signer.py', path: 'signer.py', start_line: 1, end_line: 5,
  code: 'import hmac\n\ndef sign(v):\n    return v\n', out: [], in: [],
}

function mockApi(node: object) {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => ({
    ok: true, json: async () => (url.endsWith('/summary') ? { summary: 'Signs values.' } : node),
  })))
}
afterEach(() => { vi.unstubAllGlobals() })

const lit = () => [...document.querySelectorAll('[data-cited]')].map((el) => el.textContent)

describe('NodePanel (code panel)', () => {
  it('highlights the lines a thread step cites inside the file, and goes back', async () => {
    mockApi(FILE)
    const onClose = vi.fn(), onPlay = vi.fn()
    const thread = [
      { node_id: 'f', file_path: 'signer.py', start_line: 1 },  // the whole file: lights nothing
      { node_id: 'fn', file_path: 'signer.py', start_line: 3, end_line: 4 },
    ]
    render(<NodePanel repoId="r" repoUrl="https://github.com/o/r" nodeId="f" onSelect={() => {}} onClose={onClose}
      onImpact={() => {}} thread={thread} onPlay={onPlay} />)
    await screen.findByText('Signs values.')
    expect(lit()).toEqual(['3def sign(v):', '4    return v'])
    fireEvent.click(screen.getByText('Play the thread'))
    fireEvent.click(screen.getByText('Back'))
    expect(onPlay).toHaveBeenCalled()
    expect(onClose).toHaveBeenCalled()
  })

  it('lights all of a cited function, and offers no Play without a thread', async () => {
    mockApi({ ...FILE, id: 'fn', kind: 'function', name: 'sign', start_line: 3, end_line: 4, code: 'def sign(v):\n    return v' })
    render(<NodePanel repoId="r" repoUrl="u" nodeId="fn" onSelect={() => {}} onClose={() => {}} onImpact={() => {}}
      thread={[{ node_id: 'fn', file_path: 'signer.py', start_line: 3, end_line: 4 }]} />)
    await screen.findByText('Signs values.')
    expect(lit()).toHaveLength(2)
    expect(screen.queryByText('Play the thread')).toBeNull()
  })
})

describe('NodePanel while loading', () => {
  it('says it is reading the code until the node arrives, then summarizing until the summary does', async () => {
    let code: (res: unknown) => void = () => {}, summary = code
    vi.stubGlobal('fetch', vi.fn((url: string) => new Promise((done) => { if (url.endsWith('/summary')) summary = done; else code = done })))
    render(<NodePanel repoId="r" repoUrl="u" nodeId="f" title="signer.py" onSelect={() => {}} onClose={() => {}} onImpact={() => {}} />)
    expect(await screen.findByText('Reading the code…')).toBeTruthy()
    expect(screen.getByRole('heading').textContent).toBe('signer.py')  // the name it already knows, never a dash
    await act(async () => code({ ok: true, json: async () => FILE }))
    expect(screen.queryByText('Reading the code…')).toBeNull()
    expect(await screen.findByText('Summarizing…')).toBeTruthy()
    await act(async () => summary({ ok: true, json: async () => ({ summary: 'Signs values.' }) }))
    expect(screen.getByText('Signs values.')).toBeTruthy()
    expect(screen.queryByRole('status')).toBeNull()
  })
})

describe('HoverCard', () => {
  it('shows the cached summary or says there is none, and opens the code', () => {
    const onOpen = vi.fn()
    render(<HoverCard name="sign" lines={1} onOpen={onOpen} />)
    expect(screen.getByText('No summary yet. Open the code to make one.')).toBeTruthy()
    expect(screen.getByText('1 line')).toBeTruthy()
    fireEvent.click(screen.getByText('Open code'))
    expect(onOpen).toHaveBeenCalled()
  })
})
