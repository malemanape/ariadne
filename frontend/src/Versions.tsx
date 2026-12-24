import { useEffect, useState, type FormEvent } from 'react'
import { api } from './api'
import { FILL, WHATS, type Compared } from './compared'

type Known = { branches: string[]; commits: { sha: string; title: string; date: string }[] }

// Pick two versions: the repo's branches and latest commits are suggested, and any other tag or commit can be typed.
export function CompareForm({ repoId, disabled, onCompare }: { repoId: string; disabled: boolean; onCompare: (older: string, newer: string) => void }) {
  const [older, setOlder] = useState('')
  const [newer, setNewer] = useState('')
  const [known, setKnown] = useState<Known | null>(null)
  useEffect(() => {
    let gone = false
    api<Known>(`/repos/${repoId}/versions`).then((k) => { if (!gone) setKnown(k) }, () => {})  // no suggestions: typing still works
    return () => { gone = true }
  }, [repoId])
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (older.trim() && newer.trim()) onCompare(older.trim(), newer.trim())
  }
  const field = (id: string, label: string, value: string, set: (v: string) => void) => (
    <div>
      <label htmlFor={id} className="label text-light">{label}</label>
      <input id={id} className="field min-h-11 w-full" list="versions" placeholder="main, v1.0 or a commit" maxLength={200} autoComplete="off" value={value} onChange={(e) => set(e.target.value)} required />
    </div>
  )
  return (
    <form onSubmit={submit} aria-label="Compare two versions" className="space-y-2">
      {field('older', 'Older version', older, setOlder)}
      {field('newer', 'Newer version', newer, setNewer)}
      <datalist id="versions">
        {known?.branches.map((b) => <option key={b} value={b}>Branch</option>)}
        {known?.commits.map((c) => <option key={c.sha} value={c.sha.slice(0, 7)}>{c.date.slice(0, 10)} · {c.title}</option>)}
      </datalist>
      <button className="btn min-h-11" disabled={disabled}>Compare</button>
    </form>
  )
}

const MOST = 100  // of each list

// The buildings that differ between two versions. `files`: path -> id in this city, null if its map didn't load.
export default function Versions({ compared, files, onOpen }: { compared: Compared; files: Map<string, string> | null; onOpen: (id: string) => void }) {
  const lists = WHATS.filter((what) => compared[what].length)
  const missing = !!files && lists.some((what) => compared[what].some((path) => !files.has(path)))
  return (
    <section aria-label="Differences" className="space-y-3 text-sm">
      <dl className="grid grid-cols-[auto_1fr] gap-x-2 text-soft">
        {([['Older', compared.old], ['Newer', compared.new]] as const).map(([name, v]) => (
          <div key={name} className="contents"><dt>{name}</dt><dd className="font-mono break-all">{v.ref} · {v.sha.slice(0, 7)} · {v.date.slice(0, 10)}</dd></div>
        ))}
      </dl>
      {lists.length === 0 && <p>The files Ariadne shows are the same in both.</p>}
      {lists.map((what) => (
        <details key={what} open>
          <summary className="cursor-pointer py-1"><span className={`label px-1 text-bg ${FILL[what]}`}>{what} ({compared[what].length})</span></summary>
          <ul className="space-y-1">
            {compared[what].slice(0, MOST).map((path) => {
              const id = files?.get(path)
              return (
                <li key={path}>
                  {id ? <button className="link min-h-6 font-mono break-all" onClick={() => onOpen(id)}>{path}</button> : <span className="font-mono break-all">{path}</span>}
                  {files && !id && <span className="text-light"> · not in this city</span>}
                </li>
              )
            })}
          </ul>
          {compared[what].length > MOST && <p className="mt-1 text-soft">And {compared[what].length - MOST} more.</p>}
        </details>
      ))}
      {missing && <p className="text-soft">The city shows one version, so files that aren't in it are only listed here.</p>}
      {compared.added.length > 0 && compared.removed.length > 0 && <p className="text-soft">A moved file counts as removed and added.</p>}
      <p className="text-soft">Tests and some other files are left out, as in the city.</p>
    </section>
  )
}
