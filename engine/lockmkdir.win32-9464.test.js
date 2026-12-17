'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#9464: the two locks that keep their own rules (the feedback report's and the worlds registry's) wait out the
   refusal Windows gives while the previous holder's delete of the lock folder is still pending. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-lockmkdir-9464-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
const lockmkdir = require('./lockmkdir');
const { mkdirPastPendingDelete } = lockmkdir;
/* The platform each caller's lock sees. Only the lock's: changing process.platform would also change where the data
   folder is, and write outside the sandbox. Set before the callers load, since they take the function as they do. */
let lockPlatform = process.platform;
const waits = [];   // the waitMs each call of it passed
lockmkdir.mkdirPastPendingDelete = (dir, opts) => { waits.push(opts && opts.waitMs); return mkdirPastPendingDelete(dir, { platform: lockPlatform, ...opts }); };
const feedback = require('./feedback');
const worlds = require('./worlds');

let n = 0;
const fresh = () => { n += 1; const d = path.join(SANDBOX, 'd' + n); fs.mkdirSync(d); return d; };

/* Runs fn while the first `times` mkdirs of `lockPath` are refused with `code`, the lock seeing platform `platform`. Answers how many mkdirs of it were tried. */
function refusing(lockPath, code, times, platform, fn) {
  const real = fs.mkdirSync;
  let tried = 0;
  fs.mkdirSync = function (p, ...rest) {
    if (String(p) === lockPath) {
      tried += 1;
      if (tried <= times) { const e = new Error(code + ': refused'); e.code = code; throw e; }
    }
    return real.call(fs, p, ...rest);
  };
  lockPlatform = platform;
  try { fn(); } finally { fs.mkdirSync = real; lockPlatform = process.platform; }
  return tried;
}

for (const code of ['EPERM', 'EACCES', 'EBUSY']) {
  test(`#9464: a ${code} that passes is waited out on Windows, and thrown at once elsewhere`, () => {
    const lock = path.join(fresh(), 'x.lock');
    assert.equal(refusing(lock, code, 3, 'win32', () => lockmkdir.mkdirPastPendingDelete(lock)), 4, 'three refusals, then made');
    assert.equal(fs.statSync(lock).isDirectory(), true);
    for (const platform of ['darwin', 'linux']) {
      const other = path.join(fresh(), 'x.lock');
      assert.equal(refusing(other, code, 3, platform, () => assert.throws(() => lockmkdir.mkdirPastPendingDelete(other), { code })), 1, `${platform} tries once`);
    }
  });
}

test('#9464: a folder that keeps refusing is answered with its own error, within the wait', () => {
  const lock = path.join(fresh(), 'x.lock');
  const t0 = Date.now();
  refusing(lock, 'EPERM', Infinity, 'win32', () => assert.throws(() => lockmkdir.mkdirPastPendingDelete(lock, { waitMs: 60 }), { code: 'EPERM' }));
  const took = Date.now() - t0;
  assert.ok(took >= 60, `it waited (${took} ms)`);
  assert.ok(took < 5000, `and gave up (${took} ms)`);
});

test('#9464: a held lock (EEXIST) and a missing folder (ENOENT) are thrown at once on Windows too', () => {
  for (const code of ['EEXIST', 'ENOENT']) {
    const lock = path.join(fresh(), 'x.lock');
    assert.equal(refusing(lock, code, 3, 'win32', () => assert.throws(() => lockmkdir.mkdirPastPendingDelete(lock), { code })), 1, code);
  }
});

test('#9464: a feedback report is written through the refusal on Windows; elsewhere it still fails at once', () => {
  const date = '2026-11-30';
  const lock = feedback.pathFor(date) + '.lock';
  assert.equal(refusing(lock, 'EPERM', 2, 'win32', () => {
    assert.equal(feedback.write('It works.', { date, from: 'mara' }).ok, true);
    assert.match(feedback.readBody(date), /It works\./);
    assert.equal(fs.existsSync(lock), false, 'the lock is released');
  }), 3);
  assert.equal(refusing(lock, 'EPERM', 2, 'linux', () => assert.throws(() => feedback.write('No.', { date, from: 'mara' }), { code: 'EPERM' })), 1);
});

test('#9464: the worlds registry is written through the refusal on Windows; elsewhere it still fails at once', () => {
  const base = fresh();
  const lock = path.join(base, '.worlds.json.lock');
  assert.equal(refusing(lock, 'EPERM', 2, 'win32', () => assert.equal(worlds.createWorld(base, 'Acme').id, 'acme')), 3);
  assert.equal(fs.existsSync(lock), false, 'the lock is released');
  assert.equal(refusing(lock, 'EPERM', 2, 'linux', () => assert.throws(() => worlds.createWorld(base, 'Two'), { code: 'EPERM' })), 1);
});

test('#9464: a registry lock broken as stale waits out the refusal of its own mkdir too', () => {
  const base = fresh();
  const lock = path.join(base, '.worlds.json.lock');
  fs.mkdirSync(lock);
  const old = new Date(Date.now() - 60000);
  fs.utimesSync(lock, old, old);
  const real = fs.mkdirSync;
  let tried = 0;
  fs.mkdirSync = function (p, ...rest) {
    if (String(p) === lock) { tried += 1; if (tried === 2 || tried === 3) { const e = new Error('EPERM'); e.code = 'EPERM'; throw e; } }   // the first meets the stale lock
    return real.call(fs, p, ...rest);
  };
  lockPlatform = 'win32';
  try { assert.equal(worlds.createWorld(base, 'Acme').id, 'acme'); } finally { fs.mkdirSync = real; lockPlatform = process.platform; }
  assert.equal(tried, 4);
});

test('#9464: a registry lock that could not be stat\'d is never removed (it may be another board\'s fresh one)', () => {
  const base = fresh();
  const lock = path.join(base, '.worlds.json.lock');
  fs.mkdirSync(lock);   // another board's, just made
  const real = fs.statSync;
  fs.statSync = function (p, ...rest) { if (String(p) === lock) { const e = new Error('ENOENT'); e.code = 'ENOENT'; throw e; } return real.call(fs, p, ...rest); };
  try { assert.throws(() => worlds.createWorld(base, 'Acme'), { code: 'EWORLDLOCK' }); } finally { fs.statSync = real; }
  assert.equal(fs.existsSync(lock), true, 'the other board still holds its lock');
});

test('#9464: a registry lock released between the failed mkdir and the stat is taken, not answered as busy', () => {
  const base = fresh();
  const lock = path.join(base, '.worlds.json.lock');
  waits.length = 0;
  // EEXIST once, with no lock on disk: the holder released it before the stat.
  assert.equal(refusing(lock, 'EEXIST', 1, process.platform, () => assert.equal(worlds.createWorld(base, 'Acme').id, 'acme')), 2);
  assert.equal(fs.existsSync(lock), false, 'the lock is released');
  assert.deepEqual(waits, [250, 250], 'both mkdirs on the board\'s thread wait 250 ms at most');
  waits.length = 0;
  feedback.write('x', { date: '2026-11-28', from: 'mara' });
  assert.deepEqual(waits, [undefined], 'a feedback write takes the helper\'s own wait');
});

// Mutual exclusion, not the refusal: the tests above, which inject it, are what fail without the fix.
// A writer that waits its five seconds and gives up says so and has lost nothing, so it asks again: on a slow hosted
// Windows machine one of the eight did that twice in three days (12-14 and 12-17). Any other error still fails the test.
test('#9464: eight processes writing one report at once lose no section', async () => {
  const data = fresh();
  const date = '2026-11-29';
  const code = `const f = require(${JSON.stringify(path.join(__dirname, 'feedback.js'))});
    const put = (text) => {
      for (let n = 0; ; n += 1) {
        try { f.write(text, { date: '${date}', from: process.argv[1] }); return; } catch (e) {
          if (n >= 9 || !/another write of this report is still running/.test(e.message)) throw e;
        }
      }
    };
    for (let i = 0; i < 3; i += 1) put('round ' + i);`;
  const env = { ...process.env, AGENT_WORKFORCE_DATA: data };
  const out = await Promise.all(Array.from({ length: 8 }, (_, i) => new Promise((resolve) => {
    const c = spawn(process.execPath, ['-e', code, 'writer' + i], { env, stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    c.stderr.on('data', (d) => { err += d; });
    c.on('close', (rc) => resolve({ i, rc, err: err.slice(0, 400) }));
  })));
  assert.deepEqual(out.filter((r) => r.rc !== 0), []);
  const saved = process.env.AGENT_WORKFORCE_DATA;
  process.env.AGENT_WORKFORCE_DATA = data;
  try { for (let i = 0; i < 8; i += 1) assert.match(feedback.read(date), new RegExp('writer' + i + '\\b')); } finally { process.env.AGENT_WORKFORCE_DATA = saved; }
});
