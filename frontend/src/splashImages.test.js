// The iOS startup images in index.html: iOS shows one only when a link's
// media query matches the device exactly, so each link must name a real
// file whose pixel size is the screen's points times its pixel ratio.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import process from 'node:process'
import { describe, expect, it } from 'vitest'

// Vitest runs from frontend/. jsdom gives import.meta.url no file path.
const root = process.cwd()
const html = readFileSync(join(root, 'index.html'), 'utf8')
const LINK =
  /<link rel="apple-touch-startup-image" href="\/splash\/([^"]+)" media="\(device-width: (\d+)px\) and \(device-height: (\d+)px\) and \(-webkit-device-pixel-ratio: (\d)\) and \(orientation: portrait\)" \/>/g
const links = [...html.matchAll(LINK)].map(([, file, w, h, dpr]) => ({ file, w: +w, h: +h, dpr: +dpr }))

// A PNG's width and height sit in its IHDR chunk, at bytes 16 to 24.
function pngSize(file) {
  const bytes = readFileSync(join(root, 'public', 'splash', file))
  return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)]
}

describe('iOS startup images', () => {
  it('has one link per startup image line in index.html', () => {
    const lines = html.split('\n').filter((line) => line.includes('apple-touch-startup-image" href'))
    expect(links.length).toBe(lines.length)
    expect(links.length).toBeGreaterThan(0)
  })

  it('points every link at a file of the screen size it is for', () => {
    for (const { file, w, h, dpr } of links) {
      expect(file).toBe(`splash-${w * dpr}x${h * dpr}.png`)
      expect(pngSize(file)).toEqual([w * dpr, h * dpr])
    }
  })

  it('names each screen once', () => {
    const screens = links.map(({ w, h, dpr }) => `${w}x${h}@${dpr}`)
    expect(new Set(screens).size).toBe(screens.length)
  })

  it('covers the 13 inch iPad Pro (M4)', () => {
    expect(links).toContainEqual({ file: 'splash-2064x2752.png', w: 1032, h: 1376, dpr: 2 })
  })
})
