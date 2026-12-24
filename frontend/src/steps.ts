import type { ThreadStep } from './Graph'

export const fileName = (path: string) => path.replace(/\/$/, '').split('/').pop()!

// What to call a step: "Signer.unsign()", "class Signer", a doc section's heading, or the file itself.
export function stepName(s: ThreadStep) {
  if (!s.name || s.kind === 'file' || s.kind === 'chunk') return fileName(s.file_path)
  return s.kind === 'function' ? `${s.name}()` : s.kind === 'class' ? `class ${s.name}` : s.name
}

// "Signer.unsign() in signer.py"; just the file when the step is the whole file.
export function stepPlace(s: ThreadStep, between = ' in ') {
  const name = stepName(s), file = fileName(s.file_path)
  return name === file ? file : name + between + file
}

// [1, 3, 4, 5, 6] -> "1", "3–6"; the current step stands alone so it can be highlighted: "1", "3", "4", "5", "6".
export function stepRuns(ns: number[], current?: number) {
  const runs: number[][] = []
  for (const n of ns) {
    const last = runs.at(-1)
    if (last && n === last.at(-1)! + 1 && n !== current && last.at(-1) !== current) last.push(n)
    else runs.push([n])
  }
  return runs.flatMap((r) => (r.length > 2 ? [`${r[0]}–${r.at(-1)}`] : r.map(String)))
}
