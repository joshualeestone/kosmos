'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/* kosmos#9701: every card on the board carries `reason`, a stable code for why it is in its state (null when there is
   none). The promote gate (tools/staging-agent-online-check.sh) reads the key's PRESENCE to know a board sends codes,
   then routes on the code instead of on the person-facing `because`. A card kind that drops the key would send that
   one card back to word matching, so both kinds are held here: a pane card and a paneless one. The trust prompt's own
   code is held in engine/status.test.js (#1629 and the real-snapshot #9701 test). Sandbox as
   status.cardnoinstallid-5995.test.js. */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-reasoncard-9701-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.on('exit', () => { try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ } });

const store = require('./store');
const sendertoken = require('./sendertoken');
const liveness = require('./liveness');
const fleet = require('../test-support/fleet');

test('#9701: a pane card and a paneless card both carry the reason key, null when there is no code', () => {
  store.writeProfile('mara', { role: 'researcher' });
  store.writeProfile('winbox', { role: 'operations' });
  assert.ok(sendertoken.mint('winbox'), 'the fixture could not mint a token');
  liveness.seen('winbox');
  const board = fleet.install([fleet.agent('mara', { state: 'working' })]);
  try {
    const pane = board.card('mara');
    const paneless = board.card('winbox');
    assert.ok(pane && paneless, 'CONTROL: both cards are on the board');
    assert.equal(pane.paneless, false, 'CONTROL: the first is a pane card');
    assert.equal(paneless.paneless, true, 'CONTROL: the second is a paneless card');
    for (const [label, card] of [['pane', pane], ['paneless', paneless]]) {
      assert.ok('reason' in card, `the ${label} card has no reason key, so a reader would take this board for an older one`);
      assert.equal(card.reason, null, `the ${label} card has a code it was never given`);
    }
  } finally { board.restore(); }
});
