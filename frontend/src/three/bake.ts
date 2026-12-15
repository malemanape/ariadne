// Many still meshes as one per material: the same picture in far fewer draw calls.
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

// The merged geometry of everything under `o`, in o's own space, one per material. Its parts are disposed of.
export function merged(o: THREE.Object3D): { geometry: THREE.BufferGeometry; material: THREE.Material; shadow: boolean }[] {
  o.updateMatrixWorld(true)
  const inverse = o.matrixWorld.clone().invert(), parts = new Map<THREE.Material, { list: THREE.BufferGeometry[]; shadow: boolean }>(), used = new Set<THREE.BufferGeometry>()
  o.traverse((m) => {
    if (!(m instanceof THREE.Mesh)) return
    const plain = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone()  // round shapes have an index, faceted ones don't
    for (const name of Object.keys(plain.attributes)) if (name !== 'position' && name !== 'normal') plain.deleteAttribute(name)
    plain.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inverse, m.matrixWorld))
    const at = parts.get(m.material) ?? { list: [], shadow: false }
    at.list.push(plain)
    at.shadow ||= m.castShadow
    parts.set(m.material, at)
    used.add(m.geometry)
  })
  const out = [...parts].map(([material, { list, shadow }]) => {
    const geometry = mergeGeometries(list)
    for (const g of list) g.dispose()
    return { geometry, material, shadow }
  })
  for (const g of used) g.dispose()
  return out
}

export function bake(o: THREE.Object3D) {
  const g = new THREE.Group()
  for (const { geometry, material, shadow } of merged(o)) {
    const m = new THREE.Mesh(geometry, material)
    m.castShadow = m.receiveShadow = shadow
    g.add(m)
  }
  g.position.copy(o.position)
  g.quaternion.copy(o.quaternion)
  g.scale.copy(o.scale)
  return g
}

// The same thing standing in many places: one instanced mesh per material.
export function instances(o: THREE.Object3D, at: THREE.Matrix4[]) {
  const g = new THREE.Group()
  for (const { geometry, material, shadow } of merged(o)) {
    const m = new THREE.InstancedMesh(geometry, material, at.length)
    at.forEach((matrix, i) => m.setMatrixAt(i, matrix))
    m.castShadow = m.receiveShadow = shadow
    g.add(m)
  }
  return g
}
