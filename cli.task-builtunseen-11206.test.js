'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#11206: both CLIs against a real board on a sandbox: `kosmos task close --no-longer-needed`, and the plain
 * list's "not seen by the person".
 *
 * ⚠️ SANDBOX EVERY ROOT BEFORE ANY REQUIRE (HOME included).
 *
 *   node --test cli.task-builtunseen-11206.test.js
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-task11206-cli-'));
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
const SKIP_POSIX_SHELL = require('./test-support/skip-on-win32').skipOnWin32('it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do');

let base;
let pid;
test.before(async () => {
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
  pid = projects.create({ name: 'Wakes' }).id;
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
const wakeLine = (out) => out.split('\n').find((l) => l.startsWith('Wake: ')) || '';

/* ---- 1. task show prints an active wake ---- */

const post = async (n, body) => { const r = await fetch(`${base}/api/project/${pid}/task/${n}/close`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, json: await r.json() }; };
const builtTask = (sentence) => { const n = newTask(sentence); tasks.setBuilt(pid, n, { by: 'mara', note: 'ready' }); return n; };
const lineOf = (out, words) => out.split('\n').find((l) => l.includes(words)) || '';

async function both(run, label) {
  const n = builtTask(label + ' venue list');
  const list = await run(['task', 'list', pid]);
  assert.match(lineOf(list.out, label + ' venue list'), /\[built since .*, not seen by the person\]/, list.out);
  require('./engine/taskseen').markSeen(pid, n, new Date(Date.now() + 1000));
  assert.doesNotMatch(lineOf((await run(['task', 'list', pid])).out, label + ' venue list'), /not seen/, 'said of a task the person opened');

  const closed = await run(['task', 'close', pid, String(n), '--no-longer-needed']);
  assert.equal(closed.code, 0, closed.out + closed.err);
  assert.match(closed.out, new RegExp('Closed task ' + n + ' on ' + pid + ' as delivered and no longer needed\\.'));
  assert.match((await run(['task', 'show', pid, String(n)])).out, /done, delivered and no longer needed/);

  const two = [builtTask(label + ' one'), builtTask(label + ' two')];
  const many = await run(['task', 'close', pid, ...two.map(String), '--no-longer-needed']);
  assert.equal(many.code, 0, many.out + many.err);
  for (const k of two) assert.equal(tasks.byNumber(projects.readAll().find((p) => p.id === pid), k).closedNoLongerNeeded, true);

  const never = newTask(label + ' never started');
  const refused = await run(['task', 'close', pid, String(never), '--no-longer-needed']);
  assert.equal(refused.code, 1);
  assert.match(refused.out + refused.err, /nothing on task \d+ says its work was done/);
  for (const other of [['--not-run'], ['--with-built'], ['--replaced-by', '1']]) {
    const r = await run(['task', 'close', pid, String(never), ...other, '--no-longer-needed']);
    assert.equal(r.code, 2, other[0]);
    assert.match(r.out + (r.err || ''), /--no-longer-needed does not go with/);
  }
}
test('#11206: the Mac and Linux command', { skip: SKIP_POSIX_SHELL }, () => both(mac, 'Mac'));
test('#11206: the Windows command', () => both(win, 'Windows'));

test('#11206: the board takes noLongerNeeded alone, and true or false only', async () => {
  const n = builtTask('Board rules');
  for (const body of [{ noLongerNeeded: 'yes' }, { noLongerNeeded: true, notRun: true }, { noLongerNeeded: true, withBuilt: true }, { noLongerNeeded: true, replacedBy: 1 }]) {
    const r = await post(n, body);
    assert.equal(r.status, 400, JSON.stringify(body));
    assert.match(r.json.error, /so the task was not closed/);
  }
  const ok = await post(n, { noLongerNeeded: true });
  assert.equal(ok.status, 200);
  assert.equal(ok.json.task.closedNoLongerNeeded, true);
});

test('#11206: only a built row of the plain list carries when the person last looked', async () => {
  const b = builtTask('Row built'); const o = newTask('Row open');
  const rows = async (q) => (await (await fetch(`${base}/api/tasks?project=${encodeURIComponent(pid)}${q}`)).json()).tasks;
  const plain = await rows('&order=state');
  assert.equal(plain.find((t) => t.number === b).seenByPerson, null);
  assert.ok(!('seenByPerson' in plain.find((t) => t.number === o)));
  assert.ok(!('seenByPerson' in (await rows('')).find((t) => t.number === b)), 'the page\'s own read pays for no seen files');
});
