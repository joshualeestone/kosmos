'use strict';
/**
 * kosmos#9818: `kosmos agent restart "<name>"` looks the name up first (GET /api/agent/<name>/restart?resolve=1), so a
 * name as people see it ("Angel") restarts the agent it names (angel), never "was not started by Kosmos". Two agents
 * answering to it, or none, stop with nothing sent; the self-check reads the resolved name. Built on kosmos#8071: `kosmos agent restart "<name>" [--yes]` restarts one agent through the agent page's own Restart
 * (POST /api/agent/<name>/restart). A person confirms at a terminal; a script says --yes, and with neither nothing is
 * sent. Run against a stub board in a sandboxed KOSMOS_HOME for install/kosmos, and in process for the Windows CLI, as
 * cli.agent-remove-7362.test.js does. Every negative case has a control showing the same stub records a POST.
 */
require('./test-support/tmpscope');
const test = require('node:test');
const SKIP_POSIX_SHELL = require('./test-support/skip-on-win32').skipOnWin32('it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do');   // kosmos#8378
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const fs = require('node:fs');
const os = require('node:os');
const run = promisify(execFile);

const HOME = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-cli-agentname-')));
fs.mkdirSync(path.join(HOME, 'runtime', 'bin'), { recursive: true });
if (!SKIP_POSIX_SHELL) fs.symlinkSync(process.execPath, path.join(HOME, 'runtime', 'bin', 'node'));   // kosmos#8378: the Mac CLI's runtime; a symlink needs a privilege on Windows, and only the Mac half uses it
test.after(() => fs.rmSync(HOME, { recursive: true, force: true }));
const CLI = path.join(__dirname, 'install', 'kosmos');

// engine/remove.js restart()'s answers, in its own words (review 1: the real sentences, not one-liners).
const RESTARTED = [200, { outcome: 'restarted', because: 'Sally Sales is starting again. It will read its instructions when it comes back. Its folder and everything in it are as they were.', steps: [] }];
const REFUSED = [400, { outcome: 'refused', because: 'it was not started: it is moving to another account now', steps: [] }];
const PARTIAL = [200, { outcome: 'partial', because: "we could not close Sally Sales's window, so it is still running the older instructions. Nothing was changed.", steps: [] }];
const THREW = [500, { error: 'we could not restart this agent', detail: 'tmux: no server running' }];

function withStub(resolveAnswer, fn, self = 'me-agent') {
  const seen = []; const looked = [];
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (d) => { raw += d; });
    req.on('end', () => {
      const json = (o) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
      if (req.url === '/api/whoami') {
        let b = {}; try { b = JSON.parse(raw || '{}'); } catch { b = {}; }
        const says = (b.from_pane && String(b.from_pane).length) || req.headers['x-kosmos-agent-token'];
        json(says ? { ok: true, agent: self } : { ok: false, because: 'we could not match that to one of your agents' });
        return;
      }
      if (req.method === 'GET' && /^\/api\/agent\/[^/]+\/restart\?resolve=1$/.test(req.url)) {
        looked.push(req.url);
        if (resolveAnswer === 'OLD') { res.writeHead(404, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: 'not found' })); return; }
        json(resolveAnswer); return;
      }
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
      try { await fn(server.address().port, seen, looked); } catch (e) { failure = e; }
      server.close(() => (failure ? reject(failure) : resolve()));
    });
  });
}

async function cli(port, args, extra = {}) {
  const env = { PATH: '/usr/bin:/bin:/usr/sbin:/sbin', HOME, KOSMOS_HOME: HOME, KOSMOS_PORT: String(port), TMPDIR: os.tmpdir(),
    AGENT_WORKFORCE_TMUX_BIN: path.join(__dirname, 'test-support', 'fake-tmux.sh'), KOSMOS_AGENT_TOKEN: 'abc123', ...extra };
  try { const { stdout, stderr } = await run(CLI, args, { env, timeout: 30000 }); return { code: 0, out: stdout + stderr }; }
  catch (e) { return { code: e.code, out: String(e.stdout || '') + String(e.stderr || '') }; }
}

const wincli = require('./tools/windows/kosmos-cli');
const hookStub = { resolveUrl: () => 'http://127.0.0.1:1', readBoardToken: () => 'BOARDTOKEN_test_9818', agentToken: (env) => (/^[0-9a-f]+$/.test(env.KOSMOS_AGENT_TOKEN || '') ? env.KOSMOS_AGENT_TOKEN : null) };
async function winRun(port, argv) {
  const out = []; const err = [];
  const code = await wincli.main(argv, { env: { KOSMOS_AGENT_TOKEN: 'abc123' }, hook: hookStub, url: 'http://127.0.0.1:' + port,
    out: (x) => out.push(x), err: (x) => err.push(x), canAsk: () => false, ask: () => Promise.resolve('') });
  return { code, out: out.join('\n'), err: err.join('\n') };
}

// Each case on both CLIs: the Mac (skipped on Windows) and the Windows one, in process.
async function both(port, argv) {
  const r = [];
  if (!SKIP_POSIX_SHELL) { const m = await cli(port, argv); r.push({ who: 'mac', code: m.code, text: m.out }); }
  const w = await winRun(port, argv); r.push({ who: 'win', code: w.code, text: w.out + '\n' + w.err });
  return r;
}

test('the card: "Angel" restarts angel, the agent it names, never "was not started by Kosmos"', () => withStub({ ok: true, name: 'angel', shown: 'Angel' }, async (port, seen, looked) => {
  for (const r of await both(port, ['agent', 'restart', 'Angel', '--yes'])) {
    assert.equal(r.code, 0, r.who + ': ' + r.text);
    assert.doesNotMatch(r.text, /not started by Kosmos/, r.who);
  }
  assert.ok(looked.every((u) => u === '/api/agent/Angel/restart?resolve=1'), JSON.stringify(looked));
  assert.ok(seen.length >= 1 && seen.every((s) => s === 'POST /api/agent/angel/restart'), JSON.stringify(seen));
}));

test('a name two agents answer to is refused, naming both; nothing is sent', () => withStub({ ok: false, ambiguous: true, because: 'more than one agent is called Leo (leo; leo-2, shown as Leo); name it by one of those names' }, async (port, seen) => {
  for (const r of await both(port, ['agent', 'restart', 'Leo', '--yes'])) {
    assert.equal(r.code, 1, r.who + ': ' + r.text);
    assert.match(r.text, /Nothing was restarted: more than one agent is called Leo \(leo; leo-2, shown as Leo\); name it by one of those names\./, r.who);
  }
  assert.equal(seen.length, 0);
}));

test('a name no agent answers to says so, never "was not started by Kosmos"; nothing is sent', () => withStub({ ok: false, found: false, because: 'there is no agent called Zed on this computer; kosmos agent list shows their names' }, async (port, seen) => {
  for (const r of await both(port, ['agent', 'restart', 'Zed', '--yes'])) {
    assert.equal(r.code, 1, r.who + ': ' + r.text);
    assert.match(r.text, /Nothing was restarted: there is no agent called Zed on this computer; kosmos agent list shows their names\./, r.who);
  }
  assert.equal(seen.length, 0);
}));

test('a read that failed says try again; nothing is sent', () => withStub({ ok: false, readFailed: true, because: 'we could not read the agents just now, so we could not tell which agent that name is' }, async (port, seen) => {
  for (const r of await both(port, ['agent', 'restart', 'Angel', '--yes'])) {
    assert.equal(r.code, 1, r.who);
    assert.match(r.text, /Try again in a moment\./, r.who);
  }
  assert.equal(seen.length, 0);
}));

test('the self-check reads the resolved name: your display name ("Miles") is still you (researcher)', () => withStub({ ok: true, name: 'researcher', shown: 'Miles' }, async (port, seen) => {
  for (const r of await both(port, ['agent', 'restart', 'Miles', '--yes'])) {
    assert.equal(r.code, 2, r.who + ': ' + r.text);
    assert.match(r.text, /is you/, r.who);
  }
  assert.equal(seen.length, 0, 'an agent restarted itself through its display name');
}, 'researcher'));

test('CONTROL: an older board with no lookup restarts by the name as typed, as before', () => withStub('OLD', async (port, seen) => {
  for (const r of await both(port, ['agent', 'restart', 'Angel', '--yes'])) assert.equal(r.code, 0, r.who + ': ' + r.text);
  assert.ok(seen.length >= 1 && seen.every((s) => s === 'POST /api/agent/Angel/restart'), 'review 3: exactly as typed: ' + JSON.stringify(seen));
}));

test('review 1: the board\'s words are printed with no control character, on both CLIs', () => withStub({ ok: false, found: false, because: 'there is no agent called Z\u001b[31mZ on this computer' }, async (port, seen) => {
  for (const r of await both(port, ['agent', 'restart', 'Zz', '--yes'])) {
    assert.equal(r.code, 1, r.who);
    assert.doesNotMatch(r.text, /\u001b/, r.who);
    assert.match(r.text, /there is no agent called Z \[31mZ on this computer/, r.who);
  }
  assert.equal(seen.length, 0);
}));
