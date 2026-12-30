'use strict';
/**
 * kosmos#11999: engine/autorestart.js, the rules for when Auto-save restarts an agent after the handoff it asked for.
 * Pure: every read is a stub here; server.autorestart-11999.test.js runs the same pass on real board cards.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const ar = require('./autorestart');

const RESTARTED = 'restarted';
const OLD = { exists: true, mtimeMs: 1000 };
const NEW = { exists: true, mtimeMs: 2000 };
const card = (over = {}) => ({ sessionName: 'ada', runner: 'claude', state: 'idle', context: { percent: 92 }, ...over });

function deps(over = {}) {
  const seen = { restarts: [], fresh: 0 };
  const o = {
    pending: new Map(),
    roster: [card()],
    threshold: 85,
    snap: () => NEW,
    running: () => [],
    isIdle: (c) => c.state === 'idle',
    allowedNow: () => ({ ok: true }),
    heldByMove: () => false,
    fresh: async () => { seen.fresh += 1; return [card()]; },
    restart: async (s) => { seen.restarts.push(s); return { outcome: RESTARTED }; },
    RESTARTED,
    ...over,
  };
  return { o, seen };
}
const ask = (pending, session = 'ada', before = OLD) => ar.noteAsked(pending, session, { before, path: '/h/' + session + '.md', at: 1, fill: 90 });

test('restarts after two steady passes with the handoff written, idle and nothing running; once', async () => {
  const { o, seen } = deps();
  ask(o.pending);
  const one = await ar.passOnce(o);
  assert.deepEqual(seen.restarts, [], 'restarted on the first idle pass');
  assert.equal(one.acts[0].act, 'wait');
  const two = await ar.passOnce(o);
  assert.deepEqual(seen.restarts, ['ada']);
  assert.equal(two.acts[0].act, 'restarted');
  assert.equal(two.acts[0].path, '/h/ada.md');
  assert.equal(o.pending.has('ada'), false, 'a restarted agent is still waited on');
  await ar.passOnce(o);
  assert.deepEqual(seen.restarts, ['ada'], 'restarted twice for one handoff');
});

test('CONTROL: the same agent with the handoff unwritten is never restarted', async () => {
  const { o, seen } = deps({ snap: () => OLD });
  ask(o.pending);
  for (let i = 0; i < 4; i++) await ar.passOnce(o);
  assert.deepEqual(seen.restarts, []);
  assert.equal(o.pending.has('ada'), true, 'it stopped waiting for the handoff');
});

test('never interrupts: working, something running, or a running list it cannot read, each resets the count', async () => {
  for (const [why, over] of [
    ['working', { roster: [card({ state: 'working' })] }],
    ['a background command', { running: () => ['1 background command'] }],
    ['no reading of what runs', { running: () => null }],
    ['a reader that throws', { running: () => { throw new Error('x'); } }],
  ]) {
    const { o, seen } = deps(over);
    ask(o.pending);
    for (let i = 0; i < 4; i++) await ar.passOnce(o);
    assert.deepEqual(seen.restarts, [], why + ': restarted');
  }
});

test('a busy pass between two idle ones starts the count again', async () => {
  let state = 'idle';
  const { o, seen } = deps({ roster: null });
  ask(o.pending);
  const pass = async () => { o.roster = [card({ state })]; return ar.passOnce(o); };
  await pass();
  state = 'working'; await pass();
  state = 'idle'; await pass();
  assert.deepEqual(seen.restarts, [], 'restarted on two idle passes that were not in a row');
  await pass();
  assert.deepEqual(seen.restarts, ['ada']);
});

test('a handoff still being written (its time moved between passes) waits for one more steady pass', async () => {
  let mt = 2000;
  const { o, seen } = deps({ snap: () => ({ exists: true, mtimeMs: mt }) });
  ask(o.pending);
  await ar.passOnce(o);
  mt = 3000; await ar.passOnce(o);
  assert.deepEqual(seen.restarts, [], 'restarted while the handoff was still changing');
  await ar.passOnce(o);
  assert.deepEqual(seen.restarts, ['ada']);
});

test('the fresh reading just before the restart: busy then is left, and counted again', async () => {
  const { o, seen } = deps({ fresh: async () => [card({ state: 'working' })] });
  ask(o.pending);
  await ar.passOnce(o);
  const out = await ar.passOnce(o);
  assert.deepEqual(seen.restarts, []);
  assert.match(out.acts[0].why, /just before the restart/);
  assert.equal(o.pending.get('ada').steady, 0);
  for (const fresh of [async () => null, async () => { throw new Error('tmux'); }, async () => [], async () => [card({ context: { percent: 10 } })]]) {
    const d = deps({ fresh });
    ask(d.o.pending);
    await ar.passOnce(d.o); await ar.passOnce(d.o);
    assert.deepEqual(d.seen.restarts, [], 'restarted on a fresh reading that did not show it idle and full');
  }
});

test('stops waiting: fill under the threshold, card gone, or not a Claude agent', async () => {
  for (const [why, roster] of [['compacted', [card({ context: { percent: 30 } })]], ['removed', []], ['codex', [card({ runner: 'codex' })]]]) {
    const { o, seen } = deps({ roster });
    ask(o.pending);
    const out = await ar.passOnce(o);
    assert.equal(out.acts[0].act, 'dropped', why);
    assert.equal(o.pending.has('ada'), false, why);
    assert.deepEqual(seen.restarts, []);
  }
  const { o } = deps({ roster: [card({ context: { percent: null } })] });
  ask(o.pending);
  await ar.passOnce(o);
  assert.equal(o.pending.has('ada'), true, 'an unreadable fill dropped the wait');
});

test('quiet hours or the usage cap hold it; an account move holds it; one restart a pass', async () => {
  const q = deps({ allowedNow: () => ({ ok: false, because: 'quiet hours' }) });
  ask(q.o.pending);
  await ar.passOnce(q.o); const out = await ar.passOnce(q.o);
  assert.deepEqual(q.seen.restarts, []);
  assert.match(out.acts[0].why, /quiet hours/);
  const m = deps({ heldByMove: () => true });
  ask(m.o.pending);
  await ar.passOnce(m.o); await ar.passOnce(m.o);
  assert.deepEqual(m.seen.restarts, [], 'restarted an agent a move holds');
  const two = deps({ roster: [card(), card({ sessionName: 'bea' })], fresh: async () => [card(), card({ sessionName: 'bea' })] });
  ask(two.o.pending); ask(two.o.pending, 'bea');
  await ar.passOnce(two.o); await ar.passOnce(two.o);
  assert.deepEqual(two.seen.restarts, ['ada'], 'more than one restart in a pass');
  await ar.passOnce(two.o);
  assert.deepEqual(two.seen.restarts, ['ada', 'bea']);
});

test('a restart that does not come back RESTARTED is tried again, then given up after MAX_TRIES', async () => {
  const { o, seen } = deps({ restart: async (s) => { seen.restarts.push(s); return { outcome: 'refused', because: 'no launch job' }; } });
  ask(o.pending);
  const acts = [];
  for (let i = 0; i < 2 * ar.MAX_TRIES + 2; i++) acts.push(...(await ar.passOnce(o)).acts);
  assert.equal(seen.restarts.length, ar.MAX_TRIES);
  assert.equal(acts.filter((a) => a.act === 'gave-up').length, 1);
  assert.equal(o.pending.has('ada'), false);
  assert.match(ar.logLine(acts.find((a) => a.act === 'gave-up')), /^autorestart: ada gave-up \(no launch job\)\n$/);
});

test('noteAsked keeps the climb\'s first baseline', () => {
  const p = new Map();
  assert.equal(ask(p, 'ada', OLD), true);
  assert.equal(ask(p, 'ada', NEW), false);
  assert.deepEqual(p.get('ada').before, OLD, 'a later band\'s ask moved the baseline past a handoff already written');
  assert.equal(ar.noteAsked(p, 'bea', { path: 'x' }), false, 'an ask with no baseline was recorded');
});

test('the restarted note and log line', () => {
  assert.equal(ar.restartedNote('Splinter', 91.6, true), 'Splinter restarted with its handoff, because its memory was 92% full. Its fresh session is reading the handoff and carrying on.');
  assert.match(ar.restartedNote('', null, false), /^An agent restarted after writing its handoff, because its memory was nearly full, but Kosmos could not point/);
  assert.equal(ar.logLine({ session: 'ada', act: 'restarted', fill: 91.6 }), 'autorestart: ada restarted with its handoff at 92%\n');
  assert.equal(ar.logLine({ session: 'ada', act: 'wait', why: 'x' }), '');
  for (const s of [ar.restartedNote('A', 90, true), ar.restartedNote('A', 90, false)]) assert.equal(/\u2014|~/.test(s), false, s);
});
