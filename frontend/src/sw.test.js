// @vitest-environment node
// The service worker (public/sw.js) run against a small in-memory Cache API.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'
import { describe, expect, it, vi } from 'vitest'

const ORIGIN = 'https://app.vyskar.com'
const SOURCE = readFileSync(fileURLToPath(new URL('../public/sw.js', import.meta.url)), 'utf8')

function pathOf(request) {
  return new URL(typeof request === 'string' ? request : request.url, ORIGIN).pathname
}

function fakeCaches() {
  const store = new Map() // path -> { body, init }
  const cache = {
    async match(request) {
      const entry = store.get(pathOf(request))
      return entry && new Response(entry.body, entry.init)
    },
    async put(request, response) {
      store.set(pathOf(request), { body: await response.text(), init: { status: response.status } })
    },
    async keys() {
      return [...store.keys()].map((path) => new Request(ORIGIN + path))
    },
    async delete(request) {
      return store.delete(pathOf(request))
    },
    async addAll() {},
  }
  return {
    store,
    caches: {
      open: async () => cache,
      match: (request) => cache.match(request),
      keys: async () => ['vyskar-v3'],
      delete: async () => true,
    },
  }
}

function loadWorker(fetchImpl) {
  const { store, caches } = fakeCaches()
  const listeners = {}
  const self = {
    location: { origin: ORIGIN },
    addEventListener: (type, fn) => (listeners[type] = fn),
    skipWaiting() {},
    clients: { claim: async () => {}, matchAll: async () => [] },
  }
  vm.runInNewContext(SOURCE, {
    self,
    caches,
    fetch: fetchImpl,
    Response,
    Request,
    URL,
    Set,
    Promise,
  })

  // Sends one GET through the worker's fetch handler and waits for it all,
  // background refreshes included.
  async function request(path, mode = 'no-cors') {
    const pending = []
    let answer
    listeners.fetch({
      request: { url: ORIGIN + path, method: 'GET', mode },
      respondWith: (promise) => (answer = promise),
      waitUntil: (promise) => pending.push(promise),
    })
    const response = await answer
    await Promise.all(pending)
    // Built files are saved without holding up the answer: let that finish.
    await new Promise((resolve) => setTimeout(resolve, 0))
    return response
  }

  return { store, request }
}

const page = (release) =>
  `<!doctype html><script type="module" src="/assets/index-${release}.js"></script>` +
  `<link rel="stylesheet" href="/assets/index-${release}.css">`

describe('service worker', () => {
  it('drops built files no page names once a new release is saved', async () => {
    let html = page('aaa')
    const fetchImpl = vi.fn(async (request) => {
      const path = pathOf(request)
      return new Response(path.startsWith('/assets/') ? `file ${path}` : html, { status: 200 })
    })
    const { store, request } = loadWorker(fetchImpl)

    // Release aaa: page and its files are cached.
    await request('/', 'navigate')
    await request('/assets/index-aaa.js')
    await request('/assets/index-aaa.css')
    await request('/assets/Admin-aaa.js')

    // Release bbb: the cached page opens, the new one is saved behind it.
    html = page('bbb')
    await request('/', 'navigate')
    expect(store.get('/').body).toBe(page('bbb'))
    await request('/assets/index-bbb.js')
    await request('/assets/index-bbb.css')
    // aaa's lazily loaded chunk is named by neither page.
    expect([...store.keys()].sort()).toEqual([
      '/',
      '/assets/index-aaa.css',
      '/assets/index-aaa.js',
      '/assets/index-bbb.css',
      '/assets/index-bbb.js',
    ])

    // Release ccc: aaa's files go, bbb's stay one more release.
    html = page('ccc')
    await request('/', 'navigate')
    expect([...store.keys()].sort()).toEqual(['/', '/assets/index-bbb.css', '/assets/index-bbb.js'])
  })

  it('keeps every file while the page has not changed', async () => {
    const fetchImpl = vi.fn(async (request) => new Response(`body ${pathOf(request)}`))
    const { store, request } = loadWorker(fetchImpl)
    await request('/', 'navigate')
    await request('/assets/Admin-aaa.js')
    await request('/', 'navigate')
    expect(store.has('/assets/Admin-aaa.js')).toBe(true)
  })

  it('answers with a network error, not undefined, offline with nothing cached', async () => {
    const { request } = loadWorker(async () => {
      throw new TypeError('Failed to fetch')
    })
    const response = await request('/icon-192.png')
    expect(response).toBeInstanceOf(Response)
    expect(response.type).toBe('error')
  })

  it('serves a cached icon at once and saves the fresh one in the background', async () => {
    let version = 'old'
    const { store, request } = loadWorker(async () => new Response(version))
    await request('/icon-192.png')
    version = 'new'
    const response = await request('/icon-192.png')
    expect(await response.text()).toBe('old')
    expect(store.get('/icon-192.png').body).toBe('new')
  })
})
