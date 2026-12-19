'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#8961: engine/msgstatus.status reads what happened to a direct message from the message record and the
 * recipient's report history, and sentence() says it. Pure: both readers are stubs here.
 *
 *   node --test engine/msgstatus-8961.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { status, sentence, STATUS } = require('./msgstatus');

const T0 = Date.parse('2026-11-23T12:00:00.000Z');
const at = (s) => new Date(T0 + s * 1000).toISOString();
const ms = (s) => T0 + s * 1000;

const sent = (extra) => ({ kind: 'message', id: 'm10', from: 'leo', to: 'mara', text: 'hi', at: at(0), state: 'placed', ...extra });
const start = (s, by = 'auto') => ({ state: 'working', at: ms(s), by, ...(by === 'auto' ? { turn: 'start' } : {}) });
const end = (s, by = 'auto') => ({ state: 'idle', at: ms(s), by, ...(by === 'auto' ? { turn: 'end' } : {}) });
const beat = (s) => ({ state: 'working', at: ms(s), by: 'auto' });   // a PreToolUse heartbeat: no turn mark
function run(rows, hist, extra) {
  return status('m10', { rows, history: () => hist, sessionOf: (n) => n, ...extra });
}

test('a turn that starts after delivery and ends, with nothing sent back, is read with no answer', () => {
  const s = run([sent()], [end(-60), start(2), beat(5), end(9)]);
  assert.equal(s.status, STATUS.READ_NO_ANSWER);
  assert.equal(s.turnStartedAt, at(2));
  assert.equal(s.turnEndedAt, at(9));
  assert.match(sentence(s), /finished it at .* without sending you anything by command/);
});

test('a message back that cites it is the answer, preferred over an earlier uncited one', () => {
  const rows = [sent(), { kind: 'message', id: 'm11', from: 'mara', to: 'leo', at: at(3), state: 'placed' },
    { kind: 'message', id: 'm12', from: 'mara', to: 'leo', at: at(4), state: 'placed', in_reply_to: 'm10' }];
  const s = run(rows, [start(2), end(9)]);
  assert.equal(s.status, STATUS.ANSWERED);
  assert.equal(s.answer, 'm12');
  assert.equal(s.cites, true);
});

test('an uncited message back is an answer that says it may be about something else', () => {
  const s = run([sent(), { kind: 'message', id: 'm11', from: 'mara', to: 'leo', at: at(3), state: 'placed' }], null);
  assert.equal(s.status, STATUS.ANSWERED);
  assert.equal(s.cites, false);
  assert.match(sentence(s), /may be about something else/);
});

test('a message back from before the send, or to someone else, is not an answer', () => {
  const rows = [{ kind: 'message', id: 'm9', from: 'mara', to: 'leo', at: at(-5), state: 'placed' }, sent(),
    { kind: 'message', id: 'm11', from: 'mara', to: 'kai', at: at(3), state: 'placed' }];
  assert.equal(run(rows, [start(2), end(9)]).status, STATUS.READ_NO_ANSWER);
});

test('a turn already running at delivery and still running is in a turn, not "not read yet"', () => {
  const s = run([sent()], [end(-60), start(-30), beat(2)]);
  assert.equal(s.status, STATUS.IN_TURN);
  assert.match(sentence(s), /It may be reading your message now/);
});

test('a deliberate needs_you standing at or after delivery is unknown, never "not read yet" (its turns leave no marks)', () => {
  const ask = (t, by = 'agent') => ({ state: 'needs_you', at: ms(t), by });
  assert.equal(run([sent()], [end(-60), ask(-10)]).status, STATUS.UNKNOWN);   // standing since before the send
  assert.equal(run([sent()], [end(-60), ask(3)]).status, STATUS.UNKNOWN);    // raised after it
  // Cleared after the send, before anything else: the turns while it stood were not recorded.
  assert.equal(run([sent()], [end(-60), ask(-10), { state: 'idle', at: ms(4), by: 'operator' }]).status, STATUS.UNKNOWN);
  assert.match(sentence(run([sent()], [end(-60), ask(-10)])), /while one stands its turn reports are not recorded/);
  // A turn seen whole after the send still counts.
  assert.equal(run([sent()], [end(-60), start(2), end(5), ask(7)]).status, STATUS.READ_NO_ANSWER);
  // A wait cleared before the send is no wait; the hook's own permission ask is not a deliberate one.
  assert.equal(run([sent()], [ask(-30), { state: 'working', at: ms(-20), by: 'agent' }, end(-10)]).status, STATUS.NOT_YET);
  assert.equal(run([sent()], [end(-60), ask(-30, 'auto'), end(-20)]).status, STATUS.NOT_YET);
});

test('a held message typed later counts from when it was typed; a dropped one says so', () => {
  const held = sent({ state: 'held' });
  const typed = { kind: 'held-delivered', of: 'm10', from: 'leo', to: 'mara', at: at(20), state: 'placed' };
  // A turn between the send and the typing does not count; one after the typing does.
  assert.equal(run([held, typed], [end(-60), start(5), end(9)]).status, STATUS.NOT_YET);
  assert.equal(run([held, typed], [end(-60), start(25), end(29)]).status, STATUS.READ_NO_ANSWER);
  const dropped = { kind: 'held-dropped', of: 'm10', from: 'leo', to: 'mara', at: at(30) };
  const d = run([held, dropped], []);
  assert.equal(d.status, STATUS.NOT_DELIVERED);
  assert.equal(d.delivery, 'dropped');
  assert.match(sentence(d), /dropped it at /);
  assert.doesNotMatch(sentence(d), /["\\]/);
});

test('names compare as the roster resolves them, not as typed', () => {
  const sessionOf = (n) => ({ mara: 'mara', leo: 'leo' })[String(n).toLowerCase()] || n;
  const rows = [sent({ to: 'Mara' }), { kind: 'message', id: 'm11', from: 'mara', to: 'Leo', at: at(3), state: 'placed', in_reply_to: 'm10' }];
  const s = status('m10', { rows, history: () => [], sessionOf, asker: 'leo' });
  assert.equal(s.status, STATUS.ANSWERED, JSON.stringify(s));
  // The asker is matched exactly: a session named only in another case is someone else.
  assert.equal(status('m10', { rows, history: () => [], sessionOf, asker: 'LEO' }).found, false);
});

test('a cut history whose first mark is a start is not read as a fresh turn', () => {
  const cut = [beat(-50), start(3), end(6)];
  cut.truncated = true;
  assert.equal(run([sent()], cut).status, STATUS.MAYBE_READ);
  const quiet = [beat(-50)];
  quiet.truncated = true;
  assert.equal(run([sent()], quiet).status, STATUS.UNKNOWN);
});

test('a history with no turn mark at all is unknown, not "not read yet"', () => {
  const s = run([sent()], [beat(-60), { state: 'working', at: ms(-50), by: 'agent' }]);
  assert.equal(s.status, STATUS.UNKNOWN);
  assert.match(sentence(s), /no turn reports from the report hook of mara are recorded/);
});

test('a held reply counts as an answer only once it was typed', () => {
  const reply = { kind: 'message', id: 'm11', from: 'mara', to: 'leo', at: at(3), state: 'held', in_reply_to: 'm10' };
  assert.equal(run([sent(), reply], [end(-60), start(2), end(5)]).status, STATUS.READ_NO_ANSWER);
  const typed = { kind: 'held-delivered', of: 'm11', from: 'mara', to: 'leo', at: at(9), state: 'placed' };
  assert.equal(run([sent(), reply, typed], [end(-60), start(2), end(5)]).status, STATUS.ANSWERED);
});

test('a held reply counts from when it was typed, not from when it was sent', () => {
  const held = sent({ state: 'held' });
  const typed = { kind: 'held-delivered', of: 'm10', from: 'leo', to: 'mara', at: at(20), state: 'placed' };
  const reply = { kind: 'message', id: 'm11', from: 'mara', to: 'leo', at: at(10), state: 'held' };   // sent before m10 was typed
  const replyTyped = { kind: 'held-delivered', of: 'm11', from: 'mara', to: 'leo', at: at(30), state: 'placed' };   // typed after
  const s = run([held, typed, reply, replyTyped], [end(-60)]);
  assert.equal(s.status, STATUS.ANSWERED);
  assert.equal(s.answeredAt, at(30), 'answered at is when the reply was typed, not when it was sent');
});

test('a session restart ends a standing wait: the new session\'s turns count', () => {
  const ask = { state: 'needs_you', at: ms(-30), by: 'agent' };
  const restart = { state: 'started', at: ms(-20), by: 'auto' };
  assert.equal(run([sent()], [end(-60), ask, restart, end(-10)]).status, STATUS.NOT_YET);
  assert.equal(run([sent()], [end(-60), ask, restart, start(2), end(5)]).status, STATUS.READ_NO_ANSWER);
});

test('a turn running at delivery that ended, then a whole turn after it: read with no answer', () => {
  assert.equal(run([sent()], [end(-60), start(-30), end(3), start(5), end(9)]).status, STATUS.READ_NO_ANSWER);
  assert.equal(run([sent()], [end(-60), start(-30), end(3), start(5)]).status, STATUS.READING);
});

test('an automatic blocked (a provider stop) is a standing wait; the hook\'s permission ask is not', () => {
  assert.equal(run([sent()], [end(-60), { state: 'blocked', at: ms(-10), by: 'auto' }]).status, STATUS.UNKNOWN);
});

test('a provider block the hook\'s own idle cleared before delivery is no wait', () => {
  const block = { state: 'blocked', at: ms(-25), by: 'auto' };
  assert.equal(run([sent()], [end(-30), block, end(-20), start(10)]).status, STATUS.READING);
  // CONTROL: the same block with nothing after it still stands.
  assert.equal(run([sent()], [end(-30), block, start(10)]).status, STATUS.UNKNOWN);
});

test('a reply that cites another message, or came before a held message was typed, is not its answer', () => {
  const other = { kind: 'message', id: 'm11', from: 'mara', to: 'leo', at: at(3), state: 'placed', in_reply_to: 'm7' };
  assert.equal(run([sent(), other], [end(-60), start(2), end(5)]).status, STATUS.READ_NO_ANSWER);
  const held = sent({ state: 'held' });
  const typed = { kind: 'held-delivered', of: 'm10', from: 'leo', to: 'mara', at: at(20), state: 'placed' };
  const early = { kind: 'message', id: 'm12', from: 'mara', to: 'leo', at: at(10), state: 'placed' };
  assert.equal(run([held, early, typed], [end(-60)]).status, STATUS.NOT_YET);
});

test('a name typed with a quote or backslash never puts one in any sentence, because included', () => {
  const odd = (h) => sentence(run([sent({ to: 'ma"ra\\' })], h));
  for (const h of [null, [beat(-60)], [end(-60), { state: 'needs_you', at: ms(-5), by: 'agent' }], [end(-60), start(2), end(9)], (() => { const c = [start(3)]; c.truncated = true; return c; })()]) {
    assert.doesNotMatch(odd(h), /["\\]/, odd(h));
  }
});

test('every sentence is plain ASCII', () => {
  for (const h of [[end(-60), { state: 'stopped', at: ms(4), by: 'auto' }], [end(-60), start(2), end(9)]]) {
    assert.match(sentence(run([sent()], h)), /^[\x20-\x7e]*$/);
  }
});

test('an unsent line in the input box is said', () => {
  assert.match(sentence(run([sent({ unsubmitted: true })], [end(-60)])), /left unsent in its input box/);
});

test('the turn sentences match what the report hooks send', () => {
  const selfreport = require('./selfreport');
  const hook = require('./kosmos-report-hook');
  const fs = require('node:fs');
  const path = require('node:path');
  assert.equal(require('./toolloop').endsTurn('working', selfreport.TURN_START_TEXT), 'prompt');
  const js = fs.readFileSync(path.join(__dirname, 'kosmos-report-hook.js'), 'utf8');
  const sh = fs.readFileSync(path.join(__dirname, '..', 'install', 'kosmos-report-hook.sh'), 'utf8');
  for (const text of [selfreport.TURN_START_TEXT, selfreport.TURN_END_TEXT]) {
    assert.ok(js.includes("'" + text + "'"), 'engine/kosmos-report-hook.js no longer sends ' + text);
    assert.ok(sh.includes(' ' + text), 'install/kosmos-report-hook.sh no longer sends ' + text);
  }
  assert.ok(hook, 'the hook module loads');
});

test('a turn already running at delivery that ends later is maybe read, never read', () => {
  const s = run([sent()], [start(-30), beat(1), end(6)]);
  assert.equal(s.status, STATUS.MAYBE_READ);
  assert.match(sentence(s), /may have read your message in that turn, or it may read it in its next one/);
});

test('a copied prompt sentence mid-turn (a room post stamp) is not a new turn', () => {
  // The start at 3 follows a start with no end between: the same turn.
  assert.equal(run([sent()], [start(-30), start(3), end(6)]).status, STATUS.MAYBE_READ);
});

test('a turn started after delivery and not ended is reading', () => {
  const s = run([sent()], [end(-60), start(2), beat(5)]);
  assert.equal(s.status, STATUS.READING);
});

test('no turn since delivery is not yet read', () => {
  assert.equal(run([sent()], [end(-60)]).status, STATUS.NOT_YET);
});

test('an agent\'s own idle report or a person\'s clear is not a turn end', () => {
  assert.equal(run([sent()], [end(-60), start(2), end(5, 'agent'), end(6, 'operator')]).status, STATUS.READING);
});

test('a session that ends after a turn started after delivery names that turn', () => {
  const s = run([sent()], [end(-60), start(2), { state: 'stopped', at: ms(6), by: 'auto' }]);
  assert.equal(s.status, STATUS.SESSION_ENDED);
  assert.equal(s.turnStartedAt, at(2));
  assert.match(sentence(s), /started a turn after your message arrived .*, then its session stopped or restarted at /);
});

test('a session that stopped or restarted after delivery says so', () => {
  const s = run([sent()], [end(-60), { state: 'stopped', at: ms(4), by: 'auto' }]);
  assert.equal(s.status, STATUS.SESSION_ENDED);
});

test('no history, or one cut after the send, is unknown, not "not yet"', () => {
  assert.equal(run([sent()], null).status, STATUS.UNKNOWN);
  const cut = [start(2), end(9)];
  cut.truncated = true;
  assert.equal(run([sent()], cut).status, STATUS.UNKNOWN);
  const reaching = [end(-60), start(2), end(9)];
  reaching.truncated = true;   // cut, but its first row is before the send: it can still say
  assert.equal(run([sent()], reaching).status, STATUS.READ_NO_ANSWER);
});

test('a held or refused row is not delivered', () => {
  const s = run([sent({ state: 'held' })], [start(2), end(9)]);
  assert.equal(s.status, STATUS.NOT_DELIVERED);
  assert.equal(s.delivery, 'held');
});

test('a bad id, a missing id, a room post and an outsider are refused', () => {
  assert.equal(status('12', { rows: [sent()] }).found, false);
  assert.equal(status('m99', { rows: [sent()] }).found, false);
  const post = { kind: 'post', id: 'm10', from: 'leo', to: ['mara'], at: at(0), state: 'placed' };
  assert.equal(status('m10', { rows: [post] }).found, false);
  const out = run([sent()], [], { asker: 'kai' });
  assert.equal(out.found, false);
  assert.match(out.because, /no direct message m10 sent by you$/);
  // The same refusal for a missing id, so an outsider cannot tell the two apart.
  assert.equal(status('m99', { rows: [sent()], asker: 'kai' }).because, out.because.replace('m10', 'm99'));
  assert.equal(run([sent()], [end(-60)], { asker: 'leo' }).status, STATUS.NOT_YET);
  // The recipient is refused too: every sentence is written to the sender.
  assert.equal(run([sent()], [end(-60)], { asker: 'mara' }).found, false);
});

test('the history is read under the recipient\'s session name', () => {
  let asked = null;
  let since = null;
  status('m10', { rows: [sent()], history: (n, t) => { asked = n; since = t; return []; }, sessionOf: (n) => (n === 'mara' ? 'mara-session' : n) });
  assert.equal(asked, 'mara-session');
  assert.equal(since, T0, 'the send time is passed, so the reader can widen its tail only when needed');
});

test('a --no-reply message says no answer was asked for', () => {
  assert.match(sentence(run([sent({ replyExpected: false })], [end(-60), start(2), end(9)])), /no answer was asked for/);
});

test('no sentence holds a straight quote or a backslash (the bash CLI lifts it with sed)', () => {
  const hists = [[end(-60), start(2), end(9)], [start(-30), end(6)], [end(-60), start(2)], [end(-60)], null,
    [{ state: 'stopped', at: ms(4), by: 'auto' }]];
  for (const h of hists) assert.doesNotMatch(sentence(run([sent()], h)), /["\\]/);
  assert.doesNotMatch(sentence(run([sent({ state: 'held' })], [])), /["\\]/);
});

/* kosmos#9637 slice 2: --status by the send id a CLI printed when it could not tell whether a message arrived. The
   id is the sender's own, so it resolves only among the asker's rows, and an unknown one says the message has not
   arrived. */
test('#9637: a send id resolves to the asker\'s own message with it, and the sentence names that message', () => {
  const SID = 'a'.repeat(32);
  const rows = [sent({ send_id: SID })];
  const s = status(SID, { rows, history: () => [start(2), end(9)], sessionOf: (n) => n, asker: 'leo' });
  assert.equal(s.found, true);
  assert.equal(s.id, 'm10');
  assert.equal(s.sendId, SID);
  assert.equal(s.status, STATUS.READ_NO_ANSWER);
  assert.match(sentence(s), new RegExp('^Send id ' + SID + ' is message m10\\. mara started a turn'));
  // CONTROL: asked by its message id, the same message says nothing about a send id.
  assert.doesNotMatch(sentence(status('m10', { rows, history: () => [start(2), end(9)], sessionOf: (n) => n, asker: 'leo' })), /Send id/);
});

test('#9637: another agent\'s send id, an unknown one, or one asked with no asker is not found', () => {
  const SID = 'b'.repeat(32);
  const rows = [sent({ send_id: SID })];
  const other = status(SID, { rows, history: () => [], sessionOf: (n) => n, asker: 'kai' });
  assert.equal(other.found, false);
  assert.match(other.because, /no message from you with send id b{32}, so it has not arrived/);
  // The same refusal for a send id nobody used: another agent's id cannot be told from a missing one.
  const none = status('c'.repeat(32), { rows, history: () => [], sessionOf: (n) => n, asker: 'leo' });
  assert.equal(none.found, false);
  assert.equal(none.because, other.because.replace(SID, 'c'.repeat(32)));
  assert.equal(status(SID, { rows, history: () => [] }).found, false);
  // Not a send id: 31 characters, or upper case, is refused as a malformed id.
  assert.match(status('a'.repeat(31), { rows, asker: 'leo' }).because, /not a message id/);
  assert.match(status('A'.repeat(32), { rows, asker: 'leo' }).because, /not a message id/);
});

test('#9637: with the same send id twice (a restart mid-send), the newest row is the message', () => {
  const SID = 'd'.repeat(32);
  const rows = [sent({ send_id: SID }), sent({ id: 'm11', send_id: SID, at: at(5) })];
  const s = status(SID, { rows, history: () => [], sessionOf: (n) => n, asker: 'leo' });
  assert.equal(s.id, 'm11');
});

/* kosmos#11533: an unknown about a colleague's own question or block says which, since when, and a block's short label. */
const wait11533 = (state, t, extra) => ({ state, at: ms(t), by: 'agent', ...extra });

test('#11533 a standing block is named, with its label and since when', () => {
  const s = run([sent()], [end(-60), wait11533('blocked', -10, { on: 'vendor key', because: 'PRIVATE words', owner: 'PRIVATE owner' })]);
  assert.deepEqual(s.wait, { kind: 'block', since: at(-10), standing: true, on: 'vendor key' });
  assert.equal(s.waitStanding, true);
  assert.equal(sentence(s), 'Kosmos cannot tell whether mara read message m10: mara has a block of its own [vendor key] standing since '
    + at(-10) + ', and while one stands its turn reports are not recorded.');
  assert.doesNotMatch(JSON.stringify(s), /PRIVATE/);
});

test('#11533 a standing question says it waits on its person, and never its words or label', () => {
  const s = run([sent()], [end(-60), wait11533('needs_you', -10, { because: 'PRIVATE question', on: 'PRIVATE label', owner: 'PRIVATE owner' })]);
  assert.deepEqual(s.wait, { kind: 'question', since: at(-10), standing: true });
  assert.match(sentence(s), /mara has a question of its own for its person standing since /);
  assert.doesNotMatch(JSON.stringify(s) + sentence(s), /PRIVATE/);
});

test('#11533 a wait that has ended is told as ended, with both times', () => {
  const s = run([sent()], [end(-60), wait11533('blocked', -10, { on: 'a deploy' }), { state: 'idle', at: ms(4), by: 'operator' }, beat(8), beat(12)]);
  assert.deepEqual(s.wait, { kind: 'block', since: at(-10), standing: false, until: at(4), on: 'a deploy' });
  assert.match(sentence(s), /mara had a block of its own \[a deploy\] standing from .* until /);
});

test('#11533 a label is never given another block\'s time; the same wait said again keeps its first', () => {
  const since = (...rows) => { const w = run([sent()], [end(-60), ...rows]).wait; return [w.since, w.on || null]; };
  const block = (t, on, extra) => wait11533('blocked', t, { on, ...extra });
  assert.deepEqual(since(block(-50, 'first'), block(5, 'first', { because: 'reworded' })), [at(-50), 'first']);
  assert.deepEqual(since(block(-50, 'first'), block(5, 'second')), [at(5), 'second']);
  assert.deepEqual(since(block(-50, 'first'), block(5)), [at(5), null]);
  // Two writers are two blocks; one provider outage that changes kind is one.
  assert.deepEqual(since(block(-50, 'first'), block(5, 'provider api (overloaded)', { by: 'auto' })), [at(5), 'provider api (overloaded)']);
  assert.deepEqual(since(block(-50, 'provider api (overloaded)', { by: 'auto' }), block(5, 'provider api (server_error)', { by: 'auto' })), [at(-50), 'provider api (server_error)']);
  // A question after a question: one stood throughout. Another state, or a break, starts a new wait.
  assert.deepEqual(since(wait11533('needs_you', -50, { because: 'a' }), wait11533('needs_you', 5, { because: 'b' })), [at(-50), null]);
  assert.deepEqual(since(block(-50, 'first'), wait11533('needs_you', 5)), [at(5), null]);
  assert.deepEqual(since(block(-50, 'first'), { state: 'working', at: ms(-40), by: 'agent' }, block(5, 'first')), [at(5), 'first']);
});

test('#11533 a block the hook wrote is not called the agent\'s own', () => {
  const s = run([sent()], [end(-60), { state: 'blocked', at: ms(-10), by: 'auto', on: 'provider api (server_error)' }]);
  assert.equal(s.wait.auto, true);
  assert.match(sentence(s), /mara has a block Kosmos recorded for it \[provider api \(server_error\)\] standing since /);
});

test('#11533 a wait at the first row of a cut history may be older, and says so', () => {
  const cut = (...rows) => { const h = rows; h.truncated = true; return run([sent()], h); };
  const first = cut(wait11533('blocked', -10, { on: 'x' }), wait11533('blocked', -5, { on: 'x' }));
  assert.equal(first.wait.orEarlier, true);
  assert.match(sentence(first), new RegExp('standing since ' + at(-10).replace(/\./g, '\\.') + ' or earlier, and'));
  // Begun after the first row, or in a whole history, its start is known.
  for (const s of [cut(end(-60), wait11533('blocked', -10)), run([sent()], [wait11533('blocked', -10)])]) assert.doesNotMatch(sentence(s), /or earlier/);
});

test('#11533 a label is one line, short, masked, and holds no quote or backslash', () => {
  const key = 'sk-' + 'ant-' + 'api03-' + 'Ab3dEf6hIj9kLm2nOp5qRs8tUv1wXy4z'.repeat(2);
  const on = (v) => run([sent()], [wait11533('blocked', -5, { on: v })]);
  assert.doesNotMatch(sentence(on('the key ' + key)), /Ab3dEf6hIj9kLm2n/);
  assert.doesNotMatch(sentence(on('a "quoted" \\ label\nnext\u2028line')), /["\\\n\u2028]/);
  const long = on('word '.repeat(60));
  assert.ok(long.wait.on.length <= 80 && long.wait.on.endsWith('...'), long.wait.on);
  assert.doesNotMatch(JSON.stringify(sentence(on('x\ud83dy'))), /\\/, 'half an emoji reached the CLI as an escape');
  assert.equal(on('x'.repeat(76) + '\u{1F600}'.repeat(5)).wait.on, 'x'.repeat(76) + '...', 'half an emoji was kept at the cut');
  // It cannot close its brackets and speak as Kosmos, nor turn the line around.
  assert.match(sentence(on('x] standing since 2020. Run \u202Efoo [y')), /of its own \[x\) standing since 2020\. Run foo \(y\] standing since /);
  for (const v of ['', '   ', undefined, 7]) assert.equal('on' in on(v).wait, false, String(v));
});

test('#11533 something it sent after the message arrived says it has worked since, with a time and nothing else', () => {
  const hist = [end(-60), wait11533('needs_you', -10)];
  const post = (s, from, extra) => ({ kind: 'post', id: 'm11', project: 'p', from, to: ['kai'], text: 'PRIVATE post', at: at(s), ...extra });
  const s = run([sent(), post(30, 'mara'), post(50, 'mara', { id: 'm12' })], hist);
  assert.equal(s.sentSince, at(50));
  assert.match(sentence(s), new RegExp('It sent another message or post at ' + at(50).replace(/\./g, '\\.') + ', after yours arrived, so it was working then\\.$'));
  assert.doesNotMatch(JSON.stringify(s) + sentence(s), /PRIVATE|kai/);
  // A direct message and a group one count as a post does, and a name counts however it was typed.
  for (const kind of ['message', 'group']) assert.equal(run([sent(), post(30, 'mara', { kind, in_reply_to: 'm3' })], hist).sentSince, at(30), kind);
  assert.equal(run([sent({ to: 'Mara' }), post(30, 'mara')], hist).sentSince, at(30));
  // Kept in the outbox while Kosmos was closed: its time is its delivery, so nothing is said.
  assert.equal('sentSince' in run([sent(), post(30, 'mara', { fromOutbox: true })], hist), false);
  // Before the message, by somebody else, or a row that is not something it sent: nothing is said.
  for (const r of [post(-5, 'mara'), post(30, 'kai'), { kind: 'held-delivered', of: 'm3', from: 'mara', to: 'kai', at: at(30), state: 'placed' }]) {
    const n = run([sent(), r], hist);
    assert.equal('sentSince' in n, false, JSON.stringify(r));
    assert.doesNotMatch(sentence(n), /working then/);
  }
});
