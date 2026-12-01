import { afterEach, describe, expect, it, vi } from 'vitest'

import { activeRegistration } from './serviceWorker.js'

function stubContainer({ registration, ready = new Promise(() => {}) }) {
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: { getRegistration: vi.fn().mockResolvedValue(registration), ready },
  })
}

afterEach(() => {
  vi.useRealTimers()
  delete navigator.serviceWorker
})

describe('activeRegistration', () => {
  it('gives null without service worker support', async () => {
    expect(await activeRegistration()).toBeNull()
  })

  it('gives null when no worker was registered', async () => {
    stubContainer({ registration: undefined })
    expect(await activeRegistration()).toBeNull()
  })

  it('gives an active registration at once', async () => {
    const registration = { active: {} }
    stubContainer({ registration })
    expect(await activeRegistration()).toBe(registration)
  })

  it('waits for a worker that is still installing, as on a first visit', async () => {
    const installing = { active: null, installing: {} }
    const activated = { active: {} }
    stubContainer({ registration: installing, ready: Promise.resolve(activated) })
    expect(await activeRegistration()).toBe(activated)
  })

  it('gives up when the worker is not active in time', async () => {
    vi.useFakeTimers()
    stubContainer({ registration: { active: null, installing: {} } })
    const result = activeRegistration(5000)
    await vi.advanceTimersByTimeAsync(5000)
    expect(await result).toBeNull()
  })

  it('does not wait when asked not to', async () => {
    stubContainer({ registration: { active: null, installing: {} }, ready: Promise.resolve({ active: {} }) })
    expect(await activeRegistration(0)).toBeNull()
  })
})
