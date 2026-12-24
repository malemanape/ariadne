import { useEffect, useMemo, useState } from 'react'
import { api } from './api'
import Busy from './Busy'
import { FILL, type What } from './compared'
import type { Change, Impact, ThreadStep } from './Graph'
import { buildingOf, buildingLabel } from './three/layout'
import type { MapFile, RepoMap } from './three/scene'

// The city as a plain list: folders, files, classes, functions, with calls and inheritance written out. For screen
// readers, reduced motion, or a quick read. The modes show as words: thread steps, commits, "may be affected".
export default function ListView({ repoId, thread, step, impact, change, versions, heat, onSelect }: {
  repoId: string; thread: ThreadStep[]; step?: number; impact?: Impact | null; change?: Change; versions?: Map<string, What>
  heat: Record<string, number> | null; onSelect: (id: string) => void
}) {
  const [map, setMap] = useState<RepoMap | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    api<RepoMap>(`/repos/${repoId}/map`).then(setMap, (e: Error) => setError(e.message))
  }, [repoId])

  const read = useMemo(() => {
    if (!map) return null
    const names = new Map<string, { name: string; path: string }>()  // any id -> what to call it
    const folders = new Map<string, MapFile[]>()
    for (const f of map.files) {
      const folder = f.path.replace(/\/$/, '').split('/').slice(0, -1).join('/')  // a submodule's path ends in "/"
      folders.set(folder, [...(folders.get(folder) ?? []), f])
      names.set(f.id, { name: f.path, path: f.path })
      for (const s of f.sections) {
        if (s.class) names.set(s.class.id, { name: s.class.name, path: f.path })
        for (const fn of s.functions) names.set(fn.id, { name: s.class && buildingOf(f.path) === 'keep' ? `${s.class.name}.${fn.name}` : fn.name, path: f.path })
      }
    }
    const targets = (edges: { source_id: string; target_id: string }[]) => {
      const out = new Map<string, string[]>()
      for (const e of edges) if (names.has(e.target_id)) out.set(e.source_id, [...(out.get(e.source_id) ?? []), e.target_id])
      return out
    }
    const serves = new Map<string, string>()  // handler (a function, or a Django class view) -> its routes
    for (const r of map.routes) if (r.handler) serves.set(r.handler, serves.has(r.handler) ? `${serves.get(r.handler)}, ${r.name}` : r.name)
    return {
      names, serves, folders: [...folders].sort(([a], [b]) => a.localeCompare(b)),
      calls: targets(map.calls), inherits: targets(map.inherits), imports: targets(map.imports), links: targets(map.links),
    }
  }, [map])

  if (!read) return error ? <p className="p-3 text-sm text-soft" role="alert">{error}</p> : <div className="p-3"><Busy label="Loading the list…" /></div>

  const steps = new Map<string, number[]>()
  thread.slice(0, step ?? thread.length).forEach((s, i) => steps.set(s.node_id, [...(steps.get(s.node_id) ?? []), i + 1]))
  const threadPaths = new Set(thread.slice(0, step ?? thread.length).map((s) => s.file_path))
  const overloads = new Set(map!.overloads)
  const changed = new Set(change?.changed.map((c) => c.path))
  // They come nearest first, and of a file's several places the nearest counts.
  const hops = new Map((impact ?? change)?.affected.filter((a) => !changed.has(a.path)).reverse().map((a) => [a.path, a.hops]))

  const item = (id: string, label: string) => (
    <>
      <button className="link min-h-6 font-mono break-all" onClick={() => onSelect(id)}>{label}</button>
      {!impact && steps.has(id) && <span className="label ml-2 bg-thread px-1 text-bg">Step {steps.get(id)!.join(', ')}</span>}
    </>
  )
  const serves = (id: string) => read.serves.has(id) && <span className="text-light"> serves <span className="font-mono">{read.serves.get(id)}</span></span>
  // "calls want_bytes (encoding.py)": a place in another file says which.
  const refs = (verb: string, ids: string[] | undefined, from: string) => ids && (
    <span className="text-light"> {verb}{' '}
      {ids.map((id, i) => {
        const to = read.names.get(id)!
        return (
          <span key={id}>
            {i > 0 && ', '}
            <button className="link min-h-6 break-all" onClick={() => onSelect(id)}>{to.name}</button>
            {to.path !== from && to.name !== to.path && ` (${to.path.split('/').pop()})`}
          </span>
        )
      })}
    </span>
  )

  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-3 text-sm" role="region" aria-label="The repo as a list" tabIndex={0}>
      {read.folders.map(([folder, files]) => (
        <section key={folder} className="mb-4">
          <h3 className="mb-1">{folder || 'Top folder'}</h3>
          <ul className="space-y-1">
            {files.map((f) => {
              const code = buildingOf(f.path) === 'keep', rooms = f.sections.reduce((n, s) => n + s.functions.length, 0)
              const commits = heat?.[f.path], hop = hops.get(f.path)
              return (
                <li key={f.id}>
                  <details open={!impact && threadPaths.has(f.path)}>
                    <summary className="cursor-pointer py-1">
                      <span className="font-mono">{f.path.replace(/\/$/, '').split('/').pop()}</span>
                      <span className="text-light"> · {buildingLabel(f)} · {f.lines} {f.lines === 1 ? 'line' : 'lines'}{rooms > 0 && `, ${rooms} ${code ? 'function' : 'section'}${rooms === 1 ? '' : 's'}`}</span>
                      {commits && <span className="label ml-2 bg-heat-1 px-1">{commits} {commits === 1 ? 'commit' : 'commits'}</span>}
                      {impact?.root.path === f.path && <span className="label ml-2 bg-thread px-1 text-bg">Change starts here</span>}
                      {changed.has(f.path) && <span className="label ml-2 bg-thread px-1 text-bg">Changed</span>}
                      {versions?.has(f.path) && <span className={`label ml-2 px-1 text-bg ${FILL[versions.get(f.path)!]}`}>{versions.get(f.path)}</span>}
                      {hop !== undefined && <span className="label ml-2 bg-impact px-1 text-bg">May be affected, {hop} {hop === 1 ? 'link' : 'links'} away</span>}
                    </summary>
                    <div className="ml-4 space-y-1 border-l-2 border-stone pl-3">
                      <p>{item(f.id, 'Open the file')}{refs('imports', read.imports.get(f.id), f.path)}{refs('links to', read.links.get(f.id), f.path)}</p>
                      {f.sections.map((s, i) => (
                        <div key={s.class?.id ?? i}>
                          {s.class && <p>{code ? 'class ' : ''}{item(s.class.id, s.class.name)}{serves(s.class.id)}{refs('inherits from', read.inherits.get(s.class.id), f.path)}{refs('links to', read.links.get(s.class.id), f.path)}</p>}
                          {s.functions.length > 0 && (
                            <ul className={s.class ? 'ml-4 space-y-1' : 'space-y-1'}>
                              {s.functions.map((fn) => (
                                <li key={fn.id}>{item(fn.id, code ? `${fn.name}()${overloads.has(fn.id) ? ' (overload)' : ''}` : fn.name)}{serves(fn.id)}{refs('calls', read.calls.get(fn.id), f.path)}{refs('links to', read.links.get(fn.id), f.path)}</li>
                              ))}
                            </ul>
                          )}
                        </div>
                      ))}
                    </div>
                  </details>
                </li>
              )
            })}
          </ul>
        </section>
      ))}
    </div>
  )
}
