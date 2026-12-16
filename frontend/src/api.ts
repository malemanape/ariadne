// The backend: VITE_API_URL in production (set at build time); in dev, /api goes through the Vite proxy.
export const API = (import.meta.env.VITE_API_URL || '/api').replace(/\/+$/, '')

export async function api<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const data = await res.json().catch(() => null)
  const detail = data?.detail
  if (!res.ok) throw new Error(typeof detail === 'string' ? detail : detail ? JSON.stringify(detail) : `${res.status} ${res.statusText}`)
  return data as T
}

// A repo too big for one city is built a folder at a time, as "<repo>/tree/HEAD/<path>".
export const PART = '/tree/HEAD/'
export const repoOf = (url: string) => url.split(PART)[0]
export const repoName = (url: string) => url.replace('https://github.com/', '').replace(PART, ' › ')
