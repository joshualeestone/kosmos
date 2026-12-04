'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#9450: on Windows a read that opens a commitments record while a writer renames over it is refused (a sharing
 * violation), though the file is whole before and after. Read once, a holding agent read "unknown" for that poll, and
 * engine/commitments.test.js's racing test counted it as torn (1 in 73085 reads on the hosted runner, 12-02). The read
 * now retries briefly on win32 only. These drive the read with a refusal on demand, on any platform.
 *
 *   node --test engine/commitments-winread-9450.test.js
 */

const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-commitments-9450-'));
process.env.AGENT_WORKFORCE_DATA = TMP;

const test = require('node:test');
const assert = require('node:assert/strict');
const c = require('./commitments');

test.after(() => { c.setReadForTests(); fs.rmSync(TMP, { recursive: true, force: true }); });

const ITEMS = [
  { what: 'answer the person', id: 'w1', createdAt: new Date().toISOString(), source: 'agent' },
  { what: 'finish the page', id: 'w2', createdAt: new Date().toISOString(), source: 'agent' },
];

/* A read refused `n` times with `code`, then the real read. Counts the attempts and records each pause. */
function refusing(n, code) {
  const seen = { attempts: 0, pauses: [] };
  const read = (file) => {
    seen.attempts++;
    if (seen.attempts <= n) { const e = new Error(code + ': refused'); e.code = code; throw e; }
    return fs.readFileSync(file, 'utf8');
  };
  return { seen, read, pause: (ms) => seen.pauses.push(ms) };
}

test('the record reads as written (control: no refusal, any platform)', () => {
  c.setReadForTests();
  c.report('steady', ITEMS);
  const got = c.read('steady');
  assert.notEqual(got.state, c.STATE.UNKNOWN, got.because);
  assert.equal(got.commitments.length, 2);
});

for (const code of ['EPERM', 'EBUSY', 'EACCES']) {
  test(`win32: one ${code} while a writer renames is ridden out, and the agent's two commitments read`, (t) => {
    c.report('racing-' + code.toLowerCase(), ITEMS);
    const r = refusing(1, code);
    c.setReadForTests({ platform: 'win32', read: r.read, pause: r.pause });
    t.after(() => c.setReadForTests());
    const got = c.read('racing-' + code.toLowerCase());
    assert.notEqual(got.state, c.STATE.UNKNOWN, 'read unknown: ' + got.because);
    assert.equal(got.commitments.length, 2);
    assert.equal(r.seen.attempts, 2);
    assert.deepEqual(r.seen.pauses, [5]);
  });
}

test('win32: two refusals, then the read, still reads (the third and last try)', (t) => {
  c.report('twice', ITEMS);
  const r = refusing(2, 'EPERM');
  c.setReadForTests({ platform: 'win32', read: r.read, pause: r.pause });
  t.after(() => c.setReadForTests());
  const got = c.read('twice');
  assert.equal(got.commitments.length, 2, got.because);
  assert.equal(r.seen.attempts, 3);
  assert.deepEqual(r.seen.pauses, [5, 10]);
});

test('win32: still refused after three tries is a real refusal: unknown, "could not be opened", never clear or empty', (t) => {
  c.report('locked', ITEMS);
  const r = refusing(99, 'EPERM');
  c.setReadForTests({ platform: 'win32', read: r.read, pause: r.pause });
  t.after(() => c.setReadForTests());
  const got = c.read('locked');
  assert.equal(got.state, c.STATE.UNKNOWN);
  assert.match(got.because, /could not be opened/);
  assert.equal(r.seen.attempts, 3);
  assert.deepEqual(r.seen.pauses, [5, 10]);
});

test('win32: a failure that is not a sharing refusal is not retried', (t) => {
  c.report('notshared', ITEMS);
  const r = refusing(99, 'EMFILE');
  c.setReadForTests({ platform: 'win32', read: r.read, pause: r.pause });
  t.after(() => c.setReadForTests());
  const got = c.read('notshared');
  assert.equal(got.state, c.STATE.UNKNOWN);
  assert.match(got.because, /could not be opened/);
  assert.equal(r.seen.attempts, 1);
  assert.deepEqual(r.seen.pauses, []);
});

test('not win32: a refusal is read once and reported, as before (no pause in the request handler)', (t) => {
  c.report('mac', ITEMS);
  const r = refusing(1, 'EPERM');
  c.setReadForTests({ platform: 'darwin', read: r.read, pause: r.pause });
  t.after(() => c.setReadForTests());
  const got = c.read('mac');
  assert.equal(got.state, c.STATE.UNKNOWN);
  assert.match(got.because, /could not be opened/);
  assert.equal(r.seen.attempts, 1);
  assert.deepEqual(r.seen.pauses, []);
});

test('add() on a record refused past the retries keeps what it holds (it is not taken as absent)', (t) => {
  c.report('keeper', ITEMS);
  const r = refusing(99, 'EBUSY');
  c.setReadForTests({ platform: 'win32', read: r.read, pause: r.pause });
  t.after(() => c.setReadForTests());
  assert.throws(() => c.add('keeper', 'one more thing'), /cannot add to a record we cannot read: its record exists but could not be opened/);
  c.setReadForTests();
  assert.equal(c.read('keeper').commitments.length, 2);
});

test('win32: a refused lstat at the rename (the old file pending delete) is ridden out too', (t) => {
  c.report('statrace', ITEMS);
  const seen = { stats: 0, pauses: [] };
  c.setReadForTests({
    platform: 'win32',
    lstat: (file) => { seen.stats++; if (seen.stats === 1) { const e = new Error('EPERM: refused'); e.code = 'EPERM'; throw e; } return fs.lstatSync(file); },
    pause: (ms) => seen.pauses.push(ms),
  });
  t.after(() => c.setReadForTests());
  const got = c.read('statrace');
  assert.notEqual(got.state, c.STATE.UNKNOWN, 'read unknown: ' + got.because);
  assert.equal(got.commitments.length, 2);
  assert.equal(seen.stats, 2);
  assert.deepEqual(seen.pauses, [5]);
});

test('win32: an lstat still refused after three tries is unknown, "could not be examined", not absent', (t) => {
  c.report('statlocked', ITEMS);
  const seen = { stats: 0 };
  c.setReadForTests({
    platform: 'win32',
    lstat: () => { seen.stats++; const e = new Error('EBUSY: refused'); e.code = 'EBUSY'; throw e; },
    pause: () => {},
  });
  t.after(() => c.setReadForTests());
  const got = c.read('statlocked');
  assert.equal(got.state, c.STATE.UNKNOWN);
  assert.match(got.because, /could not be examined/);
  assert.equal(seen.stats, 3);
  assert.throws(() => c.add('statlocked', 'one more'), /cannot add to a record we cannot read/);
});

test('win32: the lstat and the read share one record\'s two retries (15 ms at most per record, not per call)', (t) => {
  c.report('bothrace', ITEMS);
  const seen = { stats: 0, reads: 0, pauses: [] };
  const refuse = (code) => { const e = new Error(code + ': refused'); e.code = code; throw e; };
  c.setReadForTests({
    platform: 'win32',
    lstat: (file) => { seen.stats++; if (seen.stats === 1) refuse('EPERM'); return fs.lstatSync(file); },
    read: () => { seen.reads++; refuse('EBUSY'); },
    pause: (ms) => seen.pauses.push(ms),
  });
  t.after(() => c.setReadForTests());
  const got = c.read('bothrace');
  assert.equal(got.state, c.STATE.UNKNOWN);
  assert.match(got.because, /could not be opened/);
  assert.equal(seen.stats, 2);
  assert.equal(seen.reads, 2);
  assert.deepEqual(seen.pauses, [5, 10]);
});

test('win32: the real pause runs (nothing swapped in but the refusal) and the read still succeeds', (t) => {
  c.report('realpause', ITEMS);
  let reads = 0;
  c.setReadForTests({
    platform: 'win32',
    read: (file) => { reads++; if (reads === 1) { const e = new Error('EPERM: refused'); e.code = 'EPERM'; throw e; } return fs.readFileSync(file, 'utf8'); },
  });
  t.after(() => c.setReadForTests());
  const t0 = process.hrtime.bigint();
  const got = c.read('realpause');
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  assert.equal(got.commitments.length, 2, got.because);
  assert.equal(reads, 2);
  assert.ok(ms >= 4, 'the 5 ms pause ran (took ' + ms.toFixed(1) + ' ms)');
});

/* A record that the lstat saw small and whole, replaced by an oversized one before the open (the rename race). */
function swappedForLarge(name) {
  c.report(name, ITEMS);
  const small = fs.lstatSync(c.recordPath(name));
  fs.writeFileSync(c.recordPath(name), 'x'.repeat(c.MAX_RECORD_BYTES + 1));
  return () => small;
}

test('win32: a retried read that opens an oversized file (renamed in after the lstat) is refused by its own size, before reading it', (t) => {
  const lstat = swappedForLarge('swapped');
  let opens = 0;
  c.setReadForTests({ platform: 'win32', lstat, pause: () => {} });
  t.after(() => c.setReadForTests());
  const origOpen = fs.openSync;
  fs.openSync = (...a) => { opens++; if (opens === 1) { const e = new Error('EPERM: refused'); e.code = 'EPERM'; throw e; } return origOpen(...a); };
  t.after(() => { fs.openSync = origOpen; });
  const got = c.read('swapped');
  assert.equal(got.state, c.STATE.UNKNOWN);
  assert.match(got.because, /far larger than we can read/);
  assert.equal(opens, 2);
});

test('any platform: a read with no refusal that opens an oversized file (renamed in after the lstat) is refused by its own size', (t) => {
  const lstat = swappedForLarge('swapquiet');
  c.setReadForTests({ platform: 'darwin', lstat });
  t.after(() => c.setReadForTests());
  const got = c.read('swapquiet');
  assert.equal(got.state, c.STATE.UNKNOWN);
  assert.match(got.because, /far larger than we can read/);
});

test('any platform: a folder renamed in after the lstat is "not a file we can read", not "far larger"', (t) => {
  c.report('swapdir', ITEMS);
  const small = fs.lstatSync(c.recordPath('swapdir'));
  fs.rmSync(c.recordPath('swapdir'));
  fs.mkdirSync(c.recordPath('swapdir'));
  c.setReadForTests({ platform: 'darwin', lstat: () => small });
  t.after(() => c.setReadForTests());
  const got = c.read('swapdir');
  assert.equal(got.state, c.STATE.UNKNOWN);
  assert.match(got.because, /not a file we can read/);
});

test('a named pipe renamed in after the lstat is refused as not a file, without blocking the read (not on Windows)', { skip: process.platform === 'win32' ? 'Windows has no named pipe at a file path' : false }, () => {
  c.report('swapfifo', ITEMS);
  fs.rmSync(c.recordPath('swapfifo'));
  require('node:child_process').execFileSync('mkfifo', [c.recordPath('swapfifo')]);
  // In a child with a kill timer: a blocking open of a pipe nobody writes waits forever, and no test timeout can
  // interrupt a synchronous call, so a regression must fail here rather than hang the file.
  const child = [
    "const fs = require('node:fs'); const c = require(process.argv[1]);",
    "const small = fs.lstatSync(process.argv[2]);",
    "c.setReadForTests({ platform: process.platform, lstat: () => small });",
    "const got = c.read('swapfifo'); process.stdout.write(JSON.stringify({ state: got.state, because: got.because }));",
  ].join('\n');
  const r = require('node:child_process').spawnSync(process.execPath, ['-e', child, require.resolve('./commitments'), __filename],
    { env: { ...process.env, AGENT_WORKFORCE_DATA: TMP }, timeout: 5000, encoding: 'utf8' });
  assert.equal(r.signal, null, 'the read blocked on the pipe and was killed after 5 s');
  assert.equal(r.status, 0, r.stderr);
  const got = JSON.parse(r.stdout);
  assert.equal(got.state, c.STATE.UNKNOWN);
  assert.match(got.because, /not a file we can read/);
});

test('a symlink renamed in after the lstat is not followed: unknown, "could not be opened" (not on Windows)', { skip: process.platform === 'win32' ? 'O_NOFOLLOW is POSIX' : false }, (t) => {
  c.report('swaplink', ITEMS);
  const small = fs.lstatSync(c.recordPath('swaplink'));
  const outside = path.join(TMP, 'outside.json');
  fs.copyFileSync(c.recordPath('swaplink'), outside);
  fs.rmSync(c.recordPath('swaplink'));
  fs.symlinkSync(outside, c.recordPath('swaplink'));
  c.setReadForTests({ platform: process.platform, lstat: () => small });
  t.after(() => c.setReadForTests());
  const got = c.read('swaplink');
  assert.equal(got.state, c.STATE.UNKNOWN);
  assert.match(got.because, /could not be opened/);
});
