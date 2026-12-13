'use strict';
/**
 * kosmos#11022: `kosmos agent teams [<word>]`, the ready-made teams and modules this board offers, read from
 * GET /api/teams/seeded?modules=1 (read only) and printed by engine/clilists.js teamLines.
 *
 * Harness as cli.connections-4451.test.js: an in-process stub answering the CLI's own health check with a page
 * containing "Kosmos", and ASYNC child processes (a synchronous one blocks the stub's event loop).
 */
require('./test-support/tmpscope');   // #4273: first, so every temp dir this file makes is contained and removed
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { scaleBudget } = require('./test-support/eventually');   // #5727 Group C: scale the CLI kill budget by host load (floor 1 so CI is byte-identical)
/* #4796: the CLI reads the board token from the data root. A fresh one here, so the live board's token never
   travels to this test's stub board. */
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-cli-agent-teams-11022-'));
process.on('exit', () => { try { fs.rmSync(DATA, { recursive: true, force: true }); } catch { /* best effort */ } });
// The CLI reads board.token from store.ROOT under this data root; ask store where that is rather than assume it.
process.env.AGENT_WORKFORCE_DATA = DATA;
const ROOT = require('./engine/store').ROOT;
fs.mkdirSync(ROOT, { recursive: true });
fs.writeFileSync(path.join(ROOT, 'board.token'), 'board-tok-11022\n', { mode: 0o600 });

const CLI = path.join(__dirname, 'install', 'kosmos');
const SKIP_POSIX_SHELL = require('./test-support/skip-on-win32').skipOnWin32('it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do');   // kosmos#8378

function withStub(answers, fn) {
  const seen = [];
  const server = http.createServer((req, res) => {
    req.on('data', () => {});
    req.on('end', () => {
      seen.push({ method: req.method, url: req.url, headers: req.headers });
      const a = answers[req.method + ' ' + req.url];
      if (a && typeof a.raw === 'string') { res.writeHead(a.status || 200, { 'content-type': 'text/html' }); return res.end(a.raw); }
      if (a) { res.writeHead(a.status || 200, { 'content-type': 'application/json' }); return res.end(JSON.stringify(a.json)); }
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end('<title>Kosmos</title>Agent Workforce');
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

function cli(port, args, extraEnv = {}) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env, AGENT_WORKFORCE_DATA: DATA, KOSMOS_PORT: String(port) };
    // The CLI asks whether an agent runs it (its token, its session, or its pane's tmux claim): never the runner's own.
    for (const v of ['KOSMOS_AGENT_TOKEN', 'KOSMOS_AGENT_TOKEN_ONLY', 'KOSMOS_AGENT_SESSION', 'TMUX', 'TMUX_PANE']) delete env[v];
    Object.assign(env, extraEnv);    // ...unless an arm sets one on purpose
    const child = spawn(CLI, args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
    const killMs = scaleBudget(20000);
    const t = setTimeout(() => child.kill('SIGKILL'), killMs);
    child.on('close', (code, sig) => {
      clearTimeout(t);
      const r = { code, out };
      /* #3628: a killed CLI has no exit code; it must fail the test, never read as one. */
      if (typeof r.code !== 'number') { reject(new Error('the CLI gave no exit code (' + sig + '): killed by the ' + killMs + 'ms kill budget (#5727 scales it by host load). ' + out)); return; }
      resolve(r);
    });
  });
}


const ROUTE = '/api/teams/seeded?modules=1';
const TEAMS = [
  { key: 'accounts-payable', label: 'Accounts Payable Team', blurb: 'Pays the bills on time.', kind: 'business', rank: 1, count: 3,
    group: 'Finance', workflow: { promise: 'Bills paid', featured: true, questions: 3 }, plus: true },
  { key: 'csv-cleaner', label: 'CSV Cleaner', blurb: 'Tidies a spreadsheet export.', kind: 'module', rank: 1, count: 1, module: true },
];

test('#11022: lists the teams the board sends, under their headings, read with GET and the board token', { skip: SKIP_POSIX_SHELL }, () => withStub({ ['GET ' + ROUTE]: { json: { teams: TEAMS } } }, async (port, seen) => {
  const r = await cli(port, ['agent', 'teams']);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /^Finance:\n {2}accounts-payable {2}Accounts Payable Team {2}\(3 agents, workflow included, Kosmos\+\)\n {6}Pays the bills on time\.\n\nModules:\n {2}csv-cleaner {2}CSV Cleaner {2}\(1 agent\)\n {6}Tidies a spreadsheet export\.$/m);
  const asked = seen.filter((s) => s.url.startsWith('/api/teams/seeded'));
  assert.deepEqual(asked.map((s) => s.method + ' ' + s.url), ['GET ' + ROUTE]);
  assert.equal(asked[0].headers['x-kosmos-board-token'], 'board-tok-11022', 'the board token did not reach the route');
  assert.ok(!seen.some((s) => s.method !== 'GET' && s.method !== 'HEAD'), 'nothing but reads: ' + JSON.stringify(seen.map((s) => s.method + ' ' + s.url)));
}));

test('#11022: a word narrows the list; a word matching nothing says so and exits 1', { skip: SKIP_POSIX_SHELL }, () => withStub({ ['GET ' + ROUTE]: { json: { teams: TEAMS } } }, async (port) => {
  const hit = await cli(port, ['agent', 'teams', 'spreadsheet']);
  assert.equal(hit.code, 0, hit.out);
  assert.match(hit.out, /Modules:\n {2}csv-cleaner/);
  assert.doesNotMatch(hit.out, /accounts-payable/);
  const miss = await cli(port, ['agent', 'teams', 'zebra']);
  assert.equal(miss.code, 1, miss.out);
  assert.match(miss.out, /No team matches "zebra"\. kosmos agent teams lists them all\./);
}));

test('#11022: a board with no catalogue says why, in one line, and exits 1', { skip: SKIP_POSIX_SHELL }, () => withStub({ ['GET ' + ROUTE]: { status: 503, json: { error: 'the ready-made teams have not downloaded yet' } } }, async (port) => {
  const r = await cli(port, ['agent', 'teams']);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /Could not list the teams: the ready-made teams have not downloaded yet\./);
  assert.doesNotMatch(r.out, /could not read/);
}));

test('#11022: an answer that is not the list is said as unreadable, exit 1', { skip: SKIP_POSIX_SHELL }, () => withStub({ ['GET ' + ROUTE]: { json: { something: 'else' } } }, async (port) => {
  const r = await cli(port, ['agent', 'teams']);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /Kosmos gave an answer we could not read when listing the teams\./);
}));

test('#11022: an option, or a second word, is refused before anything is asked', { skip: SKIP_POSIX_SHELL }, () => withStub({ ['GET ' + ROUTE]: { json: { teams: TEAMS } } }, async (port, seen) => {
  const opt = await cli(port, ['agent', 'teams', '--all']);
  assert.equal(opt.code, 2, opt.out);
  const two = await cli(port, ['agent', 'teams', 'a', 'b']);
  assert.equal(two.code, 2, two.out);
  assert.match(two.out, /Usage: kosmos agent teams \[<word>\]/);
  assert.ok(!seen.some((s) => s.url.startsWith('/api/teams')), 'the board was asked: ' + JSON.stringify(seen.map((s) => s.url)));
}));

test('#11022: kosmos agent help names the verb', { skip: SKIP_POSIX_SHELL }, () => withStub({}, async (port) => {
  const r = await cli(port, ['agent', 'help']);
  assert.match(r.out, /kosmos agent teams \[<word>\] +list the ready-made teams and modules this Kosmos offers/);
}));

test('#11022 review 1: with Kosmos not running it says the teams cannot be listed, not that an agent cannot be made', { skip: SKIP_POSIX_SHELL }, async () => {
  // A port nothing listens on: taken from a server that is then closed.
  const port = await new Promise((resolve) => { const s = http.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });
  const r = await cli(port, ['agent', 'teams']);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /so it cannot list the teams\./);
  assert.doesNotMatch(r.out, /an agent cannot be made/);
});
