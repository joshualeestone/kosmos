'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/* kosmos#9901: a Mac app was left on 0.8.44 for hours on a 0.8.45 board. The page answers the app's restart question
   with 'hold' for as long as What's New is open, and the app then waits for ever and never asks anyone (#4347's rule).
   The fix: the page says when What's New is the ONLY thing holding it, and the app restarts anyway when nobody is at
   the Mac, carrying What's New over to the new window.

   This file runs the APP's own question (relaunchPageQuestion, read from native-app/main.swift) against the PAGE's own
   restart code (lifted from web/index.html), so the two halves are tested where they meet. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const page = require('./test-support/page');

const SWIFT = fs.readFileSync(path.join(__dirname, 'native-app', 'main.swift'), 'utf8');
const SCRIPT = page.scriptOf(fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8'));

/* The question exactly as the app sends it: the Swift string literals of `static let relaunchPageQuestion`, joined. */
function appQuestion() {
  const at = SWIFT.indexOf('static let relaunchPageQuestion = ');
  assert.ok(at > 0, 'CONTROL: the app no longer has relaunchPageQuestion');
  const end = SWIFT.indexOf('\n    static', at + 10);
  const stmt = SWIFT.slice(at, end);
  const parts = [...stmt.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1].replace(/\\"/g, '"').replace(/\\\\/g, '\\'));
  assert.ok(parts.length >= 2, 'CONTROL: the question was not read');
  return parts.join('');
}

/* The page's restart answer, published as the page publishes it, with nothing typed or sent (updateNothingToLose true).
   whatsNewOpen: the What's New window is in the document. lastActivity: ms ago the person last used the window. */
function ask({ whatsNewOpen = false, pending = false, lastActivityAgo = 10 * 60 * 1000, loading = false, nothingToLose = true } = {}) {
  const win = { kosmosLastActivity: Date.now() - lastActivityAgo, kosmosWhatsNewPending: pending, kosmosWhatsNewSince: Date.now() };
  const doc = { readyState: loading ? 'interactive' : 'complete', getElementById: (id) => (id === 'whatsnew' && whatsNewOpen ? {} : null) };
  const pubs = SCRIPT.match(/^if \(typeof window !== 'undefined'\) window\.kosmos(SafeToRestart|RestartHoldWhy) = \(\) => \{\n[\s\S]*?\n\};$/mg) || [];
  assert.ok(pubs.some((p) => p.includes('kosmosSafeToRestart')), 'CONTROL: the page no longer publishes kosmosSafeToRestart');
  const lifted = page.liftAll(SCRIPT, ['restartHold'].concat(SCRIPT.includes('function restartHoldWhy(') ? ['restartHoldWhy'] : []));
  new Function('window', 'document', 'updateNothingToLose',
    page.liftConst(SCRIPT, 'RESTART_QUIET_MS') + '\n' + page.liftConst(SCRIPT, 'RESTART_WN_HOLD_MS') + '\n' + lifted + '\nfunction updateShowsOver() { return false; } function updateShowsLoss() { return false; } function updateShowsOnce() { return false; }\n' + pubs.join('\n'))(win, doc, () => nothingToLose);
  return new Function('window', 'document', 'return ' + appQuestion() + ';')(win, doc);
}

test('#9901: What\'s New open on a window nobody is using: the page tells the app that What\'s New is all that holds it', () => {
  assert.equal(ask({ whatsNewOpen: true }), 'hold-whatsnew',
    'the app hears only "hold", so an unattended Mac stays on the old app for as long as What\'s New is open');
});

test('#9901: the controls: closed What\'s New restarts at once, a person using the window still holds it, and so does a check in flight', () => {
  assert.equal(ask(), true, 'CONTROL: nothing open and nothing to lose: the restart goes ahead');
  assert.equal(ask({ whatsNewOpen: true, lastActivityAgo: 5 * 1000 }), 'hold', 'the person just used the window: a plain hold (the app asks only after two hours with no input)');
  assert.equal(ask({ pending: true }), 'hold', 'What\'s New still deciding (not yet open): a plain hold, as before');
  assert.equal(ask({ pending: true, whatsNewOpen: true }), 'hold', 'open while a check still decides: that check holds too, so a plain hold');
  assert.equal(ask({ whatsNewOpen: true, nothingToLose: false }), 'hold',
    'words not sent yet under What\'s New: a plain hold, never the unattended restart that would lose them');
  assert.equal(ask({ nothingToLose: false }), false, 'CONTROL: the same words with What\'s New closed are reported as would-lose');
  assert.equal(ask({ loading: true }), 'loading', 'a page still loading says so');
});

/* The carry: the old page hands the open What's New to the app as JSON; the new process puts it in
   window.kosmosWhatsNewCarried before the page loads, and the page records it as shown in sessionStorage. */
function carryPage({ open = false, carried, session = new Map(), activeAgo = 10 * 60 * 1000, nothingToLose = true } = {}) {
  const win = { kosmosWhatsNewCarried: carried, kosmosLastActivity: Date.now() - activeAgo };
  const sessionStorage = { getItem: (k) => (session.has(k) ? session.get(k) : null), setItem: (k, v) => session.set(k, String(v)) };
  const src = ['WN_CARRIED_SHOWN', 'RESTART_QUIET_MS', 'RESTART_WN_HOLD_MS', 'WN_MAX_TILES'].map((n) => page.liftConst(SCRIPT, n)).join('\n')
    + '\nlet WN_SHOWING = null;\n'
    + page.liftAll(SCRIPT, ['restartHoldWhy', 'wnCarry', 'wnTakeCarried', 'wnCarriedShown']) + '\nfunction updateShowsOver() { return false; } function updateShowsLoss() { return false; } function updateShowsOnce() { return false; }\n';
  const api = new Function('window', 'sessionStorage', 'document', 'updateNothingToLose', src
    + '\nreturn { wnCarry, wnTakeCarried, wnCarriedShown, show(v, h) { WN_SHOWING = { version: v, highlights: h }; } };')(
    win, sessionStorage, { getElementById: (id) => (id === 'whatsnew' && open ? {} : null) }, () => nothingToLose);
  return { api, win, session };
}
const H = [{ icon: 'spark', title: 'A thing', line: 'It does a thing.' }];

test('#9901: an open What\'s New is handed to the app, and the new page shows it once', () => {
  const old = carryPage({ open: true });
  old.api.show('0.8.46', H);
  const handed = old.api.wnCarry();
  assert.deepEqual(JSON.parse(handed), { version: '0.8.46', highlights: H }, 'the open What\'s New was not handed over');
  const fresh = carryPage({ carried: JSON.parse(handed) });
  assert.deepEqual(fresh.api.wnTakeCarried('0.8.46'), H, 'the new page did not get it back');
  // Handed in the shape the app keeps, so the app never refuses the lot: no empty tiles, no extra keys, at most five.
  const odd = carryPage({ open: true });
  const tile = (i) => ({ icon: 'spark', title: 'T' + i, line: 'L' + i, extra: 1 });
  odd.api.show('0.8.46', [{ icon: 'spark', title: 'No line' }, tile(1), tile(2), tile(3), tile(4), tile(5), tile(6)]);
  assert.deepEqual(JSON.parse(odd.api.wnCarry()).highlights, [1, 2, 3, 4, 5].map((i) => ({ icon: 'spark', title: 'T' + i, line: 'L' + i })),
    'the page hands over what the app would refuse');
  // kosmos#10681: an App Store badge survives the carry (the app's filter keeps it too); CONTROL, none is added.
  const badged = carryPage({ open: true });
  badged.api.show('0.8.57', [{ icon: 'phone', title: 'On iPhone', line: 'In the App Store.', badge: 'app-store' }, ...H]);
  assert.deepEqual(JSON.parse(badged.api.wnCarry()).highlights, [{ icon: 'phone', title: 'On iPhone', line: 'In the App Store.', badge: 'app-store' }, ...H]);
  assert.match(SWIFT, /for k in \["icon", "title", "line", "badge"\]/, 'the app drops the badge the page hands over');
  const empty = carryPage({ open: true });
  empty.api.show('0.8.46', [{ icon: 'spark' }]);
  assert.equal(empty.api.wnCarry(), 'nothing', 'nothing showable is handed over as \'nothing\' (restart without), never false (wait)');
  fresh.api.wnCarriedShown();
  assert.equal(fresh.win.kosmosWhatsNewCarried, null);
  assert.equal(fresh.session.get('kosmos-whatsnew-carried-shown'), '1', 'a reload would show it again');
});

test('#9901: the carry\'s controls: nothing open hands nothing, another version is not shown, and an old page keeps it', () => {
  const closed = carryPage({ open: false });
  closed.api.show('0.8.46', H);
  assert.equal(closed.api.wnCarry(), false, 'a closed What\'s New was handed over');
  for (const [why, opts] of [['the person came back to the window', { activeAgo: 1000 }], ['words were typed', { nothingToLose: false }]]) {
    const late = carryPage({ open: true, ...opts });
    late.api.show('0.8.46', H);
    assert.equal(late.api.wnCarry(), false, why + ' during the hand-over, and the restart went ahead over them');
  }
  assert.equal(carryPage({ carried: { version: '0.8.46', highlights: H } }).api.wnTakeCarried('0.8.47'), null,
    'last version\'s words shown under a newer number');
  const fresh = carryPage({ carried: { version: '0.8.46', highlights: H } });
  fresh.api.wnTakeCarried('0.8.46');
  assert.deepEqual(fresh.win.kosmosWhatsNewCarried, { version: '0.8.46', highlights: H },
    'only reading it (a page that then returns early, such as an old page) must not use it up');
});

test('#9901: whatsNewCheck opens the carried words even though the board says they were seen', async () => {
  let opened = null;
  const posts = [];
  const fetch = async (url, opts) => {
    if (opts && opts.method === 'POST') { posts.push(url); return { ok: true, text: async () => '' }; }
    return { ok: true, json: async () => ({ current: '0.8.46', seen: '0.8.46', highlights: null }) };
  };
  let shown = 0;
  const run = (carried) => new Function('fetch', 'window', 'document', 'wnTakeCarried', 'wnCarriedShown', 'wnOpen', 'wnNewer', 'bakedVersion',
    page.liftAll(SCRIPT, ['whatsNewCheck']) + '\nreturn whatsNewCheck();')(
    fetch, {}, { querySelector: () => null }, () => carried, () => { shown += 1; }, (v, h) => { opened = { v, h }; }, () => true, () => null);
  await run(null);
  assert.equal(opened, null, 'CONTROL: seen already and nothing carried: nothing opens');
  assert.equal(shown, 0);
  await run(H);
  assert.deepEqual(opened, { v: '0.8.46', h: H }, 'the carried What\'s New did not open in the new window');
  assert.equal(shown, 1, 'opened but not recorded as shown, so a reload opens it again');
});

/* The app's side of the carry is AppKit and process wiring the self-test cannot run, so its four steps are pinned here. */
test('#9901: the app keeps the carry only for this restart, and drops it whenever the restart does not happen', () => {
  const at = SWIFT.indexOf('if page == .holdWhatsNew, let web = self.webView {');
  assert.ok(at > 0, 'the carry is no longer asked for before an unattended restart');
  const block = SWIFT.slice(at, SWIFT.indexOf('} else { go() }', at));
  assert.match(block, /evaluateJavaScript\(Self\.carryWhatsNewQuestion\)/, 'the page is not asked for the open What\'s New');
  assert.match(block, /UserDefaults\.standard\.set\(\["json": json, "at": [^\]]*"pid": Int\(getpid\(\)\)\],\s*forKey: Self\.carryWhatsNewKey\)/,
    'what the page handed over is not kept for the new process');
  // What each answer leads to is the self-test's (handOver, afterHandOver); here, that the app acts on those answers.
  assert.match(block, /let answer = Self\.handOver\(result\)/, 'the page\'s answer is not read through handOver');
  assert.match(block, /else if Self\.afterHandOver\(answer, cameBack: false, dialogOpen: false\) == \.wait \{[\s\S]*?stepRelaunch\(/,
    'a page that says no is restarted over anyway');
  const go = SWIFT.slice(SWIFT.lastIndexOf('let go = {', at), at);
  assert.match(go, /let cameBack = page == \.holdWhatsNew && NSApp\.isActive && Self\.systemIdleSeconds\(\) < Self\.relaunchWhatsNewAttended/,
    'a person who came back during the hand-over is not asked about again');
  assert.match(go, /if Self\.afterHandOver\(nil, cameBack: cameBack, dialogOpen: self\.ownDialogOpen\) == \.wait \{[^}]*?UserDefaults\.standard\.removeObject\(forKey: Self\.carryWhatsNewKey\)/,
    'a restart sent back to waiting by a dialog leaves the carry for a later restart');
  const failed = SWIFT.slice(SWIFT.indexOf('logLine("relaunch FAILED:'), SWIFT.indexOf('/* #4347: nobody asked for a silent restart'));
  assert.match(failed, /UserDefaults\.standard\.removeObject\(forKey: Self\.carryWhatsNewKey\)/,
    'a failed restart leaves the carry, so a reopen within two hours shows What\'s New again');
  assert.match(SWIFT, /if isMainWindow, let source = delegate\.carriedWhatsNew\(\) \{\s*config\.userContentController\.addUserScript\(WKUserScript\(source: source, injectionTime: \.atDocumentStart/,
    'the new process does not put the carry in front of the page');
  // The page records the carry as shown under one name; the app's script must read the same one, or every reload shows it.
  const key = page.liftConst(SCRIPT, 'WN_CARRIED_SHOWN').match(/'([^']+)'/)[1];
  assert.ok(SWIFT.includes("sessionStorage.getItem('" + key + "') !== '1'"), 'the app checks a different shown-name from the page\'s ' + key);
  // Only the person's window takes the carry: a self-test's web view built first would use it up.
  assert.ok(SWIFT.includes('if isMainWindow, let source = delegate.carriedWhatsNew() {'), 'any web view can take the carry');
  assert.equal(SWIFT.split('isMainWindow: true)').length - 1, 1, 'exactly one web view (the main window) may take the carry');
  // The app keeps at most as many highlights as the board serves, or a full What's New would be dropped without a sign.
  assert.ok(SWIFT.includes('list.count <= ' + require('./engine/whatsnew').MAX_HIGHLIGHTS + ' else'), 'the carry\'s cap differs from MAX_HIGHLIGHTS');
  assert.match(block, /self\.noteRelaunch\([^)]*carried: false\)/, 'a page that takes the hold back is logged under the wrong reason');
  // A failed restart's line names the step the code then takes: the person is told when they asked, or on the last
  // silent try (the `self.silentRelaunchFailures < Self.silentRelaunchFailureLimit` retry just below).
  const fail = SWIFT.slice(SWIFT.indexOf('logLine("relaunch FAILED:'), SWIFT.indexOf('let f = NSAlert()', SWIFT.indexOf('logLine("relaunch FAILED:')));
  assert.match(fail, /let tellsPerson = asked \|\| self\.silentRelaunchFailures \+ 1 >= Self\.silentRelaunchFailureLimit/);
  assert.match(fail, /self\.silentRelaunchFailures \+= 1\s*\n\s*if self\.silentRelaunchFailures < Self\.silentRelaunchFailureLimit \{/,
    'the retry rule moved, so the logged step may no longer match it');
  // A restart called off at the hand-over is logged, so the log's last word is not a restart that never came.
  assert.match(block, /went = true\s*\n\s*self\.noteRelaunch\(mine: mine, theirs: theirs, step: \.wait/, 'a page that says no is not logged');
  assert.match(go, /if Self\.afterHandOver\(nil, cameBack: cameBack, dialogOpen: self\.ownDialogOpen\) == \.wait \{\s*\/\/[^\n]*\n\s*self\.noteRelaunch\(mine: mine, theirs: theirs, step: \.wait/,
    'a restart called off by a dialog or a returning person is not logged');
});
