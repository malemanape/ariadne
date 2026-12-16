import { act, fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { Indexing, PickPart, Problem, Start } from './Screens'

describe('Start', () => {
  it('builds from the typed link or straight from an example', () => {
    const onBuild = vi.fn()
    render(<Start url="https://github.com/o/r" onUrl={() => {}} onBuild={onBuild} />)
    fireEvent.click(screen.getByText('Build the city'))
    fireEvent.click(screen.getByText('pallets/itsdangerous'))
    expect(onBuild.mock.calls).toEqual([['https://github.com/o/r'], ['https://github.com/pallets/itsdangerous']])
  })

  it('says the server is waking up when it is slow, keeps trying, and opens by itself', async () => {
    vi.useFakeTimers()
    const answers = [
      () => new Promise(() => {}),  // asleep: no answer yet
      async () => ({ ok: true, json: async () => ({ status: 'ok' }) }),
    ]
    const fetched = vi.fn((_url: string, { signal }: { signal: AbortSignal }) => Promise.race([
      answers[Math.min(fetched.mock.calls.length, answers.length) - 1](),
      new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('timeout')))),
    ]))
    const timedOut = new AbortController()
    vi.spyOn(AbortSignal, 'timeout').mockReturnValue(timedOut.signal)
    vi.stubGlobal('fetch', fetched)
    try {
      render(<Start url="" onUrl={() => {}} onBuild={() => {}} />)
      expect(screen.queryByRole('list', { name: 'Waking the server' })).toBeNull()
      await act(() => vi.advanceTimersByTimeAsync(3000))
      expect(screen.getByText('Waking up the server, about a minute')).toBeTruthy()
      expect(screen.getByText('pallets/itsdangerous').closest('button')!.disabled).toBe(true)
      timedOut.abort()
      await act(() => vi.advanceTimersByTimeAsync(3000))
      expect(fetched).toHaveBeenCalledTimes(2)
      expect(screen.queryByText('Waking up the server, about a minute')).toBeNull()
      expect(screen.getByText('pallets/itsdangerous').closest('button')!.disabled).toBe(false)
    } finally {
      vi.useRealTimers()
      vi.restoreAllMocks()
      vi.unstubAllGlobals()
    }
  })
})

describe('Indexing', () => {
  it('marks steps done, now and waiting in plain words with real counts, and shows a tip', () => {
    render(<Indexing repo="https://github.com/o/r" progress={{ stage: 'embedding', done: 20, total: 80, files: 12 }} />)
    const steps = screen.getAllByRole('listitem').map((li) => li.textContent)
    expect(steps).toEqual([
      'Done: Fetch12 files from GitHub', 'Done: Parse12 files parsed', 'Now: Embed20 of 80 pieces indexed',
      'Waiting: LinkImports, calls and inheritance', 'Waiting: ReadyYour city opens here',
    ])
    expect(screen.getByText(/Taller keeps are bigger files/)).toBeTruthy()
  })
})

describe('PickPart', () => {
  it('offers the folders of a huge repo, and builds the one you pick, even inside a folder', () => {
    const onPick = vi.fn()
    render(<PickPart url="https://github.com/o/r/tree/HEAD/src" error="Too big for one city: 40,000 files." parts={[{ path: 'src/app', files: 31000 }, { path: 'src/lib', files: 9000 }]} onPick={onPick} onRetry={() => {}} />)
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['src/app/31,000 files', 'src/lib/9,000 files'])
    fireEvent.click(screen.getByText('src/app/'))
    expect(onPick).toHaveBeenCalledWith('https://github.com/o/r/tree/HEAD/src/app')
  })
})

describe('Problem', () => {
  it('says why in one sentence and offers a way forward', () => {
    const onRetry = vi.fn(), onExample = vi.fn()
    render(<Problem error="Not found on GitHub (missing or private): x" onAgain={() => {}} onRetry={onRetry} onExample={onExample} />)
    expect(screen.getByRole('alert').textContent).toMatch(/couldn't find that repo/)
    fireEvent.click(screen.getByText('Try another link'))
    fireEvent.click(screen.getByText('Open an example'))
    expect(onRetry).toHaveBeenCalled()
    expect(onExample).toHaveBeenCalledWith('https://github.com/pallets/itsdangerous')
  })

  it('names a repo with nothing readable', () => {
    render(<Problem error="No readable text files found in this repo" onAgain={() => {}} onRetry={() => {}} onExample={() => {}} />)
    expect(screen.getByRole('alert').textContent).toMatch(/no code or text files/)
  })

  it('falls back to a general sentence for an unknown error', () => {
    render(<Problem error="boom" onAgain={() => {}} onRetry={() => {}} onExample={() => {}} />)
    expect(screen.getByRole('alert').textContent).toBe("Ariadne couldn't build this city.")
    expect(screen.queryByText('Try again')).toBeNull()
  })

  it('offers to try again when a restart, not the repo, was the problem', () => {
    const onAgain = vi.fn()
    const error = 'The server restarted while this city was waiting or being built. Try again: it starts from the beginning.'
    render(<Problem error={error} onAgain={onAgain} onRetry={() => {}} onExample={() => {}} />)
    expect(screen.getByRole('alert').textContent).toBe(error)
    fireEvent.click(screen.getByText('Try again'))
    expect(onAgain).toHaveBeenCalled()
  })
})
