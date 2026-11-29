import { describe, expect, it } from 'vitest'
import { iosBrowser, isIos } from './pwa'

const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'
const OLD_IPAD =
  'Mozilla/5.0 (iPad; CPU OS 12_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/12.1 Mobile/15E148 Safari/604.1'
// Safari on iPadOS 13 and later, and on a Mac: the same desktop user agent.
const MAC_SAFARI =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15'
const ANDROID =
  'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36'

describe('isIos', () => {
  it('knows an iPhone', () => {
    expect(isIos({ userAgent: IPHONE, maxTouchPoints: 5 })).toBe(true)
  })

  it('knows an iPad that still says iPad', () => {
    expect(isIos({ userAgent: OLD_IPAD, maxTouchPoints: 5 })).toBe(true)
  })

  it('knows an iPad that says it is a Mac, by its touch screen', () => {
    expect(isIos({ userAgent: MAC_SAFARI, maxTouchPoints: 5 })).toBe(true)
  })

  it('leaves a Mac alone', () => {
    expect(isIos({ userAgent: MAC_SAFARI, maxTouchPoints: 0 })).toBe(false)
    expect(isIos({ userAgent: MAC_SAFARI })).toBe(false)
  })

  it('leaves Android alone', () => {
    expect(isIos({ userAgent: ANDROID, maxTouchPoints: 5 })).toBe(false)
  })
})

describe('iosBrowser', () => {
  const ios = (rest) =>
    `Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) ${rest}`

  it('knows Safari, on an iPhone and on an iPad that says it is a Mac', () => {
    expect(iosBrowser({ userAgent: IPHONE })).toBe('safari')
    expect(iosBrowser({ userAgent: MAC_SAFARI })).toBe('safari')
  })

  it('knows Chrome, Firefox and Edge on an iPhone', () => {
    expect(iosBrowser({ userAgent: ios('CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1') })).toBe('other')
    expect(iosBrowser({ userAgent: ios('FxiOS/133.0 Mobile/15E148 Safari/605.1.15') })).toBe('other')
    expect(iosBrowser({ userAgent: ios('Version/18.0 EdgiOS/131.2903.68 Mobile/15E148 Safari/605.1.15') })).toBe('other')
  })

  it('knows pages opened inside Instagram, Facebook and the Google app', () => {
    expect(iosBrowser({ userAgent: ios('Mobile/15E148 Instagram 357.0.0.25.101 (iPhone16,2; iOS 18_1)') })).toBe('in-app')
    expect(iosBrowser({ userAgent: ios('Mobile/15E148 [FBAN/FBIOS;FBAV/490.0.0.40.107;FBDV/iPhone16,2]') })).toBe('in-app')
    expect(iosBrowser({ userAgent: ios('GSA/343.0.695551749 Mobile/15E148 Safari/604.1') })).toBe('in-app')
  })

  it('treats a web view without the Safari token as in-app', () => {
    expect(iosBrowser({ userAgent: ios('Mobile/15E148') })).toBe('in-app')
    expect(iosBrowser({ userAgent: '' })).toBe('in-app')
  })
})
