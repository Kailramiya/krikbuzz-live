const prefix = 'krikbuzz-',
  version = prefix + '2'
self.addEventListener('install', (e) =>
  e.waitUntil(
    (async () => {
      const cache = await caches.open(version)
      const page = await fetch('/', { cache: 'reload' })
      const urls = Array.from(
        (await page.clone().text()).matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g),
        (m) => m[1],
      )
      await cache.addAll([...urls, '/mark.svg', '/manifest.webmanifest'])
      await cache.put('/', page)
      await self.skipWaiting()
    })(),
  ),
)
self.addEventListener('activate', (e) =>
  e.waitUntil(
    (async () => {
      for (const k of await caches.keys())
        if (k.startsWith(prefix) && k !== version) await caches.delete(k)
      await self.clients.claim()
    })(),
  ),
)
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url)
  if (
    url.origin !== location.origin ||
    e.request.method !== 'GET' ||
    !/^\/(assets\/|mark\.svg|manifest\.webmanifest|$)/.test(url.pathname)
  )
    return
  e.respondWith(
    (async () => {
      const cache = await caches.open(version)
      try {
        const response = await fetch(e.request)
        if (response.ok) await cache.put(e.request, response.clone())
        return response
      } catch {
        return (await cache.match(e.request, { ignoreSearch: true })) || Response.error()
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
