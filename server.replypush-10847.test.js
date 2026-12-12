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
 *   - a read mark alone drops nothing (a page left open sets one), nor does a conversation that cannot be read;
 *   - they wrote after the gathered reply: it is not sent; a row a script wrote for them is not them;
 *   - they wrote while a Mac held the first reply: the answer buzzes at once;
 *   - the gates as they are at the window's end (the switch turned off meanwhile);
 *   - a reply a Mac in use showed opens no window, and drops what was gathered;
 *   - a reply a Mac held, arriving after a newer one, neither replaces it nor buzzes after it;
 *   - after a push that failed, thrown or reported later, the next reply goes at once; one gathered before the failure
 *     was known goes at the window's end.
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

const WINDOW = 1500;   // long enough for a few replies over HTTP on a loaded machine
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
const personWrites = (who, more = {}) => chat.appendMessage(chat.DIRECT, who, { ...more, text: 'And then?', at: new Date().toISOString(), delivery: { state: 'placed' } });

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

test('marked read by a page nobody is looking at, or unreadable: the gathered push still goes', async () => {
  const a = await reply('ada', 'One');
  const b = await reply('ada', 'Two');
  await wait(5);
  chat.markDmSeen('ada');   // what an open page does on every poll, with or without a person in front of it
  await atWindowEnd();
  assert.deepEqual(ids(), [a, b], 'a read mark lost a reply nobody saw');

  phonenotify.setPersonWroteAt(() => { throw new Error('boom'); });
  try {
    const c = await reply('ada', 'Three');
    const d = await reply('ada', 'Four');
    await atWindowEnd();
    assert.deepEqual(ids(), [a, b, c, d], 'a failed read lost a gathered push');
  } finally { phonenotify.setPersonWroteAt((s) => chat.personWroteAt(s)); }
});

test('the person wrote after the gathered reply: it is not sent; a row a script wrote for them changes nothing', async () => {
  const a = await reply('ada', 'One');
  await reply('ada', 'Two');
  await wait(5);
  personWrites('ada');
  await atWindowEnd();
  assert.deepEqual(ids(), [a], 'a reply they had already answered buzzed');

  const b = await reply('ada', 'Three');
  await wait(5);
  personWrites('ada', { automatic: true });
  await wait(5);
  const c = await reply('ada', 'Four');
  assert.deepEqual(ids(), [a, b], 'an automatic row ended the window');
  await atWindowEnd();
  assert.deepEqual(ids(), [a, b, c]);
});

test('the person wrote while a Mac held the first reply: the answer still buzzes at once', async () => {
  phonenotify.setMacHoldForTests(500);
  try {
    phonenotify.macInUse();
    const a = await reply('ada', 'One');   // held for the Mac
    await wait(5);
    personWrites('ada');
    await wait(5);
    const answer = await reply('ada', 'Here you are');   // held too
    await wait(700);   // the Mac showed neither
    assert.deepEqual(ids(), [a, answer], 'the answer was measured from when the first push went, not when its reply was made');
  } finally { phonenotify.setMacHoldForTests(12000); }
});

test('the switch turned off inside the window: the gathered push is not sent', async () => {
  const a = await reply('ada', 'One');
  await reply('ada', 'Two');
  onDisk({ replied: false });
  await atWindowEnd();
  assert.deepEqual(ids(), [a]);
});

test('a Mac in use that shows a reply opens no window, and drops what was gathered', async () => {
  phonenotify.setMacHoldForTests(1200);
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

/* The person is at the Mac, then leaves it. "In use" is set by the test, not left to real time running out: a slow
   runner once took 1.3 s between two replies, so a Mac left "in use for one more second" stopped holding the
   second reply (kosmos#10847 flake on Windows, 12-12). */
function macLeft() {
  phonenotify.setClock(() => Date.now() - (phonenotify.MAC_IN_USE_FRESH_MS - 10000));   // 10 s of "in use" left: room for a slow runner
  phonenotify.macInUse();
  phonenotify.setClock(null);
}
function macGone() {
  phonenotify.setClock(() => Date.now() - 2 * phonenotify.MAC_IN_USE_FRESH_MS);   // last seen long enough ago
  phonenotify.macInUse();
  phonenotify.setClock(null);
}
test('a reply held for a Mac never replaces a newer one, nor buzzes after it', async () => {
  try {
    // The hold ends inside the window: Ada's newer reply is gathered, Kai's has already buzzed.
    phonenotify.setReplyWindowForTests(5000);
    phonenotify.setMacHoldForTests(3200);   // 2 s after Ada's third reply comes, about 1.8 s before the window ends
    const a = await reply('ada', 'One');
    macLeft();
    await reply('ada', 'Two'); await reply('kai', 'Two');   // held for the Mac
    assert.deepEqual(ids(), [a], 'fixture: a reply was not held for the Mac');
    macGone();
    await wait(1200);
    const c = await reply('ada', 'Three');
    const k = await reply('kai', 'Three');
    assert.deepEqual(ids(), [a, k], 'fixture: the Mac still counted as in use');
    await wait(5300);
    assert.deepEqual(ids(), [a, k, c], 'an older reply replaced the newest, or buzzed after it');

    // The hold ends after the window: the gathered one has gone.
    sent = [];
    phonenotify.resetCooldownForTests();
    phonenotify.setReplyWindowForTests(4000);   // Six, at about 1.2 s, is gathered with 2.8 s to spare
    phonenotify.setMacHoldForTests(4800);   // ends 0.8 s after the window
    const d = await reply('ada', 'Four');
    macLeft();
    await reply('ada', 'Five');   // held for the Mac
    macGone();
    await wait(1200);
    const f = await reply('ada', 'Six');
    await wait(4600);   // about 1 s after the held reply's release
    assert.deepEqual(ids(), [d, f], 'a held reply buzzed after the newer, gathered one');
  } finally { phonenotify.setReplyWindowForTests(WINDOW); phonenotify.setMacHoldForTests(12000); phonenotify.resetMacForTests(); }
});

test('after a push that failed the next reply goes at once, and one already gathered goes at the end', async () => {
  phonenotify.setSender(() => { throw new Error('boom'); });
  await reply('ada', 'One');
  phonenotify.setSender(keep);
  const b = await reply('ada', 'Two');
  assert.deepEqual(ids(), [b], 'a push that never went held the next one');

  sent = [];
  phonenotify.resetCooldownForTests();
  let answer;
  phonenotify.setSender((url, headers, body, done) => { keep(url, headers, body); answer = answer || done; });
  await reply('ada', 'Three');
  answer(false);   // as a timeout or a 5xx reports it, some time after the send
  await reply('ada', 'Four');
  assert.equal(sent.length, 2, 'a push reported as failed held the next one');
  sent = [];
  phonenotify.resetCooldownForTests();
  answer = null;
  await reply('ada', 'Seven');
  const gathered = await reply('ada', 'Eight');
  answer(false);
  await atWindowEnd();
  assert.deepEqual(ids().slice(1), [gathered], 'a reply gathered behind a push that failed was lost');
  sent = [];
  phonenotify.resetCooldownForTests();
  answer = null;
  await reply('ada', 'Five');
  answer(true);
  await reply('ada', 'Six');
  assert.equal(sent.length, 1, 'CONTROL: one that went does hold the next');
});
