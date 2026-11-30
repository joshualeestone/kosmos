'use strict';
/**
 * kosmos#9422 item 1 slice 2, the Windows report hook: a turn-end report (an agent's Stop) lost twice is told to the
 * agent once, at its next prompt, as that turn's additionalContext, labelled as the start-of-session sentence is (as
 * install/kosmos-report-hook.sh does; report-hook-lost-9422.test.js). Driven through main() with stand-in proofs and
 * fetches, as engine/kosmos-report-hook.turnend-8230.test.js does.
 *   node --test engine/kosmos-report-hook.lost-9422.test.js
 */
require('../test-support/tmpscope');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-lost-9422-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;   // never the real board.token
const test = require('node:test');
const assert = require('node:assert/strict');
const hook = require('./kosmos-report-hook');

const BOARD = 'BOARDTOKEN_9422_' + 'e'.repeat(32);
const AGENT = 'ab'.repeat(16);
const ENV = { KOSMOS_AGENT_TOKEN: AGENT };
const evt = (name) => JSON.stringify({ hook_event_name: name, session_id: 's' });
const reply = (body, status) => ({ ok: (status || 200) < 300, status: status || 200, text: async () => body });
const LOSS = () => reply('{"recorded":false,"because":"we could not save that report"}');

/* One hook run in the given throttle folder; returns what it printed. */
async function run(event, throttleDir, answers = []) {
  let out = '';
  let fi = 0;
  await hook.main({
    input: evt(event), env: ENV, uid: -1, url: 'http://127.0.0.1:1', boardToken: BOARD, platform: 'win32', ppid: 4242,
    throttleDir, now: () => 1000, stdout: (s) => { out += s; }, retryPauseMs: 5, sleep: async () => {},
    proveBoard: async () => true,
    fetchImpl: async (u) => (String(u).includes('/api/report') ? (answers[fi++] || reply('{"recorded":true}')) : reply('', 204)),
  });
  return out;
}
const told = (out) => { const l = out.split('\n').find((x) => x.includes('hookSpecificOutput')); return l ? JSON.parse(l).hookSpecificOutput : null; };

test('kosmos#9422: a Stop lost twice is told at the next prompt, once, with the hook\'s own reason', async () => {
  const dir = fs.mkdtempSync(path.join(SANDBOX, 'thr-'));
  await run('Stop', dir, [LOSS(), LOSS()]);
  assert.ok(fs.readdirSync(dir).some((f) => f.endsWith('.reportlost')), 'no mark was left: ' + fs.readdirSync(dir).join(', '));
  const h = told(await run('UserPromptSubmit', dir));
  assert.ok(h, 'the next prompt told the agent nothing');
  assert.equal(h.hookEventName, 'UserPromptSubmit');
  assert.ok(h.additionalContext.startsWith(hook.REPORT_OFF_NOTICE + 'Your last report to the board, at the end of a turn, did not reach it ('), h.additionalContext);
  assert.match(h.additionalContext, /idle not delivered after a retry: the board did not record it \(we could not save that report\)/);
  assert.equal(fs.readdirSync(dir).some((f) => f.endsWith('.reportlost')), false, 'the mark stayed');
  assert.equal(told(await run('UserPromptSubmit', dir)), null, 'told twice');
});

test('kosmos#9422 CONTROL: a Stop that lands leaves no mark, and the next prompt tells nothing', async () => {
  const dir = fs.mkdtempSync(path.join(SANDBOX, 'thr-'));
  await run('Stop', dir);
  assert.equal(fs.readdirSync(dir).some((f) => f.endsWith('.reportlost')), false);
  assert.equal(told(await run('UserPromptSubmit', dir)), null);
});

test('kosmos#9422: a later Stop that lands clears an earlier lost one\'s mark, and so does a new session', async () => {
  const dir = fs.mkdtempSync(path.join(SANDBOX, 'thr-'));
  await run('Stop', dir, [LOSS(), LOSS()]);
  assert.ok(fs.readdirSync(dir).some((f) => f.endsWith('.reportlost')), 'premise: a mark was left');
  await run('Stop', dir);
  assert.equal(fs.readdirSync(dir).some((f) => f.endsWith('.reportlost')), false, 'a newer turn end landed and the old mark stayed');
  await run('Stop', dir, [LOSS(), LOSS()]);
  await run('SessionStart', dir);
  assert.equal(fs.readdirSync(dir).some((f) => f.endsWith('.reportlost')), false, 'a new session would be told the last one\'s loss');
});

test('kosmos#9422: the supervisor\'s in-process idle (noRetry) leaves no mark: its runners never run a prompt here', async () => {
  const dir = fs.mkdtempSync(path.join(SANDBOX, 'thr-'));
  await hook.main({
    input: evt('Stop'), env: ENV, uid: -1, url: 'http://127.0.0.1:1', boardToken: BOARD, platform: 'win32', ppid: 4242,
    throttleDir: dir, now: () => 1000, stdout: () => {}, retryPauseMs: 5, sleep: async () => {}, noRetry: true,
    proveBoard: async () => true, fetchImpl: async () => LOSS(),
  });
  assert.ok(fs.existsSync(path.join(dir, 'turn-end-failures.log')), 'premise: the loss was noted');
  assert.equal(fs.readdirSync(dir).some((f) => f.endsWith('.reportlost')), false);
});

test('kosmos#9422 review 5: an answer that was cut off leaves no mark (it may have recorded)', async () => {
  const dir = fs.mkdtempSync(path.join(SANDBOX, 'thr-'));
  const abort = Object.assign(new Error('aborted'), { name: 'AbortError' });
  const cut = { ok: true, status: 200, text: async () => { throw abort; } };
  await run('Stop', dir, [cut, cut]);
  assert.ok(fs.existsSync(path.join(dir, 'turn-end-failures.log')), 'premise: the cut answer was noted');
  assert.match(fs.readFileSync(path.join(dir, 'turn-end-failures.log'), 'utf8'), /unconfirmed/, 'premise: noted as a cut answer, not a loss');
  assert.equal(fs.readdirSync(dir).some((f) => f.endsWith('.reportlost')), false);
});

test('kosmos#9422 review 5: SessionEnd clears a mark; a SessionStart that carries the conversation on (compact, resume) keeps it', async () => {
  for (const [event, source, kept] of [['SessionEnd', null, false], ['SessionStart', 'startup', false], ['SessionStart', 'clear', false], ['SessionStart', 'compact', true], ['SessionStart', 'resume', true]]) {
    const dir = fs.mkdtempSync(path.join(SANDBOX, 'thr-'));
    await run('Stop', dir, [LOSS(), LOSS()]);
    assert.ok(fs.readdirSync(dir).some((f) => f.endsWith('.reportlost')), 'premise: a mark was left');
    await hook.main({
      input: JSON.stringify({ hook_event_name: event, session_id: 's', ...(source ? { source } : {}) }), env: ENV, uid: -1, url: 'http://127.0.0.1:1',
      boardToken: BOARD, platform: 'win32', ppid: 4242, throttleDir: dir, now: () => 1000, stdout: () => {}, retryPauseMs: 5, sleep: async () => {},
      proveBoard: async () => true, fetchImpl: async () => reply('{"recorded":true}'),
    });
    assert.equal(fs.readdirSync(dir).some((f) => f.endsWith('.reportlost')), kept, event + ' ' + source);
  }
});

test('kosmos#9422: the Mac hook and the Windows hook say the same sentence', () => {
  const sh = fs.readFileSync(path.join(__dirname, '..', 'install', 'kosmos-report-hook.sh'), 'utf8');
  const m = /"\$\(json_text "(Your last report to the board, at the end of a turn, did not reach it \()\$\{_lost:-no reason was given\}(\)\. [^"]*)"\)"/.exec(sh);
  assert.ok(m, 'the Mac hook\'s sentence was not found');
  assert.equal(m[1] + 'X' + m[2], hook.lostSentence('X'));
});
