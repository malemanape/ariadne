// The buildings of the archipelago: every file that looks the same is one instance of one batch, so a few hundred files
// cost about as many draw calls as there are looks. Lit windows are instance colours. Far away (or on a slow device)
// each island shows a few plain roofs instead.
import * as THREE from 'three'
import { merged } from './bake'
import { own, type Keep } from './builders'
import { C } from './palette'

export type One = { light: (lit: Set<number>, color: string) => void; stretch: (k: number) => void }
type Item = { id: string; island: string; color: string; matrix: THREE.Matrix4; height: number }

const ROOFS = 6  // plain roofs per far island: its tallest
const flat = (k: number, y = 1) => new THREE.Vector3(k, y, k)

export function createBatch() {
  const group = new THREE.Group(), near = new THREE.Group()
  const looks = new Map<string, { model: Keep; items: Item[]; meshes: THREE.InstancedMesh[]; panes: THREE.InstancedMesh[] }>()
  const glass = new THREE.MeshBasicMaterial()  // unlit, as a lit window is
  let roofs: THREE.InstancedMesh | null = null
  group.add(near)

  // One more file that looks like `model` (the same for the same key), at `at` in the group's space. Its handle works
  // once build() has run.
  function add(key: string, model: Keep, { id, island, color }: Pick<Item, 'id' | 'island' | 'color'>, at: THREE.Vector3): One {
    let of = looks.get(key)
    if (!of) looks.set(key, of = { model, items: [], meshes: [], panes: [] })
    const { items, meshes, panes } = of, i = items.length, matrix = new THREE.Matrix4().compose(at, model.group.quaternion, flat(1))
    items.push({ id, island, color, matrix, height: model.height })
    const c = new THREE.Color(), m = new THREE.Matrix4()
    return {
      light: (lit, color) => panes.forEach((pane, floor) => {
        const on = panes.length === 1 ? lit.size > 0 : lit.has(floor)  // one window: lit if any floor is
        pane.setColorAt(i, c.set(on ? color : C.bg))
        pane.instanceColor!.needsUpdate = true
      }),
      stretch: (k) => {
        m.copy(matrix).scale(flat(k))
        for (const mesh of meshes) {
          mesh.setMatrixAt(i, m)
          mesh.instanceMatrix.needsUpdate = true
        }
      },
    }
  }

  function build() {
    const by = new Map<string, Item[]>()
    for (const { model, items, meshes, panes } of looks.values()) {
      for (const it of items) by.set(it.island, [...(by.get(it.island) ?? []), it])
      for (const { geometry, material, shadow } of merged(model.group)) {
        const floor = model.windows.findIndex((w) => w === material), mesh = new THREE.InstancedMesh(geometry, floor < 0 ? material : glass, items.length)
        items.forEach((it, i) => mesh.setMatrixAt(i, it.matrix))
        mesh.castShadow = mesh.receiveShadow = shadow
        mesh.userData = { files: items.map((it) => it.id), islands: items.map((it) => it.island) }  // by instance, for picking
        if (floor >= 0) {
          items.forEach((_, i) => mesh.setColorAt(i, new THREE.Color(C.bg)))
          panes[floor] = mesh
        }
        meshes.push(mesh)
        near.add(mesh)
      }
    }
    const far = [...by.values()].flatMap((items) => items.sort((a, b) => b.height - a.height || a.id.localeCompare(b.id)).slice(0, ROOFS))
    roofs = new THREE.InstancedMesh(new THREE.BoxGeometry(1.8, 1, 1.8).translate(0, 0.5, 0), own('#ffffff'), far.length)
    far.forEach((it, i) => {
      roofs!.setMatrixAt(i, it.matrix.clone().scale(flat(1, it.height)))
      roofs!.setColorAt(i, new THREE.Color(it.color))
    })
    roofs.userData = { islands: far.map((it) => it.island) }
    roofs.castShadow = true
    roofs.visible = false
    group.add(roofs)
  }

  return {
    group, near, add, build,
    setFar(on: boolean) {
      near.visible = !on
      if (roofs) roofs.visible = on
    },
    glow(k: number) { glass.color.setScalar(k) },  // lit windows breathe at night
  }
}
