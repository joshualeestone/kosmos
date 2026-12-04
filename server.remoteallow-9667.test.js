'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#9667 (Josh 20:02 12-01: "we should make it so that I could do it remotely on any machine I have connected to
   Kosmos+"): a device can be allowed from a remote session. Against the real server, with the engine's allow, list and
   note replaced so a call that got through is seen, and the connector's capabilities stated by the test.

   What it pins: a full sign-in through the gate allows, and the allow is noted with the device it came from; a window
   opened from another computer allows once the second step was typed on the page, and is asked for it until then; and
   each lock refuses on its own (a session without a full sign-in, the device allowing itself, a code that is not the
   request's, a device not on this computer's list, a list that cannot be read, a request no longer waiting, a header the
   gate would never send, a full sign-in naming no device, a phone row with no code, a connector that may not strip a
   visitor's device header). A local Allow is unchanged. The shown code guards a stale sheet only: the page sends what the
   same list says, so the real check is the person comparing it with the new device.

     node --test server.remoteallow-9667.test.js */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-remoteallow-9667-'));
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
require('./test-support/faketmux-win').serveOnWindows();   // kosmos#9262: fake tmux's reads, served in process on Windows
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
process.env.AGENT_WORKFORCE_TUNNEL_BIN = '/usr/bin/false';

const test = require('node:test');
const assert = require('node:assert/strict');
const { start, server, REMOTE_ALLOW_WORDS } = require('./server');
const remote = require('./engine/remote');
const stepup = require('./engine/stepup');

const k1 = (w) => 'k1.' + w.repeat(32).slice(0, 32);   // a device id's real shape
const NEW = k1('NEWPHONE');
const MINE = k1('MACBOOK');
const CODE = 'QR-RX';
const SESSION = 'S'.repeat(40);

let base;
const calls = [];
const notes = [];
let pending, listed, raised;
const real = { deviceAllow: remote.deviceAllow, devicesList: remote.devicesList, pendingDevices: remote.pendingDevices,
  noteAllowedFrom: remote.noteAllowedFrom, connectorCapabilities: remote.connectorCapabilities, passes: stepup.passes };
remote.deviceAllow = async (id) => { calls.push('allow ' + id); return { ok: true, data: {} }; };
remote.pendingDevices = () => ({ devices: pending });
remote.devicesList = async () => listed;
remote.noteAllowedFrom = (id, from) => { notes.push(id + ' from ' + from); return { ok: true }; };
remote.connectorCapabilities = () => new Set(['session-headers', 'session-id']);
/* `raised` true: a code just typed. 'old': typed in this session more than ten minutes ago, so only a caller that asks
   for no recent code is answered yes (kosmos#9852). */
stepup.passes = (h, now, within) => (raised === 'old' ? within !== stepup.FRESH_MS : raised);
test.before(async () => { await start(0); base = `http://127.0.0.1:${server.address().port}`; });
test.after(() => {
  Object.assign(remote, { deviceAllow: real.deviceAllow, devicesList: real.devicesList, pendingDevices: real.pendingDevices,
    noteAllowedFrom: real.noteAllowedFrom, connectorCapabilities: real.connectorCapabilities });
  stepup.passes = real.passes;
  server.closeAllConnections(); server.close();
  fs.rmSync(SANDBOX, { recursive: true, force: true });
});
test.beforeEach(() => {
  calls.length = 0; notes.length = 0;
  pending = [{ device_id: NEW, name: 'iPhone', code: CODE }];
  listed = { ok: true, data: { devices: [{ device_id: MINE, name: 'MacBook' }] } };
  raised = false;
});

const PAGE = { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' };
const VIA_PLUS = { ...PAGE, 'x-forwarded-host': 'tmnt.kosmosplus.invalid', 'x-forwarded-proto': 'https', 'x-forwarded-for': '203.0.113.9' };
const now = () => String(Math.floor(Date.now() / 1000));
const SIGNED_IN = () => ({ ...VIA_PLUS, 'x-kosmos-session-iat': now(), 'x-kosmos-session-second': '1', 'x-kosmos-session-device': MINE });
const allow = async (headers, body) => {
  const res = await fetch(base + '/api/remote/devices/allow', { method: 'POST', headers, body: JSON.stringify(body) });
  return { status: res.status, body: await res.json().catch(() => null) };
};
const BODY = { device_id: NEW, name: 'iPhone', shown_code: CODE };

test('#9667: a full sign-in through Kosmos+ allows a waiting device, and the allow is noted with the device it came from', async () => {
  const got = await allow(SIGNED_IN(), BODY);
  assert.equal(got.status, 200, JSON.stringify(got.body));
  assert.deepEqual(calls, ['allow ' + NEW]);
  assert.deepEqual(notes, [NEW + ' from MacBook']);
});

test('#9667: a session without a full sign-in is asked to sign in again, and nothing is allowed', async () => {
  const got = await allow({ ...SIGNED_IN(), 'x-kosmos-session-second': '0' }, BODY);
  assert.equal(got.status, 403, JSON.stringify(got.body));
  assert.equal(got.body.code, 'remote_step_up');
  assert.deepEqual(calls, []);
  assert.deepEqual(notes, []);
});

test("#9667: a window opened from another computer (no sign-in of its own) is asked for the second step on the page, then allows", async () => {
  const ticket = { ...VIA_PLUS, 'x-kosmos-session-id': SESSION };
  const asked = await allow(ticket, BODY);
  assert.equal(asked.status, 403, JSON.stringify(asked.body));
  assert.equal(asked.body.stepUpHere, true, 'the page is not told to ask for the code here');
  assert.deepEqual(calls, []);
  raised = true;   // the second step typed on the page, for this session
  const got = await allow(ticket, BODY);
  assert.equal(got.status, 200, JSON.stringify(got.body));
  assert.deepEqual(calls, ['allow ' + NEW]);
  assert.deepEqual(notes, [NEW + ' from another of your computers']);
  /* kosmos#9852: the hold for a window's session is a day at most, and it opens the other gated routes; letting in
     ANOTHER device asks for a code from the last ten minutes. */
  calls.length = 0; notes.length = 0;
  raised = 'old';
  const later = await allow(ticket, BODY);
  assert.equal(later.status, 403, 'a code typed earlier in the session let another device in: ' + JSON.stringify(later.body));
  assert.equal(later.body.stepUpHere, true, 'the page is not told to ask for the code again here');
  assert.deepEqual(calls, []);
});

test('#9667: each lock refuses on its own, and reaches neither the allow nor the note', async () => {
  const cases = [
    ['the device allowing itself', { ...SIGNED_IN(), 'x-kosmos-session-device': NEW }, BODY, 403, REMOTE_ALLOW_WORDS.self],
    ['no code sent', SIGNED_IN(), { device_id: NEW, name: 'iPhone' }, 409, REMOTE_ALLOW_WORDS.code],
    ['a code that is not the request\'s', SIGNED_IN(), { ...BODY, shown_code: 'AB-CD' }, 409, REMOTE_ALLOW_WORDS.code],
    ['a request no longer waiting', SIGNED_IN(), { ...BODY, device_id: k1('GONE') }, 409, REMOTE_ALLOW_WORDS.gone],
    ['two device headers joined into one', { ...SIGNED_IN(), 'x-kosmos-session-device': MINE + ', ' + NEW }, BODY, 403, REMOTE_ALLOW_WORDS.unnamed],
    // A full sign-in that names no device is never read as a window from another computer (review 1).
    ['a full sign-in naming no device', (() => { const h = SIGNED_IN(); delete h['x-kosmos-session-device']; return h; })(), BODY, 403, REMOTE_ALLOW_WORDS.unnamed],
  ];
  for (const [what, headers, body, status, words] of cases) {
    calls.length = 0; notes.length = 0;
    const got = await allow(headers, body);
    assert.equal(got.status, status, what + ': ' + JSON.stringify(got.body));
    assert.equal(got.body.error, words.error, what);
    assert.deepEqual(calls, [], what + ' reached the allow');
    assert.deepEqual(notes, [], what + ' was noted');
  }
  // Not on this computer's list, and a list that cannot be read: both refuse.
  listed = { ok: true, data: { devices: [{ device_id: k1('OTHER'), name: 'Other' }] } };
  let got = await allow(SIGNED_IN(), BODY);
  assert.equal(got.status, 403, JSON.stringify(got.body));
  assert.equal(got.body.error, REMOTE_ALLOW_WORDS.notListed.error);
  listed = { ok: false, because: 'no answer' };
  got = await allow(SIGNED_IN(), BODY);
  assert.equal(got.status, 503, JSON.stringify(got.body));
  assert.equal(got.body.error, REMOTE_ALLOW_WORDS.unchecked.error);
  assert.deepEqual(calls, [], 'an unchecked device reached the allow');
});

test('#9667: a window from another computer that names a device not on the list is refused, never read as unnamed (review 3)', async () => {
  raised = true;
  listed = { ok: true, data: { devices: [{ device_id: k1('OTHER'), name: 'Other' }] } };
  const got = await allow({ ...VIA_PLUS, 'x-kosmos-session-id': SESSION, 'x-kosmos-session-device': MINE }, BODY);
  assert.equal(got.status, 403, JSON.stringify(got.body));
  assert.equal(got.body.error, REMOTE_ALLOW_WORDS.notListed.error);
  assert.deepEqual(calls, []);
});

test('#9667: a phone row with no code yet is refused; a cloud machine, which has none by design, is allowed (review 1)', async () => {
  pending = [{ device_id: NEW, name: 'iPhone', code: '' }];
  let got = await allow(SIGNED_IN(), { ...BODY, shown_code: '' });
  assert.equal(got.status, 409, JSON.stringify(got.body));
  assert.equal(got.body.error, REMOTE_ALLOW_WORDS.noCode.error);
  assert.deepEqual(calls, []);
  pending = [{ device_id: NEW, name: 'Cloud', code: '', cloud: true }];
  got = await allow(SIGNED_IN(), { device_id: NEW, name: 'Cloud' });
  assert.equal(got.status, 200, JSON.stringify(got.body));
  assert.deepEqual(calls, ['allow ' + NEW]);
});

test('kosmos#9731 (option 1): on a one-tap row the remote Allow keeps its stale-sheet guard, worded with no code; a fresh sheet allows', async () => {
  pending = [{ device_id: NEW, name: 'iPhone', code: CODE, phone_confirmed: true }];
  let got = await allow(SIGNED_IN(), { ...BODY, shown_code: 'AB-CD' });
  assert.equal(got.status, 409, JSON.stringify(got.body));
  assert.equal(got.body.error, REMOTE_ALLOW_WORDS.tapChanged.error);
  assert.equal(got.body.code, 'allow_code_changed', 'the page words a one-tap refusal by this tag');
  assert.doesNotMatch(got.body.error, /code/i, 'the card shows no code, so the refusal names none');
  pending = [{ device_id: NEW, name: 'iPhone', code: '', phone_confirmed: true }];
  got = await allow(SIGNED_IN(), { ...BODY, shown_code: '' });
  assert.equal(got.status, 409, JSON.stringify(got.body));
  assert.equal(got.body.error, REMOTE_ALLOW_WORDS.tapNoCode.error);
  assert.equal(got.body.code, 'allow_no_code', 'the page words a one-tap refusal by this tag');
  assert.doesNotMatch(got.body.error, /code/i);
  assert.deepEqual(calls, [], 'a refused one-tap Allow reached the tunnel');
  // Review 11: a device already turned away asks with its code on the page, so its refusal keeps the code words.
  pending = [{ device_id: NEW, name: 'iPhone', code: CODE, phone_confirmed: true, denied_at: 1756000000 }];
  got = await allow(SIGNED_IN(), { ...BODY, shown_code: 'AB-CD' });
  assert.equal(got.status, 409, JSON.stringify(got.body));
  assert.equal(got.body.error, REMOTE_ALLOW_WORDS.code.error);
  // CONTROL: the sheet the page just read allows, as for any phone.
  pending = [{ device_id: NEW, name: 'iPhone', code: CODE, phone_confirmed: true }];
  got = await allow(SIGNED_IN(), BODY);
  assert.equal(got.status, 200, JSON.stringify(got.body));
  assert.deepEqual(calls, ['allow ' + NEW]);
});

test("#9667: a connector that does not list session-id (so may not strip a visitor's device header) cannot allow remotely (review 1)", async () => {
  remote.connectorCapabilities = () => new Set(['session-headers']);
  try {
    const got = await allow(SIGNED_IN(), BODY);
    assert.equal(got.status, 403, JSON.stringify(got.body));
    assert.equal(got.body.error, REMOTE_ALLOW_WORDS.connector.error);
    assert.deepEqual(calls, []);
  } finally { remote.connectorCapabilities = () => new Set(['session-headers', 'session-id']); }
});

test('#9667: a joining computer is allowed remotely without a shown code (its typed code goes to the tunnel), and the other locks still hold (review 5)', async () => {
  const COMPUTER = 'computer:' + '0123456789abcdef'.repeat(2);
  pending = [{ device_id: COMPUTER, name: 'studio', code: '', joining_computer: true }];
  let got = await allow(SIGNED_IN(), { device_id: COMPUTER, code: '482 915' });
  assert.equal(got.status, 200, JSON.stringify(got.body));
  assert.deepEqual(calls, ['allow ' + COMPUTER]);
  calls.length = 0;
  listed = { ok: true, data: { devices: [{ device_id: k1('OTHER'), name: 'Other' }] } };
  got = await allow(SIGNED_IN(), { device_id: COMPUTER, code: '482 915' });
  assert.equal(got.status, 403, JSON.stringify(got.body));
  assert.equal(got.body.error, REMOTE_ALLOW_WORDS.notListed.error);
  assert.deepEqual(calls, []);
});

test('#9667: a device not on the list learns nothing about the request: it is refused as not listed even for a request that is gone (review 5)', async () => {
  listed = { ok: true, data: { devices: [{ device_id: k1('OTHER'), name: 'Other' }] } };
  const got = await allow(SIGNED_IN(), { ...BODY, device_id: k1('GONE') });
  assert.equal(got.status, 403, JSON.stringify(got.body));
  assert.equal(got.body.error, REMOTE_ALLOW_WORDS.notListed.error);
});

test('#9667 CONTROL: Allow at the computer itself is unchanged (no code needed, no device asked, nothing noted)', async () => {
  const got = await allow(PAGE, { device_id: NEW, name: 'iPhone' });
  assert.equal(got.status, 200, JSON.stringify(got.body));
  assert.deepEqual(calls, ['allow ' + NEW]);
  assert.deepEqual(notes, []);
});
