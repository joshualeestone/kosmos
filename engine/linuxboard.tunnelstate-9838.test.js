'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#9838 slice 2a: a Kosmos Cloud box keeps the tunnel's state outside the kosmos user's home, so the board's unit
 * (and the nightly update's unit, which re-runs setup.sh with the same values) must carry AGENT_WORKFORCE_TUNNEL_STATE.
 * Carried only for a real folder the installing user owns with mode 700, named by a plain absolute path.
 *
 *   node --test engine/linuxboard.tunnelstate-9838.test.js
 */
const test = require('node:test');
{
  const sbx = require('node:fs').mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'aw-tunnelstate9838-'));
  process.env.AGENT_WORKFORCE_DATA = require('node:path').join(sbx, 'data');
  process.env.AGENT_WORKFORCE_WORKERS = require('node:path').join(sbx, 'workers');
  process.on('exit', () => { try { require('node:fs').rmSync(sbx, { recursive: true, force: true }); } catch { /* temp */ } });
}
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const linuxboard = require('./linuxboard');
const { skipOnWin32 } = require('../test-support/skip-on-win32');   // kosmos#8378
// Mode bits and a systemd unit are Linux and Mac only; on Windows every folder has a backslash, which a unit refuses.
const SKIP_POSIX = skipOnWin32('mode 700 and the systemd board unit are not Windows things');

function stateDir() {
  // realpath: on a Mac os.tmpdir() is a link (/var -> /private/var), and the path itself must be a plain one.
  const d = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'aw-ts9838-'));
  fs.chmodSync(d, 0o700);
  return d;
}
function withState(value, fn) {
  const was = process.env.AGENT_WORKFORCE_TUNNEL_STATE;
  try {
    if (value === undefined) delete process.env.AGENT_WORKFORCE_TUNNEL_STATE; else process.env.AGENT_WORKFORCE_TUNNEL_STATE = value;
    return fn();
  } finally {
    if (was === undefined) delete process.env.AGENT_WORKFORCE_TUNNEL_STATE; else process.env.AGENT_WORKFORCE_TUNNEL_STATE = was;
  }
}
const LINE = /^Environment="AGENT_WORKFORCE_TUNNEL_STATE=(.*)"$/m;

test('a folder of the installer\'s own, mode 700, is carried into the board unit and the nightly unit', { skip: SKIP_POSIX }, () => {
  const d = stateDir();
  withState(d, () => {
    const board = linuxboard.boardUnitFor('/home/user/k', 17000);
    const { service } = linuxboard.cloudUpdateUnitsFor('/home/user/k', 17000);
    assert.equal(board.match(LINE)[1], d);
    assert.equal(service.match(LINE)[1], d);
    assert.equal(board.match(/AGENT_WORKFORCE_TUNNEL_STATE/g).length, 1, 'one line, not two');
  });
});

test('CONTROL: unset, nothing is carried (every Mac and ordinary Linux install)', { skip: SKIP_POSIX }, () => {
  withState(undefined, () => {
    assert.doesNotMatch(linuxboard.boardUnitFor('/home/user/k', 17000), /AGENT_WORKFORCE_TUNNEL_STATE/);
    assert.doesNotMatch(linuxboard.cloudUpdateUnitsFor('/home/user/k', 17000).service, /AGENT_WORKFORCE_TUNNEL_STATE/);
  });
});

test('refused, so the board keeps its default folder: a looser mode, a file, a link, a missing folder', { skip: SKIP_POSIX }, () => {
  const loose = stateDir(); fs.chmodSync(loose, 0o750);
  const groupRead = stateDir(); fs.chmodSync(groupRead, 0o740);
  const file = path.join(stateDir(), 'f'); fs.writeFileSync(file, ''); fs.chmodSync(file, 0o700);
  const target = stateDir(); const link = path.join(stateDir(), 'l'); fs.symlinkSync(target, link);
  const missing = path.join(stateDir(), 'not-there');
  for (const [v, why] of [[loose, '750'], [groupRead, '740'], [file, 'a file'], [link, 'a link to a good folder'], [missing, 'missing']]) {
    assert.equal(linuxboard.tunnelStateToCarry(v), '', why);
    withState(v, () => assert.doesNotMatch(linuxboard.boardUnitFor('/home/user/k', 17000), /AGENT_WORKFORCE_TUNNEL_STATE/, why));
  }
  assert.equal(linuxboard.tunnelStateToCarry(target), target, 'CONTROL: the link\'s own target is a good folder');
});

test('refused: a path systemd or the tunnel would read differently (relative, a space, a quote, %, a newline, empty)', { skip: SKIP_POSIX }, () => {
  const good = stateDir();
  const odd = [];
  for (const name of ['a b', 'a"b', 'a%b', 'a\\b', "a'b"]) {
    const d = path.join(good, name); fs.mkdirSync(d); fs.chmodSync(d, 0o700); odd.push(d);
  }
  const nl = path.join(good, 'x'); fs.mkdirSync(nl); fs.chmodSync(nl, 0o700);
  for (const v of [...odd, nl + '\nExecStartPre=/bin/false', 'relative/dir', '', ' ' + good, good + ' ']) {
    assert.equal(linuxboard.tunnelStateToCarry(v), '', JSON.stringify(v));
    withState(v, () => assert.doesNotMatch(linuxboard.boardUnitFor('/home/user/k', 17000), /AGENT_WORKFORCE_TUNNEL_STATE|ExecStartPre=\/bin\/false/, JSON.stringify(v)));
  }
  assert.equal(linuxboard.tunnelStateToCarry(nl), nl, 'CONTROL: the same folder without the injected line is carried');
  for (const v of [undefined, null, 7, {}]) assert.equal(linuxboard.tunnelStateToCarry(v), '');
});

test('refused: a folder another user owns', { skip: SKIP_POSIX || (process.getuid && process.getuid() === 0 ? 'run as root, every folder is ours to chown' : false) }, () => {
  // No user can make a mode-700 folder that another user owns, so the owner rule is driven through the uid it
  // compares with: the same folder passes as ours and is refused when the installer's uid is another.
  const d = stateDir();
  assert.equal(linuxboard.tunnelStateToCarry(d), d, 'CONTROL: ours');
  const real = process.getuid;
  try {
    process.getuid = () => real() + 1;
    assert.equal(linuxboard.tunnelStateToCarry(d), '', 'the same folder, seen by another uid');
  } finally { process.getuid = real; }
});
