'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#11608: `kosmos remind` takes a date and time with no zone in this computer's zone, as task wake --at does,
 * and says which zone it used. A time with its zone reads as before and names none.
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-reminders-11608-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');

const test = require('node:test');
const assert = require('node:assert/strict');
const rem = require('./reminders');

const T0 = Date.parse('2026-12-13T20:00:00Z');
const fleet = require('../test-support/fleet');
test.after(() => { try { fleet.restore(); } catch { /* best effort */ } fs.rmSync(SANDBOX, { recursive: true, force: true }); });
test.beforeEach(() => { fs.rmSync(rem.fileFor(), { force: true }); });

test('#11608: a date and time with no zone is read in this computer\'s zone, with a T or a space', () => {
  const want = new Date(2026, 11, 14, 15, 0, 0, 0).getTime();
  for (const s of ['2026-12-14T15:00', '2026-12-14 15:00']) {
    const d = rem.dueOf({ at: s }, T0);
    assert.equal(d.ok, true, s);
    assert.equal(d.at, new Date(want).toISOString(), s);
    assert.equal(d.zoneAssumed, rem.zoneOf(want), s);
  }
});

test('#11608: a time with its zone, and in 20m, read as before and name no zone (the control)', () => {
  assert.deepEqual(rem.dueOf({ at: '2026-12-13T21:30Z' }, T0), { ok: true, at: '2026-12-13T21:30:00.000Z' });
  assert.deepEqual(rem.dueOf({ at: '2026-12-13T15:00-06:00' }, T0), { ok: true, at: '2026-12-13T21:00:00.000Z' });
  assert.equal('zoneAssumed' in rem.dueOf({ in: '20m' }, T0), false);
});

test('#11608: a zoneless rolled date, past time or one past 30 days is refused; a date alone still is', () => {
  assert.match(rem.dueOf({ at: '2026-02-30T10:00' }, T0).because, /not a real date/);
  assert.match(rem.dueOf({ at: '2026-12-14T24:00' }, T0).because, /not a real date/);
  assert.match(rem.dueOf({ at: '2026-12-01T10:00' }, T0).because, /already passed/);
  assert.match(rem.dueOf({ at: '2027-02-01T10:00' }, T0).because, /30 days/);
  assert.match(rem.dueOf({ at: '2026-12-14' }, T0).because, /date and a time of day/);
  for (const bad of ['2026-12-14T15', '2026-12-14T15:00:00', '2026-12-14  15:00', '2026-12-14T5:00', '2026-12-14t15:00', '2026-12-14T15:60']) assert.equal(rem.dueOf({ at: bad }, T0).ok, false, bad);
});

test('#11608: add carries zoneAssumed for a zoneless time and not for a zoned one', () => {
  const a = rem.add('leo', { when: { at: '2026-12-14T15:00' }, text: 'local' }, T0);
  assert.equal(a.ok, true);
  assert.equal(a.zoneAssumed, rem.zoneOf(new Date(2026, 11, 14, 15, 0).getTime()));
  const b = rem.add('leo', { when: { at: '2026-12-14T15:00Z' }, text: 'zoned' }, T0);
  assert.equal(b.ok, true);
  assert.equal('zoneAssumed' in b, false);
});

test('#11608: zoneOf names the offset at that moment, signed, and the zone when known', () => {
  const z = rem.zoneOf(T0);
  assert.match(z, /UTC[+-]\d{2}:\d{2}$/);
  const name = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (name) assert.ok(z.startsWith(name + ', UTC'), z);
  const off = -new Date(T0).getTimezoneOffset();
  const sign = off < 0 ? '-' : '+';
  assert.ok(z.endsWith('UTC' + sign + String(Math.floor(Math.abs(off) / 60)).padStart(2, '0') + ':' + String(Math.abs(off) % 60).padStart(2, '0')), z);
});
