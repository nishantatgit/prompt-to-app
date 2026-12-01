// The service worker registration, once its worker is active.
//
// Subscribing to push and showing a notification through the registration
// both fail while the worker is still installing. On a first visit that is
// the state when someone starts a build straight away: the worker was
// registered on load and is still caching the app. So this waits for it,
// up to waitMs, and gives null if there is no worker or it is not ready in
// time.
export async function activeRegistration(waitMs = 10000) {
  const container = typeof navigator !== 'undefined' ? navigator.serviceWorker : undefined
  if (!container) return null
  const registration = await container.getRegistration()
  if (!registration) return null
  if (registration.active) return registration
  if (waitMs <= 0) return null
  let timer
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve(null), waitMs)
  })
  try {
    const ready = await Promise.race([container.ready, timeout])
    return ready?.active ? ready : null
  } finally {
    clearTimeout(timer)
  }
}
