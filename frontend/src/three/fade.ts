// Fades whole objects in and out. Materials are shared across the city, so a fading object wears see-through copies
// and gets its own back once it is solid again.
import * as THREE from 'three'

export type Fade = { set: (opacity: number) => void; opacity: number }

// The mist over a folder you just opened, `seconds` after it began to clear (spec: about 900 ms; with reduced
// motion it just fades in 200 ms). push: how far the puffs have pushed out, grown and lifted (0..1, eased out);
// sparks: whether the ring of `impact` sparks rides the edge of the push.
export const CLEAR_S = 0.9, CLEAR_REDUCED_S = 0.2, MIST = 1  // solid puffs: see-through ones read as flat discs
export function clearing(seconds: number, reduced: boolean) {
  const T = Math.min(1, Math.max(0, seconds / (reduced ? CLEAR_REDUCED_S : CLEAR_S)))
  return {
    done: T >= 1,
    push: reduced ? 0 : 1 - (1 - T) ** 2,  // a quick push, then a slow fade
    opacity: MIST * (1 - T) ** (reduced ? 1 : 1.4),
    sparks: !reduced && T > 0.25 && T < 0.95,
  }
}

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
