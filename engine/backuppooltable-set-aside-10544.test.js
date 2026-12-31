'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
// kosmos#10544 poolup slice c2a: the name table's SET-ASIDE seals (engine/backuppooltable.js setAside / release / entry).
// At four seals, after a possibly-absent HEAD, the oldest seal is set aside so a new one can be added; a HEAD is still
// compared against it, a proof clears it, and it survives a reload and a compaction.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-pooltable-aside-10544-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
const bs = require('./backupstate');
const pt = require('./backuppooltable');
test.after(() => fs.rmSync(SANDBOX, { recursive: true, force: true }));

const MK = 'ab'.repeat(16);
let n = 0;
const ids = () => { n += 1; return [`o${n}`, `m${n}`]; };
const name = (i) => crypto.createHash('sha256').update(`name ${i}`).digest('hex');
const md5 = (i) => crypto.createHash('md5').update(`seal ${i}`).digest('hex');
const seal = (i, period = '2026-W52') => ({ md5: md5(i), size: 100 + i, period });
const block = () => bs.forEpoch({}, '4', { memberKeyId: MK });
const lines = (org, member) => fs.readFileSync(pt.fileFor(org, member), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const full = async (t, nm, periods = ['2026-W50', '2026-W48', '2026-W51', '2026-W52']) => {
  for (let i = 0; i < periods.length; i++) assert.equal(await t.addSeal(nm, seal(i + 1, periods[i])), 'added');
};

test('only a FULL candidate sets a seal aside, and it is the oldest by period; a fifth seal can then be added', async () => {
  const t = await pt.startTable(...ids(), block());
  assert.equal(await t.setAside(name(1)), false, 'no entry');
  await t.addSeal(name(1), seal(1));
  assert.equal(await t.setAside(name(1)), false, 'one seal is not full');
  const t2 = await pt.startTable(...ids(), block());
  await full(t2, name(2));
  assert.equal(await t2.addSeal(name(2), seal(9)), 'full', 'CONTROL: full before the set-aside');
  assert.deepEqual(await t2.setAside(name(2)), seal(2, '2026-W48'), 'the earliest period, not the first written');
  assert.equal(await t2.addSeal(name(2), seal(9)), 'added');
  const e = await t2.entry(name(2));
  assert.deepEqual(e.aside, [seal(2, '2026-W48')]);
  assert.deepEqual(e.seals.map((s) => s.md5), [md5(1), md5(3), md5(4), md5(9)]);
  assert.equal(await t2.addSeal(name(2), seal(2, '2026-W48')), 'known', 'a set-aside seal is still known');
});

test('a proved name never sets a seal aside', async () => {
  const t = await pt.startTable(...ids(), block());
  await full(t, name(1));
  await t.prove(name(1), { md5: md5(1), size: 101, lock: 3_000_000_000_000 });
  assert.equal(await t.setAside(name(1)), false);
});

test('a HEAD 200 on a set-aside seal proves it, and the proof clears every set-aside seal', async () => {
  const t = await pt.startTable(...ids(), block());
  await full(t, name(1));
  const aside = await t.setAside(name(1));
  await t.addSeal(name(1), seal(9));
  assert.equal(await t.prove(name(1), { md5: aside.md5, size: aside.size, lock: 3_000_000_000_000 }), true);
  const e = await t.entry(name(1));
  assert.equal(e.proved.md5, aside.md5);
  assert.equal(e.proved.period, '2026-W48', 'it keeps the set-aside seal\'s period');
  assert.deepEqual(e.aside, [], 'cleared');
  assert.equal('aside' in t.names.get(name(1)), false, 'no field left on the entry');
});

test('release drops the set-aside seals only', async () => {
  const t = await pt.startTable(...ids(), block());
  assert.equal(await t.release(name(1)), false, 'no entry');
  await full(t, name(1));
  assert.equal(await t.release(name(1)), false, 'nothing set aside');
  await t.setAside(name(1));
  assert.equal(await t.release(name(1)), true);
  const e = await t.entry(name(1));
  assert.deepEqual(e.aside, []);
  assert.equal(e.seals.length, 3, 'the other seals stay');
  assert.equal(await t.prove(name(1), { md5: md5(2), size: 102, lock: 3_000_000_000_000 }), false, 'a released seal proves nothing');
});

test('the journal reads back a set-aside and a release, and both are on disk when they resolve', async () => {
  const [org, member] = ids();
  const b = block();
  const t = await pt.startTable(org, member, b);
  await full(t, name(1));
  await t.setAside(name(1));
  assert.deepEqual(lines(org, member).at(-1), { t: 'a', n: name(1), md5: md5(2), size: 102 });
  await t.addSeal(name(1), seal(9));
  await full(t, name(2));
  await t.setAside(name(2));
  await t.release(name(2));
  assert.deepEqual(lines(org, member).at(-1), { t: 'r', n: name(2) });
  const back = await pt.loadTable(org, member, b);
  assert.deepEqual(await back.entry(name(1)), await t.entry(name(1)));
  assert.deepEqual(await back.entry(name(2)), await t.entry(name(2)));
  assert.deepEqual((await back.entry(name(1))).aside, [seal(2, '2026-W48')]);
});

test('compaction keeps a set-aside seal, and a load of the compacted file reads four seals plus the set-aside one', async () => {
  const [org, member] = ids();
  const b = block();
  const t = await pt.startTable(org, member, b);
  await full(t, name(1));
  await t.setAside(name(1));
  await t.addSeal(name(1), seal(9));
  await t.compact({});
  const back = await pt.loadTable(org, member, b);
  const e = await back.entry(name(1));
  assert.deepEqual(e.aside, [seal(2, '2026-W48')]);
  assert.deepEqual(e.seals.map((s) => s.md5).sort(), [md5(1), md5(3), md5(4), md5(9)].sort(), 'none lost to full at load');
  assert.equal((await back.counts()).seals, 5, 'counts include the set-aside seal');
});

test('a set-aside record that does not read fails the load as corrupt', async () => {
  const [org, member] = ids();
  const b = block();
  const t = await pt.startTable(org, member, b);
  await t.addSeal(name(1), seal(1));
  fs.appendFileSync(pt.fileFor(org, member), JSON.stringify({ t: 'a', n: name(1), md5: 'zz', size: 101 }) + '\n');
  await assert.rejects(pt.loadTable(org, member, b), (e) => e.code === 'corrupt');
});

test('entry answers a copy: changing it changes nothing in the table', async () => {
  const t = await pt.startTable(...ids(), block());
  assert.equal(await t.entry(name(1)), null);
  await t.addSeal(name(1), seal(1));
  const e = await t.entry(name(1));
  e.seals[0].md5 = 'changed'; e.seals.push(seal(2));
  assert.deepEqual((await t.entry(name(1))).seals, [seal(1)]);
  await assert.rejects(t.entry('zz'), /entry needs/);
  await assert.rejects(t.setAside('zz'), /setAside needs/);
  await assert.rejects(t.release('zz'), /release needs/);
});
