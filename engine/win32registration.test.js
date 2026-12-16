'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#10482: engine/win32registration.js, the board's half of "after an in-app update, the Start menu entry, the Apps
 * entry and the Path entry for `kosmos` are refreshed without the person opening Kosmos.exe". Every outside thing is a
 * seam (platform, owner, bundle root, the Kosmos.exe call), so this runs on any computer. The launcher's half
 * (--refresh-registration) is tools.win-registration-10482.test.js.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const cp = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const reg = require('./win32registration');

const ROOT = 'C:\\Users\\sam\\AppData\\Local\\Programs\\Kosmos';
const DONE = JSON.stringify({ done: true, shortcut: null, entry: null, path: null });

function seams(over) {
  const calls = [];
  const logs = [];
  const o = Object.assign({
    platform: 'win32',
    env: { USERPROFILE: 'C:\\Users\\sam' },
    ownerRefusal: () => null,
    bundleRoot: () => ROOT,
    exists: () => true,
    knowsFlag: () => true,
    log: (s) => logs.push(s),
    run: (file, args, opt, cb) => { calls.push({ file, args, opt }); setImmediate(() => cb(null, DONE)); },
  }, over || {});
  return { o, calls, logs };
}

test('#10482: the board that owns the install runs its own Kosmos.exe --refresh-registration once, bounded and hidden', async () => {
  const { o, calls, logs } = seams();
  const got = await reg.atStart(o);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].file, ROOT + '\\Kosmos.exe');
  assert.deepEqual(calls[0].args, ['--refresh-registration']);
  assert.equal(calls[0].opt.timeout, reg.RUN_TIMEOUT_MS, 'the step has a time bound');
  assert.equal(calls[0].opt.windowsHide, true);
  assert.equal(calls[0].opt.env[reg.RUNNING_ENV], '1', 'the Kosmos.exe run is not marked, so a board it started could run it again');
  assert.equal(calls[0].opt.env.USERPROFILE, 'C:\\Users\\sam', 'the rest of the environment is passed on');
  assert.deepEqual(got, { ran: true, answer: { done: true, shortcut: null, entry: null, path: null } });
  assert.ok(logs.some((l) => l.includes('refreshed its Start menu entry, Apps entry and Path for ' + ROOT)), logs.join(' | '));
});

test('#10482: each problem the launcher reports goes to board.log in its own words', async () => {
  const answer = JSON.stringify({ done: true, shortcut: 'access denied', entry: null, path: 'the Path is too long' });
  const { o, logs } = seams({ run: (f, a, opt, cb) => setImmediate(() => cb(null, answer)) });
  const got = await reg.atStart(o);
  assert.equal(got.ran, true);
  assert.deepEqual(logs, [
    'Kosmos could not update its Start menu shortcut: access denied',
    'Kosmos could not add its kosmos command to your Path: the Path is too long',
  ]);
});

test('#10482: a refusal from the launcher (not a build, an unsafe folder) is logged with its reason', async () => {
  const answer = JSON.stringify({ done: false, reason: 'other people on this computer can change it' });
  const { o, logs } = seams({ run: (f, a, opt, cb) => setImmediate(() => cb(null, answer)) });
  const got = await reg.atStart(o);
  assert.deepEqual(got, { ran: true, answer: { done: false, reason: 'other people on this computer can change it' } });
  assert.equal(logs.length, 1);
  assert.match(logs[0], /did not refresh .* other people on this computer can change it\.$/);
});

test('#10482: nothing is started off Windows, under its own step, for a board that does not own the install, a source checkout, or a missing Kosmos.exe', async () => {
  for (const [label, over] of [
    ['a Mac or Linux board', { platform: 'darwin' }],
    ['a board started by the step itself', { env: { [reg.RUNNING_ENV]: '1' } }],
    ['a sandboxed or throwaway board', { ownerRefusal: () => 'This board does not own its install.' }],
    ['a source checkout (no bundle root)', { bundleRoot: () => null }],
    ['a bundle root that throws', { bundleRoot: () => { throw new Error('boom'); } }],
    ['no Kosmos.exe in the folder', { exists: () => false }],
    ['a Kosmos.exe older than the flag', { knowsFlag: () => false }],
  ]) {
    const { o, calls } = seams(over);
    const got = await reg.atStart(o);
    assert.equal(calls.length, 0, label + ': Kosmos.exe was run');
    assert.equal(got.ran, false, label);
  }
});

/* The real error execFile gives when its time limit stops a child, not a hand-made one: a hand-built
   { code: 'ETIMEDOUT' } is not what node produces (it is killed: true, a signal and code null). */
function realTimeoutError() {
  return new Promise((resolve) => {
    cp.execFile(process.execPath, ['-e', 'setTimeout(() => {}, 20000)'], { timeout: 100, windowsHide: true }, (err) => resolve(err));
  });
}

test('#10482: a run stopped by its time limit says so, read from execFile\'s real error', async () => {
  const err = await realTimeoutError();
  assert.ok(err && err.killed === true, 'the fixture is not a real time-limit kill: ' + JSON.stringify(err && { killed: err.killed, code: err.code, signal: err.signal }));
  const { o, logs } = seams({ run: (f, a, opt, cb) => setImmediate(() => cb(err, '')) });
  assert.deepEqual(await reg.atStart(o), { ran: true, answer: null });
  assert.match(logs.join(' | '), /could not refresh its registration \(it did not finish within 30 s and was stopped\)/);
});

test('#10482: an owner check that throws starts nothing and says so in board.log (it would otherwise turn the step off unseen)', async () => {
  const { o, calls, logs } = seams({ ownerRefusal: () => { throw new Error('boom'); } });
  assert.deepEqual(await reg.atStart(o), { ran: false, answer: null });
  assert.equal(calls.length, 0);
  assert.match(logs.join(' | '), /could not tell whether this board owns its install \(boom\)/);
});

test('#10482: a seam that throws synchronously (the exe check, the flag read) still resolves: a rejection would end the board', async () => {
  for (const [label, over] of [
    ['the exe check throws', { exists: () => { throw new Error('EBUSY'); } }],
    ['the flag read throws synchronously', { knowsFlag: () => { throw new Error('EACCES'); } }],
  ]) {
    const { o, calls } = seams(over);
    const got = await reg.atStart(o);   // a rejection fails this test
    assert.equal(got.ran, false, label);
    assert.equal(calls.length, 0, label + ': Kosmos.exe was run');
  }
  // A log that throws is swallowed where it is written, so the step still runs and still resolves.
  const { o, calls } = seams({ log: () => { throw new Error('log down'); } });
  assert.equal((await reg.atStart(o)).ran, true);
  assert.equal(calls.length, 1);
});

test('#10482: a failed, unreadable or throwing run is logged and never rejects', async () => {
  {
    const { o, logs } = seams({ run: (f, a, opt, cb) => setImmediate(() => cb(Object.assign(new Error('spawn'), { code: 'ENOENT' }), '')) });
    assert.deepEqual(await reg.atStart(o), { ran: true, answer: null });
    assert.match(logs.join(' | '), /could not refresh its registration \(ENOENT\)/);
  }
  {
    const { o, logs } = seams({ run: (f, a, opt, cb) => setImmediate(() => cb(Object.assign(new Error('exit'), { code: 3 }), '')) });
    await reg.atStart(o);
    assert.match(logs.join(' | '), /\(it exited with code 3\)/);
  }
  {
    const { o, logs } = seams({ run: (f, a, opt, cb) => setImmediate(() => cb(null, 'not json')) });
    assert.deepEqual(await reg.atStart(o), { ran: true, answer: null });
    assert.match(logs.join(' | '), /could not read the answer/);
  }
  {
    const { o, logs } = seams({ run: () => { throw new Error('spawn EPERM'); } });
    assert.deepEqual(await reg.atStart(o), { ran: false, answer: null });
    assert.match(logs.join(' | '), /spawn EPERM/);
  }
});

test('#10482: readAnswer takes only the launcher shape', () => {
  assert.equal(reg.readAnswer(''), null);
  assert.equal(reg.readAnswer('[]'), null);
  assert.equal(reg.readAnswer('{"done":"yes"}'), null);
  assert.deepEqual(reg.readAnswer('{"done":false}'), { done: false, reason: 'no reason given' });
  assert.deepEqual(reg.readAnswer(' {"done":true,"shortcut":"","entry":7,"path":"x"}\r\n'), { done: true, shortcut: null, entry: null, path: 'x' });
});

test('#10482: knowsFlag reads the flag from the file as UTF-16 (a .NET string literal), and a file without it says no', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-reg-10482-'));
  const withFlag = path.join(dir, 'new.exe');
  const without = path.join(dir, 'old.exe');
  fs.writeFileSync(withFlag, Buffer.concat([Buffer.from('MZ....'), Buffer.from(reg.FLAG, 'utf16le'), Buffer.from('....')]));
  fs.writeFileSync(without, Buffer.concat([Buffer.from('MZ....'), Buffer.from(reg.FLAG, 'utf8'), Buffer.from('--check-run-folder', 'utf16le')]));
  assert.equal(await reg.knowsFlag(withFlag), true);
  assert.equal(await reg.knowsFlag(without), false, 'a plain-ASCII spelling, or another flag, is not the launcher knowing it');
  assert.equal(await reg.knowsFlag(path.join(dir, 'missing.exe')), false);
});
