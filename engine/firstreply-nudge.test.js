'use strict';

/* #3226: the one-time first-reply nudge. Rosters come from test-support/fleet and the REAL status
   snapshot (fixture discipline: no hand-built cards). deliver is injected, so no real agent is ever
   typed into. The planner tests hand-build a DIRECT thread's rows; the integration tests at the end
   do NOT: they write the person's DM and the agent's reply through the real chat store in a
   sandboxed data root, and let the sweep read it through its own default reader. */

require('../test-support/tmpscope'); // kosmos#4273: this file's temp dirs, removed when it exits
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'firstreply-nudge-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
const test = require('node:test');
const assert = require('node:assert/strict');
const fleet = require('../test-support/fleet');
const chat = require('./chat');
const messageLog = require('./messages');
const nudge = require('./firstreply-nudge');
/* #4354 writes profiles here too: prove the store is this sandbox, against the real data root. */
require('../test-support/data-root-sandbox').assertSandboxedDataRoot(SANDBOX, [require('./store').ROOT]);

test.after(() => { try { fleet.restore(); } catch { /* best effort */ } fs.rmSync(SANDBOX, { recursive: true, force: true }); });

const DELIVERY = { PLACED: 'placed', UNCONFIRMED: 'unconfirmed', COULD_NOT: 'could_not' };
const NOW = Date.parse('2026-09-28T12:00:00.000Z');
const HEARD = new Date(NOW - 90 * 1000).toISOString(); // 90 s ago: past the minute
const rosterOf = (state) => fleet.install([fleet.agent('mara', { screen: state === 'working' ? fleet.SCREEN.working : fleet.SCREEN.idle, state })]).agents;
const idleCard = () => rosterOf('idle')[0];
/* Row shapes as the two writers store them (server.js: the DM route and keepAgentReply). */
const personRow = (at = HEARD, state = 'placed') => ({ at, text: 'hello, are you there?', from: null, wire: null, delivery: { state, because: null } });
const agentRow = (session, at = HEARD) => ({ at, text: 'yes, here', from: session });
const fcOf = (rows) => nudge.firstContact({ messages: rows });
const owesFirst = () => fcOf([personRow()]);

test('#3226 fixture: the idle fleet card really reads idle', () => {
  assert.equal(idleCard().state, 'idle');
  assert.equal(rosterOf('working')[0].state, 'working');
});

test('#3226 firstContact: a placed person message and no agent row owes; each other shape does not', () => {
  const s = idleCard().sessionName;
  assert.deepEqual(owesFirst(), { state: 'owes', heardAt: HEARD, because: null });
  assert.equal(fcOf([personRow(), agentRow(s), personRow()]).state, 'clear', 'an agent that answered once is not on first contact');
  assert.equal(fcOf([personRow(), agentRow('someone-else')]).state, 'clear', 'a row we cannot place is never read as silence');
  assert.equal(fcOf([]).state, 'clear', 'nobody has written');
  assert.equal(fcOf([personRow(HEARD, 'could_not')]).state, 'clear', 'a message that never reached the pane is not owed');
  assert.equal(fcOf([personRow(HEARD, 'unconfirmed')]).state, 'clear');
  assert.equal(fcOf([{ ...personRow(), delivery: null }]).state, 'clear');
  assert.equal(fcOf([{ ...personRow(), wire: '1' }]).state, 'clear', 'a menu answer is not a message');
  // Kosmos's own derived rows are not the agent speaking, and are not the person either.
  assert.equal(fcOf([personRow(), { at: HEARD, text: 'x', from: s, kind: 'question' }]).state, 'owes');
  assert.equal(nudge.firstContact(null).state, 'unknown');
  assert.equal(nudge.firstContact({ messages: 'x' }).state, 'unknown');
});

test('#3226 plan: every condition true nudges', () => {
  assert.equal(nudge.plan(idleCard(), owesFirst(), undefined, NOW).act, 'nudge');
});

test('#3226 plan: not idle does not nudge', () => {
  assert.notEqual(nudge.plan(rosterOf('working')[0], owesFirst(), undefined, NOW).act, 'nudge');
});

test('#3226 plan: owing nothing does not nudge (clear and unknown)', () => {
  for (const state of ['clear', 'unknown']) {
    assert.notEqual(nudge.plan(idleCard(), { ...owesFirst(), state }, undefined, NOW).act, 'nudge', state);
  }
  assert.notEqual(nudge.plan(idleCard(), null, undefined, NOW).act, 'nudge');
});

test('#3226 plan: a person message under a minute old waits', () => {
  assert.equal(nudge.plan(idleCard(), fcOf([personRow(new Date(NOW - 30 * 1000).toISOString())]), undefined, NOW).act, 'wait');
  // the boundary: exactly a minute is enough
  assert.equal(nudge.plan(idleCard(), fcOf([personRow(new Date(NOW - nudge.MIN_QUIET_MS).toISOString())]), undefined, NOW).act, 'nudge');
});

test('#3226 plan: an unreadable heard time does not nudge', () => {
  assert.notEqual(nudge.plan(idleCard(), { ...owesFirst(), heardAt: null }, undefined, NOW).act, 'nudge');
  assert.notEqual(nudge.plan(idleCard(), { ...owesFirst(), heardAt: 1234 }, undefined, NOW).act, 'nudge', 'a bare number is not a time');
});

test('#3226 plan: a recorded nudge means none, ever; so does a spent try budget', () => {
  assert.equal(nudge.plan(idleCard(), owesFirst(), { nudgedAt: NOW - 1000 }, NOW).act, 'none');
  // a try that did not reach the pane is not a spent nudge
  assert.equal(nudge.plan(idleCard(), owesFirst(), { nudgedAt: null, tries: 1 }, NOW).act, 'nudge');
  assert.equal(nudge.plan(idleCard(), owesFirst(), { nudgedAt: null, tries: nudge.MAX_TRIES }, NOW).act, 'none');
});

test('#3226 nudge text names the reply verb the CLI ships and has no em dash', () => {
  assert.match(nudge.NUDGE_TEXT, /kosmos reply "<your answer>"/);
  // #4784: the reminder has no message text, so it says how to read the message.
  assert.match(nudge.NUDGE_TEXT, /read it with: kosmos inbox/);
  assert.ok(!nudge.NUDGE_TEXT.includes(String.fromCharCode(0x2014)), 'no em dash in the nudge');
  const cli = fs.readFileSync(path.join(__dirname, '..', 'install', 'kosmos'), 'utf8');
  assert.match(cli, /^\s*reply\)\s+shift; cmd_reply "\$@"/m, 'install/kosmos dispatches the reply verb');
  assert.match(cli, /^\s*inbox\)\s+shift; cmd_inbox "\$@"/m, 'install/kosmos dispatches the inbox verb the nudge names');
});

test('#5154-B: plan flags gaveUp only out of tries; the sweep fires `bound` for a spent IDLE agent, never a working one', () => {
  // plan: gaveUp is set ONLY on the out-of-tries (spent) branch.
  assert.equal(nudge.plan(idleCard(), owesFirst(), { nudgedAt: null, tries: nudge.MAX_TRIES }, NOW).gaveUp, true, 'out of tries -> gaveUp');
  assert.ok(!nudge.plan(idleCard(), owesFirst(), { nudgedAt: NOW - 1000 }, NOW).gaveUp, 'already reminded is not a give-up');
  assert.ok(!nudge.plan(idleCard(), owesFirst(), undefined, NOW).gaveUp, 'a fresh due nudge is not a give-up');
  // sweep: a spent book entry fires `bound` for an idle agent, and does NOT for the same agent while working
  // (the give-up is moot once it is no longer idle -- the board's IDLE_ONLY mootness relies on this).
  const s = idleCard().sessionName;
  const spentBook = () => new Map([[s, { nudgedAt: null, tries: nudge.MAX_TRIES }]]);
  const boundIdle = [];
  nudge.sweepOnce({ roster: rosterOf('idle'), book: spentBook(), now: NOW, thread: () => ({ messages: [personRow()] }),
    deliver: () => ({ state: DELIVERY.PLACED }), DELIVERY, bound: (sess) => boundIdle.push(sess) });
  assert.deepEqual(boundIdle, [s], 'bound fires once for the spent idle agent');
  const boundWorking = [];
  nudge.sweepOnce({ roster: rosterOf('working'), book: spentBook(), now: NOW, thread: () => ({ messages: [personRow()] }),
    deliver: () => ({ state: DELIVERY.PLACED }), DELIVERY, bound: (sess) => boundWorking.push(sess) });
  assert.deepEqual(boundWorking, [], 'bound does NOT fire for a spent-but-working agent');
});

test('#5154-B: a spent firstreply entry is raised only while the agent still OWES a reply; once it does not, it clears', () => {
  const s = idleCard().sessionName;
  // still owes (person message, no agent reply): the give-up is raised, not cleared.
  const boundO = []; const clearedO = [];
  nudge.sweepOnce({ roster: rosterOf('idle'), book: new Map([[s, { nudgedAt: null, tries: nudge.MAX_TRIES }]]), now: NOW,
    thread: () => ({ messages: [personRow()] }), deliver: () => ({ state: DELIVERY.PLACED }), DELIVERY,
    bound: (sess) => boundO.push(sess), cleared: (sess) => clearedO.push(sess) });
  assert.deepEqual(boundO, [s], 'while it still owes, the give-up is raised');
  assert.deepEqual(clearedO, [], 'and not cleared');
  // no longer owes (the agent answered by another route -> an agent row in the thread, fc.state === "clear"):
  // the give-up is cleared and the stale spent entry is dropped, instead of firing forever on a healthy agent.
  const book = new Map([[s, { nudgedAt: null, tries: nudge.MAX_TRIES }]]);
  const boundD = []; const clearedD = [];
  nudge.sweepOnce({ roster: rosterOf('idle'), book, now: NOW,
    thread: () => ({ messages: [personRow(), agentRow(s)] }), deliver: () => ({ state: DELIVERY.PLACED }), DELIVERY,
    bound: (sess) => boundD.push(sess), cleared: (sess) => clearedD.push(sess) });
  assert.deepEqual(boundD, [], 'once it no longer owes, the give-up is NOT raised');
  assert.deepEqual(clearedD, [s], 'it is cleared (recovered)');
  assert.equal(book.has(s), false, 'and the stale spent entry is dropped');
});

test('#5154-B: a spent firstreply give-up on an agent with a declared reply-channel is cleared, not raised', () => {
  const s = idleCard().sessionName;
  const book = new Map([[s, { nudgedAt: null, tries: nudge.MAX_TRIES }]]);
  const bound = []; const cleared = [];
  // the agent answers its person on a declared reply-channel (out of Kosmos's sight): the normal path never
  // nudges it, so a give-up is moot. The thread still reads 'owes', so without the channel guard it would raise.
  nudge.sweepOnce({ roster: rosterOf('idle'), book, now: NOW, thread: () => ({ messages: [personRow()] }),
    replyChannel: () => 'slack', deliver: () => ({ state: DELIVERY.PLACED }), DELIVERY,
    bound: (x) => bound.push(x), cleared: (x) => cleared.push(x) });
  assert.deepEqual(bound, [], 'a declared-channel agent is not raised');
  assert.deepEqual(cleared, [s], 'it is cleared (resolved out of sight)');
  assert.equal(book.has(s), false, 'and the stale spent entry is dropped');
});

test('#5154-B: a spent firstreply give-up on a PAUSED (switched-off) agent is neither raised nor cleared', () => {
  const s = idleCard().sessionName;
  const book = new Map([[s, { nudgedAt: null, tries: nudge.MAX_TRIES }]]);
  const bound = []; const cleared = [];
  nudge.sweepOnce({ roster: rosterOf('idle'), book, now: NOW, thread: () => ({ messages: [personRow()] }),
    paused: () => ({ paused: true }), deliver: () => ({ state: DELIVERY.PLACED }), DELIVERY,
    bound: (x) => bound.push(x), cleared: (x) => cleared.push(x) });
  assert.deepEqual(bound, [], 'a switched-off agent is not raised (cannot nudge it)');
  assert.deepEqual(cleared, [], 'nor cleared -- it may come back owing; STALE_MS backstops a persistent pause');
  assert.equal(book.has(s), true, 'the entry is kept');
});

test('#5154-B: an INDETERMINATE firstreply read (unknown/threw) neither raises nor clears a spent give-up', () => {
  const s = idleCard().sessionName;
  const book = new Map([[s, { nudgedAt: null, tries: nudge.MAX_TRIES }]]);
  const bound = []; const cleared = [];
  // the thread read yields an unknown firstContact (null messages): the obligation cannot be determined. The
  // give-up must NOT be cleared (that would drop a possibly-real signal and re-arm the nudge), nor raised.
  nudge.sweepOnce({ roster: rosterOf('idle'), book, now: NOW, thread: () => null,
    deliver: () => ({ state: DELIVERY.PLACED }), DELIVERY, bound: (x) => bound.push(x), cleared: (x) => cleared.push(x) });
  assert.deepEqual(bound, [], 'an indeterminate read does not raise');
  assert.deepEqual(cleared, [], 'and does not clear (fail toward keeping the signal)');
  assert.equal(book.has(s), true, 'the spent entry is kept, not dropped/re-armed');
});

function sweepWith(opts) {
  const sent = [];
  const logs = [];
  const o = {
    roster: opts.roster || rosterOf('idle'), book: opts.book || new Map(), now: opts.now || NOW,
    thread: opts.thread || (() => ({ messages: [personRow()] })),
    deliver: opts.deliver || ((session, text) => { sent.push({ session, text }); return { state: DELIVERY.PLACED }; }),
    DELIVERY, log: (r) => logs.push(r),
  };
  return { o, sent, logs };
}

test('#3226 sweep: delivers once, and a second sweep sends nothing', () => {
  const book = new Map();
  const { o, sent } = sweepWith({ book });
  const r1 = nudge.sweepOnce(o);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].text, nudge.NUDGE_TEXT);
  assert.equal(r1.results[0].delivered, true);
  assert.equal(book.get(sent[0].session).nudgedAt, NOW);
  nudge.sweepOnce({ ...o, now: NOW + 60 * 60 * 1000 });
  assert.equal(sent.length, 1, 'one nudge per session, ever');
});

test('#3226 sweep: a could_not delivery is tried again, at most MAX_TRIES times, then left alone', () => {
  const book = new Map();
  let calls = 0;
  const { o, logs } = sweepWith({ book, deliver: () => { calls++; return { state: DELIVERY.COULD_NOT }; } });
  nudge.sweepOnce(o);
  const session = o.roster[0].sessionName;
  assert.equal(book.get(session).nudgedAt, null);
  nudge.sweepOnce(o);
  assert.equal(calls, 2, 'a try that reached nothing is tried again');
  for (let i = 0; i < 5; i++) nudge.sweepOnce(o);
  assert.equal(calls, nudge.MAX_TRIES, 'a refusing pane is not retried every minute forever');
  assert.equal(nudge.MAX_TRIES, 3);
  assert.equal(logs.length, 2, 'logged on the first try and when given up on, not every sweep');
  assert.match(logs[1].because, /left alone/);
});

test('#3226 sweep: an unconfirmed delivery counts as spent (re-sending may duplicate it)', () => {
  const book = new Map();
  let calls = 0;
  const { o } = sweepWith({ book, deliver: () => { calls++; return { state: DELIVERY.UNCONFIRMED }; } });
  nudge.sweepOnce(o);
  nudge.sweepOnce(o);
  assert.equal(calls, 1);
});

test('#3226 sweep: a throwing deliver or thread read does not throw out and records no nudge', () => {
  const book = new Map();
  const { o } = sweepWith({ book, deliver: () => { throw new Error('boom'); } });
  assert.doesNotThrow(() => nudge.sweepOnce(o));
  assert.equal(book.get(o.roster[0].sessionName).nudgedAt, null);
  const b2 = new Map();
  const { o: o2, sent } = sweepWith({ book: b2, thread: () => { const e = new Error('unreadable'); e.code = 'UNREADABLE'; throw e; } });
  assert.doesNotThrow(() => nudge.sweepOnce(o2));
  assert.equal(sent.length, 0);
  assert.doesNotThrow(() => nudge.sweepOnce({ ...o, log: () => { throw new Error('log'); } }));
  assert.doesNotThrow(() => nudge.sweepOnce(null));
  assert.deepEqual(nudge.sweepOnce({ roster: null }).results, []);
});

test('#3226 sweep: a working agent and an agent that replied before are not typed into', () => {
  const { o, sent } = sweepWith({ roster: rosterOf('working') });
  nudge.sweepOnce(o);
  const s = idleCard().sessionName;
  const { o: o2, sent: sent2 } = sweepWith({ thread: () => ({ messages: [personRow(), agentRow(s), personRow()] }) });
  nudge.sweepOnce(o2);
  assert.equal(sent.length + sent2.length, 0);
});

test('#3226 tick: inert unless live execution is allowed, and the brake stops it', async () => {
  let delivered = 0;
  const deps = (allowed, env) => ({
    allowed: () => allowed, env, roster: () => rosterOf('idle'), book: new Map(), now: () => NOW,
    thread: () => ({ messages: [personRow()] }), deliver: () => { delivered++; return { state: DELIVERY.PLACED }; }, DELIVERY,
  });
  assert.equal(await nudge.makeTick(deps(false, {}))(), null);
  assert.equal(await nudge.makeTick(deps(true, { AGENT_WORKFORCE_FIRSTREPLY_NUDGE_OFF: '1' }))(), null);
  assert.equal(delivered, 0);
  assert.ok(await nudge.makeTick(deps(true, {}))());
  assert.equal(delivered, 1);
  assert.equal(nudge.nudgeEnabled(true, { AGENT_WORKFORCE_FIRSTREPLY_NUDGE_OFF: '0' }), true);
  // an unreadable roster skips the tick; a throwing roster never throws out
  assert.equal(await nudge.makeTick({ ...deps(true, {}), roster: () => null })(), null);
  assert.equal(await nudge.makeTick({ ...deps(true, {}), roster: () => { throw new Error('x'); } })(), null);
  // kosmos#9486: the board's reading is awaited; a rejected one is a skipped tick, never a throw
  assert.ok(await nudge.makeTick({ ...deps(true, {}), roster: async () => rosterOf('idle') })());
  assert.equal(await nudge.makeTick({ ...deps(true, {}), roster: async () => { throw new Error('x'); } })(), null);
});

test('kosmos#9486: a tick still waiting on the board\'s reading is not joined by the next', async () => {
  const waiting = [];
  const tick = nudge.makeTick({
    allowed: () => true, env: {}, book: new Map(), now: () => NOW, DELIVERY,
    roster: () => new Promise((r) => { waiting.push(r); }),
    thread: () => ({ messages: [] }), deliver: () => ({ state: DELIVERY.PLACED }),
  });
  const first = tick();
  try {
    /* A joined second tick would wait on a reading of its own; 50 ms says which it did, without hanging the file. */
    const second = await Promise.race([tick(), new Promise((r) => setTimeout(() => r('waited'), 50))]);
    assert.equal(second, null, 'a second tick joined the first');
    assert.equal(waiting.length, 1, 'the second tick asked for a reading of its own');
  } finally { for (const r of waiting.splice(0)) r(null); assert.equal(await first, null); }
  const third = tick();   // released: the next tick reads again
  assert.equal(waiting.length, 1);
  for (const r of waiting.splice(0)) r(null);
  assert.equal(await third, null);
});

/* ── integration: the REAL chat store, read by the sweep's own default reader ─────────────────
   No `thread` is injected below, so what is exercised is the production read path
   (directThread -> chat.readThread(chat.DIRECT, sessionName)). Rows are written with
   chat.appendMessage exactly as server.js writes them: the DM route stores the person's row with
   no `from` and the delivery verdict, keepAgentReply stores the agent's with from: sessionName. */

function freshStore(session) {
  fs.rmSync(chat.threadFile(chat.DIRECT, session), { force: true });
  fs.rmSync(messageLog.LOG, { force: true });
}
function personDm(session, at = HEARD) {
  const kept = chat.appendMessage(chat.DIRECT, session, { text: 'hello, are you there?', wire: null, at, delivery: { state: 'placed', at, because: null } });
  assert.equal(kept.recorded, true, 'the fixture did not record the person\'s DM: ' + (kept.because || ''));
}
function realSweep(roster) {
  const sent = [];
  const r = nudge.sweepOnce({
    roster, book: new Map(), now: NOW, DELIVERY,
    deliver: (session, text) => { sent.push({ session, text }); return { state: DELIVERY.PLACED }; },
  });
  return { sent, r };
}

test('#3226 real store: a person\'s unanswered first DM, a minute old, is nudged', () => {
  const roster = rosterOf('idle');
  const s = roster[0].sessionName;
  freshStore(s);
  personDm(s);
  // Why the message log could never have seen this: the person's DM is not in it. (#4340 deleted owesReply, which
  // read that log; the premise is checked on the log itself.)
  const logged = messageLog.record();
  // An unreadable log proves nothing about what is in it (Scorpion's NIT on #4365), so it must read first.
  assert.ok(logged.ok, 'premise: the message log could not be read, so this proves nothing');
  assert.ok(!logged.rows.some((r) => r.to === s), 'premise: a DM leaves the message log untouched');
  const { sent } = realSweep(roster);
  assert.equal(sent.length, 1, 'the card\'s own case was not nudged');
  assert.equal(sent[0].session, s);
});

test('#3226 real store CONTROL: once the agent has replied (keepAgentReply\'s write), no nudge', () => {
  const roster = rosterOf('idle');
  const s = roster[0].sessionName;
  freshStore(s);
  personDm(s, new Date(NOW - 10 * 60 * 1000).toISOString());
  const kept = chat.appendMessage(chat.DIRECT, s, { text: 'yes, here', at: new Date(NOW - 9 * 60 * 1000).toISOString(), from: s });
  assert.equal(kept.recorded, true);
  personDm(s); // the person's SECOND message, also unanswered: not first contact
  const { sent } = realSweep(roster);
  assert.equal(sent.length, 0, 'an agent that has answered its person was told it never had');
});

test('#3226 real store CONTROL: a colleague `kosmos msg` with an empty DIRECT thread does not nudge', () => {
  const roster = rosterOf('idle');
  const s = roster[0].sessionName;
  freshStore(s);
  fs.mkdirSync(path.dirname(messageLog.LOG), { recursive: true });
  fs.writeFileSync(messageLog.LOG, JSON.stringify({ kind: 'message', id: 'c1', from: 'leo', to: s, text: 'are you free?', at: HEARD }) + '\n');
  // Positive control: this row IS what the first build read as "owes its first reply" (through owesReply, deleted
  // by #4340): a colleague's message in the log, addressed to the agent, with nothing from the agent after it.
  const logged = messageLog.record();
  assert.ok(logged.ok && logged.rows.some((r) => r.id === 'c1' && r.kind === 'message' && r.to === s),
    'the fixture did not reach the message log');
  assert.ok(!logged.rows.some((r) => r.from === s), 'fixture: the agent has already written in the log');
  const { sent } = realSweep(roster);
  assert.equal(sent.length, 0, 'a colleague\'s message was read as the person\'s');
});

/* #4354: Kosmos's daily-limit notice is written in the agent's name. It must not count as the agent answering
   once it runs again, and while it is paused the sweep must leave it alone (its pane refuses the text, and each
   refused try spends the budget). Through the REAL store, the REAL profile read (no `paused` injected) and
   swarm.pausedFor, the sweep's own pause writer. */
test('#4354 real store: a first DM behind the daily-limit notice is left alone while paused and nudged once running', () => {
  const store = require('./store');
  const swarm = require('./swarm');
  const roster = rosterOf('idle');
  const s = roster[0].sessionName;
  freshStore(s);
  const pausedAt = NOW - 60 * 1000;
  try {
    store.writeProfile(s, swarm.birthProfile({ dailyTokenLimit: 1000 }));
    store.writeProfile(s, { swarm: swarm.pausedFor(swarm.settingsOf(store.readProfile(s)), 'limit', pausedAt) });
    assert.equal(swarm.pauseOf(store.readProfile(s)).paused, true, 'fixture: the swarm is not paused');
    personDm(s);
    const kept = chat.appendMessage(chat.DIRECT, s, { text: 'I paused myself at today\'s token limit', at: new Date(pausedAt).toISOString(), from: s, kosmos: true });
    assert.equal(kept.recorded, true);
    const paused = realSweep(roster);
    assert.equal(paused.sent.length, 0, 'a paused swarm was nudged (its pane refuses the text and the tries run out)');
    assert.equal(paused.r.results.length, 0, 'the sweep spent a try on a paused swarm');
    store.writeProfile(s, { swarm: { ...swarm.settingsOf(store.readProfile(s)), active: true, pausedBecause: null, pausedAt: null } });
    const running = realSweep(roster);
    assert.equal(running.sent.length, 1, 'running again and still unanswered, but the notice read as its first answer');
  } finally {
    fs.rmSync(path.join(require('./store').ROOT, require('./store').PROFILES_DIRNAME), { recursive: true, force: true });
  }
});

test('#4354 real store: a swarm the PERSON switched off (no notice) is left alone, and no try is spent on it', () => {
  const store = require('./store');
  const swarm = require('./swarm');
  const roster = rosterOf('idle');
  const s = roster[0].sessionName;
  freshStore(s);
  try {
    store.writeProfile(s, swarm.birthProfile({ dailyTokenLimit: 1000 }));
    store.writeProfile(s, { swarm: swarm.applyPatch(store.readProfile(s), { active: false }, NOW - 60 * 1000) });
    assert.equal(swarm.pauseOf(store.readProfile(s)).paused, true, 'fixture: the person\'s pause did not take');
    personDm(s);
    const book = new Map();
    const sent = [];
    nudge.sweepOnce({ roster, book, now: NOW, DELIVERY, deliver: (session) => { sent.push(session); return { state: DELIVERY.COULD_NOT }; } });
    assert.equal(sent.length, 0, 'a switched-off swarm was tried');
    assert.equal(book.get(s), undefined, 'a try was spent on a switched-off swarm, and three of them leave it never nudged');
    store.writeProfile(s, { swarm: swarm.applyPatch(store.readProfile(s), { active: true }, NOW) });
    assert.equal(realSweep(roster).sent.length, 1, 'CONTROL: switched back on, the same first message is nudged');
  } finally {
    fs.rmSync(path.join(require('./store').ROOT, require('./store').PROFILES_DIRNAME), { recursive: true, force: true });
  }
});

/* kosmos#5805 part 2: the report. An agent told to answer on another channel answered there, and this nudge then said
   nothing had reached the person. With the channel declared (kosmos reply-channel), the sweep's own default reader
   (replychannel.forAgent on the real profile; nothing injected) leaves it alone. */
test('kosmos#5805 real store: an agent that declared another reply channel is not nudged; the same case undeclared is', () => {
  const replychannel = require('./replychannel');
  const roster = rosterOf('idle');
  const s = roster[0].sessionName;
  try {
    // CONTROL: the card's own case, nothing declared: nudged.
    replychannel.set(s, '');
    freshStore(s);
    personDm(s);
    assert.equal(realSweep(roster).sent.length, 1, 'CONTROL: the undeclared case was not nudged, so the arm below proves nothing');
    // Declared: the same fixture, not nudged.
    replychannel.set(s, 'Discord');
    assert.equal(replychannel.forAgent(s), 'Discord', 'fixture: the declaration was not stored where the sweep reads it');
    freshStore(s);
    personDm(s);
    assert.equal(realSweep(roster).sent.length, 0, 'an agent that declared another channel was told nothing reached the person');
  } finally {
    try { replychannel.set(s, ''); } catch { /* best effort */ }
  }
});

test('kosmos#5805: an injected replyChannel is honoured, and a throwing one is no declaration', () => {
  const roster = rosterOf('idle');
  const s = roster[0].sessionName;
  const run = (replyChannel) => {
    const sent = [];
    nudge.sweepOnce({
      roster, book: new Map(), now: NOW, DELIVERY, replyChannel, paused: () => null,
      thread: () => ({ messages: [{ text: 'hi', at: HEARD, delivery: { state: 'placed' } }] }),
      deliver: (session, text) => { sent.push(session); return { state: DELIVERY.PLACED }; },
    });
    return sent.length;
  };
  assert.equal(run(() => null), 1, 'CONTROL: nothing declared, nudged');
  assert.equal(run(() => 'Slack'), 0, 'a declared channel was nudged');
  assert.equal(run(() => { throw new Error('unreadable'); }), 1, 'a profile that cannot be read silenced the nudge');
});

test('kosmos#5805: the reminder teaches the opt-out, by a verb both commands ship', () => {
  assert.match(nudge.NUDGE_TEXT, /Only if your instructions say to answer them somewhere else: answer there, then run kosmos reply-channel "<where>"/);
  assert.match(nudge.NUDGE_TEXT, /never run it just to quiet it/, 'the opt-out is taught without saying what it is not for');
  assert.ok(require('../tools/windows/kosmos-cli').VERBS.includes('reply-channel'), 'the reminder names a verb the Windows command lacks');
  const mac = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'install', 'kosmos'), 'utf8');
  assert.match(mac, /^ {2}reply-channel\) shift; cmd_reply_channel "\$@" ;;/m, 'the reminder names a verb the Mac command lacks');
});

test('kosmos#5805: a skip for a declared channel is logged once per channel, books no nudge, and --clear brings the nudge back', () => {
  const roster = rosterOf('idle');
  const s = roster[0].sessionName;
  const book = new Map();
  const logged = [];
  let channel = 'Discord';
  const sent = [];
  const sweep = () => nudge.sweepOnce({
    roster, book, now: NOW, DELIVERY, replyChannel: () => channel, paused: () => null, log: (r) => logged.push(r),
    thread: () => ({ messages: [{ text: 'hi', at: HEARD, delivery: { state: 'placed' } }] }),
    deliver: (session) => { sent.push(session); return { state: DELIVERY.PLACED }; },
  });
  sweep(); sweep();
  assert.equal(sent.length, 0, 'a declared agent was nudged');
  assert.deepEqual(logged.map((r) => r.act), ['declared'], 'the skip was not logged exactly once');
  assert.match(logged[0].because, /on Discord \(kosmos reply-channel\)/);
  channel = 'Slack';
  sweep();
  assert.equal(logged.length, 2, 'a new channel was not logged');
  channel = null;   // --clear
  sweep();
  assert.equal(sent.length, 1, 'clearing the channel did not bring the nudge back');
  assert.equal(logged[2].act, 'nudge');
});

test('kosmos#8864: the reminder for an unanswered line sent automatically does not say the person sent it', () => {
  const sent = [];
  const sweep = (row) => nudge.sweepOnce({ roster: rosterOf('idle'), book: new Map(), now: NOW, thread: () => ({ messages: [row] }),
    deliver: (sess, text) => { sent.push(text); return { state: DELIVERY.PLACED }; }, DELIVERY });
  assert.equal(nudge.firstContact({ messages: [{ ...personRow(), automatic: true }] }).automatic, true);
  sweep({ ...personRow(), automatic: true });
  assert.equal(sent.length, 1, 'no reminder for the automatic first line: ' + JSON.stringify(sent));
  assert.equal(sent[0], nudge.NUDGE_TEXT_AUTOMATIC);
  assert.doesNotMatch(sent[0], /the person you work for sent you a message/, 'the reminder says the person sent a line they did not type');
  assert.match(sent[0], /a line was sent to you automatically for the person you work for, and nothing has reached them yet/);
});

test('kosmos#8864 CONTROL: the person\'s own unanswered message still gets the reminder in its old words', () => {
  const sent = [];
  nudge.sweepOnce({ roster: rosterOf('idle'), book: new Map(), now: NOW, thread: () => ({ messages: [personRow()] }),
    deliver: (sess, text) => { sent.push(text); return { state: DELIVERY.PLACED }; }, DELIVERY });
  assert.deepEqual(sent, [nudge.NUDGE_TEXT], 'the person\'s own message lost the reminder or its words');
});

test('kosmos#9486: a reminder held because the agent was no longer idle at the send spends no try and says so', () => {
  const book = new Map();
  const out = nudge.sweepOnce({
    roster: rosterOf('idle'), book, now: NOW, thread: () => ({ messages: [personRow()] }), DELIVERY,
    deliver: () => ({ held: true, heldBy: 'busy' }),
  });
  const r = out.results.find((x) => x.act !== 'none' && x.act !== 'wait');
  assert.ok(r, JSON.stringify(out.results));
  assert.equal(r.act, 'busy-held', JSON.stringify(r));
  assert.match(r.because, /no longer idle at the send/);
  assert.doesNotMatch(r.because, /Google quota/);
  /* No try spent: the next sweep, delivering, sends it. */
  let sent = 0;
  nudge.sweepOnce({ roster: rosterOf('idle'), book, now: NOW + 1000, thread: () => ({ messages: [personRow()] }), DELIVERY,
    deliver: () => { sent += 1; return { state: DELIVERY.PLACED }; } });
  assert.equal(sent, 1, 'the held reminder spent its one try');
});

