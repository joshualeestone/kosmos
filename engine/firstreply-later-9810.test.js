'use strict';

/* kosmos#9810 piece 1: the reminder for a LATER message. The first-contact reminder (firstreply-nudge.test.js) clears
   for good once the agent has answered once, so an agent with weeks of history whose later answers were written in its
   session and never sent was reminded of nothing. Rosters come from test-support/fleet; deliver is injected, so no real
   agent is typed into. The last tests write the thread through the real chat store and let the sweep read it. */

require('../test-support/tmpscope');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'firstreply-later-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
const test = require('node:test');
const assert = require('node:assert/strict');
const fleet = require('../test-support/fleet');
const chat = require('./chat');
const nudge = require('./firstreply-nudge');
require('../test-support/data-root-sandbox').assertSandboxedDataRoot(SANDBOX, [require('./store').ROOT]);

test.after(() => { try { fleet.restore(); } catch { /* best effort */ } fs.rmSync(SANDBOX, { recursive: true, force: true }); });

const DELIVERY = { PLACED: 'placed', UNCONFIRMED: 'unconfirmed', COULD_NOT: 'could_not' };
const MIN = 60 * 1000;
const NOW = Date.parse('2026-12-03T12:00:00.000Z');
const at = (msAgo) => new Date(NOW - msAgo).toISOString();
const rosterOf = (state) => fleet.install([fleet.agent('mara', { screen: state === 'working' ? fleet.SCREEN.working : fleet.SCREEN.idle, state })]).agents;
const person = (when, text = 'Can you send me the Q4 figures by Friday?', more = {}) => ({ at: when, text, from: null, wire: null, delivery: { state: 'placed', because: null }, ...more });
const agent = (session, when) => ({ at: when, text: 'on it', from: session });
const sweep = (roster, laterBook, rows, now = NOW, deliver = () => ({ state: DELIVERY.PLACED }), sent = []) => nudge.sweepLater({
  roster, laterBook, now, thread: () => ({ messages: rows }), paused: () => null, replyChannel: () => null, DELIVERY,
  deliver: (s, text) => { sent.push(text); return deliver(s, text); },
});

test('laterOwed: owes only for a placed person message newer than the agent\'s last reply', () => {
  const s = rosterOf('idle')[0].sessionName;
  const owes = nudge.laterOwed({ messages: [person(at(60 * MIN)), agent(s, at(50 * MIN)), person(at(30 * MIN)), person(at(20 * MIN), 'and the deck')] }, null, s);
  assert.equal(owes.state, 'owes');
  assert.equal(owes.heardAt, at(30 * MIN), 'the oldest waiting message is quoted');
  assert.equal(owes.keyAt, at(20 * MIN), 'the newest is what the schedule runs from');
  assert.equal(owes.count, 2);
  assert.equal(owes.words, 'Can you send me the Q4 figures by Friday?');
  assert.equal(nudge.laterOwed({ messages: [person(at(60 * MIN))] }, null, s).state, 'clear', 'first contact belongs to the one-time reminder');
  assert.equal(nudge.laterOwed({ messages: [person(at(60 * MIN)), agent(s, at(50 * MIN))] }, null, s).state, 'clear', 'answered');
  assert.equal(nudge.laterOwed({ messages: [agent(s, at(50 * MIN)), person(at(30 * MIN), 'x', { delivery: { state: 'could_not' } })] }, null, s).state, 'clear', 'never reached the pane');
  assert.equal(nudge.laterOwed({ messages: [agent(s, at(50 * MIN)), person(at(30 * MIN), 'x', { wire: '1' })] }, null, s).state, 'clear', 'a menu answer');
  assert.equal(nudge.laterOwed(null, null, s).state, 'unknown');
  // Round 1: one rule with kosmos reply --status (chat.dmOwes): by time, and only this agent's own rows are its reply.
  assert.equal(nudge.laterOwed({ messages: [agent(s, at(50 * MIN)), person(at(30 * MIN)), agent('someone-else', at(20 * MIN))] }, null, s).state, 'owes', 'another agent\'s row is not this one\'s reply');
  assert.equal(nudge.laterOwed({ messages: [agent(s, at(10 * MIN)), person(at(30 * MIN))] }, null, s).state, 'clear', 'a reply stored before an older message still answers it');
});

test('the reminder quotes the waiting message and its age, and says how to send and how to check', () => {
  const roster = rosterOf('idle'); const s = roster[0].sessionName;
  const rows = [person(at(3 * 24 * 60 * MIN)), agent(s, at(2 * 24 * 60 * MIN)), person(at(25 * MIN), 'Can you send "the" figures?\nThanks')];
  const sent = [];
  const r = sweep(roster, new Map(), rows, NOW, undefined, sent);
  assert.equal(r.results.length, 1);
  assert.equal(sent.length, 1);
  assert.match(sent[0], /^Kosmos here, a reminder: the person you work for wrote to you 25 minutes ago, and nothing you have sent since has reached them\. Their message begins: "Can you send the figures\? Thanks"\. /);
  assert.match(sent[0], /To answer them, run: kosmos reply "<your answer>"\./);
  assert.match(sent[0], /kosmos reply --status/);
  assert.match(sent[0], /kosmos inbox --unanswered/);
  assert.doesNotMatch(sent[0], /\n/, 'one line');
});

test('schedule: not before 10 minutes, then an hour after, then four hours, then a day, then no more; a reply stops it', () => {
  const roster = rosterOf('idle'); const s = roster[0].sessionName;
  const heard = NOW - 5 * MIN;
  const rows = [person(at(60 * MIN)), agent(s, at(50 * MIN)), { ...person(new Date(heard).toISOString()) }];
  const book = new Map();
  assert.equal(sweep(roster, book, rows, NOW).results.length, 0, 'CONTROL: five minutes is not yet due');
  let t = heard + 10 * MIN;
  assert.equal(sweep(roster, book, rows, t).results.length, 1, 'first at ten minutes');
  assert.equal(sweep(roster, book, rows, t + 30 * MIN).results.length, 0, 'not again within the hour');
  t += 60 * MIN; assert.equal(sweep(roster, book, rows, t).results.length, 1, 'second an hour later');
  assert.equal(sweep(roster, book, rows, t + 3 * 60 * MIN).results.length, 0);
  t += 4 * 60 * MIN; assert.equal(sweep(roster, book, rows, t).results.length, 1, 'third four hours later');
  t += 24 * 60 * MIN; assert.equal(sweep(roster, book, rows, t).results.length, 1, 'then daily');
  assert.equal(book.get(s).count, nudge.LATER_MAX);
  t += 24 * 60 * MIN; assert.equal(sweep(roster, book, rows, t).results.length, 0, 'four is the cap: a "thanks" is not a reminder a day for ever');
  const again = rows.concat([person(new Date(t).toISOString(), 'any news?')]);
  assert.equal(sweep(roster, book, again, t + 10 * MIN).results.length, 1, 'a new message from the person starts it again');
  const answered = again.concat([agent(s, new Date(t + 11 * MIN).toISOString())]);
  assert.equal(sweep(roster, book, answered, t + 48 * 60 * MIN).results.length, 0, 'a reply newer than the message stops it');
  assert.equal(book.has(s), false, 'and the book forgets it');
});

test('a working agent, a paused one, or one that answers elsewhere is not reminded', () => {
  const idle = rosterOf('idle'); const s = idle[0].sessionName;
  const rows = [agent(s, at(60 * MIN)), person(at(30 * MIN))];
  assert.equal(sweep(rosterOf('working'), new Map(), rows).results.length, 0, 'working');
  const base = { roster: idle, laterBook: new Map(), now: NOW, thread: () => ({ messages: rows }), DELIVERY, deliver: () => ({ state: DELIVERY.PLACED }) };
  assert.equal(nudge.sweepLater({ ...base, paused: () => ({ paused: true }), replyChannel: () => null }).results.length, 0, 'paused');
  assert.equal(nudge.sweepLater({ ...base, paused: () => null, replyChannel: () => 'slack' }).results.length, 0, 'declared channel');
  assert.equal(nudge.sweepLater({ ...base, paused: () => null, replyChannel: () => null }).results.length, 1, 'CONTROL: the same agent otherwise is reminded');
});

test('a try that reaches nothing is retried in five minutes; after the limit the slot counts and the schedule goes on', () => {
  const roster = rosterOf('idle'); const s = roster[0].sessionName;
  const rows = [agent(s, at(60 * MIN)), person(at(30 * MIN))];
  const book = new Map();
  const could = () => ({ state: DELIVERY.COULD_NOT });
  assert.equal(sweep(roster, book, rows, NOW, could).results[0].delivered, false);
  assert.equal(book.get(s).count, 0);
  assert.equal(sweep(roster, book, rows, NOW + MIN, could).results.length, 0, 'not before the retry');
  sweep(roster, book, rows, NOW + 5 * MIN, could);
  sweep(roster, book, rows, NOW + 10 * MIN, could);
  assert.equal(book.get(s).count, 1, 'three tries spend the slot');
  assert.equal(sweep(roster, book, rows, NOW + 20 * MIN).results.length, 0, 'the next comes on schedule, not at once');
});

test('a line Kosmos sent automatically for the person is not waited on, and is not counted', () => {
  const roster = rosterOf('idle'); const s = roster[0].sessionName;
  assert.equal(nudge.laterOwed({ messages: [agent(s, at(60 * MIN)), person(at(30 * MIN), 'hello', { automatic: true })] }, null, s).state, 'clear', 'a restart\'s hello');
  const lo = nudge.laterOwed({ messages: [agent(s, at(60 * MIN)), person(at(40 * MIN), 'hello', { automatic: true }), person(at(30 * MIN), 'real one')] }, null, s);
  assert.equal(lo.state, 'owes'); assert.equal(lo.count, 1); assert.equal(lo.words, 'real one');
});

test('the reminder says how to stop it when the agent answers elsewhere, and a declared channel stops it', () => {
  const roster = rosterOf('idle'); const s = roster[0].sessionName;
  const sent = [];
  sweep(roster, new Map(), [agent(s, at(60 * MIN)), person(at(30 * MIN))], NOW, undefined, sent);
  assert.match(sent[0], /Only if your instructions say to answer them somewhere else: answer there, then run kosmos reply-channel "<where>"/);
  const rows = [agent(s, at(60 * MIN)), person(at(30 * MIN))];
  assert.equal(nudge.owedNow(s, { env: {}, thread: () => ({ messages: rows }), paused: () => null, replyChannel: () => 'slack' }), null, 'declared');
  assert.equal(nudge.owedNow(s, { env: {}, thread: () => ({ messages: rows }), paused: () => null, replyChannel: () => { throw new Error('x'); } }), null, 'unknown channel: say nothing');
  assert.equal(nudge.owedNow(s, { env: { AGENT_WORKFORCE_FIRSTREPLY_NUDGE_OFF: '1' }, thread: () => ({ messages: rows }), paused: () => null, replyChannel: () => null }), null, 'first-reply brake');
  assert.equal(nudge.owedNow(s, { env: {}, thread: () => ({ messages: rows }), paused: () => null, replyChannel: () => null }).state, 'owes', 'CONTROL');
});

test('the book is saved after a sweep that changed it and read back after a restart', () => {
  const roster = rosterOf('idle'); const s = roster[0].sessionName;
  const file = path.join(SANDBOX, 'book-' + Date.now() + '.json');
  const book = new Map(); let saves = 0;
  const rows = [agent(s, at(60 * MIN)), person(at(30 * MIN))];
  const base = { roster, laterBook: book, now: NOW, thread: () => ({ messages: rows }), paused: () => null, replyChannel: () => null, DELIVERY,
    deliver: () => ({ state: DELIVERY.PLACED }), persist: () => { saves += 1; nudge.saveLaterBook(book, file); } };
  nudge.sweepLater(base);
  assert.equal(saves, 1);
  nudge.sweepLater({ ...base, now: NOW + MIN });
  assert.equal(saves, 1, 'an unchanged book is not written');
  const back = nudge.loadLaterBook(file);
  assert.deepEqual(back.get(s), book.get(s));
  assert.equal(nudge.sweepLater({ ...base, laterBook: back, now: NOW + 2 * MIN, persist: undefined }).results.length, 0, 'after a restart the reminder is not repeated');
  assert.equal(nudge.sweepLater({ ...base, laterBook: new Map(), now: NOW + 2 * MIN, persist: undefined }).results.length, 1, 'CONTROL: an empty book would repeat it');
  fs.writeFileSync(file, 'not json');
  assert.equal(nudge.loadLaterBook(file).size, 0, 'unreadable starts empty');
});

test('a pane that keeps refusing is logged on the first try and at give-up, not on every try', () => {
  const roster = rosterOf('idle'); const s = roster[0].sessionName;
  const rows = [agent(s, at(60 * MIN)), person(at(30 * MIN))];
  const book = new Map(); const logs = [];
  const go = (now) => nudge.sweepLater({ roster, laterBook: book, now, thread: () => ({ messages: rows }), paused: () => null, replyChannel: () => null, DELIVERY,
    deliver: () => ({ state: DELIVERY.COULD_NOT }), log: (r) => logs.push(r) });
  go(NOW); go(NOW + 5 * MIN); go(NOW + 10 * MIN);
  assert.equal(logs.length, 2, 'first try and give-up: ' + JSON.stringify(logs));
});

test('makeTick runs the later sweep with its book, and not under its own brake', async () => {
  const roster = rosterOf('idle'); const s = roster[0].sessionName;
  const rows = [agent(s, at(60 * MIN)), person(at(30 * MIN))];
  const deps = (env) => ({ allowed: () => true, env, roster: () => roster, book: new Map(), laterBook: new Map(), now: () => NOW,
    thread: () => ({ messages: rows }), paused: () => null, replyChannel: () => null, deliver: () => ({ state: DELIVERY.PLACED }), DELIVERY });
  assert.equal((await nudge.makeTick(deps({}))()).later.length, 1);
  assert.equal((await nudge.makeTick(deps({ AGENT_WORKFORCE_OWED_REPLY_NUDGE_OFF: '1' }))()).later, undefined, 'the brake');
  assert.equal((await nudge.makeTick(deps({ AGENT_WORKFORCE_FIRSTREPLY_NUDGE_OFF: '1' }))()), null, 'the first-reply brake stops both');
});

test('through the real chat store: an answer written in the session is not sent, so the reminder comes; a real reply stops it', () => {
  const roster = rosterOf('idle'); const s = roster[0].sessionName;
  const w = (msAgo) => at(msAgo);
  chat.appendMessage(chat.DIRECT, s, { text: 'first question', wire: null, at: w(3 * 60 * MIN), delivery: { state: 'placed', at: w(3 * 60 * MIN), because: null } });
  chat.appendMessage(chat.DIRECT, s, { text: 'first answer', from: s, at: w(170 * MIN) });
  chat.appendMessage(chat.DIRECT, s, { text: 'Where is the plan for Monday?', wire: null, at: w(2 * 60 * MIN), delivery: { state: 'placed', at: w(2 * 60 * MIN), because: null } });
  const sent = [];
  const o = { roster, laterBook: new Map(), now: NOW, paused: () => null, replyChannel: () => null, DELIVERY, deliver: (x, text) => { sent.push(text); return { state: DELIVERY.PLACED }; } };
  assert.equal(nudge.sweepLater(o).results.length, 1);
  assert.match(sent[0], /wrote to you 2 hours ago.*Their message begins: "Where is the plan for Monday\?"/);
  chat.appendMessage(chat.DIRECT, s, { text: 'Here it is', from: s, at: new Date(NOW + MIN).toISOString() });
  assert.equal(nudge.sweepLater({ ...o, now: NOW + 2 * 24 * 60 * MIN }).results.length, 0, 'after a real kosmos reply, nothing');
});

test('old chatter starts nothing: a waiting message older than two days is not reminded of, a newer one is', () => {
  const roster = rosterOf('idle'); const s = roster[0].sessionName;
  const old = [agent(s, at(40 * 24 * 60 * MIN)), person(at(39 * 24 * 60 * MIN), 'thanks')];
  assert.equal(sweep(roster, new Map(), old).results.length, 0, 'weeks-old "thanks"');
  assert.equal(sweep(roster, new Map(), old.concat([person(at(30 * MIN), 'and now?')])).results.length, 1, 'CONTROL: a new message after it');
});

test('a book entry untouched for a month is dropped when the book is read', () => {
  const file = path.join(SANDBOX, 'prune-' + Date.now() + '.json');
  fs.writeFileSync(file, JSON.stringify({ book: { old: { forAt: new Date(Date.now() - 41 * 24 * 60 * MIN).toISOString(), count: 1, lastAt: Date.now() - 40 * 24 * 60 * MIN, tries: 0 },
    fresh: { forAt: at(0), count: 1, lastAt: Date.now() - MIN, tries: 0 },
    retryonly: { forAt: new Date(Date.now() - 40 * 24 * 60 * MIN).toISOString(), count: 0, tries: 2, retryAt: Date.now() - 40 * 24 * 60 * MIN } } }));
  assert.deepEqual([...nudge.loadLaterBook(file).keys()], ['fresh'], 'a retry-only entry with no lastAt is dropped too');
});

test('round 5: an agent that never replied is reminded of the messages after its first (the first is the one-time reminder\'s)', () => {
  const roster = rosterOf('idle'); const s = roster[0].sessionName;
  const lo = nudge.laterOwed({ messages: [person(at(90 * MIN), 'first'), person(at(60 * MIN), 'second'), person(at(30 * MIN), 'third')] }, null, s);
  assert.equal(lo.state, 'owes'); assert.equal(lo.count, 2); assert.equal(lo.words, 'second');
  assert.equal(nudge.laterOwed({ messages: [person(at(90 * MIN), 'only')] }, null, s).state, 'clear', 'CONTROL: one message is first contact');
});

test('round 6: one tick, an agent that never replied and two messages: the first-contact reminder alone, and it spends the later slot', async () => {
  const roster = rosterOf('idle'); const s = roster[0].sessionName;
  const rows = [person(at(30 * MIN), 'first'), person(at(20 * MIN), 'second')];
  const sent = []; const laterBook = new Map(); const book = new Map();
  const deps = { allowed: () => true, env: {}, roster: () => roster, book, laterBook, now: () => NOW, thread: () => ({ messages: rows }),
    paused: () => null, replyChannel: () => null, DELIVERY, deliver: (x, text) => { sent.push(text); return { state: DELIVERY.PLACED }; } };
  const out = (await nudge.makeTick(deps)());
  assert.equal(sent.length, 1, 'one message: ' + JSON.stringify(sent));
  assert.equal(out.later.length, 0);
  assert.equal(laterBook.get(s).count, 1, 'the first-contact reminder spent the later slot');
  assert.equal((await nudge.makeTick(deps)()).later.length, 0, 'and the next tick does not send the later one at once');
  assert.equal((await nudge.makeTick({ ...deps, now: () => NOW + 61 * MIN })()).later.length, 1, 'it comes on schedule, an hour later');
});

test('round 6: the later reminder waits while the first-contact one is still to come', () => {
  const roster = rosterOf('idle'); const s = roster[0].sessionName;
  const rows = [person(at(30 * MIN), 'first'), person(at(20 * MIN), 'second')];
  const base = { roster, laterBook: new Map(), now: NOW, thread: () => ({ messages: rows }), paused: () => null, replyChannel: () => null, DELIVERY, deliver: () => ({ state: DELIVERY.PLACED }) };
  assert.equal(nudge.sweepLater({ ...base, book: new Map() }).results.length, 0, 'first contact pending');
  assert.equal(nudge.sweepLater({ ...base, book: new Map([[s, { nudgedAt: NOW - 30 * MIN, tries: 1 }]]) }).results.length, 1, 'CONTROL: once it was sent');
});

test('round 7: a first-contact reminder about weeks-old messages spends no later slot (nothing old is put back on the schedule)', async () => {
  const roster = rosterOf('idle'); const s = roster[0].sessionName;
  const rows = [person(at(21 * 24 * 60 * MIN), 'first'), person(at(20 * 24 * 60 * MIN), 'second')];
  const laterBook = new Map(); const sent = [];
  const deps = { allowed: () => true, env: {}, roster: () => roster, book: new Map(), laterBook, now: () => NOW, thread: () => ({ messages: rows }),
    paused: () => null, replyChannel: () => null, DELIVERY, deliver: (x, text) => { sent.push(text); return { state: DELIVERY.PLACED }; } };
  (await nudge.makeTick(deps)());
  assert.equal(sent.length, 1, 'the one-time reminder still goes, as before');
  assert.equal(laterBook.size, 0);
  assert.equal((await nudge.makeTick({ ...deps, now: () => NOW + 2 * 60 * MIN })()).later.length, 0, 'and no later reminder follows');
});

test('round 7: after a restart, a later reminder already sent is not followed by the one-time first-contact one', async () => {
  const roster = rosterOf('idle'); const s = roster[0].sessionName;
  const rows = [person(at(3 * 60 * MIN), 'first'), person(at(2 * 60 * MIN), 'second')];
  const sent = [];
  const laterBook = new Map([[s, { forAt: at(2 * 60 * MIN), count: 2, lastAt: NOW - 2 * MIN, tries: 0 }]]);
  const book = new Map();   // the first-contact book is in memory: empty after a restart
  const deps = { allowed: () => true, env: {}, roster: () => roster, book, laterBook, now: () => NOW, thread: () => ({ messages: rows }),
    paused: () => null, replyChannel: () => null, DELIVERY, deliver: (x, text) => { sent.push(text); return { state: DELIVERY.PLACED }; } };
  (await nudge.makeTick(deps)());
  assert.equal(sent.length, 0, JSON.stringify(sent));
  assert.ok(book.get(s) && book.get(s).nudgedAt === NOW - 2 * MIN, 'it counts as sent');
  const sent2 = [];
  (await nudge.makeTick({ ...deps, book: new Map(), laterBook: new Map(), deliver: (x, t) => { sent2.push(t); return { state: DELIVERY.PLACED }; } })());
  assert.equal(sent2.length, 1, 'CONTROL: with no later reminder sent, the first-contact one goes');
});

test('round 8: one card that throws does not stop the sweep for the cards after it', () => {
  const roster = rosterOf('idle'); const real = roster[0];
  const bad = { ...real }; bad.sessionName = 'broken-card';   // a real card renamed, not a hand-built one (fixture-discipline)
  Object.defineProperty(bad, 'name', { get() { throw new Error('bad card'); } });
  const sent = [];
  const r = nudge.sweepLater({ roster: [bad, real], laterBook: new Map(), now: NOW, paused: () => null, replyChannel: () => null, DELIVERY,
    thread: (sess) => ({ messages: [agent(sess, at(60 * MIN)), person(at(30 * MIN))] }), deliver: (x, text) => { sent.push(x); return { state: DELIVERY.PLACED }; } });
  assert.deepEqual(r.results.map((x) => x.act), ['error', 'remind']);
  assert.deepEqual(sent, [real.sessionName]);
});

test('round 8: a later-book entry about older messages does not retire the first-contact reminder for new ones', async () => {
  const roster = rosterOf('idle'); const s = roster[0].sessionName;
  const rows = [person(at(20 * MIN), 'new first message')];
  const sent = [];
  const laterBook = new Map([[s, { forAt: at(29 * 24 * 60 * MIN), count: 4, lastAt: NOW - 28 * 24 * 60 * MIN, tries: 0 }]]);
  (await nudge.makeTick({ allowed: () => true, env: {}, roster: () => roster, book: new Map(), laterBook, now: () => NOW, thread: () => ({ messages: rows }),
    paused: () => null, replyChannel: () => null, DELIVERY, deliver: (x, text) => { sent.push(text); return { state: DELIVERY.PLACED }; } })());
  assert.equal(sent.length, 1, 'the first-contact reminder goes');
});

test('kosmos#9486: a later reminder held because the agent was busy at the send says so, and spends nothing', () => {
  const roster = rosterOf('idle'); const s = roster[0].sessionName;
  const rows = [agent(s, at(60 * MIN)), person(at(30 * MIN))];
  const book = new Map();
  const out = sweep(roster, book, rows, NOW, () => ({ held: true, heldBy: 'busy' }));
  assert.equal(out.results.length, 1, JSON.stringify(out.results));
  assert.equal(out.results[0].act, 'remind-held');
  assert.match(out.results[0].because, /no longer idle at the send/);
  /* CONTROL: another hold keeps the plain words. */
  assert.equal(sweep(roster, new Map(), rows, NOW, () => ({ held: true, heldBy: 'menu' })).results[0].because, 'held, nothing typed');
  /* Nothing spent: the next sweep, delivering, sends it at once. */
  assert.equal(sweep(roster, book, rows, NOW + 1000).results[0].delivered, true);
});
