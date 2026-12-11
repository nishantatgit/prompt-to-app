import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { UNREACHABLE } from '../lib/errors.js'
import Admin from './Admin.jsx'

// The admin page as the browser sees it: the token form, what it keeps in
// storage, and the list it shows. Only fetch is stubbed; nothing leaves the test.

const TOKEN_KEY = 'vyskar-admin-token'

// The API's rows, deliberately not in date order: the page sorts them.
const ROWS = [
  { id: 1, created: 1_700_000_000, kind: 'waitlist', email: 'first@example.com' },
  {
    id: 3,
    created: 1_700_000_300,
    kind: 'feedback',
    rating: 'down',
    message: 'The list did not save.',
    build: {
      prompt: 'A to-do list where I can add and delete tasks',
      status: 'succeeded',
      trial: true,
      cost_usd: 0.42,
      confidence: 87.5,
      app: 'todo-list-7f3a',
      deploy_url: 'https://todo-list-7f3a.vercel.app',
    },
  },
  { id: 2, created: 1_700_000_100, kind: 'waitlist', email: 'second@example.com' },
]

function reply(status, body) {
  return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }))
}

let fetchMock

beforeEach(() => {
  sessionStorage.clear()
  localStorage.clear()
  fetchMock = vi.fn(() => reply(200, { feedback: ROWS }))
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

async function openWith(token) {
  fireEvent.change(screen.getByLabelText('Admin token'), { target: { value: token } })
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Open' }))
  })
}

// The text of each entry, top to bottom.
function entries() {
  return screen.queryAllByRole('listitem').map((li) => li.textContent)
}

describe('Admin page', () => {
  it('asks for the token first and calls nothing until it is given', () => {
    render(<Admin />)
    expect(screen.getByLabelText('Admin token').type).toBe('password')
    expect(screen.getByRole('button', { name: 'Open' }).disabled).toBe(true)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('keeps the token in sessionStorage only, and sends it only as a Bearer header', async () => {
    render(<Admin />)
    await openWith('  s3cret  ')

    expect(sessionStorage.getItem(TOKEN_KEY)).toBe('s3cret')
    expect(localStorage.length).toBe(0)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, options] = fetchMock.mock.calls[0]
    expect(url).toMatch(/\/api\/admin\/feedback$/)
    expect(url).not.toContain('s3cret')
    expect(options.headers).toEqual({ Authorization: 'Bearer s3cret' })
  })

  it('shows feedback and waitlist emails newest first', async () => {
    render(<Admin />)
    await openWith('s3cret')

    const shown = entries()
    expect(shown).toHaveLength(3)
    expect(shown[0]).toContain('The list did not save.')
    expect(shown[1]).toContain('second@example.com')
    expect(shown[2]).toContain('first@example.com')
  })

  it("shows each feedback's build: prompt, status, cost, confidence and app link", async () => {
    render(<Admin />)
    await openWith('s3cret')

    const entry = screen.getAllByRole('listitem')[0]
    const text = entry.textContent
    expect(text).toContain('Thumbs down')
    expect(text).toContain('A to-do list where I can add and delete tasks')
    expect(text).toContain('Status: succeeded')
    expect(text).toContain('Free build')
    expect(text).toContain('Cost: $0.42')
    expect(text).toContain('Confidence: 88%')
    const link = within(entry).getByRole('link', { name: 'todo-list-7f3a' })
    expect(link.getAttribute('href')).toBe('https://todo-list-7f3a.vercel.app')
    expect(link.getAttribute('rel')).toBe('noreferrer')
  })

  it('links waitlist emails and filters by kind with counts', async () => {
    render(<Admin />)
    await openWith('s3cret')

    expect(screen.getByRole('link', { name: 'second@example.com' }).getAttribute('href')).toBe(
      'mailto:second@example.com',
    )
    expect(screen.getByRole('button', { name: 'All (3)' }).getAttribute('aria-pressed')).toBe('true')

    fireEvent.click(screen.getByRole('button', { name: 'Waitlist (2)' }))
    expect(entries()).toHaveLength(2)
    expect(entries().join(' ')).not.toContain('The list did not save.')

    fireEvent.click(screen.getByRole('button', { name: 'Feedback (1)' }))
    expect(entries()).toHaveLength(1)
    expect(entries()[0]).toContain('The list did not save.')
  })

  it('forgets a rejected token and asks again', async () => {
    fetchMock.mockImplementation(() => reply(401, { detail: 'not allowed' }))
    render(<Admin />)
    await openWith('wrong')

    expect(sessionStorage.getItem(TOKEN_KEY)).toBeNull()
    expect(screen.getByLabelText('Admin token')).toBeTruthy()
    expect(screen.getByRole('alert').textContent).toBe('That token was not accepted.')
    expect(screen.queryByRole('button', { name: 'Sign out' })).toBeNull()
  })

  it('opens straight away with a token saved earlier in this tab', async () => {
    sessionStorage.setItem(TOKEN_KEY, 'saved')
    await act(async () => {
      render(<Admin />)
    })

    expect(screen.queryByLabelText('Admin token')).toBeNull()
    expect(fetchMock.mock.calls[0][1].headers).toEqual({ Authorization: 'Bearer saved' })
    expect(entries()).toHaveLength(3)
  })

  it('keeps the list on screen when a refresh cannot reach Vyskar', async () => {
    render(<Admin />)
    await openWith('s3cret')

    fetchMock.mockImplementation(() => Promise.reject(new TypeError('Failed to fetch')))
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    })

    expect(screen.getByRole('alert').textContent).toBe(UNREACHABLE)
    expect(entries()).toHaveLength(3)
    expect(sessionStorage.getItem(TOKEN_KEY)).toBe('s3cret')
  })

  it('signing out forgets the token and hides the list', async () => {
    render(<Admin />)
    await openWith('s3cret')

    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))

    expect(sessionStorage.getItem(TOKEN_KEY)).toBeNull()
    expect(entries()).toHaveLength(0)
    expect(screen.getByLabelText('Admin token')).toBeTruthy()
  })

  it('says so when there is nothing yet', async () => {
    fetchMock.mockImplementation(() => reply(200, { feedback: [] }))
    render(<Admin />)
    await openWith('s3cret')

    expect(screen.getByText('Nothing here yet.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'All (0)' })).toBeTruthy()
  })
})
