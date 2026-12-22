'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#11703: web/whats-new.json must not carry a line release/whats-new-pool.json says another version showed, or
 * holds back. From ac8c4b744d (12-21) until #11704, main's 0.8.71 window kept "New agent opens on ready-made teams",
 * which the pool had marked shown in 0.8.70, and every pull request stayed green.
 *
 * The cut already refuses this: release.sh's freshness check (kosmos#7617) rebuilds the list from the pool and stops
 * on any difference. That runs only at a cut, so the drift sat on main overnight. This test is the pull-request
 * half, and it is narrower than the cut's on purpose: a pool line added without rebuilding the window is normal between
 * cuts and is not refused here, only a line the pool has already retired.
 *
 *   node --test tools.whats-new-window-pool-11703.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

/* The highlights of `win` that `pool` has retired: shown in a version other than the window's own (its version or one
   of its "also" numbers, #4928), or held. A title the pool does not name is not retired by it. */
function retired(win, pool) {
  const own = [win.version, ...(Array.isArray(win.also) ? win.also : [])];
  const byTitle = new Map(pool.items.map((it) => [it.title, it]));
  return win.highlights.map((h) => byTitle.get(h.title)).filter((it) => it
    && ((it.status === 'shown' && !own.includes(it.shownIn)) || it.status === 'held'))
    .map((it) => it.title + ' (' + it.status + (it.shownIn ? ' in ' + it.shownIn : '') + ')');
}

const h = (title) => ({ icon: 'tasks', title, line: 'x' });
const it = (title, status, extra = {}) => Object.assign({ title, status }, extra);

test('#11703: the rule, each arm with its control', () => {
  const win = { version: '0.8.71', highlights: [h('Old'), h('New')] };
  assert.deepEqual(retired(win, { items: [it('Old', 'shown', { shownIn: '0.8.70' }), it('New', 'pending')] }), ['Old (shown in 0.8.70)']);
  assert.deepEqual(retired(win, { items: [it('Old', 'pending'), it('New', 'pending')] }), [], 'CONTROL: both pending');
  assert.deepEqual(retired(win, { items: [it('Old', 'held'), it('New', 'pending')] }), ['Old (held)']);
  assert.deepEqual(retired(win, { items: [it('New', 'pending')] }), [], 'a title the pool does not name');
  assert.deepEqual(retired({ version: '0.8.71', highlights: [h('Old')] }, { items: [it('Old', 'shown')] }), ['Old (shown)'],
    'shown with no version recorded is not the window\'s own');
  assert.deepEqual(retired({ version: '0.8.70', highlights: [h('Old')] }, { items: [it('Old', 'shown', { shownIn: '0.8.70' })] }), [],
    'the window of the version that showed it is its own');
  assert.deepEqual(retired({ version: '0.8.72', also: ['0.8.71'], highlights: [h('Old')] }, { items: [it('Old', 'shown', { shownIn: '0.8.71' })] }), [],
    'an "also" number is the window\'s own');
});

test('#11703: the committed web/whats-new.json carries no line the committed pool has retired', () => {
  const win = JSON.parse(fs.readFileSync(path.join(__dirname, 'web', 'whats-new.json'), 'utf8'));
  const pool = JSON.parse(fs.readFileSync(path.join(__dirname, 'release', 'whats-new-pool.json'), 'utf8'));
  assert.ok(Array.isArray(win.highlights) && win.highlights.length > 0 && Array.isArray(pool.items) && pool.items.length > 0,
    'both files read, with lines in them');
  assert.deepEqual(retired(win, pool), [], 'web/whats-new.json (' + win.version + ') shows a line release/whats-new-pool.json has retired. '
    + 'Rebuild it on main: node tools/whats-new-pool.js build ' + win.version + ', and commit both files (holding a line the window shows needs the same rebuild).');
});

// The real drift, from this repo's history. CI's checkout (.github/workflows/test.yml) has every commit, and fetches a past
// file's contents when this reads them; it is on that file's list of such readers.
const have = (sha) => { try { execFileSync('git', ['-C', __dirname, 'cat-file', '-e', sha + '^{commit}'], { stdio: 'ignore' }); return true; } catch { return false; } };
const at = (sha, file) => JSON.parse(execFileSync('git', ['-C', __dirname, 'show', sha + ':' + file], { encoding: 'utf8' }));
test('#11703: main at ac8c4b744d (12-21) is caught; be4bb1e9f5 (0.8.70\'s own window) and #11704\'s 49b9da8b61 are not', (t) => {
  const red = 'ac8c4b744d100b33cad82db8fb7b896136a1507b', own = 'be4bb1e9f5b7ff15b960c9aad4fb7c9a1ec17b96', fixed = '49b9da8b615ec3263269d0a7771098243e7d5a06';
  if (![red, own, fixed].every(have)) { t.skip('the 12-21 commits are not in this checkout (shallow clone)'); return; }
  const pair = (sha) => retired(at(sha, 'web/whats-new.json'), at(sha, 'release/whats-new-pool.json'));
  assert.deepEqual(pair(red), ['New agent opens on ready-made teams (shown in 0.8.70)']);
  assert.deepEqual(pair(own), [], 'CONTROL: 0.8.70\'s window after 0.8.70 showed it');
  assert.deepEqual(pair(fixed), [], 'CONTROL: the fix');
});
