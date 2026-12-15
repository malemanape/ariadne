// Is the device keeping up? Watches the frame times and, while most of them are slow, asks for one thing less at a time.
export const SLOW = { critters: 1, sea: 2, undersides: 3, far: 4 }  // what goes, in this order (spec: Scaling)
const WINDOW = 60, TOO_LONG = 1 / 24

// `drop` gets the new level, 1 to 4. It never goes back up: scenery that comes and goes is worse than less of it.
export function createPace(drop: (level: number) => void) {
  let last = 0, frames = 0, slow = 0, level = 0
  return (t: number) => {
    const took = t - last
    last = t
    if (took >= 0.5 || level === SLOW.far) return  // half a second: the tab was away, not slow
    frames++
    if (took > TOO_LONG) slow++
    if (frames < WINDOW) return
    if (slow > WINDOW / 2) drop(++level)
    frames = slow = 0
  }
}
