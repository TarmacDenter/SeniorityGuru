// @vitest-environment node
import { createHash } from 'node:crypto'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runInNewContext } from 'node:vm'
import { beforeEach, describe, expect, it } from 'vitest'
import { writeServiceWorker } from './serviceWorker'

const ORIGIN = 'https://example.org'
const digest = (body: string) => 'sha256-' + createHash('sha256').update(body).digest('base64')

/** One browser profile: every release shares its caches. */
let stores: Map<string, Map<string, Response>>
beforeEach(() => { stores = new Map() })

const savedReleases = () => [...stores].filter(([, saved]) => saved.has('/')).length

async function build(files: Record<string, string>, publicConfig = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'guru-'))
  try {
    await mkdir(join(dir, '_nuxt'))
    for (const [path, body] of Object.entries(files)) await writeFile(join(dir, path), body)
    await writeServiceWorker(dir, publicConfig)
    return await readFile(join(dir, 'sw.js'), 'utf8')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

/** `served` is what the network returns, which can differ from what was built. */
async function release(name: string, { files = {}, served = {} }: Record<string, Record<string, string>> = {}) {
  const entry = `/_nuxt/${name}.js`
  const built = { [entry]: name, ...files }
  const network: Record<string, string> = { ...built, ...served }
  const page = `<script src="${entry}"></script>`
  const listeners: Record<string, (event: any) => void> = {}
  const downloads: string[] = []

  const open = (key: string) => {
    const saved = stores.get(key) ?? new Map<string, Response>()
    stores.set(key, saved)
    return {
      match: async (path: string) => saved.get(path)?.clone(),
      keys: async () => [...saved.keys()],
      put: async (path: string, response: Response) => { saved.set(path, response) },
      async addAll(requests: Request[]) {
        const bodies = requests.map((request) => {
          const path = new URL(request.url).pathname
          downloads.push(path)
          if (request.integrity !== digest(network[path]!)) throw new Error('Bad file')
          return [path, new Response(network[path])] as const
        })
        for (const [path, response] of bodies) saved.set(path, response)
      },
    }
  }

  runInNewContext(await build(built), {
    URL, Response, crypto, btoa,
    Request: class extends Request {
      constructor(url: string, init: RequestInit) { super(new URL(url, ORIGIN), init) }
    },
    fetch: async (request: string | { url: string }) =>
      typeof request === 'string' ? new Response(page) : new Response('missing', { status: 404 }),
    caches: {
      open: async (key: string) => open(key),
      keys: async () => [...stores.keys()],
      delete: async (key: string) => stores.delete(key),
      async match(path: string) {
        for (const saved of stores.values()) if (saved.has(path)) return saved.get(path)!.clone()
      },
    },
    self: {
      location: { origin: ORIGIN },
      registration: { installing: null, waiting: null },
      clients: { claim: async () => {} },
      addEventListener: (type: string, fn: typeof listeners[string]) => { listeners[type] = fn },
    },
  })

  const lifecycle = (type: string) => new Promise<void>(resolve => listeners[type]!({ waitUntil: resolve }))
  const request = async (path: string, mode: string) => {
    const response = await new Promise<Response>(resolve => listeners.fetch!({
      request: { method: 'GET', mode, url: ORIGIN + path },
      respondWith: resolve,
    }))
    return response.text()
  }
  return {
    page,
    entry,
    downloads,
    install: () => lifecycle('install'),
    activate: () => lifecycle('activate'),
    navigate: () => request('/dashboard', 'navigate'),
    load: (path: string) => request(path, 'cors'),
  }
}

describe('service worker', () => {
  it('keeps the dashboard available when the next release fails integrity checks', async () => {
    const old = await release('old')
    await old.install()
    const next = await release('next', { served: { '/_nuxt/next.js': '<html>network error</html>' } })
    await expect(next.install()).rejects.toThrow('Bad file')
    expect(await old.navigate()).toBe(old.page)
    expect(await old.load(old.entry)).toBe('old')
  })

  it('keeps the release other tabs still run when a downloaded release was never used', async () => {
    const running = await release('running')
    await running.install()
    await running.activate()
    const skipped = await release('skipped')
    await skipped.install()
    const accepted = await release('accepted')
    await accepted.install()
    await accepted.activate()
    expect(await accepted.load(running.entry)).toBe('running')
    expect(savedReleases()).toBe(2)
  })

  it('keeps the release other tabs still run when an earlier download failed', async () => {
    const running = await release('running')
    await running.install()
    await running.activate()
    const failed = await release('failed', { served: { '/_nuxt/failed.js': 'cut off' } })
    await expect(failed.install()).rejects.toThrow('Bad file')
    const accepted = await release('accepted')
    await accepted.install()
    await accepted.activate()
    expect(await accepted.load(running.entry)).toBe('running')
  })

  it('leaves no cache behind when a download fails', async () => {
    const failed = await release('failed', { served: { '/_nuxt/failed.js': 'cut off' } })
    await expect(failed.install()).rejects.toThrow('Bad file')
    expect(stores.size).toBe(0)
  })

  it('downloads only the files that changed since the saved release', async () => {
    const files = { '/_nuxt/shared.js': 'shared', '/manifest.webmanifest': 'first' }
    const old = await release('old', { files })
    await old.install()
    await old.activate()
    const next = await release('next', { files: { ...files, '/manifest.webmanifest': 'second' } })
    await next.install()
    expect(next.downloads.sort()).toEqual(['/_nuxt/next.js', '/manifest.webmanifest'])
    expect(await next.load('/_nuxt/shared.js')).toBe('shared')
    expect(await next.load('/manifest.webmanifest')).toBe('second')
  })

  it('publishes a new release when only the public configuration in the page changes', async () => {
    const files = { '/_nuxt/app.js': 'app' }
    const first = await build(files, { feedbackEmail: 'old@example.org' })
    expect(await build(files, { feedbackEmail: 'old@example.org' })).toBe(first)
    const second = await build(files, { feedbackEmail: 'new@example.org' })
    expect(second).not.toBe(first)
    expect(second).not.toContain('new@example.org')
  })
})
