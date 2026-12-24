import { AffectedList, type Affected } from './BlastRadius'
import { stepName } from './steps'

type PullFile = { path: string; status: string; places: { id: string; kind: string; name: string; path: string }[] }
export type Pull = { number: number; title: string; total: number; files: PullFile[]; affected: Affected[]; truncated: boolean }

// GitHub's word for what happened to a file -> ours. Anything else it says is a change.
const STATUS: Record<string, string> = { added: 'New', copied: 'New', removed: 'Deleted', renamed: 'Renamed' }

// Under an explained pull request: each file it changes, with the places in it that light up, then what those may affect.
export default function PullFiles({ pull, onOpen }: { pull: Pull; onOpen: (id: string) => void }) {
  const missing = pull.files.some((f) => !f.places.length)
  return (
    <section aria-label={`Pull request #${pull.number}`} className="space-y-3 text-sm">
      <details open>
        <summary className="label cursor-pointer py-1 text-light">Files changed ({pull.total})</summary>
        <ul className="space-y-2">
          {pull.files.map((f) => (
            <li key={f.path}>
              <span className="label mr-1.5 border-2 border-stone bg-slate px-1">{STATUS[f.status] ?? 'Changed'}</span>
              <span className="font-mono break-all">{f.path}</span>
              {f.places.length ? (
                <ul className="mt-0.5 flex flex-wrap gap-x-3 pl-6">
                  {f.places.map((p) => (
                    <li key={p.id}>
                      <button className="link min-h-6 text-left font-mono break-all" onClick={() => onOpen(p.id)}>
                        {p.kind === 'file' ? 'Open the file' : stepName({ node_id: p.id, kind: p.kind, name: p.name, file_path: p.path })}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : <span className="text-light"> · not in this city</span>}
            </li>
          ))}
        </ul>
        {pull.total > pull.files.length && <p className="mt-2 text-soft">Only the first {pull.files.length} files are read.</p>}
        {missing && <p className="mt-2 text-soft">New files join the city when it is refreshed after the merge. Tests and some other files are always left out.</p>}
      </details>
      {pull.affected.length > 0 ? (
        <details>
          <summary className="label cursor-pointer py-1 text-light">May be affected ({pull.affected.length}{pull.truncated ? '+' : ''})</summary>
          <p className="mb-2 text-soft">From imports, calls and containment. Static analysis can miss dynamic calls.</p>
          <AffectedList affected={pull.affected} onSelect={onOpen} />
        </details>
      ) : <p className="text-soft">Nothing else in this city was found to depend on these changes.</p>}
    </section>
  )
}
