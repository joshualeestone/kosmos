'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#9773: server.js's wiring of the icon number, through the REAL board. engine.phonenotify-badge-9773.test.js tests
 * phonenotify's own rules with an injected source; this tests that the board hands it the real count:
 *   - a status read sends the board's number to the phones (GET /api/status, badge-only push, the same counts.waiting);
 *   - an event's push carries the number counted after the event, through the board's own badge source. CONTROL: a
 *     status read after the event moved by exactly one, so a number counted before it fails the arm.
 * Sandboxed (fixture-discipline), as server.phonenotice-badge-9745.test.js is.
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-pushbadge-9773-'));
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
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(os.tmpdir(), 'aw-pb9773-claude-' + process.pid + '.json');
const STATE = path.join(SANDBOX, 'remote');
fs.mkdirSync(STATE, { recursive: true });
for (const f of ['mac_id', 'address', 'tls.crt', 'tls.key']) fs.writeFileSync(path.join(STATE, f), 'x');
fs.writeFileSync(path.join(STATE, 'phone-notify.json'),
  JSON.stringify({ on: true, notifyId: '11111111-2222-4333-8444-555555555555', token: 'knt1_srvbadge0123456789' }));
process.env.AGENT_WORKFORCE_TUNNEL_STATE = STATE;
process.env.AGENT_WORKFORCE_TUNNEL_COORDINATOR = 'http://127.0.0.1:9';   // never dialled: a sender is injected
delete process.env.KOSMOS_NO_PHONE_NOTICES;

const test = require('node:test');
const assert = require('node:assert/strict');
require('./test-support/faketmux-win').serveOnWindows();   // kosmos#8378
const remote = require('./engine/remote');
fs.mkdirSync(path.dirname(remote.FILE), { recursive: true });
fs.writeFileSync(remote.FILE, JSON.stringify({ on: true }));   // Kosmos+ switched on here (#6488)
remote.macRequest = async () => ({ ok: false, notSent: true, because: 'no coordinator in this test' });
const { start, server } = require('./server');
const pn = require('./engine/phonenotify');
const fleet = require('./test-support/fleet');

const sent = [];
let base;
test.before(async () => {
  pn.setAvailableForTests(true);
  pn.setSender((url, headers, body) => { sent.push({ route: new URL(url).pathname, body: JSON.parse(body) }); });
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => {
  pn.setSender(null);
  try { server.closeAllConnections(); server.close(); } catch { /* going away */ }
  try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ }
});

async function status() {
  const res = await fetch(base + '/api/status');
  assert.equal(res.status, 200);
  return (await res.json()).counts.waiting;
}
async function until(pred, ms = 8000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (pred()) return true; await new Promise((r) => setTimeout(r, 25)); }
  return pred();
}

test('#9773 a status read sends the board\'s number; an event\'s push carries the number counted after it', async () => {
  fleet.install([fleet.agent('irma', { state: 'idle' })]);
  const w0 = await status();
  assert.ok(Number.isInteger(w0) && w0 >= 0, 'no waiting number');
  assert.ok(await until(() => sent.some((s) => s.route === '/v1/mac/badge')), 'a status read sent no number: ' + JSON.stringify(sent));
  assert.equal(sent.find((s) => s.route === '/v1/mac/badge').body.badge, w0);

  // The event: irma now needs the person. Its push is counted after it, through the board's own source.
  fleet.install([fleet.agent('irma', { state: 'needs_you' })]);
  pn.resetCooldownForTests();
  assert.equal(pn.happened({ kind: 'needs_you', session: 'irma', agent: 'Irma', id: 'report:2026-12-03T05:00:00.000Z:irma' }), true);
  assert.ok(await until(() => sent.some((s) => s.route === '/v1/mac/notify')), 'the event was never sent');
  const pushed = sent.find((s) => s.route === '/v1/mac/notify').body;
  const w1 = await status();
  assert.equal(w1, w0 + 1, 'CONTROL: the event moved the count by one, so a count from before it differs');
  assert.equal(pushed.badge, w0 + 1, 'the push carried a number counted before the event: ' + JSON.stringify(pushed));
});

test('#9773 the badge source counts with a capture begun after the event (a pin: no arm above can tell)', () => {
  const src = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
  assert.match(src, /noticeCounter\.count\(eventAt, \(\) => build\(\{ after: true \}\)/);
});

test('#9773 a status build is judged by when its capture began, which a build that joined an older gather is not (a pin)', () => {
  const src = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
  assert.match(src, /badgeNow\(require\('\.\/engine\/phonenotice'\)\.badgeOf\(counts\.waiting\), Number\.isFinite\(snap && snap\.gatheredFrom\) \? Math\.min\(began, snap\.gatheredFrom\) : began\);/);
  const st = fs.readFileSync(path.join(__dirname, 'engine', 'status.js'), 'utf8');
  assert.match(st, /if \(!gathering\) \{ gatheringAt = asked; gathering = gatherCaptures\(\)/, 'the shared gather does not record when it began');
  assert.match(st, /from = gatheringAt;/, 'a build that joins a running gather is not given its start');
});
