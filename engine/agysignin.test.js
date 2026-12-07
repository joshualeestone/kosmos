'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* #3998: the hidden Antigravity sign-in, driven end to end through a REAL tmux (on a private socket)
   against test-support/fake-agy-signin.sh, which prints agy 1.2.11's screens in the same words and
   logs every key it was sent. Nothing here reaches Google or the person's own agy. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { eventually } = require('../test-support/eventually');

const FAKE = path.join(__dirname, '..', 'test-support', 'fake-agy-signin.sh');
function findTmux() {
  for (const p of [process.env.AGENT_WORKFORCE_TMUX_BIN, '/opt/homebrew/bin/tmux', '/usr/local/bin/tmux', '/usr/bin/tmux']) {
    if (p && fs.existsSync(p)) return p;
  }
  try { return execFileSync('/bin/sh', ['-c', 'command -v tmux'], { encoding: 'utf8' }).trim() || null; } catch { return null; }
}
const TMUX = findTmux();
/* Every temp folder a test makes is removed when the file ends (round 28: they piled up per run). */
const MADE = [];
function tmpRoot(prefix) { const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix)); MADE.push(d); return d; }
test.after(() => { for (const d of MADE) { try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* gone */ } } });
const skip = TMUX ? false : 'no tmux on this machine (CI installs it in test.yml)';

function setup(flow) {
  const dir = tmpRoot('agy-signin-test-');
  const log = path.join(dir, 'fake.log');
  process.env.AGENT_WORKFORCE_TMUX_BIN = TMUX;
  process.env.AGENT_WORKFORCE_AGY_SIGNIN_SOCKET = 'kosmos-agy-signin-test-' + process.pid + '-' + flow;
  const signin = require('./agysignin');
  signin.resetForTests();
  // These tests drive a real tmux on a private socket on purpose: open the live-execution gate for them.
  require('./live-execution').allowLiveExecution();
  // The fake reads its settings from the environment the tmux server hands it: a wrapper script
  // carries them, since tmux does not pass the test's own environment to a new session.
  const wrapper = path.join(dir, 'agy');
  fs.writeFileSync(wrapper, '#!/bin/bash\nexport FAKE_AGY_LOG=' + JSON.stringify(log) + '\nexport FAKE_AGY_FLOW=' + flow
    + (flow === 'wrong-folder' ? '\nexport FAKE_AGY_TRUST_DIR=' + JSON.stringify(os.homedir()) : '')
    + '\nexec /bin/bash ' + JSON.stringify(FAKE) + '\n', { mode: 0o755 });
  signin.setForTests({
    agyBin: () => ({ installed: true, bin: wrapper }),
    folderRoot: () => dir,
    confirmSignedIn: async () => ({ signedIn: fs.existsSync(log) && /(^|\n)ready\n/.test(fs.readFileSync(log, 'utf8')) }),
  });
  const cleanup = () => {
    try { execFileSync(TMUX, ['-L', process.env.AGENT_WORKFORCE_AGY_SIGNIN_SOCKET, 'kill-server'], { stdio: 'ignore' }); } catch { /* none */ }
    signin.resetForTests();
    require('./live-execution').resetForTests();
    fs.rmSync(dir, { recursive: true, force: true });
  };
  return { signin, dir, log, cleanup, logText: () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '') };
}
// #5727: delegate to the shared load-aware poll helper. At scale 1 this is equivalent to the
// old `while (Date.now() < end)` loop (200ms step, resolves when fn() is truthy, fails at ms),
// with one difference: eventually probes once more past the deadline, so a success landing
// within one step after ms passes instead of failing. That is strictly MORE lenient, never
// stricter, so no assertion is weakened. The old 'waiting for <what>' detail is preserved
// through describe; under load the deadline scales with the box's load-per-core.
async function until(fn, ms = 20000, what = 'the condition') {
  return eventually(fn, (v) => v, {
    timeoutMs: ms,
    stepMs: 200,
    describe: () => 'waiting for ' + what,
  });
}

test('#3998: the whole sign-in runs hidden: menu, code from Kosmos, colour, terms left UNTICKED, own folder trusted', { skip }, async () => {
  const t = setup('normal');
  try {
    const started = t.signin.start();
    assert.equal(started.ok, true);
    assert.match(started.id, /^[0-9a-f]{16}$/, 'a sign-in names itself so a screen can say which one it means');
    await until(() => t.signin.status().state === 'code', 15000, 'the code step');
    assert.match(t.signin.status().url, /^https:\/\/accounts\.google\.com\/o\/oauth2\/auth\?/, 'the sign-in address was not picked up');
    assert.match(t.logText(), /^menu:Enter$/m, 'Google OAuth was not chosen');
    // A code that is not one is refused before anything is typed.
    assert.equal(t.signin.code('rm -rf ~; echo', started.id).ok, false);
    assert.deepEqual(t.signin.code('4/0AXlqoi78ZmW2ZEDHmXTxfTTbEqk1iq3YSD1LPLn9DJBTH8v-TZgGLs9n', started.id), { ok: true });
    // #4960: the terms wait for the person, with the box as agy has it (ticked) and its two links.
    await until(() => t.signin.status().state === 'terms', 25000, 'the terms to be shown');
    assert.deepEqual(t.signin.status().terms, { dataUse: true, termsUrl: 'https://antigravity.google/terms', privacyUrl: 'https://policies.google.com/privacy' });
    assert.doesNotMatch(t.logText(), /^terms:/m, 'a key went to the terms before the person answered');
    assert.deepEqual(t.signin.agree(started.id, { dataUse: false }), { ok: true });
    await until(() => t.signin.status().state === 'done', 25000, 'the sign-in to finish');
    const log = t.logText();
    assert.match(log, /^code:4\/0AXlqoi78ZmW2ZEDHmXTxfTTbEqk1iq3YSD1LPLn9DJBTH8v-TZgGLs9n$/m, 'the code did not reach agy intact');
    assert.match(log, /^theme:Enter$/m);
    assert.doesNotMatch(log, /terms:Space/, 'Kosmos pressed Space on the terms (that ticks the data-sharing box)');
    assert.deepEqual(log.split('\n').filter((l) => l.startsWith('terms:')), ['terms:Enter', 'terms:Down', 'terms:Right', 'terms:Enter'], 'the terms were not driven as measured');
    assert.doesNotMatch(log, /terms:went-back/, 'Enter on "Previous" went back a step');
    assert.match(log, /^datashare:0$/m, 'the optional data sharing was ticked for the person');
    assert.match(log, /^trust:Enter$/m, 'its own sign-in folder was not trusted');
    assert.match(log, /^ready$/m);
    // The hidden session is closed once signed in.
    assert.throws(() => execFileSync(TMUX, ['-L', process.env.AGENT_WORKFORCE_AGY_SIGNIN_SOCKET, 'has-session', '-t', t.signin.SESSION], { stdio: 'ignore' }));
  } finally { t.cleanup(); }
});

test('#3998: agy asking to trust any folder but Kosmos\'s own is left to the person, untrusted', { skip }, async () => {
  const t = setup('wrong-folder');
  try {
    const { id } = t.signin.start();
    await until(() => t.signin.status().state === 'code', 15000, 'the code step');
    t.signin.code('4/0AXlqoi78ZmW2ZEDHmXTxfTTbEqk1iq3YSD1LPLn9DJBTH8v-TZgGLs9n', id);
    await until(() => t.signin.status().state === 'terms', 25000, 'the terms');
    t.signin.agree(id, { dataUse: false });
    await until(() => t.signin.status().state === 'stuck', 25000, 'the refusal');
    assert.match(t.signin.status().because, /trust a folder Kosmos did not choose/);
    assert.doesNotMatch(t.logText(), /^trust:/m, 'Kosmos answered the trust question for the home folder');
  } finally { t.cleanup(); }
});

test('#3998: a screen Kosmos does not recognise is shown, not guessed at', { skip }, async () => {
  const t = setup('strange');
  const opened = [];
  t.signin.setForTests({ openFile: (file, done) => { opened.push(file); done(null); } });
  try {
    const { id } = t.signin.start();
    await until(() => t.signin.status().state === 'stuck', 20000, 'the stuck state');
    assert.match(t.signin.status().because, /does not recognise/);
    const r = await t.signin.show(id);
    assert.deepEqual(r, { ok: true });
    assert.equal(opened.length, 1);
    const script = fs.readFileSync(opened[0], 'utf8');
    assert.match(script, / attach -t agy-signin\n$/, 'the window does not attach to the hidden session');
    assert.match(script, new RegExp("-L '" + process.env.AGENT_WORKFORCE_AGY_SIGNIN_SOCKET + "' "), 'the window attaches to some other tmux (the socket is quoted)');
  } finally { t.cleanup(); }
});

test('#3998: the screen words match, and the helpers read agy\'s screens as it draws them', () => {
  const s = require('./agysignin');
  assert.equal(s.urlFrom('If not:\nhttps://accounts.google.com/o/oauth2/auth?a=1&b=2\n\n(1-20 of 24 lines)'), 'https://accounts.google.com/o/oauth2/auth?a=1&b=2');
  assert.equal(s.urlFrom('no address here'), null);
  assert.equal(s.markedLine('  Previous\n> [Done]\n'), '> [Done]');
  assert.equal(s.trustFolder('Accessing workspace:\n\n/Users/joshua\n\nDo you trust the contents of this project?'), '/Users/joshua');
  assert.ok(s.CODE_RE.test('4/0AXlqoi78ZmW2ZEDHmXTxfTTbEqk1iq3YSD1LPLn9DJBTH8v-TZgGLs9n0D2EE1ufNL-RlQ'));
  for (const bad of ['', 'short', 'has space in it ok', 'semi;colon0123456789', '$(whoami)0123456789']) assert.equal(s.CODE_RE.test(bad), false, bad);
  // The fake prints the same words the engine looks for (so the end-to-end tests are about agy's screens).
  const fake = fs.readFileSync(FAKE, 'utf8');
  for (const [name, re] of Object.entries(s.SCREENS)) assert.ok(re.test(fake), 'the fake agy does not draw the ' + name + ' screen');
});

test('#3998: a check that answers after its sign-in was stopped and restarted never touches the new one', async () => {
  const s = require('./agysignin');
  s.resetForTests();
  let release;
  const gate = new Promise((r) => { release = r; });
  const killed = [];
  let screenNow = 'Your browser should open automatically. If not:\n\nPaste the authorization code:\n';
  s.setForTests({
    agyBin: () => ({ installed: true, bin: '/bin/true' }),
    folderRoot: () => tmpRoot('agy-stale-'),
    tmux: (args) => { if (args[0] === 'capture-pane') return screenNow; if (args[0] === 'kill-session') killed.push(args.join(' ')); return ''; },
    confirmSignedIn: () => gate,   // the FIRST session's check hangs until released
  });
  try {
    const first = s.start();
    assert.equal(first.ok, true);
    s.tickForTests();              // the code screen
    assert.equal(s.code('4/0AXlqoi78ZmW2ZEDHmXTxfTTbEqk1iq3YSD1LPLn9DJBTH8v', first.id).ok, true);   // a code went in
    screenNow = null;
    s.tickForTests();              // gone once: a hiccup, not yet an exit (round 13)
    s.tickForTests();              // gone twice: its check starts and waits
    s.stop(first.id);              // the person stops it...
    assert.equal(s.start().ok, true);   // ...and signs in again
    s.setForTests({ confirmSignedIn: async () => ({ signedIn: null }) });
    const killsBefore = killed.length;
    release({ signedIn: false });  // the OLD check answers now
    await new Promise((r) => setImmediate(r));
    assert.equal(s.status().state, 'starting', 'a stale answer ended the new sign-in');
    assert.equal(killed.length, killsBefore, 'a stale answer killed the new session');
  } finally { s.resetForTests(); }
});

test('#3998: a recognised screen that does not move on becomes stuck (a changed default is shown, not waited on for half an hour)', () => {
  const s = require('./agysignin');
  s.resetForTests();
  let t0 = 1000000;
  const sent = [];
  s.setForTests({
    agyBin: () => ({ installed: true, bin: '/bin/true' }),
    folderRoot: () => tmpRoot('agy-t-'),
    now: () => t0,
    // The menu with the cursor NOT on Google OAuth: Kosmos must not press Enter, and must not wait forever.
    tmux: (args) => { if (args[0] === 'capture-pane') return 'Select login method:\n  1. Google OAuth\n> 2. Use a Google Cloud project\n'; if (args[0] === 'send-keys') sent.push(args.slice(3).join(' ')); return ''; },
  });
  try {
    s.start();
    s.tickForTests();
    t0 += 10000; s.tickForTests();
    assert.notEqual(s.status().state, 'stuck', 'CONTROL: not stuck after 10 s');
    t0 += 15000; s.tickForTests();
    assert.equal(s.status().state, 'stuck', 'a menu that never moved on was never shown');
    assert.deepEqual(sent, [], 'Kosmos pressed a key on a menu whose choice was not Google OAuth');
  } finally { s.resetForTests(); }
});

/* ---- the round-2 review's cases, on a scripted screen (no tmux) ---------------------------- */
function scripted(s, first) {
  const st = { screen: first, sent: [], killed: 0, t: 1000000, checks: 0, answer: { signedIn: null }, captureThrows: null, hasSession: true };
  const root = tmpRoot('agy-scripted-');   // its own folder, never a shared one
  st.root = root;
  s.resetForTests();
  s.setForTests({
    agyBin: () => ({ installed: true, bin: '/bin/true' }),
    folderRoot: () => root,
    now: () => st.t,
    tickMs: 3600000,   // only the test's own ticks run (round 24: a real 1 s tick between them made counts flaky)
    confirmSignedIn: async () => { st.checks += 1; return st.answer; },
    tmux: (args) => {
      if (args[0] === 'capture-pane') { if (st.captureThrows) throw st.captureThrows; return st.screen; }
      if (args[0] === 'has-session') { if (!st.hasSession) { const e = new Error('no session'); e.status = 1; throw e; } return ''; }
      if (args[0] === 'send-keys') st.sent.push(args.slice(3).join(' '));
      if (args[0] === 'kill-session') st.killed += 1;
      return '';
    },
  });
  return st;
}
const settle = () => new Promise((r) => setImmediate(r));
/* The kills a start's own clean-up makes: one on a Mac, none on Windows, where tmuxsignin.endSession returns before
   it kills (the terminal sign-ins do not run there). A count above this is a session killed by something else. */
const START_KILLS = process.platform === 'win32' ? 0 : 1;
/* agy 1.2.11's terms (each item on its own line), kept for the Down path. */
const TERMS = (marked) => 'Terms of Service & Data Use\n\n' + ['[ ] Yes, I agree', 'Previous', '[Done]']
  .map((l) => (l === marked ? '> ' : '  ') + l).join('\n') + '\n';
/* #4960: agy 1.2.12/1.2.14's terms, as MEASURED (capture-pane -p -J): the box focused and ticked at first, the buttons
   on one row, the selected one unbracketed with its ">" mid-line. */
const TERMS2 = ({ box = 'x', focus = 'box' } = {}) => 'Terms of Service & Data Use\n'
  + 'AI coding agents are known to have certain security risks, including autonomous code execution, data exfiltration,\n'
  + '------------------------------------------------------------------------------------------------------------------------\n'
  + (focus === 'box' ? '  > ' : '    ') + '[' + box + '] Yes, I agree to help improve Antigravity CLI by allowing                                \n'
  + '      Google to collect and use my Interactions data,                                           \n'
  + '      Links:                                                                                    \n'
  + '      - Terms of Service: https://antigravity.google/terms                                      \n'
  + '      - Privacy Policy: https://policies.google.com/privacy                                     \n'
  + (focus === 'previous' ? '  >  Previous       [Done]\n' : focus === 'done' ? '    [Previous]    >  Done \n' : '    [Previous]      [Done]\n')
  + '  ↑/↓ Navigate · enter ' + (focus === 'box' ? 'Toggle' : 'Confirm') + ' \n';
/* The person's answer, as the panel sends it: one tick shows the terms (no key), then agree. */
function agreeOn(s, id, dataUse = false) {
  s.tickForTests();
  assert.equal(s.status().state, 'terms', 'precondition: the terms were not shown to the person');
  assert.deepEqual(s.agree(id, { dataUse }), { ok: true });
}

test('#3998 B2: after the setup, an unknown screen asks agy a few times at most, and stuck stays stuck', async () => {
  const s = require('./agysignin');
  const st = scripted(s, '');
  st.screen = 'Accessing workspace:\n\n' + path.join(st.root, 'agy-signin') + '\n\nDo you trust the contents of this project?\n\n> Yes, I trust this folder\n';
  try {
    s.start();
    s.tickForTests();                                   // trust (its own folder): Enter, the last setup screen (round 16)
    st.screen = 'something agy draws that Kosmos has never seen';
    const seen = [];
    for (let i = 0; i < 60; i++) { st.t += 1000; s.tickForTests(); await settle(); seen.push(s.status().state); }
    assert.ok(st.checks >= 1, 'CONTROL: agy was never asked (the screen after the setup is usually its ready screen)');
    assert.ok(st.checks <= s.MAX_CHECKS, 'agy was asked ' + st.checks + ' times: each one is a prompt on the person\'s subscription');
    const first = seen.indexOf('stuck');
    assert.ok(first >= 0, 'never became stuck');
    assert.deepEqual(seen.slice(first).filter((x) => x !== 'stuck'), [], 'stuck flipped back by itself: ' + seen.join(','));
  } finally { s.resetForTests(); }
});

test('#3998 W1/W2 (#4960): the terms get each key once, and a missing Done is shown, not ended', async () => {
  const s = require('./agysignin');
  const st = scripted(s, TERMS2({ focus: 'previous' }));
  try {
    const { id } = s.start();
    agreeOn(s, id, true);
    s.tickForTests(); s.tickForTests(); s.tickForTests();     // the marker has not moved yet
    assert.deepEqual(st.sent, ['Right'], 'a second Right went out before the first one landed');
    st.screen = TERMS2({ focus: 'done' });
    s.tickForTests(); s.tickForTests(); s.tickForTests();
    assert.deepEqual(st.sent, ['Right', 'Enter'], 'Enter went out more than once on Done (a slow redraw carries it onto the trust question)');
    assert.doesNotMatch(st.sent.join(' '), /Space/, 'Space ticks the optional data-sharing box');
    // A terms screen whose Done never comes under the marker:
    const st2 = scripted(s, TERMS2({ focus: 'previous' }));
    const again = s.start();
    agreeOn(s, again.id, true);
    const marks = ['box', 'previous', 'box', 'previous', 'box', 'previous', 'box', 'previous'];
    for (const m of marks) { st2.screen = TERMS2({ focus: m }); s.tickForTests(); }
    assert.equal(s.status().state, 'stuck');
    assert.match(s.status().because, /Done button/);
    assert.equal(st2.killed, START_KILLS, 'the session was killed (only the start\'s own clean-up may kill one), so Show had nothing to show');
    s.setForTests({ openFile: (f, done) => done(null) });
    assert.deepEqual(await s.show(again.id), { ok: true }, 'Show did nothing on a stuck terms screen');
    assert.equal(id === again.id, false);
  } finally { s.resetForTests(); }
});

test('#3998 W3: a code agy did not take goes back to asking for one', () => {
  const s = require('./agysignin');
  const CODE = 'Your browser should open automatically. If not:\n\nhttps://accounts.google.com/o/oauth2/auth?x=1\n\nPaste the authorization code:\n';
  const st = scripted(s, CODE);
  try {
    const { id } = s.start();
    s.tickForTests();
    assert.equal(s.status().state, 'code');
    assert.equal(s.code('4/0AXlqoi78ZmW2ZEDHmXTxfTTbEqk1iq3YSD1LPLn9DJBTH8v', id).ok, true);
    st.t += 5000; s.tickForTests();
    assert.equal(s.status().state, 'checking', 'CONTROL: a code is given a moment before it counts as refused');
    st.t += 16000; s.tickForTests();
    assert.equal(s.status().state, 'code', 'a refused code left the panel checking for half an hour');
    assert.match(s.status().because, /did not take that code/);
    assert.equal(s.code('4/0AXlqoi78ZmW2ZEDHmXTxfTTbEqk1iq3YSD1LPLn9DJBTH8v', id).ok, true, 'a second code could not be pasted');
  } finally { s.resetForTests(); }
});

test('#3998 W4: a Stop while agy is asked (after it exited) stays stopped', async () => {
  const s = require('./agysignin');
  const st = scripted(s, '');
  st.screen = 'Accessing workspace:\n\n' + path.join(st.root, 'agy-signin') + '\n\nDo you trust the contents of this project?\n\n> Yes, I trust this folder\n';
  st.answer = { signedIn: true };
  try {
    const { id } = s.start();
    s.tickForTests();                 // trust (its own folder): Enter, the last setup screen
    st.hasSession = false; st.captureThrows = new Error('gone');
    s.tickForTests();                 // gone once: not yet
    s.tickForTests();                 // gone twice: agy is asked (on the next turn)
    s.stop(id);                       // ...and the person stops it meanwhile
    await settle();
    assert.equal(st.checks, 1, 'CONTROL: agy was asked (after the setup, it may have signed in)');
    assert.equal(s.status().state, 'stopped', 'the answer overwrote the person\'s Stop');
  } finally { s.resetForTests(); }
});

test('#3998 round 19: agy exiting before its setup finished ends failed without asking, even when it would say signed in', async () => {
  const s = require('./agysignin');
  const st = scripted(s, 'Your browser should open automatically. If not:\n\nhttps://accounts.google.com/o/oauth2/auth?x=1\n\nPaste the authorization code:\n');
  st.answer = { signedIn: true };
  try {
    const { id } = s.start();
    s.tickForTests();
    assert.equal(s.code('4/0AXlqoi78ZmW2ZEDHmXTxfTTbEqk1iq3YSD1LPLn9DJBTH8v', id).ok, true);
    st.hasSession = false; st.captureThrows = new Error('gone');
    s.tickForTests(); s.tickForTests(); await settle();
    assert.equal(st.checks, 0, 'agy was asked after it exited mid-setup: a yes would end it done with the setup unfinished');
    assert.equal(s.status().state, 'failed');
    assert.match(s.status().because, /setup finished/);
  } finally { s.resetForTests(); }
});

test('#3998 round 19: back at the menu after the trust step, the step starts over, so an exit then is not read as after the setup', async () => {
  const s = require('./agysignin');
  const st = scripted(s, '');
  st.screen = 'Accessing workspace:\n\n' + path.join(st.root, 'agy-signin') + '\n\nDo you trust the contents of this project?\n\n> Yes, I trust this folder\n';
  st.answer = { signedIn: true };
  try {
    s.start();
    s.tickForTests();                 // trust: Enter (step = trust)
    /* Back at the menu with the marker NOT on Google OAuth, so no Enter re-sets the step: only the
       round-19 reset keeps the stale 'trust' from counting. */
    st.screen = 'Select login method:\n  1. Google OAuth\n> 2. Use a Google Cloud project\n';
    s.tickForTests();                 // back at the menu
    st.hasSession = false; st.captureThrows = new Error('gone');
    s.tickForTests(); s.tickForTests(); await settle();
    assert.equal(st.checks, 0, 'a stale trust step made an exit at the menu look like one after the setup');
    assert.equal(s.status().state, 'failed');
  } finally { s.resetForTests(); }
});

test('#3998 W5: only a missing session is agy exiting; a slow tmux is tried again', async () => {
  const s = require('./agysignin');
  const st = scripted(s, 'x');
  try {
    s.start();
    const slow = new Error('spawnSync tmux ETIMEDOUT'); slow.code = 'ETIMEDOUT';
    st.captureThrows = slow;
    s.tickForTests(); await settle();
    assert.equal(st.checks, 0, 'a slow tmux was read as agy exiting');
    assert.equal(s.status().state, 'starting');
    st.captureThrows = new Error('can\'t find session'); st.hasSession = false;
    s.tickForTests(); await settle();
    assert.equal(s.status().state, 'starting', 'one missing reading ended the sign-in (round 13: twice in a row)');
    s.tickForTests(); await settle();
    assert.equal(s.status().state, 'failed', 'CONTROL: a session that is really gone ends the sign-in');
  } finally { s.resetForTests(); }
});

test('#3998 W6: a code, Show or Stop from an older sign-in never touches the current one', async () => {
  const s = require('./agysignin');
  scripted(s, 'Your browser should open automatically.\n');
  try {
    const old = s.start();
    const cur = s.start();
    s.tickForTests();
    assert.notEqual(old.id, cur.id);
    assert.equal(s.stop(old.id).ok, false);
    assert.equal(s.stop(undefined).ok, false);
    assert.equal(s.code('4/0AXlqoi78ZmW2ZEDHmXTxfTTbEqk1iq3YSD1LPLn9DJBTH8v', old.id).ok, false);
    assert.equal((await s.show(old.id)).ok, false);
    assert.equal(s.status().state, 'code', 'another tab\'s Stop ended this sign-in');
    assert.equal(s.stop(cur.id).ok, true, 'CONTROL: its own Stop works');
    assert.equal(s.status().state, 'stopped');
  } finally { s.resetForTests(); }
});

test('#3998 W7: Sign in again on an agy that is already signed in finishes, once agy says so', async () => {
  const s = require('./agysignin');
  const st = scripted(s, 'joshua@example.com (Antigravity Starter Quota) - Gemini 3.8 Flash (High)\n> \n');
  st.answer = { signedIn: true };
  try {
    s.start();
    s.tickForTests(); await settle();
    assert.equal(st.checks, 1, 'agy\'s own ready screen was not confirmed');
    assert.equal(s.status().state, 'done', 'an already signed-in agy was shown as stuck');
    // A first screen Kosmos does not know is NOT asked about (round 8: a signed-out check may open a
    // second Google page); after a moment it is shown instead.
    const st2 = scripted(s, 'agy 1.2.11 starting...');
    st2.answer = { signedIn: true };
    s.start();
    s.tickForTests(); await settle();
    st2.t += 9000; s.tickForTests(); await settle();
    assert.equal(st2.checks, 0, 'agy was asked before it had drawn a screen Kosmos knows');
    assert.equal(s.status().state, 'stuck');
  } finally { s.resetForTests(); }
});

test('#3998 C3: with the live-execution gate closed, a start that would run tmux for real throws in a test', () => {
  const s = require('./agysignin');
  s.resetForTests();
  require('./live-execution').resetForTests();
  s.setForTests({ agyBin: () => ({ installed: true, bin: '/bin/true' }), folderRoot: () => tmpRoot('agy-t-') });
  try {
    assert.throws(() => s.start(), /for real inside a test/);
    assert.equal(s.status().state, 'idle');
  } finally { s.resetForTests(); }
});

test('#3998 round 3: a key tmux could not send never throws out of the loop; it is pressed again, and five in a row show the window', () => {
  const s = require('./agysignin');
  const st = scripted(s, 'Choose your color scheme\n> terminal\n');
  let failing = 1;
  const real = st;
  s.setForTests({ tmux: (args) => {
    if (args[0] === 'capture-pane') return real.screen;
    // A spawn failure (EAGAIN): the key provably never went out, so it is pressed again (round 14).
    if (args[0] === 'send-keys') { if (failing > 0) { failing -= 1; const e = new Error('spawnSync tmux EAGAIN'); e.code = 'EAGAIN'; throw e; } real.sent.push(args.slice(3).join(' ')); }
    return '';
  } });
  try {
    s.start();
    assert.doesNotThrow(() => s.tickForTests(), 'a failed send-keys escaped the timer (it would take the board down)');
    assert.deepEqual(real.sent, [], 'CONTROL: the first press really failed');
    s.tickForTests();
    assert.deepEqual(real.sent, ['Enter'], 'the key that did not go out was never pressed again');
    s.tickForTests();
    assert.deepEqual(real.sent, ['Enter'], 'pressed twice once it went out');
    // A screen whose keys never go out: shown, not retried forever.
    const st2 = scripted(s, 'Choose your color scheme\n> terminal\n');
    s.setForTests({ tmux: (args) => { if (args[0] === 'capture-pane') return st2.screen; if (args[0] === 'send-keys') throw new Error('no server'); return ''; } });
    s.start();
    for (let i = 0; i < s.MAX_KEY_FAILURES - 1; i++) s.tickForTests();
    assert.notEqual(s.status().state, 'stuck', 'CONTROL: not stuck before the limit');
    s.tickForTests();
    assert.equal(s.status().state, 'stuck');
    assert.match(s.status().because, /could not reach/);
  } finally { s.resetForTests(); }
});

/* ---- review round 4 ---------------------------------------------------------------------- */
const CODE_SCREEN = 'Your browser should open automatically. If not:\n\nhttps://accounts.google.com/o/oauth2/auth?x=1\n\nPaste the authorization code:\n';
const CODE = '4/0AXlqoi78ZmW2ZEDHmXTxfTTbEqk1iq3YSD1LPLn9DJBTH8v';

test('#3998 round 4: a code is typed only while agy\'s code prompt is on the screen right now', () => {
  const s = require('./agysignin');
  const st = scripted(s, CODE_SCREEN);
  try {
    const { id } = s.start();
    s.tickForTests();
    assert.equal(s.status().state, 'code');
    st.screen = 'Choose your color scheme\n> terminal\n';   // agy moved on; the state is a tick behind
    const r = s.code(CODE, id);
    assert.equal(r.ok, false, 'a code was typed onto the colour screen');
    assert.deepEqual(st.sent, [], 'keys went out');
    st.screen = CODE_SCREEN;
    assert.equal(s.code(CODE, id).ok, true, 'CONTROL: on the code screen it is typed');
    assert.ok(st.sent.some((k) => k.includes(CODE)));
  } finally { s.resetForTests(); }
});

test('#3998 round 4: once the window is shown, Kosmos presses nothing, and agy\'s ready screen still finishes it', async () => {
  const s = require('./agysignin');
  const st = scripted(s, 'something Kosmos does not know');
  st.answer = { signedIn: null };
  s.setForTests({ openFile: (f, done) => done(null) });
  try {
    const { id } = s.start();
    for (let i = 0; i < 12; i++) { st.t += 1000; s.tickForTests(); await settle(); }
    assert.equal(s.status().state, 'stuck');
    assert.deepEqual(await s.show(id), { ok: true });
    const before = st.sent.length;
    for (const scr of ['Select login method:\n> 1. Google OAuth\n', 'Choose your color scheme\n> terminal\n',
      'Terms of Service & Data Use\n> Previous\n  [Done]\n']) {
      st.screen = scr; st.t += 1000; s.tickForTests(); await settle();
    }
    assert.equal(st.sent.length, before, 'Kosmos pressed keys while the person was driving: ' + st.sent.slice(before).join(','));
    // Every ask is spent by now; agy's ready screen still earns one.
    st.checks = 0; st.answer = { signedIn: true };
    st.screen = 'j@example.com (Antigravity Starter Quota) - Gemini 3.8 Flash (High)\n> \n';
    st.t += 1000; s.tickForTests(); await settle();
    assert.equal(st.checks, 1, 'the ready screen was not confirmed');
    assert.equal(s.status().state, 'done', 'a sign-in the person finished by hand stayed stuck');
  } finally { s.resetForTests(); }
});

test('#3998 round 4: the screen drawn LAST wins over words an earlier screen left behind', () => {
  const s = require('./agysignin');
  assert.equal(s.screenOf('Select login method:\n> 1. Google OAuth\n\nTerms of Service & Data Use\n  Previous\n> [Done]\n'), 'terms');
  assert.equal(s.screenOf('Terms of Service & Data Use\n...\nSelect login method:\n'), 'menu', 'CONTROL: the other order');
  assert.equal(s.screenOf('nothing known'), null);
  assert.equal(s.markedLine('> 1. Google OAuth\n...\n  Previous\n> [Done]\n'), '> [Done]', 'the marker read was the old screen\'s');
});

test('#3998 round 4: the tmux socket name has its shape (one per macOS account since round 8)', () => {
  const s = require('./agysignin');
  const was = process.env.AGENT_WORKFORCE_AGY_SIGNIN_SOCKET;
  delete process.env.AGENT_WORKFORCE_AGY_SIGNIN_SOCKET;
  try {
    assert.match(s.socket(), /^kosmos-agy-signin-[0-9a-f]{10}$/);
  } finally { if (was !== undefined) process.env.AGENT_WORKFORCE_AGY_SIGNIN_SOCKET = was; }
});

test('#3998 round 5: once the window is shown, a code from another tab is refused, not typed', async () => {
  const s = require('./agysignin');
  const st = scripted(s, CODE_SCREEN);
  s.setForTests({ openFile: (f, done) => done(null) });
  try {
    const { id } = s.start();
    s.tickForTests();
    assert.equal(s.status().state, 'code');
    assert.deepEqual(await s.show(id), { ok: true });
    const r = s.code(CODE, id);
    assert.equal(r.ok, false);
    assert.match(r.because, /window is open now/);
    assert.deepEqual(st.sent, [], 'a code was typed into the window the person is driving');
  } finally { s.resetForTests(); }
});

/* ---- review round 6 ---------------------------------------------------------------------- */
test('#3998 round 6: after Show, a screen Kosmos does not know is still asked about (bounded), and a yes finishes', async () => {
  const s = require('./agysignin');
  const st = scripted(s, 'something Kosmos does not know');
  st.answer = { signedIn: null };
  s.setForTests({ openFile: (f, done) => done(new Error('open timed out')) });   // Terminal came up, open said no
  try {
    const { id } = s.start();
    for (let i = 0; i < 12; i++) { st.t += 1000; s.tickForTests(); await settle(); }
    await s.show(id);
    assert.equal(s.status().shown, true, 'a failed open left Kosmos free to press keys under the person');
    const before = st.sent.length;
    st.screen = 'Choose your color scheme\n> terminal\n'; st.t += 1000; s.tickForTests(); await settle();
    assert.equal(st.sent.length, before, 'Kosmos pressed a key after Show');
    // The person finishes; agy's line is not the one Kosmos knows as ready.
    st.checks = 0; st.answer = { signedIn: true };
    st.screen = 'j@example.com - Gemini Pro plan\n> \n';
    for (let i = 0; i < 12; i++) { st.t += 1000; s.tickForTests(); await settle(); if (s.status().state === 'done') break; }
    assert.equal(s.status().state, 'done', 'a sign-in finished by hand on an unfamiliar ready line was never confirmed');
    assert.ok(st.checks >= 1 && st.checks <= s.MAX_CHECKS);
  } finally { s.resetForTests(); }
});

test('#3998 round 6: between setup screens, an unknown frame is not asked about at once (a yes there would skip terms and trust)', async () => {
  const s = require('./agysignin');
  const st = scripted(s, 'Choose your color scheme\n> terminal\n');
  st.answer = { signedIn: true };
  try {
    s.start();
    s.tickForTests();                 // theme: Enter
    st.screen = '';                   // a blank redraw before the terms
    st.t += 1000; s.tickForTests(); await settle();
    assert.equal(st.checks, 0, 'agy was asked on a redraw between theme and terms');
    assert.notEqual(s.status().state, 'done');
    // CONTROL: after the LAST setup screen (trust), an unknown screen is asked about at once.
    const st2 = scripted(s, '');
    st2.screen = 'Accessing workspace:\n\n' + path.join(st2.root, 'agy-signin') + '\n\nDo you trust the contents of this project?\n\n> Yes, I trust this folder\n';
    st2.answer = { signedIn: true };
    s.start();   // makes its own sign-in folder under the scripted root
    s.tickForTests();
    assert.ok(st2.sent.includes('Enter'), 'CONTROL: the trust screen for its own folder was answered');
    st2.screen = 'something agy draws after the setup'; st2.t += 1000; s.tickForTests(); await settle();
    assert.equal(st2.checks, 1);
    assert.equal(s.status().state, 'done');
  } finally { s.resetForTests(); }
});

test('#3998 round 7: a Down that tmux could not send does not spend the terms screen\'s moves', () => {
  const s = require('./agysignin');
  const st = scripted(s, TERMS('Previous'));
  let fail = 3;
  s.setForTests({ tmux: (args) => {
    if (args[0] === 'capture-pane') return st.screen;
    if (args[0] === 'send-keys') { if (fail > 0) { fail -= 1; throw new Error('tmux busy'); } st.sent.push(args.slice(3).join(' ')); }
    return '';
  } });
  try {
    const { id } = s.start();
    agreeOn(s, id);
    for (let i = 0; i < 3; i++) s.tickForTests();   // three hiccups
    s.tickForTests();                                // then it goes out
    assert.deepEqual(st.sent, ['Down'], 'CONTROL: one Down reached agy');
    st.screen = TERMS('[ ] Yes, I agree'); s.tickForTests();
    st.screen = TERMS('[Done]'); s.tickForTests();
    assert.deepEqual(st.sent, ['Down', 'Down', 'Enter'], 'the hiccups used up the moves before Done was reached');
    assert.notEqual(s.status().state, 'stuck');
  } finally { s.resetForTests(); }
});

test('#3998 round 7: a second refused code is counted, so the page can bring the cursor back again', () => {
  const s = require('./agysignin');
  const st = scripted(s, CODE_SCREEN);
  try {
    const { id } = s.start();
    s.tickForTests();
    s.code(CODE, id); st.t += 21000; s.tickForTests();
    assert.equal(s.status().refusals, 1);
    s.code(CODE, id); st.t += 21000; s.tickForTests();
    assert.equal(s.status().refusals, 2, 'a second refusal with the same words looked like the first');
  } finally { s.resetForTests(); }
});

/* ---- review round 8 ---------------------------------------------------------------------- */
test('#3998 round 8: the marker words must be the item the marker is on (a one-line button row)', () => {
  const s = require('./agysignin');
  const st = scripted(s, 'Terms of Service & Data Use\n\n  [ ] Yes, I agree\n> Previous    [Done]\n');
  try {
    const { id } = s.start();
    agreeOn(s, id);
    s.tickForTests();
    assert.ok(!st.sent.includes('Enter'), 'Enter was pressed on Previous because [Done] shared its line');
    assert.deepEqual(st.sent, ['Right'], 'CONTROL: it moved off Previous (along its row) instead');
  } finally { s.resetForTests(); }
});

test('#3998 round 8: a screen that keeps coming back is shown, not driven round for half an hour', () => {
  const s = require('./agysignin');
  const THEME = 'Choose your color scheme\n> terminal\n';
  const TERMS_BACK = 'Terms of Service & Data Use\n> [Done]\n';
  const st = scripted(s, THEME);
  try {
    s.start();
    for (let i = 0; i < 5; i++) { st.screen = THEME; s.tickForTests(); st.screen = TERMS_BACK; s.tickForTests(); }
    assert.equal(s.status().state, 'stuck', 'theme and terms looped without end');
    const presses = st.sent.length;
    st.screen = THEME; s.tickForTests(); st.screen = TERMS_BACK; s.tickForTests();
    assert.equal(st.sent.length, presses, 'keys kept going after it was shown as stuck');
  } finally { s.resetForTests(); }
});

test('#3998 round 8: the socket is this macOS account\'s, the same in every Kosmos on it', () => {
  const s = require('./agysignin');
  const was = process.env.AGENT_WORKFORCE_AGY_SIGNIN_SOCKET;
  const wasData = process.env.AGENT_WORKFORCE_DATA;
  delete process.env.AGENT_WORKFORCE_AGY_SIGNIN_SOCKET;
  try {
    const a = s.socket();
    process.env.AGENT_WORKFORCE_DATA = path.join(os.tmpdir(), 'another-kosmos');
    assert.equal(s.socket(), a, 'a second Kosmos on the same account named another socket (its old sign-in would be orphaned)');
    assert.match(a, /^kosmos-agy-signin-[0-9a-f]{10}$/);
  } finally {
    if (was !== undefined) process.env.AGENT_WORKFORCE_AGY_SIGNIN_SOCKET = was;
    if (wasData === undefined) delete process.env.AGENT_WORKFORCE_DATA; else process.env.AGENT_WORKFORCE_DATA = wasData;
  }
});

test('#3998 round 8: an unconfirmed ready screen says the sign-in could not be confirmed, not a strange step', async () => {
  const s = require('./agysignin');
  const st = scripted(s, 'j@example.com (Antigravity Starter Quota) - Gemini 3.8 Flash (High)\n> \n');
  st.answer = { signedIn: null };
  try {
    s.start();
    s.tickForTests(); await settle();
    assert.equal(s.status().state, 'stuck');
    assert.match(s.status().because, /could not confirm the sign-in/);
  } finally { s.resetForTests(); }
});

test('#3998 round 10: agy exiting before any code went in ends the sign-in without asking (no second Google page)', async () => {
  const s = require('./agysignin');
  const st = scripted(s, 'Select login method:\n> 1. Google OAuth\n');
  st.answer = { signedIn: false };
  try {
    s.start();
    s.tickForTests();
    st.hasSession = false; st.captureThrows = new Error('gone');
    s.tickForTests(); s.tickForTests(); await settle();
    assert.equal(st.checks, 0, 'a signed-out agy was asked (it may open a Google page of its own)');
    assert.equal(s.status().state, 'failed');
  } finally { s.resetForTests(); }
});

test('#3998 round 10: an unknown screen after the menu, before a code, is shown without asking', async () => {
  const s = require('./agysignin');
  const st = scripted(s, 'Select login method:\n> 1. Google OAuth\n');
  try {
    s.start();
    s.tickForTests();                       // the menu: a known screen, Enter
    st.screen = 'Something new after the menu';
    for (let i = 0; i < 12; i++) { st.t += 1000; s.tickForTests(); await settle(); }
    assert.equal(st.checks, 0, 'agy was asked before a code went in');
    assert.equal(s.status().state, 'stuck');
  } finally { s.resetForTests(); }
});

test('#3998 round 10: a window that failed to open is said, and can be asked for again', async () => {
  const s = require('./agysignin');
  const st = scripted(s, 'Something Kosmos does not know');
  const failed = Object.assign(new Error('open: no application'), { code: 1 });
  s.setForTests({ openFile: (f, done) => done(failed) });
  try {
    const { id } = s.start();
    for (let i = 0; i < 12; i++) { st.t += 1000; s.tickForTests(); await settle(); }
    const r = await s.show(id);
    assert.equal(r.ok, false);
    assert.equal(s.status().showFailed, true, 'a window that did not open was reported as open');
    assert.equal(s.status().shown, true, 'CONTROL: Kosmos still presses nothing (the safe way to be wrong)');
    s.setForTests({ openFile: (f, done) => done(null) });
    assert.equal((await s.show(id)).ok, true);
    assert.equal(s.status().showFailed, undefined, 'a window that did open still reads as failed');
  } finally { s.resetForTests(); }
});

test('#3998 round 10: a blank redraw does not count as a new screen (no second Enter)', () => {
  const s = require('./agysignin');
  const THEME = 'Choose your color scheme\n> terminal\n';
  const st = scripted(s, THEME);
  try {
    s.start();
    s.tickForTests();
    st.screen = '   \n'; s.tickForTests();
    st.screen = THEME; s.tickForTests();
    assert.deepEqual(st.sent, ['Enter'], 'the colour screen got a second Enter after a blank frame');
  } finally { s.resetForTests(); }
});

/* ---- review round 12 --------------------------------------------------------------------- */
test('#3998 round 12: a half-drawn frame does not re-arm a key (no second Enter onto the next screen)', () => {
  const s = require('./agysignin');
  const TERMS_DONE = TERMS('[Done]');
  const st = scripted(s, TERMS_DONE);
  try {
    const { id } = s.start();
    agreeOn(s, id);
    s.tickForTests();                                  // Enter on [Done]
    st.screen = 'Terms of Serv';                       // caught mid-redraw: matches no screen
    s.tickForTests();
    st.screen = TERMS_DONE;                            // captured once more before agy moves on
    s.tickForTests();
    assert.deepEqual(st.sent, ['Enter'], 'a second Enter went out and could answer the trust question unchecked');
    const THEME = 'Choose your color scheme\n> terminal\n';
    const st2 = scripted(s, THEME);
    s.start();
    s.tickForTests(); st2.screen = 'Choose your co'; s.tickForTests(); st2.screen = THEME; s.tickForTests();
    assert.deepEqual(st2.sent, ['Enter'], 'the colour screen got a second Enter after a partial frame');
  } finally { s.resetForTests(); }
});

test('#3998 round 12: a folder Kosmos did not choose is left to the person (shown), never trusted and never pressed', () => {
  const s = require('./agysignin');
  const st = scripted(s, 'Accessing workspace:\n\n/Users/someone\n\nDo you trust the contents of this project?\n\n> Yes, I trust this folder\n');
  try {
    s.start();
    s.tickForTests();
    assert.equal(s.status().state, 'stuck', 'a trust mismatch ended a sign-in Google may already have saved');
    assert.match(s.status().because, /left that question to you/);
    assert.deepEqual(st.sent, [], 'Kosmos answered the trust question for a folder it did not choose');
  } finally { s.resetForTests(); }
});

test('#3998 round 12: the folder is read without a box border, and "~" means the home folder', () => {
  const s = require('./agysignin');
  assert.equal(s.trustFolder('Accessing workspace:\n\n│ /Users/joshua/Kosmos │\n'), '/Users/joshua/Kosmos');
  assert.equal(s.trustFolder('Accessing workspace: ~/Kosmos\n'), path.join(os.homedir(), 'Kosmos'));
  assert.equal(s.trustFolder('Accessing workspace:\n\n/Users/joshua\n'), '/Users/joshua', 'CONTROL: a plain path reads as it is');
});

test('#3998 round 12: a code is typed after clearing agy\'s line (a half-sent earlier try is not doubled)', () => {
  const s = require('./agysignin');
  const st = scripted(s, CODE_SCREEN);
  try {
    const { id } = s.start();
    s.tickForTests();
    assert.equal(s.code(CODE, id).ok, true);
    assert.equal(st.sent[0], 'C-u', 'the line was not cleared before the code');
  } finally { s.resetForTests(); }
});

/* ---- review round 14 --------------------------------------------------------------------- */
test('#3998 round 14: a key whose send timed out is not pressed again (it may have gone out)', () => {
  const s = require('./agysignin');
  const st = scripted(s, TERMS('[Done]'));
  let failing = 1;
  s.setForTests({ tmux: (args) => {
    if (args[0] === 'capture-pane') return st.screen;
    if (args[0] === 'send-keys') { st.sent.push(args.slice(3).join(' ')); if (failing > 0) { failing -= 1; const e = new Error('spawnSync tmux ETIMEDOUT'); e.code = 'ETIMEDOUT'; throw e; } }
    return '';
  } });
  try {
    const { id } = s.start();
    agreeOn(s, id);
    s.tickForTests();                  // Enter goes out, then the call times out
    s.tickForTests();                  // agy has not redrawn yet: still the terms, [Done] marked
    assert.deepEqual(st.sent, ['Enter'], 'a second Enter went out and could land on the trust question');
  } finally { s.resetForTests(); }
});

test('#3998 round 14: with two trust prompts on screen, the folder read is the LAST one (whose Yes is marked)', () => {
  const s = require('./agysignin');
  const text = 'Accessing workspace:\n\n/tmp/kosmos/agy-signin\n\nDo you trust the contents of this project?\n\n  Yes, I trust this folder\n'
    + 'Accessing workspace:\n\n/Users/joshua\n\nDo you trust the contents of this project?\n\n> Yes, I trust this folder\n';
  assert.equal(s.trustFolder(text), '/Users/joshua', 'the folder read was the first prompt\'s, not the one the Yes belongs to');
  const st = scripted(s, '');
  st.screen = 'Accessing workspace:\n\n' + path.join(st.root, 'agy-signin') + '\n\nDo you trust the contents of this project?\n\n  Yes\n'
    + 'Accessing workspace:\n\n/Users/joshua\n\nDo you trust the contents of this project?\n\n> Yes, I trust this folder\n';
  try {
    s.start();
    s.tickForTests();
    assert.deepEqual(st.sent, [], 'Yes was pressed for the home folder because an older prompt named Kosmos\'s own');
    assert.equal(s.status().state, 'stuck');
  } finally { s.resetForTests(); }
});

test('#3998 round 14: right after the code, an unknown screen is not asked about (agy may still be signed out)', async () => {
  const s = require('./agysignin');
  const st = scripted(s, CODE_SCREEN);
  st.answer = { signedIn: false };
  try {
    const { id } = s.start();
    s.tickForTests();
    assert.equal(s.code(CODE, id).ok, true);
    st.screen = 'Signing in with Google...';
    for (let i = 0; i < 12; i++) { st.t += 1000; s.tickForTests(); await settle(); }
    assert.equal(st.checks, 0, 'agy was asked while it may still be signed out (a second Google page)');
    assert.equal(s.status().state, 'stuck');
  } finally { s.resetForTests(); }
});

test('#3998 round 15: a failure finding tmux (Kosmos\'s own work) is "try again", never agy exiting', async () => {
  const s = require('./agysignin');
  const st = scripted(s, CODE_SCREEN);
  try {
    const { id } = s.start();
    s.tickForTests();
    assert.equal(s.code(CODE, id).ok, true);
    const inner = Object.assign(new Error('Kosmos could not find tmux'), { kosmosInternal: true });
    s.setForTests({ tmux: () => { throw inner; } });
    for (let i = 0; i < 4; i++) { s.tickForTests(); await settle(); }
    assert.equal(st.checks, 0, 'a tmux lookup failure spent an ask as if agy had exited');
    assert.notEqual(s.status().state, 'failed', 'a tmux lookup failure ended the sign-in as agy closing');
  } finally { s.resetForTests(); }
});

/* ---- review round 16 --------------------------------------------------------------------- */
test('#3998 round 16: a yes before the trust question is answered does not end the sign-in as done', async () => {
  const s = require('./agysignin');
  const st = scripted(s, 'Choose your color scheme\n> terminal\n');
  st.answer = { signedIn: true };
  try {
    s.start();
    s.tickForTests();                               // theme: Enter
    st.screen = 'Something agy draws before the terms';
    for (let i = 0; i < 12; i++) { st.t += 1000; s.tickForTests(); await settle(); }
    assert.equal(st.checks, 0, 'agy was asked before the setup was finished');
    assert.notEqual(s.status().state, 'done', 'the sign-in ended as done with the terms and trust unanswered');
  } finally { s.resetForTests(); }
});

test('#3998 round 16: a terms Down that timed out is not sent again', () => {
  const s = require('./agysignin');
  const st = scripted(s, TERMS('Previous'));
  let failing = 1;
  s.setForTests({ tmux: (args) => {
    if (args[0] === 'capture-pane') return st.screen;
    if (args[0] === 'send-keys') { st.sent.push(args.slice(3).join(' ')); if (failing > 0) { failing -= 1; const e = new Error('spawnSync tmux ETIMEDOUT'); e.code = 'ETIMEDOUT'; throw e; } }
    return '';
  } });
  try {
    const { id } = s.start();
    agreeOn(s, id);
    s.tickForTests();                  // Down goes out, then the call times out
    s.tickForTests();                  // the marker has not moved yet
    assert.deepEqual(st.sent, ['Down'], 'a second Down went out after a timeout');
  } finally { s.resetForTests(); }
});

/* ---- review round 17 --------------------------------------------------------------------- */
test('#3998 round 17: the trust step counts only once its Enter went out (no done with trust unanswered)', async () => {
  const s = require('./agysignin');
  const st = scripted(s, '');
  st.answer = { signedIn: true };
  // Kosmos's own folder, but the marker is NOT on Yes: nothing is pressed.
  st.screen = 'Accessing workspace:\n\n' + path.join(st.root, 'agy-signin') + '\n\nDo you trust the contents of this project?\n\n  Yes, I trust this folder\n> No, exit\n';
  try {
    s.start();
    s.tickForTests();
    st.screen = '';                    // a blank frame next
    st.t += 1000; s.tickForTests(); await settle();
    assert.equal(st.checks, 0, 'agy was asked with the trust question unanswered');
    assert.notEqual(s.status().state, 'done');
  } finally { s.resetForTests(); }
});

test('#3998 round 17: a sign-in that ends leaves a line in the log, and its window script is removed', () => {
  const s = require('./agysignin');
  const st = scripted(s, 'Select login method:\n> 1. Google OAuth\n');
  const lines = [];
  const was = console.error;
  console.error = (m) => lines.push(String(m));
  try {
    const { id } = s.start();
    fs.writeFileSync(path.join(st.root, 'agy-signin', 'show-sign-in.command'), '#!/bin/sh\n');
    s.stop(id);
    assert.ok(lines.some((l) => /^agy sign-in: ended stopped/.test(l)), 'no log line for the end: ' + lines.join(' | '));
    assert.equal(fs.existsSync(path.join(st.root, 'agy-signin', 'show-sign-in.command')), false, 'the window script was left behind');
  } finally { console.error = was; s.resetForTests(); }
});

/* ---- review round 18 --------------------------------------------------------------------- */
test('#3998 round 18: agy going back to its menu after a refused code asks for a code again (no half hour on "checking")', () => {
  const s = require('./agysignin');
  const MENU = 'Select login method:\n> 1. Google OAuth\n';
  const st = scripted(s, MENU);
  try {
    const { id } = s.start();
    s.tickForTests();                                   // menu: Enter
    st.screen = CODE_SCREEN; s.tickForTests();
    assert.equal(s.code(CODE, id).ok, true);
    assert.equal(s.status().state, 'checking');
    st.screen = MENU; s.tickForTests();                 // agy refused it and went back to the menu
    st.screen = CODE_SCREEN; s.tickForTests();          // a fresh code screen
    assert.equal(s.status().state, 'code', 'the panel stayed on checking with a new code screen showing');
    assert.equal(s.code(CODE, id).ok, true, 'a second code was refused');
  } finally { s.resetForTests(); }
});

test('#3998 round 18: signing in again after a finished sign-in does not log a false "stopped"', async () => {
  const s = require('./agysignin');
  scripted(s, 'j@example.com (Antigravity Starter Quota) - Gemini 3.8 Flash (High)\n> \n');
  const lines = [];
  const was = console.error;
  console.error = (m) => lines.push(String(m));
  try {
    s.setForTests({ confirmSignedIn: async () => ({ signedIn: true }) });
    s.start(); s.tickForTests(); await settle();
    assert.equal(s.status().state, 'done');
    s.start();
    assert.deepEqual(lines.filter((l) => /ended stopped/.test(l)), [], 'a finished sign-in was logged as stopped');
  } finally { console.error = was; s.resetForTests(); }
});

/* ---- review round 20 --------------------------------------------------------------------- */
test('#3998 round 20: after Show, a blank frame or a passing redraw is not asked about, so the person\'s window is not closed mid-setup', async () => {
  const s = require('./agysignin');
  const st = scripted(s, TERMS('Previous'));
  st.answer = { signedIn: true };   // Google already took the code: a yes is what agy would say
  try {
    const { id } = s.start();
    agreeOn(s, id);
    const marks = ['Previous', '[ ] Yes, I agree', 'Previous', '[ ] Yes, I agree', 'Previous', '[ ] Yes, I agree', 'Previous', '[ ] Yes, I agree'];
    for (const m of marks) { st.screen = TERMS(m); s.tickForTests(); }
    assert.equal(s.status().state, 'stuck', 'CONTROL: stuck on the terms, the case where Show is offered');
    s.setForTests({ openFile: (f, done) => done(null) });
    await s.show(id);
    st.screen = '\n\n'; st.t += 9000; s.tickForTests(); await settle();
    assert.equal(st.checks, 0, 'a blank frame after Show was asked about');
    st.screen = 'half a redraw'; st.t += 9000; s.tickForTests(); await settle();
    assert.equal(st.checks, 0, 'a frame seen once was asked about');
    st.screen = TERMS('[Done]'); st.t += 1000; s.tickForTests(); await settle();
    assert.notEqual(s.status().state, 'done', 'the sign-in ended done with the terms unanswered');
    assert.equal(st.killed, START_KILLS, 'the person\'s window was closed mid-setup (only the start\'s clean-up kills)');
    // CONTROL: the same unknown frame twice in a row is asked about (a hand-finished sign-in still ends).
    st.screen = 'j@example.com - Gemini Pro plan\n> \n';
    st.t += 9000; s.tickForTests(); await settle();
    st.t += 9000; s.tickForTests(); await settle();
    assert.equal(st.checks, 1, 'CONTROL: a steady unknown screen after Show was never asked about');
  } finally { s.resetForTests(); }
});

test('#3998 round 20: agy\'s ready line under a setup screen before trust is that setup screen, not the end', async () => {
  const s = require('./agysignin');
  const st = scripted(s, TERMS('Previous') + '\nj@example.com (Antigravity Starter Quota) - Gemini 3.8 Flash (High)\n');
  st.answer = { signedIn: true };
  try {
    const { id } = s.start();
    agreeOn(s, id);
    s.tickForTests(); await settle();
    assert.equal(st.checks, 0, 'the ready footer under the terms was confirmed');
    assert.deepEqual(st.sent, ['Down'], 'CONTROL: the terms were driven as the terms');
    assert.notEqual(s.status().state, 'done');
  } finally { s.resetForTests(); }
});

test('#3998 round 20: only the measured trust label is pressed', () => {
  const s = require('./agysignin');
  const st = scripted(s, '');
  st.screen = 'Accessing workspace:\n\n' + path.join(st.root, 'agy-signin') + '\n\nDo you trust the contents of this project?\n\n> Yes, trust this folder and its parent folders\n';
  try {
    s.start();
    s.tickForTests();
    assert.deepEqual(st.sent, [], 'a broader Yes was pressed');
    st.screen = 'Accessing workspace:\n\n' + path.join(st.root, 'agy-signin') + '\n\nDo you trust the contents of this project?\n\n> Yes, I trust this folder\n  No, exit\n';
    s.tickForTests();
    assert.deepEqual(st.sent, ['Enter'], 'CONTROL: the measured label was not pressed');
  } finally { s.resetForTests(); }
});

/* ---- review round 22 --------------------------------------------------------------------- */
const READY_LINE = 'j@example.com (Antigravity Starter Quota) - Gemini 3.8 Flash (High)\n';
test('#3998 round 22: while Kosmos drives the setup, a ready line alone for one tick, or over the code screen, is not the end', async () => {
  const s = require('./agysignin');
  const st = scripted(s, 'Choose your color scheme\n> terminal\n');
  st.answer = { signedIn: true };
  try {
    s.start();
    s.tickForTests();                                  // theme: Enter
    st.screen = READY_LINE; st.t += 1000; s.tickForTests(); await settle();   // a footer caught between screens
    assert.equal(st.checks, 0, 'a footer seen once between setup screens was confirmed');
    st.screen = TERMS('Previous'); st.t += 1000; s.tickForTests(); await settle();
    assert.notEqual(s.status().state, 'done', 'the sign-in ended done with the terms unanswered');
    // CONTROL: the same footer, steady, after the setup: asked.
  } finally { s.resetForTests(); }
});

test('#3998 round 24 (reverses round 22): after a code, the code screen\'s words left above agy\'s ready line are the READY screen', async () => {
  const s = require('./agysignin');
  const CODE = 'Your browser should open automatically. If not:\n\nhttps://accounts.google.com/o/oauth2/auth?x=1\n\nPaste the authorization code:\n';
  const st = scripted(s, CODE);
  st.answer = { signedIn: true };
  try {
    const { id } = s.start();
    s.tickForTests();
    assert.equal(s.code('4/0AXlqoi78ZmW2ZEDHmXTxfTTbEqk1iq3YSD1LPLn9DJBTH8v', id).ok, true);
    st.screen = CODE + READY_LINE;   // a re-sign-in whose setup was done before: agy goes straight to ready
    assert.equal(s.code('4/0AXlqoi78ZmW2ZEDHmXTxfTTbEqk1iq3YSD1LPLn9DJBTH8v', id).ok, false, 'a second code went onto agy\'s ready prompt');
    for (let i = 0; i < 3; i++) { st.t += 1000; s.tickForTests(); await settle(); if (s.status().state === 'done') break; }
    assert.equal(s.status().state, 'done', 'a ready screen after the code was never confirmed');
    assert.equal(st.sent.filter((k) => /4\/0A/.test(k)).length, 1, 'the code was typed more than once');
  } finally { s.resetForTests(); }
});

test('#3998 round 24: a ready screen whose frame changes every tick (a spinner) is still confirmed', async () => {
  const s = require('./agysignin');
  const st = scripted(s, 'Choose your color scheme\n> terminal\n');
  st.answer = { signedIn: true };
  try {
    s.start();
    s.tickForTests();   // theme: Enter
    const spin = ['|', '/', '-', '\\'];
    for (let i = 0; i < 6; i++) {
      st.screen = 'Loading ' + spin[i % 4] + '\n' + READY_LINE; st.t += 1000; s.tickForTests(); await settle();
      if (s.status().state === 'done') break;
    }
    assert.equal(s.status().state, 'done', 'a spinner beside the ready line held the sign-in');
  } finally { s.resetForTests(); }
});

test('#3998 round 24: after a ready screen could not be confirmed, the shown window is asked again (bounded)', async () => {
  const s = require('./agysignin');
  const st = scripted(s, READY_LINE);
  st.answer = { signedIn: null };
  s.setForTests({ openFile: (f, done) => done(null) });
  try {
    const { id } = s.start();
    s.tickForTests(); await settle();
    assert.equal(s.status().state, 'stuck', 'CONTROL: could not confirm');
    assert.equal(st.checks, 1);
    st.t += 1000; s.tickForTests(); await settle();
    assert.equal(st.checks, 1, 'asked again before Show (only the person\'s window earns another ask)');
    await s.show(id);
    st.answer = { signedIn: true };
    for (let i = 0; i < 30 && s.status().state !== 'done'; i++) { st.t += 1000; s.tickForTests(); await settle(); }
    assert.equal(s.status().state, 'done', 'the panel said Kosmos notices, and it never did');
    st.answer = { signedIn: null };
    const st2 = scripted(s, READY_LINE);
    s.setForTests({ openFile: (f, done) => done(null) });
    const again = s.start();
    s.tickForTests(); await settle();
    await s.show(again.id);
    for (let i = 0; i < 120; i++) { st2.t += 1000; s.tickForTests(); await settle(); }
    // Round 26's stated total for this path: the first look at the ready screen plus MAX_CHECKS repeats (no exit here).
    assert.ok(st2.checks <= s.MAX_CHECKS + 1, 'asked ' + st2.checks + ' times: each is a prompt on the person\'s subscription');
  } finally { s.resetForTests(); }
});


/* ---- review round 23 --------------------------------------------------------------------- */
test('#3998 round 23: code() reads a frame as the tick does (round 24: the code screen with the ready line under it is ready, and takes no code)', async () => {
  const s = require('./agysignin');
  const CODE = 'Your browser should open automatically. If not:\n\nhttps://accounts.google.com/o/oauth2/auth?x=1\n\nPaste the authorization code:\n';
  const st = scripted(s, CODE);
  try {
    const { id } = s.start();
    s.tickForTests();
    assert.equal(s.status().state, 'code', 'CONTROL: the code screen alone is the code screen');
    st.screen = CODE + READY_LINE;
    st.t += 1000; s.tickForTests(); await settle();   // held one tick: the ready line must be steady
    st.t += 1000; s.tickForTests(); await settle();
    assert.notEqual(s.status().state, 'code', 'the tick read the ready screen as the code screen');
    assert.equal(s.code('4/0AXlqoi78ZmW2ZEDHmXTxfTTbEqk1iq3YSD1LPLn9DJBTH8v', id).ok, false, 'a code was typed on agy\'s ready prompt');
    assert.deepEqual(st.sent.filter((k) => /4\/0A/.test(k)), []);
  } finally { s.resetForTests(); }
});

/* ---- review round 25 --------------------------------------------------------------------- */
test('#3998 round 25: a shown window the person is still working in is not cut off at half an hour; a quiet one is', async () => {
  const s = require('./agysignin');
  const st = scripted(s, 'something Kosmos does not know');
  st.answer = { signedIn: null };
  s.setForTests({ openFile: (f, done) => done(null) });
  try {
    const { id } = s.start();
    await s.show(id);
    for (let i = 0; i < 40; i++) {   // 40 minutes of the person moving through screens
      st.screen = 'a screen the person is on, minute ' + i; st.t += 60000; s.tickForTests(); await settle();
    }
    assert.notEqual(s.status().state, 'failed', 'the window was closed while the person was still using it');
    for (let i = 0; i < 31; i++) { st.t += 60000; s.tickForTests(); await settle(); }   // then nothing changes for 31 minutes
    assert.equal(s.status().state, 'failed', 'CONTROL: a shown window left untouched for over half an hour is still ended');
    // CONTROL: not shown, the half hour counts from the start however the screen changes.
    const st2 = scripted(s, 'x');
    s.start();
    for (let i = 0; i < 31; i++) { st2.screen = 'hidden screen ' + i; st2.t += 60000; s.tickForTests(); await settle(); }
    assert.equal(s.status().state, 'failed');
  } finally { s.resetForTests(); }
});

/* ---- review round 26 --------------------------------------------------------------------- */
test('#3998 round 26: a terms frame with no marker drawn yet gets no key', () => {
  const s = require('./agysignin');
  const st = scripted(s, 'Terms of Service & Data Use\n\n  [ ] Yes, I agree\n  Previous\n  [Done]\n');
  try {
    const { id } = s.start();
    agreeOn(s, id);
    s.tickForTests();
    assert.deepEqual(st.sent, [], 'a Down went out before the marker was drawn');
    st.screen = TERMS('Previous'); s.tickForTests();
    assert.deepEqual(st.sent, ['Down'], 'CONTROL: once the marker is drawn, one Down');
    s.tickForTests();
    assert.deepEqual(st.sent, ['Down'], 'a second Down before the first landed');
  } finally { s.resetForTests(); }
});

test('#3998 round 26: a code still on agy\'s prompt is being checked, not refused; no second code goes over it', () => {
  const s = require('./agysignin');
  const CODE = 'Your browser should open automatically. If not:\n\nhttps://accounts.google.com/o/oauth2/auth?x=1\n\nPaste the authorization code:\n';
  const C = '4/0AXlqoi78ZmW2ZEDHmXTxfTTbEqk1iq3YSD1LPLn9DJBTH8v';
  const st = scripted(s, CODE);
  try {
    const { id } = s.start();
    s.tickForTests();
    assert.equal(s.code(C, id).ok, true);
    st.screen = CODE + C + '\n';   // agy still holds it (a slow exchange with Google)
    st.t += 25000; s.tickForTests();
    assert.notEqual(s.status().state, 'code', 'a slow exchange was read as a refusal at 25 s');
    assert.equal(s.code(C, id).ok, false, 'a second code went over one agy may still be reading');
    st.t += 70000; s.tickForTests();
    assert.equal(s.status().state, 'code', 'CONTROL: after 95 s on the same held code it is read as refused');
    assert.equal(s.code(C, id).ok, true, 'CONTROL: once refused, a new code can be pasted (C-u clears the old one)');
  } finally { s.resetForTests(); }
});

test('#3998 round 26: a shown window ends two hours after Show however busy its screen is', async () => {
  const s = require('./agysignin');
  const st = scripted(s, 'something Kosmos does not know');
  st.answer = { signedIn: null };
  s.setForTests({ openFile: (f, done) => done(null) });
  try {
    const { id } = s.start();
    await s.show(id);
    for (let i = 0; i < 119; i++) { st.screen = 'spinner ' + i; st.t += 60000; s.tickForTests(); await settle(); }
    assert.notEqual(s.status().state, 'failed', 'CONTROL: still running before two hours');
    for (let i = 0; i < 3; i++) { st.screen = 'spinner x' + i; st.t += 60000; s.tickForTests(); await settle(); }
    assert.equal(s.status().state, 'failed', 'a shown window with a spinner ran past two hours');
  } finally { s.resetForTests(); }
});

/* ---- review round 28 --------------------------------------------------------------------- */
test('#3998 round 28: the prompt is read on its own line and the next, not from anything drawn further down', () => {
  const s = require('./agysignin');
  const CODE = 'Your browser should open automatically. If not:\n\nhttps://accounts.google.com/o/oauth2/auth?x=1\n\nPaste the authorization code:\n';
  const C = '4/0AXlqoi78ZmW2ZEDHmXTxfTTbEqk1iq3YSD1LPLn9DJBTH8v';
  const st = scripted(s, CODE);
  try {
    const { id } = s.start();
    s.tickForTests();
    assert.equal(s.code(C, id).ok, true);
    st.screen = CODE + '\n\n  Press Ctrl+C to cancel\n';   // an empty prompt with a hint drawn further down
    st.t += 25000; s.tickForTests();
    assert.equal(s.status().state, 'code', 'a hint under an empty prompt was read as a held code (a refusal waited 90 s)');
  } finally { s.resetForTests(); }
});

/* ---- #4960: the terms agy 1.2.12/1.2.14 draws (box ticked at first, buttons on one row) ---------------------------- */
test('#4960: termsOf reads the measured frames: the box, where the marker is, and only Google\'s two links', () => {
  const s = require('./agysignin');
  assert.deepEqual(s.termsOf(TERMS2()), { dataUse: true, focus: 'box', sameRow: true, termsUrl: 'https://antigravity.google/terms', privacyUrl: 'https://policies.google.com/privacy' });
  assert.equal(s.termsOf(TERMS2({ focus: 'previous' })).focus, 'previous');
  assert.equal(s.termsOf(TERMS2({ focus: 'done' })).focus, 'done', 'Done selected mid-line ("[Previous]    >  Done") was not found');
  assert.equal(s.termsOf(TERMS2({ box: ' ' })).dataUse, false);
  assert.equal(s.termsOf(TERMS('[Done]')).focus, 'done', 'agy 1.2.11\'s "> [Done]" is no longer read');
  const odd = TERMS2().replace('https://antigravity.google/terms', 'https://evil.example/terms').replace('https://policies.google.com/privacy', 'http://policies.google.com/privacy');
  assert.equal(s.termsOf(odd).termsUrl, null, 'a link to another site would be shown to the person');
  assert.equal(s.termsOf(odd).privacyUrl, null, 'a plain-http link would be shown');
  const other = TERMS2().replace('https://antigravity.google/terms', 'https://sites.google.com/view/terms').replace('https://policies.google.com/privacy', 'https://policies.google.com/privacy).');
  assert.equal(s.termsOf(other).termsUrl, null, 'round 1: any google.com page (sites.google.com) would be linked as the terms');
  assert.equal(s.termsOf(other).privacyUrl, 'https://policies.google.com/privacy', 'round 1: trailing punctuation became part of the link');
});

test('#4960 round 1: Done is never pressed on a frame that does not show the box as the person chose', () => {
  const s = require('./agysignin');
  const st = scripted(s, TERMS2());
  try {
    const { id } = s.start();
    agreeOn(s, id, false);
    st.screen = 'Terms of Service & Data Use\n    [Previous]    >  Done \n'; s.tickForTests(); s.tickForTests();
    assert.deepEqual(st.sent, [], 'Done was pressed with the box not drawn (it may still be ticked)');
    assert.notEqual(s.status().state, 'done');
  } finally { s.resetForTests(); }
});

test('#4960 round 1: a half-drawn first terms frame is not handed to the panel (it would read the box as unticked)', () => {
  const s = require('./agysignin');
  const st = scripted(s, 'Terms of Service & Data Use\nAI coding agents are known\n');
  try {
    const { id } = s.start();
    s.tickForTests();
    assert.equal(s.status().state, 'setup', 'the terms were handed to the panel before the box was drawn');
    assert.equal(s.status().terms, undefined);
    assert.equal(s.agree(id, { dataUse: false }).ok, false, 'an answer was taken before the box was drawn');
    st.screen = TERMS2(); s.tickForTests();
    assert.equal(s.status().state, 'terms');
    assert.equal(s.status().terms.dataUse, true, 'CONTROL: the full frame gives the box as Antigravity has it');
    // A redraw with the box but not yet the link lines keeps the links read before (round 2).
    st.screen = TERMS2().split('      Links:')[0]; s.tickForTests();
    assert.equal(s.status().terms.termsUrl, 'https://antigravity.google/terms', 'a half-drawn redraw took the link away from the panel');
  } finally { s.resetForTests(); }
});

test('#4960 round 2: a terms screen that never draws the box goes stuck (with the window offered), not a half-hour wait', () => {
  const s = require('./agysignin');
  const st = scripted(s, 'Terms of Service & Data Use\n  > [?] Yes, I consent to something new\n    [Previous]      [Done]\n');
  try {
    s.start();
    for (let i = 0; i < 25; i++) { st.t += 1000; s.tickForTests(); }
    assert.equal(s.status().state, 'stuck', 'a terms screen Kosmos cannot read waited without a way out');
    assert.ok(s.status().seen && s.status().seen.length, 'it did not say what it saw');
    assert.deepEqual(st.sent, [], 'a key went to a terms screen Kosmos could not read');
  } finally { s.resetForTests(); }
});

test('#4960 round 1: Show on the terms hands them to the window; the panel stops asking', async () => {
  const s = require('./agysignin');
  scripted(s, TERMS2());
  try {
    const { id } = s.start();
    s.tickForTests();
    s.setForTests({ openFile: (f, done) => done(null) });
    await s.show(id);
    assert.equal(s.status().state, 'stuck', 'the panel kept asking the terms while the window had them');
    assert.equal(s.status().shown, true);
    assert.equal(s.status().terms, undefined);
  } finally { s.resetForTests(); }
});

test('#4960: the terms wait for the person: no key, not stuck, and the panel gets the box as agy has it', () => {
  const s = require('./agysignin');
  const st = scripted(s, TERMS2());
  try {
    s.start();
    for (let i = 0; i < 60; i++) { st.t += 1000; s.tickForTests(); }
    assert.deepEqual(st.sent, [], 'a key went to the terms before the person answered (the box is ticked: Done would opt them in)');
    assert.equal(s.status().state, 'terms', 'the terms read as stuck while they wait for the person');
    assert.deepEqual(s.status().terms, { dataUse: true, termsUrl: 'https://antigravity.google/terms', privacyUrl: 'https://policies.google.com/privacy' });
  } finally { s.resetForTests(); }
});

test('#4960: "no" to data sharing unticks the box (one Enter), then Down, Right, Enter on Done', () => {
  const s = require('./agysignin');
  const st = scripted(s, TERMS2());
  try {
    const { id } = s.start();
    agreeOn(s, id, false);
    s.tickForTests(); s.tickForTests();
    assert.deepEqual(st.sent, ['Enter'], 'the toggle was not sent once');
    st.screen = TERMS2({ box: ' ' }); s.tickForTests(); s.tickForTests();
    assert.deepEqual(st.sent, ['Enter', 'Down']);
    st.screen = TERMS2({ box: ' ', focus: 'previous' }); s.tickForTests(); s.tickForTests();
    assert.deepEqual(st.sent, ['Enter', 'Down', 'Right']);
    st.screen = TERMS2({ box: ' ', focus: 'done' }); s.tickForTests(); s.tickForTests();
    assert.deepEqual(st.sent, ['Enter', 'Down', 'Right', 'Enter'], 'Done was not pressed once');
  } finally { s.resetForTests(); }
});

test('#4960: "yes" leaves the ticked box alone; a box that did not take the answer is never carried past Done', () => {
  const s = require('./agysignin');
  const st = scripted(s, TERMS2());
  try {
    const { id } = s.start();
    agreeOn(s, id, true);
    s.tickForTests();
    assert.deepEqual(st.sent, ['Down'], 'the ticked box was toggled although the person said yes');
    const st2 = scripted(s, TERMS2());
    const again = s.start();
    agreeOn(s, again.id, false);
    st2.screen = TERMS2({ box: 'x', focus: 'done' }); s.tickForTests();
    assert.deepEqual(st2.sent, [], 'Done was pressed with the box still ticked against the person\'s answer');
    assert.equal(s.status().state, 'stuck');
    assert.match(s.status().because, /data-sharing choice/);
  } finally { s.resetForTests(); }
});

test('#4960: agree is refused for another sign-in, off the terms, in the shown window, or without a yes or no', async () => {
  const s = require('./agysignin');
  const st = scripted(s, TERMS2());
  try {
    const { id } = s.start();
    assert.equal(s.agree(id, { dataUse: false }).ok, false, 'agreed before the terms were drawn');
    s.tickForTests();
    assert.equal(s.agree('0000000000000000', { dataUse: false }).because, s.NOT_MINE);
    assert.equal(s.agree(id, {}).ok, false, 'agreed with no answer for the optional box');
    assert.equal(s.agree(id, { dataUse: 'no' }).ok, false);
    s.setForTests({ openFile: (f, done) => done(null) });
    await s.show(id);
    assert.equal(s.agree(id, { dataUse: false }).ok, false, 'agreed into a window the person is driving');
    assert.deepEqual(st.sent, []);
  } finally { s.resetForTests(); }
});

test('#4960: a screen Kosmos does not recognise says what it saw, with codes and addresses masked', () => {
  const s = require('./agysignin');
  const st = scripted(s, 'Choose your color scheme\n> terminal\n');
  try {
    s.start();
    s.tickForTests();
    st.screen = 'Old words\n1\n2\n3\n4\nA brand new screen\nSigned in as josh@example.com\ntoken 4/0AXlqoi78ZmW2ZEDHmXTxfTTbEqk1iq3YSD1LPLn9DJBTH8v\nin /Users/josh/x\n';
    for (let i = 0; i < 12; i++) { st.t += 1000; s.tickForTests(); }
    assert.equal(s.status().state, 'stuck');
    assert.deepEqual(s.status().seen, ['3', '4', 'A brand new screen', 'Signed in as <email>', 'token <long>', 'in <path>'], 'not the newest lines, or not masked');
  } finally { s.resetForTests(); }
});

/* ---- #9809: "Use a different account" ---------------------------------------------------------------------------
   agy's /logout was measured on 12-03 (agy 1.5.23) in an isolated copy that could not reach the person's own sign-in:
   one suggestion line, then Enter signs out at once with no confirmation, then the menu. The fake draws exactly that.
   The REAL sign-out of a person's own account has never been run by a test or by an agent. */
const READY = 'Antigravity CLI 1.5.23\nearlier@example.com (Antigravity Starter Quota) - Gemini 3.8 Flash (High)\n';
const PROMPT = (typed) => READY + '----\n> ' + typed + '\n----\n';
const PICK = PROMPT('/logout') + '> /logout  Log out                    \n  up/down Navigate - enter Select - tab Complete\nesc to cancel\n';
const MENU = 'Welcome to the Antigravity CLI. You are currently not signed in.\n\nSelect login method:\n> 1. Google OAuth\n  2. Use a Google Cloud project\n';

test('#9809: Use a different account signs the earlier account out through the real tmux, then is the usual sign-in', { skip }, async () => {
  const t = setup('switch');
  let asked = 0, forgot = 0, askedBeforeSignOut = 0;
  t.signin.setForTests({
    confirmSignedIn: async () => { asked += 1; if (!/^logout$/m.test(t.logText())) askedBeforeSignOut += 1; return { signedIn: /(^|\n)ready\n/.test(t.logText()) }; },
    forgetSignIn: () => { forgot += 1; },
  });
  try {
    const started = t.signin.start({ switchAccount: true });
    assert.equal(started.ok, true);
    await until(() => t.signin.status().state === 'code', 25000, 'the code step after the sign-out');
    const log = t.logText();
    assert.match(log, /^entered:\/logout$/m, 'the sign-out command did not reach agy intact');
    assert.doesNotMatch(log, /^prompt-sent:/m, 'something other than the sign-out command was entered at agy\'s prompt (a prompt on the subscription)');
    assert.match(log, /^logout\nmenu:Enter$/m, 'the usual sign-in did not follow the sign-out');
    assert.equal(askedBeforeSignOut, 0, 'the earlier account\'s ready screen was asked about (a yes would have finished as that account)');
    assert.ok(forgot >= 1, 'Kosmos still held the earlier sign-in after telling agy to sign out');
    assert.equal(t.signin.status().switching, true);
    t.signin.code('4/0AXlqoi78ZmW2ZEDHmXTxfTTbEqk1iq3YSD1LPLn9DJBTH8v-TZgGLs9n', started.id);
    await until(() => t.signin.status().state === 'terms', 25000, 'the terms');
    t.signin.agree(started.id, { dataUse: false });
    await until(() => t.signin.status().state === 'done', 25000, 'the new sign-in to finish');
    assert.ok(asked >= 1, 'CONTROL: the new sign-in was confirmed with agy');
  } finally { t.cleanup(); }
});

test('#9809 control: a plain Sign in again on a signed-in agy types nothing and is confirmed as it always was', async () => {
  const s = require('./agysignin');
  const st = scripted(s, PROMPT(''));
  st.answer = { signedIn: true };
  try {
    s.start();
    s.tickForTests(); await settle();
    assert.deepEqual(st.sent, [], 'a plain sign-in typed at agy\'s prompt');
    assert.equal(st.checks, 1);
    assert.equal(s.status().state, 'done');
    assert.equal(s.status().switching, undefined);
  } finally { s.resetForTests(); }
});

test('#9809: the command is typed once, Enter goes only on agy\'s own suggestion line, and the ready screen is never asked about', async () => {
  const s = require('./agysignin');
  const st = scripted(s, PROMPT(''));
  st.answer = { signedIn: true };   // a yes here would end the sign-in as the account being left
  let forgot = 0;
  s.setForTests({ forgetSignIn: () => { forgot += 1; } });
  try {
    s.start({ switchAccount: true });
    s.tickForTests(); await settle();
    assert.deepEqual(st.sent, ['C-u', '-l -- /logout'], 'the sign-out command was not typed');
    assert.equal(s.status().state, 'signing-out');
    // The command is on the prompt but agy has not drawn its suggestion yet: no Enter, and nothing typed twice.
    st.screen = PROMPT('/logout');
    s.tickForTests(); s.tickForTests(); await settle();
    assert.deepEqual(st.sent, ['C-u', '-l -- /logout'], 'Enter went before agy drew its suggestion, or the command was typed twice');
    assert.equal(forgot, 0, 'the sign-in was forgotten before agy was told to sign out');
    st.screen = PICK;
    s.tickForTests(); await settle();
    assert.deepEqual(st.sent, ['C-u', '-l -- /logout', 'Enter']);
    assert.equal(forgot, 1, 'Kosmos still held the sign-in after Enter');
    // Still the same frame (agy has not redrawn): Enter is not pressed again.
    s.tickForTests(); s.tickForTests(); await settle();
    assert.deepEqual(st.sent, ['C-u', '-l -- /logout', 'Enter'], 'Enter was pressed twice (the second would choose Google OAuth unasked... or worse)');
    st.screen = MENU;
    s.tickForTests(); await settle();
    assert.equal(st.sent[st.sent.length - 1], 'Enter', 'Google OAuth was not chosen once agy was signed out');
    assert.equal(st.sent.length, 4);
    assert.equal(st.checks, 0, 'the earlier account\'s ready screen was asked about');
    assert.notEqual(s.status().state, 'done');
  } finally { s.resetForTests(); }
});

test('#9809: no suggestion line means no Enter: it is shown as stuck and nothing was signed out', async () => {
  const s = require('./agysignin');
  const st = scripted(s, PROMPT(''));
  let forgot = 0;
  s.setForTests({ forgetSignIn: () => { forgot += 1; } });
  try {
    s.start({ switchAccount: true });
    s.tickForTests(); await settle();
    st.screen = PROMPT('/logout');   // a later agy that renamed or dropped the command draws no such line
    st.t += 21000;
    s.tickForTests(); s.tickForTests(); await settle();
    assert.equal(s.status().state, 'stuck');
    assert.match(s.status().because, /could not find Antigravity's sign-out command, so nothing was signed out/);
    assert.deepEqual(st.sent, ['C-u', '-l -- /logout'], 'Enter was pressed with no suggestion drawn (the text would go to the model as a prompt)');
    assert.equal(forgot, 0);
    assert.equal(st.checks, 0);
  } finally { s.resetForTests(); }
});

test('#9809: an agy that is already signed out goes straight to the usual sign-in, and nothing is typed or forgotten', async () => {
  const s = require('./agysignin');
  const st = scripted(s, MENU);
  let forgot = 0;
  s.setForTests({ forgetSignIn: () => { forgot += 1; } });
  try {
    s.start({ switchAccount: true });
    s.tickForTests(); await settle();
    assert.deepEqual(st.sent, ['Enter'], 'only Google OAuth is chosen');
    assert.equal(forgot, 0);
  } finally { s.resetForTests(); }
});

test('#9809: once the window is shown the person drives the sign-out; Kosmos types nothing and notices the menu', async () => {
  const s = require('./agysignin');
  const st = scripted(s, PROMPT(''));
  st.answer = { signedIn: true };
  let forgot = 0;
  s.setForTests({ forgetSignIn: () => { forgot += 1; }, openFile: (file, done) => done(null) });
  try {
    const { id } = s.start({ switchAccount: true });
    await s.show(id);
    s.tickForTests(); s.tickForTests(); await settle();
    assert.deepEqual(st.sent, [], 'Kosmos typed in a window the person is driving');
    assert.equal(st.checks, 0, 'the account being left was asked about in the shown window');
    st.screen = MENU;   // the person signed out there
    s.tickForTests(); await settle();
    assert.equal(forgot, 1, 'a sign-out the person did in the window left Kosmos holding the earlier sign-in');
    assert.deepEqual(st.sent, [], 'CONTROL: still nothing pressed in the shown window');
  } finally { s.resetForTests(); }
});

test('#9809: a sign-out agy does not show within the wait is shown as stuck, with the sign-in already forgotten', async () => {
  const s = require('./agysignin');
  const st = scripted(s, PROMPT(''));
  let forgot = 0;
  s.setForTests({ forgetSignIn: () => { forgot += 1; } });
  try {
    s.start({ switchAccount: true });
    s.tickForTests();
    st.screen = PICK; s.tickForTests(); s.tickForTests(); await settle();
    assert.equal(st.sent[st.sent.length - 1], 'Enter');
    st.t += 21000;
    s.tickForTests(); s.tickForTests(); await settle();
    assert.equal(s.status().state, 'stuck');
    assert.match(s.status().because, /could not see that it did/);
    assert.equal(forgot, 1);
    assert.equal(st.sent.filter((k) => k === 'Enter').length, 1);
  } finally { s.resetForTests(); }
});

/* ---- #9809 review 1: no path may ask agy about the account being left ---- */
const LOADING = 'Antigravity CLI 1.5.23\n\n  Loading...\n';
test('#9809 review 1: after the trust question, a frame that is not the ready screen is never asked about while leaving', async () => {
  const s = require('./agysignin');
  const st = scripted(s, '');
  st.screen = 'Accessing workspace:\n\n' + path.join(st.root, 'agy-signin') + '\n\nDo you trust the contents of this project?\n\n> Yes, I trust this folder\n';
  st.answer = { signedIn: true };   // the earlier account's yes
  let forgot = 0;
  s.setForTests({ forgetSignIn: () => { forgot += 1; } });
  try {
    s.start({ switchAccount: true });
    s.tickForTests(); await settle();
    assert.deepEqual(st.sent, ['Enter'], 'CONTROL: the trust question is answered');
    st.screen = LOADING;
    s.tickForTests(); s.tickForTests(); s.tickForTests(); await settle();
    assert.equal(st.checks, 0, 'agy was asked about the account being left');
    assert.notEqual(s.status().state, 'done', 'the switch ended done as the account being left');
    assert.equal(forgot, 0);
    // The ready screen then gets the sign-out command, with trust words still drawn above it and no Enter for them.
    st.screen = st.screen.replace('Loading...', '') + 'Do you trust the contents of this project?\n\n> Yes, I trust this folder\n\n' + PROMPT('').replace('> \n', '>\n');
    s.tickForTests(); s.tickForTests(); await settle();
    assert.deepEqual(st.sent, ['Enter', 'C-u', '-l -- /logout'], 'an Enter went on leftover trust words, or the command was not typed');
    s.tickForTests(); s.tickForTests(); await settle();
    assert.deepEqual(st.sent, ['Enter', 'C-u', '-l -- /logout'], 'an Enter went on a frame with no suggestion line');
    assert.equal(st.checks, 0);
  } finally { s.resetForTests(); }
});

test('#9809 review 1 control: the same trust-then-loading frames in a plain sign-in ARE asked about', async () => {
  const s = require('./agysignin');
  const st = scripted(s, '');
  st.screen = 'Accessing workspace:\n\n' + path.join(st.root, 'agy-signin') + '\n\nDo you trust the contents of this project?\n\n> Yes, I trust this folder\n';
  st.answer = { signedIn: true };
  try {
    s.start();
    s.tickForTests(); await settle();
    st.screen = LOADING;
    s.tickForTests(); s.tickForTests(); s.tickForTests(); await settle();
    assert.equal(st.checks, 1, 'the control did not reach the ask the leaving guard removes');
    assert.equal(s.status().state, 'done');
  } finally { s.resetForTests(); }
});

test('#9809 review 1: in the shown window an unknown screen, or agy closing, never ends the switch as the account being left', async () => {
  const s = require('./agysignin');
  for (const how of ['unknown', 'exit']) {
    const st = scripted(s, PROMPT(''));
    st.answer = { signedIn: true };
    let forgot = 0;
    s.setForTests({ forgetSignIn: () => { forgot += 1; }, openFile: (file, done) => done(null) });
    try {
      const { id } = s.start({ switchAccount: true });
      await s.show(id);
      s.tickForTests(); await settle();
      if (how === 'unknown') { st.screen = LOADING; st.t += 5000; s.tickForTests(); st.t += 5000; s.tickForTests(); st.t += 5000; s.tickForTests(); }
      else { st.hasSession = false; st.captureThrows = Object.assign(new Error('no session'), { status: 1 }); s.tickForTests(); s.tickForTests(); }
      await settle();
      assert.equal(st.checks, 0, how + ': agy was asked about the account being left');
      assert.notEqual(s.status().state, 'done', how + ': the switch ended done as the account being left');
      if (how === 'exit') assert.equal(s.status().state, 'failed');
      assert.equal(forgot, 0, how);
    } finally { s.resetForTests(); }
  }
});

test('#9809 review 1: the code screen, or a ready screen for ANOTHER account, also counts as signed out', async () => {
  const s = require('./agysignin');
  // (a) hidden: agy goes from the sign-out straight to the code screen (no menu frame caught).
  let st = scripted(s, PROMPT(''));
  let forgot = 0;
  s.setForTests({ forgetSignIn: () => { forgot += 1; } });
  try {
    s.start({ switchAccount: true });
    s.tickForTests();
    st.screen = PICK; s.tickForTests(); await settle();
    assert.equal(st.sent[st.sent.length - 1], 'Enter');
    st.screen = CODE_SCREEN;
    s.tickForTests(); s.tickForTests(); await settle();
    assert.equal(s.status().state, 'code', 'the code screen after the sign-out was not taken as the usual sign-in');
    assert.ok(forgot >= 1);
    /* The person then signs in as the SAME account again. Its ready screen is a finished sign-in to confirm; without
       the code screen counting as signed out it would read as the account still to leave, and be signed out again. */
    const before = st.sent.length;
    st.answer = { signedIn: true };
    st.screen = PROMPT('');
    s.tickForTests(); s.tickForTests(); s.tickForTests(); await settle();
    assert.deepEqual(st.sent.slice(before), [], 'the sign-out command was typed at the account the person just signed in as');
    assert.equal(st.checks, 1, 'the finished sign-in was never confirmed');
    assert.equal(s.status().state, 'done');
  } finally { s.resetForTests(); }
  // (b) shown: the person signs out and back in as another account between two looks. The new ready screen is asked about.
  st = scripted(s, PROMPT(''));
  st.answer = { signedIn: true };
  forgot = 0;
  s.setForTests({ forgetSignIn: () => { forgot += 1; }, openFile: (file, done) => done(null) });
  try {
    const { id } = s.start({ switchAccount: true });
    await s.show(id);
    s.tickForTests(); s.tickForTests(); await settle();
    assert.equal(st.checks, 0, 'CONTROL: the earlier account\'s ready screen is not asked about');
    st.screen = PROMPT('').replace('earlier@example.com', 'another@example.com');
    s.tickForTests(); s.tickForTests(); s.tickForTests(); await settle();
    assert.equal(forgot, 1, 'the earlier sign-in was kept though agy shows another account');
    assert.equal(st.checks, 1, 'the new account\'s ready screen was never asked about');
    assert.equal(s.status().state, 'done');
    assert.deepEqual(st.sent, [], 'CONTROL: nothing was typed in the shown window');
  } finally { s.resetForTests(); }
});

test('#9809 review 2: a hidden switch whose first screens took a while still signs out once the ready screen is here', async () => {
  const s = require('./agysignin');
  const st = scripted(s, LOADING);
  try {
    s.start({ switchAccount: true });
    s.tickForTests(); st.t += 9000; s.tickForTests(); await settle();
    assert.equal(s.status().state, 'stuck', 'CONTROL: a slow unrecognised frame is shown as stuck');
    st.screen = PROMPT('');
    s.tickForTests(); s.tickForTests(); await settle();
    assert.deepEqual(st.sent, ['C-u', '-l -- /logout'], 'the switch stayed stuck with nothing typed');
    assert.equal(s.status().state, 'signing-out');
    // A stuck state of the sign-out's own stays stuck: no suggestion line, then the same ready screen again.
    st.screen = PROMPT('/logout'); st.t += 21000;
    s.tickForTests(); s.tickForTests(); await settle();
    assert.equal(s.status().state, 'stuck');
    s.tickForTests(); s.tickForTests(); await settle();
    assert.equal(s.status().state, 'stuck', 'the sign-out\'s own stuck state was cleared');
    assert.deepEqual(st.sent, ['C-u', '-l -- /logout']);
  } finally { s.resetForTests(); }
});

test('#9809 review 2 and 3: in the shown window the panel never says Kosmos is signing out, and says what to do there', async () => {
  const s = require('./agysignin');
  // The page's real path: a slow start is shown as stuck, the person presses Show, then the ready screen arrives.
  let st = scripted(s, LOADING);
  s.setForTests({ forgetSignIn: () => {}, openFile: (file, done) => done(null) });
  try {
    const { id } = s.start({ switchAccount: true });
    s.tickForTests(); st.t += 9000; s.tickForTests(); await settle();
    assert.equal(s.status().state, 'stuck', 'CONTROL: the slow start is stuck, which is when the page offers Show');
    await s.show(id);
    st.screen = PROMPT('');
    s.tickForTests(); s.tickForTests(); await settle();
    assert.equal(s.status().state, 'stuck');
    assert.match(s.status().because, /still signed in to the earlier account; sign out in the window/);
    assert.deepEqual(st.sent, []);
    st.screen = MENU;   // the person signed out there
    s.tickForTests(); s.tickForTests(); await settle();
    assert.equal(s.status().state, 'stuck', 'the shown window\'s state was reset (the page would say it is opening Google\'s page)');
    assert.equal(s.status().because, undefined, 'the panel still says to sign out after the person did');
    assert.deepEqual(st.sent, [], 'CONTROL: nothing pressed in the shown window');
  } finally { s.resetForTests(); }
  // Show pressed while Kosmos was already signing out (the command typed, Enter not yet): the panel stops saying so.
  st = scripted(s, PROMPT(''));
  s.setForTests({ forgetSignIn: () => {}, openFile: (file, done) => done(null) });
  try {
    const { id } = s.start({ switchAccount: true });
    s.tickForTests(); await settle();
    assert.equal(s.status().state, 'signing-out', 'CONTROL');
    await s.show(id);
    assert.equal(s.status().state, 'stuck', 'a shown window was left saying "Signing Antigravity out"');
    st.screen = PICK;
    s.tickForTests(); s.tickForTests(); await settle();
    assert.equal(s.status().state, 'stuck');
    assert.deepEqual(st.sent, ['C-u', '-l -- /logout'], 'Enter was pressed in a window the person is driving');
  } finally { s.resetForTests(); }
});

test('#9809 review 2: a sign-out key that certainly did not go is sent again; one that may have gone is not', async () => {
  const s = require('./agysignin');
  const st = scripted(s, PROMPT(''));
  let forgot = 0; let fail = null;
  s.setForTests({ forgetSignIn: () => { forgot += 1; },
    tmux: (args) => {
      if (args[0] === 'capture-pane') return st.screen;
      if (args[0] === 'send-keys') { if (fail) { const e = fail; fail = null; throw e; } st.sent.push(args.slice(3).join(' ')); }
      return '';
    } });
  try {
    s.start({ switchAccount: true });
    fail = Object.assign(new Error('no server'), { status: 1 });   // certainly not delivered
    s.tickForTests(); await settle();
    assert.deepEqual(st.sent, [], 'CONTROL: the first key failed');
    s.tickForTests(); await settle();
    assert.deepEqual(st.sent, ['C-u', '-l -- /logout'], 'a command that was never typed was not typed again');
    st.screen = PICK;
    fail = Object.assign(new Error('no server'), { status: 1 });
    s.tickForTests(); await settle();
    assert.equal(forgot, 0, 'the sign-in was forgotten for an Enter that never went');
    s.tickForTests(); await settle();
    assert.deepEqual(st.sent, ['C-u', '-l -- /logout', 'Enter'], 'an Enter that never went was not pressed again');
    assert.equal(forgot, 1);
  } finally { s.resetForTests(); }
  // An Enter that MAY have gone (a timeout) is not pressed twice; the sign-in is kept until agy is seen signed out.
  const st2 = scripted(s, PICK);
  forgot = 0; let timeouts = 0;
  s.setForTests({ forgetSignIn: () => { forgot += 1; },
    tmux: (args) => {
      if (args[0] === 'capture-pane') return st2.screen;
      if (args[0] === 'send-keys') { const k = args.slice(3).join(' '); st2.sent.push(k); if (k === 'Enter' && !timeouts) { timeouts += 1; throw Object.assign(new Error('timed out'), { code: 'ETIMEDOUT', killed: true, signal: 'SIGTERM' }); } }
      return '';
    } });
  try {
    s.start({ switchAccount: true });
    s.tickForTests(); s.tickForTests(); await settle();
    assert.equal(timeouts, 1, 'CONTROL: the Enter timed out');
    /* Review 3: it may NOT have landed, so the sign-in is kept until agy is seen signed out. */
    assert.equal(forgot, 0, 'a sign-in that may still work was forgotten on a timeout');
    s.tickForTests(); s.tickForTests(); await settle();
    assert.equal(st2.sent.filter((k) => k === 'Enter').length, 1, 'an Enter that may have gone was pressed again');
    st2.screen = MENU;   // it did land
    s.tickForTests(); await settle();
    assert.equal(forgot, 1, 'agy was seen signed out and Kosmos still held the earlier sign-in');
  } finally { s.resetForTests(); }
});

test('#9809 review 4: an address cut short on the ready line is not another account', async () => {
  const s = require('./agysignin');
  const LONG = PROMPT('').replace('earlier@example.com', 'earlier.longname@example.com');
  for (const cut of ['earlier.longname@exam…', 'earlier.longname@example.co', 'earlier.longname@example', 'EARLIER.longname@example.com']) {
    const st = scripted(s, LONG);
    st.answer = { signedIn: true };
    let forgot = 0;
    s.setForTests({ forgetSignIn: () => { forgot += 1; }, openFile: (file, done) => done(null) });
    try {
      const { id } = s.start({ switchAccount: true });
      await s.show(id);
      s.tickForTests(); await settle();
      st.screen = LONG.replace('earlier.longname@example.com', cut);   // the narrower window redraws the line
      s.tickForTests(); s.tickForTests(); s.tickForTests(); await settle();
      assert.equal(st.checks, 0, cut + ': read as another account, and the account being left was asked about');
      assert.notEqual(s.status().state, 'done', cut);
      assert.equal(forgot, 0, cut);
    } finally { s.resetForTests(); }
  }
});

test('#9809 review 4: after a sign-out, a trust step from before it does not let a passing frame be asked about', async () => {
  const s = require('./agysignin');
  const st = scripted(s, '');
  st.screen = 'Accessing workspace:\n\n' + path.join(st.root, 'agy-signin') + '\n\nDo you trust the contents of this project?\n\n> Yes, I trust this folder\n';
  st.answer = { signedIn: null };
  s.setForTests({ forgetSignIn: () => {}, openFile: (file, done) => done(null) });
  try {
    const { id } = s.start({ switchAccount: true });
    s.tickForTests(); await settle();
    assert.equal(s.status().step, 'trust', 'CONTROL: the trust question was answered');
    st.screen = PROMPT('');
    s.tickForTests(); await settle();
    await s.show(id);
    st.screen = MENU;   // the person signed out in the window
    s.tickForTests(); await settle();
    st.screen = LOADING;   // a frame passing by
    s.tickForTests(); await settle();
    assert.equal(st.checks, 0, 'a signed-out agy was asked whether it is signed in (it may open a second Google page)');
  } finally { s.resetForTests(); }
});

test('#9809 review 4: a sign-in that ends done without a signed-out screen says it was already signed in', async () => {
  const s = require('./agysignin');
  let st = scripted(s, PROMPT(''));
  st.answer = { signedIn: true };
  try {
    s.start();
    s.tickForTests(); s.tickForTests(); await settle();
    assert.equal(s.status().state, 'done');
    assert.equal(s.status().already, true, 'Sign in again on a signed-in agy did not say Google never asked');
  } finally { s.resetForTests(); }
  st = scripted(s, CODE_SCREEN);   // CONTROL: one that went through Google's page does not
  st.answer = { signedIn: true };
  try {
    s.start();
    s.tickForTests(); await settle();
    st.screen = PROMPT('');
    s.tickForTests(); s.tickForTests(); s.tickForTests(); await settle();
    assert.equal(s.status().state, 'done');
    assert.equal(s.status().already, undefined);
  } finally { s.resetForTests(); }
});

test('#9809 review 4: the page\'s shown-window sentence is keyed on words the engine really says', () => {
  const s = require('./agysignin');
  const page = fs.readFileSync(path.join(__dirname, '..', 'web', 'index.html'), 'utf8');
  const m = /st\.switching && st\.because && \/([^/]+)\/\.test\(st\.because\) \? frCap\(st\.because\)/.exec(page);
  assert.ok(m, 'the page no longer builds the shown-window sentence from the engine\'s reason');
  assert.match(s.SIGN_OUT_IN_WINDOW, new RegExp(m[1]), 'the engine\'s reason was reworded and the page fell back to its generic sentence');
  assert.match(s.SIGN_OUT_IN_WINDOW, /clear its line/, 'Kosmos may already have typed the command there');
});

test('#9809 review 5: the sign-out command is not typed while the trust question is still the thing to answer', async () => {
  const s = require('./agysignin');
  const st = scripted(s, '');
  const TRUSTQ = 'Accessing workspace:\n\n' + path.join(st.root, 'agy-signin') + '\n\nDo you trust the contents of this project?\n\n> Yes, I trust this folder\n';
  st.screen = TRUSTQ;
  try {
    s.start({ switchAccount: true });
    s.tickForTests(); await settle();
    assert.deepEqual(st.sent, ['Enter'], 'CONTROL: the trust question is answered');
    st.screen = TRUSTQ + '\n' + READY;   // agy's ready line is already drawn under the question, the prompt is not
    s.tickForTests(); s.tickForTests(); await settle();
    assert.deepEqual(st.sent, ['Enter'], 'the command was typed onto the trust list');
    st.screen = TRUSTQ + '\n' + PROMPT('').replace('> \n', '>\n');   // the prompt is here
    s.tickForTests(); await settle();
    assert.deepEqual(st.sent, ['Enter', 'C-u', '-l -- /logout']);
  } finally { s.resetForTests(); }
  /* Review 6: a prompt that never comes is shown as stuck after the usual moment, not left at "signing out" for the
     half hour. Nothing was typed. */
  const st2 = scripted(s, '');
  const Q2 = 'Accessing workspace:\n\n' + path.join(st2.root, 'agy-signin') + '\n\nDo you trust the contents of this project?\n\n> Yes, I trust this folder\n';
  st2.screen = Q2;
  try {
    s.start({ switchAccount: true });
    s.tickForTests(); await settle();
    st2.screen = Q2 + '\n' + READY;
    s.tickForTests(); st2.t += 10000; s.tickForTests(); await settle();
    assert.equal(s.status().state, 'signing-out', 'CONTROL: inside the usual moment it still waits');
    st2.t += 12000; s.tickForTests(); await settle();
    assert.equal(s.status().state, 'stuck', 'a prompt that never came left the switch at "signing out"');
    assert.equal(s.status().because, 'Antigravity did not show its prompt, so nothing was signed out');
    assert.deepEqual(st2.sent, ['Enter']);
    /* Review 7: when the prompt does come, it carries on by itself, as a slow start does. */
    s.tickForTests(); await settle();
    assert.equal(s.status().state, 'stuck', 'CONTROL: still no prompt, still stuck');
    st2.screen = Q2 + '\n' + PROMPT('').replace('> \n', '>\n');
    s.tickForTests(); s.tickForTests(); await settle();
    assert.deepEqual(st2.sent, ['Enter', 'C-u', '-l -- /logout'], 'a prompt that came late was never typed at');
    assert.equal(s.status().state, 'signing-out');
  } finally { s.resetForTests(); }
});

test('#9809 review 5: a switch that ends done never says "already signed in"', async () => {
  const s = require('./agysignin');
  const st = scripted(s, PROMPT(''));
  st.answer = { signedIn: true };
  s.setForTests({ forgetSignIn: () => {}, openFile: (file, done) => done(null) });
  try {
    const { id } = s.start({ switchAccount: true });
    await s.show(id);
    s.tickForTests(); await settle();
    st.screen = PROMPT('').replace('earlier@example.com', 'another@example.com');   // signed out and in again between two looks
    s.tickForTests(); s.tickForTests(); s.tickForTests(); await settle();
    assert.equal(s.status().state, 'done', 'CONTROL');
    assert.equal(s.status().already, undefined, 'a person who just signed out and in was told Google never asked');
  } finally { s.resetForTests(); }
});

test('#9809: the suggestion pattern is the measured line and nothing looser', () => {
  const { LOGOUT_PICK } = require('./agysignin');
  assert.ok(LOGOUT_PICK.test('> /logout  Log out                                         '), 'the measured line (capture-pane -p -J, agy 1.5.23)');
  assert.ok(!LOGOUT_PICK.test('> /logout'), 'the prompt holding the typed command is not the suggestion');
  assert.ok(!LOGOUT_PICK.test('  /logout  Log out'), 'a suggestion that is not the chosen line');
  assert.ok(!LOGOUT_PICK.test('> /login  Log in'));
  assert.ok(!LOGOUT_PICK.test('> /logout  Log out of every account'));
});
