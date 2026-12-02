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
  assert.match(first.sent[0].text, new RegExp('close it: kosmos task close ' + id + ' ' + n + '\\. Add --not-run if it never ran\\.'));
  assert.match(first.sent[0].text, new RegExp('kosmos task message ' + id + ' ' + n + ' "<why>"; there is no kosmos command to move the date, your person moves it on the task page'));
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

test('#9436: today\'s date, a date to come, no date, a closed task, a paused or archived project, a holder switched off, a repeat, a long-gone date, a built task and a task nobody holds are not told; a live one is', () => {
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
  quiet.push(fixture({ repeat: { every: 'day', at: '09:30' } }, {}, ADA));   // review 1: a repeat (repeatdue.js tells its runs)
  quiet.push(fixture({ dueDate: '2026-11-25' }, {}, ADA));   // review 1: four days gone, older than RECENT_DAYS
  quiet.push(fixture({ builtAt: new Date(NOW - 86400000).toISOString(), builtBy: ADA, builtWho: [ADA] }, {}, ADA));   // review 2: handed over as built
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

test('#9436 review 1: a date is told for RECENT_DAYS days after it passes, and never once it is older (no burst on a first upgrade)', () => {
  assert.equal(dp.RECENT_DAYS, 3);
  const oldest = fixture({ dueDate: '2026-11-26' });   // three days gone: still told
  assert.equal(run([oldest.id]).sent.length, 1, 'the oldest date still told');
  const many = Array.from({ length: 5 }, (_, i) => fixture({ dueDate: '2026-10-0' + (i + 1) }));
  assert.equal(dp.owed(only(...many.map((x) => x.id)), NOW).length, 0, 'weeks-old dates owe nobody a line');
  const later = at(2026, 11, 30, 10, 0);
  const one = fixture({ dueDate: '2026-11-26' });
  assert.equal(dp.owed(only(one.id), later).length, 0, 'the same date a day later is past the window');
});

test('#9436 review 1: the one-line-per-minute rule shared with the other tells, and the hourly limit, hold the line back', () => {
  const { id } = fixture();
  let r = run([id], { recentTyped: new Map([[REX, NOW - 30000]]) });
  assert.equal(r.sent.length, 0);
  assert.equal(r.r.results[0].because, 'one line to an agent per minute');
  r = run([id], { limit: { on: true, perHour: 1 }, sent: [NOW - 60000] });
  assert.equal(r.sent.length, 0);
  assert.match(r.r.results[0].because, /limit of 1 an hour is reached/);
  const recent = new Map([[REX, NOW - 61000]]);
  r = run([id], { recentTyped: recent, limit: { on: true, perHour: 2 }, sent: [NOW - 60000] });
  assert.equal(r.sent.length, 1, 'CONTROL: told once a minute has gone and the hour has room');
  assert.equal(recent.get(REX), NOW, 'and the shared map records it for the other tells');
});

test('#9436 review 3: on a task the holder does not alone hold, or the person held, the line asks the person instead of naming the close', () => {
  const made = new Date(NOW - 5 * 86400000).toISOString();
  const two = fixture({ parts: [{ n: 1, sentence: 'a', who: REX, createdAt: made }, { n: 2, sentence: 'b', who: ADA, createdAt: made }] });
  const nobody = fixture({ parts: [{ n: 1, sentence: 'a', who: REX, createdAt: made }, { n: 2, sentence: 'b', createdAt: made }] });
  const personHold = fixture({ onHold: true, onHoldByPerson: true });
  for (const x of [two, nobody, personHold]) {
    const r = run([x.id]);
    assert.equal(r.sent.length, 1, JSON.stringify(r.r.results.map((y) => [y.act, y.because])));
    assert.doesNotMatch(r.sent[0].text, /kosmos task close/, 'not the holder\'s call to close');
    assert.match(r.sent[0].text, /ask your person whether to close it: other work on it, or their hold, makes that their call\./);
  }
  const alone = fixture({ onHold: true });
  assert.match(run([alone.id]).sent[0].text, /close it: kosmos task close /, 'CONTROL: its own hold on a task it alone holds');
});

test('#9436 review 3: a built mark spares only the holders it covers; a closed part\'s holder is not told', () => {
  const made = new Date(NOW - 5 * 86400000).toISOString();
  const built = new Date(NOW - 86400000).toISOString();
  const partly = fixture({ parts: [{ n: 1, sentence: 'a', who: ADA, createdAt: made }, { n: 2, sentence: 'b', who: REX, createdAt: made }],
    builtAt: built, builtBy: ADA, builtWho: [ADA] });
  let r = run([partly.id]);
  assert.deepEqual(r.sent.map((x) => x.s), [REX], 'ada\'s mark does not cover rex: ' + JSON.stringify(r.r.results.map((y) => [y.act, y.because])));
  const closedPart = fixture({ parts: [{ n: 1, sentence: 'a', who: ADA, createdAt: made, closedAt: built }, { n: 2, sentence: 'b', who: REX, createdAt: made }] });
  assert.deepEqual(dp.owed(only(closedPart.id), NOW)[0].holders, [REX], 'the closed part\'s holder is not a holder');
  r = run([closedPart.id]);
  assert.deepEqual(r.sent.map((x) => x.s), [REX], 'only the open part\'s holder');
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
  // Review 1: the gates the sibling tells share, by name, so dropping one fails here.
  assert.match(block[1], /recentTyped: TELL_TYPED/);
  assert.match(block[1], /sent: AGENT_NUDGE_SENT/);
  assert.match(block[1], /const allowed = agentnudge\.nudgeEnabled\(liveExecution\.liveExecutionAllowed\(\), process\.env\);/);
  assert.match(block[1], /limit: \(\(\) => \{ try \{ return limits\.read\(\); \}/);
  assert.match(block[1], /TELL_TYPED\.set\(x\.holder, Date\.now\(\)\)/);
  assert.doesNotMatch(block[1], /heartbeatSetting/, 'not skipped when the Prompter is on: it says nothing about due dates');
});
