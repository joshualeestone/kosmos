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
const { remoteStepUpRefusal, REMOTE_STEP_UP, REMOTE_STEP_UP_HERE } = S;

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
  // CONTROL: the cookie without its session, and the session without its cookie.
  assert.equal(remoteStepUpRefusal(req({ [stepup.SESSION_HEADER]: 'd'.repeat(64), cookie }), '/api/connect/start', now(), CAPS), REMOTE_STEP_UP_HERE);
  assert.equal(remoteStepUpRefusal(req(ticket), '/api/connect/start', now(), CAPS), REMOTE_STEP_UP_HERE);
});

test('a sign-in with no second step is asked the same way', () => {
  const plain = { ...ticket, 'x-kosmos-session-iat': String(now() - 30), 'x-kosmos-session-second': '0' };
  assert.equal(remoteStepUpRefusal(req(plain), '/api/connect/start', now(), CAPS), REMOTE_STEP_UP_HERE);
});

test('a raised session never passes a time-bounded route', async () => {
  const cookie = await raisedCookie();
  for (const p of ['/api/remote/second-reset', '/api/remote/signin-start', '/api/remote/signin-register', '/api/remote/setup-start', '/api/remote/setup-complete',
    '/api/remote/company/start', '/api/remote/forget', '/api/org/enroll', '/api/federation/own-allow', '/api/federation/own-confirm',
    '/api/federation/join', '/api/federation/invite', '/api/federation/own-code', '/api/project/p1/webhooks']) {
    const got = remoteStepUpRefusal(req({ ...ticket, cookie }), p, now(), CAPS);
    assert.ok(got && got !== REMOTE_STEP_UP_HERE, p + ' passed, or offered the code, for a raised session');
  }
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
