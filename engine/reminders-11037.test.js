'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#11037: an agent's own reminders (engine/reminders.js). The data root is a sandbox set before any require.
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-reminders-11037-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');

const test = require('node:test');
const assert = require('node:assert/strict');
const rem = require('./reminders');
const NO_POSIX_MODES = require('../test-support/skip-on-win32').skipOnWin32('it checks POSIX file modes, which Windows does not keep');   // kosmos#8378

const T0 = Date.parse('2026-12-13T20:00:00Z');
const MIN = 60e3;

const fleet = require('../test-support/fleet');
test.after(() => { try { fleet.restore(); } catch { /* best effort */ } fs.rmSync(SANDBOX, { recursive: true, force: true }); });
test.beforeEach(() => { fs.rmSync(rem.fileFor(), { force: true }); });

test('#11037: the file sits in the sandboxed data root', () => {
  assert.ok(rem.fileFor().startsWith(SANDBOX));
});

test('#11037: when: in N minutes, hours or days from the board clock, or an ISO time with its zone', () => {
  assert.deepEqual(rem.dueOf({ in: '20m' }, T0), { ok: true, at: new Date(T0 + 20 * MIN).toISOString() });
  assert.equal(rem.dueOf({ in: '2h' }, T0).at, new Date(T0 + 120 * MIN).toISOString());
  assert.equal(rem.dueOf({ in: '3d' }, T0).at, new Date(T0 + 3 * 1440 * MIN).toISOString());
  assert.equal(rem.dueOf({ at: '2026-12-13T15:00-06:00' }, T0).at, '2026-12-13T21:00:00.000Z');
  assert.equal(rem.dueOf({ at: '2026-12-13T21:30Z' }, T0).at, '2026-12-13T21:30:00.000Z');
});

test('#11037: a time with no zone, a rolled date, a past time, more than 30 days and a bad shape are refused', () => {
  assert.match(rem.dueOf({ at: '2026-12-13T21:30' }, T0).because, /with its zone/);
  assert.match(rem.dueOf({ at: '2026-12-13' }, T0).because, /with its zone/);
  assert.match(rem.dueOf({ at: '2026-02-30T10:00Z' }, T0).because, /not a real date/);
  assert.match(rem.dueOf({ at: '2026-12-13T19:00Z' }, T0).because, /already passed/);
  assert.match(rem.dueOf({ in: '31d' }, T0).because, /30 days/);
  assert.equal(rem.dueOf({ in: '30d' }, T0).ok, true);
  for (const bad of ['0m', '20', '20s', '-5m', 'm', '1.5h', ' ']) assert.equal(rem.dueOf({ in: bad }, T0).ok, false, bad);
  for (const bad of [null, 'in 20m', {}, [], { in: 20 }]) assert.equal(rem.dueOf(bad, T0).ok, false, JSON.stringify(bad));
});

test('#11037: the text is one line, at most TEXT_MAX characters', () => {
  assert.deepEqual(rem.textOf('  tell the person\nabout\tthe cut  '), { ok: true, text: 'tell the person about the cut' });
  assert.equal(rem.textOf('x'.repeat(rem.TEXT_MAX)).ok, true);
  assert.match(rem.textOf('x'.repeat(rem.TEXT_MAX + 1)).because, /at most 300/);
  for (const bad of ['', '   ', '\n', null]) assert.equal(rem.textOf(bad).ok, false);
});

test('#11037: add, list soonest first, ids per agent, and another agent sees none of them', () => {
  const a = rem.add('leo', { when: { in: '2h' }, text: 'second' }, T0);
  const b = rem.add('leo', { when: { in: '20m' }, text: 'first' }, T0);
  assert.equal(a.ok && b.ok, true);
  assert.deepEqual([a.reminder.id, b.reminder.id], ['r1', 'r2']);
  assert.deepEqual(rem.listFor('leo', T0).map((r) => r.text), ['first', 'second']);
  assert.deepEqual(rem.listFor('mara', T0), []);
  assert.equal(rem.add('mara', { when: { in: '5m' }, text: 'hers' }, T0).reminder.id, 'r1');
});

test('#11037: at most MAX_PENDING waiting per agent; a fired one makes room', () => {
  for (let i = 0; i < rem.MAX_PENDING; i += 1) assert.equal(rem.add('leo', { when: { in: (i + 1) + 'm' }, text: 't' + i }, T0).ok, true);
  assert.match(rem.add('leo', { when: { in: '9h' }, text: 'one more' }, T0).because, /already have 20/);
  assert.equal(rem.recordTry('leo', 'r1', true, T0 + 2 * MIN), 'fired');
  assert.equal(rem.add('leo', { when: { in: '9h' }, text: 'one more' }, T0 + 2 * MIN).ok, true);
});

test('#11037: due lists only pending reminders whose time has come; a fired one is never due again', () => {
  rem.add('leo', { when: { in: '2m' }, text: 'soon' }, T0);
  rem.add('leo', { when: { in: '1h' }, text: 'later' }, T0);
  assert.deepEqual(rem.due(T0 + MIN), []);
  assert.deepEqual(rem.due(T0 + 2 * MIN).map((d) => d.reminder.text), ['soon']);
  assert.equal(rem.recordTry('leo', 'r1', true, T0 + 3 * MIN), 'fired');
  assert.deepEqual(rem.due(T0 + 3 * MIN), []);
  assert.equal(rem.recordTry('leo', 'r1', true, T0 + 4 * MIN), null, 'a second fire records nothing');
});

test('#11037: a delivery that reaches nothing is tried MAX_TRIES times, then missed', () => {
  rem.add('leo', { when: { in: '2m' }, text: 'soon' }, T0);
  for (let i = 1; i < rem.MAX_TRIES; i += 1) assert.equal(rem.recordTry('leo', 'r1', false, T0 + (2 + i) * MIN), 'pending');
  assert.equal(rem.recordTry('leo', 'r1', false, T0 + 9 * MIN), 'missed');
  assert.deepEqual(rem.due(T0 + 10 * MIN), []);
  assert.equal(rem.listFor('leo', T0 + 10 * MIN)[0].state, 'missed');
});

test('#11037: a cancelled reminder is never due (control: an uncancelled one is)', () => {
  rem.add('leo', { when: { in: '2m' }, text: 'cancel me' }, T0);
  rem.add('leo', { when: { in: '2m' }, text: 'keep me' }, T0);
  assert.deepEqual(rem.cancel('leo', 'r1', T0), { ok: true, cancelled: true });
  assert.deepEqual(rem.due(T0 + 3 * MIN).map((d) => d.reminder.text), ['keep me']);
  assert.equal(rem.cancel('leo', 'r1', T0).cancelled, false);
  assert.match(rem.cancel('mara', 'r2', T0).because, /no reminder r2/, 'one agent cannot cancel another\'s');
  assert.match(rem.cancel('leo', 'x', T0).because, /look like r12/);
  rem.recordTry('leo', 'r2', true, T0 + 3 * MIN);
  assert.match(rem.cancel('leo', 'r2', T0 + 4 * MIN).because, /already fired/);
});

test('#11037: done reminders show in the list for a day, then go; ids are never given out twice', () => {
  rem.add('leo', { when: { in: '2m' }, text: 'x' }, T0);
  rem.recordTry('leo', 'r1', true, T0 + 2 * MIN);
  assert.equal(rem.listFor('leo', T0 + 60 * MIN).length, 1);
  const later = T0 + 2 * MIN + rem.KEEP_DONE_MS + 1;
  assert.deepEqual(rem.listFor('leo', later), []);
  rem.add('mara', { when: { in: '2m' }, text: 'a write that drops the done row' }, later);
  assert.deepEqual(rem.readAll()['leo'].list, [], 'control: the row really was dropped');
  assert.equal(rem.add('leo', { when: { in: '2m' }, text: 'y' }, later).reminder.id, 'r2');
  rem.cancel('leo', 'r2', later);
  assert.equal(rem.add('leo', { when: { in: '2m' }, text: 'z' }, later).reminder.id, 'r3', 'a cancel that empties the list keeps the counter');
});

test('#11037: a restart loses nothing: a fresh copy of the module reads the same reminders', () => {
  rem.add('leo', { when: { in: '2m' }, text: 'after the restart' }, T0);
  delete require.cache[require.resolve('./reminders')];
  const again = require('./reminders');
  assert.deepEqual(again.due(T0 + 2 * MIN).map((d) => [d.name, d.reminder.text]), [['leo', 'after the restart']]);
});

test('#11037: removing an agent removes its reminders only', () => {
  rem.add('leo', { when: { in: '2m' }, text: 'his' }, T0);
  rem.add('mara', { when: { in: '2m' }, text: 'hers' }, T0);
  assert.deepEqual(rem.clearAgent('leo'), { ok: true, cleared: true });
  assert.deepEqual(rem.due(T0 + 3 * MIN).map((d) => d.name), ['mara']);
});

test('#11037: a file that does not parse reads as none, and the next write sets it aside', () => {
  fs.mkdirSync(path.dirname(rem.fileFor()), { recursive: true });
  fs.writeFileSync(rem.fileFor(), '{not json');
  assert.deepEqual(rem.listFor('leo', T0), []);
  assert.equal(rem.add('leo', { when: { in: '2m' }, text: 'x' }, T0).ok, true);
  assert.ok(fs.readdirSync(path.dirname(rem.fileFor())).some((f) => f.startsWith('reminders.json.broken-')));
  if (!NO_POSIX_MODES) assert.equal((fs.statSync(rem.fileFor()).mode & 0o777).toString(8), '600');
});

test('#11037: an agent name such as __proto__ is an ordinary key', () => {
  assert.equal(rem.add('__proto__', { when: { in: '2m' }, text: 'x' }, T0).ok, true);
  assert.equal(rem.listFor('__proto__', T0).length, 1);
  assert.deepEqual(rem.listFor('constructor', T0), []);
});

/* The delivery pass. A card the assigner reads as idle, and a fake deliver that records what it typed. */
const DELIVERY = { PLACED: 'placed', UNCONFIRMED: 'unconfirmed', FAILED: 'failed' };
/* Real cards from test-support/fleet, read once; a working one is the same card with its state changed. */
const BOARD = fleet.install([fleet.agent('leo', { state: 'idle' }), fleet.agent('mara', { state: 'idle' }), fleet.agent('wren', { state: 'working' })]).agents;
const card = (name) => {
  const c = BOARD.find((x) => x.sessionName === name);
  assert.ok(c, 'the fleet fixture has ' + name);
  return c;
};
function pass(now, o = {}) {
  const typed = [];
  const r = rem.sweep({
    now, roster: o.roster || [card('leo')], allowed: o.allowed !== false, DELIVERY, fired: o.fired, recentTyped: o.recentTyped, idleSeen: o.idleSeen,
    idleSince: () => (o.idleSince === 'none' ? null : o.idleSince != null ? o.idleSince : now - 5 * MIN),
    deliver: (session, text) => { typed.push([session, text]); return o.answer || { state: o.state || 'placed' }; },
  });
  return { typed, results: r.results };
}

test('#11037 sweep: a due reminder is typed once, with its text, into its own agent only', () => {
  rem.add('leo', { when: { in: '2m' }, text: 'check PR 41' }, T0);
  rem.add('mara', { when: { in: '2m' }, text: 'hers' }, T0);
  assert.deepEqual(pass(T0 + MIN).typed, [], 'not before its time');
  const first = pass(T0 + 2 * MIN);
  assert.deepEqual(first.typed, [['leo', 'Kosmos: a reminder you set 2 minutes ago (r1): check PR 41']]);
  assert.equal(first.results.find((x) => x.name === 'mara').because, 'the agent is not running');
  assert.deepEqual(pass(T0 + 3 * MIN).typed, [], 'never again');
  assert.equal(rem.listFor('leo', T0 + 3 * MIN)[0].state, 'fired');
});

test('#11037 sweep: held while the agent is busy, just idle, or Kosmos may not type; nothing is counted then', () => {
  rem.add('wren', { when: { in: '2m' }, text: 'w' }, T0);
  assert.deepEqual(pass(T0 + 2 * MIN, { roster: [card('wren')] }).typed, [], 'a working agent');
  assert.equal(rem.listFor('wren', T0 + 2 * MIN)[0].tries, 0);
  rem.add('leo', { when: { in: '2m' }, text: 'x' }, T0);
  assert.deepEqual(pass(T0 + 2 * MIN, { idleSince: T0 + 2 * MIN - 10e3 }).typed, []);
  assert.deepEqual(pass(T0 + 2 * MIN, { allowed: false }).typed, []);
  assert.equal(rem.listFor('leo', T0 + 2 * MIN)[0].tries, 0);
  assert.equal(pass(T0 + 3 * MIN).typed.length, 1, 'control: typed once it is idle and settled');
});

test('#11037 sweep: one line per agent per pass; the next one waits for the next pass', () => {
  rem.add('leo', { when: { in: '2m' }, text: 'a' }, T0);
  rem.add('leo', { when: { in: '2m' }, text: 'b' }, T0);
  assert.deepEqual(pass(T0 + 2 * MIN).typed.map((x) => x[1].slice(-1)), ['a']);
  assert.deepEqual(pass(T0 + 3 * MIN).typed.map((x) => x[1].slice(-1)), ['b']);
});

test('#11037 sweep: a cancelled reminder is never typed (control: its twin is)', () => {
  rem.add('leo', { when: { in: '2m' }, text: 'cancelled' }, T0);
  rem.add('mara', { when: { in: '2m' }, text: 'kept' }, T0);
  rem.cancel('leo', 'r1', T0 + MIN);
  const p = pass(T0 + 2 * MIN, { roster: [card('leo'), card('mara')] });
  assert.deepEqual(p.typed.map((x) => x[0]), ['mara']);
});

test('#11037 sweep: a delivery that reaches nothing is tried MAX_TRIES times, then missed and never typed again', () => {
  rem.add('leo', { when: { in: '2m' }, text: 'x' }, T0);
  for (let i = 0; i < rem.MAX_TRIES; i += 1) assert.equal(pass(T0 + (2 + i) * MIN, { state: 'failed' }).typed.length, 1);
  assert.equal(rem.listFor('leo', T0 + 9 * MIN)[0].state, 'missed');
  assert.deepEqual(pass(T0 + 9 * MIN).typed, []);
});

test('#11037 sweep: text that looks like a slash command is still typed after "Kosmos:"', () => {
  rem.add('leo', { when: { in: '2m' }, text: '/clear' }, T0);
  const line = pass(T0 + 2 * MIN).typed[0][1];
  assert.ok(line.startsWith('Kosmos: '), line);
});

test('#11037 sweep: a reminder its agent could not take for a day is missed, not typed late (control: just under a day it is typed)', () => {
  rem.add('leo', { when: { in: '2m' }, text: 'late' }, T0);
  rem.add('mara', { when: { in: '2m' }, text: 'in time' }, T0);
  const at = T0 + 2 * MIN;
  assert.deepEqual(pass(at + rem.KEEP_DONE_MS - 1, { roster: [card('mara')] }).typed.map((x) => x[0]), ['mara']);
  const p = pass(at + rem.KEEP_DONE_MS + 1, { roster: [card('leo')] });
  assert.deepEqual(p.typed, []);
  assert.equal(rem.listFor('leo', at + rem.KEEP_DONE_MS + 1)[0].state, 'missed');
});

test('#11037 sweep: quiet hours and the usage cap hold a reminder without counting a try (control: a plain failure counts)', () => {
  rem.add('leo', { when: { in: '2m' }, text: 'x' }, T0);
  for (let i = 0; i < rem.MAX_TRIES + 2; i += 1) {
    pass(T0 + (2 + i) * MIN, { answer: { state: 'failed', quiet: true } });
    pass(T0 + (2 + i) * MIN + 1, { answer: { state: 'failed', capped: true } });
  }
  assert.equal(rem.listFor('leo', T0 + 20 * MIN)[0].state, 'pending');
  assert.equal(rem.listFor('leo', T0 + 20 * MIN)[0].tries, 0);
  pass(T0 + 20 * MIN + 10, { answer: { state: 'failed', held: true } });
  pass(T0 + 20 * MIN + 20, { answer: { state: 'failed', busy: true } });
  assert.equal(rem.listFor('leo', T0 + 20 * MIN + 30)[0].tries, 0, 'held and busy count no try either');
  pass(T0 + 21 * MIN, { state: 'failed' });
  assert.equal(rem.listFor('leo', T0 + 21 * MIN)[0].tries, 1);
  assert.equal(pass(T0 + 22 * MIN).typed.length, 1, 'typed once the board lets it through');
});

test('#11037 sweep: a reminder typed but not marked (the write failed) is not typed again', { skip: process.platform === 'win32' || (process.getuid && process.getuid() === 0) }, () => {
  rem.add('leo', { when: { in: '2m' }, text: 'once only' }, T0);
  const dir = path.dirname(rem.fileFor());
  const fired = new Set();
  fs.chmodSync(dir, 0o500);
  let first;
  try {
    first = pass(T0 + 2 * MIN, { fired });
    assert.equal(first.typed.length, 1);
    assert.equal(rem.listFor('leo', T0 + 2 * MIN)[0].state, 'pending', 'control: the mark really was not saved');
    assert.deepEqual(pass(T0 + 3 * MIN, { fired }).typed, []);
  } finally { fs.chmodSync(dir, 0o700); }
  assert.deepEqual(pass(T0 + 4 * MIN, { fired }).typed, []);
  assert.equal(rem.listFor('leo', T0 + 4 * MIN)[0].state, 'fired', 'saved once the disk takes it');
  assert.equal(fired.size, 0, 'and its mark is gone');
  assert.equal(pass(T0 + 5 * MIN).typed.length, 0);
});

test('#11037: a lowercase t and an impossible zone or second are refused as times, never thrown', () => {
  assert.equal(rem.dueOf({ at: '2026-12-13t21:30z' }, T0).at, '2026-12-13T21:30:00.000Z');
  assert.match(rem.dueOf({ at: '2026-12-13T21:30:60Z' }, T0).because, /not a real date/);
  assert.match(rem.dueOf({ at: '2026-12-13T21:30+25:00' }, T0).because, /not a real date/);
});

test('#11037 sweep: a saved fire leaves no mark, so a later reminder for the agent is still typed', () => {
  const fired = new Set();
  rem.add('leo', { when: { in: '2m' }, text: 'first' }, T0);
  assert.equal(pass(T0 + 2 * MIN, { fired }).typed.length, 1);
  assert.equal(fired.size, 0, 'the mark is dropped once the fired state is saved');
  const later = T0 + 2 * MIN + rem.KEEP_DONE_MS + MIN;
  rem.add('mara', { when: { in: '5m' }, text: 'any write drops a day-old done row' }, later);
  assert.deepEqual(rem.readAll()['leo'].list, [], 'control: the old row is gone');
  rem.add('leo', { when: { in: '2m' }, text: 'second' }, later);
  assert.deepEqual(pass(later + 2 * MIN, { fired }).typed.map((x) => x[1]), ['Kosmos: a reminder you set 2 minutes ago (r2): second']);
});

test('#11037: a done row with no usable doneAt is dropped by the next write, not kept for ever', () => {
  fs.mkdirSync(path.dirname(rem.fileFor()), { recursive: true });
  fs.writeFileSync(rem.fileFor(), JSON.stringify({ leo: { next: 2, list: [{ id: 'r1', at: '2026-12-13T20:02:00Z', text: 'x', state: 'fired', doneAt: 'garbage' }] } }));
  assert.deepEqual(rem.listFor('leo', T0), []);
  rem.add('mara', { when: { in: '5m' }, text: 'y' }, T0);
  assert.deepEqual(rem.readAll()['leo'].list, []);
});

test('#11037 sweep: held for an agent another sweep typed into this last minute (kosmos#8581), and typed after', () => {
  rem.add('leo', { when: { in: '2m' }, text: 'x' }, T0);
  const recentTyped = new Map([['leo', T0 + 2 * MIN - 30e3]]);
  assert.deepEqual(pass(T0 + 2 * MIN, { recentTyped }).typed, []);
  assert.equal(rem.listFor('leo', T0 + 2 * MIN)[0].tries, 0);
  assert.equal(pass(T0 + 2 * MIN + 31e3, { recentTyped }).typed.length, 1, 'control: a minute on, it is typed');
});

test('#11037 sweep: with no idle report, an agent is first seen idle, then typed into a settled pass later', () => {
  const idleSeen = new Map();
  rem.add('leo', { when: { in: '2m' }, text: 'a' }, T0);
  rem.add('leo', { when: { in: '2m' }, text: 'b' }, T0);
  assert.deepEqual(pass(T0 + 2 * MIN, { idleSince: 'none', idleSeen }).typed, [], 'first sighting');
  assert.equal(pass(T0 + 3 * MIN, { idleSince: 'none', idleSeen }).typed.length, 1, 'a minute later: settled');
  assert.deepEqual(pass(T0 + 4 * MIN, { idleSince: 'none', idleSeen }).typed, [], 'the second waits for a fresh sighting');
  assert.equal(pass(T0 + 5 * MIN, { idleSince: 'none', idleSeen }).typed.length, 1);
});

test('#11037: a row read from disk is typed as one line, whatever the file holds', () => {
  const line = rem.lineFor({ id: 'r1', text: 'one\n/clear\u2028two', setAt: new Date(T0).toISOString() }, T0 + 5 * MIN);
  assert.equal(line, 'Kosmos: a reminder you set 5 minutes ago (r1): one /clear two');
});

test('#11037: clearAgent matches the name case-blind only when asked (a case-blind disk), never another agent', () => {
  rem.add('Miles', { when: { in: '5m' }, text: 'x' }, T0);
  rem.add('mara', { when: { in: '5m' }, text: 'y' }, T0);
  assert.equal(rem.clearAgent('miles').cleared, false, 'control: exact by default');
  assert.equal(rem.clearAgent('miles', { caseBlind: true }).cleared, true);
  assert.equal(rem.readAll()['Miles'], undefined);
  assert.equal(rem.listFor('mara', T0).length, 1);
});

test('#11037: a cancel that finds a broken file sets it aside once and replaces it, not a copy per call', () => {
  fs.mkdirSync(path.dirname(rem.fileFor()), { recursive: true });
  fs.writeFileSync(rem.fileFor(), '{ not json');
  const copies = () => fs.readdirSync(path.dirname(rem.fileFor())).filter((f) => f.startsWith(path.basename(rem.fileFor()) + '.broken-'));
  const before = copies().length;
  assert.equal(rem.cancel('leo', 'r1', T0 + 777001).cancelled, false);
  rem.cancel('leo', 'r1', T0 + 777002);
  assert.equal(copies().length, before + 1, 'one copy aside, not one per call');
  assert.equal(fs.existsSync(rem.fileFor()) && fs.readFileSync(rem.fileFor(), 'utf8').includes('not json'), false, 'the broken file was replaced');
});
