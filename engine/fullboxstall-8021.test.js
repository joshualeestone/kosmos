'use strict';
require('../test-support/tmpscope');   // #4273: this file's temp dirs are removed when it exits

/**
 * kosmos#8021: a box that stays full, with messages kept behind it, is a delivery stall. Those messages never reached a
 * delivery verdict, so the streak never grew: a seat stayed full for 63 minutes on a real board with one sentence on its
 * card and nothing else. Drives the real sweep, the real queue, its real flush and the real streak, with the wiring
 * server.js uses (the last test pins the two together).
 *
 *   node --test engine/fullboxstall-8021.test.js
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aw-8021-')));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_LAUNCH = require('node:path').join(process.env.AGENT_WORKFORCE_DATA, 'launch-jobs');   // kosmos#10167: never this computer's real launch jobs
fs.mkdirSync(process.env.AGENT_WORKFORCE_DATA, { recursive: true });

const test = require('node:test');
const assert = require('node:assert/strict');
const stuckinput = require('./stuckinput');
const limitqueue = require('./limitqueue');
const ds = require('./deliverystreak');
const fleet = require('../test-support/fleet');

test.after(() => fleet.restore());

const MIN = 60 * 1000;
const T0 = Date.parse('2026-11-05T07:00:00.000Z');
const ISO = new Date(T0).toISOString();
const DELIVERY = { PLACED: 'placed', UNCONFIRMED: 'unconfirmed' };

const wiring = {
  heldBehind: (session) => limitqueue.heldForAgent(session),
  noteHeld: (session, now) => ds.note(session, { state: 'could_not', inputHeld: true, swept: true }, now),
  takeBack: (session, drained) => ds.takeBack(session, { drained }),
};
function sweep(card, clock, recover = async () => ({ outcome: 'left', because: 'Enter did not send it' })) {
  return stuckinput.makeTick({
    allowed: () => true, roster: () => [card], recover, stuckMs: 10 * MIN, log: () => {}, now: () => clock.at, ...wiring,
  });
}
const cardFor = (s) => ({ ...fleet.install([fleet.agent(s, { state: 'idle' })]).card(s), state: 'idle', runner: 'claude', unsentInput: { since: ISO } });
const keep = (s, id) => limitqueue.addOrWhy(s, { id, from: 'x', envelope: 'hello', at: ISO, reset: ISO, key: id, input: true });
const said = (s, at, map = new Map()) => ds.stallsToSay([s], map, { now: at });
async function run(tick, clock, from, to) {
  for (clock.at = from; clock.at <= to; clock.at += MIN) await tick();
  clock.at = to;
}
const flushWith = (card, clock, state) => limitqueue.flush([card], {
  deliver: async (n) => { const v = { state }; ds.note(n, v, clock.at); return v; },
  isReleased: () => true, resolveCard: () => card, DELIVERY, now: clock.at,
});

test('kosmos#8021: a full box with a message kept behind it is said as a stall, naming the box and claiming no tries', async () => {
  const s = 's-held'; const clock = { at: T0 + 11 * MIN };
  assert.equal(keep(s, 'm1'), '', 'CONTROL: the queue took the message');
  const tick = sweep(cardFor(s), clock);
  await run(tick, clock, T0 + 11 * MIN, T0 + 30 * MIN);
  assert.deepEqual(said(s, clock.at), [], 'not said before the stall threshold');
  await run(tick, clock, T0 + 31 * MIN, T0 + 42 * MIN);
  const out = said(s, clock.at);
  assert.equal(out.length, 1, 'said once it has stood for the threshold');
  const line = ds.stallLine(out[0]);
  assert.match(line, /delivery-stall: no message has been seen to reach s-held/);
  assert.match(line, /input box holds text/, 'the reason is the box');
  assert.doesNotMatch(line, /tries/, 'nothing was tried');
  assert.equal(ds.failCount(s), 0, 'a sender counting failures is not told of tries that never were');
});

test('kosmos#8021: a full box with nothing kept behind it says nothing: no message was refused', async () => {
  const s = 's-empty'; const clock = { at: T0 };
  await run(sweep(cardFor(s), clock), clock, T0 + 11 * MIN, T0 + 45 * MIN);
  assert.deepEqual(said(s, clock.at), []);
  assert.equal(ds.sweptForTests(s), 0);
});

test('kosmos#8021: a message first kept for a limit counts: the box is what stops it now', async () => {
  const s = 's-limit'; const clock = { at: T0 };
  assert.equal(limitqueue.addOrWhy(s, { id: 'm2', from: 'x', envelope: 'hello', at: ISO, reset: ISO, key: 'm2' }), '');
  await run(sweep(cardFor(s), clock), clock, T0 + 11 * MIN, T0 + 45 * MIN);
  assert.equal(said(s, clock.at).length, 1);
});

test('kosmos#8021: once the box reads empty, a stall of passes stops, and nothing claims text that is gone', async () => {
  const s = 's-boxclear'; const clock = { at: T0 }; const card = cardFor(s);
  keep(s, 'm12');
  const tick = sweep(card, clock);
  await run(tick, clock, T0 + 11 * MIN, T0 + 45 * MIN);
  assert.ok(ds.sweptForTests(s) >= 3, 'CONTROL: the sweep had counted');
  delete card.unsentInput;
  clock.at += MIN; await tick();
  assert.equal(ds.sweptForTests(s), 0, 'taken back');
  assert.equal(limitqueue.list(s).length, 1, 'CONTROL: the message still waits');
  assert.deepEqual(said(s, clock.at), [], 'not a stall any more');
});

test('kosmos#8021: a stall already said, its box now empty, still says it ended when the message lands', async () => {
  const s = 's-saidclear'; const clock = { at: T0 }; const card = cardFor(s);
  keep(s, 'm13');
  const tick = sweep(card, clock);
  await run(tick, clock, T0 + 11 * MIN, T0 + 45 * MIN);
  const map = new Map();
  assert.equal(said(s, clock.at, map).length, 1, 'CONTROL: said');
  delete card.unsentInput;
  clock.at += MIN; await tick();
  assert.deepEqual(ds.stallsToSay([s], map, { now: clock.at }), [], 'not said again');
  await flushWith(card, clock, 'placed');
  const ends = ds.endsToSay(map, { now: clock.at + MIN });
  assert.equal(ends.length, 1, 'its end is said');
});

test('kosmos#8021: a said stall whose messages then drain with no line landing leaves nothing behind', async () => {
  const s = 's-saiddrain'; const clock = { at: T0 }; const card = cardFor(s);
  keep(s, 'm14');
  const tick = sweep(card, clock);
  await run(tick, clock, T0 + 11 * MIN, T0 + 45 * MIN);
  assert.equal(said(s, clock.at).length, 1, 'CONTROL: said');
  delete card.unsentInput;
  clock.at += MIN; await tick();
  limitqueue.remove(s, 'm14');
  clock.at += MIN; await tick();
  // Three, so the count is no reason to stay quiet: only the start can be, and a kept streak would still have the old one.
  const later = clock.at + 60 * MIN;
  for (let i = 0; i < 3; i += 1) ds.note(s, { state: 'could_not', because: 'x' }, later + i * 20 * MIN);
  const st = ds.stallOf(s, { now: later + 40 * MIN });
  assert.ok(st, 'CONTROL: those refusals are a stall of their own');
  assert.equal(st.since, new Date(later).toISOString(), 'dated from them, not from the old stall');
});

test('kosmos#8021: one empty read of the roster does not lose the passes the sweep has to take back', async () => {
  const s = 's-emptyread'; const clock = { at: T0 }; const card = cardFor(s);
  keep(s, 'm15');
  let roster = [card];
  const tick = stuckinput.makeTick({
    allowed: () => true, roster: () => roster, recover: async () => ({ outcome: 'left', because: 'x' }), stuckMs: 10 * MIN, log: () => {}, now: () => clock.at, ...wiring,
  });
  await run(tick, clock, T0 + 11 * MIN, T0 + 15 * MIN);
  assert.ok(ds.sweptForTests(s) >= 3, 'CONTROL: the sweep had counted');
  roster = [];
  clock.at += MIN; await tick();
  roster = [card];
  limitqueue.remove(s, 'm15');
  clock.at += MIN; await tick();
  assert.equal(ds.sweptForTests(s), 0);
});

test('kosmos#8021: one real try alongside the sweep\'s passes reads as one try', () => {
  assert.match(ds.stallLine({ name: 'x', since: ISO, count: 1, words: 'w' }), /\(1 try\)/);
  assert.match(ds.endedLine({ name: 'x', since: ISO, endedAt: ISO, count: 1, ms: MIN }), /, 1 try not seen to land/);
  assert.match(ds.stallLine({ name: 'x', since: ISO, count: 4, words: 'w' }), /\(4 tries\)/);
});

test('kosmos#8021: a box the sweep gave up on still counts', async () => {
  const s = 's-gaveup'; const clock = { at: T0 };
  keep(s, 'm3');
  await run(sweep(cardFor(s), clock, async () => ({ outcome: 'drafted-not-cleared', because: 'keys rebound' })), clock, T0 + 11 * MIN, T0 + 15 * MIN);
  assert.ok(ds.sweptForTests(s) >= 5, 'each pass counted, past the give-up: ' + ds.sweptForTests(s));
});

test('kosmos#8021: through the real flush, a kept message that lands ends a said stall, and says so', async () => {
  const s = 's-ends'; const clock = { at: T0 }; const card = cardFor(s);
  keep(s, 'm4');
  const tick = sweep(card, clock);
  await run(tick, clock, T0 + 11 * MIN, T0 + 45 * MIN);
  const map = new Map();
  assert.equal(said(s, clock.at, map).length, 1, 'CONTROL: it was said');
  await flushWith(card, clock, 'placed');
  assert.equal(limitqueue.list(s).length, 0, 'CONTROL: the flush took it out of the queue');
  const ends = ds.endsToSay(map, { now: clock.at + MIN });
  assert.equal(ends.length, 1, 'said to have ended');
  const line = ds.endedLine(ends[0]);
  assert.match(line, /delivery-stall-ended: .*s-ends/);
  assert.doesNotMatch(line, /tries/, 'none were tried');
});

test('kosmos#8021: through the real flush, a line typed and not seen to land keeps the stall: it is a real failure', async () => {
  const s = 's-unconf'; const clock = { at: T0 }; const card = cardFor(s);
  keep(s, 'm5');
  const tick = sweep(card, clock);
  await run(tick, clock, T0 + 11 * MIN, T0 + 45 * MIN);
  await flushWith(card, clock, 'unconfirmed');
  assert.equal(limitqueue.list(s).length, 0, 'CONTROL: the flush took it out of the queue');
  clock.at += MIN; await tick();
  assert.equal(ds.failCount(s), 1, 'the typed line is still counted');
  assert.equal(ds.sweptForTests(s), 0, 'the sweep took back its own passes');
});

test('kosmos#8021: taking back removes only the sweep\'s part: a stall of real failures stays, with its own start', async () => {
  const s = 's-real'; const clock = { at: T0 };
  const real = T0 - 3 * 24 * 60 * MIN;
  for (let i = 0; i < 50; i += 1) ds.note(s, { state: 'unconfirmed' }, real + i * MIN);
  ds.note(s, { state: 'unconfirmed' }, T0 + 10 * MIN);   // still failing, so still fresh on its own
  keep(s, 'm6');
  const tick = sweep(cardFor(s), clock);
  await run(tick, clock, T0 + 11 * MIN, T0 + 15 * MIN);
  assert.ok(ds.sweptForTests(s) >= 3, 'CONTROL: the sweep had counted');
  limitqueue.remove(s, 'm6');   // what the flush does to an entry past its age
  clock.at += MIN; await tick();
  assert.equal(ds.sweptForTests(s), 0);
  assert.equal(ds.failCount(s), 51, 'all 51 real failures stay');
  const out = said(s, clock.at);
  assert.equal(out.length, 1, 'still a stall');
  assert.equal(out[0].since, new Date(real).toISOString(), 'dated from its first real failure');
});

test('kosmos#8021: a streak the sweep began goes with its messages, so its start cannot date a later failure', async () => {
  const s = 's-dropped'; const clock = { at: T0 };
  keep(s, 'm7');
  const tick = sweep(cardFor(s), clock);
  await run(tick, clock, T0 + 11 * MIN, T0 + 15 * MIN);
  assert.ok(ds.sweptForTests(s) >= 3, 'CONTROL: the sweep had counted');
  limitqueue.remove(s, 'm7');
  clock.at += MIN; await tick();
  assert.equal(ds.sweptForTests(s), 0);
  ds.note(s, { state: 'could_not', because: 'x' }, clock.at + 60 * MIN);
  assert.deepEqual(said(s, clock.at + 60 * MIN), [], 'one later refusal is not a stall dated from the old start');
});

test('kosmos#8021: a real failure inside a sweep-begun streak dates it from that failure when the sweep takes its part back', async () => {
  const s = 's-mixed'; const clock = { at: T0 };
  keep(s, 'm8');
  const tick = sweep(cardFor(s), clock);
  await run(tick, clock, T0 + 11 * MIN, T0 + 15 * MIN);
  const failed = T0 + 15 * MIN + 1000;
  ds.note(s, { state: 'unconfirmed' }, failed);
  for (let i = 0; i < 3; i += 1) ds.note(s, { state: 'unconfirmed' }, failed + 40 * MIN + i);
  limitqueue.remove(s, 'm8');
  clock.at += MIN; await tick();
  const out = said(s, failed + 41 * MIN);
  assert.equal(out.length, 1);
  assert.equal(out[0].since, new Date(failed).toISOString());
});

test('kosmos#8021: a stall already said keeps its date when the sweep takes back, so its end is still said', async () => {
  const s = 's-saidmixed'; const clock = { at: T0 };
  keep(s, 'm11');
  const tick = sweep(cardFor(s), clock);
  await run(tick, clock, T0 + 11 * MIN, T0 + 45 * MIN);
  const map = new Map();
  const first = said(s, clock.at, map);
  assert.equal(first.length, 1, 'CONTROL: said, from the sweep alone');
  ds.note(s, { state: 'unconfirmed' }, clock.at + 1000);
  limitqueue.remove(s, 'm11');
  clock.at += MIN; await tick();
  assert.equal(ds.failCount(s), 1, 'CONTROL: the real failure stays');
  assert.deepEqual(said(s, clock.at, map), [], 'not said a second time as a new stall');
  ds.note(s, { state: 'placed' }, clock.at);
  const ends = ds.endsToSay(map, { now: clock.at + MIN });
  assert.equal(ends.length, 1, 'its end is said');
  assert.equal(ends[0].since, first[0].since, 'under the date it was said with');
});

test('kosmos#8021: old failures plus a box full for a minute do not page anyone', async () => {
  const s = 's-falsepage'; const clock = { at: T0 };
  ds.note(s, { state: 'unconfirmed' }, T0 - 5 * 60 * MIN);
  ds.note(s, { state: 'unconfirmed' }, T0 - 5 * 60 * MIN + 1000);
  keep(s, 'm16');
  await run(sweep(cardFor(s), clock), clock, T0 + 11 * MIN, T0 + 12 * MIN);
  assert.ok(ds.sweptForTests(s) >= 1, 'CONTROL: the sweep had counted');
  assert.deepEqual(said(s, clock.at), [], 'old failures and a passing full box do not add up');
  assert.equal(ds.stallOf(s, { now: clock.at }), null);
});

test('kosmos#8021: a pass does not refresh real failures that have gone quiet', async () => {
  const s = 's-stale'; const clock = { at: T0 };
  for (let i = 0; i < 3; i += 1) ds.note(s, { state: 'unconfirmed' }, T0 - 5 * 60 * MIN + i);
  assert.equal(ds.stallOf(s, { now: T0 }), null, 'CONTROL: quiet, on purpose');
  keep(s, 'm17');
  const tick = sweep(cardFor(s), clock);
  await run(tick, clock, T0 + 11 * MIN, T0 + 15 * MIN);
  assert.equal(ds.stallOf(s, { now: clock.at }), null, 'five minutes of a full box wakes nothing');
  limitqueue.remove(s, 'm17');
  clock.at += MIN; await tick();
  assert.equal(ds.stallOf(s, { now: clock.at }), null, 'and nothing is left on the card');
});

test('kosmos#8021: a box that fills again starts its own thirty minutes', async () => {
  const s = 's-refill'; const clock = { at: T0 }; const card = cardFor(s);
  keep(s, 'm18');
  const tick = sweep(card, clock);
  await run(tick, clock, T0 + 11 * MIN, T0 + 45 * MIN);
  assert.ok(ds.stallOf(s, { now: clock.at }), 'CONTROL: a stall');
  assert.equal(said(s, clock.at).length, 1, 'CONTROL: said');
  delete card.unsentInput;
  clock.at += MIN; await tick();
  assert.equal(ds.stallOf(s, { now: clock.at }), null, 'gone with the box');
  card.unsentInput = { since: new Date(clock.at).toISOString() };
  await run(tick, clock, clock.at + 11 * MIN, clock.at + 15 * MIN);
  assert.equal(ds.stallOf(s, { now: clock.at }), null, 'five minutes into the new one is not a stall');
  await run(tick, clock, clock.at + MIN, clock.at + 35 * MIN);
  assert.ok(ds.stallOf(s, { now: clock.at }), 'thirty minutes into it is');
});

test('kosmos#8021: failures after a said stall of passes wait out their own thirty minutes', async () => {
  const s = 's-after'; const clock = { at: T0 }; const card = cardFor(s);
  keep(s, 'm19');
  const tick = sweep(card, clock);
  await run(tick, clock, T0 + 11 * MIN, T0 + 45 * MIN);
  assert.equal(said(s, clock.at).length, 1, 'CONTROL: said');
  delete card.unsentInput;
  clock.at += MIN; await tick();
  const at = clock.at;
  for (let i = 0; i < 3; i += 1) ds.note(s, { state: 'unconfirmed' }, at + i);
  assert.equal(ds.stallOf(s, { now: at + 10 }), null, 'three failures a moment old are not yet a stall');
  ds.note(s, { state: 'unconfirmed' }, at + 31 * MIN);
  assert.ok(ds.stallOf(s, { now: at + 31 * MIN }), 'thirty minutes on they are');
});

test('kosmos#8021: a sweep pass does not rename what real failures began', async () => {
  const s = 's-why'; const clock = { at: T0 };
  ds.note(s, { state: 'could_not', held: true, heldBy: 'limit', heldFor: 'signin' }, T0);
  keep(s, 'm9');
  ds.note(s, { state: 'could_not', held: true, heldBy: 'limit', heldFor: 'signin' }, T0 + MIN);
  ds.note(s, { state: 'could_not', held: true, heldBy: 'limit', heldFor: 'signin' }, T0 + 2 * MIN);
  const tick = sweep(cardFor(s), clock);
  await run(tick, clock, T0 + 11 * MIN, T0 + 45 * MIN);
  const out = said(s, clock.at);
  assert.equal(out.length, 1);
  assert.doesNotMatch(out[0].words, /input box/, 'its own reason stands: ' + out[0].words);
});

test('kosmos#8021: a queue file that cannot be read this minute takes nothing back', async () => {
  const s = 's-corrupt'; const clock = { at: T0 };
  keep(s, 'm10');
  const dir = path.join(require('./store').ROOT, 'limitqueue');
  const file = fs.readdirSync(dir).map((f) => path.join(dir, f)).find((f) => fs.readFileSync(f, 'utf8').includes('m10'));
  assert.ok(file, 'CONTROL: found the queue file');
  const tick = sweep(cardFor(s), clock);
  await run(tick, clock, T0 + 11 * MIN, T0 + 15 * MIN);
  const n = ds.sweptForTests(s);
  assert.ok(n >= 3, 'CONTROL: the sweep had counted');
  const good = fs.readFileSync(file, 'utf8');
  fs.writeFileSync(file, '{ not json');
  clock.at += MIN; await tick();
  assert.ok(ds.sweptForTests(s) >= n, 'not taken back');
  fs.writeFileSync(file, good);
  assert.equal(limitqueue.list(s).length, 1, 'CONTROL: the message was still kept');
});

test('kosmos#8021: server.js wires the sweep with the same words as this test', () => {
  const text = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const at = text.indexOf("require('./engine/stuckinput').makeTick(");
  assert.ok(at > 0, 'the sweep is not wired');
  const block = text.slice(at, text.indexOf('stuckInputSweep.unref()', at));
  assert.match(block, /heldBehind: \(session\) => require\('\.\/engine\/limitqueue'\)\.heldForAgent\(session\)/);
  assert.match(block, /noteHeld: \(session, now\) => require\('\.\/engine\/deliverystreak'\)\.note\(session, \{ state: 'could_not', inputHeld: true, swept: true \}, now\)/);
  assert.match(block, /takeBack: \(session, drained\) => require\('\.\/engine\/deliverystreak'\)\.takeBack\(session, \{ drained \}\)/);
});
