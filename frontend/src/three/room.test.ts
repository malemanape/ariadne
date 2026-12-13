import { describe, expect, it } from 'vitest'
import { keyOf, roomOf } from './room'
import type { MapFile, RepoMap } from './scene'

const fn = (id: string, name = id) => ({ id, name })
const signer: MapFile = { id: 'f', path: 'signer.py', lines: 9, sections: [
  { class: null, functions: [fn('keys', '_make_keys_list')] },
  { class: { id: 'Base', name: 'Base' }, functions: [fn('b1', '__init__')] },
  { class: { id: 'None', name: 'None' }, functions: [] },
  { class: { id: 'HMAC', name: 'HMAC' }, functions: [fn('h1')] },
] }
const doc: MapFile = { id: 'd', path: 'README.md', lines: 9, sections: [{ class: { id: 'top', name: 'Use' }, functions: [fn('sec')] }, { class: { id: 'two', name: 'Two' }, functions: [] }] }
const edge = (source_id: string, target_id: string) => ({ source_id, target_id })
const MAP: RepoMap = {
  files: [signer, doc], imports: [], code: ['sec', 'elsewhere'], documented: ['Base', 'elsewhere'], decorated: ['b1'], routes: [],
  inherits: [edge('None', 'Base'), edge('HMAC', 'Base'), edge('Other', 'Base')],
  calls: [edge('h1', 'b1'), edge('h1', 'h1'), edge('h1', 'outside')],
  links: [edge('two', 'f')], embeds: [edge('d', 'logo')],
}

describe('roomOf', () => {
  it('a keep: stairs from parent to child floor, strings between its own desks', () => {
    const room = roomOf(signer, MAP, false)
    expect(room.stairs).toEqual([{ from: 1, to: 2 }, { from: 1, to: 3 }])
    expect(room.strings).toEqual([['h1', 'b1']])
    expect(keyOf(signer, room).map(([, text]) => text.split(':')[0])).toEqual(['Floor', 'Desk', 'Gold stairs', 'White string', 'Curtain', 'Workbench', 'Scroll', 'Brass plaque'])
  })

  it('a library: chests on sections with code, doors and paintings on the floor they come from', () => {
    const room = roomOf(doc, MAP, true)
    expect([[...room.chests], [...room.doors], [...room.paintings]]).toEqual([['sec'], [1], [0]])
    expect(keyOf(doc, room).map(([, text]) => text.split(':')[0])).toEqual(['Floor', 'Table', 'Locked chest', 'Doorway', 'Painting'])
  })
})
