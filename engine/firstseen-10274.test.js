'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#10274: the project tile's ten are the files Kosmos first saw most recently. The report: a file copied into a
   project folder kept an old modified time, fell below the tile's ten, and nothing said so. */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aw-firstseen10274-')));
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
const projects = require('./projects');
const firstseen = require('./firstseen');
const store = require('./store');

fs.mkdirSync(HOME, { recursive: true });
let n = 0;
const folder = () => { n += 1; const d = path.join(SANDBOX, 'f' + n); fs.mkdirSync(d, { recursive: true }); return { dir: d, id: 'p' + n }; };
const RECENT = Date.parse('2026-12-06T17:00:00Z');
const OLD = new Date('2023-01-15T09:00:00Z');
const write = (dir, name, when) => { const f = path.join(dir, name); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, name); fs.utimesSync(f, when, when); return f; };
const eleven = (dir) => { for (let i = 1; i <= 11; i++) write(dir, 'recent-' + String(i).padStart(2, '0') + '.txt', new Date(RECENT + i * 1000)); };
const pause = () => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);   // a later Date.now()
const NO_POSIX_MODES = require('../test-support/skip-on-win32').skipOnWin32('it reads a POSIX file mode, which Windows does not keep');
const tile = (p) => projects.listFiles(p.dir, 10, { firstSeen: p.id });
const names = (r) => r.files.map((f) => f.name);

test.beforeEach(() => firstseen._resetForTest());

test('#10274: a file copied in with an old modified time is on the tile at the next look', () => {
  const p = folder();
  eleven(p.dir);
  const before = tile(p);   // the tile was shown once, before the copy
  assert.equal(before.ok, true);
  pause();
  write(p.dir, 'finished-report.pdf', OLD);   // cp -p, an unzip, a download that keeps the server's date
  const r = tile(p);
  assert.equal(r.total, 12, 'CONTROL: twelve in the folder, so the ten are a cut');
  assert.equal(names(r)[0], 'finished-report.pdf', 'the newcomer is first: ' + JSON.stringify(names(r)));
  assert.equal(r.files[0].modified, OLD.toISOString(), 'the row still shows its own modified time');
  // CONTROL: the same folder without the record (as View All asks) still cuts it, so the test can see the bug.
  assert.ok(!names(projects.listFiles(p.dir, 10)).includes('finished-report.pdf'));
});

test('#10274: a project\'s first listing is exactly the modified-time order it always had', () => {
  const p = folder();
  eleven(p.dir);
  write(p.dir, 'old.pdf', OLD);
  assert.deepEqual(names(tile(p)), names(projects.listFiles(p.dir, 10)));
  // and the next listing, with nothing new, is the same again
  assert.deepEqual(names(tile(p)), names(projects.listFiles(p.dir, 10)));
});

test('#10274: the record only orders: the rows and the total are the walk\'s', () => {
  const p = folder();
  eleven(p.dir);
  tile(p);
  // A record naming files that are not there, and missing ones that are, cannot add or hide a row.
  const rec = JSON.parse(fs.readFileSync(firstseen.fileFor(p.id), 'utf8'));
  rec.seen['ghost.txt'] = Date.now() + 1e9;
  delete rec.seen['recent-05.txt'];
  fs.writeFileSync(firstseen.fileFor(p.id), JSON.stringify(rec));
  firstseen._resetForTest();
  const r = projects.listFiles(p.dir, 50, { firstSeen: p.id });
  assert.equal(r.total, 11);
  assert.deepEqual([...names(r)].sort(), names(projects.listFiles(p.dir, 50)).sort());
  assert.ok(!names(r).includes('ghost.txt'));
});

test('#10274: a broken record falls back to the modified-time order and is left as it is', () => {
  const p = folder();
  eleven(p.dir);
  tile(p);
  write(p.dir, 'finished-report.pdf', OLD);
  fs.writeFileSync(firstseen.fileFor(p.id), '{not json');
  firstseen._resetForTest();
  const r = tile(p);
  assert.equal(r.ok, true);
  assert.deepEqual(names(r), names(projects.listFiles(p.dir, 10)), 'the old order, not an error');
  assert.equal(fs.readFileSync(firstseen.fileFor(p.id), 'utf8'), '{not json', 'a record it cannot read is not overwritten');
});

test('#10274: a walk cut short keeps the names it did not reach; a complete walk drops what is gone', () => {
  const p = folder();
  write(p.dir, 'top.txt', new Date(RECENT));
  write(p.dir, 'sub/deep.txt', new Date(RECENT));
  projects.listFiles(p.dir, 10, { firstSeen: p.id });
  const rec = () => Object.keys(JSON.parse(fs.readFileSync(firstseen.fileFor(p.id), 'utf8')).seen).sort();
  assert.deepEqual(rec(), ['sub/deep.txt', 'top.txt']);
  // A flat listing does not walk sub/, so it is not complete and must not forget sub/deep.txt.
  projects.listFiles(p.dir, 10, { firstSeen: p.id, maxDepth: 0 });
  assert.deepEqual(rec(), ['sub/deep.txt', 'top.txt']);
  fs.rmSync(path.join(p.dir, 'top.txt'));
  projects.listFiles(p.dir, 10, { firstSeen: p.id });
  assert.deepEqual(rec(), ['sub/deep.txt'], 'a complete walk drops a file that is gone');
});

test('#10274: the record is owner-only and under the store, one per project', { skip: NO_POSIX_MODES }, () => {
  const p = folder();
  eleven(p.dir);
  tile(p);
  const f = firstseen.fileFor(p.id);
  assert.ok(f.startsWith(store.ROOT + path.sep), f);
  assert.equal(fs.statSync(f).mode & 0o777, 0o600);
});

test('#10274: without firstSeen (View All, an agent\'s Files) nothing is recorded and the order is modified time', () => {
  const p = folder();
  eleven(p.dir);
  write(p.dir, 'finished-report.pdf', OLD);
  projects.listFiles(p.dir, 500);
  projects.listFiles(p.dir, 10, { maxDepth: 0 });
  assert.equal(fs.existsSync(firstseen.fileFor(p.id)), false);
});
