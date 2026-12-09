'use strict';
/*
 * kosmos#10274 (the unreadable-subfolder case, seen on the served 0.8.54): a file inside a subfolder Kosmos cannot open
 * is on disk, and the project's documents list left it out with nothing saying why. The list now names such folders
 * (unreadFolders, unreadFolderCount) so the page can say so, and its stamp moves when one becomes readable.
 *
 * Mode 000 refuses the owner too, except to root, which reads anything: the arms are skipped as root (and on Windows,
 * where chmod does not refuse a read). Each arm has its control: the same folder made readable again.
 *
 *   node --test server.unreaddir-10274.test.js
 */
require('./test-support/tmpscope');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const assert = require('node:assert');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-unreaddir-'));
process.env.HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-unreaddir-home-'));
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_CLAUDE_BIN = '/bin/echo';
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-unreaddir-proj-'));
process.env.AGENT_WORKFORCE_WORKERS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-unreaddir-work-'));
process.env.AGENT_WORKFORCE_LAUNCH = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-unreaddir-launch-'));

const FOLDER = fs.mkdtempSync(path.join(process.env.AGENT_WORKFORCE_PROJECTS, 'ud-'));
const LOCKED = path.join(FOLDER, 'locked');
const DEEP = path.join(FOLDER, 'open', 'shut');
/* Every folder this file makes is opened again before the temp scope removes it, or the removal cannot enter it. */
process.on('exit', () => {
  for (const d of [LOCKED, DEEP]) { try { fs.chmodSync(d, 0o755); } catch { /* gone */ } }
  try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ }
});

const SKIP = process.platform === 'win32' ? 'chmod does not refuse a read on Windows'
  : (typeof process.getuid === 'function' && process.getuid() === 0) ? 'root reads a mode-000 folder' : false;

const { start, server } = require('./server');
const projects = require('./engine/projects');

let PROJECT = null;
const base = () => `http://127.0.0.1:${server.address().port}`;
const docs = async (q = '') => {
  const r = await fetch(base() + '/api/project/' + encodeURIComponent(PROJECT) + '/documents' + q);
  assert.equal(r.status, 200);
  return r.json();
};

test.before(async () => {
  fs.writeFileSync(path.join(FOLDER, 'top.txt'), 'top');
  fs.mkdirSync(LOCKED);
  fs.writeFileSync(path.join(LOCKED, 'inside.txt'), 'inside');
  fs.mkdirSync(DEEP, { recursive: true });
  fs.writeFileSync(path.join(FOLDER, 'open', 'seen.txt'), 'seen');
  fs.writeFileSync(path.join(DEEP, 'deep.txt'), 'deep');
  PROJECT = projects.create({ name: 'Unread dirs 10274', folder: FOLDER }).id;
  await start(0);
});
test.after(() => { try { server.closeAllConnections(); server.close(); } catch { /* best effort */ } });

test('kosmos#10274: a subfolder Kosmos cannot open is named on the list, at its own depth; CONTROL: readable, it is not and its file lists', { skip: SKIP }, async () => {
  fs.chmodSync(LOCKED, 0o000);
  fs.chmodSync(DEEP, 0o000);
  let body;
  try { body = await docs('?limit=500'); } finally { fs.chmodSync(LOCKED, 0o755); fs.chmodSync(DEEP, 0o755); }
  assert.equal(body.ok, true);
  assert.deepEqual(body.unreadFolders, ['locked', 'open/shut'], 'the two unreadable folders, shallowest first, as paths in the project');
  assert.equal(body.unreadFolderCount, 2);
  assert.ok(body.names.includes('open/seen.txt') && body.names.includes('top.txt'), 'the readable files still list');
  assert.ok(!body.names.includes('locked/inside.txt'), 'the test made what it meant to: the locked file is not listed');
  const shut = body.stamp;

  const open = await docs('?limit=500');
  assert.equal(open.unreadFolders, undefined, 'CONTROL: a readable folder is not named');
  assert.equal(open.unreadFolderCount, undefined);
  assert.ok(open.names.includes('locked/inside.txt') && open.names.includes('open/shut/deep.txt'), 'CONTROL: their files list once readable');
  assert.notEqual(open.stamp, shut, 'the stamp moved, so a page that polls repaints when the folder opens');
});

test('kosmos#10274 review 1: an EMPTY unreadable folder moves the stamp when it opens (no file changes, only the note)', { skip: SKIP }, async () => {
  const EMPTY = path.join(FOLDER, 'emptyshut');
  fs.mkdirSync(EMPTY);
  fs.chmodSync(EMPTY, 0o000);
  let shut;
  try { shut = await docs('?limit=500'); } finally { fs.chmodSync(EMPTY, 0o755); }
  assert.deepEqual(shut.unreadFolders, ['emptyshut']);
  const open = await docs('?limit=500');
  assert.deepEqual(open.names, shut.names, 'the test made what it meant to: the files are the same both ways');
  assert.notEqual(open.stamp, shut.stamp, 'only the note changed, and the stamp still moved, so the page repaints it away');
  fs.rmdirSync(EMPTY);
});

test('kosmos#10274 review 2: a folder that can be listed but not entered (mode 444) is named too; CONTROL: entered, its file lists', { skip: SKIP }, async () => {
  const NOX = path.join(FOLDER, 'noenter');
  fs.mkdirSync(NOX);
  fs.writeFileSync(path.join(NOX, 'hidden.txt'), 'x');
  fs.chmodSync(NOX, 0o444);
  let shut;
  try { shut = await docs('?limit=500'); } finally { fs.chmodSync(NOX, 0o755); }
  assert.deepEqual(shut.unreadFolders, ['noenter'], 'named once');
  assert.ok(!shut.names.includes('noenter/hidden.txt'), 'the test made what it meant to: its file is not listed');
  const open = await docs('?limit=500');
  assert.equal(open.unreadFolders, undefined, 'CONTROL: entered, it is not named');
  assert.ok(open.names.includes('noenter/hidden.txt'));
  fs.rmSync(NOX, { recursive: true, force: true });
});

test('kosmos#10274 review 3: a folder that cannot be entered is named itself, never its children, and is not read in full', { skip: SKIP }, () => {
  /* The reviewer's case: a/ (644, only a/b/f.txt), c/ (644, c/h.txt and c/d/g.txt), e/ (000). Only a, c and e refuse. */
  const R = fs.mkdtempSync(path.join(process.env.AGENT_WORKFORCE_PROJECTS, 'r3-'));
  for (const d of ['a/b', 'c/d', 'e']) fs.mkdirSync(path.join(R, d), { recursive: true });
  fs.writeFileSync(path.join(R, 'a', 'b', 'f.txt'), 'f');
  fs.writeFileSync(path.join(R, 'c', 'h.txt'), 'h');
  fs.writeFileSync(path.join(R, 'c', 'd', 'g.txt'), 'g');
  const firstseen = require('./engine/firstseen');
  const realStamp = firstseen.stamp;
  let full = null;
  firstseen.stamp = (id, names, o) => { full = o.readInFull.slice(); return null; };   // only reads what the walk passes
  const locks = [['a', 0o644], ['c', 0o644], ['e', 0o000]];
  let out;
  try {
    for (const [d, m] of locks) fs.chmodSync(path.join(R, d), m);
    out = projects.listFiles(R, 500, { firstSeen: 'r3' });
  } finally {
    firstseen.stamp = realStamp;
    for (const [d] of locks) fs.chmodSync(path.join(R, d), 0o755);
  }
  assert.deepEqual(out.unreadFolders.slice().sort(), ['a', 'c', 'e'], 'the three that refuse, and none of their children');
  assert.equal(out.unreadFolderCount, 3);
  assert.ok(full && !full.includes('a') && !full.includes('c'), 'a folder that cannot be entered is not read in full: ' + JSON.stringify(full));
  // CONTROL: the same tree, all open, names nothing and lists every file.
  const open = projects.listFiles(R, 500);
  assert.equal(open.unreadFolders, undefined);
  assert.deepEqual(open.names.slice().sort(), ['a/b/f.txt', 'c/d/g.txt', 'c/h.txt']);
  fs.rmSync(R, { recursive: true, force: true });
});

test('kosmos#10274: the project tile (no ?limit=) names it too', { skip: SKIP }, async () => {
  fs.chmodSync(LOCKED, 0o000);
  let body;
  try { body = await docs(); } finally { fs.chmodSync(LOCKED, 0o755); }
  assert.deepEqual(body.unreadFolders, ['locked']);
  assert.equal(body.unreadFolderCount, 1);
});

test('kosmos#10274: only a permission refusal is named; a gone, passing or I/O failure is not', { skip: SKIP }, () => {
  /* Made in the engine itself: opendirSync fails for the one folder with a chosen code. CONTROL: EACCES and EPERM, the
     two the page's sentence (its permissions) is true of, are named. */
  const real = fs.opendirSync;
  const run = (code) => {
    fs.opendirSync = function (p, ...rest) {
      if (path.basename(String(p)) === 'locked') { const e = new Error(code); e.code = code; throw e; }
      return real.call(this, p, ...rest);
    };
    try { return projects.listFiles(FOLDER, 500); } finally { fs.opendirSync = real; }
  };
  assert.equal(run('ENOENT').unreadFolders, undefined, 'a vanished folder is gone, not unreadable');
  for (const code of ['ENOTDIR', 'EMFILE', 'EAGAIN', 'EIO']) assert.equal(run(code).unreadFolders, undefined, code + ' is not a permission');
  assert.deepEqual(run('EACCES').unreadFolders, ['locked'], 'CONTROL: a refused folder is named');
  assert.deepEqual(run('EPERM').unreadFolders, ['locked']);
});

test('kosmos#10274: at most 20 are named and the count is whole', () => {
  const real = fs.opendirSync;
  const many = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-unreaddir-many-'));
  for (let i = 0; i < 25; i += 1) fs.mkdirSync(path.join(many, 'd' + String(i).padStart(2, '0')));
  fs.opendirSync = function (p, ...rest) {
    if (/^d\d\d$/.test(path.basename(String(p)))) { const e = new Error('EACCES'); e.code = 'EACCES'; throw e; }
    return real.call(this, p, ...rest);
  };
  let out;
  try { out = projects.listFiles(many, 10); } finally { fs.opendirSync = real; fs.rmSync(many, { recursive: true, force: true }); }
  assert.equal(out.unreadFolders.length, 20);
  assert.equal(out.unreadFolderCount, 25);
});
