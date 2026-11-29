'use strict';

/**
 * The file an agent reads to know what it is for.
 *
 * Every agent has one, at `~/work/workers/<agent>/CLAUDE.md`. It is the first
 * thing the agent reads when it starts, and it is how you tell it what its job
 * is. Today those files exist and are effectively invisible: they live on the
 * machine and nothing surfaces them.
 *
 * ⚠️ **This is the most powerful write in the product.** It is not an avatar.
 * It changes how a live agent behaves the next time it starts, so every write
 * here is guarded harder than anything else in the codebase.
 *
 * ⚠️ **And it comes with a trap.** The file is read ONCE, at session start.
 * Editing it does not change a running agent -- only a restart re-reads it
 * (compact and clear do not). So a screen that saves the text and shows it back
 * is asserting something untrue: the agent is still running on what it read at
 * boot.
 *
 * A toast on save does not fix that. It is gone the moment you navigate away,
 * and it says nothing when the file is edited outside the app. So staleness is
 * derived as a STATE, from the file's modification time against the session's
 * start time, and it stays true no matter how the edit happened.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const store = require('./store');
const { transcriptForSession, sessionStartedAtFromTmux } = require('./status');
const workerfile = require('./workerfile');
const { refuseSymlinkTarget, flushOrThrow, syncDir } = require('./securewrite');

/* The backup write's symlink guard, kept behind a seam (#1777 item 3). `O_NOFOLLOW` is
   UNDEFINED on win32 and `X | undefined === X`, so the flag alone would silently vanish on the
   platform we ship to. The protection there is `refuseSymlinkTarget`, an lstat hand check that
   runs on every platform; the kernel flag is the atomic half where it exists. The seam lets a
   test drop the kernel flag, which is the only way a Mac can see that the hand check is doing
   the work: with the flag present, the kernel refuses first and deleting the call is silent. */
const KERNEL_NOFOLLOW = fs.constants.O_NOFOLLOW;
let NOFOLLOW = KERNEL_NOFOLLOW;
/** Test only: simulate a platform without O_NOFOLLOW (win32). Pass nothing to restore. */
function _setNofollowForTest(v) { NOFOLLOW = arguments.length ? v : KERNEL_NOFOLLOW; }

/**
 * Where worker instruction files live.
 *
 * Containment is asserted on the name (`fileFor`), on the worker directory
 * (`dirEscapes`) and on the file itself (`lstat` in `read`), because each one
 * alone leaves a route out: the assertion in `fileFor` only ever sees the final
 * component, so a linked DIRECTORY escaped it for a while.
 *
 * `AGENT_WORKFORCE_WORKERS` relocates it, which is what lets the tests exercise
 * the real read and write paths against a temp directory instead of an actual
 * agent's instructions. Read once at load, so a test sets it before requiring.
 */
/* 🛑 A FUNCTION, NOT A CONST (#1432). Frozen at require time this read past
   the sandbox seam: a caller setting the seam AFTER requiring this module
   operated on the operator's real machine while believing it was sandboxed.
   Measured in this class: `accounts.list()` returned four of the operator's
   real accounts against an empty fixture (#1419), and `delete-leftover`'s
   TRASH() resolved to the operator's real ~/.Trash (#1432). */
/* #1780: the homedir fallback honours `AGENT_WORKFORCE_HOME` too, so this stays consistent
   with create.workersDir() under a HOME-only sandbox. AGENT_WORKFORCE_WORKERS still wins. */
function rootDir() { return process.env.AGENT_WORKFORCE_WORKERS || path.join(process.env.AGENT_WORKFORCE_HOME || os.homedir(), 'work', 'workers'); }

// The claude/default brief name. Since #2245 this no longer drives `fileFor`
// (which chooses per-runner via `create.briefFilename`); it survives as the
// export and the traversal-test anchors, both of which resolve the claude
// default. Not the single source of the brief filename any more.
const FILENAME = 'CLAUDE.md';

/**
 * Ceiling on an instruction file we will read or write.
 *
 * Shared with `workerfile`, which enforces it on the read side for every reader
 * of the workers directory, not just this one.
 */
const MAX_BYTES = workerfile.MAX_BYTES;

/**
 * Floor, because an EMPTY instruction file is an agent with no idea what it is
 * for. Refusing is better than saving one: an agent that boots with nothing is
 * a worse outcome than an edit that did not take.
 */
const MIN_CHARS = 20;

/**
 * Every staleness state a renderer can be handed. Four, not three.
 *
 * 🛑 `TOLD` IS NOT PRODUCED HERE, AND LISTING IT ANYWAY IS THE POINT (#1213).
 * `projects.toldOverride` rewrites a `stale` verdict into `told` on its way to
 * the screen, so `told` is a value this module never returns and every consumer
 * of this module's verdict can receive. It was added as a bare string literal
 * in `engine/projects.js` and never reached this list, which is why nothing --
 * no test, no reader, no exhaustiveness check -- could notice that two
 * renderers had no branch for it. A state whose name lives in one file and
 * whose consumers read another has no way of being found.
 *
 * ⚠️ THE COST WAS NOT A MISSING BRANCH, IT WAS WHICH BRANCH IT FELL INTO. Both
 * renderers test `=== 'stale'` and fall through on everything else, and the
 * fallthrough is the `unknown` arm: "This might not be what the agent is
 * actually running." So a state added specifically to SUPPRESS an unnecessary
 * alarm rendered as the loudest alarm in the app, with no remedy attached.
 * Josh photographed it on 2026-08-27.
 *
 * 🔑 SO THE RULE THE GUARD ENFORCES IS EXHAUSTIVENESS, NOT CORRECTNESS. A
 * fifth state added tomorrow will fail `web.told-banner.test.js` until it is
 * given a branch by hand. That test reads THIS object, so extending the
 * vocabulary here is what arms it; adding a state anywhere else leaves the
 * guard blind exactly as it was blind to this one.
 */
const STALENESS = {
  CURRENT: 'current',
  STALE: 'stale',
  UNKNOWN: 'unknown',
  /* Written by `projects.toldOverride`, never by this module. It means: the
     file changed after the agent booted AND Kosmos delivered the change to the
     agent's screen. It knows. There is nothing for a person to do. */
  TOLD: 'told',
};

/**
 * The instruction file for one agent, or null if the name is unusable.
 *
 * ONE derivation, used by both the read and the write path. The commitment
 * store shipped three separate `path.join` calls for its record path, which let
 * a traversal test pass against a build whose real read and write used
 * something else entirely. Every caller here goes through this function, and
 * the containment assertion below is the only thing that decides.
 */
function fileFor(agent) {
  let key;
  try {
    key = store.safeKey(agent);
  } catch {
    return null;
  }
  /* Through `create.workerDir`, so a connected agent's own folder is used and an
     ordinary one is unchanged. `safeKey` still sanitises the name first: the
     folder may now come from a record, and the NAME must still never be able to
     build a path of its own. */
  /* #2245: the brief FILENAME is runner-aware -- a codex agent boots from
     AGENTS.md, a claude agent from CLAUDE.md -- chosen from the RECORDED runner.
     #2250: via `create.recordedRunner`, which reads the plist first (never a live
     pane) and falls back to the profile's `provider` when `readJob` refuses the
     name (NAME_RE, its plist arg is a path) -- so a CONNECTED codex agent whose
     name fails NAME_RE lands its block in AGENTS.md rather than CLAUDE.md. It
     defaults to CLAUDE.md for any agent with neither. Only the filename changes;
     the containment guard below is unchanged, so a codex agent's block lands in
     the file it actually reads without loosening the path check. */
  const create = require('./create');
  const fname = create.briefFilename(create.recordedRunner(agent));
  const file = path.join(create.workerDir(key), fname);

  // Belt to safeKey's braces, and NOT load-bearing today: safeKey already
  // strips separators, so this cannot currently fail and removing it leaves the
  // suite green. It stays because the consequence of safeKey ever changing is a
  // path-traversal WRITE to an arbitrary file, and that is worth a line.
  // Declared as untested rather than left to look like coverage.
  /* ⚠️ THE PREFIX ASSERTION MOVED WITH THE ROOT. It used to prove the file was
     inside the shared workers directory, which is no longer true of every agent;
     it now proves the file is inside the folder we resolved for this agent,
     which is the same guarantee against a name that tries to build its own path.
     Declared untested for the same reason it always was: `safeKey` strips
     separators, so this cannot currently fail. */
  const dir = create.workerDir(key);
  if (!file.startsWith(dir + path.sep)) return null;
  return file;
}

const { dirEscapes } = workerfile;

/**
 * The name as the session REGISTRY knows it.
 *
 * Deliberately not `safeKey`, and the difference matters. `safeKey` exists to
 * make a name safe to use as a path segment under a directory we own, and it
 * does that by TRANSFORMING: lowercasing, then dropping every character outside
 * `[a-z0-9_-]`. The registry is not a path we own. It is an identity lookup
 * keyed on the tmux session name verbatim (`status.js` builds
 * `<name>-discord_0.0.json` straight from it), so transforming the name asks
 * for a file that does not exist, `sessionStartedAt` returns null, and
 * staleness reads `unknown` forever for any agent whose session name carries a
 * capital, a dot or a space. Fail-safe, and silently wrong.
 *
 * So this VALIDATES instead of transforming: anything that could walk out of
 * the registry directory is refused outright, and everything else passes
 * through byte for byte. Two derivations of "the name" is the shape that hides
 * bugs, so the reason they differ is written down rather than left to be
 * rediscovered.
 */
function registryKey(agent) {
  const name = String(agent == null ? '' : agent);
  if (!name || name === '.' || name === '..') return null;
  if (/[/\\\0]/.test(name) || name.includes('..')) return null;
  return name;
}

/**
 * When this agent's current session started.
 *
 * 🛑 TMUX FIRST, AND THE NAME OF THIS FUNCTION USED TO BE A LIE. It read the
 * birth time of the agent's transcript, and a live Claude session HAS NO
 * TRANSCRIPT until somebody speaks to it. Worse, the lookup it used falls back
 * to the newest file in the agent's folder when the current session has none --
 * so a restarted, unspoken agent reported the PREVIOUS session's start, every
 * edit stayed newer than it, and the notice said "running on older
 * instructions" with a Restart button that could not clear it. Only saying
 * hello could, because that is what creates the new file. Josh pressed it three
 * times on 2026-08-22 and reported that nothing happened. The restarts had all
 * worked (found by Splinter, confirmed in the code, ruled with Mona Lisa).
 *
 * 🔑 THE THREE SOURCES, IN THIS ORDER, AND THE ORDER IS THE FIX:
 *
 *   1. tmux's own `session_created`. A reading of when this session began,
 *      true for an agent that has never said a word, which is every agent
 *      somebody just made.
 *   2. the transcript for THIS session id, when tmux cannot be reached. Its
 *      birth time was checked against the first entry's timestamp and matches.
 *      The folder fallback is deliberately not used here: see
 *      `transcriptForSession`.
 *   3. nothing, which is `unknown` -- "we cannot tell when this agent last
 *      started" -- and never "not stale".
 *
 * ⚠️ WHY NOT A RECORD OF OUR OWN. Kosmos knows when IT restarted an agent, and
 * that was the obvious third source. It is wrong in the dangerous direction:
 * launchd also restarts agents, at every login, and Kosmos never sees those --
 * so the record would be older than the truth and would produce exactly the
 * false "running on older instructions" this change removes. tmux sees every
 * start, whoever caused it.
 */
function sessionStartedAt(agent, exactSession) {
  const name = registryKey(agent);
  if (!name) return null;

  /* The session name, in the same order of preference `sessionIdsFor` uses when
     the caller has only an agent name: the suffixed spelling first. */
  const sessions = exactSession ? [exactSession] : [`${name}-discord`, name];
  for (const session of sessions) {
    let at = null;
    try { at = sessionStartedAtFromTmux(session); } catch { at = null; }
    if (at) return at;
  }

  let file;
  try {
    file = transcriptForSession(name, exactSession);
  } catch {
    return null;
  }
  if (!file) return null;

  try {
    const { birthtime } = fs.statSync(file);
    // ⚠️ `birthtime` is reliable on macOS and can come back as the epoch on
    // some Linux filesystems. Treat a zero as unknown rather than as 1970,
    // which would make every agent look freshly started and every file look
    // stale.
    const at = birthtime && birthtime.getTime();
    return at && at > 0 ? at : null;
  } catch {
    return null;
  }
}

/**
 * A timestamp as an ISO string, or null if it is not one we can render.
 *
 * `new Date(NaN).toISOString()` throws a RangeError, and `staleness` runs once
 * per agent inside the status handler, so one throw answers 500 for the whole
 * board.
 *
 * Belt to the caller's braces, and NOT load-bearing today: `staleness` refuses
 * an unusable `editedAt` before it gets here, and `sessionStartedAt` only ever
 * returns null or a positive number, so no NaN can currently reach this and
 * replacing the body with a bare `toISOString()` leaves the suite green.
 * Declared as untested rather than left to look like coverage, the same as the
 * containment assertion in `fileFor`.
 */
function iso(ms) {
  const d = new Date(ms);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/**
 * Everything the FILE itself can tell us, decided exactly once.
 *
 * ⚠️ This exists because the same question was being answered in three places
 * and they drifted. `read` refused a file for four separate reasons (a linked
 * worker folder, not a regular file or over the ceiling, unopenable, not valid
 * UTF-8); `staleness` checked only the second of those. So an agent whose
 * instruction file the app had decided it could not read at all still got a
 * confident verdict on its card, and with a back-dated file that verdict was
 * `current`: a positive claim of health, plus a disclosed timestamp, about a
 * file we cannot read. Measured, not theorised.
 *
 * The rule this codebase is built on is that something we cannot assess must
 * not render as fine, and a second derivation of "can we read this" is how that
 * rule got broken while every individual guard looked right.
 *
 * `ok: false` always carries a `because` that is safe to show a person.
 */
function inspect(agent) {
  const file = fileFor(agent);
  if (!file) return { file: null, ok: false, because: 'that is not a name we can look up' };

  // Every filesystem-level refusal comes from the shared reader, so this module
  // and `status.readIdentity` cannot disagree about what is safe to read. They
  // did, twice: the directory check landed here first, then the file check.
  /* 🔑 THE AGENT'S OWN FOLDER IS THE ROOT, not the shared workers directory.
     Narrower than before for an ordinary agent -- its file can no longer be
     contained by a sibling's folder -- and it is what lets a connected agent,
     whose folder is wherever its owner put it, be read at all. `create.workerDir`
     is the one place that decides where an agent lives. */
  const got = workerfile.readWorkerFile(file, path.dirname(file));
  if (!got.ok) return { file, stat: got.stat, ok: false, missing: got.missing, because: got.because };

  // ⚠️ Refuse anything that would not survive being handed back. The editor
  // round-trips through a UTF-8 string, so a file containing invalid bytes came
  // back with every one replaced by U+FFFD: opening it and pressing Save
  // rewrote it lossily and reported "Saved." Measured at 50 bytes in, 52 out.
  //
  // This one is specific to editing, so it stays here rather than in the shared
  // reader: `readIdentity` only parses a name out of the first few kilobytes
  // and has no reason to refuse a file it can read perfectly well.
  const text = got.buf.toString('utf8');
  if (!Buffer.from(text, 'utf8').equals(got.buf)) {
    return {
      file,
      stat: got.stat,
      ok: false,
      because: 'its instruction file is not UTF-8 text, so editing it here would corrupt it',
    };
  }

  return { file, stat: got.stat, buf: got.buf, text, ok: true };
}

/**
 * Is this agent running on instructions that have since been edited?
 *
 * Three states, and `unknown` is the default for anything not positively
 * established. The rule this codebase is built on applies here as much as
 * anywhere: **an agent we cannot assess must not render as fine.**
 *
 * ⚠️ Never throws, and that is load-bearing rather than incidental: the status
 * route calls this once per agent, so a single throw answers 500 for the entire
 * board. There is a test named for it.
 *
 * `seen` lets a caller that has already inspected the file pass it in, so `read`
 * does not do the work twice.
 */
function staleness(agent, seen, exactSession) {
  const file = seen || inspect(agent);
  if (!file.ok) {
    // ⚠️ Carries `editable`, because the status poll is the ONLY instruction
    // signal an open panel gets and it could not otherwise tell "there is no
    // file yet" from "there is a file we refuse to show". Both arrive here as
    // `unknown` with no version, so a panel that disabled the editor on that
    // basis also disabled it for an agent whose first instruction file has not
    // been written, which is the one case the create path exists for.
    return {
      state: STALENESS.UNKNOWN,
      wroteBy: null,
      because: file.because,
      editable: file.missing === true,
      // ⚠️ `absent` here too, matching `read`. It was omitted, so a panel open
      // on an agent whose file was then DELETED never heard about it: the
      // comparison needs a version on both sides and short-circuited on
      // `undefined`. `ABSENT` was defined as "a real version rather than the
      // absence of one" precisely so that "there was a file and now there is
      // not" compares unequal like any other change; that held on the read
      // path and was dropped on the poll path.
      version: file.missing === true ? ABSENT : UNREADABLE,
    };
  }

  const editedAt = file.stat.mtime.getTime();

  // The CONTENT version, on every answer that has a readable file, so a caller
  // polling this can tell a real edit from a touched timestamp. It was on the
  // fully-compared path only, so any agent whose session start we cannot
  // resolve carried no version at all and the panel silently fell back to
  // announcing nothing.
  const version = versionOf(true, file.buf);
  // A readable file is always editable; the browser keys on this field alone.
  const editable = true;

  // An mtime can arrive as NaN, and on some filesystems as the epoch. Both stop
  // here so the answer says which kind of not-knowing it is, and so we do not
  // report `editedAt: 1970-01-01` as though it were a real edit time.
  //
  // ⚠️ What this does NOT do, corrected after a reviewer checked it: neither
  // value would otherwise resolve to `current`. `compare` tests `!editedAt`
  // first and both NaN and 0 are falsy, so both already land on `unknown` by a
  // different route. An earlier version of this comment claimed the guard
  // prevented an agent being shown as running on instructions we could not
  // date. It does not, and a guard documented as preventing a failure it cannot
  // prevent is the same defect as a test that pins nothing.
  if (!Number.isFinite(editedAt) || editedAt <= 0) {
    return {
      state: STALENESS.UNKNOWN,
      wroteBy: null,
      editable,
      version,
      because: 'we cannot tell when its instruction file was last edited',
    };
  }

  const startedAt = sessionStartedAt(agent, exactSession);
  if (!startedAt) {
    return {
      state: STALENESS.UNKNOWN,
      wroteBy: null,
      editedAt: iso(editedAt),
      version,
      editable,
      because: 'we cannot tell when this agent last started',
    };
  }

  return {
    ...compare(editedAt, startedAt),
    editedAt: iso(editedAt),
    startedAt: iso(startedAt),
    version,
    editable,
    // Who made the edit the marker is about, or null when nobody said (#323).
    wroteBy: wroteBy(agent, editedAt),
  };
}

/**
 * The whole decision, as a pure function of two timestamps.
 *
 * Separated so it can be tested exhaustively without a live fleet, a real
 * transcript, or touching an actual agent's instructions. The interesting cases
 * are the ones that are not a simple greater-than: a missing timestamp on
 * either side has to be `unknown`, never `current`, or an agent we cannot
 * assess renders as fine.
 */
function compare(editedAt, startedAt) {
  if (!editedAt || !startedAt) {
    return { state: STALENESS.UNKNOWN, because: 'we cannot tell when this agent last started' };
  }
  /**
   * 🛑 BOTH FLOORED TO WHOLE SECONDS, BECAUSE ONE CLOCK HAS NO FRACTION. A file's
   * mtime carries milliseconds; tmux's `session_created` is whole seconds. So a
   * file written 500ms before its session started reads as 500ms AFTER it once
   * the session's time is truncated -- and creation writes the instructions and
   * starts the session within the same second, every time.
   *
   * ⚠️ SO EVERY BRAND-NEW AGENT WAS BORN STALE. Josh, 2026-08-22, one minute
   * after making one: "I literally just created this agent a minute ago so I
   * don't know why I'm getting the issue there." It arrived on the screen with
   * "Running on older instructions" and a Restart button, on an agent whose
   * instructions had never been edited by anybody.
   *
   * 📌 THE COST OF THE FIX IS AN EDIT MADE INSIDE THE SAME SECOND AS A START,
   * which reads as current for up to one second. Against a false "older
   * instructions" on the first screen of every agent anybody makes, that is not
   * a close call. The comparison is only ever as fine as its coarser clock, and
   * pretending otherwise is what produced the fault.
   */
  const sec = (ms) => Math.floor(ms / 1000);
  return sec(editedAt) > sec(startedAt)
    ? {
      state: STALENESS.STALE,
      because: 'the file has been edited since this agent started, and only a restart re-reads it',
    }
    : {
      state: STALENESS.CURRENT,
      because: 'this agent started after the file was last edited',
    };
}

/**
 * Which version of the file the editor was shown.
 *
 * ⚠️ A hash of the BYTES, deliberately not the mtime. The first version of the
 * changed-since-read guard compared mtimes, and that was wrong twice over:
 *
 *   1. **It had nothing to compare on the create path.** A file that did not
 *      exist when the panel opened has no mtime, so a save carried no version,
 *      the guard skipped itself, and a CLAUDE.md the agent wrote in the
 *      meantime was destroyed without warning. That is the exact failure the
 *      guard was added to prevent, still live for the one case where the panel
 *      says "there is no instruction file for this one yet".
 *   2. **An mtime is not a version.** Anything that restores timestamps
 *      (`rsync --times`, `git checkout`, a Time Machine restore) changes the
 *      bytes while leaving the mtime alone, and a volume with one-second
 *      granularity loses the distinction on its own.
 *
 * A hash has neither problem, and `absent` is a real version rather than the
 * absence of one, so "there was no file and now there is" compares unequal like
 * any other change. `sha256` from the standard library: no dependency.
 *
 * ⚠️ Hashes the raw BYTES, not the decoded string. Decoding first maps every
 * invalid byte to U+FFFD, so two genuinely different files hashed the SAME:
 * `You are Ren\xE9` and `You are Ren\xFF` produced one hash, and a save against
 * the first overwrote the second. Measured before the fix.
 *
 * NOT load-bearing today, and declared rather than implied: `read` now refuses
 * to show any file that does not round-trip through UTF-8, so everything that
 * reaches here is byte-identical to its own decoding and hashing the string
 * instead leaves the suite green. It stays because the two guards protect
 * against different mistakes, and the one that is currently redundant is the
 * one that would matter if the other were ever relaxed.
 */
const ABSENT = 'absent';

/**
 * The version of a file that EXISTS but which we refuse to show.
 *
 * ⚠️ Deliberately not `absent`, which is what it used to be. `absent` means
 * "there is no file", and a caller that echoed it back got
 * `now === expected === 'absent'`, so the changed-since-read guard passed and
 * only the refuse-to-clobber guard stood between that and a write. One token
 * meaning two different things, in the module whose thesis is that one fact
 * must not have two derivations.
 *
 * Never equal to any hash and never equal to `absent`, so it can only ever
 * compare unequal, which is the correct answer for a file we cannot read.
 */
const UNREADABLE = 'unreadable';

function versionOf(exists, buf) {
  if (!exists) return ABSENT;
  return `sha256:${crypto.createHash('sha256').update(buf).digest('hex')}`;
}

/**
 * Read an agent's instructions.
 *
 * Never throws. `staleness` is what the status route calls once per agent, and
 * this is reached from the single-agent GET and from `write`. Both have to hold
 * the guarantee, because a throw from either answers 500 rather than showing
 * one agent as unreadable.
 *
 * Every refusal comes from `inspect`, so this and `staleness` cannot disagree
 * about whether a file can be read. They did, and the card claimed an agent was
 * `current` while the panel said it could not read the file at all.
 */
function read(agent, exactSession, opts) {
  const seen = inspect(agent);
  /* kosmos#6183: a writer that wants only the text and its version (communityblock.tellAgent, run inside every restart)
     passes { staleness: false }: staleness asks tmux when the session began, synchronously, which held the board's
     thread during an account move's async restart on Linux (measured live, tools/test-linux-restart-async-live-6183.sh).
     Its answer then carries staleness: null. Everyone else gets it as before. */
  const stale = () => (opts && opts.staleness === false ? null : staleness(agent, seen, exactSession));

  if (!seen.ok) {
    return {
      exists: false,
      // ⚠️ `editable` is a STRUCTURED answer to "can this be saved", because the
      // screen was deciding it by regex-matching this module's English prose.
      // Rewording a sentence would silently have removed the ability to write a
      // first instruction file, which is the same two-derivations-of-one-fact
      // problem as the blocker above, moved into the browser.
      //
      // NOT pinned by a test, and declared rather than implied: the whole value
      // of the structured field is robustness to FUTURE rewording, and swapping
      // it back to a regex over `because` produces identical answers for every
      // case that exists today, so no mutation can tell them apart. What a test
      // can catch is a reword breaking it, and that test would have to do the
      // rewording. Listed green in the plan's table for the same reason.
      editable: seen.missing === true,
      // `absent` ONLY when there really is no file. Anything else that cannot
      // be shown gets a token that can never match, so echoing it back cannot
      // satisfy the changed-since-read guard.
      version: seen.missing === true ? ABSENT : UNREADABLE,
      path: seen.file,
      /* #4406: a missing file is the one case where the kept previous version matters most, so say it is there. */
      hasPrevious: seen.missing === true && !!seen.file && (() => {
        try { return fs.lstatSync(`${seen.file}.previous`).isFile(); } catch { return false; }
      })(),
      text: '',
      because: seen.because,
      staleness: stale(),
    };
  }

  return {
    exists: true,
    editable: true,
    path: seen.file,
    text: seen.text,
    version: versionOf(true, seen.buf),
    // Whether there is a version to go back to. The screen says so; bytes on
    // disk nobody is told about are half a safety net.
    //
    // A REGULAR FILE, not merely something at that path: `existsSync` is true
    // for a directory, so a directory planted there had the panel promising a
    // kept version that was an empty folder.
    hasPrevious: (() => {
      try { return fs.lstatSync(`${seen.file}.previous`).isFile(); } catch { return false; }
    })(),
    // `editedAt` is reported for display only. The changed-since-read guard
    // keys on `version` above, NOT on this: an mtime is not a version.
    editedAt: iso(seen.stat.mtime.getTime()),
    staleness: stale(),
  };
}

/**
 * #4406: the version kept beside an agent's instruction file (`<file>.previous`, written by every `write`),
 * for the Instructions tab to put back in the box. Read through the same shared reader as the file itself,
 * so the same symlink, containment and size refusals apply, and UTF-8 checked as `inspect` does. Writes
 * nothing: putting it back is the person's own Save. Never throws.
 */
function readPrevious(agent) {
  try {
    const file = fileFor(agent);
    if (!file) return { exists: false, text: '', because: 'that is not a name we can look up' };
    const got = workerfile.readWorkerFile(`${file}.previous`, path.dirname(file));
    if (!got.ok) {
      return { exists: false, text: '', because: got.missing ? 'there is no previous version kept' : 'the previous version is not a file this screen can read' };
    }
    const text = got.buf.toString('utf8');
    if (!Buffer.from(text, 'utf8').equals(got.buf)) {
      return { exists: false, text: '', because: 'the previous version is not UTF-8 text, so it cannot be shown here' };
    }
    // An empty kept file (a backup write that failed half way) is nothing to put back.
    if (!text.trim()) return { exists: false, text: '', because: 'the kept previous version is empty' };
    return { exists: true, text, because: null };
  } catch (err) {
    return { exists: false, text: '', because: (err && err.message) || 'the previous version could not be read' };
  }
}

/**
 * Replace an agent's instructions.
 *
 * Refuses rather than creates: an agent with no worker directory is not an
 * agent this app knows about, and writing one into existence invents it.
 *
 * `expectedVersion` is the `version` the caller was last shown. When given, a
 * file whose contents differ from that version is refused rather than
 * overwritten. `absent` is a version like any other, so "there was no file when
 * I opened this and there is one now" is a conflict, not a free pass.
 */
// ⚠️ `exactSession` threads through to the staleness verdict in the answer,
// which the panel repaints from. Without it the SAVE response derives its
// verdict from a different transcript than the poll does, so the panel and the
// card can disagree about the same agent the moment you press Save. Fifth
// reader of one fact; they were fixed one at a time and this was the last.
/**
 * WHO WROTE IT, recorded beside the write (#323). `by` is `{ who, because }`,
 * `who` one of 'kosmos' | 'person', `because` one sentence in the reader's
 * world, written by the code that knows why ("Kosmos put it on Winter
 * launch"). Stored on the agent's profile as `instructionsWrite` with the
 * moment of the write, so `staleness` can say who made the edit the marker is
 * about, instead of reporting a change Kosmos made in the words of a change the
 * person made. Optional, and a no-op save records nothing: the file did not
 * move, so there is nothing to attribute.
 */
function write(agent, text, expectedVersion, exactSession, by, opts) {
  const file = fileFor(agent);
  if (!file) throw new Error('that is not a name we can look up');

  const body = String(text == null ? '' : text);
  if (body.trim().length < MIN_CHARS) {
    // An empty instruction file is an agent with no idea what it is for, and it
    // is a far worse outcome than an edit that did not take.
    throw new Error(`instructions cannot be this short, say what this agent is for in at least ${MIN_CHARS} characters`);
  }
  if (Buffer.byteLength(body, 'utf8') > MAX_BYTES) {
    throw new Error('that is larger than an instruction file should be');
  }

  // The same directory check the read path uses, through the same helper, so
  // the two cannot drift apart. They already had: the write refused a linked
  // worker directory while the read followed it.
  if (dirEscapes(file)) throw new Error('there is no agent by that name to write to');
  try {
    if (!fs.statSync(path.dirname(file)).isDirectory()) throw new Error('that is not a folder');
  } catch {
    throw new Error('there is no agent by that name to write to');
  }

  // ⚠️ Refuse to replace anything the READ path would not have shown.
  //
  // Without this the two paths disagree about what the instruction file is, and
  // the disagreement destroys data silently: a file `read` rejects comes back
  // as `{ exists: false, text: '' }`, the editor renders an empty box captioned
  // "there is no instruction file for this one yet", and the first Save
  // overwrites the real file with whatever was typed into that box. The screen
  // has to be describing the same file that Save replaces, or it is inviting
  // someone to destroy a file they were told was not there.
  //
  // ⚠️ And it asks `read` ITSELF rather than re-deriving the condition. A
  // parallel predicate here was the bug: it checked `isShowable` alone, which
  // covers a symlink and an oversized file but NOT a file that exists and
  // simply cannot be opened (mode 000, a bad mount, a permissions change).
  // `read` returned "no instruction file yet" for that, the guard saw a
  // perfectly ordinary regular file, and the save destroyed it. Two derivations
  // of one question drift; one cannot.
  let before = null;
  try { before = fs.lstatSync(file); } catch { before = null; }
  // kosmos#6183: this read decides only exists, version and text, so it never asks for staleness (a tmux read).
  const shown = before ? read(agent, undefined, { staleness: false }) : null;
  if (before && !shown.exists) {
    throw new Error('there is already a file there that this editor cannot safely replace, open it by hand');
  }

  // ⚠️ Refuse to overwrite an edit that happened while this editor was open.
  //
  // The file is read once, when the panel opens, and nothing re-reads it after
  // that. So an agent rewriting its own instructions, or the operator editing
  // the file by hand, is invisible to a panel that has been sitting open, and
  // an unconditional save destroys that work with no warning. Refusing is the
  // only honest answer: we cannot merge two versions, and picking the one that
  // happens to be in the textarea is picking silently.
  //
  // Compared against a HASH of the current bytes rather than a timestamp, and
  // `absent` counts, so the create path is covered too. Skipped only when the
  // caller supplies no version at all, which is a script or a deliberate
  // unconditional write, never the editor.
  if (expectedVersion) {
    const now = shown ? shown.version : ABSENT;
    if (now !== expectedVersion) {
        // A structured code alongside the sentence, so the route does not have to
      // regex-match English to pick a status. Deriving one fact two ways is the
      // defect this branch spent eleven iterations removing, and doing it to
      // choose between 400 and 409 is the same shape at smaller stakes.
      const err = new Error('these instructions changed since you opened them, reload before saving so you do not overwrite that edit');
      err.code = 'CONFLICT';
      throw err;
    }
  }

  // Write-then-rename. A half-written CLAUDE.md is an agent that boots with
  // truncated instructions, which is worse than one that boots with the old
  // ones. The temp name carries the pid so a second PROCESS writing the same
  // agent cannot land on the same temp path. Two concurrent writes inside THIS
  // process share the name, and are serialised only because these calls are
  // synchronous, which is worth knowing before either one grows an await.
  //
  // ⚠️ The version check above is NOT a lock, and across processes it is not
  // even atomic: two servers, or a server and a script, can both read the same
  // version, both pass, and both rename, and the later one silently discards
  // the earlier edit. In-process that cannot happen because `write` is
  // synchronous end to end. Between processes it can, and closing it needs a
  // lock file rather than a comment. Stated so the guarantee is not read as
  // stronger than it is.
  // ⚠️ A save that changes nothing changes nothing.
  //
  // One-deep backup is the design, so rotating it on a no-op save destroys the
  // only recoverable version: make a real edit and save (the good original is
  // kept), then open the panel again and press Save without typing, and the
  // backup becomes a copy of the current file. The undo is gone, burned by a
  // click that did nothing. Comparing the bytes is the whole fix.
  if (shown && shown.exists && shown.version === versionOf(true, Buffer.from(body, 'utf8'))) {
    return { ...read(agent, undefined, opts), keptPrevious: false, unchanged: true, hadIdentityText: String(shown.text).slice(0, 4000) };
  }

  let keptPrevious = false;
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    // ⚠️ `wx`, not the default `w`. The temp name is predictable, and the
    // default flag FOLLOWS a symlink, so planting a link at
    // `<agent>/CLAUDE.md.<pid>.tmp` pointing anywhere on disk turns this write
    // into a write to that target. It is the third symlink route into the most
    // powerful write in the product, after the file itself and the worker
    // directory, and unlike those two it bypasses every guard above because it
    // is not the path any of them check. `wx` fails rather than follows.
    // ⚠️ Carry the original file's permissions across, and set them AT CREATE
    // rather than afterwards.
    //
    // A fresh temp file is created at 0666 minus the umask, and the rename
    // carries that mode onto the target, so a CLAUDE.md the operator had
    // deliberately locked to 0600 came out world-readable after one save.
    // Chmod-ing after the write fixed the final mode but left the complete new
    // contents of that file world-readable on disk for the window between the
    // write and the rename, which for the most sensitive file this product
    // writes is most of the point. `mode` at create can only be narrowed by the
    // umask, never widened, so there is no window. Masked to 0o777: the
    // permission bits only, deliberately not setuid/setgid/sticky, which have
    // no business on an instruction file and which an earlier 0o7777 carried
    // across without saying so.
    //
    // ⚠️ The WINDOW is not pinned by a test, only the final mode is. Catching a
    // mode that exists between two synchronous calls needs a probe inside the
    // write, and a test that reached in that far would be pinning the
    // implementation rather than the property. Said out loud rather than left
    // to look covered: moving this back to a post-hoc chmod leaves the suite
    // green.
    const mode = before ? (before.mode & 0o777) : 0o644;
    // #5434 slice 12: written through a descriptor and FLUSHED before the rename below makes it the brief, so a
    // crash cannot leave CLAUDE.md / AGENTS.md at full length but zero-filled (#5431): the agent would start with
    // no instructions at all. `wx` and the mode at create are unchanged. A flush that fails throws into the catch
    // below, which removes the temp and refuses the save; the old brief stays (securewrite.flushOrThrow: "cannot
    // flush" on this file system is not a failure).
    const tfd = fs.openSync(tmp, 'wx', mode);
    let pending = null;
    try {
      fs.writeFileSync(tfd, body);
      // And restore exactly, because the umask may have narrowed it. A failure
      // here is a real failure, not a best effort: silently handing back
      // permissions other than the ones the file had is the bug above.
      // On the descriptor and before the flush (#5434 slice 12, review 1), so the mode is flushed with the text.
      if (before) fs.fchmodSync(tfd, mode);
      flushOrThrow(tfd);
    } catch (e) { pending = e; throw e; }
    finally {
      // A close that fails after a write or flush already failed must not replace that error (review 1).
      try { fs.closeSync(tfd); } catch (e) { if (!pending) throw e; }
    }

    // ⚠️ Keep the version we are replacing.
    //
    // This is the most destructive edit in the product and until now it had no
    // way back. A real instruction file is several kilobytes of hard rules,
    // escalation policy and house style; the box is labelled "what they should
    // focus on" and hinted as "your words, in plain language", and the only
    // floor on a save is twenty characters. Someone taking that hint at face
    // value and typing two sentences destroyed the operating rules an agent
    // depends on, permanently, and was told "Saved."
    //
    // One previous version, beside the file, written before the rename so a
    // failure at any point leaves either the old file or the old file plus a
    // copy of itself. Not version history, and not offered in the UI yet: the
    // point is that the bytes still exist on disk for someone to put back.
    keptPrevious = false;
    if (shown && shown.exists) {
      // ⚠️ `O_NOFOLLOW`, and an explicit chmod, because this backup was itself
      // a way out of the workers directory.
      //
      // Written with a plain `writeFileSync`, it used the default `w` flag,
      // which FOLLOWS a symlink. `CLAUDE.md.previous` is not a path any of the
      // containment guards look at, so planting a link there gave an arbitrary
      // file write outside the root, performed by the operator's next Save.
      // Measured: a file outside the root was replaced. That is the fourth
      // symlink route into this directory and the only one the module had not
      // closed, added by the safety net itself.
      //
      // `wx` is not available here: the backup has to be replaceable. So the
      // file is opened with `O_NOFOLLOW`, which fails rather than follows, and
      // emptied through the descriptor afterwards rather than by `O_TRUNC`.
      //
      // The mode is set with an explicit `fchmod` rather than the `mode`
      // argument, because that argument only applies when the file is CREATED:
      // an existing backup kept whatever mode it was first made with, so a
      // CLAUDE.md the operator later locked to 0600 left its previous contents
      // sitting at 0644. The same leak the temp-file path was fixed for.
      let pfd;
      try {
        // ⚠️ `O_NONBLOCK` as well as `O_NOFOLLOW`, and the type checked on the
        // DESCRIPTOR before anything is written.
        //
        // `O_NOFOLLOW` alone closed the symlink route and left the fifo one
        // open: opening a fifo for writing BLOCKS until a reader appears, so a
        // fifo planted here made a Save never return, and with it every route
        // on this single-threaded server, with no crash and no log. Measured.
        //
        // And `O_NOFOLLOW` does not see a HARD link, which is the same escape
        // by another name: `ln <victim outside the root> <agent>/CLAUDE.md.previous`
        // made the next Save truncate that victim and fill it with the agent's
        // old instructions, and `fchmod` reset its permissions too. Measured.
        // `st_nlink > 1` is the only thing that distinguishes it, so the
        // descriptor is asked for that as well as for its type.
        //
        // This is the same failure `workerfile` documents at length and guards
        // against, two modules over, reintroduced by the backup write. Third
        // time on this branch that a guard added to make something safer opened
        // a new hole: the fix for the fix deserves the suspicion, not less of
        // it. `O_TRUNC` is applied after the type check for the same reason.
        //
        // 🛑 AND THE FLAG IS NOT THE WHOLE GUARD. On win32 `O_NOFOLLOW` is undefined and
        // OR-ing it in is a silent no-op, so there the lstat hand check below is the entire
        // symlink defence (#1777 item 3, the same shape as securewrite's #1776 fix). It runs
        // on every platform, called with `undefined` on purpose. Its throw lands in the catch
        // below: the backup is refused and not claimed, and the save goes ahead.
        refuseSymlinkTarget(`${file}.previous`, undefined);
        pfd = fs.openSync(
          `${file}.previous`,
          fs.constants.O_WRONLY | fs.constants.O_CREAT | (NOFOLLOW || 0) | fs.constants.O_NONBLOCK,
          mode,
        );
        const pstat = fs.fstatSync(pfd);
        // A regular file, and one that is not ALSO known by another name.
        //
        // ⚠️ The type check is NOT pinned, and that is measured rather than
        // assumed: removing it leaves the suite green, because `ftruncate`
        // fails with EINVAL on a fifo and refuses the write a step later. So
        // the guard that actually stops a fifo here is the truncation, and this
        // line is belt to its braces. It stays because relying on a side effect
        // of an unrelated call is exactly how a guard disappears in a later
        // refactor, and declared untested rather than left looking covered.
        //
        // The `nlink` check IS pinned, and is not redundant with anything:
        // `O_NOFOLLOW` does not see a hard link, and a hard link is a perfectly
        // ordinary regular file.
        if (!pstat.isFile()) throw new Error('not a regular file');
        if (pstat.nlink > 1) throw new Error('that file is also known by another name');
        // Truncate through the DESCRIPTOR rather than with `O_TRUNC`, so the
        // file is emptied only after the checks above have accepted it. With
        // `O_TRUNC` the open itself destroys the contents, before we know what
        // we opened. Without any truncation the backup keeps a tail of the
        // previous one when the new text is shorter.
        fs.ftruncateSync(pfd, 0);
        fs.fchmodSync(pfd, mode);
        fs.writeFileSync(pfd, shown.text);
        // #5434 slice 12: the backup is flushed too, best effort like the rest of this block: a backup that is not
        // on disk must not be claimed, so a failed flush leaves keptPrevious false.
        flushOrThrow(pfd);
        keptPrevious = true;
      } catch {
        // A backup that could not be written must never block the save. It
        // must also never be CLAIMED: `keptPrevious` stays false and the answer
        // says so, rather than the screen promising a version that is not there.
      } finally {
        if (pfd !== undefined) { try { fs.closeSync(pfd); } catch { /* gone */ } }
      }
    }

    fs.renameSync(tmp, file);
    // #5434 slice 12: and the folder, so the rename itself survives a crash (POSIX only; best effort, never throws).
    syncDir(path.dirname(file));
  } catch {
    // Any failure between the write and the rename otherwise leaves the temp
    // file beside the real one forever.
    try { fs.rmSync(tmp, { force: true }); } catch { /* nothing more to do */ }
    // Never surface the raw errno: it carries the absolute home path.
    throw new Error('those instructions could not be saved');
  }

  // The answer carries whether the backup ACTUALLY happened, rather than
  // letting the caller infer it from a file that might be a directory, a stale
  // copy from two saves ago, or a link we refused to follow.
  /* `hadIdentityText` is the head of the PRE-save file, from the one read
     this function already made for its own guards (round 39). The route's
     rename-follow needs "what did the identity line say before this save",
     and a second read at the route was a race: a transient unreadable blip
     there returned exists:false, the follow took null for "no line", and an
     unrelated paragraph save reverted a profile-route rename. Here there is
     no second read to disagree: null means the file was POSITIVELY absent,
     because an existing-but-unreadable file makes this function throw
     before reaching either return. */
  recordWrite(agent, by);
  // kosmos#6183: the answer's staleness is the editor's; a caller that discards it passes { staleness: false }.
  return { ...read(agent, exactSession, opts), keptPrevious, hadIdentityText: shown && shown.exists ? String(shown.text).slice(0, 4000) : null };
}

/* The record itself. Never throws: attribution failing must not fail the write
   it describes. `at` is the file's own mtime after the rename, not Date.now(),
   so `staleness` can match record to file without a tolerance window of its
   own invention. */
function recordWrite(agent, by) {
  if (!by || (by.who !== 'kosmos' && by.who !== 'person')) return;
  try {
    const file = fileFor(agent);
    const at = fs.statSync(file).mtime.toISOString();
    store.writeProfile(registryKey(agent), {
      instructionsWrite: { who: by.who, at, because: by.because ? String(by.because).slice(0, 200) : null, ...(by.quiet === true ? { quiet: true } : {}) },   // #6180: quiet: no warning mark
    });
  } catch { /* the write stands; the attribution is a courtesy */ }
}

/* The matching half: the record, if it describes the file as it is now. A
   person editing by hand, or any writer that did not say who it was, leaves
   the file newer than the record, and then the honest answer is "we do not
   know who", which is what the marker's standing wording already says. Whole
   seconds, for the same reason `compare` floors: one clock has no fraction.
   🔑 #4084: `editedAtMs` is ROUNDED to a whole millisecond first. The record's `at` is `stat.mtime`,
   which Node builds by ROUNDING `mtimeMs` (measured, v26: 19.9995 s becomes 20.000). A caller passing
   the raw `mtimeMs` float (19.9995) therefore floored to a different second than the record in the
   last half millisecond of a second, about 1 write in 2000, and got null. staleness passes
   `mtime.getTime()`, already rounded, so the board never hit it; the #323 test passed the float. */
function wroteBy(agent, editedAtMs) {
  try {
    const rec = store.readProfile(registryKey(agent)).instructionsWrite;
    if (!rec || !rec.at) return null;
    const at = Date.parse(rec.at);
    if (!Number.isFinite(at) || Math.floor(at / 1000) !== Math.floor(Math.round(editedAtMs) / 1000)) return null;
    return { who: rec.who, because: rec.because || null, ...(rec.quiet === true ? { quiet: true } : {}) };
  } catch { return null; }
}

/**
 * Make an agent's own instructions agree with the name Kosmos shows.
 *
 * 🛑 JOSH RENAMED AN AGENT BOB TO SCARLET AND IT STILL THOUGHT IT WAS BOB
 * (2026-08-22). The name lives in two places: Kosmos's record, which the board
 * and every screen read, and the sentence at the top of the agent's own
 * instruction file, which is the only one the AGENT ever sees. Renaming through
 * the profile route moved the first and left the second, so every screen agreed
 * on Scarlet while Scarlet introduced herself as Bob.
 *
 * 🔑 IT EDITS ONE LINE AND GOES THROUGH `write`, not `writeFileSync`. The file
 * may be somebody's own, in their own folder, written before Kosmos existed --
 * a connected agent's instructions are not ours to reformat. Going through the
 * write path also means a concurrent edit CONFLICTS rather than being clobbered,
 * which a hand-rolled write here would not.
 *
 * ⚠️ IT NEVER ADDS A LINE THAT WAS NOT THERE. An instruction file that does not
 * introduce its agent by name is not broken, and inserting a sentence into
 * somebody's file to fix a disagreement it does not have is a bigger act than
 * the one being asked for. It reports that it changed nothing and why.
 *
 * ⚠️ AND IT NEVER THROWS AT THE CALLER. The rename it follows has already been
 * recorded; a failure here is a stale sentence in a file, not a failed rename,
 * and reporting it as one would tell somebody their rename did not work when it
 * did. Every arm answers a shape.
 */
function renameIn(agent, displayName) {
  const want = String(displayName == null ? '' : displayName).trim();
  if (!want) return { ok: false, changed: false, because: 'that is not a name' };
  /* The same cap the routes apply, so a name too long to store cannot be
     written into a file either. */
  if (want.length > 80) return { ok: false, changed: false, because: 'that name is too long' };
  /* 🛑 A NAME CARRYING THE MARKUP WOULD BREAK THE LINE IT IS WRITTEN INTO, and
     the next read would parse something else entirely -- or nothing, which
     un-names the agent in its own file. */
  if (/[*\n\r]/.test(want)) return { ok: false, changed: false, because: 'that name cannot go in an instruction file' };

  let seen;
  try { seen = read(agent); } catch { return { ok: false, changed: false, because: 'we could not read its instructions' }; }
  if (!seen || !seen.exists) {
    return { ok: false, changed: false, because: 'it has no instructions for us to update' };
  }

  const text = String(seen.text || '');
  const m = text.match(/You are \*\*([^*]+)\*\*/);
  if (!m) {
    return { ok: false, changed: false,
      because: 'its instructions do not introduce it by name, so we left them as they are' };
  }
  if (m[1].trim() === want) return { ok: true, changed: false, because: 'its instructions already say that' };

  /* ⚠️ THE FIRST OCCURRENCE, BY INDEX, NOT `String.replace`. A `$` in a name is
     a substitution pattern to `replace`, so a name containing one would be
     written into the file mangled -- and this is the one place a person's typed
     text reaches a file's contents through a pattern. Slicing cannot interpret
     anything. */
  const at = text.indexOf(m[0]);
  const next = text.slice(0, at) + 'You are **' + want + '**' + text.slice(at + m[0].length);

  try {
    write(agent, next, seen.version, undefined, { who: 'kosmos', because: `Kosmos renamed it to ${want}` });
  } catch (err) {
    return { ok: false, changed: false,
      /* Says which thing did not happen. The rename itself is already recorded,
         and a person told "that did not work" would try it again. */
      because: (err && err.code === 'CONFLICT')
        ? 'its instructions changed while we were renaming it, so we left them alone'
        : 'we could not update its instructions' };
  }
  return { ok: true, changed: true, was: m[1].trim(), now: want };
}

module.exports = {
  /* lazy, so the export cannot re-freeze what rootDir() unfroze (#1432) */
  get ROOT() { return rootDir(); },
  FILENAME, MAX_BYTES, MIN_CHARS, STALENESS, ABSENT, UNREADABLE,
  fileFor, registryKey, sessionStartedAt, staleness, compare, versionOf, read, readPrevious, write, renameIn, wroteBy,
  _setNofollowForTest,
};
