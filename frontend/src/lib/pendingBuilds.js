// Builds started in this browser that have not been seen to finish yet, with
// the edit key the server sent when each one started. The key is sent only
// once, so if Vyskar is closed mid-build (a push says when it is done) the
// page that would have saved it to Your apps is gone. Saved here instead,
// the app is added to Your apps the next time Vyskar opens.
import { rememberApp } from './myApps.js'

const KEY = 'vyskar.pending'
// The server forgets a finished build after a day, so an older entry can
// never be settled.
const MAX_AGE_MS = 2 * 24 * 3600 * 1000
const MAX_PENDING = 20
const FINISHED = new Set(['succeeded', 'failed', 'rejected', 'cancelled'])
// The API's answer for a build it does not have (GET /api/jobs/{id}).
const JOB_GONE = 'job not found'

export function loadPending(now = Date.now()) {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) || '[]')
    if (!Array.isArray(list)) return []
    return list.filter(
      (item) => item && typeof item.jobId === 'string' && now - (item.startedAt || 0) < MAX_AGE_MS,
    )
  } catch {
    return []
  }
}

function save(list) {
  try {
    if (list.length) localStorage.setItem(KEY, JSON.stringify(list))
    else localStorage.removeItem(KEY)
  } catch {
    // storage blocked: only a build seen to finish on the page is remembered
  }
}

export function rememberPending(jobId, { editKey, prompt } = {}) {
  const others = loadPending().filter((item) => item.jobId !== jobId)
  save([{ jobId, editKey: editKey || null, prompt: prompt || '', startedAt: Date.now() }, ...others].slice(0, MAX_PENDING))
}

export function forgetPending(jobId) {
  save(loadPending().filter((item) => item.jobId !== jobId))
}

// Asks the server about each pending build. A live app goes into Your apps
// with its key; a build that stopped, or that the server no longer has, is
// dropped; one still running, or that could not be checked, stays for next
// time. Returns true when Your apps changed.
export async function settlePending(getJob) {
  let changed = false
  for (const item of loadPending()) {
    let job
    try {
      job = await getJob(item.jobId)
    } catch (error) {
      // Gone after a server restart or a day after it finished. Any other
      // trouble may pass, so the build is asked about again next time.
      if (error?.message === JOB_GONE) forgetPending(item.jobId)
      continue
    }
    if (!FINISHED.has(job?.status)) continue
    if (job.status === 'succeeded' && job.app_name) {
      rememberApp({
        name: job.app_name,
        url: job.deploy_url,
        editKey: job.editable ? item.editKey : null,
        prompt: item.prompt,
      })
      changed = true
    }
    forgetPending(item.jobId)
  }
  return changed
}
