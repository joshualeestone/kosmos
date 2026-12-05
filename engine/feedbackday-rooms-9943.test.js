'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/* kosmos#9943: `kosmos feedback day` shows an agent's room posts and its messages with other agents (engine/feedbackday.js
   roomActivity), as counts with no text and no other agent's name. Readers are injected: no live store is read. */

const test = require('node:test');
const assert = require('node:assert/strict');
const day = require('./feedbackday');

const DATE = '2026-11-03';
const at = (h, m, d = 3) => new Date(2026, 10, d, h, m).toISOString();
const quiet = { readNotesFile: () => '', readThread: () => [], listTaskFiles: () => [], readTask: () => [], isGuide: () => false, replyChannel: () => null };
const run = (rows, o) => day.digest({ name: 'Dana', date: DATE, ...quiet, readLog: () => ({ ok: true, rows }), ...(o || {}) });

const ROWS = [
  { kind: 'post', id: 'm1', project: 'fleet', from: 'Dana', to: ['Eli'], text: 'SECRET-POST-TEXT', at: at(9, 0) },
  { kind: 'post', id: 'm2', project: 'fleet', from: 'Dana', to: [], text: 'second', at: at(9, 5) },
  { kind: 'post', id: 'm3', project: 'garden', from: 'Dana', to: [], text: 'third', at: at(11, 0) },
  { kind: 'post', id: 'm4', project: 'fleet', from: 'Eli', to: ['Dana'], text: 'Eli posted', at: at(9, 1) },
  { kind: 'post', id: 'm5', project: 'fleet', from: 'Dana', to: [], text: 'yesterday', at: at(23, 0, 2) },
  { kind: 'message', id: 'k1', from: 'Dana', to: 'Zed', text: 'SECRET-MESSAGE-TEXT', at: at(10, 0) },
  { kind: 'message', id: 'k2', from: 'Zed', to: 'Dana', text: 'reply', at: at(10, 2) },
  { kind: 'message', id: 'k3', from: 'Zed', to: 'Eli', text: 'not to Dana', at: at(10, 3) },
  { kind: 'note', from: 'kosmos', to: 'fleet', project: 'fleet', text: 'a note', at: at(10, 4) },
];

test('#9943: room posts by room and messages both ways, counted, today only, this agent only', () => {
  const out = run(ROWS);
  const text = out.join('\n');
  assert.ok(out.includes('Rooms and other agents today (counts only; read a room with kosmos room <project>):'), text);
  assert.ok(out.includes('  Room posts: 3 (fleet 2, garden 1)'), text);   // Eli's post and yesterday's are not counted
  assert.ok(out.includes('  Messages with other agents: 1 sent, 1 received'), text);   // Zed to Eli is not counted
});

test('#9943: no text and no other agent\'s name reaches the digest', () => {
  const text = run(ROWS).join('\n');
  for (const s of ['SECRET-POST-TEXT', 'SECRET-MESSAGE-TEXT', 'Zed', 'Eli']) assert.ok(!text.includes(s), s + ' is in the digest:\n' + text);
  assert.ok(text.includes('fleet 2'), 'CONTROL: the rows were read');
});

test('#9943: a message kept on a usage limit counts as sent, unless the log says it was dropped', () => {
  // As engine/messages.js writes them: one message row (state held), then a separate held-delivered or held-dropped row.
  const held = { kind: 'message', id: 'k9', from: 'Dana', to: 'Zed', text: 'x', at: at(12, 0), state: 'held' };
  const went = run([held, { kind: 'held-delivered', of: 'k9', from: 'Dana', to: 'Zed', at: at(12, 5) }]);
  assert.ok(went.includes('  Messages with other agents: 1 sent, 0 received'), went.join('\n'));
  const lost = run([held, { kind: 'held-dropped', of: 'k9', from: 'Dana', to: 'Zed', at: at(12, 5) }]);
  assert.ok(lost.includes('Rooms and other agents today: no room posts and no messages with other agents.'), lost.join('\n'));
  const other = run([held, { kind: 'held-dropped', of: 'k8', from: 'Dana', to: 'Zed', at: at(12, 5) }]);
  assert.ok(other.includes('  Messages with other agents: 1 sent, 0 received'), 'CONTROL: another message\'s drop does not hide this one');
  const twice = run([held, held]);
  assert.ok(twice.includes('  Messages with other agents: 1 sent, 0 received'), 'one id is one message');
  const two = run([held, { ...held, id: 'k10' }]);
  assert.ok(two.includes('  Messages with other agents: 2 sent, 0 received'), 'CONTROL: two ids are two messages');
});

test('#9943: a message kept for this agent is received on the day it was typed into its pane, not before', () => {
  const kept = { kind: 'message', id: 'k7', from: 'Zed', to: 'Dana', text: 'x', at: at(12, 0), state: 'held' };
  const none = run([kept]);
  assert.ok(none.includes('Rooms and other agents today: no room posts and no messages with other agents.'), 'not typed yet:\n' + none.join('\n'));
  const typed = run([kept, { kind: 'held-delivered', of: 'k7', from: 'Zed', to: 'Dana', at: at(15, 0), state: 'placed' }]);
  assert.ok(typed.includes('  Messages with other agents: 0 sent, 1 received'), typed.join('\n'));
  const nextDay = run([kept, { kind: 'held-delivered', of: 'k7', from: 'Zed', to: 'Dana', at: at(9, 0, 4), state: 'placed' }]);
  assert.ok(nextDay.includes('Rooms and other agents today: no room posts and no messages with other agents.'), 'typed the next day is that day\'s');
  const failed = run([kept, { kind: 'held-delivered', of: 'k7', from: 'Zed', to: 'Dana', at: at(15, 0), state: 'failed' }]);
  assert.ok(failed.includes('Rooms and other agents today: no room posts and no messages with other agents.'), 'a sweep that did not type it is not received');
  const unconfirmed = run([kept, { kind: 'held-delivered', of: 'k7', from: 'Zed', to: 'Dana', at: at(15, 0), state: 'unconfirmed' }]);
  assert.ok(unconfirmed.includes('  Messages with other agents: 0 sent, 1 received'), 'typed, not confirmed, is typed (as messages.js reads it)');
  const placed = run([{ ...kept, state: 'placed' }]);
  assert.ok(placed.includes('  Messages with other agents: 0 sent, 1 received'), 'CONTROL: a message placed at once is received that day');
});

test('#9943: the agent\'s other spellings count as it (a session name and its card name)', () => {
  const out = run([{ kind: 'post', id: 'a', project: 'fleet', from: 'dana-discord', to: [], text: 't', at: at(9, 0) }], { also: ['dana-discord'] });
  assert.ok(out.includes('  Room posts: 1 (fleet 1)'), out.join('\n'));
  const not = run([{ kind: 'post', id: 'a', project: 'fleet', from: 'dana-discord', to: [], text: 't', at: at(9, 0) }]);
  assert.ok(not.includes('Rooms and other agents today: no room posts and no messages with other agents.'), 'CONTROL: without the spelling it is another agent');
});

test('#9943: the person\'s own posts never count, even for an agent whose name is the person\'s label', () => {
  const out = day.digest({ name: 'you', date: DATE, ...quiet, readLog: () => ({ ok: true, rows: [
    { kind: 'post', id: 'p1', project: 'fleet', from: 'you', operator: true, to: [], text: 't', at: at(9, 0) },
    { kind: 'post', id: 'p2', project: 'fleet', from: 'you', to: [], text: 't', at: at(9, 1) }] }) });
  assert.ok(out.includes('  Room posts: 1 (fleet 1)'), out.join('\n'));   // CONTROL: the agent's own post counts
});

test('#9943: hadDay and the digest agree: a dropped kept message alone is not a day', () => {
  const today = require('./feedback').today();
  const [y, mo, d] = today.split('-').map(Number);
  const held = { kind: 'message', id: 'k9', from: 'Dana', to: 'Zed', text: 'x', at: new Date(y, mo - 1, d, 12, 0).toISOString(), state: 'held' };
  const base = { names: ['Dana'], date: today, ...quiet, readNotesFile: () => '' };
  assert.equal(day.hadDay({ ...base, readLog: () => ({ ok: true, rows: [held, { kind: 'held-dropped', of: 'k9', at: held.at }] }) }), false);
  assert.equal(day.hadDay({ ...base, readLog: () => ({ ok: true, rows: [held] }) }), true, 'CONTROL: kept and not dropped is a day');
  assert.equal(day.hadDay({ ...base, readLog: () => ({ ok: false, rows: [] }) }), true, 'unreadable fails open');
  const keptForIt = { ...held, from: 'Zed', to: 'Dana' };
  assert.equal(day.hadDay({ ...base, readLog: () => ({ ok: true, rows: [keptForIt] }) }), false, 'kept for it and not typed yet is not its day');
  assert.equal(day.hadDay({ ...base, readLog: () => ({ ok: true, rows: [keptForIt, { kind: 'held-delivered', of: 'k9', at: held.at, state: 'placed' }] }) }), true, 'CONTROL: once typed, it is');
});

test('#9943: messages only shows no room posts as none', () => {
  const out = run([ROWS[6]]);
  assert.ok(out.includes('  Room posts: none'), out.join('\n'));
  assert.ok(out.includes('  Messages with other agents: 0 sent, 1 received'), out.join('\n'));
});

test('#9943: an unreadable log says so, and is never read as an empty day', () => {
  for (const readLog of [() => ({ ok: false, rows: [] }), () => { throw new Error('no'); }, () => null]) {
    const out = day.digest({ name: 'Dana', ...quiet, readLog });
    const text = out.join('\n');
    assert.ok(text.includes('Rooms and other agents today: Kosmos could not read them on this computer.'), text);
    assert.ok(!text.includes('Nothing here today.'), 'an unreadable log is not an empty day:\n' + text);
  }
});

test('#9943: a day spent only in rooms is not an empty day', () => {
  // The pointer is for today only, so the day is today's, and the row is at noon of that same day (no midnight race).
  const today = require('./feedback').today();
  const [y, mo, d] = today.split('-').map(Number);
  const noon = new Date(y, mo - 1, d, 12, 0).toISOString();
  const room = day.digest({ name: 'Dana', date: today, ...quiet, readLog: () => ({ ok: true, rows: [{ kind: 'post', id: 'r', project: 'fleet', from: 'Dana', to: [], text: 't', at: noon }] }) }).join('\n');
  assert.ok(!room.includes('Nothing here today.'), room);
  assert.ok(room.includes('Room posts: 1 (fleet 1)'), room);
  const empty = day.digest({ name: 'Dana', date: today, ...quiet, readLog: () => ({ ok: true, rows: [] }) }).join('\n');
  assert.ok(empty.includes('Nothing here today.'), 'CONTROL: an empty day still points to the day before:\n' + empty);
  assert.ok(empty.includes('Rooms and other agents today: no room posts and no messages with other agents.'), empty);
});

test('#9943: another day asked for says that day', () => {
  const out = day.digest({ name: 'Dana', date: '2026-11-02', asked: true, ...quiet, readLog: () => ({ ok: true, rows: ROWS }) });
  assert.ok(out.includes('  Room posts: 1 (fleet 1)'), out.join('\n'));
  assert.ok(out.includes('Rooms and other agents on 2026-11-02 (counts only; read a room with kosmos room <project>):'), out.join('\n'));
});
