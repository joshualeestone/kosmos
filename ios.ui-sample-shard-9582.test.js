'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#9582: ui-sample.sh --shard 1/2 and 2/2 split the lazy arm's classes (the "ui tests (sample board)" jobs) in two CI
   jobs, by measured time, as #8453 split the UIKit arm. Together they must be exactly the whole list, each class once with
   its own count, or a class silently stops running on CI. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const SCRIPT = path.join(__dirname, 'ios', 'tools', 'ui-sample.sh');
function classes(...args) {
  const r = spawnSync('bash', [SCRIPT, ...args], { encoding: 'utf8', env: { ...process.env, UI_SAMPLE_PRINT_CLASSES: '1' } });
  return { status: r.status, list: r.stdout.split('\n').filter(Boolean), err: r.stderr };
}
const names = (l) => l.map((c) => c.split(':')[0]);

const OPENER = 'AIPoliciesUITests';   // runs first in both halves (the simulator's cold start), see ui-sample.sh

test('kosmos#9582: the two halves are the whole lazy list, each class once with its count, the opener in both', () => {
  const whole = classes();
  assert.equal(whole.status, 0, whole.err);
  assert.ok(whole.list.length > 10, 'CONTROL: the whole list printed ' + whole.list.length + ' classes');
  const a = classes('--shard', '1/2');
  const b = classes('--shard', '2/2');
  assert.equal(a.status, 0, a.err);
  assert.equal(b.status, 0, b.err);
  assert.ok(a.list.length > 0 && b.list.length > 0, 'a half is empty: ' + JSON.stringify([a.list, b.list]));
  assert.ok(names(a.list).includes(OPENER) && names(b.list).includes(OPENER), 'the opener is not in both halves');
  const both = [...a.list, ...b.list];
  both.splice(both.findIndex((c) => names([c])[0] === OPENER), 1);   // the opener once
  assert.deepEqual(both.sort(), [...whole.list].sort(), 'the halves are not exactly the whole list');
  assert.equal(new Set(names(both)).size, whole.list.length, 'a class other than the opener is in both halves');
});

test('kosmos#9582: each half starts with the opener (xcodebuild runs classes by name, so it must sort first)', () => {
  for (const half of ['1/2', '2/2']) {
    const sorted = names(classes('--shard', half).list).sort();
    assert.equal(sorted[0], OPENER, half + ' starts with ' + sorted[0] + ', not the opener');
  }
});

test('kosmos#9582: every class named for the lazy first half is a class the lazy arm runs (a misspelt name would move it to 2/2 unseen)', () => {
  const s = fs.readFileSync(SCRIPT, 'utf8');
  const m = s.match(/^lazyfirst="([^"]*)"/m);
  assert.ok(m, 'CONTROL: the lazyfirst= line was not found');
  const named = m[1].trim().split(/\s+/);
  const whole = names(classes().list);
  for (const n of named) assert.ok(whole.includes(n), n + ' is named for 1/2 but is not in the lazy list');
  assert.deepEqual(names(classes('--shard', '1/2').list).sort(), [...named, OPENER].sort());
});

test('kosmos#9582: the UIKit halves are still split by their own list, not the lazy one', () => {
  const lazy1 = new Set(names(classes('--shard', '1/2').list));
  const uikit1 = names(classes('--uikit', '--shard', '1/2').list);
  assert.ok(uikit1.length > 0, 'CONTROL: the UIKit first half is empty');
  assert.ok(uikit1.includes('EarlierPagesUITests'), 'the UIKit first half lost its earlier-pages classes');
  // A class in both arms (SendMovesOnceUITests, UnsentDraftUITests) may land differently; the UIKit 1/2 must not be the lazy rule.
  assert.ok(uikit1.some((c) => !lazy1.has(c)), 'the UIKit first half follows the lazy list');
});

test('kosmos#9582: the ios workflow runs both lazy halves, neither cancelling the other, with result bundles apart', () => {
  const y = fs.readFileSync(path.join(__dirname, '.github', 'workflows', 'ios.yml'), 'utf8');
  const at = y.indexOf('\n  ui:\n');
  assert.ok(at >= 0, 'CONTROL: the ui job was not found');
  const job = y.slice(at, y.indexOf('\n  # ', at + 1));
  assert.match(job, /name: ui tests \(sample board\) \$\{\{ matrix\.shard \}\}/, 'the halves do not carry their shard in the job name');
  assert.match(job, /shard: \["1\/2", "2\/2"\]/, 'the ui job does not run both halves');
  assert.match(job, /ui-sample\.sh --shard "\$\{\{ matrix\.shard \}\}" --products/, 'the ui job does not pass its shard');
  assert.ok(job.includes('fail-fast: false'), 'a red half cancels the other');
  assert.ok(job.includes('ui-result-${{ github.run_id }}-${{ github.run_attempt }}-${{ strategy.job-index }}'), 'the halves would upload result bundles under one name');
});

test('kosmos#9582: ui-flaky-count.sh counts a job that exists after the split', () => {
  const s = fs.readFileSync(path.join(__dirname, 'ios', 'tools', 'ui-flaky-count.sh'), 'utf8');
  assert.ok(s.includes('J="${2:-ui tests (sample board) 1/2}"'), 'its default job name is one no run has any more');
});
