import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import BuildAnimation from './BuildAnimation.jsx'

// How blurred the photo is, in pixels: 7 when not developed at all, 0 when
// fully developed. Every other look follows the same development value.
function blur(container) {
  return parseFloat(container.querySelector('figure').style.getPropertyValue('--blur'))
}

// The blur a development value d gives, as BuildAnimation computes it.
const blurAt = (d) => (1 - d) * 7

function caption(container) {
  return container.querySelector('figcaption').textContent
}

const SHOT = 'https://api.example.com/api/jobs/abc/screenshot'

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('BuildAnimation: the live photo', () => {
  it('keeps the real photo hidden while the build is still running', () => {
    const { container } = render(<BuildAnimation stage={6} shot={SHOT} />)
    expect(container.querySelector('img')).toBeNull()
    expect(caption(container)).toContain('Testing it like a real user would')
  })

  it('fades the real photo in only once it has loaded', () => {
    const { container } = render(<BuildAnimation stage={7} done shot={SHOT} />)
    const img = container.querySelector('img')
    expect(img.getAttribute('src')).toBe(SHOT)
    expect(img.className).not.toContain('dev-shot-in')
    fireEvent.load(img)
    expect(img.className).toContain('dev-shot-in')
    expect(caption(container)).toBe('Your app is live')
  })

  it('ends on the drawing when the photo fails to load', () => {
    const { container } = render(<BuildAnimation stage={7} done shot={SHOT} />)
    fireEvent.error(container.querySelector('img'))
    expect(container.querySelector('img')).toBeNull()
    // The drawn app is still there, fully developed.
    expect(container.querySelector('.dev-app')).not.toBeNull()
    expect(blur(container)).toBe(0)
    expect(caption(container)).toBe('Your app is live')
  })

  it('ends on the drawing when there is no photo', () => {
    const { container } = render(<BuildAnimation stage={7} done />)
    expect(container.querySelector('img')).toBeNull()
    expect(blur(container)).toBe(0)
  })

  it('tries a new photo after a failed one', () => {
    const { container, rerender } = render(<BuildAnimation stage={7} done shot={SHOT} />)
    fireEvent.error(container.querySelector('img'))
    rerender(<BuildAnimation stage={7} done shot={`${SHOT}?again`} />)
    expect(container.querySelector('img').getAttribute('src')).toBe(`${SHOT}?again`)
  })
})

describe('BuildAnimation: developing', () => {
  it('starts each stage at its level and creeps toward the next without reaching it', () => {
    const { container } = render(<BuildAnimation stage={0} />)
    expect(blur(container)).toBeCloseTo(blurAt(0.06))

    act(() => vi.advanceTimersByTime(20000))
    const halfway = blur(container)
    expect(halfway).toBeLessThan(blurAt(0.06))
    expect(halfway).toBeGreaterThan(blurAt(0.16))

    // Long after: most of the way there, but never the next stage's level.
    act(() => vi.advanceTimersByTime(10 * 60 * 1000))
    expect(blur(container)).toBeCloseTo(blurAt(0.06 + (0.16 - 0.06) * 0.8))
    expect(blur(container)).toBeGreaterThan(blurAt(0.16))
  })

  it('starts the creep again from the new level when the stage moves on', () => {
    const { container, rerender } = render(<BuildAnimation stage={0} />)
    act(() => vi.advanceTimersByTime(30000))
    rerender(<BuildAnimation stage={4} />)
    expect(blur(container)).toBeCloseTo(blurAt(0.52))
    expect(caption(container)).toContain('Building it')
  })

  it('is fully developed the moment the build succeeds', () => {
    const { container, rerender } = render(<BuildAnimation stage={7} />)
    expect(blur(container)).toBeGreaterThan(0)
    rerender(<BuildAnimation stage={7} done />)
    expect(blur(container)).toBe(0)
    expect(container.querySelector('figure').className).toContain('dev-done')
  })

  it('stops counting once the build is done', () => {
    const { container } = render(<BuildAnimation stage={7} done />)
    expect(vi.getTimerCount()).toBe(0)
    expect(blur(container)).toBe(0)
  })
})
