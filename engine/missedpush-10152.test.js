'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#4273: CI fails a run that leaves them)
/* kosmos#10152: a phone notification (needs_you) when a repeating task starts waiting on the person for a missed run, once
 * per stall and at most one an hour per task, and its ack once the task no longer waits (missedtell.missedPushOwed,
 * missedPushSweep, missedPushTick).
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
  lastRunAt: iso(NOW - D + H), parts: [{ id: 1, who: 'ada-1' }], ...o });
/* kosmos#11034: last run yesterday at 1pm, so ONE run (today 9am) is missed: two in a row would go to the person while
   Kosmos ran too (missedtell.unreviewedMissedRepeat), and these cases are about the sleep. */
const ASLEEP = [{ from: NOW - D + 2 * H, to: NOW - H }];   // asleep from after that run until an hour ago, over today's 9am (kosmos#11034 review 5)
const AWAKE_ONLY = [{ from: NOW - 40 * D, to: NOW - 39 * D }];

/* An in-memory store: the sweep writes through `mutate`, and the next sweep reads what it wrote. */
function store(tasks, extra = {}) {
  const list = [{ id: 'garden', name: 'Garden', tasks, ...extra }];
  return { list, mutate: (id, fn) => { const i = list.findIndex((p) => p.id === id); list[i] = fn(list[i]); } };
}
function run(st, now = NOW, downs = ASLEEP, { reached = true, ackOk = true, seed = false } = {}) {
  const sent = [];
  const acks = [];
  const out = mt.missedPushSweep({ projects: st.list, now, downs, mutate: st.mutate, seed,
    happened: (ev) => { sent.push(ev); return reached; }, acked: (id) => { acks.push(id); return ackOk; },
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
  assert.equal(ev.missed, true, 'its own cooldown class (board-side flag)');
  assert.match(ev.id, /^missedrun:\d{4}-\d\d-\d\dT[\d:.]+Z:[0-9a-z]+:4:garden$/);
  // The stall's minute and the task number come before the project id, so a cut to the coordinator's 120 takes only
  // the end of a long project id.
  const two = [run(store([daily()]), NOW).sent[0].id, run(store([daily()]), NOW + 5 * 60 * 1000).sent[0].id]
    .map((id) => id.slice(0, id.lastIndexOf(':garden')));   // everything before the project id
  assert.ok(two.every((x) => x.length < 60), 'well inside 120, whatever the project id');
  assert.notEqual(two[0], two[1], 'two stalls differ before the project id');
  const other = run(store([daily({ number: 5 })]), NOW).sent[0].id;
  assert.notEqual(other.slice(0, other.lastIndexOf(':garden')), two[0], 'and two tasks do too');
  assert.equal(r.task.missedPushId, ev.id);
  assert.equal(r.task.missedPushSent, true);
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
  assert.equal(after.task.missedPushSent, undefined);
  assert.deepEqual(run(st, NOW + 11 * 60 * 1000).acks, [], 'acked once, not every minute');
});

test('#10152: Leave it (repeatMissedLeftAt) acks the push', () => {
  const st = store([daily()]);
  const first = run(st);
  st.list[0].tasks[0] = { ...st.list[0].tasks[0], repeatMissedLeftAt: iso(require('./taskrepeat').missedRuns(st.list[0].tasks[0], NOW).lastAt) };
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

test('#10152: once per stall: a later missed run in the same stall sends nothing more', () => {
  const st = store([daily()]);
  run(st);
  const LATER = NOW + 2 * D;   // two more 9am slots missed, still no run
  const later = run(st, LATER, [{ from: NOW - 2.5 * D, to: LATER - H }]);
  assert.deepEqual(later.sent, []);
  assert.deepEqual(later.acks, []);
});

test('#10152: a new stall after a run sends again', () => {
  const st = store([daily()]);
  const first = run(st);
  st.list[0].tasks[0] = { ...st.list[0].tasks[0], lastRunAt: iso(NOW + 5 * 60 * 1000) };
  run(st, NOW + 10 * 60 * 1000);   // ran: acked and cleared
  const LATER = NOW + 3 * D;
  const again = run(st, LATER, [{ from: NOW + 0.5 * D, to: LATER - H }]);
  assert.equal(again.sent.length, 1);
  assert.notEqual(again.sent[0].id, first.sent[0].id);
});

test('#10152: a person-reviewed task that repeats every 15 minutes, stalled all night, buzzes once', () => {
  const every15 = daily({ repeat: { every: 'minutes', n: 15 }, repeatReviewerPerson: true, repeatReviewerSetAt: iso(NOW - 30 * D),
    lastRunAt: iso(NOW - 10 * H) });
  const st = store([every15]);
  let n = 0;
  for (let m = 0; m < 12 * 4; m += 1) n += run(st, NOW + m * 15 * 60 * 1000, []).sent.length;
  assert.equal(n, 1);
});

test('#10152: the first sweep after an update records what already waits and sends nothing; a later stall sends', () => {
  const st = store([daily()]);
  const seeded = run(st, NOW, ASLEEP, { seed: true });
  assert.deepEqual(seeded.sent, []);
  assert.ok(seeded.task.missedPushId, 'recorded');
  assert.deepEqual(run(st, NOW + 60 * 1000).sent, [], 'not sent on the next sweep either');
  st.list[0].tasks[0] = { ...st.list[0].tasks[0], lastRunAt: iso(NOW + 5 * 60 * 1000) };
  assert.deepEqual(run(st, NOW + 10 * 60 * 1000).acks, [], 'nothing went out, so nothing is acked');
});

test('#10152: an ack the board could not hand over is tried again, then let go', () => {
  const st = store([daily()]);
  const first = run(st);
  st.list[0].tasks[0] = { ...st.list[0].tasks[0], lastRunAt: iso(NOW + 5 * 60 * 1000) };
  for (let i = 1; i < mt.MAX_ACK_TRIES; i += 1) {
    const r = run(st, NOW + (10 + i) * 60 * 1000, ASLEEP, { ackOk: false });
    assert.deepEqual(r.acks, [first.sent[0].id]);
    assert.equal(r.task.missedPushId, first.sent[0].id, 'kept for the next try');
  }
  const last = run(st, NOW + 30 * 60 * 1000, ASLEEP, { ackOk: false });
  assert.equal(last.task.missedPushId, undefined, 'let go after MAX_ACK_TRIES');
});

test('#10152: the pushes a removed project still owes are found for its removal to ack', () => {
  const st = store([daily(), daily({ number: 5, parts: [] })]);   // kosmos#11974: the task nobody is on sends too
  const first = run(st);
  assert.deepEqual(mt.sentPushIds(st.list), first.sent.map((s) => s.id));
  assert.equal(first.sent.length, 2);
  assert.deepEqual(mt.sentPushIds([{ id: 'x', tasks: [{ missedPushId: 'missedrun:a', missedPushSent: undefined }] }]), [], 'not one never sent');
});

test('#10152: a missed-run push keeps its own cooldown, apart from the agent\'s own needs_you', () => {
  const pn = require('./phonenotify');
  assert.equal(pn.routeFor({ kind: 'needs_you', session: 'ada-1', missed: true }).cls, 'needs_you_missed');
  assert.equal(pn.routeFor({ kind: 'needs_you', session: 'ada-1' }).cls, 'needs_you');
});

test('#10152: a send that reached no phone still records the run, so it is never sent late', () => {
  const st = store([daily()]);
  const r = run(st, NOW, ASLEEP, { reached: false });
  assert.equal(r.out.sent, 0);
  assert.ok(r.task.missedPushId);
  assert.equal(r.task.missedPushSent, undefined);
  assert.deepEqual(run(st, NOW + 60 * 1000).sent, []);
});

test('#10152: a task the person reviews (#4787) sends too; kosmos#11974: so does a task nobody is on, named Kosmos', () => {
  const reviewed = daily({ repeatReviewerPerson: true, repeatReviewerSetAt: iso(NOW - 30 * D) });
  assert.equal(run(store([reviewed]), NOW, []).sent.length, 1);
  const nobody = run(store([daily({ parts: [] })])).sent;
  assert.equal(nobody.length, 1);
  assert.equal(nobody[0].agent, 'Kosmos', 'not the phone\'s "An agent" fallback');
  assert.equal(run(store([daily()])).sent[0].agent === 'Kosmos', false, 'CONTROL: a task someone is on names its agent');
});

test('#10152: the board runs the sweep each minute with the phone sender and its ack', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const start = src.indexOf('const missedTellTick = setInterval(');
  assert.ok(start > 0, 'the minute timer is where it was');
  const body = src.slice(start, src.indexOf('}, 60000);', start));
  assert.match(body, /missedtell\.missedPushTick\(\{/);
  assert.match(body, /readDowns: \(\) => require\('\.\/engine\/boardup'\)\.read\(\)/);
  assert.match(body, /seedMark: path\.join\(store\.ROOT, 'missedpush-seeded-11974'\)/);   // kosmos#11974: a new mark for the widened rule's first sweep
  assert.match(body, /happened: \(ev\) => phonenotify\.happened\(ev\)/);
  assert.match(body, /acked: \(id\) => phonenotify\.acked\(id\)/);
  const del = src.slice(src.indexOf("if (proj && req.method === 'DELETE')"));
  assert.match(del.slice(0, 3000), /missedtell\.sentPushIds\([\s\S]*projects\.remove\(id\);\s*try \{ filepreview\.sweep\(\); \}[^\n]*\n\s*for \(const pid of missedPushes\) \{ try \{ phonenotify\.acked\(pid\)/);
});

test('#10152: why the sweep checks the record: a damaged down-time file reads as no down times; no file is a record', () => {
  const boardup = require('./boardup');
  assert.ok(boardup.read(), 'no file yet: an empty record, so a new board is not skipped');
  fs.mkdirSync(path.dirname(boardup.file()), { recursive: true });
  fs.writeFileSync(boardup.file(), '{ not json');
  assert.equal(boardup.read(), null, 'damaged: null, which the board skips on');
  assert.deepEqual(boardup.downs(NOW + 7 * D), [], 'while downs() reads it as none');
  assert.deepEqual(run(store([daily()]), NOW, []).sent, [], 'and a sleep-missed task then looks dealt with');
});

test('#10152: a task that runs late now and then buzzes at most once an hour, and a held-back stall is not sent late', () => {
  const every15 = daily({ repeat: { every: 'minutes', n: 15 }, repeatReviewerPerson: true, repeatReviewerSetAt: iso(NOW - 30 * D),
    lastRunAt: iso(NOW - 2 * H) });
  const st = store([every15]);
  const M = 60 * 1000;
  const sentAt = [];
  for (let m = 0; m < 4 * 12; m += 1) {   // twelve hours: a new stall every 15 minutes
    const at = NOW + m * 15 * M;
    if (run(st, at, []).sent.length) sentAt.push(at);
    assert.deepEqual(run(st, at + M, []).sent, [], 'a stall held back by the hour is not sent a minute later');
    st.list[0].tasks[0] = { ...st.list[0].tasks[0], lastRunAt: iso(at + 2 * M) };
    run(st, at + 3 * M, []);   // ran: the stall ends
    st.list[0].tasks[0] = { ...st.list[0].tasks[0], lastRunAt: iso(at + 2 * M - 2 * H) };   // then late again
  }
  assert.equal(sentAt.length, 12, 'one an hour over twelve hours');
  for (let k = 1; k < sentAt.length; k += 1) assert.ok(sentAt[k] - sentAt[k - 1] >= H, 'an hour apart');
});

test('#10152: the minute step skips on an unreadable down-time record, seeds once, and uses the record\'s down times', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-mp10152-tick-'));
  const seedMark = path.join(dir, 'missedpush-seeded');
  const st = store([daily()]);
  const sent = [];
  const tick = (now, rec, mark = seedMark) => mt.missedPushTick({ projects: st.list, now, readDowns: () => rec, seedMark: mark, mutate: st.mutate,
    happened: (ev) => { sent.push(ev); return true; }, acked: () => true, nameOf: (x) => x });
  const asleep = { downs: ASLEEP.map((d) => ({ from: iso(d.from), to: iso(d.to) })) };
  assert.equal(tick(NOW, null), null, 'unreadable: skipped');
  assert.equal(fs.existsSync(seedMark), false, 'and not seeded');
  assert.equal(tick(NOW, asleep, path.join(dir, 'no-such-dir', 'mark')), null, 'a mark that cannot be written: skipped');
  assert.equal(st.list[0].tasks[0].missedPushId, undefined, 'nothing recorded');
  assert.deepEqual(tick(NOW, asleep), { sent: 0, acked: 0 }, 'first sweep: seeded');
  assert.ok(fs.existsSync(seedMark));
  assert.ok(st.list[0].tasks[0].missedPushId, 'recorded unsent');
  const st2 = store([daily()]);
  const r = mt.missedPushTick({ projects: st2.list, now: NOW, readDowns: () => asleep, seedMark, mutate: st2.mutate,
    happened: (ev) => { sent.push(ev); return true; }, acked: () => true, nameOf: (x) => x });
  assert.equal(r.sent, 1, 'after the seed, a stall asleep in the record sends');
  const st3 = store([daily()]);
  assert.equal(mt.missedPushTick({ projects: st3.list, now: NOW, readDowns: () => ({ downs: [] }), seedMark, mutate: st3.mutate,
    happened: () => true, acked: () => true, nameOf: (x) => x }).sent, 0, 'control: a record with no down times does not');
});

test('#10152: every other way a task stops waiting acks the push: hold, close, archive, no person review', () => {
  /* kosmos#11974: losing its holder no longer ends the wait (a task nobody is on waits on the person too), so it is
     no longer one of these ways; the next test checks it keeps the push. */
  const ways = {
    hold: (t) => ({ ...t, onHold: true }),
    close: (t) => ({ ...t, isClosed: true, closedAt: iso(NOW) }),
  };
  for (const [name, change] of Object.entries(ways)) {
    const st = store([daily()]);
    const first = run(st);
    st.list[0].tasks[0] = change(st.list[0].tasks[0]);
    assert.deepEqual(run(st, NOW + 60 * 1000).acks, [first.sent[0].id], name);
  }
  const st = store([daily()]);
  const first = run(st);
  st.list[0] = { ...st.list[0], archived: true };
  assert.deepEqual(run(st, NOW + 60 * 1000).acks, [first.sent[0].id], 'archive');
  const rv = store([daily({ repeatReviewerPerson: true, repeatReviewerSetAt: iso(NOW - 30 * D) })]);
  const rfirst = run(rv, NOW, []);
  rv.list[0].tasks[0] = { ...rv.list[0].tasks[0], repeatReviewerPerson: false };
  assert.deepEqual(run(rv, NOW + 60 * 1000, []).acks, [rfirst.sent[0].id], 'person review turned off');
});

test('kosmos#11974: a task whose holder leaves it keeps waiting on the person: its push is not acked, and none is sent again', () => {
  const st = store([daily()]);
  const first = run(st);
  assert.equal(first.sent.length, 1);
  st.list[0].tasks[0] = { ...st.list[0].tasks[0], parts: [] };
  const next = run(st, NOW + 60 * 1000);
  assert.deepEqual(next.acks, [], 'acked as if it had stopped waiting');
  assert.deepEqual(next.sent, [], 'sent again for the same stall');
});

test('#10152: an ack still being retried when the task waits again is finished first, then the new stall is sent', () => {
  const st = store([daily()]);
  const first = run(st);
  st.list[0].tasks[0] = { ...st.list[0].tasks[0], lastRunAt: iso(NOW + 5 * 60 * 1000) };
  run(st, NOW + 10 * 60 * 1000, ASLEEP, { ackOk: false });   // ran; the ack fails and is kept
  const LATER = NOW + 3 * D;
  const downs = [{ from: NOW + 0.5 * D, to: LATER - H }];
  const retry = run(st, LATER, downs);   // waiting again: the earlier ack goes first
  assert.deepEqual(retry.acks, [first.sent[0].id]);
  assert.deepEqual(retry.sent, []);
  const next = run(st, LATER + 60 * 1000, downs);
  assert.equal(next.sent.length, 1, 'then the new stall');
  assert.notEqual(next.sent[0].id, first.sent[0].id);
});

test('#10152: a stall that ends and comes back for the same missed slot gets a new id, an hour on', () => {
  const st = store([daily()]);
  const first = run(st);
  st.list[0] = { ...st.list[0], paused: true };
  run(st, NOW + 60 * 1000);   // paused: acked
  st.list[0] = { ...st.list[0], paused: false };
  const back = run(st, NOW + 61 * 60 * 1000);
  assert.equal(back.sent.length, 1);
  assert.notEqual(back.sent[0].id, first.sent[0].id, 'not an id the coordinator has stored');
});

test('#10152: a last push time from the future (the clock went back) does not hold every later push', () => {
  const st = store([daily({ missedPushSentAt: iso(NOW + 5 * H) })]);
  assert.equal(run(st).sent.length, 1);
});

test('#10152: a second project record with the same id is skipped, not sent every sweep', () => {
  const st = store([daily()]);
  st.list.push({ id: 'garden', name: 'Garden', tasks: [daily({ number: 9 })] });
  assert.equal(run(st).sent.length, 1, 'the first record only');
  assert.deepEqual(run(st, NOW + 60 * 1000).sent, [], 'and nothing more on the next sweep');
});

test('#10152: a store that cannot record a send still holds the task to the hourly limit', () => {
  const list = [{ id: 'shed', name: 'Shed', tasks: [daily({ number: 7 })] }];
  const sent = [];
  const once = (now) => mt.missedPushSweep({ projects: list, now, downs: ASLEEP, mutate: () => { throw new Error('read-only'); },
    happened: (ev) => { sent.push(ev); return true; }, acked: () => true, nameOf: (x) => x });
  for (let m = 0; m < 30; m += 1) once(NOW + m * 60 * 1000);
  assert.equal(sent.length, 1);
});
