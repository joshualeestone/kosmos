'use strict';
/* The sign-in screen's last lines are cleaned the same way on every platform.
 *
 * The driver keeps the last lines of the sign-in screen when a sign-in gets stuck (tailOf(cap.stdout)) and the board
 * shows them. The Windows host cleaned what its capture() answers; the tmux host (Mac and Linux) answered the pane as
 * it was. Both now go through win32signin.cleanCaptured.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const connect = require('./connect');
const win32signin = require('./win32signin');

const CODE = 'Zk3vQ9mT2xLp7WcR#stateB81nD04yHq';       // code-shaped: two halves, each long enough to be a sent piece
const KEY = 'sk-ant-' + 'oat01-' + 'A1b2C3d4E5f6G7h8';   // key-shaped, built here so no scanner reads a literal
const SCREEN = ['Paste code here if prompted >', CODE, 'half alone: ' + CODE.split('#')[0], 'export KEY=' + KEY, 'Press Enter to retry.'].join('\n');

function withPane(screen) {
  const calls = [];
  connect.setRunner((file, args) => {
    calls.push(args);
    return args.includes('capture-pane') ? { ok: true, stdout: screen, stderr: '' } : { ok: true, stdout: '', stderr: '' };
  });
  return calls;
}
test.afterEach(() => connect.setRunner(null));

test('the tmux host answers the screen with a typed code and a key replaced', async () => {
  const host = connect.tmuxSigninHost;
  const calls = withPane(SCREEN);
  await host.open({ claudeBin: '/x/claude', launchDir: null, needsLogin: true, noOpener: false });
  /* CONTROL, the old path: what tmux itself hands back holds both. This is exactly what capture() used to answer. */
  assert.ok(SCREEN.includes(CODE) && SCREEN.includes(KEY));
  const before = await host.capture();
  assert.ok(before.stdout.includes(CODE), 'CONTROL: before the code is typed nothing knows it, so it is not looked for');
  assert.ok(!before.stdout.includes(KEY) && before.stdout.includes('sk-ant-[redacted]'), 'a key on the screen was answered: ' + before.stdout);

  const sent = await host.sendCode(CODE);
  assert.equal(sent.ok, true);
  assert.ok(calls.some((a) => a.includes('send-keys') && a.includes(CODE)), 'CONTROL: the code itself was typed, whole');
  const after = await host.capture();
  assert.equal(after.ok, true);
  assert.ok(!after.stdout.includes(CODE), 'the typed code was answered: ' + after.stdout);
  assert.ok(!after.stdout.includes(CODE.split('#')[0]) && !after.stdout.includes(CODE.split('#')[1]), 'half of the typed code was answered');
  assert.ok(!after.stdout.includes(KEY));
  assert.ok(after.stdout.includes('[redacted code]') && after.stdout.includes('Press Enter to retry.'), 'CONTROL: the rest of the screen is as it was');
  assert.ok(!connect.tailOf(after.stdout).includes(CODE) && !connect.tailOf(after.stdout).includes(KEY), 'the kept last lines hold neither');
  assert.ok(connect.tailOf(SCREEN).includes(CODE) && connect.tailOf(SCREEN).includes(KEY), 'CONTROL: the same last lines of the uncleaned screen hold both');
});

test('a new sign-in window forgets the last one\'s code', async () => {
  const host = connect.tmuxSigninHost;
  withPane(SCREEN);
  await host.open({ claudeBin: '/x/claude', launchDir: null, needsLogin: true, noOpener: false });
  await host.sendCode(CODE);
  assert.ok(!(await host.capture()).stdout.includes(CODE), 'CONTROL: cleaned while this window is open');
  await host.open({ claudeBin: '/x/claude', launchDir: null, needsLogin: true, noOpener: false });
  assert.ok((await host.capture()).stdout.includes(CODE), 'a code from an earlier window is still being looked for');
});

test('both hosts clean with the one function', () => {
  assert.equal(win32signin.cleanCaptured(SCREEN, win32signin.sentFragmentsOf(CODE)).includes(CODE), false);
  assert.equal(win32signin.cleanCaptured(win32signin.cleanCaptured(SCREEN, [CODE]), [CODE]), win32signin.cleanCaptured(SCREEN, [CODE]), 'cleaning twice changed the text');
  const src = require('node:fs').readFileSync(require.resolve('./connect'), 'utf8');
  assert.equal((src.match(/cleanCaptured\(/g) || []).length, 1, 'connect.js cleans in more or fewer places than its one capture()');
  assert.doesNotMatch(src, /sk-ant-\[redacted\]|\[redacted code\]/, 'connect.js carries its own copy of the replacement text');
});
