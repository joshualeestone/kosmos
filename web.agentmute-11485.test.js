'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#11485: on the page, a muted agent's direct message (its dmUnread rising) makes no Mac notice and no pop, while
 * its count is still recorded, so unmuting later does not ring what arrived meanwhile. The two page functions are
 * lifted from web/index.html and run with stubs; each arm has a control showing the same rise does notify unmuted.
 *
 *   node --test web.agentmute-11485.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const nodePath = require('node:path');
const os = require('node:os');
const SANDBOX = fs.realpathSync(fs.mkdtempSync(nodePath.join(os.tmpdir(), 'agentmute-')));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_LAUNCH = nodePath.join(SANDBOX, 'launch-jobs');   // kosmos#10167: never this computer's real launch jobs
const page = require('./test-support/page');
const fleet = require('./test-support/fleet');

const PAGE = fs.readFileSync(nodePath.join(__dirname, 'web', 'index.html'), 'utf8');
const SCRIPT = page.scriptOf(PAGE);

const rises = new Function(page.lift(SCRIPT, 'macNoticeRises') + '\nreturn macNoticeRises;')();
// Real agent cards from the board (fleet), with the two fields under test set on a copy.
const BOARD = fleet.install([fleet.agent('ada'), fleet.agent('bo')]);
const CARDS = Object.fromEntries(['ada', 'bo'].map((n) => [n, BOARD.agents.find((c) => c.name === n)]));
fleet.restore();
const row = (who, n, extra = {}) => ({ ...CARDS[who], dmUnread: n, ...extra });
const rise = (who) => ({ session: CARDS[who].sessionName, agent: CARDS[who].name });

test('#11485 Mac notice: a muted agent\'s rise is recorded but is no notice; unmuted it is one', () => {
  const first = rises(null, [row('ada', 0), row('bo', 0, { notify: 'muted' })]);
  const r = rises(first.next, [row('ada', 1), row('bo', 1, { notify: 'muted' })]);
  assert.deepEqual(r.rises, [rise('ada')], 'CONTROL (ada) or the mute (bo) is wrong');
  assert.equal(r.next.get(CARDS.bo.sessionName), 1, 'the muted agent\'s count was not recorded');
  // Unmuted after that: the message that arrived while muted is not a rise; the next one is.
  assert.deepEqual(rises(r.next, [row('ada', 1), row('bo', 1)]).rises, [], 'unmuting rang what arrived while muted');
  assert.deepEqual(rises(r.next, [row('ada', 1), row('bo', 2)]).rises, [rise('bo')], 'an unmuted agent\'s rise was no notice');
});

function ringer() {
  const pops = [];
  const make = new Function('pops', [
    'var CURRENT = null; var AGENT_DM_SEEN = null; var BUBBLE_LAST = 0;',
    'function soundMasterOn() { return true; } function soundIsQuietedByDnd() { return false; }',
    'function playBubblePop() { pops.push(1); }',
    page.lift(SCRIPT, 'ringNewAgentMessages'),
    'return { ring: ringNewAgentMessages, clear: () => { BUBBLE_LAST = 0; } };',
  ].join('\n'));
  return { pops, ...make(pops) };
}

test('#11485 sound: a muted agent\'s rise makes no pop; the same rise unmuted does', () => {
  const muted = ringer();
  muted.ring([row('bo', 0, { notify: 'muted' })]);
  muted.ring([row('bo', 1, { notify: 'muted' })]);
  assert.equal(muted.pops.length, 0, 'a muted agent popped');
  const control = ringer();
  control.ring([row('bo', 0)]);
  control.ring([row('bo', 1)]);
  assert.equal(control.pops.length, 1, 'CONTROL: an unmuted agent\'s rise did not pop');
  // The muted one's baseline moved: unmuted now, the count it already had is not a pop.
  muted.clear();
  muted.ring([row('bo', 1)]);
  assert.equal(muted.pops.length, 0, 'unmuting popped for what arrived while muted');
});

test('#11485 the chat header carries the mute button, off by default', () => {
  const m = PAGE.match(/<button class="mutebtn" id="d-mute"[^>]*>/);
  assert.ok(m, 'the mute button is missing from the chat header');
  assert.match(m[0], /aria-pressed="false"/);
  assert.match(m[0], /aria-label="Mute this agent's notifications"/);
  // Beside read-aloud, in the same header row.
  const conv = PAGE.indexOf('id="d-conv"');
  const mute = PAGE.indexOf('id="d-mute"');
  assert.ok(conv > -1 && mute > conv && mute - conv < 2000, 'the mute button is not beside read-aloud');
});

test('#11485 a late poll with the old level does not undo a press: the chosen level is held, then the row decides', () => {
  const make = new Function('now', [
    'var AGENT_MUTE_HELD = new Map(); var AGENT_MUTE_HOLD_MS = 8000;',
    'var Date = { now: () => now.t };',
    page.lift(SCRIPT, 'agentMutedNow'),
    'return { muted: agentMutedNow, hold: (name, notify) => { AGENT_MUTE_HELD.set(name, { notify, at: now.t }); } };',
  ].join('\n'));
  const now = { t: 1000000 };
  const m = make(now);
  const late = row('ada', 0);   // a status answer written before the save: no notify on it
  assert.equal(m.muted(late), false, 'CONTROL: with nothing held, the row decides');
  m.hold(CARDS.ada.sessionName, 'muted');
  assert.equal(m.muted(late), true, 'a late row undid the press');
  assert.equal(m.muted(row('bo', 0)), false, 'the hold leaked onto another agent');
  // A second agent pressed within the window keeps the first one's hold.
  m.hold(CARDS.bo.sessionName, 'muted');
  assert.equal(m.muted(late), true, 'pressing a second agent dropped the first one\'s hold');
  assert.equal(m.muted(row('bo', 0)), true, 'the second press was not held');
  now.t += 8001;
  assert.equal(m.muted(late), false, 'the hold never ended, so the board could never correct the page');
});

test('#11485 just after a mute press, a late row without the flag still makes no pop and no Mac notice', () => {
  const run = (held) => {
    const pops = [];
    const make = new Function('pops', 'held', [
      'var CURRENT = null; var AGENT_DM_SEEN = null; var BUBBLE_LAST = 0;',
      'var AGENT_MUTE_HELD = held; var AGENT_MUTE_HOLD_MS = 8000;',   // a Map, as the page keeps it
      'function soundMasterOn() { return true; } function soundIsQuietedByDnd() { return false; }',
      'function playBubblePop() { pops.push(1); }',
      page.lift(SCRIPT, 'agentMutedNow'),
      page.lift(SCRIPT, 'ringNewAgentMessages'),
      page.lift(SCRIPT, 'macNoticeRises'),
      'return { ring: ringNewAgentMessages, rises: macNoticeRises };',
    ].join('\n'));
    const f = make(pops, held);
    f.ring([row('bo', 0)]); f.ring([row('bo', 1)]);   // late rows: no notify on them
    const first = f.rises(null, [row('bo', 0)]);
    return { pops: pops.length, notices: f.rises(first.next, [row('bo', 1)]).rises.length };
  };
  assert.deepEqual(run(new Map()), { pops: 1, notices: 1 }, 'CONTROL: with nothing held the late row rings');
  assert.deepEqual(run(new Map([[CARDS.bo.sessionName, { notify: 'muted', at: Date.now() }]])), { pops: 0, notices: 0 }, 'a late row rang through a mute just pressed');
});

test('#11485 while one agent\'s save is slow, another agent\'s bell still saves', async () => {
  const puts = [];
  const make = new Function('puts', [
    'var CURRENT = null; var LAST = [];',
    'var AGENT_MUTE_INFLIGHT = new Set(); var AGENT_MUTE_HELD = new Map(); var AGENT_MUTE_HOLD_MS = 8000;',
    'var button = { disabled: false, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, title: "" };',
    'var document = { getElementById: () => button };',
    'function msgToast() {} function repaintAgentOrder() {}',
    // A's save never answers; B's answers ok.
    'function fetch(url, init) { const body = JSON.parse(init.body); puts.push(body.name); return body.name.startsWith("ada") ? new Promise(() => {}) : Promise.resolve({ ok: true }); }',
    page.lift(SCRIPT, 'agentMutedNow'),
    page.lift(SCRIPT, 'agentMuteRow'),
    page.lift(SCRIPT, 'agentMutePaint'),
    page.lift(SCRIPT, 'agentMuteToggle'),
    'return { open: (a) => { CURRENT = a; agentMutePaint(); }, press: agentMuteToggle, button, held: AGENT_MUTE_HELD };',
  ].join('\n'));
  const f = make(puts);
  const ada = row('ada', 0), bo = row('bo', 0);
  f.open(ada); f.press();                          // A's save hangs
  assert.equal(f.button.disabled, true, 'CONTROL: the open agent\'s button was not disabled during its own save');
  f.open(bo);
  assert.equal(f.button.disabled, false, 'another agent\'s button stayed disabled');
  await f.press();
  assert.deepEqual(puts, [CARDS.ada.sessionName, CARDS.bo.sessionName], 'the second agent\'s press sent nothing');
  assert.equal(f.held.get(CARDS.bo.sessionName).notify, 'muted');
});
