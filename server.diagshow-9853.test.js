'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#9853 (Josh's ruling on #9833, 12-03 4:34 PM: diagnostic messages off by default, the person's choice kept through
 * updates): the REAL /api/settings carries showDiagnostics. Off when never set, on once saved, stored in the board's own
 * settings (which an update does not touch), and a value that is not true or false is refused with nothing saved.
 * Sandboxed (fixture-discipline), as server.phonenotice-badge-9745.test.js is.
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-diagshow-9853-'));
const HOME = path.join(SANDBOX, 'home');
fs.mkdirSync(HOME, { recursive: true });
process.env.HOME = HOME;
process.env.AGENT_WORKFORCE_HOME = HOME;
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'kosmos-projects');
process.env.AGENT_WORKFORCE_CLAUDE_BIN = '/bin/echo';
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(os.tmpdir(), 'aw-ds9853-claude-' + process.pid + '.json');

const test = require('node:test');
const assert = require('node:assert/strict');
require('./test-support/faketmux-win').serveOnWindows();   // kosmos#8378
const { start, server } = require('./server');
const store = require('./engine/store');

let base;
test.before(async () => { await start(0); base = `http://127.0.0.1:${server.address().port}`; });
test.after(() => { try { server.closeAllConnections(); server.close(); } catch { /* going away */ } });

const get = async (p) => { const r = await fetch(base + p); return { status: r.status, json: await r.json() }; };
const post = async (p, body) => { const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, json: await r.json() }; };

test('kosmos#9853: showDiagnostics is off when never set, on once saved, kept in the board settings, and only true or false', async () => {
  assert.equal((await get('/api/settings')).json.showDiagnostics, false, 'never set reads off');
  const on = await post('/api/settings', { showDiagnostics: true });
  assert.equal(on.status, 200, JSON.stringify(on.json));
  assert.equal(on.json.showDiagnostics, true, 'the reply says what was stored');
  assert.equal((await get('/api/settings')).json.showDiagnostics, true, 'read back on');
  assert.equal(store.readSettings().showDiagnostics, true, 'stored in the board settings file');
  for (const bad of ['true', 1, null, { on: true }]) {
    const r = await post('/api/settings', { showDiagnostics: bad });
    assert.equal(r.status, 400, 'refused: ' + JSON.stringify(bad));
  }
  assert.equal((await get('/api/settings')).json.showDiagnostics, true, 'a refused value changed nothing');
  // Another setting saved alone keeps it (the store merges), so turning on the app icon count does not reset it.
  await post('/api/settings', { waitingBadge: false });
  assert.equal((await get('/api/settings')).json.showDiagnostics, true, 'another setting saved alone keeps it');
  assert.equal((await post('/api/settings', { showDiagnostics: false })).json.showDiagnostics, false, 'turned off again');
});
