'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#10445: going home from another computer's page when this computer's own board does not answer.
 *
 * BEFORE. View > Back to This Computer (and a click on the person's own row, which runs it) ran a plain
 * `kosmos start`, which reads a held port as already running, then loaded the board's page. With a board that held
 * its port and said nothing, the load never came and, on a computer that runs agents, its failure said nothing:
 * the window stayed on the other computer as if the click had done nothing.
 *
 * NOW. The action asks this computer's board first (the wake path's /api/health probe):
 *   - it answers, however slowly: go home, nothing offered;
 *   - it holds the port and says nothing, twice: the person is OFFERED a restart, and it happens only on their press;
 *   - it is down: start it and go home, as before.
 * And a failed load of this computer's own board page is said on a computer that runs agents too.
 *
 * WHAT IS READ HERE. The Swift cannot run in the node suite, so the wiring is read from source. The decision table
 * itself is run from the compiled app by tools/test-scan-hatch-symlink-2125b.sh (CI's Mac) and by the build gate.
 *
 *   node --test native-app.homeprobe-10445.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = fs.readFileSync(path.join(__dirname, 'native-app', 'main.swift'), 'utf8');
function body(sig) {
  const at = SRC.indexOf(sig);
  assert.notEqual(at, -1, sig + ' is gone from main.swift');
  return SRC.slice(at, SRC.indexOf('\n    }\n', at) + 6);
}
function topLevel(sig) {
  const at = SRC.indexOf(sig);
  assert.notEqual(at, -1, sig + ' is gone from main.swift');
  return SRC.slice(at, SRC.indexOf('\n}\n', at) + 3);
}
const count = (re) => (SRC.match(re) || []).length;

test('kosmos#10445: the instrument is reading the app', () => {
  assert.ok(SRC.length > 40000, 'main.swift read back only ' + SRC.length + ' bytes');
});

test('kosmos#10445: a restart is offered only when the board said nothing twice; an answer or a down board never offers one', () => {
  const step = topLevel('func homeProbeStep(first: WakeProbeOutcome, confirm: WakeProbeOutcome?) -> HomeStep {');
  // The first ask: an answer goes home, a down board is started, and silence only asks again.
  assert.match(step, /switch first \{\s+case \.alive: return \.goHome\s+case \.down: return \.startAndGoHome\s+case \.wedged:\s+guard let confirm = confirm else \{ return \.confirm \}/,
    'the first ask no longer maps answered to home, down to start, and silence to a second ask');
  // The second ask: only silence again offers.
  assert.match(step, /switch confirm \{\s+case \.alive: return \.goHome\s+case \.down: return \.startAndGoHome\s+case \.wedged: return \.offerRestart\s+\}/,
    'the second ask no longer offers a restart only on a second silence');
  // Control that can fail: one place in the whole app decides to offer, and it is inside the second ask.
  assert.equal(count(/return \.offerRestart/g), 1, 'more than one path can decide to offer a restart');
  assert.ok(step.indexOf('return .offerRestart') > step.indexOf('switch confirm {'), 'a restart can be offered without the second ask');
  // The probe's own meaning is the wake path's: any HTTP answer is alive, so a slow answer is never silence.
  assert.match(SRC, /func wakeProbeOutcome\(hasHTTPResponse: Bool, errorCode: Int\) -> WakeProbeOutcome \{\n    if hasHTTPResponse \{ return \.alive \}/,
    'an HTTP answer is no longer alive whatever else is true, so a slow board could be read as silent');
});

test('kosmos#10445: the action asks first, after its own checks and the update hold, and one ask runs at a time', () => {
  const act = body('@objc func backToThisComputer(_ sender: Any?)');
  const ask = act.indexOf('probeBoardHealth(port: port, timeout: Self.wakeStuckTimeout)');
  assert.ok(ask > 0, 'Back to This Computer no longer asks this computer\'s board before going home');
  for (const [what, text] of [
    ['the still-on-another-computer check', 'guard isOnAnotherComputer(), !boardStartInFlight else {'],
    ['the one-ask-at-a-time check', 'guard !homeProbeInFlight else {'],
    ['the update hold', 'guard !updating else {'],
  ]) {
    const at = act.indexOf(text);
    assert.ok(at > 0 && at < ask, what + ' no longer comes before the ask');
  }
  // No board start and no page load in the action itself: both happen only in goHomeNow, after the answer.
  assert.equal(act.indexOf('loadBoard()'), -1, 'the action loads the board before the board has been asked');
  assert.equal(act.indexOf('startBoard('), -1, 'the action starts a board itself');
  // The flag is raised once and lowered on both ways out (the first answer, the second answer).
  assert.equal(count(/^\s+homeProbeInFlight = true$/gm), 1, 'the ask-in-flight flag is raised in more than one place');
  assert.equal(count(/^\s+self\.homeProbeInFlight = false$/gm), 2, 'the ask-in-flight flag is not lowered on both ways out, so a later press could beep forever');
  // With nothing to ask (no home or port), it goes home as before this card.
  assert.match(act, /guard let home = modeHome, let port = resolvedPort \?\? modePort else \{ goHomeNow\(\); return \}/,
    'with no home or port to ask, the action no longer goes home as before');
  // The second ask is asked once more, after the wake path's settle, and only its silence offers.
  assert.match(act, /if homeProbeStep\(first: first, confirm: second\) == \.offerRestart \{\s+self\.offerOwnBoardRestart\(home: home, port: port\)\s+\} else \{/,
    'the offer no longer rests on the second ask');
});

test('kosmos#10445: the restart happens only on the press, behind the wake path\'s gate, and is the wake path\'s own', () => {
  const offer = body('private func offerOwnBoardRestart(home: String, port: Int)');
  const press = offer.indexOf('guard alert.runModal() == .alertFirstButtonReturn else {');
  const gate = offer.indexOf('guard wakeRecoveryGateOpen(home: home) else {');
  // A press the gate refuses is said, not only logged.
  assert.match(offer.slice(gate), /^guard wakeRecoveryGateOpen\(home: home\) else \{[^\n]*\n\s+showStartupFailureAlert\(detail: ownBoardBusySaid\(\), title: "One moment"\)\n\s+return/,
    'a press the gate refuses ends in a log line only');
  assert.ok(offer.indexOf('guard computerMode != .connect else { return }') > press, 'a restart can be started on a computer that became a connect one while the offer was up');
  // And none is offered at all on a computer that became a connect one during the asks.
  const early = offer.indexOf('guard computerMode != .connect else {\n');
  assert.ok(early > 0 && early < offer.indexOf('let alert = NSAlert()'), 'a connect computer is offered a restart of a board it does not run');
  const restart = offer.indexOf('reclaimStuckBoard(home: home, port: port, thenGoHome: true)');
  assert.ok(press > 0 && gate > press && restart > gate, 'the restart no longer waits for the press and then the gate');
  assert.match(offer, /alert\.addButton\(withTitle: "Restart Kosmos"\)\n\s+alert\.addButton\(withTitle: "Not Now"\)/,
    'the first button (the one the press check reads) is no longer Restart Kosmos');
  // Control that can fail: the going-home restart is asked for in exactly one place, the offer.
  assert.equal(count(/thenGoHome: true/g), 1, 'a restart that goes home is started somewhere other than the offer');
  // The wake path's own restart is unchanged: no going home, since its page is already this computer's.
  assert.match(body('private func recoverStuckBoardAfterWake()'), /self\.reclaimStuckBoard\(home: home, port: port\)\n/,
    'the wake path no longer restarts with the plain form');
  const reclaim = SRC.slice(SRC.indexOf('private func reclaimStuckBoard(home: String, port: Int, thenGoHome: Bool = false)'),
    SRC.indexOf('    /// #4382: whether the version on disk is one to restart into'));
  assert.match(reclaim, /case \.alreadyRunningOrStarted:[\s\S]*?if thenGoHome \{ self\.goHomeNow\(\) \}/, 'a restart the person asked for no longer loads this computer\'s board after it');
  assert.match(reclaim, /case \.failed\(let why\):[\s\S]*?if thenGoHome \{\s+self\.showStartupFailureAlert\(/, 'a restart the person asked for can fail with no words');
});

test('kosmos#10445: going home checks again after the asks, quietly, and still marks and loads as before', () => {
  const go = body('private func goHomeNow()');
  const check = go.indexOf('guard isOnAnotherComputer() else {');
  const hold = go.indexOf('guard !boardStartInFlight, !updatingNow else {');
  const mark = go.indexOf('boardStartFromBackHome = true');
  const load = go.indexOf('loadBoard()');
  assert.ok(check > 0 && hold > check && mark > hold && load > mark, 'goHomeNow no longer checks, holds for a start or an update, marks the start, then loads');
  assert.equal(go.slice(check, mark).indexOf('NSSound.beep()'), -1, 'the check after the asks beeps, though no press caused it');
  // The update hold is read again here (#4382): the asks can take 24 s, and an update can begin in them.
  assert.match(go, /let updatingNow = updateLookInFlight \|\| \(modeHome\.map \{ Self\.installUnderWay\(kosmosHome: \$0\) \} \?\? false\)/,
    'goHomeNow can start a board while an update is copying files in');
  // Already home: quiet. A start or an update meanwhile: said, since the person asked.
  assert.equal(go.slice(check, hold).indexOf('showStartupFailureAlert'), -1, 'being home already is announced');
  assert.match(go.slice(hold, mark), /showStartupFailureAlert\(detail: ownBoardBusySaid\(\), title: "One moment"\)\n\s+return/,
    'a start or an update that began during the asks ends the press in a log line only');
});

test('kosmos#10445: a failed load of this computer\'s own board page is said on a computer that runs agents too', () => {
  const fail = body('private func handleNavigationFailure(_ navigation: WKNavigation?, _ error: Error, stage: String)');
  const benign = fail.indexOf('if isBenignCancellation(error) {');
  const connect = fail.indexOf('if computerMode == .connect && !policyCancel && (isBoardLoadNav || webView.backForwardList.currentItem == nil) {');
  const run = fail.indexOf('if computerMode != .connect && !policyCancel && isBoardLoadNav && !testAddress {');
  assert.match(fail, /let testAddress = ProcessInfo\.processInfo\.environment\["KOSMOS_URL"\] != nil/, 'the notice can name this computer for an address a test gave');
  assert.ok(connect > 0, 'control: the connect computer\'s own sentence is gone');
  assert.ok(run > connect && benign > 0 && benign < run, 'a run computer\'s failed board load is not said, or is said for a cancelled load');
  assert.match(fail.slice(run), /showStartupFailureAlert\(detail: ownBoardLoadFailedSaid\(onAnotherComputer: isOnAnotherComputer\(\)\), title: ownBoardNotAnsweringTitle\)\n\s+return/,
    'the words no longer follow whether the window is still on another computer');
  const said = topLevel('func ownBoardLoadFailedSaid(onAnotherComputer: Bool) -> String {');
  assert.match(said, /onAnotherComputer\n\s+\? "[^"]*View > Back to This Computer \(Cmd-Shift-H\)[^"]*"\n\s+: "[^"]*Cmd-R \(View > Reload\)[^"]*"/,
    'the way back in the words is no longer Back to This Computer on another computer and Reload at home');
});

test('kosmos#10445: the wake check of this computer\'s board runs whatever page the window shows', () => {
  // A window left on another computer across a sleep: the wake path must still ask this computer's own board.
  for (const sig of ['private func recoverStuckBoardAfterWake()', 'private func wakeRecoveryGateOpen(home: String) -> Bool', 'private func startBoardWakeWatch()']) {
    const b = body(sig);
    assert.equal(b.indexOf('isOnAnotherComputer'), -1, sig + ' now depends on which page the window shows');
    assert.equal(b.indexOf('committedPageURL'), -1, sig + ' now depends on which page the window shows');
  }
  // Control that can fail: the same search does find the page check where it belongs.
  assert.notEqual(body('@objc func backToThisComputer(_ sender: Any?)').indexOf('isOnAnotherComputer'), -1, 'control: the search cannot see a page check at all');
});

test('kosmos#10445: the words are plain, and the table is checked where the app is compiled', () => {
  const words = topLevel('func ownBoardRestartOfferSaid() -> String {') + topLevel('func ownBoardLoadFailedSaid(onAnotherComputer: Bool) -> String {')
    + topLevel('func ownBoardBusySaid() -> String {');
  assert.doesNotMatch(words, new RegExp(String.fromCharCode(0x2014) + '|\\\\u\\{2014\\}|&mdash;|&#8212;|&#x2014;'), 'an em dash in words a person reads');
  assert.match(words, /Nothing is restarted unless you choose Restart Kosmos\./, 'the offer no longer says the restart is the person\'s choice');
  assert.match(SRC, /if CommandLine\.arguments\.contains\("--kosmos-app-home-probe-selftest"\) \{/, 'the table has no way to be printed');
  for (const f of ['tools/test-scan-hatch-symlink-2125b.sh', 'tools/build-kosmos-bundle.sh']) {
    const t = fs.readFileSync(path.join(__dirname, f), 'utf8');
    assert.match(t, /--kosmos-app-home-probe-selftest/, f + ' no longer runs the table');
    assert.match(t, /first=wedged confirm=wedged -> offerRestart/, f + ' no longer pins the one row that offers');
    assert.match(t, /first=alive -> goHome/, f + ' no longer pins that an answer goes home');
  }
  // Every check in the compile test fails the script: its python arms end in "|| exit 1" (a later passing block
  // would otherwise hide a failed arm, since the script runs under set -u only).
  const sh = fs.readFileSync(path.join(__dirname, 'tools/test-scan-hatch-symlink-2125b.sh'), 'utf8');
  const py = sh.match(/^python3 - .*$/gm) || [];
  assert.ok(py.length >= 2, 'control: the python arms were not found');
  for (const line of py) assert.match(line, /<<'PY' \|\| exit 1$/, 'a python arm of the compile test can fail without failing the script: ' + line);
});
