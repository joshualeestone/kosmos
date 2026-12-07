'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#10274: the documents route passes the first-seen order to the tile (no ?limit=) and not to View All
 * (?limit=500). Sandboxed as server.tokenwriter-8320.test.js is.   node --test server.firstseen-10274.test.js */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-firstseen-route-10274-'));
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

const test = require('node:test');
const assert = require('node:assert/strict');
const { start, server } = require('./server');

let base;
test.before(async () => { await start(0); base = `http://127.0.0.1:${server.address().port}`; });
test.after(async () => { server.closeAllConnections(); server.close(); fs.rmSync(SANDBOX, { recursive: true, force: true }); });

const projects = require('./engine/projects');
const docs = async (id, q) => (await fetch(base + `/api/project/${id}/documents${q || ''}`)).json();

test('kosmos#10274: the tile (no ?limit=) shows a file copied in with an old date; View All keeps modified order', async () => {
  const folder = path.join(process.env.AGENT_WORKFORCE_PROJECTS, 'reports');
  fs.mkdirSync(folder, { recursive: true });
  projects.writeAll([...projects.readAll(), { id: 'fs-p', name: 'Reports', folder, agents: [], tasks: [] }]);
  const recent = Date.parse('2026-12-06T17:00:00Z');
  for (let i = 1; i <= 11; i++) {
    const f = path.join(folder, 'recent-' + String(i).padStart(2, '0') + '.txt');
    fs.writeFileSync(f, 'x');
    fs.utimesSync(f, new Date(recent + i * 1000), new Date(recent + i * 1000));
  }
  const first = await docs('fs-p');
  assert.equal(first.files.length, 10, 'CONTROL: the tile cuts at ten');
  await new Promise((r) => setTimeout(r, 5));
  const copied = path.join(folder, 'finished-report.pdf');
  fs.writeFileSync(copied, 'pdf');
  fs.utimesSync(copied, new Date('2023-01-15T09:00:00Z'), new Date('2023-01-15T09:00:00Z'));
  const tile = await docs('fs-p');
  assert.equal(tile.files[0].name, 'finished-report.pdf', JSON.stringify(tile.files.map((f) => f.name)));
  const all = await docs('fs-p', '?limit=500');
  assert.equal(all.files.length, 12);
  assert.equal(all.files[all.files.length - 1].name, 'finished-report.pdf', 'View All keeps modified-time order');
});
