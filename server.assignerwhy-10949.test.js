'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* #10949 review 2: the Assigner's REAL write path, server.givePart in its assigner mode, carries the why into the task's
 * activity, and its take-back (the agent could not be reached) is recorded as a take-back, not as a pick. Built as
 * server.assigner-give-3595.test.js builds it: an empty roster makes the pane line COULD_NOT, so the give is taken back.
 *
 *   node --test server.assignerwhy-10949.test.js
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-asg-why-'));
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
const taskchat = require('./engine/taskchat');
const chat = require('./engine/chat');
const { phrase } = require('./engine/taskactphrase');
const { givePart } = require('./server');

test.after(() => { try { fleet.restore(); } catch { /* best effort */ } fs.rmSync(SANDBOX, { recursive: true, force: true }); });

test('givePart records the why with the give, and its take-back as a take-back', () => {
  const board = fleet.install([fleet.agent('whygone', { state: 'idle' })]);
  try {
    const p = projects.create({ name: 'Why Give Server' });
    projects.addAgent(p.id, 'whygone', board.agents);
    const t = tasks.create(p.id, { sentence: 'write the release notes', made: { via: 'screen' } });
    const n = t.task ? t.task.number : t.number;
    const g = givePart(p.id, n, 1, 'whygone', { assigner: true, roster: [], why: { freeMin: 14, others: 2, role: 'docs' } });
    assert.equal(g.ok, false, 'fixture: the give was not taken back');
    assert.equal(g.heard && g.heard.state, chat.DELIVERY.COULD_NOT, 'fixture: the pane line did not fail as arranged');
    const rows = taskchat.read(p.id, n).filter((r) => r.kind === 'assigned');
    assert.equal(rows.length, 2, 'a give and its take-back: ' + JSON.stringify(rows));
    assert.deepEqual({ who: rows[0].who, via: rows[0].via, freeMin: rows[0].freeMin, others: rows[0].others, role: rows[0].role },
      { who: 'whygone', via: 'assigner', freeMin: 14, others: 2, role: 'docs' }, 'the why did not reach the activity');
    assert.equal(rows[1].back, true, 'the take-back read as a pick: ' + JSON.stringify(rows[1]));
    assert.equal(phrase(rows[1], () => null), 'A part left with nobody on it: the Assigner could not reach the agent it had just given it to');
  } finally { board.restore(); }
});

/* Round 3: the board's Assigner timer (server.js) is inert under test, so its give lambda is pinned in the source:
   it takes tick's why (the seventh argument) and hands it to givePart. */
test('the board\'s Assigner give hands tick\'s why to givePart', () => {
  const src = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
  const lines = src.split('\n').filter((l) => /^\s*give: \(projectId, n, partId, who, roster, from/.test(l) && l.includes('givePart('));
  assert.equal(lines.length, 1, 'CONTROL: found the one Assigner give lambda: ' + lines.length);
  assert.match(lines[0], /\(projectId, n, partId, who, roster, from, why\) => givePart\([^)]*\{[^}]*\bwhy\b[^}]*\}\)/, 'the why is dropped: ' + lines[0].trim());
});
