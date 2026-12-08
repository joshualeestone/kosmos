'use strict';
require('../test-support/tmpscope');   // this process's temp folders, removed when it exits (os.tmpdir() is ours)
/**
 * kosmos#10422 slice 2: a Windows Claude card carries reportsOff while one of the agent's live runs holds the report
 * hook's reporting-off mark (written when the hook tells a session at its start that reporting is off, removed when it
 * tells it reporting is on again). The board finds the mark from the run's agent token, which it holds.
 *   node --test engine/reportsoff.win32-10422.test.js
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
process.env.AGENT_WORKFORCE_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-reportsoff-'));
process.env.AGENT_WORKFORCE_LAUNCH = path.join(process.env.AGENT_WORKFORCE_DATA, 'launch-jobs');   // kosmos#10167: never this computer's real launch jobs

const test = require('node:test');
const assert = require('node:assert/strict');
const sendertoken = require('./sendertoken');
const status = require('./status');
const hook = require('./kosmos-report-hook');

let n = 0;
function launched() {
  const name = 'zz-reportsoff-' + (++n);
  const m = sendertoken.mint(name);
  assert.ok(m && m.ok, 'premise: the mint worked: ' + JSON.stringify(m));
  return { name, token: m.token, instance: m.instance };
}
const markIn = (dir, token) => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(hook.reportOffMarkFor(token, dir), 's'); };

test('kosmos#10422: a live run holding the hook\'s reporting-off mark marks the card; CONTROL: no mark, no field', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'thr-'));
  const { name, token } = launched();
  assert.deepEqual(status.reportsOffFields(name, dir), {});
  markIn(dir, token);
  assert.deepEqual(status.reportsOffFields(name, dir), { reportsOff: true });
});

test('kosmos#10422: another agent\'s mark, or a retired run\'s, does not mark this card', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'thr-'));
  const a = launched();
  const b = launched();
  markIn(dir, b.token);
  assert.deepEqual(status.reportsOffFields(a.name, dir), {}, 'b\'s mark marked a');
  assert.deepEqual(status.reportsOffFields(b.name, dir), { reportsOff: true }, 'premise: b is marked');
  sendertoken.retire(b.name, b.instance);
  assert.equal(sendertoken.newestTokenOf(b.name), null, 'premise: the run\'s token was retired');
  assert.deepEqual(status.reportsOffFields(b.name, dir), {}, 'a run that ended still marks its card');
});

test('kosmos#10422: an older run\'s mark left behind does not mark the current run; the current run\'s does', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'thr-'));
  const old = launched();
  markIn(dir, old.token);   // a run that ended without retiring its token, its mark still there
  const now = sendertoken.mint(old.name);
  assert.ok(now && now.ok);
  assert.equal(sendertoken.newestTokenOf(old.name), now.token, 'premise: the newest token is the new run\'s');
  assert.deepEqual(status.reportsOffFields(old.name, dir), {}, 'the older run\'s mark pinned the current run');
  markIn(dir, now.token);
  assert.deepEqual(status.reportsOffFields(old.name, dir), { reportsOff: true });
});

test('kosmos#10422: an agent holding no token is never marked', () => {
  assert.equal(sendertoken.newestTokenOf('zz-reportsoff-none'), null);
  assert.deepEqual(status.reportsOffFields('zz-reportsoff-none', os.tmpdir()), {});
});

test('kosmos#10422: the mark the board looks for is the one the hook writes (same key, same default folder)', () => {
  const tok = 'ab'.repeat(16);
  assert.equal(hook.reportOffMarkFor(tok), path.join(hook.defaultThrottlePath(), hook.throttleKey({ KOSMOS_AGENT_TOKEN: tok }) + '.reportoff'));
  assert.ok(hook.defaultThrottlePath().startsWith(os.tmpdir()), 'premise: the default folder is under this process\'s temp dir');
});

test('kosmos#10422: the card carries it only for a Windows Claude agent of ours (source pin: the card needs a whole board)', () => {
  const src = fs.readFileSync(path.join(__dirname, 'status.js'), 'utf8');
  assert.match(src, /\.\.\.\(\(isNamedOurs\(pane\) && require\('\.\/win32roster'\)\.isWin32Pane\(pane\) && cardRunnerOf\(pane\) === 'claude'\) \? reportsOffFields\(pane\.name\) : \{\}\),/);
});

/* END TO END: the real hook, run as a Windows agent with the board down, then up; the real snapshot() between, with the
   Windows roster and capture the #5949 tests use. */
test('kosmos#10422 END TO END: the card shows the fallback from the hook\'s OFF until it tells the session reporting is on', async () => {
  const win32roster = require('./win32roster');
  const win32capture = require('./win32capture');
  const name = 'zz-reportsoff-e2e';
  const m = sendertoken.mint(name);
  const gem = sendertoken.mint('zz-reportsoff-gem');
  assert.ok(m && m.ok && gem && gem.ok);
  const reply = (body) => ({ ok: true, status: 200, text: async () => body });
  const DOWN = async () => { throw Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' }); };
  const UP = async (u) => (String(u).includes('/api/report') ? reply('{"recorded":true}') : reply(''));
  const hookRun = async (event, source, fetchImpl, token) => {
    let out = '';
    await hook.main({
      input: JSON.stringify({ hook_event_name: event, session_id: 's-e2e', ...(source ? { source } : {}) }),
      env: { KOSMOS_AGENT_TOKEN: token }, uid: -1, url: 'http://127.0.0.1:1', boardToken: 'B_10422_' + 'f'.repeat(32),
      platform: 'win32', ppid: 10422, now: () => 1000, stdout: (x) => { out += x; }, retryPauseMs: 5, sleep: async () => {},
      proveBoard: async () => true, fetchImpl,
    });
    return out;
  };
  const RECORD = { 'sid-e': { name, runner: 'claude' }, 'sid-g': { name: 'zz-reportsoff-gem', runner: 'gemini' } };
  const rec = { read: () => RECORD };
  const live = (sessionId) => ({ pid: 1, cwd: '/w', kind: 'interactive', startedAt: 1, sessionId, name: 'cwd-' + sessionId, status: 'idle' });
  const agents = [live('sid-e'), live('sid-g')];
  status.setPaneSource(win32roster.make({ run: () => agents, record: rec }));
  status.setPaneCapture(win32capture.make({ run: () => agents, record: rec, log: () => {} }));
  try {
    const card = (who) => status.snapshot().agents.find((x) => x.sessionName === who);
    assert.ok(card(name), 'premise: the Windows agent has a card');
    assert.equal('reportsOff' in card(name), false, 'marked before the hook said anything');
    assert.match(await hookRun('SessionStart', 'startup', DOWN, m.token), /reporting is OFF/, 'premise: the hook said OFF');
    await hookRun('SessionStart', 'startup', DOWN, gem.token);   // the same mark under a Gemini agent's token
    assert.equal(card(name).reportsOff, true, 'the hook said OFF and the card did not show it');
    assert.equal('reportsOff' in card('zz-reportsoff-gem'), false, 'a Gemini card was marked');
    assert.match(await hookRun('UserPromptSubmit', '', UP, m.token), /reporting is ON again/, 'premise: the hook said ON');
    assert.equal('reportsOff' in card(name), false, 'the hook said ON and the card still shows the fallback');
  } finally {
    status.setPaneSource(null);
    status.setPaneCapture(null);
  }
});
