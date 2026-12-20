// Tablet DAW fork: offline app shell. HTML is network-first so updates land
// immediately; hashed /assets/ files are immutable so cache-first is safe.
// Cloud content and wclap plugin pages are never cached here (wclap has its
// own scoped worker). Cached responses keep their COOP/COEP headers, so
// cross-origin isolation (SharedArrayBuffer/AudioWorklet) survives offline.
const CACHE = "tablet-daw-v21"
const SHELL = ["/", "/index.html", "/manifest.webmanifest", "/favicon.svg", "/logo.png"]

self.addEventListener("install", event => {
    event.waitUntil(caches.open(CACHE)
        .then(cache => cache.addAll(SHELL))
        .then(() => self.skipWaiting()))
})

self.addEventListener("activate", event => {
    event.waitUntil(caches.keys()
        .then(keys => Promise.all(keys.filter(key => key !== CACHE).map(key => caches.delete(key))))
        .then(() => self.clients.claim()))
})

self.addEventListener("fetch", event => {
    const request = event.request
    if (request.method !== "GET" || request.headers.has("range")) {return}
    const url = new URL(request.url)
    if (url.origin !== self.location.origin) {return}
    if (url.pathname.startsWith("/cloud-assets/") || url.pathname.startsWith("/cloud-api/")
        || url.pathname.startsWith("/wclap/") || url.pathname === "/sw.js") {return}
    if (url.pathname.endsWith(".html") && url.pathname !== "/index.html") {return}
    const isHtml = request.mode === "navigate" || url.pathname === "/" || url.pathname === "/index.html"
    if (isHtml) {
        event.respondWith(fetch(request)
            .then(response => {
                const copy = response.clone()
                caches.open(CACHE).then(cache => cache.put("/index.html", copy))
                return response
            })
            .catch(() => caches.match("/index.html")))
        return
    }
    if (url.pathname.startsWith("/assets/")) {
        event.respondWith(caches.match(request).then(cached => cached ?? fetch(request).then(response => {
            if (response.ok) {
                const copy = response.clone()
                caches.open(CACHE).then(cache => cache.put(request, copy))
            }
            return response
        })))
        return
    }
    event.respondWith(caches.match(request).then(cached => {
        const network = fetch(request).then(response => {
            if (response.ok) {
                const copy = response.clone()
                caches.open(CACHE).then(cache => cache.put(request, copy))
            }
            return response
        }).catch(() => cached)
        return cached ?? network
    }))
})
