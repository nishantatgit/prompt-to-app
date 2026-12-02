// The admin page's token and its one request.
//
// The token lives in sessionStorage only: it is gone when the tab closes and
// is never written to localStorage or sent anywhere but the API.

import { UNREACHABLE, errorMessage } from './errors.js'

const API_BASE = import.meta.env.VITE_API_URL || ''
const KEY = 'vyskar-admin-token'

export function loadToken() {
  try {
    return sessionStorage.getItem(KEY) || ''
  } catch {
    return ''
  }
}

export function saveToken(token) {
  try {
    if (token) sessionStorage.setItem(KEY, token)
    else sessionStorage.removeItem(KEY)
  } catch {
    // Storage blocked: the token still works until the page reloads.
  }
}

// app.vyskar.com/admin, with or without a trailing slash.
export function isAdminPage() {
  return window.location.pathname.replace(/\/+$/, '') === '/admin'
}

export class NotAllowed extends Error {}

// Browsers refuse to send a header with a character past Latin-1, such as a
// zero-width space or a curly quote picked up when pasting from a chat app:
// fetch throws before anything is sent, which looked like Vyskar being down.
// No admin token has such a character, so it is a wrong token.
const sendable = (token) => [...token].every((c) => c.codePointAt(0) <= 0xff)
export const ODD_CHARACTER =
  'That token has a character no token has, often from copying it out of a chat. Type or paste it again.'

// Feedback and waitlist entries, newest first.
export async function getFeedback(token) {
  if (!sendable(token)) throw new NotAllowed(ODD_CHARACTER)
  let res
  try {
    res = await fetch(`${API_BASE}/api/admin/feedback`, {
      headers: { Authorization: `Bearer ${token}` },
    })
  } catch {
    // No signal or the API is down: say so, not the browser's "Failed to fetch".
    throw new Error(UNREACHABLE)
  }
  const body = await res.json().catch(() => ({}))
  if (res.status === 401) throw new NotAllowed('That token was not accepted.')
  if (!res.ok) throw new Error(errorMessage(body, res.status))
  const rows = Array.isArray(body.feedback) ? body.feedback : []
  return [...rows].sort((a, b) => (b.created || 0) - (a.created || 0))
}

export function formatCost(usd) {
  if (typeof usd !== 'number') return ''
  return usd < 0.01 ? `$${usd.toFixed(4)}` : `$${usd.toFixed(2)}`
}

// The backend's confidence is already a percentage (0 to 100, one decimal),
// the same number the build screen shows.
export function formatConfidence(percent) {
  if (typeof percent !== 'number' || !Number.isFinite(percent)) return ''
  return `${Math.round(percent)}%`
}

export function formatWhen(seconds) {
  if (!seconds) return ''
  return new Date(seconds * 1000).toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
}
