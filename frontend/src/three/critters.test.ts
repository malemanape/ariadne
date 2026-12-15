import * as THREE from 'three'
import { expect, it } from 'vitest'
import { createCritters, pass } from './critters'

const camera = new THREE.OrthographicCamera(-40, 40, 25, -25, 0.1, 400)
camera.position.set(48, 38.7, 48)
camera.lookAt(0, 0, 0)
camera.updateMatrixWorld()
const PERCH = [{ x: 0, z: 0, r: 8, trees: [[1, 1], [-3, 2]] as [number, number][] }]

it('crosses the sky now and then, not all the time', () => {
  const whale = { first: 10, every: 100, takes: 20 }
  expect([0, 10, 20, 31, 115].map((t) => pass(t, whale))).toEqual([null, 0, 0.5, null, 0.25])
})

it('keeps butterflies and birds for the day and fireflies for the night, and hides them all on request', () => {
  const c = createCritters()
  c.live(PERCH, new THREE.Vector3(), 50)
  const [flock, flutter, swarm] = c.near.children
  expect([flock, flutter, swarm].map((g) => g.children.length)).toEqual([6, 2, 12])
  c.show('golden')
  expect([flock.visible, flutter.visible, swarm.visible]).toEqual([true, true, false])
  c.show('night')
  expect([flock.visible, flutter.visible, swarm.visible]).toEqual([false, false, true])
  c.show(null)
  expect([c.near.visible, c.far.visible]).toEqual([false, false])
})

it('never covers the thread: small ones leave no depth and are drawn before it, big ones are behind everything', () => {
  const c = createCritters()
  c.live(PERCH, new THREE.Vector3(), 50)
  c.near.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return
    expect([o.material.depthWrite, o.material.transparent]).toEqual([false, false])
    expect(o.renderOrder).toBeLessThan(60)  // the thread's
  })
  c.show('golden')
  for (let t = 0; t < 120; t += 5) {
    c.move(t, camera)
    for (const rig of c.far.children) if (rig.visible) expect(camera.worldToLocal(rig.position.clone()).z).toBeLessThan(-300)  // the city is within about 150
  }
})
