'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#11102 (Mona Lisa's review, via Splinter 2026-12-14): the store's subtitle said "each" team has its work
   already planned, but only the workflow teams do. marketSubline picks the line from the teams Discover shows, so it
   stays true with the "Only teams with a workflow included" filter on and with a catalogue that has no workflow team.
   The function is read out of the page and run here; the page's own copy before the first paint says "some". */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const PAGE = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
const src = PAGE.match(/\nfunction marketSubline\(teams, wfOnly\) \{[\s\S]*?\n\}\n/);
const marketSubline = src ? new Function(src[0] + '\nreturn marketSubline;')() : null;

test('#11102 the store subtitle says what is true of the teams shown: some, all (the filter), or none planned', () => {
  assert.ok(marketSubline, 'web/index.html has no marketSubline(teams, wfOnly)');
  const wf = { workflow: { steps: [] } }, plain = {};
  assert.equal(marketSubline([wf, plain, plain], false), 'Ready-made teams and agents, some with their work already planned.');
  // kosmos#11471: Discover shows single agents beside the teams, and a ready-made role carries no planned work.
  assert.equal(marketSubline([wf, wf], false), 'Ready-made teams and agents, some with their work already planned.');
  assert.equal(marketSubline([wf, wf], true), 'Ready-made teams and agents, with their work already planned.');
  assert.equal(marketSubline([plain, plain], false), 'Ready-made teams and agents.');
  assert.equal(marketSubline([], false), 'Ready-made teams and agents.');
  assert.equal(marketSubline([], true), 'Ready-made teams and agents.');
  assert.match(PAGE, /sub\.textContent = all\.length \|\| anyModule \? marketSubline\(teams, wfOnly\) : '';/, 'Discover paints the line from the shown teams');
  assert.doesNotMatch(PAGE, /Ready-made teams (of|and) agents, each\b/);
});
