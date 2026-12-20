import type { KeyboardEvent } from 'react'

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

// Keeps Tab inside a modal dialog: from its last control back to its first, and Shift Tab the other way.
// Put it on the dialog's onKeyDown; the page behind is inert while the dialog is open (aria-modal).
export function trapTab(e: KeyboardEvent<Element>) {
  if (e.key !== 'Tab') return
  const all = [...e.currentTarget.querySelectorAll<HTMLElement>(FOCUSABLE)]
  const first = all[0], last = all[all.length - 1]
  if (!first) return e.preventDefault()
  if (e.shiftKey ? document.activeElement === first : document.activeElement === last) {
    e.preventDefault()
    ;(e.shiftKey ? last : first).focus()
  }
}
