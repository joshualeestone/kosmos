'use strict';
require('../test-support/tmpscope');   // kosmos#5334: this process's temp folders, removed when it exits
/* kosmos#9422 item 1 slice 3: an agent whose reports to Kosmos are not arriving is said on its card. The signal: its own
   record holds a launch and no turn (selfreport.turnTakenOf false) while this board has itself seen it working
   (observed.lastOk, which the board's sweep sets when the pane shows a turn in progress). Pins the card field
   (status.reportsMissingOf), that "Not started yet" gives way to it, and the word on the page and in engine/cardlabel.js.
     node --test engine/reportsmissing-9422.test.js */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
process.env.AGENT_WORKFORCE_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-reportsmissing-'));

const test = require('node:test');
const assert = require('node:assert/strict');
const selfreport = require('./selfreport');
const status = require('./status');
const observed = require('./observed');
const cardlabel = require('./cardlabel');
const page = require('../test-support/page');

const IDLE = { state: 'idle' };
const pane = (name, extra) => ({ name, session: name, claim: name, runner: 'claude', ...extra });
/* Each test uses its own agent names: turnTakenOf keeps a true per name. */
function rows(name, list) {
  fs.mkdirSync(selfreport.DIR, { recursive: true });
  fs.writeFileSync(selfreport.fileFor(name), list.map((r, i) =>
    JSON.stringify({ v: 1, at: new Date(Date.parse('2026-11-29T10:00:00Z') + i * 1000).toISOString(), ...r })).join('\n') + '\n');
}
const seenWorking = (name) => observed.saw(observed.PROVIDER.ANTHROPIC, name, observed.OUTCOME.OK, Date.parse('2026-11-29T11:00:00Z'));

test('reportsMissingOf: a launch and no turn on record, while the board has seen it working', () => {
  rows('quiet-worker', [{ state: 'started', by: 'auto' }]);
  assert.equal(status.reportsMissingOf(pane('quiet-worker'), IDLE), false, 'CONTROL: not seen working yet, so it may simply not have started');
  seenWorking('quiet-worker');
  assert.equal(status.reportsMissingOf(pane('quiet-worker'), IDLE), true);
  assert.equal(status.neverTurnedOf(pane('quiet-worker'), IDLE), false, 'it has worked, so never "Not started yet"');
  // Review 1: only an idle card. A working card may be the first turn whose prompt report is still landing, and any
  // other state's word says more.
  for (const state of ['working', 'needs_you', 'auth_failed', 'restarting']) {
    assert.equal(status.reportsMissingOf(pane('quiet-worker'), { state }), false, state + ' keeps its own word');
  }
  assert.equal(status.reportsMissingOf(pane('quiet-worker')), false, 'no card status, no answer');

  rows('reporting', [{ state: 'started', by: 'auto' }, { state: 'working', by: 'auto' }]);
  seenWorking('reporting');
  assert.equal(status.reportsMissingOf(pane('reporting'), IDLE), false, 'CONTROL: a turn on record, so its reports arrive');

  rows('fresh', [{ state: 'started', by: 'auto' }]);
  assert.equal(status.neverTurnedOf(pane('fresh'), IDLE), true, 'CONTROL: launched, never seen working: still "Not started yet"');
});

test('reportsMissingOf: only Claude Code, only ours, and nothing from a record with no launch', () => {
  for (const runner of ['grok', 'codex', 'gemini']) {
    rows('other-' + runner, [{ state: 'started', by: 'auto' }]);
    seenWorking('other-' + runner);
    assert.equal(status.reportsMissingOf(pane('other-' + runner, { runner }), IDLE), false, runner + ': this board records no observation that pairs with its hook');
  }
  rows('stranger', [{ state: 'started', by: 'auto' }]);
  seenWorking('stranger');
  assert.equal(status.reportsMissingOf({ name: 'stranger', session: 'stranger', claim: '' }, IDLE), false, 'not ours');
  seenWorking('no-record');
  assert.equal(status.reportsMissingOf(pane('no-record'), IDLE), false, 'no record at all says nothing (turnTakenOf null)');
  observed.forgetAgent('stranger');
  rows('forgotten', [{ state: 'started', by: 'auto' }]);
  seenWorking('forgotten');
  observed.forgetAgent('forgotten');
  assert.equal(status.reportsMissingOf(pane('forgotten'), IDLE), false, 'an agent made again under the name starts with nothing seen');
});

test('the card says "Not reporting", calm, on an idle card, on the page and in engine/cardlabel.js, ahead of the screen\'s word', () => {
  const SCRIPT = page.scriptOf(fs.readFileSync(path.join(__dirname, '..', 'web', 'index.html'), 'utf8'));
  const src = page.lift(SCRIPT, 'stateCopyOf');
  assert.match(src, /if \(a && a\.state === 'idle' && a\.reportsMissing === true\) return \{ label: 'Not reporting', attn: false \};/);
  assert.ok(src.indexOf('a.reportsMissing === true') < src.indexOf('a.neverTurned === true'), 'ahead of "Not started yet"');
  // Review 2: run the page's own function, not only read it. Its other branches reach helpers this test does not lift,
  // so only cards that return before them are asked.
  const stateCopyOf = new Function(src + '\nreturn stateCopyOf;')();
  assert.deepEqual(stateCopyOf({ state: 'idle', reportsMissing: true }), { label: 'Not reporting', attn: false });
  assert.deepEqual(stateCopyOf({ state: 'idle', reportsMissing: true, neverTurned: true }), { label: 'Not reporting', attn: false }, 'ahead of "Not started yet"');
  assert.deepEqual(stateCopyOf({ state: 'idle', neverTurned: true }), { label: 'Not started yet', attn: false }, 'CONTROL: the #7786 word');
  assert.deepEqual(stateCopyOf({ state: 'idle', reportsMissing: true, deliveryStall: { since: 1 } }), { label: 'Messages stuck', attn: true }, 'a stuck message still outranks it');
  assert.equal(typeof cardlabel.labelOf, 'function', 'CONTROL: the engine copy is reachable');
  assert.equal(cardlabel.labelOf({ state: 'idle', running: true, reportsMissing: true }), 'Not reporting');
  assert.notEqual(cardlabel.labelOf({ state: 'idle', running: true }), 'Not reporting', 'CONTROL: idle without it');
  assert.notEqual(cardlabel.labelOf({ state: 'working', running: true, reportsMissing: true }), 'Not reporting', 'only an idle card says it');
  assert.equal(cardlabel.labelOf({ state: 'idle', running: true, neverTurned: true }), 'Not started yet', 'CONTROL: the #7786 word stands alone');
});
