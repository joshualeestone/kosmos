'use strict';
/**
 * kosmos#12055 item 2: `kosmos after-restart` says when Kosmos was last alive before this start, from its own
 * once-a-minute beat (engine/restartnote.js, kept in this start's entry), not from the computer's restart record.
 * restartnote.thisStart() against a real atStart in a sandbox, the gather part (engine/afterrestart.js lastRun), and
 * every branch of the words (engine/afterrestartwords.js).
 *
 *   node --test engine/afterrestart-12055.test.js
 */
require('../test-support/tmpscope');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-afterrestart-12055-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(process.env.AGENT_WORKFORCE_DATA, 'launch-jobs');   // kosmos#10167
const rn = require('./restartnote');
const ar = require('./afterrestart');
const words = require('./afterrestartwords');

const MIN = 60 * 1000;
const NOW = Date.parse('2026-12-31T19:00:00Z');
const iso = (t) => new Date(t).toISOString();

function clean() {
  fs.rmSync(path.dirname(rn._files.aliveFile()), { recursive: true, force: true });
  fs.mkdirSync(path.dirname(rn._files.aliveFile()), { recursive: true });
  rn.resetForTests();
}
const alive = (t) => fs.writeFileSync(rn._files.aliveFile(), JSON.stringify({ at: iso(t) }));
const start = (o) => rn.atStart({ now: () => NOW, uptime: () => o.uptimeMin * 60, startedBy: o.startedBy, mono: () => 0 });

test('kosmos#12055: thisStart is this run\'s own entry, read before the beat overwrote the last-alive record', () => {
  clean();
  assert.equal(rn.thisStart(), null, 'before atStart there is no start of this run');
  alive(NOW - 25 * MIN);   // the last beat of the run that crashed
  start({ uptimeMin: 10, startedBy: 'supervisor' });
  const s = rn.thisStart();
  assert.equal(s.at, iso(NOW));
  assert.equal(s.lastAliveAt, iso(NOW - 25 * MIN), 'the previous run\'s last beat, not this run\'s first');
  assert.equal(s.bootAt, iso(NOW - 10 * MIN));
  assert.equal(s.startedBy, 'supervisor');
  // CONTROL: the alive record itself now says this run, so reading it instead would give the start time
  assert.equal(JSON.parse(fs.readFileSync(rn._files.aliveFile(), 'utf8')).at, iso(NOW));
});

test('kosmos#12055: thisStart never hands back an older start\'s entry as this one\'s', () => {
  clean();
  fs.writeFileSync(rn._files.startsFile(), JSON.stringify({ starts: [{ at: iso(NOW - 60 * MIN), lastAliveAt: iso(NOW - 90 * MIN) }] }));
  rn.resetForTests();
  assert.equal(rn.thisStart(), null, 'no start in this process');
  // this start's entry not kept: only an older start is on record, and it must not stand in for this one
  start({ uptimeMin: 10 });
  assert.equal(rn.thisStart().at, iso(NOW), 'CONTROL: this start was kept, so the read below can fail');
  fs.writeFileSync(rn._files.startsFile(), JSON.stringify({ starts: [{ at: iso(NOW - 60 * MIN), lastAliveAt: iso(NOW - 90 * MIN) }] }));
  assert.equal(rn.thisStart(), null);
});

test('kosmos#12055: gather carries lastRun from the start entry, with local times and the boot comparison', () => {
  const entry = { at: iso(NOW), lastAliveAt: iso(NOW - 25 * MIN), bootAt: iso(NOW - 10 * MIN), startedBy: 'supervisor', note: 'written' };
  const lr = ar.lastRun({ restartnote: () => ({ thisStart: () => entry }) });
  assert.deepEqual(lr, {
    known: true,
    startedAt: entry.at, startedLocal: ar.localStamp(entry.at), startedBy: 'supervisor',
    lastAliveAt: entry.lastAliveAt, lastAliveLocal: ar.localStamp(entry.lastAliveAt), lastAliveUnusable: false,
    bootAt: entry.bootAt, bootLocal: ar.localStamp(entry.bootAt), aliveBeforeBoot: true,
  });
  // the board kept running: the last beat is after the boot
  assert.equal(ar.lastRun({ restartnote: () => ({ thisStart: () => ({ ...entry, bootAt: iso(NOW - 3 * 60 * MIN) }) }) }).aliveBeforeBoot, false);
  // a word the launcher never gives is unknown; a missing boot time leaves the comparison open
  const odd = ar.lastRun({ restartnote: () => ({ thisStart: () => ({ ...entry, startedBy: 'me', bootAt: 'garbage' }) }) });
  assert.equal(odd.startedBy, 'unknown');
  assert.equal(odd.bootAt, null);
  assert.equal(odd.aliveBeforeBoot, null);
  // a last-alive time after the start itself: a clock moved, so it is not a crash time
  const moved = ar.lastRun({ restartnote: () => ({ thisStart: () => ({ ...entry, lastAliveAt: iso(NOW + 5 * MIN) }) }) });
  assert.equal(moved.lastAliveAt, null);
  assert.equal(moved.lastAliveUnusable, true);
  assert.equal(moved.aliveBeforeBoot, null);
  // nothing to read, or a reader that throws: known false, never a throw
  assert.deepEqual(ar.lastRun({ restartnote: () => ({ thisStart: () => null }) }), { known: false });
  assert.deepEqual(ar.lastRun({ restartnote: () => ({ thisStart: () => ({ at: 'no' }) }) }), { known: false });
  assert.deepEqual(ar.lastRun({ restartnote: () => { throw new Error('x'); } }), { known: false });
});

test('kosmos#12055: gather reads the real restartnote by default, and an injected one for tests', () => {
  const others = { register: { survey: () => ({ ok: false }) }, storecheck: { report: () => ({ ran: false }) },
    messages: { record: () => ({ ok: false }) }, create: { disabledJobsResult: () => ({ ok: false }) } };
  // the default: the real module, after a real start in this sandbox
  clean();
  alive(NOW - 7 * MIN);
  start({ uptimeMin: 300 });
  const real = ar.gather(Object.assign({ platform: 'darwin' }, others));
  assert.equal(real.lastRun.known, true);
  assert.equal(real.lastRun.startedAt, iso(NOW));
  assert.equal(real.lastRun.lastAliveAt, iso(NOW - 7 * MIN));
  assert.equal(real.lastRun.aliveBeforeBoot, false);
  // CONTROL: with no start in this process the same default read is not known, so the arm above can fail
  rn.resetForTests();
  assert.equal(ar.gather(Object.assign({ platform: 'darwin' }, others)).lastRun.known, false);
  // injected
  const fake = { thisStart: () => ({ at: iso(NOW), lastAliveAt: null, bootAt: null, startedBy: 'person' }) };
  const out = ar.gather(Object.assign({ platform: 'darwin', restartnote: fake }, others));
  assert.equal(out.lastRun.known, true);
  assert.equal(out.lastRun.lastAliveAt, null);
});

const base = { version: '0.8.85', tasks: { windows: false }, agents: { known: true, on: [], off: [], missing: [] }, store: { ran: true, checked: true, looked: 1, damaged: 0, unread: 0, files: [] }, delivered: { known: true, last: null } };
const part = (o) => Object.assign({ known: true, startedAt: iso(NOW), startedLocal: '2026-12-31 13:00', startedBy: 'unknown', lastAliveAt: iso(NOW - 25 * MIN), lastAliveLocal: '2026-12-31 12:35', lastAliveUnusable: false, bootAt: iso(NOW - 10 * MIN), bootLocal: '2026-12-31 12:50', aliveBeforeBoot: true }, o || {});
const render = (lastRun) => words.renderLines(Object.assign({}, base, lastRun === undefined ? {} : { lastRun }));

test('kosmos#12055: the line follows the version line and names the crash time, the boot and the start', () => {
  const r = render(part());
  assert.equal(r.code, 0, 'a crash is information, not something wrong to fix');
  assert.equal(r.lines[0], 'Kosmos 0.8.85 is running and answered.');
  assert.equal(r.lines[1], 'Kosmos was last alive at 2026-12-31 12:35. The computer then restarted (it reports starting at 2026-12-31 12:50), and Kosmos started again at 2026-12-31 13:00.'
    + ' Kosmos notes this once a minute while it runs, so it stopped within about a minute after that time (later, if the computer was asleep then).');
  const kept = render(part({ aliveBeforeBoot: false, bootLocal: '2026-12-30 09:00' }));
  assert.match(kept.lines[1], /^Kosmos was last alive at 2026-12-31 12:35 and started again at 2026-12-31 13:00\. The computer reports no restart in between \(it last started at 2026-12-30 09:00\)\. If that is right, Kosmos stopped while the computer stayed on: a crash, an update, a switch to another Kosmos, signing out, or someone quitting it\. Kosmos notes/);
  // fast startup keeps a Windows computer's uptime across a shut down, so the clause is said there and only there
  const win = words.renderLines(Object.assign({}, base, { tasks: { windows: true, board: { known: true, registered: true, enabled: true }, watchdog: { known: true, registered: true, enabled: true } }, lastRun: part({ aliveBeforeBoot: false, bootLocal: '2026-12-30 09:00' }) }));
  assert.match(win.lines[1], / On Windows, shutting down with fast startup on does not count as a restart here\. Kosmos notes/);
  assert.doesNotMatch(kept.lines[1], /fast startup/);
  assert.doesNotMatch(render(part()).lines[1], /fast startup/, 'a restart the computer reports needs no such clause');
  const noBoot = render(part({ aliveBeforeBoot: null, bootAt: null, bootLocal: null }));
  assert.match(noBoot.lines[1], /^Kosmos was last alive at 2026-12-31 12:35 and started again at 2026-12-31 13:00\. Kosmos notes/);
  assert.doesNotMatch(noBoot.lines[1], /reports|restarted/, 'no boot time, so nothing is said about a restart of the computer');
});

test('kosmos#12055: who started it is never said, the raw time stands in for a missing local one, and every no-time branch', () => {
  // install/kosmos marks the installer's own starts as a person's, so the word is not shown as fact
  for (const by of ['person', 'supervisor', 'unknown']) assert.doesNotMatch(render(part({ startedBy: by })).lines[1], /started it|person|supervisor/);
  assert.match(render(part({ lastAliveLocal: null })).lines[1], new RegExp('^Kosmos was last alive at ' + iso(NOW - 25 * MIN).replace(/\./g, '\\.')));
  const none = render(part({ lastAliveAt: null, lastAliveLocal: null, aliveBeforeBoot: null }));
  assert.equal(none.code, 0);
  assert.equal(none.lines[1], 'Kosmos has no last-alive time from before this start (at 2026-12-31 13:00). On a Mac or Linux the record is removed when Kosmos is stopped on purpose (kosmos stop, kosmos restart, or an update, which runs them); otherwise this is the first start Kosmos recorded here, or the record could not be read.');
  const moved = render(part({ lastAliveAt: null, lastAliveLocal: null, lastAliveUnusable: true, aliveBeforeBoot: null }));
  assert.match(moved.lines[1], /^The last time Kosmos noted it was alive is later than this start \(at 2026-12-31 13:00\), so this computer's clock moved and that time is not given\.$/);
});

test('kosmos#12055: a part that could not be read is said and leaves the code alone; an older board sends none and nothing changes', () => {
  const unread = render({ known: false });
  assert.equal(unread.code, 0, 'an unread last-alive time is not something a person checks after a restart');
  assert.equal(unread.lines[1], 'Kosmos could not read when it was last alive before this start.');
  assert.equal(render(null).lines[1], 'Kosmos could not read when it was last alive before this start.', 'a part of the wrong shape is not read');
  const old = render(undefined);
  assert.equal(old.code, 0);
  assert.ok(!old.lines.some((l) => /last alive/.test(l)), 'an older board\'s answer gained a line');
  // CONTROL: the same answer with the part does carry it, so the check above can fail
  assert.ok(render(part()).lines.some((l) => /last alive/.test(l)));
  // another part's verdict is untouched by it
  assert.equal(words.renderLines(Object.assign({}, base, { lastRun: { known: false }, agents: { known: true, on: [], off: [], missing: ['Bo'] } })).code, 1);
});
