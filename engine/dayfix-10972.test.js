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
const os = require('node:os');
const path = require('node:path');
// Sandbox both roots BEFORE requiring anything that reads them (the setText test writes a project).
process.env.AGENT_WORKFORCE_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-dayfix-data-'));
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-dayfix-proj-'));
const FLEET_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-dayfix-fleet-'));
process.env.AGENT_WORKFORCE_WORKERS = path.join(FLEET_ROOT, 'workers');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(FLEET_ROOT, 'claude.json');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(FLEET_ROOT, 'launch');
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
  // Round 1: a control character is saved changed by the edit and cannot be printed as typed.
  assert.equal(taskrepeat.titleDayFix('Monday\treport', fri), '', 'a tab');
  assert.equal(taskrepeat.titleDayFix('Monday \u001b[31mreport', fri), '', 'an escape');
  assert.equal(taskrepeat.titleDayFix('Monday \u202ereport', fri), '', 'a direction override');
  assert.equal(taskrepeat.titleDayFix('Monday \u2028report', fri), '', 'round 2: a line separator');
  assert.equal(taskrepeat.titleDayFix('Monday \ud83d report', fri), '', 'round 2: a lone surrogate');
  assert.equal(taskrepeat.titleDayFix('Monday \u{1F469}\u200d\u{1F4BB} report', fri), 'Friday \u{1F469}\u200d\u{1F4BB} report', 'control: a zero-width joiner stays');
  assert.ok(taskrepeat.titleDayClash('Monday\treport', fri), 'control: the clash is still said');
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
  // Task 63: the lead words name the shells and what cmd.exe needs (it splits a single-quoted title at spaces), before
  // the command, so the line still ends with the command (review 2: a note after it is a bash syntax error if pasted).
  const RUN = 'To fix the title (in bash, zsh or PowerShell; in cmd.exe, use double quotes in place of the single quotes): ';
  assert.equal(taskrepeat.titleFixLine('fleet', 7, 'Friday report'), RUN + "kosmos task edit fleet 7 --title 'Friday report'");
  assert.equal(taskrepeat.titleFixBody('fleet', 7, 'Friday report').body, "kosmos task edit fleet 7 --title 'Friday report'", 'the body is the command alone');
  assert.equal(taskrepeat.titleFixLine('fleet', 7, 'a $HOME `x` Friday'), RUN + "kosmos task edit fleet 7 --title 'a $HOME `x` Friday'",
    'single quotes keep $ and backticks literal in bash, zsh and PowerShell');
  // Task 63: the project id is printed bare, so an id that is not a plain slug gets the type-it form for both.
  for (const id of ['my project', 'a&b', '-x', "it's"]) {
    assert.match(taskrepeat.titleFixLine(id, 7, 'Friday report'), /^To fix the title, change it to: Friday report \(kosmos task edit <the project id, quoted for your shell> 7 --title <the new title, quoted for your shell>\)$/, JSON.stringify(id));
  }
  assert.equal(taskrepeat.titleFixLine('', 7, 'Friday report'), taskrepeat.titleFixLine(null, 7, 'Friday report'), 'an empty id reads as none');
  assert.equal(taskrepeat.titleFixLine(null, 7, 'Friday report'),
    'To fix the title, change it to: Friday report (kosmos task edit <the project id> 7 --title <the new title, quoted for your shell>)', 'no id: one placeholder');
  for (const id of ['fleetbuilders', 'zz-8668-check', 'p_1.2', '_ops']) {
    assert.ok(taskrepeat.titleFixLine(id, 7, 'Friday report').startsWith(RUN + 'kosmos task edit ' + id + ' '), 'control: a slug id runs as is: ' + id);
  }
  // Round 1: PowerShell ends a single-quoted string at a curly single quote too, so each gets the safe form.
  for (const q of ['\u2018', '\u2019', '\u201a', '\u201b']) {
    assert.match(taskrepeat.titleFixLine('fleet', 7, 'Pete' + q + 's Friday; Start-Process calc'), /^To fix the title, change it to: /, 'U+' + q.charCodeAt(0).toString(16));
  }
  assert.ok(taskrepeat.titleFixLine('fleet', 7, 'the \u201cFriday\u201d report').startsWith(RUN + "kosmos task edit fleet 7 --title '"),
    'control: curly DOUBLE quotes are literal inside single quotes in all three');
  // Round 2: a " or a \ (Windows PowerShell 5.1 hands them on changed) and a leading - (read as an option) get it too.
  for (const title of ['the "board" Friday', 'Friday x\\', '--Friday x', '-Friday']) {
    assert.match(taskrepeat.titleFixLine('fleet', 7, title), /^To fix the title, change it to: /, title);
  }
  assert.ok(taskrepeat.titleFixLine('fleet', 7, 'Friday - x').startsWith(RUN), 'control: a dash inside the title is fine');
  // Round 7: cmd.exe takes no quote as ', so & | < > ^ % in a title get the type-it-yourself form too.
  for (const c of ['&', '|', '<', '>', '^', '%', '!']) {   // task 63: ! too (cmd.exe's delayed expansion)
    assert.match(taskrepeat.titleFixLine('fleet', 7, 'Friday ' + c + ' x'), /^To fix the title, change it to: /, c);
  }
  assert.equal(taskrepeat.titleFixLine('fleet', 7, "Pete's Friday check"),
    'To fix the title, change it to: Pete\'s Friday check (kosmos task edit fleet 7 --title <the new title, quoted for your shell>)');
  assert.equal(taskrepeat.titleFixLine('fleet', 7, ''), '', 'no fix, no line');
  // Round 3: the person's words (added on the page, or reworded there) are not an agent's to change: ask the person.
  assert.equal(taskrepeat.titleFixLine('fleet', 7, 'Friday report', { personWords: true }),
    "To fix the title, change it to: Friday report (ask the person: they wrote this title, and the button on the task's page changes it in one step)");
  assert.equal(taskrepeat.personWordsOf({ addedVia: 'screen' }), true);
  assert.equal(taskrepeat.personWordsOf({ addedVia: 'process', textByPerson: true }), true);
  assert.equal(taskrepeat.personWordsOf({ addedVia: 'process' }), false, 'control: an agent\'s words');
  // Task 63: a webhook's words stay outside text even after a person's edit (textByPerson is set by a detail-only edit too).
  assert.equal(taskrepeat.outsideWordsOf({ addedVia: 'webhook' }), true);
  assert.equal(taskrepeat.outsideWordsOf({ addedVia: 'webhook', textByPerson: true }), true, 'a person\'s edit does not make the title theirs here');
  assert.equal(taskrepeat.outsideWordsOf({ addedVia: 'process' }), false, 'control: an agent\'s task');
});

test('kosmos#10972 round 1: setText refuses an edit naming a title that has changed since; control: the same title is let through', () => {
  const projects = require('./projects');
  const tasks = require('./tasks');
  const pj = projects.create({ name: 'Day fix ' + Date.now() });
  tasks.create(pj.id, { sentence: 'Monday report' });
  tasks.setText(pj.id, 1, { sentence: 'Monday report (Q4)' }, { person: true });
  assert.throws(() => tasks.setText(pj.id, 1, { sentence: 'Friday report' }, { person: true, expectSentence: 'Monday report' }),
    (e) => e.status === 409 && /the title changed since/.test(e.message));
  assert.equal(projects.get(pj.id).tasks.find((t) => t.number === 1).sentence, 'Monday report (Q4)', 'the newer words stand');
  tasks.setText(pj.id, 1, { sentence: 'Friday report (Q4)' }, { person: true, expectSentence: 'Monday report (Q4)' });
  assert.equal(projects.get(pj.id).tasks.find((t) => t.number === 1).sentence, 'Friday report (Q4)', 'control');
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
  // Task 63: the run form's shells are in the label, and the line ends with the command.
  assert.match(out, /\nFix the title \(in bash, zsh or PowerShell; in cmd\.exe, use double quotes in place of the single quotes\): kosmos task edit fleet 7 --title 'Friday report'(\n|$)/);
  const quoted = tasklist.showLines(row({ ...clash, repeatTitleFix: "Pete's Friday check" }), 7, 'fleet').lines.join('\n');
  assert.match(quoted, /\nFix the title: Pete's Friday check \(kosmos task edit fleet 7 --title <the new title, quoted for your shell>\)/, 'a title with a quote: the title, then the shape');
  const spaced = tasklist.showLines(row({ ...clash, repeatTitleFix: 'Friday  report' }), 7, 'fleet').lines.join('\n');
  assert.match(spaced, /--title 'Friday  report'/, 'round 1: a double space is printed as the edit would set it');
  const hostile = tasklist.showLines(row({ ...clash, repeatTitleFix: 'Friday \u001b[31m report' }), 7, 'fleet').lines.join('\n');
  assert.doesNotMatch(hostile, /\u001b/, 'a fix the board should never send, with an escape in it, is still scrubbed');
  const person = tasklist.showLines(row({ ...clash, repeatTitleFix: 'Friday report', addedVia: 'screen' }), 7, 'fleet').lines.join('\n');
  assert.match(person, /\nFix the title: Friday report \(ask the person: they wrote this title, and the button on the task's page changes it in one step\)/, 'round 3: the person\'s words');
  // After the rebase review: a webhook's title is outside text; no fix line hands it to an agent bare.
  const outside = tasklist.showLines(row({ ...clash, repeatTitleFix: 'Friday report', addedVia: 'webhook', addedBy: 'calendar' }), 7, 'fleet').lines.join('\n');
  assert.match(outside, /Check the day/, 'a webhook task: the clash is still shown');
  assert.doesNotMatch(outside, /Fix the title/, 'but no fix line for its outside words');
  const none = tasklist.showLines(row(clash), 7, 'fleet').lines.join('\n');
  assert.match(none, /Check the day/, 'control: the clash is shown');
  assert.doesNotMatch(none, /Fix the title/);
});
