'use strict';
require('../test-support/tmpscope');   // this process's temp folders, removed when it exits (os.tmpdir() is ours)
/**
 * kosmos#10422 slice 2: a Windows Claude card carries reportsOff while the agent's current run holds the report hook's
 * reporting-off mark and has not reported since it was written. The board finds the mark from the run's agent token, which it holds.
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
const NONE = { found: false };
const markIn = (dir, token) => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(hook.reportOffMarkFor(token, dir), 's'); };

test('kosmos#10422: a live run holding the hook\'s reporting-off mark marks the card; CONTROL: no mark, no field', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'thr-'));
  const { name, token } = launched();
  assert.deepEqual(status.reportsOffFields(name, NONE, dir), {});
  markIn(dir, token);
  assert.deepEqual(status.reportsOffFields(name, NONE, dir), { reportsOff: true });
});

test('kosmos#10422: another agent\'s mark, or a retired run\'s, does not mark this card', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'thr-'));
  const a = launched();
  const b = launched();
  markIn(dir, b.token);
  assert.deepEqual(status.reportsOffFields(a.name, NONE, dir), {}, 'b\'s mark marked a');
  assert.deepEqual(status.reportsOffFields(b.name, NONE, dir), { reportsOff: true }, 'premise: b is marked');
  sendertoken.retire(b.name, b.instance);
  assert.equal(sendertoken.newestTokenOf(b.name), null, 'premise: the run\'s token was retired');
  assert.deepEqual(status.reportsOffFields(b.name, NONE, dir), {}, 'a run that ended still marks its card');
});

test('kosmos#10422: an older run\'s mark left behind does not mark the current run; the current run\'s does', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'thr-'));
  const old = launched();
  markIn(dir, old.token);   // a run that ended without retiring its token, its mark still there
  const now = sendertoken.mint(old.name);
  assert.ok(now && now.ok);
  assert.equal(sendertoken.newestTokenOf(old.name).token, now.token, 'premise: the newest token is the new run\'s');
  assert.deepEqual(status.reportsOffFields(old.name, NONE, dir), {}, 'the older run\'s mark pinned the current run');
  markIn(dir, now.token);
  assert.deepEqual(status.reportsOffFields(old.name, NONE, dir), { reportsOff: true });
});

test('kosmos#10422: a report from this run recorded after the mark clears it; one from another run, a server row or an older one does not', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'thr-'));
  const { name, token, instance } = launched();
  markIn(dir, token);
  const markMs = fs.statSync(hook.reportOffMarkFor(token, dir)).mtimeMs;
  const row = (ms, inst) => ({ found: true, state: 'working', at: new Date(ms).toISOString(), instance: inst });
  assert.deepEqual(status.reportsOffFields(name, row(markMs + 1000, instance), dir), {}, 'this run\'s report did not clear it');
  assert.deepEqual(status.reportsOffFields(name, row(markMs + 1000, 'another-run'), dir), { reportsOff: true }, 'another run\'s report cleared it');
  assert.deepEqual(status.reportsOffFields(name, row(markMs + 1000, null), dir), { reportsOff: true }, 'a row naming no run (a server row) cleared it');
  assert.deepEqual(status.reportsOffFields(name, row(markMs - 60000, instance), dir), { reportsOff: true }, 'a report from before the mark cleared it');
});

test('kosmos#10422: a later row naming no run (an operator clear) does not bring the mark back once this run has reported', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'thr-'));
  const { name, token, instance } = launched();
  markIn(dir, token);
  const markMs = fs.statSync(hook.reportOffMarkFor(token, dir)).mtimeMs;
  for (let i = 0; i < 200 && Date.now() <= markMs + 1; i++) await new Promise((r) => setTimeout(r, 10));
  const selfreport = require('./selfreport');
  assert.deepEqual(status.reportsOffFields(name, selfreport.read(name), dir), { reportsOff: true }, 'premise: marked before any report');
  assert.ok(selfreport.record(name, { state: 'working', auto: true, instance }).recorded, 'premise: the run reported');
  assert.ok(selfreport.record(name, { state: 'idle', by: 'operator' }).recorded, 'premise: a row naming no run was written after it');
  assert.notEqual(selfreport.read(name).instance, instance, 'premise: the latest row is not the run\'s');
  assert.deepEqual(status.reportsOffFields(name, selfreport.read(name), dir), {}, 'a later server row brought the mark back');
});

test('kosmos#10422: two agents whose names share a token file (case folds) each read only their own run', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'thr-'));
  const upper = sendertoken.mint('Zz-Collide');
  const lower = sendertoken.mint('zz-collide');
  assert.ok(upper && upper.ok && lower && lower.ok);
  markIn(dir, lower.token);
  assert.equal(sendertoken.newestTokenOf('Zz-Collide').token, upper.token, 'premise: the exact name\'s token is chosen');
  assert.deepEqual(status.reportsOffFields('Zz-Collide', NONE, dir), {}, 'the other agent\'s mark marked this card');
  assert.deepEqual(status.reportsOffFields('zz-collide', NONE, dir), { reportsOff: true });
});

test('kosmos#10422: an agent holding no token is never marked', () => {
  assert.equal(sendertoken.newestTokenOf('zz-reportsoff-none'), null);
  assert.deepEqual(status.reportsOffFields('zz-reportsoff-none', NONE, os.tmpdir()), {});
});

test('kosmos#10422: the mark the board looks for is the one the hook writes (same key, same default folder)', () => {
  const tok = 'ab'.repeat(16);
  assert.equal(hook.reportOffMarkFor(tok), path.join(hook.defaultThrottlePath(), hook.throttleKey({ KOSMOS_AGENT_TOKEN: tok }) + '.reportoff'));
  assert.ok(hook.defaultThrottlePath().startsWith(os.tmpdir()), 'premise: the default folder is under this process\'s temp dir');
});

test('kosmos#10422: the card carries it only for a Windows Claude agent of ours (source pin: the card needs a whole board)', () => {
  const src = fs.readFileSync(path.join(__dirname, 'status.js'), 'utf8');
  assert.match(src, /\.\.\.\(\(isNamedOurs\(pane\) && require\('\.\/win32roster'\)\.isWin32Pane\(pane\) && cardRunnerOf\(pane\) === 'claude'\) \? reportsOffFields\(pane\.name, reportNow\) : \{\}\),/);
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
    assert.match(await hookRun('SessionStart', 'startup', DOWN, gem.token), /reporting is OFF/, 'premise: the same mark under a Gemini agent\'s token');
    assert.ok(fs.existsSync(hook.reportOffMarkFor(gem.token)), 'premise: the Gemini run holds a mark');
    assert.equal(card(name).reportsOff, true, 'the hook said OFF and the card did not show it');
    assert.equal('reportsOff' in card('zz-reportsoff-gem'), false, 'a Gemini card was marked');
    assert.match(await hookRun('UserPromptSubmit', '', UP, m.token), /reporting is ON again/, 'premise: the hook said ON');
    assert.equal('reportsOff' in card(name), false, 'the hook said ON and the card still shows the fallback');
    // A second run told OFF whose turn-end report gets through (no prompt yet) is cleared by the report itself.
    const m2 = sendertoken.mint(name);
    assert.match(await hookRun('SessionStart', 'startup', DOWN, m2.token), /reporting is OFF/);
    assert.equal(card(name).reportsOff, true, 'premise: the new run is marked');
    // The report's time must be after the mark's; wait on the clocks themselves (Windows ticks coarsely).
    const markMs2 = fs.statSync(hook.reportOffMarkFor(m2.token)).mtimeMs;
    for (let i = 0; i < 200 && Date.now() <= markMs2 + 1; i++) await new Promise((r) => setTimeout(r, 10));
    const r = require('./selfreport').record(name, { state: 'idle', auto: true, instance: m2.instance });
    assert.ok(r && r.ok !== false, 'premise: the report was recorded: ' + JSON.stringify(r));
    assert.ok(fs.existsSync(hook.reportOffMarkFor(m2.token)), 'premise: the hook\'s mark is still there (no prompt yet)');
    assert.equal('reportsOff' in card(name), false, 'a recorded report from this run did not clear the card');
  } finally {
    status.setPaneSource(null);
    status.setPaneCapture(null);
  }
});

/* kosmos#10627: after a computer restart the sessions start before the board, so each was told the board could not be
   reached, and its mark predates this board. */
const ss = require('./win32streamstate');
const { spawnSync } = require('node:child_process');
const runRecord = (name, pid, startedAtMs, sessionId) => {
  fs.mkdirSync(path.dirname(ss.statePath(name)), { recursive: true });
  fs.writeFileSync(ss.statePath(name), JSON.stringify({ v: 1, state: 'idle', pid, sessionId: sessionId || ('sess-' + name), startedAt: new Date(startedAtMs).toISOString() }));
};
const markAs = (dir, run, body) => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(hook.reportOffMarkFor(run.token, dir), body); };
const unreachable = (dir, run) => markAs(dir, run, 'sess-' + run.name + '\nunreachable');
const beforeBoard = (dir, run) => { const t = (Date.now() - process.uptime() * 1000 - 60000) / 1000; fs.utimesSync(hook.reportOffMarkFor(run.token, dir), t, t); };
const deadPid = () => {
  const r = spawnSync(process.execPath, ['-e', '0']);
  assert.ok(Number.isInteger(r.pid) && !ss.processAlive(r.pid), 'premise: a pid with no process');
  return r.pid;
};

test('kosmos#10627: a restart leftover (unreachable, before this board, this session, alive) no longer reads Not reporting', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'thr-'));
  const up = launched(); unreachable(dir, up); beforeBoard(dir, up);
  assert.deepEqual(status.reportsOffFields(up.name, NONE, dir), { reportsOff: true }, 'premise: no run record, still marked');
  runRecord(up.name, process.pid, Date.now());
  assert.deepEqual(status.reportsOffFields(up.name, NONE, dir), {}, 'a restart\'s leftover mark on a live run still reads Not reporting');
});

test('kosmos#10627 CONTROLS: each condition missing keeps Not reporting', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'thr-'));
  status.noteBoardListening(Date.now() - 10 * 60000);   // listening ten minutes ago, past the grace window
  try {
    const fresh = launched(); unreachable(dir, fresh); runRecord(fresh.name, process.pid, Date.now());
    assert.deepEqual(status.reportsOffFields(fresh.name, NONE, dir), { reportsOff: true }, 'a mark written after the grace window was cleared');
    const failedSince = launched(); markAs(dir, failedSince, 'sess-' + failedSince.name + '\nunreachable\n' + new Date().toISOString());
    const longAgo = (Date.now() - 20 * 60000) / 1000;   // the mark itself predates the board's listening
    fs.utimesSync(hook.reportOffMarkFor(failedSince.token, dir), longAgo, longAgo); runRecord(failedSince.name, process.pid, Date.now());
    assert.deepEqual(status.reportsOffFields(failedSince.name, NONE, dir), { reportsOff: true }, 'a later no-board failure (line 3) was ignored');
    // CONTROL: the same mark with no line 3 is a leftover, so the line above is what kept it.
    const noLater = launched(); unreachable(dir, noLater);
    fs.utimesSync(hook.reportOffMarkFor(noLater.token, dir), longAgo, longAgo); runRecord(noLater.name, process.pid, Date.now());
    assert.deepEqual(status.reportsOffFields(noLater.name, NONE, dir), {}, 'premise: an aged unreachable mark is a leftover');
  } finally { status.noteBoardListening(null); }
  const refused = launched(); markAs(dir, refused, 'sess-' + refused.name + '\nrefused'); beforeBoard(dir, refused); runRecord(refused.name, process.pid, Date.now());
  assert.deepEqual(status.reportsOffFields(refused.name, NONE, dir), { reportsOff: true }, 'a refusal was cleared');
  const old = launched(); markAs(dir, old, 'sess-' + old.name); beforeBoard(dir, old); runRecord(old.name, process.pid, Date.now());
  assert.deepEqual(status.reportsOffFields(old.name, NONE, dir), { reportsOff: true }, 'a mark that says no reason was cleared');
  const other = launched(); unreachable(dir, other); beforeBoard(dir, other); runRecord(other.name, process.pid, Date.now(), 'another-session');
  assert.deepEqual(status.reportsOffFields(other.name, NONE, dir), { reportsOff: true }, 'another session\'s record cleared it');
  const dead = launched(); unreachable(dir, dead); beforeBoard(dir, dead); runRecord(dead.name, deadPid(), Date.now());
  assert.deepEqual(status.reportsOffFields(dead.name, NONE, dir), { reportsOff: true }, 'a dead run was read as up');
  const group = launched(); unreachable(dir, group); beforeBoard(dir, group); runRecord(group.name, 0, Date.now());
  assert.deepEqual(status.reportsOffFields(group.name, NONE, dir), { reportsOff: true }, 'pid 0 (a process group, which answers) was read as up');
  const stale = launched(); unreachable(dir, stale); beforeBoard(dir, stale); runRecord(stale.name, process.pid, Date.now() - os.uptime() * 1000 - 3600000);
  assert.deepEqual(status.reportsOffFields(stale.name, NONE, dir), { reportsOff: true }, 'a record from before this computer started was read as up');
});

test('kosmos#10627: a mark written within the grace window after the board listened is a leftover too', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'thr-'));
  status.noteBoardListening(Date.now() - 30000);
  try {
    const soon = launched(); unreachable(dir, soon); runRecord(soon.name, process.pid, Date.now());
    assert.deepEqual(status.reportsOffFields(soon.name, NONE, dir), {}, 'a session told unreachable 30 s after listening still reads Not reporting');
  } finally { status.noteBoardListening(null); }
});

test('kosmos#10627: a mark written after the process started but before the board listened is a leftover too', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'thr-'));
  const gap = launched(); unreachable(dir, gap); runRecord(gap.name, process.pid, Date.now());
  try {
    status.noteBoardListening(Date.now() - 10 * 60000);
    assert.deepEqual(status.reportsOffFields(gap.name, NONE, dir), { reportsOff: true }, 'premise: a board listening long before the mark keeps it');
    status.noteBoardListening(Date.now() + 60000);
    assert.deepEqual(status.reportsOffFields(gap.name, NONE, dir), {}, 'a mark from before the board listened still reads Not reporting');
  } finally { status.noteBoardListening(null); }
});

test('kosmos#10627: the board notes when it starts listening (server.js), so the line is not left at the process start', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const at = src.indexOf('const onListening = () => {');
  assert.ok(at > 0, 'premise: server.js has its listening handler');
  assert.match(src.slice(at, at + 400), /require\('\.\/engine\/status'\)\.noteBoardListening\(Date\.now\(\)\)/, 'the listening handler no longer notes the time');
});
