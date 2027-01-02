'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
// kosmos#10544 poolup slice c2b: the scan rules hash (engine/sourcehash.js), the require list it rests on, and the
// known-secrets tag (plan poolwire-10544 section 2, D3, D5, and its "Checks to write").
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const sh = require('./sourcehash');
const sm = require('./secretmask');
const pp = require('./backuppoolpredict');

/* Each direct local require of the seven modules that is NOT in SCAN_RULES_MODULES, with why it cannot change a
   file's stored bytes, names or sealed sizes (plan D5: direct requires only; the closure reached 290 files). */
const EXEMPT = {
  sourcehash: 'it records and hashes source; it decides no bytes',
  store: 'knownsecrets reads it only to choose WHICH values join the known-secrets set, and the set is in the scan key through knownSecretsTag',
  anthropiccompat: 'the same as store: it only chooses which values join the known-secrets set',
  hpke: 'its encapsulation is the fixed 32 bytes in sealedSizeOf, which a real seal\'s length checks (backupsnapshot-statentries-10544.test.js)',
  backuppoolpredict: 'it shapes the scan key, never stored bytes: a change can only unpredict a file, never store a different one',
  backupupload: 'MAX_MANIFEST, isKeyEpoch and the upload calls move sealed bytes or check the epoch; they never decide a file\'s bytes, names or sealed size',
  backuprestore: 'pathProblem and the collision checks decide only WHETHER a path is listed, and an unlisted path has no entry',
  backupkeys: 'namingKeyId names the key; it never touches a file\'s bytes, names or sealed size',
  backuppooltable: 'required lazily for statEntryOf, which only accepts or drops an entry',
  backuppoolwalk: 'it stores sealed bytes that the walk already named and sized; it never decides a file\'s bytes, names or sealed size',
  backuppoolextend: 'it extends the locks of names already decided; it reads no file bytes',
  backuppoollist: 'it sends a stored manifest\'s pool names, already decided, and extends their locks; it reads no file bytes',   // kosmos#10544 c3a2
};

/* Every local require in a SOURCE TEXT read as if at the path asIf, quoted any of three ways, ./ or ../engine/, lazy
   ones included. (kosmos#10544 c2c N4: the text is given, so the control below writes no file.) */
function directRequiresOf(src, asIf) {
  const re = /require\(\s*(['"`])((?:\.\.?\/)[^'"`]+)\1\s*\)/g;
  const out = new Set();
  let m;
  while ((m = re.exec(src))) {
    const abs = path.resolve(path.dirname(asIf), m[2]);
    if (path.dirname(abs) === __dirname) out.add(path.basename(abs).replace(/\.js$/, ''));
  }
  return out;
}
const directRequires = (file) => directRequiresOf(fs.readFileSync(file, 'utf8'), file);

test('the reader finds double-quoted, template-literal and ../engine/ requires, and writes no file (its own control)', async () => {
  // Every write is counted while the control runs (c2c C22): the old control wrote a probe into engine/.
  let writes = 0;
  const realSync = fs.writeFileSync, realAsync = fs.promises.writeFile;
  fs.writeFileSync = function counted(...a) { writes += 1; return realSync.apply(this, a); };
  fs.promises.writeFile = function counted(...a) { writes += 1; return realAsync.apply(this, a); };
  try {
    const probe = 'require("./a1"); const x = () => require(`./a2`); require(\'../engine/a3\'); require(\'fs\');\n';
    assert.deepEqual([...directRequiresOf(probe, path.join(__dirname, 'probe.js'))].sort(), ['a1', 'a2', 'a3']);
  } finally { fs.writeFileSync = realSync; fs.promises.writeFile = realAsync; }
  assert.equal(writes, 0, 'the control wrote a file');
});

test('SCAN_RULES_MODULES holds every direct require of the seven, apart from the exempt list; no exemption is stale', () => {
  const all = new Map();
  for (const name of sh.SCAN_RULES_MODULES) for (const r of directRequires(path.join(__dirname, `${name}.js`))) all.set(r, (all.get(r) || []).concat(name));
  const unlisted = [...all.keys()].filter((r) => !sh.SCAN_RULES_MODULES.includes(r) && !EXEMPT[r]);
  assert.deepEqual(unlisted, [], 'a module one of the seven requires directly is neither listed nor exempt with a reason');
  for (const name of Object.keys(EXEMPT)) {
    assert.ok(all.has(name), `${name} is exempt but none of the seven requires it any more`);
    assert.equal(sh.SCAN_RULES_MODULES.includes(name), false, `${name} is both listed and exempt`);
  }
  assert.ok(all.has('backuppdf') && all.get('backuppdf').includes('backupscan'), 'CONTROL: backupscan\'s lazy require of backuppdf is seen');
});

test('the scan rules hash: 64 hex, the same twice, different when one recorded source hash changes, null when one is null', () => {
  const h = sh.scanRulesHash();
  assert.match(h, /^[0-9a-f]{64}$/);
  assert.equal(sh.scanRulesHash(), h);
  const key = sh._pathOf('backupoffice');
  const real = sh._recorded.get(key);
  try {
    sh._recorded.set(key, 'f'.repeat(64));
    const other = sh.scanRulesHash();
    assert.match(other, /^[0-9a-f]{64}$/);
    assert.notEqual(other, h);
    sh._recorded.set(key, null);
    assert.equal(sh.scanRulesHash(), null);
  } finally { sh._recorded.set(key, real); }
  assert.equal(sh.scanRulesHash(), h, 'CONTROL: restored, the same hash again');
});

test('the scan rules hash covers the Node version, and a listed name recorded from another folder does not stand in', () => {
  const src = path.join(__dirname, 'sourcehash.js');
  const out = execFileSync(process.execPath, ['-e', `
    const sh = require(${JSON.stringify(src)});
    sh.record('/tmp/nowhere-${process.pid}/backupscan.js');   // a foreign file with a listed name, recorded first
    const a = sh.scanRulesHash();
    Object.defineProperty(process.versions, 'node', { value: '0.0.1-test', configurable: true });
    const b = sh.scanRulesHash();
    console.log(JSON.stringify([a, b]));`], { encoding: 'utf8' });
  const [a, b] = JSON.parse(out.trim());
  assert.match(a, /^[0-9a-f]{64}$/, 'the real backupscan was required and recorded despite the foreign record');
  assert.match(b, /^[0-9a-f]{64}$/);
  assert.notEqual(a, b, 'a different Node version gives a different hash');
});

test('knownSecretsTag is HMAC-SHA256 under the key of the label then the set signature; differs by key and by set', () => {
  const set = ['tag-test-secret-one-Qm3x', 'tag-test-secret-two-Zr8v'];
  sm.setKnownSecrets(set);
  const key = crypto.randomBytes(32), key2 = crypto.randomBytes(32);
  const sig = crypto.createHash('sha256').update(JSON.stringify([...set].sort())).digest('hex');
  const want = crypto.createHmac('sha256', key).update('kosmos backup scan key: known secrets v1\u0000').update(sig).digest('hex');
  assert.equal(sm.knownSecretsTag(key), want);
  assert.notEqual(sm.knownSecretsTag(key), sig, 'never the bare signature');
  assert.notEqual(sm.knownSecretsTag(key2), want, 'another pool key, another tag');
  assert.equal(sm.knownSecretsTag(Buffer.alloc(5)), null, 'a key that is not 32 bytes');
  sm.setKnownSecrets([...set].reverse());
  assert.equal(sm.knownSecretsTag(key), want, 'the same set in another order is the same set');
  sm.setKnownSecrets(['tag-test-secret-three-Lp2w']);
  assert.notEqual(sm.knownSecretsTag(key), want, 'another set, another tag');
  const opts = { rulesHash: 'b'.repeat(64), maxText: 1 };
  assert.notEqual(pp.scanKeyOf({ path: 'x' }, Object.assign({ tag: sm.knownSecretsTag(key) }, opts)), pp.scanKeyOf({ path: 'x' }, Object.assign({ tag: sm.knownSecretsTag(key2) }, opts)),
    'the same set under two pool keys gives two scan keys');
});

test('knownSecretsTag is null before any set, and null after a build that threw', () => {
  const out = execFileSync(process.execPath, ['-e', `
    const sm = require(${JSON.stringify(path.join(__dirname, 'secretmask.js'))});
    const ks = require(${JSON.stringify(path.join(__dirname, 'knownsecrets.js'))});
    const key = Buffer.alloc(32, 7);
    const before = sm.knownSecretsTag(key);
    sm.setKnownSecrets(['a-first-set-value-Wq4t']);
    const loaded = sm.knownSecretsTag(key);
    const real = ks.assignedValue;
    ks.assignedValue = () => { throw new Error('a build that fails part way'); };
    let threw = false;
    try { sm.setKnownSecrets(['a-second-set-value-Hn6k']); } catch { threw = true; }
    ks.assignedValue = real;
    console.log(JSON.stringify([before, typeof loaded, threw, sm.knownSecretsTag(key)]));`], { encoding: 'utf8' });
  const [before, loaded, threw, after] = JSON.parse(out.trim());
  assert.equal(before, null);
  assert.equal(loaded, 'string', 'CONTROL: a loaded set gives a tag');
  assert.equal(threw, true, 'the patched build threw');
  assert.equal(after, null);
});

test('knownSetBuilds counts each rebuild of the index, and an unchanged set does not rebuild', () => {
  const n = sm.knownSetBuilds();
  sm.setKnownSecrets(['builds-test-value-A-Tx9e']);
  assert.equal(sm.knownSetBuilds(), n + 1);
  sm.setKnownSecrets(['builds-test-value-A-Tx9e']);
  assert.equal(sm.knownSetBuilds(), n + 1);
  sm.setKnownSecrets(['builds-test-value-B-Tx9e']);
  assert.equal(sm.knownSetBuilds(), n + 2);
});

test('a module with an unlisted name records its hash once: rewritten later, it still reads the hash it loaded with (code review c2b 1 W4)', () => {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ksrc-')));   // require resolves the tmp symlink
  const file = path.join(dir, 'unlisted-copy-10544.js');
  const first = `require(${JSON.stringify(path.join(__dirname, 'sourcehash.js'))}).record(__filename);\nmodule.exports = 1;\n`;
  try {
    fs.writeFileSync(file, first);
    require(file);
    const want = crypto.createHash('sha256').update(first).digest('hex');
    assert.equal(sh._recorded.get(file), want, 'CONTROL: recorded from the bytes it loaded');
    fs.writeFileSync(file, first + '// rewritten after load\n');
    sh.record(file);
    assert.equal(sh._recorded.get(file), want, 'the rewrite does not change what was recorded');
    assert.equal(sh.SCAN_RULES_MODULES.includes('unlisted-copy-10544'), false);
  } finally { sh._recorded.delete(file); delete require.cache[file]; fs.rmSync(dir, { recursive: true, force: true }); }
});
