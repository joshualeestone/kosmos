'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#11703: web/whats-new.json must agree with the pool it is built from. On 12-21, for 8 hours, main's 0.8.71 window
 * (ac8c4b744d onward) kept "New agent opens on ready-made teams", which the pool had marked shown in 0.8.70; only an
 * unrelated stop in the cut kept Mac users from seeing it a second time. tools/whats-new-check.js (release.sh step 1b-ii)
 * now refuses a highlight the pool says an EARLIER prod version showed, or holds back; and this file runs the check on the
 * committed pair, so the drift reds a pull request rather than waiting for a cut.
 *
 *   node --test tools.whats-new-check-pool-11703.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync, execFileSync } = require('node:child_process');

const CHECK = path.join(__dirname, 'tools', 'whats-new-check.js');
const run = (...args) => spawnSync(process.execPath, [CHECK, ...args], { encoding: 'utf8', cwd: __dirname });
const h = (title) => ({ icon: 'tasks', title, line: 'What ' + title + ' does, in one sentence.' });
const item = (title, status, extra = {}) => Object.assign({ title, line: 'What ' + title + ' does, in one sentence.', icon: 'tasks', rank: 1, since: '0.8.60', status }, extra);

function pair(version, titles, items) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wncheck-pool-'));
  const win = path.join(dir, 'whats-new.json'), pool = path.join(dir, 'pool.json');
  fs.writeFileSync(win, JSON.stringify({ version, highlights: titles.map(h) }));
  fs.writeFileSync(pool, JSON.stringify({ lastProd: '0.8.70', items }));
  return { win, pool };
}

test('#11703: a highlight the pool marks shown in an EARLIER version is refused (exit 3), naming it and the version', () => {
  const p = pair('0.8.71', ['Old line', 'New line'], [item('Old line', 'shown', { shownIn: '0.8.70' }), item('New line', 'pending')]);
  const r = run('0.8.71', p.win, '--pool=' + p.pool);
  assert.equal(r.status, 3, r.stderr);
  assert.match(r.stderr, /"Old line" is shown \(shown in 0\.8\.70\)/);
  assert.doesNotMatch(r.stderr, /"New line"/, 'the pending one is not named');
  assert.match(r.stderr, /whats-new-pool\.js build 0\.8\.71/, 'it says how to rebuild');
});

test('#11703: CONTROL, the same pair with that line pending passes', () => {
  const p = pair('0.8.71', ['Old line', 'New line'], [item('Old line', 'pending'), item('New line', 'pending')]);
  const r = run('0.8.71', p.win, '--pool=' + p.pool);
  assert.equal(r.status, 0, r.stderr);
});

test('#11703: a window for the very version that showed the line is that version\'s own, and passes', () => {
  const p = pair('0.8.70', ['Old line'], [item('Old line', 'shown', { shownIn: '0.8.70' })]);
  assert.equal(run('0.8.70', p.win, '--pool=' + p.pool).status, 0);
});

test('#11703: a line shown in one of the window\'s "also" numbers is the window\'s own (#4928)', () => {
  const p = pair('0.8.72', ['Old line'], [item('Old line', 'shown', { shownIn: '0.8.71' })]);
  const w = JSON.parse(fs.readFileSync(p.win, 'utf8')); w.also = ['0.8.71']; fs.writeFileSync(p.win, JSON.stringify(w));
  assert.equal(run('0.8.72', p.win, '--pool=' + p.pool).status, 0);
});

test('#11703: a held line is refused too', () => {
  const p = pair('0.8.71', ['Held line'], [item('Held line', 'held', { why: 'waits for its card' })]);
  const r = run('0.8.71', p.win, '--pool=' + p.pool);
  assert.equal(r.status, 3, r.stderr);
  assert.match(r.stderr, /"Held line" is held/);
});

test('#11703: a title the pool does not name is noted, not refused', () => {
  const p = pair('0.8.71', ['Hand written'], [item('Other', 'pending')]);
  const r = run('0.8.71', p.win, '--pool=' + p.pool);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /note: "Hand written" is not in /);
});

test('#11703: another file with no --pool is not checked against the repo\'s pool; an unreadable pool is exit 2', () => {
  const p = pair('0.8.71', ['Old line'], [item('Old line', 'shown', { shownIn: '0.8.70' })]);
  assert.equal(run('0.8.71', p.win).status, 0, 'no --pool: shape only, as before');
  const r = run('0.8.71', p.win, '--pool=' + path.join(path.dirname(p.pool), 'missing.json'));
  assert.equal(r.status, 2, r.stderr);
  assert.match(r.stderr, /could not be read as the What's New pool/);
});

test('#11703: the committed web/whats-new.json agrees with the committed pool', () => {
  const version = JSON.parse(fs.readFileSync(path.join(__dirname, 'web', 'whats-new.json'), 'utf8')).version;
  const r = run(version);   // the default file reads the default pool
  assert.equal(r.status, 0, r.stderr);
});

// The real drift, from this repo's history (needs full history; CI checks out with fetch-depth 0, as #5711's test does).
const have = (sha) => { try { execFileSync('git', ['-C', __dirname, 'cat-file', '-e', sha + '^{commit}'], { stdio: 'ignore' }); return true; } catch { return false; } };
test('#11703: main at ac8c4b744d (12-21) is refused, and be4bb1e9f5 (0.8.70\'s own window) is not', (t) => {
  const red = 'ac8c4b744d100b33cad82db8fb7b896136a1507b', ok = 'be4bb1e9f5';
  if (!have(red) || !have(ok)) { t.skip('the 12-21 commits are not in this checkout (shallow clone)'); return; }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wncheck-hist-'));
  const at = (sha) => {
    const win = path.join(dir, sha + '-w.json'), pool = path.join(dir, sha + '-p.json');
    fs.writeFileSync(win, execFileSync('git', ['-C', __dirname, 'show', sha + ':web/whats-new.json']));
    fs.writeFileSync(pool, execFileSync('git', ['-C', __dirname, 'show', sha + ':release/whats-new-pool.json']));
    return run(JSON.parse(fs.readFileSync(win, 'utf8')).version, win, '--pool=' + pool);
  };
  const r = at(red);
  assert.equal(r.status, 3, r.stderr);
  assert.match(r.stderr, /"New agent opens on ready-made teams" is shown \(shown in 0\.8\.70\)/);
  assert.equal(at(ok).status, 0, 'CONTROL: 0.8.70\'s window, after 0.8.70 showed it');
});
