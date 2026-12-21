'use strict';
/**
 * kosmos#11233 slice 2: quiet hours. Through the real settings and reply routes, with a stand-in coordinator.
 *
 * Guarded here:
 *   - the setting saves and reads back; a bad one is refused; null turns it off;
 *   - a reply during quiet hours is kept at once, says so to the agent, and buzzes nothing;
 *   - when they end, ONE push goes, for the newest reply still waiting (from any agent); a Mac showing one agent's
 *     answer, or the person writing to that agent, takes only that agent's out;
 *   - at the end a Mac in use gets its chance first; the icon number is counted again as answers wait or stop;
 *   - the gates as they are at the end: a kind switched off meanwhile sends nothing;
 *   - CONTROL: outside quiet hours a reply buzzes at once and says nothing about quiet;
 *   - a needs-you notice is never held;
 *   - kosmos#11242: a push already waiting when they start joins them, in the order the answers were made.
 *
 *   node --test server.quiethours-11233.test.js
 */
require('./test-support/tmpscope');
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-11233q-'));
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
// kosmos#11259: wait for something that must happen by polling for it, up to `ms`, never by a fixed sleep a busy
// machine can outrun. A fixed wait is kept only to show that something did NOT happen.
async function until(fn, ms) { const t0 = Date.now(); while (!fn() && Date.now() - t0 < ms) await wait(20); }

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

let hand = null;   // the module's clock while a test moves it by hand (byHand, below); null: it runs on its own
async function reply(who, text) {
  if (hand !== null) hand += 10;   // two answers are never made at the same moment
  const r = await fetch(base + '/api/reply', { method: 'POST',
    headers: { 'content-type': 'application/json', 'x-kosmos-agent-token': sendertoken.mint(who).token }, body: JSON.stringify({ text }) });
  assert.equal((await r.json()).kept, true, 'fixture: the reply was not kept');
  const all = chat.readThread(chat.DIRECT, who).messages;
  return 'reply:' + all[all.length - 1].at + ':' + who;   // the push id of the reply just kept (server.js)
}

const quiet = (on) => fetch(base + '/api/settings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ quietHours: on }) });
const hourNow = () => new Date().getUTCHours();
// Quiet hours over the current UTC hour, on a UTC clock, ending `ms` from now on the module's clock.
// Returns the end hour, read once with the start, so a run that crosses a real hour cannot disagree with itself.
let shift = 0;
const AHEAD = 60000;   // quiet hours end a minute ahead: no reply over HTTP is that slow
function quietEndingIn(ms) {
  const t = Date.now();
  const h = new Date(t).getUTCHours();
  store.writeSettings({ timezone: 'UTC', quietHours: { from: h, to: (h + 1) % 24 } });
  const end = Math.floor(t / 3600000) * 3600000 + 3600000;
  shift = end - ms - t;
  phonenotify.setClock(() => Date.now() + shift);
  return (h + 1) % 24;
}
// kosmos#11259: quiet hours end when a test says so, never on a real-time wait. A test sets them to end a minute ahead
// (no reply over HTTP is that slow), then this moves the module's clock just past the end and asks the hold at once.
// `macInUse`: a Mac is seen in use on the new clock first, as its page would on its next poll.
// The sends that follow are synchronous here (no icon-number source is set), so a test may check them straight after.
function endQuiet({ macInUse = false } = {}) {
  const t = Date.now() + shift;
  shift += Math.floor(t / 3600000) * 3600000 + 3600000 - t + 10;
  if (macInUse) phonenotify.macInUse();
  phonenotify.quietRecheck();
}
test.afterEach(() => { shift = 0; phonenotify.setClock(null); phonenotify.resetQuietForTests(); store.writeSettings({ quietHours: null }); });

test('the setting saves and reads back; a bad one is refused; null turns it off', async () => {
  let r = await quiet({ from: 22, to: 7 });
  assert.equal(r.status, 200);
  assert.deepEqual((await r.json()).quietHours, { from: 22, to: 7 });
  assert.deepEqual((await (await fetch(base + '/api/settings')).json()).quietHours, { from: 22, to: 7 });
  for (const bad of [{ from: 7, to: 7 }, { from: 24, to: 7 }, { from: '22', to: 7 }, { from: 22 }, [22, 7], 'on']) {
    r = await quiet(bad);
    assert.equal(r.status, 400, JSON.stringify(bad) + ' was taken');
  }
  assert.deepEqual((await (await fetch(base + '/api/settings')).json()).quietHours, { from: 22, to: 7 }, 'a refused one changed it');
  r = await quiet(null);
  assert.equal((await r.json()).quietHours, null);
});

test('during quiet hours: kept at once, said to the agent, nothing buzzed; at the end one push, for the newest', async () => {
  const end = quietEndingIn(AHEAD);
  const before = chat.readThread(chat.DIRECT, 'ada').messages.length;
  const r = await fetch(base + '/api/reply', { method: 'POST',
    headers: { 'content-type': 'application/json', 'x-kosmos-agent-token': sendertoken.mint('ada').token }, body: JSON.stringify({ text: 'Done' }) });
  const j = await r.json();
  assert.equal(j.kept, true);
  assert.equal(chat.readThread(chat.DIRECT, 'ada').messages.length, before + 1, 'the message itself waited');
  assert.equal(j.quiet, 'It is your person\'s quiet hours until ' + (end % 12 === 0 ? 12 : end % 12) + (end < 12 ? 'am' : 'pm')
    + ' their time, so their phone is not buzzed for it now. When quiet hours end, one notification can go, for the newest answer they have not answered, or seen on a Mac.');
  await reply('kai', 'Also done');
  const newest = await reply('ada', 'And this');
  assert.deepEqual(ids(), [], 'a push went during quiet hours');
  assert.equal(phonenotify.quietHeldForTests(), 3);
  endQuiet();
  await wait(100);
  assert.deepEqual(ids(), [newest], 'not exactly one push, for the newest reply');
  assert.equal(phonenotify.quietHeldForTests(), 0);
});

test('the gates at the end: replies switched off meanwhile, nothing goes', async () => {
  quietEndingIn(AHEAD);
  await reply('ada', 'Done');
  onDisk({ replied: false });
  endQuiet();
  await wait(100);
  assert.deepEqual(ids(), []);
  assert.equal(phonenotify.quietHeldForTests(), 0, 'quiet hours did not end, so this proved nothing about the gates');
});

test('replies switched off before the answer: nothing is held, and the agent is not told of a buzz to come', async () => {
  quietEndingIn(AHEAD);
  onDisk({ replied: false });
  const r = await fetch(base + '/api/reply', { method: 'POST',
    headers: { 'content-type': 'application/json', 'x-kosmos-agent-token': sendertoken.mint('ada').token }, body: JSON.stringify({ text: 'Done' }) });
  const j = await r.json();
  assert.equal(j.kept, true);
  assert.equal('quiet' in j, false);
  assert.equal(phonenotify.quietHeldForTests(), 0);
});

test('quiet hours switched off while a push waits: it goes at once', async () => {
  quietEndingIn(AHEAD);
  const id = await reply('ada', 'Done');
  assert.equal(phonenotify.quietHeldForTests(), 1);
  assert.equal((await quiet(null)).status, 200);
  await wait(150);
  assert.deepEqual(ids(), [id]);
});

test('the computer slept past the end: the hold wakes, asks again, and sends; while still quiet it waits', async () => {
  phonenotify.setQuietTickForTests(50);
  quietEndingIn(AHEAD);
  const id = await reply('ada', 'Done');
  await wait(200);
  assert.deepEqual(ids(), [], 'woke and sent while still quiet');
  const later = phonenotify.now() + 120000;   // the module's clock jumps past the end, as after a sleep
  phonenotify.setClock(() => later);
  await until(() => ids().length > 0, 5000);   // the next 50 ms wake, however late a busy machine runs it
  assert.deepEqual(ids(), [id], 'did not send after the end');
});

test('the hold\'s own timer sends at the end, with no wake in between', async () => {
  quietEndingIn(AHEAD);
  const id = await reply('ada', 'Done');
  const t = Date.now() + shift;   // the module's clock now, however long the reply took
  shift += Math.floor(t / 3600000) * 3600000 + 3600000 - 50 - t;   // to 50 ms before the end
  phonenotify.quietRecheck();   // the hold arms its timer for the 50 ms left (the 5-minute wake is longer)
  assert.equal(phonenotify.quietHeldForTests(), 1, 'sent before the end');
  await until(() => ids().length > 0, 5000);
  assert.deepEqual(ids(), [id], 'the timer did not send at the end');
});

test('the person wrote to the agent while it waited: not sent', async () => {
  quietEndingIn(AHEAD);
  await reply('ada', 'Done');
  phonenotify.setPersonWroteAt(() => phonenotify.now() + 1);
  try {
    endQuiet();
    await wait(100);
    assert.deepEqual(ids(), []);
    assert.equal(phonenotify.quietHeldForTests(), 0);
  } finally { phonenotify.setPersonWroteAt((s) => chat.personWroteAt(s)); }
});

test('a Mac showed it: the waiting push is not sent', async () => {
  quietEndingIn(AHEAD);
  await reply('ada', 'Done');
  assert.equal(phonenotify.macShown('ada'), 1);
  endQuiet();
  await wait(100);
  assert.deepEqual(ids(), []);
});

test('two agents answer, then a Mac shows the first: the newest, the second, still goes', async () => {
  quietEndingIn(AHEAD);
  await reply('ada', 'Done');
  await reply('kai', 'Also done');
  assert.equal(phonenotify.quietHeldForTests(), 2, 'both answers count toward the one waiting push');
  assert.equal(phonenotify.macShown('ada'), 1, 'a Mac showing ada did not take ada\'s answer out');
  assert.equal(phonenotify.quietHeldForTests(), 1, 'kai\'s answer stopped waiting too');
  endQuiet();
  await wait(100);
  const got = ids();
  assert.equal(got.length, 1, 'not exactly one push at the end: ' + JSON.stringify(got));
  assert.match(got[0], /kai/, 'the push at the end is not the newest answer');
});

test('two agents answer, then a Mac shows the NEWEST: the older one, still unseen, goes at the end', async () => {
  quietEndingIn(AHEAD);
  await reply('ada', 'Done');
  await reply('kai', 'Also done');
  assert.equal(phonenotify.macShown('kai'), 1);
  endQuiet();
  await wait(100);
  const got = ids();
  assert.equal(got.length, 1, 'ada\'s unseen answer never buzzed: ' + JSON.stringify(got));
  assert.match(got[0], /ada/);
});

test('#11485: the newest agent is muted while both wait: the older one still goes, and the muted one does not', async () => {
  const mute = (notify) => fetch(base + '/api/agent-notify', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'kai', notify }) });
  try {
    quietEndingIn(AHEAD);
    await reply('ada', 'Done');
    await reply('kai', 'Also done');
    assert.equal((await mute('muted')).status, 200, 'fixture: the mute was not saved');
    endQuiet();
    await wait(100);
    const got = ids();
    assert.equal(got.length, 1, JSON.stringify(got));
    assert.match(got[0], /ada/, 'the unmuted agent\'s answer was lost with the muted one');
  } finally { await mute('all'); }
});

test('the person wrote to the newest agent: the older one still goes', async () => {
  let wroteKai = null;
  phonenotify.setPersonWroteAt((s) => (s === 'kai' ? wroteKai : null));
  try {
    quietEndingIn(AHEAD);
    await reply('ada', 'Done');
    await reply('kai', 'Also done');
    wroteKai = phonenotify.now() + 1;
    endQuiet();
    await wait(100);
    const got = ids();
    assert.equal(got.length, 1, JSON.stringify(got));
    assert.match(got[0], /ada/);
  } finally { phonenotify.setPersonWroteAt((s) => chat.personWroteAt(s)); }   // the board's own, as server.js sets it
});

test('the push at the end keeps its own answer\'s time: a message written after it ends the gathering window', async () => {
  let wroteAda = null;
  phonenotify.setPersonWroteAt((s) => (s === 'ada' ? wroteAda : null));
  // A long window, so a slow machine cannot let 'Next' fall outside it and pass with the end push's time wrong.
  phonenotify.setReplyWindowForTests(AHEAD);
  try {
    quietEndingIn(AHEAD);
    await reply('ada', 'Done');
    await wait(150);
    const between = phonenotify.now();   // after ada's answer, before kai's
    await wait(150);
    await reply('kai', 'Also done');
    assert.equal(phonenotify.macShown('kai'), 1);
    endQuiet();
    await wait(100);
    assert.equal(ids().length, 1, 'ada\'s answer did not go at the end: ' + JSON.stringify(ids()));
    wroteAda = between;   // the person wrote to ada after the answer that buzzed
    await reply('ada', 'Next');
    await wait(200);
    assert.equal(ids().length, 2, 'the next answer waited for the window: the push at the end carried kai\'s later time');
  } finally { phonenotify.setPersonWroteAt((s) => chat.personWroteAt(s)); phonenotify.setReplyWindowForTests(WINDOW); }
});

test('at the end, a Mac in use gets its chance first, as for any answer', async () => {
  phonenotify.setMacHoldForTests(600);
  try {
    quietEndingIn(AHEAD);
    await reply('ada', 'Done');
    endQuiet({ macInUse: true });   // quiet hours end now, with the Mac in use: the push waits for it (600 ms)
    assert.equal(phonenotify.quietHeldForTests(), 0, 'quiet hours did not end, so this proved nothing about the Mac');
    assert.deepEqual(ids(), [], 'the push went at once though a Mac was in use');
    assert.equal(phonenotify.macShown('ada'), 1, 'the Mac had nothing of ada\'s waiting');
    await wait(800);   // past the Mac's 600 ms
    assert.deepEqual(ids(), [], 'the push went though a Mac showed it');
  } finally { phonenotify.setMacHoldForTests(12 * 1000); }
});

test('the icon number is counted again when an answer starts waiting, and when one stops', async () => {
  let asked = 0;
  phonenotify.setBadgeSource(() => { asked += 1; return 1; });
  try {
    quietEndingIn(AHEAD);
    await reply('ada', 'Done');
    await until(() => asked > 0, 10000);   // the recount, however late a busy machine runs it
    assert.ok(asked > 0, 'holding an answer did not count the icon number again');
    asked = 0;
    phonenotify.macShown('ada');
    await until(() => asked > 0, 10000);
    assert.ok(asked > 0, 'dropping a waiting answer did not count the icon number again');
  } finally { phonenotify.setBadgeSource(null); phonenotify.resetBadgeForTests(); }
});

test('CONTROL: outside quiet hours a reply buzzes at once and says nothing about quiet', async () => {
  const h = hourNow();
  store.writeSettings({ timezone: 'UTC', quietHours: { from: (h + 2) % 24, to: (h + 3) % 24 } });
  const r = await fetch(base + '/api/reply', { method: 'POST',
    headers: { 'content-type': 'application/json', 'x-kosmos-agent-token': sendertoken.mint('kai').token }, body: JSON.stringify({ text: 'Now' }) });
  const j = await r.json();
  assert.equal(j.kept, true);
  assert.equal('quiet' in j, false);
  assert.equal(ids().length, 1, 'a reply outside quiet hours did not buzz');
});

test('a needs-you notice is never held', async () => {
  quietEndingIn(AHEAD);
  phonenotify.happened({ kind: 'needs_you', id: 'q-11233:1', agent: 'ada', session: 'ada', project: null });
  await wait(100);
  assert.deepEqual(ids(), ['q-11233:1']);
  assert.equal(phonenotify.quietHeldForTests(), 0);
});

/* kosmos#11242: a push already waiting when quiet hours start joins them, rather than going just after the start. */
// The tests that use byHand send answers over HTTP first, and a busy machine can take any time over them. So nothing in
// them races the real clock: the module's clock stands still until the test moves it, and the two waits that matter (the
// gathering window's end, a Mac's hold) are long timers the test fires itself, which moves the clock to when they were due.
const LATE_WINDOW = 40 * 60 * 1000;   // both end inside the hour of quiet, and neither comes by itself during a test
const LATE_MAC_HOLD = 20 * 60 * 1000;
async function byHand(fn) {
  const realSetTimeout = global.setTimeout;
  const realClearTimeout = global.clearTimeout;
  let armed = [];
  global.setTimeout = (cb, ms, ...args) => {
    const timer = realSetTimeout(cb, ms, ...args);
    if (ms > LATE_MAC_HOLD - 1000 && ms <= LATE_WINDOW) armed.push({ cb, ms, timer, due: hand + ms });
    return timer;
  };
  global.clearTimeout = (timer) => { armed = armed.filter((a) => a.timer !== timer); realClearTimeout(timer); };   // one the board cancelled is never fired
  // Fires the one timer waiting for `ms` (less the moments between two answers), as if its time had come.
  const fire = (ms, what) => {
    const due = armed.filter((a) => a.ms > ms - 1000 && a.ms <= ms);
    assert.equal(due.length, 1, 'fixture: not exactly one timer waits for ' + what);
    clearTimeout(due[0].timer);
    hand = Math.max(hand, due[0].due);
    due[0].cb();
  };
  const hour = Math.floor(Date.now() / 3600000) * 3600000;
  const at = (n) => new Date(hour + n * 3600000).getUTCHours();
  hand = hour + 1800000;
  phonenotify.setClock(() => hand);
  phonenotify.setReplyWindowForTests(LATE_WINDOW);
  phonenotify.setMacHoldForTests(LATE_MAC_HOLD);
  try {
    await fn({
      // Quiet hours over the next hour on the module's clock, which is now a minute before it.
      quietAhead: () => { store.writeSettings({ timezone: 'UTC', quietHours: { from: at(1), to: at(2) } }); hand = hour + 3600000 - 60000; },
      startQuiet: () => { hand = hour + 3600000 + 10; },
      endQuiet: () => { hand = hour + 2 * 3600000 + 10; phonenotify.quietRecheck(); },
      // Quiet hours over the hour the module's clock is in.
      quietNow: () => store.writeSettings({ timezone: 'UTC', quietHours: { from: at(0), to: at(1) } }),
      windowEnds: () => fire(LATE_WINDOW, 'the gathering window'),
      macHoldEnds: () => fire(LATE_MAC_HOLD, 'the Mac'),
    });
  } finally {
    global.setTimeout = realSetTimeout;
    global.clearTimeout = realClearTimeout;
    for (const a of armed) clearTimeout(a.timer);
    hand = null;
    phonenotify.setClock(null);
    phonenotify.setReplyWindowForTests(WINDOW);
    phonenotify.setMacHoldForTests(12 * 1000);
  }
}

test('#11242: an answer gathered when quiet hours start waits for their end; CONTROL: without them it goes at the window\'s end', () => byHand(async ({ quietAhead, startQuiet, endQuiet, windowEnds }) => {
  quietAhead();
  const first = await reply('ada', 'On it');
  const second = await reply('ada', 'Done');
  assert.deepEqual(ids(), [first], 'fixture: the second was not gathered');
  assert.equal(phonenotify.quietHeldForTests(), 0, 'fixture: quiet hours had already begun, so it was not gathered');
  startQuiet();
  windowEnds();
  assert.deepEqual(ids(), [first], 'the gathered answer buzzed during quiet hours');
  assert.equal(phonenotify.quietHeldForTests(), 1);
  endQuiet();
  await wait(100);
  assert.deepEqual(ids(), [first, second], 'the gathered answer did not go when quiet hours ended');

  store.writeSettings({ quietHours: null });
  phonenotify.resetCooldownForTests();
  sent = [];
  const a = await reply('ada', 'On it');
  const b = await reply('ada', 'Done');
  assert.deepEqual(ids(), [a], 'CONTROL fixture: the second was not gathered');
  windowEnds();
  assert.deepEqual(ids(), [a, b], 'CONTROL');
}));

test('#11242: an older answer that joins late goes neither before another agent\'s newer one, nor instead of it', () => byHand(async ({ quietAhead, startQuiet, endQuiet, windowEnds }) => {
  quietAhead();
  await reply('ada', 'On it');
  await reply('ada', 'Done');
  assert.equal(phonenotify.quietHeldForTests(), 0, 'fixture: quiet hours had already begun, so it was not gathered');
  startQuiet();
  const kai = await reply('kai', 'Made during quiet hours');
  windowEnds();
  assert.equal(phonenotify.quietHeldForTests(), 2, 'ada\'s gathered answer did not join');
  assert.equal(phonenotify.quietHolding(kai), true, 'the older answer became the one to go');
  sent = [];
  endQuiet();
  await wait(100);
  assert.deepEqual(ids(), [kai]);
}));

test('#11242: nor does it replace the same agent\'s newer one, and it is still counted', () => byHand(async ({ quietAhead, startQuiet, endQuiet, windowEnds }) => {
  quietAhead();
  await reply('ada', 'On it');
  await reply('ada', 'Nearly');
  startQuiet();
  const newest = await reply('ada', 'Made during quiet hours');
  assert.equal(phonenotify.quietHeldForTests(), 1, 'fixture: the gathered one joined too early');
  windowEnds();
  assert.equal(phonenotify.quietHeldForTests(), 2);
  sent = [];
  endQuiet();
  await wait(100);
  assert.deepEqual(ids(), [newest]);
}));

test('#11242: an answer waiting for a Mac in use when quiet hours start waits for their end', () => byHand(async ({ quietAhead, startQuiet, endQuiet, macHoldEnds }) => {
  quietAhead();
  phonenotify.macInUse();
  const id = await reply('ada', 'Done');
  assert.equal(phonenotify.quietHeldForTests(), 0, 'fixture: quiet hours had already begun');
  startQuiet();
  macHoldEnds();
  assert.deepEqual(ids(), [], 'it buzzed during quiet hours');
  assert.equal(phonenotify.quietHeldForTests(), 1);
  phonenotify.resetMacForTests();   // the Mac is no longer in use
  endQuiet();
  await wait(100);
  assert.deepEqual(ids(), [id]);
}));

test('#11242: an answer whose newer one already buzzed does not join, so it cannot take another agent\'s place', () => byHand(async ({ quietAhead, startQuiet, endQuiet, windowEnds, macHoldEnds }) => {
  try {
    quietAhead();
    await reply('kai', 'On it');
    const kai = await reply('kai', 'Done');   // gathered
    phonenotify.macInUse();
    await reply('ada', 'Nearly');   // waits for the Mac
    phonenotify.setGuideCheckForTests(() => true);   // the Mac can no longer show it
    const newer = await reply('ada', 'Done');
    assert.equal(ids().includes(newer), true, 'fixture: ada\'s newer answer did not buzz at once');
    assert.equal(phonenotify.quietHeldForTests(), 0, 'fixture: quiet hours had already begun');
    startQuiet();
    macHoldEnds();
    windowEnds();
    assert.equal(phonenotify.quietHeldForTests(), 1, 'ada\'s older answer joined, or kai\'s did not');
    sent = [];
    endQuiet();
    await wait(100);
    assert.deepEqual(ids(), [kai]);
  } finally { phonenotify.setGuideCheckForTests(null); }
}));

test('#11242: quiet hours switched on and off inside an agent\'s window: the push at their end is gathered, then goes once', () => byHand(async ({ quietNow, windowEnds }) => {
  const first = await reply('ada', 'On it');
  assert.deepEqual(ids(), [first]);
  quietNow();
  const second = await reply('ada', 'Done');
  assert.equal(phonenotify.quietHeldForTests(), 1);
  assert.equal((await quiet(null)).status, 200);
  assert.deepEqual(ids(), [first], 'the push at the end did not wait for the window');
  windowEnds();
  assert.deepEqual(ids(), [first, second]);
}));

test('#11242: at the end, an answer dropped because the person wrote has the icon number counted, though another still waits', async () => {
  let asked = 0;
  let wroteAda = null;
  phonenotify.setPersonWroteAt((s) => (s === 'ada' ? wroteAda : null));
  phonenotify.setBadgeSource(() => { asked += 1; return 1; });
  try {
    quietEndingIn(AHEAD);
    await reply('ada', 'Done');
    await reply('kai', 'Also done');
    await wait(2600);   // the counts their holds asked for: BADGE_SETTLE_MS and a little
    asked = 0;
    wroteAda = phonenotify.now();
    phonenotify.setClock(((at) => () => at)(phonenotify.now() + 3600000));   // past the end, before the hold looks
    phonenotify.macInUse();   // kai's push now waits for this Mac, so no push carries a number
    phonenotify.quietRecheck();
    assert.equal(phonenotify.quietHeldForTests(), 0, 'fixture: quiet hours did not end');
    await wait(2600);
    assert.deepEqual(ids().filter(Boolean), [], 'fixture: kai\'s push did not wait for the Mac');   // the number alone has no id
    assert.ok(asked > 0, 'the icon number was not counted again');
  } finally {
    phonenotify.setBadgeSource(null); phonenotify.resetBadgeForTests();
    phonenotify.setPersonWroteAt((s) => chat.personWroteAt(s));
  }
});
