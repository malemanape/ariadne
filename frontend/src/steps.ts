import type { ThreadStep } from './Graph'

export const fileName = (path: string) => path.replace(/\/$/, '').split('/').pop()!

// What to call a step: "Signer.unsign()", "class Signer", a doc section's heading, or the file itself.
export function stepName(s: ThreadStep) {
  if (!s.name || s.kind === 'file' || s.kind === 'chunk') return fileName(s.file_path)
  return s.kind === 'function' ? `${s.name}()` : s.kind === 'class' ? `class ${s.name}` : s.name
}

// "Signer.unsign() in signer.py"; just the file when the step is the whole file.
export function stepPlace(s: ThreadStep) {
  const name = stepName(s), file = fileName(s.file_path)
  return name === file ? file : `${name} in ${file}`
}
