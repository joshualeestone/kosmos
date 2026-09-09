'use strict';
/**
 * #570: `engine/win32live` is THE win32 ownership join -- board name -> live
 * Claude session -- and the reason it exists is that the derivation had been
 * written twice (win32roster, win32capture) and was about to be written a third
 * time (runningas). So the load-bearing test here is not any single gate; it is
 * the PARITY one at the bottom, which drives the real roster and the real
 * runningas win32 arm off ONE set of inputs and asserts they answer for the
 * SAME string. That property used to be a comment promising two copies agreed.
 *
 * Every input is injected, so this runs on a Mac, on Windows, and on a machine
 * with no `claude` installed at all.
 *
 *   node --test engine/win32live.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');

// A sandbox data root BEFORE requiring anything that reads the store, so nothing
// here can see or touch the real ownership record.
const SANDBOX = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'win32live-570-'));
process.env.AGENT_WORKFORCE_DATA = nodePath.join(SANDBOX, 'data');

const win32live = require('./win32live');
const win32roster = require('./win32roster');
const win32capture = require('./win32capture');
const runningas = require('./runningas');
const status = require('./status');

// Straight from real `claude agents --json` output. Note `name` here is the LIVE
// name (Claude derives it from the cwd); the board's name comes from the record.
const OURS = { pid: 100, cwd: '/w/raph', kind: 'interactive', startedAt: 1, sessionId: 'aaaa-1111', name: 'raph-50', status: 'idle' };
const THEIRS = { pid: 200, cwd: '/Users/agent1', kind: 'interactive', startedAt: 2, sessionId: 'bbbb-2222', name: 'agent1-d2', status: 'busy' };

const joinOf = (agents, recordMap) => ({ run: () => agents, record: { read: () => recordMap } });

test('#570 the join: a RECORDED live session comes back with the BOARD name, its pid, status and live name', () => {
  const got = win32live.entries(joinOf([OURS], { 'aaaa-1111': { name: 'raph-9a', runner: 'claude' } }));
  assert.deepEqual(got, [{
    name: 'raph-9a',        // the RECORDED name: what the board addresses it by
    sessionId: 'aaaa-1111',
    pid: 100,
    status: 'idle',
    liveName: 'raph-50',    // a DIFFERENT string, carried because it is a different fact
    runner: 'claude',
  }]);
});

test('#570 fail-closed: an UNRECORDED live session (the operator\'s own) is never joined', () => {
  const got = win32live.entries(joinOf([OURS, THEIRS], { 'aaaa-1111': { name: 'raph-9a' } }));
  assert.deepEqual(got.map((e) => e.sessionId), ['aaaa-1111'],
    'the operator\'s own Claude session was handed to a caller that may write to it');
});

test('#570 a RECORDED session that is not live is not joined (nothing to answer about)', () => {
  const got = win32live.entries(joinOf([], { 'aaaa-1111': { name: 'raph-9a' } }));
  assert.deepEqual(got, []);
});

test('#570 a FAILED look is null, an EMPTY machine is [] -- and they are not the same answer', () => {
  assert.equal(win32live.entries(joinOf(null, {})), null, 'a failed `claude agents --json` must refuse, not report an empty machine');
  assert.deepEqual(win32live.entries(joinOf([], {})), [], 'a successful look at a machine with no Kosmos agents is a real answer');
  // CONTROL: the two really are distinguishable, so the assertion above is not
  // passing on `null == []` sloppiness somewhere downstream.
  assert.notEqual(win32live.entries(joinOf(null, {})), win32live.entries(joinOf([], {})));
});

test('#570 a THROWING run() or record.read() degrades to a failed look, never propagates', () => {
  // Production's readers swallow to null/{}; this defends the INJECTED seam, and
  // it is the guard that keeps one bad read from blanking a whole board tick
  // through status.capturePane -> snapshot.
  assert.equal(win32live.entries({ run: () => { throw new Error('boom'); }, record: { read: () => ({}) } }), null);
  assert.equal(win32live.entries({ run: () => [OURS], record: { read: () => { throw new Error('boom'); } } }), null);
  // A record that answers with something that is not a record is also a failed
  // look, not "nothing is ours": hasOwnProperty on null would throw.
  assert.equal(win32live.entries(joinOf([OURS], null)), null);
});

test('#570 emit guard: a corrupt store with an OWN __proto__ key + a live session of that id is not joined', () => {
  // JSON.parse('{"__proto__":...}') yields an OWN "__proto__" key, which
  // hasOwnProperty would accept. validId is what rejects it.
  const owned = JSON.parse('{"__proto__": {"name": "sneaky"}}');
  const live = { ...OURS, sessionId: '__proto__' };
  assert.deepEqual(win32live.entries(joinOf([live], owned)), []);
});

test('#570 emit guard: a ZERO-WIDTH recorded name is not joined (validName, not .trim())', () => {
  // U+200B is not JS whitespace, so .trim() leaves it and a bare truthiness test
  // passes -- an invisible row on the board that reads as ours.
  const got = win32live.entries(joinOf([{ ...OURS, name: '' }], { 'aaaa-1111': { name: '\u200b\u200b' } }));
  assert.deepEqual(got, []);
});

test('#570 an EMPTY recorded name falls back to the LIVE name (one resolution, so every seam agrees)', () => {
  const got = win32live.entries(joinOf([OURS], { 'aaaa-1111': { name: '', runner: '' } }));
  assert.equal(got[0].name, 'raph-50', 'the live name is the documented fallback');
});

test('#570 the pid is a positive integer or NULL, never a value a caller would shell on', () => {
  const bad = (pid) => win32live.entries(joinOf([{ ...OURS, pid }], { 'aaaa-1111': { name: 'raph-9a' } }))[0].pid;
  assert.equal(bad(undefined), null);
  assert.equal(bad(0), null);
  assert.equal(bad(-1), null);
  assert.equal(bad('100'), null, 'a string pid must not be handed to a process reader');
  assert.equal(bad(100.5), null);
  assert.equal(bad(100), 100, 'CONTROL: a real pid still comes through, so the gate is not simply always-null');
});

test('#570 byName: a lookup Map over the same entries, with duplicate names resolving last-wins', () => {
  const agents = [
    { ...OURS, sessionId: 'aaaa-1111', pid: 100 },
    { ...OURS, sessionId: 'cccc-3333', pid: 300 },
  ];
  const owned = { 'aaaa-1111': { name: 'twin' }, 'cccc-3333': { name: 'twin' } };
  // entries() keeps BOTH, so nothing is hidden and the roster still emits two rows...
  assert.equal(win32live.entries(joinOf(agents, owned)).length, 2);
  // ...but a lookup can only answer for one, and it is the later one in agents order.
  assert.equal(win32live.byName(joinOf(agents, owned)).get('twin').pid, 300);
  assert.equal(win32live.byName(joinOf(null, owned)), null, 'a failed look is null here too, not an empty Map');
});

test('#570 PARITY: the roster, the capture and runningas all answer for ONE name, from ONE join', () => {
  /* 🛑 THIS IS THE TEST THE MODULE EXISTS FOR. Before the join was extracted, the
     roster derived the board's name in one loop and the capture re-derived it in
     another, held in agreement only by a comment claiming byte-identical
     behaviour -- and runningas was about to add a third. Here one set of inputs
     feeds the REAL roster (through the REAL status.js parse) and the REAL
     runningas win32 arm, and the string they agree on is asserted.
     The fixture is the hard case on purpose: the recorded name and the live name
     DIFFER, which is true of every real agent, so a seam that fell back to the
     live name would be caught. */
  const agents = [{ ...OURS, pid: 4242 }];
  const owned = { 'aaaa-1111': { name: 'raph-9a', runner: 'claude' } };

  const panes = status.parsePanes(win32roster.make(joinOf(agents, owned))());
  assert.equal(panes.length, 1);
  const boardName = panes[0].session;
  assert.equal(boardName, 'raph-9a');
  assert.notEqual(boardName, agents[0].name, 'CONTROL: the fixture must differ from the live name or this proves nothing');

  // The capture is asked for `${session}:${window}.${pane}` and must resolve the
  // SAME name the roster just emitted, or every agent reads UNKNOWN forever.
  assert.equal(win32capture.make(joinOf(agents, owned))(boardName + ':0.0'), 'idle');

  const answer = runningas.runningAs(boardName, {
    platform: 'win32',
    live: () => win32live.byName(joinOf(agents, owned)),
    cmdlines: (pids) => {
      assert.deepEqual(pids, [4242], 'the pid runningas inspects comes from the SAME join the board named the row from');
      return new Map([[4242, 'C:\\Users\\x\\claude.exe --model claude-opus-5']]);
    },
  });
  assert.equal(answer.ok, true, answer.because);
  assert.equal(answer.model, 'claude-opus-5');

  // And the name the board shows is one the live reader can be asked about --
  // the live name is NOT, which is the miss this join prevents.
  assert.equal(runningas.runningAs(agents[0].name, {
    platform: 'win32',
    live: () => win32live.byName(joinOf(agents, owned)),
    cmdlines: () => new Map([[4242, 'claude --model claude-opus-5']]),
  }).ok, false, 'the LIVE name must not resolve: it is not what the board addresses an agent by');
});
