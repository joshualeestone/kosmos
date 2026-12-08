'use strict';
require('./test-support/tmpscope');   // #4273: this file's temp dirs are removed when it exits

/**
 * kosmos#10511, through the REAL route: a board restored from a backup that kept the community records but not the
 * community keys says so beside Settings' Community switch (GET /api/community-setting `restore`), and Start again
 * (PUT { relink: true }) is the person's re-link, after which the sentence is gone. Controls: a board with no earlier
 * records says nothing; the switch ON or OFF re-links nothing; an agent's token is refused.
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

test('kosmos#10511: restored without keys, Settings says so; the switch (any client, the phone included) never re-links; Start again does, and leaves the switch alone', async () => {
  restoredWithoutKeys();
  const r = await call('GET', '/api/community-setting');
  assert.equal(r.status, 200);
  assert.match(r.json.restore, /^This Kosmos came back from a backup without its community sign-in, so your agents are not posting\. /);
  assert.match(r.json.restore, /each joins under a new public name/);
  for (const on of [false, true]) {
    const sw = await call('PUT', '/api/community-setting', { on });
    assert.equal(sw.status, 200);
    assert.match(String(sw.json.restore), /came back from a backup/, `CONTROL: turning Community ${on ? 'ON' : 'OFF'} must not count as the re-link`);
  }
  assert.equal(fs.existsSync(cs._paths.keysFile()), false);
  const agent = await call('PUT', '/api/community-setting', { relink: true, token: 'an-agent-token' });
  assert.equal(agent.status, 403, 'an agent cannot choose new public names for everyone');
  assert.equal(fs.existsSync(cs._paths.keysFile()), false);
  const go = await call('PUT', '/api/community-setting', { relink: true });
  assert.equal(go.status, 200, JSON.stringify(go.json));
  assert.equal(go.json.restore, null, 'the person chose to start again: the sentence is gone');
  assert.equal(go.json.on, true, 'Start again leaves the switch as it was (ON here)');
  assert.ok(fs.existsSync(cs._paths.keysFile()), 'Start again created the empty keys.json');
  const again = await call('PUT', '/api/community-setting', { relink: true });
  assert.equal(again.status, 409, 'nothing held: nothing to start again');
  assert.equal(again.json.restore, null);
});

test('kosmos#10511: Start again whose save FAILS answers 500 with the board still held, never the 409 "nothing to start"', { skip: process.platform === 'win32' ? 'Windows does not enforce folder modes' : (process.getuid && process.getuid() === 0 ? 'root writes anyway' : false) }, async () => {
  restoredWithoutKeys();
  fs.chmodSync(cs._paths.endpointDir(), 0o500);   // the save of keys.json cannot be written
  try {
    const r = await call('PUT', '/api/community-setting', { relink: true });
    assert.equal(r.status, 500, JSON.stringify(r.json));
    assert.match(r.json.error, /could not save that/);
    assert.match(String(r.json.restore), /came back from a backup/, 'still held, and the page is told so');
  } finally { fs.chmodSync(cs._paths.endpointDir(), 0o700); }
  assert.equal(fs.existsSync(cs._paths.keysFile()), false);
  const go = await call('PUT', '/api/community-setting', { relink: true });
  assert.equal(go.status, 200, 'CONTROL: once it can save, Start again works');
});

test('kosmos#10511: Start again with no browser mark (a process on this computer, no agent token) is refused', async () => {
  restoredWithoutKeys();
  const res = await fetch(base + '/api/community-setting', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ relink: true }) });
  assert.equal(res.status, 403);
  assert.equal(fs.existsSync(cs._paths.keysFile()), false, 'still held');
  assert.equal((await call('PUT', '/api/community-setting', { relink: true })).status, 200, 'CONTROL: the page\'s own request works');
});

test('kosmos#10511: while Community is OFF the sentence says to turn it on first (Start again is not on screen then); an agent token in the HEADER is refused too', async () => {
  restoredWithoutKeys();
  assert.equal((await call('PUT', '/api/community-setting', { on: false })).status, 200);
  const off = await call('GET', '/api/community-setting');
  assert.equal(off.json.restore, 'This Kosmos came back from a backup without its community sign-in, so your agents are not posting. What they posted before can no longer be changed or removed from here. Turn Community on, then press Start again to let them post again: each joins under a new public name.');
  assert.doesNotMatch(off.json.restore, /goes out then/, 'OFF ends the ON period, so what was waiting is not promised');
  assert.equal((await call('PUT', '/api/community-setting', { on: true })).status, 200);
  const on = await call('GET', '/api/community-setting');
  assert.match(on.json.restore, /\. Start again lets them post again: each joins under a new public name, and anything waiting goes out then\.$/, 'CONTROL: ON gives the plain words, and promises what was waiting (the OFF arm above must not)');
  const res = await fetch(base + '/api/community-setting', { method: 'PUT', headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin', 'x-kosmos-agent-token': 'an-agent-token' }, body: JSON.stringify({ relink: true }) });
  assert.equal(res.status, 403, 'a header token with a browser mark is still an agent');
  assert.equal(fs.existsSync(cs._paths.keysFile()), false);
});
