'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * #3725: tools/win-manifest-sign.js signs a staged Windows manifest only when the staged files are what was named
 * and what the app commit holds. These tests are the refusals: each changes one thing in a package that passes, and
 * a control shows the unchanged package passes. No real key is used; the command's last arm shows a key the app
 * does not pin is refused and leaves no signature.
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
const { inspect, BUILT } = require(TOOL);
const SCRATCH = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-winsign-3725-'));
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const VERSION = '9.9.9';
const COMMIT = 'a'.repeat(40);

// A package that passes: two app files equal to the commit's, the stamped page, and two build products.
function pkg(change = () => {}) {
  const dir = fs.mkdtempSync(path.join(SCRATCH, 'p-'));
  const zipDir = path.join(dir, 'zip'), treeDir = path.join(dir, 'commit');
  const tree = { 'engine/a.js': 'a\n', 'engine/manifest-verify.js': 'v\n', 'web/index.html': '<p>one</p>\n<p>__VERSION__</p>\n<p>three</p>\n' };
  const zip = {
    'app/engine/a.js': 'a\n', 'app/engine/manifest-verify.js': 'v\n',
    'app/web/index.html': '<p>one</p>\r\n<p>' + VERSION + '</p>\r\n<p>three</p>\r\n',
    'Kosmos.exe': 'exe', 'runtime/node.exe': 'node',
  };
  const state = { tree, zip, listed: null, manifest: null, version: VERSION, zipBytes: Buffer.from('the zip') };
  state.manifest = { version: VERSION, sha256: sha(state.zipBytes), app: { commit: COMMIT, dirty: false }, connector: { commit: 'b'.repeat(40) } };
  change(state);
  const put = (root, files) => { for (const [p, c] of Object.entries(files)) { const f = path.join(root, p); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, c); } };
  put(zipDir, state.zip); put(treeDir, state.tree);
  fs.mkdirSync(zipDir, { recursive: true }); fs.mkdirSync(treeDir, { recursive: true });
  const listed = state.listed || Object.fromEntries(Object.entries(zip).map(([p, c]) => [p, sha(Buffer.from(c))]));
  state.manifest.files = Object.entries(listed).map(([p, h]) => ({ path: p, sha256: h }));
  if (state.noFiles) delete state.manifest.files;
  const manifestBytes = Buffer.from(JSON.stringify(state.manifest, null, 2));
  return {
    version: state.version, manifestBytes, zipBytes: state.zipBytes, zipDir, treeDir,
    wantManifest: state.wantManifest || sha(manifestBytes), wantZip: state.wantZip || sha(state.zipBytes),
  };
}
const problems = (change) => inspect(pkg(change)).problems;

test('control: the unchanged package has no problem, and its counts are the package\'s', () => {
  const { problems: p, facts } = inspect(pkg());
  assert.deepEqual(p, []);
  assert.deepEqual({ files: facts.files, inZip: facts.inZip, same: facts.sameAsCommit, stamped: facts.stamped, built: facts.built },
    { files: 5, inZip: 5, same: 2, stamped: true, built: ['Kosmos.exe', 'runtime/node.exe'] });
});

const REFUSALS = [
  ['the manifest is not the one named', (s) => { s.wantManifest = '0'.repeat(64); }, /fetched manifest is not the one named/],
  ['the zip is not the one named', (s) => { s.wantZip = '0'.repeat(64); }, /fetched zip is not the one named/],
  ['the manifest is for another version', (s) => { s.manifest.version = '9.9.8'; }, /is for version "9\.9\.8"/],
  ['the manifest names another zip', (s) => { s.manifest.sha256 = '1'.repeat(64); s.wantZip = sha(s.zipBytes); }, /names another zip/],
  ['the app was built from a changed tree', (s) => { s.manifest.app.dirty = true; }, /clean commit/],
  ['the manifest does not say whether the tree was clean', (s) => { delete s.manifest.app.dirty; }, /clean commit/],
  ['the manifest names no app commit', (s) => { s.manifest.app.commit = 'abc'; }, /names no app commit/],
  ['the manifest lists no files', (s) => { s.noFiles = true; }, /lists no files/],
  ['a listed file is missing from the zip', (s) => { delete s.zip['Kosmos.exe']; s.listed = { 'Kosmos.exe': sha(Buffer.from('exe')), 'app/engine/a.js': sha(Buffer.from('a\n')) }; }, /not in the zip with the listed sha256: Kosmos\.exe/],
  ['the zip holds a file the manifest does not list', (s) => { s.listed = { 'app/engine/a.js': sha(Buffer.from('a\n')) }; }, /in the zip but not in the manifest: Kosmos\.exe/],
  ['an app file differs from the commit', (s) => { s.tree['engine/a.js'] = 'other\n'; }, /differs from the app commit: app\/engine\/a\.js/],
  ['an app file that the commit does not hold', (s) => { delete s.tree['engine/a.js']; }, /not a file at the app commit and not a known build product: app\/engine\/a\.js/],
  ['a top-level file that is no known build product', (s) => { s.zip['extra.exe'] = 'x'; s.listed = Object.fromEntries(Object.entries(s.zip).map(([p, c]) => [p, sha(Buffer.from(c))])); }, /not a known build product: extra\.exe/],
  ['the page differs in two lines', (s) => { s.tree['web/index.html'] = '<p>ONE</p>\n<p>__VERSION__</p>\n<p>three</p>\n'; }, /differs from the app commit: app\/web\/index\.html/],
  ['the page differs in two lines, the first of them the version line', (s) => { s.tree['web/index.html'] = '<p>one</p>\n<p>__VERSION__</p>\n<p>THREE</p>\n'; }, /differs from the app commit: app\/web\/index\.html/],
  ['the page differs in one line that does not carry the version', (s) => { s.tree['web/index.html'] = '<p>ONE</p>\n<p>' + VERSION + '</p>\n<p>three</p>\n'; }, /differs from the app commit: app\/web\/index\.html/],
  ['the page has another number of lines', (s) => { s.tree['web/index.html'] = '<p>one</p>\n<p>__VERSION__</p>\n'; }, /differs from the app commit: app\/web\/index\.html/],
  ['a listed path climbs out of the package', (s) => { s.listed = { '../x': '2'.repeat(64) }; }, /malformed/],
];
for (const [name, change, want] of REFUSALS) {
  test('refused: ' + name, () => {
    const p = problems(change);
    assert.ok(p.some((line) => want.test(line)), 'no problem matched ' + want + ' in ' + JSON.stringify(p));
  });
}
test('the refusal table has its 18 rows (a row lost in an edit would pass by being absent)', () => {
  assert.equal(REFUSALS.length, 18);
});

test('refused: a listed file whose bytes in the zip are not the listed ones', () => {
  const p = problems((s) => { s.listed = Object.fromEntries(Object.entries(s.zip).map(([k, c]) => [k, sha(Buffer.from(c))])); s.listed['Kosmos.exe'] = '3'.repeat(64); });
  assert.ok(p.some((l) => /not in the zip with the listed sha256: Kosmos\.exe/.test(l)), JSON.stringify(p));
});

test('the build products are named one by one, apart from the runtime folder', () => {
  const ok = ['Kosmos.exe', 'manifest.json', 'open-board.js', 'bin/kosmos', 'bin/kosmos.exe', 'bin/kosmos.ps1', 'bin/kosmos-cli.js',
    'app/release-notes.json', 'app/bin/kosmos-tunnel.exe', 'runtime/node.exe', '! READ ME FIRST - Windows will warn you.txt'];
  const not = ['app/bin/other.exe', 'bin/kosmos.cmd', 'app/engine/new.js', 'runtime/sub/x.dll', 'kosmos.exe', 'app/manifest.json'];
  for (const p of ok) assert.ok(BUILT.some((re) => re.test(p)), p + ' should be a known build product');
  for (const p of not) assert.ok(!BUILT.some((re) => re.test(p)), p + ' should not be a known build product');
});

const run = (args, env = {}) => spawnSync(process.execPath, [TOOL, ...args], { encoding: 'utf8', env: { ...process.env, ...env } });

test('the command: bad arguments are a usage error, and no folder is made', () => {
  for (const args of [[], ['9.9.9'], ['9.9.9', 'x', 'y'], ['v9.9.9', '0'.repeat(64), '0'.repeat(64)], ['9.9.9', '0'.repeat(64), '0'.repeat(64), '--out']]) {
    const r = run(args);
    assert.equal(r.status, 2, JSON.stringify(args) + ' ' + r.stderr);
    assert.match(r.stderr, /usage:/);
  }
});

const HEAD = spawnSync('git', ['-C', __dirname, 'rev-parse', 'HEAD'], { encoding: 'utf8' });
const haveTools = process.platform !== 'win32' && HEAD.status === 0 && spawnSync('zip', ['-v'], { stdio: 'ignore' }).status === 0;
const skip = haveTools ? false : 'needs a git checkout, zip and unzip (not on Windows)';

// A staged pair made of two real files of this checkout's HEAD commit, so the command's own read of the commit runs.
function staged(change = () => {}) {
  const dir = fs.mkdtempSync(path.join(SCRATCH, 'c-'));
  const src = path.join(dir, 'src'), z = path.join(dir, 'z'), out = path.join(dir, 'out');
  const commit = HEAD.stdout.trim();
  const at = (p) => spawnSync('git', ['-C', __dirname, 'show', commit + ':' + p], { encoding: 'buffer', maxBuffer: 64 << 20 }).stdout;
  const files = { 'app/engine/manifest-verify.js': at('engine/manifest-verify.js'), 'app/package.json': at('package.json'), 'Kosmos.exe': Buffer.from('exe') };
  change(files);
  for (const [p, c] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(z, p)), { recursive: true }); fs.writeFileSync(path.join(z, p), c); }
  fs.mkdirSync(src);
  const zipFile = path.join(src, 'kosmos-' + VERSION + '-win-x64.zip');
  assert.equal(spawnSync('zip', ['-q', '-r', zipFile, '.'], { cwd: z }).status, 0);
  const zipSha = sha(fs.readFileSync(zipFile));
  const manifest = { version: VERSION, sha256: zipSha, app: { commit, dirty: false }, connector: { commit: 'b'.repeat(40) },
    files: Object.entries(files).map(([p, c]) => ({ path: p, sha256: sha(c) })) };
  const mFile = path.join(src, 'kosmos-' + VERSION + '-win-x64.manifest.json');
  fs.writeFileSync(mFile, JSON.stringify(manifest));
  const key = path.join(dir, 'key.pem');
  fs.writeFileSync(key, crypto.generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' }));
  return { src, out, key, mSha: sha(fs.readFileSync(mFile)), zipSha, sig: path.join(out, path.basename(mFile) + '.sig') };
}

test('the command: a package that is the commit gets as far as the key, and a key the app does not pin signs nothing', { skip }, () => {
  const s = staged();
  const r = run([VERSION, s.mSha, s.zipSha, '--out', s.out], { KOSMOS_WIN_SIGN_SRC: s.src, KOSMOS_WIN_SIGN_KEY: s.key });
  assert.equal(r.status, 3, r.stderr);
  assert.match(r.stderr, /REFUSED, nothing signed: the key does not load or is not one the app pins/);
  assert.equal(fs.existsSync(s.sig), false);
});

test('the command: a file that is not the commit\'s is refused before the key is read', { skip }, () => {
  const s = staged((files) => { files['app/package.json'] = Buffer.from('{"changed":true}'); });
  const r = run([VERSION, s.mSha, s.zipSha, '--out', s.out], { KOSMOS_WIN_SIGN_SRC: s.src, KOSMOS_WIN_SIGN_KEY: path.join(s.src, 'no-such-key') });
  assert.equal(r.status, 3, r.stderr);
  assert.match(r.stderr, /differs from the app commit: app\/package\.json/);
  assert.doesNotMatch(r.stderr, /key/);
  assert.equal(fs.existsSync(s.sig), false);
});

test('the command: hashes that are not the staged files\' are refused', { skip }, () => {
  const s = staged();
  const r = run([VERSION, '0'.repeat(64), s.zipSha, '--out', s.out], { KOSMOS_WIN_SIGN_SRC: s.src, KOSMOS_WIN_SIGN_KEY: s.key });
  assert.equal(r.status, 3, r.stderr);
  assert.match(r.stderr, /fetched manifest is not the one named/);
});

test('the command: a signature already in the folder is never overwritten', { skip }, () => {
  const s = staged();
  fs.mkdirSync(s.out, { recursive: true }); fs.writeFileSync(s.sig, 'earlier\n');
  const r = run([VERSION, s.mSha, s.zipSha, '--out', s.out], { KOSMOS_WIN_SIGN_SRC: s.src, KOSMOS_WIN_SIGN_KEY: s.key });
  assert.equal(r.status, 3, r.stderr);
  assert.match(r.stderr, /a signature is already at/);
  assert.equal(fs.readFileSync(s.sig, 'utf8'), 'earlier\n');
});
