import { describe, expect, it } from 'vitest'
import { paymentIdFrom } from './paymentId.js'

describe('paymentIdFrom', () => {
  it('keeps a bare payment ID as it is', () => {
    expect(paymentIdFrom('pay_N8x2Lq9ZbT4kWm')).toBe('pay_N8x2Lq9ZbT4kWm')
  })

  it('drops spaces and line breaks around it', () => {
    expect(paymentIdFrom('  pay_N8x2Lq9ZbT4kWm\n')).toBe('pay_N8x2Lq9ZbT4kWm')
  })

  it('picks the ID out of a line copied from the receipt', () => {
    expect(paymentIdFrom('Payment Id: pay_N8x2Lq9ZbT4kWm')).toBe('pay_N8x2Lq9ZbT4kWm')
    expect(paymentIdFrom('Payment ID\tpay_N8x2Lq9ZbT4kWm')).toBe('pay_N8x2Lq9ZbT4kWm')
  })

  it('leaves out a full stop or bracket after the ID', () => {
    expect(paymentIdFrom('pay_N8x2Lq9ZbT4kWm.')).toBe('pay_N8x2Lq9ZbT4kWm')
    expect(paymentIdFrom('(pay_N8x2Lq9ZbT4kWm)')).toBe('pay_N8x2Lq9ZbT4kWm')
  })

  it('takes the payment ID, not the order ID, when both were copied', () => {
    expect(paymentIdFrom('Order Id order_Abc123 Payment Id pay_N8x2Lq9ZbT4kWm')).toBe(
      'pay_N8x2Lq9ZbT4kWm',
    )
  })

  it('does not take pay_ from the middle of another word', () => {
    expect(paymentIdFrom('repay_abc')).toBe('repay_abc')
  })

  it('gives back the trimmed text when there is no payment ID, so the server can explain', () => {
    expect(paymentIdFrom(' order_Abc123 ')).toBe('order_Abc123')
    expect(paymentIdFrom('')).toBe('')
    expect(paymentIdFrom(undefined)).toBe('')
  })
})
