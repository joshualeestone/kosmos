'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#9553: queued-heavy.sh's three locks under a mkdir that tells a loser it made the dir (uutils, Ubuntu 26.04). The
 * CONTROL is the same stand-in under GNU's name, which does hand a held lock out.
 *
 *   node --test tools.queued-heavy-mkdir-9553.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const FILE = path.join(__dirname, 'tools', 'queued-heavy.sh');
const SRC = fs.readFileSync(FILE, 'utf8');
const SKIP = process.platform === 'win32' ? 'a bash script' : spawnSync('perl', ['-e', '1']).status === 0 ? false : 'no perl here, and the rule uses it';

test('queued-heavy.sh makes no lock by a bare mkdir: its three (lib, take, beside slot) go by _qh_mkdir_excl, defined first', () => {
  const body = SRC.replace(/^_qh_mkdir_excl\(\) \{\n[\s\S]*?^\}/m, '').split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');
  assert.deepEqual(body.match(/\bmkdir (?!-p)"[^"]+"/g), null, 'a bare mkdir of one name');
  assert.deepEqual(body.match(/_qh_mkdir_excl "[^"]+"/g), ['_qh_mkdir_excl "$QH_LIB_LOCK"', '_qh_mkdir_excl "$lock"', '_qh_mkdir_excl "$d"']);
  assert.ok(SRC.indexOf('_qh_mkdir_excl() {') < SRC.indexOf('until _qh_mkdir_excl'), 'used before it is defined');
});

test('a held lock is refused under a uutils mkdir, a free one taken; CONTROL: the same stand-in under another name hands it out', { skip: SKIP }, () => {
  const fn = SRC.match(/^_QH_MKDIR_UUTILS=""\n_qh_mkdir_excl\(\) \{\n[\s\S]*?^\}/m);
  assert.ok(fn, '_qh_mkdir_excl was not found');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-9553-qh-'));
  try {
    const run = (name, target) => {
      const bin = path.join(dir, name);
      fs.mkdirSync(bin, { recursive: true });
      fs.writeFileSync(path.join(bin, 'mkdir'), '#!/bin/sh\n[ "$1" = --version ] && { echo "mkdir (' + name + ' coreutils) 0.10.0"; exit 0; }\nfor a in "$@"; do :; done\n[ -d "$a" ] && exit 0\nexec /bin/mkdir "$@"\n', { mode: 0o755 });
      return spawnSync('bash', ['-c', 'PATH="$1:$PATH"; ' + fn[0] + '\n_qh_mkdir_excl "$2"', '_', bin, target]).status;
    };
    const held = path.join(dir, 'held'); fs.mkdirSync(held);
    const free = path.join(dir, 'free');
    assert.equal(run('uutils', held), 1, 'a held lock was given out');
    assert.equal(run('uutils', free), 0);
    assert.ok(fs.existsSync(free), 'the free lock was not made');
    assert.equal(run('GNU', held), 0, 'CONTROL: the stand-in cannot hand one out, so the refusal above proves nothing');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
