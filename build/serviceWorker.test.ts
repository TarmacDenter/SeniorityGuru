// @vitest-environment node
import { createHash } from 'node:crypto'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'
import { writeServiceWorker } from './serviceWorker'

async function release(version: string, payload = version) {
  const dir = await mkdtemp(join(tmpdir(), 'guru-'))
  const path = `/_nuxt/${version}.js`
  const page = `<script src="${path}"></script>`
  const saved = new Map<string, Response>()
  const listeners: Record<string, (event: any) => void> = {}
  const cache = {
    match: (key: string) => saved.get(key),
    async addAll(requests: Request[]) {
      for (const request of requests) {
        const actual = 'sha256-' + createHash('sha256').update(payload).digest('base64')
        if (request.integrity !== actual) throw new Error('Bad file')
        saved.set(new URL(request.url).pathname, new Response(payload))
      }
    },
    put: (key: string, response: Response) => saved.set(key, response),
  }
  try {
    await mkdir(join(dir, '_nuxt'))
    await writeFile(join(dir, path), version)
    await writeServiceWorker(dir)
    runInNewContext(await readFile(join(dir, 'sw.js'), 'utf8'), {
      URL,
      Request: class extends Request {
        constructor(url: string, init: RequestInit) {
          super(new URL(url, 'https://example.org'), init)
        }
      },
      fetch: () => new Response(page),
      caches: { open: () => cache },
      self: {
        location: { origin: 'https://example.org' },
        addEventListener: (name: string, fn: typeof listeners[string]) => { listeners[name] = fn },
      },
    })
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
  return {
    saved,
    install: () => new Promise(resolve => listeners.install!({ waitUntil: resolve })),
    navigate: () => new Promise<Response>(resolve => listeners.fetch!({
      request: { method: 'GET', mode: 'navigate', url: 'https://example.org/dashboard' },
      respondWith: resolve,
    })),
  }
}

describe('service worker', () => {
  it('keeps the dashboard available when the next release fails integrity checks', async () => {
    const old = await release('old')
    await old.install()
    const next = await release('next', '<html>network error</html>')
    await expect(next.install()).rejects.toThrow('Bad file')
    expect(next.saved.has('/')).toBe(false)
    expect(await old.navigate()).toBe(old.saved.get('/'))
    expect(old.saved.has('/_nuxt/old.js')).toBe(true)
  })
})
