import { useEffect, useState } from 'react'

// Copies a link to this site. Where the browser won't (no permission, or no https), the link shows, to copy by hand.
export default function CopyLink({ path, label, className }: { path: string; label: string; className: string }) {
  const [state, setState] = useState<'copied' | 'refused' | null>(null)
  const link = location.origin + path
  useEffect(() => {
    if (state !== 'copied') return
    const t = setTimeout(() => setState(null), 2000)
    return () => clearTimeout(t)
  }, [state])
  async function copy() {
    try {
      await navigator.clipboard.writeText(link)
      setState('copied')
    } catch {
      setState('refused')
    }
  }
  return (
    <>
      <button className={className} onClick={copy}>{state === 'copied' ? 'Link copied' : label}</button>
      <span role="status" className="sr-only">{state === 'copied' && 'Link copied'}</span>
      {state === 'refused' && <input readOnly autoFocus aria-label="Link to copy" className="field min-h-11 w-full text-sm" value={link} onFocus={(e) => e.target.select()} />}
    </>
  )
}
