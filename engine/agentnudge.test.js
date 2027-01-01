'use strict';
/* #4544: the Prompter's nudge to the AGENT. Real inputs throughout: board cards from
 * test-support/fleet + status.snapshot(), projects and tasks made by engine/projects + engine/tasks,
 * and toAsk produced by the real heartbeat.step. deliver is injected, so no real agent is typed into.
 * Every rule is tested with the arm that must fire AND the arm that must not.
 *
 *   node --test engine/agentnudge.test.js
 */

require('../test-support/tmpscope');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

// Sandbox every root BEFORE requiring status/fleet/projects (they resolve roots at require time).
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'agentnudge-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');

const test = require('node:test');
const assert = require('node:assert/strict');

const fleet = require('../test-support/fleet');
const status = require('./status');
const projects = require('./projects');
const tasks = require('./tasks');
const heartbeat = require('./heartbeat');
const nudge = require('./agentnudge');
const { DELIVERY } = require('./chat');
require('../test-support/data-root-sandbox').assertSandboxedDataRoot(SANDBOX, [require('./store').ROOT]);

test.after(() => { try { fleet.restore(); } catch { /* best effort */ } fs.rmSync(SANDBOX, { recursive: true, force: true }); });

const INTERVAL = 15 * 60 * 1000;
let seq = 0;

/* A board of agents (idle unless paneState says otherwise) and a fresh project they all belong to. */
function world(specs) {
  const board = fleet.install(specs.map((s) => fleet.agent(s.name, { state: s.paneState || 'idle' })));
  const key = {};
  for (const s of specs) {
    const card = board.agents.find((c) => c.sessionName === s.name) || board.agents.find((c) => (c.sessionName || '').startsWith(s.name));
    key[s.name] = card ? card.sessionName : s.name;
  }
  const p = projects.create({ name: 'Nudge Test ' + (++seq) });
  for (const s of specs) projects.addAgent(p.id, key[s.name], board.agents);
  const cards = status.snapshot().agents;
  return { cards, key, pid: p.id, restore: board.restore };
}

/* A task in the project with its one part on `who`. */
function taskOn(w, who, sentence) {
  const t = tasks.create(w.pid, { sentence, made: { via: 'screen' } });
  const r = tasks.assignPart(w.pid, t.number, 1, who, { via: 'screen' });
  assert.ok(r && r.ok, 'fixture: assignPart refused: ' + JSON.stringify(r));
  return t.number;
}

/* The Prompter's own record after enough ticks for a never-worked idle agent to open a stall. */
function stalled(cards) {
  let prev = new Map();
  let out;
  for (let i = 0; i < heartbeat.STARTUP_STALL_TICKS; i += 1) { out = heartbeat.step(prev, cards, true); prev = out.next; }
  return out;
}

/* One pass with a delivery spy. Past the interval by default, so a part given at fixture time is not fresh. */
function pass(w, o = {}) {
  const calls = [];
  const hb = o.hb || stalled(w.cards);
  const res = nudge.sweepOnce({
    toAsk: hb.toAsk, next: hb.next, roster: w.cards, projects: projects.readAll(),
    book: o.book || new Map(), sent: o.sent || [], now: o.now || (Date.now() + INTERVAL + 1000), intervalMs: INTERVAL,
    limit: o.limit || { on: false },
    deliver: (session, text) => { calls.push({ session, text }); return { state: o.state || DELIVERY.PLACED }; },
    DELIVERY,
  });
  return { calls, res, hb };
}

test('fixture control: the real Prompter opens a stall for an idle agent (toAsk names it)', () => {
  const w = world([{ name: 'fxidle' }]);
  try {
    assert.deepEqual(stalled(w.cards).toAsk.map((x) => x.session), [w.key.fxidle]);
    assert.ok(nudge.nudgeableCard(w.cards.find((c) => c.sessionName === w.key.fxidle)), 'fixture: the card does not read idle and ours');
  } finally { w.restore(); }
});

test('#5154-B: plan flags gaveUp only out of tries; the sweep fires `bound` for a given-up agent', () => {
  const w = world([{ name: 'gaveup' }]);
  try {
    taskOn(w, w.key.gaveup, 'write the notes');
    const hb = stalled(w.cards);
    const ask = hb.toAsk.find((x) => x.session === w.key.gaveup);
    assert.ok(ask, 'fixture: the agent is in toAsk');
    const card = w.cards.find((c) => c.sessionName === w.key.gaveup);
    const parts = nudge.openParts(w.key.gaveup, projects.readAll());
    const now = Date.now() + INTERVAL + 1000;
    // plan: gaveUp only on the out-of-tries branch.
    assert.equal(nudge.plan(card, parts, { nudgedAt: null, tries: nudge.MAX_TRIES }, now, INTERVAL, ask).gaveUp, true, 'out of tries -> gaveUp');
    assert.ok(!nudge.plan(card, parts, undefined, now, INTERVAL, ask).gaveUp, 'a fresh nudge is not a give-up');
    // sweep: a spent book entry fires `bound` for that session (the give-up would otherwise be invisible --
    // the sweep `continue`s past a non-'nudge' plan).
    const bound = [];
    nudge.sweepOnce({ toAsk: hb.toAsk, next: hb.next, roster: w.cards, projects: projects.readAll(),
      book: new Map([[w.key.gaveup, { nudgedAt: null, tries: nudge.MAX_TRIES }]]), sent: [], now, intervalMs: INTERVAL,
      limit: { on: false }, deliver: () => ({ state: DELIVERY.PLACED }), DELIVERY, bound: (s) => bound.push(s) });
    assert.ok(bound.includes(w.key.gaveup), 'bound fires for the given-up agent');
  } finally { w.restore(); }
});

test('an idle agent with an open task gets exactly one nudge naming it; one with nothing gets none', () => {
  const w = world([{ name: 'hastask' }, { name: 'notask' }]);
  try {
    const n = taskOn(w, w.key.hastask, 'write the release notes');
    const book = new Map();
    const first = pass(w, { book });
    assert.deepEqual(first.calls.map((c) => c.session), [w.key.hastask]);
    assert.deepEqual(first.res.results.map((r) => r.session + ':' + r.act), [w.key.hastask + ':nudge'], 'the agent with nothing must leave no result at all');
    assert.match(first.calls[0].text, new RegExp('task #' + n + ' "write the release notes"'));
    assert.match(first.calls[0].text, /on another agent, a deploy or a review, kosmos report blocked --on <what> --owner <who>/);
    // #5318: a person-blocker is offered needs_you, the only state Kosmos escalates.
    assert.match(first.calls[0].text, /on a person \(a decision, a meeting, an answer\), kosmos report needs_you '<your question>', which Kosmos follows up/,
      '#5318: the nudge offers needs_you for a person');
    // The same stall, the next interval (a real next Prompter step): no second nudge.
    const nextHb = heartbeat.step(first.hb.next, w.cards, true);
    assert.equal(nextHb.next.get(w.key.hastask).open, true, 'fixture: the Prompter must keep the stall open');
    const again = pass(w, { book, hb: nextHb });
    assert.equal(again.calls.length, 0, 'nudged twice in one stall');
  } finally { w.restore(); }
});

/* prompterTick with every dependency injected; returns what was written and delivered. */
function tickWith(w, o = {}) {
  const calls = [];
  const writes = [];
  const out = nudge.prompterTick({
    setting: o.setting || { on: true, intervalMinutes: 15 },
    roster: o.roster === undefined ? w.cards : o.roster,
    outcome: o.outcome || stalled(w.cards),
    readProjects: o.readProjects || (() => projects.readAll()),
    shouldWrite: require('./prompternudge').shouldWrite,
    write: (list) => { writes.push(list.map((x) => x.session)); },
    allowed: o.allowed || (() => true), env: o.env || {},
    readLimit: o.readLimit || (() => ({ on: false, perHour: 20 })), limitDefaults: { on: true, perHour: 20 },
    book: new Map(), sent: [], now: Date.now() + INTERVAL + 1000,
    deliver: (session) => { calls.push(session); return { state: DELIVERY.PLACED }; }, DELIVERY,
  });
  return { calls, writes, out };
}

test('prompterTick: the Prompter on, live execution allowed: the list shows the real stall and the agent is nudged', () => {
  const w = world([{ name: 'tkwork' }, { name: 'tkidle' }]);
  try {
    taskOn(w, w.key.tkwork, 'a task');
    const r = tickWith(w);
    assert.deepEqual(r.writes, [[w.key.tkwork]], 'the person\'s list must hold only the stall with open work');
    assert.deepEqual(r.calls, [w.key.tkwork]);
  } finally { w.restore(); }
});

test('prompterTick gates: nothing is typed when off, unreadable, before live execution, or under the brake', () => {
  const w = world([{ name: 'gate' }]);
  try {
    taskOn(w, w.key.gate, 'a task');
    const cases = {
      'Prompter off': { setting: { on: false, intervalMinutes: 15 } },
      'roster read failure': { roster: null },
      'live execution not allowed': { allowed: () => false },
      'live execution check throws': { allowed: () => { throw new Error('x'); } },
      'the brake': { env: { AGENT_WORKFORCE_AGENT_NUDGE_OFF: '1' } },
      'projects unreadable': { readProjects: () => { throw Object.assign(new Error('damaged'), { code: 'UNREADABLE' }); } },
    };
    for (const [label, o] of Object.entries(cases)) assert.deepEqual(tickWith(w, o).calls, [], label + ' typed into an agent');
    // The person's list on those paths: the roster failure writes nothing (keeps the last list), and
    // unreadable projects write the WHOLE list rather than hide a real stall.
    assert.deepEqual(tickWith(w, cases['roster read failure']).writes, []);
    assert.deepEqual(tickWith(w, cases['projects unreadable']).writes, [[w.key.gate]]);
    // Control: with none of those, the same world IS nudged, so each refusal above is the gate's doing.
    assert.deepEqual(tickWith(w).calls, [w.key.gate]);
  } finally { w.restore(); }
});

test('prompterTick: an unreadable Agent Communication setting keeps the cap on (the default)', () => {
  const w = world([{ name: 'lima' }, { name: 'limb' }]);
  try {
    for (const k of Object.values(w.key)) taskOn(w, k, 'a task');
    const capped = tickWith(w, { readLimit: () => { throw new Error('unreadable'); } });
    assert.equal(capped.calls.length, 2, 'fixture: the default cap is 20, so both go');
    const r = nudge.prompterTick({
      setting: { on: true, intervalMinutes: 15 }, roster: w.cards, outcome: stalled(w.cards),
      readProjects: () => projects.readAll(), shouldWrite: () => false, write: () => {}, allowed: () => true, env: {},
      readLimit: () => { throw new Error('unreadable'); }, limitDefaults: { on: true, perHour: 1 },
      book: new Map(), sent: [], now: Date.now() + INTERVAL + 1000, deliver: () => ({ state: DELIVERY.PLACED }), DELIVERY,
    });
    assert.equal(r.nudged.length, 1, 'a failed limit read must fall back to the default, which caps');
  } finally { w.restore(); }
});

test('a new stall after the agent worked again gets a new nudge (the episode ends on work)', () => {
  const w = world([{ name: 'backagain' }]);
  try {
    taskOn(w, w.key.backagain, 'a task');
    const book = new Map();
    const first = pass(w, { book });
    assert.equal(first.calls.length, 1);
    // It worked: the Prompter's record closes the episode, and the book lets it go.
    const worked = heartbeat.step(first.hb.next, w.cards.map((c) => c.sessionName === w.key.backagain ? { ...c, state: 'working', stateConfidence: 'high' } : c), true);
    nudge.sweepOnce({ toAsk: worked.toAsk, next: worked.next, roster: w.cards, projects: projects.readAll(), book, sent: [], now: Date.now() + INTERVAL + 1000, intervalMs: INTERVAL, limit: { on: false }, deliver: () => ({ state: DELIVERY.PLACED }), DELIVERY });
    assert.equal(book.has(w.key.backagain), false, 'the book kept a closed episode');
    // It stopped again (working -> idle is the Prompter's edge): not on that tick, which is the moment
    // it finished a turn, but at the next one.
    const stoppedAgain = heartbeat.step(worked.next, w.cards, true);
    assert.equal(stoppedAgain.toAsk.find((x) => x.session === w.key.backagain).from, 'working', 'fixture: this must be the edge');
    assert.equal(pass(w, { book, hb: stoppedAgain }).calls.length, 0, 'nudged on the tick it went idle');
    const nextTick = heartbeat.step(stoppedAgain.next, w.cards, true);
    assert.equal(pass(w, { book, hb: nextTick }).calls.length, 1, 'a fresh stall after work was not nudged an interval later');
  } finally { w.restore(); }
});

test('a part given within the last interval is not nudged; past the interval it is (control)', () => {
  const w = world([{ name: 'justgiven' }]);
  try {
    taskOn(w, w.key.justgiven, 'fresh work');
    assert.equal(pass(w, { now: Date.now() }).calls.length, 0, 'nudged an agent just given its work');
    assert.equal(pass(w).calls.length, 1, 'control: past the interval it must be nudged');
  } finally { w.restore(); }
});

test('a card that is not idle is never typed into (every other state the classifier gives)', () => {
  for (const paneState of ['needs_you', 'working', 'stopped', 'unknown', 'rate_limited', 'auth_failed', 'connection_lost']) {
    const w = world([{ name: 'st' + paneState.replace('_', ''), paneState }]);
    try {
      const k = Object.values(w.key)[0];
      assert.equal(w.cards.find((c) => c.sessionName === k).state, paneState, 'fixture: the card must read ' + paneState);
      taskOn(w, k, 'a task');
      // Force it into toAsk regardless of the Prompter, so the card rule alone is what refuses.
      // Forced as the Prompter reading it idle (from and to 'idle'), so the edge rule and the Prompter-reading
      // rule do not refuse it first and the card is what refuses.
      const hb = { toAsk: [{ session: k, from: 'idle', to: 'idle' }], next: new Map([[k, { open: true }]]) };
      assert.equal(pass(w, { hb }).calls.length, 0, paneState + ' card was typed into');
    } finally { w.restore(); }
  }
});

test('a delivery that reached nothing is retried, at most MAX_TRIES times per stall', () => {
  const w = world([{ name: 'refuses' }]);
  try {
    taskOn(w, w.key.refuses, 'a task');
    const book = new Map();
    const hb = stalled(w.cards);
    let total = 0;
    for (let i = 0; i < nudge.MAX_TRIES + 2; i += 1) total += pass(w, { book, hb, state: DELIVERY.COULD_NOT }).calls.length;
    assert.equal(total, nudge.MAX_TRIES);
  } finally { w.restore(); }
});

test('Agent Communication\'s limit caps nudges across the board in an hour; off, it does not', () => {
  const w = world([{ name: 'capa' }, { name: 'capb' }, { name: 'capc' }]);
  try {
    for (const k of Object.values(w.key)) taskOn(w, k, 'a task');
    const now = Date.now() + INTERVAL + 1000;
    assert.equal(pass(w, { now, limit: { on: true, perHour: 2 } }).calls.length, 2, 'the cap did not hold');
    assert.equal(pass(w, { now, limit: { on: false, perHour: 2 } }).calls.length, 3, 'control: off, all three are nudged');
    // A nudge an hour old no longer counts.
    // Exactly an hour old is out (the window is the last hour, not including its start).
    const sent = [now - nudge.HOUR_MS, now - nudge.HOUR_MS];
    assert.equal(pass(w, { now, sent, limit: { on: true, perHour: 2 } }).calls.length, 2, 'an hour-old nudge still counted');
  } finally { w.restore(); }
});

test('a task that is closed does not count as open work', () => {
  const w = world([{ name: 'closedwork' }]);
  try {
    const n = taskOn(w, w.key.closedwork, 'finished');
    const r = tasks.close(w.pid, n);
    assert.ok(r && r.ok !== false, 'fixture: close refused: ' + JSON.stringify(r));
    assert.equal(pass(w).calls.length, 0);
  } finally { w.restore(); }
});

test('control for the closed-task arm: the same task left open is nudged', () => {
  const w = world([{ name: 'openwork' }]);
  try {
    taskOn(w, w.key.openwork, 'not finished');
    assert.equal(pass(w).calls.length, 1);
  } finally { w.restore(); }
});

test('openParts agrees with the Assigner\'s hasOpenWork: open, closed, built, and another agent\'s part', () => {
  const assigner = require('./assigner');
  const w = world([{ name: 'agrmine' }, { name: 'agrother' }, { name: 'agrbuilt' }, { name: 'agrclosed' }, { name: 'agrnone' }]);
  try {
    taskOn(w, w.key.agrmine, 'mine');
    taskOn(w, w.key.agrother, 'theirs');
    const b = taskOn(w, w.key.agrbuilt, 'built');
    const c = taskOn(w, w.key.agrclosed, 'closed');
    assert.ok(tasks.close(w.pid, c), 'fixture: close refused');
    const mb = tasks.setBuilt(w.pid, b, { by: w.key.agrbuilt });
    assert.ok(mb && mb.ok !== false, 'fixture: setBuilt refused: ' + JSON.stringify(mb));
    const recs = projects.readAll();
    const seen = {};
    for (const k of Object.values(w.key)) {
      seen[k] = [nudge.openParts(k, recs).length > 0, assigner.hasOpenWork(k, recs)];
      assert.equal(seen[k][0], seen[k][1], 'openParts and hasOpenWork disagree for ' + k + ': ' + JSON.stringify(seen[k]));
    }
    // Controls: both answers occur, so agreement is not two functions that always say the same thing.
    assert.equal(seen[w.key.agrmine][0], true);
    assert.equal(seen[w.key.agrnone][0], false);
    assert.equal(seen[w.key.agrclosed][0], false);
    assert.equal(seen[w.key.agrbuilt][0], false, 'a task this agent marked built still counted');
  } finally { w.restore(); }
});

test('the person\'s check-in keeps only stalls holding an open task (realStalls); control: both arms occur', () => {
  const w = world([{ name: 'listtask' }, { name: 'listidle' }]);
  try {
    taskOn(w, w.key.listtask, 'a task');
    const hb = stalled(w.cards);
    assert.deepEqual(hb.toAsk.map((x) => x.session).sort(), [w.key.listidle, w.key.listtask].sort(), 'fixture: both agents must be in the Prompter\'s toAsk');
    const shown = nudge.realStalls(hb.toAsk, projects.readAll());
    assert.deepEqual(shown.map((x) => x.session), [w.key.listtask]);
    // Each entry keeps the shape prompternudge.write takes ({ session, from, to }).
    assert.deepEqual(Object.keys(shown[0]).sort(), ['from', 'session', 'to']);
  } finally { w.restore(); }
});

test('work created on the agent (a task made with who) within the interval is not nudged; control past it', () => {
  const w = world([{ name: 'madewith' }]);
  try {
    const t = tasks.create(w.pid, { sentence: 'made with an owner', who: w.key.madewith, made: { via: 'screen' } });
    assert.ok(t && t.number, 'fixture: create refused');
    assert.equal(nudge.openParts(w.key.madewith, projects.readAll())[0].givenAt != null, true, 'fixture: the part must carry a time it was given');
    assert.equal(pass(w, { now: Date.now() }).calls.length, 0, 'nudged an agent whose task was just created on it');
    assert.equal(pass(w).calls.length, 1, 'control: past the interval it is nudged');
  } finally { w.restore(); }
});

test('a task in a project where the agent is switched off is not nudged; control switched on', () => {
  const w = world([{ name: 'swoff' }]);
  try {
    taskOn(w, w.key.swoff, 'a task');
    assert.equal(pass(w).calls.length, 1, 'control: switched on, it is nudged');
    projects.setSwarmOn(w.pid, w.key.swoff, false);
    assert.equal(projects.isSwarmOff(projects.readAll().find((p) => p.id === w.pid), w.key.swoff), true, 'fixture: the switch did not take');
    assert.equal(pass(w).calls.length, 0, 'nudged about a project it is switched off in');
  } finally { w.restore(); }
});

test('the words are one safe line: control characters and quotes out, cut on a character boundary', () => {
  const text = nudge.nudgeText({ n: 7, project: 'Proj\u0007ect', sentence: 'line one\nline "two"\u0000' + '\u{1F600}'.repeat(200) });
  assert.doesNotMatch(text, /[\u0000-\u001f\u007f-\u009f]/, 'a control character reached the typed line');
  assert.equal((text.match(/"/g) || []).length, 2, 'only the two quotes around the sentence');
  assert.doesNotMatch(text, /[\uD800-\uDBFF](?![\uDC00-\uDFFF])/, 'a surrogate pair was split');
  assert.match(text, /^Kosmos here, from the Prompter: /);
});

test('#4771 review 2: the nudge names the pause verb with the project id, so a running agent learns it when it matters', () => {
  const text = nudge.nudgeText({ n: 3, projectId: 'kosmosgrowth', project: 'Kosmos Growth', sentence: 'grow' });
  assert.match(text, /Only if your person asked \(in the room or to you\) to pause this project: kosmos project pause kosmosgrowth \(the room is told you paused it\)$/);
  // #6683: the task's own hold verb, with this task's project id and number, before the project's.
  assert.match(text, /\. Only if your person asked to hold this task \(a plain hold, not waiting on them\): kosmos task hold kosmosgrowth 3 \(Kosmos then stops nudging you about it\)\. Only if your person asked \(in the room or to you\) to pause/);
  assert.equal((text.match(/"/g) || []).length, 2, 'the hint added a quote');
  // CONTROL: a part with no project id (an older caller) gets the old text, with no half-written hint.
  assert.doesNotMatch(nudge.nudgeText({ n: 3, project: 'Kosmos Growth', sentence: 'grow' }), /project pause|task hold/);
  // Review 3: an id the CLIs would not take as it is gets no hint, never a rewritten one.
  assert.doesNotMatch(nudge.nudgeText({ n: 3, projectId: 'bad id!', project: 'X', sentence: 'grow' }), /project pause|task hold/);
  assert.doesNotMatch(nudge.nudgeText({ n: 3, projectId: '..', project: 'X', sentence: 'grow' }), /project pause|task hold/);
});

test('the Prompter must read the agent as idle too: a card that says idle but a low-confidence reading (toAsk to unknown) is not nudged', () => {
  const w = world([{ name: 'lowconf' }]);
  try {
    taskOn(w, w.key.lowconf, 'a task');
    const k = w.key.lowconf;
    const next = new Map([[k, { open: true }]]);
    assert.equal(pass(w, { hb: { toAsk: [{ session: k, from: 'idle', to: 'unknown' }], next } }).calls.length, 0, 'typed into a pane the Prompter could not read');
    assert.equal(pass(w, { hb: { toAsk: [{ session: k, from: 'idle', to: 'idle' }], next } }).calls.length, 1, 'control: read as idle, it is nudged');
  } finally { w.restore(); }
});

test('server.js: the Prompter tick hands everything after heartbeat.step to prompterTick, and types nowhere else', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const i = src.indexOf('const heartbeatTick = () => {');
  const j = src.indexOf('const t = setTimeout(heartbeatTick', i);
  assert.ok(i > 0 && j > i, 'the Prompter tick was not found in server.js');
  // Comments out first: a comment that names a call is not a call.
  const body = src.slice(i, j).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
  assert.equal((body.match(/agentnudge\.prompterTick\(/g) || []).length, 1, 'the tick must call prompterTick once');
  assert.equal((body.match(/heartbeat\.step\(/g) || []).length, 1, 'fixture: the slice is the Prompter tick');
  // The one delivery is the one prompterTick is given; a second would type outside its gates.
  // #4588 PR B: the timer delivers through chat.deliverAutomatic, which is the same one delivery. This count cannot
  // tell the two apart; server.agyhold-4588.test.js pins that it is deliverAutomatic.
  assert.equal((body.match(/\bdeliver(?:Automatic)?\(/g) || []).length, 1, 'a delivery outside prompterTick');
  assert.equal((body.match(/prompternudge\.write\(/g) || []).length, 1, 'the person\'s list must be written only through prompterTick\'s write');
});

test('the card rule\'s other two conditions: a switched-off swarm and a card that is not ours are not typed into; control', () => {
  const w = world([{ name: 'cardrule' }]);
  try {
    const k = w.key.cardrule;
    taskOn(w, k, 'a task');
    const hb = { toAsk: [{ session: k, from: 'idle', to: 'idle' }], next: new Map([[k, { open: true }]]) };
    const card = w.cards.find((c) => c.sessionName === k);
    const withCard = (c) => ({ ...w, cards: w.cards.map((x) => (x.sessionName === k ? c : x)) });
    assert.equal(pass(withCard({ ...card, swarm: { active: false } }), { hb }).calls.length, 0, 'typed into a switched-off swarm');
    assert.equal(pass(withCard({ ...card, isNamedOurs: false }), { hb }).calls.length, 0, 'typed into a card that is not ours');
    assert.equal(pass(w, { hb }).calls.length, 1, 'control: the real card is nudged');
  } finally { w.restore(); }
});

test('sweepOnce on an unreadable roster types nothing and says why', () => {
  let typed = 0;
  const r = nudge.sweepOnce({ toAsk: [{ session: 'x', from: 'idle', to: 'idle' }], next: new Map(), roster: null, projects: [], deliver: () => { typed += 1; return { state: DELIVERY.PLACED }; }, DELIVERY });
  assert.equal(typed, 0);
  assert.equal(r.skipped, 'roster unreadable');
});

test('prompterTick reads the projects only when there is a stall to filter or nudge', () => {
  let reads = 0;
  const out = nudge.prompterTick({
    setting: { on: true, intervalMinutes: 15 }, roster: [], outcome: { toAsk: [], next: new Map() },
    readProjects: () => { reads += 1; return []; }, shouldWrite: () => true, write: () => {}, allowed: () => true, env: {},
    readLimit: () => ({ on: false }), limitDefaults: { on: true, perHour: 20 }, book: new Map(), sent: [], deliver: () => ({}), DELIVERY,
  });
  assert.equal(reads, 0);
  assert.deepEqual(out.written, [], 'the empty list is still written, which clears the panel');
});

test('the person\'s list keeps a signed-out or disconnected agent with no task (no other path to the person); control: an idle one with no task is dropped', () => {
  const toAsk = [
    { session: 'a-signedout', from: 'working', to: 'auth_failed' },
    { session: 'a-lost', from: 'working', to: 'connection_lost' },
    { session: 'a-quiet', from: 'working', to: 'idle' },
    { session: 'a-stopped', from: 'working', to: 'stopped' },
  ];
  assert.deepEqual(nudge.realStalls(toAsk, []).map((x) => x.session), ['a-signedout', 'a-lost']);
});

test('a stall that closed while the nudge was off still frees its agent, so the next stall is nudged', () => {
  const w = world([{ name: 'gatedgap' }]);
  try {
    const k = w.key.gatedgap;
    taskOn(w, k, 'a task');
    const book = new Map([[k, { nudgedAt: 1, tries: 1 }]]);
    const base = {
      setting: { on: true, intervalMinutes: 15 }, roster: w.cards, readProjects: () => projects.readAll(),
      shouldWrite: () => false, write: () => {}, env: {}, readLimit: () => ({ on: false }), limitDefaults: { on: true, perHour: 20 },
      book, sent: [], now: Date.now() + INTERVAL + 1000, deliver: () => ({ state: DELIVERY.PLACED }), DELIVERY,
    };
    // The nudge is off (live execution not allowed) on the tick the old stall closes.
    nudge.prompterTick({ ...base, allowed: () => false, outcome: { toAsk: [], next: new Map([[k, { open: false }]]) } });
    assert.equal(book.has(k), false, 'the closed stall kept its entry while the nudge was off');
  } finally { w.restore(); }
});

test('a delivery that may have reached the pane (UNCONFIRMED) is never typed again in the same stall', () => {
  const w = world([{ name: 'unconf' }]);
  try {
    taskOn(w, w.key.unconf, 'a task');
    const book = new Map();
    const hb = stalled(w.cards);
    let total = 0;
    for (let i = 0; i < nudge.MAX_TRIES + 2; i += 1) total += pass(w, { book, hb, state: DELIVERY.UNCONFIRMED }).calls.length;
    assert.equal(total, 1, 'an UNCONFIRMED nudge was typed again');
  } finally { w.restore(); }
});

test('a delivery that throws is retried like COULD_NOT, capped at MAX_TRIES, and the pass goes on to the next agent', () => {
  const w = world([{ name: 'throwsa' }, { name: 'throwsb' }]);
  try {
    for (const k of Object.values(w.key)) taskOn(w, k, 'a task');
    const book = new Map();
    const hb = stalled(w.cards);
    const tries = { [w.key.throwsa]: 0, [w.key.throwsb]: 0 };
    for (let i = 0; i < nudge.MAX_TRIES + 2; i += 1) {
      nudge.sweepOnce({
        toAsk: hb.toAsk, next: hb.next, roster: w.cards, projects: projects.readAll(), book, sent: [],
        now: Date.now() + INTERVAL + 1000, intervalMs: INTERVAL, limit: { on: false },
        deliver: (session) => { tries[session] += 1; if (session === w.key.throwsa) throw new Error('pane gone'); return { state: DELIVERY.PLACED }; },
        DELIVERY,
      });
    }
    assert.equal(tries[w.key.throwsa], nudge.MAX_TRIES, 'a throwing delivery was not capped at MAX_TRIES');
    assert.equal(tries[w.key.throwsb], 1, 'the other agent was not nudged exactly once despite the throw');
  } finally { w.restore(); }
});

test('back off when the agent reports it is waiting (blocked): not nudged while blocked, nudged at its next idle stall', () => {
  const w = world([{ name: 'waiting' }]);
  try {
    const k = w.key.waiting;
    taskOn(w, k, 'a task');
    const book = new Map();
    const first = pass(w, { book });
    assert.equal(first.calls.length, 1, 'fixture: the first stall is nudged');
    // It reports blocked: the Prompter closes the stall, so it is not asked and the book lets it go.
    const blockedCards = w.cards.map((c) => (c.sessionName === k ? { ...c, state: 'blocked' } : c));
    const blocked = heartbeat.step(first.hb.next, blockedCards, true);
    assert.equal(blocked.toAsk.some((x) => x.session === k), false, 'fixture: the Prompter must not ask about a blocked agent');
    assert.equal(pass({ ...w, cards: blockedCards }, { book, hb: blocked }).calls.length, 0, 'nudged while blocked');
    assert.equal(book.has(k), false, 'the book kept the stall the agent closed by reporting blocked');
    // Back to idle: a new stall opens after the Prompter's persistent-stall wait, and it is nudged once.
    let hb = blocked;
    for (let i = 0; i < heartbeat.STARTUP_STALL_TICKS; i += 1) hb = heartbeat.step(hb.next, w.cards, true);
    assert.equal(pass(w, { book, hb }).calls.length, 1, 'the next idle stall after blocked was not nudged');
  } finally { w.restore(); }
});

/* #4787 (10-08 feedback: an hourly check lost results and needed a manual rerun): a DUE repeating task's nudge names the
   run that is due and how to record it; a plain task's line is unchanged, and one between runs is not nudged at all. */
test('#4787: a due repeating task is nudged with its due run and the record verb; CONTROLS: plain task, and between runs', () => {
  const now = Date.now();
  const hourAgo = new Date(now - 2 * 3600 * 1000).toISOString();
  const proj = (t) => [{ id: 'rp4787', name: 'Repeats', agents: ['ag'], tasks: [t] }];
  const due = nudge.openParts('ag', proj({ number: 3, sentence: 'Hourly check', who: 'ag', repeat: { every: 'hour', minute: 0 }, repeatSetAt: hourAgo, createdAt: hourAgo }));
  assert.equal(due.length, 1, 'fixture: the due repeating task is not open work');
  assert.ok(typeof due[0].dueWords === 'string' && due[0].dueWords, 'the due run is not named: ' + JSON.stringify(due[0]));
  const text = nudge.nudgeText(due[0]);
  const tr = require('./taskrepeat');
  const t3 = proj({ number: 3, sentence: 'Hourly check', who: 'ag', repeat: { every: 'hour', minute: 0 }, repeatSetAt: hourAgo, createdAt: hourAgo })[0].tasks[0];
  // kosmos#10939: the run named is the latest MISSED one (taskrepeat.missedRuns' lastAt, as repeatdue names), not a slot still in its grace.
  const latest = tr.missedRuns(t3).lastAt;
  assert.equal(due[0].dueWords, tr.whenWords(latest), 'the line does not name the latest due run');
  // kosmos#5920: the hourly task above may be checked in the last quarter of an hour, when its deadline has passed and none
  // is named, so it only pins that a passed deadline is never named (when the clock says so).
  if (tr.recordBy(t3.repeat, tr.missedRuns(t3).lastAt) === null) {
    assert.equal('byWords' in due[0], false, 'a deadline already past is named');
    assert.match(text, /has not been reported: run it now, then record it with kosmos task ran rp4787 3 \(add --unchanged if it found nothing new\)\./);
  }
  // Review 3: a daily job whose slot passed twenty minutes ago ALWAYS has its deadline ahead (tomorrow's slot less the
  // 2-hour early window, kosmos#7413 and #12130), worked out here without recordBy, so the wiring and recordBy are both pinned on
  // every run. (kosmos#10939: twenty, not two, so the slot is past its 15-minute miss grace and the run is owed.)
  const back = new Date(now - 20 * 60000);
  const hhmm = String(back.getHours()).padStart(2, '0') + ':' + String(back.getMinutes()).padStart(2, '0');
  // Set hours before its slot, so a slot in the repeated fall-back hour (read as the first of the two) is still after it.
  const daily = { number: 9, sentence: 'Daily check', who: 'ag', repeat: { every: 'day', at: hhmm }, repeatSetAt: new Date(now - 3 * 3600000).toISOString(), createdAt: new Date(now - 10 * 60000).toISOString() };
  const d = nudge.openParts('ag', proj(daily))[0];
  const slotD = new Date(back.getFullYear(), back.getMonth(), back.getDate(), back.getHours(), back.getMinutes()).getTime();
  const tomorrow = tr.nextAfter(daily.repeat, slotD);
  assert.equal(d.byWords, tr.whenWords(Math.floor((tomorrow - 120 * 60000) / 60000) * 60000), 'the daily deadline is not tomorrow\'s slot less 2 hours: ' + JSON.stringify(d));
  assert.match(nudge.nudgeText(d), /has not been reported: run it now \(record it before [^,]+, ahead of the next one; if it is still going then, stop it, record it as it stands with what stopped it, and start the next\), then record it with kosmos task ran rp4787 9 \(add --unchanged if it found nothing new\)\./);
  // CONTROL: a part with no deadline named says nothing about one, and one with a deadline says it.
  assert.doesNotMatch(nudge.nudgeText({ ...due[0], byWords: undefined }), /record it before/);
  assert.match(nudge.nudgeText({ ...due[0], byWords: 'today at 9:44am' }), /\(record it before today at 9:44am, ahead of the next one;/);
  // Review 1: after a long gap, the LATEST due run, with "and earlier ones" (the reviewer's line names the latest too).
  const longAgo = new Date(now - 72 * 3600 * 1000).toISOString();
  const gap = { number: 6, sentence: 'Long gap', who: 'ag', repeat: { every: 'hour', minute: 0 }, repeatSetAt: longAgo, createdAt: longAgo, lastRunAt: longAgo };
  const g = nudge.openParts('ag', proj(gap), now)[0];
  assert.equal(g.dueWords, tr.whenWords(tr.missedRuns(gap, now).lastAt, now), 'after a gap the line names an old run, not the latest missed one');
  assert.notEqual(g.dueWords, tr.whenWords(tr.dueSlot(gap)), 'CONTROL: the oldest unrun slot reads differently');
  assert.match(nudge.nudgeText(g), /\), and earlier ones, has not been reported/);
  // Review 2: exactly one slot outstanding (the previous day's run was reported): no "and earlier ones". kosmos#10939: a
  // daily slot twenty minutes ago, so it is past its miss grace at any minute of the hour (an hourly slot is not, in the
  // first quarter of each hour).
  const one = { number: 8, sentence: 'One due', who: 'ag', repeat: { every: 'day', at: hhmm }, repeatSetAt: longAgo, createdAt: longAgo,
    // Yesterday's slot by the calendar, not 24 hours back (a spring-forward day is 23 hours long).
    lastRunAt: new Date(new Date(back.getFullYear(), back.getMonth(), back.getDate() - 1, back.getHours(), back.getMinutes()).getTime() + 60 * 1000).toISOString() };
  const o = nudge.openParts('ag', proj(one))[0];
  assert.ok(o && o.dueWords, 'fixture: the daily slot twenty minutes ago is due');
  assert.equal(o.dueEarlier, undefined, 'one outstanding run was called several');
  assert.doesNotMatch(nudge.nudgeText(o), /earlier ones/, 'one outstanding run said "and earlier ones"');
  // Review 1: no usable project id: placeholders, never a command missing its arguments.
  assert.match(nudge.nudgeText(Object.assign({}, due[0], { projectId: '..' })), /kosmos task ran <project-id> <task-number> \(add --unchanged/);
  // Review 1: a repeating task with no slot to name (a run stamped in the future) is open work with the plain line.
  const skew = nudge.openParts('ag', proj({ number: 7, sentence: 'Skewed', who: 'ag', repeat: { every: 'hour', minute: 0 }, repeatSetAt: hourAgo, lastRunAt: new Date(now + 3600 * 1000).toISOString() }));
  assert.equal(skew.length, 1, 'fixture: a future-stamped run is open work');
  assert.doesNotMatch(nudge.nudgeText(skew[0]), /scheduled run/, 'a run with no slot to name was given one');
  const plain = nudge.nudgeText(nudge.openParts('ag', proj({ number: 4, sentence: 'Plain', who: 'ag' }))[0]);
  assert.doesNotMatch(plain, /scheduled run/, 'CONTROL: a plain task\'s line changed');
  assert.match(plain, /in Repeats\. Pick it up/, 'CONTROL: the plain line lost its shape');
  const justRan = nudge.openParts('ag', proj({ number: 5, sentence: 'Just ran', who: 'ag', repeat: { every: 'day', at: '09:00' }, repeatSetAt: hourAgo, lastRunAt: new Date(now - 60 * 1000).toISOString() }));
  assert.equal(justRan.length, 0, 'CONTROL: a repeating task between runs is not open work');
});

/* kosmos#10939 (12-12 feedback: an agent was nudged that its scheduled run "has not been reported" about a minute before
   its own timer for the run was due): a due slot still inside its miss grace is not yet open work, by the rule repeatdue
   and the missed count use (taskrepeat.missedRuns), so the three never disagree about one run. */
test('#10939: a repeating task is not nudged inside its miss grace; it is once the grace has passed', (tc) => {
  const tr = require('./taskrepeat');
  const proj = (t) => [{ id: 'rp10939', name: 'Repeats', agents: ['ag'], tasks: [t] }];
  const now = Date.now();
  const daily = (minsAgo) => {
    const back = new Date(now - minsAgo * 60000);
    const hhmm = String(back.getHours()).padStart(2, '0') + ':' + String(back.getMinutes()).padStart(2, '0');
    return { number: 2, sentence: 'Daily check', who: 'ag', repeat: { every: 'day', at: hhmm },
      repeatSetAt: new Date(now - 3 * 3600000).toISOString(), createdAt: new Date(now - 3 * 3600000).toISOString() };
  };
  const early = daily(1);
  // In the repeated hour on fall-back day "a minute ago" as a wall time can read as the FIRST of the two, an hour back
  // (the #4787 fixture above names the same trap): there the fixture is not what it says, so that hour is skipped.
  const s0 = tr.dueSlot(early, now);
  if (s0 === null || Math.abs(now - 60000 - s0) > 90000) { tc.skip('the repeated fall-back hour: "a minute ago" reads as the first of the two'); return; }
  assert.equal(tr.waitingForNextRun(early, now), false, 'fixture: a minute after its slot the task is not between runs');
  assert.equal(tr.missedRuns(early, now), null, 'fixture: a minute after its slot the run is inside its miss grace');
  assert.equal(nudge.openParts('ag', proj(early), now).length, 0, 'a run a minute past its slot was nudged as not reported');
  // The Assigner still counts it as open work from the slot (the comment above openParts says so; this pins it).
  assert.equal(require('./assigner').hasOpenWork('ag', [{ id: 'rp10939', archived: false, tasks: [early] }]), true,
    'the Assigner stopped counting a due run in its grace as open work (update the comment above openParts)');
  const late = daily(20);
  assert.ok(tr.missedRuns(late, now), 'fixture: twenty minutes after its slot the run is missed');
  const parts = nudge.openParts('ag', proj(late), now);
  assert.equal(parts.length, 1, 'CONTROL: a run past its miss grace is not nudged');
  assert.match(nudge.nudgeText(parts[0]), /has not been reported: run it now/, 'CONTROL: the nudge lost its due-run line');
  // The Prompter-off line (repeatdue) agrees on both: nothing owed inside the grace, owed after it.
  const repeatdue = require('./repeatdue');
  assert.equal(repeatdue.owed(proj(early), now, []).length, 0, 'repeatdue owes a run inside its grace');
  assert.equal(repeatdue.owed(proj(late), now, []).length, 1, 'CONTROL: repeatdue does not owe a run past its grace');
});

/* kosmos#10939 review 2: the run NAMED is the latest missed one, not a later slot still in its grace, and "and earlier
   ones" counts missed runs only, as repeatdue names them. A fixed clock: an hourly job last run at 21:05Z, read at 23:05Z,
   has 22:00Z missed and 23:00Z five minutes old. */
test('#10939: the nudge names the latest missed run, not one still in its grace; repeatdue names the same', (tc) => {
  const tr = require('./taskrepeat');
  const repeatdue = require('./repeatdue');
  const now = Date.parse('2026-12-12T23:05:00Z');
  // The hourly slots fall on :00Z only where this zone is a whole number of hours off UTC.
  if (new Date(now).getMinutes() !== 5) { tc.skip('this time zone is not a whole number of hours off UTC'); return; }
  const proj = (t) => [{ id: 'rp10939b', name: 'Repeats', agents: ['ag'], tasks: [t] }];
  const t = { number: 4, sentence: 'Hourly check', who: 'ag', repeat: { every: 'hour', minute: 0 },
    repeatSetAt: '2026-12-12T18:00:00Z', createdAt: '2026-12-12T18:00:00Z', lastRunAt: '2026-12-12T21:05:00Z' };
  const m = tr.missedRuns(t, now);
  assert.ok(m && m.count === 1 && m.lastAt === Date.parse('2026-12-12T22:00:00Z'), 'fixture: one missed run, at 22:00Z: ' + JSON.stringify(m));
  assert.equal(tr.latestAtOrBefore(t.repeat, tr.dueSlot(t, now), now), Date.parse('2026-12-12T23:00:00Z'), 'fixture: the latest slot is 23:00Z, in its grace');
  const parts = nudge.openParts('ag', proj(t), now);
  assert.equal(parts.length, 1, 'fixture: the missed run is not nudged');
  assert.equal(parts[0].dueWords, tr.whenWords(m.lastAt, now), 'the nudge named a run still inside its grace');
  assert.equal(parts[0].dueEarlier, undefined, 'one missed run was called several ("and earlier ones")');
  const o = repeatdue.owed(proj(t), now, []);
  assert.equal(o.length, 1, 'CONTROL: repeatdue does not owe the missed run');
  assert.equal(parts[0].dueWords, o[0].words, 'the nudge and repeatdue name different runs');
  assert.equal(o[0].earlier, false, 'CONTROL: repeatdue calls one missed run several');
  // Round 4: a run reported ten minutes early answers its slot. Five minutes after that slot the task is not between
  // runs, but nothing is missed, so it is not nudged; and since kosmos#10944 the Assigner agrees it holds no work
  // (taskrepeat.holdsNoWorkNow; the comment above openParts names this case).
  const early = { ...t, lastRunAt: '2026-12-12T22:50:00Z' };
  assert.equal(tr.waitingForNextRun(early, now), false, 'fixture: a run ten minutes early leaves the task not between runs');
  assert.equal(tr.missedRuns(early, now), null, 'fixture: a run ten minutes early answers its slot');
  assert.equal(nudge.openParts('ag', proj(early), now).length, 0, 'a slot answered by an early run was nudged');
  // hasOpenWork is asked at this test's clock (review 6). It takes one now (kosmos#10944), but the pin also keeps
  // anything it calls without one on that clock.
  tc.mock.timers.enable({ apis: ['Date'], now });
  try {
    assert.equal(require('./assigner').hasOpenWork('ag', [{ id: 'rp10939b', archived: false, tasks: [early] }]), false,
      'kosmos#10944: the Assigner counts an early-answered slot as open work again (update the comment above openParts)');
    assert.equal(require('./assigner').hasOpenWork('ag', [{ id: 'rp10939b', archived: false, tasks: [t] }]), true,
      'CONTROL: the Assigner stopped counting a missed run as open work');
  } finally {
    tc.mock.timers.reset();
  }
});

/* #6421 (10-17 feedback): a delivered parent whose subtasks were built, not closed, was nudged with no reason. */
// kosmos#11671: a built child is marked by someone-else, so the parent's line says "built by someone-else" and, with no
// mark on the parent, that a mark on a subtask is not this agent's part.
function childOf(w, parent, sentence, built) {
  const c = tasks.create(w.pid, { sentence, parent, made: { via: 'screen' } });
  assert.ok(c && c.number, 'fixture: child refused: ' + JSON.stringify(c));
  if (built) {
    const r = tasks.setBuilt(w.pid, c.number, { by: 'someone-else' });
    assert.ok(r && r.ok, 'fixture: setBuilt refused: ' + JSON.stringify(r));
  }
  return c.number;
}

test('#6421: a parent whose subtasks are all built says they wait for the person and names marking it built', () => {
  const w = world([{ name: 'parentall' }]);
  try {
    const n = taskOn(w, w.key.parentall, 'ship the release');
    childOf(w, n, 'write the notes', true);
    childOf(w, n, 'cut the build', true);
    const { calls } = pass(w);
    assert.equal(calls.length, 1);
    assert.match(calls[0].text, /Every subtask under it is closed or built \(2 are built by someone-else, waiting for the person to check and close them\)/, calls[0].text);
    assert.ok(calls[0].text.includes('(kosmos task built ' + w.pid + ' ' + n + ').'), 'no checks, so no note asked for: ' + calls[0].text);
  } finally { w.restore(); }
});

test('#6421: a parent with some subtasks built and some not says how many of each', () => {
  const w = world([{ name: 'parentsome' }]);
  try {
    const n = taskOn(w, w.key.parentsome, 'ship the other release');
    childOf(w, n, 'write the notes', true);
    childOf(w, n, 'cut the build', false);
    const { calls } = pass(w);
    assert.equal(calls.length, 1);
    assert.match(calls[0].text, /1 of its 2 subtasks is built by someone-else, waiting for the person; 1 is not finished\. A mark on a subtask covers that subtask only, so your own part of this task is still open\./, calls[0].text);
    assert.ok(!calls[0].text.includes('kosmos task built'), 'named marking built while a subtask is unfinished: ' + calls[0].text);
  } finally { w.restore(); }
});

test('#6421 control: a parent with no built subtask says nothing about subtasks', () => {
  const w = world([{ name: 'parentnone' }]);
  try {
    const n = taskOn(w, w.key.parentnone, 'ship a third release');
    childOf(w, n, 'write the notes', false);
    const { calls } = pass(w);
    assert.equal(calls.length, 1, 'CONTROL: the parent is still nudged');
    assert.ok(!/subtask/.test(calls[0].text), calls[0].text);
  } finally { w.restore(); }
});

test('#6421: one built subtask and one closed reads as every subtask closed or built, with "it" for one', () => {
  const w = world([{ name: 'parentone' }]);
  try {
    const n = taskOn(w, w.key.parentone, 'ship a fourth release');
    childOf(w, n, 'write the notes', true);
    const c = childOf(w, n, 'cut the build', false);
    const closed = tasks.close(w.pid, c);
    assert.ok(closed && closed.closedAt, 'fixture: close refused: ' + JSON.stringify(closed));   // close returns the task
    const { calls } = pass(w);
    assert.match(calls[0].text, /closed or built \(1 is built by someone-else, waiting for the person to check and close it\), so when your own part/, calls[0].text);
  } finally { w.restore(); }
});

test('#6421: another open part on the parent means it is not this agent\'s to mark built', () => {
  const w = world([{ name: 'parentshared' }, { name: 'parentpeer' }]);
  try {
    const n = taskOn(w, w.key.parentshared, 'ship a shared release');
    const r = tasks.addPart(w.pid, n, { sentence: 'the peer half', who: w.key.parentpeer });
    assert.ok(r && r.ok !== false, 'fixture: addPart refused: ' + JSON.stringify(r));
    childOf(w, n, 'write the notes', true);
    const mine = pass(w).calls.find((c) => c.session === w.key.parentshared);
    assert.ok(mine, 'fixture: the agent was not nudged');
    assert.match(mine.text, /another part of it \(someone else's, or nobody's\) is still open, so it is not yours alone to mark built\./, mine.text);
    assert.ok(!mine.text.includes('kosmos task built'), 'told to mark a shared task built: ' + mine.text);
  } finally { w.restore(); }
});

test('#6421: a repeating parent is never told to mark itself built; CONTROL: the same parent not repeating is', () => {
  const hourAgo = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
  const child = { number: 4, sentence: 'gather the numbers', parent: 3, builtAt: hourAgo, builtBy: 'zed', builtWho: ['zed'], createdAt: hourAgo };
  const proj = (t) => [{ id: 'rp6421', name: 'Repeats', agents: ['ag'], tasks: [t, child] }];
  const parent = { number: 3, sentence: 'A weekly report', who: 'ag', createdAt: hourAgo };
  const due = nudge.openParts('ag', proj({ ...parent, repeat: { every: 'hour', minute: 0 }, repeatSetAt: hourAgo }));
  assert.equal(due.length, 1, 'fixture: the due repeating task is not open work');
  assert.equal(due[0].subs, undefined, 'a repeating parent carried subtask counts');
  assert.ok(!nudge.nudgeText(due[0]).includes('kosmos task built'), nudge.nudgeText(due[0]));
  const plain = nudge.openParts('ag', proj(parent));
  assert.ok(plain[0].subs && plain[0].subs.built === 1, 'CONTROL: the plain parent carries its built subtask');
  assert.ok(nudge.nudgeText(plain[0]).includes('kosmos task built'), 'CONTROL: ' + nudge.nudgeText(plain[0]));
});

test('#6421: plural counts, a held built subtask is said as on hold (kosmos#8140), and an unassigned open part is another part', () => {
  const w = world([{ name: 'parentmany' }]);
  try {
    const n = taskOn(w, w.key.parentmany, 'ship a fifth release');
    childOf(w, n, 'write the notes', true);
    childOf(w, n, 'write the readme', true);
    childOf(w, n, 'cut the build', false);
    const held = childOf(w, n, 'sign the build', true);
    tasks.setOnHold(w.pid, held, true);
    assert.ok(tasks.isOnHold(tasks.byNumber(projects.readAll().find((x) => x.id === w.pid), held)), 'fixture: the subtask is not held');
    const { calls } = pass(w);
    // kosmos#8140: the held one is said apart; an agent is never told to finish what is on hold.
    assert.match(calls[0].text, /2 of its 4 subtasks are built by someone-else, waiting for the person; 1 is not finished, 1 is on hold\. A mark on a subtask covers that subtask only, so your own part of this task is still open\./, calls[0].text);
    const w2 = world([{ name: 'parentspare' }]);
    try {
      const m = taskOn(w2, w2.key.parentspare, 'ship a sixth release');
      const r = tasks.addPart(w2.pid, m, { sentence: 'nobody holds this half' });
      assert.ok(r && r.ok !== false, 'fixture: addPart refused: ' + JSON.stringify(r));
      childOf(w2, m, 'write the notes', true);
      const t2 = pass(w2).calls[0].text;
      assert.match(t2, /another part of it \(someone else's, or nobody's\) is still open/, t2);
    } finally { w2.restore(); }
  } finally { w.restore(); }
});

/* kosmos#8140: built and held only, nothing else open: the held one is said, and the agent is NOT told every subtask is
   closed or built (that arm ends in "mark it built"). */
test('kosmos#8140: built plus held subtasks, nothing else open: "N is on hold", never "Every subtask"', () => {
  const w = world([{ name: 'parentheld' }]);
  try {
    const n = taskOn(w, w.key.parentheld, 'ship a seventh release');
    childOf(w, n, 'write the notes', true);
    const held = childOf(w, n, 'sign the build', false);
    tasks.setOnHold(w.pid, held, true);
    const t = pass(w).calls[0].text;
    assert.match(t, /1 of its 2 subtasks is built by someone-else, waiting for the person; 1 is on hold\. A mark on a subtask covers that subtask only, so your own part of this task is still open\./, t);
    assert.doesNotMatch(t, /Every subtask under it/, t);
  } finally { w.restore(); }
});

/* kosmos#8140 follow-up: no subtask built, some held: the held ones are still said (before, the line said nothing about
   subtasks, so an agent could take up pieces nobody was given). */
test('kosmos#8140 follow-up: held subtasks with none built are said, with what is left, and never "mark it built"', () => {
  const w = world([{ name: 'parentallheld' }]);
  try {
    const n = taskOn(w, w.key.parentallheld, 'ship a held release');
    const a = childOf(w, n, 'sign the build', false);
    const b = childOf(w, n, 'notarize the build', false);
    tasks.setOnHold(w.pid, a, true);
    tasks.setOnHold(w.pid, b, true);
    let t = pass(w).calls[0].text;
    assert.match(t, / 2 of its 2 subtasks are on hold\./, t);
    assert.doesNotMatch(t, /not finished|built|Every subtask/, t);
  } finally { w.restore(); }
  // One held, one not finished: both said, in that order.
  const w2 = world([{ name: 'parentsomeheld' }]);
  try {
    const n = taskOn(w2, w2.key.parentsomeheld, 'ship a part-held release');
    const a = childOf(w2, n, 'sign the build', false);
    childOf(w2, n, 'notarize the build', false);
    tasks.setOnHold(w2.pid, a, true);
    const t = pass(w2).calls[0].text;
    assert.match(t, / 1 of its 2 subtasks is on hold; 1 is not finished\./, t);
    assert.doesNotMatch(t, /kosmos task built|Every subtask/, t);
  } finally { w2.restore(); }
  // Review 1: closed subtasks are not counted as left: two closed and one held reads only the held one.
  const w3 = world([{ name: 'parentdoneheld' }]);
  try {
    const n = taskOn(w3, w3.key.parentdoneheld, 'ship a mostly done release');
    for (const words of ['write the notes', 'cut the build']) {
      const c = childOf(w3, n, words, false);
      assert.ok(tasks.close(w3.pid, c).closedAt, 'fixture: close refused');
    }
    tasks.setOnHold(w3.pid, childOf(w3, n, 'sign the build', false), true);
    const t = pass(w3).calls[0].text;
    assert.match(t, / 1 of its 3 subtasks is on hold\./, t);
    assert.doesNotMatch(t, /not finished|kosmos task built|Every subtask/, t);
  } finally { w3.restore(); }
});

test('#6421: the agent\'s own second part is not another\'s: it is still told to mark the parent built', () => {
  const w = world([{ name: 'parenttwo' }]);
  try {
    const n = taskOn(w, w.key.parenttwo, 'ship a seventh release');
    const r = tasks.addPart(w.pid, n, { sentence: 'my second half', who: w.key.parenttwo });
    assert.ok(r && r.ok !== false, 'fixture: addPart refused: ' + JSON.stringify(r));
    childOf(w, n, 'write the notes', true);
    const t = pass(w).calls[0].text;
    assert.ok(t.includes('kosmos task built'), t);
  } finally { w.restore(); }
});

test('#6421: a colleague who already marked the parent built is done, so this agent is told to mark it too; with checks, the note is asked for', () => {
  const w = world([{ name: 'parentlate' }, { name: 'parentearly' }]);
  try {
    const n = taskOn(w, w.key.parentlate, 'ship an eighth release');
    const r = tasks.addPart(w.pid, n, { sentence: 'the early half', who: w.key.parentearly });
    assert.ok(r && r.ok !== false, 'fixture: addPart refused: ' + JSON.stringify(r));
    childOf(w, n, 'write the notes', true);
    const d = tasks.setDoneWhen(w.pid, n, ['the notes read well']);
    assert.ok(d && d.ok !== false, 'fixture: setDoneWhen refused: ' + JSON.stringify(d));
    const b = tasks.setBuilt(w.pid, n, { by: w.key.parentearly, note: '1 met.' });
    assert.ok(b && b.ok, 'fixture: the colleague\'s mark refused: ' + JSON.stringify(b));
    const mine = pass(w).calls.find((c) => c.session === w.key.parentlate);
    assert.ok(mine, 'fixture: the agent was not nudged');
    assert.ok(mine.text.includes('(kosmos task check ' + w.pid + ' ' + n + " <check-number> met|unmet '<how you checked it>', then kosmos task built " + w.pid + ' ' + n + ', with a note saying what is left if a check is not met).'), mine.text);   // #8464 item 2
    assert.ok(!/still open/.test(mine.text), 'a finished colleague read as an open part: ' + mine.text);
  } finally { w.restore(); }
});

/* kosmos#8067 (11-05 feedback): a task that looked finished kept drawing a nudge, again after every restart. */
test('#8067: a task a colleague marked built still nudges, says it is marked, by whom, and names the command that ends it', () => {
  const w = world([{ name: 'markedme' }, { name: 'markedthem' }]);
  try {
    const n = taskOn(w, w.key.markedme, 'ship it');
    const r = tasks.setBuilt(w.pid, n, { by: w.key.markedthem, note: 'finished it' });
    assert.ok(r && r.ok, 'fixture: ' + JSON.stringify(r));
    const { calls } = pass(w);
    assert.equal(calls.length, 1, 'the mark freed an agent whose part is open, which the Assigner does not');
    assert.ok(calls[0].text.includes('It is already marked built by ' + w.key.markedthem + ', but that mark does not cover your own part.'), calls[0].text);
    assert.ok(calls[0].text.includes('(kosmos task built ' + w.pid + ' ' + n + " '<what you finished>')"), calls[0].text);
    /* And the command it names does end it. */
    assert.ok(tasks.setBuilt(w.pid, n, { by: w.key.markedme }).ok);
    assert.equal(pass(w).calls.length, 0, 'marking it as the line says did not stop the nudge');
  } finally { w.restore(); }
});

test('#8067: a mark with no name says so without inventing one', () => {
  const w = world([{ name: 'markednone' }]);
  try {
    const n = taskOn(w, w.key.markednone, 'ship it');
    assert.ok(tasks.setBuilt(w.pid, n, { note: 'an unnamed caller' }).ok);
    const { calls } = pass(w);
    assert.equal(calls.length, 1);
    assert.ok(calls[0].text.includes('It is already marked built, but the mark carries no name'), calls[0].text);
    assert.ok(!calls[0].text.includes('Kosmos stops nudging you about it'), 'promised an end the command may not deliver: ' + calls[0].text);
  } finally { w.restore(); }
});

test('#8067 control: a task with no mark says nothing about one, and neither arm that frees the agent is nudged', () => {
  const w = world([{ name: 'plainopen' }, { name: 'selfmark' }, { name: 'closedone' }]);
  try {
    taskOn(w, w.key.plainopen, 'not finished');
    const s = taskOn(w, w.key.selfmark, 'mine');
    assert.ok(tasks.setBuilt(w.pid, s, { by: w.key.selfmark }).ok);
    assert.ok(tasks.close(w.pid, taskOn(w, w.key.closedone, 'done')));
    const { calls } = pass(w);
    assert.deepEqual(calls.map((c) => c.session), [w.key.plainopen]);
    assert.ok(!calls[0].text.includes('marked built'), calls[0].text);
  } finally { w.restore(); }
});

test('#8067: the same holds after a restart: a new stall re-asks about the marked task, never about a finished one', () => {
  const w = world([{ name: 'rsmarked' }, { name: 'rsother' }, { name: 'rsself' }]);
  try {
    tasks.setBuilt(w.pid, taskOn(w, w.key.rsmarked, 'x'), { by: w.key.rsother });
    tasks.setBuilt(w.pid, taskOn(w, w.key.rsself, 'y'), { by: w.key.rsself });
    const book = new Map();
    const stall = () => pass(w, { book }).calls.map((c) => c.session).filter((x) => x !== w.key.rsother);
    assert.deepEqual(stall(), [w.key.rsmarked]);
    assert.deepEqual(stall(), [], 'nudged twice in one stall');
    book.clear();   // a restart: this stall is over, and the book does not survive a board restart
    assert.deepEqual(stall(), [w.key.rsmarked]);
  } finally { w.restore(); }
});

test('#8067: a task with checks: the command carries the note setBuilt asks for, and setBuilt takes it', () => {
  const w = world([{ name: 'checkme' }, { name: 'checkthem' }]);
  try {
    const n = taskOn(w, w.key.checkme, 'ship it');
    tasks.setDoneWhen(w.pid, n, ['one check']);
    const t = projects.readAll().find((p) => p.id === w.pid).tasks.find((x) => x.number === n);
    assert.ok(Array.isArray(t.doneWhen) && t.doneWhen.length === 1, 'fixture: the task has no checks');
    assert.ok(tasks.setBuilt(w.pid, n, { by: w.key.checkthem, note: '1 met.' }).ok);
    const { calls } = pass(w);
    assert.ok(calls[0].text.includes(`(kosmos task check ${w.pid} ${n} <check-number> met|unmet '<how you checked it>', then kosmos task built ${w.pid} ${n}, with a note saying what is left if a check is not met)`), calls[0].text);   // #8464 item 2
    assert.equal(tasks.setBuilt(w.pid, n, { by: w.key.checkme }).ok, false, 'CONTROL: without the note, setBuilt refuses, so the note in the line matters');
  } finally { w.restore(); }
});

test('#8067: a marked parent with built subtasks gives one instruction, with no contradiction', () => {
  const w = world([{ name: 'pmarked' }, { name: 'pthem' }, { name: 'pthird' }]);
  try {
    const n = taskOn(w, w.key.pmarked, 'ship the parent');
    assert.ok(tasks.addPart(w.pid, n, { sentence: 'a third holder, still open', who: w.key.pthird }).ok !== false);
    childOf(w, n, 'write the notes', true);
    assert.ok(tasks.setBuilt(w.pid, n, { by: w.key.pthem }).ok);
    const { text } = pass(w).calls.find((c) => c.session === w.key.pmarked);
    assert.equal(text.split('kosmos task built').length - 1, 1, 'the command is named twice: ' + text);
    assert.ok(!text.includes('not yours alone to mark'), text);
    assert.ok(text.includes('Every subtask under it is closed or built'), 'CONTROL: the subtask fact stays: ' + text);
    assert.ok(text.includes('It is already marked built by ' + w.key.pthem), text);
  } finally { w.restore(); }
});

/* kosmos#11144 (12-14 agent feedback): two holders, one built mark. The other holder's line names the part still open,
   who marked it and when, and the checks not yet met. */
const WHEN = /\((today|yesterday) at \d{1,2}(:\d\d)?(am|pm)\)/;

test('#11144: the second holder is told its own part is open, by its sentence, and who marked the task and when', () => {
  const w = world([{ name: 'shfirst' }, { name: 'shsecond' }]);
  try {
    const n = taskOn(w, w.key.shfirst, 'ship the release');
    assert.ok(tasks.addPart(w.pid, n, { sentence: 'write the release notes', who: w.key.shsecond }).ok !== false, 'fixture: addPart refused');
    assert.ok(tasks.setBuilt(w.pid, n, { by: w.key.shfirst, note: 'the build is up' }).ok, 'fixture: the mark refused');
    const calls = pass(w).calls;
    assert.ok(!calls.some((c) => c.session === w.key.shfirst), 'CONTROL: the holder who marked it is not nudged');
    const mine = calls.find((c) => c.session === w.key.shsecond);
    assert.ok(mine, 'fixture: the second holder was not nudged');
    assert.match(mine.text, new RegExp('It is already marked built by ' + w.key.shfirst + ' ' + WHEN.source + ', but that mark covers only ' + w.key.shfirst + '\\.'), mine.text);
    assert.ok(mine.text.includes('Your own part, "write the release notes", is still open.'), mine.text);
    assert.ok(mine.text.includes('task #' + n + ' "ship the release" in '), 'the opening names the task, not the part twice: ' + mine.text);
    assert.ok(mine.text.includes("(kosmos task built " + w.pid + ' ' + n + " '<what you finished>')."), mine.text);
    assert.ok(!mine.text.includes('no separate part'), mine.text);
  } finally { w.restore(); }
});

test('#11144: with no separate part for each holder, the line says so plainly and names the one command', () => {
  const w = world([{ name: 'npfirst' }, { name: 'npsecond' }]);
  try {
    const n = taskOn(w, w.key.npfirst, 'tidy the docs');
    assert.ok(tasks.addPart(w.pid, n, { sentence: 'tidy the docs', who: w.key.npsecond }).ok !== false, 'fixture: addPart refused');
    assert.ok(tasks.setBuilt(w.pid, n, { by: w.key.npfirst, note: 'done my share' }).ok, 'fixture: the mark refused');
    const mine = pass(w).calls.find((c) => c.session === w.key.npsecond);
    assert.ok(mine, 'fixture: the second holder was not nudged');
    assert.ok(mine.text.includes('This task has no separate part for each holder, so that mark covers only ' + w.key.npfirst + ', and your share is the whole task as written.'), mine.text);
    assert.match(mine.text, WHEN, mine.text);
    assert.equal(mine.text.split('kosmos task built').length - 1, 1, 'the command is named once: ' + mine.text);
    assert.ok(!mine.text.includes('Your own part'), mine.text);
    /* And the command it names ends it. */
    assert.ok(tasks.setBuilt(w.pid, n, { by: w.key.npsecond, note: 'mine too' }).ok);
    assert.ok(!pass(w).calls.some((c) => c.session === w.key.npsecond), 'marking as the line says did not stop the nudge');
  } finally { w.restore(); }
});

test('#11144: the done-when checks not yet reported met are named by number, and a met one is not', () => {
  const w = world([{ name: 'ckfirst' }, { name: 'cksecond' }]);
  try {
    const n = taskOn(w, w.key.ckfirst, 'ship the parser');
    assert.ok(tasks.addPart(w.pid, n, { sentence: 'test the parser', who: w.key.cksecond }).ok !== false, 'fixture: addPart refused');
    assert.ok(tasks.setDoneWhen(w.pid, n, ['it parses dates', 'it parses times', 'it parses zones']).ok !== false, 'fixture: setDoneWhen refused');
    assert.ok(tasks.setCheckResult(w.pid, n, 1, true, 'ran the date suite', { by: w.key.ckfirst }).ok !== false, 'fixture: check 1 refused');
    assert.ok(tasks.setCheckResult(w.pid, n, 3, false, 'zones not done', { by: w.key.ckfirst }).ok !== false, 'fixture: check 3 refused');
    assert.ok(tasks.setBuilt(w.pid, n, { by: w.key.ckfirst, note: '1 met, 3 unmet.' }).ok, 'fixture: the mark refused');
    const mine = pass(w).calls.find((c) => c.session === w.key.cksecond);
    assert.ok(mine, 'fixture: the second holder was not nudged');
    assert.ok(mine.text.includes('Its done-when checks not yet reported met: 2 ("it parses times"), 3 ("it parses zones").'), mine.text);
    assert.ok(!mine.text.includes('1 ("it parses dates")'), 'a met check was named as open: ' + mine.text);
  } finally { w.restore(); }
});

test('#11144: when the colleague who marked it has a separate part and this agent\'s part is the task itself, the line says so and names theirs', () => {
  const w = world([{ name: 'swfirst' }, { name: 'swsecond' }]);
  try {
    const n = taskOn(w, w.key.swfirst, 'ship the website');
    assert.ok(tasks.addPart(w.pid, n, { sentence: 'write the notes', who: w.key.swsecond }).ok !== false, 'fixture: addPart refused');
    assert.ok(tasks.setBuilt(w.pid, n, { by: w.key.swsecond, note: 'notes written' }).ok, 'fixture: the mark refused');
    const mine = pass(w).calls.find((c) => c.session === w.key.swfirst);
    assert.ok(mine, 'fixture: the first holder was not nudged');
    assert.ok(mine.text.includes(', but that mark covers only ' + w.key.swsecond + '. Your part is the task as written; the other holders have separate parts of their own: ' + w.key.swsecond + ' ("write the notes").'), mine.text);
    assert.ok(!mine.text.includes('no separate part'), 'said there are no separate parts beside a separate part: ' + mine.text);
    assert.ok(mine.text.includes('task #' + n + ' "ship the website" in '), mine.text);
  } finally { w.restore(); }
});

test('#11144: with three holders, the others\' parts are listed as theirs, after a mark that names only who made it', () => {
  const w = world([{ name: 'thfirst' }, { name: 'thsecond' }, { name: 'ththird' }]);
  try {
    const n = taskOn(w, w.key.thfirst, 'ship the guide');
    assert.ok(tasks.addPart(w.pid, n, { sentence: 'draw the pictures', who: w.key.thsecond }).ok !== false, 'fixture: addPart 2 refused');
    assert.ok(tasks.addPart(w.pid, n, { sentence: 'check the links', who: w.key.ththird }).ok !== false, 'fixture: addPart 3 refused');
    assert.ok(tasks.setBuilt(w.pid, n, { by: w.key.thsecond, note: 'pictures drawn' }).ok, 'fixture: the mark refused');
    const mine = pass(w).calls.find((c) => c.session === w.key.thfirst);
    assert.ok(mine, 'fixture: the first holder was not nudged');
    assert.ok(mine.text.includes('It is already marked built by ' + w.key.thsecond + ' '), mine.text);
    assert.ok(mine.text.includes(', but that mark covers only ' + w.key.thsecond + '. Your part is the task as written; the other holders have separate parts of their own: '
      + w.key.thsecond + ' ("draw the pictures"), ' + w.key.ththird + ' ("check the links").'), mine.text);
    assert.ok(!mine.text.includes('marked built by ' + w.key.ththird), 'named a holder who did not mark it as the marker: ' + mine.text);
    const third = pass(w).calls.find((c) => c.session === w.key.ththird);
    assert.ok(third && third.text.includes('Your own part, "check the links", is still open.'), 'CONTROL: the third holder is told its own part: ' + (third && third.text));
  } finally { w.restore(); }
});

test('#11144: after the task is renamed, the first holder\'s part is still the task itself, not a separate part with the old title', () => {
  const w = world([{ name: 'rnfirst' }, { name: 'rnsecond' }]);
  try {
    const n = taskOn(w, w.key.rnfirst, 'ship version one');
    assert.ok(tasks.addPart(w.pid, n, { sentence: 'write the notes', who: w.key.rnsecond }).ok !== false, 'fixture: addPart refused');
    tasks.setText(w.pid, n, { sentence: 'ship version two' }, { person: true });
    const row = projects.readAll().find((p) => p.id === w.pid).tasks.find((x) => x.number === n);
    assert.equal(row.sentence, 'ship version two', 'fixture: the rename did not land');
    assert.equal(row.parts[0].sentence, 'ship version one', 'fixture: the first part no longer keeps the old title, so this test proves nothing');
    assert.ok(tasks.setBuilt(w.pid, n, { by: w.key.rnsecond, note: 'notes written' }).ok, 'fixture: the mark refused');
    const mine = pass(w).calls.find((c) => c.session === w.key.rnfirst);
    assert.ok(mine, 'fixture: the first holder was not nudged');
    assert.ok(mine.text.includes('task #' + n + ' "ship version two" in '), mine.text);
    assert.ok(mine.text.includes('Your part is the task as written; the other holders have separate parts of their own: ' + w.key.rnsecond + ' ("write the notes").'), mine.text);
    assert.ok(!mine.text.includes('ship version one'), 'the old title was read as a separate part: ' + mine.text);
  } finally { w.restore(); }
});

test('#11144: a part stored before addedVia existed is still read as a separate part when it is not part 1', () => {
  const w = world([{ name: 'odfirst' }, { name: 'odsecond' }]);
  try {
    const n = taskOn(w, w.key.odfirst, 'ship the album');
    assert.ok(tasks.addPart(w.pid, n, { sentence: 'mix the tracks', who: w.key.odsecond }).ok !== false, 'fixture: addPart refused');
    const all = projects.readAll();
    const row = all.find((p) => p.id === w.pid).tasks.find((x) => x.number === n);
    for (const y of row.parts) delete y.addedVia;
    projects.writeAll(all);
    const back = projects.readAll().find((p) => p.id === w.pid).tasks.find((x) => x.number === n);
    assert.ok(back.parts.every((y) => !('addedVia' in y)), 'fixture: addedVia still stored, so this test proves nothing');
    assert.ok(tasks.setBuilt(w.pid, n, { by: w.key.odfirst, note: 'done my share' }).ok, 'fixture: the mark refused');
    const mine = pass(w).calls.find((c) => c.session === w.key.odsecond);
    assert.ok(mine && mine.text.includes('Your own part, "mix the tracks", is still open.'), mine && mine.text);
  } finally { w.restore(); }
});

test('#11144: a holder whose part is closed is not listed, and does not count toward two holders', () => {
  const w = world([{ name: 'clfirst' }, { name: 'clsecond' }, { name: 'clthird' }]);
  try {
    const n = taskOn(w, w.key.clfirst, 'ship the kit');
    assert.ok(tasks.addPart(w.pid, n, { sentence: 'pack the box', who: w.key.clsecond }).ok !== false, 'fixture: addPart 2 refused');
    assert.ok(tasks.addPart(w.pid, n, { sentence: 'print the label', who: w.key.clthird }).ok !== false, 'fixture: addPart 3 refused');
    const third = projects.readAll().find((p) => p.id === w.pid).tasks.find((x) => x.number === n).parts.find((y) => y.who === w.key.clthird);
    tasks.setPartClosed(w.pid, n, third.id, new Date().toISOString());
    assert.ok(tasks.setBuilt(w.pid, n, { by: w.key.clsecond, note: 'packed' }).ok, 'fixture: the mark refused');
    const mine = pass(w).calls.find((c) => c.session === w.key.clfirst);
    assert.ok(mine, 'fixture: the first holder was not nudged');
    assert.ok(mine.text.includes('the other holders have separate parts of their own: ' + w.key.clsecond + ' ("pack the box").'), mine.text);
    assert.ok(!mine.text.includes('print the label'), 'a closed part was listed: ' + mine.text);
  } finally { w.restore(); }
});

test('#11144: past three other holders with parts of their own, the line names three and counts the rest', () => {
  const names = ['cpa', 'cpb', 'cpc', 'cpd', 'cpe'];
  const w = world(names.map((name) => ({ name })));
  try {
    const n = taskOn(w, w.key.cpa, 'ship the festival');
    for (const [i, who] of ['cpb', 'cpc', 'cpd', 'cpe'].entries()) {
      assert.ok(tasks.addPart(w.pid, n, { sentence: 'stage ' + (i + 1), who: w.key[who] }).ok !== false, 'fixture: addPart ' + who + ' refused');
    }
    assert.ok(tasks.setBuilt(w.pid, n, { by: w.key.cpb, note: 'stage up' }).ok, 'fixture: the mark refused');
    const mine = pass(w).calls.find((c) => c.session === w.key.cpa);
    assert.ok(mine, 'fixture: the first holder was not nudged');
    assert.ok(mine.text.includes('their own: ' + w.key.cpb + ' ("stage 1"), ' + w.key.cpc + ' ("stage 2"), ' + w.key.cpd + ' ("stage 3") and 1 more.'), mine.text);
    assert.ok(!mine.text.includes('stage 4'), 'named a fourth part past the cap: ' + mine.text);
  } finally { w.restore(); }
});

test('#11144: an unnamed mark on a shared task keeps the #8067 words, adds the time and checks, and promises no end', () => {
  const w = world([{ name: 'unfirst' }, { name: 'unsecond' }]);
  try {
    const n = taskOn(w, w.key.unfirst, 'ship the app');
    assert.ok(tasks.addPart(w.pid, n, { sentence: 'test the app', who: w.key.unsecond }).ok !== false, 'fixture: addPart refused');
    assert.ok(tasks.setDoneWhen(w.pid, n, ['it opens']).ok !== false, 'fixture: setDoneWhen refused');
    assert.ok(tasks.setBuilt(w.pid, n, { note: 'an unnamed caller' }).ok, 'fixture: the mark refused');
    const mine = pass(w).calls.find((c) => c.session === w.key.unsecond);
    assert.ok(mine, 'fixture: the holder was not nudged');
    assert.match(mine.text, new RegExp('It is already marked built ' + WHEN.source + ', but the mark carries no name, so it covers nobody\\. Your own part, "test the app", is still open\\. Its done-when checks not yet reported met: 1 \\("it opens"\\)\\.'), mine.text);
    assert.ok(!mine.text.includes('Kosmos stops nudging you about it'), 'promised an end the command may not deliver: ' + mine.text);
  } finally { w.restore(); }
});

test('#11144 control: a single holder\'s line is as it was, with no time, part or check words added', () => {
  const w = world([{ name: 'soleme' }, { name: 'solethem' }]);
  try {
    const n = taskOn(w, w.key.soleme, 'ship it alone');
    tasks.setDoneWhen(w.pid, n, ['one check']);
    assert.ok(tasks.setBuilt(w.pid, n, { by: w.key.solethem, note: '1 met.' }).ok);
    const mine = pass(w).calls.find((c) => c.session === w.key.soleme);
    assert.ok(mine, 'fixture: the holder was not nudged');
    const expected = ' It is already marked built by ' + w.key.solethem + ', but that mark does not cover your own part. If your part is done too, mark it yourself and Kosmos stops nudging you about it '
      + `(kosmos task check ${w.pid} ${n} <check-number> met|unmet '<how you checked it>', then kosmos task built ${w.pid} ${n}, with a note saying what is left if a check is not met).`;
    assert.ok(mine.text.includes('task #' + n + ' "ship it alone" in Nudge Test ') && mine.text.includes(expected), mine.text);
    assert.doesNotMatch(mine.text, WHEN, mine.text);
    assert.ok(!/no separate part|Your own part|done-when checks not yet/.test(mine.text), mine.text);
  } finally { w.restore(); }
});

test('#8067: a command pasted with its placeholder unfilled marks nothing and keeps the real note', () => {
  const w = world([{ name: 'phme' }, { name: 'phthem' }]);
  try {
    const n = taskOn(w, w.key.phme, 'ship it');
    assert.ok(tasks.setBuilt(w.pid, n, { by: w.key.phthem, note: 'the real note' }).ok);
    const row = () => projects.readAll().find((p) => p.id === w.pid).tasks.find((x) => x.number === n);
    for (const note of ['<what you finished>', '<how its checks went>', '  <what you finished>  ']) {
      const r = tasks.setBuilt(w.pid, n, { by: w.key.phme, note });
      assert.equal(r.ok, false, note);
      assert.match(r.because, /placeholder/);
    }
    assert.equal(row().builtNote, 'the real note');
    assert.ok(!row().builtWho.includes(w.key.phme), 'the placeholder covered the agent');
    assert.ok(tasks.setBuilt(w.pid, n, { by: w.key.phme, note: 'tests pass, <3 of them were slow>' }).ok, 'CONTROL: a real note may hold angle brackets');
  } finally { w.restore(); }
});

