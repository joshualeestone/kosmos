'use strict';

/* kosmos#11233: when the person usually writes (engine/activehours.js), read from what the board already keeps.
   The reading is a pure function of times and a zone (readingOf), so most arms pin both; the last tests write real
   conversation files and room rows into a sandboxed data root and read them back through personTimes. */

require('../test-support/tmpscope');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'activehours-11233-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
const test = require('node:test');
const assert = require('node:assert/strict');
const store = require('./store');
const chat = require('./chat');
const ah = require('./activehours');
require('../test-support/data-root-sandbox').assertSandboxedDataRoot(SANDBOX, [store.ROOT]);

test.after(() => { fs.rmSync(SANDBOX, { recursive: true, force: true }); });

const TZ = 'America/Chicago';   // UTC-6 in December
// A time on Chicago's clock in December 2026: day of the month, hour, minute.
const chi = (day, h, m = 0) => Date.UTC(2026, 11, day, h + 6, m);
const NOW = chi(16, 2, 14);     // 2:14am on the 16th
const many = (h, count, m = 5) => Array.from({ length: count }, (_, i) => chi(2 + (i % 13), h, m));

test('the busiest hours holding 80% of the messages, as ranges, and whether now is inside them', () => {
  const times = [...many(9, 10), ...many(10, 9), ...many(20, 8), ...many(3, 1)];
  const r = ah.readingOf(times, TZ, NOW);
  assert.equal(r.enough, true);
  assert.equal(r.n, 28);
  assert.deepEqual(r.ranges, [[9, 11], [20, 21]], 'the 3am message is the 20% left out');
  assert.equal(r.inside, false);
  assert.equal(ah.sentence(r), 'Your person usually writes between 9am and 11am and between 8pm and 9pm (their time, from 28 messages in the last 14 days). It is 2:14am for them now, outside those hours.');
  const at9 = ah.readingOf(times, TZ, chi(16, 9, 30));
  assert.equal(at9.inside, true);
  assert.match(ah.sentence(at9), /It is 9:30am for them now, inside those hours\.$/);
});

test('an EMPTY hour between two kept hours is joined in; an hour with a message in it is not (control)', () => {
  const lunch = ah.readingOf([...many(11, 6), ...many(13, 6)], TZ, NOW);
  assert.deepEqual(lunch.ranges, [[11, 14]], 'a quiet 12 o\'clock does not split the day');
  assert.match(ah.sentence(lunch), /writes between 11am and 2pm \(/);
  const one = ah.readingOf([...many(11, 6), ...many(13, 6), chi(5, 12, 40)], TZ, NOW);
  assert.deepEqual(one.ranges, [[11, 12], [13, 14]], 'CONTROL: 12 holds a message, so it is not an empty hour and stays out');
});

test('a range over midnight reads as one range', () => {
  const r = ah.readingOf([...many(23, 6), ...many(0, 6)], TZ, NOW);
  assert.deepEqual(r.ranges, [[23, 25]]);
  assert.match(ah.sentence(r), /writes between 11pm and 1am \(/);
});

test('more than three runs are joined at their closest gaps until three remain', () => {
  const r = ah.readingOf([...many(2, 2), ...many(6, 2), ...many(10, 2), ...many(14, 2), ...many(18, 2)], TZ, NOW);
  assert.equal(r.ranges.length, 3);
  // Five equally busy hours are all kept; the gaps are equal, so the earliest are joined first.
  assert.deepEqual(r.ranges, [[2, 11], [14, 15], [18, 19]]);
  assert.match(ah.sentence(r), /writes between 2am and 11am, between 2pm and 3pm and between 6pm and 7pm \(/);
});

test('fewer than 10 messages: no reading and no guess; 10 is enough (the edge)', () => {
  const nine = ah.readingOf(many(9, 9), TZ, NOW);
  assert.equal(nine.enough, false);
  assert.equal(ah.sentence(nine), 'Kosmos cannot tell yet when your person is usually around (9 messages of theirs in the last 14 days).');
  assert.equal(ah.sentence(ah.readingOf([], TZ, NOW)), 'Kosmos cannot tell yet when your person is usually around (0 messages of theirs in the last 14 days).');
  assert.equal(ah.readingOf(many(9, 10), TZ, NOW).enough, true);
});

test('the hours are read on the person\'s clock: the same instants in another zone give other hours (control)', () => {
  const times = many(9, 12);
  assert.deepEqual(ah.readingOf(times, TZ, NOW).ranges, [[9, 10]]);
  assert.deepEqual(ah.readingOf(times, 'Asia/Tokyo', NOW).ranges, [[0, 1]], 'CONTROL: 9am Chicago is midnight in Tokyo');
});

test('every hour equally busy reads as any hour: an hour as busy as the least busy kept hour is kept too', () => {
  const times = [];
  for (let h = 0; h < 24; h += 1) times.push(chi(3, h), chi(4, h));
  const r = ah.readingOf(times, TZ, NOW);
  assert.deepEqual(r.ranges, [[0, 24]]);
  assert.match(ah.sentence(r), /^Your person writes at any hour \(from 48 messages in the last 14 days, their time\)\. It is 2:14am for them now\.$/);
});

test('personTimes reads the person\'s own words only: their direct messages in every conversation and their room posts', () => {
  const placed = { state: chat.DELIVERY.PLACED };
  const now = Date.now();
  const ago = (h) => new Date(now - h * 3600000).toISOString();
  chat.appendMessage(chat.DIRECT, 'kim', { text: 'person one', at: ago(1), delivery: placed });
  chat.appendMessage(chat.DIRECT, 'kim', { text: 'agent answer', at: ago(1), from: 'kim', delivery: placed });
  chat.appendMessage(chat.DIRECT, 'kim', { text: 'sent for them', at: ago(2), automatic: true, delivery: placed });
  chat.appendMessage(chat.DIRECT, 'ana', { text: 'person two', at: ago(3), delivery: placed });
  chat.appendMessage(chat.DIRECT, 'ana', { text: 'too old', at: ago(15 * 24), delivery: placed });
  // A room row is kept only for a project that existed when it was posted (#7185), so the project is dated a month back.
  const projects = require('./projects');
  const pid = projects.create({ name: 'Newsletter' }).id;
  projects.mutate(pid, (p) => ({ ...p, createdAt: new Date(now - 30 * 86400000).toISOString() }));
  const log = path.join(store.ROOT, 'messages.jsonl');
  fs.appendFileSync(log, JSON.stringify({ kind: 'post', id: 'm1', project: pid, from: 'you', to: ['kim'], text: 'room by person', at: ago(4), outcomes: {}, operator: true }) + '\n');
  fs.appendFileSync(log, JSON.stringify({ kind: 'post', id: 'm2', project: pid, from: 'kim', to: [], text: 'room by agent', at: ago(4), outcomes: {} }) + '\n');
  const got = ah.personTimes(now);
  assert.equal(got.unreadable, 0);
  assert.deepEqual(got.times.map((t) => Math.round((now - t) / 3600000)).sort((a, b) => a - b), [1, 3, 4],
    'the person\'s two direct messages and one room post; not the agent\'s words, not a line sent for them, not one older than 14 days, not an agent\'s room post');
});

test('a rolled-over conversation is read back to the window, and a row carried into the newer file counts once', () => {
  const placed = { state: chat.DELIVERY.PLACED };
  const now = Date.now();
  // Enough rows to roll the file over at least once: every 10th is the person's.
  const before = (chat.personWritesSince(now - ah.WINDOW_MS, now) || { times: [] }).times.length;
  for (let i = 0; i < 1100; i += 1) {
    const at = new Date(now - (1100 - i) * 60000).toISOString();
    chat.appendMessage(chat.DIRECT, 'roll', i % 10 === 0 ? { text: 'p' + i, at, delivery: placed } : { text: 'a' + i, at, from: 'roll', delivery: placed });
  }
  const live = chat.readThread(chat.DIRECT, 'roll');
  assert.ok(live.continues, 'the conversation rolled over (the test needs it to)');
  const after = chat.personWritesSince(now - ah.WINDOW_MS, now).times.length;
  assert.equal(after - before, 110, 'all 110 of the person\'s rows, none twice');
});
