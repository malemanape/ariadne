import { API } from './api'
import type { Progress } from './Screens'

// Follow a city being built or refreshed over Server-Sent Events, until it ends `ready` or `failed`.
// onLost: the server stayed away for about two minutes. Returns a function that stops following.
export function follow(repoId: string, onProgress: (p: Progress) => void, onLost: () => void) {
  let events: EventSource, timer = 0, tries = 0
  const listen = () => {
    events = new EventSource(`${API}/repos/${repoId}/events`)
    events.onmessage = (e) => {
      tries = 0
      const p: Progress = JSON.parse(e.data)
      if (p.stage === 'ready' || p.stage === 'failed') events.close()  // else the browser reconnects when the server ends the stream
      onProgress(p)
    }
    events.onerror = () => {
      if (events.readyState !== EventSource.CLOSED) return  // the browser reconnects by itself
      // Refused: the server may be restarting, which takes about a minute.
      if (++tries <= 24) timer = window.setTimeout(listen, 5000)
      else onLost()
    }
  }
  listen()
  return () => { clearTimeout(timer); events.close() }
}
