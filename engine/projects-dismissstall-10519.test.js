'use strict';

/**
 * kosmos#10519 item 1: a dismissal of a higher-ranked reason (a give-up, a crash loop, ...) made BEFORE a stalled delivery
 * no longer hides the stall. The dismissal key carries the stall ('own_bound+delivery_stall'), and a dismissal made with the
 * stall also covers the same reason once the stall clears (one way only).
 *
 *   node --test engine/projects-dismissstall-10519.test.js
 *
 * Sandbox first, before any require (engine/projects-stall-10009.test.js's harness).
 */
require('../test-support/tmpscope');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-dismissstall-10519-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_SYSTEMD_DIR = path.join(process.env.AGENT_WORKFORCE_LAUNCH, 'systemd', 'user');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'kosmos-projects');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const projects = require('./projects');
const store = require('./store');
const fleet = require('../test-support/fleet');

const WORK = path.join(SANDBOX, 'work');
fs.mkdirSync(WORK, { recursive: true });
const folder = (name) => { const d = path.join(WORK, name); fs.mkdirSync(d, { recursive: true }); return d; };
const LOG = () => path.join(store.ROOT, 'messages.jsonl');
function reset() {
  try { fs.rmSync(projects.file()); } catch { /* nothing written yet */ }
  try { fs.rmSync(LOG()); } catch { /* no log yet */ }
}
function cards(specs) {
  const board = fleet.install(specs);
  try { return board.agents; } finally { board.restore(); }
}
function roomPost(projectId, at = new Date().toISOString()) {
  fs.appendFileSync(LOG(), JSON.stringify({ kind: 'post', id: 'p' + Math.random().toString(36).slice(2), from: 'zed10519', project: projectId, to: [], text: 'on it', outcomes: {}, at }) + '\n');
}
const one = (roster, id) => projects.list(roster).find((p) => p.id === id);
const member = (r, name) => r.agents.find((m) => m.sessionName === name);
const stored = (id) => projects.readAll().find((p) => p.id === id);
const STALL = { since: new Date(Date.now() - 10 * 60 * 1000).toISOString(), count: 2, lastWhy: 'turn' };
const GIVE_UP = { raised: true, items: [{ cls: 'gaveup' }] };
// The same agent, a give-up raised, with or without a stalled delivery beside it (real fleet cards, as the 10009 tests).
const givenUp = (name, stall) => cards([fleet.agent(name, { state: 'idle' })]).map((c) => ({ ...c, ownBound: GIVE_UP, ...(stall ? { deliveryStall: STALL } : {}) }));

test('kosmos#10519: a give-up dismissed BEFORE a stall no longer hides the stall', () => {
  reset();
  const p = projects.create({ name: 'Before', folder: folder('before'), agents: ['bf19'] });
  roomPost(p.id);
  // The give-up alone: its key is the bare reason, and dismissing it quiets it (CONTROL: the old behaviour stands).
  const alone = member(one(givenUp('bf19', false), p.id), 'bf19');
  assert.equal(alone.needsYouHere, 'own_bound');
  assert.equal(alone.needsYouKey, 'own_bound');
  projects.dismissNeeds(p.id, 'bf19', 'own_bound');
  assert.deepEqual(member(one(givenUp('bf19', false), p.id), 'bf19').needsYouQuiet, { reason: 'own_bound', because: 'dismissed' }, 'CONTROL: the bare dismissal must still quiet the give-up alone');
  // Now messages stop getting through while the give-up stands: that is news, and is shown.
  const r = one(givenUp('bf19', true), p.id);
  const m = member(r, 'bf19');
  assert.equal(m.needsYouHere, 'own_bound', 'the stalled delivery stayed hidden behind the give-up\'s older dismissal (#10519)');
  assert.equal(m.needsYouQuiet, null);
  assert.equal(m.needsYouKey, 'own_bound+delivery_stall', 'the key does not carry the stall, so a Dismiss would hide the next one too');
  assert.equal(r.summary.needsYou, 1);
});

test('kosmos#10519: a dismissal made WITH the stall holds while both stand, still holds once the stall clears, and is not swept', () => {
  reset();
  const p = projects.create({ name: 'With', folder: folder('with'), agents: ['wi19'] });
  roomPost(p.id);
  const key = member(one(givenUp('wi19', true), p.id), 'wi19').needsYouKey;
  assert.deepEqual(projects.dismissNeeds(p.id, 'wi19', key), { wi19: 'own_bound+delivery_stall' });
  let r = one(givenUp('wi19', true), p.id);
  assert.equal(r.summary.needsYou, 0, 'a dismissed give-up-with-stall still counted');
  assert.deepEqual(member(r, 'wi19').needsYouQuiet, { reason: 'own_bound', because: 'dismissed' });
  // Messages flow again; the give-up the person dismissed must not come back.
  r = one(givenUp('wi19', false), p.id);
  assert.equal(r.summary.needsYou, 0, 'the give-up the person had dismissed came back when the stall cleared');
  assert.deepEqual(member(r, 'wi19').needsYouQuiet, { reason: 'own_bound', because: 'dismissed' });
  assert.equal(stored(p.id).needsDismissed.wi19, 'own_bound+delivery_stall', 'the sweep dropped a dismissal that still covers the reason');
  assert.equal((stored(p.id).needsDismissGone || {}).wi19, undefined, 'the sweep started the gone clock on a covered reason');
});

test('kosmos#10519 review 1: a bare dismissal shows the stall but is not swept by it, so the give-up stays dismissed when the stall clears', () => {
  reset();
  const p = projects.create({ name: 'Long', folder: folder('long'), agents: ['lg19'] });
  roomPost(p.id);
  projects.dismissNeeds(p.id, 'lg19', 'own_bound');
  // The stall arrives: shown (the point of the card), but the person's dismissal of the give-up is not on the gone clock.
  const r = one(givenUp('lg19', true), p.id);
  assert.equal(member(r, 'lg19').needsYouHere, 'own_bound', 'CONTROL: the stall must still be shown');
  assert.equal(stored(p.id).needsDismissed.lg19, 'own_bound', 'the sweep dropped the bare dismissal');
  assert.equal((stored(p.id).needsDismissGone || {}).lg19, undefined, 'the sweep started the gone clock, so a stall past 10 minutes drops the dismissal');
  // Messages flow again: the give-up the person dismissed stays dismissed.
  assert.deepEqual(member(one(givenUp('lg19', false), p.id), 'lg19').needsYouQuiet, { reason: 'own_bound', because: 'dismissed' });
});

test('kosmos#10519: the cover is one way and only for the same reason', () => {
  reset();
  const p = projects.create({ name: 'Oneway', folder: folder('oneway'), agents: ['ow19'] });
  roomPost(p.id);
  projects.dismissNeeds(p.id, 'ow19', 'own_bound+delivery_stall');
  // A different reason with a stall (a crash loop) is news, not hidden behind the give-up's dismissal.
  const looping = cards([fleet.agent('ow19', { state: 'working' })]).map((c) => ({ ...c, crashLoop: { looping: true, count: 4 }, deliveryStall: STALL }));
  const m = member(one(looping, p.id), 'ow19');
  assert.equal(m.needsYouHere, 'crash_loop', 'the give-up\'s dismissal hid a crash loop');
  assert.equal(m.needsYouKey, 'crash_loop+delivery_stall');
});

test('kosmos#10519: unchanged where the stall is not under a graver reason (the stall alone, a question)', () => {
  reset();
  const p = projects.create({ name: 'Same', folder: folder('same'), agents: ['sa19'] });
  roomPost(p.id);
  const alone = cards([fleet.agent('sa19', { state: 'idle' })]).map((c) => ({ ...c, deliveryStall: STALL }));
  assert.equal(member(one(alone, p.id), 'sa19').needsYouKey, 'delivery_stall', 'the stall alone keeps its own key (#10009)');
  // A stall under the agent's own question about this project: the key stays the question's words, no suffix.
  const asking = cards([fleet.agent('sa19', { state: 'needs_you' })])
    .map((c) => ({ ...c, stateProject: p.id, because: 'may I push?', stateReportedBy: 'agent', deliveryStall: STALL }));
  const q = member(one(asking, p.id), 'sa19');
  assert.equal(q.needsYouHere, 'question', 'CONTROL: the fixture is not a question about this project');
  assert.equal(q.needsYouKey, 'question:may I push?');
});

test('kosmos#10519: dismissNeeds takes <reason>+delivery_stall only for the reasons that can carry it', () => {
  reset();
  const p = projects.create({ name: 'Keys', folder: folder('keys'), agents: ['ky19'] });
  for (const ok of ['crash_loop', 'own_bound', 'kos_refused']) {
    assert.deepEqual(projects.dismissNeeds(p.id, 'ky19', ok + '+delivery_stall'), { ky19: ok + '+delivery_stall' }, ok);
  }
  // Reasons that never stand beside a stall (status.deliveryStallOf marks idle or working cards only) get no compound.
  for (const bad of ['trust+delivery_stall', 'gave_up+delivery_stall', 'stuck_auth+delivery_stall',
    'delivery_stall+delivery_stall', 'other+delivery_stall', 'stuck_rate+delivery_stall', 'elsewhere+delivery_stall',
    'own_bound+delivery_stall+delivery_stall', 'nonsense+delivery_stall', '+delivery_stall', 'own_bound+other']) {
    assert.throws(() => projects.dismissNeeds(p.id, 'ky19', bad), /not a reason a project shows/, bad + ' was accepted');
  }
  // Every older key is still taken exactly as before.
  for (const ok of ['own_bound', 'delivery_stall', 'elsewhere', 'question:may I push?']) {
    assert.deepEqual(projects.dismissNeeds(p.id, 'ky19', ok), { ky19: ok }, ok);
  }
});
