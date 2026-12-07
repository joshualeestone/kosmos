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

/* The other side of the same finding: a script that forwards an outside chat writes on the person's side of the
   conversation, so the day read as the person writing many times and being ignored. */
const FWD = '  "From them" counts each message that arrived here in their name. Unless a script marks a message it forwards from another channel as automatic, Kosmos cannot tell it from one they typed, so it counts as theirs.';
const talk = (readThread, replyChannel) => day.digest({ name: 'Dana', date: DATE, ...quiet, readLog: () => ({ ok: true, rows: [] }), readThread, replyChannel: replyChannel || (() => null) });
const them = (h) => ({ text: 'x', at: at(h, 0) });
const me = (h) => ({ from: 'Dana', text: 'y', at: at(h, 0) });

test('#10225: messages only from them, none answered here: the count says a forwarded message counts as theirs', () => {
  const out = talk(() => [them(9), them(10)]);
  const count = out.findIndex((l) => l.includes('2 from them, 0 from you'));
  assert.ok(count >= 0, 'CONTROL: the count line is there:\n' + out.join('\n'));
  assert.equal(out.filter((l) => l === FWD).length, 1, out.join('\n'));
  assert.ok(out.indexOf(FWD) > count && out.indexOf(FWD) < out.findIndex((l) => l.includes('them: x')), 'between the count and the messages');
});

test('#10225: an agent that answers elsewhere sees it too, even when it also wrote here', () => {
  const out = talk(() => [them(9), me(10)], () => 'a chat app');
  assert.ok(out.some((l) => l.includes('You told Kosmos you answer your person on a chat app')), 'CONTROL: the reply channel was read:\n' + out.join('\n'));
  assert.ok(out.includes(FWD), out.join('\n'));
});

test('#10225: not said when the agent answered here and names no other channel, nor when they wrote nothing', () => {
  assert.ok(!talk(() => [them(9), me(10)]).includes(FWD), 'answered here');
  assert.ok(!talk(() => []).includes(FWD), 'an empty day');
  assert.ok(!talk(() => [me(10)], () => 'a chat app').includes(FWD), 'only the agent wrote');
  // A line the script marked (#8864) is not counted at all, so with nothing else there is nothing to explain.
  assert.ok(!talk(() => [{ ...them(9), automatic: true }]).includes(FWD), 'a marked line');
  assert.ok(!/[\u2013\u2014]/.test(FWD), 'no en or em dash');
});

test('#10225: it sits after the reply-channel line and before the messages, on a day longer than the list shows', () => {
  const many = []; for (let i = 0; i < day.MAX_MESSAGES + 5; i++) many.push({ text: 'x', at: new Date(2026, 10, 3, 9, 0, i).toISOString() });
  const out = talk(() => many, () => 'a chat app');
  const told = out.findIndex((l) => l.includes('You told Kosmos you answer your person on'));
  const last = out.findIndex((l) => l.startsWith('  (the last '));
  assert.ok(told >= 0 && last >= 0, 'CONTROL: both neighbours are there:\n' + out.slice(0, 8).join('\n'));
  assert.equal(out.indexOf(FWD), told + 1);
  assert.equal(last, told + 2, 'counted over the whole day, said before the shortened list');
});
