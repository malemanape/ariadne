// Fades whole objects in and out. Materials are shared across the city, so a fading object wears see-through copies
// and gets its own back once it is solid again.
import * as THREE from 'three'

export type Fade = { set: (opacity: number) => void; opacity: number }

export function fade(objects: THREE.Object3D[]): Fade {
  const roots = objects.map((o) => ({ o, was: o.visible }))
  const copies = new Map<THREE.Material, THREE.Material>()
  const worn: { m: THREE.Mesh; own: THREE.Material; copy: THREE.Material; shadow: boolean }[] = []
  for (const o of objects) o.traverse((m) => {
    if (!(m instanceof THREE.Mesh)) return
    const own = m.material as THREE.Material
    // No depth: a half-there wall mustn't hide the room behind it, or be outlined.
    if (!copies.has(own)) copies.set(own, Object.assign(own.clone(), { transparent: true, depthWrite: false }))
    worn.push({ m, own, copy: copies.get(own)!, shadow: m.castShadow })
  })
  const f: Fade = {
    opacity: 1,
    set(opacity) {
      f.opacity = opacity
      const solid = opacity >= 1
      for (const c of copies.values()) c.opacity = opacity
      for (const w of worn) {
        w.m.material = solid ? w.own : w.copy
        w.m.castShadow = solid && w.shadow
      }
      for (const { o, was } of roots) o.visible = was && opacity > 0
      if (solid) for (const c of copies.values()) c.dispose()
    },
  }
  return f
}
