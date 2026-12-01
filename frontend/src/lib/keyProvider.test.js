import { describe, expect, it } from 'vitest'
import { providerOfKey } from './keyProvider.js'

describe('providerOfKey', () => {
  it('knows an Anthropic key', () => {
    expect(providerOfKey('sk-ant-api03-abc')).toBe('anthropic')
    expect(providerOfKey('  sk-ant-api03-abc\n')).toBe('anthropic')
  })

  it('knows OpenAI keys, old and new', () => {
    expect(providerOfKey('sk-proj-abc')).toBe('openai')
    expect(providerOfKey('sk-svcacct-abc')).toBe('openai')
    expect(providerOfKey('sk-abc123')).toBe('openai')
  })

  it('waits while a key could still become an Anthropic one', () => {
    for (const typed of ['sk-', 'sk-a', 'sk-an', 'sk-ant']) expect(providerOfKey(typed)).toBeNull()
  })

  it('says nothing about anything else', () => {
    expect(providerOfKey('')).toBeNull()
    expect(providerOfKey(undefined)).toBeNull()
    expect(providerOfKey('sk')).toBeNull()
    expect(providerOfKey('xai-abc')).toBeNull()
    expect(providerOfKey('abc-sk-ant-')).toBeNull()
  })
})
