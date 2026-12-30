'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#11717: an owed "your instructions file has changed" notice rides in front of the next line Kosmos types into the
 * agent (instructionreread.rideNote / rideTold, chat.setRereadTell), so it costs no turn of its own; the re-read pass
 * types it by itself only once a debt is older than rideMs. With chat.test.js's sandbox and scripted tmux, so every
 * "typed" below is measured on the argv handed to tmux, never on a real pane. Cards come from test-support/fleet.
 *
 *   node --test engine/instructionreread-ride-11717.test.js
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-ride-11717-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');   // never this computer's real launch jobs
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'kosmos-projects');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const chat = require('./chat');
const ir = require('./instructionreread');
const fleet = require('../test-support/fleet');
const status = require('./status');
const nudgeable = require('./agentnudge').nudgeableCard;

test.beforeEach(() => { chat.resetForTests(); ir.resetSendingForTests(); });
test.after(() => { try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ } });

const D = chat.DELIVERY;
const T = Date.parse('2026-12-22T15:00:00Z');
const HOUR = 60 * 60 * 1000;
const NOTICE = 'Kosmos here: your instructions file has changed since you started.';
const CARDS = (() => {
  const board = fleet.install([fleet.agent('ida', { state: 'idle' })]);
  try { return status.snapshot().agents.map((c) => ({ ...c })); } finally { board.restore(); }
})();
const debt = (sections = ['rules'], at = T) => ({ at, last: at, n: 1, sections });
// kosmos#11982: a history showing the agent took a turn after the debt began (turnSince cannot tell what started it).
const WORKED = { history: () => [{ state: 'working', at: T + 2 * HOUR, by: 'auto', turn: 'start' }, { state: 'idle', at: T + 2 * HOUR + 60000, by: 'auto', turn: 'end' }] };

/* The readers the board hands both the pass and a ride, over an in-memory debt file, recording what they were asked. */
function readers(owed, over = {}) {
  let file = owed;
  const calls = { marked: [], forgot: [], restored: [], dropped: [], remembered: [], recordSent: [] };
  const o = {
    now: T + 1000, history: () => [], DELIVERY: D,
    read: () => file, write: (x) => { file = x; return true; },
    prepareChanges: () => ({ path: '/w/ida/.kosmos-changes.md', notice: 1, text: 'the file as told', previous: null, wrote: 'entry' }),
    restoreChanges: (s, prev, wrote) => { calls.restored.push([s, wrote]); },
    dropChanges: (s) => { calls.dropped.push(s); },
    remember: (s, text) => { calls.remembered.push([s, text]); },
    markRead: (s, secs, text) => { calls.marked.push([s, secs, text]); return true; },
    forgetMarks: (s, secs) => { calls.forgot.push([s, secs]); },
    recordSent: (s) => { calls.recordSent.push(s); },
    ...over,
  };
  return { o, calls, file: () => file };
}
function passWith(r, over = {}) {
  const sent = [];
  const o = {
    ...r.o, roster: () => CARDS, isIdle: nudgeable, seenIdle: new Set(['ida']), allowed: () => true,
    deliver: async (s, line) => { sent.push([s, line]); return { state: D.PLACED }; },
    ...over,
  };
  return { o, sent };
}

test('fixture: ida is a real idle card of ours', () => {
  const c = CARDS.find((x) => x.sessionName === 'ida');
  assert.equal(c && c.isNamedOurs, true);
  assert.equal(nudgeable(c), true);
});

/* ---- the pass ---- */

test('the pass leaves a debt younger than rideMs to ride, and types one older than it; CONTROL: with no rideMs it types at once', async () => {
  const young = readers({ ida: debt(['rules'], T) });
  const p1 = passWith(young, { rideMs: 6 * HOUR, now: T + HOUR });
  const r1 = await ir.passOnce(p1.o);
  assert.deepEqual(p1.sent, [], 'a young debt was typed by itself');
  assert.deepEqual(r1.map((x) => [x.session, x.act]), [['ida', 'riding']]);
  assert.ok(young.file().ida, 'the debt was lost while it waited to ride');
  assert.deepEqual(young.calls.dropped, [], 'a debt left to ride wrote or dropped a changes file');

  const old = readers({ ida: debt(['rules'], T) }, WORKED);
  const p2 = passWith(old, { rideMs: 6 * HOUR, now: T + 6 * HOUR + 1 });
  await ir.passOnce(p2.o);
  assert.equal(p2.sent.length, 1, 'a debt no line carried for rideMs was never typed');
  assert.ok(p2.sent[0][1].startsWith(NOTICE));
  assert.equal(old.file().ida, undefined);

  const today = readers({ ida: debt(['rules'], T) });
  const p3 = passWith(today, { now: T + HOUR });
  await ir.passOnce(p3.o);
  assert.equal(p3.sent.length, 1, 'CONTROL: without rideMs the pass did not type as before');
});

test('the wait counts from the first owe: a section owed again later does not put the notice off again', async () => {
  const r = readers({ ida: { at: T, last: T + 5 * HOUR, n: 4, sections: ['rules', 'projects'] } }, WORKED);
  const p = passWith(r, { rideMs: 6 * HOUR, now: T + 6 * HOUR + 1 });
  await ir.passOnce(p.o);
  assert.equal(p.sent.length, 1, 'a debt owed again within the wait was never typed');
});

test('inside the wait, a debt the agent already read at a restart, or whose sections did not change, still ends', async () => {
  const r = readers({ ida: debt(['rules'], T) }, { history: () => [{ state: 'started', at: T + 10 }] });
  const out = await ir.passOnce(passWith(r, { rideMs: 6 * HOUR, now: T + HOUR }).o);
  assert.deepEqual(out.map((x) => x.act), ['restarted']);
  assert.deepEqual(r.file(), {});
  const u = readers({ ida: debt(['rules'], T) }, { trueSections: () => [] });
  const out2 = await ir.passOnce(passWith(u, { rideMs: 6 * HOUR, now: T + HOUR }).o);
  assert.deepEqual(out2.map((x) => x.act), ['unchanged']);
});

/* ---- kosmos#11982: past the wait, only an agent that took a turn since the debt began is woken ---- */

test('past rideMs, an agent with no turn since the debt began is not woken and keeps the debt; CONTROL: one turn after it types', async () => {
  const quiet = readers({ ida: debt(['rules'], T) });   // history: [] (a record with no turn in it)
  const p = passWith(quiet, { rideMs: 6 * HOUR, now: T + 7 * HOUR });
  const out = await ir.passOnce(p.o);
  assert.deepEqual(p.sent, [], 'an agent that took no turn was woken for the notice alone');
  assert.deepEqual(out.map((x) => [x.session, x.act]), [['ida', 'quiet']]);
  assert.ok(quiet.file().ida, 'the quiet debt was lost: the next line would not carry it');
  assert.deepEqual(quiet.calls.dropped, [], 'a quiet debt wrote or dropped a changes file');
  assert.deepEqual(quiet.calls.recordSent, [], 'a quiet debt recorded a turn');
  const worked = readers({ ida: debt(['rules'], T) }, WORKED);
  const p2 = passWith(worked, { rideMs: 6 * HOUR, now: T + 7 * HOUR });
  await ir.passOnce(p2.o);
  assert.equal(p2.sent.length, 1, 'CONTROL: an agent that took a turn after the change was not told');
});

test('a turn only BEFORE the debt began, a person\'s clear, or a start/stop report does not count as a turn since', async () => {
  for (const rows of [
    [{ state: 'working', at: T - HOUR, by: 'auto' }, { state: 'idle', at: T - 1, by: 'auto' }],
    [{ state: 'idle', at: T + HOUR, by: 'operator' }],
    [{ state: 'stopped', at: T + HOUR, by: 'auto' }],
  ]) {
    const r = readers({ ida: debt(['rules'], T) }, { history: () => rows });
    const p = passWith(r, { rideMs: 6 * HOUR, now: T + 7 * HOUR });
    const out = await ir.passOnce(p.o);
    assert.deepEqual(p.sent, [], 'woken on ' + JSON.stringify(rows));
    assert.deepEqual(out.map((x) => x.act), ['quiet'], 'decided by something other than turnSince: ' + JSON.stringify(rows));
  }
});

test('review 2: a start between the first and the last owe (which does not end the debt) is not a turn', async () => {
  // A start after the LAST owe ends the debt in gateDebt; one before it reaches turnSince, which must not count it.
  const r = readers({ ida: { at: T, last: T + 2 * HOUR, n: 2, sections: ['rules'] } }, { history: () => [{ state: 'started', at: T + HOUR, by: 'auto' }] });
  const out = await ir.passOnce(passWith(r, { rideMs: 6 * HOUR, now: T + 7 * HOUR }).o);
  assert.deepEqual(out.map((x) => x.act), ['quiet']);
});

test('kosmos#11990: a launch idle between the first and the last owe is a start, not a turn; CONTROL: an unmarked idle there is a turn', async () => {
  const owed = () => ({ ida: { at: T, last: T + 2 * HOUR, n: 2, sections: ['rules'] } });
  const launch = { state: 'idle', at: T + HOUR, by: 'auto', turn: 'launch' };
  let p = passWith(readers(owed(), { history: () => [launch] }), { rideMs: 6 * HOUR, now: T + 7 * HOUR });
  let out = await ir.passOnce(p.o);
  assert.deepEqual(p.sent, [], 'a relaunch with no work woke the agent');
  assert.deepEqual(out.map((x) => x.act), ['quiet']);
  const { turn: _drop, ...bare } = launch;
  p = passWith(readers(owed(), { history: () => [bare] }), { rideMs: 6 * HOUR, now: T + 7 * HOUR });
  out = await ir.passOnce(p.o);
  assert.equal(p.sent.length, 1, 'CONTROL: an unmarked idle (a Codex turn) between the owes did not type the notice: ' + JSON.stringify(out));
});

test('kosmos#11990: turnSince leaves out a launch idle, and a launch ends a marked notice turn as a start does', () => {
  const launch = (at) => ({ state: 'idle', at, by: 'auto', turn: 'launch' });
  assert.equal(ir.turnSince([launch(T + HOUR)], T), false, 'a launch idle counted as a turn');
  assert.equal(ir.turnSince([launch(T + HOUR), { state: 'idle', at: T + 2 * HOUR, by: 'auto' }], T), true, 'CONTROL: a real turn after a launch was dropped');
  assert.equal(ir.turnSince([{ state: 'idle', at: T + HOUR, by: 'agent', turn: 'launch' }], T), true, 'CONTROL: only an automatic idle is a launch');
  // A marked notice turn that never reported its end, then a relaunch, then an outside turn: the outside turn is not the notice's.
  const t = T + HOUR;
  const rows = [{ state: 'working', at: t + 1000, by: 'auto', turn: 'start' }, launch(t + 60000), { state: 'working', at: t + 120000, by: 'auto' }, { state: 'idle', at: t + 180000, by: 'auto' }];
  assert.equal(ir.turnSince(rows, T, [t]), true, 'an outside turn after a relaunch was swallowed by the notice span');
  assert.equal(ir.turnSince([rows[0], rows[2], rows[3]], T, [t]), false, 'CONTROL: with no relaunch the same rows are the notice turn\'s');
});

test('an unknown history types as before: no record (null), a throwing reader, or a cut tail that may hide a turn', async () => {
  const cut = Object.assign([{ state: 'idle', at: T + 3 * HOUR, by: 'operator' }], { truncated: true });
  for (const history of [() => null, () => { throw new Error('unreadable'); }, () => cut]) {
    const r = readers({ ida: debt(['rules'], T) }, { history });
    const p = passWith(r, { rideMs: 6 * HOUR, now: T + 7 * HOUR });
    await ir.passOnce(p.o);
    assert.equal(p.sent.length, 1, 'an unknown history hid the notice: ' + String(history));
  }
  // CONTROL: a cut tail whose first row is older than the debt cannot hide a turn after it, so it reads as quiet.
  const old = Object.assign([{ state: 'idle', at: T - HOUR, by: 'auto' }], { truncated: true });
  const r = readers({ ida: debt(['rules'], T) }, { history: () => old });
  const p = passWith(r, { rideMs: 6 * HOUR, now: T + 7 * HOUR });
  const out = await ir.passOnce(p.o);
  assert.deepEqual(p.sent, [], 'a cut tail that starts before the debt still woke the agent');
  assert.deepEqual(out.map((x) => x.act), ['quiet']);
});

test('reviews 1-2: a quiet debt is typed once it is within QUIET_LAST_CHANCE_MS of GIVE_UP_MS; CONTROL: just before that it holds', async () => {
  assert.ok(ir.QUIET_LAST_CHANCE_MS >= 24 * HOUR, 'the last chance is shorter than a night the board may be off');
  const edge = T + ir.GIVE_UP_MS - ir.QUIET_LAST_CHANCE_MS;
  const late = readers({ ida: debt(['rules'], T) });
  const p = passWith(late, { rideMs: 6 * HOUR, now: edge + 1 });
  await ir.passOnce(p.o);
  assert.equal(p.sent.length, 1, 'a quiet debt near GIVE_UP_MS was never typed: it would expire untold');
  const early = readers({ ida: debt(['rules'], T) });
  const p2 = passWith(early, { rideMs: 6 * HOUR, now: edge - 1 });
  const out = await ir.passOnce(p2.o);
  assert.deepEqual(out.map((x) => x.act), ['quiet'], 'CONTROL: a quiet debt short of the edge was typed');
  // Review 2: the edge counts from the LAST owe (as GIVE_UP_MS does), so a section owed later moves it later.
  const owedLater = readers({ ida: { at: T, last: T + 2 * 24 * HOUR, n: 2, sections: ['rules'] } });
  const p3 = passWith(owedLater, { rideMs: 6 * HOUR, now: edge + 1 });
  const out3 = await ir.passOnce(p3.o);
  assert.deepEqual(out3.map((x) => x.act), ['quiet'], 'the last chance counted from the first owe, not the last');
});

test('review 5: the turn the pass\'s own notice woke is not a turn since; CONTROL: an outside turn after it still types', async () => {
  // A section owed again while the notice was typed: the debt keeps its first `at`, the notice's turn is after it.
  const sentAt = T + 6 * HOUR + 1000;
  const own = [{ state: 'working', at: sentAt + 2000, by: 'auto', turn: 'start' }, { state: 'idle', at: sentAt + 60000, by: 'auto', turn: 'end' }];
  const r = readers({ ida: { at: T, last: sentAt + 500, n: 2, sections: ['projects'] } }, { history: () => own, sentTimes: () => [sentAt] });
  const out = await ir.passOnce(passWith(r, { rideMs: 6 * HOUR, now: sentAt + 10 * 60000 }).o);
  assert.deepEqual(out.map((x) => x.act), ['quiet'], 'the notice\'s own turn read as a turn since: typed again by itself');
  const outside = [...own, { state: 'working', at: sentAt + 3 * HOUR, by: 'auto', turn: 'start' }, { state: 'idle', at: sentAt + 3 * HOUR + 60000, by: 'auto', turn: 'end' }];
  const r2 = readers({ ida: { at: T, last: sentAt + 500, n: 2, sections: ['projects'] } }, { history: () => outside, sentTimes: () => [sentAt] });
  const p2 = passWith(r2, { rideMs: 6 * HOUR, now: sentAt + 4 * HOUR });
  await ir.passOnce(p2.o);
  assert.equal(p2.sent.length, 1, 'CONTROL: an outside turn after the notice\'s turn was not counted');
  // CONTROL: with no sentTimes reader the same notice turn counts, as before this review.
  const r3 = readers({ ida: { at: T, last: sentAt + 500, n: 2, sections: ['projects'] } }, { history: () => own });
  const p3 = passWith(r3, { rideMs: 6 * HOUR, now: sentAt + 10 * 60000 });
  await ir.passOnce(p3.o);
  assert.equal(p3.sent.length, 1, 'CONTROL: the arm above is not decided by the sent times');
});

test('review 5: the board hands the pass its sent times and the ride wait (SOURCE pin on server.js instructionRereadPass)', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const start = src.indexOf('async function instructionRereadPass(');
  assert.ok(start > 0, 'instructionRereadPass not found');
  const body = src.slice(start, src.indexOf('\n}\n', start));
  assert.ok(body.includes('sentTimes: (session) => ir.sentTimes(session)'), 'the pass is not given the notice times: its own turns read as turns');
  assert.ok(body.includes('rideMs: ir.RIDE_WAIT_MS'), 'the pass is not given the ride wait');
});

test('review 5: turnSince leaves out a notice turn that never reported waking only within the grace, and a still-running one entirely', () => {
  const t = T + HOUR;
  assert.equal(ir.turnSince([{ state: 'idle', at: t + 5 * 60000, by: 'auto' }], T, [t]), false, 'an idle within the grace of a send with no wake row counted');
  assert.equal(ir.turnSince([{ state: 'idle', at: t + 20 * 60000, by: 'auto' }], T, [t]), true, 'an idle past the grace of a send with no wake row was dropped');
  assert.equal(ir.turnSince([{ state: 'working', at: t + 1000, by: 'auto' }, { state: 'working', at: t + 30 * 60000, by: 'auto' }], T, [t]), false, 'rows of a notice turn still running counted');
});

test('review 6: a notice turn ends at a person\'s clear, a stop, a start or a new marked turn start, so an outside turn after it counts', () => {
  const t = T + HOUR;
  const wake = { state: 'working', at: t + 1000, by: 'auto', turn: 'start' };
  const outside = [{ state: 'working', at: t + 7 * HOUR, by: 'auto', turn: 'start' }, { state: 'idle', at: t + 7 * HOUR + 60000, by: 'auto', turn: 'end' }];
  // An outside turn with no marks (an older runner's), so only the row under test can end the notice span.
  const unmarked = [{ state: 'working', at: t + 7 * HOUR, by: 'auto' }, { state: 'idle', at: t + 7 * HOUR + 60000, by: 'auto' }];
  for (const end of [
    { state: 'idle', at: t + 60000, by: 'operator' },
    { state: 'stopped', at: t + 60000, by: 'auto' },
    { state: 'started', at: t + 60000, by: 'auto' },
  ]) assert.equal(ir.turnSince([wake, end, ...unmarked], T, [t]), true, 'an outside turn after ' + JSON.stringify(end) + ' was swallowed by the notice span');
  // Review 7: the hook's own turn end ends the span (decided here alone: the outside turn is unmarked).
  assert.equal(ir.turnSince([wake, { state: 'idle', at: t + 60000, by: 'auto', turn: 'end' }, ...unmarked], T, [t]), true, 'an outside turn after the notice turn\'s own end was swallowed');
  // Review 7: an idle the agent reports itself mid-turn does not end it; the marked end after it is still the notice's.
  assert.equal(ir.turnSince([wake, { state: 'idle', at: t + 30000, by: 'agent' }, { state: 'idle', at: t + 40000, by: 'auto', turn: 'end' }], T, [t]), false, 'the agent\'s own mid-turn idle ended the notice span: its end read as a turn since');
  // Review 8: nor does the board's unmarked idle when a permission prompt is pressed (server.js writes it with by auto):
  // only the marked end ends a marked notice turn.
  assert.equal(ir.turnSince([wake, { state: 'idle', at: t + 30000, by: 'auto' }, { state: 'idle', at: t + 40000, by: 'auto', turn: 'end' }], T, [t]), false, 'a prompt press ended a marked notice span: its end read as a turn since');
  // Review 9: a provider failure ends the notice turn (an automatic blocked, no idle): a marked outside turn whose
  // working rows the block refused (only its end landed) counts. CONTROL: without the blocked row the span runs on.
  const failed = { state: 'blocked', at: t + 120000, by: 'auto' };
  const lateEnd = { state: 'idle', at: t + 3 * HOUR + 300000, by: 'auto', turn: 'end' };
  assert.equal(ir.turnSince([wake, failed, lateEnd], t + HOUR, [t]), true, 'an outside turn after a failed notice turn was swallowed');
  assert.equal(ir.turnSince([wake, lateEnd], t + HOUR, [t]), false, 'CONTROL: with no end reported, the late end is still the notice turn\'s');
  // Review 10: a failed notice turn whose only report is the failure (its working row lost) ends there too.
  assert.equal(ir.turnSince([{ state: 'blocked', at: t + 5000, by: 'auto' }, lateEnd], t + HOUR, [t]), true, 'a notice turn that failed first swallowed the outside turn');
  // Review 10: the agent's own blocked mid-turn does not end it; the marked end after it is still the notice's.
  assert.equal(ir.turnSince([wake, { state: 'blocked', at: t + 30000, by: 'agent' }, { state: 'idle', at: t + 40000, by: 'auto', turn: 'end' }], T, [t]), false, 'the agent\'s own blocked ended the notice span');
  // Review 9: a busy row before the send is never the notice's: an outside turn just before it keeps its own span.
  const before = [{ state: 'working', at: t - 30000, by: 'auto' }, { state: 'idle', at: t - 10000, by: 'auto' }];
  assert.equal(ir.turnSince([...before, wake, { state: 'idle', at: t + 40000, by: 'auto', turn: 'end' }], t - 60000 * 5, [t]), true, 'CONTROL: the outside turn before the send counts');
  assert.equal(ir.turnSince([{ state: 'working', at: t - 30000, by: 'auto' }, wake, { state: 'idle', at: t + 40000, by: 'auto', turn: 'end' }], t - 20000, [t]), false, 'a row before the send was taken as the notice\'s wake: its own turn counted');
  // An unmarked notice turn (an older runner): its first hook idle ends it, and the agent's own idle still does not.
  const wakeU = { state: 'working', at: t + 1000, by: 'auto' };
  assert.equal(ir.turnSince([wakeU, { state: 'idle', at: t + 60000, by: 'auto' }, ...unmarked], T, [t]), true, 'an unmarked notice turn\'s hook idle did not end it');
  assert.equal(ir.turnSince([wakeU, { state: 'idle', at: t + 30000, by: 'agent' }, { state: 'idle', at: t + 40000, by: 'auto' }], T, [t]), false, 'the agent\'s own idle ended an unmarked notice span');
  // An interrupted notice turn (no idle at all): the outside turn's own marked start ends the span.
  assert.equal(ir.turnSince([wake, ...outside], T, [t]), true, 'an outside turn after an interrupted notice turn was swallowed');
  // CONTROL: the notice turn alone, ended by a person's clear, is still left out.
  assert.equal(ir.turnSince([wake, { state: 'idle', at: t + 60000, by: 'operator' }], T, [t]), false);
});

test('reviews 6-7: every notice time is kept for GIVE_UP_MS; CONTROL: past GIVE_UP_MS it goes', () => {
  try { fs.rmSync(ir.sentFile(), { force: true }); } catch { /* none */ }
  ir.recordSent('kept-a', T);
  ir.recordSent('kept-a', T + HOUR);
  ir.recordSent('kept-b', T + 3 * 24 * HOUR);   // a later write prunes
  assert.deepEqual(ir.sentTimes('kept-a'), [T, T + HOUR], 'a notice time was dropped after a day: its turn would read as a turn since');
  ir.recordSent('kept-b', T + ir.GIVE_UP_MS + HOUR / 2);
  assert.deepEqual(ir.sentTimes('kept-a'), [T + HOUR], 'the time just inside GIVE_UP_MS went, or the one past it stayed');
  ir.recordSent('kept-b', T + ir.GIVE_UP_MS + HOUR);
  assert.deepEqual(ir.sentTimes('kept-a'), [], 'CONTROL: a notice time older than GIVE_UP_MS was kept');
  try { fs.rmSync(ir.sentFile(), { force: true }); } catch { /* none */ }
});

test('turnSince: true on a working, needs_you, blocked or turn-end idle row after the time; false and null as documented', () => {
  for (const state of ['working', 'needs_you', 'blocked', 'idle']) assert.equal(ir.turnSince([{ state, at: T + 1, by: 'auto' }], T), true, state);
  assert.equal(ir.turnSince([{ state: 'working', at: T, by: 'auto' }], T), false, 'a row AT the time is not after it');
  assert.equal(ir.turnSince([], T), false);
  assert.equal(ir.turnSince(null, T), null);
  assert.equal(ir.turnSince(Object.assign([], { truncated: true }), T), null);
  // Codex reports only a turn-end idle (no working row), so a bare auto idle must count, or every Codex turn reads quiet.
  // That is also why an Antigravity or Muse launch idle counts today (kosmos#11983: those launches should report started).
  assert.equal(ir.turnSince([{ state: 'idle', at: T + 1, by: 'auto' }], T), true, 'a Codex turn read as no turn');
});

/* ---- rideNote and rideTold ---- */

test('rideNote gives the owed notice, bracketed, naming the changes file; nothing owed gives null', () => {
  const r = readers({ ida: debt(['rules']) });
  const got = ir.rideNote(r.o, 'ida', T + 1000);
  assert.ok(got && got.note.startsWith('[' + NOTICE) && got.note.endsWith(']'), JSON.stringify(got && got.note));
  assert.ok(got.note.includes('/w/ida/.kosmos-changes.md'), 'the ride lost the changes file the pass names');
  assert.equal(ir.rideTold(r.o, got.ride, null), false);
  assert.equal(ir.rideNote(readers({}).o, 'ida', T + 1000), null);
  assert.equal(ir.rideNote(readers({ bob: debt() }).o, 'ida', T + 1000), null, 'another agent\'s debt rode on ida\'s line');
});

test('rideNote passes the pass\'s own checks: stood down, a section switched off, or past GIVE_UP_MS gives null', () => {
  assert.equal(ir.rideNote(readers({ ida: debt() }, { stoodDown: () => true }).o, 'ida', T + 1000), null);
  assert.equal(ir.rideNote(readers({ ida: debt(['community']) }, { sectionOn: (s) => s !== 'community' }).o, 'ida', T + 1000), null);
  assert.equal(ir.rideNote(readers({ ida: debt() }).o, 'ida', T + ir.GIVE_UP_MS + 1), null);
  // CONTROL: the same debt with nothing in the way rides.
  const r = readers({ ida: debt() });
  const got = ir.rideNote(r.o, 'ida', T + 1000);
  assert.ok(got, 'CONTROL: an owed debt gave no note');
  ir.rideTold(r.o, got.ride, null);
});

test('a ride that landed (PLACED) ends the debt and moves the marks, and records no turn of Kosmos\'s own', () => {
  const r = readers({ ida: debt(['rules']) });
  const got = ir.rideNote(r.o, 'ida', T + 1000);
  assert.equal(ir.rideTold(r.o, got.ride, { state: D.PLACED }), true);
  assert.deepEqual(r.file(), {});
  assert.deepEqual(r.calls.marked, [['ida', ['rules'], 'the file as told']]);
  assert.deepEqual(r.calls.remembered, [['ida', 'the file as told']]);
  assert.deepEqual(r.calls.recordSent, [], 'a ride labelled the carrying line\'s turn as Kosmos\'s own');
});

test('review 5: an UNCONFIRMED ride ends the debt as the pass does, keeps the changes file it named, and drops the marks', () => {
  const r = readers({ ida: debt(['rules']) });
  const got = ir.rideNote(r.o, 'ida', T + 1000);
  assert.equal(ir.rideTold(r.o, got.ride, { state: D.UNCONFIRMED }), true);
  assert.deepEqual(r.file(), {}, 'an unconfirmed ride kept the debt, so every later line writes another copy of the changes');
  assert.deepEqual(r.calls.marked, []);
  assert.deepEqual(r.calls.forgot, [['ida', ['rules']]]);
  assert.deepEqual(r.calls.restored, [], 'the changes file a line that likely landed names was taken back');
  assert.deepEqual(r.calls.dropped, []);
  r.o.write({ ida: debt(['projects']) });
  const again = ir.rideNote(r.o, 'ida', T + 1000);
  assert.ok(again, 'the agent stayed marked after an unconfirmed ride');
  ir.rideTold(r.o, again.ride, null);
});

test('a ride that did not land (refused, held, busy, or never typed) keeps the debt and takes back its changes entry', () => {
  for (const v of [{ state: D.COULD_NOT }, { state: D.COULD_NOT, held: true }, { state: D.PLACED, busy: true }, null]) {
    const r = readers({ ida: debt(['rules']) });
    const got = ir.rideNote(r.o, 'ida', T + 1000);
    assert.equal(ir.rideTold(r.o, got.ride, v), false, JSON.stringify(v));
    assert.ok(r.file().ida, 'a debt ended by a line that did not land: ' + JSON.stringify(v));
    assert.deepEqual(r.calls.restored, [['ida', 'entry']], JSON.stringify(v));
    // And the agent is free to be told again.
    const again = ir.rideNote(r.o, 'ida', T + 1000);
    assert.ok(again, 'after a ride that did not land, the agent stayed marked as being told: ' + JSON.stringify(v));
    ir.rideTold(r.o, again.ride, null);
  }
});

test('a section held off stays owed after a ride names the others; a debt owed again while it was typed survives', () => {
  const r = readers({ ida: debt(['rules', 'community']) }, { sectionOn: (s) => s !== 'community' });
  const got = ir.rideNote(r.o, 'ida', T + 1000);
  assert.ok(!got.note.includes('Kosmos+ community'), 'the ride named a section held off');
  ir.rideTold(r.o, got.ride, { state: D.PLACED });
  assert.deepEqual(r.file().ida.sections, ['community']);
  assert.notEqual(r.file().ida.n, 1, 'review 3: the held remainder looks like the debt a pass read');

  const q = readers({ ida: debt(['rules']) });
  const g2 = ir.rideNote(q.o, 'ida', T + 1000);
  q.o.write({ ida: { ...q.file().ida, n: 2, sections: ['rules', 'projects'] } });   // owed again mid-line
  ir.rideTold(q.o, g2.ride, { state: D.PLACED });
  assert.deepEqual(q.file().ida && q.file().ida.sections, ['rules', 'projects'], 'a ride cleared a debt owed again while it was typed');
  assert.deepEqual(q.calls.remembered, [], 'the copy moved past a change the line did not name');
});

test('one agent is told once at a time: a second ride, or the pass, waits while a ride is out; CONTROL: free again after it', async () => {
  const r = readers({ ida: debt(['rules']) });
  const got = ir.rideNote(r.o, 'ida', T + 1000);
  assert.equal(ir.rideNote(r.o, 'ida', T + 1000), null, 'two lines carried the same notice at once');
  const p = passWith(r);
  const out = await ir.passOnce(p.o);
  assert.deepEqual(p.sent, [], 'the pass typed a notice already riding on a line');
  assert.deepEqual(out.map((x) => x.act), ['riding']);
  ir.rideTold(r.o, got.ride, { state: D.COULD_NOT });
  const p2 = passWith(r);
  await ir.passOnce(p2.o);
  assert.equal(p2.sent.length, 1, 'CONTROL: once the ride gave the debt back, the pass did not type it');
});

test('review 2: a ride whose line never settled stops holding the agent once its mark is stale; a late settle clears no newer mark', () => {
  const r = readers({ ida: debt(['rules']) });
  const hung = ir.rideNote(r.o, 'ida', T + 1000);
  assert.ok(hung);
  assert.equal(ir.rideNote(r.o, 'ida', T + 1000), null, 'CONTROL: a fresh mark holds the agent');
  const stale = { ...r.o, sendingStaleMs: -1 };
  const next = ir.rideNote(stale, 'ida', T + 1000);
  assert.ok(next, 'a mark from a line that never settled held the agent past its time');
  // The hung line settles late (refused): it must not clear the newer ride's mark.
  ir.rideTold(r.o, hung.ride, { state: D.COULD_NOT });
  assert.equal(ir.rideNote(r.o, 'ida', T + 1000), null, 'a late settle cleared the newer ride\'s mark');
  ir.rideTold(r.o, next.ride, null);
  const again = ir.rideNote(r.o, 'ida', T + 1000);
  assert.ok(again, 'the newer ride\'s own settle did not free the agent');
  ir.rideTold(r.o, again.ride, null);
});

test('review 3: a debt whose notice is riding now is not ended by the pass, even one the pass would end as unchanged', async () => {
  const r = readers({ ida: debt(['rules']) }, { trueSections: () => [] });
  const live = readers({ ida: debt(['rules']) });
  const got = ir.rideNote(live.o, 'ida', T + 1000);
  const out = await ir.passOnce(passWith(r).o);
  assert.deepEqual(out.map((x) => x.act), ['riding']);
  assert.deepEqual(r.calls.dropped, [], 'the pass deleted the changes file a riding line names');
  ir.rideTold(live.o, got.ride, null);
  // CONTROL: with no ride out, the same pass ends it as unchanged.
  const out2 = await ir.passOnce(passWith(r).o);
  assert.deepEqual(out2.map((x) => x.act), ['unchanged']);
});

test('review 5: an agent the pass typed to stays marked until the pass writes the ended debts', async () => {
  const board = fleet.install([fleet.agent('ida', { state: 'idle' }), fleet.agent('jo', { state: 'idle' })]);
  let cards;
  try { cards = status.snapshot().agents.map((c) => ({ ...c })); } finally { board.restore(); }
  const r = readers({ ida: debt(['rules']), jo: debt(['rules']) }, { trueSections: (s, secs) => secs });
  const seen = [];
  const p = passWith(r, {
    roster: () => cards, seenIdle: new Set(['ida', 'jo']),
    deliver: async (s) => {
      // While the second line is typed, the first agent's debt is still in the file: no ride may tell it again.
      if (seen.length) seen.push(ir.rideNote(r.o, seen[0], T + 1000));
      else seen.push(s);
      return { state: D.UNCONFIRMED };
    },
  });
  await ir.passOnce(p.o);
  assert.equal(seen.length, 2);
  assert.equal(seen[1], null, 'a ride told an agent the pass had just told, before the pass wrote its debt off');
  assert.deepEqual(r.file(), {});
  // CONTROL: once the pass is done, the agent is free again.
  r.o.write({ [seen[0]]: debt(['projects']) });
  const after = ir.rideNote(r.o, seen[0], T + 1000);
  assert.ok(after, 'the pass left the agent marked after it ended');
  ir.rideTold(r.o, after.ride, null);
});

test('the pass\'s own line carries no second copy: while it is typed, rideNote gives null', async () => {
  const r = readers({ ida: debt(['rules']) });
  let during = 'not called';
  const p = passWith(r, { deliver: async () => { during = ir.rideNote(r.o, 'ida', T + 1000); return { state: D.PLACED }; } });
  await ir.passOnce(p.o);
  assert.equal(during, null, 'a ride was offered on the pass\'s own notice');
  // CONTROL: after the pass, a new debt rides again.
  r.o.write({ ida: debt(['projects']) });
  const got = ir.rideNote(r.o, 'ida', T + 1000);
  assert.ok(got, 'the pass left the agent marked as being told');
  ir.rideTold(r.o, got.ride, null);
});

test('review 1: a debt a ride ended or replaced while the pass was typing another agent\'s line is left alone', async () => {
  const board = fleet.install([fleet.agent('ida', { state: 'idle' }), fleet.agent('jo', { state: 'idle' })]);
  let cards;
  try { cards = status.snapshot().agents.map((c) => ({ ...c })); } finally { board.restore(); }
  // jo is typed first; while that await runs, a ride ends ida's debt (PLACED) and ida is owed afresh (n 1 again).
  const r = readers({ jo: debt(['rules']), ida: debt(['rules']) }, { trueSections: (s, secs) => secs });
  const fresh = { at: T + 5000, last: T + 5000, n: 1, sections: ['projects'] };
  const typed = [];
  const p = passWith(r, {
    roster: () => cards, seenIdle: new Set(['ida', 'jo']),
    deliver: async (s) => {
      typed.push(s);
      if (s === 'jo') {
        const got = ir.rideNote(r.o, 'ida', T + 1000);
        ir.rideTold(r.o, got.ride, { state: D.PLACED });
        r.o.write({ ...r.file(), ida: fresh });
      }
      return { state: D.PLACED };
    },
  });
  const out = await ir.passOnce(p.o);
  assert.deepEqual(typed, ['jo'], 'the pass typed a debt a ride had already told: ' + JSON.stringify(out));
  assert.deepEqual(out.find((x) => x.session === 'ida'), { session: 'ida', act: 'moved' });
  assert.deepEqual(r.file().ida, fresh, 'the pass cleared a debt owed afresh while it ran');
  assert.deepEqual(r.calls.dropped, [], 'the pass deleted the changes file the ride had just named');
});

test('review 1: mergeCleared matches by n and, when given, by at; CONTROL: a bare n still clears as before', () => {
  const now = { ida: { at: T + 9, last: T + 9, n: 1, sections: ['rules'] } };
  assert.deepEqual(ir.mergeCleared(now, { ida: { n: 1, at: T } }), now, 'a debt owed afresh was cleared by an older one\'s n');
  assert.deepEqual(ir.mergeCleared(now, { ida: { n: 1, at: T + 9 } }), {});
  assert.deepEqual(ir.mergeCleared(now, { ida: 1 }), {});
});

/* ---- chat: the note in front of the line ---- */

function okProbe() { return { ran: true, spawnFailed: false, status: 0, out: '2.1.212\t\t0\n', err: '' }; }
function ok() { return { ran: true, spawnFailed: false, status: 0, out: '', err: '' }; }
function refused() { return { ran: true, spawnFailed: false, status: 1, out: '', err: 'no' }; }
function arm(answers) {
  const calls = [];
  const fn = (args) => { calls.push(args); if (args[0] === 'display-message') return okProbe(); return answers.length ? answers.shift() : ok(); };
  fn.pastedText = () => calls.filter((a) => a[0] === 'set-buffer').map((a) => a[a.length - 1]).join('');
  chat.setRunner(fn);
  chat.setDryRun(false);
  return fn;
}
function withFleet(specs, fn) {
  const board = fleet.install(specs);
  try { return fn(board); } finally { board.restore(); }
}
/* The hook as server.js wires it, over the real rideNote and rideTold and an in-memory debt. */
function wire(owed, over = {}) {
  const r = readers(owed, over);
  const told = [];
  chat.setRereadTell({
    owed: (s) => ir.rideNote(r.o, s, T + 1000),
    told: (ride, v) => { told.push((v && v.state) || null); ir.rideTold(r.o, ride, v); },
  });
  return { r, told };
}

test('an owed agent\'s next line carries the notice IN FRONT of the message, and the debt ends once it lands', () => {
  withFleet([fleet.agent('ida', { state: 'idle' })], (board) => {
    const w = wire({ ida: debt(['rules']) });
    const tmux = arm([ok(), ok()]);
    const v = chat.deliver('ida', 'Please look at the open task.', board.agents);
    assert.equal(v.state, D.PLACED);
    const typed = tmux.pastedText();
    assert.ok(typed.indexOf(NOTICE) !== -1 && typed.indexOf(NOTICE) < typed.indexOf('Please look at the open task.'), JSON.stringify(typed));
    assert.deepEqual(w.told, [D.PLACED]);
    assert.deepEqual(w.r.file(), {});
  });
});

test('CONTROL: an agent owed nothing gets exactly its message', () => {
  withFleet([fleet.agent('ida', { state: 'idle' })], (board) => {
    const w = wire({});
    const tmux = arm([ok(), ok()]);
    chat.deliver('ida', 'Hello there.', board.agents);
    assert.equal(tmux.pastedText(), 'Hello there.');
    assert.deepEqual(w.told, []);
  });
});

test('a slash command, a menu key, or a restart\'s last line carries no notice, and the debt stays', () => {
  withFleet([fleet.agent('ida', { state: 'idle' })], (board) => {
    const w = wire({ ida: debt(['rules']) });
    for (const [raw, opts] of [['/clear', undefined], ['2', undefined], ['Write your handoff now, then stop.', { movedNote: false }]]) {
      const tmux = arm([ok(), ok()]);
      chat.deliver('ida', raw, board.agents, undefined, undefined, opts);
      assert.ok(!tmux.pastedText().includes(NOTICE), 'the notice rode on ' + JSON.stringify(raw));
    }
    assert.deepEqual(w.told, []);
    assert.ok(w.r.file().ida);
  });
});

test('a line that did not land keeps the debt, and the next line carries it', () => {
  withFleet([fleet.agent('ida', { state: 'idle' })], (board) => {
    const w = wire({ ida: debt(['rules']) });
    arm([refused(), refused(), refused(), refused()]);
    const v = chat.deliver('ida', 'Hello there.', board.agents);
    assert.equal(v.state, D.COULD_NOT, 'fixture: the paste was not refused: ' + JSON.stringify(v));
    assert.ok(w.r.file().ida, 'a line that did not land ended the debt');
    const tmux = arm([ok(), ok()]);
    chat.deliver('ida', 'Hello again.', board.agents);
    assert.ok(tmux.pastedText().includes(NOTICE), 'the next line did not carry the notice the first one failed to');
    assert.deepEqual(w.r.file(), {});
  });
});

test('a message the notice would push over the limit goes as it was; the notice is handed back for the next line', () => {
  withFleet([fleet.agent('ida', { state: 'idle' })], (board) => {
    const w = wire({ ida: debt(['rules']) });
    const tmux = arm([ok(), ok()]);
    const long = 'x'.repeat(chat.MAX_TEXT - 5);
    const v = chat.deliver('ida', long, board.agents);
    assert.equal(v.state, D.PLACED);
    assert.equal(tmux.pastedText(), long);
    assert.deepEqual(w.told, [null], 'the unused notice was not handed back');
    assert.ok(w.r.file().ida);
    const again = ir.rideNote(w.r.o, 'ida', T + 1000);
    assert.ok(again, 'the agent stayed marked as being told after the notice was handed back');
    ir.rideTold(w.r.o, again.ride, null);
  });
});

test('two lines queued for one agent: only the first carries the notice', async () => {
  const board = fleet.install([fleet.agent('ida', { state: 'idle' })]);
  try {
    const w = wire({ ida: debt(['rules']) });
    const tmux = arm([]);
    const [a, b] = await Promise.all([chat.deliverAsync('ida', 'First line here.', board.agents), chat.deliverAsync('ida', 'Second line here.', board.agents)]);
    assert.equal(a.state, D.PLACED); assert.equal(b.state, D.PLACED);
    assert.equal(tmux.pastedText().split(NOTICE).length - 1, 1, 'the notice went out twice: ' + JSON.stringify(tmux.pastedText()));
    assert.deepEqual(w.told, [D.PLACED]);
  } finally { board.restore(); }
});

test('a throw while typing is handed on as UNCONFIRMED (as the pass counts it), and the agent is free again', () => {
  withFleet([fleet.agent('ida', { state: 'idle' })], (board) => {
    const w = wire({ ida: debt(['rules']) });
    chat.setRunner((args) => { if (args[0] === 'display-message') return okProbe(); throw new Error('tmux went away'); });
    chat.setDryRun(false);
    assert.throws(() => chat.deliver('ida', 'Hello there.', board.agents), /tmux went away/);
    assert.deepEqual(w.told, [D.UNCONFIRMED]);
    assert.deepEqual(w.r.file(), {});
    w.r.o.write({ ida: debt(['projects']) });
    const again = ir.rideNote(w.r.o, 'ida', T + 1000);
    assert.ok(again, 'the agent stayed marked as being told after a throw');
    ir.rideTold(w.r.o, again.ride, null);
  });
});

test('the moved-part note and the notice ride together, both in front of the message', () => {
  withFleet([fleet.agent('ida', { state: 'idle' })], (board) => {
    const ITEM = { projectId: 'p1', n: 3, partId: 1, who: 'zed', done: false, phrase: 'task 3 in "Launch" (now zed\'s)' };
    chat.setMovedTell({ owed: () => [ITEM], note: (items) => require('./failovertell').noteFor(items), told: () => {} });
    wire({ ida: debt(['rules']) });
    const tmux = arm([ok(), ok()]);
    chat.deliver('ida', 'Your limit has reset; carry on.', board.agents);
    const typed = tmux.pastedText();
    const msg = typed.indexOf('Your limit has reset');
    assert.ok(typed.indexOf(NOTICE) !== -1 && typed.indexOf(NOTICE) < msg, JSON.stringify(typed));
    assert.ok(typed.indexOf(ITEM.phrase) !== -1 && typed.indexOf(ITEM.phrase) < msg, JSON.stringify(typed));
  });
});
