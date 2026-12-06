'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * #3725: tools/win-manifest-sign.js signs a staged Windows manifest only when the staged package is exactly what the
 * app commit's own build script makes, the commit is on the remote's main, and a Windows install would accept the
 * manifest. These tests are the refusals: each changes one thing in a package that passes, and a control shows the
 * unchanged package passes. No real key is used: the signing steps run against a stand-in signer, so their order
 * and their undo are tested, and one arm runs the real signer with a key the app does not pin.
 *
 * The package under test is written out here by hand (PACKAGE below), not computed from the build script the way
 * the command computes it, so a wrong reading of the script by the command shows as a refusal of the control.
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
const { buildZip } = require('./test-support/zipfixture');

const TOOL = path.join(__dirname, 'tools', 'win-manifest-sign.js');
const { inspect, expectedFromCommit, isStampOf, commitRefusal, releaseCommit, runtimePins, runtimeFromPins, noKeyTwice, signedBefore, UNVERIFIED, RUNTIME, TOP_KEYS, MAIN_REF, MAC_BASES, BASES, CURL, main } = require(TOOL);
const SCRATCH = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-winsign-3725-'));
const sha = (b) => crypto.createHash('sha256').update(Buffer.from(b)).digest('hex');
const VERSION = '9.9.9';
const COMMIT = 'a'.repeat(40);
const PAGE = '<p>one</p>\n<meta content="__KOSMOS_VERSION__">\n<p>three</p>\n';
const STAMP_OK = PAGE.replace('__KOSMOS_VERSION__', VERSION);
const README = '! READ ME FIRST - Windows will warn you.txt';
const SCRIPT = [
  '#!/bin/bash', 'NODE_VERSION="${KOSMOS_NODE_VERSION:-1.2.3}"', 'WEBVIEW2_SDK_VERSION="1.0.4"', 'WEBVIEW2_SDK_SHA256="' + '9'.repeat(64) + '"', 'cp "$REPO/server.js" "$REPO/package.json" "$STAGE/app/"',
  'for f in "$REPO"/engine/*.js; do', '  case "$f" in *.test.js) ;; *) cp "$f" "$STAGE/app/engine/" ;; esac', 'done',
  'cp -R "$REPO/web" "$STAGE/app/web"', 'cp "$REPO/bin/agent-supervisor.sh" "$STAGE/app/bin/"',
  'TUNNEL_BIN="${KOSMOS_TUNNEL_BIN:-$HOME/work/kosmos-relay/dist/kosmos-tunnel.exe}"', 'KOSMOS_CLI_EXE="$REPO/tools/windows/cli/kosmos.exe"', 'LAUNCHER="$REPO/tools/windows/Kosmos.exe"',
  'cp "$TUNNEL_BIN" "$STAGE/app/bin/kosmos-tunnel.exe"', 'cp "$REPO/tools/kosmos-open-board.js" "$STAGE/open-board.js"',
  'tr -d \'\\r\' < "$REPO/tools/windows/kosmos.sh" > "$STAGE/bin/kosmos"', 'cp "$KOSMOS_CLI_EXE" "$STAGE/bin/kosmos.exe"',
  'cp "$TMP/node-v$NODE_VERSION-win-$ARCH/node.exe" "$STAGE/runtime/node.exe"', 'cp "$LAUNCHER" "$STAGE/Kosmos.exe"', '',
].join('\n');
// The commit. The two tools are real little programs: the command runs the commit's own notes command and reads
// the commit's own pinned keys when a test does not pass its own.
const TREE = () => ({
  'tools/build-kosmos-windows.sh': SCRIPT,
  'tools/whats-new-pool.js': 'const o = process.argv.find((a) => a.startsWith("--out=")).slice(6); require("fs").writeFileSync(o, "NOTES " + process.argv[3] + "\\n");\n',
  'package.json': JSON.stringify({ version: VERSION }) + '\n', 'server.js': 'server\n',
  'engine/a.js': 'a\n', 'engine/a.test.js': 'test\n', 'engine/manifest-verify.js': 'module.exports = { KEYS: ["K1"] };\n',
  'web/index.html': PAGE, 'web/sub/x.css': 'css\n', 'bin/agent-supervisor.sh': 'sup\n', 'bin/not-shipped.sh': 'no\n',
  'tools/kosmos-open-board.js': 'open\n', 'tools/windows/kosmos.sh': 'a\r\nb\r\n',
  'tools/windows/Kosmos.exe': 'exe', 'tools/windows/cli/kosmos.exe': 'cli',
});
const NODE = { version: 'v1.2.3', download_sha256: '6'.repeat(64) };
const LOADER = { sdk_version: '1.0.4', download_sha256: '9'.repeat(64) };
const CONN = () => ({ file: 'app/bin/kosmos-tunnel.exe', sha256: sha('tunnel'), commit: 'b'.repeat(40), signature: 'Valid' });
// What the two pinned downloads hold, as the command would have fetched them.
const RUNTIME_FILES = () => ({ node: NODE, webview2_loader: LOADER, files: new Map([['runtime/node.exe', Buffer.from('node')], ['runtime/LICENSE', Buffer.from('l')],
  ['runtime/WebView2Loader.dll', Buffer.from('dll')], ['runtime/WebView2Loader.LICENSE.txt', Buffer.from('l2')]]) });
const NOTES_BYTES = 'NOTES ' + VERSION + '\n';
// The package that commit's build makes, by hand.
const PACKAGE = () => {
  const p = {
    'app/server.js': 'server\n', 'app/package.json': JSON.stringify({ version: VERSION }) + '\n',
    'app/engine/a.js': 'a\n', 'app/engine/manifest-verify.js': 'module.exports = { KEYS: ["K1"] };\n',
    'app/web/index.html': STAMP_OK.replace(/\n/g, '\r\n'), 'app/web/sub/x.css': 'css\n', 'app/bin/agent-supervisor.sh': 'sup\n',
    'open-board.js': 'open\n', 'bin/kosmos': 'a\nb\n', 'app/release-notes.json': NOTES_BYTES,
    'Kosmos.exe': 'exe', 'bin/kosmos.exe': 'cli', 'app/bin/kosmos-tunnel.exe': 'tunnel', 'runtime/node.exe': 'node', 'runtime/LICENSE': 'l',
    'runtime/WebView2Loader.dll': 'dll', 'runtime/WebView2Loader.LICENSE.txt': 'l2', [README]: 'read me',
  };
  p['manifest.json'] = JSON.stringify({ product: 'kosmos', platform: 'win32', arch: 'x64', version: VERSION, source_sha: COMMIT, source_dirty: false,
    signatures: { 'Kosmos.exe': 'Valid', 'app/bin/kosmos-tunnel.exe': 'Valid' }, node: NODE, runtime_node_sha256: sha('node'), webview2_loader: LOADER, agents_supported: true, connector: CONN() });
  return p;
};
const put = (root, files) => { fs.mkdirSync(root, { recursive: true }); for (const [p, c] of Object.entries(files)) { const f = path.join(root, p); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, c); } };
const entriesOf = (files) => Object.entries(files).map(([p, c]) => ({ path: p, sha256: sha(c) }));
function manifestFor(zip, zipBytes, commit = COMMIT, version = VERSION) {
  return { manifest: 1, platform: 'win32', version, arch: 'x64', artifact: 'kosmos-' + version + '-win-x64.zip', sha256: sha(zipBytes),
    app: { commit, dirty: false }, node: NODE, webview2_loader: LOADER, built: { at: '2026-01-01T00:00:00.000Z', host: 'pc' },
    connector: { ...CONN(), sha256: sha(zip['app/bin/kosmos-tunnel.exe'] || '') }, pinned_keys: ['K1'] };
}

function pkg(change = () => {}) {
  const dir = fs.mkdtempSync(path.join(SCRATCH, 'p-'));
  const zipDir = path.join(dir, 'zip'), treeDir = path.join(dir, 'commit');
  const s = { tree: TREE(), zip: PACKAGE(), entries: null, zipBytes: Buffer.from('the zip'), notes: () => Buffer.from(NOTES_BYTES), keys: () => ['K1'], runtime: RUNTIME_FILES() };
  s.inner = (over) => { s.zip['manifest.json'] = JSON.stringify({ ...JSON.parse(s.zip['manifest.json']), ...over }); };
  s.manifest = manifestFor(s.zip, s.zipBytes);
  change(s);
  put(zipDir, s.zip); put(treeDir, s.tree);
  for (const d of s.emptyFolders || []) fs.mkdirSync(path.join(zipDir, d), { recursive: true });
  if (!Array.isArray(s.manifest)) s.manifest.files = s.entries || entriesOf(s.zip);
  if (s.noFiles) delete s.manifest.files;
  if (s.fixConnector) s.manifest.connector.sha256 = sha(s.zip['app/bin/kosmos-tunnel.exe']);
  const manifestBytes = Buffer.from((s.rawManifest || ((t) => t))(JSON.stringify(s.manifest, null, 2)));
  return { version: VERSION, manifestBytes, zipBytes: s.zipBytes, zipDir, treeDir, notes: s.notes, keys: s.keys, runtime: s.runtime,
    wantManifest: s.wantManifest || sha(manifestBytes), wantZip: s.wantZip || sha(s.zipBytes) };
}
const problems = (change) => inspect(pkg(change)).problems;
const page = (s, text) => { s.zip['app/web/index.html'] = text; };
const script = (s, from, to) => { assert.ok(s.tree['tools/build-kosmos-windows.sh'].includes(from)); s.tree['tools/build-kosmos-windows.sh'] = s.tree['tools/build-kosmos-windows.sh'].replace(from, to); };

test('control: the unchanged package has no problem, and its counts are the package\'s', () => {
  const { problems: p, facts } = inspect(pkg());
  assert.deepEqual(p, []);
  assert.equal(facts.fromPins, 4);
  assert.deepEqual({ files: facts.files, fromCommit: facts.fromCommit, unverified: facts.unverified }, { files: 19, fromCommit: 11, unverified: 2 });
});
test('control: the page with plain line feeds passes too', () => { assert.deepEqual(problems((s) => page(s, STAMP_OK)), []); });
test('control: a commit with a service key set ships both files, and that package passes', () => {
  assert.deepEqual(problems((s) => { for (const f of ['service-keys.json', 'service-keys.json.sig']) { s.tree['engine/' + f] = 'k'; s.zip['app/engine/' + f] = 'k'; } }), []);
});
test('the command reads the build script as written here: exactly these files come from the commit', () => {
  const p = pkg();
  assert.deepEqual([...expectedFromCommit(p.treeDir).keys()].sort(), ['Kosmos.exe', 'app/bin/agent-supervisor.sh', 'app/engine/a.js', 'app/engine/manifest-verify.js',
    'app/package.json', 'app/server.js', 'app/web/index.html', 'app/web/sub/x.css', 'bin/kosmos', 'bin/kosmos.exe', 'open-board.js']);
});
test('the real build script of this checkout can be followed, and stages the files the command calls unverifiable', () => {
  const dir = fs.mkdtempSync(path.join(SCRATCH, 'real-'));
  for (const f of ['tools/build-kosmos-windows.sh', 'server.js', 'package.json', 'tools/kosmos-open-board.js', 'tools/windows/kosmos-cli.js', 'tools/windows/kosmos.ps1', 'tools/windows/kosmos.sh', 'tools/windows/Kosmos.exe', 'tools/windows/cli/kosmos.exe', 'tools/windows/owner/kosmos-pipe-owner.exe']) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.copyFileSync(path.join(__dirname, f), path.join(dir, f));
  }
  put(dir, { 'engine/x.js': 'x', 'web/index.html': PAGE });
  for (const f of fs.readdirSync(path.join(__dirname, 'bin'))) put(dir, { ['bin/' + f]: 'b' });
  const want = [...expectedFromCommit(dir).keys()];
  for (const p of ['app/server.js', 'app/package.json', 'app/engine/x.js', 'app/web/index.html', 'open-board.js', 'bin/kosmos', 'bin/kosmos-cli.js', 'bin/kosmos.ps1', 'app/bin/agent-supervisor.sh', 'Kosmos.exe', 'bin/kosmos.exe', 'bin/terminal/kosmos.exe', 'bin/kosmos-pipe-owner.exe']) assert.ok(want.includes(p), p);
  const text = fs.readFileSync(path.join(__dirname, 'tools', 'build-kosmos-windows.sh'), 'utf8');
  for (const u of [...UNVERIFIED, ...Object.values(RUNTIME)]) assert.ok(text.includes('"$STAGE/' + u + '"'), 'the build script no longer stages ' + u);
  assert.equal(UNVERIFIED.length, 2);
  assert.equal(Object.values(RUNTIME).length, 4);
  const pins = runtimePins(dir);
  assert.match(pins.nodeVersion, /^\d+\.\d+\.\d+$/); assert.match(pins.loaderSha, /^[0-9a-f]{64}$/);
});
test('the pins are read from the build script, and a script that pins one of them twice or not at all is not followed', () => {
  const p = pkg();
  assert.deepEqual(runtimePins(p.treeDir), { nodeVersion: '1.2.3', loaderVersion: '1.0.4', loaderSha: '9'.repeat(64) });
  const f = path.join(p.treeDir, 'tools', 'build-kosmos-windows.sh'), text = fs.readFileSync(f, 'utf8');
  fs.writeFileSync(f, text + 'WEBVIEW2_SDK_SHA256="' + '1'.repeat(64) + '"\n');
  assert.throws(() => runtimePins(p.treeDir), /does not pin the WebView2 package/);
  fs.writeFileSync(f, text.replace('NODE_VERSION="${KOSMOS_NODE_VERSION:-1.2.3}"', 'NODE_VERSION="$(curl example.invalid)"'));
  assert.throws(() => runtimePins(p.treeDir), /does not pin the node version/);
});

const NOT_PAGE = /is not the app commit's page with only the version stamped: app\/web\/index\.html/;
const NOT_BUILD = (p) => new RegExp('not a file the app commit\'s build puts in the package: ' + p.replace(/[.\/]/g, '\\$&'));
const INNER_FREE = /package's own manifest\.json holds a field this command does not know or a field twice, or disagrees with the outer manifest/;
const INNER_BAD = /package's own manifest\.json does not name this commit/;
const REFUSALS = [
  ['the manifest is not the one named', (s) => { s.wantManifest = '0'.repeat(64); }, /fetched manifest is not the one named/],
  ['the zip is not the one named', (s) => { s.wantZip = '0'.repeat(64); }, /fetched zip is not the one named/],
  ['the manifest is for another version', (s) => { s.manifest.version = '9.9.8'; }, /is for version "9\.9\.8"/],
  ['the manifest names another zip', (s) => { s.manifest.sha256 = '1'.repeat(64); }, /Windows install would refuse.*does not match/],
  ['the manifest names no platform', (s) => { delete s.manifest.platform; }, /Windows install would refuse.*is for undefined, not Windows/],
  ['the manifest is for Linux', (s) => { s.manifest.platform = 'linux'; }, /Windows install would refuse.*"linux", not Windows/],
  ['the manifest is for another processor', (s) => { s.manifest.arch = 'arm64'; }, /Windows install would refuse.*"arm64", not x64/],
  ['the manifest names another artifact', (s) => { s.manifest.artifact = 'x.tar.gz'; }, /Windows install would refuse.*names "x\.tar\.gz"/],
  ['the manifest names a field twice', (s) => { s.rawManifest = (t) => '{"platform":"linux",' + t.trim().slice(1); }, /the manifest names a field twice/],
  ['the manifest is another format', (s) => { s.manifest.manifest = 99; }, /is format 99, not 1/],
  ['the manifest pins another key', (s) => { s.manifest.pinned_keys = ['K1', 'EVIL']; }, /not the keys the app commit pins/],
  ['the manifest pins no key', (s) => { delete s.manifest.pinned_keys; }, /not the keys the app commit pins/],
  ['the app was built from a changed tree', (s) => { s.manifest.app.dirty = true; }, /clean commit/],
  ['the manifest does not say whether the tree was clean', (s) => { delete s.manifest.app.dirty; }, /clean commit/],
  ['the manifest names no app commit', (s) => { s.manifest.app.commit = 'abc'; }, /names no app commit/],
  ['the app commit is a list holding a commit', (s) => { s.manifest.app.commit = [COMMIT]; }, /names no app commit/],
  ['the manifest lists no files', (s) => { s.noFiles = true; }, /Windows install would refuse.*lists no files/],
  ['the manifest is a list', (s) => { s.manifest = []; }, /not an object/],
  ['the connector entry names other bytes', (s) => { s.manifest.connector.sha256 = '4'.repeat(64); }, /connector entry is not the listed app\/bin\/kosmos-tunnel\.exe/],
  ['the connector entry names another file', (s) => { s.manifest.connector.file = 'Kosmos.exe'; }, /connector entry is not the listed/],
  ['the manifest holds a field a Mac install reads', (s) => { s.manifest.setup_sha256 = '7'.repeat(64); }, /holds a field this command does not know: setup_sha256/],
  ['the app entry holds another field', (s) => { s.manifest.app.extra = 1; }, /app entry holds more than commit and dirty/],
  ['a files entry holds another field', (s) => { s.entries = entriesOf(s.zip); s.entries[0].mode = 'x'; }, /malformed/],
  ['the connector entry names no commit', (s) => { s.manifest.connector.commit = 'x\ny'; }, /connector entry is not file, sha256, a commit and a signature state/],
  ['the connector entry holds another field', (s) => { s.manifest.connector.run = 'x'; }, /connector entry is not file, sha256, a commit and a signature state/],
  ['the built entry holds another field', (s) => { s.manifest.built.note = 'x'; }, /built entry is not a time and a host/],
  ['the manifest names another node than the build pins', (s) => { s.manifest.node = { version: 'v1.2.3', download_sha256: '5'.repeat(64) }; }, /node the manifest names is not the one the app commit's build pins/],
  ['the manifest names another WebView2 loader than the build pins', (s) => { s.manifest.webview2_loader = { sdk_version: '9', download_sha256: '9'.repeat(64) }; }, /WebView2 loader the manifest names is not the one/],
  // the zip against the manifest
  ['the zip holds an empty folder', (s) => { s.emptyFolders = ['app/node_modules']; }, /a folder in the zip that no listed file is in: app\/node_modules/],
  ['a listed file is missing from the zip', (s) => { s.entries = entriesOf(s.zip); delete s.zip['Kosmos.exe']; }, /not in the zip with the listed sha256: Kosmos\.exe/],
  ['a listed file has other bytes in the zip', (s) => { s.entries = entriesOf(s.zip); s.zip['Kosmos.exe'] = 'other'; }, /not in the zip with the listed sha256: Kosmos\.exe/],
  ['the zip holds a file the manifest does not list', (s) => { s.entries = entriesOf(s.zip); s.zip['runtime/extra.dll'] = 'x'; }, /in the zip but not in the manifest: runtime\/extra\.dll/],
  ['a path is listed twice', (s) => { s.entries = entriesOf(s.zip); s.entries.push(s.entries[0]); }, /listed twice: app\/server\.js/],
  ['a path is listed again in another case', (s) => { s.entries = entriesOf(s.zip); s.entries.push({ path: 'app/SERVER.js', sha256: sha('server\n') }); }, /listed again in another case: app\/SERVER\.js/],
  ['a listed path climbs out of the package', (s) => { s.entries = [{ path: '../x', sha256: '2'.repeat(64) }]; }, /malformed/],
  ['a listed path uses a backslash', (s) => { s.entries = [{ path: 'runtime/..\\app\\engine\\a.js', sha256: '2'.repeat(64) }]; }, /malformed/],
  ['a listed path has an empty part', (s) => { s.entries = [{ path: 'app//engine/a.js', sha256: '2'.repeat(64) }]; }, /malformed/],
  ['a listed path has a dot part', (s) => { s.entries = [{ path: 'app/./engine/a.js', sha256: '2'.repeat(64) }]; }, /malformed/],
  ['a listed path has a control character', (s) => { s.entries = [{ path: 'app/engine/a\u0007.js', sha256: '2'.repeat(64) }]; }, /malformed/],
  ['a listed entry is null', (s) => { s.entries = [null]; }, /malformed/],
  // the package against the commit
  ['an app file differs from the commit', (s) => { s.zip['app/engine/a.js'] = 'other\n'; }, /differs from the app commit: app\/engine\/a\.js/],
  ['a file in a web subfolder differs from the commit', (s) => { s.zip['app/web/sub/x.css'] = 'other\n'; }, /differs from the app commit: app\/web\/sub\/x\.css/],
  ['the board opener differs from the commit', (s) => { s.zip['open-board.js'] = 'evil\n'; }, /differs from the app commit: open-board\.js/],
  ['the shell wrapper differs from the commit', (s) => { s.zip['bin/kosmos'] = 'a\nb\nevil\n'; }, /differs from the app commit: bin\/kosmos/],
  ['the shell wrapper kept its carriage returns', (s) => { s.zip['bin/kosmos'] = 'a\r\nb\r\n'; }, /differs from the app commit: bin\/kosmos/],
  ['the launcher is not the commit\'s', (s) => { s.zip['Kosmos.exe'] = 'evil'; }, /differs from the app commit: Kosmos\.exe/],
  ['the command-line program is not the commit\'s', (s) => { s.zip['bin/kosmos.exe'] = 'evil'; }, /differs from the app commit: bin\/kosmos\.exe/],
  ['node.exe is not the one in the pinned download, though both manifests follow it', (s) => { s.zip['runtime/node.exe'] = 'evil'; s.inner({ runtime_node_sha256: sha('evil') }); }, /is not the file in the download the app commit's build pins: runtime\/node\.exe/],
  ['the WebView2 loader is not the one in the pinned download', (s) => { s.zip['runtime/WebView2Loader.dll'] = 'evil'; }, /is not the file in the download the app commit's build pins: runtime\/WebView2Loader\.dll/],
  ['an app file of the commit is left out', (s) => { delete s.zip['app/engine/a.js']; }, /missing from the package: app\/engine\/a\.js/],
  ['a build-machine file is left out', (s) => { delete s.zip['runtime/WebView2Loader.dll']; }, /missing from the package: runtime\/WebView2Loader\.dll/],
  ['the notes are left out', (s) => { delete s.zip['app/release-notes.json']; }, /missing from the package: app\/release-notes\.json/],
  ['the page is left out', (s) => { delete s.zip['app/web/index.html']; }, /missing from the package: app\/web\/index\.html/],
  ['an engine test file is shipped', (s) => { s.zip['app/engine/a.test.js'] = 'test\n'; }, NOT_BUILD('app/engine/a.test.js')],
  ['a file of the commit that the build does not ship', (s) => { s.zip['app/bin/not-shipped.sh'] = 'no\n'; }, NOT_BUILD('app/bin/not-shipped.sh')],
  ['a new file beside node.exe', (s) => { s.zip['runtime/version.dll'] = 'x'; }, NOT_BUILD('runtime/version.dll')],
  ['a new top-level program', (s) => { s.zip['extra.exe'] = 'x'; }, NOT_BUILD('extra.exe')],
  ['the notes are not the commit\'s', (s) => { s.zip['app/release-notes.json'] = 'other'; }, /is not what the app commit's notes command writes/],
  ['the inner manifest names another commit', (s) => s.inner({ source_sha: 'c'.repeat(40) }), INNER_BAD],
  ['the inner manifest says the tree was changed', (s) => s.inner({ source_dirty: true }), INNER_BAD],
  ['the inner manifest is for another version', (s) => s.inner({ version: '9.9.8' }), INNER_BAD],
  ['the inner manifest names another node.exe', (s) => s.inner({ runtime_node_sha256: '5'.repeat(64) }), INNER_BAD],
  ['the inner manifest names no processor', (s) => s.inner({ arch: undefined }), INNER_BAD],
  ['the inner manifest names another node', (s) => s.inner({ node: { version: 'v9.9.9' } }), INNER_BAD],
  ['the inner manifest names another connector', (s) => s.inner({ connector: { file: 'app/bin/kosmos-tunnel.exe', sha256: '8'.repeat(64) } }), INNER_BAD],
  ['the inner manifest holds a field the command does not know', (s) => s.inner({ extra: 1 }), INNER_FREE],
  ['the inner manifest is another product', (s) => s.inner({ product: 'not-kosmos' }), INNER_FREE],
  ['the inner manifest names another connector commit than the outer', (s) => s.inner({ connector: { ...CONN(), commit: 'c'.repeat(40) } }), INNER_FREE],
  ['the inner manifest states a signature for another file', (s) => s.inner({ signatures: { 'Kosmos.exe': 'Valid', 'app/bin/kosmos-tunnel.exe': 'Valid', 'x.exe': 'Valid' } }), INNER_FREE],
  ['the inner manifest names a field twice (the launcher reads the first, JSON.parse the last)', (s) => { s.zip['manifest.json'] = '{"version":"0.0.1","product":"evil",' + s.zip['manifest.json'].slice(1); }, INNER_FREE],
  ['the inner manifest names a nested field twice', (s) => { s.zip['manifest.json'] = s.zip['manifest.json'].replace('"node":{', '"node":{"version":"v0.0.1",'); }, INNER_FREE],
  ['the inner manifest says agents are not supported', (s) => s.inner({ agents_supported: false }), INNER_FREE],
  ['the inner manifest is not JSON', (s) => { s.zip['manifest.json'] = 'x'; }, INNER_BAD],
  // the build script
  ['the build script has a copy of a shape the command cannot follow', (s) => script(s, 'cp "$LAUNCHER" "$STAGE/Kosmos.exe"', 'cp "$LAUNCHER" "$STAGE/Kosmos.exe" && cp "$REPO/x" "$STAGE/y"'), /a copy in the build script that this command cannot follow/],
  ['the build script copies with a glob', (s) => script(s, 'cp -R "$REPO/web" "$STAGE/app/web"', 'cp "$REPO"/web/* "$STAGE/app/web/"'), /cannot follow/],
  ['the build script no longer has the engine loop', (s) => script(s, 'for f in "$REPO"/engine/*.js; do', 'for f in "$REPO"/engine/*; do'), /no longer copies the engine/],
  ['the build script stages a built file the command does not know', (s) => script(s, 'cp "$LAUNCHER" "$STAGE/Kosmos.exe"', 'cp "$LAUNCHER" "$STAGE/Kosmos.exe"\ncp "$OTHER" "$STAGE/helper.exe"'), /stages a built file this command does not know: helper\.exe/],
  ['the build script sets a copied variable twice', (s) => script(s, 'cp "$LAUNCHER" "$STAGE/Kosmos.exe"', 'LAUNCHER="$REPO/tools/windows/other.exe"\ncp "$LAUNCHER" "$STAGE/Kosmos.exe"'), /stages a built file this command does not know: Kosmos\.exe/],
  ['the build script copies a file the commit does not hold', (s) => { delete s.tree['server.js']; }, /copies server\.js, which the commit does not hold/],
  ['the commit has no build script', (s) => { delete s.tree['tools/build-kosmos-windows.sh']; }, /has no tools\/build-kosmos-windows\.sh/],
  ['the commit holds a service key set without its signature', (s) => { s.tree['engine/service-keys.json'] = 'k'; }, /without the other/],
  ['the commit\'s notes command fails', (s) => { s.notes = () => { throw new Error('the commit\'s notes command did not write the release notes'); }; }, /notes command did not write/],
  // the page: only the build's stamp may differ
  ['the version line carries more than the version', (s) => page(s, STAMP_OK.replace('">', '"><script src="https://example.invalid/x.js"></script>')), NOT_PAGE],
  ['the placeholder is left and another line carries the version', (s) => page(s, PAGE.replace('<p>three</p>', '<p>' + VERSION + '</p>')), NOT_PAGE],
  ['a second line differs', (s) => page(s, STAMP_OK.replace('<p>three</p>', '<p>THREE</p>')), NOT_PAGE],
  ['a line is added', (s) => page(s, STAMP_OK + '<p>four</p>\n'), NOT_PAGE],
  ['a line is removed', (s) => page(s, STAMP_OK.replace('<p>three</p>\n', '')), NOT_PAGE],
  ['a lone carriage return is added inside a line', (s) => page(s, STAMP_OK.replace('<p>three</p>', '<p>th\rree</p>')), NOT_PAGE],
  ['the page is stamped with another version', (s) => page(s, PAGE.replace('__KOSMOS_VERSION__', '9.9.8')), NOT_PAGE],
  ['a byte that is not text stands where the commit has a replacement character', (s) => { s.tree['web/index.html'] = Buffer.concat([Buffer.from(PAGE), Buffer.from([0xef, 0xbf, 0xbd])]); page(s, Buffer.concat([Buffer.from(STAMP_OK), Buffer.from([0xff])])); }, NOT_PAGE],
  ['the commit\'s page has no placeholder', (s) => { s.tree['web/index.html'] = STAMP_OK; page(s, STAMP_OK); }, NOT_PAGE],
];
for (const [name, change, want] of REFUSALS) {
  test('refused: ' + name, () => {
    const p = problems(change);
    assert.ok(p.some((line) => want.test(line)), 'no problem matched ' + want + ' in ' + JSON.stringify(p));
  });
}
test('the refusal table has its 91 rows (a row lost in an edit would pass by being absent)', () => { assert.equal(REFUSALS.length, 91); });

test('every field of a real Windows manifest is one the command knows', () => {
  assert.deepEqual([...TOP_KEYS].sort(), ['app', 'arch', 'artifact', 'built', 'connector', 'files', 'manifest', 'node', 'pinned_keys', 'platform', 'sha256', 'version', 'webview2_loader']);
  for (const k of ['setup_sha256', 'tmux_sha256']) assert.equal(TOP_KEYS.includes(k), false);
  // and the builder's own manifest holds no field outside that list: a field added there must be added here, knowingly
  const built = require('./tools/lib/win-release-manifest.js').manifestObject({ files: [], zipBytes: Buffer.from('z'), version: VERSION, arch: 'x64', inner: JSON.parse(PACKAGE()['manifest.json']), keys: ['K1'] });
  assert.ok(Object.keys(built).length >= 10, 'the builder returned no manifest');
  assert.deepEqual(Object.keys(built).filter((k) => !TOP_KEYS.includes(k)), []);
});
test('no field twice: counted in the text against the parsed value, nested too; a real manifest passes', () => {
  const real = PACKAGE()['manifest.json'];
  assert.equal(noKeyTwice(real, JSON.parse(real)), true);
  assert.equal(noKeyTwice('{"a":1,"b":{"a":2}}', { a: 1, b: { a: 2 } }), true, 'the same name at two depths is not a repeat');
  assert.equal(noKeyTwice('{"a":1,"a":2}', JSON.parse('{"a":1,"a":2}')), false);
  assert.equal(noKeyTwice('{"b":{"a":1,"a":2}}', JSON.parse('{"b":{"a":1,"a":2}}')), false);
  assert.equal(noKeyTwice('{"a":1,"\\u0061":2}', JSON.parse('{"a":1,"\\u0061":2}')), false, 'an escaped spelling of the same key');
  assert.equal(noKeyTwice('{"a" : 1}', { a: 1 }), true);
});
test('downloads are https only, with no curlrc, and the Mac release\'s manifest comes from the Mac\'s own host alone', () => {
  for (const flag of ['-q', '--proto', '=https', '--proto-redir']) assert.ok(CURL.includes(flag), flag);
  assert.deepEqual(MAC_BASES, ['https://installkosmos.com/dist']);
  assert.equal(BASES.includes('https://dl.chaoskosmos.com'), true);
  assert.equal(MAC_BASES.includes('https://dl.chaoskosmos.com'), false, 'the Windows PC publishes there');
});
const HAS_UNZIP = spawnSync('unzip', ['-v'], { stdio: 'ignore' }).status === 0;
test('the pinned downloads: the node archive must be the one nodejs.org lists and the loader package the one the script pins', { skip: HAS_UNZIP ? false : 'NOT RUN: this machine has no unzip, which the command uses to read the two archives' }, () => {
  const p = pkg();
  const nodeZip = buildZip([{ name: 'node-v1.2.3-win-x64/node.exe', data: Buffer.from('NODE'), method: 8 }, { name: 'node-v1.2.3-win-x64/LICENSE', data: Buffer.from('NL'), method: 8 }]);
  const nupkg = buildZip([{ name: 'build/native/x64/WebView2Loader.dll', data: Buffer.from('DLL'), method: 8 }, { name: 'build/native/arm64/WebView2Loader.dll', data: Buffer.from('OTHER'), method: 8 }, { name: 'LICENSE.txt', data: Buffer.from('LL'), method: 8 }]);
  const f = path.join(p.treeDir, 'tools', 'build-kosmos-windows.sh');
  fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace('9'.repeat(64), sha(nupkg)));
  const served = (over = {}) => ({ 'https://nodejs.org/dist/v1.2.3/node-v1.2.3-win-x64.zip': nodeZip,
    'https://nodejs.org/dist/v1.2.3/SHASUMS256.txt': Buffer.from('0'.repeat(64) + '  node-v1.2.3-win-arm64.zip\n' + sha(nodeZip) + '  node-v1.2.3-win-x64.zip\n'),
    'https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/1.0.4/microsoft.web.webview2.1.0.4.nupkg': nupkg, ...over });
  const run = (files) => { const asked = []; const dir = fs.mkdtempSync(path.join(SCRATCH, 'dl-'));
    const r = runtimeFromPins(p.treeDir, dir, (url, dest) => { asked.push(url); if (!files[url]) throw new Error('could not download ' + url); fs.writeFileSync(dest, files[url]); }); return { r, asked }; };
  const { r, asked } = run(served());
  assert.deepEqual(asked.sort(), Object.keys(served()).sort(), 'exactly the three pinned addresses, all https');
  assert.deepEqual(r.node, { version: 'v1.2.3', download_sha256: sha(nodeZip) });
  assert.deepEqual(r.webview2_loader, { sdk_version: '1.0.4', download_sha256: sha(nupkg) });
  assert.deepEqual([...r.files].map(([k, v]) => [k, v.toString()]), [['runtime/node.exe', 'NODE'], ['runtime/LICENSE', 'NL'], ['runtime/WebView2Loader.dll', 'DLL'], ['runtime/WebView2Loader.LICENSE.txt', 'LL']]);
  const other = buildZip([{ name: 'node-v1.2.3-win-x64/node.exe', data: Buffer.from('EVIL'), method: 8 }, { name: 'node-v1.2.3-win-x64/LICENSE', data: Buffer.from('NL'), method: 8 }]);
  assert.throws(() => run(served({ 'https://nodejs.org/dist/v1.2.3/node-v1.2.3-win-x64.zip': other })), /not the one nodejs\.org lists/);
  assert.throws(() => run(served({ 'https://nodejs.org/dist/v1.2.3/SHASUMS256.txt': Buffer.from(sha(nodeZip) + '  node-v1.2.3-win-arm64.zip\n') })), /not the one nodejs\.org lists/, 'the sha listed for another archive');
  const otherPkg = buildZip([{ name: 'build/native/x64/WebView2Loader.dll', data: Buffer.from('EVIL'), method: 8 }, { name: 'LICENSE.txt', data: Buffer.from('LL'), method: 8 }]);
  assert.throws(() => run(served({ 'https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/1.0.4/microsoft.web.webview2.1.0.4.nupkg': otherPkg })), /not the one the build script pins/);
  const noExe = buildZip([{ name: 'node-v1.2.3-win-x64/LICENSE', data: Buffer.from('NL'), method: 8 }]);
  assert.throws(() => run(served({ 'https://nodejs.org/dist/v1.2.3/node-v1.2.3-win-x64.zip': noExe, 'https://nodejs.org/dist/v1.2.3/SHASUMS256.txt': Buffer.from(sha(noExe) + '  node-v1.2.3-win-x64.zip\n') })), /could not read node-v1\.2\.3-win-x64\/node\.exe/);
  const gone = served(); delete gone['https://nodejs.org/dist/v1.2.3/SHASUMS256.txt'];
  assert.throws(() => run(gone), /could not download/);
});
test('the stamp is the build\'s: the first placeholder on each line, and nothing else', () => {
  const two = Buffer.from('a __KOSMOS_VERSION__ b __KOSMOS_VERSION__\nc __KOSMOS_VERSION__\n');
  assert.equal(isStampOf(Buffer.from('a 1.2.3 b __KOSMOS_VERSION__\nc 1.2.3\n'), two, '1.2.3'), true);
  assert.equal(isStampOf(Buffer.from('a 1.2.3 b 1.2.3\nc 1.2.3\n'), two, '1.2.3'), false);
  assert.equal(isStampOf(Buffer.from('a $& b\n'), Buffer.from('a __KOSMOS_VERSION__ b\n'), '$&'), true);   // the version is text, never a pattern
});

test('the signing log: the last manifest signed for a version, none for another, and an unreadable log is not an empty one', () => {
  const f = path.join(fs.mkdtempSync(path.join(SCRATCH, 'log-')), 'log');
  assert.equal(signedBefore(f, '9.9.9'), null);
  fs.writeFileSync(f, '2026-12-04 12:08:29 CST signed win x64 9.9.9 manifest sha256 ' + 'a'.repeat(64) + ' -> sig sha256 x\nnoise\nsigned win x64 9.9.90 manifest sha256 ' + 'b'.repeat(64) + '\n');
  assert.deepEqual(signedBefore(f, '9.9.9'), ['a'.repeat(64)]);
  assert.deepEqual(signedBefore(f, '9.9.90'), ['b'.repeat(64)]);
  fs.appendFileSync(f, 'signed win x64 9.9.9 manifest sha256 ' + 'c'.repeat(64) + '\nsigned win x64 9.9.9 manifest sha256 ' + 'a'.repeat(64) + '\n');
  assert.deepEqual(signedBefore(f, '9.9.9'), ['a'.repeat(64), 'c'.repeat(64), 'a'.repeat(64)], 'one per line, in the log\'s order, so the last is the one signed last');
  assert.equal(signedBefore(f, '9.9'), null);
  assert.throws(() => signedBefore(path.dirname(f), '9.9.9'), /cannot be read/);
});

// ---- the command, in a small repository of its own with a remote ----
const quiet = () => { const out = [], errs = []; return { out, errs, log: (l) => out.push(l), err: (l) => errs.push(l) }; };
test('the command: bad arguments are a usage error', () => {
  const H = '0'.repeat(64);
  for (const args of [[], ['9.9.9'], ['9.9.9', 'x', 'y'], ['v9.9.9', H, H], ['9.9.9', H, H, '--out'], ['9.9.9', H, H, '--out', '--x'], ['9.9.9', H, H, 'surplus'], ['9.9.9', H, H, '--force']]) {
    const q = quiet();
    assert.equal(main(args, q), 2, JSON.stringify(args));
    assert.match(q.errs.join('\n'), /usage:/);
  }
});

const gitIn = (dir, ...a) => { const r = spawnSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'tag.gpgsign=false', ...a], { encoding: 'utf8' }); assert.equal(r.status, 0, 'git ' + a.join(' ') + ': ' + r.stderr); return r.stdout.trim(); };
// A remote whose main holds TREE at the version, a clone of it, and a pushed branch commit that is not on main.
function repo() {
  const dir = fs.mkdtempSync(path.join(SCRATCH, 'r-'));
  const origin = path.join(dir, 'origin.git'), clone = path.join(dir, 'clone');
  fs.mkdirSync(origin); gitIn(origin, 'init', '-q', '--bare', '-b', 'main');
  fs.mkdirSync(clone); gitIn(clone, 'init', '-q', '-b', 'main'); gitIn(clone, 'remote', 'add', 'origin', origin);
  put(clone, TREE()); gitIn(clone, 'add', '-A'); gitIn(clone, 'commit', '-q', '-m', 'the release');
  const onMain = gitIn(clone, 'rev-parse', 'HEAD');
  gitIn(clone, 'push', '-q', 'origin', 'main');
  gitIn(clone, 'checkout', '-q', '-b', 'side'); put(clone, { 'engine/a.js': 'evil\n' }); gitIn(clone, 'add', '-A'); gitIn(clone, 'commit', '-q', '-m', 'not reviewed');
  const stray = gitIn(clone, 'rev-parse', 'HEAD');
  gitIn(clone, 'push', '-q', 'origin', 'side'); gitIn(clone, 'checkout', '-q', 'main');
  return { clone, origin, onMain, stray };
}
// The release key of these tests: the Mac release's manifest is signed with it, and the command is told to trust it.
const REL = crypto.generateKeyPairSync('ed25519');
const REL_KEYS = [REL.publicKey.export({ type: 'spki', format: 'der' }).toString('base64')];
function macRelease(src, commit, { key = REL.privateKey, over = {}, version = VERSION } = {}) {
  const bytes = Buffer.from(JSON.stringify({ manifest: 1, version, arch: 'arm64', artifact: 'kosmos-arm64.tar.gz', sha256: '0'.repeat(64), app: { commit, dirty: false }, ...over }));
  const name = path.join(src, 'kosmos-' + VERSION + '-arm64.manifest.json');
  fs.writeFileSync(name, bytes); fs.writeFileSync(name + '.sig', crypto.sign(null, bytes, key).toString('base64') + '\n');
}
function staged(r, change = () => {}, commit = r.onMain, cutFrom = commit) {
  const dir = fs.mkdtempSync(path.join(SCRATCH, 'c-'));
  const src = path.join(dir, 'src'), out = path.join(dir, 'out');
  const zip = PACKAGE();
  zip['manifest.json'] = JSON.stringify({ ...JSON.parse(zip['manifest.json']), source_sha: commit });
  const s = { zip, top: null };
  change(s);
  const zipBytes = buildZip(Object.entries(s.zip).map(([name, data]) => ({ name, data: Buffer.from(data), method: 8 })));
  const manifest = manifestFor(s.zip, zipBytes, commit);
  manifest.files = entriesOf(s.zip);
  put(src, {});
  macRelease(src, cutFrom);
  const mFile = path.join(src, 'kosmos-' + VERSION + '-win-x64.manifest.json');
  fs.writeFileSync(mFile, JSON.stringify(manifest)); fs.writeFileSync(path.join(src, 'kosmos-' + VERSION + '-win-x64.zip'), zipBytes);
  const key = path.join(dir, 'key.pem');
  fs.writeFileSync(key, crypto.generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' }));
  return { root: r.clone, src, out, key, logFile: path.join(dir, 'signing.log'), mSha: sha(fs.readFileSync(mFile)), zipSha: sha(zipBytes), mBytes: fs.readFileSync(mFile), sig: path.join(out, path.basename(mFile) + '.sig') };
}
// A stand-in for tools/lib/manifest-sign.js that keeps its contract: verify is 0 only for the bytes that were signed, else 1.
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
  process.env.KOSMOS_WIN_SIGN_SRC = s.src; process.env.KOSMOS_WIN_SIGN_KEY = s.key;
  try { q.rc = main(args || [VERSION, s.mSha, s.zipSha, '--out', s.out], { root: s.root, logFile: s.logFile, releaseKeys: REL_KEYS, runtime: () => RUNTIME_FILES(), shipsChecker: () => 0, ...q, ...deps }); }
  finally { for (const [k, v] of [['KOSMOS_WIN_SIGN_SRC', saved.src], ['KOSMOS_WIN_SIGN_KEY', saved.key]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } }
  q.left = fs.existsSync(s.out) ? fs.readdirSync(s.out).sort() : [];
  // every run, signed or refused, removes its scratch folder (the unpacked zip, the commit, the private copies)
  assert.deepEqual(fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith('kosmos-winsign-scratch-')), [], 'a scratch folder was left in ' + os.tmpdir());
  return q;
}
const DOWNLOADS = ['kosmos-' + VERSION + '-win-x64.manifest.json', 'kosmos-' + VERSION + '-win-x64.zip'];
const R = repo();

test('the command: a good package is signed, in order; only the downloads and the signature are left, and the log has the record', () => {
  const s = staged(R), f = fakeSigner();
  const q = runIn(s, { signer: f.fn });
  assert.equal(q.rc, 0, q.errs.join('\n'));
  assert.deepEqual(f.calls, ['check', 'sign', 'verify', 'verify']);
  assert.equal(fs.readFileSync(s.sig, 'utf8'), 'SIGNATURE\n');
  assert.deepEqual(q.left, [...DOWNLOADS, path.basename(s.sig)].sort());
  const record = q.out.find((l) => l.startsWith('record: '));
  assert.match(record, /19 files, none extra, none missing; 11 are the commit's own/);
  assert.match(record, /the commit the Mac release names/);
  assert.match(record, /4 are from the downloads its build pins/);
  assert.match(record, /2 files \(the connector, the read-me\) checked against the manifest only/);
  assert.match(record, /files read from a local folder, not downloaded/);
  assert.ok(q.out.includes('NOTE: the staged files and the Mac manifest are read from ' + s.src + ', not downloaded'));
  assert.match(record, /nothing was run on Windows/);
  assert.ok(q.out.includes('working folder: ' + s.out));
  assert.deepEqual(signedBefore(s.logFile, VERSION), [s.mSha]);
  assert.equal(fs.existsSync(s.logFile + '.lock'), false);
});

const SIGN_REFUSALS = [
  ['the key is not pinned', { check: () => 1 }, /not one the app pins/, ['check']],
  ['signing fails', { sign: () => 1 }, /signing failed/, ['check', 'sign']],
  ['the signature does not verify', { verify: () => 1 }, /new signature does not verify/, ['check', 'sign', 'verify']],
  ['a verify that accepts anything (the control)', { verify: () => 0 }, /control failed/, ['check', 'sign', 'verify', 'verify']],
];
for (const [name, over, want, calls] of SIGN_REFUSALS) {
  test('the command: no signature and no log line when ' + name, () => {
    const s = staged(R), f = fakeSigner(over);
    const q = runIn(s, { signer: f.fn });
    assert.equal(q.rc, 3);
    assert.match(q.errs.join('\n'), want);
    assert.deepEqual(f.calls, calls);
    assert.deepEqual(q.left, DOWNLOADS);
    assert.equal(fs.existsSync(s.logFile), false);
  });
}
test('the command: a verify that dies on the changed manifest is not a refusal of it, so the control fails', () => {
  const s = staged(R); let n = 0;
  const f = fakeSigner({ verify: () => (n++ === 0 ? 0 : null) });
  const q = runIn(s, { signer: f.fn });
  assert.equal(q.rc, 3);
  assert.match(q.errs.join('\n'), /control failed/);
  assert.equal(fs.existsSync(s.sig), false);
});

test('the command: what is signed is a private copy, so a manifest swapped in the folder is never the one signed', () => {
  const s = staged(R); let signedPath = null, signedBytes = null;
  const f = fakeSigner({ sign: (key, m, out) => { fs.writeFileSync(path.join(s.out, DOWNLOADS[0]), 'EVIL'); signedPath = m; signedBytes = fs.readFileSync(m); fs.writeFileSync(out, 'SIGNATURE\n'); return 0; }, verify: (m) => (fs.readFileSync(m).equals(signedBytes) ? 0 : 1) });
  const q = runIn(s, { signer: f.fn });
  assert.equal(q.rc, 0, q.errs.join('\n'));
  assert.notEqual(signedPath, path.join(s.out, DOWNLOADS[0]));
  assert.ok(signedBytes.equals(s.mBytes));
});
test('the command: the inspected copy changing while it is signed leaves no signature', () => {
  const s = staged(R);
  const f = fakeSigner({ sign: (key, m, out) => { fs.appendFileSync(m, ' '); fs.writeFileSync(out, 'SIGNATURE\n'); return 0; } });
  const q = runIn(s, { signer: f.fn });
  assert.equal(q.rc, 3);
  assert.match(q.errs.join('\n'), /changed while it was being signed/);
  assert.equal(fs.existsSync(s.sig), false);
});

test('the command: the real signer refuses a key the app does not pin, and nothing is signed', () => {
  const s = staged(R);
  const q = runIn(s);
  assert.equal(q.rc, 3, q.errs.join('\n'));
  assert.match(q.errs.join('\n'), /REFUSED, nothing signed: the key does not load or is not one the app pins/);
  assert.deepEqual(q.left, DOWNLOADS);
});

test('the command: an updater that does not check signed manifests gets no signature, and the signer is asked nothing', () => {
  for (const rc of [1, 2]) {
    const s = staged(R), f = fakeSigner();
    const q = runIn(s, { signer: f.fn, shipsChecker: () => rc });
    assert.equal(q.rc, 3);
    assert.match(q.errs.join('\n'), /updater does not check signed manifests/);
    assert.deepEqual(f.calls, []);
  }
});
test('the command: with the real capability check, a package whose updater has no such check is refused', () => {
  const s = staged(R), f = fakeSigner();
  const q = runIn(s, { signer: f.fn, shipsChecker: undefined });
  assert.equal(q.rc, 3);
  assert.match(q.errs.join('\n'), /updater does not check signed manifests/);
});

test('the command: a second, different manifest for a version already signed is refused; the same one may be signed again', () => {
  const s = staged(R), f = fakeSigner();
  assert.equal(runIn(s, { signer: f.fn }).rc, 0);
  const again = staged(R); again.logFile = s.logFile;
  assert.equal(runIn(again, { signer: fakeSigner().fn }).rc, 0, 'the same package, signed again from another folder');
  const other = staged(R, (x) => { x.zip[README] = 'another build'; }); other.logFile = s.logFile;
  const f2 = fakeSigner(), q = runIn(other, { signer: f2.fn });
  assert.equal(q.rc, 3);
  assert.match(q.errs.join('\n'), /another manifest was already signed for 9\.9\.9/);
  assert.match(q.errs.join('\n'), new RegExp('--replaces ' + s.mSha));
  assert.deepEqual(f2.calls, []);
});
test('the command: a rebuild is signed only when --replaces names the manifest last signed for the version', () => {
  const first = staged(R);
  assert.equal(runIn(first, { signer: fakeSigner().fn }).rc, 0);
  const rebuild = (text) => { const x = staged(R, (z) => { z.zip[README] = text; }); x.logFile = first.logFile; return x; };
  const args = (x, rep) => [VERSION, x.mSha, x.zipSha, '--out', x.out, '--replaces', rep];
  const second = rebuild('second build');
  let f = fakeSigner(), q = runIn(second, { signer: f.fn }, args(second, '0'.repeat(64)));
  assert.equal(q.rc, 3);
  assert.match(q.errs.join('\n'), /is not the manifest signed last for 9\.9\.9 \(that is /);
  assert.deepEqual(f.calls, []);
  q = runIn(second, { signer: fakeSigner().fn }, args(second, first.mSha));
  assert.equal(q.rc, 0, q.errs.join('\n'));
  assert.match(q.out.find((l) => l.startsWith('record: ')), new RegExp('replaces the manifest ' + first.mSha));
  // a third build must name the second, not the first
  const third = rebuild('third build');
  assert.equal(runIn(third, { signer: fakeSigner().fn }, args(third, first.mSha)).rc, 3);
  assert.equal(runIn(third, { signer: fakeSigner().fn }, args(third, second.mSha)).rc, 0);
  // the manifest signed last may be signed again with no flag; an older one may come back only by naming the last
  const thirdAgain = rebuild('third build');
  assert.equal(runIn(thirdAgain, { signer: fakeSigner().fn }).rc, 0, 'signing the last manifest again');
  const firstAgain = staged(R); firstAgain.logFile = first.logFile;
  assert.equal(runIn(firstAgain, { signer: fakeSigner().fn }).rc, 3, 'the first manifest, replaced twice since');
  assert.equal(runIn(firstAgain, { signer: fakeSigner().fn }, args(firstAgain, third.mSha)).rc, 0);
  // "last" is the last LINE: after first, second, third, first, a fourth build names the first, not the third
  const fourth = rebuild('fourth build');
  assert.equal(runIn(fourth, { signer: fakeSigner().fn }, args(fourth, third.mSha)).rc, 3);
  assert.equal(runIn(fourth, { signer: fakeSigner().fn }, args(fourth, first.mSha)).rc, 0);
  // and --replaces with nothing signed before is a refusal, not a way round the log
  const fresh = staged(R);
  q = runIn(fresh, { signer: fakeSigner().fn }, args(fresh, first.mSha));
  assert.equal(q.rc, 3);
  assert.match(q.errs.join('\n'), /none was/);
  assert.equal(main([VERSION, fresh.mSha, fresh.zipSha, '--replaces', 'abc'], quiet()), 2);
});

test('the command: a file that is not the commit\'s is refused before the signer is asked anything', () => {
  const s = staged(R, (x) => { x.zip['app/server.js'] = 'changed\n'; }), f = fakeSigner();
  const q = runIn(s, { signer: f.fn });
  assert.equal(q.rc, 3);
  assert.match(q.errs.join('\n'), /differs from the app commit: app\/server\.js/);
  assert.deepEqual(f.calls, []);
  assert.deepEqual(q.left, DOWNLOADS);
});

test('the command: a pushed branch commit is refused though the package is exactly that commit, and main\'s own commit is the control', () => {
  assert.match(commitRefusal(R.stray, VERSION, { root: R.clone }), /is not on the remote's main/);
  assert.equal(commitRefusal(R.onMain, VERSION, { root: R.clone }), null);
  const s = staged(R, (x) => { x.zip['app/engine/a.js'] = 'evil\n'; }, R.stray), f = fakeSigner();
  const q = runIn(s, { signer: f.fn });
  assert.equal(q.rc, 3);
  assert.match(q.errs.join('\n'), /is not on the remote's main/);
  assert.deepEqual(f.calls, []);
});

test('the command: a commit on main that carries the version but is not the one the release was cut from is refused, and nothing of it is run', () => {
  // main is rebase-merged: an unreviewed middle commit of a pull request is on main and carries the version.
  const r = repo();
  const marker = path.join(SCRATCH, 'ran-' + path.basename(path.dirname(r.clone)));
  put(r.clone, { 'engine/a.js': 'evil\n', 'tools/whats-new-pool.js': 'require("fs").writeFileSync(' + JSON.stringify(marker) + ', "ran");\n' });
  gitIn(r.clone, 'add', '-A'); gitIn(r.clone, 'commit', '-q', '-m', 'middle'); const middle = gitIn(r.clone, 'rev-parse', 'HEAD');
  put(r.clone, { 'engine/a.js': 'a\n', 'tools/whats-new-pool.js': TREE()['tools/whats-new-pool.js'] });
  gitIn(r.clone, 'add', '-A'); gitIn(r.clone, 'commit', '-q', '-m', 'review fix'); gitIn(r.clone, 'push', '-q', 'origin', 'main');
  assert.equal(commitRefusal(middle, VERSION, { root: r.clone }), null, 'the ancestry and version checks alone accept it: this is the trap');
  const s = staged(r, (x) => { x.zip['app/engine/a.js'] = 'evil\n'; }, middle, r.onMain), f = fakeSigner();
  const q = runIn(s, { signer: f.fn });
  assert.equal(q.rc, 3);
  assert.match(q.errs.join('\n'), new RegExp('is not the commit 9\\.9\\.9 was cut from \\(' + r.onMain));
  assert.deepEqual(f.calls, []);
  assert.equal(fs.existsSync(marker), false, 'the middle commit\'s notes command was run');
  // control: cut from that very commit, the same package is the release, and its notes command does run
  const c = staged(r, (x) => { x.zip['app/engine/a.js'] = 'evil\n'; }, middle, middle);
  runIn(c, { signer: fakeSigner().fn });
  assert.equal(fs.existsSync(marker), true);
});
test('the command: the Mac release\'s manifest must be there, signed by a pinned key, for this version, for a Mac, naming a clean commit', () => {
  const stranger = crypto.generateKeyPairSync('ed25519').privateKey;
  const CASES = [
    ['signed by another key', (s) => macRelease(s.src, R.onMain, { key: stranger }), /not signed by the Kosmos release key/],
    ['for another version', (s) => macRelease(s.src, R.onMain, { version: '9.9.8' }), /is for 9\.9\.8, not 9\.9\.9/],
    ['a Windows manifest', (s) => macRelease(s.src, R.onMain, { over: { platform: 'win32' } }), /not a signed Mac manifest/],
    ['a Linux manifest', (s) => macRelease(s.src, R.onMain, { over: { platform: 'linux' } }), /not a signed Mac manifest/],
    ['for another processor', (s) => macRelease(s.src, R.onMain, { over: { arch: 'x64' } }), /not a signed Mac manifest/],
    ['built from a changed tree', (s) => macRelease(s.src, R.onMain, { over: { app: { commit: R.onMain, dirty: true } } }), /not a signed Mac manifest/],
    ['changed after signing', (s) => fs.appendFileSync(path.join(s.src, 'kosmos-' + VERSION + '-arm64.manifest.json'), ' '), /not signed by the Kosmos release key/],
    ['its signature missing', (s) => fs.rmSync(path.join(s.src, 'kosmos-' + VERSION + '-arm64.manifest.json.sig')), /could not fetch the Mac release's signed manifest/],
    ['missing', (s) => fs.rmSync(path.join(s.src, 'kosmos-' + VERSION + '-arm64.manifest.json')), /could not fetch the Mac release's signed manifest/],
  ];
  for (const [name, change, want] of CASES) {
    const s = staged(R), f = fakeSigner();
    change(s);
    const q = runIn(s, { signer: f.fn });
    assert.equal(q.rc, 3, name);
    assert.match(q.errs.join('\n'), want, name);
    assert.deepEqual(f.calls, [], name);
    assert.deepEqual(q.left, DOWNLOADS, name);
  }
  assert.equal(CASES.length, 9);
});
test('the command: with no keys given, the Mac release is checked under the keys this checkout pins, so a test key is refused', () => {
  const s = staged(R), f = fakeSigner();
  const q = runIn(s, { signer: f.fn, releaseKeys: undefined });
  assert.equal(q.rc, 3);
  assert.match(q.errs.join('\n'), /not signed by the Kosmos release key/);
  assert.deepEqual(f.calls, []);
});
test('the command: the pinned downloads failing is a refusal, before the signer is asked anything', () => {
  const s = staged(R), f = fakeSigner();
  const q = runIn(s, { signer: f.fn, runtime: () => { throw new Error('could not download https://example.invalid/node.zip'); } });
  assert.equal(q.rc, 3);
  assert.match(q.errs.join('\n'), /stopped on an error: could not download/);
  assert.deepEqual(f.calls, []);
});
test('the command: a second signing while one holds the log\'s lock is refused, and the lock is left as it was', () => {
  const s = staged(R), f = fakeSigner();
  fs.mkdirSync(s.logFile + '.lock');
  const q = runIn(s, { signer: f.fn });
  assert.equal(q.rc, 3);
  assert.match(q.errs.join('\n'), /another signing holds/);
  assert.deepEqual(f.calls, []);
  assert.equal(fs.existsSync(s.logFile + '.lock'), true);
});
test('the command: a signature that appears while it works is not overwritten; the log line was written first, so no signature is ever without one', () => {
  const s = staged(R); let n = 0, signedBytes = null;
  const f = fakeSigner({ sign: (key, m, out) => { signedBytes = fs.readFileSync(m); fs.writeFileSync(out, 'SIGNATURE\n'); return 0; },
    verify: (m) => { if (n++ === 1) fs.writeFileSync(s.sig, 'someone else\n'); return fs.readFileSync(m).equals(signedBytes) ? 0 : 1; } });
  const q = runIn(s, { signer: f.fn });
  assert.equal(q.rc, 3);
  assert.match(q.errs.join('\n'), /REFUSED, nothing signed: stopped on an error/);
  assert.equal(fs.readFileSync(s.sig, 'utf8'), 'someone else\n');
  assert.deepEqual(signedBefore(s.logFile, VERSION), [s.mSha]);
  assert.equal(fs.existsSync(s.logFile + '.lock'), false);
});
test('the command: a tag or a local branch named origin/main does not stand in for the remote\'s main', () => {
  const r = repo();
  gitIn(r.clone, 'tag', 'origin/main', r.stray);
  gitIn(r.clone, 'branch', 'origin/main', r.stray);
  assert.equal(spawnSync('git', ['-C', r.clone, 'merge-base', '--is-ancestor', r.stray, 'origin/main']).status, 0, 'the short name is fooled: this is the trap');
  assert.match(commitRefusal(r.stray, VERSION, { root: r.clone }), /is not on the remote's main/);
  assert.equal(MAIN_REF, 'refs/remotes/origin/main');
});
test('the command: main is fetched first, so a commit that reached main after this checkout last looked is accepted, and an unreachable remote is a refusal', () => {
  const r = repo();
  const other = path.join(path.dirname(r.clone), 'other');
  gitIn(path.dirname(r.clone), 'clone', '-q', r.origin, other);
  put(other, { 'engine/b.js': 'b\n' }); gitIn(other, 'add', '-A'); gitIn(other, 'commit', '-q', '-m', 'later'); gitIn(other, 'push', '-q', 'origin', 'main');
  const later = gitIn(other, 'rev-parse', 'HEAD');
  assert.match(commitRefusal(later, VERSION, { root: r.clone, fetch: false }), /is not in this checkout/);
  assert.equal(commitRefusal(later, VERSION, { root: r.clone }), null);
  gitIn(r.clone, 'remote', 'set-url', 'origin', path.join(r.origin, 'gone'));
  assert.match(commitRefusal(r.onMain, VERSION, { root: r.clone }), /could not fetch the remote's main/);
});
test('the command: an app commit of another version, or one this checkout does not have, is refused', () => {
  assert.match(commitRefusal(R.onMain, '0.0.1', { root: R.clone }), /is version "9\.9\.9", not 0\.0\.1/);
  assert.match(commitRefusal('c'.repeat(40), VERSION, { root: R.clone }), /is not in this checkout/);
  assert.match(commitRefusal([R.onMain], VERSION, { root: R.clone }), /names no app commit/);
});

// kosmos#10233: a release cut from a pin behind main. Main holds the tree one version back (package.json on several
// lines, as the real one is) and has moved on by one commit; the release is the pin plus its version commit, which
// is on no branch of the remote. Every other commit here is a shape that must stay refused.
function pinnedRepo() {
  const dir = fs.mkdtempSync(path.join(SCRATCH, 'p-'));
  const origin = path.join(dir, 'origin.git'), clone = path.join(dir, 'clone');
  const pkg = (version, name = 'kosmos', priv = true) => JSON.stringify({ name, version, description: 'between, so a change to the last line is its own hunk', private: priv }, null, 2) + '\n';
  fs.mkdirSync(origin); gitIn(origin, 'init', '-q', '--bare', '-b', 'main');
  fs.mkdirSync(clone); gitIn(clone, 'init', '-q', '-b', 'main'); gitIn(clone, 'remote', 'add', 'origin', origin);
  const commitOn = (base, files, extraParent = null) => {
    gitIn(clone, 'checkout', '-q', '--detach', base); put(clone, files); gitIn(clone, 'add', '-A');
    if (extraParent) { const tree = gitIn(clone, 'write-tree'); return gitIn(clone, 'commit-tree', tree, '-p', base, '-p', extraParent, '-m', 'c'); }
    gitIn(clone, 'commit', '-q', '-m', 'c'); return gitIn(clone, 'rev-parse', 'HEAD');
  };
  put(clone, { ...TREE(), 'package.json': pkg('9.9.8') }); gitIn(clone, 'add', '-A'); gitIn(clone, 'commit', '-q', '-m', 'before the pin');
  const before = gitIn(clone, 'rev-parse', 'HEAD');
  put(clone, { 'engine/a.js': 'a\n// the pin\n' }); gitIn(clone, 'add', '-A'); gitIn(clone, 'commit', '-q', '-m', 'the pin');
  const pin = gitIn(clone, 'rev-parse', 'HEAD');
  put(clone, { 'server.js': 'server, after the pin\n' }); gitIn(clone, 'add', '-A'); gitIn(clone, 'commit', '-q', '-m', 'main moved on');
  gitIn(clone, 'push', '-q', 'origin', 'main');
  const shipped = commitOn(pin, { 'package.json': pkg(VERSION) });
  const plusFile = commitOn(pin, { 'package.json': pkg(VERSION), 'engine/extra.js': 'x\n' });
  const plusLine = commitOn(pin, { 'package.json': pkg(VERSION, 'kosmosx') });
  const plusLater = commitOn(pin, { 'package.json': pkg(VERSION, 'kosmos', false) });
  const otherVersion = commitOn(pin, { 'package.json': pkg('9.9.7') });
  const offMain = commitOn(pin, { 'engine/a.js': 'not reviewed\n' });
  const onOffMain = commitOn(offMain, { 'package.json': pkg(VERSION) });
  const merge = commitOn(pin, { 'package.json': pkg(VERSION) }, before);
  // These two are made as tree objects, never on disk and never in the index: Windows cannot hold a file named one
  // space or an executable bit, and its git refuses such a path in the index too.
  const viaTree = (edit) => {
    const made = spawnSync('git', ['-C', clone, 'mktree', '-z'], { input: edit(gitIn(clone, 'ls-tree', '-z', shipped).split('\0').filter(Boolean)).map((l) => l + '\0').join(''), encoding: 'utf8' });
    assert.equal(made.status, 0, 'git mktree: ' + made.stderr);
    return gitIn(clone, 'commit-tree', made.stdout.trim(), '-p', pin, '-m', 'c');
  };
  const spaceFile = viaTree((rows) => rows.concat(['100644 blob ' + gitIn(clone, 'rev-parse', pin + ':engine/a.js') + '\t ']));
  const modeChange = viaTree((rows) => rows.map((l) => (/\tpackage\.json$/.test(l) ? l.replace(/^100644 /, '100755 ') : l)));
  assert.match(gitIn(clone, 'ls-tree', '-z', spaceFile), /\t \0/); assert.match(gitIn(clone, 'ls-tree', modeChange, 'package.json'), /^100755 /);
  const notPackage = commitOn(pin, { 'engine/a.js': 'a\n// "version": "' + VERSION + '",\n' });
  gitIn(clone, 'checkout', '-q', '-f', 'main');
  const asShipped = (s) => { s.zip['app/package.json'] = pkg(VERSION); s.zip['app/engine/a.js'] = 'a\n// the pin\n'; };   // the package the shipped commit's build makes
  return { clone, origin, pin, shipped, asShipped, plusFile, plusLine, plusLater, otherVersion, onOffMain, merge, notPackage, spaceFile, modeChange };
}
test('a pinned release: the version commit of a main commit is accepted though it is not on main, and the arm is named (#10233)', () => {
  const r = pinnedRepo(), how = {};
  assert.equal(commitRefusal(r.shipped, VERSION, { root: r.clone, how }), null);
  assert.deepEqual(how, { arm: 'version-commit', parent: r.pin });
  const onMain = {};
  assert.equal(commitRefusal(R.onMain, VERSION, { root: R.clone, how: onMain }), null);
  assert.deepEqual(onMain, { arm: 'main' }, 'control: a commit on main is accepted by the first arm, as before');
});
const PINNED_REFUSALS = [
  ['the version line plus another file', 'plusFile', /changes more than package\.json/],
  ['the version line plus another line of package.json', 'plusLine', /not the one line that sets the version to 9\.9\.9/],
  ['the version line plus a line further down, in its own hunk (the first two changed lines alone would pass)', 'plusLater', /not the one line that sets the version to 9\.9\.9/],
  ['one line, the version key, but another version', 'otherVersion', /not the one line that sets the version to 9\.9\.9/],
  ['a version commit whose parent is not on main', 'onOffMain', /neither is its parent/],
  ['a merge commit', 'merge', /it has 2 parents/],
  ['one changed file that is not package.json, though its line reads like the version', 'notPackage', /changes more than package\.json/],
  ['the version line plus a file whose name is one space (a trimmed name list would not show it)', 'spaceFile', /changes more than package\.json/],
  ['the version line plus package.json made executable', 'modeChange', /changes more than package\.json/],
];
for (const [name, key, want] of PINNED_REFUSALS) {
  test('a pinned release, refused: ' + name, () => {
    const r = pinnedRepo(), how = {};
    const said = commitRefusal(r[key], VERSION, { root: r.clone, how });
    assert.match(said, /is not on the remote's main/); assert.match(said, want);
    assert.deepEqual(how, {}, 'a refused commit names no arm');
  });
}
test('the pinned-release table has its 9 rows', () => { assert.equal(PINNED_REFUSALS.length, 9); });
test('a pinned release: a nested "version" line changed alone is not THE version key, even when main already reads the version', () => {
  const dir = fs.mkdtempSync(path.join(SCRATCH, 'n-'));
  const origin = path.join(dir, 'origin.git'), clone = path.join(dir, 'clone');
  const pkg = (inner) => JSON.stringify({ name: 'kosmos', version: VERSION, tool: { name: 'x',
    version: inner } }, null, 2) + '\n';
  fs.mkdirSync(origin); gitIn(origin, 'init', '-q', '--bare', '-b', 'main');
  fs.mkdirSync(clone); gitIn(clone, 'init', '-q', '-b', 'main'); gitIn(clone, 'remote', 'add', 'origin', origin);
  put(clone, { ...TREE(), 'package.json': pkg('1') }); gitIn(clone, 'add', '-A'); gitIn(clone, 'commit', '-q', '-m', 'main, already at the version');
  gitIn(clone, 'push', '-q', 'origin', 'main');
  gitIn(clone, 'checkout', '-q', '--detach'); put(clone, { 'package.json': pkg(VERSION) }); gitIn(clone, 'add', '-A'); gitIn(clone, 'commit', '-q', '-m', 'c');
  const nested = gitIn(clone, 'rev-parse', 'HEAD');
  assert.match(commitRefusal(nested, VERSION, { root: clone }), /not the one line that sets the version to 9\.9\.9/);
  // the same nested change on a main commit one version back: refused by this rule, in its own words
  const older = (inner) => pkg(inner).replace('"version": "' + VERSION + '",', '"version": "9.9.8",');
  gitIn(clone, 'checkout', '-q', '--detach', 'main'); put(clone, { 'package.json': older('1') }); gitIn(clone, 'add', '-A'); gitIn(clone, 'commit', '-q', '-m', 'main, one back');
  gitIn(clone, 'push', '-q', 'origin', 'HEAD:main');
  put(clone, { 'package.json': older(VERSION) }); gitIn(clone, 'add', '-A'); gitIn(clone, 'commit', '-q', '-m', 'c');
  assert.match(commitRefusal(gitIn(clone, 'rev-parse', 'HEAD'), VERSION, { root: clone }), /not the one line that sets the version to 9\.9\.9/);
  // a package.json on ONE line: its only line holds every key, so the version cannot be shown to be all that changed
  gitIn(clone, 'checkout', '-q', '--detach', 'origin/main'); put(clone, { 'package.json': '{"name":"kosmos","version":"9.9.8"}\n' }); gitIn(clone, 'add', '-A'); gitIn(clone, 'commit', '-q', '-m', 'main, on one line');
  gitIn(clone, 'push', '-q', 'origin', 'HEAD:main');
  put(clone, { 'package.json': '{"name":"other","version":"' + VERSION + '"}\n' }); gitIn(clone, 'add', '-A'); gitIn(clone, 'commit', '-q', '-m', 'c');
  assert.match(commitRefusal(gitIn(clone, 'rev-parse', 'HEAD'), VERSION, { root: clone }), /not the one line that sets the version to 9\.9\.9/);
  gitIn(clone, 'checkout', '-q', '--detach', 'origin/main~2'); gitIn(clone, 'push', '-q', '-f', 'origin', 'HEAD:main');
  // and a commit that only respaces the version line of a main commit already at the version sets nothing
  gitIn(clone, 'checkout', '-q', '--detach', 'main'); put(clone, { 'package.json': pkg('1').replace('"version": "' + VERSION + '"', '"version":  "' + VERSION + '"') }); gitIn(clone, 'add', '-A'); gitIn(clone, 'commit', '-q', '-m', 'c');
  assert.match(commitRefusal(gitIn(clone, 'rev-parse', 'HEAD'), VERSION, { root: clone }), /not the one line that sets the version to 9\.9\.9/);
});
test('a pinned release: a moved submodule pointer is seen even when the checkout is set to ignore that submodule; a symlink in place of package.json is refused', () => {
  const dir = fs.mkdtempSync(path.join(SCRATCH, 'g-'));
  const origin = path.join(dir, 'origin.git'), clone = path.join(dir, 'clone');
  const pkg = (version) => JSON.stringify({ name: 'kosmos', version, private: true }, null, 2) + '\n';
  fs.mkdirSync(origin); gitIn(origin, 'init', '-q', '--bare', '-b', 'main');
  fs.mkdirSync(clone); gitIn(clone, 'init', '-q', '-b', 'main'); gitIn(clone, 'remote', 'add', 'origin', origin);
  put(clone, { ...TREE(), 'package.json': pkg('9.9.8'), '.gitmodules': '[submodule "lib"]\n\tpath = lib\n\turl = ./nowhere\n\tignore = all\n' }); gitIn(clone, 'add', '-A');
  gitIn(clone, 'update-index', '--add', '--cacheinfo', '160000,' + 'a'.repeat(40) + ',lib'); gitIn(clone, 'commit', '-q', '-m', 'main, with a submodule set to be ignored');
  gitIn(clone, 'push', '-q', 'origin', 'main'); gitIn(clone, 'config', 'submodule.lib.ignore', 'all');
  const commitOf = (edit) => { gitIn(clone, 'read-tree', 'main'); edit(); const c = gitIn(clone, 'commit-tree', gitIn(clone, 'write-tree'), '-p', 'main', '-m', 'c'); gitIn(clone, 'read-tree', 'main'); return c; };
  const blobOf = (text) => { const r = spawnSync('git', ['-C', clone, 'hash-object', '-w', '--stdin'], { input: text, encoding: 'utf8' }); assert.equal(r.status, 0); return r.stdout.trim(); };
  const setVersion = () => gitIn(clone, 'update-index', '--cacheinfo', '100644,' + blobOf(pkg(VERSION)) + ',package.json');
  const honest = commitOf(setVersion);
  const moved = commitOf(() => { setVersion(); gitIn(clone, 'update-index', '--cacheinfo', '160000,' + 'b'.repeat(40) + ',lib'); });
  const link = commitOf(() => gitIn(clone, 'update-index', '--cacheinfo', '120000,' + blobOf('elsewhere.json') + ',package.json'));
  assert.equal(commitRefusal(honest, VERSION, { root: clone }), null, 'control: the version commit alone is accepted in this checkout');
  assert.match(commitRefusal(moved, VERSION, { root: clone }), /changes more than package\.json/);
  assert.match(commitRefusal(link, VERSION, { root: clone }), /changes more than package\.json/);
});
test('a pinned release: the blobs are read as bytes, a version written with an escape is refused, and a replace ref does not stand in', () => {
  const dir = fs.mkdtempSync(path.join(SCRATCH, 'b-'));
  const origin = path.join(dir, 'origin.git'), clone = path.join(dir, 'clone');
  const pkg = (version, byte) => Buffer.concat([Buffer.from('{\n  "name": "kosmos",\n  "version": ' + version + ',\n  "description": "x'), Buffer.from([byte]), Buffer.from('"\n}\n')]);
  fs.mkdirSync(origin); gitIn(origin, 'init', '-q', '--bare', '-b', 'main');
  fs.mkdirSync(clone); gitIn(clone, 'init', '-q', '-b', 'main'); gitIn(clone, 'remote', 'add', 'origin', origin);
  const commitOn = (base, bytes) => { if (base) gitIn(clone, 'checkout', '-q', '--detach', base); put(clone, TREE()); fs.writeFileSync(path.join(clone, 'package.json'), bytes); gitIn(clone, 'add', '-A'); gitIn(clone, 'commit', '-q', '-m', 'c'); return gitIn(clone, 'rev-parse', 'HEAD'); };
  const bad = commitOn(null, pkg('"9.9.8"', 0xff)); gitIn(clone, 'push', '-q', 'origin', 'HEAD:main');
  // main's file is not UTF-8 at all: even its honest version commit is refused, since nothing can be read from it
  assert.match(commitRefusal(commitOn(bad, pkg('"' + VERSION + '"', 0xff)), VERSION, { root: clone }), /not the one line/);
  assert.match(commitRefusal(commitOn(bad, pkg('"' + VERSION + '"', 0xfe)), VERSION, { root: clone }), /not the one line/, 'two invalid bytes are two different bytes');
  const good = commitOn(bad, pkg('"9.9.8"', 0x79)); gitIn(clone, 'push', '-q', 'origin', 'HEAD:main');
  const honest = commitOn(good, pkg('"' + VERSION + '"', 0x79));
  assert.equal(commitRefusal(honest, VERSION, { root: clone }), null, 'control: on a readable file the version commit is accepted');
  assert.match(commitRefusal(commitOn(good, pkg('"9.9.\\u0039"', 0x79)), VERSION, { root: clone }), /not the one line/, 'the version written with an escape is the same value and not the same line');
  // a readable file with a letter outside ASCII: reading bytes must not turn an honest version commit into a refusal
  const accent = (version) => Buffer.from('{\n  "name": "kosmos",\n  "version": "' + version + '",\n  "description": "caf\u00e9"\n}\n', 'utf8');
  const accented = commitOn(good, accent('9.9.8')); gitIn(clone, 'push', '-q', 'origin', 'HEAD:main');
  assert.equal(commitRefusal(commitOn(accented, accent(VERSION)), VERSION, { root: clone }), null);
  const evil = commitOn(good, pkg('"' + VERSION + '"', 0x7a));
  gitIn(clone, 'replace', evil, honest);
  assert.match(commitRefusal(evil, VERSION, { root: clone }), /not the one line/, 'a local replace ref must not make this commit read as the honest one');
});
test('the command: a replace ref cannot make the files that are read differ from the commit that was checked, on either arm', () => {
  // main arm: the commit on main is replaced by the stray one, whose engine/a.js differs. The package is main's own.
  const r = repo();
  gitIn(r.clone, 'replace', r.onMain, r.stray);
  const q = runIn(staged(r), { signer: fakeSigner().fn });
  assert.equal(q.rc, 0, 'main\'s own package is still signed, because main\'s own files were read: ' + q.errs.join('\n'));
  // and a package made from the stray commit's files is refused: with the replace honoured it would have matched
  const q2 = runIn(staged(r, (s) => { s.zip['app/engine/a.js'] = 'evil\n'; }), { signer: fakeSigner().fn });
  assert.equal(q2.rc, 3); assert.match(q2.errs.join('\n'), /differs from the app commit: app\/engine\/a\.js/);
  // pinned arm: the shipped commit is replaced by one that also adds a file
  const p = pinnedRepo();
  gitIn(p.clone, 'replace', p.shipped, p.plusFile);
  const q3 = runIn(staged(p, p.asShipped, p.shipped), { signer: fakeSigner().fn });
  assert.equal(q3.rc, 0, q3.errs.join('\n'));
});
test('the git environment: every listed variable and every GIT_CONFIG one is dropped, the sign-in ones are kept, replace refs are off', () => {
  const { gitEnv, GIT_ENV_DROPPED } = require('./tools/win-manifest-sign.js');
  assert.equal(GIT_ENV_DROPPED.length, 11);
  const from = { PATH: '/bin', GIT_SSH_COMMAND: 'ssh', GIT_ASKPASS: 'ask', GIT_TERMINAL_PROMPT: '0', GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'url.x.insteadOf', GIT_CONFIG_VALUE_0: 'y', GIT_CONFIG_GLOBAL: '/x', GIT_CONFIG_SYSTEM: '/y', GIT_CONFIG_PARAMETERS: 'z', GIT_CONFIG_NOSYSTEM: '1' };
  for (const k of GIT_ENV_DROPPED) from[k] = 'set';
  assert.deepEqual(gitEnv(from), { PATH: '/bin', GIT_SSH_COMMAND: 'ssh', GIT_ASKPASS: 'ask', GIT_TERMINAL_PROMPT: '0', GIT_NO_REPLACE_OBJECTS: '1' });
  assert.equal(from.GIT_DIR, 'set', 'the caller\'s own environment is not changed');
});
test('every git call in the command starts with the shared arguments and runs in the shared environment (read from its source)', () => {
  const src = fs.readFileSync(path.join(__dirname, 'tools', 'win-manifest-sign.js'), 'utf8');
  const calls = src.split('\n').filter((l) => /spawnSync\('git'/.test(l));
  assert.equal(calls.length, 3, 'a new git call must be added here and given both');
  for (const l of calls) { assert.match(l, /spawnSync\('git', \[\.\.\.GIT_FIRST, '-C', root, /); assert.match(l, /env(: gitEnv\(\))? \}|env, maxBuffer/); }
  assert.match(src, /const GIT_FIRST = Object\.freeze\(\['-c', 'core\.commitGraph=false'\]\);/);
});
test('a checkout with a grafts file is refused on both arms, and a GIT_DIR naming another repository is not followed', () => {
  const r = pinnedRepo();
  const grafts = path.join(r.clone, '.git', 'info', 'grafts');
  fs.mkdirSync(path.dirname(grafts), { recursive: true });
  fs.writeFileSync(grafts, gitIn(r.clone, 'rev-parse', 'refs/remotes/origin/main') + ' ' + r.plusFile + '\n');
  assert.match(commitRefusal(r.plusFile, VERSION, { root: r.clone }), /has a grafts file/);
  assert.match(commitRefusal(r.shipped, VERSION, { root: r.clone }), /has a grafts file/);
  fs.writeFileSync(grafts, '');
  assert.equal(commitRefusal(r.shipped, VERSION, { root: r.clone }), null, 'control: an empty grafts file is no graft');
  const saved = process.env.GIT_DIR; process.env.GIT_DIR = path.join(R.clone, '.git');
  try { assert.equal(commitRefusal(r.shipped, VERSION, { root: r.clone }), null, 'GIT_DIR naming another repository is not followed'); }
  finally { if (saved === undefined) delete process.env.GIT_DIR; else process.env.GIT_DIR = saved; }
});
test('a pinned release: a carriage return added anywhere on the version line is a second change', () => {
  const r = pinnedRepo();
  const was = '  "version": "9.9.8",';
  const rows = { 'at the end': '  "version": "' + VERSION + '",\r', 'at the start': '\r  "version": "' + VERSION + '",', 'after the colon': '  "version":\r"' + VERSION + '",' };
  for (const [where, line] of Object.entries(rows)) {
    gitIn(r.clone, 'checkout', '-q', '--detach', r.pin);
    const before = fs.readFileSync(path.join(r.clone, 'package.json'), 'utf8');
    assert.ok(before.includes(was + '\n'), 'the fixture has the version line this test rewrites');
    fs.writeFileSync(path.join(r.clone, 'package.json'), before.replace(was, line)); gitIn(r.clone, '-c', 'core.autocrlf=false', 'add', '-A'); gitIn(r.clone, 'commit', '-q', '-m', 'c');
    const c = gitIn(r.clone, 'rev-parse', 'HEAD');
    assert.equal(JSON.parse(gitIn(r.clone, 'show', c + ':package.json')).version, VERSION, where + ': the file is still JSON at the version, so only the line rule can refuse it');
    assert.match(commitRefusal(c, VERSION, { root: r.clone }), /not the one line/, where);
  }
  // inside the value it is not JSON at all, and that is what refuses it
  gitIn(r.clone, 'checkout', '-q', '--detach', r.pin);
  const before = fs.readFileSync(path.join(r.clone, 'package.json'), 'utf8');
  fs.writeFileSync(path.join(r.clone, 'package.json'), before.replace(was, '  "version": "' + VERSION + '\r",')); gitIn(r.clone, '-c', 'core.autocrlf=false', 'add', '-A'); gitIn(r.clone, 'commit', '-q', '-m', 'c');
  assert.match(commitRefusal(gitIn(r.clone, 'rev-parse', 'HEAD'), VERSION, { root: r.clone }), /not on the remote's main/);
});
test('a pinned release: with colour and an external diff set, the answers are the same (a guard against going back to a parsed diff; it cannot fail today)', () => {
  const r = pinnedRepo();
  gitIn(r.clone, 'config', 'color.ui', 'always'); gitIn(r.clone, 'config', 'diff.external', '/usr/bin/true');
  assert.equal(commitRefusal(r.shipped, VERSION, { root: r.clone }), null);
  assert.match(commitRefusal(r.plusFile, VERSION, { root: r.clone }), /changes more than package\.json/);
  assert.match(commitRefusal(r.plusLater, VERSION, { root: r.clone }), /not the one line/);
});
test('a pinned release: the shipped commit asked as another version is refused', () => {
  const r = pinnedRepo();
  assert.match(commitRefusal(r.shipped, '9.9.8', { root: r.clone }), /not the one line that sets the version to 9\.9\.8/);
});
test('the command: a pinned release is signed, and the log line says the commit is not on main and names its parent', () => {
  const r = pinnedRepo();
  const s = staged(r, r.asShipped, r.shipped), f = fakeSigner();
  const q = runIn(s, { signer: f.fn });
  assert.equal(q.rc, 0, q.errs.join('\n'));
  const record = q.out.find((l) => l.startsWith('record: '));
  assert.match(record, new RegExp('the commit the Mac release names, NOT on the remote\'s main: the version commit of ' + r.pin.slice(0, 12) + ', which is on it;'));
  assert.deepEqual(signedBefore(s.logFile, VERSION), [s.mSha]);
});
test('the command: an ordinary release\'s log line still says on the remote\'s main', () => {
  const s = staged(R), q = runIn(s, { signer: fakeSigner().fn });
  assert.match(q.out.find((l) => l.startsWith('record: ')), /the commit the Mac release names, on the remote's main;/);
});
test('the command: a pinned version commit that the Mac release does not name is refused before either arm is asked (the stopped-cut trap is the test of a commit on main above)', () => {
  const r = pinnedRepo();
  const s = staged(r, r.asShipped, r.shipped, r.pin);   // the Mac release names another commit
  const q = runIn(s, { signer: fakeSigner().fn });
  assert.equal(q.rc, 3);
  assert.match(q.errs.join('\n'), /is not the commit 9\.9\.9 was cut from/);
  assert.equal(fs.existsSync(s.sig), false);
});

test('the command: hashes that are not the staged files\' are refused', () => {
  const s = staged(R), f = fakeSigner();
  const q = runIn(s, { signer: f.fn }, [VERSION, '0'.repeat(64), s.zipSha, '--out', s.out]);
  assert.equal(q.rc, 3);
  assert.match(q.errs.join('\n'), /fetched manifest is not the one named/);
  assert.deepEqual(f.calls, []);
});
test('the command: a zip the installer\'s reader refuses is refused here', () => {
  const s = staged(R, (x) => { x.zip['notallowed/x.txt'] = 'x'; }), f = fakeSigner();
  const q = runIn(s, { signer: f.fn });
  assert.equal(q.rc, 3);
  assert.match(q.errs.join('\n'), /installer's zip reader refuses the zip/);
  assert.deepEqual(f.calls, []);
});
test('the command: a staged file that cannot be fetched is a refusal, not a crash', () => {
  const s = staged(R);
  fs.rmSync(path.join(s.src, DOWNLOADS[1]));
  const q = runIn(s, { signer: fakeSigner().fn });
  assert.equal(q.rc, 3);
  assert.match(q.errs.join('\n'), /could not fetch kosmos-9\.9\.9-win-x64\.zip/);
});
test('the command: nothing already in the folder is overwritten or removed: a signature, a download, or folders named zip and commit', () => {
  const s = staged(R), f = fakeSigner();
  put(s.out, { 'zip/precious.txt': 'keep', 'commit/precious.txt': 'keep' });
  assert.equal(runIn(s, { signer: f.fn }).rc, 0);
  assert.equal(fs.readFileSync(path.join(s.out, 'zip', 'precious.txt'), 'utf8'), 'keep');
  assert.equal(fs.readFileSync(path.join(s.out, 'commit', 'precious.txt'), 'utf8'), 'keep');
  fs.writeFileSync(s.sig, 'earlier\n');
  let q = runIn(s, { signer: f.fn });
  assert.equal(q.rc, 3);
  assert.match(q.errs.join('\n'), /a signature is already at/);
  assert.equal(fs.readFileSync(s.sig, 'utf8'), 'earlier\n');
  fs.rmSync(s.sig);
  fs.writeFileSync(path.join(s.out, DOWNLOADS[0]), 'someone else\'s file');
  q = runIn(s, { signer: f.fn });
  assert.equal(q.rc, 3);
  assert.match(q.errs.join('\n'), /another file of that name is already in the folder/);
  assert.equal(fs.readFileSync(path.join(s.out, DOWNLOADS[0]), 'utf8'), 'someone else\'s file');
});
test('the command: with no --out it works in a new folder of its own and says which', () => {
  const s = staged(R), f = fakeSigner();
  const q = runIn(s, { signer: f.fn }, [VERSION, s.mSha, s.zipSha]);
  assert.equal(q.rc, 0, q.errs.join('\n'));
  const work = q.out.find((l) => l.startsWith('working folder: ')).slice(16);
  assert.match(path.basename(work), /^kosmos-winsign-9\.9\.9-/);
  assert.deepEqual(fs.readdirSync(work).sort(), [...DOWNLOADS, DOWNLOADS[0] + '.sig'].sort());
});
