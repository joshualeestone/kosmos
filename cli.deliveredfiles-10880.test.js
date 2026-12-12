'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#10880, through both CLIs against a real board: `kosmos task built --file` on a closed task says the file was
 * recorded as delivered and the task stays closed (never "Marked ... built"), and `kosmos task files` then checks the
 * closed task's file, its line marked (closed). Both CLIs print the same lines.
 *
 * ⚠️ SANDBOX EVERY ROOT BEFORE ANY REQUIRE (HOME included).
 *
 *   node --test cli.deliveredfiles-10880.test.js
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFile } = require('node:child_process');

const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aw-deliveredfiles-cli-')));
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

const sha = (text) => 'sha256:' + crypto.createHash('sha256').update(text).digest('hex');
const OUT = path.join(SANDBOX, 'out');
fs.mkdirSync(OUT, { recursive: true });

let base;
let projectId;
test.before(async () => {
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
  const roster = fleet.install(['mona', 'zed'].map((a) => fleet.agent(a, { state: 'idle' }))).agents;
  projectId = projects.create({ name: 'Closed files' }).id;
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
    // kosmos#10915: the drive's kind from the seam, not one PowerShell call that a busy runner can fail (its rules: 8227's test).
    driveInfo: () => ({ kind: 'local', share: null }),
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
  test('#10880 ' + which + ': a file mark on a closed task is recorded and said so; task files checks it as closed', { skip }, async () => {
    const n = tasks.create(projectId, { sentence: which + ' report', who: 'mona' }).number;
    const name = which.toLowerCase() + '-report.txt';
    const file = path.join(OUT, name);
    fs.writeFileSync(file, 'version one');
    const tok = tokenOf('mona');
    const first = await run(['task', 'built', projectId, String(n), 'first cut', '--file', name], { token: tok, cwd: OUT });
    assert.equal(first.code, 0, first.out + first.err);
    tasks.close(projectId, n, { closedBy: 'person' });

    fs.writeFileSync(file, 'version two');
    const again = await run(['task', 'built', projectId, String(n), 'fixed after it closed', '--file', name], { token: tok, cwd: OUT });
    assert.equal(again.code, 0, again.out + again.err);
    assert.match(again.out, new RegExp('Task ' + n + ' is closed, so it stays closed and is not marked built\\. Recorded as delivered: ' + name.replace(/\./g, '\\.')));
    assert.doesNotMatch(again.out, /Marked task/);
    // Review 3: the per-file lines are said here too (the path-not-sent line shares them; this file's path was sent).
    assert.ok(again.out.includes('Fingerprint sent: ' + sha('version two') + ' for ' + name), again.out);
    assert.doesNotMatch(again.out, /was not sent/);
    assert.deepEqual(stored(n).deliveredFiles.map((e) => e.fingerprint), [sha('version one'), sha('version two')]);
    assert.ok(stored(n).closedAt);

    const files = await run(['task', 'files', projectId], { token: tok });
    assert.equal(files.code, 0, files.err);
    assert.ok(files.out.includes('#' + n + '  ' + which + ' report  (closed)\n    matches  ' + file), files.out);
    fs.writeFileSync(file, 'version three');
    const later = await run(['task', 'files', projectId], { token: tok });
    assert.ok(later.out.includes('#' + n + '  ' + which + ' report  (closed)\n    CHANGED since it was marked  ' + file), later.out);
  });
}

test('#10880: both CLIs print task files the same way', { skip: process.platform === 'win32' && 'the Mac CLI' }, async () => {
  const tok = tokenOf('mona');
  const m = await mac(['task', 'files', projectId], { token: tok });
  const w = await win(['task', 'files', projectId], { token: tok });
  assert.equal(m.code, 0, m.err);
  assert.deepEqual(m.out.trimEnd().split('\n'), w.out.split('\n'));
});
