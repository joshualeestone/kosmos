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
 *   1. the fetched manifest and zip have exactly the two sha256 given, and the manifest's header is the one a
 *      Windows install accepts for that version and zip (engine/manifest-verify.js win32HeaderRefusal);
 *   2. the manifest says the app was built from a clean commit, that commit is on origin/main (fetched now), and its
 *      package.json carries this version: a commit that is merely somewhere in this checkout's object store, such as
 *      a pushed branch, is refused;
 *   3. the zip unpacks under the installer's own strict reader (engine/win32zip.js), every file the manifest lists
 *      is in it with the listed sha256, no path is listed twice or is not a plain forward-slash path, and the zip
 *      holds no other file;
 *   4. every app file that exists at that commit is byte-identical to the commit's, except app/web/index.html, which
 *      must be exactly the commit's page with the build's version stamp applied (STAMP below), and nothing else; a
 *      listed file with no file at the commit must be one of the known build products (BUILT), so a file slipped
 *      into the package is a refusal, not a line in a list; and the package holds at least MIN_APP_FILES app files
 *      equal to the commit, so a package of two files does not pass for an app;
 *   5. this release checks signatures at all (it ships the verifier);
 *   6. the key loads and is one the app pins, the signature verifies, the manifest on disk is still the one that was
 *      inspected, and the same manifest with one space added does NOT verify (the control: a verify that accepts
 *      anything would pass without it). The signature is written under a temporary name and only named .sig once
 *      all of 6 holds.
 *
 * It prints the .sig path, its sha256 and its one line, and one record line for the signing log.
 *
 * NOT checked, say so when you pass the signature on: the build products themselves (the .exe files, the bundled
 * runtime, the bin wrappers) against anything but the manifest; that every file of the commit is in the package;
 * and nothing is run on Windows.
 *
 * Written to disk: the two downloads and, on success, the .sig, in --out or a new temp folder (printed). The
 * unpacked zip and the commit's files go to a scratch folder beside them that is removed before the command ends.
 *
 * KOSMOS_WIN_SIGN_SRC  a folder holding the two files, read in place of the download (tests, or a fetch by hand).
 * KOSMOS_WIN_SIGN_KEY  the private key's path; else `secrets-map.sh path kosmos-manifest-signing`. Never printed.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const win32zip = require(path.join(__dirname, '..', 'engine', 'win32zip.js'));
const { win32HeaderRefusal } = require(path.join(__dirname, '..', 'engine', 'manifest-verify.js'));
const { WIN_ENTRIES } = require(path.join(__dirname, 'lib', 'win-release-manifest.js'));

const ROOT = path.join(__dirname, '..');
const SIGNER = path.join(__dirname, 'lib', 'manifest-sign.js');
const BASES = ['https://dl.chaoskosmos.com', 'https://installkosmos.com/dist'];
const ZIP_LIMITS = Object.freeze({ allowedTopLevel: WIN_ENTRIES, maxEntries: 20000, maxEntryBytes: 512 * 1024 * 1024, maxTotalBytes: 2048 * 1024 * 1024 });
const STAMPED = 'app/web/index.html';
const PLACEHOLDER = '__KOSMOS_VERSION__';
const MIN_APP_FILES = 300;   // 0.8.46 holds 492; far under that is not a whole app
// A listed file with no file at the app commit must match one of these: what the Windows build itself makes.
const BUILT = [
  /^Kosmos\.exe$/, /^manifest\.json$/, /^open-board\.js$/, /^! READ ME FIRST - Windows will warn you\.txt$/,
  /^bin\/kosmos(\.exe|\.ps1|-cli\.js)?$/, /^app\/release-notes\.json$/, /^runtime\/[^/\\]+$/, /^app\/bin\/kosmos-tunnel\.exe$/,
];

const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const isHex64 = (s) => typeof s === 'string' && /^[0-9a-f]{64}$/.test(s);
// A plain relative path: forward slashes, no empty, "." or ".." part, no backslash, no control character.
const plainPath = (p) => typeof p === 'string' && p.length > 0 && !/[\\\u0000-\u001f\u007f]/.test(p) &&
  p.split('/').every((seg) => seg !== '' && seg !== '.' && seg !== '..');

/* STAMP: what tools/build-kosmos-windows.sh does to the page, `sed "s/__KOSMOS_VERSION__/<version>/"`: the first
 * placeholder on each line becomes the version. The packaged page must be exactly that. A Windows checkout may hold
 * the page with CRLF line ends, so a CR directly before a line feed is dropped from both pages first, and only
 * there: a lone CR is content (in JavaScript it ends a comment) and is compared as it is. */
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

/* Checks 1, 3 and 4 above and the "clean commit" part of 2, with no network, no key and no writes. Returns
 * { problems: [...], facts: {...} }; an empty problems list is the only state in which the caller may go on. */
function inspect({ version, wantManifest, wantZip, manifestBytes, zipBytes, zipDir, treeDir, minAppFiles = MIN_APP_FILES }) {
  const problems = [];
  const facts = { files: 0, inZip: 0, sameAsCommit: 0, built: [], stamped: false };
  if (sha(manifestBytes) !== wantManifest) problems.push('the fetched manifest is not the one named: its sha256 is ' + sha(manifestBytes));
  if (sha(zipBytes) !== wantZip) problems.push('the fetched zip is not the one named: its sha256 is ' + sha(zipBytes));
  let m;
  try { m = JSON.parse(manifestBytes.toString('utf8')); } catch { problems.push('the manifest is not JSON'); return { problems, facts }; }
  if (!m || typeof m !== 'object' || Array.isArray(m)) { problems.push('the manifest is not an object'); return { problems, facts }; }
  if (m.version !== version) problems.push('the manifest is for version ' + JSON.stringify(m.version) + ', not ' + version);
  const header = win32HeaderRefusal(m, { version, arch: 'x64', sha: wantZip });
  if (header) problems.push('a Windows install would refuse this manifest: ' + header);
  const commit = m.app && m.app.commit;
  if (!/^[0-9a-f]{40}$/.test(commit || '')) problems.push('the manifest names no app commit');
  if (!m.app || m.app.dirty !== false) problems.push('the manifest does not say the app was built from a clean commit');
  facts.commit = commit; facts.connector = m.connector && m.connector.commit;
  if (!Array.isArray(m.files) || !m.files.length) return { problems, facts };   // the header check has said so
  facts.files = m.files.length;
  const listed = new Set();
  let pageSeen = false;
  for (const f of m.files) {
    if (!f || !plainPath(f.path) || !isHex64(f.sha256)) { problems.push('a manifest entry is malformed: ' + String(JSON.stringify(f)).slice(0, 120)); continue; }
    if (listed.has(f.path)) { problems.push('listed twice: ' + f.path); continue; }
    listed.add(f.path);
    if (f.path === STAMPED) pageSeen = true;
    const zp = path.join(zipDir, f.path);
    let zb = null;
    try { if (fs.lstatSync(zp).isFile()) zb = fs.readFileSync(zp); } catch { /* absent */ }
    if (!zb || sha(zb) !== f.sha256) { problems.push('not in the zip with the listed sha256: ' + f.path); continue; }
    facts.inZip++;
    const rel = f.path.startsWith('app/') ? f.path.slice(4) : null;
    let tb = null;
    if (rel && treeDir) { try { if (fs.lstatSync(path.join(treeDir, rel)).isFile()) tb = fs.readFileSync(path.join(treeDir, rel)); } catch { /* absent */ } }
    if (tb) {
      if (f.path === STAMPED) {
        if (isStampOf(zb, tb, version)) facts.stamped = true;
        else problems.push('is not the app commit\'s page with only the version stamped: ' + f.path);
      } else if (sha(tb) === f.sha256) facts.sameAsCommit++;
      else problems.push('differs from the app commit: ' + f.path);
    } else if (BUILT.some((re) => re.test(f.path))) {
      facts.built.push(f.path);
    } else {
      problems.push('not a file at the app commit and not a known build product: ' + f.path);
    }
  }
  for (const p of walk(zipDir)) if (!listed.has(p)) problems.push('in the zip but not in the manifest: ' + p);
  if (!pageSeen) problems.push('the package has no ' + STAMPED);
  if (facts.sameAsCommit < minAppFiles) problems.push('only ' + facts.sameAsCommit + ' app files equal to the commit (a whole app has at least ' + minAppFiles + ')');
  return { problems, facts };
}

function fetchTo(name, dest) {
  const src = process.env.KOSMOS_WIN_SIGN_SRC;
  if (src) { try { fs.copyFileSync(path.join(src, name), dest); return true; } catch { return false; } }
  for (const base of BASES) {
    const r = spawnSync('curl', ['-fsSL', '-m', '900', '-o', dest, base + '/' + name], { stdio: ['ignore', 'ignore', 'pipe'] });
    if (r.status === 0) return true;
  }
  return false;
}

function keyPath() {
  if (process.env.KOSMOS_WIN_SIGN_KEY) return process.env.KOSMOS_WIN_SIGN_KEY;
  const r = spawnSync('secrets-map.sh', ['path', 'kosmos-manifest-signing'], { encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : '';
}

const git = (...args) => spawnSync('git', ['-C', ROOT, ...args], { encoding: 'utf8' });
const realSigner = (...args) => spawnSync(process.execPath, [SIGNER, ...args], { encoding: 'utf8' }).status;

/* Check 2's second half. mainRef is origin/main and is fetched first; a test passes its own ref and no fetch.
 * Returns the sentence to refuse with, or null. */
function commitRefusal(commit, version, { mainRef, fetch }) {
  if (fetch && git('fetch', '-q', 'origin', 'main').status !== 0) return 'could not fetch origin/main to check the app commit against';
  if (git('cat-file', '-e', commit + '^{commit}').status !== 0) return 'the app commit ' + commit + ' is not in this checkout';
  if (git('merge-base', '--is-ancestor', commit, mainRef).status !== 0) return 'the app commit ' + commit + ' is not on ' + mainRef;
  const pkg = git('show', commit + ':package.json');
  let v = null;
  try { v = JSON.parse(pkg.stdout).version; } catch { /* v stays null */ }
  if (pkg.status !== 0 || v !== version) return 'the app commit ' + commit + ' is version ' + JSON.stringify(v) + ', not ' + version;
  return null;
}

/* deps is for the tests only: the ref that stands for main (and no fetch), the signer, and the app-file floor. The
 * command line cannot set any of them. */
function main(argv, deps = {}) {
  const { mainRef = 'origin/main', fetch = true, signer = realSigner, minAppFiles = MIN_APP_FILES, log = console.log, err = console.error } = deps;
  const usage = () => { err('usage: node tools/win-manifest-sign.js <version> <manifest sha256> <zip sha256> [--out <folder>]'); return 2; };
  const args = argv.slice();
  let outDir = null;
  const outAt = args.indexOf('--out');
  if (outAt >= 0) { outDir = args[outAt + 1]; if (!outDir || outDir.startsWith('--')) return usage(); args.splice(outAt, 2); }
  const [version, wantManifest, wantZip] = args;
  if (args.length !== 3 || !/^\d+\.\d+\.\d+$/.test(version) || !isHex64(wantManifest) || !isHex64(wantZip)) return usage();

  const work = outDir ? path.resolve(outDir) : fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-winsign-' + version + '-'));
  fs.mkdirSync(work, { recursive: true });
  const mName = 'kosmos-' + version + '-win-x64.manifest.json', zName = 'kosmos-' + version + '-win-x64.zip';
  const mFile = path.join(work, mName), zFile = path.join(work, zName), sigFile = mFile + '.sig';
  const refuse = (why) => { err('REFUSED, nothing signed: ' + why); return 3; };
  if (fs.existsSync(sigFile)) return refuse('a signature is already at ' + sigFile + ' (move it away to sign again)');
  if (!fetchTo(mName, mFile)) return refuse('could not fetch ' + mName);
  if (!fetchTo(zName, zFile)) return refuse('could not fetch ' + zName);
  const manifestBytes = fs.readFileSync(mFile), zipBytes = fs.readFileSync(zFile);

  const scratch = fs.mkdtempSync(path.join(work, '.winsign-scratch-'));   // a new folder of ours: nothing of the caller's is removed
  try {
    let commit = '';
    try { commit = (JSON.parse(manifestBytes.toString('utf8')).app || {}).commit || ''; } catch { /* refused just below */ }
    if (!/^[0-9a-f]{40}$/.test(commit)) return refuse('the manifest names no app commit');
    const notMain = commitRefusal(commit, version, { mainRef, fetch });
    if (notMain) return refuse(notMain);
    const zipDir = path.join(scratch, 'zip'), treeDir = path.join(scratch, 'commit');
    fs.mkdirSync(treeDir);
    try { win32zip.extractZip(zipBytes, zipDir, ZIP_LIMITS); } catch (e) { return refuse('the installer\'s zip reader refuses the zip: ' + e.message); }
    const ar = spawnSync('sh', ['-c', 'git -C "$1" archive --format=tar "$2" | tar -x -C "$3"', 'sh', ROOT, commit, treeDir], { stdio: 'ignore' });
    if (ar.status !== 0 || !fs.readdirSync(treeDir).length) return refuse('could not read the app commit ' + commit + ' from this checkout');

    const { problems, facts } = inspect({ version, wantManifest, wantZip, manifestBytes, zipBytes, zipDir, treeDir, minAppFiles });
    if (problems.length) {
      for (const p of problems.slice(0, 20)) err('  ' + p);
      return refuse(problems.length + ' problem(s) with the staged files');
    }
    if (signer('needs-sig', mFile) !== 0) return refuse('this release does not check signatures, so a signature would mean nothing');

    const key = keyPath();
    if (!key) return refuse('no manifest key (secrets-map.sh path kosmos-manifest-signing)');
    if (signer('check', key) !== 0) return refuse('the key does not load or is not one the app pins');
    const draft = path.join(scratch, 'draft.sig');
    if (signer('sign', key, mFile, draft) !== 0) return refuse('signing failed');
    if (sha(fs.readFileSync(mFile)) !== wantManifest) return refuse('the manifest on disk changed while it was being signed');
    if (signer('verify', mFile, draft) !== 0) return refuse('the new signature does not verify');
    const tampered = path.join(scratch, 'tampered.json');
    fs.writeFileSync(tampered, Buffer.concat([manifestBytes, Buffer.from(' ')]));
    if (signer('verify', tampered, draft) === 0) return refuse('the control failed: a changed manifest still verifies');
    fs.copyFileSync(draft, sigFile, fs.constants.COPYFILE_EXCL);

    const sigSha = sha(fs.readFileSync(sigFile));
    log('SIGNED ' + sigFile);
    log('sig sha256 ' + sigSha);
    log('sig line   ' + fs.readFileSync(sigFile, 'utf8').trim());
    log('record: signed win x64 ' + version + ' manifest sha256 ' + wantManifest + ' -> sig sha256 ' + sigSha +
      ' (app ' + facts.commit.slice(0, 12) + ' clean and on ' + mainRef + '; zip ' + wantZip.slice(0, 8) + ' ' + facts.inZip + '/' + facts.files +
      ' listed files, 0 extra; ' + facts.sameAsCommit + ' app files = the commit, index.html = the commit\'s with the version stamped; ' +
      facts.built.length + ' build products checked against the manifest only; connector ' + String(facts.connector || '').slice(0, 12) +
      '; changed-manifest control refused; not checked: that every file of the commit is in the package, and nothing was run on Windows)');
    return 0;
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}

if (require.main === module) process.exit(main(process.argv.slice(2)));
module.exports = { inspect, isStampOf, commitRefusal, BUILT, MIN_APP_FILES, main };
