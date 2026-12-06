'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#4273: CI fails a run that leaves them)
/* kosmos#10152: a phone notification (needs_you) when a repeating task starts waiting on the person for a missed run, one
 * per task per missed run, and its ack once the task no longer waits (missedtell.missedPushOwed, missedPushSweep).
 *   node --test engine/missedpush-10152.test.js */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

process.env.AGENT_WORKFORCE_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-mp10152-data-'));
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-mp10152-proj-'));

const test = require('node:test');
const assert = require('node:assert/strict');
const mt = require('./missedtell');

const H = 60 * 60 * 1000;
const D = 24 * H;
const NOW = new Date(2026, 11, 1, 12, 0).getTime();   // noon, so the 9am slots are plainly before it
const iso = (ms) => new Date(ms).toISOString();
const daily = (o) => ({ number: 4, repeat: { every: 'day', at: '09:00' }, createdAt: iso(NOW - 60 * D), repeatSetAt: iso(NOW - 60 * D),
  lastRunAt: iso(NOW - 3 * D), parts: [{ id: 1, who: 'ada-1' }], ...o });
const ASLEEP = [{ from: NOW - 2.5 * D, to: NOW - H }];   // the computer asleep over the last two 9am slots
const AWAKE_ONLY = [{ from: NOW - 40 * D, to: NOW - 39 * D }];

/* An in-memory store: the sweep writes through `mutate`, and the next sweep reads what it wrote. */
function store(tasks, extra = {}) {
  const list = [{ id: 'garden', name: 'Garden', tasks, ...extra }];
  return { list, mutate: (id, fn) => { const i = list.findIndex((p) => p.id === id); list[i] = fn(list[i]); } };
}
function run(st, now = NOW, downs = ASLEEP, { reached = true } = {}) {
  const sent = [];
  const acks = [];
  const out = mt.missedPushSweep({ projects: st.list, now, downs, mutate: st.mutate,
    happened: (ev) => { sent.push(ev); return reached; }, acked: (id) => { acks.push(id); return true; },
    nameOf: (sn) => (sn === 'ada-1' ? 'Ada' : sn) });
  return { sent, acks, out, task: st.list[0].tasks[0] };
}

test('#10152: a task put on the person by a missed run sends one needs_you, named for its holder and project', () => {
  const st = store([daily()]);
  const r = run(st);
  assert.equal(r.sent.length, 1);
  const ev = r.sent[0];
  assert.equal(ev.kind, 'needs_you');
  assert.equal(ev.agent, 'Ada');
  assert.equal(ev.session, 'ada-1');
  assert.equal(ev.project, 'Garden');
  assert.equal(ev.levelProjectId, 'garden');
  assert.match(ev.id, /^missedrun:\d{4}-\d\d-\d\dT[\d:.]+Z:garden#4$/);
  assert.equal(r.task.missedPushId, ev.id);
  assert.ok(Date.parse(r.task.missedPushAt) < NOW);
  assert.deepEqual(r.acks, []);
});

test('#10152: the next sweeps send nothing more for the same missed run', () => {
  const st = store([daily()]);
  run(st);
  const again = run(st, NOW + 60 * 1000);
  assert.deepEqual(again.sent, []);
  assert.deepEqual(again.acks, []);
});

test('#10152: a miss while Kosmos was running is not sent (control: the same task, asleep, is)', () => {
  assert.deepEqual(run(store([daily()]), NOW, AWAKE_ONLY).sent, []);
  assert.equal(run(store([daily()]), NOW, ASLEEP).sent.length, 1);
});

test('#10152: once the task runs, the push is acked and forgotten', () => {
  const st = store([daily()]);
  const first = run(st);
  st.list[0].tasks[0] = { ...st.list[0].tasks[0], lastRunAt: iso(NOW + 5 * 60 * 1000) };
  const after = run(st, NOW + 10 * 60 * 1000);
  assert.deepEqual(after.sent, []);
  assert.deepEqual(after.acks, [first.sent[0].id]);
  assert.equal(after.task.missedPushId, undefined);
  assert.deepEqual(run(st, NOW + 11 * 60 * 1000).acks, [], 'acked once, not every minute');
});

test('#10152: Leave it (repeatMissedLeftAt) acks the push', () => {
  const st = store([daily()]);
  const first = run(st);
  st.list[0].tasks[0] = { ...st.list[0].tasks[0], repeatMissedLeftAt: first.task.missedPushAt };
  const after = run(st, NOW + 60 * 1000);
  assert.deepEqual(after.sent, []);
  assert.deepEqual(after.acks, [first.sent[0].id]);
});

test('#10152: a paused project sends nothing, and a push already sent is acked', () => {
  assert.deepEqual(run(store([daily()], { paused: true })).sent, []);
  const st = store([daily()]);
  const first = run(st);
  st.list[0] = { ...st.list[0], paused: true };
  assert.deepEqual(run(st, NOW + 60 * 1000).acks, [first.sent[0].id]);
});

test('#10152: a later missed run sends again and acks the earlier push', () => {
  const st = store([daily()]);
  const first = run(st);
  const LATER = NOW + 2 * D;   // two more 9am slots, missed in a second long sleep
  const later = run(st, LATER, [...ASLEEP, { from: NOW + 0.5 * D, to: LATER - H }]);
  assert.equal(later.sent.length, 1);
  assert.notEqual(later.sent[0].id, first.sent[0].id);
  assert.deepEqual(later.acks, [first.sent[0].id]);
});

test('#10152: a send that reached no phone still records the run, so it is never sent late', () => {
  const st = store([daily()]);
  const r = run(st, NOW, ASLEEP, { reached: false });
  assert.equal(r.out.sent, 0);
  assert.ok(r.task.missedPushAt);
  assert.deepEqual(run(st, NOW + 60 * 1000).sent, []);
});

test('#10152: a task the person reviews (#4787) sends too; a task nobody is on does not', () => {
  const reviewed = daily({ repeatReviewerPerson: true, repeatReviewerSetAt: iso(NOW - 30 * D) });
  assert.equal(run(store([reviewed]), NOW, []).sent.length, 1);
  assert.deepEqual(run(store([daily({ parts: [] })])).sent, []);
});

test('#10152: the board runs the sweep each minute with the phone sender and its ack', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const start = src.indexOf('const missedTellTick = setInterval(');
  assert.ok(start > 0, 'the minute timer is where it was');
  const body = src.slice(start, src.indexOf('}, 60000);', start));
  assert.match(body, /missedtell\.missedPushSweep\(\{/);
  assert.match(body, /happened: \(ev\) => phonenotify\.happened\(ev\)/);
  assert.match(body, /acked: \(id\) => phonenotify\.acked\(id\)/);
  assert.match(body, /require\('\.\/engine\/boardup'\)\.downs\(at\)/);
});
