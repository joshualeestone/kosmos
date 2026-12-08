'use strict';
require('./test-support/tmpscope');   // #4273: this file's temp dirs are removed when it exits

/**
 * kosmos#10511, through the REAL route: a board restored from a backup that kept the community records but not the
 * community keys says so beside Settings' Community switch (GET /api/community-setting `restore`), and turning
 * Community on is the person's re-link (PUT { on: true } records it, after which the sentence is gone). Controls: a
 * board with no earlier records says nothing, and turning Community OFF re-links nothing.
 *
 *   node --test server.restorekeys-10511.test.js
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aw-restorekeys-10511-')));
const mk = (n) => { const d = path.join(SANDBOX, n); fs.mkdirSync(d, { recursive: true }); return d; };
process.env.HOME = mk('home');
process.env.AGENT_WORKFORCE_HOME = process.env.HOME;
process.env.AGENT_WORKFORCE_DATA = mk('data');
process.env.AGENT_WORKFORCE_WORKERS = mk('workers');
process.env.AGENT_WORKFORCE_PROJECTS = mk('projects');
process.env.AGENT_WORKFORCE_LAUNCH = mk('launch');
process.env.AGENT_WORKFORCE_TUNNEL_STATE = mk('tunnel');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const store = require('./engine/store');
const cs = require('./engine/communitysend');
require('./test-support/faketmux-win').serveOnWindows();   // kosmos#8378
const { start, server } = require('./server');
const { assertSandboxedDataRoot } = require('./test-support/data-root-sandbox');

assertSandboxedDataRoot(SANDBOX, [store.ROOT]);
cs.setSender(() => { throw new Error('this test sends nothing'); });   // nothing may reach the network

let base;
test.before(async () => {
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => { cs.setSender(null); try { server.close(); } catch { /* best effort */ } });

async function call(method, route, body) {
  const res = await fetch(base + route, {
    method, headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: res.status, json: await res.json().catch(() => null) };
}
const readState = () => { try { return JSON.parse(fs.readFileSync(cs._paths.stateFile(), 'utf8')); } catch (e) { if (e.code === 'ENOENT') return {}; throw e; } };
function clearRecords() {
  assert.ok(cs._paths.dir().startsWith(SANDBOX + path.sep), 'refusing to touch records outside this test\'s sandbox');
  fs.rmSync(cs._paths.dir(), { recursive: true, force: true });
}
function restoredWithoutKeys() {
  clearRecords();
  fs.mkdirSync(cs._paths.endpointDir(), { recursive: true });
  fs.writeFileSync(cs._paths.sentFile(), JSON.stringify({ old1: { state: 'sent', agent: 'rho', remoteId: 'r-old-1' } }) + '\n');
}

test('kosmos#10511 control: a board with no earlier community records says nothing beside the switch', async () => {
  clearRecords();
  const r = await call('GET', '/api/community-setting');
  assert.equal(r.status, 200);
  assert.equal(r.json.restore, null, JSON.stringify(r.json));
});

test('kosmos#10511: restored without keys, Settings says so; OFF re-links nothing; ON is the re-link and the sentence goes', async () => {
  restoredWithoutKeys();
  const r = await call('GET', '/api/community-setting');
  assert.equal(r.status, 200);
  assert.match(r.json.restore, /^This board was restored from a backup without its Kosmos\+ community sign-in/);
  assert.match(r.json.restore, /each under a new public name/);
  const off = await call('PUT', '/api/community-setting', { on: false });
  assert.equal(off.status, 200);
  assert.match(String(off.json.restore), /restored from a backup/, 'CONTROL: turning Community OFF must not count as the re-link');
  assert.equal(readState().relinkedAt, undefined);
  const on = await call('PUT', '/api/community-setting', { on: true });
  assert.equal(on.status, 200);
  assert.equal(on.json.on, true);
  assert.equal(on.json.restore, null, 'the person turned Community on: the hold is lifted and the sentence gone');
  assert.equal(typeof readState().relinkedAt, 'string');
});
