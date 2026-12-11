import { describe, expect, it } from 'vitest'
import config from '../vercel.json'

// app.vyskar.com's Vercel settings. /admin takes the admin token and the
// app takes payments, so no other site may show it inside a frame.

function headersFor(source) {
  const rule = config.headers.find((h) => h.source === source)
  return Object.fromEntries((rule?.headers ?? []).map((h) => [h.key, h.value]))
}

describe('vercel.json', () => {
  it('stops every page being framed by another site', () => {
    const headers = headersFor('/(.*)')
    expect(headers['Content-Security-Policy']).toBe("frame-ancestors 'none'")
    expect(headers['X-Frame-Options']).toBe('DENY')
  })

  it('stops browsers guessing file types', () => {
    expect(headersFor('/(.*)')['X-Content-Type-Options']).toBe('nosniff')
  })

  it('still serves the app at /admin', () => {
    expect(config.rewrites).toContainEqual({ source: '/admin', destination: '/index.html' })
  })
})
