'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * #5481: the microphone permission lines the card waits on must be readable on a person's Mac. logLine writes only
 * the test harness's file (/tmp/kosmos-app-test, which a real Mac does not have), so those lines went nowhere. They
 * now go through logToSystem, which also writes macOS's unified log. Only lines built from fixed words, states and
 * times may: logLine's other callers carry the board URL with its token (#1946), page titles and file names, so
 * logLine itself must never write the unified log.
 *   node --test native-app.applog-5481.test.js
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = fs.readFileSync(path.join(__dirname, 'native-app', 'main.swift'), 'utf8');

/* The body of `func <name>(_ s: String)`, from its opening brace to the matching close. */
function bodyOf(name) {
  const at = SRC.indexOf('func ' + name + '(_ s: String) {');
  assert.ok(at >= 0, 'CONTROL: func ' + name + '(_ s: String) is gone from main.swift');
  const open = SRC.indexOf('{', at);
  let depth = 0;
  for (let i = open; i < SRC.length; i += 1) {
    if (SRC[i] === '{') depth += 1;
    else if (SRC[i] === '}') { depth -= 1; if (depth === 0) return SRC.slice(open + 1, i); }
  }
  throw new Error('CONTROL: ' + name + ' has no closing brace');
}

/* Each `logToSystem(` call outside its own definition, with its full argument text (to the matching paren). */
function systemCalls() {
  const out = [];
  const re = /logToSystem\(/g;
  let m;
  while ((m = re.exec(SRC))) {
    if (SRC.slice(Math.max(0, m.index - 5), m.index) === 'func ') continue;
    let depth = 0;
    for (let i = m.index + 'logToSystem'.length; i < SRC.length; i += 1) {
      if (SRC[i] === '(') depth += 1;
      else if (SRC[i] === ')') { depth -= 1; if (depth === 0) { out.push(SRC.slice(m.index, i + 1)); break; } }
    }
  }
  return out;
}

test('#5481: logLine never writes the unified log (its callers carry the board token, titles and file names)', () => {
  const body = bodyOf('logLine');
  assert.ok(body.includes('logFilePath'), 'CONTROL: this is not logLine\'s body');
  assert.doesNotMatch(body, /NSLog|os_log|Logger\(|logToSystem/, 'logLine writes the unified log: every caller\'s line, the tokenized board URL among them, would be kept there for days');
});

test('#5481: logToSystem writes the unified log with a fixed format, and the harness file too', () => {
  const body = bodyOf('logToSystem');
  assert.match(body, /os_log\("%\{public\}@", s\)/, 'logToSystem does not write the unified log as a readable (public) line');
  /* kosmos#9901: NSLog("%@", s) is stored as <private>, so the line could not be read on a real Mac. */
  assert.doesNotMatch(body, /NSLog\(/, 'logToSystem writes through NSLog, whose argument the unified log keeps as <private>');
  assert.match(body, /logLine\(s\)/, 'the harness file no longer gets the line');
});

test('#5481: only the fixed-word lines go to the unified log (voice, #5311 voice ended, tls-pin, failed download, #8121, the #9901 restart, the #10116 idle restart, the #10619 notice permission, the #10069 dock badge), and none carries a URL, title, name or path', () => {
  const calls = systemCalls();
  assert.equal(calls.length, 17, 'logToSystem has ' + calls.length + ' callers; each new one needs its content checked and this count raised:\n' + calls.join('\n'));
  // kosmos#10069: the Dock badge's state, fixed words and the count from badgeStateWords (pinned in native-app.dock-badge-3996.test.js).
  assert.ok(calls.some((c) => c === 'logToSystem("dock badge: " + state)'), 'the #10069 dock badge line is not one of them, as written');
  // kosmos#10069 again: what macOS answered about notifications and badges, fixed words from badgeAnswerWords.
  assert.ok(calls.some((c) => c === 'logToSystem("dock badge: macOS says " + words)'), 'the #10069 macOS answer line is not one of them, as written');
  // kosmos#10069 review 1: a failing board read, and its recovery, so the log never reads a failure as nothing waiting.
  for (const c of ['logToSystem("dock badge: /api/status " + (code.map { "answered \\($0)" } ?? "did not answer") + "; the badge clears if it keeps failing")',
    'logToSystem("dock badge: the board answers again")', 'logToSystem("dock badge: the board answers again (through the page)")']) {
    assert.ok(calls.includes(c), 'a #10069 badge read line is not one of them, as written: ' + c);
  }
  assert.ok(calls.some((c) => c.startsWith('logToSystem("voice: back from Settings (')), 'the return-from-Settings line is not one of them');
  assert.ok(calls.some((c) => c.startsWith('logToSystem("voice: speech permission ')), 'the speech permission answer line is not one of them');
  // kosmos#10619: macOS's answer to the notification question; its values are pinned in native-app.noprompt-10619.test.js.
  assert.ok(calls.some((c) => c === 'logToSystem("#10619: macOS notification permission " + answer + " (asked from " + asker + failure + ")")'), 'the #10619 notice permission line is not one of them, as written');
  /* kosmos#9901 review 1: the Settings pane comes from the page's message, so the line names it from a fixed pair, never
     the string the page sent. */
  const back = calls.find((c) => c.startsWith('logToSystem("voice: back from Settings ('));
  assert.ok(back.startsWith('logToSystem("voice: back from Settings (" + (settingsPane == "mic" ? "mic" : "speech") + ", '), 'the back-from-Settings line writes the page-chosen pane as it came: ' + back);
  assert.equal((back.match(/settingsPane/g) || []).length, 1, 'settingsPane reaches the line other than through the fixed pair: ' + back);
  /* review 3: the two voice permission lines may add only these values (fixed state names, fixed event kinds, numbers);
     with them and every string literal taken out, nothing but + may be left. */
  const onlyAllowed = (call, allowed) => {
    let rest = call;
    for (const a of allowed) rest = rest.split(a).join('');
    rest = rest.replace(/"[^"\\]*"/g, '');
    return /^logToSystem\([\s+]*\)$/.test(rest) ? '' : rest;
  };
  assert.equal(onlyAllowed(back, ['(settingsPane == "mic" ? "mic" : "speech")', '\\(Int(Date().timeIntervalSince(at)))', 'Self.statusName(SFSpeechRecognizer.authorizationStatus())',
    'Self.statusName(AVCaptureDevice.authorizationStatus(for: .audio))', '(outcome.event?["kind"] ?? (outcome.keepOpen ? "still open" : "closed"))']), '', 'the back-from-Settings line adds a value besides the fixed ones');
  const perm = calls.find((c) => c.startsWith('logToSystem("voice: speech permission '));
  assert.equal(onlyAllowed(perm, ['Self.statusName(speechBefore)', 'Self.statusName(status)', '\\(Int(Date().timeIntervalSince(asked) * 1000))']), '', 'the speech permission line adds a value besides the fixed ones');
  // kosmos#9901 review 1 (#5311): the dictation error line, error domains and codes only, was NSLog and so unreadable.
  assert.ok(calls.some((c) => c === 'logToSystem(said)'), 'the #5311 voice-ended line is not one of them');
  /* review 2: `said` is built from filtered error domains, codes and the fixed reason words, nothing else. */
  /* Compared with all whitespace removed, so rewrapping the statement does not matter. */
  const squash = (x) => x.replace(/\s+/g, '');
  assert.ok(squash(SRC).includes(squash('let said = "voice: ended, " + logSafeDomain(error.domain) + " " + String(error.code) + (under.map { ", under " + logSafeDomain($0.domain) + " " + String($0.code) } ?? "") + " -> " + (reason.isEmpty ? "(our own stop)" : reason)')), 'the voice-ended line is built from something besides filtered domains, codes and the reason');
  assert.match(SRC, /func logSafeDomain\(_ d: String\) -> String \{ d\.filter \{ \$0\.isASCII && \(\$0\.isLetter \|\| \$0\.isNumber \|\| \$0 == "\."\) \} \}/, 'logSafeDomain no longer keeps only ASCII letters, digits and dots');
  assert.equal((SRC.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '').match(/NSLog\(/g) || []).length, 0, 'an NSLog call is left in main.swift; its argument reaches the unified log as <private>');
  /* review 5: logToSystem is the ONE writer of the unified log, so its caller pin covers every line there: no os_log or
     Logger anywhere else (comments aside). */
  const code = SRC.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  assert.equal((code.match(/\bos_log\(/g) || []).length, 1, 'os_log is called outside logToSystem; that line skips the caller pin');
  assert.equal((code.match(/\bLogger\(/g) || []).length, 0, 'a Logger writes the unified log outside logToSystem');
  assert.match(bodyOf('logToSystem'), /\bos_log\(/, 'the one os_log call is not inside logToSystem');
  // kosmos#6589 follow-up: an S-7c refusal and an unanswered pin ask, in fixed words (no host), so a person's Mac keeps them.
  assert.ok(calls.some((c) => c.startsWith('logToSystem(mismatch ? "tls-pin: refused a computer: ')), 'the tls-pin refusal line is not one of them');
  assert.ok(calls.some((c) => c.startsWith('logToSystem("tls-pin: the board did not answer (status ')), 'the tls-pin unanswered-ask line is not one of them');
  // kosmos#7193 review 2: a refusal held back while an alert is on screen, fixed words, no computer name.
  assert.ok(calls.some((c) => c === 'logToSystem("tls-pin: an alert or another sheet is already on screen, so this refusal is not shown")'), 'the held-back line is not one of them');
  // kosmos#5167 (11-06): a failed download, in error domains and numbers only (downloadFailureCodes): never its file or address.
  assert.ok(calls.some((c) => c === 'logToSystem("#5167: a download failed (" + downloadFailureCodes(error) + ")")'), 'the failed-download line is not one of them');
  // kosmos#8121 (re-land): an always-allowed computer not confirmed on this account, fixed words, no computer name.
  for (const line of ['#8121: an always-allowed computer is not on this Kosmos+ account any more, so it was forgotten and is asked about',
    "#8121: this computer's Kosmos+ account list could not be read, so an always-allowed computer is asked about"]) {
    assert.ok(calls.some((c) => c === 'logToSystem("' + line + '")'), 'the #8121 line is not one of them, in fixed words: ' + line);
  }
  // The tls-pin lines may interpolate only the HTTP status and concatenate nothing, so no computer address (or any other
  // value a person or a page chose) can reach the unified log through them, whatever a variable is called.
  for (const c of calls.filter((x) => x.includes('tls-pin'))) {
    const rest = c.replace('\\(code.map(String.init) ?? "none")', '');
    assert.doesNotMatch(rest, /\\\(|\+/, 'a tls-pin unified-log line interpolates or concatenates something besides the HTTP status: ' + c);
  }
  // kosmos#10116: a connect Mac restarting itself onto an installed update while idle, in fixed words (no version or page).
  assert.ok(calls.some((c) => c === 'logToSystem("#10116: restarting onto an installed update while idle")'), 'the #10116 idle-restart line is not one of them, in fixed words');
  // kosmos#9901: the restart-onto-a-new-version loop, one line per change of its answer, built by relaunchLogLine.
  assert.ok(calls.some((c) => c === "logToSystem(line)"), "the #9901 restart line is not one of them");
  // Its `line` is a local that only relaunchLogLine fills, inside noteRelaunch, which takes the parts and never a string;
  // relaunchLogLine writes nothing unless both versions are a.b.c (its rows in the stale self-test).
  const note = SRC.match(/private func noteRelaunch\(([^)]*)\) \{\n([\s\S]*?)\n    \}/);
  assert.ok(note, 'noteRelaunch is gone');
  assert.doesNotMatch(note[1], /: String\?|_ line/, 'noteRelaunch takes a line from its caller, so the caller decides what reaches the unified log');
  assert.match(note[2], /let line = Self\.relaunchLogLine\(/, 'noteRelaunch logs something other than what relaunchLogLine built');
  assert.equal((SRC.match(/logToSystem\(line\)/g) || []).length, 1, 'logToSystem(line) is called from somewhere other than noteRelaunch');
  assert.ok(note[2].includes('logToSystem(line)'));
  for (const c of calls) {
    assert.doesNotMatch(c, /url|URL|absoluteString|title|Title|path|Path|name\b|token|Token|body\[/, 'a unified-log line carries something a page, a person or the board token could be in: ' + c);
  }
});
