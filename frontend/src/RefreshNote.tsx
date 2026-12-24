import Busy from './Busy'
import ErrorNote from './ErrorNote'
import type { Progress } from './Screens'

const WORKING: Record<string, string> = {
  pending: 'Refresh: waiting for its turn…',
  fetching: 'Refresh: checking GitHub for changes…',
  parsing: 'Refresh: reading the files…',
  embedding: 'Refresh: indexing what changed…',
  linking: 'Refresh: connecting imports and calls…',
}

// A strip under the top bar while a city is refreshed. You keep the old city until you open the new one, so your
// answers don't vanish while you read them.
export default function RefreshNote({ progress: p, onOpen, onClose }: { progress: Progress; onOpen: () => void; onClose: () => void }) {
  const over = p.stage === 'ready' || p.stage === 'failed'
  const cutOff = p.stage === 'ready' && p.changed === undefined
  const problem = cutOff ? 'The server restarted before it was done. Refresh again.'
    : /missing or private/.test(p.error ?? '') ? "This repo isn't on GitHub any more, or it's private now." : p.error
  const files = p.changed === 1 ? '1 file' : `${p.changed} files`
  const result = !over || p.changed === undefined ? ''
    : p.changed ? `${files} changed on GitHub. The new city is ready; opening it clears your answers here.` : 'This city is up to date with GitHub.'
  return (
    <section aria-label="Refresh" className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b-2 border-slate bg-navy px-4 py-2">
      {!over && <Busy delay={0} label={p.stage === 'embedding' && p.total ? `Refresh: ${p.done ?? 0} of ${p.total} changed pieces indexed…` : WORKING[p.stage] ?? 'Refreshing…'} />}
      {(p.stage === 'failed' || cutOff) && <ErrorNote text={`The refresh didn't work; the city you see hasn't changed. ${problem}`} />}
      <p role="status" className="text-sm">{result}</p>{/* there from the start, so screen readers hear it fill */}
      {over && !!p.changed && <button className="btn-primary min-h-11" onClick={onOpen}>Open the new city</button>}
      {over && <button className="btn min-h-11 sm:ml-auto" onClick={onClose}>Close</button>}
    </section>
  )
}
