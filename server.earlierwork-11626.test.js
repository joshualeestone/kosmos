'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#11626: after a hand-out reaches an agent, a second line names earlier work that may answer the task. Through the
 * real givePart and heardBy (the failover test's harness), with real projects and folders:
 *  - the line follows a hand-out that was placed, naming the file in a project the agent is on;
 *  - it names nothing from a project the agent is not on;
 *  - no line when nothing matches, or when the hand-out did not reach the agent;
 *  - the hand-out's own answer is what it was (givePart answers before the look finishes).
 *
 *   node --test server.earlierwork-11626.test.js
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-earlier-11626-'));
process.env.HOME = SANDBOX;
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
process.env.AGENT_WORKFORCE_CLAUDE_BIN = '/bin/echo';
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');

const test = require('node:test');
const assert = require('node:assert/strict');

const fleet = require('./test-support/fleet');
const projects = require('./engine/projects');
const tasks = require('./engine/tasks');
const chat = require('./engine/chat');
const { givePart, earlierWorkIdleForTests } = require('./server');

test.after(() => { try { fleet.restore(); } catch { /* best effort */ } fs.rmSync(SANDBOX, { recursive: true, force: true }); });

let seq = 0;
function setup(who, sentence) {
  const board = fleet.install([fleet.agent(who, { state: 'idle' })]);
  const p = projects.create({ name: 'Earlier Work ' + (++seq) });
  projects.addAgent(p.id, who, board.agents);
  const rec = projects.readAll().find((x) => x.id === p.id);
  const t = tasks.create(p.id, { sentence, made: { via: 'screen' } });
  const n = t.task ? t.task.number : t.number;
  return { board, pid: p.id, folder: rec.folder, n };
}
const put = (dir, name) => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, name), 'x'); };

/* Every line typed, in order: hand-outs through chat.deliver (answering `state`), earlier-work lines through
   chat.deliverAutomatic (answering PLACED, and marked `via: 'automatic'`). */
function capture(state) {
  const real = chat.deliver;
  const realAuto = chat.deliverAutomatic;
  const lines = [];
  chat.deliver = (who, line) => { lines.push({ who, line, via: 'deliver' }); return { state, because: null }; };
  chat.deliverAutomatic = (who, line) => { lines.push({ who, line, via: 'automatic' }); return { state: chat.DELIVERY.PLACED, because: null }; };
  return { lines, restore: () => { chat.deliver = real; chat.deliverAutomatic = realAuto; } };
}
/* Every look queued so far has finished: its line typed or dropped. No fixed sleeps, so a slow machine cannot read a
   look that is still running as one that sent nothing. */
const idle = () => earlierWorkIdleForTests();
const EW = '[Kosmos: before you start';

test('a placed hand-out is followed by one line naming earlier work in the agent\'s project, and the answer is unchanged', async () => {
  const s = setup('ewada1', 'Draft the competitor pricing summary');
  put(path.join(s.folder, 'research'), 'competitor pricing 2026.md');
  put(s.folder, 'unrelated notes.md');
  const c = capture(chat.DELIVERY.PLACED);
  try {
    const g = givePart(s.pid, s.n, 1, 'ewada1', { screen: true, roster: s.board.agents });
    assert.equal(g.ok, true, g.because);
    assert.equal(g.heard && g.heard.state, chat.DELIVERY.PLACED, 'the hand-out answer changed');
    assert.equal(c.lines.length, 1, 'givePart waited for the earlier-work look');
    await idle();
    assert.equal(c.lines.length, 2, 'no earlier-work line followed');
    const line = c.lines[1].line;
    assert.equal(c.lines[1].who, 'ewada1');
    assert.equal(c.lines[1].via, 'automatic', 'the line was not typed with deliverAutomatic');
    assert.ok(line.startsWith('[Kosmos: before you start task ' + s.n), line);
    assert.ok(line.includes('competitor pricing 2026.md (the project Earlier Work 1, folder research,'), line);
    assert.equal(line.includes('unrelated notes.md'), false, line);
  } finally { c.restore(); s.board.restore(); }
});

test('nothing from a project the agent is not on, with a control in its own project', async () => {
  const s = setup('ewada2', 'Write the onboarding checklist');
  const other = projects.create({ name: 'Somebody Else' });
  const otherFolder = projects.readAll().find((x) => x.id === other.id).folder;
  put(otherFolder, 'onboarding checklist elsewhere.md');
  put(s.folder, 'welcome email mine.md');   // the control's file, there from the start; it matches only the second task
  const c = capture(chat.DELIVERY.PLACED);
  try {
    givePart(s.pid, s.n, 1, 'ewada2', { screen: true, roster: s.board.agents });
    await idle();
    assert.equal(c.lines.length, 1, 'a line named a file from a project the agent is not on: ' + JSON.stringify(c.lines[1]));
    const t2 = tasks.create(s.pid, { sentence: 'Write the welcome email', made: { via: 'screen' } });
    givePart(s.pid, t2.task ? t2.task.number : t2.number, 1, 'ewada2', { screen: true, roster: s.board.agents });
    await idle();
    const extra = c.lines.filter((x) => x.line.startsWith(EW));
    assert.equal(extra.length, 1, 'CONTROL: the look in the agent\'s own project named nothing: ' + JSON.stringify(c.lines));
    assert.ok(extra[0].line.includes('welcome email mine.md'), extra[0].line);
    assert.equal(c.lines.some((x) => x.line.includes('elsewhere')), false, 'a line named a file from a project the agent is not on');
  } finally { c.restore(); s.board.restore(); }
});

test('no earlier-work line when the hand-out did not reach the agent (and one when it did)', async () => {
  const s = setup('ewada3', 'Prepare the quarterly invoice report');
  put(s.folder, 'quarterly invoice report.md');
  const c = capture(chat.DELIVERY.COULD_NOT);
  try {
    givePart(s.pid, s.n, 1, 'ewada3', { screen: true, roster: s.board.agents });
    await idle();
    assert.equal(c.lines.length, 1, 'a line followed a hand-out that reached nobody');
  } finally { c.restore(); }
  const t2 = tasks.create(s.pid, { sentence: 'Prepare the quarterly invoice report again', made: { via: 'screen' } });
  const c2 = capture(chat.DELIVERY.PLACED);
  try {
    givePart(s.pid, t2.task ? t2.task.number : t2.number, 1, 'ewada3', { screen: true, roster: s.board.agents });
    await idle();
    assert.equal(c2.lines.length, 2, 'CONTROL: the same task placed got no line, so the arm above proved nothing');
  } finally { c2.restore(); s.board.restore(); }
});

test('its own Files are looked in, unless another known name shares its key', async () => {
  const dmfiles = require('./engine/dmfiles');
  const s = setup('ewada5', 'Summarise the vendor contracts');
  put(dmfiles.filesDir('ewada5'), 'vendor contracts summary.md');
  const c = capture(chat.DELIVERY.PLACED);
  try {
    givePart(s.pid, s.n, 1, 'ewada5', { screen: true, roster: s.board.agents });
    await idle();
    assert.equal(c.lines.length, 2, 'the agent\'s own Files were not looked in');
    assert.ok(c.lines[1].line.includes('vendor contracts summary.md (your Files,'), c.lines[1].line);
  } finally { c.restore(); s.board.restore(); }
  // Another name on the same key: whose Files it is cannot be told, so they are left out. A matching file in the project
  // shows the look still ran and only the Files arm was dropped.
  put(s.folder, 'vendor contracts table.md');
  const twin = fleet.install([fleet.agent('ewada5', { state: 'idle' }), fleet.agent('EwAda5', { state: 'idle' })]);
  const t2 = tasks.create(s.pid, { sentence: 'Summarise the vendor contracts again', made: { via: 'screen' } });
  const c2 = capture(chat.DELIVERY.PLACED);
  try {
    givePart(s.pid, t2.task ? t2.task.number : t2.number, 1, 'ewada5', { screen: true, roster: twin.agents });
    await idle();
    assert.equal(c2.lines.length, 2, 'CONTROL: under the twin roster the look named nothing at all: ' + JSON.stringify(c2.lines));
    assert.ok(c2.lines[1].line.includes('vendor contracts table.md (the project'), c2.lines[1].line);
    assert.equal(c2.lines[1].line.includes('your Files'), false, 'a shared key still looked in the Files: ' + c2.lines[1].line);
  } finally { c2.restore(); twin.restore(); }
});

test('the seam: called once after a placed hand-out with the task and the agent, never after one that reached nobody', async () => {
  const { setEarlierWorkForTests } = require('./server');
  const calls = [];
  setEarlierWorkForTests((pid, t, who) => calls.push({ pid, n: t.number, who }));
  try {
    const s = setup('ewada6', 'Plan the team offsite');
    const c = capture(chat.DELIVERY.PLACED);
    try { givePart(s.pid, s.n, 1, 'ewada6', { screen: true, roster: s.board.agents }); } finally { c.restore(); }
    assert.deepEqual(calls, [{ pid: s.pid, n: s.n, who: 'ewada6' }]);
    const t2 = tasks.create(s.pid, { sentence: 'Plan the team offsite again', made: { via: 'screen' } });
    const c2 = capture(chat.DELIVERY.COULD_NOT);
    try { givePart(s.pid, t2.task ? t2.task.number : t2.number, 1, 'ewada6', { screen: true, roster: s.board.agents }); } finally { c2.restore(); }
    assert.equal(calls.length, 1, 'the seam ran after a hand-out that reached nobody');
    s.board.restore();
  } finally { setEarlierWorkForTests(); }
});

test('a burst of hand-outs: looks run one at a time, at most four in the queue; the rest go without the line', async () => {
  const s = setup('ewada7', 'Collect the supplier quotes 1');
  put(s.folder, 'supplier quotes collected.md');
  const ns = [s.n];
  for (let i = 2; i <= 6; i += 1) {
    const t = tasks.create(s.pid, { sentence: 'Collect the supplier quotes ' + i, made: { via: 'screen' } });
    ns.push(t.task ? t.task.number : t.number);
  }
  const c = capture(chat.DELIVERY.PLACED);
  try {
    for (const n of ns) givePart(s.pid, n, 1, 'ewada7', { screen: true, roster: s.board.agents });
    await idle();
    const extra = c.lines.filter((x) => x.line.startsWith(EW));
    assert.equal(c.lines.filter((x) => x.via === 'deliver').length, 6, 'fixture: not all six hand-outs were typed');
    assert.equal(extra.length, 4, 'expected four earlier-work lines from a burst of six: ' + extra.length);
    assert.deepEqual(extra.map((x) => Number(/task (\d+)/.exec(x.line)[1])), ns.slice(0, 4), 'the looks did not run in hand-out order');
  } finally { c.restore(); s.board.restore(); }
  // The queue drains: a later hand-out gets its line again.
  const t7 = tasks.create(s.pid, { sentence: 'Collect the supplier quotes 7', made: { via: 'screen' } });
  const c2 = capture(chat.DELIVERY.PLACED);
  try {
    givePart(s.pid, t7.task ? t7.task.number : t7.number, 1, 'ewada7', { screen: true, roster: s.board.agents });
    await idle();
    assert.equal(c2.lines.length, 2, 'after the burst drained, a hand-out got no earlier-work line');
  } finally { c2.restore(); }
});

test('the async path (deliverAsync, as task creation and a new part use): one look, typed with deliverAutomatic, answer unchanged', async () => {
  const s = setup('ewada8', 'Compare the shipping rates');
  put(s.folder, 'shipping rates compared.md');
  const real = chat.deliverAsync;
  const realAuto = chat.deliverAutomatic;
  const lines = [];
  chat.deliverAsync = async (who, line) => { lines.push({ who, line, via: 'async' }); return { state: chat.DELIVERY.PLACED, because: null }; };
  chat.deliverAutomatic = (who, line) => { lines.push({ who, line, via: 'automatic' }); return { state: chat.DELIVERY.PLACED, because: null }; };
  try {
    const g = await givePart(s.pid, s.n, 1, 'ewada8', { screen: true, roster: s.board.agents, asyncDelivery: true });
    assert.equal(g.ok, true, g.because);
    assert.equal(g.heard && g.heard.state, chat.DELIVERY.PLACED, 'the awaited hand-out answer changed');
    await idle();
    assert.deepEqual(lines.map((x) => x.via), ['async', 'automatic'], 'expected the hand-out async and one earlier-work line through deliverAutomatic');
    assert.ok(lines[1].line.startsWith(EW) && lines[1].line.includes('shipping rates compared.md'), lines[1].line);
  } finally { chat.deliverAsync = real; chat.deliverAutomatic = realAuto; s.board.restore(); }
});
