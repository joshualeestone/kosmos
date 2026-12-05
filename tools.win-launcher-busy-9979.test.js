'use strict';
/**
 * #9979: after an update's swap the Windows window said "Kosmos could not sign you in to your own Kosmos" for about a
 * minute, then signed in by itself. Measured on the Windows box (0.8.47's real Update press, 12-05): the restarted
 * board's first status snapshot held its loop 46 s (11 scheduled-task queries 9.1 s, one `claude agents --json` that
 * ran into its 15 s limit, the rest unaccounted for), so the window's own check of the board (#6882) got no answer in
 * time and showed NotConfirmedPage; RecoverBoard, on the badge timer, signed it back in once the board answered.
 *
 * Nothing about the sign-in was wrong, so a check that failed only because nothing ANSWERED in time now shows a page
 * that says what is true (Kosmos is busy and shows here as soon as it answers), while RecoverBoard keeps looking.
 * Every other way a check fails is still a refusal, and after StillStartingPatienceMs of no answers the words become
 * the refusal's. Nothing signed-in loads until the board proves, as before: a squatter that stalls the check gains a
 * page of words and nothing else.
 *
 *   node --test tools.win-launcher-busy-9979.test.js
 *
 * Two halves, as tools.win-launcher-reproof-6882.test.js does it: the SOURCE (every platform), and a PROBE compiled
 * beside KosmosLauncher.cs (Windows only) that runs the rule over every way a check can come out.
 */
require('./test-support/tmpscope');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const test = require('node:test');
const assert = require('node:assert/strict');

const LAUNCHER = path.join(__dirname, 'tools', 'windows', 'KosmosLauncher.cs');
const SOURCE = fs.readFileSync(LAUNCHER, 'utf8');
const WINDOWS_ONLY = { skip: process.platform !== 'win32' && 'the probe needs the Windows C# compiler' };

function method(signature) {
  const at = SOURCE.indexOf(signature);
  assert.notEqual(at, -1, signature + ' is gone from KosmosLauncher.cs');
  const end = SOURCE.indexOf('\n    }\n', at);
  assert.notEqual(end, -1, 'the end of ' + signature + ' is gone');
  return SOURCE.slice(at, end);
}
function inOrder(text, parts, what) {
  let at = -1;
  for (const p of parts) {
    const next = text.indexOf(p, at + 1);
    assert.ok(next > at, what + ': "' + p + '" is missing or out of order');
    at = next;
  }
}
function constText(name) {
  const at = SOURCE.indexOf('string ' + name + ' =');
  assert.notEqual(at, -1, name + ' is gone');
  const end = SOURCE.indexOf(';\n', at);
  return [...SOURCE.slice(at, end).matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1]).join('');
}

test('#9979: only no answer in time, under the patience, is "busy"; every other failed check is the refusal', () => {
  const rule = method('internal static bool ShowsStillStarting(ReuseCheck why, long noAnswerForMs)');
  assert.match(rule, /return why == ReuseCheck\.NoAnswer && noAnswerForMs >= 0 && noAnswerForMs < StillStartingPatienceMs;/);
  const patience = Number((SOURCE.match(/internal const int StillStartingPatienceMs = (\d+);/) || [])[1]);
  assert.ok(patience >= 3 * 46083, 'the patience is not several times the measured 46 s stall: ' + patience);
  assert.ok(patience <= 5 * 60 * 1000, 'the patience leaves a person waiting on a board that is gone: ' + patience);
});

test('#9979: a failed check of the window\'s own says "busy" only while RecoverBoard will still sign it in by itself', () => {
  const show = method('void ShowNotConfirmed(KosmosLauncher.ReuseCheck why)');
  inOrder(show, ['boardNotConfirmed = true;', 'recheckRefused = true;', 'boardVisit++;',
    'if (KosmosLauncher.ShowsStillStarting(why, 0) && autoRecoveries < KosmosLauncher.AutoRecoveriesLimit)',
    'stillStartingFor = Stopwatch.StartNew();', 'webView.NavigateToString(KosmosLauncher.StillStartingPage);',
    'stillStartingFor = null;', 'webView.NavigateToString(KosmosLauncher.NotConfirmedPage);'], 'ShowNotConfirmed');
  // RecoverBoard returns at once past its cap, so a "busy" page then would promise what never happens.
  assert.match(method('void RecoverBoard()'), /autoRecoveries >= KosmosLauncher\.AutoRecoveriesLimit\) return;/);
});

test('#9979: RecoverBoard changes the words once a look says it is not busy after all, or past the patience; and signs in once it proves', () => {
  const back = method('void RecoverBoard()');
  inOrder(back, ['KosmosLauncher.CheckBoardBeforeReuse(boardPort, KosmosLauncher.ReuseProofTimeoutMs)', 'recoveryInFlight = false;',
    'stillStartingFor != null', 'KosmosLauncher.StopsSayingBusy(check, stillStartingFor.ElapsedMilliseconds)',
    '{ StopSayingStillStarting(); return; }',
    'if (visit != boardVisit || !boardNotConfirmed || !recheckRefused || signingInAgain || !KosmosLauncher.MayNavigateSignedIn(check)) return;',
    'autoRecoveries++;', 'SignInAgain();'], 'RecoverBoard');
  const stop = method('void StopSayingStillStarting()');
  inOrder(stop, ['stillStartingFor = null;', 'if (webView == null || !boardNotConfirmed) return;', 'boardVisit++;',
    'webView.NavigateToString(KosmosLauncher.NotConfirmedPage);'], 'StopSayingStillStarting');
  // It only changes the words: the window stays off the board and RecoverBoard keeps looking.
  assert.doesNotMatch(stop, /recheckRefused|boardNotConfirmed = |SignInAgain/);
});

test('#9979: every refusal of the window\'s own passes the check that failed, and the quick check\'s refusal is an answer that did not prove', () => {
  assert.doesNotMatch(SOURCE, /ShowNotConfirmed\(\)/, 'a refusal still shows without saying why');
  assert.doesNotMatch(SOURCE, /new Action\(ShowNotConfirmed\)/);
  assert.match(SOURCE, /if \(step == KosmosLauncher\.NavigationStep\.Refuse\) \{ BeginInvoke\(new Action\(\(\) => ShowNotConfirmed\(KosmosLauncher\.ReuseCheck\.NotProven\)\)\); return; \}/);
  // NavigationDecision refuses only NotProven, so naming it there is exact.
  assert.match(method('internal static NavigationStep NavigationDecision(ReuseCheck quick)'), /return quick == ReuseCheck\.NotProven \? NavigationStep\.Refuse : NavigationStep\.CheckAgain;/);
  const calls = [...SOURCE.matchAll(/(?<![A-Za-z])ShowNotConfirmed\(([^)]*)\)/g)].map((m) => m[1]).filter((a) => !/KosmosLauncher\.ReuseCheck why/.test(a));
  assert.ok(calls.length >= 5, 'fewer refusal sites than the window has: ' + JSON.stringify(calls));
  for (const a of calls) assert.ok(a === 'check' || a === 'KosmosLauncher.ReuseCheck.NotProven', 'a refusal passes something other than the failed check: ' + a);
});

test('#9979: the busy page says what is true and what will happen, with no em dash; the refusal page is unchanged', () => {
  const busy = constText('StillStartingPage');
  assert.match(busy, /Kosmos is busy and has not answered this window yet\./);   // review 1: also shown for a stall mid-session
  assert.match(busy, /It shows here by itself as soon as it answers\./);
  assert.doesNotMatch(busy, /could not sign you in/, 'the busy page still says the sign-in failed');
  assert.doesNotMatch(busy, /\u2014|\\u2014/, 'an em dash');
  assert.match(busy, /prefers-color-scheme:dark/, 'the busy page does not follow the dark theme as the refusal page does');
  assert.match(constText('NotConfirmedPage'), /^.*Kosmos could not sign you in to your own Kosmos, so this window is not showing it\./);
});

/* ---- the probe (Windows) ------------------------------------------------------ */

const PROBE = `
using System;
class BusyProbe {
  static int Main(string[] a) {
    foreach (KosmosLauncher.ReuseCheck c in Enum.GetValues(typeof(KosmosLauncher.ReuseCheck))) {
      Console.Write(c + ":");
      foreach (long ms in new long[] { 0, 46083, KosmosLauncher.StillStartingPatienceMs - 1, KosmosLauncher.StillStartingPatienceMs, -1 })
        Console.Write(KosmosLauncher.ShowsStillStarting(c, ms) ? "1" : "0");
      Console.Write("|");
      foreach (long ms in new long[] { 0, 46083, KosmosLauncher.StillStartingPatienceMs - 1, KosmosLauncher.StillStartingPatienceMs, -1 })
        Console.Write(KosmosLauncher.StopsSayingBusy(c, ms) ? "1" : "0");
      Console.Write("\\n");
    }
    return 0;
  }
}
`;

test('#9979: the rule, over every way a check can come out and the patience\'s edges (compiled beside the launcher)', WINDOWS_ONLY, (t) => {
  const csc = path.join(process.env.SystemRoot || 'C:/Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
  if (!fs.existsSync(csc)) { t.skip('no .NET Framework compiler on this machine'); return; }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-busy-probe-'));
  try {
    fs.writeFileSync(path.join(dir, 'BusyProbe.cs'), PROBE);
    const out = path.join(dir, 'probe.exe');
    const built = spawnSync(csc, ['/nologo', '/target:exe', '/main:BusyProbe', '/out:' + out, LAUNCHER, path.join(dir, 'BusyProbe.cs')], { encoding: 'utf8', windowsHide: true });
    assert.equal(built.status, 0, 'the probe did not compile: ' + built.stdout + built.stderr);
    const ran = spawnSync(out, [], { encoding: 'utf8', windowsHide: true, timeout: 30000 });
    assert.equal(ran.status, 0, ran.stderr);
    // Each half: at 0 ms | at the measured 46 s | just under the patience | at the patience | a negative time.
    // Left: shown as busy (ShowsStillStarting). Right: once busy, a later look ends the busy words (StopsSayingBusy).
    assert.equal(ran.stdout.replace(/\r/g, ''), [
      'Proved:00000|00000',            // a proof signs in; it never changes the words
      'NotEnforcing:00000|00000',
      'NoListener:00000|00011',        // first: the refusal, as before; once busy, a board restarting stays busy to the patience (review 1)
      'NoAnswer:11100|00011',          // held open: busy, until the patience runs out
      'NotProven:00000|11111',         // an answer that is not the proof: refused at once, busy or not
      'TokenUnreadable:00000|00011',   // a token held for a moment: busy to the patience
    ].join('\n') + '\n');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
