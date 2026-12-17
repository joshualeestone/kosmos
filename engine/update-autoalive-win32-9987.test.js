'use strict';
/**
 * kosmos#9987, a follow-up to #9915's Windows writer. On Windows an automatic attempt leaves its record
 * (logs/install.auto) once begin() answers ok. When the helper then dies BEFORE it stops the board, the helper witness
 * (armWindowsHelperWitness) ends the attempt with this board still alive, and before this change nothing removed the
 * record: noteAutoEndedAlive returned at once on Windows. The next board start, however much later, read the record and
 * logged "did not finish" about an attempt that may have been days old. Now the witness removes it and keeps the hour's
 * hold in its own stamp (install.auto.failed), so a board restarted within the hour still holds.
 *
 * Harness as in update-autoretry-win32-9915.test.js: a "restart" is update.resetCache() with the install root kept on
 * disk; begin() is the injected setWindowsInstaller seam; the witness window is setWindowsHelperWitnessMs. With no update
 * journal in the update anchor (the sandbox's, set below), the witness reads the helper as never having begun the swap,
 * which is the case on the card.
 */
require('../test-support/tmpscope');
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
// Sandbox the data root (and so the Windows update anchor the witness reads its journal from) before requiring anything
// that freezes it: without it the witness would read THIS machine's real update journal (update.win32-arm.test.js does the same).
// Review 2: a named Kosmos's markers would take the sandbox root back out (worlds.preWorldEnv), and the anchor would be the REAL one.
delete process.env.KOSMOS_PRE_WORLD_ROOTS; delete process.env.KOSMOS_WORLD;
process.env.AGENT_WORKFORCE_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-autoalive-9987-data-'));
const update = require('./update');
const win32anchor = require('./win32anchor');
const win32apply = require('./win32apply');
const WIN_ONLY = process.platform !== 'win32' ? { skip: 'the win32 anchor path is not a real path on this host' } : {};

let server;
test.before(async () => {
  server = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ updates_paused: false })); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  process.env.KOSMOS_UPDATE_PAUSE_URL = `http://127.0.0.1:${server.address().port}/v1/meta`;
});
test.after(() => { server.close(); delete process.env.KOSMOS_UPDATE_PAUSE_URL; });

const V = '99.0.0';
const { version: RUNNING } = require('../package.json');   // the version this board runs, as #9915's and #10255's tests read it
const roots = [];
function boardLife(root, answer = { ok: true, helperPid: 4242 }) {
  root = root || fs.mkdtempSync(path.join(os.tmpdir(), 'autoalive-win32-9987-'));
  if (!roots.includes(root)) roots.push(root);
  const begins = [];
  const said = [];
  update.resetCache();
  update.setPlatform('win32', 'x64');
  update.setFetcher(async () => ({ ok: true, json: async () => ({ version: V, sha256: 'a'.repeat(64), versioned: 'kosmos-' + V + '-win-x64.zip' }) }));
  update.setInstalledRoot(() => root);
  update.setWindowsBundleRoot(() => root);
  update.setAutoPref(() => ({ on: true, ok: true }));
  update.setAutoLog((line) => said.push(line));
  update.setWindowsInstaller(() => { begins.push(Date.now()); return answer; });
  return { root, begins, said, record: path.join(root, 'logs', 'install.auto'), stamp: path.join(root, 'logs', 'install.auto.failed') };
}
function clear() {
  global.setTimeout = realSetTimeout;
  update.setFetcher(null); update.setInstalledRoot(null); update.setWindowsBundleRoot(null); update.setAutoPref(null);
  update.setWindowsInstaller(null); update.setAutoLog(null); update.setPlatform(null); update.setWindowsHelperWitnessMs(null);
  update.resetCache();
}
test.after(() => { for (const r of roots) fs.rmSync(r, { recursive: true, force: true }); fs.rmSync(process.env.AGENT_WORKFORCE_DATA, { recursive: true, force: true }); });
const settle = async () => { for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r)); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
/* kosmos#11371: the witness is fired by hand. On a real 20 ms timer a busy Mac fired it before the test had looked at the
   record. Its delay is a number nothing else uses, so only its own timer is caught; clear() puts setTimeout back. */
const WITNESS_MS = 60 * 60 * 1000 + 11371;
const realSetTimeout = global.setTimeout;
let witnessFire = null;
function holdWitness() {
  witnessFire = null;
  update.setWindowsHelperWitnessMs(WITNESS_MS);
  global.setTimeout = (fn, ms, ...args) => {
    if (ms !== WITNESS_MS) return realSetTimeout(fn, ms, ...args);
    witnessFire = fn;
    return { unref() {} };
  };
}
async function fireWitness() {
  assert.equal(typeof witnessFire, 'function', 'control: no witness was armed');
  witnessFire();
  await settle();
}

test('kosmos#9987 (Windows): a helper that dies before stopping the board leaves no record, and no later "did not finish"', async () => {
  try {
    holdWitness();
    const first = boardLife();
    await update.refresh(); await settle();
    assert.equal(first.begins.length, 1, 'control: the first look did not start the automatic update');
    assert.equal(fs.existsSync(first.record), true, 'control: begin() answered ok and no record was written');
    await fireWitness();   // the helper never stopped this board
    assert.equal(fs.existsSync(first.record), false, 'the record outlived the attempt the witness ended');
    assert.ok(first.said.some((l) => /did not finish/.test(l) && /update-apply\.log/.test(l) && !/install\.log/.test(l)),
      'no Windows line says the attempt ended with the board alive: ' + JSON.stringify(first.said));
    // A later board start: no stale "did not finish" line.
    const later = boardLife(first.root);
    assert.equal(update.noteAutoUpdateAtBoot(), null, 'the next boot still reported the ended attempt');
    assert.ok(!later.said.some((l) => /did not finish/.test(l)), 'a boot line still says the attempt did not finish: ' + JSON.stringify(later.said));
  } finally { clear(); }
});

test('kosmos#9987 (Windows): a board restarted within the hour after that still holds the next automatic attempt', async () => {
  try {
    holdWitness();
    const first = boardLife();
    await update.refresh(); await settle();
    // Review (challenge loop after the rebase): the hour runs from when the witness SAW the failure, not from the
    // attempt's start (which on Windows is minutes earlier, begin() downloading first). A gap is made between the two, so a
    // stamp dated from startedAt is caught.
    const startedAt = Date.parse(JSON.parse(fs.readFileSync(first.record, 'utf8')).startedAt);
    await wait(40);
    const beforeWitness = Date.now();
    assert.ok(Number.isFinite(startedAt) && startedAt < beforeWitness, 'control: the record\'s start is not before the witness');
    assert.equal(fs.existsSync(first.record), true, 'control: the witness fired before the "before" mark');
    await fireWitness();
    assert.equal(fs.existsSync(first.stamp), true, 'the hour\'s hold was not kept for a later board life');
    const stamp = JSON.parse(fs.readFileSync(first.stamp, 'utf8'));
    assert.equal(stamp.to, V, 'the stamp does not name the version that did not land');
    assert.ok(Date.parse(stamp.at) >= beforeWitness, 'the hour is dated from the attempt\'s start, not from when the witness saw it fail: ' + stamp.at);
    const next = boardLife(first.root);
    await update.refresh(); await settle();
    assert.equal(next.begins.length, 0, 'the restarted board started another automatic attempt within the hour');
    assert.ok(next.said.some((l) => /automatic installs held until/.test(l)), 'no line says the automatic install is held: ' + JSON.stringify(next.said));
  } finally { clear(); }
});

test('kosmos#9987 (Windows): after the hour the stamp is dropped and the next attempt starts (control)', async () => {
  try {
    const b = boardLife();
    fs.mkdirSync(path.dirname(b.stamp), { recursive: true });
    fs.writeFileSync(b.stamp, JSON.stringify({ to: V, at: new Date(Date.now() - 61 * 60 * 1000).toISOString() }) + '\n');
    await update.refresh(); await settle();
    assert.equal(b.begins.length, 1, 'a stamp older than the hour still held the next attempt');
    assert.equal(fs.existsSync(b.stamp), false, 'a stamp older than the hour was kept');
  } finally { clear(); }
});

test('kosmos#9987 (Windows): while the witness has not fired (the helper may still stop the board) the record stays (control)', async () => {
  try {
    holdWitness();
    const b = boardLife();
    await update.refresh(); await settle();
    await wait(40); await settle();
    assert.equal(fs.existsSync(b.record), true, 'the record was removed before the witness decided the helper had died');
    assert.ok(!b.said.some((l) => /did not finish/.test(l)), 'a "did not finish" line before the witness fired');
  } finally { clear(); }
});

/* Review (challenge-loop 2026-12-11, WARNING): the witness's only evidence that the helper died is its timer and a
   journal that reads absent or staged. A helper that was only SLOW and then swapped in the new version leaves the
   witness's stamp naming the version this board now runs. Pinned as the intended outcome, so a later change cannot make
   it worse unnoticed: no "did not finish" line, the stamp is dropped (the version landed), the next newer update is not
   held. The known cost stays pinned too: with the record gone, this boot has no "started again" line to say. The landed
   version is RUNNING (package.json), as the #9915 and #10255 tests model it. */
test('kosmos#9987 (Windows): the state the witness leaves when a slow helper then lands its version gives no hold and no false "did not finish"', async () => {
  try {
    const first = boardLife();
    fs.mkdirSync(path.dirname(first.stamp), { recursive: true });
    // What the witness leaves behind when the version it was waiting on then lands: its stamp, and no record.
    fs.writeFileSync(first.stamp, JSON.stringify({ to: RUNNING, at: new Date().toISOString() }) + '\n');
    assert.equal(fs.existsSync(first.record), false, 'control: the witness had already removed the record');
    const next = boardLife(first.root);   // the board the slow helper started, on the version it landed
    assert.equal(update.noteAutoUpdateAtBoot(), null, 'known cost changed: a boot line appeared with no record to read it from');
    await update.refresh(); await settle();
    assert.equal(fs.existsSync(first.stamp), false, 'a stamp for the version that landed was kept');
    assert.equal(next.begins.length, 1, 'the next newer update was held by a stamp for a version that already landed');
    assert.ok(!next.said.some((l) => /did not finish/.test(l)), 'a "did not finish" line about an update that landed: ' + JSON.stringify(next.said));
    assert.ok(!next.said.some((l) => /held until/.test(l)), 'a hold line about an update that landed: ' + JSON.stringify(next.said));
  } finally { clear(); }
});

/* Review (challenge-loop 2026-12-11, NIT): the notLanded guard on the witness's path. When the record names a version
   this board already runs, the witness removes the record and writes no stamp. */
test('kosmos#9987 (Windows): the witness writes no stamp for a record naming the version already running (control)', async () => {
  try {
    holdWitness();
    const b = boardLife();
    await update.refresh(); await settle();
    assert.equal(fs.existsSync(b.record), true, 'control: begin() answered ok and no record was written');
    const rec = JSON.parse(fs.readFileSync(b.record, 'utf8'));
    fs.writeFileSync(b.record, JSON.stringify(Object.assign(rec, { to: RUNNING })) + '\n');
    await fireWitness();
    assert.equal(fs.existsSync(b.record), false, 'the record outlived the attempt the witness ended');
    assert.equal(fs.existsSync(b.stamp), false, 'a stamp was written for a version this board already runs');
  } finally { clear(); }
});

/* Review 1: a VALID journal past 'staged' (written by win32apply's own writer, then advanced as runSteps does), so the
   witness's "the swap began" branch is the one exercised; the unreadable-journal branch has its own test below. */
test('kosmos#9987 (Windows): a valid journal past staged (the swap began) keeps the record for the board the helper starts (control)', WIN_ONLY, async () => {
  const anchor = win32anchor.anchorDir('win32', os.homedir(), process.env);
  const jp = win32apply.journalPathFor(anchor);
  assert.ok(path.resolve(anchor).toLowerCase().startsWith(path.resolve(process.env.AGENT_WORKFORCE_DATA).toLowerCase() + path.sep), 'the update anchor is not inside the test sandbox: ' + anchor);
  const pointer = path.join(anchor, win32anchor.POINTER_NAME);
  try {
    holdWitness();
    const b = boardLife();
    fs.mkdirSync(anchor, { recursive: true });
    fs.writeFileSync(pointer, path.join(b.root, 'app', 'engine'));
    win32apply.writeStagedJournal(jp, {
      root: b.root, anchor,
      prepared: { version: V, expectedIdentity: 'kosmos:default', sha256: 'ab'.repeat(32), runtimeChanged: false, stagedDir: path.join(b.root, '.kosmos-update', 'staged') },
      fromVersion: require('../package.json').version, fromIdentity: 'kosmos:default', board: { pid: 1, port: 16180 }, now: Date.now(),
    });
    const j = JSON.parse(fs.readFileSync(jp, 'utf8')); j.phase = 'stopping'; fs.writeFileSync(jp, JSON.stringify(j));
    const read = win32apply.readJournal(jp);
    assert.equal(read.state, 'unfinished', 'control: the planted journal does not read as a valid unfinished journal');
    assert.equal(read.journal.phase, 'stopping', 'control: the planted journal is not past staged');
    await update.refresh(); await settle();
    await fireWitness();
    assert.equal(b.begins.length, 1, 'control: the attempt did not start');
    assert.equal(fs.existsSync(b.record), true, 'the record was removed while the swap was under way');
  } finally { for (const f of [jp, pointer]) { try { fs.rmSync(f, { force: true }); } catch { /* none */ } } clear(); }
});

test('kosmos#9987 (Windows): an unreadable journal (a swap may be under way) keeps the record too (control)', WIN_ONLY, async () => {
  const anchor = win32anchor.anchorDir('win32', os.homedir(), process.env);
  const jp = win32apply.journalPathFor(anchor);
  assert.ok(path.resolve(anchor).toLowerCase().startsWith(path.resolve(process.env.AGENT_WORKFORCE_DATA).toLowerCase() + path.sep), 'the update anchor is not inside the test sandbox: ' + anchor);
  try {
    holdWitness();
    const b = boardLife();
    fs.mkdirSync(path.dirname(jp), { recursive: true });
    fs.writeFileSync(jp, 'not valid json {{{');
    assert.equal(win32apply.readJournal(jp).state, 'unreadable', 'control: the planted journal is not read as unreadable');
    await update.refresh(); await settle();
    await fireWitness();
    assert.equal(b.begins.length, 1, 'control: the attempt did not start');
    assert.equal(fs.existsSync(b.record), true, 'the record was removed while a journal was present but unreadable');
  } finally { try { fs.rmSync(jp, { force: true }); } catch { /* none */ } clear(); }
});

test('kosmos#9987 + #11076 (Windows): a REFUSED automatic attempt (a finished not-started journal) removes the record, keeps the hold, and says the refusal', WIN_ONLY, async () => {
  /* The branch where the rebase joined the two changes: #11076's refusal-aware end, then this card's automatic call. */
  const anchor = win32anchor.anchorDir('win32', os.homedir(), process.env);
  const jp = win32apply.journalPathFor(anchor);
  assert.ok(path.resolve(anchor).toLowerCase().startsWith(path.resolve(process.env.AGENT_WORKFORCE_DATA).toLowerCase() + path.sep), 'the update anchor is not inside the test sandbox: ' + anchor);
  const pointer = path.join(anchor, win32anchor.POINTER_NAME);
  const REASON = 'the folder is held by another program';
  try {
    holdWitness();
    const b = boardLife();
    fs.mkdirSync(anchor, { recursive: true });
    fs.writeFileSync(pointer, path.join(b.root, 'app', 'engine'));
    win32apply.writeStagedJournal(jp, {
      root: b.root, anchor,
      prepared: { version: V, expectedIdentity: 'kosmos:default', sha256: 'ab'.repeat(32), runtimeChanged: false, stagedDir: path.join(b.root, '.kosmos-update', 'staged') },
      fromVersion: RUNNING, fromIdentity: 'kosmos:default', board: { pid: 1, port: 16180 }, now: Date.now(),
    });
    // The helper's refusal, as finishWithoutChange leaves it: finished, not started, with its reason, still at staged.
    const j = JSON.parse(fs.readFileSync(jp, 'utf8')); j.finished = true; j.outcome = 'not-started'; j.because = REASON; fs.writeFileSync(jp, JSON.stringify(j));
    const read = win32apply.readJournal(jp);
    assert.equal(read.state, 'finished', 'control: the planted journal does not read as finished');
    assert.equal(read.journal.outcome, 'not-started', 'control: the planted journal is not a refusal');
    await update.refresh(); await settle();
    assert.equal(b.begins.length, 1, 'control: the automatic attempt did not start');
    assert.equal(fs.existsSync(b.record), true, 'control: no record was written');
    await fireWitness();
    assert.equal(fs.existsSync(b.record), false, 'the refused attempt\'s record was kept');
    assert.equal(fs.existsSync(b.stamp), true, 'the refused attempt kept no hold for a later board life');
    assert.ok(b.said.some((l) => /did not finish/.test(l) && l.includes(REASON)), 'the automatic line does not say the refusal\'s reason: ' + JSON.stringify(b.said));
  } finally { for (const f of [jp, pointer]) { try { fs.rmSync(f, { force: true }); } catch { /* none */ } } clear(); }
});

test('kosmos#9987 (Windows): a person\'s own Update press whose helper dies leaves an existing record alone and writes no stamp (control)', async () => {
  /* The opts.auto gate is the only thing between a manual press and this card's removal and hold. */
  try {
    holdWitness();
    const b = boardLife();
    update.setAutoPref(() => ({ on: false, ok: true }));   // no automatic attempt: the press below is the person's
    await update.refresh(); await settle();
    assert.equal(b.begins.length, 0, 'control: an automatic attempt started although automatic updates are off');
    fs.mkdirSync(path.dirname(b.record), { recursive: true });
    const planted = JSON.stringify({ to: V, startedAt: new Date(Date.now() - 5 * 60 * 1000).toISOString() }) + '\n';
    fs.writeFileSync(b.record, planted);
    update.beginInstall({});
    await settle();
    assert.equal(b.begins.length, 1, 'control: the press did not start the helper');
    await fireWitness();
    assert.equal(fs.existsSync(b.record) && fs.readFileSync(b.record, 'utf8'), planted, 'a manual press\'s dead helper removed or changed the automatic record');
    assert.equal(fs.existsSync(b.stamp), false, 'a manual press\'s dead helper wrote an hour\'s hold');
  } finally { clear(); }
});
