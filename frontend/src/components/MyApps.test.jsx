import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import MyApps from './MyApps.jsx'

const NOW = new Date('2026-12-11T12:00:00Z').getTime()
const MINUTE = 60_000

function app(name, extra = {}) {
  return {
    name,
    url: `https://${name}.vercel.app`,
    editKey: `key-${name}`,
    prompt: `A ${name}`,
    updatedAt: NOW,
    ...extra,
  }
}

// The second line under each app's name: its prompt and how long ago.
function details(name) {
  const link = screen.getByRole('link', { name: new RegExp(`^${name}`) })
  return link.querySelectorAll('span')[1].textContent
}

// Matches "Change" now and "Change <app>" once each button names its app.
const CHANGE = /^Change/

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('MyApps', () => {
  it('shows nothing when this browser has built no apps', () => {
    const { container } = render(<MyApps apps={[]} onChange={() => {}} />)
    expect(container.innerHTML).toBe('')
  })

  it('links each app to its live address in a new tab', () => {
    render(<MyApps apps={[app('todo')]} onChange={() => {}} />)
    const link = screen.getByRole('link', { name: /^todo/ })
    expect(link.getAttribute('href')).toBe('https://todo.vercel.app')
    expect(link.getAttribute('target')).toBe('_blank')
    expect(link.getAttribute('rel')).toContain('noreferrer')
  })

  it.each([
    [0, 'just now'],
    [5 * MINUTE, '5 min ago'],
    [59 * MINUTE, '59 min ago'],
    [3 * 60 * MINUTE, '3 h ago'],
    [3 * 24 * 60 * MINUTE, '3 d ago'],
  ])('says when an app was last built, %i ms ago: %s', (age, text) => {
    render(<MyApps apps={[app('todo', { updatedAt: NOW - age })]} onChange={() => {}} />)
    expect(details('todo')).toBe(`A todo · ${text}`)
  })

  it.each([undefined, null, 'yesterday', Number.NaN])(
    'leaves the time out when an entry has none it can read (%s), instead of "NaN d ago"',
    (updatedAt) => {
      render(<MyApps apps={[app('todo', { updatedAt })]} onChange={() => {}} />)
      expect(details('todo')).toBe('A todo')
      expect(details('todo')).not.toContain('NaN')
    },
  )

  it('shows only the time when an app has no saved prompt', () => {
    render(<MyApps apps={[app('todo', { prompt: '', updatedAt: NOW - 5 * MINUTE })]} onChange={() => {}} />)
    expect(details('todo')).toBe('5 min ago')
  })

  it('shows the newest four, and all of them on request', () => {
    const apps = ['a', 'b', 'c', 'd', 'e', 'f'].map((name) => app(name))
    render(<MyApps apps={apps} onChange={() => {}} />)
    const list = screen.getByRole('list')
    expect(within(list).getAllByRole('listitem')).toHaveLength(4)

    fireEvent.click(screen.getByRole('button', { name: 'Show all 6' }))
    expect(within(list).getAllByRole('listitem')).toHaveLength(6)

    fireEvent.click(screen.getByRole('button', { name: 'Show fewer' }))
    expect(within(list).getAllByRole('listitem')).toHaveLength(4)
  })

  it('has no Show all button with four apps or fewer', () => {
    render(<MyApps apps={['a', 'b', 'c', 'd'].map((name) => app(name))} onChange={() => {}} />)
    expect(screen.queryByRole('button', { name: /Show all/ })).toBeNull()
  })

  it('offers Change only for apps this browser holds the edit key for', () => {
    render(<MyApps apps={[app('todo'), app('notes', { editKey: undefined })]} onChange={() => {}} />)
    expect(screen.getAllByRole('button', { name: CHANGE })).toHaveLength(1)
  })

  it('hands the app to onChange when Change is tapped', () => {
    const onChange = vi.fn()
    const todo = app('todo')
    render(<MyApps apps={[todo]} onChange={onChange} />)
    fireEvent.click(screen.getByRole('button', { name: CHANGE }))
    expect(onChange).toHaveBeenCalledWith(todo)
  })

  it('turns Change off while a build is running', () => {
    const onChange = vi.fn()
    render(<MyApps apps={[app('todo')]} onChange={onChange} disabled />)
    const button = screen.getByRole('button', { name: CHANGE })
    expect(button.disabled).toBe(true)
    fireEvent.click(button)
    expect(onChange).not.toHaveBeenCalled()
  })
})
