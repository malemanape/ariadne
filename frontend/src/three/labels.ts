// Every name in the 3D view: HTML at full resolution over the canvas, never drawn into the pixelated picture.
// A label follows a point in the scene; where two would cover each other, the more important one stays.
import * as THREE from 'three'

type LabelKind = 'island' | 'block' | 'district' | 'file' | 'sign' | 'gate' | 'floor' | 'desk' | 'plaque'
export type Label = {
  el: HTMLElement
  at: THREE.Vector3
  parent: THREE.Object3D
  show: () => boolean
  rank: () => number  // lower wins
  nudge: boolean  // moves a little rather than hide
  side: 'above' | 'left'  // which side of its point it sits on
  w: number; h: number
}

const LOOK: Record<LabelKind, string> = {
  island: 'border-2 border-ink bg-navy text-ink text-[15px]',
  block: 'pointer-events-auto border-2 border-ink bg-navy text-ink hover:bg-slate',
  district: 'border border-light bg-navy text-ink',
  file: 'border border-stone bg-bg text-ink',
  sign: 'pointer-events-auto border border-bg bg-sand text-bg hover:bg-cream',
  gate: 'border-2 border-l-8 bg-bg text-ink',
  floor: 'pointer-events-auto border-2 border-bg bg-ink text-bg hover:bg-cream aria-pressed:bg-thread',
  desk: 'pointer-events-auto border border-light bg-bg text-ink hover:border-ink',
  plaque: 'bg-ink text-bg text-base',
}
const RANK: Record<LabelKind, number> = { plaque: 0, floor: 1, desk: 2, island: 3, block: 3, sign: 4, district: 5, file: 6, gate: 7 }
const MOST = 40  // names on screen at once

export type Rect = { x: number; y: number; w: number; h: number; nudge?: boolean }  // nudge: rather than hide, it moves a little up or down
// Where each box goes, given the important ones first: its own place if that clears every one kept before it, one a
// little above or below if it may, or else nowhere (null). At most MOST of them.
export function declutter(boxes: Rect[], gap = 4) {
  const kept: Rect[] = []
  return boxes.map((b) => {
    if (kept.length === MOST) return null
    const step = b.h + gap, tries = b.nudge ? [0, -step, step, -step * 2, step * 2] : [0]
    const clear = (y: number) => kept.every((k) => b.x + b.w + gap <= k.x || k.x + k.w + gap <= b.x || y + b.h + gap <= k.y || k.y + k.h + gap <= y)
    const dy = tries.find((d) => clear(b.y + d))
    if (dy === undefined) return null
    const at = { ...b, y: b.y + dy }
    kept.push(at)
    return at
  })
}

// A box that would sit under a panel over the scene (the dock, the map) moves to its left, or above it where the left
// has no room, so no name hides behind one.
const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
export function clearOf(box: Rect, avoid: Rect[], gap = 4): Rect {
  let at = box
  for (const r of avoid) {
    if (!overlaps(at, r)) continue
    at = r.x - at.w - gap >= gap ? { ...at, x: r.x - at.w - gap } : { ...at, y: Math.max(gap, r.y - at.h - gap) }
  }
  return at
}

export function createLabels(container: HTMLElement) {
  const layer = document.createElement('div')
  layer.className = 'pointer-events-none absolute inset-0 overflow-hidden'
  container.append(layer)
  let labels: Label[] = []
  let size = 1  // presenter mode: 1.25
  const measure = (l: Label) => { l.w = l.el.offsetWidth * size; l.h = l.el.offsetHeight * size }
  document.fonts?.ready.then(() => labels.forEach(measure))  // the web font is wider or narrower than its fallback

  function add(kind: LabelKind, text: string, { at, parent, show = () => true, color, small, side = 'above', rank = () => RANK[kind], onClick }: {
    at: THREE.Vector3; parent: THREE.Object3D; show?: () => boolean
    color?: string  // a gate's edge, a compared file's left edge, a plaque's shadow
    small?: string  // a plaque's line above the name
    side?: 'above' | 'left'; rank?: () => number; onClick?: () => void
  }): Label {
    const el = document.createElement(onClick ? 'button' : 'div')
    el.className = `absolute top-0 left-0 origin-top-left px-2 py-0.5 font-display text-sm leading-5 font-semibold whitespace-nowrap ${LOOK[kind]}`
    if (kind === 'gate') el.style.borderColor = color ?? ''
    if (kind === 'file' && color) el.style.borderLeft = `8px solid ${color}`
    if (kind === 'plaque') el.style.boxShadow = `4px 4px 0 ${color}`
    if (small) {
      const line = document.createElement('div')
      line.className = 'label'
      line.textContent = small
      el.append(line)
    }
    el.append(text)
    if (onClick) el.addEventListener('click', onClick)
    layer.append(el)
    const label: Label = { el, at, parent, show, side, rank, nudge: kind === 'file', w: 0, h: 0 }
    measure(label)
    labels.push(label)
    return label
  }
  function remove(gone: Label[]) {
    labels = labels.filter((l) => !gone.includes(l))
    for (const l of gone) l.el.remove()
  }

  const p = new THREE.Vector3()
  function update(camera: THREE.Camera, avoid: Rect[] = []) {
    const w = layer.clientWidth, h = layer.clientHeight
    const on: { l: Label; rank: number; box: Rect }[] = []
    for (const l of labels) {
      l.el.style.visibility = 'hidden'
      if (!l.show()) continue
      l.parent.localToWorld(p.copy(l.at)).project(camera)
      const sx = ((p.x + 1) / 2) * w, sy = ((1 - p.y) / 2) * h
      if (sx < 0 || sx > w || sy < 0 || sy > h) continue  // its place is off screen
      const x = l.side === 'left' ? sx - l.w : sx - l.w / 2, y = l.side === 'left' ? sy - l.h / 2 : sy - l.h
      // Keep the whole name on screen.
      const box = { x: Math.round(Math.min(Math.max(4, x), w - l.w - 4)), y: Math.round(Math.min(Math.max(4, y), h - l.h - 4)), w: l.w, h: l.h, nudge: l.nudge }
      on.push({ l, rank: l.rank(), box: clearOf(box, avoid) })
    }
    on.sort((a, b) => a.rank - b.rank)
    const kept = declutter(on.map((o) => o.box))
    on.forEach(({ l }, i) => {
      const box = kept[i]
      if (!box) return
      l.el.style.transform = `translate(${box.x}px, ${box.y}px)${size === 1 ? '' : ` scale(${size})`}`
      l.el.style.visibility = 'visible'
    })
  }
  function relabel(l: Label, text: string) {
    if (l.el.textContent === text) return
    l.el.textContent = text
    measure(l)
  }
  function scale(k: number) {
    size = k
    labels.forEach(measure)
  }
  return { add, remove, relabel, update, scale, dispose: () => layer.remove() }
}
