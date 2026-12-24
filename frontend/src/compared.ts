// Two versions of a repo, compared by its files (GET /repos/{id}/compare).
type Version = { ref: string; sha: string; date: string }  // ref: the branch, tag or commit as it was typed
export type What = 'added' | 'removed' | 'changed'
export type Compared = { old: Version; new: Version } & Record<What, string[]>  // file paths

export const WHATS: What[] = ['added', 'removed', 'changed']
// Its palette colour, always next to the word itself.
export const TINT = { added: 'lime', removed: 'light', changed: 'thread' } as const
export const FILL = { added: 'bg-lime', removed: 'bg-light', changed: 'bg-thread' }  // Tailwind only sees whole class names

// File path -> what happened to it: what the views mark.
export const marksOf = (c: Compared) => new Map(WHATS.flatMap((what) => c[what].map((path) => [path, what] as const)))
