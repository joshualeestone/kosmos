'use strict';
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

test('the sentence names the end hour, and is null outside', () => {
  const s = { timezone: 'UTC', quietHours: { from: 22, to: 7 } };
  assert.equal(q.sentSentence(at('2026-12-16T23:10:00Z'), s), 'It is your person\'s quiet hours until 7am their time, so their phone is not buzzed until then; they see it now only if they open Kosmos.');
  assert.equal(q.sentSentence(at('2026-12-16T12:00:00Z'), s), null);
});
