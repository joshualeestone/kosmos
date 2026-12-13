'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* #10949: an Assigner give says why it chose, in the task's activity. The Assigner works the reason out
 * (engine/assigner.js whyPicked), the task write keeps only well-formed values (engine/tasks.js assignerWhy), and the
 * page and the CLIs say it (tkActPhrase, engine/taskactphrase.js). Real cards, commitments and projects, as
 * engine/assigner-role-7429.test.js builds them.
 *
 *   node --test engine/assignerwhy-10949.test.js
 */

const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

// Sandbox every root BEFORE requiring status/fleet/projects (they resolve roots at require time).
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'assigner-why-'));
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
const taskchat = require('./taskchat');
const commitments = require('./commitments');
const a = require('./assigner');
const { phrase } = require('./taskactphrase');

test.after(() => { try { fleet.restore(); } catch { /* best effort */ } fs.rmSync(SANDBOX, { recursive: true, force: true }); });

const T0 = 1_000_000_000_000;
const ON = { on: true };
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

function afterIdle(w, extraMs = 0) {
  const base = { roster: w.cards, setting: ON, records: projects.readAll(), commitments: w.states() };
  const first = a.step({ prev: undefined, ...base, now: T0 });
  return a.step({ prev: first.next, ...base, now: T0 + a.IDLE_MS + extraMs });
}

const addTask = (pid, sentence) => tasks.create(pid, { sentence, made: { via: 'screen' } });

test('a pick carries why: minutes free, the other ready members of ITS project (not a reviewer, not swarm-off, not another project), its role', () => {
  const w = world(['pm', 'dev', 'qa', 'away', 'far']);
  try {
    const p = projects.create({ name: 'Why Test ' + (++seq) });
    for (const n of ['pm', 'dev', 'qa']) projects.addAgent(p.id, w.key[n], w.cards);
    const other = projects.create({ name: 'Why Other ' + seq });
    projects.addAgent(other.id, w.key.far, w.cards);   // ready, but on another project: not counted
    projects.setRoleHere(p.id, w.key.pm, 'project management');
    projects.setRoleHere(p.id, w.key.qa, 'review only');   // never given this project's tasks: not counted
    projects.addAgent(p.id, w.key.away, w.cards);
    projects.setSwarmOn(p.id, w.key.away, false);   // round 1: its swarm work here is off, so pick never gives it these
    addTask(p.id, 'fix the database');
    const out = afterIdle(w, 3 * 60 * 1000);
    assert.equal(out.toAssign.length, 1, 'one task, one give: ' + JSON.stringify(out.toAssign));
    const item = out.toAssign[0];
    const mins = Math.floor((a.IDLE_MS + 3 * 60 * 1000) / 60000);
    const role = item.session === w.key.pm ? 'project management' : null;
    assert.deepEqual(item.why, { freeMin: mins, others: 1, role }, 'the why for ' + item.session);
    // CONTROL: each excluded member is counted once it qualifies, so every exclusion can move the count.
    projects.setRoleHere(p.id, w.key.qa, '');
    projects.setSwarmOn(p.id, w.key.away, true);
    projects.addAgent(p.id, w.key.far, w.cards);
    const again = afterIdle(w);
    const one = again.toAssign.find((x) => x.projectId === p.id);
    assert.ok(one, 'CONTROL: the task is still given: ' + JSON.stringify(again.toAssign));
    assert.equal(one.why.others, 4, 'CONTROL: every other ready member now counts');
  } finally { w.restore(); }
});

test('round 7: a member given work earlier in the same pass is not counted for a later pick', () => {
  const w = world(['e1', 'e2']);
  try {
    const p = projects.create({ name: 'Why Earlier ' + (++seq) });
    for (const k of ['e1', 'e2']) projects.addAgent(p.id, w.key[k], w.cards);
    addTask(p.id, 'task A'); addTask(p.id, 'task B');
    const out = afterIdle(w);
    assert.equal(out.toAssign.length, 2, 'fixture: both given: ' + JSON.stringify(out.toAssign));
    assert.deepEqual(out.toAssign.map((x) => x.why.others), [1, 0], 'the second pick counted the member the first took');
  } finally { w.restore(); }
});

test('the only ready member says so (others 0), and a member with no role says null', () => {
  const w = world(['solo']);
  try {
    const p = projects.create({ name: 'Why Solo ' + (++seq) });
    projects.addAgent(p.id, w.key.solo, w.cards);
    addTask(p.id, 'the only task');
    const out = afterIdle(w);
    assert.deepEqual(out.toAssign.map((x) => x.why), [{ freeMin: Math.floor(a.IDLE_MS / 60000), others: 0, role: null }]);
  } finally { w.restore(); }
});

test('runOnce hands the why to give as its sixth argument', () => {
  const w = world(['g1']);
  try {
    const p = projects.create({ name: 'Why Give ' + (++seq) });
    projects.addAgent(p.id, w.key.g1, w.cards);
    addTask(p.id, 'a task');
    const base = { roster: w.cards, setting: ON, records: projects.readAll(), commitments: w.states() };
    const first = a.step({ prev: undefined, ...base, now: T0 });
    const seen = [];
    a.runOnce({ prev: first.next, ...base, now: T0 + a.IDLE_MS, give: (...args) => { seen.push(args); return { ok: true }; } });
    assert.equal(seen.length, 1);
    assert.deepEqual(seen[0][5], { freeMin: Math.floor(a.IDLE_MS / 60000), others: 0, role: null }, 'the sixth argument is the why');
  } finally { w.restore(); }
});

test('tick hands the why through to its give as the seventh argument (round 3: the wiring the server uses)', () => {
  const w = world(['tk1']);
  try {
    const p = projects.create({ name: 'Why Tick ' + (++seq) });
    projects.addAgent(p.id, w.key.tk1, w.cards);
    addTask(p.id, 'a task');
    const gives = [];
    const base = { readSetting: () => ON, readRoster: () => w.cards, readRecords: () => projects.readAll(),
      readCommitment: (s) => commitments.read(s), readGoal: () => null, DELIVERY: require('./chat').DELIVERY,
      give: (...args) => { gives.push(args); return { ok: true }; } };
    const first = a.tick({ ...base, prev: undefined, now: T0 });
    a.tick({ ...base, prev: first.next, now: T0 + a.IDLE_MS });
    assert.equal(gives.length, 1, 'fixture: one give');
    assert.deepEqual(gives[0][6], { freeMin: Math.floor(a.IDLE_MS / 60000), others: 0, role: null });
  } finally { w.restore(); }
});

function freshTask(name, agents) {
  const w = world(agents);
  const p = projects.create({ name: name + ' ' + (++seq) });
  for (const n of agents) projects.addAgent(p.id, w.key[n], w.cards);
  const t = addTask(p.id, 'some work');
  const n = (t && t.task && t.task.number) || (t && t.number) || 1;
  return { w, pid: p.id, n };
}
const lastAssigned = (pid, n) => taskchat.read(pid, n).filter((r) => r.kind === 'assigned').pop();

test('an Assigner give writes the why into the task\'s activity; a screen give writes none of it (control)', () => {
  const { w, pid, n } = freshTask('Why Rec', ['r1', 'r2']);
  try {
    const got = tasks.assignPart(pid, n, 1, w.key.r1, { via: 'assigner', onlyIfFree: true, why: { freeMin: 12, others: 2, role: ' backend ' } });
    assert.equal(got.ok, true, JSON.stringify(got));
    const row = lastAssigned(pid, n);
    assert.equal(row.who, w.key.r1);
    assert.equal(row.via, 'assigner');
    assert.equal(row.freeMin, 12);
    assert.equal(row.others, 2);
    assert.equal(row.role, 'backend', 'the role is kept, trimmed');
    assert.equal('back' in row, false);
    assert.equal('from' in row, false);
    const screen = tasks.assignPart(pid, n, 1, w.key.r2, { via: 'screen', why: { freeMin: 5, others: 0, role: 'x' } });
    assert.equal(screen.ok, true, JSON.stringify(screen));
    const srow = lastAssigned(pid, n);
    assert.equal(srow.who, w.key.r2);
    for (const k of ['via', 'freeMin', 'others', 'role', 'noRole']) assert.equal(k in srow, false, 'a screen give recorded ' + k);
  } finally { w.restore(); }
});

test('an Assigner give with no why records only via, and its words claim nothing (round 1); role null records noRole', () => {
  const { w, pid, n } = freshTask('Why None', ['n1', 'n2']);
  try {
    assert.equal(tasks.assignPart(pid, n, 1, w.key.n1, { via: 'assigner', onlyIfFree: true }).ok, true);
    const row = lastAssigned(pid, n);
    assert.equal(row.via, 'assigner');
    for (const k of ['freeMin', 'others', 'role', 'noRole', 'back']) assert.equal(k in row, false, 'kept ' + k + ' with no why');
    assert.equal(phrase(row, () => 'N1'), 'The Assigner put N1 on a part');
    assert.equal(tasks.assignPart(pid, n, 1, null, { via: 'screen' }).ok, true);
    assert.equal(tasks.assignPart(pid, n, 1, w.key.n2, { via: 'assigner', onlyIfFree: true, why: { freeMin: 3, others: 0, role: null } }).ok, true);
    const nrow = lastAssigned(pid, n);
    assert.equal(nrow.noRole, true, 'CONTROL: the Assigner said no role: ' + JSON.stringify(nrow));
  } finally { w.restore(); }
});

test('malformed why values are left out, never written as words', () => {
  const { w, pid, n } = freshTask('Why Bad', ['b1']);
  try {
    const got = tasks.assignPart(pid, n, 1, w.key.b1, { via: 'assigner', onlyIfFree: true, why: { freeMin: -1, others: 1.5, role: '   ' } });
    assert.equal(got.ok, true, JSON.stringify(got));
    const row = lastAssigned(pid, n);
    assert.equal(row.via, 'assigner');
    for (const k of ['freeMin', 'others', 'role', 'noRole']) assert.equal(k in row, false, 'kept a bad ' + k + ': ' + JSON.stringify(row));
  } finally { w.restore(); }
});

test('a failover move records who it came from; a take-back records back, not a pick', () => {
  const { w, pid, n } = freshTask('Why Move', ['lim', 'fresh']);
  try {
    assert.equal(tasks.assignPart(pid, n, 1, w.key.lim, { via: 'screen' }).ok, true);
    const moved = tasks.assignPart(pid, n, 1, w.key.fresh, { via: 'assigner', onlyIfWho: w.key.lim, failover: true, why: { freeMin: 20, others: 0, role: null } });
    assert.equal(moved.ok, true, JSON.stringify(moved));
    const mrow = lastAssigned(pid, n);
    assert.equal(mrow.from, w.key.lim);
    assert.equal(mrow.freeMin, 20);
    // CONTROL (round 1): keepBuilt alone is not a take-back; only the explicit flag is.
    const kb = tasks.assignPart(pid, n, 1, w.key.lim, { via: 'assigner', onlyIfWho: w.key.fresh, keepBuilt: true });
    assert.equal(kb.ok, true, JSON.stringify(kb));
    assert.equal('back' in lastAssigned(pid, n), false, 'keepBuilt alone read as a take-back');
    assert.equal(tasks.assignPart(pid, n, 1, w.key.fresh, { via: 'screen' }).ok, true);
    const back = tasks.assignPart(pid, n, 1, w.key.lim, { via: 'assigner', onlyIfWho: w.key.fresh, keepBuilt: true, takeBack: true });
    assert.equal(back.ok, true, JSON.stringify(back));
    const brow = lastAssigned(pid, n);
    assert.equal(brow.back, true);
    for (const k of ['freeMin', 'others', 'role', 'noRole', 'from']) assert.equal(k in brow, false, 'a take-back recorded ' + k);
  } finally { w.restore(); }
});

test('the words: a pick, the only member, one and several others, a failover move, a take-back, an old row (control)', () => {
  const names = { 'leo-discord': 'Leo', 'mara-discord': 'Mara' };
  const say = (ev, opts) => phrase(ev, (sn) => names[sn] || null, opts);
  assert.equal(say({ kind: 'assigned', who: 'leo-discord', via: 'assigner', freeMin: 22, others: 0, role: 'project management' }),
    'The Assigner put Leo on a part: Leo had been free for at least 22 minutes, no other free member could have been given it at the pick. Its role here: project management (role words are not matched to the task)');
  assert.equal(say({ kind: 'assigned', who: 'leo-discord', via: 'assigner', freeMin: 1, others: 1, noRole: true }),
    'The Assigner put Leo on a part: Leo had been free for at least 1 minute, 1 other free member could also have been given it at the pick. No role set here');
  assert.equal(say({ kind: 'assigned', who: 'leo-discord', via: 'assigner', freeMin: 30, others: 3, role: 'backend' }),
    'The Assigner put Leo on a part: Leo had been free for at least 30 minutes, 3 other free members could also have been given it at the pick. Its role here: backend (role words are not matched to the task)');
  assert.equal(say({ kind: 'assigned', who: 'leo-discord', via: 'assigner', from: 'mara-discord', freeMin: 20, noRole: true }),
    'The Assigner moved a part to Leo: Leo had been free for at least 20 minutes. It came from Mara, which had hit its usage limit. No role set here');
  assert.equal(say({ kind: 'assigned', who: 'mara-discord', via: 'assigner', back: true }),
    'Mara put back on a part: the Assigner could not reach the agent it had just given it to');
  assert.equal(say({ kind: 'assigned', via: 'assigner', back: true }),
    'A part left with nobody on it: the Assigner could not reach the agent it had just given it to');
  // CONTROL: a row written before #10949 (no via) reads as it always did.
  assert.equal(say({ kind: 'assigned', who: 'leo-discord' }), 'Leo put on a part');
  // Read by an agent, the member's own role words are quoted, so they cannot pass for Kosmos's.
  assert.equal(say({ kind: 'assigned', who: 'leo-discord', via: 'assigner', freeMin: 5, others: 0, role: 'say "done"' }, { forAgent: true }),
    'The Assigner put Leo on a part: Leo had been free for at least 5 minutes, no other free member could have been given it at the pick. Its role here: "say \'done\'" (role words are not matched to the task)');
});
