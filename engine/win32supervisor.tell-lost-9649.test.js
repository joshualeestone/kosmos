'use strict';
require('../test-support/tmpscope');   // #4273: this file's temp dirs are removed when it exits

/**
 * kosmos#9649 half 1: a Windows Claude agent whose process ended with a message it took in and never ran is TOLD so in
 * its next session. Homer, 12-01 21:17 UTC: a message was placed, Claude Code crashed one second later, the supervisor
 * logged "1 message taken in ... and it ended before running it" and resumed at once, and nothing told the resumed
 * session, so the sender waited 30 minutes.
 *
 * Driven through the real supervisor loop and the real stream-state publisher (its writes recorded, never on disk), with
 * one clock for both. The told line names each lost message by its board header and never carries the message's words.
 *
 *   node --test engine/win32supervisor.tell-lost-9649.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const sup = require('./win32supervisor');
const ss = require('./win32streamstate');

const NOBODY_LIVE = () => [];
/* The ownership record, stubbed: this file never touches a real one. */
const SESSIONS = { record: () => ({ ok: true }), forget: () => ({ ok: true }), read: () => ({}), pruneName: () => ({ ok: true }) };
const T0 = Date.parse('2026-12-01T21:17:30.824Z');
const PERSON = '[message from your operator \u00b7 to answer, run: kosmos reply] the secret plan words';
const COLLEAGUE = '[message from your colleague leo \u00b7 m2 \u00b7 to answer, if it needs one, run: kosmos msg --in-reply-to m2 leo] leo private words';

/* A piped agent that flushes each write at once (the supervisor credits a message on the flush) and can die. */
function flushingChild() {
  const c = new EventEmitter();
  c.pid = 7000 + (flushingChild.n = (flushingChild.n || 0) + 1);   // the stream records a process only with a pid
  c.written = [];
  c.stdin = { destroyed: false, write: (s, cb) => { c.written.push(s); if (typeof cb === 'function') cb(); return true; }, end() { this.destroyed = true; } };
  c.die = (code) => c.emit('exit', code === undefined ? 0 : code);
  return c;
}
const textOf = (line) => JSON.parse(line).message.content[0].text;

function rig() {
  const clock = { t: T0 };
  const kids = [];
  const events = [];
  const told = [];
  const deadlines = [];
  const records = [];
  const stream = ss.publisher('homer', {
    write: (rec) => { records.push(rec); return { ok: true }; }, clear: () => {},
    setTimer: (fn) => { deadlines.push(fn); return null; }, now: () => clock.t, onUnstarted: (u) => told.push(u),
  });
  const h = sup.superviseStreaming({ name: 'homer', cwd: 'C:\\w', runner: 'claude' }, {
    liveReader: NOBODY_LIVE, throttleMs: 0, now: () => clock.t, setTimer: (fn) => fn(),
    retireRun: () => {}, sessions: SESSIONS, stream,
    onEvent: (e) => events.push(e),
    launch: (spec) => { const c = flushingChild(); kids.push(c); return { ok: true, sessionId: 'sid-1', resumed: Boolean(spec.resumeSessionId), child: c }; },
  });
  const turn = () => { stream.event({ type: 'system', subtype: 'init' }); stream.event({ type: 'assistant', message: { content: [] } }); stream.event({ type: 'result', is_error: false }); };
  return { h, kids, events, told, clock, stream, turn, records, fireDeadline: () => { for (const f of deadlines.splice(0)) f(); } };
}
const toldLines = (r) => r.kids.map((k) => k.written.map(textOf).filter((t) => t.startsWith('Kosmos here: your last session'))).flat();

test('#9649: a crash one second after a message was placed tells the resumed session, by header, never the words', () => {
  const r = rig();
  assert.equal(r.h.send(PERSON).ok, true);
  r.clock.t += 1000;
  r.kids[0].die(3);   // Homer's exit code 3 (a Bun segfault), before any turn opened
  assert.equal(r.kids.length, 2, 'premise: resumed');
  assert.deepEqual(r.told, [{ since: new Date(T0).toISOString(), count: 1, lost: true }], 'premise: the stream reports it lost');
  assert.equal(r.kids[1].written.length, 1, 'the resumed session is told once, as its first message');
  const line = textOf(r.kids[1].written[0]);
  assert.match(line, /ended right after 1 message reached it, before it finished with it/);
  assert.ok(line.startsWith('Kosmos here: '), 'opens as every Kosmos line into an agent does');
  assert.ok(line.includes('(reached you ' + new Date(T0).toISOString() + ')'), 'with the time it reached the agent');
  assert.ok(line.includes('[message from your operator \u00b7 to answer, run: kosmos reply]'), 'the header names who sent it and how to answer');
  assert.ok(line.includes('kosmos inbox --since ' + new Date(T0).toISOString()), 'and how to read it');
  assert.ok(line.includes('also in your unanswered count'), "the person's message gets the clause about #9602's count");
  assert.ok(!line.includes('secret plan words'), 'never the words of the message');
  assert.ok(!/\u2014/.test(line), 'no em dash');
  const ev = r.events.find((e) => e.action === 'told-lost');
  assert.ok(ev && ev.count === 1 && /was told of 1 message /.test(ev.because), 'the task log says it was told, with the same count');
  r.h.stop();
});

test('#9649: lost messages of two kinds, and one with no header, are each accounted for', () => {
  const r = rig();
  r.h.send(COLLEAGUE);
  r.clock.t += 100;
  r.h.send('a bare line someone typed');
  r.clock.t += 100;
  r.h.send(PERSON);
  r.clock.t += 500;
  r.kids[0].die(3);
  const line = textOf(r.kids[1].written[0]);
  assert.match(line, /after 3 messages reached it, before it finished with them/);
  assert.ok(line.includes('[message from your colleague leo \u00b7 m2'), "the colleague's header");
  assert.ok(line.includes('[message from your operator'), "the person's header");
  assert.ok(line.includes('1 more with no header Kosmos can name'), 'the bare line is counted, not dropped');
  assert.ok(line.includes('kosmos room <project-id> --post <post-id>') && line.includes('cannot be read again'), 'a reader for each kind');
  assert.ok(!line.includes('leo private words') && !line.includes('a bare line someone typed'), 'never the words');
  r.h.stop();
});

test('#9649 review 1 B3: a message answered between two lost ones is not named; the lost ones are', () => {
  const r = rig();
  const M1 = '[message from your colleague ann \u00b7 m1 \u00b7 to answer] one';
  const M2 = '[message from your colleague bob \u00b7 m2 \u00b7 to answer] two';
  const M3 = '[message from your colleague cy \u00b7 m3 \u00b7 to answer] three';
  r.h.send(M1);
  r.clock.t += 5 * 60 * 1000 + 1;
  r.fireDeadline();   // M1 shows no turn by the deadline: reported
  assert.equal(r.told.length, 1, 'premise: M1 reported by the deadline');
  r.h.send(M2);
  r.turn();   // review 15: an unreported message comes first, so this turn is M2's
  r.clock.t += 60 * 1000;
  r.h.send(M3);
  r.clock.t += 1000;
  r.kids[0].die(3);
  const line = toldLines(r)[0] || '';
  assert.ok(line.includes('ann \u00b7 m1'), 'M1, reported and never run, is named');
  assert.ok(line.includes('cy \u00b7 m3'), 'M3, lost with the process, is named');
  assert.ok(!line.includes('bob \u00b7 m2'), 'M2, which ran, is not');
  assert.match(line, /after 2 messages/);
  assert.ok(!line.includes('also in your unanswered count'), 'no clause about the person when no message is theirs');
  r.h.stop();
});

test('#9649 review 1 S1: a message the deadline reported before the process died is told', () => {
  const r = rig();
  r.h.send(PERSON);
  r.clock.t += 5 * 60 * 1000 + 1;
  r.fireDeadline();
  r.clock.t += 60 * 1000;
  r.kids[0].die(3);
  const lines = toldLines(r);
  assert.equal(lines.length, 1);
  assert.ok(lines[0].includes('[message from your operator'));
  assert.match(lines[0], /ended with 1 message it had taken in and never started on/, 'a deadline-reported message, not lost in a crash, is worded so');
  r.h.stop();
});

test('#9649 review 1 B1: an agent that dies on every write is told twice at most, and the report does not grow', () => {
  const r = rig();
  r.h.send(PERSON);
  for (let i = 0; i < 8; i += 1) { r.clock.t += 1000; r.kids[r.kids.length - 1].die(3); }
  assert.equal(r.kids.length, 9, 'premise: eight deaths, nine processes');
  assert.equal(toldLines(r).length, 2, 'told twice (a second try for a session that died before reading it), then no more');
  const counts = r.told.map((u) => u.count);
  assert.ok(counts.every((c) => c === 1), 'the told line is never counted as a message: ' + counts.join(','));
  r.h.stop();
});

test('#9649 review 1 B2: a told session that dies in its turn on the told line leaves the lost message told once more, then on the card', () => {
  const r = rig();
  r.h.send(PERSON);
  r.clock.t += 1000;
  r.kids[0].die(3);
  r.stream.event({ type: 'system', subtype: 'init' });   // the resumed session opens a turn on the told line ...
  r.clock.t += 500;
  r.kids[1].die(3);                                       // ... and dies in it, before it ends
  const lines = toldLines(r);
  assert.equal(lines.length, 2, 'told again in the next session');
  assert.ok(lines[1].includes('[message from your operator'));
  r.h.stop();
});

test('#9649: CONTROL: a message whose turn ran and finished long before the death is not told', () => {
  const r = rig();
  r.h.send(PERSON);
  r.turn();
  r.clock.t += 60 * 1000;   // well past the stream's lost window
  r.kids[0].die(3);
  assert.equal(r.kids.length, 2, 'premise: resumed');
  assert.deepEqual(r.told, [], 'premise: nothing reported lost');
  assert.deepEqual(r.kids[1].written, [], 'the resumed session is told nothing');
  assert.equal(r.events.some((e) => e.action === 'told-lost'), false);
  r.h.stop();
});

test('#9649: CONTROL: a death with nothing written tells nothing', () => {
  const r = rig();
  r.clock.t += 1000;
  r.kids[0].die(3);
  assert.equal(r.kids.length, 2);
  assert.deepEqual(r.kids[1].written, []);
  r.h.stop();
});

test('#9649 review 2 B1: a message written while the told session starts is not credited with the told turn', () => {
  const r = rig();
  r.h.send(PERSON);
  r.clock.t += 1000;
  r.kids[0].die(3);                       // M0 lost; the resumed session gets the told line first
  const RESEND = '[message from your colleague dee \u00b7 m9 \u00b7 to answer] again';
  r.h.send(RESEND);                       // arrives before the told turn opens
  r.turn();                               // the told line's turn
  r.clock.t += 1000;
  r.stream.event({ type: 'system', subtype: 'init' });   // the resend's own turn opens
  r.clock.t += 1000;
  r.kids[1].die(3);                       // and the process dies in it
  assert.equal(r.told.length, 2, 'the resend is reported lost, as on main: ' + JSON.stringify(r.told));
  const last = toldLines(r).pop() || '';
  assert.ok(last.includes('dee \u00b7 m9'), 'and the next session is told of it');
  r.h.stop();
});

test('#9649 review 2 S2: a message already told and run is not told again when a later one is lost', () => {
  const r = rig();
  const M1 = '[message from your colleague ann \u00b7 m1 \u00b7 to answer] one';
  const M2 = '[message from your colleague bob \u00b7 m2 \u00b7 to answer] two';
  const M3 = '[message from your colleague cy \u00b7 m3 \u00b7 to answer] three';
  r.h.send(M1);
  r.clock.t += 1000;
  r.kids[0].die(3);                       // M1 lost, told once
  r.turn();                               // the told turn
  r.h.send(M2);
  r.clock.t += 5 * 60 * 1000 + 1;
  r.fireDeadline();                       // M2 reported by the deadline
  r.h.send(M3);
  r.turn();                               // M3 runs: the carried part is over, the report is M2's alone
  r.clock.t += 60 * 1000;
  r.kids[1].die(3);
  const last = toldLines(r).pop() || '';
  assert.ok(last.includes('bob \u00b7 m2'), 'M2 is told');
  assert.ok(!last.includes('ann \u00b7 m1'), 'M1, told and handled, is not told again');
  assert.match(last, /1 message/);
  r.h.stop();
});

test('#9649 review 2 S4: a carried report whose messages ran is not told again; a turn-first death is told', () => {
  const r = rig();
  const M1 = '[message from your colleague ann \u00b7 m1 \u00b7 to answer] one';
  const M3 = '[message from your colleague cy \u00b7 m3 \u00b7 to answer] three';
  r.h.send(M1);
  r.clock.t += 1000;
  r.kids[0].die(3);                       // M1 lost, told once
  r.turn();                               // the told turn
  const M2 = '[message from your colleague bob \u00b7 m2 \u00b7 to answer] two';
  r.h.send(M2);
  r.turn();                               // a later write ran: the carried report ran
  r.clock.t += 30 * 1000;                 // inside the report's hold: it ran, and has not ended yet
  r.h.send(M3);
  r.stream.event({ type: 'system', subtype: 'init' });   // M3's turn opens first ...
  r.clock.t += 2000;
  r.kids[1].die(3);                       // ... and the process dies 2 s into it (the turn-first 11-23 variant)
  const last = toldLines(r).pop() || '';
  assert.ok(last.includes('cy \u00b7 m3'), 'M3, which died in its own turn, is told');
  assert.ok(!last.includes('ann \u00b7 m1'), 'M1, whose report ran, is not');
  assert.ok(!last.includes('bob \u00b7 m2'), 'M2, which ran long before, is not');
  r.h.stop();
});

test('#9649 review 2 S3 (decided): the told turn ending well clears the restart mark; the lost message stays reported', () => {
  const r = rig();
  r.h.send(PERSON);
  r.clock.t += 1000;
  r.kids[0].die(3);
  assert.ok(r.records.some((x) => x.restarted), 'premise: the new process was marked restarted');
  r.turn();                               // the told turn ends well: the restarted agent works
  const rec = r.records[r.records.length - 1];
  assert.equal(rec.restarted, undefined, 'a turn that ended well, on the told line, is the restart working');
  assert.ok(rec.unstarted && rec.unstarted.count === 1, 'the lost message stays on the card until a real later message');
  r.h.stop();
});

test('#9649 review 3 S1: 250 lost messages and an agent that keeps dying: still told twice at most', () => {
  const r = rig();
  for (let i = 0; i < 250; i += 1) { r.h.send('[message from your colleague bulk · m' + i + ' · to answer] x'); r.clock.t += 10; }
  r.clock.t += 1000;
  for (let i = 0; i < 10; i += 1) { r.clock.t += 1000; r.kids[r.kids.length - 1].die(3); }
  assert.equal(r.kids.length, 11, 'premise: ten deaths');
  assert.equal(toldLines(r).length, 2, 'two tells, then no more');
  r.h.stop();
});

test('#9649 review 3 S2: a carried report that ended does not carry its messages into a later loss', () => {
  const r = rig();
  const M1 = '[message from your colleague ann · m1 · to answer] one';
  const M3 = '[message from your colleague cy · m3 · to answer] three';
  r.h.send(M1);
  r.clock.t += 1000;
  r.kids[0].die(3);                       // M1 lost, told once
  r.turn();                               // the told turn
  r.clock.t += 3 * 60 * 1000;             // past the report's hold
  r.h.send('[message from your colleague bob · m2 · to answer] two');
  r.turn();                               // M2 runs: the carried report ran and, past its hold, ends
  r.h.send(M3);
  r.clock.t += 5 * 60 * 1000 + 1;
  r.fireDeadline();                       // M3 reported by the deadline
  r.clock.t += 1000;
  r.kids[1].die(3);
  const last = toldLines(r).pop() || '';
  assert.ok(last.includes('cy · m3'), 'M3 is told');
  assert.ok(!last.includes('ann · m1'), 'M1, whose report ended, is not');
  r.h.stop();
});

test('#9649 review 3 N1: a told line answered without a turn leaves no mark on the next real turn', () => {
  const r = rig();
  r.h.send(PERSON);
  r.clock.t += 1000;
  r.kids[0].die(3);
  r.stream.event({ type: 'result', is_error: true });   // the told line answered with no turn opening
  r.h.send('[message from your colleague eve · m7 · to answer] seven');
  r.turn();                               // that message's own turn
  r.clock.t += 5 * 60 * 1000 + 1;
  r.fireDeadline();
  assert.equal(r.told.length, 1, 'the message that ran is not reported as unstarted: ' + JSON.stringify(r.told));
  r.h.stop();
});

test('#9649 review 3 N2: a batch with a new loss beside a retold one is worded as the new loss, and logged with its count', () => {
  const r = rig();
  r.h.send(PERSON);
  r.clock.t += 1000;
  r.kids[0].die(3);                       // M1 told once; the resumed session reads nothing
  r.h.send('[message from your colleague fay · m8 · to answer] eight');
  r.clock.t += 1000;
  r.kids[1].die(3);                       // dies with M2 taken in
  const last = toldLines(r).pop() || '';
  assert.match(last, /ended right after 2 messages reached it/, 'a fresh loss keeps its own words');
  const ev = r.events.filter((e) => e.action === 'told-lost').pop();
  assert.equal(ev.count, 2, 'the task log counts what the line says');
  for (let i = 0; i < 1; i += 1) { r.clock.t += 1000; r.kids[r.kids.length - 1].die(3); }
  const again = toldLines(r).pop() || '';
  assert.match(again, /ended before it ran 1 message an earlier session of yours took in/, 'a retell of what was told before says so');
  assert.equal(r.events.filter((e) => e.action === 'told-lost').pop().count, 1, 'and its log line counts only what it tells');
  r.h.stop();
});

test('#9649 review 3 N3: a whole-room post and a background post are named; a room post from the person gets no inbox clause', () => {
  const r = rig();
  r.h.send('[from your operator in project Alpha · m4 · to answer, run: kosmos post --in-reply-to m4 alpha] all of you');
  r.h.send('[background from your colleague gus · m5 · project Alpha] fyi');
  r.h.send('[message from your operator · m6 · project Alpha · to answer, run: kosmos post --in-reply-to m6 alpha] you');
  r.clock.t += 1000;
  r.kids[0].die(3);
  const line = toldLines(r)[0] || '';
  assert.ok(line.includes('[from your operator in project Alpha'), 'the whole-room header');
  assert.ok(line.includes('[background from your colleague gus'), 'the background header');
  assert.ok(!line.includes('no header'), 'all three named');
  assert.ok(!line.includes('also in your unanswered count'), "a room post is not the person's direct message");
  r.h.stop();
});

test('#9649 review 4 S1: a told session that read the line and finished its turn is not told again when it later dies', () => {
  const r = rig();
  r.h.send(PERSON);
  r.clock.t += 1000;
  r.kids[0].die(3);
  r.turn();                               // the told turn reaches the model and ends well
  r.clock.t += 60 * 60 * 1000;
  r.kids[1].die(3);                       // an hour later the idle process crashes
  assert.equal(toldLines(r).length, 1, 'told once: the session read it');
  assert.ok(r.records[r.records.length - 1].unstarted, 'the card keeps its report until a real later message, as decided');
  r.h.stop();
});

test('#9649 review 4 S2: a message whose turn is still open past the lost window is not named', () => {
  const r = rig();
  const RUNNING = '[message from your colleague hal \u00b7 m11 \u00b7 to answer] long job';
  const BEHIND = '[message from your colleague ivy \u00b7 m12 \u00b7 to answer] next';
  r.h.send(RUNNING);
  r.stream.event({ type: 'system', subtype: 'init' });   // its turn opens and runs on
  r.clock.t += 5 * 60 * 1000;
  r.h.send(BEHIND);                                       // written behind the open turn
  r.clock.t += 1000;
  r.kids[0].die(3);
  const line = toldLines(r)[0] || '';
  assert.ok(line.includes('ivy \u00b7 m12'), 'the one never taken is told');
  assert.ok(!line.includes('hal \u00b7 m11'), 'the one that ran for five minutes is not');
  assert.match(line, /1 message/);
  r.h.stop();
});

test('#9649 review 4 S2: a bracket in the words never carries them into the told line', () => {
  const r = rig();
  r.h.send(PERSON + ' see [the doc] now');
  r.clock.t += 1000;
  r.kids[0].die(3);
  const line = toldLines(r)[0] || '';
  assert.ok(line.includes('[message from your operator'));
  assert.ok(!line.includes('the doc') && !line.includes('secret plan words'), 'never the words');
  r.h.stop();
});

test('#9649 review 4 S2: over the 50-message cap the newest lost messages are the ones told', () => {
  const r = rig();
  for (let i = 0; i < 60; i += 1) { r.h.send('[message from your colleague bulk \u00b7 m' + i + ' \u00b7 to answer] x'); r.clock.t += 10; }
  r.clock.t += 1000;
  r.kids[0].die(3);
  const line = toldLines(r)[0] || '';
  assert.ok(line.includes('\u00b7 m59 \u00b7'), 'the newest is told');
  assert.ok(!line.includes('\u00b7 m0 \u00b7'), 'the oldest, over the cap, is not');
  assert.match(line, /50 messages/);
  r.h.stop();
});

test('#9649 review 4 N2: a long header is cut in the middle and keeps how to answer', () => {
  const r = rig();
  const long = '[message from your colleague kim \u00b7 m13 \u00b7 project ' + 'P'.repeat(200) + ' \u00b7 to answer, run: kosmos post --in-reply-to m13 proj] hi';
  r.h.send(long);
  r.clock.t += 1000;
  r.kids[0].die(3);
  const line = toldLines(r)[0] || '';
  assert.ok(line.includes('[message from your colleague kim \u00b7 m13'), 'who and which message');
  assert.ok(line.includes('kosmos post --in-reply-to m13 proj]'), 'and how to answer');
  assert.ok(!line.includes('P'.repeat(200)), 'cut in the middle');
  r.h.stop();
});

/* Review 5: the told turn below ends in an error, so the review-4 clear (a told turn that ended well) is not what keeps a
   message from being told again: each guard under test is the only one standing. */
const errTold = (r, result) => {
  r.stream.event({ type: 'system', subtype: 'init' });
  r.stream.event({ type: 'assistant', message: { content: [] } });
  r.stream.event(Object.assign({ type: 'result' }, result || { is_error: true }));
};
const A = '[message from your colleague ann · m1 · to answer] one';
const B = '[message from your colleague bob · m2 · to answer] two';
const C = '[message from your colleague cy · m3 · to answer] three';

test('#9649 review 5: endReport clears the carried keys (told turn errored; a later report ended; a new one is lost)', () => {
  const r = rig();
  r.h.send(A); r.clock.t += 1000; r.kids[0].die(3);
  errTold(r);
  r.clock.t += 3 * 60 * 1000;
  r.h.send(B); r.turn();                   // the carried report ran and, past its hold, ended
  r.h.send(C); r.clock.t += 5 * 60 * 1000 + 1; r.fireDeadline();
  r.clock.t += 1000; r.kids[1].die(3);
  const last = toldLines(r).pop() || '';
  assert.ok(last.includes('cy · m3') && !last.includes('ann · m1'), last);
  r.h.stop();
});

test('#9649 review 5: the review-17 narrowing clears the carried keys (told turn errored)', () => {
  const r = rig();
  r.h.send(A); r.clock.t += 1000; r.kids[0].die(3);
  errTold(r);
  r.h.send(B); r.clock.t += 5 * 60 * 1000 + 1; r.fireDeadline();   // B reported on the new process
  r.h.send(C); r.turn();                   // C runs: the carried part is over, the report is B's alone
  r.clock.t += 60 * 1000; r.kids[1].die(3);
  const last = toldLines(r).pop() || '';
  assert.ok(last.includes('bob · m2') && !last.includes('ann · m1'), last);
  r.h.stop();
});

test('#9649 review 5: a carried report that ran (inside its hold) is not carried (told turn errored)', () => {
  const r = rig();
  r.h.send(A); r.clock.t += 1000; r.kids[0].die(3);
  errTold(r);
  r.h.send(B); r.turn();                   // the report ran, still inside its hold
  r.clock.t += 30 * 1000;
  r.h.send(C); r.stream.event({ type: 'system', subtype: 'init' });
  r.clock.t += 2000; r.kids[1].die(3);
  const last = toldLines(r).pop() || '';
  assert.ok(last.includes('cy · m3') && !last.includes('ann · m1'), last);
  r.h.stop();
});

for (const [why, result] of [['is_error', { is_error: true }], ['api_error', { is_error: false, api_error: 'overloaded' }], ['an error subtype', { is_error: false, subtype: 'error_during_execution' }]]) {
  test('#9649 review 5: a told turn that ends with ' + why + ' leaves the message for the second tell', () => {
    const r = rig();
    r.h.send(A); r.clock.t += 1000; r.kids[0].die(3);
    errTold(r, result);
    r.clock.t += 1000; r.kids[1].die(3);
    assert.equal(toldLines(r).length, 2, 'told again: the told turn did not end well');
    r.h.stop();
  });
}

test('#9649 review 5: a deadline-reported message carried (not a fresh loss) gets its second tell', () => {
  const r = rig();
  r.h.send(A); r.clock.t += 5 * 60 * 1000 + 1; r.fireDeadline();
  r.clock.t += 60 * 1000; r.kids[0].die(3);        // carried, not fresh
  r.stream.event({ type: 'system', subtype: 'init' });
  r.clock.t += 500; r.kids[1].die(3);              // the told turn dies before it ends
  assert.equal(toldLines(r).length, 2);
  r.h.stop();
});

test('#9649 review 5 N1: a message written during the told turn does not undo that the session read the told line', () => {
  const r = rig();
  r.h.send(A); r.clock.t += 1000; r.kids[0].die(3);
  r.stream.event({ type: 'system', subtype: 'init' });
  r.stream.event({ type: 'assistant', message: { content: [] } });   // the told turn reached the model
  r.h.send(B);                                                       // the person writes during it
  r.stream.event({ type: 'result', is_error: false });              // and it ends well
  r.clock.t += 1000; r.kids[1].die(3);                               // death before B's turn
  const last = toldLines(r).pop() || '';
  assert.equal(toldLines(r).length, 2, 'B is told');
  assert.ok(last.includes('bob · m2') && !last.includes('ann · m1'), 'A, read in the told turn, is not: ' + last);
  r.h.stop();
});

test('#9649 review 6: a told turn the model refused (an api error message, then a result without is_error) does not count as read', () => {
  const r = rig();
  r.h.send(A); r.clock.t += 1000; r.kids[0].die(3);
  r.stream.event({ type: 'system', subtype: 'init' });
  r.stream.event({ type: 'assistant', is_api_error_message: true, message: { content: [] } });
  r.stream.event({ type: 'result', is_error: false });
  r.clock.t += 1000; r.kids[1].die(3);
  assert.equal(toldLines(r).length, 2, 'told again: the model never read the told line');
  r.h.stop();
});

test('#9649 review 6: after a told turn that errored, a later wake-up turn that ends well does not count as reading it', () => {
  const r = rig();
  r.h.send(A); r.clock.t += 1000; r.kids[0].die(3);
  errTold(r, { is_error: true, subtype: 'error_during_execution' });
  r.turn();                                 // a wake-up: a turn with no write, ending well
  r.clock.t += 1000; r.kids[1].die(3);
  assert.equal(toldLines(r).length, 2, 'told again: the told line was never read');
  r.h.stop();
});

/* Splinter's ruling 12-01 18:21 (April's read): #8951 review 18's measured rule, a message written before a turn opens
   runs as its own turn, holds behind the told line too. It is never joined to the told turn at a tool boundary. */
const toldTurnWithTool = (r) => {
  r.stream.event({ type: 'system', subtype: 'init' });
  r.stream.event({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: {} }] } });
  r.stream.event({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1' }] } });
  r.stream.event({ type: 'assistant', message: { content: [] } });
  r.stream.event({ type: 'result', is_error: false });
};

test('#9649 ruling: a message written while the told session boots runs as its own turn, not joined at the told turn\'s tool call', () => {
  const r = rig();
  r.h.send(A); r.clock.t += 1000; r.kids[0].die(3);   // A lost; the told line goes in first
  r.h.send(B);                                         // B arrives before the new process prints anything
  toldTurnWithTool(r);                                 // the told turn, with a tool call
  r.clock.t += 20 * 1000;                              // more than the lost window after that tool call
  r.stream.event({ type: 'system', subtype: 'init' });  // B's own turn opens ...
  r.clock.t += 2000;
  r.kids[1].die(3);                                    // ... and the process dies 2 s into it
  const last = toldLines(r).pop() || '';
  assert.ok(last.includes('bob \u00b7 m2'), 'B died in its own turn, so it is told (joined at the tool call, it would have been credited 22 s earlier and missed): ' + last);
  r.h.stop();
});

test('#9649 ruling: such a message, run as its own turn, is credited and never reported unstarted', () => {
  const r = rig();
  r.h.send(A); r.clock.t += 1000; r.kids[0].die(3);
  r.h.send(B);
  toldTurnWithTool(r);
  r.turn();                                            // B's own turn
  r.clock.t += 5 * 60 * 1000 + 1;
  r.fireDeadline();
  assert.equal(r.told.length, 1, 'B ran and is never reported unstarted: ' + JSON.stringify(r.told));
  r.h.stop();
});

test('#9649 review 7: CONTROL: with no tool call in the told turn, the message opens the next turn and is credited', () => {
  const r = rig();
  r.h.send(A); r.clock.t += 1000; r.kids[0].die(3);
  r.h.send(B);
  r.turn();                                            // the told turn, no tool call
  r.turn();                                            // B's own turn
  r.clock.t += 5 * 60 * 1000 + 1;
  r.fireDeadline();
  assert.equal(r.told.length, 1, JSON.stringify(r.told));
  r.h.stop();
});

test('#9649 review 8 B1: a message written behind a told line that got only an error result is credited by its own turn', () => {
  const r = rig();
  r.h.send(A); r.clock.t += 1000; r.kids[0].die(3);
  r.h.send(B);                                                              // written while the told line is pending
  r.stream.event({ type: 'result', is_error: true, subtype: 'error_during_execution' });   // the told line: no turn opened
  r.turn();                                                                 // B's own turn, no tool call
  r.clock.t += 5 * 60 * 1000 + 1;
  r.fireDeadline();
  assert.equal(r.told.length, 1, 'B ran and is never reported unstarted: ' + JSON.stringify(r.told));
  r.h.stop();
});

// The header comes from messages.js automaticWake itself, so a change to its words cannot leave this test passing on a
// hand-written copy; both forms, with and without the person's local time. The time label is the real one too
// (operatorNowLabel, as server.js builds it), so a label that ever carried a ']' would show here (review 1).
for (const label of [null, require('./messages').operatorNowLabel('America/Chicago', new Date(Date.UTC(2026, 11, 2, 1, 15)))]) {
  test('#9661: a Kosmos automatic line is named by its header, and is not taken for the person\'s message (time ' + label + ')', () => {
    const header = require('./messages').automaticWake(label);
    const r = rig();
    r.h.send(header + ' the nightly digest words');
    r.clock.t += 1000;
    r.kids[0].die(3);
    const line = toldLines(r)[0] || '';
    assert.ok(line.includes(header), 'named by its header: ' + line);
    assert.ok(!line.includes('no header'), 'not counted as unnamed');
    assert.ok(!line.includes('nightly digest words'), 'never the words');
    assert.ok(!line.includes('also in your unanswered count'), "not the person's own message");
    r.h.stop();
  });
}
