'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#10188: a SANDBOXED board (a test's or a check's throwaway store) names its agents' scheduled tasks in a
 * folder of its own, KosmosSandbox\, a sibling of the person's Kosmos\. The person's board lists Kosmos\ with the plain
 * query and never reads a task's line, so before this a throwaway board's agents appeared on the person's roster
 * (seen on the Windows PC 12-05). The product's names and its query are unchanged.
 *
 * Every arm runs against a STAND-IN schtasks (setRunner); nothing here can reach Task Scheduler.
 *
 *   node --test engine/win32job.sandboxfolder-10188.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const job = require('./win32job');

let savedData;
let savedHomeRoot;
let sandboxDir;
test.beforeEach(() => {
  savedData = process.env.AGENT_WORKFORCE_DATA;
  savedHomeRoot = process.env.AGENT_WORKFORCE_HOME;
  delete process.env.AGENT_WORKFORCE_HOME;   // the release cut sets it, and HOME alone is a sandbox (#9557)
  sandboxDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sbx10188-'));
});
test.afterEach(() => {
  if (savedData === undefined) delete process.env.AGENT_WORKFORCE_DATA; else process.env.AGENT_WORKFORCE_DATA = savedData;
  if (savedHomeRoot === undefined) delete process.env.AGENT_WORKFORCE_HOME; else process.env.AGENT_WORKFORCE_HOME = savedHomeRoot;
  job.setRunner(null);
  job.setSandboxGuard(false);
  job.setPresenceTtl(null);
});
const sandboxed = () => { process.env.AGENT_WORKFORCE_DATA = sandboxDir; };
const notSandboxed = () => { delete process.env.AGENT_WORKFORCE_DATA; };

test('#10188: a sandboxed board names its agents in KosmosSandbox\\, the product in Kosmos\\', () => {
  job.setSandboxGuard(true);
  sandboxed();
  assert.equal(job.taskName('zz9087a'), 'KosmosSandbox\\agent-zz9087a');
  notSandboxed();
  assert.equal(job.taskName('zz9087a'), 'Kosmos\\agent-zz9087a', 'CONTROL: the product name changed');
  // A sandbox that cannot name its own anchor (HOME moved, no data root) is still a sandbox.
  process.env.AGENT_WORKFORCE_HOME = sandboxDir;
  assert.equal(job.sandboxBootPath(), '', 'control: this is the fail-closed sandbox');
  assert.equal(job.taskName('zz9087a'), 'KosmosSandbox\\agent-zz9087a');
});

test('#10188: the guard off (a stand-in runner, as 249 test files use) keeps the product names', () => {
  sandboxed();
  job.setRunner(() => ({ ok: true, out: '' }));
  assert.equal(job.taskName('x'), 'Kosmos\\agent-x');
});

test("#10188: a sandboxed board registers its agent in its own folder, and never asks about the person's", () => {
  job.setSandboxGuard(true);
  sandboxed();
  const calls = [];
  job.setRunner((args) => {
    calls.push(args);
    if (args[0] === '/Query') return { ok: false, out: 'ERROR: The system cannot find the file specified.' };
    return { ok: true, out: 'SUCCESS' };
  });
  job.setAnchorer(() => ({ ok: true, node: 'C:\\sbx\\runtime\\node.exe', boot: job.sandboxBootPath() }));
  try {
    const r = job.install({ name: 'zz9087b', cwd: 'C:\\work\\workers\\zz9087b', env: { USERNAME: 'person', USERDOMAIN: 'BOX' } });
    assert.equal(r.ok, true, JSON.stringify(r));
  } finally {
    job.setAnchorer(null);
  }
  const names = calls.map((a) => a[a.indexOf('/TN') + 1]).filter(Boolean);
  assert.ok(names.length > 0, 'control: install named a task');
  assert.ok(calls.some((a) => a[0] === '/Create'), 'control: install registered a task');
  assert.deepEqual(names.filter((n) => !/^KosmosSandbox\\/.test(n)), [], "the sandbox named a task outside its own folder: " + JSON.stringify(names));
});

test("#10188: the product's roster keeps only Kosmos\\ tasks, even if a listing carried a sandbox's row", () => {
  job.setSandboxGuard(true);
  notSandboxed();
  job.setPresenceTtl(0);
  const asked = [];
  job.setRunner((args) => {
    asked.push(args);
    return { ok: true, out: ['"\\Kosmos\\agent-homer","N/A","Running"', '"\\KosmosSandbox\\agent-zz9087a","N/A","Ready"'].join('\r\n') };
  });
  const l = job.list();
  assert.equal(l.known, true);
  assert.deepEqual([...l.names], ['homer'], 'a throwaway board\'s agent is on the person\'s roster');
  assert.deepEqual(asked, [['/Query', '/TN', 'Kosmos\\', '/FO', 'CSV', '/NH']], "the product's query changed");
});
