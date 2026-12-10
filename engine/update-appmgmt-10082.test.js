'use strict';
/**
 * kosmos#10082: macOS App Management refused an automatic update on a Mac (the installer's lift could not change the
 * marked app bundle), and the board tried again every hour. The board's own node can never be allowed to manage apps,
 * so every retry was refused the same way and repeated macOS's notification. The installer now records that refusal
 * as why=appmanagement (install/setup.sh), and the board starts no automatic install while that record is there. The
 * installer removes the record when a swap goes through (a paste in Terminal), which lifts the hold.
 *
 * Driven as update-autoretry-9915.test.js drives a board life: a local server stands in for the coordinator's update
 * pause, the installer is an injected child-shaped runner, and each test uses its own install root with no
 * install.status, so the hour's backoff after a failure is not what holds it.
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

let server;
test.before(async () => {
  server = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ updates_paused: false })); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  process.env.KOSMOS_UPDATE_PAUSE_URL = `http://127.0.0.1:${server.address().port}/v1/meta`;
});
test.after(() => { server.close(); delete process.env.KOSMOS_UPDATE_PAUSE_URL; });

const roots = [];
function boardLife(refused) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'appmgmt-10082-'));
  roots.push(root);
  fs.mkdirSync(path.join(root, 'logs'), { recursive: true });
  if (refused) fs.writeFileSync(path.join(root, 'logs', 'update-refused'), refused);
  const children = [];
  update.resetCache();
  update.setPlatform('darwin');
  update.setFetcher(async () => ({ ok: true, json: async () => ({ version: '99.0.0' }) }));
  update.setInstalledRoot(() => root);
  update.setAutoPref(() => ({ on: true, ok: true }));
  update.setAutoLog(() => {});
  update.setInstallRunner(() => { const c = new EventEmitter(); c.unref = () => {}; children.push(c); return c; });
  return { root, children };
}
function clear() {
  update.setFetcher(null); update.setInstalledRoot(null); update.setAutoPref(null); update.setInstallRunner(null); update.setAutoLog(null); update.setPlatform(null); update.resetCache();
}
test.after(() => { for (const r of roots) fs.rmSync(r, { recursive: true, force: true }); });

const APPMGMT = 'why=appmanagement\nat=/k/app/Kosmos.app\nts=2026-12-05T13:58:22Z\n';

test('kosmos#10082: updateRefused reads an App Management refusal', () => {
  try {
    boardLife(APPMGMT);
    assert.deepEqual(update.updateRefused(), { why: 'appmanagement', at: '/k/app/Kosmos.app', parts: [], paths: [], ts: '2026-12-05T13:58:22Z' });
  } finally { clear(); }
});

test('CONTROL: with no refusal on record, the automatic install starts on the first look', async () => {
  try {
    const b = boardLife(null);
    await update.refresh();
    assert.equal(b.children.length, 1, 'the arms below would hold nothing if this did not start');
  } finally { clear(); }
});

test('kosmos#10082: an App Management refusal on record holds the automatic install', async () => {
  try {
    const b = boardLife(APPMGMT);
    await update.refresh();
    assert.equal(b.children.length, 0, 'the board retried an update that macOS refuses for the board every time');
  } finally { clear(); }
});

test('kosmos#10082: only App Management holds it; a permissions refusal is retried as before', async () => {
  try {
    const b = boardLife('why=permissions\nat=/k/app/engine\nts=2026-12-05T13:58:22Z\n');
    await update.refresh();
    assert.equal(b.children.length, 1, 'a permissions refusal can clear without Terminal (the folder given back), so it is not held');
  } finally { clear(); }
});

test('kosmos#10082: once the record is gone (a swap went through), the hold lifts', async () => {
  try {
    const b = boardLife(APPMGMT);
    await update.refresh();
    assert.equal(b.children.length, 0, 'control: held while the record is there');
    fs.unlinkSync(path.join(b.root, 'logs', 'update-refused'));
    update.resetCache();
    await update.refresh();
    assert.equal(b.children.length, 1, 'the hold outlived the record that caused it');
  } finally { clear(); }
});
