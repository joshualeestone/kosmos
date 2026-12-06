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
const av = require('./agyversion');

function world() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'agyv-'));
  const d = path.join(root, 'agy-account');
  const bin = path.join(root, 'bin', 'agy');
  fs.mkdirSync(path.dirname(bin), { recursive: true });
  fs.writeFileSync(bin, 'v1-binary');
  let t = 1_800_000_000_000;
  av.setDirForTests(d);
  av.setNowForTests(() => t);
  return { root, d, bin, tick: (ms) => { t += ms; }, log: () => { try { return fs.readFileSync(path.join(d, 'binary-changes.log'), 'utf8').split('\n').filter(Boolean); } catch { return []; } } };
}
/* An update as measured: a new file renamed over the old (new size, new date, new file id). */
function update(w, body) {
  const tmp = w.bin + '.new';
  fs.writeFileSync(tmp, body);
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
  assert.deepEqual(av.lastChange(), c);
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

test('#10227: a link is followed to the real file, and an unreadable binary leaves the record alone', () => {
  const w = world();
  const link = path.join(w.root, 'bin', 'agy-link');
  fs.symlinkSync(w.bin, link);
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

test('#10227: in a test run with no folder set, nothing is read or written', () => {
  av.setDirForTests(null);
  assert.equal(av.notice('/bin/sh', { force: true }), null);
  assert.equal(av.lastChange(), null);
});

test('#10227: agystatus looks at the binary on installed() and again right after its own agy run', () => {
  const src = fs.readFileSync(path.join(__dirname, 'agystatus.js'), 'utf8');
  const inst = src.slice(src.indexOf('function installed()'), src.indexOf('function platform()'));
  assert.match(inst, /require\('\.\/agyversion'\)\.notice\(r\.bin\)/, 'installed() does not look at the binary');
  const once = src.slice(src.indexOf('function checkOnce()'), src.indexOf('const shared = inflight.collapse(checkOnce)'));
  assert.match(once, /runAgy\(inst\.bin, \(err, out, win\) => \{\n\s*\/\/[^\n]*\n\s*require\('\.\/agyversion'\)\.notice\(inst\.bin, \{ force: true \}\);/, 'the check does not look again after its own run');
});
