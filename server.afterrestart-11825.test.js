'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#11825 item 1: after a Windows restart the person checked five things by hand. GET /api/board/after-restart
 * answers four of them in one read, and `kosmos after-restart` prints it on both CLIs in the same words; --check adds
 * the fifth (every agent answers), which costs each agent a turn.
 *
 * Runs the REAL server as a child process on this computer (so tasks reads "none on this computer"), and the REAL Mac
 * CLI against it, as server.startcheck-8865; the Windows CLI reads the same answer. The Windows task words are tested
 * in engine/afterrestart-11825.test.js, through win32board's runner seam.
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

function sandbox({ damaged }) {
  const sb = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-afterrestart-11825-'));
  const root = path.join(sb, 'data', store.APP);
  fs.mkdirSync(path.join(root, 'profiles'), { recursive: true });
  fs.mkdirSync(path.join(sb, 'workers'), { recursive: true });
  fs.writeFileSync(path.join(sb, 'panes.txt'), '');
  fs.writeFileSync(path.join(root, 'settings.json'), JSON.stringify({ timezone: 'America/Chicago' }));
  fs.writeFileSync(path.join(root, 'messages.jsonl'), [
    { kind: 'message', id: 'm1', from: 'ana', to: 'bo', text: 'the words of it', at: '2026-12-24T10:00:00.000Z', state: 'placed' },
    { kind: 'message', id: 'm2', from: 'bo', to: 'ana', text: 'maybe', at: '2026-12-24T11:00:00.000Z', state: 'unconfirmed' },
  ].map((r) => JSON.stringify(r)).join('\n') + '\n', { mode: 0o600 });
  /* projects.json, not removed.json: an unreadable removed.json also makes the agents part unknown (register.survey
     refuses then), which is right but would test two things at once. */
  if (damaged) fs.writeFileSync(path.join(root, 'projects.json'), Buffer.alloc(64));   // all NUL, as a crash leaves it, no copy
  return sb;
}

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

function macCli(sb, url, args) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-afterrestart-11825-home-'));
  fs.mkdirSync(path.join(home, 'runtime', 'bin'), { recursive: true });
  fs.mkdirSync(path.join(home, 'app'), { recursive: true });
  fs.symlinkSync(process.execPath, path.join(home, 'runtime', 'bin', 'node'));
  fs.symlinkSync(path.join(REPO, 'engine'), path.join(home, 'app', 'engine'));
  const port = new URL(url).port;
  return new Promise((resolve, reject) => {
    const env = { ...process.env, KOSMOS_HOME: home, AGENT_WORKFORCE_DATA: path.join(sb, 'data'), KOSMOS_PORT: port,
      KOSMOS_AGENT_TOKEN: '', TMUX: '', TMUX_PANE: '' };
    execFile('bash', [path.join(REPO, 'install', 'kosmos'), 'after-restart', ...(args || [])], { env, timeout: 30000 }, (e, stdout, stderr) => {
      fs.rmSync(home, { recursive: true, force: true });
      if (e && typeof e.code !== 'number') { reject(new Error('the CLI gave no exit code (' + (e.signal || e.code) + ')')); return; }
      resolve({ code: e ? e.code : 0, both: `${stdout}${stderr}` });
    });
  });
}

async function windowsCli(answer, args) {
  const out = [];
  const err = [];
  const asked = [];
  const code = await cli.main(['after-restart', ...(args || [])], { env: {}, out: (s) => out.push(s), err: (s) => err.push(s),
    fetch: async (u) => {
      asked.push(String(u));
      if (!/\/api\/board\/after-restart$/.test(String(u))) throw new Error('unexpected request ' + u);
      return new Response(JSON.stringify(answer), { status: 200, headers: { 'content-type': 'application/json' } });
    } });
  return { code, both: out.concat(err).join('\n'), asked };
}

test('kosmos#11825: after a start that found a damaged file, the route and both CLIs say it in the same words, and exit 1', { skip: NO_MAC_CLI }, async () => {
  const sb = sandbox({ damaged: true });
  try {
    const got = await withBoard(sb, async (url) => {
      const res = await fetch(url + '/api/board/after-restart');
      return { status: res.status, body: await res.json(), mac: await macCli(sb, url) };
    });
    assert.equal(got.status, 200);
    const b = got.body;
    assert.equal(typeof b.version, 'string');
    assert.deepEqual(b.tasks, { windows: false });
    assert.deepEqual(b.agents, { known: true, list: [] });
    assert.equal(b.store.ran, true, JSON.stringify(b.store));
    assert.equal(b.store.damaged, 1);
    assert.deepEqual(b.delivered, { known: true, last: { id: 'm1', from: 'ana', to: 'bo', at: '2026-12-24T10:00:00.000Z', kept: false } });
    assert.ok(!JSON.stringify(b).includes('the words of it'), 'a message text reached the answer');

    assert.equal(got.mac.code, 1, got.mac.both);
    assert.match(got.mac.both, /^Kosmos \S+ is running and answered\.$/m);
    assert.match(got.mac.both, /^Scheduled tasks: none on this computer; Kosmos uses them only on Windows\.$/m);
    assert.match(got.mac.both, /found 1 damaged\./);
    assert.match(got.mac.both, /^The last message Kosmos delivered: from ana to bo at 2026-12-24T10:00:00\.000Z\.$/m);
    assert.match(got.mac.both, /^To see that every agent answers, run kosmos after-restart --check/m);
    assert.ok(!got.mac.both.includes(sb), 'a path reached what the agent reads');

    const win = await windowsCli(b);
    assert.equal(win.code, 1, win.both);
    assert.equal(win.both, got.mac.both.trim(), 'the two CLIs do not print the same words');
  } finally {
    fs.rmSync(sb, { recursive: true, force: true });
  }
});

test('kosmos#11825: CONTROL, after a clean start both CLIs exit 0', { skip: NO_MAC_CLI }, async () => {
  const sb = sandbox({ damaged: false });
  try {
    const got = await withBoard(sb, async (url) => {
      const res = await fetch(url + '/api/board/after-restart');
      return { body: await res.json(), mac: await macCli(sb, url) };
    });
    assert.equal(got.body.store.damaged, 0, JSON.stringify(got.body.store));
    assert.equal(got.mac.code, 0, got.mac.both);
    assert.match(got.mac.both, /: none is damaged\./);
    const win = await windowsCli(got.body);
    assert.equal(win.code, 0, win.both);
    assert.equal(win.both, got.mac.both.trim());
  } finally {
    fs.rmSync(sb, { recursive: true, force: true });
  }
});

test('kosmos#11825: a malformed call is refused before anything is read, on both CLIs', { skip: NO_MAC_CLI }, async () => {
  for (const args of [['extra'], ['--check', 'extra'], ['--check', '--wait'], ['--check', '--wait=']]) {
    const win = await windowsCli({}, args);
    assert.equal(win.code, 2, args.join(' ') + ': ' + win.both);
    assert.deepEqual(win.asked, [], args.join(' ') + ' read the board');
    assert.match(win.both, /^Usage: kosmos after-restart /);
    const mac = await macCli(fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-afterrestart-11825-nb-')), 'http://127.0.0.1:9', args);
    assert.equal(mac.code, 2, args.join(' ') + ': ' + mac.both);
    assert.match(mac.both, /^\s*Usage: kosmos after-restart /);
  }
  // CONTROL: --help prints the usage and exits 0 without a board
  const help = await windowsCli({}, ['--help']);
  assert.equal(help.code, 0);
  assert.deepEqual(help.asked, []);
});
