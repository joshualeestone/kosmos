'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#9764: session rows for agents that no longer exist go on their own. Homer found two rows in a real
 * board's win32-sessions/record.json for sandbox agents that were never that board's; nothing else would remove them.
 *
 *   node --test engine/win32sessions.prune-9764.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');

// A sandbox data root BEFORE requiring anything that reads the store.
const SANDBOX = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'win32sessions-9764-'));
process.env.AGENT_WORKFORCE_DATA = nodePath.join(SANDBOX, 'data');
const win32sessions = require('./win32sessions');

const HOUR = 60 * 60 * 1000;
function seed(rows) {
  fs.mkdirSync(win32sessions.DIR, { recursive: true });
  fs.writeFileSync(win32sessions.FILE, JSON.stringify(rows));
}
const at = (msAgo, now) => new Date(now - msAgo).toISOString();

test('#9764 an old row whose agent no longer exists is dropped; every other row stays', () => {
  const now = Date.parse('2026-12-02T22:00:00Z');
  seed({
    'gone-old': { name: 'zz9750a', runner: 'claude', at: at(3 * HOUR, now) },
    'gone-new': { name: 'zz9751a', runner: 'claude', at: at(5 * 60 * 1000, now) },   // CONTROL: inside the grace
    'here-old': { name: 'ava', runner: 'claude', at: at(30 * 24 * HOUR, now) },       // CONTROL: the agent exists
    'unsure': { name: 'bob', runner: 'claude', at: at(3 * HOUR, now) },               // CONTROL: exists() threw
    'no-at': { name: 'zz9743a', runner: 'claude' },                                     // CONTROL: no time to judge by
  });
  const exists = (name) => {
    if (name === 'bob') throw new Error('cannot tell');
    return name === 'ava';
  };
  const r = win32sessions.pruneMissing(exists, { now });
  assert.deepEqual(r, { ok: true, removed: 1 });
  assert.deepEqual(Object.keys(win32sessions.read()).sort(), ['gone-new', 'here-old', 'no-at', 'unsure']);
});

test('#9764 nothing to drop writes nothing', () => {
  const now = Date.parse('2026-12-02T22:00:00Z');
  seed({ keep: { name: 'ava', runner: 'claude', at: at(3 * HOUR, now) } });
  const before = fs.statSync(win32sessions.FILE).mtimeMs;
  fs.utimesSync(win32sessions.FILE, new Date(before - 60000), new Date(before - 60000));
  const stamp = fs.statSync(win32sessions.FILE).mtimeMs;
  assert.deepEqual(win32sessions.pruneMissing(() => true, { now }), { ok: true, removed: 0 });
  assert.equal(fs.statSync(win32sessions.FILE).mtimeMs, stamp, 'the record was rewritten');
});

test('#9764 the default grace is long enough for a create to finish', () => {
  assert.ok(win32sessions.PRUNE_GRACE_MS >= HOUR);
  assert.equal(win32sessions.pruneMissing(null).ok, false, 'no exists() must refuse, not drop everything');
});

test('#9764 existsForPrune: only a removed agent, or one with no profile AND no folder under a visible root, is gone', () => {
  const enoent = () => Object.assign(new Error('no'), { code: 'ENOENT' });
  const dir = { isDirectory: () => true };
  const there = { '/w': dir, '/p': dir, '/w/ava': dir, '/p/con.json': dir, '/w/cut': dir };
  const statted = [];
  const stat = (p) => { statted.push(p); if (there[p]) return there[p]; throw enoent(); };
  const deps = { root: () => '/w', profilesDir: () => '/p', defaultDirFor: (n) => '/w/' + n, profileAt: (n) => '/p/' + n + '.json', stat };
  const exists = win32sessions.existsForPrune(deps);
  assert.equal(exists('ava'), true, 'a folder of its own');
  assert.equal(exists('zz9750a'), false, 'no profile and no folder is gone');
  // Review 6: a removed agent keeps its folder and profile, and its row is the stop's to forget, never the prune's.
  assert.equal(exists('cut'), true, 'a removed agent read as gone');
  // Review 2: a connected agent (a profile; its folder recorded elsewhere) exists by its profile, and NO folder of
  // its is asked about (#7232: a share whose server is down is never touched).
  statted.length = 0;
  assert.equal(exists('con'), true);
  assert.deepEqual(statted, ['/p/con.json']);
  // The workers root cannot be seen (an offline drive): throws, which pruneMissing keeps.
  const blind = win32sessions.existsForPrune(Object.assign({}, deps, { stat: () => { throw enoent(); } }));
  assert.throws(() => blind('ava'));
  // Review 3: the profiles folder itself missing (a store moved or offline) is not "no profile".
  const noProfiles = win32sessions.existsForPrune(Object.assign({}, deps, { stat: (p) => { if (p === '/w') return dir; throw enoent(); } }));
  assert.throws(() => noProfiles('zz9750a'));
  // Review 3: a name that could build a path of its own is not judged.
  for (const bad of ['', '..', 'a/b', 'a\\b']) assert.throws(() => exists(bad), 'judged ' + JSON.stringify(bad));
  // A refused read of the profile is not "no profile".
  const refused = win32sessions.existsForPrune(Object.assign({}, deps, { stat: (p) => { if (p === '/w') return dir; throw Object.assign(new Error('no'), { code: 'EACCES' }); } }));
  assert.throws(() => refused('ava'));
  // End to end: with the root unseen, an hour-old row of a live agent stays.
  const now = Date.parse('2026-12-02T22:00:00Z');
  seed({ live: { name: 'ava', runner: 'claude', at: at(3 * HOUR, now) } });
  assert.deepEqual(win32sessions.pruneMissing(blind, { now }), { ok: true, removed: 0 });
  assert.deepEqual(Object.keys(win32sessions.read()), ['live']);
});

test('#9764 review 2: boardExists reads THIS store\'s profiles and workers folder (the board\'s real wiring)', () => {
  const store = require('./store');
  const create = require('./create');
  const prev = process.env.AGENT_WORKFORCE_WORKERS;
  process.env.AGENT_WORKFORCE_WORKERS = nodePath.join(SANDBOX, 'workers');
  try {
    fs.mkdirSync(nodePath.join(create.workersDir(), 'hasdir'), { recursive: true });
    fs.mkdirSync(nodePath.dirname(store.profilePath('hasprofile')), { recursive: true });
    fs.writeFileSync(store.profilePath('hasprofile'), '{}');
    const exists = win32sessions.boardExists();
    assert.equal(exists('hasdir'), true);
    assert.equal(exists('hasprofile'), true);
    assert.equal(exists('zz9750a'), false, 'a sandbox agent this board never made reads as existing');
    const now = Date.now();
    seed({
      a: { name: 'hasdir', runner: 'claude', at: at(3 * HOUR, now) },
      b: { name: 'hasprofile', runner: 'claude', at: at(3 * HOUR, now) },
      c: { name: 'zz9750a', runner: 'claude', at: at(3 * HOUR, now) },
    });
    assert.deepEqual(win32sessions.pruneMissing(exists, { now }), { ok: true, removed: 1 });
    assert.deepEqual(Object.keys(win32sessions.read()).sort(), ['a', 'b']);
  } finally {
    if (prev === undefined) delete process.env.AGENT_WORKFORCE_WORKERS; else process.env.AGENT_WORKFORCE_WORKERS = prev;
  }
});

test('#9764 review 2: a row rewritten between the judgement and the lock is kept', () => {
  const now = Date.parse('2026-12-02T22:00:00Z');
  seed({ s1: { name: 'zz9750a', runner: 'claude', at: at(3 * HOUR, now) } });
  // exists() runs outside the lock; a start that records the same session meanwhile must win.
  const r = win32sessions.pruneMissing(() => { assert.equal(win32sessions.record('s1', { name: 'zz9750a', runner: 'claude' }).ok, true); return false; }, { now });
  assert.deepEqual(r, { ok: true, removed: 0 });
  assert.deepEqual(Object.keys(win32sessions.read()), ['s1']);
});

test('#9764 review 4: the workers and profiles folders are asked about once per prune, not once per row', () => {
  const enoent = () => Object.assign(new Error('no'), { code: 'ENOENT' });
  const dir = { isDirectory: () => true };
  const asked = {};
  const stat = (p) => { asked[p] = (asked[p] || 0) + 1; if (p === '/w' || p === '/p') return dir; throw enoent(); };
  const exists = win32sessions.existsForPrune({ root: () => '/w', profilesDir: () => '/p', defaultDirFor: (n) => '/w/' + n, profileAt: (n) => '/p/' + n + '.json', stat });
  for (const n of ['a', 'b', 'c']) assert.equal(exists(n), false);
  assert.equal(asked['/w'], 1);
  assert.equal(asked['/p'], 1);
  // An unseen root is remembered too: one timeout per pass.
  let rootAsks = 0;
  const down = win32sessions.existsForPrune({ root: () => '/w', profilesDir: () => '/p', defaultDirFor: (n) => '/w/' + n, profileAt: (n) => '/p/' + n + '.json',
    stat: (p) => { if (p === '/p') return dir; if (p === '/w') { rootAsks += 1; throw Object.assign(new Error('t'), { code: 'ETIMEDOUT' }); } throw enoent(); } });
  for (const n of ['a', 'b']) assert.throws(() => down(n));
  assert.equal(rootAsks, 1);
});
