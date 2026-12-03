'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* #9435 (#7229's class): undo's credential check compared file ids as numbers, and an NTFS id past 2^53 rounds, so an
   ordinary file whose number id equalled a protected file's was refused as a credential (Windows CI run 46315910287).
   One arm INJECTS such a pair (kosmos#9753; it used to search the disk for one) and shows the check tells them apart; the arms on
   every platform keep the identity guard itself working (a hard link to a protected file is still refused). */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const undo = require('./undo');

const WIN = process.platform === 'win32';
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-undo-ino-9435-'));
test.after(() => fs.rmSync(SANDBOX, { recursive: true, force: true }));
const setOf = (files) => ({ files, dirs: [], placeOnly: [], home: path.join(SANDBOX, 'no-home'), regDir: null, regBase: null });
const exact = (p) => fs.lstatSync(p, { bigint: true });

test('#9435: a hard link to a protected file is still refused by identity (exact ids)', () => {
  const d = path.join(SANDBOX, 'link'); fs.mkdirSync(d);
  const guarded = path.join(d, 'secret.json'); fs.writeFileSync(guarded, 'x');
  const other = path.join(d, 'innocent-name.txt');
  try { fs.linkSync(guarded, other); } catch (e) { return assert.fail('could not make the hard link this arm needs: ' + e.code); }
  assert.equal(undo.credentialVerdict(other, exact(other), setOf([guarded])), 'protected');
});

test('#9435 review 1: a number stat (no caller passes one today) still refuses a hard link, as before the fix', () => {
  const d = path.join(SANDBOX, 'link-number'); fs.mkdirSync(d);
  const guarded = path.join(d, 'secret.json'); fs.writeFileSync(guarded, 'x');
  const other = path.join(d, 'another-name.txt');
  try { fs.linkSync(guarded, other); } catch (e) { return assert.fail('could not make the hard link this arm needs: ' + e.code); }
  assert.equal(undo.credentialVerdict(other, fs.lstatSync(other), setOf([guarded])), 'protected');
});

test('#9435: an ordinary file beside a protected one is not refused (exact ids)', () => {
  const d = path.join(SANDBOX, 'plain'); fs.mkdirSync(d);
  const guarded = path.join(d, 'secret.json'); fs.writeFileSync(guarded, 'x');
  const work = path.join(d, 'work.txt'); fs.writeFileSync(work, 'y');
  assert.equal(undo.credentialVerdict(work, exact(work), setOf([guarded])), null);
});

/* kosmos#9753: the collision is INJECTED, not searched for on the disk (a busy Windows runner can go 45 s without a
   real pair; run 47000273805 failed a shard that way). credentialVerdict reads the protected side's id with one
   fs.statSync(f, { bigint: true }); for the duration of this arm that read of `a` returns 64-bit id 2^60, and `b`'s
   stat carries 2^60 + 1. As Numbers both are 1152921504606846976, the NTFS collision; as BigInts they differ. Runs on
   every platform. That NTFS really makes such pairs stays engine/bigint-ino.win32-7229.test.js's real-disk proof. */
test('#9435: two files whose NUMBER ids collide are told apart', () => {
  const d = path.join(SANDBOX, 'collide'); fs.mkdirSync(d);
  const a = path.join(d, 'secret.json'); fs.writeFileSync(a, 'x');
  const b = path.join(d, 'work.txt'); fs.writeFileSync(b, 'y');
  const dev = exact(a).dev;
  const idA = 1n << 60n;
  const idB = idA + 1n;
  assert.equal(Number(idA), Number(idB), 'precondition: the two ids are equal as numbers (the collision)');
  const realStat = fs.statSync;
  let asked = 0;
  fs.statSync = function (p, o) {
    if (p === a && o && o.bigint) { asked += 1; return Object.assign(realStat.call(fs, p, o), { ino: idA, dev }); }
    return realStat.apply(fs, arguments);
  };
  try {
    const st = Object.assign(exact(b), { ino: idB, dev });
    assert.equal(undo.credentialVerdict(b, st, setOf([a])), null, 'an ordinary file whose number id equals a protected file\'s is not a credential');
    // CONTROL: the same check with the exact id equal is refused, so this arm can see a match.
    assert.equal(undo.credentialVerdict(b, Object.assign(exact(b), { ino: idA, dev }), setOf([a])), 'protected', 'the same exact id is refused');
  } finally { fs.statSync = realStat; }
  assert.ok(asked >= 2, 'the protected side was read through the injected stat (' + asked + ' reads)');
});

test('#9435: keep, plan and apply hand credentialVerdict an exact (bigint) identity', () => {
  const src = fs.readFileSync(path.join(__dirname, 'undo.js'), 'utf8');
  assert.match(src, /credentialVerdict\(abs, fd !== null \? fs\.fstatSync\(fd, \{ bigint: true \}\) : null\)/, 'keep');
  assert.match(src, /credentialVerdict\(p, exactLstat\(p, cur\.st\), protectedSet\)/, 'plan');
  assert.match(src, /atWrite = fs\.lstatSync\(f\.path, \{ bigint: true \}\)/, 'apply');
  assert.match(src, /fs\.statSync\(f, \{ bigint: true \}\)/, 'the protected side of the comparison');
});
