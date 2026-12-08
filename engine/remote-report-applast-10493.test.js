'use strict';
require('../test-support/tmpscope'); // kosmos#4273: this file's temp dirs, removed when it exits

/**
 * kosmos#10493: the board's standing report carries `appLast`, how the Mac app's last run ended, read
 * from the app's record in the Kosmos home. Fixed values only. No record, or one without a valid exit,
 * sends nothing, so a board whose app predates the record reports exactly as before.
 *
 *   node --test engine/remote-report-applast-10493.test.js
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const report = require('./remote-report');
const { skipOnWin32 } = require('../test-support/skip-on-win32');

const NOW = Date.UTC(2026, 11, 8, 14, 40);          // 2026-12-08 14:40 UTC
const AT = Date.UTC(2026, 11, 8, 4, 43) / 1000;      // a whole minute, before NOW

function fakeRemote(dir) {
  return {
    supervisorState: () => 'alive', lastTunnelFailure: () => null, dialingForMs: () => null,
    stateDirIsCustom: () => false, holdsKey: () => true,
    read: () => ({ ok: true, on: true }), status: () => ({ state: 'up', because: null }),
    stateDir: () => dir, restartCount: () => 0,
  };
}
function dir() { return fs.mkdtempSync(path.join(os.tmpdir(), 'aw-applast-')); }
const FULL = { exit: 'unclean', main: 'stalled-30s', page: 'ok', window: 'other', sinceWake: 'under-1m', at: AT };
function built(extra) {
  return report.build({ remote: fakeRemote(dir()), appVersion: '0.8.53', now: () => NOW, ...extra });
}

test('the fixed lists are the ones the app and the coordinator are pinned to', () => {
  assert.equal(report.APP_LAST_FILE, 'app-last.json');
  assert.deepEqual(report.APP_LAST_VALUES, {
    exit: ['clean', 'unclean'],
    main: ['ok', 'stalled-5s', 'stalled-30s', 'stalled-120s'],
    page: ['ok', 'stalled'],
    window: ['own', 'other'],
    sinceWake: ['under-1m', 'under-10m', 'later', 'none'],
  });
});

test('a valid record comes through whole, beside the fields the report always had', () => {
  const r = built({ appLastText: JSON.stringify(FULL) });
  assert.deepEqual(r.appLast, FULL);
  assert.equal(r.tunnel, 'running');
  assert.equal(r.app, '0.8.53');
  assert.ok(JSON.parse(JSON.stringify(r)).appLast, 'it is serialised with the report');
});

test('no record sends no appLast, and the rest of the report is unchanged (control)', () => {
  const without = built({ appLastText: null });
  const withIt = built({ appLastText: JSON.stringify(FULL) });
  assert.equal('appLast' in without, false);
  const { appLast, ...rest } = withIt;
  assert.ok(appLast);
  assert.deepEqual(rest, without);
});

test('an exit off its list, or missing, sends nothing at all', () => {
  for (const exit of ['crashed', 'CLEAN', '', null, 1]) {
    assert.equal('appLast' in built({ appLastText: JSON.stringify({ ...FULL, exit }) }), false, String(exit));
  }
  const { exit, ...noExit } = FULL;
  assert.equal('appLast' in built({ appLastText: JSON.stringify(noExit) }), false);
  assert.equal(built({ appLastText: JSON.stringify({ ...FULL, exit: 'clean' }) }).appLast.exit, 'clean', 'control');
});

test('any other field off its list reads unknown, and no other text gets through', () => {
  const odd = { ...FULL, main: 'stalled-9s', page: 'my-laptop.local', window: { x: 1 }, sinceWake: 'under-1m ' };
  const r = built({ appLastText: JSON.stringify(odd) }).appLast;
  assert.deepEqual(r, { exit: 'unclean', main: 'unknown', page: 'unknown', window: 'unknown', sinceWake: 'unknown', at: AT });
  const extra = built({ appLastText: JSON.stringify({ ...FULL, host: 'my-laptop.local', note: 'free text' }) }).appLast;
  assert.deepEqual(Object.keys(extra).sort(), ['at', 'exit', 'main', 'page', 'sinceWake', 'window']);
});

test('at is kept only as a whole minute from 2026 to an hour past now', () => {
  const at = (v) => built({ appLastText: JSON.stringify({ ...FULL, at: v }) }).appLast.at;
  assert.equal(at(AT), AT, 'control');
  assert.equal(at(AT + 1), null, 'not a whole minute');
  assert.equal(at(Date.UTC(2025, 11, 31, 23, 0) / 1000), null, 'before 2026');
  assert.equal(at(NOW / 1000 + 3600), NOW / 1000 + 3600, 'an hour past now is the edge');
  assert.equal(at(NOW / 1000 + 3660), null, 'past it');
  assert.equal(at(String(AT)), null, 'a string');
  assert.equal(at(AT + 0.5), null, 'a fraction');
});

test('text that is not a JSON object sends nothing', () => {
  for (const t of ['', 'not json', '[]', '"unclean"', 'null', '{"exit":"unclean"']) {
    assert.equal('appLast' in built({ appLastText: t }), false, JSON.stringify(t));
  }
});

test('read from the Kosmos home: the file is read, a missing one sends nothing, an oversized one is refused', () => {
  const home = dir();
  assert.equal('appLast' in built({ appLastRoot: home }), false, 'no file yet');
  fs.writeFileSync(path.join(home, 'app-last.json'), JSON.stringify(FULL));
  assert.deepEqual(built({ appLastRoot: home }).appLast, FULL);
  // Valid JSON throughout (trailing spaces parse), so only the size cap can refuse it.
  fs.writeFileSync(path.join(home, 'app-last.json'), JSON.stringify(FULL) + ' '.repeat(5000));
  assert.equal('appLast' in built({ appLastRoot: home }), false, 'over 4096 bytes');
});

test('on a Mac the record is read from the installed Kosmos home; a board not installed, or not on a Mac, reads none', () => {
  const home = dir();
  fs.writeFileSync(path.join(home, 'app-last.json'), JSON.stringify(FULL));
  assert.deepEqual(built({ platform: 'darwin', installRoot: () => home }).appLast, FULL, 'the installed home is read');
  assert.equal('appLast' in built({ platform: 'darwin', installRoot: () => null }), false, 'not installed: nothing read');
  for (const platform of ['linux', 'win32']) {
    assert.equal('appLast' in built({ platform, installRoot: () => home }), false, platform + ': the app is Mac only');
  }
});

test('a folder at the path is not read', () => {
  const home = dir();
  fs.mkdirSync(path.join(home, 'app-last.json'));
  assert.equal('appLast' in built({ appLastRoot: home }), false);
});

test('a FIFO at the path is opened without blocking and sends nothing', { skip: skipOnWin32('mkfifo makes a POSIX named pipe, which Windows has no such file for') }, () => {
  const cp = require('node:child_process');
  const home = dir();
  cp.execFileSync('mkfifo', [path.join(home, 'app-last.json')]);
  // In a child with a timeout: a plain open of a FIFO blocks the whole process, so only a child can fail by name.
  const code = 'const r = require(' + JSON.stringify(path.join(__dirname, 'remote-report.js')) + ').build({ remote: '
    + '{ supervisorState: () => "alive", read: () => ({ ok: true, on: true }), status: () => ({ state: "up" }), '
    + 'stateDir: () => "/nonexistent", restartCount: () => 0 }, appLastRoot: ' + JSON.stringify(home) + ' });'
    + 'process.stdout.write(JSON.stringify({ built: !!r, has: !!(r && "appLast" in r) }));';
  const out = cp.spawnSync(process.execPath, ['-e', code], { timeout: 10000, encoding: 'utf8' });
  assert.equal(out.error, undefined, 'the read did not hang');
  assert.deepEqual(JSON.parse(out.stdout), { built: true, has: false });
});

test('a symlink at the path is not followed', { skip: skipOnWin32('a symlink needs a privilege Windows runners do not grant') }, () => {
  const home = dir();
  const real = path.join(dir(), 'elsewhere.json');
  fs.writeFileSync(real, JSON.stringify(FULL));
  fs.symlinkSync(real, path.join(home, 'app-last.json'));
  assert.equal('appLast' in built({ appLastRoot: home }), false);
  fs.unlinkSync(path.join(home, 'app-last.json'));
  fs.writeFileSync(path.join(home, 'app-last.json'), JSON.stringify(FULL));
  assert.deepEqual(built({ appLastRoot: home }).appLast, FULL, 'control: a regular file is read');
});

test('with no root or installRoot given, build() reads through installroot.installRoot(), as the real callers do', () => {
  const ir = require('./installroot');
  const home = dir();
  fs.writeFileSync(path.join(home, 'app-last.json'), JSON.stringify(FULL));
  const real = ir.installRoot;
  ir.installRoot = () => home;
  try {
    assert.deepEqual(built({ platform: 'darwin' }).appLast, FULL);
  } finally { ir.installRoot = real; }
});

test('the value lists cannot be widened by a caller', () => {
  assert.throws(() => { report.APP_LAST_VALUES.exit.push('crashed'); }, TypeError);
  assert.throws(() => { report.APP_LAST_VALUES.extra = ['x']; }, TypeError);
  assert.equal('appLast' in built({ appLastText: JSON.stringify({ ...FULL, exit: 'crashed' }) }), false);
});
