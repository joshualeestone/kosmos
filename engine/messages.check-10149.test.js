'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#10149: an agent can ask what a room post would do before sending it. `check: true` answers who the post would
 * wake and the sentence it would be given back, and sends nothing: no row, nothing typed, nothing charged.
 *
 * Every root is sandboxed, as in messages.unmatched-8566.test.js, whose harness this mirrors.
 *
 *   node --test engine/messages.check-10149.test.js
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-check-10149-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');

const test = require('node:test');
const assert = require('node:assert/strict');
const chat = require('./chat');
const messages = require('./messages');
const fleet = require('../test-support/fleet');
const roomloop = require('./roomloop');

const PROJECT = 'henderson-lease';
const MEMBERS = ['leo', 'kano', 'subzero', 'mara'];
const FLEET = () => [
  fleet.agent('leo', { state: 'idle' }),
  fleet.agent('kano', { state: 'idle' }),
  fleet.agent('subzero', { state: 'idle', displayName: 'Sub-Zero' }),
  fleet.agent('mara', { state: 'idle' }),
  fleet.agent('casey', { state: 'idle' }),   // on this computer, NOT on the project
];

let typed = 0;   // every tmux call that is not the pane probe: a check must make none
function arm() {
  chat.setRunner((args) => {
    if (args[0] === 'display-message') return { ran: true, spawnFailed: false, status: 0, out: '2.1.212\t\t0\n', err: '' };
    typed += 1;
    return { ran: true, spawnFailed: false, status: 0, out: '', err: '' };
  });
  chat.setDryRun(false);
}
function post(input, as = 'leo') {
  const board = fleet.install(FLEET());
  try {
    messages.setRunner(() => ({ ok: true, session: as + '-discord' }));
    arm();
    return messages.sendPost({ fromPane: '%7', project: PROJECT, ...input }, board.agents, MEMBERS);
  } finally { board.restore(); }
}
const logBytes = () => { try { return fs.readFileSync(messages.LOG, 'utf8'); } catch { return ''; } };

test.beforeEach(() => { typed = 0; chat.resetForTests(); messages.resetForTests(); roomloop.resetForTests(); try { fs.rmSync(messages.LOG, { force: true }); } catch { /* fresh */ } });
test.after(() => { chat.setRunner(null); chat.setDryRun(true); try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ } });

test('a check says who the post would wake, and sends nothing', () => {
  const c = post({ text: 'Leo -> Kano: the lease is signed', check: true });
  assert.equal(c.state, 'checked');
  assert.deepEqual(c.wouldWake, ['kano']);
  assert.equal(c.others, 3);
  assert.equal(c.id, null);
  assert.equal(c.ambiguousNote, undefined, 'nothing to say about a post that reaches the one it names');
  assert.equal(typed, 0, 'nothing was typed into any pane');
  assert.equal(logBytes(), '', 'no row was written');
});

test('CONTROL: the same post without check is sent, typed and recorded', () => {
  const sent = post({ text: 'Leo -> Kano: the lease is signed' });
  assert.equal(sent.state, chat.DELIVERY.PLACED, sent.because || '');
  assert.ok(typed > 0, 'the send types');
  assert.match(logBytes(), /the lease is signed/);
});

test('a check carries the very sentence the send would give, as its last key', () => {
  const text = 'Leo -> Josh: done, ready for you';
  const c = post({ text, check: true });
  assert.equal(c.state, 'checked');
  assert.deepEqual(c.wouldWake, []);
  assert.equal(typeof c.ambiguousNote, 'string');
  assert.equal(Object.keys(c).pop(), 'ambiguousNote', 'the CLIs read the note anchored on the end of the answer');
  assert.equal(logBytes(), '');
  const sent = post({ text });
  assert.equal(sent.state, chat.DELIVERY.PLACED, sent.because || '');
  assert.equal(c.ambiguousNote, sent.ambiguousNote, 'one sentence, said before or after');
  assert.match(sent.ambiguousNote, /Josh/);
});

test('a check of a post that addresses no one wakes no one and has no sentence', () => {
  const c = post({ text: 'the lease is signed', check: true });
  assert.equal(c.state, 'checked');
  assert.deepEqual(c.wouldWake, []);
  assert.equal(c.ambiguousNote, undefined);
});

test('a check is never answered as a repeat of the post that went, and does not make the post a repeat', () => {
  const text = 'Leo -> Kano: the lease is signed';
  const first = post({ text });
  assert.equal(first.state, chat.DELIVERY.PLACED);
  const c = post({ text, check: true });
  assert.equal(c.state, 'checked', 'not the first post\'s receipt');
  assert.equal(c.duplicate, undefined);
  const before = logBytes();
  post({ text: 'Leo -> Mara: a second thing', check: true });
  const sent = post({ text: 'Leo -> Mara: a second thing' });
  assert.equal(sent.state, chat.DELIVERY.PLACED);
  assert.equal(sent.duplicate, undefined, 'the check before it left nothing for the fold to find');
  assert.notEqual(logBytes(), before);
});

test('a check spends nothing from the room: many checks, then the post still goes', () => {
  for (let i = 0; i < 60; i += 1) assert.equal(post({ text: 'Leo -> Kano: note ' + i, check: true }).state, 'checked');
  assert.equal(typed, 0);
  assert.equal(logBytes(), '');
  assert.equal(post({ text: 'Leo -> Kano: the real one' }).state, chat.DELIVERY.PLACED);
});

test('a check is refused as the post would be: an empty message', () => {
  const c = post({ text: '   ', check: true });
  assert.notEqual(c.state, 'checked');
  assert.equal(c.state, chat.DELIVERY.COULD_NOT);
});

test('check must be exactly true: any other value sends, as before', () => {
  for (const v of ['true', 1, {}, false, null]) {
    try { fs.rmSync(messages.LOG, { force: true }); } catch { /* fresh */ }
    chat.resetForTests(); messages.resetForTests(); roomloop.resetForTests();
    const r = post({ text: 'Leo -> Kano: value ' + JSON.stringify(v), check: v });
    assert.equal(r.state, chat.DELIVERY.PLACED, JSON.stringify(v));
  }
});

/* ---- review round 1 ---- */
test('a check never starts the room\'s pause: after one, a post still wakes the ones it names', () => {
  roomloop.setCapForTests(2);
  try {
    assert.equal(post({ text: 'Leo -> Kano: one' }).state, chat.DELIVERY.PLACED);
    assert.equal(post({ text: 'Leo -> Mara: two' }).state, chat.DELIVERY.PLACED);
    const c = post({ text: '@kano @mara three', check: true });
    assert.equal(c.state, 'checked');
    assert.equal(c.paused, true, 'the cap is used, so a post to two members sent now would find the room paused');
    assert.deepEqual(c.wouldWake, []);
    const one = post({ text: 'Leo -> Kano: a handoff', check: true });
    assert.deepEqual(one.wouldWake, ['kano'], 'a post to ONE member goes through a pause, and the check says so');
    assert.equal(roomloop.freesAt(PROJECT, 0), 0, 'CONTROL of the claim: no pause was started by looking');
    const sent = post({ text: '@kano @mara three' });
    assert.equal(sent.outcomes.kano, 'quiet', 'the SEND is what starts the pause, as before');
    assert.notEqual(roomloop.freesAt(PROJECT, 0), 0, 'CONTROL: the instrument sees a pause once one exists');
  } finally { roomloop.setCapForTests(roomloop.LOOP_CAP); }
});

test('a refused check leaves no row; the same refusal of a real post leaves one', () => {
  const board = fleet.install(FLEET());
  try {
    messages.setRunner(() => ({ ok: true, session: 'leo-discord' }));
    arm();
    const c = messages.sendPost({ fromPane: '%7', project: PROJECT, text: 'hello', check: true }, board.agents, ['kano', 'mara']);
    assert.equal(c.state, chat.DELIVERY.COULD_NOT);
    assert.equal(logBytes(), '', 'a check by a non-member wrote nothing');
    const real = messages.sendPost({ fromPane: '%7', project: PROJECT, text: 'hello' }, board.agents, ['kano', 'mara']);
    assert.equal(real.state, chat.DELIVERY.COULD_NOT);
    assert.notEqual(logBytes(), '', 'CONTROL: the real refusal is recorded');
  } finally { board.restore(); }
});

const hold = (text, extra) => post({ text, holdUnreached: true, ...extra });
test('holdUnreached: a post naming someone it will not reach is not sent, and carries the sentence', () => {
  for (const text of ['Leo -> Josh: done', 'Leo \u2192 Josh: done']) {
    const h = hold(text);
    assert.equal(h.state, 'checked', text);
    assert.equal(h.held, true, text);
    assert.equal(typeof h.ambiguousNote, 'string', text);
    assert.equal(Object.keys(h).pop(), 'ambiguousNote');
  }
  assert.equal(typed, 0);
  assert.equal(logBytes(), '');
});

test('holdUnreached CONTROL: a post that reaches the one it names, and one that names no one, are sent', () => {
  assert.equal(hold('Leo -> Kano: done').state, chat.DELIVERY.PLACED);
  assert.equal(hold('the lease is signed').state, chat.DELIVERY.PLACED);
  assert.ok(typed > 0);
});

test('holdUnreached: the held sentence is the one the send gives without it', () => {
  const text = 'Leo -> Josh: done';
  const h = hold(text);
  const sent = post({ text });
  assert.equal(sent.state, chat.DELIVERY.PLACED);
  assert.equal(h.ambiguousNote, sent.ambiguousNote);
});

test('holdUnreached does not start a pause, and must be exactly true', () => {
  roomloop.setCapForTests(1);
  try {
    assert.equal(post({ text: 'Leo -> Kano: one' }).state, chat.DELIVERY.PLACED);
    assert.equal(hold('Leo -> Josh: held').state, 'checked');
    assert.equal(roomloop.freesAt(PROJECT, 0), 0);
  } finally { roomloop.setCapForTests(roomloop.LOOP_CAP); }
  for (const v of ['true', 1, {}]) assert.equal(post({ text: 'Leo -> Josh: v ' + JSON.stringify(v), holdUnreached: v }).state, chat.DELIVERY.PLACED, JSON.stringify(v));
});

/* ---- review round 2 ---- */
test('a post that wakes its addressee is sent though it names someone else it does not reach', () => {
  const sent = hold('Leo -> Kano: I already asked @Josh about the lease');
  assert.equal(sent.state, chat.DELIVERY.PLACED, JSON.stringify(sent));
  assert.equal(hold('@Josh about the lease').state, 'checked', 'CONTROL: the same name in a post that wakes no one is held');
});

test('nothing is held in a room shared with another computer: the name may be the other side\'s', () => {
  assert.equal(hold('Leo -> Josh: done', { federated: true }).state, chat.DELIVERY.PLACED);
  assert.equal(hold('Leo -> Josh: done again').state, 'checked', 'CONTROL: held when the room is this computer\'s alone');
});

/* ---- review round 3 ---- */
test('an answer to a colleague\'s question is sent whatever else it names; a bystander\'s reply naming no member is held', () => {
  const asked = post({ text: 'Kano -> Leo: is the lease signed?' }, 'kano');
  assert.equal(asked.state, chat.DELIVERY.PLACED, asked.because || '');
  const answer = hold('yes, and @casey has the copy', { replyTo: asked.id });
  assert.equal(answer.state, chat.DELIVERY.PLACED, 'it reaches Kano, who asked: ' + JSON.stringify(answer));
  assert.match(answer.ambiguousNote, /casey is not on this project/, 'the sentence follows the post');
  const by = post({ text: 'and @casey has the copy too', replyTo: asked.id, holdUnreached: true }, 'mara');
  assert.equal(by.state, 'checked', 'CONTROL: Mara was not asked, so her reply wakes no one, and it names someone off the project');
  assert.equal(by.held, true);
});

test('a header to a word that is no member (team) wakes no one, so it is held; @all is sent', () => {
  const h = hold('Leo -> team: all done');
  assert.equal(h.state, 'checked');
  assert.match(h.ambiguousNote, /Members you can address/);
  assert.equal(hold('@all all done').state, chat.DELIVERY.PLACED);
});

/* ---- pinned after the mutation run ---- */
test('a post that wakes its addressee and names a colleague off the project is sent, with the sentence after', () => {
  const sent = hold('Leo -> Kano: I already asked @casey about the lease');
  assert.equal(sent.state, chat.DELIVERY.PLACED, JSON.stringify(sent));
  assert.match(sent.ambiguousNote, /casey is not on this project/);
  assert.equal(hold('I already asked @casey about the lease').state, 'checked', 'CONTROL: with no one woken it is held');
});

test('a post to a colleague off the project is sent in a shared room, held in one that is not', () => {
  assert.equal(hold('Leo -> Casey: are you there', { federated: true }).state, chat.DELIVERY.PLACED);
  assert.equal(hold('Leo -> Casey: are you there?').state, 'checked', 'CONTROL');
});
