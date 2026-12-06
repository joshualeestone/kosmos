'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * #10275: while the board restarts itself for an update nothing listens on its port, and every verb that needs it said
 * "Kosmos is not running ... Start it with: kosmos start", which invites a restart in the middle of the update. The CLI
 * now looks for the two marks an update leaves while it runs (logs/install.started under 30 minutes old, and a live
 * installer's pause on the board) and, if either is there, waits for the board as it waits for a busy one, then says
 * "updating itself ... do not restart it" if the board is still not back.
 * These arms drive the REAL install/kosmos against a closed port, each with its own KOSMOS_HOME:
 *   - an update in flight, board never back: the updating words after the wait, never the start advice;
 *   - CONTROL: the same with a stale start stamp (31 minutes): "not running" and the start advice, as before;
 *   - an update in flight and the board back during the wait: the post goes through;
 *   - a live installer's pause (no start stamp): the updating words too.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { scaleBudget } = require('./test-support/eventually');

const CLI = path.join(__dirname, 'install', 'kosmos');
const SKIP_POSIX_SHELL = require('./test-support/skip-on-win32').skipOnWin32('it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do');
const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-10275-'));
test.after(() => fs.rmSync(ROOT, { recursive: true, force: true }));
const START_ADVICE = /Start it with|kosmos start|kosmos restart/;
const UPDATING = /Kosmos is updating itself, so nothing can be posted\. Try again in a minute; do not restart it\./;

function runCli(args, env, timeout = 60000) {
  const t0 = Date.now();
  return new Promise((resolve, reject) => {
    execFile(CLI, args, { env, timeout: scaleBudget(timeout) }, (err, stdout, stderr) => {
      if (err && typeof err.code !== 'number') { reject(new Error('the CLI gave no exit code (' + (err.signal || err.code) + ')\n' + (stderr || ''))); return; }
      resolve({ code: err ? err.code : 0, stdout: stdout || '', stderr: stderr || '', ms: Date.now() - t0 });
    });
  });
}
async function closedPort() {
  const s = net.createServer();
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  const p = s.address().port;
  await new Promise((r) => s.close(r));
  return p;
}
let n = 0;
function home({ started, pauseBy } = {}) {   // a throwaway KOSMOS_HOME with the update marks asked for
  const h = path.join(ROOT, 'home-' + (++n));
  fs.mkdirSync(path.join(h, 'logs'), { recursive: true });
  if (started !== undefined) {
    const f = path.join(h, 'logs', 'install.started');
    fs.writeFileSync(f, String(Math.floor(Date.now() / 1000)) + '\n');
    const at = (Date.now() - started) / 1000;
    fs.utimesSync(f, at, at);
  }
  if (pauseBy !== undefined) {
    fs.writeFileSync(path.join(h, 'board.stopped'), '');
    fs.writeFileSync(path.join(h, 'board.stopped.by-install.' + pauseBy + '.unknown'), '');
  }
  return h;
}
function env(port, kosmosHome, extra = {}) {
  const e = { ...process.env };
  delete e.KOSMOS_AGENT_TOKEN; delete e.KOSMOS_AGENT_SESSION;
  return {
    ...e,
    KOSMOS_PORT: String(port), KOSMOS_NO_LEGACY_MIGRATION: '1', KOSMOS_HOME: kosmosHome,
    AGENT_WORKFORCE_DATA: path.join(ROOT, 'data'), AGENT_WORKFORCE_WORKERS: path.join(ROOT, 'workers'),
    AGENT_WORKFORCE_LAUNCH: path.join(ROOT, 'launch'), AGENT_WORKFORCE_PROJECTS: path.join(ROOT, 'projects'),
    TMUX_PANE: '%42',
    ...extra,
  };
}

test('#10275 an update in flight and the board never back: the updating words after the wait, never the start advice', { skip: SKIP_POSIX_SHELL }, async () => {
  const port = await closedPort();
  const r = await runCli(['post', 'proj', 'hello'], env(port, home({ started: 60 * 1000 }), { KOSMOS_BUSY_WAIT: '4' }));
  assert.notEqual(r.code, 0);
  assert.match(r.stdout, UPDATING, r.stdout + r.stderr);
  assert.match(r.stderr, /Kosmos is updating itself, waiting\.\.\./);
  assert.doesNotMatch(r.stdout + r.stderr, START_ADVICE);
  assert.ok(r.ms >= 3000, `it gave up without waiting for the board (${r.ms} ms against a 4 s wait)`);
});

test('#10275 CONTROL: a start stamp 31 minutes old is not an update in flight: "not running" and the start advice', { skip: SKIP_POSIX_SHELL }, async () => {
  const port = await closedPort();
  const r = await runCli(['post', 'proj', 'hello'], env(port, home({ started: 31 * 60 * 1000 }), { KOSMOS_BUSY_WAIT: '4' }));
  assert.notEqual(r.code, 0);
  assert.match(r.stdout, /Kosmos is not running, so nothing can be posted\. Start it with: kosmos start/);
  assert.doesNotMatch(r.stdout + r.stderr, /updating itself/);
});

test('#10275 an update in flight and the board back during the wait: the post goes through', { skip: SKIP_POSIX_SHELL }, async () => {
  const port = await closedPort();
  const board = http.createServer((req, res) => {
    if (req.url.startsWith('/api/health')) { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"app":"kosmos","ok":true}'); return; }
    if (req.method === 'POST' && req.url.startsWith('/api/post')) {
      req.resume();
      req.on('end', () => { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"delivery":{"state":"placed"}}'); });
      return;
    }
    res.writeHead(200, { 'content-type': 'text/html' }); res.end('<title>Kosmos</title>Agent Workforce');
  });
  const up = setTimeout(() => board.listen(port, '127.0.0.1'), 1500);
  try {
    const r = await runCli(['post', 'proj', 'hello'], env(port, home({ started: 60 * 1000 }), { KOSMOS_BUSY_WAIT: '20' }));
    assert.equal(r.code, 0, r.stdout + r.stderr);
    assert.match(r.stderr, /Kosmos is updating itself, waiting\.\.\./);
    assert.doesNotMatch(r.stdout + r.stderr, /not running|updating itself, so/);
  } finally {
    clearTimeout(up);
    await new Promise((r) => (board.listening ? board.close(r) : r()));
  }
});

test('#10275 a live installer\'s pause on the board (no start stamp) is an update in flight too', { skip: SKIP_POSIX_SHELL }, async () => {
  const port = await closedPort();
  const r = await runCli(['post', 'proj', 'hello'], env(port, home({ pauseBy: process.pid }), { KOSMOS_BUSY_WAIT: '4' }));
  assert.notEqual(r.code, 0);
  assert.match(r.stdout, UPDATING, r.stdout + r.stderr);
  assert.doesNotMatch(r.stdout + r.stderr, START_ADVICE);
});
