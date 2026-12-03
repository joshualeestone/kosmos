'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#9745 (Josh 12-02: pushes arrive but the Kosmos icon shows no red number): every answer of the REAL
 * GET /api/phone/notice carries the app icon's number, the Dock's (counts.waiting), as the last /api/status read worked
 * it out, so the phone's notification extension sets the icon while the app is closed. CONTROL: before any status read
 * the answer has no number (the phone then leaves its icon as it is), so the test can see the field missing.
 * Unit arms for engine/phonenotice.js badgeFrom: stale, future, off (null -> 0) and bad values.
 * Sandboxed (fixture-discipline), as server.phonenotice-6487.test.js is.
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-phonebadge-9745-'));
const HOME = path.join(SANDBOX, 'home');
fs.mkdirSync(HOME, { recursive: true });
process.env.HOME = HOME;
process.env.AGENT_WORKFORCE_HOME = HOME;
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'kosmos-projects');
process.env.AGENT_WORKFORCE_CLAUDE_BIN = '/bin/echo';
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(os.tmpdir(), 'aw-pb9745-claude-' + process.pid + '.json');

const test = require('node:test');
const assert = require('node:assert/strict');
require('./test-support/faketmux-win').serveOnWindows();   // kosmos#8378
const { start, server } = require('./server');
const selfreport = require('./engine/selfreport');
const { badgeFrom, BADGE_MAX_AGE_MS } = require('./engine/phonenotice');

let base;
test.before(async () => { await start(0); base = `http://127.0.0.1:${server.address().port}`; });
test.after(() => {
  try { server.closeAllConnections(); server.close(); } catch { /* going away */ }
  try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ }
});

async function get(p) {
  const res = await fetch(base + p);
  return { status: res.status, json: await res.json().catch(() => null) };
}

test('#9745 a notice answer carries the Dock number once a status read has worked it out, words or none', async () => {
  // CONTROL first: nothing has read /api/status yet, so there is no number to vouch for.
  const before = await get('/api/phone/notice?id=' + encodeURIComponent('report:2026-12-02T00:00:00.000Z:nobody'));
  assert.equal(before.status, 404);
  assert.equal(Object.prototype.hasOwnProperty.call(before.json, 'badge'), false, 'no status read yet, yet a number: ' + JSON.stringify(before.json));

  const status = await get('/api/status');
  assert.equal(status.status, 200);
  const waiting = status.json.counts.waiting;
  assert.ok(Number.isInteger(waiting) && waiting >= 0, 'the status gave no waiting number: ' + JSON.stringify(status.json.counts));

  const none = await get('/api/phone/notice?id=' + encodeURIComponent('report:2026-12-02T00:00:00.000Z:nobody'));
  assert.equal(none.status, 404, 'no words for that id');
  assert.equal(none.json.badge, waiting, 'a notice with no words still gives the icon its number');

  const kept = selfreport.record('irma', { state: 'needs_you', because: 'Can I send the lease today?' });
  const words = await get('/api/phone/notice?id=' + encodeURIComponent('report:' + kept.at + ':irma'));
  assert.equal(words.status, 200, JSON.stringify(words.json));
  assert.equal(words.json.text, 'Can I send the lease today?');
  assert.equal(words.json.badge, waiting, 'the words answer carries the same number');
});

test('#9745 badgeFrom: fresh numbers pass, off is 0, old, future and bad readings are none', () => {
  const now = 1_000_000_000;
  assert.equal(badgeFrom({ n: 7, at: now - 5000 }, now), 7);
  assert.equal(badgeFrom({ n: 0, at: now }, now), 0);
  assert.equal(badgeFrom({ n: null, at: now }, now), 0, 'the person turned the count off: the icon clears');
  assert.equal(badgeFrom({ n: 7, at: now - BADGE_MAX_AGE_MS }, now), 7, 'exactly the limit still counts');
  assert.equal(badgeFrom({ n: 7, at: now - BADGE_MAX_AGE_MS - 1 }, now), null, 'older than the limit: none');
  assert.equal(badgeFrom({ n: 7, at: now + 1 }, now), null, 'a reading from the future: none');
  for (const n of [-1, 1.5, '3', undefined, NaN, true]) assert.equal(badgeFrom({ n, at: now }, now), null, 'bad n ' + String(n));
  for (const m of [null, undefined, 'x', {}, { n: 3 }, { n: 3, at: 'now' }]) assert.equal(badgeFrom(m, now), null);
});
