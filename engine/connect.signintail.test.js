'use strict';
/* The sign-in screen's last lines are cleaned the same way on every platform.
 *
 * The driver keeps the last lines of the sign-in screen when a sign-in gets stuck (tailOf(cap.stdout)) and the board
 * shows them. The kept lines go through win32signin.cleanCaptured on every platform, where they are stored and where
 * they are answered. The tmux capture itself stays as it is: the driver reads a wrapped link out of it.
 */
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits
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
const OPEN = { claudeBin: '/x/claude', launchDir: null, needsLogin: true, noOpener: false };
test.afterEach(() => connect.setRunner(null));

test('the last lines kept and answered hold neither a typed code nor a key, on the tmux host', async () => {
  const host = connect.tmuxSigninHost;
  const calls = withPane(SCREEN);
  await host.open(OPEN);
  const raw = connect.tailOf((await host.capture()).stdout);
  assert.ok(raw.includes(CODE) && raw.includes(KEY), 'CONTROL: the uncleaned last lines hold both, so the assertions below can fail');
  const early = connect.stuckTail(raw);
  assert.ok(early.includes(CODE), 'CONTROL: before the code is typed nothing knows it, so it is not looked for');
  assert.ok(!early.includes(KEY) && early.includes('sk-ant-[redacted]'), 'a key is still in the cleaned lines: ' + early);

  assert.equal((await host.sendCode(CODE)).ok, true);
  assert.ok(calls.some((a) => a.includes('send-keys') && a.includes(CODE)), 'CONTROL: the code itself was typed, whole');
  const kept = connect.stuckTail(connect.tailOf((await host.capture()).stdout));
  assert.ok(!kept.includes(CODE), 'the typed code is still in the cleaned lines: ' + kept);
  assert.ok(!kept.includes(CODE.split('#')[0]) && !kept.includes(CODE.split('#')[1]), 'half of the typed code is still in the cleaned lines');
  assert.ok(!kept.includes(KEY));
  assert.ok(kept.includes('[redacted code]') && kept.includes('Press Enter to retry.'), 'CONTROL: the rest is as it was');

  /* What publicView answers is cleaned again on the way out. */
  const view = connect.publicView({ phase: 'stuck', because: 'x', tail: raw });
  assert.ok(!view.tail.includes(CODE) && !view.tail.includes(KEY), 'publicView did not clean its tail: ' + view.tail);
  assert.equal(connect.publicView({ phase: 'stuck', because: 'x', tail: null }).tail, null);
  assert.equal(connect.publicView({ phase: 'stuck', because: 'x', tail: 'it stopped without saying why' }).tail, 'it stopped without saying why', 'CONTROL: an ordinary sentence is untouched');
});

test('the tmux capture is answered as it is, so a wrapped sign-in link is still read whole after its code is typed', async () => {
  /* The pasted code's second half IS the link's state value. With the screen cleaned at capture, a state that sits
     whole on a continuation line was replaced and the link came back cut short (review 1). */
  const state = 'Fm9qWztZHDP1s7Hquwdb2xijzGuvcNOk5GiLpHrX4sU';
  const link = ['https://claude.com/cai/oauth/authorize?code=true&client_id=9d1c250a&response_type=code&scope=user%3', 'Ainference&code_challenge=rBQJOjK7flitOKUq&code_challenge_method=S256', '&state=' + state];
  const screen = [" Browser didn't open? Use the url below to sign in (c to copy)", ...link, ' Paste code here if prompted >'].join('\n');
  const host = connect.tmuxSigninHost;
  withPane(screen);
  await host.open(OPEN);
  const whole = connect.extractOauthUrl((await host.capture()).stdout);
  assert.equal(whole, link.join(''), 'CONTROL: the link is read whole before any code is typed');
  await host.sendCode('authcodeQ7w8E9r0T1y2#' + state);
  assert.equal(connect.extractOauthUrl((await host.capture()).stdout), whole, 'typing the code changed the link the driver reads');
  assert.ok(!connect.stuckTail(screen).includes(state), 'CONTROL: the same code IS cleaned out of the lines kept for the board');
});

test('a new sign-in window forgets the last one\'s code', async () => {
  const host = connect.tmuxSigninHost;
  withPane(SCREEN);
  await host.open(OPEN);
  await host.sendCode(CODE);
  assert.ok(!connect.stuckTail(SCREEN).includes(CODE), 'CONTROL: cleaned while this window is open');
  await host.open(OPEN);
  assert.ok(connect.stuckTail(SCREEN).includes(CODE), 'a code from an earlier window is still being looked for');
});

test('one cleaning function, and the stuck record is stored through it', () => {
  assert.equal(win32signin.cleanCaptured(SCREEN, win32signin.sentFragmentsOf(CODE)).includes(CODE), false);
  assert.equal(win32signin.cleanCaptured(win32signin.cleanCaptured(SCREEN, [CODE]), [CODE]), win32signin.cleanCaptured(SCREEN, [CODE]), 'cleaning twice changed the text');
  const src = require('node:fs').readFileSync(require.resolve('./connect'), 'utf8');
  assert.doesNotMatch(src, /sk-ant-\[redacted\]|\[redacted code\]/, 'connect.js carries its own copy of the replacement text');
  assert.match(src, /\n  tail = stuckTail\(tail\);[^\n]*\n  writeState\(\{ phase: PHASE\.STUCK, because, tail: tail \|\| null,/, 'the stuck record no longer stores its last lines through stuckTail');
  /* Every line of code that sets a `tail` field is one of the three known ones: answered through stuckTail, stored
     through stuckTail, or the classifier's own (which only ever goes to becomeStuck). A new one must be added here. */
  const setters = src.split('\n').filter((l) => /\btail\s*:/.test(l) && !/^\s*(\*|\/\/|\/\*)/.test(l)).map((l) => l.trim());
  const known = [/^tail: stuckTail\(s\.tail\),$/, /^writeState\(\{ phase: PHASE\.STUCK, because, tail: tail \|\| null,/, /^return \{ kind: 'unknown', tail: tailOf\(t\) \};$/];
  assert.deepEqual(setters.filter((l) => !known.some((re) => re.test(l))), [], 'a tail is set somewhere new: clean it with stuckTail, then list it here');
  assert.equal(setters.length, 3, 'CONTROL: the three setters were found');
});
