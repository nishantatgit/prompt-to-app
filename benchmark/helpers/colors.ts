// Color checks for chart palettes: can each pair of series colors be told
// apart, by people with normal color vision and with the three common types
// of color blindness, and does each color stand out from the background?
//
// Distances are measured in OKLab (Björn Ottosson, 2020), scaled by 100.
// Color blindness is simulated with the matrices of Machado, Oliveira and
// Fernandes (2009) at full severity, applied in linear RGB.

export type RGB = [number, number, number] // 0 to 255

// Thresholds. Below MIN_NORMAL, two colors look alike to most people. Below
// MIN_CVD under a simulation, people with that type of color blindness
// struggle to tell them apart. MIN_CONTRAST is WCAG's 3:1 for graphics.
export const MIN_NORMAL = 15
export const MIN_CVD = 8
export const MIN_CONTRAST = 3

const CVD = {
  protanopia: [
    [0.152286, 1.052583, -0.204868],
    [0.114503, 0.786281, 0.099216],
    [-0.003882, -0.048116, 1.051998],
  ],
  deuteranopia: [
    [0.367322, 0.860646, -0.227968],
    [0.280085, 0.672501, 0.047413],
    [-0.01182, 0.04294, 0.968881],
  ],
  tritanopia: [
    [1.255528, -0.076749, -0.178779],
    [-0.078411, 0.930809, 0.147602],
    [0.004733, 0.691367, 0.3039],
  ],
} as const

export type Vision = 'normal' | keyof typeof CVD

// A number from a CSS color function: "none" is 0, and a percentage is a
// share of `full` (what 100% means for that channel).
function channel(text: string, full: number): number {
  if (text === 'none') return 0
  if (text.endsWith('%')) return (parseFloat(text) / 100) * full
  return parseFloat(text)
}

const alphaOf = (text: string | undefined) => (text === undefined ? 1 : channel(text, 1))

// From linear sRGB (0 to 1, may be out of range) to 0 to 255, clipped to the
// sRGB gamut the way the screen shows it.
function fromLinear(lin: [number, number, number]): RGB {
  return lin.map((v) => {
    const c = Math.min(1, Math.max(0, v))
    const encoded = c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055
    return Math.round(encoded * 255)
  }) as RGB
}

// Inverse of oklab() below (Ottosson's matrices).
function oklabToRgb(L: number, a: number, b: number): RGB {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  return fromLinear([
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ])
}

const NUM = '(none|-?[\\d.]+(?:e-?\\d+)?%?)'
const FUNC = (name: string) =>
  new RegExp(`^${name}\\(\\s*${NUM}\\s+${NUM}\\s+${NUM}(?:deg)?\\s*(?:/\\s*${NUM})?\\s*\\)$`, 'i')
const OKLCH = FUNC('oklch')
const OKLAB = FUNC('oklab')
const SRGB = new RegExp(
  `^color\\(\\s*(srgb|srgb-linear)\\s+${NUM}\\s+${NUM}\\s+${NUM}\\s*(?:/\\s*${NUM})?\\s*\\)$`,
  'i',
)

// Reads a color as getComputedStyle gives it. Chrome keeps oklch() and
// oklab() as written, and Tailwind 4 (the template every app starts from)
// writes its whole palette in oklch(), so those are read too, not skipped.
// Returns null for colors that are not one (none, url(#gradient)) and for
// mostly transparent ones, which are not series colors.
export function parseColor(css: string): RGB | null {
  const text = css.trim()
  const m = text.match(/rgba?\(\s*([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)/)
  if (m) {
    if (alphaOf(m[4]) < 0.5) return null
    return [Number(m[1]), Number(m[2]), Number(m[3])]
  }
  const lch = text.match(OKLCH)
  if (lch) {
    if (alphaOf(lch[4]) < 0.5) return null
    const [L, C, H] = [channel(lch[1], 1), channel(lch[2], 0.4), channel(lch[3], 360)]
    const hue = (H * Math.PI) / 180
    return oklabToRgb(L, C * Math.cos(hue), C * Math.sin(hue))
  }
  const lab = text.match(OKLAB)
  if (lab) {
    if (alphaOf(lab[4]) < 0.5) return null
    return oklabToRgb(channel(lab[1], 1), channel(lab[2], 0.4), channel(lab[3], 0.4))
  }
  const srgb = text.match(SRGB)
  if (srgb) {
    if (alphaOf(srgb[5]) < 0.5) return null
    const values = [srgb[2], srgb[3], srgb[4]].map((v) => channel(v, 1)) as [number, number, number]
    if (srgb[1].toLowerCase() === 'srgb-linear') return fromLinear(values)
    return values.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255)) as RGB
  }
  const hex = text.match(/^#([\da-f]{3}|[\da-f]{6})$/i)
  if (!hex) return null
  const h = hex[1].length === 3 ? [...hex[1]].map((c) => c + c).join('') : hex[1]
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as RGB
}

const toLinear = (c: number) => {
  const v = c / 255
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
}

function linear(rgb: RGB): [number, number, number] {
  return [toLinear(rgb[0]), toLinear(rgb[1]), toLinear(rgb[2])]
}

function simulate(lin: [number, number, number], vision: Vision): [number, number, number] {
  if (vision === 'normal') return lin
  const m = CVD[vision]
  const clamp = (v: number) => Math.min(1, Math.max(0, v))
  return m.map((row) => clamp(row[0] * lin[0] + row[1] * lin[1] + row[2] * lin[2])) as [
    number,
    number,
    number,
  ]
}

function oklab([r, g, b]: [number, number, number]): [number, number, number] {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ]
}

// How different two colors look, for one kind of vision (OKLab distance x 100).
export function distance(a: RGB, b: RGB, vision: Vision = 'normal'): number {
  const [x, y] = [oklab(simulate(linear(a), vision)), oklab(simulate(linear(b), vision))]
  return 100 * Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2])
}

// WCAG contrast ratio, from 1 to 21.
export function contrast(a: RGB, b: RGB): number {
  const lum = (c: RGB) => {
    const [r, g, bl] = linear(c)
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl
  }
  const [hi, lo] = [lum(a), lum(b)].sort((p, q) => q - p)
  return (hi + 0.05) / (lo + 0.05)
}

// Grays and near grays are axes, gridlines and text, not series colors.
export function isNeutral(rgb: RGB): boolean {
  const [, a, b] = oklab(linear(rgb))
  return Math.hypot(a, b) < 0.03
}

export type Problem = { a: string; b?: string; check: string; value: number; needed: number }

const hex = (c: RGB) => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')

// Every problem with a palette on a background; an empty list means it passes.
export function paletteProblems(colors: RGB[], background: RGB): Problem[] {
  const problems: Problem[] = []
  for (const c of colors) {
    const ratio = contrast(c, background)
    if (ratio < MIN_CONTRAST)
      problems.push({ a: hex(c), check: 'contrast with background', value: ratio, needed: MIN_CONTRAST })
  }
  for (let i = 0; i < colors.length; i++) {
    for (let j = i + 1; j < colors.length; j++) {
      for (const vision of ['normal', ...Object.keys(CVD)] as Vision[]) {
        const d = distance(colors[i], colors[j], vision)
        const needed = vision === 'normal' ? MIN_NORMAL : MIN_CVD
        if (d < needed)
          problems.push({ a: hex(colors[i]), b: hex(colors[j]), check: vision, value: d, needed })
      }
    }
  }
  return problems
}
