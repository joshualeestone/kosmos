'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#4273: CI fails a run that leaves them)

/**
 * kosmos#11384 (feedback, two installs): an agent waiting on something outside Kosmos had no way it knew of to show it
 * was still checking. Holding again with the same condition already records the hold as confirmed (kosmos#8271); this
 * teaches it in the agents' instructions, and a hold confirmed today says the time, so "today" does not read the same
 * all day (engine/projects.js, engine/tasklist.js confirmedWords, web/index.html tskHoldConfirmedWords).
 *
 * ⚠️ SANDBOX BOTH ROOTS BEFORE REQUIRING anything that reads them.
 *
 *   node --test engine/lastchecked-11384.test.js
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

process.env.AGENT_WORKFORCE_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-lc-data-'));
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-lc-proj-'));
const FLEET_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-lc-fleet-'));
process.env.AGENT_WORKFORCE_WORKERS = path.join(FLEET_ROOT, 'workers');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(FLEET_ROOT, 'claude.json');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(FLEET_ROOT, 'launch');

const test = require('node:test');
const assert = require('node:assert/strict');
const projects = require('../engine/projects');
const tasks = require('../engine/tasks');
const tasklist = require('../engine/tasklist');
const fleet = require('../test-support/fleet');
test.after(() => { try { fleet.restore(); } catch { /* best effort */ } fs.rmSync(FLEET_ROOT, { recursive: true, force: true }); });
const BASE = fleet.install(['rex'].map((n) => fleet.agent(n, { state: 'idle' }))).agents;
const REX = (BASE.find((c) => (c.sessionName || '').startsWith('rex')) || {}).sessionName;

const stored = (id, n) => tasks.byNumber(projects.readAll().find((x) => x.id === id), n);
const state = (id, n) => tasklist.showLines({ tasks: [stored(id, n)] }, n, id).lines.find((l) => /^State:/.test(l));
const clock = (iso) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const backdate = (id, n, ms) => projects.mutate(id, (p) => ({ ...p, tasks: p.tasks.map((x) => (x.number === n ? { ...x, onHoldConfirmedAt: new Date(Date.now() - ms).toISOString() } : x)) }));

function fixture() {
  const p = projects.create({ name: 'Watcher ' + Math.random().toString(36).slice(2) });
  const n = tasks.create(p.id, { sentence: 'Merge when CI is green' }).number;
  projects.mutate(p.id, (x) => ({ ...x, agents: [REX], tasks: x.tasks.map((t) => ({ ...t, who: REX })) }));
  return { id: p.id, n };
}

test('kosmos#11384: the same hold command again keeps the wait and moves the confirmed time; a bare one drops the wait', () => {
  const f = fixture();
  const until = { event: 'CI on the pull request is green', at: new Date(Date.now() + 3 * 86400000).toISOString() };
  tasks.setOnHold(f.id, f.n, true, { until });
  const first = stored(f.id, f.n);
  backdate(f.id, f.n, 2 * 3600000);
  const old = stored(f.id, f.n).onHoldConfirmedAt;
  // What the instructions teach: the same command, same event and date.
  tasks.setOnHold(f.id, f.n, true, { until });
  const again = stored(f.id, f.n);
  assert.deepEqual(again.onHoldUntil, first.onHoldUntil, 'the same command again changed what the hold waits for');
  assert.ok(Date.parse(again.onHoldConfirmedAt) > Date.parse(old), 'the same command again did not move the confirmed time');
  // CONTROL, and why the words say "the same command": a hold call with no condition replaces the condition.
  tasks.setOnHold(f.id, f.n, true);
  assert.equal(stored(f.id, f.n).onHoldUntil, undefined, 'a bare hold kept the event: the instructions warn of something that does not happen');
});

test('kosmos#11384: once the date to ask again has passed, the same event with a later date keeps the wait and moves the time', () => {
  const f = fixture();
  tasks.setOnHold(f.id, f.n, true, { until: { event: 'CI is green', at: new Date(Date.now() + 3600000).toISOString() } });
  projects.mutate(f.id, (p) => ({ ...p, tasks: p.tasks.map((x) => (x.number === f.n ? { ...x, onHoldUntil: { ...x.onHoldUntil, at: new Date(Date.now() - 3600000).toISOString() } } : x)) }));   // the date has passed
  backdate(f.id, f.n, 2 * 3600000);
  const old = stored(f.id, f.n).onHoldConfirmedAt;
  const later = new Date(Date.now() + 2 * 86400000).toISOString();
  tasks.setOnHold(f.id, f.n, true, { until: { event: 'CI is green', at: later } });
  const s = stored(f.id, f.n);
  assert.equal(s.onHold, true);
  assert.equal(s.onHoldUntil.event, 'CI is green', 'the later date lost the event');
  assert.equal(s.onHoldUntil.at, later, 'the later date was not kept');
  assert.ok(Date.parse(s.onHoldConfirmedAt) > Date.parse(old), 'the later date did not move the confirmed time');
});

test('kosmos#11384: a hold confirmed today says the time; yesterday and older say only the day, as before', () => {
  const f = fixture();
  tasks.setOnHold(f.id, f.n, true, { until: { event: 'the review' } });
  // Backdated to a time that is still today on this clock (midnight-safe: one minute after midnight at the latest).
  const now = new Date();
  const sinceMidnight = now - new Date(now.getFullYear(), now.getMonth(), now.getDate());
  backdate(f.id, f.n, Math.min(90 * 60000, Math.max(0, sinceMidnight - 60000)));
  const at = stored(f.id, f.n).onHoldConfirmedAt;
  const line = state(f.id, f.n);
  assert.ok(line.endsWith(', last confirmed today at ' + clock(at)), line);
  backdate(f.id, f.n, 3 * 86400000);
  assert.match(state(f.id, f.n), /, last confirmed [234] days ago$/, 'an older hold should keep the day count');
  assert.doesNotMatch(state(f.id, f.n), / at \d/, 'an older hold gained a time of day');
});

test('kosmos#11384: a hold waiting on the person shows no confirmed time, as the instructions say', () => {
  const f = fixture();
  tasks.setOnHold(f.id, f.n, true, { until: { event: 'the person replies' }, forPerson: true, because: 'which plan?' });
  assert.equal(stored(f.id, f.n).onHoldForPerson, true, 'the fixture is not a hold on the person');
  assert.ok(typeof stored(f.id, f.n).onHoldConfirmedAt === 'string', 'no confirmed time stored, so the check below proves nothing');
  assert.doesNotMatch(state(f.id, f.n), /last confirmed/, 'a hold on the person showed a confirmed time');
});

test('kosmos#11384: once the person has made a hold theirs, an agent holding it again does not move the time, as the instructions say', () => {
  const f = fixture();
  const until = { event: 'the PR merges' };
  tasks.setOnHold(f.id, f.n, true, { until });
  tasks.setOnHold(f.id, f.n, true, { until, viaScreen: true });   // the person saves it on the page: theirs now
  assert.equal(stored(f.id, f.n).onHoldByPerson, true, 'the fixture is not the person\'s hold');
  backdate(f.id, f.n, 2 * 3600000);
  const old = stored(f.id, f.n).onHoldConfirmedAt;
  tasks.setOnHold(f.id, f.n, true, { until });
  assert.equal(stored(f.id, f.n).onHoldConfirmedAt, old, 'an agent moved the confirmed time of the person\'s hold');
  // And a later date (what the words say to give once the date has passed) is the person's to set, not the agent's.
  assert.throws(() => tasks.setOnHold(f.id, f.n, true, { until: { event: 'the PR merges', at: new Date(Date.now() + 86400000).toISOString() } }),
    (e) => e.status === 403, 'an agent changed what the person\'s hold waits for');
  assert.deepEqual(stored(f.id, f.n).onHoldUntil, until, 'the refused call changed the wait');
  // CONTROL: the same call on the agent's own hold does move it (the first test), so this is the person's hold, not a dead stamp.
});

test('kosmos#11384: the agents\' instructions say to run the same hold command again when they check', () => {
  const f = fixture();
  tasks.setOnHold(f.id, f.n, true, { until: { event: 'the PR merges' } });
  const text = String(projects.blockBody(projects.readAll().filter((x) => x.id === f.id), REX));
  assert.match(text, /Each time you check on such a wait and it should go on, run the same hold command again, with all the same options\s+\(a later `--until` once that date has passed\): the board then shows when you last confirmed it/);
  assert.match(text, /A hold waiting on the person \(`--for-you`\) does not show it, and once the person has made a\s+hold theirs, holding it again does not move the time, and only they can change what it waits for\./);
  // It follows the --until-event line it refers to ("such a wait").
  assert.ok(text.indexOf('Each time you check on such a wait') > text.indexOf('`--until-event "<what it waits for>"`'), 'the line came before the one it refers to');
});
