'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#7348: export-design-shots.sh copies only the design shots out of a UI run's result bundle, under the name the test
 * gave each, and never over another. A stand-in xcrun writes the export, so no Xcode or simulator runs. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const SCRIPT = path.join(__dirname, 'ios', 'tools', 'export-design-shots.sh');
const UUID = '0A1B2C3D-0000-4000-8000-00000000000F';
const skip = process.platform === 'win32' ? 'a Mac build script' : false;

// shots: [kept name as Xcode writes it, the file's bytes, or null for a file the export does not hold]. null: no manifest.
function setup(shots, xcrunExit = 0) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'design-shots-'));
  const bin = path.join(dir, 'bin'); const given = path.join(dir, 'given'); const bundle = path.join(dir, 'r.xcresult');
  for (const d of [bin, given, bundle]) fs.mkdirSync(d);
  if (shots) {
    const attachments = shots.map(([name, bytes], i) => {
      if (bytes !== null) fs.writeFileSync(path.join(given, 'f' + i), bytes);
      return { exportedFileName: 'f' + i, suggestedHumanReadableName: name };
    });
    fs.writeFileSync(path.join(given, 'manifest.json'), JSON.stringify([{ attachments }, {}]));
  }
  // The stand-in: copy what was given to the --output-path it is called with.
  fs.writeFileSync(path.join(bin, 'xcrun'), '#!/bin/bash\n'
    + 'while [ $# -gt 0 ]; do [ "$1" = --output-path ] && out="$2"; shift; done\n'
    + `cp "${given}"/* "$out"/ 2>/dev/null\necho "stand-in said no"\nexit ${xcrunExit}\n`, { mode: 0o755 });
  const tmp = path.join(dir, 'tmp'); fs.mkdirSync(tmp);
  return { bundle, out: path.join(dir, 'out'), tmp, run(args) {
    return spawnSync('bash', [SCRIPT, ...args], { encoding: 'utf8', env: { ...process.env, TMPDIR: tmp, PATH: bin + ':' + process.env.PATH } });
  } };
}
const list = (d) => (fs.existsSync(d) ? fs.readdirSync(d).sort() : []);

test('kosmos#7348: a design shot comes out under its own name; another attachment does not', { skip }, () => {
  const s = setup([[`design-shot-a-light_1_${UUID}.png`, 'A'], [`Screenshot of a failure_1_${UUID}.png`, 'B'], ['design-shot-bare.png', 'C']]);
  const r = s.run([s.bundle, s.out]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(list(s.out), ['design-shot-a-light.png', 'design-shot-bare.png']);
  assert.equal(fs.readFileSync(path.join(s.out, 'design-shot-a-light.png'), 'utf8'), 'A');
  assert.match(r.stdout, /design shots: 2 copied/);
  assert.deepEqual(list(s.tmp), [], 'the export, which holds every attachment, was left behind');
});

test('kosmos#7348: a name already there gets -2, in one bundle and across two', { skip }, () => {
  const s = setup([[`design-shot-a_1_${UUID}.png`, 'first'], [`design-shot-a_2_${UUID}.png`, 'second']]);
  assert.equal(s.run([s.bundle, s.out]).status, 0);
  assert.equal(s.run([s.bundle, s.out]).status, 0);
  assert.deepEqual(list(s.out), ['design-shot-a-2.png', 'design-shot-a-3.png', 'design-shot-a-4.png', 'design-shot-a.png']);
  assert.equal(fs.readFileSync(path.join(s.out, 'design-shot-a.png'), 'utf8'), 'first');
});

test('kosmos#7348: a shot it cannot copy is named, and the others still come out', { skip }, () => {
  const s = setup([['design-shot-notes.txt', 'x'], ['design-shot-gone.png', null], ['design-shot-ok.png', 'ok']]);
  const r = s.run([s.bundle, s.out]);
  assert.equal(r.status, 0);
  assert.deepEqual(list(s.out), ['design-shot-ok.png']);
  assert.match(r.stderr, /skipped design-shot-notes\.txt/);
  assert.match(r.stderr, /skipped design-shot-gone\.png/);
});

test('kosmos#7348: none is still 0; a wrong call is 2; no bundle, a failed export or no manifest is 1', { skip }, () => {
  const none = setup([]);
  const r = none.run([none.bundle, none.out]);
  assert.equal(r.status, 0); assert.match(r.stdout, /design shots: 0 copied/);
  assert.equal(none.run([none.bundle]).status, 2);
  assert.equal(none.run([path.join(none.tmp, 'nowhere'), none.out]).status, 1);
  const bad = setup([], 3);
  const b = bad.run([bad.bundle, bad.out]);
  assert.equal(b.status, 1); assert.match(b.stderr, /stand-in said no/);
  const empty = setup(null);
  const e = empty.run([empty.bundle, empty.out]);
  assert.equal(e.status, 1); assert.match(e.stderr, /no manifest\.json/);
});
