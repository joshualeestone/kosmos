'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#11937 (feedback: a sweeper of built tasks had to parse the display with a regex, and could not ask for only
 * what is new): `kosmos task list ... --ids | --json [--since <time>]`, on both commands (Mac install/kosmos, Windows
 * tools/windows/kosmos-cli.js), printed by engine/tasklist.js sweepLines, the one copy both run.
 *
 * ⚠️ SANDBOX EVERY ROOT BEFORE ANY REQUIRE (HOME included).
 *
 *   node --test cli.task-list-sweep-11937.test.js
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-tasklistsweep-cli-'));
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
const cli = require('./tools/windows/kosmos-cli');
const SKIP_POSIX_SHELL = require('./test-support/skip-on-win32').skipOnWin32('it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do');

let A;
let B;
const N = {};
let FIRST_BUILT = '';   // the built time of a-built, the earlier of the two marks
test.before(async () => {
  await start(0);
  A = projects.create({ name: 'Alpha' }).id;
  B = projects.create({ name: 'Beta' }).id;
  projects.mutate(A, (p) => ({ ...p, agents: ['mara'] }));
  projects.mutate(B, (p) => ({ ...p, agents: ['otto'] }));
  for (const [pid, k, who] of [[A, 'a-open', 'mara'], [A, 'a-built', 'mara'], [A, 'a-done', 'mara'], [B, 'b-built', 'otto']]) {
    const t = tasks.create(pid, { sentence: 'Task ' + k, who });
    assert.ok(t && Number.isInteger(t.number), JSON.stringify(t));
    N[k] = t.number;
  }
  tasks.close(A, N['a-done']);
  assert.ok(tasks.setBuilt(A, N['a-built'], { by: 'mara' }).ok);
  FIRST_BUILT = tasks.byNumber(projects.get(A), N['a-built']).builtAt;
  assert.ok(typeof FIRST_BUILT === 'string' && FIRST_BUILT, 'a-built has no built time');
  // The second mark is strictly later, so --since the first mark's time keeps only it.
  const until = Date.parse(FIRST_BUILT) + 5;
  while (Date.now() <= until) { /* a few milliseconds */ }
  assert.ok(tasks.setBuilt(B, N['b-built'], { by: 'otto' }).ok);
});
test.after(() => {
  try { server.close(); } catch { /* already down */ }
  fs.rmSync(SANDBOX, { recursive: true, force: true });
});

// ── the printer, on its own ─────────────────────────────────────────────────
test('engine: --ids prints numbers only; across projects each line names its project first', () => {
  const across = { all: true, listState: 'built', count: 2, tasks: [
    { projectId: 'web', number: 4, sentence: 'Fix', builtAt: '2026-12-28T10:00:00.000Z' },
    { projectId: 'ops', number: 9, sentence: 'Rotate', builtAt: '2026-12-28T12:00:00.000Z' },
  ] };
  assert.deepEqual(tasklist.sweepLines(across, 'ids', { flag: 'built' }), { lines: ['web 4', 'ops 9'], rc: 0, warn: [] });
  const one = { listState: 'built', count: 1, tasks: [{ number: 7, sentence: 'x', builtAt: '2026-12-28T10:00:00Z' }] };
  assert.deepEqual(tasklist.sweepLines(one, 'ids', { flag: 'built', project: 'web' }), { lines: ['7'], rc: 0, warn: [] });
  assert.deepEqual(tasklist.sweepLines({ all: true, listState: 'built', count: 0, tasks: [] }, 'ids', { flag: 'built' }), { lines: [], rc: 0, warn: [] });
});
test('engine: --since keeps only marks strictly later, leaves out tasks never marked, and --json says the since time', () => {
  const body = { all: true, listState: 'every', count: 3, tasks: [
    { projectId: 'web', number: 1, builtAt: '2026-12-28T10:00:00.000Z', group: 'built' },
    { projectId: 'web', number: 2, builtAt: '2026-12-28T12:00:00.000Z', group: 'built' },
    { projectId: 'web', number: 3, group: 'open' },
  ] };
  assert.deepEqual(tasklist.sweepLines(body, 'ids', { flag: 'every', since: '2026-12-28T10:00:00Z' }).lines, ['web 2']);
  assert.deepEqual(tasklist.sweepLines(body, 'ids', { flag: 'every', since: '2026-12-28' }).lines, ['web 1', 'web 2']);
  assert.deepEqual(tasklist.sweepLines(body, 'ids', { flag: 'every', since: '2026-12-28T11:00:00-06:00' }).lines, []);   // 17:00 UTC
  const j = JSON.parse(tasklist.sweepLines(body, 'json', { flag: 'every', since: '2026-12-28T11:00:00Z' }).lines[0]);
  assert.deepEqual(j.tasks.map((x) => x.number), [2]);
  assert.equal(j.count, 1);
  assert.equal(j.since, '2026-12-28T11:00:00.000Z');
  assert.equal(j.listState, 'every', 'the board\'s own fields are kept');
  const bad = tasklist.sweepLines(body, 'ids', { flag: 'every', since: '2026-12-28T11:00' });
  assert.equal(bad.rc, 1);
  assert.equal(bad.lines[0], tasklist.SINCE_WORDS);
  assert.equal(tasklist.sinceMs('2026-12-28T11:00:00'), null, 'a time with no zone is refused');
  assert.equal(tasklist.sinceMs('yesterday'), null);
});
test('engine: an older board is refused as the printed list refuses it, never printed as the numbers asked for', () => {
  const noAll = tasklist.sweepLines({ listState: 'built', count: 1, tasks: [{ number: 1 }] }, 'ids', { flag: 'built' });
  assert.equal(noAll.rc, 1);
  assert.match(noAll.lines[0], /older than --all/);
  const whole = tasklist.sweepLines({ count: 1, tasks: [{ number: 1 }] }, 'ids', { flag: 'built', project: 'web' });
  assert.equal(whole.rc, 1);
  assert.match(whole.lines[0], /older than --built/);
  const st = tasklist.sweepLines({ count: 1, tasks: [{ number: 1 }] }, 'json', { project: 'web', state: 'built' });
  assert.equal(st.rc, 1);
  assert.match(st.lines[0], /older than --state/);
  assert.equal(tasklist.sweepLines(null, 'ids', { project: 'web' }).rc, 1);
  assert.throws(() => tasklist.sweepLines({ tasks: [] }, 'csv', {}), /not a sweep output/);
});
test('engine: a project\'s own list with nothing after it leaves finished tasks out, as it prints', () => {
  const body = { count: 2, tasks: [{ number: 1 }, { number: 2, isClosed: true }] };
  assert.deepEqual(tasklist.sweepLines(body, 'ids', { project: 'web', hide: true }).lines, ['1']);
  assert.deepEqual(tasklist.sweepLines(body, 'ids', { project: 'web' }).lines, ['1', '2']);
});

// ── both CLIs, from the real board ──────────────────────────────────────────
async function win(argv) {
  const url = `http://127.0.0.1:${server.address().port}`;
  const out = []; const err = [];
  const code = await cli.main(argv, {
    env: {}, url,
    hook: { resolveUrl: () => url, readBoardToken: () => null, agentToken: () => null },
    out: (s) => out.push(s), err: (s) => err.push(s),
  });
  return { code, out, err: err.join('\n') };
}
const MAC_HOME = path.join(SANDBOX, 'kosmos-home');
fs.mkdirSync(path.join(MAC_HOME, 'runtime', 'bin'), { recursive: true });
fs.symlinkSync(process.execPath, path.join(MAC_HOME, 'runtime', 'bin', 'node'));
fs.mkdirSync(path.join(MAC_HOME, 'app'), { recursive: true });
fs.symlinkSync(path.join(__dirname, 'engine'), path.join(MAC_HOME, 'app', 'engine'));   // the installed layout's engine/tasklist.js
function macRun(args) {
  const env = { ...process.env, KOSMOS_HOME: MAC_HOME, KOSMOS_PORT: String(server.address().port), TMUX_PANE: '', KOSMOS_NO_LEGACY_MIGRATION: '1', KOSMOS_AGENT_TOKEN: '' };
  return new Promise((resolve, reject) => {
    execFile(path.join(__dirname, 'install', 'kosmos'), args, { env, timeout: 20000 }, (err, stdout, stderr) => {
      if (err && typeof err.code !== 'number') { reject(new Error('the CLI gave no exit code: ' + (stderr || err.signal))); return; }
      resolve({ code: err ? err.code : 0, stdout: stdout || '', stderr: stderr || '' });
    });
  });
}
const lines = (s) => (s === '' ? [] : s.replace(/\n$/, '').split('\n'));
/** Each case runs on both CLIs and must give the same stdout lines and exit code. */
async function both(args, check) {
  const w = await win(['task', 'list', ...args]);
  check({ code: w.code, out: w.out, err: w.err }, 'Windows ' + args.join(' '));
  if (SKIP_POSIX_SHELL) return;
  const m = await macRun(['task', 'list', ...args]);
  check({ code: m.code, out: lines(m.stdout), err: m.stderr }, 'Mac ' + args.join(' '));
}

test('both CLIs: --ids on each list form prints the numbers the list would show', async () => {
  const cases = [
    [['--all', '--built', '--ids'], () => [A + ' ' + N['a-built'], B + ' ' + N['b-built']]],
    [['--all', '--state', 'built', '--ids'], () => [A + ' ' + N['a-built'], B + ' ' + N['b-built']]],
    [['--ids', '--all', '--built'], () => [A + ' ' + N['a-built'], B + ' ' + N['b-built']]],   // anywhere after list
    [[A, '--built', '--ids'], () => [String(N['a-built'])]],
    [[A, '--state', 'built', '--ids'], () => [String(N['a-built'])]],
    [[A, '--ids'], () => [N['a-open'], N['a-built']].map(String).sort()],   // finished ones left out, as the list does
    [[A, '--all', '--ids'], () => [N['a-open'], N['a-built'], N['a-done']].map(String).sort()],
  ];
  for (const [args, want] of cases) {
    await both(args, (r, label) => {
      assert.equal(r.code, 0, label + ': ' + r.err);
      const got = args[0] === A && !args.includes('--built') && !args.includes('--state') ? [...r.out].sort() : r.out;
      assert.deepEqual(got, want(), label);
    });
  }
});
test('both CLIs: --since keeps only tasks marked built after that time', async () => {
  await both(['--all', '--built', '--ids', '--since', FIRST_BUILT], (r, label) => {
    assert.equal(r.code, 0, label + ': ' + r.err);
    assert.deepEqual(r.out, [B + ' ' + N['b-built']], label);
  });
  await both(['--all', '--built', '--ids', '--since', '2000-01-01'], (r, label) => {
    assert.equal(r.code, 0, label + ': ' + r.err);
    assert.deepEqual(r.out, [A + ' ' + N['a-built'], B + ' ' + N['b-built']], label);
  });
  // Review 7: and on a project's own forms, which take --since through their own branch on each CLI.
  await both([A, '--built', '--ids', '--since', FIRST_BUILT], (r, label) => {
    assert.equal(r.code, 0, label + ': ' + r.err);
    assert.deepEqual(r.out, [], label + ': a-built was marked at that time, not after it');
  });
  await both([A, '--built', '--ids', '--since', '2000-01-01'], (r, label) => {
    assert.equal(r.code, 0, label + ': ' + r.err);
    assert.deepEqual(r.out, [String(N['a-built'])], label);
  });
  await both([A, '--ids', '--since', '2999-01-01T00:00:00Z'], (r, label) => {
    assert.equal(r.code, 0, label + ': ' + r.err);
    assert.deepEqual(r.out, [], label);
  });
  await both(['--all', '--built', '--ids', '--since', '2999-01-01T00:00:00Z'], (r, label) => {
    assert.equal(r.code, 0, label + ': ' + r.err);
    assert.deepEqual(r.out, [], label + ': nothing marked after it prints nothing');
  });
});
test('both CLIs: --json is the board\'s answer with the rows the list shows', async () => {
  await both([A, '--built', '--json'], (r, label) => {
    assert.equal(r.code, 0, label + ': ' + r.err);
    assert.equal(r.out.length, 1, label + ': one line of JSON');
    const j = JSON.parse(r.out[0]);
    assert.deepEqual(j.tasks.map((x) => x.number), [N['a-built']], label);
    assert.equal(j.listState, 'built', label);
    assert.equal(j.count, 1, label);
    assert.equal(typeof j.tasks[0].builtAt, 'string', label + ': the built time is there for a sweeper to keep');
  });
  await both(['--all', '--built', '--json', '--since', FIRST_BUILT], (r, label) => {
    assert.equal(r.code, 0, label + ': ' + r.err);
    const j = JSON.parse(r.out[0]);
    assert.deepEqual(j.tasks.map((x) => x.projectId + ' ' + x.number), [B + ' ' + N['b-built']], label);
    assert.equal(j.since, new Date(Date.parse(FIRST_BUILT)).toISOString(), label);
  });
});
test('both CLIs: the wrong words are refused before anything is listed', async () => {
  const SHAPE = '--since takes a time like 2026-12-28T17:00:00Z (a date alone is midnight UTC; a time needs its Z or offset).';
  const cases = [
    [['--all', '--built', '--since', '2026-12-28'], '--since goes with --ids or --json: kosmos task list <...> --built --ids --since <time>'],
    [['--all', '--built', '--ids', '--json'], 'Give one of --ids or --json, once.'],
    [['--all', '--built', '--ids', '--ids'], 'Give one of --ids or --json, once.'],
    [['--all', '--built', '--ids', '--since'], '--since needs a time after it, like 2026-12-28T17:00:00Z.'],
    [['--all', '--built', '--ids', '--since', '2026-12-28T10:00'], SHAPE],
    [['--all', '--built', '--ids', '--since', 'yesterday'], SHAPE],
    [['--all', '--built', '--ids', '--since', '2026-12-28', '--since', '2026-12-29'], 'Give --since once.'],
    // Review 1: shapes the Mac's first check let through, and an empty value (a first sweep with an empty $LAST).
    [['--all', '--built', '--ids', '--since', '2026-12-28T17Z'], SHAPE],
    [['--all', '--built', '--ids', '--since', '2026-12-28T17:00:00+0600'], SHAPE],
    [['--all', '--built', '--ids', '--since', ''], SHAPE],
    [['--all', '--built', '--ids', '--since', '', '--since', '2026-12-28'], 'Give --since once.'],
  ];
  for (const [args, want] of cases) {
    await both(args, (r, label) => {
      assert.equal(r.code, 2, label);
      // Review 2: with --ids or --json, stdout is for the numbers only, on both CLIs; refusals go to stderr.
      assert.deepEqual(r.out, [], label + ': stdout');
      assert.match(r.err, new RegExp(want.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), label);
    });
  }
});
test('both CLIs: a day that is not on the calendar is refused, never rolled over to the next month', async () => {
  await both(['--all', '--built', '--ids', '--since', '2026-02-30'], (r, label) => {
    assert.equal(r.code, 1, label);
    assert.deepEqual(r.out, [], label + ': stdout');
    assert.match(r.err, /--since takes a time like/, label);
  });
});
test('both CLIs: --ids on the --stale and --state every forms', async () => {
  await both([A, '--stale', '--ids'], (r, label) => {
    assert.equal(r.code, 0, label + ': ' + r.err);
    assert.deepEqual(r.out, [], label + ': nothing made here has been quiet for 7 days');
  });
  await both(['--all', '--state', 'every', '--ids', '--since', FIRST_BUILT], (r, label) => {
    assert.equal(r.code, 0, label + ': ' + r.err);
    assert.deepEqual(r.out, [B + ' ' + N['b-built']], label);
  });
});
test('engine: when the board sent fewer rows than it counted, a warning goes beside the numbers, not among them', () => {
  const s = tasklist.sweepLines({ all: true, listState: 'built', count: 3, tasks: [{ projectId: 'web', number: 1 }] }, 'ids', { flag: 'built' });
  assert.deepEqual(s.lines, ['web 1']);
  assert.deepEqual(s.warn, ['The board counted 3 but sent 1: list again to see them all.']);
  const e = tasklist.sweepLines({ all: true, listState: 'every', count: 1, doneCount: 25, tasks: [{ projectId: 'web', number: 2, group: 'done' }] }, 'ids', { flag: 'every' });
  assert.deepEqual(e.warn, ['Only the 1 most recently finished of 25 done tasks were sent.']);
  assert.deepEqual(tasklist.sweepLines({ all: true, listState: 'built', count: 1, tasks: [{ projectId: 'web', number: 1 }] }, 'ids', { flag: 'built' }).warn, []);
  const own = tasklist.sweepLines({ all: true, every: true, member: true, listState: 'built', count: 1, tasks: [{ projectId: 'web', number: 1 }] }, 'ids', { flag: 'built', every: true });
  assert.deepEqual(own.warn, ['The projects you are not on are not listed: your token reads only your own.'], 'review 4: as the printed list says it');
  const stale = tasklist.sweepLines({ all: true, listState: 'open', quietDays: 7, count: 2, tasks: [{ projectId: 'web', number: 3 }, { projectId: 'ops', number: 8 }] }, 'ids', { flag: 'stale', days: 7 });
  assert.deepEqual(stale.lines, ['web 3', 'ops 8'], 'a --stale answer with rows');
  assert.equal(tasklist.sinceMs('2026-02-30'), null);
  assert.equal(tasklist.sinceMs('2028-02-29'), Date.parse('2028-02-29'));
  assert.equal(tasklist.sinceMs('0001-01-01'), Date.parse('0001-01-01'), 'review 7: a year under 100 is a real year');
  assert.equal(tasklist.sinceMs('0000-01-01'), Date.parse('0000-01-01'));
  const odd = tasklist.sweepLines({ count: 3, tasks: [null, 'x', { number: 4, builtAt: '2026-12-28T10:00:00Z' }] }, 'ids', { project: 'web', hide: true, since: '2026-01-01' });
  assert.deepEqual(odd.lines, ['4'], 'review 7: a row that is not an object is skipped, not a crash');
});
/* Review 3: a reader that stops early (`| head -1`) closes the pipe; the verb ends quietly (exit 0, nothing on stderr)
   instead of crashing on an unhandled EPIPE. */
test('engine verb: a reader that stops after the first line ends it quietly', async () => {
  const rows = [];
  for (let i = 1; i <= 200000; i++) rows.push({ projectId: 'w', number: i, builtAt: '2026-12-28T10:00:00Z' });
  const { spawn } = require('node:child_process');
  const c = spawn(process.execPath, [path.join(__dirname, 'engine', 'tasklist.js'), 'sweep', 'ids', 'built', '', '', '', '', '', ''], { stdio: ['pipe', 'pipe', 'pipe'] });
  let err = '';
  c.stderr.on('data', (d) => { err += d; });
  c.stdout.once('data', () => c.stdout.destroy());
  c.stdin.on('error', () => { /* the verb may stop reading first */ });
  c.stdin.end(JSON.stringify({ all: true, listState: 'built', count: rows.length, tasks: rows }));
  const done = await new Promise((resolve) => c.on('close', (code, signal) => resolve({ code, signal })));
  if (typeof done.code !== 'number') throw new Error('no exit code: killed by ' + done.signal);
  assert.equal(err, '', 'stderr');
  assert.equal(done.code, 0);
});
test('engine: --state every lists no more done rows than the printed list shows', () => {
  const done = [];
  for (let i = 1; i <= tasklist.EVERY_DONE_SHOWN + 5; i++) done.push({ projectId: 'web', number: i, group: 'done' });
  const s = tasklist.sweepLines({ all: true, listState: 'every', count: done.length, doneCount: done.length, tasks: done }, 'ids', { flag: 'every' });
  assert.equal(s.lines.length, tasklist.EVERY_DONE_SHOWN);
  assert.deepEqual(s.warn, ['Only the ' + tasklist.EVERY_DONE_SHOWN + ' most recently finished of ' + done.length + ' done tasks were sent.'], 'review 5: as the printed list says it');
  // And --since narrows what is printed, not what the board sent: no warning when every done row came.
  const few = [{ projectId: 'web', number: 1, group: 'done', builtAt: '2026-12-01T00:00:00Z' }, { projectId: 'web', number: 2, group: 'done' }];
  const f = tasklist.sweepLines({ all: true, listState: 'every', count: 2, doneCount: 2, tasks: few }, 'ids', { flag: 'every', since: '2026-12-02' });
  assert.deepEqual(f.lines, []);
  assert.deepEqual(f.warn, [], 'a false warning after --since');
});
/* Review 5: --mine and --every-project reach sweepLines' older-board checks only if each CLI passes them on. A board
   that ignored mine=1 (or every=1) sends everyone's (or only the caller's) tasks unmarked; dropping the word would print
   those as the answer. Windows runs against a stub board; the Mac's sweep line is run as it stands in install/kosmos
   (read from the file, not a copy), since a stub cannot pass its health and token checks. */
test('review 5: an older board that ignored mine=1 or every=1 is refused by --ids on both CLIs', async () => {
  const http = require('node:http');
  const OLDER = { all: true, listState: 'built', count: 2, tasks: [{ projectId: 'web', number: 1 }, { projectId: 'ops', number: 2 }] };   // no mine, no every
  const stub = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(req.url.startsWith('/api/tasks') ? OLDER : { ok: true, app: 'kosmos' }));
  });
  await new Promise((r) => stub.listen(0, '127.0.0.1', r));
  try {
    const url = `http://127.0.0.1:${stub.address().port}`;
    for (const [args, older] of [[['--mine', '--built', '--ids'], /older than --mine/], [['--every-project', '--built', '--ids'], /older than --every-project/]]) {
      const out = []; const err = [];
      const code = await cli.main(['task', 'list', ...args], { env: {}, url,
        hook: { resolveUrl: () => url, readBoardToken: () => null, agentToken: () => 'ab12cd34' }, out: (x) => out.push(x), err: (x) => err.push(x) });
      assert.equal(code, 1, 'Windows ' + args.join(' ') + ': ' + out.join('|'));
      assert.deepEqual(out, [], 'Windows ' + args.join(' ') + ': nothing printed as the answer');
      assert.match(err.join('\n'), older, 'Windows ' + args.join(' '));
    }
  } finally { await new Promise((r) => stub.close(r)); }
  if (SKIP_POSIX_SHELL) return;
  const src = fs.readFileSync(path.join(__dirname, 'install', 'kosmos'), 'utf8').split('\n');
  const line = src.find((l) => l.includes('"$_xmod" sweep "$_tout"'));
  assert.ok(line, 'FIXTURE: the across sweep line is not in install/kosmos');
  const run = (mine, every) => {
    const r = require('node:child_process').spawnSync('/bin/bash', ['-c', 'exec 3>&1; ' + line.trim()], {
      env: { ...process.env, _xbody: JSON.stringify(OLDER), _xnode: process.execPath, _xmod: path.join(__dirname, 'engine', 'tasklist.js'),
        _tout: 'ids', _xflag: 'built', _xproj: '', _xdays: '', _tmine: mine, _tevery: every, _tsince: '' }, encoding: 'utf8' });
    if (typeof r.status !== 'number') throw new Error('no exit code: killed by ' + r.signal);
    return r;
  };
  const m = run('1', '');
  assert.equal(m.status, 1, 'Mac --mine: ' + m.stdout);
  assert.equal(m.stdout, '', 'Mac --mine: nothing printed as the answer');
  assert.match(m.stderr, /older than --mine/);
  const e = run('', '1');
  assert.equal(e.status, 1, 'Mac --every-project: ' + e.stdout);
  assert.match(e.stderr, /older than --every-project/);
  // CONTROL: neither word, so the same answer is a plain --all list and is printed.
  const plain = run('', '');
  assert.equal(plain.status, 0, plain.stderr);
  assert.equal(plain.stdout, 'web 1\nops 2\n');
});
/* Review 6: the one-project forms reach the older-board checks only if each CLI passes the compact flag or the
   --state word on. A board that ignored state= sends the whole list with no listState; dropping the word would print
   every task number as the filtered answer. Same harness as review 5. */
test('review 6: an older board that ignored state= is refused by a project\'s --ids forms on both CLIs', async () => {
  const http = require('node:http');
  const WHOLE = { count: 2, tasks: [{ number: 1 }, { number: 2, isClosed: true }] };   // no listState
  const stub = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(req.url.startsWith('/api/tasks') ? WHOLE : { ok: true, app: 'kosmos' }));
  });
  await new Promise((r) => stub.listen(0, '127.0.0.1', r));
  const FORMS = [[['--built'], /older than --built/], [['--open'], /older than --open/], [['--blocked'], /older than --blocked/], [['--state', 'built'], /older than --state/]];
  try {
    const url = `http://127.0.0.1:${stub.address().port}`;
    for (const [form, older] of FORMS) {
      const out = []; const err = [];
      const code = await cli.main(['task', 'list', 'web', ...form, '--ids'], { env: {}, url,
        hook: { resolveUrl: () => url, readBoardToken: () => null, agentToken: () => null }, out: (x) => out.push(x), err: (x) => err.push(x) });
      assert.equal(code, 1, 'Windows web ' + form.join(' ') + ': ' + out.join('|'));
      assert.deepEqual(out, [], 'Windows web ' + form.join(' '));
      assert.match(err.join('\n'), older, 'Windows web ' + form.join(' '));
    }
  } finally { await new Promise((r) => stub.close(r)); }
  if (SKIP_POSIX_SHELL) return;
  const src = fs.readFileSync(path.join(__dirname, 'install', 'kosmos'), 'utf8').split('\n');
  const at = src.findIndex((l) => l.includes('"$_smod" sweep "$_tout"'));
  assert.ok(at > 0, 'FIXTURE: the per-project sweep line is not in install/kosmos');
  // The two lines before it set _sst and _shide from the words, as they stand.
  const lines = src.slice(at - 2, at + 1).map((l) => l.trim());
  assert.ok(lines[0].includes('_sst=') && lines[1].includes('_shide='), 'FIXTURE: ' + JSON.stringify(lines));
  const run = (compact, words) => {
    const r = require('node:child_process').spawnSync('/bin/bash', ['-c', 'exec 3>&1; set -- "$@"; ' + lines.join('\n'), 'sh', 'web', ...words], {
      env: { ...process.env, body: JSON.stringify(WHOLE), _snode: process.execPath, _smod: path.join(__dirname, 'engine', 'tasklist.js'),
        _tout: 'ids', _compact: compact, _tsince: '', _sst: '', _shide: '' }, encoding: 'utf8' });
    if (typeof r.status !== 'number') throw new Error('no exit code: killed by ' + r.signal);
    return r;
  };
  for (const [form, older] of FORMS) {
    const r = run(form[0] === '--state' ? '' : form[0].slice(2), form);
    assert.equal(r.status, 1, 'Mac web ' + form.join(' ') + ': ' + r.stdout);
    assert.equal(r.stdout, '', 'Mac web ' + form.join(' '));
    assert.match(r.stderr, older, 'Mac web ' + form.join(' '));
  }
  // CONTROL: the project alone takes the whole list, leaving the finished one out, as the printed list does.
  const plain = run('', []);
  assert.equal(plain.status, 0, plain.stderr);
  assert.equal(plain.stdout, '1\n');
});
test('review 6: a one-project --mine or --stale answer prints bare numbers, without the project', () => {
  const mine = tasklist.sweepLines({ mine: true, project: 'web', listState: 'built', count: 1, tasks: [{ projectId: 'web', number: 7 }] }, 'ids', { flag: 'built', project: 'web', mine: true });
  assert.deepEqual(mine, { lines: ['7'], rc: 0, warn: [] });
  const stale = tasklist.sweepLines({ listState: 'open', quietDays: 7, count: 1, tasks: [{ projectId: 'web', number: 3 }] }, 'ids', { flag: 'stale', project: 'web', days: 7 });
  assert.deepEqual(stale.lines, ['3']);
});
test('both CLIs: the other list words are still checked as before with --ids', async () => {
  await both([A, '--held', '--ids'], (r, label) => {
    assert.equal(r.code, 2, label);
    assert.deepEqual(r.out, [], label + ': stdout');
    assert.match(r.err, /There is no --held filter/, label);
  });
});
test('both CLIs: a board refusal with --ids leaves stdout empty', async () => {
  await both(['no-such-project-11937', '--ids'], (r, label) => {
    assert.equal(r.code, 1, label);
    assert.deepEqual(r.out, [], label + ': stdout');
    assert.match(r.err, /Kosmos refused that|no project/i, label);
  });
});
test('both CLIs: --every-project --built --ids lists every project\'s built tasks', async () => {
  await both(['--every-project', '--built', '--ids'], (r, label) => {
    assert.equal(r.code, 0, label + ': ' + r.err);
    assert.deepEqual(r.out, [A + ' ' + N['a-built'], B + ' ' + N['b-built']], label);
  });
});
/* Review 2: the Mac runs the sweep verb through a pipe; process.exit() there dropped everything past 64 KB with exit 0.
   execFile reads through a pipe too, so this is the shape that lost it. */
test('engine verb: a --json answer far past 64 KB arrives whole through a pipe', async () => {
  const rows = [];
  for (let i = 1; i <= 2000; i++) rows.push({ projectId: 'web', number: i, sentence: 'x'.repeat(150), builtAt: '2026-12-28T10:00:00Z' });
  const input = JSON.stringify({ all: true, listState: 'built', count: rows.length, tasks: rows });
  const got = await new Promise((resolve, reject) => {
    const c = execFile(process.execPath, [path.join(__dirname, 'engine', 'tasklist.js'), 'sweep', 'json', 'built', '', '', '', '', '', ''], { maxBuffer: 64 * 1024 * 1024 }, (err, stdout) => {
      if (err && typeof err.code !== 'number') { reject(err); return; }
      if (err) { reject(new Error('exit ' + err.code)); return; }
      resolve(stdout);
    });
    c.stdin.end(input);
  });
  assert.ok(got.length > 300000, 'only ' + got.length + ' bytes arrived');
  assert.equal(JSON.parse(got).tasks.length, 2000);
});
