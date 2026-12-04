'use strict';
/* kosmos#9829 item 2: kosmos away's sentence when it has no window says which of three things is true.
   node --test engine/awaydigest-9829.test.js */
require('../test-support/tmpscope');
const test = require('node:test');
const assert = require('node:assert/strict');
const away = require('./awaydigest');

const now = Date.parse('2026-12-03T21:00:00Z');
const M = 60000;

test('kosmos#9829: no report at all, reports with no session start, and reports only from this session read differently', () => {
  assert.equal(away.noWindowText([]), 'Kosmos has no earlier report from you, so it cannot tell when you were last running.');
  assert.equal(away.noWindowText(null), 'Kosmos has no earlier report from you, so it cannot tell when you were last running.');
  assert.match(away.noWindowText([{ state: 'working', at: now - 5 * M, by: 'agent' }]), /^Kosmos has reports from you, but none that marks when this session began/);
  const mine = [{ state: 'started', at: now - 30 * M, by: 'agent' }, { state: 'working', at: now - 5 * M, by: 'agent' }];
  assert.equal(away.windowFrom(mine, { startup: false, nowMs: now }), null, 'CONTROL: this is the no-window case');
  assert.equal(away.noWindowText(mine), 'Kosmos has no report from you from before this session began (2026-12-03T20:30:00Z), so it cannot tell when you were last running. kosmos report show shows your latest one.');
});

test('kosmos#9829 review 4: at startup with reports it says only that it cannot tell; a start past Date\'s range does not throw', () => {
  const later = [{ state: 'started', at: now + 30 * M }];
  assert.equal(away.noWindowText(later, { startup: true }), 'Kosmos cannot tell when you were last running.');
  assert.equal(away.noWindowText([], { startup: true }), 'Kosmos has no earlier report from you, so it cannot tell when you were last running.', 'CONTROL: no report is still said as before');
  assert.match(away.noWindowText(later), /before this session began/, 'CONTROL: by hand the session-start sentence stands');
  assert.match(away.noWindowText([{ state: 'started', at: 9e15 }]), /^Kosmos has reports from you, but none that marks/);
});

test('kosmos#9829: a person\'s clear is not the agent being heard from', () => {
  /* Review 3: an earlier test here named the newest of two starts, but two starts in order always give windowFrom a window, so
     noWindowText is never asked about them; it pinned a sentence no caller can produce, and is gone. */
  const two = [{ state: 'started', at: now - 90 * M }, { state: 'started', at: now - 30 * M }, { state: 'working', at: now - 5 * M }];
  assert.notEqual(away.windowFrom(two, { startup: false, nowMs: now }), null, 'two starts have a window, so this sentence is never asked for');
  assert.equal(away.noWindowText([{ state: 'idle', at: now - M, by: 'operator' }]), 'Kosmos has no earlier report from you, so it cannot tell when you were last running.', 'a clear by the person counted as a report from the agent');
});
