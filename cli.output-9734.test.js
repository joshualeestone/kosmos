'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#9734: five kosmos command outputs reported as hiding what the command did, from the 12-02 agent feedback.
 * Two were real and are fixed (3 and 5); three already print what happened on main and are pinned (1, 2, 4). Each prints
 * one line saying what happened, with the task number where there is one, on both commands (Mac install/kosmos, Windows
 * tools/windows/kosmos-cli.js), against a real board and the real task engine (a stand-in board only where a real one
 * cannot give the answer: a role refusal needs an agent identity this sandbox has none of).
 *   1. task add with a long title still says the number (it does on main; pinned).
 *   2. task built says "Marked task N ... built" with and without --waiting (it does on main; pinned).
 *   3. task list with a word after the project that is not a filter (--held) listed every task; now refused.
 *   4. project role refused by the board prints only the refusal, no confirmation first.
 *   5. post with the message piped but no --stdin printed only the usage line; now it says nothing was posted, the usage
 *      line, and that a piped message needs --stdin. Without probing stdin (an agent's shell has an open, empty one).
 *
 * SANDBOX EVERY ROOT BEFORE ANY REQUIRE (HOME included).
 *
 *   node --test cli.output-9734.test.js
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { execFile } = require('node:child_process');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-cliout9734-'));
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
const cli = require('./tools/windows/kosmos-cli');
const SKIP_POSIX_SHELL = require('./test-support/skip-on-win32').skipOnWin32('it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do');   // kosmos#8378

let base;
let projectId;
test.before(async () => {
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
  projectId = projects.create({ name: "Outputs" }).id;
  projects.mutate(projectId, (p) => ({ ...p, agents: ['mara'] }));
});
test.after(() => {
  try { server.close(); } catch { /* already down */ }
  fs.rmSync(SANDBOX, { recursive: true, force: true });
});

const rows = async () => (await (await fetch(`${base}/api/tasks?project=${encodeURIComponent(projectId)}`)).json()).tasks;
const numberOf = async (s) => (await rows()).find((t) => t.sentence === s).number;

/* A stand-in board that answers every task add with a fixed body, for the answers a real board never sends. */
async function fakeBoard(body) {
  const srv = http.createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      // The Mac command's health probe wants the board's own name in the answer (install/kosmos _health_probe).
      if (req.url.startsWith('/api/health')) { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"ok":true,"app":"kosmos"}'); return; }
      res.writeHead(200, { 'content-type': 'application/json' }); res.end(body);
    });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  return srv;
}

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
// ── Mac: install/kosmos (bash 3.2) ─────────────────────────────────────────
/* A KOSMOS_HOME whose runtime/bin/node is this node, as on an installed Mac (as in cli.task-who-4887.test.js). */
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

const LONG = 'Long title '.repeat(30) + 'end';   // 333 characters, over the 200 the board keeps

test('1. a long title is shortened and the line still names the task number (Mac and Windows)', { skip: SKIP_POSIX_SHELL }, async () => {
  const m = await mac(['task', 'add', projectId, 'Mac ' + LONG]);
  assert.equal(m.code, 0, m.out);
  const nm = (await rows()).find((t) => t.sentence.startsWith('Mac Long title')).number;
  assert.match(m.out, new RegExp(`Task ${nm} added to ${projectId}\\.`));
  assert.match(m.out, /the title was over 200 characters, so it was shortened/);
  const w = await win(['task', 'add', projectId, 'Win ' + LONG]);
  assert.equal(w.code, 0, w.err);
  const nw = (await rows()).find((t) => t.sentence.startsWith('Win Long title')).number;
  assert.match(w.out, new RegExp(`Task ${nw} added to ${projectId}\\.`));
});

test('2. task built says it marked the task, with and without --waiting (Mac and Windows)', { skip: SKIP_POSIX_SHELL }, async () => {
  for (const [run, tag] of [[mac, 'mac'], [win, 'win']]) {
    for (const waiting of [[], ['--waiting', 'person'], ['--waiting', 'review'], ['--waiting', 'release']]) {
      const s = `${tag} built ${waiting.join(' ') || 'plain'}`;
      await run(['task', 'add', projectId, s]);
      const n = await numberOf(s);
      const r = await run(['task', 'built', projectId, String(n), ...waiting]);
      assert.equal(r.code, 0, s + ' ' + (r.err || r.out));
      assert.match(r.out, new RegExp(`Marked task ${n} on ${projectId} built`), s);
    }
  }
});

test('3. a word after the project that is not a filter is refused, never ignored with every task listed', { skip: SKIP_POSIX_SHELL }, async () => {
  await mac(['task', 'add', projectId, 'held one']);
  const n = await numberOf('held one');
  await mac(['task', 'hold', projectId, String(n), '--because', 'waiting']);
  // The control: the filter that exists lists the on-hold task, so a refusal below is not a broken list.
  const real = await mac(['task', 'list', projectId, '--state', 'held']);
  assert.equal(real.code, 0, real.out);
  assert.match(real.out, /\[on hold\] held one/);
  // <project> --all lists every task, as before (kosmos#8301, server.subtasks-3861 relies on it): never refused.
  assert.equal((await mac(['task', 'list', projectId, '--all'])).code, 0);
  assert.equal((await win(['task', 'list', projectId, '--all'])).code, 0);
  for (const word of ['--held', 'held', '--on-hold', '--status', '--filter', 'open']) {
    const m = await mac(['task', 'list', projectId, word]);
    assert.equal(m.code, 2, word + ': ' + m.out);
    assert.doesNotMatch(m.out, /^\[\d+\]/m, word + ' still listed tasks');
    assert.match(m.out, /nothing was listed/, word);
    const w = await win(['task', 'list', projectId, word]);
    assert.equal(w.code, 2, word + ': ' + w.out + w.err);
    assert.equal(w.out, '', word + ' still listed tasks on Windows');
    assert.match(w.err, /nothing was listed/, word);
  }
  const mh = await mac(['task', 'list', projectId, '--held']);
  assert.match(mh.out, new RegExp(`On-hold tasks: kosmos task list ${projectId} --state held`));
  const wh = await win(['task', 'list', projectId, '--held']);
  assert.match(wh.err, new RegExp(`On-hold tasks: kosmos task list ${projectId} --state held`));
  // The filters that exist still pass the new check. The Mac's compact forms (--open, --blocked, --built) print through
  // the installed engine module, which this sandbox install does not have, so on the Mac --state held is the control.
  assert.equal((await mac(['task', 'list', projectId, '--state', 'held'])).code, 0);
  for (const f of [['--state', 'held'], ['--blocked'], ['--open'], ['--built']]) {
    const r = await win(['task', 'list', projectId, ...f]);
    assert.equal(r.code, 0, f.join(' ') + ' ' + r.err);
  }
});

test('4. a role the board refuses prints only the refusal, never a confirmation first (Mac and Windows)', { skip: SKIP_POSIX_SHELL }, async () => {
  const srv = await fakeBoard('{"error":"keep the role to 60 characters or fewer"}');
  try {
    const port = srv.address().port;
    const m = await mac(['project', 'role', 'p1', 'x'.repeat(70)], port);
    assert.equal(m.code, 1, m.out);
    assert.equal(m.out.trim(), 'Kosmos did not set that role: keep the role to 60 characters or fewer.');
    const w = await win(['project', 'role', 'p1', 'x'.repeat(70)], `http://127.0.0.1:${port}`);
    assert.equal(w.code, 1, w.out + w.err);
    assert.equal(w.out, '', 'Windows printed something on stdout before the refusal: ' + w.out);
    assert.match(w.err, /keep the role to 60 characters or fewer/);
  } finally { srv.close(); }
});

function macPiped(args, input) {
  const env = { ...process.env, KOSMOS_HOME: MAC_HOME, KOSMOS_PORT: String(server.address().port), TMUX_PANE: '', KOSMOS_NO_LEGACY_MIGRATION: '1', KOSMOS_AGENT_TOKEN: '' };
  return new Promise((resolve, reject) => {
    const child = execFile(path.join(__dirname, 'install', 'kosmos'), args, { env, timeout: 20000 }, (err, stdout, stderr) => {
      if (err && typeof err.code !== 'number') { reject(new Error('the CLI gave no exit code: ' + (stderr || err.signal))); return; }
      resolve({ code: err ? err.code : 0, out: (stdout || '') + (stderr || '') });
    });
    child.stdin.end(input);
  });
}

const SAID = /Nothing was posted: kosmos post needs a project id, then the message\./;
const HINT = /Text on stdin \(a pipe, a < file or a heredoc\) is read only with --stdin: kosmos post --stdin <project-id>/;   // kosmos#11139's words

function macShell(line) {
  const env = { ...process.env, KOSMOS_HOME: MAC_HOME, KOSMOS_PORT: String(server.address().port), TMUX_PANE: '', KOSMOS_NO_LEGACY_MIGRATION: '1', KOSMOS_AGENT_TOKEN: '' };
  return new Promise((resolve, reject) => {
    execFile('/bin/sh', ['-c', line, path.join(__dirname, 'install', 'kosmos')], { env, timeout: 20000 }, (err, stdout, stderr) => {
      if (err && typeof err.code !== 'number') { reject(new Error('no exit code: ' + (stderr || err.signal))); return; }
      resolve({ code: err ? err.code : 0, out: (stdout || '') + (stderr || '') });
    });
  });
}

test('5. Mac: post with no message says nothing was posted and how a piped message is given, piped or not', { skip: SKIP_POSIX_SHELL }, async () => {
  // Review 2: no probe of stdin, because an agent's shell hands over an open, empty socket. So every no-message case
  // says the same three true lines: a message piped without --stdin, a forgotten project id with an open empty pipe
  // (the agent's shell), with </dev/null (launchd, a script), and no project at all.
  const cases = [
    ['piped without --stdin', () => macPiped(['post', projectId], 'the message, piped')],
    ['forgotten project, open empty pipe', () => macShell('sleep 1 | "$0" post "Mona -> Angel: the fix is in"')],
    ['forgotten project, /dev/null', () => macShell('"$0" post "Mona -> Angel: the fix is in" < /dev/null')],
    ['no project at all', () => macPiped(['post'], 'x')],
    ['--stdin and no project', () => macPiped(['post', '--stdin'], 'x')],
  ];
  for (const [name, go] of cases) {
    const r = await go();
    assert.equal(r.code, 2, name + ': ' + r.out);
    assert.match(r.out, SAID, name);
    assert.match(r.out, /Usage: kosmos post/, name);
    assert.match(r.out, HINT, name);
    assert.doesNotMatch(r.out, /Angel/, name + ': the caller\'s words were put into a line');
  }
});

test('5. Windows: post with no message says nothing was posted and how; in PowerShell, the here-string', async () => {
  for (const argv of [['post', projectId], ['post', 'Mona -> Angel: the fix is in'], ['post'], ['post', '--stdin']]) {
    const r = await win(argv);
    assert.equal(r.code, 2, argv.join(' ') + ': ' + r.out + r.err);
    assert.match(r.err, SAID, argv.join(' '));
    assert.match(r.err, /Usage: kosmos post/, argv.join(' '));
    assert.match(r.err, HINT, argv.join(' '));
    assert.doesNotMatch(r.err, /Angel/, argv.join(' '));
  }
  // PowerShell: the launcher hands the words over in an argv file and marks a pipeline (as cli.task-pieces-9521).
  const argvFile = path.join(SANDBOX, 'argv-9734.json');
  fs.writeFileSync(argvFile, JSON.stringify(['post', projectId]));
  const ps = await win([cli.ARGV_FILE_FLAG, argvFile, '--kosmos-ps-pipeline']);
  assert.equal(ps.code, 2, ps.out + ps.err);
  assert.match(ps.err, SAID);
  assert.match(ps.err, /in PowerShell does not reach kosmos/);
  assert.match(ps.err, /single-quoted here-string/);
  assert.doesNotMatch(ps.err, HINT);
});

test('3b. a flag where the project goes is left to the checks before (no "--state --state" advice)', { skip: SKIP_POSIX_SHELL }, async () => {
  const m = await mac(['task', 'list', '--state', 'open']);
  assert.doesNotMatch(m.out, /kosmos task list --state --state/);
  const w = await win(['task', 'list', '--state', 'open']);
  assert.doesNotMatch(w.out + w.err, /kosmos task list --state --state/);
});
