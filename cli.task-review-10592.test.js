'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#10592: `kosmos task review` on the Mac CLI (install/kosmos), end to end against the real board in-process: an
 * agent's review is recorded as that agent's, with every field and the same file fingerprint the Windows CLI sends,
 * and the task is left as it was; wrong words are refused before anything is sent (nothing recorded); a refusal from
 * the board is said as it was given. The Windows CLI's half is in tools.windows-kosmos-cli-570.test.js.
 *
 * ⚠️ SANDBOX EVERY ROOT BEFORE ANY REQUIRE (HOME included).
 *
 *   node --test cli.task-review-10592.test.js
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-taskreview-cli-'));
const HOME = path.join(SANDBOX, 'home');
fs.mkdirSync(HOME, { recursive: true });
process.env.HOME = HOME;
process.env.AGENT_WORKFORCE_HOME = HOME;
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG_DIR = path.join(SANDBOX, 'claude-config-dir');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const { start, server } = require('./server');
const projects = require('./engine/projects');
const tasks = require('./engine/tasks');
const taskchat = require('./engine/taskchat');
const sendertoken = require('./engine/sendertoken');
const fileprint = require('./engine/fileprint');
const fleet = require('./test-support/fleet');
const SKIP_POSIX_SHELL = require('./test-support/skip-on-win32').skipOnWin32('it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do');

let board;
test.before(async () => {
  await start(0);
  board = fleet.install([fleet.agent('mara', { state: 'idle' }), fleet.agent('leo', { state: 'idle' }), fleet.agent('otto', { state: 'idle' })]);
});
test.after(() => {
  try { board.restore(); } catch { /* not installed */ }
  try { server.close(); } catch { /* already down */ }
  fs.rmSync(SANDBOX, { recursive: true, force: true });
});

const MAC_HOME = path.join(SANDBOX, 'kosmos-home');
fs.mkdirSync(path.join(MAC_HOME, 'runtime', 'bin'), { recursive: true });
fs.symlinkSync(process.execPath, path.join(MAC_HOME, 'runtime', 'bin', 'node'));
// The CLI reads its engine modules (fileprint for --file) from $KOSMOS_HOME/engine: this checkout's.
fs.symlinkSync(path.join(__dirname, 'engine'), path.join(MAC_HOME, 'engine'));
function mac(args, token = '', home = MAC_HOME) {
  const env = { ...process.env, KOSMOS_HOME: home, KOSMOS_PORT: String(server.address().port), TMUX_PANE: '', KOSMOS_NO_LEGACY_MIGRATION: '1', KOSMOS_AGENT_TOKEN: token };
  return new Promise((resolve, reject) => {
    execFile(path.join(__dirname, 'install', 'kosmos'), args, { env, timeout: 20000 }, (err, stdout, stderr) => {
      if (err && typeof err.code !== 'number') { reject(new Error('the CLI gave no exit code: ' + (stderr || err.signal))); return; }
      resolve({ code: err ? err.code : 0, out: stdout || '', err: stderr || '' });
    });
  });
}
function freshTask() {
  const p = projects.create({ name: 'Review cli ' + Math.random().toString(36).slice(2) });
  projects.mutate(p.id, (x) => ({ ...x, agents: ['mara', 'leo'] }));
  return { id: p.id, n: tasks.create(p.id, { sentence: 'Write the copy', made: { via: 'process', by: 'mara' } }).number };
}
const reviews = (id, n) => taskchat.read(id, n).filter((r) => r && r.kind === 'reviewed').map(({ at, ...r }) => r);
const taskOf = (id, n) => tasks.byNumber(projects.readAll().find((x) => x.id === id), n);

test('kosmos#10592 Mac: task review records the agent\'s review with every field, the file\'s own fingerprint, and leaves the task as it was', { skip: SKIP_POSIX_SHELL }, async () => {
  const { id, n } = freshTask();
  tasks.setBuilt(id, n, { by: 'mara', note: 'done' });
  const before = taskOf(id, n);
  const file = path.join(SANDBOX, 'copy.txt');
  fs.writeFileSync(file, 'the copy\n');
  const leo = sendertoken.mint('leo').token;
  const r = await mac(['task', 'review', id, String(n), 'changes', 'the totals', 'are off', '--scope', 'the export step', '--version', 'abc1234', '--file', file], leo);
  assert.equal(r.code, 0, r.out + r.err);
  assert.match(r.out, new RegExp('Recorded your review of task ' + n + ' on ' + id + ': changes asked\\. The task is as it was: your review did not mark it built or change its checks\\.'));
  assert.match(r.out, new RegExp('Kosmos told nobody\\. To tell whoever holds it, run: kosmos task message ' + id + ' ' + n));
  assert.deepEqual(reviews(id, n), [{ kind: 'reviewed', by: 'leo', outcome: 'changes', scope: 'the export step', version: 'abc1234',
    fingerprint: fileprint.fingerprint(file), note: 'the totals are off' }]);
  assert.deepEqual(taskOf(id, n), before, 'the builder\'s mark stands');
  // A note with a quote, a backslash and a dollar sign arrives as written: the body is built by node, not by hand.
  const q = await mac(['task', 'review', id, String(n), 'finding', 'say "hi" \\ and $HOME'], leo);
  assert.equal(q.code, 0, q.out + q.err);
  assert.equal(reviews(id, n)[1].note, 'say "hi" \\ and $HOME');
});

test('kosmos#10592 Mac: wrong words are refused before sending; the board\'s refusal is said as given', { skip: SKIP_POSIX_SHELL }, async () => {
  const { id, n } = freshTask();
  const leo = sendertoken.mint('leo').token;
  for (const [args, want] of [
    [['task', 'review', id, String(n)], /Usage: kosmos task review/],
    [['task', 'review', id, String(n), 'ok'], /Say approved, changes or finding/],
    [['task', 'review', id, String(n), 'approved', '--scope', '--version'], /--version is an option/],
    [['task', 'review', id, String(n), 'approved', '--bogus'], /--bogus is not an option of kosmos task review/],
    [['task', 'review', id, String(n), 'approved', '--file', path.join(SANDBOX, 'no-such')], /cannot find that file/],
  ]) {
    const r = await mac(args, leo);
    assert.equal(r.code, 2, args.join(' ') + ': ' + r.out + r.err);
    assert.match(r.out + r.err, want, args.join(' '));
  }
  assert.deepEqual(reviews(id, n), [], 'nothing was sent');
  const otto = await mac(['task', 'review', id, String(n), 'approved'], sendertoken.mint('otto').token);
  assert.equal(otto.code, 1, otto.out + otto.err);
  assert.match(otto.out + otto.err, /Kosmos did not record that review: that agent is not on this project, so it cannot review its tasks/);
  assert.deepEqual(reviews(id, n), []);
  const ok = await mac(['task', 'review', id, String(n), 'approved'], leo);
  assert.equal(ok.code, 0, 'CONTROL: the same command from an agent on it is recorded: ' + ok.out + ok.err);
  assert.equal(reviews(id, n).length, 1);
});

test('kosmos#10592 Mac: a node that does not run is said as an incomplete install, and nothing is sent', { skip: SKIP_POSIX_SHELL }, async () => {
  const { id, n } = freshTask();
  const broken = path.join(SANDBOX, 'kosmos-home-broken');
  fs.mkdirSync(path.join(broken, 'runtime', 'bin'), { recursive: true });
  fs.writeFileSync(path.join(broken, 'runtime', 'bin', 'node'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  fs.symlinkSync(path.join(__dirname, 'engine'), path.join(broken, 'engine'));
  const r = await mac(['task', 'review', id, String(n), 'approved', 'looks right'], sendertoken.mint('leo').token, broken);
  assert.equal(r.code, 1, r.out + r.err);
  assert.match(r.out + r.err, /could not put that review together \(its node did not run\); this install looks incomplete\. Nothing was sent\./);
  assert.deepEqual(reviews(id, n), [], 'no row');
});
