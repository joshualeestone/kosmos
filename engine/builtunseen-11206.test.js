'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#11206: built work the person has not opened for two weeks is told once to its builder (and to who reviews it),
 * the plain list says "not seen by the person", and a task can close as delivered and no longer needed. Real marks and
 * closes, through engine/tasks.js.
 *
 *   node --test engine/builtunseen-11206.test.js
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

process.env.AGENT_WORKFORCE_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-bu-data-'));
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-bu-proj-'));
const FLEET_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-bu-fleet-'));
process.env.AGENT_WORKFORCE_WORKERS = path.join(FLEET_ROOT, 'workers');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(FLEET_ROOT, 'claude.json');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(FLEET_ROOT, 'launch');

const test = require('node:test');
const assert = require('node:assert/strict');
const projects = require('../engine/projects');
const tasks = require('../engine/tasks');
const taskchat = require('../engine/taskchat');
const bu = require('../engine/builtunseentell');
const taskseen = require('../engine/taskseen');
const tasklist = require('../engine/tasklist');
const { phrase } = require('../engine/taskactphrase');
const fleet = require('../test-support/fleet');
test.after(() => { try { fleet.restore(); } catch { /* best effort */ } fs.rmSync(FLEET_ROOT, { recursive: true, force: true }); });
const BASE = fleet.install([fleet.agent('ada', { state: 'idle' }), fleet.agent('rex', { state: 'idle' })]).agents;
const sessionOf = (name) => (BASE.find((c) => (c.sessionName || '').startsWith(name)) || {}).sessionName;
const ADA = sessionOf('ada');
const REX = sessionOf('rex');


const NOW = () => Date.now();
const DELIVERY = { PLACED: 'placed', UNCONFIRMED: 'unconfirmed', NOT_FOUND: 'not-found' };

const DAY = 86400000;
const ago = (days) => new Date(NOW() - days * DAY).toISOString();
/* A project, and a task held by `holders`, marked built by REX `days` days ago. */
function project(extra = {}) {
  const p = projects.create({ name: 'Built ' + Math.random().toString(36).slice(2, 8) });
  projects.mutate(p.id, (x) => ({ ...x, agents: [ADA, REX], createdAt: ago(400), ...extra }));
  return p.id;
}
function patch(id, n, over) { projects.mutate(id, (x) => ({ ...x, tasks: x.tasks.map((t) => (t.number === n ? { ...t, ...over } : t)) })); }
function built(id, { holders = [REX], days = 20, waitingOn, over = {}, sentence = 'The venue shortlist' } = {}) {
  const n = tasks.create(id, { sentence }).number;
  patch(id, n, { parts: holders.map((who, i) => ({ id: i + 1, sentence: 'part', who, createdAt: ago(60) })) });
  tasks.setBuilt(id, n, { by: REX, note: 'ready to read', ...(waitingOn ? { waitingOn } : {}) });
  patch(id, n, { builtAt: ago(days), ...over });
  return n;
}
const stored = (id, n) => tasks.byNumber(projects.readAll().find((x) => x.id === id), n);
const only = (id) => projects.readAll().filter((x) => x.id === id);
const settled = () => new Map([[ADA, { since: NOW() - 120000, at: NOW() - 1000 }], [REX, { since: NOW() - 120000, at: NOW() - 1000 }]]);
function run(id, over = {}) {
  const sent = [];
  bu.sweep({ projects: only(id), roster: BASE, now: NOW(), allowed: true, limit: { on: false }, sent: [], book: new Map(),
    deliver: (s, text) => { sent.push({ s, text }); return { state: 'placed' }; }, DELIVERY, idleSeen: settled(), ...over });
  return sent;
}
const owedTo = (id) => bu.owed(only(id)).map((x) => [x.holders[0], x.tasks.map((t) => t.n)]);

test('item 1: work built two weeks ago and not opened is told to its builder, once per mark', () => {
  const id = project();
  const n = built(id);
  const sent = run(id);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].s, REX);
  assert.match(sent[0].text, /"The venue shortlist", was marked built 20 days ago, and Kosmos has no record of your person opening it since\./);
  assert.ok(sent[0].text.includes('(kosmos task close ' + id + ' ' + n + ' --no-longer-needed)'), sent[0].text);
  assert.deepEqual(stored(id, n).builtUnseenTold, { at: stored(id, n).builtAt, who: [REX] });
  assert.equal(run(id).length, 0, 'told twice for one mark');
  const ev = taskchat.read(id, n).find((e) => e.kind === 'built-unseen-told');
  assert.equal(phrase(ev, () => 'Rex', { forAgent: true }), 'Built two weeks ago or more, and no record of the person opening it since; Rex was told');
  // A new mark, two weeks later, is told about again.
  patch(id, n, { builtAt: ago(15) });
  assert.equal(run(id).length, 1);
});

test('item 1: the telling is not activity on the task', () => {
  const id = project();
  const n = built(id);
  const was = tasks.lastActivityOf(id, stored(id, n));
  run(id, { now: NOW() });
  const rows = taskchat.read(id, n).map((e) => (e.kind === 'built-unseen-told' ? { ...e, at: new Date(NOW() + DAY).toISOString() } : e));
  assert.equal(rows.filter((e) => e.kind === 'built-unseen-told').length, 1);
  assert.equal(tasks.lastActivityOf(id, stored(id, n), rows), was);
});

test('item 1: opened since the mark is not told; opened only before it is', () => {
  const id = project();
  const n = built(id);
  taskseen.markSeen(id, n, new Date(NOW() - 25 * DAY));
  assert.deepEqual(owedTo(id), [[REX, [n]]]);
  taskseen.markSeen(id, n, new Date(NOW() - 3 * DAY));
  assert.deepEqual(owedTo(id), []);
});

test('item 1: which tasks are left alone', () => {
  const cases = {
    'not two weeks old': (id) => built(id, { days: 13 }),
    'on hold': (id) => tasks.setOnHold(id, built(id), true, { by: REX }),
    'waiting on a release': (id) => built(id, { waitingOn: 'release' }),
    'marked by the person': (id) => built(id, { over: { builtByPerson: true } }),
    'repeating': (id) => built(id, { over: { repeat: { every: 'day', at: '09:30' } } }),
    'in a test project': (id) => { built(id); assert.equal(owedTo(id).length, 1, 'CONTROL'); projects.mutate(id, (x) => ({ ...x, testOnly: true })); },
    'closed': (id) => tasks.close(id, built(id)),
    'under an open task': (id) => { const up = tasks.create(id, { sentence: 'The event' }).number; patch(id, built(id), { parent: up }); },
  };
  for (const [name, make] of Object.entries(cases)) { const id = project(); make(id); assert.deepEqual(owedTo(id), [], name); }
  for (const extra of [{ paused: true }, { archived: true }]) {
    const id = project(); built(id);
    assert.equal(owedTo(id).length, 1, 'CONTROL');
    projects.mutate(id, (x) => ({ ...x, ...extra }));
    assert.deepEqual(owedTo(id), [], JSON.stringify(extra));
  }
  // Under a closed task nobody carries it, so it is told.
  const id = project(); const up = tasks.create(id, { sentence: 'The event' }).number; const n = built(id); patch(id, n, { parent: up, });
  patch(id, up, { closedAt: ago(1) });
  assert.deepEqual(owedTo(id), [[REX, [n]]]);
});

test('item 1: a mark that waits on a review is told to the other agent on it too, each once', () => {
  const id = project();
  const n = built(id, { holders: [REX, ADA], waitingOn: 'review' });
  assert.deepEqual(owedTo(id).map((x) => x[0]).sort(), [ADA, REX].sort());
  const sent = run(id);
  assert.equal(sent.length, 2);
  assert.match(sent.find((x) => x.s === ADA).text, /It waits on a review and you are on it: review it/);
  // kosmos#11671: the reviewer is told whose mark it is and that it does not cover its part; the builder is not.
  assert.ok(sent.find((x) => x.s === ADA).text.includes('That mark is ' + REX + '\'s and does not cover your own part. It waits on a review'), sent.find((x) => x.s === ADA).text);
  assert.ok(!sent.find((x) => x.s === REX).text.includes('does not cover your own part'), 'the builder was told its own mark does not cover it');
  // An unnamed mark after rex's keeps rex in builtWho but is not rex's: the reviewer is not told whose it is.
  const later = project(); built(later, { holders: [REX, ADA], waitingOn: 'review', over: { builtBy: null } });
  const ada = run(later).find((x) => x.s === ADA);
  assert.ok(ada && ada.text.includes('It waits on a review') && !ada.text.includes('That mark is'), ada && ada.text);
  for (const x of sent) { assert.match(x.text, /ask them whether to close it\./); assert.ok(!x.text.includes('--no-longer-needed')); }
  assert.deepEqual(stored(id, n).builtUnseenTold.who.slice().sort(), [ADA, REX].sort());
  assert.equal(run(id).length, 0);
  const covered = project(); built(covered, { holders: [REX, ADA], waitingOn: 'review', over: { builtWho: [REX, ADA] } });
  assert.deepEqual(owedTo(covered).map((x) => x[0]), [REX], 'an agent the mark already covers was asked to review it');
  const plain = project(); built(plain, { holders: [REX, ADA] });
  assert.deepEqual(owedTo(plain).map((x) => x[0]), [REX], 'CONTROL: no review asked for');
});

test('item 1: months of built work is one line an agent, not one a task', () => {
  const id = project();
  const ns = [];
  for (let i = 0; i < 8; i += 1) ns.push(built(id, { days: 20 + i, sentence: 'Piece ' + i }));
  const sent = run(id);
  assert.equal(sent.length, 1);
  assert.match(sent[0].text, /^Kosmos: 8 tasks you are on in Built \w+ were marked built 14 days ago or more/);
  assert.match(sent[0].text, /"Piece 7" \(27 days\).*, and 3 more \(kosmos task list \S+ --mine --built lists yours\)/);
  for (const n of ns) assert.deepEqual(stored(id, n).builtUnseenTold.who, [REX]);
  assert.equal(run(id).length, 0);
});

test('review 2: a line naming a task the agent only reviews points at a list that shows it', () => {
  const id = project();
  built(id, { holders: [REX, ADA], waitingOn: 'review' }); built(id, { holders: [REX, ADA], waitingOn: 'review' });
  const sent = run(id);
  assert.match(sent.find((x) => x.s === ADA).text, /\(kosmos task list \S+ lists them all\)/);
  assert.ok(sent.find((x) => x.s === ADA).text.includes('waits on a review of ' + REX + '\'s mark, which does not cover your part)'), 'kosmos#11671: ' + sent.find((x) => x.s === ADA).text);
  // Why not --built: the board groups a mark that does not cover the reader as open.
  for (const t of only(id)[0].tasks) assert.deepEqual([tasks.listGroup(t, ADA), tasks.listGroup(t, REX)], ['open', 'built']);
  assert.match(sent.find((x) => x.s === REX).text, /--mine --built lists yours\)/);
});

test('item 1: a builder off the project: another agent the mark names is told, else nobody, and it is not spent', () => {
  const id = project({ agents: [ADA] });
  const n = built(id);
  assert.deepEqual(owedTo(id), []);
  patch(id, n, { builtWho: [REX, ADA] });
  assert.deepEqual(owedTo(id), [[ADA, [n]]]);
  patch(id, n, { builtWho: [REX] });
  projects.mutate(id, (x) => ({ ...x, agents: [ADA, REX] }));
  assert.deepEqual(owedTo(id), [[REX, [n]]]);
});

test('item 1: a mark made while the line was on its way is not stamped; not allowed sends nothing', () => {
  const id = project();
  const n = built(id);
  assert.equal(run(id, { allowed: false }).length, 0);
  const item = bu.owed(only(id))[0];
  patch(id, n, { builtAt: ago(1) });
  bu.markTold(item, REX, 'reached');
  assert.equal(stored(id, n).builtUnseenTold, undefined);
  assert.ok(!taskchat.read(id, n).some((e) => e.kind === 'built-unseen-told'));
});

test('item 2: the plain list\'s built tag says nobody has looked, and nothing when they have or the board is older', () => {
  const row = { builtAt: '2026-10-01T10:00:00.000Z', builtWaitingOn: 'review' };
  assert.match(tasklist.builtTag({ ...row, seenByPerson: null }), /^\[built, waiting on a review, since .*, not seen by the person\] $/);
  assert.match(tasklist.builtTag({ ...row, seenByPerson: '2026-09-30T10:00:00.000Z' }), /not seen by the person/);
  for (const x of [{ ...row }, { ...row, seenByPerson: '2026-10-02T10:00:00.000Z' }, { ...row, seenByPerson: null, builtByPerson: true }]) assert.doesNotMatch(tasklist.builtTag(x), /person/);
});

test('item 3: closed as delivered and no longer needed counts as done, says so, and a reopen clears it', () => {
  const id = project();
  const n = built(id);
  tasks.close(id, n, { noLongerNeeded: true, closedBy: REX });
  let t = stored(id, n);
  assert.equal(t.closedNoLongerNeeded, true);
  assert.equal(t.closedUnrun, undefined);
  assert.equal(tasks.closedUnrunOf(t), false);
  const ev = taskchat.read(id, n).filter((e) => e.kind === 'closed').pop();
  assert.equal(ev.noLongerNeeded, true);
  assert.equal(phrase(ev, () => null), 'Closed: delivered, and no longer needed');
  const at = stored(id, n).closedAt; const rows = taskchat.read(id, n).length;
  tasks.close(id, n, { noLongerNeeded: true });
  assert.equal(stored(id, n).closedAt, at, 'said twice moved when it closed');
  assert.equal(taskchat.read(id, n).length, rows);
  const done = built(id); tasks.close(id, done);
  assert.throws(() => tasks.close(id, done, { noLongerNeeded: true }), /closed already/);
  const other = tasks.create(id, { sentence: 'The new one' }).number;
  tasks.close(id, n, { replacedBy: other });
  assert.equal(stored(id, n).closedNoLongerNeeded, undefined, 'two reasons at once');
  tasks.reopen(id, n);
  tasks.setBuilt(id, n, { by: REX, note: 'again' });
  tasks.close(id, n, { noLongerNeeded: true });
  tasks.reopen(id, n);
  t = stored(id, n);
  assert.equal(t.closedNoLongerNeeded, undefined);
});

test('item 3: refused when nothing says the work was done; a finished subtask says so', () => {
  const id = project();
  const n = tasks.create(id, { sentence: 'Never started' }).number;
  assert.throws(() => tasks.close(id, n, { noLongerNeeded: true }), /nothing on task \d+ says its work was done.*--not-run/);
  assert.equal(tasks.progressOf(stored(id, n)).closed, false, 'refused and closed');
  const kid = tasks.create(id, { sentence: 'A piece' }).number;
  patch(id, kid, { parent: n });
  tasks.close(id, kid, { notRun: true });
  assert.throws(() => tasks.close(id, n, { noLongerNeeded: true }), /nothing on task/, 'a piece that never ran is no evidence');
  tasks.reopen(id, kid); tasks.setBuilt(id, kid, { by: REX, note: 'ready' });
  tasks.close(id, n, { noLongerNeeded: true }); tasks.reopen(id, n);   // a built piece is work done
  tasks.close(id, kid);
  tasks.close(id, n, { noLongerNeeded: true });
  assert.equal(stored(id, n).closedNoLongerNeeded, true);
  // Review 1: the piece is the only evidence, and neither later reason may turn it into work never done.
  assert.throws(() => tasks.close(id, n, { notRun: true }), /is recorded as done, so it ran/);
  const other = tasks.create(id, { sentence: 'Newer' }).number;
  tasks.close(id, n, { replacedBy: other });
  assert.equal(tasks.closedUnrunOf(stored(id, n)), false);
  // Review 3: nor after it was replaced, nor by a second replacement.
  assert.throws(() => tasks.close(id, n, { notRun: true }), /is recorded as done, so it ran/);
  const third = tasks.create(id, { sentence: 'Newest' }).number;
  tasks.close(id, n, { replacedBy: third });
  assert.equal(tasks.closedUnrunOf(stored(id, n)), false);
  // CONTROL: one nobody worked on still reads as never run, replaced once or twice.
  const idle = tasks.create(id, { sentence: 'Idle' }).number;
  for (const by of [other, third]) { tasks.close(id, idle, { replacedBy: by }); assert.equal(tasks.closedUnrunOf(stored(id, idle)), true); }
});

test('review 3: a second mark on one task is told on a board that never restarted', () => {
  const id = project();
  const n = built(id);
  const book = new Map(); const told = new Set();
  assert.equal(run(id, { book, told }).length, 1);
  patch(id, n, { builtAt: ago(15) });
  assert.equal(run(id, { book, told }).length, 1, 'the new mark was never told');
  assert.equal(run(id, { book, told }).length, 0);
});

test('review 1: a mark under the agent\'s key finds it under its display spelling, as the builder and not a reviewer', () => {
  const id = project({ agents: ['Mara Voss', ADA] });
  const n = built(id, { holders: ['Mara Voss'], waitingOn: 'review', over: { builtBy: 'maravoss', builtWho: ['maravoss'] } });
  const items = bu.owed(only(id));
  assert.deepEqual(items.map((x) => [x.holders[0], x.tasks[0].n, x.tasks[0].review, x.tasks[0].askPerson]), [['Mara Voss', n, false, false]]);
  // Two members with one key: nobody is guessed.
  projects.mutate(id, (x) => ({ ...x, agents: ['Mara Voss', 'MaraVoss'] }));
  assert.ok(!bu.owed(only(id)).some((x) => !x.tasks[0].review), 'a builder was guessed');
});

test('review 1: a told mark that cannot be saved is not sent again when the list grows', () => {
  const id = project();
  built(id);
  const told = new Set(); const book = new Map();
  const bad = { told, book, mark: () => { throw new Error('disk full'); } };
  assert.equal(run(id, bad).length, 1);
  assert.equal(run(id, bad).length, 0);
  const second = built(id, { days: 30, sentence: 'Another' });
  const sent = run(id, bad);
  assert.equal(sent.length, 1);
  assert.match(sent[0].text, new RegExp('task #' + second + ' '), 'the first task was told again');
  assert.equal(run(id, bad).length, 0);
});

test('review 1: a line that cannot be delivered is tried three times, also while the list grows, then counted as not reached', () => {
  const id = project();
  const n = built(id, { days: 40 });
  const book = new Map(); let tries = 0;
  const fail = { book, deliver: () => { tries += 1; return { state: 'not-found' }; } };
  for (let i = 0; i < 5; i += 1) { run(id, fail); if (i === 0) built(id, { days: 20, sentence: 'Later' }); }
  assert.equal(tries, 3);
  assert.equal(taskchat.read(id, n).find((e) => e.kind === 'built-unseen-told').reached, false);
  const busy = project(); const b = built(busy);
  for (let i = 0; i < 5; i += 1) run(busy, { book: new Map(), deliver: () => ({ state: 'x', busy: true }) });
  assert.equal(stored(busy, b).builtUnseenTold, undefined, 'a busy agent spends no try');
});

/* kosmos#11559: work in use until a known date is answered once with a timed wake (kosmos task wake --at); the line
   is held back from a builder that set one before the line went out, and the line says how to give one. */
test('#11559: a timed wake still to come keeps the line back; a past one, or a wake with no day, does not', () => {
  const later = project(); const n1 = built(later);
  assert.deepEqual(owedTo(later), [[REX, [n1]]], 'CONTROL');
  tasks.setWake(later, n1, { kind: 'at', at: NOW() + 5 * DAY }, { by: REX });
  assert.deepEqual(owedTo(later), [], 'a wake in five days');
  const past = project(); const n2 = built(past);
  patch(past, n2, { wake: { kind: 'at', at: NOW() - DAY, setAt: ago(3) } });
  assert.deepEqual(owedTo(past), [[REX, [n2]]], 'a wake whose day has passed');
  const met = project(); const n3 = built(met);
  patch(met, n3, { wake: { kind: 'at', at: NOW() + 5 * DAY, setAt: ago(3) }, wakeMet: { at: ago(1), words: 'the time came' } });
  assert.deepEqual(owedTo(met), [[REX, [n3]]], 'a wake already met');
  const pr = project(); const n4 = built(pr);
  patch(pr, n4, { wake: { kind: 'pr', repo: 'octo/hello', number: 12, at: NOW() + 5 * DAY, setAt: ago(3) } });   // a stray future at: the kind decides
  assert.deepEqual(owedTo(pr), [[REX, [n4]]], 'a wake on a pull request names no day');
});

test('#11559: only the agent that gave the date stops getting the line; others on the task keep theirs', () => {
  const id = project(); const n = built(id, { holders: [ADA] });   // REX marked it built; ADA holds the only part
  assert.deepEqual(owedTo(id), [[REX, [n]]], 'CONTROL');
  tasks.setWake(id, n, { kind: 'at', at: NOW() + 5 * DAY }, { by: ADA });
  assert.deepEqual(owedTo(id), [[REX, [n]]], 'ADA gave the date, so REX keeps the reminder');
  const rv = project(); const m = built(rv, { holders: [REX, ADA], waitingOn: 'review' });
  assert.deepEqual(owedTo(rv).sort(), [[ADA, [m]], [REX, [m]]].sort(), 'CONTROL: builder and reviewer');
  tasks.setWake(rv, m, { kind: 'at', at: NOW() + 5 * DAY }, { by: REX });
  assert.deepEqual(owedTo(rv), [[ADA, [m]]], 'REX gave the date; the reviewer is still asked to review');
  const rv2 = project(); const k = built(rv2, { holders: [REX, ADA], waitingOn: 'review' });
  tasks.setWake(rv2, k, { kind: 'at', at: NOW() + 5 * DAY }, { by: ADA });
  assert.deepEqual(owedTo(rv2).sort(), [[ADA, [k]], [REX, [k]]].sort(), 'a reviewer\'s own wake does not answer the review');
  const ps = project(); const q = built(ps);
  tasks.setWake(ps, q, { kind: 'at', at: NOW() + 5 * DAY }, { person: true });
  assert.deepEqual(owedTo(ps), [[REX, [q]]], 'a wake the person set holds nobody\'s line');
});

test('#11559: the line says how to give a date, for one task and for several, and not to a reviewer', () => {
  const one = project(); const n = built(one);
  const sent = run(one);
  assert.equal(sent.length, 1);
  assert.ok(sent[0].text.includes('If it is in use until a known date within a year, give it that date (kosmos task wake ' + one + ' ' + n + ' --at "YYYY-MM-DD HH:MM"): on that day Kosmos reminds whoever holds it.'), sent[0].text);
  const many = project(); built(many); built(many);
  const both = run(many);
  assert.equal(both.length, 1);
  assert.ok(both[0].text.includes('One of yours in use until a known date within a year can be given that date (kosmos task wake ' + many + ' <task-number> --at "YYYY-MM-DD HH:MM")'), both[0].text);
  const pr = project(); const k = built(pr);
  tasks.setWake(pr, k, { kind: 'pr', repo: 'octo/hello', number: 12 }, { by: REX });
  const waits = run(pr);
  assert.equal(waits.length, 1);
  assert.ok(!waits[0].text.includes('task wake'), 'a date would replace the wait on the pull request: ' + waits[0].text);
  const ps = project(); const q = built(ps);
  tasks.setWake(ps, q, { kind: 'pr', repo: 'octo/hello', number: 13 }, { person: true });
  assert.ok(!run(ps)[0].text.includes('task wake'), 'the person set its wake; an agent cannot change it');
  const pm = project(); const z = built(pm);
  tasks.setWake(pm, z, { kind: 'pr', repo: 'octo/hello', number: 14 }, { person: true });
  patch(pm, z, { wakeMet: { at: ago(1), words: 'it merged' } });
  assert.ok(!run(pm)[0].text.includes('task wake'), 'met, but still the person\'s: setWake refuses an agent');
  assert.ok(!bu.tellText({ projectId: 'p1', project: 'P', tasks: [{ n: 3, sentence: 'x', days: 20, waits: true }, { n: 4, sentence: 'y', days: 20, waits: true }] }).includes('task wake'), 'several, all waiting');
  const rv = bu.tellText({ projectId: 'p1', project: 'P', tasks: [{ n: 3, sentence: 'x', days: 20, review: true, askPerson: true }] });
  assert.ok(!rv.includes('task wake'), rv);
  const rvs = bu.tellText({ projectId: 'p1', project: 'P', tasks: [{ n: 3, sentence: 'x', days: 20, review: true }, { n: 4, sentence: 'y', days: 20, review: true }] });
  assert.ok(!rvs.includes('task wake'), 'several tasks, all reviews: ' + rvs);
  const mix = bu.tellText({ projectId: 'p1', project: 'P', tasks: [{ n: 3, sentence: 'x', days: 20, review: true }, { n: 4, sentence: 'y', days: 20 }] });
  assert.ok(mix.includes('task wake'), 'CONTROL: one of them is the reader\'s own: ' + mix);
});

test('#11918: the builder whose mark it is is offered the wait-only mark on the person; not on a review, not when it waits on the person already, not to a reviewer', () => {
  const choice = (id, n) => '(kosmos task built ' + id + ' ' + n + ' --waiting person changes only what it waits on and messages nobody), and make sure that agent has it.';
  const one = project(); const n = built(one);
  const sent = run(one);
  assert.equal(sent.length, 1);
  assert.ok(sent[0].text.includes('If another agent gathers what your person needs to see, mark it as waiting on them instead of messaging them ' + choice(one, n)), sent[0].text);
  const on = project(); built(on, { waitingOn: 'person' });
  const onSent = run(on);
  assert.equal(onSent.length, 1, 'CONTROL: a task already waiting on the person is still told about');
  assert.ok(!onSent[0].text.includes('--waiting person'), 'its mark already says it waits on the person: ' + onSent[0].text);
  const rv = project(); built(rv, { holders: [REX, ADA], waitingOn: 'review' });
  const both = run(rv);
  assert.ok(both.find((x) => x.s === ADA) && both.find((x) => x.s === REX), 'CONTROL: builder and reviewer are both told');
  for (const x of both) assert.ok(!x.text.includes('--waiting person'), 'review 1: replacing a review wait ends the review unreviewed: ' + x.text);
  const many = project(); const a = built(many); const b = built(many);
  const list = run(many);
  assert.equal(list.length, 1);
  assert.ok(list[0].text.includes('Or, if another agent gathers what your person needs to see, #' + a + ' and #' + b + ' can be marked as waiting on them instead of putting it in your message (kosmos task built ' + many + ' <task-number> --waiting person changes only what it waits on and messages nobody); make sure that agent has them.'), list[0].text);
  // Review 3: past the five tasks the line shows, the fit ones are counted, never named unseen.
  const nine = bu.tellText({ projectId: 'p1', project: 'P', tasks: Array.from({ length: 9 }, (_, i) => ({ n: i + 1, sentence: 's', days: 20, waitOnPerson: true })) });
  assert.ok(nine.includes(', #1, #2, #3, #4, #5 and 4 more of yours can be marked'), nine);
  assert.ok(!nine.includes('#6'), nine);
  const hidden = bu.tellText({ projectId: 'p1', project: 'P', tasks: Array.from({ length: 7 }, (_, i) => ({ n: i + 1, sentence: 's', days: 20, waitOnPerson: i >= 5 })) });
  assert.ok(hidden.includes('needs to see, 2 of yours can be marked'), hidden);
  const late = bu.tellText({ projectId: 'p1', project: 'P', tasks: Array.from({ length: 7 }, (_, i) => ({ n: i + 1, sentence: 's', days: 20, waitOnPerson: i === 6 })) });
  assert.ok(late.includes('needs to see, #7 can be marked') && late.includes('kosmos task built p1 7 --waiting person'), late);
  const single = bu.tellText({ projectId: 'p1', project: 'P', tasks: [{ n: 3, sentence: 'x', days: 20, waitOnPerson: true }, { n: 4, sentence: 'y', days: 20, review: true }] });
  assert.ok(single.includes(', #3 can be marked as waiting on them instead of putting it in your message (kosmos task built p1 3 --waiting person'), single);
  // Review 2: a mixed list names only the task it fits; the builder's own review wait is left out.
  const mixed = project(); const plainOne = built(mixed); const onReview = built(mixed, { waitingOn: 'review' });
  const mixedSent = run(mixed).find((x) => x.s === REX);
  assert.ok(mixedSent && mixedSent.text.includes(', #' + plainOne + ' can be marked as waiting on them') && !mixedSent.text.includes('#' + onReview + ' can be marked') && !mixedSent.text.includes('#' + onReview + ' and #'), mixedSent && mixedSent.text);
  // Review 2: the builder found through builtWho (the last marker left the project) is not offered it: its mark would be a new one.
  const left = project(); built(left, { over: { builtBy: 'someone-gone', builtWho: [REX] } });
  const leftSent = run(left);
  assert.equal(leftSent.length, 1, 'CONTROL: REX is still told, as builder');
  assert.ok(!leftSent[0].text.includes('--waiting person'), leftSent[0].text);
  const allOn = bu.tellText({ projectId: 'p1', project: 'P', tasks: [{ n: 3, sentence: 'x', days: 20 }, { n: 4, sentence: 'y', days: 20 }] });
  assert.ok(!allOn.includes('--waiting person'), 'no item offers it: ' + allOn);
  assert.ok(!/\u2014/.test(sent[0].text + list[0].text), 'an em dash');
});

test('#11918: the suggested mark, followed by the builder, is a change of the wait alone (no ready notice, note and time kept); a new note is not (review 1)', () => {
  const id = project(); const n = built(id);
  assert.equal(run(id).length, 1, 'CONTROL: the nudge is sent for the mark');
  const was = stored(id, n);
  const out = tasks.setBuilt(id, n, { by: REX, waitingOn: 'person' });
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.equal(out.waitsOnly, true, 'the board sends a ready notice for anything but a wait-only change: ' + JSON.stringify(out));
  const now = stored(id, n);
  assert.equal(now.builtWaitingOn, 'person');
  assert.equal(now.builtNote, was.builtNote, 'the note was kept');
  assert.equal(now.builtAt, was.builtAt, 'the mark kept its time, so this nudge is not sent again for it');
  assert.equal(run(id).length, 0, 'the told-once record survives the wait-only mark, so the nudge is not sent again');
  const id2 = project(); const m = built(id2);
  const out2 = tasks.setBuilt(id2, m, { by: REX, note: 'a new line for the person', waitingOn: 'person' });
  assert.equal(out2.ok, true, JSON.stringify(out2));
  assert.notEqual(out2.waitsOnly, true, 'CONTROL: a mark with a new note is new work, which notifies the person');
  const other = project(); const k = built(other);
  const out3 = tasks.setBuilt(other, k, { by: ADA, waitingOn: 'person' });
  assert.equal(out3.ok, true, JSON.stringify(out3));
  assert.notEqual(out3.waitsOnly, true, 'CONTROL: from an agent whose mark it is not, it is a new mark (why only the marker is offered it)');
});
