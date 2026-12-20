import { expect, it } from 'vitest'
import { starters } from './starters'
import type { RepoMap } from './three/scene'

const EMPTY = { code: [], documented: [], decorated: [], overloads: [], routes: [], inherits: [], links: [], embeds: [] }

it('asks about the most called function, the entry file and the most imported file', () => {
  const map: RepoMap = {
    ...EMPTY,
    files: [
      { id: 'i', path: 'pkg/__init__.py', lines: 9, sections: [] },
      { id: 's', path: 'pkg/signer.py', lines: 9, sections: [{ class: { id: 'S', name: 'Signer' }, functions: [{ id: 'u', name: 'unsign' }, { id: 'g', name: 'sign' }] }] },
      { id: 'e', path: 'pkg/encoding.py', lines: 9, sections: [{ class: null, functions: [{ id: 'w', name: 'want_bytes' }] }] },
    ],
    imports: [{ source_id: 'i', target_id: 's' }, { source_id: 'i', target_id: 'e' }, { source_id: 's', target_id: 'e' }],
    calls: [{ source_id: 'u', target_id: 'w' }, { source_id: 'g', target_id: 'w' }, { source_id: 'u', target_id: 'g' }],
  }
  expect(starters(map)).toEqual(['How does want_bytes work?', 'What does __init__.py do?', 'Where is encoding.py used?'])
  const main = { ...map, files: [...map.files, { id: 'm', path: 'pkg/main.py', lines: 1, sections: [] }] }
  expect(starters(main)[1]).toBe('What does main.py do?')  // a known entry name wins
})

it('asks nothing it cannot back with the parsed map', () => {
  expect(starters(null)).toEqual([])
  expect(starters({ ...EMPTY, files: [{ id: 'a', path: 'a.md', lines: 1, sections: [] }], imports: [], calls: [] })).toEqual([])
})
