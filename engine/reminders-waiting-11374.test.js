'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#11374: a due reminder reaches an agent that is waiting on a person or on something else, and leaves its
 * question standing. The cards are real: the report goes through selfreport.record and the card through the fleet's
 * snapshot, so a lost field turns this red. Before the fix the sweep took only a card whose state is idle.
 *
 *   node --test engine/reminders-waiting-11374.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');

const SANDBOX = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'reminders-waiting-11374-'));
process.env.AGENT_WORKFORCE_DATA = nodePath.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_PROJECTS = nodePath.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_LAUNCH = nodePath.join(SANDBOX, 'LaunchAgents');
process.env.AGENT_WORKFORCE_WORKERS = nodePath.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = nodePath.join(SANDBOX, 'claude.json');
process.on('exit', () => { try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ } });

const fleet = require('../test-support/fleet');
const selfreport = require('./selfreport');
const status = require('./status');
const rem = require('./reminders');

const T0 = Date.parse('2026-12-17T11:00:00Z');
const MIN = 60e3;
const DELIVERY = { PLACED: 'placed', UNCONFIRMED: 'unconfirmed', COULD_NOT: 'could_not' };
const QUESTION = { state: 'needs_you', because: 'which plan should I use?' };

test.beforeEach(() => {
  fs.rmSync(selfreport.DIR, { recursive: true, force: true });
  fs.rmSync(rem.fileFor(), { force: true });
});

/* The real card for one Mac fleet agent whose screen reads `screen`, after `report`. */
function cardWith(screen, report) {
  const text = fleet.agent('ann', { state: screen }).screen;
  const agent = () => fleet.agent('ann', { state: null, screen: text });   // the report decides the state
  fs.rmSync(selfreport.DIR, { recursive: true, force: true });
  assert.equal(selfreport.record('ann', report).recorded, true);
  const b = fleet.install([agent()], { strict: false });
  try { return { ...b.card('ann') }; } finally { b.restore(); }
}

/* Two passes a minute apart with no idle report, as the board's tick makes them: the first only sees the agent. */
function twoPasses(card) {
  const name = card.sessionName;
  fs.rmSync(rem.fileFor(), { force: true });
  rem.add(name, { when: { in: '2m' }, text: 'check PR 41' }, T0);
  const typed = [];
  const idleSeen = new Map();
  let results = [];
  for (const now of [T0 + 2 * MIN, T0 + 3 * MIN]) {
    ({ results } = rem.sweep({ now, roster: [card], allowed: true, DELIVERY, idleSeen, idleSince: () => null,
      deliver: (session, text) => { typed.push([session, text]); return { state: 'placed' }; } }));
  }
  return { typed, last: results[0], reminder: rem.listFor(name, T0 + 3 * MIN)[0] };
}

test('#11374: a due reminder is typed into an agent whose own question waits on the person, and says it is no answer', () => {
  const card = cardWith('idle', QUESTION);
  assert.equal(card.state, 'needs_you', 'CONTROL: the question decides the card');
  const r = twoPasses(card);
  assert.deepEqual(r.typed, [['ann', 'Kosmos: a reminder you set 3 minutes ago (r1): check PR 41'
    + ' (Your question to the person is still open; this is not their answer.)']]);
  assert.equal(r.reminder.state, 'fired');
});

test('#11374: a question held until the person is back, and the agent\'s own blocked report, are reached too', () => {
  assert.equal(twoPasses(cardWith('idle', { ...QUESTION, held: true })).typed.length, 1, 'a held question');
  const blocked = cardWith('idle', { state: 'blocked', on: 'a PR merging', owner: 'a colleague' });
  assert.equal(blocked.state, 'blocked', 'CONTROL');
  const r = twoPasses(blocked);
  assert.deepEqual(r.typed, [['ann', 'Kosmos: a reminder you set 3 minutes ago (r1): check PR 41']], 'no words about a question');
});

test('#11374: the turn a reminder starts and ends leaves the question standing', () => {
  cardWith('idle', QUESTION);
  selfreport.record('ann', { state: 'working', auto: true });   // what the hooks send when the typed line starts a turn
  selfreport.record('ann', { state: 'idle', auto: true });      // and when it ends
  const after = selfreport.read('ann');
  assert.equal(after.state, 'needs_you');
  assert.equal(after.because, QUESTION.because);
});

test('#11374 CONTROLS: held, with no try counted, while a turn runs or a prompt is open on the screen', () => {
  const held = (card, why) => {
    const r = twoPasses(card);
    assert.deepEqual(r.typed, [], why);
    assert.equal(r.last.act, 'held', why);
    assert.equal(r.reminder.tries, 0, why);
  };
  const busy = cardWith('working', QUESTION);
  assert.equal(busy.state, 'needs_you', 'CONTROL: the question still decides the card');
  held(busy, 'a turn is running');
  const auto = cardWith('idle', { ...QUESTION, auto: true });
  assert.equal(auto.state, 'needs_you', 'CONTROL: an automatic report asks for the person too');
  held(auto, 'an automatic needs_you is a permission prompt');
  const asking = cardWith('needs_you', QUESTION);
  assert.equal(asking.state, 'needs_you', 'CONTROL');
  held(asking, 'a question is open on its screen');
  const good = cardWith('idle', QUESTION);
  held({ ...good, screenRead: 'remembered' }, 'a remembered screen');
  held({ ...good, isNamedOurs: false }, 'not our agent');
  held({ ...good, swarm: { active: false } }, 'a switched-off swarm');
  assert.equal(twoPasses(good).typed.length, 1, 'CONTROL: the same card, unchanged, is typed into');
});

test('#11374: a Windows agent with a question, whose stream reads idle, is reached; a failed read is not', () => {
  const win32capture = require('./win32capture');
  const win32roster = require('./win32roster');
  const record = { read: () => ({ 'sid-b': { name: 'bob', runner: 'claude' } }) };
  let answer = [{ pid: 1, cwd: '/w', kind: 'interactive', startedAt: 1, sessionId: 'sid-b', name: 'cwd-b', status: 'idle' }];
  let t = 1000;
  const run = () => answer;
  status.setPaneSource(win32roster.make({ run, record, now: () => t }));
  status.setPaneCapture(win32capture.make({ run, record, now: () => t, ttlMs: 1000, log: () => {} }));
  try {
    const bob = () => status.snapshot().agents.find((x) => x.sessionName === 'bob');
    assert.ok(bob(), 'CONTROL: bob is on the board');
    assert.equal(selfreport.record('bob', QUESTION).recorded, true);
    t += 5000;
    const card = bob();
    assert.equal(card.state, 'needs_you');
    assert.equal(card.reachedByChannel, true, 'CONTROL: this is the Windows path');
    assert.equal(twoPasses(card).typed.length, 1);
    answer = null;   // the read fails: the capture holds the last good reading
    t += 5000;
    const remembered = bob();
    assert.equal(remembered.state, 'needs_you');
    assert.deepEqual(twoPasses(remembered).typed, [], 'a remembered reading waits for a fresh look');
  } finally {
    status.setPaneSource(null);
    status.setPaneCapture(null);
  }
});
