// Checks which apps a run picks from --level and --ids, with no build and no
// network. Run with: yarn test:scripts
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pickApps } from './build-apps.mjs'

const ids = (apps) => apps.map((a) => a.id)

test('a level picks every app at that level', () => {
  assert.deepEqual(ids(pickApps(['--level', '1'])), [1, 2, 3, 4, 5])
  assert.deepEqual(ids(pickApps(['--level', '5'])), [22, 23, 24, 25])
})

test('ids pick those apps, in the benchmark order', () => {
  assert.deepEqual(ids(pickApps(['--ids', '4,3'])), [3, 4])
  assert.deepEqual(ids(pickApps(['--ids', ' 3 , 4 '])), [3, 4])
})

test('a level with no apps is refused, naming the real levels', () => {
  assert.throws(() => pickApps(['--level', '6']), /No apps at level "6"\. Levels are 1, 2, 3, 4, 5\./)
  assert.throws(() => pickApps(['--level', 'one']), /No apps at level "one"/)
})

test('an unknown id is refused instead of being skipped', () => {
  assert.throws(() => pickApps(['--ids', '3,30']), /No app has id 30\. App ids run from 1 to 25/)
  assert.throws(() => pickApps(['--ids', '3,x']), /No app has id x\./)
  assert.throws(() => pickApps(['--ids', ',']), /No ids given/)
})

test('a flag with its value missing is refused', () => {
  assert.throws(() => pickApps(['--ids', '--label', 'loop']), /No app has id --label/)
  assert.throws(() => pickApps(['--label', 'loop']), /Choose apps with --level N or --ids/)
})

test('a given list of apps is used instead of apps.json', () => {
  const apps = [
    { id: 7, level: 2 },
    { id: 9, level: 2 },
  ]
  assert.deepEqual(ids(pickApps(['--level', '2'], apps)), [7, 9])
  assert.throws(() => pickApps(['--ids', '1'], apps), /App ids run from 7 to 9/)
})
