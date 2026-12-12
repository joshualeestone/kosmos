'use strict';
require('../test-support/tmpscope');   // #4273: this file's temp dirs are removed when it exits

/**
 * kosmos#10083: a "Messages stuck" report (win32streamstate's deadline) could not be explained, because nothing kept the
 * stream the reader read: the Claude Code transcript is not what the reader sees. Now the publisher keeps a bounded trace
 * of event shapes and write times, with its own decision after each, and writes it out when it makes a report; the
 * diagnostics file carries it. Shapes only: no message text, no tool input, no ids.
 *
 *   node --test engine/stalltrace-10083.test.js
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aw-stalltrace-10083-')));
const mk = (n) => { const d = path.join(SANDBOX, n); fs.mkdirSync(d, { recursive: true }); return d; };
process.env.AGENT_WORKFORCE_HOME = mk('home');
process.env.AGENT_WORKFORCE_DATA = mk('data');
process.env.AGENT_WORKFORCE_WORKERS = mk('workers');
process.env.AGENT_WORKFORCE_PROJECTS = mk('projects');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_LAUNCH = mk('launch');

const test = require('node:test');
const assert = require('node:assert/strict');
const store = require('./store');
const ss = require('./win32streamstate');
const diagnostics = require('./diagnostics');
const fleet = require('../test-support/fleet');
const status = require('./status');
const { assertSandboxedDataRoot } = require('../test-support/data-root-sandbox');

assertSandboxedDataRoot(SANDBOX, [store.ROOT]);

/* Real cards from the real producer (fixture-discipline.test.js: no hand-built cards), made once and copied. */
const CARD_NAMES = ['homer', 'other', 'big', 'h', 'a0', 'a1', 'a2', 'a3', 'a4', 'a5'];
const REAL = (() => {
  const board = fleet.install(CARD_NAMES.map((n) => fleet.agent(n, { runner: 'claude' })));
  try {
    const agents = status.snapshot().agents;
    return Object.fromEntries(CARD_NAMES.map((n) => {
      const c = agents.find((x) => x.sessionName === n);
      assert.ok(c, 'fixture: no real card for ' + n);
      return [n, c];
    }));
  } finally { board.restore(); }
})();
const cardsFor = (...names) => names.map((n) => ({ ...REAL[n] }));

const SECRET = 'PRIVATE-WORDS-7f3a';
const init = { type: 'system', subtype: 'init', cwd: '/home/' + SECRET, session_id: SECRET };
const reply = { type: 'assistant', message: { content: [{ type: 'text', text: SECRET }] } };
const sub = { type: 'assistant', parent_tool_use_id: 'toolu_' + SECRET, message: { content: [{ type: 'tool_use', id: 'x', name: 'Bash', input: { command: SECRET } }] } };
const result = { type: 'result', is_error: false, result: SECRET };

function rig(opts) {
  const clock = { t: Date.parse('2026-12-05T12:37:57.500Z') };
  const timers = [];
  const traces = [];
  const pub = ss.publisher('homer', {
    write: () => ({ ok: true }), clear: () => {},
    setTimer: (fn, ms) => { timers.push({ fn, at: clock.t + ms }); return null; },
    now: () => clock.t, onUnstarted: () => {}, writeTrace: (t) => traces.push(t), ...(opts || {}),
  });
  const to = (ms) => {
    const target = Date.parse('2026-12-05T12:37:57.500Z') + ms;
    for (;;) {
      timers.sort((a, b) => a.at - b.at);
      const n = timers[0];
      if (!n || n.at > target) break;
      timers.shift(); clock.t = n.at; n.fn();
    }
    clock.t = target;
  };
  pub.started(11100, 'sid');
  return { pub, to, traces };
}

test('#10083: a deadline report writes the trace: each write and event, its time, and the reader\'s state after it', () => {
  const { pub, to, traces } = rig();
  to(33); pub.wrote();
  to(89); pub.event(init); pub.event(reply);
  to(400); pub.event(result);
  to(442); pub.wrote();                 // written into an idle agent; no turn follows
  to(200); assert.equal(traces.length, 0);
  to(10 * 60 * 1000);
  assert.equal(traces.length, 1, 'one report, one trace');
  const t = traces[0];
  assert.equal(t.count, 1);
  assert.equal(t.since, '2026-12-05T12:37:57.942Z');
  assert.equal(t.deadlineMs, ss.START_DEADLINE_MS);
  assert.deepEqual(t.entries.map((x) => x.kind), ['started', 'wrote', 'system', 'assistant', 'result', 'wrote', 'deadline'],
    'the window from a second before the reported write: here the whole process');
  const w2 = t.entries[5];
  assert.equal(w2.at, '2026-12-05T12:37:57.942Z');
  assert.equal(w2.ready, true);
  assert.deepEqual(w2.after, { open: false, waiting: 1, ready: 1, queued: 0, behind: 0, reported: 0, due: true, openCalls: 0,
    opened: true, told: false, state: 'busy', report: null, reportRan: false, needsWrite: false, wroteAfterReport: false,
    lastResultAt: '2026-12-05T12:37:57.900Z' });
  assert.equal(t.entries[2].subtype, 'init');
  assert.deepEqual(t.entries[3].blocks, ['text']);
  assert.equal(t.entries[6].after.reported, 1);
  assert.equal(t.entries[6].after.state, 'idle', 'review 2 W1: the deadline entry is the reader after the report');
  assert.deepEqual(t.entries[6].after.report, { since: '2026-12-05T12:37:57.942Z', count: 1 });
});

test('#10083: the trace holds shapes only: no text, no tool input, no ids, no paths, and a subagent event is marked', () => {
  const { pub, to, traces } = rig();
  to(33); pub.wrote();
  to(89); pub.event(init); pub.event(sub); pub.event(reply); pub.event(result);
  to(500); pub.wrote();
  to(10 * 60 * 1000);
  const json = JSON.stringify(traces);
  assert.ok(traces.length === 1 && json.length > 100, 'the control: a trace was written');
  assert.ok(!json.includes(SECRET), 'nothing the stream carried as content reaches the trace');
  const s = traces[0].entries.find((x) => x.sub === true);
  assert.deepEqual(s.blocks, ['tool_use']);
  // A type that is not a plain word is kept as '?', so a value never rides in as a "type".
  assert.deepEqual(ss.traceShapeOf({ type: 'user ' + SECRET, message: { content: [{ type: SECRET + ' x' }] } }),
    { kind: '?', blocks: ['?'] });
});

test('#10083: the trace is bounded, and a window that fell out of it is said to be cut', () => {
  const { pub, to, traces } = rig();
  to(10); pub.wrote();
  to(20); pub.event(init);
  to(30); pub.event(result);
  to(40); pub.wrote();                              // reported at the deadline
  // A flood of shapes that differ each time (two that alternate), so the run cannot be folded into one entry.
  for (let n = 0; n < ss.TRACE_MAX + 50; n += 1) pub.event(n % 2 ? { type: 'rate_limit_event' } : { type: 'stream_event' });
  to(10 * 60 * 1000);
  const t = traces[0];
  assert.ok(t.entries.length <= ss.TRACE_MAX, 'never more than TRACE_MAX');
  assert.equal(t.cut, true, 'the write the report is about fell out of the ring, and it says so');
});

test('#10083: no report, no trace written; a new process starts an empty trace', () => {
  const { pub, to, traces } = rig();
  to(33); pub.wrote();
  to(89); pub.event(init); pub.event(reply); pub.event(result);
  to(10 * 60 * 1000);
  assert.equal(traces.length, 0, 'a message that ran makes no trace');
  pub.started(11200, 'sid-2');
  to(10 * 60 * 1000 + 10); pub.wrote();
  to(30 * 60 * 1000);
  assert.equal(traces.length, 1);
  assert.deepEqual(traces[0].entries.map((x) => x.kind), ['started', 'wrote', 'deadline'], 'only the new process\'s entries');
});

test('#10083: the default writer puts it where traceFor reads it, and the diagnostics file carries it per agent', () => {
  const { pub, to } = rig({ writeTrace: undefined });
  to(33); pub.wrote();
  to(10 * 60 * 1000);
  const t = ss.traceFor('homer');
  assert.ok(t && Array.isArray(t.entries) && t.entries.length === 3, 'read back from ' + ss.tracePath('homer'));
  assert.equal(ss.traceFor('nobody'), null);
  const file = diagnostics.build({ cards: cardsFor('homer', 'other'),
    // kosmos#10918: the rig's own time, not today's: the trace is made on the fixture's 12-05 clock, and one read a week
    // later is (rightly) carried as old.
    readStallTrace: (n) => ss.traceFor(n), now: new Date(Date.parse('2026-12-05T12:37:57.500Z') + 10 * 60 * 1000) });
  assert.deepEqual(file.agents[0].stallTrace.entries.map((x) => x.kind), ['started', 'wrote', 'deadline']);
  assert.equal(file.agents[1].stallTrace, null);
  const thrown = diagnostics.build({ cards: cardsFor('homer'), readStallTrace: () => { throw new Error('x'); } });
  assert.deepEqual(thrown.agents[0].stallTrace, { unreadable: true });
});

test('#10083 review 1: the window starts a second before the report\'s message, and is not called cut when it is whole', () => {
  const { pub, to, traces } = rig();
  to(10); pub.wrote();
  to(20); pub.event(init); pub.event(reply);
  to(30); pub.event(result);                        // the first message ran
  for (let n = 0; n < ss.TRACE_MAX + 50; n += 1) pub.event(n % 2 ? { type: 'rate_limit_event' } : { type: 'stream_event' });
  to(60 * 1000); pub.wrote();                       // a minute later, into an idle agent: reported
  to(20 * 60 * 1000);
  const t = traces[0];
  assert.equal(t.since, '2026-12-05T12:38:57.500Z');
  assert.deepEqual(t.entries.map((x) => x.kind).slice(1), ['wrote', 'deadline'], 'nothing more from before the window');
  assert.ok(['stream_event', 'rate_limit_event'].includes(t.entries[0].kind), 'review 2 W4: the one entry just before it, for context');
  assert.equal(t.cut, undefined, 'the ring dropped entries, but none from the window');
});

test('#10083 review 1 W4: a run of one shape that changes nothing is one entry with its count and last time', () => {
  const { pub, to, traces } = rig();
  to(10); pub.wrote();
  for (let n = 0; n < 1000; n += 1) { to(11 + n); pub.event({ type: 'rate_limit_event' }); }
  to(20 * 60 * 1000);
  const runs = traces[0].entries.filter((x) => x.kind === 'rate_limit_event');
  assert.equal(runs.length, 1);
  assert.equal(runs[0].n, 1000);
  assert.equal(runs[0].last, '2026-12-05T12:37:58.510Z');
  assert.equal(traces[0].entries[1].kind, 'wrote', 'the write the report is about is still there');
});

test('#10083 review 2 W6: the trace is written after the report and its log line, and a writer that throws costs neither', () => {
  const order = [];
  const { pub, to } = rig({ onUnstarted: () => order.push('told'), writeTrace: () => { order.push('trace'); throw new Error('disk'); } });
  to(33); pub.wrote();
  to(10 * 60 * 1000);
  assert.deepEqual(order, ['told', 'trace']);
});

test('#10083 review 2: traceFor refuses an oversized file and trims a long one; diagnostics shortens an old trace', () => {
  const p = ss.tracePath('big');
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify({ entries: [], pad: 'x'.repeat(1600 * 1024) }));
  assert.deepEqual(ss.traceFor('big'), { tooLarge: true, entries: [] });
  const tooBig = diagnostics.build({ cards: cardsFor('big'), readStallTrace: (n) => ss.traceFor(n), now: new Date() });
  assert.deepEqual(tooBig.agents[0].stallTrace, { tooLarge: true }, 'review 6: said as too large, not as old');
  fs.writeFileSync(p, JSON.stringify({ made: '2026-11-01T00:00:00.000Z', since: '2026-11-01T00:00:00.000Z', count: 2,
    entries: Array.from({ length: ss.TRACE_MAX + 10 }, (_, n) => ({ kind: 'wrote', n })) }));
  const t = ss.traceFor('big');
  assert.equal(t.entries.length, ss.TRACE_MAX);
  assert.equal(t.entries[0].n, 10, 'the newest are kept');
  assert.equal(t.cut, true, 'review 7: a trimmed file says so');
  const now = new Date('2026-11-05T00:00:00.000Z');
  const recent = diagnostics.build({ cards: cardsFor('big'), readStallTrace: (n) => ss.traceFor(n), now });
  assert.equal(recent.agents[0].stallTrace.entries.length, ss.TRACE_MAX);
  const later = diagnostics.build({ cards: cardsFor('big'), readStallTrace: (n) => ss.traceFor(n), now: new Date('2026-11-20T00:00:00.000Z') });
  assert.deepEqual(later.agents[0].stallTrace, { made: '2026-11-01T00:00:00.000Z', since: '2026-11-01T00:00:00.000Z', count: 2, entries: ss.TRACE_MAX, old: true });
});

test('#10083 review 3 W1: an alternating flood that cannot fold never pushes the reported write out of the ring', () => {
  const { pub, to, traces } = rig();
  const subUse = { type: 'assistant', parent_tool_use_id: 'p', message: { content: [{ type: 'tool_use', id: 'a', name: 'Bash', input: {} }] } };
  const subRes = { type: 'user', parent_tool_use_id: 'p', message: { content: [{ type: 'tool_result', tool_use_id: 'a', content: '' }] } };
  to(10); pub.wrote();
  for (let n = 0; n < ss.TRACE_MAX + 100; n += 1) { to(11 + n); pub.event(n % 2 ? subRes : subUse); }
  to(20 * 60 * 1000);
  const t = traces[0];
  assert.ok(t.entries.length <= ss.TRACE_MAX);
  assert.equal(t.entries.filter((x) => x.kind === 'wrote').length, 1, 'the reported write is kept');
  assert.equal(t.cut, true, 'and the events that went are said');
});

test('#10083 review 3: told and reportEnded are noted, and the window keeps the entry before it', () => {
  const { pub, to, traces } = rig();
  to(10); pub.wroteUntracked();
  to(20); pub.event(init); pub.event(reply); pub.event(result);   // the told line's own turn
  to(30); pub.wrote();
  to(300100); pub.event(init); pub.event(reply); pub.event(result);   // reported, then started late
  to(310000); pub.wrote();
  to(310050); pub.event(init); pub.event(reply); pub.event(result);   // a later message runs: the report ends at its hold
  to(500000); pub.wrote();                                           // never starts: a second report
  to(900000);
  assert.equal(traces.length, 2);
  assert.ok(traces[0].entries.some((x) => x.kind === 'told'), 'wroteUntracked is in the first trace');
  assert.deepEqual(traces[1].entries.map((x) => x.kind), ['reportEnded', 'wrote', 'deadline'],
    'the second window: the earlier report ending (the entry before it, for context), then its own write');
  assert.equal(traces[1].count, 1, 'a fresh report, not merged');
});

test('#10083 review 3: a report carried from an earlier process is cut, since its write is not in this trace', () => {
  const { pub, to, traces } = rig();
  to(10); pub.wrote();
  to(100); pub.stopped();
  pub.started(11300, 'sid-3');
  to(200); pub.wrote();
  to(20 * 60 * 1000);
  assert.equal(traces.length, 1);
  assert.equal(traces[0].since, '2026-12-05T12:37:57.510Z', 'the carried write is the report\'s since');
  assert.equal(traces[0].cut, true);
  assert.deepEqual(traces[0].entries.map((x) => x.kind), ['started', 'wrote', 'deadline']);
});

test('#10083 review 3: one shape whose reader state changed is two entries, not one folded run', () => {
  const { pub, to, traces } = rig();
  const callA = { type: 'assistant', message: { content: [{ type: 'tool_use', id: 'a', name: 'Bash', input: {} }] } };
  const callB = { type: 'assistant', message: { content: [{ type: 'tool_use', id: 'b', name: 'Bash', input: {} }] } };
  to(10); pub.wrote();
  to(20); pub.event(init); pub.event(callA); pub.event(callB);   // the same shape; open calls 1, then 2
  to(30); pub.event(result);
  to(40); pub.wrote();
  to(20 * 60 * 1000);
  const calls = traces[0].entries.filter((x) => x.kind === 'assistant');
  assert.deepEqual(calls.map((x) => [x.n || 1, x.after.openCalls]), [[1, 1], [1, 2]]);
});

test('#10083 review 3 NIT 1: a trace whose age cannot be read is carried as old', () => {
  const file = diagnostics.build({ cards: cardsFor('h'), now: new Date(),
    readStallTrace: () => ({ made: 'garbage', since: 'x', count: 1, entries: [{ kind: 'wrote' }] }) });
  assert.deepEqual(file.agents[0].stallTrace, { made: 'garbage', since: 'x', count: 1, entries: 1, old: true });
});

test('#10083 review 4 B1: a long-lived process\'s finished writes never crowd out the window\'s events', () => {
  const { pub, to, traces } = rig();
  let ms = 10;
  for (let n = 0; n < 600; n += 1) {   // 600 ordinary messages, each run in its own turn
    to(ms); pub.wrote(); to(ms + 5); pub.event(init); pub.event(reply); pub.event(result); ms += 20;
  }
  to(ms + 1000); pub.wrote();                         // the one that never starts
  for (let n = 0; n < 200; n += 1) { to(ms + 1001 + n); pub.event(n % 2 ? { type: 'rate_limit_event' } : { type: 'stream_event' }); }
  to(ms + 30 * 60 * 1000);
  const t = traces[0];
  const kinds = t.entries.map((x) => x.kind);
  assert.equal(kinds.filter((k) => k === 'stream_event' || k === 'rate_limit_event').length, 200, 'every event in the window is kept');
  assert.equal(kinds[kinds.length - 1], 'deadline');
  assert.equal(t.cut, undefined, 'nothing in the window was dropped, and the trace says so truthfully');
});

test('#10083 review 4 W1: a gap in the middle of the window is said, not only one at its head', () => {
  const { pub, to, traces } = rig();
  to(10); pub.wrote();                               // waits: kept
  for (let n = 0; n < ss.TRACE_MAX + 20; n += 1) { to(11 + n); pub.event(n % 2 ? { type: 'rate_limit_event' } : { type: 'stream_event' }); }
  to(20 * 60 * 1000);
  const t = traces[0];
  assert.equal(t.entries[0].kind === 'started' || t.entries[0].kind === 'wrote', true, 'the head is still the old entries');
  assert.equal(t.cut, true, 'events from inside the window left, so it is cut');
});

test('#10083 review 5 W1, review 7: traces share a budget; over it the newest entries that fit go, marked cut', () => {
  // Entries shaped as the publisher writes them (a nested `after`), so indentation counts as it does for real (review 8).
  const after = { open: true, waiting: 1, ready: 0, queued: 1, behind: 0, reported: 0, due: false, openCalls: 2, opened: true,
    told: false, state: 'busy', report: { since: '2026-12-05T12:37:57.942Z', count: 1 }, reportRan: false, needsWrite: false,
    wroteAfterReport: false, lastResultAt: '2026-12-05T12:37:57.900Z' };
  const big = { made: new Date().toISOString(), since: 'x', count: 1, entries: Array.from({ length: 1200 }, (_, n) =>
    ({ at: '2026-12-05T12:38:00.000Z', kind: 'assistant', sub: true, blocks: ['tool_use', 'text', 'thinking'], n, after })) };
  const cards = cardsFor('a0', 'a1', 'a2', 'a3', 'a4', 'a5');
  const file = diagnostics.build({ cards, now: new Date(), readStallTrace: () => big });
  const traces = file.agents.map((a) => a.stallTrace);
  const whole = traces.filter((x) => Array.isArray(x.entries) && x.cut !== true).length;
  const tails = traces.filter((x) => Array.isArray(x.entries) && x.cut === true);
  assert.ok(whole >= 1 && tails.length + traces.filter((x) => x.overBudget).length === 6 - whole, JSON.stringify(traces.map((x) => x.cut || x.overBudget || 'whole')));
  assert.ok(tails.length >= 1, 'at least one trace is carried as its newest entries');
  for (const x of tails) {
    assert.equal(x.entries[x.entries.length - 1].n, 1199, 'a cut trace keeps its newest entries');
    assert.equal(x.trimmed, 1200 - x.entries.length);
  }
  // Each carried trace measured on its own, as the budget counts: together never over it.
  const counted = traces.filter((x) => Array.isArray(x.entries)).reduce((sum, x) => sum + Buffer.byteLength(JSON.stringify(x, null, 2)), 0);
  assert.ok(counted <= 4 * 1024 * 1024, counted + ' bytes');
});
