import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../lib/api.js', () => ({
  getJob: vi.fn(),
  cancelJob: vi.fn(),
  screenshotUrl: () => '',
}))

import { cancelJob, getJob } from '../lib/api.js'
import JobView from './JobView.jsx'

// JobView polls every 2 seconds.
const RUNNING = {
  job_id: 'abc',
  status: 'running',
  stage: 'building',
  activity: [],
  timings: { stages: {}, total_seconds: 5 },
}

function unreachable() {
  return Object.assign(new Error("Can't reach Vyskar right now."), { unreachable: true })
}

async function nextPoll() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2000)
  })
}

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.resetAllMocks()
})

describe('JobView polling', () => {
  it('keeps the steps on screen while Vyskar cannot be reached, then catches up', async () => {
    vi.useFakeTimers()
    getJob.mockResolvedValueOnce(RUNNING).mockRejectedValueOnce(unreachable()).mockResolvedValue(RUNNING)
    render(<JobView jobId="abc" />)
    await act(async () => {})
    expect(screen.getByRole('button', { name: 'Cancel build' })).toBeTruthy()

    await nextPoll()
    expect(screen.getAllByText(/Your build keeps going/).length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: 'Cancel build' })).toBeTruthy()

    await nextPoll()
    expect(screen.queryAllByText(/Your build keeps going/)).toHaveLength(0)
  })

  it('still shows a real error in place of the steps', async () => {
    vi.useFakeTimers()
    getJob.mockResolvedValueOnce(RUNNING).mockRejectedValueOnce(new Error('Too many requests.'))
    render(<JobView jobId="abc" />)
    await act(async () => {})
    await nextPoll()
    expect(screen.getAllByText('Too many requests.').length).toBeGreaterThan(0)
    expect(screen.queryByRole('button', { name: 'Cancel build' })).toBeNull()
  })
})

describe('JobView cancelled', () => {
  it('says when a bought build was given back', async () => {
    getJob.mockResolvedValue({ ...RUNNING, status: 'cancelled', credit_refunded: true })
    render(<JobView jobId="abc" />)
    expect(await screen.findByText(/your bought build was given back/)).toBeTruthy()
  })

  it('says nothing about a refund otherwise', async () => {
    getJob.mockResolvedValue({ ...RUNNING, status: 'cancelled', credit_refunded: false })
    render(<JobView jobId="abc" />)
    await screen.findAllByText('Build cancelled.')
    expect(screen.queryByText(/given back/)).toBeNull()
  })
})

describe('JobView cancel', () => {
  const CANCELLED = { ...RUNNING, status: 'cancelled', credit_refunded: true }

  it('stops polling once cancelled, so it ends once and stays cancelled', async () => {
    vi.useFakeTimers()
    getJob.mockResolvedValue(RUNNING)
    cancelJob.mockResolvedValue(CANCELLED)
    const onDone = vi.fn()
    render(<JobView jobId="abc" onDone={onDone} />)
    await act(async () => {})

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Cancel build' }))
    })
    expect(onDone).toHaveBeenCalledTimes(1)
    expect(onDone).toHaveBeenCalledWith(CANCELLED)
    const polls = getJob.mock.calls.length

    await nextPoll()
    await nextPoll()
    expect(getJob.mock.calls.length).toBe(polls)
    expect(onDone).toHaveBeenCalledTimes(1)
    expect(screen.getAllByText('Build cancelled.').length).toBeGreaterThan(0)
  })

  it('keeps the cancelled build when a poll sent before Cancel answers after it', async () => {
    vi.useFakeTimers()
    let answerPoll
    getJob.mockResolvedValueOnce(RUNNING).mockImplementationOnce(
      () => new Promise((resolve) => (answerPoll = resolve)),
    )
    cancelJob.mockResolvedValue(CANCELLED)
    const onDone = vi.fn()
    render(<JobView jobId="abc" onDone={onDone} />)
    await act(async () => {})
    await nextPoll() // the second poll is now waiting for its answer

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Cancel build' }))
    })
    await act(async () => answerPoll(RUNNING))

    expect(screen.getAllByText('Build cancelled.').length).toBeGreaterThan(0)
    expect(screen.queryByRole('button', { name: /Cancel/ })).toBeNull()
    expect(onDone).toHaveBeenCalledTimes(1)
  })
})
