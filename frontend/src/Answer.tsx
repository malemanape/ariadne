import type { ReactNode } from 'react'

// An answer as markdown: the parts models use (bold, italic, code, lists, headings, links), never raw HTML.
// "[2]" and "[1, 3]" become badges that jump to those steps; numbers that aren't steps stay as text.
const INLINE = /(`[^`\n]+`|\*\*.+?\*\*|\*[^\s*](?:[^*\n]*[^\s*])?\*|\[[^\]\n]+\]\(https?:\/\/[^\s)]+\)|\[\d+(?:,\s*\d+)*\])/

export default function Answer({ text, steps = 0, onStep }: { text: string; steps?: number; onStep?: (step: number) => void }) {
  const inline = (s: string): ReactNode => s.split(INLINE).map((part, i) => {
    if (i % 2 === 0) return part
    if (part[0] === '`') return <code key={i} className="bg-bg px-1 font-mono text-[0.9em] break-words">{part.slice(1, -1)}</code>
    if (part.startsWith('**')) return <strong key={i} className="font-semibold">{inline(part.slice(2, -2))}</strong>
    if (part[0] === '*') return <em key={i}>{inline(part.slice(1, -1))}</em>
    const link = /^\[(.+)\]\((.+)\)$/.exec(part)
    if (link) return <a key={i} className="underline" href={link[2]} target="_blank" rel="noreferrer">{link[1]}</a>
    const nums = part.slice(1, -1).split(',').map(Number)
    if (!nums.every((n) => n >= 1 && n <= steps)) return part
    return nums.map((n) => (
      <button key={`${i}-${n}`} aria-label={`Go to step ${n}`} onClick={() => onStep?.(n)}
        className="mx-0.5 min-w-6 rounded-full bg-thread px-1.5 text-sm leading-6 font-semibold text-bg hover:bg-impact">{n}</button>
    ))
  })
  return <div className="space-y-2 text-sm leading-relaxed break-words">{blocks(text).map((b, i) => <Block key={i} b={b} inline={inline} />)}</div>
}

type Item = { depth: number; mark: string; text: string }
type Block = { kind: 'code' | 'heading' | 'text'; text: string } | { kind: 'list'; items: Item[] }

const FENCE = /^\s*(```|~~~)/, HEADING = /^#{1,6}\s+(.*)$/, ITEM = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/

function blocks(text: string): Block[] {
  const out: Block[] = []
  const lines = text.replace(/\r\n/g, '\n').split('\n')
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i], last = out[out.length - 1], fresh = i === 0 || !lines[i - 1].trim()
    const fence = FENCE.exec(line), heading = HEADING.exec(line), item = ITEM.exec(line)
    if (fence) {
      const code: string[] = []
      while (++i < lines.length && !lines[i].trim().startsWith(fence[1])) code.push(lines[i])
      out.push({ kind: 'code', text: code.join('\n') })
    } else if (heading) out.push({ kind: 'heading', text: heading[1] })
    else if (item) {
      const it = { depth: Math.min(3, Math.floor(item[1].length / 2)), mark: /\d/.test(item[2]) ? item[2] : '•', text: item[3] }
      if (last?.kind === 'list') last.items.push(it)
      else out.push({ kind: 'list', items: [it] })
    } else if (line.trim()) {
      if (last?.kind === 'list' && (!fresh || /^\s/.test(line))) last.items[last.items.length - 1].text += ` ${line.trim()}`  // an item's next line
      else if (last?.kind === 'text' && !fresh) last.text += `\n${line}`
      else out.push({ kind: 'text', text: line })
    }
  }
  return out
}

function Block({ b, inline }: { b: Block; inline: (s: string) => ReactNode }) {
  if (b.kind === 'list') return (
    <ul className="space-y-1">
      {b.items.map((it, i) => (
        <li key={i} className="flex gap-2" style={{ marginLeft: `${it.depth}rem` }}>
          <span className="shrink-0 text-light" aria-hidden={it.mark === '•'}>{it.mark}</span>
          <span className="min-w-0">{inline(it.text)}</span>
        </li>
      ))}
    </ul>
  )
  if (b.kind === 'code') return <pre className="overflow-x-auto border-2 border-slate bg-bg p-2 font-mono text-[13px]">{b.text}</pre>
  if (b.kind === 'heading') return <h4 className="font-display font-bold">{inline(b.text)}</h4>
  return <p className="whitespace-pre-line">{inline(b.text)}</p>
}
