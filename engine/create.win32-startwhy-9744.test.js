'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#9744: a Windows create whose "started it" step fails says why, in all three places someone looks: the
 * response's step and sentence, created.jsonl, and board.log (the board's stderr).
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

win32create.setPark(() => {});   // never serve the real wait for the supervisor's row

const REAL_BIN = process.execPath;
const NOT_FOUND = { ok: false, out: 'ERROR: The system cannot find the file specified.' };
let sessionSeq = 0;

/* A machine where schtasks answers per verb. `fail` names the verb that fails, with that output; `startsNothing` is a
   /Run that reports success and starts no supervisor (schtasks does that; see engine/win32board.js). */
function machine(o) {
  const calls = [];
  job.setAnchorer(() => ({ ok: true, node: 'C:\\Anchor\\node.exe', boot: 'C:\\Anchor\\supervisor-boot.js' }));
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

/* One create, with what it wrote to stderr (board.log) and its created.jsonl line. */
function createCapturing(name) {
  const said = [];
  const real = process.stderr.write;
  process.stderr.write = (chunk) => { said.push(String(chunk)); return true; };
  let r;
  try {
    r = create.createAgent({
      name, role: 'qa', instructions: 'A probe agent for kosmos#9744, whose start is made to fail.',
      platform: 'win32', claudeBin: REAL_BIN, tmuxBin: REAL_BIN,
    });
  } finally { process.stderr.write = real; }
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
    at: /registering its startup job: we could not register the startup job \(ERROR: Access is denied\.\)/ },
  { label: 'running the job', fail: '/Run', out: 'ERROR: The task has been disabled.',
    at: /running its startup job: we could not start it again now \(ERROR: The task has been disabled\.\)/ },
  { label: 'the supervisor never appearing', startsNothing: true,
    at: /waiting for its supervisor to start: we set its startup job going, but no agent had started under it yet/ },
];

for (const arm of ARMS) {
  test('kosmos#9744 a start that fails at ' + arm.label + ' says why in the response, created.jsonl and board.log', () => {
    const tasks = machine(arm);
    const name = 'startwhy-' + ARMS.indexOf(arm);
    const { r, said, born } = createCapturing(name);

    assert.equal(r.outcome, create.OUTCOME.PARTIAL, 'the start failed, so the create is partial: ' + r.because);
    const step = (r.steps || []).find((s) => s.label === 'started it');
    assert.ok(step && step.ok === false, 'CONTROL: the "started it" step is the one that failed');
    assert.match(String(step.because || ''), arm.at, 'the step carries which act failed and why');
    assert.match(String(r.because), arm.at, 'the sentence carries it');
    assert.ok(born, 'CONTROL: the attempt has its created.jsonl line');
    assert.match(String(born.because || ''), arm.at, 'created.jsonl carries it');
    const line = said.find((l) => l.startsWith('[create] ' + name + ': could not start it ('));
    assert.ok(line, 'board.log has a line for the failed start: ' + JSON.stringify(said));
    assert.match(line, arm.at, 'and the line carries the reason');
    assert.doesNotMatch(String(step.because), /second line/, 'only the first line of what schtasks printed');
    /* The rollback still runs: the reason is added, nothing is left installed. */
    if (arm.fail !== '/Create') assert.ok(tasks.some((a) => a[0] === '/Delete'), 'the job it registered was removed again');
  });
}

test('kosmos#9744 CONTROL: a start that works writes no failed-start line and no start reason', () => {
  machine({});
  const { r, said } = createCapturing('startwhy-ok');
  assert.equal(r.outcome, create.OUTCOME.CREATED, 'CONTROL: this machine starts agents: ' + r.because);
  const step = (r.steps || []).find((s) => s.label === 'started it');
  assert.ok(step && step.ok === true && step.because === undefined, 'a step that worked carries no reason');
  assert.equal(said.filter((l) => /could not start it/.test(l)).length, 0, 'no failed-start line in board.log');
});
