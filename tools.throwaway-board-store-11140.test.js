'use strict';
require('./test-support/tmpscope');   // this file's temp dirs are removed when it exits (#9104)

/**
 * kosmos#11140: tools/lib/throwaway-board.sh makes the board's store and its agents' store one folder. The board's is
 * $WORK/data/Kosmos (AGENT_WORKFORCE_DATA); an agent made on it writes its sender token under its own HOME
 * ($WORK/awhome/Library/Application Support/Kosmos), so without the link the board proves no agent token and every
 * agent-token verb is refused (measured in the #11037 walk on 0.8.61).
 *
 * tb_boot is run with a stand-in node that exits at once, so no board comes up: tb_boot then stops at its own "did not
 * come up" die, after the link is made, which is all this test reads. die() exits 2, as the helper's callers define it.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const SKIP = require('./test-support/skip-on-win32').skipOnWin32('the helper is a bash library for the Mac release gates, sourced by tools/plus-signin-auto.sh and tools/board-render-auto.sh, which are run on a Mac');

const HELPER = path.join(__dirname, 'tools', 'lib', 'throwaway-board.sh');

/* A work folder as tb_init would leave it, with a tree whose node exits at once. */
function workFolder() {
  const work = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aw-tbstore-11140-')));
  fs.mkdirSync(path.join(work, 'tree', 'app'), { recursive: true });
  fs.mkdirSync(path.join(work, 'tree', 'runtime', 'bin'), { recursive: true });
  const node = path.join(work, 'tree', 'runtime', 'bin', 'node');
  fs.writeFileSync(node, '#!/bin/sh\nexit 0\n');
  fs.chmodSync(node, 0o755);
  return work;
}

/* Source the helper and run tb_boot once or twice, in a fresh bash. */
function boot(work, times = 1) {
  const script = [
    'say() { :; }',
    'die() { printf "DIE: %s\\n" "$*"; exit 2; }',
    '. "$1"',
    'WORK="$2"; SOCK=tbstore-11140-$$; TMUX_REAL=/usr/bin/false; PORT=9; TB_UP_S=1; V=0; SHA=0',
    ...Array.from({ length: times }, () => '( tb_boot ) || true'),
  ].join('\n');
  return spawnSync('/bin/bash', ['-c', script, 'tbstore', HELPER, work], { encoding: 'utf8', timeout: 60000,
    env: { PATH: '/usr/bin:/bin:/usr/sbin:/sbin', HOME: work, TMPDIR: os.tmpdir() } });
}

const STORE = (work) => path.join(work, 'awhome', 'Library', 'Application Support', 'Kosmos');

test('#11140: tb_boot links the agents\' store to the board\'s store', { skip: SKIP }, () => {
  const work = workFolder();
  const r = boot(work);
  assert.match(r.stdout, /DIE: the throwaway board did not come up/, 'tb_boot did not reach the boot itself: ' + r.stdout + r.stderr);
  const st = fs.lstatSync(STORE(work));
  assert.ok(st.isSymbolicLink(), 'the agents\' store is not a link');
  assert.equal(fs.readlinkSync(STORE(work)), path.join(work, 'data', 'Kosmos'));
  // A file the board writes to its store is what an agent reading its own store sees.
  fs.writeFileSync(path.join(work, 'data', 'Kosmos', 'probe-11140'), 'x');
  assert.equal(fs.readFileSync(path.join(STORE(work), 'probe-11140'), 'utf8'), 'x');
});

test('#11140: tb_boot run again on the same WORK keeps the link and is not refused', { skip: SKIP }, () => {
  const work = workFolder();
  const r = boot(work, 2);
  assert.doesNotMatch(r.stdout, /refused/, r.stdout);
  assert.equal((r.stdout.match(/did not come up/g) || []).length, 2, 'both boots should reach the boot itself: ' + r.stdout);
  assert.equal(fs.readlinkSync(STORE(work)), path.join(work, 'data', 'Kosmos'));
});

test('#11140: a link to the board\'s store spelled another way is accepted, not refused', { skip: SKIP }, () => {
  const work = workFolder();
  fs.mkdirSync(path.join(work, 'data', 'Kosmos'), { recursive: true });
  fs.mkdirSync(path.dirname(STORE(work)), { recursive: true });
  const spelled = work + '/data/../data/Kosmos';   // not path.join, which would tidy the spelling away
  fs.symlinkSync(spelled, STORE(work));
  const r = boot(work);
  assert.doesNotMatch(r.stdout, /refused/, r.stdout);
  assert.match(r.stdout, /did not come up/, 'tb_boot did not reach the boot itself: ' + r.stdout + r.stderr);
  assert.equal(fs.readlinkSync(STORE(work)), spelled, 'the link was replaced');
});

test('#11140: a real folder already where the link goes is refused, not replaced', { skip: SKIP }, () => {
  const work = workFolder();
  fs.mkdirSync(STORE(work), { recursive: true });
  fs.writeFileSync(path.join(STORE(work), 'kept'), 'agent data');
  const r = boot(work);
  assert.match(r.stdout, /already exists and is not a link to the board's store.*refused/, r.stdout);
  assert.doesNotMatch(r.stdout, /did not come up/, 'the board was booted after the refusal');
  assert.ok(!fs.lstatSync(STORE(work)).isSymbolicLink());
  assert.equal(fs.readFileSync(path.join(STORE(work), 'kept'), 'utf8'), 'agent data');
});

test('#11140: a link that points elsewhere is refused', { skip: SKIP }, () => {
  const work = workFolder();
  fs.mkdirSync(path.dirname(STORE(work)), { recursive: true });
  fs.mkdirSync(path.join(work, 'elsewhere'));   // a real folder, so the refusal is the comparison, not a broken link
  fs.symlinkSync(path.join(work, 'elsewhere'), STORE(work));
  const r = boot(work);
  assert.match(r.stdout, /links somewhere other than the board's store.*refused/, r.stdout);
  assert.doesNotMatch(r.stdout, /did not come up/);
  assert.equal(fs.readlinkSync(STORE(work)), path.join(work, 'elsewhere'), 'the foreign link was replaced');
});

/* Half of the premise under the link: given the agent HOME and no AGENT_WORKFORCE_DATA, engine/store.js's dataRootFor
   resolves to exactly the path the helper links, so a move of that root goes red here. The other half, which home the
   agent is launched with, is not checked by any test (the plan's weakest premise). */
test('#11140: the agent store the product resolves under the agent HOME is the path the helper links', { skip: SKIP }, () => {
  const { dataRootFor } = require('./engine/store');
  const work = workFolder();
  const awhome = path.join(work, 'awhome');
  for (const platform of ['darwin', 'linux']) {
    assert.equal(dataRootFor(platform, awhome, { AGENT_WORKFORCE_HOME: awhome }), STORE(work), platform);
  }
});
