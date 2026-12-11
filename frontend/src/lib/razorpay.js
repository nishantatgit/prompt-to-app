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
      const fail = () => {
        loading = null
        script.remove()
        reject(new Error("Couldn't open the payment window. Check your connection."))
      }
      // A blocker or a captive portal can answer the request with something
      // that loads but is not Razorpay's script, so check it arrived.
      script.onload = () => (window.Razorpay ? resolve() : fail())
      script.onerror = fail
      document.head.appendChild(script)
    })
  return loading
}

// Resolves with Razorpay's proof of payment, or null if the window was closed.
export async function pay({ keyId, orderId, amount, description }) {
  await loadCheckout()
  return new Promise((resolve, reject) => {
    const checkout = new window.Razorpay({
      key: keyId,
      order_id: orderId,
      amount,
      currency: 'INR',
      name: 'Vyskar',
      description,
      theme: { color: '#4A0E5C' },
      handler: (proof) => resolve(proof),
      modal: { ondismiss: () => resolve(null) },
    })
    checkout.on('payment.failed', (event) =>
      reject(new Error(event?.error?.description || 'The payment did not go through.')),
    )
    checkout.open()
  })
}
