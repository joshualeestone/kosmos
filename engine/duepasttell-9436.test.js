'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#4273)

/**
 * kosmos#9436 item 2 slice 2: an open task whose due date has passed is told to its holder once per date
 * (engine/duepasttell.js). Each "not told" case has a control in the same test that IS told, so a sweep that tells
 * nobody at all cannot pass.
 *
 * ⚠️ SANDBOX BOTH ROOTS BEFORE REQUIRING anything that reads them.
 *
 *   node --test engine/duepasttell-9436.test.js
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

process.env.AGENT_WORKFORCE_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-dp-data-'));
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-dp-proj-'));
const FLEET_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-dp-fleet-'));
process.env.AGENT_WORKFORCE_WORKERS = path.join(FLEET_ROOT, 'workers');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(FLEET_ROOT, 'claude.json');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(FLEET_ROOT, 'launch');

const test = require('node:test');
const assert = require('node:assert/strict');
const projects = require('../engine/projects');
const tasks = require('../engine/tasks');
const taskchat = require('../engine/taskchat');
const dp = require('../engine/duepasttell');
const phrase = require('../engine/taskactphrase');
const fleet = require('../test-support/fleet');
test.after(() => { try { fleet.restore(); } catch { /* best effort */ } fs.rmSync(FLEET_ROOT, { recursive: true, force: true }); });
const BASE = fleet.install([fleet.agent('ada', { state: 'idle' }), fleet.agent('rex', { state: 'idle' })]).agents;
const sessionOf = (name) => (BASE.find((c) => (c.sessionName || '').startsWith(name)) || {}).sessionName;
const ADA = sessionOf('ada');
const REX = sessionOf('rex');

const at = (y, mo, d, h, mi) => new Date(y, mo - 1, d, h, mi, 0, 0).getTime();
const NOW = at(2026, 11, 29, 10, 0);   // local; 2026-11-28 has passed, 2026-11-29 has not
const DELIVERY = { PLACED: 'placed', UNCONFIRMED: 'unconfirmed', NOT_FOUND: 'not-found' };

/* A project with one task held by REX, due 2026-11-28 unless `extra` says otherwise. */
function fixture(extra = {}, projExtra = {}, holder = REX) {
  const p = projects.create({ name: 'Books ' + Math.random().toString(36).slice(2, 8) });
  const n = tasks.create(p.id, { sentence: 'Send the November invoices' }).number;
  const made = new Date(NOW - 5 * 86400000).toISOString();
  projects.mutate(p.id, (x) => ({
    ...x, agents: [ADA, REX], ...projExtra,
    tasks: x.tasks.map((t) => (t.number === n ? { ...t, dueDate: '2026-11-28',
      parts: [{ n: 1, sentence: 'Send the November invoices', who: holder, createdAt: made }], ...extra } : t)),
  }));
  return { id: p.id, n };
}
const stored = (id, n) => tasks.byNumber(projects.readAll().find((x) => x.id === id), n);
const only = (...ids) => projects.readAll().filter((x) => ids.includes(x.id));
const settled = () => new Map([[ADA, { since: NOW - 120000, at: NOW - 60000 }], [REX, { since: NOW - 120000, at: NOW - 60000 }]]);
function run(ids, over = {}) {
  const sent = [];
  const deliver = (s, text) => { sent.push({ s, text }); return { state: 'placed' }; };
  const o = { projects: only(...ids), roster: BASE, now: NOW, allowed: true, limit: { on: false }, sent: [], book: new Map(), deliver, DELIVERY, idleSeen: settled(), ...over };
  return { sent, r: dp.sweep(o) };
}

test('#9436: an open task past its due date is told to its holder once, with what to do', () => {
  const { id, n } = fixture();
  const first = run([id]);
  assert.equal(first.sent.length, 1, 'told once');
  assert.equal(first.sent[0].s, REX, 'to the holder');
  assert.match(first.sent[0].text, new RegExp('^Kosmos: your task #' + n + ' in Books \\w+, "Send the November invoices", was due 2026-11-28, and that date has passed while it is still open\\. '));
  assert.match(first.sent[0].text, new RegExp('close it with kosmos task close ' + id + ' ' + n + ' \\(add --not-run'));
  assert.match(first.sent[0].text, new RegExp('kosmos task message ' + id + ' ' + n + ' "<why>"; only your person can move the date'));
  assert.match(first.sent[0].text, /Kosmos tells you this once for this date\.$/);
  assert.doesNotMatch(first.sent[0].text, /—/, 'no em dash');
  const s = stored(id, n);
  assert.equal(s.duePassedTold.date, '2026-11-28');
  assert.equal(s.duePassedTold.who, REX);
  assert.equal(s.duePassedTold.reached, true);
  assert.equal(run([id]).sent.length, 0, 'never twice, even with a fresh board memory (a restart)');
  const ev = taskchat.read(id, n).filter((e) => e.kind === 'due-passed-told');
  assert.equal(ev.length, 1, 'one history row');
  assert.equal(phrase.phrase(ev[0], (x) => (x === REX ? 'Rex' : x)), 'Its due date, 2026-11-28, passed; Rex was told');
});

test('#9436: today\'s date, a date to come, no date, a closed task, a paused or archived project, a holder switched off and a task nobody holds are not told; a live one is', () => {
  /* Each filtered fixture is held by ADA and the live one by REX, so the one-line-per-agent rule cannot be what keeps
     the filtered ones quiet: a broken filter would send ADA a line. */
  const quiet = [
    fixture({ dueDate: '2026-11-29' }, {}, ADA),
    fixture({ dueDate: '2026-12-01' }, {}, ADA),
    fixture({ dueDate: null }, {}, ADA),
    fixture({ closedAt: new Date(NOW - 3600000).toISOString() }, {}, ADA),
    fixture({}, { paused: true }, ADA),
    fixture({}, { archived: true }, ADA),
  ];
  const nobody = fixture({ parts: [{ n: 1, sentence: 'x', createdAt: new Date(NOW).toISOString() }] }, {}, ADA);
  quiet.push(fixture({}, { swarmOff: [ADA] }, ADA));   // a holder switched off in the project
  const live = fixture();
  const r = run([...quiet, nobody, live].map((x) => x.id));
  assert.deepEqual(r.sent.map((x) => x.s), [REX], 'only the live one: ' + JSON.stringify(r.r.results.map((x) => [x.n, x.act, x.because])));
  assert.equal(dp.owed(only(...quiet.map((x) => x.id), nobody.id), NOW).length, 0);
});

test('#9436: a held task is told too (the reported case); one held waiting on the person says to tell them', () => {
  const held = fixture({ onHold: true });
  const forPerson = fixture({ onHold: true, onHoldForPerson: true }, {}, ADA);
  const r = run([held.id, forPerson.id]);
  assert.equal(r.sent.length, 2, JSON.stringify(r.r.results.map((x) => [x.n, x.act, x.because])));
  const toRex = r.sent.find((x) => x.s === REX).text;
  const toAda = r.sent.find((x) => x.s === ADA).text;
  assert.match(toRex, /that date has passed while it is still on hold\. If it is no longer wanted/);
  assert.match(toAda, /that date has passed while it is still on hold, waiting on your person\. Tell your person the date has passed, and ask whether it is still wanted\./);
});

test('#9436: a date moved after the line is told again once it too has passed; one moved into the future is not', () => {
  const { id, n } = fixture();
  assert.equal(run([id]).sent.length, 1);
  tasks.setDue(id, n, '2026-12-05');
  assert.equal(run([id]).sent.length, 0, 'a date to come');
  assert.equal(run([id], { now: at(2026, 12, 6, 10, 0), idleSeen: new Map([[REX, { since: at(2026, 12, 6, 9, 50), at: at(2026, 12, 6, 9, 59) }]]) }).sent.length, 1,
    'the new date, once passed, is a new line');
  assert.equal(stored(id, n).duePassedTold.date, '2026-12-05');
  assert.equal(taskchat.read(id, n).filter((e) => e.kind === 'due-passed-told').length, 2);
});

test('#9436: a holder off the project is not spent; a busy or just-idle holder and a board that may not type are held; each is told once that clears', () => {
  const { id, n } = fixture();
  projects.mutate(id, (x) => ({ ...x, agents: [ADA] }));
  let r = run([id]);
  assert.equal(r.sent.length, 0);
  assert.equal(r.r.results[0].because, 'no holder is on the project');
  assert.equal(stored(id, n).duePassedTold, undefined, 'not spent');
  projects.mutate(id, (x) => ({ ...x, agents: [ADA, REX] }));
  r = run([id], { allowed: false });
  assert.equal(r.sent.length, 0);
  assert.equal(r.r.results[0].because, 'Kosmos does not type into agents yet');
  r = run([id], { idleSeen: new Map([[REX, { since: NOW - 5000, at: NOW - 1000 }]]) });
  assert.equal(r.sent.length, 0);
  assert.equal(r.r.results[0].because, 'the holder has only just gone idle');
  r = run([id], { deliver: () => ({ state: 'placed', busy: true }) });
  assert.equal(r.r.results[0].because, 'the holder cannot take a line just now');
  assert.equal(stored(id, n).duePassedTold, undefined, 'a busy holder spends no try');
  assert.equal(run([id]).sent.length, 1, 'CONTROL: told once nothing holds it back');
});

test('#9436: a delivery that reaches nothing is tried three times, then recorded as not reached and never again', () => {
  const { id, n } = fixture();
  const book = new Map();
  const miss = () => ({ state: 'not-found' });
  for (let i = 1; i <= dp.MAX_TRIES; i++) {
    const t = NOW + i * 120000;
    run([id], { book, deliver: miss, now: t, idleSeen: new Map([[REX, { since: t - 120000, at: t - 60000 }]]) });
    assert.equal(stored(id, n).duePassedTold === undefined, i < dp.MAX_TRIES, 'try ' + i);
  }
  assert.equal(stored(id, n).duePassedTold.reached, false);
  assert.equal(phrase.phrase(taskchat.read(id, n).find((e) => e.kind === 'due-passed-told'), () => 'Rex'), 'Its due date, 2026-11-28, passed; Kosmos could not reach Rex');
  assert.equal(run([id]).sent.length, 0, 'never again for this date');
});

test('#9436: the told row is not activity, so a quiet task keeps reading as quiet', () => {
  const { id, n } = fixture();
  const before = tasks.lastActivityOf(id, stored(id, n));
  assert.equal(run([id]).sent.length, 1, 'premise: a row was written');
  assert.ok(taskchat.read(id, n).some((e) => e.kind === 'due-passed-told'));
  assert.equal(tasks.lastActivityOf(id, stored(id, n)), before);
});

test('#9436: the board runs the sweep on a timer, with the Prompter on or off', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const block = /const duePassedTick = setInterval\(\(\) => \{([\s\S]*?)\}, 60000\);/.exec(src);
  assert.ok(block, 'the tick is in server.js');
  assert.match(block[1], /duepasttell\.owed\(projs\)/);
  assert.match(block[1], /duepasttell\.sweep\(\{/);
  assert.doesNotMatch(block[1], /heartbeatSetting/, 'not skipped when the Prompter is on: it says nothing about due dates');
});
