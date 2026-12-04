'use strict';
require('../test-support/tmpscope');

/* kosmos#9810 piece 4: the idle nudge names `kosmos task hold <p> <n> --for-you --because '...'` for a task waiting on
   the person, so the agent parks it on them (it shows in what is waiting on them, and this nudge then skips it) rather
   than writing "waiting on Josh" into a report nothing follows. Only with an id the CLIs take, as the other hints. */
const test = require('node:test');
const assert = require('node:assert/strict');
const nudge = require('./agentnudge');

test('the idle nudge names --for-you with the task\'s own project and number', () => {
  const text = nudge.nudgeText({ n: 12, projectId: 'fleetbuilders', project: 'Fleet Builders', sentence: 'ship the thing' });
  assert.ok(text.includes("; when this task cannot go on until they decide or do something only they can, or until someone outside Kosmos answers (no room or message reaches that someone), park it on them: kosmos task hold fleetbuilders 12 --for-you --because '<what you need from them>'"), text);
  assert.ok(text.indexOf('--for-you') > text.indexOf('kosmos report needs_you'), 'it follows the person clause it belongs to');
  assert.doesNotMatch(text, /\n/, 'one line');
});

test('CONTROL: no usable project id, no command naming another project', () => {
  assert.doesNotMatch(nudge.nudgeText({ n: 12, project: 'Fleet Builders', sentence: 'x' }), /--for-you/);
  assert.doesNotMatch(nudge.nudgeText({ n: 12, projectId: '...', project: 'P', sentence: 'x' }), /--for-you/);
});
