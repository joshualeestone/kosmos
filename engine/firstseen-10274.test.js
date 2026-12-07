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

test('#10274: a project\'s first listing is the modified-time order it always had', () => {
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

test('#10274: a broken record falls back to the modified-time order for one look, then starts again', () => {
  const p = folder();
  eleven(p.dir);
  tile(p);
  pause();
  write(p.dir, 'finished-report.pdf', OLD);
  // CONTROL: with the record intact the newcomer is first, so the fallback below is a real change of order.
  assert.equal(names(tile(p))[0], 'finished-report.pdf');
  fs.writeFileSync(firstseen.fileFor(p.id), '{not json');
  firstseen._resetForTest();
  const r = tile(p);
  assert.equal(r.ok, true);
  assert.deepEqual(names(r), names(projects.listFiles(p.dir, 10)), 'the old order, not an error');
  assert.equal(JSON.parse(fs.readFileSync(firstseen.fileFor(p.id), 'utf8')).v, 4, 'replaced by a fresh record');
  pause();
  write(p.dir, 'second-report.pdf', OLD);
  assert.equal(names(tile(p))[0], 'second-report.pdf', 'and the next newcomer is on the tile again');
});

test('#10274: a file edited in place still rises to the top, as it did before the record', () => {
  const p = folder();
  eleven(p.dir);
  write(p.dir, 'plan.md', OLD);
  tile(p);
  pause();
  for (let i = 0; i < 3; i++) write(p.dir, 'new-' + i + '.txt', new Date(RECENT - 3600e3));   // three newcomers
  tile(p);
  pause();
  const later = new Date(Date.now() + 60e3);   // set, not left to the write: a coarse file clock can lag Date.now()
  fs.writeFileSync(path.join(p.dir, 'plan.md'), 'rewritten');
  fs.utimesSync(path.join(p.dir, 'plan.md'), later, later);   // edited after the newcomers came in
  const r = names(tile(p));
  assert.equal(r[0], 'plan.md', JSON.stringify(r));
});

test('#10274: a newcomer found after a gap sits above files edited in the gap, which stay on the tile', () => {
  // Splinter's ruling: stamped when a listing runs. Stamped with the earlier look instead, ten edits in the gap would
  // hide the newcomer again, which is this card's bug.
  const p = folder();
  eleven(p.dir);
  tile(p);   // the last look before the gap
  pause();
  const edited = new Date();
  for (let i = 1; i <= 10; i++) fs.utimesSync(path.join(p.dir, 'recent-' + String(i).padStart(2, '0') + '.txt'), edited, edited);
  pause();
  write(p.dir, 'copied.pdf', OLD);   // came in after the edits, nobody looking
  pause();
  const r = names(tile(p));
  assert.equal(r[0], 'copied.pdf', JSON.stringify(r));
  assert.ok(r.includes('recent-01.txt'), 'CONTROL: the edited files are still on the tile');
});

test('#10274: a later newcomer is above a file edited before it came', () => {
  const p = folder();
  eleven(p.dir);
  tile(p);   // first look
  pause();
  const edited = new Date();
  fs.utimesSync(path.join(p.dir, 'recent-01.txt'), edited, edited);   // edited after the first look
  pause();
  write(p.dir, 'first-copy.pdf', OLD);
  tile(p);   // a saved look, after the edit
  pause();
  write(p.dir, 'second-copy.pdf', OLD);
  const r = names(tile(p));
  assert.ok(r.indexOf('second-copy.pdf') < r.indexOf('recent-01.txt'), JSON.stringify(r));
  assert.ok(r.indexOf('recent-01.txt') >= 0, 'CONTROL: the edited file is on the tile');
});

test('#10274: in a project that is only edited, a file copied in later is above the edits', () => {
  const p = folder();
  eleven(p.dir);
  tile(p);   // the last saved look
  pause();
  const edited = new Date();
  fs.utimesSync(path.join(p.dir, 'recent-01.txt'), edited, edited);   // an edit: no name changes, no save
  pause();
  tile(p);   // a look that changes nothing
  pause();
  write(p.dir, 'copied.pdf', OLD);
  const r = names(tile(p));
  assert.ok(r.indexOf('copied.pdf') >= 0 && r.indexOf('copied.pdf') < r.indexOf('recent-01.txt'), JSON.stringify(r));
});

test('#10274: a stamp ahead of the clock is pulled back and saved', () => {
  const p = folder();
  eleven(p.dir);
  tile(p);
  const f = firstseen.fileFor(p.id);
  const rec = JSON.parse(fs.readFileSync(f, 'utf8'));
  rec.seen['recent-03.txt'] = Date.now() + 3600e3;   // stamped while the clock ran an hour fast
  fs.writeFileSync(f, JSON.stringify(rec));
  firstseen._resetForTest();
  tile(p);
  assert.ok(JSON.parse(fs.readFileSync(f, 'utf8')).seen['recent-03.txt'] <= Date.now());
});

test('#10274: a record that cannot be read falls back for that look and is left as it is', { skip: NO_POSIX_MODES || (process.getuid && process.getuid() === 0 ? 'root reads a mode 000 file' : false) }, () => {
  const p = folder();
  eleven(p.dir);
  tile(p);
  pause();
  write(p.dir, 'copied.pdf', OLD);
  const f = firstseen.fileFor(p.id);
  const before = fs.readFileSync(f, 'utf8');
  fs.chmodSync(f, 0o000);
  try {
    firstseen._resetForTest();
    const r = tile(p);
    assert.deepEqual(names(r), names(projects.listFiles(p.dir, 10)), 'the modified-time order for this look');
  } finally { fs.chmodSync(f, 0o600); }
  assert.equal(fs.readFileSync(f, 'utf8'), before, 'not overwritten');
  firstseen._resetForTest();
  assert.equal(names(tile(p))[0], 'copied.pdf', 'readable again: the newcomer is on the tile');
});

test('#10274: a folder reached for the first time does not crowd the tile as new', () => {
  const p = folder();
  eleven(p.dir);
  write(p.dir, 'archive/very-old.txt', OLD);
  projects.listFiles(p.dir, 10, { firstSeen: p.id, maxDepth: 0 });   // archive/ is not read on this look
  pause();
  write(p.dir, 'finished-report.pdf', OLD);   // CONTROL: a real newcomer in a folder read before
  const r = tile(p);   // archive/ is read for the first time
  assert.equal(names(r)[0], 'finished-report.pdf', JSON.stringify(names(r)));
  assert.ok(!names(r).includes('archive/very-old.txt'), 'an old file first reached now is not new: ' + JSON.stringify(names(r)));
});

test('#10274: removing a project removes its record, so a project made again under its name starts afresh', () => {
  const dir = path.join(SANDBOX, 'made');
  fs.mkdirSync(dir, { recursive: true });
  const made = projects.create({ name: 'Report', folder: dir });
  write(dir, 'a.txt', new Date(RECENT));
  projects.listFiles(dir, 10, { firstSeen: made.id });
  assert.equal(fs.existsSync(firstseen.fileFor(made.id)), true, 'CONTROL: the record was made');
  projects.remove(made.id);
  assert.equal(fs.existsSync(firstseen.fileFor(made.id)), false);
});

test('#10274: a folder the budget cuts short is never read in full, and its absent names do not pile up', () => {
  const p = folder();
  fs.mkdirSync(path.join(p.dir, 'bulk'));
  for (let i = 0; i < 2005; i++) fs.writeFileSync(path.join(p.dir, 'bulk', String(i).padStart(4, '0') + '.txt'), 'x');   // past LIST_MAX_SCAN
  write(p.dir, 'top.txt', new Date(RECENT));
  const first = projects.listFiles(p.dir, 10, { firstSeen: p.id });
  assert.equal(first.truncated, true, 'CONTROL: the walk ran out of budget in bulk/');
  const rec = () => JSON.parse(fs.readFileSync(firstseen.fileFor(p.id), 'utf8'));
  const before = Object.keys(rec().seen).filter((k) => k.startsWith('bulk/'));
  assert.ok(before.length > 0);
  fs.rmSync(path.join(p.dir, 'bulk', before[0].slice(5)));
  projects.listFiles(p.dir, 10, { firstSeen: p.id });
  assert.ok(!rec().dirs.includes('bulk'), 'bulk/ is not recorded as read in full');
  assert.equal(rec().seen[before[0]], undefined, 'an absent name stamped 0 is dropped: it would be 0 again');
});

test('#10274: a flat look keeps a newcomer in a subfolder it did not read; a full look drops what is gone', () => {
  const p = folder();
  write(p.dir, 'top.txt', new Date(RECENT));
  write(p.dir, 'sub/deep.txt', new Date(RECENT));
  projects.listFiles(p.dir, 10, { firstSeen: p.id });
  pause();
  write(p.dir, 'sub/came-in.txt', OLD);
  projects.listFiles(p.dir, 10, { firstSeen: p.id });   // stamped: sub/ was read in full on the look before
  const rec = () => JSON.parse(fs.readFileSync(firstseen.fileFor(p.id), 'utf8')).seen;
  assert.ok(rec()['sub/came-in.txt'] > 0, 'CONTROL: the newcomer has a real stamp');
  // A flat listing does not walk sub/, so it must not forget the newcomer's stamp.
  projects.listFiles(p.dir, 10, { firstSeen: p.id, maxDepth: 0 });
  assert.ok(rec()['sub/came-in.txt'] > 0);
  fs.rmSync(path.join(p.dir, 'top.txt'));
  projects.listFiles(p.dir, 10, { firstSeen: p.id });
  assert.equal(rec()['top.txt'], undefined, 'a complete walk drops a file that is gone');
});

test('#10274: names under a folder that is gone are dropped; a folder not walked keeps its names', () => {
  const p = folder();
  write(p.dir, 'top.txt', new Date(RECENT));
  write(p.dir, 'out/run1/a.txt', new Date(RECENT));
  write(p.dir, 'keep/b.txt', new Date(RECENT));
  tile(p);
  pause();
  write(p.dir, 'out/run1/c.txt', OLD);
  write(p.dir, 'keep/came-in.txt', OLD);
  tile(p);   // both newcomers stamped: their folders were read in full on the look before
  const rec = () => JSON.parse(fs.readFileSync(firstseen.fileFor(p.id), 'utf8')).seen;
  assert.ok(rec()['out/run1/c.txt'] > 0 && rec()['keep/came-in.txt'] > 0, 'CONTROL: real stamps');
  fs.rmSync(path.join(p.dir, 'out'), { recursive: true });
  projects.listFiles(p.dir, 10, { firstSeen: p.id, maxDepth: 0 });   // only the top is read; keep/ is met, not walked
  assert.equal(rec()['out/run1/c.txt'], undefined, 'out/ is gone, so its names go');
  assert.ok(rec()['keep/came-in.txt'] > 0, 'keep/ is there, not walked: its newcomer keeps its stamp');
});

test('#10274: a project pointed at another folder starts again as a first look', () => {
  const p = folder();
  eleven(p.dir);
  tile(p);
  const other = folder();
  eleven(other.dir);
  write(other.dir, 'old.pdf', OLD);
  // The same project id, now on another folder: every name there is new to the record, but none came in since a look.
  const r = projects.listFiles(other.dir, 10, { firstSeen: p.id });
  assert.deepEqual(names(r), names(projects.listFiles(other.dir, 10)), 'the modified-time order, as a first look');
  // the native realpath, as listFiles takes it (on Windows the temp dir can be an 8.3 short name that this expands)
  assert.equal(JSON.parse(fs.readFileSync(firstseen.fileFor(p.id), 'utf8')).root, fs.realpathSync.native(other.dir));
});

// The stamp hashes the walk's rows after the sort, so an order change alone already moves it; this pins that.
test('#10274: the tile\'s stamp moves when only its order does', () => {
  const p = folder();
  eleven(p.dir);
  tile(p);
  pause();
  write(p.dir, 'finished-report.pdf', OLD);
  const a = tile(p);
  fs.writeFileSync(firstseen.fileFor(p.id), '{not json');   // the record lost: same files, the modified-time order
  firstseen._resetForTest();
  const b = tile(p);
  assert.notDeepEqual(names(a), names(b), 'CONTROL: the order changed');
  assert.notEqual(a.stamp, b.stamp);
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
