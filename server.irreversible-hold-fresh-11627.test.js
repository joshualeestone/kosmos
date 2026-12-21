'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#11627 slice 3 through the real server: a board started on a FRESH data root with no throwaway flag settles the
 * hold ON at start. It also proves nothing at load time writes an earlier-run file (ping.json and the rest) before the
 * decision, which would quietly make every new install read as an old one.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-irrevswitch-fresh-')));
const mk = (n) => { const d = path.join(SANDBOX, n); fs.mkdirSync(d, { recursive: true }); return d; };
process.env.AGENT_WORKFORCE_HOME = mk('home');
process.env.AGENT_WORKFORCE_DATA = mk('data');
process.env.AGENT_WORKFORCE_WORKERS = mk('workers');
process.env.AGENT_WORKFORCE_PROJECTS = mk('projects');
process.env.AGENT_WORKFORCE_LAUNCH = mk('launch');
process.env.AGENT_WORKFORCE_SYSTEMD_DIR = path.join(process.env.AGENT_WORKFORCE_LAUNCH, 'systemd', 'user');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
delete process.env.AGENT_WORKFORCE_DRY_RUN;   // a fresh install, not a throwaway board
delete process.env.KOSMOS_IRREVERSIBLE_HOLD_DEFAULT;

const test = require('node:test');
const assert = require('node:assert/strict');
const store = require('./engine/store');
const setting = require('./engine/irreversiblehold-setting');
const before = setting.EARLIER_RUN.filter((n) => fs.existsSync(path.join(store.ROOT, n)));
const { start, server } = require('./server');
const afterLoad = setting.EARLIER_RUN.filter((n) => fs.existsSync(path.join(store.ROOT, n)));

test.before(async () => { await start(0); });
test.after(() => {
  try { server.close(); } catch { /* best effort */ }
  fs.rmSync(SANDBOX, { recursive: true, force: true });
});

test('#11627 slice 3: a fresh install with no throwaway flag is settled ON at start', () => {
  assert.deepEqual(before, [], 'CONTROL: the sandbox started with an earlier-run file');
  assert.deepEqual(afterLoad, [], 'loading the server wrote an earlier-run file before start');
  assert.deepEqual(setting.read(), { on: true, ok: true });
});
