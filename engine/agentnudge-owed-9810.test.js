'use strict';
/* kosmos#9810 piece 3: one message per stall. When the Prompter's idle nudge goes to an agent that also owes its person a
 * reply, the nudge says so and spends the later-reply reminder's slot, so the reminder does not follow it at once.
 * Fixtures as engine/agentnudge.test.js (real board cards, projects, tasks and Prompter record); deliver is injected.
 *
 *   node --test engine/agentnudge-owed-9810.test.js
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
const fr = require('./firstreply-nudge');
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
    DELIVERY, owed: o.owed, laterBook: o.laterBook,
  });
  return { calls, res, hb };
}


const MIN = 60 * 1000;
const owedAt = (now, minAgo) => ({ state: 'owes', heardAt: new Date(now - minAgo * MIN).toISOString(), words: 'where is it?', count: 1 });

test('an owed reply rides on the nudge, and the later reminder does not follow it at once', () => {
  const w = world([{ name: 'owesone' }]);
  try {
    taskOn(w, w.key.owesone, 'write the notes');
    const now = Date.now() + INTERVAL + 1000;
    const lo = owedAt(now, 30);
    const laterBook = new Map();
    const r = pass(w, { now, owed: () => lo, laterBook });
    assert.equal(r.calls.length, 1);
    assert.match(r.calls[0].text, /Pick it up/, 'still the task nudge');
    assert.match(r.calls[0].text, /Also, the person you work for wrote to you 30 minutes ago \("where is it\?"\) and nothing you have sent since has reached them: .*kosmos reply "<your answer>"/);
    assert.doesNotMatch(r.calls[0].text, /\n/, 'one line');
    assert.equal(r.res.results[0].owedReply, true);
    assert.deepEqual(laterBook.get(w.key.owesone), { forAt: lo.heardAt, count: 1, lastAt: now, tries: 0 });
    const thread = () => ({ messages: [{ at: new Date(now - 60 * MIN).toISOString(), text: 'on it', from: w.key.owesone },
      { at: lo.heardAt, text: 'where is it?', from: null, wire: null, delivery: { state: 'placed' } }] });
    const later = (book) => fr.sweepLater({ roster: w.cards, laterBook: book, now: now + MIN, thread, paused: () => null, replyChannel: () => null, DELIVERY, deliver: () => ({ state: DELIVERY.PLACED }) });
    assert.equal(later(new Map()).results.length, 1, 'CONTROL: without the nudge the reminder is due now');
    assert.equal(later(laterBook).results.length, 0, 'after the nudge it waits for its next slot');
  } finally { w.restore(); }
});

test('nothing owed, a read that throws, or a nudge that reached nothing: no line, or no slot spent', () => {
  const w = world([{ name: 'owestwo' }]);
  try {
    taskOn(w, w.key.owestwo, 'write the notes');
    const now = Date.now() + INTERVAL + 1000;
    const clear = new Map();
    const a = pass(w, { now, owed: () => ({ state: 'clear', heardAt: null }), laterBook: clear });
    assert.doesNotMatch(a.calls[0].text, /Also, /);
    assert.equal(clear.size, 0);
    const b = pass(w, { now, owed: () => { throw new Error('unreadable'); }, laterBook: new Map() });
    assert.equal(b.calls.length, 1, 'a failed read never stops the nudge');
    assert.doesNotMatch(b.calls[0].text, /Also, /);
    const lost = new Map();
    const c = pass(w, { now, owed: () => owedAt(now, 30), laterBook: lost, state: DELIVERY.COULD_NOT });
    assert.match(c.calls[0].text, /Also, /);
    assert.equal(lost.size, 0, 'a nudge that reached nothing spends no reminder slot');
    const d = pass(w, { now });
    assert.doesNotMatch(d.calls[0].text, /Also, /, 'no owed dep, as before');
  } finally { w.restore(); }
});

test('prompterTick hands owed and laterBook to the sweep', () => {
  const w = world([{ name: 'owesthree' }]);
  try {
    taskOn(w, w.key.owesthree, 'write the notes');
    const hb = stalled(w.cards);
    const now = Date.now() + INTERVAL + 1000;
    const laterBook = new Map(); const calls = [];
    const out = nudge.prompterTick({
      setting: { on: true, intervalMinutes: 15 }, roster: w.cards, outcome: hb, readProjects: () => projects.readAll(),
      shouldWrite: () => false, write: () => {}, allowed: () => true, env: {}, readLimit: () => ({ on: false }),
      book: new Map(), sent: [], now, deliver: (s, text) => { calls.push(text); return { state: DELIVERY.PLACED }; }, DELIVERY,
      owed: () => owedAt(now, 90), laterBook,
    });
    assert.equal(out.nudged.length, 1);
    assert.match(calls[0], /Also, the person you work for wrote to you 90 minutes ago \("where is it\?"\)/);
    assert.equal(laterBook.get(w.key.owesthree).count, 1);
  } finally { w.restore(); }
});

test('round 3: the nudge carries the owed line only when the reminder is due: not for old chatter, not right after a reminder', () => {
  const w = world([{ name: 'owesfour' }]);
  try {
    taskOn(w, w.key.owesfour, 'write the notes');
    const now = Date.now() + INTERVAL + 1000;
    const stale = new Map();
    const a = pass(w, { now, owed: () => owedAt(now, 39 * 24 * 60), laterBook: stale });
    assert.equal(a.calls.length, 1, 'the task nudge still goes');
    assert.doesNotMatch(a.calls[0].text, /Also, /, 'a 39-day-old message is not raised');
    assert.equal(stale.size, 0, 'and is not put back on the schedule');
    const lo = owedAt(now, 30);
    const just = new Map([[w.key.owesfour, { forAt: lo.heardAt, count: 1, lastAt: now - 2 * MIN, tries: 0 }]]);
    const b = pass(w, { now, owed: () => lo, laterBook: just });
    assert.doesNotMatch(b.calls[0].text, /Also, /, 'a reminder two minutes ago is not repeated');
    assert.equal(just.get(w.key.owesfour).count, 1, 'its slot is not spent again');
    const c = pass(w, { now, owed: () => lo, laterBook: new Map() });
    assert.match(c.calls[0].text, /[.)a-z]\. Also, the person you work for wrote/, 'CONTROL: due, and a sentence of its own');
  } finally { w.restore(); }
});

test('round 7: an agent that never replied gets no owed line in the nudge (the two reminders cover it)', () => {
  const w = world([{ name: 'owesfive' }]);
  try {
    taskOn(w, w.key.owesfive, 'write the notes');
    const now = Date.now() + INTERVAL + 1000;
    const book = new Map();
    const r = pass(w, { now, owed: () => ({ ...owedAt(now, 30), neverReplied: true }), laterBook: book });
    assert.doesNotMatch(r.calls[0].text, /Also, /);
    assert.equal(book.size, 0);
  } finally { w.restore(); }
});
