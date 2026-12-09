'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits
/* kosmos#10629 (feedback, 0.8.55): two agents finished the same work and each added a file, under two names, to the same
 * project folder within a minute; neither was told. recentBeside tells the agent about to ADD a file to a folder where
 * another member agent wrote a different file in the last few minutes. Each test has its own project folder, built as
 * engine/filewriters-recentother-9950.test.js builds them (noteWrite, then the file landing at that time).
 *   node --test engine/filewriters-beside-10629.test.js */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SB = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-beside-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SB, 'data');

const test = require('node:test');
const assert = require('node:assert/strict');
const fw = require('./filewriters');
const projectsStore = require('./projects');

const real = fs.realpathSync(SB);
const MIN = 60000;
let seq = 0;
function room() {
  const id = 'bes' + (++seq);
  const folder = path.join(real, 'projects', id);
  fs.mkdirSync(path.join(folder, 'drafts'), { recursive: true });
  const projects = [{ id, folder }];
  projectsStore.writeAll([...projectsStore.readAll(), { id, name: id, folder, agents: ['kitty', 'mona'], createdAt: '2026-01-01T00:00:00.000Z' }]);
  fw.resetForTests();   // also empties the once-per-window memory
  const file = (name) => path.join(folder, ...name.split('/'));
  return {
    wrote(name, who, t) {
      fw.noteWrite(file(name), who, { now: t, projects });
      fs.writeFileSync(file(name), who + ' ' + t); fs.utimesSync(file(name), new Date(t), new Date(t));
    },
    ask: (name, who, t) => fw.recentBeside(file(name), who, { now: t, projects }),
  };
}
const T = Date.parse('2026-12-09T20:00:00Z');

test('#10629: an agent adding a file beside one another agent wrote 1 minute ago is told who, which file and when', () => {
  const r = room();
  r.wrote('summary.md', 'kitty', T);
  const got = r.ask('summary-final.md', 'mona', T + MIN);
  assert.ok(got, 'the second writer was told nothing');
  assert.equal(got.agent, 'kitty');
  assert.equal(got.name, 'summary.md');
  const text = fw.recentBesideText(got);
  assert.equal(text, 'Kosmos: another agent, kitty, wrote "summary.md" in this project\'s folder 1 minute ago, and you are adding "summary-final.md" beside it. If you are both doing the same piece of work, the person would be left with two copies: read "summary.md" and check with kitty (kosmos msg kitty) before you go on. A notice, not a lock: Kosmos did not stop your write.');
  const hook = JSON.parse(fw.recentBesideHook(got));
  assert.equal(hook.hookSpecificOutput.hookEventName, 'PreToolUse');
  assert.equal(hook.hookSpecificOutput.additionalContext, text);
  assert.equal(fw.recentBesideHook(null), '');
});

test('#10629: a subfolder is named; another folder of the project, an existing file, the same agent, and an old write are quiet', () => {
  const r = room();
  r.wrote('drafts/a.md', 'kitty', T);
  const sub = r.ask('drafts/b.md', 'mona', T + 2 * MIN);
  assert.match(fw.recentBesideText(sub), /in the folder "drafts" of this project 2 minutes ago/);
  const q = room();
  q.wrote('drafts/a.md', 'kitty', T);
  assert.equal(q.ask('b.md', 'mona', T + MIN), null, 'another folder');
  q.wrote('mine.md', 'mona', T - 30 * MIN);
  assert.equal(q.ask('mine.md', 'mona', T + MIN), null, 'an edit of a file that exists');
  assert.equal(q.ask('drafts/c.md', 'kitty', T + MIN), null, 'the same agent');
  assert.equal(q.ask('drafts/c.md', 'mona', T + 11 * MIN), null, 'past the window');
  assert.ok(q.ask('drafts/c.md', 'mona', T + 9 * MIN), 'CONTROL: inside the window, another agent, a new file: told');
});

test('#10629: told once per writer, other agent and folder in the window; the newest write is named', () => {
  const r = room();
  r.wrote('one.md', 'kitty', T);
  r.wrote('two.md', 'kitty', T + MIN);
  const first = r.ask('mine-1.md', 'mona', T + 2 * MIN);
  assert.equal(first && first.name, 'two.md', 'not the newest write');
  assert.equal(r.ask('mine-2.md', 'mona', T + 3 * MIN), null, 'a second new file in the same window was told again');
  assert.ok(r.ask('mine-3.md', 'mona', T + 13 * MIN) === null, 'setup: past every write');
  r.wrote('three.md', 'kitty', T + 14 * MIN);
  assert.ok(r.ask('mine-4.md', 'mona', T + 15 * MIN), 'CONTROL: after the window, a new write is told again');
});

test('#10629: an agent not on the project, or a record whose file never landed, is told nothing', () => {
  const r = room();
  r.wrote('summary.md', 'kitty', T);
  assert.equal(r.ask('x.md', 'outsider', T + MIN), null, 'an agent not on the project');
  const q = room();
  q.wrote('summary.md', 'kitty', T);
  const f = path.join(real, 'projects', 'bes' + seq, 'summary.md');
  fs.utimesSync(f, new Date(T + 30 * MIN), new Date(T + 30 * MIN));   // changed long after the record: not kitty's write
  assert.equal(q.ask('y.md', 'mona', T + 5 * MIN), null, 'a file whose change does not match the record');
});

/* Review 1: every check is per write, newest first, so a write that fails one never hides an older one that passes. */
test('#10629 review 1: the writer\'s own newer file, or a newer write that fails a check, does not hide the other agent\'s', () => {
  const r = room();
  r.wrote('summary.md', 'kitty', T);
  r.wrote('mona-notes.md', 'mona', T + MIN);   // the writer's own scratch file, newer
  const got = r.ask('summary-v2.md', 'mona', T + 2 * MIN);
  assert.equal(got && got.name, 'summary.md', 'the writer\'s own newer file hid kitty\'s');
  const q = room();
  q.wrote('summary.md', 'kitty', T);
  q.wrote('draft.md', 'kitty', T + MIN);
  const f = path.join(real, 'projects', 'bes' + seq, 'draft.md');
  fs.utimesSync(f, new Date(T + 5 * MIN), new Date(T + 5 * MIN));   // changed later by someone else: not kitty's write now
  const next = q.ask('mine.md', 'mona', T + 6 * MIN);
  assert.equal(next && next.name, 'summary.md', 'a newer write that fails the check hid an older one that passes');
});
