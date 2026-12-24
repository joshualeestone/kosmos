'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#11805 item 2: both CLIs against a real board on a sandbox: `kosmos task close ... --note "<evidence>"` closes
 * the task and records the note as a task message in one request, and refuses what would drop the note.
 *
 * ⚠️ SANDBOX EVERY ROOT BEFORE ANY REQUIRE (HOME included).
 *
 *   node --test cli.task-closenote-11805.test.js
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-task11805-cli-'));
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
const cli = require('./tools/windows/kosmos-cli');
const SKIP_POSIX_SHELL = require('./test-support/skip-on-win32').skipOnWin32('it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do');

let base;
let pid;
test.before(async () => {
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
  pid = projects.create({ name: 'Notes' }).id;
  projects.mutate(pid, (p) => ({ ...p, agents: ['mara'] }));
});
test.after(() => {
  try { server.close(); } catch { /* already down */ }
  fs.rmSync(SANDBOX, { recursive: true, force: true });
});

const newTask = (sentence) => tasks.create(pid, { sentence, who: 'mara' }).number;

async function win(argv) {
  const out = []; const err = [];
  const code = await cli.main(argv, {
    env: {}, url: base,
    hook: { resolveUrl: () => base, readBoardToken: () => null, agentToken: () => null },
    out: (s) => out.push(s), err: (s) => err.push(s),
  });
  return { code, out: out.join('\n'), err: err.join('\n') };
}
const MAC_HOME = path.join(SANDBOX, 'kosmos-home');
fs.mkdirSync(path.join(MAC_HOME, 'runtime', 'bin'), { recursive: true });
fs.symlinkSync(process.execPath, path.join(MAC_HOME, 'runtime', 'bin', 'node'));
fs.mkdirSync(path.join(MAC_HOME, 'app'), { recursive: true });
fs.symlinkSync(path.join(__dirname, 'engine'), path.join(MAC_HOME, 'app', 'engine'));   // the installed layout's engine/tasklist.js, as #8202's test
function mac(args) {
  const env = { ...process.env, KOSMOS_HOME: MAC_HOME, KOSMOS_PORT: String(server.address().port), TMUX_PANE: '', KOSMOS_NO_LEGACY_MIGRATION: '1', KOSMOS_AGENT_TOKEN: '' };
  return new Promise((resolve, reject) => {
    execFile(path.join(__dirname, 'install', 'kosmos'), args, { env, timeout: 20000 }, (err, stdout, stderr) => {
      if (err && typeof err.code !== 'number') { reject(new Error('the CLI gave no exit code: ' + (stderr || err.signal))); return; }
      resolve({ code: err ? err.code : 0, out: (stdout || '') + (stderr || '') });
    });
  });
}

const saidOf = (n) => taskchat.read(pid, n).filter((e) => e.kind === 'said').map((e) => e.text);
const closed = (n) => tasks.progressOf(tasks.byNumber(projects.get(pid), n)).closed;

for (const [name, run] of [['mac', mac], ['windows', win]]) {
  const skip = name === 'mac' ? { skip: SKIP_POSIX_SHELL } : {};
  test(`#11805 ${name}: --note closes the task and records the note as a task message`, skip, async () => {
    const n = newTask(`Ship the ${name} guide`);
    const r = await run(['task', 'close', pid, String(n), '--note', 'Served in 0.8.74; read back from the site']);
    assert.equal(r.code, 0, r.out + r.err);
    assert.ok(closed(n), 'the task did not close');
    assert.deepEqual(saidOf(n), ['Served in 0.8.74; read back from the site']);
    assert.match(r.out + (r.err || ''), /Its note is recorded as a task message\./);
  });

  test(`#11805 ${name}: --note goes with --not-run and with --replaced-by`, skip, async () => {
    const a = newTask(`Withdrawn ${name}`);
    const r1 = await run(['task', 'close', pid, String(a), '--not-run', '--note', 'Withdrawn: the card was a duplicate']);
    assert.equal(r1.code, 0, r1.out + r1.err);
    assert.deepEqual(saidOf(a), ['Withdrawn: the card was a duplicate']);
    const keep = newTask(`Keeper ${name}`);
    const b = newTask(`Replaced ${name}`);
    const r2 = await run(['task', 'close', pid, String(b), '--replaced-by', String(keep), '--note', 'Covered by the keeper']);
    assert.equal(r2.code, 0, r2.out + r2.err);
    assert.equal(tasks.byNumber(projects.get(pid), b).replacedBy, keep);
    assert.deepEqual(saidOf(b), ['Covered by the keeper']);
  });

  test(`#11805 ${name}: a note on an already-closed task is not recorded, and the exit says so`, skip, async () => {
    const n = newTask(`Closed before ${name}`);
    tasks.close(pid, n);
    const r = await run(['task', 'close', pid, String(n), '--note', 'late evidence']);
    assert.equal(r.code, 1, r.out + r.err);
    assert.deepEqual(saidOf(n), []);
    assert.match(r.out + (r.err || ''), /The note was not recorded: the task was closed already/);
  });

  test(`#11805 ${name}: refused before anything is sent: two tasks, no text, given twice`, skip, async () => {
    const a = newTask(`Two a ${name}`);
    const b = newTask(`Two b ${name}`);
    const two = await run(['task', 'close', pid, String(a), String(b), '--note', 'x']);
    assert.equal(two.code, 2, two.out + two.err);
    assert.match(two.out + (two.err || ''), /--note goes with one task/);
    const none = await run(['task', 'close', pid, String(a), '--note']);
    assert.equal(none.code, 2);
    assert.match(none.out + (none.err || ''), /--note needs the evidence after it/);
    const twice = await run(['task', 'close', pid, String(a), '--note', 'x', '--note', 'y']);
    assert.equal(twice.code, 2);
    assert.match(twice.out + (twice.err || ''), /Give --note once/);
    assert.ok(!closed(a) && !closed(b), 'a refused line closed a task');
    assert.deepEqual(saidOf(a), []);
  });

  test(`#11805 ${name}: a note over a message's limit is refused and nothing closes`, skip, async () => {
    const n = newTask(`Too long ${name}`);
    const r = await run(['task', 'close', pid, String(n), '--note', 'y'.repeat(tasks.MESSAGE_MAX + 1)]);
    assert.equal(r.code, 1, r.out + r.err);
    assert.match(r.out + (r.err || ''), /keep the note to 2000 characters or fewer/);
    assert.ok(!closed(n));
    assert.deepEqual(saidOf(n), []);
  });
}

test('#11805: a multi-line note keeps its lines from both CLIs', async (t) => {
  for (const [name, run] of [['mac', mac], ['windows', win]]) {
    if (name === 'mac' && SKIP_POSIX_SHELL) continue;
    const n = newTask(`Lines ${name}`);
    const r = await run(['task', 'close', pid, String(n), '--note', 'PR merged\nserved in 0.8.74']);
    assert.equal(r.code, 0, r.out + (r.err || ''));
    assert.deepEqual(saidOf(n), ['PR merged\nserved in 0.8.74'], name);
  }
});

test('#11805: a blank note, or --note alone, is refused before anything is sent', async () => {
  for (const [name, run] of [['mac', mac], ['windows', win]]) {
    if (name === 'mac' && SKIP_POSIX_SHELL) continue;
    const n = newTask(`Blank ${name}`);
    const blank = await run(['task', 'close', pid, String(n), '--note', '   ']);
    assert.equal(blank.code, 2, name + ': ' + blank.out + (blank.err || ''));
    assert.match(blank.out + (blank.err || ''), /--note needs the evidence after it/);
    assert.ok(!closed(n), name + ': a blank note closed the task');
    const alone = await run(['task', 'close', '--note', 'evidence']);
    assert.equal(alone.code, 2, name + ': ' + alone.out + (alone.err || ''));
    assert.match(alone.out + (alone.err || ''), /Usage: kosmos task close/);
    assert.doesNotMatch(alone.out + (alone.err || ''), /unbound variable/);
  }
});

test('#11805: from the screen, a note on an already-closed task is not recorded again', async () => {
  const n = newTask('Screen re-close');
  const send = () => fetch(`${base}/api/project/${pid}/task/${n}/close`, { method: 'POST', headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' }, body: JSON.stringify({ note: 'from the screen' }) });
  const first = await (await send()).json();
  assert.equal(first.noteRecorded, true);
  const second = await (await send()).json();
  assert.equal(second.noteRecorded, false);
  assert.match(second.noteWhy, /closed already/);
  assert.deepEqual(saidOf(n), ['from the screen']);
});

test('#11805 CONTROL: a close with no --note records no message', { skip: SKIP_POSIX_SHELL }, async () => {
  const n = newTask('Plain close');
  const r = await mac(['task', 'close', pid, String(n)]);
  assert.equal(r.code, 0, r.out);
  assert.ok(closed(n));
  assert.deepEqual(saidOf(n), []);
  assert.doesNotMatch(r.out, /note (is|was not) recorded/i);
});

test('#11805: the route refuses a note that is not text, and closes nothing', async () => {
  const n = newTask('Not text');
  const res = await fetch(`${base}/api/project/${pid}/task/${n}/close`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ note: 5 }) });
  assert.equal(res.status, 400);
  assert.match((await res.json()).error, /the note has to be text/);
  assert.ok(!closed(n));
});
