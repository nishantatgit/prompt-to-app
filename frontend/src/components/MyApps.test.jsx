import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import MyApps from './MyApps.jsx'

afterEach(cleanup)

const app = (name, editKey = 'key') => ({
  name,
  url: `https://${name}.vercel.app`,
  prompt: `a ${name}`,
  updatedAt: Date.now(),
  editKey,
})

describe('MyApps', () => {
  it("names each Change button after its app, so a screen reader can tell them apart", () => {
    const onChange = vi.fn()
    const apps = [app('habit-tracker'), app('grocery-list')]
    render(<MyApps apps={apps} onChange={onChange} disabled={false} />)

    const button = screen.getByRole('button', { name: 'Change grocery-list' })
    expect(button).toHaveProperty('textContent', 'Change')
    screen.getByRole('button', { name: 'Change habit-tracker' })

    fireEvent.click(button)
    expect(onChange).toHaveBeenCalledWith(apps[1])
  })

  it('shows no Change button for an app without an edit key', () => {
    render(<MyApps apps={[app('old-app', null)]} onChange={() => {}} disabled={false} />)
    expect(screen.queryByRole('button', { name: /Change/ })).toBeNull()
    screen.getByRole('link', { name: /old-app/ })
  })

  it('says whether the whole list is showing', () => {
    const apps = ['a1', 'a2', 'a3', 'a4', 'a5'].map((name) => app(name))
    render(<MyApps apps={apps} onChange={() => {}} disabled={false} />)

    const toggle = screen.getByRole('button', { name: 'Show all 5' })
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(screen.getAllByRole('link')).toHaveLength(4)

    fireEvent.click(toggle)
    expect(screen.getByRole('button', { name: 'Show fewer' }).getAttribute('aria-expanded')).toBe(
      'true',
    )
    expect(screen.getAllByRole('link')).toHaveLength(5)
  })

  it('draws nothing when no apps were built in this browser', () => {
    const { container } = render(<MyApps apps={[]} onChange={() => {}} disabled={false} />)
    expect(container.innerHTML).toBe('')
  })
})
