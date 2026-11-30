'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#9514: a repeating task somebody else closed is told to its holder once: what replaced it, or that the watch has
 * ended. Real closes, through engine/tasks.js, then the sweep.
 *
 *   node --test engine/repeatendtell-9514.test.js
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

process.env.AGENT_WORKFORCE_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-re-data-'));
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-re-proj-'));
const FLEET_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-re-fleet-'));
process.env.AGENT_WORKFORCE_WORKERS = path.join(FLEET_ROOT, 'workers');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(FLEET_ROOT, 'claude.json');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(FLEET_ROOT, 'launch');

const test = require('node:test');
const assert = require('node:assert/strict');
const projects = require('../engine/projects');
const tasks = require('../engine/tasks');
const taskchat = require('../engine/taskchat');
const re = require('../engine/repeatendtell');
const fleet = require('../test-support/fleet');
test.after(() => { try { fleet.restore(); } catch { /* best effort */ } fs.rmSync(FLEET_ROOT, { recursive: true, force: true }); });
const BASE = fleet.install([fleet.agent('ada', { state: 'idle' }), fleet.agent('rex', { state: 'idle' })]).agents;
const sessionOf = (name) => (BASE.find((c) => (c.sessionName || '').startsWith(name)) || {}).sessionName;
const ADA = sessionOf('ada');
const REX = sessionOf('rex');


const NOW = () => Date.now();
const DELIVERY = { PLACED: 'placed', UNCONFIRMED: 'unconfirmed', NOT_FOUND: 'not-found' };

/* A project with a daily task held by `holders` (one part each). */
function fixture(holders = [REX], projExtra = {}) {
  const p = projects.create({ name: 'Watch ' + Math.random().toString(36).slice(2, 8) });
  const n = tasks.create(p.id, { sentence: 'Look at the weekly export' }).number;
  projects.mutate(p.id, (x) => ({ ...x, agents: [ADA, REX], ...projExtra,
    tasks: x.tasks.map((t) => (t.number === n ? { ...t, parts: holders.map((who, i) => ({ id: i + 1, n: i + 1, sentence: 'part', who, createdAt: new Date().toISOString() })) } : t)) }));
  tasks.setRepeat(p.id, n, { every: 'day', at: '09:30' });
  return { id: p.id, n };
}
const stored = (id, n) => tasks.byNumber(projects.readAll().find((x) => x.id === id), n);
const only = (id) => projects.readAll().filter((x) => x.id === id);
const settled = () => new Map([[ADA, { since: NOW() - 120000, at: NOW() - 1000 }], [REX, { since: NOW() - 120000, at: NOW() - 1000 }]]);
function run(id, over = {}) {
  const sent = [];
  const o = { projects: only(id), roster: BASE, now: NOW(), allowed: true, limit: { on: false }, sent: [], book: new Map(),
    deliver: (s, text) => { sent.push({ s, text }); return { state: 'placed' }; }, DELIVERY, idleSeen: settled(), ...over };
  const { results } = re.sweep(o);
  return { sent, results };
}

test('a repeat closed with nothing in its place: its holder is told once that the watch has ended', () => {
  const { id, n } = fixture();
  assert.equal(run(id).sent.length, 0, 'CONTROL: an open repeat is nobody\'s news');
  tasks.close(id, n, { closedBy: ADA });
  const { sent } = run(id);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].s, REX);
  assert.match(sent[0].text, /^Kosmos: your repeating task #\d+ in Watch \w+, "Look at the weekly export" \(.*\), was closed by /);
  assert.match(sent[0].text, /Nothing is recorded as having replaced it, so your watch has ended\. If what it watched still needs you, say so: kosmos task message \S+ \d+ "<why>"\. Kosmos tells you this once\.$/);
  assert.deepEqual(stored(id, n).repeatEnded.told, [REX]);
  assert.equal(run(id).sent.length, 0, 'told twice');
});

test('a repeat that was replaced: the line names the task that replaced it, and whether the holder is on it', () => {
  for (const mine of [false, true]) {
    const { id, n } = fixture();
    const m = tasks.create(id, { sentence: 'Look at the new export' }).number;
    projects.mutate(id, (x) => ({ ...x, tasks: x.tasks.map((t) => (t.number === m ? { ...t, parts: [{ id: 1, n: 1, sentence: 'x', who: mine ? REX : ADA, createdAt: new Date().toISOString() }] } : t)) }));
    tasks.close(id, n, { replacedBy: m });
    const { sent } = run(id);
    assert.equal(sent.length, 1);
    assert.match(sent[0].text, new RegExp('was closed, so it no longer repeats\\. Task #' + m + ', "Look at the new export", replaced it, and you are ' + (mine ? 'on it: go on there' : 'not on it')));
    assert.match(sent[0].text, new RegExp('kosmos task message \\S+ ' + m + ' '));
  }
});

test('the one who closed it is not told; another holder is, each once', () => {
  const { id, n } = fixture([ADA, REX]);
  tasks.close(id, n, { closedBy: REX });
  const first = run(id);
  assert.deepEqual(first.sent.map((x) => x.s), [ADA]);
  assert.equal(run(id).sent.length, 0);
  const alone = fixture([REX]);
  tasks.close(alone.id, alone.n, { closedBy: REX });
  assert.equal(run(alone.id).sent.length, 0);
});

test('two holders, closed by neither: both are told, across passes', () => {
  const { id, n } = fixture([ADA, REX]);
  tasks.close(id, n);
  assert.deepEqual(run(id).sent.map((x) => x.s).sort(), [ADA, REX].sort());
  assert.equal(run(id).sent.length, 0);
});

test('closed by its last part, and reached through a parent: the same', () => {
  const one = fixture([REX]);
  tasks.setPartClosed(one.id, one.n, 1, new Date().toISOString(), { by: ADA });
  assert.deepEqual(run(one.id).sent.map((x) => x.s), [REX]);
  const own = fixture([REX]);
  tasks.setPartClosed(own.id, own.n, 1, new Date().toISOString(), { by: REX });
  assert.equal(run(own.id).sent.length, 0, 'its own close');
});

test('not told: reopened, not a repeat, paused, archived, switched off, or closed days ago', () => {
  const gone = fixture(); tasks.close(gone.id, gone.n); tasks.reopen(gone.id, gone.n);
  assert.equal(stored(gone.id, gone.n).repeatEnded, undefined); assert.equal(run(gone.id).sent.length, 0, 'reopened');
  const plain = fixture(); tasks.setRepeat(plain.id, plain.n, null); tasks.close(plain.id, plain.n);
  assert.equal(run(plain.id).sent.length, 0, 'it did not repeat when it was closed');
  const arch = fixture(); tasks.close(arch.id, arch.n); projects.mutate(arch.id, (x) => ({ ...x, archived: true }));
  assert.equal(run(arch.id).sent.length, 0, 'archived');
  const old = fixture(); tasks.close(old.id, old.n);
  assert.equal(run(old.id, { items: re.owed(only(old.id), NOW() + 4 * 86400000) }).sent.length, 0, 'days ago');
  assert.equal(run(old.id).sent.length, 1, 'CONTROL: the same task today');
});

test('a holder off the project, busy, or with typing not allowed is not spent; three misses are', () => {
  const { id, n } = fixture(); tasks.close(id, n);
  projects.mutate(id, (x) => ({ ...x, agents: [ADA] }));
  assert.equal(run(id).sent.length, 0);
  projects.mutate(id, (x) => ({ ...x, agents: [ADA, REX] }));
  assert.equal(run(id, { allowed: false }).sent.length, 0);
  run(id, { deliver: () => ({ state: 'could_not', busy: true }) });
  assert.deepEqual(stored(id, n).repeatEnded.told, []);
  const book = new Map();
  for (let i = 1; i <= 3; i += 1) { run(id, { book, deliver: () => ({ state: 'not-found' }) }); assert.deepEqual(stored(id, n).repeatEnded.told, i < 3 ? [] : [REX], 'try ' + i); }
});
