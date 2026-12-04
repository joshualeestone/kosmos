'use strict';
/* kosmos#3725: sign a staged Windows release's manifest, as one command any agent on the release Mac can run.
 *
 *   node tools/win-manifest-sign.js <version> <manifest sha256> <zip sha256> [--out <folder>]
 *
 * The Windows PC builds and stages a release but does not hold the manifest key (the machine that builds must not be
 * able to sign what it built). Whoever asks for the signature sends the version and the two sha256 they read from
 * the staged files. This command fetches those two files itself and signs ONLY when everything below holds; any
 * refusal exits non-zero before the key is read, and nothing is written but the downloads.
 *
 *   1. the fetched manifest and zip have exactly the two sha256 given, and the manifest names that version and zip;
 *   2. the manifest says the app was built from a clean commit;
 *   3. every file the manifest lists is in the zip with the listed sha256, and the zip holds no other file;
 *   4. every app file that exists at that commit is byte-identical to the commit's, except app/web/index.html, which
 *      may differ in one line that carries the version; a listed file with no file at the commit must be one of the
 *      known build products (BUILT below), so a file slipped into the package is a refusal, not a line in a list;
 *   5. the key loads and is one the app pins, the signature verifies, and the same manifest with one space added
 *      does NOT verify (the control: a verify that accepts anything would pass 5 without it).
 *
 * It prints the .sig path, its sha256 and its one line, and one record line for the signing log.
 *
 * NOT checked, say so when you pass the signature on: the build products themselves (the .exe files, the bundled
 * runtime) against anything but the manifest, and nothing is run on Windows.
 *
 * KOSMOS_WIN_SIGN_SRC  a folder holding the two files, read in place of the download (tests, or a fetch by hand).
 * KOSMOS_WIN_SIGN_KEY  the private key's path; else `secrets-map.sh path kosmos-manifest-signing`. Never printed.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const SIGNER = path.join(__dirname, 'lib', 'manifest-sign.js');
const BASES = ['https://dl.chaoskosmos.com', 'https://installkosmos.com/dist'];
const STAMPED = 'app/web/index.html';
// A listed file with no file at the app commit must match one of these: what the Windows build itself makes.
const BUILT = [
  /^Kosmos\.exe$/, /^manifest\.json$/, /^open-board\.js$/, /^! READ ME FIRST - Windows will warn you\.txt$/,
  /^bin\/kosmos(\.exe|\.ps1|-cli\.js)?$/, /^app\/release-notes\.json$/, /^runtime\/[^/]+$/, /^app\/bin\/kosmos-tunnel\.exe$/,
];

const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const isHex64 = (s) => typeof s === 'string' && /^[0-9a-f]{64}$/.test(s);
const lines = (buf) => buf.toString('utf8').replace(/\r/g, '').split('\n');

function walk(dir, base = dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, base, out); else out.push(path.relative(base, p).split(path.sep).join('/'));
  }
  return out;
}

/* The checks 1 to 4 above, with no network, no key and no writes. Returns { problems: [...], facts: {...} };
 * an empty problems list is the only state in which the caller may sign. */
function inspect({ version, wantManifest, wantZip, manifestBytes, zipBytes, zipDir, treeDir }) {
  const problems = [];
  const facts = { files: 0, inZip: 0, sameAsCommit: 0, built: [], stamped: false };
  if (sha(manifestBytes) !== wantManifest) problems.push('the fetched manifest is not the one named: its sha256 is ' + sha(manifestBytes));
  if (sha(zipBytes) !== wantZip) problems.push('the fetched zip is not the one named: its sha256 is ' + sha(zipBytes));
  let m;
  try { m = JSON.parse(manifestBytes.toString('utf8')); } catch { problems.push('the manifest is not JSON'); return { problems, facts }; }
  if (m.version !== version) problems.push('the manifest is for version ' + JSON.stringify(m.version) + ', not ' + version);
  if (m.sha256 !== wantZip) problems.push('the manifest names another zip: ' + JSON.stringify(m.sha256));
  const commit = m.app && m.app.commit;
  if (!/^[0-9a-f]{40}$/.test(commit || '')) problems.push('the manifest names no app commit');
  if (!m.app || m.app.dirty !== false) problems.push('the manifest does not say the app was built from a clean commit');
  facts.commit = commit; facts.connector = m.connector && m.connector.commit;
  if (!Array.isArray(m.files) || !m.files.length) { problems.push('the manifest lists no files'); return { problems, facts }; }
  facts.files = m.files.length;
  const listed = new Set();
  for (const f of m.files) {
    if (!f || typeof f.path !== 'string' || !isHex64(f.sha256) || f.path.split('/').includes('..') || path.isAbsolute(f.path)) {
      problems.push('a manifest entry is malformed: ' + JSON.stringify(f).slice(0, 120)); continue;
    }
    listed.add(f.path);
    const zp = path.join(zipDir, f.path);
    let zb = null;
    try { if (fs.lstatSync(zp).isFile()) zb = fs.readFileSync(zp); } catch { /* absent */ }
    if (!zb || sha(zb) !== f.sha256) { problems.push('not in the zip with the listed sha256: ' + f.path); continue; }
    facts.inZip++;
    const rel = f.path.startsWith('app/') ? f.path.slice(4) : null;
    let tb = null;
    if (rel && treeDir) { try { if (fs.lstatSync(path.join(treeDir, rel)).isFile()) tb = fs.readFileSync(path.join(treeDir, rel)); } catch { /* absent */ } }
    if (tb) {
      if (sha(tb) === f.sha256) { facts.sameAsCommit++; continue; }
      if (f.path === STAMPED) {
        const a = lines(zb), b = lines(tb);
        const diff = a.length === b.length ? a.filter((l, i) => l !== b[i]) : null;
        if (diff && diff.length === 1 && diff[0].includes(version)) { facts.stamped = true; continue; }
      }
      problems.push('differs from the app commit: ' + f.path);
    } else if (BUILT.some((re) => re.test(f.path))) {
      facts.built.push(f.path);
    } else {
      problems.push('not a file at the app commit and not a known build product: ' + f.path);
    }
  }
  for (const p of walk(zipDir)) if (!listed.has(p)) problems.push('in the zip but not in the manifest: ' + p);
  return { problems, facts };
}

function fetchTo(name, dest) {
  const src = process.env.KOSMOS_WIN_SIGN_SRC;
  if (src) { fs.copyFileSync(path.join(src, name), dest); return true; }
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

const signer = (...args) => spawnSync(process.execPath, [SIGNER, ...args], { encoding: 'utf8' });

function main(argv) {
  const outAt = argv.indexOf('--out');
  const outDir = outAt >= 0 ? argv[outAt + 1] : null;
  const [version, wantManifest, wantZip] = outAt >= 0 ? argv.filter((_, i) => i !== outAt && i !== outAt + 1) : argv;
  if (!/^\d+\.\d+\.\d+$/.test(version || '') || !isHex64(wantManifest) || !isHex64(wantZip) || (outAt >= 0 && !outDir)) {
    console.error('usage: node tools/win-manifest-sign.js <version> <manifest sha256> <zip sha256> [--out <folder>]');
    return 2;
  }
  const work = outDir || fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-winsign-' + version + '-'));
  fs.mkdirSync(work, { recursive: true });
  const mName = 'kosmos-' + version + '-win-x64.manifest.json', zName = 'kosmos-' + version + '-win-x64.zip';
  const mFile = path.join(work, mName), zFile = path.join(work, zName), sigFile = mFile + '.sig';
  const refuse = (why) => { console.error('REFUSED, nothing signed: ' + why); return 3; };
  if (fs.existsSync(sigFile)) return refuse('a signature is already at ' + sigFile + ' (move it away to sign again)');
  if (!fetchTo(mName, mFile)) return refuse('could not fetch ' + mName);
  if (!fetchTo(zName, zFile)) return refuse('could not fetch ' + zName);
  const manifestBytes = fs.readFileSync(mFile), zipBytes = fs.readFileSync(zFile);

  const zipDir = path.join(work, 'zip'), treeDir = path.join(work, 'commit');
  for (const d of [zipDir, treeDir]) { fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d); }
  if (spawnSync('unzip', ['-q', zFile, '-d', zipDir], { stdio: 'ignore' }).status !== 0) return refuse('the zip does not unpack');
  let commit = '';
  try { commit = (JSON.parse(manifestBytes.toString('utf8')).app || {}).commit || ''; } catch { /* inspect reports it */ }
  if (/^[0-9a-f]{40}$/.test(commit)) {
    if (spawnSync('git', ['-C', ROOT, 'cat-file', '-e', commit + '^{commit}'], { stdio: 'ignore' }).status !== 0) {
      spawnSync('git', ['-C', ROOT, 'fetch', '-q', 'origin'], { stdio: 'ignore' });
    }
    const ar = spawnSync('sh', ['-c', 'git -C "$1" archive --format=tar "$2" | tar -x -C "$3"', 'sh', ROOT, commit, treeDir], { stdio: 'ignore' });
    if (ar.status !== 0 || !fs.readdirSync(treeDir).length) return refuse('could not read the app commit ' + commit + ' from this checkout');
  }

  const { problems, facts } = inspect({ version, wantManifest, wantZip, manifestBytes, zipBytes, zipDir, treeDir });
  if (problems.length) {
    for (const p of problems.slice(0, 20)) console.error('  ' + p);
    return refuse(problems.length + ' problem(s) with the staged files');
  }

  const key = keyPath();
  if (!key) return refuse('no manifest key (secrets-map.sh path kosmos-manifest-signing)');
  if (signer('check', key).status !== 0) return refuse('the key does not load or is not one the app pins');
  if (signer('needs-sig', mFile).status !== 0) return refuse('this release does not check signatures, so a signature would mean nothing');
  if (signer('sign', key, mFile, sigFile).status !== 0) { fs.rmSync(sigFile, { force: true }); return refuse('signing failed'); }
  const undo = (why) => { fs.rmSync(sigFile, { force: true }); return refuse(why); };
  if (signer('verify', mFile, sigFile).status !== 0) return undo('the new signature does not verify');
  const tampered = path.join(work, 'tampered.json');
  fs.writeFileSync(tampered, Buffer.concat([manifestBytes, Buffer.from(' ')]));
  if (signer('verify', tampered, sigFile).status === 0) return undo('the control failed: a changed manifest still verifies');

  const sigSha = sha(fs.readFileSync(sigFile));
  console.log('SIGNED ' + sigFile);
  console.log('sig sha256 ' + sigSha);
  console.log('sig line   ' + fs.readFileSync(sigFile, 'utf8').trim());
  console.log('record: signed win x64 ' + version + ' manifest sha256 ' + wantManifest + ' -> sig sha256 ' + sigSha +
    ' (app ' + facts.commit.slice(0, 12) + ' clean; zip ' + wantZip.slice(0, 8) + ' ' + facts.inZip + '/' + facts.files + ', 0 extra; ' +
    facts.sameAsCommit + ' app files = the commit' + (facts.stamped ? ', index.html differs by the version line' : '') + '; ' +
    facts.built.length + ' build products not checked beyond the manifest; connector ' + String(facts.connector || '').slice(0, 12) +
    '; changed-manifest control refused)');
  return 0;
}

if (require.main === module) process.exit(main(process.argv.slice(2)));
module.exports = { inspect, BUILT, main };
