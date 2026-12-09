const STORAGE_KEY = 'vyskar.settings'

export const PROVIDERS = [
  { id: 'anthropic', label: 'Anthropic', keyHint: 'sk-ant-...' },
  { id: 'openai', label: 'OpenAI', keyHint: 'sk-...' },
]

const EMPTY = { provider: 'anthropic', apiKey: '' }

// The key lives only in this browser. It is sent with each build and never stored on the server.
// A damaged or hand-edited entry falls back field by field: an unknown provider would leave the
// Provider list showing nothing, and a key that is not text would crash Save on .trim().
export function loadSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null')
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return EMPTY
    const provider = PROVIDERS.some((p) => p.id === saved.provider) ? saved.provider : EMPTY.provider
    const apiKey = typeof saved.apiKey === 'string' ? saved.apiKey : EMPTY.apiKey
    return { provider, apiKey }
  } catch {
    return EMPTY
  }
}

export function saveSettings(settings) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings))
  } catch {
    // Storage can be blocked (private mode). Settings then last for this visit only.
  }
}

export function clearSettings() {
  try {
    localStorage.removeItem(STORAGE_KEY)
  } catch {
    // ignore
  }
}
