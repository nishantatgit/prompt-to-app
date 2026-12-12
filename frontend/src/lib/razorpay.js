// Razorpay Standard Checkout, loaded only when someone buys.
const SCRIPT = 'https://checkout.razorpay.com/v1/checkout.js'
let loading

function loadCheckout() {
  if (window.Razorpay) return Promise.resolve()
  loading =
    loading ||
    new Promise((resolve, reject) => {
      const script = document.createElement('script')
      script.src = SCRIPT
      script.onload = resolve
      script.onerror = () => {
        loading = null
        reject(new Error("Couldn't open the payment window. Check your connection."))
      }
      document.head.appendChild(script)
    })
  return loading
}

// Resolves with Razorpay's proof of payment, or null if the window was closed.
//
// A failed attempt does not end the payment: Razorpay keeps its window open
// so the buyer can try again, say with another card or UPI app. So a failure
// is only remembered, and reported if the window is then closed without a
// payment. Settling on the first failure would drop the proof of a retry
// that went through, and the bought builds would never be added.
export async function pay({ keyId, orderId, amount, description }) {
  await loadCheckout()
  return new Promise((resolve, reject) => {
    let failure = null
    const checkout = new window.Razorpay({
      key: keyId,
      order_id: orderId,
      amount,
      currency: 'INR',
      name: 'Vyskar',
      description,
      theme: { color: '#4A0E5C' },
      handler: (proof) => resolve(proof),
      modal: { ondismiss: () => (failure ? reject(failure) : resolve(null)) },
    })
    checkout.on('payment.failed', (event) => {
      failure = new Error(event?.error?.description || 'The payment did not go through.')
    })
    checkout.open()
  })
}
