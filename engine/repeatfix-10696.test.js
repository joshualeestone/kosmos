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
  assert.equal(taskrepeat.runPostFor(t, id, SLOT, [post(id, REX, at(2026, 11, 16, 7, 0))], NOW), null, 'a post before the early window (2 hours, #12130) is not the run');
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

/* Review 1 fixes. */
test('#10696 review 1: a post inside the NEXT slot\'s early window answers that slot, not this one; control: just before it', () => {
  const { id, n } = fixture();
  const t = taskOf(id, n);
  const later = at(2026, 11, 17, 10, 0);
  assert.equal(taskrepeat.runPostFor(t, id, SLOT, [post(id, REX, at(2026, 11, 17, 7, 40))], later), null, '110 minutes before tomorrow\'s slot is tomorrow\'s run (#12130: a 2-hour window)');
  const ok = post(id, REX, at(2026, 11, 17, 7, 20));
  assert.equal(taskrepeat.runPostFor(t, id, SLOT, [ok], at(2026, 11, 17, 7, 29)).id, ok.id, 'control: 130 minutes before it is still today\'s, asked before the 7:30am record-by time');
  // kosmos#12130 review 3: past the record-by time the post is still found (the line says "not recorded", not "missed").
  assert.equal(taskrepeat.runPostFor(t, id, SLOT, [ok], at(2026, 11, 17, 7, 45)).id, ok.id, 'the post is still found at 7:45am');
});

test('#12130 review 3: past the record-by time no line offers to record the post as the run, since a record then answers the next slot; control: before it', () => {
  const LATE = /was that the run\? It can no longer be recorded as that run: a run recorded now counts for the next one\./;
  // Review 4: the holder still gets a next step, a fresh run recorded with the plain command (no --note naming the post).
  const FRESH = /counts for the next one\. Run it now and record it with kosmos task ran \S+ \d+\.$/;
  const late = at(2026, 11, 17, 7, 45);   // tomorrow's 9:30am slot's 2-hour window is open; the record-by time was 7:30am
  const before = at(2026, 11, 17, 7, 20);
  const holder = fixture({ repeatReviewer: null, repeatReviewerSetAt: null });
  const p = post(holder.id, REX, at(2026, 11, 16, 9, 40));
  const [was] = rd.owed(only(holder.id), late, [p]);
  assert.ok(was && was.post, 'the holder is still asked about the post');
  assert.equal(was.byWords, '', 'no record-by time is left');
  const text = rd.tellText(was, late, REX);
  assert.match(text, LATE);
  assert.match(text, FRESH, 'a fresh run is offered: ' + text);
  assert.doesNotMatch(text, /--note/, 'the post is not offered as the run: ' + text);
  const [ok] = rd.owed(only(holder.id), before, [p]);
  assert.match(rd.tellText(ok, before, REX), /If it was, record it before today at 7:30am with kosmos task ran /, 'control: before it the command is offered');
  const self = fixture({ repeatReviewer: REX });
  const sp = post(self.id, REX, at(2026, 11, 16, 9, 40));
  const [mine] = mt.owed(only(self.id), late, [sp]);
  const said = mt.tellText(mine, (s) => s, late);
  assert.match(said, LATE);
  assert.match(said, /counts for the next one\. Check whether it ran/, 'the sentence after it starts with a capital');
  assert.doesNotMatch(said, /kosmos task ran/, 'no record command for the reviewer either: ' + said);
  assert.match(mt.tellText(mt.owed(only(self.id), before, [sp])[0], (s) => s, before), /If it was, record it before today at 7:30am with kosmos task ran /, 'control');
  const part = { projectId: holder.id, n: holder.n, sentence: 'x', dueWords: 'today at 9:30am', runPost: { id: p.id, words: 'you posted ' + p.id + ' in the room today at 9:40am: was that the run?' } };
  const nt = require('../engine/agentnudge').nudgeText(part);
  assert.match(nt, LATE);
  assert.match(nt, /counts for the next one\. Run it now and record it with kosmos task ran \S+ \d+\./, 'a fresh run is offered: ' + nt);
  assert.doesNotMatch(nt, /--note/, 'the post is not offered as the run: ' + nt);
  assert.match(require('../engine/agentnudge').nudgeText({ ...part, byWords: 'tomorrow at 7:30am' }), /If it was, record it before tomorrow at 7:30am with kosmos task ran /, 'control');
});

test('#10696 review 1: the agent told reads "you posted"; a reviewer who posted records it, another asks with the full command', () => {
  const { id, n } = fixture({ repeatReviewer: null, repeatReviewerSetAt: null });
  const p = post(id, REX, at(2026, 11, 16, 9, 40));
  const [item] = rd.owed(only(id), NOW, [p]);
  assert.match(rd.tellText(item, NOW, REX), /, but you posted /);
  assert.match(rd.tellText(item, NOW, ADA), new RegExp(', but ' + REX + ' posted '), 'control: another holder is told the name');
  const self = fixture({ repeatReviewer: REX });
  const [mine] = mt.owed(only(self.id), NOW, [post(self.id, REX, at(2026, 11, 16, 9, 40))]);
  assert.match(mt.tellText(mine, (s) => s, NOW), new RegExp('You posted m\\d+ in the room today at 9:40am: was that the run\\? If it was, record it before tomorrow at 7:30am with kosmos task ran ' + self.id + ' ' + self.n + ' --note "the run was m\\d+"\\.'));
  const other = fixture();
  const [theirs] = mt.owed(only(other.id), NOW, [post(other.id, REX, at(2026, 11, 16, 9, 40))]);
  assert.match(mt.tellText(theirs, (s) => s, NOW), new RegExp('If it was, ask them to record it before tomorrow at 7:30am with kosmos task ran ' + other.id + ' ' + other.n + '\\.'));
});

test('#10696 review 1: kosmos task show says both lines; control: without the fields it says neither', () => {
  const tasklist = require('../engine/tasklist');
  const row = { number: 4, sentence: 'Monday report', projectId: 'p', isClosed: false, repeatWords: 'every Friday at 9am',
    repeatMissedLine: 'the run due today at 9am did not happen.', repeatRunPostWords: 'rex posted m42 in the room today at 9:10am: was that the run?',
    repeatTitleClash: 'The title says Monday, but it repeats on Fridays.' };
  const out = tasklist.showLines({ tasks: [row] }, 4, 'p').lines.join('\n');
  assert.match(out, /Was it run\?: rex posted m42 in the room today at 9:10am: was that the run\?/);
  assert.match(out, /Check the day: The title says Monday, but it repeats on Fridays\./);
  const bare = tasklist.showLines({ tasks: [{ ...row, repeatRunPostWords: undefined, repeatTitleClash: undefined }] }, 4, 'p').lines.join('\n');
  assert.doesNotMatch(bare, /Was it run|Check the day/);
});

test('#10696 review 1: the page reads one project\'s posts, grouped once per change of the log', () => {
  const { id } = fixture();
  const log = path.join(store.ROOT, 'messages.jsonl');
  fs.rmSync(log, { force: true });
  const a = post(id, REX, at(2026, 11, 16, 9, 40));
  fs.writeFileSync(log, JSON.stringify(a) + '\n' + JSON.stringify(post('other-room', REX, at(2026, 11, 16, 9, 41))) + '\n');
  const first = taskrepeat.roomPostsOf(id);
  assert.deepEqual(first.map((r) => r.id), [a.id], 'only this project\'s posts');
  assert.deepEqual(taskrepeat.roomPostsOf(id), first, 'the same posts while the log is unchanged');
  assert.notEqual(taskrepeat.roomPostsOf(id), first, 'review 3: a copy each time, never the cached list');
  const b = post(id, REX, at(2026, 11, 16, 9, 45));
  fs.appendFileSync(log, JSON.stringify(b) + '\n');
  assert.deepEqual(taskrepeat.roomPostsOf(id).map((r) => r.id), [a.id, b.id], 'a new post is seen');
  fs.rmSync(log, { force: true });
});

/* Review 2 fixes. */
test('#10696 review 2: beside the question the missed line says "not recorded", never "did not happen"; control: no post', () => {
  const { id, n } = fixture();
  const log = path.join(store.ROOT, 'messages.jsonl');
  fs.rmSync(log, { force: true });
  const t = { ...taskOf(id, n), projectId: id };
  assert.match(taskrepeat.fieldsOf(t, NOW).repeatMissedLine, /did not happen/, 'control: no post, the old words');
  fs.writeFileSync(log, JSON.stringify(post(id, REX, at(2026, 11, 16, 9, 40))) + '\n');
  const asked = taskrepeat.fieldsOf(t, NOW);
  assert.ok(asked.repeatRunPost);
  assert.match(asked.repeatMissedLine, /the run due today at 9:30am is not recorded\./);
  assert.doesNotMatch(asked.repeatMissedLine, /did not happen/);
  fs.rmSync(log, { force: true });
});

test('#10696 review 2: the holder\'s question keeps the earlier runs and the record-by time; control: one run, no earlier words', () => {
  const { id, n } = fixture({ repeatReviewer: null, repeatReviewerSetAt: null, lastRunAt: iso(at(2026, 11, 13, 9, 31)) });
  const [item] = rd.owed(only(id), NOW, [post(id, REX, at(2026, 11, 16, 9, 40))]);
  assert.equal(item.earlier, true, 'three runs are owed');
  const text = rd.tellText(item, NOW, REX);
  assert.match(text, /record it before tomorrow at 7:30am with kosmos task ran \S+ \d+ --note "the run was m\d+"\. If not, run it now and record it with kosmos task ran \S+ \d+, also before then \(ahead of the next one\)\. Earlier runs have not been reported either\./);
  const one = fixture({ repeatReviewer: null, repeatReviewerSetAt: null });
  const [single] = rd.owed(only(one.id), NOW, [post(one.id, REX, at(2026, 11, 16, 9, 40))]);
  assert.doesNotMatch(rd.tellText(single, NOW, REX), /earlier runs/, 'control');
  assert.match(rd.tellText(single, NOW, REX), new RegExp('kosmos task ran ' + one.id + ' ' + one.n));
  void n;
});

test('#10696 review 2: an unchanged log is not read again for the page; a changed one is', () => {
  const { id } = fixture();
  const messages = require('../engine/messages');
  const log = messages.LOG_FILE;
  fs.writeFileSync(log, JSON.stringify(post(id, REX, at(2026, 11, 16, 9, 40))) + '\n');
  const real = messages.record;
  let reads = 0;
  messages.record = (...a) => { reads += 1; return real.apply(messages, a); };
  try {
    taskrepeat.roomPostsOf(id);
    const after = reads;
    taskrepeat.roomPostsOf(id); taskrepeat.roomPostsOf(id);
    assert.equal(reads, after, 'two more lookups, no read');
    fs.appendFileSync(log, JSON.stringify(post(id, REX, at(2026, 11, 16, 9, 45))) + '\n');
    assert.equal(taskrepeat.roomPostsOf(id).length, 2);
    assert.equal(reads, after + 1, 'control: a changed log is read once');
  } finally { messages.record = real; fs.rmSync(log, { force: true }); }
});

test('#10696 review 2: with the projects\' birth stamps unknown, no post is used; control: known, it is', () => {
  const { id } = fixture();
  const messages = require('../engine/messages');
  fs.writeFileSync(messages.LOG_FILE, JSON.stringify(post(id, REX, at(2026, 11, 16, 9, 40))) + '\n');
  const real = messages.record;
  try {
    assert.equal(taskrepeat.roomPostsOf(id).length, 1, 'control');
    messages.record = (...a) => ({ ...real.apply(messages, a), stampsUnknown: true });
    fs.appendFileSync(messages.LOG_FILE, JSON.stringify(post(id, REX, at(2026, 11, 16, 9, 41))) + '\n');   // a change, so the page reads again
    assert.deepEqual(taskrepeat.roomPostsOf(id), [], 'the page uses none');
  } finally { messages.record = real; fs.rmSync(messages.LOG_FILE, { force: true }); }
});

/* Review 3 fixes. */
test('#10696 review 3: the reviewer\'s line says "has no run recorded" and gives the record-by time; control: no post says missed', () => {
  const { id, n } = fixture();
  const [item] = mt.owed(only(id), NOW, [post(id, REX, at(2026, 11, 16, 9, 40))]);
  const text = mt.tellText(item, (s) => s, NOW);
  assert.match(text, /", has no run recorded for the one due today at 9:30am\. /);
  assert.doesNotMatch(text, /missed/);
  assert.match(text, new RegExp('before tomorrow at 7:30am with kosmos task ran ' + id + ' ' + n + '\\. If not, '));
  const [none] = mt.owed(only(id), NOW, []);
  assert.match(mt.tellText(none, (s) => s, NOW), /", missed its run due today at 9:30am\. /, 'control');
});

test('#10696 review 3: unknown birth stamps are cached as "no posts" until a file changes; control: known stamps give the post', () => {
  const { id } = fixture();
  const messages = require('../engine/messages');
  fs.writeFileSync(messages.LOG_FILE, JSON.stringify(post(id, REX, at(2026, 11, 16, 9, 40))) + '\n');
  const real = messages.record;
  let reads = 0;
  try {
    messages.record = (...a) => { reads += 1; return { ...real.apply(messages, a), stampsUnknown: true }; };
    fs.appendFileSync(messages.LOG_FILE, JSON.stringify(post(id, REX, at(2026, 11, 16, 9, 41))) + '\n');
    assert.deepEqual(taskrepeat.roomPostsOf(id), []);
    const after = reads;
    assert.deepEqual(taskrepeat.roomPostsOf(id), []);
    assert.equal(reads, after, 'one stat, no read');
    messages.record = real;
    fs.appendFileSync(messages.LOG_FILE, JSON.stringify(post(id, REX, at(2026, 11, 16, 9, 42))) + '\n');
    assert.equal(taskrepeat.roomPostsOf(id).length, 3, 'control: known stamps, the posts');
  } finally { messages.record = real; fs.rmSync(messages.LOG_FILE, { force: true }); }
});

/* Review 4 fixes. */
test('#10696 review 4: each line ends the command\'s sentence, puts earlier runs last, and names the poster; controls', () => {
  const { id, n } = fixture({ repeatReviewer: null, repeatReviewerSetAt: null, lastRunAt: iso(at(2026, 11, 13, 9, 31)) });
  const [item] = rd.owed(only(id), NOW, [post(id, REX, at(2026, 11, 16, 9, 40))]);
  const text = rd.tellText(item, NOW, ADA, (s) => (s === REX ? 'Rex' : s));
  assert.match(text, new RegExp(', but Rex posted m\\d+ in the room today at 9:40am: was that the run\\? If it was, record it before tomorrow at 7:30am with kosmos task ran ' + id + ' ' + n + ' --note "the run was m\\d+"\\. If not, run it now and record it with kosmos task ran ' + id + ' ' + n + ', also before then \\(ahead of the next one\\)\\. Earlier runs have not been reported either\\.$'));
  const rv = fixture();
  const [one] = mt.owed(only(rv.id), NOW, [post(rv.id, REX, at(2026, 11, 16, 9, 40))]);
  const said = mt.tellText(one, (s) => s, NOW);
  assert.match(said, /", has no run recorded for the one due today at 9:30am\. /, 'one run: "the one due"');
  assert.match(said, new RegExp('ask them to record it before tomorrow at 7:30am with kosmos task ran ' + rv.id + ' ' + rv.n + '\\. If not, check whether it ran'));
  const many = fixture({ lastRunAt: iso(at(2026, 11, 13, 9, 31)) });
  const [three] = mt.owed(only(many.id), NOW, [post(many.id, REX, at(2026, 11, 16, 9, 40))]);
  assert.match(mt.tellText(three, (s) => s, NOW), /", has no run recorded for 3 runs, the latest due today at 9:30am\. /, 'control: several runs are counted');
});

/* Review 5 fixes. */
test('#10696 review 5: through the sweep: the poster reads "you posted", another holder the roster name; control: no post', () => {
  const ago = iso(NOW - 27 * 86400000);
  const two = fixture({ repeatReviewer: null, repeatReviewerSetAt: null,
    parts: [{ n: 1, sentence: 'Community feed check', who: REX, createdAt: ago }, { n: 2, sentence: 'Community feed check', who: ADA, createdAt: ago }] });
  const p = post(two.id, REX, at(2026, 11, 16, 9, 40));
  const settled = new Map([[ADA, { since: NOW - 120000, at: NOW - 60000 }], [REX, { since: NOW - 120000, at: NOW - 60000 }]]);
  const sweep = (items) => {
    const sent = [];
    rd.sweep({ projects: only(two.id), items, roster: BASE, now: NOW, prompterOn: false, allowed: true, limit: { on: false }, sent: [], book: new Map(),
      idleSeen: new Map(settled), DELIVERY: { PLACED: 'placed', UNCONFIRMED: 'unconfirmed' }, mark: () => {},
      nameOf: (s) => (s === REX ? 'Rex' : s === ADA ? 'Ada' : s),
      deliver: (s, text) => { sent.push({ s, text }); return { state: 'placed' }; } });
    return sent;
  };
  const got = sweep(rd.owed(only(two.id), NOW, [p]));
  assert.equal(got.length, 1, 'one holder per slot');
  assert.match(got[0].text, got[0].s === REX ? /, but you posted / : /, but Rex posted /, 'the picked holder and the nameOf reach the line');
  assert.doesNotMatch(got[0].text, new RegExp(REX + ' posted'), 'never the raw session name');
  /* Only Ada settled: the sweep must pick her, so the line names the poster through nameOf (the arm that breaks when
     the server's nameOf is dropped). */
  const toAda = [];
  rd.sweep({ projects: only(two.id), items: rd.owed(only(two.id), NOW, [p]), roster: BASE, now: NOW, prompterOn: false, allowed: true, limit: { on: false }, sent: [], book: new Map(),
    idleSeen: new Map([[ADA, { since: NOW - 120000, at: NOW - 60000 }]]), idleSince: (s) => (s === ADA ? NOW - 120000 : null),
    DELIVERY: { PLACED: 'placed', UNCONFIRMED: 'unconfirmed' }, mark: () => {},
    nameOf: (s) => (s === REX ? 'Rex' : s === ADA ? 'Ada' : s),
    deliver: (s, text) => { toAda.push({ s, text }); return { state: 'placed' }; } });
  assert.equal(toAda.length, 1);
  assert.equal(toAda[0].s, ADA, 'Ada is picked');
  assert.match(toAda[0].text, /, but Rex posted /, 'the roster name, through nameOf');
  const plainSent = sweep(rd.owed(only(two.id), NOW, []));
  assert.match(plainSent[0].text, /has not been reported/, 'control: no post, the old line');
});

test('#10696 review 5: the server gives the due-run sweep the roster names (nameOf), as the missed-run sweep has them', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const tick = src.slice(src.indexOf('const repeatDueTick = setInterval('), src.indexOf('if (repeatDueTick && typeof repeatDueTick.unref'));
  assert.ok(tick.length > 100, 'the tick is found');
  assert.match(tick, /repeatdue\.sweep\(\{[\s\S]*nameOf: \(sn\) =>/);
});

test('#10696 review 5: a post whose id is not the board\'s shape is never offered; control: an m-number is', () => {
  const { id, n } = fixture();
  const t = taskOf(id, n);
  assert.equal(taskrepeat.runPostFor(t, id, SLOT, [post(id, REX, at(2026, 11, 16, 9, 40), { id: 'm1"; rm -rf x' })], NOW), null);
  assert.equal(taskrepeat.runPostFor(t, id, SLOT, [post(id, REX, at(2026, 11, 16, 9, 40), { id: 'm77' })], NOW).id, 'm77', 'control');
});

test('#10696 review 5: kosmos task show labels the runs "Not recorded" beside the question; control: "Missed" without it', () => {
  const tasklist = require('../engine/tasklist');
  const row = { number: 4, sentence: 'Daily', projectId: 'p', isClosed: false, repeatWords: 'every day at 9am', repeatMissedLine: 'the run due today at 9am is not recorded.' };
  assert.match(tasklist.showLines({ tasks: [{ ...row, repeatRunPostWords: 'rex posted m42 in the room today at 9:10am: was that the run?' }] }, 4, 'p').lines.join('\n'), /Not recorded: /);
  assert.match(tasklist.showLines({ tasks: [{ ...row, repeatMissedLine: 'the run due today at 9am did not happen.' }] }, 4, 'p').lines.join('\n'), /Missed: /);
});

test('#10696 review 6: the reviewer line keeps a lower-case roster name as it is; control: "You" for the poster', () => {
  const { id } = fixture();
  const [item] = mt.owed(only(id), NOW, [post(id, REX, at(2026, 11, 16, 9, 40))]);
  assert.match(mt.tellText(item, (s) => (s === REX ? 'rex the second' : s), NOW), /\. rex the second posted m\d+ /);
  const self = fixture({ repeatReviewer: REX });
  const [mine] = mt.owed(only(self.id), NOW, [post(self.id, REX, at(2026, 11, 16, 9, 40))]);
  assert.match(mt.tellText(mine, (s) => s, NOW), /\. You posted m\d+ /);
});

/* Review 7 fixes. */
const nudge = require('../engine/agentnudge');
/* kosmos#10726: the clock is pinned, at two set times, so the run time never decides the words. A run that started at
   minute 55 to 59 put the post exactly on the hour, which reads "at 1pm" with no minutes, and the old regex wanted
   minutes. Both shapes are now checked on purpose: the post on the hour, and off it. */
for (const [label, now, said] of [
  ['the post on the hour', at(2026, 11, 16, 14, 55), 'today at 1pm'],     // slot 12:55pm, post 1:00pm
  ['the post off the hour', at(2026, 11, 16, 14, 20), 'today at 12:25pm'], // slot 12:20pm, post 12:25pm
]) {
  test(`#10696 review 7: with the Prompter on, the holder's nudge asks about a post in the run's window; control: no post (${label})`, (t) => {
    // The whole clock, not only openParts' now: dueSlot and latestAtOrBefore read Date.now() themselves.
    t.mock.timers.enable({ apis: ['Date'], now });
    assert.equal(Date.now(), now, 'the clock is pinned');
    const slotAt = new Date(now - 2 * 3600000);
    const hhmm = String(slotAt.getHours()).padStart(2, '0') + ':' + String(slotAt.getMinutes()).padStart(2, '0');
    const ago = iso(now - 3 * 86400000);
    const { id, n } = fixture({ repeat: { every: 'day', at: hhmm }, repeatSetAt: ago, lastRunAt: iso(now - 26 * 3600000), repeatReviewer: null, repeatReviewerSetAt: null });
    const messages = require('../engine/messages');
    fs.rmSync(messages.LOG_FILE, { force: true });
    const partOf = () => nudge.openParts(REX, only(id), now).find((x) => x.projectId === id && x.n === n);
    const plainPart = partOf();
    assert.ok(plainPart && plainPart.dueWords, 'the run is due');
    assert.equal(plainPart.runPost, undefined, 'control: no post');
    assert.match(nudge.nudgeText(plainPart), /has not been reported: run it now/);
    fs.writeFileSync(messages.LOG_FILE, JSON.stringify(post(id, REX, slotAt.getTime() + 5 * 60000)) + '\n');
    try {
      const part = partOf();
      assert.ok(part.runPost, 'the post reaches the part');
      const text = nudge.nudgeText(part);
      assert.match(text, /No run is recorded for its scheduled run \([^)]+\), but you posted m\d+ in the room /);
      assert.ok(text.includes(' in the room ' + said + ': was that the run? If it was, record it'), `the post's time reads "${said}": ${text}`);
      assert.match(text, new RegExp('--note "the run was m\\d+"\\. If not, run it now and record it with kosmos task ran ' + id + ' ' + n));
      assert.doesNotMatch(text, /has not been reported/);
    } finally { fs.rmSync(messages.LOG_FILE, { force: true }); }
  });
}

test('#10696 review 7: "If not" gives the plain command (no --note); the line says "No run is recorded yet"; controls', () => {
  const { id, n } = fixture({ repeatReviewer: null, repeatReviewerSetAt: null });
  const [item] = rd.owed(only(id), NOW, [post(id, REX, at(2026, 11, 16, 9, 40))]);
  const text = rd.tellText(item, NOW, REX);
  assert.match(text, new RegExp('If not, run it now and record it with kosmos task ran ' + id + ' ' + n + ', also before then'));
  assert.equal((text.match(/--note/g) || []).length, 1, 'the note is on the "if it was" command only');
  const neverRan = { sentence: 'x', repeat: { every: 'day', at: '09:30' }, repeatSetAt: iso(NOW - 3 * 86400000) };
  assert.match(taskrepeat.missedLine(neverRan, NOW, [], { asked: true }), /^No run is recorded yet; /);
  assert.match(taskrepeat.missedLine(neverRan, NOW, []), /^No run yet; /, 'control: without the question');
});

test('#10696 review 7: a reviewer who also runs it records it; the window never starts before the task\'s birth; the page file name is plain', () => {
  const ago = iso(NOW - 27 * 86400000);
  const both = fixture({ repeatReviewer: ADA, parts: [{ n: 1, sentence: 'c', who: REX, createdAt: ago }, { n: 2, sentence: 'c', who: ADA, createdAt: ago }] });
  const [item] = mt.owed(only(both.id), NOW, [post(both.id, REX, at(2026, 11, 16, 9, 40))]);
  assert.match(mt.tellText(item, (s) => s, NOW), / If it was, record it before /, 'Ada runs it too');
  const t = { ...taskOf(both.id, both.n), repeatSetAt: undefined, lastRunAt: undefined, createdAt: iso(at(2026, 11, 16, 9, 20)) };
  assert.equal(taskrepeat.runPostFor(t, both.id, SLOT, [post(both.id, REX, at(2026, 11, 16, 9, 10))], NOW), null, 'a post before the task existed');
  assert.ok(taskrepeat.runPostFor(t, both.id, SLOT, [post(both.id, REX, at(2026, 11, 16, 9, 25))], NOW), 'control: after it');
  const log = path.join(store.ROOT, 'messages.jsonl');
  fs.writeFileSync(log, JSON.stringify(post(both.id, REX, at(2026, 11, 16, 9, 40), { attachments: [{ id: 'f', name: 'a\u0007b' + 'x'.repeat(200) + '.md' }] })) + '\n');
  try {
    const f = taskrepeat.fieldsOf({ ...taskOf(both.id, both.n), projectId: both.id }, NOW);
    assert.ok(f.repeatRunPostFile.length <= 80 && !/\u0007/.test(f.repeatRunPostFile), 'plain words, capped');
  } finally { fs.rmSync(log, { force: true }); }
});
