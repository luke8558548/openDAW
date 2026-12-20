import {panic, TimeSpan} from "@opendaw/lib-std"
import {network, Promises, RetryOption} from "@opendaw/lib-runtime"

const AttemptTimeout = TimeSpan.seconds(10)
const RetryInterval = TimeSpan.seconds(1)

// Tablet DAW fork: bounded, a permanently failing index must reject so callers can fall back
const MaxAttempts = 5
const BoundedRetry = (url: string): RetryOption => {
    let attempts = 0
    return {
        retry: (reason: unknown, exec: () => void): boolean => {
            attempts++
            if (attempts >= MaxAttempts) {
                console.warn(`[ProjectLoad] index '${url}' failed ${attempts} times, giving up: ${reason}`)
                return false
            }
            console.debug(`[ProjectLoad] index '${url}' failed: ${reason} > will retry in ${RetryInterval.toString()}`)
            setTimeout(exec, RetryInterval.millis())
            return true
        }
    }
}

// The published index is the catalogue and project loading waits for it: a silent request is aborted
// after AttemptTimeout and retried a bounded number of times, then rejects so the UI can fall back.
export const fetchIndex = (url: string, headers: RequestInit): Promise<unknown> =>
    Promises.retry(() => network
        .limitFetch(`${url}?v=${Date.now()}`, {
            ...headers, cache: "no-cache", signal: AbortSignal.timeout(AttemptTimeout.millis())
        })
        .then(response => response.ok ? response.json() : panic(`${response.status} ${response.statusText}`)),
        BoundedRetry(url))
