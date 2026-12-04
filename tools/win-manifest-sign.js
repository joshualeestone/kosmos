'use strict';
/* kosmos#3725: sign a staged Windows release's manifest, as one command any agent on the release Mac can run.
 *
 *   node tools/win-manifest-sign.js <version> <manifest sha256> <zip sha256> [--out <folder>]
 *
 * The Windows PC builds and stages a release but does not hold the manifest key (the machine that builds must not be
 * able to sign what it built). Whoever asks for the signature sends the version and the two sha256 they read from
 * the staged files. This command fetches those two files itself and signs ONLY when everything below holds. A
 * refusal exits 3 and leaves no signature; refusals 1 to 5 come before the key is read.
 *
 *   1. the fetched manifest and zip have exactly the two sha256 given; the manifest's header is the one a Windows
 *      install accepts for that version and zip (engine/manifest-verify.js win32HeaderRefusal), it is manifest
 *      format 1, and the keys it says the release pins are the keys the app commit pins;
 *   2. the manifest says the app was built from a clean commit; that commit is on the remote's main branch (fetched
 *      now into refs/remotes/origin/main, and asked for by that full name, so a tag or branch called "origin/main"
 *      cannot stand in for it) and its package.json carries this version;
 *   3. the zip unpacks under the installer's own strict reader (engine/win32zip.js); every path the manifest lists
 *      is a plain forward-slash path, listed once, with no second path that differs only in case; every listed file
 *      is in the zip with the listed sha256, and the zip holds no other file;
 *   4. the listed files are EXACTLY the package the commit's own build script makes: every file that script copies
 *      from the repository (read from tools/build-kosmos-windows.sh at that commit) is listed and byte-identical to
 *      the commit's, none is missing and nothing else is there; app/web/index.html is the commit's page with only
 *      the build's version stamp; app/release-notes.json is what the commit's own notes command writes; the inner
 *      manifest.json names this commit, clean, this version, and the listed node.exe; the connector entry names the
 *      listed connector file;
 *   5. the zip's updater checks signed manifests at all (tools/lib/win-release-manifest.js shipsChecker);
 *   6. no other manifest was signed for this version before (the signing log); the key loads and is one the app
 *      pins; a private copy of the inspected manifest is what is signed and verified, and the same bytes with one
 *      space added do NOT verify (the control). The signature is only named .sig once all of 6 holds.
 *
 * WHAT A SIGNATURE FROM THIS DOES NOT MEAN. Eight files come from the build machine and cannot be compared with
 * anything on this Mac: Kosmos.exe, bin/kosmos.exe, app/bin/kosmos-tunnel.exe, the four runtime files (node.exe,
 * its LICENSE, WebView2Loader.dll and its licence) and the read-me. They are checked against the manifest only. A
 * hostile build machine can still put its own code in those; this command stops everything else. Nothing is run
 * on Windows. Say both when you pass the signature on.
 *
 * Written to disk: the two downloads and, on success, the .sig, in --out or a new temp folder (its path is printed
 * either way); one line in the signing log. The unpacked zip and the commit's files go to a scratch folder beside
 * the downloads that is removed before the command ends.
 *
 * KOSMOS_WIN_SIGN_SRC  a folder holding the two files, read in place of the download (tests, or a fetch by hand).
 * KOSMOS_WIN_SIGN_KEY  the private key's path; else `secrets-map.sh path kosmos-manifest-signing`. Never printed.
 * KOSMOS_WIN_SIGN_LOG  the signing log; else ~/.local/state/kosmos/release-verify/win-signing.log.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const win32zip = require(path.join(__dirname, '..', 'engine', 'win32zip.js'));
const { win32HeaderRefusal } = require(path.join(__dirname, '..', 'engine', 'manifest-verify.js'));
const winManifest = require(path.join(__dirname, 'lib', 'win-release-manifest.js'));

const ROOT = path.join(__dirname, '..');
const SIGNER = path.join(__dirname, 'lib', 'manifest-sign.js');
const BASES = ['https://dl.chaoskosmos.com', 'https://installkosmos.com/dist'];
const MAIN_REF = 'refs/remotes/origin/main';
const ZIP_LIMITS = Object.freeze({ allowedTopLevel: winManifest.WIN_ENTRIES, maxEntries: 20000, maxEntryBytes: 512 * 1024 * 1024, maxTotalBytes: 2048 * 1024 * 1024 });
const PAGE = 'app/web/index.html', NOTES = 'app/release-notes.json', INNER = 'manifest.json';
const NODE_EXE = 'runtime/node.exe', CONNECTOR = 'app/bin/kosmos-tunnel.exe';
const PLACEHOLDER = '__KOSMOS_VERSION__';
const BUILD_SCRIPT = 'tools/build-kosmos-windows.sh';
// The files only the build machine can make. Checked against the manifest only: see the header.
const UNVERIFIED = Object.freeze(['Kosmos.exe', 'bin/kosmos.exe', CONNECTOR, NODE_EXE, 'runtime/LICENSE',
  'runtime/WebView2Loader.dll', 'runtime/WebView2Loader.LICENSE.txt', '! READ ME FIRST - Windows will warn you.txt']);

const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const isHex64 = (s) => typeof s === 'string' && /^[0-9a-f]{64}$/.test(s);
const isSha40 = (s) => typeof s === 'string' && /^[0-9a-f]{40}$/.test(s);
// A plain relative path: forward slashes, no empty, "." or ".." part, no backslash, no control character.
const plainPath = (p) => typeof p === 'string' && p.length > 0 && !/[\\\u0000-\u001f\u007f]/.test(p) &&
  p.split('/').every((seg) => seg !== '' && seg !== '.' && seg !== '..');

/* The build's stamp, `sed "s/__KOSMOS_VERSION__/<version>/"`: the first placeholder on each line becomes the version.
 * A Windows checkout may hold the page with CRLF line ends, so a CR directly before a line feed is dropped from both
 * pages first, and only there: a lone CR is content (in JavaScript it ends a comment) and is compared as it is. */
function stamped(commitPage, version) {
  return commitPage.toString('utf8').split('\n').map((l) => l.replace(PLACEHOLDER, () => version)).join('\n');
}
const isStampOf = (zipPage, commitPage, version) => commitPage.includes(PLACEHOLDER) &&
  zipPage.toString('utf8').replace(/\r\n/g, '\n') === stamped(commitPage, version).replace(/\r\n/g, '\n');

function walk(dir, base = dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, base, out); else out.push(path.relative(base, p).split(path.sep).join('/'));
  }
  return out;
}
const readFile = (p) => { try { return fs.lstatSync(p).isFile() ? fs.readFileSync(p) : null; } catch { return null; } };

/* What the commit's own build script puts in the package from the repository: a Map of package path -> the bytes
 * it must have (PAGE maps to the commit's unstamped page). Every `cp` line of the script must be one of the shapes
 * below; a line of another shape throws, so a build step this cannot follow is a refusal, never a file let through.
 *   cp "$REPO/a" ["$REPO/b" ...] "$STAGE/dest/"   files into a folder        cp "$REPO/a" "$STAGE/dest"   one file
 *   cp -R "$REPO/dir" "$STAGE/dest"               a whole folder             cp "$OTHER..." "$STAGE/x"    a built file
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
  for (const raw of script.toString('utf8').split('\n')) {
    const line = raw.trim();
    let m;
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
  for (const b of built) if (!UNVERIFIED.includes(b)) throw new Error('the build script stages a built file this command does not know: ' + b);
  if (!want.has(PAGE)) throw new Error('the build script does not stage ' + PAGE);
  return want;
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
function inspect({ version, wantManifest, wantZip, manifestBytes, zipBytes, zipDir, treeDir, notes = commitNotes, keys = commitKeys }) {
  const problems = [];
  const facts = { files: 0, fromCommit: 0, unverified: UNVERIFIED.length };
  if (sha(manifestBytes) !== wantManifest) problems.push('the fetched manifest is not the one named: its sha256 is ' + sha(manifestBytes));
  if (sha(zipBytes) !== wantZip) problems.push('the fetched zip is not the one named: its sha256 is ' + sha(zipBytes));
  let m;
  try { m = JSON.parse(manifestBytes.toString('utf8')); } catch { problems.push('the manifest is not JSON'); return { problems, facts }; }
  if (!m || typeof m !== 'object' || Array.isArray(m)) { problems.push('the manifest is not an object'); return { problems, facts }; }
  if (m.version !== version) problems.push('the manifest is for version ' + JSON.stringify(m.version) + ', not ' + version);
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
    if (!f || !plainPath(f.path) || !isHex64(f.sha256)) { problems.push('a manifest entry is malformed: ' + String(JSON.stringify(f)).slice(0, 120)); continue; }
    if (listed.has(f.path)) { problems.push('listed twice: ' + f.path); continue; }
    if (folded.has(f.path.toLowerCase())) { problems.push('listed again in another case: ' + f.path); continue; }
    listed.set(f.path, f.sha256); folded.add(f.path.toLowerCase());
    const zb = readFile(path.join(zipDir, f.path));
    if (!zb || sha(zb) !== f.sha256) { problems.push('not in the zip with the listed sha256: ' + f.path); continue; }
    if (want.has(f.path)) {
      const cb = want.get(f.path);
      if (f.path === PAGE ? isStampOf(zb, cb, version) : cb.equals(zb)) facts.fromCommit++;
      else problems.push(f.path === PAGE ? 'is not the app commit\'s page with only the version stamped: ' + f.path : 'differs from the app commit: ' + f.path);
    } else if (f.path === NOTES) {
      if (!wantNotes.equals(zb)) problems.push('is not what the app commit\'s notes command writes: ' + f.path);
    } else if (f.path === INNER) {
      let inner = null;
      try { inner = JSON.parse(zb.toString('utf8')); } catch { /* inner stays null */ }
      const nodeSha = (m.files.find((x) => x && x.path === NODE_EXE) || {}).sha256;
      if (!inner || inner.source_sha !== commit || inner.source_dirty !== false || inner.version !== version || inner.platform !== 'win32' || inner.runtime_node_sha256 !== nodeSha) {
        problems.push('the package\'s own manifest.json does not name this commit (clean), this version and the listed node.exe');
      }
    } else if (!UNVERIFIED.includes(f.path)) {
      problems.push('not a file the app commit\'s build puts in the package: ' + f.path);
    }
  }
  for (const p of [...want.keys(), NOTES, INNER, ...UNVERIFIED]) if (!listed.has(p)) problems.push('missing from the package: ' + p);
  for (const p of walk(zipDir)) if (!listed.has(p)) problems.push('in the zip but not in the manifest: ' + p);
  if (!m.connector || m.connector.file !== CONNECTOR || m.connector.sha256 !== listed.get(CONNECTOR)) problems.push('the manifest\'s connector entry is not the listed ' + CONNECTOR);
  return { problems, facts };
}

function fetchTo(name, dest) {
  const src = process.env.KOSMOS_WIN_SIGN_SRC;
  if (fs.existsSync(dest)) return false;   // never over a file that is already there
  if (src) { try { fs.copyFileSync(path.join(src, name), dest, fs.constants.COPYFILE_EXCL); return true; } catch { return false; } }
  for (const base of BASES) {
    const r = spawnSync('curl', ['-fsSL', '-m', '900', '-o', dest, base + '/' + name], { stdio: ['ignore', 'ignore', 'pipe'] });
    if (r.status === 0) return true;
    fs.rmSync(dest, { force: true });
  }
  return false;
}

function keyPath() {
  if (process.env.KOSMOS_WIN_SIGN_KEY) return process.env.KOSMOS_WIN_SIGN_KEY;
  const r = spawnSync('secrets-map.sh', ['path', 'kosmos-manifest-signing'], { encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : '';
}
const defaultLog = () => process.env.KOSMOS_WIN_SIGN_LOG || path.join(os.homedir(), '.local', 'state', 'kosmos', 'release-verify', 'win-signing.log');

/* The sha256 of a manifest already signed for this version, read from the log's "signed win x64 <v> manifest sha256
 * <hex>" lines, or null. A log that is there and cannot be read throws: an unreadable log is not an empty one. */
function signedBefore(logFile, version) {
  let text;
  try { text = fs.readFileSync(logFile, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return null; throw new Error('the signing log ' + logFile + ' cannot be read'); }
  let found = null;
  for (const l of text.split('\n')) { const m = /signed win x64 (\S+) manifest sha256 ([0-9a-f]{64})/.exec(l); if (m && m[1] === version) found = m[2]; }
  return found;
}

const realSigner = (...args) => spawnSync(process.execPath, [SIGNER, ...args], { encoding: 'utf8' }).status;

/* Check 2's second half, in the checkout at root. Returns the sentence to refuse with, or null. fetch:false is for
 * tests of the other arms; the command always fetches. */
function commitRefusal(commit, version, { root = ROOT, fetch = true } = {}) {
  const git = (...args) => spawnSync('git', ['-C', root, ...args], { encoding: 'utf8' });
  if (!isSha40(commit)) return 'the manifest names no app commit';
  if (fetch && git('fetch', '-q', 'origin', '+refs/heads/main:' + MAIN_REF).status !== 0) return 'could not fetch the remote\'s main to check the app commit against';
  if (git('cat-file', '-e', commit + '^{commit}').status !== 0) return 'the app commit ' + commit + ' is not in this checkout';
  if (git('rev-parse', '-q', '--verify', MAIN_REF + '^{commit}').status !== 0) return 'this checkout has no ' + MAIN_REF;
  if (git('merge-base', '--is-ancestor', commit, MAIN_REF).status !== 0) return 'the app commit ' + commit + ' is not on the remote\'s main';
  const pkg = git('show', commit + ':package.json');
  let v = null;
  try { v = JSON.parse(pkg.stdout).version; } catch { /* v stays null */ }
  if (pkg.status !== 0 || v !== version) return 'the app commit ' + commit + ' is version ' + JSON.stringify(v) + ', not ' + version;
  return null;
}

/* deps is for the tests only: the checkout that stands for this one, the signer, the capability check, the log, and
 * inspect's notes and keys. The command line cannot set any of them. */
function main(argv, deps = {}) {
  const { root = ROOT, fetch = true, signer = realSigner, shipsChecker = winManifest.shipsChecker, logFile = defaultLog(), notes, keys, log = console.log, err = console.error } = deps;
  const usage = () => { err('usage: node tools/win-manifest-sign.js <version> <manifest sha256> <zip sha256> [--out <folder>]'); return 2; };
  const args = argv.slice();
  let outDir = null;
  const outAt = args.indexOf('--out');
  if (outAt >= 0) { outDir = args[outAt + 1]; if (!outDir || outDir.startsWith('--')) return usage(); args.splice(outAt, 2); }
  const [version, wantManifest, wantZip] = args;
  if (args.length !== 3 || !/^\d+\.\d+\.\d+$/.test(version) || !isHex64(wantManifest) || !isHex64(wantZip)) return usage();

  const refuse = (why) => { err('REFUSED, nothing signed: ' + why); return 3; };
  let scratch = null;
  try {
    const work = outDir ? path.resolve(outDir) : fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-winsign-' + version + '-'));
    fs.mkdirSync(work, { recursive: true });
    log('working folder: ' + work);
    const mName = 'kosmos-' + version + '-win-x64.manifest.json', zName = 'kosmos-' + version + '-win-x64.zip';
    const mFile = path.join(work, mName), zFile = path.join(work, zName), sigFile = mFile + '.sig';
    if (fs.existsSync(sigFile)) return refuse('a signature is already at ' + sigFile + ' (move it away to sign again)');
    if (!fetchTo(mName, mFile)) return refuse('could not fetch ' + mName + ' (or a file of that name is already in the folder)');
    if (!fetchTo(zName, zFile)) return refuse('could not fetch ' + zName + ' (or a file of that name is already in the folder)');
    const manifestBytes = fs.readFileSync(mFile), zipBytes = fs.readFileSync(zFile);   // read once; nothing below reads these two paths again

    scratch = fs.mkdtempSync(path.join(work, '.winsign-scratch-'));   // a new folder of ours: nothing of the caller's is removed
    let commit = null;
    try { commit = (JSON.parse(manifestBytes.toString('utf8')).app || {}).commit; } catch { /* refused just below */ }
    const notMain = commitRefusal(commit, version, { root, fetch });
    if (notMain) return refuse(notMain);
    const zipDir = path.join(scratch, 'zip'), treeDir = path.join(scratch, 'commit');
    fs.mkdirSync(treeDir);
    try { win32zip.extractZip(zipBytes, zipDir, ZIP_LIMITS); } catch (e) { return refuse('the installer\'s zip reader refuses the zip: ' + e.message); }
    const tar = path.join(scratch, 'commit.tar');
    if (spawnSync('git', ['-C', root, 'archive', '--format=tar', '-o', tar, commit], { stdio: 'ignore' }).status !== 0 ||
        spawnSync('tar', ['-x', '-f', tar, '-C', treeDir], { stdio: 'ignore' }).status !== 0) return refuse('could not read the app commit ' + commit + ' from this checkout');

    const { problems, facts } = inspect({ version, wantManifest, wantZip, manifestBytes, zipBytes, zipDir, treeDir, ...(notes ? { notes } : {}), ...(keys ? { keys } : {}) });
    if (problems.length) {
      for (const p of problems.slice(0, 20)) err('  ' + p);
      return refuse(problems.length + ' problem(s) with the staged files');
    }
    const privateZip = path.join(scratch, 'inspected.zip'), privateManifest = path.join(scratch, 'inspected.manifest.json');
    fs.writeFileSync(privateZip, zipBytes); fs.writeFileSync(privateManifest, manifestBytes);
    if (shipsChecker(privateZip) !== 0) return refuse('this release\'s updater does not check signed manifests, so a signature would mean nothing');
    const before = signedBefore(logFile, version);
    if (before && before !== wantManifest) return refuse('another manifest was already signed for ' + version + ' (sha256 ' + before + ', in ' + logFile + ')');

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
      ' (app ' + facts.commit.slice(0, 12) + ' clean and on the remote\'s main; zip ' + wantZip.slice(0, 8) + ', ' + facts.files + ' files, none extra, none missing; ' +
      facts.fromCommit + ' are the commit\'s own, the notes and the inner manifest match it; ' + facts.unverified +
      ' build-machine files checked against the manifest only; connector ' + String(facts.connector || '').slice(0, 12) +
      '; changed-manifest control refused; nothing was run on Windows)';
    fs.mkdirSync(path.dirname(logFile), { recursive: true });
    fs.appendFileSync(logFile, new Date().toISOString() + ' ' + record + '\n');
    fs.writeFileSync(sigFile, sigBytes, { flag: 'wx' });
    log('SIGNED ' + sigFile);
    log('sig sha256 ' + sigSha);
    log('sig line   ' + sigBytes.toString('utf8').trim());
    log('record: ' + record);
    return 0;
  } catch (e) {
    return refuse('stopped on an error: ' + (e && e.message));
  } finally {
    if (scratch) fs.rmSync(scratch, { recursive: true, force: true });
  }
}

if (require.main === module) process.exit(main(process.argv.slice(2)));
module.exports = { inspect, expectedFromCommit, isStampOf, commitRefusal, signedBefore, UNVERIFIED, MAIN_REF, main };
