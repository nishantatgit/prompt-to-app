import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../lib/api.js', () => ({
  sendFeedback: vi.fn(),
  joinWaitlist: vi.fn(),
}))

import { joinWaitlist, sendFeedback } from '../lib/api.js'
import BuildsPanel from './BuildsPanel.jsx'
import Confirmation from './Confirmation.jsx'
import FeedbackForm from './FeedbackForm.jsx'

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('Confirmation', () => {
  it('is announced and takes focus when it appears', () => {
    render(<Confirmation className="text-accent">Done.</Confirmation>)
    const status = screen.getByRole('status')
    expect(status.textContent).toBe('Done.')
    expect(document.activeElement).toBe(status)
    expect(status.className).toContain('text-accent')
  })

  it('moves focus off the feedback form once it is sent, onto the thanks', async () => {
    sendFeedback.mockResolvedValue({ ok: true, bonus_builds: 2 })
    render(<FeedbackForm jobId="abc" />)
    fireEvent.click(screen.getByRole('button', { name: 'Good' }))
    const send = screen.getByRole('button', { name: 'Send feedback' })
    send.focus()
    await act(async () => {
      fireEvent.click(send)
    })
    const status = screen.getByRole('status')
    expect(status.textContent).toBe("Thank you! You've got 2 more free builds.")
    expect(document.activeElement).toBe(status)
  })

  it('announces joining the waitlist in place of the form', async () => {
    joinWaitlist.mockResolvedValue({ ok: true })
    render(
      <BuildsPanel
        trial={{ builds_left: 0, bonus_available: false }}
        credits={{ enabled: false, packs: [], builds_left: 0 }}
        bonusBuilds={0}
      />,
    )
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'me@example.com' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Tell me' }))
    })
    expect(joinWaitlist).toHaveBeenCalledWith('me@example.com')
    const status = screen.getByRole('status')
    expect(status.textContent).toBe("You're on the list. We'll email you first.")
    expect(document.activeElement).toBe(status)
  })
})
