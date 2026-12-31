'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-autorestart-engine-11999-')));
const mk = (n) => { const d = path.join(SANDBOX, n); fs.mkdirSync(d, { recursive: true }); return d; };
process.env.AGENT_WORKFORCE_HOME = mk('home');
process.env.AGENT_WORKFORCE_DATA = mk('data');
process.env.AGENT_WORKFORCE_WORKERS = mk('workers');
process.env.AGENT_WORKFORCE_PROJECTS = mk('projects');
process.env.AGENT_WORKFORCE_LAUNCH = mk('launch');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, '..', 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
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
/* Real cards from the status engine (fixture-discipline: no hand-built card), with the fields each test sets on top. */
const fleet = require('../test-support/fleet');
const BASE = (() => {
  const b = fleet.install([fleet.agent('ada', { state: 'idle' }), fleet.agent('bea', { state: 'idle' })]);
  try { return { ada: { ...b.card('ada') }, bea: { ...b.card('bea') } }; } finally { b.restore(); }
})();
const A = BASE.ada.sessionName;
const B = BASE.bea.sessionName;
const card = (over = {}, who = 'ada') => ({ ...BASE[who], runner: 'claude', state: 'idle', context: { percent: 92 }, ...over });

function deps(over = {}) {
  const seen = { restarts: [], fresh: 0 };
  let t = 0;
  const o = {
    now: () => (t += 60 * 1000),   // one pass a minute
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
    boxEmpty: () => true,
    RESTARTED,
    PARTIAL: 'partial',
    ...over,
  };
  return { o, seen };
}
const ask = (pending, session = A, before = OLD) => ar.noteAsked(pending, session, { before, path: '/h/' + session + '.md', at: 1, fill: 90 });

test('restarts after two steady passes with the handoff written, idle and nothing running; once', async () => {
  const { o, seen } = deps();
  ask(o.pending);
  const one = await ar.passOnce(o);
  assert.deepEqual(seen.restarts, [], 'restarted on the first idle pass');
  assert.equal(one.acts[0].act, 'wait');
  const two = await ar.passOnce(o);
  assert.deepEqual(seen.restarts, [A]);
  assert.equal(two.acts[0].act, 'restarted');
  assert.equal(two.acts[0].path, '/h/' + A + '.md');
  assert.equal(o.pending.has(A), false, 'a restarted agent is still waited on');
  await ar.passOnce(o);
  assert.deepEqual(seen.restarts, [A], 'restarted twice for one handoff');
});

test('CONTROL: the same agent with the handoff unwritten is never restarted', async () => {
  const { o, seen } = deps({ snap: () => OLD });
  ask(o.pending);
  for (let i = 0; i < 4; i++) await ar.passOnce(o);
  assert.deepEqual(seen.restarts, []);
  assert.equal(o.pending.has(A), true, 'it stopped waiting for the handoff');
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

test('a command that ends between two minutes is counted from its end: two quiet passes, not one', async () => {
  /* Only the per-minute running check can stop this restart: the fresh reading just before it shows nothing running. */
  let bg = true;
  const { o, seen } = deps({ running: () => (bg ? ['1 background command'] : []) });
  ask(o.pending);
  await ar.passOnce(o);
  bg = false;
  await ar.passOnce(o);
  assert.deepEqual(seen.restarts, [], 'restarted one quiet minute after a background command');
  await ar.passOnce(o);
  assert.deepEqual(seen.restarts, [A]);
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
  assert.deepEqual(seen.restarts, [A]);
});

test('a handoff still being written (its time moved between passes) waits for one more steady pass', async () => {
  let mt = 2000;
  const { o, seen } = deps({ snap: () => ({ exists: true, mtimeMs: mt }) });
  ask(o.pending);
  await ar.passOnce(o);
  mt = 3000; await ar.passOnce(o);
  assert.deepEqual(seen.restarts, [], 'restarted while the handoff was still changing');
  await ar.passOnce(o);
  assert.deepEqual(seen.restarts, [A]);
});

test('the fresh reading just before the restart: busy then is left, and counted again', async () => {
  const { o, seen } = deps({ fresh: async () => [card({ state: 'working' })] });
  ask(o.pending);
  await ar.passOnce(o);
  const out = await ar.passOnce(o);
  assert.deepEqual(seen.restarts, []);
  assert.match(out.acts[0].why, /just before the restart/);
  assert.equal(o.pending.get(A).steady, 0);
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
    assert.equal(o.pending.has(A), false, why);
    assert.deepEqual(seen.restarts, []);
  }
  const { o } = deps({ roster: [card({ context: { percent: null } })] });
  ask(o.pending);
  await ar.passOnce(o);
  assert.equal(o.pending.has(A), true, 'an unreadable fill dropped the wait');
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
  const two = deps({ roster: [card(), card({}, 'bea')], fresh: async () => [card(), card({}, 'bea')] });
  ask(two.o.pending); ask(two.o.pending, B);
  await ar.passOnce(two.o); await ar.passOnce(two.o);
  assert.deepEqual(two.seen.restarts, [A], 'more than one restart in a pass');
  await ar.passOnce(two.o);
  assert.deepEqual(two.seen.restarts, [A, B]);
});

test('a restart that does not come back RESTARTED is tried again, then given up after MAX_TRIES', async () => {
  const { o, seen } = deps({ restart: async (s) => { seen.restarts.push(s); return { outcome: 'refused', because: 'no launch job' }; } });
  ask(o.pending);
  const acts = [];
  for (let i = 0; i < 2 * ar.MAX_TRIES + 2; i++) acts.push(...(await ar.passOnce(o)).acts);
  assert.equal(seen.restarts.length, ar.MAX_TRIES);
  assert.equal(acts.filter((a) => a.act === 'gave-up').length, 1);
  assert.equal(o.pending.has(A), false);
  assert.equal(ar.logLine(acts.find((a) => a.act === 'gave-up')), 'autorestart: ' + A + ' gave-up (no launch job)\n');
});

test('noteAsked keeps the climb\'s first baseline', () => {
  const p = new Map();
  assert.equal(ask(p, A, OLD), true);
  assert.equal(ask(p, A, NEW), false);
  assert.deepEqual(p.get(A).before, OLD, 'a later band\'s ask moved the baseline past a handoff already written');
  assert.equal(ar.noteAsked(p, B, { path: 'x' }), false, 'an ask with no baseline was recorded');
});

test('kosmos#12016: only a missed pointer is told; the log line still records every restart', () => {
  assert.equal(ar.pointerMissedNote('Splinter'), 'Kosmos restarted Splinter after its Auto-save handoff, but could not point its fresh session at the handoff. Ask it to read its handoff before it carries on.');
  assert.match(ar.pointerMissedNote(''), /^Kosmos restarted an agent after/);
  assert.equal(ar.restartedNote, undefined, 'a line for a restart that went right is back');
  assert.equal(ar.logLine({ session: 'ada', act: 'restarted', fill: 91.6 }), 'autorestart: ada restarted with its handoff at 92%\n');
  assert.equal(ar.logLine({ session: 'ada', act: 'wait', why: 'x' }), '');
  assert.equal(/\u2014|~|nearly full/.test(ar.pointerMissedNote('A')), false);
});

test('words unsent in its box hold the restart, on the card each minute and on the live box just before it', async () => {
  const u = deps({ roster: [card({ unsentInput: true })] });
  ask(u.o.pending);
  for (let i = 0; i < 4; i++) await ar.passOnce(u.o);
  assert.deepEqual(u.seen.restarts, [], 'restarted with words unsent on its card');
  assert.equal(u.o.pending.has(A), true, 'stopped waiting for an empty box');
  const b = deps({ boxEmpty: () => false });
  ask(b.o.pending);
  await ar.passOnce(b.o);
  const out = await ar.passOnce(b.o);
  assert.deepEqual(b.seen.restarts, [], 'restarted with text in the live box');
  assert.match(out.acts[0].why, /held text in its box/);
  for (const boxEmpty of [() => { throw new Error('tmux'); }, () => null, undefined]) {
    const d = deps({ boxEmpty });
    ask(d.o.pending);
    await ar.passOnce(d.o); await ar.passOnce(d.o);
    assert.deepEqual(d.seen.restarts, [], 'restarted on a box that could not be read');
  }
  const f = deps({ fresh: async () => [card({ unsentInput: true })] });
  ask(f.o.pending);
  await ar.passOnce(f.o); await ar.passOnce(f.o);
  assert.deepEqual(f.seen.restarts, [], 'restarted when the fresh card showed words unsent');
});

test('a changed session start drops the wait: that session is not restarted for the old one\'s handoff', async () => {
  let start = 100;
  const { o, seen } = deps({ startOf: async () => start });
  ask(o.pending);
  await ar.passOnce(o);
  assert.equal(o.pending.get(A).start, 100, 'the first pass did not record the start');
  start = 200;
  const out = await ar.passOnce(o);
  assert.equal(out.acts[0].act, 'dropped');
  assert.match(out.acts[0].why, /restarted another way/);
  assert.equal(o.pending.has(A), false);
  assert.deepEqual(seen.restarts, []);
  /* CONTROL: an unreadable start (null, or a reader that throws) is not a change. */
  for (const startOf of [async () => null, async () => { throw new Error('x'); }]) {
    const d = deps({ startOf });
    ask(d.o.pending);
    await ar.passOnce(d.o); await ar.passOnce(d.o);
    assert.deepEqual(d.seen.restarts, [A], 'an unreadable start stopped the restart');
  }
});

test('PARTIAL: maybe restarted, the wait dropped, never tried again', async () => {
  const { o, seen } = deps({ restart: async (s) => { seen.restarts.push(s); return { outcome: 'partial', because: 'the start did not confirm' }; } });
  ask(o.pending);
  await ar.passOnce(o);
  const out = await ar.passOnce(o);
  assert.equal(out.acts[0].act, 'maybe-restarted');
  assert.equal(out.acts[0].path, '/h/' + A + '.md');
  assert.equal(o.pending.has(A), false);
  for (let i = 0; i < 4; i++) await ar.passOnce(o);
  assert.deepEqual(seen.restarts, [A], 'a maybe was restarted again');
  assert.equal(ar.logLine(out.acts[0]), 'autorestart: ' + A + ' maybe-restarted (the start did not confirm)\n');
});

test('an account move that takes it during the fresh reading holds it', async () => {
  let afterFresh = false;
  const { o, seen } = deps({
    heldByMove: () => afterFresh,
    fresh: async () => { afterFresh = true; return [card()]; },
  });
  ask(o.pending);
  await ar.passOnce(o);
  const out = await ar.passOnce(o);
  assert.deepEqual(seen.restarts, [], 'restarted an agent a move took during the fresh reading');
  assert.match(out.acts[0].why, /account move took it just before the restart/);
  assert.equal(o.pending.get(A).steady, 0);
});

test('the gave-up and maybe lines: plain words, no em dash or tilde, the path only when known', () => {
  assert.match(ar.carryOnLine(), /^Kosmos could not restart you after your handoff, so carry on/);
  const g = ar.gaveUpNote('Splinter', 'no launch job.');
  assert.match(g, /^Kosmos could not restart Splinter after it wrote its handoff \(no launch job\)\. /);
  assert.match(g, /Write a handoff, then restart/);
  assert.match(ar.gaveUpNote('', ''), /^Kosmos could not restart An agent after it wrote its handoff\. /);
  assert.equal(ar.gaveUpNote('A', 'x'.repeat(500)).includes('x'.repeat(201)), false, 'the reason was not cut at 200');
  assert.match(ar.maybeRestartedLine('/h/a.md'), /read your handoff at \/h\/a\.md first/);
  assert.equal(/read your handoff/.test(ar.maybeRestartedLine('')), false, 'a path-less line named a handoff path');
  for (const s of [ar.carryOnLine(), g, ar.maybeRestartedLine('/h/a.md')]) assert.equal(/\u2014|~/.test(s), false, s);
});

test('a card missing from a read that could not account for every pane waits; a complete read drops it', async () => {
  const roster = [];
  roster.complete = false;
  const part = deps({ roster });
  ask(part.o.pending);
  const out = await ar.passOnce(part.o);
  assert.equal(out.acts[0].act, 'wait', 'a partial read dropped the wait');
  assert.equal(part.o.pending.has(A), true);
  const full = [];
  full.complete = true;
  const c = deps({ roster: full });
  ask(c.o.pending);
  assert.equal((await ar.passOnce(c.o)).acts[0].act, 'dropped');
});

test('two passes seconds apart count as one steady pass, not two', async () => {
  let t = 0;
  const { o, seen } = deps({ now: () => t });
  ask(o.pending);
  t = 60000; await ar.passOnce(o);
  t = 65000; await ar.passOnce(o);
  assert.deepEqual(seen.restarts, [], 'restarted on two passes five seconds apart');
  t = 60000 + ar.MIN_GAP_MS; await ar.passOnce(o);
  assert.deepEqual(seen.restarts, [A]);
});

test('a restart that says it can never start the agent gives up at once', async () => {
  const { o, seen } = deps({ restart: async (s) => { seen.restarts.push(s); return { outcome: 'refused', because: 'not started by Kosmos', cannotStart: true }; } });
  ask(o.pending);
  const acts = [];
  for (let i = 0; i < 6; i++) acts.push(...(await ar.passOnce(o)).acts);
  assert.deepEqual(seen.restarts, [A]);
  const g = acts.find((a) => a.act === 'gave-up');
  assert.equal(g && g.cannotStart, true);
  assert.equal(o.pending.has(A), false);
});

test('the gave-up note leaves out the restart dialog when the restart cannot start it; the maybe note to the person', () => {
  assert.equal(ar.gaveUpNote('Ada', 'not started by Kosmos', true), 'Kosmos could not restart Ada after it wrote its handoff (not started by Kosmos).');
  assert.match(ar.gaveUpNote('Ada', 'x', false), /press Restart under Fresh start/);
  const m = ar.maybeRestartedNote('Ada');
  assert.match(m, /^Kosmos tried to restart Ada after it wrote its handoff, but could not confirm the restart finished\. /);
  assert.match(ar.maybeRestartedNote(''), /^Kosmos tried to restart An agent /);
  assert.equal(/\u2014|~/.test(m), false, m);
});

test('review 4: a PARTIAL that cannot start it again keeps the restart dialog out of the person\'s note', async () => {
  assert.equal(ar.maybeRestartedNote('Ada', true), 'Kosmos tried to restart Ada after it wrote its handoff, but could not confirm the restart finished.');
  assert.match(ar.maybeRestartedNote('Ada', false), /press Restart under Fresh start/);
  const { o } = deps({ restart: async () => ({ outcome: 'partial', because: 'x', cannotStart: true }) });
  ask(o.pending);
  await ar.passOnce(o);
  const out = await ar.passOnce(o);
  assert.equal(out.acts[0].cannotStart, true);
});

test('review 4: a pass it is missing from breaks the steady count', async () => {
  const { o, seen } = deps();
  ask(o.pending);
  await ar.passOnce(o);
  const part = [];
  part.complete = false;
  o.roster = part;
  await ar.passOnce(o);
  o.roster = [card()];
  await ar.passOnce(o);
  assert.deepEqual(seen.restarts, [], 'two idle passes with a missing one between counted as in a row');
  await ar.passOnce(o);
  assert.deepEqual(seen.restarts, [A]);
});

test('review 5: a later band\'s ask starts the steady count again', async () => {
  const { o, seen } = deps();
  ask(o.pending);
  await ar.passOnce(o);
  assert.equal(o.pending.get(A).steady, 1);
  ar.noteAsked(o.pending, A, { before: NEW, path: '/h/x.md', at: 2, fill: 96 });
  assert.equal(o.pending.get(A).steady, 0, 'a band prompt kept the count from before it');
  await ar.passOnce(o);
  assert.deepEqual(seen.restarts, [], 'restarted on the pass right after a band prompt');
  await ar.passOnce(o);
  assert.deepEqual(seen.restarts, [A]);
});

test('review 5: switched off or no longer ours since the ask drops the wait', async () => {
  for (const over of [{ swarm: { active: false } }, { isNamedOurs: false }]) {
    const { o, seen } = deps({ roster: [card(over)] });
    ask(o.pending);
    const out = await ar.passOnce(o);
    assert.equal(out.acts[0].act, 'dropped', JSON.stringify(over));
    assert.deepEqual(seen.restarts, []);
  }
  assert.equal(BASE.ada.isNamedOurs, true, 'fixture: the fleet card is not ours');
});

test('review 6: a session started after the ask (restarted another way before the first pass) drops the wait', async () => {
  const { o, seen } = deps({ startOf: async () => 5000 });
  ar.noteAsked(o.pending, A, { before: OLD, path: '/h/a.md', at: 1000, fill: 90 });
  const out = await ar.passOnce(o);
  assert.equal(out.acts[0].act, 'dropped');
  assert.deepEqual(seen.restarts, []);
  /* CONTROL: a session up before the ask (or within the second of slack) is the baseline. */
  for (const start of [500, 1900]) {
    const d = deps({ startOf: async () => start });
    ar.noteAsked(d.o.pending, A, { before: OLD, path: '/h/a.md', at: 1000, fill: 90 });
    await ar.passOnce(d.o); await ar.passOnce(d.o);
    assert.deepEqual(d.seen.restarts, [A], 'start ' + start + ' dropped a session that was up at the ask');
  }
});

test('review 6: a wait is logged when its reason changes, not every pass', async () => {
  const { o } = deps({ snap: () => OLD });
  ask(o.pending);
  const lines = [];
  for (let i = 0; i < 3; i++) for (const a of (await ar.passOnce(o)).acts) lines.push(ar.logLine(a));
  assert.deepEqual(lines, ['autorestart: ' + A + ' waiting (its handoff is not written yet)\n', '', '']);
});

test('review 7: a handoff changed (or gone) in the seconds before the restart leaves it', async () => {
  for (const late of [{ exists: true, mtimeMs: 9000 }, { exists: false, mtimeMs: null }]) {
    let n = 0;
    const { o, seen } = deps({ snap: () => (++n <= 2 ? NEW : late) });
    ask(o.pending);
    await ar.passOnce(o);
    const out = await ar.passOnce(o);
    assert.deepEqual(seen.restarts, [], 'restarted on a handoff that changed just before');
    assert.match(out.acts[0].why, /handoff changed just before the restart/);
  }
});

test('review 8: an agent with no memory reading (just cleared) is never restarted, and keeps its wait', async () => {
  const { o, seen } = deps({ roster: [card({ context: { percent: null } })], fresh: async () => [card({ context: { percent: null } })] });
  ask(o.pending);
  for (let i = 0; i < 4; i++) await ar.passOnce(o);
  assert.deepEqual(seen.restarts, [], 'restarted an agent whose memory could not be read');
  assert.equal(o.pending.has(A), true);
  /* The fresh reading too: steady on full rows, then a null fill just before the restart. */
  const f = deps({ fresh: async () => [card({ context: { percent: null } })] });
  ask(f.o.pending);
  await ar.passOnce(f.o); await ar.passOnce(f.o);
  assert.deepEqual(f.seen.restarts, [], 'restarted on a fresh reading with no memory figure');
});

test('review 8: a null reading on the minute pass is not counted, even when the fresh reading shows a figure', async () => {
  const { o, seen } = deps({ roster: [card({ context: { percent: null } })] });   // fresh (deps default) reads 92%
  ask(o.pending);
  for (let i = 0; i < 4; i++) await ar.passOnce(o);
  assert.deepEqual(seen.restarts, [], 'two null-fill passes counted as steady');
});

test('review 9: a non-Claude card on the fresh reading is not restarted', async () => {
  const { o, seen } = deps({ fresh: async () => [card({ runner: 'codex' })] });
  ask(o.pending);
  await ar.passOnce(o); await ar.passOnce(o);
  assert.deepEqual(seen.restarts, []);
});

test('review 9: the not-restarting line, and only a memory drop asks for it', async () => {
  assert.equal(ar.notRestartingLine(), 'Your memory is under the Auto-save level now, so Kosmos will not restart you for this handoff. Carry on with your work in this session.');
  assert.equal(/\u2014|~/.test(ar.notRestartingLine()), false);
  const low = deps({ roster: [card({ context: { percent: 30 } })], startOf: async () => 1 });
  ask(low.o.pending);
  assert.equal((await ar.passOnce(low.o)).acts[0].tellAgent, true);
  /* Review 11: with no start reading it could be a fresh session: not told. */
  const blind = deps({ roster: [card({ context: { percent: 30 } })] });
  ask(blind.o.pending);
  assert.equal((await ar.passOnce(blind.o)).acts[0].tellAgent, false, 'a session of unknown start was to be told');
  const gone = deps({ roster: [] });
  ask(gone.o.pending);
  assert.equal((await ar.passOnce(gone.o)).acts[0].tellAgent, false, 'a removed card was to be told');
});

test('review 10: an unconfirmed re-ask keeps the steady count; a placed one resets it', async () => {
  const { o, seen } = deps();
  ask(o.pending);
  await ar.passOnce(o);
  ar.noteAsked(o.pending, A, { before: NEW, path: '/h/x.md', at: 2, fill: 96, placed: false });
  assert.equal(o.pending.get(A).steady, 1, 'an unconfirmed re-ask reset the count');
  await ar.passOnce(o);
  assert.deepEqual(seen.restarts, [A], 'an agent re-asked unconfirmed every minute was never restarted');
  const d = deps();
  ask(d.o.pending);
  await ar.passOnce(d.o);
  ar.noteAsked(d.o.pending, A, { before: NEW, path: '/h/x.md', at: 2, fill: 96, placed: true });
  assert.equal(d.o.pending.get(A).steady, 0);
});

test('review 11: a wait replaced or re-asked during the fresh reading is not restarted', async () => {
  const d = deps();
  ask(d.o.pending);
  d.o.fresh = async () => { ar.noteAsked(d.o.pending, A, { before: NEW, path: '/h/x.md', at: 2, fill: 96, placed: true }); return [card()]; };
  await ar.passOnce(d.o);
  const out = await ar.passOnce(d.o);
  assert.deepEqual(d.seen.restarts, [], 'restarted an agent the sweep had just asked again');
  assert.match(out.acts[0].why, /asked again just before the restart/);
  const r = deps();
  ask(r.o.pending);
  r.o.fresh = async () => { r.o.pending.set(A, { before: NEW, path: '/h/new.md', at: 3, fill: 88, steady: 0, lastMtime: null, tries: 0, start: null }); return [card()]; };
  await ar.passOnce(r.o);
  await ar.passOnce(r.o);
  assert.deepEqual(r.seen.restarts, [], 'restarted on a wait that a new climb replaced');
  assert.equal(r.o.pending.get(A).path, '/h/new.md', 'the new climb\'s wait was touched');
});

test('review 11: a stopped card waits with its own reason', async () => {
  const { o, seen } = deps({ roster: [card({ state: 'stopped' })], isIdle: () => true });
  ask(o.pending);
  const out = await ar.passOnce(o);
  assert.equal(out.acts[0].why, 'it is stopped');
  assert.deepEqual(seen.restarts, []);
});

test('review 11: the Auto-save off line', () => {
  assert.equal(ar.autoSaveOffLine(), 'Auto-save was switched off, so Kosmos will not restart you for this handoff. Carry on with your work in this session.');
});

test('review 13: after a wait on an unread memory (how a Clear shows), a low reading drops without telling the agent', async () => {
  const d = deps({ roster: [card({ context: { percent: null } })], startOf: async () => 1 });
  ask(d.o.pending);
  await ar.passOnce(d.o);
  d.o.roster = [card({ context: { percent: 20 } })];
  const out = await ar.passOnce(d.o);
  assert.equal(out.acts[0].act, 'dropped');
  assert.equal(out.acts[0].tellAgent, false, 'a cleared conversation was to be told about a handoff it never heard of');
});

test('kosmos#12005: a wait ended during the fresh read before a restart (a Compact) is not restarted', async () => {
  const { o, seen } = deps({ fresh: async () => { o.pending.get(A).ended = true; return [card()]; } });
  ask(o.pending);
  await ar.passOnce(o);
  const out = await ar.passOnce(o);
  assert.deepEqual(seen.restarts, [], 'restarted after its wait was ended');
  assert.equal(out.acts[0].act, 'wait');
  assert.equal(out.acts[0].why, 'its wait ended just before the restart');
  /* CONTROL: the same passes with a fresh read that ends nothing restart it. */
  const c = deps();
  ask(c.o.pending);
  await ar.passOnce(c.o);
  await ar.passOnce(c.o);
  assert.deepEqual(c.seen.restarts, [A]);
});

test('kosmos#12005: a wait removed (a Clear) during the fresh read before a restart is not restarted, and says so', async () => {
  const { o, seen } = deps({ fresh: async () => { o.pending.delete(A); return [card()]; } });
  ask(o.pending);
  await ar.passOnce(o);
  const out = await ar.passOnce(o);
  assert.deepEqual(seen.restarts, []);
  assert.equal(out.acts[0].act, 'wait');
  assert.equal(out.acts[0].why, 'its wait was removed just before the restart');
  assert.match(ar.logLine(out.acts[0]), /waiting \(its wait was removed just before the restart\)/, 'the reason reaches the board log');
});

test('kosmos#12005: a wait removed (a Clear) while a later agent\'s start is read is left alone, before the fresh read', async () => {
  let armed = false;
  const both = [card(), card({}, 'bea')];
  const { o, seen } = deps({ roster: both, fresh: async () => { seen.fresh += 1; return both; }, startOf: async (s) => { if (armed && s === B) o.pending.delete(A); return 1; } });
  ask(o.pending, A);
  ask(o.pending, B, NEW);   // B's handoff is not written since its ask, so only A becomes ready
  await ar.passOnce(o);
  armed = true;
  const freshBefore = seen.fresh;
  const out = await ar.passOnce(o);
  assert.deepEqual(seen.restarts, []);
  assert.equal(seen.fresh, freshBefore, 'went on to the fresh read for a wait that no longer exists');
  assert.ok(!out.acts.some((a) => a.session === A && a.act !== 'wait'), JSON.stringify(out.acts));
  /* CONTROL: unarmed, the same second pass reaches the fresh read and restarts A. */
  const c = deps({ roster: both, fresh: async () => { c.seen.fresh += 1; return both; }, startOf: async () => 1 });
  ask(c.o.pending, A);
  ask(c.o.pending, B, NEW);
  await ar.passOnce(c.o);
  await ar.passOnce(c.o);
  assert.deepEqual(c.seen.restarts, [A]);
});

test('kosmos#12005: a wait removed (a Clear) during its own start read is skipped, so its new conversation is told nothing', async () => {
  for (const armed of [true, false]) {
    let on = false;
    const { o, seen } = deps({ startOf: async () => { if (on) o.pending.delete(A); return 1; } });
    ask(o.pending);
    await ar.passOnce(o);
    o.roster = [card({ context: { percent: 20 } })];   // a low reading: judged on the old entry, it drops and tells
    on = armed;
    const out = await ar.passOnce(o);
    assert.deepEqual(seen.restarts, []);
    if (armed) assert.deepEqual(out.acts, [], 'a cleared agent was judged on its removed wait: ' + JSON.stringify(out.acts));
    else assert.equal(out.acts[0].tellAgent, true, 'CONTROL: not cleared, the same low reading drops and tells: ' + JSON.stringify(out.acts));
  }
});

test('kosmos#12005: an ended wait drops with the /compact as its reason when a Compact ended it, the sweep\'s reason otherwise', () => {
  for (const [endedBy, want] of [['compact', 'it was sent /compact since the ask'], [undefined, 'its memory fell under the threshold since the ask']]) {
    const pending = new Map();
    ask(pending);
    const e = pending.get(A);
    e.ended = true;
    if (endedBy) e.endedBy = endedBy;
    const v = ar.judge(e, card({ isNamedOurs: true }), 85, NEW, () => [], () => true, true, 1);
    assert.equal(v.drop, true);
    assert.equal(v.why, want);
  }
});

test('kosmos#12005: the line after a Compact claims nothing about the memory level', () => {
  assert.equal(ar.compactSentLine(), 'You were sent /compact, so Kosmos will not restart you for this handoff. Carry on with your work in this session.');
  assert.doesNotMatch(ar.compactSentLine(), /under the Auto-save level/);
});

test('review 14: a long step whose duration grows logs its wait once', async () => {
  let m = 5;
  const d = deps({ running: () => ['a helper agent, running for ' + (m++) + ' minutes'] });
  ask(d.o.pending);
  const lines = [];
  for (let i = 0; i < 3; i++) for (const a of (await ar.passOnce(d.o)).acts) { const l = ar.logLine(a); if (l) lines.push(l); }
  assert.equal(lines.length, 1, 'logged every minute: ' + lines.join(''));
});

test('review 17: with no clock reading, no steady pass is added (the 45 s gap cannot be shown)', async () => {
  const d = deps();
  d.o.now = () => { throw new Error('no clock'); };
  ask(d.o.pending);
  for (let i = 0; i < 4; i++) await ar.passOnce(d.o);
  assert.deepEqual(d.seen.restarts, [], 'restarted with no clock');
});

test('kosmos#12016: a refused restart keeps what failed on the entry, and stuckFor reports it, not the next wait reason', async () => {
  const seen = [];
  const { o } = deps({ restart: async (s) => { seen.push(s); return { outcome: 'refused', because: 'the window did not close' }; } });
  ask(o.pending);
  for (let i = 0; i < 4 && !seen.length; i++) await ar.passOnce(o);
  assert.equal(seen.length, 1, 'fixture: the restart was not tried');
  const e = o.pending.get(A);
  assert.ok(e, 'a first refusal dropped the wait (it retries before giving up)');
  assert.equal(e.lastRefusal, 'the window did not close');
  await ar.passOnce(o);   // the next pass waits again ("ready; checking once more next minute")
  assert.deepEqual(ar.stuckFor(o.pending.get(A), false, Date.now()), { why: 'the window did not close', minutes: null, fromRefusal: true },
    'the person was told the internal wait reason instead of what failed');
});

test('kosmos#12016: stuckFor tells only failing waits, idle and STUCK_MS after the ask', () => {
  const at = 1_000_000;
  const late = at + ar.STUCK_MS;
  // passOnce's bookkeeping: lastFailingWhy holds the last failing wait (see the test below for it from real passes).
  const e = (lastWhy, extra) => ({ at, lastWhy, lastFailingWhy: ar.FAILING_WAITS.has(lastWhy) ? lastWhy : null, failingSince: at, ...extra });
  for (const why of ar.FAILING_WAITS) assert.deepEqual(ar.stuckFor(e(why), true, late), { why, minutes: 30 }, why);
  assert.equal(ar.stuckFor(e('its handoff is not written yet'), true, late - 1), null, 'told before STUCK_MS');
  assert.equal(ar.stuckFor(e('its handoff is not written yet'), false, late), null, 'a working agent was told as stuck');
  assert.equal(ar.stuckFor(e('its handoff is not written yet', { ended: true }), true, late), null, 'an ended climb was told');
  for (const why of ['it is working', 'it has 1 background command running', 'not now: quiet hours', 'ready; checking once more next minute']) {
    assert.equal(ar.stuckFor(e(why), true, late + 3600000), null, 'a designed wait was told: ' + why);
  }
  assert.equal(ar.stuckFor(null, true, late), null);
});

test('kosmos#12016: a restart that keeps falling back at its last check is failing, between fallbacks too; a designed wait clears it', async () => {
  const { o } = deps({ boxEmpty: () => false });
  ask(o.pending);
  const seen = new Set();
  for (let i = 0; i < 6; i++) { const out = await ar.passOnce(o); for (const a of out.acts) seen.add(a.why); }
  const e = o.pending.get(A);
  assert.ok(seen.has('it held text in its box, or could not be read, just before the restart'), 'fixture: never fell back');
  assert.ok(seen.has('ready; checking once more next minute'), 'fixture: never had a ready pass between fallbacks');
  assert.equal(e.lastFailingWhy, 'it held text in its box, or could not be read, just before the restart',
    'a neutral ready pass between fallbacks cleared the failure');
  assert.ok(Number.isFinite(e.failingSince), 'the failing stretch has no start');
  assert.equal(ar.stuckFor(e, true, e.failingSince + ar.STUCK_MS - 1), null, 'told before 30 minutes of failing');
  assert.equal(ar.stuckFor(e, true, e.failingSince + ar.STUCK_MS).why, e.lastFailingWhy, 'a restart stuck at its last check was not told');
  /* A designed wait (it is working) clears it. */
  o.isIdle = () => false;
  await ar.passOnce(o);
  assert.equal(o.pending.get(A).lastFailingWhy, null, 'a designed wait left the failure standing');
});

test('kosmos#12016: an unwritten handoff while the agent has something running is a designed wait, never a failing one', async () => {
  const { o } = deps({ snap: () => OLD, running: () => ['a background command'] });
  ask(o.pending);
  for (let i = 0; i < 3; i++) await ar.passOnce(o);
  const e = o.pending.get(A);
  assert.equal(e.lastWhy, 'its handoff is not written yet', 'fixture: the wait was not the unwritten handoff');
  assert.equal(e.lastFailingWhy, null, 'a running agent with no handoff yet was counted as failing');
  o.running = () => [];
  await ar.passOnce(o);
  assert.equal(o.pending.get(A).lastFailingWhy, 'its handoff is not written yet', 'CONTROL: idle with nothing running is failing');
});

test('kosmos#12016: an agent found working at the last check is a designed wait, cleared, never failing', async () => {
  let n = 0;
  const { o } = deps({ isIdle: (c) => { n += 1; return c.state === 'idle' && n % 2 === 1; } });   // idle on the pass, working at the fresh check
  ask(o.pending);
  const seen = new Set();
  for (let i = 0; i < 6; i++) { const out = await ar.passOnce(o); for (const a of out.acts) seen.add(a.why); }
  assert.ok(seen.has('it was working just before the restart'), 'fixture: never found working at the last check: ' + [...seen].join(' | '));
  assert.equal(o.pending.get(A).lastFailingWhy == null, true, 'a working agent at the last check was counted as failing');
});

test('kosmos#12016: each failing wait judge and the last check give is in FAILING_WAITS (a reworded reason fails here)', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, 'autorestart.js'), 'utf8');
  // The emitter forms only (judge's reset('...'), the last check's ternary, a why: field), never the sets that name them.
  const emitted = (why) => ["reset('", "? '", ": '", "why: '"].some((pre) => src.includes(pre + why + "'"));
  for (const why of ar.FAILING_WAITS) assert.ok(emitted(why), 'FAILING_WAITS names a reason nothing gives: ' + why);
  for (const why of ar.NEUTRAL_WAITS) assert.ok(emitted(why), 'NEUTRAL_WAITS names a reason nothing gives: ' + why);
});

test('kosmos#12016: a fresh read that fails at the last check stays a failing wait, not "working"', async () => {
  const { o } = deps({ fresh: async () => null });
  ask(o.pending);
  const seen = new Set();
  for (let i = 0; i < 6; i++) { const out = await ar.passOnce(o); for (const a of out.acts) seen.add(a.why); }
  assert.ok(!seen.has('it was working just before the restart'), 'a failed fresh read was called working');
  assert.equal(o.pending.get(A).lastFailingWhy, 'it held text in its box, or could not be read, just before the restart', [...seen].join(' | '));
});

test('kosmos#12016: a ready pass after a failing stretch clears a reason it disproves (the handoff is now written)', async () => {
  let written = false;
  const { o } = deps({ snap: () => (written ? NEW : OLD) });
  ask(o.pending);
  await ar.passOnce(o);
  assert.equal(o.pending.get(A).lastFailingWhy, 'its handoff is not written yet', 'fixture: no failing stretch');
  written = true;
  const out = await ar.passOnce(o);
  assert.equal(out.acts[0].why, 'ready; checking once more next minute', 'fixture: the next pass was not ready');
  assert.equal(o.pending.get(A).lastFailingWhy, null, 'a ready pass left "its handoff is not written yet" standing');
});

test('kosmos#12016: a refusal stops being told once the agent is working again', async () => {
  const { o } = deps({ restart: async () => ({ outcome: 'refused', because: 'the window did not close' }) });
  ask(o.pending);
  for (let i = 0; i < 4 && !o.pending.get(A).lastRefusal; i++) await ar.passOnce(o);
  assert.equal(o.pending.get(A).lastRefusal, 'the window did not close', 'fixture: no refusal');
  o.isIdle = () => false;
  await ar.passOnce(o);
  assert.equal(o.pending.get(A).lastRefusal, null, 'a working agent kept its old refusal, so the person was told it was stuck');
});

