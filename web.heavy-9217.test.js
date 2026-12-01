'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#9217, reworked by kosmos#9543: who is running a long job on this computer. paintHeavyJobs used to fill a box
   over every page (#9217); Josh's screenshot showed it covering the message being read, so it is now one quiet line,
   #set-heavy, in Settings' "Keeping agents running" box, and nothing about heavy jobs is drawn over a page. These arms
   drive the REAL function lifted from web/index.html against test-support/fake-dom, not a copy. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const nodePath = require('node:path');

const page = require('./test-support/page');
const { makeDom } = require('./test-support/fake-dom');
const HTML = fs.readFileSync(nodePath.join(__dirname, 'web', 'index.html'), 'utf8');
const SCRIPT = page.scriptOf(HTML);
const BODY = page.liftAll(SCRIPT, ['paintHeavyJobs']);

function board() {
  const t = makeDom();
  const line = t.add('set-heavy');
  line.hidden = true;
  // eslint-disable-next-line no-new-func
  const paint = new Function('document', 'jobs', 'now', BODY + '\npaintHeavyJobs(jobs, now);');
  // "today" is pinned to the day the fixtures use, so a run on another day prints the same.
  return { line, paint: (jobs, now = new Date(2026, 10, 27, 23, 0).getTime()) => paint(t.document, jobs, now) };
}

// Local wall-clock times, so the HH:MM the page prints is known whatever zone the runner is in.
const at = (h, m) => new Date(2026, 10, 27, h, m).getTime();

test('nothing running (an empty list, null, absent, or not a list) leaves the line empty and hidden', () => {
  for (const v of [[], null, undefined, 'x', { label: 'a' }]) {
    const b = board();
    b.paint(v);
    assert.equal(b.line.textContent, '', 'painted something for ' + JSON.stringify(v));
    assert.equal(b.line.hidden, true, 'the line showed for ' + JSON.stringify(v));
  }
});

test('one job: who and since when, in a person\'s words; the agent\'s own label is not shown', () => {
  const b = board();
  b.paint([{ agent: 'angel', name: 'Angel', label: 'angel #7420 rebuild-land sim, 2 arms x3', since: at(9, 5) }]);
  assert.equal(b.line.textContent, 'Angel is running a long job on this computer, since 09:05.');
  assert.equal(b.line.hidden, false);
  assert.ok(!/#\d|7420|sim/.test(b.line.textContent), 'the agent\'s shorthand (a card number) reached the person');
  assert.ok(!/this Mac/.test(b.line.textContent), 'the copy says "this Mac"; it must say "this computer"');
});

test('two agents: one sentence naming both, in the order the server gave', () => {
  const b = board();
  b.paint([
    { agent: 'angel', name: 'Angel', label: 'cargo test', since: at(9, 5) },
    { agent: 'mona', name: 'Mona Lisa', label: 'full suite', since: at(14, 30) },
  ]);
  assert.equal(b.line.textContent, 'Long jobs are running on this computer: Angel since 09:05, Mona Lisa since 14:30.');
});

test('one agent with two jobs is named once, with its earliest time', () => {
  const b = board();
  b.paint([
    { agent: 'angel', name: 'Angel', label: 'b', since: at(10, 0) },
    { agent: 'angel', name: 'Angel', label: 'a', since: at(9, 5) },
  ]);
  assert.equal(b.line.textContent, 'Angel is running long jobs on this computer, since 09:05.');
});

test('jobs are grouped by the agent\'s id: two agents sharing a display name stay two; one agent with and without a name is one', () => {
  const b = board();
  b.paint([{ agent: 'a1', name: 'Sam', label: 'x', since: at(9, 5) }, { agent: 'a2', name: 'Sam', label: 'y', since: at(9, 6) }]);
  assert.equal(b.line.textContent, 'Long jobs are running on this computer: Sam since 09:05, Sam since 09:06.');
  const c = board();
  c.paint([{ agent: 'a1', name: 'Sam', label: 'x', since: at(9, 5) }, { agent: 'a1', label: 'y', since: at(9, 6) }]);
  assert.equal(c.line.textContent, 'Sam is running long jobs on this computer, since 09:05.');
  const e = board();
  e.paint([{ agent: 'a1', label: 'x', since: at(9, 5) }, { agent: 'a1', name: 'Sam', label: 'y', since: at(9, 6) }]);
  assert.equal(e.line.textContent, 'Sam is running long jobs on this computer, since 09:05.', 'the id showed though a later record named the agent');
});

test('the agent is named by the display name the server adds, and by its session name when there is none', () => {
  const b = board();
  b.paint([{ agent: 'ada-discord', name: 'Ada', label: 'suite', since: at(9, 5) }, { agent: 'bo-discord', label: 'build', since: at(9, 6) }]);
  assert.equal(b.line.textContent, 'Long jobs are running on this computer: Ada since 09:05, bo-discord since 09:06.');
});

test('a name with markup in it stays text', () => {
  const b = board();
  b.paint([{ agent: 'x', name: '<b>x</b><img src=y>', label: 'l', since: at(9, 5) }]);
  assert.match(b.line.textContent, /^<b>x<\/b><img src=y> is running/);
  assert.equal(b.line.children.length, 0, 'the line grew elements, so the name became markup');
});

test('a record missing its agent or time is skipped, and the rest still show; a missing label does not hide a job', () => {
  const b = board();
  b.paint([
    { agent: 'angel', label: 'cargo test' },
    { label: 'no agent', since: at(9, 5) },
    { agent: '', label: 'empty agent', since: at(9, 5) },
    null,
    { agent: 'mona', name: 'Mona Lisa', label: 'full suite', since: at(14, 30) },
  ]);
  assert.equal(b.line.textContent, 'Mona Lisa is running a long job on this computer, since 14:30.');
  const d = board();
  d.paint([{ agent: 'kitty', name: 'Kitty', label: 7, since: at(9, 5) }, { agent: 'pete', since: at(9, 6) }]);
  assert.equal(d.line.textContent, 'Long jobs are running on this computer: Kitty since 09:05, pete since 09:06.', 'a job with no usable label was hidden');
  const c = board();
  c.paint([{ agent: 'angel', label: 'x', since: NaN }]);
  assert.equal(c.line.textContent, '', 'a NaN time painted a line');
});

test('the same jobs again do not repaint; a change does; a job that ends hides the line', () => {
  const b = board();
  const jobs = [{ agent: 'angel', name: 'Angel', label: 'cargo test', since: at(9, 5) }];
  b.paint(jobs);
  b.line.textContent = 'MARK';
  b.paint(jobs.map((j) => ({ ...j })));
  assert.equal(b.line.textContent, 'MARK', 'an unchanged list repainted the line on every poll');
  b.paint([{ agent: 'angel', name: 'Angel', label: 'cargo test', since: at(9, 6) }]);
  assert.match(b.line.textContent, /since 09:06/, 'a changed time kept the old line');
  b.paint([]);
  assert.equal(b.line.textContent, '');
  assert.equal(b.line.hidden, true, 'a finished job left its line standing');
});

test('a job not started today says its day (Baron, 0.8.29 review); today\'s does not', () => {
  const b = board();
  b.paint([{ agent: 'renet', label: 'overnight', since: new Date(2026, 10, 26, 22, 30).getTime() }]);
  const day = new Date(2026, 10, 26).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  assert.equal(b.line.textContent, 'renet is running a long job on this computer, since ' + day + ' 22:30.');
  const c = board();
  c.paint([{ agent: 'renet', label: 'today', since: at(1, 0) }]);
  assert.match(c.line.textContent, /since 01:00\.$/);
});

test('kosmos#9543: the page wires it as a Settings line and draws nothing about heavy jobs over a page', () => {
  // The line sits in the "Keeping agents running" box, after the computer's own checks, and starts hidden.
  const box = HTML.slice(HTML.indexOf('<h3 class="dlab">Keeping agents running</h3>'));
  const end = box.indexOf('</section>');
  assert.ok(end > 0 && /<p class="dhint" id="set-heavy" hidden[^>]*><\/p>/.test(box.slice(0, end)), 'the line is not in the Keeping agents running box');
  // CONTROL against the old surface coming back: no top-of-page slot, no toast class, no toast copy.
  assert.ok(!/id="heavy-slot"/.test(HTML), 'the floating #heavy-slot is back');
  assert.ok(!/\.utoast\.heavy\b/.test(HTML), 'the floating toast style for heavy jobs is back');
  assert.ok(!/utoast heavy/.test(SCRIPT), 'a script draws the heavy toast again');
  assert.ok(!/A heavy job is running on this computer/.test(SCRIPT), 'the old toast sentence is back');
  const tick = page.lift(SCRIPT, 'tick');
  assert.match(tick, /paintHeavyJobs\(data\.heavyJobs\)/);
});
