'use strict';
/**
 * kosmos#10422, the Windows report hook: a session whose startup report could not reach the board is told "reporting is
 * OFF". When the board later takes one of its prompt reports, the session is told once that reporting is on again.
 * Driven through main() with stand-in proofs and fetches, as engine/kosmos-report-hook.lost-9422.test.js does.
 *   node --test engine/kosmos-report-hook.backon-10422.test.js
 */
require('../test-support/tmpscope');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-backon-10422-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;   // never the real board.token
const test = require('node:test');
const assert = require('node:assert/strict');
const hook = require('./kosmos-report-hook');

const BOARD = 'BOARDTOKEN_10422_' + 'e'.repeat(32);
const AGENT = 'cd'.repeat(16);
const ENV = { KOSMOS_AGENT_TOKEN: AGENT };
const evt = (name, source, sid) => JSON.stringify({ hook_event_name: name, session_id: sid || 's', ...(source ? { source } : {}) });
const reply = (body, status) => ({ ok: (status || 200) < 300, status: status || 200, text: async () => body });
const DOWN = async () => { throw Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:1'), { code: 'ECONNREFUSED' }); };
const UP = async (u) => (String(u).includes('/api/report') ? reply('{"recorded":true}') : reply('', 204));

/* One hook run in the given throttle folder, against a board that is down or up; returns what it printed. */
async function run(event, throttleDir, fetchImpl, source, sid) {
  let out = '';
  await hook.main({
    input: evt(event, source, sid), env: ENV, uid: -1, url: 'http://127.0.0.1:1', boardToken: BOARD, platform: 'win32', ppid: 10422,
    throttleDir, now: () => 1000, stdout: (s) => { out += s; }, retryPauseMs: 5, sleep: async () => {},
    proveBoard: async () => true, fetchImpl,
  });
  return out;
}
const told = (out) => { const l = out.split('\n').find((x) => x.includes('hookSpecificOutput')); return l ? JSON.parse(l).hookSpecificOutput : null; };
const marked = (dir) => fs.readdirSync(dir).some((f) => f.endsWith('.reportoff'));

test('kosmos#10422: a session that started with the board down is told reporting is on once the board takes a prompt', async () => {
  const dir = fs.mkdtempSync(path.join(SANDBOX, 'thr-'));
  const start = told(await run('SessionStart', dir, DOWN, 'startup'));
  assert.ok(start && /reporting is OFF/.test(start.additionalContext), 'premise: the startup said OFF: ' + JSON.stringify(start));
  assert.ok(marked(dir), 'no mark was left: ' + fs.readdirSync(dir).join(', '));
  const h = told(await run('UserPromptSubmit', dir, UP));
  assert.ok(h, 'the prompt after the board came up told the session nothing');
  assert.equal(h.hookEventName, 'UserPromptSubmit');
  assert.equal(h.additionalContext, hook.REPORT_OFF_NOTICE + hook.BACK_ON_SENTENCE);
  assert.equal(marked(dir), false, 'the mark stayed');
  assert.equal(told(await run('UserPromptSubmit', dir, UP)), null, 'told twice');
});

test('kosmos#10422: while the board stays down, a prompt does not say reporting is on, and the mark waits', async () => {
  const dir = fs.mkdtempSync(path.join(SANDBOX, 'thr-'));
  await run('SessionStart', dir, DOWN, 'startup');
  assert.equal(told(await run('UserPromptSubmit', dir, DOWN)), null, 'said something while the board was down');
  assert.ok(marked(dir), 'the mark went before reporting came back');
});

test('kosmos#10422 CONTROL: a startup that reached the board leaves no mark, and a prompt says nothing about reporting', async () => {
  const dir = fs.mkdtempSync(path.join(SANDBOX, 'thr-'));
  await run('SessionStart', dir, UP, 'startup');
  assert.equal(marked(dir), false);
  assert.equal(told(await run('UserPromptSubmit', dir, UP)), null, 'a prompt after a reached startup said something');
});

test('kosmos#10422: at a session event, startup, clear and no source drop the mark; resume, compact and a session end keep it', async () => {
  for (const [event, source, kept] of [
    ['SessionStart', 'startup', false], ['SessionStart', 'clear', false], ['SessionStart', '', false],
    ['SessionStart', 'resume', true], ['SessionStart', 'compact', true], ['SessionEnd', '', true],
  ]) {
    const dir = fs.mkdtempSync(path.join(SANDBOX, 'thr-'));
    await run('SessionStart', dir, DOWN, 'startup');
    assert.ok(marked(dir), 'premise: a mark was left');
    await run(event, dir, UP, source || undefined);
    assert.equal(marked(dir), kept, event + ' ' + (source || '(no source)') + (kept ? ' dropped the mark' : ' kept the last conversation\'s mark'));
  }
});

test('kosmos#10422: a resumed conversation that was told OFF is told reporting is on at its next prompt the board takes', async () => {
  const dir = fs.mkdtempSync(path.join(SANDBOX, 'thr-'));
  await run('SessionStart', dir, DOWN, 'startup');
  await run('SessionEnd', dir, DOWN);
  await run('SessionStart', dir, UP, 'resume');
  const h = told(await run('UserPromptSubmit', dir, UP));
  assert.ok(h && h.additionalContext === hook.REPORT_OFF_NOTICE + hook.BACK_ON_SENTENCE, JSON.stringify(h));
});

test('kosmos#10422: a lost turn end at the same prompt is told in the same one object, after the reporting-on sentence', async () => {
  const dir = fs.mkdtempSync(path.join(SANDBOX, 'thr-'));
  await run('SessionStart', dir, DOWN, 'startup');
  fs.writeFileSync(path.join(dir, hook.throttleKey(ENV, 10422) + '.reportlost'), 'idle not delivered: test');
  const out = await run('UserPromptSubmit', dir, UP);
  assert.equal(out.split('\n').filter((x) => x.includes('hookSpecificOutput')).length, 1, 'more than one object: ' + out);
  const h = told(out);
  assert.ok(h.additionalContext.startsWith(hook.REPORT_OFF_NOTICE + hook.BACK_ON_SENTENCE + ' Separately: Your last report'), h.additionalContext);
  assert.equal(marked(dir), false);
});

test('kosmos#10422: a startup whose answer was cut off (it said "could not confirm", not OFF) leaves no mark', async () => {
  const dir = fs.mkdtempSync(path.join(SANDBOX, 'thr-'));
  const abort = Object.assign(new Error('aborted'), { name: 'AbortError' });
  const CUT = async (u) => (String(u).includes('/api/report') ? { ok: true, status: 200, text: async () => { throw abort; } } : reply('', 204));
  const start = told(await run('SessionStart', dir, CUT, 'startup'));
  assert.ok(start && /could not confirm/.test(start.additionalContext), 'premise: the startup said it could not confirm: ' + JSON.stringify(start));
  assert.equal(marked(dir), false, 'a cut-off answer was marked as OFF');
});

test('kosmos#10422: a different conversation of the same agent (a resume of another one) is not told, and the mark goes', async () => {
  const dir = fs.mkdtempSync(path.join(SANDBOX, 'thr-'));
  await run('SessionStart', dir, DOWN, 'startup', 'conv-a');
  assert.ok(marked(dir), 'premise: a mark was left');
  await run('SessionStart', dir, UP, 'resume', 'conv-b');
  assert.equal(told(await run('UserPromptSubmit', dir, UP, undefined, 'conv-b')), null, 'conv-b was told about conv-a');
  assert.equal(marked(dir), false, 'the other conversation\'s mark stayed');
  // CONTROL: the same conversation, resumed, is told.
  const dir2 = fs.mkdtempSync(path.join(SANDBOX, 'thr-'));
  await run('SessionStart', dir2, DOWN, 'startup', 'conv-a');
  await run('SessionStart', dir2, UP, 'resume', 'conv-a');
  const h = told(await run('UserPromptSubmit', dir2, UP, undefined, 'conv-a'));
  assert.ok(h && h.additionalContext === hook.REPORT_OFF_NOTICE + hook.BACK_ON_SENTENCE, JSON.stringify(h));
});

test('kosmos#10422: on the prompt that says reporting is on, the file-owner notices wait a prompt (one object per run)', async () => {
  const dir = fs.mkdtempSync(path.join(SANDBOX, 'thr-'));
  const NOTICE = '{"hookSpecificOutput":{"hookEventName":"UserPromptSubmit","additionalContext":"Kosmos: a file notice."}}';
  let takes = 0;
  const WITH_NOTICES = async (u) => {
    if (String(u).includes('/api/report')) return reply('{"recorded":true}');
    if (String(u).includes('/api/file-notices/take')) { takes++; return reply('ack:a1\n' + NOTICE); }
    return reply('', 204);
  };
  await run('SessionStart', dir, DOWN, 'startup');
  const first = await run('UserPromptSubmit', dir, WITH_NOTICES);
  assert.equal(first.split('\n').filter((x) => x.includes('hookSpecificOutput')).length, 1, 'more than one object: ' + first);
  assert.equal(told(first).additionalContext, hook.REPORT_OFF_NOTICE + hook.BACK_ON_SENTENCE);
  assert.equal(takes, 0, 'the notices were taken on the back-on prompt and would be lost');
  const second = told(await run('UserPromptSubmit', dir, WITH_NOTICES));
  assert.equal(takes, 1, 'premise: the next prompt asked for the notices');
  assert.match(second.additionalContext, /a file notice/);
});

test('kosmos#10422: when the missed startup summary (#9601) is said at the same prompt, the reporting-on sentence waits a prompt', async () => {
  const dir = fs.mkdtempSync(path.join(SANDBOX, 'thr-'));
  const SUMMARY = JSON.stringify({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: 'Kosmos: a summary.' } });
  const WITH_AWAY = async (u) => {
    if (String(u).includes('/api/report')) return reply('{"recorded":true}');
    if (/\/api\/away\?/.test(String(u))) return reply(SUMMARY);
    return reply('', 204);
  };
  await run('SessionStart', dir, DOWN, 'startup');
  // Both marks at once cannot come from main() today (one is written on a failed startup, the other on a reached one).
  fs.writeFileSync(path.join(dir, hook.throttleKey(ENV, 10422) + '.awaymissed'), '1');
  const first = await run('UserPromptSubmit', dir, WITH_AWAY);
  assert.equal(first.split('\n').filter((x) => x.includes('hookSpecificOutput')).length, 1, 'more than one object: ' + first);
  assert.match(told(first).additionalContext, /a summary/, 'premise: the summary was said');
  assert.ok(marked(dir), 'the reporting-off mark went unsaid');
  const second = told(await run('UserPromptSubmit', dir, WITH_AWAY));
  assert.equal(second.additionalContext, hook.REPORT_OFF_NOTICE + hook.BACK_ON_SENTENCE);
  assert.equal(marked(dir), false);
});

/* kosmos#10627, through the real proof path: at a restart the board proof runs first and finds nothing listening, so
   no send is made. (The helper above stubs the proof as passed, which production never does with the board down.) */
async function runProved(event, throttleDir, proveBoard, fetchImpl, sid) {
  await hook.main({
    input: evt(event, event === 'SessionStart' ? 'startup' : undefined, sid), env: ENV, uid: -1, url: 'http://127.0.0.1:1', boardToken: BOARD,
    platform: 'win32', ppid: 10422, throttleDir, now: () => 1000, stdout: () => {}, retryPauseMs: 5, sleep: async () => {},
    proveBoard, fetchImpl,
  });
}
const REFUSED_PROOF = async () => ({ ok: false, why: 'request failed: ECONNREFUSED' });
const SLOW_PROOF = async () => ({ ok: false, why: 'timed out' });
const IMPOSTOR_PROOF = async () => ({ ok: false, why: 'the listener did not hold the token' });

/* kosmos#10627: the mark names the session on line 1 and says why on line 2, so the board can tell a restart's
   "could not be reached" from a refusal; the hook's own back-on check still reads line 1. */
test('kosmos#10627: an unreachable board marks "unreachable", a refusal "refused"; line 1 is the session', async () => {
  const body = (dir) => fs.readFileSync(path.join(dir, fs.readdirSync(dir).find((f) => f.endsWith('.reportoff'))), 'utf8');
  const down = fs.mkdtempSync(path.join(SANDBOX, 'thr-'));
  await runProved('SessionStart', down, REFUSED_PROOF, UP, 'sess-down');
  assert.equal(body(down), 'sess-down\nunreachable');
  const REFUSE = async (u) => (String(u).includes('/api/report') ? reply('{"recorded":false,"because":"no such agent"}', 403) : reply('', 204));
  const refused = fs.mkdtempSync(path.join(SANDBOX, 'thr-'));
  const said = told(await run('SessionStart', refused, REFUSE, 'startup', 'sess-ref'));
  assert.ok(said && /reporting is OFF/.test(said.additionalContext), 'premise: the refusal said OFF: ' + JSON.stringify(said));
  assert.equal(body(refused), 'sess-ref\nrefused');
  // The back-on check reads line 1: the same session is told reporting is on; another session drops it unsaid.
  const h = told(await run('UserPromptSubmit', down, UP, undefined, 'sess-down'));
  assert.ok(h && h.additionalContext.endsWith(hook.BACK_ON_SENTENCE), 'the same session was not told reporting is on');
  await run('UserPromptSubmit', refused, UP, undefined, 'sess-other');
  assert.equal(marked(refused), false, 'another session\'s prompt left the mark');
});

test('kosmos#10627: a 5xx answer is "refused" (a board that answered); a send that failed after the proof passed too', async () => {
  const body = (dir) => fs.readFileSync(path.join(dir, fs.readdirSync(dir).find((f) => f.endsWith('.reportoff'))), 'utf8');
  const FAILING = async (u) => (String(u).includes('/api/report') ? reply('', 503) : reply('', 204));
  const dir = fs.mkdtempSync(path.join(SANDBOX, 'thr-'));
  await run('SessionStart', dir, FAILING, 'startup', 'sess-503');
  assert.equal(body(dir), 'sess-503\nrefused');
  // A send that timed out, was reset or was refused after the proof passed: a board was there moments before.
  const ABORTED = async (u) => { if (String(u).includes('/api/report')) throw Object.assign(new Error('This operation was aborted'), { name: 'AbortError' }); return reply('', 204); };
  const RESET = async (u) => { if (String(u).includes('/api/report')) throw Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' }); return reply('', 204); };
  for (const [fetchImpl, sid] of [[ABORTED, 'sess-aborted'], [RESET, 'sess-reset'], [DOWN, 'sess-refusedsend']]) {
    const d = fs.mkdtempSync(path.join(SANDBOX, 'thr-'));
    await run('SessionStart', d, fetchImpl, 'startup', sid);
    assert.equal(body(d), sid + '\nrefused');
  }
});


test('kosmos#10627: a board proof that finds nothing listening (refused or no answer in time) marks "unreachable"', async () => {
  const body = (dir) => fs.readFileSync(path.join(dir, fs.readdirSync(dir).find((f) => f.endsWith('.reportoff'))), 'utf8');
  for (const [proof, sid] of [[REFUSED_PROOF, 'sess-refusedproof'], [SLOW_PROOF, 'sess-slowproof']]) {
    const dir = fs.mkdtempSync(path.join(SANDBOX, 'thr-'));
    await runProved('SessionStart', dir, proof, UP, sid);
    assert.equal(body(dir), sid + '\nunreachable');
  }
  // CONTROL: a listener that answers but cannot prove it is this Kosmos is not a restart: "refused".
  const dir = fs.mkdtempSync(path.join(SANDBOX, 'thr-'));
  await runProved('SessionStart', dir, IMPOSTOR_PROOF, UP, 'sess-impostor');
  assert.equal(body(dir), 'sess-impostor\nrefused');
});

test('kosmos#10627: a later report that found no board notes its time on line 3 and keeps the mark\'s own time; an answer, or a send that timed out, notes nothing', async () => {
  const markOf = (dir) => path.join(dir, fs.readdirSync(dir).find((f) => f.endsWith('.reportoff')));
  const lines = (dir) => fs.readFileSync(markOf(dir), 'utf8').split('\n');
  const aged = (dir) => { const t = new Date(Date.now() - 3600000); fs.utimesSync(markOf(dir), t, t); return t.getTime(); };
  const sameTime = (dir, t) => assert.ok(Math.abs(fs.statSync(markOf(dir)).mtimeMs - t) < 2000, 'the mark\'s own time moved');
  for (const [proof, sid] of [[REFUSED_PROOF, 'sess-renew'], [SLOW_PROOF, 'sess-renew-slow']]) {
    const dir = fs.mkdtempSync(path.join(SANDBOX, 'thr-'));
    await runProved('SessionStart', dir, REFUSED_PROOF, UP, sid);
    const t = aged(dir);
    await runProved('UserPromptSubmit', dir, proof, UP, sid);
    const l = lines(dir);
    assert.deepEqual(l.slice(0, 2), [sid, 'unreachable']);
    assert.ok(Date.parse(l[2]) > t + 60000, 'a report that found no board noted no time: ' + JSON.stringify(l));
    sameTime(dir, t);
  }
  // CONTROLS: a board that answered and refused (403), and a send that timed out (the board may have kept it).
  const REFUSE = async (u) => (String(u).includes('/api/report') ? reply('{"recorded":false,"because":"no such agent"}', 403) : reply('', 204));
  const ABORT = async (u) => { if (String(u).includes('/api/report')) throw Object.assign(new Error('aborted'), { name: 'AbortError' }); return reply('', 204); };
  for (const [fetchImpl, what] of [[REFUSE, 'an answered refusal'], [ABORT, 'a send that timed out']]) {
    const dir = fs.mkdtempSync(path.join(SANDBOX, 'thr-'));
    await runProved('SessionStart', dir, REFUSED_PROOF, UP, 'sess-c');
    const t = aged(dir);
    await runProved('UserPromptSubmit', dir, async () => true, fetchImpl, 'sess-c');
    assert.deepEqual(lines(dir), ['sess-c', 'unreachable'], what + ' noted a time');
    sameTime(dir, t);
  }
});
