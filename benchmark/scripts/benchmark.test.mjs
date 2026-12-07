// Unit tests for the benchmark runner's test step. No builds, no backend and
// no Playwright: the Playwright run is replaced by a stub that writes (or
// does not write) a results file.
//
//   node --test 'scripts/*.test.mjs'

import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, test } from 'node:test'
import { runTests } from './benchmark.mjs'

let dir

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'benchmark-'))
})

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true })
})

const app = (id) => ({ id, slug: `app-${id}` })
const resultsFile = () => path.join(dir, 'results.json')

// A Playwright run that writes these results, like the json reporter does.
function writes(results) {
  const commands = []
  const run = (command) => {
    commands.push(command)
    fs.writeFileSync(resultsFile(), JSON.stringify(results))
  }
  return { run, commands }
}

// A Playwright run that crashes before writing anything.
function writesNothing() {
  const commands = []
  return { run: (command) => commands.push(command), commands }
}

test('runs only the tests of the apps asked for and returns their results', () => {
  const playwright = writes({ suites: [{ title: 'app 3' }] })
  const results = runTests([app(3), app(12)], { dir, run: playwright.run })
  assert.deepEqual(results, { suites: [{ title: 'app 3' }] })
  assert.equal(playwright.commands.length, 1)
  assert.match(playwright.commands[0], /--grep "@app03\|@app12"/)
})

test('never hands back the previous run results when Playwright wrote none', () => {
  fs.writeFileSync(resultsFile(), JSON.stringify({ suites: [{ title: 'the app before' }] }))
  const results = runTests([app(4)], { dir, required: false, run: writesNothing().run })
  assert.equal(results, null)
  assert.equal(fs.existsSync(resultsFile()), false)
})

test('throws when results are required and Playwright wrote none', () => {
  fs.writeFileSync(resultsFile(), JSON.stringify({ suites: [] }))
  assert.throws(
    () => runTests([app(4)], { dir, run: writesNothing().run }),
    /Playwright did not write .*results\.json/,
  )
})

test('each app gets its own results when apps are tested one after another', () => {
  const first = runTests([app(1)], { dir, run: writes({ suites: [{ title: 'one' }] }).run })
  const second = runTests([app(2)], { dir, required: false, run: writesNothing().run })
  const third = runTests([app(3)], { dir, run: writes({ suites: [{ title: 'three' }] }).run })
  assert.deepEqual(first.suites, [{ title: 'one' }])
  assert.equal(second, null)
  assert.deepEqual(third.suites, [{ title: 'three' }])
})
