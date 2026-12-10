import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./lib/api.js', () => ({
  getTrial: vi.fn(),
  getCredits: vi.fn(),
  getVoice: vi.fn(),
  getQuestions: vi.fn(),
  startBuild: vi.fn(),
}))
vi.mock('./lib/push.js', () => ({ watchBuild: vi.fn() }))

import { getCredits, getTrial, getVoice } from './lib/api.js'
import App from './App.jsx'

const FREE = { enabled: true, builds_left: 3, own_keys: false }
const NO_CREDITS = { enabled: false, builds_left: 0, packs: [] }

function unreachable() {
  return Object.assign(new Error("Can't reach Vyskar right now. Check your connection and try again."), {
    unreachable: true,
  })
}

// Lets the page's requests settle and any timers up to `ms` run.
async function settle(ms = 0) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

function dialog() {
  return document.querySelector('dialog')
}

beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
  // A desktop width, so the page shows the text box and its Build button.
  window.matchMedia = vi.fn(() => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
  // jsdom has no showModal.
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  HTMLDialogElement.prototype.close = function () {
    this.open = false
  }
  getVoice.mockResolvedValue({ enabled: false })
  getCredits.mockResolvedValue(NO_CREDITS)
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('App first load', () => {
  it('offers the free builds when the counts arrive', async () => {
    getTrial.mockResolvedValue(FREE)
    render(<App />)
    await settle()
    expect(dialog().open).toBe(false)
    expect(screen.getByText('Free build, no AI key needed: 3 left.')).toBeTruthy()
  })

  it('opens the builds window when there is no way to build', async () => {
    getTrial.mockResolvedValue({ enabled: true, builds_left: 0, own_keys: false })
    render(<App />)
    await settle()
    expect(dialog().open).toBe(true)
  })

  it('does not ask for an AI key while Vyskar cannot be reached, and keeps trying', async () => {
    getTrial.mockRejectedValueOnce(unreachable()).mockResolvedValue(FREE)
    render(<App />)
    await settle()
    expect(dialog().open).toBe(false)
    expect(screen.getByText("Can't reach Vyskar right now. Trying again...")).toBeTruthy()

    await settle(5000)
    expect(getTrial).toHaveBeenCalledTimes(2)
    expect(screen.getByText('Free build, no AI key needed: 3 left.')).toBeTruthy()
    expect(dialog().open).toBe(false)
  })

  it('waits longer between tries while Vyskar stays away', async () => {
    getTrial.mockRejectedValue(unreachable())
    render(<App />)
    await settle()
    await settle(5000)
    expect(getTrial).toHaveBeenCalledTimes(2)
    await settle(5000)
    expect(getTrial).toHaveBeenCalledTimes(2) // next try is 10 seconds after the last
    await settle(5000)
    expect(getTrial).toHaveBeenCalledTimes(3)
  })

  it('asks again at once when the browser comes back online', async () => {
    getTrial.mockRejectedValueOnce(unreachable()).mockResolvedValue(FREE)
    render(<App />)
    await settle()
    act(() => window.dispatchEvent(new Event('online')))
    await settle()
    expect(getTrial).toHaveBeenCalledTimes(2)
    expect(screen.getByText('Free build, no AI key needed: 3 left.')).toBeTruthy()
  })

  it('says why on a Build tap while away, instead of opening the key window', async () => {
    getTrial.mockRejectedValueOnce(unreachable()).mockResolvedValue(FREE)
    render(<App />)
    await settle()
    fireEvent.change(screen.getByLabelText('Describe your app'), { target: { value: 'A to-do list' } })
    fireEvent.click(screen.getByRole('button', { name: 'Build my app' }))
    expect(dialog().open).toBe(false)
    expect(screen.getByRole('alert').textContent).toContain("Can't reach Vyskar right now.")

    // The tap asked again; once the counts arrive the message goes away.
    await settle()
    expect(getTrial).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByText('Free build, no AI key needed: 3 left.')).toBeTruthy()
  })

  it('stops asking once the page is closed', async () => {
    getTrial.mockRejectedValue(unreachable())
    const { unmount } = render(<App />)
    await settle()
    unmount()
    await settle(120000)
    expect(getTrial).toHaveBeenCalledTimes(1)
  })
})
