// Tablet DAW fork: upstream asset hosts only allow opendaw.studio origins (CORS), other origins use the same-origin proxy in public/_worker.js
const isUpstreamOrigin = (): boolean =>
    typeof location === "undefined"
    || location.hostname === "localhost"
    || location.hostname.endsWith("opendaw.studio")

export const assetRoot = (): string =>
    isUpstreamOrigin() ? "https://assets.opendaw.studio" : "/cloud-assets"

export const apiRoot = (): string =>
    isUpstreamOrigin() ? "https://api.opendaw.studio" : "/cloud-api"
