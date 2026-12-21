'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#11627 slice 3 through the real server (in-process, every root sandboxed, dry run): the hold's switch route.
 * Off when never set; only a screen may change it, to true or false; a save rewrites the agents' settings file so the
 * hold's PreToolUse hook is there when on and gone when off; an unreadable file answers ok false and on.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-irrevswitch-route-')));
const mk = (n) => { const d = path.join(SANDBOX, n); fs.mkdirSync(d, { recursive: true }); return d; };
process.env.AGENT_WORKFORCE_HOME = mk('home');
process.env.AGENT_WORKFORCE_DATA = mk('data');
process.env.AGENT_WORKFORCE_WORKERS = mk('workers');
process.env.AGENT_WORKFORCE_PROJECTS = mk('projects');
process.env.AGENT_WORKFORCE_LAUNCH = mk('launch');
process.env.AGENT_WORKFORCE_SYSTEMD_DIR = path.join(process.env.AGENT_WORKFORCE_LAUNCH, 'systemd', 'user');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const { start, server } = require('./server');
const fleet = require('./test-support/fleet');

let port = 0;
test.before(async () => { await start(0); port = server.address().port; });
test.after(() => {
  fleet.restore();
  try { server.close(); } catch { /* best effort */ }
  fs.rmSync(SANDBOX, { recursive: true, force: true });
});

/* node:http, so the Origin header is sent as written (fetch controls some request headers itself). */
function call(method, p, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? null : JSON.stringify(body);
    const req = http.request({ host: '127.0.0.1', port, path: p, method,
      headers: { ...(data ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } : {}), ...headers } }, (res) => {
      let buf = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { buf += c; });
      res.on('end', () => { let j = null; try { j = JSON.parse(buf); } catch { j = null; } resolve({ status: res.statusCode, json: j }); });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}
const screen = () => ({ origin: `http://127.0.0.1:${port}` });
const store = require('./engine/store');
const settingsFile = () => require('./engine/agentpermission').settingsPath();
const hasHold = () => { try { return JSON.parse(fs.readFileSync(settingsFile(), 'utf8')).hooks.PreToolUse !== undefined; } catch { return null; } };

test('#11627 slice 3: a dry-run board settles it off at start (written, not just absent)', () => {
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(store.ROOT, 'irreversible-hold.json'), 'utf8')), { on: false });
});

test('#11627 slice 3: off when never set; only a screen changes it, to true or false; the settings file follows', async () => {
  let r = await call('GET', '/api/irreversible-hold-setting');
  assert.deepEqual([r.status, r.json], [200, { on: false, ok: true }]);
  r = await call('PUT', '/api/irreversible-hold-setting', { on: true });
  assert.equal(r.status, 403, 'a request with no screen headers changed it');
  r = await call('PUT', '/api/irreversible-hold-setting', { on: 'yes' }, screen());
  assert.equal(r.status, 400, 'a non-boolean was taken');
  r = await call('PUT', '/api/irreversible-hold-setting', { on: true, token: 'x' }, screen());
  assert.equal(r.status, 403, 'a request carrying an agent token changed it');
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(store.ROOT, 'irreversible-hold.json'), 'utf8')), { on: false }, 'a refused PUT changed the switch file');
  assert.notEqual(hasHold(), true, 'a refused PUT put the hold in the agents\' settings');
  r = await call('PUT', '/api/irreversible-hold-setting', { on: true }, screen());
  assert.deepEqual([r.status, r.json], [200, { on: true, ok: true }]);
  assert.equal(hasHold(), true, 'switched on, the settings file has no hold hook');
  assert.deepEqual((await call('GET', '/api/irreversible-hold-setting')).json, { on: true, ok: true });
  r = await call('PUT', '/api/irreversible-hold-setting', { on: false }, screen());
  assert.deepEqual([r.status, r.json], [200, { on: false, ok: true }]);
  assert.equal(hasHold(), false, 'switched off, the settings file kept the hold hook');
});

test('#11627 slice 3: a switch file that cannot be read answers on and not ok', async () => {
  fs.writeFileSync(path.join(store.ROOT, 'irreversible-hold.json'), 'not json');
  const r = await call('GET', '/api/irreversible-hold-setting');
  assert.deepEqual([r.status, r.json], [200, { on: true, ok: false }]);
  fs.writeFileSync(path.join(store.ROOT, 'irreversible-hold.json'), JSON.stringify({ on: false }));
  assert.deepEqual((await call('GET', '/api/irreversible-hold-setting')).json, { on: false, ok: true }, 'CONTROL: a readable file reads');
});
