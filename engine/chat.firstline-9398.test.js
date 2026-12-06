'use strict';

/**
 * kosmos#9398 slice 4: Kosmos's line under a first message that a just-started agent never picked up.
 * Measured on one computer: about one first message in nine to a Claude agent a few seconds old was recorded placed
 * and never taken; the person's bubble read as delivered and nothing told them. withFirstLineRow derives one Kosmos
 * line from what the board already holds, stores nothing, and changes no delivery.
 *
 *   node --test engine/chat.firstline-9398.test.js
 */
require('../test-support/tmpscope');
process.env.AGENT_WORKFORCE_LAUNCH = require('node:path').join(require('node:os').tmpdir(), 'launch-jobs');   // kosmos#10167: never this computer's real launch jobs (this file's own temp folder)
const test = require('node:test');
const assert = require('node:assert/strict');
const chat = require('./chat');
const fleet = require('../test-support/fleet');

const NOW = Date.parse('2026-12-05T04:00:00.000Z');
const ago = (ms) => new Date(NOW - ms).toISOString();
const mine = (ms, extra = {}) => ({ at: ago(ms), text: 'Please draft the welcome note', delivery: { state: 'placed', because: null }, ...extra });
const lines = (rows) => rows.filter((m) => m && String(m.id || '').startsWith('kosmos-firstline:'));
const LAUNCH = NOW - 60 * 60 * 1000;   // the agent launched an hour before NOW; every staged message is after it unless a test says so
const add = (rows, opts = {}) => chat.withFirstLineRow(rows, 'nova', { neverTurned: true, now: NOW, launchedMs: LAUNCH, ...opts });

test('#9398 a placed first message, two minutes old, to an agent that never took a turn gets one Kosmos line after it', () => {
  const rows = [mine(chat.FIRST_LINE_WAIT_MS)];
  const out = add(rows);
  assert.equal(out.length, 2);
  assert.deepEqual(out[1], { id: 'kosmos-firstline:nova', at: null, text: chat.FIRST_LINE_NOT_TAKEN, from: null, delivery: null, kind: 'kosmos' });
  assert.match(out[1].text, /^Your message has not been picked up\./);
  assert.match(out[1].text, /Send it again\.$/, 'the line ends on what to do');
  assert.ok(!out[1].text.includes(String.fromCharCode(0x2014)), 'no long dash (U+2014)');
  assert.equal(rows.length, 1, 'the list handed in is not changed');
  assert.deepEqual(out[0], rows[0], 'the message keeps its own delivery: nothing is rewritten');
});

test('#9398 CONTROL: the same conversation with an agent that HAS taken a turn, or whose record cannot say, gets no line', () => {
  const rows = [mine(10 * 60 * 1000)];
  assert.equal(lines(chat.withFirstLineRow(rows, 'nova', { neverTurned: false, now: NOW, launchedMs: LAUNCH })).length, 0);
  assert.equal(lines(chat.withFirstLineRow(rows, 'nova', { neverTurned: null, now: NOW, launchedMs: LAUNCH })).length, 0, 'cannot say is not never');
  assert.equal(lines(chat.withFirstLineRow(rows, 'nova', { now: NOW, launchedMs: LAUNCH })).length, 0);
  assert.equal(lines(chat.withFirstLineRow(rows, 'nova')).length, 0, 'no options at all');
  assert.equal(lines(chat.withFirstLineRow(rows, 'nova', { neverTurned: 'true', now: NOW, launchedMs: LAUNCH })).length, 0, 'only the boolean true');
});

test('#9398 not before the wait is over: the watch that presses Enter again is still running', () => {
  assert.equal(lines(add([mine(chat.FIRST_LINE_WAIT_MS - 1)])).length, 0);
  assert.equal(lines(add([mine(1000)])).length, 0);
  assert.equal(lines(add([mine(chat.FIRST_LINE_WAIT_MS)])).length, 1, 'at the wait exactly it shows');
  assert.ok(Number.isFinite(chat.SENT_WATCH_LIFE_MS) && chat.FIRST_LINE_WAIT_MS > chat.SENT_WATCH_LIFE_MS, 'the wait is longer than the watch of slice 2 lives');
});

test('#9398 only a message recorded PLACED: one that never went, or may not have, already says so itself', () => {
  for (const state of ['could_not', 'unconfirmed', 'held']) {
    assert.equal(lines(add([mine(10 * 60 * 1000, { delivery: { state, because: 'x' } })])).length, 0, state);
  }
  assert.equal(lines(add([mine(10 * 60 * 1000, { delivery: null })])).length, 0, 'no delivery at all');
});

test('#9398 only when the person\'s message is the last thing said', () => {
  const old = 10 * 60 * 1000;
  // The agent answered after it: it is there and talking (whatever its turn record says).
  assert.equal(lines(add([mine(old), { at: ago(old - 5000), text: 'On it', from: 'nova', delivery: null }])).length, 0);
  // A question on its screen is last: it is answered there.
  assert.equal(lines(add([mine(old), { id: 'kosmos-question:nova', at: null, text: 'Trust this folder?', from: 'nova', delivery: null, kind: 'question' }])).length, 0);
  assert.equal(lines(add([mine(old), { id: 'q', at: null, text: 'Trust this folder?', from: null, delivery: null, kind: 'question' }])).length, 0, 'a question row with no sender');
  // A button answer (a digit typed at a dialog) is not a message to pick up.
  assert.equal(lines(add([mine(old, { wire: '1' })])).length, 0);
  // Two of the person's own: the LAST one decides, and a fresh one hides the line while its own wait runs.
  assert.equal(lines(add([mine(old), mine(old - 60 * 1000)])).length, 1);
  assert.equal(lines(add([mine(old), mine(5000)])).length, 0);
});

test('#9398 Kosmos\'s other derived lines are stepped over, and a reader\'s operator stamp is still the person', () => {
  const old = 10 * 60 * 1000;
  const draft = { id: 'kosmos-draft:abc', at: ago(old - 1000), text: 'half a thought', from: null, delivery: null, kind: 'kosmos', draft: true, draftId: 'abc' };
  const out = add([mine(old), draft]);
  assert.equal(lines(out).length, 1, 'a kept draft after the message does not hide the line');
  assert.equal(out[out.length - 1].id, 'kosmos-firstline:nova', 'and the line is last');
  assert.equal(lines(add([mine(old, { kind: 'operator' })])).length, 1);
  assert.equal(lines(add([mine(old, { kind: 'something-else' })])).length, 0, 'an unknown kind is not taken for the person');
});

test('#9398 never throws and never invents a conversation', () => {
  assert.deepEqual(add(null), []);
  assert.deepEqual(add(undefined), []);
  assert.deepEqual(add([]), []);
  assert.deepEqual(add([null]), [null]);
  assert.equal(lines(add([mine(0, { at: 'not a time' })])).length, 0);
  assert.equal(lines(add([mine(0, { at: null })])).length, 0);
  const hostile = [new Proxy({}, { get() { throw new Error('boom'); } })];
  assert.equal(add(hostile), hostile, 'a row that throws on read: the list comes back as it was');
  // A message dated in the future (a clock that moved) is not old enough.
  assert.equal(lines(add([mine(-60 * 1000)])).length, 0);
});

test('#9398 not for Kosmos\'s own wake hello, a bare command, or a message with no words', () => {
  const old = 10 * 60 * 1000;
  assert.equal(lines(add([mine(old)])).length, 1, 'the control: the same row with none of these gets the line');
  assert.equal(lines(add([mine(old, { automatic: true, text: 'hello' })])).length, 0, 'the person did not type the wake hello');
  assert.equal(lines(add([mine(old, { text: '/clear' })])).length, 0);
  assert.equal(lines(add([mine(old, { text: '  /compact now' })])).length, 0);
  assert.equal(lines(add([mine(old, { text: '!ls' })])).length, 0, 'a shell line');
  assert.equal(lines(add([mine(old, { text: '' })])).length, 0);
  assert.equal(lines(add([mine(old, { text: null })])).length, 0);
  // The person's own message, then Kosmos's hello after it: the hello is last, so nothing is said.
  assert.equal(lines(add([mine(old), mine(old - 1000, { automatic: true, text: 'hello' })])).length, 0);
});

test('#9398 the wait counts from when the message WENT, not from when it was written (a held row released, a Try again)', () => {
  const old = 10 * 60 * 1000;
  const placed = (extra) => ({ state: 'placed', because: null, ...extra });
  // Written ten minutes ago, typed into the agent five seconds ago: the watch has not had its first look.
  assert.equal(lines(add([mine(old, { delivery: placed({ releasedAt: ago(5000) }) })])).length, 0, 'a held row just released');
  assert.equal(lines(add([mine(old, { delivery: placed({ retriedAt: ago(5000) }) })])).length, 0, 'a Try again just pressed');
  assert.equal(lines(add([mine(old, { delivery: placed({ retriedAt: ago(old), releasedAt: ago(5000) }) })])).length, 0, 'the later of the two');
  // CONTROL: the same rows once that later time is itself old enough.
  assert.equal(lines(add([mine(old, { delivery: placed({ releasedAt: ago(chat.FIRST_LINE_WAIT_MS) }) })])).length, 1);
  assert.equal(lines(add([mine(old, { delivery: placed({ retriedAt: ago(chat.FIRST_LINE_WAIT_MS) }) })])).length, 1);
  // A time that is there and cannot be read is doubt: no line.
  assert.equal(lines(add([mine(old, { delivery: placed({ releasedAt: 'not a time' }) })])).length, 0);
  assert.equal(lines(add([mine(old, { delivery: placed({ retriedAt: ago(old * 2) }) })])).length, 1, 'a time before the message was written: the message time stands');
});

test('#9398 only a message that went AFTER the agent\'s latest launch: an older one under a never-turned card gets no line', () => {
  const hour = 60 * 60 * 1000;
  // Went before the launch (a record that lost its turns, a name used before): no line.
  assert.equal(lines(add([mine(2 * hour)])).length, 0);
  assert.equal(lines(add([mine(hour + chat.FIRST_LINE_LAUNCH_SLACK_MS + 1)])).length, 0, 'a millisecond more than the slack before the launch');
  // Within the slack before the launch row: the pane takes typing a second or two before its start report lands.
  assert.equal(lines(add([mine(hour + chat.FIRST_LINE_LAUNCH_SLACK_MS)])).length, 1);
  assert.equal(lines(add([mine(hour + 2000)])).length, 1);
  assert.ok(chat.FIRST_LINE_LAUNCH_SLACK_MS > 0 && chat.FIRST_LINE_LAUNCH_SLACK_MS <= 10 * 1000, 'the slack is seconds, never minutes');
  // CONTROL: the same row five minutes after the launch, and at the launch itself.
  assert.equal(lines(add([mine(hour - 5 * 60 * 1000)])).length, 1);
  assert.equal(lines(add([mine(hour)])).length, 1);
  // Written before the launch, typed in after it (held, then released): it went to this launch.
  assert.equal(lines(add([mine(2 * hour, { delivery: { state: 'placed', because: null, releasedAt: ago(10 * 60 * 1000) } })])).length, 1);
  // No launch time is doubt.
  for (const launchedMs of [null, undefined, NaN, '5', {}]) assert.equal(lines(add([mine(10 * 60 * 1000)], { launchedMs })).length, 0, String(launchedMs));
});

test('#9398 who may be told: an idle Claude agent of ours whose card says never turned, reachable, nothing else pending', () => {
  const board = fleet.install([fleet.agent('nova', { state: 'idle' }), fleet.agent('rex', { state: 'unknown', runner: 'codex', command: 'node' })]);
  try {
    const real = board.agents.find((a) => a.sessionName === 'nova');
    const codexReal = board.agents.find((a) => a.sessionName === 'rex');
    assert.ok(real && codexReal, 'the staging is wrong: both agents should be on the board');
    assert.equal(codexReal.runner, 'codex', 'the staging is wrong: rex should be a Codex agent');
    // The card's own fact (engine/status.js neverTurnedOf) is set here; the server test reads the real one.
    const card = { ...real, neverTurned: true };
    const codex = { ...codexReal, neverTurned: true };
    assert.equal(chat.firstLineNeverTaken(card, false, null, 'on'), true);
    // Each fact on its own turns it off (the control for each is the line above).
    assert.equal(chat.firstLineNeverTaken(real, false, null, 'on'), false, 'the real card of an agent with no launch record does not say never turned');
    assert.equal(chat.firstLineNeverTaken({ ...real, neverTurned: 'true' }, false, null, 'on'), false, 'only the boolean true');
    assert.equal(chat.firstLineNeverTaken(card, true, null, 'on'), false, 'a question on its screen, read or not');
    assert.equal(chat.firstLineNeverTaken(card, false, { text: 'It looks like nova has hit a usage limit' }, 'on'), false, 'an account problem has its own line');
    assert.equal(chat.firstLineNeverTaken(card, false, null, 'off'), false, 'it cannot be typed to');
    assert.equal(chat.firstLineNeverTaken(card, false, null, 'unsure'), false);
    assert.equal(chat.firstLineNeverTaken(card, false, null, undefined), false);
    assert.equal(chat.firstLineNeverTaken(codex, false, null, 'on'), false, 'an agent of another provider');
    assert.equal(chat.firstLineNeverTaken(null, false, null, 'on'), false, 'no card');
  } finally { board.restore(); }
});

test('#9398 a held message typed at last records when it went, and the line waits from then', () => {
  const name = 'heldnova9398';
  const wrote = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  assert.equal(chat.appendMessage(chat.DIRECT, name, { at: wrote, text: 'Please draft the welcome note', delivery: { state: 'held', because: 'its sign-in was not finished' } }).recorded, true);
  const before = Date.now();
  assert.equal(chat.updateDmDelivery(name, wrote, { state: 'placed', because: null }), true, 'the held row was not released');
  const row = chat.readThread(chat.DIRECT, name).messages.find((m) => m && m.at === wrote);
  assert.equal(row.delivery.state, 'placed');
  assert.equal(row.at, wrote, 'the row keeps the time it was written');
  const went = Date.parse(row.delivery.releasedAt);
  assert.ok(Number.isFinite(went) && went >= before - 5 && went <= Date.now() + 5, 'releasedAt is now: ' + row.delivery.releasedAt);
  const rows = chat.readThread(chat.DIRECT, name).messages;
  // Ten minutes after it was written, seconds after it went: no line. CONTROL: two minutes after it went, the line.
  const launchedMs = Date.parse(wrote) - 60 * 1000;
  assert.equal(lines(chat.withFirstLineRow(rows, name, { neverTurned: true, launchedMs, now: went + 5000 })).length, 0);
  assert.equal(lines(chat.withFirstLineRow(rows, name, { neverTurned: true, launchedMs, now: went + chat.FIRST_LINE_WAIT_MS })).length, 1);
  // A row that stays held gets no release time.
  const still = 'heldstill9398';
  assert.equal(chat.appendMessage(chat.DIRECT, still, { at: wrote, text: 'And the rota', delivery: { state: 'held', because: 'x' } }).recorded, true);
  chat.updateDmDelivery(still, wrote, { state: 'held', stuck: 'the box holds text' });
  assert.equal(chat.readThread(chat.DIRECT, still).messages[0].delivery.releasedAt, undefined);
});
