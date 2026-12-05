'use strict';

/**
 * kosmos#10009 review 2: a stalled delivery ("Messages stuck") reads red on a project's member row as on the agent's
 * own page, so the engine judges it like any other red: the member carries it (tie-gated), and status.needsPerson already
 * counts it (needsYouReason 'other'), so it lights the Issue pill in a live room and a room silent for a day quiets it.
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
const STALL = { since: Date.now() - 10 * 60 * 1000, count: 2, lastWhy: 'turn' };
const stalled = (name, more) => cards([fleet.agent(name, { state: 'idle' })]).map((c) => ({ ...c, deliveryStall: STALL, ...more }));

test('kosmos#10009: a stalled delivery is carried on the member, and a room silent for a day quiets it', () => {
  reset();
  const p = projects.create({ name: 'Stall', folder: folder('stall'), agents: ['st09'] });
  setStored(p.id, { createdAt: ago(48 * HOUR) });
  const roster = stalled('st09');
  let m = member(one(roster, p.id), 'st09');
  assert.deepEqual(m.deliveryStall, STALL, 'the member does not carry the stall, so the engine cannot judge the row\'s red');
  assert.equal(m.needsYouHere, null);
  assert.deepEqual(m.needsYouQuiet, { reason: 'other', because: 'inactive' }, 'a stall drawn red on a silent project is not quieted (#6341)');
  roomPost(p.id, ago(HOUR));
  m = member(one(roster, p.id), 'st09');
  assert.equal(m.needsYouQuiet, null, 'CONTROL: a live room shows it');
  assert.equal(m.needsYouHere, 'other', 'a live room does not count it, so a red row would sit under a calm Issue pill (#5688)');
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
