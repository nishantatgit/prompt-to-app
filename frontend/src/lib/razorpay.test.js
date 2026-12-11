import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const ORDER = { keyId: 'rzp_test_1', orderId: 'order_1', amount: 9900, description: '10 app builds' }

// A stand-in for Razorpay's checkout: records its options and lets a test
// play the part of the person paying, closing the window, or a failed card.
function fakeRazorpay() {
  const made = []
  function Razorpay(options) {
    const handlers = {}
    const checkout = {
      options,
      handlers,
      on: (name, fn) => (handlers[name] = fn),
      open: vi.fn(),
    }
    made.push(checkout)
    return checkout
  }
  return { Razorpay, made }
}

// Answer the next <script> Vyskar adds: 'load' with or without Razorpay
// defined, or 'error'.
function answerScript(outcome, Razorpay) {
  const script = document.head.querySelector('script')
  if (outcome === 'load' && Razorpay) window.Razorpay = Razorpay
  script.dispatchEvent(new Event(outcome))
}

let pay

beforeEach(async () => {
  vi.resetModules()
  delete window.Razorpay
  document.head.innerHTML = ''
  ;({ pay } = await import('./razorpay.js'))
})

afterEach(() => {
  delete window.Razorpay
  document.head.innerHTML = ''
})

describe('pay', () => {
  it('loads the checkout script once and opens it with the order', async () => {
    const { Razorpay, made } = fakeRazorpay()
    const paying = pay(ORDER)
    const script = document.head.querySelector('script')
    expect(script.src).toBe('https://checkout.razorpay.com/v1/checkout.js')
    answerScript('load', Razorpay)
    await vi.waitFor(() => expect(made).toHaveLength(1))

    const [checkout] = made
    expect(checkout.options).toMatchObject({
      key: 'rzp_test_1',
      order_id: 'order_1',
      amount: 9900,
      currency: 'INR',
      name: 'Vyskar',
      description: '10 app builds',
    })
    expect(checkout.open).toHaveBeenCalledOnce()

    const proof = { razorpay_payment_id: 'pay_1', razorpay_order_id: 'order_1', razorpay_signature: 's' }
    checkout.options.handler(proof)
    await expect(paying).resolves.toBe(proof)

    // A second purchase reuses the loaded script.
    pay(ORDER)
    await vi.waitFor(() => expect(made).toHaveLength(2))
    expect(document.head.querySelectorAll('script')).toHaveLength(1)
  })

  it('resolves null when the window is closed without paying', async () => {
    const { Razorpay, made } = fakeRazorpay()
    window.Razorpay = Razorpay
    const paying = pay(ORDER)
    await vi.waitFor(() => expect(made).toHaveLength(1))
    made[0].options.modal.ondismiss()
    await expect(paying).resolves.toBeNull()
  })

  it("rejects with Razorpay's reason when a payment fails", async () => {
    const { Razorpay, made } = fakeRazorpay()
    window.Razorpay = Razorpay
    const paying = pay(ORDER)
    await vi.waitFor(() => expect(made).toHaveLength(1))
    made[0].handlers['payment.failed']({ error: { description: 'Card declined by bank' } })
    await expect(paying).rejects.toThrow('Card declined by bank')
  })

  it('rejects with a plain reason when Razorpay gives none', async () => {
    const { Razorpay, made } = fakeRazorpay()
    window.Razorpay = Razorpay
    const paying = pay(ORDER)
    await vi.waitFor(() => expect(made).toHaveLength(1))
    made[0].handlers['payment.failed']({})
    await expect(paying).rejects.toThrow('The payment did not go through.')
  })

  it('says to check the connection when the script fails, and tries again next time', async () => {
    const first = pay(ORDER)
    answerScript('error')
    await expect(first).rejects.toThrow("Couldn't open the payment window. Check your connection.")
    expect(document.head.querySelectorAll('script')).toHaveLength(0)

    const { Razorpay, made } = fakeRazorpay()
    pay(ORDER)
    expect(document.head.querySelectorAll('script')).toHaveLength(1)
    answerScript('load', Razorpay)
    await vi.waitFor(() => expect(made).toHaveLength(1))
  })

  it('says to check the connection when the script loads without Razorpay in it', async () => {
    const first = pay(ORDER)
    answerScript('load')
    await expect(first).rejects.toThrow("Couldn't open the payment window. Check your connection.")

    const { Razorpay, made } = fakeRazorpay()
    pay(ORDER)
    answerScript('load', Razorpay)
    await vi.waitFor(() => expect(made).toHaveLength(1))
  })
})
