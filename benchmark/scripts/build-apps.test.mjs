// Unit tests for polling a build in build-apps.mjs. No backend, builds or
// keys: the job views are made up and nothing waits.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { FINISHED, POLL_TRIES, waitForJob } from './build-apps.mjs'

const noWait = async () => {}

// A getJob that answers with each item in turn: a job view, or an error to throw.
function answers(...items) {
  let i = 0
  const getJob = async () => {
    const item = items[Math.min(i, items.length - 1)]
    i += 1
    if (item instanceof Error) throw item
    return item
  }
  getJob.calls = () => i
  return getJob
}

function failure(message, passing) {
  return Object.assign(new Error(message), { passing })
}

test('every finished status in the backend ends the wait', () => {
  // backend/api/jobs.py FINISHED_STATUSES
  for (const status of ['succeeded', 'failed', 'rejected', 'cancelled']) {
    assert.ok(FINISHED.has(status), status)
  }
})

test('a cancelled build ends the wait instead of polling for ever', async () => {
  const getJob = answers({ status: 'running', stage: 'building' }, { status: 'cancelled', reason: 'Cancelled' })
  const job = await waitForJob('j1', { getJob, wait: noWait })
  assert.equal(job.status, 'cancelled')
  assert.equal(getJob.calls(), 2)
})

test('each new stage is reported once', async () => {
  const stages = []
  const getJob = answers(
    { status: 'running', stage: 'analysing' },
    { status: 'running', stage: 'analysing' },
    { status: 'running', stage: 'building' },
    { status: 'succeeded', stage: 'done' },
  )
  await waitForJob('j1', { getJob, wait: noWait, onStage: (s) => stages.push(s) })
  assert.deepEqual(stages, ['analysing', 'building', 'done'])
})

test('a failed poll that may pass is tried again', async () => {
  const retries = []
  const getJob = answers(
    { status: 'running' },
    failure('could not be reached', true),
    failure('returned 502', true),
    { status: 'succeeded', deploy_url: 'https://x.vercel.app' },
  )
  const job = await waitForJob('j1', {
    getJob,
    wait: noWait,
    onRetry: (error, failures) => retries.push(failures),
  })
  assert.equal(job.status, 'succeeded')
  assert.deepEqual(retries, [1, 2])
})

test('a good poll starts the count of failures again', async () => {
  const flaky = failure('returned 503', true)
  const items = []
  for (let round = 0; round < 3; round += 1) {
    for (let i = 0; i < POLL_TRIES - 1; i += 1) items.push(flaky)
    items.push({ status: 'running' })
  }
  items.push({ status: 'succeeded' })
  const job = await waitForJob('j1', { getJob: answers(...items), wait: noWait })
  assert.equal(job.status, 'succeeded')
})

test('too many failed polls in a row give up with the last error', async () => {
  const getJob = answers(failure('returned 503', true))
  await assert.rejects(waitForJob('j1', { getJob, wait: noWait }), /returned 503/)
  assert.equal(getJob.calls(), POLL_TRIES)
})

test('a failure that will not pass, such as a lost build, ends the wait at once', async () => {
  const getJob = answers({ status: 'running' }, failure('job not found', false))
  await assert.rejects(waitForJob('j1', { getJob, wait: noWait }), /job not found/)
  assert.equal(getJob.calls(), 2)
})

test('it waits pollMs before each poll', async () => {
  const waits = []
  const getJob = answers({ status: 'running' }, { status: 'failed' })
  await waitForJob('j1', { getJob, pollMs: 1234, wait: async (ms) => waits.push(ms) })
  assert.deepEqual(waits, [1234, 1234])
})
