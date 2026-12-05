// Builds benchmark apps with Vyskar and records where each one was deployed.
//
//   node scripts/build-apps.mjs --level 1
//   node scripts/build-apps.mjs --ids 3,4
//
// Settings come from environment variables, so no key is ever written to disk:
//   LLM_API_KEY   your provider key (required)
//   PROVIDER      anthropic or openai (default anthropic)
//   VYSKAR_API    backend address (default http://localhost:8000)
//
// Writes:
//   deployments.json          the URL of each app built in this run
//   results/latest/builds.json   status, confidence, timing and model cost per app

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const API = (process.env.VYSKAR_API || 'http://localhost:8000').replace(/\/$/, '')
const PROVIDER = process.env.PROVIDER || 'anthropic'
const KEY = process.env.LLM_API_KEY
const POLL_MS = Number(process.env.POLL_MS || 10_000)
// The same as FINISHED_STATUSES in backend/api/jobs.py. A status missing here
// keeps the run polling until GitHub stops it at the job's time limit.
export const FINISHED = new Set(['succeeded', 'failed', 'rejected', 'cancelled'])
// Polls in a row that may fail before an app counts as an error: a dropped
// connection or a 5xx, such as the API restarting, is often gone a poll later.
export const POLL_TRIES = 6

function readJson(file) {
  return JSON.parse(fs.readFileSync(path.join(root, file), 'utf-8'))
}

function writeJson(file, data) {
  const full = path.join(root, file)
  fs.mkdirSync(path.dirname(full), { recursive: true })
  fs.writeFileSync(full, JSON.stringify(data, null, 2) + '\n')
}

export function pickApps(argv) {
  const apps = readJson('apps.json')
  const flag = (name) => {
    const i = argv.indexOf(name)
    return i === -1 ? undefined : argv[i + 1]
  }
  const level = flag('--level')
  const ids = flag('--ids')
  if (level) return apps.filter((a) => a.level === Number(level))
  if (ids) {
    const wanted = new Set(ids.split(',').map(Number))
    return apps.filter((a) => wanted.has(a.id))
  }
  throw new Error('Choose apps with --level N or --ids 1,2,3')
}

async function api(route, options) {
  let res
  try {
    res = await fetch(`${API}${route}`, options)
  } catch (error) {
    throw Object.assign(new Error(`${route} could not be reached: ${error.message}`), { passing: true })
  }
  const body = await res.json().catch(() => ({}))
  if (!res.ok) {
    // 5xx may pass; 4xx won't, such as a 404 for a build lost to a restart.
    throw Object.assign(new Error(body.detail || `${route} returned ${res.status}`), {
      passing: res.status >= 500,
    })
  }
  return body
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

// Polls a job until it finishes and returns its last view. A failed poll that
// may pass is tried again, up to `tries` in a row, so one hiccup does not
// mark an app as an error while its build goes on (and the next app's build
// starts beside it). Other failures end the wait at once.
export async function waitForJob(
  jobId,
  { getJob, wait = sleep, pollMs = POLL_MS, tries = POLL_TRIES, onStage = () => {}, onRetry = () => {} },
) {
  let lastStage
  let failures = 0
  for (;;) {
    await wait(pollMs)
    let job
    try {
      job = await getJob(jobId)
    } catch (error) {
      failures += 1
      if (!error.passing || failures >= tries) throw error
      onRetry(error, failures)
      continue
    }
    failures = 0
    if (job.stage && job.stage !== lastStage) {
      onStage(job.stage)
      lastStage = job.stage
    }
    if (FINISHED.has(job.status)) return job
  }
}

async function buildOne(app) {
  const started = Date.now()
  const { job_id } = await api('/api/build', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt: app.prompt, provider: PROVIDER, api_key: KEY }),
  })
  console.log(`#${app.id} ${app.slug}: job ${job_id}`)

  const job = await waitForJob(job_id, {
    getJob: (id) => api(`/api/jobs/${encodeURIComponent(id)}`),
    onStage: (stage) => console.log(`#${app.id} ${app.slug}: ${stage}`),
    onRetry: (error, failures) =>
      console.log(`#${app.id} ${app.slug}: poll ${failures} of ${POLL_TRIES} failed (${error.message}), trying again`),
  })

  return {
    id: app.id,
    slug: app.slug,
    job_id,
    status: job.status,
    reason: job.reason,
    deploy_url: job.deploy_url || '',
    confidence: job.confidence ?? null,
    database_name: job.database_name || '',
    test_summary: job.test_summary || '',
    seconds: Math.round((Date.now() - started) / 1000),
    // What the build cost on the model key: tokens per model and US dollars.
    usage: job.usage ?? null,
    cost_usd: job.usage?.cost_usd ?? null,
  }
}

// Build every app in order, then record the URLs. Returns one entry per app.
// afterEach(app, build) runs once each app is built, before the next starts.
export async function buildAll(apps, afterEach = async () => {}) {
  if (!KEY) throw new Error('Set LLM_API_KEY to your provider key first.')
  console.log(`Building ${apps.length} apps with ${PROVIDER} via ${API}\n`)

  const builds = []
  for (const app of apps) {
    try {
      builds.push(await buildOne(app))
    } catch (error) {
      builds.push({ id: app.id, slug: app.slug, status: 'error', reason: error.message, deploy_url: '' })
    }
    const last = builds.at(-1)
    console.log(`#${app.id} ${app.slug}: ${last.status} ${last.deploy_url || last.reason}\n`)
    const deployments = readJson('deployments.json')
    deployments[String(last.id)] = last.deploy_url
    writeJson('deployments.json', deployments)
    await afterEach(app, last)
  }

  // Keep other apps' URLs. An app that failed this run gets an empty URL, so
  // the tests skip it instead of testing an old deploy.
  const deployments = readJson('deployments.json')
  for (const b of builds) deployments[String(b.id)] = b.deploy_url
  writeJson('deployments.json', deployments)
  writeJson('results/latest/builds.json', builds)

  console.table(
    builds.map(({ id, slug, status, confidence, seconds, cost_usd }) => ({ id, slug, status, confidence, seconds, cost_usd })),
  )
  const costs = builds.map((b) => b.cost_usd).filter((c) => typeof c === 'number')
  if (costs.length) {
    const total = costs.reduce((a, b) => a + b, 0)
    console.log(`Model cost: $${total.toFixed(2)} for ${costs.length} builds, $${(total / costs.length).toFixed(3)} per build`)
  }
  return builds
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  buildAll(pickApps(process.argv.slice(2))).catch((error) => {
    console.error(error.message)
    process.exit(1)
  })
}
