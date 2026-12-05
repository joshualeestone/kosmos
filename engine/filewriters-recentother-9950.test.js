'use strict';
require('../test-support/tmpscope'); // kosmos#4273: this file's temp dirs, removed when it exits
/* kosmos#9950: the agent about to write a project file that ANOTHER agent wrote in the last few minutes is told so
 * (recentOther, asked before noteWrite records this write). Each test has its own project folder.
 *   node --test engine/filewriters-recentother-9950.test.js */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SB = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-recentother-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SB, 'data');

const test = require('node:test');
const assert = require('node:assert/strict');
const fw = require('./filewriters');
const projectsStore = require('./projects');

const real = fs.realpathSync(SB);
const MIN = 60000;
let seq = 0;
/* A project folder of its own. `wrote` records an agent about to write the file at `t` and then writes it with its
   modification time at `t` (the edit landing), as the PreToolUse hook and the edit do. */
function room() {
  const id = 'out' + (++seq);
  const folder = path.join(real, 'projects', id);
  fs.mkdirSync(folder, { recursive: true });
  const projects = [{ id, folder }];
  // Its members, as projects.readAll gives them: only a member is told (onProject). `outsider` is on no project.
  projectsStore.writeAll([...projectsStore.readAll(), { id, name: id, folder, agents: ['kitty', 'mona'], createdAt: '2026-01-01T00:00:00.000Z' }]);
  fw.resetForTests();
  const file = (name) => path.join(folder, name);
  return {
    file,
    wrote(name, who, t, { land = true } = {}) {
      fw.noteWrite(file(name), who, { now: t, projects });
      if (land) { fs.writeFileSync(file(name), who + ' ' + t); fs.utimesSync(file(name), new Date(t), new Date(t)); }
    },
    ask: (name, who, t) => fw.recentOther(file(name), who, { now: t, projects }),
  };
}
const T = Date.parse('2026-12-04T20:00:00Z');

test('kosmos#9950: a second agent writing a file another agent wrote 3 minutes ago is told who and when', () => {
  const r = room();
  r.wrote('report.md', 'kitty', T);
  const got = r.ask('report.md', 'mona', T + 3 * MIN);
  assert.ok(got, 'the second writer was told nothing');
  assert.equal(got.agent, 'kitty');
  assert.equal(got.name, 'report.md');
  assert.equal(got.ago, 3 * MIN);
  const text = fw.recentOtherText(got);
  assert.match(text, /^Kosmos: another agent, kitty, wrote "report\.md" in this project 3 minutes ago, and you are writing it now\./);
  assert.match(text, /\(kosmos msg kitty\)/);
  assert.doesNotMatch(text, /\u2014/, 'no em dash in what an agent is handed');
  const hook = JSON.parse(fw.recentOtherHook(got));
  assert.deepEqual(Object.keys(hook), ['hookSpecificOutput']);
  assert.equal(hook.hookSpecificOutput.hookEventName, 'PreToolUse');
  assert.equal(hook.hookSpecificOutput.additionalContext, text);
  assert.equal(fw.recentOtherHook(null), '', 'nothing to say is an empty answer');
});

test('kosmos#9950: the same agent writing its own file again is told nothing', () => {
  const r = room();
  r.wrote('report.md', 'kitty', T);
  assert.equal(r.ask('report.md', 'kitty', T + 3 * MIN), null);
  assert.ok(r.ask('report.md', 'mona', T + 3 * MIN), 'CONTROL: another agent at the same moment is told');
});

test('kosmos#9950: once the second agent has written, its own next edit is quiet, and the first agent going back is told', () => {
  const r = room();
  r.wrote('report.md', 'kitty', T);
  r.wrote('report.md', 'mona', T + 3 * MIN);
  assert.equal(r.ask('report.md', 'mona', T + 4 * MIN), null, 'the record is the second agent\'s now');
  const back = r.ask('report.md', 'kitty', T + 5 * MIN);
  assert.equal(back && back.agent, 'mona', 'the first agent going back over the second one\'s work was not told about it');
});

test('kosmos#9950: a write older than RECENT_OTHER_MS is not a few minutes ago', () => {
  const r = room();
  r.wrote('report.md', 'kitty', T);
  assert.ok(r.ask('report.md', 'mona', T + fw.RECENT_OTHER_MS), 'CONTROL: at exactly the limit it is said');
  assert.equal(r.ask('report.md', 'mona', T + fw.RECENT_OTHER_MS + 1), null);
  assert.equal(r.ask('report.md', 'mona', T - 1), null, 'a record from the future (a clock set back) is not said');
});

test('kosmos#9950: a recorded edit that never landed (refused, or the file changed later by someone else) is not said', () => {
  const r = room();
  r.wrote('never.md', 'kitty', T, { land: false });
  assert.equal(r.ask('never.md', 'mona', T + MIN), null, 'no file at all');
  const s = room();
  s.wrote('report.md', 'kitty', T);
  fs.utimesSync(s.file('report.md'), new Date(T + 4 * MIN), new Date(T + 4 * MIN));   // changed after, unseen
  assert.equal(s.ask('report.md', 'mona', T + 5 * MIN), null);
});

test('kosmos#9950: no writer, a file outside every project, or a bad path says nothing', () => {
  const r = room();
  r.wrote('report.md', 'kitty', T);
  assert.equal(r.ask('report.md', null, T + MIN), null);
  assert.equal(r.ask('report.md', '', T + MIN), null);
  let called = 0;
  assert.equal(fw.recentOther(path.join(real, 'elsewhere.md'), () => { called++; return 'mona'; }, { now: T + MIN, projects: [] }), null);
  assert.equal(called, 0, 'the writer was looked up for a file in no project');
  assert.equal(fw.recentOther('relative/report.md', 'mona', { now: T + MIN }), null);
  assert.equal(fw.recentOther(r.file('report.md') + '\n', 'mona', { now: T + MIN }), null);
  assert.equal(fw.recentOther(42, 'mona', { now: T + MIN }), null);
});

test('kosmos#9950: the writer is looked up only when there is a recent other entry to compare it with', () => {
  const r = room();
  let called = 0;
  const who = () => { called++; return 'mona'; };
  assert.equal(r.ask('fresh.md', who, T), null);
  assert.equal(called, 0, 'looked up for a file with no record');
  r.wrote('report.md', 'kitty', T);
  assert.ok(r.ask('report.md', who, T + MIN));
  assert.equal(called, 1);
});

test('kosmos#9950: a recorded name that is not a session name is never put in the line', () => {
  const r = room();
  r.wrote('report.md', 'Not A Session', T);
  assert.equal(r.ask('report.md', 'mona', T + MIN), null);
});

test('kosmos#9950: the minutes read naturally', () => {
  const base = { name: 'a.md', agent: 'kitty' };
  assert.match(fw.recentOtherText({ ...base, ago: 20000 }), / less than a minute ago,/);
  assert.match(fw.recentOtherText({ ...base, ago: 90000 }), / 1 minute ago,/);
  assert.match(fw.recentOtherText({ ...base, ago: 9 * MIN + 59000 }), / 9 minutes ago,/);
});

test('kosmos#9950: an agent that is not on the project is told nothing about who writes its files', () => {
  const r = room();
  r.wrote('report.md', 'kitty', T);
  assert.equal(r.ask('report.md', 'outsider', T + MIN), null);
  assert.ok(r.ask('report.md', 'mona', T + MIN), 'CONTROL: a member at the same moment is told');
});

test('kosmos#9950: an agent that has left the project is not named to the one writing now', () => {
  const r = room();
  r.wrote('report.md', 'gone', T);   // recorded, but not on the project's members
  assert.equal(r.ask('report.md', 'mona', T + MIN), null);
});
