import { afterEach, describe, expect, it, vi } from 'vitest'

import { getJob, JOB_TIMEOUT_MS } from './api.js'
import { UNREACHABLE } from './errors.js'

// A fetch that never answers until its signal is aborted, like a request
// left hanging when a phone changes networks.
function hangingFetch() {
  return vi.fn(
    (_url, { signal } = {}) =>
      new Promise((_resolve, reject) => {
        signal?.addEventListener('abort', () =>
          reject(Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' })),
        )
      }),
  )
}

function answer(body, status = 200) {
  return { ok: status < 400, status, json: () => Promise.resolve(body) }
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('getJob', () => {
  // Each test that waits on the timeout settles within it, or fails here.
  vi.setConfig({ testTimeout: 2000 })

  it('returns the build when the server answers', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(answer({ status: 'running' })))
    await expect(getJob('abc')).resolves.toEqual({ status: 'running' })
    expect(fetch.mock.calls[0][0]).toBe('/api/jobs/abc')
  })

  it('gives up on a request that hangs, as unreachable so polling goes on', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('fetch', hangingFetch())
    const result = getJob('abc').catch((error) => error)
    await vi.advanceTimersByTimeAsync(JOB_TIMEOUT_MS)
    const error = await result
    expect(error.message).toBe(UNREACHABLE)
    expect(error.unreachable).toBe(true)
  })

  it('does not give up before the time is up', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('fetch', hangingFetch())
    let settled = false
    getJob('abc')
      .catch(() => {})
      .finally(() => (settled = true))
    await vi.advanceTimersByTimeAsync(JOB_TIMEOUT_MS - 1)
    expect(settled).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(settled).toBe(true)
  })

  it('treats an answer cut off mid-read as unreachable, not an empty build', async () => {
    vi.useFakeTimers()
    vi.stubGlobal(
      'fetch',
      vi.fn((_url, { signal } = {}) =>
        Promise.resolve({
          ok: true,
          status: 200,
          json: () =>
            new Promise((_resolve, reject) => {
              signal?.addEventListener('abort', () => reject(new Error('aborted')))
            }),
        }),
      ),
    )
    const result = getJob('abc').catch((error) => error)
    await vi.advanceTimersByTimeAsync(JOB_TIMEOUT_MS)
    const error = await result
    expect(error.unreachable).toBe(true)
  })

  it('keeps the server\'s own error for a lost build', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(answer({ detail: 'job not found' }, 404)))
    const error = await getJob('abc').catch((e) => e)
    expect(error.message).toBe('job not found')
    expect(error.unreachable).toBeUndefined()
  })
})
