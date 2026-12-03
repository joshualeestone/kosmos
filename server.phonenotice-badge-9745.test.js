'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#9745 (Josh 12-02: pushes arrive but the Kosmos icon shows no red number): every answer of the REAL
 * GET /api/phone/notice carries the app icon's number, the Dock's (counts.waiting), worked out when the phone asks, so the phone's notification extension sets the icon while the app is closed. The number
 * must count the event that sent the push: an agent idle at one status read and needing the person when the phone asks
 * gives one more than that read. CONTROL: a status read after the event moved by exactly one, so the pre-event number
 * (which a remembered reading would have answered) fails the arm. Unit arms for engine/phonenotice.js badgeOf: off (null -> 0) and bad values.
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
const { badgeOf, makeCounter, STUCK_MS } = require('./engine/phonenotice');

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
  assert.equal(after.json.counts.waiting, w0 + 1, 'CONTROL: the event moved the count by one, so the pre-event number differs: ' + JSON.stringify(after.json.counts));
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
  const ref = await fetch(base + '/api/phone/notice?id=' + encodeURIComponent(id), { headers: { referer: 'https://elsewhere.example/page' } });
  const refJson = await ref.json().catch(() => null);
  assert.equal(refJson && Object.prototype.hasOwnProperty.call(refJson, 'badge'), false, 'a read referred by another website gets no number: ' + JSON.stringify(refJson));
});

test('#9745 badgeOf: whole numbers pass, off is 0, anything else is none', () => {
  assert.equal(badgeOf(7), 7);
  assert.equal(badgeOf(0), 0);
  assert.equal(badgeOf(null), 0, 'the person turned the count off: the icon clears');
  for (const n of [-1, 1.5, '3', undefined, NaN, true, {}]) assert.equal(badgeOf(n), null, 'bad ' + String(n));
});

test('#9745 makeCounter: one count at a time, joined only by notices it covers; stuck and failed counts do not pin it', async () => {
  let now = 1_000_000;
  const c = makeCounter(() => now, () => now);
  const builds = [];
  const build = () => new Promise((resolve, reject) => builds.push({ resolve, reject }));
  const tick = () => new Promise((r) => setImmediate(r));

  // A notice starts the count; one whose event came before that start joins it (no second build).
  const a = c.count(now - 1000, build);
  await tick();
  assert.equal(builds.length, 1);
  const joined = c.count(now - 500, build);
  assert.equal(joined, a, 'an event before the running count began: joins it');
  // A room post (no time in its id) asked after the count began cannot join it: it waits, then starts a fresh one.
  now += 100;
  const post = c.count(NaN, build);
  // So does a notice whose event came after the count began.
  const later = c.count(now - 50, build);
  await tick();
  assert.equal(builds.length, 1, 'CONTROL: nothing new starts while one runs');
  builds[0].resolve({ waiting: 4 });
  assert.deepEqual(await a, { waiting: 4 });
  for (let i = 0; i < 5; i += 1) await tick();
  assert.equal(builds.length, 2, 'after the first settles, ONE fresh count serves both waiters');
  builds[1].resolve({ waiting: 5 });
  assert.deepEqual(await post, { waiting: 5 });
  assert.deepEqual(await later, { waiting: 5 });
  await tick();
  assert.equal(c.running(), null, 'a settled count is cleared');

  // A notice past its deadline while it waits starts no count nobody reads: it gets null.
  const blocker = c.count(now, build);
  await tick();
  const nBefore = builds.length;
  now += 50;
  const late = c.count(now, build, now + 10);
  now += 20;   // the deadline passes before the running count settles
  builds[nBefore - 1].resolve({ waiting: 9 });
  assert.deepEqual(await blocker, { waiting: 9 });
  assert.equal(await late, null, 'past its deadline: no number');
  for (let i = 0; i < 5; i += 1) await tick();
  assert.equal(builds.length, nBefore, 'and no fresh count was started for it');
  await tick();

  // A stuck count (never settles) is replaced once it is older than STUCK_MS.
  const s0 = builds.length;
  const stuck = c.count(now, build);
  await tick();
  assert.equal(builds.length, s0 + 1);
  now += STUCK_MS + 1;
  const fresh = c.count(now, build);
  await tick();
  assert.equal(builds.length, s0 + 2, 'a count older than STUCK_MS does not pin the route');
  builds[s0 + 1].resolve({ waiting: 6 });
  assert.deepEqual(await fresh, { waiting: 6 });
  void stuck;

  // A failed count rejects its joiner, and is cleared.
  now += STUCK_MS + 1;
  const f1 = c.count(now - 1, build);
  const f2 = c.count(now - 2, build);
  await tick();
  builds[builds.length - 1].reject(new Error('tmux went away'));
  await assert.rejects(f1, /tmux went away/);
  await assert.rejects(f2, /tmux went away/);
  await tick();
  assert.equal(c.running(), null, 'a failed count is cleared');

  // A notice WAITING (not joined) on a count that fails starts a fresh one and gets its number.
  now += STUCK_MS + 1;
  const g1 = c.count(now - 1, build);
  await tick();
  now += 100;
  const waiter = c.count(now - 10, build);
  await tick();
  const before = builds.length;
  builds[before - 1].reject(new Error('gone'));
  await assert.rejects(g1, /gone/);
  for (let i = 0; i < 5; i += 1) await tick();
  assert.equal(builds.length, before + 1, 'the waiter started a fresh count');
  builds[before].resolve({ waiting: 7 });
  assert.deepEqual(await waiter, { waiting: 7 });
});

test('#9745 the notice count asks for a capture begun after it, and /api/status does not', () => {
  // A pin, not a behaviour test: the fake tmux seam returns before any real capture is shared, so no route test can
  // see which capture a count joined. Each half fails if its `after` is dropped.
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, 'server.js'), 'utf8');
  assert.match(src, /async function buildStatusBody\(\{ after = false \} = \{\}\) \{/);
  assert.match(src, /const snap = await snapshotUnheld\(\{ after \}\);/);
  assert.match(src, /noticeCounter\.count\([^\n]*buildStatusBody\(\{ after: true \}\)/);
  assert.match(src, /body = \(await buildStatusBody\(\)\)\.body;/, 'the status route keeps the shared capture');
});
