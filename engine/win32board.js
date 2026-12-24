'use strict';
/**
 * The BOARD's at-logon job on Windows -- launchd's `com.kosmos.board.plist`,
 * which `install/setup.sh` writes with `RunAtLoad` and Windows had nothing for.
 *
 * 🛑 THE DEFECT THIS EXISTS FOR, and why it was a blocker rather than a gap.
 * `engine/win32job.js` brings the AGENTS back at logon (measured, R8). The board
 * is a SEPARATE PROCESS and nothing brought it back: no Startup entry, no
 * Registry Run key, no Scheduled Task. So after a reboot the fleet was running
 * and the thing a person looks at it through was gone, with nothing on screen
 * saying so. A silent absence, which is what made it worse than a broken button.
 *
 * 🔑 A BOARD TASK IS NOT AN AGENT TASK, and the namespace says so. `win32job`
 * owns `Kosmos\agent-<name>`; this owns `Kosmos\board`. Same folder, so one place
 * in Task Scheduler shows a person everything Kosmos registered -- different
 * prefix, so anything that enumerates agents by the `agent-` prefix cannot pick
 * the board up and mistake it for a nineteenth agent.
 *
 * 🔑 THE TRIGGER SHAPE IS win32job's, DELIBERATELY REUSED RATHER THAN REDERIVED.
 * `/SC ONLOGON` needs administrator; an XML LogonTrigger scoped to one user does
 * not. That is measured and written up in engine/win32job.js's `taskXml` header,
 * and this file uses that module's `taskUser`/`xmlEscape` so there is ONE copy of
 * the fact rather than two that can drift apart.
 *
 * ⚠️ AN AT-LOGON TASK NEEDS A LOGIN, exactly as launchd's RunAtLoad does. A box
 * that reboots to a locked login screen brings back no board on either platform
 * until somebody signs in. Stated because "the board survives a reboot" is what
 * people will read into this file.
 *
 * 📌 IT DOES NOT OPEN A BROWSER. `Kosmos.exe` starts `open-board.js` because a
 * person just double-clicked it and is waiting to see something; a logon is not
 * that moment, and a tab appearing on every sign-in would be a new nuisance
 * shipped alongside a fix. The board serves; the person opens it when they want.
 *
 * ─── HOW TO REMOVE IT ────────────────────────────────────────────────────────
 * Task Scheduler > Task Scheduler Library > Kosmos > board, or:
 *
 *     schtasks /Delete /F /TN "Kosmos\board"
 *
 * `REMOVE_HINT` below is that line, exported so every screen that mentions the
 * task can print the same words. A durable task nobody can find is worse than no
 * task at all, which is why this paragraph is here and not only in a PR.
 */

const cp = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const liveExec = require('./live-execution');
const win32anchor = require('./win32anchor');
const win32job = require('./win32job'); // taskUser + xmlEscape: the measured, shared half
const win32swap = require('./win32swap'); // writeFileAtomic: a torn shim must never reach a logon

/* One namespace with win32job's, one prefix apart. See the header. */
const TASK_NAME = 'Kosmos\\board';
const REMOVE_HINT = 'schtasks /Delete /F /TN "' + TASK_NAME + '"';

/**
 * 🔑 THE PROOF THAT THIS BOARD IS THE TASK'S BOARD, and the reason a restart can
 * be honest. `boardrestart.js` on the Mac asks launchd whether the running pid IS
 * the `com.kosmos.board` job, because stopping a board nothing supervises would
 * brick it. Windows has no such query -- `schtasks /Query` reports Running but
 * names no pid -- so the shim below STAMPS this variable into the environment of
 * the board it starts. Present means "the task started me, so ending the task
 * ends me and running it starts a fresh one". Absent means a hand-started board
 * (`Kosmos.exe`, `node server.js`), which must never be stopped by this path.
 */
const MARKER_ENV = 'KOSMOS_WIN32_BOARD_TASK';

/* The durable shim, beside the anchor's supervisor shim and for the same reason:
   a Scheduled Task is forever and `<extract-root>` is not. */
const BOOT_NAME = 'board-boot.js';

/**
 * 📌 REGISTERED ONCE, NOT RE-CREATED FOREVER. This file records that Kosmos has
 * already put its logon task on this machine, so a task the PERSON deleted stays
 * deleted. `boardAutostartCheck` then reports the absence plainly instead of the
 * board quietly re-registering itself at the next boot -- the same posture
 * engine/machine.js takes toward a disabled login item: surface it, never fight
 * it. `remove()` deletes this too, so a removal driven by the product is a clean
 * slate rather than a machine that can never register again.
 */
const CLAIM_NAME = 'board-task-claimed';

const HELPER_FLAG = '--kosmos-board-restart';

/* The command seam, in the shape win32job's is, for the reason rule 2 of this
   branch states: a test stubs this and never shells a real schtasks. Returns
   { ok, out } and never throws, so every caller reports rather than unwinds.
   The injected runner is handed `{ timeoutMs }`, the time this call was given. */
let runFn = null;
function setRunner(fn) { runFn = typeof fn === 'function' ? fn : null; }

/* 🛑 kosmos#9557: A SANDBOXED BOARD ACTS ONLY ON A BOARD OR WATCHDOG TASK IT CREATED. `Kosmos\board` and
   `Kosmos\board-watchdog` are fixed, machine-wide names, so a board started with its own AGENT_WORKFORCE_DATA (a test's
   or a check's) could switch off, end, delete or OVERWRITE the person's real board's startup. The rule is #9549's, through
   win32job.foreignTaskRefusal: the task is this board's only if its line runs this sandbox's own anchored file
   (board-boot.js, board-watchdog.js); absent is fine for an act on an existing task (nothing of anyone's to reach), but
   the two registrations refuse it (review 1: they are the person's singletons); anything else is refused with a
   sentence. The product, in any world, never reads anything here. Skipped where nothing could reach Task Scheduler (a
   stand-in runner, or a test run), unless a test turns it on with setSandboxGuard(true). */
let sandboxGuardForced = false;
function setSandboxGuard(on) { sandboxGuardForced = on === true; }
function boardGuardActive() {
  return sandboxGuardForced || (!runFn && win32job.schtasksMayRunInThisProcess());
}
/* `creating` (install, installWatchdog: a /Create /F): a sandbox registers neither singleton even when it is missing
   (review 1, W2), so only a task the sandbox ITSELF registered earlier is ever refreshed by it. */
function boardTaskRefusal(tn, fileName, kind, creating) {
  if (!boardGuardActive()) return null;
  const expected = win32job.sandboxAnchoredPath(fileName);
  if (expected === null) return null;
  return win32job.foreignTaskRefusal({
    tn, expected, kind, query: (args) => run(args), ask: (args) => run(args),
    absentRefused: creating ? 'it would start this sandbox\'s ' + kind + ' at the person\'s next sign-in' : null,
  });
}
/* Review 1, W1: a sandbox isolated by AGENT_WORKFORCE_HOME alone has the PERSON's anchor (anchorDir builds it from the
   account's own AppData\Local), so anchoring or writing a startup file there rewrites the person's real pointer and
   shims before any schtasks act is refused. Such a board writes nothing to the anchor at all. Null when it may go on. */
function anchorWriteRefusal(what) {
  if (!boardGuardActive() || win32job.sandboxAnchoredPath(BOOT_NAME) !== '') return null;
  return { ok: false, refused: 'sandbox', because: 'this board runs in a sandbox whose startup files cannot be told from the person\'s own, so it leaves ' + what + ' alone' };
}

/* How long one schtasks call may take before it is abandoned. Every call is a
   synchronous spawn, so this also bounds how long the hand-off can be stuck in one:
   engine/win32handoff.js derives the launcher's unreadable-table fallback from it.
   #2973: it is also the whole budget of one `status()` read, however many queries that
   read makes (see status), so no caller waits longer for the board's state than it did
   when that read was one query. */
const SCHTASKS_TIMEOUT_MS = 20000;
function run(args, timeoutMs) {
  const timeout = Math.min(SCHTASKS_TIMEOUT_MS, timeoutMs || SCHTASKS_TIMEOUT_MS);
  if (runFn) return runFn(args, { timeoutMs: timeout });
  /* #2973: never from a test process, for win32job's reasons and through its one answer.
     Worded as win32job's refusal, which matches neither not-found nor success, so every
     reader here concludes "could not look". */
  if (!win32job.schtasksMayRunInThisProcess()) return { ok: false, out: win32job.REFUSED_IN_TEST };
  try {
    /* `timeout` is already capped above; the cap is spelled again HERE, at the spawn, because
       tools.win-launcher-native.test.js pins this call to SCHTASKS_TIMEOUT_MS. */
    const out = cp.execFileSync('schtasks.exe', args, { encoding: 'utf8', timeout: Math.min(SCHTASKS_TIMEOUT_MS, timeout) });
    return { ok: true, out: String(out || '') };
  } catch (e) {
    /* kosmos#7504: stderr and a timeout are kept beside `out` (unchanged for its readers): schtasks says why on stderr,
       and `out` falls back to Node's "Command failed: schtasks.exe ..." message, which carries a temp path. */
    return { ok: false, out: String((e && (e.stdout || e.message)) || ''), code: (e && e.status),
      stderr: e && e.stderr ? String(e.stderr) : '', timedOut: !!(e && e.code === 'ETIMEDOUT') };
  }
}

/* The anchor seam, for win32anchor's own stated reason: a suite must never copy a
   92 MB interpreter, and a Mac must be able to drive this arm without writing a
   Windows path. */
let anchorFn = null;
function setAnchorer(fn) { anchorFn = typeof fn === 'function' ? fn : null; }
function anchorFor(spec) {
  return anchorFn ? anchorFn(spec) : win32anchor.ensureAnchored(spec);
}

/* The spawn seam, in boardrestart.js's shape: a test must never launch a real
   detached restart helper. */
let spawner = (cmd, args, opts) => cp.spawn(cmd, args, opts);
function setSpawner(fn) { spawner = fn; }

/**
 * The board's durable entry point.
 *
 * 🔑 IT RESOLVES THE APP AT RUN TIME AND RUNS server.js AS `main`, IN ONE
 * PROCESS. The pointer indirection is win32anchor's design, unchanged: the task
 * command is fixed forever and the shared `engine-path` file decides which app it
 * runs, so ONE refresh moves the board, and every agent started after it, onto a new install. An agent whose
 * supervisor is already running keeps what it loaded at its start until it restarts (kosmos#10375).
 *
 * 🛑 IT MUST NOT BE A WRAPPER THAT SPAWNS server.js AS A CHILD, which was the
 * obvious shape and is the wrong one. `schtasks /End` terminates the task's
 * process; a board running as that process's CHILD can outlive the End, keep the
 * port bound, and leave the freshly-`/Run` board dying on EADDRINUSE -- no board
 * at all, from the operation whose whole job is to bring one back. Loading
 * server.js as `main` makes the board itself the task's process, so End stops the
 * board and nothing else. Measured working on this box 2026-09-09: `process.argv[1]`
 * rewritten, `module.runMain()` called, and the target sees `require.main === module`,
 * its own `__filename`, and the argv tail -- which is exactly what server.js:10650
 * tests to decide whether to boot.
 *
 * ⚠️ IT EXITS NON-ZERO WITH A SENTENCE when the pointer is stale, for
 * win32anchor's reason: a shim that exited 0 on a missing app looks to Task
 * Scheduler like a board that ran and finished, which is the one reading that
 * hides a dead board.
 */
const BOOT_JS = [
  "'use strict';",
  '/* Written by engine/win32board.js. Do not edit: it is rewritten every time the',
  "   board's logon task is registered. It reads the pointer beside it and runs THAT",
  '   app\'s server.js, so an app that moved does not strand a registered task. */',
  "const fs = require('node:fs');",
  "const path = require('node:path');",
  '/* An update that did not finish (engine/win32apply.js) is recovered FIRST, by the OLD build\'s',
  '   copy of the updater, which is always whole in one of the places its journal names (a crash',
  '   can leave the app folder empty). It puts the old app back, or finishes an update already',
  '   confirmed, before the pointer is read. With no journal this is one existsSync; with the',
  '   finished record an earlier update left, a read of a few kilobytes and a parse. Nothing is',
  '   loaded unless the journal is unfinished. A failure is reported and the boot goes on. */',
  'const journal = path.join(__dirname, ' + JSON.stringify(win32anchor.UPDATE_JOURNAL_NAME) + ');',
  '/* A recovery left stuck names the whole OLD app to start instead of the new, unconfirmed one',
  '   (its interpreter is already back), until the update can be put back. */',
  'let bootFrom = null;',
  '/* The journal is read as the updater reads it (win32update.tryRetryingHolds, within',
  '   win32apply.OWNER_READ_BUDGET): a scanner holding it for a moment does not skip the recovery. */',
  "const HELD_CODES = ['EBUSY', 'EPERM', 'EACCES', 'EIO'];",
  'function readHeld(file) {',
  '  for (let tries = 1; ; tries += 1) {',
  "    try { return fs.readFileSync(file, 'utf8'); } catch (e) {",
  '      if (!e || !HELD_CODES.includes(e.code) || tries >= 31) throw e;',
  '      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200);',
  '    }',
  '  }',
  '}',
  'if (fs.existsSync(journal)) {',
  '  try {',
  '    const record = JSON.parse(readHeld(journal));',
  '    if (record && !record.finished) {',
  '      const places = Array.isArray(record.recoverFrom) ? record.recoverFrom : [];',
  "      const recoverer = places.find((f) => typeof f === 'string' && path.basename(f) === 'win32apply.js' && fs.existsSync(f));",
  '      if (!recoverer) {',
  "        process.stderr.write('kosmos: an update that did not finish cannot be recovered at start: none of its recovery files exist (' + places.join(', ') + ')\\n');",
  '      } else {',
  '        const outcome = require(recoverer).recoverAtBoot(journal) || {};',
  "        if (['held', 'stuck', 'unreadable', 'unreachable', 'taken-over'].includes(outcome.action)) {",
  "          process.stderr.write('kosmos: an update that did not finish was not recovered at start (' + outcome.action + (outcome.because ? ': ' + outcome.because : '') + ')\\n');",
  '        }',
  "        if ((outcome.action === 'stuck' || outcome.action === 'held') && typeof outcome.bootFrom === 'string' && fs.existsSync(outcome.bootFrom)) {",
  '          bootFrom = outcome.bootFrom;',
  "          process.stderr.write('kosmos: starting the previous version from ' + path.dirname(bootFrom) + ' until the update can be put back\\n');",
  "        } else if (outcome.action === 'stuck' || outcome.bootFromWhyNot) {",
  "          process.stderr.write('kosmos: the previous version cannot be started instead (' + (outcome.bootFromWhyNot || 'no detail') + '), so the app in the Kosmos folder starts\\n');",
  '        }',
  '      }',
  '    }',
  '  } catch (e) {',
  "    process.stderr.write('kosmos: an update that did not finish could not be recovered (' + ((e && e.message) || e) + ')\\n');",
  '  }',
  '}',
  'const pointer = path.join(__dirname, ' + JSON.stringify(win32anchor.POINTER_NAME) + ');',
  "let engine = '';",
  "try { engine = String(fs.readFileSync(pointer, 'utf8')).trim(); } catch {}",
  'if (!engine && !bootFrom) {',
  "  process.stderr.write('kosmos: no engine pointer beside ' + __dirname + '\\n');",
  '  process.exit(3);',
  '}',
  '/* The pointer names the ENGINE directory; the board is its sibling. True of both',
  '   layouts this ships in: <extract>/app/engine -> <extract>/app/server.js, and a',
  '   source checkout <repo>/engine -> <repo>/server.js. */',
  "const entry = bootFrom || path.join(engine, '..', 'server.js');",
  'if (!fs.existsSync(entry)) {',
  "  process.stderr.write('kosmos: the app this board was registered against is gone (' + entry + ')\\n');",
  '  process.exit(3);',
  '}',
  '/* The stamp boardrestart reads to know a stop would be undone by a start. */',
  'process.env[' + JSON.stringify(MARKER_ENV) + '] = ' + JSON.stringify(TASK_NAME) + ';',
  'process.argv = [process.argv[0], entry].concat(process.argv.slice(2));',
  "require('node:module').runMain();",
  '',
].join('\n');

/**
 * kosmos#6760: the logon shim for an install whose installer had AGENT_WORKFORCE_CREATED_URL set (our CI and test
 * installs point it at a dead address, #5519), so the board the task starts keeps that address across logons and
 * updates, as engine/linuxboard.js does for a systemd unit. A scheduled task starts with the user's environment, not
 * the installer's, so without this the address is lost and the board pings the real counter. Unset, which every real
 * install is, the shim is BOOT_JS byte for byte. Only a plain http(s) URL is carried, the rule linuxboard.js applies
 * (no whitespace, quotes, backslash or %; nor control characters), written as a JSON string, so it cannot add code.
 * The LAST install's environment wins (every board start re-runs install), as for the Linux unit: a start without
 * the variable writes the plain shim again.
 */
function bootJsFor(env) {
  const raw = env && env.AGENT_WORKFORCE_CREATED_URL;
  let carried = '';
  if (typeof raw === 'string' && /^https?:\/\/[^\s"'\\%\x00-\x1f\x7f]+$/.test(raw)) {
    carried += 'process.env.AGENT_WORKFORCE_CREATED_URL = ' + JSON.stringify(raw) + ';   // kosmos#6760: this install\'s dead address\n';
  }
  /* kosmos#11627: a CI install's hold default, carried only as the fixed word off (never the raw value). */
  if (env && String(env.KOSMOS_IRREVERSIBLE_HOLD_DEFAULT || '').toLowerCase() === 'off') {
    carried += 'process.env.KOSMOS_IRREVERSIBLE_HOLD_DEFAULT = "off";   // kosmos#11627: a throwaway install\n';
  }
  if (!carried) return BOOT_JS;
  const marker = 'process.env[' + JSON.stringify(MARKER_ENV) + '] = ' + JSON.stringify(TASK_NAME) + ';\n';
  const at = BOOT_JS.indexOf(marker);
  if (at < 0) return BOOT_JS;   // the shim's shape moved; carrying nothing is the safe side
  return BOOT_JS.slice(0, at + marker.length) + carried + BOOT_JS.slice(at + marker.length);
}

/**
 * #2988: THE BOARD'S WATCHDOG, a second task beside the board's.
 *
 * 🛑 WHY A SECOND TASK, NOT A REPETITION ON THIS ONE. Measured on the Windows box 2026-10-28
 * (kosmos#2988, the Windows lane's comment): a LogonTrigger repetition never fires before the
 * next logon, and the board task is registered again on every boot and update, so it would
 * protect nothing. A TimeTrigger repetition on the board task would run BOOT_JS every minute,
 * and a tick that lands in an update's stop-swap-start window would start a board behind the
 * updater's back. So the board task and BOOT_JS stay exactly as they are, and this task runs a
 * small check once a minute that `/Run`s the board task only when the board is down and nothing
 * means it to be (engine/win32boardwatch.js names every condition).
 *
 * The task is a TimeTrigger with a fixed StartBoundary in the past and a PT1M repetition with no
 * duration: measured firing on the next minute after registration, and every minute after.
 * IgnoreNew, so a check that is still running is never doubled. The task itself is always
 * switched on: the board task's own switch is what says the board was stopped on purpose.
 */
const WATCHDOG_TASK_NAME = 'Kosmos\\board-watchdog';
const WATCHDOG_REMOVE_HINT = 'schtasks /Delete /F /TN "' + WATCHDOG_TASK_NAME + '"';
/* Beside board-boot.js, and for its reason: a task is forever and the extract root is not. */
const WATCH_NAME = 'board-watchdog.js';
/* The engine file the shim loads, through the same pointer BOOT_JS reads. */
const WATCH_ENGINE_FILE = 'win32boardwatch.js';
const WATCHDOG_START_BOUNDARY = '2020-01-01T00:00:00';
/* engine/win32boardwatch.js's hold file and its longest life, which the shim reads before it loads
   the engine. Spelled here because the shim is written from this file; a test pins the shim against
   a hold holdBoard really wrote (engine/win32boardwatch.test.js). */
const WATCH_HOLD_FILE = /^board-hold\.\d+\.json$/;
const WATCH_HOLD_MAX_MS = 5 * 60 * 1000;
const WATCHDOG_INTERVAL = 'PT1M';

/**
 * The watchdog's durable entry point. Like BOOT_JS it resolves the engine through the pointer
 * at run time, so one refresh moves it with the board.
 *
 * 🛑 IT LOADS NOTHING WHILE AN UPDATE IS UNFINISHED. During an update the engine folder itself
 * is being moved out and in, so loading it then could load half of two builds. Any journal that
 * is not a whole, finished record makes the shim leave at once; the engine's own check
 * (win32boardwatch.updateInFlight, through win32apply's readers) is the one that decides, and
 * this only makes the shim stricter than it.
 *
 * It exits 0 whatever happens, so Task Scheduler's record of it is never mistaken for the board's.
 */
const WATCH_JS = [
  "'use strict';",
  '/* Written by engine/win32board.js. Do not edit: it is rewritten every time the board\'s',
  '   logon task is registered. Once a minute it asks the engine beside the pointer whether the',
  '   board should be started again (engine/' + WATCH_ENGINE_FILE + '). */',
  "const fs = require('node:fs');",
  "const path = require('node:path');",
  'const journal = path.join(__dirname, ' + JSON.stringify(win32anchor.UPDATE_JOURNAL_NAME) + ');',
  'try {',
  "  if (fs.existsSync(journal) && JSON.parse(fs.readFileSync(journal, 'utf8')).finished !== true) process.exit(0);",
  '} catch { process.exit(0); }',
  '/* #2988: a deliberate stop that is not an update (a move, a hand-off serving in a window) holds',
  '   the board for a few minutes while its owner runs, one file per owner (engine/win32boardwatch.js',
  '   holdBoard). Any live one is enough. */',
  'let names = [];',
  'try { names = fs.readdirSync(__dirname); } catch {}',
  'for (const name of names) {',
  '  if (!' + WATCH_HOLD_FILE.toString() + '.test(name)) continue;',
  '  try {',
  "    const hold = JSON.parse(fs.readFileSync(path.join(__dirname, name), 'utf8'));",
  '    const left = hold && Number.isFinite(hold.until) ? hold.until - Date.now() : 0;',
  '    if (left > 0 && left <= ' + WATCH_HOLD_MAX_MS + ' && Number.isInteger(hold.pid) && hold.pid > 0) {',
  '      let alive = true;',
  "      try { process.kill(hold.pid, 0); } catch (e) { alive = !(e && e.code === 'ESRCH'); }",
  '      if (alive) process.exit(0);',
  '    }',
  '  } catch { /* not a hold */ }',
  '}',
  "let engine = '';",
  'try { engine = String(fs.readFileSync(path.join(__dirname, ' + JSON.stringify(win32anchor.POINTER_NAME) + "), 'utf8')).trim(); } catch {}",
  'const watch = engine ? path.join(engine, ' + JSON.stringify(WATCH_ENGINE_FILE) + ') : \'\';',
  'if (!watch || !fs.existsSync(watch)) process.exit(0);',
  'let run = null;',
  'try { run = require(watch).watchdogMain; } catch { process.exit(0); }',
  "if (typeof run !== 'function') process.exit(0);",
  'Promise.resolve().then(() => run({ anchorDir: __dirname })).then(() => process.exit(0), () => process.exit(0));',
  '',
].join('\n');

/** Was THIS board started by its logon task? See MARKER_ENV. */
function startedByTask(env) {
  const e = env || process.env;
  return String(e[MARKER_ENV] || '') === TASK_NAME;
}

/**
 * The command line the task runs.
 *
 * 🛑 BOTH PATHS MUST BE ANCHORED ONES -- win32job's rule, for win32job's reason:
 * `process.execPath` and `__dirname` both resolve under the extract root, which a
 * version update replaces. The defaults here are the EPHEMERAL answer and exist
 * so the function stays callable on its own; `install()` passes the durable pair.
 *
 * ⚠️ EVERY PATH QUOTED, because `C:\Program Files\...` is an ordinary install
 * location and an unquoted argument silently truncates at the space.
 */
function taskExec(spec) {
  const s = spec || {};
  return {
    command: s.node || process.execPath,
    args: '"' + String(s.boot || path.resolve(__dirname, '..', 'server.js')) + '"',
    workingDir: s.workingDir || '',
  };
}

/**
 * The task definition, as XML.
 *
 * 🛑 `MultipleInstancesPolicy` IS `IgnoreNew`, AND `StopExisting` WAS MEASURED TO
 * BE A BRICK. `StopExisting` reads like the perfect restart primitive -- one
 * atomic `schtasks /Run` that replaces the running board -- and on this box,
 * 2026-09-09, it left NO BOARD AT ALL: Task Scheduler started the new instance
 * while the old one still held the port, the new board died on EADDRINUSE, and
 * the old one was then stopped. Two boards was the hazard everyone expects;
 * ZERO boards is what the tempting policy actually produced. `IgnoreNew`
 * measured correct in the same session: `/Run` against a running task starts
 * nothing at all, so a second logon cannot start a second board.
 *
 * ⚠️ AND `schtasks /Run` REPORTS SUCCESS WHEN IgnoreNew SUPPRESSED THE START --
 * measured in the same run. Nothing may read that exit code as proof a board
 * started; `restartHelperMain` below confirms by asking the board's port who answers.
 *
 * `ExecutionTimeLimit PT0S` is "no limit": the board is meant to run for as long
 * as the box is up, and the default three days would stop it mid-week.
 *
 * `WorkingDirectory` matches what `tools/windows/KosmosLauncher.cs` already sets
 * (`s.WorkingDirectory = here`). A task action otherwise starts in system32, and
 * the shipped launcher is the shape the board has been measured running in.
 */
function taskXml(spec, env) {
  /* No window, the same wrapper the agents' tasks use. See win32job.headlessExec. */
  const exec = win32job.headlessExec(taskExec(spec), env);
  const esc = win32job.xmlEscape;
  const user = esc(win32job.taskUser(env));
  return '<?xml version="1.0" encoding="UTF-16"?>\n'
    + '<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">\n'
    + '  <RegistrationInfo><Description>Kosmos board (the screen you look at your agents through). '
    + 'Remove with: ' + esc(REMOVE_HINT) + '</Description></RegistrationInfo>\n'
    + '  <Triggers><LogonTrigger><Enabled>true</Enabled><UserId>' + user + '</UserId></LogonTrigger></Triggers>\n'
    + '  <Principals><Principal id="Author"><UserId>' + user + '</UserId>'
    + '<LogonType>InteractiveToken</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal></Principals>\n'
    + '  <Settings>'
    + '<MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>'
    + '<DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>'
    + '<StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>'
    + '<ExecutionTimeLimit>PT0S</ExecutionTimeLimit>'
    /* #2973: the task's own switch comes from the spec, the rule #2978 set for agent
       tasks. `ensureInstalled` passes the state it READ, so a definition is derived from
       the task rather than asserted, and a re-registration can never quietly switch a
       board task back on. Only an explicit `false` disables: a first registration passes
       nothing and is enabled. */
    + '<Enabled>' + (spec && spec.enabled === false ? 'false' : 'true') + '</Enabled>'
    + '</Settings>\n'
    + '  <Actions Context="Author"><Exec>'
    + '<Command>' + esc(exec.command) + '</Command>'
    + '<Arguments>' + esc(exec.args) + '</Arguments>'
    + (exec.workingDir ? '<WorkingDirectory>' + esc(exec.workingDir) + '</WorkingDirectory>' : '')
    + '</Exec></Actions>\n'
    + '</Task>\n';
}

/**
 * #2988: the watchdog task's definition, as XML. The board task's shape (the same principal, the
 * same headless wrapper, IgnoreNew, no time limit) with a different trigger: a TimeTrigger whose
 * StartBoundary is fixed in the past and whose repetition has an interval and no duration, so it
 * fires every minute from the next one on. Measured on the box with a StartBoundary of 2020-01-01:
 * registered 11:53:22, first start 11:54:02. Always switched on (see WATCHDOG_TASK_NAME).
 * `spec.watch` is the anchored shim; `spec.node` the anchored interpreter.
 */
function watchdogTaskXml(spec, env) {
  const s = spec || {};
  const exec = win32job.headlessExec({ command: s.node || process.execPath, args: '"' + String(s.watch || '') + '"', workingDir: s.workingDir || '' }, env);
  const esc = win32job.xmlEscape;
  const user = esc(win32job.taskUser(env));
  return '<?xml version="1.0" encoding="UTF-16"?>\n'
    + '<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">\n'
    + '  <RegistrationInfo><Description>Kosmos board check: once a minute, starts the Kosmos board again if it stopped by accident. '
    + 'It does nothing while the board job (' + esc(TASK_NAME) + ') is switched off, and that is its only off switch: '
    + 'switching this check off is undone the next time Kosmos starts. Remove with: ' + esc(WATCHDOG_REMOVE_HINT) + '</Description></RegistrationInfo>\n'
    + '  <Triggers><TimeTrigger>'
    + '<Repetition><Interval>' + WATCHDOG_INTERVAL + '</Interval><StopAtDurationEnd>false</StopAtDurationEnd></Repetition>'
    + '<StartBoundary>' + WATCHDOG_START_BOUNDARY + '</StartBoundary>'
    + '<Enabled>true</Enabled>'
    + '</TimeTrigger></Triggers>\n'
    + '  <Principals><Principal id="Author"><UserId>' + user + '</UserId>'
    + '<LogonType>InteractiveToken</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal></Principals>\n'
    + '  <Settings>'
    + '<MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>'
    + '<DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>'
    + '<StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>'
    + '<ExecutionTimeLimit>PT0S</ExecutionTimeLimit>'
    + '<Enabled>true</Enabled>'
    + '</Settings>\n'
    + '  <Actions Context="Author"><Exec>'
    + '<Command>' + esc(exec.command) + '</Command>'
    + '<Arguments>' + esc(exec.args) + '</Arguments>'
    + (exec.workingDir ? '<WorkingDirectory>' + esc(exec.workingDir) + '</WorkingDirectory>' : '')
    + '</Exec></Actions>\n'
    + '</Task>\n';
}

/**
 * Is the shipped Windows bundle what is running here, and where is its root?
 *
 * 🛑 DELIBERATELY NOT `update.installedRoot()`, AND THAT IS NOT A DUPLICATION
 * OVERSIGHT. WINDOWS-ROADMAP §3a states the ordering constraint in bold: teaching
 * `installedRoot()` the Windows layout is the ONE line that turns the in-app
 * Install button on, live execution IS armed on win32, and the updater has no
 * swap yet -- so the spawn behind that button would be real. This asks the same
 * SHAPE of question for a different purpose (should the board register a logon
 * task) and must not arm the updater as a side effect of answering it.
 *
 * The layout is `tools/build-kosmos-windows.sh`'s and `KosmosLauncher.cs` checks
 * the same two files before it starts anything:
 *     <root>/runtime/node.exe     <root>/app/server.js
 * A source checkout has neither, so it returns null and nothing is registered --
 * matching the Mac, where a from-source board legitimately has no login job
 * (engine/machine.js boardAutostartCheck says so in as many words).
 *
 * `root` and `exists` are injectable so a Mac can assert the win32 answer without
 * a Windows filesystem; the joiner follows the platform ASKED ABOUT, which is
 * store.js's #1510 lesson and win32anchor's convention.
 */
function bundleRoot(opts) {
  const o = opts || {};
  const platform = o.platform || process.platform;
  if (platform !== 'win32') return null;
  const p = platform === 'win32' ? path.win32 : path.posix;
  /* `__dirname` is <root>/app/engine in the bundle, so the root is two up. */
  const root = o.root || path.resolve(__dirname, '..', '..');
  const exists = o.exists || ((f) => fs.existsSync(f));
  /* A build inside the updater's folder (the logon shim's fallback while a rollback is stuck) is not
     the install, so nothing registers or anchors from it. See win32anchor.bundleIsInUpdateWork. */
  if (win32anchor.bundleIsInUpdateWork(root, p)) return null;
  if (exists(p.join(root, 'runtime', 'node.exe')) && exists(p.join(root, 'app', 'server.js'))) return root;
  return null;
}

/**
 * Is THIS board (or the bundle `opts.root` names) running from inside the updater's folder, the
 * logon shim's fallback while a rollback is stuck? bundleRoot answers null there, and so it does for
 * a source checkout; the screens that must not call such a board "from source" (describe, and
 * machine.js's Kosmos-folder row and reveal) ask this.
 */
function runningFromUpdateWork(opts) {
  const o = opts || {};
  return win32anchor.bundleIsInUpdateWork(o.root || path.resolve(__dirname, '..', '..'), path.win32);
}

/**
 * Is this bundle root a real Kosmos build: does its manifest.json name the product and the
 * platform? The launcher's own gate (KosmosLauncher.cs IsKosmosBuild), asked here of the same file.
 * `o.readManifest` is the seam, so a Mac can assert the Windows arm. Never throws.
 */
function isKosmosBuildRoot(root, o) {
  const read = typeof o.readManifest === 'function'
    ? o.readManifest
    : (at) => JSON.parse(fs.readFileSync(path.join(at, 'manifest.json'), 'utf8'));
  try {
    const m = read(root);
    return Boolean(m) && m.product === 'kosmos' && m.platform === 'win32';
  } catch { return false; }
}

/**
 * Point the shared engine pointer (and the anchored node) at THIS bundle, on every boot of a real
 * Windows build, whatever state the board's logon task is in (win32-installer-native, round 1,
 * finding 3).
 *
 * 🛑 THE DEFECT. The pointer used to move only inside `install()`, which ensureInstalled reaches
 * only for a task it registers or refreshes. A person who switched the board's task off (or
 * removed it, or whose task could not be read) and then moved Kosmos, or extracted a new copy,
 * booted the new folder while every agent's task kept running the OLD folder's engine, and once
 * the old folder was tidied away they all exited 3 at the next sign-in.
 *
 * 🔑 IT RE-POINTS, IT DOES NOT REGISTER. Anchoring copies node and rewrites the pointer and the
 * shims; it never creates, re-creates or switches on a task, so a task the person turned off
 * stays off. A source checkout and a folder with no Kosmos manifest never anchor.
 *
 * Returns `{ok: true, action: 'skipped'|'anchored'}` or `{ok: false, action: 'failed', because}`.
 */
function anchorBundle(opts) {
  const o = opts || {};
  if ((o.platform || process.platform) !== 'win32') return { ok: true, action: 'skipped' };
  const root = bundleRoot(o);
  if (!root || !isKosmosBuildRoot(root, o)) return { ok: true, action: 'skipped' };
  const homeOnly = anchorWriteRefusal("the person's startup files");   // kosmos#9557 review 1, W1
  if (homeOnly) return { ...homeOnly, action: 'refused' };
  /* Round 2, finding 1: the real anchorer rewrites %LOCALAPPDATA%\Kosmos, so it is never reached
     from a test (engine/win32relocate.js anchorTo's rule), and only once production armed live
     execution (server.js arms it before ensureInstalled runs). An injected anchorer is a seam.
     "Is this a test" is win32job's ONE answer (#2973: this file keeps no second copy of the rule),
     which also covers a board a test spawned. */
  if (!anchorFn) {
    if (!win32job.schtasksMayRunInThisProcess()) {
      throw new Error('win32board.anchorBundle: a test must install an anchorer (setAnchorer); the real one rewrites %LOCALAPPDATA%\\Kosmos');
    }
    if (!liveExec.liveExecutionAllowed()) {
      liveExec.refuseOrWarn('engine/win32board.js', 'win32anchor.ensureAnchored', [root]);
      return { ok: false, action: 'refused', because: 'this Kosmos is not allowed to change its startup files, so they still point where they did' };
    }
  }
  const anchored = anchorFor({ platform: o.platform, home: o.home, env: machineEnv(o), node: o.node, engineDir: o.engineDir });
  if (!anchored.ok) return { ok: false, action: 'failed', because: anchored.because };
  /* 🛑 #3016: this is an OLDER build, and the anchor refused to re-point the fleet
     to it (win32anchor.ensureAnchored). Report it so the boot hands the person to
     the newer copy instead of quietly serving the older one. */
  if (anchored.downgrade) return { ok: true, action: 'kept-newer', downgrade: true, keptEngine: anchored.keptEngine, pointer: anchored.pointer };
  return { ok: true, action: 'anchored', pointer: anchored.pointer };
}

/* 🛑 #2628: THE BOARD'S MACHINE PATHS COME FROM THE ENVIRONMENT IT WAS LAUNCHED
   WITH. A board serving a named world has that world's AGENT_WORKFORCE_DATA in
   process.env (worldenv), and win32anchor.anchorDir honours it. Without this, a
   named-world boot would re-register the logon task against a runtime copied under
   the world, read its claim file from the world (so a task the person removed would
   be re-created), and write a restart's log into a folder that does not exist.
   worldenv captures the launch env before it applies any world. Before a boot (a
   unit test) there is none, and process.env is the launch env, exactly as before.
   ⚠️ The detached restart helper is NOT such a case: it is spawned by the board and
   inherits the board's POST-world process.env, with no launch env of its own. It is
   safe only because it derives no machine path (it ends and runs the task, and
   `restart` hands it the log path). Anything added to it that needs one must be
   passed the launch env explicitly (review round 2). */
function machineEnv(o) {
  if (o && o.env) return o.env;
  let launch = null;
  try { launch = require('./worldenv').launchEnv(); } catch { launch = null; }
  return launch || process.env;
}

/** Where the anchor keeps the board's shim, log and claim file. Never throws. */
function anchorDirFor(opts) {
  const o = opts || {};
  try {
    return win32anchor.anchorDir(o.platform || process.platform, o.home || os.homedir(), machineEnv(o));
  } catch { return null; }
}

/**
 * Register (or re-register) the board's at-logon task.
 *
 * `/F` overwrites, which is what makes this idempotent: re-registering after an
 * update is how the task learns the new install. Anchor first, then register --
 * win32job's ordering, for win32job's reason: a task built from this app's paths
 * outlives the app, and a failed anchor must refuse the job rather than register
 * one that would silently never start at some logon months from now.
 */
function install(spec) {
  const s = spec || {};
  /* kosmos#9557: asked FIRST, before the anchor or the boot shim is written (review 1, W1): a refused install leaves
     every file as it was, not only the task. */
  const refused = anchorWriteRefusal("the person's startup files") || boardTaskRefusal(TASK_NAME, BOOT_NAME, 'board', true);
  if (refused) return refused;
  const env = machineEnv(s);   // #2628: the launch env, never a named world's
  const anchor = anchorFor({
    platform: s.platform, home: s.home, env,
    node: s.node, engineDir: s.engineDir,
  });
  if (!anchor.ok) return { ok: false, because: anchor.because };

  /* 🛑 #3016: this is an OLDER build than the one anchored. The anchor kept the
     newer pointer, so do NOT rewrite the board's boot shim (which is the newer
     build's, and this older build's constants must not clobber it) and do NOT
     re-register the task. Report the downgrade so the boot hands off to the newer
     copy. The task on disk still runs the newer engine through the kept pointer. */
  if (anchor.downgrade) return { ok: true, downgrade: true, keptEngine: anchor.keptEngine, task: TASK_NAME };

  /* 🛑 A LOGON TRIGGER NEEDS A USER, and an empty one registers a task that can
     never fire. Refuse with a sentence rather than write a definition schtasks
     rejects with its own opaque one. (win32job paid for this: an injected test
     env with no USERNAME produced `<UserId></UserId>` and a unit test that
     passed.) */
  if (!win32job.taskUser(env)) {
    return { ok: false, because: 'we could not tell which user this computer signs in as, so a startup job would never run' };
  }

  const bootAt = path.join(anchor.dir, BOOT_NAME);
  try {
    /* Atomic, for the pointer's reason: the task runs this at every logon, and a
       torn shim is a syntax error there, so no board comes back. */
    win32swap.writeFileAtomic(bootAt, bootJsFor(env));   // kosmos#6760: the same launch environment the rest of install reads
  } catch (e) {
    return { ok: false, because: 'we could not write the file that starts the board at logon (' + ((e && e.message) || 'no detail') + ')' };
  }

  /* ⚠️ UTF-16 WITH A BOM, because schtasks refuses anything else for /XML. The
     file is transient by design -- consumed by the next line, deleted in the
     `finally` -- so nothing durable points at it. */
  const xmlAt = path.join(os.tmpdir(), 'kosmos-board-task-' + process.pid + '-' + Date.now() + '.xml');
  let r;
  try {
    try {
      fs.writeFileSync(xmlAt, Buffer.from('\ufeff' + taskXml({
        node: anchor.node, boot: bootAt, workingDir: s.workingDir, enabled: s.enabled,
      }, env), 'utf16le'));
    } catch (e) {
      return { ok: false, because: 'we could not write the startup job definition (' + ((e && e.message) || 'no detail') + ')' };
    }
    r = run(['/Create', '/F', '/TN', TASK_NAME, '/XML', xmlAt]);
  } finally {
    try { fs.unlinkSync(xmlAt); } catch { /* best effort; it is in the temp root */ }
  }
  if (!r.ok) return { ok: false, because: 'we could not register the job that starts the board at logon (' + (r.out || 'no detail').trim().split('\n')[0] + ')' };
  return { ok: true, task: TASK_NAME, boot: bootAt, node: anchor.node, dir: anchor.dir, removeHint: REMOVE_HINT };
}

/**
 * #2988: write the watchdog's shim beside the board's and register (or refresh) its task.
 * `/Create /F` on the watchdog's own name only: the board task, and its switch, are not touched.
 * `spec`: { node, dir, workingDir, env, timeoutMs }. Returns `{ok, task}` or `{ok: false, because}`; a failed /Create
 * also carries `kind` (refused | no-time | other) and, when refused, `detail` (kosmos#7504).
 * Never throws.
 */
function installWatchdog(spec) {
  const s = spec || {};
  if (!s.dir || !s.node) return { ok: false, because: 'we did not know where Kosmos keeps its startup files' };
  /* kosmos#9557: asked before the watchdog's shim is written (review 1, W1). */
  const refused = anchorWriteRefusal("the person's startup files") || boardTaskRefusal(WATCHDOG_TASK_NAME, WATCH_NAME, 'board check', true);
  if (refused) return refused;
  const watchAt = path.join(s.dir, WATCH_NAME);
  try {
    win32swap.writeFileAtomic(watchAt, WATCH_JS);
  } catch (e) {
    return { ok: false, because: 'we could not write the file that checks on the board (' + ((e && e.message) || 'no detail') + ')' };
  }
  const xmlAt = path.join(os.tmpdir(), 'kosmos-board-watchdog-task-' + process.pid + '-' + Date.now() + '.xml');
  let r;
  try {
    try {
      fs.writeFileSync(xmlAt, Buffer.from('﻿' + watchdogTaskXml({ node: s.node, watch: watchAt, workingDir: s.workingDir }, s.env), 'utf16le'));
    } catch (e) {
      return { ok: false, because: 'we could not write the board check\'s job definition (' + ((e && e.message) || 'no detail') + ')' };
    }
    r = run(['/Create', '/F', '/TN', WATCHDOG_TASK_NAME, '/XML', xmlAt], s.timeoutMs);
  } finally {
    try { fs.unlinkSync(xmlAt); } catch { /* best effort; it is in the temp root */ }
  }
  if (!r.ok) {
    /* kosmos#7504: schtasks says why on stderr, and `out` then falls back to Node's "Command failed: schtasks.exe ..."
       message, which names a temp file under the person's own folder. The ERROR: line schtasks wrote (stderr, then
       inside that message) is what `because` quotes when there is one, and the only source of `detail`. */
    const errLine = (String(r.stderr || '') + '\n' + String(r.out || '')).split(/\r?\n/).find((l) => /^\s*ERROR:/i.test(l));
    const first = (r.out || '').trim().split(/\r?\n/)[0];   // Windows ends lines with CRLF
    const said = errLine ? errLine.trim() : (first && !/^Command failed:/i.test(first) ? first : 'schtasks said nothing we can quote');
    const because = 'we could not register the job that restarts the board if it stops (' + said + ')';
    if (r.timedOut) return { ok: false, because, kind: 'no-time' };
    if (!errLine) return { ok: false, because, kind: 'other' };
    const detail = errLine.replace(/^\s*ERROR:\s*/i, '').trim();
    /* Refused only when Windows said no (denied, a policy, a privilege): schtasks puts ERROR: on our own mistakes too
       ("The task XML is malformed."), and those are not a refusal a person could do anything about. A refusal's words
       are shown only when they name no path or command and are short. */
    if (!/denied|policy|privilege|not permitted/i.test(detail)) return { ok: false, because, kind: 'other' };
    return { ok: false, because, kind: 'refused', detail: /[\\/]|Command failed|schtasks/i.test(detail) || detail.length > 120 ? '' : detail };
  }
  return { ok: true, task: WATCHDOG_TASK_NAME, watch: watchAt, removeHint: WATCHDOG_REMOVE_HINT };
}

/** #2988: remove the watchdog's task. A task that is not there is already removed. */
function removeWatchdog() {
  const refused = boardTaskRefusal(WATCHDOG_TASK_NAME, WATCH_NAME, 'board check');   // kosmos#9557
  if (refused) return refused;
  const r = run(['/Delete', '/F', '/TN', WATCHDOG_TASK_NAME]);
  if (!r.ok && !/cannot find|does not exist/i.test(r.out || '')) {
    return { ok: false, because: 'we could not remove the job that restarts the board if it stops (' + (r.out || '').trim().split('\n')[0] + ')' };
  }
  return { ok: true };
}

/**
 * The result code Task Scheduler records while a task is running:
 * SCHED_S_TASK_RUNNING, 0x00041301. Measured 2026-09-12 on a scratch task, in the
 * verbose CSV "Last Result" column: 267011 before any run, 267009 while running (still
 * 267009 after the task was switched off mid-run, while it kept running), 267014 after
 * `/End`, 0 after a clean exit. A code, not a translated word: the status column beside
 * it prints `Ready` on en-US and `Bereit` on de-DE (both MUI files are on this box).
 */
const TASK_RESULT_RUNNING = 267009;

/**
 * The result code a RUNNING task carries after a `/Run` that IgnoreNew ignored:
 * 0x800710E0 ("the operator or administrator has refused the request"), printed signed.
 * Measured by review round 1 on a board-shaped scratch task: running read 267009; a
 * second `/Run` changed it to -2147020576, and it STAYED there while the one instance
 * kept running (ITaskService State 4, one running instance). When that instance ended it
 * became 0, 1, or 267014, never a stale value. The board's restart helper, a double-click
 * during boot, and a busy board all issue such a `/Run`, so without this code a running
 * task board read as not running.
 */
const TASK_RESULT_RUN_IGNORED_WHILE_RUNNING = -2147020576;

/* The codes that mean the task is running now. Every other code is not taken as proof
   either way (see taskRunning). */
const TASK_RESULTS_WHILE_RUNNING = new Set([TASK_RESULT_RUNNING, TASK_RESULT_RUN_IGNORED_WHILE_RUNNING]);

/* The least time worth starting a schtasks query with inside one `status()` read. The
   slowest query measured on this box, the whole machine's task list, took about 0.7s,
   so a query with less than a second left would mostly be cut off anyway. Not starting
   it reads as "could not look", which is the answer a cut-off query gives too. */
const MIN_SCHTASKS_QUERY_MS = 1000;
const NO_TIME_LEFT = 'there was no time left in this read to ask Task Scheduler';

/* Positions in one `schtasks /Query /TN <task> /FO CSV /V /NH` row, which has no
   labels: HostName, TaskName, Next Run Time, Status, Logon Mode, Last Run Time, Last
   Result, ... Measured 2026-09-12. The task path is checked on every read, so a layout
   that moved reads as unknown rather than as some other column's value. */
const VERBOSE_CSV_TASK_PATH_COLUMN = 1;
const VERBOSE_CSV_LAST_RESULT_COLUMN = 6;

/* `\Kosmos\board`, the rooted spelling schtasks prints in a CSV row, lower-cased for
   comparison (task paths are not case-sensitive). */
function isBoardTaskPath(value) {
  return String(value || '').replace(/^\\+/, '').toLowerCase() === TASK_NAME.toLowerCase();
}

/**
 * Is the board's job running right now? `true`, or `null` when the task's own record
 * does not prove it. Read from the task's Last Result CODE, never from the localized
 * status word (#2973): on a German Windows `Running` is `Wird ausgeführt`, and a
 * machine named `RUNNING-LAB` put the word in the LIST text of a task that was not
 * running.
 *
 * ⚠️ NEVER `false`. A code outside TASK_RESULTS_WHILE_RUNNING does not prove the task is
 * NOT running: one such code (0x800710E0) turned out to be carried by a running task. Only
 * the hand-off asks this, and only about a board too old to say for itself
 * (win32handoff's BOARD_STARTED_BY_TASK_HEADER), and it treats could-not-tell as "leave
 * that board alone".
 */
function taskRunning(ask) {
  const r = (ask || run)(['/Query', '/TN', TASK_NAME, '/FO', 'CSV', '/V', '/NH']);
  if (!r.ok) return null;
  for (const line of String(r.out || '').split('\n')) {
    const fields = win32job.csvFields(line);
    if (fields.length <= VERBOSE_CSV_LAST_RESULT_COLUMN || !isBoardTaskPath(fields[VERBOSE_CSV_TASK_PATH_COLUMN])) continue;
    /* Printed as a plain decimal on en-US. Digit grouping is stripped in case a locale
       groups it; anything else that is not a number is not a code we can read. */
    const code = fields[VERBOSE_CSV_LAST_RESULT_COLUMN].replace(/[\s.,'  ]/g, '');
    if (!/^-?\d+$/.test(code)) return null;
    return TASK_RESULTS_WHILE_RUNNING.has(Number(code)) ? true : null;
  }
  return null;
}

/**
 * Does the machine's whole task list PROVE the board's job is absent? Only asked when
 * the direct read failed with something other than the English not-found sentence.
 *
 * 🛑 WITHOUT THIS A NON-ENGLISH WINDOWS NEVER REGISTERS THE BOARD. `win32job`'s
 * not-found rule matches English text only, so on a German Windows a board task that
 * was never registered fails the XML query with `FEHLER: ...`, reads unknown, and
 * `ensureInstalled` rightly refuses to act on unknown -- on every boot, forever. The
 * listing (`/Query /FO CSV /NH`, no task name) is labelless, and column one is the task
 * path in every locale: measured 2026-09-12, exit 0, 259 rows, every one quoted.
 * An empty listing proves nothing (every Windows ships Microsoft tasks), so it is not
 * taken as absence.
 */
function provenAbsentFromTaskList(ask) {
  /* win32job's one whole-list reader (win32-installer-native reads it too, for the uninstall). */
  const all = win32job.machineTaskPaths(ask || run);
  return all.known && !all.paths.some(isBoardTaskPath);
}

/**
 * Is the board's job registered, is it switched on, is it running right now?
 * Never throws.
 *
 * 🛑 #2973: NOTHING HERE READS THE LOCALIZED LIST TEXT. It did, with `/disabled/i` and
 * `/\brunning\b/i` over output that also prints the machine's and the task's names and
 * translates its status words: a German Windows read a switched-off task as on (so
 * every boot re-registered it enabled), and a machine named `DISABLED-LAB` read an
 * enabled one as off. The switch comes from the task's own definition through
 * `win32job.taskEnabledFromQuery`, the one XML reader agent tasks use (#2978); running
 * comes from `taskRunning`.
 *
 * Returns:
 *   { known: true, registered: false, running: false }
 *   { known: true, registered: true, enabled, running }   running: true | null (see taskRunning)
 *   { known: false, registered: false, because }          we could not look
 * `known: false` means NOTHING may be concluded. `registered` is false there only so a
 * caller that ignores `known` errs toward doing nothing; every caller in this branch
 * checks `known` first and neither re-registers, ends nor restarts the board on it.
 */
function status(opts) {
  /* 🛑 ONE READ, ONE schtasks TIMEOUT, HOWEVER MANY QUERIES IT TAKES (#2973 review).
     This read used to be one LIST query, so it could block for at most one
     SCHTASKS_TIMEOUT_MS, and callers that run before the hand-off (ensureInstalled:
     this read, then `/Create`) were timed on that. This keeps it true: every query here
     shares one deadline, and a query with less than MIN_SCHTASKS_QUERY_MS left is not
     started. Its answer is "could not look", which every caller already treats safely.
     One read costs no more than main's single query did. Whether the launcher's
     unreadable-table fallback covers everything a boot does before the hand-off is a
     separate question, tracked in #2983. */
  const now = (opts && opts.now) || Date.now;
  const deadline = now() + SCHTASKS_TIMEOUT_MS;
  const ask = (args) => {
    const left = deadline - now();
    if (left < MIN_SCHTASKS_QUERY_MS) return { ok: false, out: NO_TIME_LEFT };
    return run(args, left);
  };
  const read = win32job.taskEnabledFromQuery(ask(['/Query', '/TN', TASK_NAME, '/XML']));
  if (!read.known) {
    if (provenAbsentFromTaskList(ask)) return { known: true, registered: false, running: false };
    return { known: false, registered: false, because: read.because || 'schtasks would not answer' };
  }
  if (!read.registered) return { known: true, registered: false, running: false };
  return { known: true, registered: true, enabled: read.enabled, running: taskRunning(ask) };
}

/**
 * kosmos#11825: is the watchdog's task there? `ensureWatchdog`'s look without its `/Create`: read only, so `kosmos
 * after-restart` can say it. One schtasks budget for both queries, and never past `opts.deadline` when a caller gives
 * one (a request-wide budget, as ensureWatchdog's). A task its own query found is there; a failed query is decided by
 * English not-found words, else by the label-free task list (any language, #2973), and when neither answers nothing is
 * concluded. Its own query asks for the definition, so a task found there also says whether it is switched on, read as
 * status() reads the board's. Returns { known: true, registered, enabled? } (enabled only when that definition was
 * read) or { known: false, because }. Never throws.
 */
function watchdogPresence(opts) {
  try {
    const o = opts || {};
    const now = o.now || Date.now;
    const deadline = Math.min(now() + SCHTASKS_TIMEOUT_MS, Number.isFinite(o.deadline) ? o.deadline : Infinity);
    const ask = (args) => {
      const left = deadline - now();
      return left < MIN_SCHTASKS_QUERY_MS ? { ok: false, out: NO_TIME_LEFT } : run(args, left);
    };
    const q = ask(['/Query', '/TN', WATCHDOG_TASK_NAME, '/XML']);
    if (q.ok) {
      const read = win32job.taskEnabledFromQuery(q);
      return read.known && read.registered ? { known: true, registered: true, enabled: read.enabled } : { known: true, registered: true };
    }
    if (/cannot find|does not exist/i.test(q.out || '')) return { known: true, registered: false };
    const all = win32job.machineTaskPaths(ask);
    if (!all.known) return { known: false, because: all.because || 'schtasks would not answer' };
    return { known: true, registered: all.paths.some((x) => String(x).toLowerCase() === WATCHDOG_TASK_NAME.toLowerCase()) };
  } catch {
    return { known: false, because: 'we could not ask Task Scheduler' };
  }
}

function disable() {
  const refused = boardTaskRefusal(TASK_NAME, BOOT_NAME, 'board');   // kosmos#9557
  if (refused) return refused;
  const r = run(['/Change', '/TN', TASK_NAME, '/DISABLE']);
  if (!r.ok) return { ok: false, because: 'we could not stop the board starting at logon (' + (r.out || '').trim().split('\n')[0] + ')' };
  return { ok: true };
}

function enable() {
  const refused = boardTaskRefusal(TASK_NAME, BOOT_NAME, 'board');   // kosmos#9557
  if (refused) return refused;
  const r = run(['/Change', '/TN', TASK_NAME, '/ENABLE']);
  if (!r.ok) return { ok: false, because: 'we could not set the board to start at logon again (' + (r.out || '').trim().split('\n')[0] + ')' };
  return { ok: true };
}

/**
 * Settings' "Start Kosmos when I sign in to Windows" switch (win32-installer-native, audit
 * W-21a): turn the board's logon task on or off.
 *
 * 🔑 THE ANSWER IS THE STATE READ BACK, NEVER THE ONE ASKED FOR. `/Change` reporting success
 * is taken as a request, and the task's own definition (`status()`, `<Settings><Enabled>`) is
 * read again, so the switch on the screen shows what Windows will actually do at the next
 * sign-in.
 *
 * 🛑 UNKNOWN IS NEVER ON (#2973). A state that could not be read refuses before anything is
 * changed, and a read-back that cannot be read is a failure, never a guessed success.
 *
 * ⚠️ LIVE-EXECUTION GATED (convention 3), unless a runner is injected: it changes a durable
 * task, so only a board that armed live execution may call it. (`run` also refuses schtasks
 * from any test process, whatever this says.)
 *
 * Returns `{ok: true, on}` or `{ok: false, because}`. Never throws.
 */
function setStartAtSignIn(on, opts) {
  const o = opts || {};
  if (typeof on !== 'boolean') return { ok: false, because: 'we were not told whether to turn it on or off' };
  const platform = o.platform || process.platform;
  if (platform !== 'win32') return { ok: false, because: 'only Kosmos on Windows starts from a sign-in task' };
  /* kosmos#9985 review 2: a board whose anchor is not the account's own turns the person's startup job neither on nor off
     (Settings' switch). An uninstall is the person's act on the install that asked for it, with that install's folders,
     and is left to the uninstaller. */
  const notOwn = notOwnAnchorRefusal(o, 'the job that starts the board at logon');
  if (notOwn) return { ok: false, refused: 'not-own-anchor', because: notOwn.because };
  const live = typeof o.liveExecutionAllowed === 'function' ? o.liveExecutionAllowed() : liveExec.liveExecutionAllowed();
  if (!runFn && !live) return { ok: false, because: 'this Kosmos is not allowed to change Task Scheduler, so nothing was changed' };
  /* #7498 review 3: the watchdog gets what is left of two schtasks timeouts from the start of this request (as
     withWatchdog does at a boot), so a slow Task Scheduler costs it this time and adds nothing past that point. The
     board task's own three calls (status, /Change, status) are bounded as before this card, up to three timeouts. */
  const w = { ...o, deadline: (o.now || Date.now)() + 2 * SCHTASKS_TIMEOUT_MS };
  const before = status({ now: o.now });
  if (!before.known) {
    return { ok: false, because: 'we could not read the job that starts Kosmos when you sign in (' + before.because + '), so nothing was changed' };
  }
  if (!before.registered) {
    return { ok: false, because: 'there is no job on this computer that starts Kosmos when you sign in, so there is nothing to turn on or off' };
  }
  if (before.enabled === on) {
    /* #7498 review 1: an "on" that is already on still heals a missing watchdog (a boot that ran out of time). */
    const watchdog = on ? ensureWatchdog(w) : null;
    return watchdog ? { ok: true, on, watchdog } : { ok: true, on };
  }
  const changed = on ? enable() : disable();
  if (!changed.ok) return { ok: false, because: changed.because };
  const after = status({ now: o.now });
  if (!after.known || !after.registered) {
    return { ok: false, because: 'we asked Windows to turn it ' + (on ? 'on' : 'off') + ', but could not read it back, so we cannot say it worked' };
  }
  if (after.enabled !== on) {
    return { ok: false, because: 'we asked Windows to turn it ' + (on ? 'on' : 'off') + ', but it still reads ' + (after.enabled ? 'on' : 'off') };
  }
  /* #7498: the watchdog is otherwise registered only at a boot that registered or refreshed an enabled board task
     (withWatchdog), so a switch turned on after a boot that left it off, or after one whose watchdog /Create did not
     happen, left nothing to restart a board that stops until the next boot. */
  if (on) {
    const watchdog = ensureWatchdog(w);
    if (watchdog) return { ok: true, on: after.enabled, watchdog };
  }
  return { ok: true, on: after.enabled };
}

/**
 * #7498: register the watchdog when it is missing, with the spec a boot uses (the anchor's node and shim folder, the
 * bundle as working folder, the launch env). Left as it is when it is there. Null when there is nothing to do here
 * (not a Windows build: a source checkout registers nothing, as ensureInstalled). A watchdog whose presence cannot be
 * read is not created blind (#2973's rule for the board task): that is said instead. Never throws.
 */
function ensureWatchdog(opts) {
  const o = opts || {};
  try {
    const root = bundleRoot(o);
    if (!root) return null;
    /* kosmos#9985: a board whose anchor is not the account's own registers no watchdog either (Settings' start-at-sign-in). */
    const notOwn = notOwnAnchorRefusal(o, 'the job that restarts the board if it stops');
    if (notOwn) return { ok: false, kind: 'other', because: notOwn.because };
    const now = o.now || Date.now;
    const started = now();
    /* Review 1: one schtasks budget for the /Query and the /Create (a Settings request blocks the board's thread).
       Review 3: and never past the caller's request-wide deadline, when it gives one. */
    const deadline = typeof o.deadline === 'number' ? o.deadline : Infinity;
    const left = () => Math.min(SCHTASKS_TIMEOUT_MS - (now() - started), deadline - now());
    /* Review 2: every schtasks call here, the list read included, spends the one budget. */
    const ask = (a) => (left() < MIN_SCHTASKS_QUERY_MS ? { ok: false, out: NO_TIME_LEFT } : run(a, left()));
    const q = ask(['/Query', '/TN', WATCHDOG_TASK_NAME]);
    if (q.ok) return { ok: true, action: 'present', task: WATCHDOG_TASK_NAME };
    /* Review 1: a missing task is known by English words OR, on any language, by the label-free task list (as
       status() proves the board task absent, #2973). Neither: we cannot tell, so nothing is created blind. */
    let absent = /cannot find|does not exist/i.test(q.out || '');
    if (!absent) {
      const all = win32job.machineTaskPaths(ask);
      /* Review 3: listed is there, whatever its own query said. */
      if (all.known && all.paths.some((x) => x.toLowerCase() === WATCHDOG_TASK_NAME.toLowerCase())) {
        return { ok: true, action: 'present', task: WATCHDOG_TASK_NAME };
      }
      absent = all.known;
    }
    if (!absent && left() < MIN_SCHTASKS_QUERY_MS) {
      return { ok: false, kind: 'no-time', because: NO_TIME_LEFT + ', so the job that restarts Kosmos if it stops was not registered this time' };
    }
    if (!absent) {
      return { ok: false, kind: 'unknown', because: 'we could not tell whether the job that restarts Kosmos if it stops is there, so we left it as it is' };
    }
    /* Review 1: the spec a boot gives the watchdog, WITHOUT anchoring: anchoring rewrites the fleet's pointer and boot
       shim and is the boot's job alone. The watchdog needs only the anchor's folder and its interpreter, because its
       shim reads the pointer each time it runs. */
    const env = machineEnv(o);
    const dir = o.anchorDir || anchorDirFor(o);   // o.anchorDir: a caller's (or a test's) known anchor folder, as o.root
    if (!dir) return { ok: false, kind: 'other', because: 'we could not tell where Kosmos keeps its startup files' };
    const node = path.join(dir, win32anchor.NODE_NAME);
    const exists = o.exists || ((f) => fs.existsSync(f));
    if (!exists(node)) return { ok: false, kind: 'not-yet', because: 'Kosmos has not set up its startup files on this computer yet, so the job that restarts it if it stops is registered the next time Kosmos starts' };
    if (left() < MIN_SCHTASKS_QUERY_MS) return { ok: false, kind: 'no-time', because: NO_TIME_LEFT + ', so the job that restarts Kosmos if it stops was not registered this time' };
    const w = installWatchdog({ node, dir, workingDir: o.workingDir || root, env, timeoutMs: left() });
    if (w.ok) return { ok: true, action: 'registered', task: w.task };
    if (w.kind === 'refused') return { ok: false, because: w.because, kind: 'refused', detail: w.detail };
    return { ok: false, because: w.because, kind: w.kind === 'no-time' ? 'no-time' : 'other' };
  } catch (e) {
    return { ok: false, kind: 'other', because: 'we could not register the job that restarts Kosmos if it stops (' + ((e && e.message) || 'no detail') + ')' };
  }
}

/** End the running board. This KILLS THE CALLER when the caller is that board. */
function end() {
  const refused = boardTaskRefusal(TASK_NAME, BOOT_NAME, 'board');   // kosmos#9557
  if (refused) return refused;
  const r = run(['/End', '/TN', TASK_NAME]);
  if (!r.ok && !/not running|cannot find|does not exist/i.test(r.out || '')) {
    return { ok: false, because: 'we could not stop the board (' + (r.out || '').trim().split('\n')[0] + ')' };
  }
  return { ok: true };
}

/** Start the board now, without waiting for a logon. See taskXml on why the exit
    code of this is NOT proof that a board started. */
function runNow() {
  const refused = boardTaskRefusal(TASK_NAME, BOOT_NAME, 'board');   // kosmos#9557
  if (refused) return refused;
  const r = run(['/Run', '/TN', TASK_NAME]);
  if (!r.ok) return { ok: false, because: 'we could not start the board (' + (r.out || '').trim().split('\n')[0] + ')' };
  return { ok: true };
}

/** Remove the job entirely, and the claim with it, so a later install can
    register again from a clean slate. #2988: the watchdog goes FIRST, so no check
    can start the board between the two deletes. */
function remove(opts) {
  /* kosmos#9557: first, so a refused removal touches nothing (not the claim, not the watchdog). */
  const refused = boardTaskRefusal(TASK_NAME, BOOT_NAME, 'board');
  if (refused) return Object.assign({}, refused, { boardRemoved: false });
  const dir = anchorDirFor(opts);
  if (dir) { try { fs.unlinkSync(path.join(dir, CLAIM_NAME)); } catch { /* never claimed is ordinary */ } }
  const watchdog = removeWatchdog();
  const r = run(['/Delete', '/F', '/TN', TASK_NAME]);
  if (!r.ok && !/cannot find|does not exist/i.test(r.out || '')) {
    return { ok: false, because: 'we could not remove the board startup job (' + (r.out || '').trim().split('\n')[0] + ')', boardRemoved: false, watchdog };
  }
  if (!watchdog.ok) return { ok: false, because: watchdog.because, boardRemoved: true, watchdog };
  return { ok: true, boardRemoved: true, watchdog };
}

function claimed(opts) {
  const dir = anchorDirFor(opts);
  if (!dir) return false;
  try { return fs.existsSync(path.join(dir, CLAIM_NAME)); } catch { return false; }
}
function claim(opts) {
  const dir = anchorDirFor(opts);
  if (!dir) return;
  try { fs.writeFileSync(path.join(dir, CLAIM_NAME), new Date().toISOString() + '\n', 'utf8'); } catch { /* the task is registered either way */ }
}

/**
 * What the board should do about its own logon job at boot. Called once, from
 * server.js's run-directly block, for the reason the supervisor refresh beside it
 * gives: THE BOARD RESTARTING IS THE UPDATE, so this is the one moment that
 * happens exactly when a new install arrives and never in between.
 *
 * 🔑 IT REFRESHES, IT DOES NOT RE-IMPOSE. Five states, and only two of them
 * write:
 *   not win32 / not the bundle -> skipped; a source checkout has no login job on
 *                                 the Mac either and must not grow one here
 *   registered + enabled       -> re-register, so an install that MOVED is followed
 *   registered + disabled      -> LEFT ALONE. A person turned it off; forcing it
 *                                 back on every boot is user-hostile, which is the
 *                                 exact posture machine.js's boardAutostartCheck
 *                                 takes toward a disabled login item
 *   absent + never claimed     -> register, and record the claim
 *   absent + claimed before    -> LEFT ALONE. Kosmos put it there and it is gone,
 *                                 so somebody removed it. Report, never re-create
 * @returns {{ok:boolean, action:string, because?:string, task?:string, removeHint?:string}}
 */
function ensureInstalled(opts) {
  const o = opts || {};
  const platform = o.platform || process.platform;
  if (platform !== 'win32') {
    return { ok: true, action: 'skipped', because: 'the board only registers a Windows startup job on Windows' };
  }
  if (!bundleRoot(o)) {
    return { ok: true, action: 'skipped', because: 'this board runs from a source checkout, so nothing registers it to start at logon' };
  }
  /* win32-installer-native (round 1, finding 3): the pointer follows THIS bundle on every boot of
     a real build, whatever state the task is in. Registration stays separate below: anchoring
     re-points, it never registers, re-creates or switches on a task. */
  const anchor = anchorBundle(o);
  const task = withWatchdog(o, registerOrLeaveBoardTask(o));
  const result = anchor.ok ? task : { ...task, anchor };
  /* 🛑 #3016: either half seeing an older build means the fleet was not re-pointed
     to it. Surface it so the boot's hand-off (engine/win32handoff.js) sends the
     person to the newer copy rather than serving this older one. */
  if (anchor.downgrade || task.downgrade) return { ...result, downgrade: true };
  return result;
}

/**
 * #2988: the watchdog, registered (or refreshed) exactly when the board task was: a board task
 * switched off, removed, unreadable or left to a newer build gets no watchdog from this boot.
 *
 * 🛑 ensureInstalled RUNS BEFORE THE HAND-OFF, AND ITS SCHTASKS TIME IS BUDGETED (#2973, #2983):
 * at most two schtasks timeouts, its status read and its `/Create`. The watchdog's `/Create` gets
 * what is left of those two and is not started with under MIN_SCHTASKS_QUERY_MS left, so a slow
 * Task Scheduler costs this boot its watchdog (said in `watchdog.because`), never a slower boot.
 * The next boot tries again. A watchdog that could not be registered never changes `ok`: the
 * board task's answer is the board's.
 */
function withWatchdog(o, task) {
  /* Only a board task this boot registered or refreshed carries `installed`. */
  if (!task || !task.installed) return task;
  const { installed, started, ...rest } = task;
  const now = o.now || Date.now;
  const left = 2 * SCHTASKS_TIMEOUT_MS - (now() - started);
  if (left < MIN_SCHTASKS_QUERY_MS) {
    return { ...rest, watchdog: { ok: false, because: NO_TIME_LEFT + ', so the job that restarts the board if it stops was not registered this time' } };
  }
  const w = installWatchdog({ node: installed.node, dir: installed.dir, workingDir: o.workingDir || bundleRoot(o), env: machineEnv(o), timeoutMs: left });
  return { ...rest, watchdog: w.ok ? { ok: true, task: w.task } : { ok: false, because: w.because } };
}

/* 🛑 kosmos#9985: ONLY A BOARD WHOSE ANCHOR IS THE ACCOUNT'S OWN REGISTERS THE PERSON'S BOARD AND WATCHDOG TASKS.
   `Kosmos\board` and `Kosmos\board-watchdog` are machine-wide singletons, and their command line is built from the anchor
   the board was started with (LOCALAPPDATA, else the profile's AppData\Local). A launch with a changed LOCALAPPDATA (or
   USERPROFILE) and no AGENT_WORKFORCE_* is not #9557's sandbox, so nothing stopped it: measured on the Windows box 12-05,
   a second Kosmos.exe started that way handed off to the installed one, which inherited the environment, and its boot
   re-registered both tasks to run a test folder's engine. So the account's own anchor is read from the ACCOUNT
   (os.userInfo().homedir\AppData\Local\Kosmos\runtime, as win32job's accountHome reads it), never from the environment,
   and a boot whose anchor is not that one leaves both tasks as they are, whatever state they are in (registered,
   missing, removed). It serves from where it is: the hand-off needs a task just registered or refreshed
   (win32handoff.skipReason). A boot whose anchor IS the account's own registers and refreshes as before, so a task
   already pointed elsewhere is put back by the next ordinary boot (review 1).
   Sandboxed boards (AGENT_WORKFORCE_DATA, another AGENT_WORKFORCE_HOME) are #9557's guard's, with its own sentence.
   ⚠️ Accepted: an account whose AppData\Local really lives elsewhere (Windows redirects only Roaming AppData by policy,
   but a person can set LOCALAPPDATA in their own environment, to D:\ say) never registers the logon task or the
   watchdog, and Settings' switch refuses; the boot says why. store.js accepts the same limit for the data root.
   Fails OPEN (the rule does not apply) when the account's home cannot be read (os.userInfo throws) or no anchor
   resolves: the opposite of #9557's fail-closed rule, on purpose, because here the board in question is the
   product, and refusing would leave a person with no logon task at all on a read error.
   `o.accountHome` and `o.accountAnchorDir` are the test seams. Returns null when the board may register. */
function sameAnchor(a, b) {
  const norm = (d) => { let x = path.win32.normalize(String(d)); try { x = fs.realpathSync.native(x); } catch { /* not on disk: as written */ } return path.win32.normalize(x).replace(/[\\/]+$/, '').toLowerCase(); };
  return norm(a) === norm(b);
}
function accountAnchorDir(o) {
  /* Test seams: `accountAnchorDir` (the account's anchor itself, for a suite that keeps its anchor in a temp
     LOCALAPPDATA) or `accountHome`. The product passes neither (server.js: ensureInstalled({}), setStartAtSignIn(on)). */
  if (o && typeof o.accountAnchorDir === 'string') return o.accountAnchorDir;
  const home = o && typeof o.accountHome === 'string' ? o.accountHome : (() => { try { return os.userInfo().homedir || null; } catch { return null; } })();
  if (!home) return null;
  try { return win32anchor.anchorDir('win32', home, {}); } catch { return null; }
}
function notOwnAnchorRefusal(o, what) {
  if (win32job.sandboxAnchoredPath(BOOT_NAME, machineEnv(o)) !== null) return null;   // #9557's
  const ours = anchorDirFor(o);
  const own = accountAnchorDir(o);
  if (!ours || !own || sameAnchor(ours, own)) return null;
  return { ok: true, action: 'left-elsewhere', task: TASK_NAME, removeHint: REMOVE_HINT,
    because: 'this Kosmos was started with its startup files in ' + ours + ', not in this account\'s own ' + own
      + ', so it leaves ' + what + ' as it is and serves from here' };
}

/* The task half of ensureInstalled, for a Windows bundle (the five states above). */
function registerOrLeaveBoardTask(o) {
  /* kosmos#9985: before the status read, so a board that may not register spends no schtasks time on it. */
  const notOwn = notOwnAnchorRefusal(o, 'the job that starts the board at logon');
  if (notOwn) return notOwn;
  const started = (o.now || Date.now)();
  const st = status({ now: o.now });
  /* #2973: a job we could not read is LEFT AS IT IS. Re-registering it could switch
     back on a task the person turned off, and registering "a missing one" could
     overwrite one that is there. `ok: false`, so the boot says it could not check. */
  if (!st.known) {
    return { ok: false, action: 'unknown', task: TASK_NAME,
      because: 'we could not read the job that starts the board at logon (' + st.because + '), so Kosmos left it as it is' };
  }
  if (st.registered && st.enabled !== true) {
    return { ok: true, action: 'left-disabled', task: TASK_NAME, removeHint: REMOVE_HINT,
      because: 'the job that starts the board at logon is switched off, so Kosmos will not come back on its own after a restart' };
  }
  if (!st.registered && claimed(o)) {
    return { ok: false, action: 'left-removed', task: TASK_NAME,
      because: 'the job that started the board at logon was removed, so Kosmos will not come back on its own after a restart' };
  }
  /* The switch the task has, carried into its new definition (see taskXml). Here it is
     always on or absent; passing the read keeps that true by construction. */
  const r = install({ ...o, workingDir: o.workingDir || bundleRoot(o), enabled: st.registered ? st.enabled : undefined });
  if (!r.ok) return { ok: false, action: 'failed', because: r.because };
  /* 🛑 #3016: an older build. install neither registered nor refreshed the task
     (it left the newer one alone), so this is NOT a task to hand off to; do not
     claim, and report the downgrade for the boot's hand-off decision. */
  if (r.downgrade) {
    return { ok: true, action: 'left-newer', downgrade: true, keptEngine: r.keptEngine, task: TASK_NAME,
      because: 'a newer version of Kosmos is already installed, so this older copy did not take over the fleet' };
  }
  if (!st.registered) claim(o);
  return { ok: true, action: st.registered ? 'refreshed' : 'registered', task: TASK_NAME, removeHint: REMOVE_HINT,
    installed: { node: r.node, dir: r.dir }, started };
}

/**
 * Bounce the board: end it, wait for it to actually be gone, start it again.
 *
 * 🛑 THE SEQUENCE CANNOT RUN IN THE BOARD, because its first step kills the
 * board. So this spawns a DETACHED helper that outlives its own parent and drives
 * the three steps from outside -- the same shape `kosmosRestart` in
 * engine/boardrestart.js already uses on the Mac for #2454's installed board, and
 * for the identical reason.
 *
 * 🛑 AND THE ORDER IS END, THEN WAIT, THEN RUN, WITH THE WAIT LOAD-BEARING.
 * Measured 2026-09-09: after `/End` the board's listening port stayed bound for
 * roughly a second. `/Run` inside that second produces a board that dies on
 * EADDRINUSE -- server.js's own single-instance guard doing its job, and leaving
 * nothing behind. The wait is what turns two-boards-or-none into exactly one.
 *
 * ⚠️ REFUSES UNLESS THIS BOARD IS THE TASK'S BOARD. Ending a task that is not
 * running this process stops nothing, and `/Run` would then start a SECOND board
 * that immediately dies on the port -- a restart that reported success and did
 * nothing. `startedByTask` is the proof; every other case is somebody else's
 * board to restart by hand.
 */
function restart(opts) {
  const o = opts || {};
  /* #2628: the launch env. It carries the task marker (the boot shim sets it before
     server.js loads), and its anchor dir is the machine one a restart logs into. */
  const env = machineEnv(o);
  if (!startedByTask(env)) {
    return { ok: false, because: 'this board was not started by its Windows logon job, so stopping it would not bring it back' };
  }
  const st = status();
  /* #2973: never end a board on a job we could not read -- it may be one that cannot
     bring the board back. */
  if (!st.known) {
    return { ok: false, because: 'we could not read the board\'s Windows logon job (' + st.because + '), so we did not stop the board; restart it by hand' };
  }
  if (!st.registered) {
    return { ok: false, because: 'there is no Windows logon job for the board, so stopping it would not bring it back' };
  }
  if (st.enabled !== true) {
    return { ok: false, because: 'the board\'s Windows logon job is switched off, so stopping it would not bring it back' };
  }
  /* The helper confirms the board came back by asking the port who is answering (see
     restartHelperMain), so it needs THIS board's port -- the one the task's board
     serves on, since this board is the task's. Without one it could never confirm. */
  const port = Number(o.port);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    return { ok: false, because: 'we could not tell which port this board serves on, so we could not check it came back; restart it by hand' };
  }
  const dir = anchorDirFor({ ...o, env });
  const logAt = o.log || path.join(dir || os.tmpdir(), 'board-restart.log');
  let child;
  try {
    /* The anchored node, not `process.execPath`: during an update the extract
       tree is exactly what is being replaced, and this helper has to outlive it.
       The helper SCRIPT is this file, wherever it currently lives -- transient by
       nature (it finishes in seconds) and fully loaded into memory the moment it
       starts, so a tree replaced underneath it does not matter. */
    child = spawner(o.node || process.execPath, [o.helper || __filename, HELPER_FLAG, String(o.pid || process.pid), logAt, String(port)],
      { detached: true, stdio: 'ignore', windowsHide: true });
  } catch (e) {
    return { ok: false, because: 'could not start the board restart: ' + String((e && e.message) || e) };
  }
  /* 🛑 spawn signals ENOENT / EACCES asynchronously, not by throwing, and with no
     listener that becomes an uncaught exception -- which would kill the very
     board this is trying to preserve. boardrestart.js's wireChild note states the
     whole case; this is the same hazard on the same kind of child. */
  if (child && typeof child.on === 'function') {
    child.on('error', (err) => {
      try { process.stderr.write('Kosmos board restart could not start: ' + String((err && err.message) || err) + '\n'); } catch { /* stderr gone with the dying process */ }
    });
  }
  if (child && typeof child.unref === 'function') child.unref();
  return { ok: true, log: logAt };
}

/** Is that pid still on this machine? `kill(pid, 0)` sends no signal; ESRCH is
    "gone", and anything else (EPERM on a process we may not touch) is "still
    there" -- fail toward waiting, never toward starting a second board. */
function pidGone(pid) {
  /* One reading of "is that pid still here", shared with the parent watch that
     lets the board leave when /End kills its headless host. */
  return !require('./win32orphan').pidAlive(pid);
}

/**
 * The detached half. Runs OUTSIDE the board, so it may take its time.
 *
 * It writes a transcript, because its stdio is `ignore` (a detached child of a
 * process that is about to die has nowhere else to speak) and "the board did not
 * come back" is precisely the question somebody will need answered afterwards.
 */
async function restartHelperMain(argv, deps) {
  const d = deps || {};
  const pid = Number(argv[0]);
  const logAt = argv[1];
  const port = Number(argv[2]);
  const sleep = d.sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
  const gone = d.pidGone || pidGone;
  /* The hand-off's identity probe, reused rather than copied (one derivation). */
  const probe = d.probe || ((p) => require('./win32handoff').probeBoard(p));
  const now = d.now || (() => Date.now());
  const t0 = now();
  const lines = [];
  const say = (s) => {
    lines.push(String(now() - t0).padStart(6) + 'ms  ' + s);
    try { fs.writeFileSync(logAt, lines.join('\n') + '\n', 'utf8'); } catch { /* the restart matters more than its log */ }
  };

  say('restarting the board (task ' + TASK_NAME + ', board pid ' + pid + ', port ' + port + ')');
  const e = end();
  say('end: ' + (e.ok ? 'ok' : e.because));

  let waited = 0;
  while (!gone(pid) && waited < 30000) { await sleep(200); waited += 200; }
  if (!gone(pid)) {
    /* Start anyway. The board that is still there keeps serving, and the one this
       starts dies honestly on the port -- strictly better than deciding on our own
       that there should be no board. */
    say('the old board (pid ' + pid + ') was still running after 30s; starting one anyway');
  } else {
    say('the old board is gone after ' + waited + 'ms');
  }

  /* ⚠️ A SETTLE AFTER THE PROCESS EXITS, MEASURED RATHER THAN GUESSED. The port
     outlived `/End` by about a second on this box, and the process going is not
     the same instant as the socket closing. */
  await sleep(1000);

  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const r = runNow();
    say('run attempt ' + attempt + ': ' + (r.ok ? 'issued' : r.because));
    /* `/Run` reporting success is not proof (see taskXml). 🛑 #2973: NOR IS THE TASK'S
       STATUS WORD, which this used to wait for: it is translated, so a German Windows
       never saw "Running" and logged a dead board over one that was serving. The
       question is whether a board is serving again, so ask the port: the old board is
       gone AND something answers with the Kosmos board identity header. */
    let up = 0;
    while (up < 12000) {
      if (gone(pid)) {
        let answer = null;
        try { answer = await probe(port); } catch { answer = null; }
        if (answer && answer.answering && answer.identity) {
          say('a board is answering on port ' + port + ' again (' + answer.identity + ')');
          return { ok: true, attempts: attempt };
        }
      }
      await sleep(500); up += 500;
    }
    say('attempt ' + attempt + ' did not leave a board answering on port ' + port);
  }
  if (!gone(pid)) {
    say('the old board (pid ' + pid + ') never stopped, so it is still the one serving; no new board could start beside it.');
    return { ok: false };
  }
  say('THE BOARD DID NOT COME BACK. Start it from ' + TASK_NAME + ' in Task Scheduler, or run Kosmos again.');
  return { ok: false };
}

/**
 * What a screen should say about the board's logon job. Machine facts only, in
 * the shape engine/machine.js's checks consume; no user-facing copy here.
 */
function describe(opts) {
  const o = opts || {};
  const platform = o.platform || process.platform;
  if (platform !== 'win32') return null;
  /* A board running from inside the updater's folder is neither "from source" nor the install's own:
     null, which machine.js renders as "we could not check". */
  if (runningFromUpdateWork(o)) return null;
  const bundle = bundleRoot(o);
  const st = status();
  /* #2973: a bundle whose job we could not read is not "missing" or "switched off".
     null is what machine.js already renders as "we could not check". */
  if (bundle && !st.known) return null;
  return {
    task: TASK_NAME,
    bundle: Boolean(bundle),
    registered: Boolean(st.registered),
    enabled: st.registered ? st.enabled !== false : false,
    /* #2973: describe runs INSIDE a board, which knows whether its task started it; that
       is the task's board running, without asking Task Scheduler (whose running state
       cannot be read reliably; see taskRunning). A hand-started board reads false: the
       task is not what serves this board. */
    running: startedByTask(machineEnv(o)),
    claimed: claimed(o),
    removeHint: REMOVE_HINT,
  };
}

module.exports = {
  TASK_NAME, MARKER_ENV, BOOT_NAME, BOOT_JS, bootJsFor, CLAIM_NAME, REMOVE_HINT, HELPER_FLAG, SCHTASKS_TIMEOUT_MS,
  /* #2988: WATCHDOG_TASK_NAME and removeWatchdog are the uninstall's; WATCH_NAME, WATCH_JS and
     watchdogTaskXml mirror BOOT_NAME, BOOT_JS and taskXml (the definitions a suite runs and reads). */
  WATCHDOG_TASK_NAME, WATCH_NAME, WATCH_JS,
  setSandboxGuard /* kosmos#9557 */,
  taskExec, taskXml, watchdogTaskXml, bundleRoot, runningFromUpdateWork, anchorBundle, install, ensureInstalled, status, describe,
  watchdogPresence /* kosmos#11825 */,
  disable, enable, setStartAtSignIn, ensureWatchdog, end, runNow, remove, removeWatchdog, restart, startedByTask,
  claimed, claim, restartHelperMain, pidGone,
  setRunner, setAnchorer, setSpawner,
};

/* The detached half, invoked as `node engine/win32board.js --kosmos-board-restart
   <pid> <log>`. Guarded on being the main module for the reason server.js states
   about its own boot block: requiring this file must never restart a board. */
if (require.main === module && process.argv[2] === HELPER_FLAG) {
  restartHelperMain(process.argv.slice(3)).then((r) => process.exit(r && r.ok ? 0 : 1));
}
