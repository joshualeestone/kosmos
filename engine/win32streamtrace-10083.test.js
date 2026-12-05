'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
// kosmos#10083: the opt-in stream trace records shapes and times only, is off without its flag, can be turned on while
// the agent runs, stops at its size cap, and never changes what the publisher is told or returns.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { traced, shapeOf, FLAG_CHECK_MS } = require('./win32streamtrace');

function fakePublisher(calls) {
  let seq = 0;
  return {
    started(pid, sid) { calls.push(['started', pid, sid]); return LOST; },
    event(e) { calls.push(['event', e]); },
    wrote() { calls.push(['wrote']); seq += 1; return seq; },
    wroteUntracked() { calls.push(['wroteUntracked']); },
    stopped() { calls.push(['stopped']); },
    rekey(id) { calls.push(['rekey', id]); },
    restarting(o) { calls.push(['restarting', o]); },
  };
}
function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'trace10083-'));
  let t = Date.parse('2026-12-05T18:00:00.000Z');
  const clock = { now: () => t, step: (ms) => { t += ms; } };
  return { dir, clock, file: path.join(dir, 'homer.jsonl'), flag: path.join(dir, 'homer.on') };
}
const LOST = { lost: ['k1'] };
/** The recorded lines, without the trace-on line that opens each run of the flag. */
function linesOf(file) {
  return fs.readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((l) => l.call !== 'trace-on')
    .map((l) => { const { sup, ...rest } = l; return rest; });   // the supervisor tag has its own test
}
const SECRET = 'the words a person wrote, never to be kept';
const assistant = { type: 'assistant', message: { stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: SECRET }, { type: 'text', text: SECRET }] }, session_id: 'abc' };

test('off without its flag: nothing written, every call and return unchanged', () => {
  const s = setup();
  const calls = [];
  const p = traced('homer', fakePublisher(calls), { now: s.clock.now, dir: () => s.dir });
  assert.strictEqual(p.started(11, 'sid'), LOST);
  p.event(assistant);
  assert.strictEqual(p.wrote(), 1);
  p.wroteUntracked();
  const ro = { keepEarlier: true, why: 'x' };
  p.restarting(ro);
  p.rekey('sid-2');
  p.stopped();
  assert.strictEqual(fs.existsSync(s.file), false);
  assert.deepStrictEqual(calls.map((c) => c[0]), ['started', 'event', 'wrote', 'wroteUntracked', 'restarting', 'rekey', 'stopped']);
  assert.strictEqual(calls[1][1], assistant, 'the publisher gets the very event, not a copy');
  assert.strictEqual(calls[4][1], ro);
  assert.strictEqual(calls[5][1], 'sid-2');
});

test('the wrapper has exactly the real publisher\'s methods', () => {
  const real = require('./win32streamstate').publisher('trace-keys-test', {});
  const w = traced('trace-keys-test', real, {});
  assert.deepStrictEqual(Object.keys(w).sort(), Object.keys(real).sort());
  for (const k of Object.keys(real)) assert.strictEqual(typeof w[k], typeof real[k], k);
});

test('turned off, file deleted, turned on again: the record says flag, not file', () => {
  const s = setup();
  fs.writeFileSync(s.flag, '');
  const p = traced('homer', fakePublisher([]), { now: s.clock.now, dir: () => s.dir });
  p.wrote();
  fs.rmSync(s.flag); s.clock.step(FLAG_CHECK_MS); p.wrote();
  fs.rmSync(s.file);
  fs.writeFileSync(s.flag, ''); s.clock.step(FLAG_CHECK_MS); p.wrote();
  assert.strictEqual(JSON.parse(fs.readFileSync(s.file, 'utf8').split('\n')[0]).why, 'flag');
});

test('on: each call recorded in order with its time, shapes only, and never a word or an id', () => {
  const s = setup();
  fs.writeFileSync(s.flag, '');
  const calls = [];
  const p = traced('homer', fakePublisher(calls), { now: s.clock.now, dir: () => s.dir });
  assert.strictEqual(p.started(4242, 'sid-secret'), LOST, 'started hands back what the publisher returned');
  s.clock.step(5);
  assert.strictEqual(p.wrote(), 1);
  p.wroteUntracked();
  p.event({ type: 'system', subtype: 'init', session_id: 'sid-secret' });
  p.event(assistant);
  p.event({ type: 'user', parent_tool_use_id: 'toolu_x', message: { content: [{ type: 'tool_result', tool_use_id: 'toolu_x', content: SECRET }] } });
  p.event({ type: 'result', subtype: 'success', is_error: false, result: SECRET });
  p.rekey('sid-secret');
  p.stopped();
  const text = fs.readFileSync(s.file, 'utf8');
  assert.ok(!text.includes('never to be kept'), 'no words');
  assert.ok(!text.includes('sid-secret') && !text.includes('toolu_x'), 'no ids');
  assert.strictEqual(JSON.parse(text.split('\n')[0]).call, 'trace-on', 'the record says where it begins');
  assert.strictEqual((text.match(/trace-on/g) || []).length, 1);
  const lines = linesOf(s.file);
  assert.deepStrictEqual(lines.map((l) => l.call), ['started', 'wrote', 'wroteUntracked', 'event', 'event', 'event', 'event', 'rekey', 'stopped']);
  assert.strictEqual(lines[0].pid, 4242);
  assert.strictEqual(lines[0].sid, true, 'only whether a session id came');
  assert.strictEqual(lines[0].t, '2026-12-05T18:00:00.000Z');
  assert.strictEqual(lines[1].t, '2026-12-05T18:00:00.005Z');
  assert.deepStrictEqual(lines[3], { t: lines[3].t, call: 'event', type: 'system', subtype: 'init' });
  assert.deepStrictEqual(lines[4], { t: lines[4].t, call: 'event', type: 'assistant', stop: 'end_turn', blocks: ['thinking', 'text'] });
  assert.deepStrictEqual(lines[5], { t: lines[5].t, call: 'event', type: 'user', parent: true, blocks: ['tool_result>1'] });
  assert.deepStrictEqual(lines[6], { t: lines[6].t, call: 'event', type: 'result', subtype: 'success', is_error: false });
  assert.strictEqual(calls.length, 9, 'every call still reached the publisher');
});

test('turned on while running: recorded from the next flag check, with no restart', () => {
  const s = setup();
  const p = traced('homer', fakePublisher([]), { now: s.clock.now, dir: () => s.dir });
  p.wrote();
  fs.writeFileSync(s.flag, '');
  p.wrote();   // inside the check window: still off
  assert.strictEqual(fs.existsSync(s.file), false);
  s.clock.step(FLAG_CHECK_MS);
  p.wrote();
  assert.strictEqual(linesOf(s.file).length, 1);
  assert.strictEqual(JSON.parse(fs.readFileSync(s.file, 'utf8').split('\n')[0]).why, 'flag', 'begun mid-life: not a clean replay point');
});

test('a trace that cannot be written changes nothing else', () => {
  const s = setup();
  fs.writeFileSync(s.flag, '');
  fs.mkdirSync(s.file);   // the trace file's name is taken by a folder, so every append fails
  const calls = [];
  const p = traced('homer', fakePublisher(calls), { now: s.clock.now, dir: () => s.dir });
  assert.strictEqual(p.wrote(), 1);
  p.event(assistant);
  assert.strictEqual(calls.length, 2);
});

test('shapeOf survives odd events', () => {
  assert.deepStrictEqual(shapeOf(null), { type: 'null' });
  assert.deepStrictEqual(shapeOf([1]), { type: 'object' });
  assert.deepStrictEqual(shapeOf({ type: 'user', message: { content: SECRET } }), { type: 'user', blocks: ['string'] });
});

test('stops at its cap with one last line; a deleted file starts over once the flag is back', () => {
  const s = setup();
  fs.writeFileSync(s.flag, '');
  const p = traced('homer', fakePublisher([]), { now: s.clock.now, dir: () => s.dir, maxBytes: 400 });
  for (let i = 0; i < 20; i += 1) p.wrote();
  const lines = linesOf(s.file);
  assert.strictEqual(lines[lines.length - 1].call, 'trace-full');
  assert.strictEqual(lines.filter((l) => l.call === 'trace-full').length, 1);
  const before = lines.length;
  fs.rmSync(s.flag); s.clock.step(FLAG_CHECK_MS); p.wrote();
  fs.rmSync(s.file); fs.writeFileSync(s.flag, ''); s.clock.step(FLAG_CHECK_MS); p.wrote();
  assert.ok(before > 1);
  assert.strictEqual(linesOf(s.file).length, 1);
});

test('a full file deleted while the flag stays on starts over at the next check', () => {
  const s = setup();
  fs.writeFileSync(s.flag, '');
  const p = traced('homer', fakePublisher([]), { now: s.clock.now, dir: () => s.dir, maxBytes: 400 });
  for (let i = 0; i < 20; i += 1) p.wrote();
  assert.match(fs.readFileSync(s.file, 'utf8'), /trace-full/);
  fs.rmSync(s.file);
  p.wrote();   // inside the check window: still full
  assert.strictEqual(fs.existsSync(s.file), false);
  s.clock.step(FLAG_CHECK_MS);
  p.wrote();
  assert.strictEqual(linesOf(s.file).length, 1);
});

test('flag off: an event is never shaped (no cost but the clock)', () => {
  const s = setup();
  const p = traced('homer', fakePublisher([]), { now: s.clock.now, dir: () => s.dir });
  let touched = 0;
  const e = { type: 'assistant', get message() { touched += 1; return { content: [] }; } };
  p.event(e);
  assert.strictEqual(touched, 0);
});

test('a tool call and its result pair up by a small number, never by the id', () => {
  const s = setup();
  fs.writeFileSync(s.flag, '');
  const p = traced('homer', fakePublisher([]), { now: s.clock.now, dir: () => s.dir });
  p.event({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'toolu_AAA', input: { command: SECRET } }, { type: 'tool_use', id: 'toolu_BBB' }] } });
  p.event({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'toolu_BBB' }] } });
  p.event({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'toolu_ZZZ' }] } });   // matches no call
  p.event({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'toolu_AAA' }] } });
  const text = fs.readFileSync(s.file, 'utf8');
  assert.ok(!/toolu_|never to be kept/.test(text));
  const b = linesOf(s.file).map((l) => l.blocks);
  assert.deepStrictEqual(b, [['tool_use#1:unnamed', 'tool_use#2:unnamed'], ['tool_result>2'], ['tool_result>3'], ['tool_result>1']]);
});

test('the refusal flags the publisher reads are kept as flags', () => {
  const s = setup();
  fs.writeFileSync(s.flag, '');
  const p = traced('homer', fakePublisher([]), { now: s.clock.now, dir: () => s.dir });
  p.event({ type: 'assistant', error: 'authentication_failed', message: { is_api_error_message: true, content: [] } });
  p.event({ type: 'result', is_error: true, api_error: { message: SECRET } });
  const [a, r] = linesOf(s.file);
  assert.strictEqual(a.apiErrMsg, true); assert.strictEqual(a.authFailed, true);
  assert.strictEqual(r.apiError, true); assert.strictEqual(r.is_error, true);
  assert.ok(!JSON.stringify(r).includes('never to be kept'));
});

test('restarting keeps only whether earlier messages carry over', () => {
  const s = setup();
  fs.writeFileSync(s.flag, '');
  const calls = [];
  const p = traced('homer', fakePublisher(calls), { now: s.clock.now, dir: () => s.dir });
  p.restarting({ keepEarlier: true, why: SECRET });
  p.restarting();
  const l = linesOf(s.file);
  assert.deepStrictEqual(l.map((x) => x.keepEarlier), [true, false]);
  assert.ok(!JSON.stringify(l).includes('never to be kept'));
  assert.strictEqual(calls[0][1].keepEarlier, true, 'the publisher still gets the argument');
});

test('a word from the stream that is not a plain word is kept as ?', () => {
  assert.deepStrictEqual(shapeOf({ type: 'system', subtype: 'hello there, ' + SECRET }), { type: 'system', subtype: '?' });
  assert.deepStrictEqual(shapeOf({ type: 'x'.repeat(41) }), { type: '?' });
});

test('full stays full: exactly one marker, never past the cap, however long it runs', () => {
  const s = setup();
  fs.writeFileSync(s.flag, '');
  const max = 400;
  const p = traced('homer', fakePublisher([]), { now: s.clock.now, dir: () => s.dir, maxBytes: max });
  for (let i = 0; i < 50; i += 1) { p.wrote(); if (i % 5 === 0) s.clock.step(FLAG_CHECK_MS); }
  const text = fs.readFileSync(s.file, 'utf8');
  assert.strictEqual((text.match(/trace-full/g) || []).length, 1);
  assert.ok(Buffer.byteLength(text) <= max, Buffer.byteLength(text) + ' bytes');
  const p2 = traced('homer', fakePublisher([]), { now: s.clock.now, dir: () => s.dir, maxBytes: max });   // a restart on a full file, same cap
  p2.wrote(); s.clock.step(FLAG_CHECK_MS); p2.wrote();
  assert.strictEqual(fs.readFileSync(s.file, 'utf8'), text);
});

test('the supervisor wraps its one production publisher in the trace', () => {
  const src = fs.readFileSync(path.join(__dirname, 'win32supervisor.js'), 'utf8');
  assert.match(src, /stream:\s*require\('\.\/win32streamtrace'\)\.traced\(spec\.name,\s*require\('\.\/win32streamstate'\)\.publisher\(spec\.name,/);
});

test('the usage-limit reading is kept, and never its words', () => {
  const s = setup();
  fs.writeFileSync(s.flag, '');
  const p = traced('homer', fakePublisher([]), { now: s.clock.now, dir: () => s.dir });
  p.event({ type: 'rate_limit_event', rate_limit_info: { status: 'rejected', isUsingOverage: true, overageStatus: 'allowed', resetsAt: 1796500000, rateLimitType: 'five_hour', note: SECRET } });
  p.event({ type: 'rate_limit_event', rate_limit_info: { status: 'allowed', resetsAt: '2026-12-05T20:00:00Z' } });
  const [a, b] = linesOf(s.file);
  assert.deepStrictEqual(a.limit, { status: 'rejected', isUsingOverage: true, overageStatus: 'allowed', resetsAt: 1796500000, rateLimitType: 'five_hour' });
  assert.deepStrictEqual(b.limit, { status: 'allowed', resetsAt: '?' }, 'a text reset time is none to the publisher, so none here');
  assert.ok(!fs.readFileSync(s.file, 'utf8').includes('never to be kept'));
});

test('a sign-in error result is told from an ordinary one, as a yes or no', () => {
  const s = setup();
  fs.writeFileSync(s.flag, '');
  const p = traced('homer', fakePublisher([]), { now: s.clock.now, dir: () => s.dir });
  p.event({ type: 'result', is_error: true, result: 'Invalid API key \u00b7 Please run /login', api_error_status: 401 });
  p.event({ type: 'result', is_error: true, api_error: { status: 401 } });
  p.event({ type: 'result', is_error: true, result: 'Something else went wrong ' + SECRET });
  const [a, b, c] = linesOf(s.file);
  assert.strictEqual(a.apiErrorStatus, 401); assert.strictEqual(a.signInText, true);
  assert.strictEqual(b.status401, true);
  assert.strictEqual(c.signInText, undefined); assert.strictEqual(c.status401, undefined);
  const text = fs.readFileSync(s.file, 'utf8');
  assert.ok(!/never to be kept|login/i.test(text));
});

test('every block is kept, past fifty, so each result closes its call', () => {
  const s = setup();
  fs.writeFileSync(s.flag, '');
  const p = traced('homer', fakePublisher([]), { now: s.clock.now, dir: () => s.dir });
  const uses = []; for (let i = 0; i < 60; i += 1) uses.push({ type: 'tool_use', id: 'toolu_' + i, name: 'Bash' });
  p.event({ type: 'assistant', message: { content: uses } });
  const [l] = linesOf(s.file);
  assert.strictEqual(l.blocks.length, 60);
  assert.strictEqual(l.blocks[59], 'tool_use#60');
});

test('a new process starts its tool-call numbers over; a rekey says whether the session changed', () => {
  const s = setup();
  fs.writeFileSync(s.flag, '');
  const p = traced('homer', fakePublisher([]), { now: s.clock.now, dir: () => s.dir });
  p.started(1, 'sid-one');
  p.event({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'toolu_A', name: 'Bash' }] } });
  p.rekey('sid-one');
  p.rekey('sid-two');
  p.started(2, 'sid-three');
  p.event({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'toolu_B', name: 'Bash' }] } });
  p.event({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'toolu_A' }] } });   // the old process's call
  const l = linesOf(s.file);
  assert.deepStrictEqual(l.map((x) => x.blocks || x.same), [undefined, ['tool_use#1'], true, false, undefined, ['tool_use#1'], ['tool_result>2']]);
  assert.ok(!/sid-|toolu_/.test(fs.readFileSync(s.file, 'utf8')));
});

test('a rekey with no usable id is marked invalid and changes nothing', () => {
  const s = setup();
  fs.writeFileSync(s.flag, '');
  const p = traced('homer', fakePublisher([]), { now: s.clock.now, dir: () => s.dir });
  p.started(1, 'sid-one');
  p.rekey('');
  p.rekey(null);
  p.rekey('sid-one');
  const r = linesOf(s.file).filter((x) => x.call === 'rekey');
  assert.deepStrictEqual(r.map((x) => [x.valid, x.same]), [[false, false], [false, false], [true, true]]);
});

test('restarts on a nearly full file never take it past the cap', () => {
  const s = setup();
  fs.writeFileSync(s.flag, '');
  const max = 400;
  fs.writeFileSync(s.file, 'x'.repeat(max - 60) + '\n');   // just under the cap, not marked full
  for (let i = 0; i < 4; i += 1) {
    const p = traced('homer', fakePublisher([]), { now: s.clock.now, dir: () => s.dir, maxBytes: max });
    p.wrote(); p.wrote();
    s.clock.step(FLAG_CHECK_MS);
  }
  const text = fs.readFileSync(s.file, 'utf8');
  assert.ok(Buffer.byteLength(text) <= max, Buffer.byteLength(text) + ' bytes');
  assert.ok((text.match(/trace-full/g) || []).length <= 1);
});

test('a file deleted while on starts with its own trace-on line', () => {
  const s = setup();
  fs.writeFileSync(s.flag, '');
  const p = traced('homer', fakePublisher([]), { now: s.clock.now, dir: () => s.dir });
  p.wrote(); p.wrote();
  fs.rmSync(s.file);
  s.clock.step(FLAG_CHECK_MS);
  p.wrote();
  assert.strictEqual(JSON.parse(fs.readFileSync(s.file, 'utf8').split('\n')[0]).call, 'trace-on');
});

test('each line says which supervisor made it, and each record why it began', () => {
  const s = setup();
  fs.writeFileSync(s.flag, '');
  const a = traced('homer', fakePublisher([]), { now: s.clock.now, dir: () => s.dir });
  const b = traced('homer', fakePublisher([]), { now: s.clock.now, dir: () => s.dir });   // a second supervisor, overlapping
  a.started(1, 'x'); b.started(2, 'y'); a.stopped();
  fs.rmSync(s.flag); s.clock.step(FLAG_CHECK_MS); a.wrote();
  fs.writeFileSync(s.flag, ''); s.clock.step(FLAG_CHECK_MS); a.wrote();
  fs.rmSync(s.file); s.clock.step(FLAG_CHECK_MS); a.wrote();
  const all = fs.readFileSync(s.file, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.ok(all.every((l) => typeof l.sup === 'string' && l.sup.startsWith(process.pid + '.')));
  assert.deepStrictEqual(all.map((l) => [l.call, l.why]), [['trace-on', 'file'], ['wrote', undefined]]);
});

test('the record of an overlap keeps the two supervisors apart', () => {
  const s = setup();
  fs.writeFileSync(s.flag, '');
  const a = traced('homer', fakePublisher([]), { now: s.clock.now, dir: () => s.dir });
  const b = traced('homer', fakePublisher([]), { now: s.clock.now, dir: () => s.dir });
  a.started(1, 'x'); b.started(2, 'y'); a.stopped(); b.wrote();
  const all = fs.readFileSync(s.file, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const sups = [...new Set(all.map((l) => l.sup))];
  assert.strictEqual(sups.length, 2);
  assert.deepStrictEqual(all.filter((l) => l.sup === sups[0]).map((l) => [l.call, l.why]), [['trace-on', 'process'], ['started', undefined], ['stopped', undefined]]);
  assert.deepStrictEqual(all.filter((l) => l.sup === sups[1]).map((l) => [l.call, l.why]), [['trace-on', 'process'], ['started', undefined], ['wrote', undefined]]);
});

test('turned off then on again: the new record says flag', () => {
  const s = setup();
  fs.writeFileSync(s.flag, '');
  const p = traced('homer', fakePublisher([]), { now: s.clock.now, dir: () => s.dir });
  p.wrote();
  fs.rmSync(s.flag); s.clock.step(FLAG_CHECK_MS); p.wrote();
  fs.writeFileSync(s.flag, ''); s.clock.step(FLAG_CHECK_MS); p.wrote();
  const why = fs.readFileSync(s.file, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((l) => l.call === 'trace-on').map((l) => l.why);
  assert.deepStrictEqual(why, ['process', 'flag']);
});

test('an event that throws while it is shaped still reaches the publisher', () => {
  const s = setup();
  fs.writeFileSync(s.flag, '');
  const calls = [];
  const p = traced('homer', fakePublisher(calls), { now: s.clock.now, dir: () => s.dir });
  const e = { type: 'assistant', get message() { throw new Error('boom'); } };
  p.event(e);
  assert.strictEqual(calls[0][1], e);
});

/* Review 7: a recorded run, replayed through a fresh real publisher, makes the same state writes and the same reports.
   One clock and one timer queue per run; a run's timers fire in time order as the clock moves. */
function realRun(onLine) {
  let t = Date.parse('2026-12-05T18:00:00.000Z');
  const timers = [];
  const writes = [];
  const reports = [];
  const { publisher } = require('./win32streamstate');
  const pub = publisher('trace-replay-test', {
    write: (rec) => writes.push(JSON.parse(JSON.stringify(rec))), clear: () => {},
    setTimer: (fn, ms) => { const x = { at: t + ms, fn, done: false }; timers.push(x); return { unref() {} }; },
    now: () => t, onUnstarted: (u) => reports.push({ at: t, ...u }), usageDir: () => null, recordUsage: () => {},
  });
  const to = (ms) => {
    for (;;) {
      const due = timers.filter((x) => !x.done && x.at <= ms).sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      t = due.at; due.done = true; due.fn();
    }
    t = ms;
  };
  return { pub, to, now: () => t, writes, reports };
}
// What a write means to the card, less the words and ids a trace never keeps.
// The publisher stamps `at`, and a limit's or sign-in's `since`, from the real clock (not the injected one): left out too.
const meaning = (rec) => {
  const r = JSON.parse(JSON.stringify(rec, (k, v) => (k === 'sessionId' || k === 'line' ? undefined : v)));
  delete r.at;
  if ('step' in r) r.step = !!r.step;   // the step's words (a tool's command) are never kept: only whether there is one
  if (r.limit) delete r.limit.since;
  if (r.auth) delete r.auth.since;
  if (r.restarted) delete r.restarted.why;   // a restart's reason is the card's words, not kept
  return JSON.stringify(r);
};

test('a recorded run replays through the real publisher to the same writes and reports', () => {
  const s = setup();
  fs.writeFileSync(s.flag, '');
  const live = realRun();
  const p = traced('homer', live.pub, { now: live.now, dir: () => s.dir });
  const at = (sec, f) => { live.to(Date.parse('2026-12-05T18:00:00.000Z') + sec * 1000); f(); };
  at(0, () => p.started(100, 'session-a'));
  at(1, () => p.wrote());
  at(2, () => p.event({ type: 'system', subtype: 'init', session_id: 'session-a' }));
  at(3, () => p.event({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'toolu_1', name: 'Bash', input: { command: SECRET } }] } }));
  at(3.5, () => p.wrote());   // written behind the open turn
  at(9, () => p.event({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content: SECRET }] } }));
  at(10, () => p.event({ type: 'rate_limit_event', rate_limit_info: { status: 'rejected', resetsAt: 1796600000, rateLimitType: 'five_hour' } }));
  at(11, () => p.event({ type: 'assistant', message: { stop_reason: 'end_turn', content: [{ type: 'text', text: SECRET }] } }));
  at(12, () => p.event({ type: 'result', subtype: 'success', is_error: false, result: SECRET }));
  at(20, () => p.wrote());    // into an idle agent: no turn ever opens for it
  at(400, () => p.event({ type: 'result', is_error: true, result: 'Invalid API key · Please run /login', api_error_status: 401 }));
  at(405, () => p.event({ type: 'assistant', parent_tool_use_id: 'toolu_9', message: { content: [{ type: 'text', text: SECRET }] } }));   // a subagent's
  at(406, () => p.event({ type: 'assistant', error: 'authentication_failed', message: { is_api_error_message: true, content: [{ type: 'text', text: SECRET }] } }));
  at(410, () => p.rekey('session-b'));
  at(415, () => p.restarting());
  at(420, () => p.stopped());
  at(425, () => p.started(101, 'session-c'));
  at(426, () => p.wroteUntracked());
  at(427, () => p.event({ type: 'system', subtype: 'init', session_id: 'session-c' }));
  at(430, () => p.event({ type: 'result', subtype: 'success', is_error: false, result: SECRET }));
  at(440, () => p.wrote());
  at(800, () => p.stopped());
  assert.ok(live.reports.length >= 1, 'the run made a report to replay');

  const rep = realRun();
  let key = null;
  for (const l of fs.readFileSync(s.file, 'utf8').trim().split('\n').map((x) => JSON.parse(x))) {
    if (l.call === 'trace-on' || l.call === 'trace-full') continue;
    rep.to(Date.parse(l.t));
    if (l.call === 'event') rep.pub.event(require('./win32streamtrace').rebuildEvent(l));
    else if (l.call === 'started') { key = l.sid ? 's' + l.pid : null; rep.pub.started(l.pid, l.sid ? key : ''); }
    else if (l.call === 'rekey') { if (l.valid && !l.same) key = key + 'r'; rep.pub.rekey(l.valid ? key : ''); }
    else if (l.call === 'restarting') rep.pub.restarting(l.keepEarlier ? { keepEarlier: true } : undefined);
    else rep.pub[l.call]();
  }
  assert.deepStrictEqual(rep.writes.map(meaning), live.writes.map(meaning));
  assert.deepStrictEqual(rep.reports, live.reports);
});

test('a nearly full file deleted between checks starts over with its own trace-on, never stuck full', () => {
  const s = setup();
  fs.writeFileSync(s.flag, '');
  /* Sized from the real lines: four lines and the trace-on (S0), then a cap the stale count reaches on the 2nd line
     after the deletion while the marker still fits; so code that trusts the stale count writes the marker into the new
     file and sticks full. */
  const probe = setup();
  fs.writeFileSync(probe.flag, '');
  const q = traced('homer', fakePublisher([]), { now: probe.clock.now, dir: () => probe.dir });
  for (let i = 0; i < 4; i += 1) q.wrote();
  const S0 = fs.statSync(probe.file).size;
  const L = Buffer.byteLength(fs.readFileSync(probe.file, 'utf8').trim().split('\n').pop()) + 1;
  const M = L + 4;   // a marker line: "trace-full" is 5 characters longer than "wrote", less a little
  const max = S0 + 2 * L + M + Math.floor(L / 2);
  const p = traced('homer', fakePublisher([]), { now: s.clock.now, dir: () => s.dir, maxBytes: max });
  for (let i = 0; i < 4; i += 1) p.wrote();
  assert.ok(!/trace-full/.test(fs.readFileSync(s.file, 'utf8')), 'not full yet');
  fs.rmSync(s.file);
  for (let i = 0; i < 4; i += 1) p.wrote();   // before the next check notices
  for (let k = 0; k < 2; k += 1) { s.clock.step(FLAG_CHECK_MS); p.wrote(); }
  const all = fs.readFileSync(s.file, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  // Lines written before a check notices the deletion can come first (stated in the header); the record is marked.
  assert.ok(all.some((l) => l.call === 'trace-on' && l.why === 'file'), all.map((l) => l.call + ':' + l.why).join(','));
  assert.ok(!all.some((l) => l.call === 'trace-full'), 'not stuck full');
  assert.strictEqual(all.filter((l) => l.call === 'wrote').length, 6, all.map((l) => l.call).join(','));
});

test('a line a failed append lost is said by a trace-gap line before the next one written', () => {
  const s = setup();
  fs.writeFileSync(s.flag, '');
  const p = traced('homer', fakePublisher([]), { now: s.clock.now, dir: () => s.dir });
  p.wrote();
  const real = fs.appendFileSync;
  let fail = 2;
  fs.appendFileSync = (...a) => { if (fail > 0) { fail -= 1; throw Object.assign(new Error('busy'), { code: 'EBUSY' }); } return real(...a); };
  try { p.wrote(); p.wroteUntracked(); p.stopped(); } finally { fs.appendFileSync = real; }
  const calls = fs.readFileSync(s.file, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).map((l) => l.call + (l.dropped ? ':' + l.dropped : ''));
  assert.deepStrictEqual(calls, ['trace-on', 'wrote', 'trace-gap:2', 'stopped']);
});

test('the supervisor tag carries the process start, so a reused process id is not the same supervisor', () => {
  const s = setup();
  fs.writeFileSync(s.flag, '');
  traced('homer', fakePublisher([]), { now: s.clock.now, dir: () => s.dir }).wrote();
  const sup = JSON.parse(fs.readFileSync(s.file, 'utf8').split('\n')[0]).sup;
  const [pid, start] = sup.split('.');
  assert.strictEqual(pid, String(process.pid));
  const ms = parseInt(start, 36);
  assert.ok(Math.abs(ms - (Date.now() - process.uptime() * 1000)) < 5000, sup);
});
