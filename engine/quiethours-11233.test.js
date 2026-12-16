'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#11233 slice 2: engine/quiethours.js. When quiet hours hold, when they end on the person's clock, and the
 * sentence an agent is told.
 *
 *   node --test engine/quiethours-11233.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const q = require('./quiethours');

const at = (iso) => Date.parse(iso);

test('a setting is null or two different whole hours', () => {
  assert.equal(q.validSetting(null), true);
  assert.equal(q.validSetting({ from: 22, to: 7 }), true);
  for (const bad of [undefined, {}, { from: 7, to: 7 }, { from: -1, to: 7 }, { from: 22, to: 24 }, { from: 1.5, to: 3 }, { from: '1', to: 3 }, [1, 3]]) {
    assert.equal(q.validSetting(bad), false, JSON.stringify(bad));
  }
  assert.equal(q.settingFrom({ quietHours: { from: 7, to: 7 } }), null, 'a bad stored one reads as off');
});

test('over midnight: inside late and early, outside in the day', () => {
  const s = { timezone: 'UTC', quietHours: { from: 22, to: 7 } };
  assert.equal(q.quietNow(at('2026-12-16T23:30:00Z'), s), true);
  assert.equal(q.quietNow(at('2026-12-16T06:59:00Z'), s), true);
  assert.equal(q.quietNow(at('2026-12-16T07:00:00Z'), s), false, 'the end hour is outside');
  assert.equal(q.quietNow(at('2026-12-16T12:00:00Z'), s), false);
  assert.equal(q.quietNow(at('2026-12-16T22:00:00Z'), s), true, 'the start hour is inside');
  assert.equal(q.quietNow(at('2026-12-16T23:30:00Z'), { timezone: 'UTC' }), false, 'CONTROL: off, never quiet');
});

test('the end is when the end hour begins on the person\'s clock, a half-hour zone included', () => {
  const s = { timezone: 'UTC', quietHours: { from: 22, to: 7 } };
  assert.equal(q.endsAt(at('2026-12-16T23:10:00Z'), s), at('2026-12-17T07:00:00Z'));
  assert.equal(q.endsAt(at('2026-12-16T12:00:00Z'), s), null, 'outside, no end');
  const k = { timezone: 'Asia/Kolkata', quietHours: { from: 22, to: 7 } };   // UTC+5:30
  assert.equal(q.endsAt(at('2026-12-16T20:00:00Z'), k), at('2026-12-17T01:30:00Z'), '7am in Kolkata is 01:30 UTC');
});

test('the sentence names the end hour, and is null when quiet hours are off or do not hold', () => {
  assert.equal(q.heldSentence({ timezone: 'UTC', quietHours: { from: 22, to: 7 } }, at('2026-12-16T23:10:00Z')), 'It is your person\'s quiet hours until 7am their time, so their phone is not buzzed for it now. When quiet hours end, one notification can go, for the newest answer they have not answered, or seen on a Mac.');
  assert.equal(q.heldSentence({ timezone: 'UTC', quietHours: { from: 13, to: 12 } }, at('2026-12-16T14:00:00Z')), 'It is your person\'s quiet hours until 12pm their time, so their phone is not buzzed for it now. When quiet hours end, one notification can go, for the newest answer they have not answered, or seen on a Mac.');
  assert.equal(q.heldSentence({ timezone: 'UTC' }, at('2026-12-16T23:10:00Z')), null);
  assert.equal(q.heldSentence({ timezone: 'UTC', quietHours: { from: 22, to: 7 } }, at('2026-12-16T12:00:00Z')), null, 'outside them, no sentence');
  // 2027-03-14: Chicago skips 2am, so quiet hours 1am to 2am end at 3am CDT, and the sentence says so.
  assert.match(q.heldSentence({ timezone: 'America/Chicago', quietHours: { from: 1, to: 2 } }, at('2027-03-14T07:30:00Z')), /until 3am their time/);
  assert.match(q.heldSentence({ timezone: 'America/Chicago', quietHours: { from: 1, to: 2 } }, at('2027-03-07T07:30:00Z')), /until 2am their time/, 'CONTROL: the week before');
});

test('a clock change: an end hour that does not exist that night ends at the first hour after it, not a day later', () => {
  const c = { timezone: 'America/Chicago', quietHours: { from: 22, to: 2 } };
  // 2027-03-14: Chicago's clocks go from 1:59 CST to 3:00 CDT, so 2am never happens.
  assert.equal(q.endsAt(at('2027-03-14T07:30:00Z'), c), at('2027-03-14T08:00:00Z'), '1:30 CST ends at 3:00 CDT');
  assert.equal(q.quietNow(at('2027-03-14T08:00:00Z'), c), false, 'and that moment is outside them');
  // CONTROL, the night before: 2am exists and is the end.
  assert.equal(q.endsAt(at('2027-03-13T07:30:00Z'), c), at('2027-03-13T08:00:00Z'), '1:30 CST ends at 2:00 CST');
});

test('slice 3: the --status line names the end on the person\'s clock, and is null outside quiet hours or when off', () => {
  const got = q.quietStatus({ timezone: 'UTC', quietHours: { from: 22, to: 7 } }, at('2026-12-16T23:10:00Z'));
  assert.equal(got.until, at('2026-12-17T07:00:00Z'));
  assert.equal(got.text,
    'It is your person\'s quiet hours until 7am their time: a reply sent now reaches their conversation at once, but does not buzz their phone while quiet hours last. Only answers wait: a notice that you need them is not held for quiet hours. When quiet hours end, one notification can go, for the newest answer they have not answered, or seen on a Mac.');
  assert.equal(q.quietStatus({ timezone: 'UTC', quietHours: { from: 22, to: 7 } }, at('2026-12-16T12:00:00Z')), null, 'CONTROL: outside the hours');
  assert.equal(q.quietStatus({ timezone: 'UTC', quietHours: null }, at('2026-12-16T23:10:00Z')), null, 'CONTROL: off');
});

test('slice 3: a clock-change night: quietStatus names 3am and its until is that instant, like the send-time sentence', () => {
  const c = { timezone: 'America/Chicago', quietHours: { from: 1, to: 2 } };
  const got = q.quietStatus(c, at('2027-03-14T07:30:00Z'));
  assert.equal(got.until, at('2027-03-14T08:00:00Z'));
  assert.match(got.text, /until 3am their time/);
  assert.match(q.quietStatus(c, at('2027-03-07T07:30:00Z')).text, /until 2am their time/, 'CONTROL: the week before, 2am');
});
