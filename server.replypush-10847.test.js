'use strict';
/**
 * kosmos#10847: an agent that answers in four messages buzzed the phone four times. The first reply buzzes at once; the
 * ones that follow from the same agent within the window are gathered into one push, carrying the latest; after the
 * window the next buzzes at once again. Through the real reply route, with a stand-in coordinator (an injected sender).
 *
 * Guarded here:
 *   - four replies in a burst: one push at once, one at the window's end, for the LATEST reply; after it, at once again;
 *   - CONTROL: one reply is one push, and two agents never share a window;
 *   - the person wrote to the agent since the buzz: the next reply buzzes at once, and what was gathered goes with it;
 *   - the person read the conversation: the gathered push is not sent;
 *   - the conversation cannot be read: the gathered push is sent (a reply is never lost to a failed read);
 *   - the gates as they are at the window's end (the switch turned off meanwhile);
 *   - a reply a Mac in use showed opens no window, and drops what was gathered;
 *   - a send that throws opens no window.
 *
 *   node --test server.replypush-10847.test.js
 */
require('./test-support/tmpscope');
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-10847-'));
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

require('./test-support/faketmux-win').serveOnWindows();
const fleet = require('./test-support/fleet');
const { start, server, boardAuthState } = require('./server');
const phonenotify = require('./engine/phonenotify');
const chat = require('./engine/chat');
const create = require('./engine/create');
const store = require('./engine/store');
const sendertoken = require('./engine/sendertoken');

const WINDOW = 400;
const NOTIFY = path.join(STATE, 'phone-notify.json');
const onDisk = (kinds) => fs.writeFileSync(NOTIFY, JSON.stringify({ on: true, notifyId: 'n1', token: 'knt1_usetoken01234', ...(kinds ? { kinds } : {}) }));
let base;
let board;
let sent = [];
const ids = () => sent.map((m) => m.id);
const keep = (url, headers, body) => sent.push(JSON.parse(body));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const atWindowEnd = () => wait(WINDOW + 150);

test.before(async () => {
  for (const n of ['ada', 'kai']) {
    fs.mkdirSync(create.workerDir(n), { recursive: true });
    fs.writeFileSync(path.join(create.workerDir(n), 'CLAUDE.md'), `# ${n}\n\nYou are **${n}**, a writer.\n`);
    store.writeProfile(n, { provider: 'anthropic' });
  }
  board = fleet.install([fleet.agent('ada', { state: 'idle' }), fleet.agent('kai', { state: 'idle' })]);
  await start(0);
  phonenotify.setBadgeSource(null);   // the icon number is server.phonenotify-badge-9773.test.js's
  base = `http://127.0.0.1:${server.address().port}`;
  boardAuthState.on = false;
  phonenotify.setAvailableForTests(true);
  phonenotify.setReplyWindowForTests(WINDOW);
  fs.mkdirSync(STATE, { recursive: true });
  for (const f of ['mac_id', 'address', 'tls.crt', 'tls.key']) fs.writeFileSync(path.join(STATE, f), 'x');
  const remoteFile = require('./engine/remote').FILE;
  fs.mkdirSync(path.dirname(remoteFile), { recursive: true });
  fs.writeFileSync(remoteFile, JSON.stringify({ on: true }));
});
test.beforeEach(() => {
  sent = [];
  onDisk();
  phonenotify.setSender(keep);
  phonenotify.resetMacForTests();
  phonenotify.resetCooldownForTests();
});
test.after(() => {
  phonenotify.resetMacForTests();
  phonenotify.resetCooldownForTests();
  phonenotify.setReplyWindowForTests(2 * 60 * 1000);
  phonenotify.setSender(null);
  phonenotify.setAvailableForTests(phonenotify.PHONE_APP_CAN_RECEIVE);
  for (const n of ['ada', 'kai']) sendertoken.revoke(n);
  server.closeAllConnections(); server.close();
  board.restore();
  fs.rmSync(SANDBOX, { recursive: true, force: true });
});

async function reply(who, text) {
  const r = await fetch(base + '/api/reply', { method: 'POST',
    headers: { 'content-type': 'application/json', 'x-kosmos-agent-token': sendertoken.mint(who).token }, body: JSON.stringify({ text }) });
  assert.equal((await r.json()).kept, true, 'fixture: the reply was not kept');
  const all = chat.readThread(chat.DIRECT, who).messages;
  return 'reply:' + all[all.length - 1].at + ':' + who;   // the push id of the reply just kept (server.js)
}
const personWrites = (who) => chat.appendMessage(chat.DIRECT, who, { text: 'And then?', at: new Date().toISOString(), delivery: { state: 'placed' } });

test('four replies in a burst: one push at once, one at the end for the latest, then at once again', async () => {
  const first = await reply('ada', 'One');
  assert.deepEqual(ids(), [first], 'the first reply did not buzz at once');
  await reply('ada', 'Two'); await reply('ada', 'Three');
  const last = await reply('ada', 'Four');
  assert.deepEqual(ids(), [first], 'a reply inside the window buzzed');
  await atWindowEnd();
  assert.deepEqual(ids(), [first, last], 'the gathered push is not exactly one, for the latest reply');
  const next = await reply('ada', 'Five');
  assert.deepEqual(ids(), [first, last, next], 'after the window a reply did not buzz at once');
});

test('CONTROL: one reply is one push, and each agent has its own window', async () => {
  const a = await reply('ada', 'One');
  const k = await reply('kai', 'One');
  assert.deepEqual(ids(), [a, k], 'one agent\'s reply held another\'s');
  await atWindowEnd();
  assert.deepEqual(ids(), [a, k], 'a second push came with nothing gathered');
});

test('the person wrote since the buzz: the answer buzzes at once, and nothing gathered follows it', async () => {
  const a = await reply('ada', 'One');
  await reply('ada', 'Two');
  await wait(5);
  personWrites('ada');
  await wait(5);
  const answer = await reply('ada', 'Here you are');
  assert.deepEqual(ids(), [a, answer], 'an answer the person is waiting for was held');
  await atWindowEnd();
  assert.deepEqual(ids(), [a, answer], 'an older gathered reply buzzed after the answer');
});

test('the person read the conversation: the gathered push is not sent; unreadable, it is', async () => {
  const a = await reply('ada', 'One');
  await reply('ada', 'Two');
  await wait(5);
  chat.markDmSeen('ada');
  await atWindowEnd();
  assert.deepEqual(ids(), [a], 'a reply already read buzzed');

  const b = await reply('ada', 'Three');
  const c = await reply('ada', 'Four');
  fs.writeFileSync(chat.DM_SEEN, '{not json');
  await atWindowEnd();
  fs.rmSync(chat.DM_SEEN);
  assert.deepEqual(ids(), [a, b, c], 'a failed read lost a gathered push');
});

test('the switch turned off inside the window: the gathered push is not sent', async () => {
  const a = await reply('ada', 'One');
  await reply('ada', 'Two');
  onDisk({ replied: false });
  await atWindowEnd();
  assert.deepEqual(ids(), [a]);
});

test('a Mac in use that shows a reply opens no window, and drops what was gathered', async () => {
  phonenotify.setMacHoldForTests(60);
  try {
    phonenotify.macInUse();
    await reply('ada', 'One');
    assert.equal(phonenotify.macShown('ada'), 1, 'fixture: the push was not waiting on the Mac');
    phonenotify.resetMacForTests();   // the Mac is no longer in use
    const b = await reply('ada', 'Two');
    assert.deepEqual(ids(), [b], 'a reply only the Mac showed held the next one from the phone');

    await reply('ada', 'Three');   // gathered
    phonenotify.macInUse();
    await reply('ada', 'Four');
    phonenotify.macShown('ada');
    await atWindowEnd();
    assert.deepEqual(ids(), [b], 'a gathered reply buzzed though the Mac showed a newer one');
  } finally { phonenotify.setMacHoldForTests(12000); }
});

test('a send that throws opens no window', async () => {
  phonenotify.setSender(() => { throw new Error('boom'); });
  await reply('ada', 'One');
  phonenotify.setSender(keep);
  const b = await reply('ada', 'Two');
  assert.deepEqual(ids(), [b], 'a push that never went held the next one');
});
