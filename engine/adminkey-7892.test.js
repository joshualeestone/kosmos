'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#7892 slice 1 (engine/adminkey.js): this Mac's admin key, made with a stand-in kosmos-se (a P-256 PEM key in a
 * file, so no Secure Enclave and no person are needed). What a real presence key does at the screen is gate 6, a
 * person's check, and is not claimed here.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { skipOnWin32 } = require('../test-support/skip-on-win32');
const NO_SE_STUB = skipOnWin32("it runs a stand-in for kosmos-se (the Mac's Secure Enclave admin signer, which Windows has no counterpart to) as a script by its shebang line, which Windows cannot do");
const NO_SYMLINK = skipOnWin32('it makes a symlink, which needs elevation or Developer Mode on Windows');

const ak = require('./adminkey');
const se = require('./seadmin');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-adminkey-7892-'));
test.after(() => fs.rmSync(SANDBOX, { recursive: true, force: true }));
let n = 0;
const fresh = () => { const d = path.join(SANDBOX, 'case-' + (++n)); fs.mkdirSync(d, { recursive: true }); return d; };

const ORG = 'org-7892';
const EMAIL = 'ada@example.com';

/* An app folder with a stand-in kosmos-se: `create <file> <none|presence>` makes a P-256 key in <file> (refusing an
   existing one, as the real helper does) and prints its public key; every call's argv is logged. `fail` makes create
   exit 1 with a stderr line that carries a path, which must never reach the caller. */
function appWithHelper({ fail = false } = {}) {
  const app = fresh();
  fs.mkdirSync(path.join(app, 'bin'));
  const log = path.join(app, 'argv.log');
  fs.writeFileSync(path.join(app, 'bin', 'kosmos-se'), `#!${process.execPath}
const fs = require('fs'), crypto = require('crypto');
const [cmd, file, kind] = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify(process.argv.slice(2)) + '\\n');
if (cmd !== 'create') { process.stderr.write('kosmos-se: usage\\n'); process.exit(2); }
if (${fail ? 'true' : 'false'}) { fs.writeFileSync(file, 'half made'); process.stderr.write('kosmos-se: cannot create the key file at /Users/someone/secret/path\\n'); process.exit(1); }
if (fs.existsSync(file)) { process.stderr.write('kosmos-se: the key file already exists\\n'); process.exit(1); }
const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
fs.writeFileSync(file, privateKey.export({ format: 'pem', type: 'pkcs8' }), { mode: 0o600 });
const j = publicKey.export({ format: 'jwk' });
process.stdout.write('04' + Buffer.from(j.x, 'base64url').toString('hex') + Buffer.from(j.y, 'base64url').toString('hex') + '\\n');
`, { mode: 0o755 });
  const argv = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []);
  return { app, argv };
}

test('#7892 slice 1: the code a person reads aloud is the console\'s, for the console\'s own first-admin vector', () => {
  // relay console-bundle/first-admin-vector.json (kosmos#8194), copied: the page's firstAdminEntry made these codes.
  const fromWire = (a) => ({ adminId: a.adminId, personId: a.personId, keyType: a.keyType,
    key: Buffer.from(a.key, 'base64url'), credentialId: Buffer.from(a.credentialId, 'base64url') });
  const vector = [
    [{ adminId: 'ada@example.com', personId: 'ada@example.com', keyType: 'webauthn-p256', key: 'BGsX0fLhLEJH-Lzm5WOkQPJ3A32BLeszoPShOUXYmMKWT-NC4v4af5uO5-tKfA-eFivOM1drMV7Oy7ZAaDe_UfU', credentialId: 'AQIDBA' },
      'd169c705 1cb47774 ad565948 bef1537a'],
    [{ adminId: 'bo@example.com', personId: 'bo@example.com', keyType: 'webauthn-p256', key: 'BHzyexiNA09-ilI4AwS1GsPAiWnid_IbNaYLSPxHZpl4B3dVENuO0EApPZrGn3Qw27p9reY86YIpngS3nSJ4c9E', credentialId: 'BQYHCA' },
      'c96037a2 f431ce7d 446422d1 47d13e3f'],
  ];
  for (const [a, code] of vector) assert.equal(se.fingerprintDisplay(se.adminFingerprint('org-first-8194', fromWire(a))), code);
});

test('#7892 slice 1: make() asks for a PRESENCE key and returns the seed-roster entry, its code and a signing record', { skip: NO_SE_STUB }, async () => {
  const { app, argv } = appWithHelper();
  const dataRoot = fresh();
  const made = await ak.make({ org: ORG, email: EMAIL, appDir: app, dataRoot });
  const calls = argv();
  assert.equal(calls.length, 1);
  assert.deepEqual([calls[0][0], calls[0][2]], ['create', 'presence']);   // the board never makes a key without presence
  assert.equal(made.org, ORG);
  assert.equal(made.adminId, EMAIL);
  assert.deepEqual(Object.keys(made.entry), ['adminId', 'personId', 'keyType', 'key', 'credentialId', 'fingerprint']);
  assert.equal(made.entry.keyType, 'se-p256');
  assert.equal(made.entry.personId, EMAIL);
  assert.equal(made.entry.credentialId, '');
  assert.equal(made.entry.fingerprint, '');
  // The code is recomputed from the entry as the operator would read it, not taken from make()'s own arithmetic.
  const again = { adminId: made.entry.adminId, personId: made.entry.personId, keyType: made.entry.keyType,
    key: Buffer.from(made.entry.key, 'base64url'), credentialId: Buffer.alloc(0) };
  assert.equal(made.code, se.fingerprintDisplay(se.adminFingerprint(ORG, again)));
  assert.match(made.code, /^[0-9a-f]{8}( [0-9a-f]{8}){3}$/);
  // The record is owner-only, and the key file it names holds exactly the key in the entry.
  const rec = path.join(dataRoot, 'admin-key.json');
  assert.equal(fs.statSync(rec).mode & 0o777, 0o600);
  const opts = ak.signingOpts(ORG, { dataRoot });
  assert.equal(opts.adminId, EMAIL);
  assert.equal(opts.keyFile, calls[0][1]);
  const j = crypto.createPublicKey(crypto.createPrivateKey(fs.readFileSync(opts.keyFile))).export({ format: 'jwk' });
  const fromFile = Buffer.concat([Buffer.of(4), Buffer.from(j.x, 'base64url'), Buffer.from(j.y, 'base64url')]);
  assert.deepEqual(Buffer.from(opts.expectedKey), fromFile);
  assert.deepEqual(Buffer.from(made.entry.key, 'base64url'), fromFile);
  assert.deepEqual(ak.view(ak.read({ dataRoot })), made);   // the screen reads back what it was shown
  assert.equal(ak.signingOpts('org-other', { dataRoot }), null);   // never offered for another company
});

test('#7892 slice 1: ids seed-roster would refuse are refused before any key is made', { skip: NO_SE_STUB }, async () => {
  const { app, argv } = appWithHelper();
  const dataRoot = fresh();
  for (const org of ['-org', 'a b', '', 'x'.repeat(129), 'é']) {
    await assert.rejects(ak.make({ org, email: EMAIL, appDir: app, dataRoot }), { message: ak.SAY.badOrg });
  }
  for (const email of ['a b@example.com', 'x'.repeat(129), 'ada@exämple.com']) {
    await assert.rejects(ak.make({ org: ORG, email, appDir: app, dataRoot }), { message: ak.SAY.badEmail });
  }
  // No email means sign-in has not finished: said as that, not as a fault to take to support.
  for (const email of ['', '   ', undefined]) {
    await assert.rejects(ak.make({ org: ORG, email, appDir: app, dataRoot }), { message: ak.SAY.signIn });
  }
  assert.equal(argv().length, 0);
  assert.equal(ak.read({ dataRoot }), null);
  // Control: the same app and data root make a key for good ids, so the refusals above were the ids'.
  await ak.make({ org: ORG, email: EMAIL, appDir: app, dataRoot });
  assert.equal(argv().length, 1);
});

test('#7892 slice 1: one key per computer, said for this company and for another', { skip: NO_SE_STUB }, async () => {
  const { app, argv } = appWithHelper();
  const dataRoot = fresh();
  await ak.make({ org: ORG, email: EMAIL, appDir: app, dataRoot });
  await assert.rejects(ak.make({ org: ORG, email: EMAIL, appDir: app, dataRoot }), { message: ak.SAY.already });
  await assert.rejects(ak.make({ org: 'org-other', email: EMAIL, appDir: app, dataRoot }), { message: ak.SAY.otherOrg });
  assert.equal(argv().length, 1);
});

test('#7892 slice 1: a second make while one waits for the person is refused, and the first still finishes', { skip: NO_SE_STUB }, async () => {
  const { app, argv } = appWithHelper();
  const dataRoot = fresh();
  const first = ak.make({ org: ORG, email: EMAIL, appDir: app, dataRoot });
  await assert.rejects(ak.make({ org: ORG, email: EMAIL, appDir: app, dataRoot }), { message: ak.SAY.busy });
  const made = await first;
  assert.equal(made.org, ORG);
  assert.equal(argv().length, 1);
});

test('#7892 slice 1: no helper in this app means no key, said in a fixed sentence', async () => {
  const dataRoot = fresh();
  await assert.rejects(ak.make({ org: ORG, email: EMAIL, appDir: fresh(), dataRoot }), { message: ak.SAY.noHelper });
  assert.equal(ak.read({ dataRoot }), null);
});

test('#7892 slice 1: a helper failure reaches the screen as a fixed sentence with no path, and the next try is not blocked', { skip: NO_SE_STUB }, async () => {
  const bad = appWithHelper({ fail: true });
  const dataRoot = fresh();
  await assert.rejects(ak.make({ org: ORG, email: EMAIL, appDir: bad.app, dataRoot }), (err) => {
    assert.doesNotMatch(err.message, /\/Users|secret|path|kosmos-se:/);
    assert.equal(err.message, 'No admin key was made: the admin key helper failed.');
    return true;
  });
  assert.equal(ak.read({ dataRoot }), null);
  // The failed attempt left a file at the very name it chose (the stub writes it before failing); a retry must not be
  // blocked by it, so each attempt names its own. A fixed name would meet "the key file already exists" here.
  const left = bad.argv()[0][1];
  assert.equal(fs.readFileSync(left, 'utf8'), 'half made');
  const good = appWithHelper();
  const made = await ak.make({ org: ORG, email: EMAIL, appDir: good.app, dataRoot });
  assert.equal(made.org, ORG);
});

test('#7892 slice 1: a damaged record is refused, never read as "no key" and never overwritten', { skip: NO_SE_STUB }, async () => {
  const { app, argv } = appWithHelper();
  for (const body of ['not json', '[]', JSON.stringify({ v: 1, org: ORG })]) {
    const dataRoot = fresh();
    fs.writeFileSync(path.join(dataRoot, 'admin-key.json'), body);
    assert.throws(() => ak.read({ dataRoot }), { message: ak.SAY.unreadable });
    await assert.rejects(ak.make({ org: ORG, email: EMAIL, appDir: app, dataRoot }), { message: ak.SAY.unreadable });
    assert.equal(fs.readFileSync(path.join(dataRoot, 'admin-key.json'), 'utf8'), body);
  }
  assert.equal(argv().length, 0);
});

test('#7892 slice 1: a record that is a link is refused, not followed', { skip: NO_SYMLINK }, () => {
  const dataRoot = fresh();
  // The link points at a WELL-FORMED record, so only the refusal to follow it can make this read fail.
  const good = { v: 1, org: ORG, adminId: EMAIL, personId: EMAIL, keyType: 'se-p256', key: '04' + 'ab'.repeat(64), keyFile: 'admin-0123456789abcdef.key', createdAt: 1 };
  const elsewhere = fresh();
  fs.writeFileSync(path.join(elsewhere, 'admin-key.json'), JSON.stringify(good));
  assert.equal(ak.read({ dataRoot: elsewhere }).org, ORG);   // control: the target itself reads
  fs.symlinkSync(path.join(elsewhere, 'admin-key.json'), path.join(dataRoot, 'admin-key.json'));
  assert.throws(() => ak.read({ dataRoot }), { message: ak.SAY.unreadable });
});

test('#7892 slice 1: a record naming a key file outside its folder is refused', () => {
  const dataRoot = fresh();
  const good = { v: 1, org: ORG, adminId: EMAIL, personId: EMAIL, keyType: 'se-p256', key: '04' + 'ab'.repeat(64), keyFile: 'admin-0123456789abcdef.key', createdAt: 1 };
  fs.writeFileSync(path.join(dataRoot, 'admin-key.json'), JSON.stringify(good));
  assert.equal(ak.read({ dataRoot }).org, ORG);   // control: the well-formed record reads
  for (const keyFile of ['../x.key', '/etc/passwd', 'admin-0123456789abcdef.key/..']) {
    fs.writeFileSync(path.join(dataRoot, 'admin-key.json'), JSON.stringify({ ...good, keyFile }));
    assert.throws(() => ak.read({ dataRoot }), { message: ak.SAY.unreadable });
  }
});

test('#7892 review 1: only phrases seadmin is known to write reach the screen; a path never does', () => {
  const said = (m) => ak.helperSaid(new Error(m));
  assert.equal(said('this Mac has no Secure Enclave'), 'No admin key was made: this Mac has no Secure Enclave.');   // control: a known phrase is kept
  assert.equal(said('the Secure Enclave refused to make a key (OSStatus -25293 at /private/x)'), 'No admin key was made: the Secure Enclave refused to make a key.');
  for (const m of ["ENOENT: no such file or directory, open '/Users/someone/.kosmos/admin-key/x'", 'cannot create the key file at /Users/someone', '', "Cannot read properties of undefined (reading 'x')"]) {
    assert.equal(said(m), 'No admin key was made: the admin key helper failed.', m);
  }
  assert.equal(ak.helperSaid(null), 'No admin key was made: the admin key helper failed.');
});

test('#7892 review 2: the email is trimmed and ASCII-lowercased, as the coordinator normalizes it, before it names the admin', { skip: NO_SE_STUB }, async () => {
  const { app } = appWithHelper();
  const dataRoot = fresh();
  const made = await ak.make({ org: ORG, email: '  Ada@Example.COM ', appDir: app, dataRoot });
  assert.equal(made.adminId, 'ada@example.com');
  assert.equal(made.entry.personId, 'ada@example.com');
  const again = { adminId: 'ada@example.com', personId: 'ada@example.com', keyType: 'se-p256', key: Buffer.from(made.entry.key, 'base64url'), credentialId: Buffer.alloc(0) };
  assert.equal(made.code, se.fingerprintDisplay(se.adminFingerprint(ORG, again)));
});

/* kosmos#7892 slice 2: setAside() and a key whose record could not be saved. */
const asideFiles = (dataRoot) => {
  const base = path.join(dataRoot, ak.ASIDE_DIR);
  if (!fs.existsSync(base)) return [];
  const out = [];
  for (const d of fs.readdirSync(base)) {
    const walk = (p, rel) => { for (const e of fs.readdirSync(p, { withFileTypes: true })) { const r = rel ? rel + '/' + e.name : e.name; if (e.isDirectory()) walk(path.join(p, e.name), r); else out.push(r); } };
    walk(path.join(base, d), '');
  }
  return out.sort();
};

test('#7892 slice 2: setAside moves the record and every key file, deletes nothing, and a new key can then be made', { skip: NO_SE_STUB }, async () => {
  const { app, argv } = appWithHelper();
  const dataRoot = fresh();
  await ak.make({ org: 'org-other', email: EMAIL, appDir: app, dataRoot });
  const kept = ak.read({ dataRoot });
  fs.writeFileSync(path.join(dataRoot, 'admin-key', 'admin-00000000000000aa.key'), 'an orphan from a failed save');
  const keyBytes = fs.readFileSync(path.join(dataRoot, 'admin-key', kept.keyFile));
  assert.deepEqual(ak.setAside({ dataRoot, now: Date.UTC(2026, 11, 4) }), { moved: 2 });
  assert.equal(ak.read({ dataRoot }), null);
  assert.equal(fs.existsSync(path.join(dataRoot, 'admin-key')), false);
  assert.deepEqual(asideFiles(dataRoot), ['admin-key.json', 'admin-key/admin-00000000000000aa.key', 'admin-key/' + kept.keyFile].sort());
  const dir = fs.readdirSync(path.join(dataRoot, ak.ASIDE_DIR))[0];
  assert.match(dir, /^2026-12-04T00-00-00-000Z-[0-9a-f]{8}$/);
  assert.deepEqual(fs.readFileSync(path.join(dataRoot, ak.ASIDE_DIR, dir, 'admin-key', kept.keyFile)), keyBytes, 'the key file changed');
  // What it unblocks: the company's own key, which before this was refused as another company's.
  const made = await ak.make({ org: ORG, email: EMAIL, appDir: app, dataRoot });
  assert.equal(made.org, ORG);
  assert.equal(argv().length, 2);
  // A second set-aside goes to a folder of its own; the first is untouched.
  ak.setAside({ dataRoot });
  assert.equal(fs.readdirSync(path.join(dataRoot, ak.ASIDE_DIR)).length, 2);
});

test('#7892 slice 2: setAside with nothing kept moves nothing and makes no folder; a damaged record moves as it is', () => {
  const dataRoot = fresh();
  assert.deepEqual(ak.setAside({ dataRoot }), { moved: 0 });
  assert.equal(fs.existsSync(path.join(dataRoot, ak.ASIDE_DIR)), false);
  fs.writeFileSync(path.join(dataRoot, 'admin-key.json'), 'not json');
  assert.deepEqual(ak.setAside({ dataRoot }), { moved: 1 });
  assert.deepEqual(asideFiles(dataRoot), ['admin-key.json']);
});

test('#7892 slice 2: a record that is a link is moved as the link; what it points to stays where it is', { skip: NO_SYMLINK }, () => {
  const dataRoot = fresh();
  const target = path.join(fresh(), 'elsewhere.json');
  fs.writeFileSync(target, 'someone else\'s file');
  fs.symlinkSync(target, path.join(dataRoot, 'admin-key.json'));
  assert.deepEqual(ak.setAside({ dataRoot }), { moved: 1 });
  assert.equal(fs.readFileSync(target, 'utf8'), 'someone else\'s file');
  const dir = fs.readdirSync(path.join(dataRoot, ak.ASIDE_DIR))[0];
  assert.equal(fs.lstatSync(path.join(dataRoot, ak.ASIDE_DIR, dir, 'admin-key.json')).isSymbolicLink(), true);
});

test('#7892 slice 2: setAside is refused while a key is being made, and the key being made is untouched', { skip: NO_SE_STUB }, async () => {
  const { app } = appWithHelper();
  const dataRoot = fresh();
  const first = ak.make({ org: ORG, email: EMAIL, appDir: app, dataRoot });
  assert.throws(() => ak.setAside({ dataRoot }), { message: ak.SAY.busy });
  await first;
  assert.equal(ak.read({ dataRoot }).org, ORG);
  assert.equal(fs.existsSync(path.join(dataRoot, ak.ASIDE_DIR)), false);
});

test('#7892 slice 2: a key whose record could not be saved is set aside at once, and the sentence says it is not used', { skip: NO_SE_STUB }, async (t) => {
  const { app, argv } = appWithHelper();
  const dataRoot = fresh();
  const sw = require('./securewrite');
  const real = sw.writeSecret;
  sw.writeSecret = () => { throw new Error('disk full at /Users/someone/path'); };
  t.after(() => { sw.writeSecret = real; });
  await assert.rejects(ak.make({ org: ORG, email: EMAIL, appDir: app, dataRoot }), { message: ak.SAY.notSaved });
  sw.writeSecret = real;
  const made = argv()[0][1];
  assert.equal(fs.existsSync(made), false, 'the unused key file was left beside the next attempt');
  assert.deepEqual(asideFiles(dataRoot), [path.basename(made)]);
  assert.deepEqual(fs.readdirSync(path.join(dataRoot, 'admin-key')), [], 'control: the folder is there, only emptied');
  // And the next attempt is not blocked.
  assert.equal((await ak.make({ org: ORG, email: EMAIL, appDir: app, dataRoot })).org, ORG);
});

test('#7892 slice 2 review 2: a set-aside that fails part way puts back what it moved, so the next try can work', (t) => {
  const dataRoot = fresh();
  fs.writeFileSync(path.join(dataRoot, 'admin-key.json'), 'not json');
  fs.mkdirSync(path.join(dataRoot, 'admin-key'));
  fs.writeFileSync(path.join(dataRoot, 'admin-key', 'admin-00000000000000aa.key'), 'k');
  const real = fs.renameSync;
  fs.renameSync = (from, to) => { if (path.basename(from) === 'admin-key') { const e = new Error('busy'); e.code = 'EBUSY'; throw e; } return real(from, to); };
  t.after(() => { fs.renameSync = real; });
  assert.throws(() => ak.setAside({ dataRoot }), { message: ak.SAY.asideFailed });
  fs.renameSync = real;
  assert.equal(fs.readFileSync(path.join(dataRoot, 'admin-key.json'), 'utf8'), 'not json', 'the record was not put back');
  assert.equal(fs.existsSync(path.join(dataRoot, 'admin-key', 'admin-00000000000000aa.key')), true);
  assert.deepEqual(asideFiles(dataRoot), []);
  // The next try, with nothing failing, moves both together.
  assert.deepEqual(ak.setAside({ dataRoot }), { moved: 2 });
  assert.deepEqual(asideFiles(dataRoot), ['admin-key.json', 'admin-key/admin-00000000000000aa.key']);
});

test('#7892 slice 2 review 2: a set-aside folder that is a link is refused and nothing moves', { skip: NO_SYMLINK }, () => {
  const dataRoot = fresh();
  const elsewhere = fresh();
  fs.symlinkSync(elsewhere, path.join(dataRoot, ak.ASIDE_DIR));
  fs.writeFileSync(path.join(dataRoot, 'admin-key.json'), 'not json');
  assert.throws(() => ak.setAside({ dataRoot }), { message: ak.SAY.asideFailed });
  assert.deepEqual(fs.readdirSync(elsewhere), [], 'files went through the link');
  assert.equal(fs.existsSync(path.join(dataRoot, 'admin-key.json')), true);
});

test('#7892 slice 2 review 3: a set-aside whose first move fails leaves no empty folder behind', (t) => {
  const dataRoot = fresh();
  fs.writeFileSync(path.join(dataRoot, 'admin-key.json'), 'not json');
  const real = fs.renameSync;
  fs.renameSync = () => { const e = new Error('busy'); e.code = 'EBUSY'; throw e; };
  t.after(() => { fs.renameSync = real; });
  assert.throws(() => ak.setAside({ dataRoot }), { message: ak.SAY.asideFailed });
  fs.renameSync = real;
  assert.deepEqual(fs.readdirSync(path.join(dataRoot, ak.ASIDE_DIR)), [], 'an empty stamped folder was left');
  assert.equal(fs.existsSync(path.join(dataRoot, 'admin-key.json')), true);
});

test('#7892 slice 3: with no kosmos-se, the stuck lines and the set-aside line promise no new key (CONTROL: with one, unchanged)', () => {
  const S = ak.SAY;
  const pairs = [[S.otherOrg, S.otherOrgNoMake], [S.unreadable, S.unreadableNoMake], [S.keyGone, S.keyGoneNoMake], [S.otherAccount, S.otherAccountNoMake], [S.aside, S.asideNoMake]];
  for (const [plain, noMake] of pairs) {
    assert.equal(ak.withoutMake(plain, true), plain, 'a build that can make a key keeps the line: ' + plain);
    assert.equal(ak.withoutMake(plain, false), noMake, 'no helper: ' + plain);
    assert.doesNotMatch(noMake, /you can make|to make a new one/i, noMake);
    assert.match(plain, /you can make|to make a new one/i, 'premise: the plain line makes the promise: ' + plain);
    assert.match(noMake, /This Kosmos cannot make admin keys\./, noMake);
  }
  // Any other line passes through either way (CONTROL: the promise above is the only thing taken out).
  for (const other of [S.busy, S.already, S.signIn, S.asideFailed, 'anything']) {
    assert.equal(ak.withoutMake(other, false), other);
  }
});
