// @vitest-environment node
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

// Android draws a notification's badge in the status bar from its see-through
// parts only. The square app icon came out as a blank white square, so both
// places that show a notification use a white check on nothing instead.
const read = (path) => readFileSync(fileURLToPath(new URL(path, import.meta.url)))
const badgeOf = (source) => source.toString().match(/badge:\s*'([^']+)'/)?.[1]

describe('notification badge', () => {
  const fromWorker = badgeOf(read('../../public/sw.js'))
  const fromPage = badgeOf(read('./notify.js'))

  it('is the same file for pushes and for notifications from the page', () => {
    expect(fromWorker).toBe('/badge-96.png')
    expect(fromPage).toBe(fromWorker)
  })

  it('is not the square app icon', () => {
    expect(fromWorker).not.toMatch(/icon/)
  })

  it('is a square PNG with see-through parts', () => {
    const png = read(`../../public${fromWorker}`)
    expect(png.subarray(1, 4).toString()).toBe('PNG')
    const width = png.readUInt32BE(16)
    const height = png.readUInt32BE(20)
    const colorType = png[25]
    expect(width).toBe(height)
    expect(width).toBeGreaterThanOrEqual(72)
    expect(colorType).toBe(6) // RGBA: it has an alpha channel
  })

  it('is cached with the app shell, so it shows when offline', () => {
    expect(read('../../public/sw.js').toString()).toMatch(/SHELL = \[[^\]]*'\/badge-96\.png'/)
  })
})
