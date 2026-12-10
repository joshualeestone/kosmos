'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#4273)

/**
 * kosmos#10696 part 1: before a repeating task's run is called missed, Kosmos looks for it in the project room. A post
 * by one of the task's holders inside the missed run's window turns "missed" into a question ("was that the run?") on
 * the holder's due line, the reviewer's missed line and the task page. Every case that must NOT ask has a control in the
 * same test that does, so a check that never finds a post cannot pass, and one that finds every post cannot either.
 *
 * ⚠️ SANDBOX BOTH ROOTS BEFORE REQUIRING anything that reads them.
 *
 *   node --test engine/repeatfix-10696.test.js
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

process.env.AGENT_WORKFORCE_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-rf-data-'));
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-rf-proj-'));
const FLEET_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-rf-fleet-'));
process.env.AGENT_WORKFORCE_WORKERS = path.join(FLEET_ROOT, 'workers');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(FLEET_ROOT, 'claude.json');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(FLEET_ROOT, 'launch');

const test = require('node:test');
const assert = require('node:assert/strict');
const store = require('../engine/store');
const projects = require('../engine/projects');
const tasks = require('../engine/tasks');
const taskrepeat = require('../engine/taskrepeat');
const rd = require('../engine/repeatdue');
const mt = require('../engine/missedtell');
const fleet = require('../test-support/fleet');
test.after(() => { try { fleet.restore(); } catch { /* best effort */ } fs.rmSync(FLEET_ROOT, { recursive: true, force: true }); });
const BASE = fleet.install([fleet.agent('ada', { state: 'idle' }), fleet.agent('rex', { state: 'idle' })]).agents;
const sessionOf = (name) => (BASE.find((c) => (c.sessionName || '').startsWith(name)) || {}).sessionName;
const ADA = sessionOf('ada');
const REX = sessionOf('rex');

const at = (y, mo, d, h, mi) => new Date(y, mo - 1, d, h, mi, 0, 0).getTime();
const NOW = at(2026, 11, 16, 11, 0);   // today's 9:30am slot was missed (grace 15 minutes), tomorrow's is not due
const iso = (ms) => new Date(ms).toISOString();

/* A daily-9:30 task held by REX, last run yesterday at 9:31, reviewed by ADA. */
function fixture(extra = {}) {
  const p = projects.create({ name: 'Daily ' + Math.random().toString(36).slice(2) });
  const n = tasks.create(p.id, { sentence: 'Community feed check' }).number;
  const ago = iso(NOW - 27 * 86400000);
  projects.mutate(p.id, (x) => ({
    ...x, agents: [ADA, REX], createdAt: ago,   // born before the posts, or the room log drops them as an earlier project's (#7185)
    tasks: x.tasks.map((t) => (t.number === n ? { ...t, repeat: { every: 'day', at: '09:30' }, repeatSetAt: ago, lastRunAt: iso(at(2026, 11, 15, 9, 31)),
      repeatReviewer: ADA, repeatReviewerSetAt: ago,
      parts: [{ n: 1, sentence: 'Community feed check', who: REX, createdAt: ago }], ...extra } : t)),
  }));
  return { id: p.id, n };
}
const taskOf = (id, n) => tasks.byNumber(projects.readAll().find((x) => x.id === id), n);
const only = (id) => projects.readAll().filter((x) => x.id === id);
const post = (project, from, ms, more = {}) => ({ kind: 'post', id: 'm' + Math.floor(Math.random() * 1e6), from, project, to: [], text: 'report', outcomes: {}, at: iso(ms), ...more });
const SLOT = at(2026, 11, 16, 9, 30);

test('#10696 part 1: a holder\'s post in the window is found; controls: before the window, after the next slot, another agent, another room', () => {
  const { id, n } = fixture();
  const t = taskOf(id, n);
  const inside = post(id, REX, at(2026, 11, 16, 9, 40));
  assert.equal(taskrepeat.runPostFor(t, id, SLOT, [inside], NOW).id, inside.id, 'a post at 9:40 is found');
  const early = post(id, REX, at(2026, 11, 16, 9, 5));
  assert.equal(taskrepeat.runPostFor(t, id, SLOT, [early], NOW).id, early.id, 'a post inside the early window (25 minutes before) is found');
  // Controls, each beside a found one so the reason it is not found is the window, the agent or the room.
  assert.equal(taskrepeat.runPostFor(t, id, SLOT, [post(id, REX, at(2026, 11, 16, 8, 0))], NOW), null, 'a post before the early window is not the run');
  assert.equal(taskrepeat.runPostFor(t, id, SLOT, [post(id, ADA, at(2026, 11, 16, 9, 40))], NOW), null, 'a post by an agent who does not hold the task');
  assert.equal(taskrepeat.runPostFor(t, id, SLOT, [post('elsewhere', REX, at(2026, 11, 16, 9, 40))], NOW), null, 'a post in another room');
  assert.equal(taskrepeat.runPostFor(t, id, SLOT, [{ ...inside, kind: 'message' }], NOW), null, 'a direct message is not a room post');
  assert.equal(taskrepeat.runPostFor(t, id, SLOT, [post(id, REX, at(2026, 11, 17, 9, 31))], at(2026, 11, 17, 10, 0)), null, 'a post after the next slot answers that one, not this');
  const run = { ...t, lastRunAt: iso(at(2026, 11, 16, 9, 20)) };
  assert.equal(taskrepeat.runPostFor(run, id, SLOT, [post(id, REX, at(2026, 11, 16, 9, 10))], NOW), null, 'a post before the last recorded run was that run\'s');
  assert.equal(taskrepeat.runPostFor({ ...t, repeat: null }, id, SLOT, [inside], NOW), null, 'a task that does not repeat');
  const later = post(id, REX, at(2026, 11, 16, 10, 0), { attachments: [{ id: 'f1', name: 'feed-report.md' }] });
  const got = taskrepeat.runPostFor(t, id, SLOT, [inside, later], NOW);
  assert.equal(got.id, later.id, 'the latest of two is named');
  assert.equal(got.file, 'feed-report.md', 'with its file');
});

test('#10696 part 1: the holder\'s due line asks "was that the run?" with the command; control: no post keeps the old line', () => {
  const { id, n } = fixture({ repeatReviewer: null, repeatReviewerSetAt: null });
  const p = post(id, REX, at(2026, 11, 16, 9, 40), { attachments: [{ id: 'f1', name: 'feed-report.md' }] });
  const [asked] = rd.owed(only(id), NOW, [p]);
  assert.equal(asked.post.id, p.id);
  const text = rd.tellText(asked, NOW);
  assert.match(text, new RegExp('no run is recorded for the one due today at 9:30am, but \\S+ posted ' + p.id + ' with the file feed-report\\.md in the room today at 9:40am: was that the run\\?'));
  assert.match(text, new RegExp('kosmos task ran ' + id + ' ' + n + ' --note "the run was ' + p.id + '"'));
  assert.doesNotMatch(text, /has not been reported/, 'it does not say the run was not done');
  const [plainItem] = rd.owed(only(id), NOW, []);
  assert.equal(plainItem.post, undefined);
  assert.match(rd.tellText(plainItem, NOW), /has not been reported\. Run it now/, 'control: with no post the line says it was missed');
});

test('#10696 part 1: the reviewer\'s missed line asks before saying it was missed; control: no post keeps it', () => {
  const { id } = fixture();
  const p = post(id, REX, at(2026, 11, 16, 9, 40));
  const [item] = mt.owed(only(id), NOW, [p]);
  assert.equal(item.post.id, p.id);
  assert.match(mt.tellText(item, (s) => (s === REX ? 'Rex' : s), NOW), new RegExp('Rex posted ' + p.id + ' in the room today at 9:40am: was that the run\\? If it was, ask them to record it'));
  const [none] = mt.owed(only(id), NOW, []);
  assert.doesNotMatch(mt.tellText(none, undefined, NOW), /was that the run/, 'control');
});

test('#10696 part 1: wired: the sweeps and the task page read the room log itself (no rows passed); control: an empty log', () => {
  const { id, n } = fixture();
  const log = path.join(store.ROOT, 'messages.jsonl');
  fs.rmSync(log, { force: true });
  assert.equal(rd.owed(only(id), NOW).find((x) => x.n === n).post, undefined, 'control: no log, no post');
  const p = post(id, REX, at(2026, 11, 16, 9, 40));
  fs.writeFileSync(log, JSON.stringify(p) + '\n');
  assert.equal(rd.owed(only(id), NOW).find((x) => x.n === n).post.id, p.id, 'the due tell reads the log');
  assert.equal(mt.owed(only(id), NOW).find((x) => x.n === n).post.id, p.id, 'the missed tell reads the log');
  const page = projects.readAll().find((x) => x.id === id);
  const f = taskrepeat.fieldsOf({ ...tasks.byNumber(page, n), projectId: id }, NOW);
  assert.equal(f.repeatRunPost, p.id, 'the task page names the post');
  assert.match(f.repeatRunPostWords, /was that the run\?$/);
  assert.equal(f.repeatRunPostFrom, REX, 'the poster, for the page to name');
  assert.equal(f.repeatRunPostWhen, 'today at 9:40am');
  const noRoom = taskrepeat.fieldsOf({ ...tasks.byNumber(page, n) }, NOW);
  assert.equal(noRoom.repeatRunPost, undefined, 'without its project the page does not guess a room');
  assert.ok(noRoom.repeatMissedLine, 'and still says the run was missed');
  fs.rmSync(log, { force: true });
});

test('#10696 part 2: a title naming a weekday the weekly rule never runs on is said; controls: no weekday, the same day, a daily rule', () => {
  const fri = { every: 'week', day: 5, at: '09:00' };
  assert.equal(taskrepeat.titleDayClash('Monday report', fri), 'The title says Monday, but it repeats on Fridays.');
  assert.equal(taskrepeat.titleDayClash('send the mondays digest', fri), 'The title says Monday, but it repeats on Fridays.', 'plural and lower case');
  assert.equal(taskrepeat.titleDayClash('Tuesday and Thursday sync', fri), 'The title says Tuesday and Thursday, but it repeats on Fridays.');
  assert.equal(taskrepeat.titleDayClash('weekly report', fri), '', 'control: a title with no weekday');
  assert.equal(taskrepeat.titleDayClash('Friday report', fri), '', 'control: the rule\'s own day');
  assert.equal(taskrepeat.titleDayClash('Monday or Friday report', fri), '', 'control: one of the named days is the rule\'s');
  assert.equal(taskrepeat.titleDayClash('Monday report', { every: 'day', at: '09:00' }), '', 'control: a daily rule runs on Monday too');
  assert.equal(taskrepeat.titleDayClash('Sat down with the Sun report', fri), '', 'control: short forms are ordinary words');
  assert.equal(taskrepeat.titleDayClash('Monday report', null), '', 'control: a task that does not repeat');
});

test('#10696 part 2: the task page fields carry the words; control: an agreeing title does not', () => {
  const f = taskrepeat.fieldsOf({ sentence: 'Monday report', repeat: { every: 'week', day: 5, at: '09:00' }, repeatSetAt: iso(NOW - 86400000) }, NOW);
  assert.equal(f.repeatTitleClash, 'The title says Monday, but it repeats on Fridays.');
  assert.equal(taskrepeat.fieldsOf({ sentence: 'Friday report', repeat: { every: 'week', day: 5, at: '09:00' }, repeatSetAt: iso(NOW - 86400000) }, NOW).repeatTitleClash, undefined);
});
