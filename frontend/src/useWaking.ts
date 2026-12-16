import { useEffect, useState } from 'react'
import { API } from './api'

const QUICK_MS = 3000  // an awake server answers well within this
const KNOCK_MS = 3000  // pause between tries
const LATE_MS = 150_000  // waking takes about a minute; after this, say it's taking longer

// The free server sleeps when nobody visits. Knocks on /health until it answers: 'up' (or not known to be down yet),
// 'waking', then 'late'.
export function useWaking(): 'up' | 'waking' | 'late' {
  const [state, setState] = useState<'up' | 'waking' | 'late'>('up')
  useEffect(() => {
    let gone = false, again = 0
    const wake = () => setState((s) => (s === 'up' ? 'waking' : s))
    const slow = window.setTimeout(wake, QUICK_MS)
    const late = window.setTimeout(() => setState('late'), LATE_MS)
    const knock = async () => {
      const up = await fetch(`${API}/health`, { signal: AbortSignal.timeout(30_000) })
        .then(async (r) => r.ok && (await r.json()).status === 'ok')  // the host's own "starting" page isn't ours
        .catch(() => false)
      if (gone) return
      if (!up) {
        wake()
        again = window.setTimeout(knock, KNOCK_MS)
        return
      }
      clearTimeout(slow)
      clearTimeout(late)
      setState('up')
    }
    knock()
    return () => { gone = true; clearTimeout(slow); clearTimeout(late); clearTimeout(again) }
  }, [])
  return state
}
