'use strict';
/**
 * kosmos#9915: a failed AUTOMATIC update on a Mac was retried within seconds, over and over, each attempt stopping and
 * restarting the board (measured: 9 installer runs in about 2 minutes, a sandboxed served 0.8.45 board, #9881). The
 * hour's backoff (autoFailedAt) lived only in memory, and a failed Mac install ends the board's life (setup.sh puts the
 * old board back), so every new board started with no backoff and installed again on its first look. The record the
 * installing board leaves (logs/install.auto, kosmos#8421) now carries the failure across that restart.
 *
 * A "restart" here is update.resetCache(): it is what a new process starts with (autoFailedAt 0, nothing seeded), while
 * the install root on disk, with its record and install.status, stays. A local server stands in for the coordinator's
 * update pause, as update-autolog-8421.test.js does; the installer is an injected child-shaped runner.
 */
require('../test-support/tmpscope');
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const update = require('./update');
const { version: RUNNING } = require('../package.json');

let server;
test.before(async () => {
  server = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ updates_paused: false })); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  process.env.KOSMOS_UPDATE_PAUSE_URL = `http://127.0.0.1:${server.address().port}/v1/meta`;
});
test.after(() => { server.close(); delete process.env.KOSMOS_UPDATE_PAUSE_URL; });

const roots = [];
/* One board life on `root` (a new one when omitted): everything in memory starts fresh, the disk is kept. */
function boardLife(root) {
  root = root || fs.mkdtempSync(path.join(os.tmpdir(), 'autoretry-9915-'));
  if (!roots.includes(root)) roots.push(root);
  const children = [];
  const said = [];
  update.resetCache();
  update.setPlatform('darwin');
  update.setFetcher(async () => ({ ok: true, json: async () => ({ version: '99.0.0' }) }));
  update.setInstalledRoot(() => root);
  update.setAutoPref(() => ({ on: true, ok: true }));
  update.setAutoLog((line) => said.push(line));
  update.setInstallRunner(() => { const c = new EventEmitter(); c.unref = () => {}; children.push(c); return c; });
  return { root, children, said, record: path.join(root, 'logs', 'install.auto'), status: path.join(root, 'logs', 'install.status') };
}
function clear() {
  update.setFetcher(null); update.setInstalledRoot(null); update.setAutoPref(null); update.setInstallRunner(null); update.setAutoLog(null); update.setPlatform(null); update.resetCache();
}
test.after(() => { for (const r of roots) fs.rmSync(r, { recursive: true, force: true }); });

/* The measured case: the automatic install starts, its installer fails after stopping the board (it writes install.status
   with the attempt's stamp and a non-zero code, and setup.sh starts the OLD board again). */
async function failedAutomaticInstall(b) {
  await update.refresh();
  assert.equal(b.children.length, 1, 'control: the first look did not start the automatic install');
  const at = JSON.parse(fs.readFileSync(b.record, 'utf8')).startedAt;
  assert.ok(at, 'control: the record carries the attempt stamp');
  fs.writeFileSync(b.status, '1 ' + at + '\n');
  return at;
}

test('kosmos#9915: the board that comes back after a failed automatic install does not install again within the hour', async () => {
  try {
    const first = boardLife();
    await failedAutomaticInstall(first);
    const next = boardLife(first.root);   // the old board, started again by the failing installer
    await update.refresh();
    assert.equal(next.children.length, 0, 'the board installed again on its first look after a failed automatic install');
  } finally { clear(); }
});

test('kosmos#9915: the hour holds whichever comes first at boot, the boot line or the first look', async () => {
  try {
    const first = boardLife();
    await failedAutomaticInstall(first);
    const next = boardLife(first.root);
    const line = update.noteAutoUpdateAtBoot();   // server.js says how the last automatic update ended, then removes the record
    assert.match(line || '', /did not finish/, 'control: the boot line no longer reads the record as a failed update');
    assert.equal(fs.existsSync(next.record), false, 'control: the boot line keeps the record');
    await update.refresh();
    assert.equal(next.children.length, 0, 'the record was removed by the boot line before the backoff was taken from it');
    assert.equal(next.said.filter((l) => l.includes(' held until ')).length, 1, 'the hold from the record is not in the board log once: ' + JSON.stringify(next.said));
    // ...and that same board life keeps it: a later look is still inside the hour.
    await update.checkNow();
    assert.equal(next.children.length, 0, 'a second look in the same board life installed');
  } finally { clear(); }
});

test('kosmos#9915: a failure more than an hour old does not hold the install back', async () => {
  try {
    const b = boardLife();
    fs.mkdirSync(path.dirname(b.record), { recursive: true });
    const old = new Date(Date.now() - 61 * 60 * 1000).toISOString();
    fs.writeFileSync(b.record, JSON.stringify({ from: RUNNING, to: '99.0.0', channel: 'prod', startedAt: old }) + '\n');
    fs.writeFileSync(b.status, '1 ' + old + '\n');
    await update.refresh();
    assert.equal(b.children.length, 1, 'a failure 61 minutes ago still held the automatic install back');
  } finally { clear(); }
});

test('kosmos#9915: controls: no record, and a record of an update that landed, install as before', async () => {
  try {
    const none = boardLife();
    await update.refresh();
    assert.equal(none.children.length, 1, 'with no record the automatic install did not start');

    const landed = boardLife();
    fs.mkdirSync(path.dirname(landed.record), { recursive: true });
    fs.writeFileSync(landed.record, JSON.stringify({ from: '0.0.1', to: RUNNING, channel: 'prod', startedAt: new Date().toISOString() }) + '\n');
    await update.refresh();
    assert.equal(landed.children.length, 1, 'a record of the update this board IS read as a failure');
  } finally { clear(); }
});

test('kosmos#9915: a record with no usable start time still backs off, from now', async () => {
  try {
    const b = boardLife();
    fs.mkdirSync(path.dirname(b.record), { recursive: true });
    fs.writeFileSync(b.record, JSON.stringify({ from: RUNNING, to: '99.0.0', channel: 'prod' }) + '\n');
    await update.refresh();
    assert.equal(b.children.length, 0, 'a failed record with no stamp did not hold the install back');
  } finally { clear(); }
});

test('kosmos#9915: a further restart inside the hour still holds, after the boot line removed the record', async () => {
  try {
    const first = boardLife();
    await failedAutomaticInstall(first);
    boardLife(first.root);
    update.noteAutoUpdateAtBoot();   // life 2: the boot line removes install.auto
    await update.refresh();
    const third = boardLife(first.root);   // life 3: a person's restart, an account move, a crash
    assert.equal(fs.existsSync(third.record), false, 'control: the record is gone, so only the kept stamp can hold');
    await update.refresh();
    assert.equal(third.children.length, 0, 'a third board life inside the hour installed again');
    const held = third.said.filter((l) => l.startsWith('[update] automatic installs held until ') && l.includes('the automatic attempt to install 99.0.0 at '));
    assert.equal(held.length, 1, 'the hold is not written to the board log once in this board life: ' + JSON.stringify(third.said));
    await update.checkNow();
    assert.equal(third.said.filter((l) => l.includes(' held until ')).length, 1, 'a second look in the same life wrote the hold again');
  } finally { clear(); }
});

test('kosmos#9915: the kept stamp stops holding after the hour, and once the update has landed', async () => {
  try {
    const b = boardLife();
    const failed = path.join(b.root, 'logs', 'install.auto.failed');
    fs.mkdirSync(path.dirname(failed), { recursive: true });
    fs.writeFileSync(failed, JSON.stringify({ to: '99.0.0', at: new Date(Date.now() - 59 * 60 * 1000).toISOString() }) + '\n');
    await update.refresh();
    assert.equal(b.children.length, 0, 'control: a stamp 59 minutes old did not hold the install back');

    const old = boardLife(b.root);
    fs.writeFileSync(failed, JSON.stringify({ to: '99.0.0', at: new Date(Date.now() - 61 * 60 * 1000).toISOString() }) + '\n');
    await update.refresh();
    assert.equal(old.children.length, 1, 'a stamp 61 minutes old still held the install back');
    assert.equal(fs.existsSync(failed), false, 'a stamp 61 minutes old was left on disk');

    const landed = boardLife(b.root);
    fs.rmSync(landed.record, { force: true });
    fs.writeFileSync(failed, JSON.stringify({ to: RUNNING, at: new Date().toISOString() }) + '\n');
    await update.refresh();
    assert.equal(landed.children.length, 1, 'a stamp naming the version this board runs held the install back');
    assert.equal(fs.existsSync(failed), false, 'a stamp naming the running version was left on disk');

    for (const [what, body] of [['a stamp naming an older version', JSON.stringify({ to: '0.0.1', at: new Date().toISOString() })], ['an unreadable stamp', '{not json']]) {
      const life = boardLife(b.root);
      fs.rmSync(life.record, { force: true });   // the install the previous life started left a record of its own
      fs.writeFileSync(failed, body + '\n');
      await update.refresh();
      assert.equal(life.children.length, 1, `${what} held the install back`);
      assert.equal(fs.existsSync(failed), false, `${what} was left on disk`);
    }
  } finally { clear(); }
});

test('kosmos#9915: a record stamped in the future backs off from now, not from the future', async () => {
  try {
    const b = boardLife();
    fs.mkdirSync(path.dirname(b.record), { recursive: true });
    const future = new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString();
    fs.writeFileSync(b.record, JSON.stringify({ from: RUNNING, to: '99.0.0', channel: 'prod', startedAt: future }) + '\n');
    await update.refresh();
    assert.equal(b.children.length, 0, 'control: the failed record did not hold the install back');
    const kept = JSON.parse(fs.readFileSync(path.join(b.root, 'logs', 'install.auto.failed'), 'utf8'));
    assert.ok(Date.parse(kept.at) <= Date.now(), 'the kept stamp is in the future, which would hold the install back for more than an hour');
  } finally { clear(); }
});

test('kosmos#9915: while the installer that started it is still running, the next board does not start another', async () => {
  try {
    const first = boardLife();
    await update.refresh();
    assert.equal(first.children.length, 1, 'control: the first look did not start the automatic install');
    // the installer is still running: its pause name with a live pid (this process), no install.status yet
    const pause = path.join(first.root, `board.stopped.by-install.${process.pid}.tok`);
    fs.writeFileSync(pause, '');
    const next = boardLife(first.root);
    const line = update.noteAutoUpdateAtBoot();
    assert.match(line || '', /still installing/, 'control: the boot line no longer sees a live installer');
    assert.equal(fs.existsSync(next.record), true, 'control: the record was removed while the installer runs');
    await update.refresh();
    assert.equal(next.children.length, 0, 'a second automatic install started over a live one');
    assert.equal(next.said.filter((l) => l.includes(' held until ')).length, 0, 'the board log says the attempt did not land while it is still installing: ' + JSON.stringify(next.said));
  } finally { clear(); }
});

test('kosmos#9915: a record over an hour old leaves no stale stamp behind and holds nothing', async () => {
  try {
    const b = boardLife();
    const failed = path.join(b.root, 'logs', 'install.auto.failed');
    fs.mkdirSync(path.dirname(b.record), { recursive: true });
    const old = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
    fs.writeFileSync(b.record, JSON.stringify({ from: RUNNING, to: '99.0.0', channel: 'prod', startedAt: old }) + '\n');
    fs.writeFileSync(failed, JSON.stringify({ to: '99.0.0', at: old }) + '\n');
    await update.refresh();
    assert.equal(b.children.length, 1, 'a failure two hours old held the automatic install back');
    assert.equal(fs.existsSync(failed), false, 'the stale stamp was left on disk');
  } finally { clear(); }
});

test('kosmos#9915: a first call before the install folder resolves does not use up the board life\'s one read', async () => {
  try {
    const first = boardLife();
    await failedAutomaticInstall(first);
    const next = boardLife(first.root);
    let root = null;
    update.setInstalledRoot(() => root);
    update.noteAutoUpdateAtBoot();   // no folder yet: nothing to read
    root = first.root;
    await update.refresh();
    assert.equal(next.children.length, 0, 'the read was spent while no folder resolved, so the failure was never seen');
  } finally { clear(); }
});

test('kosmos#9915: a kept stamp from the future (the clock went back) is removed, not held from', async () => {
  try {
    const b = boardLife();
    const failed = path.join(b.root, 'logs', 'install.auto.failed');
    fs.mkdirSync(path.dirname(failed), { recursive: true });
    fs.writeFileSync(failed, JSON.stringify({ to: '99.0.0', at: new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString() }) + '\n');
    await update.refresh();
    assert.equal(b.children.length, 1, 'a stamp from the future held the automatic install back');
    assert.equal(fs.existsSync(failed), false, 'a stamp from the future was left on disk, to hold again after every restart');
  } finally { clear(); }
});

test('kosmos#9915: after the install lands, the new board removes the stamp its predecessor kept and installs normally', async () => {
  try {
    const b = boardLife();   // the new board: it IS the version the record and the stamp name
    const failed = path.join(b.root, 'logs', 'install.auto.failed');
    fs.mkdirSync(path.dirname(b.record), { recursive: true });
    const at = new Date(Date.now() - 60 * 1000).toISOString();
    fs.writeFileSync(b.record, JSON.stringify({ from: '0.0.1', to: RUNNING, channel: 'prod', startedAt: at }) + '\n');
    fs.writeFileSync(failed, JSON.stringify({ to: RUNNING, at }) + '\n');
    const line = update.noteAutoUpdateAtBoot();
    assert.match(line || '', /started again on/, 'control: the boot line does not read the record as landed');
    assert.equal(fs.existsSync(failed), false, 'the stamp of an install that landed was left on disk');
    await update.refresh();
    assert.equal(b.children.length, 1, 'a board on the version it installed did not take the next automatic update');
    assert.equal(b.said.filter((l) => l.includes(' held until ')).length, 0, 'a hold was written after an install that landed');
  } finally { clear(); }
});

test('kosmos#9915: with automatic updates turned off, a kept failure writes no hold line', async () => {
  try {
    const first = boardLife();
    await failedAutomaticInstall(first);
    const next = boardLife(first.root);
    update.setAutoPref(() => ({ on: false, ok: true }));
    update.noteAutoUpdateAtBoot();
    await update.refresh();
    assert.equal(next.children.length, 0, 'control: automatic updates are off, yet an install started');
    assert.equal(next.said.filter((l) => l.includes(' held until ')).length, 0, 'a hold line was written while automatic updates are off: ' + JSON.stringify(next.said));
  } finally { clear(); }
});
