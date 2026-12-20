'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#10272: engine/feedbackverbs.js on its own: why a failed save says why, what a verb that throws says, the order
 * text is said in, and what input is refused. The route, and the card's report end to end through the CLI, are in
 * server.feedback-run-10272.test.js.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-feedbackverbs-10272-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
test.after(() => fs.rmSync(SANDBOX, { recursive: true, force: true }));

const verbs = require('./feedbackverbs');

test('#10272 a save that fails says why, from the error\'s code and never its message', () => {
  assert.match(verbs.whySave({ code: 'EACCES', message: '/Users/someone/secret/path' }), /not allowed to write/);
  assert.match(verbs.whySave({ code: 'EPERM' }), /^this session is not allowed to write/);
  assert.match(verbs.whySave({ code: 'EPERM' }, true), /^Kosmos itself is not allowed to write/, 'on the board it is the board that could not');
  assert.match(verbs.whySave({ code: 'ENOSPC' }), /disk is full/);
  assert.match(verbs.whySave({ code: 'ENOENT' }), /not where it is expected/);
  assert.equal(verbs.whySave({ code: 'EIO' }), 'the file could not be written (EIO)');
  assert.equal(verbs.whySave({ code: '/a path; not a code', message: 'x' }), 'the file could not be written');
  assert.equal(verbs.whySave(null), 'the file could not be written');
  for (const e of [{ code: 'EACCES', message: '/Users/someone/secret/path' }, { code: 'x/y' }]) assert.doesNotMatch(verbs.whySave(e), /someone|x\/y/);
});

test('#10272 a save into a folder that cannot be written is refused with the reason, here', { skip: process.platform === 'win32' || (process.getuid && process.getuid() === 0) }, async () => {
  // The data folder exists and is read-only: what a sandboxed session meets, without the sandbox.
  const data = path.join(SANDBOX, 'data');
  fs.mkdirSync(data, { recursive: true });
  const before = fs.statSync(data).mode;
  // Every folder the engine may create first sits under the data root, so a read-only root refuses the save.
  for (const d of fs.readdirSync(data)) fs.rmSync(path.join(data, d), { recursive: true, force: true });
  fs.chmodSync(data, 0o555);
  try {
    const out = []; const err = [];
    const code = await verbs.main('write', { body: 'a made-up report' }, { AGENT_WORKFORCE_DATA: data }, { stdout: (s) => out.push(s), stderr: (s) => err.push(s) });
    assert.equal(code, 3);
    assert.equal(out.join(''), '', 'no save line: the CLI must not say saved');
    assert.match(err.join(''), /^Nothing was saved: this session is not allowed to write in Kosmos's data folder on this computer\.\n$/);
  } finally { fs.chmodSync(data, before); }
});

/* A stub engine folder: only what one verb loads, so a verb can be made to throw, or watched in order. */
function stubEngine(files) {
  const dir = fs.mkdtempSync(path.join(SANDBOX, 'engine-'));
  for (const [name, src] of Object.entries(files)) fs.writeFileSync(path.join(dir, name + '.js'), src);
  return dir;
}

test('#10272 a verb\'s own sentence is printed as it is, and a bare reason as one sentence', async () => {
  assert.equal(verbs.errText('day', 'Usage: kosmos feedback day\n'), 'Usage: kosmos feedback day\n');
  assert.equal(verbs.errText('write', 'this computer\'s disk is full'), 'Nothing was saved: this computer\'s disk is full.\n');
  assert.equal(verbs.errText('show', 'x'), 'Kosmos could not read that: x.\n');
  assert.equal(verbs.errText('day', ''), '');
});

test('#10272 a read that throws fails with a sentence, never in silence and never with the error\'s words', async () => {
  const dir = stubEngine({
    feedback: 'module.exports = { showArgs: () => ({}), writer: () => "mara", showText: () => { const e = new TypeError("/Users/someone/private"); e.code = "EIO"; throw e; } };',
    feedbackday: 'module.exports = { dayArg: () => ({}), recordWho: () => { throw new RangeError("/Users/someone/private"); } };',
  });
  for (const v of ['show', 'day']) {
    const out = []; const err = [];
    const code = await verbs.main(v, { argv: [] }, {}, { engineDir: dir, stdout: (s) => out.push(s), stderr: (s) => err.push(s) });
    assert.equal(code, 1, v);
    assert.equal(out.join(''), '');
    assert.match(err.join(''), /^Kosmos could not read that: Kosmos hit (TypeError \(EIO\)|RangeError) while doing it\.\n$/, v);
    assert.doesNotMatch(err.join(''), /someone/);
  }
});

test('#10272 the save line is said before the report is sent, so a send that never ends cannot hide a save', async () => {
  const dir = stubEngine({
    feedback: 'module.exports = { isDateKey: () => true, writer: () => "mara", write: () => ({ date: "2026-01-02" }), today: () => "2026-01-02" };',
    feedbacksend: 'module.exports = { sendNow: () => new Promise(() => {}), writeMessage: () => "sent" };',
  });
  const out = [];
  const p = verbs.main('write', { body: 'x' }, {}, { engineDir: dir, stdout: (s) => out.push(s), stderr: () => {} });
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(out, ['SAVED\n'], 'said while the send is still pending');
  void p;
  // And gathered whole, in order, when nobody is listening as it goes (the board's answer).
  const dir2 = stubEngine({
    feedback: 'module.exports = { isDateKey: () => true, writer: () => "mara", write: () => ({ date: "2026-01-02" }), today: () => "2026-01-02" };',
    feedbacksend: 'module.exports = { sendNow: async () => ({ state: "sent" }), writeMessage: (s) => "it was " + s };',
  });
  assert.deepEqual(await verbs.run('write', { body: 'x' }, {}, { dir: dir2 }), { code: 0, out: 'SAVED\nit was sent', err: '' });
});

test('#10272 input of the wrong kind is refused, never coerced into a report', async () => {
  for (const body of [{ a: 1 }, 7, null, undefined, ['x']]) {
    const w = await verbs.run('write', { body }, { AGENT_WORKFORCE_DATA: path.join(SANDBOX, 'never') });
    assert.deepEqual([w.code, w.out, w.err], [3, '', 'Nothing was saved: a report is text.\n']);
    assert.equal((await verbs.run('note', { body }, {})).code, 3);
  }
  const d = await verbs.run('write', { body: 'x', day: '../../evil' }, {});
  assert.deepEqual([d.code, d.err], [3, 'Nothing was saved: the day must be a real day, as YYYY-MM-DD.\n']);
  assert.equal((await verbs.run('unchanged', { note: { a: 1 } }, {})).code, 1);
});

test('#10272 on the board, a caller the feedback code cannot name gets nothing and writes nothing', async () => {
  // writer() answers null: what a token the board accepted but feedback cannot name looks like.
  const calls = path.join(SANDBOX, 'calls.txt');
  const log = (n) => 'require("node:fs").appendFileSync(' + JSON.stringify(calls) + ', "' + n + '\\n")';
  const dir = stubEngine({
    feedback: 'module.exports = { isDateKey: () => true, today: () => "2026-01-02", dateKey: () => "2026-01-01", writer: () => null, showArgs: () => ({}),'
      + ' write: () => { ' + log('write') + '; return { date: "2026-01-02" }; }, note: () => { ' + log('note') + '; return { ok: true, date: "2026-01-02" }; },'
      + ' unchanged: () => { ' + log('unchanged') + '; return { ok: true, day: "2026-01-01", body: "b" }; }, showText: () => { ' + log('show') + '; return "EVERY REPORT"; } };',
    feedbacksend: 'module.exports = { sendNow: async () => ({}), writeMessage: () => "m", noteMessage: () => "m" };',
  });
  for (const [verb, input, code] of [['write', { body: 'x' }, 3], ['note', { body: 'x' }, 3], ['show', { argv: [] }, 1], ['unchanged', { note: '' }, 1]]) {
    const r = await verbs.run(verb, input, {}, { dir, own: true });
    assert.equal(r.code, code, verb);
    assert.equal(r.out, '', verb + ': not a line');
    assert.match(r.err, /cannot tell which agent is asking/, verb);
  }
  assert.equal(fs.existsSync(calls), false, 'nothing was read or written for nobody');
  // CONTROL: the same engine without `own` (a session on this computer, as before) runs each of them.
  for (const [verb, input] of [['write', { body: 'x' }], ['note', { body: 'x' }], ['show', { argv: [] }], ['unchanged', { note: '' }]]) {
    assert.equal((await verbs.run(verb, input, {}, { dir })).code, 0, verb);
  }
  assert.deepEqual(fs.readFileSync(calls, 'utf8').trim().split('\n').sort(), ['note', 'show', 'unchanged', 'write']);
});

test('#10272 every word of a day note is passed on, however many', async () => {
  const dir = stubEngine({
    feedbackday: 'module.exports = { NOTE_USAGE: "u", recordWho: () => ({ name: "mara" }), addNote: (who, argv) => ({ count: argv.length }) };',
  });
  const words = Array.from({ length: 40 }, (_, i) => 'w' + i);
  const r = await verbs.run('daynote', { argv: words }, {}, { dir });
  assert.equal(r.code, 0);
  assert.match(r.out, /\(40 today\)/, 'forty words in, forty words reach addNote (a cut at 16 is what this caught)');
});

test('#10272 a name that is not a verb is refused, the object\'s own included', async () => {
  for (const v of ['pull', 'triage', 'list', 'constructor', '__proto__', 'toString', '']) {
    const r = await verbs.run(v, {}, {});
    assert.equal(r.code, 2, v);
    assert.match(r.err, /does not know that feedback command/);
  }
  assert.deepEqual(verbs.VERBS.slice().sort(), ['day', 'daynote', 'note', 'show', 'unchanged', 'withdraw', 'write']);   // kosmos#11560: withdraw touches only the caller's own section
});
