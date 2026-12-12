'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#10921: `kosmos task files` printed a summary line with counts when something was built, and only a sentence when
   nothing was, so a script that read the summary line stopped as if the format had changed. Every answer now ends in the
   same summary line, with zeros when nothing was checked. One pattern, as a script would write it, reads both. (Review 1:
   a run whose only checked files are closed tasks' says "N closed tasks with a delivered file", #10880's shape, which
   this pattern does not cover; noted in the plan, not changed here.) */
const test = require('node:test');
const assert = require('node:assert/strict');
const tasklist = require('./tasklist');

const SUMMARY = /^(\d+) built tasks? with a delivered file (?:across your projects|in \S+)(?: \(\d+ files\))?: (\d+) match, (\d+) changed, (\d+) missing/;
const compare = () => ({ ok: true, match: true });
const summaryOf = (lines) => lines.map((l) => SUMMARY.exec(l)).filter(Boolean);

test('#10921: with nothing built, one project and every project end in the summary line with zeros', () => {
  const one = tasklist.filesLines({ listState: 'built', tasks: [] }, { project: 'web', compare }).lines;
  const all = tasklist.filesLines({ listState: 'built', all: true, tasks: [] }, { compare }).lines;
  for (const [lines, where] of [[one, 'in web'], [all, 'across your projects']]) {
    const found = summaryOf(lines);
    assert.equal(found.length, 1, 'exactly one summary line: ' + JSON.stringify(lines));
    assert.deepEqual(found[0].slice(1, 5), ['0', '0', '0', '0']);
    assert.ok(lines[lines.length - 1].includes(where), 'it names where it looked: ' + JSON.stringify(lines));
    assert.match(lines[0], /^No built tasks /, 'the sentence for a person is kept, first');
  }
});

test('#10921: tasks built without a file end in the same zero line', () => {
  const nofile = tasklist.filesLines({ listState: 'built', tasks: [{ number: 1, builtAt: 'x' }] }, { project: 'web', compare }).lines;
  assert.deepEqual(summaryOf(nofile).map((m) => m.slice(1, 5)), [['0', '0', '0', '0']], JSON.stringify(nofile));
  assert.match(nofile[0], /built without --file/);
});

test('#10921: control: the same pattern reads the line when something was checked, so it is one shape', () => {
  // The row as cli.task-files-8214.test.js builds it: a fingerprint and the path it was marked from.
  const row = { number: 1, sentence: 'Task 1', builtAt: 'x', builtFingerprint: 'sha256:' + 'a'.repeat(64), builtFilePath: '/m' };
  const lines = tasklist.filesLines({ listState: 'built', tasks: [row] }, { project: 'web', compare, platform: 'darwin', automounts: new Set() }).lines;
  const found = summaryOf(lines);
  assert.equal(found.length, 1, JSON.stringify(lines));
  assert.equal(found[0][1], '1', 'CONTROL: one built task was checked');
});
