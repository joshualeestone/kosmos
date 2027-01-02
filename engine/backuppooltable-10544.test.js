'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
// kosmos#10544 poolup (plan 5.23, section 1): the chunk pool's name table file (engine/backuppooltable.js), its
// readings, its journal and compaction, and the UNKNOWN reading backupstate takes at parse.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-pooltable-10544-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
const backupkeys = require('./backupkeys');
const bs = require('./backupstate');
const pt = require('./backuppooltable');
test.after(() => fs.rmSync(SANDBOX, { recursive: true, force: true }));

const MK = 'ab'.repeat(16), MK2 = 'cd'.repeat(16);
let n = 0;
const ids = () => { n += 1; return [`o${n}`, `m${n}`]; };
const name = (i) => crypto.createHash('sha256').update(`name ${i}`).digest('hex');
const md5 = (i) => crypto.createHash('md5').update(`seal ${i}`).digest('hex');
const seal = (i, period = '2026-W52') => ({ md5: md5(i), size: 100 + i, period });
const block = (over = {}) => Object.assign(bs.forEpoch({}, '4', { memberKeyId: MK }), over);
const lines = (org, member) => fs.readFileSync(pt.fileFor(org, member), 'utf8').split('\n');
const stat = (p, extra = {}) => Object.assign({ path: p, size: 10, mtimeNs: '1798000000000000000', ctimeNs: '1798000000000000001', ino: '123456789012345678', scanKey: 'aa'.repeat(32), chunks: 1, sealedBytes: 70, names: [name(p.length)] }, extra);

test('the table sits beside the state file, owner-only, and its header names the block', async () => {
  const [org, member] = ids();
  assert.equal(pt.fileFor(org, member), bs.fileFor(org, member).replace(/\.json$/, '.pooltable'));
  const b = block();
  await pt.startTable(org, member, b);
  if (process.platform !== 'win32') assert.equal(fs.statSync(pt.fileFor(org, member)).mode & 0o777, 0o600);
  const info = await pt.readHeader(org, member);
  assert.deepEqual(info, { exists: true, header: pt.headerFor(b) });
  assert.equal(info.header.namingKeyId, backupkeys.namingKeyId(b.namingKey));
  assert.deepEqual(await pt.readHeader(...ids()), { exists: false });
});

test('every reading, in the plan\'s order', async () => {
  const [org, member] = ids();
  const b = block();
  const nk = backupkeys.namingKeyId(b.namingKey);
  const other = block();                                  // another naming key
  const none = { exists: false };
  const mine = { exists: true, header: pt.headerFor(b) };
  const theirs = { exists: true, header: pt.headerFor(other) };
  const unreadable = { exists: true, header: null };
  assert.equal(pt.reading(Object.assign({}, b, { tableKeyId: 'ef'.repeat(16) }), mine), 'MOVED', 'a recorded key that is not this one');
  assert.equal(pt.reading(Object.assign({}, b, { tableKeyId: 'ef'.repeat(16) }), none), 'MOVED');
  assert.equal(pt.reading(b, none), 'FRESH');
  assert.equal(pt.reading(b, mine), 'ADOPT', 'a crash between the file and tableKeyId');
  assert.equal(pt.reading(b, theirs), 'STRAY');
  assert.equal(pt.reading(b, unreadable), 'STRAY');
  const recorded = Object.assign({}, b, { tableKeyId: nk });
  assert.equal(pt.reading(recorded, none), 'MISSING');
  assert.equal(pt.reading(recorded, theirs), 'MISMATCH');
  assert.equal(pt.reading(recorded, unreadable), 'MISMATCH');
  assert.equal(pt.reading(Object.assign({}, recorded, { epoch: '5' }), mine), 'MISMATCH', 'another epoch in the header');
  assert.equal(pt.reading(Object.assign({}, recorded, { memberKeyId: MK2 }), mine), 'MISMATCH', 'another member in the header');
  assert.equal(pt.reading(recorded, mine), 'MATCH');
  // Against a real file.
  await pt.startTable(org, member, b);
  assert.equal(pt.reading(recorded, await pt.readHeader(org, member)), 'MATCH');
});

test('seals: added once, never replaced, at most four; a proof needs a seal it matches; a lock never moves back', async () => {
  const [org, member] = ids();
  const t = await pt.startTable(org, member, block());
  assert.equal(await t.addSeal(name(1), seal(1)), 'added');
  assert.equal(await t.addSeal(name(1), seal(1)), 'known', 'the same sealed bytes add nothing');
  assert.equal(await t.addSeal(name(1), seal(2)), 'added');
  assert.equal(await t.addSeal(name(1), seal(3)), 'added');
  assert.equal(await t.addSeal(name(1), seal(4)), 'added');
  assert.equal(await t.addSeal(name(1), seal(5)), 'full');
  assert.deepEqual(t.names.get(name(1)).seals.map((s) => s.md5), [md5(1), md5(2), md5(3), md5(4)], 'in order, none replaced');
  assert.equal(await t.prove(name(1), { md5: md5(9), size: 109, lock: 5 }), false, 'no such seal');
  assert.equal(await t.prove(name(2), { md5: md5(1), size: 101, lock: 5 }), false, 'no such name');
  assert.equal(await t.prove(name(1), { md5: md5(3), size: 103, lock: 2_000_000_000_000 }), true);
  const e = t.names.get(name(1));
  assert.deepEqual(e.seals, [], 'the proof says which object S3 holds');
  assert.equal(e.proved.md5, md5(3));
  assert.equal(e.proved.period, '2026-W52', 'it keeps its seal\'s period');
  assert.equal(await t.prove(name(1), { md5: md5(3), size: 103, lock: 1_000_000_000_000 }), false, 'an earlier lock');
  assert.equal(await t.prove(name(1), { md5: md5(3), size: 103, lock: 2_100_000_000_000 }), true, 'an extension');
  assert.equal(await t.addSeal(name(1), seal(3)), 'known', 'the proved bytes are known');
  assert.equal(await t.demote(name(1)), true);
  assert.deepEqual(t.names.get(name(1)), { seals: [seal(3)], proved: null }, 'a CANDIDATE carrying its proved seal');
  assert.equal(await t.demote(name(1)), false, 'only a PROVED name demotes');
  assert.equal(await t.drop(name(1)), true);
  assert.equal(t.names.has(name(1)), false);
  await assert.rejects(t.addSeal('zz', seal(1)), /addSeal needs/);
  await assert.rejects(t.addSeal(name(1), { md5: md5(1), size: 0, period: '2026-W52' }), /addSeal needs/);
});

test('the journal reads back what was done, and a seal is on disk when addSeal resolves', async () => {
  const [org, member] = ids();
  const b = block();
  const t = await pt.startTable(org, member, b);
  await t.addSeal(name(1), seal(1));
  assert.match(lines(org, member)[1], new RegExp(md5(1)), 'on disk before the PUT');
  await Promise.all([1, 2, 3, 4, 5, 6].map((i) => t.addSeal(name(10 + i), seal(i))));
  await t.prove(name(11), { md5: md5(1), size: 101, lock: 3_000_000_000_000 });
  await t.addSeal(name(2), seal(2, '2026-W51'));
  await t.prove(name(2), { md5: md5(2), size: 102, lock: 3_000_000_000_000 });
  await t.demote(name(2));
  await t.drop(name(12));
  for (const l of lines(org, member).slice(0, -1)) JSON.parse(l);   // every line whole
  const back = await pt.loadTable(org, member, b);
  assert.deepEqual([...back.names.entries()].sort(), [...t.names.entries()].sort());
  assert.deepEqual(back.names.get(name(2)), { seals: [seal(2, '2026-W51')], proved: null });
  assert.equal(back.names.has(name(12)), false);
});

test('a torn last line is dropped and the next append starts on a fresh line; a bad line in the middle is corrupt', async () => {
  const [org, member] = ids();
  const b = block();
  const t = await pt.startTable(org, member, b);
  await t.addSeal(name(1), seal(1));
  fs.appendFileSync(pt.fileFor(org, member), '{"t":"c","n":"' + name(2));   // a crash mid-append
  const back = await pt.loadTable(org, member, b);
  assert.deepEqual([...back.names.keys()], [name(1)], 'the torn tail is dropped');
  await back.addSeal(name(3), seal(3));
  const again = await pt.loadTable(org, member, b);
  assert.deepEqual([...again.names.keys()].sort(), [name(1), name(3)].sort(), 'the append after a torn tail is whole');
  // A line that does not parse, with a newline after it, is not a torn tail.
  fs.appendFileSync(pt.fileFor(org, member), '{"t":"c",\n');
  await assert.rejects(pt.loadTable(org, member, b), (e) => e.code === 'corrupt');
  // A record that parses but does not validate.
  const [o2, m2] = ids();
  await pt.startTable(o2, m2, b);
  fs.appendFileSync(pt.fileFor(o2, m2), JSON.stringify({ t: 'c', n: name(1), md5: 'x', size: 1, period: '2026-W52' }) + '\n');
  await assert.rejects(pt.loadTable(o2, m2, b), (e) => e.code === 'corrupt');
  // CONTROL: the same record with a good md5 loads.
  await pt.startTable(o2, m2, b);
  fs.appendFileSync(pt.fileFor(o2, m2), JSON.stringify(Object.assign({ t: 'c', n: name(1) }, seal(1))) + '\n');
  assert.equal((await pt.loadTable(o2, m2, b)).names.size, 1);
});

test('a table for another key is a mismatch, never loaded; a read error is io, never corrupt', async () => {
  const [org, member] = ids();
  const b = block();
  await pt.startTable(org, member, b);
  await assert.rejects(pt.loadTable(org, member, block()), (e) => e.code === 'mismatch');
  await assert.rejects(pt.loadTable(...ids(), b), (e) => e.code === 'io', 'a file that is gone');
  if (process.platform !== 'win32') {
    const [o2, m2] = ids();
    await pt.startTable(o2, m2, b);
    fs.chmodSync(pt.fileFor(o2, m2), 0o000);
    if (process.getuid && process.getuid() !== 0) await assert.rejects(pt.loadTable(o2, m2, b), (e) => e.code === 'io', 'EACCES owes no rotation');
    fs.chmodSync(pt.fileFor(o2, m2), 0o600);
    assert.equal((await pt.loadTable(o2, m2, b)).names.size, 0, 'control: readable again');
  }
});

test('compaction writes the table whole and atomically; a load reads it back; stat entries prune to keepPaths; a pending manifest is discarded by a load', async () => {
  const [org, member] = ids();
  const b = block();
  const t = await pt.startTable(org, member, b);
  await t.addSeal(name(1), seal(1));
  await t.addSeal(name(1), seal(2));
  await t.addSeal(name(2), seal(3));
  await t.prove(name(2), { md5: md5(3), size: 103, lock: 3_000_000_000_000 });
  await t.addSeal(name(5), seal(5));
  await t.drop(name(5));
  t.setStat(stat('/a'));
  t.setStat(stat('/b', { skipped: true }));
  t.setStat(stat('/gone'));
  t.setManifestNames([name(1), name(2)]);
  t.setPending({ manifestKey: 'k', period: '2026-W52' });
  await t.compact({ keepPaths: new Set(['/a', '/b']) });
  const l = lines(org, member);
  assert.equal(l.filter((x) => x.includes(name(5))).length, 0, 'a dropped name is gone after compaction');
  const back = await pt.loadTable(org, member, b);
  assert.deepEqual([...back.names.entries()].sort(), [...t.names.entries()].sort());
  assert.deepEqual([...back.stats.keys()].sort(), ['/a', '/b']);
  assert.equal(back.stats.get('/b').skipped, true);
  assert.deepEqual([...back.manifestNames].sort(), [name(1), name(2)].sort());
  assert.equal(back.pending, null);
  assert.equal(back.discardedPending, true);
  // Without keepPaths every entry stays.
  t.setStat(stat('/c'));
  await t.compact();
  assert.equal((await pt.loadTable(org, member, b)).stats.size, 3);
});

test('a load or compaction past its deadline fails as deadline and leaves the file as it was', async () => {
  const [org, member] = ids();
  const b = block();
  const t = await pt.startTable(org, member, b);
  for (let i = 0; i < 6000; i++) t.applySeal(name(i), seal(i));
  await t.compact();
  const before = fs.readFileSync(pt.fileFor(org, member));
  let clock = 1000;
  await assert.rejects(pt.loadTable(org, member, b, { deadlineMs: 1500, now: () => (clock += 400) }), (e) => e.code === 'deadline');
  t.applySeal(name(99999), seal(1));
  clock = 1000;
  await assert.rejects(t.compact({ deadlineMs: 1500, now: () => (clock += 400) }), (e) => e.code === 'deadline');
  assert.ok(fs.readFileSync(pt.fileFor(org, member)).equals(before), 'unchanged');
  // CONTROL: a deadline far away loads it.
  assert.equal((await pt.loadTable(org, member, b, { deadlineMs: Date.now() + 60_000 })).names.size, 6000);
});

test('a stat cache entry is whole or refused', () => {
  assert.ok(pt.statEntryOf(stat('/a')));
  assert.ok(pt.statEntryOf(stat('/a', { skipped: true, names: undefined, chunks: undefined })));
  for (const bad of [{ names: [] }, { chunks: 2 }, { scanKey: 'x' }, { mtimeNs: 5 }, { ino: '01' }, { path: '' }, { names: ['zz'] }]) {
    assert.equal(pt.statEntryOf(stat('/a', bad)), null, JSON.stringify(bad));
  }
});

/* A link at `at` to `target`. Links exist on Windows, and the link refusal is the Windows guard (O_NOFOLLOW is 0 there),
   so these tests run there too (review a2 round 15): a file symlink where the runner allows one, else a junction (to the
   target's folder: a junction needs no admin rights, and it is a link the table must refuse just the same). */
function linkAt(target, at) {
  try { fs.symlinkSync(target, at); } catch (err) {
    if (process.platform !== 'win32' || !err || err.code !== 'EPERM') throw err;
    fs.symlinkSync(path.dirname(target), at, 'junction');
  }
  assert.equal(fs.lstatSync(at).isFile(), false, 'the path is a link, not a file');
}

test('a link at the table path is never followed', async () => {
  const [org, member] = ids();
  const b = block();
  const [o2, m2] = ids();
  await pt.startTable(o2, m2, b);
  fs.mkdirSync(path.dirname(pt.fileFor(org, member)), { recursive: true });
  linkAt(pt.fileFor(o2, m2), pt.fileFor(org, member));
  assert.deepEqual(await pt.readHeader(org, member), { exists: true, header: null }, 'it reads as a header no key owns');
  await assert.rejects(pt.loadTable(org, member, b), (e) => e.code === 'corrupt');
});

test('UNKNOWN at parse: a legacy block or no block, with a table file, owes a rotation that survives the first write', async () => {
  // A legacy block (an older build rebuilt it) and a table: owed, on the block.
  const [org, member] = ids();
  const b = block();
  bs.writeState(org, member, bs.withPool({ job: {}, periods: [] }, b));
  const raw = JSON.parse(fs.readFileSync(bs.fileFor(org, member), 'utf8'));
  for (const k of bs.POOL_FIELDS) delete raw.pool[k];
  fs.writeFileSync(bs.fileFor(org, member), JSON.stringify(raw), { mode: 0o600 });
  assert.equal(bs.readState(org, member).state.pool.rotationOwed, null, 'control: no table, nothing owed');
  await pt.startTable(org, member, b);
  const r = bs.readState(org, member);
  assert.equal(r.state.pool.rotationOwed, true, 'legacy block and a table');
  bs.writeState(org, member, r.state);                     // the run's first write puts every field in
  assert.equal(bs.readState(org, member).state.pool.rotationOwed, true, 'and the write keeps it');
  // No block and a table: poolUnknown, carried onto the block forEpoch makes.
  const [o2, m2] = ids();
  bs.writeState(o2, m2, { job: {}, periods: [] });
  await pt.startTable(o2, m2, b);
  const r2 = bs.readState(o2, m2);
  assert.equal(r2.state.poolUnknown, true);
  assert.equal(bs.forEpoch(r2.state, '4', { memberKeyId: MK }).rotationOwed, true);
  bs.writeState(o2, m2, r2.state);                         // a write with no block (backuprun.js:141) cannot carry it
  assert.equal(bs.readState(o2, m2).state.poolUnknown, true, 'the next parse finds it again');
  assert.equal('poolUnknown' in JSON.parse(fs.readFileSync(bs.fileFor(o2, m2), 'utf8')), false, 'never written');
  // CONTROL: a block this build wrote, with a table, owes nothing (its readings decide at 2d).
  const [o3, m3] = ids();
  bs.writeState(o3, m3, bs.withPool({ job: {}, periods: [] }, b));
  await pt.startTable(o3, m3, b);
  assert.equal(bs.readState(o3, m3).state.pool.rotationOwed, null);
  assert.equal(bs.forEpoch({ job: {}, periods: [] }, '4', { memberKeyId: MK }).rotationOwed, null, 'no poolUnknown, nothing owed');
});

test('a change asked for while a compaction runs lands after it, and survives it (review a2 round 1 BLOCKER)', async () => {
  const [org, member] = ids();
  const b = block();
  const t = await pt.startTable(org, member, b);
  for (let i = 0; i < 12000; i++) t.applySeal(name(i), seal(i));   // enough for compaction to yield
  await t.addSeal(name(1), seal(1, '2026-W50'));
  t.applySeal(name(7), seal(7));
  await t.prove(name(7), { md5: md5(7), size: 107, lock: 3_000_000_000_000 });
  const compacting = t.compact();
  const changes = Promise.all([
    t.addSeal(name(0), seal(90000)),   // a name the compaction passes first
    t.demote(name(7)),
    t.drop(name(5)),
  ]);
  await compacting;
  assert.deepEqual(await changes, ['added', true, true]);
  const back = await pt.loadTable(org, member, b);
  assert.equal(back.names.get(name(0)).seals.length, 2, 'the seal added during compaction is on disk');
  assert.equal(back.names.get(name(7)).proved, null, 'the demotion is on disk');
  assert.equal(back.names.has(name(5)), false, 'the drop is on disk');
});

test('a failed append changes nothing in memory, a retry appends it again, and a partial write never reads as corrupt (review a2 round 1 W1)', async () => {
  const [org, member] = ids();
  const b = block();
  const t = await pt.startTable(org, member, b);
  await t.addSeal(name(1), seal(1));
  const realOpen = fs.promises.open;
  const f = pt.fileFor(org, member);
  // 1. open refused.
  fs.promises.open = async (p, ...rest) => { if (p === f) throw Object.assign(new Error('busy'), { code: 'EBUSY' }); return realOpen(p, ...rest); };
  try { await assert.rejects(t.addSeal(name(2), seal(2)), (e) => e.code === 'io'); } finally { fs.promises.open = realOpen; }
  assert.equal(t.names.has(name(2)), false, 'memory is not ahead of disk');
  assert.equal(await t.addSeal(name(2), seal(2)), 'added', 'the retry appends it');
  // 2. half a line written, then a failure.
  fs.promises.open = async (p, ...rest) => {
    const fh = await realOpen(p, ...rest);
    if (p !== f) return fh;
    const write = fh.write.bind(fh);
    fh.write = async (buf, off, len, pos) => { await write(buf, off, Math.floor(len / 2), pos); throw Object.assign(new Error('disk full'), { code: 'ENOSPC' }); };
    return fh;
  };
  try { await assert.rejects(t.addSeal(name(3), seal(3)), (e) => e.code === 'io'); } finally { fs.promises.open = realOpen; }
  assert.equal(await t.addSeal(name(4), seal(4)), 'added');
  const back = await pt.loadTable(org, member, b);
  assert.deepEqual([...back.names.keys()].sort(), [name(1), name(2), name(4)].sort(), 'the half line was cut off, not read as corrupt');
});

test('compaction keeps a seal added after a proof (review a2 round 1 W2)', async () => {
  const [org, member] = ids();
  const b = block();
  const t = await pt.startTable(org, member, b);
  await t.addSeal(name(1), seal(1));
  await t.prove(name(1), { md5: md5(1), size: 101, lock: 3_000_000_000_000 });
  await t.addSeal(name(1), seal(2));
  await t.compact();
  const back = await pt.loadTable(org, member, b);
  assert.deepEqual(back.names.get(name(1)), t.names.get(name(1)));
  assert.equal(back.names.get(name(1)).seals.length, 1);
  assert.equal(back.names.get(name(1)).proved.md5, md5(1));
});

test('the torn-tail cut counts bytes, so a multibyte path before it is kept whole; a pending manifest cannot pose as a record', async () => {
  const [org, member] = ids();
  const b = block();
  const t = await pt.startTable(org, member, b);
  t.setStat(stat('/Users/someone/Café/naïve ✓.txt'));
  t.setPending({ t: 'c', n: name(8), md5: md5(8), size: 108, period: '2026-W52' });
  await t.compact();
  fs.appendFileSync(pt.fileFor(org, member), '{"t":"c","n":"');
  const back = await pt.loadTable(org, member, b);
  assert.equal(back.names.has(name(8)), false, 'the pending fields stayed inside the pending record');
  await back.addSeal(name(9), seal(9));
  const again = await pt.loadTable(org, member, b);
  assert.ok(again.stats.has('/Users/someone/Café/naïve ✓.txt'));
  assert.ok(again.names.has(name(9)));
});

test('an append refuses a link put at the table path', async () => {
  const [org, member] = ids();
  const b = block();
  const t = await pt.startTable(org, member, b);
  const [o2, m2] = ids();
  await pt.startTable(o2, m2, b);
  fs.rmSync(pt.fileFor(org, member));
  linkAt(pt.fileFor(o2, m2), pt.fileFor(org, member));
  await assert.rejects(t.addSeal(name(1), seal(1)), (e) => e.code === 'io');
  assert.equal(fs.readFileSync(pt.fileFor(o2, m2), 'utf8').split('\n').length, 2, 'the other file was not written');
});

test('UNKNOWN with no state file at all, and when the table cannot be checked (review a2 round 2)', async () => {
  const [org, member] = ids();
  await pt.startTable(org, member, block());
  const r = bs.readState(org, member);
  assert.equal(fs.existsSync(bs.fileFor(org, member)), false, 'no state file');
  assert.equal(r.state.poolUnknown, true);
  assert.equal(bs.forEpoch(r.state, '4', { memberKeyId: MK }).rotationOwed, true);
  // CONTROL: no state file and no table owes nothing.
  assert.equal('poolUnknown' in bs.readState(...ids()).state, false);
  // An lstat that fails for another reason than ENOENT counts as a table there.
  const [o2, m2] = ids();
  const b = block();
  bs.writeState(o2, m2, bs.withPool({ job: {}, periods: [] }, b));
  const raw = JSON.parse(fs.readFileSync(bs.fileFor(o2, m2), 'utf8'));
  for (const k of bs.POOL_FIELDS) delete raw.pool[k];
  fs.writeFileSync(bs.fileFor(o2, m2), JSON.stringify(raw), { mode: 0o600 });
  const real = fs.lstatSync;
  const tf = bs.tableFileFor(o2, m2);
  fs.lstatSync = (p, ...rest) => { if (p === tf) throw Object.assign(new Error('denied'), { code: 'EACCES' }); return real(p, ...rest); };
  let owed;
  try { owed = bs.readState(o2, m2).state.pool.rotationOwed; } finally { fs.lstatSync = real; }
  assert.equal(owed, true);
  assert.equal(bs.readState(o2, m2).state.pool.rotationOwed, null, 'control: ENOENT owes nothing');
});

test('a stat entry may be dated before 1970 or have a long Windows path; setStat during a compaction keeps the new entry', async () => {
  assert.ok(pt.statEntryOf(stat('/old', { mtimeNs: '-86400000000000', ctimeNs: '-1' })));
  assert.equal(pt.statEntryOf(stat('/old', { mtimeNs: '-0' })), null);
  assert.equal(pt.statEntryOf(stat('/old', { ino: '-5' })), null, 'an inode is never negative');
  assert.ok(pt.statEntryOf(stat('C:\\' + 'a'.repeat(5000))));
  const [org, member] = ids();
  const b = block();
  const t = await pt.startTable(org, member, b);
  for (let i = 0; i < 12000; i++) t.applySeal(name(i), seal(i));
  t.setStat(stat('/pruned'));
  t.setStat(stat('/kept'));
  const c = t.compact({ keepPaths: new Set(['/kept']) });
  await new Promise((resolve) => setImmediate(resolve));   // the job has started and taken its snapshot
  t.setStat(stat('/pruned', { size: 99 }));   // replaced while the compaction runs
  await c;
  assert.equal(t.stats.get('/pruned').size, 99, 'the new entry stays in memory');
  assert.deepEqual([...(await pt.loadTable(org, member, b)).stats.keys()], ['/kept']);
});

/* A load once the path's abandoned write has settled (bounded: 2 s). */
async function settledLoad(org, member, b) {
  for (let i = 0; i < 200; i++) {
    try { return await pt.loadTable(org, member, b); } catch (e) { if (e.code !== 'deadline') throw e; }
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error('the abandoned write never settled');
}

async function fileHandleProto() {
  const fh = await fs.promises.open(__filename, 'r');
  const proto = Object.getPrototypeOf(fh);
  await fh.close();
  return proto;
}

test('extending a proof keeps a seal added after it, in memory and on disk (review a2 round 3 BLOCKER)', async () => {
  const [org, member] = ids();
  const b = block();
  const t = await pt.startTable(org, member, b);
  await t.addSeal(name(1), seal(1));
  await t.prove(name(1), { md5: md5(1), size: 101, lock: 3_000_000_000_000 });
  assert.equal(await t.addSeal(name(1), seal(2)), 'added');
  assert.equal(await t.prove(name(1), { md5: md5(1), size: 101, lock: 3_100_000_000_000 }), true, 'an extension');
  for (const e of [t.names.get(name(1)), (await pt.loadTable(org, member, b)).names.get(name(1))]) {
    assert.deepEqual(e.seals, [seal(2)], 'the later seal is kept');
    assert.equal(e.proved.lock, 3_100_000_000_000);
    assert.equal(e.proved.period, '2026-W52');
  }
  // CONTROL: proving the later seal is a new proof and clears the rest.
  assert.equal(await t.prove(name(1), { md5: md5(2), size: 102, lock: 3_200_000_000_000 }), true);
  assert.deepEqual(t.names.get(name(1)).seals, []);
});

test('a seal is flushed before addSeal resolves and a proof is not; a disk that cannot flush still takes seals (review a2 round 3)', async () => {
  const [org, member] = ids();
  const t = await pt.startTable(org, member, block());
  const proto = await fileHandleProto();
  const realSync = proto.sync;
  let syncs = 0;
  proto.sync = async function () { syncs += 1; return realSync.call(this); };
  try {
    await t.addSeal(name(1), seal(1));
    assert.equal(syncs, 1, 'the seal was flushed');
    await t.prove(name(1), { md5: md5(1), size: 101, lock: 3_000_000_000_000 });
    assert.equal(syncs, 1, 'control: a proof is not');
    proto.sync = async () => { throw Object.assign(new Error('not here'), { code: 'ENOTSUP' }); };
    assert.equal(await t.addSeal(name(2), seal(2)), 'added', 'a disk that cannot flush');
    proto.sync = async () => { throw Object.assign(new Error('bad disk'), { code: 'EIO' }); };
    await assert.rejects(t.addSeal(name(3), seal(3)), (e) => e.code === 'io', 'a flush that fails');
  } finally { proto.sync = realSync; }
  assert.equal(t.names.has(name(3)), false);
});

test('an append refuses a file replaced or shortened under the table, never writing past its end (review a2 round 3)', async () => {
  const [org, member] = ids();
  const b = block();
  const t = await pt.startTable(org, member, b);
  await t.addSeal(name(1), seal(1));
  const f = pt.fileFor(org, member);
  // Replaced by a file of the SAME size and bytes from outside this process: only the inode differs (no write count moves).
  fs.copyFileSync(f, f + '.copy');
  fs.renameSync(f + '.copy', f);
  const sameSize = fs.statSync(f).size;
  await assert.rejects(t.addSeal(name(2), seal(2)), (e) => e.code === 'io' && e.cause && e.cause.code === 'EREPLACED');
  assert.equal(fs.statSync(f).size, sameSize, 'the new file was not written');
  // Shortened in place.
  const t2 = await pt.loadTable(org, member, b);
  await t2.addSeal(name(3), seal(3));
  fs.truncateSync(f, 10);
  await assert.rejects(t2.addSeal(name(4), seal(4)), (e) => e.code === 'io');
  assert.equal(fs.statSync(f).size, 10, 'nothing written past the end');
  // CONTROL: a table on the file as it is appends.
  const [o2, m2] = ids();
  const t3 = await pt.startTable(o2, m2, b);
  assert.equal(await t3.addSeal(name(5), seal(5)), 'added');
});

test('a write that hangs past its deadline is abandoned, the table refuses every later job, and the path stays shut until it settles (review a2 rounds 3 and 4)', async () => {
  const [org, member] = ids();
  const b = block();
  const t = await pt.startTable(org, member, b);
  t.appendTimeoutMs = 500;   // room for lstat, open and stat on a slow runner; the gate holds the write itself (review a2 round 16)
  const proto = await fileHandleProto();
  const realWrite = proto.write;
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  proto.write = async function (...args) { await gate; return realWrite.apply(this, args); };   // a hung disk, released later
  try {
    await assert.rejects(t.addSeal(name(1), seal(1)), (e) => e.code === 'deadline');
    assert.equal(t.names.has(name(1)), false, 'memory is not ahead of disk');
    await assert.rejects(t.addSeal(name(2), seal(2)), (e) => e.code === 'deadline', 'later jobs are refused');
    await assert.rejects(t.compact(), (e) => e.code === 'deadline');
    await assert.rejects(pt.loadTable(org, member, b), (e) => e.code === 'deadline', 'no table opens on the path meanwhile');
    await assert.rejects(pt.startTable(org, member, b), (e) => e.code === 'deadline');
  } finally { proto.write = realWrite; release(); }
  // Settled (the released write still flushes): the issued write landed whole, and the next run loads afresh.
  const next = await settledLoad(org, member, b);
  assert.deepEqual([...next.names.keys()], [name(1)]);
  assert.equal(await next.addSeal(name(3), seal(3)), 'added');
});

test('an abandoned write that had not reached the file touches nothing when it wakes (review a2 round 4 BLOCKER 1)', async () => {
  const [org, member] = ids();
  const b = block();
  const t = await pt.startTable(org, member, b);
  t.appendTimeoutMs = 50;
  const f = pt.fileFor(org, member);
  const realLstat = fs.promises.lstat;
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  fs.promises.lstat = async (p, ...rest) => { if (p === f) await gate; return realLstat(p, ...rest); };
  try { await assert.rejects(t.addSeal(name(1), seal(1)), (e) => e.code === 'deadline'); } finally { fs.promises.lstat = realLstat; }
  release();
  const next = await settledLoad(org, member, b);
  await next.addSeal(name(4), seal(4));
  await next.addSeal(name(5), seal(5));
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
  assert.deepEqual([...(await pt.loadTable(org, member, b)).names.keys()].sort(), [name(4), name(5)].sort(), 'the next run\'s seals stand');
});

test('the size guard refuses every time, not only once (review a2 round 4 BLOCKER 2)', async () => {
  const [org, member] = ids();
  const b = block();
  const t = await pt.startTable(org, member, b);
  const f = pt.fileFor(org, member);
  fs.appendFileSync(f, JSON.stringify(Object.assign({ t: 'c', n: name(7) }, seal(7))) + '\n');   // another writer's line
  const grown = fs.readFileSync(f);
  await assert.rejects(t.addSeal(name(1), seal(1)), (e) => e.code === 'io');
  await assert.rejects(t.addSeal(name(1), seal(1)), (e) => e.code === 'io', 'the retry is refused too');
  assert.ok(fs.readFileSync(f).equals(grown), 'the other writer\'s line stands');
});

// Its own timeout: without the deadline the stalled lstat is never released, so the test must fail, not hang.
test('a load or header read on a hung disk ends as a caught deadline (review a2 round 4 W1)', { timeout: 5000 }, async () => {
  const [org, member] = ids();
  const b = block();
  await pt.startTable(org, member, b);
  const f = pt.fileFor(org, member);
  const realLstat = fs.promises.lstat;
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  fs.promises.lstat = async (p, ...rest) => { if (p === f) await gate; return realLstat(p, ...rest); };
  try {
    await assert.rejects(pt.loadTable(org, member, b, { deadlineMs: Date.now() + 50 }), (e) => e.code === 'deadline');
    await assert.rejects(pt.readHeader(org, member, { deadlineMs: Date.now() + 50 }), (e) => e.code === 'deadline');
  } finally { fs.promises.lstat = realLstat; release(); }
  assert.equal((await pt.loadTable(org, member, b, { deadlineMs: Date.now() + 60_000 })).names.size, 0, 'control');
});

test('round 5: NUL bytes from a power cut are a lost record, not corruption; a file swapped after the check is refused; a hung close is a deadline', { timeout: 10000 }, async () => {
  const [org, member] = ids();
  const b = block();
  const t = await pt.startTable(org, member, b);
  await t.addSeal(name(1), seal(1));
  fs.appendFileSync(pt.fileFor(org, member), '\u0000'.repeat(40) + JSON.stringify(Object.assign({ t: 'c', n: name(2) }, seal(2))) + '\n');
  assert.deepEqual([...(await pt.loadTable(org, member, b)).names.keys()].sort(), [name(1), name(2)].sort());
  // Swapped between lstat and open: the opened file's own stat disagrees.
  const [o2, m2] = ids();
  const t2 = await pt.startTable(o2, m2, b);
  const proto = await fileHandleProto();
  const realStat = proto.stat;
  proto.stat = async function (...a) { const st = await realStat.apply(this, a); return Object.assign(Object.create(Object.getPrototypeOf(st)), st, { ino: typeof st.ino === 'bigint' ? st.ino + 1n : st.ino + 1 }); };
  try { await assert.rejects(t2.addSeal(name(3), seal(3)), (e) => e.code === 'io'); } finally { proto.stat = realStat; }
  assert.equal(await t2.addSeal(name(3), seal(3)), 'added', 'control');
  // A close that hangs.
  const [o3, m3] = ids();
  const t3 = await pt.startTable(o3, m3, b);
  t3.appendTimeoutMs = 500;   // room for lstat, open and stat on a slow runner; the gate holds the write itself (review a2 round 16)
  // close is each handle's own property, so the handle open returns is wrapped.
  const realOpen = fs.promises.open;
  const f3 = pt.fileFor(o3, m3);
  let release;
  const gate = new Promise((r) => { release = r; });
  fs.promises.open = async (p, ...a) => {
    const fh = await realOpen(p, ...a);
    if (p !== f3) return fh;
    const close = fh.close.bind(fh);
    fh.close = async () => { await gate; return close(); };
    return fh;
  };
  try { await assert.rejects(t3.addSeal(name(4), seal(4)), (e) => e.code === 'deadline'); } finally { fs.promises.open = realOpen; release(); }
  await assert.rejects(t3.addSeal(name(5), seal(5)), (e) => e.code === 'deadline', 'retired');
  await assert.rejects(t3.drop('zz'), /drop needs a name/);
  await assert.rejects(t3.demote(5), /demote needs a name/);
});

test('round 6: a close that fails fails the write; a hung readFile is a deadline; a block dropped for a bad key with a table owes a rotation', { timeout: 10000 }, async () => {
  const [org, member] = ids();
  const b = block();
  const t = await pt.startTable(org, member, b);
  const f = pt.fileFor(org, member);
  const realOpen = fs.promises.open;
  fs.promises.open = async (p, ...a) => {
    const fh = await realOpen(p, ...a);
    if (p !== f) return fh;
    const close = fh.close.bind(fh);
    fh.close = async () => { await close(); throw Object.assign(new Error('late write error'), { code: 'EIO' }); };
    return fh;
  };
  try { await t.addSeal(name(1), seal(1)).then(() => assert.fail('the close failed'), (e) => assert.equal(e.code, 'io')); } finally { fs.promises.open = realOpen; }
  assert.equal(t.names.has(name(1)), false, 'memory did not take a write whose close failed');
  assert.equal(await t.addSeal(name(1), seal(1)), 'added', 'and the next write cuts back and lands');
  assert.equal((await pt.loadTable(org, member, b)).names.size, 1);
  // A hung readFile.
  const realRead = fs.promises.readFile;
  let release;
  const gate = new Promise((r) => { release = r; });
  fs.promises.readFile = async (p, ...a) => { if (p === f) await gate; return realRead(p, ...a); };
  try { await assert.rejects(pt.loadTable(org, member, b, { deadlineMs: Date.now() + 50 }), (e) => e.code === 'deadline'); } finally { fs.promises.readFile = realRead; release(); }
  // A block dropped for a bad key field, with a table there: UNKNOWN at parse.
  const [o2, m2] = ids();
  bs.writeState(o2, m2, bs.withPool({ job: {}, periods: [] }, b));
  const raw = JSON.parse(fs.readFileSync(bs.fileFor(o2, m2), 'utf8'));
  raw.pool.namingKeyId = 'ff'.repeat(16);
  fs.writeFileSync(bs.fileFor(o2, m2), JSON.stringify(raw), { mode: 0o600 });
  await pt.startTable(o2, m2, b);
  const r = bs.readState(o2, m2);
  assert.equal('pool' in r.state, false);
  assert.equal(r.state.poolUnknown, true);
});

test('round 7: a second table on the path refuses to write while the first one\'s write is in flight; a deadline past the timer limit races nothing', { timeout: 10000 }, async () => {
  const [org, member] = ids();
  const b = block();
  const a = await pt.startTable(org, member, b);
  const other = await pt.loadTable(org, member, b);   // two tables on one path, at the same length
  a.appendTimeoutMs = 500;   // room for lstat, open and stat on a slow runner; the gate holds the write itself (review a2 round 16)
  const proto = await fileHandleProto();
  const realWrite = proto.write;
  let release, calls = 0;
  const gate = new Promise((resolve) => { release = resolve; });
  proto.write = async function (...args) { if (++calls === 1) await gate; return realWrite.apply(this, args); };   // only A's write hangs
  try {
    await assert.rejects(a.addSeal(name(1), seal(1)), (e) => e.code === 'deadline');
    await assert.rejects(other.addSeal(name(2), seal(2)), (e) => e.code === 'deadline', 'no write lands where the hung one will');
    await assert.rejects(other.compact(), (e) => e.code === 'deadline', 'nor a compaction');
    assert.equal(other.names.has(name(2)), false);
  } finally { proto.write = realWrite; release(); }
  const next = await settledLoad(org, member, b);
  assert.deepEqual([...next.names.keys()], [name(1)], 'the hung write landed whole, alone');
  const t = await pt.loadTable(org, member, b, { deadlineMs: Date.now() + 2 ** 31 + 1000 });
  assert.deepEqual([...t.names.keys()], [name(1)], 'a far deadline is not an instant one');
});

test('round 8: a compaction never renames over a table another writer grew or replaced; a demotion and a drop are flushed', { timeout: 10000 }, async () => {
  const [org, member] = ids();
  const b = block();
  const a = await pt.startTable(org, member, b);
  const other = await pt.loadTable(org, member, b);
  assert.equal(await other.addSeal(name(1), seal(1)), 'added');
  await assert.rejects(a.compact(), (e) => e.code === 'io', 'a grown file is refused');
  assert.deepEqual([...(await pt.loadTable(org, member, b)).names.keys()], [name(1)], 'the other writer\'s seal stands');
  await pt.startTable(org, member, b);                 // the path replaced by a new table
  await assert.rejects(other.compact(), (e) => e.code === 'io', 'a replaced file is refused');
  const fresh = await pt.loadTable(org, member, b);
  const f = pt.fileFor(org, member);
  const swapped = await pt.loadTable(org, member, b);
  fs.copyFileSync(f, f + '.copy');
  fs.renameSync(f + '.copy', f);                       // the same bytes and size, another file
  await assert.rejects(swapped.compact(), (e) => e.code === 'io', 'a swapped file of the same size is refused');
  await assert.rejects(fresh.compact(), (e) => e.code === 'io');
  const owner = await pt.loadTable(org, member, b);
  await owner.compact();                               // control: the table that owns the file compacts
  assert.equal((await pt.loadTable(org, member, b)).names.size, 0);

  const t = await pt.startTable(org, member, b);
  await t.addSeal(name(2), seal(2));
  await t.prove(name(2), { md5: md5(2), size: 102, lock: 3_000_000_000_000 });
  const proto = await fileHandleProto();
  const realSync = proto.sync;
  let syncs = 0;
  proto.sync = async function () { syncs += 1; return realSync.call(this); };
  try {
    assert.equal(await t.demote(name(2)), true);
    assert.equal(syncs, 1, 'the demotion was flushed');
    assert.equal(await t.drop(name(2)), true);
    assert.equal(syncs, 2, 'the drop was flushed');
  } finally { proto.sync = realSync; }
});

test('round 9: with a torn tail, another writer\'s flushed seal is never cut or renamed away; two tables never write at once', { timeout: 10000 }, async () => {
  const b = block();
  for (const mode of ['append', 'compact']) {
    const [org, member] = ids();
    const s = await pt.startTable(org, member, b);
    await s.addSeal(name(1), seal(1));
    fs.appendFileSync(pt.fileFor(org, member), '{"t":"c","n":"ab');   // a torn tail, as a crash leaves
    const a = await pt.loadTable(org, member, b);
    const other = await pt.loadTable(org, member, b);
    assert.equal(await other.addSeal(name(2), seal(2)), 'added');
    if (mode === 'append') await assert.rejects(a.addSeal(name(3), seal(3)), (e) => e.code === 'io', 'a cut would take the other seal');
    else await assert.rejects(a.compact(), (e) => e.code === 'io', 'a rename would take the other seal');
    assert.deepEqual([...(await pt.loadTable(org, member, b)).names.keys()].sort(), [name(1), name(2)].sort(), `${mode}: every acknowledged seal stands`);
  }
  // Control: the torn tail alone is still cut and written over by the table that read it.
  const [org, member] = ids();
  const s = await pt.startTable(org, member, b);
  await s.addSeal(name(1), seal(1));
  fs.appendFileSync(pt.fileFor(org, member), '{"t":"c","n":"ab');
  const one = await pt.loadTable(org, member, b);
  assert.equal(await one.addSeal(name(3), seal(3)), 'added');
  assert.deepEqual([...(await pt.loadTable(org, member, b)).names.keys()].sort(), [name(1), name(3)].sort());

  // Two tables at one length, writing at the same moment: one queue for the path, so the second sees the first's line.
  const [o2, m2] = ids();
  const x = await pt.startTable(o2, m2, b);
  const y = await pt.loadTable(o2, m2, b);
  const proto = await fileHandleProto();
  const realWrite = proto.write;
  proto.write = async function (...args) { await new Promise((r) => setTimeout(r, 30)); return realWrite.apply(this, args); };
  let got;
  try { got = await Promise.allSettled([x.addSeal(name(4), seal(4)), y.addSeal(name(5), seal(5))]); } finally { proto.write = realWrite; }
  const added = got.filter((r) => r.status === 'fulfilled' && r.value === 'added').length;
  assert.equal(added, 1, 'only one of the two can stand');
  assert.equal((await pt.loadTable(o2, m2, b)).names.size, added, 'whatever said added is on disk');
});

test('round 10: a table another table wrote past refuses, whatever the sizes; a failed write makes the others stale too', { timeout: 10000 }, async () => {
  const b = block();
  const proof = { md5: md5(1), size: 101, lock: 3_000_000_000_000 };
  for (const mode of ['append', 'compact']) {
    const [org, member] = ids();
    const s = await pt.startTable(org, member, b);
    await s.addSeal(name(1), seal(1));
    await s.prove(name(1), proof);
    const f = pt.fileFor(org, member);
    fs.appendFileSync(f, '{"t":"p","n":"' + 'a'.repeat(400));   // a long torn tail: longer than the record the other table writes
    const a = await pt.loadTable(org, member, b);
    const other = await pt.loadTable(org, member, b);
    assert.equal(await other.addSeal(name(2), seal(2)), 'added');
    assert.ok(fs.statSync(f).size <= a.knownEnd, 'the size alone looks like a torn tail to the first table');
    if (mode === 'append') await assert.rejects(a.addSeal(name(3), seal(3)), (e) => e.code === 'io' && e.cause && e.cause.code === 'ESTALE');
    else await assert.rejects(a.compact(), (e) => e.code === 'io' && e.cause && e.cause.code === 'ESTALE');
    assert.equal((await pt.loadTable(org, member, b)).names.has(name(2)), true, `${mode}: the acknowledged seal stands`);
  }
  // A failed write that touched the file: every other table on the path is stale; the writer itself goes on.
  const [org, member] = ids();
  await pt.startTable(org, member, b);
  const a = await pt.loadTable(org, member, b);
  const other = await pt.loadTable(org, member, b);
  const proto = await fileHandleProto();
  const realWrite = proto.write;
  proto.write = async () => { throw Object.assign(new Error('full'), { code: 'ENOSPC' }); };
  try { await assert.rejects(a.addSeal(name(4), seal(4)), (e) => e.code === 'io'); } finally { proto.write = realWrite; }
  await assert.rejects(other.addSeal(name(5), seal(5)), (e) => e.cause && e.cause.code === 'ESTALE');
  assert.equal(await a.addSeal(name(4), seal(4)), 'added', 'control: the table that wrote retries');
  assert.deepEqual([...(await pt.loadTable(org, member, b)).names.keys()], [name(4)]);
});

test('round 11: a start waits for a write in flight on the path; the new table writes and the old one is stale', { timeout: 10000 }, async () => {
  const [org, member] = ids();
  const b = block();
  const a = await pt.startTable(org, member, b);
  const proto = await fileHandleProto();
  const realWrite = proto.write;
  const f = pt.fileFor(org, member);
  let replacedUnder = null;
  proto.write = async function (...args) {
    await new Promise((r) => setTimeout(r, 50));
    const out = await realWrite.apply(this, args);
    replacedUnder = fs.lstatSync(f, { bigint: true }).ino !== a.ino;   // was the file swapped while this write ran?
    return out;
  };
  let fresh;
  try {
    const writing = a.addSeal(name(1), seal(1));
    await new Promise((r) => setTimeout(r, 10));
    const starting = pt.startTable(org, member, b);
    assert.equal(await writing, 'added');
    assert.equal(replacedUnder, false, 'the start had not run under the write');
    fresh = await starting;
  } finally { proto.write = realWrite; }
  assert.equal(await fresh.addSeal(name(2), seal(2)), 'added', 'the started table is the current one');
  await assert.rejects(a.addSeal(name(3), seal(3)), (e) => e.cause && e.cause.code === 'ESTALE');
  assert.deepEqual([...(await pt.loadTable(org, member, b)).names.keys()], [name(2)]);
});

test('round 12: a writer outside this process: a compaction refuses a grown file, and with a torn tail neither a cut nor a rename passes the end the table read', { timeout: 10000 }, async () => {
  const b = block();
  const outside = (i) => JSON.stringify(Object.assign({ t: 'c', n: name(i) }, seal(i))) + '\n';
  {
    const [org, member] = ids();
    const t = await pt.startTable(org, member, b);
    await t.addSeal(name(1), seal(1));
    fs.appendFileSync(pt.fileFor(org, member), outside(2));   // a whole line, no write count moves
    await assert.rejects(t.compact(), (e) => e.code === 'io');
    assert.equal((await pt.loadTable(org, member, b)).names.has(name(2)), true, 'the outside seal stands');
  }
  for (const mode of ['append', 'compact']) {
    const [org, member] = ids();
    const s = await pt.startTable(org, member, b);
    await s.addSeal(name(1), seal(1));
    const f = pt.fileFor(org, member);
    fs.appendFileSync(f, '{"t":"c","n":"ab');                // torn
    const t = await pt.loadTable(org, member, b);
    // Outside, the torn tail is completed into nothing and a whole seal lands past it (the file grows past knownEnd).
    fs.appendFileSync(f, '\n' + outside(2));
    assert.ok(fs.statSync(f).size > t.knownEnd);
    if (mode === 'append') await assert.rejects(t.addSeal(name(3), seal(3)), (e) => e.code === 'io');
    else await assert.rejects(t.compact(), (e) => e.code === 'io');
    assert.ok(fs.readFileSync(f, 'utf8').includes(outside(2)), `${mode}: the outside line is still there`);
  }
});

test('round 13: a write that lands while a load reads makes that load stale; a start makes every older table stale before it writes again', { timeout: 10000 }, async () => {
  const b = block();
  {
    const [org, member] = ids();
    const s = await pt.startTable(org, member, b);
    await s.addSeal(name(1), seal(1));
    const f = pt.fileFor(org, member);
    fs.appendFileSync(f, '{"t":"p","n":"' + 'a'.repeat(400));   // a long torn tail
    const a = await pt.loadTable(org, member, b);
    const realRead = fs.promises.readFile;
    let readDone, go;
    const gotRead = new Promise((r) => { readDone = r; });
    const gate = new Promise((r) => { go = r; });
    fs.promises.readFile = async (p, ...x) => { const buf = await realRead(p, ...x); readDone(); await gate; return buf; };
    let loading;
    try { loading = pt.loadTable(org, member, b); await gotRead; } finally { fs.promises.readFile = realRead; }
    assert.equal(await a.addSeal(name(2), seal(2)), 'added', 'acknowledged while the load is mid-read');
    go();
    const late = await loading;
    await assert.rejects(late.addSeal(name(3), seal(3)), (e) => e.cause && e.cause.code === 'ESTALE');
    assert.equal((await pt.loadTable(org, member, b)).names.has(name(2)), true, 'the acknowledged seal stands');
  }
  {
    const [org, member] = ids();
    const a = await pt.startTable(org, member, b);
    await pt.startTable(org, member, b);
    await assert.rejects(a.addSeal(name(4), seal(4)), (e) => e.cause && e.cause.code === 'ESTALE', 'stale by the count, before any inode check');
  }
});

test('round 14: after a torn tail, each append starts where the last ended; a compaction then an append keeps the file whole; a stale table answers nothing', { timeout: 10000 }, async () => {
  const b = block();
  {
    const [org, member] = ids();
    const s = await pt.startTable(org, member, b);
    await s.addSeal(name(1), seal(1));
    fs.appendFileSync(pt.fileFor(org, member), '{"t":"c","n":"ab');
    const t = await pt.loadTable(org, member, b);
    assert.equal(await t.addSeal(name(2), seal(2)), 'added');
    assert.equal(await t.addSeal(name(3), seal(3)), 'added');
    assert.deepEqual([...(await pt.loadTable(org, member, b)).names.keys()].sort(), [name(1), name(2), name(3)].sort(), 'the second append did not cut the first');
  }
  {
    const [org, member] = ids();
    const s = await pt.startTable(org, member, b);
    await s.addSeal(name(1), seal(1));
    fs.appendFileSync(pt.fileFor(org, member), '{"t":"c","n":"ab');
    const t = await pt.loadTable(org, member, b);
    t.setManifestNames([name(5), name(6), name(7)]);          // the compacted file is longer than what was read
    await t.compact();
    assert.equal(await t.addSeal(name(4), seal(4)), 'added');
    const back = await pt.loadTable(org, member, b);          // not corrupt: no cut into the compacted file
    assert.deepEqual([...back.names.keys()].sort(), [name(1), name(4)].sort());
    assert.deepEqual([...back.manifestNames].sort(), [name(5), name(6), name(7)].sort(), 'the compacted lines were not cut');
  }
  {
    const [org, member] = ids();
    const a = await pt.startTable(org, member, b);
    await a.addSeal(name(8), seal(8));
    const other = await pt.loadTable(org, member, b);
    assert.equal(await other.drop(name(8)), true);
    await assert.rejects(a.addSeal(name(8), seal(8)), (e) => e.cause && e.cause.code === 'ESTALE', 'not known: the file no longer has it');
  }
});

test('kosmos#10544 c2c C21: peeks and statOfs after a load never recompute the table\'s path, and entry still answers', async () => {
  const [org, member] = ids();
  const b = block();
  const t0 = await pt.startTable(org, member, b);
  await t0.addSeal(name(1), seal(1));
  const t = await pt.loadTable(org, member, b);
  t.setStat(stat('a/x.txt'));
  const real = bs.tableFileFor;
  let calls = 0;
  bs.tableFileFor = (...a) => { calls += 1; return real(...a); };
  try {
    for (let i = 0; i < 1000; i++) { t.peek(name(1)); t.statOf('a/x.txt'); }
    assert.equal(calls, 0, '1,000 peeks and 1,000 statOfs');
    assert.ok(t.peek(name(1)), 'premise: peek answers');
    assert.ok(t.statOf('a/x.txt'), 'premise: statOf answers');
    const e = await t.entry(name(1));
    assert.deepEqual(e.seals.map((s) => s.md5), [md5(1)], 'entry answers on the same path');
  } finally { bs.tableFileFor = real; }
});

/* kosmos#10544 c3a1 (plan poolseal-10544 section 5, D4; check C15): setPending copies by field and by slice, not through
   JSON. */
test('C15: setPending keeps a copy of the names (a later push to the caller\'s array does not reach the table), and a compaction\'s q line is the JSON-copy form\'s', async () => {
  const [org, member] = ids();
  const b = block();
  const t = await pt.startTable(org, member, b);
  const list = [name(1), name(2), name(3)];
  const record = { manifestKey: 'org1/acct1/4/2026-W52/mK1', period: '2026-W52', epoch: '4', memberKeyId: MK, bucket: '127.0.0.1:9/bucket/', names: list, poolCount: 3 };
  const before = JSON.parse(JSON.stringify(record));   // the old form: what the JSON copy kept
  t.setPending(record);
  list.push(name(4));
  record.period = '2026-W53';
  assert.deepEqual(t.pending, before, 'neither the caller\'s later push nor its later field write reached the table');
  assert.notEqual(t.pending.names, list, 'the table holds its own array');
  assert.equal(t.pending.names.length, 3);
  assert.ok(t.protectedNames().has(name(3)) && !t.protectedNames().has(name(4)), 'eviction protects the names as they were given');
  await t.compact();
  const q = lines(org, member).filter((x) => x.startsWith('{"t":"q"'));
  assert.deepEqual(q, [JSON.stringify({ t: 'q', pending: before })], 'the q line equals the JSON-copy form\'s, field order included');
  t.setPending(null);
  assert.equal(t.pending, null);
});

/* kosmos#10544 poolswitch S20 (plan poolswitch-10544.md section 7): loadTable's byte cap, judged from the lstat before
   the read, with a backstop on the bytes read. */
async function cappedTable() {
  const [org, member] = ids();
  const b = block();
  const t = await pt.startTable(org, member, b);
  await t.addSeal(name(1), seal(1));
  await t.addSeal(name(2), seal(2));
  const f = pt.fileFor(org, member);
  const N = fs.lstatSync(f).size;
  assert.ok(N > 10, 'premise: the table file has content');
  return { org, member, b, f, N };
}
function countReads(f) {
  const real = fs.promises.readFile;
  const log = { reads: 0 };
  fs.promises.readFile = function (p, ...rest) { if (p === f) log.reads += 1; return real.call(this, p, ...rest); };
  log.restore = () => { fs.promises.readFile = real; };
  return log;
}
test('poolswitch S20: a cap below the file refuses toolarge before the read; at the file loads; a bad cap is no cap', async () => {
  const { org, member, b, f, N } = await cappedTable();
  assert.ok(await (await pt.loadTable(org, member, b)).entry(name(1)), 'premise: the no-option load succeeds on this file');
  const log = countReads(f);
  try {
    await assert.rejects(pt.loadTable(org, member, b, { maxBytes: N - 1 }), (e) => e.code === 'toolarge');
    assert.equal(log.reads, 0, 'the cap is judged before the read');
    const t = await pt.loadTable(org, member, b, { maxBytes: N });
    assert.ok(await t.entry(name(1)) && await t.entry(name(2)), 'at the cap the file loads, with its names');
    assert.equal(log.reads, 1);
    for (const bad of [undefined, null, 0, -1, NaN, '5']) {
      const opts = bad === undefined ? {} : { maxBytes: bad };
      const tt = await pt.loadTable(org, member, b, opts);
      assert.ok(await tt.entry(name(2)), `maxBytes ${String(bad)} loads, as no cap`);
    }
  } finally { log.restore(); }
});
test('poolswitch S20: the backstop refuses a read longer than the cap when lstat said less', async () => {
  const { org, member, b, f, N } = await cappedTable();
  const log = countReads(f);
  const realLstat = fs.promises.lstat;
  const seen = { lstat: 0, isFile: null };
  fs.promises.lstat = async function (p, ...rest) {
    const st = await realLstat.call(this, p, ...rest);
    if (p !== f) return st;
    seen.lstat += 1;
    const out = Object.assign(Object.create(Object.getPrototypeOf(st)), st, { size: BigInt(N - 2) });
    seen.isFile = out.isFile();
    return out;
  };
  try {
    await assert.rejects(pt.loadTable(org, member, b, { maxBytes: N - 1 }), (e) => e.code === 'toolarge');
    assert.equal(seen.lstat, 1, 'premise: the wrapped lstat was called for the table');
    assert.equal(seen.isFile, true, 'premise: the wrapped stat keeps its prototype');
    assert.equal(log.reads, 1, 'the lstat check passed and the file was read');
  } finally { fs.promises.lstat = realLstat; log.restore(); }
});
