'use strict';
require('./test-support/tmpscope');

/**
 * kosmos#11233: `kosmos reply --status` (GET /api/inbox?status=1) also says when the person usually writes, on their
 * clock (the board's timezone setting), from their own messages over 14 days. Too few messages: it says it cannot
 * tell yet. The JSON form carries the same reading as `active`.
 *
 *   node --test server.activehours-11233.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-11233-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_FAKE_PANES = path.join(SANDBOX, 'panes.txt');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const { start, server, boardAuthState } = require('./server');
const fleet = require('./test-support/fleet');
const chat = require('./engine/chat');
const store = require('./engine/store');
const sendertoken = require('./engine/sendertoken');
const { assertSandboxedDataRoot } = require('./test-support/data-root-sandbox');
assertSandboxedDataRoot(SANDBOX, [store.ROOT, chat.threadFile(chat.DIRECT, 'kim')]);

let base;
const placed = { state: chat.DELIVERY.PLACED };

test.before(async () => {
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
  boardAuthState.token = 'BOARDTOKEN_11233_0123456789abcdef';
  boardAuthState.on = false;
});
test.after(() => { try { server.close(); } catch { /* best effort */ } });

async function status(who, asText = true) {
  const board = fleet.install([fleet.agent(who, { state: 'idle' })]);
  const tok = sendertoken.mint(who).token;
  try {
    const res = await fetch(base + '/api/inbox?status=1' + (asText ? '&as=text' : ''), { headers: { 'x-kosmos-agent-token': tok } });
    const text = await res.text();
    let json = {}; try { json = JSON.parse(text); } catch { /* text arm */ }
    return { code: res.status, text, json };
  } finally { sendertoken.revoke(who); board.restore(); }
}

const hourIn = (ms, tz) => Number(new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', hourCycle: 'h23' }).format(new Date(ms))) % 24;
const word = (h) => (h % 12 === 0 ? 12 : h % 12) + (h < 12 ? 'am' : 'pm');
// Tokyo's hours turn at :00 UTC and Kolkata's at :30. The route reads its own clock a moment after the test's, so the
// test starts at least 20 seconds clear of a half hour; it takes well under a second.
async function clearOfHourEdge() {
  const into = Date.now() % 1800000;
  if (into > 1800000 - 20000) await new Promise((r) => setTimeout(r, 1800000 - into + 500));
}
let T0;   // when the first test wrote its messages; the second reads the same ones

test('too few messages: it cannot tell yet; twelve at this hour on past days: that hour, on the person\'s clock, and now is inside it', async () => {
  await clearOfHourEdge();
  store.writeSettings({ timezone: 'Asia/Tokyo' });
  const now = Date.now();
  T0 = now;
  for (let d = 1; d <= 9; d += 1) chat.appendMessage(chat.DIRECT, 'kim', { text: 'hi ' + d, at: new Date(now - d * 86400000).toISOString(), delivery: placed });
  const few = await status('kim');
  assert.equal(few.code, 200, few.text);
  assert.match(few.text, /\nKosmos cannot tell yet when your person usually writes \(9 messages of theirs in the last 14 days\)\.\n$/);
  assert.equal((await status('kim', false)).json.active.enough, false);
  // Three more, in another agent's conversation: every conversation counts, not only the asker's.
  for (let d = 10; d <= 12; d += 1) chat.appendMessage(chat.DIRECT, 'ana', { text: 'hey ' + d, at: new Date(now - d * 86400000).toISOString(), delivery: placed });
  const h = hourIn(now, 'Asia/Tokyo');
  const got = await status('kim');
  assert.match(got.text, new RegExp('\\nYour person usually writes between ' + word(h) + ' and ' + word((h + 1) % 24)
    + ' \\(their time, from 12 messages in the last 14 days\\)\\. It is \\d+:\\d\\d[ap]m for them now, inside those hours\\. A re-ask that can wait is best sent then \\(kosmos remind can wake you\\); never hold back an urgent message for it\\.\\n$'));
  const j = (await status('kim', false)).json;
  assert.deepEqual(j.active, { enough: true, messages: 12, anyHour: false, scattered: false, partial: false, ranges: [{ from: h, to: (h + 1) % 24 }], inside: true, timezone: 'Asia/Tokyo' });
});

test('the hour is read on the board\'s timezone: another zone moves the range (control; neither zone has daylight saving, so a change inside the 14 days cannot move a message)', async () => {
  const now = T0;   // the messages' hour, not this test's clock
  store.writeSettings({ timezone: 'Asia/Kolkata' });
  const j = (await status('kim', false)).json;
  assert.equal(j.active.timezone, 'Asia/Kolkata');
  assert.deepEqual(j.active.ranges, [{ from: hourIn(now, 'Asia/Kolkata'), to: (hourIn(now, 'Asia/Kolkata') + 1) % 24 }]);
  assert.notEqual(hourIn(now, 'Asia/Kolkata'), hourIn(now, 'Asia/Tokyo'), 'CONTROL: the two zones are three and a half hours apart');
});

// kosmos#11233 slice 3: while the person's quiet hours hold, --status says until when, in text and as `quiet` in JSON.
test('slice 3: during quiet hours --status says until when; outside them, and with them off, it says nothing (controls)', async () => {
  const before = store.readSettings();
  try {
    let t = Date.now();
    if (3600000 - (t % 3600000) < 10000) { await new Promise((r) => setTimeout(r, 11000)); t = Date.now(); }   // clear of :00
    const h = new Date(t).getUTCHours();
    store.writeSettings({ timezone: 'UTC', quietHours: { from: h, to: (h + 1) % 24 } });
    const line = 'It is your person\'s quiet hours until ' + word((h + 1) % 24) + ' their time: a reply sent now reaches their conversation at once, but does not buzz their phone while quiet hours last. Only answers wait: a notice that you need them is not held for quiet hours. When quiet hours end, one notification can go, for the newest answer they have not answered, or seen on a Mac.';
    const during = await status('kim');
    assert.equal(during.code, 200);
    assert.equal(during.text.trimEnd().split('\n').pop(), line, 'the last line is the quiet-hours line');
    const j = (await status('kim', false)).json;
    assert.equal(j.quiet.until, new Date(Math.floor(t / 3600000) * 3600000 + 3600000).toISOString());
    store.writeSettings({ timezone: 'UTC', quietHours: { from: (h + 2) % 24, to: (h + 3) % 24 } });
    const outside = await status('kim');
    assert.ok(!/quiet hours/.test(outside.text), 'CONTROL: outside the hours nothing is said');
    assert.equal((await status('kim', false)).json.quiet, null);
    store.writeSettings({ quietHours: null });
    assert.ok(!/quiet hours/.test((await status('kim')).text), 'CONTROL: off, nothing is said');
  } finally { store.writeSettings({ quietHours: before.quietHours === undefined ? null : before.quietHours, timezone: before.timezone }); }
});

test('slice 3: a quiet-hours read that fails costs that line only; the rest of --status still comes (and quiet is null)', async () => {
  const qh = require('./engine/quiethours');
  const real = qh.quietStatus;
  const before = store.readSettings();
  try {
    let t = Date.now();
    if (3600000 - (t % 3600000) < 10000) { await new Promise((r) => setTimeout(r, 11000)); t = Date.now(); }   // clear of :00
    const h = new Date(t).getUTCHours();
    store.writeSettings({ timezone: 'UTC', quietHours: { from: h, to: (h + 1) % 24 } });
    qh.quietStatus = () => { throw new Error('settings unreadable'); };
    const r = await status('kim');
    assert.equal(r.code, 200);
    assert.ok(!/quiet hours/.test(r.text), 'no quiet line when the read failed');
    assert.match(r.text, /usually writes/, 'the active-hours line is still there');
    const j = await status('kim', false);
    assert.equal(j.code, 200);
    assert.equal(j.json.quiet, null);
    qh.quietStatus = real;
    assert.match((await status('kim')).text, /quiet hours until/, 'CONTROL: the same hours, read, are said');
  } finally { qh.quietStatus = real; store.writeSettings({ quietHours: before.quietHours === undefined ? null : before.quietHours, timezone: before.timezone }); }
});
