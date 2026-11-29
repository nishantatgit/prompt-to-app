// Microsoft Clarity: heatmaps and session recordings.
//
// Loads only in production builds, and only when VITE_CLARITY_PROJECT_ID is
// set (in .env.production). Anything marked data-clarity-mask is never
// recorded: the API key field, and a bought build's payment ID, which moves
// those builds to any browser. Clarity masks typed input on its own, but not
// text on the page, so put the mark on any secret the page shows.

export function loadClarity(projectId = import.meta.env.VITE_CLARITY_PROJECT_ID) {
  if (!import.meta.env.PROD || !projectId || typeof window === 'undefined') return
  if (window.clarity) return

  // Clarity's own loader: queue calls until the script arrives.
  window.clarity = function (...args) {
    ;(window.clarity.q = window.clarity.q || []).push(args)
  }
  const script = document.createElement('script')
  script.async = true
  script.src = `https://www.clarity.ms/tag/${encodeURIComponent(projectId)}`
  document.head.appendChild(script)
}
