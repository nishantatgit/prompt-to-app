import { beforeEach, describe, expect, it, vi } from 'vitest'
import { pay } from './razorpay.js'

// A stand-in for Razorpay Standard Checkout: the test drives the window by
// calling the handlers the page gave it.
let checkout

function FakeRazorpay(options) {
  const listeners = {}
  checkout = {
    options,
    open: vi.fn(),
    on: (name, fn) => {
      listeners[name] = fn
    },
    fail: (description) => listeners['payment.failed']?.({ error: { description } }),
    succeed: (proof) => options.handler(proof),
    close: () => options.modal.ondismiss(),
  }
  return checkout
}

const ORDER = { keyId: 'rzp_test_1', orderId: 'order_1', amount: 9900, description: '10 app builds' }
const PROOF = { razorpay_payment_id: 'pay_1', razorpay_order_id: 'order_1', razorpay_signature: 'sig' }

// Lets the promise callbacks run so a settled promise shows it.
const tick = () => new Promise((r) => setTimeout(r, 0))

function track(promise) {
  const state = { settled: false }
  promise.then(
    (value) => Object.assign(state, { settled: true, value }),
    (error) => Object.assign(state, { settled: true, error }),
  )
  return state
}

describe('pay', () => {
  beforeEach(() => {
    window.Razorpay = FakeRazorpay
  })

  it('opens the checkout for the order', async () => {
    const paid = pay(ORDER)
    await tick()
    expect(checkout.open).toHaveBeenCalled()
    expect(checkout.options).toMatchObject({ key: 'rzp_test_1', order_id: 'order_1', amount: 9900, currency: 'INR' })
    checkout.succeed(PROOF)
    await expect(paid).resolves.toEqual(PROOF)
  })

  it('resolves null when the window is closed without paying', async () => {
    const paid = pay(ORDER)
    await tick()
    checkout.close()
    await expect(paid).resolves.toBeNull()
  })

  it('keeps waiting after a failed attempt, since Razorpay lets the buyer retry', async () => {
    const state = track(pay(ORDER))
    await tick()
    checkout.fail('Your card was declined.')
    await tick()
    expect(state.settled).toBe(false)
  })

  it('gives the proof of a retry that went through after a failed attempt', async () => {
    const paid = pay(ORDER)
    await tick()
    checkout.fail('Your card was declined.')
    checkout.succeed(PROOF)
    await expect(paid).resolves.toEqual(PROOF)
  })

  it("says why it failed when the window is closed after a failed attempt", async () => {
    const paid = pay(ORDER)
    await tick()
    checkout.fail('Your card was declined.')
    checkout.close()
    await expect(paid).rejects.toThrow('Your card was declined.')
  })

  it('gives a plain reason when Razorpay sends none', async () => {
    const paid = pay(ORDER)
    await tick()
    checkout.fail(undefined)
    checkout.close()
    await expect(paid).rejects.toThrow('The payment did not go through.')
  })
})
