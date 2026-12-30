'use strict';
/**
 * kosmos#2958: every board start is kept with why it made no restart note, and the first minute the remote tunnel was up
 * after it. engine/restartnote.js.
 *
 *   node --test engine/restartnote-2958.test.js
 */
require('../test-support/tmpscope');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-restartnote-2958-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(process.env.AGENT_WORKFORCE_DATA, 'launch-jobs');   // kosmos#10167
const rn = require('./restartnote');

const MIN = 60 * 1000;
const NOW = Date.parse('2026-12-22T21:56:00Z');
const at = (msAgo) => new Date(NOW - msAgo).toISOString();
const up = (minutes) => minutes * 60;

function clean() {
  fs.rmSync(path.dirname(rn._files.aliveFile()), { recursive: true, force: true });
  fs.mkdirSync(path.dirname(rn._files.aliveFile()), { recursive: true });
  rn.resetForTests();
}
const alive = (msAgo) => fs.writeFileSync(rn._files.aliveFile(), JSON.stringify({ at: at(msAgo) }));
const note = () => { try { return JSON.parse(fs.readFileSync(rn._files.noteFile(), 'utf8')); } catch { return null; } };
const last = () => rn.startsOf().slice(-1)[0];

test('#2958: whyNoNote names the first failed test, and is null exactly when noteFor makes a note', () => {
  const base = { now: NOW, uptimeSec: up(2), lastAliveAt: at(3 * MIN), startedBy: 'supervisor' };
  const cases = [
    [{}, null],
    [{ uptimeSec: -1 }, 'no-clock'],
    [{ now: NaN }, 'no-clock'],
    [{ lastAliveAt: null }, 'no-last-alive'],
    [{ startedBy: 'person' }, 'started-by-person'],
    [{ lastAliveAt: at(1 * MIN) }, 'no-restart'],
    [{ lastAliveAt: at(40 * MIN) }, 'not-running-at-boot'],
    [{ uptimeSec: up(30), lastAliveAt: at(31 * MIN), startedBy: undefined }, 'started-late'],
    [{ uptimeSec: up(30), lastAliveAt: at(31 * MIN) }, null],   // the supervisor's word: late is still a note
  ];
  for (const [change, want] of cases) {
    const args = { ...base, ...change };
    assert.equal(rn.whyNoNote(args), want, JSON.stringify(change));
    assert.equal(rn.noteFor(args) === null, want !== null, 'noteFor agrees for ' + JSON.stringify(change));
  }
});

test('#2958: a start that makes a note is kept as written; one that makes none is kept with why', () => {
  clean();
  alive(3 * MIN);
  rn.atStart({ now: () => NOW, mono: () => 0, uptime: () => up(2), startedBy: 'supervisor' });
  assert.ok(note(), 'control: this start made a note');
  assert.deepEqual(last(), { at: at(0), bootAt: at(2 * MIN), startedBy: 'supervisor', lastAliveAt: at(3 * MIN), note: 'written' });

  // The shape of the unrecorded restart: the board's last beat was long before the boot, so no note, and now a reason.
  clean();
  alive(40 * MIN);
  rn.atStart({ now: () => NOW, mono: () => 0, uptime: () => up(2), startedBy: 'supervisor' });
  assert.equal(note(), null, 'no note for a board that was not running at the boot');
  assert.equal(last().note, 'not-running-at-boot');
  assert.equal(last().lastAliveAt, at(40 * MIN));

  clean();
  rn.atStart({ now: () => NOW, mono: () => 0, uptime: () => up(2), startedBy: 'whoever' });
  assert.deepEqual({ by: last().startedBy, alive: last().lastAliveAt, why: last().note }, { by: 'unknown', alive: null, why: 'no-last-alive' });
});

test('#2958: the starts kept are the last STARTS_MAX, oldest first', () => {
  clean();
  for (let i = 0; i < rn.STARTS_MAX + 5; i++) rn.atStart({ now: () => NOW + i * MIN, uptime: () => up(60 + i), startedBy: 'person' });
  const all = rn.startsOf();
  assert.equal(all.length, rn.STARTS_MAX);
  assert.equal(all[0].at, new Date(NOW + 5 * MIN).toISOString());
  assert.equal(all[all.length - 1].at, new Date(NOW + (rn.STARTS_MAX + 4) * MIN).toISOString());
});

test('#2958: the first minute the tunnel is up is kept on the start and on its note, once', () => {
  clean();
  assert.equal(rn.noteRemote({ state: 'up' }, NOW), null, 'before any start: nothing to keep');
  alive(3 * MIN);
  rn.atStart({ now: () => NOW, mono: () => 0, uptime: () => up(2), startedBy: 'supervisor' });
  assert.equal(rn.noteRemote({ state: 'connecting' }, NOW + 1 * MIN, 1 * MIN), null, 'not up yet, inside the window: wait');
  assert.equal(last().remoteUpAt, undefined);
  assert.deepEqual(rn.noteRemote({ state: 'up' }, NOW + 2 * MIN, 2 * MIN), { remoteUpAt: new Date(NOW + 2 * MIN).toISOString() });
  assert.equal(last().remoteUpAt, new Date(NOW + 2 * MIN).toISOString());
  assert.equal(note().remoteUpAt, new Date(NOW + 2 * MIN).toISOString());
  assert.equal(rn.noteRemote({ state: 'up' }, NOW + 3 * MIN, 3 * MIN), null, 'kept once');
  assert.equal(last().remoteUpAt, new Date(NOW + 2 * MIN).toISOString());
});

test('#2958: a tunnel not up within the window keeps the state it was in; an unknown word is kept as unknown', () => {
  clean();
  alive(40 * MIN);
  rn.atStart({ now: () => NOW, mono: () => 0, uptime: () => up(2), startedBy: 'supervisor' });
  assert.equal(rn.noteRemote({ state: 'off' }, NOW + rn.WINDOW_MS, rn.WINDOW_MS), null, 'at the window edge: still waiting');
  rn.noteRemote({ state: 'off' }, NOW + rn.WINDOW_MS + MIN, rn.WINDOW_MS + MIN);
  assert.deepEqual({ by: last().remoteNotUpBy, st: last().remoteState, up: last().remoteUpAt },
    { by: new Date(NOW + rn.WINDOW_MS + MIN).toISOString(), st: 'off', up: undefined });
  assert.equal(note(), null, 'no note is made by the remote line');

  clean();
  rn.atStart({ now: () => NOW, mono: () => 0, uptime: () => up(2), startedBy: 'supervisor' });
  rn.noteRemote({ state: 'nonsense<b>' }, NOW + rn.WINDOW_MS + MIN, rn.WINDOW_MS + MIN);
  assert.equal(last().remoteState, 'unknown');
});

test('#2958: only this start\'s entry is changed, never an older one', () => {
  clean();
  rn.atStart({ now: () => NOW - 60 * MIN, uptime: () => up(200), startedBy: 'person' });
  rn.atStart({ now: () => NOW, mono: () => 0, uptime: () => up(2), startedBy: 'person' });
  rn.noteRemote({ state: 'up' }, NOW + MIN, MIN);
  const [older, mine] = rn.startsOf();
  assert.equal(older.remoteUpAt, undefined);
  assert.equal(mine.remoteUpAt, new Date(NOW + MIN).toISOString());
});

test('#2958: a later start never writes its remote line onto an earlier start\'s note', () => {
  clean();
  alive(3 * MIN);
  rn.atStart({ now: () => NOW, mono: () => 0, uptime: () => up(2), startedBy: 'supervisor' });
  assert.ok(note(), 'control: the first start made a note');
  // Kosmos restarts by itself five minutes later: the computer did not, so no note, and the first note stays.
  rn.atStart({ now: () => NOW + 5 * MIN, mono: () => 0, uptime: () => up(30), startedBy: 'supervisor' });
  assert.equal(last().note, 'no-restart');
  rn.noteRemote({ state: 'up' }, NOW + 6 * MIN, 1 * MIN);
  assert.equal(last().remoteUpAt, new Date(NOW + 6 * MIN).toISOString(), 'the second start keeps its own line');
  assert.equal(note().remoteUpAt, undefined, 'the first start\'s note is left alone');
});

test('#2958: each start opens its own remote line, after an earlier start has settled', () => {
  clean();
  rn.atStart({ now: () => NOW, mono: () => 0, uptime: () => up(200), startedBy: 'person' });
  rn.noteRemote({ state: 'up' }, NOW + MIN, MIN);
  assert.equal(rn.remotePending(), false, 'the first start is settled');
  rn.atStart({ now: () => NOW + 10 * MIN, mono: () => 0, uptime: () => up(2), startedBy: 'person' });
  assert.equal(rn.remotePending(), true, 'a new start is open again');
  rn.noteRemote({ state: 'up' }, NOW + 11 * MIN, MIN);
  assert.equal(last().remoteUpAt, new Date(NOW + 11 * MIN).toISOString());
});

test('#2958: the window is timed on the steady clock, so a wall clock moved forward does not end it', () => {
  clean();
  rn.atStart({ now: () => NOW, mono: () => 0, uptime: () => up(2), startedBy: 'supervisor' });
  // The wall clock jumps an hour (corrected at boot) while only two steady minutes pass: still waiting.
  assert.equal(rn.noteRemote({ state: 'connecting' }, NOW + 60 * MIN, 2 * MIN), null);
  assert.equal(rn.remotePending(), true);
});

test('#2958: a last-alive time kept as a number is recorded as a time, and a note that could not be saved is not "written"', () => {
  clean();
  fs.writeFileSync(rn._files.aliveFile(), JSON.stringify({ at: NOW - 3 * MIN }));
  rn.atStart({ now: () => NOW, mono: () => 0, uptime: () => up(2), startedBy: 'supervisor' });
  assert.deepEqual({ alive: last().lastAliveAt, why: last().note }, { alive: at(3 * MIN), why: 'written' });

  clean();
  alive(3 * MIN);
  fs.mkdirSync(rn._files.noteFile());   // a folder where the note goes, so saving it fails
  rn.atStart({ now: () => NOW, mono: () => 0, uptime: () => up(2), startedBy: 'supervisor' });
  assert.equal(last().note, 'not-saved');
});

test('#2958: a last-alive time no Date can hold makes no note and stops nothing: the beat still replaces the file', () => {
  for (const bad of [1e20, -1e20]) {
    clean();
    fs.writeFileSync(rn._files.aliveFile(), JSON.stringify({ at: bad }));
    rn.atStart({ now: () => NOW, mono: () => 0, uptime: () => up(2), startedBy: 'supervisor' });
    assert.equal(note(), null, bad + ': no note');
    assert.equal(last().lastAliveAt, null, bad + ': kept as no time');
    assert.equal(JSON.parse(fs.readFileSync(rn._files.aliveFile(), 'utf8')).at, at(0), bad + ': the beat rewrote the alive file');
  }
});

test('#2958: the window counts from this start on the steady clock, not from zero', () => {
  clean();
  rn.atStart({ now: () => NOW, mono: () => 100 * MIN, uptime: () => up(2), startedBy: 'supervisor' });
  assert.equal(rn.noteRemote({ state: 'off' }, NOW + 2 * MIN, 102 * MIN), null, 'two steady minutes after the start: still waiting');
  rn.noteRemote({ state: 'off', because: 'the switch is off' }, NOW + 16 * MIN, 116 * MIN);
  assert.deepEqual({ st: last().remoteState, why: last().remoteBecause }, { st: 'off', why: 'switch-off' });
});

test('#2958: the tunnel\'s reason is kept as a fixed word, never its sentence: no address or path reaches the files', () => {
  const cases = [
    ['waiting for the code sent to someone@example.com', 'awaiting-code'],
    ['waiting for the sign-in in Settings', 'awaiting-signin'],
    ['could not start the connection: spawn /Users/someone/Kosmos/bin/tunnel ENOENT', 'other'],
  ];
  for (const [because, word] of cases) {
    clean();
    alive(3 * MIN);
    rn.atStart({ now: () => NOW, mono: () => 0, uptime: () => up(2), startedBy: 'supervisor' });
    rn.noteRemote({ state: 'connecting', because }, NOW + 16 * MIN, 16 * MIN);
    assert.equal(last().remoteBecause, word, because);
    assert.equal(note().remoteBecause, word, 'the note too: ' + because);
    for (const f of [rn._files.startsFile(), rn._files.noteFile()]) {
      const text = fs.readFileSync(f, 'utf8');
      assert.ok(!text.includes('@') && !text.includes('/Users/'), path.basename(f) + ' keeps no address or path: ' + because);
    }
  }
});

test('#2958: a damaged start record reads as none, keeps only well-formed entries, and is replaced', () => {
  for (const text of ['x', '[]', JSON.stringify({ starts: [null, 5, {}, { at: 7 }, { at: '2026-12-01T00:00:00.000Z' }] })]) {
    clean();
    fs.writeFileSync(rn._files.startsFile(), text);
    rn.atStart({ now: () => NOW, mono: () => 0, uptime: () => up(2), startedBy: 'person' });
    const all = rn.startsOf();
    assert.ok(all.every((e) => e && typeof e.at === 'string'), 'only entries with a time: ' + text);
    assert.equal(all[all.length - 1].at, at(0), 'this start is kept: ' + text);
  }
});

test('#2958: waiting for Allow is not up: the start keeps waiting inside the window', () => {
  clean();
  rn.atStart({ now: () => NOW, mono: () => 0, uptime: () => up(2), startedBy: 'supervisor' });
  assert.equal(rn.noteRemote({ state: 'waiting-allow' }, NOW + 2 * MIN, 2 * MIN), null);
  assert.equal(last().remoteUpAt, undefined);
  assert.equal(rn.remotePending(), true);
});

test('#2958: an uptime that cannot be true keeps no boot time', () => {
  for (const bad of [-5, NaN]) {
    clean();
    rn.atStart({ now: () => NOW, mono: () => 0, uptime: () => bad, startedBy: 'supervisor' });
    assert.equal(last().bootAt, null, String(bad));
  }
  clean();
  rn.atStart({ now: () => NOW, mono: () => 0, uptime: () => 120, startedBy: 'supervisor' });
  assert.equal(last().bootAt, new Date(NOW - 120000).toISOString(), 'control: a real uptime keeps the boot time');
});
