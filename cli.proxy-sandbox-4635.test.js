'use strict';
/**
 * #4635 / #4636 (#4580 items 6 and 10): a shell that cannot see the board the ordinary way must not be told it is
 * down, and must never kill it.
 *
 *   - A PROXIED shell (lowercase http_proxy or ALL_PROXY): curl sent even 127.0.0.1 through the proxy, so `status`
 *     said "not running. Start it with: kosmos start" to a running board, and `start` found our own board on the
 *     port with lsof, called it stale and KILLED it (as a person and as an agent). Every request now passes
 *     --noproxy, so a proxied shell sees the board as it is.
 *   - A SANDBOXED shell that may not connect even to 127.0.0.1: nothing can reach the board from there, so the CLI
 *     says what is true, "running, but this shell cannot connect to it", status exits 5, and start changes nothing.
 *   - A truly HUNG board (accepts the connection, never answers) is still recovered by the watchdog's start
 *     (KOSMOS_RECLAIM_BUSY=1), with or without a proxy: a hang is a timeout, not a refused connect.
 *   - CONTROL: the same CLI with --noproxy stripped out kills the board in the proxied start arm, so that arm can
 *     tell the fix from the bug.
 * These drive the REAL install/kosmos against stub boards in their own processes, at a path that reads as a Kosmos
 * server (".../kosmos.../server.js"), with a throwaway KOSMOS_HOME, store roots and port. AGENT_WORKFORCE_LAUNCH is
 * set, so a start never goes through launchd.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile, spawn } = require('node:child_process');

const CLI = path.join(__dirname, 'install', 'kosmos');
const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-4635-'));
test.after(() => fs.rmSync(ROOT, { recursive: true, force: true }));
const STUB = path.join(ROOT, 'server.js');
fs.writeFileSync(STUB, `'use strict';
const http = require('node:http');
const hang = process.argv[2] === 'hang';
http.createServer((req, res) => {
  if (hang) return;   // takes the connection, never answers
  if (req.url.startsWith('/api/health')) { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"app":"kosmos","ok":true}'); return; }
  if (req.method === 'POST' && req.url.startsWith('/api/post')) {
    req.resume();
    req.on('end', () => { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"delivery":{"state":"placed"}}'); });
    return;
  }
  res.writeHead(200, { 'content-type': 'text/html' }); res.end('<title>Kosmos</title>Agent Workforce');
}).listen(0, '127.0.0.1', function () { process.stdout.write(this.address().port + '\\n'); });
`);
/* Two copies for the controls. NOPROXY_ONLY: the proxy bypass taken out, the second guard (a refused connect
   while something listens is "unreachable", never stale) kept. UNFIXED: both taken out, which is main before #4635. */
const SRC = fs.readFileSync(CLI, 'utf8');
const GUARD = 'if port_has_listener; then HEALTH_STATE=unreachable; else HEALTH_STATE=down; fi';
if (!SRC.includes(GUARD) || !SRC.includes("--noproxy '*' ")) throw new Error('install/kosmos no longer has the two #4635 fixes these controls take out');
const NOPROXY_ONLY = path.join(ROOT, 'kosmos-noproxy-removed');
fs.writeFileSync(NOPROXY_ONLY, SRC.split("--noproxy '*' ").join(''), { mode: 0o755 });
const UNFIXED = path.join(ROOT, 'kosmos-unfixed');
fs.writeFileSync(UNFIXED, SRC.split("--noproxy '*' ").join('').replace(GUARD, 'HEALTH_STATE=down'), { mode: 0o755 });

const DEAD_PROXY = 'http://127.0.0.1:9';   // nothing listens on the discard port
const SANDBOX = '(version 1)(allow default)(deny network-outbound)';
const HAVE_SANDBOX = fs.existsSync('/usr/bin/sandbox-exec');

function env(port, extra = {}) {
  const e = { ...process.env };
  for (const k of ['KOSMOS_AGENT_TOKEN', 'KOSMOS_AGENT_SESSION', 'TMUX_PANE', 'KOSMOS_RECLAIM_BUSY', 'http_proxy', 'HTTP_PROXY',
    'https_proxy', 'HTTPS_PROXY', 'ALL_PROXY', 'all_proxy', 'NO_PROXY', 'no_proxy']) delete e[k];
  const home = fs.mkdtempSync(path.join(ROOT, 'home-'));
  return { ...e, KOSMOS_PORT: String(port), KOSMOS_NO_LEGACY_MIGRATION: '1', KOSMOS_HOME: home,
    AGENT_WORKFORCE_DATA: path.join(home, 'data'), AGENT_WORKFORCE_WORKERS: path.join(home, 'workers'),
    AGENT_WORKFORCE_LAUNCH: path.join(home, 'launch'), AGENT_WORKFORCE_PROJECTS: path.join(home, 'projects'),
    KOSMOS_BUSY_WAIT: '4', ...extra };
}
function run(cli, args, e, sandboxed) {
  const [file, argv] = sandboxed ? ['/usr/bin/sandbox-exec', ['-p', SANDBOX, cli, ...args]] : [cli, args];
  return new Promise((resolve, reject) => execFile(file, argv, { env: e, timeout: 60000 }, (err, so, se) => {
    if (err && typeof err.code !== 'number') { reject(new Error('the CLI gave no exit code (' + (err.signal || err.code) + ') ' + se)); return; }
    resolve({ code: err ? err.code : 0, out: (so + se).replace(/\s+/g, ' ').trim() });
  }));
}
/** A stub board in its own process; fn(port) runs while it is up. Returns fn's result and whether the board died. */
async function withBoard(mode, fn) {
  const child = spawn(process.execPath, [STUB, mode], { stdio: ['ignore', 'pipe', 'ignore'] });
  let died = false;
  child.on('exit', () => { died = true; });
  try {
    const port = await new Promise((resolve, reject) => {
      child.stdout.once('data', (d) => resolve(Number(String(d).trim())));
      child.once('exit', (c) => reject(new Error('the stub board exited before listening: ' + c)));
    });
    const r = await fn(port);
    await new Promise((ok) => setTimeout(ok, 300));   // a kill lands before we look
    return { ...r, died };
  } finally { if (!died) child.kill('SIGKILL'); }
}
const START_ADVICE = /Start it with|kosmos start|kosmos restart/;

test('a proxied shell: status says running, post posts (controls: no proxy, and NO_PROXY=127.0.0.1)', async () => {
  for (const extra of [{}, { http_proxy: DEAD_PROXY }, { ALL_PROXY: DEAD_PROXY }, { http_proxy: DEAD_PROXY, NO_PROXY: '127.0.0.1' }]) {
    const s = await withBoard('ok', (p) => run(CLI, ['status'], env(p, extra)));
    assert.equal(s.code, 0, JSON.stringify(extra) + ': ' + s.out);
    assert.match(s.out, /Kosmos is running at/);
    assert.doesNotMatch(s.out, START_ADVICE);
  }
  const post = await withBoard('ok', (p) => run(CLI, ['post', 'proj', 'hello'], env(p, { http_proxy: DEAD_PROXY, TMUX_PANE: '%42' })));
  assert.equal(post.code, 0, post.out);
  assert.match(post.out, /Posted to proj/);
});

test('a proxied shell: start leaves a healthy board alive, as a person and as an agent', async () => {
  for (const extra of [{}, { KOSMOS_AGENT_SESSION: 'test-agent' }]) {
    const r = await withBoard('ok', (p) => run(CLI, ['start'], env(p, { http_proxy: DEAD_PROXY, ...extra })));
    assert.equal(r.died, false, 'the board was killed: ' + r.out);
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /already running/);
    assert.doesNotMatch(r.out, /stale|Reclaiming/);
  }
});

test('CONTROL: without both fixes, the proxied start kills the healthy board (the #4635 bug)', async () => {
  const r = await withBoard('ok', (p) => run(UNFIXED, ['start'], env(p, { http_proxy: DEAD_PROXY })));
  assert.equal(r.died, true, 'the unfixed CLI did not kill the board, so the arm above proves nothing: ' + r.out);
  assert.match(r.out, /stale Kosmos/);
});

test('the second guard alone: with the proxy bypass removed, a proxied start still leaves the board alive', async () => {
  const r = await withBoard('ok', (p) => run(NOPROXY_ONLY, ['start'], env(p, { http_proxy: DEAD_PROXY })));
  assert.equal(r.died, false, 'the board was killed: ' + r.out);
  assert.match(r.out, /this shell cannot connect to it/);
});

test('a truly HUNG board is still reclaimed by the watchdog start, with or without a proxy', async () => {
  for (const extra of [{}, { http_proxy: DEAD_PROXY }]) {
    const r = await withBoard('hang', (p) => run(CLI, ['start'], env(p, { KOSMOS_RECLAIM_BUSY: '1', ...extra })));
    assert.equal(r.died, true, JSON.stringify(extra) + ': a hung board was not recovered: ' + r.out);
    assert.match(r.out, /stale Kosmos/);
  }
});

test('a person\'s start on a hung board still says busy and leaves it alone (the #4466 rule, unchanged)', async () => {
  const r = await withBoard('hang', (p) => run(CLI, ['start'], env(p)));
  assert.equal(r.died, false, r.out);
  assert.match(r.out, /busy/);
});

test('a sandboxed shell: status exits 5 and says running but unreachable; start changes nothing', { skip: !HAVE_SANDBOX && 'no sandbox-exec on this computer' }, async () => {
  const s = await withBoard('ok', (p) => run(CLI, ['status'], env(p), true));
  assert.equal(s.code, 5, s.out);
  assert.match(s.out, /Kosmos is running at .*this shell cannot connect to it/);
  assert.doesNotMatch(s.out, START_ADVICE);
  for (const extra of [{}, { KOSMOS_AGENT_SESSION: 'test-agent' }]) {
    const r = await withBoard('ok', (p) => run(CLI, ['start'], env(p, extra), true));
    assert.equal(r.died, false, r.out);
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /this shell cannot connect to it/);
    assert.doesNotMatch(r.out, /another app|stale/i);
  }
  const post = await withBoard('ok', (p) => run(CLI, ['post', 'proj', 'hello'], env(p, { TMUX_PANE: '%42' }), true));
  assert.notEqual(post.code, 0, post.out);
  assert.match(post.out, /this shell cannot connect to it \(.*\), so nothing can be posted/);
  assert.doesNotMatch(post.out, START_ADVICE);
});

test('CONTROL: outside the sandbox, a stopped board is still "not running" at once, with the start advice', async () => {
  const s = await run(CLI, ['status'], env(1));   // port 1: nothing listens
  assert.equal(s.code, 1, s.out);
  assert.match(s.out, /Kosmos is not running\. Start it with: kosmos start/);
});
