// node --test scripts/check-specs.test.mjs
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { appTag, findProblems, listedTests } from './check-specs.mjs'

const apps = [
  { id: 3, slug: 'tip-calculator', level: 1, prompt: '' },
  { id: 12, slug: 'habit-tracker', level: 3, prompt: '' },
]

function spec(file, title, tags) {
  return { file, title, tags }
}

// A Playwright --list JSON report with these specs, nested like the real one.
function report(specs, errors = []) {
  return {
    errors,
    suites: [{ title: 'outer', specs: [], suites: [{ title: 'inner', specs, suites: [] }] }],
  }
}

const good = [
  spec('common/common.spec.ts', 'page loads', ['app03', 'level1']),
  spec('common/common.spec.ts', 'page loads', ['app12', 'level3']),
  spec('apps/03-tip-calculator.spec.ts', 'splits the bill', ['app03', 'level1']),
  spec('apps/12-habit-tracker.spec.ts', 'ticks a habit', ['app12', 'level3']),
]

test('appTag pads the id to two digits', () => {
  assert.equal(appTag(3), 'app03')
  assert.equal(appTag(25), 'app25')
})

test('listedTests finds specs in nested suites', () => {
  assert.equal(listedTests(report(good)).length, 4)
})

test('no problems when every app is covered and tagged right', () => {
  assert.deepEqual(findProblems(apps, report(good)), [])
})

test('a spec that does not load is the only problem reported', () => {
  const problems = findProblems(apps, report([], [{ message: 'SyntaxError: x.spec.ts\n  at line 3' }]))
  assert.deepEqual(problems, ['A spec does not load: SyntaxError: x.spec.ts'])
})

test('an app without specific or common tests is named', () => {
  const problems = findProblems(apps, report(good.filter((t) => !t.tags.includes('app12'))))
  assert.deepEqual(problems, [
    'App 12 (habit-tracker) has no common tests.',
    'App 12 (habit-tracker) has no specific tests in tests/apps/.',
  ])
})

test('a file that tests another app than its number says is caught', () => {
  const wrong = [
    ...good.slice(0, 3),
    spec('apps/12-habit-tracker.spec.ts', 'ticks a habit', ['app03', 'level1']),
  ]
  const problems = findProblems(apps, report(wrong))
  assert.ok(problems.includes('App 12 (habit-tracker) has no specific tests in tests/apps/.'))
  assert.ok(
    problems.includes('apps/12-habit-tracker.spec.ts "ticks a habit" should be tagged @app12, not @app03.'),
  )
})

test('a specific test without its level tag is caught', () => {
  const noLevel = [...good.slice(0, 3), spec('apps/12-habit-tracker.spec.ts', 'ticks a habit', ['app12'])]
  assert.deepEqual(findProblems(apps, report(noLevel)), [
    'apps/12-habit-tracker.spec.ts "ticks a habit" is not tagged @level3.',
  ])
})

test('a spec file without a number in its name is caught', () => {
  const unnamed = [...good, spec('apps/tip.spec.ts', 'extra', ['app03', 'level1'])]
  assert.deepEqual(findProblems(apps, report(unnamed)), [
    "apps/tip.spec.ts should start with its app's number, like 03-tip-calculator.spec.ts.",
  ])
})

test('an app listed twice in apps.json is caught', () => {
  assert.deepEqual(findProblems([...apps, apps[0]], report(good)), ['apps.json lists app 3 twice.'])
})
