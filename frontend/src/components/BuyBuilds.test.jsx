import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../lib/api.js', () => ({
  createOrder: vi.fn(),
  restoreBuilds: vi.fn(),
  verifyPayment: vi.fn(),
}))
vi.mock('../lib/razorpay.js', () => ({ pay: vi.fn() }))

import { restoreBuilds } from '../lib/api.js'
import BuyBuilds from './BuyBuilds.jsx'

const credits = { builds_left: 0, packs: [{ id: 'p5', builds: 5, price_inr: 499 }] }

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

function openRestore() {
  fireEvent.click(screen.getByRole('button', { name: /Restore them with your payment ID/ }))
  fireEvent.change(screen.getByLabelText('Payment ID'), { target: { value: ' pay_abc123 ' } })
}

describe('BuyBuilds restore', () => {
  it('says it is restoring and sends one request however often Restore is tapped', async () => {
    let finish
    restoreBuilds.mockReturnValue(new Promise((resolve) => (finish = resolve)))
    const onBought = vi.fn()
    render(<BuyBuilds credits={credits} onBought={onBought} />)
    openRestore()
    fireEvent.click(screen.getByRole('button', { name: 'Restore' }))

    const waiting = screen.getByRole('button', { name: 'Restoring...' })
    expect(waiting.disabled).toBe(true)
    expect(screen.getByRole('button', { name: /^Buy\s*5 builds/ }).disabled).toBe(true)
    fireEvent.click(waiting)
    fireEvent.submit(waiting.closest('form'))
    expect(restoreBuilds).toHaveBeenCalledTimes(1)
    expect(restoreBuilds).toHaveBeenCalledWith('pay_abc123')

    await act(async () => finish({ builds_left: 5 }))
    expect(onBought).toHaveBeenCalledWith(5)
    expect(screen.getByRole('button', { name: /^Buy\s*5 builds/ }).disabled).toBe(false)
  })

  it('lets the person try again after a refused payment ID', async () => {
    restoreBuilds.mockRejectedValue(new Error('No builds found for that payment ID. Check your Razorpay receipt.'))
    render(<BuyBuilds credits={credits} onBought={vi.fn()} />)
    openRestore()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Restore' }))
    })
    expect(screen.getByRole('alert').textContent).toMatch(/No builds found/)
    expect(screen.getByRole('button', { name: 'Restore' }).disabled).toBe(false)
  })
})
