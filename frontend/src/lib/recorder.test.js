import { afterEach, describe, expect, it, vi } from 'vitest'
import { encodeWav, startRecording } from './recorder'

async function read(blob) {
  return new DataView(await blob.arrayBuffer())
}

function text(view, offset, length) {
  return String.fromCharCode(...Array.from({ length }, (_, i) => view.getUint8(offset + i)))
}

describe('encodeWav', () => {
  it('writes a 16 kHz mono 16-bit PCM header', async () => {
    const blob = encodeWav(new Float32Array(10))
    expect(blob.type).toBe('audio/wav')
    expect(blob.size).toBe(44 + 20)
    const view = await read(blob)
    expect(text(view, 0, 4)).toBe('RIFF')
    expect(view.getUint32(4, true)).toBe(36 + 20)
    expect(text(view, 8, 4)).toBe('WAVE')
    expect(text(view, 12, 4)).toBe('fmt ')
    expect(view.getUint32(16, true)).toBe(16)
    expect(view.getUint16(20, true)).toBe(1) // PCM
    expect(view.getUint16(22, true)).toBe(1) // mono
    expect(view.getUint32(24, true)).toBe(16000)
    expect(view.getUint32(28, true)).toBe(32000)
    expect(view.getUint16(32, true)).toBe(2)
    expect(view.getUint16(34, true)).toBe(16)
    expect(text(view, 36, 4)).toBe('data')
    expect(view.getUint32(40, true)).toBe(20)
  })

  it('uses the given sample rate', async () => {
    const view = await read(encodeWav(new Float32Array(4), 48000))
    expect(view.getUint32(24, true)).toBe(48000)
    expect(view.getUint32(28, true)).toBe(96000)
  })

  it('turns samples into 16-bit values and clips anything past full scale', async () => {
    const view = await read(encodeWav(new Float32Array([0, 1, -1, 0.5, -0.5, 2, -3])))
    const samples = Array.from({ length: 7 }, (_, i) => view.getInt16(44 + i * 2, true))
    expect(samples).toEqual([0, 32767, -32768, 16383, -16384, 32767, -32768])
  })

  it('writes a header only for no samples', async () => {
    const blob = encodeWav(new Float32Array(0))
    expect(blob.size).toBe(44)
    expect((await read(blob)).getUint32(40, true)).toBe(0)
  })
})

// A fake microphone and audio graph, so startRecording runs without a browser.
function fakeAudio({ failAt } = {}) {
  const track = { stop: vi.fn() }
  const stream = { getTracks: () => [track] }
  const node = () => ({ connect: vi.fn((next) => next), disconnect: vi.fn() })
  const source = node()
  const context = {
    sampleRate: 48000,
    destination: {},
    resume: vi.fn(async () => {
      if (failAt === 'resume') throw new Error('resume failed')
    }),
    audioWorklet: {
      addModule: vi.fn(async () => {
        if (failAt === 'worklet') throw new Error('worklet failed')
      }),
    },
    createMediaStreamSource: vi.fn(() => source),
    createGain: vi.fn(() => ({ ...node(), gain: { value: 1 } })),
    close: vi.fn(async () => {}),
  }
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: vi.fn(async () => stream) } })
  vi.stubGlobal(
    'AudioContext',
    vi.fn(function AudioContext() {
      return context
    }),
  )
  const capture = { ...node(), port: {} }
  vi.stubGlobal(
    'AudioWorkletNode',
    vi.fn(function AudioWorkletNode() {
      if (failAt === 'node') throw new Error('node failed')
      return capture
    }),
  )
  URL.createObjectURL = vi.fn(() => 'blob:worklet')
  URL.revokeObjectURL = vi.fn()
  // Hands the page `seconds` of audio, the way the worklet does in blocks.
  const speak = (seconds, block = 4800) => {
    let left = Math.round(seconds * context.sampleRate)
    while (left > 0) {
      const size = Math.min(block, left)
      capture.port.onmessage({ data: new Float32Array(size).fill(0.1) })
      left -= size
    }
  }
  return { track, source, context, speak }
}

describe('startRecording', () => {
  afterEach(() => vi.unstubAllGlobals())

  for (const failAt of ['resume', 'worklet', 'node']) {
    it(`turns the microphone off when setup fails at ${failAt}`, async () => {
      const { track, context } = fakeAudio({ failAt })
      await expect(startRecording({})).rejects.toThrow(`${failAt} failed`)
      expect(track.stop).toHaveBeenCalled()
      expect(context.close).toHaveBeenCalled()
    })
  }

  it('keeps the microphone on once recording starts, and off after cancel', async () => {
    const { track, context } = fakeAudio()
    const session = await startRecording({})
    expect(track.stop).not.toHaveBeenCalled()
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:worklet')
    session.cancel()
    expect(track.stop).toHaveBeenCalled()
    expect(context.close).toHaveBeenCalled()
  })

  it('keeps everything when no limit is given', async () => {
    const { speak } = fakeAudio()
    const session = await startRecording({})
    speak(2)
    expect(session.seconds()).toBe(2)
    // 2 seconds at 48 kHz, downsampled to 16 kHz, 2 bytes a sample.
    expect(session.stop().size).toBe(44 + 2 * 16000 * 2)
  })

  it('keeps only the first maxSeconds when stopped late', async () => {
    const { speak } = fakeAudio()
    const session = await startRecording({ maxSeconds: 30 })
    speak(29.95)
    expect(session.seconds()).toBeCloseTo(29.95)
    speak(45) // the stop timer fired late, as in a hidden tab
    expect(session.seconds()).toBe(30)
    const wav = session.stop()
    expect(wav.size).toBe(44 + 30 * 16000 * 2)
    // Under the server's 1,100,000 byte cap for voice.
    expect(wav.size).toBeLessThan(1_100_000)
  })

  it('cuts the block that crosses the limit, keeping what fits', async () => {
    const { speak } = fakeAudio()
    const session = await startRecording({ maxSeconds: 1 })
    speak(1.5, 36000) // blocks of 0.75 s: the second one crosses 1 s
    expect(session.seconds()).toBe(1)
    expect(session.stop().size).toBe(44 + 16000 * 2)
  })
})
