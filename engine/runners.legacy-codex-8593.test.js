'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/*
 * kosmos#8593 (measured on a board 2026-11-29): a Mac whose Codex came from Homebrew or npm, with no Codex installed
 * by Kosmos, ran that Codex for every OpenAI agent, and it was never stale, so the pin was never installed there. An
 * agent switched to gpt-6-astra ran 0.149.1 and every turn was refused ("requires a newer version of Codex"). Now a
 * Codex the person installed that is older than the pin reads stale, and install() puts the pinned copy into the
 * managed folder BESIDE it (never over it), which resolveBin then prefers.
 *
 *   node --test engine/runners.legacy-codex-8593.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

/* Sandbox every root this module reads or writes before requiring it (runners.test.js's rule). */
const SANDBOX = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'aw-runners-legacy-8593-'));
process.env.AGENT_WORKFORCE_RUNNERS_DIR = nodePath.join(SANDBOX, 'runners');
process.env.AGENT_WORKFORCE_DATA = nodePath.join(SANDBOX, 'data');
delete process.env.AGENT_WORKFORCE_CODEX_BIN;
const runners = require('./runners');
const { removeTree } = require('../test-support/remove-tree');
const { skipOnWin32 } = require('../test-support/skip-on-win32');
test.after(() => { removeTree(SANDBOX); });

const SKIP = skipOnWin32('it plants a Mac Codex (a #!/bin/sh program behind a symlink) and installs through the POSIX pipeline (/usr/bin/tar); a Windows board never resolves a Codex the person installed this way');
const PLAT = { platform: 'darwin', arch: 'arm64' };
const PIN = runners.manifestFor('openai', 'darwin', 'arm64');
const DEST = nodePath.join(SANDBOX, 'runners', 'openai');
const LEGACY = nodePath.join(SANDBOX, 'homebrew', 'bin', 'codex');

/* The npm shape, as Homebrew's node leaves it: bin/codex -> ../lib/node_modules/@openai/codex/bin/codex.js, with the
   package's package.json one folder above the launcher. `name` lets a control plant some other package. */
function plantNpm(version, name = '@openai/codex') {
  removeTree(nodePath.join(SANDBOX, 'homebrew'));
  removeTree(DEST);
  const pkg = nodePath.join(SANDBOX, 'homebrew', 'lib', 'node_modules', '@openai', 'codex');
  const launcher = nodePath.join(pkg, 'bin', 'codex.js');
  fs.mkdirSync(nodePath.dirname(launcher), { recursive: true });
  fs.writeFileSync(launcher, `#!/bin/sh\necho "codex-cli ${version} (theirs)"\n`, { mode: 0o755 });
  if (version) fs.writeFileSync(nodePath.join(pkg, 'package.json'), JSON.stringify({ name, version }));
  fs.mkdirSync(nodePath.dirname(LEGACY), { recursive: true });
  fs.symlinkSync(nodePath.relative(nodePath.dirname(LEGACY), launcher), LEGACY);
  return launcher;
}
/* Homebrew's cask shape: bin/codex -> Caskroom/codex/<version>/codex-aarch64-apple-darwin, a native binary. */
function plantCask(version) {
  removeTree(nodePath.join(SANDBOX, 'homebrew'));
  removeTree(DEST);
  const bin = nodePath.join(SANDBOX, 'homebrew', 'Caskroom', 'codex', version, 'codex-aarch64-apple-darwin');
  fs.mkdirSync(nodePath.dirname(bin), { recursive: true });
  fs.writeFileSync(bin, `#!/bin/sh\necho "codex-cli ${version} (cask)"\n`, { mode: 0o755 });
  fs.mkdirSync(nodePath.dirname(LEGACY), { recursive: true });
  fs.symlinkSync(nodePath.relative(nodePath.dirname(LEGACY), bin), LEGACY);
  return bin;
}

function tarball(version) {
  const dir = fs.mkdtempSync(nodePath.join(SANDBOX, 'fix-'));
  const bin = nodePath.join(dir, 'package', PIN.binInPackage);
  fs.mkdirSync(nodePath.dirname(bin), { recursive: true });
  fs.writeFileSync(bin, `#!/bin/sh\necho "codex-cli ${version} $1"\n`, { mode: 0o755 });
  fs.writeFileSync(nodePath.join(dir, 'package', 'package.json'), JSON.stringify({ name: '@openai/codex', version: `${version}-darwin-arm64` }));
  const tgz = nodePath.join(dir, 'fixture.tgz');
  execFileSync('/usr/bin/tar', ['-czf', tgz, '-C', dir, 'package']);
  return { tgz, integrity: 'sha512-' + crypto.createHash('sha512').update(fs.readFileSync(tgz)).digest('base64') };
}
const prove = (bin, done) => { try { done(null, execFileSync(bin, ['--version']).toString()); } catch (e) { done(e); } };
const fixtureDownload = (tgz, seen) => (url, file, j) => {
  if (seen) seen.url = url;
  const b = fs.readFileSync(tgz); j.totalBytes = b.length; j.receivedBytes = b.length; fs.writeFileSync(file, b);
  return Promise.resolve();
};
const resolve = () => runners.resolveBin('openai', { ...PLAT, legacyBin: LEGACY });

test('kosmos#8593: a Codex the person installed with npm, older than the pin, is present but stale', { skip: SKIP }, () => {
  plantNpm('0.149.1');
  const r = resolve();
  assert.equal(r.bin, LEGACY, 'it is still the one agents start on');
  assert.equal(r.present, true);
  assert.equal(r.managed, false, 'not ours');
  assert.equal(r.stale, true, 'older than the pin');
  assert.equal(r.installedVersion, '0.149.1');
  // A platform suffix reads as its version, the shape installedVersion accepts.
  plantNpm('0.149.1-darwin-arm64');
  assert.equal(resolve().installedVersion, '0.149.1');
  assert.equal(resolve().stale, true);
});

test('kosmos#8593: Homebrew\'s cask Codex, older than the pin, is stale too (its version is the Caskroom folder)', { skip: SKIP }, () => {
  plantCask('0.149.1');
  const r = resolve();
  assert.equal(r.present, true);
  assert.equal(r.managed, false);
  assert.equal(r.stale, true);
  assert.equal(r.installedVersion, '0.149.1');
});

test('kosmos#8593: install() puts the pin beside theirs, which resolveBin then prefers; theirs is untouched and no upgrade is recorded', { skip: SKIP }, async () => {
  const launcher = plantNpm('0.149.1');
  const theirs = fs.readFileSync(launcher, 'utf8');
  const { tgz, integrity } = tarball(PIN.version);
  const seen = {};
  const job = runners.install('openai', { ...PLAT, legacyBin: LEGACY, integrity, download: fixtureDownload(tgz, seen), prove });
  await job.settled;
  assert.equal(job.phase, 'installed', job.because || '');
  assert.equal(seen.url, PIN.url, 'it downloaded the pinned tarball');
  const after = resolve();
  assert.equal(after.managed, true, 'the copy Kosmos installed answers now');
  assert.notEqual(after.bin, LEGACY);
  assert.ok(!after.stale, 'at the pin');
  assert.equal(execFileSync(after.bin, ['--version']).toString().trim(), `codex-cli ${PIN.version} --version`, 'and it is the pin that runs');
  // Theirs: same link, same target, same bytes.
  assert.equal(fs.realpathSync(LEGACY), fs.realpathSync(launcher));
  assert.equal(fs.readFileSync(launcher, 'utf8'), theirs);
  // A first install is not a swap: no record for the restart sweep (it restarts only agents on a replaced managed tree).
  assert.equal(runners.upgradeStamp('openai'), null);
});

test('kosmos#8593: while that install downloads, it is not "installing" (their Codex is usable), and from the swap on it is', { skip: SKIP }, async () => {
  plantNpm('0.149.1');
  const { tgz, integrity } = tarball(PIN.version);
  let release;
  const gate = new Promise((res) => { release = res; });
  let during = null;
  let atProve = null;
  const job = runners.install('openai', { ...PLAT, legacyBin: LEGACY, integrity,
    download: async (url, file, j) => { during = runners.installing('openai'); await gate; await fixtureDownload(tgz)(url, file, j); },
    prove: (bin, done) => { atProve = runners.installing('openai'); prove(bin, done); } });
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(during, false, 'downloading beside theirs: not installing');
  assert.equal(resolve().bin, LEGACY, 'theirs still answers meanwhile');
  release();
  await job.settled;
  assert.equal(atProve, true, 'the unproven managed tree counts as installing');
  assert.equal(job.phase, 'installed', job.because || '');
});

test('kosmos#8593: a failed install beside theirs leaves theirs answering, still stale (the sweep may try again)', { skip: SKIP }, async () => {
  const launcher = plantNpm('0.149.1');
  const { tgz, integrity } = tarball(PIN.version);
  const job = runners.install('openai', { ...PLAT, legacyBin: LEGACY, integrity, download: fixtureDownload(tgz),
    prove: (bin, done) => done(new Error('does not run here')) });
  await job.settled;
  assert.equal(job.phase, 'failed', 'the failure is reported');
  const r = resolve();
  assert.equal(r.bin, LEGACY);
  assert.equal(r.present, true);
  assert.equal(r.stale, true);
  assert.equal(execFileSync(LEGACY).toString().trim(), 'codex-cli 0.149.1 (theirs)', 'and theirs still runs');
  assert.equal(fs.realpathSync(LEGACY), fs.realpathSync(launcher));
});

test('kosmos#8593 CONTROLS: theirs at the pin, newer, of unknown version, or not the Codex package, is not stale and nothing downloads', { skip: SKIP }, () => {
  const [ma, mi, pa] = PIN.version.split('.').map(Number);
  const cases = [
    ['npm at the pin', () => plantNpm(PIN.version)],
    ['npm newer', () => plantNpm(`${ma}.${mi + 1}.${pa}`)],
    ['npm with no package.json', () => plantNpm(null)],
    ['some other package', () => plantNpm('0.149.1', 'not-codex')],
    ['a prerelease (not read)', () => plantNpm('0.149.1-alpha.1')],
    ['cask at the pin', () => plantCask(PIN.version)],
  ];
  for (const [why, plant] of cases) {
    plant();
    const r = resolve();
    assert.equal(r.present, true, why);
    assert.equal(r.managed, false, why);
    assert.ok(!r.stale, `${why}: not stale`);
    let asked = false;
    const job = runners.install('openai', { ...PLAT, legacyBin: LEGACY, download: () => { asked = true; return Promise.reject(new Error('no')); }, prove });
    assert.equal(job.phase, 'installed', `${why}: answered installed`);
    assert.equal(asked, false, `${why}: nothing downloaded`);
  }
});

/* A managed tree at `version`, as install() leaves it (pkg/package.json, binary under binInPackage, the codex link). */
function plantManaged(version) {
  removeTree(DEST);
  const bin = nodePath.join(DEST, 'pkg', PIN.binInPackage);
  fs.mkdirSync(nodePath.dirname(bin), { recursive: true });
  fs.writeFileSync(bin, `#!/bin/sh\necho "codex-cli ${version} (ours)"\n`, { mode: 0o755 });
  fs.writeFileSync(nodePath.join(DEST, 'pkg', 'package.json'), JSON.stringify({ name: '@openai/codex', version: `${version}-darwin-arm64` }));
  fs.symlinkSync(nodePath.relative(DEST, bin), nodePath.join(DEST, 'codex'));
}

test('kosmos#8593: once ours is installed, a Codex the person later upgraded past it runs instead; at or below ours, ours runs', { skip: SKIP }, () => {
  const [ma, mi, pa] = PIN.version.split('.').map(Number);
  const newer = `${ma}.${mi + 1}.${pa}`;
  plantNpm(newer);
  plantManaged(PIN.version);
  const r = resolve();
  assert.equal(r.bin, LEGACY, 'theirs is newer than ours');
  assert.equal(r.managed, false);
  assert.ok(!r.stale);
  for (const [why, v] of [['the same as ours', PIN.version], ['older than ours', '0.149.1'], ['unreadable', null]]) {
    plantNpm(v);
    plantManaged(PIN.version);
    const c = resolve();
    assert.equal(c.managed, true, `${why}: ours runs`);
    assert.notEqual(c.bin, LEGACY, why);
  }
});

test('kosmos#8593 CONTROL: Windows never reads a Mac Codex as stale (its own rungs decide)', { skip: SKIP }, () => {
  plantNpm('0.149.1');
  const r = runners.resolveBin('openai', { platform: 'win32', arch: 'x64', legacyBin: LEGACY });
  assert.ok(!r.stale);
});
