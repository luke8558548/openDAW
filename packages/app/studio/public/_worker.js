// Tablet DAW fork: Cloudflare Pages advanced-mode worker.
//
// Two jobs:
// 1. Same-origin proxy for openDAW cloud content. assets.opendaw.studio and
//    api.opendaw.studio only send CORS headers for opendaw.studio origins, so
//    instruments/samples/soundfonts/presets could never load from
//    tablet-daw.pages.dev. The studio fetches /cloud-assets/* and
//    /cloud-api/* instead (see src/opendaw-api/AssetRoot.ts) and we forward
//    them server-side, where CORS does not apply.
// 2. Cross-origin isolation headers on every response (SharedArrayBuffer /
//    AudioWorklet need them). Note: with _worker.js present, Cloudflare
//    ignores _headers and _redirects, so the SPA fallback lives here too.
const ISOLATION_HEADERS = {
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Embedder-Policy": "require-corp",
    "Cross-Origin-Resource-Policy": "cross-origin"
}

const PROXIES = [
    ["/cloud-assets/", "https://assets.opendaw.studio/"],
    ["/cloud-api/", "https://api.opendaw.studio/"]
]

const withIsolation = (response) => {
    const headers = new Headers(response.headers)
    for (const [name, value] of Object.entries(ISOLATION_HEADERS)) {
        headers.set(name, value)
    }
    return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers
    })
}

export default {
    async fetch(request, env) {
        const url = new URL(request.url)
        for (const [prefix, target] of PROXIES) {
            if (url.pathname.startsWith(prefix)) {
                const upstream = target + url.pathname.slice(prefix.length) + url.search
                const headers = new Headers()
                for (const name of ["Authorization", "Range", "If-Range", "If-None-Match", "If-Modified-Since"]) {
                    const value = request.headers.get(name)
                    if (value) headers.set(name, value)
                }
                const response = await fetch(upstream, {
                    method: request.method === "HEAD" ? "HEAD" : "GET",
                    headers,
                    cf: {cacheEverything: true, cacheTtl: 86400}
                })
                return withIsolation(response)
            }
        }
        let response = await env.ASSETS.fetch(request)
        if (response.status === 404 && request.method === "GET"
            && (request.headers.get("Accept") || "").includes("text/html")) {
            response = await env.ASSETS.fetch(new URL("/index.html", url))
        }
        response = withIsolation(response)
        if (url.pathname === "/" || url.pathname === "/index.html" || url.pathname === "/sw.js") {
            const headers = new Headers(response.headers)
            headers.set("Cache-Control", "no-cache")
            response = new Response(response.body, {status: response.status, statusText: response.statusText, headers})
        }
        return response
    }
}
