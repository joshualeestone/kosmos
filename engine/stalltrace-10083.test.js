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

const test = require('node:test');
const assert = require('node:assert/strict');
const store = require('./store');
const ss = require('./win32streamstate');
const diagnostics = require('./diagnostics');
const { assertSandboxedDataRoot } = require('../test-support/data-root-sandbox');

assertSandboxedDataRoot(SANDBOX, [store.ROOT]);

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
  const file = diagnostics.build({ cards: [{ sessionName: 'homer', name: 'Homer' }, { sessionName: 'other', name: 'Other' }],
    readStallTrace: (n) => ss.traceFor(n), now: new Date() });
  assert.deepEqual(file.agents[0].stallTrace.entries.map((x) => x.kind), ['started', 'wrote', 'deadline']);
  assert.equal(file.agents[1].stallTrace, null);
  const thrown = diagnostics.build({ cards: [{ sessionName: 'homer' }], readStallTrace: () => { throw new Error('x'); } });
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
  fs.writeFileSync(p, JSON.stringify({ entries: [], pad: 'x'.repeat(600 * 1024) }));
  assert.deepEqual(ss.traceFor('big'), { tooLarge: true, entries: [] });
  fs.writeFileSync(p, JSON.stringify({ made: '2026-11-01T00:00:00.000Z', since: '2026-11-01T00:00:00.000Z', count: 2,
    entries: Array.from({ length: ss.TRACE_MAX + 10 }, (_, n) => ({ kind: 'wrote', n })) }));
  const t = ss.traceFor('big');
  assert.equal(t.entries.length, ss.TRACE_MAX);
  assert.equal(t.entries[0].n, 10, 'the newest are kept');
  const now = new Date('2026-11-05T00:00:00.000Z');
  const recent = diagnostics.build({ cards: [{ sessionName: 'big' }], readStallTrace: (n) => ss.traceFor(n), now });
  assert.equal(recent.agents[0].stallTrace.entries.length, ss.TRACE_MAX);
  const later = diagnostics.build({ cards: [{ sessionName: 'big' }], readStallTrace: (n) => ss.traceFor(n), now: new Date('2026-11-20T00:00:00.000Z') });
  assert.deepEqual(later.agents[0].stallTrace, { made: '2026-11-01T00:00:00.000Z', since: '2026-11-01T00:00:00.000Z', count: 2, entries: ss.TRACE_MAX, old: true });
});
