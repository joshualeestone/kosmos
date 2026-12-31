'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#12022: the Connections tab's "From your Claude account" box.
 *
 * 🛑 THE COST TRAP. `claude mcp list` health-checks every connector, so opening the tab (GET) must never run it; only
 * the Refresh press (POST) does. The fake claude below counts its runs in a file, and the POST is the CONTROL: it does
 * count, so the zero after the GET is a measurement, not an instrument that could not see.
 *
 *   node --test server.acctconn-12022.test.js
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-acctconn-'));
const HOME = path.join(SANDBOX, 'home');
fs.mkdirSync(path.join(HOME, '.claude'), { recursive: true });
/* A signed-in default account, so accounts.list() has one row to read. */
fs.writeFileSync(path.join(HOME, '.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: 'someone@example.invalid' } }));
let RUNS = 0;
const OUT = [
  'Checking MCP server health…',
  '',
  'claude.ai Claude Docs: https://example.invalid/mcp?key=SECRETKEY123 - ✔ Connected',
  'claude.ai Ramp: https://example.invalid/ramp - ⊘ Disabled for this project',
  '',
].join('\n');
process.env.HOME = HOME;
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_HOME = HOME;
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG_DIR = path.join(SANDBOX, 'claude-config-dir');
/* A claude that leaves a mark if anything starts it, so "a test board starts nothing" is a measurement. */
const MARK = path.join(SANDBOX, 'claude-started');
const FAKE = path.join(SANDBOX, 'fakeclaude');
fs.writeFileSync(FAKE, '#!/bin/sh\necho started >> "' + MARK + '"\necho "Checking MCP server health…"\necho\necho "claude.ai Docs: https://x - ✔ Connected"\n', { mode: 0o755 });
process.env.AGENT_WORKFORCE_CLAUDE_BIN = FAKE;
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
const hostClis = require('./test-support/nohostcli').sandboxHostClis(SANDBOX);

const test = require('node:test');
const assert = require('node:assert/strict');
const { start, server } = require('./server');

let base;
test.before(async () => {
  await start(0);
  /* A test board never runs claude for real (engine/acctconn.js mayRunForReal), so the run is stood in for here. */
  require('./engine/acctconn').setRunner(() => { RUNS += 1; return { stdout: OUT, err: null }; });
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(async () => {
  server.closeAllConnections();
  server.close();
  hostClis.restore && hostClis.restore();
  fs.rmSync(SANDBOX, { recursive: true, force: true });
});

const runs = () => RUNS;

test('opening the tab reads the saved list and runs nothing; Refresh runs it once and saves names and states only', async () => {
  const r0 = await fetch(base + '/api/connections/account');
  assert.equal(r0.status, 200);
  assert.deepEqual(await r0.json(), { at: null, accounts: [], hasAccount: true });
  await fetch(base + '/api/connections/account');
  assert.equal(runs(), 0, 'a GET never runs claude mcp list');

  const r1 = await fetch(base + '/api/connections/account/refresh', { method: 'POST' });
  assert.equal(r1.status, 200);
  const j1 = await r1.json();
  assert.equal(runs(), 1, 'CONTROL: the Refresh press does run it, so the zero above could have been a one');
  assert.equal(typeof j1.at, 'number');
  assert.equal(j1.hasAccount, true, 'the Refresh answer says whether a Claude account exists, as the GET does');
  assert.deepEqual(j1.accounts, [{ label: null, isDefault: true, ok: true, rows: [{ name: 'Claude Docs', state: 'on' }, { name: 'Ramp', state: 'off' }] }]);
  assert.ok(!JSON.stringify(j1).includes('SECRETKEY123'), 'no URL reaches the page');

  const r2 = await fetch(base + '/api/connections/account');
  assert.deepEqual(await r2.json(), { ...j1, hasAccount: true }, 'the next opening shows the saved answer');
  assert.equal(runs(), 1, 'and still runs nothing');
});

test('without the stand-in, a test board starts nothing and saves could-not-read', { skip: process.platform === 'win32' ? 'a shell-script stand-in for claude' : false }, async () => {
  const ac = require('./engine/acctconn');
  ac.setRunner(null);
  try {
    const j = await (await fetch(base + '/api/connections/account/refresh', { method: 'POST' })).json();
    assert.deepEqual(j.accounts.map((a) => a.ok), [false]);
    assert.equal(fs.existsSync(MARK), false, 'claude was never started');
  } finally { ac.setRunner(() => { RUNS += 1; return { stdout: OUT, err: null }; }); }
});

test('a foreign page is refused before anything runs', async () => {
  const before = runs();
  for (const [url, method] of [['/api/connections/account', 'GET'], ['/api/connections/account/refresh', 'POST']]) {
    const r = await fetch(base + url, { method, headers: { 'sec-fetch-site': 'cross-site' } });
    assert.equal(r.status, 403, url);
  }
  assert.equal(runs(), before);
});

test('the page paints the saved list, and the Refresh button posts', () => {
  const html = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
  assert.match(html, /<section class="dbox" id="conn-acct" hidden>/);
  assert.match(html, /if \(box && j && typeof j\.hasAccount === 'boolean'\) box\.hidden = !j\.hasAccount;/, 'no Claude account, no box');
  assert.match(html, /paintConnFound\(\); paintConnAcct\(\); \}/, 'painted when the Connections tab opens');
  assert.match(html, /fetch\('\/api\/connections\/account', \{ cache: 'no-store' \}\)/);
  assert.match(html, /fetch\('\/api\/connections\/account\/refresh', \{ method: 'POST', cache: 'no-store' \}\)/);
  assert.match(html, /!a\.ok \? '<li><span class="cf-act">Could not read<\/span><\/li>'/, 'an unread answer is never painted as None');
  assert.match(html, /at\.textContent = 'Could not check' \+ \(CA_AT != null \? '\. Checked ' \+ cfAgo\(CA_AT\) : ''\);/, 'a failed Refresh says so and keeps the age');
});

test('the page words each state as the engine does', () => {
  const html = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
  const m = /const CA_WORDS = (\{[^}]*\});/.exec(html);
  assert.ok(m, 'CA_WORDS found');
  const words = Function('return ' + m[1])();
  assert.deepEqual(words, { ...require('./engine/acctconn').STATES });
});
