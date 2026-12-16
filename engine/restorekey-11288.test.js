'use strict';
/**
 * kosmos#11288 slice 2: the key a company restore is received with: made here, kept across restarts, opened with once.
 *   node --test engine/restorekey-11288.test.js
 */
require('../test-support/tmpscope');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');
const rk = require('./restorekey');
const bk = require('./backupkeys');
const rr = require('./restorerun');

const root = () => fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-restorekey-11288-'));
const file = (d) => path.join(d, rk.RECORD);
const CTX = { org: 'acme', member: 'm-42', epoch: '1' };
const plain = (code) => code.replace(/ /g, '');

test('the key is on disk before its code is given out, for this login only, and the code is every digit of it', () => {
  const dataRoot = root();
  const v = rk.make({ org: 'acme', dataRoot, now: 5 });
  assert.match(v.code, /^([0-9a-f]{4} ){15}[0-9a-f]{4}$/);
  const kept = rk.read({ dataRoot });
  assert.equal(kept.fingerprint, plain(v.code));
  assert.deepEqual(rk.view(kept), v);
  assert.deepEqual(Object.keys(v).sort(), ['code', 'createdAt', 'org'], 'a screen never gets the private half');
  if (process.platform !== 'win32') assert.equal(fs.statSync(file(dataRoot)).mode & 0o777, 0o600);
});

test('a release made to the code opens after a restart, and no other key or code opens it', () => {
  const dataRoot = root();
  const fp = plain(rk.make({ org: 'acme', dataRoot }).code);
  const member = bk.newMemberKey();
  const wrapped = bk.wrapMemberKey(member.sk, rk.read({ dataRoot }).pk, CTX);
  const dest = rk.destination(fp, { dataRoot });   // read from disk again, as a restarted Kosmos does
  assert.equal(dest.fingerprint, fp);
  assert.deepEqual(dest.open(wrapped, CTX, member.pk), member.sk);
  assert.equal(rr.newDestination().open(wrapped, CTX, member.pk), null, 'CONTROL: another computer\'s key opens nothing');
  dest.forget();
  assert.equal(dest.open(wrapped, CTX, member.pk), null);
  assert.deepEqual(rk.destination(fp, { dataRoot }).open(wrapped, CTX, member.pk), member.sk, 'the kept key is not emptied by it');
  const sk = Buffer.from(rk.read({ dataRoot }).sk), same = Buffer.from(sk);
  rr.destinationOf(sk).forget();
  assert.deepEqual(sk, same, 'forget empties the object\'s copy, never the caller\'s');
  const fresh = rr.newDestination();
  assert.deepEqual(fresh.open(bk.wrapMemberKey(member.sk, fresh.publicKey, CTX), CTX, member.pk), member.sk, 'and a key kept only in memory still opens');
  assert.equal(rk.destination('0'.repeat(64), { dataRoot }), null);
  assert.equal(rk.destination(undefined, { dataRoot }), null);
});

test('asked twice it gives the same code; another company is refused and nothing changes', () => {
  const dataRoot = root();
  const v = rk.make({ org: 'acme', dataRoot });
  const bytes = fs.readFileSync(file(dataRoot));
  assert.deepEqual(rk.make({ org: 'acme', dataRoot }), v);
  assert.throws(() => rk.make({ org: 'other', dataRoot }), (e) => e.message === rk.SAY.otherOrg);
  for (const org of [undefined, '', 'a b', 'org-é', 'x'.repeat(129)]) assert.throws(() => rk.make({ org, dataRoot }), (e) => e.message === rk.SAY.badOrg);
  assert.deepEqual(fs.readFileSync(file(dataRoot)), bytes);
});

test('a key another process made in between is the one answered, never written over', () => {
  const dataRoot = root(), open = fs.openSync;
  let theirs = null;
  fs.openSync = (f, flags, ...rest) => {
    if (flags === 'wx' && !theirs) { fs.openSync = open; theirs = rk.make({ org: 'acme', dataRoot }); }
    return open(f, flags, ...rest);
  };
  let mine;
  try { mine = rk.make({ org: 'acme', dataRoot }); } finally { fs.openSync = open; }
  assert.ok(theirs, 'premise: the other one was made inside this one');
  assert.deepEqual(mine, theirs);
  assert.equal(rk.read({ dataRoot }).fingerprint, plain(theirs.code));
});

test('the folder is flushed too, after the file and before the code is given out', () => {
  const sw = require('./securewrite'), real = sw.syncDir, dataRoot = root(), seen = [];
  sw.syncDir = (d) => { seen.push([d, fs.existsSync(file(dataRoot))]); return real(d); };
  try { rk.make({ org: 'acme', dataRoot }); } finally { sw.syncDir = real; }
  assert.deepEqual(seen, [[dataRoot, true]]);
});

test('a write that fails gives out no code and leaves nothing behind', () => {
  const dataRoot = root(), sync = fs.fsyncSync;
  fs.fsyncSync = () => { throw Object.assign(new Error('no space at ' + dataRoot), { code: 'ENOSPC' }); };
  try { assert.throws(() => rk.make({ org: 'acme', dataRoot }), (e) => e.message === rk.SAY.notSaved); } finally { fs.fsyncSync = sync; }
  assert.deepEqual(fs.readdirSync(dataRoot), []);
});

test('a damaged record is said, never used and never replaced by itself; removing it is the way out', () => {
  const good = root(); rk.make({ org: 'acme', dataRoot: good });
  const j = JSON.parse(fs.readFileSync(file(good), 'utf8'));
  const other = bk.newMemberKey().sk.toString('base64');
  for (const bad of ['', '{', 'null', JSON.stringify({ ...j, sk: other }), JSON.stringify({ ...j, sk: 'AAAA' }), JSON.stringify({ ...j, v: 2 }),
    JSON.stringify({ ...j, org: 'a b' }), JSON.stringify({ ...j, createdAt: 'x' }), JSON.stringify({ ...j, pad: 'x'.repeat(5000) })]) {
    const dataRoot = root();
    fs.writeFileSync(file(dataRoot), bad, { mode: 0o600 });
    for (const f of [() => rk.read({ dataRoot }), () => rk.make({ org: 'acme', dataRoot }), () => rk.destination(j.fingerprint, { dataRoot }), () => rk.remove(j.fingerprint, { dataRoot })]) {
      assert.throws(f, (e) => e.message === rk.SAY.unreadable, bad.slice(0, 40));
    }
    assert.equal(fs.readFileSync(file(dataRoot), 'utf8'), bad, 'left as it was');
    assert.equal(rk.remove(undefined, { dataRoot }), true);
    assert.equal(rk.read({ dataRoot }), null);
  }
});

test('a link in its place is refused, and removing it takes the link, not what it points to', { skip: process.platform === 'win32' }, () => {
  const dataRoot = root(), elsewhere = root();
  rk.make({ org: 'acme', dataRoot: elsewhere });
  fs.symlinkSync(file(elsewhere), file(dataRoot));
  assert.throws(() => rk.read({ dataRoot }), (e) => e.message === rk.SAY.unreadable);
  assert.equal(rk.remove(undefined, { dataRoot }), true);
  assert.ok(rk.read({ dataRoot: elsewhere }));
});

test('it is removed only by its own code, and a folder it cannot be written to gives out no code', () => {
  const dataRoot = root();
  const fp = plain(rk.make({ org: 'acme', dataRoot }).code);
  for (const other of ['0'.repeat(64), '', null, 'x' + fp.slice(1)]) assert.equal(rk.remove(other, { dataRoot }), false);
  assert.ok(rk.read({ dataRoot }), 'still there');
  assert.equal(rk.remove(fp, { dataRoot }), true);
  assert.equal(rk.remove(fp, { dataRoot }), false);
  assert.notEqual(plain(rk.make({ org: 'acme', dataRoot }).code), fp, 'a new one is a new key');
  const notAFolder = path.join(root(), 'a-file');
  fs.writeFileSync(notAFolder, 'x');
  assert.throws(() => rk.make({ org: 'acme', dataRoot: notAFolder }), (e) => e.message === rk.SAY.notSaved || e.message === rk.SAY.notNow);
});

test('no backup takes it and no last good copy is kept of it', () => {
  const { pathDecision } = require('./backupscan');
  for (const p of ['Kosmos/restore-key.json', 'worlds/w1/Kosmos/restore-key.json.4711.ab.tmp', 'Kosmos/handover/ho_1.key.json', 'Kosmos/handover/.ho_1.abc123.tmp']) assert.equal(pathDecision(p).include, false, p);
  for (const p of ['docs/restore-keys.md', 'projects/handover/notes.md', 'projects/handover/plan.json', 'projects/client-handover/2026/render.tmp']) assert.equal(pathDecision(p).include, true, `CONTROL: ${p}`);
  assert.match(fs.readFileSync(path.join(__dirname, 'storecheck.js'), 'utf8'), /SENSITIVE_FILES = new Set\(\[[^\]]*'restore-key\.json'/);
});
