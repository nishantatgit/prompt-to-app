// Razorpay payment IDs look like pay_ then letters and digits. People often
// copy more than the ID from the receipt email, such as "Payment Id:
// pay_ABC123" or the ID with a full stop after it. The server only takes the
// bare ID, so pick it out of whatever was pasted.

const PAYMENT_ID = /(?<![A-Za-z0-9_])pay_[A-Za-z0-9]+/

// The first payment ID in the text, or the text trimmed when there is none,
// so the server can say what a payment ID looks like.
export function paymentIdFrom(text) {
  const value = String(text ?? '')
  const match = value.match(PAYMENT_ID)
  return match ? match[0] : value.trim()
}
