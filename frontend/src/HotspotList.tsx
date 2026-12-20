import Busy from './Busy'
import ErrorNote from './ErrorNote'
import type { Hotspots } from './Graph'

// Commits per file among the latest ones, busiest first, as bars.
const TOP = 30

export default function HotspotList({ heat, error, onOpen, onRetry, onBlast }: {
  heat: Hotspots | null; error: string; onOpen: (path: string) => void
  onRetry: () => void; onBlast: () => void  // ways forward when the commit history can't be read
}) {
  if (error && !heat) return (
    <div className="space-y-3">
      <ErrorNote text={error} />
      <div className="flex flex-wrap gap-2">
        <button className="btn-primary min-h-11" onClick={onRetry}>Try again</button>
        <button className="btn min-h-11" onClick={onBlast}>Open Blast radius instead</button>
      </div>
    </div>
  )
  if (!heat) return <Busy label="Reading commit history…" />
  const files = Object.entries(heat.files).sort(([a, x], [b, y]) => y - x || a.localeCompare(b))
  const most = files[0]?.[1] ?? 1
  return (
    <section aria-label="Commits per file" className="space-y-3 text-sm">
      <h2 className="text-lg">Where work happens</h2>
      {error && <ErrorNote text={error} />}
      <p className="text-soft">
        Files changed in the latest {heat.commits} commits{heat.since && `, ${heat.since.slice(0, 10)} to ${heat.until?.slice(0, 10)}`}.
        {files.length > TOP && ` The ${TOP} busiest of ${files.length}.`}
      </p>
      <ol className="space-y-2">
        {files.slice(0, TOP).map(([path, n]) => (
          <li key={path}>
            <button className="block w-full text-left" onClick={() => onOpen(path)}>
              <span className="flex items-baseline justify-between gap-2">
                <span className="link min-w-0 font-mono break-all">{path}</span>
                <span className="shrink-0 font-semibold">{n}</span>
              </span>
              <span aria-hidden className="mt-1 block h-2 bg-slate"><span className="block h-full bg-glow" style={{ width: `${(n / most) * 100}%` }} /></span>
            </button>
          </li>
        ))}
      </ol>
    </section>
  )
}
