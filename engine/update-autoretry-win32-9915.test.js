'use strict';
/**
 * kosmos#9915, the Windows half. A Windows automatic update whose swap fails after the helper has stopped the board is
 * rolled back, and the board starts again. Before this change that restarted board started another automatic attempt
 * at its first look: the hour's backoff lived only in memory, and noteAutoStart, which leaves the record that carries it
 * across the restart (logs/install.auto, read by seedAutoFailure), returned at once on Windows. Measured with a harness
 * on the served 0.8.47 engine (#9915, Homer 12-05). Now the record is written once begin() has answered ok.
 *
 * A "restart" here is update.resetCache(), as in update-autoretry-9915.test.js (the Mac half): a new process starts with
 * nothing in memory while the install root on disk, with its record, stays. win32update.begin() is the injected
 * setWindowsInstaller seam: { ok: true } is "the helper is starting" (on a real box it then stops this board).
 */
require('../test-support/tmpscope');
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const update = require('./update');
const { version: RUNNING } = require('../package.json');

let server;
test.before(async () => {
  server = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ updates_paused: false })); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  process.env.KOSMOS_UPDATE_PAUSE_URL = `http://127.0.0.1:${server.address().port}/v1/meta`;
});
test.after(() => { server.close(); delete process.env.KOSMOS_UPDATE_PAUSE_URL; });

const V = '99.0.0';
const roots = [];
/* One Windows board life on `root` (a new one when omitted). `answer` is what begin() answers: an object, or a promise
   that has not answered yet. */
function boardLife(root, answer = { ok: true, helperPid: 4242 }) {
  root = root || fs.mkdtempSync(path.join(os.tmpdir(), 'autoretry-win32-9915-'));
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
  return { root, begins, said, record: path.join(root, 'logs', 'install.auto') };
}
function clear() {
  update.setFetcher(null); update.setInstalledRoot(null); update.setWindowsBundleRoot(null); update.setAutoPref(null);
  update.setWindowsInstaller(null); update.setAutoLog(null); update.setPlatform(null); update.resetCache();
}
test.after(() => { for (const r of roots) fs.rmSync(r, { recursive: true, force: true }); });
const settle = async () => { for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r)); };

test('kosmos#9915 (Windows): the board that comes back after a rolled-back automatic swap does not try again within the hour', async () => {
  try {
    const first = boardLife();
    await update.refresh(); await settle();
    assert.equal(first.begins.length, 1, 'control: the first look did not start the automatic update');
    const rec = JSON.parse(fs.readFileSync(first.record, 'utf8'));
    assert.equal(rec.to, V, 'the record does not name the version being installed');
    assert.ok(rec.startedAt, 'the record carries no attempt stamp');
    assert.ok(first.said.some((l) => /update helper swaps it in/.test(l) && /update-apply\.log/.test(l) && !/install\.log/.test(l)),
      'the Windows start line names the Mac installer or its install.log: ' + JSON.stringify(first.said));
    // The helper stops the board, the swap fails, it is rolled back, and the OLD board starts again.
    const next = boardLife(first.root);
    await update.refresh(); await settle();
    assert.equal(next.begins.length, 0, 'the restarted board started another automatic attempt at its first look');
    assert.ok(next.said.some((l) => /automatic installs held until/.test(l)), 'no line says the automatic install is held: ' + JSON.stringify(next.said));
  } finally { clear(); }
});

test('kosmos#9915 (Windows): the boot line names the update helper\'s log, never the Mac\'s install.log', async () => {
  try {
    const first = boardLife();
    await update.refresh(); await settle();
    boardLife(first.root);
    const line = update.noteAutoUpdateAtBoot();
    assert.match(line || '', /did not finish/);
    assert.match(line, /update-apply\.log/);
    assert.doesNotMatch(line, /install\.log/);
  } finally { clear(); }
});

test('kosmos#9915 (Windows): nothing is recorded before begin() answers, nor when it refuses', async () => {
  try {
    const pending = boardLife(undefined, new Promise(() => {}));   // begin() never answers
    await update.refresh(); await settle();
    assert.equal(pending.begins.length, 1, 'control: the attempt did not start');
    assert.equal(fs.existsSync(pending.record), false, 'a record was written while begin() could still refuse');
    const refused = boardLife(undefined, { ok: false, because: 'the download failed' });
    await update.refresh(); await settle();
    assert.equal(refused.begins.length, 1, 'control: the attempt did not start');
    assert.equal(fs.existsSync(refused.record), false, 'a refused begin() left a record (the board never stopped)');
  } finally { clear(); }
});

test('kosmos#9915 (Windows): an automatic update that landed does not hold the next one', async () => {
  try {
    const b = boardLife();
    fs.mkdirSync(path.dirname(b.record), { recursive: true });
    fs.writeFileSync(b.record, JSON.stringify({ from: '0.0.1', to: RUNNING, channel: 'prod', startedAt: new Date().toISOString() }) + '\n');
    const next = boardLife(b.root);
    await update.refresh(); await settle();
    assert.equal(next.begins.length, 1, 'an update that landed held the next newer one back');
  } finally { clear(); }
});

test('kosmos#9915 (Windows) review 1: the record names the version begin() STAGED, not a newer offer on screen', async () => {
  try {
    const b = boardLife(undefined, { ok: true, helperPid: 4242, version: '98.0.0' });   // the offer says 99.0.0
    await update.refresh(); await settle();
    assert.equal(b.begins.length, 1, 'control: the attempt did not start');
    assert.equal(JSON.parse(fs.readFileSync(b.record, 'utf8')).to, '98.0.0', 'the record names the offer, not what begin() staged');
  } finally { clear(); }
});

test('kosmos#9915 (Windows) review 1: an Update the person presses leaves no automatic record', async () => {
  try {
    const b = boardLife();
    update.setAutoPref(() => ({ on: false, ok: true }));   // automatic updates off, so the look below starts nothing itself
    await update.checkNow().catch(() => {});   // a look, so an update is offered
    update.beginInstall({});   // the press (not { auto: true })
    await settle();
    assert.equal(b.begins.length, 1, 'control: the press did not reach begin()');
    assert.equal(fs.existsSync(b.record), false, 'a pressed update was recorded as an automatic attempt');
  } finally { clear(); }
});

test('kosmos#9915 (Windows) review 3: no record, and no folder, under an install root that does not exist (a test\'s made-up root)', async () => {
  try {
    const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'autoretry-win32-9915-missing-'));
    roots.push(parent);
    const missing = path.join(parent, 'not-installed', 'Kosmos');   // absolute, creatable, and not there
    const b = boardLife(missing);
    await update.refresh(); await settle();
    assert.equal(b.begins.length, 1, 'control: the attempt did not start');
    assert.equal(fs.existsSync(path.join(parent, 'not-installed')), false, 'the record write created a made-up install folder');
  } finally { clear(); }
});
