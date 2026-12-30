'use strict';
/**
 * kosmos#11913: `kosmos agent restart "<name>"` says what the agent has running now before its confirm (the restart
 * lookup's `running`, engine/restartrunning.js), and --yes refuses while anything is running unless --force is also
 * given. Both CLIs against a stub board, as cli.agent-restart-name-9818.test.js runs them. Every refusal has a control
 * showing the same stub records a POST.
 */
require('./test-support/tmpscope');
const test = require('node:test');
const SKIP_POSIX_SHELL = require('./test-support/skip-on-win32').skipOnWin32('it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const fs = require('node:fs');
const os = require('node:os');
const run = promisify(execFile);
const { runningLines } = require('./engine/restartrunning');

const HOME = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-cli-restartrunning-')));
fs.mkdirSync(path.join(HOME, 'runtime', 'bin'), { recursive: true });
if (!SKIP_POSIX_SHELL) fs.symlinkSync(process.execPath, path.join(HOME, 'runtime', 'bin', 'node'));
test.after(() => fs.rmSync(HOME, { recursive: true, force: true }));
const CLI = path.join(__dirname, 'install', 'kosmos');

function withStub(resolveAnswer, fn) {
  const seen = [];
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (d) => { raw += d; });
    req.on('end', () => {
      const json = (o) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
      if (req.url === '/api/whoami') {
        let b = {}; try { b = JSON.parse(raw || '{}'); } catch { b = {}; }
        const says = (b.from_pane && String(b.from_pane).length) || req.headers['x-kosmos-agent-token'];
        json(says ? { ok: true, agent: 'me-agent' } : { ok: false, because: 'we could not match that to one of your agents' });
        return;
      }
      if (req.method === 'GET' && /^\/api\/agent\/[^/]+\/restart\?resolve=1$/.test(req.url)) { json(resolveAnswer); return; }
      if (req.method === 'POST' && /^\/api\/agent\/[^/]+\/restart$/.test(req.url)) {
        seen.push(req.method + ' ' + req.url);
        json({ outcome: 'restarted', because: 'It is starting again', steps: [] });
        return;
      }
      res.writeHead(200, { 'content-type': 'text/html' }); res.end('<title>Kosmos</title>Agent Workforce');
    });
  });
  return new Promise((resolve, reject) => {
    server.listen(0, '127.0.0.1', async () => {
      let failure = null;
      try { await fn(server.address().port, seen); } catch (e) { failure = e; }
      server.close(() => (failure ? reject(failure) : resolve()));
    });
  });
}

async function cli(port, args) {
  const env = { PATH: '/usr/bin:/bin:/usr/sbin:/sbin', HOME, KOSMOS_HOME: HOME, KOSMOS_PORT: String(port), TMPDIR: os.tmpdir(),
    AGENT_WORKFORCE_TMUX_BIN: path.join(__dirname, 'test-support', 'fake-tmux.sh'), KOSMOS_AGENT_TOKEN: 'abc123' };
  try { const { stdout, stderr } = await run(CLI, args, { env, timeout: 30000 }); return { code: 0, out: stdout + stderr }; }
  catch (e) { return { code: e.code, out: String(e.stdout || '') + String(e.stderr || '') }; }
}

const wincli = require('./tools/windows/kosmos-cli');
const hookStub = { resolveUrl: () => 'http://127.0.0.1:1', readBoardToken: () => 'BOARDTOKEN_test_11913', agentToken: (env) => (/^[0-9a-f]+$/.test(env.KOSMOS_AGENT_TOKEN || '') ? env.KOSMOS_AGENT_TOKEN : null) };
async function winRun(port, argv) {
  const out = []; const err = [];
  const code = await wincli.main(argv, { env: { KOSMOS_AGENT_TOKEN: 'abc123' }, hook: hookStub, url: 'http://127.0.0.1:' + port,
    out: (x) => out.push(x), err: (x) => err.push(x), canAsk: () => false, ask: () => Promise.resolve('') });
  return { code, out: out.join('\n'), err: err.join('\n') };
}
async function both(port, argv) {
  const r = [];
  if (!SKIP_POSIX_SHELL) { const m = await cli(port, argv); r.push({ who: 'mac', code: m.code, text: m.out }); }
  const w = await winRun(port, argv); r.push({ who: 'win', code: w.code, text: w.out + '\n' + w.err });
  return r;
}

const BUSY = { ok: true, name: 'angel', shown: 'Angel', running: ['a helper agent, running for 12 minutes', '1 background command'] };

test('the card: --yes refuses while something runs, after saying what; nothing is sent', () => withStub(BUSY, async (port, seen) => {
  for (const r of await both(port, ['agent', 'restart', 'Angel', '--yes'])) {
    assert.equal(r.code, 1, r.who + ': ' + r.text);
    assert.match(r.text, /angel has this running now: a helper agent, running for 12 minutes; 1 background command\./, r.who);
    assert.match(r.text, /Nothing was restarted: a restart would stop what angel has running\. To restart it anyway, add --force with --yes\./, r.who);
  }
  assert.equal(seen.length, 0, JSON.stringify(seen));
}));

test('the card: --yes --force restarts anyway (a wedged agent with a stuck command), after saying what runs', () => withStub(BUSY, async (port, seen) => {
  for (const r of await both(port, ['agent', 'restart', '--force', 'Angel', '--yes'])) {
    assert.equal(r.code, 0, r.who + ': ' + r.text);
    assert.match(r.text, /angel has this running now: a helper agent/, r.who);
  }
  assert.ok(seen.length >= 1 && seen.every((s) => s === 'POST /api/agent/angel/restart'), JSON.stringify(seen));
}));

test('CONTROL: nothing running (an empty list) restarts with --yes alone and says nothing about running', () => withStub({ ok: true, name: 'angel', running: [] }, async (port, seen) => {
  for (const r of await both(port, ['agent', 'restart', 'Angel', '--yes'])) {
    assert.equal(r.code, 0, r.who + ': ' + r.text);
    assert.doesNotMatch(r.text, /running now/, r.who);
  }
  assert.ok(seen.length >= 1);
}));

test('CONTROL: a board that sends no list (older, or no reading) restarts with --yes as before', () => withStub({ ok: true, name: 'angel' }, async (port, seen) => {
  for (const r of await both(port, ['agent', 'restart', 'Angel', '--yes'])) assert.equal(r.code, 0, r.who + ': ' + r.text);
  assert.ok(seen.length >= 1);
}));

test('a list line is printed with no control character', () => withStub({ ok: true, name: 'angel', running: ['a\u001b[31mtool, running for 7 minutes'] }, async (port, seen) => {
  for (const r of await both(port, ['agent', 'restart', 'Angel', '--yes'])) {
    assert.equal(r.code, 1, r.who + ': ' + r.text);
    assert.doesNotMatch(r.text, /\u001b/, r.who);
    assert.match(r.text, /has this running now: a \[31mtool, running for 7 minutes\./, r.who);
  }
  assert.equal(seen.length, 0);
}));

test('a person at a terminal sees the list before the [y/N] confirm, and "y" restarts it (Windows CLI, in process)', () => withStub(BUSY, async (port, seen) => {
  const out = []; const asked = [];
  const code = await wincli.main(['agent', 'restart', 'Angel'], { env: { KOSMOS_AGENT_TOKEN: 'abc123' }, hook: hookStub, url: 'http://127.0.0.1:' + port,
    out: (x) => out.push(x), err: (x) => out.push(x), canAsk: () => true, ask: (q) => { asked.push({ q, before: out.slice() }); return Promise.resolve('y'); } });
  assert.equal(code, 0, out.join('\n'));
  assert.equal(asked.length, 1, 'asked once');
  assert.ok(asked[0].before.some((l) => /angel has this running now: a helper agent, running for 12 minutes; 1 background command\./.test(l)), 'the list came before the question: ' + JSON.stringify(asked[0].before));
  assert.ok(seen.length === 1 && seen[0] === 'POST /api/agent/angel/restart', JSON.stringify(seen));
}));

test('engine: runningLines reads the board row (long step, background commands), and nothing it cannot read', () => {
  const now = Date.parse('2026-12-27T12:00:00Z');
  const since = new Date(now - 12 * 60000).toISOString();
  assert.deepEqual(runningLines({ oneStep: { tool: 'Agent', since }, backgroundShells: 2 }, { now }), ['a helper agent, running for 12 minutes', '2 background commands']);
  assert.deepEqual(runningLines({ oneStep: { tool: 'Bash', since }, backgroundShells: 1 }, { now }), ['a shell command, running for 12 minutes', '1 background command']);
  assert.deepEqual(runningLines({ backgroundShells: 0, oneStep: null }, { now }), []);
  assert.deepEqual(runningLines({ state: 'working', stateBackgroundWait: true, backgroundShells: 0, oneStep: null }, { now }), ['a helper agent it started in the background'], 'a background helper agent the turn waits on was not listed');
  assert.deepEqual(runningLines({ stateBackgroundWait: false, backgroundShells: 0 }, { now }), [], 'CONTROL: no wait, nothing listed');
  assert.deepEqual(runningLines({ oneStep: { tool: 'Agent', since: 'not a time' } }, { now }), []);
  assert.equal(runningLines({ backgroundShells: 1, reachedByChannel: true }), null, 'a Windows row has no reading');
  assert.equal(runningLines({ backgroundShells: 1, screenRead: 'remembered' }), null, 'a held reading is not now');
  assert.equal(runningLines(null), null);
  assert.equal(runningLines({ state: 'stopped', backgroundShells: 1 }), null, 'a stopped agent\'s last frame held up its restart');
  assert.deepEqual(runningLines({ state: 'idle', backgroundShells: 1 }), ['1 background command'], 'CONTROL: the same count on a live agent is listed');
});

test('kosmos#11999 review 13: helper agents from the task list are said once, never as background commands', () => {
  assert.deepEqual(runningLines({ backgroundTasks: 1 }), ['a helper agent it started in the background']);
  assert.deepEqual(runningLines({ backgroundTasks: 1, stateBackgroundWait: true }), ['a helper agent it started in the background'], 'one helper said twice');
  assert.deepEqual(runningLines({ backgroundTasks: 3, backgroundShells: 1 }), ['3 helper agents it started in the background', '1 background command']);
  assert.deepEqual(runningLines({ backgroundTasks: 0 }), []);
});
