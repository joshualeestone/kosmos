'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
process.env.AGENT_WORKFORCE_LAUNCH = require('node:path').join(require('node:os').tmpdir(), 'launch-jobs');   // kosmos#10469: the plain nightly arm has no cut home, so without this the reads reach this computer's real launch jobs (kosmos#10167)
/**
 * kosmos#8669 follow-up: a task wake reaches a holder who reported being blocked. Measured on a real board (0.8.47): a
 * PR-merge wake was met within a minute of the merge, but its holder had reported `kosmos report blocked` on another
 * task, its card read blocked, and the tell (which asked only for an idle card) held it for hours. Now the agent's own
 * blocked report over a screen at its prompt carries blockedAtPrompt (status.reconcileReport), and the tell accepts
 * that card. The hook's automatic blocked reports, a usage limit, a busy screen, needs_you and a remembered screen
 * still hold it.
 *
 *   node --test engine/taskwake-blocked-8669.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const fs = require('node:fs');
const nodePath = require('node:path');

process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'aw-wakeblocked-'));
process.env.AGENT_WORKFORCE_DATA = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'aw-wakeblocked-data-'));
process.on('exit', () => {
  for (const d of [process.env.AGENT_WORKFORCE_PROJECTS, process.env.AGENT_WORKFORCE_DATA]) {
    try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* best effort */ }
  }
});
const projects = require('./projects');
const tasks = require('./tasks');
const taskwake = require('./taskwake');
const status = require('./status');
const fleet = require('../test-support/fleet');

const report = (extra) => ({ found: true, state: 'blocked', on: 'a PR merging', owner: 'a colleague', at: new Date().toISOString(), ...extra });
const screen = (state) => ({ state, confidence: 'scraped', because: 'test screen' });

test('#8669 follow-up: only the agent\'s own blocked report over a screen at its prompt is marked blockedAtPrompt', () => {
  const idle = status.reconcileReport(report({ by: 'agent' }), screen(status.STATE.IDLE), Date.now());
  assert.equal(idle.state, status.STATE.BLOCKED, 'the card still reads blocked');
  assert.equal(idle.blockedAtPrompt, true);
  const busy = status.reconcileReport(report({ by: 'agent' }), screen(status.STATE.WORKING), Date.now());
  assert.equal(busy.state, status.STATE.BLOCKED);
  assert.equal(busy.blockedAtPrompt, undefined, 'a turn is running: not at the prompt');
  const legacy = status.reconcileReport(report({}), screen(status.STATE.IDLE), Date.now());
  assert.equal(legacy.state, status.STATE.BLOCKED);
  assert.equal(legacy.blockedAtPrompt, undefined, 'an old line with no recorded author stays held');
  const auto = status.reconcileReport(report({ by: 'auto', auto: true }), screen(status.STATE.IDLE), Date.now());
  assert.equal(auto.state, status.STATE.BLOCKED);
  assert.equal(auto.blockedAtPrompt, undefined, 'the hook\'s automatic report (a limit, a sign-in) is not the agent waiting');
  const asked = status.reconcileReport({ found: true, state: 'needs_you', by: 'agent', because: 'which one?', at: new Date().toISOString() }, screen(status.STATE.IDLE), Date.now());
  assert.equal(asked.blockedAtPrompt, undefined, 'needs_you waits on the person');
  assert.equal(idle.screenState, undefined, 'screenState stays the limit report\'s alone (chat.limitReleased reads it)');
});

function setupProject(name, agents) {
  const p = projects.create({ name });
  for (const a of agents) projects.addAgent(p.id, a);
  return p;
}
const only = (p) => projects.readAll().filter((x) => x.id === p.id);
const stored = (pid, n) => tasks.byNumber(projects.readAll().find((x) => x.id === pid), n);

/* Real fleet cards (test-support/fleet), copied out so a state can be set, and a deliver that records what it typed. */
function world(names) {
  const board = fleet.install(names.map((n) => fleet.agent(n, { state: 'idle' })), { strict: false });
  let roster;
  try { roster = names.map((n) => ({ ...board.card(n) })); } finally { board.restore(); }
  const typed = [];
  return {
    roster, typed,
    o: (projs, extra = {}) => ({
      projects: projs, roster, now: Date.now(), allowed: true, limit: { on: false }, sent: [], book: new Map(), idleSeen: new Map(),
      idleSince: () => Date.now() - 120e3, deliver: (s, text) => { typed.push({ s, text }); return { state: 'placed' }; }, DELIVERY: { PLACED: 'placed', UNCONFIRMED: 'unconfirmed' },
      ...extra,
    }),
  };
}

function wokenTask(name) {
  const p = setupProject(name, ['ann']);
  const t = tasks.create(p.id, { sentence: 'Pick up after the merge', who: 'ann' });
  tasks.setWake(p.id, t.number, { kind: 'pr', repo: 'octo/hello', number: 7 }, { by: 'ann' });
  tasks.saveWakeMet(p.id, t.number, stored(p.id, t.number).wake.setAt, { at: new Date().toISOString(), words: 'it was merged' });
  return { p, t };
}

test('#8669 follow-up: a holder blocked by its own report, at its prompt, is told the wake once', () => {
  const { p, t } = wokenTask('Blocked');
  const w = world(['ann']);
  Object.assign(w.roster[0], { state: 'blocked', blockedAtPrompt: true });
  const r = taskwake.sweep(w.o(only(p)));
  assert.equal(w.typed.length, 1, 'told');
  assert.equal(r.results[0].act, 'tell');
  assert.match(w.typed[0].text, /was waiting for PR #7 in octo\/hello to merge or close, and it was merged\./);
  assert.match(w.typed[0].text, / Your card still says you are blocked; if this was what you were waiting for, run kosmos report clear\.$/,
    'a blocked report outlives the turn it was made in, so the tell says how to end it');
  assert.deepEqual(stored(p.id, t.number).wakeTold, { who: 'ann', reached: true });
  taskwake.sweep(w.o(only(p)));
  assert.equal(w.typed.length, 1, 'once');
});

test('#8669 follow-up: an idle holder\'s tell does not mention a blocked report', () => {
  const { p } = wokenTask('IdleText');
  const w = world(['ann']);
  taskwake.sweep(w.o(only(p)));
  assert.equal(w.typed.length, 1, 'CONTROL: the idle holder is told');
  assert.doesNotMatch(w.typed[0].text, /report clear/);
});

test('#8669 follow-up: a blocked holder whose screen is busy, remembered, or switched off is still held', () => {
  const { p } = wokenTask('Held');
  const w = world(['ann']);
  const held = (fields) => {
    Object.assign(w.roster[0], { state: 'blocked', blockedAtPrompt: true, screenRead: undefined, swarm: undefined }, fields);
    if (w.roster[0].screenRead === undefined) delete w.roster[0].screenRead;
    const r = taskwake.sweep(w.o(only(p)));
    assert.equal(w.typed.length, 0, JSON.stringify(fields));
    assert.equal(r.results[0].because, 'the holder is not idle, or cannot be typed into');
  };
  held({ blockedAtPrompt: false });                    // a turn is running, or the hook's own report
  held({ screenRead: 'remembered' });                  // a held screen reading waits for a fresh look (#5949)
  held({ swarm: { active: false } });                  // switched off here
  held({ state: 'needs_you', blockedAtPrompt: true }); // only blocked carries it; needs_you waits on the person
  assert.equal(taskwake.tellableCard({ ...w.roster[0], state: 'blocked', blockedAtPrompt: true, isNamedOurs: false }), false, 'not our agent');
});

test('#8669 follow-up: a blocked holder just seen at its prompt waits to settle, as an idle one does', () => {
  const { p } = wokenTask('Settle');
  const w = world(['ann']);
  Object.assign(w.roster[0], { state: 'blocked', blockedAtPrompt: true });
  const seen = new Map();
  // The server's idleSince reads only a reported idle, so a blocked card settles on the sweep's own first sighting.
  let r = taskwake.sweep(w.o(only(p), { idleSince: () => null, idleSeen: seen }));
  assert.equal(r.results[0].because, 'the holder has only just come to its prompt');
  r = taskwake.sweep(w.o(only(p), { idleSince: () => null, idleSeen: seen, now: Date.now() + 55e3 }));
  assert.equal(w.typed.length, 1, 'told once it has sat at the prompt past the settle time');
});
