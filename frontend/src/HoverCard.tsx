// Name, the cached summary (never made on hover: that would cost an LLM call per mouse move), size, "Open code".
export default function HoverCard({ name, path, summary, lines, onOpen }: {
  name: string; path?: string; summary?: string | null; lines: number; onOpen: () => void
}) {
  return (
    <div className="panel w-72 space-y-2 p-3 text-sm">
      <div>
        <p className="font-display text-base font-semibold break-all">{name}</p>
        {path && path !== name && <p className="font-mono break-all text-light">{path}</p>}
      </div>
      <p className={summary ? 'text-soft' : 'text-light'}>{summary ?? 'No summary yet. Open the code to make one.'}</p>
      <div className="flex items-center justify-between gap-2">
        <span className="label text-light">{lines} {lines === 1 ? 'line' : 'lines'}</span>
        <button className="btn-primary" onClick={onOpen}>Open code</button>
      </div>
    </div>
  )
}
