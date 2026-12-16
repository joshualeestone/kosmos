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
function setStored(id, fields) {
  const all = projects.readAll();
  const at = all.findIndex((x) => x.id === id);
  all[at] = { ...all[at], ...fields };
  projects.writeAll(all);
}
const MIN = 60 * 1000;
const ago = (ms) => new Date(Date.now() - ms).toISOString();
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
  assert.equal(m.needsYouHere, 'delivery_stall', 'the stalled delivery stayed hidden behind the give-up\'s older dismissal (#10519)');
  assert.equal(m.needsYouQuiet, null);
  assert.equal(m.needsYouKey, 'own_bound+delivery_stall', 'the key does not carry the stall, so a Dismiss would hide the next one too');
  assert.equal(r.summary.needsYou, 1);
});

test('kosmos#10519: a dismissal made WITH the stall holds while both stand, and still holds once the stall clears (for every reason that can carry it)', () => {
  const beside = {
    own_bound: (name, stall) => givenUp(name, stall),
    kos_refused: (name, stall) => cards([fleet.agent(name, { state: 'idle' })]).map((c) => ({ ...c, ownBound: { raised: true, items: [{ cls: 'kosrefused' }] }, ...(stall ? { deliveryStall: STALL } : {}) })),
    crash_loop: (name, stall) => cards([fleet.agent(name, { state: 'working' })]).map((c) => ({ ...c, crashLoop: { looping: true, count: 4 }, ...(stall ? { deliveryStall: STALL } : {}) })),
  };
  for (const [reason, roster] of Object.entries(beside)) {
    reset();
    const name = 'wi' + reason.slice(0, 3);
    const p = projects.create({ name: 'With ' + reason, folder: folder('with-' + reason), agents: [name] });
    roomPost(p.id);
    const key = member(one(roster(name, true), p.id), name).needsYouKey;
    assert.equal(key, reason + '+delivery_stall', reason);
    projects.dismissNeeds(p.id, name, key);
    let r = one(roster(name, true), p.id);
    assert.equal(r.summary.needsYou, 0, reason + ': a dismissed reason-with-stall still counted');
    // Messages flow again; the reason the person dismissed must not come back.
    r = one(roster(name, false), p.id);
    assert.equal(r.summary.needsYou, 0, reason + ': the reason the person had dismissed came back when the stall cleared');
    assert.deepEqual(member(r, name).needsYouQuiet, { reason, because: 'dismissed' }, reason);
    assert.equal(stored(p.id).needsDismissed[name], key, reason + ': the dismissal was dropped as the stall cleared');
  }
});

test('kosmos#10519 review 2: once the stall has stayed gone for the gone window, a with-stall dismissal narrows to the reason, and a later stall is shown', () => {
  reset();
  const p = projects.create({ name: 'Narrow', folder: folder('narrow'), agents: ['nr19'] });
  roomPost(p.id);
  projects.dismissNeeds(p.id, 'nr19', 'own_bound+delivery_stall');
  // The stall clears: still quiet, and the gone clock starts (one read is not enough to narrow).
  one(givenUp('nr19', false), p.id);
  assert.equal(stored(p.id).needsDismissed.nr19, 'own_bound+delivery_stall', 'narrowed on the first read without a stall (a flicker would bring a dismissed stall back)');
  assert.ok(Number.isFinite(Date.parse((stored(p.id).needsDismissGone || {}).nr19)), 'the gone clock did not start when the stall cleared');
  // Gone past the window: narrowed to the bare reason, which still quiets the give-up.
  setStored(p.id, { needsDismissGone: { nr19: ago(11 * MIN) } });
  const after = member(one(givenUp('nr19', false), p.id), 'nr19');
  assert.equal(stored(p.id).needsDismissed.nr19, 'own_bound', 'the with-stall dismissal lasts for good, so a later stall stays hidden');
  assert.equal((stored(p.id).needsDismissGone || {}).nr19, undefined);
  assert.deepEqual(after.needsYouQuiet, { reason: 'own_bound', because: 'dismissed' }, 'the give-up came back when the dismissal narrowed');
  // A later, separate stall under the same give-up is news.
  const again = member(one(givenUp('nr19', true), p.id), 'nr19');
  assert.equal(again.needsYouHere, 'delivery_stall', 'a later stall stayed hidden behind the old with-stall dismissal');
  assert.equal(again.needsYouQuiet, null);
});

test('kosmos#10519 review 2: a stall back inside the gone window keeps the with-stall dismissal and stops its clock', () => {
  reset();
  const p = projects.create({ name: 'Flicker', folder: folder('flicker'), agents: ['fl19'] });
  roomPost(p.id);
  projects.dismissNeeds(p.id, 'fl19', 'own_bound+delivery_stall');
  setStored(p.id, { needsDismissGone: { fl19: ago(3 * MIN) } });
  const back = member(one(givenUp('fl19', true), p.id), 'fl19');
  assert.deepEqual(back.needsYouQuiet, { reason: 'own_bound', because: 'dismissed' }, 'a flicker brought back a stall the person had dismissed');
  assert.equal(stored(p.id).needsDismissed.fl19, 'own_bound+delivery_stall');
  assert.equal((stored(p.id).needsDismissGone || {}).fl19, undefined, 'the gone clock was not cleared when the stall came back');
});

test('kosmos#10519 review 1: a bare dismissal shows the stall but is not swept by it, so the give-up stays dismissed when the stall clears', () => {
  reset();
  const p = projects.create({ name: 'Long', folder: folder('long'), agents: ['lg19'] });
  roomPost(p.id);
  projects.dismissNeeds(p.id, 'lg19', 'own_bound');
  // The stall arrives: shown (the point of the card), but the person's dismissal of the give-up is not on the gone clock.
  const r = one(givenUp('lg19', true), p.id);
  assert.equal(member(r, 'lg19').needsYouHere, 'delivery_stall', 'CONTROL: the stall must still be shown');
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
  // SYNTHETIC: status.deliveryStallOf marks idle or working cards only, so a needs_you card never carries a stall today;
  // this pins needsDismissKey's question arm should that ever change.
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

test('kosmos#10519 review 3: the stall that breaks through a dismissed give-up is SAID as the stall; with nothing dismissed the graver reason is said', () => {
  reset();
  const p = projects.create({ name: 'Said', folder: folder('said'), agents: ['sd19'] });
  roomPost(p.id);
  // Nothing dismissed, both standing: the graver reason is said, as #10009 decided (CONTROL: that rule is unchanged).
  const both = member(one(givenUp('sd19', true), p.id), 'sd19');
  assert.equal(both.needsYouHere, 'own_bound', 'CONTROL: with nothing dismissed, the give-up must still be the reason said');
  // The give-up dismissed, then messages stop: what is news is the stall, so that is what is said, keyed to cover both.
  projects.dismissNeeds(p.id, 'sd19', 'own_bound');
  const after = member(one(givenUp('sd19', true), p.id), 'sd19');
  assert.equal(after.needsYouHere, 'delivery_stall', 'the notice repeats the give-up sentence the person already dismissed');
  assert.equal(after.needsYouKey, 'own_bound+delivery_stall', 'one Dismiss must cover both halves');
  projects.dismissNeeds(p.id, 'sd19', after.needsYouKey);
  assert.equal(member(one(givenUp('sd19', true), p.id), 'sd19').needsYouHere, null, 'the with-stall Dismiss did not quiet it');
});

test('kosmos#10519 review 3: a with-stall dismissal covers the stall once the give-up clears, then narrows to the stall, so a later give-up is shown', () => {
  reset();
  const p = projects.create({ name: 'Other half', folder: folder('otherhalf'), agents: ['oh19'] });
  roomPost(p.id);
  const stallOnly = () => cards([fleet.agent('oh19', { state: 'idle' })]).map((c) => ({ ...c, deliveryStall: STALL }));
  projects.dismissNeeds(p.id, 'oh19', 'own_bound+delivery_stall');
  // The give-up clears; messages are still stuck. The person saw and dismissed the stall: it stays quiet.
  const quietNow = member(one(stallOnly(), p.id), 'oh19');
  assert.deepEqual(quietNow.needsYouQuiet, { reason: 'delivery_stall', because: 'dismissed' }, 'the stall the person dismissed came back when the give-up cleared');
  assert.equal(stored(p.id).needsDismissed.oh19, 'own_bound+delivery_stall', 'narrowed on one read');
  // The give-up stays gone past the window: narrowed to the stall alone.
  setStored(p.id, { needsDismissGone: { oh19: ago(11 * MIN) } });
  one(stallOnly(), p.id);
  assert.equal(stored(p.id).needsDismissed.oh19, 'delivery_stall', 'the with-stall dismissal did not narrow to the half that stands');
  // A later give-up beside the stall is news.
  assert.notEqual(member(one(givenUp('oh19', true), p.id), 'oh19').needsYouHere, null, 'a later give-up stayed hidden behind the old with-stall dismissal');
});

test('kosmos#10519 review 4: a dismissed stall is not swept by a give-up raised beside it, so it stays dismissed once the give-up clears', () => {
  reset();
  const p = projects.create({ name: 'Mirror', folder: folder('mirror'), agents: ['mr19'] });
  roomPost(p.id);
  const stallOnly = () => cards([fleet.agent('mr19', { state: 'idle' })]).map((c) => ({ ...c, deliveryStall: STALL }));
  projects.dismissNeeds(p.id, 'mr19', 'delivery_stall');
  // A give-up is raised beside the stall: that is news, and shown (CONTROL), but the stall's dismissal is not on a clock.
  assert.equal(member(one(givenUp('mr19', true), p.id), 'mr19').needsYouHere, 'own_bound', 'CONTROL: the give-up raised beside the stall must be shown');
  assert.equal(stored(p.id).needsDismissed.mr19, 'delivery_stall', 'the sweep dropped the stall\'s dismissal');
  assert.equal((stored(p.id).needsDismissGone || {}).mr19, undefined, 'the sweep started the gone clock on the dismissed stall');
  // The give-up clears; messages are still stuck: the stall the person dismissed stays dismissed.
  assert.deepEqual(member(one(stallOnly(), p.id), 'mr19').needsYouQuiet, { reason: 'delivery_stall', because: 'dismissed' });
});

test('kosmos#10519 review 5 GUARD: only idle or working cards carry a stall, which is why STALL_COMPOUNDABLE leaves out trust, gave_up and stuck_auth', () => {
  /* If status.deliveryStallOf ever marks a stall on another card state, the reasons that state produces must join
     STALL_COMPOUNDABLE in engine/projects.js, or an older bare dismissal of them would hide the stall again (the bug
     #10519 fixed) and nothing else would fail. This test is that alarm. */
  const status = require('./status');
  for (const [reason, state] of [['trust', 'needs_trust'], ['gave_up', 'connection_lost'], ['stuck_auth', 'auth_failed']]) {
    assert.equal(status.deliveryStallOf(null, { state }), null, reason + ': a ' + state + ' card can now carry a stall; add "' + reason + '" to STALL_COMPOUNDABLE');
  }
  const src = fs.readFileSync(path.join(__dirname, 'status.js'), 'utf8');
  const fn = src.slice(src.indexOf('function deliveryStallOf('), src.indexOf('function deliveryStallOf(') + 2000);
  assert.match(fn, /if \(st\.state !== STATE\.IDLE && st\.state !== STATE\.WORKING\) return null;/,
    'deliveryStallOf no longer admits only idle and working cards, or that line was reformatted (then a false alarm: update this match): review STALL_COMPOUNDABLE in engine/projects.js against the states it now admits');
});
