'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/* kosmos#10225: `kosmos feedback day` counts only room posts and messages that went through Kosmos. An agent that talked
   on another channel (a terminal message script, its person's outside chat) read 0 and the day looked quiet. The day
   view now says, under the counts, that only Kosmos traffic is counted and how to note the rest. Readers are injected. */

const test = require('node:test');
const assert = require('node:assert/strict');
const day = require('./feedbackday');

const DATE = '2026-11-03';
const at = (h, m) => new Date(2026, 10, 3, h, m).toISOString();
const quiet = { readNotesFile: () => '', readThread: () => [], listTaskFiles: () => [], readTask: () => [], isGuide: () => false, replyChannel: () => null };
const run = (readLog) => day.digest({ name: 'Dana', date: DATE, ...quiet, readLog });
const LINE = '  ' + day.OUTSIDE_CHANNELS;

test('#10225: a day with no Kosmos messages says the 0 covers only Kosmos, right under it', () => {
  const out = run(() => ({ ok: true, rows: [] }));
  const zero = out.indexOf('Rooms and other agents today: no room posts and no messages with other agents.');
  assert.ok(zero >= 0, 'CONTROL: the zero line is there:\n' + out.join('\n'));
  assert.equal(out[zero + 1], LINE, out.join('\n'));
});

test('#10225: a day with Kosmos messages says it too, under the counts', () => {
  const rows = [{ kind: 'message', id: 'k1', from: 'Dana', to: 'Zed', text: 'x', at: at(10, 0) }];
  const out = run(() => ({ ok: true, rows }));
  const msgs = out.indexOf('  Messages with other agents: 1 sent, 0 received');
  assert.ok(msgs >= 0, 'CONTROL: the message was counted:\n' + out.join('\n'));
  assert.equal(out[msgs + 1], LINE, out.join('\n'));
});

test('#10225: when the log cannot be read the line is not added (that line already says Kosmos could not read it)', () => {
  const out = run(() => { throw new Error('no log'); });
  assert.ok(out.some((l) => l.includes('Kosmos could not read them on this computer')), 'CONTROL: the unreadable branch ran:\n' + out.join('\n'));
  assert.ok(!out.includes(LINE), out.join('\n'));
});

test('#10225: the line says what is not counted and names the command that records it', () => {
  assert.match(day.OUTSIDE_CHANNELS, /only what went through Kosmos/);
  assert.match(day.OUTSIDE_CHANNELS, /other agents on another channel/);
  assert.ok(day.OUTSIDE_CHANNELS.includes('kosmos feedback day note'), day.OUTSIDE_CHANNELS);
  // An answer to the person on another channel is #8141's kosmos reply-channel, not a note: this line must not claim it.
  assert.ok(!/person/.test(day.OUTSIDE_CHANNELS), day.OUTSIDE_CHANNELS);
  assert.ok(!/[\u2013\u2014]/.test(day.OUTSIDE_CHANNELS), 'no en or em dash');
});
