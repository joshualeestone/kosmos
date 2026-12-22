'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#10425 (feedback, from the 0.8.51 check of #8917 and #9347): an agent's own task lists did not say what is
 * built and waiting, or since when.
 *  1. `kosmos task list <id> --mine` with none of the caller's tasks open but some built printed only "No open tasks of
 *     yours in <id>.". The board now sends builtMine on the caller's own open list, and the line names how many are
 *     built and waiting and the command that lists them.
 *  2. The plain `kosmos task list <id>` row said "[built]" with no time. Both CLIs now print engine/tasklist.js builtTag,
 *     "[built since <local time>]", the words --built uses (#9347).
 *
 * ⚠️ SANDBOX EVERY ROOT BEFORE ANY REQUIRE (HOME included).
 *
 *   node --test cli.task-list-minebuilt-10425.test.js
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-minebuilt-10425-'));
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
const tasklist = require('./engine/tasklist');
const sendertoken = require('./engine/sendertoken');
const cli = require('./tools/windows/kosmos-cli');
const SKIP_POSIX_SHELL = require('./test-support/skip-on-win32').skipOnWin32('it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do');

let A; let P;
const N = {};
const TOK = {};
test.before(async () => {
  await start(0);
  A = projects.create({ name: 'Alpha' }).id;
  projects.mutate(A, (p) => ({ ...p, agents: ['mara', 'otto'] }));
  for (const [k, who] of [['m1', 'mara'], ['m2', 'mara'], ['o1', 'otto'], ['o2', 'otto']]) {
    const t = tasks.create(A, { sentence: 'Task ' + k, who });
    assert.ok(t && Number.isInteger(t.number), JSON.stringify(t));
    N[k] = t.number;
  }
  // mara: both built, none open. otto: one built, one open.
  for (const k of ['m1', 'm2']) assert.ok(tasks.setBuilt(A, N[k], { by: 'mara' }).ok);
  assert.ok(tasks.setBuilt(A, N.o1, { by: 'otto' }).ok);
  // review 3: a built task on its own hold, and one in a paused project, print the time too.
  P = projects.create({ name: 'Parked' }).id;
  projects.mutate(P, (p) => ({ ...p, agents: ['mara'] }));
  for (const k of ['ph', 'pp']) N[k] = tasks.create(P, { sentence: 'Task ' + k, who: 'mara' }).number;
  for (const k of ['ph', 'pp']) assert.ok(tasks.setBuilt(P, N[k], { by: 'mara' }).ok);
  tasks.setOnHold(P, N.ph, true);
  projects.edit(P, { paused: true });
  for (const who of ['mara', 'otto']) {
    const m = sendertoken.mint(who);
    assert.ok(m.ok, 'could not mint ' + who + "'s token");
    TOK[who] = m.token;
  }
});
test.after(() => {
  try { server.close(); } catch { /* already down */ }
  fs.rmSync(SANDBOX, { recursive: true, force: true });
});

// kosmos#11664: the line a one-state list ends with, naming the states it leaves out.
const NOT_OPEN = (form) => 'Tasks listed under built, held or done are not on this list: kosmos task list ' + form;
const NOT_BUILT = (form) => 'Tasks listed under open, held or done are not on this list: kosmos task list ' + form;

// ── the renderer ────────────────────────────────────────────────────────────
test('engine: an empty --mine open list names the built ones waiting; none built, an older board, or another group: as before', () => {
  const body = (extra) => ({ mine: true, listState: 'open', count: 0, tasks: [], ...extra });
  const one = (b, flag = 'open') => tasklist.acrossLines(b, flag, { mine: true, project: 'web' }).lines;
  assert.deepEqual(one(body({ builtMine: 2 })), ['No open tasks of yours in web. 2 of yours are built and waiting: kosmos task list web --mine --built', NOT_OPEN('web --mine --state every')]);
  assert.deepEqual(one(body({ builtMine: 1 })), ['No open tasks of yours in web. 1 of yours is built and waiting: kosmos task list web --mine --built', NOT_OPEN('web --mine --state every')]);
  // Controls: none built, and an older board that sends no count, print the line as before.
  // The command names the project the board answered for, when it says one. Synthetic: a real board echoes the id it
  // was sent, so the two never differ; this pins the order (board first, as typed only from a board that sends none).
  assert.deepEqual(one(body({ builtMine: 1, project: 'web-2' })), ['No open tasks of yours in web. 1 of yours is built and waiting: kosmos task list web-2 --mine --built', NOT_OPEN('web-2 --mine --state every')]);
  assert.deepEqual(one(body({ builtMine: 0 })), ['No open tasks of yours in web.', NOT_OPEN('web --mine --state every')]);
  assert.deepEqual(one(body({})), ['No open tasks of yours in web.', NOT_OPEN('web --mine --state every')]);
  assert.deepEqual(one(body({ builtMine: 'two' })), ['No open tasks of yours in web.', NOT_OPEN('web --mine --state every')]);
  // Every project's --mine list (the bare `kosmos task list --mine`) names it too, with the command for every project.
  assert.deepEqual(tasklist.acrossLines({ ...body({ builtMine: 3 }), all: true }, 'open', { mine: true }).lines,
    ['No open tasks of yours in any project. 3 of yours are built and waiting: kosmos task list --mine --built', NOT_OPEN('--mine --state every')]);
  assert.deepEqual(tasklist.acrossLines({ ...body({}), all: true }, 'open', { mine: true }).lines, ['No open tasks of yours in any project.', NOT_OPEN('--mine --state every')]);
  // The built list itself never repeats it.
  assert.deepEqual(one({ mine: true, listState: 'built', count: 0, tasks: [], builtMine: 2 }, 'built'), ['No built tasks of yours in web.', NOT_BUILT('web --mine --state every')]);
});
test('engine: builtTag says since when, after what it waits on; with no readable time it is the tag both CLIs printed before', () => {
  const at = '2026-12-07T23:56:00.000Z';
  const since = tasklist.builtSinceWords({ builtAt: at });
  assert.match(since, /^ since \d{4}-\d\d-\d\d \d\d:\d\d$/);
  assert.equal(tasklist.builtTag({ builtAt: at }), '[built' + since + '] ');
  assert.equal(tasklist.builtTag({ builtAt: at, builtWaitingOn: 'review' }), '[built, waiting on a review,' + since + '] ');
  assert.equal(tasklist.builtTag({ builtAt: 'not a time', builtWaitingOn: 'person' }), '[built, waiting on the person] ');
  assert.equal(tasklist.builtTag({ builtAt: 'not a time' }), '[built] ');
});

// ── the board ───────────────────────────────────────────────────────────────
async function get(q, headers = {}) {
  const res = await fetch(`http://127.0.0.1:${server.address().port}/api/tasks?${q}`, { headers });
  return { code: res.status, json: await res.json().catch(() => null) };
}
test('board: the caller\'s own open list carries builtMine, from the caller\'s tasks only; other lists do not', async () => {
  const mara = await get('project=' + A + '&order=state&state=open&mine=1', { 'x-kosmos-agent-token': TOK.mara });
  assert.equal(mara.code, 200, JSON.stringify(mara.json));
  assert.deepEqual(mara.json.tasks, []);
  assert.equal(mara.json.builtMine, 2);
  const otto = await get('project=' + A + '&order=state&state=open&mine=1', { 'x-kosmos-agent-token': TOK.otto });
  assert.equal(otto.json.builtMine, 1, 'one agent\'s count never includes another\'s');
  const built = await get('project=' + A + '&order=state&state=built&mine=1', { 'x-kosmos-agent-token': TOK.mara });
  assert.equal(built.json.builtMine, undefined, 'the built list does not carry it');
  const plain = await get('project=' + A + '&order=state&state=open');
  assert.equal(plain.json.builtMine, undefined, 'a list not kept to the caller does not carry it');
});

// ── both CLIs ───────────────────────────────────────────────────────────────
async function win(argv, who) {
  const url = `http://127.0.0.1:${server.address().port}`;
  const out = []; const err = [];
  const code = await cli.main(argv, {
    env: {}, url,
    hook: { resolveUrl: () => url, readBoardToken: () => null, agentToken: () => (who ? TOK[who] : null) },
    out: (s) => out.push(s), err: (s) => err.push(s),
  });
  return { code, out: out.join('\n'), err: err.join('\n') };
}
const MAC_HOME = path.join(SANDBOX, 'kosmos-home');
fs.mkdirSync(path.join(MAC_HOME, 'runtime', 'bin'), { recursive: true });
fs.symlinkSync(process.execPath, path.join(MAC_HOME, 'runtime', 'bin', 'node'));
fs.mkdirSync(path.join(MAC_HOME, 'app'), { recursive: true });
fs.symlinkSync(path.join(__dirname, 'engine'), path.join(MAC_HOME, 'app', 'engine'));
function mac(args, who) {
  const env = { ...process.env, KOSMOS_HOME: MAC_HOME, KOSMOS_PORT: String(server.address().port), TMUX_PANE: '', KOSMOS_NO_LEGACY_MIGRATION: '1', KOSMOS_AGENT_TOKEN: who ? TOK[who] : '' };
  return new Promise((resolve, reject) => {
    execFile(path.join(__dirname, 'install', 'kosmos'), args, { env, timeout: 20000 }, (err, stdout, stderr) => {
      if (err && typeof err.code !== 'number') { reject(new Error('the CLI gave no exit code: ' + (stderr || err.signal))); return; }
      resolve({ code: err ? err.code : 0, out: (stdout || '') + (stderr || '') });
    });
  });
}
const SINCE = '\\[built since \\d{4}-\\d\\d-\\d\\d \\d\\d:\\d\\d, not seen by the person\\] ';   // kosmos#11206: nobody opened these
for (const [name, run, skip] of [['Windows', win, false], ['Mac', mac, SKIP_POSIX_SHELL]]) {
  test(`${name}: <id> --mine with only built tasks names them; the plain list's built row says since when`, { skip }, async () => {
    const mine = await run(['task', 'list', A, '--mine'], 'mara');
    assert.equal(mine.code, 0, mine.out + (mine.err || ''));
    assert.match(mine.out, new RegExp('No open tasks of yours in ' + A + '\\. 2 of yours are built and waiting: kosmos task list ' + A + ' --mine --built'), mine.out);
    // The count is what the command it names lists: two rows of mara's.
    const named = await run(['task', 'list', A, '--mine', '--built'], 'mara');
    assert.equal(named.code, 0, named.out + (named.err || ''));
    assert.equal((named.out.match(/^#\d+ {2}built /gm) || []).length, 2, named.out);
    const builtTime = (out, n, re) => { const m = out.split('\n').find((l) => re(n).test(l)); return m && (m.match(/ since (\d{4}-\d\d-\d\d \d\d:\d\d)/) || [])[1]; };
    // And the bare --mine, every project: 3, the two in Alpha and the paused project's built one (a pause does not hide
    // finished work, #5864); the one on its own hold is held, not built and waiting. And the command for every project.
    const every = await run(['task', 'list', '--mine'], 'mara');
    assert.match(every.out, /No open tasks of yours in any project\. 3 of yours are built and waiting: kosmos task list --mine --built/, every.out);
    const everyNamed = await run(['task', 'list', '--mine', '--built'], 'mara');
    assert.equal((everyNamed.out.match(/ {2}built[ ,]/g) || []).length, 3, everyNamed.out);
    // Control: otto has an open task, so its list is a list, with no empty line to add to.
    const otto = await run(['task', 'list', A, '--mine'], 'otto');
    assert.doesNotMatch(otto.out, /built and waiting:/, otto.out);
    const plain = await run(['task', 'list', A], null);
    assert.equal(plain.code, 0, plain.out + (plain.err || ''));
    for (const k of ['m1', 'm2', 'o1']) assert.match(plain.out, new RegExp('\\[' + N[k] + '\\] ' + SINCE + 'Task ' + k), plain.out);
    // The same words as --built: the plain row and the --mine --built row give the same time.
    for (const k of ['m1', 'm2']) {
      const a = builtTime(plain.out, N[k], (n) => new RegExp('^\\[' + n + '\\] '));
      const b = builtTime(named.out, N[k], (n) => new RegExp('^#' + n + ' '));
      assert.ok(a && a === b, k + ': plain ' + a + ', --built ' + b);
    }
    assert.match(plain.out, new RegExp('\\[' + N.o2 + '\\] Task o2'), 'an open row has no tag: ' + plain.out);
    const parked = await run(['task', 'list', P], null);
    assert.equal(parked.code, 0, parked.out + (parked.err || ''));
    assert.match(parked.out, new RegExp('\\[' + N.ph + '\\] \\[on hold\\] ' + SINCE + 'Task ph'), parked.out);
    assert.match(parked.out, new RegExp('\\[' + N.pp + '\\] ' + SINCE + '\\[project paused\\] Task pp'), parked.out);
  });
}
