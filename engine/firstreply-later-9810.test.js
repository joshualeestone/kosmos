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
  const owes = nudge.laterOwed({ messages: [person(at(60 * MIN)), agent(s, at(50 * MIN)), person(at(30 * MIN)), person(at(20 * MIN), 'and the deck')] });
  assert.equal(owes.state, 'owes');
  assert.equal(owes.heardAt, at(30 * MIN), 'the oldest waiting message');
  assert.equal(owes.count, 2);
  assert.equal(owes.words, 'Can you send me the Q4 figures by Friday?');
  assert.equal(nudge.laterOwed({ messages: [person(at(60 * MIN))] }).state, 'clear', 'first contact belongs to the one-time reminder');
  assert.equal(nudge.laterOwed({ messages: [person(at(60 * MIN)), agent(s, at(50 * MIN))] }).state, 'clear', 'answered');
  assert.equal(nudge.laterOwed({ messages: [agent(s, at(50 * MIN)), person(at(30 * MIN), 'x', { delivery: { state: 'could_not' } })] }).state, 'clear', 'never reached the pane');
  assert.equal(nudge.laterOwed({ messages: [agent(s, at(50 * MIN)), person(at(30 * MIN), 'x', { wire: '1' })] }).state, 'clear', 'a menu answer');
  assert.equal(nudge.laterOwed(null).state, 'unknown');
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

test('schedule: not before 10 minutes, then an hour after, then four hours, then daily; a reply stops it', () => {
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
  t += 24 * 60 * MIN; assert.equal(sweep(roster, book, rows, t).results.length, 1, 'still daily');
  assert.equal(book.get(s).count, 5);
  const answered = rows.concat([agent(s, new Date(t + MIN).toISOString())]);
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

test('an automatic line is not called the person\'s message', () => {
  const roster = rosterOf('idle'); const s = roster[0].sessionName;
  const sent = [];
  sweep(roster, new Map(), [agent(s, at(60 * MIN)), person(at(30 * MIN), 'wake up', { automatic: true })], NOW, undefined, sent);
  assert.match(sent[0], /a line was sent to you automatically for the person you work for 30 minutes ago/);
  assert.doesNotMatch(sent[0], /the person you work for wrote/);
});

test('makeTick runs the later sweep with its book, and not under its own brake', () => {
  const roster = rosterOf('idle'); const s = roster[0].sessionName;
  const rows = [agent(s, at(60 * MIN)), person(at(30 * MIN))];
  const deps = (env) => ({ allowed: () => true, env, roster: () => roster, book: new Map(), laterBook: new Map(), now: () => NOW,
    thread: () => ({ messages: rows }), paused: () => null, replyChannel: () => null, deliver: () => ({ state: DELIVERY.PLACED }), DELIVERY });
  assert.equal(nudge.makeTick(deps({}))().later.length, 1);
  assert.equal(nudge.makeTick(deps({ AGENT_WORKFORCE_OWED_REPLY_NUDGE_OFF: '1' }))().later, undefined, 'the brake');
  assert.equal(nudge.makeTick(deps({ AGENT_WORKFORCE_FIRSTREPLY_NUDGE_OFF: '1' }))(), null, 'the first-reply brake stops both');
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
