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
}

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
  }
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
        [C.ink, 'White string: one function calls another', room.strings.length],
        [C.wine, 'Curtain: a private function', file.sections.some((s) => s.functions.some((f) => isPrivate(f.name)))],
      ]
  return rows.filter((r) => r[2]).map(([color, text]) => [color, text])
}
