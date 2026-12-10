'use strict';
/**
 * kosmos#10611 slice 1 (Josh 12-09 15:07: a click on his Mac should land where he talks to an agent OR a project): the
 * board keeps the project-post, needs-you and ready pushes it sent, and the Mac app's own status poll (?macnotice=,
 * the page's fetch) gets them as `macNotices`, so the page can post Kosmos's own notice for each.
 *
 * Guarded here, on the real board route with a stand-in coordinator (an injected sender):
 *   - a posted, needs_you or ready push that went to the phone is listed, with names and ids only;
 *   - a replied push is not (the page sees direct messages by their unread count);
 *   - a push the phone's own rule refuses (a room post with the room switch off by default, a muted project, the phone
 *     switch off, the cooldown) is not listed either;
 *   - only the Mac app's poll carries the list (CONTROL: a plain poll, and an agent's request with the same query);
 *   - the list forgets a push after 10 minutes.
 * The page half is in native-app.macproj-10611.test.js.
 *
 *   node --test server.macproj-10611.test.js
 */
require('./test-support/tmpscope');
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-10611-'));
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

require('./test-support/faketmux-win').serveOnWindows();   // kosmos#8378: fake tmux's reads on Windows
const { start, server, boardAuthState } = require('./server');
const phonenotify = require('./engine/phonenotify');

let base;
const sent = [];
const NOTIFY = path.join(STATE, 'phone-notify.json');
const phoneOn = (on = true) => fs.writeFileSync(NOTIFY, JSON.stringify({ on, notifyId: 'n1', token: 'knt1_proj10611tok0' }));
test.before(async () => {
  await start(0);
  phonenotify.setBadgeSource(null);   // the icon number is server.phonenotify-badge-9773.test.js's
  base = `http://127.0.0.1:${server.address().port}`;
  boardAuthState.on = false;
  phonenotify.setAvailableForTests(true);
  phonenotify.setSender((url, headers, body) => sent.push(JSON.parse(body)));
  fs.mkdirSync(STATE, { recursive: true });
  for (const f of ['mac_id', 'address', 'tls.crt', 'tls.key']) fs.writeFileSync(path.join(STATE, f), 'x');
  const remoteFile = require('./engine/remote').FILE;
  fs.mkdirSync(path.dirname(remoteFile), { recursive: true });
  fs.writeFileSync(remoteFile, JSON.stringify({ on: true }));
  phoneOn(true);
});
test.beforeEach(() => { sent.length = 0; phonenotify.resetMacForTests(); phonenotify.resetMacListForTests(); phonenotify.setClock(null); phoneOn(true); });
test.after(() => {
  phonenotify.resetMacForTests();
  phonenotify.resetMacListForTests();
  phonenotify.setSender(null);
  phonenotify.setClock(null);
  phonenotify.setAvailableForTests(phonenotify.PHONE_APP_CAN_RECEIVE);
  server.closeAllConnections(); server.close();
  fs.rmSync(SANDBOX, { recursive: true, force: true });
});

/* The page's own fetch, as the Mac app's web view sends it; the Mac app adds ?macnotice=<state> to every poll. */
const PAGE = { 'sec-fetch-site': 'same-origin' };
async function poll(query = '?macnotice=allowed', headers = PAGE) {
  const r = await fetch(base + '/api/status' + query, { headers });
  const said = Buffer.from(await r.arrayBuffer()).toString('utf8');
  assert.equal(r.status, 200, 'CONTROL: the status poll answered' + (r.status === 200 ? '' : ': ' + said.slice(0, 600)));
  return JSON.parse(said);
}
let n = 0;
const uniq = () => String(++n) + ':' + Date.now();
const posted = (names = true) => phonenotify.happened({ kind: 'posted', namesPerson: names, id: 'post:' + uniq(), agent: 'Mara',
  session: 'mara', project: 'Spring catalogue', projectId: 'p-spring' });
// Its own agent each time: the phone's needs-you cooldown is per agent, and these tests share one board.
const needsYou = (who = 'bo' + (++n)) => phonenotify.happened({ kind: 'needs_you', id: 'asked:' + uniq(), agent: 'Bo', session: who, project: null });
const ready = () => phonenotify.happened({ kind: 'ready', id: 'built:' + uniq(), agent: 'Gil', session: 'gil', project: 'Spring catalogue' });
const replied = () => phonenotify.happened({ kind: 'replied', id: 'reply:' + uniq(), agent: 'Nova', session: 'nova', project: null });

test('#10611: a project post, a needs-you item and ready work the phone was sent are listed for the Mac app, names and ids only', async () => {
  assert.equal(posted(), true, 'CONTROL: the post that names the person went to the phone');
  assert.equal(needsYou('bo'), true);
  assert.equal(ready(), true);
  const list = (await poll()).macNotices;
  assert.ok(Array.isArray(list), 'the Mac app\'s poll carries the list');
  assert.deepEqual(list.map((x) => x.kind), ['posted', 'needs_you', 'ready']);
  assert.deepEqual(list.map((x) => [x.agent, x.session, x.projectId]), [['Mara', 'mara', 'p-spring'], ['Bo', 'bo', null], ['Gil', 'gil', null]]);
  for (const x of list) assert.deepEqual(Object.keys(x).sort(), ['agent', 'at', 'id', 'kind', 'projectId', 'session'], 'no other field, so no words');
  assert.equal(sent.length, 3, 'CONTROL: the phone got the same three');
});

test('#10611: a direct message is not listed (the page sees it by its unread count)', async () => {
  assert.equal(replied(), true, 'CONTROL: it went to the phone');
  assert.deepEqual((await poll()).macNotices, []);
});

test('#10611: what the kind switches refuse is not listed: a plain room post (room switch off by default)', async () => {
  posted(false);
  assert.equal(sent.length, 0, 'CONTROL: the phone was not sent the plain room post');
  assert.deepEqual((await poll()).macNotices, []);
});

/* kosmos#10618 slice 2: the kind switches decide the Mac's notices, not the phone's state. Phone notifications off, or
   Kosmos+ switched off here, the Mac is still told; that kind's own switch off, it is not. The poll says whether "When an
   agent answers me" is on, for the page's own message notice. */
test('#10618 slice 2: the Mac is listed by the kind switches: phone off or Kosmos+ off still listed, the kind off not', async () => {
  phoneOn(false);
  assert.equal(needsYou(), false, 'CONTROL: with the phone switch off the phone is sent nothing');
  assert.deepEqual((await poll()).macNotices.map((x) => x.kind), ['needs_you'], 'the Mac was not told with the phone off');
  phonenotify.resetMacListForTests();
  phoneOn(true);
  const remoteFile = require('./engine/remote').FILE;
  fs.writeFileSync(remoteFile, JSON.stringify({ on: false }));
  try {
    assert.equal(needsYou(), false, 'CONTROL: with Kosmos+ off here the phone is sent nothing');
    assert.deepEqual((await poll()).macNotices.map((x) => x.kind), ['needs_you'], 'the Mac was not told with Kosmos+ off');
  } finally { fs.writeFileSync(remoteFile, JSON.stringify({ on: true })); }
  phonenotify.resetMacListForTests();
  fs.writeFileSync(NOTIFY, JSON.stringify({ on: true, notifyId: 'n1', token: 'knt1_proj10611tok0', kinds: { needsYou: false, replied: false } }));
  assert.equal(needsYou(), false, 'the phone was sent a kind switched off');
  const p = await poll();
  assert.deepEqual(p.macNotices, [], 'the Mac was told a kind switched off');
  assert.equal(p.macReplied, false, 'the poll did not say "When an agent answers me" is off');
  phoneOn(true);
  assert.equal((await poll()).macReplied, true, 'CONTROL: with the switch at its default the poll says on');
});

test('#10611: a muted project\'s post, and a repeat inside the cooldown, are not listed', async () => {
  // The board's own rule, as server.js wires it, with one project muted (#7210 levelAllows).
  phonenotify.setProjectLevel((pid) => (pid === 'p-spring' ? 'muted' : 'all'));
  try {
    assert.equal(posted(), false, 'CONTROL: the phone was not sent the muted project\'s post');
    assert.deepEqual((await poll()).macNotices, []);
  } finally {
    phonenotify.setProjectLevel((pid) => require('./engine/projects').notifyLevel(pid));
  }
  assert.equal(needsYou('cool'), true);
  assert.equal(needsYou('cool'), false, 'CONTROL: the second inside the cooldown was not sent');
  assert.equal((await poll()).macNotices.length, 1, 'only the one that went');
});

test('#10611: only the Mac app\'s own poll carries the list', async () => {
  needsYou();
  assert.equal((await poll()).macNotices.length, 1, 'CONTROL: the Mac app\'s poll has it');
  assert.equal('macNotices' in (await poll('')), false, 'a poll with no ?macnotice= reads as before');
  assert.equal('macNotices' in (await poll('?macnotice=allowed', {})), false, 'a request that is not the page\'s own fetch gets none');
  assert.equal('macNotices' in (await poll('?macnotice=allowed', { ...PAGE, 'x-kosmos-agent-token': 'kat_x' })), false,
    'an agent\'s request, even claiming to be the page, gets none');
});

test('#10611: a listed push is forgotten after 10 minutes', async () => {
  let t = Date.now();
  phonenotify.setClock(() => t);
  needsYou();
  assert.equal((await poll()).macNotices.length, 1);
  t += 9 * 60 * 1000;
  assert.equal((await poll()).macNotices.length, 1, 'still there at 9 minutes');
  t += 2 * 60 * 1000;
  assert.deepEqual((await poll()).macNotices, [], 'gone at 11');
});

/* kosmos#10618 slice 2 review 2: a demo or test install (#7448) never reaches a phone, and this computer's own list is
   still filled, since it never leaves the computer and the Mac app shows that same board. */
test('#10618 slice 2: a demo or test install lists for the Mac and sends the phone nothing', async () => {
  const before = process.env.KOSMOS_NO_PHONE_NOTICES;
  process.env.KOSMOS_NO_PHONE_NOTICES = '1';
  try {
    assert.equal(phonenotify.noPush(), true, 'CONTROL: the install is marked');
    assert.equal(needsYou(), false, 'a demo install returned true');
    assert.equal(sent.length, 0, 'a demo install sent the phone something');
    assert.deepEqual((await poll()).macNotices.map((x) => x.kind), ['needs_you'], 'the Mac was not told on a demo install');
  } finally { if (before === undefined) delete process.env.KOSMOS_NO_PHONE_NOTICES; else process.env.KOSMOS_NO_PHONE_NOTICES = before; }
});

/* kosmos#10618 slice 2 review 3: a caller that retries each minute while happened() is false (a stall, a sign-in warning)
   sends the same id again, and with the phone off that is every time. The Mac list holds it once, so repeats cannot fill
   the list and push a new notice out. CONTROL: a different id is still added; an id past the list's 10 minutes is new. */
test('#10618 slice 2: the same notice retried is listed once', async () => {
  let t = Date.now();
  phonenotify.setClock(() => t);
  phoneOn(false);
  const again = () => phonenotify.happened({ kind: 'needs_you', id: 'stall:same', agent: 'Bo', session: 'bo-same', project: null });
  for (let i = 0; i < 12; i++) { assert.equal(again(), false, 'CONTROL: the phone is off'); t += 60 * 1000; }
  let list = (await poll()).macNotices;
  assert.deepEqual(list.map((x) => x.id), ['stall:same'], 'a retried notice was listed more than once');
  assert.ok(list[0].at >= t - 60 * 1000, 'the repeat did not keep the entry fresh, so it could leave the list while still retried');
  needsYou();
  assert.equal((await poll()).macNotices.length, 2, 'CONTROL: a different notice is still listed');
  phonenotify.resetMacListForTests();
  again();
  t += 11 * 60 * 1000;
  assert.deepEqual((await poll()).macNotices, [], 'CONTROL: gone at 11 minutes');
  again();
  assert.deepEqual((await poll()).macNotices.map((x) => x.id), ['stall:same'], 'CONTROL: after the window the same id is new again');
});
