// What an answer took and cost, as the backend measured it. A step or count that isn't known is left out.
export type Stats = {
  from_cache: boolean; total_ms: number
  embedding_ms?: number; search_ms?: number; first_words_ms?: number
  input_tokens?: number; output_tokens?: number; cached_tokens?: number
}

const time = (ms?: number) => (ms === undefined ? undefined : ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`)
const count = (n?: number) => n?.toLocaleString('en')

// The cost and speed panel under an answer, for developers: only with ?dev=1 in the address.
export default function AnswerStats({ stats: s }: { stats: Stats }) {
  const rows = [
    ['Answer cache', s.from_cache ? 'hit' : 'miss'],
    ['Embedding', time(s.embedding_ms)],
    ['Search', time(s.search_ms)],
    ['Wait for first words', time(s.first_words_ms)],
    ['Total', time(s.total_ms)],
    ['Tokens in', count(s.input_tokens)],
    ['Of those, cached by the AI', count(s.cached_tokens)],
    ['Tokens out', count(s.output_tokens)],
  ]
  return (
    <section aria-label="Cost and speed" className="border-2 border-stone bg-slate px-3 py-2 text-sm">
      <p className="label text-light">Cost and speed</p>
      <dl>
        {rows.map(([name, value]) => value !== undefined && (
          <div key={name} className="flex justify-between gap-2"><dt>{name}</dt><dd className="text-right">{value}</dd></div>
        ))}
      </dl>
    </section>
  )
}
