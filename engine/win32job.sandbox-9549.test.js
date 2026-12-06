'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#9549: a SANDBOXED board (its own AGENT_WORKFORCE_DATA, not a world's) acts only on the scheduled tasks
 * it created, and lists only those. "Created here" is read from the task itself: its line runs THIS anchor's
 * supervisor-boot.js (engine/win32job.js sandboxRefusal). The product, in any world, is unchanged.
 *
 * Every arm runs against a STAND-IN schtasks (setRunner); nothing here can reach Task Scheduler. Since kosmos#10188 a
 * sandbox names its agents' tasks in its own folder (KosmosSandbox\\), so the refused arm is a task in that folder whose
 * line runs the REAL install's shim (another board's, as a sandbox started from an older build could leave).
 *
 *   node --test engine/win32job.sandbox-9549.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const job = require('./win32job');
const worlds = require('./worlds');

const REAL_BOOT = 'C:\\Users\\person\\AppData\\Local\\Kosmos\\runtime\\supervisor-boot.js';
const REAL_NODE = 'C:\\Users\\person\\AppData\\Local\\Kosmos\\runtime\\node.exe';
const MUTATING = new Set(['/Change', '/End', '/Run', '/Delete']);

let savedData;
let savedHomeRoot;
let sandboxDir;
test.beforeEach(() => {
  savedData = process.env.AGENT_WORKFORCE_DATA;
  /* #9557: HOME alone (any but the account's own home) is a sandbox too, and the release cut runs this suite with AGENT_WORKFORCE_HOME set: take it out,
     or the "product (no sandbox)" controls below are not one (red in the 0.8.41 cut, green in CI). */
  savedHomeRoot = process.env.AGENT_WORKFORCE_HOME;
  delete process.env.AGENT_WORKFORCE_HOME;
  sandboxDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sbx9549-'));
});
test.afterEach(() => {
  if (savedData === undefined) delete process.env.AGENT_WORKFORCE_DATA; else process.env.AGENT_WORKFORCE_DATA = savedData;
  if (savedHomeRoot === undefined) delete process.env.AGENT_WORKFORCE_HOME; else process.env.AGENT_WORKFORCE_HOME = savedHomeRoot;
  job.setRunner(null);
  job.setSandboxGuard(false);
  job.setPresenceTtl(null);
});

function sandboxed() { process.env.AGENT_WORKFORCE_DATA = sandboxDir; }
function notSandboxed() { delete process.env.AGENT_WORKFORCE_DATA; }
/* A task's XML as Task Scheduler gives it: conhost runs the anchored node on the anchored shim. */
function xmlFor(node, boot, name) {
  const q = (s) => '&quot;' + s + '&quot;';
  return '<?xml version="1.0" encoding="UTF-16"?><Task><Settings><Enabled>true</Enabled></Settings><Actions Context="Author"><Exec>'
    + '<Command>C:\\windows\\System32\\conhost.exe</Command><Arguments>--headless ' + q(node) + ' ' + q(boot) + ' ' + q(name)
    + ' ' + q('C:\\work\\workers\\' + name) + ' &quot;-&quot; &quot;-&quot; &quot;claude&quot;</Arguments></Exec></Actions></Task>';
}
/* A stand-in schtasks: /XML answers from `tasks` (name -> xml, or null for "no such task", or false to fail);
   every call is recorded. */
function standIn(tasks, extra) {
  const calls = [];
  job.setRunner((args) => {
    calls.push(args);
    if (args[0] === '/Query' && args.includes('/XML')) {
      const tn = args[args.indexOf('/TN') + 1];
      const name = tn.replace(/^KosmosSandbox\\agent-/, '');   // #10188: a sandbox names only its own folder's tasks
      const x = tasks[name];
      if (x === undefined || x === null) return { ok: false, out: 'ERROR: The system cannot find the file specified.' };
      if (x === false) return { ok: false, out: 'ERROR: Access is denied.' };
      return { ok: true, out: x };
    }
    if (extra) { const r = extra(args); if (r) return r; }
    return { ok: true, out: 'SUCCESS' };
  });
  return calls;
}
const mutated = (calls) => calls.filter((a) => MUTATING.has(a[0]));
/* kosmos#10188: the machine's whole task list (no /TN), which a sandbox's install reads for the person's same-name agent. */
const WHOLE_LIST = (args) => (args[0] === '/Query' && !args.includes('/TN') ? { ok: true, out: '"\\Microsoft\\Windows\\Fixture\\Task","N/A","Ready"' } : null);

test('#9549: sandboxBootPath is null for the product, in the default world and in a named world', () => {
  assert.equal(job.sandboxBootPath({}), null, 'no data root: the product');
  const world = {};
  worlds.applyWorldEnv(world, path.join(os.tmpdir(), 'base9549'), { id: 'w9549' });
  assert.ok(world.AGENT_WORKFORCE_DATA, 'control: the world DID set a data root');
  assert.equal(job.sandboxBootPath(world), null, "a named world's data root is not a sandbox: every world shares the install's anchor");
  const boot = job.sandboxBootPath({ AGENT_WORKFORCE_DATA: sandboxDir });
  assert.ok(boot && boot.toLowerCase().endsWith('\\kosmos\\runtime\\supervisor-boot.js'), 'a sandbox judges by its own anchored shim: ' + boot);
});

test("#9549: a sandboxed board refuses every act on a REAL agent's task, and says why", () => {
  sandboxed();
  job.setSandboxGuard(true);
  const calls = standIn({ homer: xmlFor(REAL_NODE, REAL_BOOT, 'homer') });
  for (const act of ['disable', 'enable', 'end', 'start', 'remove']) {
    const r = job[act]('homer');
    assert.equal(r.ok, false, act + ' went ahead on a task this board did not create');
    assert.equal(r.refused, 'sandbox', act + ': the refusal must say it is the sandbox guard');
    assert.match(r.because, /sandbox/);
    assert.match(r.because, /KosmosSandbox\\agent-homer/, act + ': the sentence names the task it left alone');
    assert.match(r.because, /another Kosmos's agent/);
  }
  assert.deepEqual(mutated(calls), [], 'no /Change, /End, /Run or /Delete reached schtasks: ' + JSON.stringify(mutated(calls)));
});

test('#9549: the async steps (endSteps, startSteps) refuse before they yield a command', () => {
  sandboxed();
  job.setSandboxGuard(true);
  standIn({ homer: xmlFor(REAL_NODE, REAL_BOOT, 'homer') });
  for (const steps of ['endSteps', 'startSteps']) {
    const it = job[steps]('homer');
    const first = it.next();
    assert.equal(first.done, true, steps + ' yielded a schtasks command for a task it did not create');
    assert.equal(first.value.refused, 'sandbox');
  }
});

test("#9549: control: a sandboxed board DOES act on a task it created (its line runs this anchor's shim)", () => {
  sandboxed();
  job.setSandboxGuard(true);
  const mine = job.sandboxBootPath();
  const node = path.win32.join(path.win32.dirname(mine), 'node.exe');
  const calls = standIn({ zzmine: xmlFor(node, mine, 'zzmine') });
  for (const act of ['disable', 'enable', 'end', 'start', 'remove']) {
    const r = job[act]('zzmine');
    assert.equal(r.ok, true, act + ' was refused on the board\'s own task: ' + JSON.stringify(r));
  }
  assert.deepEqual(mutated(calls).map((a) => a[0]), ['/Change', '/Change', '/End', '/Run', '/Delete']);
  // Case-blind, as Windows paths are: the same shim in another case is still this board's.
  const calls2 = standIn({ zzmine: xmlFor(node.toUpperCase(), mine.toUpperCase(), 'zzmine') });
  assert.equal(job.disable('zzmine').ok, true);
  assert.equal(mutated(calls2).length, 1);
});

test('#9549: a task whose line cannot be read is refused (fail closed), with its own sentence', () => {
  sandboxed();
  job.setSandboxGuard(true);
  const calls = standIn({ ava: false });
  const r = job.disable('ava');
  assert.equal(r.refused, 'sandbox');
  assert.match(r.because, /could not read what it runs/);
  assert.deepEqual(mutated(calls), []);
});

test('#9549: a task that does not exist is left to the act (nothing of anyone\'s to reach)', () => {
  sandboxed();
  job.setSandboxGuard(true);
  const calls = standIn({}, (args) => (args[0] === '/End' ? { ok: false, out: 'ERROR: The system cannot find the file specified.' } : null));
  assert.equal(job.end('gone').ok, true, 'an end of a task that is not there is the end state we wanted');
  assert.deepEqual(mutated(calls).map((a) => a[0]), ['/End']);
});

test('#9549: control: the product (no sandbox) acts exactly as before, with no extra read', () => {
  notSandboxed();
  job.setSandboxGuard(true);
  const calls = standIn({ homer: xmlFor(REAL_NODE, REAL_BOOT, 'homer') });
  assert.equal(job.disable('homer').ok, true);
  assert.deepEqual(calls.map((a) => a[0]), ['/Change'], 'the product made a read it never made before: ' + JSON.stringify(calls));
});

/* The verbose listing (/V /FO CSV /NH): 28 fields, the task path in the second, Status in the fourth, Task To Run
   in the ninth, its own quotes RAW, as measured on the Windows box (89 of 89 real rows read whole this way). */
function verboseRow(task, status, line, folder) {
  const f = ['HOST', '\\' + (folder || 'KosmosSandbox') + '\\' + task, 'N/A', status, 'Interactive only', '11/30/2026 8:30:00 AM', '0', 'person', line];
  while (f.length < 28) f.push('N/A');
  // As schtasks writes it: every field quoted, a quote INSIDE a field left raw (not doubled).
  return f.map((x) => '"' + String(x) + '"').join(',');
}
function plainRow(task, status) { return ['"\\Kosmos\\' + task + '"', '"N/A"', '"' + status + '"'].join(','); }

test("#9549: a sandboxed board's roster lists only the tasks it created", () => {
  sandboxed();
  job.setSandboxGuard(true);
  job.setPresenceTtl(0);
  const mine = job.sandboxBootPath();
  const realLine = 'C:\\windows\\System32\\conhost.exe --headless "' + REAL_NODE + '" "' + REAL_BOOT + '" "homer"';
  const myLine = 'C:\\windows\\System32\\conhost.exe --headless "x\\node.exe" "' + mine + '" "zzmine"';
  const asked = [];
  job.setRunner((args) => {
    asked.push(args);
    if (args[0] === '/Query' && args.includes('/V')) {
      return { ok: true, out: [verboseRow('agent-homer', 'Running', realLine), verboseRow('agent-zzmine', 'Ready', myLine), verboseRow('board', 'Running', 'x')].join('\r\n') };
    }
    return { ok: false, out: 'ERROR: unexpected ' + args.join(' ') };
  });
  const l = job.list();
  assert.equal(l.known, true);
  assert.deepEqual([...l.names], ['zzmine'], 'the sandbox listed a task it did not create');
  assert.ok(asked.some((a) => a.includes('/V')), 'the sandbox read the verbose listing');
  assert.deepEqual(asked.map((a) => a[2]), ['KosmosSandbox\\'], "#10188: the sandbox lists its own folder, never the person's");
});

test('#9549: control: the product lists every agent task with the same plain query as before', () => {
  notSandboxed();
  job.setSandboxGuard(true);
  job.setPresenceTtl(0);
  const asked = [];
  job.setRunner((args) => {
    asked.push(args);
    if (args[0] === '/Query' && !args.includes('/V')) return { ok: true, out: [plainRow('agent-homer', 'Running'), plainRow('agent-zzmine', 'Ready')].join('\r\n') };
    return { ok: false, out: 'ERROR: unexpected ' + args.join(' ') };
  });
  const l = job.list();
  assert.deepEqual([...l.names].sort(), ['homer', 'zzmine']);
  assert.deepEqual(asked, [['/Query', '/TN', 'Kosmos\\', '/FO', 'CSV', '/NH']], 'the product query changed');
});

test('#9549: a stand-in runner with the guard off keeps the commands the other tests pin', () => {
  sandboxed();
  const calls = standIn({ homer: xmlFor(REAL_NODE, REAL_BOOT, 'homer') });
  assert.equal(job.disable('homer').ok, true);
  assert.deepEqual(calls.map((a) => a[0]), ['/Change'], 'with no guard asked for, a stand-in sees only the act');
});

test('#9549: verboseCsvFields reads a real verbose row whole, raw quotes and all; csvFields still stops there by design', () => {
  const run = 'C:\\windows\\System32\\conhost.exe --headless "' + REAL_NODE + '" "' + REAL_BOOT + '" "homer" "C:\\work\\workers\\homer" "-" "-" "claude"';
  const row = verboseRow('agent-homer', 'Running', run);
  const f = job.verboseCsvFields(row);
  assert.equal(f.length, 28);
  assert.equal(f[1], '\\KosmosSandbox\\agent-homer');
  assert.equal(f[3], 'Running');
  assert.equal(f[8], run, 'the command line came back cut or changed');
  assert.ok(job.csvFields(row).length < 28, 'control: the plain parser stops at the command line, as its own comment says');
  assert.deepEqual(job.verboseCsvFields('"a","b"'), [], 'a row too short to reach Task To Run is not read');
  assert.deepEqual(job.verboseCsvFields('INFO: There are no scheduled tasks presently available.'), []);
  const wider = row + ',"extra1","extra2"';
  assert.equal(job.verboseCsvFields(wider)[8], run, 'a Windows with more columns after Task To Run still reads');
});

test("#9549 review 1: install (/Create /F) over a REAL agent's task is refused before it writes anything; a new task still installs", () => {
  sandboxed();
  job.setSandboxGuard(true);
  job.setAnchorer(() => ({ ok: true, node: 'C:\\sbx\\runtime\\node.exe', boot: job.sandboxBootPath() }));
  try {
    const calls = standIn({ homer: xmlFor(REAL_NODE, REAL_BOOT, 'homer') }, WHOLE_LIST);   // #10188: install also reads the whole list
    const spec = (name) => ({ name, cwd: 'C:\\work\\workers\\' + name, env: { USERNAME: 'person', USERDOMAIN: 'BOX' } });
    const r = job.install(spec('homer'));
    assert.equal(r.ok, false, 'a model or account change would have overwritten the real task');
    assert.equal(r.refused, 'sandbox');
    assert.match(r.because, /KosmosSandbox\\agent-homer/);
    assert.equal(calls.filter((a) => a[0] === '/Create').length, 0, 'a /Create reached schtasks for a task this board did not create');
    const it = job.installSteps(spec('homer'));
    const first = it.next();
    assert.equal(first.done, true, 'installSteps yielded a /Create for a task it did not create');
    assert.equal(first.value.refused, 'sandbox');
    // Control: a task that does not exist yet is this board's to create.
    const made = job.install(spec('zznew'));
    assert.equal(made.ok, true, JSON.stringify(made));
    assert.equal(calls.filter((a) => a[0] === '/Create').length, 1, 'the new task was not registered');
  } finally {
    job.setAnchorer(null);
  }
});

test('#9549 review 4: on another Windows language an absent task is known absent from the machine list, not "unreadable"', () => {
  sandboxed();
  job.setSandboxGuard(true);
  const GERMAN = 'FEHLER: Das System kann die angegebene Datei nicht finden.';   // NO_SUCH_TASK does not match it
  let listed = ['\\Microsoft\\Windows\\Fixture\\Task'];
  const calls = [];
  job.setRunner((args) => {
    calls.push(args);
    if (args[0] === '/Query' && args.includes('/XML')) return { ok: false, out: GERMAN };
    if (args[0] === '/Query' && !args.includes('/TN')) return { ok: true, out: listed.map((t) => '"' + t + '","N/A","Bereit"').join('\r\n') };
    return { ok: true, out: 'ERFOLGREICH' };
  });
  assert.equal(job.sandboxRefusal('zznew'), null, 'a task the whole machine list does not have is absent: a new task of its own must install');
  // Control: the same German answer for a task the machine DOES list stays refused (unreadable, so not shown to be its own).
  listed = listed.concat(['\\KosmosSandbox\\agent-homer']);
  const r = job.sandboxRefusal('homer');
  assert.equal(r && r.refused, 'sandbox');
  assert.match(r.because, /could not read what it runs/);
  assert.deepEqual(mutated(calls), []);
});

test('#9549 review 1: the shim is matched as the quoted argument, so a longer path that starts with it is not this board\'s', () => {
  sandboxed();
  job.setSandboxGuard(true);
  const mine = job.sandboxBootPath();
  const longer = mine + '.old';
  const calls = standIn({ zzlike: xmlFor('x\\node.exe', longer, 'zzlike') });
  const r = job.disable('zzlike');
  assert.equal(r.refused, 'sandbox', 'a path that merely starts with this board\'s shim was taken as its own');
  assert.deepEqual(mutated(calls), []);
});

/* kosmos#9557: a board isolated by AGENT_WORKFORCE_HOME alone keeps the install's anchor, so nothing on a task tells its
   own from the person's: it fails closed (acts on no registered task, lists none) and registers no new one either (review
   2: a new task would run the person's shim, the anchoring before it would rewrite their pointer, and the sandbox could
   never remove it). HOME set to the account's own home is the product, as setup.sh and browser-checks.sh read it. */
test('#9557: a HOME-only sandbox fails closed: no act on a registered task, an empty roster, no new task, nothing anchored', () => {
  const savedHome = process.env.AGENT_WORKFORCE_HOME;
  delete process.env.AGENT_WORKFORCE_DATA;
  process.env.AGENT_WORKFORCE_HOME = sandboxDir;
  try {
    assert.equal(job.sandboxBootPath(), '', 'HOME alone must read as a sandbox whose own tasks cannot be shown');
    assert.equal(job.sandboxBootPath({ AGENT_WORKFORCE_HOME: sandboxDir }), '');
    job.setSandboxGuard(true);
    job.setPresenceTtl(0);
    const calls = standIn({ homer: xmlFor(REAL_NODE, REAL_BOOT, 'homer') });
    const r = job.disable('homer');
    assert.equal(r.refused, 'sandbox');
    assert.deepEqual(mutated(calls), []);
    const fresh = job.sandboxRefusal('zznew9557');
    assert.equal(fresh && fresh.refused, 'sandbox', 'a HOME-only sandbox may register a task that would run the person\'s shim');
    let anchored = 0;
    job.setAnchorer(() => { anchored += 1; return { ok: true, node: 'C:\\x\\node.exe', boot: 'C:\\x\\supervisor-boot.js' }; });
    try {
      const made = job.install({ name: 'zznew9557', cwd: 'C:\\work\\workers\\zznew9557', env: { USERNAME: 'person', USERDOMAIN: 'BOX' } });
      assert.equal(made.refused, 'sandbox', JSON.stringify(made));
      assert.equal(anchored, 0, 'a HOME-only sandbox anchored the person\'s startup files before refusing');
    } finally { job.setAnchorer(null); }
    assert.deepEqual(mutated(calls), [], 'a /Create or a change reached schtasks');
    const own = require('node:os').userInfo().homedir;
    assert.equal(job.sandboxBootPath({ AGENT_WORKFORCE_HOME: own.toUpperCase() + '\\' }), null,
      'HOME set to the account\'s own home (any case, a trailing backslash) is the product, not a sandbox');
    /* Review 3: os.homedir() reads USERPROFILE (HOME off Windows), which a sandbox commonly moves along with
       AGENT_WORKFORCE_HOME. Moved, it is a sandbox: the task names are still the person's. */
    const savedProfile = { USERPROFILE: process.env.USERPROFILE, HOME: process.env.HOME };
    try {
      process.env.USERPROFILE = sandboxDir;
      process.env.HOME = sandboxDir;
      assert.equal(job.sandboxBootPath({ AGENT_WORKFORCE_HOME: sandboxDir }), '', 'HOME and USERPROFILE moved together read as the product');
      assert.equal(job.sandboxBootPath({ AGENT_WORKFORCE_HOME: own }), '', 'USERPROFILE moved away from the account\'s home read as the product');
    } finally {
      for (const k of Object.keys(savedProfile)) { if (savedProfile[k] === undefined) delete process.env[k]; else process.env[k] = savedProfile[k]; }
    }
    job.setRunner((args) => (args.includes('/V')
      ? { ok: true, out: verboseRow('agent-homer', 'Running', 'C:\\windows\\System32\\conhost.exe --headless "' + REAL_NODE + '" "' + REAL_BOOT + '" "homer"') }
      : { ok: false, out: 'ERROR: unexpected' }));
    assert.deepEqual([...job.list().names], [], 'a HOME-only sandbox listed a real agent');
  } finally {
    if (savedHome === undefined) delete process.env.AGENT_WORKFORCE_HOME; else process.env.AGENT_WORKFORCE_HOME = savedHome;
  }
});
