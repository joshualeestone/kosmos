'use strict';
/**
 * kosmos#9827 slice 2 (Josh 12-05 12:39: "All of the notifications I get on my Mac still open up the iPhone mirroring
 * thing"; Splinter's ruling 12:41): while a Mac showing this board is in use and can show Kosmos's own notice, a
 * `replied` push waits for that Mac; when it says it showed the message, the push never reaches the phone, so macOS
 * has no iPhone copy to mirror. Every other case sends the push as before.
 *
 * Guarded here, on the real board routes with a stand-in coordinator (an injected sender):
 *   - CONTROL: no Mac in use, the push goes at once;
 *   - a Mac in use (the status poll with ?macuse=1) holds it, and POST /api/mac-notice/shown drops it;
 *   - no "shown" within the hold: it goes, late, once;
 *   - "shown" for another agent drops nothing;
 *   - a Mac that stopped polling as in use no longer holds anything (20 s);
 *   - only `replied` waits (needs_you goes at once);
 *   - an agent's request can neither mark a Mac in use nor say "shown".
 * The page and app halves are pinned in native-app.macinuse-9827.test.js.
 *
 *   node --test server.macinuse-9827.test.js
 */
require('./test-support/tmpscope');
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-9827use-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_FAKE_PANES = path.join(SANDBOX, 'panes.txt');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
const STATE = path.join(SANDBOX, 'remote');
process.env.AGENT_WORKFORCE_TUNNEL_STATE = STATE;
process.env.AGENT_WORKFORCE_TUNNEL_COORDINATOR = 'https://coord.example.test';

require('./test-support/faketmux-win').serveOnWindows();   // kosmos#8378: fake tmux's reads on Windows, where its script cannot run
const { start, server, boardAuthState } = require('./server');
const phonenotify = require('./engine/phonenotify');

const HOLD_MS = 300;
let base;
const sent = [];
test.before(async () => {
  await start(0);
  phonenotify.setBadgeSource(null);   // the icon number is server.phonenotify-badge-9773.test.js's
  base = `http://127.0.0.1:${server.address().port}`;
  boardAuthState.on = false;
  phonenotify.setAvailableForTests(true);
  phonenotify.setSender((url, headers, body) => sent.push(JSON.parse(body)));
  phonenotify.setMacHoldForTests(HOLD_MS);
  fs.mkdirSync(STATE, { recursive: true });
  for (const f of ['mac_id', 'address', 'tls.crt', 'tls.key']) fs.writeFileSync(path.join(STATE, f), 'x');
  const remoteFile = require('./engine/remote').FILE;
  fs.mkdirSync(path.dirname(remoteFile), { recursive: true });
  fs.writeFileSync(remoteFile, JSON.stringify({ on: true }));
  fs.writeFileSync(path.join(STATE, 'phone-notify.json'), JSON.stringify({ on: true, notifyId: 'n1', token: 'knt1_usetoken01234' }));
});
test.beforeEach(() => { sent.length = 0; phonenotify.resetMacForTests(); phonenotify.resetCooldownForTests(); phonenotify.setClock(null); });   // kosmos#10847: no window left over from the test before
test.after(() => {
  phonenotify.resetMacForTests();
  phonenotify.setSender(null);
  phonenotify.setClock(null);
  phonenotify.setMacHoldForTests(12000);
  phonenotify.setAvailableForTests(phonenotify.PHONE_APP_CAN_RECEIVE);
  server.closeAllConnections(); server.close();
  fs.rmSync(SANDBOX, { recursive: true, force: true });
});

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const replied = (who) => phonenotify.happened({ kind: 'replied', id: 'reply:' + Date.now() + ':' + who, agent: who, session: who, project: null });
/* The page's own fetch, as the Mac app's web view sends it (review: only that may mark a Mac in use or say "shown"). */
const PAGE = { 'sec-fetch-site': 'same-origin' };
async function poll(query = '', headers = PAGE) {
  const r = await fetch(base + '/api/status' + query, { headers });
  const said = Buffer.from(await r.arrayBuffer()).toString('utf8');
  // A 500 carries the board's own words for why (kosmos#9827: red on Windows only, with nothing else to read).
  assert.equal(r.status, 200, 'CONTROL: the status poll answered' + (r.status === 200 ? '' : ': ' + said.slice(0, 600)));
}
async function shown(session, headers = PAGE) {
  const r = await fetch(base + '/api/mac-notice/shown', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify({ session }) });
  await r.arrayBuffer();
  return r.status;
}

test('CONTROL: with no Mac in use, a reply goes to the phone at once, as before', async () => {
  await poll();   // a plain poll (a browser, an older app): not in use
  assert.equal(replied('bo'), true);
  assert.deepEqual(sent.map((m) => [m.kind, m.session]), [['replied', 'bo']]);
});

test('a Mac in use holds the reply; when it says it showed it, the phone never gets it', async () => {
  await poll('?macuse=1');
  assert.equal(replied('bo'), true, 'happened still says it took the event');
  assert.equal(sent.length, 0, 'held, not sent at once');
  assert.equal(await shown('bo'), 204);
  await wait(HOLD_MS + 200);
  assert.equal(sent.length, 0, 'the Mac showed it: no phone push, ever');
});

test('a Mac in use that never says "shown" (its notice failed): the reply still goes, once, after the hold', async () => {
  await poll('?macuse=1');
  replied('bo');
  assert.equal(sent.length, 0);
  await wait(HOLD_MS + 200);
  assert.deepEqual(sent.map((m) => [m.kind, m.session]), [['replied', 'bo']]);
  assert.equal(await shown('bo'), 204, 'a late "shown" is answered');
  await wait(50);
  assert.equal(sent.length, 1, 'and changes nothing: no second push, nothing taken back');
});

test('"shown" for one agent leaves another agent\'s held reply to go', async () => {
  await poll('?macuse=1');
  replied('bo');
  replied('mara');
  await shown('bo');
  await wait(HOLD_MS + 200);
  assert.deepEqual(sent.map((m) => m.session), ['mara']);
});

test('a Mac that stopped saying "in use" (asleep, locked, idle, Kosmos closed) holds nothing after 20 s', async () => {
  let now = 1_000_000;
  phonenotify.setClock(() => now);
  await poll('?macuse=1');
  now += phonenotify.MAC_IN_USE_FRESH_MS - 1000;
  replied('bo');
  assert.equal(sent.length, 0, 'still fresh: held');
  phonenotify.resetMacForTests();
  await poll('?macuse=1');
  now += phonenotify.MAC_IN_USE_FRESH_MS + 1;
  replied('bo');
  assert.deepEqual(sent.map((m) => m.session), ['bo'], 'stale: sent at once');
});

test('only a reply waits: needs_you goes at once even while a Mac is in use', async () => {
  await poll('?macuse=1');
  phonenotify.happened({ kind: 'needs_you', id: 'ask:' + Date.now() + ':bo', agent: 'bo', session: 'bo', project: null });
  assert.deepEqual(sent.map((m) => m.kind), ['needs_you']);
});

test('an agent cannot quiet the phone: its token marks no Mac in use and its "shown" is refused', async () => {
  await poll('?macuse=1', { ...PAGE, 'x-kosmos-agent-token': 'a'.repeat(64) });
  replied('bo');
  assert.deepEqual(sent.map((m) => m.session), ['bo'], 'an agent\'s ?macuse=1 is ignored: sent at once');
  sent.length = 0;
  await poll('?macuse=1');
  replied('mara');
  assert.equal(await shown('mara', { ...PAGE, 'x-kosmos-agent-token': 'a'.repeat(64) }), 403);
  await wait(HOLD_MS + 200);
  assert.deepEqual(sent.map((m) => m.session), ['mara'], 'the refused "shown" dropped nothing');
});

test('a "shown" with no session, or a body that is not JSON, is refused', async () => {
  assert.equal(await shown(''), 400);
  const r = await fetch(base + '/api/mac-notice/shown', { method: 'POST', headers: { ...PAGE, 'content-type': 'application/json' }, body: 'nope' });
  await r.arrayBuffer();
  assert.equal(r.status, 400);
});

/* kosmos#9827 (Josh 12-05 12:53): the app's notice state rides the poll, and the board logs each change, so "I never got
   one" can be read on the board without that person's Mac. */
async function saidLines(fn) {
  const lines = [];
  const orig = process.stderr.write.bind(process.stderr);
  process.stderr.write = (chunk, ...rest) => { const t = String(chunk); if (t.includes('says its own notices are')) lines.push(t.trim()); return orig(chunk, ...rest); };
  try { await fn(); } finally { process.stderr.write = orig; }
  return lines;
}

test('the board logs a Mac\'s notice state once per change, and says whether it came through Kosmos+', async () => {
  phonenotify.resetMacNoticeSaidForTests();
  const lines = await saidLines(async () => {
    await poll('?macnotice=old', { ...PAGE, 'x-forwarded-for': '203.0.113.9' });
    await poll('?macnotice=old', { ...PAGE, 'x-forwarded-for': '203.0.113.9' });
    await poll('?macuse=1&macnotice=ask');
    await poll('?macnotice=allowed', { ...PAGE, 'x-forwarded-for': '203.0.113.9' });
  });
  assert.deepEqual(lines.map((l) => l.replace(/^.*phonenotify: /, '')), [
    'a Kosmos app viewing this board through Kosmos+ says its own notices are too old to show notices (a restart of Kosmos there would bring them) (old)',
    'a Kosmos app viewing this board on this Mac says its own notices are never asked by macOS yet (ask)',
    'a Kosmos app viewing this board through Kosmos+ says its own notices are allowed and showing (allowed)',
  ], 'a repeat of the same state logs nothing; each place keeps its own last state');
});

test('CONTROL: junk, an unknown word, or an agent\'s poll logs nothing', async () => {
  phonenotify.resetMacNoticeSaidForTests();
  const lines = await saidLines(async () => {
    await poll('?macnotice=hacked');
    await poll('?macnotice=ALLOWED');
    await poll('?macnotice=old', { ...PAGE, 'x-kosmos-agent-token': 'a'.repeat(64) });
    await poll('?macnotice=ask', {});                                       // curl or an agent's script: no Sec-Fetch-Site
    await poll('?macnotice=quiet', { 'sec-fetch-site': 'cross-site' });   // another site's page
    await poll('');
  });
  assert.deepEqual(lines, []);
  const control = await saidLines(async () => { await poll('?macnotice=denied'); });
  assert.equal(control.length, 1, 'CONTROL: the same harness sees a real state');
});

test('a request that is not the page\'s own fetch can neither hold a push nor drop one', async () => {
  await poll('?macuse=1', {});                                   // the board token alone, as an agent's script sends it
  replied('bo');
  assert.deepEqual(sent.map((m) => m.session), ['bo'], 'no Sec-Fetch-Site: not a Mac in use, sent at once');
  sent.length = 0; phonenotify.resetCooldownForTests();
  await poll('?macuse=1', { 'sec-fetch-site': 'same-site' });   // a sibling computer's page
  replied('bo');
  assert.deepEqual(sent.map((m) => m.session), ['bo'], 'a sibling read: sent at once');
  sent.length = 0;
  await poll('?macuse=1');
  replied('mara');
  assert.equal(await shown('mara', {}), 403, 'a "shown" with no Sec-Fetch-Site is refused');
  await wait(HOLD_MS + 200);
  assert.deepEqual(sent.map((m) => m.session), ['mara'], 'CONTROL: the page\'s own poll held it, and the refused "shown" dropped nothing');
});

test('two Macs in different states on one board log at most 6 lines in 10 minutes, not one every poll', async () => {
  phonenotify.resetMacNoticeSaidForTests();
  const lines = await saidLines(async () => {
    for (let i = 0; i < 10; i++) {
      await poll('?macnotice=allowed', { ...PAGE, 'x-forwarded-for': '203.0.113.9' });
      await poll('?macnotice=ask', { ...PAGE, 'x-forwarded-for': '203.0.113.10' });
    }
  });
  assert.equal(lines.length, 6, lines.join(' | '));
});

test('one Mac that changes and changes back is logged both times, so the last line is true', async () => {
  phonenotify.resetMacNoticeSaidForTests();
  const lines = await saidLines(async () => {
    for (const st of ['allowed', 'quiet', 'allowed']) await poll('?macnotice=' + st);
  });
  assert.deepEqual(lines.map((l) => /\((\w+)\)$/.exec(l)[1]), ['allowed', 'quiet', 'allowed']);
});

test('a change over the cap is not lost: it is written once there is room', async () => {
  phonenotify.resetMacNoticeSaidForTests();
  let now = 5_000_000;
  phonenotify.setClock(() => now);
  const states = ['allowed', 'quiet', 'allowed', 'quiet', 'allowed', 'quiet', 'denied'];
  const first = await saidLines(async () => { for (const st of states) await poll('?macnotice=' + st); });
  assert.equal(first.length, 6, 'six written, the seventh (denied) held back by the cap');
  now += 10 * 60 * 1000 + 1;
  const later = await saidLines(async () => { await poll('?macnotice=denied'); });
  assert.equal(later.length, 1, 'the same state on the next poll after the window: written, so the last line is true');
  assert.match(later[0], /\(denied\)$/);
});

test('the Guide\'s reply is never held: the Mac app does not show the Guide, so no "shown" could come', async () => {
  phonenotify.setGuideCheckForTests((s) => s === 'guide');
  try {
    await poll('?macuse=1');
    replied('guide');
    assert.deepEqual(sent.map((m) => m.session), ['guide'], 'sent at once');
    sent.length = 0;
    replied('bo');
    assert.equal(sent.length, 0, 'CONTROL: another agent is still held');
  } finally { phonenotify.setGuideCheckForTests(null); }
  await wait(HOLD_MS + 200);
});
