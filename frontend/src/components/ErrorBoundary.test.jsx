import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import ErrorBoundary from './ErrorBoundary.jsx'

afterEach(cleanup)

function Broken() {
  throw new Error('boom')
}

describe('ErrorBoundary', () => {
  it('shows the page when nothing goes wrong', () => {
    render(
      <ErrorBoundary>
        <p>The app</p>
      </ErrorBoundary>,
    )
    expect(screen.getByText('The app')).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('shows what happened and a Reload button instead of a blank page', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    render(
      <ErrorBoundary>
        <Broken />
      </ErrorBoundary>,
    )
    expect(screen.getByRole('alert').textContent).toContain('Something went wrong on this page.')
    expect(screen.getByRole('heading', { level: 1 })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Reload' })).toBeTruthy()
  })

  it('reloads the page when Reload is tapped', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const reload = vi.fn()
    vi.spyOn(window, 'location', 'get').mockReturnValue({ ...window.location, reload })
    render(
      <ErrorBoundary>
        <Broken />
      </ErrorBoundary>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Reload' }))
    expect(reload).toHaveBeenCalledOnce()
  })

  it('logs the error for debugging', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    render(
      <ErrorBoundary>
        <Broken />
      </ErrorBoundary>,
    )
    expect(log.mock.calls.some((args) => args[0] === 'Vyskar could not draw this page')).toBe(true)
  })
})
