'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#11627 slice 3, Splinter's call: the hold is ON for a new install, OFF for an install that already existed, and
 * OFF on a throwaway board; settled once and written, so a later start never decides again.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');
const setting = require('./irreversiblehold-setting');

const root = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-ihdefault-')));
const settle = (dir, env = {}) => setting.settleDefault({ file: path.join(dir, 'irreversible-hold.json'), root: dir, env });
const on = (dir) => setting.read(path.join(dir, 'irreversible-hold.json'));

test('#11627 a new install (no earlier run in its data root) is settled ON, and written', () => {
  const d = root();
  assert.equal(settle(d).on, true);
  assert.deepEqual(on(d), { on: true, ok: true });
});

test('#11627 an install that already existed is settled OFF, whichever earlier-run file marks it', () => {
  for (const n of setting.EARLIER_RUN) {
    const d = root();
    fs.writeFileSync(path.join(d, n), '{}');
    assert.equal(settle(d).on, false, n + ' did not mark an earlier install');
    assert.deepEqual(on(d), { on: false, ok: true }, n + ': the off was not written');
  }
});

test('#11627 a throwaway board is settled OFF: the dry-run flag or the explicit variable', () => {
  for (const env of [{ AGENT_WORKFORCE_DRY_RUN: '1' }, { KOSMOS_IRREVERSIBLE_HOLD_DEFAULT: 'off' }, { KOSMOS_IRREVERSIBLE_HOLD_DEFAULT: 'OFF' }]) {
    const d = root();
    assert.equal(settle(d, env).on, false, JSON.stringify(env));
    assert.deepEqual(on(d), { on: false, ok: true });
  }
  const d = root();
  assert.equal(settle(d, { AGENT_WORKFORCE_DRY_RUN: '' }).on, true, 'CONTROL: an empty dry-run flag is not a throwaway board');
});

test('#11627 a write that fails is reported as not settled, so the board can say so', () => {
  const d = root();
  const blocker = path.join(d, 'not-a-folder');
  fs.writeFileSync(blocker, 'x');   // the data root is a file: nothing can be written under it
  const r = setting.settleDefault({ file: path.join(blocker, 'irreversible-hold.json'), root: blocker, env: {} });
  assert.equal(r.settled, false, JSON.stringify(r));
  assert.notEqual(r.because, 'already set', 'reported as already set, which the board does not log');
  assert.equal(settle(root()).settled, true, 'CONTROL: a writable root settles');
});

test('#11627 a decision that could not be saved is written again while the file is still missing, never over a choice', async () => {
  const d = root();
  const f = path.join(d, 'irreversible-hold.json');
  await new Promise((resolve) => setting.retryDefault(true, { file: f, tries: 3, everyMs: 5, onDone: resolve, onGiveUp: resolve }));
  assert.deepEqual(setting.read(f), { on: true, ok: true }, 'the retry did not write the decision');
  const e = root();
  const g = path.join(e, 'irreversible-hold.json');
  setting.write({ on: false }, g);   // the person chose off before the retry came round
  await new Promise((resolve) => setting.retryDefault(true, { file: g, tries: 3, everyMs: 5, onDone: resolve, onGiveUp: resolve }));
  assert.deepEqual(setting.read(g), { on: false, ok: true }, 'the retry overwrote the person\'s choice');
});

test('#11627 settled once: a later start never changes what was written or chosen', () => {
  const d = root();
  settle(d);
  setting.write({ on: false }, path.join(d, 'irreversible-hold.json'));   // the person turned it off
  assert.equal(settle(d).settled, false);
  assert.deepEqual(on(d), { on: false, ok: true }, 'a later start turned the person\'s choice back on');
  const e = root();
  fs.writeFileSync(path.join(e, 'irreversible-hold.json'), 'not json');
  assert.equal(settle(e).settled, false, 'a damaged file was overwritten at start');
  assert.deepEqual(on(e), { on: true, ok: false }, 'CONTROL: a damaged file still reads on (held)');
});

/* Splinter's first condition: throwaway boards set it off explicitly. Every test file requires tmpscope (the #9104
   lint) and every check that boots a board requires lib-sandbox-home (tools.browser-checks-home-3675.test.js), so
   both setting it covers them; this proves each one does, on its own. */
test('#11627 the throwaway-board helpers set the hold default off', () => {
  /* Read from tmpscope's source, not from this process's environment, which a workflow-level variable could already set. */
  const tmpscope = fs.readFileSync(path.join(__dirname, '..', 'test-support', 'tmpscope.js'), 'utf8');
  assert.match(tmpscope, /process\.env\.KOSMOS_IRREVERSIBLE_HOLD_DEFAULT = 'off'/, 'tmpscope does not set it');
  const was = process.env.KOSMOS_IRREVERSIBLE_HOLD_DEFAULT;
  try {
    delete process.env.KOSMOS_IRREVERSIBLE_HOLD_DEFAULT;
    const lib = require.resolve('../docs/browser-checks/lib-sandbox-home.js');
    delete require.cache[lib];
    require(lib);
    assert.equal(process.env.KOSMOS_IRREVERSIBLE_HOLD_DEFAULT, 'off', 'lib-sandbox-home did not set it');
  } finally {
    if (was === undefined) delete process.env.KOSMOS_IRREVERSIBLE_HOLD_DEFAULT; else process.env.KOSMOS_IRREVERSIBLE_HOLD_DEFAULT = was;
    /* Requiring lib-sandbox-home also points AGENT_WORKFORCE_HOME and its siblings at a sandbox for the rest of this
       file: harmless here, since nothing below reads them. */
  }
  const ci = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'test-linux-setup-4920.yml'), 'utf8');
  assert.match(ci, /^\s+KOSMOS_IRREVERSIBLE_HOLD_DEFAULT: "off"$/m, 'the Linux install workflow does not set it');
  /* Every workflow that installs or starts a real board (round 3 named them) sets it at the workflow level. */
  for (const wf of ['linux-family-install-7281', 'linux-systemd', 'mac-first-install-newterm-10559', 'win-setup-staged', 'windows-edgehub-11185', 'windows-rest', 'windows-restart-lag-9403', 'windows-rootacl-8439', 'windows']) {
    const y = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', wf + '.yml'), 'utf8');
    assert.match(y, /^env:\n(?:  .*\n)*?  KOSMOS_IRREVERSIBLE_HOLD_DEFAULT: "off"/m, wf + ' does not set it at the workflow level');
  }
  const prof = fs.readFileSync(path.join(__dirname, '..', 'test-support', 'profile-board-load-4468.js'), 'utf8');
  assert.match(prof, /KOSMOS_IRREVERSIBLE_HOLD_DEFAULT: 'off'/, 'the load-profile board does not set it');
  /* The two shell harnesses that start boards outside a JS check: the variable is exported, not set in one process. */
  const bc = fs.readFileSync(path.join(__dirname, '..', 'tools', 'browser-checks.sh'), 'utf8');
  assert.match(bc, /^export KOSMOS_IRREVERSIBLE_HOLD_DEFAULT=off$/m, 'tools/browser-checks.sh does not export it');
  const tb = fs.readFileSync(path.join(__dirname, '..', 'tools', 'lib', 'throwaway-board.sh'), 'utf8');
  assert.match(tb, /KOSMOS_IRREVERSIBLE_HOLD_DEFAULT=off TMPDIR=/, 'tools/lib/throwaway-board.sh does not start its board with it');
  const ti = fs.readFileSync(path.join(__dirname, '..', 'tools', 'test-install.sh'), 'utf8');
  assert.match(ti, /^export KOSMOS_IRREVERSIBLE_HOLD_DEFAULT=off$/m, 'tools/test-install.sh does not export it');
  /* Every fresh install now writes the file, so the install gate's list of expected new files must name it (release.sh
     runs that gate at every cut). */
  assert.match(ti, /\.\/Kosmos\/community\.json \.\/Kosmos\/irreversible-hold\.json \.\/Kosmos\/ping\.json /,
    'tools/test-install.sh EXPECTED_ADDS does not list irreversible-hold.json');
});
