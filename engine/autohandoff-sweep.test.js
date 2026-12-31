'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
const test = require('node:test');
const assert = require('node:assert/strict');
const { sweepOnce, handoffPathFor } = require('./autohandoff-sweep');
const autohandoff = require('./autohandoff'); // Mona's committed decision core, consumed not modified
const { DELIVERY } = require('./chat');

/* #1724 integration. The sweep composes Mona's autohandoff.shouldPrompt over the
 * board's per-agent context fill and injects a handoff prompt when an agent
 * crosses a fill band -- and, per Splinter's measured finding, advances the band
 * ONLY on a confirmed (PLACED) delivery, so an inject that never submitted is
 * retried rather than silencing the agent. The fill % is the variable under
 * test, so the rows are synthetic (shorthand, not a hand-built card): the real
 * board emits exactly this `context.percent` (status.js readContext). */

const agentAt = (sessionName, percent) => ({ sessionName, context: { percent } });
const bare = (sessionName) => ({ sessionName }); // an agent the board could not read context for
const pathFor = (k) => '/handoffs/' + k + '.md';

// A deliver stub returning a fixed verdict, recording its calls.
function scriptedDeliver(state) {
  const calls = [];
  return { calls, fn: (session, text) => { calls.push({ session, text }); return { state }; } };
}

const ON = { enabled: true, threshold: 85 };

test('an agent over threshold gets the handoff prompt; one under threshold does not', () => {
  const d = scriptedDeliver(DELIVERY.PLACED);
  const { prompted } = sweepOnce({
    setting: ON, roster: [agentAt('over', 92), agentAt('under', 50)],
    lastBand: new Map(), deliver: d.fn, pathFor, autohandoff, DELIVERY,
  });
  assert.equal(prompted.length, 1);
  assert.equal(prompted[0].session, 'over');
  assert.equal(d.calls.length, 1);
  assert.equal(d.calls[0].session, 'over');
  assert.match(d.calls[0].text, /context window is 92% full/i, 'the prompt names the fill');
  assert.match(d.calls[0].text, /\/handoffs\/over\.md/, 'the prompt names the agent path');
});

test('disabled: nobody is prompted, whatever their fill', () => {
  const d = scriptedDeliver(DELIVERY.PLACED);
  const { prompted } = sweepOnce({
    setting: { enabled: false, threshold: 85 }, roster: [agentAt('over', 99)],
    lastBand: new Map(), deliver: d.fn, pathFor, autohandoff, DELIVERY,
  });
  assert.deepEqual(prompted, []);
  assert.equal(d.calls.length, 0);
});

test('a second sweep at the same band does not re-prompt (once per band)', () => {
  const d = scriptedDeliver(DELIVERY.PLACED);
  const bands = new Map();
  sweepOnce({ setting: ON, roster: [agentAt('a', 86)], lastBand: bands, deliver: d.fn, pathFor, autohandoff, DELIVERY });
  const second = sweepOnce({ setting: ON, roster: [agentAt('a', 86)], lastBand: bands, deliver: d.fn, pathFor, autohandoff, DELIVERY });
  assert.deepEqual(second.prompted, [], 'a steady 86% is prompted once, not every sweep');
  assert.equal(d.calls.length, 1);
});

test('a climb into a NEW band re-prompts', () => {
  const d = scriptedDeliver(DELIVERY.PLACED);
  const bands = new Map();
  sweepOnce({ setting: ON, roster: [agentAt('a', 86)], lastBand: bands, deliver: d.fn, pathFor, autohandoff, DELIVERY }); // band 85
  const climbed = sweepOnce({ setting: ON, roster: [agentAt('a', 91)], lastBand: bands, deliver: d.fn, pathFor, autohandoff, DELIVERY }); // band 90
  assert.equal(climbed.prompted.length, 1, 'crossing into a higher band prompts again');
  assert.equal(d.calls.length, 2);
});

test('🛑 an UNCONFIRMED inject does NOT advance the band: the next sweep retries', () => {
  const d = scriptedDeliver(DELIVERY.UNCONFIRMED);
  const bands = new Map();
  const first = sweepOnce({ setting: ON, roster: [agentAt('a', 92)], lastBand: bands, deliver: d.fn, pathFor, autohandoff, DELIVERY });
  assert.equal(first.prompted[0].advanced, false, 'unconfirmed did not advance the band');
  assert.equal(bands.has('a'), false, 'the band was not burned');
  const second = sweepOnce({ setting: ON, roster: [agentAt('a', 92)], lastBand: bands, deliver: d.fn, pathFor, autohandoff, DELIVERY });
  assert.equal(second.prompted.length, 1, 'still stalled + unconfirmed => retried, never left silent');
  assert.equal(d.calls.length, 2);
});

test('a COULD_NOT delivery also leaves the band for retry', () => {
  const d = scriptedDeliver(DELIVERY.COULD_NOT);
  const bands = new Map();
  sweepOnce({ setting: ON, roster: [agentAt('a', 92)], lastBand: bands, deliver: d.fn, pathFor, autohandoff, DELIVERY });
  assert.equal(bands.has('a'), false, 'a failed delivery did not advance the band');
});

test('fill dropping below threshold clears the band, so a fresh climb re-prompts', () => {
  const d = scriptedDeliver(DELIVERY.PLACED);
  const bands = new Map();
  sweepOnce({ setting: ON, roster: [agentAt('a', 92)], lastBand: bands, deliver: d.fn, pathFor, autohandoff, DELIVERY }); // prompted, band 90
  assert.equal(bands.get('a'), 90);
  sweepOnce({ setting: ON, roster: [agentAt('a', 40)], lastBand: bands, deliver: d.fn, pathFor, autohandoff, DELIVERY }); // reset
  assert.equal(bands.has('a'), false, 'a reset clears the stale high-water band');
  const climbed = sweepOnce({ setting: ON, roster: [agentAt('a', 92)], lastBand: bands, deliver: d.fn, pathFor, autohandoff, DELIVERY });
  assert.equal(climbed.prompted.length, 1, 'the fresh climb is prompted again, not suppressed');
});

test('an unreadable fill (null percent) is skipped without prompting or throwing', () => {
  const d = scriptedDeliver(DELIVERY.PLACED);
  const { prompted } = sweepOnce({
    setting: ON, roster: [agentAt('a', null), bare('b')],
    lastBand: new Map(), deliver: d.fn, pathFor, autohandoff, DELIVERY,
  });
  assert.deepEqual(prompted, []);
  assert.equal(d.calls.length, 0);
});

// #1724 integration seam: the server wiring builds the handoff path with this
// exact exported function (server.js), not an inline lambda. The first inline
// version called store.root() -- which does not exist; store exposes ROOT, a
// string -- so it threw on every sweep and the interval's best-effort catch
// swallowed it, leaving the consume half dead on arrival with a fully green
// suite. This drives the REAL function against the REAL store, so that class of
// typo fails here instead of silently in production.
test('handoffPathFor resolves through store.ROOT to a string path (guards the store.root() seam)', () => {
  const store = require('./store');
  const p = handoffPathFor(store, 'Some Agent 42');
  assert.equal(typeof p, 'string', 'the handoff path must be a string, not a thrown TypeError');
  assert.match(p, /[/\\]handoffs[/\\][^/\\]+\.md$/, 'it lands under handoffs/ as a .md file');
});

/* kosmos#11532: the rooms are told once per climb, on its first prompt whatever its delivery (a busy box can hold every
   prompt to the wall); not on its retries or higher bands; again after a drop below the threshold. No told map, no tell. */
test('kosmos#11532: tell is true on the first prompt of a climb whatever its delivery, and only then', () => {
  const bands = new Map();
  const told = new Map();
  const run = (pct, state) => sweepOnce({ setting: ON, roster: [agentAt('a', pct)], lastBand: bands, told,
    deliver: scriptedDeliver(state).fn, pathFor, autohandoff, DELIVERY }).prompted[0];
  const lost = run(86, DELIVERY.COULD_NOT);
  assert.equal(lost.tell, true, 'a first prompt that reached nothing did not tell');
  assert.equal(run(87, DELIVERY.PLACED).tell, false, 'the retry of the first prompt told again');
  assert.equal(run(91, DELIVERY.PLACED).tell, false, 'the 90 band of the same climb told again');
  run(10, DELIVERY.PLACED);   // under the threshold: the climb ends
  assert.equal(run(88, DELIVERY.UNCONFIRMED).tell, true, 'a fresh climb after a drop did not tell');
  const none = sweepOnce({ setting: ON, roster: [agentAt('b', 90)], lastBand: new Map(),
    deliver: scriptedDeliver(DELIVERY.PLACED).fn, pathFor, autohandoff, DELIVERY }).prompted[0];
  assert.equal(none.tell, false, 'a caller with no told map was told to tell');
});

test('kosmos#12016: cannotRestartNote says why Kosmos cannot restart the agent, and nothing when it can', () => {
  const { cannotRestartNote } = require('./autohandoff-sweep');
  assert.equal(cannotRestartNote('Dana', 'it is not a Claude agent'), 'Auto-save cannot restart Dana by itself:'
    + ' it is not a Claude agent. To start it fresh without losing its place, open Dana\u2019s AI Settings in Kosmos on'
    + ' your computer, press Restart under Fresh start, then choose \u201cWrite a handoff, then restart\u201d.');
  assert.equal(cannotRestartNote('Ada', 'its swarm is paused'), '', 'a paused swarm (a wait by design) was told as a failed restart');
  /* kosmos#12048 (Josh 12-31: "messages in here that I shouldn't see"): Kosmos has no launch of its own to repeat for these,
     so the person can do nothing from Kosmos, and is told nothing; the agent's own prompt says it instead. */
  for (const why of ['Kosmos did not start it.', 'Kosmos cannot find how it was started', 'Kosmos cannot read it']) {
    assert.equal(cannotRestartNote('Splinter', why), '', 'a person was told about an agent Kosmos has no launch for: ' + why);
  }
  assert.match(cannotRestartNote('Dana', 'Kosmos does not restart agents on Windows'), /open Dana\u2019s AI Settings/, 'CONTROL: a reason the dialog can handle keeps its steps');
  assert.equal(cannotRestartNote('Dana', ''), '', 'a note posted for an agent Kosmos restarts itself');
  assert.equal(cannotRestartNote('Dana', '   '), '');
  assert.equal(cannotRestartNote('Dana'), '');
  // Josh 12-30: the person never reads "nearly full".
  // It claims no ask: the room gets it whatever the prompt's delivery.
  assert.doesNotMatch(cannotRestartNote('Dana', 'x'), /nearly full|asked|\u2014|~/);
});

test('kosmos#12016: restartBlocker names each reason, and is empty exactly when restartsAgent is true', () => {
  const { restartBlocker, restartsAgent } = require('./autohandoff-sweep');
  const ours = { runner: 'claude', isNamedOurs: true };   // hasJob is injected, so it needs no session name (fixture-discipline)
  const cases = [
    [false, ours, () => true, 'Kosmos does not restart agents on Windows', 'Kosmos does not restart agents on Windows'],
    [false, ours, () => true, undefined, 'automatic restarts are off on this computer'],
    [true, null, () => true, undefined, 'Kosmos cannot read it'],
    [true, { ...ours, runner: 'codex' }, () => true, undefined, 'it is not a Claude agent'],
    [true, { ...ours, isNamedOurs: false }, () => true, undefined, 'Kosmos did not start it'],
    [true, { ...ours, swarm: { active: false } }, () => true, undefined, 'its swarm is paused'],
    [true, ours, () => false, undefined, 'Kosmos cannot find how it was started'],
    [true, ours, () => { throw new Error('EACCES'); }, undefined, 'Kosmos cannot find how it was started'],
    [true, ours, () => true, undefined, ''],
    [true, { ...ours, runner: null }, () => true, undefined, ''],
    /* The agent's own reasons win on a board that restarts nobody too: a paused swarm stays silent, and the steps match. */
    [false, { ...ours, swarm: { active: false } }, () => true, 'Kosmos does not restart agents on Windows', 'its swarm is paused'],
    [false, { ...ours, isNamedOurs: false }, () => true, 'Kosmos does not restart agents on Windows', 'Kosmos did not start it'],
    [false, null, () => true, undefined, 'Kosmos cannot read it'],
    /* kosmos#12048 review 4: no launch job comes before the board's reason, so it stays silent with restarts off too. */
    [false, ours, () => false, 'Kosmos does not restart agents on Windows', 'Kosmos cannot find how it was started'],
    [false, ours, () => { throw new Error('EACCES'); }, undefined, 'Kosmos cannot find how it was started'],
    /* kosmos#12048 review 5: and before the runner and the swarm, so a non-Claude or paused-swarm agent with no job is silent
       too (the person has no "Write a handoff, then restart" to press for it); with its job, its own reason is still told. */
    [true, { ...ours, runner: 'codex' }, () => false, undefined, 'Kosmos cannot find how it was started'],
    [true, { ...ours, swarm: { active: false } }, () => false, undefined, 'Kosmos cannot find how it was started'],
  ];
  for (const [restarts, card, has, off, want] of cases) {
    assert.equal(restartBlocker(restarts, card, has, off), want, JSON.stringify([restarts, card, off]));
    assert.equal(restartsAgent(restarts, card, has), want === '', JSON.stringify([restarts, card]));
  }
});

test('kosmos#11999 review 2: restartsAgent needs a launch job; one that cannot be read counts as none', () => {
  const { restartsAgent } = require('./autohandoff-sweep');
  const ours = { runner: 'claude', isNamedOurs: true };
  assert.equal(restartsAgent(true, ours, () => true), true);
  assert.equal(restartsAgent(true, ours, () => false), false, 'promised a restart to an agent with no launch job');
  assert.equal(restartsAgent(true, ours, () => { throw new Error('EACCES'); }), false, 'an unreadable job counted as one');
  assert.equal(restartsAgent(false, ours, () => true), false);
  assert.equal(restartsAgent(true, { ...ours, isNamedOurs: false }, () => true), false);
});

test('kosmos#11999 review 3: a given-up climb is not promised a restart; the mark clears when the climb ends', () => {
  const row = (percent) => ({ ...agentAt('gia', percent), runner: 'claude', isNamedOurs: true });
  const key = 'gia';
  const gaveUp = new Map([[key, true]]);
  const run = (roster, lastBand) => sweepOnce({ setting: { enabled: true, threshold: 85 }, roster, lastBand, deliver: () => ({ state: DELIVERY.PLACED }),
    pathFor: () => '/h.md', autohandoff, DELIVERY, restarts: true, hasJob: () => true, gaveUp });
  const one = run([row(96)], new Map([[key, 90]]));
  assert.equal(one.prompted[0].restarts, false, 'a given-up climb was promised a restart');
  run([row(20)], new Map([[key, 95]]));
  assert.equal(gaveUp.has(key), false, 'the give-up outlived its climb');
  const two = run([row(90)], new Map());
  assert.equal(two.prompted[0].restarts, true, 'a new climb was not promised a restart');
});

test('kosmos#12048: an agent Kosmos has no launch for is told in its own prompt, never promised a restart', () => {
  const sent = [];
  const deliver = (k, text) => { sent.push(text); return { state: DELIVERY.PLACED }; };
  const ours = (k) => ({ ...agentAt(k, 92), runner: 'claude', isNamedOurs: true });
  const run = (card, opts) => { sent.length = 0; sweepOnce({ setting: { enabled: true, threshold: 85 }, roster: [card], lastBand: new Map(), deliver,
    pathFor: () => '/h.md', autohandoff, DELIVERY, ...opts }); return sent[0]; };
  const NOTE = /Kosmos cannot restart you by itself\. Keep working after this/;
  assert.match(run({ ...ours('splinter'), isNamedOurs: false }, { restarts: true, hasJob: () => true }), NOTE, 'not started by Kosmos: the agent was not told');
  assert.match(run(ours('baron'), { restarts: true, hasJob: () => false }), NOTE, 'no launch job: the agent was not told');
  assert.match(run(agentAt('bare', 92), { restarts: true, hasJob: () => true }), NOTE, 'a row with no Kosmos card fields: the agent was not told');
  /* CONTROLS: a restart Kosmos can make keeps its promise, and a reason the person can act on keeps the plain line. */
  const can = run(ours('dana'), { restarts: true, hasJob: () => true });
  assert.match(can, /Kosmos restarts you/);
  assert.doesNotMatch(can, NOTE);
  const off = run(ours('ada'), { restarts: false, hasJob: () => true });
  assert.match(off, /Keep working after this, and refresh the handoff as the work moves\.$/);
  assert.doesNotMatch(off, NOTE);
  for (const t of [can, off, run(ours('baron'), { restarts: true, hasJob: () => false })]) assert.doesNotMatch(t, /\u2014|~/);
});

test('kosmos#12048 review 1: a window linked by hand has no job but can be set up, so the person is told, with those steps', () => {
  const { linkedBlocker, cannotRestartNote } = require('./autohandoff-sweep');
  const card = { ...agentAt('lin', 92), runner: 'claude', isNamedOurs: true };
  card.session = card.sessionName;   // a window linked by hand is named as its session (server.js linkedCardWithoutJob)
  const NO_JOB = 'Kosmos cannot find how it was started';
  const set = linkedBlocker(NO_JOB, card, () => true);
  assert.equal(set, 'Kosmos has not set it up to start on its own yet');
  assert.equal(cannotRestartNote('Lin', set), 'Auto-save cannot restart Lin by itself: Kosmos has not set it up to start on'
    + ' its own yet. To start it fresh, open Lin\u2019s AI Settings in Kosmos on your computer, press Restart under Fresh start,'
    + ' then Restart Lin, then \u201cSet up and restart\u201d when Kosmos offers it.');
  /* A launchd agent's card is not named as its session, so the register is never read for it (a read per thread poll). */
  const reads = [];
  assert.equal(linkedBlocker(NO_JOB, { ...card, session: 'other-discord' }, (c) => { reads.push(c); return true; }), NO_JOB);
  assert.equal(linkedBlocker(NO_JOB, { ...card, isNamedOurs: false }, (c) => { reads.push(c); return true; }), NO_JOB);
  assert.deepEqual(reads, [], 'the register was read for a card that cannot be a linked window');
  /* CONTROLS: not linked, an unreadable register, or a reason that is not the missing job all stay as they were. */
  assert.equal(linkedBlocker(NO_JOB, card, () => false), NO_JOB);
  assert.equal(linkedBlocker(NO_JOB, card, () => { throw new Error('EACCES'); }), NO_JOB);
  assert.equal(cannotRestartNote('Lin', linkedBlocker(NO_JOB, card, () => false)), '', 'a launchd agent was told again');
  const asked = [];
  assert.equal(linkedBlocker('Kosmos did not start it', card, (s) => { asked.push(s); return true; }), 'Kosmos did not start it');
  assert.equal(linkedBlocker('', card, (s) => { asked.push(s); return true; }), '');
  assert.deepEqual(asked, [], 'the register was read for a reason other than the missing job');
  assert.equal(linkedBlocker(NO_JOB, null, () => true), NO_JOB);
  assert.equal(linkedBlocker(NO_JOB, { ...card, swarm: { active: false } }, () => true), NO_JOB, 'a paused swarm was given the set-up line');
  assert.equal(linkedBlocker(NO_JOB, { ...card, swarm: { active: true } }, () => true), set, 'CONTROL: a running swarm keeps it');
  assert.equal(linkedBlocker(NO_JOB, card), NO_JOB, 'no linked check given: unchanged');
  assert.doesNotMatch(cannotRestartNote('', set), /\u2014|~/);
  assert.match(cannotRestartNote('', set), /open its AI Settings .* then the Restart button, then/);
});
