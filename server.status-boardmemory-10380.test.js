'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#10380: GET /api/status carries the board's own memory (boardMemory: rss, heapUsed, heapTotal, external,
 * arrayBuffers, in MiB), so the split #10379 needed vmmap for is one read away. This boots a real, sandboxed board
 * (as server.status-platform-8959.test.js does) and reads its status.
 *   node --test server.status-boardmemory-10380.test.js
 */

const test = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-statusmem-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_FAKE_PANES = path.join(SANDBOX, 'panes.txt');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

require('./test-support/faketmux-win').serveOnWindows();   // kosmos#8378: fake tmux's reads on Windows, where its script cannot run
const { start, server } = require('./server');

let base;
test.before(async () => {
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
});

test('#10380 /api/status carries the board\'s own memory in whole MiB', async () => {
  const res = await fetch(base + '/api/status');
  assert.equal(res.status, 200);
  const st = await res.json();
  const m = st.boardMemory;
  assert.ok(m && typeof m === 'object', 'boardMemory is missing: ' + Object.keys(st).join());
  for (const k of ['rss', 'heapUsed', 'heapTotal', 'external', 'arrayBuffers']) assert.ok(Number.isInteger(m[k]) && m[k] >= 0, k + ' is ' + m[k]);
  assert.ok(m.rss > 0 && m.heapUsed <= m.heapTotal, JSON.stringify(m));
  // Control: this is the status payload, not some other answer.
  assert.ok('bootedAt' in st && 'platform' in st, Object.keys(st).join());
});

test.after(() => {
  try { server.close(); } catch { /* ignore */ }
  fs.rmSync(SANDBOX, { recursive: true, force: true });
});
