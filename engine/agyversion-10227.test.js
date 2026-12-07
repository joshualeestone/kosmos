'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#10227: a change of the agy binary is recorded without running agy.
 *   node --test engine/agyversion-10227.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
/* Sandbox the data root BEFORE anything reads it, so the no-folder arm below can look at the real-record path and a
   regressed test-run gate would write into a temp folder, never the person's own. */
process.env.AGENT_WORKFORCE_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'agyv-data-'));
const av = require('./agyversion');
const agystatus = require('./agystatus');
test.after(() => { av.setDirForTests(null); av.setNowForTests(null); av.setLaterForTests(null); agystatus.resetForTests(); });

function world() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'agyv-'));
  const d = path.join(root, 'agy-account');
  // runners.resolveBin takes only a runnable file named agy, agy.exe where node itself is a .exe
  const bin = path.join(root, 'bin', 'agy' + path.extname(process.execPath));
  fs.mkdirSync(path.dirname(bin), { recursive: true });
  fs.writeFileSync(bin, 'v1-binary', { mode: 0o755 });
  let t = 1_800_000_000_000;
  av.setDirForTests(d);
  av.setNowForTests(() => t);
  const timers = [];   // the look after an agy run, fired by hand
  av.setLaterForTests((fn, ms) => { timers.push({ fn, ms }); return {}; });
  return { root, d, bin, timers, tick: (ms) => { t += ms; }, log: () => { try { return fs.readFileSync(path.join(d, 'binary-changes.log'), 'utf8').split('\n').filter(Boolean); } catch { return []; } } };
}
/* An update as measured: a new file renamed over the old (new size, new date, new file id). */
function update(w, body) {
  const tmp = w.bin + '.new';
  fs.writeFileSync(tmp, body, { mode: 0o755 });
  fs.utimesSync(tmp, new Date(), new Date(Date.now() + 60_000));
  fs.renameSync(tmp, w.bin);
}

test('#10227: the first reading is a baseline, not a change', () => {
  const w = world();
  assert.equal(av.notice(w.bin), null);
  assert.ok(fs.existsSync(path.join(w.d, 'binary.json')), 'CONTROL: the baseline was written');
  assert.deepEqual(w.log(), []);
});

test('#10227: an unchanged binary records nothing, a replaced one records one change with both readings', () => {
  const w = world();
  av.notice(w.bin);
  w.tick(av.EVERY_MS);
  assert.equal(av.notice(w.bin), null, 'nothing changed');
  update(w, 'v2-binary-is-longer');
  w.tick(av.EVERY_MS);
  const c = av.notice(w.bin);
  assert.ok(c, 'the replaced binary was not noticed');
  assert.equal(c.from.size, 'v1-binary'.length);
  assert.equal(c.to.size, 'v2-binary-is-longer'.length);
  assert.equal(w.log().length, 1);
  assert.deepEqual(JSON.parse(w.log()[0]), c);
  w.tick(av.EVERY_MS);
  assert.equal(av.notice(w.bin), null, 'the same change is recorded once, not on every look');
});

test('#10227: a same-size replacement is still a change (date and file id)', () => {
  const w = world();
  av.notice(w.bin);
  update(w, 'v9-binary');   // same length as v1-binary
  w.tick(av.EVERY_MS);
  assert.ok(av.notice(w.bin), 'a same-size update was missed');
});

test('#10227: within the minute it does not look again, unless forced (the check that just ran agy)', () => {
  const w = world();
  av.notice(w.bin);
  update(w, 'v2-binary-is-longer');
  w.tick(1000);
  assert.equal(av.notice(w.bin), null, 'looked again within the minute');
  assert.ok(av.notice(w.bin, { force: true }), 'a forced look did not see the change');
});

test('#10227: a link is followed to the real file, and an unreadable binary leaves the record alone', (t) => {
  const w = world();
  const link = path.join(w.root, 'bin', 'agy-link');
  try { fs.symlinkSync(w.bin, link); } catch (e) { t.skip('this computer will not make a link (' + e.code + ')'); return; }
  av.notice(link);
  update(w, 'v2-binary-is-longer');
  w.tick(av.EVERY_MS);
  assert.ok(av.notice(link), 'a change behind a link was missed');
  const rec = fs.readFileSync(path.join(w.d, 'binary.json'), 'utf8');
  fs.rmSync(w.bin);
  w.tick(av.EVERY_MS);
  assert.equal(av.notice(link), null);
  assert.equal(fs.readFileSync(path.join(w.d, 'binary.json'), 'utf8'), rec, 'a missing binary rewrote the record');
});

test('#10227: the log keeps the last KEEP_LINES changes', () => {
  const w = world();
  av.notice(w.bin);
  for (let i = 0; i < av.KEEP_LINES + 3; i += 1) { update(w, 'v' + i + '-'.repeat(i)); w.tick(av.EVERY_MS); assert.ok(av.notice(w.bin)); }
  assert.equal(w.log().length, av.KEEP_LINES);
});

test('#10227: in a test run with no folder set, nothing is written to the real record', () => {
  const realDir = path.join(require('./store').ROOT, 'agy-account');
  const w = world();
  av.setDirForTests(null);
  av.notice(w.bin, { force: true });
  update(w, 'v2-binary-is-longer');
  assert.equal(av.notice(w.bin, { force: true }), null);
  assert.equal(fs.existsSync(path.join(realDir, 'binary.json')), false, 'a test run wrote the real record');
  assert.equal(fs.existsSync(path.join(realDir, 'binary-changes.log')), false, 'a test run wrote the real change log');
});

/* agystatus finds agy through AGENT_WORKFORCE_ANTIGRAVITY_BIN (runners.resolveBin); the basename must be agy. */
function withAgyAt(bin, fn) {
  const was = process.env.AGENT_WORKFORCE_ANTIGRAVITY_BIN;
  process.env.AGENT_WORKFORCE_ANTIGRAVITY_BIN = bin;
  return Promise.resolve().then(fn).finally(() => {
    if (was === undefined) delete process.env.AGENT_WORKFORCE_ANTIGRAVITY_BIN; else process.env.AGENT_WORKFORCE_ANTIGRAVITY_BIN = was;
  });
}

test('#10227: agystatus.installed() records a replaced binary', () => {
  const w = world();
  return withAgyAt(w.bin, () => {
    assert.equal(agystatus.installed().installed, true, 'CONTROL: agystatus found the stand-in agy');
    update(w, 'v2-binary-is-longer');
    w.tick(av.EVERY_MS);
    agystatus.installed();
    assert.equal(w.log().length, 1, 'installed() did not record the replaced binary');
  });
});

test('#10227: the sign-in check records an update its own agy run made, within the minute', () => {
  const w = world();
  agystatus.setPlatformForTests('darwin');   // offered on a Mac; the check's own path is the same everywhere
  agystatus.setRunnerForTests((bin, done) => { update(w, 'v2-binary-is-longer'); done(null, 'ok\n'); });
  return withAgyAt(w.bin, async () => {
    const r = await agystatus.check();
    assert.equal(r.installed, true, 'CONTROL: the check ran agy');
    assert.equal(w.log().length, 1, 'the update made by the check\'s own agy run was not recorded');
  }).finally(() => agystatus.resetForTests());
});

test('#10227: a look that cannot read the binary does not spend the minute', () => {
  const w = world();
  av.notice(w.bin);
  w.tick(av.EVERY_MS);
  fs.rmSync(w.bin);   // agy mid-replace: briefly no file
  assert.equal(av.notice(w.bin), null);
  update(w, 'v2-binary-is-longer');
  w.tick(1000);
  assert.ok(av.notice(w.bin), 'the failed look spent the minute, so the new binary was not looked at');
});

test('#10227: a change whose log line cannot be written is not lost: the record keeps the old reading, and the next look records it', () => {
  const w = world();
  av.notice(w.bin);
  const rec = fs.readFileSync(path.join(w.d, 'binary.json'), 'utf8');
  const logPath = path.join(w.d, 'binary-changes.log');
  fs.mkdirSync(logPath);   // a folder where the log goes: the append fails
  update(w, 'v2-binary-is-longer');
  w.tick(av.EVERY_MS);
  assert.equal(av.notice(w.bin), null, 'a change was reported whose line was not written');
  assert.equal(fs.readFileSync(path.join(w.d, 'binary.json'), 'utf8'), rec, 'the record moved on without the log line');
  fs.rmSync(logPath, { recursive: true });
  w.tick(av.EVERY_MS);
  assert.ok(av.notice(w.bin), 'the change was not recorded once the log could be written');
  assert.equal(w.log().length, 1);
});

test('#10227: a clock stepped back does not stop the looking', () => {
  const w = world();
  av.notice(w.bin);
  w.tick(-3600 * 1000);   // the computer's clock was set back an hour
  update(w, 'v2-binary-is-longer');
  assert.ok(av.notice(w.bin), 'a clock set back held off every look until it caught up');
});

test('#10227: a change already last in the log is not logged again (its record write had failed)', () => {
  const w = world();
  av.notice(w.bin);
  const was = JSON.parse(fs.readFileSync(path.join(w.d, 'binary.json'), 'utf8'));
  update(w, 'v2-binary-is-longer');
  w.tick(av.EVERY_MS);
  const c = av.notice(w.bin);
  assert.ok(c);
  // As if that record write had failed: the record holds the old reading again, so the next look sees the same change.
  fs.writeFileSync(path.join(w.d, 'binary.json'), JSON.stringify(was));
  w.tick(av.EVERY_MS);
  assert.equal(av.notice(w.bin), null, 'a change already logged was reported (and said on the board) again');
  assert.equal(w.log().length, 1, 'the same change was logged twice');
  assert.equal(JSON.parse(fs.readFileSync(path.join(w.d, 'binary.json'), 'utf8')).size, c.to.size, 'the record did not move on');
});

test('#10227: the usage reading records an update its own agy run made', async () => {
  const w = world();
  const runners = require('./runners');
  const agyusage = require('./agyusage');
  const realResolve = runners.resolveBin;
  runners.resolveBin = (p) => (p === 'antigravity' ? { present: true, bin: w.bin } : realResolve(p));
  agystatus.setPlatformForTests('darwin');   // a reading is asked for only on a Mac
  agyusage.resetForTests();
  agyusage.setTokenFileForTests(__filename);
  agyusage.setStoppedFileForTests(path.join(w.root, 'usage-stopped'));
  agyusage.setRunnerForTests((bin, done) => { update(w, 'v2-binary-is-longer'); done(null, '{}'); });
  try {
    av.notice(w.bin);   // the baseline
    const p = agyusage.refresh(Date.now());
    assert.ok(p, 'CONTROL: the usage reading ran agy');
    await p;
    assert.equal(w.log().length, 1, 'the update made by the usage reading\'s own agy run was not recorded');
    assert.equal(w.timers.length, 1, 'the usage reading set no later look');
  } finally {
    runners.resolveBin = realResolve;
    agystatus.setPlatformForTests(null);
    agyusage.resetForTests();
  }
});

test('#10227: an update agy finishes after its run returns is caught by the look AFTER_RUN_MS later', () => {
  const w = world();
  av.notice(w.bin);
  av.afterRun(w.bin);   // the run returned; agy's own updater is still going
  assert.equal(w.log().length, 0);
  assert.equal(w.timers.length, 1, 'no later look was set');
  assert.equal(w.timers[0].ms, av.AFTER_RUN_MS);
  av.afterRun(w.bin);
  assert.equal(w.timers.length, 1, 'a second run set a second later look while one was pending');
  w.tick(av.AFTER_RUN_MS);
  update(w, 'v2-binary-is-longer');   // the updater finishes
  w.timers[0].fn();
  assert.equal(w.log().length, 1, 'the later look did not record the update');
  av.afterRun(w.bin);
  assert.equal(w.timers.length, 2, 'once the later look ran, the next run could not set another');
});

test('#10227: the sign-in check sets the later look', async () => {
  const w = world();
  agystatus.setPlatformForTests('darwin');
  agystatus.setRunnerForTests((bin, done) => done(null, 'ok\n'));
  await withAgyAt(w.bin, () => agystatus.check()).finally(() => agystatus.resetForTests());
  assert.equal(w.timers.length, 1, 'the sign-in check set no later look');
  update(w, 'v2-binary-is-longer');
  w.tick(av.AFTER_RUN_MS);
  w.timers[0].fn();
  assert.equal(w.log().length, 1);
});

test('#10227: a record that cannot be read is logged as a change from an unknown reading, not taken as a new baseline', () => {
  const w = world();
  av.notice(w.bin);
  fs.writeFileSync(path.join(w.d, 'binary.json'), '{"size": 9, "mti');   // cut short
  update(w, 'v2-binary-is-longer');
  w.tick(av.EVERY_MS);
  const c = av.notice(w.bin);
  assert.ok(c, 'a change behind an unreadable record left no trace');
  assert.equal(c.from, null);
  assert.equal(c.to.size, 'v2-binary-is-longer'.length);
  w.tick(av.EVERY_MS);
  assert.equal(av.notice(w.bin), null, 'CONTROL: the record was written again, so the next look is quiet');
  assert.equal(w.log().length, 1);
});

test('#10227: the Windows sign-in looks at the binary when its agy run closes', async () => {
  const w = world();
  const { EventEmitter } = require('node:events');
  const signin = require('./win32agysignin');
  const child = Object.assign(new EventEmitter(), { pid: 0, stdout: new EventEmitter(), stderr: new EventEmitter(), stdin: { write() {} } });
  signin.setSpawn(() => child);
  const home = { root: path.join(w.root, 'si'), geminiDir: path.join(w.root, 'si', 'gemini'), workspace: path.join(w.root, 'si', 'ws'), tmp: path.join(w.root, 'si', 'tmp') };
  try {
    av.notice(w.bin);   // the baseline
    const s = signin.start({ bin: w.bin, home, check: () => Promise.resolve({ signedIn: false }) });
    assert.equal(s.ok, true, 'CONTROL: the sign-in started');
    await new Promise((r) => setImmediate(r));
    update(w, 'v2-binary-is-longer');
    child.emit('close', 1);
    assert.equal(w.log().length, 1, 'the Windows sign-in did not look at the binary after its agy run');
    assert.equal(w.timers.length, 1, 'the Windows sign-in set no later look');
  } finally { signin.resetForTests(); }
});

test('#10227: a run that ends while a later look is pending moves that look to AFTER_RUN_MS after it, on its binary', () => {
  const w = world();
  av.notice(w.bin);
  const other = path.join(w.root, 'bin', 'agy2' + path.extname(process.execPath));
  fs.writeFileSync(other, 'other', { mode: 0o755 });
  av.afterRun(w.bin);
  w.tick(80 * 1000);
  av.afterRun(other);   // a second run, of the agy at another path, 80 s into the first one's wait
  w.tick(10 * 1000);
  w.timers[0].fn();     // the first look is due: 10 s after the second run, too soon for it
  assert.equal(w.timers.length, 2, 'the look did not wait for the newer run');
  assert.equal(w.timers[1].ms, 80 * 1000);
  w.tick(80 * 1000);
  w.timers[1].fn();
  assert.equal(w.log().length, 1, 'the later look did not look at the newest run\'s binary');
  assert.equal(JSON.parse(w.log()[0]).to.size, 'other'.length);
});

test('#10227: the Windows sign-in looks at the binary after its agy models check, even when that ends it (already signed in)', async () => {
  const w = world();
  const signin = require('./win32agysignin');
  let spawned = 0;
  signin.setSpawn(() => { spawned += 1; throw new Error('no sign-in run expected'); });
  const home = { root: path.join(w.root, 'si'), geminiDir: path.join(w.root, 'si', 'gemini'), workspace: path.join(w.root, 'si', 'ws'), tmp: path.join(w.root, 'si', 'tmp') };
  try {
    av.notice(w.bin);   // the baseline
    const s = signin.start({ bin: w.bin, home, check: () => { update(w, 'v2-binary-is-longer'); return Promise.resolve({ signedIn: true }); } });
    assert.equal(s.ok, true, 'CONTROL: the sign-in started');
    for (let i = 0; i < 5; i += 1) await new Promise((r) => setImmediate(r));
    assert.equal(spawned, 0, 'CONTROL: already signed in, so no sign-in run');
    assert.equal(w.log().length, 1, 'the update made by the models check was not recorded');
  } finally { signin.resetForTests(); }
});

test('#10227: a clock set back after a run never makes the later look wait longer than AFTER_RUN_MS', () => {
  const w = world();
  av.notice(w.bin);
  av.afterRun(w.bin);
  w.tick(-40 * 24 * 3600 * 1000);   // set back 40 days: past what a timer can hold
  w.timers[0].fn();
  assert.equal(w.timers.length, 2, 'CONTROL: the look waited again');
  assert.ok(w.timers[1].ms <= av.AFTER_RUN_MS, 'the look was set ' + w.timers[1].ms + ' ms out');
});
