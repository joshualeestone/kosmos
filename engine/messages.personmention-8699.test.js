'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#8699 (agent feedback 11-17): an agent's room post that named the PERSON by the name their colleagues use
 * ("@Dana", "Leo -> Dana:") reached nobody: the phone's names-you notice fired only for a reply to the person's own
 * post, and the sender was told nothing. The board now reports such a post as namesPerson (which the /api/post route
 * turns into that same notice), and a post that woke no member says it named the person instead of saying the name
 * matched no member. A word that names any agent stays that agent's.
 *
 * Every root is sandboxed, as in messages.unmatched-8566.test.js, whose harness this mirrors.
 *
 *   node --test engine/messages.personmention-8699.test.js
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-personmention-8699-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');

const test = require('node:test');
const assert = require('node:assert/strict');
const chat = require('./chat');
const messages = require('./messages');
const you = require('./you');
const fleet = require('../test-support/fleet');
const roomloop = require('./roomloop');

const PROJECT = 'henderson-lease';
const MEMBERS = ['leo', 'kano', 'mara'];
const FLEET = (extra = []) => [
  fleet.agent('leo', { state: 'idle' }),
  fleet.agent('kano', { state: 'idle' }),
  fleet.agent('mara', { state: 'idle' }),
  ...extra,
];

function arm() {
  chat.setRunner((args) => (args[0] === 'display-message'
    ? { ran: true, spawnFailed: false, status: 0, out: '2.1.212\t\t0\n', err: '' }
    : { ran: true, spawnFailed: false, status: 0, out: '', err: '' }));
  chat.setDryRun(false);
}
function send(text, agents = FLEET(), extra = {}) {
  const board = fleet.install(agents);
  try {
    messages.setRunner(() => ({ ok: true, session: 'leo-discord' }));
    arm();
    const sent = messages.sendPost({ fromPane: '%7', project: PROJECT, text, ...extra }, board.agents, MEMBERS);
    assert.equal(sent.state, chat.DELIVERY.PLACED, sent.because || '');
    return sent;
  } finally { board.restore(); }
}
const saveName = (name) => you.save({ name, does: 'Runs a small firm' });
const forget = () => { try { fs.rmSync(you.FILE, { force: true }); } catch { /* fresh */ } };

test.beforeEach(() => { chat.resetForTests(); messages.resetForTests(); roomloop.resetForTests(); forget(); try { fs.rmSync(messages.LOG, { force: true }); } catch { /* fresh */ } });
test.after(() => { chat.setRunner(null); chat.setDryRun(true); try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ } });

// kosmos#8699 (12-01): the person is never a member of a room, so the sender is told so and how to reach them, at once.
const NAMED = /^This post names Dana, the person who runs this computer, who is not a member of this room, so it woke no one; they see it when they read the room\. To reach them, use kosmos reply\.$/;
const ALSO = /^This post also names Dana, the person who runs this computer, who is not a member of this room; they see it when they read the room\. To reach them, use kosmos reply\.$/;

test('an @-name of the person by their first name is reported as naming them, and the sender is told', () => {
  saveName('Dana Reyes');
  const sent = send('@Dana can you approve the lease draft?');
  assert.equal(sent.namesPerson, true, 'the post that names the person must say so, or no notice reaches them');
  assert.match(String(sent.ambiguousNote), NAMED);
});

test('the note holds no double quote, which kosmos post reads the note up to, even for a name typed with one', () => {
  saveName('Dana Reyes');
  for (const text of ['@Dana can you look?', 'Leo -> Dana: look', 'Leo -> Dana re the "lease": look']) {
    const n = String(send(text).ambiguousNote || '');
    assert.match(n, /the person who runs this computer/, text);
    assert.doesNotMatch(n, /"/, text);
  }
});

test('CONTROL: with no About-you name saved, @Dana names nobody and nothing claims it reached the person', () => {
  const sent = send('@Dana can you approve the lease draft?');
  assert.equal(sent.namesPerson, undefined);
  assert.doesNotMatch(String(sent.ambiguousNote || ''), /the person who runs this computer/);
});

test('a header to the person names them, and the header note no longer says the name matched no member', () => {
  saveName('Dana Reyes');
  const sent = send('Leo -> Dana: the draft is ready for you');
  assert.equal(sent.namesPerson, true);
  assert.match(String(sent.ambiguousNote), NAMED);
  assert.doesNotMatch(String(sent.ambiguousNote), /is not the name of any member/);
});

test('CONTROL: the same header with no name saved keeps the kosmos#8566 sentence', () => {
  const sent = send('Leo -> Dana: the draft is ready for you');
  assert.equal(sent.namesPerson, undefined);
  assert.match(String(sent.ambiguousNote), /^Dana is not the name of any member of this project, so this post woke no one by it/);
});

test('one header target is never both the person and a name no member has', () => {
  saveName('Dana Reyes');
  for (const text of ["Leo -> Dana's desk: please look", 'Leo -> Dana re the lease: please look', 'Leo -> Dana Reyes: please look']) {
    const sent = send(text);
    assert.equal(sent.namesPerson, true, text);
    assert.match(String(sent.ambiguousNote), /^This post names Dana( Reyes)?, the person who runs this computer, who is not a member of this room, so it woke no one; they see it when they read the room\. To reach them, use kosmos reply\.$/, text);
    assert.doesNotMatch(String(sent.ambiguousNote), /is not the name of any member/, text);
  }
});

test('an arrow header with no sender names the person, as it addresses a member', () => {
  saveName('Dana Reyes');
  assert.equal(send('-> Dana: please look').namesPerson, true);
  assert.equal(send('-> kano: please look').namesPerson, undefined, 'CONTROL: to a member it does not');
});

test('a room shared with another computer and the person\'s own post never name the person', () => {
  saveName('Dana Reyes');
  const shared = send('@Dana shared room', FLEET(), { federated: true });
  assert.equal(shared.namesPerson, undefined);
  assert.doesNotMatch(String(shared.ambiguousNote || ''), /the person who runs this computer/);
  assert.equal(send('@Dana this room only', FLEET(), { federated: false }).namesPerson, true, 'CONTROL: unshared it does');
  const board = fleet.install(FLEET());
  try {
    messages.setRunner(() => ({ ok: true, session: 'leo-discord' }));
    arm();
    assert.equal(messages.sendPost({ operator: true, project: PROJECT, text: '@Dana note to self' }, board.agents, MEMBERS).namesPerson, undefined);
  } finally { board.restore(); }
});

test('a reply that also names the person still says so', () => {
  saveName('Dana Reyes');
  const board = fleet.install(FLEET());
  try {
    messages.setRunner(() => ({ ok: true, session: 'kano-discord' }));
    arm();
    const asked = messages.sendPost({ fromPane: '%8', project: PROJECT, text: 'Kano -> Leo: can you check?' }, board.agents, MEMBERS);
    assert.equal(asked.state, chat.DELIVERY.PLACED, asked.because || '');
    const askedId = messages.readLog().filter((m) => m && m.kind === 'post').pop().id;
    messages.setRunner(() => ({ ok: true, session: 'leo-discord' }));
    const reply = messages.sendPost({ fromPane: '%7', project: PROJECT, text: '@Dana checked, it is fine', replyTo: askedId }, board.agents, MEMBERS);
    assert.equal(reply.repliesToPerson, false, 'PRE-CONTROL: it answers an agent, not the person');
    assert.equal(reply.namesPerson, true);
    // 12-01: a reply to an agent is told too (kosmos#8566's header sentence stays off replies; this one is about the person).
    assert.match(String(reply.ambiguousNote), ALSO, 'a reply to an agent that names the person must say the room does not reach them');
  } finally { board.restore(); }
});

test('the whole name and the room\'s own word for the person name them too; case and a possessive do not matter', () => {
  saveName('Dana Reyes');
  assert.equal(send('@DanaReyes please look').namesPerson, true);
  assert.equal(send('@operator please look').namesPerson, true);
  assert.equal(send('Leo -> operator notes: please look').namesPerson, undefined, 'operator as a noun in a header is not the person');
  assert.equal(send('Leo -> operator: please look').namesPerson, true, 'CONTROL: operator as the whole target is');
  assert.equal(send('@dana please look').namesPerson, true);
});

test('CONTROL: a header to a different person who shares the first name does not name the person', () => {
  saveName('Dana Reyes');
  assert.equal(send('Leo -> Dana Smith: please look').namesPerson, undefined, 'Dana Smith is not Dana Reyes');
  assert.equal(send('Leo -> Dana Reyes: please look').namesPerson, true, 'CONTROL: the whole name does');
});

test('CONTROL: a word that is not the person, in code, or a mere mention of their name without @ does not name them', () => {
  saveName('Dana Reyes');
  assert.equal(send('@Danae please look').namesPerson, undefined, 'a longer word is not the name');
  assert.equal(send('run `@Dana` in the shell').namesPerson, undefined, 'code is not a mention');
  assert.equal(send('Dana said the lease is fine').namesPerson, undefined, 'a plain word never addresses');
  assert.equal(send('@R please look').namesPerson, undefined);
});

test('a word that names an agent on this computer is the agent, never the person', () => {
  saveName('Dana Reyes');
  const withDana = FLEET([fleet.agent('dana', { state: 'idle' })]);
  assert.equal(send('@Dana please look', withDana).namesPerson, undefined, 'an off-project agent named dana keeps the name');
  assert.equal(send('Leo -> Dana: please look', withDana).namesPerson, undefined);
  const withDanaBot = FLEET([fleet.agent('danabot', { state: 'idle', displayName: 'Dana Bot' })]);
  assert.equal(send('Leo -> Dana: please look', withDanaBot).namesPerson, undefined, 'one word of an agent name is the agent');
  assert.equal(send('@DanaReyes please look', withDanaBot).namesPerson, true, 'CONTROL: the whole name still names the person');
});

test('a post that wakes a member and names the person says the room does not reach them, without the woke-no-one words', () => {
  saveName('Dana Reyes');
  const sent = send('@kano and @Dana: the lease draft is up');
  assert.equal(sent.namesPerson, true);
  assert.match(String(sent.ambiguousNote), ALSO);
  assert.doesNotMatch(String(sent.ambiguousNote), /woke no one/);
});

test('CONTROL: a reply to the person\'s own post that names them is not told to use kosmos reply (it reaches them already)', () => {
  saveName('Dana Reyes');
  const board = fleet.install(FLEET());
  try {
    messages.setRunner(() => ({ ok: true, session: 'leo-discord' }));
    arm();
    const asked = messages.sendPost({ operator: true, project: PROJECT, text: '@leo can you check the lease?' }, board.agents, MEMBERS);
    assert.equal(asked.state, chat.DELIVERY.PLACED, asked.because || '');
    const askedId = messages.readLog().filter((m) => m && m.kind === 'post').pop().id;
    const reply = messages.sendPost({ fromPane: '%7', project: PROJECT, text: '@Dana checked, it is fine', replyTo: askedId }, board.agents, MEMBERS);
    assert.equal(reply.repliesToPerson, true, 'PRE-CONTROL: it answers the person');
    assert.equal(reply.namesPerson, true);
    assert.doesNotMatch(String(reply.ambiguousNote || ''), /kosmos reply/);
  } finally { board.restore(); }
});

test('CONTROL: an ordinary post with a name saved reports nothing', () => {
  saveName('Dana Reyes');
  const sent = send('@kano the lease draft is up');
  assert.equal(sent.namesPerson, undefined);
});

test('review 1: a header to a stranger and an @-name of the person give the kosmos reply pointer once', () => {
  saveName('Dana Reyes');
  for (const text of ['Leo -> Bob: @Dana please look', 'Leo -> Bob: @operator look']) {
    const n = String(send(text).ambiguousNote || '');
    assert.match(n, /^Bob is not the name of any member/, 'PRE-CONTROL: the stranger is still told: ' + text);
    assert.equal(n.split('kosmos reply').length - 1, 1, 'the pointer is given exactly once: ' + n);
  }
});

test('review 1: with an About-you name saved, a header to someone else gets no kosmos reply pointer; with none, it does', () => {
  saveName('Dana Reyes');
  const saved = String(send('Leo -> Bob: hi').ambiguousNote || '');
  assert.match(saved, /^Bob is not the name of any member/);
  assert.doesNotMatch(saved, /kosmos reply/, 'Bob is not the person, whose name is saved');
  forget();   // another text: the same post again within the window folds into the first and carries no note
  assert.match(String(send('Leo -> Bob: hello again').ambiguousNote || ''), /use kosmos reply\.$/, 'CONTROL: with no name saved, Bob may be the person');
});

test('review 1: a reply that woke no one (its post asked nobody) says it woke no one, not "also"', () => {
  saveName('Dana Reyes');
  const board = fleet.install(FLEET());
  try {
    messages.setRunner(() => ({ ok: true, session: 'kano-discord' }));
    arm();
    const said = messages.sendPost({ fromPane: '%8', project: PROJECT, text: 'Lease draft is up.' }, board.agents, MEMBERS);
    assert.equal(said.state, chat.DELIVERY.PLACED, said.because || '');
    const saidId = messages.readLog().filter((m) => m && m.kind === 'post').pop().id;
    messages.setRunner(() => ({ ok: true, session: 'leo-discord' }));
    const reply = messages.sendPost({ fromPane: '%7', project: PROJECT, text: '@Dana fine by me', replyTo: saidId }, board.agents, MEMBERS);
    assert.ok(Object.values(reply.outcomes || {}).every((o) => o === 'quiet'), 'PRE-CONTROL: the reply woke no member: ' + JSON.stringify(reply.outcomes));
    assert.match(String(reply.ambiguousNote), NAMED);
  } finally { board.restore(); }
});
