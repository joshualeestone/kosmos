'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#10725 part 2: after the person accepts a repeating task's build (kosmos#10704) its commit stays. Until a later build
   sends its own, the Tasks row and `kosmos task show` say the commit is the accepted build's, not the next one's. A commit
   recorded after the accept (landedAt) reads as before, and so does a task never accepted (controls). From the page's real
   tskRow and engine/tasklist.js showLines. */
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');
const page = require('./test-support/page');

const SCRIPT = page.scriptOf(fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8'));
const row = (t) => new Function('TSK', 'LAST', 'esc', 'agoWords', 'tskKey', 'claimNotReported', 'tskAgentName', 'tskRepeatSentence', 'tskRepeatMissed', 'TSK_GROUPS',
  page.liftAll(SCRIPT, ['pjChainText', 'pjChainSpoken', 'tskChainOf', 'tskRow']) + '\nreturn tskRow;')({ sel: new Set(), by: 'status', fold: new Set() }, [],
  (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;'), () => 'just now', (x) => x.projectId + '#' + x.number, () => '', (s) => s, () => '', () => false, [])(t, { depth: 0, crumb: false, kids: 0 });
const SHA = '0123456789abcdef0123456789abcdef01234567';
const base = { number: 7, sentence: 'Fix the export', projectId: 'p1', projectName: 'Alpha', createdAt: new Date().toISOString(), state: 'assigned', who: 'ada' };
const ACC = '2026-12-10T10:00:00.000Z';
const acc = { ...base, repeat: { every: 'hour' }, landedCommit: SHA, landedOnRemote: true, buildAcceptedAt: ACC };

test('the Tasks row says the kept commit is the accepted build\'s; CONTROLS: never accepted, and a commit recorded after the accept', () => {
  assert.match(row({ ...acc, landedAt: '2026-12-10T09:00:00.000Z' }), /<div class="why tsk-landed">The accepted build was saved as change 0123456<\/div>/);
  assert.match(row({ ...acc }), /The accepted build was saved as change 0123456/, 'a commit with no readable time is the accepted build\'s');
  assert.match(row({ ...acc, landedAt: ACC }), /The accepted build was saved as change/, 'recorded at the very time of the accept');
  const later = row({ ...acc, landedAt: '2026-12-10T11:00:00.000Z' });
  assert.match(later, /<div class="why tsk-landed">Saved as change 0123456<\/div>/, 'CONTROL: the next build\'s own commit reads as before');
  const never = row({ ...base, landedCommit: SHA, landedOnRemote: true, landedAt: '2026-12-10T09:00:00.000Z' });
  assert.match(never, /<div class="why tsk-landed">Saved as change 0123456<\/div>/, 'CONTROL: never accepted reads as before');
  assert.match(row({ ...acc, buildAcceptedAt: 'soon' }), /<div class="why tsk-landed">Saved as change 0123456<\/div>/, 'an accept with no readable time is not one');
});

test('the closed, only-on-this-computer row says it too, and its advice is unchanged', () => {
  const r = row({ ...acc, state: 'closed', landedOnRemote: false, landedAt: '2026-12-10T09:00:00.000Z' });
  assert.match(r, /<div class="why tsk-landed tsk-landed-local">The accepted build was saved as change 0123456, but only on this computer\. Ask the agent that did it to save it online\.<\/div>/);
});

test('kosmos task show names the kept commit as the accepted build\'s; CONTROL: a later commit, and never accepted, read as before', () => {
  const { showLines } = require('./engine/tasklist');
  const commitOf = (extra) => showLines({ tasks: [{ number: 7, sentence: 'Sync it', repeat: { every: 'hour' }, landedCommit: SHA, landedOnRemote: true, ...extra }] }, 7, 'p1')
    .lines.find((l) => /Commit/.test(l)) || '';
  assert.match(commitOf({ buildAcceptedAt: ACC, landedAt: '2026-12-10T09:00:00.000Z' }), /; the build the person accepted$/);
  assert.doesNotMatch(commitOf({ buildAcceptedAt: ACC, landedAt: '2026-12-10T11:00:00.000Z' }), /accepted/, 'CONTROL: the next build\'s commit');
  const never = commitOf({ landedAt: '2026-12-10T09:00:00.000Z' });
  assert.match(never, new RegExp(SHA), 'premise: the commit line is printed');
  assert.doesNotMatch(never, /accepted/, 'CONTROL: never accepted');
});
