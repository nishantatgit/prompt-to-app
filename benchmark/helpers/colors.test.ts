// Unit tests for the chart color helpers. No browser and no deployed app:
// run with `node --test helpers/*.test.ts` from benchmark/ (Node 22.18 or later
// reads TypeScript as is).
//
// The expected values for oklch(), oklab() and color() are what Chromium
// paints for each color (drawn on a canvas and read back).

import assert from 'node:assert/strict'
import { test } from 'node:test'

import { type RGB, isNeutral, paletteProblems, parseColor } from './colors.ts'

function near(actual: RGB | null, expected: RGB, within = 2) {
  assert.ok(actual, `expected a color near ${expected}, got null`)
  actual.forEach((v, i) =>
    assert.ok(Math.abs(v - expected[i]) <= within, `${actual} is not within ${within} of ${expected}`),
  )
}

test('reads rgb(), rgba() and hex as before', () => {
  assert.deepEqual(parseColor('rgb(255, 0, 0)'), [255, 0, 0])
  assert.deepEqual(parseColor('rgba(0, 128, 255, 0.9)'), [0, 128, 255])
  assert.deepEqual(parseColor('#0f0'), [0, 255, 0])
  assert.deepEqual(parseColor('#336699'), [51, 102, 153])
})

test('reads oklch() as Chromium paints it', () => {
  near(parseColor('oklch(0.7 0.1 30)'), [213, 134, 121])
  // Tailwind 4's red-500, emerald-500 and gray-500
  near(parseColor('oklch(63.7% 0.237 25.331)'), [251, 44, 54])
  near(parseColor('oklch(0.696 0.17 162.48)'), [0, 188, 125])
  near(parseColor('oklch(0.551 0.027 264.364)'), [106, 114, 130])
  near(parseColor('oklch(1 0 0)'), [255, 255, 255])
  near(parseColor('oklch(0 0 none)'), [0, 0, 0])
})

test('clips an oklch() color outside sRGB close to what the screen shows', () => {
  // Tailwind 4's blue-500 is a wide gamut color; Chromium shows 43, 127, 255.
  near(parseColor('oklch(0.623 0.214 259.815)'), [43, 127, 255], 8)
})

test('reads oklab() and color(srgb) from color-mix()', () => {
  near(parseColor('oklab(0.539974 0.0962086 -0.0928316)'), [140, 83, 162])
  near(parseColor('oklab(0.6 -0.1 0.05)'), [67, 147, 96])
  near(parseColor('color(srgb 0.5 0.25 1)'), [128, 64, 255])
  near(parseColor('color(srgb-linear 0.2 0.5 1)'), [124, 188, 255])
})

test('mostly transparent colors and non-colors are not series colors', () => {
  assert.equal(parseColor('rgba(0, 0, 0, 0)'), null)
  assert.equal(parseColor('oklch(0.7 0.1 30 / 0.3)'), null)
  assert.equal(parseColor('oklch(0.7 0.1 30 / 20%)'), null)
  assert.equal(parseColor('oklab(0.6 -0.1 0.05 / 0)'), null)
  assert.equal(parseColor('color(srgb 1 0 0 / 0.1)'), null)
  assert.equal(parseColor('none'), null)
  assert.equal(parseColor('url("#gradient")'), null)
  near(parseColor('oklch(0.7 0.1 30 / 0.8)'), [213, 134, 121])
})

test('Tailwind gray in oklch() counts as neutral, its blue does not', () => {
  assert.equal(isNeutral(parseColor('oklch(0.551 0.027 264.364)')!), true)
  assert.equal(isNeutral(parseColor('oklch(0.623 0.214 259.815)')!), false)
})

test('a chart in Tailwind oklch() colors is checked, not skipped', () => {
  // blue-500 and a slightly different blue look alike: a real problem the
  // check used to miss because neither color was read.
  const colors = ['oklch(0.623 0.214 259.815)', 'oklch(0.6 0.2 262)'].map((c) => parseColor(c)!)
  const problems = paletteProblems(colors, [255, 255, 255])
  assert.ok(problems.some((p) => p.check === 'normal' && p.b))

  // blue-500 and orange-500 are easy to tell apart.
  const good = ['oklch(0.623 0.214 259.815)', 'oklch(0.705 0.213 47.604)'].map((c) => parseColor(c)!)
  assert.deepEqual(
    paletteProblems(good, [255, 255, 255]).filter((p) => p.b),
    [],
  )
})
