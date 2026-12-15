'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * The marketplace switch (kosmos#10403 slice B). Default ON with no file (kosmos#11111), ON and OFF survive a
 * restart, an unreadable or malformed file reads OFF and not ok, and a write repairs it. Sandboxed data root before
 * the require.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');

const SANDBOX = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'aw-marketplaceswitch-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
const sw = require('./marketplaceswitch');

function fresh() { try { fs.rmSync(sw.FILE, { force: true, recursive: true }); } catch { /* absent is fine */ } }
test.beforeEach(fresh);
test.after(() => { fresh(); fs.rmSync(SANDBOX, { recursive: true, force: true }); });

function restarted() {
  delete require.cache[require.resolve('./marketplaceswitch')];
  return require('./marketplaceswitch');
}

test('#10403: the file is under the sandboxed data root', () => {
  assert.ok(sw.FILE.startsWith(SANDBOX), sw.FILE);
});

test('#11111: no file reads ON, and ok', () => {
  assert.deepEqual(sw.read(), { on: true, ok: true });
});

test('#10403: ON and OFF are kept, and survive a restart', () => {
  assert.equal(sw.setOn(false).ok, true);   // kosmos#11111: no file reads on, so ON starts from a kept off
  assert.deepEqual(restarted().read(), { on: false, ok: true });
  assert.equal(sw.setOn(true).ok, true);
  assert.deepEqual(restarted().read(), { on: true, ok: true });
  assert.equal(sw.setOn(false).ok, true);
  assert.deepEqual(restarted().read(), { on: false, ok: true });
});

test('#10403: a malformed file reads OFF and not ok, and a write repairs it', () => {
  for (const bad of ['{not json', '[]', 'null', '"on"']) {
    fs.writeFileSync(sw.FILE, bad);
    assert.deepEqual(sw.read(), { on: false, ok: false }, bad);
  }
  fs.writeFileSync(sw.FILE, JSON.stringify({ on: 'yes' }));
  assert.deepEqual(sw.read(), { on: false, ok: true }, 'only a true on is ON');
  assert.equal(sw.setOn(true).ok, true);
  assert.deepEqual(sw.read(), { on: true, ok: true });
});

test('#10403: a folder where the file should be reads OFF and not ok', () => {
  fs.mkdirSync(sw.FILE, { recursive: true });
  assert.deepEqual(sw.read(), { on: false, ok: false });
});

test('#10403: only true or false can be set', () => {
  for (const v of ['on', 1, null, undefined]) assert.equal(sw.setOn(v).ok, false, String(v));
  assert.equal(fs.existsSync(sw.FILE), false, 'a refused value writes nothing');
});
