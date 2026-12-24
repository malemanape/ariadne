import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import App from './App'
import type { Change, Mode } from './Graph'
import { fakeCanvas } from './test/canvas'

// The views need a canvas or React Flow's measuring; stand in for them and show what they were given.
vi.mock('./Graph', () => ({
  default: ({ mode, thread, past, heat, impact, change, versions, onSelect, onFrame }: { mode: Mode; thread: unknown[]; past?: { node_id: string }[][]; heat: unknown; impact: unknown; change?: Change; versions?: Map<string, string>; onSelect: (id: string) => void; onFrame?: (canvas: HTMLCanvasElement) => void }) => (
    <>
      <p>view: {mode}, {thread.length} steps, heat {heat ? 'on' : 'off'}, blast {impact ? 'on' : 'off'}</p>
      {change && <p>lit: {change.changed.map((c) => c.id).join(' ')}; near: {change.affected.map((a) => a.id).join(' ')}</p>}
      {!!past?.length && <p>faded: {past.map((t) => t.map((s) => s.node_id).join(' ')).join('; ')}</p>}
      {versions && <p>marked: {[...versions].map(([path, what]) => `${path} ${what}`).join(', ')}</p>}
      <button onClick={() => onSelect('signer')}>Signer in the view</button>
      {onFrame && <button onClick={() => onFrame(document.createElement('canvas'))}>Draw a frame</button>}
    </>
  ),
}))
vi.mock('./three/stage', () => ({ createStage: () => ({ setBuilt: () => {}, dispose: () => {} }) }))
let answer: (res: unknown) => void = () => {}  // /ask waits until a test answers
let hotFails = false
let commit: { commit_sha?: string } = {}  // empty: a server whose database can't refresh
let refused = ''  // why /refresh says no
vi.stubGlobal('fetch', vi.fn(async (url: string) => url.endsWith('/ask') || url.endsWith('/pr') || url.includes('/compare?') ? new Promise((done) => { answer = done })
  : hotFails && url.endsWith('/hotspots') ? { ok: false, json: async () => ({ detail: 'GitHub is busy.' }) }
  : refused && url.endsWith('/refresh') ? { ok: false, json: async () => ({ detail: refused }) } : ({
  ok: true,
  json: async () => url.endsWith('/repos') ? { id: 'r', url: 'https://github.com/o/r', status: 'ready', error: null, ...commit }
    : url.endsWith('/health') ? { status: 'ok' }
    : url.endsWith('/hotspots') ? { commits: 30, since: null, until: null, files: { 'pkg/a.py': 4, 'pkg/b.py': 2 } }
    : url.endsWith('/versions') ? { branches: ['main'], commits: [{ sha: 'abcdef1234', title: 'Rotate keys', date: '2026-03-03T00:00:00Z' }] }
    : url.endsWith('/impact') ? { affected: [] }
    : url.endsWith('/nodes/signer') ? { id: 'signer', kind: 'class', name: 'Signer', path: 'src/signer.py', start_line: 1, end_line: 1, code: 'class Signer: ...', out: [], in: [] }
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

it('has Ariadne at the top of the Ask panel, and only there', async () => {
  localStorage.clear()
  render(<App />)
  fireEvent.click(screen.getByText('pallets/itsdangerous'))
  const header = () => screen.queryByRole('heading', { name: 'Ask Ariadne' })
  await screen.findByLabelText('Question')
  expect(header()!.parentElement!.querySelector('svg')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Hotspots' }))
  expect(header()).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Thread' }))
  expect(header()).toBeTruthy()
  fireEvent.click(await screen.findByRole('button', { name: 'Signer in the view' }))  // its code takes the panel
  expect(header()).toBeNull()
  expect(screen.getByRole('button', { name: 'Fold the side panel' })).toBeTruthy()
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

// An event-stream reply whose events the test sends one at a time.
function streamed() {
  let send: (event: string, data: unknown) => void = () => {}, end = () => {}
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      send = (event, data) => c.enqueue(new TextEncoder().encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`))
      end = () => c.close()
    },
  })
  return { res: { ok: true, headers: new Headers({ 'content-type': 'text/event-stream' }), body }, send: (e: string, d: unknown) => send(e, d), end: () => end() }
}
const asks = () => vi.mocked(fetch).mock.calls.filter(([url]) => String(url).endsWith('/ask')).length

it('shows the answer as it is written, then its thread, and says once that it is ready', async () => {
  localStorage.clear()
  render(<App />)
  fireEvent.click(screen.getByText('pallets/itsdangerous'))
  fireEvent.change(await screen.findByLabelText('Question'), { target: { value: 'Where is a.py used?' } })
  const before = asks()
  fireEvent.click(screen.getByRole('button', { name: 'Ask' }))
  await screen.findByText('Thinking about your question…')
  const reply = streamed()
  act(() => answer(reply.res))
  await act(async () => reply.send('delta', { text: 'It is imported in [1]' }))
  expect(await screen.findByText('It is imported in [1]')).toBeTruthy()  // a plain number until the thread is known
  expect(screen.queryByText('Thinking about your question…')).toBeNull()
  expect(screen.getByRole('article', { name: 'The answer so far' }).getAttribute('aria-busy')).toBe('true')
  expect(screen.getByRole('button', { name: 'Asking…' }).getAttribute('aria-busy')).toBe('true')
  expect(screen.queryByText('Answer ready')).toBeNull()  // nothing announced per piece
  const source = { node_id: 'a', kind: 'file', name: 'pkg/a.py', file_path: 'pkg/a.py', start_line: 1, end_line: 1 }
  await act(async () => { reply.send('done', { answer: 'It is imported in [1].', sources: [source], node_ids: ['a'] }); reply.end() })
  expect(await screen.findByRole('button', { name: 'Go to step 1' })).toBeTruthy()
  expect(await screen.findByText('view: thread, 1 steps, heat off, blast off')).toBeTruthy()
  expect(screen.queryByRole('article', { name: 'The answer so far' })).toBeNull()
  expect(screen.getByText('Answer ready').getAttribute('aria-live')).toBe('polite')
  expect(asks()).toBe(before + 1)  // streamed: no second, plain request
})

it('asks again for a plain answer when the stream gives nothing', async () => {
  localStorage.clear()
  render(<App />)
  fireEvent.click(screen.getByText('pallets/itsdangerous'))
  fireEvent.change(await screen.findByLabelText('Question'), { target: { value: 'How?' } })
  const before = asks()
  fireEvent.click(screen.getByRole('button', { name: 'Ask' }))
  await waitFor(() => expect(asks()).toBe(before + 1))
  const reply = streamed()
  act(() => answer(reply.res))
  await act(async () => reply.end())
  await waitFor(() => expect(asks()).toBe(before + 2))
  act(() => answer({ ok: true, json: async () => ({ answer: 'Like this.', sources: [], node_ids: [] }) }))
  expect(await screen.findByText('Like this.')).toBeTruthy()
})

const lastAsked = () => JSON.parse(String((vi.mocked(fetch).mock.calls.findLast(([url]) => String(url).endsWith('/ask'))![1] as RequestInit).body))

it('asks about the open code, named in a chip that can be taken away', async () => {
  localStorage.clear()
  render(<App />)
  fireEvent.click(screen.getByText('pallets/itsdangerous'))
  const look = await screen.findByRole('button', { name: 'Signer in the view' })
  expect(screen.queryByText(/Asking about/)).toBeNull()  // looking at nothing in particular

  fireEvent.click(look)
  expect((await screen.findByText(/Asking about/)).textContent).toBe('Asking about: class Signer · signer.py')
  const box = screen.getByLabelText('Question')
  expect(document.getElementById(box.getAttribute('aria-describedby')!)?.textContent).toContain('class Signer')
  const remove = screen.getByRole('button', { name: "Don't ask about class Signer · signer.py" })
  expect(remove.getAttribute('type')).toBe('button')  // a real button: Tab reaches it, Enter clicks it, and neither sends the question
  remove.focus()
  expect(document.activeElement).toBe(remove)
  fireEvent.click(remove)
  expect(screen.queryByText(/Asking about/)).toBeNull()
  expect(document.activeElement).toBe(box)
  fireEvent.change(box, { target: { value: 'How does it all work?' } })
  fireEvent.click(screen.getByRole('button', { name: 'Ask' }))
  expect(lastAsked()).toEqual({ question: 'How does it all work?' })
  await act(async () => answer({ ok: true, json: async () => ({ answer: 'Like this.', sources: [], node_ids: [] }) }))

  fireEvent.click(look)  // looked at again: "this" is back
  await screen.findByText(/Asking about/)
  fireEvent.change(box, { target: { value: 'What does this do?' } })
  fireEvent.click(screen.getByRole('button', { name: 'Ask' }))
  expect(lastAsked()).toEqual({ question: 'What does this do?', node_id: 'signer' })
  expect(screen.getByRole('article', { name: 'Waiting for the answer' })).toBeTruthy()  // the code made room for it
  await act(async () => answer({ ok: true, json: async () => ({ answer: 'It signs.', sources: [], node_ids: [] }) }))
})

it('shows what an answer took and cost with ?dev=1, and nothing without it', async () => {
  localStorage.clear()
  const stats = { from_cache: false, embedding_ms: 212, search_ms: 90, first_words_ms: 1140, total_ms: 3260, input_tokens: 4812, output_tokens: 312 }
  // The backend's side: stats only for a question that asks for them.
  const reply = () => ({ ok: true, json: async () => ({ answer: 'It signs.', sources: [], node_ids: [], ...(lastAsked().dev && { stats }) }) })
  const ask = async () => {
    const { unmount } = render(<App />)
    fireEvent.click(screen.getByText('pallets/itsdangerous'))
    fireEvent.change(await screen.findByLabelText('Question'), { target: { value: 'How?' } })
    fireEvent.click(screen.getByRole('button', { name: 'Ask' }))
    await act(async () => answer(reply()))
    await screen.findByText('It signs.')
    return unmount
  }
  const unmount = await ask()
  expect(lastAsked()).toEqual({ question: 'How?' })
  expect(screen.queryByRole('region', { name: 'Cost and speed' })).toBeNull()
  unmount()

  history.replaceState(null, '', '/?dev=1')
  try {
    await ask()
    const panel = screen.getByRole('region', { name: 'Cost and speed' })
    const rows = [...panel.querySelectorAll('dl > div')].map((r) => [...r.children].map((c) => c.textContent))
    expect(rows).toEqual([['Answer cache', 'miss'], ['Embedding', '212 ms'], ['Search', '90 ms'], ['Wait for first words', '1.1 s'], ['Total', '3.3 s'],
      ['Tokens in', '4,812'], ['Tokens out', '312']])  // what the provider didn't say is left out
  } finally {
    history.replaceState(null, '', '/')
  }
})

it('asks about the step the thread is at', async () => {
  localStorage.clear()
  render(<App />)
  fireEvent.click(screen.getByText('pallets/itsdangerous'))
  const ask = (q: string) => {
    fireEvent.change(screen.getByLabelText('Question'), { target: { value: q } })
    fireEvent.click(screen.getByRole('button', { name: 'Ask' }))
  }
  await screen.findByLabelText('Question')
  ask('How does signing work?')
  const step = (id: string, name: string) => ({ node_id: id, kind: 'function', name, file_path: 'src/signer.py', start_line: 1, end_line: 2 })
  await act(async () => answer({ ok: true, json: async () => ({ answer: 'By [1] and [2].', sources: [step('s1', 'Signer.sign'), step('s2', 'want_bytes')], node_ids: ['s1', 's2'] }) }))
  expect(screen.queryByText(/Asking about/)).toBeNull()  // the whole thread shows, not one step
  fireEvent.click(screen.getByRole('button', { name: 'Go to step 2' }))
  expect(screen.getByText(/Asking about/).textContent).toBe('Asking about: want_bytes() · signer.py')
  ask('Why?')
  expect(lastAsked()).toEqual({ question: 'Why?', node_id: 's2' })
  await act(async () => answer({ ok: true, json: async () => ({ answer: 'Because.', sources: [], node_ids: [] }) }))
  expect(screen.getByText('Because.')).toBeTruthy()
  expect(screen.getAllByRole('button', { name: 'Copy link' })).toHaveLength(1)  // the first answer's: a link can't say what "this" was
})

// A finished answer with a thread of two steps.
async function answered() {
  localStorage.clear()
  const page = render(<App />)
  fireEvent.click(screen.getByText('pallets/itsdangerous'))
  fireEvent.change(await screen.findByLabelText('Question'), { target: { value: 'How does signing work?' } })
  fireEvent.click(screen.getByRole('button', { name: 'Ask' }))
  const step = (id: string, name: string) => ({ node_id: id, kind: 'function', name, file_path: 'src/signer.py', start_line: 1, end_line: 2 })
  await act(async () => answer({ ok: true, json: async () => ({ answer: 'By [1] and [2].', sources: [step('s1', 'Signer.sign'), step('s2', 'want_bytes')], node_ids: ['s1', 's2'] }) }))
  return page
}

it('saves a finished answer as a picture, and as a clip of the 3D view playing its thread', async () => {
  const fake = fakeCanvas()
  try {
    await answered()
    const asked = vi.mocked(fetch).mock.calls.length
    fireEvent.click(screen.getByRole('button', { name: 'Save as picture' }))
    await screen.findByText('Picture saved')
    expect(fake.saved).toEqual([{ name: 'ariadne-o-r-how-does-signing-work.png', type: 'image/png' }])

    fireEvent.click(screen.getByRole('button', { name: 'Save as clip' }))
    expect(screen.getByRole('button', { name: '3D' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByText('Recording the clip: step 1 of 2. Keep this tab open.')).toBeTruthy()
    expect(screen.queryByRole('group', { name: 'Play the thread' })).toBeNull()  // the clip plays it
    for (let i = 0; i < 40; i++) fireEvent.click(screen.getByRole('button', { name: 'Draw a frame' }))
    expect(screen.getByText(/step 2 of 2/)).toBeTruthy()
    for (let i = 0; i < 40 && screen.queryByText('Draw a frame'); i++) await act(async () => fireEvent.click(screen.getByText('Draw a frame')))
    await screen.findByText('Clip saved')
    expect(fake.saved[1]).toEqual({ name: 'ariadne-o-r-how-does-signing-work.webm', type: 'video/webm' })
    expect(screen.queryByText(/Recording the clip/)).toBeNull()
    expect(screen.getByRole('group', { name: 'Play the thread' })).toBeTruthy()
    expect(vi.mocked(fetch).mock.calls.length).toBe(asked)  // nothing was sent anywhere
  } finally {
    fake.undo()
  }
})

it('stops recording when the view goes elsewhere or on Cancel, and saves nothing', async () => {
  const fake = fakeCanvas()
  try {
    await answered()
    const leave = [() => screen.getAllByRole('button', { name: 'Cancel the clip' })[0], () => screen.getByRole('button', { name: '2D' }),
      () => screen.getByRole('button', { name: 'Go to step 2' }), () => screen.getByRole('button', { name: 'Hotspots' })]
    for (const out of leave) {
      fireEvent.click(screen.getByRole('button', { name: 'Save as clip' }))
      for (let i = 0; i < 5; i++) fireEvent.click(screen.getByRole('button', { name: 'Draw a frame' }))
      await act(async () => fireEvent.click(out()))
      expect(screen.queryByText(/Recording the clip/)).toBeNull()
      expect(screen.queryByText('Draw a frame')).toBeNull()
    }
    expect(fake.recorders).toHaveLength(leave.length)
    expect(fake.release).toHaveBeenCalledTimes(leave.length)
    expect(fake.saved).toEqual([])
    expect(screen.queryByRole('alert')).toBeNull()
  } finally {
    fake.undo()
  }
})

it('offers no clip where a canvas cannot be recorded, and nothing to save for an answer without a thread', async () => {
  const { unmount } = await answered()  // jsdom: no MediaRecorder
  expect(screen.getByRole('button', { name: 'Save as picture' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Save as clip' })).toBeNull()
  unmount()
  const fake = fakeCanvas()
  try {
    render(<App />)
    fireEvent.click(screen.getByText('pallets/itsdangerous'))
    fireEvent.change(await screen.findByLabelText('Question'), { target: { value: 'How?' } })
    fireEvent.click(screen.getByRole('button', { name: 'Ask' }))
    await act(async () => answer({ ok: true, json: async () => ({ answer: 'Like this.', sources: [], node_ids: [] }) }))
    await screen.findByText('Like this.')
    expect(screen.queryByRole('group', { name: 'Save this thread' })).toBeNull()
  } finally {
    fake.undo()
  }
})

it('explains a pull request: its places light up with their blast radius, and a thread runs through them', async () => {
  localStorage.clear()
  render(<App />)
  // Its link opens the city of its repo, with the pull request ready; nothing is asked yet.
  const link = 'https://github.com/o/r/pull/12'
  fireEvent.change(screen.getByRole('textbox'), { target: { value: link } })
  fireEvent.click(screen.getByRole('button', { name: 'Build the city' }))
  const field = await screen.findByLabelText('Pull request link') as HTMLInputElement
  expect(field.value).toBe(link)
  const sent = () => vi.mocked(fetch).mock.calls.filter(([url]) => String(url).endsWith('/r/pr')).map(([, init]) => JSON.parse(String((init as RequestInit).body)))
  expect(sent()).toEqual([])

  const explain = () => fireEvent.click(screen.getByRole('button', { name: 'Explain' }))
  explain()
  expect(await screen.findByText('Reading the pull request…')).toBeTruthy()
  expect((screen.getByRole('button', { name: 'Asking…' }) as HTMLButtonElement).disabled).toBe(true)  // one thing at a time
  await act(async () => answer({ ok: false, json: async () => ({ detail: 'GitHub is busy.' }) }))
  expect(screen.getByRole('alert').textContent).toBe('GitHub is busy.')
  expect(field.value).toBe(link)  // still there, to try again

  explain()
  const place = (id: string, name: string, path: string, kind = 'function') => ({ id, kind, name, path, start_line: 1, end_line: 2 })
  const pull = {
    number: 12, title: 'Keyed digests', total: 3, truncated: false,
    files: [
      { path: 'pkg/a.py', status: 'modified', places: [place('s1', 'Signer.digest', 'pkg/a.py')] },
      { path: 'pkg/keys.py', status: 'added', places: [] },
      { path: 'pkg/old.py', status: 'removed', places: [place('old', 'pkg/old.py', 'pkg/old.py', 'file')] },
    ],
    affected: [{ ...place('s2', 'Signer.sign', 'pkg/a.py'), hops: 1, via: 'calls', from: 's1' }],
  }
  const source = { node_id: 's1', kind: 'function', name: 'Signer.digest', file_path: 'pkg/a.py', start_line: 1, end_line: 2 }
  await act(async () => answer({ ok: true, json: async () => ({ answer: 'It keys the digest [1].', sources: [source], node_ids: ['s1'], pull }) }))
  expect(sent()).toEqual([{ link }, { link }])
  expect(screen.getByRole('heading', { name: 'Pull request #12: Keyed digests' })).toBeTruthy()
  expect(screen.getByText('view: thread, 1 steps, heat off, blast off')).toBeTruthy()
  expect(screen.getByText('lit: s1 old; near: s2')).toBeTruthy()  // also what the thread doesn't cite
  const files = screen.getByRole('region', { name: 'Pull request #12' })
  expect([...files.querySelectorAll('details:first-of-type > ul > li')].map((li) => li.textContent)).toEqual([
    'Changedpkg/a.pySigner.digest()', 'Newpkg/keys.py · not in this city', 'Deletedpkg/old.pyOpen the file',
  ])
  expect(files.textContent).toContain('May be affected (1)')
  expect(screen.queryByRole('button', { name: 'Copy link' })).toBeNull()
  expect(screen.queryByLabelText('Pull request link')).toBeNull()

  fireEvent.click(screen.getByRole('button', { name: 'Hide thread' }))
  expect(screen.queryByText(/^lit:/)).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Show thread' }))
  fireEvent.click(screen.getByRole('button', { name: 'Hotspots' }))
  expect(screen.queryByText(/^lit:/)).toBeNull()  // each mode shows its own thing
})

it('keeps the threads of the other questions faded while one shows, in Thread mode only', async () => {
  localStorage.clear()
  render(<App />)
  fireEvent.click(screen.getByText('pallets/itsdangerous'))
  const askFor = async (question: string, ids: string[]) => {
    fireEvent.change(await screen.findByLabelText('Question'), { target: { value: question } })
    fireEvent.click(screen.getByRole('button', { name: 'Ask' }))
    const sources = ids.map((id) => ({ node_id: id, kind: 'function', name: id, file_path: 'pkg/a.py', start_line: 1, end_line: 2 }))
    await act(async () => answer({ ok: true, json: async () => ({ answer: `About ${ids.join(' and ')}.`, sources, node_ids: ids }) }))
  }
  await askFor('One?', ['s1', 's2'])
  expect(screen.queryByText(/^faded:/)).toBeNull()
  await askFor('Two?', ['s3', 's4'])
  await askFor('Three?', ['s5'])
  expect(screen.getByText('faded: s1 s2; s3 s4')).toBeTruthy()
  fireEvent.click(screen.getAllByRole('button', { name: 'Show thread' })[1])
  expect(screen.getByText('faded: s1 s2')).toBeTruthy()  // not the one that shows, nor one of a single step
  fireEvent.click(screen.getByRole('button', { name: 'Hotspots' }))
  expect(screen.queryByText(/^faded:/)).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Thread' }))
  fireEvent.keyDown(window, { key: 'p' })
  expect(screen.queryByText(/^faded:/)).toBeNull()  // presenting: that thread and nothing else
  fireEvent.keyDown(window, { key: 'p' })
  fireEvent.click(screen.getByRole('button', { name: 'Hide thread' }))
  expect(screen.queryByText(/^faded:/)).toBeNull()
})

it('compares two versions: three lists in the panel, and the same words for the views', async () => {
  localStorage.clear()
  render(<App />)
  fireEvent.click(screen.getByText('pallets/itsdangerous'))
  fireEvent.click(await screen.findByRole('button', { name: 'Compare two versions' }))
  const older = screen.getByLabelText('Older version') as HTMLInputElement
  await waitFor(() => expect([...older.list!.options].map((o) => `${o.value}: ${o.textContent}`)).toEqual(['main: Branch', 'abcdef1: 2026-03-03 · Rotate keys']))
  const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
  type('Older version', ' v1.0 ')
  type('Newer version', 'feat/a&b')
  const compare = () => fireEvent.click(screen.getByRole('button', { name: 'Compare' }))
  const sent = () => vi.mocked(fetch).mock.calls.map(([url]) => String(url)).filter((url) => url.includes('/compare?'))
  compare()
  expect(sent()).toEqual(['/api/repos/r/compare?old=v1.0&new=feat%2Fa%26b'])
  expect(await screen.findByText('Comparing the two versions…')).toBeTruthy()
  await act(async () => answer({ ok: false, json: async () => ({ detail: 'GitHub has no branch, tag or commit called “v1.0” in this repo.' }) }))
  expect(screen.getByRole('alert').textContent).toContain('called “v1.0”')
  expect((screen.getByLabelText('Older version') as HTMLInputElement).value).toBe(' v1.0 ')  // still there, to correct

  compare()
  const version = (ref: string) => ({ ref, sha: `${ref}5678901`, date: '2026-01-02T00:00:00Z' })
  const reply = (lists: object) => act(async () => answer({ ok: true, json: async () => ({ old: version('v1.0'), new: version('main'), added: [], removed: [], changed: [], ...lists }) }))
  await reply({ added: ['pkg/a.py'], removed: ['pkg/old.py'], changed: ['pkg/b.py'] })
  expect(screen.getByText('Comparison ready').getAttribute('aria-live')).toBe('polite')
  const lists = () => [...screen.getAllByRole('region', { name: 'Differences' }).at(-1)!.querySelectorAll('details')].map((d) => [d.querySelector('summary')!.textContent, ...[...d.querySelectorAll('li')].map((li) => li.textContent)])
  expect(lists()).toEqual([['added (1)', 'pkg/a.py'], ['removed (1)', 'pkg/old.py · not in this city'], ['changed (1)', 'pkg/b.py']])
  expect(screen.getByText('marked: pkg/a.py added, pkg/old.py removed, pkg/b.py changed')).toBeTruthy()
  expect(screen.queryByLabelText('Older version')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Copy link' })).toBeNull()

  fireEvent.click(screen.getByRole('button', { name: 'Hide marks' }))
  expect(screen.queryByText(/^marked:/)).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Show marks' }))
  fireEvent.click(screen.getByRole('button', { name: 'Hotspots' }))
  expect(screen.queryByText(/^marked:/)).toBeNull()  // each mode shows its own thing
  fireEvent.click(screen.getByRole('button', { name: 'Thread' }))

  fireEvent.click(screen.getByRole('button', { name: 'Compare two versions' }))
  type('Older version', 'v1.0')
  type('Newer version', 'main')
  compare()
  await reply({})
  expect(screen.getByText('The files Ariadne shows are the same in both.')).toBeTruthy()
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

it('offers questions made from the repo map before the first one, and asks the one picked', async () => {
  localStorage.clear()
  render(<App />)
  fireEvent.click(screen.getByText('pallets/itsdangerous'))
  const chips = await screen.findByRole('list', { name: 'Questions to start with' })
  expect([...chips.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['What does b.py do?', 'Where is a.py used?'])
  expect(screen.getByRole('button', { name: 'Take the tour' })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Where is a.py used?' }))
  expect(screen.getByRole('article', { name: 'Waiting for the answer' }).textContent).toContain('Where is a.py used?')
  expect(screen.queryByRole('list', { name: 'Questions to start with' })).toBeNull()
  act(() => answer({ ok: true, json: async () => ({ answer: 'In b.py.', sources: [], node_ids: [] }) }))
  await screen.findByText('In b.py.')
})

it('keeps How it works, Gemini key and Open another repo in the Menu', async () => {
  localStorage.setItem('ariadne.intro', 'seen')
  render(<App />)
  fireEvent.click(screen.getByRole('button', { name: 'Menu' }))
  expect([...screen.getByRole('menu').children].map((i) => i.textContent)).toEqual(['Gemini key'])  // nothing open yet
  fireEvent.keyDown(screen.getByRole('menuitem', { name: 'Gemini key' }), { key: 'Escape' })
  fireEvent.click(screen.getByText('pallets/itsdangerous'))
  await screen.findByLabelText('Question')
  fireEvent.click(screen.getByRole('button', { name: 'Menu' }))
  expect([...screen.getByRole('menu').children].map((i) => i.textContent)).toEqual(['How it works', 'Gemini key', 'Open another repo'])
  fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'How it works' }))
  expect(screen.getByRole('dialog', { name: /The city/ })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Menu' }))
  fireEvent.click(screen.getByRole('menuitem', { name: 'Open another repo' }))
  expect(screen.getByRole('button', { name: 'Build the city' })).toBeTruthy()
})

it('refreshes a city from the Menu, keeps the old one open meanwhile, and opens the new one when asked', async () => {
  localStorage.setItem('ariadne.intro', 'seen')
  const streams: { url: string; closed: boolean; onmessage?: (e: { data: string }) => void }[] = []
  vi.stubGlobal('EventSource', class {
    static CLOSED = 2
    url: string
    closed = false
    constructor(url: string) {
      this.url = url
      streams.push(this)
    }
    close() { this.closed = true }
  })
  const say = (p: unknown) => act(() => streams.at(-1)!.onmessage!({ data: JSON.stringify(p) }))
  const calls = (end: string) => vi.mocked(fetch).mock.calls.filter(([url]) => String(url).endsWith(end)).length
  const pickRefresh = () => {
    fireEvent.click(screen.getByRole('button', { name: 'Menu' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Refresh from GitHub' }))
  }
  commit = { commit_sha: 'c1' }
  try {
    render(<App />)
    fireEvent.click(screen.getByText('pallets/itsdangerous'))
    await screen.findByRole('list', { name: 'Questions to start with' })  // made from the map, so that has been read
    const maps = calls('/map'), opens = calls('/repos')

    refused = 'Refreshing a city needs your own free Gemini key, like building one.'
    pickRefresh()
    expect((await screen.findByRole('alert')).textContent).toContain("the city you see hasn't changed. Refreshing a city needs")
    expect(screen.getByRole('button', { name: 'Add your Gemini key' })).toBeTruthy()
    expect(streams).toHaveLength(0)

    refused = ''
    pickRefresh()
    await waitFor(() => expect(streams).toHaveLength(1))
    expect(streams[0].url).toBe('/api/repos/r/events')
    say({ stage: 'embedding', done: 0, total: 3, files: 10 })
    const note = screen.getByRole('region', { name: 'Refresh' })
    expect(note.textContent).toContain('0 of 3 changed pieces indexed')
    expect(screen.getByLabelText('Question')).toBeTruthy()  // the old city is still open
    fireEvent.click(screen.getByRole('button', { name: 'Menu' }))
    expect(screen.queryByRole('menuitem', { name: 'Refresh from GitHub' })).toBeNull()  // one at a time
    fireEvent.click(screen.getByRole('button', { name: 'Menu' }))  // closed again

    say({ stage: 'ready' })  // no `changed`: the server restarted halfway
    expect(screen.getByRole('alert').textContent).toContain('Refresh again')
    expect(streams[0].closed).toBe(true)

    pickRefresh()
    await waitFor(() => expect(streams).toHaveLength(2))
    say({ stage: 'ready', changed: 0 })
    expect(note.textContent).toContain('up to date with GitHub')
    expect(screen.queryByRole('button', { name: 'Open the new city' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('region', { name: 'Refresh' })).toBeNull()

    pickRefresh()
    await waitFor(() => expect(streams).toHaveLength(3))
    say({ stage: 'ready', changed: 1 })
    expect(screen.getByRole('region', { name: 'Refresh' }).textContent).toContain('1 file changed on GitHub')
    expect([calls('/repos'), calls('/map')]).toEqual([opens, maps])  // nothing reloads until you say so
    fireEvent.click(screen.getByRole('button', { name: 'Open the new city' }))
    await screen.findByLabelText('Question')
    await waitFor(() => expect([calls('/repos'), calls('/map')]).toEqual([opens + 1, maps + 1]))
    expect(screen.queryByRole('region', { name: 'Refresh' })).toBeNull()

    pickRefresh()
    await waitFor(() => expect(streams).toHaveLength(4))
    fireEvent.click(screen.getByRole('button', { name: 'Menu' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Open another repo' }))
    expect(streams[3].closed).toBe(true)  // left the city: no longer followed
  } finally {
    commit = {}
    refused = ''
  }
})

it('tries the hotspots again after an error, or goes to Blast radius instead', async () => {
  localStorage.clear()
  hotFails = true
  render(<App />)
  fireEvent.click(screen.getByText('pallets/itsdangerous'))
  fireEvent.click(await screen.findByRole('button', { name: 'Hotspots' }))
  expect((await screen.findByRole('alert')).textContent).toContain('GitHub is busy.')
  fireEvent.click(screen.getByRole('button', { name: 'Open Blast radius instead' }))
  expect(screen.getByRole('button', { name: 'Blast radius' }).getAttribute('aria-pressed')).toBe('true')
  fireEvent.click(screen.getByRole('button', { name: 'Hotspots' }))
  hotFails = false
  fireEvent.click(await screen.findByRole('button', { name: 'Try again' }))
  expect(await screen.findByText('Where work happens')).toBeTruthy()
})

it('drops an answer still on its way when you open another repo, and stops asking for it', async () => {
  localStorage.setItem('ariadne.intro', 'seen')
  render(<App />)
  fireEvent.click(screen.getByText('pallets/itsdangerous'))
  fireEvent.change(await screen.findByLabelText('Question'), { target: { value: 'How does signing work?' } })
  fireEvent.click(screen.getByRole('button', { name: 'Ask' }))
  const late = answer
  const signal = (vi.mocked(fetch).mock.calls.findLast(([url]) => String(url).endsWith('/ask'))![1] as RequestInit).signal!
  fireEvent.click(screen.getByRole('button', { name: 'Menu' }))
  fireEvent.click(screen.getByRole('menuitem', { name: 'Open another repo' }))
  expect(signal.aborted).toBe(true)
  fireEvent.click(screen.getByText('pallets/markupsafe'))
  await screen.findByLabelText('Question')
  await act(async () => late({ ok: true, json: async () => ({ answer: 'It signs.', sources: [], node_ids: [] }) }))
  expect(screen.queryByText('It signs.')).toBeNull()
  expect(screen.queryByText('How does signing work?')).toBeNull()
  expect(screen.getByRole('button', { name: 'Ask' }).getAttribute('aria-busy')).toBe('false')
})
