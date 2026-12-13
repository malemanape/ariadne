import { fileName } from './steps'

export type TourStop = { node_id: string; file_path: string; start_line: number; blurb: string | null }

const BTN = 'btn'

// One stop at a time; the graph shows the stops so far as a thread, so the tour reads like an answer.
export default function Tour({ stops, step, onStep, onEnd, onSelect }: {
  stops: TourStop[]; step: number; onStep: (step: number) => void; onEnd: () => void; onSelect: (id: string) => void
}) {
  const stop = stops[step - 1]
  return (
    <section aria-label="Guided tour" className="space-y-2 text-sm">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-medium">
          Tour <span aria-live="polite" className="font-normal text-light">· stop {step} of {stops.length}</span>
        </h2>
        <button className={BTN} onClick={onEnd}>End tour</button>
      </div>
      <button className="link font-mono text-sm" onClick={() => onSelect(stop.node_id)}>
        <span className="mr-1 rounded-full bg-thread px-1.5 text-sm font-semibold text-bg no-underline">{step}</span>
        {fileName(stop.file_path)}
      </button>
      <p className={stop.blurb ? 'text-ink' : 'text-light'}>{stop.blurb ?? 'No description for this stop.'}</p>
      <div className="flex gap-1">
        <button className={BTN} onClick={() => onStep(step - 1)} disabled={step <= 1}>‹ Back</button>
        <button className={BTN} onClick={() => onStep(step + 1)} disabled={step >= stops.length}>Next ›</button>
      </div>
    </section>
  )
}
