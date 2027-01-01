'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
// kosmos#10544 poolup slice c2b: scanKeyOf and predictFiles (plan poolwire-10544 sections 2 and 4).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-poolpredict-10544-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
const pp = require('./backuppoolpredict');
test.after(() => fs.rmSync(SANDBOX, { recursive: true, force: true }));

const TAG = 'a'.repeat(64);
const RULES = 'b'.repeat(64);
const KEY = { tag: TAG, rulesHash: RULES, maxText: 8 * 1024 * 1024 };
const NOW = 1_800_000_000_000;
const FLOOR = NOW + 10 * 24 * 3600 * 1000;
const nm = (i) => crypto.createHash('sha256').update(`name ${i}`).digest('hex');
const file = (p, extra = {}) => Object.assign({ path: p, size: 10, mtimeNs: '100', ctimeNs: '200', ino: 7 }, extra);
const entry = (f, names, extra = {}) => Object.assign({ path: f.path, size: f.size, mtimeNs: String(f.mtimeNs), ctimeNs: String(f.ctimeNs), ino: String(f.ino), scanKey: pp.scanKeyOf(f, KEY), chunks: names.length, sealedBytes: 4148 * names.length, names }, extra);

/* A fake table: stat entries by path, name entries by name; counts statOf calls. */
function fakeTable(stats, names = {}) {
  const t = { statCalls: 0 };
  t.statOf = (p) => { t.statCalls += 1; return stats[p] ? JSON.parse(JSON.stringify(stats[p])) : null; };
  t.peek = (n) => (names[n] ? JSON.parse(JSON.stringify(names[n])) : null);
  return t;
}
const proved = (lock) => ({ proved: { md5: 'c'.repeat(32), size: 10, lock }, seals: [], aside: [] });
const opts = (extra = {}) => Object.assign({}, KEY, { floorMs: FLOOR, nowMs: NOW }, extra);

test('scanKeyOf: the same inputs give the same key; each input changes it', () => {
  const f = file('r/a.json', { keepKeys: ['x', 'y'] });
  const k = pp.scanKeyOf(f, KEY);
  assert.match(k, /^[0-9a-f]{64}$/);
  assert.equal(pp.scanKeyOf(file('r/a.json', { keepKeys: ['x', 'y'] }), KEY), k);
  const differs = [
    pp.scanKeyOf(file('r/a.json', { keepKeys: ['y', 'x'] }), KEY),           // order counts
    pp.scanKeyOf(file('r/a.json'), KEY),                                        // no keepKeys
    pp.scanKeyOf(file('r/a.json', { keepKeys: ['x', 'y'], lineBlocks: true }), KEY),
    pp.scanKeyOf(f, Object.assign({}, KEY, { maxText: 1 })),
    pp.scanKeyOf(f, Object.assign({}, KEY, { tag: 'd'.repeat(64) })),
    pp.scanKeyOf(f, Object.assign({}, KEY, { rulesHash: 'e'.repeat(64) })),
  ];
  for (const d of differs) assert.notEqual(d, k);
  assert.equal(new Set(differs).size, differs.length);
});

test('scanKeyOf: a null tag or a null rules hash gives null', () => {
  assert.equal(pp.scanKeyOf(file('a'), Object.assign({}, KEY, { tag: null })), null);
  assert.equal(pp.scanKeyOf(file('a'), Object.assign({}, KEY, { rulesHash: null })), null);
});

test('a match predicts its names, including a name with no table entry (which makes allProved false)', async () => {
  const f = file('r/a.txt');
  const t = fakeTable({ 'r/a.txt': entry(f, [nm(1), nm(2)]) }, { [nm(1)]: proved(FLOOR + 1) });
  const r = await pp.predictFiles([f], t, opts());
  assert.equal(r.ok, true);
  assert.deepEqual(r.files[0], { path: 'r/a.txt', predicted: true, skipped: false, chunks: 2, sealedBytes: 8296, names: [nm(1), nm(2)], allProved: false, shortNames: [] });
  assert.deepEqual(r.names, [nm(1), nm(2)]);
});

test('allProved needs every lock after now; a lock in (now, floor) is a short name; a lapsed lock is neither', async () => {
  const f = file('r/a.txt');
  const all = fakeTable({ 'r/a.txt': entry(f, [nm(1), nm(2)]) }, { [nm(1)]: proved(FLOOR + 1), [nm(2)]: proved(NOW + 5) });
  const a = (await pp.predictFiles([f], all, opts())).files[0];
  assert.equal(a.allProved, true);
  assert.deepEqual(a.shortNames, [nm(2)]);
  const lapsed = fakeTable({ 'r/a.txt': entry(f, [nm(1)]) }, { [nm(1)]: proved(NOW) });
  const l = (await pp.predictFiles([f], lapsed, opts())).files[0];
  assert.equal(l.allProved, false);
  assert.deepEqual(l.shortNames, []);
  const cand = fakeTable({ 'r/a.txt': entry(f, [nm(1)]) }, { [nm(1)]: { proved: null, seals: [{ md5: 'c'.repeat(32), size: 1, period: 'p' }], aside: [] } });
  assert.equal((await pp.predictFiles([f], cand, opts())).files[0].allProved, false, 'a candidate is not proved');
});

test('a repeated piece is one short name', async () => {
  const f = file('r/a.txt');
  const t = fakeTable({ 'r/a.txt': entry(f, [nm(1), nm(1)]) }, { [nm(1)]: proved(NOW + 5) });
  const row = (await pp.predictFiles([f], t, opts())).files[0];
  assert.deepEqual(row.shortNames, [nm(1)]);
  assert.deepEqual(row.names, [nm(1), nm(1)]);
});

test('each field different, a file with no entry, and a null key part give exactly the unpredicted row', async () => {
  const f = file('r/a.txt');
  const e = entry(f, [nm(1)]);
  const un = { path: 'r/a.txt', predicted: false, skipped: false, chunks: null, sealedBytes: null, names: null, allProved: false, shortNames: [] };
  for (const changed of [{ size: 11 }, { mtimeNs: '101' }, { ctimeNs: '201' }, { ino: 8 }]) {
    const r = await pp.predictFiles([file('r/a.txt', changed)], fakeTable({ 'r/a.txt': e }), opts());
    assert.deepEqual(r.files[0], un, JSON.stringify(changed));
  }
  const otherKey = await pp.predictFiles([file('r/a.txt', { lineBlocks: true })], fakeTable({ 'r/a.txt': e }), opts());
  assert.deepEqual(otherKey.files[0], un, 'scan key');
  assert.deepEqual((await pp.predictFiles([f], fakeTable({}), opts())).files[0], un, 'no entry');
  for (const nul of [{ tag: null }, { rulesHash: null }]) {
    const t = fakeTable({ 'r/a.txt': e });
    const r = await pp.predictFiles([f], t, opts(nul));
    assert.deepEqual(r.files[0], un);
    assert.equal(t.statCalls, 0, 'statOf is never called with a null key part');
  }
  assert.deepEqual((await pp.predictFiles([f], fakeTable({ 'r/a.txt': e }), opts())).files[0].predicted, true, 'CONTROL: the same entry predicts');
});

test('a SKIPPED entry predicts at no cost', async () => {
  const f = file('r/z.gz');
  const e = { path: f.path, size: 10, mtimeNs: '100', ctimeNs: '200', ino: '7', scanKey: pp.scanKeyOf(f, KEY), skipped: true };
  const row = (await pp.predictFiles([f], fakeTable({ 'r/z.gz': e }), opts())).files[0];
  assert.deepEqual(row, { path: 'r/z.gz', predicted: true, skipped: true, chunks: 0, sealedBytes: 0, names: [], allProved: true, shortNames: [] });
});

test('the deadline: past at entry with fewer files than one yield step, and passing after entry', async () => {
  const f = file('r/a.txt');
  const t = fakeTable({ 'r/a.txt': entry(f, [nm(1)]) });
  assert.deepEqual(await pp.predictFiles([f], t, opts({ deadlineMs: 10, now: () => 11 })), { ok: false, why: 'deadline' });
  const many = Array.from({ length: pp.PREDICT_YIELD_FILES + 5 }, (_, i) => file(`r/${i}`));
  let calls = 0;
  const clock = () => { calls += 1; return calls === 1 ? 0 : 100; };   // before the deadline at entry, past it at the yield
  assert.deepEqual(await pp.predictFiles(many, fakeTable({}), opts({ deadlineMs: 50, now: clock })), { ok: false, why: 'deadline' });
  assert.equal((await pp.predictFiles(many, fakeTable({}), opts({ deadlineMs: 50, now: () => 0 }))).ok, true, 'CONTROL: a clock that stays before it');
});

/* Macrotask turns seen by a setImmediate ticker beside the prediction: a microtask-only yield is not counted. */
async function turnsDuring(fn) {
  let turns = 0, on = true;
  const tick = () => { if (!on) return; turns += 1; setImmediate(tick); };
  setImmediate(tick);
  await fn();
  on = false;
  return turns;
}

test('it yields on files (entries that peek no names) and on names peeked, each against a control', async () => {
  const skipped = (n) => {
    const fs_ = Array.from({ length: n }, (_, i) => file(`s/${i}`));
    const st = {};
    for (const f of fs_) st[f.path] = { path: f.path, size: 10, mtimeNs: '100', ctimeNs: '200', ino: '7', scanKey: pp.scanKeyOf(f, KEY), skipped: true };
    return [fs_, fakeTable(st)];
  };
  const [f5, t5] = skipped(5000);
  const [f1, t1] = skipped(1000);
  const many = await turnsDuring(() => pp.predictFiles(f5, t5, opts()));
  const few = await turnsDuring(() => pp.predictFiles(f1, t1, opts()));
  assert.ok(many > few, `files trigger: ${many} turns for 5,000 files vs ${few} for 1,000`);
  const named = (perFile) => {
    const fs_ = Array.from({ length: 1000 }, (_, i) => file(`n/${i}`));
    const st = {};
    fs_.forEach((f, i) => { st[f.path] = entry(f, Array.from({ length: perFile }, (_, j) => nm(i * 10 + j))); });
    return [fs_, fakeTable(st)];
  };
  const [fa, ta] = named(8);
  const [fb, tb] = named(1);
  const lots = await turnsDuring(() => pp.predictFiles(fa, ta, opts()));
  const one = await turnsDuring(() => pp.predictFiles(fb, tb, opts()));
  assert.ok(lots > one, `names trigger: ${lots} turns for 8,000 names vs ${one} for 1,000`);
});

test('a table that throws is answered { ok: false, why: table }, never a throw', async () => {
  const f = file('r/a.txt');
  const broken = { statOf: () => { throw Object.assign(new Error('x'), { code: 'deadline' }); }, peek: () => null };
  assert.deepEqual(await pp.predictFiles([f], broken, opts()), { ok: false, why: 'table' });
  const badPeek = fakeTable({ 'r/a.txt': entry(f, [nm(1)]) });
  badPeek.peek = () => { throw Object.assign(new Error('busy'), { code: 'busy' }); };
  assert.deepEqual(await pp.predictFiles([f], badPeek, opts()), { ok: false, why: 'table' });
});

test('with a real table: a broken one, and an addSeal queued during a yield, each answer { ok: false, why: table }', async () => {
  const bs = require('./backupstate');
  const pt = require('./backuppooltable');
  const block = () => bs.forEpoch({}, '4', { memberKeyId: 'ab'.repeat(16) });
  const t = await pt.startTable('o-pp', 'm-pp', block());
  const fs_ = Array.from({ length: pp.PREDICT_YIELD_FILES + 10 }, (_, i) => file(`q/${i}`));
  for (const f of fs_) t.setStat(entry(f, [nm(1)]));
  const control = await pp.predictFiles(fs_, t, opts());
  assert.equal(control.ok, true, 'CONTROL: the same table, untouched, answers');
  let job;
  setImmediate(() => { job = t.addSeal(nm(1), { md5: 'c'.repeat(32), size: 101, period: '2026-W52' }); });
  assert.deepEqual(await pp.predictFiles(fs_, t, opts()), { ok: false, why: 'table' });
  await job;
  t.broken = new Error('a write passed its deadline');
  assert.deepEqual(await pp.predictFiles(fs_.slice(0, 3), t, opts()), { ok: false, why: 'table' });
});

test('loading backuppoolpredict loads neither backuppooltable nor backupstate nor store', () => {
  const { execFileSync } = require('node:child_process');
  const out = execFileSync(process.execPath, ['-e', `
    require(${JSON.stringify(path.join(__dirname, 'backuppoolpredict.js'))});
    const loaded = Object.keys(require.cache).map((p) => require('path').basename(p));
    console.log(JSON.stringify(['backuppooltable.js', 'backupstate.js', 'store.js'].filter((n) => loaded.includes(n))));`], { encoding: 'utf8' });
  assert.deepEqual(JSON.parse(out.trim()), []);
});

test('kosmos#10544 c2c C7 N2: a nowMs or floorMs that is not finite answers exactly { ok: false, why: input }', async () => {
  const f = file('r/a.txt');
  const t = fakeTable({ 'r/a.txt': entry(f, [nm(1)]) }, { [nm(1)]: proved(NOW) });
  for (const [label, extra] of [['NaN nowMs', { nowMs: NaN }], ['NaN floorMs', { floorMs: NaN }], ['Infinity floorMs', { floorMs: Infinity }]]) {
    assert.deepEqual(await pp.predictFiles([f], t, opts(extra)), { ok: false, why: 'input' }, label);
  }
  // CONTROL: finite values, and the lapsed lock reads not proved.
  const c = await pp.predictFiles([f], t, opts());
  assert.equal(c.ok, true);
  assert.equal(c.files[0].allProved, false);
});
