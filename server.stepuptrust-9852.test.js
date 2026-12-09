'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#9852 (Josh's ruling of 11-19, Splinter 12-08 09:28): a code typed in a window from another of the person's
   computers also trusts that BROWSER for thirty days from its last use, kept on disk, so a new window from it (a new gate
   session) and a restart do not ask again. Only with a gate session of its own, never for a caller asking a recent code,
   never on a time-bounded route; forgotten by Remove, Forget, a new account here, a second-step reset made here, and
   any change of this computer's identity. engine/stepup.js, read through server.js's rule. */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-stepuptrust-9852-'));
const HOME = path.join(SANDBOX, 'home');
fs.mkdirSync(HOME, { recursive: true });
process.env.HOME = HOME;
process.env.AGENT_WORKFORCE_HOME = HOME;
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG_DIR = path.join(SANDBOX, 'claude-config-dir');
process.env.AGENT_WORKFORCE_CLAUDE_BIN = '/bin/echo';
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
process.env.AGENT_WORKFORCE_TUNNEL_BIN = path.join(SANDBOX, 'no-connector');

const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('./server');
const stepup = require('./engine/stepup');
const { remoteStepUpRefusal, REMOTE_STEP_UP, REMOTE_STEP_UP_HERE, REMOTE_STEP_UP_ELSEWHERE } = S;

test.after(() => fs.rmSync(SANDBOX, { recursive: true, force: true }));
test.beforeEach(() => { stepup.resetForTests(); stepup.forgetTrusted(); stepup.resetForTests(); });

const now = () => Math.floor(Date.now() / 1000);
const VIA = { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin', 'x-forwarded-host': 'hers.kosmos.invalid', 'x-forwarded-for': '203.0.113.9' };
const req = (extra) => ({ method: 'POST', headers: { ...VIA, ...extra } });
const CAPS = new Set(['session-headers', 'session-id']);
const win = (c) => ({ [stepup.SESSION_HEADER]: c.repeat(64) });
const DAY = 24 * 3600 * 1000;
const macRequest = async (m, route) => (route.endsWith('start') ? { ok: true, data: { second: 'totp', challenge: 'c', expires_in: 600 } } : { ok: true, data: { ok: true } });
/* A code typed in window `w`, `ago` ms ago; the cookie pair the browser then sends. */
async function typedIn(w, ago = 0) {
  const at = () => Date.now() - ago;
  await stepup.start(w, { macRequest, now: at });
  const set = (await stepup.verify(w, '123456', { macRequest, now: at })).cookie;
  return { pair: set.split(';')[0], set };
}
/* What a restart does to memory: the raised windows and the loaded trust are gone; the file stays. */
const restart = () => stepup.resetForTests();

test('kosmos#9852: a new window from the same browser is not asked again, after a restart, for thirty days', async () => {
  const { pair, set } = await typedIn(win('a'));
  assert.match(set, /Max-Age=(\d+)/);
  assert.ok(Number(set.match(/Max-Age=(\d+)/)[1]) > 30 * 24 * 3600, 'the cookie dies before the trust, so the trust cannot slide');
  restart();
  // CONTROL: a new window with no cookie is asked.
  assert.equal(remoteStepUpRefusal(req(win('b')), '/api/agents', now(), CAPS), REMOTE_STEP_UP_HERE);
  assert.equal(remoteStepUpRefusal(req({ ...win('b'), cookie: pair }), '/api/agents', now(), CAPS), null, 'a new window from the trusted browser was asked again');
  // Another gated route that takes the day's hold (the invite Josh met joins these when its own pull request lands).
  assert.equal(remoteStepUpRefusal(req({ ...win('c'), cookie: pair }), '/api/update/rollback', now(), CAPS), null, 'a second new window');
  // The file is the browser's hash, mode 600, with no cookie in it.
  const file = stepup.trustedFile();
  if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o777, 0o600); // win32 has no POSIX mode
  assert.ok(!fs.readFileSync(file, 'utf8').includes(pair.split('=')[1]), 'the cookie itself was written to disk');
});

test('kosmos#9852: the trust slides with use, and ends thirty days after the last one', async () => {
  const { pair } = await typedIn(win('a'), 29 * DAY);
  restart();
  const w = req({ ...win('b'), cookie: pair });
  // 29 days since it was typed and never used since: still in.
  assert.equal(remoteStepUpRefusal(w, '/api/agents', now(), CAPS), null, 'the trust ended before thirty days');
  // A use slides it, so a request read 29 days after THAT still passes, though 58 days after the code.
  const later = Date.now() + 29 * DAY;
  assert.equal(stepup.passes(w.headers, later), true, 'a use did not slide the trust');
  // 31 days after the last use: asked again, and the browser is forgotten (a later read does not bring it back).
  assert.equal(stepup.passes(w.headers, later + 31 * DAY), false, 'the trust outlived thirty days unused');
  assert.equal(stepup.passes(w.headers, later), false, 'a forgotten browser came back');
});

test('kosmos#9852: the trust never opens what asks a recent code, a time-bounded route, or a request with no gate session', async () => {
  const { pair } = await typedIn(win('a'), 60 * 60 * 1000);   // an hour ago: past FRESH_MS
  restart();
  const w = { ...win('b'), cookie: pair };
  assert.equal(stepup.passes(w, Date.now()), true, 'CONTROL: the trust is there');
  assert.equal(stepup.passes(w, Date.now(), stepup.FRESH_MS), false, 'a caller asking a recent code was opened by the trust');
  const { REMOTE_STEP_UP_OUTLIVES } = S;
  for (const route of REMOTE_STEP_UP_OUTLIVES) assert.equal(remoteStepUpRefusal(req(w), route, now(), CAPS), REMOTE_STEP_UP_HERE, route);
  assert.equal(remoteStepUpRefusal(req(w), '/api/remote/second-reset', now(), CAPS), REMOTE_STEP_UP_ELSEWHERE, 'a time-bounded route');
  // The cookie alone, with no gate session: nothing.
  assert.equal(stepup.passes({ cookie: pair }, Date.now()), false, 'the cookie without a gate session passed');
  // A cookie nobody trusted, in a gate session: nothing.
  assert.equal(stepup.passes({ ...win('b'), cookie: '__Host-kosmos_stepup=' + 'x'.repeat(43) }, Date.now()), false);
});

test('kosmos#9852: a clock set back does not stretch the trust', async () => {
  const { pair } = await typedIn(win('a'), -10 * 60 * 1000);   // stamped ten minutes ahead of this clock
  restart();
  assert.equal(stepup.passes({ ...win('b'), cookie: pair }, Date.now()), false, 'an entry from the future was trusted');
});

test('kosmos#9852: removing a device forgets every trusted browser, on disk too', async () => {
  const { pair } = await typedIn(win('a'));
  const two = await typedIn(win('d'));
  restart();
  assert.equal(stepup.passes({ ...win('b'), cookie: pair }, Date.now()), true, 'CONTROL');
  stepup.forgetTrusted();
  assert.equal(fs.existsSync(stepup.trustedFile()), false, 'the file outlived the forget');
  restart();
  assert.equal(stepup.passes({ ...win('b'), cookie: pair }, Date.now()), false);
  assert.equal(stepup.passes({ ...win('e'), cookie: two.pair }, Date.now()), false, 'a second browser was still trusted after the forget');
  // And the route calls it: the forget sits on the remove branch of the device route.
  const src = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
  assert.match(src, /if \(verb === 'remove'\) stepup\.forgetTrusted\(\);/);
  const at = src.indexOf("if (verb === 'remove') stepup.forgetTrusted();");
  assert.ok(at > src.indexOf('await remote.deviceRemove(id,') && at < src.indexOf('if (allowedFrom) {', at), 'the forget is not after the removal answer');
});

/* Review 1 (M1): a code typed again in a trusted browser gives it a new cookie, and the old one's trust ends with it. */
test('kosmos#9852: a new code in a trusted browser ends the trust of the cookie it replaced', async () => {
  const x = await typedIn(win('a'));
  // The browser, holding X, opens a new window and types a code there (an Allow asks for a recent one).
  const w2 = { ...win('b'), cookie: x.pair };
  await stepup.start(w2, { macRequest });
  const y = (await stepup.verify(w2, '123456', { macRequest })).cookie.split(';')[0];
  restart();
  assert.equal(stepup.passes({ ...win('c'), cookie: y }, Date.now()), true, 'CONTROL: the new cookie is trusted');
  assert.equal(stepup.passes({ ...win('c'), cookie: x.pair }, Date.now()), false, 'the replaced cookie is still trusted');
});

/* Review 1 (M4): the strictest callers (letting in a device, personal backup) never pass in window B on a code typed in
   window A, however recent. Before this branch the cross-window refusal pinned it; now the trust must not reach it. */
test('kosmos#9852: a code typed just now in one window opens nothing strict in another', async () => {
  const { pair } = await typedIn(win('a'));
  assert.equal(stepup.passes({ ...win('a'), cookie: pair }, Date.now(), stepup.FRESH_MS), true, 'CONTROL: window A itself passes');
  assert.equal(stepup.passes({ ...win('b'), cookie: pair }, Date.now(), stepup.FRESH_MS), false, 'window B passed a strict caller');
  assert.equal(stepup.passes({ ...win('b'), cookie: pair }, Date.now()), true, 'CONTROL: window B passes the day-long hold');
});

/* Review 1 (M3): forgetting this computer, or signing it in to an account, also forgets every trusted browser. Read
   from the source: each call sits after its route's refusal and before its success answer. */
test('kosmos#9852: forget, sign-in and set-up each forget the trusted browsers after they succeed', () => {
  const src = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
  const between = (route, refusal, success) => {
    const at = src.indexOf("pathname === '" + route + "'");
    assert.ok(at > 0, route + ' not found');
    const r = src.indexOf(refusal, at);
    const f = src.indexOf('stepup.forgetTrusted();', at);
    const ok = src.indexOf(success, at);
    assert.ok(r > 0 && f > r && ok > f, route + ': the forget is not between its refusal and its success answer');
  };
  between('/api/remote/forget', 'if (got.kept)', "sendJson(res, 200, { ok: true, retired:");
  between('/api/remote/signin-register', 'if (!got.ok)', 'sendJson(res, 200, {');
  between('/api/remote/setup-complete', 'if (!got.ok)', 'sendJson(res, 200, { ok: true, status:');
  between('/api/remote/second-reset', 'remote.secondReset()', 'sendJson(res, got.ok ? 200 : 400');
  const reset = src.slice(src.indexOf("pathname === '/api/remote/second-reset'"), src.indexOf("pathname === '/api/remote/forget'"));
  assert.match(reset, /if \(got\.ok\) stepup\.forgetTrusted\(\);/, 'the reset forgets even when it failed');
});

/* Review 1 (N2): a hand-edited or damaged file with many entries is read only up to the limit. */
test('kosmos#9852: the trusted file is read only up to its limit', () => {
  const many = {};
  const t = Date.now();
  for (let i = 0; i < 1000; i++) many[require('node:crypto').createHash('sha256').update('k' + i).digest('hex')] = { at: t, last: t };
  const known = 'z'.repeat(43);
  many[require('node:crypto').createHash('sha256').update(known).digest('hex')] = { at: t, last: t };   // the last entry
  fs.mkdirSync(path.dirname(stepup.trustedFile()), { recursive: true });
  fs.writeFileSync(stepup.trustedFile(), JSON.stringify(many), { mode: 0o600 });
  restart();
  assert.equal(stepup.passes({ ...win('b'), cookie: stepup.COOKIE + '=' + known }, Date.now()), false, 'an entry past the limit was read');
  // CONTROL: the same entry first in the file is read and trusted.
  const kh = require('node:crypto').createHash('sha256').update(known).digest('hex');
  fs.writeFileSync(stepup.trustedFile(), JSON.stringify({ [kh]: { at: t, last: t }, ...many }), { mode: 0o600 });
  restart();
  assert.equal(stepup.passes({ ...win('b'), cookie: stepup.COOKIE + '=' + known }, Date.now()), true, 'CONTROL: an entry within the limit was not read');
});

/* Review 2: a forget while a code is being checked wins; the window keeps its own day, the browser is not trusted. */
test('kosmos#9852: a forget during a code check leaves the browser untrusted', async () => {
  const w = win('a');
  await stepup.start(w, { macRequest });
  let release;
  const slow = async (m, route) => { if (route.endsWith('verify')) await new Promise((r) => { release = r; }); return macRequest(m, route); };
  const pending = stepup.verify(w, '123456', { macRequest: slow });
  await new Promise((r) => setImmediate(r));
  stepup.forgetTrusted();
  release();
  const pair = (await pending).cookie.split(';')[0];
  assert.equal(stepup.passes({ ...w, cookie: pair }, Date.now()), true, 'CONTROL: the window keeps its own day');
  assert.equal(stepup.passes({ ...win('b'), cookie: pair }, Date.now()), false, 'the browser was trusted across a forget');
  // CONTROL: with no forget, the same sequence trusts it.
  const w2 = win('c');
  await stepup.start(w2, { macRequest });
  const pair2 = (await stepup.verify(w2, '123456', { macRequest })).cookie.split(';')[0];
  assert.equal(stepup.passes({ ...win('d'), cookie: pair2 }, Date.now()), true);
});

/* Review 3: every change of this computer's identity forgets the trusted browsers, from the engine, whatever route made
   it (company sign-in and a sign-in cancelled after it succeeded have no forget of their own). forgetPendingSnapshot is
   the one function all four identity changes call. */
test('kosmos#9852: an identity change in the engine forgets the trusted browsers', () => {
  const src = fs.readFileSync(path.join(__dirname, 'engine', 'remote.js'), 'utf8');
  const start = src.indexOf('function forgetPendingSnapshot()');
  assert.ok(start > 0, 'CONTROL: the function was found');
  const body = src.slice(start, src.indexOf('\n}\n', start));
  assert.match(body, /require\('\.\/stepup'\)\.forgetTrusted\(\)/, 'an identity change no longer forgets trusted browsers');
  const calls = src.split('forgetPendingSnapshot();').length - 1;
  assert.ok(calls >= 4, 'fewer identity changes call it than the four this relies on: ' + calls);
});

/* Splinter 12-08 09:59: the one hop NEW in this branch is that the trust is read only inside a gate session. Through the
   server's own rule: a trusted cookie with no session, a malformed one, or a connector that does not vouch for session
   ids is refused; the same cookie inside a gate session passes. (A session the gate refused never reaches the board;
   these are what the board sees when there is none it can stand on.) */
test('kosmos#9852: the trust is honoured only inside a gate session', async () => {
  const { pair } = await typedIn(win('a'));
  restart();
  const route = '/api/agents';
  assert.equal(remoteStepUpRefusal(req({ ...win('b'), cookie: pair }), route, now(), CAPS), null, 'CONTROL: inside a gate session it passes');
  assert.equal(remoteStepUpRefusal(req({ cookie: pair }), route, now(), CAPS), REMOTE_STEP_UP, 'honoured with no session');
  for (const bad of ['', 'short', 'x'.repeat(200), 'has spaces in it and is long enough to pass a length check'])
    assert.equal(remoteStepUpRefusal(req({ [stepup.SESSION_HEADER]: bad, cookie: pair }), route, now(), CAPS), REMOTE_STEP_UP, 'honoured with a malformed session: ' + JSON.stringify(bad));
  assert.equal(remoteStepUpRefusal(req({ ...win('b'), cookie: pair }), route, now(), new Set(['session-headers'])), REMOTE_STEP_UP, 'honoured through a connector that does not vouch for session ids');
  assert.equal(stepup.passes({ cookie: pair }, Date.now()), false, 'engine: honoured with no session');
});
