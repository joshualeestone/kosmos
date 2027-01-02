'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#5535 E0.6 slice (c), second half: engine/backuprun.js composes one backup run. The key step and the snapshot
 * are stand-ins that record what they were given; the state file, the pointer and the period logic are the real
 * modules, in a sandboxed data root.
 *   node --test engine/backuprun.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-backuprun-5535-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
const store = require('./store');
const backupstate = require('./backupstate');
const snap = require('./backupsnapshot');
const run = require('./backuprun');

const A = { org: 'org1', member: 'acct1' };
const B = { org: 'org2', member: 'acct1' };
const PK = crypto.randomBytes(32);
const MKID = snap.memberKeyIdOf(PK);
const NOW = Date.parse('2026-10-08T12:00:00Z');
const WEEK = snap.periodOf(NOW);   // 2026-W41
const NEXT = snap.periodOf(NOW + 7 * 24 * 3600 * 1000);
const DEV = { ok: true, privateKey: crypto.generateKeyPairSync('ed25519').privateKey };

/* ensureMemberKey answering from a list (the last repeats), recording each call's options. */
function ensurer(...answers) {
  const calls = [];
  const fn = async (opts) => { calls.push(opts); return answers.length > 1 ? answers.shift() : answers[0]; };
  fn.calls = calls;
  return fn;
}
const okKey = (pair, epoch = 1) => ({ ok: true, epoch, publicKey: PK, ...pair });
/* takeSnapshot answering from a list, recording each input and what the state file held when it was called. */
function taker(...answers) {
  const calls = [];
  const fn = async (input) => {
    const onDisk = backupstate.readState(input.ctx.org, input.ctx.member);
    calls.push({ input, onDisk });
    const a = answers.length > 1 ? answers.shift() : answers[0];
    return typeof a === 'function' ? a(input) : a;
  };
  fn.calls = calls;
  return fn;
}
/* A chunk row as the snapshot reports it in `added`. */
function added(label, n = 2, pair = A) {
  const m = new Map();
  for (let i = 0; i < n; i++) {
    m.set(crypto.randomBytes(32).toString('hex'), { key: `${pair.org}/${pair.member}/1/${label}/${crypto.randomBytes(8).toString('hex')}`, lockedUntilMs: NOW + 40 * 24 * 3600 * 1000, memberKeyId: MKID });
  }
  return m;
}
const deps = (over) => Object.assign({ now: () => NOW, deviceKey: () => DEV, macRequest: async () => ({ ok: false }) }, over);
const pointer = () => JSON.parse(fs.readFileSync(path.join(store.ROOT, 'backupstate', 'current.json'), 'utf8'));
const wipe = () => fs.rmSync(path.join(store.ROOT, 'backupstate'), { recursive: true, force: true });

test.beforeEach(wipe);
test.after(() => fs.rmSync(SANDBOX, { recursive: true, force: true }));

test('a first run learns its pair before any snapshot, then runs under it: the naming key is on disk before the snapshot', async () => {
  const ensure = ensurer(okKey(A));
  const take = taker((input) => ({ ok: true, manifestKey: 'm1', added: added(WEEK), bucket: 'b1', files: 3 }));
  const r = await run.runBackup({ roots: [{ name: 'work', path: SANDBOX }] }, deps({ ensureMemberKey: ensure, takeSnapshot: take }));
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal('added' in r, false, 'the chunk map is the state\'s, not the caller\'s');
  assert.equal(ensure.calls.length, 2, 'learned, then ran under the pair');
  assert.deepEqual(pointer(), { v: 1, ...A });
  assert.equal(take.calls.length, 1);
  const { input, onDisk } = take.calls[0];
  assert.deepEqual(input.ctx, Object.assign({}, A, { epoch: '1', period: WEEK, snapshot: input.ctx.snapshot }));
  assert.match(input.ctx.snapshot, /^\d{8}T\d{6}Z-[0-9a-f]{8}$/);
  assert.equal(input.deviceKey, DEV.privateKey);
  assert.deepEqual(input.roots, [{ name: 'work', path: SANDBOX }]);
  // Written BEFORE the snapshot: a run that dies keeps the key.
  assert.equal(onDisk.ok, true);
  assert.equal(onDisk.state.periods[0].label, WEEK);
  assert.ok(onDisk.state.periods[0].namingKey.equals(input.namingKey), 'the snapshot\'s naming key was not on disk first');
  // And after: the chunks are in the index under the bucket.
  const after = backupstate.readState(A.org, A.member);
  assert.equal(after.state.periods[0].index.size, 2);
  assert.equal(after.state.periods[0].bucket, 'b1');
});

test('the next run in the same week reuses the naming key and deduplicates against the kept index', async () => {
  const first = taker({ ok: true, added: added(WEEK, 3), bucket: 'b1' });
  await run.runBackup({ roots: [] }, deps({ ensureMemberKey: ensurer(okKey(A)), takeSnapshot: first }));
  const second = taker({ ok: true, added: new Map(), bucket: 'b1' });
  const r = await run.runBackup({ roots: [] }, deps({ ensureMemberKey: ensurer(okKey(A)), takeSnapshot: second }));
  assert.equal(r.ok, true);
  assert.ok(second.calls[0].input.namingKey.equals(first.calls[0].input.namingKey));
  assert.equal(second.calls[0].input.index.size, 3);
  assert.equal(second.calls[0].input.bucket, 'b1');
});

test('newPeriod with a granted week runs once more in that week, and never a third time', async () => {
  const take = taker({ ok: false, newPeriod: true, grantedPeriod: NEXT, because: 'a new week' });
  const r = await run.runBackup({ roots: [] }, deps({ ensureMemberKey: ensurer(okKey(A)), takeSnapshot: take }));
  assert.equal(take.calls.length, 2);
  assert.deepEqual(take.calls.map((c) => c.input.ctx.period), [WEEK, NEXT]);
  assert.equal(r.newPeriod, true);
  // Review 1: the granted week's naming key was on disk before ITS snapshot too, and both weeks are kept.
  const second = take.calls[1];
  assert.equal(second.onDisk.state.periods[0].label, NEXT);
  assert.ok(second.onDisk.state.periods[0].namingKey.equals(second.input.namingKey));
  assert.deepEqual(backupstate.readState(A.org, A.member).state.periods.map((x) => x.label), [NEXT, WEEK]);
  // Without grantedPeriod (or the same week), it stops after one.
  for (const answer of [{ ok: false, newPeriod: true }, { ok: false, newPeriod: true, grantedPeriod: WEEK }]) {
    wipe();
    const t = taker(answer);
    await run.runBackup({ roots: [] }, deps({ ensureMemberKey: ensurer(okKey(A)), takeSnapshot: t }));
    assert.equal(t.calls.length, 1, JSON.stringify(answer));
  }
  // A granted week that does not parse: the first answer stands.
  wipe();
  const bad = taker({ ok: false, newPeriod: true, grantedPeriod: 'next week', because: 'a new week' });
  const rb = await run.runBackup({ roots: [] }, deps({ ensureMemberKey: ensurer(okKey(A)), takeSnapshot: bad }));
  assert.deepEqual([bad.calls.length, rb.because], [1, 'a new week']);
});

test('another pair named: the pointer moves and the run goes on under that pair; twice in one run stops with no snapshot', async () => {
  await run.runBackup({ roots: [] }, deps({ ensureMemberKey: ensurer(okKey(A)), takeSnapshot: taker({ ok: true, added: added(WEEK), bucket: 'b1' }) }));
  const ensure = ensurer(okKey(B));
  const take = taker({ ok: true, added: new Map(), bucket: 'b2' });
  const r = await run.runBackup({ roots: [] }, deps({ ensureMemberKey: ensure, takeSnapshot: take }));
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual(pointer(), { v: 1, ...B });
  assert.deepEqual([take.calls.length, take.calls[0].input.ctx.org], [1, 'org2']);
  assert.equal(take.calls[0].input.index.size, 0, 'org2 ran against org1\'s index');
  // A's state is left as it was.
  assert.equal(backupstate.readState(A.org, A.member).state.periods[0].index.size, 2);
  // Flapping: B is current, the answers name A then B.
  const flap = taker({ ok: true });
  const f = await run.runBackup({ roots: [] }, deps({ ensureMemberKey: ensurer(okKey(A), okKey(B)), takeSnapshot: flap }));
  assert.deepEqual([f.ok, f.pairChanged, flap.calls.length], [false, true, 0]);
});

test('a state file that is not this computer\'s stops the run before any request, and is left as it is', async () => {
  await run.runBackup({ roots: [] }, deps({ ensureMemberKey: ensurer(okKey(A)), takeSnapshot: taker({ ok: true }) }));
  const f = backupstate.fileFor(A.org, A.member);
  fs.writeFileSync(f, '{"v":1,"org":"someone else"}');
  const ensure = ensurer(okKey(A));
  const r = await run.runBackup({ roots: [] }, deps({ ensureMemberKey: ensure, takeSnapshot: taker({ ok: true }) }));
  assert.deepEqual([r.ok, r.refusedState, ensure.calls.length], [false, true, 0]);
  assert.equal(fs.readFileSync(f, 'utf8'), '{"v":1,"org":"someone else"}');
});

test('the job\'s state is kept between runs: a wait is not asked again until it ends', async () => {
  await run.runBackup({ roots: [] }, deps({ ensureMemberKey: ensurer(okKey(A)), takeSnapshot: taker({ ok: true }) }));
  const wait = ensurer({ ok: false, waiting: true, because: 'once a day', ...A });
  const r1 = await run.runBackup({ roots: [] }, deps({ ensureMemberKey: wait }));
  assert.equal(r1.waiting, true);
  assert.ok(backupstate.readState(A.org, A.member).state.job.waitUntilMs > NOW);
  const again = ensurer(okKey(A));
  const r2 = await run.runBackup({ roots: [] }, deps({ ensureMemberKey: again, now: () => NOW + 60 * 1000 }));
  assert.deepEqual([r2.waiting, again.calls.length], [true, 0]);
});

test('no device key: nothing is asked of Kosmos+ and nothing is written; missing is said apart from a retry', async () => {
  for (const dk of [{ ok: false, retry: true, because: 'the device key could not be read just now' }, { ok: false, missing: true, because: 'remote access is not set up on this computer' }]) {
    wipe();
    const ensure = ensurer(okKey(A));
    const take = taker({ ok: true });
    const r = await run.runBackup({ roots: [] }, deps({ ensureMemberKey: ensure, takeSnapshot: take, deviceKey: () => dk }));
    assert.deepEqual([r.ok, r.retry === true, r.missing === true, ensure.calls.length, take.calls.length], [false, !!dk.retry, !!dk.missing, 0, 0], JSON.stringify(r));
    assert.equal(fs.existsSync(path.join(store.ROOT, 'backupstate')), false, 'state was written with no device key');
  }
  // A key that goes away between the first read and the snapshot: no snapshot, and the period's naming key is kept.
  let reads = 0;
  const take = taker({ ok: true });
  const r = await run.runBackup({ roots: [] }, deps({ ensureMemberKey: ensurer(okKey(A)), takeSnapshot: take, deviceKey: () => (++reads === 1 ? DEV : { ok: false, retry: true, because: 'gone' }) }));
  assert.deepEqual([r.ok, r.retry, take.calls.length], [false, true, 0]);
  assert.equal(backupstate.readState(A.org, A.member).state.periods[0].label, WEEK);
});

test('a state that cannot be written before the snapshot: no snapshot, and the answer never claims the backup ran', async () => {
  await run.runBackup({ roots: [] }, deps({ ensureMemberKey: ensurer(okKey(A)), takeSnapshot: taker({ ok: true }) }));
  // Between the run's read and its first write, the file stops being this computer's (the key step stands in for
  // whatever changed it): writeState refuses to replace it.
  const f = backupstate.fileFor(A.org, A.member);
  const ensure = async () => { fs.writeFileSync(f, 'not ours'); return okKey(A); };
  const take = taker({ ok: true });
  const r = await run.runBackup({ roots: [] }, deps({ ensureMemberKey: ensure, takeSnapshot: take }));
  assert.equal(take.calls.length, 0);
  assert.deepEqual([r.ok, r.refusedState], [false, true], JSON.stringify(r));
  assert.match(r.because, /no backup was taken/);
  assert.doesNotMatch(r.because, /ran/);
  assert.equal(fs.readFileSync(f, 'utf8'), 'not ours', 'the file was replaced');
});

test('runs are one at a time', async () => {
  let inside = 0, most = 0;
  const take = taker(async () => { inside++; most = Math.max(most, inside); await new Promise((res) => setTimeout(res, 20)); inside--; return { ok: true }; });
  await Promise.all([1, 2, 3].map(() => run.runBackup({ roots: [] }, deps({ ensureMemberKey: ensurer(okKey(A)), takeSnapshot: take }))));
  assert.deepEqual([take.calls.length, most], [3, 1]);
});

test('a pointer that cannot be written: the run stops with its own sentence, and no snapshot', async () => {
  // The pointer path is a folder: reading it gives none, writing the learned pair fails.
  fs.mkdirSync(path.join(store.ROOT, 'backupstate', 'current.json'), { recursive: true });
  fs.writeFileSync(path.join(store.ROOT, 'backupstate', 'current.json', 'x'), '');
  const take = taker({ ok: true });
  const r = await run.runBackup({ roots: [] }, deps({ ensureMemberKey: ensurer(okKey(A)), takeSnapshot: take }));
  assert.deepEqual([r.ok, take.calls.length], [false, 0]);
  assert.match(r.because, /could not note which company/);
  r.because = 'changed by the caller';   // a copy: the next refusal is unchanged
  const again = await run.runBackup({ roots: [] }, deps({ ensureMemberKey: ensurer(okKey(A)), takeSnapshot: take }));
  assert.match(again.because, /could not note which company/);
});

test('never throws: an error inside the run itself is a fixed sentence, never its message', async () => {
  await run.runBackup({ roots: [] }, deps({ ensureMemberKey: ensurer(okKey(A)), takeSnapshot: taker({ ok: true }) }));
  await run.runBackup({ roots: [] }, deps({ ensureMemberKey: ensurer({ ok: false, waiting: true, because: 'once a day', ...A }) }));
  // A wait is held, so the key step reads the clock outside any guard of its own: the throw reaches runNow's.
  const r = await run.runBackup({ roots: [] }, deps({ ensureMemberKey: ensurer(okKey(A)), now: () => { throw new Error('/Users/someone/secret path'); } }));
  assert.equal(r.ok, false);
  assert.match(r.because, /^the backup could not run on this computer/);
  assert.doesNotMatch(JSON.stringify(r), /someone|secret/);
});

test('review 1: a lost pointer over a live state file reuses that pair\'s naming key and index', async () => {
  const first = taker({ ok: true, added: added(WEEK, 3), bucket: 'b1' });
  await run.runBackup({ roots: [] }, deps({ ensureMemberKey: ensurer(okKey(A)), takeSnapshot: first }));
  fs.rmSync(path.join(store.ROOT, 'backupstate', 'current.json'));
  const second = taker({ ok: true, added: new Map(), bucket: 'b1' });
  const r = await run.runBackup({ roots: [] }, deps({ ensureMemberKey: ensurer(okKey(A)), takeSnapshot: second }));
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.ok(second.calls[0].input.namingKey.equals(first.calls[0].input.namingKey), 'a fresh naming key replaced the kept one');
  assert.equal(second.calls[0].input.index.size, 3, 'the kept index was dropped');
});

test('review 1: a first run whose key step refuses keeps the pair and that answer, and sends nothing more', async () => {
  const ensure = ensurer({ ok: false, waiting: true, pendingEpoch: 2, because: 'once a day', ...A });
  const take = taker({ ok: true });
  const r = await run.runBackup({ roots: [] }, deps({ ensureMemberKey: ensure, takeSnapshot: take }));
  assert.deepEqual([r.ok, r.waiting, ensure.calls.length, take.calls.length], [false, true, 1, 0]);
  assert.deepEqual(pointer(), { v: 1, ...A });
  assert.ok(backupstate.readState(A.org, A.member).state.job.waitUntilMs > NOW, 'the wait was not kept');
  // The next run waits it out without asking.
  const again = ensurer(okKey(A));
  await run.runBackup({ roots: [] }, deps({ ensureMemberKey: again, now: () => NOW + 60 * 1000 }));
  assert.equal(again.calls.length, 0);
});

test('review 1: a state that cannot be written AFTER the run keeps the run\'s own answer; "ran" only when a snapshot was taken', async () => {
  await run.runBackup({ roots: [] }, deps({ ensureMemberKey: ensurer(okKey(A)), takeSnapshot: taker({ ok: true }) }));
  const f = backupstate.fileFor(A.org, A.member);
  // A snapshot taken, then the file stops being ours before the final write.
  const took = await run.runBackup({ roots: [] }, deps({ ensureMemberKey: ensurer(okKey(A)), takeSnapshot: taker(() => { fs.writeFileSync(f, 'not ours'); return { ok: true, manifestKey: 'm9' }; }) }));
  assert.deepEqual([took.ok, took.manifestKey, took.stateNotKept, took.refusedState], [true, 'm9', true, true], JSON.stringify(took));
  assert.match(took.stateBecause, /the backup ran/);
  // No snapshot (a wait), and the file stops being ours during the key step: the wait's flags stand, and no "ran".
  backupstate.discardState(A.org, A.member);
  await run.runBackup({ roots: [] }, deps({ ensureMemberKey: ensurer(okKey(A)), takeSnapshot: taker({ ok: true }) }));
  const waited = await run.runBackup({ roots: [] }, deps({ ensureMemberKey: async () => { fs.writeFileSync(f, 'not ours'); return { ok: false, waiting: true, pendingEpoch: 2, because: 'once a day', ...A }; } }));
  assert.deepEqual([waited.ok, waited.waiting, waited.pendingEpoch, waited.stateNotKept], [false, true, 2, true], JSON.stringify(waited));
  assert.doesNotMatch(waited.stateBecause, /ran/);
});

test('review 2: an ok key whose answer names no pair is said as that; learnPair never reaches the caller', async () => {
  const r = await run.runBackup({ roots: [] }, deps({ ensureMemberKey: ensurer({ ok: true, epoch: 1, publicKey: PK }), takeSnapshot: taker({ ok: true }) }));
  assert.deepEqual([r.ok, 'learnPair' in r], [false, false], JSON.stringify(r));
  assert.match(r.because, /did not name the company/);
});

test('review 2: lostEpochIgnored and leftOut reach the caller', async () => {
  const bad = new Map([['not-a-name', { key: 'x', lockedUntilMs: 1, memberKeyId: MKID }]]);
  await run.runBackup({ roots: [] }, deps({ ensureMemberKey: ensurer(okKey(A)), takeSnapshot: taker({ ok: true }) }));
  const r = await run.runBackup({ roots: [] }, deps({ ensureMemberKey: ensurer(Object.assign(okKey(A), { lostEpochIgnored: true })), takeSnapshot: taker({ ok: true, added: bad, bucket: 'b1' }) }));
  assert.deepEqual([r.ok, r.lostEpochIgnored, r.leftOut], [true, true, 1], JSON.stringify(r));
});

test('end to end: a run through the REAL snapshot is restored by the real restore with nothing but the member key and the device key', async () => {
  const bf = require('./backupformat');
  const br = require('./backuprestore');
  const { hpkeKeyPair } = require('./hpke');
  const member = hpkeKeyPair();
  const dev = crypto.generateKeyPairSync('ed25519');
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aw-backuprun-e2e-')));
  const root = path.join(base, 'kosmos');
  fs.mkdirSync(path.join(root, 'agents', 'a'), { recursive: true });
  const files = { 'agents/a/notes.md': Buffer.from('plain notes\n'), 'readme.txt': Buffer.from('hello'),
    'agents/a/long.md': Buffer.from(Array.from({ length: 20000 }, (_, i) => `line ${i} of a long file\n`).join('')) };
  for (const [rel, b] of Object.entries(files)) fs.writeFileSync(path.join(root, rel), b);
  // A store standing in for both uploaders, handing out keys in the run's week, under the run's pair and epoch.
  const objects = new Map(), manifests = [];
  let n = 0;
  const LOCKED = Date.parse('2026-11-11T00:15:00Z');
  const uploadChunks = async (d, batch) => {
    const keys = new Map(), lockedUntil = new Map();
    for (const { name, object } of batch) { const key = `${A.org}/${A.member}/1/${WEEK}/k${++n}`; objects.set(key, Buffer.from(object)); keys.set(name, key); lockedUntil.set(name, LOCKED); }
    return { ok: true, keys, lockedUntil, bucket: 'bucket/' };
  };
  const uploadManifest = async (d, bytes) => { manifests.push(bytes); return { ok: true, key: `${A.org}/${A.member}/1/${WEEK}/m${manifests.length}`, lockedUntilMs: LOCKED }; };
  let sealedCtx;   // the context the run gave the snapshot (the snapshot id is the run's own)
  const takeSnapshot = (input) => { sealedCtx = input.ctx; return snap.takeSnapshot(input, { now: () => NOW, uploadChunks, uploadManifest }); };
  try {
    const ensure = ensurer({ ok: true, epoch: 1, publicKey: member.pk, ...A });
    const r = await run.runBackup({ roots: [{ name: 'work', path: root }] }, deps({ ensureMemberKey: ensure, takeSnapshot, deviceKey: () => ({ ok: true, privateKey: dev.privateKey }) }));
    assert.equal(r.ok, true, r.because);
    assert.equal(manifests.length, 1);
    // The restore side knows its member key, the device's public key and the context. It is given NO naming key: the
    // manifest carries it (slice (a)), and nothing else stores one.
    const kept = backupstate.readState(A.org, A.member).state;
    const committed = new Map();
    const sink = { begin(p) { const parts = []; return { write(b) { parts.push(Buffer.from(b)); }, commit() { committed.set(p, Buffer.concat(parts)); }, abort() {} }; } };
    const opened = bf.openManifest(member.sk, dev.publicKey, sealedCtx, manifests[0]);
    assert.ok(opened, 'the manifest opens with the device key and the run\'s context');
    const rr = await br.restoreSnapshot({ memberSk: member.sk, devicePubAtSnapshot: dev.publicKey, ctx: sealedCtx, manifestObject: manifests[0],
      fetchChunk: (name) => objects.get(opened.objects[name]) || null, sink, maxTotalBytes: 2 ** 40 });
    assert.equal(rr.failed.length, 0, JSON.stringify(rr.failed));
    for (const [rel, b] of Object.entries(files)) assert.ok(committed.get('work/' + rel) && committed.get('work/' + rel).equals(b), rel);
    assert.equal(kept.periods[0].index.size, Object.keys(opened.objects).length, 'every stored chunk is in the kept index');
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});

test('review 4: a refused or failed snapshot is never called a backup that ran, even when the final write fails', async () => {
  await run.runBackup({ roots: [] }, deps({ ensureMemberKey: ensurer(okKey(A)), takeSnapshot: taker({ ok: true }) }));
  const f = backupstate.fileFor(A.org, A.member);
  for (const answer of [{ ok: false, overAllowance: true, because: 'the week is used up' }, new Error('boom')]) {
    backupstate.discardState(A.org, A.member);
    await run.runBackup({ roots: [] }, deps({ ensureMemberKey: ensurer(okKey(A)), takeSnapshot: taker({ ok: true }) }));
    const r = await run.runBackup({ roots: [] }, deps({ ensureMemberKey: ensurer(okKey(A)), takeSnapshot: async () => { fs.writeFileSync(f, 'not ours'); if (answer instanceof Error) throw answer; return answer; } }));
    assert.deepEqual([r.ok, r.stateNotKept], [false, true], JSON.stringify(r));
    assert.doesNotMatch(r.stateBecause, /ran/, JSON.stringify(answer));
  }
});

test('review 6: every result names the pair the run worked under, so a refused file can be set aside by its pair', async () => {
  await run.runBackup({ roots: [] }, deps({ ensureMemberKey: ensurer(okKey(A)), takeSnapshot: taker({ ok: true }) }));
  // Kosmos+ now names B, whose file is not this computer's: the refusal is about B, and says so.
  fs.mkdirSync(path.dirname(backupstate.fileFor(B.org, B.member)), { recursive: true });
  fs.writeFileSync(backupstate.fileFor(B.org, B.member), 'not ours');
  const r = await run.runBackup({ roots: [] }, deps({ ensureMemberKey: ensurer(okKey(B)), takeSnapshot: taker({ ok: true }) }));
  assert.deepEqual([r.ok, r.refusedState, r.pair], [false, true, B], JSON.stringify(r));
  // The caller can act on it: set B's file aside, and the next run goes on under B.
  assert.equal(backupstate.discardState(r.pair.org, r.pair.member).ok, true);
  const take = taker({ ok: true, manifestKey: 'm' });
  const next = await run.runBackup({ roots: [] }, deps({ ensureMemberKey: ensurer(okKey(B)), takeSnapshot: take }));
  assert.deepEqual([next.ok, next.pair, take.calls[0].input.ctx.org], [true, B, 'org2'], JSON.stringify(next));
  // A run that never learned a pair names none.
  wipe();
  const none = await run.runBackup({ roots: [] }, deps({ ensureMemberKey: ensurer({ ok: false, because: 'no answer' }) }));
  assert.equal('pair' in none, false);
});

test('#7746 item 2: a company run keeps at most its allowance (200000) in the index; a plan keeps its own, never above 600000', async () => {
  assert.equal(snap.indexCapFor(undefined), 200000);
  assert.equal(snap.indexCapFor(100), 200000, 'a small plan is never below a company\'s allowance');
  assert.equal(snap.indexCapFor(500), 600000, 'the top plan');
  // A company run whose snapshot reports more rows than its allowance: the kept index stops at the allowance.
  const big = added(WEEK, 200005);
  const take = taker({ ok: true, added: big, bucket: 'b1' });
  const r = await run.runBackup({ roots: [] }, deps({ ensureMemberKey: ensurer(okKey(A)), takeSnapshot: take }));
  assert.equal(r.ok, true, r.because);
  assert.equal(r.leftOut, 5, 'the rows past the allowance are said, not kept');
  assert.equal(backupstate.readState(A.org, A.member).state.periods[0].index.size, 200000);
  // withRun takes the cap it is given (and a larger one than the rows need keeps them all). Its clamp at MAX_INDEX
  // (600000) is not exercised here: that would take more than 600000 rows.
  const p = { label: WEEK, namingKey: crypto.randomBytes(32), bucket: 'b1', index: new Map() };
  const out = backupstate.withRun({ job: {}, periods: [] }, p, { added: added(WEEK, 3), bucket: 'b1' }, { maxIndex: 2 });
  assert.equal(out.periods[0].index.size, 2); assert.equal(out.leftOut, 1);
  const noCap = backupstate.withRun({ job: {}, periods: [] }, p, { added: added(WEEK, 3), bucket: 'b1' }, { maxIndex: 10 ** 9 });
  assert.equal(noCap.periods[0].index.size, 3);
});

test('#7746 item 3: a measured stop is kept in the state and handed to the next run; a run that finishes forgets it', async () => {
  const stopShape = { files: 3, bytes: 900, budget: 5000, at: NOW, roots: 'ab'.repeat(8), period: WEEK };
  const take = taker({ ok: false, tooLarge: true, personActs: true, because: 'too many pieces', measuredStop: stopShape, added: new Map(), bucket: null },
    { ok: false, tooLarge: true, personActs: true, stoppedBefore: true, because: 'did not try again', added: new Map(), bucket: null },
    { ok: true, added: added(WEEK, 2), bucket: 'b1' });
  await run.runBackup({ roots: [] }, deps({ ensureMemberKey: ensurer(okKey(A)), takeSnapshot: take, planGb: 25 }));
  assert.deepEqual(backupstate.readState(A.org, A.member).state.stop, stopShape, 'kept');
  assert.equal('measuredStop' in (await run.runBackup({ roots: [] }, deps({ ensureMemberKey: ensurer(okKey(A)), takeSnapshot: taker({ ok: false, tooLarge: true, personActs: true, because: 'z', measuredStop: stopShape, added: new Map(), bucket: null }), planGb: 25 }))), false, 'not passed on to the caller');
  await run.runBackup({ roots: [] }, deps({ ensureMemberKey: ensurer(okKey(A)), takeSnapshot: take, planGb: 25 }));
  assert.deepEqual(backupstate.readState(A.org, A.member).state.stop, stopShape, 'an early stop leaves the kept stop as it was');
  await run.runBackup({ roots: [] }, deps({ ensureMemberKey: ensurer(okKey(A)), takeSnapshot: take, planGb: 25 }));
  assert.deepEqual(take.calls[1].input.priorStop, stopShape, 'handed to the next run');
  assert.deepEqual(take.calls[2].input.priorStop, stopShape);
  assert.equal('stop' in backupstate.readState(A.org, A.member).state, false, 'forgotten once a run finished');
});

test('#7746 item 3: a second pass in a granted week is never handed the stop its first pass just measured', async () => {
  // A synthetic first answer: takeSnapshot never gives newPeriod and measuredStop together (the measured stop comes after
  // the grant). It stands for any first pass that measured a stop and then moved to a granted week.
  const stopShape = { files: 3, bytes: 900, budget: 5000, at: NOW, roots: 'ab'.repeat(8), period: WEEK };
  const take = taker({ ok: false, newPeriod: true, grantedPeriod: NEXT, tooLarge: true, personActs: true, because: 'x', measuredStop: stopShape, added: new Map(), bucket: null },
    { ok: false, tooLarge: true, personActs: true, because: 'y', added: new Map(), bucket: null });
  await run.runBackup({ roots: [] }, deps({ ensureMemberKey: ensurer(okKey(A)), takeSnapshot: take, planGb: 25 }));
  assert.equal(take.calls.length, 2, 'premise: two passes');
  assert.equal('priorStop' in take.calls[1].input, false);
});

test('#7746 item 3: a kept stop older than 28 days is not handed on, so one real attempt is made', async () => {
  const base = { files: 3, bytes: 900, budget: 5000, roots: 'ab'.repeat(8), period: WEEK };
  const old = { ...base, at: NOW - 29 * 24 * 3600 * 1000 };
  const fresh = { ...base, at: NOW - 27 * 24 * 3600 * 1000 };
  const ahead = { ...base, at: NOW + 3600 * 1000 };   // measured by a clock that was ahead
  for (const [stop, handed] of [[old, false], [fresh, true], [ahead, false]]) {
    wipe();
    const first = taker({ ok: true, added: added(WEEK, 1), bucket: 'b1' });
    await run.runBackup({ roots: [] }, deps({ ensureMemberKey: ensurer(okKey(A)), takeSnapshot: first, planGb: 25 }));
    const st = backupstate.readState(A.org, A.member).state;
    backupstate.writeState(A.org, A.member, Object.assign({}, st, { stop }));
    const take = taker({ ok: false, tooLarge: true, personActs: true, because: 'x', added: new Map(), bucket: null });
    await run.runBackup({ roots: [] }, deps({ ensureMemberKey: ensurer(okKey(A)), takeSnapshot: take, planGb: 25 }));
    assert.equal('priorStop' in take.calls[0].input, handed, JSON.stringify(stop));
  }
});

test('#7746 item 5: checkpoints that could not be kept are counted on the run\'s answer; none lost says nothing', async () => {
  for (const [failing, want] of [[true, 2], [false, undefined]]) {
    wipe();
    const take = async (input, sd) => {
      await sd.checkpoint(added(WEEK, 2), 'b1');
      await sd.checkpoint(added(WEEK, 2), 'b1');
      return { ok: true, added: added(WEEK, 4), bucket: 'b1' };
    };
    const real = backupstate.writeStateAsync;
    let inCheckpoint = 0;
    backupstate.writeStateAsync = async (...a) => {
      // The run writes once before the snapshot and once after it; the two in between are the checkpoints.
      if (failing && ++inCheckpoint > 1 && inCheckpoint <= 3) throw new Error('disk full');
      return real(...a);
    };
    let r;
    try { r = await run.runBackup({ roots: [] }, deps({ ensureMemberKey: ensurer(okKey(A)), takeSnapshot: take, planGb: 25 })); }
    finally { backupstate.writeStateAsync = real; }
    assert.equal(r.ok, true, r.because);
    assert.equal(r.checkpointsLost, want);
  }
});

test('#7775: sealedInProcess rides the run\'s answer, so the personal panel can say it', async () => {
  for (const how of ['no-worker', undefined]) {
    wipe();
    const take = taker(Object.assign({ ok: true, added: added(WEEK, 1), bucket: 'b1' }, how ? { sealedInProcess: how } : {}));
    const r = await run.runBackup({ roots: [] }, deps({ ensureMemberKey: ensurer(okKey(A)), takeSnapshot: take, planGb: 25 }));
    assert.equal(r.ok, true, r.because);
    assert.equal(r.sealedInProcess, how);
  }
});

test('kosmos#10544 slice (i): the pool block is kept only with the pool on, and its naming key goes to the snapshot', async () => {
  const P = { org: 'org-pool-10544', member: 'acct1' };
  const pname = crypto.randomBytes(32).toString('hex');
  // Off (the default): no pool key goes to the snapshot and the state file holds no pool block.
  const off = taker({ ok: true, added: added(WEEK, 1, P), bucket: 'b1', poolNames: [pname] });
  const r0 = await run.runBackup({ roots: [] }, deps({ ensureMemberKey: ensurer(okKey(P, 4)), takeSnapshot: off, pool: false }));
  assert.equal(r0.ok, true, r0.because);
  assert.equal('poolNamingKey' in off.calls[0].input, false);
  assert.equal('pool' in backupstate.readState(P.org, P.member).state, false);
  // On: the epoch's block is on disk before the snapshot, its key is the one handed over, and no names are kept in it.
  const on = taker({ ok: true, added: added(WEEK, 1, P), bucket: 'b1', poolNames: [pname] });
  const r1 = await run.runBackup({ roots: [] }, deps({ ensureMemberKey: ensurer(okKey(P, 4)), takeSnapshot: on, pool: true }));
  assert.equal(r1.ok, true, r1.because);
  assert.equal('poolNames' in r1, false, 'the pool names are not handed to the caller');
  const { input, onDisk } = on.calls[0];
  assert.equal(onDisk.state.pool.epoch, '4');
  assert.ok(onDisk.state.pool.namingKey.equals(input.poolNamingKey), 'the pool key was not on disk first');
  assert.equal(input.poolNamingKey.equals(input.namingKey), false, 'the pool key is not the week\'s key');
  const after = backupstate.readState(P.org, P.member).state;
  assert.ok(after.pool.namingKey.equals(input.poolNamingKey));
  assert.equal('names' in after.pool, false, 'the names the snapshot computed are not kept: nothing is in a pool yet');
  // A second run in the same epoch reuses the key; turned off again, the block is kept.
  const again = taker({ ok: true, added: added(WEEK, 1, P), bucket: 'b1' });
  await run.runBackup({ roots: [] }, deps({ ensureMemberKey: ensurer(okKey(P, 4)), takeSnapshot: again, pool: true }));
  assert.ok(again.calls[0].input.poolNamingKey.equals(input.poolNamingKey));
  await run.runBackup({ roots: [] }, deps({ ensureMemberKey: ensurer(okKey(P, 4)), takeSnapshot: taker({ ok: true, bucket: 'b1' }), pool: false }));
  assert.ok(backupstate.readState(P.org, P.member).state.pool.namingKey.equals(input.poolNamingKey), 'turning the pool off keeps its block');
  // A snapshot that fails with the pool on: the block stays on disk, the same key.
  const failed = taker({ ok: false, because: 'the upload failed' });
  const rf = await run.runBackup({ roots: [] }, deps({ ensureMemberKey: ensurer(okKey(P, 4)), takeSnapshot: failed, pool: true }));
  assert.equal(rf.ok, false);
  assert.ok(failed.calls[0].input.poolNamingKey.equals(input.poolNamingKey));
  assert.ok(backupstate.readState(P.org, P.member).state.pool.namingKey.equals(input.poolNamingKey));
});

test('kosmos#10544 slice (i): KOSMOS_BACKUP_POOL turns the pool on only when it is "1" (trimmed), and is off by default', async () => {
  const saved = process.env.KOSMOS_BACKUP_POOL;
  try {
    for (const [value, on] of [[undefined, false], ['0', false], ['', false], ['true', false], ['1', true], [' 1 ', true]]) {
      if (value === undefined) delete process.env.KOSMOS_BACKUP_POOL; else process.env.KOSMOS_BACKUP_POOL = value;
      const P = { org: `org-pool-env-${String(value).trim() || 'unset'}-${on}`, member: 'acct1' };
      const t = taker({ ok: true, added: added(WEEK, 1, P), bucket: 'b1' });
      const r = await run.runBackup({ roots: [] }, deps({ ensureMemberKey: ensurer(okKey(P, 2)), takeSnapshot: t }));
      assert.equal(r.ok, true, r.because);
      assert.equal('poolNamingKey' in t.calls[0].input, on, `KOSMOS_BACKUP_POOL=${JSON.stringify(value)}`);
      assert.equal('pool' in backupstate.readState(P.org, P.member).state, on, `KOSMOS_BACKUP_POOL=${JSON.stringify(value)}`);
    }
  } finally {
    if (saved === undefined) delete process.env.KOSMOS_BACKUP_POOL; else process.env.KOSMOS_BACKUP_POOL = saved;
  }
});

/* kosmos#12032: grant requests are paced per period, from what each run says it sent. */
test('#12032: a run that sent a manifest request paces the next for 4 hours; one that sent none does not; lastSealed is handed on', async () => {
  wipe();
  const H = 3600 * 1000, hash = 'a'.repeat(64);
  let t = NOW;
  const d = (take) => deps({ now: () => t, ensureMemberKey: ensurer(okKey(A)), takeSnapshot: take });
  // The snapshot calls beforeManifest just before its first request (review 2: not before the walk).
  const disk = () => backupstate.readState(A.org, A.member).state.periods[0];
  let before, during, kept0, atHook;
  const sent = async (input, sd) => {
    before = disk();
    // As takeSnapshot does: one map of everything this run uploaded, handed to each checkpoint and to the hook.
    const up = added(WEEK, 1);
    await sd.checkpoint(up, 'b1');
    kept0 = disk();
    for (const [n, e] of added(WEEK, 2)) up.set(n, e);
    assert.equal(await sd.beforeManifest(up, 'b1'), true);
    atHook = disk();
    await sd.checkpoint(added(WEEK, 1), 'b1');
    during = disk();
    return { ok: true, manifestKey: 'm1', added: added(WEEK), bucket: 'b1', files: 3, manifestAsks: 1, askedAt: NOW, sealedHash: hash };
  };
  assert.equal((await run.runBackup({ roots: [{ name: 'work', path: SANDBOX }] }, Object.assign(d(sent), { planGb: 25 }))).ok, true);
  assert.equal(before.manifestAsks, undefined, 'nothing reserved before the walk: a run killed in its uploads waits for nothing');
  assert.equal(kept0.manifestAsks, undefined, 'nor by a checkpoint before the manifest step');
  // The reservation keeps every chunk the checkpoint kept, plus what the hook was handed (review 3: it erased them).
  assert.equal(atHook.bucket, 'b1');
  assert.equal(kept0.index.size, 1, 'the checkpoint kept its row');
  assert.equal(atHook.index.size, kept0.index.size + 2, 'no checkpointed row lost by the reservation');
  assert.equal(atHook.manifestAsks, require('./backupupload').MAX_REGRANTS + 1);
  // What a run killed in its manifest step leaves: the most one run can send, reserved with the time, kept by checkpoints.
  assert.deepEqual([during.manifestAsks, during.askedAt, during.askedFor], [require('./backupupload').MAX_REGRANTS + 1, NOW, `1:${MKID}`]);
  const kept = backupstate.readState(A.org, A.member).state.periods[0];
  assert.deepEqual([kept.manifestAsks, kept.askedAt, kept.sealed], [1, NOW, hash], 'the run\'s own write keeps the real count');
  t = NOW + H;
  const early = taker(() => { throw new Error('a paced run must not take a snapshot'); });
  const r2 = await run.runBackup({ roots: [{ name: 'work', path: SANDBOX }] }, d(early));
  assert.equal(r2.paced, true, JSON.stringify(r2));
  assert.equal(r2.ok, false);
  assert.equal(early.calls.length, 0);
  t = NOW + run.PACE_MS;
  const later = taker(() => ({ ok: false, because: 'the walk failed', manifestAsks: 0 }));
  await run.runBackup({ roots: [{ name: 'work', path: SANDBOX }] }, d(later));
  assert.equal(later.calls.length, 1, 'CONTROL: after 4 hours it runs');
  assert.equal(later.calls[0].input.lastSealed, hash, 'the completed manifest\'s hash is handed on');
  t += 60 * 1000;
  const next = taker(() => ({ ok: false, because: 'again', manifestAsks: 0, askedAt: t }));
  await run.runBackup({ roots: [{ name: 'work', path: SANDBOX }] }, d(next));
  assert.equal(next.calls.length, 1, 'a run that sent no request starts no 4-hour wait');
});

test('#12032: no run starts once 40 manifest requests were sent in the period', async () => {
  wipe();
  let t = NOW;
  const d = (take) => deps({ now: () => t, ensureMemberKey: ensurer(okKey(A)), takeSnapshot: take });
  const burn = taker(() => ({ ok: false, because: 'granted, then lost', manifestAsks: run.ASK_CAP, askedAt: NOW }));
  await run.runBackup({ roots: [{ name: 'work', path: SANDBOX }] }, d(burn));
  t = NOW + 2 * run.PACE_MS;
  const after = taker(() => { throw new Error('over the cap'); });
  const r = await run.runBackup({ roots: [{ name: 'work', path: SANDBOX }] }, d(after));
  assert.equal(r.overAllowance, true, JSON.stringify(r));
  assert.equal(r.paced, undefined, 'the week is used up: the tick pauses until it starts');
  assert.equal(after.calls.length, 0);
});

test('#12032: the cap boundary (36 runs, 37 does not: 36 + the reservation of 4 is 40), and another member key is not paced by the old key\'s time', async () => {
  const H = 3600 * 1000;
  const R = require('./backupupload').MAX_REGRANTS + 1;
  for (const [asks, paced] of [[run.ASK_CAP - R, false], [run.ASK_CAP - R + 1, true]]) {
    wipe();
    let t = NOW;
    const d = (take, key = okKey(A)) => deps({ now: () => t, ensureMemberKey: ensurer(key), takeSnapshot: take });
    await run.runBackup({ roots: [] }, d(taker(() => ({ ok: false, because: 'lost', manifestAsks: asks, askedAt: NOW }))));
    t = NOW + run.PACE_MS;
    const r = await run.runBackup({ roots: [] }, d(taker(() => ({ ok: false, because: 'x', manifestAsks: 0 }))));
    assert.equal(r.overAllowance === true, paced, `${asks} asks`);
  }
  wipe();
  let t = NOW;
  const d = (take, key) => deps({ now: () => t, ensureMemberKey: ensurer(key), takeSnapshot: take });
  await run.runBackup({ roots: [] }, d(taker(() => ({ ok: true, manifestKey: 'm', added: added(WEEK), bucket: 'b1', manifestAsks: 1, askedAt: NOW, sealedHash: 'a'.repeat(64) })), okKey(A)));
  t = NOW + H;
  const same = await run.runBackup({ roots: [] }, d(taker(() => ({ ok: false, because: 'x' })), okKey(A)));
  assert.equal(same.paced, true, 'CONTROL: the same key is paced');
  const other = taker(() => ({ ok: false, because: 'x', manifestAsks: 0 }));
  const r = await run.runBackup({ roots: [] }, d(other, okKey(A, 2)));
  assert.equal(r.paced, undefined, 'a new epoch is not paced by the old one');
  assert.equal(other.calls.length, 1);
  assert.equal(other.calls[0].input.lastSealed, undefined, 'nor handed the old epoch\'s hash');
});

test('#12032: an answer without its count after the reservation keeps the reservation (never undercounts)', async () => {
  wipe();
  const take = async (input, sd) => { assert.equal(await sd.beforeManifest(new Map(), null), true); return null; };
  const r = await run.runBackup({ roots: [] }, deps({ ensureMemberKey: ensurer(okKey(A)), takeSnapshot: take }));
  assert.equal(r.ok, false);
  const kept = backupstate.readState(A.org, A.member).state.periods[0];
  assert.deepEqual([kept.manifestAsks, kept.askedAt], [require('./backupupload').MAX_REGRANTS + 1, NOW]);
});

test('#12032: the reservation drops the kept hash, so a run killed after its request never leaves a stale one', async () => {
  wipe();
  let t = NOW;
  const d = (take) => deps({ now: () => t, ensureMemberKey: ensurer(okKey(A)), takeSnapshot: take });
  await run.runBackup({ roots: [] }, d(async () => ({ ok: true, manifestKey: 'm', added: added(WEEK), bucket: 'b1', manifestAsks: 1, askedAt: NOW, sealedHash: 'a'.repeat(64) })));
  assert.equal(backupstate.readState(A.org, A.member).state.periods[0].sealed, 'a'.repeat(64), 'CONTROL: kept after a stored manifest');
  t = NOW + run.PACE_MS;
  let atHook;
  await run.runBackup({ roots: [] }, d(async (input, sd) => {
    assert.equal(input.lastSealed, 'a'.repeat(64));
    await sd.beforeManifest(new Map(), 'b1');
    atHook = backupstate.readState(A.org, A.member).state.periods[0];
    return { ok: false, because: 'killed', manifestAsks: 1, askedAt: t };
  }));
  assert.equal(atHook.sealed, undefined, 'what a kill after the request leaves');
  assert.equal(backupstate.readState(A.org, A.member).state.periods[0].sealed, undefined);
});

test('#12032: a manifest granted in the coordinator\'s next week is counted in that week (Baron\'s review)', async () => {
  wipe();
  const clock = () => NOW;
  const take = async (input, sd) => {
    assert.equal(sd.now, clock, 'the snapshot is handed the run\'s clock');
    assert.equal(await sd.beforeManifest(new Map(), null), true);
    return { ok: false, newPeriod: true, grantSpent: true, chargedPeriod: NEXT, because: 'stored under the next week', manifestAsks: 2, askedAt: NOW };
  };
  await run.runBackup({ roots: [] }, deps({ now: clock, ensureMemberKey: ensurer(okKey(A)), takeSnapshot: take }));
  const periods = backupstate.readState(A.org, A.member).state.periods;
  const at = (l) => periods.find((x) => x.label === l) || {};
  assert.equal(at(NEXT).manifestAsks, 2, 'charged to the week the coordinator named');
  assert.equal(at(NEXT).askedAt, NOW);
  assert.equal(at(WEEK).manifestAsks, undefined, 'and not to the week the run started in (its reservation undone)');
  // A clock still in the old week waits its 4 hours (review 6): this week's slot keeps the time.
  assert.equal(at(WEEK).askedAt, NOW);
  const again = await run.runBackup({ roots: [] }, deps({ now: () => NOW + 60 * 1000, ensureMemberKey: ensurer(okKey(A)), takeSnapshot: async () => { throw new Error('paced'); } }));
  assert.equal(again.paced, true, JSON.stringify(again));
});

test('#12032: a time before the last request (a clock set back) never paces', async () => {
  wipe();
  let t = NOW;
  const d = (take) => deps({ now: () => t, ensureMemberKey: ensurer(okKey(A)), takeSnapshot: take });
  await run.runBackup({ roots: [] }, d(taker(() => ({ ok: false, because: 'x', manifestAsks: 1, askedAt: NOW }))));
  t = NOW - 60 * 1000;
  const back = taker(() => ({ ok: false, because: 'x', manifestAsks: 0 }));
  const r = await run.runBackup({ roots: [] }, d(back));
  assert.equal(r.paced, undefined);
  assert.equal(back.calls.length, 1);
});

test('#12032: a count moved to another week drops this week\'s kept hash, with or without a time (reviews 7 to 9)', async () => {
  for (const askedAt of [NOW, undefined]) {
    wipe();
    const T0 = NOW - run.PACE_MS;
    await run.runBackup({ roots: [] }, deps({ now: () => T0, ensureMemberKey: ensurer(okKey(A)), takeSnapshot: async () => ({ ok: true, manifestKey: 'm', added: added(WEEK), bucket: 'b1', manifestAsks: 1, askedAt: T0, sealedHash: 'a'.repeat(64) }) }));
    assert.equal(backupstate.readState(A.org, A.member).state.periods[0].sealed, 'a'.repeat(64), 'CONTROL: the hash is kept');
    await run.runBackup({ roots: [] }, deps({ now: () => NOW, ensureMemberKey: ensurer(okKey(A)), takeSnapshot: async (input, sd) => {
      await sd.beforeManifest(new Map(), null);
      return Object.assign({ ok: false, newPeriod: true, grantSpent: true, chargedPeriod: NEXT, because: 'x', manifestAsks: 2 }, askedAt ? { askedAt } : {});
    } }));
    const w = backupstate.readState(A.org, A.member).state.periods.find((x) => x.label === WEEK);
    assert.equal(w.sealed, undefined, `the hash is dropped (askedAt ${askedAt})`);
    assert.equal(w.manifestAsks, 1, 'the first run\'s count stands');
  }
});

test('kosmos#10544 slice c2b: statEntries and statEntriesDropped are not handed to the caller (a control field is)', async () => {
  const P = { org: 'org-statstrip-10544', member: 'acct1' };
  const entry = { path: 'a.txt', size: 1, mtimeNs: '1', ctimeNs: '1', ino: '1', scanKey: 'c'.repeat(64), skipped: true };
  for (const answer of [
    { ok: true, added: added(WEEK, 1, P), bucket: 'b1', statEntries: [entry], files: 7 },
    { ok: true, added: added(WEEK, 1, P), bucket: 'b1', statEntriesDropped: true, files: 7 },
  ]) {
    const r = await run.runBackup({ roots: [] }, deps({ ensureMemberKey: ensurer(okKey(P, 4)), takeSnapshot: taker(answer), pool: true }));
    assert.equal(r.ok, true, r.because);
    assert.equal('statEntries' in r, false);
    assert.equal('statEntriesDropped' in r, false);
    assert.equal(r.files, 7, 'CONTROL: a field beside them is still handed on');
  }
});

test('kosmos#10544 c2c C24: backuprun never hands the snapshot a pool input, with the switch on or off (without the test seam)', async () => {
  for (const on of [false, true]) {
    const P = { org: `org-c24-${on}`, member: 'acct1' };
    const t = taker({ ok: true, added: added(WEEK, 1, P), bucket: 'b1' });
    const r = await run.runBackup({ roots: [] }, deps({ ensureMemberKey: ensurer(okKey(P, 3)), takeSnapshot: t, pool: on }));
    assert.equal(r.ok, true, r.because);
    assert.equal(t.calls.length, 1);
    assert.equal('pool' in t.calls[0].input, false, `switch ${on}: no pool input`);
    assert.equal('poolNamingKey' in t.calls[0].input, on, `premise: the switch is ${on}`);
  }
});

/* kosmos#10544 c2c C33: the REAL takeSnapshot in pool mode behind backuprun. The wrapper adds what backuprun does not
   give (the pool input, the hooks, the plan's expectNothing and a manifest bound); the pool's storeBatch and extend pass
   are stand-ins, so nothing leaves the machine. */
function poolTaker(tree, over) {
  const pt = require('./backuppooltable');
  const calls = [];
  const fn = async (input, d) => {
    calls.push({ input, deps: d });
    const table = await pt.startTable(input.ctx.org, input.ctx.member, backupstate.forEpoch({}, String(input.ctx.epoch), { memberKeyId: 'ab'.repeat(16) }));
    const wide = { go: true, worstCase: { objects: 1000, bytes: 2 ** 40 }, weeklyCost: { objects: 10, bytes: 1000 } };
    const inp = Object.assign({}, input, { roots: undefined, root: tree, pool: { table, bucket: null, deadlineMs: Date.now() + 10 * 60 * 1000 } });
    const dd = Object.assign({}, d, { now: Date.now, statClock: () => Date.now() + 10_000, sleep: async () => {},
      poolGate: () => Object.assign({ remaining: { objects: 100000, bytes: 2 ** 50 } }, wide), poolRegate: () => ({ ...wide }),
      poolExtendPass: async (x, t, names) => ({ ok: true, asked: names.slice(), extended: names.slice(), demoted: [], bucketPrefix: null }),
      poolStoreBatch: async (x, t, items) => ({ ok: true, proved: new Map(items.map((i) => [i.name, { key: `${input.ctx.org}/${input.ctx.member}/1/pool/${i.name}`, lockedUntilMs: Date.now() + 38 * 24 * 3600 * 1000 }])), bucketPrefix: null, remaining: null, chargeAtRemaining: null, demoted: [] }),   // inside uploadManifest's ceiling
      uploadChunks: async () => { throw new Error('a pool run called a weekly uploader'); }, uploadManifest: async () => { throw new Error('a pool run called a weekly uploader'); } }, over);
    const r = await snap.takeSnapshot(inp, dd);
    calls[calls.length - 1].answer = r;
    return r;
  };
  fn.calls = calls;
  return fn;
}
function poolTree(files) {
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'kbrun-c33-')));
  const root = path.join(base, 'kosmos');
  for (const [rel, b] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), b); }
  return { root, done: () => fs.rmSync(base, { recursive: true, force: true }) };
}
const lines = (n, tag = '') => Buffer.from(Array.from({ length: n }, (_, i) => `line ${i}${tag} of a text file, ${i % 97} words\n`).join(''));

test('kosmos#10544 c2c C33: a pool plan stop and a pool backstop keep no stop; a pool newPeriod makes one take call; a weekly stop is kept', async () => {
  require('./secretmask').setKnownSecrets(['a-known-secret-for-backuprun-c33-Rk2']);
  const member = require('./hpke').hpkeKeyPair();
  const key = (P) => ({ ok: true, epoch: 1, publicKey: member.pk, ...P });
  const w = poolTree({ 'a/one.txt': lines(20), 'a/two.txt': lines(30, 't') });
  const NOT_TOP = ['measuredStop', 'newPeriod', 'grantedPeriod', 'tooLarge', 'personActs'];
  const rd = (P) => backupstate.readState(P.org, P.member).state;
  try {
    // (1) the plan's between-files stop
    const P1 = { org: 'org-c33-plan', member: 'acct1' };
    const t1 = poolTaker(w.root, { planExpectNothing: true, maxManifestJson: 1400 });
    await run.runBackup({ roots: [] }, deps({ now: Date.now, ensureMemberKey: ensurer(key(P1)), takeSnapshot: t1, pool: true, planGb: 1 }));
    assert.equal(t1.calls.length, 1);
    const a1 = t1.calls[0].answer;
    assert.equal(a1.pool.end, 'tooManyPieces', a1.pool.because);
    assert.equal(typeof a1.pool.measuredStop, 'object');
    for (const f of NOT_TOP) assert.equal(Object.hasOwn(a1, f), false, `plan stop: no top-level ${f}`);
    assert.equal('stop' in rd(P1), false, 'no stop kept');
    // (2) the backstop: the last file a read-time skip whose entry pushes the estimate over
    const grow = (f, b) => (f.endsWith('two.txt') ? { action: 'skip', verdict: 'x', why: 'x'.repeat(400) } : { action: 'store', data: b });
    let est = null;
    const P2 = { org: 'org-c33-back', member: 'acct1' };
    const cal = poolTaker(w.root, { planExpectNothing: true, scanFile: grow, onEstimate: (e) => { est = e; } });
    await run.runBackup({ roots: [] }, deps({ now: Date.now, ensureMemberKey: ensurer(key(P2)), takeSnapshot: cal, pool: true, planGb: 1 }));
    assert.equal(typeof est, 'number', 'premise: the estimate was read');
    const t2 = poolTaker(w.root, { planExpectNothing: true, scanFile: grow, maxManifestJson: est - 1 });
    await run.runBackup({ roots: [] }, deps({ now: Date.now, ensureMemberKey: ensurer(key(P2)), takeSnapshot: t2, pool: true, planGb: 1 }));
    const a2 = t2.calls[0].answer;
    assert.equal(a2.pool.end, 'tooManyPieces', a2.pool.because);
    assert.equal(typeof a2.pool.measuredStop, 'object');
    for (const f of NOT_TOP) assert.equal(Object.hasOwn(a2, f), false, `backstop: no top-level ${f}`);
    assert.equal('stop' in rd(P2), false, 'no stop kept');
    // (3) a pool newPeriod with next week granted: one take call
    const P3 = { org: 'org-c33-np', member: 'acct1' };
    const nextWeek = snap.periodOf(Date.now() + 7 * 24 * 3600 * 1000);
    const t3 = poolTaker(w.root, { poolStoreBatch: async () => ({ ok: false, end: 'newPeriod', because: 'the grant is for next week', grantedPeriod: nextWeek, proved: new Map(), bucketPrefix: null, remaining: null, chargeAtRemaining: null, demoted: [] }) });
    await run.runBackup({ roots: [] }, deps({ now: Date.now, ensureMemberKey: ensurer(key(P3)), takeSnapshot: t3, pool: true }));
    assert.equal(t3.calls[0].answer.pool.end, 'newPeriod', t3.calls[0].answer.pool.because);
    assert.equal(t3.calls[0].answer.pool.grantedPeriod, nextWeek);
    assert.equal(t3.calls.length, 1, 'one take call');
    // CONTROL (review round 8 N7): the same grant as a WEEKLY answer, newPeriod at the top, makes the second call.
    const P5 = { org: 'org-c33-np-weekly', member: 'acct1' };
    const t5 = taker({ ok: false, newPeriod: true, grantedPeriod: nextWeek, because: 'the grant is for next week', added: new Map(), bucket: null },
      { ok: false, because: 'stop here', added: new Map(), bucket: null });
    await run.runBackup({ roots: [] }, deps({ ensureMemberKey: ensurer(okKey(P5)), takeSnapshot: t5 }));
    assert.equal(t5.calls.length, 2, 'CONTROL: a top-level newPeriod is retried in the granted week');
    // CONTROL: a weekly answer with measuredStop is kept as today
    const P4 = { org: 'org-c33-weekly', member: 'acct1' };
    const stopShape = { files: 3, bytes: 900, budget: 5000, at: NOW, roots: 'ab'.repeat(8), period: WEEK };
    await run.runBackup({ roots: [] }, deps({ ensureMemberKey: ensurer(okKey(P4)), takeSnapshot: taker({ ok: false, tooLarge: true, personActs: true, because: 'too many pieces', measuredStop: stopShape, added: new Map(), bucket: null }), planGb: 25 }));
    assert.deepEqual(rd(P4).stop, stopShape, 'CONTROL: kept');
  } finally { w.done(); }
});
