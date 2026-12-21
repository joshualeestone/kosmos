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
const { givePart } = require('./server');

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

/* Every line typed, in order; the hand-out answers `state`, every later line PLACED. */
function capture(state) {
  const real = chat.deliver;
  const lines = [];
  chat.deliver = (who, line) => { lines.push({ who, line }); return { state: lines.length === 1 ? state : chat.DELIVERY.PLACED, because: null }; };
  return { lines, restore: () => { chat.deliver = real; } };
}
const settle = async (lines, want) => { for (let i = 0; i < 60 && lines.length < want; i += 1) await new Promise((r) => setTimeout(r, 25)); };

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
    await settle(c.lines, 2);
    assert.equal(c.lines.length, 2, 'no earlier-work line followed');
    const line = c.lines[1].line;
    assert.equal(c.lines[1].who, 'ewada1');
    assert.ok(line.startsWith('[Kosmos: before you start task ' + s.n), line);
    assert.ok(line.includes('competitor pricing 2026.md (the project Earlier Work 1, folder research,'), line);
    assert.equal(line.includes('unrelated notes.md'), false, line);
  } finally { c.restore(); s.board.restore(); }
});

test('nothing from a project the agent is not on, and no line when nothing matches', async () => {
  const s = setup('ewada2', 'Write the onboarding checklist');
  const other = projects.create({ name: 'Somebody Else' });
  const otherFolder = projects.readAll().find((x) => x.id === other.id).folder;
  put(otherFolder, 'onboarding checklist final.md');
  const c = capture(chat.DELIVERY.PLACED);
  try {
    givePart(s.pid, s.n, 1, 'ewada2', { screen: true, roster: s.board.agents });
    await new Promise((r) => setTimeout(r, 400));
    assert.equal(c.lines.length, 1, 'a line named a file from a project the agent is not on: ' + JSON.stringify(c.lines[1]));
    // CONTROL: the same file in the agent's own project is named.
    put(s.folder, 'onboarding checklist final.md');
    const t2 = tasks.create(s.pid, { sentence: 'Write the onboarding checklist again', made: { via: 'screen' } });
    givePart(s.pid, t2.task ? t2.task.number : t2.number, 1, 'ewada2', { screen: true, roster: s.board.agents });
    await settle(c.lines, 3);
    assert.equal(c.lines.length, 3, 'CONTROL: the file in the agent\'s own project was not named');
    assert.ok(c.lines[2].line.includes('onboarding checklist final.md'), c.lines[2].line);
  } finally { c.restore(); s.board.restore(); }
});

test('no earlier-work line when the hand-out did not reach the agent', async () => {
  const s = setup('ewada3', 'Prepare the quarterly invoice report');
  put(s.folder, 'quarterly invoice report.md');
  const c = capture(chat.DELIVERY.COULD_NOT);
  try {
    givePart(s.pid, s.n, 1, 'ewada3', { screen: true, roster: s.board.agents });
    await new Promise((r) => setTimeout(r, 400));
    assert.equal(c.lines.length, 1, 'a line followed a hand-out that reached nobody');
  } finally { c.restore(); s.board.restore(); }
});
