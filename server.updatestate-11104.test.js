'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#11104: GET /api/update/state and `kosmos update --status` on both CLIs. An agent verifying an update or a
 * rollback read the Windows update helper's journal by hand for this (feedback collector, 2026-12-14).
 *
 * Runs the REAL server as a child process, as server.startcheck-8865 does, and the REAL Mac CLI against it; the
 * Windows CLI's verb reads the same answer and must print the same words. This board runs from its source folder, so
 * its honest answer is "updates from git": the per-shape words are engine/updatestate-11104.test.js's.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, execFile } = require('node:child_process');
const store = require('./engine/store');
const { stopBoard } = require('./test-support/board-child');
const cli = require('./tools/windows/kosmos-cli');

const REPO = __dirname;
const NO_MAC_CLI = process.platform === 'win32' ? 'the Mac CLI is a bash script' : false;

function sandbox() {
  const sb = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-updatestate-11104-'));
  fs.mkdirSync(path.join(sb, 'data', store.APP, 'profiles'), { recursive: true });
  fs.mkdirSync(path.join(sb, 'workers'), { recursive: true });
  fs.writeFileSync(path.join(sb, 'panes.txt'), '');
  return sb;
}

/* Boot the board, then run `ask(url)` while it is up. */
async function withBoard(sb, ask) {
  const child = spawn(process.execPath, [path.join(REPO, 'server.js')], {
    env: {
      ...process.env,
      PORT: '0',
      AGENT_WORKFORCE_DATA: path.join(sb, 'data'),
      AGENT_WORKFORCE_WORKERS: path.join(sb, 'workers'),
      AGENT_WORKFORCE_LAUNCH: path.join(sb, 'launch'),
      AGENT_WORKFORCE_PROJECTS: path.join(sb, 'projects'),
      AGENT_WORKFORCE_TMUX_BIN: path.join(REPO, 'test-support', 'fake-tmux.sh'),
      AGENT_WORKFORCE_FAKE_PANES: path.join(sb, 'panes.txt'),
      AGENT_WORKFORCE_DRY_RUN: '1',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  let err = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { err += d; });
  try {
    const url = await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('the board did not start in 60 s:\n' + out + '\n' + err)), 60000);
      const look = () => {
        const m = /Kosmos on (http:\/\/[^\s]+)/.exec(out);
        if (m) { clearTimeout(t); resolve(m[1].replace(/\/$/, '')); }
      };
      child.stdout.on('data', look);
      child.on('exit', () => { clearTimeout(t); reject(new Error('the board exited before it started:\n' + out + '\n' + err)); });
    });
    return await ask(url);
  } finally {
    await stopBoard(child);
  }
}

/* The Mac CLI, with this checkout's engine, against the board at `url`. */
function macCli(sb, url, args) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-updatestate-11104-home-'));
  fs.mkdirSync(path.join(home, 'runtime', 'bin'), { recursive: true });
  fs.mkdirSync(path.join(home, 'app'), { recursive: true });
  fs.symlinkSync(process.execPath, path.join(home, 'runtime', 'bin', 'node'));
  fs.symlinkSync(path.join(REPO, 'engine'), path.join(home, 'app', 'engine'));
  const port = url ? new URL(url).port : '1';
  return new Promise((resolve, reject) => {
    const env = { ...process.env, KOSMOS_HOME: home, AGENT_WORKFORCE_DATA: path.join(sb, 'data'), KOSMOS_PORT: port,
      KOSMOS_AGENT_TOKEN: '', TMUX: '', TMUX_PANE: '' };
    execFile('bash', [path.join(REPO, 'install', 'kosmos'), 'update', ...args], { env, timeout: 30000 }, (e, stdout, stderr) => {
      fs.rmSync(home, { recursive: true, force: true });
      if (e && typeof e.code !== 'number') { reject(new Error('the CLI gave no exit code (' + (e.signal || e.code) + ')')); return; }
      resolve({ code: e ? e.code : 0, stdout, both: `${stdout}${stderr}` });
    });
  });
}

/* The Windows CLI's verb, given the board's own answer. */
async function windowsCli(args, answer) {
  const out = [];
  const err = [];
  const asked = [];
  const code = await cli.main(['update', ...args], { env: {}, out: (s) => out.push(s), err: (s) => err.push(s),
    fetch: async (u, o) => {
      asked.push(((o && o.method) || 'GET') + ' ' + new URL(String(u)).pathname);
      return new Response(JSON.stringify(answer), { status: 200, headers: { 'content-type': 'application/json' } });
    } });
  return { code, both: out.concat(err).join('\n'), asked };
}

test('kosmos#11104: the route answers the update state, and both CLIs print the same words from it', { skip: NO_MAC_CLI }, async () => {
  const sb = sandbox();
  try {
    const got = await withBoard(sb, async (url) => {
      const res = await fetch(url + '/api/update/state');
      return { status: res.status, body: await res.json(), mac: await macCli(sb, url, ['--status']), json: await macCli(sb, url, ['--status', '--json']) };
    });
    assert.equal(got.status, 200);
    const b = got.body;
    assert.deepEqual(Object.keys(b).sort(), ['attempt', 'channel', 'installed', 'journal', 'look', 'manual', 'newer', 'offer', 'phase', 'platform', 'rollback', 'rolledBackHere', 'running'].sort());
    assert.equal(b.running, require('./package.json').version);
    assert.equal(b.platform, process.platform);
    assert.equal(b.installed, false, 'a test board runs from its source folder');

    assert.equal(got.mac.code, 0, got.mac.both);
    assert.match(got.mac.stdout, new RegExp('^Kosmos ' + b.running.replace(/\./g, '\\.') + ' is running'));
    assert.match(got.mac.stdout, /^This Kosmos is not an install that updates itself, so it offers no update here\.$/m);
    assert.ok(!got.mac.both.includes(sb), 'a path reached what the agent reads');

    assert.equal(got.json.code, 0, got.json.both);
    assert.deepEqual(JSON.parse(got.json.stdout), b, '--json is the board\'s answer as it came');

    const win = await windowsCli(['--status'], b);
    assert.equal(win.code, 0, win.both);
    assert.equal(win.both, got.mac.stdout.trim(), 'the two CLIs do not print the same words');
    assert.deepEqual(win.asked, ['GET /api/update/state'], 'the Windows verb only reads');
  } finally {
    fs.rmSync(sb, { recursive: true, force: true });
  }
});

test('kosmos#11104: a wrong word is the Mac CLI\'s usage (exit 2)', { skip: NO_MAC_CLI }, async () => {
  const sb = sandbox();
  try {
    for (const args of [['--status', '--bogus'], ['--status', '--json', 'x']]) {
      const mac = await macCli(sb, null, args);
      assert.equal(mac.code, 2, args.join(' ') + ': ' + mac.both);
      assert.match(mac.both, /Usage: kosmos update --status \[--json\]/);
    }
    // The bare command's usage names both forms, and still begins with --if-newer (cli.update-ifnewer-4382 pins that).
    const bare = await macCli(sb, null, []);
    assert.equal(bare.code, 2);
    assert.match(bare.both, /^\s*Usage: kosmos update --if-newer/);   // `say` indents its lines
    assert.match(bare.both, /kosmos update --status \[--json\]/);
  } finally {
    fs.rmSync(sb, { recursive: true, force: true });
  }
});

test('kosmos#11104: CONTROL, with no board running the Mac CLI says so and exits 1, never printing a state', { skip: NO_MAC_CLI }, async () => {
  const sb = sandbox();
  try {
    const mac = await macCli(sb, 'http://127.0.0.1:1', ['--status']);
    assert.equal(mac.code, 1, mac.both);
    assert.doesNotMatch(mac.both, /is running|Nothing newer|no record of a failed or unfinished/);
  } finally {
    fs.rmSync(sb, { recursive: true, force: true });
  }
});

/* The Windows verb on its own, so it runs on a Windows runner too (the tests above need the Mac CLI, a bash script). */
test('kosmos#11104: the Windows verb prints the words for the board\'s answer, --json gives it as it came, and a wrong word is the usage', async () => {
  const { build } = require('./engine/updatestate');
  const { renderLines } = require('./engine/updatestatewords');
  const answer = build({ RUNNING: '0.8.60', updateChannel: () => 'prod', installedRoot: () => 'C:\\Kosmos',
    lastLook: () => ({ looked: true, reached: true, readable: true, at: Date.UTC(2026, 11, 14) }),
    available: () => null, installOffer: () => null, manualOffer: () => null, rollbackOffer: () => ({ version: '0.8.59' }), rolledBackTo: () => true,
    updatePhase: () => null, lastAttempt: () => null,
    windowsJournalRead: () => ({ state: 'finished', outcome: 'updated', because: null, rollback: true }) }, 'win32');
  const win = await windowsCli(['--status'], answer);
  assert.equal(win.code, 0, win.both);
  assert.equal(win.both, renderLines(answer).join('\n'));
  assert.match(win.both, /The Roll back button would return to Kosmos 0\.8\.59/);
  assert.match(win.both, /This version is where a rollback landed\./);
  assert.deepEqual(win.asked, ['GET /api/update/state'], 'the Windows verb only reads');
  const json = await windowsCli(['--status', '--json'], answer);
  assert.equal(json.code, 0, json.both);
  assert.deepEqual(JSON.parse(json.both), answer);
  for (const args of [[], ['--if-newer'], ['--status', '--bogus'], ['--status', '--json', 'x']]) {
    const bad = await windowsCli(args, {});
    assert.equal(bad.code, 2, args.join(' ') + ': ' + bad.both);
    assert.match(bad.both, /Usage: kosmos update --status \[--json\]/);
    assert.deepEqual(bad.asked, [], 'a usage error asks the board nothing');
  }
  for (const h of ['-h', '--help']) {   // asking for help is not an error, as on the Mac
    const help = await windowsCli(['--status', h], {});
    assert.equal(help.code, 0, h + ': ' + help.both);
    assert.match(help.both, /Usage: kosmos update --status \[--json\]/);
    assert.deepEqual(help.asked, []);
  }
});
