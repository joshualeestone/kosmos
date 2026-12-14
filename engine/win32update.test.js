'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * win32-update-stage (updater slice S2): `prepare()` downloads, verifies and stages a Windows
 * build, and never swaps it in.
 *
 * Every case runs in a sandbox: a Kosmos folder (ROOT) with a person's own `Projects` inside it,
 * an anchor folder with its `engine-path` and `node.exe`, and sandboxed store, projects and
 * workers roots. The network is an injected fetch serving zips built in the test, and the
 * staged `node.exe` is a stub, except in the cases that run a real interpreter. Nothing here
 * reaches the release host. Every test carries a timeout, so a reverted guard fails instead of
 * hanging.
 *
 *   node --test engine/win32update.test.js
 *   KOSMOS_WIN_ZIP_SAMPLE=<a real kosmos-win-x64.zip> node --test engine/win32update.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const cp = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// Sandbox every root before requiring anything that reads one.
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-w32stage-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');

const store = require('./store');
const win32anchor = require('./win32anchor');
const win32update = require('./win32update');
const win32zip = require('./win32zip');
const worlds = require('./worlds');
const { buildZip } = require('../test-support/zipfixture');
const { SIGNED_KOSMOS, microsoftRootSkip } = require('../test-support/signedkosmos');
const { TEST_KEYS, STRANGER, signedRelease } = require('../test-support/winreleasemanifest');

test.after(() => fs.rmSync(SANDBOX, { recursive: true, force: true }));

const T = { timeout: 10000 };
const REPO = path.join(__dirname, '..');
const ARCH = 'x64';
const INSTALLED = '0.6.55';
const NEXT = '0.6.60';
const SOURCE_SHA = 'abcdef0123456789abcdef0123456789abcdef01';
const NODE_VERSION = 'v24.19.0';
const BASE = 'https://updates.example.test/dist';
const README = '! READ ME FIRST - Windows will warn you.txt';
const PLENTY_OF_DISK = 64 * 1024 * 1024 * 1024;
const ON_WINDOWS = process.platform === 'win32';

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const zipName = (version) => `kosmos-${version}-win-${ARCH}.zip`;
const under = (child, parent) => {
  const rel = path.relative(path.resolve(parent), path.resolve(child));
  return rel === '' || !(rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel));
};

/* ─── the sandbox ─────────────────────────────────────────────────────────────────────────── */

let caseCount = 0;
/** A Kosmos folder at 0.6.55, its anchor pointing at it, and a person's project inside it. */
function freshCase(o = {}) {
  caseCount += 1;
  const dir = path.join(SANDBOX, 'cases', String(caseCount));
  const root = o.root || path.join(dir, 'Kosmos');
  const env = { AGENT_WORKFORCE_DATA: path.join(dir, 'machine') };
  const anchor = win32anchor.anchorDir(process.platform, os.homedir(), env);
  if (o.layout !== false) {
    fs.mkdirSync(path.join(root, 'runtime'), { recursive: true });
    fs.mkdirSync(path.join(root, 'app', 'engine'), { recursive: true });
    fs.mkdirSync(path.join(root, 'Projects', 'garden'), { recursive: true });
    fs.writeFileSync(path.join(root, 'runtime', 'node.exe'), 'the installed node.exe');
    fs.writeFileSync(path.join(root, 'app', 'server.js'), '// the installed server');
    fs.writeFileSync(path.join(root, 'app', 'package.json'), JSON.stringify({ version: INSTALLED }));
    fs.writeFileSync(path.join(root, 'Projects', 'garden', 'notes.txt'), "a person's own work");
    /* The installed build carries S3's helper (begin() refuses a build too old to have one). */
    fs.writeFileSync(path.join(root, 'app', 'engine', 'win32apply.js'), '// the installed updater');
    fs.writeFileSync(path.join(root, 'app', 'engine', 'win32update.js'), '// the installed updater entry');
  }
  fs.mkdirSync(anchor, { recursive: true });
  fs.writeFileSync(path.join(anchor, win32anchor.NODE_NAME), o.anchoredNode !== undefined ? o.anchoredNode : 'the anchored node.exe of 0.6.55');
  if (o.pointer !== null) fs.writeFileSync(path.join(anchor, win32anchor.POINTER_NAME), o.pointer || path.join(root, 'app', 'engine'));
  return { dir, root, env, anchor, work: path.join(root, '.kosmos-update'), log: [], nodeRuns: [], signatureChecks: [] };
}

/** The files of a Kosmos build, in the shape tools/build-kosmos-windows.sh stages. */
function bundleFiles(o = {}) {
  const version = o.version || NEXT;
  const files = {
    'Kosmos.exe': 'MZ the launcher',
    'open-board.js': '// the browser opener',
    [README]: 'Windows will warn you',
    'manifest.json': JSON.stringify({
      product: 'kosmos', platform: 'win32', arch: ARCH, version, source_sha: SOURCE_SHA, source_dirty: false,
      signed: false, node: { version: NODE_VERSION, download_sha256: '0'.repeat(64) }, agents_supported: true,
      ...(o.manifest || {}),
    }),
    'runtime/node.exe': o.nodeBytes !== undefined ? o.nodeBytes : `the staged node.exe of ${version}`,
    'runtime/LICENSE': 'MIT',
    'app/server.js': '// the new server\n'.repeat(40),
    'app/package.json': JSON.stringify({ name: 'agent-workforce', version: o.pkgVersion || version }),
    'app/web/index.html': '<!doctype html><title>Kosmos</title>\n'.repeat(40),
    'app/engine/kosmos-report-hook.js': '// the report hook',
    'bin/kosmos-cli.js': '// the kosmos command',
    'bin/kosmos.ps1': '# the PowerShell shim',
    'bin/kosmos': '#!/bin/sh',
  };
  for (const name of o.omit || []) delete files[name];
  return Object.assign(files, o.extra || {});
}
function bundleZip(o = {}) {
  const entries = [{ name: 'app/' }, { name: 'app/engine/' }, { name: 'bin/' }, { name: 'runtime/' }];
  Object.entries(bundleFiles(o)).forEach(([name, data], i) => {
    entries.push({ name, data, method: i % 2 ? 0 : 8, ...((o.entryOver && o.entryOver[name]) || {}) });
  });
  return buildZip(entries);
}
/** A Windows pointer in the exact shape publish-kosmos-windows.sh writes. */
function pointerBody(zip, over = {}) {
  const version = over.version || NEXT;
  return { version, sha256: sha256(zip), artifact: `kosmos-win-${ARCH}.zip`, versioned: zipName(version), arch: ARCH, ...over };
}
/** The release host, as an injected fetch. Records every URL asked for. */
function site(zip, o = {}) {
  const pointer = o.pointer || pointerBody(zip);
  const urls = [];
  /* #6466: the release's signed manifest, beside the zip, for what the pointer publishes (its version and sha, the
     zip's files), signed with the suites' key (prepareOpts pins it). `o.release` replaces it; null serves none. */
  /* Built here, before any run, so the suites that record every write a prepare makes see none of these. */
  let release = o.release;
  if (release === undefined) {
    try { release = typeof pointer === 'object' && pointer ? signedRelease(zip, { version: pointer.version, arch: ARCH, over: { sha256: pointer.sha256 } }) : null; } catch { release = null; }
  }
  const signed = () => release;
  const manifestFile = typeof pointer === 'object' && pointer && typeof pointer.versioned === 'string' ? pointer.versioned.replace(/\.zip$/, '.manifest.json') : null;
  const fetch = async (url, init) => {
    urls.push(url);
    const file = decodeURIComponent(new URL(url).pathname.split('/').pop());
    if (manifestFile && (file === manifestFile || file === manifestFile + '.sig') && signed()) {
      return new Response(file === manifestFile ? signed().bytes : signed().sig);
    }
    if (file === 'latest-win.json') return new Response(typeof pointer === 'string' ? pointer : JSON.stringify(pointer));
    if (file === `${pointer.versioned}.sha256`) return new Response(o.sidecar !== undefined ? o.sidecar : `${pointer.sha256}  ${pointer.versioned}\n`);
    if (file === pointer.versioned) {
      return o.zipResponse ? o.zipResponse(zip, init) : new Response(zip, { headers: { 'content-length': String(zip.length) } });
    }
    return new Response('not here', { status: 404 });
  };
  return { fetch, urls, pointer };
}
function prepareOpts(c, s, over) {
  return {
    root: c.root, platform: 'win32', arch: ARCH, base: BASE, channel: 'prod', env: c.env, world: 'default',
    fetch: s ? s.fetch : async () => { throw new Error('this case must not reach the network'); },
    freeBytes: () => PLENTY_OF_DISK,
    runStagedNode: (exe) => { c.nodeRuns.push(exe); return NODE_VERSION + '\n'; },
    /* #1765: the staged Kosmos.exe here is a stub, so Windows' answer for a published build stands in
       for it; engine/win32update.signature-1765.test.js runs the real check. */
    checkSignature: (exe) => { c.signatureChecks.push(exe); return SIGNED_KOSMOS; },
    /* #6466: the suites' release key, which site() signs with. */
    manifestKeys: TEST_KEYS,
    liveExecutionAllowed: () => true,
    /* S3's board-task preconditions: a board its logon task started, registered and switched on. */
    boardTask: TASK_BOARD,
    log: (line) => c.log.push(line),
    ...(over || {}),
  };
}
const TASK_BOARD = Object.freeze({ startedByTask: () => true, status: () => ({ registered: true, enabled: true, running: true }) });
/**
 * Every file and folder under `top` (contents and mtime), except the folders in `skip`. A folder
 * that HOLDS a skipped one (ROOT, which holds WORK) is recorded without its mtime: creating or
 * removing WORK is what changes it. recordWrites catches anything else written there.
 */
function snapshot(top, skip) {
  const seen = {};
  const skipped = skip.map((s) => path.resolve(s));
  const holders = skipped.map((s) => path.dirname(s));
  (function walk(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (skipped.includes(path.resolve(full))) continue;
      const rel = path.relative(top, full);
      if (e.isSymbolicLink()) { seen[rel] = 'link ' + fs.readlinkSync(full); continue; }
      if (e.isDirectory()) {
        seen[rel + path.sep] = holders.includes(path.resolve(full)) ? 'folder holding WORK' : 'folder ' + fs.statSync(full).mtimeMs;
        walk(full);
        continue;
      }
      seen[rel] = sha256(fs.readFileSync(full)) + ' ' + fs.statSync(full).mtimeMs;
    }
  })(top);
  return seen;
}
/**
 * Every path the file system is asked to WRITE while `run` is pending: created, written, moved,
 * linked or removed, temporary files included. Reads are not recorded.
 */
async function recordWrites(run) {
  const written = [];
  const note = (p) => { if (p !== undefined && p !== null && typeof p !== 'number') written.push(path.resolve(String(p))); };
  const spies = {
    openSync: (p, flags) => { if (flags !== undefined && flags !== 'r' && flags !== 'rs' && flags !== 0) note(p); },
    writeFileSync: (p) => note(p),
    appendFileSync: (p) => note(p),
    mkdirSync: (p) => note(p),
    rmSync: (p) => note(p),
    rmdirSync: (p) => note(p),
    unlinkSync: (p) => note(p),
    renameSync: (a, b) => { note(a); note(b); },
    linkSync: (a, b) => note(b),
    symlinkSync: (a, b) => note(b),
    copyFileSync: (a, b) => note(b),
    cpSync: (a, b) => note(b),
    utimesSync: (p) => note(p),
    truncateSync: (p) => note(p),
  };
  const real = {};
  for (const [name, spy] of Object.entries(spies)) {
    real[name] = fs[name];
    fs[name] = function recorded(...args) { spy(...args); return real[name].apply(this, args); };
  }
  try { await run(); } finally { for (const name of Object.keys(spies)) fs[name] = real[name]; }
  return written;
}
function workHolds(c) { return fs.existsSync(c.work) ? fs.readdirSync(c.work).sort() : null; }
async function refusedWith(c, s, pattern, over) {
  const r = await win32update.prepare(prepareOpts(c, s, over));
  assert.equal(r.ok, false, 'expected a refusal, got ' + JSON.stringify(r));
  assert.match(r.because, pattern);
  return r;
}
/** A failure after the lock: the part file and the staged tree are gone, and the reason is recorded. */
function assertCleanedUp(c, pattern) {
  assert.deepEqual(workHolds(c), ['prepare-status.json'], 'only the recorded outcome is left in WORK');
  const status = readJson(path.join(c.work, 'prepare-status.json'));
  assert.equal(status.ok, false);
  assert.match(status.because, pattern);
}

/* ─── the happy path and the path guard ───────────────────────────────────────────────────── */

test('the happy path: downloaded, checked and staged, with the identity the new board will answer with', T, async () => {
  const c = freshCase();
  const zip = bundleZip();
  /* An alias that names some other file, so a read of `artifact` would show up in the URLs. */
  const s = site(zip, { pointer: pointerBody(zip, { artifact: 'kosmos-something-else.zip' }) });
  const before = snapshot(SANDBOX, [c.work]);
  let r;
  const written = await recordWrites(async () => { r = await win32update.prepare(prepareOpts(c, s)); });
  assert.deepEqual(r, {
    ok: true, version: NEXT, sha256: sha256(zip), stagedDir: path.join(c.work, 'staged'),
    runtimeChanged: true, expectedIdentity: `${NEXT}+${SOURCE_SHA.slice(0, 12)}@default`,
  });
  for (const entry of win32update.REQUIRED_ENTRIES) {
    assert.ok(fs.statSync(path.join(r.stagedDir, ...entry.split('/'))).isFile(), `${entry} is staged`);
  }
  assert.equal(fs.readFileSync(path.join(r.stagedDir, 'app', 'server.js'), 'utf8'), '// the new server\n'.repeat(40));
  assert.deepEqual(c.nodeRuns, [path.join(r.stagedDir, 'runtime', 'node.exe')], 'the STAGED interpreter is the one run');
  assert.deepEqual(workHolds(c), ['prepare-status.json', 'staged'], 'the download, the lock and its draft are gone');
  assert.equal(readJson(path.join(c.work, 'prepare-status.json')).expectedIdentity, r.expectedIdentity);
  assert.deepEqual(s.urls, [
    `${BASE}/latest-win.json`,
    `${BASE}/kosmos-${NEXT}-win-${ARCH}.manifest.json?v=${NEXT}`,
    `${BASE}/kosmos-${NEXT}-win-${ARCH}.manifest.json.sig?v=${NEXT}`,
    `${BASE}/${zipName(NEXT)}.sha256`,
    `${BASE}/${zipName(NEXT)}?v=${NEXT}`,
  ], 'the pointer, the signed manifest and its signature (#6466), the sidecar, then the versioned zip with its cache-buster; never the alias');
  /* 🛑 THE PATH GUARD, twice. Every path the file system was asked to write -- temporary files
     included -- is WORK or inside it; and everything outside WORK is byte-for-byte and
     mtime-for-mtime unchanged, folders included. */
  assert.ok(written.length > 10, 'the control: the writes were recorded');
  assert.deepEqual(written.filter((p) => !under(p, c.work)), [], 'written outside WORK');
  assert.ok(written.some((p) => p === path.join(c.work, 'download.part')), 'the control: the temporary download is among the writes');
  assert.deepEqual(snapshot(SANDBOX, [c.work]), before);
});

test('the path guard holds on a failure too: a damaged entry, cleaned up without a write outside WORK', T, async () => {
  const c = freshCase();
  const before = snapshot(SANDBOX, [c.work]);
  const written = await recordWrites(() => refusedWith(c, site(bundleZip({ entryOver: { 'bin/kosmos-cli.js': { crc: 1 } } })), /"bin\/kosmos-cli\.js" is damaged/));
  assertCleanedUp(c, /damaged/);
  assert.ok(written.length > 5);
  assert.deepEqual(written.filter((p) => !under(p, c.work)), []);
  assert.deepEqual(snapshot(SANDBOX, [c.work]), before);
});

test('workGuard: only paths strictly inside WORK', T, () => {
  const work = path.join(SANDBOX, 'guard', 'Kosmos', '.kosmos-update');
  const guard = win32update.workGuard(work);
  assert.equal(guard(path.join(work, 'download.part')), path.join(work, 'download.part'));
  assert.equal(guard(path.join(work, 'staged', 'app', 'x.js')), path.join(work, 'staged', 'app', 'x.js'));
  for (const outside of [work, path.join(work, '..', 'download.part'), path.join(path.dirname(work), 'app'), work + 'x', path.parse(work).root]) {
    assert.throws(() => guard(outside), /which is outside/, outside);
  }
});

test('the staging channel reads the staging pointer, and never falls back to prod', T, async () => {
  const c = freshCase();
  const s = site(bundleZip());
  const r = await win32update.prepare(prepareOpts(c, s, { channel: 'staging' }));
  assert.equal(r.ok, false);
  assert.deepEqual(s.urls, [`${BASE}/latest-win-staging.json`]);
  assert.match(r.because, /answered 404 for the update pointer/);
});

test('runtimeChanged: the same interpreter is unchanged; the same size with other bytes is changed', T, async () => {
  const same = 'the one node.exe, byte for byte';
  const c1 = freshCase({ anchoredNode: same });
  assert.equal((await win32update.prepare(prepareOpts(c1, site(bundleZip({ nodeBytes: same }))))).runtimeChanged, false);
  const c2 = freshCase({ anchoredNode: 'A'.repeat(32) });
  assert.equal((await win32update.prepare(prepareOpts(c2, site(bundleZip({ nodeBytes: 'B'.repeat(32) }))))).runtimeChanged, true, 'equal sizes fall through to the hash');
  const c3 = freshCase();
  fs.rmSync(path.join(c3.anchor, win32anchor.NODE_NAME));
  assert.equal((await win32update.prepare(prepareOpts(c3, site(bundleZip())))).runtimeChanged, true, 'no anchored interpreter at all');
});

test('runtimeChanged starts from the anchor\'s own size rule: whenever the anchor would copy, the update says changed', T, () => {
  const dir = fs.mkdtempSync(path.join(SANDBOX, 'sizes-'));
  const file = (name, bytes) => { const p = path.join(dir, name); fs.writeFileSync(p, bytes); return p; };
  const pairs = [
    [file('a1', 'AAAA'), file('b1', 'AAAA')],
    [file('a2', 'AAAA'), file('b2', 'BBBB')],
    [file('a3', 'AAAA'), file('b3', 'AAAAAA')],
    [file('a4', 'AAAA'), path.join(dir, 'missing')],
  ];
  const expected = [false, false, true, true];
  pairs.forEach(([src, at], i) => assert.equal(win32anchor.interpreterSizeDiffers(src, at), expected[i], `pair ${i}`));
  const source = fs.readFileSync(path.join(__dirname, 'win32update.js'), 'utf8');
  assert.match(source, /function interpreterDiffers\(stagedNode, anchoredNode\) \{\s*if \(win32anchor\.interpreterSizeDiffers\(stagedNode, anchoredNode\)\) return true;/,
    'runtimeChanged must start from the anchor\'s size rule, not a second copy of it');
  const anchorSource = fs.readFileSync(path.join(__dirname, 'win32anchor.js'), 'utf8');
  assert.match(anchorSource, /if \(interpreterSizeDiffers\(srcNode, nodeAt\)\) win32swap\.replaceInterpreter\(srcNode, nodeAt, clock\);/,
    'ensureAnchored must decide with the same exported rule');
});

/* ─── B1 ──────────────────────────────────────────────────────────────────────────────────── */

test('B1: an unreadable pointer, or one for another arch, is refused', T, async () => {
  const zip = bundleZip();
  await refusedWith(freshCase(), site(zip, { pointer: 'not json at all' }), /does not name a Windows build for this computer \(x64\)/);
  const other = site(zip, { pointer: pointerBody(zip, { versioned: `kosmos-${NEXT}-win-arm64.zip` }) });
  await refusedWith(freshCase(), other, /does not name a Windows build/);
  assert.deepEqual(other.urls, [`${BASE}/latest-win.json`], 'nothing past the pointer');
});

test('B1: a version that is not newer than the installed one is refused', T, async () => {
  const zip = bundleZip({ version: INSTALLED });
  const s = site(zip, { pointer: pointerBody(zip, { version: INSTALLED }) });
  await refusedWith(freshCase(), s, /this Kosmos is 0\.6\.55 and the site offers 0\.6\.55, so there is nothing newer/);
  assert.equal(s.urls.length, 1);
});

test('B1: a pointer that moved since the offer the person accepted is refused', T, async () => {
  const s = site(bundleZip());
  await refusedWith(freshCase(), s, /now offers 0\.6\.60, not the 0\.6\.58 that was on offer/, { expectVersion: '0.6.58' });
  assert.equal(s.urls.length, 1);
});

/* ─── B2 ──────────────────────────────────────────────────────────────────────────────────── */

test('B2: a sidecar that disagrees with the pointer is refused before the zip is fetched', T, async () => {
  const c = freshCase();
  const zip = bundleZip();
  const s = site(zip, { sidecar: `${'ab'.repeat(32)}  ${zipName(NEXT)}\n` });
  await refusedWith(c, s, /checksum file and its update pointer disagree/);
  assert.equal(s.urls.some((u) => u.includes('.zip?v=')), false, 'the 37 MB download never started');
  assertCleanedUp(c, /disagree/);
});

test('B2: a download that does not hash to the published sha is refused, and the part file removed', T, async () => {
  const c = freshCase();
  const zip = bundleZip();
  const s = site(zip, { pointer: pointerBody(zip, { sha256: 'cd'.repeat(32) }) });
  await refusedWith(c, s, /does not match the checksum the site published/);
  assert.ok(s.urls.some((u) => u.includes('.zip?v=')), 'the control: the zip really was downloaded');
  assertCleanedUp(c, /does not match/);
});

test('B2: a sidecar that names a different file is refused', T, async () => {
  const zip = bundleZip();
  await refusedWith(freshCase(), site(zip, { sidecar: `${sha256(zip)}  kosmos-0.6.1-win-x64.zip\n` }), /names kosmos-0\.6\.1-win-x64\.zip, not kosmos-0\.6\.60-win-x64\.zip/);
  await refusedWith(freshCase(), site(zip, { sidecar: 'not a checksum' }), /could not be read/);
});

/* ─── #3525: fall back to the generic name when the versioned name 404s ────────────────────── */

/**
 * An edge in the 2026-09-23 misconfiguration: it 404s the VERSIONED name and serves only the
 * GENERIC name (kosmos-win-<arch>.zip[.sha256]). `serveVersionedSidecar` serves a correct versioned
 * sidecar but still 404s the versioned zip, to exercise the other fallback branch. `genericZip` is
 * the bytes it serves for the generic name (the NEXT build by default); `genericSidecar` its
 * checksum text (a correct one for genericZip by default).
 */
/** #6466: the release's signed manifest for `pointer`, served in front of `inner` (a fetch). Its requests are not
    recorded: the suites below are about the zip's names, and the happy path pins the whole order. */
function servingRelease(zip, pointer, inner) {
  const release = signedRelease(zip, { version: pointer.version, arch: ARCH, over: { sha256: pointer.sha256 } });
  const name = pointer.versioned.replace(/\.zip$/, '.manifest.json');
  return async (url, init) => {
    const file = decodeURIComponent(new URL(url).pathname.split('/').pop());
    if (file === name) return new Response(release.bytes);
    if (file === name + '.sig') return new Response(release.sig);
    return inner(url, init);
  };
}
function genericOnlyEdge(zip, o = {}) {
  const pointer = o.pointer || pointerBody(zip);
  const generic = `kosmos-win-${ARCH}.zip`;
  const genericZip = o.genericZip || zip;
  const urls = [];
  const fetch = servingRelease(zip, pointer, async (url) => {
    urls.push(url);
    const file = decodeURIComponent(new URL(url).pathname.split('/').pop());
    if (file === 'latest-win.json') return new Response(JSON.stringify(pointer));
    if (o.serveVersionedSidecar && file === `${pointer.versioned}.sha256`) return new Response(`${pointer.sha256}  ${pointer.versioned}\n`);
    if (file === `${generic}.sha256`) return new Response(o.genericSidecar !== undefined ? o.genericSidecar : `${sha256(genericZip)}  ${generic}\n`);
    if (file === generic) return new Response(genericZip, { headers: { 'content-length': String(genericZip.length) } });
    return new Response('not here', { status: 404 }); // every versioned zip name 404s, as on the /dist edge
  });
  return { fetch, urls, generic };
}

test('#3525: the versioned sidecar 404s, so the download falls back to the generic name and stages it', T, async () => {
  const c = freshCase();
  const zip = bundleZip();
  const s = genericOnlyEdge(zip);
  const before = snapshot(SANDBOX, [c.work]);
  let r;
  const written = await recordWrites(async () => { r = await win32update.prepare(prepareOpts(c, s)); });
  assert.equal(r.ok, true, 'expected a staged build, got ' + JSON.stringify(r));
  assert.equal(r.version, NEXT);
  assert.equal(r.sha256, sha256(zip), 'the generic bytes hashed to the manifest sha and were accepted');
  for (const entry of win32update.REQUIRED_ENTRIES) {
    assert.ok(fs.statSync(path.join(r.stagedDir, ...entry.split('/'))).isFile(), `${entry} is staged`);
  }
  assert.deepEqual(s.urls, [
    `${BASE}/latest-win.json`,
    `${BASE}/${zipName(NEXT)}.sha256`,          // the versioned sidecar, which 404s
    `${BASE}/kosmos-win-${ARCH}.zip.sha256`,    // the generic sidecar the edge serves
    `${BASE}/kosmos-win-${ARCH}.zip?v=${NEXT}`, // the generic zip, with the cache-buster
  ], 'the versioned sidecar 404 triggers the generic fallback; the versioned zip is never tried');
  assert.ok(c.log.some((l) => /falling back to the generic name/.test(l)), 'the fallback was logged');
  /* The path guard still holds on the fallback path. */
  assert.deepEqual(written.filter((p) => !under(p, c.work)), [], 'written outside WORK');
  assert.deepEqual(snapshot(SANDBOX, [c.work]), before);
});

test('#3525: the versioned SIDECAR is served but the versioned ZIP 404s, so it still falls back', T, async () => {
  const c = freshCase();
  const zip = bundleZip();
  const s = genericOnlyEdge(zip, { serveVersionedSidecar: true });
  const r = await win32update.prepare(prepareOpts(c, s));
  assert.equal(r.ok, true, 'expected a staged build, got ' + JSON.stringify(r));
  assert.equal(r.sha256, sha256(zip));
  assert.deepEqual(s.urls, [
    `${BASE}/latest-win.json`,
    `${BASE}/${zipName(NEXT)}.sha256`,          // the versioned sidecar (served, agrees with the pointer)
    `${BASE}/${zipName(NEXT)}?v=${NEXT}`,        // the versioned zip, which 404s
    `${BASE}/kosmos-win-${ARCH}.zip.sha256`,    // the generic fallback begins
    `${BASE}/kosmos-win-${ARCH}.zip?v=${NEXT}`,
  ], 'a 404 on the versioned zip alone still falls back to the generic name');
});

test('#3525: generic bytes that do not hash to the manifest sha are refused (the moving-alias race, caught safe)', T, async () => {
  const c = freshCase();
  const zip = bundleZip();
  /* The generic alias has moved to a DIFFERENT build mid-flight: the sidecar even reports the
     manifest sha (so the cross-check passes), but the bytes are another build. The byte-hash check
     against latest.sha256 is what refuses, preserving the exact-version guarantee. */
  const otherBuild = bundleZip({ manifest: { source_sha: 'f'.repeat(40) } });
  assert.notEqual(sha256(otherBuild), sha256(zip), 'the control: the moved build really is different bytes');
  const s = genericOnlyEdge(zip, { genericZip: otherBuild, genericSidecar: `${sha256(zip)}  kosmos-win-${ARCH}.zip\n` });
  await refusedWith(c, s, /does not match the checksum the site published/);
  assertCleanedUp(c, /does not match/);
});

test('#3525: a TRANSIENT error on the versioned name fails, and never silently falls back to the generic name', T, async () => {
  const c = freshCase();
  const zip = bundleZip();
  const generic = `kosmos-win-${ARCH}.zip`;
  const urls = [];
  /* The versioned sidecar throws (a dropped connection, not an HTTP 404). The generic name IS
     served, but a transient failure must surface, never reroute. */
  const fetch = servingRelease(zip, pointerBody(zip), async (url) => {
    urls.push(url);
    const file = decodeURIComponent(new URL(url).pathname.split('/').pop());
    if (file === 'latest-win.json') return new Response(JSON.stringify(pointerBody(zip)));
    if (file === `${zipName(NEXT)}.sha256`) throw new Error('connection reset by peer');
    if (file === `${generic}.sha256`) return new Response(`${sha256(zip)}  ${generic}\n`);
    if (file === generic) return new Response(zip, { headers: { 'content-length': String(zip.length) } });
    return new Response('not here', { status: 404 });
  });
  await refusedWith(c, { fetch, urls }, /could not reach the release host for the update checksum/);
  assert.equal(urls.some((u) => u.includes(generic)), false, 'the generic name was never fetched on a transient error');
  assertCleanedUp(c, /could not reach/);
});

test('B2: a truncated download is refused, with or without a Content-Length', T, async () => {
  const zip = bundleZip();
  const c1 = freshCase();
  await refusedWith(c1, site(zip, { zipResponse: (z) => new Response(z.subarray(0, z.length - 100), { headers: { 'content-length': String(z.length) } }) }),
    new RegExp(`stopped early: ${zip.length - 100} of ${zip.length} bytes`));
  assertCleanedUp(c1, /stopped early/);
  const c2 = freshCase();
  await refusedWith(c2, site(zip, { zipResponse: (z) => new Response(z.subarray(0, z.length - 100)) }), /does not match the checksum/);
  const c3 = freshCase();
  const broken = (z) => new Response(new ReadableStream({ start(ctl) { ctl.enqueue(z.subarray(0, 1000)); ctl.error(new Error('connection reset')); } }));
  await refusedWith(c3, site(zip, { zipResponse: broken }), /interrupted \(connection reset\)/);
  assertCleanedUp(c3, /interrupted/);
});

test('B2: more bytes than the Content-Length announced is refused, and not called stopping early', T, async () => {
  const c = freshCase();
  const zip = bundleZip();
  const longer = Buffer.concat([zip, Buffer.from('trailing bytes')]);
  const r = await refusedWith(c, site(zip, { zipResponse: () => new Response(longer, { headers: { 'content-length': String(zip.length) } }) }),
    new RegExp(`sent ${longer.length} bytes after announcing ${zip.length}`));
  assert.doesNotMatch(r.because, /stopped early/);
  assertCleanedUp(c, /after announcing/);
});

test('B2: the size cap, announced by Content-Length or discovered while streaming', T, async () => {
  const zip = bundleZip();
  const limits = { maxDownloadBytes: 1000 };
  /* Announced: refused from the header, in the header's own words (it names the size), before
     the body is read -- the streaming cap below would otherwise catch the same download later. */
  const c1 = freshCase();
  await refusedWith(c1, site(zip), new RegExp(`the update is ${zip.length} bytes, larger than the 1000 bytes this updater will download`), { limits });
  assertCleanedUp(c1, /larger than/);
  const chunked = (z) => new Response(new ReadableStream({
    start(ctl) { for (let at = 0; at < z.length; at += 400) ctl.enqueue(z.subarray(at, at + 400)); ctl.close(); },
  }));
  const c2 = freshCase();
  await refusedWith(c2, site(zip, { zipResponse: chunked }), /the update is larger than the 1000 bytes/, { limits });
  assertCleanedUp(c2, /larger than/);
  /* The control: the same chunked stream under the real cap stages fine. */
  assert.equal((await win32update.prepare(prepareOpts(freshCase(), site(zip, { zipResponse: chunked })))).ok, true);
});

test('B2: the time cap ends a download that stops sending, even when the transport ignores the abort', T, async () => {
  const c = freshCase();
  const stalls = (z) => new Response(new ReadableStream({
    start(ctl) { ctl.enqueue(z.subarray(0, 1000)); },
    pull() { return new Promise(() => {}); },
  }));
  const startedAt = Date.now();
  await refusedWith(c, site(bundleZip(), { zipResponse: stalls }), /took longer than/, { limits: { maxDownloadMs: 300 } });
  assert.ok(Date.now() - startedAt < 5000, 'it gave up at the cap rather than waiting on the stream');
  assertCleanedUp(c, /took longer/);
});

test('B2: a release host that answers 404 is refused, and the log names the URL and the status', T, async () => {
  const c = freshCase();
  await refusedWith(c, site(bundleZip(), { zipResponse: () => new Response('gone', { status: 404 }) }), /answered 404 for the update/);
  assert.ok(c.log.includes(`GET failed url=${BASE}/${zipName(NEXT)}?v=${NEXT} status=404`), c.log.join('\n'));
});

test('B2: too little free disk is refused before a byte is written', T, async () => {
  const c = freshCase();
  const zip = bundleZip();
  await refusedWith(c, site(zip), new RegExp(`needs about ${4 * zip.length} bytes free and there is 1000 bytes`), { freeBytes: () => 1000 });
  assertCleanedUp(c, /not enough free disk space/);
});

/* ─── B3 ──────────────────────────────────────────────────────────────────────────────────── */

test('B3: what is unpacked is the bytes that were hashed, not whatever download.part holds afterwards', T, async () => {
  const c = freshCase();
  const zip = bundleZip();
  const swapped = bundleZip({ extra: { 'evil.txt': 'arrived after the hash' } });
  let rewritten = false;
  const r = await win32update.prepare(prepareOpts(c, site(zip), {
    /* "downloaded ..." is logged once the hash is done and before B3 starts: the moment for
       something else to rewrite the file on disk, ahead of any read B3 could make. */
    log: (line) => {
      c.log.push(line);
      if (line.startsWith('downloaded ')) { fs.writeFileSync(path.join(c.work, 'download.part'), swapped); rewritten = true; }
    },
  }));
  assert.equal(rewritten, true, 'the control: the file really was rewritten between the hash and the unpack');
  assert.equal(r.ok, true, r.because);
  assert.equal(fs.existsSync(path.join(r.stagedDir, 'evil.txt')), false);
});

test('B3: too little free disk for the unpacked tree is refused before unpacking', T, async () => {
  const c = freshCase();
  let asked = 0;
  await refusedWith(c, site(bundleZip()), /the update unpacks to \d+ bytes and there is 10 bytes free/, {
    freeBytes: () => { asked += 1; return asked === 1 ? PLENTY_OF_DISK : 10; },
  });
  assertCleanedUp(c, /unpacks to/);
});

test('B3: a stray top-level entry is refused, and nothing is left staged', T, async () => {
  const c = freshCase();
  const before = snapshot(SANDBOX, [c.work]);
  await refusedWith(c, site(bundleZip({ extra: { 'evil.txt': 'not part of a build' } })), /"evil\.txt" is not part of a Kosmos build/);
  assertCleanedUp(c, /not part of a Kosmos build/);
  assert.deepEqual(snapshot(SANDBOX, [c.work]), before);
});

test('B3: a zip-slip inside a correctly signed download writes nothing outside WORK', T, async () => {
  const c = freshCase();
  const before = snapshot(SANDBOX, [c.work]);
  await refusedWith(c, site(bundleZip({ extra: { 'app/../../../escaped.txt': 'out' } })), /climbs out of its folder/);
  assertCleanedUp(c, /climbs out/);
  assert.deepEqual(snapshot(SANDBOX, [c.work]), before, 'nothing escaped');
});

/* ─── B4 ──────────────────────────────────────────────────────────────────────────────────── */

test('B4: a manifest.json for another version, platform or arch is refused', T, async () => {
  const c1 = freshCase();
  await refusedWith(c1, site(bundleZip({ manifest: { version: '0.6.59' } })), /manifest\.json says "0\.6\.59", but the site published it as 0\.6\.60/);
  assertCleanedUp(c1, /manifest\.json says/);
  await refusedWith(freshCase(), site(bundleZip({ manifest: { platform: 'darwin' } })), /manifest\.json is for "darwin", not Windows/);
  await refusedWith(freshCase(), site(bundleZip({ manifest: { arch: 'arm64' } })), /manifest\.json is for "arm64", not this computer \(x64\)/);
  await refusedWith(freshCase(), site(bundleZip({ omit: ['manifest.json'] })), /no readable manifest\.json/);
});

test('B4: an app whose package.json disagrees with the manifest is refused', T, async () => {
  const c = freshCase();
  await refusedWith(c, site(bundleZip({ pkgVersion: '0.6.59' })), /app says it is "0\.6\.59", but the site published it as 0\.6\.60/);
  assertCleanedUp(c, /app says/);
});

test('B4: a build missing a required entry is refused', T, async () => {
  const c = freshCase();
  await refusedWith(c, site(bundleZip({ omit: ['bin/kosmos.ps1'] })), /the update is missing bin\\kosmos\.ps1/);
  assertCleanedUp(c, /missing/);
  await refusedWith(freshCase(), site(bundleZip({ omit: ['runtime/node.exe'] })), /missing runtime\\node\.exe/);
});

test('B4: a staged node.exe that does not run, times out, or reports the wrong version is refused', T, async () => {
  const c1 = freshCase();
  await refusedWith(c1, site(bundleZip()), /did not run \(spawn UNKNOWN\)/, { runStagedNode: () => { throw new Error('spawn UNKNOWN'); } });
  assertCleanedUp(c1, /did not run/);
  const timeout = () => { throw Object.assign(new Error('spawnSync node.exe ETIMEDOUT'), { code: 'ETIMEDOUT' }); };
  await refusedWith(freshCase(), site(bundleZip()), /did not answer within 20 seconds/, { runStagedNode: timeout });
  await refusedWith(freshCase(), site(bundleZip()), /is v22\.1\.0, but its manifest\.json names v24\.19\.0/, { runStagedNode: () => 'v22.1.0' });
  await refusedWith(freshCase(), site(bundleZip()), /did not report a version \(it printed "hello"\)/, { runStagedNode: () => 'hello' });
});

test('B4: the staged interpreter runs from its own folder, with a timeout, no window, and none of the board\'s environment', T, () => {
  const saved = { NODE_OPTIONS: process.env.NODE_OPTIONS, KOSMOS_PROBE_SECRET: process.env.KOSMOS_PROBE_SECRET };
  process.env.NODE_OPTIONS = '--require ./this-file-does-not-exist.js';
  process.env.KOSMOS_PROBE_SECRET = 'a credential the board happens to hold';
  try {
    const nodeExe = path.join(SANDBOX, 'staged-runtime', 'node.exe');
    const launch = win32update.stagedNodeLaunch(nodeExe, 1234);
    assert.equal(launch.file, nodeExe);
    assert.deepEqual(launch.args, ['-p', 'process.version']);
    assert.equal(launch.options.cwd, path.dirname(nodeExe));
    assert.equal(launch.options.timeout, 1234);
    assert.equal(launch.options.windowsHide, true);
    assert.deepEqual(Object.keys(launch.options.env).filter((k) => !win32update.STAGED_NODE_ENV_KEYS.includes(k)), []);
    assert.equal('NODE_OPTIONS' in launch.options.env, false);
    assert.equal('KOSMOS_PROBE_SECRET' in launch.options.env, false);
    /* And for real: with that NODE_OPTIONS in this process, a leaked environment would stop the
       child from starting at all. */
    assert.equal(win32update.runStagedNode(process.execPath, 20000), process.version);
  } finally {
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
});

/* ─── B0 ──────────────────────────────────────────────────────────────────────────────────── */

async function refusedBeforeStarting(c, pattern, over) {
  let fetched = 0;
  const r = await win32update.prepare(prepareOpts(c, { fetch: async () => { fetched += 1; throw new Error('reached the network'); } }, over));
  assert.equal(r.ok, false);
  assert.match(r.because, pattern);
  assert.equal(fetched, 0, 'a B0 refusal never reaches the network');
  return r;
}

test('B0: only Windows, and only a Windows bundle', T, async () => {
  const c = freshCase();
  await refusedBeforeStarting(c, /this is not Windows/, { platform: 'darwin' });
  await refusedBeforeStarting(freshCase({ layout: false }), /is not a Kosmos for Windows folder/);
  assert.equal(fs.existsSync(c.work), false);
});

test('B0: the anchor must point at this folder', T, async () => {
  await refusedBeforeStarting(freshCase({ pointer: null }), /no record of which folder it starts from/);
  const elsewhere = path.join(SANDBOX, 'elsewhere', 'app', 'engine');
  const c = freshCase({ pointer: elsewhere });
  await refusedBeforeStarting(c, new RegExp(`starts from ${elsewhere.replace(/\\/g, '\\\\')}, not from`));
  assert.equal(fs.existsSync(c.work), false);
});

test('B0: never the top of a drive', T, async () => {
  const c = freshCase();
  await refusedBeforeStarting(c, /is the top of a drive/, { root: path.parse(c.root).root });
});

test('B0: never inside the data, projects, workers or anchor folders', T, async () => {
  await refusedBeforeStarting(freshCase({ root: path.join(store.ROOT, 'Kosmos') }), /inside the Kosmos data folder/);
  await refusedBeforeStarting(freshCase({ root: path.join(process.env.AGENT_WORKFORCE_PROJECTS, 'Kosmos') }), /inside the projects folder/);
  await refusedBeforeStarting(freshCase({ root: path.join(process.env.AGENT_WORKFORCE_WORKERS, 'Kosmos') }), /inside the agents' folders/);
  const c = freshCase();
  await refusedBeforeStarting(c, /inside the folder Kosmos starts from at logon/, { root: path.join(c.anchor, 'Kosmos') });
});

test('B0: a protected folder inside one of the entries an update replaces is refused; Projects beside them is fine', T, async () => {
  const saved = process.env.AGENT_WORKFORCE_PROJECTS;
  const c = freshCase();
  try {
    process.env.AGENT_WORKFORCE_PROJECTS = path.join(c.root, 'app', 'Projects');
    await refusedBeforeStarting(c, /the projects folder .* is inside .*app, which an update replaces/);
    /* The control: the README's own layout, Projects inside the Kosmos folder beside app. */
    process.env.AGENT_WORKFORCE_PROJECTS = path.join(c.root, 'Projects');
    assert.equal((await win32update.prepare(prepareOpts(c, site(bundleZip())))).ok, true);
  } finally {
    process.env.AGENT_WORKFORCE_PROJECTS = saved;
  }
});

test('B0: a junction cannot hide a protected folder inside an entry, or ROOT inside a protected folder',
  { ...T, skip: !ON_WINDOWS && 'junctions are a Windows feature' }, async () => {
    const saved = process.env.AGENT_WORKFORCE_PROJECTS;
    try {
      /* J leads to ROOT\app, so J\Projects is really ROOT\app\Projects, which the swap would move. */
      const c1 = freshCase();
      const toApp = path.join(c1.dir, 'J');
      fs.symlinkSync(path.join(c1.root, 'app'), toApp, 'junction');
      fs.mkdirSync(path.join(c1.root, 'app', 'Projects'));
      process.env.AGENT_WORKFORCE_PROJECTS = path.join(toApp, 'Projects');
      await refusedBeforeStarting(c1, /the projects folder .* is inside .*app, which an update replaces/);
      /* The same through a junction to a projects folder that does not exist yet. */
      process.env.AGENT_WORKFORCE_PROJECTS = path.join(toApp, 'NotYet', 'Projects');
      await refusedBeforeStarting(c1, /is inside .*app, which an update replaces/);
      /* J leads to the folder holding ROOT, so the projects folder really contains ROOT. */
      const c2 = freshCase();
      const toCase = path.join(SANDBOX, 'J2-' + caseCount);
      fs.symlinkSync(c2.dir, toCase, 'junction');
      process.env.AGENT_WORKFORCE_PROJECTS = toCase;
      await refusedBeforeStarting(c2, /is inside the projects folder/);
      /* The control: the same projects folder, reached without a junction, beside ROOT, is fine. */
      process.env.AGENT_WORKFORCE_PROJECTS = path.join(c2.root, 'Projects');
      assert.equal((await win32update.prepare(prepareOpts(c2, site(bundleZip())))).ok, true);
    } finally {
      process.env.AGENT_WORKFORCE_PROJECTS = saved;
    }
  });

test('B0: a WORK folder that is a link or a file is refused, and nothing is written through it', T, async () => {
  const c1 = freshCase();
  const outside = path.join(c1.dir, 'outside');
  fs.mkdirSync(outside);
  fs.symlinkSync(outside, c1.work, ON_WINDOWS ? 'junction' : 'dir');
  await refusedBeforeStarting(c1, /is a link to somewhere else/);
  assert.deepEqual(fs.readdirSync(outside), []);
  const c2 = freshCase();
  fs.writeFileSync(c2.work, 'a file where the folder goes');
  await refusedBeforeStarting(c2, /is a file, not a folder/);
});

test('B0: a second prepare while one is in flight is refused', T, async () => {
  const c = freshCase();
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const held = (z) => new Response(new ReadableStream({ async pull(ctl) { await gate; ctl.enqueue(z); ctl.close(); } }),
    { headers: { 'content-length': String(z.length) } });
  const s = site(bundleZip(), { zipResponse: held });
  const first = win32update.prepare(prepareOpts(c, s));
  try {
    /* Bounded, so a first prepare that fails before its download cannot leave this polling
       forever after the test's own timeout (which would keep the whole file from exiting). */
    const giveUpAt = Date.now() + 5000;
    while (!s.urls.some((u) => u.includes('.zip?v='))) {
      if (Date.now() > giveUpAt) assert.fail('the first prepare never reached its download: ' + JSON.stringify(await Promise.race([first, 'still pending'])));
      await new Promise((r) => setTimeout(r, 5));
    }
    await refusedBeforeStarting(freshCase(), /an update is already being prepared/);
  } finally {
    release();
  }
  assert.equal((await first).ok, true, 'the first one finishes');
  assert.equal((await win32update.prepare(prepareOpts(freshCase(), site(bundleZip())))).ok, true, 'and the flag is released after it');
});

test('B0: leftovers of an earlier attempt are cleared before a new one', T, async () => {
  const c = freshCase();
  fs.mkdirSync(path.join(c.work, 'staged', 'app'), { recursive: true });
  fs.writeFileSync(path.join(c.work, 'staged', 'app', 'old.js'), 'from last time');
  fs.writeFileSync(path.join(c.work, 'download.part'), 'half of last time');
  const r = await win32update.prepare(prepareOpts(c, site(bundleZip())));
  assert.equal(r.ok, true);
  assert.equal(fs.existsSync(path.join(r.stagedDir, 'app', 'old.js')), false);
});

/* ─── the lock ────────────────────────────────────────────────────────────────────────────── */

function lockDir() { const d = fs.mkdtempSync(path.join(SANDBOX, 'lock-')); return { d, lock: path.join(d, 'prepare.lock') }; }
const deadPid = () => cp.spawnSync(process.execPath, ['-e', '']).pid;

const hoursAgo = (hours) => Date.now() - hours * 60 * 60 * 1000;
function seedLock(c, body) {
  fs.mkdirSync(c.work, { recursive: true });
  fs.writeFileSync(path.join(c.work, 'prepare.lock'), JSON.stringify(body));
}

test('the lock: a running owner holds it whatever its age; a gone owner does not, whatever its age', T, async () => {
  const c1 = freshCase();
  seedLock(c1, { pid: process.pid, at: Date.now() });
  await refusedWith(c1, null, new RegExp(`another update is already being prepared \\(process ${process.pid}\\)`));
  assert.deepEqual(workHolds(c1), ['prepare.lock'], "another prepare's lock is not ours to clear, and no status is written over its work");

  /* Three hours old, far past STALE_LOCK_MS, and its owner still runs: still held. */
  const c2 = freshCase();
  seedLock(c2, { pid: process.pid, at: hoursAgo(3) });
  await refusedWith(c2, null, new RegExp(`another update is already being prepared \\(process ${process.pid}\\)`));
  assert.deepEqual(workHolds(c2), ['prepare.lock'], 'a running owner\'s lock is never moved or removed');

  for (const at of [Date.now(), hoursAgo(3)]) {
    const c = freshCase();
    seedLock(c, { pid: deadPid(), at });
    assert.equal((await win32update.prepare(prepareOpts(c, site(bundleZip())))).ok, true);
    assert.ok(c.log.some((l) => /cleared a stale prepare lock \(process \d+, no longer running\)/.test(l)), c.log.join('\n'));
  }
});

test('the lock: an owner that cannot be verified falls to the age rule', T, () => {
  const win32orphan = require('./win32orphan');
  const realState = win32orphan.pidState;
  win32orphan.pidState = () => 'unknown';
  try {
    const { lock } = lockDir();
    fs.writeFileSync(lock, JSON.stringify({ pid: 4242, at: Date.now() }));
    assert.throws(() => win32update.takeLock(lock, () => {}), /already being prepared \(process 4242\)/, 'recent: held');
    fs.writeFileSync(lock, JSON.stringify({ pid: 4242, at: hoursAgo(3) }));
    const log = [];
    const text = win32update.takeLock(lock, (l) => log.push(l));
    assert.equal(fs.readFileSync(lock, 'utf8'), text, 'old: cleared and taken');
    assert.ok(log.some((l) => /cleared a stale prepare lock \(process 4242, old, and its owner cannot be checked\)/.test(l)), log.join('\n'));
  } finally {
    win32orphan.pidState = realState;
  }
  /* No pid at all is the same case, judged by its `at`. */
  const { lock } = lockDir();
  fs.writeFileSync(lock, JSON.stringify({ at: Date.now() }));
  assert.throws(() => win32update.takeLock(lock, () => {}), /already being prepared \(its lock is recent, and its owner cannot be checked\)/);
  fs.writeFileSync(lock, JSON.stringify({ at: hoursAgo(3) }));
  assert.doesNotThrow(() => win32update.takeLock(lock, () => {}));
});

test('the lock: pidState keeps the doubt that pidAlive resolves toward alive', T, () => {
  const win32orphan = require('./win32orphan');
  const throwing = (code) => () => { throw Object.assign(new Error(code), { code }); };
  assert.equal(win32orphan.pidState(1, throwing('ESRCH')), 'gone');
  assert.equal(win32orphan.pidState(1, throwing('EPERM')), 'alive');
  assert.equal(win32orphan.pidState(1, throwing('EWHATEVER')), 'unknown');
  assert.equal(win32orphan.pidState(1, () => true), 'alive');
  assert.equal(win32orphan.pidAlive(1, throwing('EWHATEVER')), true, 'pidAlive is unchanged');
  assert.equal(win32orphan.pidAlive(1, throwing('ESRCH')), false);
});

test('the lock: a drive without hard links is refused in words, and only the error code is logged', T, async () => {
  const c = freshCase();
  const realLink = fs.linkSync;
  fs.linkSync = (from, to) => {
    throw Object.assign(new Error(`EPERM: operation not permitted, link '${from}' -> '${to}'`), { code: 'EPERM' });
  };
  let r;
  try { r = await win32update.prepare(prepareOpts(c, site(bundleZip()))); } finally { fs.linkSync = realLink; }
  assert.equal(r.ok, false);
  assert.match(r.because, /^Kosmos could not take its update lock: this drive can't make the hard links the updater needs \(common on FAT32 or exFAT drives\), so update by hand, or keep Kosmos on an NTFS drive$/);
  assert.doesNotMatch(r.because, /EPERM|draft|prepare\.lock|kosmos-update/, 'no raw error and no internal path');
  assert.ok(c.log.includes('could not take the prepare lock: link failed with code=EPERM'), c.log.join('\n'));
  assert.equal(c.log.some((l) => l.includes('.draft')), false, 'the log names the code, not the paths');
  assert.deepEqual(workHolds(c), [], 'nothing left behind: no draft, no lock, and no status over work it never held');
});

test('the lock: once held, the leftovers of attempts that died mid-lock are swept', T, async () => {
  const c = freshCase();
  fs.mkdirSync(c.work);
  const strays = [
    'prepare.lock.123-1700000000000-abcd1234.draft',
    'prepare.lock.0123456789abcdef.clearing',
    'prepare.lock.456-1700000000000-ef567890.cleared',
  ];
  for (const name of strays) fs.writeFileSync(path.join(c.work, name), JSON.stringify({ pid: deadPid(), at: Date.now() }));
  assert.equal((await win32update.prepare(prepareOpts(c, site(bundleZip())))).ok, true);
  assert.deepEqual(workHolds(c), ['prepare-status.json', 'staged'], 'only the outcome and the staged build remain');
});

test('the lock: a clear claim left by a clearer that died is stepped past, never deleted by a clearer', T, () => {
  const { lock } = lockDir();
  const stale = JSON.stringify({ pid: deadPid(), at: Date.now() });
  fs.writeFileSync(lock, stale);
  const deadClaim = `${lock}.${sha256(stale).slice(0, 16)}.clearing`;
  fs.writeFileSync(deadClaim, JSON.stringify({ pid: deadPid(), at: Date.now() }));
  const text = win32update.takeLock(lock, () => {});
  assert.equal(fs.readFileSync(lock, 'utf8'), text);
  assert.ok(fs.existsSync(deadClaim), "the dead claim is left for the holder's sweep");
});

test('the lock: a third prepare arriving while a stale lock is being removed cannot become a second holder', T, () => {
  const { d, lock } = lockDir();
  fs.writeFileSync(lock, JSON.stringify({ pid: deadPid(), at: Date.now() }));
  let third = null;
  const mine = win32update.takeLock(lock, () => {}, {
    /* After this prepare has read the stale lock again and before it removes it: the moment a
       clearer without the claim would remove whatever lock had just replaced the stale one. */
    beforeRemove: () => {
      try { win32update.takeLock(lock, () => {}); third = 'took the lock'; } catch (e) { third = e.message; }
    },
  });
  assert.match(third, /already being prepared \(process \d+ is clearing an old lock\)/);
  assert.equal(fs.readFileSync(lock, 'utf8'), mine, 'exactly one holder');
  assert.deepEqual(fs.readdirSync(d), ['prepare.lock']);
});

test('the lock: an empty lock that was only just written is held; an old empty one is cleared', T, () => {
  const { lock } = lockDir();
  fs.writeFileSync(lock, '');
  assert.throws(() => win32update.takeLock(lock, () => {}), /already being prepared \(its lock is unreadable, and only just written\)/);
  assert.equal(fs.readFileSync(lock, 'utf8'), '', 'left exactly as it was');
  const longAgo = new Date(Date.now() - 60 * 1000);
  fs.utimesSync(lock, longAgo, longAgo);
  const text = win32update.takeLock(lock, () => {});
  assert.equal(JSON.parse(fs.readFileSync(lock, 'utf8')).pid, process.pid);
  assert.equal(fs.readFileSync(lock, 'utf8'), text);
});

test('the lock is published whole: its name only ever appears as a link to a finished file', T, async () => {
  const { d, lock } = lockDir();
  const opened = [];
  const realOpen = fs.openSync;
  const realWrite = fs.writeFileSync;
  fs.openSync = function spy(p, ...rest) { opened.push(path.resolve(String(p))); return realOpen.call(this, p, ...rest); };
  fs.writeFileSync = function spy(p, ...rest) { if (typeof p !== 'number') opened.push(path.resolve(String(p))); return realWrite.call(this, p, ...rest); };
  try { win32update.takeLock(lock, () => {}); } finally { fs.openSync = realOpen; fs.writeFileSync = realWrite; }
  assert.ok(opened.length > 0, 'the control: the draft was written');
  assert.equal(opened.includes(path.resolve(lock)), false, 'the lock name was opened for writing, so a reader could see it empty');
  assert.deepEqual(fs.readdirSync(d), ['prepare.lock'], 'and the draft is gone');
});

test('the lock: a stale lock another prepare clears and takes first stays that prepare\'s', T, () => {
  const { d, lock } = lockDir();
  fs.writeFileSync(lock, JSON.stringify({ pid: deadPid(), at: Date.now() }));
  let other = null;
  assert.throws(() => win32update.takeLock(lock, () => {}, {
    /* Between this prepare judging the lock stale and claiming it, another prepare clears the
       same lock and takes the name. */
    beforeClear: () => { other = win32update.takeLock(lock, () => {}); },
  }), new RegExp(`already being prepared \\(process ${process.pid}\\)`));
  assert.ok(other, 'the control: the other prepare really did take the lock');
  assert.equal(fs.readFileSync(lock, 'utf8'), other, "the other prepare's lock is untouched");
  assert.deepEqual(fs.readdirSync(d), ['prepare.lock'], 'nothing of either attempt is left behind');
});

test('the lock: a prepare whose draft a holder swept refuses as busy, not as a drive problem', T, () => {
  const { lock } = lockDir();
  const realLink = fs.linkSync;
  /* The holder's sweep removes this prepare's draft just before its link. */
  fs.linkSync = (from) => {
    fs.rmSync(from, { force: true });
    throw Object.assign(new Error('ENOENT: no such file or directory, link'), { code: 'ENOENT' });
  };
  const log = [];
  try {
    assert.throws(() => win32update.takeLock(lock, (l) => log.push(l)), (e) => e.message === 'another update is already being prepared');
  } finally {
    fs.linkSync = realLink;
  }
  assert.equal(log.some((l) => /link failed/.test(l)), false, 'not reported as a drive that cannot link');
});

const codeError = (code, file) => Object.assign(new Error(`${code}, Permission denied: \\\\?\\${file} '\\\\?\\${file}'`), { code });
/** Run `fn` with fs[name] replaced by `stub(real, ...args)`, and put it back whatever happens. */
function withStub(name, stub, fn) {
  const real = fs[name];
  fs[name] = function stubbed(...args) { return stub.call(this, real.bind(fs), ...args); };
  try { return fn(); } finally { fs[name] = real; }
}
async function withStubAsync(name, stub, fn) {
  const real = fs[name];
  fs[name] = function stubbed(...args) { return stub.call(this, real.bind(fs), ...args); };
  try { return await fn(); } finally { fs[name] = real; }
}

test('the lock: a swept draft is busy whatever code the link fails with, EPERM included', T, () => {
  /* Windows answers a link whose source is being deleted with EPERM about as often as ENOENT. */
  for (const code of ['ENOENT', 'EPERM']) {
    const { lock } = lockDir();
    const log = [];
    let links = 0;
    withStub('linkSync', (real, from) => { links += 1; fs.rmSync(from, { force: true }); throw codeError(code, from); }, () => {
      assert.throws(() => win32update.takeLock(lock, (l) => log.push(l)), (e) => e.message === 'another update is already being prepared', code);
    });
    assert.equal(log.some((l) => /link failed/.test(l)), false, `${code}: not reported as a drive that cannot link`);
    assert.equal(links, 1, `${code}: a draft already gone is busy at once, without probing the drive`);
  }
  /* The draft is swept while the drive is being probed: still busy, not a drive problem. */
  const { lock } = lockDir();
  let calls = 0;
  withStub('linkSync', (real, from) => {
    calls += 1;
    if (calls === 2) fs.rmSync(from, { force: true });
    throw codeError('EPERM', from);
  }, () => {
    assert.throws(() => win32update.takeLock(lock, () => {}), (e) => e.message === 'another update is already being prepared');
  });
  assert.equal(calls, 2, 'the control: the probe ran');
});

test('the lock: a link that fails on a drive that can link looks again instead of blaming the drive', T, () => {
  const { d, lock } = lockDir();
  const log = [];
  let calls = 0;
  /* The first link over the lock's name fails (a lock whose delete is pending cannot be linked over). */
  const text = withStub('linkSync', (real, from, to) => {
    calls += 1;
    if (calls === 1) throw codeError('EPERM', to);
    return real(from, to);
  }, () => win32update.takeLock(lock, (l) => log.push(l)));
  assert.equal(fs.readFileSync(lock, 'utf8'), text, 'taken on the next look');
  assert.ok(log.some((l) => /link failed with code=EPERM on a drive that can link; looking again/.test(l)), log.join('\n'));
  assert.equal(log.some((l) => /could not take the prepare lock/.test(l)), false);
  assert.deepEqual(fs.readdirSync(d), ['prepare.lock'], 'the probe and the draft are gone');
});

test('the lock: a draft that cannot be removed never turns a refusal into a raw error', T, () => {
  const { d, lock } = lockDir();
  fs.writeFileSync(lock, JSON.stringify({ pid: process.pid, at: Date.now() }));
  const log = [];
  withStub('rmSync', (real, p, o) => {
    if (String(p).endsWith('.draft')) throw codeError('EPERM', p);
    return real(p, o);
  }, () => {
    assert.throws(() => win32update.takeLock(lock, (l) => log.push(l)), (e) => e.message === `another update is already being prepared (process ${process.pid})`);
  });
  assert.ok(log.some((l) => /^could not remove its lock draft \(code=EPERM\)/.test(l)), log.join('\n'));
  assert.equal(log.some((l) => l.includes(d) || l.includes('.draft')), false, 'the log names the code, not the path');
});

test('the lock: a draft that cannot be removed after the lock was taken leaves it taken, held and released', T, async () => {
  const { lock } = lockDir();
  let tripped = false;
  const text = withStub('rmSync', (real, p, o) => {
    if (!tripped && String(p).endsWith('.draft')) { tripped = true; throw codeError('EPERM', p); }
    return real(p, o);
  }, () => win32update.takeLock(lock, () => {}));
  assert.ok(tripped, 'the control: the removal failed');
  assert.equal(fs.readFileSync(lock, 'utf8'), text, 'the lock is this caller\'s');

  /* The whole prepare: it stages, and it lets go of the lock, so the board is not wedged. */
  const c = freshCase();
  let trippedInPrepare = false;
  const r = await withStubAsync('rmSync', (real, p, o) => {
    if (!trippedInPrepare && String(p).endsWith('.draft')) { trippedInPrepare = true; throw codeError('EPERM', p); }
    return real(p, o);
  }, () => win32update.prepare(prepareOpts(c, site(bundleZip()))));
  assert.ok(trippedInPrepare, 'the control: the removal failed');
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual(workHolds(c), ['prepare-status.json', 'staged'], 'the lock was released and the draft swept');
  assert.ok(c.log.some((l) => /^could not remove its lock draft \(code=EPERM\)/.test(l)), c.log.join('\n'));
  assert.equal((await win32update.prepare(prepareOpts(freshCase(), site(bundleZip())))).ok, true, 'and the next prepare runs');
});

test('the lock: a clear claim that cannot be removed leaves the lock taken', T, () => {
  const { lock } = lockDir();
  fs.writeFileSync(lock, JSON.stringify({ pid: deadPid(), at: Date.now() }));
  let tripped = false;
  const log = [];
  const text = withStub('rmSync', (real, p, o) => {
    if (!tripped && String(p).endsWith('.clearing')) { tripped = true; throw codeError('EPERM', p); }
    return real(p, o);
  }, () => win32update.takeLock(lock, (l) => log.push(l)));
  assert.ok(tripped, 'the control: the removal failed');
  assert.equal(fs.readFileSync(lock, 'utf8'), text);
  assert.ok(log.some((l) => /^could not remove its clear claim \(code=EPERM\)/.test(l)), log.join('\n'));
});

test('the lock: the holder\'s sweep leaves an entry something else is removing, and the prepare goes on', T, async () => {
  const c = freshCase();
  fs.mkdirSync(c.work);
  const busy = 'prepare.lock.123-1700000000000-abcd1234.draft';
  const gone = 'prepare.lock.0123456789abcdef.clearing';
  for (const name of [busy, gone]) fs.writeFileSync(path.join(c.work, name), JSON.stringify({ pid: deadPid(), at: Date.now() }));
  const r = await withStubAsync('rmSync', (real, p, o) => {
    if (path.basename(String(p)) === busy) throw codeError('EPERM', p);
    return real(p, o);
  }, () => win32update.prepare(prepareOpts(c, site(bundleZip()))));
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual(workHolds(c), [busy, 'prepare-status.json', 'staged'].sort(), 'the busy entry is left for later, the other swept');
  assert.ok(c.log.includes(`left a leftover beside the prepare lock for later (code=EPERM entry=${busy})`), c.log.join('\n'));
  assert.equal(c.log.filter((l) => l.startsWith('left a leftover')).some((l) => l.includes(c.work)), false, 'the sweep names the entry, never its full path');
});

test('the holder\'s sweep is best-effort for every error: EIO and a stray folder are logged, left, and the prepare goes on', T, async () => {
  const c = freshCase();
  fs.mkdirSync(c.work);
  const failing = 'prepare.lock.789-1700000000000-0badc0de.draft';
  const folder = 'prepare.lock.not-a-file';
  fs.writeFileSync(path.join(c.work, failing), '');
  fs.mkdirSync(path.join(c.work, folder));
  fs.writeFileSync(path.join(c.work, folder, 'inside.txt'), 'kept');
  const r = await withStubAsync('rmSync', (real, p, o) => {
    if (path.basename(String(p)) === failing) throw codeError('EIO', p);
    return real(p, o);
  }, () => win32update.prepare(prepareOpts(c, site(bundleZip()))));
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual(workHolds(c), [folder, failing, 'prepare-status.json', 'staged'].sort(), 'both entries are left as they were');
  assert.ok(fs.existsSync(path.join(c.work, folder, 'inside.txt')), 'the folder is never removed with its contents');
  assert.ok(c.log.includes(`left a leftover beside the prepare lock for later (code=EIO entry=${failing})`), c.log.join('\n'));
  assert.ok(c.log.some((l) => l.startsWith('left a leftover beside the prepare lock for later (code=') && l.endsWith(` entry=${folder})`)), c.log.join('\n'));
  const sweepLines = c.log.filter((l) => l.startsWith('left a leftover'));
  assert.equal(sweepLines.length, 2, sweepLines.join('\n'));
  assert.equal(sweepLines.some((l) => l.includes(c.work)), false, 'the sweep names entries, never full paths');
});

const OWN_IMAGE = path.basename(process.execPath).toLowerCase();
const heldByThisProcess = new RegExp(`^another update is already being prepared \\(process ${process.pid}\\)$`);

test('the lock: a live pid that now belongs to another program is dead, and is cleared through the claim', T, () => {
  /* process.pid is running: the stand-in for a service that Windows handed a dead prepare's pid. */
  const { d, lock } = lockDir();
  fs.writeFileSync(lock, JSON.stringify({ pid: process.pid, at: Date.now(), exe: 'node.exe' }));
  const asked = [];
  const log = [];
  let claimHeldAtRemoval = false;
  const text = win32update.takeLock(lock, (l) => log.push(l), {
    processImage: (pid) => { asked.push(pid); return 'svchost.exe'; },
    beforeRemove: () => { claimHeldAtRemoval = fs.readdirSync(d).some((n) => n.endsWith('.clearing')); },
  });
  assert.equal(fs.readFileSync(lock, 'utf8'), text);
  assert.equal(asked[0], process.pid, 'the live pid was looked up');
  assert.ok(claimHeldAtRemoval, 'removed only under its claim');
  assert.ok(log.includes(`cleared a stale prepare lock (process ${process.pid}, its process id now belongs to another program (svchost.exe))`), log.join('\n'));
  assert.deepEqual(fs.readdirSync(d), ['prepare.lock']);
});

test('the lock: a live pid of the same program, a lookup that fails or cannot be read, or a lock with no exe, all hold', T, () => {
  const cases = [
    { name: 'the same program, in other letters', exe: 'node.exe', lookup: () => 'NODE.EXE' },
    { name: 'a lookup that times out', exe: 'node.exe', lookup: () => { throw Object.assign(new Error('spawnSync tasklist.exe ETIMEDOUT'), { code: 'ETIMEDOUT' }); }, logs: `could not check which program process ${process.pid} is (code=ETIMEDOUT); holding its lock` },
    { name: 'an answer that cannot be read', exe: 'node.exe', lookup: () => null, logs: `could not check which program process ${process.pid} is (code=unparsed); holding its lock` },
    { name: 'a lock with no exe', lookup: () => { throw new Error('a lock with no exe must not be looked up'); } },
  ];
  for (const k of cases) {
    const { lock } = lockDir();
    const seeded = JSON.stringify({ pid: process.pid, at: Date.now(), ...(k.exe ? { exe: k.exe } : {}) });
    fs.writeFileSync(lock, seeded);
    const log = [];
    assert.throws(() => win32update.takeLock(lock, (l) => log.push(l), { processImage: k.lookup }), (e) => heldByThisProcess.test(e.message), k.name);
    assert.equal(fs.readFileSync(lock, 'utf8'), seeded, `${k.name}: untouched`);
    if (k.logs) assert.ok(log.includes(k.logs), `${k.name}\n${log.join('\n')}`);
  }
});

test('the lock: a wall clock stepped forward never takes a live owner\'s lock', T, () => {
  /* Round 4 SAFETY 1: the owner took the lock a minute after the computer started (a logon
     auto-install), then time sync stepped the clock forward. Its process is still running. */
  const { lock } = lockDir();
  const sameProgram = () => OWN_IMAGE;
  /* The uptime is pinned where the round-3 rule read it (os.uptime), so uptime arithmetic brought
     back makes this red whatever this machine's real uptime is. */
  const realUptime = os.uptime;
  try {
    os.uptime = () => 60;
    const mine = win32update.takeLock(lock, () => {}, { clock: { now: () => Date.now() }, processImage: sameProgram });
    os.uptime = () => 61;
    for (const stepMs of [3 * 60 * 1000, 2 * 60 * 60 * 1000]) {
      const stepped = { now: () => Date.now() + stepMs };
      assert.throws(() => win32update.takeLock(lock, () => {}, { clock: stepped, processImage: sameProgram }), (e) => heldByThisProcess.test(e.message), `a step of ${stepMs} ms`);
      assert.equal(fs.readFileSync(lock, 'utf8'), mine, 'the live owner keeps it');
    }
  } finally {
    os.uptime = realUptime;
  }
});

test('the lock names the program that took it, and tasklist\'s answer is read for exactly that pid', T, () => {
  const body = JSON.parse(win32update.takeLock(lockDir().lock, () => {}));
  const stamp = win32update.processImageStamp(process.execPath, fs.realpathSync.native);
  assert.equal(body.exe, stamp === null ? undefined : stamp, 'the stamp processImageStamp gives this process, or none');
  assert.equal(body.pid, process.pid);
  assert.equal('boot' in body, false, 'no wall-clock stamp decides anything');
  const read = win32update.processImageFromTasklist;
  assert.equal(read('"node.exe","1234","Console","1","45,000 K"\r\n', 1234), 'node.exe');
  assert.equal(read('"svchost.exe","12340","Services","0","9,000 K"\r\n', 1234), null, 'another pid');
  assert.equal(read('INFO: No tasks are running which match the specified criteria.\r\n', 1234), null);
  assert.equal(read('', 1234), null);
});

test('the lock: on Windows the real lookup tells a different program apart; elsewhere the plain pid rule holds', T, () => {
  const { lock } = lockDir();
  fs.writeFileSync(lock, JSON.stringify({ pid: process.pid, at: Date.now(), exe: 'not-this-program.exe' }));
  const log = [];
  if (ON_WINDOWS) {
    win32update.takeLock(lock, (l) => log.push(l));
    assert.ok(log.includes(`cleared a stale prepare lock (process ${process.pid}, its process id now belongs to another program (${OWN_IMAGE}))`), log.join('\n'));
  } else {
    assert.throws(() => win32update.takeLock(lock, (l) => log.push(l)), (e) => heldByThisProcess.test(e.message));
  }
});

test('the lock records a program name only when tasklist will name the process the same way', T, () => {
  const stamp = win32update.processImageStamp;
  const dir = path.join(SANDBOX, 'images');
  const at = (name) => path.join(dir, name);
  const itself = (p) => p;
  assert.equal(stamp(at('node.exe'), itself), 'node.exe');
  assert.equal(stamp(at('NODE.EXE'), () => at('node.exe')), 'node.exe', 'case is not a difference');
  assert.equal(stamp(at('node with space.exe'), itself), 'node with space.exe');
  assert.equal(stamp(at('symlinked-name.exe'), () => at('node.exe')), null, 'launched through a symlink');
  assert.equal(stamp(at('LONGER~1.EXE'), () => at('longer-node-runtime-name.exe')), null, 'an 8.3 short name');
  assert.equal(stamp(at('nodeé-тест.exe'), itself), null, 'non-ASCII, which tasklist garbles');
  assert.equal(stamp(at('node?.exe'), itself), null);
  assert.equal(stamp(at('node.exe'), () => { throw Object.assign(new Error('EACCES'), { code: 'EACCES' }); }), null, 'a real path that cannot be read');
});

test('the lock: a tasklist answer that lost letters to its encoding holds', T, () => {
  for (const garbled of ['node�-????.exe', 'node?.exe', 'nodeé.exe']) {
    const { lock } = lockDir();
    const seeded = JSON.stringify({ pid: process.pid, at: Date.now(), exe: 'node.exe' });
    fs.writeFileSync(lock, seeded);
    const log = [];
    assert.throws(() => win32update.takeLock(lock, (l) => log.push(l), { processImage: () => garbled }), (e) => heldByThisProcess.test(e.message), garbled);
    assert.equal(fs.readFileSync(lock, 'utf8'), seeded);
    assert.ok(log.includes(`could not check which program process ${process.pid} is (code=unparsed); holding its lock`), `${garbled}\n${log.join('\n')}`);
  }
});

test('the lock: an owner launched through a file symlink keeps its lock against a real challenger', { ...T, timeout: 30000 }, async (t) => {
  if (!ON_WINDOWS) { t.skip('the tasklist lookup runs on Windows only'); return; }
  const dir = fs.mkdtempSync(path.join(SANDBOX, 'symlinked-'));
  const link = path.join(dir, 'symlinked-name.exe');
  try { fs.symlinkSync(process.execPath, link, 'file'); } catch (e) {
    t.skip(`this computer cannot make a file symlink without admin (code=${e && e.code})`);
    return;
  }
  const lock = path.join(dir, 'prepare.lock');
  const script = [
    `const w = require(${JSON.stringify(path.join(__dirname, 'win32update.js'))});`,
    `try { process.stdout.write('HELD ' + w.takeLock(${JSON.stringify(lock)}, () => {}) + '\\n'); } catch (e) { process.stdout.write('REFUSED ' + e.message + '\\n'); }`,
    'setTimeout(() => {}, 15000);',
  ].join('\n');
  const owner = cp.spawn(link, ['-e', script], { env: process.env, stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true });
  try {
    const line = await new Promise((resolve, reject) => {
      let out = '';
      owner.stdout.on('data', (b) => { out += b; if (out.includes('\n')) resolve(out.trim()); });
      owner.on('exit', () => reject(new Error('the owner exited: ' + out)));
    });
    assert.match(line, /^HELD /, line);
    const body = JSON.parse(line.slice('HELD '.length));
    assert.equal(body.pid, owner.pid);
    assert.equal('exe' in body, false, 'a symlink-launched owner records no program name');
    const log = [];
    assert.throws(() => win32update.takeLock(lock, (l) => log.push(l)), (e) => e.message === `another update is already being prepared (process ${owner.pid})`, log.join('\n'));
    assert.equal(fs.readFileSync(lock, 'utf8'), line.slice('HELD '.length), 'still the owner\'s');
  } finally {
    /* Waited for, so the sandbox's removal cannot race the owner's image handle. */
    const exited = owner.exitCode !== null || owner.signalCode !== null
      ? Promise.resolve()
      : new Promise((resolve) => owner.once('exit', resolve));
    owner.kill();
    await exited;
  }
});

test('the lock: a stale lock a scanner still holds refuses in words, and a later prepare recovers it', T, async () => {
  const c = freshCase();
  const isLock = (p) => path.basename(String(p)) === 'prepare.lock';
  const r1 = await withStubAsync('rmSync', (real, p, o) => {
    if (isLock(p)) throw codeError('EPERM', p);
    return real(p, o);
  }, () => win32update.prepare(prepareOpts(c, site(bundleZip()))));
  assert.equal(r1.ok, true, JSON.stringify(r1));
  assert.ok(fs.existsSync(path.join(c.work, 'prepare.lock')), 'the control: the release left the lock behind');

  c.log.length = 0;
  const r2 = await withStubAsync('unlinkSync', (real, p) => {
    if (isLock(p)) throw codeError('EPERM', p);
    return real(p);
  }, () => win32update.prepare(prepareOpts(c, site(bundleZip()))));
  assert.equal(r2.ok, false);
  assert.equal(r2.because, 'another update is already being prepared (an old lock could not be removed yet)');
  assert.ok(c.log.includes('could not remove a stale prepare lock yet (code=EPERM)'), c.log.join('\n'));
  assert.equal(c.log.filter((l) => /prepare lock/.test(l)).some((l) => l.includes(c.work)), false, 'logged by code, not path');

  c.log.length = 0;
  const r3 = await win32update.prepare(prepareOpts(c, site(bundleZip())));
  assert.equal(r3.ok, true, JSON.stringify(r3));
  assert.ok(c.log.some((l) => /^cleared a stale prepare lock \(process \d+, left behind by an earlier prepare in this board that could not remove it\)$/.test(l)), c.log.join('\n'));
});

test('the lock: a verified stale lock that vanishes before its claim removes it is cleared, and the prepare stages', T, async () => {
  const c = freshCase();
  seedLock(c, { pid: deadPid(), at: Date.now() });
  let vanished = 0;
  const r = await withStubAsync('unlinkSync', (real, p) => {
    if (path.basename(String(p)) === 'prepare.lock' && vanished === 0) {
      vanished += 1;
      real(p); /* something else removed it first */
      throw codeError('ENOENT', p);
    }
    return real(p);
  }, () => win32update.prepare(prepareOpts(c, site(bundleZip()))));
  assert.equal(vanished, 1, 'the control: the unlink found it gone');
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.ok(c.log.includes('the stale prepare lock was already gone when its claim came to remove it (code=ENOENT)'), c.log.join('\n'));
  assert.ok(c.log.some((l) => /^cleared a stale prepare lock \(process \d+, no longer running\)$/.test(l)), c.log.join('\n'));
  assert.equal(c.log.some((l) => /could not be removed yet|could not remove a stale prepare lock yet/.test(l)), false);
  assert.deepEqual(workHolds(c), ['prepare-status.json', 'staged']);
});

test('the lock: a stale lock that vanishes and is replaced by another prepare\'s before the link leaves that lock its owner\'s', T, () => {
  const { d, lock } = lockDir();
  fs.writeFileSync(lock, JSON.stringify({ pid: deadPid(), at: Date.now() }));
  const others = JSON.stringify({ pid: process.pid, at: Date.now(), token: 'another-prepare' });
  let replaced = false;
  withStub('unlinkSync', (real, p) => {
    if (!replaced && path.resolve(String(p)) === path.resolve(lock)) {
      replaced = true;
      real(p);
      fs.writeFileSync(lock, others); /* another prepare took the free name */
      throw codeError('ENOENT', p);
    }
    return real(p);
  }, () => {
    assert.throws(() => win32update.takeLock(lock, () => {}), (e) => heldByThisProcess.test(e.message));
  });
  assert.ok(replaced, 'the control: the race ran');
  assert.equal(fs.readFileSync(lock, 'utf8'), others, "the other prepare's lock is untouched");
  assert.deepEqual(fs.readdirSync(d), ['prepare.lock'], 'no draft or claim left');
});

test('the lock: a lock the release could not remove is released on a retry, or cleared by the next prepare in this board', T, async () => {
  const isLock = (p) => path.basename(String(p)) === 'prepare.lock';
  /* Held by a scanner for a moment: the second try removes it. */
  const once = freshCase();
  let failures = 0;
  const r1 = await withStubAsync('rmSync', (real, p, o) => {
    if (isLock(p) && failures < 1) { failures += 1; throw codeError('EPERM', p); }
    return real(p, o);
  }, () => win32update.prepare(prepareOpts(once, site(bundleZip()))));
  assert.equal(r1.ok, true, JSON.stringify(r1));
  assert.equal(failures, 1, 'the control: the first removal failed');
  assert.deepEqual(workHolds(once), ['prepare-status.json', 'staged'], 'released on the retry');
  assert.ok(once.log.includes('could not remove the prepare lock (code=EPERM, try 1 of 3)'), once.log.join('\n'));

  /* Held for longer: the lock is left naming this live board, and the next prepare here stages. */
  const c = freshCase();
  const r2 = await withStubAsync('rmSync', (real, p, o) => {
    if (isLock(p)) throw codeError('EPERM', p);
    return real(p, o);
  }, () => win32update.prepare(prepareOpts(c, site(bundleZip()))));
  assert.equal(r2.ok, true, JSON.stringify(r2));
  assert.equal(JSON.parse(fs.readFileSync(path.join(c.work, 'prepare.lock'), 'utf8')).pid, process.pid, 'the control: the lock was left behind');
  assert.ok(c.log.includes('left the prepare lock behind; the next prepare in this board clears it'), c.log.join('\n'));
  assert.equal(c.log.filter((l) => /prepare lock/.test(l)).some((l) => l.includes(c.work)), false, 'failures are logged by code, not path');
  c.log.length = 0;
  const r3 = await win32update.prepare(prepareOpts(c, site(bundleZip())));
  assert.equal(r3.ok, true, JSON.stringify(r3));
  assert.ok(c.log.some((l) => /^cleared a stale prepare lock \(process \d+, left behind by an earlier prepare in this board that could not remove it\)$/.test(l)), c.log.join('\n'));
  assert.deepEqual(workHolds(c), ['prepare-status.json', 'staged']);
});

test('the lock: a release that cannot read the lock logs the code, and the next prepare in this board still stages', T, async () => {
  const c = freshCase();
  const lockInWork = path.resolve(path.join(c.work, 'prepare.lock'));
  const r1 = await withStubAsync('readFileSync', (real, p, o) => {
    if (path.resolve(String(p)) === lockInWork) throw codeError('EPERM', p);
    return real(p, o);
  }, () => win32update.prepare(prepareOpts(c, site(bundleZip()))));
  assert.equal(r1.ok, true, JSON.stringify(r1));
  assert.ok(c.log.includes(`could not read the prepare lock to release it (code=EPERM, after ${win32update.QUICK_HELD_READ_BUDGET.tries} tries)`), c.log.join('\n'));
  assert.ok(c.log.includes('left the prepare lock behind; the next prepare in this board clears it'), c.log.join('\n'));
  assert.equal(c.log.filter((l) => /prepare lock/.test(l)).some((l) => l.includes(c.work)), false, 'logged by code, not path');
  assert.equal((await win32update.prepare(prepareOpts(c, site(bundleZip())))).ok, true, 'not wedged');
});

test('the lock: a name that stays busy on a drive that can link gives up within its bounds and leaves no probe', T, () => {
  const count = (target, busy) => {
    const tally = { links: 0, probes: 0 };
    const stub = (real, from, to) => {
      tally.links += 1;
      if (String(to).endsWith('.probe')) { tally.probes += 1; return real(from, to); }
      if (busy(String(to))) throw codeError('EPERM', to);
      return real(from, to);
    };
    return { tally, stub, target };
  };
  /* The lock's own name: MAX_LOCK_ATTEMPTS (3) looks, one probe each. */
  const a = lockDir();
  const onLock = count(a.lock, (to) => path.resolve(to) === path.resolve(a.lock));
  withStub('linkSync', onLock.stub, () => {
    assert.throws(() => win32update.takeLock(a.lock, () => {}), (e) => e.message === 'another update is already being prepared');
  });
  assert.deepEqual(onLock.tally, { links: 6, probes: 3 });
  assert.deepEqual(fs.readdirSync(a.d), [], 'no draft and no probe left');

  /* A clear claim's name: MAX_CLEAR_CLAIM_STEPS (8) steps, one probe each. */
  const b = lockDir();
  fs.writeFileSync(b.lock, JSON.stringify({ pid: deadPid(), at: Date.now() }));
  const onClaim = count(b.lock, (to) => to.endsWith('.clearing'));
  withStub('linkSync', onClaim.stub, () => {
    assert.throws(() => win32update.takeLock(b.lock, () => {}), (e) => e.message === 'another update is already being prepared (an old lock could not be cleared)');
  });
  assert.deepEqual(onClaim.tally, { links: 17, probes: 8 }, 'one link at the lock, then 8 claim links and 8 probes');
  assert.deepEqual(fs.readdirSync(b.d), ['prepare.lock'], 'the stale lock stays, and no probe is left');
});

test('the lock: a lock removed between the look and the read is gone, not unreadable', T, () => {
  const { lock } = lockDir();
  fs.writeFileSync(lock, JSON.stringify({ pid: process.pid, at: Date.now() }));
  let tripped = false;
  const text = withStub('readFileSync', (real, p, o) => {
    if (!tripped && path.resolve(String(p)) === path.resolve(lock)) {
      tripped = true;
      fs.rmSync(lock);
      throw codeError('ENOENT', p);
    }
    return real(p, o);
  }, () => win32update.takeLock(lock, () => {}));
  assert.ok(tripped, 'the control: the read raced the removal');
  assert.equal(fs.readFileSync(lock, 'utf8'), text, 'taken on the next look');
});

test('the lock: an owner that cannot be checked is aged from the earlier of its at and its file, so a future at cannot hold forever', T, () => {
  const win32orphan = require('./win32orphan');
  const realState = win32orphan.pidState;
  win32orphan.pidState = () => 'unknown';
  try {
    const { lock } = lockDir();
    fs.writeFileSync(lock, JSON.stringify({ pid: 4242, at: Date.now() + 100 * 365 * 24 * 3600 * 1000 }));
    assert.throws(() => win32update.takeLock(lock, () => {}), /already being prepared \(process 4242\)/, 'a new file: held');
    const threeHoursAgo = new Date(hoursAgo(3));
    fs.utimesSync(lock, threeHoursAgo, threeHoursAgo);
    const log = [];
    const text = win32update.takeLock(lock, (l) => log.push(l));
    assert.equal(fs.readFileSync(lock, 'utf8'), text);
    assert.ok(log.some((l) => /cleared a stale prepare lock \(process 4242, old, and its owner cannot be checked\)/.test(l)), log.join('\n'));
  } finally {
    win32orphan.pidState = realState;
  }
});

test('the lock: a lock file that is a folder, or stays unreadable, is named as the problem and left alone', T, () => {
  const folder = lockDir();
  fs.mkdirSync(folder.lock);
  const log = [];
  assert.throws(() => win32update.takeLock(folder.lock, (l) => log.push(l)), (e) => e.message === `Kosmos could not take its update lock: the lock file ${folder.lock} is a folder, not a file, so the updater cannot tell whether another update is running. Remove that file by hand, then try again`);
  assert.ok(fs.statSync(folder.lock).isDirectory(), 'never removed automatically');
  assert.deepEqual(fs.readdirSync(folder.d), ['prepare.lock']);

  const denied = lockDir();
  fs.writeFileSync(denied.lock, JSON.stringify({ pid: deadPid(), at: hoursAgo(3) }));
  const deniedLog = [];
  withStub('readFileSync', (real, p, o) => {
    if (path.resolve(String(p)) === path.resolve(denied.lock)) throw codeError('EPERM', p);
    return real(p, o);
  }, () => {
    assert.throws(() => win32update.takeLock(denied.lock, (l) => deniedLog.push(l)), /the lock file .*prepare\.lock cannot be read, so the updater cannot tell whether another update is running\. Remove that file by hand/);
  });
  assert.ok(deniedLog.includes('the prepare lock cannot be read (code=EPERM)'), deniedLog.join('\n'));
  assert.ok(fs.existsSync(denied.lock), 'never removed automatically');

  /* Unreadable for a moment (a lock whose delete is pending): read again, and judged as usual. */
  const blip = lockDir();
  fs.writeFileSync(blip.lock, JSON.stringify({ pid: process.pid, at: Date.now() }));
  let reads = 0;
  withStub('readFileSync', (real, p, o) => {
    if (path.resolve(String(p)) === path.resolve(blip.lock) && (reads += 1) === 1) throw codeError('EPERM', p);
    return real(p, o);
  }, () => {
    assert.throws(() => win32update.takeLock(blip.lock, () => {}), new RegExp(`already being prepared \\(process ${process.pid}\\)`));
  });
  assert.equal(reads, 2, 'the control: read again after the first failure');
});

test('the lock: prepares racing to clear one stale lock, in separate processes, leave exactly one holder', { timeout: 30000 }, async () => {
  const { d, lock } = lockDir();
  fs.writeFileSync(lock, JSON.stringify({ pid: deadPid(), at: Date.now() }));
  const script = [
    `const w = require(${JSON.stringify(path.join(__dirname, 'win32update.js'))});`,
    `try { w.takeLock(${JSON.stringify(lock)}, () => {}); process.stdout.write('won'); setTimeout(() => {}, 3000); }`,
    "catch (e) { process.stdout.write('refused: ' + e.message); }",
  ].join('\n');
  const racers = Array.from({ length: 4 }, () => new Promise((resolve) => {
    const child = cp.spawn(process.execPath, ['-e', script], { env: process.env });
    let out = '';
    child.stdout.on('data', (b) => { out += b; });
    child.on('exit', () => resolve(out));
  }));
  const outcomes = await Promise.all(racers);
  assert.equal(outcomes.filter((o) => o === 'won').length, 1, outcomes.join('\n'));
  assert.ok(outcomes.filter((o) => o !== 'won').every((o) => /^refused: another update is already being prepared/.test(o)), outcomes.join('\n'));
  assert.deepEqual(fs.readdirSync(d), ['prepare.lock']);
});

/* ─── live execution (convention 3) ───────────────────────────────────────────────────────── */

test('live execution: in a test process with no seam, prepare throws before touching anything', T, async () => {
  const c = freshCase();
  const s = site(bundleZip());
  const o = prepareOpts(c, s);
  delete o.liveExecutionAllowed;
  await assert.rejects(win32update.prepare(o), /engine\/win32update\.js tried to execute "prepare --root .*" for real inside a test process/);
  assert.deepEqual(s.urls, []);
  assert.equal(fs.existsSync(c.work), false);
});

test('live execution: in a production process that never armed it, prepare warns and refuses', T, () => {
  const c = freshCase();
  const script = [
    `const w = require(${JSON.stringify(path.join(__dirname, 'win32update.js'))});`,
    `w.prepare({ root: ${JSON.stringify(c.root)}, platform: 'win32', arch: 'x64', base: 'https://unreachable.example.test/dist',`,
    `  env: ${JSON.stringify(c.env)}, fetch: async () => { throw new Error('the network was reached'); } })`,
    '  .then((r) => process.stdout.write(JSON.stringify(r)));',
  ].join('\n');
  const out = cp.spawnSync(process.execPath, ['-e', script], { encoding: 'utf8', env: process.env });
  const r = JSON.parse(out.stdout);
  assert.equal(r.ok, false);
  assert.match(r.because, /live execution is off/);
  assert.match(out.stderr, /\[live-execution\] engine\/win32update\.js: not authorized to run live/);
  assert.equal(fs.existsSync(c.work), false);
});

/* ─── the live-check CLI ──────────────────────────────────────────────────────────────────── */

const CLI = path.join(__dirname, 'win32update.js');

test('the CLI is a dry run without --yes, and requiring the module does nothing', T, () => {
  const c = freshCase();
  const dry = cp.spawnSync(process.execPath, [CLI, '--prepare', '--root', c.root, '--base', BASE], { encoding: 'utf8' });
  assert.equal(dry.status, 2, dry.stderr);
  const said = JSON.parse(dry.stdout);
  assert.equal(said.dryRun, true);
  assert.equal(said.writesUnder, c.work);
  assert.equal(said.world, 'default');
  assert.equal(fs.existsSync(c.work), false);
  const usage = cp.spawnSync(process.execPath, [CLI, '--prepare'], { encoding: 'utf8' });
  assert.equal(usage.status, 64);
  assert.match(usage.stdout, /^usage: node engine\/win32update\.js --prepare --root <folder>/);
});

/* ─── pins ────────────────────────────────────────────────────────────────────────────────── */

const BUILD_SCRIPT = fs.readFileSync(path.join(REPO, 'tools', 'build-kosmos-windows.sh'), 'utf8');

test('REQUIRED_ENTRIES is the build script\'s own list of what its zip must contain', T, () => {
  const loop = /for want in (.+?); do/.exec(BUILD_SCRIPT);
  assert.ok(loop, 'the build script no longer checks its zip with a `for want in` list');
  const wants = [...loop[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  assert.ok(wants.length >= 10, 'the control: the list was read');
  assert.match(BUILD_SCRIPT, /\*" bin\/kosmos"\$'\\n'\*\)/, 'the separate check for the extensionless bin/kosmos');
  assert.deepEqual([...win32update.REQUIRED_ENTRIES].sort(), [...wants, 'bin/kosmos'].sort());
});

test('ENTRIES is every top-level name the build script stages, so the swap can never miss one', T, () => {
  /* Commands only: the script's comments quote `$STAGE/...` paths in prose. */
  const commands = BUILD_SCRIPT.split('\n').filter((line) => !/^\s*#/.test(line)).join('\n');
  const staged = new Set([...commands.matchAll(/"\$STAGE\/([^"/\n]+)/g)].map((m) => m[1]));
  assert.ok(staged.has('app') && staged.has('manifest.json'), 'the control: the staging writes were read');
  /* `dl` is named only by the guard that asserts it is ABSENT from the staging tree. */
  assert.match(BUILD_SCRIPT, /\[ ! -e "\$STAGE\/dl" \]/);
  staged.delete('dl');
  assert.deepEqual([...staged].sort(), [...win32update.ENTRIES].sort());
  assert.ok(!win32update.ENTRIES.includes('Projects'), "the person's projects are never an entry");
});

test('no name the build stages looks like a Windows short name, so refusing them costs a real build nothing', T, () => {
  const names = [...win32update.REQUIRED_ENTRIES];
  for (const dir of ['engine', 'web', 'bin', path.join('tools', 'windows')]) {
    (function walk(d) {
      for (const e of fs.readdirSync(path.join(REPO, d), { withFileTypes: true })) {
        const rel = path.join(d, e.name);
        names.push(rel);
        if (e.isDirectory()) walk(rel);
      }
    })(dir);
  }
  assert.ok(names.length > 100, 'the control: the staged sources were listed');
  assert.deepEqual(names.filter((n) => /~\d/.test(n)), []);
});

/* ─── a real build ────────────────────────────────────────────────────────────────────────── */

const SAMPLE = process.env.KOSMOS_WIN_ZIP_SAMPLE;
test('a real Kosmos build stages end to end under the real caps, and its real node.exe runs',
  { timeout: 120000, skip: (!SAMPLE && 'set KOSMOS_WIN_ZIP_SAMPLE to a real kosmos-win-x64.zip to run this') || (ON_WINDOWS && microsoftRootSkip()) }, async () => {
    const zip = fs.readFileSync(SAMPLE);
    const L = win32update.DEFAULT_LIMITS;
    const entries = win32zip.readZipDirectory(zip, {
      allowedTopLevel: win32update.ENTRIES, maxEntries: L.maxEntries, maxEntryBytes: L.maxEntryBytes, maxTotalBytes: L.maxUnpackedBytes,
    });
    assert.deepEqual([...new Set(entries.map((e) => e.segments[0]))].sort(), [...win32update.ENTRIES].sort());
    const manifestEntry = entries.find((e) => e.name === 'manifest.json');
    const manifestRaw = zip.subarray(manifestEntry.dataStart, manifestEntry.dataStart + manifestEntry.compressedSize);
    const { version } = JSON.parse((manifestEntry.method === 8 ? require('node:zlib').inflateRawSync(manifestRaw) : manifestRaw).toString('utf8'));
    const c = freshCase();
    /* An installed folder older than the sample, so the sample is the newer build on offer. */
    fs.writeFileSync(path.join(c.root, 'app', 'package.json'), JSON.stringify({ version: '0.0.1' }));
    /* The real free-disk reading, and on Windows the real runner over the real staged node.exe. */
    const opts = prepareOpts(c, site(zip, { pointer: pointerBody(zip, { version }) }), { freeBytes: undefined });
    /* On Windows the real release is checked end to end: its own node.exe runs, and Windows is asked
       about its own Kosmos.exe (#1765). */
    if (ON_WINDOWS) { delete opts.runStagedNode; delete opts.checkSignature; }
    const r = await win32update.prepare(opts);
    assert.equal(r.ok, true, r.because);
    assert.equal(r.version, version);
    assert.match(r.expectedIdentity, new RegExp(`^${version.replace(/\./g, '\\.')}\\+[0-9a-f]{12}@default$`));
    assert.equal(fs.statSync(path.join(r.stagedDir, 'runtime', 'node.exe')).size,
      entries.find((e) => e.name === 'runtime/node.exe').uncompressedSize);
  });

/* ─── S3: B0's new preconditions ──────────────────────────────────────────────────────────── */

const JOURNAL_NAME = 'update-journal.json';

/** An unfinished update journal from 0.6.55 to 0.6.60, in the exact shape B5 writes. */
function seedUnfinishedJournal(c, phase) {
  const apply = require('./win32apply');
  fs.mkdirSync(path.join(c.work, 'staged'), { recursive: true });
  const j = apply.writeStagedJournal(path.join(c.anchor, JOURNAL_NAME), {
    root: c.root, anchor: c.anchor, fromVersion: INSTALLED, fromIdentity: `${INSTALLED}@default`,
    prepared: { version: NEXT, expectedIdentity: `${NEXT}@default`, sha256: 'a'.repeat(64), runtimeChanged: true, stagedDir: path.join(c.work, 'staged') },
    board: { pid: null, port: 16555 }, now: Date.now(),
  });
  if (phase) {
    j.phase = phase;
    fs.writeFileSync(path.join(c.anchor, JOURNAL_NAME), JSON.stringify(j));
  }
  return j;
}

test('B0: a Kosmos folder under OneDrive or Program Files is refused with the manual download, behind one switch', T, async () => {
  assert.equal(win32update.UNUSUAL_LOCATION_POLICY, 'refuse', 'PENDING JOSH: the recommendation is to refuse');
  for (const key of ['OneDrive', 'OneDriveConsumer', 'OneDriveCommercial', 'ProgramFiles', 'ProgramFiles(x86)', 'ProgramW6432']) {
    const c = freshCase();
    const label = key.startsWith('OneDrive') ? 'OneDrive' : 'Program Files';
    const r = await refusedBeforeStarting(c, new RegExp(`is inside ${label} .*where Kosmos does not update itself\\. Download the new version from updates\\.example\\.test, unpack it over your Kosmos folder, then double-click Kosmos\\.exe`),
      { env: { ...c.env, [key]: c.dir } });
    assert.ok(r.because.includes(c.dir));
    assert.equal(fs.existsSync(c.work), false);
    assert.equal(win32update.unusualLocationRefusal(c.root, { [key]: c.dir }, BASE, 'allow'), null, 'the switch turns the rule off');
  }
  /* The control: the same variables naming somewhere else. */
  const c = freshCase();
  const elsewhere = path.join(SANDBOX, 'elsewhere-onedrive');
  assert.equal((await win32update.prepare(prepareOpts(c, site(bundleZip()), { env: { ...c.env, OneDrive: elsewhere, ProgramFiles: elsewhere } }))).ok, true);
});

const UNREADABLE_TASK = /^Kosmos could not read its Windows logon job \(Kosmos\\board\), so it did not start the update$/;

test('B0: the board must be its logon task\'s, and the task registered and switched on; checked only after the live gate', T, async () => {
  const cases = [
    [{ startedByTask: () => false, status: () => ({ registered: true, enabled: true }) }, /this board was not started by its Windows logon job \(Kosmos\\board\)/],
    [{ startedByTask: () => true, status: () => ({ registered: false }) }, /there is no Windows logon job for the board \(Kosmos\\board\)/],
    [{ startedByTask: () => true, status: () => ({ registered: true, enabled: false }) }, /is switched off, so an update could not start Kosmos again/],
    /* SAFETY 2: a status the reading could not tell never reads as yes. */
    [{ startedByTask: () => true, status: () => ({ known: false, registered: false }) }, UNREADABLE_TASK],
    [{ startedByTask: () => true, status: () => ({ registered: true }) }, UNREADABLE_TASK],
    [{ startedByTask: () => true, status: () => ({ enabled: true }) }, UNREADABLE_TASK],
    [{ startedByTask: () => true, status: () => ({ registered: 'yes', enabled: true }) }, UNREADABLE_TASK],
    [{ startedByTask: () => true, status: () => ({ registered: true, enabled: null, running: true }) }, UNREADABLE_TASK],
  ];
  for (const [boardTask, pattern] of cases) {
    const c = freshCase();
    await refusedBeforeStarting(c, pattern, { boardTask });
    assert.equal(fs.existsSync(c.work), false, 'refused before the lock');
  }
  /* The control: registered and enabled, whatever `running` says, passes B0 (the CLI reads running). */
  assert.equal((await win32update.prepare(prepareOpts(freshCase(), site(bundleZip()), {
    boardTask: { startedByTask: () => true, status: () => ({ registered: true, enabled: true, running: null }) },
  }))).ok, true);
  /* A process that never armed live execution never asks the scheduler anything. */
  let asked = 0;
  const counting = { startedByTask: () => { asked += 1; return true; }, status: () => { asked += 1; return {}; } };
  await refusedBeforeStarting(freshCase(), /live execution is off/, { liveExecutionAllowed: () => false, boardTask: counting, log: () => {} })
    .catch(() => {});
  assert.equal(asked, 0);
});

test('B0: a test process with no board-task seam throws instead of querying the real scheduler', T, async () => {
  const c = freshCase();
  const o = prepareOpts(c, site(bundleZip()));
  delete o.boardTask;
  await assert.rejects(win32update.prepare(o), /tried to execute "schtasks \/Query \/TN Kosmos\\board" for real inside a test process/);
});

test('B0: an unfinished or unreadable update journal is refused in words, before the network', T, async () => {
  const c1 = freshCase();
  seedUnfinishedJournal(c1, 'moving-in');
  await refusedBeforeStarting(c1, /an earlier update to 0\.6\.60 has not finished yet\. Kosmos finishes it, or puts 0\.6\.55 back, the next time its board starts; try again after that/);
  assert.ok(c1.log.some((line) => /^refused before starting: an earlier update to 0\.6\.60/.test(line)),
    'refused by B0 itself, before the lock, not only by the second look under it');
  assert.equal(fs.existsSync(path.join(c1.work, 'prepare.lock')), false);
  const c2 = freshCase();
  fs.writeFileSync(path.join(c2.anchor, JOURNAL_NAME), '{ half a journal');
  const r = await refusedBeforeStarting(c2, /the record of an earlier update \(.*\) is not valid JSON, so the updater cannot tell whether that update finished\. Remove that file by hand/);
  assert.ok(r.because.includes(path.join(c2.anchor, JOURNAL_NAME)));
  /* The control: a finished journal is history, not a refusal. */
  const c3 = freshCase();
  const j = seedUnfinishedJournal(c3);
  fs.writeFileSync(path.join(c3.anchor, JOURNAL_NAME), JSON.stringify({ ...j, finished: true, outcome: 'updated' }));
  fs.rmSync(path.join(c3.work, 'staged'), { recursive: true, force: true });
  assert.equal((await win32update.prepare(prepareOpts(c3, site(bundleZip())))).ok, true);
});

test('B0: a journal that appears after the first look is caught under the lock, and that update\'s WORK is left alone', T, async () => {
  const c = freshCase();
  fs.mkdirSync(path.join(c.work, 'staged', 'app'), { recursive: true });
  fs.writeFileSync(path.join(c.work, 'staged', 'app', 'server.js'), 'the other update\'s new build');
  fs.writeFileSync(path.join(c.work, 'download.part'), 'the other update\'s download');
  /* The board-task check runs after B0's first look and before the lock: the journal lands there. */
  const boardTask = { startedByTask: () => true, status: () => { seedUnfinishedJournal(c, 'moving-out'); return { registered: true, enabled: true }; } };
  const s = site(bundleZip());
  const r = await win32update.prepare(prepareOpts(c, s, { boardTask }));
  assert.equal(r.ok, false);
  assert.match(r.because, /an earlier update to 0\.6\.60 has not finished yet/);
  assert.deepEqual(s.urls, []);
  assert.equal(fs.readFileSync(path.join(c.work, 'staged', 'app', 'server.js'), 'utf8'), 'the other update\'s new build');
  assert.equal(fs.readFileSync(path.join(c.work, 'download.part'), 'utf8'), 'the other update\'s download');
  assert.equal(fs.existsSync(path.join(c.work, 'prepare.lock')), false, 'the lock is released');
});

/* ─── S3: B5, begin() ─────────────────────────────────────────────────────────────────────── */

function fakeChild() {
  const child = { pid: 4242, events: [], unrefd: false };
  child.on = (event) => { child.events.push(event); return child; };
  child.unref = () => { child.unrefd = true; };
  return child;
}

test('B5: begin stages, writes the journal while the lock is held, then starts the helper detached from the anchor', T, async () => {
  const c = freshCase();
  const zip = bundleZip();
  const journalAt = path.join(c.anchor, JOURNAL_NAME);
  const lockAt = path.join(c.work, 'prepare.lock');
  const spawned = [];
  const child = fakeChild();
  let lockHeldWhenJournalLanded = null;
  const realRename = fs.renameSync;
  fs.renameSync = function spied(from, to) {
    const out = realRename.apply(this, arguments);
    if (path.resolve(String(to)) === journalAt) lockHeldWhenJournalLanded = fs.existsSync(lockAt);
    return out;
  };
  let r;
  try {
    r = await win32update.begin(prepareOpts(c, site(zip), {
      port: 16555, boardPid: 777, fromIdentity: `${INSTALLED}@default`,
      spawn: (file, args, options) => { spawned.push({ file, args, options, journalThere: fs.existsSync(journalAt) }); return child; },
    }));
  } finally { fs.renameSync = realRename; }
  assert.equal(r.ok, true, r.because);
  assert.equal(r.journal, journalAt);
  assert.equal(r.helperPid, 4242);
  assert.equal(lockHeldWhenJournalLanded, true, 'the journal is written before prepare() lets go of the lock');
  const j = readJson(journalAt);
  assert.equal(j.phase, 'staged');
  assert.equal(j.finished, false);
  assert.deepEqual(j.from, { version: INSTALLED, identity: `${INSTALLED}@default` });
  assert.deepEqual(j.to, { version: NEXT, identity: `${NEXT}+${SOURCE_SHA.slice(0, 12)}@default`, sha256: sha256(zip) });
  assert.equal(j.runtimeChanged, true);
  assert.deepEqual(j.board, { pid: 777, port: 16555 });
  assert.deepEqual(j.pointer, { at: path.join(c.anchor, 'engine-path'), before: path.join(c.root, 'app', 'engine'), after: path.join(c.root, 'app', 'engine') });
  assert.deepEqual(j.presentBefore, ['runtime', 'app'], 'exactly what the installed folder has');
  assert.deepEqual(j.stagedEntries, ['runtime', 'bin', 'Kosmos.exe', 'open-board.js', README, 'manifest.json', 'app']);
  assert.equal(j.previous, path.join(c.work, `previous-${INSTALLED}`));
  assert.deepEqual(spawned, [{
    file: path.join(c.anchor, 'node.exe'),
    args: [path.join(c.root, 'app', 'engine', 'win32update.js'), '--kosmos-update-apply', journalAt],
    options: { cwd: c.anchor, detached: true, stdio: 'ignore', windowsHide: true },
    journalThere: true,
  }]);
  assert.deepEqual(child.events, ['error'], 'an asynchronous spawn failure is listened for');
  assert.equal(child.unrefd, true);
  assert.equal(fs.existsSync(lockAt), false, 'the lock is free for the helper to take');
});

test('B5: a helper that cannot be started leaves the journal finished as not-started, in words', T, async () => {
  const c = freshCase();
  const r = await win32update.begin(prepareOpts(c, site(bundleZip()), {
    spawn: () => { throw Object.assign(new Error('spawn EACCES'), { code: 'EACCES' }); },
    applySeams: { log: (line) => c.log.push(line) },
  }));
  assert.equal(r.ok, false);
  assert.match(r.because, /the update helper could not be started \(spawn EACCES\)/);
  const j = readJson(path.join(c.anchor, JOURNAL_NAME));
  assert.equal(j.finished, true);
  assert.equal(j.outcome, 'not-started');
  const status = readJson(path.join(c.anchor, 'update-status.json'));
  assert.equal(status.sentence, `The update did not take. Kosmos is still on 0.6.55. If Kosmos does not come back by itself, double-click Kosmos.exe in ${c.root}.`);
  assert.match(status.because, /could not be started/);
  assert.equal(fs.existsSync(path.join(c.root, 'bin')), false, 'nothing moved');
});

test('B5: an earlier unfinished update starts the resume helper from the OLD build, and refuses the new one in words', T, async () => {
  const c = freshCase();
  seedUnfinishedJournal(c, 'moving-in');
  const spawned = [];
  const s = site(bundleZip());
  const r = await win32update.begin(prepareOpts(c, s, { spawn: (file, args, options) => { spawned.push({ file, args, options }); return fakeChild(); } }));
  assert.equal(r.ok, false);
  assert.match(r.because, /an earlier update to 0\.6\.60 has not finished, so Kosmos is finishing it now, or putting 0\.6\.55 back\. Try again in a minute/);
  assert.deepEqual(s.urls, [], 'no new download');
  const journalAt = path.join(c.anchor, JOURNAL_NAME);
  assert.deepEqual(spawned, [{
    file: path.join(c.anchor, 'node.exe'),
    args: [path.join(c.root, 'app', 'engine', 'win32update.js'), '--kosmos-update-recover', journalAt],
    options: { cwd: c.anchor, detached: true, stdio: 'ignore', windowsHide: true },
  }]);
  /* After H3 moved `app`, the old build's code is in previous-<from>, and that one is started. */
  const previousEngine = path.join(c.work, `previous-${INSTALLED}`, 'app', 'engine');
  fs.mkdirSync(previousEngine, { recursive: true });
  fs.writeFileSync(path.join(previousEngine, 'win32apply.js'), '// the old updater, moved');
  spawned.length = 0;
  await win32update.begin(prepareOpts(c, s, { spawn: (file, args) => { spawned.push(args[0]); return fakeChild(); } }));
  assert.deepEqual(spawned, [path.join(previousEngine, 'win32update.js')]);
  /* And a process that never armed live execution starts nothing. */
  spawned.length = 0;
  const off = await win32update.begin(prepareOpts(c, s, { liveExecutionAllowed: () => false, spawn: () => { spawned.push('x'); return fakeChild(); } }))
    .catch((e) => ({ threw: e.message }));
  assert.match(off.threw, /tried to execute "begin --root/);
  assert.deepEqual(spawned, []);
});

test('B5: a Kosmos too old to carry the helper is refused before anything is downloaded', T, async () => {
  const c = freshCase();
  fs.rmSync(path.join(c.root, 'app', 'engine', 'win32apply.js'));
  const s = site(bundleZip());
  const r = await win32update.begin(prepareOpts(c, s, { spawn: () => assert.fail('nothing may be started') }));
  assert.equal(r.ok, false);
  assert.match(r.because, /is too old to install an update by itself/);
  assert.deepEqual(s.urls, []);
});

test('B5: a build that is not newer is refused by begin, and no journal is written', T, async () => {
  const c = freshCase();
  const zip = bundleZip({ version: INSTALLED });
  const r = await win32update.begin(prepareOpts(c, site(zip, { pointer: pointerBody(zip, { version: INSTALLED }) }), { spawn: () => assert.fail('nothing may be started') }));
  assert.equal(r.ok, false);
  assert.match(r.because, /there is nothing newer to install/);
  assert.equal(fs.existsSync(path.join(c.anchor, JOURNAL_NAME)), false);
});

test('BUG 1: a begin() right after begin() does not cancel the update that is starting', T, async () => {
  const c = freshCase();
  const s = site(bundleZip());
  const spawned = [];
  const spawn = (file, args) => { spawned.push(args[1]); return fakeChild(); };
  const first = await win32update.begin(prepareOpts(c, s, { spawn }));
  assert.equal(first.ok, true, first.because);
  const journalAt = path.join(c.anchor, JOURNAL_NAME);
  const written = readJson(journalAt);
  const again = await win32update.begin(prepareOpts(c, s, { spawn }));
  assert.equal(again.ok, false);
  assert.equal(again.because, 'an update to 0.6.60 is starting now. Try again in a minute');
  assert.deepEqual(spawned, ['--kosmos-update-apply'], 'no resume helper was started against it');
  assert.deepEqual(readJson(journalAt), written, 'the update that is starting is untouched');
  /* Past the grace the same journal has no helper coming, and the resume helper is started for it. */
  const grace = require('./win32apply').STAGED_HELPER_STARTUP_GRACE_MS;
  const later = await win32update.begin(prepareOpts(c, s, { spawn, now: () => Date.parse(written.createdAt) + grace + 1 }));
  assert.match(later.because, /has not finished, so Kosmos is finishing it now/);
  assert.deepEqual(spawned, ['--kosmos-update-apply', '--kosmos-update-recover']);
});

test('CONVENTION 4 and NIT 5: begin() reads a staged journal\'s age through win32apply.stagedIsYoung, so a createdAt in the future is not young', T, async () => {
  const c = freshCase();
  const j = seedUnfinishedJournal(c);
  fs.writeFileSync(path.join(c.anchor, JOURNAL_NAME), JSON.stringify({ ...j, createdAt: new Date(Date.now() + 60 * 60 * 1000).toISOString() }));
  const spawned = [];
  const r = await win32update.begin(prepareOpts(c, site(bundleZip()), { spawn: (file, args) => { spawned.push(args[1]); return fakeChild(); } }));
  assert.equal(r.ok, false);
  assert.match(r.because, /has not finished, so Kosmos is finishing it now/, 'a journal dated in the future has no helper starting for it');
  assert.deepEqual(spawned, ['--kosmos-update-recover']);
  assert.match(fs.readFileSync(path.join(__dirname, 'win32update.js'), 'utf8'), /apply\.stagedIsYoung\(j, now\)/, 'one reading of the grace rule');
});

test('BUG 2: begin() clears an earlier update no resumer can finish, in words, and goes on with the new one', T, async () => {
  const c = freshCase();
  seedUnfinishedJournal(c, 'moving-in');
  fs.rmSync(c.work, { recursive: true, force: true });
  const r = await win32update.begin(prepareOpts(c, site(bundleZip()), { spawn: () => fakeChild(), applySeams: { log: (line) => c.log.push(line) } }));
  assert.equal(r.ok, true, r.because);
  assert.ok(c.log.some((line) => /cleared an earlier update no resumer could finish \(abandoned: its working folder .* is gone\)/.test(line)), c.log.join('\n'));
  assert.equal(readJson(path.join(c.anchor, JOURNAL_NAME)).phase, 'staged', 'the new update\'s own journal');
  const status = readJson(path.join(c.anchor, 'update-status.json'));
  assert.equal(status.outcome, 'stuck');
  assert.match(status.sentence, /Download a fresh copy of Kosmos/);
});

test('the path guard holds for begin(): WORK and the anchor\'s journal, nothing else', T, async () => {
  const c = freshCase();
  const before = snapshot(SANDBOX, [c.work, c.anchor]);
  let r;
  const written = await recordWrites(async () => { r = await win32update.begin(prepareOpts(c, site(bundleZip()), { spawn: () => fakeChild() })); });
  assert.equal(r.ok, true, r.because);
  const journalAt = path.join(c.anchor, JOURNAL_NAME);
  assert.ok(written.length > 10, 'the control: the writes were recorded');
  assert.ok(written.includes(journalAt), 'the control: the journal is among them');
  assert.deepEqual(written.filter((p) => !under(p, c.work) && !(path.dirname(p) === c.anchor && path.basename(p).startsWith(JOURNAL_NAME))), []);
  assert.deepEqual(snapshot(SANDBOX, [c.work, c.anchor]), before);
});

/* ─── S3: the --apply CLI ─────────────────────────────────────────────────────────────────── */

test('the --apply CLI is a dry run without --yes, and writes nothing', T, () => {
  const c = freshCase();
  const env = { ...process.env, AGENT_WORKFORCE_DATA: c.env.AGENT_WORKFORCE_DATA };
  const dry = cp.spawnSync(process.execPath, [CLI, '--apply', '--root', c.root, '--base', BASE, '--port', '16555'], { encoding: 'utf8', env });
  assert.equal(dry.status, 2, dry.stderr);
  const said = JSON.parse(dry.stdout);
  assert.equal(said.dryRun, true);
  assert.equal(said.action, 'apply');
  assert.equal(said.port, 16555);
  assert.equal(said.journal, path.join(c.anchor, JOURNAL_NAME));
  assert.match(said.because, /^nothing was changed: add --yes/);
  assert.equal(fs.existsSync(c.work), false);
  assert.equal(fs.existsSync(path.join(c.anchor, JOURNAL_NAME)), false);
  for (const bad of [['--apply'], ['--apply', '--root', c.root, '--port', 'abc'], ['--apply', '--root', c.root, '--board-pid', '-3'], ['--apply', '--prepare', '--root', c.root]]) {
    const usage = cp.spawnSync(process.execPath, [CLI, ...bad], { encoding: 'utf8', env });
    assert.equal(usage.status, 64, bad.join(' '));
    assert.match(usage.stdout, /--apply --root <folder>/);
  }
});

test('the --apply CLI with --yes reads "started by its task" from the board\'s own header, with the port answering as this folder', T, async () => {
  const c = freshCase();
  const zip = bundleZip();
  const out = [];
  const seams = (identity, startedByTask) => ({
    probe: async () => ({ answering: true, identity, startedByTask }),
    /* #2986: Task Scheduler's running is true or null (null whenever it cannot be told), so the CLI
       does not ask it; the stub says null, as a real read on a German Windows would. */
    boardStatus: () => ({ known: true, registered: true, enabled: true, running: null }),
    /* #4382: never this machine's own mode file: a run computer, as these cases are written for. */
    readsConnect: () => false,
    begin: { platform: 'win32', arch: ARCH, env: c.env, fetch: site(zip).fetch, freeBytes: () => PLENTY_OF_DISK,
      runStagedNode: () => NODE_VERSION, checkSignature: () => SIGNED_KOSMOS, manifestKeys: TEST_KEYS, log: () => {}, spawn: () => fakeChild() },
  });
  const argv = ['--apply', '--root', c.root, '--base', BASE, '--port', '16555', '--world', 'default', '--yes'];
  assert.equal(await win32update.cliMain(argv, (s) => out.push(s), seams('0.6.1@default', true)), 1, 'another build answers');
  assert.match(out.join(''), /this board was not started by its Windows logon job/);
  /* The header's own answers: only an exact yes counts. */
  for (const startedByTask of [false, null, undefined, 'yes', 1]) {
    out.length = 0;
    assert.equal(await win32update.cliMain(argv, (s) => out.push(s), seams(`${INSTALLED}@default`, startedByTask)), 1, `startedByTask: ${startedByTask}`);
    assert.match(out.join(''), /this board was not started by its Windows logon job/, `startedByTask: ${startedByTask}`);
  }
  out.length = 0;
  assert.equal(await win32update.cliMain(argv, (s) => out.push(s), seams(`${INSTALLED}@default`, true)), 0, out.join(''));
  assert.equal(JSON.parse(out.join('')).journal, path.join(c.anchor, JOURNAL_NAME));
});

test('--apply --wait reports the outcome the helper records for this journal, and gives up in words', T, async () => {
  const c = freshCase();
  const j = seedUnfinishedJournal(c);
  const journalAt = path.join(c.anchor, JOURNAL_NAME);
  const statusAt = path.join(c.anchor, 'update-status.json');
  let clock = 0;
  const wait = { now: () => clock, sleep: async (ms) => { clock += ms; if (clock === 3000) fs.writeFileSync(statusAt, JSON.stringify({ outcome: 'updated', journal: j.token })); }, waitMs: 60000 };
  fs.writeFileSync(statusAt, JSON.stringify({ outcome: 'rolled-back', journal: 'an older update' }));
  assert.deepEqual(await win32update.waitForOutcome(journalAt, j.token, wait), { outcome: 'updated', journal: j.token });
  clock = 0;
  fs.rmSync(statusAt);
  const gaveUp = await win32update.waitForOutcome(journalAt, 'another token', { ...wait, sleep: async (ms) => { clock += ms; } });
  assert.equal(gaveUp.outcome, null);
  assert.match(gaveUp.because, /no outcome was recorded within 60 seconds/);
});

test('DEFAULT_BOARD_PORT is server.js\'s own default port', T, () => {
  const src = fs.readFileSync(path.join(REPO, 'server.js'), 'utf8');
  const m = /const PORT = Number\(process\.env\.PORT \|\| (\d+)\);/.exec(src);
  assert.ok(m, 'server.js no longer derives its port in the shape this pin reads');
  assert.equal(win32update.DEFAULT_BOARD_PORT, Number(m[1]));
});

/* ─── the world in the expected identity (these run last: the second boots a world) ───────── */

test('the world: without one given, the registry\'s active world, in prepare and in the CLI', T, async () => {
  const base = worlds.baseRoot(process.env);
  worlds.createWorld(base, 'Studio');
  const named = worlds.listWorlds(base).find((w) => w.id !== worlds.DEFAULT_ID).id;
  worlds.setActiveWorld(base, named);
  try {
    assert.equal(win32update.resolveWorld(null), named);
    assert.equal(win32update.resolveWorld('explicit'), 'explicit', 'an explicit world wins');
    const c = freshCase();
    const r = await win32update.prepare(prepareOpts(c, site(bundleZip()), { world: undefined }));
    assert.equal(r.expectedIdentity, `${NEXT}+${SOURCE_SHA.slice(0, 12)}@${named}`);
    const dry = cp.spawnSync(process.execPath, [CLI, '--prepare', '--root', c.root], { encoding: 'utf8' });
    assert.equal(JSON.parse(dry.stdout).world, named, 'the CLI takes the registry\'s world, not "default"');
  } finally {
    worlds.setActiveWorld(base, worlds.DEFAULT_ID);
  }
  assert.equal(win32update.resolveWorld(null), worlds.DEFAULT_ID, 'the control: the default world again');
});

test('the world: inside a board, the world that board booted into wins over the registry', T, async () => {
  const base = worlds.baseRoot(process.env);
  const named = worlds.listWorlds(base).find((w) => w.id !== worlds.DEFAULT_ID).id;
  worlds.setActiveWorld(base, named);
  /* Boot the way server.js does, on a copy of the environment so this process keeps its own. */
  require('./worldenv').bootstrapWorldEnv({ ...process.env });
  worlds.setActiveWorld(base, worlds.DEFAULT_ID);
  assert.equal(win32update.resolveWorld(null), named, 'the booted world, although the registry now says default');
  const r = await win32update.prepare(prepareOpts(freshCase(), site(bundleZip()), { world: undefined }));
  assert.equal(r.expectedIdentity, `${NEXT}+${SOURCE_SHA.slice(0, 12)}@${named}`);
});

/* ─── S5 (#3017): rollbackToPrevious ─────────────────────────────────────────────────────── */

const PREV = '0.6.50';   // the kept previous build, older than the installed 0.6.55

/** Lay a whole build (every required entry) into a directory, the shape a kept previous-* folder has. */
function writeDirBuild(dir, version) {
  for (const [rel, data] of Object.entries(bundleFiles({ version }))) {
    const file = path.join(dir, ...rel.split('/'));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, data);
  }
  /* The kept build's own copy of the updater, which a resumer would load; freshCase's ROOT has stubs,
     a real previous-* has the real files. Content is irrelevant to rollbackToPrevious's checks. */
  fs.writeFileSync(path.join(dir, 'app', 'engine', 'win32apply.js'), '// the kept updater');
  fs.writeFileSync(path.join(dir, 'app', 'engine', 'win32update.js'), '// the kept updater entry');
}

/** A current install (ROOT at 0.6.55) with a kept previous build (0.6.50) in WORK, ready to roll back. */
function rollbackCase(o = {}) {
  const c = freshCase();
  const prevVersion = o.prev || PREV;
  c.previousDir = path.join(c.work, `previous-${prevVersion}`);
  writeDirBuild(c.previousDir, prevVersion);
  for (const name of o.omitFromPrevious || []) fs.rmSync(path.join(c.previousDir, ...name.split('/')), { force: true });
  c.prevVersion = prevVersion;
  c.journalAt = path.join(c.anchor, JOURNAL_NAME);
  c.staged = path.join(c.work, win32update.STAGED_DIRNAME);
  return c;
}
function rollbackOpts(c, over) {
  return {
    root: c.root, platform: 'win32', env: c.env, home: os.homedir(), world: 'default', base: BASE,
    liveExecutionAllowed: () => true,
    boardTask: TASK_BOARD,
    runStagedNode: (exe) => { c.nodeRuns.push(exe); return NODE_VERSION + '\n'; },
    log: (line) => c.log.push(line),
    ...(over || {}),
  };
}

test('S5: rollbackToPrevious stages the kept build and starts the helper with a rollback journal', T, async () => {
  const c = rollbackCase();
  const spawned = [];
  const r = await win32update.rollbackToPrevious(rollbackOpts(c, {
    port: 16555, boardPid: 777,
    spawn: (file, args, options) => { spawned.push({ file, args, options }); return fakeChild(); },
  }));
  assert.equal(r.ok, true, r.because);
  assert.equal(r.version, PREV);
  assert.equal(r.from, INSTALLED);
  assert.equal(r.helperPid, 4242);
  const apply = require('./win32apply');
  const read = apply.readJournal(c.journalAt);
  assert.equal(read.state, 'unfinished');
  const j = read.journal;
  assert.equal(j.rollback, true, 'the journal is marked rollback');
  assert.equal(j.phase, 'staged');
  assert.deepEqual(j.from, { version: INSTALLED, identity: `${INSTALLED}@default` });
  assert.equal(j.to.version, PREV);
  assert.equal(j.previous, path.join(c.work, `previous-${INSTALLED}`), 'H3 will move the current build here');
  assert.equal(fs.existsSync(c.staged), true, 'the kept build is renamed into staged');
  assert.equal(fs.existsSync(c.previousDir), false, 'and its old previous-<old> name is gone');
  assert.equal(spawned.length, 1);
  assert.deepEqual(spawned[0].args, [path.join(c.root, 'app', 'engine', 'win32update.js'), '--kosmos-update-apply', c.journalAt]);
  assert.equal(spawned[0].options.detached, true);
});

test('S5: no kept previous build refuses cleanly, and nothing is staged', T, async () => {
  const c = freshCase();   // no previous-* in WORK
  const r = await win32update.rollbackToPrevious(rollbackOpts(c, { spawn: () => assert.fail('nothing may be started') }));
  assert.equal(r.ok, false);
  assert.match(r.because, /no earlier Kosmos kept to roll back to/);
  assert.equal(fs.existsSync(path.join(c.work, win32update.STAGED_DIRNAME)), false);
});

test('S5: an incomplete kept build is refused, and the kept folder is left where it is', T, async () => {
  const c = rollbackCase({ omitFromPrevious: ['bin/kosmos'] });
  const r = await win32update.rollbackToPrevious(rollbackOpts(c, { spawn: () => assert.fail('nothing may be started') }));
  assert.equal(r.ok, false);
  assert.ok(r.because.includes('incomplete (bin\\kosmos is missing)'), r.because);
  assert.equal(fs.existsSync(c.previousDir), true, 'the kept build is untouched');
  assert.equal(fs.existsSync(c.staged), false);
});

test('S5: a kept build whose node.exe does not run is refused', T, async () => {
  const c = rollbackCase();
  const r = await win32update.rollbackToPrevious(rollbackOpts(c, {
    runStagedNode: () => { throw new Error('spawn UNKNOWN'); }, spawn: () => assert.fail('nothing may be started'),
  }));
  assert.equal(r.ok, false);
  assert.match(r.because, /Node runtime inside the kept previous build did not run/);
  assert.equal(fs.existsSync(c.previousDir), true);
});

test('S5: a helper that cannot be started restores the kept build and abandons the journal', T, async () => {
  const c = rollbackCase();
  const r = await win32update.rollbackToPrevious(rollbackOpts(c, {
    spawn: () => { throw Object.assign(new Error('spawn EACCES'), { code: 'EACCES' }); },
    applySeams: { log: (line) => c.log.push(line) },
  }));
  assert.equal(r.ok, false);
  assert.match(r.because, /rollback helper could not be started/);
  assert.equal(fs.existsSync(c.previousDir), true, 'the kept build is renamed back to previous-<old> so a retry can find it');
  assert.equal(fs.existsSync(c.staged), false, 'staged is emptied back');
  const apply = require('./win32apply');
  const read = apply.readJournal(c.journalAt);
  assert.equal(read.state, 'finished');
  assert.equal(read.journal.outcome, 'not-started');
});

test('S5: a test process that never armed live execution throws rather than staging (convention 3)', T, async () => {
  /* Same shape as begin()'s live-gate test: in a node --test process refuseOrWarn THROWS (a suite that
     reached here would have spawned a real board swap); a production process WARNS and refuses with the
     LIVE_REFUSAL sentence. Here we assert the throw and that nothing was staged. */
  const c = rollbackCase();
  const off = await win32update.rollbackToPrevious(rollbackOpts(c, {
    liveExecutionAllowed: () => false, spawn: () => assert.fail('nothing may be started'),
  })).catch((e) => ({ threw: e.message }));
  assert.match(off.threw, /tried to execute "rollbackToPrevious --root/);
  assert.equal(fs.existsSync(c.previousDir), true, 'the kept build is untouched');
  assert.equal(fs.existsSync(c.staged), false);
});

/* ─── kosmos#11076: update, rollback, update leaves previous-<current> behind ─────────────── */

/** Homer's box after update, rollback, update: ROOT on INSTALLED, the older build kept, and the copy of INSTALLED the
    first rollback kept still at previous-<INSTALLED>. */
function leftoverCase(o = {}) {
  const c = rollbackCase();
  c.leftover = path.join(c.work, `previous-${INSTALLED}`);
  writeDirBuild(c.leftover, o.version || INSTALLED);
  if (o.extra) fs.writeFileSync(path.join(c.leftover, o.extra), 'not an update entry');
  return c;
}

test('kosmos#11076: a leftover copy of the build in use is cleared, so the second rollback can run', T, async () => {
  const c = leftoverCase();
  const spawned = [];
  const r = await win32update.rollbackToPrevious(rollbackOpts(c, { spawn: (file, args) => { spawned.push(args); return fakeChild(); } }));
  assert.equal(r.ok, true, r.because);
  const j = require('./win32apply').readJournal(c.journalAt).journal;
  assert.equal(j.previous, c.leftover, 'H3 keeps the build in use under the name the leftover had');
  assert.ok(typeof r.token === 'string' && r.token === j.token, 'the press cannot tell its own journal from an earlier one');
  assert.equal(fs.existsSync(c.leftover), false, 'the helper would refuse: previous-<current> is still there');
  /* Review 7: set aside, not removed on the board's thread; the next start's sweep removes it. */
  assert.equal(fs.readdirSync(c.work).filter((n) => /^removing-previous-/.test(n)).length, 1, 'the leftover was not set aside for the next sweep');
  assert.equal(fs.existsSync(c.staged), true, 'the kept build is staged');
  assert.equal(spawned.length, 1);
  assert.ok(c.log.some((l) => l === `an earlier copy of ${INSTALLED} was in ${c.leftover} (left by a past rollback): set aside; the next start removes it`), c.log.join('\n'));
});

test('kosmos#11076: a previous-<current> whose app says another version (not Kosmos <current>) is refused, and nothing is moved', T, async () => {
  const c = leftoverCase({ version: '0.6.54' });
  const r = await win32update.rollbackToPrevious(rollbackOpts(c, { spawn: () => assert.fail('nothing may be started') }));
  assert.equal(r.ok, false);
  assert.equal(r.because, `${c.leftover} is already there and Kosmos will not remove it (its app does not say it is Kosmos ${INSTALLED}). Move that folder out of the way (or delete it if nothing in it is yours), then press Roll back again`);
  assert.equal(fs.existsSync(path.join(c.leftover, 'app', 'package.json')), true, 'the folder was touched');
  assert.equal(fs.existsSync(c.previousDir), true, 'the kept build moved');
  assert.equal(fs.existsSync(c.staged), false);
});

test('kosmos#11076: a previous-<current> holding something an update never puts there is refused, untouched', T, async () => {
  const c = leftoverCase({ extra: 'notes.txt' });
  const r = await win32update.rollbackToPrevious(rollbackOpts(c, { spawn: () => assert.fail('nothing may be started') }));
  assert.equal(r.ok, false);
  assert.match(r.because, /will not remove it \(it holds something an update never puts there\)/);
  assert.equal(fs.existsSync(path.join(c.leftover, 'notes.txt')), true);
  assert.equal(fs.existsSync(c.previousDir), true);
});

test('kosmos#11076: a leftover copy a program still runs from is refused with a way out, and nothing is moved', T, async () => {
  const c = leftoverCase();
  const r = await win32update.rollbackToPrevious(rollbackOpts(c, {
    spawn: () => assert.fail('nothing may be started'),
    leftoverSeams: { held: () => 'runtime\\node.exe' },
  }));
  assert.equal(r.ok, false);
  assert.equal(r.because, `a program may still be running from an earlier copy of ${INSTALLED} in ${c.leftover} (runtime\\node.exe is in use). Restart this computer, then press Roll back again`);
  assert.equal(fs.existsSync(path.join(c.leftover, 'app', 'package.json')), true, 'a held copy was touched');
  assert.equal(fs.existsSync(c.previousDir), true, 'the kept build moved');
  assert.equal(fs.existsSync(c.staged), false);
});

test('kosmos#11076: a leftover renamed aside but not wholly removed still frees the name; the rollback runs', T, async () => {
  const c = leftoverCase();
  const r = await win32update.rollbackToPrevious(rollbackOpts(c, {
    spawn: () => fakeChild(),
    leftoverSeams: { rm: () => { throw Object.assign(new Error('EPERM'), { code: 'EPERM' }); } },
  }));
  assert.equal(r.ok, true, r.because);
  assert.equal(fs.existsSync(c.leftover), false);
  assert.equal(fs.readdirSync(c.work).filter((n) => /^removing-previous-/.test(n)).length, 1, 'the set-aside copy is left for the next sweep');
});

test('kosmos#11076 (control): with no leftover the rollback is as before, and nothing is set aside', T, async () => {
  const c = rollbackCase();
  const r = await win32update.rollbackToPrevious(rollbackOpts(c, { spawn: () => fakeChild() }));
  assert.equal(r.ok, true, r.because);
  assert.deepEqual(fs.readdirSync(c.work).filter((n) => n.startsWith('removing-')), []);
  assert.ok(!c.log.some((l) => l.includes('an earlier copy of')), 'a log line about a leftover that was not there');
});

test('S5: keptPreviousBuild picks the newest build strictly older than the running one', T, () => {
  const c = freshCase();   // ROOT at 0.6.55
  writeDirBuild(path.join(c.work, 'previous-0.6.40'), '0.6.40');
  writeDirBuild(path.join(c.work, 'previous-0.6.52'), '0.6.52');
  writeDirBuild(path.join(c.work, 'previous-0.6.99'), '0.6.99');   // newer than ROOT: never a rollback target
  const kept = win32update.keptPreviousBuild(c.root);
  assert.equal(kept.version, '0.6.52', 'the newest previous strictly older than 0.6.55');
});

test('S5: keptPreviousBuild is host-independent -- a realpath that throws does not change the answer', T, () => {
  const c = rollbackCase();
  const realNative = fs.realpathSync.native;
  fs.realpathSync.native = () => { throw Object.assign(new Error('EACCES'), { code: 'EACCES' }); };
  try {
    const kept = win32update.keptPreviousBuild(c.root);
    assert.equal(kept && kept.version, PREV, 'the kept build is still found when realpath cannot resolve');
  } finally { fs.realpathSync.native = realNative; }
});

/* ─── S5 round-2 backstop: adopt an orphaned rollback build a crash left in staged ─────────── */

/** The on-disk state a crash between concludeRollback's save(finished) and its preserve rename leaves
    (identical to the state a preserve rename that threw in finishWithoutChange leaves): a FINISHED
    rollback journal naming to.version, and a COMPLETE build of that version orphaned in staged. */
function orphanedRollbackCase() {
  const c = freshCase();                                   // ROOT at 0.6.55
  c.staged = path.join(c.work, win32update.STAGED_DIRNAME);
  writeDirBuild(c.staged, PREV);                           // the kept 0.6.50 build, stranded in staged
  const apply = require('./win32apply');
  apply.writeRollbackJournal(path.join(c.anchor, JOURNAL_NAME), {
    root: c.root, anchor: c.anchor, fromVersion: INSTALLED, fromIdentity: `${INSTALLED}@default`,
    to: { version: PREV, identity: `${PREV}@default` }, runtimeChanged: true, board: { pid: null, port: 16180 }, now: Date.now(),
  });
  const disk = readJson(path.join(c.anchor, JOURNAL_NAME)); // mark it finished, as concludeRollback's save would
  disk.finished = true; disk.outcome = 'rolled-back';
  fs.writeFileSync(path.join(c.anchor, JOURNAL_NAME), JSON.stringify(disk, null, 2) + '\n');
  c.journalAt = path.join(c.anchor, JOURNAL_NAME);
  return c;
}

test('S5 round2: a finished rollback journal + an orphaned staged build is ADOPTED, not deleted, on the next prepare', async () => {
  const c = orphanedRollbackCase();
  /* prepare adopts before it reaches the network; the download then fails, but the kept build is safe. */
  const r = await win32update.prepare(prepareOpts(c, null, { fetch: async () => { throw new Error('offline'); } }));
  assert.equal(r.ok, false, JSON.stringify(r));
  const dest = path.join(c.work, `previous-${PREV}`);
  assert.equal(fs.existsSync(dest), true, 'the orphaned rollback build was deleted instead of adopted');
  assert.equal(fs.existsSync(c.staged), false, 'staged was left behind rather than adopted');
  assert.equal((readJson(path.join(dest, 'app', 'package.json')) || {}).version, PREV, 'the adopted build is not the kept build');
  const kept = win32update.keptPreviousBuild(c.root);
  assert.equal(kept && kept.version, PREV, 'keptPreviousBuild does not re-offer the adopted build, so the button stays gone');
});

test('S5 round2: a FINISHED FORWARD journal never triggers adoption (its staged is a re-downloadable download)', async () => {
  const c = freshCase();
  c.staged = path.join(c.work, win32update.STAGED_DIRNAME);
  writeDirBuild(c.staged, PREV);
  const apply = require('./win32apply');
  /* A forward staged journal, marked finished -- NOT a rollback. */
  apply.writeStagedJournal(path.join(c.anchor, JOURNAL_NAME), {
    root: c.root, anchor: c.anchor, fromVersion: INSTALLED, fromIdentity: `${INSTALLED}@default`,
    prepared: { version: NEXT, expectedIdentity: `${NEXT}@default`, sha256: 'a'.repeat(64), runtimeChanged: true, stagedDir: c.staged },
    board: { pid: null, port: 16180 }, now: Date.now(),
  });
  const disk = readJson(path.join(c.anchor, JOURNAL_NAME)); disk.finished = true; disk.outcome = 'updated';
  fs.writeFileSync(path.join(c.anchor, JOURNAL_NAME), JSON.stringify(disk, null, 2) + '\n');
  await win32update.prepare(prepareOpts(c, null, { fetch: async () => { throw new Error('offline'); } }));
  assert.equal(fs.existsSync(path.join(c.work, `previous-${PREV}`)), false, 'a forward journal must not adopt staged as a kept build');
});

/* --- #3286: a newer Kosmos folder on this computer updates the installed copy --------------------- */

/** freshCase's ROOT as a real install carries it: a manifest naming the installed build. */
function withInstalledManifest(c, over) {
  fs.writeFileSync(path.join(c.root, 'manifest.json'), JSON.stringify({ product: 'kosmos', platform: 'win32', arch: ARCH, version: INSTALLED, source_sha: SOURCE_SHA, ...(over || {}) }));
  return c;
}
/** A newer Kosmos the person extracted somewhere else and ran. */
function downloadedBuild(c, version, o = {}) {
  const dir = o.at || path.join(c.dir, 'Downloads', 'kosmos-win-x64');
  writeDirBuild(dir, version || NEXT);
  for (const name of o.remove || []) fs.rmSync(path.join(dir, name), { recursive: true, force: true });
  return dir;
}
const OFFLINE = { fetch: async () => { throw new Error('a local update must not reach the network'); } };

test('#3286 --from: a newer Kosmos folder is staged exactly as a download is, and checked by B4, with no network and no write outside WORK', T, async () => {
  const c = withInstalledManifest(freshCase());
  const source = downloadedBuild(c);
  fs.mkdirSync(path.join(source, 'Projects', 'mine'), { recursive: true });
  fs.writeFileSync(path.join(source, 'stray.txt'), 'not part of Kosmos');
  const before = snapshot(SANDBOX, [c.work]);
  let r;
  const written = await recordWrites(async () => { r = await win32update.prepare(prepareOpts(c, null, { ...OFFLINE, source })); });
  assert.deepEqual(r, {
    ok: true, version: NEXT, sha256: null, stagedDir: path.join(c.work, 'staged'), source,
    runtimeChanged: true, expectedIdentity: `${NEXT}+${SOURCE_SHA.slice(0, 12)}@default`,
  });
  assert.deepEqual(fs.readdirSync(r.stagedDir).sort(), [...win32update.ENTRIES].sort(), 'something other than the build\'s own entries was staged');
  assert.deepEqual(c.nodeRuns, [path.join(r.stagedDir, 'runtime', 'node.exe')], 'B4 did not run the STAGED interpreter');
  assert.deepEqual(written.filter((p) => !under(p, c.work)), [], 'written outside WORK');
  assert.deepEqual(snapshot(SANDBOX, [c.work]), before, 'the source folder or the install changed');
});

test('#3286 --from refuses a build that is not newer, an incomplete one, one that overlaps the install, and too little disk; nothing is left staged', T, async () => {
  const cases = [
    [(c) => downloadedBuild(c, INSTALLED), /holds Kosmos 0\.6\.55, which is not newer than the 0\.6\.55 in/],
    [(c) => downloadedBuild(c, '0.6.50'), /holds Kosmos 0\.6\.50, which is not newer than the 0\.6\.55 in/],
    [(c) => downloadedBuild(c, NEXT, { remove: ['bin'] }), /is not a complete Kosmos for Windows, so it cannot update/],
    [(c) => downloadedBuild(c, NEXT, { at: path.join(c.root, 'newer') }), /overlap, so one cannot update the other/],
  ];
  for (const [make, pattern] of cases) {
    const c = withInstalledManifest(freshCase());
    const r = await win32update.prepare(prepareOpts(c, null, { ...OFFLINE, source: make(c) }));
    assert.equal(r.ok, false, JSON.stringify(r));
    assert.match(r.because, pattern);
    assert.equal(fs.existsSync(path.join(c.work, 'staged')), false, 'a refused update left a staged tree');
  }
  const c = withInstalledManifest(freshCase());
  const low = await win32update.prepare(prepareOpts(c, null, { ...OFFLINE, source: downloadedBuild(c), freeBytes: () => 1024 }));
  assert.match(low.because, /not enough free disk space next to your Kosmos folder: the update is .* and there is 1024 bytes free/);
  /* #3286 review, finding 3: the same version from another commit has no order, so it could be an older
     commit. It is refused (never a downgrade), and the launcher runs it from where it is. */
  const rebuilt = withInstalledManifest(freshCase(), { version: NEXT, source_sha: '1111111111111111111111111111111111111111' });
  fs.writeFileSync(path.join(rebuilt.root, 'app', 'package.json'), JSON.stringify({ version: NEXT }));
  const r = await win32update.prepare(prepareOpts(rebuilt, null, { ...OFFLINE, source: downloadedBuild(rebuilt) }));
  assert.equal(r.ok, false);
  assert.match(r.because, /holds Kosmos 0\.6\.60, which is not newer than the 0\.6\.60 in/);
});

test('#3286 --from: begin journals the local build and starts the installed copy\'s own helper, as for a download', T, async () => {
  const c = withInstalledManifest(freshCase());
  const journalAt = path.join(c.anchor, JOURNAL_NAME);
  const spawned = [];
  const r = await win32update.begin(prepareOpts(c, null, {
    ...OFFLINE, source: downloadedBuild(c), port: 16555, fromIdentity: `${INSTALLED}@default`,
    spawn: (file, args) => { spawned.push(args); return fakeChild(); },
  }));
  assert.equal(r.ok, true, r.because);
  const j = readJson(journalAt);
  assert.deepEqual(j.to, { version: NEXT, identity: `${NEXT}+${SOURCE_SHA.slice(0, 12)}@default`, sha256: null });
  assert.equal(j.previous, path.join(c.work, `previous-${INSTALLED}`), 'the installed build is not kept for the rollback');
  assert.deepEqual(spawned, [[path.join(c.root, 'app', 'engine', 'win32update.js'), '--kosmos-update-apply', journalAt]]);
});

test('#3286 --apply --from --report: the launcher reads one tagged line, and the dry run names the folder', T, async () => {
  const c = withInstalledManifest(freshCase());
  const source = downloadedBuild(c);
  const report = path.join(c.dir, 'report.txt');
  const seams = (startedByTask) => ({
    /* A real install's board names its commit too (buildIdentity reads the manifest beside runtime\node.exe). */
    probe: async () => ({ answering: true, identity: `${INSTALLED}+${SOURCE_SHA.slice(0, 12)}@default`, startedByTask }),
    boardStatus: () => ({ known: true, registered: true, enabled: true, running: null }),
    readsConnect: () => false,
    begin: { platform: 'win32', arch: ARCH, env: c.env, ...OFFLINE, freeBytes: () => PLENTY_OF_DISK, runStagedNode: () => NODE_VERSION, checkSignature: () => SIGNED_KOSMOS, manifestKeys: TEST_KEYS, log: () => {}, spawn: () => fakeChild() },
  });
  const argv = ['--apply', '--root', c.root, '--from', source, '--port', '16555', '--world', 'default', '--report', report, '--yes'];
  assert.equal(await win32update.cliMain(argv, () => {}, seams(false)), 1);
  assert.match(fs.readFileSync(report, 'utf8'), /^REFUSED this board was not started by its Windows logon job .*\r\n$/);
  const said2 = [];
  assert.equal(await win32update.cliMain(argv, (s) => said2.push(s), seams(true)), 0, said2.join(''));
  assert.equal(fs.readFileSync(report, 'utf8'), `STARTED ${c.root}\r\n`);
  const out = [];
  assert.equal(await win32update.cliMain(['--apply', '--root', c.root, '--from', source], (s) => out.push(s)), 2);
  const said = JSON.parse(out.join(''));
  assert.equal(said.source, source);
  assert.match(said.because, /stage the Kosmos in /);
});
/* --- #1765: the staged Kosmos.exe must carry the signature setup.ps1 requires of a fresh install --- */

const REAL_KOSMOS_EXE = path.join(REPO, 'tools', 'windows', 'Kosmos.exe');
/** The committed, signed launcher with one byte of its code flipped: its signature no longer matches. */
function tamperedKosmosExe() {
  const bytes = Buffer.from(fs.readFileSync(REAL_KOSMOS_EXE));
  bytes[0x400] ^= 0xff;
  return bytes;
}
/* Windows must call the committed Kosmos.exe Valid: Microsoft's root on this computer (test-support/signedkosmos.js). */
const WITH_ROOT = { ...T, timeout: 120000, skip: microsoftRootSkip() };

test('#1765: a staged Kosmos.exe Windows does not call validly signed is refused before anything staged runs, and nothing is left staged', T, async () => {
  for (const [answer, pattern] of [
    [{ ...SIGNED_KOSMOS, status: 'HashMismatch' }, /^the update's Kosmos\.exe is not validly signed \(Windows says: HashMismatch\)$/],
    [{ status: 'NotSigned', signer: '', rootThumbprint: '', chain: [] }, /^the update's Kosmos\.exe is not validly signed \(Windows says: NotSigned\)$/],
    [{ ...SIGNED_KOSMOS, signer: 'Someone Else, Inc.' }, /^the update's Kosmos\.exe is signed by 'Someone Else, Inc\.', not by Kosmos Agent Manager, Inc\.$/],
    [{ ...SIGNED_KOSMOS, rootThumbprint: '0'.repeat(40) }, /does not come from Microsoft's code-signing service for Kosmos Agent Manager, Inc\./],
  ]) {
    const c = freshCase();
    const r = await refusedWith(c, site(bundleZip()), pattern, { checkSignature: (exe) => { c.signatureChecks.push(exe); return answer; } });
    assert.deepEqual(c.signatureChecks, [path.join(c.work, 'staged', 'Kosmos.exe')], 'the check was not asked of the STAGED Kosmos.exe');
    assert.deepEqual(c.nodeRuns, [], 'the staged node.exe ran before the signature was checked');
    assertCleanedUp(c, pattern);
    assert.equal(r.ok, false);
  }
});

test('#1765: a signature Windows could not check is a refusal, never a pass', T, async () => {
  await refusedWith(freshCase(), site(bundleZip()), /^the signature of the update's Kosmos\.exe could not be checked \(spawn EACCES\)$/,
    { checkSignature: () => { throw new Error('spawn EACCES'); } });
  await refusedWith(freshCase(), site(bundleZip()), /^the signature of the update's Kosmos\.exe could not be checked \(Windows did not answer within 60 seconds\)$/,
    { checkSignature: () => { throw Object.assign(new Error('Windows did not answer in time'), { code: 'ETIMEDOUT' }); } });
  await refusedWith(freshCase(), site(bundleZip()), /^the update's Kosmos\.exe is not validly signed \(Windows says: nothing\)$/,
    { checkSignature: () => undefined });
});

test('#1765: the check is asked with the signature time limit', T, async () => {
  const c = freshCase();
  const asked = [];
  const r = await win32update.prepare(prepareOpts(c, site(bundleZip()), { checkSignature: (exe, ms) => { asked.push(ms); return SIGNED_KOSMOS; } }));
  assert.equal(r.ok, true, r.because);
  assert.deepEqual(asked, [60000]);
  assert.equal(win32update.DEFAULT_LIMITS.signatureTimeoutMs, 60000);
});

test('#1765: begin() with an unsigned update starts nothing, writes no journal, and leaves the installed Kosmos as it was', T, async () => {
  const c = freshCase();
  const before = snapshot(SANDBOX, [c.work]);
  const r = await win32update.begin(prepareOpts(c, site(bundleZip()), {
    checkSignature: () => ({ ...SIGNED_KOSMOS, status: 'HashMismatch' }),
    spawn: () => assert.fail('nothing may be started'),
  }));
  assert.equal(r.ok, false);
  assert.match(r.because, /not validly signed \(Windows says: HashMismatch\)/);
  assert.equal(fs.existsSync(path.join(c.anchor, JOURNAL_NAME)), false, 'a journal was written for an unsigned update');
  assert.deepEqual(snapshot(SANDBOX, [c.work]), before, 'the installed Kosmos changed');
});

test('#1765 --from: a newer folder whose Kosmos.exe is not signed is refused like a download', T, async () => {
  const c = withInstalledManifest(freshCase());
  await refusedWith(c, null, /signed by 'Someone Else, Inc\.'/, { ...OFFLINE, source: downloadedBuild(c), checkSignature: () => ({ ...SIGNED_KOSMOS, signer: 'Someone Else, Inc.' }) });
  assert.equal(fs.existsSync(path.join(c.work, 'staged')), false);
});

/* On this computer, Windows' own answer: no checkSignature seam, so prepare() asks Get-AuthenticodeSignature. */

test('#1765 on Windows: a download carrying the committed, signed Kosmos.exe stages; the same with one byte changed is refused', WITH_ROOT, async () => {
  const good = freshCase();
  const ok = await win32update.prepare(prepareOpts(good, site(bundleZip({ extra: { 'Kosmos.exe': fs.readFileSync(REAL_KOSMOS_EXE) } })), { checkSignature: undefined }));
  assert.equal(ok.ok, true, ok.because);
  const bad = freshCase();
  await refusedWith(bad, site(bundleZip({ extra: { 'Kosmos.exe': tamperedKosmosExe() } })), /^the update's Kosmos\.exe is not validly signed \(Windows says: HashMismatch\)$/, { checkSignature: undefined });
  assert.deepEqual(bad.nodeRuns, []);
  assertCleanedUp(bad, /HashMismatch/);
});

test('#1765 on Windows: the headless --apply --from --yes refuses an unsigned Kosmos.exe in words, and installs a signed one', WITH_ROOT, async () => {
  const c = withInstalledManifest(freshCase());
  const report = path.join(c.dir, 'report.txt');
  const seams = {
    probe: async () => ({ answering: true, identity: `${INSTALLED}+${SOURCE_SHA.slice(0, 12)}@default`, startedByTask: true }),
    boardStatus: () => ({ known: true, registered: true, enabled: true, running: null }),
    readsConnect: () => false,
    /* No checkSignature: Windows is asked. */
    begin: { platform: 'win32', arch: ARCH, env: c.env, ...OFFLINE, freeBytes: () => PLENTY_OF_DISK, runStagedNode: () => NODE_VERSION, log: () => {}, spawn: () => fakeChild() },
  };
  const unsigned = downloadedBuild(c);   // its Kosmos.exe is the stub, which carries no signature
  const before = snapshot(c.root, [c.work]);
  const argv = (source) => ['--apply', '--root', c.root, '--from', source, '--port', '16555', '--world', 'default', '--report', report, '--yes'];
  assert.equal(await win32update.cliMain(argv(unsigned), () => {}, seams), 1);
  assert.match(fs.readFileSync(report, 'utf8'), /^REFUSED the update's Kosmos\.exe is not validly signed \(Windows says: \w+\)\r\n$/);
  assert.equal(fs.existsSync(path.join(c.anchor, JOURNAL_NAME)), false);
  assert.deepEqual(snapshot(c.root, [c.work]), before, 'the installed Kosmos changed');
  const signed = downloadedBuild(c, NEXT, { at: path.join(c.dir, 'Downloads', 'signed') });
  fs.copyFileSync(REAL_KOSMOS_EXE, path.join(signed, 'Kosmos.exe'));
  assert.equal(await win32update.cliMain(argv(signed), () => {}, seams), 0);
  assert.equal(fs.readFileSync(report, 'utf8'), `STARTED ${c.root}\r\n`);
});

/* ─── #6466: the signed release manifest, checked by the installed copy ───────────────────── */

/**
 * A host that serves whatever an attacker likes: the pointer, the sidecar and the zip all agree with one
 * another (the host controls all three), and only the signed manifest is the release's own. That is the
 * case the manifest exists for: before #6466 such a host could ship any runtime\node.exe or app\ file.
 */
function hostileHost(genuineZip, servedZip) {
  const release = signedRelease(genuineZip, { version: NEXT, arch: ARCH });
  return site(servedZip, { release });
}
/** Nothing from the download ran, or was even handed to Windows; with `downloaded: false`, the zip was never fetched. */
function nothingRan(c, s, { downloaded }) {
  assert.deepEqual(c.nodeRuns, [], 'the staged node.exe never ran');
  assert.deepEqual(c.signatureChecks, [], 'nothing staged was even handed to Windows');
  if (downloaded === false) assert.equal(s.urls.some((u) => u.includes(`${zipName(NEXT)}?`) || u.endsWith('.sha256')), false, 'the zip was never fetched');
}

test('#6466: a tampered runtime\\node.exe is refused before anything is downloaded, though pointer, sidecar and zip agree', T, async () => {
  const c = freshCase();
  const s = hostileHost(bundleZip(), bundleZip({ nodeBytes: 'a node.exe that does something else' }));
  await refusedWith(c, s, /^the download does not match its signed manifest, so nothing was downloaded$/);
  nothingRan(c, s, { downloaded: false });
  assertCleanedUp(c, /does not match its signed manifest/);
});

test('#6466: a tampered app file, the connector, or the zip\'s own manifest.json is refused the same way', T, async () => {
  for (const extra of [{ 'app/server.js': '// a server that does something else' }, { 'app/bin/kosmos-tunnel.exe': 'MZ another connector' }, { 'manifest.json': '{}' }]) {
    const c = freshCase();
    const s = hostileHost(bundleZip(), bundleZip({ extra }));
    await refusedWith(c, s, /does not match its signed manifest, so nothing was downloaded/);
    nothingRan(c, s, { downloaded: false });
  }
});

test('#6466: the per-file layer: a release whose zip sha is right but a file is not is refused after the unpack, before anything runs', T, async () => {
  /* A manifest that recorded the right zip sha but a different node.exe (or a zip whose contents differ from what was
     listed) is caught by the file check, which runs before the signature check and the node.exe run. */
  const zip = bundleZip();
  const genuine = JSON.parse(signedRelease(zip, { version: NEXT, arch: ARCH }).bytes);
  assert.ok(genuine.files.some((f) => f.path === 'runtime/node.exe'), 'the manifest lists runtime/node.exe');
  const count = genuine.files.length;
  const cases = [
    [{ files: genuine.files.map((f) => (f.path === 'runtime/node.exe' ? { ...f, sha256: '1'.repeat(64) } : f)) }, /runtime\/node\.exe does not match the signed manifest/],
    [{ files: genuine.files.map((f) => (f.path === 'app/server.js' ? { ...f, sha256: '2'.repeat(64) } : f)) }, /app\/server\.js does not match the signed manifest/],
    [{ files: genuine.files.filter((f) => f.path !== 'bin/kosmos') }, new RegExp(`the update holds ${count} files, its signed manifest ${count - 1}`)],
    [{ files: [...genuine.files.filter((f) => f.path !== 'bin/kosmos'), { path: 'bin/other', sha256: '3'.repeat(64) }] }, /bin\/kosmos is not in the signed manifest/],
  ];
  for (const [over, pattern] of cases) {
    const c = freshCase();
    const s = site(zip, { release: signedRelease(zip, { version: NEXT, arch: ARCH, over }) });
    await refusedWith(c, s, pattern);
    nothingRan(c, s, {});
    assertCleanedUp(c, pattern);
  }
});

test('#6466: no signed manifest, or no signature, is refused (never waved through), and the zip is never fetched', T, async () => {
  const zip = bundleZip();
  const c1 = freshCase();
  const s1 = site(zip, { release: null });
  await refusedWith(c1, s1, /^the site publishes no signed release manifest for 0\.6\.60, so the update cannot be checked and nothing was downloaded$/);
  nothingRan(c1, s1, { downloaded: false });
  /* The manifest is there and its .sig 404s. */
  const c2 = freshCase();
  const s2 = site(zip);
  const inner2 = s2.fetch;
  s2.fetch = async (url, init) => (String(url).includes('.manifest.json.sig') ? new Response('not here', { status: 404 }) : inner2(url, init));
  await refusedWith(c2, s2, /no signed release manifest/);
  nothingRan(c2, s2, { downloaded: false });
  /* A 5xx is a refusal too, as for every other file. */
  const c3 = freshCase();
  const s3 = site(zip);
  const inner3 = s3.fetch;
  s3.fetch = async (url, init) => (String(url).includes('.manifest.json') ? new Response('busy', { status: 503 }) : inner3(url, init));
  await refusedWith(c3, s3, /the release host answered 503 for the signed release manifest/);
});

test('#6466: a manifest signed by another key, a garbage signature, or a manifest edited after signing is refused', T, async () => {
  const zip = bundleZip();
  const genuine = signedRelease(zip, { version: NEXT, arch: ARCH });
  const edited = Buffer.from(genuine.bytes.toString('utf8').replace(/"sha256": "[0-9a-f]{64}",\n "app"/, `"sha256": "${'4'.repeat(64)}",\n "app"`));
  assert.notEqual(edited.toString(), genuine.bytes.toString(), 'the control: the edit really changed the bytes');
  for (const release of [
    signedRelease(zip, { version: NEXT, arch: ARCH, key: STRANGER }),
    { bytes: genuine.bytes, sig: 'not a signature' },
    { bytes: genuine.bytes, sig: '' },
    { bytes: genuine.bytes, sig: Buffer.alloc(64).toString('base64') },
    { bytes: edited, sig: genuine.sig },
    { bytes: Buffer.from(genuine.bytes.toString('utf8') + ' '), sig: genuine.sig },
  ]) {
    const c = freshCase();
    const s = site(zip, { release });
    await refusedWith(c, s, /^the release manifest is not signed by the Kosmos release key, so nothing was downloaded$/);
    nothingRan(c, s, { downloaded: false });
  }
  /* The control: the genuine pair, served the same way, stages. */
  const ok = await win32update.prepare(prepareOpts(freshCase(), site(zip, { release: genuine })));
  assert.equal(ok.ok, true, JSON.stringify(ok));
});

test('#6466: a genuine signed manifest for another version, platform, arch or download is refused', T, async () => {
  const zip = bundleZip();
  const cases = [
    [{ version: '0.6.59' }, /^the signed manifest is for 0\.6\.59, not 0\.6\.60, so nothing was downloaded$/],
    [{ platform: 'darwin' }, /the signed manifest is for "darwin", not Windows/],
    [{ arch: 'arm64' }, /the signed manifest is for "arm64", not x64/],
    [{ artifact: 'kosmos-0.6.60-arm64.tar.gz' }, /the signed manifest names "kosmos-0\.6\.60-arm64\.tar\.gz", not kosmos-0\.6\.60-win-x64\.zip/],
    [{ files: [] }, /the signed manifest lists no files/],
  ];
  for (const [over, pattern] of cases) {
    const c = freshCase();
    const s = site(zip, { release: signedRelease(zip, { version: NEXT, arch: ARCH, over }) });
    await refusedWith(c, s, pattern);
    nothingRan(c, s, { downloaded: false });
  }
});

test('#6466: an old genuine release replayed is refused as older than the installed one', T, async () => {
  /* readOffer already refuses a pointer that is not newer; the signed manifest's own rule is the second line. */
  const manifestVerify = require('./manifest-verify');
  const zip = bundleZip({ version: '0.6.50' });
  const { bytes, sig } = signedRelease(zip, { version: '0.6.50', arch: ARCH });
  const r = manifestVerify.signedManifest({ bytes, sigText: sig, version: '0.6.50', installedVersion: INSTALLED, keys: TEST_KEYS });
  assert.equal(r.code, 1);
  assert.match(r.why, /the update is 0\.6\.50, older than the installed 0\.6\.55/);
  await refusedWith(freshCase(), site(zip, { pointer: pointerBody(zip, { version: '0.6.50' }), release: { bytes, sig } }), /nothing newer to install/);
});

test('#6466: by default the installed copy\'s OWN pinned key decides: the suites\' key is not accepted without the seam', T, async () => {
  const manifestVerify = require('./manifest-verify');
  assert.ok(manifestVerify.KEYS.length >= 1, 'a release key is pinned');
  assert.equal(manifestVerify.KEYS.includes(TEST_KEYS[0]), false);
  const c = freshCase();
  const opts = prepareOpts(c, site(bundleZip()));
  delete opts.manifestKeys;
  const r = await win32update.prepare(opts);
  assert.equal(r.ok, false);
  assert.match(r.because, /not signed by the Kosmos release key/);
  /* The control: the same site with the seam stages. */
  assert.equal((await win32update.prepare(prepareOpts(freshCase(), site(bundleZip())))).ok, true);
});

test('#6466: the capability line publish-r2.ps1 reads is in this file', T, () => {
  const { CHECKER_MARK } = require('../tools/lib/win-release-manifest');
  assert.ok(fs.readFileSync(path.join(__dirname, 'win32update.js'), 'utf8').includes(CHECKER_MARK));
});

test('#6466 ask 3 --from: a Kosmos folder holding a link where a file or folder should be is refused before anything is copied', T, async (t) => {
  const c = withInstalledManifest(freshCase());
  const source = downloadedBuild(c);
  /* A junction needs no administrator on Windows; elsewhere a directory symlink stands in. */
  const elsewhere = path.join(c.dir, 'elsewhere-bin');
  fs.cpSync(path.join(source, 'bin'), elsewhere, { recursive: true });
  fs.rmSync(path.join(source, 'bin'), { recursive: true, force: true });
  fs.symlinkSync(elsewhere, path.join(source, 'bin'), ON_WINDOWS ? 'junction' : 'dir');
  await refusedWith(c, null, /holds something that is not a plain file \(bin is not a plain file\), so it cannot update/, { ...OFFLINE, source });
  assert.deepEqual(c.nodeRuns, []);
  assert.equal(fs.existsSync(path.join(c.work, 'staged')), false, 'nothing was copied');
  /* Kosmos.exe itself as a junction (no privilege needed), pointing at a folder. A junction can only name a folder,
     so the older completeness check may refuse it first; either refusal is right here. The not-a-plain-file wording
     for Kosmos.exe is pinned by the file-link arm below, where this computer can make one. */
  const c3 = withInstalledManifest(freshCase());
  const source3 = downloadedBuild(c3);
  fs.rmSync(path.join(source3, 'Kosmos.exe'));
  fs.mkdirSync(path.join(c3.dir, 'a-folder'));
  fs.symlinkSync(path.join(c3.dir, 'a-folder'), path.join(source3, 'Kosmos.exe'), ON_WINDOWS ? 'junction' : 'dir');
  await refusedWith(c3, null, /Kosmos\.exe is not a plain file|is not a complete Kosmos for Windows/, { ...OFFLINE, source: source3 });
  assert.deepEqual(c3.nodeRuns, []);
  /* Kosmos.exe itself as a link to a real exe: a file symlink needs Developer Mode or an administrator on Windows. */
  const c2 = withInstalledManifest(freshCase());
  const source2 = downloadedBuild(c2);
  const real = path.join(c2.dir, 'real-Kosmos.exe');
  fs.renameSync(path.join(source2, 'Kosmos.exe'), real);
  try { fs.symlinkSync(real, path.join(source2, 'Kosmos.exe'), 'file'); } catch (e) { t.diagnostic(`a file link could not be made here (${e.code}); the junction arm above ran`); return; }
  await refusedWith(c2, null, /Kosmos\.exe is not a plain file/, { ...OFFLINE, source: source2 });
  assert.deepEqual(c2.nodeRuns, []);
});
