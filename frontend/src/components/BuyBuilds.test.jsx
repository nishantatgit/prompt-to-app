import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../lib/api.js', () => ({
  createOrder: vi.fn(),
  restoreBuilds: vi.fn(),
  verifyPayment: vi.fn(),
}))
vi.mock('../lib/razorpay.js', () => ({ pay: vi.fn() }))

import { createOrder, verifyPayment } from '../lib/api.js'
import { pay } from '../lib/razorpay.js'
import BuyBuilds from './BuyBuilds.jsx'

const credits = { builds_left: 0, packs: [{ id: 'p5', builds: 5, price_inr: 249 }] }

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('BuyBuilds', () => {
  it('keeps the payment ID out of session recordings, since it moves the builds to any browser', async () => {
    createOrder.mockResolvedValue({ key_id: 'rzp_test', order_id: 'order_1', amount: 24900 })
    pay.mockResolvedValue({ razorpay_payment_id: 'pay_Secret123' })
    verifyPayment.mockResolvedValue({ builds_left: 5, payment_id: 'pay_Secret123' })
    render(<BuyBuilds credits={credits} onBought={() => {}} />)
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /5 builds/ }))
    })
    const id = screen.getByText('pay_Secret123')
    expect(id.closest('[data-clarity-mask="True"]')).not.toBeNull()
  })

  it('marks the restore field as masked too', () => {
    render(<BuyBuilds credits={credits} onBought={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: /Restore them with your payment ID/ }))
    expect(screen.getByLabelText('Payment ID').getAttribute('data-clarity-mask')).toBe('True')
  })
})
