import { expect, it } from 'vitest'
import vercel from '../vercel.json'

// Only links that name a repo get the app; any other unknown address keeps the 404 page.
it('serves the app for shared links', () => {
  expect(vercel.rewrites).toEqual([{ source: '/r/:owner/:repo/:path*', destination: '/index.html' }])
})

// The key dialog holds a visitor's Gemini key: no other site may frame the page and trick clicks onto it.
it('sends headers that stop framing and content sniffing on every page', () => {
  const all = vercel.headers.find((h) => h.source === '/(.*)')!
  const value = (key: string) => all.headers.find((h) => h.key === key)?.value
  expect(value('X-Frame-Options')).toBe('DENY')
  expect(value('Content-Security-Policy')).toContain("frame-ancestors 'none'")
  expect(value('X-Content-Type-Options')).toBe('nosniff')
  expect(value('Referrer-Policy')).toBe('strict-origin-when-cross-origin')
})
