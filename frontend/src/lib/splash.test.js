import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { hideSplash } from './splash'

let splash

beforeEach(() => {
  vi.useFakeTimers()
  splash = document.createElement('div')
  splash.id = 'splash'
  document.body.appendChild(splash)
})

afterEach(() => {
  vi.useRealTimers()
  document.getElementById('splash')?.remove()
})

describe('hideSplash', () => {
  it('waits until the splash has been up for 600ms before fading it', () => {
    vi.spyOn(performance, 'now').mockReturnValue(200)
    hideSplash()
    vi.advanceTimersByTime(399)
    expect(splash.classList.contains('splash-hide')).toBe(false)
    vi.advanceTimersByTime(1)
    expect(splash.classList.contains('splash-hide')).toBe(true)
  })

  it('fades at once when the app took longer than that to draw', () => {
    vi.spyOn(performance, 'now').mockReturnValue(1500)
    hideSplash()
    vi.advanceTimersByTime(0)
    expect(splash.classList.contains('splash-hide')).toBe(true)
  })

  it('removes the splash once the fade is over', () => {
    vi.spyOn(performance, 'now').mockReturnValue(1500)
    hideSplash()
    vi.advanceTimersByTime(249)
    expect(document.getElementById('splash')).not.toBeNull()
    vi.advanceTimersByTime(1)
    expect(document.getElementById('splash')).toBeNull()
  })

  it('does nothing when there is no splash', () => {
    splash.remove()
    expect(() => {
      hideSplash()
      vi.runAllTimers()
    }).not.toThrow()
  })
})
