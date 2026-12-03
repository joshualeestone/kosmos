'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#9744: a Windows create whose "started it" step fails says why, in all three places someone looks: the
 * response's step and startBecause (with any path replaced, since the response can reach another device),
 * created.jsonl's startBecause and board.log (the board's stderr), both as given. The sentence a person reads names
 * only the act that failed.
 *
 * Found on a Windows PC: a create came back "partial" with no reason anywhere, so nobody could tell whether
 * schtasks, the supervisor or the sandbox guard had refused it. win32StartViaJob always had the reason; the create
 * step dropped it. Each arm forces one of its three acts to fail (register, run, the supervisor's row), with the
 * platform injected so a Mac drives it, the job seams stubbed as engine/create.win32-launch-570.test.js does.
 *
 *   node --test engine/create.win32-startwhy-9744.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'create-startwhy-9744-')));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_HOME = SANDBOX;
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
fs.writeFileSync(process.env.AGENT_WORKFORCE_CLAUDE_CONFIG, JSON.stringify({ projects: {} }));
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'LaunchAgents');   // #3347: never the real LaunchAgents
fs.mkdirSync(process.env.AGENT_WORKFORCE_LAUNCH, { recursive: true });

const create = require('./create');
const launcher = require('./win32launch');
const job = require('./win32job');
const win32create = require('./win32create');
const win32sessions = require('./win32sessions');
const status = require('./status');

win32create.setPark(() => {});   // never serve the real wait for the supervisor's row

const REAL_BIN = process.execPath;
const NOT_FOUND = { ok: false, out: 'ERROR: The system cannot find the file specified.' };
let sessionSeq = 0;

/* A machine where schtasks answers per verb. `fail` names the verb that fails, with that output; `startsNothing` is a
   /Run that reports success and starts no supervisor (schtasks does that; see engine/win32board.js). */
function machine(o) {
  const calls = [];
  job.setAnchorer(() => (o.anchor || { ok: true, node: 'C:\\Anchor\\node.exe', boot: 'C:\\Anchor\\supervisor-boot.js' }));
  job.setRunner((args) => {
    calls.push(args);
    const verb = args && args[0];
    if (verb === '/Query') return NOT_FOUND;   // a fresh name has no task yet
    if (o.fail && verb === o.fail) return { ok: false, out: o.out };
    if (verb === '/Run' && o.startsNothing !== true) {
      const name = String(args[2] || '').replace(/^.*\\agent-/, '');
      if (name) win32sessions.record('sess-' + (++sessionSeq) + '-9744', { name, runner: 'claude' });
    }
    return { ok: true, out: '' };
  });
  launcher.setSpawn(() => { throw new Error('a win32 create starts through its job, never directly'); });
  create.setRunner(() => ({ ok: true }));
  create.setDryRun(false);
  return calls;
}

/* One create, with what it wrote to stderr (board.log) and its created.jsonl line.
   The name check asks tmux which sessions are running and refuses when it cannot ask. A Windows runner has no
   tmux, so every create here was refused before its start (seen on CI's windows shard). This file is about the
   start, so the check answers "nothing is running", as remove.redisable-7409.test.js stubs it. */
function createCapturing(name, platform) {
  const said = [];
  const real = process.stderr.write;
  const realRoster = status.paneRoster;
  status.paneRoster = () => [];
  process.stderr.write = (chunk) => { said.push(String(chunk)); return true; };
  let r;
  try {
    r = create.createAgent({
      name, role: 'qa', instructions: 'A probe agent for kosmos#9744, whose start is made to fail.',
      platform: platform || 'win32', claudeBin: REAL_BIN, tmuxBin: REAL_BIN,
    });
  } finally { process.stderr.write = real; status.paneRoster = realRoster; }
  const born = create.createdLog().filter((e) => e.name === name);
  return { r, said, born: born[born.length - 1] };
}

test.after(() => {
  launcher.setSpawn(null);
  job.setRunner(null);
  job.setAnchorer(null);
  create.setRunner(null);   // re-arms dry-run by itself (see create.win32-launch-570.test.js)
  win32create.setPark(null);
  try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ }
});

const ARMS = [
  { label: 'registering the job', fail: '/Create', out: 'ERROR: Access is denied.\r\nsecond line',
    act: 'registering its startup job',
    at: /registering its startup job: we could not register the startup job \(ERROR: Access is denied\.\)/ },
  { label: 'running the job', fail: '/Run', out: 'ERROR: The task has been disabled.',
    act: 'running its startup job',
    at: /running its startup job: we could not start it again now \(ERROR: The task has been disabled\.\)/ },
  { label: 'the supervisor never appearing', startsNothing: true,
    act: 'waiting for its supervisor to start',
    at: /waiting for its supervisor to start: we set its startup job going, but no agent had started under it yet/ },
  /* A reason carrying a path (a file error, as win32anchor's can): the full reason is kept for diagnosis, and the
     sentence a person reads does not carry the path. */
  { label: 'writing the anchor, with a path in the reason',
    anchor: { ok: false, because: 'we could not copy the engine (EACCES: permission denied, open \'C:\\Users\\pat\\AppData\\x.js\')' },
    act: 'registering its startup job', path: 'C:\\Users\\pat', shown: /we could not copy the engine \(EACCES: permission denied, open '<path>$/,
    at: /registering its startup job: we could not copy the engine \(EACCES: permission denied, open 'C:\\Users\\pat\\AppData\\x\.js'\)/ },
  /* An unquoted path with a space in the person's name, and a UNC path: cut whole, not at the first space. */
  { label: 'an unquoted path with a space in it',
    anchor: { ok: false, because: 'we could not copy the engine (EPERM: C:\\Users\\Pat Smith\\AppData\\x.js)' },
    act: 'registering its startup job', path: 'Smith', shown: /we could not copy the engine \(EPERM: <path>$/,
    at: /registering its startup job: we could not copy the engine \(EPERM: C:\\Users\\Pat Smith\\AppData\\x\.js\)/ },
  { label: 'a UNC path',
    anchor: { ok: false, because: 'we could not copy the engine (ENOENT: \\\\srv\\share\\pat\\x.js)' },
    act: 'registering its startup job', path: 'srv', shown: /we could not copy the engine \(ENOENT: <path>$/,
    at: /registering its startup job: we could not copy the engine \(ENOENT: \\\\srv\\share\\pat\\x\.js\)/ },
  /* Brackets inside a path ("Program Files (x86)") and a rooted path with no drive: no character ends a path. */
  { label: 'a path with brackets in it',
    anchor: { ok: false, because: 'we could not copy the engine (EPERM: C:\\Program Files (x86)\\Pat\\x.js)' },
    act: 'registering its startup job', path: 'Pat', shown: /we could not copy the engine \(EPERM: <path>$/,
    at: /registering its startup job: we could not copy the engine \(EPERM: C:\\Program Files \(x86\)\\Pat\\x\.js\)/ },
  { label: 'a rooted path with no drive',
    anchor: { ok: false, because: 'we could not copy the engine (ENOENT \\Users\\jane\\x.js)' },
    act: 'registering its startup job', path: 'jane', shown: /we could not copy the engine \(ENOENT <path>$/,
    at: /registering its startup job: we could not copy the engine \(ENOENT \\Users\\jane\\x\.js\)/ },
  /* An account name (DOMAIN\user) is not a path but carries the person's name the same way. */
  { label: 'an account name',
    anchor: { ok: false, because: 'the task cannot run as DESKTOP-X\\jane (no rights)' },
    act: 'registering its startup job', path: 'jane', shown: /the task cannot run as <path>$/,
    at: /registering its startup job: the task cannot run as DESKTOP-X\\jane \(no rights\)/ },
];

for (const arm of ARMS) {
  test('kosmos#9744 a start that fails at ' + arm.label + ' says why in the response, created.jsonl and board.log', () => {
    const tasks = machine(arm);
    const name = 'startwhy-' + ARMS.indexOf(arm);
    const { r, said, born } = createCapturing(name);

    assert.equal(r.outcome, create.OUTCOME.PARTIAL, 'the start failed, so the create is partial: ' + r.because);
    const step = (r.steps || []).find((s) => s.label === 'started it');
    assert.ok(step && step.ok === false, 'CONTROL: the "started it" step is the one that failed');
    const shown = arm.shown || arm.at;   // what the response shows: the reason, any path replaced
    assert.match(String(step.because || ''), shown, 'the step carries which act failed and why');
    assert.match(String(r.startBecause || ''), shown, 'the response carries it beside the sentence');
    if (arm.path) {
      assert.ok(!String(step.because).includes(arm.path) && !String(r.startBecause).includes(arm.path), 'no path in the response');
    }
    assert.equal(r.startBecauseFull, undefined, 'the unscrubbed line never leaves createAgent');
    assert.ok(String(r.because).includes('(' + arm.act + ' did not work)'), 'the sentence names the act: ' + r.because);
    assert.doesNotMatch(String(r.because), arm.at, 'the sentence does not carry the raw reason');
    if (arm.path) assert.ok(!String(r.because).includes(arm.path), 'and no path reaches the sentence');
    assert.ok(born, 'CONTROL: the attempt has its created.jsonl line');
    if (arm.path) assert.ok(String(born.startBecause).includes(arm.path), 'created.jsonl, on this computer, keeps the line as given');
    assert.match(String(born.startBecause || ''), arm.at, 'created.jsonl carries it');
    const line = said.find((l) => l.startsWith('[create] ' + name + ': could not start it ('));
    assert.ok(line, 'board.log has a line for the failed start: ' + JSON.stringify(said));
    assert.match(line, arm.at, 'and the line carries the reason');
    if (arm.fail === '/Create') assert.doesNotMatch(String(step.because), /second line/, 'only the first line of what schtasks printed');
    /* The rollback still runs: the reason is added, nothing is left installed. */
    if (arm.fail === '/Run' || arm.startsNothing) assert.ok(tasks.some((a) => a[0] === '/Delete'), 'the job it registered was removed again');
  });
}

test('kosmos#9744 CONTROL: a start that works writes no failed-start line and no start reason', () => {
  machine({});
  const { r, said, born } = createCapturing('startwhy-ok');
  assert.equal(r.startBecause, undefined, 'no start reason in the response');
  assert.ok(born && born.startBecause === undefined, 'and none in created.jsonl');
  assert.equal(r.outcome, create.OUTCOME.CREATED, 'CONTROL: this machine starts agents: ' + r.because);
  const step = (r.steps || []).find((s) => s.label === 'started it');
  assert.ok(step && step.ok === true && step.because === undefined, 'a step that worked carries no reason');
  assert.equal(said.filter((l) => /could not start it/.test(l)).length, 0, 'no failed-start line in board.log');
});

// Skipped on Windows: the darwin arm calls process.getuid(), which Windows does not have.
test('kosmos#9744 a Mac start that launchctl refuses keeps launchctl\'s reason too', { skip: process.platform === 'win32' }, () => {
  /* The Mac arm used to keep only a boolean as well, so its board.log line would say no reason was recorded while
     launchctl had printed one. The sentence on the Mac is unchanged. */
  machine({});
  /* The real runner is execFileSync, which THROWS on a non-zero exit with launchctl's text on the error's stderr. */
  create.setRunner((file, args) => {
    if (file === '/bin/launchctl' && args[0] === 'bootstrap') {
      const e = new Error('Command failed: /bin/launchctl bootstrap');
      e.stderr = 'Bootstrap failed: 5: Input/output error\nmore';
      throw e;
    }
    return { ok: true };
  });
  const { r, said, born } = createCapturing('startwhy-mac', 'darwin');
  assert.equal(r.outcome, create.OUTCOME.PARTIAL, 'CONTROL: the Mac start failed: ' + r.because);
  const step = (r.steps || []).find((s) => s.label === 'started it');
  assert.equal(step && step.because, 'Bootstrap failed: 5: Input/output error', 'the step carries launchctl\'s first line');
  assert.equal(born && born.startBecause, 'Bootstrap failed: 5: Input/output error', 'created.jsonl carries it');
  assert.ok(said.some((l) => l.includes('[create] startwhy-mac: could not start it (Bootstrap failed: 5')), 'board.log carries it');
  assert.match(String(r.because), /^we set it up but could not start it, so we have taken it back/, 'the Mac sentence is as before');
});

test('kosmos#9744 a Windows start that THROWS still says why', () => {
  /* The supervisor wait throwing (as any seam inside win32StartViaJob could) used to leave no reason at all. */
  const calls = machine({ startsNothing: true });
  win32create.setPark(() => { throw new Error('the clock stopped'); });
  let out;
  try { out = createCapturing('startwhy-throws'); } finally { win32create.setPark(() => {}); }
  const { r, said, born } = out;
  assert.equal(r.outcome, create.OUTCOME.PARTIAL, 'CONTROL: the start failed: ' + r.because);
  const step = (r.steps || []).find((s) => s.label === 'started it');
  assert.equal(step && step.because, 'starting it: the clock stopped', 'the step carries the thrown reason');
  assert.equal(born && born.startBecause, 'starting it: the clock stopped', 'created.jsonl carries it');
  assert.ok(said.some((l) => l.includes('could not start it (starting it: the clock stopped)')), 'board.log carries it');
  assert.match(String(r.because), /^we set it up but could not start it, so /, 'no act to name, so the sentence adds none: ' + r.because);
  assert.ok(calls.some((a) => a[0] === '/Create'), 'CONTROL: the job was registered before the throw');
  assert.ok(calls.some((a) => a[0] === '/Delete'), 'and the rollback removed it');
});
