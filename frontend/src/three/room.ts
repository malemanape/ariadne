// What a building shows inside, worked out from the map alone (no three.js, so it is testable): which floors the
// stairs join, which desks the strings join, where the chests, doorways and paintings go, and the key naming them.
import { C } from './palette'
import type { MapFile, RepoMap } from './scene'

export type Room = {
  docs: boolean  // a library (headings and sections) rather than a keep (classes and functions)
  stairs: { from: number; to: number }[]  // parent class's floor -> child class's floor
  strings: [string, string][]  // caller desk -> callee desk
  chests: Set<string>  // sections with a code block
  doors: Set<number>  // floors with a link to another file
  paintings: Set<number>  // floors with an embedded image
  scrolls: Set<string>  // functions and classes with a docstring
  brass: Set<string>  // functions and classes with a decorator
}

export const MAX_FLOORS = 7  // a building stops growing here: outside, deeper sections share the top floor

export const isSetup = (name: string) => name === '__init__' || name === 'constructor'
export const isPrivate = (name: string) => name.startsWith('_') && !name.startsWith('__')

export function roomOf(file: MapFile, map: RepoMap, docs: boolean): Room {
  const floorOf = new Map<string, number>([[file.id, 0]])  // text above the first heading counts as the ground floor
  const desks = new Set<string>()
  file.sections.forEach((s, i) => {
    if (s.class) floorOf.set(s.class.id, i)
    for (const fn of s.functions) {
      floorOf.set(fn.id, i)
      desks.add(fn.id)
    }
  })
  const floorsOf = (edges: { source_id: string }[]) => new Set(edges.flatMap((e) => floorOf.get(e.source_id) ?? []))
  return {
    docs,
    stairs: map.inherits.filter((e) => floorOf.has(e.source_id) && floorOf.has(e.target_id))
      .map((e) => ({ from: floorOf.get(e.target_id)!, to: floorOf.get(e.source_id)! })),
    strings: map.calls.filter((e) => e.source_id !== e.target_id && desks.has(e.source_id) && desks.has(e.target_id))
      .map((e) => [e.source_id, e.target_id]),
    chests: new Set(map.code.filter((id) => floorOf.has(id))),
    doors: floorsOf(map.links),
    paintings: floorsOf(map.embeds),
    scrolls: new Set(map.documented.filter((id) => floorOf.has(id))),
    brass: new Set(map.decorated.filter((id) => floorOf.has(id))),
  }
}

// Where a floor's desks stand, in the interior's own units: rings around the back wall, each `r` from the middle and
// `t` (0 to 1) along its half circle. A crowded floor gets a second ring, then the whole keep grows (up to twice as
// wide, where a third ring fits); past that, desks shrink to `size`.
export const ROOM_R = 4.2
const WIDEST = ROOM_R * 2, DESK = 1.2, RING = 1.9
export function desksFor(n: number, radius: number) {
  const rings: number[] = []
  for (let r = radius - 1; r >= 1.3; r -= RING) rings.push(r)
  const fit = rings.map((r) => Math.floor((Math.PI * r) / DESK)), all = fit.reduce((a, b) => a + b, 0)
  const size = Math.min(1, all / Math.max(1, n))
  // Fill the outer ring first; a crowd is shared out by how much each ring holds.
  let left = n
  const spots = rings.flatMap((r, i) => {
    const here = i === rings.length - 1 ? left : Math.min(left, Math.ceil(fit[i] / size))
    left -= here
    return Array.from({ length: here }, (_, k) => ({ r, t: (k + 0.5) / here }))
  })
  return { spots, size }
}
// The radius a keep needs so its most crowded floor fits full-size desks.
export function radiusFor(counts: number[]) {
  const most = Math.max(0, ...counts)
  let r = ROOM_R
  while (r < WIDEST && desksFor(most, r).size < 1) r += 0.35
  return Math.min(r, WIDEST)
}

// The key beside an interior: a colour and what it means, only for what this room holds.
export function keyOf(file: MapFile, room: Room): [string, string][] {
  const some = file.sections.some((s) => s.functions.length)
  const rows: [string, string, unknown][] = room.docs
    ? [
        [C.terra, 'Floor: a top heading', true],
        [C.sand, 'Table: a section under it', some],
        [C.brown, 'Locked chest: a code block', room.chests.size],
        [C.bg, 'Doorway: links to another file', room.doors.size],
        [C.sky, 'Painting: an embedded image', room.paintings.size],
      ]
    : [
        [C.terra, 'Floor: a class', file.sections.some((s) => s.class)],
        [C.brown, 'Desk: a function', some],
        [C.impact, 'Gold stairs: inheritance, parent to child', room.stairs.length],
        [C.ink, 'White string: a call; its bead runs to the function called', room.strings.length],
        [C.wine, 'Curtain: a private function', file.sections.some((s) => s.functions.some((f) => isPrivate(f.name)))],
        [C.sand, 'Workbench: sets up a new object', file.sections.some((s) => s.functions.some((f) => isSetup(f.name)))],
        [C.cream, 'Scroll: has a docstring', room.scrolls.size],
        [C.sunset, 'Brass plaque: has a decorator', room.brass.size],
      ]
  return rows.filter((r) => r[2]).map(([color, text]) => [color, text])
}
