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

const TICK_MS = 2600  // long enough for the camera to settle and the step's name to be read
const JUMP_MS = 5000  // in 3D, a step in another folder: out to the islands, across and in again
const folder = (s: ThreadStep) => s.file_path.slice(0, s.file_path.lastIndexOf('/') + 1)

// How long step `n` (from 1) stays when the thread plays by itself.
export const stepMs = (steps: ThreadStep[], n: number, in3D: boolean) =>
  (in3D && n > 1 && folder(steps[n - 2]) !== folder(steps[n - 1]) ? JUMP_MS : TICK_MS)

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
