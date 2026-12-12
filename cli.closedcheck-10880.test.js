'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#10880 slice 2, through both CLIs against a real board: `kosmos task check` on a closed task reports the check
 * again, says the task stays closed and the earlier report is kept, and the board keeps that earlier report.
 *
 * ⚠️ SANDBOX EVERY ROOT BEFORE ANY REQUIRE (HOME included).
 *
 *   node --test cli.closedcheck-10880.test.js
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');

const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aw-closedcheck-cli-')));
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
const fleet = require('./test-support/fleet');
const sendertoken = require('./engine/sendertoken');
const cli = require('./tools/windows/kosmos-cli');


let base;
let projectId;
test.before(async () => {
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
  const roster = fleet.install(['mona', 'zed'].map((a) => fleet.agent(a, { state: 'idle' }))).agents;
  projectId = projects.create({ name: 'Closed checks' }).id;
  for (const a of ['mona', 'zed']) projects.addAgent(projectId, a, roster);
});
test.after(() => {
  try { server.close(); } catch { /* already down */ }
  fs.rmSync(SANDBOX, { recursive: true, force: true });
});

const stored = (n) => tasks.byNumber(projects.readAll().find((x) => x.id === projectId), n);
const tokenOf = (name) => { const m = sendertoken.mint(name); assert.equal(m.ok, true, m.because); return m.token; };

async function win(argv, { token = null, cwd } = {}) {
  const out = []; const err = [];
  const code = await cli.main(argv, {
    env: {}, url: base, ...(cwd ? { cwd: () => cwd } : {}),
    hook: { resolveUrl: () => base, readBoardToken: () => null, agentToken: () => token },
    out: (s) => out.push(s), err: (s) => err.push(s),
  });
  return { code, out: out.join('\n'), err: err.join('\n') };
}

const MAC_HOME = path.join(SANDBOX, 'kosmos-home');
fs.mkdirSync(path.join(MAC_HOME, 'runtime', 'bin'), { recursive: true });
fs.symlinkSync(process.execPath, path.join(MAC_HOME, 'runtime', 'bin', 'node'));
fs.symlinkSync(path.join(__dirname, 'engine'), path.join(MAC_HOME, 'engine'));
function mac(args, { token = '', cwd } = {}) {
  const env = { ...process.env, KOSMOS_HOME: MAC_HOME, KOSMOS_PORT: String(server.address().port), TMUX_PANE: '', KOSMOS_NO_LEGACY_MIGRATION: '1', KOSMOS_AGENT_TOKEN: token };
  return new Promise((resolve, reject) => {
    execFile(path.join(__dirname, 'install', 'kosmos'), args, { env, timeout: 20000, cwd }, (err, stdout, stderr) => {
      if (err && typeof err.code !== 'number') { reject(new Error('the CLI gave no exit code: ' + (stderr || err.signal))); return; }
      resolve({ code: err ? err.code : 0, out: stdout || '', err: stderr || '' });
    });
  });
}

for (const [which, run, skip] of [['Windows', win, false], ['Mac', mac, process.platform === 'win32' && 'the Mac CLI']]) {
  test('#10880 slice 2 ' + which + ': a check reported again on a closed task is kept, with the one before it', { skip }, async () => {
    const n = tasks.create(projectId, { sentence: which + ' page', who: 'mona' }).number;
    tasks.setDoneWhen(projectId, n, ['the page loads', 'the tests pass']);
    const tok = tokenOf('mona');
    const first = await run(['task', 'check', projectId, String(n), '2', 'unmet', 'two tests fail'], { token: tok });
    assert.equal(first.code, 0, first.out + first.err);
    assert.doesNotMatch(first.out, /stays closed/, 'CONTROL: an open task says nothing about closing');
    tasks.close(projectId, n, { closedBy: 'person' });

    const again = await run(['task', 'check', projectId, String(n), '2', 'met', 'they pass now'], { token: tok });
    assert.equal(again.code, 0, again.out + again.err);
    assert.ok(again.out.includes('Reported check 2 on task ' + n + ' on ' + projectId + ' as met. Task ' + n + ' is closed and stays closed; the earlier report is kept in its history.'), again.out);
    const r = stored(n).doneWhenResults[1];
    assert.deepEqual([r.met, r.how, r.afterClose], [true, 'they pass now', true]);
    assert.deepEqual(r.earlier.map((x) => [x.met, x.how]), [[false, 'two tests fail']]);
    assert.ok(stored(n).closedAt, 'still closed');

    const firstAfter = await run(['task', 'check', projectId, String(n), '1', 'met', 'it loads'], { token: tok });
    assert.equal(firstAfter.code, 0, firstAfter.out + firstAfter.err);
    assert.ok(firstAfter.out.includes('as met. Task ' + n + ' is closed and stays closed. It reads'), firstAfter.out);
    assert.doesNotMatch(firstAfter.out, /kept in its history/, 'a first report after the close keeps nothing');

    const zed = await run(['task', 'check', projectId, String(n), '2', 'unmet', 'not for me'], { token: tokenOf('zed') });
    assert.notEqual(zed.code, 0);
    assert.match(zed.out + zed.err, /only an agent it was given to, or the one whose report this check carries/);
  });
}
