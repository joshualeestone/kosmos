'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#8453: ui-sample.sh --uikit --shard splits the UIKit arm's classes across CI jobs, in halves until kosmos#11896 and
   in three parts (1/3, 2/3, 3/3) since. Together they must be exactly the whole list, each class once with its own count,
   or a class silently stops running on CI. */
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
const PARTS = ['1/3', '2/3', '3/3'];   // kosmos#11896
const names = (l) => l.map((c) => c.split(':')[0]);
test('kosmos#8453: the parts are the whole UIKit list, each class once, with its count', () => {
  const whole = classes('--uikit');
  assert.equal(whole.status, 0, whole.err);
  assert.ok(whole.list.length > 10, 'CONTROL: the whole list printed ' + whole.list.length + ' classes');
  const parts = PARTS.map((p) => classes('--uikit', '--shard', p));
  for (const r of parts) assert.equal(r.status, 0, r.err);
  assert.ok(parts.every((r) => r.list.length > 0), 'a part is empty: ' + JSON.stringify(parts.map((r) => r.list)));
  const all = parts.flatMap((r) => r.list);
  assert.deepEqual([...all].sort(), [...whole.list].sort(), 'the parts are not exactly the whole list');
  assert.equal(new Set(names(all)).size, whole.list.length, 'a class is in two parts');
});
test('kosmos#8453: every class named for 1/3 or 2/3 is a class the UIKit arm runs (a misspelt name would move it to 3/3 unseen)', () => {
  const s = fs.readFileSync(SCRIPT, 'utf8');
  const whole = names(classes('--uikit').list);
  const seen = [];
  for (const [v, part] of [['uikit1', '1/3'], ['uikit2', '2/3']]) {
    const m = s.match(new RegExp('^' + v + '="([^"]*)"', 'm'));
    assert.ok(m, 'CONTROL: the ' + v + '= line was not found');
    const named = m[1].trim().split(/\s+/);
    for (const n of named) assert.ok(whole.includes(n), n + ' is named for ' + part + ' but is not in the UIKit list');
    assert.deepEqual(names(classes('--uikit', '--shard', part).list).sort(), [...named].sort());
    seen.push(...named);
  }
  assert.equal(new Set(seen).size, seen.length, 'a class is named in both uikit1 and uikit2');
});
test('kosmos#11896: the design shots stay in 1/3, the only part whose shots the workflow keeps under the -0 name', () => {
  const one = names(classes('--uikit', '--shard', '1/3').list);
  assert.ok(one.includes('DesignShotsUITests'), 'DesignShotsUITests left 1/3');
  assert.ok(one.includes('MarketplaceUITests'), 'MarketplaceUITests left 1/3 (its shots are kept with the others)');
});
test('kosmos#8453: --shard is refused for anything but 1/3, 2/3 or 3/3 (kosmos#9582: on either arm)', () => {
  // Review 1: the refusal's own words, as 2 is also what an unknown argument returns.
  // kosmos#9582: --shard is no longer for the UIKit arm only; the lazy arm is split too (ios.ui-sample-shard-9582.test.js).
  // kosmos#11896: the old halves are refused too, so a workflow left on 1/2 fails loudly instead of running a third.
  for (const bad of [['--uikit', '--shard', '4/3'], ['--uikit', '--shard'], ['--shard', '1/2'], ['--uikit', '--shard', '2/2'], ['--shard', '0/3']]) {
    const r = classes(...bad);
    assert.equal(r.status, 2, bad.join(' '));
    assert.match(r.err, /--shard takes 1\/3, 2\/3 or 3\/3/, bad.join(' '));
  }
});
test('kosmos#8453: the ios workflow runs every part', () => {
  const y = fs.readFileSync(path.join(__dirname, '.github', 'workflows', 'ios.yml'), 'utf8');
  assert.ok(/ui-sample\.sh --uikit --shard "\$\{\{ matrix\.shard \}\}"/.test(y), 'the uikit job does not pass its shard');
  assert.ok(/shard: \["1\/3", "2\/3", "3\/3"\]/.test(y.slice(y.indexOf('  uikit:\n'))), 'the uikit job does not run all three parts (kosmos#11896)');
  // Review 2: and a red half does not cancel the other, and each half's result bundle has its own name (they would clash).
  const job = y.slice(y.indexOf('  uikit:\n'), y.indexOf('\n  # ', y.indexOf('  uikit:\n') + 1) >>> 0 || undefined);
  assert.ok(job.includes('ui-sample.sh --uikit --shard'), 'CONTROL: the uikit job was not found');
  assert.ok(job.includes('fail-fast: false'), 'a red half cancels the other');
  assert.ok(job.includes('-${{ strategy.job-index }}'), 'the halves would upload result bundles under one name');
});
