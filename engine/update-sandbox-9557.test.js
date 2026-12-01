'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#9557: a SANDBOXED Windows board (its own AGENT_WORKFORCE_DATA, or AGENT_WORKFORCE_HOME alone) offers no update
 * and starts none. An update on Windows (win32update) writes its journal and status into the anchor, stops and restarts
 * the board's task, and swaps the installed folder, so a sandboxed board run from the installed app would do that to the
 * person's install. Every arm asks update.selfInstallRefusal('win32'), the gate the button, the offer and the automatic
 * install all go through (installOwner); nothing is fetched or run.
 *
 *   node --test engine/update-sandbox-9557.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-upd9557-data-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
const update = require('./update');
require('./win32job');   // loaded under the sandbox root, whichever arm runs first (review 4)

const KEYS = ['AGENT_WORKFORCE_DATA', 'AGENT_WORKFORCE_HOME'];
let saved = {};
test.beforeEach(() => {
  saved = {}; for (const k of KEYS) saved[k] = process.env[k];
  update.setInstallOwnerCheckForTests(true);
});
test.afterEach(() => {
  for (const k of KEYS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
  update.setInstallOwnerCheckForTests(false);
});
const SANDBOX_WORDS = /this board runs in a sandbox/;

test('#9557: a Windows board with its own data root is refused an update, with the sandbox sentence', () => {
  process.env.AGENT_WORKFORCE_DATA = SANDBOX;
  delete process.env.AGENT_WORKFORCE_HOME;
  assert.match(String(update.selfInstallRefusal('win32')), SANDBOX_WORDS);
});

test('#9557: a Windows board with AGENT_WORKFORCE_HOME alone (its anchor is the person\'s) is refused an update too', () => {
  delete process.env.AGENT_WORKFORCE_DATA;
  process.env.AGENT_WORKFORCE_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-upd9557-home-'));
  assert.match(String(update.selfInstallRefusal('win32')), SANDBOX_WORDS);
});

test('#9557: control: the product (no sandbox root) is not refused as a sandbox', () => {
  delete process.env.AGENT_WORKFORCE_DATA;
  delete process.env.AGENT_WORKFORCE_HOME;
  assert.doesNotMatch(String(update.selfInstallRefusal('win32')), SANDBOX_WORDS);
});

test('#9557: control: in a test run with the check off, a sandboxed board keeps the answers other suites pin', () => {
  update.setInstallOwnerCheckForTests(false);
  process.env.AGENT_WORKFORCE_DATA = SANDBOX;
  assert.doesNotMatch(String(update.selfInstallRefusal('win32')), SANDBOX_WORDS);
});

test('#9557: the Mac and Linux owner rule (#9560) is not changed by the Windows sandbox answer', () => {
  process.env.AGENT_WORKFORCE_DATA = SANDBOX;
  for (const plat of ['darwin', 'linux']) assert.doesNotMatch(String(update.selfInstallRefusal(plat)), SANDBOX_WORDS, plat);
});

/* Review 4: a rollback swaps the installed folder and restarts the board's task just as an update does. A sandboxed
   Windows board offers none, the press is refused with the sandbox sentence, and beginRollback starts nothing. */
function standInWindowsInstall() {
  const root = path.join(SANDBOX, 'StandInInstall');
  update.setPlatform('win32');
  update.setInstalledRoot(() => root);
  update.setWindowsBundleRoot(() => root);
  update.setKeptPreviousBuild(() => ({ version: '0.8.1', dir: path.join(root, 'prev') }));
  let ran = 0;
  update.setWindowsRollback(async () => { ran += 1; return { ok: false, because: 'stand-in' }; });
  return () => ran;
}
function clearStandIns() {
  update.setPlatform(null); update.setInstalledRoot(null); update.setWindowsBundleRoot(null);
  update.setKeptPreviousBuild(null); update.setWindowsRollback(null); update.resetCache();
}

test('#9557: a sandboxed Windows board offers no rollback, refuses its press with the sentence, and starts none', async () => {
  process.env.AGENT_WORKFORCE_DATA = SANDBOX;
  const runs = standInWindowsInstall();
  try {
    assert.equal(update.rollbackOffer(), null, 'a sandboxed board offered the rollback');
    assert.match(String(update.updateOwnerRefusal()), SANDBOX_WORDS, 'the rollback route would not say why');
    update.beginRollback();
    await new Promise((r) => setImmediate(r));
    assert.equal(runs(), 0, 'beginRollback reached the rollback helper from a sandbox');
    assert.equal(update.alreadyInstalling(), false, 'a refused rollback held the single-flight');
  } finally { clearStandIns(); }
});

test('#9557: control: the product (no sandbox root) still offers the rollback and its press reaches the helper', async () => {
  delete process.env.AGENT_WORKFORCE_DATA;
  delete process.env.AGENT_WORKFORCE_HOME;
  const runs = standInWindowsInstall();
  try {
    assert.deepEqual(update.rollbackOffer(), { version: '0.8.1' });
    assert.equal(update.updateOwnerRefusal(), null);
    update.beginRollback();
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(runs(), 1, 'the product\'s rollback did not reach the helper');
  } finally { clearStandIns(); }
});

test('#9557: off Windows the rollback route\'s owner answer is null (rollback is Windows-only; #9560 keeps its own)', () => {
  process.env.AGENT_WORKFORCE_DATA = SANDBOX;
  for (const plat of ['darwin', 'linux']) assert.equal(update.updateOwnerRefusal(plat), null, plat);
});

/* Review 5: the card. A sandboxed Windows board's card says which version is out and why it does not update (manualOffer's
   held arm), with no Update button and no Roll back; the product's card keeps its Update offer and no held line. */
async function lookAtCard(version) {
  const root = path.join(SANDBOX, 'StandInInstall');
  update.resetCache();
  update.setPlatform('win32', 'x64');
  update.setInstalledRoot(() => root);
  update.setWindowsBundleRoot(() => root);
  update.setFetcher(async () => ({ ok: true, json: async () => ({ version, sha256: 'ab'.repeat(32), artifact: update.windowsGenericName('x64'), versioned: update.windowsBuildName(version, 'x64') }) }));
  await update.refresh();
}
function clearCard() { update.setFetcher(null); clearStandIns(); }

test('#9557: a sandboxed Windows card says the version and why, with no Update button', async () => {
  process.env.AGENT_WORKFORCE_DATA = SANDBOX;
  update.setAutoPref(() => ({ on: false }));
  try {
    await lookAtCard('99.0.0');
    const held = update.manualOffer();
    assert.equal(held && held.version, '99.0.0', JSON.stringify(held));
    assert.match(String(held && held.held), SANDBOX_WORDS);
    assert.equal(update.installOffer(), null, 'a sandboxed board offered the Update button');
  } finally { update.setAutoPref(null); clearCard(); }
});

test('#9557: control: the product\'s Windows card keeps its Update offer and no held line', async () => {
  delete process.env.AGENT_WORKFORCE_DATA;
  delete process.env.AGENT_WORKFORCE_HOME;
  update.setAutoPref(() => ({ on: false }));
  try {
    await lookAtCard('99.0.0');
    assert.ok(update.installOffer(), 'the product lost its Update offer');
    const m = update.manualOffer();
    assert.ok(!(m && m.held), 'the product got a held line: ' + JSON.stringify(m));
  } finally { update.setAutoPref(null); clearCard(); }
});

test('#9557: beginInstall on Windows refuses a sandboxed board itself, whoever calls, and starts no installer', () => {
  process.env.AGENT_WORKFORCE_DATA = SANDBOX;
  const root = path.join(SANDBOX, 'StandInInstall');
  update.setPlatform('win32', 'x64');
  update.setInstalledRoot(() => root);
  update.setWindowsBundleRoot(() => root);
  let ran = 0;
  update.setWindowsInstaller(() => { ran += 1; return { ok: false, because: 'stand-in' }; });
  try {
    update.beginInstall();
    assert.equal(ran, 0, 'beginInstall reached the Windows installer from a sandbox');
    assert.equal(update.alreadyInstalling(), false);
    assert.match(String((update.lastAttempt() || {}).because), SANDBOX_WORDS);
  } finally { update.setWindowsInstaller(null); clearStandIns(); }
});
