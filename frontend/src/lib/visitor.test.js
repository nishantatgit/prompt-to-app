import { afterEach, describe, expect, it, vi } from 'vitest'
import { visitorId } from './visitor.js'

const KEY = 'vyskar.visitor'

afterEach(() => localStorage.clear())

describe('visitorId', () => {
  it('makes an id once and keeps it for this browser', () => {
    const first = visitorId()
    expect(first).not.toBe('')
    expect(localStorage.getItem(KEY)).toBe(first)
    expect(visitorId()).toBe(first)
  })

  it('keeps an id saved earlier', () => {
    localStorage.setItem(KEY, 'saved-id')
    expect(visitorId()).toBe('saved-id')
  })

  it('still makes an id where crypto.randomUUID is missing', () => {
    const original = crypto.randomUUID
    try {
      Object.defineProperty(crypto, 'randomUUID', { value: undefined, configurable: true })
      const id = visitorId()
      expect(id).toMatch(/^\d+-[a-z0-9]+$/)
    } finally {
      Object.defineProperty(crypto, 'randomUUID', { value: original, configurable: true })
    }
  })

  it('returns no id when storage is blocked, so the server never counts a throwaway one', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    expect(visitorId()).toBe('')
  })

  it('returns no id when it cannot be saved', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full')
    })
    expect(visitorId()).toBe('')
  })
})
