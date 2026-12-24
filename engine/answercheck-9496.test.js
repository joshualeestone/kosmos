'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#9496: engine/answercheck.js alone: what is sent, what counts as an answer, the words and the exit code.
 *
 *   node --test engine/answercheck-9496.test.js
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const ac = require('./answercheck');

const T0 = Date.parse('2026-11-30T20:00:00.000Z');
const at = (s) => new Date(T0 + s * 1000).toISOString();
const targets = (...names) => names.map((n) => ({ session: n, name: n }));
async function begun(names, send, now) {
  ac.resetForTests();
  const out = ac.start({ asker: 'writer', askerName: 'Writer', targets: targets(...names), send, now: now || T0 });
  assert.equal(out.ok, true, out.because);
  for (let i = 0; i < 50; i += 1) await null;
  return out;
}
const row = (id, st) => ac.view(id, 'writer', () => st).agents[0];

test('every target is sent one message that asks for one word and nothing else, and a refusal is that agent\'s outcome', async () => {
  const sent = [];
  let busy = 0; let most = 0;
  const out = await begun(['a', 'b', 'c', 'd', 'e', 'f'], async (to, text) => {
    busy += 1; most = Math.max(most, busy); await null; await null; busy -= 1;
    sent.push([to, text]);
    if (to === 'b') return { state: 'could_not', because: 'it is signed out', id: 'm2' };
    if (to === 'c') throw new Error('secret');
    if (to === 'd') return { state: 'placed', id: 'm1', duplicate: true };   // another message's id: never read as this one's
    return { state: 'placed', id: 'm' + sent.length };
  });
  assert.equal(out.asked, 6);
  assert.deepEqual(sent.map((x) => x[0]).sort(), ['a', 'b', 'c', 'd', 'e', 'f']);
  assert.ok(most > 1 && most <= 4, 'sends at once: ' + most);
  assert.ok(sent.every(([, t]) => t === sent[0][1]));
  assert.match(sent[0][1], /^Answer check c[0-9a-f]{8}, asked for by Writer with kosmos agent check, .*say the one word ok here in your own window, send no message back, and end your turn\.$/);
  // kosmos#9496: never "nothing to reply": an empty reply is a fault to gemini-cli and to grok, and the turn does not end on it.
  assert.doesNotMatch(sent[0][1], /nothing to reply/);
  const v = ac.view(out.id, 'writer', (id) => ({ found: true, status: 'read_no_answer', at: at(0), turnEndedAt: at(4), id }));
  assert.equal(v.done, true);
  const by = Object.fromEntries(v.agents.map((x) => [x.name, x]));
  assert.deepEqual([by.b.kind, by.b.words], ['no', 'not reached: it is signed out']);
  assert.deepEqual([by.c.kind, by.c.words], ['no', 'not reached: Kosmos could not send to it']);
  assert.equal(by.d.kind, 'no');
  assert.deepEqual([by.a.kind, by.a.secs], ['answered', 4]);
});

test('two checks never use the same words, even across a board restart', async () => {
  const texts = [];
  for (let i = 0; i < 2; i += 1) await begun(['a'], async (to, text) => { texts.push(text); return { state: 'placed', id: 'm1' }; });
  assert.notEqual(texts[0], texts[1]);
});

test('only a turn that ended after the message is an answer; only an agent nothing was typed to is past waiting for', async () => {
  const { id } = await begun(['a'], async () => ({ state: 'placed', id: 'm1' }));
  const s = (status, more) => ({ found: true, status, at: at(0), ...more });
  const want = [
    [s('read_no_answer', { turnStartedAt: at(1), turnEndedAt: at(9) }), 'answered', /^answered$/, 9],
    [s('reading', { turnStartedAt: at(3) }), 'waiting', /started its turn after 3 s and has not finished it/],
    [s('maybe_read', { turnEndedAt: at(3) }), 'answered', /finished the turn it was in/, 3],
    [s('in_turn'), 'waiting', /was already in a turn/],
    [s('not_yet'), 'waiting', /no answer: it has not started a turn/],
    [s('read_no_answer', { unsubmitted: true, turnEndedAt: at(9) }), 'waiting', /left unsent in its input box/],
    [s('maybe_read', { unsubmitted: true, turnEndedAt: at(9) }), 'waiting', /left unsent in its input box/],
    [s('not_yet', { unsubmitted: true }), 'waiting', /left unsent in its input box/],
    [s('session_ended', { sessionAt: at(2) }), 'waiting', /session stopped or restarted/],
    [s('not_delivered', { delivery: 'could_not' }), 'no', /could not type the message/],
    [s('unknown', { because: 'no turn reports are recorded' }), 'waiting', /cannot tell: no turn reports are recorded/],
    [{ found: false, because: 'gone' }, 'waiting', /cannot tell: gone/],
    [null, 'waiting', /cannot tell: the message record could not be read/],
  ];
  for (const [st, kind, words, secs] of want) {
    const r = row(id, st);
    assert.equal(r.kind, kind, JSON.stringify(st));
    assert.match(r.words, words);
    if (secs !== undefined) assert.equal(r.secs, secs);
    assert.equal(ac.view(id, 'writer', () => st).done, kind !== 'waiting', JSON.stringify(st));
    // kosmos#9496: none of these says the agent reports no turns, so none leaves "No answer" (the test below marks them).
    assert.equal(r.unsure, undefined, JSON.stringify(r));
  }
  assert.equal(ac.view(id, 'writer', () => { throw new Error('x'); }).agents[0].kind, 'waiting');
});

test('not done while messages are still being sent; a second check waits for it, and for a minute', async () => {
  ac.resetForTests();
  let release;
  const gate = new Promise((r) => { release = r; });
  const first = ac.start({ asker: 'writer', targets: targets('a'), send: () => gate.then(() => ({ state: 'placed', id: 'm1' })), now: T0 });
  assert.equal(ac.view(first.id, 'writer', () => null).done, false);
  assert.equal(ac.view(first.id, 'writer', () => null).agents[0].words, 'being sent');
  const again = { asker: 'kai', targets: targets('a'), send: async () => ({ state: 'placed', id: 'm2' }) };
  assert.equal(ac.start({ ...again, now: T0 + 120000 }).status, 409);
  release();
  for (let i = 0; i < 50; i += 1) await null;
  assert.equal(ac.start({ ...again, now: T0 + 59000 }).status, 429);
  assert.notEqual(ac.start({ ...again, targets: [], now: T0 - 5000 }).status, 429, 'a clock set back refused the check');
  assert.equal(ac.start({ ...again, now: T0 + 120000 }).ok, true);
});

test('eight checks an hour at most', async () => {
  ac.resetForTests();
  const go = (now) => { const r = ac.start({ asker: 'writer', targets: targets('a'), send: async () => null, now }); return r.ok ? 'ok' : r.status; };
  for (let i = 0; i < 8; i += 1) { assert.equal(go(T0 + i * 60000), 'ok', 'check ' + i); for (let k = 0; k < 50; k += 1) await null; }
  assert.equal(go(T0 + 9 * 60000), 429);
  assert.equal(go(T0 + 60 * 60000 + 1), 'ok');
});

test('a send that never settles is given up, so later checks still start', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  ac.resetForTests();
  const c = ac.start({ asker: 'writer', targets: targets('a'), send: () => new Promise(() => {}), now: T0 });
  t.mock.timers.tick(60000);
  for (let i = 0; i < 50; i += 1) await null;
  assert.equal(ac.view(c.id, 'writer', () => null).agents[0].words, 'not reached: the send did not finish in a minute');
  assert.equal(ac.start({ asker: 'kai', targets: targets('a'), send: async () => null, now: T0 + 120000 }).ok, true);
});

test('only the agent that started a check reads it, and it is forgotten after half an hour', async () => {
  const { id } = await begun(['a'], async () => ({ state: 'placed', id: 'm1' }));
  assert.equal(ac.view(id, 'kai', () => null).status, 404);
  assert.equal(ac.view('c9', 'writer', () => null).status, 404);
  assert.equal(ac.view('<x>', 'writer', () => null).status, 404);
  ac.start({ asker: 'writer', targets: targets('a'), send: async () => null, now: T0 + 31 * 60000 });
  assert.equal(ac.view(id, 'writer', () => null).status, 404);
  ac.resetForTests();
  assert.equal(ac.start({ asker: 'writer', targets: [], send: async () => null, now: T0 }).status, 400);
});

test('the words, and an exit of 0 only when every agent answered', () => {
  const yes = { name: 'Mara', session: 'mara', kind: 'answered', secs: 12, words: 'answered' };
  const fast = { name: 'kai', session: 'kai', kind: 'answered', secs: 3, words: 'answered' };
  const no = { name: 'al', session: 'al', kind: 'waiting', words: 'no answer: it\nhas not started a turn' };
  assert.deepEqual(ac.lines([yes, fast, no], 60, ['Zed', 'al2']), { code: 1, lines: ['Answered:', '  kai  3 s', '  Mara (mara)  12 s',
    'No answer within 60 s:', '  al  no answer: it has not started a turn',
    '2 of 3 running agents answered.',
    'Not asked (stopped, still starting, or its window is scrolled back): Zed, al2.'] });
  assert.equal(ac.lines([yes, fast], 60).code, 0);
  assert.equal(ac.lines([yes, fast], 60, ['Zed']).code, 0, 'an agent that is stopped on purpose failed the check');
  assert.equal(ac.lines([yes, fast], 60).lines.length, 4);
  assert.deepEqual(ac.lines([{ ...yes, words: 'finished the turn it was in' }], 60).lines[1], '  Mara (mara)  12 s (finished the turn it was in)');
  assert.equal(ac.lines([], 60).code, 1);
});

// The real status reader's every "cannot say", through outcome(), for a runner that reports turn ends and one that does not.
test('a "cannot tell" is unknown only for an agent whose runner reports no turn ends', async () => {
  const { status } = require('./msgstatus');
  ac.resetForTests();
  const out = ac.start({ asker: 'writer', askerName: 'Writer', now: T0, send: async () => ({ state: 'placed', id: 'm1' }),
    targets: [{ session: 'cl', name: 'cl' }, { session: 'cx', name: 'cx', turnReports: false }, { session: 'old', name: 'old', turnReports: undefined }] });
  for (let i = 0; i < 50; i += 1) await null;
  const ms = (s) => T0 + s * 1000;
  const msg = { kind: 'message', id: 'm1', from: 'writer', to: 'a', text: 'x', at: at(0), state: 'placed' };
  const end = (s) => ({ state: 'idle', at: ms(s), by: 'auto', turn: 'end' });
  const start = (s) => ({ state: 'working', at: ms(s), by: 'auto', turn: 'start' });
  const hb = (s) => ({ state: 'working', at: ms(s), by: 'auto' });
  const cut = (rows) => Object.assign(rows, { truncated: true });
  // [the Claude row, the Codex row, a row whose caller said nothing about its runner]
  const read = (hist, rows) => ac.view(out.id, 'writer', () => status('m1', { rows: rows || [msg], history: () => hist, sessionOf: (n) => n })).agents;
  const cannotSay = [null /* no history */, [] /* no turn marks */, [hb(-5), hb(4)], cut([hb(-600), hb(-5), hb(30)]) /* a long tail of idles or heartbeats */,
    cut([end(5)]) /* does not reach back */, cut([hb(-5), start(1)])];
  for (const hist of cannotSay) {
    const [cl, cx, old] = read(hist);
    for (const r of [cl, cx, old]) { assert.equal(r.kind, 'waiting', JSON.stringify(hist)); assert.match(r.words, /^cannot tell: /, JSON.stringify(hist) + ' -> ' + r.words); }
    assert.equal(cl.unsure, undefined, 'a Claude agent that may be hung is hidden as unknown: ' + JSON.stringify(hist));
    assert.equal(old.unsure, undefined, 'a row whose caller named no runner is marked unknown');
    assert.equal(cx.unsure, true, JSON.stringify(hist));
    assert.equal(ac.lines([cl], 30).code, 1);
    assert.equal(ac.lines([cx], 30).code, 4);
  }
  // What the reader CAN say is the same for both: a Codex agent that some day reports its turns is read like any other.
  for (const [hist, kind, words] of [[[end(-60), start(1), end(3)], 'answered', /^answered$/],
    ]) {
    for (const r of read(hist)) { assert.equal(r.kind, kind); assert.match(r.words, words); assert.equal(r.unsure, undefined); }
  }
  // A wait Kosmos holds for the agent (a bridge reports a failed turn as a block; or its own question): an agent to
  // look at, so a missing answer for every runner, never unknown. (A question in a window seen running: #11825's test.)
  const stop = (s) => ({ state: 'blocked', at: ms(s), by: 'auto' });
  for (const hist of [[end(-60), stop(-10)], [{ state: 'started', at: ms(-600), by: 'auto' }, hb(1), stop(3)], [end(-60), { state: 'needs_you', at: ms(-10), by: 'agent' }]]) {
    for (const r of read(hist)) { assert.equal(r.unsure, undefined, JSON.stringify(hist) + ' -> ' + JSON.stringify(r)); assert.equal(ac.lines([r], 30).code, 1); }
  }
  // A turn mark left from before its runner changed: a start with no end. A Claude agent is in that turn; the other is not known.
  for (const hist of [[end(-60), start(-5)], [end(-60), start(1)]]) {
    const [cl, cx] = read(hist);
    assert.equal(cl.unsure, undefined); assert.match(cl.words, /was already in a turn|started its turn after 1 s/);
    assert.equal(cx.unsure, true); assert.equal(ac.lines([cx], 30).code, 4);
  }
  // Its window is no longer a running agent: Kosmos can see that, so it is a missing answer; the Claude row is as it was.
  const st = () => status('m1', { rows: [msg], history: () => null, sessionOf: (n) => n });
  const [clGone, cxGone] = ac.view(out.id, 'writer', st, () => false).agents;
  assert.equal(cxGone.unsure, undefined, 'an agent that stopped running is hidden as unknown');
  assert.equal(clGone.unsure, undefined);
  assert.equal(ac.view(out.id, 'writer', st, (n) => n !== 'cx').agents[1].unsure, undefined);
  assert.equal(ac.view(out.id, 'writer', st, () => true).agents[1].unsure, true, 'the control: still running, so unknown');
  assert.match(cxGone.words, /^no answer: it is no longer a running agent$/);
  assert.match(clGone.words, /^cannot tell: there is no report history/, 'a Claude row is as it was');
  // The same for the other two statuses such an agent reads as unknown, and an answer already seen stays an answer.
  for (const hist of [[end(-60)], [end(-60), start(1)]]) {
    const gone = ac.view(out.id, 'writer', () => status('m1', { rows: [msg], history: () => hist, sessionOf: (n) => n }), () => false).agents[1];
    assert.equal(gone.unsure, undefined, JSON.stringify(hist)); assert.match(gone.words, /no longer a running agent/);
  }
  assert.equal(ac.view(out.id, 'writer', () => status('m1', { rows: [msg], history: () => [end(-60), start(1), end(3)], sessionOf: (n) => n }), () => false).agents[1].kind, 'answered');
  // Which cards report their turns: a Claude runner, a Gemini or Grok one (their bridges mark a turn's two ends), and any Windows agent; a card with no runner recorded reads as Claude. An Antigravity one only when the caller's read of its record says so (engine/turnmarks-9496.test.js).
  const nonClaude = require('./create').isNonClaudeRunner;
  for (const [card, want] of [[{ runner: 'claude' }, true], [{ runner: '' }, true], [{}, true], [null, true], [{ runner: 'codex' }, false],
    [{ runner: 'gemini' }, true], [{ runner: 'grok' }, true], [{ runner: 'antigravity' }, false], [{ runner: 'muse' }, false], [{ runner: 'codex', reachedByChannel: true }, true], [{ runner: 'codex', reachedByChannel: false }, false]]) {
    assert.equal(ac.turnReportsOf(card, nonClaude), want, JSON.stringify(card));
  }
  // An unknown row with no words (a board of another version) still says why.
  assert.equal(ac.lines([{ name: 'a', kind: 'waiting', unsure: true }], 30).lines[1], '  a  its turns are not reported to Kosmos');
  // "No turn seen to start": a missing answer for a Claude agent; for the other it is every healthy agent. The second
  // history is an agent whose bridge marks no turn (a Gemini or Grok one before theirs did): a session mark, then rows with no turn words.
  const session = { state: 'started', at: ms(-600), by: 'auto' };
  const idle = (s) => ({ state: 'idle', at: ms(s), by: 'auto' });
  for (const hist of [[end(-60)], [session, hb(-500), idle(-490), hb(1), idle(3)]]) {
    const [cl, cx, old] = read(hist);
    for (const r of [cl, old]) { assert.equal(r.unsure, undefined); assert.match(r.words, /^no answer: it has not started a turn/); assert.equal(ac.lines([r], 30).code, 1); }
    assert.equal(cx.unsure, true, JSON.stringify(hist) + ' -> ' + JSON.stringify(cx));
    assert.match(cx.words, /^cannot tell: its turns are not reported to Kosmos$/);
    assert.equal(ac.lines([cx], 30).code, 4);
  }
  // What Kosmos does know about such an agent stays a missing answer: its session ended, or nothing could be typed.
  const [, gone] = read([end(-60), { state: 'stopped', at: ms(4), by: 'auto' }]);
  assert.equal(gone.unsure, undefined); assert.match(gone.words, /session stopped or restarted/);
  // A message record that cannot be read is not about the runner: a missing answer for both.
  for (const r of ac.view(out.id, 'writer', () => null).agents) assert.equal(r.unsure, undefined);
  for (const r of ac.view(out.id, 'writer', () => ({ found: false, because: 'gone' })).agents) assert.equal(r.unsure, undefined);
  // A row nothing could be typed to is never unknown, whatever a board of another version sends with it.
  assert.equal(ac.lines([{ name: 'a', kind: 'no', unsure: true, words: 'not reached: x' }], 30).code, 1);
});

// kosmos#9496, staged 2026-12-05: five healthy Codex agents (no end-of-turn report, so no history) all read "No answer",
// 0 of 5, exit 1. A row Kosmos cannot tell about is neither an answer nor a missing one.
test('a row Kosmos cannot tell about has its own heading and its own exit, and never hides a missing answer', () => {
  const yes = { name: 'Mara', session: 'mara', kind: 'answered', secs: 12, words: 'answered' };
  const no = { name: 'al', session: 'al', kind: 'waiting', words: 'no answer: it has not started a turn' };
  const dunno = (n) => ({ name: n, session: n.toLowerCase(), kind: 'waiting', unsure: true, words: 'cannot tell: there is no report history for ' + n.toLowerCase() });
  assert.deepEqual(ac.lines([dunno('Alexa'), dunno('Felix')], 90), { code: 4, lines: [
    'Cannot tell (nothing Kosmos has says whether these answered):',
    '  Alexa (alexa)  there is no report history for alexa', '  Felix (felix)  there is no report history for felix',
    '0 of 2 running agents answered. Kosmos cannot tell for 2 of them.'] });
  const mixed = ac.lines([yes, dunno('Alexa')], 90);
  assert.equal(mixed.code, 4, 'one answered and one unknown is not every agent answering');
  assert.equal(mixed.lines[mixed.lines.length - 1], '1 of 2 running agents answered. Kosmos cannot tell for 1 of them.');
  assert.ok(!mixed.lines.some((l) => /^No answer/.test(l)), 'a row Kosmos cannot tell about is under No answer');
  // A missing answer wins: the exit is 1 and it keeps its heading, with the unknown row under its own.
  const both = ac.lines([yes, no, dunno('Alexa')], 90);
  assert.equal(both.code, 1);
  assert.deepEqual(both.lines.slice(2), ['No answer within 90 s:', '  al  no answer: it has not started a turn',
    'Cannot tell (nothing Kosmos has says whether these answered):', '  Alexa (alexa)  there is no report history for alexa',
    '1 of 3 running agents answered. Kosmos cannot tell for 1 of them.']);
  // The mark is read strictly: a row that only says the words, without it, is still a missing answer.
  assert.equal(ac.lines([{ ...dunno('Alexa'), unsure: undefined }], 90).code, 1);
  assert.equal(ac.lines([{ ...yes, unsure: true }], 90).code, 0, 'an answered row is never unknown');
});

test('--wait: a whole number from 10 to 600, 90 when not given', () => {
  for (const [v, want] of [[undefined, 90], ['', 90], ['10', 10], ['600', 600], ['9', null], ['601', null], ['1e2', null], ['-5', null], ['12s', null]]) {
    assert.equal(ac.waitSeconds(v), want, String(v));
  }
});

// kosmos#9496, the next slice: a Codex agent's own session file is read for the check's message and a turn end after it.
test('an agent whose turns are not reported is read from its own session file, when one can be read', async () => {
  const asked = [];
  // A fresh check each time: an answer read from the file is kept on its row.
  const read = async (a, st, runsNow, noReader) => {
    ac.resetForTests();
    const out = ac.start({ asker: 'writer', askerName: 'Writer', now: T0, send: async () => ({ state: 'placed', id: 'm1' }),
      targets: [{ session: 'cx', name: 'cx', turnReports: false }, { session: 'cl', name: 'cl' }] });
    for (let i = 0; i < 50; i += 1) await null;
    const reader = noReader ? undefined : (session, needle) => { asked.push([session, needle, out.id]); if (a instanceof Error) throw a; return a; };
    return ac.view(out.id, 'writer', () => st || { found: true, status: 'not_yet', at: at(0) }, runsNow, reader).agents;
  };
  // Both there: answered, timed from the send.
  let [cx, cl] = await read({ found: true, receivedAt: at(1), completeAt: at(4) });
  assert.deepEqual([cx.kind, cx.secs, cx.words, cx.unsure], ['answered', 4, 'answered', undefined]);
  assert.equal(ac.lines([cx], 30).code, 0);
  // Asked only for the agent whose turns are not reported, and with words only this check's message holds.
  assert.deepEqual(asked.map((x) => x.slice(0, 2)), [['cx', 'Answer check ' + asked[0][2] + ',']]);
  assert.equal(ac.pingText(asked[0][2], 'Writer').includes(asked[0][1]), true, 'the words asked for are not in the message that is sent');
  assert.equal(cl.words, 'no answer: it has not started a turn', 'a Claude agent is read as before');
  // The message there, no turn end after it: a missing answer, not an unknown (a hung turn writes none).
  [cx] = await read({ found: true, receivedAt: at(1), completeAt: null });
  assert.deepEqual([cx.kind, cx.unsure, cx.words], ['waiting', undefined, 'has the message and has not finished its turn']);
  assert.equal(ac.lines([cx], 30).code, 1);
  // Its turn ended in an error: a missing answer, and the words say which (review 3).
  [cx] = await read({ found: true, receivedAt: at(1), completeAt: null, failedAt: at(2) });
  assert.deepEqual([cx.kind, cx.unsure, cx.words], ['waiting', undefined, 'no answer: its turn ended with an error']);
  assert.equal(ac.lines([cx], 30).code, 1);
  // Its turn ended with no words and no error: a missing answer too, in words that do not claim an open turn (review 4).
  [cx] = await read({ found: true, receivedAt: at(1), completeAt: null, failedAt: null, quietAt: at(2) });
  assert.deepEqual([cx.kind, cx.unsure, cx.words], ['waiting', undefined, 'no answer: its turn ended with nothing back from its model']);
  // Its turn was interrupted: a missing answer, in words that do not claim an open turn (review 5).
  [cx] = await read({ found: true, receivedAt: at(1), completeAt: null, failedAt: null, quietAt: null, abortedAt: at(2) });
  assert.deepEqual([cx.kind, cx.unsure, cx.words], ['waiting', undefined, 'no answer: its turn was interrupted']);
  // The file read and the message not in it: a missing answer (left unsent in its box, 12-05).
  [cx] = await read({ found: true, receivedAt: null, completeAt: null });
  assert.deepEqual([cx.kind, cx.unsure, cx.words], ['waiting', undefined, 'no answer: the message has not reached its session']);
  // A turn end with no message before it is nothing (the reader never gives one, and it must not count if it did).
  [cx] = await read({ found: true, receivedAt: null, completeAt: at(4) });
  assert.equal(cx.kind, 'waiting');
  // No file, a reader that throws, or no reader: unknown, as before this slice.
  for (const a of [{ found: false }, null, new Error('x')]) {
    [cx] = await read(a);
    assert.deepEqual([cx.kind, cx.unsure], ['waiting', true], String(a));
    assert.equal(ac.lines([cx], 30).code, 4);
  }
  [cx] = await read({ found: true, receivedAt: at(1), completeAt: at(4) }, null, undefined, true);
  assert.deepEqual([cx.kind, cx.unsure], ['waiting', true]);
  // A window that is no longer a running agent: a missing answer whatever the file holds, unless it had answered.
  [cx] = await read({ found: true, receivedAt: at(1), completeAt: null }, null, () => false);
  assert.equal(cx.words, 'no answer: it is no longer a running agent');
  [cx] = await read({ found: true, receivedAt: at(1), completeAt: at(2) }, null, () => false);
  assert.equal(cx.kind, 'answered');
  // The message's record unreadable, or its time not a time: the file still answers, timed from when the agent took it in.
  for (const st of [{ found: false }, { found: true, status: 'not_yet', at: 'soon' }]) {
    [cx] = await read({ found: true, receivedAt: at(1), completeAt: at(4) }, st);
    assert.deepEqual([cx.kind, cx.secs], ['answered', 3], JSON.stringify(st));
  }
});

// Review 1: the file adds to what the message's own record says and never overrules it.
test('the session file never overrules the message\'s own record, and an answer read from it is kept', async () => {
  const fresh = async () => {
    ac.resetForTests();
    const out = ac.start({ asker: 'writer', askerName: 'Writer', now: T0, send: async () => ({ state: 'placed', id: 'm1' }), targets: [{ session: 'cx', name: 'cx', turnReports: false }] });
    for (let i = 0; i < 50; i += 1) await null;
    return out.id;
  };
  const answered = { found: true, receivedAt: at(1), completeAt: at(2) };
  const absent = { found: true, receivedAt: null, completeAt: null };
  let asked = 0;
  const one = async (a, st) => ac.view(await fresh(), 'writer', () => st, undefined, () => { asked += 1; return a; }).agents[0];
  // An answer the record shows stays one, though the file read does not hold the message (another session's file, say).
  for (const status of ['read_no_answer', 'maybe_read']) {
    const cx = await one(absent, { found: true, status, at: at(0), turnEndedAt: at(7) });
    assert.deepEqual([cx.kind, cx.secs], ['answered', 7], status);
  }
  // Nothing typed, a session that ended, a message seen left unsent, a block standing: the record's words, the file not asked.
  asked = 0;
  assert.equal((await one(answered, { found: true, status: 'not_delivered', at: at(0) })).kind, 'no');
  assert.match((await one(answered, { found: true, status: 'session_ended', at: at(0) })).words, /stopped or restarted/);
  assert.equal((await one(answered, { found: true, status: 'not_yet', unsubmitted: true, at: at(0) })).words, 'no answer: the message was left unsent in its input box');
  const held = await one(answered, { found: true, status: 'unknown', waitStanding: true, because: 'a question is waiting', at: at(0) });
  assert.deepEqual([held.kind, held.unsure, held.words], ['waiting', undefined, 'cannot tell: a question is waiting']);
  assert.equal(asked, 0);
  // A message Kosmos could not send: not reached, and the file is not asked, whatever it would say (review 4).
  ac.resetForTests();
  const refused = ac.start({ asker: 'writer', askerName: 'Writer', now: T0, send: async () => ({ state: 'could_not', because: 'its window is busy' }), targets: [{ session: 'cx', name: 'cx', turnReports: false }] });
  for (let i = 0; i < 50; i += 1) await null;
  asked = 0;
  const no = ac.view(refused.id, 'writer', () => null, undefined, () => { asked += 1; return answered; }).agents[0];
  assert.deepEqual([no.kind, no.words, asked], ['no', 'not reached: its window is busy', 0]);
  // The reader is given when the check began, so it can pass over sessions not written since (review 7).
  ac.resetForTests();
  const timed = ac.start({ asker: 'writer', askerName: 'Writer', now: T0, send: async () => ({ state: 'delivered', id: 'm1' }), targets: [{ session: 'cx', name: 'cx', turnReports: false }] });
  for (let i = 0; i < 50; i += 1) await null;
  let given = null;
  ac.view(timed.id, 'writer', () => null, undefined, (session, needle, since) => { given = [session, needle, since]; return { found: false }; });
  assert.deepEqual(given, ['cx', 'Answer check ' + timed.id + ',', T0]);
  // Kept: read as answered once, a later read that no longer finds it (or throws, or says it is gone) changes nothing.
  const id = await fresh();
  let a = answered;
  const again = (runsNow) => ac.view(id, 'writer', () => ({ found: true, status: 'not_yet', at: at(0) }), runsNow, () => { if (a instanceof Error) throw a; return a; }).agents[0];
  assert.deepEqual([again().kind, again().secs], ['answered', 2]);
  for (const later of [absent, { found: false }, new Error('x'), { found: true, receivedAt: at(1), completeAt: null }]) {
    a = later;
    assert.deepEqual([again().kind, again().secs], ['answered', 2], String(later));
    assert.equal(again(() => false).kind, 'answered');
  }
  // Not kept across checks: a new check starts with nothing read.
  a = absent;
  assert.equal(ac.view(await fresh(), 'writer', () => ({ found: true, status: 'not_yet', at: at(0) }), undefined, () => a).agents[0].kind, 'waiting');
});
