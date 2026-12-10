'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#7812 (feedback 11-02): three rough edges around paused projects.
 *   1. a paused project's task does not read "decision" (Needs your decision), as the project page already hides it (#6341);
 *   2. a resume types each member one line, so it does not wait for its next idle check;
 *   3. the role command's help and its usage line state the 60-character limit, checked against the constant the command enforces.
 *
 *   node --test engine/pausedrough-7812.test.js
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-pausedrough-7812-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_LAUNCH = require('node:path').join(process.env.AGENT_WORKFORCE_DATA, 'launch-jobs');   // kosmos#10167: never this computer's real launch jobs
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'kosmos-projects');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const chat = require('./chat');
const messages = require('./messages');
const tasks = require('./tasks');
const projects = require('./projects');
const fleet = require('../test-support/fleet');

test.after(() => { try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ } });

/* --- 1. taskState --------------------------------------------------------------------------------------------------- */
const open = (extra = {}) => ({ n: 1, text: 'a task', parts: [{ who: 'casey' }], ...extra });

test('#7812 a task in a paused project whose agent needs the person reads held, not decision', () => {
  assert.equal(tasks.taskState(open({ waitingOnPerson: true })), 'decision', 'CONTROL: not paused, it is a decision');
  assert.equal(tasks.taskState(open({ waitingOnPerson: true, projectPaused: true })), 'held');
});

test('#7812 a hold for the person in a paused project reads held, not decision', () => {
  assert.equal(tasks.taskState(open({ onHold: true, onHoldForPerson: true })), 'decision', 'CONTROL: not paused, it is a decision');
  assert.equal(tasks.taskState(open({ onHold: true, onHoldForPerson: true, projectPaused: true })), 'held');
});

test('#7812 finished work in a paused project still reads built, even when its agent needs the person', () => {
  assert.equal(tasks.taskState(open({ waitingOnPerson: true, projectPaused: true, builtAt: '2026-11-02T10:00:00.000Z' })), 'built');
});

test('#7812 the app icon\'s count leaves out a hold for the person in a paused project, as the Tasks view does', () => {
  const held = { number: 1, sentence: 'x', parts: [{ who: 'casey' }], onHold: true, onHoldForPerson: true };
  assert.equal(tasks.heldForPersonCount([{ id: 'a', tasks: [held] }]), 1, 'CONTROL: a live project counts it');
  assert.equal(tasks.heldForPersonCount([{ id: 'a', paused: true, tasks: [held] }]), 0, 'a paused project\'s hold for the person counted on the badge');
});

/* --- 2. tellResumed --------------------------------------------------------------------------------------------------- */
const IDLE = '⏺ Done.\n\n────────\n❯ \n────────\n  bypass permissions on (shift+tab to cycle)';
function arm() {
  const calls = [];
  chat.setRunner((args) => {
    calls.push(args);
    if (args[0] === 'display-message') return { ran: true, spawnFailed: false, status: 0, out: '2.1.212\t\t0\n', err: '' };
    if (args[0] === 'capture-pane') return { ran: true, spawnFailed: false, status: 0, out: IDLE, err: '' };
    return { ran: true, spawnFailed: false, status: 0, out: '', err: '' };
  });
  chat.setDryRun(false);
  chat.setPauser(() => {});
  calls.text = () => calls.filter((a) => a[0] === 'set-buffer' || a[0] === 'send-keys').map((a) => a.join(' ')).join('\n');
  return calls;
}

let seq = 0;
/* A real project with real members (projects.create + addAgent), paused then resumed the way the route leaves it. */
function resumedWorld(names) {
  const board = fleet.install(names.map((n) => fleet.agent(n, { state: 'idle' })));
  const p = projects.create({ name: 'Resume Test ' + (++seq) });
  for (const n of names) projects.addAgent(p.id, n, board.agents);
  projects.edit(p.id, { paused: true, viaScreen: true });
  projects.edit(p.id, { paused: false, viaScreen: true });
  return { pid: p.id, name: 'Resume Test ' + seq, board };
}

test('#7812 a resume types each addressable member one line naming the project and how to see its tasks', () => {
  const w = resumedWorld(['casey', 'dana']);
  try {
    const calls = arm();
    const r = messages.tellResumed(w.pid, w.name, ['casey', 'dana', 'gone'], w.board.agents);
    assert.equal(r.ok, true);
    assert.deepEqual(r.told.map((t) => t.to), ['casey', 'dana'], 'a member with no card was typed to, or one was missed');
    assert.equal(messages.resumedLine('p7812', 'Plans'), '[from Kosmos] Project Plans (p7812) was resumed: its tasks not on hold can be worked on and handed out again. See them with: kosmos task list p7812');
    assert.ok(calls.text().includes('was resumed'), 'nothing like the line reached tmux');
  } finally { chat.resetForTests(); w.board.restore(); }
});

test('#7812 a member switched off in the project is not woken by a resume', () => {
  const w = resumedWorld(['casey', 'dana']);
  try {
    projects.setSwarmOn(w.pid, 'dana', false);
    arm();
    assert.deepEqual(messages.tellResumed(w.pid, w.name, ['casey', 'dana'], w.board.agents).told.map((t) => t.to), ['casey']);
  } finally { chat.resetForTests(); w.board.restore(); }
});

test('#7812 nobody is told for a project that is archived or still paused', () => {
  const w = resumedWorld(['casey']);
  try {
    arm();
    projects.edit(w.pid, { paused: true, viaScreen: true });
    assert.deepEqual(messages.tellResumed(w.pid, w.name, ['casey'], w.board.agents).told, [], 'told about a project still paused');
    projects.edit(w.pid, { paused: false, viaScreen: true });
    projects.edit(w.pid, { archived: true });
    assert.deepEqual(messages.tellResumed(w.pid, w.name, ['casey'], w.board.agents).told, [], 'told about an archived project');
    projects.edit(w.pid, { archived: false });
    assert.deepEqual(messages.tellResumed(w.pid, w.name, ['casey'], w.board.agents).told.map((t) => t.to), ['casey'], 'CONTROL: live again, told');
  } finally { chat.resetForTests(); w.board.restore(); }
});

test('#7812 a removed agent is never typed to, and an unreadable removed list types nobody', () => {
  const w = resumedWorld(['casey', 'dana']);
  const remove = require('./remove');
  const real = remove.removedNames;
  try {
    arm();
    remove.removedNames = () => ({ ok: true, names: ['dana'] });
    assert.deepEqual(messages.tellResumed(w.pid, w.name, ['casey', 'dana'], w.board.agents).told.map((t) => t.to), ['casey']);
    messages._resetResumeToldForTests();   // the two-minute gap would answer first
    remove.removedNames = () => ({ ok: false, names: [] });
    assert.deepEqual(messages.tellResumed(w.pid, w.name, ['casey', 'dana'], w.board.agents), { ok: false, told: [] });
  } finally { remove.removedNames = real; chat.resetForTests(); w.board.restore(); }
});

test('#7812 a second resume within two minutes types nothing more; one after the gap does', () => {
  const w = resumedWorld(['casey']);
  try {
    arm();
    const t0 = Date.now();
    assert.deepEqual(messages.tellResumed(w.pid, w.name, ['casey'], w.board.agents, t0).told.map((t) => t.to), ['casey']);
    const again = messages.tellResumed(w.pid, w.name, ['casey'], w.board.agents, t0 + 60 * 1000);
    assert.deepEqual(again.told, [], 'a resume a minute later typed a second line');
    assert.deepEqual(messages.tellResumed(w.pid, w.name, ['casey'], w.board.agents, t0 + 3 * 60 * 1000).told.map((t) => t.to), ['casey'], 'CONTROL: after the gap it is told');
  } finally { chat.resetForTests(); w.board.restore(); }
});

test('#7812 an agent\'s pause clears the gap, so the next resume reaches the members it told "paused"', () => {
  const w = resumedWorld(['casey']);
  try {
    arm();
    const t0 = Date.now();
    assert.deepEqual(messages.tellResumed(w.pid, w.name, ['casey'], w.board.agents, t0).told.map((t) => t.to), ['casey']);
    messages.forgetResumeTold(w.pid);   // what the edit route does on an agent's pause
    assert.deepEqual(messages.tellResumed(w.pid, w.name, ['casey'], w.board.agents, t0 + 60 * 1000).told.map((t) => t.to), ['casey'], 'a resume after an agent\'s pause was swallowed by the gap');
  } finally { chat.resetForTests(); w.board.restore(); }
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const at = src.indexOf('messages.forgetResumeTold(id)');
  assert.ok(at > 0, 'the edit route no longer clears the gap on an agent\'s pause');
  assert.match(src.slice(Math.max(0, at - 1500), at), /if \(fields\.paused !== undefined && fields\.viaScreen !== true && fields\.paused !== wasPaused\) \{[\s\S]*if \(fields\.paused\) \{ try \{ $/, 'the gap is cleared somewhere other than an agent\'s pause');
});

test('#7812 a member whose line was held is tried again within the gap; one already told is not', () => {
  const w = resumedWorld(['casey', 'dana']);
  const MENU = fs.readFileSync(path.join(__dirname, '..', 'test-support', 'claude-screens', 'question-menu-2.1.29x.txt'), 'utf8');
  try {
    chat.setRunner((args) => {
      if (args[0] === 'display-message') return { ran: true, spawnFailed: false, status: 0, out: '2.1.212\t\t0\n', err: '' };
      if (args[0] === 'capture-pane') return { ran: true, spawnFailed: false, status: 0, out: args.join(' ').includes('dana') ? MENU : IDLE, err: '' };
      return { ran: true, spawnFailed: false, status: 0, out: '', err: '' };
    });
    chat.setDryRun(false);
    chat.setPauser(() => {});
    const board = fleet.install([fleet.agent('casey', { state: 'idle' }), fleet.agent('dana', { state: 'needs_you', runner: 'claude', command: 'claude', screen: MENU })]);
    const t0 = Date.now();
    try {
      assert.deepEqual(messages.tellResumed(w.pid, w.name, ['casey', 'dana'], board.agents, t0).told.map((t) => t.to), ['casey'], 'precondition: dana was held');
    } finally { board.restore(); }
    arm();
    const idle = fleet.install([fleet.agent('casey', { state: 'idle' }), fleet.agent('dana', { state: 'idle' })]);
    try {
      assert.deepEqual(messages.tellResumed(w.pid, w.name, ['casey', 'dana'], idle.agents, t0 + 60 * 1000).told.map((t) => t.to), ['dana'], 'dana, held before, was not retried (or casey was told twice)');
    } finally { idle.restore(); }
  } finally { chat.resetForTests(); w.board.restore(); }
});

test('#7812 an agent taken off the project after the press is not told, though the route passed its name', () => {
  const w = resumedWorld(['casey', 'dana']);
  try {
    arm();
    projects.removeAgent(w.pid, 'dana');   // between the Resume press and the deferred tell
    assert.deepEqual(messages.tellResumed(w.pid, w.name, ['casey', 'dana'], w.board.agents).told.map((t) => t.to), ['casey']);
  } finally { chat.resetForTests(); w.board.restore(); }
});

test('#7812 a line held off the pane (a menu on screen) is not counted as told', () => {
  const w = resumedWorld(['casey']);
  try {
    const MENU = fs.readFileSync(path.join(__dirname, '..', 'test-support', 'claude-screens', 'question-menu-2.1.29x.txt'), 'utf8');
    chat.setRunner((args) => {
      if (args[0] === 'display-message') return { ran: true, spawnFailed: false, status: 0, out: '2.1.212\t\t0\n', err: '' };
      if (args[0] === 'capture-pane') return { ran: true, spawnFailed: false, status: 0, out: MENU, err: '' };
      return { ran: true, spawnFailed: false, status: 0, out: '', err: '' };
    });
    chat.setDryRun(false);
    chat.setPauser(() => {});
    const board = fleet.install([fleet.agent('casey', { state: 'needs_you', runner: 'claude', command: 'claude', screen: MENU })]);
    try {
      assert.deepEqual(messages.tellResumed(w.pid, w.name, ['casey'], board.agents).told, [], 'a held line was counted as told');
    } finally { board.restore(); }
  } finally { chat.resetForTests(); w.board.restore(); }
});

test('#7812 a project id that is not a plain id is refused, and the name is shown only when it is plain', () => {
  assert.deepEqual(messages.tellResumed('../x', 'Plans', ['casey'], []), { ok: false, told: [] });
  assert.equal(messages.resumedLine('p1', 'Plans; rm -rf'), '[from Kosmos] Project p1 was resumed: its tasks not on hold can be worked on and handed out again. See them with: kosmos task list p1');
});

test('#7812 the edit route tells the members only on a resume of a project that was paused', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const at = src.indexOf('messages.tellResumed(');
  assert.ok(at > 0, 'server.js no longer tells the members on a resume');
  assert.equal(src.indexOf('messages.tellResumed(', at + 1), -1, 'a second caller: read it');
  const before = src.slice(Math.max(0, at - 700), at);
  assert.match(before, /if \(fields\.paused === false && wasPaused === true && reRead\) \{/, 'the tell is no longer gated on a resume of a paused project');
  assert.match(before, /setImmediate\(\(\) => \{/, 'the tell runs inside the request again (review 1: it blocks the Resume press)');
  const edit = src.lastIndexOf('projects.edit(id, fields);', at);
  assert.ok(edit > 0 && at - edit < 4000, 'the tell is no longer after the edit in the same route');
});

/* kosmos#10698: an agent reads its own "Your projects" instructions before any help, so they name the limit too. */
test('kosmos#10698: the project instructions name the role limit, from the constant the command enforces', () => {
  const body = projects.blockBody([{ id: 'live', name: 'Live', folder: '/tmp/live', tasks: [] }], 'ada');
  const line = body.split('\n').find((l) => l.includes('project role <project-id> "what you do here"'));
  assert.ok(line, 'no role line in the block: ' + body);
  assert.ok(line.includes(projects.ROLE_HERE_MAX + ' characters at most'), line);
  assert.ok(line.includes('an empty "" clears it'), 'CONTROL: the clearing words are kept: ' + line);
});

/* --- 3. the help ------------------------------------------------------------------------------------------------------ */
test('#7812 both command-line helps and usage lines state the role limit, checked against the constant the command enforces', () => {
  const want = projects.ROLE_HERE_MAX + ' characters at most';
  for (const f of ['install/kosmos', 'tools/windows/kosmos-cli.js']) {
    const lines = fs.readFileSync(path.join(__dirname, '..', f), 'utf8').split('\n');
    const help = lines.find((l) => l.includes('kosmos project role <project-id>') && l.includes('say what you do on this project'));
    const usage = lines.find((l) => l.includes('Usage: kosmos project role <project-id>') && l.includes('quote it'));
    assert.ok(help && usage, f + ' has no role help or usage line');
    for (const line of [help, usage]) assert.ok(line.includes(want), f + ' does not say "' + want + '": ' + line.trim());
  }
});
