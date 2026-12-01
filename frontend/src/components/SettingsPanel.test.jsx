import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import SettingsPanel from './SettingsPanel.jsx'

afterEach(() => {
  cleanup()
  localStorage.clear()
})

function open(settings = { provider: 'anthropic', apiKey: '' }) {
  const onChange = vi.fn()
  const onClose = vi.fn()
  render(<SettingsPanel settings={settings} onChange={onChange} onClose={onClose} />)
  return { onChange, onClose }
}

const typeKey = (value) => fireEvent.change(screen.getByLabelText('API key'), { target: { value } })
const provider = () => screen.getByLabelText('Provider').value

describe('SettingsPanel', () => {
  it('moves Provider to OpenAI when an OpenAI key is pasted under Anthropic, and says so', () => {
    const { onChange } = open()
    typeKey('sk-proj-abc123')
    expect(provider()).toBe('openai')
    expect(screen.getByText('This is an OpenAI key, so Provider is now OpenAI.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(onChange).toHaveBeenCalledWith({ provider: 'openai', apiKey: 'sk-proj-abc123' })
    expect(JSON.parse(localStorage.getItem('vyskar.settings'))).toEqual({
      provider: 'openai',
      apiKey: 'sk-proj-abc123',
    })
  })

  it('moves Provider to Anthropic for an Anthropic key', () => {
    open({ provider: 'openai', apiKey: '' })
    typeKey('sk-ant-api03-abc')
    expect(provider()).toBe('anthropic')
    expect(screen.getByText('This is an Anthropic key, so Provider is now Anthropic.')).toBeTruthy()
  })

  it('leaves Provider alone while an Anthropic key is still being typed', () => {
    open()
    for (const typed of ['s', 'sk', 'sk-', 'sk-a', 'sk-an', 'sk-ant', 'sk-ant-x']) {
      typeKey(typed)
      expect(provider()).toBe('anthropic')
    }
    expect(screen.queryByText(/so Provider is now/)).toBeNull()
  })

  it('saves the right provider even if the menu is turned back to the wrong one', () => {
    const { onChange } = open()
    typeKey(' sk-proj-abc ')
    fireEvent.change(screen.getByLabelText('Provider'), { target: { value: 'anthropic' } })
    expect(screen.queryByText(/so Provider is now/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(onChange).toHaveBeenCalledWith({ provider: 'openai', apiKey: 'sk-proj-abc' })
  })

  it('keeps the chosen provider for a key it does not recognise', () => {
    const { onChange } = open({ provider: 'openai', apiKey: '' })
    typeKey('some-other-key')
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(onChange).toHaveBeenCalledWith({ provider: 'openai', apiKey: 'some-other-key' })
  })
})
