import { savedKey } from './key'

// The backend: VITE_API_URL in production (set at build time); in dev, /api goes through the Vite proxy.
export const API = (import.meta.env.VITE_API_URL || '/api').replace(/\/+$/, '')

const UNREACHABLE = "Can't reach the server right now. Check your connection and try again in a minute."
const SERVER_TROUBLE = 'Something went wrong on the server. Try again in a minute.'

const headers = (key: string, extra: Record<string, string> = {}) =>
  ({ 'Content-Type': 'application/json', ...(key && { 'X-Gemini-Key': key }), ...extra })

export async function api<T>(path: string, body?: unknown, key = savedKey()): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: headers(key),
    body: body === undefined ? undefined : JSON.stringify(body),
  }).catch(() => { throw new Error(UNREACHABLE) })
  return readJson<T>(res)
}

async function readJson<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => null)
  const detail = data?.detail
  if (!res.ok) throw new Error(typeof detail === 'string' ? detail : SERVER_TROUBLE)
  return data as T
}

type Event = { event: string; data: { text?: string; detail?: string } }

// POST `body` to `path` and read the reply as server-sent events: each `delta` goes to onDelta as it arrives, and the
// `done` event's data is returned. A plain JSON reply (an older backend, or a refusal before the answer began) is read
// as api() reads it. If the stream breaks before any text arrived, it asks again for plain JSON, so an answer still comes.
export async function askStream<T>(path: string, body: unknown, { onDelta, signal }: { onDelta: (text: string) => void; signal?: AbortSignal },
  key = savedKey()): Promise<T> {
  const init = { method: 'POST', headers: headers(key, { Accept: 'text/event-stream' }), body: JSON.stringify(body), signal }
  let res: Response
  try {
    res = await fetch(`${API}${path}`, init)
  } catch (e) {
    if (signal?.aborted) throw e
    return api<T>(path, body, key)
  }
  if (!res.body || !res.headers.get('content-type')?.includes('text/event-stream')) return readJson<T>(res)
  let heard = false, said = ''
  try {
    for await (const { event, data } of events(res.body)) {
      if (event === 'done') return data as T
      if (event === 'error') said = data.detail || SERVER_TROUBLE
      else if (event === 'delta' && data.text) {
        heard = true
        onDelta(data.text)
      }
    }
  } catch (e) {  // the connection dropped, or a proxy mangled the stream
    if (signal?.aborted) throw e
  }
  if (said) throw new Error(said)
  if (heard) throw new Error('The answer was cut off. Try again in a minute.')
  return api<T>(path, body, key)
}

async function* events(body: ReadableStream<Uint8Array>): AsyncGenerator<Event> {
  const reader = body.getReader(), decoder = new TextDecoder()
  let buffer = ''
  try {
    for (;;) {
      const { value, done } = await reader.read()
      buffer = (buffer + decoder.decode(value, { stream: !done })).replace(/\r\n?/g, '\n')
      let end
      while ((end = buffer.indexOf('\n\n')) >= 0) {
        const event = parse(buffer.slice(0, end))
        buffer = buffer.slice(end + 2)
        if (event) yield event
      }
      if (done) return
    }
  } finally {  // read up to `done` (or failed): let go of the connection instead of leaving it open until the server ends it
    reader.cancel().catch(() => {})
  }
}

function parse(block: string): Event | null {
  let event = 'message'
  const data: string[] = []
  for (const line of block.split('\n')) {
    if (line.startsWith('event:')) event = line.slice(6).trim()
    else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''))
  }
  return data.length ? { event, data: JSON.parse(data.join('\n')) } : null
}

// A repo too big for one city is built a folder at a time, as "<repo>/tree/HEAD/<path>".
export const PART = '/tree/HEAD/'
export const repoOf = (url: string) => url.split(PART)[0]
export const repoName = (url: string) => url.replace('https://github.com/', '').replace(PART, ' › ')
