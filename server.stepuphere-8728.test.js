'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#8728: the gate rule for a session with no second step of its own, and the two routes it is answered by. The
   rule is called directly, with a connector that says what it lists; the raise comes from engine/stepup.js itself. */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-stepuphere-8728-'));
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
test.beforeEach(() => stepup.resetForTests());

const SID = 'c'.repeat(64);
const now = () => Math.floor(Date.now() / 1000);
const VIA = { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin', 'x-forwarded-host': 'hers.kosmos.invalid', 'x-forwarded-for': '203.0.113.9' };
const req = (extra) => ({ method: 'POST', headers: { ...VIA, ...extra } });
const CAPS = new Set(['session-headers', 'session-id']);
const ticket = { [stepup.SESSION_HEADER]: SID };
async function raisedCookie() {
  const macRequest = async (m, route) => (route.endsWith('start') ? { ok: true, data: { second: 'totp', challenge: 'c', expires_in: 600 } } : { ok: true, data: { ok: true } });
  await stepup.start(ticket, { macRequest });
  return (await stepup.verify(ticket, '123456', { macRequest })).cookie.split(';')[0];
}

test('a ticket session is asked for the code here, and passes once it gave it', async () => {
  assert.equal(remoteStepUpRefusal(req(ticket), '/api/connect/start', now(), CAPS), REMOTE_STEP_UP_HERE);
  assert.equal(REMOTE_STEP_UP_HERE.code, 'remote_step_up', 'the code changed, so pages reading it would miss it');
  assert.doesNotMatch(REMOTE_STEP_UP_HERE.error, /sign out/i, 'it tells the person to sign out of something');
  const cookie = await raisedCookie();
  assert.equal(remoteStepUpRefusal(req({ ...ticket, cookie }), '/api/connect/start', now(), CAPS), null);
  assert.equal(remoteStepUpRefusal(req({ ...ticket, cookie }), '/api/agents', now(), CAPS), null);
  // kosmos#9852: the same browser in a new window passes too (a trusted browser, engine/stepup.js). CONTROLS: a cookie
  // nobody trusted in a new window, and the session without its cookie.
  assert.equal(remoteStepUpRefusal(req({ [stepup.SESSION_HEADER]: 'd'.repeat(64), cookie }), '/api/connect/start', now(), CAPS), null);
  assert.equal(remoteStepUpRefusal(req({ [stepup.SESSION_HEADER]: 'd'.repeat(64), cookie: stepup.COOKIE + '=' + 'z'.repeat(43) }), '/api/connect/start', now(), CAPS), REMOTE_STEP_UP_HERE);
  assert.equal(remoteStepUpRefusal(req(ticket), '/api/connect/start', now(), CAPS), REMOTE_STEP_UP_HERE);
});

test('kosmos#9852: a code typed earlier in the session opens what ends with the window, and not what outlives it', async () => {
  const { REMOTE_STEP_UP_OUTLIVES } = require('./server.js');
  assert.deepEqual([...REMOTE_STEP_UP_OUTLIVES].sort(), ['/api/personal-backup/key', '/api/personal-backup/on'], 'the routes that ask for a recent code changed: say why in the plan');
  const macRequest = async (m, route) => (route.endsWith('start') ? { ok: true, data: { second: 'totp', challenge: 'c', expires_in: 600 } } : { ok: true, data: { ok: true } });
  const elevenAgo = () => Date.now() - 11 * 60 * 1000;
  await stepup.start(ticket, { macRequest, now: elevenAgo });
  const old = (await stepup.verify(ticket, '123456', { macRequest, now: elevenAgo })).cookie.split(';')[0];
  const held = req({ ...ticket, cookie: old });
  assert.equal(remoteStepUpRefusal(held, '/api/connect/start', now(), CAPS), null, 'CONTROL: the hold is still there after ten minutes');
  assert.equal(remoteStepUpRefusal(held, '/api/personal-backup/off', now(), CAPS), null, 'CONTROL: a backup route that hands nothing back');
  for (const route of REMOTE_STEP_UP_OUTLIVES) {
    assert.equal(remoteStepUpRefusal(held, route, now(), CAPS), REMOTE_STEP_UP_HERE, route + ' handed its answer to a code eleven minutes old');
  }
  const fresh = await raisedCookie();   // typed again, as the page asks
  for (const route of REMOTE_STEP_UP_OUTLIVES) {
    assert.equal(remoteStepUpRefusal(req({ ...ticket, cookie: fresh }), route, now(), CAPS), null, route + ' still refused a code just typed');
  }
});

test('a sign-in with no second step is asked the same way', () => {
  const plain = { ...ticket, 'x-kosmos-session-iat': String(now() - 30), 'x-kosmos-session-second': '0' };
  assert.equal(remoteStepUpRefusal(req(plain), '/api/connect/start', now(), CAPS), REMOTE_STEP_UP_HERE);
});

test('a raised session never passes a time-bounded route', async () => {
  const cookie = await raisedCookie();
  // The server's own list, so one added later is held to this too.
  assert.ok(S.REMOTE_RECENT_ONLY.size >= 10, 'CONTROL: the list was not read');
  for (const p of S.REMOTE_RECENT_ONLY) {
    const got = remoteStepUpRefusal(req({ ...ticket, cookie }), p, now(), CAPS);
    assert.ok(got && got !== REMOTE_STEP_UP_HERE, p + ' passed, or offered the code, for a raised session');
  }
});

test('kosmos#9507: a window with no sign-in of its own is told, on a time-bounded route, what does help', () => {
  for (const p of S.REMOTE_RECENT_ONLY) for (const caps of [CAPS, new Set([...CAPS, 'fresh-signin'])]) assert.equal(remoteStepUpRefusal(req(ticket), p, now(), caps), REMOTE_STEP_UP_ELSEWHERE, p);
  // A sign-in is not a ticket: one kept from before the headers (a year's cookie), and one with no second step. The
  // third, a second step with no time, is a pair the gate never sends; it is here to pin that condition.
  for (const own of [{ 'x-kosmos-session-device': 'd1' }, { 'x-kosmos-session-iat': String(now() - 30), 'x-kosmos-session-second': '0' }, { 'x-kosmos-session-second': '1' }]) {
    const got = remoteStepUpRefusal(req({ ...ticket, ...own }), '/api/remote/forget', now(), CAPS);
    assert.equal(got, own['x-kosmos-session-second'] === '0' ? S.REMOTE_STEP_UP : own['x-kosmos-session-second'] ? S.REMOTE_STEP_UP_LOGOUT : REMOTE_STEP_UP, JSON.stringify(own));   // review 1: each named, none compared with itself
  }
  // Review 2: the two conditions that keep the sentence true. A request the gate gave no session id (a forwarder that is
  // not Kosmos+), or a malformed one, keeps the words that end "Do this at the computer itself"; and a cloud machine,
  // which has no computer to go to, keeps the old words too.
  for (const none of [{}, { [stepup.SESSION_HEADER]: 'short' }]) assert.equal(remoteStepUpRefusal(req(none), '/api/remote/forget', now(), CAPS), REMOTE_STEP_UP, JSON.stringify(none));
  const cm = require('./engine/cloudmachine');
  const realCloud = cm.isCloudMachine;
  try {
    cm.isCloudMachine = () => true;
    assert.equal(remoteStepUpRefusal(req(ticket), '/api/remote/forget', now(), CAPS), REMOTE_STEP_UP, 'a cloud machine was told to go to a computer');
  } finally { cm.isCloudMachine = realCloud; }
  assert.equal(remoteStepUpRefusal(req(ticket), '/api/remote/forget', now(), CAPS), REMOTE_STEP_UP_ELSEWHERE, 'CONTROL: the same request off a cloud machine');
  // kosmos#9852: a project's webhook is off the time bound, so a window is offered the code there instead.
  assert.equal(remoteStepUpRefusal(req(ticket), '/api/project/x/webhooks', now(), CAPS), REMOTE_STEP_UP_HERE);
  assert.doesNotMatch(REMOTE_STEP_UP_ELSEWHERE.error, /sign out|log out|press /i, 'it names a way that does not help this window');
  assert.match(REMOTE_STEP_UP_ELSEWHERE.error, /on the computer Kosmos runs on \(the one this window opened\).*web browser that computer already lets in.*within 10 minutes/);
  assert.equal(REMOTE_STEP_UP_ELSEWHERE.code, 'remote_step_up');
  // No signInAgain (a button that cannot help this window), no stepUpHere (a code dialog a typed code never opens here), no via.
  assert.deepEqual(Object.keys(REMOTE_STEP_UP_ELSEWHERE).sort(), ['code', 'error']);
  // A sign-in of its own with the second step, only too old, keeps its own button; a connector that names no session, the old words.
  const own = { ...ticket, 'x-kosmos-session-iat': String(now() - 3600), 'x-kosmos-session-second': '1' };
  assert.equal(remoteStepUpRefusal(req(own), '/api/remote/forget', now(), CAPS), S.REMOTE_STEP_UP_RECENT);
  assert.equal(remoteStepUpRefusal(req(ticket), '/api/remote/forget', now(), new Set(['session-headers'])), REMOTE_STEP_UP);
});

test('a connector that does not name the session (or only the header, unvouched) is as before: nothing is raised', async () => {
  const cookie = await raisedCookie();
  for (const caps of [new Set(['session-headers']), new Set(['session-headers', 'fresh-signin'])]) {
    assert.equal(remoteStepUpRefusal(req({ ...ticket, cookie }), '/api/connect/start', now(), caps), REMOTE_STEP_UP, [...caps].join());
  }
  // The capability without the header: nothing to bind a code to.
  assert.equal(remoteStepUpRefusal(req({ cookie }), '/api/connect/start', now(), CAPS), REMOTE_STEP_UP);
});

test('the code routes answer only the board page itself, through the gate', async () => {
  await new Promise((r) => S.server.listen(0, '127.0.0.1', r));
  try {
    const url = 'http://127.0.0.1:' + S.server.address().port + '/api/remote/step-up/';
    const ask = async (verb, headers, body = {}) => {
      const r = await fetch(url + verb, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
      return { status: r.status, cookie: r.headers.get('set-cookie'), body: await r.json() };
    };
    const remote = { 'x-forwarded-host': 'hers.kosmos.invalid', 'x-forwarded-for': '203.0.113.9', ...ticket };
    for (const verb of ['start', 'verify']) {
      assert.equal((await ask(verb, { 'sec-fetch-site': 'same-origin', ...ticket })).status, 403, verb + ': a person at this computer');
      assert.equal((await ask(verb, remote)).status, 403, verb + ': no Sec-Fetch-Site and no Origin');
      assert.equal((await ask(verb, { ...remote, 'sec-fetch-site': 'same-site' })).status, 403, verb + ': another computer\'s page');
      assert.equal((await ask(verb, { ...remote, 'sec-fetch-site': 'same-origin', 'x-kosmos-agent-token': 't' })).status, 403, verb + ': an agent token');
      // CONTROL: the page itself gets past that; here no connector is running, so it is told to update, with no cookie.
      const page = await ask(verb, { ...remote, 'sec-fetch-site': 'same-origin' }, { code: '123456' });
      assert.equal(page.status, 400, verb + ': ' + JSON.stringify(page.body));
      assert.match(page.body.error, /Update Kosmos/);
      assert.equal(page.cookie, null);
    }
  } finally { await new Promise((r) => S.server.close(r)); }
});

test('over HTTP, a right code answers with the cookie and the gated route then lets that session through', async () => {
  const remote = require('./engine/remote');
  const kept = { caps: remote.connectorCapabilities, mac: remote.macRequest };
  remote.connectorCapabilities = () => CAPS;
  remote.macRequest = async (m, route) => (route.endsWith('start') ? { ok: true, data: { second: 'totp', challenge: 'c', expires_in: 600 } } : { ok: true, data: { ok: true } });
  await new Promise((r) => S.server.listen(0, '127.0.0.1', r));
  try {
    const base = 'http://127.0.0.1:' + S.server.address().port;
    const page = { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin', 'x-forwarded-host': 'hers.kosmos.invalid', 'x-forwarded-for': '203.0.113.9', ...ticket };
    const post = (p, body, extra) => fetch(base + p, { method: 'POST', headers: { ...page, ...extra }, body: JSON.stringify(body) });
    assert.equal((await post('/api/register/hide', {})).status, 403, 'CONTROL: refused before the code');
    assert.deepEqual(await (await post('/api/remote/step-up/start', {})).json(), { ok: true, second: 'totp', sentTo: null });
    const right = await post('/api/remote/step-up/verify', { code: '123456' });
    assert.equal(right.status, 200);
    const set = right.headers.get('set-cookie');
    assert.match(String(set), /^__Host-kosmos_stepup=[A-Za-z0-9_-]{43}; /, 'the right code set no cookie, so it would be asked for again for ever');
    const after = await post('/api/register/hide', {}, { cookie: set.split(';')[0] });
    assert.notEqual(after.status, 403, 'the gated route still refused: ' + await after.text());
    // kosmos#9852: the same browser in another window is trusted; a cookie nobody trusted is not.
    assert.notEqual((await post('/api/register/hide', {}, { cookie: set.split(';')[0], [stepup.SESSION_HEADER]: 'e'.repeat(64) })).status, 403, 'the trusted browser was asked again in a new window');
    assert.equal((await post('/api/register/hide', {}, { cookie: stepup.COOKIE + '=' + 'z'.repeat(43), [stepup.SESSION_HEADER]: 'e'.repeat(64) })).status, 403, 'an untrusted cookie passed');
  } finally {
    Object.assign(remote, { connectorCapabilities: kept.caps, macRequest: kept.mac });
    await new Promise((r) => S.server.close(r));
  }
});

/* The page's own repeat (afterStepUpCode), lifted from the page and run here with a stand-in for the dialog. */
const vm = require('node:vm');
const { scriptOf, liftAll } = require('./test-support/page');
const SCRIPT = scriptOf(fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8'));
function pageRepeat({ answer = true, pressedAgo = 0, open = null } = {}) {
  let asked = 0;
  const box = { window: {}, URL, Date, Promise, Object, location: { href: 'http://board.test/', origin: 'http://board.test' },
    askStepUpCode: async () => { asked += 1; return answer; }, STEPUP_CODE_OPEN: open, STEPUP_PRESS_MS: 60000, STEPUP_PRESSED_AT: Date.now() - pressedAgo };
  vm.createContext(box);
  vm.runInContext(liftAll(SCRIPT, ['sameOriginReply', 'requestMethod', 'writeRequest']) + '\n' + liftAll(SCRIPT, ['afterStepUpCode']) + '\nthis.run = afterStepUpCode;', box);
  return { run: box.run, asked: () => asked };
}
const refused = (over = {}) => ({ status: 403, ok: false, url: 'http://board.test/api/agents', clone() { return { json: async () => ({ ...REMOTE_STEP_UP_HERE }) }; }, ...over });
const POST = (extra) => ['/api/agents', { method: 'POST', body: '{"a":1}', ...extra }];

test('page: a right code sends the same request once more and its answer is what the caller gets', async () => {
  const p = pageRepeat();
  const sent = [];
  const got = await p.run(refused(), POST(), async (...a) => { sent.push(a); return { status: 200 }; });
  assert.equal(got.status, 200);
  assert.deepEqual(JSON.parse(JSON.stringify(sent)), [['/api/agents', { method: 'POST', body: '{"a":1}' }]]);
});

test('page: a repeat that is lost on the network is thrown, never answered with the refusal that did not act', async () => {
  const p = pageRepeat();
  await assert.rejects(p.run(refused(), POST(), async () => { throw new TypeError('Failed to fetch'); }), /Failed to fetch/);
});

test('page: a repeat that is refused again is handed back, not asked about in a loop', async () => {
  const p = pageRepeat();
  const second = refused();
  assert.equal(await p.run(refused(), POST(), async () => second), second);
  assert.equal(p.asked(), 1);
});

test('page: the repeat does not carry the caller\'s deadline, run out or nearly, and keeps the rest', async () => {
  for (const aborted of [true, false]) {
    const sent = [];
    await pageRepeat().run(refused(), POST({ signal: { aborted } }), async (...a) => { sent.push(a[1]); return { status: 200 }; });
    assert.equal(sent[0].signal, undefined, 'the sandbox has no AbortSignal, so no deadline at all; never the caller\'s');
    assert.equal(sent[0].body, '{"a":1}');
  }
});

test('page: nothing is asked for a read, another origin, a body that is not text, another refusal, or a write nobody pressed', async () => {
  const other = refused({ clone: () => ({ json: async () => ({ code: 'remote_step_up', error: 'x' }) }) });
  for (const [name, res, args, opts] of [
    ['a read', refused(), ['/api/agents'], {}], ['another origin', refused({ url: 'https://other.test/api/agents' }), POST(), {}],
    ['not text', refused(), POST({ body: new Uint8Array(1) }), {}], ['a Request', refused(), [{ url: '/api/agents', method: 'POST' }], {}],
    ['another refusal', other, POST(), {}], ['not a 403', refused({ status: 500 }), POST(), {}], ['nobody pressed', refused(), POST(), { pressedAgo: 61000 }],
  ]) {
    const p = pageRepeat(opts);
    assert.equal(await p.run(res, args, async () => assert.fail(name + ': repeated')), res, name);
    assert.equal(p.asked(), 0, name);
  }
  // CONTROL: a slow read before the write (30 s) still counts as the person's press; Not now hands back the refusal.
  const slow = pageRepeat({ pressedAgo: 30000, answer: false });
  const r = refused();
  assert.equal(await slow.run(r, POST(), async () => assert.fail('repeated after Not now')), r);
  assert.equal(slow.asked(), 1);
});

/* kosmos#9852 (Josh 09:24 12-08): from a window his laptop opened, Invite met REMOTE_STEP_UP_ELSEWHERE, which no code
   opens. The four one-project routes now offer the code, pass once it is typed, and keep passing for the window's day
   (not FRESH_MS). The routes that stay bounded still refuse a raised window. */
test('kosmos#9852: a laptop window is offered the code for an invite, and a code typed hours earlier still opens it', async () => {
  const ONE_PROJECT = ['/api/federation/invite', '/api/federation/join', '/api/federation/own-code', '/api/project/p1/webhooks'];
  for (const p of ONE_PROJECT) assert.equal(remoteStepUpRefusal(req(ticket), p, now(), CAPS), REMOTE_STEP_UP_HERE, p + ': not offered the code');
  const macRequest = async (m, route) => (route.endsWith('start') ? { ok: true, data: { second: 'totp', challenge: 'c', expires_in: 600 } } : { ok: true, data: { ok: true } });
  const elevenHoursAgo = () => Date.now() - 11 * 3600 * 1000;
  await stepup.start(ticket, { macRequest, now: elevenHoursAgo });
  const cookie = (await stepup.verify(ticket, '123456', { macRequest, now: elevenHoursAgo })).cookie.split(';')[0];
  for (const p of ONE_PROJECT) assert.equal(remoteStepUpRefusal(req({ ...ticket, cookie }), p, now(), CAPS), null, p + ': a code typed 11 hours ago in this window did not open it');
  // CONTROLS: the same raised window on a route that stays bounded; another window with no cookie of its own. (Another
  // window with this cookie but no trust of its own is refused in server.stepuptrust-9852.test.js, window B.)
  assert.equal(remoteStepUpRefusal(req({ ...ticket, cookie }), '/api/remote/second-reset', now(), CAPS), REMOTE_STEP_UP_ELSEWHERE);
  assert.equal(remoteStepUpRefusal(req({ [stepup.SESSION_HEADER]: 'd'.repeat(64) }), '/api/federation/invite', now(), CAPS), REMOTE_STEP_UP_HERE);
  // kosmos#10505, on purpose: another window of the SAME browser (its cookie) is trusted for the invite routes.
  assert.equal(remoteStepUpRefusal(req({ [stepup.SESSION_HEADER]: 'd'.repeat(64), cookie }), '/api/federation/invite', now(), CAPS), null, 'the browser that typed the code was asked again in a new window');
  assert.equal(remoteStepUpRefusal(req({ [stepup.SESSION_HEADER]: 'd'.repeat(64), cookie }), '/api/remote/second-reset', now(), CAPS), REMOTE_STEP_UP_ELSEWHERE, 'the trusted browser opened a bounded route in a new window');
  // ... and never for a route that asks for a recent code: a code typed 11 hours ago is too old there, trusted or not.
  assert.equal(remoteStepUpRefusal(req({ [stepup.SESSION_HEADER]: 'd'.repeat(64), cookie }), '/api/personal-backup/on', now(), CAPS), REMOTE_STEP_UP_HERE, 'the browser\'s trust opened a route that asks for a recent code');
});
