'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * #3725: tools/win-manifest-sign.js signs a staged Windows manifest only when the staged files are what was named,
 * what a Windows install accepts, and what the app commit on main holds. These tests are the refusals: each changes
 * one thing in a package that passes, and a control shows the unchanged package passes. No real key is used: the
 * command's signing steps run against a stand-in signer, so their order and their undo are tested, and one arm runs
 * the real signer with a key the app does not pin.
 *
 *   node --test tools.win-manifest-sign-3725.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const TOOL = path.join(__dirname, 'tools', 'win-manifest-sign.js');
const { inspect, isStampOf, commitRefusal, BUILT, MIN_APP_FILES, main } = require(TOOL);
const SCRATCH = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-winsign-3725-'));
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const VERSION = '9.9.9';
const COMMIT = 'a'.repeat(40);
const PAGE = '<p>one</p>\n<meta content="__KOSMOS_VERSION__">\n<p>three</p>\n';
const shaOf = (files) => Object.fromEntries(Object.entries(files).map(([p, c]) => [p, sha(Buffer.from(c))]));

// A package that passes: two app files equal to the commit's, the stamped page, and two build products.
function pkg(change = () => {}) {
  const dir = fs.mkdtempSync(path.join(SCRATCH, 'p-'));
  const zipDir = path.join(dir, 'zip'), treeDir = path.join(dir, 'commit');
  const s = {
    tree: { 'engine/a.js': 'a\n', 'engine/manifest-verify.js': 'v\n', 'web/index.html': PAGE },
    zip: {
      'app/engine/a.js': 'a\n', 'app/engine/manifest-verify.js': 'v\n',
      'app/web/index.html': PAGE.replace('__KOSMOS_VERSION__', VERSION).replace(/\n/g, '\r\n'),
      'Kosmos.exe': 'exe', 'runtime/node.exe': 'node',
    },
    listed: null, entries: null, version: VERSION, zipBytes: Buffer.from('the zip'), min: 2,
  };
  s.manifest = { version: VERSION, platform: 'win32', arch: 'x64', artifact: 'kosmos-' + VERSION + '-win-x64.zip', sha256: sha(s.zipBytes),
    app: { commit: COMMIT, dirty: false }, connector: { commit: 'b'.repeat(40) } };
  change(s);
  const put = (root, files) => { fs.mkdirSync(root, { recursive: true }); for (const [p, c] of Object.entries(files)) { const f = path.join(root, p); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, c); } };
  put(zipDir, s.zip); put(treeDir, s.tree);
  s.manifest.files = s.entries || Object.entries(s.listed || shaOf(s.zip)).map(([p, h]) => ({ path: p, sha256: h }));
  if (s.noFiles) delete s.manifest.files;
  const manifestBytes = Buffer.from(JSON.stringify(s.manifest, null, 2));
  return { version: s.version, manifestBytes, zipBytes: s.zipBytes, zipDir, treeDir, minAppFiles: s.min,
    wantManifest: s.wantManifest || sha(manifestBytes), wantZip: s.wantZip || sha(s.zipBytes) };
}
const problems = (change) => inspect(pkg(change)).problems;
const page = (s, text) => { s.zip['app/web/index.html'] = text; };
const STAMP_OK = PAGE.replace('__KOSMOS_VERSION__', VERSION);

test('control: the unchanged package has no problem, and its counts are the package\'s', () => {
  const { problems: p, facts } = inspect(pkg());
  assert.deepEqual(p, []);
  assert.deepEqual({ files: facts.files, inZip: facts.inZip, same: facts.sameAsCommit, stamped: facts.stamped, built: facts.built },
    { files: 5, inZip: 5, same: 2, stamped: true, built: ['Kosmos.exe', 'runtime/node.exe'] });
});
test('control: the page with plain line feeds passes too', () => { assert.deepEqual(problems((s) => page(s, STAMP_OK)), []); });

const NOT_PAGE = /is not the app commit's page with only the version stamped: app\/web\/index\.html/;
const REFUSALS = [
  ['the manifest is not the one named', (s) => { s.wantManifest = '0'.repeat(64); }, /fetched manifest is not the one named/],
  ['the zip is not the one named', (s) => { s.wantZip = '0'.repeat(64); }, /fetched zip is not the one named/],
  ['the manifest is for another version', (s) => { s.manifest.version = '9.9.8'; }, /is for version "9\.9\.8"/],
  ['the manifest names another zip', (s) => { s.manifest.sha256 = '1'.repeat(64); }, /Windows install would refuse.*does not match/],
  ['the manifest names no platform', (s) => { delete s.manifest.platform; }, /Windows install would refuse.*is for undefined, not Windows/],
  ['the manifest is for Linux', (s) => { s.manifest.platform = 'linux'; }, /Windows install would refuse.*"linux", not Windows/],
  ['the manifest is for another processor', (s) => { s.manifest.arch = 'arm64'; }, /Windows install would refuse.*"arm64", not x64/],
  ['the manifest names another artifact', (s) => { s.manifest.artifact = 'x.tar.gz'; }, /Windows install would refuse.*names "x\.tar\.gz"/],
  ['the app was built from a changed tree', (s) => { s.manifest.app.dirty = true; }, /clean commit/],
  ['the manifest does not say whether the tree was clean', (s) => { delete s.manifest.app.dirty; }, /clean commit/],
  ['the manifest names no app commit', (s) => { s.manifest.app.commit = 'abc'; }, /names no app commit/],
  ['the manifest lists no files', (s) => { s.noFiles = true; }, /Windows install would refuse.*lists no files/],
  ['the manifest is a list', (s) => { s.manifest = []; s.noFiles = true; }, /not an object/],
  ['a listed file is missing from the zip', (s) => { s.listed = shaOf(s.zip); delete s.zip['Kosmos.exe']; }, /not in the zip with the listed sha256: Kosmos\.exe/],
  ['a listed file has other bytes in the zip', (s) => { s.listed = shaOf(s.zip); s.zip['Kosmos.exe'] = 'other'; }, /not in the zip with the listed sha256: Kosmos\.exe/],
  ['the zip holds a file the manifest does not list', (s) => { s.listed = shaOf(s.zip); s.zip['runtime/extra.dll'] = 'x'; }, /in the zip but not in the manifest: runtime\/extra\.dll/],
  ['a path is listed twice', (s) => { s.entries = Object.entries(shaOf(s.zip)).map(([p, h]) => ({ path: p, sha256: h })); s.entries.push(s.entries[0]); }, /listed twice: app\/engine\/a\.js/],
  ['an app file differs from the commit', (s) => { s.tree['engine/a.js'] = 'other\n'; }, /differs from the app commit: app\/engine\/a\.js/],
  ['an app file that the commit does not hold', (s) => { delete s.tree['engine/a.js']; s.min = 1; }, /not a file at the app commit and not a known build product: app\/engine\/a\.js/],
  ['a top-level file that is no known build product', (s) => { s.zip['extra.exe'] = 'x'; }, /not a known build product: extra\.exe/],
  ['a listed path climbs out of the package', (s) => { s.entries = [{ path: '../x', sha256: '2'.repeat(64) }]; }, /malformed/],
  ['a listed path uses a backslash', (s) => { s.entries = [{ path: 'runtime/..\\app\\engine\\a.js', sha256: '2'.repeat(64) }]; }, /malformed/],
  ['a listed path has an empty part', (s) => { s.entries = [{ path: 'app//engine/a.js', sha256: '2'.repeat(64) }]; }, /malformed/],
  ['a listed path has a dot part', (s) => { s.entries = [{ path: 'app/./engine/a.js', sha256: '2'.repeat(64) }]; }, /malformed/],
  ['a listed path has a control character', (s) => { s.entries = [{ path: 'app/engine/a\u0007.js', sha256: '2'.repeat(64) }]; }, /malformed/],
  ['a listed entry is null', (s) => { s.entries = [null]; }, /malformed/],
  ['the package has no page', (s) => { delete s.zip['app/web/index.html']; }, /the package has no app\/web\/index\.html/],
  ['too few app files to be an app', (s) => { s.min = 3; }, /only 2 app files equal to the commit \(a whole app has at least 3\)/],
  // The page: only the build's stamp may differ (review 1, B1 and W3).
  ['the version line carries more than the version', (s) => page(s, STAMP_OK.replace('">', '"><script src="https://example.invalid/x.js"></script>')), NOT_PAGE],
  ['the placeholder is left and another line carries the version', (s) => page(s, PAGE.replace('<p>three</p>', '<p>' + VERSION + '</p>')), NOT_PAGE],
  ['a second line differs', (s) => page(s, STAMP_OK.replace('<p>three</p>', '<p>THREE</p>')), NOT_PAGE],
  ['a line is added', (s) => page(s, STAMP_OK + '<p>four</p>\n'), NOT_PAGE],
  ['a line is removed', (s) => page(s, STAMP_OK.replace('<p>three</p>\n', '')), NOT_PAGE],
  ['a lone carriage return is added inside a line', (s) => page(s, STAMP_OK.replace('<p>three</p>', '<p>th\rree</p>')), NOT_PAGE],
  ['the page is stamped with another version', (s) => page(s, PAGE.replace('__KOSMOS_VERSION__', '9.9.8')), NOT_PAGE],
  ['the commit\'s page has no placeholder', (s) => { s.tree['web/index.html'] = STAMP_OK; page(s, STAMP_OK); }, NOT_PAGE],
];
for (const [name, change, want] of REFUSALS) {
  test('refused: ' + name, () => {
    const p = problems(change);
    assert.ok(p.some((line) => want.test(line)), 'no problem matched ' + want + ' in ' + JSON.stringify(p));
  });
}
test('the refusal table has its 36 rows (a row lost in an edit would pass by being absent)', () => {
  assert.equal(REFUSALS.length, 36);
});

test('the stamp is the build\'s: the first placeholder on each line, and nothing else', () => {
  const two = Buffer.from('a __KOSMOS_VERSION__ b __KOSMOS_VERSION__\nc __KOSMOS_VERSION__\n');
  assert.equal(isStampOf(Buffer.from('a 1.2.3 b __KOSMOS_VERSION__\nc 1.2.3\n'), two, '1.2.3'), true);
  assert.equal(isStampOf(Buffer.from('a 1.2.3 b 1.2.3\nc 1.2.3\n'), two, '1.2.3'), false);
  assert.equal(isStampOf(Buffer.from('a $& b\n'), Buffer.from('a __KOSMOS_VERSION__ b\n'), '$&'), true);   // the version is text, never a pattern
});

test('the floor for a whole app is far above a handful of files', () => { assert.ok(MIN_APP_FILES >= 300); });

test('the build products are named one by one, apart from the runtime folder', () => {
  const ok = ['Kosmos.exe', 'manifest.json', 'open-board.js', 'bin/kosmos', 'bin/kosmos.exe', 'bin/kosmos.ps1', 'bin/kosmos-cli.js',
    'app/release-notes.json', 'app/bin/kosmos-tunnel.exe', 'runtime/node.exe', '! READ ME FIRST - Windows will warn you.txt'];
  const not = ['app/bin/other.exe', 'bin/kosmos.cmd', 'app/engine/new.js', 'runtime/sub/x.dll', 'runtime/..\\x', 'kosmos.exe', 'app/manifest.json'];
  for (const p of ok) assert.ok(BUILT.some((re) => re.test(p)), p + ' should be a known build product');
  for (const p of not) assert.ok(!BUILT.some((re) => re.test(p)), p + ' should not be a known build product');
});

// ---- the command ----
const quiet = () => { const out = [], errs = []; return { out, errs, log: (l) => out.push(l), err: (l) => errs.push(l) }; };

test('the command: bad arguments are a usage error', () => {
  const H = '0'.repeat(64);
  for (const args of [[], ['9.9.9'], ['9.9.9', 'x', 'y'], ['v9.9.9', H, H], ['9.9.9', H, H, '--out'], ['9.9.9', H, H, '--out', '--x'], ['9.9.9', H, H, 'surplus'], ['9.9.9', H, H, '--force']]) {
    const q = quiet();
    assert.equal(main(args, q), 2, JSON.stringify(args));
    assert.match(q.errs.join('\n'), /usage:/);
  }
});

const git = (...a) => spawnSync('git', ['-C', __dirname, ...a], { encoding: 'utf8' });
const HEAD = git('rev-parse', 'HEAD');
const haveTools = process.platform !== 'win32' && HEAD.status === 0 && spawnSync('zip', ['-v'], { stdio: 'ignore' }).status === 0;
const skip = haveTools ? false : 'needs a git checkout and zip (not on Windows)';
const HEAD_SHA = HEAD.stdout.trim();
const HEAD_VERSION = haveTools ? JSON.parse(git('show', HEAD_SHA + ':package.json').stdout).version : VERSION;

// A staged pair made of real files of this checkout's HEAD commit, so the command's own read of the commit runs.
function staged(change = () => {}, opt = {}) {
  const dir = fs.mkdtempSync(path.join(SCRATCH, 'c-'));
  const src = path.join(dir, 'src'), z = path.join(dir, 'z'), out = path.join(dir, 'out');
  const commit = opt.commit || HEAD_SHA, version = HEAD_VERSION;
  const at = (p) => spawnSync('git', ['-C', __dirname, 'show', HEAD_SHA + ':' + p], { encoding: 'buffer', maxBuffer: 64 << 20 }).stdout;
  const files = {
    'app/engine/manifest-verify.js': at('engine/manifest-verify.js'), 'app/package.json': at('package.json'),
    'app/web/index.html': Buffer.from(at('web/index.html').toString('utf8').split('\n').map((l) => l.replace('__KOSMOS_VERSION__', () => version)).join('\n')),
    'Kosmos.exe': Buffer.from('exe'),
  };
  change(files);
  for (const [p, c] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(z, p)), { recursive: true }); fs.writeFileSync(path.join(z, p), c); }
  fs.mkdirSync(src);
  const zName = 'kosmos-' + version + '-win-x64.zip', zipFile = path.join(src, zName);
  assert.equal(spawnSync('zip', ['-q', '-r', '-X', zipFile, '.'], { cwd: z }).status, 0);
  const zipSha = sha(fs.readFileSync(zipFile));
  const manifest = { version, platform: 'win32', arch: 'x64', artifact: zName, sha256: zipSha, app: { commit, dirty: false }, connector: { commit: 'b'.repeat(40) },
    files: Object.entries(files).map(([p, c]) => ({ path: p, sha256: sha(c) })) };
  const mFile = path.join(src, 'kosmos-' + version + '-win-x64.manifest.json');
  fs.writeFileSync(mFile, JSON.stringify(manifest));
  const key = path.join(dir, 'key.pem');
  fs.writeFileSync(key, crypto.generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' }));
  return { src, out, key, version, mSha: sha(fs.readFileSync(mFile)), zipSha, mBytes: fs.readFileSync(mFile), sig: path.join(out, path.basename(mFile) + '.sig') };
}
// A stand-in for tools/lib/manifest-sign.js that keeps its contract: verify passes only for the bytes that were signed.
function fakeSigner(over = {}) {
  const calls = []; let signedBytes = null;
  const fn = (verb, ...a) => {
    calls.push(verb);
    if (over[verb]) return over[verb](...a);
    if (verb === 'sign') { signedBytes = fs.readFileSync(a[1]); fs.writeFileSync(a[2], 'SIGNATURE\n'); return 0; }
    if (verb === 'verify') return signedBytes && fs.readFileSync(a[0]).equals(signedBytes) ? 0 : 1;
    return 0;
  };
  return { fn, calls };
}
function runIn(s, deps = {}, args = null) {
  const q = quiet();
  const saved = { src: process.env.KOSMOS_WIN_SIGN_SRC, key: process.env.KOSMOS_WIN_SIGN_KEY };
  process.env.KOSMOS_WIN_SIGN_SRC = s.src; process.env.KOSMOS_WIN_SIGN_KEY = deps.key || s.key;
  try {
    const { key, ...rest } = deps;
    q.rc = main(args || [s.version, s.mSha, s.zipSha, '--out', s.out], { mainRef: 'HEAD', fetch: false, minAppFiles: 2, ...q, ...rest });
  } finally {
    for (const [k, v] of [['KOSMOS_WIN_SIGN_SRC', saved.src], ['KOSMOS_WIN_SIGN_KEY', saved.key]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
  q.left = fs.existsSync(s.out) ? fs.readdirSync(s.out).sort() : [];
  return q;
}
const DOWNLOADS = (s) => ['kosmos-' + s.version + '-win-x64.manifest.json', 'kosmos-' + s.version + '-win-x64.zip'];

test('the command: a good package is signed, in order, and only the downloads and the signature are left', { skip }, () => {
  const s = staged(), f = fakeSigner();
  const q = runIn(s, { signer: f.fn });
  assert.equal(q.rc, 0, q.errs.join('\n'));
  assert.deepEqual(f.calls, ['needs-sig', 'check', 'sign', 'verify', 'verify']);
  assert.equal(fs.readFileSync(s.sig, 'utf8'), 'SIGNATURE\n');
  assert.deepEqual(q.left, [...DOWNLOADS(s), path.basename(s.sig)].sort());
  const record = q.out.find((l) => l.startsWith('record: '));
  assert.match(record, /2 app files = the commit/);
  assert.match(record, /1 build products checked against the manifest only/);
  assert.match(record, /nothing was run on Windows/);
  assert.match(record, new RegExp('sig sha256 ' + sha(Buffer.from('SIGNATURE\n'))));
});

const SIGN_REFUSALS = [
  ['the release does not check signatures', { 'needs-sig': () => 1 }, /does not check signatures/, ['needs-sig']],
  ['the key is not pinned', { check: () => 1 }, /not one the app pins/, ['needs-sig', 'check']],
  ['signing fails', { sign: () => 1 }, /signing failed/, ['needs-sig', 'check', 'sign']],
  ['the signature does not verify', { verify: () => 1 }, /new signature does not verify/, ['needs-sig', 'check', 'sign', 'verify']],
  ['a verify that accepts anything (the control)', { verify: () => 0 }, /control failed: a changed manifest still verifies/, ['needs-sig', 'check', 'sign', 'verify', 'verify']],
];
for (const [name, over, want, calls] of SIGN_REFUSALS) {
  test('the command: no signature is left when ' + name, { skip }, () => {
    const s = staged(), f = fakeSigner(over);
    const q = runIn(s, { signer: f.fn });
    assert.equal(q.rc, 3);
    assert.match(q.errs.join('\n'), want);
    assert.deepEqual(f.calls, calls);
    assert.deepEqual(q.left, DOWNLOADS(s).sort());
  });
}

test('the command: a manifest swapped on disk while it is signed leaves no signature', { skip }, () => {
  const s = staged();
  const f = fakeSigner({ sign: (key, mFile, out) => { fs.writeFileSync(out, 'SIGNATURE\n'); fs.appendFileSync(mFile, ' '); return 0; } });
  const q = runIn(s, { signer: f.fn });
  assert.equal(q.rc, 3);
  assert.match(q.errs.join('\n'), /changed while it was being signed/);
  assert.equal(fs.existsSync(s.sig), false);
});

test('the command: the real signer refuses a key the app does not pin, and nothing is signed', { skip }, () => {
  const s = staged();
  const q = runIn(s, { signer: undefined });
  assert.equal(q.rc, 3, q.errs.join('\n'));
  assert.match(q.errs.join('\n'), /REFUSED, nothing signed: the key does not load or is not one the app pins/);
  assert.deepEqual(q.left, DOWNLOADS(s).sort());
});

test('the command: a file that is not the commit\'s is refused before the signer is asked anything', { skip }, () => {
  const s = staged((files) => { files['app/package.json'] = Buffer.from('{"changed":true}'); }), f = fakeSigner();
  const q = runIn(s, { signer: f.fn });
  assert.equal(q.rc, 3);
  assert.match(q.errs.join('\n'), /differs from the app commit: app\/package\.json/);
  assert.deepEqual(f.calls, []);
  assert.deepEqual(q.left, DOWNLOADS(s).sort());
});

test('the command: an app commit that is not on main is refused, though it is in the checkout and has the version', { skip }, () => {
  // A commit with HEAD's tree and no parent: in the object store, right version, and not an ancestor of HEAD.
  const made = spawnSync('git', ['-C', __dirname, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit-tree', HEAD_SHA + '^{tree}', '-m', 'winsign test: not on main'], { encoding: 'utf8' });
  assert.equal(made.status, 0, made.stderr);
  const stray = made.stdout.trim();
  assert.match(commitRefusal(stray, HEAD_VERSION, { mainRef: 'HEAD', fetch: false }), /is not on HEAD/);
  assert.equal(commitRefusal(HEAD_SHA, HEAD_VERSION, { mainRef: 'HEAD', fetch: false }), null);   // the control
  const s = staged(() => {}, { commit: stray }), f = fakeSigner();
  const q = runIn(s, { signer: f.fn });
  assert.equal(q.rc, 3);
  assert.match(q.errs.join('\n'), /is not on HEAD/);
  assert.deepEqual(f.calls, []);
});

test('the command: an app commit of another version, or one this checkout does not have, is refused', { skip }, () => {
  assert.match(commitRefusal(HEAD_SHA, '0.0.1', { mainRef: 'HEAD', fetch: false }), /is version ".*", not 0\.0\.1/);
  assert.match(commitRefusal('c'.repeat(40), HEAD_VERSION, { mainRef: 'HEAD', fetch: false }), /is not in this checkout/);
});

test('the command: hashes that are not the staged files\' are refused', { skip }, () => {
  const s = staged(), f = fakeSigner();
  const q = runIn(s, { signer: f.fn }, [s.version, '0'.repeat(64), s.zipSha, '--out', s.out]);
  assert.equal(q.rc, 3);
  assert.match(q.errs.join('\n'), /fetched manifest is not the one named/);
  assert.deepEqual(f.calls, []);
});

test('the command: a zip the installer\'s reader refuses is refused here', { skip }, () => {
  const s = staged((files) => { files['notallowed/x.txt'] = Buffer.from('x'); }), f = fakeSigner();
  const q = runIn(s, { signer: f.fn });
  assert.equal(q.rc, 3);
  assert.match(q.errs.join('\n'), /installer's zip reader refuses the zip/);
  assert.deepEqual(f.calls, []);
});

test('the command: a staged file that cannot be fetched is a refusal, not a crash', { skip }, () => {
  const s = staged();
  fs.rmSync(path.join(s.src, 'kosmos-' + s.version + '-win-x64.zip'));
  const q = runIn(s, { signer: fakeSigner().fn });
  assert.equal(q.rc, 3);
  assert.match(q.errs.join('\n'), /could not fetch kosmos-.*-win-x64\.zip/);
});

test('the command: a signature already in the folder is never overwritten, and other things in the folder are left', { skip }, () => {
  const s = staged(), f = fakeSigner();
  fs.mkdirSync(path.join(s.out, 'zip'), { recursive: true }); fs.writeFileSync(path.join(s.out, 'zip', 'precious.txt'), 'keep');
  fs.mkdirSync(path.join(s.out, 'commit')); fs.writeFileSync(path.join(s.out, 'commit', 'precious.txt'), 'keep');
  assert.equal(runIn(s, { signer: f.fn }).rc, 0);
  assert.equal(fs.readFileSync(path.join(s.out, 'zip', 'precious.txt'), 'utf8'), 'keep');
  assert.equal(fs.readFileSync(path.join(s.out, 'commit', 'precious.txt'), 'utf8'), 'keep');
  fs.writeFileSync(s.sig, 'earlier\n');
  const q = runIn(s, { signer: f.fn });
  assert.equal(q.rc, 3);
  assert.match(q.errs.join('\n'), /a signature is already at/);
  assert.equal(fs.readFileSync(s.sig, 'utf8'), 'earlier\n');
});
