'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#10116: a connect computer restarts onto an installed update once the person is away. The rule itself
 * (connectRestartStep) and the return address (connectReturnURL / connectReturnStart) are pinned by the Mac app's
 * update self-test; this file pins the WIRING the self-test cannot reach (review 3):
 *   - the last decision re-reads everything a person could have changed while the page answered;
 *   - the page to return to is written only once the restart is decided;
 *   - a failed restart on a connect computer goes back to the idle-gated loop, and the bar stops promising after the limit;
 *   - loadConnect opens the kept page, and only the new process uses it up;
 *   - a process that came back from a restart at its own version does not restart again.
 *
 *   node --test native-app.connectrestart-10116.test.js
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

test('#10116: the instrument is reading the app', () => {
  assert.ok(SRC.length > 40000, 'main.swift read back only ' + SRC.length + ' bytes');
});

test('#10116: the last decision re-reads idle, dialogs, downloads, dictation, the window and the page', () => {
  const step = body('private func stepConnectRestart(to v: String)');
  const decide = step.slice(step.indexOf('let decide = '));
  assert.ok(decide.length > 100, 'no decide closure');
  for (const read of ['idleSeconds: self.idleSinceWake()', 'dialogOpen: self.ownDialogOpen', 'front: NSApp.isActive',
    'downloading: !self.downloadsInFlight.isEmpty', 'listening: VoiceBridge.anyListening', 'busy: Self.macBusyWithoutInput()',
    'freshFound: target != nil, page: page']) {
    assert.ok(decide.includes(read), 'the decision just before a restart does not re-read ' + read);
  }
  // Written only once decided: the guard on .relaunchNow comes before the record, and relaunch comes after it.
  const go = decide.indexOf('guard step == .relaunchNow, let target else {');
  const kept = decide.indexOf('forKey: Self.connectReturnKey)');
  const relaunch = decide.indexOf('self.relaunch(mine:');
  assert.ok(go > 0 && kept > go && relaunch > kept, 'the page to return to is written before the restart is decided, or after it');
  assert.match(decide.slice(relaunch), /asked: false, askedBefore: true\)/, 'an unattended restart must count as not asked');
  // A page that answers anything but true or false waits (cannotTell), never restarts.
  assert.match(step, /else if let b = result as\? Bool \{ decide\(b \? \.safe : \.wouldLose\) \}\n\s+else \{ decide\(\.cannotTell\) \}/);
});

test('#10116: a failed restart on a connect computer goes back to the idle-gated loop; after the limit the bar stops promising', () => {
  const at = SRC.indexOf('nobody asked for a silent restart, so a failure is tried again quietly');
  assert.ok(at > 0);
  const fail = SRC.slice(at, SRC.indexOf('f.messageText = "Kosmos could not open a new window"', at));
  assert.match(fail, /if self\.computerMode == \.connect \{ self\.startConnectRestart\(to: theirs\); return \}/);
  assert.ok(fail.indexOf('startConnectRestart') < fail.indexOf('self.stepRelaunch('), 'connect must go back to its own loop, not to stepRelaunch');
  assert.match(fail, /if self\.computerMode == \.connect, self\.installedUpdate == theirs \{ self\.showInstalledOffer\(theirs\) \}/);
  // Just above the comment: the failure path forgets the page to return to, beside the carried What's New.
  assert.match(SRC.slice(at - 400, at), /UserDefaults\.standard\.removeObject\(forKey: Self\.carryWhatsNewKey\)\n\s+UserDefaults\.standard\.removeObject\(forKey: Self\.connectReturnKey\)/,
    'a failed restart leaves the page to return to behind');
  const offer = body('private func showInstalledOffer(_ v: String)');
  assert.match(offer, /let note = connectRestartFor == v && !connectPromiseDropped\n\s+\? "Kosmos \\\(v\) is installed\. Kosmos can restart onto it by itself while you are away, or you can press Restart now\."\n\s+: "Kosmos \\\(v\) is installed\. Restart Kosmos to start using it\."/);
});

test('#10116: loadConnect opens the kept page, and only another process uses it up', () => {
  const load = body('private func loadConnect()');
  assert.match(load, /if let rec = kept as\? \[String: Any\], \(rec\["pid"\] as\? Int\) != Int\(ProcessInfo\.processInfo\.processIdentifier\) \{\n\s+UserDefaults\.standard\.removeObject\(forKey: Self\.connectReturnKey\)/);
  assert.match(load, /Self\.connectReturnStart\(record: kept, now: Date\(\)\.timeIntervalSince1970,\n\s+myPid: Int\(ProcessInfo\.processInfo\.processIdentifier\)\) \?\? kosmosPlusSignIn/);
  // The address itself never reaches the log: it can name a person's agent or project.
  assert.doesNotMatch(load, /logLine\([^\n]*\\\(start\)/);
});

test('#10116: one loop per version, and none on a version this app came back from', () => {
  const start = body('private func startConnectRestart(to v: String)');
  assert.match(start, /guard computerMode == \.connect, connectRestartFor != v else \{ return \}/);
  // review 6: refuses only the version the restart came back from (rows in the update self-test).
  assert.match(start, /if Self\.cameBackRefuses\(came: cameBackAtLaunch, cameFor: cameBackFor, running: runningAppVersion\(\), v: v\) \{[\s\S]*?return\n\s+\}\n\s+connectRestartFor = v/);
  assert.match(SRC, /relaunchedAtVersion = mine\n\s+UserDefaults\.standard\.set\(theirs, forKey: Self\.relaunchedTargetKey\)/, 'the version a restart was for is not kept with the marker');
  // review 4: read once at launch, before this process restarts anything (relaunch() writes the live marker as it tries).
  assert.match(SRC, /startPutAway = consumePutAwayRelaunch\(\)   \/\/ kosmos#10116 review 4\n(\s+\/\/[^\n]*\n)+\s+cameBackAtLaunch = handoff \? relaunchedAtVersion : nil/,
    'review 5: a launch the person made is never a came-back, whatever the stored marker says');
  // Both unasked install paths start the loop BEFORE the offer is shown, so the bar's words follow it.
  const done = body('private func updateLookDone(_ answer: UpdateAnswer, asked: Bool)');
  assert.equal((done.match(/startConnectRestart\(to: v\)[^\n]*\n\s+showInstalledOffer\(v\)/g) || []).length, 2);
  // The person's own Update never goes through this loop: it restarts at once, as before.
  assert.match(done, /case \.updated\(let v\) where asked && !ownDialogOpen:[\s\S]*?relaunchAfterUpdate\(to: v\)\n/);
});

test('#10116: the app reads its own microphone, whatever version the page is', () => {
  assert.match(SRC, /private static let live = NSHashTable<VoiceBridge>\.weakObjects\(\)\n\s+static var anyListening: Bool \{ live\.allObjects\.contains \{ \$0\.engine != nil \|\| \$0\.pending \} \}/);
  assert.match(SRC, /self\?\.recheckAfterSettings\(\)\n\s+\}\n\s+VoiceBridge\.live\.add\(self\)\n/);
  // stopAudio is what lets go of the engine, so anyListening falls back once dictation ends (review 4: in stopAudio itself).
  const at = SRC.indexOf('private func stopAudio()');
  assert.ok(at > 0, 'stopAudio is gone');
  assert.match(SRC.slice(at, SRC.indexOf('\n    private func ', at + 10)), /\n\s+engine = nil\n/);
});

test('#10116 review 4: someone at the Mac without input (a call, a video, a presentation) holds the restart', () => {
  const busy = body('static func displayHeldAwake() -> Bool');
  assert.match(busy, /IOPMCopyAssertionsStatus\(&out\)/);
  assert.match(busy, /kIOPMAssertPreventUserIdleDisplaySleep as String/);
  const mic = body('static func microphoneInUseSomewhere() -> Bool');
  assert.match(mic, /kAudioDevicePropertyDeviceIsRunningSomewhere/);
  assert.match(SRC, /static func macBusyWithoutInput\(\) -> Bool \{ displayHeldAwake\(\) \|\| microphoneInUseSomewhere\(\) \}/);
  // Time asleep never counts as a person away.
  const idle = body('private func idleSinceWake() -> TimeInterval');
  assert.match(idle, /return min\(idle, ProcessInfo\.processInfo\.systemUptime - w\)/);
  assert.match(SRC, /forName: NSWorkspace\.didWakeNotification, object: nil, queue: \.main\) \{ \[weak self\] _ in\n\s+self\?\.lastWakeUptime = ProcessInfo\.processInfo\.systemUptime/);
});

test('#10116 review 4: a window put away restarts put away, and only an unattended restart passes it on', () => {
  const at = SRC.indexOf('var relaunchEnv = ProcessInfo.processInfo.environment');
  const env = SRC.slice(at, SRC.indexOf('conf.environment = relaunchEnv', at));
  assert.match(env, /relaunchEnv\.removeValue\(forKey: kRelaunchPutAwayEnvKey\)\n\s+if !asked, let away = relaunchPutAway \{ relaunchEnv\[kRelaunchPutAwayEnvKey\] = away \}\n\s+relaunchPutAway = nil/);
  assert.match(SRC, /switch startPutAway \{\n\s+case "hidden": logLine[^\n]*\n\s+case "mini": window\.makeKeyAndOrderFront\(nil\); window\.miniaturize\(nil\)[^\n]*\n\s+case "apphidden": window\.orderBack\(nil\); NSApp\.hide\(nil\)[^\n]*\n\s+default: window\.makeKeyAndOrderFront\(nil\)\n\s+\}/);
  assert.match(SRC, /return v == "hidden" \|\| v == "mini" \|\| v == "apphidden" \? v : nil/, 'only the three known states are honoured');
  // review 5: Cmd-H is read before the window, whose isVisible is false under it too.
  const state = body('private var connectWindowPutAwayState: String?');
  assert.match(state, /if NSApp\.isHidden \{ return windowClosedByPerson \? "hidden" : "apphidden" \}/);
  assert.ok(state.indexOf('isMiniaturized') < state.indexOf('NSApp.isHidden'), 'a window in the Dock is read before Cmd-H');
  // review 6: a window closed before Cmd-H stays closed after the restart; showing it again clears the record.
  assert.match(body('func windowShouldClose(_ sender: NSWindow) -> Bool'), /logLine\("windowShouldClose: hiding \(stay-running mode\)"\)\n\s+windowClosedByPerson = true/);
  // kosmos#10619 adds the owed notification question after it; the reset stays the first statement.
  assert.match(SRC, /func windowDidBecomeKey\(_ notification: Notification\) \{ windowClosedByPerson = false(; askOwedNoticePermission\(\))? \}/);
});

test('#10116 review 5: the microphone check is input only, and the wait log names one reason', () => {
  const mic = body('static func microphoneInUseSomewhere() -> Bool');
  assert.match(mic, /if #available\(macOS 14\.0, \*\) \{[\s\S]*kAudioProcessPropertyIsRunningInput[\s\S]*?return false\n\s+\}/);
  // 13.x: a device that also plays sound out is not read (its running flag is true for music).
  assert.match(mic, /mScope: kAudioObjectPropertyScopeOutput[\s\S]*?outStreams > 0 \{ return false \}[\s\S]*kAudioDevicePropertyDeviceIsRunningSomewhere/);
  const why = body('private func connectWaitWhy(idle: TimeInterval) -> String');
  for (const r of ['a dialog of Kosmos', 'a download is running', 'dictation is on', 'the display is held awake by', 'a microphone is in use', 'the Mac was used in the last']) {
    assert.ok(why.includes(r), 'the wait log has no reason of its own for: ' + r);
  }
  assert.doesNotMatch(SRC, /noteConnectWait\("the Mac is in use, or busy without input"\)/);
});

test('#10116 review 8: 24 hours waiting with nobody at the Mac, for any reason, changes the bar only; the loop keeps going', () => {
  assert.match(SRC, /static let connectBusyCeiling: TimeInterval = 24 \* 3600/);
  const step = body('private func stepConnectRestart(to v: String)');
  // Both waits feed the clock: the app's own check, and the page or the app on disk.
  assert.match(step, /let why = connectWaitWhy\(idle: idle\)\n\s+connectWaitedUnused\(v, idle: idle, why: why\)/);
  assert.match(step, /guard step == \.relaunchNow, let target else \{\n(\s+\/\/[^\n]*\n)+\s+self\.connectWaitedUnused\(v, idle: self\.idleSinceWake\(\)/);
  // Unused means the wait itself, whatever holds the restart.
  assert.match(body('private func connectUnused(idle: TimeInterval) -> Bool'),
    /\{\n\s+idle >= \(NSApp\.isActive \? max\(Self\.connectRestartIdle, Self\.relaunchWhatsNewAttended\) : Self\.connectRestartIdle\)\n\s+\}/);
  const w = body('private func connectWaitedUnused(_ v: String, idle: TimeInterval, why: String)');
  assert.match(w, /let now = ProcessInfo\.processInfo\.systemUptime\n\s+connectBusySince = Self\.connectBusyClock\(since: connectBusySince, now: now, heldBusyOnly: connectUnused\(idle: idle\)\)/);
  assert.match(w, /connectPromiseDropped = true[\s\S]*if installedUpdate == v \{ showInstalledOffer\(v\) \}/);
  assert.doesNotMatch(w, /connectRestartFor = nil/, 'the ceiling must not end the loop');
  assert.match(SRC, /self\?\.lastWakeUptime = ProcessInfo\.processInfo\.systemUptime\n\s+self\?\.connectBusySince = nil/);
  assert.match(body('private func showInstalledOffer(_ v: String)'), /let note = connectRestartFor == v && !connectPromiseDropped/);
});

test('#10116 review 7: the wake observer is registered at launch; a restart that opened closed counts as closed', () => {
  const at = SRC.indexOf('cameBackFor = handoff ? UserDefaults.standard.string(forKey: Self.relaunchedTargetKey) : nil');
  assert.ok(at > 0);
  assert.match(SRC.slice(at, at + 600), /connectWakeObserver = NSWorkspace\.shared\.notificationCenter\.addObserver\(\n\s+forName: NSWorkspace\.didWakeNotification/);
  assert.equal((SRC.match(/forName: NSWorkspace\.didWakeNotification, object: nil, queue: \.main\) \{ \[weak self\] _ in\n\s+self\?\.lastWakeUptime/g) || []).length, 1, 'one wake observer, at launch');
  assert.match(SRC, /case "hidden": logLine\([^\n]*\); windowClosedByPerson = true/);
  assert.match(SRC, /func windowDidChangeOcclusionState\(_ notification: Notification\) \{\n\s+if let w = notification\.object as\? NSWindow, w\.occlusionState\.contains\(\.visible\) \{ windowClosedByPerson = false \}/);
  assert.match(SRC, /if newValue == nil \{ UserDefaults\.standard\.removeObject\(forKey: Self\.relaunchedTargetKey\) \}/);
});
