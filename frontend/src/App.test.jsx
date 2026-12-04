import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./lib/api.js', () => ({
  getTrial: vi.fn(),
  getCredits: vi.fn(),
  getVoice: vi.fn(),
  getQuestions: vi.fn(),
  startBuild: vi.fn(),
}))
vi.mock('./lib/notify.js', () => ({ askToNotify: vi.fn(), notifyBuildDone: vi.fn() }))
vi.mock('./lib/push.js', () => ({ watchBuild: vi.fn() }))
vi.mock('./components/JobView.jsx', () => ({ default: () => null }))

import { getCredits, getQuestions, getTrial, getVoice, startBuild } from './lib/api.js'
import App from './App.jsx'

const QUESTION = { question: 'Who uses it?', options: ['Just me', 'My team'] }

beforeEach(() => {
  // A desktop width, so the text box shows instead of the mic.
  window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} })
  Element.prototype.scrollIntoView = () => {}
  localStorage.clear()
  getTrial.mockResolvedValue({ enabled: true, builds_left: 3, own_keys: true })
  getCredits.mockResolvedValue({ enabled: false, builds_left: 0, packs: [] })
  getVoice.mockResolvedValue({ enabled: false })
  startBuild.mockResolvedValue({ job_id: 'job1', edit_key: 'k' })
})

afterEach(() => {
  cleanup()
})

async function renderApp() {
  render(<App />)
  // Free builds are known once the button says so.
  await screen.findByText(/Free build, no AI key needed/)
}

function typePrompt(text) {
  fireEvent.change(screen.getByLabelText('Describe your app'), { target: { value: text } })
}

const buildButton = () => screen.getByRole('button', { name: 'Build my app' })

describe('questions before building', () => {
  it('puts the questions away when the request is edited, and asks again about the new one', async () => {
    getQuestions.mockResolvedValue([QUESTION])
    await renderApp()
    typePrompt('A habit tracker')
    fireEvent.click(buildButton())
    await screen.findByText('Who uses it?')
    expect(buildButton().disabled).toBe(true)

    typePrompt('A habit tracker with streaks')
    expect(screen.queryByText('Who uses it?')).toBeNull()
    expect(buildButton().disabled).toBe(false)

    fireEvent.click(buildButton())
    await screen.findByText('Who uses it?')
    expect(getQuestions).toHaveBeenLastCalledWith(
      expect.objectContaining({ prompt: 'A habit tracker with streaks' }),
    )
    expect(startBuild).not.toHaveBeenCalled()
  })

  it('drops questions that arrive after the request was edited', async () => {
    let answer
    getQuestions.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
    await renderApp()
    typePrompt('A habit tracker')
    fireEvent.click(buildButton())
    await screen.findByText(/Reading your idea/)

    typePrompt('A recipe box')
    expect(screen.queryByText(/Reading your idea/)).toBeNull()
    await act(async () => answer([QUESTION]))

    expect(screen.queryByText('Who uses it?')).toBeNull()
    expect(startBuild).not.toHaveBeenCalled()
    expect(buildButton().disabled).toBe(false)
  })

  it('still builds with the answers when the request is left alone', async () => {
    getQuestions.mockResolvedValue([QUESTION])
    await renderApp()
    typePrompt('A habit tracker')
    fireEvent.click(buildButton())
    fireEvent.click(await screen.findByRole('button', { name: 'My team' }))
    fireEvent.click(screen.getByRole('button', { name: 'Build it' }))

    await waitFor(() => expect(startBuild).toHaveBeenCalledTimes(1))
    expect(startBuild).toHaveBeenCalledWith(
      expect.objectContaining({
        prompt: 'A habit tracker',
        answers: [{ question: 'Who uses it?', answer: 'My team' }],
      }),
    )
  })
})
