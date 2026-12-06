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
  // review 4: the fail-closed sandbox (HOME moved, no data root) keeps the person's folder: it registers, lists and acts
  // on nothing there (#9557), and a product misjudged as one still finds the person's agents by name.
  process.env.AGENT_WORKFORCE_HOME = sandboxDir;
  assert.equal(job.sandboxBootPath(), '', 'control: this is the fail-closed sandbox');
  assert.equal(job.taskName('zz9087a'), 'Kosmos\\agent-zz9087a');
});

test("#10188 review 2: the product with HOME set to the account's own home keeps the person's folder", () => {
  job.setSandboxGuard(true);
  notSandboxed();
  const own = os.userInfo().homedir;
  const savedHome = process.env.HOME;
  const savedProfile = process.env.USERPROFILE;
  process.env.HOME = own;
  process.env.USERPROFILE = own;
  process.env.AGENT_WORKFORCE_HOME = own;
  try {
    assert.equal(job.sandboxBootPath(), null, 'control: this is the product, as the guard reads it');
    assert.equal(job.taskName('homer'), 'Kosmos\\agent-homer', "the person's agent would be looked up in the sandbox folder");
    process.env.AGENT_WORKFORCE_HOME = sandboxDir;
    assert.equal(job.sandboxBootPath(), '', 'CONTROL: another HOME is a (fail-closed) sandbox');
  } finally {
    if (savedHome === undefined) delete process.env.HOME; else process.env.HOME = savedHome;
    if (savedProfile === undefined) delete process.env.USERPROFILE; else process.env.USERPROFILE = savedProfile;
  }
});

test('#10188: the guard off (a stand-in runner, as 249 test files use) keeps the product names', () => {
  sandboxed();
  job.setRunner(() => ({ ok: true, out: '' }));
  assert.equal(job.taskName('x'), 'Kosmos\\agent-x');
});

/* A stand-in schtasks for install: every per-name read answers "no such task"; the whole list (no /TN) holds `listed`
   (or fails when `listed` is null); every act succeeds. */
function installRunner(listed, calls) {
  job.setRunner((args) => {
    calls.push(args);
    if (args[0] === '/Query' && !args.includes('/TN')) {
      return listed ? { ok: true, out: ['"\\Microsoft\\Windows\\Fixture\\Task","N/A","Ready"'].concat(listed.map((t) => '"\\' + t + '","N/A","Ready"')).join('\r\n') }
        : { ok: false, out: 'ERROR: Access is denied.' };
    }
    if (args[0] === '/Query') return { ok: false, out: 'ERROR: The system cannot find the file specified.' };
    return { ok: true, out: 'SUCCESS' };
  });
}
function installAs(name) {
  job.setAnchorer(() => ({ ok: true, node: 'C:\\sbx\\runtime\\node.exe', boot: job.sandboxBootPath() }));
  try { return job.install({ name, cwd: 'C:\\work\\workers\\' + name, env: { USERNAME: 'person', USERDOMAIN: 'BOX' } }); }
  finally { job.setAnchorer(null); }
}

test('#10188: a sandboxed board registers its agent in its own folder, and names no task outside it', () => {
  job.setSandboxGuard(true);
  sandboxed();
  const calls = [];
  installRunner(['Kosmos\\agent-homer'], calls);
  const r = installAs('zz9087b');
  assert.equal(r.ok, true, JSON.stringify(r));
  const names = calls.filter((a) => a.includes('/TN')).map((a) => a[a.indexOf('/TN') + 1]);
  assert.ok(calls.some((a) => a[0] === '/Create'), 'control: install registered a task');
  assert.deepEqual(names.filter((n) => !/^KosmosSandbox\\/.test(n)), [], 'the sandbox named a task outside its own folder: ' + JSON.stringify(names));
});

test("#10188 review 1: a sandbox registers no agent the person already has by name (their pipe has that name)", () => {
  job.setSandboxGuard(true);
  sandboxed();
  const calls = [];
  installRunner(['Kosmos\\agent-homer'], calls);
  const r = installAs('Homer');
  assert.equal(r.ok, false, 'a second agent of the person\'s agent\'s name was registered');
  assert.equal(r.refused, 'sandbox');
  assert.match(r.because, /an agent named "Homer" is already registered in the person's folder/);
  assert.equal(calls.filter((a) => a[0] === '/Create').length, 0, 'a /Create reached schtasks');
  // A list that cannot be read refuses too (fail closed), and says so.
  const calls2 = [];
  installRunner(null, calls2);
  const r2 = installAs('zzunread');
  assert.equal(r2.ok, false);
  assert.match(r2.because, /could not say/);
  assert.equal(calls2.filter((a) => a[0] === '/Create').length, 0);
  // CONTROL: the product registers its own agent of that name, and never reads the whole list for it.
  notSandboxed();
  const calls3 = [];
  installRunner(['Kosmos\\agent-homer'], calls3);
  assert.equal(job.sandboxSameNameRefusal('homer'), null, 'the product refused its own agent');
  assert.equal(calls3.length, 0, 'the product read the task list for a refusal it never makes');
});

/* A PIN, not new behaviour: 'kosmossandbox\\' never started with 'kosmos\\'. It holds that line if the filter is ever widened. */
test("#10188: uninstall's folder read keeps the person's folder only; a sandbox's tasks are not counted", () => {
  const seen = job.kosmosFolderTasks(() => ({ ok: true, out: ['"\\Microsoft\\Windows\\Fixture\\Task","N/A","Ready"',
    '"\\Kosmos\\agent-homer","N/A","Ready"', '"\\Kosmos\\board","N/A","Running"', '"\\KosmosSandbox\\agent-zz9087a","N/A","Ready"'].join('\r\n') }));
  assert.equal(seen.known, true);
  assert.deepEqual(seen.paths, ['Kosmos\\agent-homer', 'Kosmos\\board'], 'uninstall would count or remove a sandbox task');
  const uninstall = require('./win32uninstall');
  assert.equal(uninstall.classifyTask('Kosmos\\agent-homer').kind, 'agent', 'CONTROL: the person\'s own agent task');
});

test("#10188 review 3: a sandbox's folder that does not exist yet is an empty fleet on any Windows language", () => {
  job.setSandboxGuard(true);
  sandboxed();
  job.setPresenceTtl(0);
  const GERMAN = 'FEHLER: Das System kann die angegebene Datei nicht finden.';
  let listed = ['\\Microsoft\\Windows\\Fixture\\Task', '\\Kosmos\\agent-homer'];
  job.setRunner((args) => {
    if (args[0] === '/Query' && args.includes('/TN')) return { ok: false, out: GERMAN };
    if (args[0] === '/Query') return { ok: true, out: listed.map((t) => '"' + t + '","N/A","Bereit"').join('\r\n') };
    return { ok: false, out: 'unexpected' };
  });
  const l = job.list();
  assert.equal(l.known, true, 'a new sandbox read its empty folder as unknown');
  assert.deepEqual([...l.names], []);
  // CONTROL: the folder exists (the whole list has a task in it), so the failed folder query stays unknown.
  listed = listed.concat(['\\KosmosSandbox\\agent-zz9087a']);
  assert.equal(job.list().known, false, 'a failed read of a folder that exists was taken as empty');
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

test('#10188 review 5: uninstall leaves the person\'s agents alone when it runs in a sandbox, and acts as before otherwise', () => {
  const uninstall = require('./win32uninstall');
  job.setSandboxGuard(true);
  sandboxed();
  assert.match(String(uninstall.agentsLeftBySandbox()), /leaves the person's agents alone/);
  notSandboxed();
  assert.equal(uninstall.agentsLeftBySandbox(), null, 'CONTROL: the product would leave its own agents behind');
});

test("#10188 review 7: uninstall's agent loop, in a sandbox, sends nothing to Task Scheduler and records why for each", () => {
  const uninstall = require('./win32uninstall');
  const tasks = [uninstall.classifyTask('Kosmos\\agent-homer'), uninstall.classifyTask('Kosmos\\board')];
  const calls = [];
  job.setRunner((args) => { calls.push(args); return { ok: true, out: 'SUCCESS' }; });
  job.setSandboxGuard(true);
  sandboxed();
  const said = new Map();
  uninstall.removeAgentTasks(tasks, said);
  assert.deepEqual(calls.filter((a) => a[0] !== '/Query'), [], 'a sandboxed uninstall acted on a task');
  assert.match(String(said.get('kosmos\\agent-homer')), /leaves the person's agents alone/);
  assert.equal(said.size, 1, 'only the agent is recorded; the board is not an agent task');
  // CONTROL: the product's loop does switch off, end and remove the agent, by the person's name.
  notSandboxed();
  const said2 = new Map();
  uninstall.removeAgentTasks(tasks, said2);
  const acts = calls.filter((a) => a[0] === '/Change' || a[0] === '/End' || a[0] === '/Delete');
  assert.ok(acts.some((a) => a[0] === '/Delete' && a.includes('Kosmos\\agent-homer')), 'CONTROL: the product did not remove its agent: ' + JSON.stringify(acts));
});

test('#10188 review 7: a sandbox\'s remove and start name only its own folder', () => {
  job.setSandboxGuard(true);
  sandboxed();
  const calls = [];
  job.setRunner((args) => { calls.push(args); return args[0] === '/Query' ? { ok: false, out: 'ERROR: The system cannot find the file specified.' } : { ok: true, out: 'SUCCESS' }; });
  job.remove('zz9087a');
  job.start('zz9087a');
  const names = calls.filter((a) => a.includes('/TN')).map((a) => a[a.indexOf('/TN') + 1]);
  assert.ok(names.length > 0, 'control: the acts named a task');
  assert.deepEqual(names.filter((n) => !/^KosmosSandbox\\/.test(n)), [], JSON.stringify(names));
});

test("#10188 review 5: print-roots says KosmosSandbox only for a board with its own data root; other isolation keeps the warning", () => {
  const roots = require('../tools/print-roots');
  const home = path.join(sandboxDir, 'h');
  const withData = roots.report({ USERPROFILE: home, HOME: home, AGENT_WORKFORCE_DATA: path.join(sandboxDir, 'data') }, 'win32').notes.join('\n');
  assert.match(withData, /own folder \(\\KosmosSandbox\\/);
  assert.doesNotMatch(withData, /REPLACES/);
  const launchOnly = roots.report({ USERPROFILE: home, HOME: home, AGENT_WORKFORCE_LAUNCH: path.join(sandboxDir, 'l') }, 'win32').notes.join('\n');
  assert.match(launchOnly, /REPLACES that agent's task/, 'a board isolated without a data root lost the warning that still applies to it');
});
