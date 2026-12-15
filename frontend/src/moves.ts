// The keyboard map of the 3D view (spec: Controls and accessibility). No three.js here, so it's easy to test.
export type Move = 'zoom-in' | 'zoom-out' | 'turn-left' | 'turn-right' | 'pan-left' | 'pan-right' | 'pan-up' | 'pan-down' | 'home' | 'back'

const KEYS: Record<string, Move> = {
  arrowleft: 'pan-left', a: 'pan-left', arrowright: 'pan-right', d: 'pan-right',
  arrowup: 'pan-up', w: 'pan-up', arrowdown: 'pan-down', s: 'pan-down',
  '+': 'zoom-in', '=': 'zoom-in', '-': 'zoom-out', _: 'zoom-out',
  q: 'turn-left', e: 'turn-right', home: 'home', 0: 'home', escape: 'back',
}

// Keys the page shouldn't take: typing, a shortcut like Ctrl S, or an open dialog.
export const notForUs = (e: KeyboardEvent) => e.ctrlKey || e.metaKey || e.altKey
  || !!(e.target as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable="true"], [role="dialog"]')

export const moveFor = (e: KeyboardEvent): Move | null => (notForUs(e) ? null : KEYS[e.key.toLowerCase()] ?? null)
