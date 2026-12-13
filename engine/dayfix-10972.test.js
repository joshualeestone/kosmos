'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#4273)

/**
 * kosmos#10972 (#10936 item 5): beside "Check the day" (#10696 part 2), the one-step fix. The board works out the title
 * with its weekday changed to the rule's (taskrepeat.titleDayFix), the line that runs the edit (titleFixLine), and
 * carries both to the task page (fieldsOf) and to kosmos task show (tasklist.showLines). Each case that must offer no fix
 * has a control beside it that does.
 *
 *   node --test engine/dayfix-10972.test.js
 */
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');
const taskrepeat = require('./taskrepeat');
const tasklist = require('./tasklist');

const fri = { every: 'week', day: 5, at: '09:00' };

test('kosmos#10972: the fixed title changes the named weekday to the rule\'s, keeping its case and plural', () => {
  assert.equal(taskrepeat.titleDayFix('Monday report', fri), 'Friday report');
  assert.equal(taskrepeat.titleDayFix('send the mondays digest', fri), 'send the fridays digest', 'lower case and plural');
  assert.equal(taskrepeat.titleDayFix('MONDAY SYNC', fri), 'FRIDAY SYNC', 'upper case');
  assert.equal(taskrepeat.titleDayFix('Monday report, every Monday', fri), 'Friday report, every Friday', 'every use of the one day');
  assert.equal(taskrepeat.titleDayFix("Pete's Monday check", fri), "Pete's Friday check");
});

test('kosmos#10972: no fix where there is no single safe edit; controls beside each', () => {
  assert.equal(taskrepeat.titleDayFix('Friday report', fri), '', 'the title already names the rule\'s day');
  assert.equal(taskrepeat.titleDayFix('weekly report', fri), '', 'no weekday named');
  assert.equal(taskrepeat.titleDayFix('Monday report', { every: 'day', at: '09:00' }), '', 'a daily rule runs on Mondays too');
  assert.equal(taskrepeat.titleDayFix('Tuesday and Thursday sync', fri), '', 'two different days: which one meant Friday is a guess');
  assert.equal(taskrepeat.titleDayClash('Tuesday and Thursday sync', fri), 'The title says Tuesday and Thursday, but it repeats on Fridays.', 'control: it is still flagged');
  assert.equal(taskrepeat.titleDayFix('Mondayish report', fri), '', 'only whole day names');
  // The edit limit: a fix that would run past it is not offered. Wednesday (9) for Monday (6) adds 3 characters.
  const wed = { every: 'week', day: 3, at: '09:00' };
  const at = (len) => 'Monday ' + 'x'.repeat(len - 7);
  assert.equal(taskrepeat.titleDayFix(at(197), wed).length, 200, 'control: a fix that lands on the limit is offered');
  assert.equal(taskrepeat.titleDayFix(at(198), wed), '', 'one over the limit is not');
});

test('kosmos#10972: the fix limit is the title edit limit (tasks.js SENTENCE_MAX)', () => {
  const src = fs.readFileSync(path.join(__dirname, 'tasks.js'), 'utf8');
  const m = /\nconst SENTENCE_MAX = (\d+);/.exec(src);
  assert.ok(m, 'tasks.js no longer says SENTENCE_MAX as this test reads it');
  assert.equal(taskrepeat.TITLE_FIX_MAX, Number(m[1]));
});

test('kosmos#10972: the line runs the edit with the title in single quotes; a title with one gives the title and the shape', () => {
  assert.equal(taskrepeat.titleFixLine('fleet', 7, 'Friday report'), "To fix the title: kosmos task edit fleet 7 --title 'Friday report'");
  assert.equal(taskrepeat.titleFixLine('fleet', 7, 'a $HOME `x` Friday'), "To fix the title: kosmos task edit fleet 7 --title 'a $HOME `x` Friday'",
    'single quotes keep $ and backticks literal in bash, zsh and PowerShell');
  assert.equal(taskrepeat.titleFixLine('fleet', 7, "Pete's Friday check"),
    'To fix the title, change it to: Pete\'s Friday check (kosmos task edit fleet 7 --title "<new title>")');
  assert.equal(taskrepeat.titleFixLine('fleet', 7, ''), '', 'no fix, no line');
});

test('kosmos#10972: fieldsOf carries the fix beside the clash; control: an agreeing title carries neither', () => {
  const f = taskrepeat.fieldsOf({ sentence: 'Monday report', repeat: fri });
  assert.equal(f.repeatTitleClash, 'The title says Monday, but it repeats on Fridays.');
  assert.equal(f.repeatTitleFix, 'Friday report');
  const ok = taskrepeat.fieldsOf({ sentence: 'Friday report', repeat: fri });
  assert.equal(ok.repeatTitleClash, undefined);
  assert.equal(ok.repeatTitleFix, undefined);
  const two = taskrepeat.fieldsOf({ sentence: 'Tuesday and Thursday sync', repeat: fri });
  assert.ok(two.repeatTitleClash, 'control: flagged');
  assert.equal(two.repeatTitleFix, undefined, 'but no fix offered');
});

test('kosmos#10972: kosmos task show gives the fix after "Check the day"; control: no fix, no line', () => {
  const row = (extra) => ({ tasks: [{ number: 7, sentence: 'Monday report', state: 'open', ...extra }] });
  const clash = { repeatWords: 'every Friday at 9am', repeatTitleClash: 'The title says Monday, but it repeats on Fridays.' };
  const out = tasklist.showLines(row({ ...clash, repeatTitleFix: 'Friday report' }), 7, 'fleet').lines.join('\n');
  assert.match(out, /Check the day[^\n]*Fridays\.\n[^\n]*Fix the title[^\n]*kosmos task edit fleet 7 --title 'Friday report'/);
  const quoted = tasklist.showLines(row({ ...clash, repeatTitleFix: "Pete's Friday check" }), 7, 'fleet').lines.join('\n');
  assert.match(quoted, /\nFix the title: Pete's Friday check \(kosmos task edit fleet 7 --title "<new title>"\)/, 'a title with a quote: the title, then the shape');
  const none = tasklist.showLines(row(clash), 7, 'fleet').lines.join('\n');
  assert.match(none, /Check the day/, 'control: the clash is shown');
  assert.doesNotMatch(none, /Fix the title/);
});
