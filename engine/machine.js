'use strict';

/**
 * What first run can tell somebody about their own computer.
 *
 * This is the wireframe's "Checking your computer" screen — screen 7, the one
 * the requirements call the highest-risk in the set, because it is where a
 * person finds out whether the thing they just installed will actually work
 * while they are not looking at it.
 *
 * ⚠️ EVERY CHECK HAS THREE ANSWERS: `ok`, `attention`, and `unknown`. That is
 * this codebase's one rule arriving on a new surface. A check that cannot run
 * must not report the machine as fine, because "your agents will keep working"
 * is the single most expensive sentence on this screen to get wrong: somebody
 * closes the lid on a week of work believing it.
 *
 * ⚠️ AND NOTHING HERE CHANGES ANYTHING. The drawn wireframe puts a "Change this
 * for me" button beside the sleep setting. Changing it is `sudo pmset`, and this
 * server runs as the user with no way to ask for a password — so that button
 * offers something it cannot do, which is the exact defect the rest of this
 * codebase is written against. The check says what it found and where to change
 * it. Deliberate deviation from the drawing, not an omission.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const create = require('./create');
const runners = require('./runners');
/* #2397: the from-source detector, borrowed rather than re-derived, so the
   board-autostart check agrees with the updater about what "an installed
   bundle" is. update.js does not require machine.js, so this pulls in no
   cycle (verified). */
const update = require('./update');
const win32explorer = require('./win32explorer');

const STATE = { OK: 'ok', ATTENTION: 'attention', UNKNOWN: 'unknown' };

/* win32-board-copy: which platform's arm the sleep, app-location and reveal reads
   take when a caller does not say. Production reads process.platform; a suite states
   the platform it asserts (the Mac contract in machine.test.js is pinned to darwin),
   so the arms are assertable from either host. The same seam shape as
   update.setPlatform. */
let machinePlatform = null;
function setPlatform(p) { machinePlatform = p || null; }
function platformOf(opts) { return (opts && opts.platform) || machinePlatform || process.platform; }

/* #2397: the board's own login-job label. Bare for every real install -- the
   #883 hash suffix is added ONLY for a non-default KOSMOS_HOME (a sandbox/walk
   convention that must never touch launchd), so a real user's board is always
   this literal, the same assumption boardrestart.js's BOARD_LABEL makes. */
const BOARD_LABEL = 'com.kosmos.board';

/* #2397: the macOS LaunchAgents dir, honouring the #332 launch-dir seam (a
   sandboxed suite sets AGENT_WORKFORCE_LAUNCH so a check reads ITS dir, never
   the operator's real LaunchAgents). ONE definition, shared by labelTruthCheck
   and boardAutostartCheck, so the `process.env.HOME` fallback (a macOS-only
   branch -- HOME is USERPROFILE on Windows) lives in a single place: the #1732
   Windows-coupling audit counts it once, and there is no second site to drift.
   Both callers are macOS-only paths (launchd has no Windows analogue). */
function launchAgentsDir() {
  return process.env.AGENT_WORKFORCE_LAUNCH
    || path.join(process.env.HOME || '', 'Library', 'LaunchAgents');
}

/**
 * ⚠️ Injectable so the tests never depend on the power settings of whatever
 * machine runs the suite — and, more to the point, so the laptop cases can be
 * tested at all on a Mac mini, which has no battery and therefore never prints
 * the section the laptop answer is about.
 */
function run(cmd, args) {
  try {
    /**
     * ⚠️ `maxBuffer` RAISED. `launchctl print gui/<uid>` emits 107 KB on this
     * machine against a 1 MB default, and a busier login session can pass it --
     * at which point `execFileSync` throws and a perfectly healthy machine
     * reports "we could not tell whether your agents will start themselves".
     * It fails to the safe side, but it fails for a reason that has nothing to
     * do with the question.
     */
    return { ok: true, stdout: execFileSync(cmd, args, { encoding: 'utf8', timeout: 5000, maxBuffer: 16 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] }) };
  } catch (err) {
    return { ok: false, because: String((err && err.message) || err) };
  }
}

/* The Linux looks are all local and answer in milliseconds, so they get two seconds, not run()'s five. They block the
   whole board while they run (execFileSync): after one times out the rest fail at once for ten seconds, and each
   reading has its own time budget (linuxBudgeted: 1.5 s plus one look), so a hung or sluggish bus costs a Settings
   visit at most about seven seconds for both readings, per visit (a reading with skipped looks is not kept), not a
   minute. Settings reads them when it opens. */
let linuxTimeoutMs = 2000;
let linuxHungUntil = 0;   // after one look times out, the others fail at once for ten seconds: one timeout per reading
function setLinuxTimeoutForTests(ms) { linuxTimeoutMs = ms; linuxHungUntil = 0; }
function linuxRun(cmd, args) {
  if (Date.now() < linuxHungUntil) return { ok: false, because: 'skipped: a Linux look timed out just now', stdout: '' };
  try {
    const out = execFileSync(cmd, args, { encoding: 'utf8', timeout: linuxTimeoutMs, maxBuffer: 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
    return { ok: true, stdout: out };
  } catch (err) {
    if (err && err.code === 'ETIMEDOUT') linuxHungUntil = Date.now() + 10000;   // our own timeout, not any kill
    // stdout too: systemctl is-active prints "inactive" and exits 3, which is an answer, not a failed ask.
    return { ok: false, because: String((err && err.message) || err), missing: Boolean(err && err.code === 'ENOENT'),
      stdout: err && err.stdout ? String(err.stdout) : '' };
  }
}

/* One reading spends at most LINUX_READING_BUDGET_MS in its looks: once spent, the rest are skipped (and said as
   skipped), so a sluggish bus can never freeze the board for long, however each look is paced. opts.now is a test's
   clock. */
const LINUX_READING_BUDGET_MS = 1500;   // checked before each look, so a reading takes at most this plus one look
function linuxBudgeted(runner, opts) {
  const now = (opts && typeof opts.now === 'function') ? opts.now : Date.now;
  const start = now();
  return (cmd, args) => (now() - start > LINUX_READING_BUDGET_MS
    ? { ok: false, because: 'skipped: this reading ran out of time', stdout: '' } : runner(cmd, args));
}

/* ===========================================================================
   Sleep
   =========================================================================== */

/**
 * ⚠️ `pmset -g` IS THE WRONG COMMAND, AND IT IS WRONG ON THIS MACHINE RIGHT NOW.
 * Measured, on the box this was written on:
 *
 *     $ pmset -g
 *      sleep   0 (sleep prevented by Claude, caffeinate, powerd)
 *
 * That block is headed "Currently in use". It is what some *running process* has
 * asserted, not what the machine is set to. A Mac configured to sleep after ten
 * minutes reports `sleep 0` there for as long as something holds a caffeinate —
 * and the moment that process exits, it sleeps. So a check keyed on `pmset -g`
 * tells somebody their agents will keep working, and they stop that afternoon.
 *
 * `pmset -g custom` is the setting. That is the one to read.
 */
function parsePmset(text) {
  const sections = new Map();
  let current = null;
  for (const raw of String(text || '').split('\n')) {
    const header = raw.match(/^(\S[^:]*):\s*$/);
    if (header) {
      current = header[1].trim();
      sections.set(current, new Map());
      continue;
    }
    if (!current) continue;
    /**
     * ⚠️ EXACTLY TWO TOKENS, AND THE KEY MATCHED WHOLE.
     *
     * `pmset` prints `disksleep 10` and `displaysleep 0` and `Sleep On Power
     * Button 1` in the same block as `sleep`. A substring match for `sleep\s+(\d+)`
     * finds the "sleep 10" inside `disksleep              10` — so a machine with
     * the default disk-sleep setting and no system sleep at all would be told its
     * agents stop after ten minutes. Wrong in the alarming direction, on the
     * screen that is entirely about trust.
     */
    const kv = raw.match(/^\s+(\S+)\s+(\S+)\s*$/);
    if (kv) sections.get(current).set(kv[1], kv[2]);
  }
  return sections;
}

/** Minutes until sleep for one power source, or null when it did not say. */
function sleepMinutes(section) {
  if (!section || !section.has('sleep')) return null;
  const raw = section.get('sleep');
  /**
   * ⚠️ PLAIN DECIMAL DIGITS, WHICH IS WHAT `pmset` PRINTS. Anything else is a
   * reading we did not understand, and this module's whole job is not turning
   * one of those into an assertion.
   *
   * Two versions of this were too generous. `Number.isFinite` accepted `-5`,
   * which is neither zero nor greater than zero, so it fell through every
   * branch into "This Mac does not go to sleep". Tightening to
   * `Number.isInteger(n) && n >= 0` then still accepted `0x10`, which `Number`
   * happily reads as 16 — so an uninterpretable value came out as the confident
   * sentence "This Mac goes to sleep after 16 minutes". Both failed by being
   * clever about input, in the direction of saying something.
   */
  if (!/^\d+$/.test(String(raw))) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) ? n : null;
}

function sleepCheck(text) {
  const sections = parsePmset(text);
  const ac = sections.get('AC Power');
  const battery = sections.get('Battery Power');

  const acSleep = sleepMinutes(ac);
  const battFirst = battery ? sleepMinutes(battery) : null;

  if (acSleep === null) {
    /**
     * ⚠️ AND THE OTHER HALF, IN THIS DIRECTION TOO. The "report the known half
     * first" fix was made below for an unreadable BATTERY section and not here
     * for an unreadable AC one — so a laptop whose battery section says it
     * sleeps after ten minutes, with an AC section we could not parse, came
     * back as a flat "we could not tell whether this Mac goes to sleep",
     * throwing away a measured and actionable finding. The same defect,
     * mirrored, in the same function.
     */
    if (battFirst !== null && battFirst > 0) {
      // #2587: DELIBERATELY no battOnly here (a documented exclusion, not an oversight).
      // The advisory sleep step's honest note promises "plugged in it keeps working", which
      // needs a CONFIRMED acSleep===0. This branch could not read the AC section at all, so
      // we cannot make that promise honestly -- and unlike the battery-only case, the row
      // keeps its "Turn On" (the Energy pane may still hold a real AC fix). A user here
      // resolves the unreadable-AC first; if a battery-only sleep then remains, the
      // acSleep===0 branch below shows the note. Rare in practice (pmset almost always
      // prints a readable AC section); the note on an unconfirmable premise would be worse.
      return {
        key: 'sleep',
        state: STATE.ATTENTION,
        title: `This computer goes to sleep on battery after ${battFirst} ${battFirst === 1 ? 'minute' : 'minutes'}`,
        detail: 'Your agents stop when it sleeps. We could not read what it does while it is '
          + 'plugged in, which may be different. You can see both in System Settings, under '
          + 'Battery.',
      };
    }
    return {
      key: 'sleep',
      state: STATE.UNKNOWN,
      title: 'We could not tell whether this computer goes to sleep',
      detail: (battFirst === 0
        // ⚠️ The half we DID read, for the same reason the branches below say
        // theirs. Discarding a clean battery reading because the AC section was
        // unreadable is the same shape, one more time.
        ? 'It does not go to sleep on battery. What it does while it is plugged in is the part '
          + 'we could not read. '
        : 'This is the setting that decides whether your agents keep working when you '
          + 'walk away, so it is worth knowing. ')
        + 'You can see it in System Settings, under Lock Screen on a desktop or Battery on '
        + 'a laptop.',
    };
  }

  /**
   * ⚠️ THE PRESENCE OF A `Battery Power` SECTION IS HOW WE KNOW IT IS A LAPTOP.
   * `pmset -g custom` prints that block only where there is a battery to print
   * it for. This was measured on a Mac mini, which prints `AC Power` alone.
   *
   * It matters because a laptop has TWO answers and the second one is the one
   * that bites: plugged in at a desk it never sleeps, and the person closes it
   * at five o'clock and carries it home. The wireframe's dashed note is about
   * exactly that case.
   */
  const batterySleep = battery ? sleepMinutes(battery) : null;

  /**
   * ⚠️ THE KNOWN HALF IS REPORTED FIRST. This test used to sit BELOW the
   * unreadable-battery branch, so a laptop set to sleep after ten minutes on AC
   * whose battery section could not be read said only "we could not tell what
   * this Mac does on battery" -- dropping a measured, actionable finding
   * because a *different* reading failed. Half the answer was read and none of
   * it was reported.
   */
  if (acSleep > 0) {
    return {
      key: 'sleep',
      state: STATE.ATTENTION,
      title: `This computer goes to sleep after ${acSleep} ${acSleep === 1 ? 'minute' : 'minutes'}`,
      detail: 'Your agents stop when it sleeps and start again when you wake it. If you want '
        + 'them getting on with things while you are away, change Sleep to Never in System '
        + 'Settings.'
        // ⚠️ The other power source, when there is one and it differs. Reporting
        // only the AC number on a laptop that sleeps after one minute on battery
        // names the longer of the two intervals and leaves the biting one unsaid.
        + (battery && batterySleep === null
          ? ' We could not read what it does on battery, which may be different again.'
          : (battery && batterySleep > 0 && batterySleep !== acSleep
            ? ` On battery it sleeps after ${batterySleep} ${batterySleep === 1 ? 'minute' : 'minutes'}.`
            : '')),
    };
  }

  if (battery && batterySleep === null) {
    /**
     * ⚠️ THE REASSURING HALF OF THIS SENTENCE IS ITSELF A CLAIM, AND IT USED TO
     * BE MADE WITHOUT CHECKING.
     *
     * This branch ran before `acSleep > 0` was tested, so on a laptop set to
     * sleep after ten minutes on AC — with an unreadable battery section — it
     * said "It does not go to sleep while it is plugged in." Measured. The
     * *state* was safely `unknown` the whole time, which is exactly why it went
     * unnoticed: the wrong thing was the prose, not the verdict.
     *
     * So the plugged-in half is only asserted when it was actually read as zero.
     */
    return {
      key: 'sleep',
      state: STATE.UNKNOWN,
      title: 'We could not tell what this computer does on battery',
      detail: (acSleep === 0
        ? 'It does not go to sleep while it is plugged in. What it does on battery is the '
        : 'What this computer does on battery is the ')
        + 'part we could not read, and that is the part that matters if you carry it home.',
    };
  }

  if (battery && batterySleep > 0) {
    return {
      key: 'sleep',
      state: STATE.ATTENTION,
      // #2587: the ONE sleepCheck state macOS offers no GUI switch to clear -- a
      // laptop always sleeps on battery, and the Energy pane the "Turn On" button
      // opens has no "never sleep on battery" toggle. The advisory first-run sleep
      // step shows its honest laptop note on this flag (replacing the useless Turn
      // On), so the note appears ONLY here, never for a fixable desktop (the
      // acSleep>0 branch above, which Turn On can still set to Never).
      battOnly: true,
      title: 'This computer keeps working plugged in, and sleeps on battery',
      detail: `Plugged in it never sleeps. On battery it sleeps after ${batterySleep} `
        + `${batterySleep === 1 ? 'minute' : 'minutes'}, and your agents stop with it. `
        + 'A laptop you close at five o\'clock is not a computer that stays on: if you want '
        + 'them working overnight, leave this one open and plugged in, or use a Mac that '
        + 'stays switched on.',
    };
  }

  return {
    key: 'sleep',
    state: STATE.OK,
    title: 'This computer does not go to sleep',
    detail: battery
      ? 'Plugged in or on battery, it stays awake, so your agents keep working while you are away.'
      : 'So your agents keep working while you are away.',
  };
}

/**
 * The gate verdict for Screen 3 (Automation)'s "Prevent sleep" row. Reuses
 * sleepCheck's parsing rather than re-reading pmset a second way -- a second
 * definition of "does this computer sleep" would drift from the advisory the
 * "Checking this computer" step already shows (the installedCheck comment below
 * makes exactly this argument). Returns the SAME three-answers shape as the
 * a11y / file-access gates so one frontend poll fits all three:
 *   { checkable: true,  prevented: true|false, because? }
 *   { checkable: false, because }
 *
 * The mapping from sleepCheck's STATE is direct and positive-only:
 *   OK        -> prevented:true   (it does not sleep)
 *   ATTENTION -> prevented:false  (it sleeps somewhere -- the honest reading; the
 *                                  first-run step shows this but no longer GATES on it, #2587)
 *   UNKNOWN   -> checkable:false  (we could not read it -- fail-safe, never gate)
 * pmset is a shell reading the engine runs itself, so -- unlike a11y and
 * file-access -- this gate needs no native writer and functions at launch.
 *
 * ⚠️ THE LAPTOP-ON-BATTERY CASE (#2587, DECIDED): a LAPTOP that never sleeps
 * plugged in but sleeps on battery is STATE.ATTENTION (prevented:false), and macOS
 * offers NO GUI switch to prevent battery sleep -- so when the first-run step gated
 * Next on it, a laptop user was walled with no door (Nick, first outside tester,
 * 2026-09-09). Josh's ruling: the SLEEP STEP IS ADVISORY -- it never gates Next.
 * This engine reading is UNCHANGED and stays honest (prevented:false = it sleeps
 * somewhere); the web (FR_GATES.sleep gatesNext:false) simply no longer lets a
 * not-prevented sleep row disable Next, and shows an honest note keyed on the
 * battOnly flag this branch sets, so the note replaces the useless "Turn On" only on
 * the laptop-battery case. (Web gating note, kept current: as of #2912 the accessibility
 * step is advisory too -- its AXIsProcessTrusted reading false-negatives a just-granted
 * permission and trapped users on install; only S2 file-access still hard-gates Next.
 * This engine sleep reading is unaffected either way.)
 */
function sleepGate(opts) {
  if (platformOf(opts) === 'win32') return win32SleepGate(opts);
  if (platformOf(opts) === 'linux') return linuxSleepGate(opts);   // kosmos#8384: not pmset
  const runner = (opts && opts.runner) || run;
  const pm = (opts && typeof opts.pmset === 'string')
    ? { ok: true, stdout: opts.pmset }
    : runner('/usr/bin/pmset', ['-g', 'custom']);
  if (!pm.ok) {
    return { checkable: false, because: 'we could not read this computer\'s sleep settings' };
  }
  const row = sleepCheck(pm.stdout);
  if (row.state === STATE.OK) return { checkable: true, prevented: true };
  if (row.state === STATE.ATTENTION) return { checkable: true, prevented: false, because: row.title, battOnly: row.battOnly === true };
  return { checkable: false, because: row.title };
}

/* ===========================================================================
   Sleep, on Linux (kosmos#8384)
   =========================================================================== */

/**
 * Linux has no one sleep setting. Three things can put it to sleep on its own, and each is read, never changed:
 * - logind's IdleAction (and after how long), which applies on any machine;
 * - logind's lid switch, on AC and on battery, which only counts on a machine with a lid (linuxLid);
 * - GNOME's "automatic suspend", which only counts while GNOME's power service runs for this user. Its settings are
 *   readable on a server that merely has the schema installed, where nothing acts on them, so the running service
 *   decides whether they count, not the settings alone.
 * Other desktops' power settings (KDE's, say) are not read, and the row's words say so.
 *
 * Returns { idle, lid, gnome }, each null when it could not be read or does not apply:
 *   idle  { action, minutes }      lid { ac, battery, docked }      gnome { ac, acMinutes, battery, batteryMinutes }
 *   desktop: when no desktop settings were read, true if a display manager runs, false if it does not, null if that
 *   could not be asked (or was not: GNOME's settings were read, or logind was not)
 * Seams: opts.linuxSleep replaces the whole reading; opts.hasLid, opts.lidSure and opts.hasBattery the machine's
 * shape; opts.runner (bypasses the cache) or opts.linuxSleepRead (keeps it) the commands.
 */
function readLinuxSleep(opts) {
  const o = opts || {};
  if ('linuxSleep' in o) return o.linuxSleep;
  const inTest = require('./live-execution').inTestRun();
  // A test that hands no runner never runs the host's busctl or gsettings (a Linux CI runner's would decide the row).
  // opts.linuxSleepRead: a test's runner that, unlike opts.runner, does not bypass the ten-second cache.
  if (!o.runner && !o.linuxSleepRead && inTest) return { idle: null, lid: null, gnome: null, desktop: null };
  /* A board started with no login session (cron, or after the session ended) has no XDG_RUNTIME_DIR, and systemctl
     --user cannot reach the user manager without it: linuxjob's fix, for its runner (#4918 review 12). It sets the
     variable for this process only, not a change to the computer. */
  if (!o.runner && !inTest) { try { require('./linuxjob').ensureRuntimeDir(); } catch { /* as before */ } }
  const baseRunner = linuxBudgeted(o.runner || o.linuxSleepRead || linuxRun, o);
  let skipped = false;   // a look skipped after another timed out: said, never read as "nothing there"
  const runner = (c, a) => { const r = baseRunner(c, a); if (r && /^skipped/.test(String(r.because || ''))) skipped = true; return r; };
  let logindDown = false;   // after one failed ask, logind is not asked again (each ask can wait out the timeout)
  const prop = (name) => {
    if (logindDown) return undefined;
    const r = runner('busctl', ['--system', 'get-property', 'org.freedesktop.login1', '/org/freedesktop/login1', 'org.freedesktop.login1.Manager', name]);
    // A property this logind does not have answers with an error too; only a dead bus is undefined (asked no more).
    if (!r || !r.ok) {
      // null: this logind has no such setting (an answer); undefined: the ask failed, and logind is asked no more.
      if (/UnknownProperty|Unknown property|InvalidArgs/i.test(String((r && (r.because || r.stderr)) || ''))) return null;
      logindDown = true;
      return undefined;
    }
    const m = String(r.stdout || '').trim().match(/^(s|t)\s+"?([^"]*)"?$/);
    return m ? m[2] : null;
  };
  let idle = null, lid = null, lidUnread = false;
  const action = prop('IdleAction');
  if (action) {
    const raw = prop('IdleActionUSec');
    const usec = raw === null ? NaN : Number(raw);   // unreadable is no number, so the words say a while
    /* IdleActionSec=infinity prints the largest 64-bit number: the action never comes, so it is not one. */
    // A year or more (infinity prints 2^64-1) is never, in practice.
    if (Number.isFinite(usec) && usec >= 365 * 24 * 3600e6) idle = { action: 'ignore', minutes: null };
    else idle = { action, minutes: Number.isFinite(usec) && usec > 0 ? Math.max(1, Math.round(usec / 60e6)) : null };
  }
  // The lid is read whatever IdleAction said (a logind without it still has a lid switch), but not after a dead bus.
  if (!logindDown) {
    /* A test never reads the host's lid (a laptop running the suite would decide the row), as linuxjob.lingerFileOn. */
    const lidRead = inTest || ('hasLid' in o && 'lidSure' in o) ? null : linuxLid();
    const hasLid = ('hasLid' in o) ? o.hasLid === true : Boolean(lidRead && lidRead.has);
    // A lid known only from a battery (no ACPI lid listed) is said as "if it has a lid": a tablet has none.
    const lidSure = ('lidSure' in o) ? o.lidSure !== false : (lidRead ? lidRead.sure : true);
    if (hasLid) {
      const battery = prop('HandleLidSwitch');
      // A lid that is there but whose setting could not be read is said, never left out of an all-clear.
      if (battery === undefined) lidUnread = true;
      /* Who decides the lid is asked next, before the less decisive keys, so a budget cut lands on those: a desktop
         that holds logind's handle-lid-switch inhibitor (KDE's PowerDevil always; GNOME with another screen connected)
         decides the lid itself, so logind's lid keys are not what happens and no logind lid fix is offered. */
      const inhibited = prop('BlockInhibited');
      const ext = prop('HandleLidSwitchExternalPower');
      // logind: an unset HandleLidSwitchExternalPower means HandleLidSwitch applies on AC too.
      // HandleLidSwitchDocked (default ignore) decides a closed lid with another screen connected.
      // ext null: this logind has no such setting (before systemd 235), so the fix names HandleLidSwitch instead.
      // ext undefined: the ask failed, so the plugged-in lid is not known and no lid fix is offered for it.
      const dockedRaw = prop('HandleLidSwitchDocked');
      const desktopHandles = typeof inhibited === 'string' && /(^|:)handle-lid-switch(:|$)/.test(inhibited);
      if (battery) {
        lid = { battery, ac: ext === undefined ? null : (ext || battery), docked: dockedRaw || null, sure: lidSure,
          noExt: ext === null, extUnread: ext === undefined, desktopHandles, holderUnknown: inhibited === undefined };
        // Any lid half not read (plugged in, or docked) leaves the lid unknown unless something read already stops it.
        const stopsA = (a) => Boolean(a && Object.prototype.hasOwnProperty.call(LINUX_STOPPING_ACTION, a));
        if (!desktopHandles && (ext === undefined || dockedRaw === undefined) && !stopsA(lid.ac) && !stopsA(battery)) lidUnread = true;
      }
    }
  }
  let gnome = null, gnomeUnread = false;
  const gsd = runner('systemctl', ['--user', 'is-active', 'org.gnome.SettingsDaemon.Power.service']);
  // Not active is an answer (inactive, failed, unknown...); no answer at all (a timeout, no user bus) is not.
  /* No user manager at all (nobody logged in: "Failed to connect to bus") is an answer too: no session, so GNOME's
     power service is not running. */
  const noUserBus = Boolean(gsd && !gsd.ok && !/^skipped/.test(String(gsd.because || ''))
    && /Failed to connect to (?:user scope )?bus|No medium found|XDG_RUNTIME_DIR/i.test(String(gsd.because || '')));
  const gsdAsked = Boolean(gsd && (gsd.ok || String(gsd.stdout || '').trim() || noUserBus));
  if (gsd && gsd.ok && String(gsd.stdout || '').trim() === 'active') {
    let failed = false;   // a gsettings that fails once is not asked again (each ask can wait out the timeout)
    const unread = new Set();   // keys that failed, or were not asked after a failure
    const get = (key) => {
      if (failed) { unread.add(key); return null; }
      const r = runner('gsettings', ['get', 'org.gnome.settings-daemon.plugins.power', key]);
      if (r && r.missing) { failed = 'missing'; return null; }   // no gsettings program: a desktop we do not read
      if (!r || !r.ok) { failed = true; unread.add(key); return null; }
      return String(r.stdout || '').trim().replace(/^(?:u?int32)\s+/, '').replace(/^'|'$/g, '');
    };
    /* 0 is "never" (GNOME's own meaning); null is a timeout we could not read, which is not "never". */
    const mins = (v) => { if (v === null || v === '') return null; const n = Number(v); return !Number.isFinite(n) ? null : (n <= 0 ? 0 : Math.max(1, Math.round(n / 60))); };
    /* Not special-cased inside a virtual machine: gsd-power may skip its idle suspend there, but that is not measured, and a false alarm costs less than a false OK. */
    const ac = get('sleep-inactive-ac-type');
    // GNOME runs but its settings could not be read: that is a failed read, not a desktop Kosmos does not read.
    if (!ac && failed !== 'missing') gnomeUnread = 'ac';
    if (ac) {
      /* The battery half only on a machine with a battery: GNOME keeps its stock "suspend after 15 minutes on battery"
         on a desktop PC too, where nothing acts on it. Seam: opts.hasBattery. */
      const battery = (('hasBattery' in o) ? o.hasBattery === true : (inTest ? false : linuxHasBattery()));
      gnome = { ac, acMinutes: mins(get('sleep-inactive-ac-timeout')),
        battery: battery ? get('sleep-inactive-battery-type') : null,
        batteryMinutes: battery ? mins(get('sleep-inactive-battery-timeout')) : null };
      /* A read that failed partway is said, not dropped, but only when it could change the answer: a timeout behind
         a type that stops, or the battery half on a machine with a battery. Which half is kept for the words. */
      const stopsType = (t) => Boolean(t && Object.prototype.hasOwnProperty.call(LINUX_STOPPING_ACTION, t));
      const acLost = stopsType(ac) && unread.has('sleep-inactive-ac-timeout');
      const battLost = battery && (unread.has('sleep-inactive-battery-type')
        || (stopsType(gnome.battery) && unread.has('sleep-inactive-battery-timeout')));
      if (acLost || battLost) gnomeUnread = acLost ? 'ac' : 'battery';
    }
  }
  /* No desktop settings read: is there a desktop at all? A running display manager (GDM, SDDM, LightDM) says so; its
     login screen and the desktop's own power settings (KDE's PowerDevil, a logged-out GNOME) are then not read, and
     the row says it could not check rather than a tick. */
  let desktop = null;
  // Only when it can change the row: with logind unread there is no Linux reading to put a desktop beside.
  if (!gnome && (idle || lid)) {
    const dm = runner('systemctl', ['is-active', 'display-manager.service']);
    const dmAsked = Boolean(dm && (dm.ok || String(dm.stdout || '').trim()));
    desktop = dmAsked ? Boolean(dm.ok && String(dm.stdout || '').trim() === 'active') : null;
    /* GNOME's service could not be asked, and a desktop is running or could not be ruled out (a hung bus): that is
       an unread desktop, not a quiet one. */
    if (desktop !== false && !gsdAsked && !gnomeUnread) gnomeUnread = 'service';
  }
  const out = { idle, lid, gnome, desktop };
  if (skipped) out.skipped = true;
  if (gnomeUnread) out.gnomeUnread = gnomeUnread;
  if (lidUnread) out.lidUnread = true;
  return out;
}

/**
 * Whether this machine has a lid whose switch logind acts on, in one read: { has, sure }. has: an ACPI lid button, or
 * a battery that powers the computer itself (counted on purpose: a laptop whose ACPI lid is not listed still has one,
 * and a tablet with no lid only reads its harmless lid setting). sure: only an ACPI lid with a battery beside it (a lid
 * listed with no battery may be a desktop board's firmware declaring one). A wireless mouse's or keyboard's battery is
 * listed in the same folder with scope "Device" and is not one. Folders are parameters so a test passes a fake tree.
 */
function linuxLid(lidDir, supplyDir) {
  const lids = lidDir || '/proc/acpi/button/lid';
  try { if (fs.readdirSync(lids).length > 0) return { has: true, sure: linuxHasBattery(supplyDir) }; } catch { /* no ACPI lid folder */ }
  return { has: linuxHasBattery(supplyDir), sure: false };
}

/** Whether a battery powers the computer itself (not a mouse's or keyboard's, scope "Device"). */
function linuxHasBattery(supplyDir) {
  const supplies = supplyDir || '/sys/class/power_supply';
  const read = (n, f) => { try { return fs.readFileSync(path.join(supplies, n, f), 'utf8').trim(); } catch { return null; } };
  try {
    return fs.readdirSync(supplies).some((n) => read(n, 'type') === 'Battery' && read(n, 'scope') !== 'Device');
  } catch { return false; }
}

/* What each Linux action does to the agents, in words; an action not listed here leaves them running. */
/* GNOME's "interactive" is left out too: it asks first, in a dialog, and does nothing unanswered.
   GNOME's "logout" is left out on purpose: with linger on (the restart row's ask) the board outlives a logout, and
   without it the restart row already warns that logging out stops the agents. */
const LINUX_STOPPING_ACTION = Object.freeze({
  suspend: 'goes to sleep', hibernate: 'goes to sleep', 'hybrid-sleep': 'goes to sleep',
  'suspend-then-hibernate': 'goes to sleep', 'sleep': 'goes to sleep',
  poweroff: 'turns off', halt: 'turns off', shutdown: 'turns off', reboot: 'restarts', kexec: 'restarts',
  'soft-reboot': 'restarts', 'factory-reset': 'restarts',
});
const LINUX_ACTION_BASE = Object.freeze({ 'goes to sleep': 'go to sleep', 'turns off': 'turn off', restarts: 'restart' });
/* "the desktop ___", "closing the lid ___": what an action does to the computer, as an object. */
const LINUX_ACTION_DOES = Object.freeze({ 'goes to sleep': 'puts it to sleep', 'turns off': 'turns it off', restarts: 'restarts it' });
const minutesWords = (n) => n + (n === 1 ? ' minute' : ' minutes');

/* The Linux readings run up to a dozen short commands, each with linuxRun's two-second timeout, on the request that asks. Settings
   re-reads on every visit, so a reading is kept for ten seconds; a caller with a runner or a seam always reads fresh.
   Accepted: for up to ten seconds after Kosmos is reinstalled, or a fix from For IT admins is run, the row can show the
   old reading. */
const LINUX_READING_TTL_MS = 10000;
const linuxReadings = new Map();
function clearLinuxReadingsForTests() { linuxReadings.clear(); }
function linuxCached(key, opts, read) {
  const o = opts || {};
  // opts.cacheInTest lets a test exercise the cache itself; otherwise a test always reads fresh.
  // Each reading's own seam (linuxSleep for 'sleep', linuxBoard for 'board') bypasses only that reading.
  const seam = key === 'sleep' ? 'linuxSleep' : (key === 'board' ? 'linuxBoard' : null);
  if (o.runner || (seam && seam in o) || (require('./live-execution').inTestRun() && !o.cacheInTest)) return read();
  const now = typeof o.now === 'function' ? o.now() : Date.now();   // seam: a test's clock
  const hit = linuxReadings.get(key);
  if (hit && now - hit.at >= 0 && now - hit.at < LINUX_READING_TTL_MS) return hit.value;
  const hungBefore = Date.now() < linuxHungUntil;
  const value = read();
  // A reading made while a look timed out, at its start or end, is not kept: the next visit reads again.
  // Nor one with skipped looks: its row says it is asked again on the next visit, so it must be.
  if (!hungBefore && Date.now() >= linuxHungUntil && !(value && value.skipped)) linuxReadings.set(key, { at: now, value });
  return value;
}

/**
 * kosmos#8384: the Linux sleep row from readLinuxSleep's reading, or null when nothing could be read (#8375).
 *
 * As on the Mac, closing the lid and running on battery are the expected pauses: plugged in and open it keeps
 * working, so those findings are battOnly. Only a sleep that comes while it is plugged in, open and idle is the plain warning.
 */
function linuxSleepCheck(reading) {
  const r = reading || {};
  const idle = r.idle || null, lid = r.lid || null, gnome = r.gnome || null;
  if (!idle && !lid && !gnome && !r.gnomeUnread && !r.lidUnread && !r.skipped) return null;
  const stops = (a) => (a && Object.prototype.hasOwnProperty.call(LINUX_STOPPING_ACTION, a)) ? LINUX_STOPPING_ACTION[a] : null;
  const idleStops = Boolean(idle && stops(idle.action));
  const gnomeAc = Boolean(gnome && stops(gnome.ac) && gnome.acMinutes !== 0);
  const gnomeBatt = Boolean(gnome && stops(gnome.battery) && gnome.batteryMinutes !== 0);
  const after = (m) => (m ? 'after ' + minutesWords(m) : 'after a while');
  const lidByDesktop = Boolean(lid && lid.desktopHandles);
  const lidStops = !lidByDesktop && Boolean(lid && (stops(lid.ac) || stops(lid.battery) || stops(lid.docked)));
  const holderUnknown = Boolean(lid && lid.holderUnknown && !lidByDesktop);
  const lidNote = holderUnknown ? ' We could not tell whether something else on this computer, such as a desktop, decides the lid.'
    : lidByDesktop ? ' What closing the lid does is up to something else on this computer, such as your desktop, '
    + 'which holds it right now (this can change when another screen is connected or removed).' : '';
  const said = [], verbs = [];
  const plugged = [];   // the verbs of what happens plugged in, open and idle: the title's "on its own"
  const say = (sentence, verb) => { said.push(sentence); verbs.push(verb); };
  if (idleStops) plugged.push(stops(idle.action));
  if (gnomeAc) plugged.push(stops(gnome.ac));
  if (idleStops) say('After ' + (idle.minutes ? minutesWords(idle.minutes) : 'a while') + ' with nobody using it, this computer ' + stops(idle.action) + '.', stops(idle.action));
  if (gnomeAc) say('While it is plugged in, ' + after(gnome.acMinutes) + ' with nobody using it, the desktop ' + LINUX_ACTION_DOES[stops(gnome.ac)] + '.', stops(gnome.ac));
  if (gnomeBatt) say('On battery, ' + after(gnome.batteryMinutes) + ' with nobody using it, the desktop ' + LINUX_ACTION_DOES[stops(gnome.battery)] + '.', stops(gnome.battery));
  if (lidStops) {
    const ac = stops(lid.ac), batt = stops(lid.battery);
    const before = said.length;
    const unless = lid.docked && !stops(lid.docked) ? ', unless another screen is connected' : '';
    const docked = stops(lid.docked);
    /* logind asks the docked setting first when another screen is connected, so a docked stop is said whenever it is
       set, beside the others. */
    if (!ac && !batt) say('When the lid closes with another screen connected, this computer ' + docked + '.', docked);
    else if (ac && batt && ac !== batt) {
      say('When the lid closes while it is plugged in, this computer ' + ac + unless + '.', ac);
      say('When the lid closes on battery, it ' + batt + unless + '.', batt);
    } else if (ac && batt) say('When the lid closes, this computer ' + ac + unless + '.', ac);
    else if (ac) say('When the lid closes while it is plugged in, this computer ' + ac + unless + '.', ac);
    else say('When the lid closes on battery, this computer ' + batt + unless + '.', batt);
    if ((ac || batt) && docked) say('With another screen connected, closing the lid ' + LINUX_ACTION_DOES[docked] + ' too.', docked);

    if (lid.sure === false && said.length > before) {
      const lidPart = said.splice(before).map((x, i) => (i === 0 ? x.charAt(0).toLowerCase() + x.slice(1) : x)).join(' ');
      said.push('If it has a lid: ' + lidPart);
    }
  }
  /* The words follow what was found: a computer set to turn off is not said to sleep, and one that
     restarts is not said to stay off. */
  const what = (vs) => ['goes to sleep', 'turns off', 'restarts'].filter((v) => vs.includes(v)).map((v) => LINUX_ACTION_BASE[v]).join(' or ');
  const until = (vs) => {
    const parts = [vs.includes('goes to sleep') ? 'it wakes' : null, vs.includes('turns off') ? 'it is started again' : null,
      vs.includes('restarts') ? 'it has restarted' : null].filter(Boolean);
    return parts.length === 1 && parts[0] === 'it has restarted' ? ' Your agents stop while it restarts.'
      : ' Your agents stop until ' + parts.join(' or ') + '.';
  };
  // Where to change it, only for what was found; a file path is for an administrator.
  const desktopFix = (gnomeAc || gnomeBatt)
    ? ((idleStops || lidStops) ? ' You can change the desktop\'s part in its Power settings, under Automatic Suspend.'
      : ' You can change it in the desktop\'s Power settings, under Automatic Suspend.') : '';
  /* A real snippet, as the other admin fields are commands; Settings shows it as code. Restarting the
     computer applies it: restarting systemd-logind by hand can end the sessions logged in. */
  /* The lid key is the plugged-in one only: closed on battery it should still sleep, or it drains in a bag.
     One file per finding, so a later fix never undoes an earlier one. */
  const files = [];
  /* zz-: logind reads its drop-ins in name order and the last one wins, so these come after numbered and most named
     files. */
  if (idleStops) files.push(['zz-kosmos-idle.conf', 'IdleAction=ignore']);
  // HandleLidSwitchExternalPower needs systemd 235 or later; older ones (CentOS 7) ignore it.
  if (lidStops && stops(lid.ac) && !lid.extUnread && !holderUnknown) files.push(['zz-kosmos-lid.conf', lid.noExt ? 'HandleLidSwitch=ignore' : 'HandleLidSwitchExternalPower=ignore']);
  // On that older logind the one key covers battery too, and the words say so.
  const lidBothNote = lidStops && stops(lid.ac) && lid.noExt ? ' On this computer that change also stops the lid putting it to sleep on battery.' : '';
  if (lidStops && stops(lid.docked) && !holderUnknown) files.push(['zz-kosmos-lid-docked.conf', 'HandleLidSwitchDocked=ignore']);
  /* One command that pastes as it reads, for an administrator's root
     shell, as the Windows row's command is for an administrator's prompt; then a restart applies it. */
  const extra = files.length ? { admin: ['mkdir -p /etc/systemd/logind.conf.d'].concat(files.map(([f, k]) =>
    'printf \'[Login]\\n' + k + '\\n\' > /etc/systemd/logind.conf.d/' + f)).join(' && ') } : {};
  // The lid fix is the plugged-in key only, so say so.
  const lidAcOnly = lidStops && stops(lid.ac) && stops(lid.battery) && !lid.noExt ? ' After that, closing the lid on battery still ' + (stops(lid.battery) === 'goes to sleep' ? 'puts it to sleep, as it should.' : (stops(lid.battery) === 'turns off' ? 'turns it off.' : 'restarts it.')) : '';
  const logindFix = files.length ? (desktopFix ? ' An administrator can change the rest from a root shell (the command under For IT admins), then restart the computer. Your agents stop while it restarts, and come back by themselves only if Kosmos starts by itself (the row about that says).'
    : ' An administrator can change ' + (files.length > 1 ? 'them' : 'it') + ' from a root shell (the command under For IT admins), then restart the computer. Your agents stop while it restarts, and come back by themselves only if Kosmos starts by itself (the row about that says).') + lidAcOnly + lidBothNote : '';
  if (idleStops || gnomeAc) {
    const vs = verbs;
    return Object.assign({ key: 'sleep', state: STATE.ATTENTION,
      title: 'This computer can ' + what(plugged) + ' on its own',
      detail: said.join(' ') + until(vs) + desktopFix + logindFix + lidNote
        + (r.skipped ? ' Some other settings were slow to answer and were not asked.' : '') }, extra);
  }
  if (lidStops || gnomeBatt) {
    const dockedOnly = lid && !stops(lid.ac) && !stops(lid.battery) && stops(lid.docked);
    const lidWords = (dockedOnly ? 'when its lid closes with another screen connected' : 'when its lid closes')
      + (lid && lid.sure === false ? ', if it has one' : '');
    const title = lidStops && gnomeBatt ? 'This computer can ' + what(verbs) + ' on battery, or ' + lidWords
      : (lidStops ? 'This computer can ' + what(verbs) + ' ' + lidWords : 'This computer can ' + what(verbs) + ' on battery');
    /* The plugged-in promise needs the plugged-in desktop setting: when that was not read, there is no promise and the
       row is not the battery-only kind. */
    // A desktop seen, or not ruled out (the ask failed), with its settings unread: no plugged-in promise.
    const acUnknown = (r.gnomeUnread && r.gnomeUnread !== 'battery') || (r.desktop !== false && r.desktop !== undefined && !gnome)
      || holderUnknown;   // who decides the lid was not read: no promise about it either
    return Object.assign({ key: 'sleep', state: STATE.ATTENTION, title },
      acUnknown ? {} : { battOnly: true },
      { detail: said.join(' ')
        + (acUnknown ? (r.desktop === true || r.gnomeUnread === 'ac'
            ? ' Your desktop\'s own power settings could not be read, so we cannot tell whether it keeps working while plugged in.'
            : ' We could not tell whether a desktop\'s own power settings put it to sleep while plugged in.')
          : ' Plugged in and open, it keeps working, so for overnight work leave it plugged in and open.')
        + desktopFix + logindFix
        + (r.gnomeUnread === 'battery' ? ' Part of your desktop\'s power settings could not be read.' : '') + lidNote
        + (r.skipped ? ' Some other settings were slow to answer and were not asked.' : '') }, extra);
  }
  // A skipped look after a finding was read does not hide the finding; only an otherwise quiet reading is unknown.
  if (r.skipped) {
    return { key: 'sleep', state: STATE.UNKNOWN,
      title: 'We could not check this computer\'s sleep settings just now',
      detail: 'Some of this computer\'s settings were slow to answer, so not every one was asked; they are asked again on the next visit.' };
  }
  if (r.lidUnread) {
    return { key: 'sleep', state: STATE.UNKNOWN,
      title: 'We could not read this computer\'s lid setting',
      detail: 'Nothing else we read puts it to sleep, but its lid setting did not answer when we asked, so we cannot '
        + 'tell what closing the lid does.' };
  }
  // Before any all-clear: a GNOME read that failed, wholly or partway, is never a tick.
  if (r.gnomeUnread) {
    // Say only what was read: the plugged-in half when it answered, and Linux's own settings only when logind did.
    const partial = r.gnomeUnread === 'battery' && gnome && gnome.ac && (!stops(gnome.ac) || gnome.acMinutes === 0);
    return { key: 'sleep', state: STATE.UNKNOWN,
      title: 'We could not read your desktop\'s power settings',
      detail: (partial
        ? 'Your desktop\'s plugged-in setting does not put this computer to sleep, but its battery setting did not '
          + 'answer when we asked, so we cannot tell what it does on battery.'
        : (r.gnomeUnread === 'service' && r.desktop !== true
          ? 'We could not tell whether this computer has a desktop with sleep settings of its own: the services we ask '
            + 'did not answer.'
          : 'Your desktop is running, but its power settings did not answer when we asked, so we cannot tell whether '
            + 'it puts this computer to sleep.'))
        + (idle ? ' Linux\'s own settings do not.' : ' Linux\'s own settings could not be read either.') };
  }
  /* Nothing read puts it to sleep. The title says whose settings those were. */
  if (gnome) {
    return { key: 'sleep', state: STATE.OK,
      // Only the desktop's half read (logind unreachable, a container): the title says whose settings.
      // Not "is not set to sleep": the login screen's own setting was not read.
      title: idle || lid ? 'Nothing we could read puts this computer to sleep' : 'Your desktop\'s power settings do not put this computer to sleep',
      detail: 'So your agents keep working while you are away. We read ' + (idle || lid ? 'Linux\'s own settings and ' : '')
        + 'your desktop\'s power settings. The login screen has a sleep setting of its own, which we cannot read: '
        + 'after a restart, before anyone logs in, it may still put this computer to sleep.' + lidNote };
  }
  /* A desktop whose own settings were not read (KDE's, a logged-out GNOME): the title stays about Linux's own settings
     and the detail says plainly what was not read. Not UNKNOWN: on such a desktop it could never clear, and #8375 keeps
     a row that can never read something out of the could-not-check count. */
  if (r.desktop === true) {
    return { key: 'sleep', state: STATE.OK,
      title: 'Linux\'s own settings do not put this computer to sleep',
      detail: 'Its desktop and its login screen have sleep settings of their own, which we could not read. After a '
        + 'restart, before anyone logs in, the login screen may put it to sleep, and so may the desktop once someone '
        + 'does. Check them in the desktop\'s Power settings.' + lidNote };
  }
  return { key: 'sleep', state: STATE.OK,
    title: 'Linux\'s own settings do not put this computer to sleep',
    detail: 'So your agents keep working while you are away, unless something else puts it to sleep: a '
      + 'desktop\'s own power settings, if it has one, or the computer it runs inside, if it is a virtual machine.' + lidNote };
}

/** The first-run gate on Linux, the same three answers as the Mac's sleepGate. A Linux board does not walk the
    wizard's sleep step (#5877, frStepSequence), so nothing shows this today; it answers from Linux's own settings so
    that /api/sleep-status never runs pmset there, whoever asks. */
function linuxSleepGate(opts) {
  const reading = linuxCached('sleep', opts, () => readLinuxSleep(opts));
  const row = linuxSleepCheck(reading);
  if (!row) return { checkable: false, because: 'we could not read this computer\'s sleep settings' };
  // A tick for Linux's own settings is not a reading of the desktop's: not checkable, not "prevented".
  if (row.state === STATE.OK && reading && (reading.desktop === true || (reading.desktop === null && !reading.gnome && (reading.idle || reading.lid))
    // A laptop with no display manager seen may still run a desktop started by hand, whose own settings were not read.
    || (reading.desktop === false && !reading.gnome && reading.lid))) return { checkable: false, because: 'we could not read this computer\'s desktop sleep settings' };
  if (row.state === STATE.OK) return { checkable: true, prevented: true };
  // The Mac's three answers exactly: only a measured ATTENTION is "not prevented".
  if (row.state === STATE.ATTENTION) return { checkable: true, prevented: false, because: row.title, battOnly: row.battOnly === true };
  return { checkable: false, because: row.title };
}

/* ===========================================================================
   Sleep, on Windows (win32-board-copy)
   =========================================================================== */

/**
 * The read-only query for the active power plan's "Sleep after" setting, which is what
 * Settings shows as "When plugged in, put my device to sleep after". AC is plugged in,
 * DC is on battery, both in seconds, and 0 means Never. `/qh` is `/query` including
 * settings an OEM or a policy marked hidden, so a machine that hides this one still
 * reads rather than leaving the first-run pill on "Checking..."; neither changes anything.
 */
const POWERCFG_SLEEP_QUERY = Object.freeze(['/qh', 'SCHEME_CURRENT', 'SUB_SLEEP', 'STANDBYIDLE']);

/** STANDBYIDLE's GUID, which powercfg prints untranslated in every language. */
const STANDBYIDLE_GUID = '29f6c1db-86da-48c5-9fdb-f2b67b1f44da';

/**
 * powercfg prints exactly five `0x` values for one setting, in a fixed order: minimum,
 * maximum, increment, then the AC index and the DC index. The labels are translated on
 * a non-English Windows; the values and their order are not.
 */
const POWERCFG_HEX_VALUE_COUNT = 5;
const POWERCFG_AC_POSITION = 3;
const POWERCFG_DC_POSITION = 4;

/** Where a person changes it by hand, in Windows' own words. */
const WINDOWS_POWER_SETTINGS = 'Settings > System > Power & battery';

function powercfgPath() {
  return path.win32.join(process.env.SystemRoot || process.env.windir || 'C:\\Windows', 'System32', 'powercfg.exe');
}

/**
 * `{ acSeconds, dcSeconds }` from powercfg's answer, or null when the answer is not
 * the Sleep-after setting or cannot be read. English labels are used when present;
 * otherwise the five values are read by position, and any other count is unreadable.
 */
function parsePowercfgSleep(text) {
  const raw = String(text || '');
  if (!raw.toLowerCase().includes(STANDBYIDLE_GUID)) return null;
  const lines = raw.split(/\r?\n/);
  const valueOf = (line) => {
    const m = line.match(/:\s*0x([0-9a-f]{1,8})\s*$/i);
    return m ? parseInt(m[1], 16) : null;
  };
  const labelled = (label) => {
    const line = lines.find((l) => l.includes(label));
    return line ? valueOf(line) : null;
  };
  const acLabelled = labelled('Current AC Power Setting Index');
  const dcLabelled = labelled('Current DC Power Setting Index');
  if (acLabelled !== null) return { acSeconds: acLabelled, dcSeconds: dcLabelled };
  const values = lines.map(valueOf).filter((v) => v !== null);
  if (values.length !== POWERCFG_HEX_VALUE_COUNT) return null;
  return { acSeconds: values[POWERCFG_AC_POSITION], dcSeconds: values[POWERCFG_DC_POSITION] };
}

/**
 * How long one powercfg reading answers for. The first-run sleep gate polls every 750ms
 * and the read is a synchronous child process (up to its 5s timeout), so reading on every
 * poll would stall the board's event loop each time. 1.5s is two poll ticks (review
 * round 2): short enough that "Check again" on S3 reflects a sleep time just changed in
 * Settings within a poll or two, long enough that most ticks answer from the reading.
 */
const WIN32_SLEEP_READING_TTL_MS = 1500;
let win32SleepReading = null;   // { runner, at, reading }
let win32SleepClock = () => Date.now();
/** Test seam: the clock the reading's age is measured on. */
function setWin32SleepClockForTests(fn) { win32SleepClock = typeof fn === 'function' ? fn : () => Date.now(); }
/** Test hook: forget the cached reading. */
function resetWin32SleepReading() { win32SleepReading = null; }

/**
 * The powercfg answer: injected text (`opts.powercfg`), or the runner with its timeout,
 * reused for WIN32_SLEEP_READING_TTL_MS. The cache is keyed on the runner, so a different
 * runner (another test's world) never answers from this one's reading.
 */
function readWin32Sleep(opts) {
  if (opts && typeof opts.powercfg === 'string') return { ok: true, stdout: opts.powercfg };
  const runner = (opts && opts.runner) || run;
  const now = win32SleepClock();
  if (win32SleepReading && win32SleepReading.runner === runner && now - win32SleepReading.at < WIN32_SLEEP_READING_TTL_MS) {
    return win32SleepReading.reading;
  }
  const reading = runner(powercfgPath(), [...POWERCFG_SLEEP_QUERY]);
  win32SleepReading = { runner, at: now, reading };
  return reading;
}

/**
 * The Settings sleep row on Windows. Only the plugged-in value decides it: a desktop
 * reports a battery value too, and nothing cheap here can tell a laptop from a desktop,
 * so the battery case is said as a possibility, never as a finding.
 */
function win32SleepCheck(reading) {
  const parsed = reading && reading.ok ? parsePowercfgSleep(reading.stdout) : null;
  if (!parsed) {
    return {
      key: 'sleep',
      state: STATE.UNKNOWN,
      title: 'We could not read this computer\'s sleep settings',
      detail: 'That setting decides whether your agents keep working when you walk away. '
        + 'You can check it in ' + WINDOWS_POWER_SETTINGS + '.',
    };
  }
  if (parsed.acSeconds === 0) {
    return {
      key: 'sleep',
      state: STATE.OK,
      title: 'This computer does not go to sleep while it is plugged in',
      detail: 'So your agents keep working while you are away. On battery it may still sleep '
        + 'to save power, so for overnight work leave it plugged in.',
    };
  }
  const minutes = Math.max(1, Math.round(parsed.acSeconds / 60));
  return {
    key: 'sleep',
    state: STATE.ATTENTION,
    title: `This computer goes to sleep after ${minutes} ${minutes === 1 ? 'minute' : 'minutes'} when it is plugged in`,
    detail: 'Your agents stop when it sleeps and start again when you wake it. To keep them '
      + 'working while you are away, open ' + WINDOWS_POWER_SETTINGS + ' and set the '
      + 'plugged-in sleep time to Never.',
  };
}

/** The first-run gate on Windows, the same three answers as the Mac's sleepGate. */
function win32SleepGate(opts) {
  const row = win32SleepCheck(readWin32Sleep(opts));
  if (row.state === STATE.OK) return { checkable: true, prevented: true };
  if (row.state === STATE.ATTENTION) return { checkable: true, prevented: false, because: row.title, battOnly: false };
  return { checkable: false, because: row.title };
}

/* ===========================================================================
   The things it needs installed
   =========================================================================== */

/**
 * ⚠️ ASKS `create.binPaths`, WHICH IS WHAT CREATION ITSELF ASKS. Looking up
 * `claude` on PATH instead would be a second definition of "is it installed",
 * and it would disagree: this server runs under launchd with a PATH that does
 * not include `~/.local/bin`, so `which claude` answers no on a machine where
 * creation works perfectly. A check that looks somewhere else than the code it
 * is vouching for is worse than no check.
 */
function installedCheck(opts) {
  const { claudeBin, tmuxBin } = create.binPaths(opts);
  /**
   * 🛑 CLAUDE CODE IS REPORTED, NOT REQUIRED (#979, Josh 2026-08-26 10:32:
   * "we assume that not everybody is going to have Claude Code... we're not
   * forcing people to have Claude Code as part of the installer").
   *
   * This row used to list Claude Code beside tmux as a thing the MACHINE
   * needs, whichever provider the person picked. So somebody who chose GPT
   * was told their Mac was missing something it does not need, on the screen
   * whose job is to say whether they can proceed. They can: an OpenAI agent
   * runs on codex and never touches the Claude binary.
   *
   * ⚠️ THE FACT STAYS, ONLY THE FRAMING GOES. "Is Claude Code on this Mac" is
   * true and useful even when it is not a requirement -- the Connect step
   * needs it to know whether pressing Connect will download anything. What
   * was wrong was the word REQUIRED sitting next to it. So it is probed
   * exactly as before and published on `present`; it just no longer decides
   * the verdict.
   *
   * ⚠️ tmux IS still required, for every provider: it is how Kosmos runs any
   * agent at all. The two are not symmetrical and this list is where that is
   * recorded.
   */
  const { codexBin } = create.binPaths(opts);
  /* ⚠️ THE LABEL IS WHAT A PERSON READS, AND IT USED TO BE "tmux" (#1019). The
     key stays `tmux` -- it is a stable identifier -- but the LABEL reaches
     sentences, and this row is now the only one that can produce a warning, so
     "We looked for tmux at ..." became the failure sentence of the whole screen.
     📌 #2304: an earlier version of this note said `present.tmux` is "read
     elsewhere". A repo-wide search finds no consumer of THIS result's
     `present.tmux` (create.js's `job.tmux` is a plist field, unrelated), and the
     win32 branch below relies on that: it does not probe tmux at all, so
     `present.tmux` is simply absent on Windows. Do not "restore" a tmux probe on
     win32 to keep the key present -- nothing reads it, and Windows has no tmux.
     📌 The path still carries the word, because the file really does live at
     `<home>/tmux/bin/tmux` and showing a path you have altered would be worse
     than showing one that contains a term. What changes is that the word is no
     longer the NOUN of a sentence addressed to a person, which is what the two
     standing rulings are about. The Claude Code row beside this one has read
     "Claude Code" rather than "claude" since it was written; this is that. */
  /* #2304/#570: platform-injected like `create.unusablePath(bin, platform)` and
     `ownerOnlyModeIsEnforced`. The required "part that runs agents" is tmux on
     macOS, but Windows has no tmux: the #570 port runs agents THROUGH the Claude
     CLI (`claude agents --json` for the roster/capture, `claude --session-id` for
     create), so on win32 the required substrate is the runner itself. Before
     this, installedCheck required tmux on every platform and told a Windows user
     -- who has no tmux and needs none -- "Kosmos cannot start agents on this
     computer", pointed them at the macOS download, and named a Homebrew tmux
     path. That was the sibling arm of the same #570 defect `create.unusablePath`
     already narrowed.

     ⚠️ TWO OF THREE PLATFORM-DEPENDENT READS ARE INJECTED, THE THIRD CANNOT BE.
     The injected `platform` drives the required-part list (here) AND the
     unusable-path CHARACTER check (`create.unusablePath(bin, platform)` below,
     so a normal win32 backslash path is not misread as unusable and the win32
     arm is assertable from a Mac). The RUNNABILITY probe `runners.isRunnable`
     is deliberately NOT threaded: it is used as an Array callback `(el, i, arr)`
     and must stay single-argument (see `runners.runnableExactly`'s comment and
     `engine.runnable-not-directory.test.js`), so it reads `process.platform`,
     which is correct on the machine it actually runs on. Do not "complete" the
     injection by adding a param to isRunnable -- it breaks the callback contract. */
  // Written without a leading `(` after `=` on purpose: the runnable-not-directory
  // audit's enclosing-function heuristic reads `const x = (` as an arrow-function
  // declaration, which would re-attribute installedCheck's pinned accessSync weak
  // call to a bogus `fn: 'platform'`. `&&` binds tighter than `||`, so this is the
  // same value as `(opts && opts.platform) || process.platform`.
  const platform = opts && opts.platform || process.platform;
  const isWin = platform === 'win32';
  const parts = isWin
    ? [['claude', 'the part that runs agents', claudeBin, true]]
    : [['tmux', 'the part that runs agents', tmuxBin, true]];
  /**
   * ⚠️ BOTH RUNNERS, and the keys are STABLE IDENTIFIERS rather than the
   * display labels. Two reasons, both learned the hard way in this file:
   *
   *   - #979 was filed because Josh picked OPENAI on a fresh Mac and nothing
   *     happened, so a presence map that answers for Claude and not codex
   *     omits the runner the card is about.
   *   - the labels are the same strings the row's sentences are built from,
   *     so a copy edit would silently rename a JSON key. The consumer then
   *     reads `undefined`, which is falsy, which reads as ABSENT -- collapsing
   *     the null-vs-false distinction the rest of this function exists to
   *     protect. `label` stays for the sentences; `key` is the contract.
   *
   * ⚠️ On win32 Claude is REQUIRED above rather than informational, and tmux is
   * not probed at all (there is none, and its default is a macOS Homebrew path).
   * codex-on-win32 is not wired yet (win32roster/capture/create are all
   * Claude-CLI based), so Claude is the win32 substrate; when a codex path lands
   * on Windows, the required set becomes "at least one runner" rather than Claude.
   */
  const informational = isWin
    ? [['codex', 'Codex', codexBin, false]]
    : [['claude', 'Claude Code', claudeBin, false],
       ['codex', 'Codex', codexBin, false]];

  const missing = [];
  const unreadable = [];
  const unusable = [];
  /* One probe, both lists: `present` gets an answer for every part, and the
     buckets that drive the verdict get only the required ones. Probing them
     twice would be two definitions of "installed", which is the mistake this
     function's own header warns about. */
  const present = Object.create(null);
  for (const [key, label, bin, required] of [...parts, ...informational]) {
    /**
     * ⚠️ `statSync`, NOT `existsSync`, AND THE DIFFERENCE IS THE WHOLE POINT OF
     * THE CATCH.
     *
     * `fs.existsSync` never throws: it swallows every error internally and
     * answers `false`. So the `unknown` arm written around it was unreachable
     * code, and an unreadable parent directory — a permissions error, a
     * disconnected mount — came out of it as the flat claim "Claude Code is not
     * where we expected it. An agent made now would not start."
     *
     * That is *we could not look* rendered as a checked negative, in the module
     * whose header says that is the one thing not to do. It shipped because the
     * guard was new code and nothing tested it, which is the other rule.
     *
     * `statSync` throws, so the three answers are real: ENOENT is genuinely
     * absent, anything else is us being unable to see.
     */
    /**
     * ⚠️ AND THE SAME PATH RULE CREATION USES. `createAgent` refuses a path
     * carrying a quote or a newline outright; without this, such a path passed
     * step 2 as "Everything it needs to run is installed" and was refused by
     * creation two screens later.
     */
    /**
     * ⚠️ ITS OWN BUCKET, because "We looked for tmux at <path>" is a sentence
     * about an action nobody took. We refuse these on sight; if the binary
     * really is sitting at that path, the person checks, finds it exactly where
     * the screen says it is not, and the actual cause -- a quote or a newline in
     * the path -- is never named anywhere.
     */
    if (create.unusablePath(bin, platform)) { present[key] = null; if (required) unusable.push({ label, bin }); continue; }

    /**
     * ⚠️ TWO PROBES, BECAUSE `EACCES` MEANS TWO DIFFERENT THINGS HERE and
     * collapsing them puts one of them on the wrong side of the rule.
     *
     *   - `EACCES` from the STAT means we could not traverse to the path at all
     *     — an unreadable parent, a disconnected mount. That is *we could not
     *     look*, and it must not render as a finding.
     *   - `EACCES` from the ACCESS means we looked, we found it, and it is not
     *     runnable. That is a real finding.
     *
     * The first version of this ran them in one try and treated every `EACCES`
     * as "missing", which quietly undid the whole reason the probe moved off
     * `existsSync` in the first place.
     */
    // statSync (result discarded) purely to classify the path: it throws
    // ENOENT for absent and EACCES for unreadable, the two cases isRunnable
    // below cannot tell apart (it collapses both to false). Runnability itself
    // is asked once, by runners.isRunnable, further down.
    /* 🛑 #570: CLASSIFY THE NAME WIN32 WILL ACTUALLY LAUNCH. Claude's canonical
       rung carries no suffix (`...\bin\claude`) while the file on a Windows box
       is `claude.exe`, so statting the bare string threw ENOENT and this screen
       reported Claude Code ABSENT on a machine where it was installed and
       runnable. runners.pathextCandidates is the SAME list isRunnable consults
       below, so the classifier and the runnability check can never disagree
       about which file they are discussing -- the one-definition rule this block
       already follows for "is it runnable", applied to "is it there". On POSIX
       the list is exactly [bin] and this is a no-op.
       ⚠️ A NON-ENOENT ERROR STILL WINS. "We could not look" (EACCES on an
       unreadable parent) must not be flattened into "absent" just because some
       other candidate was cleanly missing, which is the distinction the two
       probes below exist to preserve. */
    let statErr = null;
    for (const candidate of runners.pathextCandidates(bin)) {
      try { fs.statSync(candidate); statErr = null; break; }
      catch (err) { if (!statErr || (err && err.code !== 'ENOENT')) statErr = err; }
    }
    if (statErr) {
      const err = statErr;
      if (err && err.code === 'ENOENT') { present[key] = false; if (required) missing.push({ label, bin }); continue; }
      /**
       * ⚠️ RECORDED, NOT RETURNED. Returning here threw away whatever the OTHER
       * probe had already established: with Claude genuinely absent and tmux
       * unreadable, the whole check came back "We could not check what is
       * installed", naming only tmux — and `attention` dropped to zero, so the
       * screen said nothing needed doing while Claude was definitively missing.
       * 📌 That pairing can no longer be built (#979 left one required
       * part), so the illustration is history rather than a live case. The
       * decision it justifies, continue rather than return, is unchanged and
       * is what a second required part would rely on.
       *
       * That is the identical defect `sleepCheck` above documents fixing, in
       * its sibling function, written the same afternoon. Half the answer was
       * read and none of it was reported.
       */
      // `null`, not false: we could not look, which is not the same as absent.
      present[key] = null;
      if (required) unreadable.push({ label, bin, because: String((err && err.message) || err) });
      continue;
    }

    /**
     * ⚠️ A FILE WE COULD ACTUALLY RUN, not merely something at that path.
     * `statSync` alone succeeds for a DIRECTORY named `claude` and for a file
     * with no execute bit, both of which came back as "There is nothing else
     * for you to go and find", on the screen whose job is promising the thing
     * will work. launchd would then start the job and it would fail silently,
     * which is the worst available outcome: nothing on screen, nothing running.
     *
     * 🔑 ONE definition of "is this runnable" (#1641/#1592). This used to inline
     * `st.isFile()` + `accessSync(bin, X_OK)`, a second copy of the definition
     * #1592 converged four other sites onto. It now asks `runners.isRunnable`,
     * the identical question (a plain file, not a directory, with an exec bit
     * THIS process can run). The statSync above stays because it separates
     * ENOENT from an unreadable path; isRunnable answers only runnable-or-not.
     *
     * ⚠️ X_OK IS NOT RUNNABILITY (#1567). A truncated launcher left by a
     * cancelled `claude install` passes X_OK and is NOT runnable; only
     * connect.js's `--version` probe catches that, and Connect re-downloads on
     * it. So `present: true` here means "the file is on this computer and
     * executable", NOT "it runs", and the copy below is worded to match.
     */
    if (runners.isRunnable(bin)) {
      present[key] = true;
    } else {
      present[key] = false;
      if (required) missing.push({ label, bin });
    }
  }

  if (!missing.length && !unreadable.length && !unusable.length) {
    return {
      key: 'installed',
      state: STATE.OK,
      /* #1567: was "Everything it needs is installed" / "Nothing for you to go
         and find", the pack's screen-4 row. This check confirms the files are
         PRESENT (statSync + X_OK), not that they RUN, and a truncated launcher
         passes X_OK, so the old line vouched for a binary Connect then
         re-downloads. Softened to a presence claim, which is true in both cases;
         Connect does the runnability check. Josh's screen-4 wording ruling: this
         is a conservative honesty fix, the final phrasing is his to set live. */
      title: 'Everything it needs is on this computer',
      detail: 'Nothing for you to go and find.',
      present,
    };
  }

  /**
   * ⚠️ THREE BUCKETS, AND EVERY ONE OF THEM GETS SAID.
   *
   * This is the third time this one function has dropped a finding on the
   * floor by returning early. `unreadable` beat `missing` first; then
   * `unusable` was added as its own bucket — with its own early return, ahead
   * of both — so `installedCheck({claudeBin: '/nowhere/claude', tmuxBin:
   * "/opt/home'brew/bin/tmux"})` reported ONLY the quoted tmux path and never
   * mentioned that Claude Code was absent. Measured. Reachable in real life by
   * a home directory with an apostrophe in it.
   *
   * ⚠️ DO NOT RUN THAT REPRO AND CONCLUDE THE FIX REGRESSED (#979). That
   * exact call now produces that exact output, and it is CORRECT: Claude
   * Code is no longer a required part, so not naming it is the point rather
   * than the bug. The example is kept because the reasoning it justifies,
   * collect every bucket and return once, is unchanged.
   *
   * `sleepCheck` above documents fixing this same shape twice. The lesson that
   * did not travel is that the fix has to be structural: assemble the sentence
   * from whatever is in each bucket, rather than picking a winner and
   * returning.
   */
  /* #2304 defect-2: the two FAILURE arms below carried macOS-only copy that a
     win32 user meets first once `platform.js` SUPPORTED includes win32. Three
     phrases read wrong on Windows and are platform-gated on the same injected
     `platform`/`isWin` the required-part list uses (both branches assertable
     from a Mac, the #570/#2312 pattern):
       - the forbidden-character summary lists "a backslash", but on win32 a
         backslash is the path SEPARATOR and `create.unusablePath` allows it
         (#1889), so naming it would tell every Windows user their normal path is
         the fault;
       - "the parts of macOS that start an agent" names the wrong OS;
       - the missing-remedy's "Download for macOS" points a Windows user at the
         wrong build.
     Josh owns the final Windows wording (copy is reversible, his ruling); this
     ships the best honest platform-correct default. darwin is byte-identical. */
  const badChars = isWin ? 'A quote or a line break' : 'A quote, a backslash or a line break';
  const badCharsLower = isWin ? 'no quotes or line breaks' : 'no quotes, backslashes or line breaks';
  const agentStarter = isWin ? 'the part of this computer that starts an agent' : 'the parts of macOS that start an agent';
  const problems = missing.length || unusable.length;
  const parts_ = [];
  if (missing.length) {
    parts_.push('We looked for ' + missing.map((m) => `${m.label} at ${m.bin}`).join(', and ') + '.');
  }
  if (unusable.length) {
    parts_.push('The path set for '
      + unusable.map((u) => `${u.label} is ${u.bin}`).join(', and the one for ')
      + '. ' + badChars + ' in a path is something we will not pass on to '
      + agentStarter + ', whatever is at the end of it.');
  }
  if (unreadable.length) {
    parts_.push(`We could not check ${unreadable.map((u) => u.label).join(' or ')} at all.`);
  }

  if (!problems) {
    return {
      key: 'installed',
      state: STATE.UNKNOWN,
      title: 'We could not check what is installed',
      detail: unreadable.map((u) => `Looking for ${u.label} at ${u.bin} did not work (${u.because})`).join(', and ')
        + '. That does not mean anything is missing, only that we could not see it.',
      present,
    };
  }

  /* 🛑 THE HEADLINE NAMES THE CONSEQUENCE, NOT THE COMPONENT (#1019, and I
     carded the regression before shipping it). Until #979 this row could
     produce three different sentences and rarely produced this one. #979
     correctly stopped requiring Claude Code, which left tmux as the ONLY
     required part -- so "tmux is not where we can use it" was promoted from an
     edge case to THE failure sentence of this screen.

     ⚠️ AND IT IS THE WRONG NOUN FOR THE READER. tmux is how Kosmos runs agents;
     a person reading it learns nothing they can act on. This codebase already
     carries two rulings that the word must not reach a person, one of them
     citing Josh being handed a `tmux` command and getting `command not found`.

     📌 THE PATH IS STILL SAID, at the end. `engine/machine.test.js` argues for
     it in as many words -- "the one piece of information that lets anybody fix
     it" -- and that argument was written when tmux might have been the person's
     own Homebrew copy. It is not any more: `bin/kosmos` exports
     AGENT_WORKFORCE_TMUX_BIN as `$KOSMOS_HOME/tmux/bin/tmux`, a private copy
     the installer places unconditionally. So the path is support detail rather
     than an instruction, and it goes after the remedy instead of instead of one. */
  const named = [...missing, ...unusable].map((x) => x.label);
  /* ⚠️ THE TWO BUCKETS KEEP DIFFERENT REMEDIES, because reinstalling only fixes
     one of them. A MISSING part means Kosmos's own files were damaged, and a
     reinstall genuinely puts them back. An UNUSABLE PATH means the place Kosmos
     is installed contains a quote, a backslash or a line break -- reinstalling
     to that same place would reproduce it exactly, so offering a reinstall
     there would be advice that cannot work, which is the defect this card is
     about wearing different clothes. */
  const remedy = missing.length && !unusable.length
    ? (isWin
      /* TODO(#2304/#570): the Windows install/download TARGET is a product
         decision -- does installkosmos.com serve a Windows build yet? Until it
         does, the honest remedy is framed around the runner, NOT a Kosmos
         re-download: on win32 the required "part that runs agents" IS the runner
         (Claude Code), so pointing a Windows user at a Kosmos reinstall would not
         put back a missing runner. Josh owns the final Windows phrasing. */
      ? 'Install the part that runs agents, then open Kosmos again. Your agents and '
        + 'settings stay on this computer.'
      : 'Reinstalling Kosmos puts it back: open installkosmos.com and click Download for '
        + 'macOS. Your agents and settings stay on this computer; installing again does '
        + 'not remove them.')
    /* The UNUSABLE-path remedy is gated on the same reasoning as the missing one:
       on win32 the part whose path is unusable is the RUNNER (the required part is
       the runner, not tmux), so "reinstall Kosmos to a clean folder" would not move
       the runner's path -- the same Kosmos-centric dishonesty the missing arm
       avoids. darwin keeps the exact existing wording (its unusable part is the
       installer's private tmux copy, so "reinstall Kosmos" is honest there). */
    : (isWin
      ? 'The part that runs agents is installed somewhere Kosmos cannot start it from. '
        + 'Installing it again to a folder with ' + badCharsLower + ' in its name is what fixes this.'
      : 'Kosmos is installed somewhere it cannot start agents from. Installing it again to a '
        + 'folder with ' + badCharsLower + ' in its name is what fixes this.');
  return {
    key: 'installed',
    state: STATE.ATTENTION,
    title: 'Kosmos cannot start agents on this computer',
    detail: 'Something it needs is not where it should be, so an agent made now would not '
      + 'start. ' + remedy + ' ' + parts_.join(' '),
    present,
  };
}

/* ===========================================================================
   Starting themselves
   =========================================================================== */

/**
 * Whether the part of macOS that starts things at login can be reached at all.
 *
 * ⚠️ This is a WEAKER claim than the wireframe's "your agents will start
 * themselves", and deliberately so. What we can establish from here is that
 * `launchctl` answers for this login session — which is what every agent's job
 * is registered with. Whether a particular agent comes back after a reboot is a
 * claim about a reboot we have not done.
 */
function restartCheck(runner) {
  const uid = typeof process.getuid === 'function' ? process.getuid() : null;
  if (uid === null) {
    return {
      key: 'restart',
      state: STATE.UNKNOWN,
      // The pack's unknown row, verbatim, at the pack's length.
      title: 'We could not check whether agents start themselves',
      detail: 'Not the same as it being wrong. We could not look.',
    };
  }
  const got = runner('/bin/launchctl', ['print', `gui/${uid}`]);
  if (got.ok) {
    /**
     * ⚠️ THE COPY IS JOSH'S, VERBATIM (2026-08-17 screen-4 annotation), AND
     * HIS RULING SUPERSEDED THE OLD HEDGE. History, kept because this string
     * has flipped twice: the first version claimed "Your agents will start
     * themselves" over a probe that only established launchctl answers for
     * this login session; the hedged rewrite ("set to", plus an out-loud
     * caveat about agents other programs started) fixed that and was then
     * replaced by Josh's plainer wording. What survives of the hedge is the
     * word HERE: "Agents made here" scopes the claim to agents Kosmos makes,
     * which is exactly what the launchctl probe supports -- an adopted agent
     * some other program started may have no launchd job, and this sentence
     * no longer claims otherwise. The detail's "come back on their own" is a
     * will-claim about those same Kosmos-made agents; Josh ruled the plain
     * form knowingly, so do not re-hedge it without his word.
     */
    return {
      key: 'restart',
      state: STATE.OK,
      // Josh's wording, verbatim (2026-08-17 screen-4 annotation).
      title: 'Agents made here automatically restart themselves',
      detail: 'They come back on their own after this computer restarts.',
    };
  }
  /**
   * ⚠️ UNKNOWN, NOT ATTENTION, and this one was miscounted by the module that
   * documents the miscount. `launchctl` failing to answer does not establish
   * that anything is wrong with the jobs — it establishes that we could not ask.
   * Reporting it as `attention` puts a thing-we-could-not-read into the count of
   * things-that-need-doing, which `check()` keeps separate precisely so that
   * "two things need your attention" is never half false.
   */
  return {
    key: 'restart',
    state: STATE.UNKNOWN,
    title: 'We could not check whether agents start themselves',
    detail: 'Not the same as it being wrong. We could not look.',
  };
}

/* ===========================================================================
   The screen
   =========================================================================== */

/**
 * The "how to find and open the Kosmos app" hint, PLATFORM-AWARE (kosmos#2086).
 *
 * The board's UI had no platform awareness and told everyone to use Spotlight (a
 * macOS thing), which a Windows user hit on the first-run screen before ever
 * reaching the agents pane. macOS keeps the Spotlight wording; every other
 * platform gets platform-NEUTRAL wording. Neutral, not Windows-specific ("Start
 * menu"), on purpose: the Windows app-location LOGIC (where Kosmos installs on
 * Windows, and the Windows equivalent of the /Applications check below) is the
 * #570 Windows umbrella's to add; this change only stops the macOS-only
 * instruction from showing OFF macOS. When #570 adds real Windows locations it
 * can extend this one helper rather than a second copy.
 *
 * Takes `platform` as an ARG (like #2039's store.dataRootFor), so the two
 * branches are assertable from any OS, not only the one the test runs on.
 */
function findAppHint(platform) {
  return platform === 'darwin'
    ? 'Type Kosmos into Spotlight, the magnifying glass at the top right of your '
        + 'screen, and it will find it.'
    : 'Open Kosmos the way you normally open apps on this computer, and it will start.';
}

/**
 * The could-not-look answer, defined ONCE. The /api/machine route's degraded
 * catch path publishes this same row, and a second hand-copied literal there
 * went stale the moment this wording moved.
 */
function appLocationUnknown(platform) {
  return {
    key: 'app-location',
    state: STATE.UNKNOWN,
    title: 'We could not check where the Kosmos icon is',
    detail: 'Nothing is wrong. ' + findAppHint(platform || process.platform),
  };
}

/**
 * Where the Kosmos icon actually IS, looked up rather than remembered.
 *
 * ⚠️ WHY THIS EXISTS (orientation spec, 2026-08-14): the installer's APP_DIR
 * is a shell variable that was never persisted, so the app had no idea where
 * its own icon landed -- and the icon legitimately lands in three places:
 * /Applications (the account could write there), ~/Applications (fallback,
 * measured on the first real clean-machine run when the tester concluded the
 * install "did not put it in my applications"), or nowhere. A screen saying
 * "it is in your Applications folder" without looking would be a state
 * nobody checked rendered as fact.
 *
 * ⚠️ EXISTENCE, not provenance, deliberately: this check says "we found a
 * Kosmos here" when a Kosmos.app directory is present, and does not try to
 * prove the bundle is this install's the way install/kosmos's bundle_is_ours
 * does. The spec weighed this: an honest "we found one" beats a provenance
 * proof that lands a healthy machine in unknown.
 *
 * Four answers, per the spec's table, in this module's check shape:
 * found in /Applications (ok), found in ~/Applications (ok, its own title,
 * because the path differs and the installer already words it this way),
 * found in neither (attention -- with the sentence that absence-of-finding
 * is not absence: "That is not the same as it not being there"), and could
 * not look (unknown -- "Nothing is wrong").
 *
 * `opts.appDirs` overrides the two real folders so tests never depend on
 * this machine's actual /Applications -- the same injection shape as
 * opts.runner and opts.pmset.
 *
 * Known limit, not an oversight: the installer accepts KOSMOS_SYS_APP_DIR
 * and KOSMOS_APP_DIR overrides, and those shell variables are never
 * persisted -- so a machine installed to a custom folder reads attention
 * here. The copy stays honest about exactly that ("That is not the same as
 * it not being there").
 */
function appLocationCheck(opts) {
  // Platform drives only the "how to find it" WORDING (kosmos#2086), not the
  // look below. Defaults to this machine; overridable so both branches are
  // testable from any OS.
  const platform = platformOf(opts);
  /* win32-board-copy (W-16): Windows has no Applications folder to look in. The app
     IS its folder, and the board knows where that is. */
  if (platform === 'win32') return win32AppLocationCheck(opts);
  // ⚠️ A malformed override THROWS rather than silently probing the real
  // machine. The fallback used to require length exactly 2, so a test passing
  // one or three directories by mistake read the operator's real
  // /Applications under a green run -- the exact leak the override exists to
  // prevent.
  let dirs;
  if (opts && opts.appDirs !== undefined) {
    if (!Array.isArray(opts.appDirs) || opts.appDirs.length === 0
        || !opts.appDirs.every((d) => typeof d === 'string' && d.length > 0)) {
      // Non-string elements included: path.join would TypeError inside the
      // look's try, read as errored, and answer a fabricated could-not-look
      // -- the one state this guard exists to keep honest.
      throw new Error('appDirs override must be a non-empty list of folders');
    }
    dirs = opts.appDirs;
  } else {
    dirs = ['/Applications', path.join(os.homedir(), 'Applications')];
  }
  // The pack's row, verbatim: "you will find it" tells a person what to do
  // next where "Kosmos is" only reports a fact (screen 1 ruling).
  const TITLES = [
    'You will find it in your Applications folder',
    'You will find it in the Applications folder inside your home folder',
  ];
  const OPEN_FROM_THERE = 'Open it from there whenever you want it. Clicking it starts '
    + 'Kosmos if it is not already running.';
  // ⚠️ An unreadable FIRST folder no longer ends the look. A machine whose
  // /Applications errors EACCES but whose home Applications holds the app was
  // told "we could not check" when a definite yes was one iteration away --
  // could-not-look is the honest LAST answer, never the eager one.
  let errored = false;
  for (let i = 0; i < dirs.length; i++) {
    try {
      const st = fs.statSync(path.join(dirs[i], 'Kosmos.app'));
      // A FILE named Kosmos.app is not the app; keep looking rather than
      // pointing somebody at a thing that will not open.
      if (st.isDirectory()) {
        // Index 0 and 1 are the two real folders; an injected extra gets a
        // title AND detail that name no folder ("from there" would point at
        // a place the title deliberately declines to name).
        const named = i < TITLES.length;
        const title = named ? TITLES[i] : 'We found the Kosmos icon on this computer';
        const detail = named ? OPEN_FROM_THERE
          : 'Open it from where you found it. Clicking it starts Kosmos if it is not already running.';
        return { key: 'app-location', state: STATE.OK, title, detail };
      }
    } catch (err) {
      if (err && err.code === 'ENOENT') continue;
      // Anything but a clean "not there" means we could not complete this
      // look -- remember it and keep going, because a find anywhere is still
      // a find.
      errored = true;
    }
  }
  if (errored) {
    // "Could not look" must never render as "it is not there".
    return appLocationUnknown(platform);
  }
  return {
    key: 'app-location',
    state: STATE.ATTENTION,
    title: 'We could not find the Kosmos icon',
    detail: 'That is not the same as it not being there. ' + findAppHint(platform),
  };
}

/**
 * Open Finder AT the Kosmos icon -- the pack's "Show me where it is" on the
 * Success screen. Reliability-or-no-button, same rule as the sleep row: the
 * screen only offers this where the look answered ok, and this function
 * re-derives the location itself with the SAME loop discipline as the check
 * (never a path from the request, never a remembered one). A location that
 * cannot be found RIGHT NOW refuses with a sentence rather than opening
 * nothing.
 *
 * ⚠️ The runner seam mirrors projects.setRevealRunner: tests inject, and the
 * production path is execFileSync open -R (an argument array, no shell).
 */
let appRevealRunner = null;
function setAppRevealRunner(f) { appRevealRunner = f; }

/* win32-board-copy (W-16): the Kosmos folder on Windows, looked up rather than
   remembered. `opts.bundleRoot` is the seam; production asks win32board, the same
   answer the updater's manual offer and the logon task use. Lazily required so a Mac
   never loads the Windows module to draw a Mac row. */
function windowsKosmosFolder(opts) {
  if (opts && 'bundleRoot' in opts) return opts.bundleRoot;
  return require('./win32board').bundleRoot({ platform: 'win32' });
}

/* win32-update-apply: is this board running from inside the updater's folder (the logon shim's
   fallback while an update is being put back)? bundleRoot is null there as it is for a source
   checkout, and such a board must not be told it runs "from source". `opts.bundleInUpdateWork` is
   the seam; production asks win32board, the same answer describe() gives. */
function windowsBundleInUpdateWork(opts) {
  if (opts && 'bundleInUpdateWork' in opts) return Boolean(opts.bundleInUpdateWork);
  return require('./win32board').runningFromUpdateWork();
}

function win32AppLocationCheck(opts) {
  let root;
  try {
    root = windowsKosmosFolder(opts);
    if (!root && windowsBundleInUpdateWork(opts)) return appLocationUnknown('win32');
  } catch {
    return appLocationUnknown('win32');
  }
  if (!root) {
    return {
      key: 'app-location',
      state: STATE.UNKNOWN,
      title: 'This Kosmos is running from source',
      detail: 'There is no Kosmos folder to show: a from-source checkout is started by hand.',
    };
  }
  return { key: 'app-location', state: STATE.OK, title: 'Kosmos lives in its own folder', detail: root };
}

function revealApp(opts) {
  if (platformOf(opts) === 'win32') {
    const root = windowsKosmosFolder(opts);
    if (!root && windowsBundleInUpdateWork(opts)) {
      throw new Error('Kosmos is running from a copy the updater is holding while it puts an update back, so there is no Kosmos folder to show just now');
    }
    if (!root) throw new Error('this Kosmos is running from source, so there is no Kosmos folder to show');
    const opened = win32explorer.openFolder(root);
    if (!opened.ok) throw new Error('we could not open your Kosmos folder: ' + opened.because);
    return { ok: true };
  }
  let dirs;
  if (opts && opts.appDirs !== undefined) {
    if (!Array.isArray(opts.appDirs) || opts.appDirs.length === 0
        || !opts.appDirs.every((d) => typeof d === 'string' && d.length > 0)) {
      throw new Error('appDirs override must be a non-empty list of folders');
    }
    dirs = opts.appDirs;
  } else {
    dirs = ['/Applications', path.join(os.homedir(), 'Applications')];
  }
  // The check's own loop discipline: ENOENT keeps looking, anything else
  // is remembered as could-not-look -- and could-not-look must never render
  // as "it is not there" (the rule appLocationCheck states at its unknown
  // return). The opener runs OUTSIDE the stat try, so a found icon whose
  // reveal fails reports the reveal failing, never "not found".
  let found = null;
  let errored = false;
  for (let i = 0; i < dirs.length && !found; i++) {
    const candidate = path.join(dirs[i], 'Kosmos.app');
    try {
      if (fs.statSync(candidate).isDirectory()) found = candidate;
    } catch (err) {
      if (!err || err.code !== 'ENOENT') errored = true;
    }
  }
  if (!found) {
    throw new Error(errored
      ? 'we could not look just now, so we cannot say where the icon is'
      : 'we could not find the Kosmos icon just now, so there is nothing to show');
  }
  // The sibling revealFolder's bounds, for the sibling's reason: these run
  // synchronously on the server's event loop, so a hung `open` with no
  // timeout blocks every viewer of the board.
  const run = appRevealRunner
    || ((cmd, args) => execFileSync(cmd, args, { timeout: 5000, stdio: 'ignore' }));
  try {
    run('/usr/bin/open', ['-R', found]);
  } catch (err) {
    // ⚠️ A programming error must not wear the failure's clothes -- the
    // rethrow revealFolder documents (a swallowed ReferenceError once blamed
    // Finder for a missing import, forever, invisibly, while runner-injected
    // tests replaced the exact broken line).
    if (err instanceof ReferenceError || err instanceof TypeError) throw err;
    throw new Error('we found the icon but could not open a Finder window for it');
  }
  return { ok: true };
}

/**
 * @returns {{checks: Array, attention: number, unknown: number,
 *            appLocation: {key: string, state: string, title: string, detail: string}}}
 */

/* ---- the Open-sleep-settings capability ---------------------------------

   ⚠️ RELIABILITY-OR-NO-BUTTON is the contract (Josh's rule for this row): a
   button that lands a person on the wrong System Settings pane is worse than
   no button, so the capability is claimed ONLY when the pane provably exists
   on THIS machine. macOS panes are ExtensionKit appexes on disk, so presence
   is checkable, and the pane id is read from the appex's own Info.plist
   rather than guessed from a version table:

     macOS 26.5.2 (measured on this machine, 2026-08-16): the power pane is
     PowerPreferences.appex carrying com.apple.Battery-Settings.extension,
     desktop and laptop alike. Opening x-apple.systempreferences:<that id>
     was verified by PROCESS, with a negative control: a bogus pane id opens
     Settings without launching the pane appex; the real id launches
     PowerPreferences with the id in its launch arguments.

     Older macOS (the 13.5 floor through the pre-merge layouts) shipped
     com.apple.Energy-Saver-Settings.extension on desktops. Not verifiable on
     this machine; it is in the accepted set, and a machine with NEITHER
     extension on disk simply gets no button, which is the safe failure the
     contract asks for.

   The scan is cached for the process lifetime: the OS does not change under
   a running board, and the alternative is two `defaults` subprocesses per
   /api/machine call. */
const SLEEP_PANE_IDS = [
  'com.apple.Battery-Settings.extension',
  'com.apple.Energy-Saver-Settings.extension',
];
const EXTENSIONS_DIR = '/System/Library/ExtensionKit/Extensions';
let SLEEP_PANE_CACHE;   // undefined = not probed; null = probed, none found

/**
 * ⚠️ THE CACHE BELONGS TO THE REAL WORLD ONLY. A supplied runner or lister
 * (tests) bypasses it in both directions -- neither reading a cached answer
 * some other runner produced nor writing its own answer into the cache --
 * because caching the FIRST caller's injected world silently decided
 * `settings` for every later caller with a different one, and made test
 * order load-bearing.
 */
function sleepPaneUrl(runner, lister) {
  const injected = Boolean(runner || lister);
  if (!injected && SLEEP_PANE_CACHE !== undefined) return SLEEP_PANE_CACHE;
  const r = runner || run;
  const list = lister || ((dir) => fs.readdirSync(dir));
  const remember = (v) => { if (!injected) SLEEP_PANE_CACHE = v; return v; };
  let names;
  try {
    names = list(EXTENSIONS_DIR)
      /* Match on STEMS, not whole words: a macOS that ships the pane appex as
         `Batteries.appex`, `EnergySaver.appex` or `PowerManagement.appex`
         would slip past `/battery|energy|power/` (none of those contains the
         whole word). The closed id set below is what actually decides
         correctness, so a wider net here only feeds it more candidates -- it
         cannot make us claim a wrong pane. */
      .filter((n) => n.endsWith('.appex') && /power|energ|batter/i.test(n));
  } catch {
    return remember(null);
  }
  for (const n of names) {
    const res = r('/usr/bin/defaults', ['read', path.join(EXTENSIONS_DIR, n, 'Contents', 'Info'), 'CFBundleIdentifier']);
    if (!res.ok) continue;
    const id = String(res.stdout || '').trim();
    if (SLEEP_PANE_IDS.includes(id)) {
      return remember('x-apple.systempreferences:' + id);
    }
  }
  return remember(null);
}

/** Open the pane. The URL is ALWAYS derived here, never taken from a caller:
    the route that fronts this must not become a way for a page to `open`
    arbitrary URLs on the machine. */
function openSleepSettings(runner, lister) {
  /* win32-board-copy (W-11): Windows' sleep page is a fixed ms-settings page, opened by
     the one Explorer launcher from a closed list, so a page still cannot name a URI. */
  if (platformOf() === 'win32') {
    const opened = win32explorer.openSettingsPage('sleep');
    if (!opened.ok) {
      return { ok: false, because: 'we could not open the sleep settings. Open ' + WINDOWS_POWER_SETTINGS + ' and set the plugged-in sleep time to Never' };
    }
    /* The page opens BEHIND Kosmos (a background process cannot raise a window past
       Windows' foreground lock), so bring it forward the way the Mac's `open` does for
       free. Best effort: never waited on, and its result cannot un-open the page, so a
       helper that fails just leaves the window behind, the state before this. */
    win32explorer.foregroundSettings();
    return { ok: true };
  }
  const url = sleepPaneUrl(runner, lister);
  /* When we cannot pinpoint the pane, the honest answer is not a dead button:
     it is telling the person exactly where to do it themselves, so the step is
     still completable on a macOS whose pane we do not recognise. The leading
     phrase is kept ("could not find the sleep settings screen") because a test
     pins it. */
  if (!url) return { ok: false, because: 'we could not find the sleep settings screen on this computer automatically. Open System Settings, choose Battery (or Energy Saver on older Macs), and turn off automatic sleep' };
  const r = runner || run;
  const res = r('/usr/bin/open', [url]);
  return res.ok
    ? { ok: true }
    : { ok: false, because: 'System Settings did not open' };
}

/* Test hook: the cache makes the probe once-per-process, which is right in
   production and wrong in a test that wants to exercise both worlds. */
function resetSleepPaneCache() { SLEEP_PANE_CACHE = undefined; }

/* ── the Accessibility pane (kosmos#1344) ────────────────────────────────────
   Josh, 2026-08-28 from the fresh-machine install: "I'd love to see a message
   to say 'Turning accessibility on so that Kosmos agents can work on this
   computer' and have a button to open that setting so that they can okay it as
   well."

   🛑 PROBED, NOT HARDCODED, for the same reason the sleep pane is: the pane's
   bundle identifier moved between macOS versions, and a stale one opens System
   Settings to nowhere. A button that appears to work is the exact failure this
   product is written against, and the design pack says it in its own words
   about "Keep in Dock": the instruction would look correct on the page and fail
   in front of the person.

   ⚠️ WHAT THIS DOES NOT DO: it does not report whether accessibility is GRANTED.
   Nothing in this engine can read that (it is a TCC fact, reachable from the
   native app and not from node), so no caller may render a tick, a "you have
   already done this", or hide the button once granted. A screen claiming a
   permission state nobody checked is the defect this codebase is built against.
   The button offers a door; it never claims what is behind it. */
const A11Y_PANE_IDS = [
  'com.apple.settings.PrivacySecurity.extension',
  'com.apple.preference.security',
];
let A11Y_PANE_CACHE;   // undefined = not probed; null = probed, none found

/* The cache rule is `sleepPaneUrl`'s, deliberately copied rather than shared:
   an injected runner or lister bypasses it in BOTH directions, so a test's
   world is never cached for the next caller and test order stays irrelevant. */
function a11yPaneUrl(runner, lister) {
  const injected = Boolean(runner || lister);
  if (!injected && A11Y_PANE_CACHE !== undefined) return A11Y_PANE_CACHE;
  const r = runner || run;
  const list = lister || ((dir) => fs.readdirSync(dir));
  const remember = (v) => { if (!injected) A11Y_PANE_CACHE = v; return v; };
  let names;
  try {
    names = list(EXTENSIONS_DIR)
      .filter((n) => n.endsWith('.appex') && /privacy|security/i.test(n));
  } catch {
    return remember(null);
  }
  for (const n of names) {
    const res = r('/usr/bin/defaults', ['read', path.join(EXTENSIONS_DIR, n, 'Contents', 'Info'), 'CFBundleIdentifier']);
    if (!res.ok) continue;
    const id = String(res.stdout || '').trim();
    if (A11Y_PANE_IDS.includes(id)) {
      /* The anchor selects Accessibility inside Privacy & Security. */
      return remember('x-apple.systempreferences:' + id + '?Privacy_Accessibility');
    }
  }
  return remember(null);
}

/** Open the pane. The URL is ALWAYS derived here, never taken from a caller:
    the route that fronts this must not become a way for a page to `open`
    arbitrary URLs on the machine. */
function openAccessibilitySettings(runner, lister) {
  const url = a11yPaneUrl(runner, lister);
  if (!url) return { ok: false, because: 'we could not find the accessibility screen on this computer' };
  const r = runner || run;
  const res = r('/usr/bin/open', [url]);
  return res.ok
    ? { ok: true }
    : { ok: false, because: 'System Settings did not open' };
}

/* Test hook, same reason as its sibling's. */
function resetA11yPaneCache() { A11Y_PANE_CACHE = undefined; }

/* ── the Files & Folders pane (install-flow-9screen: Screen 2 "Allow Access") ──
   The S2 Access screen's gold "Allow Access" button opens System Settings to the
   Files & Folders privacy pane, the same door-not-claim contract as the
   Accessibility button above: it OFFERS the setting; it never reads or claims
   whether access was granted (that is a TCC fact only the native app can read,
   #1344). The pane lives in the SAME Privacy & Security bundle the Accessibility
   pane does, so this reuses that probe (bundle id moved between macOS versions;
   a hardcoded one opens Settings to nowhere) and only swaps the anchor. */
function fileAccessPaneUrl(runner, lister) {
  const a11y = a11yPaneUrl(runner, lister);
  if (!a11y) return null;
  /* Same bundle, the Files & Folders anchor instead of Accessibility. */
  return a11y.replace('?Privacy_Accessibility', '?Privacy_FilesAndFolders');
}

/** Open the Files & Folders pane. The URL is ALWAYS derived here, never taken
    from a caller, for the same reason its sibling states: the route that fronts
    this must not become a way for a page to `open` arbitrary URLs. */
function openFileAccessSettings(runner, lister) {
  const url = fileAccessPaneUrl(runner, lister);
  if (!url) return { ok: false, because: 'we could not find the file-access screen on this computer' };
  const r = runner || run;
  const res = r('/usr/bin/open', [url]);
  return res.ok
    ? { ok: true }
    : { ok: false, because: 'System Settings did not open' };
}

/* ── the label-truth check (#224's trap, found live 2026-08-23) ──────────
   launchd has no sandbox: a harness (or anything) can register a plist from
   a temp directory over a real Kosmos label, and every liveness probe stays
   green while nothing will survive a crash. The predicate that can always
   go red, per Splinter's framing: not "does the job exist" (true forever
   once installed) but "does any registered Kosmos label point at a file
   OTHER than the one in the real LaunchAgents folder". Reads only; fails
   soft to unknown, never to a false alarm. */
function labelTruthCheck(runner) {
  /* The product's own launch-dir seam, the same one the installer honours
     (#332's law: a test must not be green or red by what the operator's machine
     happens to hold). Shared with boardAutostartCheck via launchAgentsDir(). */
  const launchDir = launchAgentsDir();
  create.refuseRealLaunchReadUnderTest(launchDir);   // kosmos#10167
  let labels = [];
  try {
    labels = fs.readdirSync(launchDir)
      .filter((f) => /^com\.kosmos\..*\.plist$/.test(f) || f === 'com.kosmos.board.plist')
      .map((f) => f.replace(/\.plist$/, ''));
  } catch {
    return { key: 'labels', state: STATE.UNKNOWN,
      title: 'We could not check the background jobs',
      detail: 'We could not read the folder this computer keeps them in. That tells us about the folder, not the jobs.' };
  }
  if (!labels.length) {
    return { key: 'labels', state: STATE.OK,
      title: 'Background jobs are as installed',
      detail: 'No Kosmos background jobs are registered on this computer yet.' };
  }
  const uid = typeof process.getuid === 'function' ? process.getuid() : null;
  if (uid === null) {
    return { key: 'labels', state: STATE.UNKNOWN,
      title: 'We could not check the background jobs',
      detail: 'We could not tell which user this computer is running Kosmos as.' };
  }
  const impostors = [];
  for (const label of labels) {
    const out = runner('/bin/launchctl', ['print', `gui/${uid}/${label}`]);
    if (!out.ok || typeof out.stdout !== 'string') continue; // unregistered is not a hijack
    const m = out.stdout.match(/^\s*path = (.+)$/m);
    if (!m) continue;
    const registered = m[1].trim();
    const real = path.join(launchDir, `${label}.plist`);
    if (registered !== real) impostors.push({ label, registered });
  }
  if (!impostors.length) {
    return { key: 'labels', state: STATE.OK,
      title: 'Background jobs are as installed',
      detail: 'Every Kosmos background job on this computer points at its own real file.' };
  }
  const one = impostors[0];
  return { key: 'labels', state: STATE.ATTENTION,
    title: (impostors.length === 1 ? 'A background job' : impostors.length + ' background jobs')
      + ' got replaced by something else',
    detail: `${one.label} is registered from ${one.registered} instead of its file in Library/LaunchAgents. `
      + 'Whatever registered it will not survive a restart, and the real one is not running. '
      + 'Restarting this computer puts the real one back; if this keeps happening, tell us.' };
}

/* #2397: does the board's OWN login job exist, and will it come back after a
   restart? Josh 2026-09-07: "make sure we remember that we do that so it
   doesn't later on get accidentally deleted and screw white-collar workers who
   are wondering why it didn't start up."

   THIS IS THE ARM labelTruthCheck DELIBERATELY OMITS. That row asks "does any
   registered label point at the WRONG file" (an impostor) and returns OK when a
   job is simply GONE -- the exact `a-guard-that-only-checks-too-many-cannot-see-
   zero` failure class this card is about. This row asks the zero question: is
   com.kosmos.board's login job present, and is it enabled.

   THE FORK IS REAL AND MUST NOT COLLAPSE (Josh 2026-09-07, folding #2395):
     - plist FILE missing (accidental deletion) -> a fault we name plainly.
     - plist present but the login item TURNED OFF (a standing `disable`
       override -- exactly what the System Settings > Login Items toggle writes)
       -> the user's own choice. Surfaced plainly, NEVER fought: force-re-enabling
       every launch is user-hostile and can get Kosmos flagged by Background Task
       Management. Two states, two rows.

   WHY PRESENCE (not "loaded right now") IS THE SIGNAL. The board plist carries
   RunAtLoad, so macOS loads it at the next login from the file's mere presence,
   UNLESS a standing `disable` override says otherwise. So "present + not
   disabled" already answers "will it come back": yes. A board that is present
   but not currently loaded (started by hand this session, or run from source
   with a plist beside it) still RunAtLoads next login and must not alarm -- which
   is why the only runtime probe here is `print-disabled`, not `print`.

   DETECTION ONLY, BY DESIGN. Re-creating a deleted plist is safe in the abstract
   (Josh's comment #1), but at the file layer a deleted file and a user-disabled
   job are two different faults with two different right answers, and this check
   never mutates launchd (the same conservatism boardrestart.js is built on). A
   heal/notify arm is a deliberate follow-up, tracked on #2397.

   #570: WINDOWS HAS THE SAME QUESTION AND HAD NO ROW. This check returned null
   off-darwin and check() filters falsy rows out, so a Windows Settings screen
   never raised the subject at all -- while the answer was NO for every Windows
   board ever run (nothing registered the board to start at logon; see
   engine/win32board.js). That silence is the defect BLOCKER 4 names: the board
   not coming back was bad, and nothing saying so is what made it a blocker.
   The win32 arm below asks the same three-way question (missing / switched off /
   in place) against the Scheduled Task rather than a plist, and keeps the same
   never-fight-the-user posture: a task the person turned off is REPORTED, not
   re-enabled.

   Returns null on any other platform (no login-job concept we can read);
   check() filters it.
   @returns {{key,state,title,detail}|null} */
function boardAutostartCheck(runner, opts) {
  const platform = opts && opts.platform || process.platform;
  if (platform === 'win32') return win32BoardAutostartCheck(opts);
  if (platformOf(opts) === 'linux') {   // as check() and sleepGate read the platform
    // A runner handed straight to this function is the caller's, as on the Mac and Windows arms.
    const lo = runner && runner !== run ? Object.assign({}, opts, { runner }) : opts;
    return linuxBoardAutostartCheck(linuxCached('board', lo, () => readLinuxBoardAutostart(!runner || runner === run ? linuxRun : runner, lo)));
  }   // kosmos#8384 (opts.runner says whether a runner was given)
  if (platform !== 'darwin') return null;

  /* A consistency mirror of restartCheck/labelTruthCheck's uid guard. On the
     darwin path this early-returns above, process.getuid is always a function,
     so this branch is not reachable here today -- kept (not dropped) so the
     three launchd-reading checks read identically, and so it stays correct if
     the platform gate above is ever relaxed. */
  const uid = typeof process.getuid === 'function' ? process.getuid() : null;
  if (uid === null) {
    return { key: 'autostart', state: STATE.UNKNOWN,
      title: 'We could not check whether Kosmos starts at login',
      detail: 'Not the same as it being wrong. We could not tell which user this computer runs Kosmos as.' };
  }

  /* The product's launch-dir seam (#332), shared with labelTruthCheck via
     launchAgentsDir(): a sandboxed suite sets AGENT_WORKFORCE_LAUNCH so this
     reads ITS dir, never the operator's real LaunchAgents. */
  const launchDir = launchAgentsDir();
  /* ⚠️ statSync + an ENOENT split, NOT fs.existsSync. existsSync NEVER throws, so
     it collapses "the LaunchAgents dir is unreadable" (EACCES, or a stat error
     that is not "not found") into "the file is not there" -- turning a
     could-not-look into a checked negative that would render ATTENTION "Kosmos
     will not start". So a NON-ENOENT error fails SOFT to unknown here, the same
     could-not-look discipline installedCheck (ENOENT-vs-EACCES) and
     labelTruthCheck (unreadable dir -> unknown/OK) already keep.
     A genuine ENOENT is a real absence and is treated as "no login job" (below),
     which is deliberately NOT what labelTruthCheck does with a missing
     LaunchAgents dir (it reports unknown): for "will the board autostart", a
     missing plist -- whether the file or its whole dir is gone -- is the honest
     answer that it will not, so this check reports it rather than declining to. */
  let present;
  create.refuseRealLaunchReadUnderTest(launchDir);   // kosmos#10167
  try {
    fs.statSync(path.join(launchDir, `${BOARD_LABEL}.plist`));
    present = true;
  } catch (e) {
    if (e && e.code === 'ENOENT') {
      present = false; // genuinely absent (the file, or a parent dir, does not exist)
    } else {
      return { key: 'autostart', state: STATE.UNKNOWN,
        title: 'We could not check whether Kosmos starts at login',
        detail: 'Not the same as it being wrong. We could not read the folder this computer keeps login jobs in.' };
    }
  }

  if (!present) {
    /* A from-source checkout legitimately has no login job and must not alarm
       (matching labelTruthCheck's fresh-machine OK). update.installedRoot() is
       the codebase's own from-source detector; opts.installedRoot overrides it
       for tests without mutating update's global seam. */
    const installed = (opts && 'installedRoot' in opts) ? opts.installedRoot : update.installedRoot();
    if (!installed) {
      return { key: 'autostart', state: STATE.OK,
        title: 'Kosmos is running from source',
        detail: 'There is no login job to check: a from-source checkout is started by hand, not by macOS at login.' };
    }
    return { key: 'autostart', state: STATE.ATTENTION,
      title: 'Kosmos will not start itself when you log in',
      detail: 'The login job that brings Kosmos back after a restart is missing, so your agents will not '
        + 'come back on their own until it is restored. Reinstalling Kosmos puts it back.' };
  }

  /* File present. The only thing that stops RunAtLoad from bringing it back is a
     standing `disable` override, whose `launchctl print-disabled` line reads
     `"com.kosmos.board" => disabled` (the format launchctl prints on current
     macOS; a label with no override does not appear and defaults to enabled). A
     read failure here is not a disable -- fall through to OK, since
     the file's presence is the reboot-bearing fact and we simply could not read
     the toggle.
     ⚠️ MATCH BOTH TOKENS. Current macOS prints `=> disabled`/`=> enabled`, but
     older `print-disabled` emitted `=> true`/`=> false` (true == disabled). If a
     supported-floor macOS uses the older token, matching only `disabled` would
     let a genuinely disabled board fall through to OK -- a false reassurance in
     exactly the cannot-see-zero direction this check exists to fight. `true`
     never means enabled in print-disabled (the value IS the disabled boolean),
     so matching both is safe; the trailing boundary keeps `disabledx`/`truex`
     from matching. The closing quote after the label still blocks a suffixed
     `com.kosmos.board.<hash>` from matching the bare label. */
  const dis = runner('/bin/launchctl', ['print-disabled', `gui/${uid}`]);
  const disabledRe = new RegExp('"' + BOARD_LABEL.replace(/\./g, '\\.') + '"\\s*=>\\s*(?:disabled|true)\\b');
  if (dis && dis.ok && typeof dis.stdout === 'string' && disabledRe.test(dis.stdout)) {
    return { key: 'autostart', state: STATE.ATTENTION,
      title: 'Kosmos is set up to start at login, but it is turned off',
      detail: 'Its login job is on this computer but switched off right now, so Kosmos will not start on its '
        + 'own after a restart. You can turn it back on in System Settings, under General then Login Items.' };
  }
  return { key: 'autostart', state: STATE.OK,
    title: 'Kosmos starts itself when you log in',
    detail: 'Its login job is in place, so Kosmos and your agents come back on their own after this computer restarts.' };
}

/**
 * #570: the same row on Windows, read from the board's Scheduled Task.
 *
 * 🔑 THE FACTS COME FROM engine/win32board.describe(), INJECTABLE AS
 * `opts.boardTask`, so this never shells a real `schtasks` in a suite and a Mac
 * can assert the win32 arm -- the seam discipline `win32job.setRunner` set for
 * this branch. Lazily required so a Mac does not load the Windows module to
 * render a Mac row.
 *
 * ⚠️ EVERY DETAIL LINE NAMES THE TASK AND HOW TO REMOVE IT. Rule 3 of this
 * branch: anything durable that Kosmos registers must be findable and removable,
 * and a Settings row is where a person will actually look for it.
 */
function win32BoardAutostartCheck(opts) {
  let d;
  try {
    /* `'boardTask' in opts`, not a truthiness test -- machine.js's own idiom (see
       boardAutostartCheck's `'installedRoot' in opts`). A test injecting an
       explicit null means "we could not read the scheduler"; a truthiness test
       would send that case off to shell a REAL schtasks, which is exactly what
       this seam exists to prevent. Caught by the unknown-row assertion. */
    d = (opts && 'boardTask' in opts)
      ? opts.boardTask
      : require('./win32board').describe({ platform: 'win32' });
  } catch (e) {
    d = null;
  }
  /* win32-board-copy (W-22, W-23): Windows says "sign in", and the removal command is
     for an administrator, not the sentence a person reads. It travels as the row's own
     `admin` field, which Settings shows under "For IT admins", so the task stays
     findable and removable from the screen that mentions it. */
  if (!d) {
    return { key: 'autostart', state: STATE.UNKNOWN,
      title: 'We could not check whether Kosmos starts when you sign in',
      detail: 'Not the same as it being wrong. We could not read this computer\'s scheduled tasks.' };
  }
  /* A from-source checkout legitimately has no logon task and must not alarm --
     the same exemption the darwin arm gives a from-source board. */
  if (!d.bundle) {
    return { key: 'autostart', state: STATE.OK,
      title: 'Kosmos is running from source',
      detail: 'There is no startup job to check: a from-source checkout is started by hand, not by Windows when you sign in.' };
  }
  if (!d.registered) {
    return { key: 'autostart', state: STATE.ATTENTION,
      title: 'Kosmos will not start itself when you sign in',
      detail: `The scheduled task that brings Kosmos back after a restart (${d.task}) is not there, so your board will not `
        + 'come back on its own -- your agents will, and you will have nowhere to watch them. Starting Kosmos once puts it back.' };
  }
  /* win32-installer-native (W-21a): `startAtSignIn` is the switch Settings draws on this row,
     and it rides only on the two rows where the task is registered and its state was READ
     (describe() is null when it could not be). A missing task, a source checkout, and the
     could-not-check row carry no switch, so unknown is never drawn as on or off. */
  /* Round 1, finding 12: a task switched off is a CHOICE (the switch below, or Task Scheduler), so
     it is a plain row that says what will happen, not a warning that something is wrong. A task
     that is missing is still ATTENTION above. */
  if (!d.enabled) {
    return { key: 'autostart', state: STATE.OK,
      title: 'Kosmos does not start when you sign in',
      detail: `Its startup job (${d.task}) is switched off, so Kosmos will not start on its own after a `
        + 'restart. You can turn it back on with the switch below.',
      startAtSignIn: false };
  }
  return { key: 'autostart', state: STATE.OK,
    title: 'Kosmos starts itself when you sign in',
    detail: 'Kosmos starts when you sign in to Windows, and your agents come back on their own after a restart.',
    admin: `To remove its startup job (${d.task}): ${d.removeHint}`,
    startAtSignIn: true };
}

/* ===========================================================================
   kosmos#8384: the same row on Linux, read from the board's systemd user unit and linger
   =========================================================================== */

/**
 * What a Linux board needs to come back by itself: its unit file (linuxboard.boardUnitPath), the unit switched on
 * (`systemctl --user show -p UnitFileState`), and linger (without it, user units stop at logout and do not start at
 * boot; linuxjob.enableLinger says the same). Every read is a look: `show`, logind's own linger record, then
 * `loginctl show-user -p Linger`. Never `enable-linger` or `enable`, because a Settings read must change nothing.
 *
 * Returns { unitFile, unitState, linger, installed }: unitFile true / false / null (could not look), unitState the
 * UnitFileState word or null (systemd did not answer), linger true / false / undefined (could not tell).
 * Seams: opts.linuxBoard replaces the whole reading; opts.lingerOn replaces the linger read.
 */
function readLinuxBoardAutostart(runnerIn, opts) {
  const o = opts || {};
  const runner = linuxBudgeted(runnerIn || linuxRun, o);
  if ('linuxBoard' in o) return o.linuxBoard;
  const lb = require('./linuxboard');
  /* Unlike readLinuxSleep, a passed runner is not enough here: the unit file is read from disk, not through the runner,
     so a test names a folder of its own.
     A test never reads the host's own unit folder (a Linux runner's would decide the row), as linuxjob.lingerFileOn:
     it passes opts.linuxBoard, or names a folder of its own (AGENT_WORKFORCE_SYSTEMD_DIR, or a sandbox's
     AGENT_WORKFORCE_LAUNCH, which linuxjob.defaultSystemdDir reads first). */
  const inTest = require('./live-execution').inTestRun();
  if (inTest && !process.env.AGENT_WORKFORCE_SYSTEMD_DIR && !process.env.AGENT_WORKFORCE_LAUNCH) {
    return { unitFile: null, unitState: null, linger: undefined, installed: null, testNoHost: true };
  }
  /* Whether systemd runs this computer at all (a container, WSL without systemd): sd_booted's own test.
     Seam: opts.systemdRunning. */
  const systemdRunning = ('systemdRunning' in o) ? o.systemdRunning
    : (inTest ? null   // a test never reads the host's
      : (() => { try { return fs.statSync('/run/systemd/system').isDirectory(); } catch { return false; } })());
  let unitFile = null;
  try { fs.statSync(lb.boardUnitPath()); unitFile = true; }
  catch (e) { unitFile = e && e.code === 'ENOENT' ? false : null; }   // only a proven absence is "missing"
  /* `mask --force` swaps Kosmos's own file for a link to /dev/null: the service is gone, not just switched off, and an
     unmask cannot bring it back. */
  let maskedFile = false;
  try { maskedFile = fs.lstatSync(lb.boardUnitPath()).isSymbolicLink() && fs.readlinkSync(lb.boardUnitPath()) === '/dev/null'; } catch { /* as read above */ }
  let unitState = null, skipped = false, held = null;
  /* A test that gave no runner never runs the host's systemctl or loginctl, even with a unit folder of its own:
     check() hands this the real run() then. */
  const noRun = inTest && !o.runner;
  /* A sandboxed board's unit sits where systemd never reads it, and systemctl would name the person's REAL board unit
     (linuxboard.runner's refusal, #4918 review 22). So a sandbox asks systemd nothing. */
  const sandboxed = lb.sandboxedWithoutSystemd();
  if (sandboxed) return { unitFile, unitState: null, linger: undefined, sandboxed: true };
  if (unitFile && systemdRunning !== false && !noRun) {
    if (!inTest) { try { require('./linuxjob').ensureRuntimeDir(); } catch { /* as before */ } }
    // One ask: the switch, and whether systemd is the one running this board now (held) or not (loose, as setup.sh
    // leaves it when linger could not be turned on).
    const r = runner('systemctl', ['--user', 'show', '-p', 'UnitFileState', '-p', 'MainPID', '-p', 'ActiveState', lb.boardUnitName()]);
    const pidM = r && r.ok ? String(r.stdout || '').match(/^MainPID=(\d+)\s*$/m) : null;
    // MainPID is this node's pid because board-run ends in exec node (as linuxboard.canRestart relies on too).
    if (pidM) held = Number(pidM[1]) === (('pid' in o) ? o.pid : process.pid);
    // The unit running, but not as this process: not known which (setup.sh would call it held), so no loose words.
    if (held === false && r && /^ActiveState=active\s*$/m.test(String(r.stdout || ''))) held = null;
    const m = r && r.ok ? String(r.stdout || '').match(/^UnitFileState=(\S*)\s*$/m) : null;
    // An empty state is systemd answering that it does not know the unit, not a failed ask.
    unitState = m ? m[1] : null;
    if (r && /^skipped/.test(String(r.because || ''))) skipped = true;
  }
  let linger;
  if ('lingerOn' in o) linger = o.lingerOn;
  // Only the switched-on arm uses linger, so it is asked only then.
  /* Linger is asked when the unit is switched on, and when systemd did not answer at all: with no user manager running
     and the file in place, linger off is the likely reason, and it is the answer the person can act on. */
  else if ((unitState !== 'enabled' && !(unitFile && unitState === null)) || noRun || systemdRunning === false) linger = undefined;
  else {
    // linuxjob.lingerFileOn guards the test process only; a child a test spawned must not read the host's either.
    try { linger = inTest ? undefined : require('./linuxjob').lingerFileOn(); } catch { linger = undefined; }
    if (linger === undefined) {
      const u = (() => { try { return os.userInfo().username; } catch { return ''; } })();
      const r = u ? runner('loginctl', ['show-user', u, '-p', 'Linger']) : null;
      if (r && /^skipped/.test(String(r.because || ''))) skipped = true;
      const m = r && r.ok ? String(r.stdout || '').match(/^Linger=(yes|no)\s*$/m) : null;
      linger = m ? m[1] === 'yes' : undefined;
    }
  }
  const installed = ('installedRoot' in o) ? o.installedRoot : update.installedRoot();
  const user = ('user' in o) ? o.user : (() => { try { return os.userInfo().username; } catch { return ''; } })();
  const out = { unitFile, unitState, linger, installed, user, systemdRunning, unitName: lb.boardUnitName(), maskedFile };
  if (held !== null) out.held = held;
  if (skipped) out.skipped = true;
  return out;
}

/* The command that turns linger on, for the row's admin field (Settings shows it under "For IT admins"). */
const LINUX_LINGER_COMMAND = 'loginctl enable-linger';
/* The linger command for this account, the name single-quoted so any name (pat@corp.example.com, CORP\\pat) is kept
   and the pasted line can never run anything else. */
function lingerAdmin(user) {
  return LINUX_LINGER_COMMAND + (user ? " '" + String(user).replace(/'/g, "'\\''") + "'" : '');
}
/* The one "stops when you log out" row; the two arms differ only in what was read before it. */
function linuxLingerOffRow(r, lead) {
  return { key: 'autostart', state: STATE.ATTENTION,
    title: 'Kosmos stops when you log out',
    detail: lead + ' You can let it keep running with the command under For IT admins; if it asks for a password you '
      + 'do not have, an administrator runs it.',
    admin: lingerAdmin(r.user) };
}

/** kosmos#8384: the Linux "does Kosmos come back by itself" row, from readLinuxBoardAutostart's reading. */
function linuxBoardAutostartCheck(reading) {
  const r = reading || {};
  const unknown = (why) => ({ key: 'autostart', state: STATE.UNKNOWN,
    title: 'We could not check whether Kosmos starts by itself',
    detail: 'Not the same as it being wrong. ' + why });
  /* A sandbox is a test or development copy that never asks systemd, so it has no row: #8375 keeps a row that can never
     read out of the could-not-check count. */
  if (r.sandboxed || r.testNoHost) return null;   // a test that read nothing of the host gets no row, not a false sentence
  // No systemd here (a container, WSL without it), whether or not a unit file was written: nothing starts it.
  if (r.systemdRunning === false && !r.installed) {
    return { key: 'autostart', state: STATE.OK,
      title: 'Kosmos is running from source',
      detail: 'There is no startup service to check: a from-source checkout is started by hand, not by this computer when it starts.' };
  }
  if (r.systemdRunning === false && r.installed) {
    return { key: 'autostart', state: STATE.ATTENTION,
      // "may not": a container's own restart rule, which this cannot see, may start it.
      title: 'Kosmos may not start by itself here',
      // A container may have a restart rule of its own, which this cannot see.
      detail: 'This computer does not run systemd, which is how Kosmos starts itself on Linux, so after a restart '
        + 'Kosmos and your agents stay stopped unless something else starts them (a container\'s own restart rule, '
        + 'say) or someone runs kosmos start.' };
  }
  if (r.unitFile === null || r.unitFile === undefined) return unknown('We could not read the folder this computer keeps its startup services in.');
  if (r.unitFile === false) {
    // As the Mac and Windows arms: a from-source checkout has no startup service, and that is not a problem.
    if (!r.installed) {
      return { key: 'autostart', state: STATE.OK,
        title: 'Kosmos is running from source',
        detail: 'There is no startup service to check: a from-source checkout is started by hand, not by this computer when it starts.' };
    }
    return { key: 'autostart', state: STATE.ATTENTION,
      title: 'Kosmos will not start by itself',
      detail: 'The service that brings Kosmos back after a restart is missing, so your agents will not come back on '
        + 'their own until it is restored. Reinstalling Kosmos puts it back (Kosmos restarts for a moment).' };
  }
  /* The file proves the mask, whether or not systemd answers. A reinstall alone cannot fix it: it writes through the
     /dev/null link and enable still refuses. So: unmask (which removes only the link), then reinstall. */
  if (r.maskedFile) {
    return { key: 'autostart', state: STATE.ATTENTION,
      title: 'Kosmos will not start by itself',
      detail: 'Its startup service has been replaced by an empty one on this computer, so Kosmos and your agents will '
        + 'not come back on their own after a restart. Run the command under For IT admins from this account, then '
        + 'reinstall Kosmos (Kosmos restarts for a moment).',
      admin: 'systemctl --user unmask ' + (r.unitName || 'kosmos-board.service') };
  }
  if (r.unitState === '') return unknown('This computer\'s service manager does not know Kosmos\'s startup service, though its file is in place.');
  if (!r.unitState && r.linger === false) {
    // Only the file was read here, so the words claim no more: whether it is switched on was not read.
    /* Reached with no user manager running, which with linger off means nobody is logged in, while this board is
       plainly running (loose): so the words are about after a restart, as setup.sh's are. */
    return Object.assign(linuxLingerOffRow(r, 'Its startup file is on this computer, but with nobody logged in this computer '
      + 'runs no services for you, so after a restart Kosmos and your agents stay stopped until someone logs in. (Whether '
      + 'the service is switched on could not be read.)'), { title: 'Kosmos will not start by itself after a restart' });
  }
  if (!r.unitState && r.skipped) return unknown('This computer\'s services were slow to answer, so we did not ask about Kosmos\'s startup service; it is asked again on the next visit.');
  if (!r.unitState) return unknown('This computer\'s service manager did not answer when we asked about Kosmos\'s startup service.');
  if (r.unitState === 'masked' || r.unitState === 'masked-runtime') {
    /* The same way out as the masked file above: unmask, then reinstall. Unmasking can leave no unit file behind, so
       enable alone may fail; the reinstall writes it again. A runtime mask lives in /run and needs --runtime. */
    return { key: 'autostart', state: STATE.ATTENTION,
      title: 'Kosmos will not start by itself',
      detail: 'Its startup service is blocked on this computer (masked), so it cannot start, even by hand, until '
        + 'that is undone. Your agents will not come back on their own after a restart. Run the command under For IT '
        + 'admins from this account, then reinstall Kosmos (Kosmos restarts for a moment).',
      admin: 'systemctl --user unmask ' + (r.unitState === 'masked-runtime' ? '--runtime ' : '') + (r.unitName || 'kosmos-board.service') };
  }

  /* static, indirect, generated and the like cannot be switched on and are not what Kosmos writes: say we
     could not tell, rather than "switched off, reinstall". */
  /* enabled-runtime is a link in /run, gone at the next restart: switched on now, but not after a restart. */
  if (r.unitState === 'enabled-runtime') {
    return { key: 'autostart', state: STATE.ATTENTION,
      title: 'Kosmos will not start by itself after a restart',
      detail: 'Its startup service is switched on only until this computer next restarts, so after that Kosmos and your '
        + 'agents will not come back on their own. Reinstalling Kosmos switches it on for good (Kosmos restarts for a moment), or run the command under For IT admins from this account, not an administrator\'s.',
      admin: 'systemctl --user enable ' + (r.unitName || 'kosmos-board.service') };
  }
  if (!['enabled', 'disabled', 'linked', 'linked-runtime'].includes(r.unitState)) {
    return unknown('Its startup service is set up in a way Kosmos did not expect, so we cannot tell whether it starts by itself.');
  }
  if (r.unitState !== 'enabled') {
    return { key: 'autostart', state: STATE.ATTENTION,
      title: 'Kosmos will not start by itself',
      detail: 'Its startup service is on this computer but switched off, so Kosmos and your agents will not come '
        + 'back on their own after a restart. Reinstalling Kosmos switches it back on (Kosmos restarts for a moment), or run the command under For IT admins from this account, not an administrator\'s.',
      admin: 'systemctl --user enable ' + (r.unitName || 'kosmos-board.service') };
  }
  if (r.linger === true) {
    return { key: 'autostart', state: STATE.OK,
      title: 'Kosmos starts itself when this computer starts',
      detail: 'Its startup service is switched on and keeps running with nobody logged in, so Kosmos and your '
        + 'agents come back on their own after a restart.' };
  }
  if (r.linger === false && r.held === false) {
    // Loose, as setup.sh words it: running now and outliving a logout, but after a restart it starts only at login.
    // "usually": logind keeps user processes at logout by default (KillUserProcesses=no), as setup.sh assumes too.
    return Object.assign(linuxLingerOffRow(r, 'It is running now and usually keeps running when you log out, but after this '
      + 'computer restarts it starts only when you log in, and then stops when you log out, so your agents stop too. (If '
      + 'something else starts Kosmos here, such as a container\'s own restart rule, that decides instead.)'),
      { title: 'Kosmos will not start by itself after a restart' });
  }
  if (r.linger === false) {
    return linuxLingerOffRow(r, 'It starts when you log in, but with nobody logged in this computer stops it and does '
      + 'not start it after a restart, so your agents stop too.');
  }
  // Switched on, linger unreadable: say the half that was read.
  return { key: 'autostart', state: STATE.UNKNOWN,
    title: 'We could not check whether Kosmos keeps running when you log out',
    detail: 'Its startup service is switched on, so it starts when you log in. We could not tell whether this '
      + 'computer lets it run with nobody logged in, which is what brings it back after a restart.' };
}

/* #3182: the PER-AGENT layer of "will it come back after a restart?", one level
   down from boardAutostartCheck (#2397). The board plist brings the APP back;
   each agent is ALSO its own LaunchAgent (create.js plistFor writes
   com.kosmos.agent.<name>[+<world>].plist with RunAtLoad=true + KeepAlive), and
   that per-agent layer is what a user's agents actually rely on to come back
   (Josh #2958: after a restart the fleet must auto-launch). RunAtLoad=true is
   guaranteed at write time by plistFor and pinned by create.test.js, so the
   reboot-bearing failure still worth surfacing per agent is a standing
   `launchctl disable` override -- the present-but-disabled arm boardAutostartCheck
   has, applied to each agent.

   SCOPE, stated so the row is not read for more than it checks:
   - It sees a DISABLED board agent (its RunAtLoad will not fire at the next login).
   - It does NOT flag a fully DELETED agent plist. The board's roster is derived
     from the present plists (createdroster.js reads AGENTS_DIR), so a deleted
     plist is gone-from-roster, not a known label gone missing -- there is no
     per-agent equivalent of the single known `com.kosmos.board` label for this to
     miss, and no false-alarm-free signal for it here. Left out deliberately.
   - It never reads plist CONTENT for RunAtLoad: plistFor always writes it true and
     create.test.js reds if that regresses, so re-reading it here would be a
     second, weaker copy of a fact already guarded.

   The disabled set comes from create.disabledJobsResult(), which OWNS the
   world-scoping (nameInThisWorld), the both-tokens `=> disabled|true` match
   boardAutostartCheck documents, and the fail-soft -- reused here rather than
   regrown. Removed agents are excluded (they are not expected to come back),
   keyed by create.cleanName the way remove.js keys its own record. Both reads are
   injectable via opts (opts.disabled / opts.removed) for tests, the same seam
   style as boardAutostartCheck's opts.installedRoot.

   #4479 (an external tester, 2026-09-28: "11 agents ... alexis, eric, larry, and 8 more", none of them his agents'
   names): launchd's disabled-overrides list KEEPS an entry after its plist is gone, so an agent deleted any way
   but Kosmos's remove (an older version, a wiped folder) was reported as "turned off" forever, and the names were
   the raw job names, which a renamed agent keeps. So a disabled job counts only when its agent's plist is still
   there, and it is named by the name the person sees (create.spokenName). A stale override is left out and NOT
   cleaned: this is a read, and a disabled override on a label with no plist is harmless to leave. This path reads
   the disk per disabled agent (its plist, its profile and perhaps its instructions); the OK path still does not.
   opts.live(name) and opts.shownName(name) are the seams. */
function agentAutostartCheck(runner, opts) {
  const o = opts || {};
  const platform = o.platform || process.platform;
  /* Per-agent LaunchAgents are a macOS construct; a win32 per-agent arm (the
     agents' Scheduled Tasks) is a clean follow-up, so this omits the row on other
     platforms rather than guessing -- check() filters the null out. */
  if (platform !== 'darwin') return null;

  // The injected runner reaches create.disabledJobsResult so the launchctl read
  // goes through the same seam boardAutostartCheck uses; opts.disabled short-
  // circuits it for a pure aggregation test.
  const disRes = ('disabled' in o) ? o.disabled : create.disabledJobsResult(runner, platform);   // #5445: the platform this check was asked about
  if (!disRes || disRes.ok === false) {
    return { key: 'agentautostart', state: STATE.UNKNOWN,
      title: 'We could not check whether your agents start at login',
      detail: 'Not the same as them being wrong. We could not read which of this computer\'s login jobs are switched off.' };
  }
  const disabledNames = disRes.jobs instanceof Set ? [...disRes.jobs]
    : (Array.isArray(disRes.jobs) ? disRes.jobs.slice() : []);

  /* No disabled agents is the common case and needs no removed-list read, so return
     OK before touching remove.removedNames(). Two reasons this ordering matters: it
     keeps the OK path off the disk on every check() tick, and it keeps that path
     seam-clean -- the removed read, unlike the disabled read above, is not
     runner-injected, so reaching it on an empty-disabled test would touch the
     operator's real store.ROOT. Only a non-empty disabled set needs the removed list. */
  const okRow = { key: 'agentautostart', state: STATE.OK,
    title: 'Your agents start themselves when you log in',
    detail: 'None of your agents are switched off, so they come back on their own after this computer restarts.' };
  if (disabledNames.length === 0) return okRow;

  /* At least one agent is disabled. A disable on a REMOVED agent is not a problem --
     it is not expected to come back -- so exclude it, keyed by create.cleanName
     (remove.js's own key). An unreadable removed list falls through to "none
     removed": surfacing a disabled agent that later proves removed points the user
     at a real toggle, whereas hiding a disabled LIVE agent is the failure this check
     exists to prevent, so that is the safe direction. */
  let removedNames = [];
  try {
    const rem = ('removed' in o) ? o.removed : require('./remove').removedNames();
    if (rem && rem.ok && Array.isArray(rem.names)) removedNames = rem.names;
  } catch { /* unreadable -> treat none as removed (safe direction, above) */ }
  const removedSet = new Set(removedNames.map((n) => create.cleanName(n)));

  /* Only a plist that is NOT THERE (ENOENT, create.jobPresence 'no') makes a job a leftover: a check that could
     not look ('unknown': a denied or broken folder) counts the agent as live, the safe direction, as for the
     removed list above. The name is create.spokenName, the board's own (the profile's name, then the identity
     line in the agent's instructions), so this row and the board cannot name one agent two ways. */
  const live = typeof o.live === 'function' ? o.live
    : (n) => { try { return create.jobPresence(n, 'darwin') !== 'no'; } catch { return true; } };
  const shownName = typeof o.shownName === 'function' ? o.shownName
    : (n) => { try { return create.spokenName(n) || n; } catch { return n; } };
  const kept = disabledNames.filter((n) => !removedSet.has(create.cleanName(n)) && live(n));
  const shownAs = kept.map((n) => ({ job: n, shown: shownName(n) }));
  /* Two agents can share a display name (a copied agent keeps its own): each of those carries its job name too,
     so "Harbor, Harbor" is never shown for two different agents. */
  const seen = new Map();
  for (const x of shownAs) seen.set(x.shown, (seen.get(x.shown) || 0) + 1);
  const concerning = shownAs.map((x) => (seen.get(x.shown) > 1 && x.shown !== x.job ? x.shown + ' (' + x.job + ')' : x.shown));
  if (concerning.length === 0) return okRow;   // every disabled job is a removed agent's, or a leftover with no agent

  concerning.sort((a, b) => a.localeCompare(b));
  const shown = concerning.slice(0, 3);
  const list = shown.join(', ') + (concerning.length > shown.length
    ? ', and ' + (concerning.length - shown.length) + ' more' : '');
  const one = concerning.length === 1;
  return { key: 'agentautostart', state: STATE.ATTENTION,
    title: (one ? 'An agent is' : concerning.length + ' agents are') + ' set up to start at login, but turned off',
    detail: list + (one ? ' has its' : ' have their')
      + ' login job switched off right now, so '
      + (one ? 'it will not come back on its own' : 'they will not come back on their own')
      + ' after a restart. You can turn ' + (one ? 'it' : 'them')
      + ' back on in System Settings, under General then Login Items, where '
      + (one ? 'it may not be listed by this name.' : 'they may not be listed by these names.') };
}

function check(opts) {
  const runner = (opts && opts.runner) || run;
  const isWin = platformOf(opts) === 'win32';
  // kosmos#8375: launchd and pmset are macOS's; Linux has neither.
  const isMac = platformOf(opts) === 'darwin';

  let sleepRow;
  if (isWin) {
    /* win32-board-copy (W-17): powercfg, not pmset. The button is always offered:
       ms-settings:powersleep is a fixed page on every supported Windows, so there is
       no pane to probe for. */
    sleepRow = win32SleepCheck(readWin32Sleep(opts));
    sleepRow.settings = true;
  } else if (platformOf(opts) === 'linux') {
    /* kosmos#8384: Linux's own sleep settings (logind, and GNOME's while it runs). Still no row when none of them
       could be read: a row that can never read anything would stand in the "could not check" count forever
       (kosmos#8375, as agentAutostartCheck returns null off darwin). */
    sleepRow = linuxSleepCheck(linuxCached('sleep', opts, () => readLinuxSleep(opts)));   // the caller's own runner (or none), so a test with no seam never reads the host
  } else if (!isMac) {
    sleepRow = null;   // kosmos#8375: no pmset, and no reading of this platform's sleep
  } else {
    const pm = (opts && typeof opts.pmset === 'string')
      ? { ok: true, stdout: opts.pmset }
      : runner('/usr/bin/pmset', ['-g', 'custom']);

    sleepRow = pm.ok ? sleepCheck(pm.stdout) : {
        key: 'sleep',
        state: STATE.UNKNOWN,
        title: 'We could not read this computer\'s sleep settings',
        detail: 'That setting decides whether your agents keep working when you walk away. You '
          + 'can see it in System Settings, under Lock Screen on a desktop or Battery on a laptop.',
    };
    // The button's gate travels ON the row (reliability-or-no-button): true
    // only when the pane was found on disk by id, whatever the row's state.
    // An injected runner probes fresh every time (no cache in either
    // direction); only the real runner's answer is cached for the process.
    sleepRow.settings = sleepPaneUrl((opts && opts.runner) ? runner : undefined, opts && opts.lister) !== null;
  }

  const checks = [
    installedCheck(opts),
    sleepRow,
    /* kosmos#8374, #8375: both ask launchd, which only macOS has. Off elsewhere; null is filtered out below. */
    isMac ? restartCheck(runner) : null,
    isMac ? labelTruthCheck(runner) : null,
    // #2397: the board's own login job -- present + enabled? #570 gave it a win32
    // arm (the board's Scheduled Task); it still returns null on any OTHER
    // platform, so filter falsy rather than render an empty row.
    boardAutostartCheck(runner, opts),
    // #3182: the per-agent layer of the same question -- are any of this board's
    // agents disabled and so won't fire RunAtLoad at the next login? Returns null
    // off darwin, so filter falsy rather than render an empty row (as above).
    agentAutostartCheck(runner, opts),
  ].filter(Boolean);

  return {
    checks,
    // ⚠️ Counted separately, because the screen must never add them together.
    // "Two things need your attention" over one real problem and one thing we
    // could not read is a sentence that is false about half of what it counts.
    attention: checks.filter((c) => c.state === STATE.ATTENTION).length,
    unknown: checks.filter((c) => c.state === STATE.UNKNOWN).length,
    // ⚠️ Its OWN field, deliberately not one of `checks`. Where the app sits
    // has no bearing on whether an agent runs, so folding it into the rows
    // step 4 counts and the step-6 endings caption made the wizard state a
    // false cause: "We could not find the Kosmos icon. An agent made now may
    // not run until that is sorted" -- on exactly the fresh-install path
    // this check exists for. The step-1 Success screen is its one consumer.
    // Separating it at the SOURCE means no screen has to remember to
    // exclude it.
    appLocation: appLocationCheck(opts),
    heldClaude: heldClaudeCheck(opts),
  };
}

/* kosmos#10781 slice 3c: which Claude Code the agents run, while the hold is on (or an agent still runs a held copy),
   and how the board's last check for a newer one went. Its OWN field on the report, like appLocation, never one of
   `checks`: a check that keeps failing leaves the agents on the person's own Claude Code, so it has no bearing on
   whether an agent runs, and the first-run counts must not say it does. null (no row) on a board that never holds, and
   also when its files cannot be read at all (an optional row never takes the page down). */
const HELD_REPEATS = 3;   // the same failure this many times in a row asks for attention
// Plain words for each reason heldfetch can record, keyed by its own names: a renamed reason leaves no row,
// which this row's tests see.
const HELD_FAILED_BY = {
  NO_MANIFEST: 'Anthropic has not published it yet, or its details could not be read',
  NO_PLATFORM: 'there is no build for this computer',
  DOWNLOAD: 'the download did not finish',
  CHECKSUM: 'the download did not match what Anthropic published',
  UNSIGNED: 'it was not signed by Anthropic',
  WONT_RUN: 'it did not start on this computer',
  WRITE: 'it could not be saved on this computer',
};
function heldAgo(ms) {
  const m = Math.floor(ms / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return m + (m === 1 ? ' minute ago' : ' minutes ago');
  const h = Math.floor(m / 60);
  if (h < 48) return h + (h === 1 ? ' hour ago' : ' hours ago');
  return Math.floor(h / 24) + ' days ago';
}
function heldClaudeCheck(opts = {}) {
  try {
    const held = require('./heldclaude');
    const fetch = require('./heldfetch');
    const failedWords = {};
    for (const [k, words] of Object.entries(HELD_FAILED_BY)) {
      if (!fetch.WHY[k]) throw new Error('heldfetch has no reason ' + k);
      failedWords[fetch.WHY[k]] = words;
    }
    // Our own tested-versions list failing does not stop the 3-day move, so it gets its own sentence below.
    const ours = new Set([fetch.WHY.NO_PASSED, fetch.WHY.BAD_PASSED]);
    const r = opts.heldRoot || held.root();
    const s = held.summary({ root: r });
    if (!s) return null;
    const now = typeof opts.now === 'function' ? opts.now() : (typeof opts.now === 'number' ? opts.now : Date.now());
    const v = held.currentVersion(r);
    const plural = (k, one, many) => k + ' ' + (k === 1 ? one : many);
    // No version beside the count: an agent keeps the program it started with until it restarts, so after a move
    // agents can run different held versions. The board's own held version is said on its own.
    const copies = (s.held + s.own === 0
      ? 'No agent has a start recorded yet.'
      : s.held
        ? plural(s.held, 'agent', 'agents') + ' last started on a held copy of Claude Code'
          + (s.own ? ', ' + plural(s.own, 'agent', 'agents') + ' on your own' : '') + '.'
        : plural(s.own, 'agent', 'agents') + ' last started on your own copy of Claude Code.')
      + (v ? ' Kosmos keeps ' + v + ' for your agents.' : '');
    const title = 'Claude Code for your agents';
    if (!held.isOn(r)) {
      return { key: 'claude-held', state: STATE.OK, title,
        detail: copies + ' The hold is off, so Kosmos no longer checks for a newer one, and each agent moves to your own copy when it next starts.' };
    }
    // A version waiting out its day after a lasting failure is checked without writing a result, so a day, one more
    // check and the longest a download may take can pass with nothing written (the seconds of checking after a download
    // are not counted). Only past that is anything late. The time shown is the last RESULT's, never "checked", for the
    // same reason.
    const late = fetch.RETRY_MS + fetch.EVERY_MS + fetch.LONGEST_MS;
    const lateWords = ' This is expected if this computer was asleep or Kosmos was not running; otherwise, restarting Kosmos starts the checks again.';
    const n = fetch.lastNote(r);
    const at = n ? Date.parse(n.at) : NaN;
    // When the hold's settings were last saved (turning it on saves them): a result from before that says nothing about
    // lateness. Any other save of that file also restarts this clock.
    let since = NaN;
    try { since = fs.statSync(path.join(r, 'settings.json')).mtimeMs; } catch { /* unknown */ }
    if (!n || !Number.isFinite(at)) {
      const exists = fs.existsSync(path.join(r, 'refresh.json'));
      const tooLong = Number.isFinite(since) && now - since > late;
      const lead = tooLong ? 'Needs a look. ' : exists ? 'Could not read the last result. ' : 'Not checked yet. ';
      const said = exists ? (tooLong ? ' Kosmos could not read its last result.' : '') : ' Kosmos has not recorded a check for a newer Claude Code yet.';
      return { key: 'claude-held', state: tooLong ? STATE.ATTENTION : STATE.UNKNOWN, title,
        detail: lead + copies + said + (tooLong ? lateWords : '') };
    }
    const days = Math.round(fetch.LIMIT_MS / 86400000);
    const every = Math.round(fetch.EVERY_MS / 3600000);
    const ver = n.version || 'a newer one';
    let what;
    if (!fetch.WHY.LIMIT || !fetch.WHY.REQUIRED) throw new Error('heldfetch reasons renamed');
    if (n.done && n.why === fetch.WHY.LIMIT) what = 'moved to ' + ver + '; a newer Claude Code had been out for ' + days + ' days.';
    else if (n.done && n.why === fetch.WHY.REQUIRED) what = 'moved to ' + ver + ' because Anthropic required it.';
    else if (n.done && n.repaired) what = 'put back ' + ver + ', which was missing or damaged.';
    else if (n.done && !n.was) what = 'got ' + ver + '.';
    else if (n.done) what = 'moved to ' + ver + '.';
    else if (n.why === fetch.WHY.HAVE) what = 'nothing to move to yet.';
    else if (ours.has(n.why)) what = 'could not read the list of tested versions; Kosmos still moves to a newer Claude Code once it has been out for ' + days + ' days.';
    else what = 'could not get ' + ver + ' (' + (failedWords[n.why] || 'it did not work') + ')'
      // A quiet failure's own count is left out: the streak sentence below gives the one count that matters.
      + (Number(n.attempts) > 1 && !fetch.QUIET.has(n.why) ? ', ' + Number(n.attempts) + ' times in a row.' : '.');
    // A result from before the hold last went on says nothing about this time: its streak does not count.
    const current = !(Number.isFinite(since) && at < since);
    const failing = current ? Number(n.failing) || 0 : 0;
    const same = current && !fetch.QUIET.has(n.why) ? Number(n.attempts) || 0 : 0;
    // The streak stands through a quiet result (it neither adds nor ends it), so a quiet last result keeps attention.
    const repeated = !n.done && Math.max(same, failing) >= HELD_REPEATS;
    if (repeated && same < HELD_REPEATS) what += ' Kosmos has failed to get a newer one ' + failing + ' times in a row.';
    const stale = now - Math.max(at, Number.isFinite(since) ? since : -Infinity) > late;
    const attention = repeated || stale;
    // The title says nothing about the state and the page hides the mark from screen readers, so the words say it.
    return { key: 'claude-held', state: attention ? STATE.ATTENTION : STATE.OK, title,
      detail: (attention ? 'Needs a look. ' : '') + copies + ' Last result, ' + heldAgo(Math.max(0, now - at)) + ': ' + what
        + (stale ? ' Nothing newer has been recorded for over a day; Kosmos checks every ' + every + ' hours.' + lateWords : '') };
  } catch { return null; }
}

/* linuxCached, linuxLid, linuxHasBattery and __clearLinuxReadingsForTests are exported for engine/machine.linux-8384.test.js. */
module.exports = { check, parsePmset, sleepCheck, sleepGate, readLinuxSleep, linuxLid, linuxHasBattery, linuxCached, setLinuxTimeoutForTests, __linuxRunForTests: linuxRun, __budgetedForTests: linuxBudgeted, __clearLinuxReadingsForTests: clearLinuxReadingsForTests, linuxSleepCheck, linuxSleepGate, parsePowercfgSleep, win32SleepCheck, setPlatform, setWin32SleepClockForTests, resetWin32SleepReading, installedCheck, appLocationCheck, appLocationUnknown, findAppHint, restartCheck, labelTruthCheck, boardAutostartCheck, win32BoardAutostartCheck, linuxBoardAutostartCheck, readLinuxBoardAutostart, agentAutostartCheck, sleepPaneUrl, openSleepSettings, resetSleepPaneCache, a11yPaneUrl, openAccessibilitySettings, resetA11yPaneCache, fileAccessPaneUrl, openFileAccessSettings, revealApp, setAppRevealRunner, heldClaudeCheck, STATE };
