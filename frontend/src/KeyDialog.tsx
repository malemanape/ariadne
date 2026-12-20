import { useEffect, useRef, useState, type FormEvent } from 'react'
import { api } from './api'
import Busy from './Busy'
import { savedKey, saveKey } from './key'
import { trapTab } from './trap'

// Bring your own key: checked once with Gemini (through the backend, which doesn't keep it), then saved in this browser.
export default function KeyDialog({ onSaved, onClose }: { onSaved: () => void; onClose: () => void }) {
  const [saved, setSaved] = useState(savedKey)
  const [key, setKey] = useState('')
  const [checking, setChecking] = useState(false)
  const [error, setError] = useState('')
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null  // focus goes back where it was on close
    input.current?.focus()
    return () => back?.focus?.()
  }, [])

  async function submit(e: FormEvent) {
    e.preventDefault()
    const next = key.trim()
    if (!/^[\w.-]{10,200}$/.test(next)) return setError("That doesn't look like a Gemini key. Copy the whole key from Google AI Studio.")
    setChecking(true)
    setError('')
    try {
      await api('/key/check', {}, next)
      saveKey(next)
      onSaved()
    } catch (err) {
      setError((err as Error).message)
      setChecking(false)
    }
  }

  function remove() {
    saveKey('')
    setSaved('')
    input.current?.focus()
  }

  return (
    <div className="fixed inset-0 z-50 bg-bg/60 pt-[15vh]" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div role="dialog" aria-modal="true" aria-labelledby="key-title" onKeyDown={(e) => { if (e.key === 'Escape') onClose(); else trapTab(e) }}
        className="panel mx-auto w-[min(480px,92vw)] space-y-4 p-5">
        <h2 id="key-title" className="text-xl">Gemini key</h2>
        <p className="text-soft">
          Your key stays in your browser. Get a free one at{' '}
          <a className="text-ink underline" href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">Google AI Studio</a>.
        </p>
        <p className="text-sm text-light">Ariadne uses it to build your cities and answer your questions, and doesn't store it on the server.</p>
        {saved && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t-2 border-slate pt-3">
            <p>A key is saved, ending in <span className="font-mono">{saved.slice(-4)}</span></p>
            <button className="btn min-h-11" onClick={remove}>Remove key</button>
          </div>
        )}
        <form onSubmit={submit} className="space-y-3">
          <label htmlFor="gemini-key" className="label block">{saved ? 'Use another key' : 'Paste your key'}</label>
          <input ref={input} id="gemini-key" type="password" autoComplete="off" spellCheck={false} className="field min-h-11 w-full font-mono"
            value={key} onChange={(e) => setKey(e.target.value)} aria-invalid={Boolean(error)} aria-describedby={error ? 'key-error' : undefined} />
          {error && <p id="key-error" role="alert" className="text-sm text-error">{error}</p>}
          <div className="flex gap-2">
            <button className="btn-primary min-h-11" disabled={checking || !key.trim()} aria-busy={checking}>{checking ? 'Checking…' : 'Check and save'}</button>
            <button type="button" className="btn min-h-11" onClick={onClose}>Close</button>
          </div>
          {checking && <Busy label="Checking your key with Gemini…" />}
        </form>
      </div>
    </div>
  )
}
