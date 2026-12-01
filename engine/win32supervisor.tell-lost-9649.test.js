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
  const stream = ss.publisher('homer', {
    write: () => ({ ok: true }), clear: () => {},
    setTimer: () => null, now: () => clock.t, onUnstarted: (u) => told.push(u),
  });
  const h = sup.superviseStreaming({ name: 'homer', cwd: 'C:\\w', runner: 'claude' }, {
    liveReader: NOBODY_LIVE, throttleMs: 0, now: () => clock.t, setTimer: (fn) => fn(),
    retireRun: () => {}, sessions: SESSIONS, stream,
    onEvent: (e) => events.push(e),
    launch: (spec) => { const c = flushingChild(); kids.push(c); return { ok: true, sessionId: 'sid-1', resumed: Boolean(spec.resumeSessionId), child: c }; },
  });
  return { h, kids, events, told, clock, stream };
}

test('#9649: a crash one second after a message was placed tells the resumed session, by header, never the words', () => {
  const r = rig();
  assert.equal(r.h.send(PERSON).ok, true);
  r.clock.t += 1000;
  r.kids[0].die(3);   // Homer's exit code 3 (a Bun segfault), before any turn opened
  assert.equal(r.kids.length, 2, 'premise: resumed');
  assert.deepEqual(r.told, [{ since: new Date(T0).toISOString(), count: 1, lost: true }], 'premise: the stream reports it lost');
  assert.equal(r.kids[1].written.length, 1, 'the resumed session is told once, as its first message');
  const line = textOf(r.kids[1].written[0]);
  assert.match(line, /ended right after 1 message reached it, before running it/);
  assert.ok(line.includes('[message from your operator \u00b7 to answer, run: kosmos reply]'), 'the header names who sent it and how to answer');
  assert.ok(line.includes('kosmos inbox --since ' + new Date(T0).toISOString()), 'and how to read it');
  assert.ok(line.includes('also in your unanswered count'), "the person's message gets the clause about #9602's count");
  assert.ok(!line.includes('secret plan words'), 'never the words of the message');
  assert.ok(!/\u2014/.test(line), 'no em dash');
  const ev = r.events.find((e) => e.action === 'told-lost');
  assert.ok(ev && /was told of 1 message/.test(ev.because), 'the task log says it was told');
  r.h.stop();
});

test('#9649: two lost messages of two kinds, and one with no header, are each accounted for', () => {
  const r = rig();
  r.h.send(COLLEAGUE);
  r.clock.t += 100;
  r.h.send('a bare line someone typed');
  r.clock.t += 100;
  r.h.send(PERSON);
  r.clock.t += 500;
  r.kids[0].die(3);
  const line = textOf(r.kids[1].written[0]);
  assert.match(line, /after 3 messages reached it, before running them/);
  assert.ok(line.includes('[message from your colleague leo \u00b7 m2'), "the colleague's header");
  assert.ok(line.includes('[message from your operator'), "the person's header");
  assert.ok(line.includes('1 more with no header Kosmos can name'), 'the bare line is counted, not dropped');
  assert.ok(line.includes('kosmos room <project-id> --post <post-id>') && line.includes('cannot be read again'), 'a reader for each kind');
  assert.ok(!line.includes('leo private words') && !line.includes('a bare line someone typed'), 'never the words');
  r.h.stop();
});

test('#9649: CONTROL: a message whose turn ran and finished long before the death is not told', () => {
  const r = rig();
  r.h.send(PERSON);
  r.stream.event({ type: 'system', subtype: 'init' });
  r.stream.event({ type: 'assistant', message: { content: [{ type: 'text', text: 'ok' }] } });
  r.stream.event({ type: 'result', is_error: false });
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

test('#9649: the told line is not itself counted or listed if that session dies too', () => {
  const r = rig();
  r.h.send(PERSON);
  r.clock.t += 1000;
  r.kids[0].die(3);
  r.clock.t += 1000;
  r.kids[1].die(3);   // dies on the told line, before any turn
  assert.equal(r.kids.length, 3);
  assert.equal(r.told[r.told.length - 1].count, 2, 'premise: the stream counts the told line too');
  assert.equal(r.kids[2].written.length, 1, 'told again');
  const line = textOf(r.kids[2].written[0]);
  assert.match(line, /after 1 message reached it/, 'the count is the messages, not the told line');
  assert.equal((line.match(/\[message from your/g) || []).length, 1, "the person's message, named once");
  assert.ok(!line.includes('no header'), 'the told line is not an unnamed message');
  r.h.stop();
});
