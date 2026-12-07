// Checks that the benchmark's specs load and cover every app, without opening
// a browser or calling any model:
//
//   node scripts/check-specs.mjs
//
// A benchmark run builds and deploys every app before it runs the specs, so a
// spec that does not load, or one that checks the wrong app, is only found
// after the model has been paid for. This finds both in a few seconds:
//
// - every spec file loads (no syntax or import errors)
// - every app in apps.json has common tests and its own specific tests
// - each tests/apps/NN-*.spec.ts file tests app NN and only app NN, since the
//   score and the --grep @appNN filter go by the tag, not the file name
// - every specific test is tagged with its app's level, so --grep @levelN finds it

import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

export function appTag(id) {
  return `app${String(id).padStart(2, '0')}`
}

// Every test in Playwright's JSON listing, with its file (relative to tests/)
// and tags.
export function listedTests(report) {
  const tests = []
  const walk = (suite) => {
    for (const spec of suite.specs ?? []) {
      tests.push({ file: spec.file, title: spec.title, tags: spec.tags ?? [] })
    }
    for (const child of suite.suites ?? []) walk(child)
  }
  for (const suite of report.suites ?? []) walk(suite)
  return tests
}

// The problems found, as plain sentences. Empty when all is well.
export function findProblems(apps, report) {
  const problems = []
  for (const error of report.errors ?? []) {
    problems.push(`A spec does not load: ${(error.message ?? String(error)).split('\n')[0]}`)
  }
  // Playwright lists no tests at all when one file fails to load, so every
  // app would look uncovered. The load error is the one thing to fix.
  if (problems.length) return problems

  const ids = new Set()
  for (const app of apps) {
    if (ids.has(app.id)) problems.push(`apps.json lists app ${app.id} twice.`)
    ids.add(app.id)
  }

  const tests = listedTests(report)
  const common = tests.filter((t) => t.file.startsWith('common/'))
  const specific = tests.filter((t) => t.file.startsWith('apps/'))

  for (const app of apps) {
    const tag = appTag(app.id)
    const label = `App ${app.id} (${app.slug})`
    if (!common.some((t) => t.tags.includes(tag))) {
      problems.push(`${label} has no common tests.`)
    }
    const own = specific.filter((t) => t.tags.includes(tag))
    if (own.length === 0) {
      problems.push(`${label} has no specific tests in tests/apps/.`)
    }
    for (const t of own) {
      if (!t.tags.includes(`level${app.level}`)) {
        problems.push(`${t.file} "${t.title}" is not tagged @level${app.level}.`)
      }
    }
  }

  for (const t of specific) {
    const number = path.basename(t.file).match(/^(\d+)-/)
    const wanted = number ? appTag(Number(number[1])) : null
    const appTags = t.tags.filter((tag) => /^app\d+$/.test(tag))
    if (!wanted) {
      problems.push(`${t.file} should start with its app's number, like 03-tip-calculator.spec.ts.`)
    } else if (appTags.length !== 1 || appTags[0] !== wanted) {
      const found = appTags.length ? appTags.map((tag) => `@${tag}`).join(', ') : 'no app tag'
      problems.push(`${t.file} "${t.title}" should be tagged @${wanted}, not ${found}.`)
    }
  }

  return problems
}

function main() {
  const apps = JSON.parse(fs.readFileSync(path.join(root, 'apps.json'), 'utf-8'))
  const run = spawnSync('yarn', ['-s', 'playwright', 'test', '--list', '--reporter=json'], {
    cwd: root,
    encoding: 'utf-8',
    maxBuffer: 64 * 1024 * 1024,
  })
  let report
  try {
    report = JSON.parse(run.stdout)
  } catch {
    console.error('Playwright could not list the specs:')
    console.error(run.stderr || run.stdout)
    process.exit(1)
  }

  const problems = findProblems(apps, report)
  const total = listedTests(report).length
  if (problems.length) {
    console.error(`Found ${problems.length} problem(s) in the benchmark specs:`)
    for (const problem of problems) console.error(`- ${problem}`)
    process.exit(1)
  }
  console.log(`All ${apps.length} apps have common and specific tests (${total} tests listed).`)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main()
