'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#10272: engine/feedbackverbs.js, the parts a board is not needed for: which sessions go through the board, what
 * is sent to it and how each answer is read, why a failed save says why, and where a verb's text is printed. The route
 * itself, and the card's report end to end, are in server.feedback-run-10272.test.js.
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

const TOKEN = 'ab'.repeat(32);
const sandboxed = { KOSMOS_AGENT_TOKEN_ONLY: '1', KOSMOS_AGENT_TOKEN: TOKEN, KOSMOS_FEEDBACK_URL: 'http://127.0.0.1:1' };
const answer = (status, body) => async () => ({ status, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) });

test('#10272 only a token-only session with a well-formed token goes through the board', () => {
  assert.equal(verbs.viaBoard(sandboxed), true);
  assert.equal(verbs.viaBoard({ KOSMOS_AGENT_TOKEN: TOKEN }), false, 'the switch off (the default): here, as before');
  assert.equal(verbs.viaBoard({ KOSMOS_AGENT_TOKEN_ONLY: '0', KOSMOS_AGENT_TOKEN: TOKEN }), false);
  assert.equal(verbs.viaBoard({ KOSMOS_AGENT_TOKEN_ONLY: '1' }), false, 'no token');
  assert.equal(verbs.viaBoard({ KOSMOS_AGENT_TOKEN_ONLY: '1', KOSMOS_AGENT_TOKEN: 'AB12' }), false, 'upper case is not the token\'s shape');
  assert.equal(verbs.viaBoard({ KOSMOS_AGENT_TOKEN_ONLY: '1', KOSMOS_AGENT_TOKEN: 'ab cd' }), false);
  assert.equal(verbs.viaBoard({}), false);
});

test('#10272 the board is sent the verb, its input and the agent\'s own token, and its answer is carried back whole', async () => {
  const seen = [];
  const fetchImpl = async (url, init) => { seen.push({ url, init }); return { status: 200, text: async () => JSON.stringify({ code: 5, out: 'the out', err: '' }) }; };
  const r = await verbs.ask('unchanged', { note: 'a line' }, sandboxed, { fetchImpl });
  assert.deepEqual(r, { code: 5, out: 'the out', err: '' });
  assert.equal(seen.length, 1);
  assert.equal(seen[0].url, 'http://127.0.0.1:1/api/feedback/run');
  assert.equal(seen[0].init.method, 'POST');
  assert.equal(seen[0].init.headers['x-kosmos-agent-token'], TOKEN);
  assert.equal(seen[0].init.headers['x-kosmos-board-token'], undefined, 'the person\'s token is never sent');
  assert.deepEqual(JSON.parse(seen[0].init.body), { verb: 'unchanged', input: { note: 'a line' } });
  assert.doesNotMatch(seen[0].init.body, new RegExp(TOKEN), 'the token is a header, never in the body');
});

test('#10272 every way the board can fail to answer is the verb\'s own "could not" code, with a reason', async () => {
  const cases = [
    ['no address', { ...sandboxed, KOSMOS_FEEDBACK_URL: '' }, answer(200, {}), /not told where the board is/],
    ['not an address', { ...sandboxed, KOSMOS_FEEDBACK_URL: 'file:///etc' }, answer(200, {}), /not told where the board is/],
    ['unreachable', sandboxed, async () => { throw new Error('ECONNREFUSED'); }, /did not answer; try again/],
    ['an older board', sandboxed, answer(404, 'not found'), /older than this command/],
    ['refused, with words', sandboxed, answer(403, { error: 'we do not know that token\nline two' }), /the Kosmos board said: we do not know that token line two$/],
    ['refused, no words', sandboxed, answer(500, '<html>'), /refused it \(500\)/],
    ['200 that is not an answer', sandboxed, answer(200, { ok: true }), /refused it \(200\)/],
    ['a code that is not a whole number', sandboxed, answer(200, { code: '0', out: '', err: '' }), /refused it \(200\)/],
  ];
  for (const [name, env, fetchImpl, why] of cases) {
    const w = await verbs.ask('write', { body: 'x' }, env, { fetchImpl });
    assert.equal(w.code, 3, name + ': a save reads 3 as not saved');
    assert.equal(w.out, '', name + ': and no save line');
    assert.match(w.err, why, name);
    const d = await verbs.ask('day', { argv: [] }, env, { fetchImpl });
    assert.equal(d.code, 1, name + ': a read fails with 1');
  }
  assert.equal(verbs.failCode('note'), 3);
  assert.equal(verbs.failCode('unchanged'), 1, 'the CLI reads 1 from --unchanged as "could not read your earlier reports"');
});

test('#10272 a save that fails says why, from the error\'s code and never its message', () => {
  assert.match(verbs.whySave({ code: 'EACCES', message: '/Users/someone/secret/path' }), /not allowed to write/);
  assert.match(verbs.whySave({ code: 'EPERM' }), /not allowed to write/);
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

test('#10272 main prints a verb\'s own sentence as it is, and a bare reason as one sentence', async () => {
  const io = (o) => ({ fetchImpl: answer(200, o), stdout: (s) => io.out.push(s), stderr: (s) => io.err.push(s) });
  io.out = []; io.err = [];
  assert.equal(await verbs.main('day', { argv: ['--x'] }, sandboxed, io({ code: 2, out: '', err: 'Usage: kosmos feedback day\n' })), 2);
  assert.deepEqual(io.err, ['Usage: kosmos feedback day\n']);
  io.out = []; io.err = [];
  assert.equal(await verbs.main('show', { argv: [] }, sandboxed, io({ code: 0, out: 'your report\n', err: '' })), 0);
  assert.deepEqual([io.out, io.err], [['your report\n'], []]);
  io.out = []; io.err = [];
  assert.equal(await verbs.main('day', { argv: [] }, sandboxed, { ...io({}), fetchImpl: async () => { throw new Error('down'); } }), 1);
  assert.deepEqual(io.err, ['Kosmos could not read that: the Kosmos board did not answer; try again in a minute.\n']);
  io.out = []; io.err = [];
  assert.equal(await verbs.main('note', { body: 'x' }, sandboxed, { ...io({}), fetchImpl: async () => { throw new Error('down'); } }), 3);
  assert.deepEqual(io.err, ['Nothing was saved: the Kosmos board did not answer; try again in a minute.\n']);
});

test('#10272 a name that is not a verb is refused, the object\'s own included', async () => {
  for (const v of ['pull', 'triage', 'list', 'constructor', '__proto__', 'toString', '']) {
    const r = await verbs.run(v, {}, {});
    assert.equal(r.code, 2, v);
    assert.match(r.err, /does not know that feedback command/);
  }
  assert.deepEqual(verbs.VERBS.slice().sort(), ['day', 'daynote', 'note', 'show', 'unchanged', 'write']);
});
