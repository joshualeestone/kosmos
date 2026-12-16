'use strict';
require('./test-support/tmpscope'); // kosmos#4273: this file's temp dirs, removed when it exits
/* kosmos#10403: GET/PUT /api/marketplace-setting against the real server. Sandboxed as server.agent-language-5080.test.js is. */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-market-route-'));
const HOME = path.join(SANDBOX, 'home');
fs.mkdirSync(HOME, { recursive: true });
process.env.HOME = HOME;
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_HOME = HOME;
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG_DIR = path.join(SANDBOX, 'claude-config-dir');
process.env.AGENT_WORKFORCE_CLAUDE_BIN = '/bin/echo';
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
process.env.AGENT_WORKFORCE_CONFIG_ROOT = path.join(SANDBOX, 'claude-projects');
fs.mkdirSync(process.env.AGENT_WORKFORCE_WORKERS, { recursive: true });

const test = require('node:test');
const assert = require('node:assert/strict');
const fleet = require('./test-support/fleet');
const sw = require('./engine/marketplaceswitch');
const { start, server } = require('./server');

let base;
test.before(async () => { await start(0); base = `http://127.0.0.1:${server.address().port}`; });
test.after(async () => {
  fleet.restore();
  server.closeAllConnections(); server.close();
  fs.rmSync(SANDBOX, { recursive: true, force: true });
});

const get = async () => (await fetch(base + '/api/marketplace-setting')).json();
const put = async (body, headers = {}) => {
  const res = await fetch(base + '/api/marketplace-setting', { method: 'PUT', headers: { 'content-type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });
  return { status: res.status, body: await res.json().catch(() => null) };
};

test('#10403 #11111: GET reads ON with no file, keeps a saved off, and follows the file with no restart', async () => {
  fs.rmSync(sw.FILE, { force: true });
  assert.deepEqual(await get(), { on: true, ok: true });
  sw.setOn(false);
  assert.deepEqual(await get(), { on: false, ok: true }, 'a saved off did not stay off');
  sw.setOn(true);
  assert.deepEqual(await get(), { on: true, ok: true });
  fs.writeFileSync(sw.FILE, '{bad');
  assert.deepEqual(await get(), { on: false, ok: false });
});

test('#10403: PUT sets it, refuses anything but true or false, and refuses an agent', async () => {
  sw.setOn(false);   // kosmos#11111: no file reads on, so PUT on starts from off or it proves no write
  assert.deepEqual(sw.read(), { on: false, ok: true });
  assert.deepEqual((await put({ on: true })).body, { on: true, ok: true });
  assert.deepEqual(sw.read(), { on: true, ok: true });
  assert.equal((await put({ on: 'yes' })).status, 400);
  assert.equal((await put('{nope')).status, 400);
  assert.equal((await put({ on: false }, { 'x-kosmos-agent-token': 'any' })).status, 403);
  assert.equal((await put({ on: false, token: 'any' })).status, 403, 'an agent token in the body was not refused');
  assert.deepEqual(sw.read(), { on: true, ok: true }, 'a refused PUT changed the switch');
  assert.deepEqual((await put({ on: false })).body, { on: false, ok: true });   // CONTROL: the person's PUT still works
});
