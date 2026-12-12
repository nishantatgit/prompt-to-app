import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { cwd } from 'node:process'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  cancelJob,
  getJob,
  getQuestions,
  screenshotUrl,
  sendFeedback,
  startBuild,
} from './api.js'
import { SERVER_AWAY, UNREACHABLE } from './errors.js'
import { MAX_PROMPT_CHARS } from './prompt.js'

// Every call to the API goes through api.js, so how it reads failures decides
// what a person sees: a sentence they can act on, and whether polling a build
// should keep trying.

function reply(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: () => (body === undefined ? Promise.reject(new SyntaxError('no body')) : Promise.resolve(body)),
  }
}

let fetchMock

beforeEach(() => {
  fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('request errors', () => {
  it('says Vyskar cannot be reached when the request never gets there', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))
    const error = await getJob('j1').catch((e) => e)
    expect(error.message).toBe(UNREACHABLE)
    expect(error.unreachable).toBe(true)
  })

  it('marks a restarting server as unreachable so polling keeps trying', async () => {
    fetchMock.mockResolvedValue(reply(503, undefined))
    const error = await getJob('j1').catch((e) => e)
    expect(error.message).toBe(SERVER_AWAY)
    expect(error.unreachable).toBe(true)
  })

  it("gives the server's own detail, and does not mark it unreachable", async () => {
    fetchMock.mockResolvedValue(reply(404, { detail: 'Job not found' }))
    const error = await getJob('j1').catch((e) => e)
    expect(error.message).toBe('Job not found')
    expect(error.unreachable).toBeUndefined()
  })

  it('names the status when a failed reply has no readable body', async () => {
    fetchMock.mockResolvedValue(reply(500, undefined))
    await expect(getJob('j1')).rejects.toThrow('Server returned 500')
  })

  it('passes an abort through as it is', async () => {
    const abort = new DOMException('The operation was aborted.', 'AbortError')
    fetchMock.mockRejectedValue(abort)
    await expect(getJob('j1')).rejects.toBe(abort)
  })
})

describe('job paths', () => {
  it('escapes the job id in the path', async () => {
    fetchMock.mockResolvedValue(reply(200, {}))
    await getJob('a/b?c')
    await cancelJob('a/b?c')
    expect(fetchMock.mock.calls[0][0]).toBe('/api/jobs/a%2Fb%3Fc')
    expect(fetchMock.mock.calls[1][0]).toBe('/api/jobs/a%2Fb%3Fc/cancel')
    expect(fetchMock.mock.calls[1][1].method).toBe('POST')
  })
})

describe('startBuild', () => {
  it('sends empty optional fields as null and answers as a list', async () => {
    fetchMock.mockResolvedValue(reply(200, { job_id: 'j1' }))
    await startBuild({ prompt: 'A todo app', provider: 'anthropic', apiKey: '' })
    const [path, options] = fetchMock.mock.calls[0]
    expect(path).toBe('/api/build')
    expect(options.headers['Content-Type']).toBe('application/json')
    expect('X-Vyskar-Visitor' in options.headers).toBe(true)
    expect(JSON.parse(options.body)).toEqual({
      prompt: 'A todo app',
      provider: 'anthropic',
      api_key: null,
      app: null,
      edit_key: null,
      answers: [],
    })
  })

  it('refuses a reply without a job id', async () => {
    fetchMock.mockResolvedValue(reply(200, {}))
    await expect(startBuild({ prompt: 'x', provider: 'anthropic' })).rejects.toThrow(
      'The server did not return a job id.',
    )
  })
})

describe('sendFeedback', () => {
  it('sends a missing job, rating and email as null and a missing message as blank', async () => {
    fetchMock.mockResolvedValue(reply(200, {}))
    await sendFeedback({ message: undefined })
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      job_id: null,
      rating: null,
      message: '',
      email: null,
    })
  })
})

describe('getQuestions', () => {
  it('returns the questions the server asks', async () => {
    fetchMock.mockResolvedValue(reply(200, { questions: [{ id: 'q1' }] }))
    await expect(getQuestions({ prompt: 'x', provider: 'anthropic' })).resolves.toEqual([{ id: 'q1' }])
  })

  it('returns no questions for an odd reply or a failure, so the build is not held up', async () => {
    fetchMock.mockResolvedValueOnce(reply(200, { questions: 'none' }))
    await expect(getQuestions({ prompt: 'x' })).resolves.toEqual([])
    fetchMock.mockResolvedValueOnce(reply(500, { detail: 'boom' }))
    await expect(getQuestions({ prompt: 'x' })).resolves.toEqual([])
  })

  it('gives up with no questions when the server is slow', async () => {
    vi.useFakeTimers()
    fetchMock.mockImplementation(
      (_path, { signal }) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () =>
            reject(new DOMException('The operation was aborted.', 'AbortError')),
          )
        }),
    )
    const questions = getQuestions({ prompt: 'x' }, 50)
    await vi.advanceTimersByTimeAsync(50)
    await expect(questions).resolves.toEqual([])
  })
})

describe('screenshotUrl', () => {
  it("gives the live app's photo, or nothing when there is none", () => {
    expect(screenshotUrl({ screenshot_url: '/api/jobs/j1/screenshot' })).toBe('/api/jobs/j1/screenshot')
    expect(screenshotUrl({})).toBe('')
    expect(screenshotUrl(null)).toBe('')
  })
})

describe('MAX_PROMPT_CHARS', () => {
  // yarn test runs in frontend/, and CI checks out the whole repo.
  it("matches the backend's limit, so the box never takes more than the API does", () => {
    const routes = readFileSync(resolve(cwd(), '../backend/api/routes.py'), 'utf8')
    const match = routes.match(/^MAX_PROMPT_CHARS = (\d+)$/m)
    expect(match).not.toBeNull()
    expect(Number(match[1])).toBe(MAX_PROMPT_CHARS)
  })
})
