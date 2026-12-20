// Runs `work` after the browser has painted twice, so a Busy overlay is on screen before heavy synchronous work
// (building a three.js scene) blocks the main thread. Returns a cancel function.
export function afterPaint(work: () => void) {
  let id = 0
  id = requestAnimationFrame(() => { id = requestAnimationFrame(work) })
  return () => cancelAnimationFrame(id)
}
