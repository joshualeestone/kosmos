'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#11825 item 1: `kosmos after-restart` gathers what a person checked by hand after a Windows restart. These
 * test the parts on their own: the newest delivery in a message log, each part failing alone, the watchdog look
 * through win32board's runner seam (no schtasks runs), and the words' exit code.
 *
 *   node --test engine/afterrestart-11825.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const ar = require('./afterrestart');
const words = require('./afterrestartwords');
const win32board = require('./win32board');

const msg = (id, at, state, extra) => Object.assign({ kind: 'message', id, from: 'ana', to: 'bo', text: 'secret words', at, state }, extra || {});

test('kosmos#11825: the last delivered message is the newest placed one, a kept message by when it was typed, and never its text', () => {
  const rows = [
    msg('m1', '2026-12-24T10:00:00.000Z', 'placed'),
    msg('m2', '2026-12-24T11:00:00.000Z', 'unconfirmed'),   // may not have landed: not delivered
    msg('m3', '2026-12-24T09:00:00.000Z', 'held'),          // kept on a limit...
    { kind: 'held-delivered', of: 'm3', from: 'cy', to: 'di', at: '2026-12-24T10:30:00.000Z', state: 'placed' },   // ...typed later
    msg('m4', '2026-12-24T12:00:00.000Z', 'could_not'),
    { kind: 'post', id: 'p1', at: '2026-12-24T13:00:00.000Z', state: 'placed' },   // a room post is not a message
  ];
  assert.deepEqual(ar.lastDelivered(rows), { id: 'm3', from: 'cy', to: 'di', at: '2026-12-24T10:30:00.000Z', kept: true });
  // CONTROL: without the kept row, the plain placed message is the last one
  assert.deepEqual(ar.lastDelivered(rows.filter((r) => r.kind !== 'held-delivered')), { id: 'm1', from: 'ana', to: 'bo', at: '2026-12-24T10:00:00.000Z', kept: false });
  assert.equal(ar.lastDelivered([]), null);
  assert.equal(ar.lastDelivered([msg('m5', 'not a time', 'placed')]), null);
  assert.ok(!JSON.stringify(ar.lastDelivered(rows)).includes('secret'), 'the text reached the answer');
});

const fakes = (over) => Object.assign({
  register: { survey: () => ({ agents: [
    { name: 'ana', shownAs: 'Ana', profile: true, removed: false, job: true },
    { name: 'bo', shownAs: 'Bo', profile: true, removed: false, job: false },
    { name: 'gone', shownAs: 'Gone', profile: true, removed: true, job: false },   // removed: not listed
    { name: 'stray', shownAs: 'stray', profile: false, job: true },              // no profile: not listed
  ] }) },
  storecheck: { report: () => ({ ran: true, checked: true, looked: 4, damaged: 0, unread: 0, files: [] }) },
  messages: { readLog: () => [msg('m1', '2026-12-24T10:00:00.000Z', 'placed')] },
  win32board: { status: () => ({ known: true, registered: true, enabled: true, running: true }), watchdogPresence: () => ({ known: true, registered: true }) },
}, over || {});

test('kosmos#11825: on Windows every part is gathered; on a Mac there are no tasks to read', () => {
  let asked = 0;
  const f = fakes({ win32board: { status: () => { asked++; return { known: true, registered: true, enabled: true }; }, watchdogPresence: () => { asked++; return { known: true, registered: false }; } } });
  const win = ar.gather(Object.assign({ platform: 'win32', version: '0.8.75' }, f));
  assert.equal(win.version, '0.8.75');
  assert.deepEqual(win.tasks, { windows: true, board: { known: true, registered: true, enabled: true }, watchdog: { known: true, registered: false } });
  assert.deepEqual(win.agents, { known: true, list: [{ name: 'ana', shownAs: 'Ana', job: true }, { name: 'bo', shownAs: 'Bo', job: false }] });
  assert.equal(win.store.ran, true);
  assert.equal(win.delivered.last.id, 'm1');
  assert.equal(asked, 2);
  const mac = ar.gather(Object.assign({ platform: 'darwin' }, f));
  assert.deepEqual(mac.tasks, { windows: false });
  assert.equal(asked, 2, 'a Mac asked Task Scheduler');
});

test('kosmos#11825: a part that cannot be read says so, and the others are still answered', () => {
  const boom = () => { throw new Error('no'); };
  const got = ar.gather({ platform: 'win32', register: { survey: boom }, storecheck: { report: boom }, messages: { readLog: boom }, win32board: { status: boom, watchdogPresence: boom } });
  assert.equal(got.tasks.board.known, false);
  assert.equal(got.tasks.watchdog.known, false);
  assert.deepEqual(got.agents, { known: false, list: [] });
  assert.equal(got.store.ran, false);
  assert.deepEqual(got.delivered, { known: false, last: null });
  const r = words.renderLines(got);
  assert.equal(r.code, 4);
  // CONTROL: the same parts read well: 1 while an agent has no job, 0 once every agent has one
  assert.equal(words.renderLines(ar.gather(Object.assign({ platform: 'win32' }, fakes()))).code, 1, 'bo has no job, so 1');
  const allOn = fakes({ register: { survey: () => ({ agents: [{ name: 'ana', shownAs: 'Ana', profile: true, job: true }] }) } });
  assert.equal(words.renderLines(ar.gather(Object.assign({ platform: 'win32' }, allOn))).code, 0);
});

test('kosmos#11825: the words name a missing or switched-off task, an agent with no job, and 1 wins over 4', () => {
  const base = ar.gather(Object.assign({ platform: 'win32', version: '0.8.75' }, fakes({ register: { survey: () => ({ agents: [{ name: 'ana', shownAs: 'Ana', profile: true, job: true }] }) } })));
  const ok = words.renderLines(base);
  assert.equal(ok.code, 0, ok.lines.join('\n'));
  assert.equal(ok.lines[0], 'Kosmos 0.8.75 is running and answered.');
  assert.ok(ok.lines.includes('- The task that starts Kosmos when you sign in (Kosmos\\board) is there and switched on.'), ok.lines.join('\n'));
  assert.ok(ok.lines.includes('- The task that restarts Kosmos if it stops (Kosmos\\board-watchdog) is there.'));
  assert.ok(ok.lines.includes('Start on their own after a restart: Ana.'));
  assert.ok(ok.lines.includes('The last message Kosmos delivered: from ana to bo at 2026-12-24T10:00:00.000Z.'));

  const off = words.renderLines(Object.assign({}, base, { tasks: { windows: true, board: { known: true, registered: true, enabled: false }, watchdog: { known: false, because: 'schtasks would not answer.' } } }));
  assert.equal(off.code, 1, 'a switched-off task with an unreadable watchdog is 1, not 4');
  assert.match(off.lines.join('\n'), /is switched off, so Kosmos will not start by itself after the next restart/);
  assert.match(off.lines.join('\n'), /could not read the task that restarts it if it stops \(Kosmos\\board-watchdog\): schtasks would not answer\./);

  const missing = words.renderLines(Object.assign({}, base, { tasks: { windows: true, board: { known: true, registered: false }, watchdog: { known: true, registered: true } } }));
  assert.equal(missing.code, 1);
  assert.match(missing.lines.join('\n'), /\(Kosmos\\board\) is missing/);

  const unread = words.renderLines(Object.assign({}, base, { store: { ran: true, checked: true, looked: 3, damaged: 0, unread: 2, files: [] } }));
  assert.equal(unread.code, 4);
  const damaged = words.renderLines(Object.assign({}, base, { store: { ran: true, checked: true, looked: 3, damaged: 1, restored: 0, unread: 0, files: [{ file: 'projects.json', says: 'is blank' }] } }));
  assert.equal(damaged.code, 1);
  const putBack = words.renderLines(Object.assign({}, base, { store: { ran: true, checked: true, looked: 3, damaged: 1, restored: 1, unread: 0, files: [] } }));
  assert.equal(putBack.code, 0, 'a damaged file put back is fine');

  const mac = words.renderLines(Object.assign({}, base, { tasks: { windows: false } }));
  assert.ok(mac.lines.includes('Scheduled tasks: none on this computer; Kosmos uses them only on Windows.'));
  assert.equal(mac.code, 0);
  assert.equal(words.renderLines(Object.assign({}, base, { delivered: { known: true, last: null } })).code, 0, 'no message yet is not wrong');
});

test('kosmos#11825: watchdogPresence asks Task Scheduler only, and falls back to the label-free list', () => {
  const calls = [];
  const answer = (map) => (args) => { calls.push(args.join(' ')); return map(args); };
  try {
    win32board.setRunner(answer((a) => (a[0] === '/Query' && a[2] === 'Kosmos\\board-watchdog' ? { ok: true, out: 'x' } : { ok: false, out: '' })));
    assert.deepEqual(win32board.watchdogPresence(), { known: true, registered: true });
    // its own query fails in another language: the list decides
    win32board.setRunner(answer((a) => (a.includes('/FO') ? { ok: true, out: '"\\Kosmos\\board-watchdog","N/A","Bereit"\r\n' } : { ok: false, out: 'FEHLER' })));
    assert.deepEqual(win32board.watchdogPresence(), { known: true, registered: true });
    win32board.setRunner(answer((a) => (a.includes('/FO') ? { ok: true, out: '"\\Microsoft\\Windows\\X","N/A","Ready"\r\n' } : { ok: false, out: 'ERROR: The system cannot find the file specified.' })));
    assert.deepEqual(win32board.watchdogPresence(), { known: true, registered: false });
    win32board.setRunner(answer(() => ({ ok: false, out: 'Access is denied.' })));
    assert.equal(win32board.watchdogPresence().known, false);
    assert.ok(calls.every((c) => /^\/Query /.test(c)), 'it ran something other than a query: ' + calls.join(' | '));
  } finally {
    win32board.setRunner(null);
  }
});
