'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#9582: ui-sample.sh --shard splits the lazy arm's classes (the "ui tests (sample board)" jobs) across CI jobs, by
   measured time, as #8453 split the UIKit arm: in halves until kosmos#11896, in three parts (1/3, 2/3, 3/3) since.
   Together they must be exactly the whole list, each class once with its own count (the opener in every part), or a
   class silently stops running on CI. */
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

const OPENER = 'AIPoliciesUITests';   // runs first in every part (the simulator's cold start), see ui-sample.sh
const PARTS = ['1/3', '2/3', '3/3'];   // kosmos#11896

test('kosmos#9582: the parts are the whole lazy list, each class once with its count, the opener in every part', () => {
  const whole = classes();
  assert.equal(whole.status, 0, whole.err);
  assert.ok(whole.list.length > 10, 'CONTROL: the whole list printed ' + whole.list.length + ' classes');
  const parts = PARTS.map((p) => classes('--shard', p));
  for (const r of parts) assert.equal(r.status, 0, r.err);
  assert.ok(parts.every((r) => r.list.length > 1), 'a part holds no class but the opener: ' + JSON.stringify(parts.map((r) => r.list)));
  assert.ok(parts.every((r) => names(r.list).includes(OPENER)), 'the opener is not in every part');
  const all = parts.flatMap((r) => r.list);
  for (let i = 1; i < PARTS.length; i++) all.splice(all.findIndex((c) => names([c])[0] === OPENER), 1);   // the opener once
  assert.deepEqual(all.sort(), [...whole.list].sort(), 'the parts are not exactly the whole list');
  assert.equal(new Set(names(all)).size, whole.list.length, 'a class other than the opener is in two parts');
});

test('kosmos#9582: each part starts with the opener (xcodebuild runs classes by name, so it must sort first)', () => {
  for (const half of PARTS) {
    const sorted = names(classes('--shard', half).list).sort();
    assert.equal(sorted[0], OPENER, half + ' starts with ' + sorted[0] + ', not the opener');
  }
});

test('kosmos#9582: every class named for lazy 1/3 or 2/3 is a class the lazy arm runs (a misspelt name would move it to 3/3 unseen)', () => {
  const s = fs.readFileSync(SCRIPT, 'utf8');
  const whole = names(classes().list);
  const seen = [];
  for (const [v, part] of [['lazy1', '1/3'], ['lazy2', '2/3']]) {
    const m = s.match(new RegExp('^' + v + '="([^"]*)"', 'm'));
    assert.ok(m, 'CONTROL: the ' + v + '= line was not found');
    const named = m[1].trim().split(/\s+/);
    for (const n of named) assert.ok(whole.includes(n), n + ' is named for ' + part + ' but is not in the lazy list');
    assert.ok(!named.includes(OPENER), 'the opener is named for ' + part + ', but it runs in every part on its own rule');
    assert.deepEqual(names(classes('--shard', part).list).sort(), [...named, OPENER].sort());
    seen.push(...named);
  }
  assert.equal(new Set(seen).size, seen.length, 'a class is named in both lazy1 and lazy2');
});

test('kosmos#9582: the UIKit parts are still split by their own lists, not the lazy ones', () => {
  for (const part of ['1/3', '2/3']) {
    const lazy = new Set(names(classes('--shard', part).list));
    const uikit = names(classes('--uikit', '--shard', part).list);
    assert.ok(uikit.length > 0, 'CONTROL: the UIKit part ' + part + ' is empty');
    // A class in both arms (SendMovesOnceUITests, UnsentDraftUITests) may land differently; the UIKit part must not be the lazy rule.
    assert.ok(uikit.some((c) => !lazy.has(c)), 'the UIKit part ' + part + ' follows the lazy list');
  }
  assert.ok(names(classes('--uikit', '--shard', '2/3').list).includes('EarlierPagesUITests'), 'the UIKit 2/3 lost its earlier-pages classes');
});

test('kosmos#9582: the ios workflow runs every lazy part, none cancelling another, with result bundles apart', () => {
  const y = fs.readFileSync(path.join(__dirname, '.github', 'workflows', 'ios.yml'), 'utf8');
  const at = y.indexOf('\n  ui:\n');
  assert.ok(at >= 0, 'CONTROL: the ui job was not found');
  const job = y.slice(at, y.indexOf('\n  # ', at + 1));
  assert.match(job, /name: ui tests \(sample board\) \$\{\{ matrix\.shard \}\}/, 'the halves do not carry their shard in the job name');
  assert.match(job, /shard: \["1\/3", "2\/3", "3\/3"\]/, 'the ui job does not run all three parts (kosmos#11896)');
  assert.match(job, /ui-sample\.sh --shard "\$\{\{ matrix\.shard \}\}" --products/, 'the ui job does not pass its shard');
  assert.ok(job.includes('fail-fast: false'), 'a red half cancels the other');
  assert.ok(job.includes('ui-result-${{ github.run_id }}-${{ github.run_attempt }}-${{ strategy.job-index }}'), 'the halves would upload result bundles under one name');
});

test('kosmos#9582: ui-flaky-count.sh counts a job that exists after the split', () => {
  const s = fs.readFileSync(path.join(__dirname, 'ios', 'tools', 'ui-flaky-count.sh'), 'utf8');
  assert.ok(s.includes('J="${2:-ui tests (sample board) 1/3}"'), 'its default job name is one no run has any more (kosmos#11896)');
});
