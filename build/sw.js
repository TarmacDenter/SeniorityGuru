/* global VERSION, ASSETS */
const prefix = 'seniorityguru-shell-'
const release = prefix + VERSION
// Names the release that last took control. Its name must not start with the prefix.
const state = 'seniorityguru-active'

// A saved copy is reused only when its bytes match this release.
async function reuse(path) {
  const saved = await caches.match(path)
  if (!saved) return
  const digest = await crypto.subtle.digest('SHA-256', await saved.clone().arrayBuffer())
  if ('sha256-' + btoa(String.fromCharCode(...new Uint8Array(digest))) === ASSETS[path]) return saved
}

async function download() {
  const cache = await caches.open(release)
  // Save the page last. A rollback can reuse an already complete release.
  if (await cache.match('/')) return
  const page = await fetch('/', { cache: 'no-store', redirect: 'error' })
  if (!page.ok) throw new Error('Unable to load the app')
  const html = await page.clone().text()
  const paths = html.match(/\/_nuxt\/[^"'\s<>()?#\\]+\.(?:js|css)\b/g) ?? []
  if (!paths.some(path => path.endsWith('.js')) || paths.some(path => !ASSETS[path])) {
    throw new Error('Page does not match this release')
  }

  const missing = []
  await Promise.all(Object.keys(ASSETS).map(async (path) => {
    const saved = await reuse(path)
    if (saved) await cache.put(path, saved)
    else missing.push(path)
  }))
  // Integrity rejects truncated files and HTTP 200 error pages.
  await cache.addAll(missing.map(path =>
    new Request(path, { integrity: ASSETS[path], cache: 'no-store', redirect: 'error' }),
  ))
  await cache.put('/', page)
}

async function install() {
  try {
    await download()
  } catch (error) {
    await caches.delete(release)
    throw error
  }
}

self.addEventListener('install', event => event.waitUntil(install()))
self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') event.waitUntil(self.skipWaiting())
})

async function activate() {
  await self.clients.claim()
  const active = await caches.open(state)
  const previous = await (await active.match('/active'))?.text()
  await active.put('/active', new Response(release))
  if (self.registration.installing || self.registration.waiting) return
  // Another open tab can still request lazy chunks from the release that was active.
  // The newest other cache can be a release that was downloaded but never used.
  const names = await caches.keys()
  await Promise.all(names
    .filter(name => name.startsWith(prefix) && name !== release && name !== previous)
    .map(name => caches.delete(name)))
}

self.addEventListener('activate', event => event.waitUntil(activate()))

async function serve(request, path) {
  const cache = await caches.open(release)
  const saved = await cache.match(path)
  if (saved) return saved
  if (path.startsWith('/_nuxt/')) {
    const previous = await caches.match(path)
    if (previous) return previous
  }
  return fetch(request)
}

self.addEventListener('fetch', (event) => {
  const request = event.request
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== self.location.origin) return
  if (request.mode === 'navigate' && !url.pathname.startsWith('/api/') && !/\.[^/]+$/.test(url.pathname)) {
    event.respondWith(serve(request, '/'))
  } else if (ASSETS[url.pathname] || url.pathname.startsWith('/_nuxt/')) {
    event.respondWith(serve(request, url.pathname))
  }
})
