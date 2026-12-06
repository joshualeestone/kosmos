'use strict';
/**
 * kosmos#10255: an AUTOMATIC update on a Mac that fails BEFORE the installer stops the board (a pre-setup refusal, an
 * offered version that cannot be fetched: exit 96 or 97) left the board alive, and noteAutoEndedAlive removed the
 * logs/install.auto record. The hour's backoff then lived only in memory (autoFailedAt), so the next board life (a
 * person's restart, the watchdog, a reboot) installed again on its first look. Measured on a sandboxed served 0.8.50
 * board: a failure at 20:15:05 and a fresh attempt at 20:18:27 after a restart. #9915 covered only the failure that
 * restarts the board. Now the alive branch keeps the same install.auto.failed stamp the restart branch keeps.
 *
 * A board life is update.resetCache() on a kept install root, as in update-autoretry-9915.test.js.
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
function boardLife(root) {
  root = root || fs.mkdtempSync(path.join(os.tmpdir(), 'alivebackoff-10255-'));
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
  return { root, children, said, record: path.join(root, 'logs', 'install.auto'), status: path.join(root, 'logs', 'install.status'), stamp: path.join(root, 'logs', 'install.auto.failed') };
}
function clear() {
  update.setFetcher(null); update.setInstalledRoot(null); update.setAutoPref(null); update.setInstallRunner(null); update.setAutoLog(null); update.setPlatform(null); update.resetCache();
}
test.after(() => { for (const r of roots) fs.rmSync(r, { recursive: true, force: true }); });

/* The automatic install starts and its installer ends with `code` while this board is still alive. As in production,
   the installer's code reaches the board through install.status, and the wrapping shell itself exits 0 (its last
   command is the clean-up of the downloaded setup file), so the child's own exit code carries no failure. */
async function endedAlive(b, code) {
  await update.refresh();
  assert.equal(b.children.length, 1, 'control: the first look did not start the automatic install');
  const at = JSON.parse(fs.readFileSync(b.record, 'utf8')).startedAt;
  fs.writeFileSync(b.status, `${code} ${at}\n`);
  b.children[0].emit('exit', 0);
  assert.ok(b.said.some((l) => l.includes('did not finish and the board did not stop')), 'control: the alive branch did not run: ' + JSON.stringify(b.said));
  assert.equal(fs.existsSync(b.record), false, 'control: the alive branch no longer removes the record');
  return at;
}

test('kosmos#10255: a failure that leaves the board alive still holds the next board life for the hour', async () => {
  try {
    const first = boardLife();
    const at = await endedAlive(first, 96);
    await update.refresh();
    assert.equal(first.children.length, 1, 'control: this board life itself installed again inside the hour');
    const kept = JSON.parse(fs.readFileSync(first.stamp, 'utf8'));
    assert.equal(kept.to, '99.0.0', 'no backoff stamp was kept for later board lives');
    assert.equal(Date.parse(kept.at), Date.parse(at), 'the stamp is not timed from the attempt\'s start');
    const next = boardLife(first.root);   // a person's restart, the watchdog, a reboot
    await update.refresh();
    assert.equal(next.children.length, 0, 'the next board life installed again on its first look after a failure that left the board alive');
    assert.equal(next.said.filter((l) => l.startsWith('[update] automatic installs held until ')).length, 1, 'the hold was not written once: ' + JSON.stringify(next.said));
  } finally { clear(); }
});

test('kosmos#10255: an installer that ends with 0 while the board is alive keeps no stamp, as before', async () => {
  try {
    const first = boardLife();
    await endedAlive(first, 0);
    assert.equal(fs.existsSync(first.stamp), false, 'a code-0 end left a backoff stamp');
    const next = boardLife(first.root);
    await update.refresh();
    assert.equal(next.children.length, 1, 'the next board life did not install after a code-0 end');
  } finally { clear(); }
});

test('kosmos#10255: the kept stamp stops holding once the hour has passed', async () => {
  try {
    const first = boardLife();
    await endedAlive(first, 97);
    const st = JSON.parse(fs.readFileSync(first.stamp, 'utf8'));
    fs.writeFileSync(first.stamp, JSON.stringify({ to: st.to, at: new Date(Date.now() - 61 * 60 * 1000).toISOString() }) + '\n');
    const next = boardLife(first.root);
    await update.refresh();
    assert.equal(next.children.length, 1, 'a stamp over an hour old still held the install back');
  } finally { clear(); }
});

test('kosmos#10255: an automatic installer that could not even be started holds the next board life too', async () => {
  try {
    const first = boardLife();
    await update.refresh();
    assert.equal(first.children.length, 1, 'control: the first look did not start the automatic install');
    const at = JSON.parse(fs.readFileSync(first.record, 'utf8')).startedAt;
    first.children[0].emit('error', new Error('spawn EMFILE'));
    assert.equal(fs.existsSync(first.record), false, 'control: the spawn-error branch no longer removes the record');
    assert.deepEqual(JSON.parse(fs.readFileSync(first.stamp, 'utf8')), { to: '99.0.0', at }, 'no backoff stamp was kept after a spawn error');
    const next = boardLife(first.root);
    await update.refresh();
    assert.equal(next.children.length, 0, 'the next board life installed again after an installer that could not be started');
  } finally { clear(); }
});

/* Ends an automatic attempt alive after replacing its record with `rec`, as a stale or older record would read. */
async function endedAliveWith(b, rec) {
  await update.refresh();
  assert.equal(b.children.length, 1, 'control: the first look did not start the automatic install');
  const at = JSON.parse(fs.readFileSync(b.record, 'utf8')).startedAt;
  fs.writeFileSync(b.record, JSON.stringify(rec) + '\n');
  fs.writeFileSync(b.status, `96 ${at}\n`);
  b.children[0].emit('exit', 0);
}

test('kosmos#10255: a record naming the version this board already runs keeps no stamp', async () => {
  try {
    const first = boardLife();
    await endedAliveWith(first, { from: RUNNING, to: RUNNING, channel: 'prod', startedAt: new Date().toISOString() });
    assert.equal(fs.existsSync(first.record), false, 'control: the alive branch did not run');
    assert.equal(fs.existsSync(first.stamp), false, 'a record of a version that landed left a backoff stamp');
  } finally { clear(); }
});

test('kosmos#10255: a record with no usable start keeps a stamp from now', async () => {
  try {
    const first = boardLife();
    const before = Date.now();
    await endedAliveWith(first, { from: RUNNING, to: '99.0.0', channel: 'prod' });
    const st = JSON.parse(fs.readFileSync(first.stamp, 'utf8'));
    assert.equal(st.to, '99.0.0');
    const t = Date.parse(st.at);
    assert.ok(t >= before && t <= Date.now(), 'the stamp is not from now: ' + st.at);
  } finally { clear(); }
});
