'use strict';
/**
 * kosmos#10975 (feedback #10942 item 1): a built task whose commit the board found on the main branch keeps that on
 * the task (tasks.saveInMain: only upward, only for that commit, once), and every reader says so in place of what the
 * mark waits on: `kosmos task list --built` (one project and --all), the plain list's [built] tag, and the task page.
 * A re-mark of the same commit keeps it; a mark naming another commit, or a clear, drops it. Nothing closes.
 *
 * SANDBOX THE ROOTS BEFORE REQUIRING anything that reads them.
 *
 *   node --test engine/inmain-save-10975.test.js
 */
require('../test-support/tmpscope');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

process.env.AGENT_WORKFORCE_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-inmain-data-'));
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-inmain-proj-'));

const test = require('node:test');
const assert = require('node:assert/strict');
const projects = require('./projects');
const tasks = require('./tasks');
const tasklist = require('./tasklist');

const SHA = 'a'.repeat(40);
const OTHER = 'c'.repeat(40);
const REPO = path.join(os.tmpdir(), 'some-repo', '.git');

function freshTask() {
  const p = projects.create({ name: 'In main ' + Math.random().toString(36).slice(2), agents: ['rex'] });
  return { id: p.id, n: tasks.create(p.id, { sentence: 'Fix the thing', who: 'rex' }).number };
}
const stored = (id, n) => tasks.byNumber(projects.readAll().find((x) => x.id === id), n);
const mark = (id, n, sha = SHA, extra = {}) => {
  const r = tasks.setBuilt(id, n, { by: 'rex', note: 'fixed', commit: { sha, repo: REPO, onRemote: true }, ...extra });
  assert.equal(r.ok, true, JSON.stringify(r));
};

test('#10975 saveInMain keeps it once, only for the commit checked; a same-commit re-mark keeps it, another commit or a clear drops it', () => {
  const { id, n } = freshTask();
  mark(id, n);
  assert.equal(stored(id, n).landedInMain, undefined, 'CONTROL: a fresh mark says nothing of main');
  assert.deepEqual(tasks.saveInMain(id, n, OTHER, REPO), { ok: true, changed: false }, 'another commit was saved as in main');
  assert.deepEqual(tasks.saveInMain(id, n, SHA, REPO + 'x'), { ok: true, changed: false }, 'another repository was saved as in main');
  assert.deepEqual(tasks.saveInMain(id, n, SHA, REPO), { ok: true, changed: true });
  assert.equal(stored(id, n).landedInMain, true);
  assert.deepEqual(tasks.saveInMain(id, n, SHA, REPO), { ok: true, changed: false }, 'written twice');
  assert.equal(tasks.saveInMain(id, n, 'not a sha', REPO).ok, false);
  mark(id, n);
  assert.equal(stored(id, n).landedInMain, true, 'a re-mark of the same commit lost it');
  mark(id, n, OTHER);
  assert.equal(stored(id, n).landedInMain, undefined, 'a mark naming another commit kept it');
  assert.equal(tasks.saveInMain(id, n, OTHER, REPO).changed, true);
  assert.equal(tasks.clearBuilt(id, n, { by: 'rex' }).ok, true);
  assert.equal(stored(id, n).landedInMain, undefined, 'a clear kept it');
  assert.ok(!stored(id, n).closedAt && stored(id, n).state !== 'closed', 'something closed the task');
});

const AT = new Date(2026, 10, 20, 9, 5).toISOString();
const row = (x) => ({ number: 4, sentence: 'Fix it', whoNames: ['ada'], builtAt: AT, builtWaitingOn: 'review', ...x });
test('#10975 the list rows and the [built] tag say the commit is in main after the wait, which still applies', () => {
  const compact = (x) => tasklist.compactLines({ listState: 'built', tasks: [row(x)] }, 'built', 'web').lines[0];
  const across = (x) => tasklist.acrossLines({ all: true, listState: 'built', tasks: [{ projectId: 'web', lastActivityAt: AT, ...row(x) }] }, 'built', { now: Date.parse(AT) }).lines[0];
  assert.match(compact({}), /\(waits on a review and close since /, 'CONTROL: without it, the wait');
  assert.match(compact({ landedInMain: true }), /\(waits on a review and close since [^)]*; its commit is in main\)/);
  assert.match(compact({ landedInMain: true, builtWaitingOn: 'release' }), /\(waits on a release since [^)]*; its commit is in main\)/, 'a release wait was lost');
  assert.match(across({}), /waits on a review and close/, 'CONTROL');
  assert.doesNotMatch(across({}), /in main/, 'CONTROL');
  assert.match(across({ landedInMain: true }), /waits on a review and close[^)]*its commit is in main/);
  assert.match(tasklist.builtTag(row({})), /^\[built, waiting on a review, since /, 'CONTROL');
  assert.match(tasklist.builtTag(row({ landedInMain: true })), /^\[built, waiting on a review, its commit in main, since /);
  assert.match(tasklist.builtTag(row({ landedInMain: true, builtWaitingOn: undefined })), /^\[built, its commit in main, since /);
  assert.match(tasklist.builtTag(row({ landedInMain: 'yes' })), /waiting on a review/, 'only the board\'s true counts');
});

test('#10975 the task page says the change is in main, on the card, in the waits words and on the change line', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'web', 'index.html'), 'utf8');
  const m = html.match(/function tskBuiltWaitsWords\(t\) \{[\s\S]*?\n\}/);
  assert.ok(m, 'tskBuiltWaitsWords is not in web/index.html');
  const fn = new Function(m[0] + '\nreturn tskBuiltWaitsWords;')();
  assert.equal(fn({ builtWaitingOn: 'review' }), ', waiting on a review', 'CONTROL');
  assert.equal(fn({ builtWaitingOn: 'release', landedInMain: true }), ', waiting on a release, its change is in main');
  assert.equal(fn({ landedInMain: true }), ', its change is in main');
  assert.ok(html.includes("'waiting for you to check it') + (t.landedInMain === true ? ', its change is in main' : '') + '</span>'"), 'the card does not say it'); 
  assert.ok(html.includes("(t.landedInMain === true ? ', in main' : t.landedOnRemote === false"), 'the change line does not say it');
});
