import { useCallback, useState } from 'react'

// What you've seen of the city, kept per repo in localStorage. A file counts once you open it or a thread passes
// through it; a folder once you open it or one of its files.
type Seen = { files: string[]; folders: string[] }
const keyOf = (repoId: string) => `ariadne.explored.${repoId}`

function read(repoId: string): Seen {
  try {
    const s = JSON.parse(localStorage.getItem(keyOf(repoId)) ?? '')
    return { files: Array.isArray(s.files) ? s.files : [], folders: Array.isArray(s.folders) ? s.folders : [] }
  } catch {
    return { files: [], folders: [] }
  }
}

export function useExplored(repoId: string) {
  const [seen, setSeen] = useState(() => read(repoId))
  const see = useCallback((files: string[], folders: string[] = []) => setSeen((s) => {
    const next = { files: [...new Set([...s.files, ...files])], folders: [...new Set([...s.folders, ...folders])] }
    if (next.files.length === s.files.length && next.folders.length === s.folders.length) return s
    localStorage.setItem(keyOf(repoId), JSON.stringify(next))
    return next
  }), [repoId])
  return [seen, see] as const
}
