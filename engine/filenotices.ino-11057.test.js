'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#11057: filenotices.fingerprint() checks that the name is still the file it opened by comparing device and
 * file id. An NTFS id is 64 bits and a number stat keeps 53, so two files made one after the other can share a number
 * id (CI saw ino 18295873486506800, past 2^53) and a swapped-in file passed. The check now compares exact (bigint) ids.
 * The collision is INJECTED (the #9435 pattern), so these arms fail on every platform without the fix; that NTFS
 * really makes such pairs stays engine/bigint-ino.win32-7229.test.js's real-disk proof.
 *   node --test engine/filenotices.ino-11057.test.js */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SB = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-fnino-11057-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SB, 'data');

const test = require('node:test');
const assert = require('node:assert/strict');
const fn = require('./filenotices');

const real = fs.realpathSync.native(SB);   // kosmos#8378: the OS's own spelling, as callers pass it
let seq = 0;
function fileWith(text) { const f = path.join(real, 'f' + (++seq) + '.md'); fs.writeFileSync(f, text); return f; }

const ID_A = 2n ** 60n;        // above 2^53: as numbers, ID_A and ID_A + 1n are the same value
const ID_B = ID_A + 1n;
const DEV = 7n;

/* For the length of `body`, every stat of `a` reports exact id ID_A and every stat of `b` exact id ID_B, both on device
   DEV; a number stat reports Number() of those, which is the same number for both (the collision). Files are matched by
   their real exact id, so an fstat on an open fd is mapped too. */
function withCollision(a, b, body) {
  const exactA = fs.lstatSync(a, { bigint: true }).ino;
  const exactB = fs.lstatSync(b, { bigint: true }).ino;
  const realF = fs.fstatSync; const realL = fs.lstatSync;
  /* Read the exact stat underneath to tell the files apart, then hand back the shape the caller asked for. */
  const shaped = (exactSt, plain, o) => {
    const id = exactSt.ino === exactA ? ID_A : exactSt.ino === exactB ? ID_B : null;
    const big = !!(o && o.bigint);
    if (id === null) return big ? exactSt : plain();
    return big ? Object.assign(exactSt, { ino: id, dev: DEV }) : Object.assign(plain(), { ino: Number(id), dev: Number(DEV) });
  };
  fs.fstatSync = function (fd, o) { return shaped(realF.call(fs, fd, { bigint: true }), () => realF.call(fs, fd, o), o); };
  fs.lstatSync = function (p, o) { return shaped(realL.call(fs, p, { bigint: true }), () => realL.call(fs, p, o), o); };
  try { return body(); } finally { fs.fstatSync = realF; fs.lstatSync = realL; }
}

test('kosmos#11057: a swapped-in file whose number id collides with the name\'s is refused', () => {
  const inside = fileWith('a\nb\n'); const outside = fileWith('x\ny\nz\n');
  const realOpen = fs.openSync;
  let got; let numberIdsCollide;
  withCollision(inside, outside, () => {
    // CONTROL: the injected pair really collides as numbers and differs exactly (what the old check was fooled by).
    numberIdsCollide = fs.lstatSync(inside).ino === fs.lstatSync(outside).ino
      && fs.lstatSync(inside, { bigint: true }).ino !== fs.lstatSync(outside, { bigint: true }).ino;
    fs.openSync = (p, ...rest) => realOpen(p === inside ? outside : p, ...rest);
    try { got = fn.fingerprint(inside, path.dirname(inside)); } finally { fs.openSync = realOpen; }
  });
  assert.equal(numberIdsCollide, true, 'CONTROL: the injection makes a number collision with distinct exact ids');
  assert.equal(got, null, 'a swapped-in file with a colliding number id was fingerprinted');
});

test('kosmos#11057: CONTROL: the real file under the same injection is still fingerprinted, with exact ids', () => {
  const inside = fileWith('a\nb\n'); const outside = fileWith('x\n');
  const got = withCollision(inside, outside, () => fn.fingerprint(inside, path.dirname(inside)));
  assert.ok(got && Array.isArray(got.lines) && got.lines.length === 2, 'the real file was not fingerprinted');
  assert.equal(got.ino, String(ID_A), 'the id is kept exact, as a decimal string');
  assert.equal(got.dev, String(DEV));
});

/* The card's sweep found the same class in engine/fileline.js lineOf (the one-line preview beside a listed file): its
   look and its open were compared by number ids. */
const fl = require('./fileline');
const projects = require('./projects');

function swapOpen(from, to, body) {
  const realOpen = fs.openSync;
  fs.openSync = (p, ...rest) => realOpen(p === from ? to : p, ...rest);
  try { return body(); } finally { fs.openSync = realOpen; }
}

test('kosmos#11057: fileline.lineOf (its own look) refuses a swapped-in file whose number id collides', () => {
  const inside = fileWith('# The plan\n'); const outside = fileWith('# Somebody else\n');
  const got = withCollision(inside, outside, () => swapOpen(inside, outside, () => fl.lineOf(inside)));
  assert.equal(got, '', 'a swapped-in file with a colliding number id gave a line');
  // CONTROL: the real file, under the same injection, gives its line.
  assert.equal(withCollision(inside, outside, () => fl.lineOf(inside)), 'The plan');
});

test('kosmos#11057: fileline.lineOf as the server calls it (walk stat + sameOpenedFile + exactOpenedStat) refuses the swap',
  { skip: process.platform !== 'win32' && 'projects keeps exact ids on Windows only (elsewhere a number id is exact)' }, () => {
    const inside = fileWith('# The plan\n'); const outside = fileWith('# Somebody else\n');
    const deps = () => ({ st: projects.exactPathStat(fs.lstatSync(inside), inside, true), same: projects.sameOpenedFile, opened: projects.exactOpenedStat });
    const got = withCollision(inside, outside, () => swapOpen(inside, outside, () => fl.lineOf(inside, deps())));
    assert.equal(got, '', 'a swapped-in file with a colliding number id gave a line');
    // CONTROL: without the exact reader for the opened file (the old call), sameOpenedFile is fooled: the bug.
    const old = withCollision(inside, outside, () => swapOpen(inside, outside, () => {
      const d = deps(); delete d.opened; return fl.lineOf(inside, d);
    }));
    assert.equal(old, 'Somebody else', 'CONTROL: the old call takes the swapped-in file');
    // CONTROL: the real file, called the same way, gives its line.
    assert.equal(withCollision(inside, outside, () => fl.lineOf(inside, deps())), 'The plan');
  });

/* A wiring tripwire, not proof: the behaviour is the Windows arm above; this only says the server still passes it. */
test('kosmos#11057: server.js hands lineOf the exact reader for the opened file', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(src, /fileline\.lineOf\(at\.target, at\.st \? \{ st: at\.st, same: projects\.sameOpenedFile, opened: projects\.exactOpenedStat \}/);
});

test('kosmos#11057: a fingerprint goes into the saved notice and is handed over (exact ids survive JSON)', () => {
  const f = fileWith('one\ntwo\n'); const who = 'own' + (++seq);
  assert.equal(fn.queue(who, 'x', { file: f }), true, 'the notice was not kept');
  const saved = JSON.parse(fs.readFileSync(fn.fileFor(who), 'utf8'));
  const fp = saved.notices[0].fp;
  assert.ok(fp && fp.before, 'no fingerprint was saved with the notice');
  assert.equal(typeof fp.before.ino, 'string');
  assert.equal(fp.before.ino, String(BigInt.asUintN(64, fs.lstatSync(f, { bigint: true }).ino)), 'the saved id is the exact one');
  fs.appendFileSync(f, 'three\n');
  assert.match(fn.contextText(fn.handOver(who)), /the file has 1 line added and 0 lines removed, of 2 before/);
});
