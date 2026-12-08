'use strict';

/**
 * kosmos#10009 review 2: a stalled delivery ("Messages stuck") reads red on a project's member row as on the agent's
 * own page, so the engine judges it like any other red: the member carries it (tie-gated), and status.needsPerson already
 * counts it (needsYouReason 'delivery_stall'), so it lights the Issue pill in a live room and a room silent for a day quiets it.
 *
 *   node --test engine/projects-stall-10009.test.js
 *
 * Sandbox first, before any require (engine/projects-needsquiet-6341.test.js's harness).
 */
require('../test-support/tmpscope');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-stall-10009-'));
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
const HOUR = 60 * 60 * 1000;
const ago = (ms) => new Date(Date.now() - ms).toISOString();
function roomPost(projectId, at = new Date().toISOString()) {
  fs.appendFileSync(LOG(), JSON.stringify({ kind: 'post', id: 'p' + Math.random().toString(36).slice(2), from: 'zed10009', project: projectId, to: [], text: 'on it', outcomes: {}, at }) + '\n');
}
function setStored(id, fields) {
  const all = projects.readAll();
  const at = all.findIndex((x) => x.id === id);
  all[at] = { ...all[at], ...fields };
  projects.writeAll(all);
}
const one = (roster, id) => projects.list(roster).find((p) => p.id === id);
const member = (r, name) => r.agents.find((m) => m.sessionName === name);
// A stalled delivery is the board card's own field (engine/status.js deliveryStallOf), put on a real fleet card.
const STALL = { since: new Date(Date.now() - 10 * 60 * 1000).toISOString(), count: 2, lastWhy: 'turn' };   // an ISO time, as status.js sends it
const stalled = (name, more) => cards([fleet.agent(name, { state: 'idle' })]).map((c) => ({ ...c, deliveryStall: STALL, ...more }));

test('kosmos#10009: a stalled delivery is carried on the member, and a room silent for a day quiets it', () => {
  reset();
  const p = projects.create({ name: 'Stall', folder: folder('stall'), agents: ['st09'] });
  setStored(p.id, { createdAt: ago(48 * HOUR) });
  const roster = stalled('st09');
  let m = member(one(roster, p.id), 'st09');
  assert.deepEqual(m.deliveryStall, STALL, 'the member does not carry the stall, so the engine cannot judge the row\'s red');
  assert.equal(m.needsYouHere, null);
  assert.deepEqual(m.needsYouQuiet, { reason: 'delivery_stall', because: 'inactive' }, 'a stall drawn red on a silent project is not quieted (#6341)');
  roomPost(p.id, ago(HOUR));
  m = member(one(roster, p.id), 'st09');
  assert.equal(m.needsYouQuiet, null, 'CONTROL: a live room shows it');
  assert.equal(m.needsYouHere, 'delivery_stall', 'a live room does not count it, so a red row would sit under a calm Issue pill (#5688)');
});

test('kosmos#10009 control: the same idle agent with no stall is not red anywhere, so nothing is quieted', () => {
  reset();
  const p = projects.create({ name: 'Calm', folder: folder('calm'), agents: ['ca09'] });
  setStored(p.id, { createdAt: ago(48 * HOUR) });
  const roster = cards([fleet.agent('ca09', { state: 'idle' })]);
  const m = member(one(roster, p.id), 'ca09');
  assert.equal(m.deliveryStall, null);
  assert.equal(m.needsYouQuiet, null);
});

test('kosmos#10009: a stall on a window Kosmos cannot tie to the agent is not carried (the tied gate, as state)', () => {
  reset();
  const p = projects.create({ name: 'Untied', folder: folder('untied'), agents: ['un09'] });
  const roster = stalled('un09', { isNamedOurs: false });
  assert.equal(member(one(roster, p.id), 'un09').deliveryStall, null);
});

test('kosmos#10009 review 3: a stall is its own reason, so a dismissal of it holds while it stands and hides nothing else', () => {
  reset();
  const p = projects.create({ name: 'Dismiss', folder: folder('dismiss'), agents: ['ds09'] });
  roomPost(p.id);
  const roster = stalled('ds09');
  const key = member(one(roster, p.id), 'ds09').needsYouKey;
  assert.equal(key, 'delivery_stall', 'the stall is not its own reason (a Dismiss would be stored as "other")');
  assert.deepEqual(projects.dismissNeeds(p.id, 'ds09', key), { ds09: key });
  const r = one(roster, p.id);
  assert.equal(r.summary.needsYou, 0, 'a dismissed stall still counted');
  assert.deepEqual(member(r, 'ds09').needsYouQuiet, { reason: 'delivery_stall', because: 'dismissed' });
  /* A different condition (a crash loop) is news, not hidden behind the stall's dismissal. */
  const looping = cards([fleet.agent('ds09', { state: 'working' })]).map((c) => ({ ...c, crashLoop: { looping: true, count: 4 } }));
  assert.equal(member(one(looping, p.id), 'ds09').needsYouHere, 'crash_loop', 'the stall\'s dismissal hid a different reason');
});

test('kosmos#10009 (rebase review): a raised give-up or a refused kosmos command wins over a stalled delivery, in that order', () => {
  reset();
  const p = projects.create({ name: 'Both', folder: folder('both'), agents: ['bo09'] });
  roomPost(p.id);
  const ownBound = (cls) => ({ raised: true, items: [{ cls }] });
  assert.equal(member(one(stalled('bo09'), p.id), 'bo09').needsYouHere, 'delivery_stall', 'CONTROL: the stall alone is its own reason');
  assert.equal(member(one(stalled('bo09', { ownBound: ownBound('gaveup') }), p.id), 'bo09').needsYouHere, 'own_bound', 'a give-up beside a stall');
  assert.equal(member(one(stalled('bo09', { ownBound: ownBound('kosrefused') }), p.id), 'bo09').needsYouHere, 'kos_refused', 'a refused kosmos command beside a stall (kosmos#10454)');
});

test('kosmos#10009 rebase review 4: an "elsewhere" dismissal made while present does not quiet the member once it is off the live roster', () => {
  reset();
  const p = projects.create({ name: 'Away', folder: folder('away'), agents: ['aw09'] });
  roomPost(p.id);   // a live room, so the silent-room arm stays out of it
  projects.dismissNeeds(p.id, 'aw09', 'elsewhere');
  const here = member(one(cards([fleet.agent('aw09', { state: 'idle' })]), p.id), 'aw09');
  assert.equal(here.present, true);
  assert.deepEqual(here.needsYouQuiet, { reason: 'elsewhere', because: 'dismissed' }, 'CONTROL: while present, the dismissal holds');
  const gone = member(one(cards([]), p.id), 'aw09');   // stopped: on the board poll's offline rows only
  assert.equal(gone.present, false);
  assert.equal(gone.needsYouQuiet, null, 'an old dismissal hid a stopped member whose card the page now draws red');
});

test('kosmos#10009 review 5: a member the live roster lacks (a stopped agent) is quiet in a room silent for a day, and not in a live one', () => {
  reset();
  const p = projects.create({ name: 'Gone', folder: folder('gone'), agents: ['gn09'] });
  setStored(p.id, { createdAt: ago(48 * HOUR) });
  const roster = cards([]);   // the live roster has no card for it: it is on the board poll's offline rows only
  let m = member(one(roster, p.id), 'gn09');
  assert.equal(m.present, false, 'fixture: the member is not on the live roster');
  assert.deepEqual(m.needsYouQuiet, { reason: 'elsewhere', because: 'inactive' }, 'an absent member is marked quiet IF its card is red (the engine cannot see the card); a silent room did not quiet it');
  roomPost(p.id, ago(HOUR));
  m = member(one(roster, p.id), 'gn09');
  assert.equal(m.needsYouQuiet, null, 'CONTROL: a live room leaves it to its card');
});
