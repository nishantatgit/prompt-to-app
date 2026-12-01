import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../lib/api.js', () => ({
  sendFeedback: vi.fn(),
}))

import { sendFeedback } from '../lib/api.js'
import FeedbackForm from './FeedbackForm.jsx'

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('FeedbackForm', () => {
  it('shows a failed send as an alert in the error color, not the green of success', async () => {
    sendFeedback.mockRejectedValue(new Error("Thanks! That's plenty of feedback for today."))
    render(<FeedbackForm jobId="abc" />)
    fireEvent.click(screen.getByRole('button', { name: 'Not right' }))
    fireEvent.change(screen.getByLabelText('Your feedback'), { target: { value: 'The list did not save.' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Send feedback' }))
    })
    const alert = screen.getByRole('alert')
    expect(alert.textContent).toBe("Thanks! That's plenty of feedback for today.")
    expect(alert.className).toContain('text-danger')
    expect(alert.className).not.toContain('text-accent')
  })

  it('thanks the person in green when it was sent', async () => {
    sendFeedback.mockResolvedValue({ ok: true, bonus_builds: 0 })
    render(<FeedbackForm jobId="abc" />)
    fireEvent.click(screen.getByRole('button', { name: 'Good' }))
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Send feedback' }))
    })
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByText(/Thank you!/).className).toContain('text-accent')
  })

  it('promises the bonus only when the server will count the message as long enough', () => {
    render(<FeedbackForm bonus={2} withRating={false} autoOpen />)
    const box = screen.getByLabelText('Your feedback')
    // Ten emoji: 20 UTF-16 units, but only 10 characters to the server.
    fireEvent.change(box, { target: { value: '\u{1F525}'.repeat(10) } })
    expect(screen.getByText(/Write a sentence or two/)).toBeTruthy()
    fireEvent.change(box, { target: { value: '\u{1F525}'.repeat(20) } })
    expect(screen.getByText(/Sending this gets you 2 more free builds/)).toBeTruthy()
  })

  it('does not count the spaces around a message toward the bonus', () => {
    render(<FeedbackForm bonus={2} withRating={false} autoOpen />)
    fireEvent.change(screen.getByLabelText('Your feedback'), { target: { value: `   ${'a'.repeat(19)}   ` } })
    expect(screen.getByText(/Write a sentence or two/)).toBeTruthy()
  })
})
