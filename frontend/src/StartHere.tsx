import { fileName } from './steps'

// An empty state with a way in: one plain sentence and up to three files as buttons (spec: Empty states).
export default function StartHere({ text, items, onPick }: {
  text: string; items: { id: string; path: string; note: string }[]; onPick: (item: { id: string; path: string }) => void
}) {
  return (
    <div className="space-y-3">
      <p className="text-sm leading-relaxed">{text}</p>
      {items.length > 0 && (
        <ul className="space-y-2">
          {items.map((it) => (
            <li key={it.id}>
              <button className="flex w-full flex-col gap-0.5 border-2 border-stone bg-bg px-3 py-2.5 text-left hover:border-ink" title={it.path} onClick={() => onPick(it)}>
                <span className="font-display font-semibold">{fileName(it.path)}</span>
                <span className="text-[13px] text-light">{it.note}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
