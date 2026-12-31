'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
// kosmos#10544 poolup slice c2b: the name table's synchronous readers for the prediction (peek, statOf). They refuse as
// a serial job does and throw while a job is pending, counted by a counter lowered inside the job (plan review c2b 6 W2).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-pooltable-peek-10544-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
const bs = require('./backupstate');
const pt = require('./backuppooltable');
test.after(() => fs.rmSync(SANDBOX, { recursive: true, force: true }));

const MK = 'ab'.repeat(16);
let n = 0;
const ids = () => { n += 1; return [`o${n}`, `m${n}`]; };
const name = (i) => crypto.createHash('sha256').update(`name ${i}`).digest('hex');
const md5 = (i) => crypto.createHash('md5').update(`seal ${i}`).digest('hex');
const seal = (i) => ({ md5: md5(i), size: 100 + i, period: '2026-W52' });
const block = () => bs.forEpoch({}, '4', { memberKeyId: MK });
const stat = (p, names) => ({ path: p, size: 10, mtimeNs: '1', ctimeNs: '2', ino: '3', scanKey: 'c'.repeat(64), chunks: names.length, sealedBytes: 4148 * names.length, names });

test('peek answers right after an awaited job (the queue map outlives it by a turn; the counter does not)', async () => {
  const t = await pt.startTable(...ids(), block());
  await t.addSeal(name(1), seal(1));
  const e = t.peek(name(1));
  assert.deepEqual(e.seals, [seal(1)]);
  assert.equal(e.proved, null);
  assert.equal(t.peek(name(2)), null, 'no entry');
});

test('peek and statOf throw busy while a job is queued, and answer once it is done', async () => {
  const t = await pt.startTable(...ids(), block());
  t.setStat(stat('a.txt', [name(1)]));
  const job = t.addSeal(name(1), seal(1));
  assert.throws(() => t.peek(name(1)), (err) => err.code === 'busy');
  assert.throws(() => t.statOf('a.txt'), (err) => err.code === 'busy');
  await job;
  assert.equal(t.statOf('a.txt').names[0], name(1));
  assert.equal(t.statOf('b.txt'), null);
});

test('statOf hands a copy: changing it changes nothing in the table', async () => {
  const t = await pt.startTable(...ids(), block());
  t.setStat(stat('a.txt', [name(1)]));
  const x = t.statOf('a.txt');
  x.names.push(name(2)); x.size = 99;
  assert.deepEqual(t.statOf('a.txt').names, [name(1)]);
  assert.equal(t.statOf('a.txt').size, 10);
});

test('a broken table refuses both readers', async () => {
  const t = await pt.startTable(...ids(), block());
  t.broken = new Error('a write passed its deadline');
  assert.throws(() => t.peek(name(1)), (err) => err.code === 'deadline');
  assert.throws(() => t.statOf('a.txt'), (err) => err.code === 'deadline');
});

test('a stale table (another table on the path wrote since) refuses both readers', async () => {
  const [o, m] = ids();
  const b = block();
  const t = await pt.startTable(o, m, b);
  await t.addSeal(name(1), seal(1));
  const other = await pt.startTable(o, m, b);   // another table on the same path writes: t is now stale
  await other.addSeal(name(2), seal(2));
  assert.throws(() => t.peek(name(1)), (err) => err.code === 'io');
  assert.throws(() => t.statOf('a.txt'), (err) => err.code === 'io');
  assert.ok(other.peek(name(2)), 'CONTROL: the table that wrote last answers');
});

async function fileHandleProto() {
  const fh = await fs.promises.open(__filename, 'r');
  const proto = Object.getPrototypeOf(fh);
  await fh.close();
  return proto;
}

test('an unsettled path (another table\'s write passed its deadline and has not settled) refuses both readers (plan review c2b 7 W2)', { timeout: 10000 }, async () => {
  const [o, m] = ids();
  const b = block();
  const a = await pt.startTable(o, m, b);
  const other = await pt.loadTable(o, m, b);   // a second table on the path, never broken itself
  other.setStat(stat('a.txt', [name(1)]));
  a.appendTimeoutMs = 500;
  const proto = await fileHandleProto();
  const realWrite = proto.write;
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  let calls = 0;
  proto.write = async function (...args) { if (++calls === 1) await gate; return realWrite.apply(this, args); };   // only A's write hangs
  try {
    await assert.rejects(a.addSeal(name(1), seal(1)), (e) => e.code === 'deadline');
    assert.equal(other.broken, null, 'the reader table is not broken, so only the unsettled path can refuse it');
    const unsettled = (err) => err.code === 'deadline' && /not settled/.test(err.message);
    assert.throws(() => other.peek(name(1)), unsettled);
    assert.throws(() => other.statOf('a.txt'), unsettled);
  } finally { proto.write = realWrite; release(); }
  for (let i = 0; i < 200; i++) {   // wait for the hung write to settle
    try { other.peek(name(1)); } catch (err) { if (err.code !== 'deadline') break; }
    await new Promise((r) => setTimeout(r, 10));
  }
  // CONTROL: once it settles the same reader is refused as stale ('io'), not 'deadline': the refusal above was the unsettled one.
  assert.throws(() => other.peek(name(1)), (err) => err.code === 'io');
});
