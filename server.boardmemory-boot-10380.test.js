'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#10380: a real board boot (server.js run as the program, PORT=0, fully sandboxed) writes its memory line to
 * stdout, which is the board's log (launchd's board.log on the Mac; engine/win32boardlog.js's file on a task-started
 * Windows board). This exercises the require.main path, which tests that call start() never reach.
 *   node --test server.boardmemory-boot-10380.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { runUntilBanner, whyNoBanner } = require('./test-support/board-child');

const REPO = __dirname;

test('#10380: a booted board writes its memory line to its log, after its start line', async () => {
  const sb = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-mem-10380-'));
  fs.writeFileSync(path.join(sb, 'panes.txt'), '');
  const child = spawn(process.execPath, [...require('./test-support/faketmux-win').childArgs(), path.join(REPO, 'server.js')], {   // kosmos#8378
    env: {
      ...process.env,
      PORT: '0',
      AGENT_WORKFORCE_DATA: path.join(sb, 'data'),
      AGENT_WORKFORCE_WORKERS: path.join(sb, 'workers'),
      AGENT_WORKFORCE_LAUNCH: path.join(sb, 'launch'),
      AGENT_WORKFORCE_PROJECTS: path.join(sb, 'projects'),
      AGENT_WORKFORCE_TMUX_BIN: path.join(REPO, 'test-support', 'fake-tmux.sh'),   // never the real tmux and fleet
      AGENT_WORKFORCE_FAKE_PANES: path.join(sb, 'panes.txt'),
      AGENT_WORKFORCE_DRY_RUN: '1',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const r = await runUntilBanner(child, { settleMs: 1000 });
  assert.equal(r.dead, true, 'the board was still running, so deleting its sandbox now would race it');
  assert.match(r.out, /Kosmos on http/, whyNoBanner(r, 'the board must start'));
  const at = r.out.indexOf('Kosmos on http');
  const mem = /board memory: \d+ MiB resident \(compressed pages not counted\); JavaScript heap \d+ of \d+ MiB; outside the heap \d+ MiB, of it buffers \d+ MiB/.exec(r.out.slice(at));
  assert.ok(mem, 'no memory line after the start line; stdout was:\n' + r.out.slice(-1500));
});
