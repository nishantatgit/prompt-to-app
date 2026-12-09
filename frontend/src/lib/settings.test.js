import { afterEach, describe, expect, it, vi } from 'vitest'
import { PROVIDERS, clearSettings, loadSettings, saveSettings } from './settings.js'

const KEY = 'vyskar.settings'

afterEach(() => localStorage.clear())

describe('loadSettings', () => {
  it('starts on Anthropic with no key when nothing is saved', () => {
    expect(loadSettings()).toEqual({ provider: 'anthropic', apiKey: '' })
  })

  it('reads back what saveSettings wrote', () => {
    saveSettings({ provider: 'openai', apiKey: 'sk-test' })
    expect(loadSettings()).toEqual({ provider: 'openai', apiKey: 'sk-test' })
  })

  it('fills in a missing provider or key', () => {
    localStorage.setItem(KEY, JSON.stringify({ apiKey: 'sk-ant-test' }))
    expect(loadSettings()).toEqual({ provider: 'anthropic', apiKey: 'sk-ant-test' })
    localStorage.setItem(KEY, JSON.stringify({ provider: 'openai' }))
    expect(loadSettings()).toEqual({ provider: 'openai', apiKey: '' })
  })

  it('falls back to a listed provider when the saved one is unknown', () => {
    localStorage.setItem(KEY, JSON.stringify({ provider: 'gemini', apiKey: 'k' }))
    const { provider } = loadSettings()
    expect(PROVIDERS.map((p) => p.id)).toContain(provider)
  })

  it('never hands back a key that is not text', () => {
    for (const apiKey of [null, 42, { a: 1 }, ['k']]) {
      localStorage.setItem(KEY, JSON.stringify({ provider: 'openai', apiKey }))
      expect(loadSettings()).toEqual({ provider: 'openai', apiKey: '' })
    }
  })

  it('ignores an entry that is not a settings object', () => {
    for (const raw of ['"sk-ant-test"', '[1,2]', '7', 'true', '{not json']) {
      localStorage.setItem(KEY, raw)
      expect(loadSettings()).toEqual({ provider: 'anthropic', apiKey: '' })
    }
  })

  it('drops fields it does not know', () => {
    localStorage.setItem(KEY, JSON.stringify({ provider: 'openai', apiKey: 'k', extra: 1 }))
    expect(loadSettings()).toEqual({ provider: 'openai', apiKey: 'k' })
  })

  it('works when storage is blocked', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    expect(loadSettings()).toEqual({ provider: 'anthropic', apiKey: '' })
  })
})

describe('saveSettings and clearSettings', () => {
  it('forgets the key', () => {
    saveSettings({ provider: 'openai', apiKey: 'sk-test' })
    clearSettings()
    expect(localStorage.getItem(KEY)).toBeNull()
    expect(loadSettings()).toEqual({ provider: 'anthropic', apiKey: '' })
  })

  it('does not throw when storage is blocked', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    expect(() => saveSettings({ provider: 'openai', apiKey: 'k' })).not.toThrow()
    expect(() => clearSettings()).not.toThrow()
  })
})
