'use strict';
require('./test-support/tmpscope');

/**
 * kosmos#7155: after a gap (out of usage, a crash, a restart), `kosmos inbox --unanswered` lists the person's messages
 * after the agent's newest reply, and `--since <time>` only those at or after a time. Both filter before the limit,
 * and the limit says what it left out.
 *
 *   node --test server.inbox-unanswered-7155.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-7155-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_FAKE_PANES = path.join(SANDBOX, 'panes.txt');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const { start, server, boardAuthState, keepAgentReply } = require('./server');
const fleet = require('./test-support/fleet');
const chat = require('./engine/chat');
const sendertoken = require('./engine/sendertoken');
const { assertSandboxedDataRoot } = require('./test-support/data-root-sandbox');
assertSandboxedDataRoot(SANDBOX, [require('./engine/store').ROOT, chat.threadFile(chat.DIRECT, 'leo')]);

const TOK = 'BOARDTOKEN_7155_0123456789abcdef';
const WHO = 'leo';
let base;

let t0;
test.before(async () => {
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
  boardAuthState.token = TOK;
  boardAuthState.on = false;
  t0 = Date.parse('2026-10-25T10:00:00Z');
  const at = (s) => new Date(t0 + s * 1000).toISOString();
  const placed = { state: chat.DELIVERY.PLACED };
  chat.appendMessage(chat.DIRECT, WHO, { text: 'answered question', at: at(0), delivery: placed });
  keepAgentReply(WHO, 'Done.', at(10));
  chat.appendMessage(chat.DIRECT, WHO, { text: 'first unanswered', at: at(20), delivery: placed });
  chat.appendMessage(chat.DIRECT, WHO, { text: 'Yes', wire: '1', at: at(30), delivery: placed });
  keepAgentReply(WHO, 'Kosmos: your daily limit is reached', at(40), { kosmos: true });
  chat.appendMessage(chat.DIRECT, WHO, { text: 'lost one', at: at(50), delivery: { state: chat.DELIVERY.COULD_NOT } });
  chat.appendMessage(chat.DIRECT, WHO, { text: 'third unanswered', at: at(60), delivery: placed });
});
test.after(() => { try { server.close(); } catch { /* best effort */ } });

async function get(p) {
  const board = fleet.install([fleet.agent(WHO, { state: 'idle' })]);
  const tok = sendertoken.mint(WHO).token;
  try {
    const res = await fetch(base + p, { headers: { 'x-kosmos-agent-token': tok } });
    const text = await res.text();
    let json = {}; try { json = JSON.parse(text); } catch { /* text arm */ }
    return { code: res.status, text, json };
  } finally { sendertoken.revoke(WHO); board.restore(); }
}

test('#7155: --unanswered lists the person\'s messages after your newest reply, oldest first, a lost one marked', async () => {
  const r = await get('/api/inbox?as=text&unanswered=1');
  assert.equal(r.code, 200, r.text);
  const lines = r.text.trimEnd().split('\n');
  assert.deepEqual(lines.map((l) => l.replace(/^\S+ \S+ local \(\S+ \S+\) /, '')), [
    'the person: first unanswered',
    'the person [this did not reach you]: lost one',
    'the person: third unanswered',
  ], 'the menu answer, the answered question, your reply, or Kosmos\'s notice leaked in: ' + r.text);
  // Control: the plain read still shows the answered question and your reply, so the filter is what removed them.
  const all = await get('/api/inbox?as=text');
  assert.match(all.text, /answered question/);
  assert.match(all.text, /you: Done\./);
});

test('#7155: Kosmos\'s own notice never counts as your reply (unlike dmOwes during its pause, on purpose)', async () => {
  const r = await get('/api/inbox?unanswered=1');
  assert.equal(r.code, 200, r.text);
  assert.ok(r.json.messages.some((m) => m.text === 'first unanswered'), 'the notice at +40s hid the message at +20s: ' + r.text);
  assert.equal(r.json.later, 0);
});

test('#7155: --since keeps only messages at or after the time; an offset and a local time are read', async () => {
  const r = await get('/api/inbox?as=text&since=' + encodeURIComponent('2026-10-25T10:00:50Z'));
  assert.equal(r.code, 200, r.text);
  assert.deepEqual(r.text.trimEnd().split('\n').map((l) => l.replace(/^\S+ \S+ local \(\S+ \S+\) /, '')), [
    'the person [this did not reach you]: lost one', 'the person: third unanswered']);
  // Control: a real leap day and the last second of a day are read, so the range check is not refusing good times.
  for (const good of ['2028-02-29T05:22:00Z', '2026-10-25T23:59:59Z']) {
    assert.equal((await get('/api/inbox?since=' + encodeURIComponent(good))).code, 200, good);
  }
  const off = await get('/api/inbox?since=' + encodeURIComponent('2026-10-25T05:00:50-05:00'));
  assert.equal(off.json.messages.length, 2, 'an offset time was not read: ' + off.text);
  const off4 = await get('/api/inbox?since=' + encodeURIComponent('2026-10-25T05:00:50-0500'));
  assert.equal(off4.json.messages.length, 2, 'a +HHMM offset was not read: ' + off4.text);
  const d = new Date(t0 + 50000);
  const p2 = (n) => String(n).padStart(2, '0');
  const local = `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`;
  const loc = await get('/api/inbox?since=' + encodeURIComponent(local));
  assert.equal(loc.json.messages.length, 2, 'a local time was not read as this computer\'s: ' + local + ' ' + loc.text);
});

test('#7155: --since together with --unanswered narrows both ways', async () => {
  const r = await get('/api/inbox?unanswered=1&since=' + encodeURIComponent('2026-10-25T10:00:55Z'));
  assert.deepEqual(r.json.messages.map((m) => m.text), ['third unanswered']);
});

test('#7155: a time that is not a date with a clock time is refused, with how to write one', async () => {
  // kosmos#9601: a bare clock time ('10:00') is now today at that time; server.inbox-clocktime-9601.test.js pins it.
  for (const bad of ['yesterday', '2026-10-25', '2026-10-25T25:99', '', '2026-02-30T05:22:00Z', '2026-02-29T05:22', '2026-10-25T24:00', '2026-10-25T05:60', '0050-02-29T00:00Z']) {
    const r = await get('/api/inbox?as=text&since=' + encodeURIComponent(bad));
    assert.equal(r.code, 400, JSON.stringify(bad) + ' was accepted: ' + r.text);
    assert.match(r.text, /--since takes a date and a clock time/);
  }
});

test('#7155: with a filter the limit keeps the OLDEST, and names the --since that shows the rest', async () => {
  const r = await get('/api/inbox?as=text&unanswered=1&limit=1');
  assert.equal(r.code, 200, r.text);
  const lines = r.text.trimEnd().split('\n');
  assert.match(lines[0], /the person: first unanswered$/);
  assert.equal(lines[1], '2 later messages not shown: run kosmos inbox --unanswered --limit 1 --since 2026-10-25T10:00:50.000Z to see them.');
  // Without --unanswered the hint names no --unanswered, and the default limit is not repeated.
  const s1 = await get('/api/inbox?as=text&limit=2&since=' + encodeURIComponent('2026-10-25T10:00:00Z'));
  assert.equal(s1.text.trimEnd().split('\n').pop(), '4 later messages not shown: run kosmos inbox --limit 2 --since 2026-10-25T10:00:20.000Z to see them.');
  assert.equal(lines.length, 2);
  // Following that advice shows the rest, oldest first.
  const next = await get('/api/inbox?unanswered=1&since=' + encodeURIComponent('2026-10-25T10:00:50.000Z'));
  assert.deepEqual(next.json.messages.map((m) => m.text), ['lost one', 'third unanswered']);
  const j = await get('/api/inbox?unanswered=1&limit=2');
  assert.equal(j.json.later, 1);
  assert.equal(j.json.nextAt, '2026-10-25T10:01:00.000Z');
  // Control: the plain read with a limit keeps the NEWEST and adds no such line (its old output is unchanged).
  const plain = await get('/api/inbox?as=text&limit=1');
  assert.doesNotMatch(plain.text, /not shown/);
  assert.match(plain.text, /third unanswered/);
});

test('#7155: an empty answer says what was asked', async () => {
  const none = await get('/api/inbox?as=text&since=' + encodeURIComponent('2030-01-01T00:00:00Z'));
  assert.equal(none.text, 'No messages between you and the person since then.\n');
  const both = await get('/api/inbox?as=text&unanswered=1&since=' + encodeURIComponent('2030-01-01T00:00:00Z'));
  assert.match(both.text, /^Nothing unanswered/);
  keepAgentReply(WHO, 'Caught up.', new Date(t0 + 70000).toISOString());
  const clear = await get('/api/inbox?as=text&unanswered=1');
  assert.equal(clear.text, 'Nothing unanswered from the person.\n');
  assert.match(both.text, /^Nothing unanswered from the person since then\.$/m);
});

test('#7155: unanswered is timed as dmOwes times it, not by where a row sits; a row with no readable time is kept', async () => {
  const name = 'ivy';
  const board = fleet.install([fleet.agent(name, { state: 'idle' })]);
  const tok = sendertoken.mint(name).token;
  try {
    const at = (sec) => new Date(Date.parse('2026-10-25T12:00:00Z') + sec * 1000).toISOString();
    const placed = { state: chat.DELIVERY.PLACED };
    // Stored out of time order: the reply (+30s) is written BEFORE a question it came after (+10s).
    keepAgentReply(name, 'Answered.', at(30));
    chat.appendMessage(chat.DIRECT, name, { text: 'older question', at: at(10), delivery: placed });
    chat.appendMessage(chat.DIRECT, name, { text: 'newer question', at: at(40), delivery: placed });
    chat.appendMessage(chat.DIRECT, name, { text: 'no time on this one', at: 'garbled', delivery: placed });
    const res = await fetch(base + '/api/inbox?unanswered=1', { headers: { 'x-kosmos-agent-token': tok } });
    const j = await res.json();
    assert.deepEqual(j.messages.map((m) => m.text), ['newer question', 'no time on this one'],
      'a position-based cut would list the older, answered question: ' + JSON.stringify(j));
    const s2 = await fetch(base + '/api/inbox?since=' + encodeURIComponent(at(35)), { headers: { 'x-kosmos-agent-token': tok } });
    assert.deepEqual((await s2.json()).messages.map((m) => m.text), ['newer question', 'no time on this one']);
  } finally { sendertoken.revoke(name); board.restore(); }
});

test('#7155: more rows at one time than the limit does not hand out a --since that shows the same page again', async () => {
  const name = 'oak';
  const board = fleet.install([fleet.agent(name, { state: 'idle' })]);
  const tok = sendertoken.mint(name).token;
  try {
    const same = '2026-10-25T13:00:00.000Z';
    for (let i = 1; i <= 3; i += 1) chat.appendMessage(chat.DIRECT, name, { text: 'same ' + i, at: same, delivery: { state: chat.DELIVERY.PLACED } });
    const res = await fetch(base + '/api/inbox?as=text&unanswered=1&limit=2', { headers: { 'x-kosmos-agent-token': tok } });
    const last = (await res.text()).trimEnd().split('\n').pop();
    assert.equal(last, '1 later message not shown: add --limit 50 to see more.');
  } finally { sendertoken.revoke(name); board.restore(); }
});

test('#7155: the same-page check holds when rows are stored out of time order', async () => {
  const name = 'elm';
  const board = fleet.install([fleet.agent(name, { state: 'idle' })]);
  const tok = sendertoken.mint(name).token;
  try {
    const placed = { state: chat.DELIVERY.PLACED };
    // Stored order: a later row first, then two at an earlier, shared time. limit=1 keeps the first STORED row.
    chat.appendMessage(chat.DIRECT, name, { text: 'stored first, later time', at: '2026-10-25T14:00:09.000Z', delivery: placed });
    chat.appendMessage(chat.DIRECT, name, { text: 'b', at: '2026-10-25T14:00:01.000Z', delivery: placed });
    chat.appendMessage(chat.DIRECT, name, { text: 'c', at: '2026-10-25T14:00:01.000Z', delivery: placed });
    const res = await fetch(base + '/api/inbox?as=text&unanswered=1&limit=1', { headers: { 'x-kosmos-agent-token': tok } });
    const last = (await res.text()).trimEnd().split('\n').pop();
    // The shown row (14:00:09) passes --since 14:00:01, so that --since would show it again: --limit is named.
    assert.equal(last, '2 later messages not shown: add --limit 50 to see more.');
  } finally { sendertoken.revoke(name); board.restore(); }
});

test('#7155: with a filter, rows stored out of order are kept oldest by TIME, so paging never skips the oldest', async () => {
  const name = 'ash';
  const board = fleet.install([fleet.agent(name, { state: 'idle' })]);
  const tok = sendertoken.mint(name).token;
  try {
    const placed = { state: chat.DELIVERY.PLACED };
    chat.appendMessage(chat.DIRECT, name, { text: 'A', at: '2026-10-25T15:00:05.000Z', delivery: placed });
    chat.appendMessage(chat.DIRECT, name, { text: 'B', at: '2026-10-25T15:00:09.000Z', delivery: placed });
    chat.appendMessage(chat.DIRECT, name, { text: 'C, a held message stored last', at: '2026-10-25T15:00:01.000Z', delivery: placed });
    chat.appendMessage(chat.DIRECT, name, { text: 'no time', at: 'garbled', delivery: placed });
    const get1 = async (q) => (await fetch(base + '/api/inbox' + q, { headers: { 'x-kosmos-agent-token': tok } })).json();
    const all = await get1('?unanswered=1');
    assert.deepEqual(all.messages.map((m) => m.text), ['C, a held message stored last', 'A', 'B', 'no time']);
    const p1 = await get1('?unanswered=1&limit=1');
    assert.deepEqual(p1.messages.map((m) => m.text), ['C, a held message stored last']);
    assert.equal(p1.nextAt, '2026-10-25T15:00:05.000Z');
    // Control: without a filter the stored order and newest-kept rule are unchanged.
    const plain = await get1('?limit=2');
    assert.deepEqual(plain.messages.map((m) => m.text), ['C, a held message stored last', 'no time']);
    // The page whose next row has no printable time still names a way to see it.
    const res = await fetch(base + '/api/inbox?as=text&unanswered=1&limit=3', { headers: { 'x-kosmos-agent-token': tok } });
    assert.equal((await res.text()).trimEnd().split('\n').pop(), '1 later message not shown: add --limit 50 to see more.');
  } finally { sendertoken.revoke(name); board.restore(); }
});

test('kosmos#8258: a row shows this computer\'s date first, the UTC beside it, and the local stamp reads back as --since', async () => {
  const zoneBefore = process.env.TZ;
  process.env.TZ = 'Asia/Tokyo';
  try {
    chat.appendMessage(chat.DIRECT, WHO, { text: 'tz row', at: '2027-01-05T15:20:00.000Z', delivery: { state: chat.DELIVERY.PLACED } });
    const r = await get('/api/inbox?as=text&since=' + encodeURIComponent('2027-01-05T15:20:00Z'));
    assert.equal(r.text.trimEnd(), '2027-01-06 00:20:00 local (2027-01-05 15:20:00Z) the person: tz row');
    const same = await get('/api/inbox?as=text&since=' + encodeURIComponent('2027-01-06 00:20:00'));
    assert.match(same.text, /the person: tz row$/m, 'the printed local stamp did not read back as --since');
    const after = await get('/api/inbox?as=text&since=' + encodeURIComponent('2027-01-06 00:20:01'));
    assert.doesNotMatch(after.text, /tz row/, 'CONTROL: one second later leaves it out, so the stamp is what selected it');
  } finally { if (zoneBefore === undefined) delete process.env.TZ; else process.env.TZ = zoneBefore; }
});

test('kosmos#8258: a stored time that is the right shape but no real date is left out of the row', async () => {
  chat.appendMessage(chat.DIRECT, WHO, { text: 'odd date row', at: '2028-13-45T10:00:00Z', delivery: { state: chat.DELIVERY.PLACED } });
  const r = await get('/api/inbox?as=text&limit=50');
  assert.ok(r.text.split('\n').includes('the person: odd date row'), JSON.stringify(r.text));
  assert.doesNotMatch(r.text, /NaN/);
});
