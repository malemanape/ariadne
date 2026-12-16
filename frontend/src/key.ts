// The visitor's own Gemini key: kept in this browser only, and sent as a header with each request (api.ts).
const STORE = 'ariadne.geminiKey'
export const savedKey = () => localStorage.getItem(STORE) ?? ''
export const saveKey = (key: string) => (key ? localStorage.setItem(STORE, key) : localStorage.removeItem(STORE))

// Backend messages that a key would fix say "Gemini key"; next to them we offer the dialog, which App shows.
export const wantsKey = (message: string) => /gemini key/i.test(message)
export const OPEN_KEY = 'ariadne:key'
export const openKeyDialog = () => { dispatchEvent(new Event(OPEN_KEY)) }
