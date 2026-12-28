'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#11910: a room request plainly in one member's lane drew a "this is yours" from two or three others, so it
 * reached the owner three or four times. A relay that cites the post (`kosmos msg --in-reply-to <postId> <name>`) is
 * held back, in words to its sender, when the recipient already holds the post's claim, or when another agent already
 * told them about that post in the last 30 minutes. Each refusal has a control that sends.
 *
 *   node --test engine/relayfold-11910.test.js
 */

const os = require('node:os');
const path = require('node:path');
// Sandboxed BEFORE any engine require (messages.test.js does the same): the engine writes its log under the data root.
const SANDBOX = path.join(os.tmpdir(), 'kosmos-relayfold-test-' + process.pid);
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch-jobs');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'Projects');

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const chat = require('./chat');
const messages = require('./messages');
const fleet = require('../test-support/fleet');

const MEMBERS = ['leo', 'mara', 'april'];

function ok(out) { return { ran: true, spawnFailed: false, status: 0, out: out || '', err: '' }; }
function arm() {
  const calls = [];
  const fn = (args) => {
    calls.push(args);
    if (args[0] === 'display-message') return ok('2.1.212\t\t0\n');
    return ok();
  };
  fn.pastes = () => calls.filter((a) => a[0] === 'set-buffer').length;
  chat.setRunner(fn);
  chat.setDryRun(false);
  return fn;
}
function as(session) { messages.setRunner(() => ({ ok: true, session: session + '-discord' })); }
function append(row) {
  fs.mkdirSync(path.dirname(messages.LOG), { recursive: true });
  fs.appendFileSync(messages.LOG, JSON.stringify(row) + '\n', 'utf8');
}
function seedPost(id) {
  append({ kind: 'post', id, project: 'p', from: 'you', operator: true, to: MEMBERS, text: 'can someone fix the login page', outcomes: {}, at: new Date().toISOString() });
}
const ago = (min) => new Date(Date.now() - min * 60000).toISOString();
const claim = (from, of = 'm1', mode = 'claim') => messages.react({ project: 'p', of, from, members: MEMBERS, claim: mode });
function relay(from, to, inReplyTo, text = 'this one is yours') {
  chat.resetForTests();
  as(from);
  const tmux = arm();
  const r = messages.send({ fromPane: '%7', to, text, inReplyTo }, board.agents);
  // A seeded id that collides with a minted one is refused by the citation check, not by this card's: never a pass.
  assert.doesNotMatch(String(r.because || ''), /^in_reply_to must/, 'refused by the citation check, so this arm tests nothing: ' + r.because);
  return { r, typed: tmux.pastes() > 0 };
}
const lq = require('./limitqueue');
// A copy kept for mara, as sendWithDelivery keeps one: its row and its queue entry.
function keep(id, inReplyTo, at) {
  append({ kind: 'message', id, from: 'leo', to: 'mara', text: 'this one is yours', in_reply_to: inReplyTo, at, state: 'held', heldUntil: null });
  assert.equal(lq.addOrWhy('mara', { id, from: 'leo', envelope: '[message from your colleague leo] this one is yours', at, reset: at }), '');
}
const refusedRows = () => messages.record().rows.filter((m) => m && m.kind === 'refused');

let board;
test.beforeEach(() => {
  chat.resetForTests(); messages.resetForTests();
  try { fs.rmSync(messages.LOG, { force: true }); } catch { /* fresh */ }
  try { fs.rmSync(lq.dir(), { recursive: true, force: true }); } catch { /* fresh */ }
  board = fleet.install(MEMBERS.map((n) => fleet.agent(n, { state: 'idle' })));
});
test.afterEach(() => { board.restore(); });
test.after(() => { try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ } });

test('a relay to the agent who holds the post is held back and names the claim; control: before the claim it is sent', () => {
  seedPost('m1');
  // CONTROL: nobody holds m1 and nobody has told mara, so leo's relay goes.
  const before = relay('leo', 'mara', 'm1');
  assert.equal(before.r.state, chat.DELIVERY.PLACED, before.r.because);
  assert.equal(before.typed, true);

  assert.equal(claim('mara').ok, true);
  const after = relay('april', 'mara', 'm1');
  assert.equal(after.r.state, chat.DELIVERY.COULD_NOT, 'a relay reached the agent who already holds the post');
  assert.equal(after.r.because, 'mara already claimed m1 (just now), so nothing was sent: it is theirs. If this is something else they need, not a relay, send it again without --in-reply-to; if it is not theirs after all, say so under the post in the room');
  assert.equal(after.typed, false, 'the held-back relay was typed into mara\'s pane anyway');
  assert.ok(refusedRows().some((m) => m.from === 'april' && m.to === 'mara' && /already claimed m1/.test(m.because)), 'the refusal is not on the record');
});

test('a second agent\'s relay about an unclaimed post is held back and names the first; control: past 30 minutes it is sent', () => {
  seedPost('m1');
  assert.equal(relay('leo', 'mara', 'm1').r.state, chat.DELIVERY.PLACED);
  const second = relay('april', 'mara', 'm1', 'm1 looks like your lane');
  assert.equal(second.r.state, chat.DELIVERY.COULD_NOT, 'a second relay about the same post reached mara');
  assert.match(second.r.because, /^leo already told mara about m1 \(just now, m2\), so nothing was sent\. If this is something else they need, not a relay, send it again without --in-reply-to; if it is not theirs after all, say so under the post in the room$/);
  assert.equal(second.typed, false);

  // CONTROL: the same relay, when leo's was 31 minutes ago, goes.
  seedPost('m10');
  append({ kind: 'message', id: 'm11', from: 'leo', to: 'mara', text: 'this one is yours', in_reply_to: 'm10', at: ago(31), state: 'placed' });
  const late = relay('april', 'mara', 'm10');
  assert.equal(late.r.state, chat.DELIVERY.PLACED, late.r.because);
});

test('only a relay that cites the post is matched: no citation, a non-holder, a sender\'s own second note, and a reply to a direct message all go', () => {
  seedPost('m1');
  assert.equal(claim('mara').ok, true);
  // No citation: the words are never read.
  assert.equal(relay('april', 'mara', undefined, 'm1 is yours').r.state, chat.DELIVERY.PLACED);
  // To someone other than the holder: may be deliberate ("mara took this").
  assert.equal(relay('april', 'leo', 'm1', 'mara has m1, talk to her').r.state, chat.DELIVERY.PLACED);

  seedPost('m5');
  assert.equal(relay('leo', 'mara', 'm5').r.state, chat.DELIVERY.PLACED);
  // The same sender again, in other words: not "another agent already told them".
  assert.equal(relay('leo', 'mara', 'm5', 'and the logs are in the room').r.state, chat.DELIVERY.PLACED);

  // A reply to a direct message is not a relay about a room post.
  const dm = relay('mara', 'leo', undefined, 'which page?');
  assert.equal(dm.r.state, chat.DELIVERY.PLACED);
  assert.equal(relay('april', 'leo', undefined, 'unrelated').r.state, chat.DELIVERY.PLACED);
  assert.equal(relay('leo', 'mara', dm.r.id, 'the login page').r.state, chat.DELIVERY.PLACED);
});

test('a released claim holds nothing back, and a relay kept for an agent and then dropped never reached them', () => {
  seedPost('m1');
  assert.equal(claim('mara').ok, true);
  assert.equal(claim('mara', 'm1', 'release').ok, true);
  assert.equal(relay('april', 'mara', 'm1').r.state, chat.DELIVERY.PLACED, 'a given-back post still held a relay back');

  seedPost('m20');
  keep('m21', 'm20', ago(2));
  assert.equal(relay('april', 'mara', 'm20').r.state, chat.DELIVERY.COULD_NOT, 'CONTROL: a kept relay still waiting did not count');
  // Dropped by the sweep, as limitqueue does it: out of the queue, and a held-dropped row.
  lq.remove('mara', 'm21');
  append({ kind: 'held-dropped', of: 'm21', from: 'leo', to: 'mara', at: ago(1) });
  { const d = relay('april', 'mara', 'm20'); assert.equal(d.r.state, chat.DELIVERY.PLACED, 'a dropped kept copy counted as having told mara: ' + d.r.because); }
  // CONTROL: a kept copy still waiting does count (it will reach her).
  seedPost('m30');
  keep('m31', 'm30', ago(2));
  const kept = relay('april', 'mara', 'm30');
  assert.equal(kept.r.state, chat.DELIVERY.COULD_NOT);
  assert.match(kept.r.because, /^leo already told mara about m30 \(2 minutes ago, m31\)/);
});

test('the working rules and the claim guide say to send a relay with the post as its --in-reply-to', () => {
  const defaults = require('./defaults');
  for (const p of defaults.PLATFORMS) {
    const flat = defaults.blockFor(p).replace(/\s+/g, ' ');
    assert.match(flat, /To tell a member a post is theirs: `kosmos msg --in-reply-to <postId> <name> "\.\.\."`, not sent if they have it\./, p + ': the relay sentence left the working rules');
  }
  const g = require('./claimguide').guideText().replace(/\s+/g, ' ');
  assert.match(g, /`kosmos msg --in-reply-to <postId> <name> '<what you tell them>'`\. Nothing is sent, and you are told why, when they claimed it in the last 30 minutes, or when nobody holds it and another agent already told them about that post in the last 30 minutes \(or is telling them now: yours waits up to 8 seconds for theirs first; or Kosmos is keeping that message for them\)\./);
  assert.match(g, /send it without --in-reply-to\. Never held back this way: a message about a post you wrote or that names you, one to the agent who wrote it, one to an agent who has spoken to you since it \(a direct message, a room post naming you, or a room answer under your post\), and one to an agent who claimed it and gave it back\./);
});

// Review 1, finding 1: the router resolves case (#989), so a relay to `Mara` is a relay to mara.
test('a relay typed with another case of the name is held back as one to that agent; control: to another agent it goes', () => {
  seedPost('m1');
  assert.equal(claim('mara').ok, true);
  const shout = relay('april', 'Mara', 'm1');
  assert.equal(shout.r.state, chat.DELIVERY.COULD_NOT, 'Mara reached mara, who holds the post');
  assert.match(shout.r.because, /^mara already claimed m1 /);
  assert.equal(shout.typed, false);
  seedPost('m2');
  assert.equal(relay('leo', 'mara', 'm2').r.state, chat.DELIVERY.PLACED);
  const second = relay('april', 'MARA', 'm2');
  assert.equal(second.r.state, chat.DELIVERY.COULD_NOT, 'a case variant got a second relay through');
  assert.equal(relay('april', 'Leo', 'm2', 'can you look too').r.state, chat.DELIVERY.PLACED, 'CONTROL: another agent was held back');
});

// Review 1, finding 2: answers to an agent's own request are not relays.
test('answers to an agent\'s own post all go, even once it claimed it; control: the same answers about the person\'s post are held back', () => {
  append({ kind: 'post', id: 'm1', project: 'p', from: 'mara', to: ['leo', 'april'], text: 'can someone review my change', outcomes: {}, at: new Date().toISOString() });
  assert.equal(relay('leo', 'mara', 'm1', 'two findings').r.state, chat.DELIVERY.PLACED);
  assert.equal(relay('april', 'mara', 'm1', 'one more finding').r.state, chat.DELIVERY.PLACED, 'a second answer to mara\'s own request was held back');
  assert.equal(claim('mara').ok, true);
  assert.equal(relay('april', 'mara', 'm1', 'and a nit').r.state, chat.DELIVERY.PLACED, 'an answer to mara\'s own claimed post was held back');
  seedPost('m5');
  assert.equal(relay('leo', 'mara', 'm5').r.state, chat.DELIVERY.PLACED);
  assert.equal(relay('april', 'mara', 'm5').r.state, chat.DELIVERY.COULD_NOT, 'CONTROL: the person\'s post was not held back either');
});

// Review 1, finding 3 and review 4, warning 1: the row is written when delivery settles, so another agent's relay
// while one is being typed waits for it and asks again: refused once it reached them, sent if it failed.
test('a second relay while the first is being typed waits for it: refused once it reached them; control: sent when it failed', async () => {
  seedPost('m1');
  let release;
  const slow = () => new Promise((resolve) => { release = (state) => resolve({ state, because: 'pane gone' }); });
  as('leo');
  const first = messages._sendWithDelivery({ fromPane: '%7', to: 'mara', text: 'this one is yours', inReplyTo: 'm1' }, board.agents, slow);
  assert.equal(typeof first.then, 'function', 'the first relay did not go the asynchronous way');
  as('april');
  const typed = [];
  const fast = (to) => { typed.push(to); return Promise.resolve({ state: chat.DELIVERY.PLACED }); };
  const during = messages._sendWithDelivery({ fromPane: '%7', to: 'mara', text: 'm1 is your lane', inReplyTo: 'm1' }, board.agents, fast);
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(typed, [], 'the second relay was typed while the first was still being typed');
  release(chat.DELIVERY.PLACED);
  assert.equal((await first).state, chat.DELIVERY.PLACED);
  const r = await during;
  assert.equal(r.state, chat.DELIVERY.COULD_NOT, 'two relays in flight together both went');
  assert.match(r.because, /^leo already told mara about m1 \(just now, m2\), so nothing was sent\./);
  assert.deepEqual(typed, []);

  // CONTROL (review 4): the first relay's typing fails, so the one that waited is sent and mara still hears of it.
  seedPost('m9');
  as('leo');
  const lost = messages._sendWithDelivery({ fromPane: '%7', to: 'mara', text: 'this one is yours', inReplyTo: 'm9' }, board.agents, slow);
  as('april');
  const waited = messages._sendWithDelivery({ fromPane: '%7', to: 'mara', text: 'm9 is yours', inReplyTo: 'm9' }, board.agents, fast);
  await new Promise((r2) => setImmediate(r2));
  assert.deepEqual(typed, [], 'CONTROL: the waiting relay was typed before the first settled');
  release(chat.DELIVERY.COULD_NOT);
  assert.equal((await lost).state, chat.DELIVERY.COULD_NOT);
  assert.equal((await waited).state, chat.DELIVERY.PLACED, 'mara was left with no relay when the first one failed');
  assert.deepEqual(typed, ['mara']);
});

// Review 4, warning 1: a synchronous send cannot wait, so it is refused and says to try again if the first fails.
test('a synchronous send while a relay is being typed is refused (the outbox drain, which tries it again by itself)', async () => {
  seedPost('m1');
  let release;
  as('leo');
  const first = messages._sendWithDelivery({ fromPane: '%7', to: 'mara', text: 'this one is yours', inReplyTo: 'm1' }, board.agents,
    () => new Promise((resolve) => { release = () => resolve({ state: chat.DELIVERY.PLACED }); }));
  const sync = relay('april', 'mara', 'm1');
  assert.equal(sync.r.state, chat.DELIVERY.COULD_NOT);
  assert.equal(sync.r.because, 'leo is telling mara about m1 right now, so nothing was sent. If this is something else they need, not a relay, send it again without --in-reply-to; if it is not theirs after all, say so under the post in the room');
  assert.equal(sync.typed, false);
  release();
  await first;
});

// Review 1, findings 4 and 5: a kept copy still to be typed counts at any age; one whose typing failed does not.
test('a kept relay still waiting counts at any age, one typed later and failed does not', () => {
  seedPost('m1');
  keep('m2', 'm1', ago(240));
  const old = relay('april', 'mara', 'm1');
  assert.equal(old.r.state, chat.DELIVERY.COULD_NOT, 'a kept relay four hours old, still to be typed, did not count');
  // Review 2: a held row the queue no longer keeps (lost with no drop row) holds nothing back.
  lq.remove('mara', 'm2');
  assert.equal(lq.list('mara').length, 0, 'the fixture could not take the entry out of the queue');
  assert.equal(relay('april', 'mara', 'm1').r.state, chat.DELIVERY.PLACED, 'a held row the queue lost still held relays back');
  seedPost('m5');
  append({ kind: 'message', id: 'm6', from: 'leo', to: 'mara', text: 'this one is yours', in_reply_to: 'm5', at: ago(3), state: 'held', heldUntil: null });
  append({ kind: 'held-delivered', of: 'm6', from: 'leo', to: 'mara', at: ago(1), state: 'could_not' });
  assert.equal(relay('april', 'mara', 'm5').r.state, chat.DELIVERY.PLACED, 'a kept relay whose typing failed counted as having told mara');
});

// Review 2, warning 1: a relay holds back relays, never the owner's own conversation about the post.
test('an answer to a question the recipient asked since the post goes, claimed or not; control: an unasked one is held back', () => {
  seedPost('m1');
  assert.equal(relay('leo', 'mara', 'm1').r.state, chat.DELIVERY.PLACED);
  assert.equal(relay('april', 'mara', 'm1').r.state, chat.DELIVERY.COULD_NOT, 'CONTROL: an unasked second relay went');
  assert.equal(relay('mara', 'april', 'm1', 'april, where does the login config live?').r.state, chat.DELIVERY.PLACED);
  assert.equal(relay('april', 'mara', 'm1', 'it is in config/auth.json').r.state, chat.DELIVERY.PLACED, 'the answer mara asked for was held back');
  assert.equal(claim('mara').ok, true);
  assert.equal(relay('april', 'mara', 'm1', 'and the test is auth.test.js').r.state, chat.DELIVERY.PLACED, 'once mara claimed it, her own conversation was held back');
  // CONTROL: mara never messaged leo, so leo's relay after her claim is held back.
  assert.equal(relay('leo', 'mara', 'm1', 'still yours').r.state, chat.DELIVERY.COULD_NOT, 'CONTROL: a relay from an agent mara never asked was not held back after her claim');
});

// Review 2, nit 3: the refused row keeps no age, so the same refusal retried a minute later is still one row.
test('the same held-back relay retried is one refused row; the sender still hears the age', () => {
  seedPost('m1');
  assert.equal(claim('mara').ok, true);
  const once = relay('april', 'mara', 'm1');
  assert.match(once.r.because, /\(just now\)/);
  relay('april', 'mara', 'm1', 'this one is yours, really');
  const rows = refusedRows().filter((m) => m.from === 'april' && m.to === 'mara');
  assert.equal(rows.length, 1, 'each retry wrote its own refused row');
  assert.equal(rows[0].because, 'mara already claimed m1, so nothing was sent: it is theirs. If this is something else they need, not a relay, send it again without --in-reply-to; if it is not theirs after all, say so under the post in the room');
});

// Review 3, blocker: a question asked in the room counts as the recipient speaking first, and every refusal says how
// to send something that is not a relay.
test('an answer to a room post that named the sender goes; control: a room post naming someone else does not open it', () => {
  seedPost('m1');
  assert.equal(claim('mara').ok, true);
  append({ kind: 'post', id: 'm2', project: 'p', from: 'mara', to: ['leo', 'april'], text: 'Mara -> Leo: which page?', addressed: ['leo'], outcomes: {}, at: new Date().toISOString() });
  const april = relay('april', 'mara', 'm1', 'the login page, I think');
  assert.equal(april.r.state, chat.DELIVERY.COULD_NOT, 'CONTROL: a room post naming leo opened the post to april');
  assert.match(april.r.because, /send it again without --in-reply-to/, 'the refusal does not say how to send something that is not a relay');
  assert.equal(relay('leo', 'mara', 'm1', 'the login page').r.state, chat.DELIVERY.PLACED, 'leo answered the question mara asked him in the room and was held back');
  // The way through the refusal names: the same words without the citation go.
  assert.equal(relay('april', 'mara', undefined, 'the login page, I think').r.state, chat.DELIVERY.PLACED);
});

// Review 3, nit 2: a claim given back opens the post to relays again, even with an earlier relay in the window.
test('a recipient who claimed and gave the post back is open to relays; control: while it was claimed, refused', () => {
  seedPost('m1');
  assert.equal(relay('leo', 'mara', 'm1').r.state, chat.DELIVERY.PLACED);
  assert.equal(claim('mara').ok, true);
  assert.equal(relay('april', 'mara', 'm1').r.state, chat.DELIVERY.COULD_NOT, 'CONTROL: not held back while claimed');
  assert.equal(claim('mara', 'm1', 'release').ok, true);
  assert.equal(relay('april', 'mara', 'm1', 'can you take it after all?').r.state, chat.DELIVERY.PLACED, 'an earlier relay still held the given-back post');
});

// Review 3, nit 3: a kept relay typed later counts for the window from its typing, and not after.
test('a kept relay typed later counts in the window from its typing; control: past the window it does not', () => {
  seedPost('m1');
  append({ kind: 'message', id: 'm2', from: 'leo', to: 'mara', text: 'this one is yours', in_reply_to: 'm1', at: ago(90), state: 'held', heldUntil: null });
  append({ kind: 'held-delivered', of: 'm2', from: 'leo', to: 'mara', at: ago(5), state: 'placed' });
  assert.equal(relay('april', 'mara', 'm1').r.state, chat.DELIVERY.COULD_NOT, 'a kept relay typed five minutes ago did not count');
  seedPost('m5');
  append({ kind: 'message', id: 'm6', from: 'leo', to: 'mara', text: 'this one is yours', in_reply_to: 'm5', at: ago(90), state: 'held', heldUntil: null });
  append({ kind: 'held-delivered', of: 'm6', from: 'leo', to: 'mara', at: ago(40), state: 'placed' });
  assert.equal(relay('april', 'mara', 'm5').r.state, chat.DELIVERY.PLACED, 'a kept relay typed forty minutes ago still counted');
});

// Review 3, nit 1: two relays in flight from one sender keep the hold until both settle.
test('a second relay in flight from the same sender does not end the first one\'s hold when it settles', async () => {
  seedPost('m1');
  const gates = [];
  const slow = () => new Promise((resolve) => { gates.push((state) => resolve({ state, because: 'pane gone' })); });
  as('leo');
  const a = messages._sendWithDelivery({ fromPane: '%7', to: 'mara', text: 'this one is yours', inReplyTo: 'm1' }, board.agents, slow);
  const b = messages._sendWithDelivery({ fromPane: '%7', to: 'mara', text: 'and the logs are in the room', inReplyTo: 'm1' }, board.agents, slow);
  assert.equal(gates.length, 2);
  gates[1](chat.DELIVERY.COULD_NOT);
  assert.equal((await b).state, chat.DELIVERY.COULD_NOT);
  // leo's second relay failed and left nothing on the record: only the first one's mark can make april wait.
  const typed = [];
  const fast = (to) => { typed.push(to); return Promise.resolve({ state: chat.DELIVERY.PLACED }); };
  as('april');
  const during = messages._sendWithDelivery({ fromPane: '%7', to: 'mara', text: 'm1 is yours', inReplyTo: 'm1' }, board.agents, fast);
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(typed, [], 'the second relay settling ended the first relay\'s hold');
  gates[0](chat.DELIVERY.PLACED);
  await a;
  assert.equal((await during).state, chat.DELIVERY.COULD_NOT);
});

// Review 4, nits 2 and 3: a room answer under the sender's own post counts as speaking to them; an old plain raised
// hand taken off is not a claim given back.
test('a room answer under the sender\'s post opens the post to them; a plain raised hand taken off does not reopen it', () => {
  seedPost('m1');
  assert.equal(relay('leo', 'mara', 'm1').r.state, chat.DELIVERY.PLACED);
  append({ kind: 'post', id: 'm3', project: 'p', from: 'april', to: ['leo', 'mara'], text: 'which browser shows it?', outcomes: {}, at: new Date().toISOString() });
  assert.equal(relay('april', 'mara', 'm1').r.state, chat.DELIVERY.COULD_NOT, 'CONTROL: april\'s own room question opened the post with no answer');
  append({ kind: 'post', id: 'm4', project: 'p', from: 'mara', to: ['leo', 'april'], text: 'safari', replyTo: 'm3', outcomes: {}, at: new Date().toISOString() });
  assert.equal(relay('april', 'mara', 'm1', 'it reproduces on safari 19').r.state, chat.DELIVERY.PLACED, 'mara answered april in the room and april was held back');

  seedPost('m10');
  assert.equal(relay('leo', 'mara', 'm10').r.state, chat.DELIVERY.PLACED);
  append({ kind: 'reaction', project: 'p', of: 'm10', emoji: '\u{1F64B}', op: 'add', from: 'mara', at: ago(1) });
  append({ kind: 'reaction', project: 'p', of: 'm10', emoji: '\u{1F64B}', op: 'remove', from: 'mara', at: new Date().toISOString() });
  assert.equal(relay('april', 'mara', 'm10').r.state, chat.DELIVERY.COULD_NOT, 'an old plain raised hand taken off read as a claim given back');
});

// Review 5, blocker: an agent's own post is its request, so its author's follow-ups about it are never relays.
test('the post\'s author follows up with the claimer, or after another agent\'s relay; control: another agent is refused', () => {
  append({ kind: 'post', id: 'm1', project: 'p', from: 'april', to: ['leo', 'mara'], text: 'who can review my change', outcomes: {}, at: new Date().toISOString() });
  assert.equal(relay('leo', 'mara', 'm1').r.state, chat.DELIVERY.PLACED);
  assert.equal(relay('april', 'mara', 'm1', 'here is the branch').r.state, chat.DELIVERY.PLACED, 'the author\'s follow-up after leo\'s relay was refused');
  assert.equal(claim('mara').ok, true);
  assert.equal(relay('april', 'mara', 'm1', 'and the PR number').r.state, chat.DELIVERY.PLACED, 'the author\'s follow-up to the claimer was refused');
  assert.equal(relay('leo', 'mara', 'm1', 'still yours').r.state, chat.DELIVERY.COULD_NOT, 'CONTROL: another agent\'s relay to the claimer went');
});

// Review 5, warning 2: a relay left unsent in the input box has not told them, until it is submitted.
test('a relay left unsent in the input box holds nothing back; control: once submitted it does', () => {
  seedPost('m1');
  append({ kind: 'message', id: 'm2', from: 'leo', to: 'mara', text: 'this one is yours', in_reply_to: 'm1', at: ago(1), state: 'unconfirmed', unsubmitted: true });
  assert.equal(relay('april', 'mara', 'm1').r.state, chat.DELIVERY.PLACED, 'an unsent relay in the box counted as having told mara');
  seedPost('m5');
  append({ kind: 'message', id: 'm6', from: 'leo', to: 'mara', text: 'this one is yours', in_reply_to: 'm5', at: ago(2), state: 'unconfirmed', unsubmitted: true });
  append({ kind: 'unsent-submitted', of: 'm6', from: 'leo', to: 'mara', at: ago(1) });
  assert.equal(relay('april', 'mara', 'm5').r.state, chat.DELIVERY.COULD_NOT, 'CONTROL: a submitted relay did not count');
});

// Review 5, warning 3: the outbox drain drops a kept relay refused because they have it, and retries one refused only
// because another relay was being typed.
test('a refusal because they have it carries relayHeld, one because another relay is being typed does not; the drain drops the first', async () => {
  seedPost('m1');
  assert.equal(claim('mara').ok, true);
  assert.equal(relay('april', 'mara', 'm1').r.relayHeld, true);
  seedPost('m2');
  assert.equal(relay('leo', 'mara', 'm2').r.state, chat.DELIVERY.PLACED);
  assert.equal(relay('april', 'mara', 'm2').r.relayHeld, true);
  seedPost('m50');
  let release;
  as('leo');
  const first = messages._sendWithDelivery({ fromPane: '%7', to: 'mara', text: 'this one is yours', inReplyTo: 'm50' }, board.agents,
    () => new Promise((resolve) => { release = () => resolve({ state: chat.DELIVERY.PLACED }); }));
  const busy = relay('april', 'mara', 'm50');
  assert.equal(busy.r.state, chat.DELIVERY.COULD_NOT);
  assert.match(busy.r.because, /^leo is telling mara about m50 right now/, 'the busy arm was refused for another reason');
  assert.ok(!('relayHeld' in busy.r), 'a refusal while another relay is being typed would be dropped by the drain');
  release();
  await first;
  // CONTROL: an ordinary refusal carries no mark.
  assert.ok(!('relayHeld' in relay('april', 'nobody-here', undefined, 'hi').r));
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const at = src.indexOf('function outboxOutcomeOf(');
  assert.match(src.slice(at, at + 900), /if \(delivery && delivery\.relayHeld === true\) return \{ outcome: 'dropped', because: delivery\.because \};/);
});

// Review 6, warning 1: a member the post asked by name is part of the request, so their notes about it go.
test('a member the post names coordinates with the claimer and after a relay; control: an unnamed member is refused', () => {
  append({ kind: 'post', id: 'm1', project: 'p', from: 'you', operator: true, to: MEMBERS, text: '@leo @mara fix login, leo backend, mara page', mentioned: ['leo', 'mara'], outcomes: {}, at: new Date().toISOString() });
  assert.equal(relay('april', 'mara', 'm1').r.state, chat.DELIVERY.PLACED);
  assert.equal(relay('leo', 'mara', 'm1', 'I will take the API').r.state, chat.DELIVERY.PLACED, 'a named member was held back after a relay');
  assert.equal(claim('mara').ok, true);
  assert.equal(relay('leo', 'mara', 'm1', 'API is done').r.state, chat.DELIVERY.PLACED, 'a named member was held back by the claim');
  assert.equal(relay('april', 'mara', 'm1', 'still yours').r.state, chat.DELIVERY.COULD_NOT, 'CONTROL: an unnamed member was not held back');
});

// Review 7, warning 1: a relay sent while the room post is still being delivered (its row not yet written) can cite it.
test('a relay citing a room post still being delivered goes, and holds the next one back; control: once cleared, no post', () => {
  messages._setPendingForTests('m70', { projectId: 'p', at: Date.now(), row: { from: 'you', operator: true, to: MEMBERS, text: 'can someone fix the login page' } });
  try {
    const first = relay('leo', 'mara', 'm70');
    assert.equal(first.r.state, chat.DELIVERY.PLACED, first.r.because);
    assert.equal(relay('april', 'mara', 'm70').r.state, chat.DELIVERY.COULD_NOT, 'a second relay about a post being delivered went');
  } finally { messages._setPendingForTests('m70', null); }
  // CONTROL: with no such post pending or recorded, the citation check refuses as before.
  chat.resetForTests(); as('leo'); arm();
  const none = messages.send({ fromPane: '%7', to: 'mara', text: 'this one is yours', inReplyTo: 'm71' }, board.agents);
  assert.match(none.because, /^in_reply_to must name a message from your own conversation/);
});

// Review 8: a post's row is written once delivery settles, stamped with when it started, so a relay written during
// delivery sits before it in the log and must still count.
test('a relay written while its post was being delivered still counts after the post row lands; control: past 30 minutes it does not', () => {
  const started = ago(0.1);
  messages._setPendingForTests('m80', { projectId: 'p', at: Date.parse(started), row: { from: 'you', operator: true, to: MEMBERS, text: 'can someone fix the login page' } });
  assert.equal(relay('leo', 'mara', 'm80').r.state, chat.DELIVERY.PLACED);
  messages._setPendingForTests('m80', null);
  append({ kind: 'post', id: 'm80', project: 'p', from: 'you', operator: true, to: MEMBERS, text: 'can someone fix the login page', outcomes: {}, at: started });
  const second = relay('april', 'mara', 'm80');
  assert.equal(second.r.state, chat.DELIVERY.COULD_NOT, 'a relay written before the post row was missed');
  assert.match(second.r.because, /^leo already told mara about m80 /);
  // CONTROL: the same shape with the earlier relay 31 minutes old sends.
  const old = ago(32);
  append({ kind: 'message', id: 'm90', from: 'leo', to: 'mara', text: 'this one is yours', in_reply_to: 'm91', at: ago(31), state: 'placed' });
  append({ kind: 'post', id: 'm91', project: 'p', from: 'you', operator: true, to: MEMBERS, text: 'another one', outcomes: {}, at: old });
  assert.equal(relay('april', 'mara', 'm91').r.state, chat.DELIVERY.PLACED, 'CONTROL: a relay past the window still counted');
});

// kosmos#11914: the holder case lasts the asked window from the claim; a message citing the post after it is a follow-up.
test('a claim older than 30 minutes holds nothing back; control: at 29 minutes it does', () => {
  seedPost('m1');
  seedPost('m31');
  // The rows react() writes for a claim, appended with their age (a log rewritten after a read would be served cached).
  for (const [of, min] of [['m1', 29], ['m31', 31]]) append({ kind: 'reaction', project: 'p', of, emoji: '\u{1F64B}', op: 'add', claim: true, from: 'mara', at: ago(min) });
  const held = relay('april', 'mara', 'm1');
  assert.equal(held.r.state, chat.DELIVERY.COULD_NOT, 'CONTROL: a claim 29 minutes old held nothing back');
  assert.match(held.r.because, /^mara already claimed m1 \(29 minutes ago\)/, 'CONTROL: refused for another reason');
  const late = relay('leo', 'mara', 'm31', 'your fix for m31 broke the sign-in page');
  assert.equal(late.r.state, chat.DELIVERY.PLACED, late.r.because);
  assert.equal(late.typed, true);
});

// kosmos#11914: a relay waits at most RELAY_WAIT_MAX_MS for another being typed, then is refused saying so (sent
// then, it would only be typed right after the unsettled one, which holds the pane).
test('a relay waiting on one that never settles is refused when the wait runs out; control: with a long cap it is still waiting', async () => {
  const never = () => new Promise(() => {});
  const typed = [];
  const fast = (to) => { typed.push(to); return Promise.resolve({ state: chat.DELIVERY.PLACED }); };
  const was = messages._setRelayWaitMaxForTests(60 * 1000);
  try {
    // CONTROL: the cap is what ends it: with a minute's cap, it is still waiting 100 ms on.
    seedPost('m1');
    as('leo');
    messages._sendWithDelivery({ fromPane: '%7', to: 'mara', text: 'this one is yours', inReplyTo: 'm1' }, board.agents, never);
    as('april');
    let settled = false;
    messages._sendWithDelivery({ fromPane: '%7', to: 'mara', text: 'm1 is your lane', inReplyTo: 'm1' }, board.agents, fast).then(() => { settled = true; });
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(settled, false, 'CONTROL: the relay did not wait at all');
  } finally { messages._setRelayWaitMaxForTests(was); }
  messages._setRelayWaitMaxForTests(50);
  try {
    seedPost('m30');
    as('leo');
    messages._sendWithDelivery({ fromPane: '%7', to: 'mara', text: 'this one is yours', inReplyTo: 'm30' }, board.agents, never);
    as('april');
    const r = await messages._sendWithDelivery({ fromPane: '%7', to: 'mara', text: 'm30 is your lane', inReplyTo: 'm30' }, board.agents, fast);
    assert.equal(r.state, chat.DELIVERY.COULD_NOT, 'a relay was sent behind one still holding the pane');
    assert.equal(r.because, 'leo is telling mara about m30 right now, so nothing was sent; send yours again in a minute: it goes only if theirs did not arrive. If this is something else they need, not a relay, send it again without --in-reply-to; if it is not theirs after all, say so under the post in the room');
    assert.ok(!('relayHeld' in r), 'refused as if mara had it: the outbox would drop a kept one');
    assert.deepEqual(typed, []);
  } finally { messages._setRelayWaitMaxForTests(was); }
});

// kosmos#11914 review 2: the limit is for the whole send, across each ask again; and every other check still runs
// when it ends (a claim made during the wait refuses the relay as claimed).
test('the wait limit holds across a second relay being typed; a claim made during the wait refuses it as claimed', async () => {
  const was = messages._setRelayWaitMaxForTests(600);
  const never = () => new Promise(() => {});
  const typed = [];
  const fast = (to) => { typed.push(to); return Promise.resolve({ state: chat.DELIVERY.PLACED }); };
  try {
    // A fourth agent, kai, so three different senders can each be held by another's relay.
    board.restore();
    board = fleet.install([...MEMBERS, 'kai'].map((n) => fleet.agent(n, { state: 'idle' })));
    append({ kind: 'post', id: 'm40', project: 'p', from: 'you', operator: true, to: [...MEMBERS, 'kai'], text: 'can someone fix the login page', outcomes: {}, at: new Date().toISOString() });
    const panes = { '%1': 'leo', '%2': 'april', '%3': 'kai' };
    messages.setRunner((pane) => ({ ok: true, session: panes[pane] + '-discord' }));
    let fail;
    const failing = () => new Promise((resolve) => { fail = () => resolve({ state: chat.DELIVERY.COULD_NOT, because: 'pane gone' }); });
    const lost = messages._sendWithDelivery({ fromPane: '%1', to: 'mara', text: 'this one is yours', inReplyTo: 'm40' }, board.agents, failing);
    const t0 = Date.now();
    // april and kai both wait on leo's; when it fails, one of them is typed (never settles) and the other waits on it.
    const c = messages._sendWithDelivery({ fromPane: '%2', to: 'mara', text: 'm40 is yours', inReplyTo: 'm40' }, board.agents, never);
    let dTyped = false;
    const d = messages._sendWithDelivery({ fromPane: '%3', to: 'mara', text: 'yours, m40', inReplyTo: 'm40' }, board.agents, () => { dTyped = true; return Promise.resolve({ state: chat.DELIVERY.PLACED }); });
    await new Promise((r) => setTimeout(r, 300));
    fail();
    await lost;
    const r = await Promise.race([d, c.then(() => null)]);
    const took = Date.now() - t0;
    assert.ok(r, 'the wrong one settled first');
    assert.equal(r.state, chat.DELIVERY.COULD_NOT, 'a relay was typed while another was still being typed: ' + r.because);
    assert.match(r.because, /^april is telling mara about m40 right now/);
    assert.equal(dTyped, false);
    assert.ok(took < 850, 'the wait started again on the second relay (' + took + ' ms, limit 600; started again it is 900 or more)');

    messages._setRelayWaitMaxForTests(50);
    seedPost('m41');
    as('leo');
    messages._sendWithDelivery({ fromPane: '%7', to: 'mara', text: 'this one is yours', inReplyTo: 'm41' }, board.agents, never);
    as('april');
    const waiting = messages._sendWithDelivery({ fromPane: '%7', to: 'mara', text: 'm41 is yours', inReplyTo: 'm41' }, board.agents, fast);
    assert.equal(claim('mara', 'm41').ok, true);
    const w = await waiting;
    assert.equal(w.state, chat.DELIVERY.COULD_NOT);
    assert.match(w.because, /^mara already claimed m41/, 'when the wait ended, the claim check did not run');
  } finally { messages._setRelayWaitMaxForTests(was); }
});
