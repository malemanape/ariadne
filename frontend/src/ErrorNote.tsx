import { openKeyDialog, wantsKey } from './key'

// An error in a panel, with a way forward when a Gemini key would fix it.
export default function ErrorNote({ text }: { text: string }) {
  return (
    <div role="alert" className="space-y-2 text-sm text-error">
      <p>{text}</p>
      {wantsKey(text) && <button className="btn min-h-11" onClick={openKeyDialog}>Add your Gemini key</button>}
    </div>
  )
}
