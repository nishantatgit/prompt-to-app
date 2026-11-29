import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../lib/api.js', () => ({
  joinWaitlist: vi.fn(),
  sendFeedback: vi.fn(),
}))

import { joinWaitlist } from '../lib/api.js'
import BuildsPanel from './BuildsPanel.jsx'

const trial = { builds_left: 0, paused: false, bonus_available: false }
const credits = { enabled: false, packs: [] }

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

function fillEmail() {
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'a@example.com' } })
}

describe('BuildsPanel waitlist', () => {
  it('says it is adding the email and sends it once however often it is tapped', async () => {
    let finish
    joinWaitlist.mockReturnValue(new Promise((resolve) => (finish = resolve)))
    render(<BuildsPanel trial={trial} credits={credits} bonusBuilds={2} onBonus={vi.fn()} />)
    fillEmail()
    fireEvent.click(screen.getByRole('button', { name: 'Tell me' }))

    const waiting = screen.getByRole('button', { name: 'Adding...' })
    expect(waiting.disabled).toBe(true)
    fireEvent.click(waiting)
    fireEvent.submit(waiting.closest('form'))
    expect(joinWaitlist).toHaveBeenCalledTimes(1)

    await act(async () => finish({ ok: true }))
    expect(screen.getByText(/You're on the list/)).toBeTruthy()
  })

  it('lets the person try again after an error', async () => {
    joinWaitlist.mockRejectedValue(new Error("That email doesn't look right."))
    render(<BuildsPanel trial={trial} credits={credits} bonusBuilds={2} onBonus={vi.fn()} />)
    fillEmail()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Tell me' }))
    })
    expect(screen.getByRole('alert').textContent).toBe("That email doesn't look right.")
    expect(screen.getByRole('button', { name: 'Tell me' }).disabled).toBe(false)
  })
})
