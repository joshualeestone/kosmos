'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#10619 (Josh 12-09: never shown macOS's notification question, yet his Mac said not allowed): the app asks macOS
 * from a message notice only while Kosmos is the app in front, and macOS's answer goes to macOS's own log in fixed words.
 *   node --test native-app.noprompt-10619.test.js
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = fs.readFileSync(path.join(__dirname, 'native-app', 'main.swift'), 'utf8');
const code = SRC.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

function bodyFrom(src, head) {
  const at = src.indexOf(head);
  assert.ok(at >= 0, 'CONTROL: ' + head + ' is gone from main.swift');
  const open = src.indexOf('{', at);
  let depth = 0;
  for (let i = open; i < src.length; i += 1) {
    if (src[i] === '{') depth += 1;
    else if (src[i] === '}') { depth -= 1; if (depth === 0) return src.slice(open + 1, i); }
  }
  throw new Error('CONTROL: ' + head + ' has no closing brace');
}

test('#10619: a message notice asks macOS only while Kosmos is in front', () => {
  const said = bodyFrom(code, 'func pageSaidNotice(');
  const nd = said.indexOf('case .notDetermined:');
  const denied = said.indexOf('case .denied:', nd);
  assert.ok(nd >= 0 && denied > nd, 'CONTROL: the .notDetermined arm is gone');
  const arm = said.slice(nd, denied);
  const mainAt = arm.indexOf('DispatchQueue.main.async {');
  const guardAt = arm.indexOf('guard self.noticeQuestionSeen else { self.noticeAskOwed = true; self.tellPageNoticeSetting(); return }');
  const askAt = arm.indexOf('self.askNoticePermissionOnce(from: "a message")');
  assert.ok(askAt >= 0, 'CONTROL: the message notice no longer asks at all');
  assert.ok(guardAt >= 0 && guardAt < askAt, 'the message notice asks macOS while Kosmos may be behind other windows, or drops it without owing the question');
  assert.ok(mainAt >= 0 && mainAt < guardAt, 'the in-front check is not on the main thread (NSApp.isActive and noticeAskOwed belong to it)');
});

test('#10619: a question owed from behind other windows is asked when Kosmos next comes to the front', () => {
  assert.match(code, /var noticeAskOwed = false/, 'no record that a question is owed');
  assert.match(code, /macNoticesOn = on\.boolValue\n\s*if on\.boolValue \{ askOwedNoticePermission\(\) \}/, 'switching the Mac notices on does not ask a question owed while they were off');
  assert.match(code, /@objc func applicationDidBecomeActive\(_ notification: Notification\) \{ askOwedNoticePermission\(\) \}/, 'coming to the front does not ask the owed question (or the delegate method is not visible to the runtime)');
  assert.match(code, /func windowDidBecomeKey\(_ notification: Notification\) \{ windowClosedByPerson = false; askOwedNoticePermission\(\) \}/, 'restoring a minimised window does not ask the owed question');
  // Round 2: an active app with its window minimised or behind shows nothing, so "seen" is the notice path's own `front`.
  assert.match(code, /var noticeQuestionSeen: Bool \{ NSApp\.isActive && \(window\?\.isKeyWindow \?\? false\) && !\(window\?\.isMiniaturized \?\? true\) \}/, 'the question counts as seen with the window minimised or not key');
  assert.match(code, /let front = NSApp\.isActive && \(window\?\.isKeyWindow \?\? false\) && !\(window\?\.isMiniaturized \?\? true\)/, 'CONTROL: the notice path\'s own front test changed; keep noticeQuestionSeen the same');
  const owed = bodyFrom(code, 'func askOwedNoticePermission()');
  assert.match(owed, /guard noticeAskOwed, macNoticesOn, Bundle\.main\.bundleIdentifier != nil else \{ return \}/, 'asks with nothing owed, or with the switch off');
  const main = owed.indexOf('DispatchQueue.main.async {');
  const nd = owed.indexOf('guard st.authorizationStatus == .notDetermined else { self.noticeAskOwed = false; return }');
  const front = owed.indexOf('guard self.noticeAskOwed, self.noticeQuestionSeen else { return }');
  const clear = owed.indexOf('self.noticeAskOwed = false\n');
  const ask = owed.indexOf('self.askNoticePermissionOnce(from: "a message")');
  assert.ok(main >= 0 && main < nd, 'the owed ask does not read its state on the main thread');
  assert.ok(nd >= 0 && nd < ask, 'asks again after macOS already has an answer');
  assert.ok(front > nd && front < ask, 'asks while Kosmos has gone behind other windows again');
  assert.ok(clear > front && clear < ask, 'the owed question is not cleared before it is asked, so it could be asked twice');
});

test('#10619: the Settings button still asks with Kosmos brought forward first', () => {
  const ask = bodyFrom(code, 'func askNoticePermission()');
  const act = ask.indexOf('NSApp.activate(ignoringOtherApps: true)');
  const q = ask.indexOf('askNoticePermissionOnce(from: "Settings")');
  assert.ok(act >= 0 && q > act, 'the Settings button asks without bringing Kosmos forward first');
});

test('#10619: macOS\'s answer is logged through logToSystem in fixed words, error domain and code only', () => {
  const once = bodyFrom(code, 'func askNoticePermissionOnce(');
  assert.match(once, /requestAuthorization\(options: \[\.alert, \.sound, \.badge\]\) \{ granted, error in/, 'the error from requestAuthorization is dropped');
  assert.doesNotMatch(once, /\blogLine\(/, 'the answer goes only to the test harness file (logLine), which a real Mac never writes');
  const at = once.indexOf('logToSystem(');
  assert.ok(at >= 0, 'the answer is not written to macOS\'s log');
  let depth = 0, end = -1;
  for (let i = at + 'logToSystem'.length; i < once.length; i += 1) {
    if (once[i] === '(') depth += 1;
    else if (once[i] === ')') { depth -= 1; if (depth === 0) { end = i; break; } }
  }
  let rest = once.slice(at, end + 1);
  // Each value the line adds is one of these three, and each is built from fixed words or an error's domain and code.
  for (const line of ['let answer: String = granted ? "given" : "not given"', 'let asker: String = from == "Settings" ? "Settings" : "a message"',
    'if let ns = error as NSError? { failure = ", error " + logSafeDomain(ns.domain) + " " + String(ns.code) }']) {
    assert.ok(once.includes(line), 'a value on the permission line is no longer built from fixed words: ' + line);
  }
  assert.equal((once.match(/failure = /g) || []).length, 2, 'failure is set somewhere besides its empty start and the error arm');
  rest = rest.replace(/\b(answer|asker|failure)\b/g, '');
  rest = rest.replace(/"[^"\\]*"/g, '');
  assert.match(rest, /^logToSystem\([\s+]*\)$/, 'the permission line adds a value besides the fixed words, the caller name pair and the error domain and code: ' + rest);
  // CONTROL: the same check sees a free value.
  assert.doesNotMatch('logToSystem("x " + from)'.replace(/"[^"\\]*"/g, ''), /^logToSystem\([\s+]*\)$/, 'CONTROL: the check cannot see a free value');
});
