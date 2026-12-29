'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#10696 part 1: the task page's missed line, from the page's real function (tskRepeatMissed). When the board
   found a holder's room post inside the missed run's window, the line asks "Was that the run?" and names the agent as
   the board does; without one it says the run was missed, as before. */
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');
const page = require('./test-support/page');

const SCRIPT = page.scriptOf(fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8'));
const { tskRepeatMissed } = new Function('tskAgentName',
  page.liftAll(SCRIPT, ['tskRepeatMissed']) + '\nreturn { tskRepeatMissed };')((s) => (s === 'rex' ? 'Rex' : s));

const missed = { repeatMissed: 1, repeatMissedWords: 'today at 9:30am' };
const post = { repeatRunPost: 'm42', repeatRunPostFrom: 'rex', repeatRunPostWhen: 'today at 9:40am' };

test('#10696: a post in the window turns "Missed" into a question, naming the agent and the file', () => {
  assert.equal(tskRepeatMissed({ ...missed, ...post }), 'No run is recorded for the one due today at 9:30am; Rex posted m42 in the room today at 9:40am. Was that the run?');
  assert.equal(tskRepeatMissed({ ...missed, ...post, repeatRunPostFile: 'feed.md', repeatMissed: 3 }),
    'No run is recorded for 3 runs, the latest due today at 9:30am; Rex posted m42 with the file feed.md in the room today at 9:40am. Was that the run?');
});

test('#10696: controls: no post says missed as before; a post with no missed run says nothing', () => {
  assert.equal(tskRepeatMissed(missed), 'Missed the run due today at 9:30am.');
  assert.equal(tskRepeatMissed({ ...post }), '', 'no missed run, no line');
});

/* kosmos#10696 part 2: the repeat line carries the board's title-day words, right after the rule. */
const { tskRepeatSentence } = new Function('tskAgentName',
  page.liftAll(SCRIPT, ['agoWords', 'tskRepeatMissed', 'tskToldSentence', 'tskRepeatSentence']) + '\nreturn { tskRepeatSentence };')((s) => s);

test('#10696 part 2: the repeat line says the title-day words; control: without them it does not', () => {
  const t = { repeatWords: 'every Friday at 9am' };
  assert.equal(tskRepeatSentence({ ...t, repeatTitleClash: 'The title says Monday, but it repeats on Fridays.' }, Date.now()),
    'Repeats every Friday at 9am. The title says Monday, but it repeats on Fridays. No run reported yet.');
  assert.doesNotMatch(tskRepeatSentence(t, Date.now()), /title says/);
});

/* kosmos#10972 (review 6): the task page moves the clash above its fix button (withoutClash); every other caller,
   the Tasks list row among them, calls with no option and keeps it. Read from the page's own calls. */
test('#10972: withoutClash leaves the clash out; the default and the Tasks list row keep it', () => {
  const t = { repeatWords: 'every Friday at 9am', repeatTitleClash: 'The title says Monday, but it repeats on Fridays.' };
  assert.doesNotMatch(tskRepeatSentence(t, Date.now(), { withoutClash: true }), /title says/);
  assert.match(tskRepeatSentence(t, Date.now()), /The title says Monday/, 'control: the default keeps it');
  // Every call the page makes with the current time: the task page's with the option, the list row's without.
  const calls = [...SCRIPT.matchAll(/tskRepeatSentence\(t, Date\.now\(\)(, \{[^}]*\})?\)/g)].map((m) => m[0]);
  assert.equal(calls.filter((c) => /withoutClash/.test(c)).length, 1, 'only the task page leaves the clash out: ' + JSON.stringify(calls));
  assert.ok(calls.filter((c) => !/withoutClash/.test(c)).length >= 1, 'the list row calls with no option: ' + JSON.stringify(calls));
});

test('#10696 review 2: a run missed while Kosmos was down, with a post, never adds "the run did not happen"; control: without a post it does', () => {
  const t = { repeatWords: 'every day at 9:30am', repeatMissed: 1, repeatMissedWords: 'today at 9:30am', repeatMissedDown: true, state: 'decision', whoNames: ['rex'] };   // kosmos#11974: a task someone is on (nobody on it says only that no run was reported)
  assert.match(tskRepeatSentence(t, Date.now()), /so the run did not happen/, 'control');
  assert.doesNotMatch(tskRepeatSentence({ ...t, repeatRunPost: 'm42', repeatRunPostFrom: 'rex', repeatRunPostWhen: 'today at 9:40am' }, Date.now()), /did not happen/);
});
