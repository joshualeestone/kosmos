'use strict';
/**
 * #6066: a reviewer's verdict posted with `kosmos task message` left its review task open, so whatever waited on it
 * (a parent that is ready when its subtasks are, #5956) still looked blocked. The reply to the task's own holder now
 * says how to finish it (`kosmos task built`), and to nobody else. Nothing is inferred from the text.
 */
require('./test-support/tmpscope');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-finalword-6066-'));
const HOME = path.join(SANDBOX, 'home');
fs.mkdirSync(HOME, { recursive: true });
process.env.HOME = HOME;
process.env.AGENT_WORKFORCE_HOME = HOME;
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG_DIR = path.join(SANDBOX, 'claude-config-dir');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const { start, server, taskFinalWordHint, taskReviewHint } = require('./server');
const projects = require('./engine/projects');
const tasks = require('./engine/tasks');
const fleet = require('./test-support/fleet');

let base;
let projectId;
let roster;
const target = (name) => (roster.find((c) => c.sessionName === name) || {}).target;
test.before(async () => {
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
  roster = fleet.install([fleet.agent('rev', { state: 'idle' }), fleet.agent('lead', { state: 'idle' })]).agents;
  const a = projects.create({ name: 'Review6066' });
  projects.addAgent(a.id, 'rev', roster);
  projects.addAgent(a.id, 'lead', roster);
  projectId = a.id;
});
test.after(() => { server.close(); fs.rmSync(SANDBOX, { recursive: true, force: true }); });

const say = async (n, body) => (await fetch(`${base}/api/project/${encodeURIComponent(projectId)}/task/${n}/message`, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
})).json();
const HINT = /If that is your final word on it, kosmos task built (\S+) (\d+) 'what you decided' marks it done, so nothing waits on it\.$/;

test('the holder of an open review task is told, in its reply, how to finish it', async () => {
  const parent = tasks.create(projectId, { sentence: 'Ship the page', who: 'lead' }, roster);
  const review = tasks.create(projectId, { sentence: 'Review the page', who: 'rev', parent: parent.number }, roster);
  assert.ok(target('rev'), 'fixture: rev has no pane, so it cannot be identified as the sender');
  const out = await say(review.number, { text: 'Approved: no changes needed.', from_pane: target('rev') });
  assert.equal(out.ok, true, JSON.stringify(out));
  const m = HINT.exec(out.summary);
  assert.ok(m, 'no final-word line for the review task holder: ' + out.summary);
  assert.equal(m[1], projectId);
  assert.equal(Number(m[2]), review.number);
  assert.doesNotMatch(out.summary, /["\\<>]/, 'the Mac CLI reads summary with sed up to the first double quote; < and > redirect in cmd.exe');
});

test('the command the hint names really finishes the task (control: it was not built before)', async () => {
  const review = tasks.create(projectId, { sentence: 'Review the copy', who: 'rev' }, roster);
  assert.notEqual(tasks.taskState(review), 'built', 'fixture: the task was already built, so built below proves nothing');
  const out = await say(review.number, { text: 'Approved.', from_pane: target('rev') });
  assert.match(out.summary, HINT);
  const res = await fetch(`${base}/api/project/${encodeURIComponent(projectId)}/task/${review.number}/built`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ note: 'Approved.', from_pane: target('rev') }),
  });
  assert.equal(res.status, 200, await res.text());
  const now = (projects.readAll().find((p) => p.id === projectId).tasks || []).find((t) => t.number === review.number);
  assert.equal(tasks.taskState(now), 'built');
});

test('no hint for someone who does not hold the task, or for the screen (control: the holder is told on the same task)', async () => {
  const review = tasks.create(projectId, { sentence: 'Review the logo', who: 'rev' }, roster);
  const other = await say(review.number, { text: 'Looks fine to me too.', from_pane: target('lead') });
  assert.equal(other.ok, true, JSON.stringify(other));
  assert.doesNotMatch(other.summary, HINT, 'a non-holder was told to mark it built');
  const screen = await say(review.number, { text: 'Thanks.' });
  assert.equal(screen.ok, true, JSON.stringify(screen));
  assert.doesNotMatch(screen.summary || '', HINT, 'an unidentified sender was told to mark it built');
  const holder = await say(review.number, { text: 'Approved.', from_pane: target('rev') });
  assert.match(holder.summary, HINT, 'CONTROL: the holder IS told on this task, so the refusals above can be seen');
});

test('taskFinalWordHint: nothing for a repeating, built or closed task, or a sender not holding it', () => {
  const t = { number: 7, who: 'rev', sentence: 'x' };
  assert.match(taskFinalWordHint(t, 'rev', 'p-1'), HINT, 'CONTROL: an open task held by the sender gets the line');
  assert.equal(taskFinalWordHint({ ...t, repeat: { every: 'daily' } }, 'rev', 'p-1'), '');
  assert.equal(taskFinalWordHint({ ...t, builtAt: new Date().toISOString() }, 'rev', 'p-1'), '');
  assert.equal(taskFinalWordHint({ ...t, closedAt: new Date().toISOString() }, 'rev', 'p-1'), '');
  assert.equal(taskFinalWordHint(t, 'lead', 'p-1'), '');
  assert.equal(taskFinalWordHint(t, '', 'p-1'), '');
  assert.doesNotMatch(taskFinalWordHint(t, 'rev', 'p"1\\x'), /["\\]/, 'a project id cannot put a quote or backslash into the line');
});

test('review 1: once the holder has marked it built, a later message from it gets no line (control: it did before)', async () => {
  const review = tasks.create(projectId, { sentence: 'Review the footer', who: 'rev' }, roster);
  assert.match((await say(review.number, { text: 'Looking now.', from_pane: target('rev') })).summary, HINT, 'CONTROL: told while open');
  const res = await fetch(`${base}/api/project/${encodeURIComponent(projectId)}/task/${review.number}/built`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ note: 'Approved.', from_pane: target('rev') }),
  });
  assert.equal(res.status, 200, await res.text());
  const after = await say(review.number, { text: 'One more thought.', from_pane: target('rev') });
  assert.equal(after.ok, true, JSON.stringify(after));
  assert.doesNotMatch(after.summary, HINT, 'a built task told its holder to mark it built again');
});

test('review 1: a task of more than one part gets no line, since task built would finish every part', async () => {
  const review = tasks.create(projectId, { sentence: 'Review both pages', who: 'rev' }, roster);
  assert.match((await say(review.number, { text: 'Started.', from_pane: target('rev') })).summary, HINT, 'CONTROL: one part, told');
  const added = tasks.addPart(projectId, review.number, { sentence: 'Review the second page', who: 'lead' });
  assert.notEqual(added && added.ok, false, 'fixture: the second part was not added: ' + JSON.stringify(added));
  const now = (projects.readAll().find((p) => p.id === projectId).tasks || []).find((t) => t.number === review.number);
  assert.ok(tasks.partsOf(now).length > 1, 'fixture: the task still has one part');
  const out = await say(review.number, { text: 'Approved my page.', from_pane: target('rev') });
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.doesNotMatch(out.summary, HINT, 'one part holder was told to mark the whole task built');
});

test('review 1: a paneless sender (Windows) is matched by key, as the route matches it; an exact name is not needed', () => {
  const t = { number: 9, who: 'Ice Cream Kitty', sentence: 'x' };
  assert.match(taskFinalWordHint(t, 'icecreamkitty', 'p-1', true), HINT, 'a paneless holder was not told');
  assert.equal(taskFinalWordHint(t, 'icecreamkitty', 'p-1', false), '', 'CONTROL: without the paneless key the names differ');
});

test('review 1: nothing while the task is on hold or waits on the person (something still waits on it)', () => {
  const t = { number: 7, who: 'rev', sentence: 'x' };
  assert.equal(taskFinalWordHint({ ...t, waitingOnPerson: true }, 'rev', 'p-1'), '');
  assert.equal(tasks.taskState({ ...t, onHold: true }), 'held', 'fixture: onHold does not make the task held');
  assert.equal(taskFinalWordHint({ ...t, onHold: true }, 'rev', 'p-1'), '');
});

/* kosmos#9515: a reviewer that accepted in words left the task reading "waiting on a review". */
const REVIEW = /It is waiting on a review\. If this was the review and you accept it, kosmos task built (\S+) (\d+) 'what you checked' records that, or kosmos task close (\S+) (\d+) closes it when nothing is left; until one of those, it stays waiting\.$/;
/* kosmos#11936 review 1: a repeating task keeps the line without close (closing ends its rule, or is refused). */
const REVIEW_REPEAT = /It is waiting on a review\. If this was the review and you accept it, kosmos task built (\S+) (\d+) 'what you checked' records that; a message alone leaves it waiting\.$/;
/* As the route calls it for an agent it identified (a pane here does not resolve to one without tmux). */
const mark = (n, by, more = {}) => { const out = tasks.setBuilt(projectId, n, { by, note: 'Done: ' + by, ...more }); assert.equal(out.ok, true, JSON.stringify(out)); };
const stored = (n) => (projects.readAll().find((p) => p.id === projectId).tasks || []).find((t) => t.number === n);

test('#9515: a reviewer writing in a task that waits on a review is told how to record an acceptance, and that ends the wait', async () => {
  const work = tasks.create(projectId, { sentence: 'Draft the notes', who: 'lead' }, roster);
  const before = await say(work.number, { text: 'Reading along.', from_pane: target('rev') });
  assert.doesNotMatch(before.summary, REVIEW, 'told before it was marked built');
  mark(work.number, 'lead', { waitingOn: 'review' });
  assert.equal(stored(work.number).builtWaitingOn, 'review', 'fixture');
  const own = await say(work.number, { text: 'Ready.', from_pane: target('lead') });
  assert.doesNotMatch(own.summary, REVIEW, 'the agent that marked it was told to review it');
  const out = await say(work.number, { text: 'Accepted.', from_pane: target('rev') });
  const m = REVIEW.exec(out.summary);
  assert.ok(m, 'no review line: ' + out.summary);
  assert.equal(m[1], projectId);
  assert.equal(Number(m[2]), work.number);
  assert.equal(m[3], projectId, 'kosmos#11936: the close it names is for another project');
  assert.equal(Number(m[4]), work.number, 'kosmos#11936: the close it names is for another task');
  assert.doesNotMatch(out.summary, /["\\<>]/);
  assert.equal(stored(work.number).builtWaitingOn, 'review', 'CONTROL: the message alone leaves it waiting, as the line says');
  mark(work.number, 'rev');
  assert.equal(stored(work.number).builtWaitingOn, undefined, 'the command the line names did not end the wait');
  const after = await say(work.number, { text: 'Thanks.', from_pane: target('lead') });
  assert.doesNotMatch(after.summary, REVIEW, 'told of a review that is done');
});

/* kosmos#11564: the line is said once per agent per mark, so a later reply (to a colleague, not a review) does not carry it. */
test('#11564: an agent hears the review line on its first message since the mark, not on its replies after', async () => {
  const work = tasks.create(projectId, { sentence: 'Draft the summary', who: 'lead' }, roster);
  await say(work.number, { text: 'Watching this one.', from_pane: target('rev') });   // before the mark: no line, nothing remembered
  mark(work.number, 'lead', { waitingOn: 'review' });
  const first = await say(work.number, { text: 'Which version is current?', from_pane: target('rev') });
  assert.match(first.summary, REVIEW, 'CONTROL: the first message since the mark carries the line');
  await say(work.number, { text: 'The second one.', from_pane: target('lead') });
  const reply = await say(work.number, { text: 'Thanks, reading it now.', from_pane: target('rev') });
  assert.equal(reply.ok, true, JSON.stringify(reply));
  assert.doesNotMatch(reply.summary, REVIEW, 'a later reply repeated the review line');
  assert.equal(stored(work.number).builtWaitingOn, 'review', 'CONTROL: still waiting, so only the once-rule held it back');
});

test('#11564: a new built mark says the review line again to an agent that already heard it', async () => {
  const work = tasks.create(projectId, { sentence: 'Draft the budget', who: 'lead' }, roster);
  mark(work.number, 'lead', { waitingOn: 'review' });
  const first = await say(work.number, { text: 'Reading it.', from_pane: target('rev') });
  assert.match(first.summary, REVIEW, 'CONTROL: heard on the first mark');
  const again = await say(work.number, { text: 'Still reading.', from_pane: target('rev') });
  assert.doesNotMatch(again.summary, REVIEW, 'CONTROL: once on that mark');
  const was = stored(work.number).builtAt;
  await new Promise((r) => setTimeout(r, 5));   // a new mark in a later millisecond
  mark(work.number, 'lead', { note: 'Done again: lead, with the fix', waitingOn: 'review' });
  assert.notEqual(stored(work.number).builtAt, was, 'fixture: the second mark has a new time');
  const after = await say(work.number, { text: 'Looking at the new one.', from_pane: target('rev') });
  assert.match(after.summary, REVIEW, 'the new mark is said again');
});

test('#11564: a wait switched to a review later says it again, though the agent wrote before the switch', async () => {
  const work = tasks.create(projectId, { sentence: 'Draft the agenda', who: 'lead' }, roster);
  mark(work.number, 'lead');   // built, waiting on nothing
  const early = await say(work.number, { text: 'Looks done to me.', from_pane: target('rev') });
  assert.doesNotMatch(early.summary, REVIEW, 'CONTROL: no review is waited on yet');
  const sw = tasks.setBuilt(projectId, work.number, { by: 'lead', note: 'Done: lead', waitingOn: 'review' });
  assert.equal(sw.ok, true, JSON.stringify(sw));
  assert.equal(stored(work.number).builtWaitingOn, 'review', 'fixture: now waiting on a review');
  const first = await say(work.number, { text: 'Checking it now.', from_pane: target('rev') });
  assert.match(first.summary, REVIEW, 'the first message since the wait became a review carries the line');
  const again = await say(work.number, { text: 'Still checking.', from_pane: target('rev') });
  assert.doesNotMatch(again.summary, REVIEW, 'and only once');
});

test('#9515: the review line is for a task waiting on a review, and never for an agent whose file is delivered', () => {
  const t = { number: 7, who: 'lead', sentence: 'x', builtAt: new Date().toISOString(), builtBy: 'lead', builtWaitingOn: 'review' };
  assert.match(taskReviewHint(t, 'rev', 'p-1'), REVIEW, 'CONTROL');
  assert.equal(taskReviewHint({ ...t, builtWaitingOn: 'person' }, 'rev', 'p-1'), '');
  assert.equal(taskReviewHint({ ...t, builtWaitingOn: undefined }, 'rev', 'p-1'), '');
  assert.equal(taskReviewHint({ ...t, builtBy: null }, 'rev', 'p-1'), '', 'a marker nobody could name may be the sender');
  assert.equal(taskReviewHint({ ...t, builtByPerson: true }, 'rev', 'p-1'), '');
  assert.equal(taskReviewHint({ ...t, closedAt: new Date().toISOString() }, 'rev', 'p-1'), '');
  assert.equal(taskReviewHint({ ...t, onHold: true, onHoldAt: new Date().toISOString() }, 'rev', 'p-1'), '');
  // kosmos#10696 part 3 review 1: a built repeating task can wait on a review, and its acceptance is recorded the same way.
  assert.match(taskReviewHint({ ...t, repeat: { every: 'daily' } }, 'rev', 'p-1'), REVIEW_REPEAT);
  assert.doesNotMatch(taskReviewHint({ ...t, repeat: { every: 'daily' } }, 'rev', 'p-1'), /task close/, 'kosmos#11936: close named for a repeating task');
  assert.doesNotMatch(taskReviewHint(t, 'rev', 'p-1'), REVIEW_REPEAT, 'kosmos#11936 CONTROL: a task that does not repeat gets the close line');
  assert.equal(taskReviewHint(t, 'lead', 'p-1'), '');
  assert.equal(taskReviewHint(t, '', 'p-1'), '');
  // Review 1: another holder whose own part is open and unreported would report that part finished with its mark.
  const shared = { ...t, builtWho: ['lead'], parts: [{ id: 1, who: 'lead' }, { id: 2, who: 'rev' }] };
  assert.equal(taskReviewHint(shared, 'rev', 'p-1'), '');
  assert.match(taskReviewHint(shared, 'third', 'p-1'), REVIEW, 'CONTROL: someone holding no part of it');
  assert.match(taskReviewHint({ ...shared, builtWho: ['lead', 'rev'] }, 'rev', 'p-1'), REVIEW, 'CONTROL: its part is reported');
  assert.match(taskReviewHint({ ...shared, parts: [{ id: 1, who: 'lead' }, { id: 2, who: 'rev', closedAt: t.builtAt }] }, 'rev', 'p-1'), REVIEW, 'CONTROL: its part is finished');
  // A paneless sender is stored by its key: the marker by another spelling is still the marker.
  assert.equal(taskReviewHint({ ...t, builtBy: 'Rev' }, 'rev', 'p-1', true), '');
  assert.match(taskReviewHint({ ...t, builtBy: 'Rev' }, 'rev', 'p-1', false), REVIEW, 'CONTROL: by exact name they differ');
  const print = { fingerprint: 'sha256:' + 'ab'.repeat(32), checkedBy: [] };
  const files = (by) => ({ ...t, builtFilesAt: t.builtAt, builtFiles: [{ name: 'a.md', by: 'lead', ...print }, { name: 'b.md', by, ...print }] });
  assert.match(taskReviewHint(files('lead'), 'rev', 'p-1'), REVIEW, 'CONTROL: the files are others\'');
  assert.equal(taskReviewHint(files('rev'), 'rev', 'p-1'), '', 'a plain mark would take its own file off');
  assert.doesNotMatch(taskReviewHint(t, 'rev', 'p"1\\x'), /["\\]/);
});

/* kosmos#11936: a reviewer that closes the task right after the review line read the line as the close having failed.
   The line names close as the other way out, and the close it names ends the wait (the task is closed, not waiting). */
test('#11936: the review line names close, and the close it names ends the wait', async () => {
  const work = tasks.create(projectId, { sentence: 'Check the notes', who: 'lead' }, roster);
  mark(work.number, 'lead', { waitingOn: 'review' });
  const out = await say(work.number, { text: 'Checked.', from_pane: target('rev') });
  const m = REVIEW.exec(out.summary);
  assert.ok(m, 'no review line: ' + out.summary);
  assert.equal(tasks.taskState(stored(work.number)), 'built', 'CONTROL: the message alone leaves it waiting, as the line says');
  // Through the route, as the agent the line was given to (review 1: the engine call skipped the route's own refusals).
  const res = await fetch(`${base}/api/project/${encodeURIComponent(projectId)}/task/${work.number}/close`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-kosmos-agent-token': require('./engine/sendertoken').mint('rev').token }, body: '{}',
  });
  assert.equal(res.status, 200, 'the close the line names was refused: ' + await res.text());
  assert.equal(tasks.taskState(stored(work.number)), 'closed', 'the close the line names did not end the wait');
});
