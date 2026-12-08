'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#8669 follow-up: the card a task wake's tell reads. blockedAtPrompt is set by status.reconcileReport and copied
 * onto the card by status.snapshot; here both run for real (the report through selfreport.record, the card through the
 * fleet's real snapshot), so a lost copy or a misspelt field turns this red even though the sweep's own tests set the
 * field by hand. The held-screen arm runs the Windows capture (#5949) through a failed read: snapshot hands
 * reconcileReport an unknown reading in place of the held one, so the card carries screenRead 'remembered' and loses
 * blockedAtPrompt, which is what holds the tell. tellableCard's own remembered test is the second guard, checked here
 * on the same held card with the field put back.
 *
 *   node --test engine/blockedatprompt-8669.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');

const SANDBOX = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'blockedatprompt-8669-'));
process.env.AGENT_WORKFORCE_DATA = nodePath.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_LAUNCH = nodePath.join(SANDBOX, 'LaunchAgents');   // kosmos#10469: the plain nightly arm has no cut home, so without this the reads reach this computer's real launch jobs (kosmos#10167)
process.env.AGENT_WORKFORCE_WORKERS = nodePath.join(SANDBOX, 'workers');
process.on('exit', () => { try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ } });

const fleet = require('../test-support/fleet');
const selfreport = require('./selfreport');
const status = require('./status');
const taskwake = require('./taskwake');

test.beforeEach(() => { try { fs.rmSync(selfreport.DIR, { recursive: true, force: true }); } catch { /* fresh */ } });

const blocked = { state: 'blocked', on: 'a PR merging', owner: 'a colleague' };

/* The real card for one Mac fleet agent whose screen reads `screen`, after `report` (null for none). */
function cardWith(screen, report) {
  // state null: the fleet then checks nothing about the state (the report decides it); the screen is the fleet's own.
  const text = fleet.agent('ann', { state: screen }).screen;
  const agent = () => fleet.agent('ann', { state: null, screen: text });
  const b0 = fleet.install([agent()], { strict: false });
  const name = b0.agents.find((c) => c.sessionName === 'ann').name;
  b0.restore();
  try { fs.rmSync(selfreport.DIR, { recursive: true, force: true }); } catch { /* fresh */ }   // each call its own report
  if (report) assert.equal(selfreport.record(name, report).recorded, true);
  const b = fleet.install([agent()], { strict: false });
  try { return { ...b.card('ann') }; } finally { b.restore(); }
}

test('#8669 follow-up: the agent\'s own blocked report over a screen at its prompt reaches the card as blockedAtPrompt', () => {
  const c = cardWith('idle', blocked);
  assert.equal(c.state, 'blocked');
  assert.equal(c.blockedAtPrompt, true);
  assert.equal(taskwake.tellableCard(c), true, 'the wake\'s tell may type into it');
});

test('#8669 follow-up CONTROLS: a busy screen, the hook\'s automatic report, a question and no report do not carry it', () => {
  const busy = cardWith('working', blocked);
  assert.equal(busy.state, 'blocked', 'CONTROL: the report still decides the state');
  assert.equal(busy.blockedAtPrompt, false);
  assert.equal(taskwake.tellableCard(busy), false);
  const auto = cardWith('idle', { ...blocked, auto: true });
  assert.equal(auto.state, 'blocked', 'CONTROL: an automatic blocked report blocks the card too');
  assert.equal(auto.blockedAtPrompt, false);
  const asked = cardWith('idle', { state: 'needs_you', because: 'which one?' });
  assert.equal(asked.state, 'needs_you');
  assert.equal(asked.blockedAtPrompt, false);
  const none = cardWith('idle', null);
  assert.equal(none.state, 'idle', 'CONTROL: no report reads the screen');
  assert.equal(none.blockedAtPrompt, false);
  assert.equal(taskwake.tellableCard(none), true, 'CONTROL: an idle card is tellable as before');
});

test('#8669 follow-up: a blocked card whose screen reading is remembered (a failed Windows read) is not told', () => {
  const win32capture = require('./win32capture');
  const win32roster = require('./win32roster');
  const live = (sessionId, st) => ({ pid: 1, cwd: '/w', kind: 'interactive', startedAt: 1, sessionId, name: 'cwd-' + sessionId, status: st });
  const record = { read: () => ({ 'sid-b': { name: 'bob', runner: 'claude' } }) };
  let answer = [live('sid-b', 'idle')];
  let t = 1000;
  const run = () => answer;
  status.setPaneSource(win32roster.make({ run, record, now: () => t }));
  status.setPaneCapture(win32capture.make({ run, record, now: () => t, ttlMs: 1000, log: () => {} }));
  try {
    const bob = () => status.snapshot().agents.find((x) => x.sessionName === 'bob');
    const first = bob();
    assert.ok(first, 'CONTROL: bob is on the board');
    assert.equal(selfreport.record(first.name, blocked).recorded, true);
    t += 5000;
    const fresh = bob();
    assert.equal(fresh.state, 'blocked');
    assert.equal(fresh.blockedAtPrompt, true, 'CONTROL: a fresh look at its prompt carries the field');
    assert.equal(status.stateIsRemembered(fresh), false);
    answer = null;   // the read fails: the capture holds the last good screen
    t += 5000;
    const held = bob();
    assert.equal(held.state, 'blocked');
    assert.equal(held.screenRead, 'remembered', 'the card says its screen reading is held');
    assert.equal(held.blockedAtPrompt, false, 'a failed read is not a look at the prompt: the field is dropped');
    assert.equal(taskwake.tellableCard(held), false, 'a remembered prompt waits for a fresh look');
    assert.equal(taskwake.tellableCard({ ...held, blockedAtPrompt: true }), false,
      'the remembered guard alone holds it too, if the field were ever carried over');
  } finally {
    status.setPaneSource(null);
    status.setPaneCapture(null);
  }
});
