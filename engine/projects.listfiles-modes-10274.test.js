'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#10274: a file on disk that Kosmos's file list shows. A report said a file readable only by its owner (mode 600)
   was left off a project's page while its 644 neighbours showed. Measured on main: the list is built from the directory
   entry and stat, and stat needs no read permission on the file, so a file's mode never decides whether it is listed.
   These tests pin that, so a later change (a read for a preview, a hash, a size) cannot start hiding a file because of
   who may read it. Kosmos must never widen a file's permissions to show it either: each test also checks the mode is
   left as it was. */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aw-modes10274-')));
const HOME = path.join(SANDBOX, 'home');
process.env.HOME = HOME;
process.env.USERPROFILE = HOME;
process.env.AGENT_WORKFORCE_HOME = HOME;
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
const test = require('node:test');
const assert = require('node:assert/strict');
const NO_POSIX_MODES = require('../test-support/skip-on-win32').skipOnWin32('it sets POSIX file modes with chmod, and Windows does not enforce them, so an owner-only file cannot be made there');
const projects = require('./projects');

fs.mkdirSync(HOME, { recursive: true });
let n = 0;
const folder = () => { n += 1; const d = path.join(SANDBOX, 'p' + n); fs.mkdirSync(d, { recursive: true }); return d; };
const put = (dir, rel, mode) => {
  const f = path.join(dir, rel);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, 'contents of ' + rel);
  fs.chmodSync(f, mode);
  return f;
};
const modeOf = (f) => fs.statSync(f).mode & 0o777;
const listed = (dir, opts) => {
  const r = projects.listFiles(dir, 50, opts);
  assert.equal(r.ok, true, 'the folder itself is readable, so the list is an answer, not a refusal: ' + JSON.stringify(r));
  return r.files.map((f) => f.name).sort();
};

test('#10274: a project lists a file readable only by its owner, beside a file everyone can read', { skip: NO_POSIX_MODES }, () => {
  const dir = folder();
  put(dir, 'everyone.txt', 0o644);   // CONTROL: the list lists files at all
  const mine = put(dir, 'owner-only.txt', 0o600);
  const deep = put(dir, 'reports/owner-only-deep.txt', 0o600);
  assert.deepEqual(listed(dir), ['everyone.txt', 'owner-only.txt', 'reports/owner-only-deep.txt']);
  assert.equal(modeOf(mine), 0o600, 'listing it must not widen its permissions');
  assert.equal(modeOf(deep), 0o600);
});

// Root reads a mode 000 file all the same (projects.test.js says the same of a 000 folder), so under root nothing in
// this test could go red for a readability filter: it is skipped there rather than left passing on nothing.
const AS_ROOT = process.getuid && process.getuid() === 0 ? 'running as root, which reads a mode 000 file, so an unreadable file cannot be made' : false;
test('#10274: a file nobody may read (mode 000) is still listed after its hash is tried, not left out silently', { skip: NO_POSIX_MODES || AS_ROOT }, async () => {
  const filehash = require('./filehash');
  filehash._resetForTest();
  filehash._settleForTest(0);   // hash at once, as the Files routes do once a file has settled
  const tried = [];
  filehash._onHashedForTest((p) => tried.push(p));   // called for every job, a failed one too
  const dir = folder();
  put(dir, 'everyone.txt', 0o644);
  const locked = put(dir, 'locked.txt', 0o000);
  try {
    // With fingerprints asked, as the Files routes ask. The first list queues both hashes; wait until they have run.
    projects.listFiles(dir, 50, { fingerprint: true });
    for (let i = 0; i < 100 && !filehash._idleForTest(); i++) await new Promise((r) => setTimeout(r, 20));
    assert.equal(filehash._idleForTest(), true, 'the queued hashes finished');
    assert.ok(tried.includes(locked), 'a hash of the locked file was tried: ' + JSON.stringify(tried));
    const r = projects.listFiles(dir, 50, { fingerprint: true });
    assert.equal(r.ok, true);
    const rowOf = (name) => r.files.find((f) => f.name === name);
    // CONTROL: the hash really ran, so the locked row below is a row whose hash was tried and failed.
    assert.match(String((rowOf('everyone.txt') || {}).sha256), /^[0-9a-f]{64}$/, 'the readable file was hashed: ' + JSON.stringify(r.files));
    const row = rowOf('locked.txt');
    assert.ok(row, 'the locked file is listed after its hash was tried: ' + JSON.stringify(r.files));
    assert.equal(row.size, 'contents of locked.txt'.length, 'its size comes from stat, which needs no read permission');
    assert.equal(row.sha256, undefined, 'a file we cannot read gets no fingerprint, and keeps its row');
    assert.equal(modeOf(locked), 0o000, 'listing it must not widen its permissions');
    // The second list queued the locked file again; let that run out before the mode is put back.
    for (let i = 0; i < 100 && !filehash._idleForTest(); i++) await new Promise((r2) => setTimeout(r2, 20));
    assert.equal(filehash._idleForTest(), true, 'the second hash finished before the mode is put back');
  } finally {
    fs.chmodSync(locked, 0o644);   // so the temp-dir cleanup can remove it
    filehash._onHashedForTest(null);
    filehash._resetForTest();
    filehash._settleForTest(null);
  }
});

test('#10274: an agent Files folder (flat list, fingerprints asked but no hash run yet) lists an owner-only file too', { skip: NO_POSIX_MODES }, () => {
  const dir = folder();
  put(dir, 'everyone.pdf', 0o644);
  put(dir, 'owner-only.pdf', 0o600);
  assert.deepEqual(listed(dir, { maxDepth: 0, fingerprint: true }), ['everyone.pdf', 'owner-only.pdf']);
});
