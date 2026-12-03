'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#9745 (Josh 12-02: pushes arrive but the Kosmos icon shows no red number): every answer of the REAL
 * GET /api/phone/notice carries the app icon's number, the Dock's (counts.waiting), worked out when the phone asks, so the phone's notification extension sets the icon while the app is closed. The number
 * must count the event that sent the push: an agent idle at one status read and needing the person when the phone asks
 * gives one more than that read. CONTROL: the earlier read's number, which a remembered reading would have answered,
 * differs, so the arm can fail. Unit arms for engine/phonenotice.js badgeOf: off (null -> 0) and bad values.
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
const fleet = require('./test-support/fleet');
const { badgeOf } = require('./engine/phonenotice');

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

test('#9745 the notice answer counts the event that sent the push, words or none', async () => {
  fleet.install([fleet.agent('irma', { state: 'idle' })]);
  const before = await get('/api/status');
  assert.equal(before.status, 200);
  const w0 = before.json.counts.waiting;
  assert.ok(Number.isInteger(w0) && w0 >= 0, 'the status gave no waiting number: ' + JSON.stringify(before.json.counts));

  // The event: irma now needs the person, and says why (the push's report id).
  fleet.install([fleet.agent('irma', { state: 'needs_you' })]);
  const kept = selfreport.record('irma', { state: 'needs_you', because: 'Can I send the lease today?' });
  assert.ok(kept && kept.at, 'the report was not recorded');

  const words = await get('/api/phone/notice?id=' + encodeURIComponent('report:' + kept.at + ':irma'));
  assert.equal(words.status, 200, JSON.stringify(words.json));
  assert.equal(words.json.text, 'Can I send the lease today?');
  const after = await get('/api/status');
  assert.equal(after.json.counts.waiting, w0 + 1, 'the fixture did not move the count by one: ' + JSON.stringify(after.json.counts));
  assert.notEqual(words.json.badge, w0, 'CONTROL: the number from before the event, which a remembered reading would give');
  assert.equal(words.json.badge, w0 + 1, 'the icon number counts the event');

  const none = await get('/api/phone/notice?id=' + encodeURIComponent('report:2026-12-02T00:00:00.000Z:nobody'));
  assert.equal(none.status, 404, 'no words for that id');
  assert.equal(none.json.badge, w0 + 1, 'a notice with no words still gives the icon its number');
});

test('#9745 count switched off gives 0; a garbage id and a sibling read get no number', async (t) => {
  const id = 'report:2026-12-02T00:00:00.000Z:nobody';
  const post = (p, body) => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  t.after(async () => { await post('/api/settings', { waitingBadge: true }); });
  const on = await get('/api/phone/notice?id=' + encodeURIComponent(id));
  assert.ok(Number.isInteger(on.json.badge), 'CONTROL: with the count on, a parseable id gets a number: ' + JSON.stringify(on.json));
  assert.equal((await post('/api/settings', { waitingBadge: false })).status, 200);
  assert.equal((await get('/api/status')).json.counts.waiting, null, 'the switch did not turn the count off');
  assert.equal((await get('/api/phone/notice?id=' + encodeURIComponent(id))).json.badge, 0, 'off: 0, the icon clears');
  await post('/api/settings', { waitingBadge: true });

  const garbage = await get('/api/phone/notice?id=not-an-id');
  assert.equal(garbage.status, 404);
  assert.equal(Object.prototype.hasOwnProperty.call(garbage.json, 'badge'), false, 'a garbage id costs no count and gets none');
  const res = await fetch(base + '/api/phone/notice?id=' + encodeURIComponent(id), { headers: { 'sec-fetch-site': 'same-site' } });
  const sib = await res.json().catch(() => null);
  assert.equal(sib && Object.prototype.hasOwnProperty.call(sib, 'badge'), false, 'a sibling read gets no number: ' + JSON.stringify(sib));
});

test('#9745 badgeOf: whole numbers pass, off is 0, anything else is none', () => {
  assert.equal(badgeOf(7), 7);
  assert.equal(badgeOf(0), 0);
  assert.equal(badgeOf(null), 0, 'the person turned the count off: the icon clears');
  for (const n of [-1, 1.5, '3', undefined, NaN, true, {}]) assert.equal(badgeOf(n), null, 'bad ' + String(n));
});
