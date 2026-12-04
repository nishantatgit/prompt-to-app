import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { cwd } from 'node:process'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Questions, { NOT_SURE } from './Questions.jsx'

// What /api/clarify sends back: at most two questions, each with 2 to 4
// options. The screen adds "I'm not sure" to every question itself.
const TWO = [
  { question: 'Who will use it?', options: ['Just me', 'My team'] },
  { question: 'Should it work offline?', options: ['Yes', 'No'] },
]

function show(props = {}) {
  const onDone = vi.fn()
  const onSkip = vi.fn()
  render(<Questions questions={TWO} onDone={onDone} onSkip={onSkip} running={false} {...props} />)
  return { onDone, onSkip }
}

function option(question, name) {
  const group = screen.getByRole('group', { name: question })
  return Array.from(group.querySelectorAll('button')).find((b) => b.textContent === name)
}

const buildIt = () => screen.getByRole('button', { name: 'Build it' })

beforeEach(() => {
  // jsdom has neither; the screen scrolls the questions into view on open.
  window.matchMedia = vi.fn(() => ({ matches: false }))
  Element.prototype.scrollIntoView = vi.fn()
})

afterEach(() => {
  cleanup()
})

describe('Questions', () => {
  it('says how many questions there are and moves focus to them', () => {
    show()
    const heading = screen.getByRole('heading', { name: 'Two quick questions' })
    expect(document.activeElement).toBe(heading)
    cleanup()
    show({ questions: TWO.slice(0, 1) })
    expect(screen.getByRole('heading', { name: 'One quick question' })).toBeTruthy()
  })

  it("offers the model's options and \"I'm not sure\" for each question", () => {
    show()
    for (const q of TWO) {
      const names = Array.from(
        screen.getByRole('group', { name: q.question }).querySelectorAll('button'),
        (b) => b.textContent,
      )
      expect(names).toEqual([...q.options, NOT_SURE])
    }
  })

  it('waits for every question to be answered before building', () => {
    const { onDone } = show()
    expect(buildIt().disabled).toBe(true)
    fireEvent.click(option('Who will use it?', 'My team'))
    expect(buildIt().disabled).toBe(true)
    fireEvent.click(buildIt())
    expect(onDone).not.toHaveBeenCalled()
    fireEvent.click(option('Should it work offline?', NOT_SURE))
    expect(buildIt().disabled).toBe(false)
  })

  it('builds with each question and its latest answer, in order', () => {
    const { onDone } = show()
    fireEvent.click(option('Should it work offline?', 'Yes'))
    fireEvent.click(option('Who will use it?', 'Just me'))
    // Changing an answer replaces it, and only the chosen one is pressed.
    fireEvent.click(option('Who will use it?', 'My team'))
    expect(option('Who will use it?', 'My team').getAttribute('aria-pressed')).toBe('true')
    expect(option('Who will use it?', 'Just me').getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(buildIt())
    expect(onDone).toHaveBeenCalledTimes(1)
    expect(onDone).toHaveBeenCalledWith([
      { question: 'Who will use it?', answer: 'My team' },
      { question: 'Should it work offline?', answer: 'Yes' },
    ])
  })

  it('can skip the questions and build straight away', () => {
    const { onDone, onSkip } = show()
    fireEvent.click(screen.getByRole('button', { name: 'Skip, just build' }))
    expect(onSkip).toHaveBeenCalledTimes(1)
    expect(onDone).not.toHaveBeenCalled()
  })

  it('takes no second tap while the build is starting', () => {
    show({ running: true })
    expect(screen.getByRole('button', { name: 'Building...' }).disabled).toBe(true)
    expect(screen.getByRole('button', { name: 'Skip, just build' }).disabled).toBe(true)
  })

  it('sends "I\'m not sure" exactly as the server expects it', () => {
    // The server turns this answer into "Not sure, choose what fits best."
    // for the builder (clarifier.with_answers). If the two copies drift, the
    // builder gets the bare words instead.
    // Vitest runs from frontend/, next to backend/ in the repo.
    const clarifier = readFileSync(resolve(cwd(), '../backend/agents/clarifier.py'), 'utf8')
    const match = clarifier.match(/^NOT_SURE = "(.*)"$/m)
    expect(match, 'NOT_SURE is no longer a plain string in clarifier.py').toBeTruthy()
    expect(NOT_SURE).toBe(match[1])
  })
})
