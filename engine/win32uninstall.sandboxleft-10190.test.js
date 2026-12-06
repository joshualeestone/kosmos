'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#10190: a throwaway (test) board registers its agents in Task Scheduler's KosmosSandbox\ folder (#10188). A
 * test that crashed before removing them leaves tasks that are on no roster and still start at every sign-in. The
 * person's uninstall now removes them, by exact path, and says so; it never reaches the person's Kosmos\ tasks that
 * way, and a sandboxed process removes none (it would reach another live test's agents).
 *
 * Every arm runs against a STAND-IN schtasks (setRunner); nothing here can reach Task Scheduler.
 *
 *   node --test engine/win32uninstall.sandboxleft-10190.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const job = require('./win32job');
const uninstall = require('./win32uninstall');

const NOT_FOUND = { ok: false, out: 'ERROR: The system cannot find the file specified.' };
const row = (p) => '"\\' + p + '","N/A","Ready"';
const listing = (paths) => ({ ok: true, out: [row('Microsoft\\Windows\\Defrag\\ScheduledDefrag'), ...paths.map(row)].join('\r\n') + '\r\n' });

let savedData;
let savedHomeRoot;
let sandboxDir;
test.beforeEach(() => {
  savedData = process.env.AGENT_WORKFORCE_DATA;
  savedHomeRoot = process.env.AGENT_WORKFORCE_HOME;
  delete process.env.AGENT_WORKFORCE_DATA;
  delete process.env.AGENT_WORKFORCE_HOME;
  sandboxDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sbx10190-'));
});
test.afterEach(() => {
  if (savedData === undefined) delete process.env.AGENT_WORKFORCE_DATA; else process.env.AGENT_WORKFORCE_DATA = savedData;
  if (savedHomeRoot === undefined) delete process.env.AGENT_WORKFORCE_HOME; else process.env.AGENT_WORKFORCE_HOME = savedHomeRoot;
  job.setRunner(null);
  job.setSandboxGuard(false);
});

/* A stand-in that records every call and answers from `answers` by the joined command, else SUCCESS. */
function stub(answers) {
  const calls = [];
  job.setRunner((args) => {
    const joined = args.join(' ');
    calls.push(joined);
    if (answers && answers[joined]) return answers[joined];
    if (args[0] === '/Query' && !args.includes('/TN') && answers && answers.list) return answers.list;
    return { ok: true, out: 'SUCCESS' };
  });
  return calls;
}

test('#10190: the first read separates the person\'s tasks from the sandbox folder\'s, with no second query', () => {
  const calls = stub({ list: listing(['Kosmos\\board', 'Kosmos\\agent-ava', 'KosmosSandbox\\agent-zz9087a', 'KosmosSandboxOther\\x', 'Kosmosx\\y']) });
  const r = job.kosmosFolderTasks();
  assert.equal(r.known, true);
  assert.deepEqual(r.paths, ['Kosmos\\board', 'Kosmos\\agent-ava'], 'a sandbox task, or a lookalike folder, counted as the person\'s');
  assert.deepEqual(r.sandboxPaths, ['KosmosSandbox\\agent-zz9087a'], 'the person\'s task, or a lookalike folder, counted as a sandbox leftover');
  assert.equal(calls.length, 1, JSON.stringify(calls));
  // An unreadable list says so for both.
  stub({ list: { ok: false, out: 'ERROR: Access is denied.' } });
  const u = job.kosmosFolderTasks();
  assert.equal(u.known, false);
  assert.deepEqual(u.sandboxPaths, []);
});

test('#10190: removeSandboxTask ends and deletes the exact path; a task already gone counts as removed', () => {
  let calls = stub();
  assert.deepEqual(job.removeSandboxTask('KosmosSandbox\\agent-zz9087a'), { ok: true });
  assert.deepEqual(calls, ['/End /TN KosmosSandbox\\agent-zz9087a', '/Delete /F /TN KosmosSandbox\\agent-zz9087a']);
  calls = stub({ '/Delete /F /TN KosmosSandbox\\agent-gone': NOT_FOUND });
  assert.equal(job.removeSandboxTask('KosmosSandbox\\agent-gone').ok, true);
  stub({ '/Delete /F /TN KosmosSandbox\\agent-held': { ok: false, out: 'ERROR: Access is denied.\r\nmore' } });
  const held = job.removeSandboxTask('KosmosSandbox\\agent-held');
  assert.equal(held.ok, false);
  assert.match(held.because, /would not remove it \(ERROR: Access is denied\.\)$/);
});

test('#10190: removeSandboxTask never reaches a task outside KosmosSandbox\\, and a sandbox removes none', () => {
  const calls = stub();
  for (const at of ['Kosmos\\agent-ava', 'Kosmos\\board', 'KosmosSandboxOther\\x', 'KosmosSandbox\\a" /TN Kosmos\\agent-ava', '',
    'KosmosSandbox\\', 'KosmosSandbox\\agent-', 'KosmosSandbox\\other', 'KosmosSandbox\\agent-x\\y',
    'KosmosSandbox\\agent-..\\..\\Kosmos\\agent-ava', 'KosmosSandbox\\agent-x/../y', 'KosmosSandbox\\agent-..']) {
    assert.equal(job.removeSandboxTask(at).ok, false, at);
  }
  assert.deepEqual(calls, [], 'a refused path still reached Task Scheduler');
  // A sandboxed process: refused, nothing sent.
  job.setSandboxGuard(true);
  process.env.AGENT_WORKFORCE_DATA = sandboxDir;
  const r = job.removeSandboxTask('KosmosSandbox\\agent-zz9087a');
  assert.equal(r.refused, 'sandbox');
  assert.deepEqual(calls, []);
  // CONTROL: the same guard with the product's own folders removes it.
  delete process.env.AGENT_WORKFORCE_DATA;
  assert.equal(job.removeSandboxTask('KosmosSandbox\\agent-zz9087a').ok, true);
  assert.equal(calls.length, 2, 'CONTROL: the product did not remove the leftover');
});

const found = (paths) => ({ known: true, paths: ['Kosmos\\agent-ava'], sandboxPaths: paths });

test('#10190: uninstall removes each leftover it found, and reports it by the read after: gone is removed, still there is a note, never left', () => {
  const calls = stub({ '/Delete /F /TN KosmosSandbox\\agent-zz9087b': { ok: false, out: 'ERROR: Access is denied.' } });
  const tried = uninstall.removeSandboxLeftovers(found(['KosmosSandbox\\agent-zz9087a', 'KosmosSandbox\\agent-zz9087b', 'KosmosSandbox\\agent-zz9087c']));
  assert.ok(calls.includes('/Delete /F /TN KosmosSandbox\\agent-zz9087a') && !calls.some((c) => c.includes('Kosmos\\agent-ava')), JSON.stringify(calls));
  const done = [];
  const left = [];
  const notes = [];
  // zz9087c's delete said SUCCESS but it is still listed: the read decides, not the delete.
  uninstall.reportSandboxLeftovers(tried, found(['KosmosSandbox\\agent-zz9087b', 'KosmosSandbox\\agent-zz9087c']), done, left, notes);
  assert.deepEqual(done, ['removed a startup job a Kosmos test left behind (KosmosSandbox\\agent-zz9087a)']);
  assert.deepEqual(left, [], 'a test leftover kept the person\'s removal unfinished');
  assert.equal(notes.length, 2, JSON.stringify(notes));
  assert.match(notes[0], /\(KosmosSandbox\\agent-zz9087b\) is still in Task Scheduler \(Task Scheduler would not remove it \(ERROR: Access is denied\.\)\)\. Delete it in Task Scheduler \(Task Scheduler Library, then KosmosSandbox\)\.$/);
  assert.match(notes[1], /\(KosmosSandbox\\agent-zz9087c\) is still in Task Scheduler\. Delete it/);
});

test('#10190: a read after that fails is a note; nothing tried is silent; a first read that failed tries nothing', () => {
  const calls = stub();
  const done = [];
  const left = [];
  const notes = [];
  uninstall.reportSandboxLeftovers([{ path: 'KosmosSandbox\\agent-zz9087a', because: null }], { known: false, paths: [], sandboxPaths: [], because: 'x' }, done, left, notes);
  assert.deepEqual([done, left], [[], []]);
  assert.match(notes[0], /could not read Task Scheduler again to check/);
  uninstall.reportSandboxLeftovers([], found([]), done, left, notes);
  assert.equal(notes.length, 1);
  assert.deepEqual(uninstall.removeSandboxLeftovers({ known: false, paths: [], sandboxPaths: [], because: 'x' }), []);
  assert.deepEqual(calls, []);
});

test('#10190: in ANY sandboxed process uninstall touches no leftover, the fail-closed (HOME-only) one included', () => {
  const calls = stub();
  job.setSandboxGuard(true);
  process.env.AGENT_WORKFORCE_DATA = sandboxDir;   // a sandbox that names its anchor
  assert.deepEqual(uninstall.removeSandboxLeftovers(found(['KosmosSandbox\\agent-zz9087a'])), []);
  delete process.env.AGENT_WORKFORCE_DATA;
  process.env.AGENT_WORKFORCE_HOME = sandboxDir;   // HOME moved, no data root: the fail-closed sandbox (#9557)
  assert.equal(job.guardBoot(), '', 'this arm is not the fail-closed sandbox it means to test');
  assert.deepEqual(uninstall.removeSandboxLeftovers(found(['KosmosSandbox\\agent-zz9087a'])), []);
  delete process.env.AGENT_WORKFORCE_HOME;
  assert.deepEqual(calls, [], 'a sandboxed uninstall acted on another test\'s agents');
  // CONTROL: the product with the guard on does remove it.
  assert.equal(job.guardBoot(), null);
  assert.equal(uninstall.removeSandboxLeftovers(found(['KosmosSandbox\\agent-zz9087a'])).length, 1);
  assert.equal(calls.length, 2);
});

test('#10190 review 3: a task in KosmosSandbox\\ that is not a test agent\'s is named in a note, never tried, never left', () => {
  const calls = stub();
  const notes = [];
  const tried = uninstall.removeSandboxLeftovers(found(['KosmosSandbox\\other', 'KosmosSandbox\\x\\y', 'KosmosSandbox\\agent-zz9087a']), notes);
  assert.deepEqual(tried.map((t) => t.path), ['KosmosSandbox\\agent-zz9087a']);
  assert.ok(!calls.some((c) => c.includes('other') || c.includes('x\\y')), JSON.stringify(calls));
  assert.match(notes[0], /holds tasks Kosmos does not recognise \(KosmosSandbox\\other, KosmosSandbox\\x\\y\), so it left them in place\.$/);
  const done = [];
  const left = [];
  uninstall.reportSandboxLeftovers(tried, found(['KosmosSandbox\\other', 'KosmosSandbox\\x\\y']), done, left, notes);
  assert.deepEqual(left, [], 'a task Kosmos chose not to touch kept the removal unfinished');
  assert.equal(done.length, 1);
});
