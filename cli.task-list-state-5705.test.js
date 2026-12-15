'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * #5705 (user feedback, 2026-10-09): `kosmos task list` was one flat list of every task in every state. It now lists
 * open work first, then built, then on hold, then done (each newest first, as before), and `--state` keeps one group,
 * on both commands (Mac install/kosmos, Windows tools/windows/kosmos-cli.js). The board's route does the grouping
 * (`?order=state`, `&state=`), so the two commands cannot order it differently; with neither, the route is unchanged.
 *
 * ⚠️ SANDBOX EVERY ROOT BEFORE ANY REQUIRE (HOME included).
 *
 *   node --test cli.task-list-state-5705.test.js
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');
const http = require('node:http');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-taskliststate-cli-'));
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
const cli = require('./tools/windows/kosmos-cli');
const SKIP_POSIX_SHELL = require('./test-support/skip-on-win32').skipOnWin32('it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do');   // kosmos#8378

let base;
let projectId;
const N = {};
test.before(async () => {
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
  projectId = projects.create({ name: 'States' }).id;
  projects.mutate(projectId, (p) => ({ ...p, agents: ['mara'] }));
  /* Made in an order that is NOT the group order, so a list that kept the old order fails. */
  for (const k of ['done', 'held', 'open1', 'ready', 'heldbuilt', 'open2']) {
    const t = tasks.create(projectId, { sentence: 'Task ' + k, who: 'mara' });
    assert.ok(t && Number.isInteger(t.number), JSON.stringify(t));
    N[k] = t.number;
  }
  assert.ok(tasks.setBuilt(projectId, N.ready, { by: 'mara' }).ok);
  assert.ok(tasks.setBuilt(projectId, N.heldbuilt, { by: 'mara' }).ok);
  tasks.setOnHold(projectId, N.held, true);
  tasks.setOnHold(projectId, N.heldbuilt, true);   // its OWN hold AND built: held, as its [on hold] mark prints first
  tasks.close(projectId, N.done);
});
test.after(() => {
  try { server.close(); } catch { /* already down */ }
  fs.rmSync(SANDBOX, { recursive: true, force: true });
});

const read = async (q) => {
  const res = await fetch(`${base}/api/tasks?project=${encodeURIComponent(projectId)}${q}`);
  return { status: res.status, body: await res.json() };
};
const names = (rows) => rows.map((t) => t.sentence.replace('Task ', ''));
/* Newest first within a group, as allTasks orders them. */
const WANT = ['open2', 'open1', 'ready', 'heldbuilt', 'held', 'done'];   // kosmos#9188: 'ready', a title with no list mark word

test('engine: each task is in one group, and the marks decide it (done, then the task\'s own hold, then built, then a paused project)', () => {
  assert.deepEqual(tasks.LIST_GROUPS, ['open', 'built', 'held', 'done']);
  assert.equal(tasks.listGroup({ isClosed: true, builtAt: 'x', onHold: true }), 'done');
  assert.equal(tasks.listGroup({ builtAt: '2026-10-09T00:00:00Z', projectPaused: true }), 'built');   // #5864: a pause does not hide finished work
  assert.equal(tasks.listGroup({ projectPaused: true }), 'held');   // #5864 control: not built, a paused project's task is held
  assert.equal(tasks.listGroup({ builtAt: '2026-10-09T00:00:00Z', onHold: true, projectPaused: true }), 'held');   // its own hold still wins
  assert.equal(tasks.listGroup({ builtAt: '2026-10-09T00:00:00Z' }), 'built');
  assert.equal(tasks.listGroup({ builtAt: '' }), 'open');
  assert.equal(tasks.listGroup({}), 'open');
  // Stable within a group, and `only` keeps one group.
  const rows = [{ n: 1, builtAt: 'x' }, { n: 2 }, { n: 3, builtAt: 'x' }, { n: 4 }];
  assert.deepEqual(tasks.inListOrder(rows).map((r) => r.n), [2, 4, 1, 3]);
  assert.deepEqual(tasks.inListOrder(rows, 'built').map((r) => r.n), [1, 3]);
});

test('route: ?order=state groups the rows; &state= keeps one; an unknown state is refused; without them, unchanged', async () => {
  const grouped = await read('&order=state');
  assert.equal(grouped.status, 200);
  assert.deepEqual(names(grouped.body.tasks), WANT);
  assert.equal(grouped.body.count, WANT.length);
  const built = await read('&order=state&state=built');
  assert.deepEqual(names(built.body.tasks), ['ready']);
  assert.equal(built.body.count, 1);
  assert.deepEqual(names((await read('&state=held')).body.tasks), ['heldbuilt', 'held']);
  const bad = await read('&state=active');
  assert.equal(bad.status, 400);
  assert.match(bad.body.error, /open, built, held, done/);
  // CONTROL: no order asked, so the old order (open first, closed last, newest first) is untouched.
  assert.deepEqual(names((await read('')).body.tasks), ['open2', 'heldbuilt', 'ready', 'open1', 'held', 'done']);
});

/* Review 1: each printed row's mark agrees with its group. */
const marksAgree = (out) => out.split('\n').filter((l) => /^\[\d+\] /.test(l)).every((l) => {
  const k = l.replace(/^.*Task (\S+).*$/, '$1');
  if (k === 'done') return l.includes('[done]');
  if (k.startsWith('held')) return l.includes('[on hold]');
  // kosmos#10425: the [built] tag now says since when ("[built since <time>]").
  if (k === 'ready') return /\[built( since [^\]]+)?\]/.test(l) && !l.includes('[on hold]');
  return !/\[(done|on hold)\]|\[built[\],\s]/.test(l);
});
/* An older board: ignores order and state and lists everything, with no listState (review 1). */
async function oldBoard() {
  const srv = http.createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      if (req.url.startsWith('/api/health')) { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"ok":true,"app":"kosmos"}'); return; }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ tasks: [{ number: 1, sentence: 'Task open1' }, { number: 2, sentence: 'Task done', isClosed: true }], count: 2 }));
    });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  return srv;
}
let emptyN = 0;
const emptyProject = () => projects.create({ name: 'Nothing here ' + (++emptyN) }).id;

const lineOrder = (out) => out.split('\n').filter((l) => /^\[\d+\] /.test(l)).map((l) => l.replace(/^.*Task (\S+).*$/, '$1'));

// ── Windows: tools/windows/kosmos-cli.js ────────────────────────────────────
async function win(argv, url = base) {
  const out = []; const err = [];
  const code = await cli.main(argv, {
    env: {}, url,
    hook: { resolveUrl: () => url, readBoardToken: () => null, agentToken: () => null },
    out: (s) => out.push(s), err: (s) => err.push(s),
  });
  return { code, out: out.join('\n'), err: err.join('\n') };
}

test('Windows: task list prints open first, then built, on hold, done; --state keeps one; a bad state is refused', async () => {
  const all = await win(['task', 'list', projectId, '--all']);   // kosmos#11181: --all lists the finished group too
  assert.equal(all.code, 0, all.err);
  assert.deepEqual(lineOrder(all.out), WANT, all.out);
  const plain = await win(['task', 'list', projectId]);   // kosmos#11181: without it, the same order with done left out
  assert.deepEqual(lineOrder(plain.out), WANT.filter((k) => k !== 'done'), plain.out);
  const one = await win(['task', 'list', projectId, '--state', 'built']);
  assert.equal(one.code, 0, one.err);
  assert.deepEqual(lineOrder(one.out), ['ready'], one.out);
  const bad = await win(['task', 'list', projectId, '--state', 'active']);
  assert.equal(bad.code, 2);
  assert.match(bad.err, /--state takes one of: open, built, held, done\./);
  assert.ok(marksAgree(all.out), all.out);
  // Review 1: an empty group says so, never "No tasks for this project yet".
  const none = await win(['task', 'list', emptyProject(), '--state', 'held']);
  assert.equal(none.code, 0, none.err);
  assert.equal(none.out, 'No tasks on hold in this project.');
  // Review 1: an older board that ignored --state is refused, not passed off as the group.
  const old = await oldBoard();
  try {
    const r = await win(['task', 'list', 'p1', '--state', 'done'], `http://127.0.0.1:${old.address().port}`);
    assert.equal(r.code, 1);
    assert.match(r.err, /older than --state/);
    assert.doesNotMatch(r.out, /Task open1/);
    const plain = await win(['task', 'list', 'p1'], `http://127.0.0.1:${old.address().port}`);
    assert.equal(plain.code, 0, 'CONTROL: without --state an older board still lists');
  } finally { old.close(); }
});

// #5864: a PAUSED project with a built and an unbuilt task. Built groups as built and prints [built] [project paused];
// not built, it is on hold. The route and both CLIs agree, so --state held never contradicts the printed marks.
let parkedId;
const P = {};
test.before(() => {
  parkedId = projects.create({ name: 'Parked' }).id;
  projects.mutate(parkedId, (p) => ({ ...p, agents: ['mara'] }));
  for (const k of ['pbuilt', 'popen', 'pheld']) P[k] = tasks.create(parkedId, { sentence: 'Task ' + k, who: 'mara' }).number;
  assert.ok(tasks.setBuilt(parkedId, P.pbuilt, { by: 'mara' }).ok);
  assert.ok(tasks.setBuilt(parkedId, P.pheld, { by: 'mara' }).ok);
  tasks.setOnHold(parkedId, P.pheld, true);   // built AND on its own hold: held, [on hold] [built], no paused note
  projects.edit(parkedId, { paused: true });
});
const parked = async (q) => (await (await fetch(`${base}/api/tasks?project=${encodeURIComponent(parkedId)}${q}`)).json()).tasks;
const parkedMarks = (out, since = ' since [^\\]]+') => {
  const l = (k) => out.split('\n').find((x) => x.includes('Task ' + k)) || '';
  // kosmos#10425: `since` is the built time's pattern: required on Windows (the engine's builtTag); empty on the Mac arm,
  // which runs with no engine folder and so pins install/kosmos's fallback tag. cli.task-list-minebuilt-10425 pins the Mac time.
  assert.match(l('pbuilt'), new RegExp('^\\[\\d+\\] \\[built' + since + '\\] \\[project paused\\] '), out);
  assert.doesNotMatch(l('pbuilt'), /\[on hold\]/, out);
  // kosmos#10625: not on hold itself, so it says what holds it (it still groups as held).
  assert.match(l('popen'), /^\[\d+\] \[project paused\] /, out);
  assert.match(l('pheld'), new RegExp('^\\[\\d+\\] \\[on hold\\] \\[built' + since + '\\] '), out);
  assert.doesNotMatch(l('pheld'), /\[project paused\]/, out);
};
test('#5864 route: in a paused project the built task is in built, not held; the unbuilt one is held', async () => {
  assert.deepEqual(names(await parked('&order=state')), ['pbuilt', 'pheld', 'popen']);
  assert.deepEqual(names(await parked('&state=built')), ['pbuilt']);
  assert.deepEqual(names(await parked('&state=held')), ['pheld', 'popen']);
});
test('#5864 Windows: a built task in a paused project prints [built] [project paused]', async () => {
  const r = await win(['task', 'list', parkedId]);
  assert.equal(r.code, 0, r.err);
  parkedMarks(r.out);
});

// ── Mac: install/kosmos (bash 3.2) ─────────────────────────────────────────
const MAC_HOME = path.join(SANDBOX, 'kosmos-home');
fs.mkdirSync(path.join(MAC_HOME, 'runtime', 'bin'), { recursive: true });
fs.symlinkSync(process.execPath, path.join(MAC_HOME, 'runtime', 'bin', 'node'));
function mac(args, port = server.address().port) {
  const env = { ...process.env, KOSMOS_HOME: MAC_HOME, KOSMOS_PORT: String(port), TMUX_PANE: '', KOSMOS_NO_LEGACY_MIGRATION: '1', KOSMOS_AGENT_TOKEN: '' };
  return new Promise((resolve, reject) => {
    execFile(path.join(__dirname, 'install', 'kosmos'), args, { env, timeout: 20000 }, (err, stdout, stderr) => {
      if (err && typeof err.code !== 'number') { reject(new Error('the CLI gave no exit code: ' + (stderr || err.signal))); return; }
      resolve({ code: err ? err.code : 0, out: (stdout || '') + (stderr || '') });
    });
  });
}

test('Mac: task list prints open first, then built, on hold, done; --state keeps one; a bad state is refused', { skip: SKIP_POSIX_SHELL }, async () => {
  const all = await mac(['task', 'list', projectId, '--all']);   // kosmos#11181: --all lists the finished group too
  assert.equal(all.code, 0, all.out);
  assert.deepEqual(lineOrder(all.out), WANT, all.out);
  const plain = await mac(['task', 'list', projectId]);   // kosmos#11181: without it, the same order with done left out
  assert.deepEqual(lineOrder(plain.out), WANT.filter((k) => k !== 'done'), plain.out);
  const one = await mac(['task', 'list', projectId, '--state', 'held']);
  assert.equal(one.code, 0, one.out);
  assert.deepEqual(lineOrder(one.out), ['heldbuilt', 'held'], one.out);
  const bad = await mac(['task', 'list', projectId, '--state', 'active']);
  assert.equal(bad.code, 2);
  assert.match(bad.out, /--state takes one of: open, built, held, done\./);
  assert.ok(marksAgree(all.out), all.out);
  const none = await mac(['task', 'list', emptyProject(), '--state', 'done']);
  assert.equal(none.code, 0, none.out);
  assert.equal(none.out.trim(), 'No done tasks in this project.');
  const old = await oldBoard();
  try {
    const r = await mac(['task', 'list', 'p1', '--state', 'done'], old.address().port);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /older than --state/);
    assert.doesNotMatch(r.out, /Task open1/);
    const plain = await mac(['task', 'list', 'p1'], old.address().port);
    assert.equal(plain.code, 0, 'CONTROL: without --state an older board still lists: ' + plain.out);
  } finally { old.close(); }
});

test('#5864 Mac: a built task in a paused project prints [built] [project paused]', { skip: SKIP_POSIX_SHELL }, async () => {
  const r = await mac(['task', 'list', parkedId]);
  assert.equal(r.code, 0, r.out);
  // The premise of the exact fallback tag: no engine folder where install/kosmos looks (kosmos_engine_module).
  assert.ok(!fs.existsSync(path.join(MAC_HOME, 'app', 'engine')) && !fs.existsSync(path.join(MAC_HOME, 'engine')), 'premise: no engine folder');
  parkedMarks(r.out, '');   // kosmos#10425: no engine folder here, so install/kosmos prints its own fallback tag, with no time
});
