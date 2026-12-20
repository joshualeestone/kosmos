'use strict';
/**
 * kosmos#11603, the Windows report hook: an agent waiting on a person (needs_you) has every prompt's automatic working
 * report answered 200 { recorded: false, skipped: "waiting" }: the board kept the wait. A session of that agent told
 * "reporting is OFF" at its start (the board was down, as after a crash) must still be told reporting is on again, since
 * that answer proves the board is up and knows the agent. Driven through main() as kosmos-report-hook.backon-10422.test.js.
 *   node --test engine/kosmos-report-hook.backonskip-11603.test.js
 */
require('../test-support/tmpscope');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-backonskip-11603-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;   // never the real board.token
const test = require('node:test');
const assert = require('node:assert/strict');
const hook = require('./kosmos-report-hook');

const BOARD = 'BOARDTOKEN_11603_' + 'f'.repeat(32);
const AGENT = 'ab'.repeat(16);
const ENV = { KOSMOS_AGENT_TOKEN: AGENT };
const evt = (name, source, sid) => JSON.stringify({ hook_event_name: name, session_id: sid || 's', ...(source ? { source } : {}) });
const reply = (body, status) => ({ ok: (status || 200) < 300, status: status || 200, text: async () => body });
const DOWN = async () => { throw Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:1'), { code: 'ECONNREFUSED' }); };
/* The board's own words for the skip (server.js POST /api/report, engine/selfreport.js), as measured on 0.8.68. */
const SKIPPED = '{"recorded":false,"because":"it is waiting on a person (needs_you), so an automatic working did not overwrite that","skipped":"waiting"}';
const answering = (body, status) => async (u) => (String(u).includes('/api/report') ? reply(body, status) : reply('', 204));

async function run(event, throttleDir, fetchImpl, source, sid) {
  let out = '';
  await hook.main({
    input: evt(event, source, sid), env: ENV, uid: -1, url: 'http://127.0.0.1:1', boardToken: BOARD, platform: 'win32', ppid: 11603,
    throttleDir, now: () => 1000, stdout: (s) => { out += s; }, retryPauseMs: 5, sleep: async () => {},
    proveBoard: async () => true, fetchImpl,
  });
  return out;
}
const told = (out) => { const l = out.split('\n').find((x) => x.includes('hookSpecificOutput')); return l ? JSON.parse(l).hookSpecificOutput : null; };
const marked = (dir) => fs.readdirSync(dir).some((f) => f.endsWith('.reportoff'));
async function toldOff() {
  const dir = fs.mkdtempSync(path.join(SANDBOX, 'thr-'));
  const start = told(await run('SessionStart', dir, DOWN, 'startup'));
  assert.ok(start && /reporting is OFF/.test(start.additionalContext), 'premise: the startup said OFF: ' + JSON.stringify(start));
  assert.ok(marked(dir), 'premise: a mark was left');
  return dir;
}

test('kosmos#11603: an agent waiting on a person is told reporting is on when the board skips its prompt report', async () => {
  const dir = await toldOff();
  const h = told(await run('UserPromptSubmit', dir, answering(SKIPPED)));
  assert.ok(h, 'the skipped prompt told the session nothing (the 0.8.68 behaviour)');
  assert.equal(h.additionalContext, hook.REPORT_OFF_NOTICE + hook.BACK_ON_SENTENCE);
  assert.equal(marked(dir), false, 'the mark stayed');
  assert.equal(told(await run('UserPromptSubmit', dir, answering(SKIPPED))), null, 'told twice');
});

test('kosmos#11603 CONTROL: a 200 that did not record and names no skip (a refusal) says nothing, and the mark waits', async () => {
  const dir = await toldOff();
  assert.equal(told(await run('UserPromptSubmit', dir, answering('{"recorded":false,"because":"the report was refused"}'))), null);
  assert.ok(marked(dir), 'a refusal cleared the mark');
});

test('kosmos#11603 CONTROL: a skip in a non-2xx answer, or from another Kosmos (421), says nothing', async () => {
  for (const [body, status] of [[SKIPPED, 403], [SKIPPED, 500], ['{"wrongWorld":true,"skipped":"waiting"}', 421]]) {
    const dir = await toldOff();
    assert.equal(told(await run('UserPromptSubmit', dir, answering(body, status))), null, 'status ' + status + ' said reporting is on');
    assert.ok(marked(dir), 'status ' + status + ' cleared the mark');
  }
});

test('kosmos#11603: the sentence says the board answered, which holds for a skip as for a recorded report', () => {
  assert.match(hook.BACK_ON_SENTENCE, /the board answered this prompt's report/);
  assert.doesNotMatch(hook.BACK_ON_SENTENCE, /recorded/);
});

test('kosmos#11603: boardHeard, verdict by verdict', () => {
  const skip = { ok: false, status: 200, recorded: false, skipped: true, wrongWorld: false };
  assert.equal(hook.boardHeard({ ok: true, status: 200, recorded: true }), true);
  assert.equal(hook.boardHeard(skip), true);
  assert.equal(hook.boardHeard({ ...skip, skipped: false }), false, 'a refusal');
  assert.equal(hook.boardHeard({ ...skip, status: 403 }), false, 'a 4xx');
  assert.equal(hook.boardHeard({ ...skip, status: 199 }), false, 'below 2xx');
  assert.equal(hook.boardHeard({ ...skip, status: 300 }), false, 'a 3xx');
  assert.equal(hook.boardHeard({ ...skip, wrongWorld: true }), false, 'another Kosmos');
  assert.equal(hook.boardHeard({ ...skip, cutOff: true }), false, 'a cut-off answer');
  assert.equal(hook.boardHeard({ ...skip, recorded: true }), false, 'recorded but not ok is not a skip');
  assert.equal(hook.boardHeard({ ...skip, status: undefined }), false, 'no status');
  assert.equal(hook.boardHeard({ ok: false, error: 'connect ECONNREFUSED' }), false, 'no board');
  assert.equal(hook.boardHeard(null), false);
});

test('kosmos#11603: the missed startup summary (#9601) is asked again at a prompt the board skipped', async () => {
  const dir = fs.mkdtempSync(path.join(SANDBOX, 'thr-'));
  const SUMMARY = JSON.stringify({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: 'Kosmos: a summary.' } });
  let asked = 0;
  const f = async (u) => {
    if (String(u).includes('/api/report')) return reply(SKIPPED);
    if (/\/api\/away\?/.test(String(u))) { asked += 1; return reply(SUMMARY); }
    return reply('', 204);
  };
  fs.writeFileSync(path.join(dir, hook.throttleKey(ENV, 11603) + '.awaymissed'), '1');
  const h = told(await run('UserPromptSubmit', dir, f));
  assert.equal(asked, 1, 'the away read was not asked again');
  assert.ok(h && /a summary/.test(h.additionalContext), 'the summary was not said: ' + JSON.stringify(h));
  assert.equal(fs.existsSync(path.join(dir, hook.throttleKey(ENV, 11603) + '.awaymissed')), false, 'the away mark stayed');
});

test('kosmos#11603: a skipped prompt of a different conversation (a resume of another one) is not told, and the mark goes', async () => {
  const dir = fs.mkdtempSync(path.join(SANDBOX, 'thr-'));
  await run('SessionStart', dir, DOWN, 'startup', 'conv-a');
  assert.ok(marked(dir), 'premise: a mark was left');
  assert.equal(told(await run('UserPromptSubmit', dir, answering(SKIPPED), undefined, 'conv-b')), null, 'conv-b was told about conv-a');
  assert.equal(marked(dir), false, 'the other conversation\'s mark stayed');
});

test('kosmos#11603: a lost turn end at a skipped prompt is told in the same one object, after the reporting-on sentence', async () => {
  const dir = await toldOff();
  fs.writeFileSync(path.join(dir, hook.throttleKey(ENV, 11603) + '.reportlost'), 'idle not delivered: test');
  const out = await run('UserPromptSubmit', dir, answering(SKIPPED));
  assert.equal(out.split('\n').filter((x) => x.includes('hookSpecificOutput')).length, 1, 'more than one object: ' + out);
  assert.ok(told(out).additionalContext.startsWith(hook.REPORT_OFF_NOTICE + hook.BACK_ON_SENTENCE + ' Separately: Your last report'), told(out).additionalContext);
  assert.equal(marked(dir), false);
});
