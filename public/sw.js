const prefix = 'krikbuzz-'
const version = prefix + '__REVISION__'
const shell = ['/', '/mark.svg', '/manifest.webmanifest', ...'__ASSETS__']
self.addEventListener('install', (event) =>
  event.waitUntil(
    (async () => {
      const cache = await caches.open(version)
      await cache.addAll(shell.map((url) => new Request(url, { cache: 'reload' })))
      await self.skipWaiting()
    })(),
  ),
)
self.addEventListener('activate', (event) =>
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        if (key.startsWith(prefix) && key !== version) await caches.delete(key)
      }
      await self.clients.claim()
    })(),
  ),
)
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  if (
    url.origin !== location.origin ||
    event.request.method !== 'GET' ||
    !shell.includes(url.pathname)
  )
    return
  event.respondWith(
    (async () => {
      // All replay links share one shell. Private API responses never enter Cache Storage.
      const cached = await caches.match(url.pathname, { cacheName: version }).catch(() => undefined)
      if (cached && url.pathname !== '/') return cached
      try {
        const response = await fetch(event.request)
        return response.status >= 500 && cached ? cached : response
      } catch {
        return cached || Response.error()
      }
    })(),
  )
})

self.addEventListener('push', (event) => {
  if (!event.data) return
  const { title, body, seq, cycle } = event.data.json()
  event.waitUntil(
    (async () => {
      await self.registration.showNotification(title, {
        body,
        icon: '/mark.svg',
        tag: 'wicket-' + seq,
        data: { cycle, seq },
      })
      for (const w of await self.clients.matchAll({ type: 'window', includeUncontrolled: true }))
        w.postMessage({ type: 'wicket-alert', seq, cycle, body })
    })(),
  )
})
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      const existing = windows.find((w) => new URL(w.url).origin === self.location.origin)
      const target = '/?ball=' + encodeURIComponent(event.notification.data.seq)
      if (existing) {
        await existing.navigate(target)
        return existing.focus()
      }
      await self.clients.openWindow(target)
    })(),
  )
})
