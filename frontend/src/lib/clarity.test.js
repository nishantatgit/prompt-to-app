import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { loadClarity } from './clarity'

function clarityScripts() {
  return [...document.head.querySelectorAll('script')].filter((s) => s.src.includes('clarity.ms'))
}

beforeEach(() => {
  vi.stubEnv('PROD', true)
})

afterEach(() => {
  vi.unstubAllEnvs()
  delete window.clarity
  clarityScripts().forEach((s) => s.remove())
  window.history.replaceState(null, '', '/')
})

describe('loadClarity', () => {
  it('adds the Clarity script for the project in a production build', () => {
    loadClarity('abc123')
    const scripts = clarityScripts()
    expect(scripts).toHaveLength(1)
    expect(scripts[0].src).toBe('https://www.clarity.ms/tag/abc123')
    expect(scripts[0].async).toBe(true)
  })

  it('queues calls made before the script arrives', () => {
    loadClarity('abc123')
    window.clarity('set', 'page', 'home')
    expect(window.clarity.q).toEqual([['set', 'page', 'home']])
  })

  it('loads once, however often it is called', () => {
    loadClarity('abc123')
    loadClarity('abc123')
    expect(clarityScripts()).toHaveLength(1)
  })

  it('escapes the project id in the script address', () => {
    loadClarity('a/b?c')
    expect(clarityScripts()[0].src).toBe('https://www.clarity.ms/tag/a%2Fb%3Fc')
  })

  it('does nothing in development', () => {
    vi.stubEnv('PROD', false)
    loadClarity('abc123')
    expect(clarityScripts()).toHaveLength(0)
    expect(window.clarity).toBeUndefined()
  })

  it('does nothing without a project id', () => {
    loadClarity('')
    expect(clarityScripts()).toHaveLength(0)
    expect(window.clarity).toBeUndefined()
  })

  it('never records the admin page, with or without a trailing slash', () => {
    for (const path of ['/admin', '/admin/']) {
      window.history.replaceState(null, '', path)
      loadClarity('abc123')
      expect(clarityScripts()).toHaveLength(0)
      expect(window.clarity).toBeUndefined()
    }
  })

  it('still records pages that only start with admin', () => {
    window.history.replaceState(null, '', '/administrator')
    loadClarity('abc123')
    expect(clarityScripts()).toHaveLength(1)
  })
})
