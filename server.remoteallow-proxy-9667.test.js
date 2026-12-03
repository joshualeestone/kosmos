'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#9667: on a board the person put their own reverse proxy in front of (AGENT_WORKFORCE_ALLOWED_HOSTS), a device
   cannot be allowed from a remote session: the proxy's visitors could write every session header the check trusts, and
   the board cannot tell that proxy from Kosmos+. Its own file because ALLOWED_HOSTS is read once, when server.js loads.

     node --test server.remoteallow-proxy-9667.test.js */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-remoteallow-proxy-9667-'));
const HOME = path.join(SANDBOX, 'home');
fs.mkdirSync(HOME, { recursive: true });
process.env.HOME = HOME;
process.env.AGENT_WORKFORCE_HOME = HOME;
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG_DIR = path.join(SANDBOX, 'claude-config-dir');
process.env.AGENT_WORKFORCE_CLAUDE_BIN = '/bin/echo';
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
require('./test-support/faketmux-win').serveOnWindows();   // kosmos#9262: fake tmux's reads, served in process on Windows
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
process.env.AGENT_WORKFORCE_TUNNEL_BIN = '/usr/bin/false';
process.env.AGENT_WORKFORCE_ALLOWED_HOSTS = 'kosmos.example.invalid';

const test = require('node:test');
const assert = require('node:assert/strict');
const { remoteAllowCheck, REMOTE_ALLOW_WORDS, removeKeepKey } = require('./server');
const remote = require('./engine/remote');

const MINE = 'k1.' + 'MACBOOK'.repeat(5).slice(0, 32);
const NEW = 'k1.' + 'NEWPHONE'.repeat(4).slice(0, 32);

test('#9667: behind the person\'s own proxy, a full sign-in naming a listed device is still refused, before anything is read', async () => {
  const real = { pendingDevices: remote.pendingDevices, devicesList: remote.devicesList };
  let asked = 0;
  remote.pendingDevices = () => { asked += 1; return { devices: [{ device_id: NEW, code: 'QR-RX' }] }; };
  remote.devicesList = async () => { asked += 1; return { ok: true, data: { devices: [{ device_id: MINE, name: 'MacBook' }] } }; };
  try {
    const headers = { 'x-forwarded-for': '203.0.113.9', 'x-kosmos-session-second': '1', 'x-kosmos-session-iat': String(Math.floor(Date.now() / 1000)), 'x-kosmos-session-device': MINE };
    const got = await remoteAllowCheck(headers, NEW, { shown_code: 'QR-RX' }, new Set(['session-headers', 'session-id']));
    assert.equal(got.status, 403, JSON.stringify(got));
    assert.equal(got.refuse && got.refuse.error, REMOTE_ALLOW_WORDS.proxy.error);
    assert.equal(asked, 0, 'the check read the request or the list before refusing');
  } finally { Object.assign(remote, real); }
});

test('kosmos#9767: behind the person\'s own proxy, a Remove everywhere takes no key to keep from a forwarded request', () => {
  const realCaps = remote.connectorCapabilities;
  let asked = 0;
  remote.connectorCapabilities = () => { asked += 1; return new Set(['session-headers', 'remove-keep-key']); };
  try {
    // Everything that would name the key on a board Kosmos+ alone forwards to (server.cloudowndevice-7285.test.js
    // pins that it does there): here the header may be any visitor's, and a key named is a key kept.
    const req = { headers: { 'x-forwarded-host': 'hers.kosmos.invalid', 'x-forwarded-for': '203.0.113.9', 'x-kosmos-session-key': MINE, 'x-kosmos-session-device': 'd-mine' } };
    assert.match(MINE, remote.KEEP_KEY, 'the fixture is not a k1. id, so this would pass for the wrong reason');
    assert.equal(removeKeepKey(req, true), null);
    assert.equal(asked, 0, 'the tunnel was read for a request that names no key here');
  } finally { remote.connectorCapabilities = realCaps; }
});
