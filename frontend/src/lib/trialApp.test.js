import { describe, expect, it } from 'vitest'
import { trialDataNote } from './trialApp.js'

describe('trialDataNote', () => {
  it('names both ways to keep the data when both are open', () => {
    expect(trialDataNote({ ownKeys: true, canBuy: true })).toBe(
      'Free trial app: its saved data is deleted after 24 hours. Build it with a bought build or your own AI key to keep it.',
    )
  })

  it('points to an own key when builds cannot be bought', () => {
    const note = trialDataNote({ ownKeys: true, canBuy: false })
    expect(note).toMatch(/your own AI key/)
    expect(note).not.toMatch(/bought/)
  })

  it('never asks for a key when own keys are switched off', () => {
    const note = trialDataNote({ ownKeys: false, canBuy: true })
    expect(note).toMatch(/a bought build/)
    expect(note).not.toMatch(/key/i)
  })

  it('only says the data goes when there is no way to keep it', () => {
    expect(trialDataNote({ ownKeys: false, canBuy: false })).toBe(
      'Free trial app: its saved data is deleted after 24 hours.',
    )
  })
})
