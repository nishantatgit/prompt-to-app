import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Modal from './SettingsModal.jsx'

// jsdom has <dialog> but not showModal() or close().
beforeEach(() => {
  HTMLDialogElement.prototype.showModal ??= function () {
    this.open = true
  }
  HTMLDialogElement.prototype.close ??= function () {
    this.open = false
  }
})

afterEach(cleanup)

function open(onClose) {
  render(
    <Modal open onClose={onClose} labelledBy="t">
      <h2 id="t">Your AI key</h2>
      <input aria-label="API key" />
    </Modal>,
  )
  return { dialog: screen.getByRole('dialog', { hidden: true }), input: screen.getByLabelText('API key') }
}

describe('Modal', () => {
  it('closes on a tap on the backdrop', () => {
    const onClose = vi.fn()
    const { dialog } = open(onClose)
    fireEvent.pointerDown(dialog)
    fireEvent.click(dialog)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('stays open when a drag from inside the card ends on the backdrop', () => {
    // Selecting the key by dragging past the card: the browser sends the
    // click to the dialog, the closest element holding both ends.
    const onClose = vi.fn()
    const { dialog, input } = open(onClose)
    fireEvent.pointerDown(input)
    fireEvent.click(dialog)
    expect(onClose).not.toHaveBeenCalled()
  })

  it('stays open on a tap inside the card', () => {
    const onClose = vi.fn()
    const { input } = open(onClose)
    fireEvent.pointerDown(input)
    fireEvent.click(input)
    expect(onClose).not.toHaveBeenCalled()
  })

  it('closes with its Close button', () => {
    const onClose = vi.fn()
    open(onClose)
    fireEvent.click(screen.getByRole('button', { name: 'Close', hidden: true }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
