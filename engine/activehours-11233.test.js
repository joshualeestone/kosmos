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
  assert.equal(ah.sentence(r), 'Your person usually writes between 9am and 11am and between 8pm and 9pm (their time, from 28 messages in the last 14 days). It is 2:14am for them now, outside those hours. A re-ask that can wait is best sent then (kosmos remind can wake you); never hold back an urgent message for it.');
  const at9 = ah.readingOf(times, TZ, chi(16, 9, 30));
  assert.equal(at9.inside, true);
  assert.match(ah.sentence(at9), /It is 9:30am for them now, inside those hours\. /);
});

test('one hour left out between two kept hours is joined in, with or without a message in it; two are not (control)', () => {
  const lunch = ah.readingOf([...many(11, 6), ...many(13, 6)], TZ, NOW);
  assert.deepEqual(lunch.ranges, [[11, 14]], 'a quiet 12 o\'clock does not split the day');
  assert.match(ah.sentence(lunch), /writes between 11am and 2pm \(/);
  const one = ah.readingOf([...many(11, 6), ...many(13, 6), chi(5, 12, 40)], TZ, NOW);
  assert.deepEqual(one.ranges, [[11, 14]], 'a message at 12:40 does not split the day either');
  const two = ah.readingOf([...many(11, 6), ...many(14, 6)], TZ, NOW);
  assert.deepEqual(two.ranges, [[11, 12], [14, 15]], 'CONTROL: two hours left out are a real gap');
});

test('a range over midnight reads as one range', () => {
  const r = ah.readingOf([...many(23, 6), ...many(0, 6)], TZ, NOW);
  assert.deepEqual(r.ranges, [[23, 25]]);
  assert.match(ah.sentence(r), /writes between 11pm and 1am \(/);
});

test('more than three runs: two at most two quiet hours apart are joined; runs farther apart are never bridged', () => {
  const r = ah.readingOf([...many(9, 3), ...many(12, 3), ...many(16, 3), ...many(20, 3)], TZ, NOW);
  assert.deepEqual(r.ranges, [[9, 13], [16, 17], [20, 21]], '9 and 12 are two quiet hours apart, so they join');
  const far = ah.readingOf([...many(2, 2), ...many(6, 2), ...many(10, 3), ...many(14, 3), ...many(18, 3)], TZ, NOW);
  assert.deepEqual(far.ranges, [[10, 11], [14, 15], [18, 19]], 'three quiet hours between every run: the two with fewest messages go, nothing is bridged');
  assert.equal(far.inside, false, 'the dropped 2am is not inside');
  assert.match(ah.sentence(far), /writes between 10am and 11am, between 2pm and 3pm and between 6pm and 7pm \(/);
});

test('ranges holding less than half the messages: no usual time, and nothing said to be inside or outside', () => {
  // Six equal runs four hours apart hold 12 of 15; only three can be kept (6 of 15), the stray singles hold the rest.
  const times = [0, 4, 8, 12, 16, 20].flatMap((h) => many(h, 2)).concat([chi(3, 2), chi(4, 10), chi(5, 18)]);
  const r = ah.readingOf(times, TZ, NOW);
  assert.equal(r.scattered, true);
  assert.deepEqual(r.ranges, []);
  assert.equal(r.inside, null);
  assert.equal(ah.sentence(r), 'Your person writes at scattered hours, with no usual time (their time, from 15 messages in the last 14 days).');
  const control = ah.readingOf([0, 4, 8, 12, 16, 20].flatMap((h) => many(h, 2)), TZ, NOW);
  assert.equal(control.scattered, false, 'CONTROL: without the singles the three kept runs hold half');
});

test('when some of their messages could not be read, the line says so', () => {
  const r = ah.readingOf([...many(9, 10), ...many(10, 9)], TZ, NOW);
  assert.match(ah.sentence(r, true), /\(their time, from 19 messages in the last 14 days; some of their messages could not be read\)\./);
  assert.doesNotMatch(ah.sentence(r, false), /could not be read/, 'CONTROL');
  assert.match(ah.sentence(ah.readingOf(many(9, 3), TZ, NOW), true), /^Kosmos cannot tell yet when your person usually writes \(3 messages of theirs in the last 14 days; some of their messages could not be read\)\.$/);
});

test('fewer than 10 messages: no reading and no guess; 10 is enough (the edge)', () => {
  const nine = ah.readingOf(many(9, 9), TZ, NOW);
  assert.equal(nine.enough, false);
  assert.equal(ah.sentence(nine), 'Kosmos cannot tell yet when your person usually writes (9 messages of theirs in the last 14 days).');
  assert.equal(ah.sentence(ah.readingOf([], TZ, NOW)), 'Kosmos cannot tell yet when your person usually writes (0 messages of theirs in the last 14 days).');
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
  assert.match(ah.sentence(r), /^Your person writes at any hour \(their time, from 48 messages in the last 14 days\)\. It is 2:14am for them now\.$/);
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

test('a rolled-over conversation is read back to the window and no further, and a carried row counts once', () => {
  const placed = { state: chat.DELIVERY.PLACED };
  const now = Date.now();
  const before = chat.personWritesSince(now - ah.WINDOW_MS, now).times.length;
  // 2100 rows roll the file over twice. The first 1500 are 20 days old: the earlier set-aside file holds nothing in the
  // window, and the later one's own rows start before it, so the walk need not go past the later one. Every 10th row
  // is the person's.
  for (let i = 0; i < 2100; i += 1) {
    const at = new Date(i < 1500 ? now - 20 * 86400000 + i * 60000 : now - (2100 - i) * 60000).toISOString();
    chat.appendMessage(chat.DIRECT, 'roll', i % 10 === 0 ? { text: 'p' + i, at, delivery: placed } : { text: 'a' + i, at, from: 'roll', delivery: placed });
  }
  const live = chat.readThread(chat.DIRECT, 'roll');
  assert.ok(live.continues, 'the conversation rolled over (the test needs it to)');
  const since = now - ah.WINDOW_MS;
  assert.equal(chat.asideChain(chat.DIRECT, 'roll', true, live.continues, live.projectBornAt || null).length, 2, 'two files were set aside');
  assert.equal(chat.asideChain(chat.DIRECT, 'roll', true, live.continues, live.projectBornAt || null, since).length, 1,
    'the walk stops at the first file whose own rows reach back past the window');
  const after = chat.personWritesSince(since, now).times.length;
  assert.equal(after - before, 60, 'the person\'s 60 rows in the window, none twice, none from 20 days ago');
});

test('the window edge falls inside rows a rollover carried: the walk reads on, so none of them is lost', () => {
  const placed = { state: chat.DELIVERY.PLACED };
  const now = Date.now();
  const before = chat.personWritesSince(now - ah.WINDOW_MS, now).times.length;
  // Rows before 950 are 20 days old. The later set-aside file starts with rows carried from the earlier one (its first
  // carried row is old, its last ones are in the window), and its own rows are all in the window.
  for (let i = 0; i < 2100; i += 1) {
    const at = new Date(i < 950 ? now - 20 * 86400000 + i * 60000 : now - (2100 - i) * 60000).toISOString();
    chat.appendMessage(chat.DIRECT, 'edge', i % 10 === 0 ? { text: 'p' + i, at, delivery: placed } : { text: 'a' + i, at, from: 'edge', delivery: placed });
  }
  // The walk must read the earlier set-aside file too. Damaged, the walk stops short of the window: said, not hidden.
  const live = chat.readThread(chat.DIRECT, 'edge');
  const dir = path.dirname(chat.threadFile(chat.DIRECT, 'edge'));
  const chain = chat.asideChain(chat.DIRECT, 'edge', true, live.continues, live.projectBornAt || null);
  assert.equal(chain.length, 2, 'two files were set aside');
  const older = path.join(dir, chain[0].name);
  const good = fs.readFileSync(older, 'utf8');
  fs.writeFileSync(older, '{ not json');
  let short;
  try { short = chat.personWritesSince(now - ah.WINDOW_MS, now); } finally { fs.writeFileSync(older, good); }
  assert.equal(short.unreadable, 1, 'the earlier file could not be read');
  const after = chat.personWritesSince(now - ah.WINDOW_MS, now);
  assert.equal(after.unreadable, 0, 'CONTROL: restored');
  assert.equal(after.times.length - before, 115, 'rows 950 to 2099, every 10th: 115, none twice');
});

test('a set-aside file that cannot be read is said, not counted as no messages; once read, it is not read again', () => {
  const placed = { state: chat.DELIVERY.PLACED };
  const now = Date.now();
  const since = now - ah.WINDOW_MS;
  const base = chat.personWritesSince(since, now);
  for (let i = 0; i < 1100; i += 1) {
    const at = new Date(now - (1100 - i) * 60000).toISOString();
    chat.appendMessage(chat.DIRECT, 'brk', i % 10 === 0 ? { text: 'p' + i, at, delivery: placed } : { text: 'a' + i, at, from: 'brk', delivery: placed });
  }
  const live = chat.readThread(chat.DIRECT, 'brk');
  assert.ok(live.continues, 'the conversation rolled over (the test needs it to)');
  const aside = path.join(path.dirname(chat.threadFile(chat.DIRECT, 'brk')), live.continues);
  const good = fs.readFileSync(aside, 'utf8');
  try {
  fs.writeFileSync(aside, '{ not json');
  const broken = chat.personWritesSince(since, now);
  assert.equal(broken.unreadable - base.unreadable, 1, 'the damaged file is said');
  // A file that reads but is another conversation's ends this one there: not unreadable, and nothing of it counted.
  fs.writeFileSync(aside, JSON.stringify({ ...JSON.parse(good), agent: 'someone-else' }));
  const foreign = chat.personWritesSince(since, now);
  assert.equal(foreign.unreadable, base.unreadable, 'another conversation\'s file is not a failed read');
  assert.equal(foreign.times.length, broken.times.length, 'and none of its rows are counted');
  fs.writeFileSync(aside, good);
  const whole = chat.personWritesSince(since, now);
  assert.equal(whole.unreadable, base.unreadable, 'CONTROL: restored, nothing is unreadable');
  assert.equal(whole.times.length - base.times.length, 110, 'all 110 of the person\'s rows');
  assert.ok(broken.times.length < whole.times.length, 'the damaged reading had fewer');
  fs.writeFileSync(aside, '{ not json');   // a set-aside file is never rewritten, so its times are kept by name
  chat.appendMessage(chat.DIRECT, 'brk', { text: 'one more', at: new Date(now - 1000).toISOString(), delivery: placed });
  const again = chat.personWritesSince(since, now);
  assert.equal(again.times.length - base.times.length, 111, 'the new message counted, the set-aside file not read again');
  assert.equal(again.unreadable, base.unreadable);
  } finally {
    fs.writeFileSync(aside, good);
  }
});

test('a walk that stops at another conversation\'s file still counts the rows carried from it: they are its only copy read', () => {
  const placed = { state: chat.DELIVERY.PLACED };
  const now = Date.now();
  const since = now - ah.WINDOW_MS;
  const base = chat.personWritesSince(since, now);
  for (let i = 0; i < 2100; i += 1) {
    const at = new Date(now - (2100 - i) * 60000).toISOString();
    chat.appendMessage(chat.DIRECT, 'stp', i % 10 === 0 ? { text: 'p' + i, at, delivery: placed } : { text: 'a' + i, at, from: 'stp', delivery: placed });
  }
  const dir = path.dirname(chat.threadFile(chat.DIRECT, 'stp'));
  const live = chat.readThread(chat.DIRECT, 'stp');
  const a2 = JSON.parse(fs.readFileSync(path.join(dir, live.continues), 'utf8'));
  assert.ok(a2.continues && a2.carried > 0, 'two rollovers, the newer carrying rows (the test needs it to)');
  const a1Path = path.join(dir, a2.continues);
  const good = fs.readFileSync(a1Path, 'utf8');
  const a1 = JSON.parse(good);
  const person = (rows) => rows.filter((r) => r && !r.from && !r.automatic).length;
  // What only the older file holds: its own rows, less the tail the newer one carried.
  const lost = person(a1.messages.slice(a1.carried || 0, a1.messages.length - a2.carried));
  const carriedPerson = person(a2.messages.slice(0, a2.carried));
  assert.ok(carriedPerson > 0, 'the carried rows hold some of the person\'s (or this proves nothing)');
  // Read with the older file foreign FIRST: a complete walk is kept by name (a set-aside file is never rewritten).
  try {
    fs.writeFileSync(a1Path, JSON.stringify({ ...a1, agent: 'someone-else' }));
    const stopped = chat.personWritesSince(since, now);
    assert.equal(stopped.unreadable, base.unreadable, 'another conversation\'s file is not a failed read');
    assert.equal(stopped.times.length - base.times.length, 210 - lost, 'everything but what only the older file holds');
  } finally {
    fs.writeFileSync(a1Path, good);
  }
  const whole = chat.personWritesSince(since, now);
  assert.equal(whole.times.length - base.times.length, 210, 'CONTROL: restored and not kept from the stopped walk, all 210');
});

test('the person\'s messages in a project conversation count; an agent\'s there do not', () => {
  const placed = { state: chat.DELIVERY.PLACED };
  const now = Date.now();
  const since = now - ah.WINDOW_MS;
  const base = chat.personWritesSince(since, now).times.length;
  chat.appendMessage('proj-11233', 'kim', { text: 'in the project', at: new Date(now - 7200000).toISOString(), delivery: placed });
  chat.appendMessage('proj-11233', 'kim', { text: 'agent answer', at: new Date(now - 7100000).toISOString(), from: 'kim', delivery: placed });
  assert.ok(fs.existsSync(chat.threadFile('proj-11233', 'kim')), 'the project thread file was written');
  assert.equal(chat.personWritesSince(since, now).times.length - base, 1);
});

test('a message written after a reading is counted by the next one (the per-file cache follows the file)', () => {
  const placed = { state: chat.DELIVERY.PLACED };
  const now = Date.now();
  const since = now - ah.WINDOW_MS;
  chat.appendMessage(chat.DIRECT, 'cache', { text: 'one', at: new Date(now - 3600000).toISOString(), delivery: placed });
  const before = chat.personWritesSince(since, now).times.length;
  assert.equal(chat.personWritesSince(since, now).times.length, before, 'the same answer twice');
  chat.appendMessage(chat.DIRECT, 'cache', { text: 'two', at: new Date(now - 1800000).toISOString(), delivery: placed });
  assert.equal(chat.personWritesSince(since, now).times.length, before + 1);
});

test('an unreadable room log is said, not read as no room posts', () => {
  const log = path.join(store.ROOT, 'messages.jsonl');
  const aside = log + '.away-11233';
  const now = Date.now();
  // Run alone, nothing earlier has written either source: give it one room row and one direct message for kim
  // (Renet, #11238). In the whole file both already exist, so this writes nothing there.
  fs.mkdirSync(path.dirname(log), { recursive: true });
  if (!fs.existsSync(log)) fs.writeFileSync(log, JSON.stringify({ kind: 'post', id: 'seed', project: 'none', from: 'you', to: [], text: 'seed', at: new Date(now - 3600000).toISOString(), outcomes: {}, operator: true }) + '\n');
  if (!fs.existsSync(chat.threadFile(chat.DIRECT, 'kim'))) chat.appendMessage(chat.DIRECT, 'kim', { text: 'seed', at: new Date(now - 3600000).toISOString(), delivery: { state: chat.DELIVERY.PLACED } });
  assert.equal(ah.personTimes(now).unreadable, 0, 'CONTROL: readable');
  fs.renameSync(log, aside);
  fs.mkdirSync(log);   // anything but a regular file in the log's place is unreadable on every platform (#9279)
  try {
    const got = ah.personTimes(now);
    assert.equal(got.unreadable, 1);
    assert.ok(got.times.length > 0, 'the direct messages are still read');
    assert.match(ah.forStatus(now).text, /some of their messages could not be read/);
    assert.equal(ah.forStatus(now).ok, true, 'one source read is still a reading');
    const chats = path.dirname(chat.threadFile(chat.DIRECT, 'kim'));
    fs.renameSync(chats, chats + '.away-11233');
    try {
    // No conversations at all is an empty source, not a failed one: still a reading, which says what failed.
    const empty = ah.forStatus(now);
    assert.equal(empty.ok, true);
    assert.match(empty.text, /^Kosmos cannot tell yet when your person usually writes \(0 messages of theirs in the last 14 days; some of their messages could not be read\)\.$/);
    // And a file where the chats folder should be cannot be listed: now neither source could be read.
    fs.writeFileSync(chats, '');
    const none = ah.forStatus(now);
    assert.equal(none.ok, false);
    assert.equal(none.text, 'Kosmos cannot tell right now when your person usually writes: their messages could not be read.');
    } finally {
      try { fs.unlinkSync(chats); } catch { /* the arm before the file never wrote it */ }
      fs.renameSync(chats + '.away-11233', chats);
    }
  } finally {
    fs.rmdirSync(log);
    fs.renameSync(aside, log);
  }
});
