'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#4273: CI fails a run that leaves them)

/**
 * kosmos#10958: a hold that waits for an outside event (#10951) can also carry a date to ask again about it, stored as
 * one condition { event, at }. Until the date it is parked like a time hold; on the date it comes due like one, and is
 * told as a date passing, never as the event happening (Kosmos cannot see the event). engine/tasks.js holdUntilOf /
 * holdUntilState / setOnHold, engine/holdstale.js, engine/tasklist.js, engine/projects.js, engine/taskactphrase.js.
 *
 * ⚠️ SANDBOX BOTH ROOTS BEFORE REQUIRING anything that reads them.
 *
 *   node --test engine/holdeventdate-10958.test.js
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

process.env.AGENT_WORKFORCE_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-hd-data-'));
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-hd-proj-'));
const FLEET_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-hd-fleet-'));
process.env.AGENT_WORKFORCE_WORKERS = path.join(FLEET_ROOT, 'workers');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(FLEET_ROOT, 'claude.json');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(FLEET_ROOT, 'launch');

const test = require('node:test');
const assert = require('node:assert/strict');
const projects = require('../engine/projects');
const tasks = require('../engine/tasks');
const hs = require('../engine/holdstale');
const tasklist = require('../engine/tasklist');
const taskchat = require('../engine/taskchat');
const { phrase } = require('../engine/taskactphrase');
const fleet = require('../test-support/fleet');
test.after(() => { try { fleet.restore(); } catch { /* best effort */ } fs.rmSync(FLEET_ROOT, { recursive: true, force: true }); });
const BASE = fleet.install(['ada', 'rex'].map((n) => fleet.agent(n, { state: 'idle' }))).agents;
const sessionOf = (name) => (BASE.find((c) => (c.sessionName || '').startsWith(name)) || {}).sessionName;
const ADA = sessionOf('ada');
const REX = sessionOf('rex');

const HOUR = 3600000;
const DAY = 24 * HOUR;
const iso = (t) => new Date(t).toISOString();
const stored = (id, n) => tasks.byNumber(projects.readAll().find((x) => x.id === id), n);
const proj = (id) => projects.readAll().find((x) => x.id === id);
const status = (fn) => { try { fn(); return null; } catch (e) { return { status: e.status, message: e.message }; } };

/* A project with two tasks owned by REX: #a (to hold) and #b (a task it may wait for instead). */
function fixture() {
  const p = projects.create({ name: 'Supplier ' + Math.random().toString(36).slice(2) });
  const a = tasks.create(p.id, { sentence: 'Order the parts' }).number;
  const b = tasks.create(p.id, { sentence: 'Get the price approved' }).number;
  projects.mutate(p.id, (x) => ({ ...x, agents: [ADA, REX], tasks: x.tasks.map((t) => ({ ...t, who: REX })) }));
  return { id: p.id, a, b };
}

test('#10958 setOnHold: an event with a date to ask again is stored as one condition, each part checked as it is alone', () => {
  const f = fixture();
  const when = iso(Date.now() + 3 * DAY);
  const t = tasks.setOnHold(f.id, f.a, true, { until: { event: '  the PR\nmerges ', at: when } });
  assert.deepEqual(t.onHoldUntil, { event: 'the PR merges', at: when });
  assert.deepEqual(stored(f.id, f.a).onHoldUntil, { event: 'the PR merges', at: when });
  // A bare date is midnight UTC, as for --until alone.
  const day = new Date(Date.now() + 5 * DAY).toISOString().slice(0, 10);
  assert.equal(tasks.setOnHold(f.id, f.a, true, { until: { event: 'the PR merges', at: day } }).onHoldUntil.at, day + 'T00:00:00.000Z');
  for (const [until, code, why] of [
    [{ event: 'the PR merges', at: iso(Date.now() - HOUR) }, 409, /^the date to ask again has already passed; give a later one$/],
    [{ event: 'the PR merges', at: '2027-01-02T09:00' }, 400, /must say its zone/],
    [{ event: 'the PR merges', at: '2026-02-30' }, 400, /must be a date or time/],
    [{ event: 'the PR merges', at: iso(Date.now() + 400 * DAY) }, 400, /at most a year ahead/],
    [{ event: 'the PR [969] merges', at: when }, 400, /cannot contain brackets/],
    [{ event: '  ', at: when }, 400, /needs a few words/],
    // Only the event pairs with a date: a task and a date, or all three, are still one thing too many.
    [{ task: f.b, at: when }, 400, /one thing/],
    [{ event: 'the PR merges', task: f.b }, 400, /one thing/],
    [{ event: 'the PR merges', at: when, task: f.b }, 400, /one thing/],
  ]) {
    const r = status(() => tasks.setOnHold(f.id, f.a, true, { until }));
    assert.ok(r, 'refused nothing for ' + JSON.stringify(until));
    assert.equal(r.status, code, JSON.stringify(until) + ': ' + r.message);
    assert.match(r.message, why);
  }
  assert.equal(stored(f.id, f.a).onHoldUntil.at, day + 'T00:00:00.000Z', 'a refused pair changed the stored one');
  // CONTROL: each part alone is unchanged.
  assert.deepEqual(tasks.setOnHold(f.id, f.a, true, { until: { event: 'the PR merges' } }).onHoldUntil, { event: 'the PR merges' });
  assert.deepEqual(tasks.setOnHold(f.id, f.a, true, { until: { at: when } }).onHoldUntil, { at: when });
});

test('#10958 holdUntilState: the pair is checked (no unchecked mark), says its date, and is met once the date passes', () => {
  const f = fixture();
  const at = Date.now() + 2 * DAY;
  tasks.setOnHold(f.id, f.a, true, { until: { event: 'the price list arrives', at: iso(at) } });
  assert.deepEqual(tasks.holdUntilState(proj(f.id), stored(f.id, f.a), at - 1), { kind: 'event', words: 'the price list arrives', at: iso(at), met: false });
  assert.equal(tasks.holdUntilState(proj(f.id), stored(f.id, f.a), at).met, true, 'the pair did not come due on its date');
  // CONTROL: the event alone is still unchecked and never met, at any time.
  tasks.setOnHold(f.id, f.a, true, { until: { event: 'the price list arrives' } });
  assert.deepEqual(tasks.holdUntilState(proj(f.id), stored(f.id, f.a), at + 400 * DAY), { kind: 'event', words: 'the price list arrives', met: false, unchecked: true });
});

test('#10958 restating the pair is no change; changing either part, or dropping one, is a change', () => {
  const f = fixture();
  const at = Date.now() + 3 * DAY;
  // The person's hold: an agent may restate it, but not change it (#7180's rule).
  tasks.setOnHold(f.id, f.a, true, { until: { event: 'the PR merges', at: iso(at) }, viaScreen: true });
  assert.equal(stored(f.id, f.a).onHoldByPerson, true, 'the fixture hold is not the person\'s');
  const sets = () => taskchat.read(f.id, f.a).filter((e) => e && e.kind === 'hold-set').length;
  const before = sets();
  // The same instant spelled another way, and the event untidied: the same condition.
  const offset = new Date(at).toISOString().replace('Z', '+00:00');
  assert.equal(status(() => tasks.setOnHold(f.id, f.a, true, { until: { event: ' the  PR merges ', at: offset } })), null, 'restating the pair was refused');
  // The page's Save sends the stored condition back as it is: no new hold.
  tasks.setOnHold(f.id, f.a, true, { until: stored(f.id, f.a).onHoldUntil, viaScreen: true });
  assert.equal(sets(), before, 'a restated pair was recorded as a new hold');
  for (const until of [{ event: 'the PR merges', at: iso(at + DAY) }, { event: 'the PR is closed', at: iso(at) }, { event: 'the PR merges' }, { at: iso(at) }]) {
    const r = status(() => tasks.setOnHold(f.id, f.a, true, { until }));
    assert.ok(r, 'an agent changed the person\'s pair to ' + JSON.stringify(until));
    assert.equal(r.status, 403);
  }
  assert.deepEqual(stored(f.id, f.a).onHoldUntil, { event: 'the PR merges', at: iso(at) });
  // An agent's own pair: dropping the date leaves the event alone, not the pair (a single key is not a restatement of it).
  const g = fixture();
  tasks.setOnHold(g.id, g.a, true, { until: { event: 'the PR merges', at: iso(at) } });
  assert.deepEqual(tasks.setOnHold(g.id, g.a, true, { until: { event: 'the PR merges' } }).onHoldUntil, { event: 'the PR merges' });
  tasks.setOnHold(g.id, g.a, true, { until: { event: 'the PR merges', at: iso(at) } });
  assert.deepEqual(tasks.setOnHold(g.id, g.a, true, { until: { at: iso(at) } }).onHoldUntil, { at: iso(at) });
});

test('#10958 holdstale: the pair is parked until its date, then told once as the date passing, never as the event happening', () => {
  const f = fixture();
  const holdAt = Date.now() - 5 * HOUR;
  const read = () => [{ kind: 'hold-set', at: iso(holdAt), via: 'agent' }];
  const posts = Array.from({ length: 5 }, (_, i) => ({ kind: 'post', id: 'm' + i, project: f.id, from: REX, to: [ADA], text: 'working', at: iso(holdAt + (i + 1) * 60000) }));
  const only = () => projects.readAll().filter((x) => x.id === f.id);
  const at = Date.now() + DAY;
  tasks.setOnHold(f.id, f.a, true, { until: { event: 'the PR merges', at: iso(at) } });
  assert.deepEqual(hs.owed(only(), posts, Date.now(), { read }), [], 'a pair was nudged by the posts rule before its date');
  // CONTROL: the event alone, with the same posts, is owed (the posts rule applies to it).
  tasks.setOnHold(f.id, f.a, true, { until: { event: 'the PR merges' } });
  assert.equal(hs.owed(only(), posts, Date.now(), { read }).length, 1);
  // Past the date: told once, with the date as `met` and the event beside it.
  tasks.setOnHold(f.id, f.a, true, { until: { event: 'the PR merges', at: iso(at) } });
  const owed = hs.owed(only(), [], at + HOUR, { read });
  assert.equal(owed.length, 1, 'a pair past its date was not told');
  assert.equal(owed[0].met, iso(at));
  assert.equal(owed[0].metEvent, 'the PR merges');
  const line = hs.metText(owed, at + HOUR);
  assert.match(line, /task #\d+, "Order the parts", waits for "the PR merges", to be asked about again at \S+ \(set .* ago\), and that time has passed\./);
  assert.doesNotMatch(line, /has now happened/, 'the line said the event happened');
  assert.match(line, /If its work can go on now, take #\d+ off hold: kosmos task unhold /);
  // --until alone would replace the condition and drop the event, so the new-date command gives the event again.
  assert.match(line, /give it a new date to ask again: kosmos task hold \S+ \d+ --until-event "<what it waits for>" --until <date>\.$/);
  // The command never carries the stored words: they could hold $( ) or a backtick, run when the line is pasted.
  const risky = hs.metText([{ ...owed[0], metEvent: 'the $(date) run' }], at + HOUR);
  assert.doesNotMatch(risky.slice(risky.indexOf('kosmos task hold')), /\$\(/, 'the event words reached the suggested command');
  // Two at once: one command cannot carry two events, so the line says to give each its event.
  const two = [owed[0], { ...owed[0], n: owed[0].n + 1, metEvent: 'the build is green' }];
  assert.match(hs.metText(two, at + HOUR), /--until <date> \(for one that waits for an event, add --until-event with its event, or it stops waiting for it\)\.$/);
  // CONTROL: a time hold's line is as before.
  tasks.setOnHold(f.id, f.a, true, { until: { at: iso(at) } });
  const timeOwed = hs.owed(only(), [], at + HOUR, { read });
  assert.equal(timeOwed[0].metEvent, undefined);
  assert.match(hs.metText(timeOwed, at + HOUR), /is on hold until \S+ \(set .* ago\), and that has now happened/);
  assert.doesNotMatch(hs.metText(timeOwed, at + HOUR), /until-event/, 'a time hold was told to give an event');
  // Last, because it marks the hold told: the record markTold writes, the date as askAt, never as met (see the activity test below for why).
  hs.markTold(owed[0], 'reached');
  const rec = taskchat.read(f.id, f.a).filter((e) => e && e.kind === 'hold-stale').pop();
  assert.equal(rec.askAt, iso(at));
  assert.equal(rec.metEvent, 'the PR merges');
  assert.equal(rec.met, undefined, 'the record carried met, which an older iPhone reads as the event having happened');
});

test('#10958 the activity records say both parts; the date-passed record never carries `met`', () => {
  const f = fixture();
  const at = '2027-01-20T09:00:00.000Z';
  tasks.setOnHold(f.id, f.a, true, { until: { event: 'the PR merges', at } });
  const set = taskchat.read(f.id, f.a).filter((e) => e && e.kind === 'hold-set').pop();
  assert.equal(set.untilEvent, 'the PR merges');
  assert.equal(set.untilEventAt, at);
  assert.equal(set.until, undefined, 'the date was recorded where a time hold\'s goes, so an older reader would drop the event');
  assert.equal(phrase(set, () => null, { forAgent: true }), 'Put on hold by an agent, waiting for "the PR merges" (to be asked about again on "' + at + '")');
  assert.match(phrase(set, () => null), /^Put on hold by an agent, waiting for the PR merges \(to be asked about again on .+\)$/);
  // The hold-stale record as markTold writes it (the holdstale test above reads it back).
  const stale = { kind: 'hold-stale', told: REX, askAt: at, metEvent: 'the PR merges', reached: true };
  assert.equal(phrase(stale, () => 'Rex', { forAgent: true }), 'Its date to ask again passed ("' + at + '"), waiting for "the PR merges"; Rex was asked whether it can come off hold');
  assert.doesNotMatch(phrase(stale, () => 'Rex'), /happened/);
  /* Why the date is askAt and not met: a reader that knows only met (an iPhone app from before this change) says the
     event happened. Without met it falls to the posts rule's line, which never says that. */
  assert.match(phrase({ kind: 'hold-stale', told: REX, met: at, reached: true }, () => 'Rex'), /^What its hold waited for happened/);
  const { metEvent: _e, askAt: _a, ...older } = stale;
  assert.doesNotMatch(phrase(older, () => 'Rex'), /happened/);
});

test('#10958 the task list and the agent\'s held mark say both parts; past the date the row says the date passed', () => {
  const NOW = Date.parse('2026-12-12T18:00:00Z');
  const AT = '2026-12-20T00:00:00.000Z';
  const row = (x, now = NOW) => tasklist.acrossLines({ all: true, listState: 'held', tasks: [{ projectId: 'web', number: 4, sentence: 'Fix it', whoNames: ['ada'], lastActivityAt: iso(NOW - 60000), onHold: true, ...x }] }, 'blocked', { now }).lines[0];
  const pair = { event: 'the PR merges', at: AT };
  assert.match(row({ onHoldUntil: pair }), /; waits for the PR merges, to be asked about again at \d{4}-\d{2}-\d{2} \d{2}:\d{2}\)$/);
  assert.doesNotMatch(row({ onHoldUntil: pair }), /waits until/, 'the date was said as a time the hold waits until');
  assert.match(row({ onHoldUntil: pair, holdUntilMet: true }), /its date to ask again about its hold has passed, but it is still on hold/);
  assert.match(row({ onHoldUntil: pair }, Date.parse(AT) + HOUR), /its date to ask again about its hold has passed/, 'this computer\'s clock did not fill in when the board sent no answer');
  // CONTROL: a time hold past its time still says its condition is met.
  assert.match(row({ onHoldUntil: { at: AT }, holdUntilMet: true }), /its hold's condition is met, but it is still on hold/);
  // `kosmos task show`'s State line (stateWords): the event first, then its date.
  assert.match(tasklist.showLines({ tasks: [{ number: 4, sentence: 'Fix it', onHold: true, onHoldUntil: pair }] }, 4, 'web').lines.join('\n'), /State: on hold for the PR merges, to be asked about again at \d{4}-\d{2}-\d{2} \d{2}:\d{2}/);
  // The agent's own list.
  const f = fixture();
  const at = iso(Date.now() + 2 * DAY);
  tasks.setOnHold(f.id, f.a, true, { until: { event: 'the PR merges', at } });
  const text = String(projects.blockBody(projects.readAll().filter((x) => x.id === f.id), REX));
  assert.match(text, new RegExp('task ' + f.a + ' of [^\\n]*\\[on hold, waiting for "the PR merges", to be asked about again at ' + at.replace(/\./g, '\\.') + ': do not start it until it is taken off hold\\]'));
  assert.match(text, /Add `--until <date>`\s+to be asked on that date whether it should still wait\./);
  // Past the date (stored directly: setOnHold refuses a past date), the mark says it passed, as the list row does.
  const past = iso(Date.now() - HOUR);
  projects.mutate(f.id, (x) => ({ ...x, tasks: x.tasks.map((t) => (t.number === f.a ? { ...t, onHoldUntil: { event: 'the PR merges', at: past } } : t)) }));
  const later = String(projects.blockBody(projects.readAll().filter((x) => x.id === f.id), REX));
  assert.match(later, new RegExp('\\[on hold, waiting for "the PR merges", its date to ask again \\(' + past.replace(/\./g, '\\.') + '\\) has passed: '));
});
