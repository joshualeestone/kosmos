'use strict';
// kosmos#11608: clock changes, pinned to one zone that has them. Set before anything reads the zone.
process.env.TZ = 'America/Chicago';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-reminders-dst-11608-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');

const test = require('node:test');
const assert = require('node:assert/strict');
const rem = require('./reminders');
test.after(() => { fs.rmSync(SANDBOX, { recursive: true, force: true }); });

// Node applies a TZ set at runtime on macOS and Linux; nothing here proves it on Windows, so there the file skips
// when the zone did not take, rather than failing for a reason that is not the code's.
const PINNED = new Date('2027-01-15T12:00:00Z').getTimezoneOffset() === 360 && new Date('2027-07-15T12:00:00Z').getTimezoneOffset() === 300;
const SKIP = process.platform === 'win32' && !PINNED ? 'TZ set at runtime did not take on this Windows Node' : false;
const MAR = Date.parse('2027-03-01T12:00:00Z');
const OCT = Date.parse('2026-10-20T12:00:00Z');

test('#11608: the zone is the one this file pinned (CONTROL: the other tests mean nothing without it)', { skip: SKIP }, () => {
  assert.equal(new Date('2027-01-15T12:00:00Z').getTimezoneOffset(), 360);
  assert.equal(new Date('2027-07-15T12:00:00Z').getTimezoneOffset(), 300);
});

test('#11608: a time the clock skips (2:30 the night it goes forward) is refused in words, not moved', { skip: SKIP }, () => {
  const d = rem.dueOf({ at: '2027-03-14T02:30' }, MAR);
  assert.equal(d.ok, false);
  assert.match(d.because, /clock skips it/);
  // Control: the hour after it is a real time, in the summer offset.
  const after = rem.dueOf({ at: '2027-03-14T03:30' }, MAR);
  assert.equal(after.ok, true);
  assert.equal(after.at, '2027-03-14T08:30:00.000Z');
  assert.match(after.zoneAssumed, /UTC-05:00$/);
});

test('#11608: a time the clock passes twice (1:30 the night it goes back) is the first, and the reply names that offset', { skip: SKIP }, () => {
  const d = rem.dueOf({ at: '2026-11-01T01:30' }, OCT);
  assert.equal(d.ok, true);
  assert.equal(d.at, '2026-11-01T06:30:00.000Z');
  assert.match(d.zoneAssumed, /UTC-05:00$/);
  // Control: after the change the offset named is the winter one.
  assert.match(rem.dueOf({ at: '2026-11-01T03:30' }, OCT).zoneAssumed, /UTC-06:00$/);
});
