import { Component } from 'react'

// Catches a crash while drawing the page, so people see what happened and a
// way back instead of a blank screen. The apps list lives in this browser, so
// a reload loses nothing. Also covers a page left open across a release,
// whose old files are gone when it asks for them (such as /admin's chunk).
export default class ErrorBoundary extends Component {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error, info) {
    console.error('Vyskar could not draw this page', error, info?.componentStack)
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <main className="flex min-h-screen items-center justify-center bg-ink px-6 text-fg">
        <div role="alert" className="flex max-w-md flex-col gap-4 rounded-2xl border border-line bg-card p-6">
          <h1 className="font-display text-xl font-bold">Something went wrong on this page.</h1>
          <p className="text-muted">
            Reloading usually fixes it. Your apps are saved in this browser, so they are still there after the
            reload.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="min-h-11 self-start rounded-full bg-accent px-7 font-semibold text-on-accent"
          >
            Reload
          </button>
        </div>
      </main>
    )
  }
}
