'use strict';
/**
 * #3568: is Gemini on a Google subscription ready on this computer? Two facts about Google's
 * Antigravity CLI (agy), the program an Antigravity agent runs on:
 *
 *  - INSTALLED: runners.resolveBin('antigravity') finds a runnable agy (its own installer puts it
 *    in ~/.local/bin/agy; Kosmos runs that installer on a press, see install()). Cheap.
 *  - SIGNED IN: agy keeps its Google sign-in to itself (no file Kosmos can read) and has no status
 *    command, so the only test is to ask it something. A one-line prompt in print mode, run in a
 *    throwaway folder: measured 2026-09-25 on a build Mac, signed in it answered "ok" in 2 to 5 s, from a
 *    folder agy had never seen and without adding it to agy's trusted folders; signed out the same
 *    command waited about 60 s and failed. So: "ok" within the cap is signed in; anything else is
 *    NOT a confident signed-out, it is "could not confirm" (it may be the network, or a slow Mac).
 *
 * The check costs one tiny prompt on the person's subscription, so it runs only when a screen asks
 * (a button press), never on a poll, and concurrent asks share one run (engine/inflight.js).
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const runners = require('./runners');
const inflight = require('./inflight');

const PROMPT = 'Reply with the single word ok';
const CAP_SECONDS = 30;   // agy's own --print-timeout
const KILL_MS = 40000;    // our backstop if agy ignores its own timeout

/** { installed, bin }: cheap, safe to call on every render; at most once a minute it also records a change of the agy file (kosmos#10227). */
function installed() {
  const r = runners.resolveBin('antigravity');
  // kosmos#10227: agy replaces itself on any networked start; a change of the file is recorded (once a minute at most).
  if (r && r.present && r.bin) require('./agyversion').notice(r.bin);
  return { installed: !!(r && r.present), bin: r ? r.bin : null, because: r && r.because ? r.because : null };
}
/* Offered at all? Only where agy can run and while the runner is switched on
   (AGENT_WORKFORCE_ANTIGRAVITY=0 turns it off; review round 3: with it off the screen must not offer
   a path create would refuse). A Mac always; Windows behind its own switch (engine/win32agy.js switchOn), ON by default
   since a real Windows sign-in proved it, and turned off on one computer with
   AGENT_WORKFORCE_ANTIGRAVITY_WINDOWS=0 or an antigravity-windows.off file in the board's data folder. */
let platformForTests = null;
function platform() { return platformForTests || process.platform; }
function onWin32() { return platform() === 'win32'; }
function supported() { return platform() === 'darwin' || (onWin32() && require('./win32agy').switchOn()); }
function setPlatformForTests(p) { platformForTests = p || null; }
function enabled() { return require('./create').antigravityEnabled(); }
function offered() { return supported() && enabled(); }
/* What a screen is told: whether it is offered and installed, never the path (review round 1). */
function installedForScreen() {
  return { installed: offered() && installed().installed, enabled: enabled(), supported: supported() };
}
/* Kosmos installs into this computer's own home only: a sandboxed board (AGENT_WORKFORCE_HOME) or an
   agy named elsewhere (AGENT_WORKFORCE_ANTIGRAVITY_BIN) would install where it then does not look
   (review round 3). */
let sandboxInstallAllowedForTests = false;
/* On Windows the install lands in the runners folder (runners.managedRoot, which has its own sandbox
   seam), so only an agy named elsewhere keeps it from installing there. */
function sandboxed() {
  if (sandboxInstallAllowedForTests) return false;
  if (onWin32()) return !!process.env.AGENT_WORKFORCE_ANTIGRAVITY_BIN;
  return !!(process.env.AGENT_WORKFORCE_HOME || process.env.AGENT_WORKFORCE_ANTIGRAVITY_BIN);
}
function allowSandboxInstallForTests(v) { sandboxInstallAllowedForTests = !!v; }

/* The seam a test replaces: run agy once and hand back (err, stdout). On Windows a prompt is never
   spent: a signed-out print run waits 60 s and would open a browser, while `agy models` answers in
   under a second with no browser (engine/win32agy.js modelsCheck), so that is the Windows check. */
let runAgy = (bin, done) => {
  if (onWin32()) {
    const w = require('./win32agy');
    w.modelsCheck(bin, w.signinHome().geminiDir, { tmp: w.signinHome().tmp }).then((r) => done(null, '', r));
    return;
  }
  let dir = null;
  // A fresh folder of ours, or no check: agy never runs in the shared temp folder itself.
  try { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-agy-check-')); } catch (e) { done(e, ''); return; }
  execFile(bin, ['-p', PROMPT, '--print-timeout', CAP_SECONDS + 's'], { cwd: dir, timeout: KILL_MS, killSignal: 'SIGKILL', maxBuffer: 64 * 1024 },
    (err, stdout) => {
      try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* best effort */ }
      done(err, String(stdout || ''));
    });
};

function checkOnce() {
  return new Promise((resolve) => {
    const inst = installed();
    if (!offered()) { resolve({ installed: false, signedIn: false, offered: false, because: 'Gemini on a Google subscription is not offered on this computer' }); return; }
    if (!inst.installed) {
      resolve({ installed: false, signedIn: false, because: inst.because || 'Antigravity is not installed on this computer' });
      return;
    }
    /* A hard cap of our own (review round 1): execFile's timeout signals agy but its callback waits
       for stdout to close, which a child agy started can hold open; and a check that never settles
       would hold every later one (inflight shares the unsettled run). */
    let done = false;
    const unknown = { installed: true, signedIn: null,
      because: 'Antigravity did not answer, so it may need signing in (or this computer is offline)' };
    const cap = setTimeout(() => { if (!done) { done = true; resolve(unknown); } }, KILL_MS + 5000);
    runAgy(inst.bin, (err, out, win) => {
      // kosmos#10227: this check is itself a start of agy, which can update it: look at the file again now.
      require('./agyversion').afterRun(inst.bin);
      if (done) return;
      done = true; clearTimeout(cap);
      if (win) {   // Windows: agy models' own answer; false (signed out) stays "could not confirm" to the screen
        resolve(win.signedIn === true ? { installed: true, signedIn: true }
          : { installed: true, signedIn: null, because: win.because || unknown.because });
        return;
      }
      // The whole answer must be "ok" (review round 7): "Not ok" or a banner with OK in it is not signed in.
      resolve(!err && /^\s*ok[.!]?\s*$/i.test(out) ? { installed: true, signedIn: true } : unknown);
    });
  });
}
const shared = inflight.collapse(checkOnce);

/** { installed, signedIn, because? }: signedIn is true; false only when agy is not installed; null when
    it could not be confirmed, never a guessed "signed out". */
/* #9809 review 4: a check that was already running when the sign-in was forgotten (Use a different account signs
   agy out) must not put it back: its yes is the account that was left. Such an answer is "could not confirm" to every
   caller, including one that joined the same run after the forget, and it is not remembered. */
let forgetGen = 0;
let flying = null;
let flyingGen = 0;
function check() {
  /* Review 5: a caller that arrives AFTER a forget does not share the run from before it (that answer is about the
     sign-in that was left, and would read "could not confirm" for a good new one): it waits for that run to end,
     then asks afresh. */
  if (flying && flyingGen !== forgetGen) { const old = flying; return old.then(() => check(), () => check()); }
  if (!flying) {
    const gen = forgetGen;
    const run = shared().then((r) => ({ r, gen }));
    flying = run; flyingGen = gen;
    const clear = () => { if (flying === run) flying = null; };
    run.then(clear, clear);
  }
  return flying.then(({ r, gen }) => {
    if (gen !== forgetGen) return r && r.signedIn === true ? { installed: true, signedIn: null, because: 'The sign-in changed while Antigravity was being asked' } : r;
    remember(r); return r;
  });
}

/* #3998: the LAST answer, so Settings can show the subscription as an account row without spending
   a prompt on every repaint. Saved beside the sign-in folder, so a board restart keeps it. Only a
   confident answer is kept: signedIn true, or false because agy is not installed; "could not
   confirm" (null) leaves the last one standing. */
/* 🛑 A TEST PROCESS NEVER READS OR WRITES THE REAL RECORD (review round 4): store.ROOT is the
   person's own Kosmos folder unless a sandbox is set, and every check() remembers its answer, so a
   test run flipped the real Settings row. In a test the record exists only where the test put it
   (setLastFileForTests); otherwise nothing is remembered and nothing is known. */
let lastFileForTests = null;
function lastFile() {
  if (lastFileForTests) return lastFileForTests();
  /* Two independent signs of a test (round 13; bulletin runtime-self-detection-is-version-dependent):
     execArgv's --test, which a runtime can stop reporting, and the test runner's own environment. */
  if (require('./live-execution').inTestRun()) return null;
  // Its own folder (round 17), apart from the sign-in's throwaway workspace (<ROOT>/agy-signin).
  return path.join(require('./store').ROOT, 'agy-account', 'last.json');
}
/* Open agy once, in Terminal, so it can sign in. Google's docs (antigravity.google/docs/cli/install):
   started locally without a saved session, "The CLI automatically launches your local default web
   browser. Sign in using your approved account credentials." So Kosmos types nothing into it; the
   person signs in in the browser and presses Check again. macOS only (agy is refused on Windows). */
let openTerminal = (bin, done) => execFile('/usr/bin/open', ['-a', 'Terminal', bin], { timeout: 15000 }, (err) => done(err));
/* Windows (#3568): no Terminal. Kosmos runs agy's sign-in itself, out of sight, opens Google's page in
   the default browser and takes the code the page shows (engine/win32agysignin.js). The answer carries
   `signin` (its id and state) so the screen shows the code box and follows it. */
function openForSignIn() {
  return new Promise((resolve) => {
    if (!supported()) { resolve({ ok: false, because: 'Gemini on a Google subscription is not available on this computer yet' }); return; }
    if (!enabled()) { resolve({ ok: false, because: 'Gemini on a Google subscription is switched off on this computer' }); return; }
    const inst = installed();
    if (!inst.installed) { resolve({ ok: false, because: 'Antigravity is not installed on this computer' }); return; }
    if (onWin32()) {
      const r = require('./win32agysignin').start({ bin: inst.bin });
      resolve(r.ok ? { ok: true, signin: { id: r.id, state: r.state } } : { ok: false, because: r.because });
      return;
    }
    openTerminal(inst.bin, (err) => resolve(err
      ? { ok: false, because: 'we could not open Antigravity\'s sign-in just now' }
      : { ok: true }));
  });
}
function remember(r) {
  if (!r || r.offered === false) return;   // "not offered here" says nothing about a sign-in
  const file = lastFile();
  if (!file) return;
  if (r.signedIn !== true && !(r.signedIn === false && r.installed === false)) {
    /* #9796 review 2: a check that could NOT confirm does not erase a known sign-in (#3998), but it is newer
       evidence than the yes before it. A signed-out Antigravity answers exactly this way (never a plain no), so
       without a note of it the row stayed green beside "Could not confirm". The note is kept beside the yes;
       connectionFor stops calling the row green while the note is the newer of the two. The next yes clears it. */
    if (r.installed !== false && r.signedIn == null) {
      const was = lastKnown();
      if (was && was.signedIn === true) {
        /* Never dated before the yes it doubts (review 4): a clock stepped back in between would let the yes win. */
        const t = Date.parse(was.at);
        writeLast(file, { signedIn: true, at: was.at, unconfirmedAt: new Date(Math.max(Date.now(), Number.isFinite(t) ? t : 0)).toISOString() });
      }
    }
    return;
  }
  const rec = { signedIn: r.signedIn === true, at: new Date().toISOString() };
  /* #6176 slice 4: any confident answer starts the usage reading afresh, deliberately, same account or not: it may be a
     new Google account, and it is what lets a stopped reading resume. Only explicit checks and sign-ins get here. */
  try { require('./agyusage').clear(); } catch { /* none */ }
  writeLast(file, rec);
}
/* The record is written whole or not at all (#9796 review 3): a list read between a truncate and a write found no
   record and dropped the Gemini row for that answer, and there are two writers now. The temp file is made 0600, the
   mode the rename then carries (a rename keeps the temp's mode, not the old file's). Best effort, as before. */
function writeLast(file, rec) {
  const tmp = file + '.' + process.pid + '.tmp';
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    fs.writeFileSync(tmp, JSON.stringify(rec), { mode: 0o600 });
    fs.renameSync(tmp, file);
  } catch { try { fs.rmSync(tmp, { force: true }); } catch { /* none */ } }
}
/** { signedIn, at } from the last confident answer, or null if there has been none. */
function lastKnown() {
  const file = lastFile();
  if (!file) return null;
  try { const r = JSON.parse(fs.readFileSync(file, 'utf8')); return r && typeof r.signedIn === 'boolean' ? r : null; } catch { return null; }
}
/* #9796 (Josh, 12-03: he signed in, it worked, and the row read a grey "Signed in"): every record lastKnown() holds
   was written by check(), and check() asked Antigravity itself (one short prompt, or on Windows its model list). So a
   recent record is a sign-in Kosmos has seen work, and its row is green, as Meta Muse's is (#4569), for the same
   window. Past it the row goes back to the muted "Signed in" it always had, with the date in its tooltip. It does NOT
   say "not confirmed since", as Muse's does (review 1): nothing but a check renews this record (an agent's finished
   turn does not), so that would nag a person whose Gemini agents work every day, every three days. */
const SEEN_FRESH_MS = 3 * 24 * 60 * 60 * 1000;
const CLOCK_SLACK_MS = 5 * 60 * 1000;
/** PURE: the connection the Gemini subscription row carries, from lastKnown() ({ signedIn: true, at }). */
function connectionFor(last, now = Date.now()) {
  const at = last && last.signedIn === true ? Date.parse(last.at) : NaN;
  if (!Number.isFinite(at)) return { state: 'connected', checkedLive: false, badge: 'signed_in_unverified' };
  const age = now - at;
  /* Review 2: a later check that could not confirm it outranks the yes (remember() keeps the note). Review 4: read
     first and carried on every grey answer, so a days-old row whose check just failed still says so. */
  const doubt = Date.parse(last.unconfirmedAt);
  const doubted = Number.isFinite(doubt) && doubt >= at;
  const grey = { state: 'connected', checkedLive: false, checkedAt: last.at, badge: 'signed_in_unverified', ...(doubted ? { lastCheckUnconfirmedAt: last.unconfirmedAt } : {}) };
  /* A record dated well after now (a clock set back) is not trusted as fresh; a few minutes' step back, as a
     clock sync makes, still is (review 2), and reads as "just now". */
  if (doubted || age < -CLOCK_SLACK_MS || age > SEEN_FRESH_MS) return grey;
  return { state: 'connected', checkedLive: true, checkedAt: last.at, badge: 'working', observedFrom: 'check', observedAgeMs: Math.max(0, age) };
}
/** Forget it (Remove on the account row): Kosmos stops listing it; agy's own sign-in is untouched. */
function forget() {
  forgetGen += 1;
  try { require('./agyusage').clear(); } catch { /* none */ }   // #6176 slice 4: no reading outlives the row
  const file = lastFile(); if (!file) return; try { fs.rmSync(file, { force: true }); } catch { /* none */ }
}
/* No email on the row (review round 4): ~/.gemini/google_accounts.json is the Gemini CLI's own
   sign-in, not Antigravity's, and Antigravity keeps no account file Kosmos can read. A person
   signed in to the two as different Google accounts would have seen the wrong one. */
function setLastFileForTests(fn) { lastFileForTests = fn || null; }

/* #3998: signing in is engine/agysignin.js (agy's interactive sign-in run out of sight); the old
   open-it-in-Terminal path is gone. */
/* Install agy the way Google documents it (antigravity.google/docs/cli/install): its installer
   script, fetched over https from antigravity.google, puts agy in ~/.local/bin/agy. Kosmos installs
   every provider's terminal agent itself behind a Confirm press, and a person is never told to open
   a Terminal (#996), so this runs only on that press. Nothing from the page reaches the command: the
   URL is fixed and the script is saved to a private temp file and run by bash, not piped, so a failed
   download fails the install instead of running half a script. */
const INSTALL_URL = 'https://antigravity.google/cli/install.sh';
const INSTALL_MS = 300000;
let runInstall = (done) => {
  let dir;
  try { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-agy-install-')); } catch (e) { done(e); return; }
  const script = path.join(dir, 'install.sh');
  const clean = () => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* best effort */ } };
  execFile('/usr/bin/curl', ['-fsSL', '--proto', '=https', '-o', script, INSTALL_URL], { timeout: 60000, killSignal: 'SIGKILL' }, (err) => {
    if (err) { clean(); done(err); return; }
    /* Only what an installer needs, never the board's own environment (review round 9: its keys and
       settings are not Google's script's business). */
    const env = {};
    for (const k of ['PATH', 'HOME', 'USER', 'LOGNAME', 'SHELL', 'TMPDIR', 'LANG']) if (process.env[k]) env[k] = process.env[k];
    const child = execFile('/bin/bash', [script], { cwd: dir, timeout: INSTALL_MS, killSignal: 'SIGKILL', env }, (err2) => { clean(); done(err2); });
    // Nothing is typed into it (review round 3): a step that prompts reads end-of-input and moves on.
    if (child && child.stdin) child.stdin.end();
  });
};
function installOnce() {
  return new Promise((resolve) => {
    if (!supported()) { resolve({ ok: false, because: 'Gemini on a Google subscription is not available on this computer yet' }); return; }
    if (!enabled()) { resolve({ ok: false, because: 'Gemini on a Google subscription is switched off on this computer' }); return; }
    if (installed().installed) { resolve({ ok: true, installed: true }); return; }
    if (sandboxed()) { resolve({ ok: false, installed: false, because: 'this board is set to a different home, so Kosmos will not install Antigravity into this computer\'s own' }); return; }
    /* Windows: Google's signed build from its own update manifest, checked (SHA-512 and Google's
       signature) and placed in Kosmos's runners folder. Never `agy install` (it edits PATH and the
       shell profiles). */
    if (onWin32()) {
      runWin32Install().then((r) => {
        const now = installed();
        resolve(now.installed ? { ok: true, installed: true }
          : { ok: false, installed: false, because: (r && r.because) || 'Antigravity was downloaded but Kosmos could not find it afterwards' });
      }, () => resolve({ ok: false, installed: false, because: 'Kosmos could not install Antigravity just now' }));
      return;
    }
    /* A hard cap of our own, as check() has (review round 2): an installer child that holds stdout
       would keep execFile's callback from firing, and an unsettled install would hold every later one. */
    let done = false;
    const cap = setTimeout(() => {
      if (done) return;
      done = true;
      const now = installed();
      resolve(now.installed ? { ok: true, installed: true }
        : { ok: false, installed: false, because: 'Google\'s Antigravity installer took too long, so we stopped waiting' });
    }, 60000 + INSTALL_MS + 10000);
    runInstall((err) => {
      if (done) return;
      done = true; clearTimeout(cap);
      const now = installed();
      resolve(now.installed ? { ok: true, installed: true }
        : { ok: false, installed: false, because: err ? 'Google\'s Antigravity installer did not finish' : 'the installer finished but Antigravity was not found where it installs' });
    });
  });
}
let runWin32Install = () => require('./runners').installAntigravityWin32();
function setWin32InstallerForTests(fn) { runWin32Install = fn || (() => require('./runners').installAntigravityWin32()); }
const sharedInstall = inflight.collapse(installOnce);
function install() { return sharedInstall(); }
function setInstallerForTests(fn) { runInstall = fn; }
/* The real runner, opener and installer, kept so a test file can put them back when it is done. */
const REAL = {};
function resetForTests() { runAgy = REAL.runAgy; openTerminal = REAL.openTerminal; runInstall = REAL.runInstall; sandboxInstallAllowedForTests = false; platformForTests = null; setWin32InstallerForTests(null); }
function setOpenerForTests(fn) { openTerminal = fn; }
function setRunnerForTests(fn) { runAgy = fn; }

REAL.runAgy = runAgy; REAL.openTerminal = openTerminal; REAL.runInstall = runInstall;
module.exports = { platform, resetForTests, allowSandboxInstallForTests, installed, installedForScreen, offered, supported, check, openForSignIn, install, setRunnerForTests, setOpenerForTests, setInstallerForTests, setPlatformForTests, setWin32InstallerForTests, PROMPT, INSTALL_URL,
  remember, lastKnown, forget, setLastFileForTests, connectionFor, SEEN_FRESH_MS, CLOCK_SLACK_MS };
