'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#10956 (follow-ups from the #10949 review):
 * - the "other free members" count leaves out a member already at the per-agent hourly cap, as the Assigner could not
 *   have given it the task this pass;
 * - a name that is not a string (only hand-edited data) is no name on the page and in the CLIs, as the iPhone reads it;
 * - every Assigner `made` the server builds carries `why` or is a take-back, so no Assigner give records a bare row.
 *
 *   node --test engine/assignerwhy-10956.test.js
 */

const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

// Sandbox every root BEFORE requiring status/fleet/projects (they resolve roots at require time).
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'assigner-why2-'));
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
const commitments = require('./commitments');
const a = require('./assigner');
const { phrase } = require('./taskactphrase');

test.after(() => { try { fleet.restore(); } catch { /* best effort */ } fs.rmSync(SANDBOX, { recursive: true, force: true }); });

const T0 = 1_000_000_000_000;
let seq = 0;
function world(names) {
  const board = fleet.install(names.map((n) => fleet.agent(n, { state: 'idle' })));
  const key = {};
  for (const n of names) {
    const card = board.agents.find((c) => c.sessionName === n) || board.agents.find((c) => (c.sessionName || '').startsWith(n));
    key[n] = card ? card.sessionName : n;
    const r = commitments.report(key[n], []);
    assert.ok(r && r.ok !== false, 'fixture: commitments report refused: ' + JSON.stringify(r));
  }
  const cards = status.snapshot().agents;
  const states = () => new Map(cards.filter(a.idleCard).map((c) => [c.sessionName, commitments.read(c.sessionName).state]));
  return { cards, key, states, restore: board.restore };
}
/* Two steps IDLE_MS apart, as the Assigner runs; `given` names sessions the hour's log already shows given work. */
function afterIdle(w, given = []) {
  const base = { roster: w.cards, setting: { on: true }, records: projects.readAll(), commitments: w.states() };
  const first = a.step({ prev: undefined, ...base, now: T0 });
  const prev = { ...first.next, log: [...(first.next.log || []), ...given.map((session) => ({ at: T0, session }))] };
  return a.step({ prev, ...base, now: T0 + a.IDLE_MS });
}

test('kosmos#10956 a member at the per-agent hourly cap is not counted as one who could have been given the task', () => {
  const w = world(['c1', 'c2']);
  try {
    const p = projects.create({ name: 'Why Cap ' + (++seq) });
    for (const k of ['c1', 'c2']) projects.addAgent(p.id, w.key[k], w.cards);
    tasks.create(p.id, { sentence: 'the only task', made: { via: 'screen' } });
    const open = afterIdle(w);
    assert.equal(open.toAssign.length, 1, 'fixture: one give: ' + JSON.stringify(open.toAssign));
    assert.equal(open.toAssign[0].why.others, 1, 'CONTROL: with nobody capped, the other member counts');
    const pickedFirst = open.toAssign[0].session;
    const other = pickedFirst === w.key.c1 ? w.key.c2 : w.key.c1;
    const capped = afterIdle(w, [other]);
    assert.equal(capped.toAssign.length, 1, 'fixture: still one give: ' + JSON.stringify(capped.toAssign));
    assert.equal(capped.toAssign[0].session, pickedFirst, 'fixture: the capped member was not the one given it');
    assert.equal(capped.toAssign[0].why.others, 0, 'a member the hourly cap holds back was counted');
  } finally { w.restore(); }
});

test('kosmos#10956 a name that is not a string is no name, in the CLI words and on the page', () => {
  const names = { 'leo-discord': 'Leo' };
  const say = (ev) => phrase(ev, (sn) => names[sn] || null);
  assert.equal(say({ kind: 'assigned', who: 'leo-discord', via: 'assigner', from: 'leo-discord', freeMin: 20 }).startsWith('The Assigner moved a part to Leo'), true, 'CONTROL: a string from is a move');
  assert.equal(say({ kind: 'assigned', who: 'leo-discord', via: 'assigner', from: { x: 1 }, freeMin: 20 }), 'The Assigner put Leo on a part: Leo had been free for at least 20 minutes', 'an object from read as a move');
  assert.equal(say({ kind: 'assigned', who: 42, via: 'assigner', freeMin: 20 }), 'A part left with nobody on it', 'a number who read as a name');
  assert.equal(say({ kind: 'assigned', who: ['leo-discord'] }), 'A part left with nobody on it', 'an array who read as a name');
  const html = fs.readFileSync(path.join(__dirname, '..', 'web', 'index.html'), 'utf8');
  assert.ok(html.includes("const nameOf = (sn) => (typeof sn === 'string' && sn ? tkMemberName(p, sn) : null);"), 'the page still reads any truthy value as a name');
});

test('kosmos#10956 every Assigner made the server builds carries why, or is a take-back', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const lits = src.match(/\{ via: 'assigner'[^{}]*\}/g) || [];
  assert.ok(lits.length >= 3, 'fixture: the server builds at least three Assigner made literals, found ' + lits.length);
  for (const l of lits) assert.ok(/\bwhy\b/.test(l) || /takeBack: true/.test(l), 'an Assigner give that records no why: ' + l);
  // CONTROL: the check can fail.
  assert.equal(/\bwhy\b/.test("{ via: 'assigner', onlyIfFree: true }") || /takeBack: true/.test("{ via: 'assigner', onlyIfFree: true }"), false);
});
