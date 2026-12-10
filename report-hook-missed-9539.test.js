'use strict';
require('./test-support/tmpscope'); // kosmos#4273: this file's temp dirs, removed when it exits
/* kosmos#9539: a prompt after a lost turn-end report carries the time it was lost on its automatic working report
 * (`--missed <ISO>`), on the Mac (install/kosmos-report-hook.sh) and Windows (engine/kosmos-report-hook.js) hooks; the
 * board keeps it only on a sane automatic working report (engine/selfreport.js missedOf) and counts them for the card
 * (lostReportsOf, 2 or more in a day). A stand-in CLI records each call.
 *   node --test report-hook-missed-9539.test.js */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const cp = require('node:child_process');

const HOOK = path.join(__dirname, 'install', 'kosmos-report-hook.sh');
const SB = fs.mkdtempSync(path.join(os.tmpdir(), 'rhmissed-'));
const LOG = path.join(SB, 'calls.log');
const CLI = path.join(SB, 'kosmos');
/* kosmos#10679: each call's record is built first and written in ONE write. The hook runs other CLI calls (file-notices)
   while its working report is still going in the background; written in three printfs, the two calls' pieces met in
   one line ('...|prompt|MISSED=|file-notices|...'), and the control read that as a time it never sent. One printf is one
   write only for SHORT records (measured: lines of 3000 bytes and up can tear); these are a few words each. */
fs.writeFileSync(CLI, '#!/bin/bash\n'
  + '_l="MISSED=${KOSMOS_REPORT_MISSED:-}|$(printf "%s|" "$@")"\n'
  + 'printf "%s\\n" "$_l" >> "' + LOG + '"\n'
  + '[ "$1" = report ] && [ -z "${2:-}" ] && { echo "started working idle needs_you blocked stopped"; exit 0; }\n'
  + 'exit 0\n');
fs.chmodSync(CLI, 0o755);
const ENV = { KOSMOS_REPORT_CLI: CLI, TMPDIR: SB, KOSMOS_KILL_GUARD: 'off', TMUX_PANE: '%7' };
const LOST = path.join(SB, 'kosmos-report-throttle', '_7.reportlost');
function sleepMs(ms) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); }
function prompt() {
  fs.writeFileSync(LOG, '');
  const r = cp.spawnSync('bash', [HOOK], { input: JSON.stringify({ hook_event_name: 'UserPromptSubmit', session_id: 's', cwd: '/w/a' }),
    encoding: 'utf8', timeout: 20000, env: { ...process.env, ...ENV } });
  assert.equal(r.status, 0, r.stderr);
  // The working report goes in the background: wait for it (at most 8 s).
  let line;
  for (let i = 0; i < 160; i++) {
    line = fs.readFileSync(LOG, 'utf8').split('\n').find((l) => /^MISSED=[^|]*\|report\|working\|/.test(l));
    if (line) break;
    sleepMs(50);
  }
  assert.ok(line, 'the prompt sent no working report');
  // kosmos#10679: one record per line. Two calls' pieces in one line is the stand-in's fault, never the hook's time.
  assert.equal((line.match(/MISSED=/g) || []).length, 1, 'two CLI calls wrote into one log line: ' + line);
  return line;
}

test('Mac hook: a prompt after a lost turn end passes the mark\'s own time to the CLI in KOSMOS_REPORT_MISSED, never as words', () => {
  fs.mkdirSync(path.dirname(LOST), { recursive: true });
  fs.writeFileSync(LOST, 'idle not delivered after a retry: x');
  const when = new Date('2026-11-30T18:05:07Z');
  fs.utimesSync(LOST, when, when);
  const line = prompt();
  assert.equal(line, 'MISSED=2026-11-30T18:05:07Z|report|working|--auto|answering|a|prompt|', line);
  assert.equal(fs.existsSync(LOST), false, 'the mark is still told once and removed (#9422)');
});

test('CONTROL: with no mark the same prompt passes no time', () => {
  // kosmos#10679: start where no mark can exist, whatever ran before: the whole throttle folder goes, and that is checked.
  fs.rmSync(path.dirname(LOST), { recursive: true, force: true });
  assert.equal(fs.existsSync(LOST), false, 'the control starts with a mark in place');
  const line = prompt();
  assert.equal(line, 'MISSED=|report|working|--auto|answering|a|prompt|', line);
});

test('Windows hook: the report body carries missed only when there is one', () => {
  const hook = require('./engine/kosmos-report-hook');
  assert.equal(typeof hook.buildBody, 'function', 'buildBody is not exported');
  assert.equal(hook.buildBody({ state: 'working', auto: true, missed: '2026-11-30T18:05:07Z' }, '').missed, '2026-11-30T18:05:07Z');
  assert.equal('missed' in hook.buildBody({ state: 'working', auto: true }, ''), false, 'CONTROL: no missed, no field');
});

test('the record keeps missed only on a sane automatic working report', () => {
  const sr = require('./engine/selfreport');
  const now = Date.parse('2026-11-30T20:00:00Z');
  assert.equal(sr.missedOf('working', '2026-11-30T18:05:07Z', true, now), '2026-11-30T18:05:07.000Z');
  assert.equal(sr.missedOf('working', '2026-11-30T18:05Z', true, now), '2026-11-30T18:05:00.000Z');
  assert.equal(sr.missedOf('idle', '2026-11-30T18:05:07Z', true, now), undefined, 'not on an idle');
  assert.equal(sr.missedOf('working', '2026-11-30T18:05:07Z', false, now), undefined, 'not on an agent\'s own report');
  assert.equal(sr.missedOf('working', 'yesterday', true, now), undefined, 'not words');
  assert.equal(sr.missedOf('working', '2026-11-30T20:05:00Z', true, now), undefined, 'not from the future');
  assert.equal(sr.missedOf('working', '2026-11-20T18:05:07Z', true, now), undefined, 'not older than a week');
  assert.equal(sr.missedOf('working', 12345, true, now), undefined, 'not a number');
});

test('lostReportsOf: 2 or more lost in the last day, through the real record', () => {
  const sr = require('./engine/selfreport');
  const name = 'missed-9539-' + process.pid;
  const ago = (ms) => new Date(Date.now() - ms).toISOString();
  assert.equal(sr.record(name, { state: 'working', auto: true, missed: ago(3 * 3600e3) }).recorded, true);
  assert.equal(sr.lostReportsOf(name), null, 'one lost report is a blip: nothing on the card');
  assert.equal(sr.record(name, { state: 'working', auto: true, missed: ago(2 * 86400e3) }).recorded, true);
  assert.equal(sr.lostReportsOf(name), null, 'one older than a day does not count');
  assert.equal(sr.record(name, { state: 'working', because: 'mine', missed: ago(3600e3) }).recorded, true);
  assert.equal(sr.lostReportsOf(name), null, 'a report not flagged automatic cannot add one');
  const last = ago(3600e3);
  assert.equal(sr.record(name, { state: 'working', auto: true, missed: last }).recorded, true);
  const got = sr.lostReportsOf(name);
  assert.deepEqual(got, { count: 2, last: new Date(Date.parse(last)).toISOString() });
});

test('lostReportsOf: still counts both when the day holds more rows than the default tail', () => {
  const sr = require('./engine/selfreport');
  const name = 'missed-9539-long-' + process.pid;
  const ago = (ms) => new Date(Date.now() - ms).toISOString();
  assert.equal(sr.record(name, { state: 'working', auto: true, missed: ago(20 * 3600e3) }).recorded, true);
  assert.equal(sr.record(name, { state: 'working', auto: true, missed: ago(19 * 3600e3) }).recorded, true);
  const pad = 'x'.repeat(400);
  for (let i = 0; i < 400; i++) sr.record(name, { state: 'working', because: pad + i });
  const rows = sr.history(name);
  assert.ok(rows.truncated && !rows.some((r) => r.missed), 'CONTROL: the default tail no longer holds either lost report');
  assert.equal(sr.lostReportsOf(name) && sr.lostReportsOf(name).count, 2, 'both lost reports are counted');
});

test('Windows hook: a prompt after a lost Stop posts missed through main(), read before the mark is told and removed', async () => {
  const hook = require('./engine/kosmos-report-hook');
  const dir = fs.mkdtempSync(path.join(SB, 'thr-'));
  const posts = [];
  const reply = (body) => ({ ok: true, status: 200, text: async () => body });
  const run = (name, answer) => hook.main({
    input: JSON.stringify({ hook_event_name: name, session_id: 's' }), env: { KOSMOS_AGENT_TOKEN: 'ab'.repeat(16) }, uid: -1,
    url: 'http://127.0.0.1:1', boardToken: 'BOARD9539_' + 'e'.repeat(32), platform: 'win32', ppid: 4242, throttleDir: dir,
    now: () => 1000, stdout: () => {}, retryPauseMs: 5, sleep: async () => {}, proveBoard: async () => true,
    fetchImpl: async (u, init) => {
      if (String(u).includes('/api/report')) { posts.push(JSON.parse(init.body)); return answer ? answer() : reply('{"recorded":true}'); }
      return reply('');
    },
  });
  await run('Stop', () => reply('{"recorded":false,"because":"we could not save that report"}'));
  const mark = fs.readdirSync(dir).find((f) => f.endsWith('.reportlost'));
  assert.ok(mark, 'CONTROL: the lost Stop left a mark');
  const when = new Date('2026-11-30T18:05:07Z');
  fs.utimesSync(path.join(dir, mark), when, when);
  posts.length = 0;
  await run('UserPromptSubmit');
  const working = posts.filter((b) => b.state === 'working');
  assert.equal(working.length, 1, JSON.stringify(posts));
  assert.equal(working[0].missed, '2026-11-30T18:05:07Z');
  posts.length = 0;
  await run('UserPromptSubmit');
  assert.equal('missed' in posts.find((b) => b.state === 'working'), false, 'CONTROL: the next prompt, mark gone, carries none');
});
