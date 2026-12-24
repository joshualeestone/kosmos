'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#11825: `kosmos agent check` and an agent with its own question standing for its person. Kosmos records none of
 * its turns while the question stands, so it cannot answer the check, and a post-restart check read "9 of 10 answered"
 * for good. When its window is a running agent it now reads "alive and asking", which is not a missing answer.
 * Through the real status reader (engine/msgstatus.js), as the server reads it.
 *
 *   node --test engine/answercheck-11825.test.js
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const ac = require('./answercheck');
const { status } = require('./msgstatus');

const T0 = Date.parse('2026-12-24T15:00:00.000Z');
const ms = (s) => T0 + s * 1000;
const at = (s) => new Date(ms(s)).toISOString();
const msg = { kind: 'message', id: 'm1', from: 'writer', to: 'a', text: 'x', at: at(0), state: 'placed' };
const end = (s) => ({ state: 'idle', at: ms(s), by: 'auto', turn: 'end' });
const start = (s) => ({ state: 'working', at: ms(s), by: 'auto', turn: 'start' });
const ask = (s, by) => ({ state: 'needs_you', at: ms(s), by: by || 'agent' });
const block = (s, by) => ({ state: 'blocked', at: ms(s), by: by || 'agent' });
const back = (s) => ({ state: 'working', at: ms(s), by: 'agent' });

// One check to two agents: a Claude agent (turns reported) and a Codex one (turnReports false).
async function check() {
  ac.resetForTests();
  const out = ac.start({ asker: 'writer', askerName: 'Writer', now: T0, send: async () => ({ state: 'placed', id: 'm1' }),
    targets: [{ session: 'cl', name: 'cl' }, { session: 'cx', name: 'cx', turnReports: false }] });
  assert.equal(out.ok, true, out.because);
  for (let i = 0; i < 50; i += 1) await null;
  return out.id;
}
// seenRunning: the roster lists the session as a running agent. runsNow (the server's, which assumes a session missing from a
// partial read is running) is passed as true throughout, so only seenRunning can decide "asking".
const read = (id, hist, seen, sessionAnswer) => ac.view(id, 'writer', () => status('m1', { rows: [msg], history: () => hist, sessionOf: (n) => n }), () => true, sessionAnswer, seen);

test('a question of its own standing, in a window that is a running agent: alive and asking, for either runner', async () => {
  const id = await check();
  for (const [hist, since] of [[[end(-60), ask(-10)], at(-10)], [[end(-60), ask(5)], at(5)], [[end(-60), ask(-30), ask(-10)], at(-30)]]) {
    const got = read(id, hist, () => true);
    for (const r of got.agents) {
      assert.equal(r.kind, 'asking', JSON.stringify(hist) + ' -> ' + JSON.stringify(r));
      assert.equal(r.words, 'its own question for its person has stood since ' + since);
    }
    assert.equal(got.done, true, 'an asking agent kept the check waiting');
    assert.equal(ac.lines(got.agents, 90).code, 4, 'no answer seen at all, and the check passed');
  }
  // As the server reads it, with a session-file reader (the Codex row's): still asking, and the file is not read.
  const reads = [];
  const file = (session) => { reads.push(session); return { found: true, receivedAt: at(1), completeAt: at(2) }; };
  for (const r of read(id, [end(-60), ask(-10)], () => true, file).agents) assert.equal(r.kind, 'asking', JSON.stringify(r));
  assert.deepEqual(reads, [], 'a session file was read for an agent whose question stands');
  // The control: the same reader, the question ended (its own report): the Codex row's file is read and answers.
  const ended = read(id, [end(-60), ask(-30), back(-5)], () => true, file);
  assert.deepEqual(reads, ['cx'], 'the control: the reader is used once nothing stands');
  assert.equal(ended.agents.find((r) => r.session === 'cx').kind, 'answered');
});

test('the control arms: no window, a gone window, a block, an ended question, the hook\'s ask: each stays as it was', async () => {
  const id = await check();
  const asking = (hist, seen) => read(id, hist, seen).agents.map((r) => r.kind);
  assert.deepEqual(asking([end(-60), ask(-10)], () => true), ['asking', 'asking'], 'the arm the controls are measured against');
  // Kosmos has not seen the window running (no roster reading given, or not listed: a partial read, a gone window,
  // a window that is not an agent's): a missing answer, as before, though runsNow says running.
  for (const seen of [undefined, () => false]) {
    const got = read(id, [end(-60), ask(-10)], seen);
    for (const r of got.agents) { assert.equal(r.kind, 'waiting'); assert.equal(r.unsure, undefined); }
    assert.equal(ac.lines(got.agents, 90).code, 1);
  }
  assert.deepEqual(read(id, [end(-60), ask(-10)], (n) => n === 'cl').agents.map((r) => r.kind), ['asking', 'waiting']);
  // A block of its own, or one Kosmos recorded (a provider stop): an agent to look at, never "asking".
  for (const hist of [[end(-60), block(-10)], [end(-60), block(-10, 'auto')]]) {
    for (const r of read(id, hist, () => true).agents) assert.equal(r.kind, 'waiting', JSON.stringify(hist));
  }
  // A question that ended after the message came and no whole turn since: not standing, so not "asking".
  for (const r of read(id, [end(-60), ask(-10), back(20)], () => true).agents) assert.equal(r.kind, 'waiting');
  // Answered after the question was dealt with: an answer.
  assert.equal(read(id, [end(-60), ask(-10), back(20), start(21), end(25)], () => true).agents[0].kind, 'answered');
  // The report hook's own permission ask is not a wait of the agent's own: its turn marks still land.
  assert.notEqual(read(id, [end(-60), start(1), ask(2, 'auto')], () => true).agents[0].kind, 'asking');
});

test('the words and the exit code: its own heading, named in the count, a 1 only for a real missing answer', () => {
  const yes = { name: 'Mara', session: 'mara', kind: 'answered', secs: 12, words: 'answered' };
  const asks = { name: 'Al', session: 'al', kind: 'asking', words: 'its own question for its person has stood since 2026-12-24T14:59:50.000Z' };
  const no = { name: 'kai', session: 'kai', kind: 'waiting', words: 'no answer: it has not started a turn' };
  assert.deepEqual(ac.lines([yes, asks], 90), { code: 0, lines: ['Answered:', '  Mara (mara)  12 s',
    'Alive and asking (a question of its own stands, so Kosmos cannot see its turns while it does):', '  Al (al)  its own question for its person has stood since 2026-12-24T14:59:50.000Z',
    '1 of 2 running agents answered. Of the rest, 1 is alive and asking.'] });
  assert.equal(ac.lines([yes, asks, no], 90).code, 1, 'a missing answer beside an asking agent passed');
  assert.equal(ac.lines([asks], 90).code, 4, 'only asking agents, no answer seen, and the check passed');
  assert.match(ac.lines([asks, { ...asks, name: 'Bo', session: 'bo' }], 90).lines.at(-1), /^0 of 2 running agents answered\. Of the rest, 2 are alive and asking\.$/);
  // Without one, the lines are exactly as before.
  assert.deepEqual(ac.lines([yes], 90).lines, ['Answered:', '  Mara (mara)  12 s', '1 of 1 running agents answered.']);
});

