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
