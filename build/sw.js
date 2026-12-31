/* global VERSION, ASSETS */
const prefix = 'seniorityguru-shell-'
const release = prefix + VERSION

async function install() {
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

  // addAll is atomic. Integrity rejects truncated files and HTTP 200 error pages.
  await cache.addAll(Object.entries(ASSETS).map(([path, integrity]) =>
    new Request(path, { integrity, cache: 'no-store', redirect: 'error' }),
  ))
  await cache.put('/', page)
}

self.addEventListener('install', event => event.waitUntil(install()))
self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') event.waitUntil(self.skipWaiting())
})

async function activate() {
  await self.clients.claim()
  const names = await caches.keys()
  if (self.registration.installing || self.registration.waiting) return
  const old = names.filter(name => name.startsWith(prefix) && name !== release)
  // Another open tab can still request lazy chunks from the previous bundle.
  await Promise.all(old.slice(0, -1).map(name => caches.delete(name)))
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
