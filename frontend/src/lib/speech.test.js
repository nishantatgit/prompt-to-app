import { afterEach, describe, expect, it, vi } from 'vitest'

// A stand-in for the browser's SpeechRecognition. Each one made is kept in
// `made`, so a test can fire its events by hand.
let made = []
class FakeRecognition {
  constructor() {
    this.started = false
    this.stopped = false
    made.push(this)
  }
  start() {
    this.started = true
  }
  stop() {
    this.stopped = true
  }
}

// speech.js picks the recognizer once, when it is imported, so each test
// imports it fresh with the window it needs.
async function load({ standard, webkit } = {}) {
  made = []
  delete window.SpeechRecognition
  delete window.webkitSpeechRecognition
  if (standard) window.SpeechRecognition = standard
  if (webkit) window.webkitSpeechRecognition = webkit
  vi.resetModules()
  return import('./speech')
}

// event.results is a list of results, each a list of alternatives.
function results(...texts) {
  return { results: texts.map((transcript) => [{ transcript }]) }
}

afterEach(() => {
  delete window.SpeechRecognition
  delete window.webkitSpeechRecognition
})

describe('speechSupported', () => {
  it('is false when the browser has no recognizer, like an installed iPhone app', async () => {
    const { speechSupported } = await load()
    expect(speechSupported()).toBe(false)
  })

  it('is true with the standard or the webkit recognizer', async () => {
    expect((await load({ standard: FakeRecognition })).speechSupported()).toBe(true)
    expect((await load({ webkit: FakeRecognition })).speechSupported()).toBe(true)
  })
})

describe('listen', () => {
  it('starts at once, keeps listening with interim results, in the given language', async () => {
    const { listen } = await load({ webkit: FakeRecognition })
    listen({ onText: () => {}, lang: 'hi-IN' })
    expect(made).toHaveLength(1)
    const [recognition] = made
    expect(recognition.started).toBe(true)
    expect(recognition.continuous).toBe(true)
    expect(recognition.interimResults).toBe(true)
    expect(recognition.lang).toBe('hi-IN')
  })

  it("uses the browser's language when none is given", async () => {
    vi.spyOn(navigator, 'language', 'get').mockReturnValue('en-IN')
    const { listen } = await load({ standard: FakeRecognition })
    listen({ onText: () => {} })
    expect(made[0].lang).toBe('en-IN')
  })

  it('gives the whole transcript so far, tidied, each time it changes', async () => {
    const { listen } = await load({ standard: FakeRecognition })
    const onText = vi.fn()
    listen({ onText })
    made[0].onresult(results('a todo'))
    made[0].onresult(results('a todo ', '  app with   dark mode '))
    expect(onText.mock.calls).toEqual([['a todo'], ['a todo app with dark mode']])
  })

  it('rebuilds from every result, so repeated earlier results are not doubled', async () => {
    const { listen } = await load({ standard: FakeRecognition })
    const onText = vi.fn()
    listen({ onText })
    // Android sends the earlier results again with each new one.
    made[0].onresult(results('a habit tracker'))
    made[0].onresult(results('a habit tracker', 'with streaks'))
    expect(onText).toHaveBeenLastCalledWith('a habit tracker with streaks')
  })

  it.each([
    ['not-allowed', 'Allow microphone access for Vyskar to speak your app.'],
    ['service-not-allowed', 'Voice is turned off on this device. Type your app instead.'],
    ['no-speech', "Didn't catch that. Tap the mic and try again."],
    ['audio-capture', 'No microphone found. Type your app instead.'],
    ['network', 'Voice needs an internet connection. Try again or type instead.'],
  ])('says what to do on a %s error', async (error, message) => {
    const { listen } = await load({ standard: FakeRecognition })
    const onError = vi.fn()
    listen({ onText: () => {}, onError })
    made[0].onerror({ error })
    expect(onError).toHaveBeenCalledWith(message)
  })

  it('has a plain message for errors it does not know', async () => {
    const { listen } = await load({ standard: FakeRecognition })
    const onError = vi.fn()
    listen({ onText: () => {}, onError })
    made[0].onerror({ error: 'language-not-supported' })
    expect(onError).toHaveBeenCalledWith("Voice didn't work this time. Try again or type instead.")
  })

  it('stays quiet when listening is aborted on purpose', async () => {
    const { listen } = await load({ standard: FakeRecognition })
    const onError = vi.fn()
    listen({ onText: () => {}, onError })
    made[0].onerror({ error: 'aborted' })
    expect(onError).not.toHaveBeenCalled()
  })

  it('works without onError or onEnd', async () => {
    const { listen } = await load({ standard: FakeRecognition })
    listen({ onText: () => {} })
    expect(() => made[0].onerror({ error: 'network' })).not.toThrow()
    expect(() => made[0].onend()).not.toThrow()
  })

  it('calls onEnd when listening stops, and stop() stops the recognizer', async () => {
    const { listen } = await load({ standard: FakeRecognition })
    const onEnd = vi.fn()
    const session = listen({ onText: () => {}, onEnd })
    session.stop()
    expect(made[0].stopped).toBe(true)
    made[0].onend()
    expect(onEnd).toHaveBeenCalledTimes(1)
  })
})
