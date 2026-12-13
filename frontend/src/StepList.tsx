import type { ThreadStep } from './Graph'
import { fileName, stepName } from './steps'

// The thread as a numbered list: function and file per step, the current one highlighted. Click a step to go there.
export default function StepList({ steps, current, onStep, onOpen }: {
  steps: ThreadStep[]; current: number | undefined; onStep: (step: number) => void; onOpen: (id: string) => void
}) {
  return (
    <ol aria-label="Thread steps" className="space-y-1">
      {steps.map((s, i) => {
        const here = current === i + 1, name = stepName(s), file = fileName(s.file_path)
        return (
          <li key={`${s.node_id}-${i}`} aria-current={here ? 'step' : undefined} className="flex items-stretch gap-1">
            <button onClick={() => onStep(i + 1)} title={s.file_path}
              className={`flex min-h-11 min-w-0 flex-1 items-center gap-2 border-2 px-2 py-1 text-left text-sm ${here ? 'border-thread bg-plum' : 'border-stone bg-slate hover:border-ink'}`}>
              <span className="min-w-6 shrink-0 rounded-full bg-thread px-1.5 text-center leading-6 font-semibold text-bg">{i + 1}</span>
              <span className="min-w-0">
                <span className="block font-mono break-words">{name}</span>
                {name !== file && <span className="block text-soft">{file}</span>}
              </span>
            </button>
            <button className="btn shrink-0" aria-label={`Open the code of step ${i + 1}, ${name}`} onClick={() => onOpen(s.node_id)}>Code</button>
          </li>
        )
      })}
    </ol>
  )
}
