import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { loadApps } from './myApps'
import { forgetPending, loadPending, rememberPending, settlePending } from './pendingBuilds'

const KEY = 'vyskar.pending'
const DAY = 24 * 3600 * 1000

beforeEach(() => localStorage.clear())
afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

function jobs(byId) {
  return vi.fn(async (id) => {
    const job = byId[id]
    if (job instanceof Error) throw job
    return job
  })
}

function unreachable() {
  const error = new Error("Vyskar can't be reached right now.")
  error.unreachable = true
  return error
}

describe('pending builds in storage', () => {
  it('remembers a build with its edit key and prompt, newest first', () => {
    rememberPending('a', { editKey: 'key-a', prompt: 'a todo list' })
    rememberPending('b', { editKey: 'key-b', prompt: 'a quiz' })
    expect(loadPending().map((p) => [p.jobId, p.editKey, p.prompt])).toEqual([
      ['b', 'key-b', 'a quiz'],
      ['a', 'key-a', 'a todo list'],
    ])
  })

  it('forgets one build and removes the entry when none are left', () => {
    rememberPending('a', { editKey: 'k' })
    rememberPending('b', { editKey: 'k' })
    forgetPending('a')
    expect(loadPending().map((p) => p.jobId)).toEqual(['b'])
    forgetPending('b')
    expect(localStorage.getItem(KEY)).toBeNull()
  })

  it('drops builds older than the server keeps them', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-01T10:00:00Z'))
    rememberPending('old', { editKey: 'k' })
    vi.setSystemTime(new Date(Date.now() + 3 * DAY))
    expect(loadPending()).toEqual([])
  })

  it('is empty when storage holds junk or throws', () => {
    localStorage.setItem(KEY, '{not json')
    expect(loadPending()).toEqual([])
    localStorage.setItem(KEY, JSON.stringify([null, { jobId: 3 }]))
    expect(loadPending()).toEqual([])
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    expect(loadPending()).toEqual([])
  })

  it('does not throw when storage refuses to save', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full')
    })
    expect(() => rememberPending('a', { editKey: 'k' })).not.toThrow()
  })
})

describe('settlePending', () => {
  it('puts an app that went live while Vyskar was closed into Your apps with its key', async () => {
    rememberPending('a', { editKey: 'key-a', prompt: 'a todo list' })
    const getJob = jobs({
      a: { status: 'succeeded', app_name: 'todo-x1', deploy_url: 'https://todo-x1.vercel.app', editable: true },
    })
    expect(await settlePending(getJob)).toBe(true)
    expect(loadApps()).toMatchObject([
      { name: 'todo-x1', url: 'https://todo-x1.vercel.app', editKey: 'key-a', prompt: 'a todo list' },
    ])
    expect(loadPending()).toEqual([])
  })

  it('keeps no key for an app the server says cannot be changed', async () => {
    rememberPending('a', { editKey: 'key-a', prompt: 'p' })
    await settlePending(jobs({ a: { status: 'succeeded', app_name: 'todo', deploy_url: 'u', editable: false } }))
    expect(loadApps()[0].editKey).toBeFalsy()
  })

  it('drops builds that stopped without adding an app', async () => {
    rememberPending('f', { editKey: 'k' })
    rememberPending('c', { editKey: 'k' })
    const changed = await settlePending(
      jobs({ f: { status: 'failed', app_name: '' }, c: { status: 'cancelled', app_name: '' } }),
    )
    expect(changed).toBe(false)
    expect(loadApps()).toEqual([])
    expect(loadPending()).toEqual([])
  })

  it('keeps a build that is still running', async () => {
    rememberPending('r', { editKey: 'k' })
    expect(await settlePending(jobs({ r: { status: 'running', stage: 'building' } }))).toBe(false)
    expect(loadPending().map((p) => p.jobId)).toEqual(['r'])
  })

  it('keeps a build when Vyskar cannot be reached or answers with another error', async () => {
    rememberPending('u', { editKey: 'k' })
    rememberPending('e', { editKey: 'k' })
    await settlePending(jobs({ u: unreachable(), e: new Error('Something went wrong') }))
    expect(loadPending().map((p) => p.jobId).sort()).toEqual(['e', 'u'])
  })

  it('drops a build the server no longer has', async () => {
    rememberPending('gone', { editKey: 'k' })
    await settlePending(jobs({ gone: new Error('job not found') }))
    expect(loadPending()).toEqual([])
  })
})
