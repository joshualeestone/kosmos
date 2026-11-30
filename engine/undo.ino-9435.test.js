'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* #9435 (#7229's class): undo's credential check compared file ids as numbers, and an NTFS id past 2^53 rounds, so an
   ordinary file whose number id equalled a protected file's was refused as a credential (Windows CI run 46315910287).
   The Windows arm MAKES such a pair (test-support/colliding-ino.js) and shows the check tells them apart; the arms on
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

test('#9435: two files whose NUMBER ids collide are told apart (Windows)', { skip: !WIN && 'Windows file ids: elsewhere an id fits a number' }, () => {
  const got = require('../test-support/colliding-ino').collidingFiles(path.join(SANDBOX, 'ids'));
  if (!got.pair) assert.fail('no colliding pair could be made on this disk (never a silent skip): ' + got.gaveUp);
  const [a, b] = got.pair;
  assert.equal(fs.statSync(a).ino, fs.statSync(b).ino, 'the collision this arm needs');
  assert.notEqual(exact(a).ino, exact(b).ino, 'and the exact ids differ');
  assert.equal(undo.credentialVerdict(b, exact(b), setOf([a])), null, 'an ordinary file whose number id equals a protected file\'s is not a credential');
});

test('#9435: keep, plan and apply hand credentialVerdict an exact (bigint) identity', () => {
  const src = fs.readFileSync(path.join(__dirname, 'undo.js'), 'utf8');
  assert.match(src, /credentialVerdict\(abs, fd !== null \? fs\.fstatSync\(fd, \{ bigint: true \}\) : null\)/, 'keep');
  assert.match(src, /credentialVerdict\(p, exactLstat\(p, cur\.st\), protectedSet\)/, 'plan');
  assert.match(src, /atWrite = fs\.lstatSync\(f\.path, \{ bigint: true \}\)/, 'apply');
  assert.match(src, /fs\.statSync\(f, \{ bigint: true \}\)/, 'the protected side of the comparison');
});
