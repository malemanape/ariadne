import { expect, it } from 'vitest'
import { linkTo, readLink } from './link'

const read = (link: string) => readLink(new URL(link, 'https://ariadne.test'))

it('writes a link that reads back as the same city and question', () => {
  expect(linkTo('https://github.com/pallets/itsdangerous')).toBe('/r/pallets/itsdangerous')
  const cities = ['https://github.com/pallets/itsdangerous', 'https://github.com/vercel/next.js', 'https://github.com/o/r/tree/HEAD/src/a folder #1?/é%']
  for (const url of cities) {
    expect(read(linkTo(url))).toEqual({ url, ask: '' })
    for (const ask of ['How does `sign()` work?', '50% of a+b & c=d #1', 'ποῦ;']) expect(read(linkTo(url, ask))).toEqual({ url, ask })
  }
})

it('reads links typed by hand, and ignores addresses that name no repo', () => {
  expect(read('/r/o/r/?ask=+How+so%3F+&dev=1')).toEqual({ url: 'https://github.com/o/r', ask: 'How so?' })
  expect(read(`/r/o/r?ask=${'x'.repeat(600)}`)?.ask).toHaveLength(500)
  for (const other of ['/', '/r', '/r/', '/r/o', '/r/o/', '/x/o/r', '/r/o/%zz']) expect(read(other)).toBeNull()
})
