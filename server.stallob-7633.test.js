'use strict';

/**
 * kosmos#7633: the stall push skips an agent only when the own-bounds sweep TOLD the person, within a day, that its idle
 * nudge gave up (server.js ownBoundTold). A give-up whose push did not go out, another helper's give-up, or one told
 * more than a day ago leaves the stall push to go.
 *
 *   node --test server.stallob-7633.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-7633ob-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_FAKE_PANES = path.join(SANDBOX, 'panes.txt');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
fs.writeFileSync(path.join(SANDBOX, 'panes.txt'), '');

const server = require('./server');
const store = require('./engine/store');
const ds = require('./engine/deliverystreak');
const fleet = require('./test-support/fleet');

test.after(() => { fleet.restore(); fs.rmSync(SANDBOX, { recursive: true, force: true }); });

test('kosmos#7633: only an idle-nudge give-up the person was told about within a day holds the stall push', () => {
  const told = server._ownBoundToldForTest;
  const pushed = server._ownboundsPushedForTest;
  const card = fleet.install([fleet.agent('s-ob')]).card('s-ob');
  const key = store.safeKey(card.sessionName);
  const now = Date.now();
  pushed.clear();
  assert.equal(told(card, now), null, 'a give-up that was never pushed held the stall push');
  pushed.set(key, { at: now - 60000, cls: 'nudge' });
  assert.deepEqual(told(card, now), { raised: true }, 'CONTROL: a nudge give-up told a minute ago holds it');
  pushed.set(key, { at: now - 60000, cls: 'quota' });
  assert.equal(told(card, now), null, 'a quota give-up (not the same problem) held the stall push');
  pushed.set(key, { at: now - ds.PUSH_GAP_MS - 1000, cls: 'nudge' });
  assert.equal(told(card, now), null, 'a nudge give-up told more than a day ago held the daily stall reminder');
  pushed.set(key, { at: now + 60 * 60000, cls: 'nudge' });
  assert.equal(told(card, now), null, 'a record from the future held it');
  pushed.clear();
});

test('kosmos#7633: the own-bounds push is recorded only when it went out, and taken back when it did not arrive', () => {
  const src = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
  assert.match(src, /const sent = phonenotify\.happened\(\{ kind: 'needs_you', id: 'ownbounds:'/);
  assert.match(src, /onResult: \(ok\) => \{ if \(ok === false && \(ownboundsPushed\.get\(key\) \|\| \{\}\)\.at === at\) ownboundsPushed\.delete\(key\); \}/);
  assert.match(src, /if \(sent === true\) ownboundsPushed\.set\(key, \{ at, cls: it\.cls \}\);/);
  assert.match(src, /ownBound: \(c\) => ownBoundTold\(c\) \}\);/, 'the stall push does not ask ownBoundTold');
});
