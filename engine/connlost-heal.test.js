'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/* #3410 PR 2b: the auto-recovery sweep. Rosters come from test-support/fleet and the REAL
   status snapshot (fixture discipline: no hand-built cards), fed the captured wedged frame.
   deliver and probe are injected, so no real agent is ever typed into. */

const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'connlost-heal-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
const test = require('node:test');
const assert = require('node:assert/strict');
const fleet = require('../test-support/fleet');
const heal = require('./connlost-heal');

test.after(() => { try { fleet.restore(); } catch { /* best effort */ } fs.rmSync(SANDBOX, { recursive: true, force: true }); });

const DELIVERY = { PLACED: 'placed', UNCONFIRMED: 'unconfirmed', COULD_NOT: 'could_not' };
const EV = 'API Error: Connection refused — a firewall or proxy may be blocking it (ECONNREFUSED)';
const RULE = '─'.repeat(60);
// Captured (trimmed): Claude Code 2.1.281 after its retries against a closed port ran out.
const WEDGED = ['❯ reply with exactly the word PINEAPPLE',
  '⏺ API Error: Connection refused — a firewall or proxy may be blocking it (ECONNREFUSED)',
  '✻ Cogitated for 3m 6s · done 5:17 PM', RULE, '❯ ', RULE, '  work · Opus 5.5'].join('\n');
const rosterFor = (screen, state) => fleet.install([fleet.agent('mara', { screen, state })]).agents;
const lost = () => rosterFor(WEDGED, 'connection_lost');
const other = (n) => rosterFor(WEDGED.replace('ECONNREFUSED', 'ECONNREFUSED_' + n), 'connection_lost');
const working = () => rosterFor(fleet.SCREEN.working, 'working');

test('#3410 fixture: the captured wedged screen yields a real connection_lost card with evidence', () => {
  const card = lost()[0];
  assert.equal(card.state, 'connection_lost');
  assert.match(card.stateEvidence, /ECONNREFUSED/);
});

function harness({ probeOk = true } = {}) {
  const sent = [];
  let probes = 0;
  return {
    sent, get probes() { return probes; }, book: new Map(),
    probe: async () => { probes += 1; return probeOk; },
    deliver: (session, text) => { sent.push({ session, text }); return { state: DELIVERY.PLACED }; },
  };
}
const sweep = (h, roster, now) => heal.sweepOnce({ roster, book: h.book, now, probe: h.probe, deliver: h.deliver, DELIVERY });

test('#3410: one sweep of connection_lost does not nudge (needs MIN_SWEEPS with the same line)', async () => {
  const h = harness();
  const { results } = await sweep(h, lost(), 1000);
  assert.equal(results[0].act, 'wait');
  assert.equal(h.sent.length, 0);
});

test('#3410: the same error line on consecutive sweeps, network back -> one nudge with the retry text', async () => {
  const h = harness();
  await sweep(h, lost(), 1000);
  const { results } = await sweep(h, lost(), 61000);
  assert.equal(results[0].act, 'nudge');
  assert.equal(results[0].delivered, true);
  assert.equal(h.sent.length, 1);
  assert.equal(h.sent[0].text, heal.NUDGE_TEXT);
});

test('#3410: a changing evidence line (a live retry countdown misread) never reaches a nudge', async () => {
  const h = harness();
  for (let i = 0; i < 6; i += 1) await sweep(h, other(i), 1000 + i * 60000);
  assert.equal(h.sent.length, 0);
});

test('#3410: network still down -> wait, no nudge', async () => {
  const h = harness({ probeOk: false });
  await sweep(h, lost(), 1000);
  const { results } = await sweep(h, lost(), 61000);
  assert.equal(results[0].act, 'wait');
  assert.equal(h.sent.length, 0);
  assert.equal(h.probes, 1, 'the probe runs only when an agent is ready to be nudged');
});

test('#3410: a new loss after a SHORT recovery needs two unchanged sweeps again before a nudge', async () => {
  const h = harness();
  await sweep(h, lost(), 1000);
  await sweep(h, rosterFor(fleet.SCREEN.idle, 'idle'), 61000);
  const { results } = await sweep(h, lost(), 121000);
  assert.equal(results[0].act, 'wait', 'one sweep after coming back is not yet two unchanged sweeps');
  assert.equal(h.sent.length, 0);
});

test('#3410: the nudge-triggered retry (reads WORKING) does not reset the loop guard', async () => {
  // Found in review: a nudge makes Claude Code retry, the retry reads WORKING, and wiping the
  // history then allowed unbounded nudges. Interleave lost, lost, working for 36 minutes (past the 30-minute window).
  const h = harness();
  let t = 1000;
  for (let round = 0; round < 12; round += 1) {
    await sweep(h, lost(), t); t += 60000;
    await sweep(h, lost(), t); t += 60000;
    await sweep(h, working(), t); t += 60000;
  }
  assert.equal(h.sent.length, heal.MAX_NUDGES, `nudged ${h.sent.length} times across short WORKING retries`);
});

test('#3410: history is dropped only after a sustained recovery', async () => {
  const h = harness();
  await sweep(h, lost(), 1000);
  await sweep(h, lost(), 61000); // nudge 1
  assert.equal(h.sent.length, 1);
  let t = 121000;
  for (let i = 0; i < 5; i += 1) { await sweep(h, rosterFor(fleet.SCREEN.idle, 'idle'), t); t += 60000; }
  assert.equal(h.book.size, 1, 'five idle minutes is not yet a recovery: the history is kept');
  for (let i = 0; i < 20; i += 1) { await sweep(h, rosterFor(fleet.SCREEN.idle, 'idle'), t); t += 60000; }
  assert.equal(h.book.size, 1, 'kept until the last nudge is WINDOW_MS old, even after RECOVERED_MS idle');
  for (let i = 0; i < 6; i += 1) { await sweep(h, rosterFor(fleet.SCREEN.idle, 'idle'), t); t += 60000; }
  assert.equal(h.book.size, 0, 'a sustained recovery must clear the history');
});

test('#3410: after MAX_NUDGES within the window it escalates instead of nudging again', async () => {
  const h = harness();
  const logs = [];
  let t = 1000;
  // 70 minutes of continuous loss: well past the 30-minute window, so a non-sticky escalation
  // would start nudging again.
  for (let i = 0; i < 70; i += 1) {
    await heal.sweepOnce({ roster: lost(), book: h.book, now: t, probe: h.probe, deliver: h.deliver, DELIVERY, log: (r) => logs.push(r.act) });
    t += 60000;
  }
  assert.equal(h.sent.length, heal.MAX_NUDGES);
  assert.equal(logs.filter((a) => a === 'escalate').length, 1, 'escalation is logged once, not every sweep');
});

test('#3410 planner: corrupt nudge history escalates rather than nudging', () => {
  assert.equal(heal.planHeal({ evidence: EV, sweeps: 5, nudges: 'garbage' }, 1000, true).act, 'escalate');
});

test('#3410: a nudge whose delivery could not land is not reported as delivered', async () => {
  const h = harness();
  h.deliver = () => ({ state: DELIVERY.COULD_NOT });
  await sweep(h, lost(), 1000);
  const { results } = await sweep(h, lost(), 61000);
  assert.equal(results[0].act, 'nudge');
  assert.equal(results[0].delivered, false);
});

test('#3410 probeApi: true for a listening port, false for a closed one (real sockets, localhost only)', async () => {
  const net = require('node:net');
  const server = net.createServer((s) => s.end());
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const open = server.address().port;
  try {
    assert.equal(await heal.probeApi({ host: '127.0.0.1', port: open, timeoutMs: 2000 }), true);
  } finally { await new Promise((r) => server.close(r)); }
  assert.equal(await heal.probeApi({ host: '127.0.0.1', port: open, timeoutMs: 2000 }), false, 'the same port after close must read unreachable');
});

test('#3410: an unreadable roster (null) skips the sweep and keeps the history', async () => {
  const h = harness();
  await sweep(h, lost(), 1000);
  assert.equal(h.book.size, 1);
  const out = await heal.sweepOnce({ roster: null, book: h.book, now: 61000, probe: h.probe, deliver: h.deliver, DELIVERY });
  assert.equal(out.skipped, 'roster unreadable');
  assert.equal(h.book.size, 1, 'a failed snapshot must not wipe the loop guard');
});

test('#3410 makeTick: inert unless allowed, braked by env, never overlapping, skips an unreadable roster', async () => {
  let rosterReads = 0;
  const deps = (over) => ({ allowed: () => true, env: {}, book: new Map(), probe: async () => true,
    deliver: () => ({ state: DELIVERY.PLACED }), DELIVERY, roster: () => { rosterReads += 1; return lost(); }, ...over });
  assert.equal(heal.makeTick(deps({ allowed: () => false }))(), null);
  assert.equal(heal.makeTick(deps({ env: { AGENT_WORKFORCE_CONNLOST_HEAL_OFF: '1' } }))(), null);
  assert.equal(rosterReads, 0, 'a gated tick must not even read the roster');
  assert.equal(heal.makeTick(deps({ roster: () => { rosterReads += 1; return null; } }))(), null);
  // One shared book, primed with one lost sweep, so the tick reaches the (slow) probe.
  let release;
  let probing = false;
  const slow = new Promise((r) => { release = r; });
  const book = new Map();
  await heal.sweepOnce({ roster: lost(), book, now: 1000, probe: async () => true, deliver: () => ({ state: DELIVERY.PLACED }), DELIVERY });
  const tick = heal.makeTick(deps({ book, now: () => 61000, probe: async () => { probing = true; await slow; return true; } }));
  const first = tick();
  assert.ok(first, 'an allowed tick runs');
  await new Promise((r) => setImmediate(r));
  assert.equal(probing, true, 'the first tick is blocked on the probe');
  assert.equal(tick(), null, 'a second tick while the first is in flight must not start');
  release();
  await first;
  assert.ok(tick(), 'after the first finishes, the next tick runs');
});

test('#3410 makeTick: a throwing gate is a no-op tick, not an uncaught timer error', () => {
  const tick = heal.makeTick({ allowed: () => { throw new Error('boom'); }, env: {}, book: new Map(), roster: () => [] });
  assert.equal(tick(), null);
});

test('#3410 makeTick: a throwing clock does not leave the tick stuck busy', async () => {
  let n = 0;
  const tick = heal.makeTick({ allowed: () => true, env: {}, book: new Map(), roster: () => [],
    probe: async () => true, deliver: () => ({}), DELIVERY, now: () => { n += 1; if (n === 1) throw new Error('clock'); return 1000; } });
  assert.equal(tick(), null);
  assert.ok(tick(), 'the next tick still runs');
});

test('#3410: a retry cycle longer than RECOVERED_MS does not reset the nudge budget', async () => {
  // Each nudge starts an 11-minute retry that reads WORKING and then fails again; without a
  // nudge the pane stays wedged. Over three hours: exactly MAX_NUDGES nudges, then escalation.
  const h = harness();
  let t = 1000;
  let retrying = 0;
  for (let i = 0; i < 195; i += 1) {
    const before = h.sent.length;
    await sweep(h, retrying > 0 ? working() : lost(), t); t += 60000;
    if (retrying > 0) retrying -= 1;
    if (h.sent.length > before) retrying = 11;
  }
  assert.equal(h.sent.length, heal.MAX_NUDGES, `nudged ${h.sent.length} times across long retry cycles`);
  assert.equal(h.book.get(lost()[0].sessionName).escalated, true);
});

/* #3410 copy: reconnectPhase names where the self-heal stands, for the board to say in words. */
test('reconnectPhase: null when the self-heal is not running, so the page promises no retry', () => {
  const heal = require('./connlost-heal');
  assert.equal(heal.reconnectPhase({ evidence: 'x', sweeps: 5, nudges: [] }, false), null);
  assert.equal(heal.reconnectPhase(undefined, undefined), null);
});
test('reconnectPhase: waiting before any retry, retried under the cap, gave_up at the cap or escalated', () => {
  const heal = require('./connlost-heal');
  assert.deepEqual(heal.reconnectPhase(undefined, true), { phase: 'waiting', tries: 0 });
  assert.deepEqual(heal.reconnectPhase({ evidence: 'x', sweeps: 1, nudges: [] }, true), { phase: 'waiting', tries: 0 });
  assert.deepEqual(heal.reconnectPhase({ evidence: 'x', sweeps: 3, nudges: [1] }, true), { phase: 'retried', tries: 1 });
  assert.deepEqual(heal.reconnectPhase({ evidence: 'x', sweeps: 3, nudges: [1, 2, 3] }, true), { phase: 'gave_up', tries: heal.MAX_NUDGES });
  assert.equal(heal.reconnectPhase({ evidence: 'x', sweeps: 3, nudges: [1], escalated: true }, true).phase, 'gave_up');
  // Corrupt history counts as used up, the same way planHeal treats it.
  assert.equal(heal.reconnectPhase({ evidence: 'x', sweeps: 3, nudges: 'bad' }, true).phase, 'gave_up');
});

test('healEnabled: the one rule the sweep and the route share (live execution AND no operator brake)', () => {
  const heal = require('./connlost-heal');
  assert.equal(heal.healEnabled(true, {}), true);
  assert.equal(heal.healEnabled(false, {}), false);
  assert.equal(heal.healEnabled(true, { AGENT_WORKFORCE_CONNLOST_HEAL_OFF: '1' }), false);
  assert.equal(heal.healEnabled(undefined, {}), false);
});

test('reconnectPhase: a retry kept from an EARLIER drop is not reported as a retry in this one', () => {
  const heal = require('./connlost-heal');
  // A new drop that began at t=100, with one retry sent at t=50 in the earlier drop: waiting.
  assert.equal(heal.reconnectPhase({ evidence: 'x', sweeps: 1, nudges: [50], lostSince: 100 }, true).phase, 'waiting');
  // A retry sent in this drop: retried.
  assert.equal(heal.reconnectPhase({ evidence: 'x', sweeps: 3, nudges: [50, 120], lostSince: 100 }, true).phase, 'retried');
  // The planner's cap still spans drops: three retries in the window is gave_up whatever the drop.
  assert.equal(heal.reconnectPhase({ evidence: 'x', sweeps: 1, nudges: [10, 20, 30], lostSince: 100 }, true).phase, 'gave_up');
});
test('reconnectPhase: a new drop the sweep has not seen yet is waiting, not retried (#3410 review)', () => {
  const heal = require('./connlost-heal');
  // The entry the sweep keeps after a recovery: evidence cleared, the earlier drop's retry and start kept.
  const recovered = { evidence: null, sweeps: 0, nudges: [50], lostSince: 40, okSince: 80 };
  assert.deepEqual(heal.reconnectPhase(recovered, true), { phase: 'waiting', tries: 1 });
  // Once the sweep sees the new drop, observe starts a fresh lostSince and it stays waiting.
  assert.equal(heal.reconnectPhase(heal.observe(recovered, 'e1', 100), true).phase, 'waiting');
  // Still escalated from an earlier drop: the card says it gave up, even before the sweep sees the new drop.
  assert.equal(heal.reconnectPhase({ ...recovered, escalated: true }, true).phase, 'gave_up');
});
test('observe: lostSince is set when a drop begins and kept while it lasts', () => {
  const heal = require('./connlost-heal');
  const first = heal.observe(undefined, 'e1', 1000);
  assert.equal(first.lostSince, 1000);
  assert.equal(heal.observe(first, 'e1', 2000).lostSince, 1000, 'a continuing drop keeps its start');
  assert.equal(heal.observe(first, 'e2', 3000).lostSince, 1000, 'a changed error line in the same drop keeps its start');
  const recovered = { ...first, evidence: null, sweeps: 0 };
  assert.equal(heal.observe(recovered, 'e1', 5000).lostSince, 5000, 'a new drop after a recovery starts fresh');
});

/* kosmos#9486 slice 4: the board passes the sweeps' shared reading (a promise) as roster(). */
test('kosmos#9486: a promise roster is awaited, the tick is busy while it waits, and a failed reading skips', async () => {
  let release;
  const reading = new Promise((r) => { release = r; });
  let swept = 0;
  const book = new Map();
  const tick = heal.makeTick({ allowed: () => true, env: {}, book, now: () => 1000, DELIVERY,
    probe: async () => true, deliver: () => ({ state: DELIVERY.PLACED }), roster: () => { swept += 1; return reading; } });
  const first = tick();
  assert.ok(first && typeof first.then === 'function', 'a promise roster did not start a tick');
  assert.equal(tick(), null, 'a second tick started while the reading was still on its way');
  assert.equal(swept, 1);
  release(lost());
  await first;
  assert.equal(book.size, 1, 'the awaited rows did not reach the sweep');
  assert.ok(tick(), 'after the reading answered, the next tick runs');
  // A reading that could not read (null) skips the tick and leaves the book alone.
  const t2 = heal.makeTick({ allowed: () => true, env: {}, book, DELIVERY, probe: async () => true,
    deliver: () => ({}), roster: () => Promise.resolve(null) });
  assert.equal(await t2(), null);
  assert.equal(book.size, 1, 'an unreadable reading wiped the loop guard');
  // A rejected reading and a throwing clock skip the tick without leaving it busy.
  const t3 = heal.makeTick({ allowed: () => true, env: {}, book: new Map(), DELIVERY, probe: async () => true,
    deliver: () => ({}), roster: () => Promise.reject(new Error('x')) });
  assert.equal(await t3(), null);
  assert.ok(t3(), 'a rejected reading left the tick stuck busy');
  let n = 0;
  const t4 = heal.makeTick({ allowed: () => true, env: {}, book: new Map(), DELIVERY, probe: async () => true,
    deliver: () => ({}), roster: async () => [], now: () => { n += 1; if (n === 1) throw new Error('clock'); return 1000; } });
  assert.equal(await t4(), null);
  assert.ok(t4(), 'a throwing clock left the tick stuck busy');
});

/* kosmos#9486 slice 4 review 1: the decision is made on the shared reading; before a retry is sent the sweep reads the
   cards again (fresh), once a sweep and only when it would send, and sends only to an agent still lost the same way,
   addressed from the fresh cards. Real cards on both sides. */
test('kosmos#9486: an agent recovered on the fresh read gets no retry and spends no try', async () => {
  const h = harness();
  const stale = lost();
  await sweep(h, stale, 1000);   // the first lost sweep
  const recovered = working();
  assert.equal(recovered[0].sessionName, stale[0].sessionName, 'precondition: the same session on both reads');
  let reads = 0;
  const { results } = await heal.sweepOnce({ roster: stale, book: h.book, now: 61000, probe: h.probe, deliver: h.deliver, DELIVERY,
    fresh: () => { reads += 1; return recovered; } });
  assert.equal(results[0].act, 'wait', 'a recovered agent was planned a retry from the shared reading');
  assert.match(results[0].because, /fresh read no longer shows the same lost connection/);
  assert.equal(h.sent.length, 0, 'a retry was typed into an agent that had recovered');
  assert.deepEqual(h.book.get(stale[0].sessionName).nudges, [], 'a held retry was counted as a try');
  assert.equal(reads, 1);
});

test('kosmos#9486: still lost on the fresh read: one retry, addressed from the fresh cards; a failed fresh read sends nothing', async () => {
  const h = harness();
  const rows = lost();
  await sweep(h, rows, 1000);
  const freshRows = lost();
  let given = null;
  const { results } = await heal.sweepOnce({ roster: rows, book: h.book, now: 61000, probe: h.probe, DELIVERY,
    deliver: (s, t, r) => { given = r; return { state: DELIVERY.PLACED }; }, fresh: async () => freshRows });
  assert.equal(results[0].act, 'nudge');
  assert.equal(given, freshRows, 'the retry was addressed from the shared reading, not the fresh cards');
  // A different error line on the fresh read is a change, not the same lost connection: held.
  const h2 = harness();
  await sweep(h2, rows, 1000);
  await heal.sweepOnce({ roster: rows, book: h2.book, now: 61000, probe: h2.probe, deliver: h2.deliver, DELIVERY, fresh: () => other(2) });
  assert.equal(h2.sent.length, 0, 'a changed error line was treated as the same lost connection');
  // A fresh read that throws or reads no list sends nothing and counts nothing.
  for (const fresh of [() => { throw new Error('tmux'); }, () => null]) {
    const h3 = harness();
    await sweep(h3, rows, 1000);
    const out = await heal.sweepOnce({ roster: rows, book: h3.book, now: 61000, probe: h3.probe, deliver: h3.deliver, DELIVERY, fresh });
    assert.equal(h3.sent.length, 0, 'a retry went out without a fresh read');
    assert.deepEqual(h3.book.get(rows[0].sessionName).nudges, []);
    assert.match(out.results[0].because, /could not be read again/);
  }
  // Nothing to send: fresh() is never asked.
  const h4 = harness();
  let quiet = 0;
  await heal.sweepOnce({ roster: rows, book: h4.book, now: 1000, probe: h4.probe, deliver: h4.deliver, DELIVERY, fresh: () => { quiet += 1; return rows; } });
  assert.equal(quiet, 0, 'the cards were read again with no retry to send');
});

test('kosmos#9486: several agents to retry in one sweep read the cards once', async () => {
  const two = fleet.install([fleet.agent('mara', { screen: WEDGED, state: 'connection_lost' }), fleet.agent('juno', { screen: WEDGED, state: 'connection_lost' })]).agents;
  assert.equal(two.filter((c) => c.state === 'connection_lost').length, 2, 'precondition: two lost agents');
  const h = harness();
  await sweep(h, two, 1000);
  let reads = 0;
  await heal.sweepOnce({ roster: two, book: h.book, now: 61000, probe: h.probe, deliver: h.deliver, DELIVERY, fresh: () => { reads += 1; return two; } });
  assert.equal(h.sent.length, 2, 'precondition: both were retried');
  assert.equal(reads, 1, 'the cards were read once per retry, not once a sweep');
});

test('kosmos#9486: the tick asks its gate again after the reading, and passes fresh() to the sweep', async () => {
  let allowed = true;
  let release;
  const reading = new Promise((r) => { release = r; });
  const book = new Map();
  await heal.sweepOnce({ roster: lost(), book, now: 1000, probe: async () => true, deliver: () => ({ state: DELIVERY.PLACED }), DELIVERY });
  const sent = [];
  let freshReads = 0;
  const deps = { allowed: () => allowed, env: {}, book, now: () => 61000, DELIVERY, probe: async () => true,
    deliver: (s) => { sent.push(s); return { state: DELIVERY.PLACED }; }, roster: () => reading, fresh: () => { freshReads += 1; return lost(); } };
  const tick = heal.makeTick(deps);
  const first = tick();
  allowed = false;   // live execution switched off while the reading was on its way
  release(lost());
  await first;
  assert.deepEqual(sent, [], 'the tick sent after its gate closed during the wait');
  allowed = true;
  await heal.makeTick({ ...deps, roster: async () => lost() })();
  assert.equal(sent.length, 1, 'CONTROL: with the gate open the same tick sends');
  assert.equal(freshReads, 1, 'the tick did not pass fresh() to the sweep');
});

test('kosmos#9486 reviews 3-4: a card that could not be read is no reading; one read from an older screen still counts', async () => {
  const h = harness();
  const rows = lost();
  // The producer's own shapes for those two cards (status.stateReadFields): unknown + 'unreadable', and a held screen.
  const unread = [{ ...rows[0], state: 'unknown', stateEvidence: null, stateRead: 'unreadable' }];
  const held = [{ ...rows[0], screenRead: 'remembered' }];
  await sweep(h, rows, 1000);                 // lost, sweep 1
  await sweep(h, unread, 31000);              // missed its gather: not a recovery
  const e = h.book.get(rows[0].sessionName);
  assert.equal(e.sweeps, 1, 'an unreadable card reset the run of lost sweeps');
  assert.equal(e.evidence, rows[0].stateEvidence);
  // Review 4: a card read from an older screen still shows the lost connection: it counts (the fresh check guards the send).
  const { results } = await sweep(h, held, 61000);
  assert.equal(h.book.get(rows[0].sessionName).nudges.length, 1, 'a card read from an older screen did not count as a lost sweep');
  assert.equal(results[0].act, 'nudge', 'a pane that missed one gather never reached its retry');
  // CONTROL: a real recovered reading still resets it.
  const h2 = harness();
  await sweep(h2, rows, 1000);
  await sweep(h2, working(), 31000);
  assert.equal(h2.book.get(rows[0].sessionName).sweeps, 0);
});
