import { afterEach, expect, it, vi } from 'vitest'
import { askStream } from './api'

// A response whose body arrives in these chunks, as a server-sent event stream.
function sse(...chunks: string[]) {
  const bytes = new TextEncoder()
  return {
    ok: true,
    headers: new Headers({ 'content-type': 'text/event-stream; charset=utf-8' }),
    body: new ReadableStream<Uint8Array>({
      start(c) { chunks.forEach((s) => c.enqueue(bytes.encode(s))); c.close() },
    }),
  }
}
const json = (data: unknown, ok = true) => ({ ok, headers: new Headers({ 'content-type': 'application/json' }), body: {}, json: async () => data })
const DONE = { answer: 'Starts in [1].', sources: [], node_ids: ['n2'] }

function serve(...responses: unknown[]) {
  const fetch = vi.fn()
  responses.forEach((r) => fetch.mockImplementationOnce(async () => { if (r instanceof Error) throw r; return r }))
  vi.stubGlobal('fetch', fetch)
  return fetch
}
afterEach(() => { vi.unstubAllGlobals(); localStorage.clear() })

it('reads deltas as they come, even split across reads, and returns done', async () => {
  localStorage.setItem('ariadne.geminiKey', 'AIza-key')
  const fetch = serve(sse('event: delta\ndata: {"text": "Starts "}\n\nevent: del', 'ta\r\ndata: {"text": "in [2]."}\r\n\r\n',
    `event: done\ndata: ${JSON.stringify(DONE)}\n\n`))
  const pieces: string[] = []
  expect(await askStream('/repos/r/ask', { question: 'q' }, { onDelta: (t) => pieces.push(t) })).toEqual(DONE)
  expect(pieces).toEqual(['Starts ', 'in [2].'])
  const [, init] = fetch.mock.calls[0]
  expect(init.method).toBe('POST')
  expect(init.headers).toMatchObject({ Accept: 'text/event-stream', 'X-Gemini-Key': 'AIza-key' })
})

it('says the server\'s words when the answer breaks off', async () => {
  serve(sse('event: delta\ndata: {"text": "Half"}\n\nevent: error\ndata: {"detail": "The AI is busy right now."}\n\n'))
  await expect(askStream('/x', {}, { onDelta: () => {} })).rejects.toThrow('The AI is busy right now.')
})

it('reads a plain JSON reply as api() does: an older backend, or a refusal before the answer began', async () => {
  serve(json(DONE))
  expect(await askStream('/x', {}, { onDelta: () => {} })).toEqual(DONE)
  const fetch = serve(json({ detail: 'Add your own free Gemini key.' }, false))
  await expect(askStream('/x', {}, { onDelta: () => {} })).rejects.toThrow('Gemini key')
  expect(fetch).toHaveBeenCalledTimes(1)  // a refusal isn't asked again
})

it('falls back to plain JSON when the stream fails before any text', async () => {
  const fetch = serve(new TypeError('Failed to fetch'), json(DONE))
  expect(await askStream('/x', { question: 'q' }, { onDelta: () => {} })).toEqual(DONE)
  expect(fetch.mock.calls[1][1].headers.Accept).toBeUndefined()
  serve(sse(''), json(DONE))  // ended with nothing, as a broken proxy might
  expect(await askStream('/x', {}, { onDelta: () => {} })).toEqual(DONE)
})

it('does not ask twice once text has been shown', async () => {
  const fetch = serve(sse('event: delta\ndata: {"text": "Half"}\n\n'), json(DONE))
  await expect(askStream('/x', {}, { onDelta: () => {} })).rejects.toThrow('cut off')
  expect(fetch).toHaveBeenCalledTimes(1)
})

it('lets go of the stream once done arrives, without waiting for the server to close it', async () => {
  const cancel = vi.fn()
  const body = new ReadableStream<Uint8Array>({
    start(c) { c.enqueue(new TextEncoder().encode(`event: done\ndata: ${JSON.stringify(DONE)}\n\n`)) },  // never closed
    cancel,
  })
  serve({ ok: true, headers: new Headers({ 'content-type': 'text/event-stream' }), body })
  expect(await askStream('/x', {}, { onDelta: () => {} })).toEqual(DONE)
  expect(cancel).toHaveBeenCalled()
})
