import type { ThreadStep } from './Graph'
import { fileName, stepName, stepPlace } from './steps'

// The thread as a numbered list: function and file per step, the current one highlighted.
// A row is one button: it goes to that step and opens its code.
export default function StepList({ steps, current, onStep, onOpen }: {
  steps: ThreadStep[]; current: number | undefined; onStep: (step: number) => void; onOpen: (id: string) => void
}) {
  return (
    <ol aria-label="Thread steps" className="space-y-1">
      {steps.map((s, i) => {
        const here = current === i + 1, name = stepName(s), file = fileName(s.file_path)
        return (
          <li key={`${s.node_id}-${i}`} aria-current={here ? 'step' : undefined}>
            <button onClick={() => { onStep(i + 1); onOpen(s.node_id) }} title={s.file_path} aria-label={`Open the code of step ${i + 1}, ${stepPlace(s)}`}
              className={`flex min-h-11 w-full items-center gap-2 border-2 px-2 py-1 text-left text-sm ${here ? 'border-thread bg-plum' : 'border-stone bg-slate hover:border-ink'}`}>
              <span className="min-w-6 shrink-0 rounded-full bg-thread px-1.5 text-center leading-6 font-semibold text-bg">{i + 1}</span>
              <span className="min-w-0 flex-1">
                <span className="block font-mono break-words">{name}</span>
                {name !== file && <span className="block text-soft">{file}</span>}
              </span>
              <span aria-hidden className="shrink-0 font-mono text-light">&lt;/&gt;</span>
            </button>
          </li>
        )
      })}
    </ol>
  )
}
