'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#11825 item 1: `kosmos after-restart` gathers what a person checked by hand after a Windows restart. These
 * test the parts on their own: the newest delivery in a message log, the agents part built on register.survey()'s own
 * lists, each part failing alone, the watchdog look through win32board's runner seam (no schtasks runs), and the words'
 * exit code.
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
    msg('m3', '2026-12-24T09:00:00.000Z', 'held'),          // kept...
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

const row = (name, shownAs, job, extra) => Object.assign({ name, shownAs, profile: true, removed: false, folder: true, ran: true, job }, extra || {});
const survey = (agents, lists) => ({ survey: () => Object.assign({ ok: true, agents, missing: [], unknown: [] }, lists || {}), shownName: (n) => ({ ana: 'Ana', bo: 'Bo', cy: 'Cy', di: 'Di' }[n] || n) });
const fakes = (over) => Object.assign({
  register: survey([row('ana', 'Ana', true), row('bo', 'Bo', false), row('gone', 'Gone', false, { removed: true }), { name: 'stray', shownAs: 'stray', profile: false, job: true }], { missing: ['bo'] }),
  storecheck: { report: () => ({ ran: true, checked: true, looked: 4, damaged: 0, unread: 0, files: [] }) },
  messages: { record: () => ({ ok: true, rows: [msg('m1', '2026-12-24T10:00:00.000Z', 'placed')] }) },
  create: { disabledJobsResult: () => ({ ok: true, jobs: new Set() }) },
  win32board: { SCHTASKS_TIMEOUT_MS: 20000, status: () => ({ known: true, registered: true, enabled: true, running: true }), watchdogPresence: () => ({ known: true, registered: true, enabled: true }) },
}, over || {});

test('kosmos#11825: on Windows every part is gathered, with one Task Scheduler deadline; on a Mac there are no tasks to read', () => {
  const asked = [];
  const f = fakes({ win32board: { SCHTASKS_TIMEOUT_MS: 20000, status: () => { asked.push('status'); return { known: true, registered: true, enabled: true }; }, watchdogPresence: (o) => { asked.push(o); return { known: true, registered: false }; } } });
  const before = Date.now();
  const win = ar.gather(Object.assign({ platform: 'win32', version: '0.8.75' }, f));
  assert.equal(win.version, '0.8.75');
  assert.deepEqual(win.tasks, { windows: true, board: { known: true, registered: true, enabled: true }, watchdog: { known: true, registered: false } });
  assert.equal(asked[0], 'status');
  assert.ok(asked[1] && asked[1].deadline >= before + 20000 && asked[1].deadline <= Date.now() + 20000, 'the watchdog look was not given the shared deadline');
  assert.deepEqual(win.agents, { known: true, on: ['Ana'], off: [], missing: ['Bo'], noFolder: [], unknown: [], notRead: 0, hiddenNotRead: 0, switchesUnread: false, switchesPartial: false, switchNotRead: [] });
  assert.equal(win.store.ran, true);
  assert.equal(win.delivered.last.id, 'm1');
  assert.equal(win.delivered.last.fromShown, 'Ana');
  assert.equal(win.delivered.last.toShown, 'Bo');
  assert.equal(win.delivered.last.atLocal, ar.localStamp('2026-12-24T10:00:00.000Z'));
  assert.match(win.delivered.last.atLocal, /^2026-12-2[34] \d\d:\d\d$/);
  const mac = ar.gather(Object.assign({ platform: 'darwin' }, f));
  assert.deepEqual(mac.tasks, { windows: false });
  assert.equal(asked.length, 2, 'a Mac asked Task Scheduler');
});

test('kosmos#11825: the agents part says what survey says, not what job alone would: a no-job agent survey leaves out is not called wrong', () => {
  // bo has job false but survey does not list it as missing (it never ran here, or the person hid its notice)
  const quiet = ar.gather(Object.assign({ platform: 'win32' }, fakes({ register: survey([row('ana', 'Ana', true), row('bo', 'Bo', false, { ran: false })]) })));
  assert.deepEqual(quiet.agents, { known: true, on: ['Ana'], off: [], missing: [], noFolder: [], unknown: [], notRead: 0, hiddenNotRead: 0, switchesUnread: false, switchesPartial: false, switchNotRead: [] });
  assert.equal(words.renderLines(quiet).code, 0);
  // CONTROL: survey lists it as missing, so it is wrong
  const listed = ar.gather(Object.assign({ platform: 'win32' }, fakes()));
  assert.equal(words.renderLines(listed).code, 1);
  assert.ok(words.renderLines(listed).lines.includes('Will not come back by themselves after a restart (no job starts them): Bo.'));
  // A task list that did not answer: every job null, whether or not the agent ran, is "could not check", never "none"
  const unread = ar.gather(Object.assign({ platform: 'win32' }, fakes({ register: survey([row('ana', 'Ana', null), row('bo', 'Bo', null, { ran: false })]) })));
  assert.deepEqual([unread.agents.unknown, unread.agents.notRead], [['Ana'], 1], 'one that ran is named, one that never ran is counted');
  const said = words.renderLines(unread);
  assert.equal(said.code, 4);
  assert.ok(said.lines.includes('Kosmos could not tell yet whether 1 more agent starts on its own.'), said.lines.join('\n'));
  // only the never-ran one: counted, still not "none", and no wrong mark for it
  const onlyNew = words.renderLines(ar.gather(Object.assign({ platform: 'win32' }, fakes({ register: survey([row('bo', 'Bo', null, { ran: false })]) }))));
  assert.ok(!onlyNew.lines.includes('No agent starts on its own on this computer.'), onlyNew.lines.join('\n'));
  assert.equal(onlyNew.code, 4, 'a job not read is a part not read');
  // one the person hid is survey's to keep quiet about, and is not counted
  const hid = ar.gather(Object.assign({ platform: 'darwin' }, fakes({ register: survey([row('ana', 'Ana', null)], { unknown: [], hidden: ['ana'] }) })));
  assert.equal(hid.agents.notRead, 0);
  assert.equal(hid.agents.hiddenNotRead, 1);
  assert.equal(words.renderLines(hid).code, 0);
  // and the empty answer does not then say "no agent" outright about a job it never read
  assert.ok(words.renderLines(hid).lines.includes('No agent starts on its own on this computer, apart from any you asked Kosmos not to remind you about.'), words.renderLines(hid).lines.join('\n'));
  assert.ok(!words.renderLines(hid).lines.includes('No agent starts on its own on this computer.'));
  // a job with no folder starts nothing: said apart, as wrong, never as starting on its own
  const gone = ar.gather(Object.assign({ platform: 'win32' }, fakes({ register: survey([row('ana', 'Ana', true), row('cy', 'Cy', true, { folder: false })]) })));
  assert.deepEqual([gone.agents.on, gone.agents.noFolder], [['Ana'], ['Cy']]);
  const goneSaid = words.renderLines(gone);
  assert.equal(goneSaid.code, 1, goneSaid.lines.join('\n'));
  assert.ok(goneSaid.lines.includes('Have a job but their folder is gone, so they cannot start after a restart: Cy.'), goneSaid.lines.join('\n'));
  assert.ok(goneSaid.lines.includes('Start on their own after a restart: Ana.'), 'the CONTROL, with its folder, is still on');
  // a Mac plist only waiting its turn (null, not in survey's unknown) is counted, never named
  const mac = ar.gather(Object.assign({ platform: 'darwin' }, fakes({ register: survey([row('ana', 'Ana', null)], { unknown: [] }) })));
  assert.deepEqual([mac.agents.unknown, mac.agents.notRead], [[], 1]);
  // survey's own unknown list is kept, and not repeated
  assert.deepEqual(ar.gather(Object.assign({ platform: 'darwin' }, fakes({ register: survey([row('ana', 'Ana', null)], { unknown: ['ana'] }) }))).agents.unknown, ['Ana']);
  // CONTROL: no agents at all is "none", and 0
  const none = ar.gather(Object.assign({ platform: 'win32' }, fakes({ register: survey([]) })));
  assert.ok(words.renderLines(none).lines.includes('No agent starts on its own on this computer.'));
  assert.equal(words.renderLines(none).code, 0);
});

test('kosmos#11825: a job the person switched off is said as their choice; switches that could not be read are not called on', () => {
  const two = survey([row('ana', 'Ana', true), row('bo', 'Bo', true)]);
  const off = ar.gather(Object.assign({ platform: 'win32' }, fakes({ register: two, create: { disabledJobsResult: () => ({ ok: true, jobs: new Set(['bo']) }) } })));
  assert.deepEqual([off.agents.on, off.agents.off, off.agents.switchesUnread], [['Ana'], ['Bo'], false]);
  const r = words.renderLines(off);
  assert.equal(r.code, 0, r.lines.join('\n'));
  assert.ok(r.lines.includes('Their job is switched off, so they do not start by themselves after a restart: Bo.'));
  assert.ok(r.lines.includes('Start on their own after a restart: Ana.'), 'every switch was read: ' + r.lines.join('\n'));
  // a switch the Windows reader has not reached yet: not called on, and a part not read
  const part = ar.gather(Object.assign({ platform: 'win32' }, fakes({ register: two, create: { disabledJobsResult: () => ({ ok: true, jobs: new Set(['bo']), unread: new Set(['ana']) }) } })));
  assert.equal(part.agents.switchesPartial, true);
  const pr = words.renderLines(part);
  assert.equal(pr.code, 4);
  assert.ok(pr.lines.includes('Have a job to start them after a restart, but Kosmos could not read whether each is switched on: Ana.'), pr.lines.join('\n'));
  // CONTROL: an unread switch of an agent with no job does not count
  const other = ar.gather(Object.assign({ platform: 'win32' }, fakes({ register: two, create: { disabledJobsResult: () => ({ ok: true, jobs: new Set(), unread: new Set(['zed']) }) } })));
  assert.equal(other.agents.switchesPartial, false);
  const unreadSwitch = ar.gather(Object.assign({ platform: 'win32' }, fakes({ register: two, create: { disabledJobsResult: () => ({ ok: false }) } })));
  assert.equal(unreadSwitch.agents.switchesUnread, true);
  const u = words.renderLines(unreadSwitch);
  assert.equal(u.code, 4);
  assert.ok(u.lines.includes('Have a job to start them after a restart (Kosmos could not read whether it is switched on): Ana, Bo.'), u.lines.join('\n'));
  assert.ok(!u.lines.some((l) => l.startsWith('Start on their own')));
});

test('kosmos#11928: the switches not read are named apart from the ones read as on, in words that promise no later read', () => {
  const three = survey([row('ana', 'Ana', true), row('bo', 'Bo', true), row('cy', 'Cy', true)]);
  const part = ar.gather(Object.assign({ platform: 'win32' }, fakes({ register: three, create: { disabledJobsResult: () => ({ ok: true, jobs: new Set(['bo']), unread: new Set(['cy']) }) } })));
  assert.deepEqual([part.agents.on, part.agents.off, part.agents.switchNotRead, part.agents.switchesPartial], [['Ana', 'Cy'], ['Bo'], ['Cy'], true], '`on` keeps Cy, so an older words module still names it');
  const r = words.renderLines(part);
  assert.equal(r.code, 4, 'something was not read');
  assert.ok(r.lines.includes('Start on their own after a restart: Ana.'), r.lines.join('\n'));
  assert.ok(r.lines.includes('Have a job to start them after a restart, but Kosmos could not read whether each is switched on: Cy.'), r.lines.join('\n'));
  assert.ok(!r.lines.some((l) => /\byet\b/.test(l)), 'no promise of a later read: ' + r.lines.join('\n'));
  // CONTROL: every switch read, so nothing is named apart and the exit is 0
  const all = ar.gather(Object.assign({ platform: 'win32' }, fakes({ register: three, create: { disabledJobsResult: () => ({ ok: true, jobs: new Set(['bo']), unread: new Set() }) } })));
  assert.deepEqual([all.agents.on, all.agents.switchNotRead, all.agents.switchesPartial], [['Ana', 'Cy'], [], false]);
  const ra = words.renderLines(all);
  assert.equal(ra.code, 0, ra.lines.join('\n'));
  assert.ok(ra.lines.includes('Start on their own after a restart: Ana, Cy.'), ra.lines.join('\n'));
  assert.ok(!ra.lines.some((l) => /could not read whether/.test(l)), ra.lines.join('\n'));
  // an older board sends no switchNotRead: its `on` still holds the unread one, so the sentence covering them all stays
  const old = { known: true, on: ['Ana', 'Cy'], off: ['Bo'], missing: [], unknown: [], notRead: 0, switchesUnread: false, switchesPartial: true };
  const ro = words.renderLines(Object.assign({}, part, { agents: old }));
  assert.equal(ro.code, 4);
  assert.ok(ro.lines.includes('Have a job to start them after a restart (Kosmos could not read whether each is switched on): Ana, Cy.'), ro.lines.join('\n'));
  assert.ok(!ro.lines.some((l) => /\byet\b/.test(l)), 'no promise of a later read with an older board either: ' + ro.lines.join('\n'));
  // two agents shown by one name, one read as on and one not: each is said once, neither is dropped
  const twin = Object.assign({}, old, { on: ['Sam', 'Sam'], off: [], switchNotRead: ['Sam'] });
  const rt = words.renderLines(Object.assign({}, part, { agents: twin }));
  assert.ok(rt.lines.includes('Start on their own after a restart: Sam.'), rt.lines.join('\n'));
  assert.ok(rt.lines.includes('Have a job to start them after a restart, but Kosmos could not read whether each is switched on: Sam.'), rt.lines.join('\n'));
  // an answer that says partial but names nobody keeps the covering sentence, so no unread switch is said as on
  const empty = words.renderLines(Object.assign({}, part, { agents: Object.assign({}, old, { switchNotRead: [] }) }));
  assert.ok(empty.lines.includes('Have a job to start them after a restart (Kosmos could not read whether each is switched on): Ana, Cy.'), empty.lines.join('\n'));
  assert.equal(empty.code, 4);
  // every switch unread: only the unread sentence, and never "No agent starts on its own"
  const none = ar.gather(Object.assign({ platform: 'win32' }, fakes({ register: three, create: { disabledJobsResult: () => ({ ok: true, jobs: new Set(), unread: new Set(['ana', 'bo', 'cy']) }) } })));
  const rn = words.renderLines(none);
  assert.equal(rn.code, 4);
  assert.deepEqual(rn.lines.filter((l) => /^(Start on their own|Have a job|No agent)/.test(l)), ['Have a job to start them after a restart, but Kosmos could not read whether each is switched on: Ana, Bo, Cy.']);
});

test('kosmos#11825: a part that cannot be read says so, and the others are still answered', () => {
  const boom = () => { throw new Error('no'); };
  const got = ar.gather({ platform: 'win32', register: { survey: boom, shownName: boom }, storecheck: { report: boom }, messages: { record: boom }, create: { disabledJobsResult: boom }, win32board: { status: boom, watchdogPresence: boom } });
  assert.equal(got.tasks.board.known, false);
  assert.equal(got.tasks.watchdog.known, false);
  assert.equal(got.agents.known, false);
  assert.equal(got.store.ran, false);
  assert.deepEqual(got.delivered, { known: false, last: null });
  assert.equal(words.renderLines(got).code, 4);
  // The message reader's own failure is an answer, never a throw (readLog would read it as an empty log)
  const unreadLog = ar.gather(Object.assign({ platform: 'win32' }, fakes({ messages: { record: () => ({ ok: false, rows: [], parsed: [] }), readLog: () => [] } })));
  assert.deepEqual(unreadLog.delivered, { known: false, last: null });
  assert.ok(words.renderLines(unreadLog).lines.includes('Kosmos could not read its message record, so it cannot say which message it delivered last.'));
  // CONTROL: the same parts read well, and every agent starting on its own, is 0
  const allOn = fakes({ register: survey([row('ana', 'Ana', true)]) });
  assert.equal(words.renderLines(ar.gather(Object.assign({ platform: 'win32' }, allOn))).code, 0);
});

test('kosmos#11825: the words name a missing task, take a switched-off one as the person\'s choice, and 1 wins over 4', () => {
  const base = ar.gather(Object.assign({ platform: 'win32', version: '0.8.75' }, fakes({ register: survey([row('ana', 'Ana', true)]) })));
  const ok = words.renderLines(base);
  assert.equal(ok.code, 0, ok.lines.join('\n'));
  assert.equal(ok.lines[0], 'Kosmos 0.8.75 is running and answered.');
  assert.ok(ok.lines.includes('- The task that starts Kosmos when you sign in (Kosmos\\board) is there and switched on.'), ok.lines.join('\n'));
  assert.ok(ok.lines.includes('- The task that restarts Kosmos if it stops (Kosmos\\board-watchdog) is there and switched on.'), ok.lines.join('\n'));
  assert.ok(ok.lines.includes('Start on their own after a restart: Ana.'), ok.lines.join('\n'));
  assert.ok(ok.lines.includes('The last message Kosmos delivered from one agent to another: from Ana to Bo at ' + ar.localStamp('2026-12-24T10:00:00.000Z') + '.'));

  const tasks = (board, watchdog) => words.renderLines(Object.assign({}, base, { tasks: { windows: true, board, watchdog } }));
  const off = tasks({ known: true, registered: true, enabled: false }, { known: true, registered: false });
  assert.equal(off.code, 0, 'a switched-off sign-in task is the person\'s choice: ' + off.lines.join('\n'));
  assert.match(off.lines.join('\n'), /is switched off, so Kosmos does not start by itself after a restart\. Settings has the switch\./);
  assert.match(off.lines.join('\n'), /\(Kosmos\\board-watchdog\) is not there; nothing needs it while the sign-in task is switched off\./);
  const offThere = tasks({ known: true, registered: true, enabled: false }, { known: true, registered: true });
  assert.equal(offThere.code, 0);
  assert.ok(offThere.lines.includes('- The task that restarts Kosmos if it stops (Kosmos\\board-watchdog) is there, and does nothing while the sign-in task is switched off.'), offThere.lines.join('\n'));
  // a watchdog switched off by hand beside a switched-on task is wrong; one whose switch was not read is 4
  const on = { known: true, registered: true, enabled: true };
  const wOff = tasks(on, { known: true, registered: true, enabled: false });
  assert.equal(wOff.code, 1, wOff.lines.join('\n'));
  assert.ok(wOff.lines.includes('- The task that restarts Kosmos if it stops (Kosmos\\board-watchdog) is switched off, so nothing restarts Kosmos if it stops.'), wOff.lines.join('\n'));
  const wUnread = tasks(on, { known: true, registered: true });
  assert.equal(wUnread.code, 4);
  assert.ok(wUnread.lines.includes('- The task that restarts Kosmos if it stops (Kosmos\\board-watchdog) is there, but Kosmos could not read whether it is switched on.'), wUnread.lines.join('\n'));
  // beside a switched-off sign-in task, its own switch does not matter
  assert.equal(tasks({ known: true, registered: true, enabled: false }, { known: true, registered: true, enabled: false }).code, 0);
  // CONTROL: the same missing watchdog beside a switched-on task is wrong
  assert.equal(tasks({ known: true, registered: true, enabled: true }, { known: true, registered: false }).code, 1);
  const unreadWatchdog = tasks({ known: true, registered: false }, { known: false, because: 'schtasks would not answer.' });
  assert.equal(unreadWatchdog.code, 1, 'a missing task with an unreadable watchdog is 1, not 4');
  assert.match(unreadWatchdog.lines.join('\n'), /\(Kosmos\\board\) is missing/);
  assert.match(unreadWatchdog.lines.join('\n'), /could not read the task that restarts it if it stops \(Kosmos\\board-watchdog\): schtasks would not answer\./);

  const store = (r) => words.renderLines(Object.assign({}, base, { store: r })).code;
  assert.equal(store({ ran: true, checked: true, looked: 3, damaged: 0, unread: 2, files: [] }), 4);
  assert.equal(store({ ran: true, checked: true, looked: 3, damaged: 1, restored: 0, unread: 0, files: [{ file: 'projects.json', says: 'is blank' }] }), 1);
  assert.equal(store({ ran: true, checked: true, looked: 3, damaged: 1, restored: 1, unread: 0, files: [] }), 0, 'a damaged file put back is fine');

  const mac = words.renderLines(Object.assign({}, base, { tasks: { windows: false } }));
  assert.ok(mac.lines.includes('Scheduled tasks: none on this computer; Kosmos uses them only on Windows.'));
  assert.equal(mac.code, 0);
  assert.equal(words.renderLines(Object.assign({}, base, { delivered: { known: true, last: null } })).code, 0, 'no message yet is not wrong');
  const kept = words.renderLines(Object.assign({}, base, { delivered: { known: true, last: { id: 'm3', from: 'cy', to: 'di', at: 'x', atLocal: '2026-12-24 04:30', kept: true } } }));
  assert.ok(kept.lines.includes('The last message Kosmos delivered from one agent to another: from cy to di at 2026-12-24 04:30 (it was kept for a while and typed later).'), kept.lines.join('\n'));
});

test('kosmos#11825: an answer of the wrong shape gives lines, never a throw', () => {
  for (const j of [{ agents: { known: true, on: [null, 3], missing: 'x' } }, { tasks: { windows: true, board: null, watchdog: 7 } }, { delivered: { known: true, last: 'x' } }, [], null, 'x']) {
    const r = words.renderLines(j);
    assert.ok(Array.isArray(r.lines) && r.lines.length > 0);
    assert.ok([0, 1, 4].includes(r.code));
  }
});

test('kosmos#11825: watchdogPresence asks Task Scheduler only, and falls back to the label-free list', () => {
  const calls = [];
  const every = [];   // every call, never cleared
  const answer = (map) => (args) => { calls.push(args.join(' ')); every.push(args.join(' ')); return map(args); };
  try {
    win32board.setRunner(answer((a) => (a[0] === '/Query' && a[2] === 'Kosmos\\board-watchdog' ? { ok: true, out: 'x' } : { ok: false, out: '' })));
    assert.deepEqual(win32board.watchdogPresence(), { known: true, registered: true }, 'a definition it cannot read says nothing of the switch');
    // its definition says whether it is switched on, read as the board's own task is (no element: Windows' default, on)
    const def = (settings) => answer((a) => (a[0] === '/Query' && a[2] === 'Kosmos\\board-watchdog' && a[3] === '/XML' ? { ok: true, out: '<Task><Settings>' + settings + '</Settings></Task>' } : { ok: false, out: '' }));
    win32board.setRunner(def('<Enabled>false</Enabled>'));
    assert.deepEqual(win32board.watchdogPresence(), { known: true, registered: true, enabled: false });
    win32board.setRunner(def('<Hidden>false</Hidden>'));
    assert.deepEqual(win32board.watchdogPresence(), { known: true, registered: true, enabled: true });
    win32board.setRunner(def('<Enabled>true</Enabled>'));
    assert.deepEqual(win32board.watchdogPresence(), { known: true, registered: true, enabled: true });
    // English not-found words settle it without the list
    calls.length = 0;
    win32board.setRunner(answer(() => ({ ok: false, out: 'ERROR: The system cannot find the file specified.' })));
    assert.deepEqual(win32board.watchdogPresence(), { known: true, registered: false });
    assert.equal(calls.length, 1, 'it listed every task after a plain not-found');
    // another language: the list decides, both ways
    win32board.setRunner(answer((a) => (a.includes('/FO') ? { ok: true, out: '"\\Kosmos\\board-watchdog","N/A","Bereit"\r\n' } : { ok: false, out: 'FEHLER' })));
    assert.deepEqual(win32board.watchdogPresence(), { known: true, registered: true });
    win32board.setRunner(answer((a) => (a.includes('/FO') ? { ok: true, out: '"\\Microsoft\\Windows\\X","N/A","Bereit"\r\n' } : { ok: false, out: 'FEHLER' })));
    assert.deepEqual(win32board.watchdogPresence(), { known: true, registered: false });
    win32board.setRunner(answer(() => ({ ok: false, out: 'Access is denied.' })));
    assert.equal(win32board.watchdogPresence().known, false);
    // a caller's deadline already past: nothing is asked, and nothing is concluded
    calls.length = 0;
    assert.equal(win32board.watchdogPresence({ deadline: Date.now() - 1 }).known, false);
    assert.equal(calls.length, 0, 'it asked Task Scheduler past the caller\'s deadline');
    assert.ok(every.length >= 8 && every.every((c) => /^\/Query /.test(c)), 'it ran something other than a query: ' + every.join(' | '));
  } finally {
    win32board.setRunner(null);
  }
});

test('kosmos#11927: after-restart asks the switch reader for every switch in its one answer', () => {
  const seen = [];
  const f = fakes({
    create: { disabledJobsResult: (runner, platform, opts) => { seen.push([runner, platform, opts]); return { ok: true, jobs: new Set() }; } },
    register: survey([row('ana', 'Ana', true), row('bo', 'Bo', false), row('eve', 'Eve', true, { folder: false })], { missing: ['bo'] }),
  });
  const before = Date.now();
  ar.gather(Object.assign({ platform: 'win32' }, f));
  assert.equal(seen.length, 1, 'CONTROL: the reader was asked once');
  assert.deepEqual(seen[0].slice(0, 2), [undefined, 'win32']);
  assert.equal(seen[0][2].all, true, 'all: true, so its agents are not left unread by the poll\'s cap');
  assert.deepEqual(seen[0][2].names, ['ana'], 'and only the agents with a job whose folder is there are named, not every task in the folder');
  assert.ok(seen[0][2].deadline >= before + 20000 && seen[0][2].deadline <= Date.now() + 20000, 'with the answer\'s one Task Scheduler deadline');
  seen.length = 0;
  ar.gather(Object.assign({ platform: 'darwin' }, f));
  assert.deepEqual(seen.map((s) => s.slice(1)), [['darwin', undefined]], 'CONTROL: off Windows the reader is asked as the poll asks it');
});

test('kosmos#11927: the task reads and the switch reads share one deadline', () => {
  const got = {};
  const f = fakes({
    create: { disabledJobsResult: (runner, platform, opts) => { got.switches = opts.deadline; return { ok: true, jobs: new Set() }; } },
    // status() takes a few milliseconds, as a real schtasks read does, so a deadline taken after it would differ
    win32board: { SCHTASKS_TIMEOUT_MS: 30000, status: () => { const t = Date.now() + 5; while (Date.now() < t) { /* a slow read */ } return { known: true, registered: true, enabled: true }; }, watchdogPresence: (o) => { got.watchdog = o.deadline; return { known: true, registered: true, enabled: true }; } },
  });
  ar.gather(Object.assign({ platform: 'win32' }, f));
  assert.ok(Number.isFinite(got.watchdog), 'CONTROL: the watchdog look was given a deadline');
  assert.equal(got.switches, got.watchdog, 'one budget, not one each');
});
