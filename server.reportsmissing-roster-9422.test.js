'use strict';
require('./test-support/tmpscope');   // kosmos#5334: this file's temp folders, removed when it exits
/* kosmos#9422 item 1 slice 3, review 1: the board's own snapshot carries reportsMissing onto the roster, so deleting the
   card's field fails here (the label tests feed it in by hand). Driven through the real producer (fleet.install, then
   status.snapshot) and the real safeRoster, as server.neverturned-roster-7786.test.js does.
     node --test server.reportsmissing-roster-9422.test.js */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const assert = require('node:assert');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-reportsmissing-9422-'));
process.env.HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-reportsmissing-9422-home-'));
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_CLAUDE_BIN = '/bin/echo';
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-reportsmissing-9422-proj-'));
process.env.AGENT_WORKFORCE_WORKERS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-reportsmissing-9422-work-'));
process.env.AGENT_WORKFORCE_LAUNCH = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-reportsmissing-9422-launch-'));
process.env.AGENT_WORKFORCE_SYSTEMD_DIR = path.join(process.env.AGENT_WORKFORCE_LAUNCH, 'systemd', 'user');
process.env.AGENT_WORKFORCE_HOME = process.env.HOME;
process.env.AGENT_WORKFORCE_GEMINI_HOME = path.join(process.env.HOME, '.gemini');
process.env.AGENT_WORKFORCE_CONFIG_ROOT = path.join(process.env.HOME, '.claude');
fs.mkdirSync(process.env.AGENT_WORKFORCE_GEMINI_HOME, { recursive: true });
fs.mkdirSync(path.join(process.env.AGENT_WORKFORCE_CONFIG_ROOT, 'projects'), { recursive: true });
process.on('exit', () => {
  for (const d of [SANDBOX, process.env.HOME, process.env.AGENT_WORKFORCE_PROJECTS, process.env.AGENT_WORKFORCE_WORKERS, process.env.AGENT_WORKFORCE_LAUNCH]) {
    try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* best effort */ }
  }
});

const { safeRoster } = require('./server');
const fleet = require('./test-support/fleet');
const selfreport = require('./engine/selfreport');
const observed = require('./engine/observed');

test('kosmos#9422: the roster carries reportsMissing from the card, and "Not started yet" gives way to it', (t) => {
  const b = fleet.install([fleet.agent('Cy', { state: 'idle' }), fleet.agent('Di', { state: 'idle' })]);
  t.after(() => b.restore());
  assert.equal(selfreport.record('Cy', { state: 'started', auto: true }).recorded, true, 'CONTROL: Cy launched');
  assert.equal(selfreport.record('Di', { state: 'started', auto: true }).recorded, true, 'CONTROL: Di launched');
  observed.saw(observed.PROVIDER.ANTHROPIC, 'Cy', observed.OUTCOME.OK, Date.now() - 60000);   // the board saw Cy working
  const rows = (safeRoster() || []).filter((a) => a.name === 'Cy' || a.name === 'Di');
  assert.equal(rows.length, 2, 'both agents are on the roster');
  const by = Object.fromEntries(rows.map((r) => [r.name, r]));
  assert.equal(by.Cy.state, 'idle', 'CONTROL: Cy reads idle');
  assert.equal(by.Cy.reportsMissing, true, 'seen working, no turn on record: its reports are not arriving');
  assert.equal(by.Cy.neverTurned, false, 'so not "Not started yet"');
  assert.equal(by.Di.reportsMissing, false, 'CONTROL: never seen working');
  assert.equal(by.Di.neverTurned, true, 'CONTROL: Di is a fresh agent, "Not started yet"');
});
