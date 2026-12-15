// Keyboard stops for what's drawn on the canvas: one real button per island or building of the level you're at, in
// Tab order. A button shows (a ring and its name, over the thing itself) only while it has the focus.
import * as THREE from 'three'

export type Target = { id: string; name: string; label: string; at: THREE.Vector3; go: () => void }

export function createTargets(container: HTMLElement, parent: THREE.Object3D, onFocus: (t: Target) => void) {
  const layer = document.createElement('div')
  layer.className = 'pointer-events-none absolute inset-0 z-10 overflow-hidden'
  layer.setAttribute('role', 'group')
  container.append(layer)
  let on: { t: Target; el: HTMLButtonElement }[] = []
  // `at`: which one takes the focus if the old level had it (the one you came from), or else the first.
  function set(title: string, list: Target[], at?: string | null) {
    const had = layer.contains(document.activeElement)
    layer.setAttribute('aria-label', title)
    layer.replaceChildren()
    on = list.map((t) => {
      const el = document.createElement('button')
      el.className = 'absolute top-0 left-0 min-h-11 min-w-11 border-2 border-ink bg-navy px-2 font-display text-sm font-semibold whitespace-nowrap text-ink opacity-0 focus:opacity-100 outline-3 outline-offset-3 outline-glow'
      el.textContent = t.name
      el.setAttribute('aria-label', t.label)
      el.addEventListener('click', t.go)
      el.addEventListener('focus', () => onFocus(t))
      layer.append(el)
      return { t, el }
    })
    if (had) (on.find((o) => o.t.id === at) ?? on[0])?.el.focus({ preventScroll: true })
  }
  const p = new THREE.Vector3()
  const project = (t: Target, camera: THREE.Camera) => parent.localToWorld(p.copy(t.at)).project(camera)
  function update(camera: THREE.Camera) {
    const o = on.find((x) => x.el === document.activeElement)
    if (!o) return
    const { x, y } = project(o.t, camera), w = layer.clientWidth, h = layer.clientHeight
    o.el.style.transform = `translate(${Math.round(((x + 1) / 2) * w)}px, ${Math.round(((1 - y) / 2) * h)}px) translate(-50%, -50%)`
  }
  return {
    set, update,
    inView(t: Target, camera: THREE.Camera) { const { x, y } = project(t, camera); return Math.abs(x) < 0.8 && Math.abs(y) < 0.8 },
    dispose: () => layer.remove(),
  }
}
