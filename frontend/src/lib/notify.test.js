import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { askToNotify, buildMessage, notifyBuildDone } from './notify.js'

// The wording here must match the server's Web Push (build_message in
// backend/api/push.py, tested in backend/tests/test_push.py): a device that
// gets both shows one notification, and either one may be the one it keeps.

function setVisibility(state) {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })
}

// A Notification that can be constructed (the fallback without a service
// worker) and carries a permission like the browser's.
function stubNotification(permission) {
  const shown = []
  function FakeNotification(title, options) {
    shown.push({ title, options })
  }
  FakeNotification.permission = permission
  FakeNotification.requestPermission = vi.fn().mockResolvedValue('granted')
  vi.stubGlobal('Notification', FakeNotification)
  return { shown, Notification: FakeNotification }
}

function stubServiceWorker(registration) {
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: { getRegistration: vi.fn().mockResolvedValue(registration) },
  })
}

beforeEach(() => {
  setVisibility('hidden')
})

afterEach(() => {
  vi.unstubAllGlobals()
  delete navigator.serviceWorker
  delete document.visibilityState
})

describe('buildMessage', () => {
  it('says the app is live with the share of tests passed, like the server', () => {
    expect(buildMessage({ status: 'succeeded', confidence: 92, deploy_url: 'https://a.vercel.app' })).toEqual({
      title: 'Your app is live',
      body: 'Tests passed: 92%. Tap to open it.',
      url: 'https://a.vercel.app',
    })
  })

  it('shows a whole percent as the server does, and keeps a decimal one', () => {
    // The API sends confidence as a float such as 100.0, which JSON reads as 100.
    expect(buildMessage({ status: 'succeeded', confidence: JSON.parse('100.0') }).body).toBe(
      'Tests passed: 100%. Tap to open it.',
    )
    expect(buildMessage({ status: 'succeeded', confidence: 87.5 }).body).toBe('Tests passed: 87.5%. Tap to open it.')
  })

  it('still says the share when no test passed', () => {
    expect(buildMessage({ status: 'succeeded', confidence: 0 }).body).toBe('Tests passed: 0%. Tap to open it.')
  })

  it('leaves the tests out of an untested app, and opens Vyskar without a live address', () => {
    expect(buildMessage({ status: 'succeeded', confidence: null, deploy_url: '' })).toEqual({
      title: 'Your app is live',
      body: 'Tap to open it.',
      url: '/',
    })
  })

  it('says a failed or refused build stopped', () => {
    const stopped = { title: 'Your build stopped', body: 'Tap to see what happened.', url: '/' }
    expect(buildMessage({ status: 'failed' })).toEqual(stopped)
    expect(buildMessage({ status: 'rejected' })).toEqual(stopped)
  })

  it('says nothing for a cancelled, running or missing job', () => {
    expect(buildMessage({ status: 'cancelled' })).toBeNull()
    expect(buildMessage({ status: 'running' })).toBeNull()
    expect(buildMessage(null)).toBeNull()
  })
})

describe('notifyBuildDone', () => {
  const job = { job_id: 'job-1', status: 'succeeded', confidence: 100, deploy_url: 'https://a.vercel.app' }

  it('shows it through the service worker, tagged with the job id', async () => {
    stubNotification('granted')
    const registration = { showNotification: vi.fn().mockResolvedValue() }
    stubServiceWorker(registration)

    await notifyBuildDone(job)

    expect(registration.showNotification).toHaveBeenCalledOnce()
    const [title, options] = registration.showNotification.mock.calls[0]
    expect(title).toBe('Your app is live')
    expect(options).toMatchObject({
      body: 'Tests passed: 100%. Tap to open it.',
      tag: 'job-1',
      data: { url: 'https://a.vercel.app' },
    })
  })

  it('falls back to a plain Notification without a service worker', async () => {
    const { shown } = stubNotification('granted')
    stubServiceWorker(undefined)

    await notifyBuildDone(job)

    expect(shown).toHaveLength(1)
    expect(shown[0].title).toBe('Your app is live')
    expect(shown[0].options.tag).toBe('job-1')
  })

  it('stays quiet while Vyskar is on screen', async () => {
    const { shown } = stubNotification('granted')
    const registration = { showNotification: vi.fn() }
    stubServiceWorker(registration)
    setVisibility('visible')

    await notifyBuildDone(job)

    expect(registration.showNotification).not.toHaveBeenCalled()
    expect(shown).toHaveLength(0)
  })

  it('stays quiet without permission', async () => {
    const { shown } = stubNotification('denied')
    const registration = { showNotification: vi.fn() }
    stubServiceWorker(registration)

    await notifyBuildDone(job)

    expect(registration.showNotification).not.toHaveBeenCalled()
    expect(shown).toHaveLength(0)
  })

  it('stays quiet for a cancelled build', async () => {
    stubNotification('granted')
    const registration = { showNotification: vi.fn() }
    stubServiceWorker(registration)

    await notifyBuildDone({ job_id: 'job-1', status: 'cancelled' })

    expect(registration.showNotification).not.toHaveBeenCalled()
  })

  it('swallows a failed notification instead of throwing', async () => {
    stubNotification('granted')
    stubServiceWorker({ showNotification: vi.fn().mockRejectedValue(new Error('blocked')) })

    await expect(notifyBuildDone(job)).resolves.toBeUndefined()
  })
})

describe('askToNotify', () => {
  it('asks once while the browser has not been asked', async () => {
    const { Notification } = stubNotification('default')

    await askToNotify()

    expect(Notification.requestPermission).toHaveBeenCalledOnce()
  })

  it('does not ask again after an answer', async () => {
    const { Notification } = stubNotification('denied')

    await askToNotify()

    expect(Notification.requestPermission).not.toHaveBeenCalled()
  })

  it('does nothing in a browser without notifications', async () => {
    vi.stubGlobal('Notification', undefined)
    delete window.Notification

    await expect(askToNotify()).resolves.toBeUndefined()
  })
})
