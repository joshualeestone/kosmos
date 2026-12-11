'use strict';
require('../test-support/tmpscope');   // #4273: this file's temp dirs are removed when it exits

/**
 * kosmos#7212 item 2: a stall the board log said ends silently. When a line lands for an agent whose stall was said,
 * the board log says once that it ended (delivery-stall-ended:), how long it lasted and how many tries did not land,
 * and whether the phone was told of the stall. A streak that ended without being said, or one cleared because the card
 * says itself (reset) or the agent left the board (sweep), says nothing.
 *
 *   node --test engine/stallended-7212.test.js
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aw-stallended-7212-')));
const mk = (n) => { const d = path.join(SANDBOX, n); fs.mkdirSync(d, { recursive: true }); return d; };
process.env.AGENT_WORKFORCE_HOME = mk('home');
process.env.AGENT_WORKFORCE_DATA = mk('data');
process.env.AGENT_WORKFORCE_WORKERS = mk('workers');
process.env.AGENT_WORKFORCE_PROJECTS = mk('projects');

const test = require('node:test');
const assert = require('node:assert/strict');
const ds = require('./deliverystreak');
/* A real board card from test-support/fleet (fixture-discipline.test.js: never a hand-built one), carrying a stall. */
const fleet = require('../test-support/fleet');
test.after(() => fleet.restore());
const stalledCard = (session, deliveryStall) => ({ ...fleet.install([fleet.agent(session)]).card(session), deliveryStall });

const T0 = Date.parse('2026-11-02T10:00:00Z');
const MIN = 60 * 1000;
/* kosmos#8021: a REAL verdict note() counts: chat.js's refusal while a menu is up (its shape, as returned). The old
   { could_not, inputHeld } matched no real one: the input-held delivery verdict also carries busy: true (chat.js), which
   note() skips, and the stuck-input sweep's pass carries swept: true; a full box reaches a stall only through those passes
   (fullboxstall-8021). The tests below pin those two and this one, so the fixture cannot drift back to a shape nothing returns. */
const FAIL = { state: 'could_not', because: 'a menu is up', menuOpen: true, at: '2026-11-02T10:00:00.000Z', paneState: null, paneNote: null };
const PLACED = { state: 'placed' };

/* A streak of `n` failures a minute apart from T0, said by stallsToSay at `sayAt`. */
function saidStall(name, said, { n = 4, sayAt = T0 + 40 * MIN } = {}) {
  for (let i = 0; i < n; i += 1) ds.note(name, FAIL, T0 + i * MIN);
  const out = ds.stallsToSay([name], said, { now: sayAt });
  assert.equal(out.length, 1, 'the stall is said first (the precondition every case below rests on)');
}

test('a said stall that a landed line ends is said to have ended, once', () => {
  ds.resetForTests();
  const said = new Map();
  saidStall('a1', said);
  ds.note('a1', PLACED, T0 + 95 * MIN);
  const ends = ds.endsToSay(said);
  assert.equal(ends.length, 1);
  const e = ends[0];
  assert.equal(e.name, 'a1');
  assert.equal(e.since, new Date(T0).toISOString());
  assert.equal(e.endedAt, new Date(T0 + 95 * MIN).toISOString());
  assert.equal(e.count, 4);
  assert.equal(e.ms, 95 * MIN);
  assert.equal(e.pushed, false);
  assert.equal(ds.endedLine(e), 'delivery-stall-ended: Kosmos placed a message for a1 at 2026-11-02T11:35:00.000Z, ending the stall'
    + ' that began 2026-11-02T10:00:00.000Z (95 minutes, 4 tries not seen to land).\n');
  assert.equal(said.has('a1'), false, 'the said entry is spent');
  assert.deepEqual(ds.endsToSay(said), [], 'never said twice');
});

test('a streak that ended without being said says nothing', () => {
  ds.resetForTests();
  const said = new Map();
  for (let i = 0; i < 4; i += 1) ds.note('a2', FAIL, T0 + i * MIN);
  ds.note('a2', PLACED, T0 + 10 * MIN);
  assert.deepEqual(ds.endsToSay(said), []);
  /* Control: the same streak, said, does speak (so the empty answer above is the rule, not a dead function). */
  saidStall('a2b', said);
  ds.note('a2b', PLACED, T0 + 50 * MIN);
  assert.equal(ds.endsToSay(said).length, 1);
});

test('a stall cleared by reset did not recover and says nothing', () => {
  ds.resetForTests();
  const said = new Map();
  saidStall('r1', said);
  ds.reset('r1');
  ds.note('r1', PLACED, T0 + 60 * MIN);   // no streak any more, so a landed line ends nothing
  assert.deepEqual(ds.endsToSay(said), []);
});

test('an end for an agent that then left the board is forgotten by the sweep', () => {
  ds.resetForTests();
  const said = new Map();
  saidStall('s1', said);
  saidStall('s2', said);
  ds.note('s1', PLACED, T0 + 50 * MIN);
  ds.note('s2', PLACED, T0 + 50 * MIN);
  ds.sweep(['s2']);   // s1 left the board before the sweep asked
  const ends = ds.endsToSay(said);
  assert.deepEqual(ends.map((e) => e.name), ['s2'], 'CONTROL: s2, still on the board, is said; s1 is not');
});

test('a second short streak ending before the sweep does not replace the said one', () => {
  ds.resetForTests();
  const said = new Map();
  saidStall('q1', said);
  ds.note('q1', PLACED, T0 + 50 * MIN);
  ds.note('q1', { state: 'unconfirmed' }, T0 + 50 * MIN + 10000);
  ds.note('q1', PLACED, T0 + 50 * MIN + 20000);
  const ends = ds.endsToSay(said);
  assert.equal(ends.length, 1);
  assert.equal(ends[0].since, new Date(T0).toISOString());
  assert.equal(ends[0].count, 4);
});

test('the board asks for ends before stallsToSay forgets them, inside the sweep', () => {
  const src = require('node:fs').readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const at = src.search(/const sayStalls = (?:async )?\(\) => \{/)   // kosmos#9486: async since the roster read is awaited;
  assert.ok(at > 0, 'CONTROL: the sweep is found');
  const body = src.slice(at, src.indexOf('} catch { /* said next minute */ }', at));
  const settled = body.indexOf('for (const c of r) ds.settleFor(c);');
  /* stuckOf reads byName as endsToSay runs, so byName must be declared first (review 7: above it, every read threw and
     the catch made every agent read as not stuck). */
  const named = body.indexOf('const byName = new Map(');
  const ends = body.indexOf('ds.endsToSay(stallSaid');
  const says = body.indexOf('ds.stallsToSay(');
  assert.ok(settled > 0 && named > settled && ends > named && says > ends,
    'endsToSay is not after settleFor and byName and before stallsToSay: ' + [settled, named, ends, says]);
});

test('an end the sweep reads after a new streak began still names the stall that was said', () => {
  ds.resetForTests();
  const said = new Map();
  saidStall('n1', said);
  ds.note('n1', PLACED, T0 + 50 * MIN);
  ds.note('n1', FAIL, T0 + 51 * MIN);   // a new streak, before the minute sweep asked
  const ends = ds.endsToSay(said);
  assert.equal(ends.length, 1);
  assert.equal(ends[0].since, new Date(T0).toISOString());
  assert.equal(ends[0].count, 4, 'the ended streak, not the new one');
});

test('pushed is true only for a stall push that went out during the streak', () => {
  ds.resetForTests();
  const file = path.join(SANDBOX, 'data', ds.PUSH_FILE);
  const said = new Map();
  saidStall('p1', said);
  const card = stalledCard('p1', ds.stallOf('p1', { now: T0 + 40 * MIN }));
  assert.ok(card.deliveryStall);
  ds.tellStalls([card], { now: T0 + 40 * MIN, file, send: () => true });
  ds.note('p1', PLACED, T0 + 3 * 24 * 60 * MIN);
  const [e] = ds.endsToSay(said);
  assert.equal(e.pushed, true);
  assert.match(ds.endedLine(e), /\(3 days, 4 tries not seen to land; a stall push was sent\)\.\n$/);
  /* Control: a push before this streak began is not this stall's push. */
  ds.resetForTests();
  const said2 = new Map();
  ds.tellStalls([stalledCard('p3', { since: new Date(T0 - 60 * MIN).toISOString(), count: 3, lastWhy: 'input' })],
    { now: T0 - 20 * MIN, file: null, send: () => true });
  saidStall('p3', said2);
  ds.note('p3', PLACED, T0 + 50 * MIN);
  assert.equal(ds.endsToSay(said2)[0].pushed, false);
});

test('spanWords reads minutes, then hours, then days', () => {
  assert.equal(ds.spanWords(1 * MIN), '1 minute');
  assert.equal(ds.spanWords(119 * MIN), '119 minutes');
  assert.equal(ds.spanWords(120 * MIN), '2 hours');
  assert.equal(ds.spanWords(47 * 60 * MIN), '47 hours');
  assert.equal(ds.spanWords(16 * 24 * 60 * MIN), '16 days');
});

test('an unread end of a streak never said does not hold back the end of a said stall', () => {
  ds.resetForTests();
  const said = new Map();
  for (let i = 0; i < 2; i += 1) ds.note('u1', FAIL, T0 - 10 * MIN + i * MIN);
  ds.note('u1', PLACED, T0 - 5 * MIN);   // a short streak, never said, and no sweep asked after it
  saidStall('u1', said);
  ds.note('u1', PLACED, T0 + 50 * MIN);
  const ends = ds.endsToSay(said);
  assert.equal(ends.length, 1, 'the said stall\'s end is said');
  assert.equal(ends[0].since, new Date(T0).toISOString());
});

test('an end whose said entry is for another streak, or spent, says nothing and is dropped', () => {
  ds.resetForTests();
  const said = new Map();
  saidStall('m1', said);
  saidStall('m2', said);
  ds.note('m1', PLACED, T0 + 50 * MIN);
  ds.note('m2', PLACED, T0 + 50 * MIN);
  said.set('m1', { since: T0 + 5 * MIN, at: T0 + 40 * MIN });   // the said entry names a different streak
  said.delete('m2');   // the said entry was spent
  assert.deepEqual(ds.endsToSay(said), []);
  said.set('m1', { since: T0, at: T0 + 40 * MIN });
  said.set('m2', { since: T0, at: T0 + 40 * MIN });
  assert.deepEqual(ds.endsToSay(said), [], 'the dropped ends do not come back once the entries match again');
});

test('an agent whose card shows a stuck step is not said to have recovered', () => {
  ds.resetForTests();
  const said = new Map();
  saidStall('w1', said);
  saidStall('w2', said);
  ds.note('w1', PLACED, T0 + 50 * MIN);
  ds.note('w2', PLACED, T0 + 50 * MIN);
  const ends = ds.endsToSay(said, { stuckOf: (n) => n === 'w1' });
  assert.deepEqual(ends.map((e) => e.name), ['w2'], 'CONTROL: w2, not stuck, is said');
  assert.equal(said.has('w1'), false, 'the stuck one is spent, not said later');
});

test('pushed counts only this streak\'s own stall push, and not one taken back', () => {
  ds.resetForTests();
  const said = new Map();
  /* A stuck step's push (turn:) is not this streak's. */
  saidStall('t1', said);
  ds.tellStalls([stalledCard('t1', { since: new Date(T0).toISOString(), count: 2, lastWhy: 'turn', step: 'x' })],
    { now: T0 + 40 * MIN, file: null, send: () => true });
  ds.note('t1', PLACED, T0 + 50 * MIN);
  assert.equal(ds.endsToSay(said)[0].pushed, false);
  /* A stall push that is taken back after the streak ended does not count. */
  ds.resetForTests();
  const said2 = new Map();
  saidStall('k1', said2);
  let onResult = null;
  ds.tellStalls([stalledCard('k1', ds.stallOf('k1', { now: T0 + 40 * MIN }))],
    { now: T0 + 40 * MIN, file: null, send: (ev) => { onResult = ev.onResult; return true; } });
  ds.note('k1', PLACED, T0 + 50 * MIN);
  onResult(false);
  assert.equal(ds.endsToSay(said2)[0].pushed, false);
  /* CONTROL: the same push, not taken back, counts. */
  ds.resetForTests();
  const said3 = new Map();
  saidStall('k2', said3);
  ds.tellStalls([stalledCard('k2', ds.stallOf('k2', { now: T0 + 40 * MIN }))], { now: T0 + 40 * MIN, file: null, send: () => true });
  ds.note('k2', PLACED, T0 + 50 * MIN);
  assert.equal(ds.endsToSay(said3)[0].pushed, true);
});

/* kosmos#8021: the two real shapes of "its box holds text", and what each does to a streak. */
test('kosmos#8021: the input-held delivery verdict (busy) adds nothing; the stuck-input pass (swept) starts a streak of passes only', () => {
  ds.resetForTests();
  const held = { state: 'could_not', because: 'its input box holds text', inputHeld: true, busy: true, at: 'x', paneState: null, paneNote: null };
  for (let i = 0; i < 5; i += 1) ds.note('h1', held, T0 + i * MIN);
  assert.equal(ds.stallsToSay(['h1'], new Map(), { now: T0 + 60 * MIN }).length, 0, 'a busy input-held verdict built a stall');
  ds.note('h2', { state: 'could_not', inputHeld: true, swept: true }, T0);   // server.js's noteHeld, as written there
  assert.deepEqual([ds.failCount('h2'), ds.sweptForTests('h2')], [0, 1], 'a pass counted as a real try, or was not counted at all');
  assert.equal(ds.failCount('h1'), 0, 'the busy verdict was counted as a failure');
  // CONTROL: the fixture above is counted, so a stall test built on it can say a stall.
  for (let i = 0; i < 4; i += 1) ds.note('c1', FAIL, T0 + i * MIN);
  assert.equal(ds.stallsToSay(['c1'], new Map(), { now: T0 + 40 * MIN }).length, 1, 'the fixture is not counted');
});

test('kosmos#8021: chat.js still returns the input-held verdict with busy, and server.js notes the sweep pass with swept', () => {
  const fs = require('node:fs'); const path = require('node:path');
  const chat = fs.readFileSync(path.join(__dirname, 'chat.js'), 'utf8');
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(chat, /return \{ state: DELIVERY\.COULD_NOT, because: NOT_OURS_BECAUSE, inputHeld: true, busy: true,/, 'the input-held verdict changed shape: restate this test and the fixture');
  assert.match(server, /note\(session, \{ state: 'could_not', inputHeld: true, swept: true \}, now\)/, 'the sweep pass changed shape');
  assert.match(chat, /if \(menu\) return \{ state: DELIVERY\.COULD_NOT, because: menu, menuOpen: true, at, paneState: null, paneNote: null \}/, 'the fixture\'s real verdict changed shape');
});
