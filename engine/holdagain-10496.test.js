'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#4273: CI fails a run that leaves them)

/**
 * kosmos#10496: a wait with no natural end gets a date that makes it come due. The date already exists as a hold's
 * condition (`kosmos task hold ... --until <date>`, #7180); this card (1) tells every member about it in its
 * instructions, and (2) has the line sent when that date passes offer the command that sets a NEW date, so a hold that
 * stays on does not go back to waiting with none. Holding again with only --until keeps the reason, the
 * for-the-person mark and its suggested answer, which is why that command is safe to offer.
 *
 * ⚠️ SANDBOX BOTH ROOTS BEFORE REQUIRING anything that reads them.
 *
 *   node --test engine/holdagain-10496.test.js
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

process.env.AGENT_WORKFORCE_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-ha-data-'));
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-ha-proj-'));
const FLEET_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-ha-fleet-'));
process.env.AGENT_WORKFORCE_WORKERS = path.join(FLEET_ROOT, 'workers');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(FLEET_ROOT, 'claude.json');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(FLEET_ROOT, 'launch');

const test = require('node:test');
const assert = require('node:assert/strict');
const projects = require('../engine/projects');
const tasks = require('../engine/tasks');
const hs = require('../engine/holdstale');
const fleet = require('../test-support/fleet');
test.after(() => { try { fleet.restore(); } catch { /* best effort */ } fs.rmSync(FLEET_ROOT, { recursive: true, force: true }); });
const BASE = fleet.install(['ada', 'rex'].map((n) => fleet.agent(n, { state: 'idle' }))).agents;
const sessionOf = (name) => (BASE.find((c) => (c.sessionName || '').startsWith(name)) || {}).sessionName;
const ADA = sessionOf('ada');
const REX = sessionOf('rex');

const HOUR = 3600000;
const stored = (id, n) => tasks.byNumber(projects.readAll().find((x) => x.id === id), n);
const AGAIN = /give it a new date to ask again: kosmos task hold /;

function fixture() {
  const p = projects.create({ name: 'Supplier ' + Math.random().toString(36).slice(2) });
  const a = tasks.create(p.id, { sentence: 'Order the parts' }).number;
  projects.mutate(p.id, (x) => ({ ...x, agents: [ADA, REX], tasks: x.tasks.map((t) => ({ ...t, who: REX })) }));
  return { id: p.id, a };
}

const item = (over = {}) => ({
  projectId: 'supplier', project: 'Supplier', n: 4, sentence: 'Order the parts', owner: REX, holdAt: Date.now() - 3 * HOUR,
  byPerson: false, posts: 0, met: '2026-12-15T00:00:00.000Z', ...over,
});

test('#10496 the line sent when a hold\'s date passes offers the command that sets a new one', () => {
  const now = Date.now();
  const line = hs.tellText([item()], now);
  assert.match(line, /and that has now happened/, 'CONTROL: this is the met line');
  assert.match(line, /If it should stay on hold, say why on the task, and give it a new date to ask again: kosmos task hold supplier 4 --until <date>\.$/);
  // A hold for the person is the owner's own hold too, so it is offered as well.
  assert.match(hs.tellText([item({ forPerson: true })], now), AGAIN);
});

test('#10496 several held tasks in one line name the project, not a guessed task number', () => {
  const now = Date.now();
  const line = hs.tellText([item(), item({ n: 7, sentence: 'Book the courier' })], now);
  assert.match(line, /If one should stay on hold, say why on that task, and give it a new date to ask again: kosmos task hold supplier <task-number> --until <date>\.$/);
});

test('#10496 the person\'s own hold is never offered a new date by an agent', () => {
  const now = Date.now();
  const theirs = hs.tellText([item({ byPerson: true })], now);
  assert.match(theirs, /ask the person to take #4 off hold/, 'CONTROL: this is the person\'s hold');
  assert.doesNotMatch(theirs, AGAIN, 'an agent was told to re-date the person\'s hold');
  assert.match(theirs, /If it should stay on hold, say why on the task\.$/);
  // One of the person's holds in a line with the owner's own: no offer, since it would read as covering both.
  assert.doesNotMatch(hs.tellText([item(), item({ n: 7, byPerson: true })], now), AGAIN);
});

test('#10496 the posts line is unchanged: it is about work going on, not a date', () => {
  const now = Date.now();
  const line = hs.tellText([item({ met: undefined, posts: 3 })], now);
  assert.match(line, /posted 3 times/, 'CONTROL: this is the posts line');
  assert.doesNotMatch(line, AGAIN);
});

test('#10496 the offered command is safe: holding again with only --until keeps the reason, the mark and the answer', () => {
  const f = fixture();
  const first = new Date(Date.now() + 2 * 24 * HOUR).toISOString();
  const later = new Date(Date.now() + 9 * 24 * HOUR).toISOString();
  tasks.setOnHold(f.id, f.a, true, { until: { at: first }, because: 'waiting on the landlord', forPerson: true, suggest: 'yes, sign it' });
  const before = stored(f.id, f.a);
  assert.equal(before.onHoldForPerson, true, 'CONTROL: the fixture hold waits on the person');
  tasks.setOnHold(f.id, f.a, true, { until: { at: later } });
  const after = stored(f.id, f.a);
  assert.equal(Date.parse(after.onHoldUntil.at), Date.parse(later), 'the new date was not stored');
  assert.equal(after.onHoldBecause, 'waiting on the landlord', 'the reason was lost');
  assert.equal(after.onHoldForPerson, true, 'the for-the-person mark was lost');
  assert.equal(after.onHoldSuggest, 'yes, sign it', 'the suggested answer was lost');
});

test('#10496 every member\'s instructions tell it how to give a hold a date to ask again', () => {
  const f = fixture();
  const text = String(projects.blockBody(projects.readAll().filter((x) => x.id === f.id), REX));
  assert.match(text, /When a hold has no natural end, give it a date to ask again: `--until <date>`/);
  assert.match(text, /passes, Kosmos asks you whether it should still wait\./);
  // CONTROL: the sentence sits with the other hold instructions, after --suggest.
  assert.ok(text.indexOf('--until <date>') > text.indexOf('--suggest'), 'the date sentence is not beside the other hold instructions');
});
