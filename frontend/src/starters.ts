import { fileName } from './steps'
import { ENTRY_NAMES } from './three/layout'
import type { RepoMap } from './three/scene'

// Most edges into (or out of) an id, ties by name so the pick is stable.
function top(edges: { source_id: string; target_id: string }[], end: 'source_id' | 'target_id', ids: Map<string, string>) {
  const n = new Map<string, number>()
  for (const e of edges) if (ids.has(e[end])) n.set(e[end], (n.get(e[end]) ?? 0) + 1)
  return [...n].sort(([a, x], [b, y]) => y - x || ids.get(a)!.localeCompare(ids.get(b)!))[0]?.[0]
}

// Up to three first questions, made from the parsed repo map (never the LLM): the most called function,
// the entry file (or the file that imports the most), and the most imported file.
export function starters(map: RepoMap | null): string[] {
  if (!map) return []
  const files = new Map(map.files.map((f) => [f.id, f.path]))
  const fns = new Map(map.files.flatMap((f) => f.sections.flatMap((s) => s.functions.map((x) => [x.id, s.class ? `${s.class.name}.${x.name}` : x.name] as const))))
  const called = top(map.calls, 'target_id', fns)
  const entry = map.files.find((f) => ENTRY_NAMES.has(fileName(f.path)))?.id ?? top(map.imports, 'source_id', files)
  const used = top(map.imports, 'target_id', files)
  const out = [
    called && `How does ${fns.get(called)} work?`,
    entry && `What does ${fileName(files.get(entry)!)} do?`,
    used && used !== entry && `Where is ${fileName(files.get(used)!)} used?`,
  ]
  return out.filter((q): q is string => !!q)
}
