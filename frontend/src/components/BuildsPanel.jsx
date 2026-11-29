import { useState } from 'react'
import { joinWaitlist } from '../lib/api.js'
import FeedbackForm from './FeedbackForm.jsx'

// Free builds left, or, when they are used up: feedback for more, and a
// way to get paid builds (the packs when buying is on, else an email list).
export default function BuildsPanel({ trial, credits, bonusBuilds, onBonus, paidAllowed = true, ownKeys = true }) {
  const [email, setEmail] = useState('')
  const [joined, setJoined] = useState(false)
  const [error, setError] = useState('')
  const [joining, setJoining] = useState(false)
  const left = trial.builds_left

  async function join(e) {
    e.preventDefault()
    // One email per tap: a second tap while the first is on its way would
    // send it twice.
    if (joining) return
    setJoining(true)
    setError('')
    try {
      await joinWaitlist(email.trim())
      setJoined(true)
    } catch (err) {
      setError(err.message)
    } finally {
      setJoining(false)
    }
  }

  if (left > 0 && trial.paused) {
    return (
      <section aria-labelledby="builds-title" className="rounded-2xl border border-line bg-card p-6">
        <h2 id="builds-title" className="font-display text-lg font-bold">
          Free builds are paused
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          {ownKeys ? 'Add your own AI key below to build now.' : 'Try again a little later.'} Your {left} free {left === 1 ? 'build is' : 'builds are'} kept for later.
        </p>
      </section>
    )
  }

  if (left > 0) {
    return (
      <section aria-labelledby="builds-title" className="rounded-2xl border border-line bg-card p-6">
        <h2 id="builds-title" className="font-display text-lg font-bold">
          You have {left} free {left === 1 ? 'build' : 'builds'}
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          No AI key needed. Each new app or change uses one.
        </p>
      </section>
    )
  }

  return (
    <section aria-labelledby="builds-title" className="flex flex-col gap-5 rounded-2xl border border-line bg-card p-6">
      <div>
        <h2 id="builds-title" className="font-display text-lg font-bold">You've used your free builds</h2>
        <p className="mt-2 text-sm leading-relaxed text-muted">Thanks for trying Vyskar!</p>
      </div>

      {trial.bonus_available && (
        <div className="flex flex-col gap-3">
          <p className="font-semibold">Tell us how it went and get {bonusBuilds} more builds.</p>
          <FeedbackForm withRating={false} withEmail autoOpen bonus={bonusBuilds} onBonus={onBonus} />
        </div>
      )}

      {paidAllowed && !credits.enabled && (
        <div className="flex flex-col gap-2 border-t border-line pt-5">
          <p className="text-sm text-muted">Want more builds? Paid packs are coming soon.</p>
          {joined ? (
            <p className="text-sm text-accent">You're on the list. We'll email you first.</p>
          ) : (
            <form onSubmit={join} className="flex flex-col gap-2 sm:flex-row">
              <label htmlFor="waitlist-email" className="sr-only">Email</label>
              <input
                id="waitlist-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                autoComplete="email"
                className="min-h-11 flex-1 rounded-xl border border-wall bg-ink px-3 text-base text-fg placeholder:text-dim"
              />
              <button
                type="submit"
                disabled={joining}
                className="min-h-11 rounded-full border border-wall px-5 text-sm text-fg disabled:opacity-60"
              >
                {joining ? 'Adding...' : 'Tell me'}
              </button>
            </form>
          )}
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        </div>
      )}
    </section>
  )
}
