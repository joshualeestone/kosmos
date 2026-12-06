'use strict';
/* kosmos#3725: sign a staged Windows release's manifest, as one command any agent on the release Mac can run.
 *
 *   node tools/win-manifest-sign.js <version> <manifest sha256> <zip sha256> [--out <folder>] [--replaces <sha256>]
 *
 * The Windows PC builds and stages a release but does not hold the manifest key (the machine that builds must not be
 * able to sign what it built). Whoever asks for the signature sends the version and the two sha256 they read from
 * the staged files. This command fetches those two files itself and signs ONLY when everything below holds. A
 * refusal exits 3 and leaves no signature; refusals 1 to 5 come before the key is read.
 *
 *   1. the fetched manifest and zip have exactly the two sha256 given; the manifest's header is the one a Windows
 *      install accepts for that version and zip (engine/manifest-verify.js win32HeaderRefusal), it is manifest
 *      format 1, the keys it says the release pins are the keys the app commit pins, and it holds NO field this
 *      command does not know (one key signs every family, and a Mac reads fields a Windows manifest never has);
 *   2. the manifest says the app was built from a clean commit, and that commit is THE commit this version was cut
 *      from: the one the Mac release of the same version names in its own manifest, whose signature verifies under
 *      the keys this checkout pins (the Mac cut is made on the release Mac, not by the Windows PC). Being on main
 *      is not enough: main is rebase-merged, so every pull request's intermediate commits are on it, reviewed or
 *      not. The commit must also be on the remote's main (fetched now into refs/remotes/origin/main and asked for
 *      by that full name, so a tag or branch called "origin/main" cannot stand in) and carry this version. One
 *      shape that is not on main is accepted too (kosmos#10233): the version commit of a release cut from a pin
 *      behind main, whose one parent is on main and whose whole diff is the version line of package.json. Only
 *      after all of that does the command run anything from the commit (its notes command, its pinned keys);
 *   3. the zip unpacks under the installer's own strict reader (engine/win32zip.js); every path the manifest lists
 *      is a plain forward-slash path, listed once, with no second path that differs only in case; every listed file
 *      is in the zip with the listed sha256, and the zip holds no other file;
 *   4. the listed files are EXACTLY the package the commit's own build script makes: every file that script copies
 *      from the repository (read from tools/build-kosmos-windows.sh at that commit) is listed and byte-identical to
 *      the commit's, none is missing and nothing else is there; app/web/index.html is the commit's page with only
 *      the build's version stamp; app/release-notes.json is what the commit's own notes command writes; the inner
 *      manifest.json names this commit, clean, this version and processor, the same node as the outer one, and the
 *      listed node.exe and connector, and holds no field this command does not know and no field twice (the
 *      launcher reads the first of two, JSON.parse the last); node.exe, the WebView2 loader
 *      and their two licences are the files in the archives the commit's build script pins (node's own published
 *      checksum list, the loader package's sha256 in the script), downloaded here; the connector entry names the
 *      listed connector file; the zip holds no folder that no listed file is in;
 *   5. the zip's updater checks signed manifests at all (tools/lib/win-release-manifest.js shipsChecker);
 *   6. no other manifest was signed for this version before (the signing log, one file on this Mac, held under a
 *      lock from the read to the new line), unless this is a rebuild and --replaces names the sha256 of the manifest
 *      signed last for it; the key loads and is one this checkout pins; a private copy of the inspected manifest
 *      is what is signed and verified, and the same bytes with one space added do NOT verify (the control). The log
 *      line is written first and the signature is only named .sig after it, once all of 6 holds.
 *
 * WHAT A SIGNATURE FROM THIS DOES NOT MEAN. Two files are not compared with anything on this Mac: the connector
 * (app/bin/kosmos-tunnel.exe, built from the relay repository) and the read-me (text the build script prints).
 * They are checked against the manifest only, and a hostile build machine can still put its own code in the
 * connector. What the build machine SAYS about its build (the Authenticode states, the connector's commit, the
 * build time and host) is carried, not checked. Nothing is run on Windows. Say so when you pass the signature on.
 *
 * The command uploads nothing. Whoever ran it puts the .sig beside the staged zip, or sends the file.
 *
 * Written to disk: the two downloads and, on success, the .sig, in --out or a new temp folder (its path is printed
 * either way); one line in the signing log. The unpacked zip and the commit's files go to a scratch folder of the
 * command's own under the temp folder, removed before the command ends.
 *
 * KOSMOS_WIN_SIGN_SRC  a folder holding the two files and the Mac release's manifest and signature, read in place of
 *                      the downloads (tests, or a fetch by hand). The output and the log line say when it was used.
 * KOSMOS_WIN_SIGN_KEY  the private key's path; else `secrets-map.sh path kosmos-manifest-signing`. Never printed.
 * KOSMOS_WIN_SIGN_LOG  the signing log; else ~/.local/state/kosmos/release-verify/win-signing.log. Pointing it at
 *                      another file takes check 6's "no other manifest for this version" away: tests only.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const win32zip = require(path.join(__dirname, '..', 'engine', 'win32zip.js'));
const manifestVerify = require(path.join(__dirname, '..', 'engine', 'manifest-verify.js'));
const { win32HeaderRefusal } = manifestVerify;
const winManifest = require(path.join(__dirname, 'lib', 'win-release-manifest.js'));

const ROOT = path.join(__dirname, '..');
const SIGNER = path.join(__dirname, 'lib', 'manifest-sign.js');
const BASES = ['https://dl.chaoskosmos.com', 'https://installkosmos.com/dist'];
const MAC_BASES = ['https://installkosmos.com/dist'];   // the Mac release's own host only: the Windows PC publishes to the other
const CURL = Object.freeze(['-q', '-fsSL', '--proto', '=https', '--proto-redir', '=https']);   // no ~/.curlrc, https only, redirects too
const MAIN_REF = 'refs/remotes/origin/main';
const ZIP_LIMITS = Object.freeze({ allowedTopLevel: winManifest.WIN_ENTRIES, maxEntries: 20000, maxEntryBytes: 512 * 1024 * 1024, maxTotalBytes: 2048 * 1024 * 1024 });
const PAGE = 'app/web/index.html', NOTES = 'app/release-notes.json', INNER = 'manifest.json';
const NODE_EXE = 'runtime/node.exe', CONNECTOR = 'app/bin/kosmos-tunnel.exe';
const PLACEHOLDER = '__KOSMOS_VERSION__';
const BUILD_SCRIPT = 'tools/build-kosmos-windows.sh';
// The files only the build machine can make. Checked against the manifest only: see the header.
const UNVERIFIED = Object.freeze([CONNECTOR, '! READ ME FIRST - Windows will warn you.txt']);
// The files the build takes out of two downloads its script pins; compared with the same downloads made here.
const RUNTIME = Object.freeze({ node: NODE_EXE, nodeLicence: 'runtime/LICENSE', loader: 'runtime/WebView2Loader.dll', loaderLicence: 'runtime/WebView2Loader.LICENSE.txt' });
const INNER_KEYS = Object.freeze(['product', 'platform', 'arch', 'version', 'source_sha', 'source_dirty', 'signatures', 'node', 'runtime_node_sha256', 'webview2_loader', 'agents_supported', 'connector']);
const CONNECTOR_KEYS = Object.freeze(['file', 'sha256', 'commit', 'signature']);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
/* True when the JSON text names each key exactly as often as the parsed value holds it, so no key is there twice:
 * readers disagree on which of two wins. A string VALUE that looks like a key makes this false too, which refuses a
 * manifest no build writes. */
function noKeyTwice(text, value) {
  const held = new Map();
  (function count(v) { if (Array.isArray(v)) v.forEach(count); else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { held.set(k, (held.get(k) || 0) + 1); count(x); } })(value);
  const seen = new Map();
  for (const m of text.matchAll(/("(?:[^"\\]|\\.)*")\s*:/g)) { let k; try { k = JSON.parse(m[1]); } catch { return false; } seen.set(k, (seen.get(k) || 0) + 1); }
  return held.size === seen.size && [...held].every(([k, n]) => seen.get(k) === n);
}
// Every field a Windows manifest may hold. Another field is a refusal: see check 1.
const TOP_KEYS = Object.freeze(['manifest', 'platform', 'version', 'arch', 'artifact', 'sha256', 'app', 'node', 'connector', 'webview2_loader', 'built', 'pinned_keys', 'files']);
const onlyKeys = (o, allowed) => o && typeof o === 'object' && !Array.isArray(o) && Object.keys(o).every((k) => allowed.includes(k));

const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const isHex64 = (s) => typeof s === 'string' && /^[0-9a-f]{64}$/.test(s);
const isSha40 = (s) => typeof s === 'string' && /^[0-9a-f]{40}$/.test(s);
// A plain relative path: forward slashes, no empty, "." or ".." part, no backslash, no control character.
const plainPath = (p) => typeof p === 'string' && p.length > 0 && !/[\\\u0000-\u001f\u007f]/.test(p) &&
  p.split('/').every((seg) => seg !== '' && seg !== '.' && seg !== '..');

/* The build's stamp, `sed "s/__KOSMOS_VERSION__/<version>/"`: the first placeholder on each line becomes the version.
 * A Windows checkout may hold the page with CRLF line ends, so a CR directly before a line feed is dropped from both
 * pages first, and only there: a lone CR is content (in JavaScript it ends a comment) and is compared as it is. */
// latin1 keeps every byte as one character, so this compares bytes: no two different byte strings read the same.
function stamped(commitPage, version) {
  return commitPage.toString('latin1').split('\n').map((l) => l.replace(PLACEHOLDER, () => Buffer.from(version, 'utf8').toString('latin1'))).join('\n');
}
const isStampOf = (zipPage, commitPage, version) => commitPage.includes(PLACEHOLDER) &&
  zipPage.toString('latin1').replace(/\r\n/g, '\n') === stamped(commitPage, version).replace(/\r\n/g, '\n');

function walk(dir, base = dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, base, out); else out.push(path.relative(base, p).split(path.sep).join('/'));
  }
  return out;
}
function folders(dir, base = dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) if (e.isDirectory()) { const p = path.join(dir, e.name); out.push(path.relative(base, p).split(path.sep).join('/')); folders(p, base, out); }
  return out;
}
const readFile = (p) => { try { return fs.lstatSync(p).isFile() ? fs.readFileSync(p) : null; } catch { return null; } };

/* What the commit's own build script puts in the package from the repository: a Map of package path -> the bytes
 * it must have (PAGE maps to the commit's unstamped page). Every `cp` line of the script must be one of the shapes
 * below; a line of another shape throws, so a build step this cannot follow is a refusal, never a file let through.
 *   cp "$REPO/a" ["$REPO/b" ...] "$STAGE/dest/"   files into a folder        cp "$REPO/a" "$STAGE/dest"   one file
 *   cp -R "$REPO/dir" "$STAGE/dest"               a whole folder             cp "$OTHER..." "$STAGE/x"    a built file
 *   NAME="$REPO/a" ... cp "$NAME" "$STAGE/dest"   a file of the repository copied through a variable
 *   tr -d '\r' < "$REPO/a" > "$STAGE/dest"        a file with CRs removed
 *   for f in "$REPO"/engine/*.js ... *.test.js    the engine, minus its tests (one fixed loop)
 * and engine/service-keys.json with its .sig when the commit holds them (tools/lib/stage-service-keys.sh). */
function expectedFromCommit(treeDir) {
  const script = readFile(path.join(treeDir, BUILD_SCRIPT));
  if (!script) throw new Error('the app commit has no ' + BUILD_SCRIPT);
  const want = new Map(), built = [];
  const need = (rel) => { const b = readFile(path.join(treeDir, rel)); if (!b) throw new Error('the build script copies ' + rel + ', which the commit does not hold'); return b; };
  const put = (dest, bytes) => { if (!plainPath(dest) || want.has(dest)) throw new Error('the build script stages ' + JSON.stringify(dest) + ' twice or under a path that is not plain'); want.set(dest, bytes); };
  let engineLoop = false;
  const vars = new Map();   // NAME -> the repository file it was set to; set twice is not followed
  for (const raw of script.toString('utf8').split('\n')) {
    const line = raw.trim();
    let m;
    if ((m = /^([A-Z][A-Z0-9_]*)=/.exec(line))) {
      const r = /^[A-Z][A-Z0-9_]*="\$REPO\/([^"$]+)"$/.exec(line);
      vars.set(m[1], vars.has(m[1]) || !r ? null : r[1]);
      continue;
    }
    if ((m = /^cp "\$([A-Z][A-Z0-9_]*)" "\$STAGE\/([^"$]+)"$/.exec(line)) && vars.get(m[1])) { put(m[2], need(vars.get(m[1]))); continue; }
    if (line === 'for f in "$REPO"/engine/*.js; do') { engineLoop = true; continue; }
    if ((m = /^tr -d '\\r' < "\$REPO\/([^"$]+)" > "\$STAGE\/([^"$]+)"$/.exec(line))) { put(m[2], Buffer.from(need(m[1]).toString('latin1').replace(/\r/g, ''), 'latin1')); continue; }
    if (!/^cp\s/.test(line)) continue;
    if ((m = /^cp -R "\$REPO\/([^"$]+)" "\$STAGE\/([^"$]+)"$/.exec(line))) {
      const dir = path.join(treeDir, m[1]);
      if (!fs.existsSync(dir)) throw new Error('the build script copies the folder ' + m[1] + ', which the commit does not hold');
      for (const f of walk(dir)) put(m[2] + '/' + f, fs.readFileSync(path.join(dir, f)));
      continue;
    }
    if ((m = /^cp ((?:"\$REPO\/[^"$]+" )+)"\$STAGE\/([^"$]+)"$/.exec(line))) {
      const srcs = [...m[1].matchAll(/"\$REPO\/([^"$]+)"/g)].map((x) => x[1]);
      if (m[2].endsWith('/')) for (const s of srcs) put(m[2] + path.posix.basename(s), need(s));
      else if (srcs.length === 1) put(m[2], need(srcs[0]));
      else throw new Error('the build script copies several files onto one name: ' + line);
      continue;
    }
    if ((m = /^cp "\$[A-Z_]+[^"]*" "\$STAGE\/([^"$]+)"$/.exec(line)) && !line.includes('$REPO')) { built.push(m[1]); continue; }
    throw new Error('a copy in the build script that this command cannot follow: ' + line.slice(0, 120));
  }
  if (!engineLoop) throw new Error('the build script no longer copies the engine the way this command knows');
  for (const f of fs.readdirSync(path.join(treeDir, 'engine'))) if (f.endsWith('.js') && !f.endsWith('.test.js')) put('app/engine/' + f, need('engine/' + f));
  const keys = ['engine/service-keys.json', 'engine/service-keys.json.sig'].filter((f) => readFile(path.join(treeDir, f)));
  if (keys.length === 1) throw new Error('the commit holds one of engine/service-keys.json and its .sig without the other');
  for (const f of keys) put('app/' + f, need(f));
  for (const b of built) if (!UNVERIFIED.includes(b) && !Object.values(RUNTIME).includes(b)) throw new Error('the build script stages a built file this command does not know: ' + b);
  if (!want.has(PAGE)) throw new Error('the build script does not stage ' + PAGE);
  return want;
}

/* The two downloads the commit's build script pins: node's version (its archive is checked against nodejs.org's own
 * checksum list, as the build does) and the WebView2 package's version and sha256. */
function runtimePins(treeDir) {
  const text = (readFile(path.join(treeDir, BUILD_SCRIPT)) || '').toString('utf8');
  const one = (re, what) => { const all = [...text.matchAll(re)]; if (all.length !== 1) throw new Error('the build script does not pin ' + what + ' the way this command knows'); return all[0][1]; };
  return { nodeVersion: one(/^NODE_VERSION="\$\{KOSMOS_NODE_VERSION:-(\d+\.\d+\.\d+)\}"$/mg, 'the node version'),
    loaderVersion: one(/^WEBVIEW2_SDK_VERSION="(\d+(?:\.\d+)+)"$/mg, 'the WebView2 version'), loaderSha: one(/^WEBVIEW2_SDK_SHA256="([0-9a-f]{64})"$/mg, 'the WebView2 package') };
}
/* Downloads those two archives into scratchDir, checks them, and returns what the package must hold:
 * { files: Map(path -> bytes), node, webview2_loader } (the last two as the manifest states them). Throws when a
 * download fails or does not match, so a signing with no network is a refusal. Tests pass their own. */
function runtimeFromPins(treeDir, scratchDir, download = null) {
  const pins = runtimePins(treeDir);
  const get = download ? (url, name) => { const f = path.join(scratchDir, name); download(url, f); return f; } : (url, name) => { const f = path.join(scratchDir, name); if (spawnSync('curl', CURL.concat(['-m', '600', '-o', f, url]), { stdio: 'ignore' }).status !== 0) throw new Error('could not download ' + url); return f; };
  const member = (zip, name) => { const r = spawnSync('unzip', ['-p', zip, name], { maxBuffer: 512 * 1024 * 1024 }); if (r.status !== 0 || !r.stdout.length) throw new Error('could not read ' + name + ' from ' + path.basename(zip)); return r.stdout; };
  const nodeName = 'node-v' + pins.nodeVersion + '-win-x64', nodeBase = 'https://nodejs.org/dist/v' + pins.nodeVersion + '/';
  const nodeZip = get(nodeBase + nodeName + '.zip', 'node.zip'), nodeSha = sha(fs.readFileSync(nodeZip));
  const sums = fs.readFileSync(get(nodeBase + 'SHASUMS256.txt', 'SHASUMS256.txt'), 'utf8').split('\n');
  if (!sums.includes(nodeSha + '  ' + nodeName + '.zip')) throw new Error('the node archive downloaded here is not the one nodejs.org lists');
  const pkg = get('https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/' + pins.loaderVersion + '/microsoft.web.webview2.' + pins.loaderVersion + '.nupkg', 'webview2.nupkg');
  if (sha(fs.readFileSync(pkg)) !== pins.loaderSha) throw new Error('the WebView2 package downloaded here is not the one the build script pins');
  return { node: { version: 'v' + pins.nodeVersion, download_sha256: nodeSha }, webview2_loader: { sdk_version: pins.loaderVersion, download_sha256: pins.loaderSha },
    files: new Map([[RUNTIME.node, member(nodeZip, nodeName + '/node.exe')], [RUNTIME.nodeLicence, member(nodeZip, nodeName + '/LICENSE')],
      [RUNTIME.loader, member(pkg, 'build/native/x64/WebView2Loader.dll')], [RUNTIME.loaderLicence, member(pkg, 'LICENSE.txt')]]) };
}

// The commit's own notes command and pinned keys, run from the commit's files. Tests pass their own.
function commitNotes(treeDir, version) {
  const out = path.join(treeDir, '.winsign-notes.json');
  const r = spawnSync(process.execPath, [path.join(treeDir, 'tools', 'whats-new-pool.js'), 'notes', version, '--platform=windows', '--out=' + out], { stdio: 'ignore' });
  const b = r.status === 0 ? readFile(out) : null;
  fs.rmSync(out, { force: true });
  if (!b) throw new Error('the commit\'s notes command did not write the release notes');
  return b;
}
const commitKeys = (treeDir) => require(path.join(treeDir, 'engine', 'manifest-verify.js')).KEYS;

/* Checks 1, 3 and 4 above and the "clean commit" part of 2, with no network, no key and no writes outside treeDir.
 * Returns { problems: [...], facts: {...} }; an empty problems list is the only state in which the caller may go on. */
function inspect({ version, wantManifest, wantZip, manifestBytes, zipBytes, zipDir, treeDir, runtime, notes = commitNotes, keys = commitKeys }) {
  const problems = [];
  const facts = { files: 0, fromCommit: 0, fromPins: 0, unverified: UNVERIFIED.length };
  if (sha(manifestBytes) !== wantManifest) problems.push('the fetched manifest is not the one named: its sha256 is ' + sha(manifestBytes));
  if (sha(zipBytes) !== wantZip) problems.push('the fetched zip is not the one named: its sha256 is ' + sha(zipBytes));
  let m;
  try { m = JSON.parse(manifestBytes.toString('utf8')); } catch { problems.push('the manifest is not JSON'); return { problems, facts }; }
  if (!m || typeof m !== 'object' || Array.isArray(m)) { problems.push('the manifest is not an object'); return { problems, facts }; }
  if (!noKeyTwice(manifestBytes.toString('utf8'), m)) problems.push('the manifest names a field twice');
  if (m.version !== version) problems.push('the manifest is for version ' + JSON.stringify(m.version) + ', not ' + version);
  const strange = Object.keys(m).filter((k) => !TOP_KEYS.includes(k));
  if (strange.length) problems.push('the manifest holds a field this command does not know: ' + strange.slice(0, 5).join(', '));
  if (!onlyKeys(m.app, ['commit', 'dirty'])) problems.push('the manifest\'s app entry holds more than commit and dirty');
  if (!onlyKeys(m.connector, CONNECTOR_KEYS) || !isSha40(m.connector.commit) || typeof m.connector.signature !== 'string') problems.push('the manifest\'s connector entry is not file, sha256, a commit and a signature state, and nothing more');
  if (!onlyKeys(m.built, ['at', 'host']) || typeof m.built.at !== 'string' || typeof m.built.host !== 'string') problems.push('the manifest\'s built entry is not a time and a host, and nothing more');
  if (!same(m.node, runtime.node)) problems.push('the node the manifest names is not the one the app commit\'s build pins: ' + JSON.stringify(runtime.node));
  if (!same(m.webview2_loader, runtime.webview2_loader)) problems.push('the WebView2 loader the manifest names is not the one the app commit\'s build pins');
  if (m.manifest !== 1) problems.push('the manifest is format ' + JSON.stringify(m.manifest) + ', not 1');
  const header = win32HeaderRefusal(m, { version, arch: 'x64', sha: wantZip });
  if (header) problems.push('a Windows install would refuse this manifest: ' + header);
  const commit = m.app && m.app.commit;
  if (!isSha40(commit)) problems.push('the manifest names no app commit');
  if (!m.app || m.app.dirty !== false) problems.push('the manifest does not say the app was built from a clean commit');
  facts.commit = commit; facts.connector = m.connector && m.connector.commit;
  if (!Array.isArray(m.files) || !m.files.length) return { problems, facts };   // the header check has said so
  facts.files = m.files.length;

  let want, wantNotes, wantKeys;
  try { want = expectedFromCommit(treeDir); wantNotes = notes(treeDir, version); wantKeys = keys(treeDir); } catch (e) { problems.push(e.message); return { problems, facts }; }
  if (JSON.stringify(m.pinned_keys) !== JSON.stringify(wantKeys)) problems.push('the keys the manifest says this release pins are not the keys the app commit pins');

  const listed = new Map(), folded = new Set();
  for (const f of m.files) {
    if (!onlyKeys(f, ['path', 'sha256']) || !plainPath(f.path) || !isHex64(f.sha256)) { problems.push('a manifest entry is malformed: ' + String(JSON.stringify(f)).slice(0, 120)); continue; }
    if (listed.has(f.path)) { problems.push('listed twice: ' + f.path); continue; }
    if (folded.has(f.path.toLowerCase())) { problems.push('listed again in another case: ' + f.path); continue; }
    listed.set(f.path, f.sha256); folded.add(f.path.toLowerCase());
    const zb = readFile(path.join(zipDir, f.path));
    if (!zb || sha(zb) !== f.sha256) { problems.push('not in the zip with the listed sha256: ' + f.path); continue; }
    if (want.has(f.path)) {
      const cb = want.get(f.path);
      if (f.path === PAGE ? isStampOf(zb, cb, version) : cb.equals(zb)) facts.fromCommit++;
      else problems.push(f.path === PAGE ? 'is not the app commit\'s page with only the version stamped: ' + f.path : 'differs from the app commit: ' + f.path);
    } else if (runtime.files.has(f.path)) {
      if (runtime.files.get(f.path).equals(zb)) facts.fromPins++;
      else problems.push('is not the file in the download the app commit\'s build pins: ' + f.path);
    } else if (f.path === NOTES) {
      if (!wantNotes.equals(zb)) problems.push('is not what the app commit\'s notes command writes: ' + f.path);
    } else if (f.path === INNER) {
      let inner = null;
      try { inner = JSON.parse(zb.toString('utf8')); } catch { /* inner stays null */ }
      const nodeSha = (m.files.find((x) => x && x.path === NODE_EXE) || {}).sha256;
      const connSha = (m.files.find((x) => x && x.path === CONNECTOR) || {}).sha256;
      if (!onlyKeys(inner, INNER_KEYS) || !noKeyTwice(zb.toString('utf8'), inner) || inner.product !== 'kosmos' || !same(inner.webview2_loader, m.webview2_loader) || !same(inner.connector, m.connector) ||
          inner.agents_supported !== true || !onlyKeys(inner.signatures, ['Kosmos.exe', CONNECTOR]) || !Object.values(inner.signatures).every((v) => typeof v === 'string')) {
        problems.push('the package\'s own manifest.json holds a field this command does not know or a field twice, or disagrees with the outer manifest');
      }
      if (!inner || inner.source_sha !== commit || inner.source_dirty !== false || inner.version !== version || inner.platform !== 'win32' || inner.arch !== 'x64' ||
          inner.runtime_node_sha256 !== nodeSha || JSON.stringify(inner.node) !== JSON.stringify(m.node) || !inner.connector || inner.connector.file !== CONNECTOR || inner.connector.sha256 !== connSha) {
        problems.push('the package\'s own manifest.json does not name this commit (clean), this version and processor, the outer manifest\'s node, and the listed node.exe and connector');
      }
    } else if (!UNVERIFIED.includes(f.path)) {
      problems.push('not a file the app commit\'s build puts in the package: ' + f.path);
    }
  }
  for (const p of [...want.keys(), ...runtime.files.keys(), NOTES, INNER, ...UNVERIFIED]) if (!listed.has(p)) problems.push('missing from the package: ' + p);
  for (const p of walk(zipDir)) if (!listed.has(p)) problems.push('in the zip but not in the manifest: ' + p);
  const used = new Set();
  for (const p of listed.keys()) { const parts = p.split('/'); for (let i = 1; i < parts.length; i++) used.add(parts.slice(0, i).join('/')); }
  for (const d of folders(zipDir)) if (!used.has(d)) problems.push('a folder in the zip that no listed file is in: ' + d);
  if (!m.connector || m.connector.file !== CONNECTOR || m.connector.sha256 !== listed.get(CONNECTOR)) problems.push('the manifest\'s connector entry is not the listed ' + CONNECTOR);
  return { problems, facts };
}

function fetchTo(name, dest, scratchDir, bases = BASES) {
  const src = process.env.KOSMOS_WIN_SIGN_SRC;
  // Fetched into the command's own scratch folder, then copied with "fail if it exists": never over, or through, a
  // file or link that is already at the destination.
  const tmp = path.join(scratchDir, 'fetch-' + crypto.randomBytes(6).toString('hex'));
  let got = false;
  if (src) { try { fs.copyFileSync(path.join(src, name), tmp); got = true; } catch { got = false; } }
  else for (const base of bases) { if (spawnSync('curl', CURL.concat(['-m', '900', '-o', tmp, base + '/' + name]), { stdio: ['ignore', 'ignore', 'pipe'] }).status === 0) { got = true; break; } }
  if (!got) return false;
  try { fs.copyFileSync(tmp, dest, fs.constants.COPYFILE_EXCL); return true; } catch { /* something is there already */ }
  // A file left by an earlier run of this command is the same bytes: a second try in the same folder goes on.
  const there = readFile(dest);
  return !!there && there.equals(fs.readFileSync(tmp));
}

function keyPath() {
  if (process.env.KOSMOS_WIN_SIGN_KEY) return process.env.KOSMOS_WIN_SIGN_KEY;
  const r = spawnSync('secrets-map.sh', ['path', 'kosmos-manifest-signing'], { encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : '';
}
const defaultLog = () => process.env.KOSMOS_WIN_SIGN_LOG || path.join(os.homedir(), '.local', 'state', 'kosmos', 'release-verify', 'win-signing.log');

/* The sha256 of each manifest signed for this version, one per log line in the log's order (so the last is the one
 * signed last), or null when there is none. Read from the log's "signed win x64 <v> manifest sha256 <hex>" lines.
 * A log that is there and cannot be read throws: an unreadable log is not an empty one. */
function signedBefore(logFile, version) {
  let text;
  try { text = fs.readFileSync(logFile, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return null; throw new Error('the signing log ' + logFile + ' cannot be read'); }
  const found = [];
  for (const l of text.split('\n')) { const m = /signed win x64 (\S+) manifest sha256 ([0-9a-f]{64})/.exec(l); if (m && m[1] === version) found.push(m[2]); }
  return found.length ? found : null;
}

/* The environment and the leading arguments of EVERY git call this command makes, the checks and the read of the
 * commit's files alike. Replace refs are off (a local refs/replace entry would let one commit be read as another, and
 * no fetch brings such refs, so nothing honest depends on them); the commit-graph cache is not consulted (a rewritten
 * cache gives a commit parents it does not have, as a grafts file does); and the variables that point git at another
 * repository, object store, index, grafts file or configuration are not passed on.
 *
 * WHAT THIS IS NOT: a defence against someone who can already write this checkout's .git folder or choose the
 * signer's environment. They could change the remote, the hooks, PATH, or use the key. These settings only stop a
 * leftover of ordinary work (a replace ref, a graft, an exported GIT_DIR) from changing an answer unnoticed. The read
 * of the commit's files (git archive) also still follows the commit's own .gitattributes and the checkout's
 * info/attributes, as it did before kosmos#10233. */
const GIT_ENV_DROPPED = ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_COMMON_DIR', 'GIT_INDEX_FILE', 'GIT_OBJECT_DIRECTORY', 'GIT_ALTERNATE_OBJECT_DIRECTORIES', 'GIT_GRAFT_FILE', 'GIT_SHALLOW_FILE', 'GIT_NAMESPACE', 'GIT_REPLACE_REF_BASE', 'GIT_ATTR_SOURCE'];
function gitEnv(from = process.env) {
  const env = { ...from, GIT_NO_REPLACE_OBJECTS: '1' };
  for (const k of Object.keys(env)) if (GIT_ENV_DROPPED.includes(k) || k.startsWith('GIT_CONFIG')) delete env[k];
  return env;
}
const GIT_FIRST = Object.freeze(['-c', 'core.commitGraph=false']);

const realSigner = (...args) => spawnSync(process.execPath, [SIGNER, ...args], { encoding: 'utf8' }).status;

/* Check 2's second half, in the checkout at root. Returns the sentence to refuse with, or null. fetch:false is for
 * tests of the other arms; the command always fetches.
 *
 * kosmos#10233: a release cut from a pin behind main ships the pin PLUS ITS VERSION COMMIT, and that commit can never
 * be pushed to main (main has moved on). So a commit that is not on main is still accepted when it is exactly that
 * shape: ONE parent, the parent on the remote's main, and a difference from the parent that is one path, the plain
 * file package.json with its mode unchanged, one line, the top-level "version" key, whose new value is the version
 * being signed. Anything more is refused.
 * `how`, when given, is told which arm accepted: how.arm is 'main' or 'version-commit' (then how.parent too).
 *
 * THE TRAP THIS DOES NOT CLOSE, AND MUST NOT BE ASKED TO: main can itself hold a version commit of the same version,
 * left by a cut that was stopped (0.8.50, 2026-12-06: 479fde8936 on main read 0.8.50 and was not what shipped). It
 * passes the first arm here. Only the caller's check before this one refuses it: the commit must BE the commit the
 * Mac release's signed manifest names. Keep that check first. */
function commitRefusal(commit, version, { root = ROOT, fetch = true, how = null } = {}) {
  const env = gitEnv();
  const git = (...args) => spawnSync('git', [...GIT_FIRST, '-C', root, ...args], { encoding: 'utf8', env });
  if (!isSha40(commit)) return 'the manifest names no app commit';
  /* A grafts file gives a commit parents it does not have, and git still honours it: main's tip could be given any
   * commit as a parent, and that commit would then read as on main. No honest checkout of this repository has one. */
  const common = git('rev-parse', '--path-format=absolute', '--git-common-dir');
  if (common.status !== 0 || !path.isAbsolute(common.stdout.trim())) return 'this is not a git checkout, or its git is too old to say where its files are: ' + root;
  let grafts = false;
  try { grafts = fs.statSync(path.join(common.stdout.trim(), 'info', 'grafts')).size > 0; } catch { /* none */ }
  if (grafts) return 'this checkout has a grafts file (' + path.join(common.stdout.trim(), 'info', 'grafts') + '), which can give a commit parents it does not have; sign from a checkout without one';
  if (fetch && git('fetch', '-q', 'origin', '+refs/heads/main:' + MAIN_REF).status !== 0) return 'could not fetch the remote\'s main to check the app commit against';
  if (git('cat-file', '-e', commit + '^{commit}').status !== 0) return 'the app commit ' + commit + ' is not in this checkout';
  if (git('rev-parse', '-q', '--verify', MAIN_REF + '^{commit}').status !== 0) return 'this checkout has no ' + MAIN_REF;
  if (git('merge-base', '--is-ancestor', commit, MAIN_REF).status !== 0) {
    const notMain = 'the app commit ' + commit + ' is not on the remote\'s main';
    const row = git('rev-list', '--parents', '-n', '1', commit);
    const parents = row.status === 0 ? row.stdout.trim().split(/\s+/).slice(1) : [];
    if (parents.length !== 1 || !isSha40(parents[0])) return notMain + ', and it is not a version commit on a main commit (it has ' + parents.length + ' parents)';
    if (git('merge-base', '--is-ancestor', parents[0], MAIN_REF).status !== 0) return notMain + ', and neither is its parent ' + parents[0];
    /* The whole difference, read as git's own raw tree records (plumbing: no pager, colour, external diff or text
     * conversion applies, and -z means a name is never trimmed or unquoted): exactly one record, a modification of
     * the plain file package.json, mode 100644 on both sides. A second path of any name, a mode change, a symlink
     * or a submodule is a different record or a second one. --ignore-submodules=none is not decoration: a checkout
     * whose settings say to ignore a submodule would otherwise leave its moved pointer out of this list. */
    const raw = git('diff-tree', '-r', '-z', '--no-renames', '--no-commit-id', '--raw', '--full-index', '--ignore-submodules=none', parents[0], commit);
    const rec = raw.status === 0 ? /^:100644 100644 ([0-9a-f]{40}) ([0-9a-f]{40}) M\0package\.json\0$/.exec(raw.stdout) : null;
    if (!rec) return notMain + ', and it changes more than package.json against its parent';
    /* Then the two blobs themselves, as BYTES (decoded as text first, two different invalid bytes would read as the
     * same replacement character). One line differs, at the same place, a "version" line on both sides (so a
     * package.json written on one line is refused: its one line holds every key), with no backslash in the value, so
     * the version is spelled in plain characters and not with an escape. And read as JSON, the top-level version was not this version before and is
     * this version now. That is what makes it THE version key: with one line changed, a nested "version" line
     * changed alone leaves the top level as it was, and is refused. */
    const notOneLine = notMain + ', and its change to package.json is not the one line that sets the version to ' + version;
    const blob = (id) => spawnSync('git', [...GIT_FIRST, '-C', root, 'cat-file', 'blob', id], { encoding: 'latin1', env, maxBuffer: 64 * 1024 * 1024 });
    const was = blob(rec[1]), now = blob(rec[2]);
    if (was.status !== 0 || now.status !== 0) return notOneLine;
    const a = was.stdout.split('\n'), b = now.stdout.split('\n');
    const differ = a.length === b.length ? a.map((l, i) => i).filter((i) => a[i] !== b[i]) : [];
    const isVersionLine = (l) => /^[ \t]*"version":[ \t]*"[^"\\]*",?$/.test(l);   // spaces and tabs only around the key and the colon, so no carriage return there or at the end (one inside the value is not JSON, and the read below refuses it): this repository's package.json has none, and one added would be a second change
    if (differ.length !== 1 || !isVersionLine(a[differ[0]]) || !isVersionLine(b[differ[0]])) return notOneLine;
    let before = null, after = null;
    try {
      const text = (s) => new TextDecoder('utf-8', { fatal: true }).decode(Buffer.from(s, 'latin1'));
      before = JSON.parse(text(was.stdout)); after = JSON.parse(text(now.stdout));
    } catch { return notOneLine; }
    const plain = (o) => o !== null && typeof o === 'object' && !Array.isArray(o);
    if (!plain(before) || !plain(after) || after.version !== version || before.version === version) return notOneLine;
    if (how) { how.arm = 'version-commit'; how.parent = parents[0]; }
  } else if (how) { how.arm = 'main'; }
  const pkg = git('show', commit + ':package.json');
  let v = null;
  try { v = JSON.parse(pkg.stdout).version; } catch { /* v stays null */ }
  if (pkg.status !== 0 || v !== version) return 'the app commit ' + commit + ' is version ' + JSON.stringify(v) + ', not ' + version;
  return null;
}

/* Check 2's first half: the commit the Mac release of this version was cut from. Its manifest and signature are
 * fetched into the command's scratch folder and verified under the keys THIS checkout pins; a manifest that is for
 * Windows, or names no clean commit, throws. Returns the commit. */
function releaseCommit(version, scratchDir, keys = manifestVerify.KEYS) {
  const name = 'kosmos-' + version + '-arm64.manifest.json';
  const mf = path.join(scratchDir, 'mac.manifest.json'), sg = mf + '.sig';
  if (!fetchTo(name, mf, scratchDir, MAC_BASES) || !fetchTo(name + '.sig', sg, scratchDir, MAC_BASES)) throw new Error('could not fetch the Mac release\'s signed manifest for ' + version + ' (' + name + '): the Mac release names the commit a version was cut from');
  const r = manifestVerify.verify({ manifest: mf, sig: sg, tarball: null, stage: '-', version, installedVersion: version, keys, skipTarball: true });
  const m = r.code === 0 ? r.manifest : null;
  if (!m || m.version !== version || (m.platform !== undefined && m.platform !== 'darwin') || m.arch !== 'arm64' || !m.app || !isSha40(m.app.commit) || m.app.dirty !== false) {
    throw new Error('the Mac release\'s manifest for ' + version + ' is not a signed Mac manifest naming a clean commit' + (r.code === 0 ? '' : ' (' + r.why + ')'));
  }
  return m.app.commit;
}

/* One signing at a time: a folder made beside the log, removed when the command ends. A lock left by a run that
 * was killed is a refusal that names it; nothing removes another run's lock. */
function lockLog(logFile) {
  const lock = logFile + '.lock';
  fs.mkdirSync(path.dirname(logFile), { recursive: true });
  try { fs.mkdirSync(lock); } catch (e) {
    if (e.code !== 'EEXIST') throw new Error('could not take the signing lock ' + lock + ': ' + e.code);
    throw new Error('another signing holds ' + lock + ' (if no win-manifest-sign.js is running on this Mac, remove that folder)');
  }
  return () => fs.rmSync(lock, { recursive: true, force: true });
}

/* deps is for the tests only: the checkout that stands for this one, the signer, the capability check, the log, the
 * keys the Mac release's manifest is verified under, and inspect's notes and keys. The command line cannot set any
 * of them. */
function main(argv, deps = {}) {
  const { root = ROOT, fetch = true, signer = realSigner, shipsChecker = winManifest.shipsChecker, logFile = defaultLog(), releaseKeys, runtime = runtimeFromPins, notes, keys, log = console.log, err = console.error } = deps;
  const usage = () => { err('usage: node tools/win-manifest-sign.js <version> <manifest sha256> <zip sha256> [--out <folder>] [--replaces <sha256 of the manifest signed before>]'); return 2; };
  const args = argv.slice();
  let outDir = null, replaces = null;
  const outAt = args.indexOf('--out');
  if (outAt >= 0) { outDir = args[outAt + 1]; if (!outDir || outDir.startsWith('--')) return usage(); args.splice(outAt, 2); }
  const repAt = args.indexOf('--replaces');
  if (repAt >= 0) { replaces = args[repAt + 1]; if (!isHex64(replaces)) return usage(); args.splice(repAt, 2); }
  const [version, wantManifest, wantZip] = args;
  if (args.length !== 3 || !/^\d+\.\d+\.\d+$/.test(version) || !isHex64(wantManifest) || !isHex64(wantZip)) return usage();

  const refuse = (why) => { err('REFUSED, nothing signed: ' + why); return 3; };
  let scratch = null, unlock = null;
  try {
    scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-winsign-scratch-'));   // ours alone: not under --out, which may be shared
    const work = outDir ? path.resolve(outDir) : fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-winsign-' + version + '-'));
    fs.mkdirSync(work, { recursive: true });
    log('working folder: ' + work);
    const fromFolder = process.env.KOSMOS_WIN_SIGN_SRC;
    if (fromFolder) log('NOTE: the staged files and the Mac manifest are read from ' + fromFolder + ', not downloaded');
    if (process.env.KOSMOS_WIN_SIGN_LOG) log('NOTE: the signing log is ' + logFile + ', not the usual one');
    const mName = 'kosmos-' + version + '-win-x64.manifest.json', zName = 'kosmos-' + version + '-win-x64.zip';
    const mFile = path.join(work, mName), zFile = path.join(work, zName), sigFile = mFile + '.sig';
    if (fs.existsSync(sigFile)) return refuse('a signature is already at ' + sigFile + ' (move it away to sign again)');
    if (!fetchTo(mName, mFile, scratch)) return refuse('could not fetch ' + mName + ' (or another file of that name is already in the folder)');
    if (!fetchTo(zName, zFile, scratch)) return refuse('could not fetch ' + zName + ' (or another file of that name is already in the folder)');
    const manifestBytes = fs.readFileSync(mFile), zipBytes = fs.readFileSync(zFile);   // read once; nothing below reads these two paths again

    let commit = null;
    try { commit = (JSON.parse(manifestBytes.toString('utf8')).app || {}).commit; } catch { /* refused just below */ }
    if (!isSha40(commit)) return refuse('the manifest names no app commit');
    const cutFrom = releaseCommit(version, scratch, releaseKeys);
    if (commit !== cutFrom) return refuse('the app commit ' + commit + ' is not the commit ' + version + ' was cut from (' + cutFrom + ', named by the Mac release\'s signed manifest)');
    const how = {};
    const notMain = commitRefusal(commit, version, { root, fetch, how });
    if (notMain) return refuse(notMain);
    const zipDir = path.join(scratch, 'zip'), treeDir = path.join(scratch, 'commit');
    fs.mkdirSync(treeDir);
    try { win32zip.extractZip(zipBytes, zipDir, ZIP_LIMITS); } catch (e) { return refuse('the installer\'s zip reader refuses the zip: ' + e.message); }
    // tar is given names relative to the scratch folder: a tar that reads "C:" as a host never sees a drive letter.
    if (spawnSync('git', [...GIT_FIRST, '-C', root, 'archive', '--format=tar', '-o', path.join(scratch, 'commit.tar'), commit], { stdio: 'ignore', env: gitEnv() }).status !== 0 ||
        spawnSync('tar', ['-x', '-f', 'commit.tar', '-C', 'commit'], { stdio: 'ignore', cwd: scratch }).status !== 0) return refuse('could not read the app commit ' + commit + ' from this checkout');

    const { problems, facts } = inspect({ version, wantManifest, wantZip, manifestBytes, zipBytes, zipDir, treeDir, runtime: runtime(treeDir, scratch), ...(notes ? { notes } : {}), ...(keys ? { keys } : {}) });
    if (problems.length) {
      for (const p of problems.slice(0, 20)) err('  ' + p);
      return refuse(problems.length + ' problem(s) with the staged files');
    }
    const privateZip = path.join(scratch, 'inspected.zip'), privateManifest = path.join(scratch, 'inspected.manifest.json');
    fs.writeFileSync(privateZip, zipBytes); fs.writeFileSync(privateManifest, manifestBytes);
    if (shipsChecker(privateZip) !== 0) return refuse('this release\'s updater does not check signed manifests, so a signature would mean nothing');
    unlock = lockLog(logFile);
    // A rebuild makes a new manifest for the same version. It is signed only when the caller names the manifest
    // signed last for that version, so a second signature for a version is never made without anyone knowing.
    // Signing again the manifest that was signed last needs nothing: the signature is the same bytes.
    const signed = signedBefore(logFile, version) || [];
    const last = signed.length && signed[signed.length - 1] !== wantManifest ? signed[signed.length - 1] : null;
    if (replaces && replaces !== last) return refuse('--replaces names ' + replaces + ', which is not the manifest signed last for ' + version + (last ? ' (that is ' + last + ')' : signed.length ? ' (this one is)' : ' (none was)'));
    if (last && !replaces) return refuse('another manifest was already signed for ' + version + ' (sha256 ' + last + ', in ' + logFile + '); if this is a rebuild, say so: --replaces ' + last);

    const key = keyPath();
    if (!key) return refuse('no manifest key (secrets-map.sh path kosmos-manifest-signing)');
    if (signer('check', key) !== 0) return refuse('the key does not load or is not one the app pins');
    const draft = path.join(scratch, 'draft.sig');
    if (signer('sign', key, privateManifest, draft) !== 0) return refuse('signing failed');
    if (!fs.readFileSync(privateManifest).equals(manifestBytes)) return refuse('the inspected manifest changed while it was being signed');
    if (signer('verify', privateManifest, draft) !== 0) return refuse('the new signature does not verify');
    const tampered = path.join(scratch, 'tampered.json');
    fs.writeFileSync(tampered, Buffer.concat([manifestBytes, Buffer.from(' ')]));
    if (signer('verify', tampered, draft) !== 1) return refuse('the control failed: a changed manifest was not plainly refused');
    const sigBytes = fs.readFileSync(draft), sigSha = sha(sigBytes);
    const record = 'signed win x64 ' + version + ' manifest sha256 ' + wantManifest + ' -> sig sha256 ' + sigSha +
      ' (app ' + facts.commit.slice(0, 12) + ' clean, the commit the Mac release names, ' + (how.arm === 'version-commit' ? 'NOT on the remote\'s main: the version commit of ' + how.parent.slice(0, 12) + ', which is on it' : 'on the remote\'s main') + '; zip ' + wantZip.slice(0, 8) + ', ' + facts.files + ' files, none extra, none missing; ' +
      facts.fromCommit + ' are the commit\'s own, ' + facts.fromPins + ' are from the downloads its build pins, the notes are its own; ' + facts.unverified +
      ' files (the connector, the read-me) checked against the manifest only; the build machine says the connector is ' + String(facts.connector || '').slice(0, 12) +
      '; changed-manifest control refused; nothing was run on Windows' + (fromFolder ? '; files read from a local folder, not downloaded' : '') + (replaces ? '; replaces the manifest ' + replaces : '') + ')';
    // The line first: it is what stops a second manifest for this version, so no signature exists without it. A
    // line with no signature (the write below failing) costs nothing: the same manifest may be signed again.
    fs.appendFileSync(logFile, new Date().toISOString() + ' ' + record + '\n');
    fs.writeFileSync(sigFile, sigBytes, { flag: 'wx' });   // "wx": never over a file that appeared meanwhile
    log('SIGNED ' + sigFile);
    log('sig sha256 ' + sigSha);
    log('sig line   ' + sigBytes.toString('utf8').trim());
    log('record: ' + record);
    return 0;
  } catch (e) {
    return refuse('stopped on an error: ' + (e && e.message));
  } finally {
    if (unlock) unlock();
    if (scratch) fs.rmSync(scratch, { recursive: true, force: true });
  }
}

if (require.main === module) process.exit(main(process.argv.slice(2)));
module.exports = { gitEnv, GIT_ENV_DROPPED, inspect, expectedFromCommit, runtimePins, isStampOf, commitRefusal, releaseCommit, runtimeFromPins, noKeyTwice, signedBefore, UNVERIFIED, RUNTIME, TOP_KEYS, MAIN_REF, MAC_BASES, BASES, CURL, main };
