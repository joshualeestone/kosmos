'use strict';
/**
 * kosmos#9827 slice 2, the page's and the Mac app's halves (the board's half is server.macinuse-9827.test.js): the app
 * says whether this Mac is in use and can show Kosmos's own notice; the page carries that on its status poll
 * (?macuse=1), and tells the board when the app showed a message, so the board does not send it to the phone.
 * The app's rules (in use, can show) are rows of --kosmos-app-notice-selftest, which the bundle build runs; here, the
 * page's logic by running it, and the app's wiring by its source.
 *
 *   node --test native-app.macinuse-9827.test.js
 */
require('./test-support/tmpscope');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const nodePath = require('node:path');
const page = require('./test-support/page');

const PAGE = fs.readFileSync(nodePath.join(__dirname, 'web', 'index.html'), 'utf8');
const SCRIPT = page.scriptOf(PAGE);
const SWIFT = fs.readFileSync(nodePath.join(__dirname, 'native-app', 'main.swift'), 'utf8');

/* macNoticeUseQuery run against a stand-in clock and presence record. */
function queryWith(presence, now) {
  const fn = new Function('MAC_PRESENCE', 'Date', page.lift(SCRIPT, 'macNoticeUseQuery') + '\nreturn macNoticeUseQuery;');
  return fn(presence, { now: () => now })();
}

test('the poll says in use only on a fresh answer of in use AND can show', () => {
  assert.equal(queryWith({ use: true, at: 1000 }, 1000 + 4000), '?macuse=1', 'answered 4 s ago, in use and can show');
  assert.equal(queryWith({ use: true, at: 1000 }, 1000 + 16000), '', 'CONTROL: an app that stopped answering 16 s ago holds nothing back');
  assert.equal(queryWith({ use: false, at: 1000 }, 1000 + 1000), '', 'CONTROL: not in use, or cannot show: the phone push goes as before');
  assert.equal(queryWith({ use: false, at: 0 }, 1000), '', 'never answered (an older app, a browser): the starting record says nothing');
  assert.equal(queryWith({ use: true, at: 5000 }, 1000), '', 'an answer from the future (a clock that went back) counts for nothing');
});

test('the app\'s answer counts as in use only when it says BOTH in use and can show, as real booleans', () => {
  const at = SCRIPT.indexOf("addEventListener('kosmos-notice-presence'");
  assert.ok(at > 0, 'the page listens for the app\'s answer');
  const body = SCRIPT.slice(at, at + 400);
  assert.match(body, /MAC_PRESENCE\.use = !!\(d && d\.use === true && d\.show === true\);/);
  assert.match(body, /MAC_PRESENCE\.at = Date\.now\(\);/);
});

test('the status poll carries it, and asks the app again on every poll, in the Mac app only', () => {
  assert.match(SCRIPT, /const statusUrl = '\/api\/status' \+ \(typeof macNoticeUseQuery === 'function' \? macNoticeUseQuery\(\) : ''\);\s*const res = await fetch\(statusUrl,/);
  assert.match(SCRIPT, /try \{ macNoticeAskPresence\(\); \} catch/);
  const asked = [];
  const run = (window) => new Function('window', page.lift(SCRIPT, 'macNoticeAskPresence') + '\nreturn macNoticeAskPresence;')(window)();
  run({ webkit: { messageHandlers: { kosmosNotify: { postMessage: (m) => asked.push(m) } } } });
  assert.deepEqual(asked, [{ presence: true }], 'in the Mac app: one question, no other field');
  run({});   // a browser: no bridge, nothing asked, nothing thrown
  assert.equal(asked.length, 1);
});

test('"shown" from the app goes to the board as its session and nothing else', () => {
  const at = SCRIPT.indexOf("addEventListener('kosmos-notice-shown'");
  assert.ok(at > 0, 'the page listens for the app\'s "shown"');
  const body = SCRIPT.slice(at, at + 600);
  assert.match(body, /fetch\('\/api\/mac-notice\/shown', \{ method: 'POST', headers: \{ 'content-type': 'application\/json' \}, body: JSON\.stringify\(\{ session: s \}\)/);
  assert.match(body, /if \(typeof s !== 'string' \|\| !s\) return;/);
});

test('the app answers the page\'s question, and says "shown" only for a notice macOS took, or for the conversation in front', () => {
  assert.match(SWIFT, /if d\["presence"\] != nil \{ tellPagePresence\(\); return \}/);
  // Shown only on success: the error branch logs and says nothing, so a failed notice leaves the phone's push to go.
  assert.match(SWIFT, /if let err \{ DispatchQueue\.main\.async \{ logLine\("#9827: the notice was not posted: [^"]*"\) \} \}\s*(\/\/[^\n]*\n\s*)+else \{\s*UNUserNotificationCenter\.current\(\)\.getNotificationSettings \{ st in\s*let onScreen = Self\.macCanShow\(on: true, authorized: st\.authorizationStatus == \.authorized,\s*alertsOn: st\.alertSetting == \.enabled, bannerStyle: st\.alertStyle != \.none\)\s*DispatchQueue\.main\.async \{ if onScreen \{ self\.tellPageShown\(notice\.session\) \} \}/,
    'shown only for a notice macOS took AND shows on screen (review 5: alerts set to None never counts)');
  // Not posted because the person reads that conversation in front: seen. Not posted because switched off: not seen.
  assert.match(SWIFT, /if macNoticesOn && front && notice\.open \{ tellPageShown\(notice\.session\) \}/);
  const inUse = SWIFT.slice(SWIFT.indexOf('func macInUseNow()'), SWIFT.indexOf('func tellPagePresence()'));
  assert.match(inUse, /CGEventSource\.secondsSinceLastEventType\(\.combinedSessionState/);
  assert.match(inUse, /CGSSessionScreenIsLocked/);
  const presence = SWIFT.slice(SWIFT.indexOf('func tellPagePresence()'), SWIFT.indexOf('func tellPageShown('));
  assert.match(presence, /let use = macInUseNow\(\)/);
  // Review 2: an idle or locked Mac viewing the same board (the mini, while Josh uses his laptop) never says "shown".
  const shownFn = SWIFT.slice(SWIFT.indexOf('func tellPageShown('), SWIFT.indexOf('func tellPageShown(') + 300);
  assert.match(shownFn, /^func tellPageShown\(_ session: String\) \{\s*guard macInUseNow\(\) else \{ return \}/);
  assert.match(presence, /authorized: st\.authorizationStatus == \.authorized,\s*alertsOn: st\.alertSetting == \.enabled, bannerStyle: st\.alertStyle != \.none/);
  assert.match(presence, /guard Bundle\.main\.bundleIdentifier != nil, on, use else \{ send\(false\); return \}/);
});

test('the rules for in use and can show are self-test rows, with their controls', () => {
  const st = SWIFT.slice(SWIFT.indexOf('if CommandLine.arguments.contains("--kosmos-app-notice-selftest")'));
  for (const row of [
    'use(120, false, false, "CONTROL: 2 minutes untouched',
    'use(3, true, false, "CONTROL: screen locked',
    'show(false, true, true, true, false, "CONTROL: Kosmos\'s switch off',
    'show(true, false, true, true, false, "CONTROL: macOS never allowed Kosmos',
    'show(true, true, true, true, true, "switched on, allowed',
  ]) assert.ok(st.includes(row), 'missing self-test row: ' + row);
});
