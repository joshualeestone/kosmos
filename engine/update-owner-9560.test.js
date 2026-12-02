'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#9560: a board updates the install beside its code only when that install's board.pid names THIS process. The
 * update runs setup.sh against that install, which stops its board, replaces it and rewrites its job, so a board run
 * from a person's installed app with a sandbox data root would otherwise update the PERSON's install. The install is a
 * stand-in (runtime/bin/node, app/server.js, board.pid) given through setInstalledRoot, with the owner check turned on
 * (setInstallOwnerCheckForTests, as the real lookup always has it); installs are recorded through setInstallRunner,
 * and the real wiring is stopped by the test process's live-execution gate, so nothing is ever run.
 *
 *   node --test engine/update-owner-9560.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

process.env.AGENT_WORKFORCE_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-owner9560-data-'));
const update = require('./update');

const NEWER = '99.0.0';
const ENV_KEYS = ['KOSMOS_UPDATE_CHANNEL', 'AGENT_WORKFORCE_UPDATE_CHANNEL', 'KOSMOS_RELEASE_BASE', 'AGENT_WORKFORCE_RELEASE_BASE'];
let saved = {};
const OTHER_PID = String(process.pid + 4242);

function standInInstall(pid) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-owner9560-install-'));
  fs.mkdirSync(path.join(root, 'runtime', 'bin'), { recursive: true });
  fs.mkdirSync(path.join(root, 'app'), { recursive: true });
  fs.writeFileSync(path.join(root, 'runtime', 'bin', 'node'), '#!/bin/sh\n', { mode: 0o755 });
  fs.writeFileSync(path.join(root, 'app', 'server.js'), '');
  if (pid !== null) fs.writeFileSync(path.join(root, 'board.pid'), pid);
  return root;
}
const manifest = (plat, arch) => plat === 'linux'
  ? { version: NEWER, sha256: 'ab'.repeat(32), artifact: `kosmos-linux-${arch}.tar.gz`, versioned: `kosmos-${NEWER}-linux-${arch}.tar.gz`, arch }
  : { version: NEWER, sha256: 'ab'.repeat(32), artifact: 'kosmos.tar.gz', versioned: `kosmos-${NEWER}.tar.gz` };

async function look(plat, arch, pid, { press = true } = {}) {
  update.resetCache();
  update.setPlatform(plat, arch);
  update.setLinuxPress(() => press);
  const root = standInInstall(pid);
  update.setInstalledRoot(() => root);
  update.setFetcher(async () => ({ ok: true, json: async () => manifest(plat, arch) }));
  await update.refresh();   // ends in maybeAutoInstall()
  return root;
}

test.beforeEach(() => {
  saved = {}; for (const k of ENV_KEYS) { saved[k] = process.env[k]; delete process.env[k]; }
  update.setInstallOwnerCheckForTests(true);
  update.setAutoPref(() => ({ on: false }));   // a test that wants the automatic path turns it on
});
test.afterEach(() => {
  for (const k of ENV_KEYS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
  update.setPlatform(null); update.setInstalledRoot(null); update.setFetcher(null); update.setLinuxPress(null);
  update.setAutoPref(null); update.setInstallRunner(null); update.setLinuxPressReaders(null); update.resetCache();
  update.setInstallOwnerCheckForTests(false);
});

test('automatic: an install whose board.pid names another board is never updated; CONTROL, its own board updates it', async (t) => {
  update.setAutoPref(() => ({ on: true }));
  update.setAutoLog(() => {}); t.after(() => update.setAutoLog(null));   // the one-time held line has its own test
  const runs = [];
  update.setInstallRunner((url) => { runs.push(url); return null; });
  await look('darwin', 'arm64', OTHER_PID);
  assert.deepEqual(runs, [], 'an automatic update ran against an install another board runs from');
  await look('darwin', 'arm64', null);
  assert.deepEqual(runs, [], 'an automatic update ran against an install with no board.pid');
  await look('darwin', 'arm64', String(process.pid));
  assert.equal(runs.length, 1, 'CONTROL: the install’s own board did not update it, so the zeros above could be vacuous');
});

for (const [plat, arch] of [['darwin', 'arm64'], ['linux', 'x64']]) {
  test(`${plat}: a press is refused with the sentence when the install belongs to another board; CONTROL, its own board may press`, async () => {
    await look(plat, arch, OTHER_PID);
    assert.equal(update.selfInstallRefusal(plat), update.OTHER_BOARD_NO_UPDATE);
    await look(plat, arch, String(process.pid));
    assert.equal(update.selfInstallRefusal(plat), null, 'CONTROL: the install’s own board was refused');
  });
}

test('the real wiring: a press against another board’s install stops at this refusal, before the spawn gate', async () => {
  await look('darwin', 'arm64', OTHER_PID);
  assert.throws(() => update.beginInstall({}), (e) => Boolean(e) && e.code !== 'LIVE_EXECUTION_REFUSED' && String(e.message).includes(update.OTHER_BOARD_NO_UPDATE),
    'the press against another board’s install got past this refusal');
  // CONTROL: the install's own board goes on to the reviewed spawn, where the test process's live-execution gate stops it.
  await look('darwin', 'arm64', String(process.pid));
  assert.throws(() => update.beginInstall({}), (e) => Boolean(e) && e.code === 'LIVE_EXECUTION_REFUSED',
    'CONTROL: the install’s own board did not reach the spawn');
});

test('an injected install root without the check turned on is left alone, as the existing update tests rely on', async () => {
  update.setInstallOwnerCheckForTests(false);
  await look('darwin', 'arm64', OTHER_PID);
  assert.equal(update.selfInstallRefusal('darwin'), null);
  assert.equal(update.installOffer()?.version, NEWER);
});

for (const [plat, arch, press] of [['darwin', 'arm64', true], ['linux', 'x64', false], ['linux', 'x64', true]]) {
  test(`${plat} card (press ${press}): another board’s install gets the version and the reason, with no button and no command, so the card never reads Up to date; CONTROL, its own board gets its usual offer`, async () => {
    await look(plat, arch, OTHER_PID, { press });
    assert.equal(update.installOffer(), null, 'the card offered a button whose press this board refuses');
    assert.deepEqual(update.manualOffer(), { version: NEWER, held: update.OTHER_BOARD_NO_UPDATE }, 'the card had no version and reason, or carried a command');
    await look(plat, arch, null, { press });
    assert.deepEqual(update.manualOffer(), { version: NEWER, held: update.UNKNOWN_BOARD_NO_UPDATE });
    await look(plat, arch, String(process.pid), { press });
    if (plat === 'linux' && !press) {
      assert.equal(update.installOffer(), null);
      assert.match(String(update.manualOffer()?.command), /\/bin\/kosmos' update --if-newer --install$/, 'CONTROL: the install’s own board got no command');
    } else {
      assert.equal(update.installOffer()?.version, NEWER, 'CONTROL: the install’s own board got no button');
      assert.equal(update.manualOffer(), null);
    }
  });
}

test('a press with no board.pid says it cannot confirm, never that another board owns it; CONTROL, a foreign pid names the other board', async () => {
  await look('darwin', 'arm64', null);
  assert.equal(update.selfInstallRefusal('darwin'), update.UNKNOWN_BOARD_NO_UPDATE);
  await look('darwin', 'arm64', OTHER_PID);
  assert.equal(update.selfInstallRefusal('darwin'), update.OTHER_BOARD_NO_UPDATE);
});

test('an automatic install this gate holds back writes one line, once', async (t) => {
  update.setAutoPref(() => ({ on: true }));
  update.setInstallRunner(() => null);
  const lines = [];
  update.setAutoLog((l) => lines.push(l));
  t.after(() => update.setAutoLog(null));
  await look('darwin', 'arm64', OTHER_PID);
  await look('darwin', 'arm64', OTHER_PID);
  const held = lines.filter((l) => l.includes('automatic install held'));
  assert.equal(held.length, 1, 'held lines: ' + JSON.stringify(lines));
  assert.ok(held[0].includes(update.OTHER_BOARD_NO_UPDATE));
});
