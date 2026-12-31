'use strict';

/**
 * Status engine.
 *
 * Derives the state of every agent on this machine. Read-only: it runs tmux
 * queries and reads files, and never writes, sends keys, or starts anything.
 *
 * The one rule that shapes the whole file: an agent we cannot read must come
 * out as `unknown`, never as something healthy. Most monitoring bugs are the
 * same shape -- the check cannot tell "fine" from "I can't see it" and renders
 * green. Every field here therefore carries how it was determined, so the UI
 * can show confidence rather than implying certainty it does not have.
 */

const { execFileSync, execFile } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const store = require('./store');
const { cutUnits } = require('./textcut');   // #7108: screen lines go out in /api/status; never half an emoji
const launchidentity = require('./launchidentity'); // #1704: this board's Kosmos, and the roster key
const selfreport = require('./selfreport');
const wouldping = require('./wouldping');
const observed = require('./observed');
/* The two halves the pane used to supply on its own: the token store says
   WHICH agent, the liveness record says it is STILL RUNNING. Neither module
   requires this one, so there is no cycle. */
const sendertoken = require('./sendertoken');
const liveness = require('./liveness');
const disruption = require('./disruption');
/* #1930 per-pattern freshness store. Named `activityStore` (not `activity`) on
   purpose: reconcileReport takes an `activity` VERDICT param, and shadowing the
   module with the param inside that function would be a footgun. The caller
   below reads/records/clears the STORE; reconcileReport reads the VERDICT. */
const activityStore = require('./activity');
/* For SESSION only: the sign-in flow's own tmux session name, defined once
   where the session is created. No cycle: connect never requires status. */
const connect = require('./connect');
const { readWorkerFile } = require('./workerfile');

/* 🛑 A FUNCTION, NOT A CONST (#1432). Frozen at require time this read past
   the sandbox seam: a caller setting the seam AFTER requiring this module
   operated on the operator's real machine while believing it was sandboxed.
   Measured in this class: `accounts.list()` returned four of the operator's
   real accounts against an empty fixture (#1419), and `delete-leftover`'s
   TRASH() resolved to the operator's real ~/.Trash (#1432). */
function homeDir() { return os.homedir(); }

/**
 * "This process has declared itself a fixture and is about to read the
 * operator's real machine."
 *
 * 🛑 EXTRACTED FROM `configRoots` SO A SECOND READER CAN HONOUR IT (#1500). The
 * refusal was written for the CLAUDE walk and it works. #1159 then added a CODEX
 * walk that reaches `~/.codex` through `codexupdate.defaultHome()` and never
 * touches `configRoots`, so it went straight around the guard.
 *
 * ⇒ Measured: a fully sandboxed `discover.found()` returned a REAL agent out of
 * another agent's scratchpad on this machine, plus this Mac's real `unreadable`
 * count rather than the fixture's.
 *
 * ⭐ THE ORIGINAL COMMENT ALREADY SAID WHY THIS HAD TO BE SHARED: it refuses
 * "for every harness anyone writes next, including the one that does not exist
 * yet and will forget". The harness that forgot is in this same repo, and it
 * forgot because the guard was reachable from exactly one function.
 *
 * ⚠️ DIRECTION IS UNCHANGED: it can only ever stop a FIXTURE, never a user.
 * Production sets `AGENT_WORKFORCE_DATA` to Application Support, which is not
 * under a temp root, so this cannot fire for somebody running Kosmos.
 */
function sandboxIsInconsistent() {
const TMP_ROOTS = [];
for (const d of [os.tmpdir(), '/tmp']) {
  const r = path.resolve(d);
  TMP_ROOTS.push(r);
  try { const rp = fs.realpathSync(d); if (rp !== r) TMP_ROOTS.push(rp); } catch { /* absent is fine */ }
}
const under = (d) => {
  if (!d) return false;
  const cands = [path.resolve(d)];
  try { cands.push(path.join(fs.realpathSync(path.dirname(d)), path.basename(d))); } catch { /* parent may not exist yet */ }
  return cands.some((c) => TMP_ROOTS.some((t) => c === t || c.startsWith(t + path.sep)));
};
  return under(process.env.AGENT_WORKFORCE_DATA) && !under(homeDir());
}

/**
 * Claude Code config roots.
 *
 * There is usually one (`~/.claude`), but an agent launched with
 * CLAUDE_CONFIG_DIR pointing elsewhere keeps its transcripts and its registry
 * entry under that root instead. On this fleet the two agents billed to a
 * second subscription run with `CLAUDE_CONFIG_DIR=~/.claude-account-b`, and a
 * reader that only knows about `~/.claude` reports them as unreadable while
 * their data sits in plain sight one directory over.
 *
 * So we discover roots rather than assuming one. The alternative -- parsing
 * launch scripts for the variable -- couples us to how agents happen to be
 * started on one machine.
 */
function configRoots() {
  // ⚠️ An override, so a test can point this at a sandbox. Without one, the
  // only way to give a fixture a registry entry and a transcript was to write
  // into the operator's REAL `~/.claude` — which the test suite did: it planted
  // a phantom `ghostly-discord_0.0.json` beside fifteen live agents and a
  // phantom `projects/seeded/` directory, and removed neither. Fleet tooling
  // that scans `agent-registry` would have picked it up.
  //
  // Worse for the suite itself: because the files persisted between runs, the
  // test's own anti-vacuity check ("the fixture stopped seeding, so these nulls
  // are vacuous again") passed off the PREVIOUS run's leftovers. Deleting the
  // seeding would have left the suite green forever on any machine that had run
  // it once.
  if (process.env.AGENT_WORKFORCE_CONFIG_ROOT) {
    return [process.env.AGENT_WORKFORCE_CONFIG_ROOT];
  }

  /* 🛑 A SANDBOXED PROCESS MUST NOT READ THE OPERATOR'S REAL AGENTS.
     Setting the variable in one harness fixes that harness. This refuses for
     every harness anyone writes next, including the one that does not exist
     yet and will forget, which is exactly what happened when #1134 fixed
     docs/browser-checks/thread-server.js and left tools/browser-checks.sh
     reading this Mac for weeks.

     ⭐ IT KEYS ON AN INCONSISTENT SANDBOX, NOT ON "am I a test". A process
     whose data dir is a temp dir has declared itself a fixture; if its homeDir() is
     still the real one, the scan below is about to walk the operator's machine
     and every assertion downstream becomes a fact about whoever ran it.

     ⚠️ DIRECTION IS DELIBERATE: it can only ever stop a fixture, never a user.
     Production sets AGENT_WORKFORCE_DATA to Application Support, which is not
     under the temp dir, so this cannot fire for somebody running Kosmos. A
     test that sandboxes homeDir() instead of CONFIG_ROOT is already safe and is
     left alone.

     🛑 THE ONE SHAPE THAT WOULD BREAK THIS, WRITTEN DOWN BECAUSE IT DOES NOT
     EXIST YET AND SO CANNOT BE TESTED: a caller that stages its data dir in
     temp while doing REAL work needing the operator's own `~/.claude`.
     First-run import is exactly that kind of work. Safe today, checked
     rather than assumed: install/setup.sh uses "$KOSMOS_HOME/data" and
     cannot fire, and tools/build-kosmos-bundle.sh stages to mktemp and DOES
     fire, which is correct because its smoke asserts only that the app
     announces a port, answers, and returns its own page, nothing about the
     roster. If you are adding an installer smoke that stages to temp AND
     asserts the import found real agents, this guard is what fails it, and
     the fix is to set AGENT_WORKFORCE_CONFIG_ROOT deliberately rather than
     to widen the condition. */
  /* ⚠️ `/tmp` IS NOT `os.tmpdir()` ON macOS, and keying on one of them
     alone leaves the other wide open. os.tmpdir() here is /var/folders/.../T,
     so a fixture sandboxed to /tmp was NOT caught: my own board did exactly
     that and reported "We found 17 agents on this Mac". I only saw it because
     of the seen-text I had added to the assertion minutes earlier. Both roots
     count, and they are resolved because /tmp is a symlink to /private/tmp. */
  /* 🛑 COMPARE BOTH RESOLVED AND UNRESOLVED, ON BOTH SIDES. My first version
     realpath'd only the ROOTS, and on macOS /var is a symlink to /private/var,
     so the root became /private/var/folders/.../T while the candidate stayed
     /var/folders/.../T and the guard stopped firing entirely. My own probe
     caught it one command after I wrote it; nothing else would have, because a
     guard that has quietly stopped firing looks exactly like a guard with
     nothing to catch. */
  if (sandboxIsInconsistent()) {
    /* ⚠️ IT RETURNS AN EMPTY SANDBOX RATHER THAN THROWING, AND THE DIFFERENCE
       IS MEASURED, NOT PREFERRED. Throwing here failed 161 of 2374 tests, so
       it could not land; and 161 reds all saying the same thing would have
       been read as "the guard is wrong" rather than as the exposure it is.
       Returning a path that does not exist gives a fixture the answer a
       fixture should get, nothing, and leaves exactly the tests that really
       depended on the operator's machine failing, which is the list worth
       having. */
    return [path.join(process.env.AGENT_WORKFORCE_DATA, 'no-config-root-sandbox')];
  }
  const roots = [];
  /* 🛑 A RELOCATED CLAUDE CONFIG DIR (#1523). `CLAUDE_CONFIG_DIR` is a real Claude
     Code feature (37 occurrences in the installed 2.1.251 binary; control, `projects`
     169), and until this line the scan below was the only source of roots. So a person
     who pointed it anywhere outside `$HOME`, or at a directory not named `.claude*`,
     got ZERO agents discovered and nothing saying why.

     ⭐ THE CODEX ARM ALREADY DID THIS, which is why the shape here copies it rather
     than inventing one: `codexupdate.defaultHome()` honours `AGENT_WORKFORCE_CODEX_HOME`
     then `CODEX_HOME`, and the equivalent test override here is
     `AGENT_WORKFORCE_CONFIG_ROOT`, handled above. This is one arm catching up with the
     other, not a new mechanism.

     ⚠️ IT WAS MASKED ON THE FLEET MACHINE AND THAT IS NOT THE SAME AS HARMLESS. The
     extra config dirs there are named `~/.claude-account-b` and friends, so the
     `.claude*` glob caught them BY ACCIDENT OF NAMING rather than by honouring the
     variable. Measured before the fix, both arms: a conventional `~/.claude` was found
     while a `CLAUDE_CONFIG_DIR` pointing at `agents-config/` was not.

     📌 It is ADDED to the scan rather than replacing it, because a person can have
     both: the variable names the dir Claude writes to now, and older ones can still sit
     in `$HOME` holding agents that are just as real. `seen` keeps the union free of
     duplicates when the variable points at a directory the scan would also find. */
  const seen = new Set();
  const relocated = process.env.CLAUDE_CONFIG_DIR;
  if (relocated && fs.existsSync(path.join(relocated, 'projects'))) {
    roots.push(relocated);
    seen.add(path.resolve(relocated));
  }
  let entries = [];
  try {
    entries = fs.readdirSync(homeDir());
  } catch { /* fall through to the default */ }
  for (const name of entries) {
    if (name !== '.claude' && !name.startsWith('.claude-')) continue;
    const dir = path.join(homeDir(), name);
    if (seen.has(path.resolve(dir))) continue;
    const projects = path.join(dir, 'projects');
    if (fs.existsSync(projects)) { roots.push(dir); seen.add(path.resolve(dir)); }
  }
  if (!roots.length) roots.push(path.join(homeDir(), '.claude'));
  // Primary root first, so the common case costs one lookup.
  roots.sort((a) => (a.endsWith('/.claude') ? -1 : 1));
  return roots;
}

// How the value was arrived at. The UI renders low-confidence values
// differently, and never renders `none` as a real number.
/**
 * The sentences a person reads when we cannot see what an agent has been doing.
 *
 * 🔑 ONE SET, SHARED BY EVERY PROVIDER, and that is the point rather than tidiness.
 * A reason is about the AGENT, not about the runtime underneath it: "we cannot
 * find a transcript for it" is equally true of a Claude agent and a Codex one,
 * in the same words. The moment the two paths phrase it differently, the board
 * speaks two dialects about one fact and a person can tell which provider an
 * agent runs on from an ERROR MESSAGE.
 *
 * ⚠️ AND NO PRODUCT NAME BELONGS IN THEM. Somebody chose a provider on one
 * screen an hour ago; they did not sign up to learn what Codex calls its files.
 * The Claude path has never said "Claude" here either, and that was not an
 * accident. (Mona Lisa, on the OpenAI phase: the principle, not a copy nit.)
 */
const NO_READING = {
  NO_TRANSCRIPT: 'we cannot find a transcript for it',
  UNREADABLE: 'could not read the transcript',
};

const CONFIDENCE = {
  STRUCTURED: 'structured', // read from a file written for this purpose
  SCRAPED: 'scraped',       // read off a terminal pane; may be UI chrome
  NONE: 'none',             // could not determine -- must not render as a value
};

const STATE = {
  WORKING: 'working',
  NEEDS_YOU: 'needs_you',
  RATE_LIMITED: 'rate_limited',
  /* #874: a bearer token that Anthropic has rejected outright -- revoked,
     expired, or never valid. Distinct from RATE_LIMITED: a rate limit is a
     real, working account that has used up its allowance and will work
     again later; this is a token no API call will ever succeed with until
     somebody reconnects the account. Claude Code's own retry loop still
     draws "esc to interrupt"-shaped chrome while it fails, which is why
     nothing caught this before -- classify() checked AUTH_FAILED_MARKERS
     first, mirroring RATE_LIMIT_MARKERS's own precedent. */
  AUTH_FAILED: 'auth_failed',
  /* #3410: a TRANSIENT network error, distinct from AUTH_FAILED. The account
     is fine and the token is valid -- Claude Code simply could not reach the
     API (DNS/network blip: ENOTFOUND / "Can't reach the API server", a route
     down, a refused connection, a timeout). Claude Code's own retry loop draws
     working chrome while it retries, so an actively-retrying agent stays
     WORKING (the live-working checks precede this); this state is reached only
     once the retries are exhausted and the pane sits with the error, where it
     used to read UNKNOWN ("Can't tell"). It is RECOVERABLE once connectivity
     returns: the self-heal (#3410 PR 2b, engine/connlost-heal.js) types a short
     retry nudge into the pane, which keeps the agent's context (a restart would
     lose it). That is why it is its own state and not folded into AUTH_FAILED
     (an auth failure a nudge cannot fix) or UNKNOWN (which nothing may type
     into automatically). The SSL/cert class is deliberately excluded: it needs
     a CA-trust fix, which retrying cannot give it. */
  CONNECTION_LOST: 'connection_lost',
  IDLE: 'idle',
  STOPPED: 'stopped',
  /* #2019: not present, not absent, but IN TRANSITION ON PURPOSE, BY US. A
     deliberate restart / model change / provider change / account change /
     instructions change takes the agent out of tmux for a moment; the pane
     then has no Claude process and would read as STOPPED ("this agent doesn't
     exist") to the very person who just triggered it. This is the third
     reading of a dead pane -- we did it, it is coming back -- and it exists so
     that reading never lies "gone" about an action we took. It is produced ONLY
     by reconcileReport, only while a fresh disruption record is on file, and it
     self-heals: the pane coming back ends it at once, and the disruption window
     expiring falls it through to STOPPED (an honest "it did not come back").
     The copy + the animated K are the design half (#2019 is MIXED); this state
     and the cause it carries are the engine half. */
  RESTARTING: 'restarting',
  /* Reported-only (#188's third verb): waiting on something that is NOT the
     person -- another agent, a deploy, a review. No pane shape produces it;
     it exists because an agent can SAY it, with what and who, which is the
     split every agent already reports in prose ("blocked on X, owned by Y").
     A rate limit is the one blocked the pane can see, and it keeps its own
     state above because the screens treat it specially. */
  BLOCKED: 'blocked',
  UNKNOWN: 'unknown', // the default, deliberately
};

/* 🛑 THE READS HONOUR THE SAME VARIABLE THE WRITES DO (#332). Every other
   engine module resolves tmux through AGENT_WORKFORCE_TMUX_BIN; this one
   read bare `tmux` off the PATH, so a test that pointed the variable at
   /bin/echo stubbed every WRITE and left every READ on the operator's live
   fleet. About ten server tests passed on this Mac for that reason and
   would have behaved differently on any other. The launcher exports the
   variable to the bundled binary, so in the product the two agree. Bare
   `tmux` as the default keeps this file's pre-existing behaviour; the
   writers default to /opt/homebrew/bin/tmux, a split that predates this and
   only bites a `node server.js` run from a terminal with the variable unset. */
function tmuxBin() {
  return process.env.AGENT_WORKFORCE_TMUX_BIN || 'tmux';
}

function sh(cmd, args) {
  const got = shDetail(cmd, args);
  return got.ran && got.status === 0 ? got.out : null;
}

/**
 * The same call, with the outcome kept rather than flattened to `null`.
 *
 * ⚠️ `sh` throwing everything away is what made "there are no sessions"
 * indistinguishable from "we could not ask", and this module's whole reason for
 * existing is that those are different facts. `execFileSync` throws on a
 * non-zero exit AND on a failed spawn, so the catch could not tell a tmux that
 * ANSWERED from a tmux that is not installed.
 *
 * `ran` is the distinction: a process that started and exited has a numeric
 * `status`, and one that never started (ENOENT) or was killed by the timeout
 * does not.
 */
function shDetail(cmd, args, timeoutMs) {
  // kosmos#10529: stderr piped, never echoed (and stdin ignored: none of these calls passes `input`). With no `stdio`, execFileSync also writes the child's stderr to the board's
  // own, so a board with no agents logged tmux's "no server running" every two seconds (43 MB in 13 days). The error
  // still carries it (e.stderr), so what callers read is unchanged.
  try {
    return { ran: true, status: 0, out: execFileSync(cmd, args, { encoding: 'utf8', timeout: timeoutMs || 5000, windowsHide: true, maxBuffer: 32 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] }), err: '' };
  } catch (e) {
    const status = e && typeof e.status === 'number' ? e.status : null;
    return {
      ran: status !== null,
      status,
      out: (e && e.stdout && e.stdout.toString()) || '',
      err: (e && e.stderr && e.stderr.toString()) || '',
    };
  }
}
/* #6173: shDetail's answer from execFile, the same four fields read the same way: a process that exited has a numeric
   code, and one that never started (ENOENT) or was killed by the timeout has none, so `ran` keeps its meaning. */
/* It always answers (#6173 review 5): SIGKILL at the limit, and a last timer 5 s after it, as remove.js's execAsync. */
function shDetailAsync(cmd, args, timeoutMs) {
  return new Promise((resolve) => {
    const limit = timeoutMs || 5000;
    let answered = false, hard = null;
    const answer = (v) => { if (answered) return; answered = true; clearTimeout(hard); resolve(v); };
    let child;
    try {
      child = execFile(cmd, args, { encoding: 'utf8', timeout: limit, killSignal: 'SIGKILL', windowsHide: true, maxBuffer: 32 * 1024 * 1024 }, (e, stdout, stderr) => {
        if (!e) { answer({ ran: true, status: 0, out: stdout, err: '' }); return; }
        const status = !e.killed && typeof e.code === 'number' ? e.code : null;   // killed at its limit: no code, on every platform
        answer({ ran: status !== null, status, out: stdout ? String(stdout) : '', err: stderr ? String(stderr) : '' });
      });
    } catch { answer({ ran: false, status: null, out: '', err: '' }); return; }
    hard = setTimeout(() => answer({ ran: false, status: null, out: '', err: '' }), limit + 5000);
    if (hard.unref) hard.unref();
    if (child && child.stdin) child.stdin.end();
  });
}

/**
 * Did tmux ANSWER, and answer that there is nothing to list?
 *
 * ⚠️ A REAL PRODUCT STATE, and refusing it was a regression this branch
 * introduced while fixing its mirror image. `tmux list-panes -a` exits 1 with
 * "no server running on …" / "error connecting to …" (and, from the bundled
 * 3.5a, "server exited unexpectedly" with no socket on disk) when no tmux
 * server is up
 * — which is the NORMAL state of a machine that has tmux installed and no
 * agents running yet. That is precisely the first-run machine this product
 * exists for.
 *
 * Before this, `sh` flattened that to `null` and `listPanes` threw, so a person
 * who had installed Kosmos and not yet created an agent got "we cannot read the
 * agents right now" — the board refusing to speak about a machine it had
 * successfully looked at. The earlier fix corrected one false claim ("0 agents,
 * checked just now" when tmux was unreachable) by minting its mirror image.
 *
 * ⚠️ IT IS A FACT ABOUT THE SOCKET WE ASKED, not about the machine. "No server
 * on the socket this process would use" is read here as "no agents". The day
 * this comment warned about ARRIVED (#668, measured on a sandboxed walk): a
 * board with `TMUX_TMPDIR` set made launchd jobs that used the default socket,
 * and "I am looking at a different socket" became a confident "Not running" on
 * every card -- the exact conversion this module exists to prevent, arriving
 * through its own fix for it. Two seams now hold it closed: `create.plistFor`
 * carries the creating server's `TMUX_TMPDIR` into every job, and the offline
 * roster (server.js) checks `launchctl list` so a job launchd says is RUNNING
 * with no visible session says so instead of claiming stopped. A third covers
 * `$TMUX` pointing this process at another server (#5112): the board drops it
 * at its real start (server.js, engine/sandbox.js dropInheritedTmux). A bare
 * `require('./server')`, as the tests do, keeps the caller's $TMUX.
 *
 * ⚠️ MATCHED ON TMUX'S OWN MESSAGE, not on the exit code alone. Exit 1 also
 * covers errors we have no business reading as an empty machine, so anything
 * that is not recognisably "there is no server" still refuses. Measured on
 * this machine: `tmux -L <unused> list-panes -a` exits 1 with
 * "error connecting to /private/tmp/tmux-501/<unused> (No such file or
 * directory)".
 */
function tmuxSaidNoServer(got) {
  if (!got || !got.ran || got.status === 0) return false;
  const err = String(got.err || '');
  // ⚠️ "error connecting to" ALONE IS TOO LOOSE, and the first version of this
  // guard used it. tmux prints that line for any socket it cannot reach, so
  // `error connecting to <socket> (Permission denied)` — a socket owned by
  // somebody else — would have read as "this machine has no agents". That is
  // the same cannot-see-reported-as-nothing failure this function exists to
  // fix, rebuilt inside the fix. Only the No-such-file variant is evidence that
  // there is no server, so only it is accepted.
  //
  // MEASURED, and it is why the qualifier matters: a tmux socket directory with
  // wrong permissions answers "directory … has unsafe permissions", which
  // matches neither branch and correctly stays a refusal.
  if (/no server running/i.test(err)) return true;
  if (/error connecting to/i.test(err) && /no such file or directory/i.test(err)) return true;
  /* 🛑 THE TMUX WE BUNDLE HAS A THIRD SERVERLESS VOICE, and until this
     branch the board 500ed on every fresh install because of it. The
     shipped 3.5a, asked to list with no server, auto-spawns one that exits
     at once having nothing to serve, and the client reports "server exited
     unexpectedly" (MEASURED 2026-08-23 against the shipped bundle with a
     fresh empty TMUX_TMPDIR; it leaves no socket behind). The SAME words
     are also the version wall: a REAL server owned by a newer tmux answers
     identically to our older client (measured on this fleet's own Mac,
     which is how a sister's machine full of agents once read as empty).
     Two states, one sentence, so the words alone must never decide: the
     socket on disk is the dimension. No socket file = there was never a
     server = the clean machine this product installs onto. A socket
     present = somebody's live server we cannot read = the refusal stands,
     and the board says it cannot see rather than claiming empty. The
     existsSync failure direction is the refusal too: an unreadable socket
     directory is not evidence of absence. */
  if (/server exited unexpectedly/i.test(err)) {
    /* statSync with ENOENT-only as absence, NOT !existsSync: existsSync
       returns false on EACCES too, so an unreadable socket directory
       hiding a real live server would have read as a clean machine, the
       exact conversion this function forbids. Only a proven no-such-file
       is evidence of absence; every other failure answers "could not
       check", and the refusal stands. Same rule as create.jobMissing. */
    try {
      fs.statSync(path.join(process.env.TMUX_TMPDIR || '/tmp', 'tmux-' + process.getuid(), 'default'));
      return false;
    } catch (e) {
      return Boolean(e && e.code === 'ENOENT');
    }
  }
  return false;
}

/**
 * The raw `list-panes` text, an empty listing, or `null` for "we could not ask".
 *
 * One derivation, shared by `listPanes` and `paneRoster`, because two readers of
 * the same question drifting apart is this codebase's worst habit and these two
 * have already drifted once.
 */
/**
 * What went wrong the last time we asked tmux, in tmux's own words.
 *
 * 🛑 THE ANSWER EXISTED AND WAS DISCARDED ONE LAYER DOWN. `shDetail` keeps the
 * stderr; `tmuxPanes` flattened a failure to `null`, so the board could say
 * "we cannot read your agents" and nothing anywhere could say WHY. Josh's Mac,
 * 2026-08-22: the board came back after a reboot, the agents call returned 500,
 * and finding out what tmux had actually said needed a terminal, a person, and
 * two rounds of messages. The machine knew the whole time.
 *
 * ⚠️ IT IS A HINT, NOT A DIAGNOSIS, and the screen must present it as one. It is
 * the last failure this process saw, so it can be stale relative to the call
 * being reported on; it is worth showing because a stale real message beats an
 * accurate silence, not because it is authoritative.
 *
 * 📌 Null after a successful look, so a screen cannot show yesterday's problem
 * beside today's healthy board.
 */
let LAST_LOOK_PROBLEM = null;
function lastLookProblem() { return LAST_LOOK_PROBLEM; }

/* One line, bounded, and never HTML: it reaches a screen. */
function oneLine(text, max) {
  const flat = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${cutUnits(flat, max - 1)}…` : flat;   // #7108
}

function tmuxPanes() { return driveShSync(tmuxPanesSteps()); }
/* #6173: the same look without blocking the board's thread, for a restart that runs while the board keeps answering.
   One body (tmuxPanesSteps) yields each tmux call and two drivers answer it, so the two can never read panes
   differently. Only the re-pick search (tmuxRepick, after a version wall or a removed tmux) stays synchronous: it is
   rare, and it is the same search the board's own poll would run. */
function tmuxPanesAsync() { return driveShAsync(tmuxPanesSteps()); }
function driveShSync(gen) {
  let r = gen.next();
  while (!r.done) r = gen.next(shDetail(r.value[0], r.value[1], r.value[2]));
  return r.value;
}
async function driveShAsync(gen) {
  let r = gen.next();
  while (!r.done) r = gen.next(await shDetailAsync(r.value[0], r.value[1], r.value[2]));
  return r.value;
}
function* tmuxPanesSteps() {
  TMUX_LAST_SEARCH = 'none';   // the detail line says only what a search in THIS look did
  /* The binary that answered is recorded, not the one current when the answer lands: under the async driver the
     board's own poll may re-pick tmux in between (#6173 review 2). */
  let bin = tmuxBin();
  let got = yield [bin, ['list-panes', '-a', '-F', PANE_FORMAT]];
  /* The wall, or the tmux itself gone (ran false and the file missing: a `brew uninstall`): either way another tmux may
     read the server. A run that timed out is also ran false but its file is there, so it starts no search. */
  /* #6190: this look's own search is kept here, read the moment its synchronous re-pick returns. The module's
     TMUX_LAST_SEARCH can be reset by the board's own poll while the async driver awaits, so the detail line below
     would otherwise be worded from another look's search. */
  let searched = 'none';
  if ((got.ran && got.status !== 0 && isVersionWall(got)) || (!got.ran && tmuxGone())) {
    const switched = tmuxRepick();
    searched = TMUX_LAST_SEARCH;
    if (switched) { bin = tmuxBin(); got = yield [bin, ['list-panes', '-a', '-F', PANE_FORMAT]]; }
  }
  if (got.ran && got.status === 0) { LAST_LOOK_PROBLEM = null; TMUX_READ_BY = bin; return got.out; }
  // ⚠️ An empty STRING, not null. `readPanes('')` is zero panes and zero
  // rejects, which is the honest reading of "tmux answered, and there are no
  // sessions" — and it is a different value from the `null` that means we never
  // got an answer.
  if (tmuxSaidNoServer(got)) { LAST_LOOK_PROBLEM = null; TMUX_READ_BY = null; return ''; }   // no server: nothing proven
  /* ⚠️ TWO DIFFERENT FAILURES AND THEY NEED DIFFERENT WORDS. A process that
     never started (`ran` false: not installed, not on PATH, killed by the
     timeout) has no stderr to quote, and quoting an empty string would put an
     empty pair of quotes on somebody's screen. */
  /* jargon-ok:tmux — THE RULE, stated once here and referred to below.

     A PRIMARY sentence must never name our components. A person who installed
     Kosmos has no reason to have heard of tmux, and being told about one is a
     fact they cannot act on: `create.js` said "the paths this computer gave
     us for Claude and tmux" and it cost a real diagnostic step, because Josh
     was then sent `tmux ls` on a machine whose only copy is the one we ship
     and never put on his PATH.

     A DETAIL line is the opposite case and naming the component is its whole
     job. It sits behind a plain primary sentence ("we could not make sense of
     what came back"), it exists so that a cause reaches the screen instead of
     a terminal, and a cause with the actor removed is not a cause. The four
     sites marked here are all that channel. (Mona Lisa, 2026-08-22.) */
  LAST_LOOK_PROBLEM = lookProblemFor(got, bin, searched);
  return null;
}
/** The tmux this board would run is not a file any more (it was removed after launch). */
function tmuxGone() {
  const b = tmuxBin();
  if (!b.includes('/')) return false;   // a bare name on PATH: nothing to stat
  try { return !fs.statSync(b).isFile(); } catch (e) { return Boolean(e && e.code === 'ENOENT'); }
}
/* tmux's two answers for "a live server my version cannot read": 3.5a's (also its serverless voice, which
   tmuxSaidNoServer has already taken when no socket is on disk) and the explicit one. */
function isVersionWall(got) {
  return /server exited unexpectedly|protocol version mismatch/i.test(String((got && got.err) || '')) && !tmuxSaidNoServer(got);
}
/* 🔑 #2955: A DIFFERENT tmux OWNS THE SERVER, SO READ THROUGH THE ONE THAT CAN. Measured on a build Mac, 2026-10-01 13:42:
   the board picked the bundled 3.5a at launch (no server yet), and three seconds later the fleet's Homebrew 3.6a
   started the server; the launcher's pick is made once, so the board read no agent until a person repointed the
   bundled path. Now the board asks again when it meets the wall: the first tmux that can LIST the live server wins,
   for the whole process (the engine's readers and writers read AGENT_WORKFORCE_TMUX_BIN at call time, and a bare
   `tmux` follows PATH; tmuxsignin caches it, harmlessly, for the sign-ins on their own private sockets). The agents'
   supervisors make the same choice the same way (bin/agent-supervisor.sh, _kosmos_supervisor_tmux).
   ⚠️ ONLY OVER THIS BOARD'S LAUNCHER PICK, read once when this module loads: the marker AND the value it marked must
   both be there and agree. An explicit AGENT_WORKFORCE_TMUX_BIN is a choice (the harness's stubs, a sandbox's inert
   tmux, a person's); a harness inside an agent's pane inherits the marker from the server's environment but sets its
   own value, so the two disagree and nothing is replaced.
   🔄 KOSMOS'S OWN tmux IS ALWAYS A CANDIDATE (<KOSMOS_HOME>/tmux/bin/tmux), so the board follows a server back to it
   whichever tmux it started on.
   ⚠️ "Reads" means list and drive (new-session, send-keys, capture-pane, has-session, kill-session: measured), NOT
   attach: an interactive client must match the server's version exactly (attachTmux).
   🔢 THE ORDER is the known places, then Kosmos's own, then the launcher's pick; the supervisor tries the known places
   and Kosmos's own in the same order (then its PATH tmux). Either side lands on a tmux that can read the server.
   📍 ONLY THE LOOK (tmuxPanes) triggers it. The other readers and writers (list-sessions, display-message,
   capture-pane, and remove.js, chat.js and messages.js) use
   whatever AGENT_WORKFORCE_TMUX_BIN holds, and meet the wall until the next look switches it; the look is polled
   constantly, so that window is short.
   ⏳ A SEARCH THAT FOUND NOTHING WAITS A MINUTE before it runs again: each candidate is a process, and a lasting wall
   would otherwise spawn them on every look. KOSMOS_TMUX_KNOWN is a harness seam only, as in install/kosmos. */
const LAUNCHER_TMUX = process.env.KOSMOS_TMUX_BIN_PICKED === '1' && process.env.AGENT_WORKFORCE_TMUX_BIN
  && process.env.KOSMOS_TMUX_BIN_PICKED_AS === process.env.AGENT_WORKFORCE_TMUX_BIN ? process.env.AGENT_WORKFORCE_TMUX_BIN : null;
let TMUX_LAUNCHER_SEAM;   // undefined: the real one
let TMUX_SWITCHED_TO = null;   // the last value tmuxRepick itself wrote
let TMUX_CANDIDATES_SEAM = null;
let TMUX_REPICK_MISSED_AT = 0;
let TMUX_LAST_SEARCH = 'none';   // 'none' | 'not-allowed' | 'waiting' | 'found-nothing': what tmuxRepick last did; a look copies it at once (#6190)
const TMUX_REPICK_WAIT_MS = 60000;
/** Kosmos's own tmux, where the install lays it: this file is <KOSMOS_HOME>/app/engine/status.js and the bundle is
    <KOSMOS_HOME>/tmux/bin/tmux. The launcher does not export KOSMOS_HOME and the board's launchd job does not carry it,
    so the path comes from where this file is (in a checkout it names nothing, and is skipped). */
let TMUX_OWN_SEAM = null;
function ownTmux() { return TMUX_OWN_SEAM || path.join(__dirname, '..', '..', 'tmux', 'bin', 'tmux'); }
let TMUX_READ_BY = null;   // the tmux whose last look LISTED panes (not merely "no server"): set in tmuxPanes
/** The tmux to ATTACH an interactive client with (Open in Terminal). ⚠️ Attach needs the SAME version as the server:
    measured 2026-10-01 on private sockets, 3.6a cannot attach to a 3.5a server and 3.5a cannot attach to 3.6a, though
    3.6a drives 3.5a in every other way. So: ask the server its version through a tmux that can read it (the board's
    proven reader, else the agent's baked one), then the first candidate whose own -V says that version; the baked path
    first, so nothing changes when it already matches. Anything unproven answers the baked path, as before. */
/* Each binary's version, cached by path and modification time: an attach runs on a board request, and asking up to
   seven binaries for -V each time (2 s each if one hangs) is what Open in Terminal would otherwise cost. A tmux upgraded
   in place has a new mtime, so its new version is asked. */
const TMUX_VERSION_CACHE = new Map();
function tmuxVersionOf(c) {
  let key;
  try { const st = fs.statSync(c); if (!st.isFile()) return null; key = c + '\0' + st.mtimeMs; } catch { return null; }
  if (TMUX_VERSION_CACHE.has(key)) return TMUX_VERSION_CACHE.get(key);
  const v = shDetail(c, ['-V'], 2000);
  const said = v.ran && v.status === 0 ? String(v.out).trim().replace(/^tmux\s+/, '') : null;
  TMUX_VERSION_CACHE.set(key, said);
  return said;
}
function attachTmux(baked) {
  const via = readerTmux() || baked;
  if (!via) return baked || null;
  const got = shDetail(via, ['list-sessions', '-F', '#{version}'], 2000);
  const want = got.ran && got.status === 0 ? String(got.out).split('\n')[0].trim() : '';
  if (!want) return baked || null;
  const seen = new Set();
  for (const c of [baked, via, tmuxBin(), ownTmux(), launcherPick(), '/opt/homebrew/bin/tmux', '/usr/local/bin/tmux']) {
    if (!c || seen.has(c)) continue;
    seen.add(c);
    if (tmuxVersionOf(c) === want) return c;
  }
  return baked || null;
}
/** The tmux this board reads this computer's server through, when that is proven: the board is on its launcher's pick
    or a switch from it, and its last look LISTED this server through it (before any look, or when the look found no
    server, nothing is proven and the answer is null). For callers that would otherwise run an agent's baked tmux
    (Open in Terminal): a newer tmux reads an older server and not the other way round (measured 2026-10-01: Homebrew
    3.6a lists a 3.5a server; 3.5a against 3.6a says "server exited unexpectedly"), so a baked path can be the one that
    cannot. Null with an explicit choice (a test's stub) or a failed look: the baked path stays. */
function readerTmux() {
  return launcherPick() && LAST_LOOK_PROBLEM === null && TMUX_READ_BY && TMUX_READ_BY === tmuxBin() ? TMUX_READ_BY : null;
}
/* kosmos#8719: the tmux a write about a pane the board just listed should use: the one whose last look listed panes,
   else this module's own choice (as paneFolders reads them), so a link reaches the server the board saw. */
function boardTmux() { return TMUX_READ_BY || tmuxBin(); }
/** The tmux this board's launcher picked, or null when the value was a choice (or there was no launcher), AND only
    while the live value is still that pick or one this module switched to itself: an explicit value set later in
    the process (a harness that loaded this module first) is a choice, whatever the environment said at load. */
function launcherPick() {
  const pick = TMUX_LAUNCHER_SEAM !== undefined ? TMUX_LAUNCHER_SEAM : LAUNCHER_TMUX;
  if (!pick) return null;
  const live = process.env.AGENT_WORKFORCE_TMUX_BIN;
  return live === pick || (TMUX_SWITCHED_TO && live === TMUX_SWITCHED_TO) ? pick : null;
}
/* For baking into a NEW agent's job: the launcher's pick, and only while it exists. A pick that is gone (Homebrew's
   tmux uninstalled after launch) vouches for nothing, and binPaths then takes the live value. The switch itself goes
   by launcherPick: a gone pick is exactly when the board must look for another. */
function launcherTmux() {
  const pick = launcherPick();
  if (!pick) return null;
  try { return fs.statSync(pick).isFile() ? pick : null; } catch { return null; }
}
/* The one switch, for both ways tmuxRepick switches. First on PATH, once, so a bare `tmux` agrees; a board that switches
   back and forth must not grow PATH without end. ⚠️ It moves the WHOLE directory ahead (with Homebrew's: its node, git and
   the rest) for processes spawned after the switch, as install/kosmos does at launch when a system tmux wins. */
function tmuxSwitchTo(c, said) {
  process.env.AGENT_WORKFORCE_TMUX_BIN = c;
  TMUX_SWITCHED_TO = c;
  TMUX_REPICK_MISSED_AT = 0;
  TMUX_LAST_SEARCH = 'none';
  const dirs = String(process.env.PATH || '').split(path.delimiter).filter((d) => d && d !== path.dirname(c));
  process.env.PATH = [path.dirname(c)].concat(dirs).join(path.delimiter);
  try { console.error('[status] #2955: ' + said); } catch { /* no console */ }
}
function tmuxRepick() {
  if (!launcherPick()) { TMUX_LAST_SEARCH = 'not-allowed'; return false; }
  if (TMUX_REPICK_MISSED_AT && Date.now() - TMUX_REPICK_MISSED_AT < TMUX_REPICK_WAIT_MS) { TMUX_LAST_SEARCH = 'waiting'; return false; }
  const current = tmuxBin();
  const known = process.env.KOSMOS_TMUX_KNOWN !== undefined
    ? process.env.KOSMOS_TMUX_KNOWN.split(/\s+/).filter(Boolean)
    : ['/opt/homebrew/bin/tmux', '/usr/local/bin/tmux'];
  const cands = (TMUX_CANDIDATES_SEAM || known).concat(ownTmux(), launcherPick());   // non-null here; a gone one is skipped
  /* Once per real binary: on a build Mac the bundled path is a symlink to Homebrew's, so one tmux can appear three times
     here, each a blocking probe of up to 5 s. */
  const real = (p) => { try { return fs.realpathSync(p); } catch { return null; } };
  const seen = new Set([real(current) || current]);
  for (const c of cands) {
    if (!c || c === current) continue;
    const r = real(c);
    if (!r || seen.has(r)) continue;
    seen.add(r);
    try { if (!fs.statSync(c).isFile()) continue; } catch { continue; }
    const tried = shDetail(c, ['list-sessions'], 2000);   // a probe, on a board request path: 2 s, not the 5 s a look gets
    if (tried.ran && tried.status === 0) {
      tmuxSwitchTo(c, `this computer's tmux server belongs to a different version than ${current}; reading through ${c}, which can`);
      return true;
    }
  }
  /* The board's tmux is gone and nothing could list a server (none running): Kosmos's own runs the next one, the same
     fallback the supervisor makes for a gone baked tmux. */
  if (tmuxGone()) {
    const own = ownTmux();
    try {
      if (fs.statSync(own).isFile()) {
        tmuxSwitchTo(own, `${current} is gone and nothing here could list a server; using Kosmos's own tmux, ${own}`);
        return true;
      }
    } catch { /* no own tmux either */ }
  }
  TMUX_REPICK_MISSED_AT = Date.now();
  TMUX_LAST_SEARCH = 'found-nothing';
  return false;
}
/**
 * kosmos#9343: `bin` with the home folder said as ~ (or `bin` unchanged, or 'tmux' when there is none). The home folder
 * ends at a separator of either kind, so a Windows path (C:\Users\x\...) loses it too. The prefix is compared in any
 * letter case on win32 and darwin, whose folders usually ignore it, and with / and \ alike on win32; only the prefix is
 * folded, so the cut always lands at the home's own end. Not covered: a short 8.3 spelling of the home (RUNNER~1).
 * `platform` is a parameter so the tests drive each platform's arm on every host.
 */
function homeAsTilde(bin, home, platform) {
  const fold = (p) => (platform === 'win32' ? p.replace(/\\/g, '/').toLowerCase() : platform === 'darwin' ? p.toLowerCase() : p);
  const under = Boolean(bin && home && bin.length > home.length && fold(bin.slice(0, home.length)) === fold(home)
    && (bin[home.length] === '/' || bin[home.length] === '\\'));
  return under ? '~' + bin.slice(home.length) : (bin || 'tmux');
}
/* The detail line for a look that failed. PURE, for the tests. #2955: the version wall gets a cause, said as likely
   rather than certain: tmuxSaidNoServer stats only the default socket path and reads an unreadable one as "could not
   check", so these words usually, not always, mean a different version owns a live server. */
function lookProblemFor(got, bin, searched) {
  if (!got || !got.ran) {
    return searched === 'found-nothing' ? 'we could not run tmux at all on this computer, and Kosmos found no other tmux here that it could use'
      : searched === 'waiting' ? 'we could not run tmux at all on this computer; Kosmos looks again for another within a minute'
        : 'we could not run tmux at all on this computer';
  }
  const err = oneLine(got.err, 300);
  if (/server exited unexpectedly|protocol version mismatch/i.test(err)) {
    // No remedy is promised: say only what the search (tmuxRepick) actually did.
    const after = searched === 'found-nothing' ? ', and Kosmos found no other tmux here that can'
      : searched === 'waiting' ? ', and Kosmos found no other tmux that could read them a moment ago; it looks again within a minute'
        : searched === 'not-allowed' ? '; this tmux was not picked by the Kosmos launcher, so Kosmos does not swap it for another'
          : '';
    // The path said with ~ for the home folder: a detail line reaches the screen, and a user name has no business there.
    const home = (() => { try { return require('node:os').homedir() || ''; } catch { return ''; } })();   // not $HOME: Windows has none (#1732)
    const said = homeAsTilde(bin, home, process.platform);
    return `a different version of tmux may be running the terminal sessions on this computer: the tmux Kosmos is using (${said}) cannot read them (it said: ${err})${after}.`;
  }
  return err || `tmux exited ${got.status} without saying why`;
}

/**
 * ⚠️ Three tiers live here, and mixing them up has caused a defect at every
 * level, so read which one you want before using it:
 *
 *   `isFleetSession` — our session, whatever is running in it. What RESTART
 *                      asks, because a crashed agent is still our agent.
 *   `isAgentSession` — the above, AND Claude is actually running.
 *   `isAgentPane`    — the above, AND the pane is not scrolled back in
 *                      copy-mode. What TYPING asks.
 *
 * `list-panes -a` returns EVERY pane on the machine, and the roster it feeds
 * gates every destructive route. Without these, `/clear` and Enter would be
 * typed into a plain shell, an editor, or a REPL, where the text is EXECUTED
 * rather than read as a slash command. Latent while every session happens to be
 * a Claude agent; live the moment anyone opens an unrelated tmux session.
 *
 * ⚠️ Split apart because RESTART needs a different question from typing, and
 * conflating them was a real hole at both ends.
 *
 * Too loose: `restart` was exempt from every roster check on the reasoning that
 * it goes through launchd and types nothing. But the roster is every tmux pane
 * on the machine with the `-discord` suffix merely STRIPPED, never required. So
 * a plain shell in a session called `mikey` appeared as an agent named `mikey`,
 * and its Restart button ran `restart-bot.sh mikey` against the REAL bot. The
 * shown cost even looked right, because the dialog reads the real `mikey`'s
 * commitments. The operator would be acting on a card that is not the thing
 * being restarted.
 *
 * Too tight: making restart use `isAgentPane` instead would refuse whenever the
 * pane is scrolled back in copy-mode, which matters only for TYPING. Restart
 * sends no keystrokes, so copy-mode is irrelevant to it, and refusing there
 * would take the feature away in a state the operator can enter by accident
 * with a scroll wheel.
 */
/**
 * Is this pane in one of the fleet's sessions, whatever is running in it?
 *
 * ⚠️ Three tiers now, and the distinction between this one and
 * `isAgentSession` is the difference between restart working and restart being
 * useless in the case it matters most.
 *
 * `isAgentSession` additionally requires a live Claude process. Gating RESTART
 * on that was too strict in a way that inverted the feature: an agent that has
 * crashed back to a shell inside its own `*-discord` session has no Claude
 * process, so it classified `stopped` and its Restart button answered "we are
 * not confident that card is one of your agents". That sentence is untrue — it
 * plainly is one of your agents — and a crashed agent is the single most
 * valuable thing a Restart button can act on. The guard refused precisely the
 * case the feature exists for.
 *
 * The hazard restart was actually exposed to is an unrelated session that
 * merely COLLIDES with an agent's name (`tmux new -s mikey`).
 *
 * ⚠️ The suffix test does NOT close that on its own any more, and this comment
 * claimed it did for one commit after it stopped being true — which is worse
 * than saying nothing, because the claim is what stops the next reader checking.
 * Once the process arm below was added, an impostor session RUNNING CLAUDE
 * passes this function: `isFleetSession({session:'mikey', command:'2.1.212'})`
 * is `true`. What actually closes the collision now is `rank`, which puts every
 * named-ours pane above an unnamed one so the impostor cannot win the name. The
 * gate here answers "could this be an agent at all"; `rank` answers "which pane
 * IS this agent". Both are needed and only the second resolves a collision.
 *
 * `restart-bot.sh` refuses independently when there is no `com.<name>.discord`
 * plist, so a name that is not a real service cannot reach launchd either.
 *
 * What this deliberately does NOT stop is somebody opening a session literally
 * called `<agent>-discord` by hand. That is not the accident this guards
 * against, and anyone able to do it can run `restart-bot.sh` directly.
 */
/**
 * The canonical "this command IS Claude" test, in ONE place.
 *
 * ⚠️ Written out three times before this: in `isFleetSession`, in
 * `isAgentSession`, and in `rank`. The header of this file condemns exactly
 * that, and `isAgentPane` obeys it — but `rank`, the function that decides
 * WHICH PANE a destructive action reaches, carried a private copy. Loosening
 * the rule in the two that read as "the check" would have silently demoted every
 * real agent a tier in `rank` with no test noticing.
 */
function isNativeClaude(command) {
  return /^[0-9]+\.[0-9]+\.[0-9]+$/.test(String(command || '').trim());
}

/**
 * Is a Claude process running in this pane? ONE definition, used by everything.
 *
 * ⚠️ There were two, and the looser one decided what the board asserted.
 * `classify` asked `isClaudeRunning`, a DENYLIST of six shell names, while
 * `isAgentSession` asked an ALLOWLIST. So `vim`, `ssh`, `python3`, `less` — and
 * `-zsh`, a login shell, which is not in the denylist at all despite this
 * branch's own tests using it as the crashed case — were all "Claude is
 * running" to `classify`.
 *
 * The consequence was not theoretical: a crashed agent whose only remaining
 * pane is an editor won its name in `rank`, then `classify` scraped that
 * editor's screen and reported `idle` if the buffer contained "Worked for",
 * `needs_you` if it contained "Do you want to proceed", `rate_limited` if it
 * contained "rate limit". **The board reported a healthy state for a crashed
 * agent, on the one card whose Restart button exists for that case.**
 *
 * Matched against the fleet's canonical rule
 * (`~/.claude/scripts/lib/claude-process-classify.sh`): a strict three-segment
 * version, or one of the legacy names, because an npm-global install fronts as
 * `node`.
 */
function isClaudeCommand(command) {
  const c = String(command || '').trim();
  return isUnambiguousClaude(c) || c === 'node';
}

/**
 * Claude, with no other plausible reading of the command name.
 *
 * ⚠️ The distinction that matters to `rank`: `node` is shared with every dev
 * server, REPL and build watcher on the machine, so it cannot outrank an
 * agent's own crashed shell. A version string, `claude` and `claude.exe` are
 * shared with nothing, so they must.
 */
function isUnambiguousClaude(command) {
  const c = String(command || '').trim();
  return isNativeClaude(c) || c === 'claude' || c === 'claude.exe';
}

function isFleetSession(pane) {
  if (!pane) return false;

  /* ⚠️ THE SIGN-IN SESSION IS NOT AN AGENT (#603, Josh met the card live:
     "This weird Kosmos Connect thing popped up in my agents"). It is the
     connect flow's own disposable tmux session, and it RUNS claude, so the
     process arm below claims it for the fleet whatever it is called -- the
     name refusal in create.js never touched this path. Refused here at the
     TOP, before either arm, on the constant exported where the session is
     created: anywhere later and the pane is already restartable and
     typeable as an agent. EXACT match, so an agent someone really names
     kosmos-connect2 keeps both arms. A LEFTOVER session (a mid-sign-in
     server death, connect.js's own documented case) is exactly when a
     person meets this, so the guard must not depend on the session being
     short-lived. */
  if (pane.session === connect.SESSION) return false;

  // ⚠️ EITHER a session we recognise by name, OR a pane visibly running Claude.
  //
  // This used to require `/-discord$/` and nothing else, which meant an agent
  // that was not a Discord bot was invisible to every check here: not
  // restartable, not typeable, effectively unmanaged. That is a straight
  // contradiction of the product's own second paragraph ("Not Discord as the
  // surface"), and it was load-bearing rather than cosmetic — it is why the
  // install instructions grew a Discord developer-portal step nobody should
  // have to take.
  //
  // Both arms are needed, and each covers what the other cannot:
  //
  //   - The NAME arm keeps a CRASHED agent ours. Its pane is a shell, so there
  //     is no Claude process to see, and restart is the whole reason to care
  //     about it. Only the session name still says whose it is.
  //   - The PROCESS arm is what removes the Discord coupling. A native Claude
  //     install fronts as a strict three-segment version, which nothing else on
  //     a machine looks like, so it is evidence on its own whatever the session
  //     is called.
  //
  // Deliberately NOT in the process arm: `node`. An npm-global Claude install
  // fronts as `node`, and so does every dev server, REPL and build watcher. A
  // bare `node` pane is claimed only via the name arm, because trusting it
  // alone would make `/clear` typeable into a webpack watcher — the exact
  // hazard these checks exist for.
  if (isNamedOurs(pane)) return true;
  return isNativeClaude(pane.command);
}

function isAgentSession(pane) {
  if (!isFleetSession(pane)) return false;

  // ⚠️ An ALLOW list, not a deny list.
  //
  // `isClaudeRunning` merely excludes six known shell names, so inside a
  // `*-discord` session every other command passed: `vim`, `nvim`, `node`,
  // `less`, `ssh`, `python3` all classified as an agent pane, and the comment
  // above claimed it stopped an editor or a REPL. It stopped neither.
  //
  // Matched against the fleet's CANONICAL rule rather than a rule invented
  // here: `~/.claude/scripts/lib/claude-process-classify.sh` accepts a strict
  // three-segment version (the native install fronts as `2.1.212`) or one of
  // the legacy names, because an npm-global install fronts as `node`. A
  // two-segment form was accepted here for one round, which the canonical rule
  // deliberately excludes to avoid matching an unrelated numeric-named process,
  // and the legacy names were rejected, which silently removed this feature for
  // any agent on an npm install.
  //
  // ⚠️ AND CODEX, keyed on the COMMAND, not on `pane.runner` (#2192). A
  // Kosmos-created OpenAI agent runs the managed native codex binary (a Mach-O
  // executable), so its pane fronts as `codex`, which this Claude-only check
  // returned false for, so the runner came online but the board could not see
  // it: the "nothing is running under that name yet" gold box, and a pane that
  // renders but cannot be typed into. A node-fronting codex (the homebrew npm
  // launcher) already passed via `node` above, which is why the dev box never
  // showed this and a fresh install does.
  //
  // ⚠️ `pane.command`, deliberately NOT `pane.runner === 'codex'`. This is the
  // LIVE-PROCESS tier (see the three-tier header): a running agent shows the
  // agent process in its command. `@kosmos_runner` is a session marker that
  // SURVIVES a crash back to a shell, so keying on it here would report a crashed
  // codex agent as running, the exact "too loose" hazard the header guards. The
  // crash case stays `isFleetSession` (restartable, via its NAME arm) and
  // `isAgentSession` false, the same running-vs-crashed split the Claude path
  // has. `codex`/`codex.exe` matches only two literal names (see
  // `isCodexCommand`), so this reintroduces no `node`-style dev-server hazard in
  // THIS tier.
  //
  // ⚠️ Scope of the parallel, stated precisely: it is the running-vs-crashed
  // split in `isAgentSession`/`rank`, NOT fleet-membership INFERENCE.
  // `isFleetSession`'s process arm deliberately gets no codex fallback: it
  // infers membership for an UNNAMED pane from a native-Claude version string
  // because nothing else on a machine fronts as one, whereas a bare `codex` is
  // ambiguous the way `node` is (a person can run the codex CLI by hand), so an
  // unclaimed `codex` pane must NOT be claimed as ours. A Kosmos codex agent is
  // recognised by its `@kosmos_agent` claim (the name arm), which is why keying
  // membership on the command is unnecessary here and would be the looser,
  // wrong direction.
  // #3568: Antigravity's agy is a native binary, so its pane command is `agy` itself. Only for a
  // fleet session (the guard above), so a person's own `agy` in some other pane is never ours.
  // #3953: Grok is a native binary too (see isGrokCommand). Missing here, a running Grok agent on a
  // Mac was never "running" to the board: Josh's first Grok agent, "has not come up".
  return isClaudeCommand(pane.command) || isCodexCommand(pane.command) || isAntigravityCommand(pane.command)
    || isGrokCommand(pane.command);
}

/**
 * ⚠️ DERIVED from `isAgentSession`, not a second copy of its rule. Writing the
 * suffix test and the command allowlist out again here is the defect this
 * codebase has shipped more times than any other: one fact derived in two
 * places, the two drifting, and the looser one deciding the dangerous path.
 * This adds exactly one clause and inherits the rest.
 */
function isAgentPane(pane) {
  if (!isAgentSession(pane)) return false;

  // ⚠️ Not while the pane is scrolled back in copy-mode. There, keystrokes go
  // to copy-mode bindings rather than the composer, so nothing is compacted or
  // cleared and the route would still answer "we asked it to". This clause is
  // about TYPING, which is why restart asks `isAgentSession` instead.
  //
  // ⚠️ `=== '0'`, an ALLOWLIST, not `!== '1'`. The negative form ruled a pane
  // typeable whenever `inMode` was anything unexpected — undefined, empty, a
  // value from a future tmux — which is asserting the safe answer from an
  // absence of information. `parsePanes` already defends that default at the
  // boundary, and defending one fact in only one of the two places that decide
  // it is precisely the shape this codebase keeps shipping: any caller holding
  // a pane object it did not get from the parser got the permissive answer.
  return pane.inMode === '0';
}

/**
 * The columns we ask tmux for, in order.
 *
 * ⚠️ ONE list, used to build the format string AND to read the answer back.
 *
 * These were two separate literals: a format string here and a positional
 * destructure below. Nothing tied them together, so deleting `#{pane_in_mode}`
 * from the format, or reordering any column, left the whole suite green while
 * `inMode` silently held the pane TITLE. `inMode !== '1'` is then true for every
 * pane, and every copy-mode pane classifies as typeable — which is precisely
 * the case the copy-mode clause was added to refuse, disabled by an edit
 * nowhere near it.
 *
 * `title` is last on purpose: it is the only field that can itself contain a
 * tab, so it absorbs the remainder rather than shifting every column after it.
 */
const PANE_COLUMNS = [
  { key: 'session', fmt: '#{session_name}' },
  { key: 'pane', fmt: '#{window_index}.#{pane_index}' },
  { key: 'command', fmt: '#{pane_current_command}' },
  { key: 'inMode', fmt: '#{pane_in_mode}' },
  // ⚠️ The CLAIM, and it must sit before `title` — `title` is `rest: true`, so
  // it absorbs every remaining tab and anything after it would be swallowed.
  //
  // This is a tmux user option Kosmos sets on the session it creates. It reports
  // empty for every session that does not have one, which is what makes it
  // evidence rather than a naming convention.
  { key: 'claim', fmt: '#{@kosmos_agent}' },
  /* The RUNNER, recorded by the supervisor at launch beside the claim
     (#245). Needed because pane_current_command cannot carry it: the
     homebrew codex fronts as `node` (an npm launcher), which is also on
     Claude's own command allowlist -- so inferring the runner from the
     command routes a codex pane through the Claude classifier. MEASURED,
     on the first live codex agent this machine ran. Empty for every pane
     that predates the option, which correctly means claude. */
  { key: 'runner', fmt: '#{@kosmos_runner}' },
  /* #5333: which run's sender token this session started with (the supervisor stamps it beside the claim; an
     instance is a label, not a secret). The board asks the token store whether that run's token is still on file,
     so a person can be told when a running agent has lost its link. Empty for a session that predates it. */
  { key: 'tokenInstance', fmt: '#{@kosmos_token_instance}' },
  { key: 'title', fmt: '#{pane_title}', rest: true },
];

const PANE_FORMAT = PANE_COLUMNS.map((c) => c.fmt).join('\t');

/**
 * Is this line actually a pane, or something we cannot read?
 *
 * ⚠️ `PANE_FORMAT` is TAB-separated, and when the separator is absent every
 * field but the first is missing — so the whole line landed in `session` and
 * the rest defaulted, producing a syntactically valid agent whose name was the
 * entire raw line and whose target was `<whole line>:undefined`.
 *
 * That is not hypothetical. It happened on this machine: without a UTF-8
 * locale, **tmux sanitises its own format output** and replaces the tabs with
 * underscores (bisected: `PATH` alone gives mangled output, `PATH`+`LANG`
 * gives correct). The board then showed thirteen agents named
 * `angel-discord_0.0_2.1.223_0__ …` — populated, confident, and wrong, with
 * those entries carrying a name, a rank and a target into everything
 * downstream, where `safeKey` would happily sanitise one into a collision with
 * a real agent's key.
 *
 * ⚠️ THE RULE IS "IS THE SESSION A FIELD", NOT "ARE ALL THE FIELDS THERE", and
 * the difference is a decision, not an oversight.
 *
 * Requiring every column would also reject a TRUNCATED line — and this module
 * deliberately keeps those. A short line still names a session we can identify,
 * and the missing fields default to the UNSAFE answer (`inMode` defaults to in
 * copy-mode, a missing `command` classifies `unknown` rather than `stopped`),
 * which is handled and tested. Dropping them would hide a running agent from
 * the board, which is the same class of harm as showing a garbage one, pointed
 * the other way.
 *
 * What makes the mangled line different is that NOTHING about it can be
 * identified: with no separator at all, `session` is the whole line, so there is
 * no agent to be conservative about.
 *
 * ⚠️ "A separator somewhere" is NOT enough, and the first version of this rule
 * was exactly that. `title` is the one field that can itself contain a tab (see
 * the format note above, and the test for tab-carrying titles), so a mangled
 * line whose title happened to hold one sailed through and produced the very
 * garbage agent this exists to reject — reproduced: a line reading
 * `angel-discord_0.0_…_ Working<tab>on<tab>the thing` parsed as an agent named
 * `angel-discord_0.0_…_ Working`, with `rejected: 0`, so nothing refused and
 * nothing was counted.
 *
 * So the second field is CHECKED FOR SHAPE. `#{window_index}.#{pane_index}`
 * is always two integers separated by a dot, tmux always produces it, and no
 * mangled line can fake it. A truncated `session<tab>0.0` still passes, which
 * keeps the deliberate policy above intact.
 *
 * ⚠️ A mistake in OUR OWN format string is a different problem and is not
 * caught here. It is also not constructible in the form the issue imagined:
 * `PANE_FORMAT` is derived by joining `PANE_COLUMNS` with a tab, so a `\t`
 * cannot be dropped from it by hand. What can happen is a column being added,
 * removed or reordered, and the round-trip test over a hand-built line catches a
 * merge or a reorder — though not an appended column, which nothing currently
 * would. That is a gap in the tests rather than something this guard should
 * try to cover.
 */
const PANE_INDEX_SHAPE = /^\d+\.\d+$/;

function isParseable(line) {
  const parts = String(line).split('\t');
  return parts.length > 1 && PANE_INDEX_SHAPE.test(parts[1]);
}

/**
 * Parse `list-panes -F PANE_FORMAT` output, and say what could not be read.
 *
 * ⚠️ REJECTING IS ONLY HALF THE FIX, and the missing half is the one that cost
 * fourteen hours. Dropping unreadable lines silently turns "tmux told us
 * something we cannot understand" into "there are no agents" — which is exactly
 * what the board displayed, all night, while thirteen agents were running. An
 * empty board and an unreadable one look identical and mean opposite things.
 *
 * So the count travels with the panes, and `listPanes` refuses rather than
 * serving an empty fleet it cannot vouch for.
 */
function readPanes(out) {
  if (!out) return { panes: [], rejected: 0, rejectedLines: [] };
  const lines = out.trim().split('\n').filter(Boolean);
  const panes = parsePanes(out);
  /* 🛑 #1704: "rejected" is the count of lines we genuinely COULD NOT READ (they
     fail isParseable), NOT `lines.length - panes.length`. parsePanes now drops a
     line for THREE reasons -- unparseable, the board's own sign-in session, and
     (new) every OTHER Kosmos's panes, since `list-panes -a` enumerates the whole
     shared tmux server. The last two are deliberate EXCLUSIONS, not read
     failures, so lines-minus-panes would raise a false "N lines could not be
     read" alarm the moment two worlds run on one Mac. Deriving `rejected` and
     `rejectedLines` from the SAME isParseable pass also means the count and its
     shown sample can never drift (they did, once this filter grew a third
     reason -- the exact drift the old lines-minus-panes comment feared).
     #734: the lines ride along (bounded: three, one line each, 160 chars) so the
     board can SHOW what it could not read, not only count it -- a title is text
     an agent wrote and reaches a screen, hence the bound. */
  const unparseable = lines.filter((l) => !isParseable(l));
  const rejectedLines = unparseable.slice(0, 3).map((l) => oneLine(l, 160));
  return { panes, rejected: unparseable.length, rejectedLines };
}

/**
 * Parse `list-panes -F PANE_FORMAT` output. Pure, so it can be tested.
 *
 * ⚠️ It DROPS lines it cannot read (see `isParseable`) and says nothing about
 * how many. That silence is the fourteen-hour failure in miniature, so anything
 * that needs to tell "no agents" from "an answer we could not read" must use
 * `readPanes`, which returns the count alongside.
 */
function parsePanes(out) {
  if (!out) return [];
  return out.trim().split('\n').filter(Boolean).filter(isParseable).map((line) => {
    const parts = line.split('\t');
    const raw = {};
    PANE_COLUMNS.forEach((col, i) => {
      raw[col.key] = col.rest ? parts.slice(i).join('\t') : parts[i];
    });
    const session = raw.session || '';
    /* #1704: a board's roster is its OWN Kosmos. agentNameFromSession maps the
       session's launch key to the bare agent name IN THIS WORLD, then strips a
       Discord bridge's -discord (on the NAME, never the raw session; see there),
       or answers null for another Kosmos's session (dropped in the filter below).
       One function, shared with the outbox's keep-time sender (#1704 PR2), so the
       name a kept send is filed under is the name this roster shows.
       ⚠️ EXCEPT A WINDOWS ROW, which is already this Kosmos's: win32roster emits
       only sessions recorded in THIS world's store (store.ROOT/win32-sessions),
       under the agent's plain name. Keying it again dropped every Windows row on a
       named-world board, which then could not see, pause, restart or message any
       of its agents. So a Windows row is named in the world its plain name reads
       as (the default one): the same function, -discord strip and all, without the
       second world filter. */
    const rowWorld = require('./win32roster').isWin32Pane(raw)
      ? launchidentity.DEFAULT_WORLD_ID
      : launchidentity.currentWorldId();
    return {
      name: launchidentity.agentNameFromSession(session, rowWorld),
      session,
      // Kept, not just folded into `target`: choosing one pane per session
      // needs to compare indexes, and re-parsing them back out of the target
      // would be a second derivation of something we already had.
      pane: raw.pane || '',
      target: `${session}:${raw.pane}`,
      // ⚠️ `null`, not `''`. An empty string reaches `classify` as "not a Claude
      // command", which answers `stopped` at STRUCTURED confidence — a
      // confident structural claim that an agent is not running, derived
      // entirely from a field that was MISSING. That is the move the `inMode`
      // default three lines below explicitly refuses, made in the same
      // function.
      // ⚠️ Empty counts as absent, matching the `inMode` default below rather
      // than merely claiming to. The first version handled only `undefined`, so
      // a dead or `remain-on-exit` pane reporting an EMPTY command still
      // reached `classify` as "not Claude" and answered `stopped` at
      // STRUCTURED confidence — the same confident claim from no information,
      // in the same function, under a comment asserting parity it did not have.
      command: raw.command == null || raw.command === '' ? null : raw.command,
      // '1' when the pane is scrolled back in copy-mode, where keystrokes go to
      // copy-mode bindings rather than to the composer.
      //
      // ⚠️ Defaults to '1' (in copy-mode), not '0'. A truncated or malformed
      // line leaves this undefined, and defaulting to '0' meant "not in copy
      // mode, safe to type" — asserting the safe answer from an absence of
      // information, which is the one thing this codebase refuses to do.
      inMode: raw.inMode === undefined || raw.inMode === '' ? '1' : raw.inMode,
      // ⚠️ Kosmos's claim on the session. Empty for every session it did not
      // create, which is what makes it evidence rather than a convention.
      //
      // ⚠️ AND THE LESSON: this field existed in `PANE_COLUMNS` and was parsed
      // into `raw` and then **silently dropped**, because this return builds its
      // object by hand. `PANE_COLUMNS` was introduced so the format and the
      // parser could not drift — and the drift moved one step downstream, to
      // the parser and the object it returns. The round-trip test did not catch
      // it because it asserted the fields it already knew about.
      //
      // Adding a column is therefore TWO edits, and the test below now asserts
      // that every column reaches the output so the next one cannot be lost the
      // same way.
      claim: raw.claim || '',
      /* Empty means claude, the same absent-means-default the supervisor's
         optional runner argument carries (#245). Normalised to the runner
         words the classifier dispatches on (codex, gemini, grok, antigravity;
         empty is claude), so a truncated line cannot invent a runner. */
      runner: raw.runner === 'codex' ? 'codex' : raw.runner === 'gemini' ? 'gemini' : raw.runner === 'grok' ? 'grok' : raw.runner === 'antigravity' ? 'antigravity' : raw.runner === 'muse' ? 'muse' : '',
      tokenInstance: /^[0-9a-f]+$/.test(raw.tokenInstance || '') ? raw.tokenInstance : '',   // #5333: hex only, as minted
      title: raw.title || '',
    };
  /* ⚠️ AND THE ROW ITSELF (#603's other half, MEASURED before believed):
     the isFleetSession guard above was applied alone first, and the board
     still drew the card -- snapshot() maps every pane and consults fleet
     membership for ACTIONS, not for row existence. So the sign-in session
     is dropped here too, at the one parse both roster readers share, on
     the same exported constant. Two questions, one constant: may this
     pane act as fleet (the guard), and does it get a row at all (this).
     The guard stays even though parse-fed flows can no longer reach it:
     it is the defence for any caller handing a pane-shaped object that
     did not come through this parse. */
  }).filter((p) => p.session !== connect.SESSION && p.name !== null);
}

/**
 * Where the raw `list-panes` output comes from.
 *
 * ⚠️ A seam, and it exists for one reason: without it the WIRING is unpinnable.
 * `onePanePerSession` had three tests and deleting its call from `snapshot()`
 * left all of them green, because every pane on this machine is already a
 * distinct session — the duplicate case cannot be arranged on a live fleet, so
 * a test that reads the real board can never fail. The same shape as
 * `setRunner` in `engine/lifecycle.js`, and for the same reason.
 *
 * Read-only either way: this replaces where the TEXT comes from, never what is
 * done with it, so it cannot be used to reach a real agent.
 */
let paneSource = null;

function setPaneSource(fn) { paneSource = typeof fn === 'function' ? fn : null; }

/* #1078: the created-never-run roster source. Same seam shape and same reason as
   `setPaneSource` above: an agent Kosmos created but has NEVER RUN has a launchd
   job + worker dir but no pane and no live beat, so neither the tmux source nor
   `panelessKeys` (which requires a live beat) sees it, and the board's empty state
   told a person holding unrun agents to "create your first". A source hands
   `snapshot()` the safeKey'd names of those agents (see engine/createdroster.js);
   default null makes the whole change additive -- `snapshot()` is byte-identical
   until a caller wires it, and every existing test sees no created cards. */
let createdSource = null;

function setCreatedSource(fn) { createdSource = typeof fn === 'function' ? fn : null; }
/* #4845: the safeKey'd names of every agent Kosmos created on this computer (running or not, and removed but still
   restorable: Restore brings its job back under the same key), from the same source the board's created rows come
   from. [] where there is none (Windows, tests that set none) or when it cannot be read. */
function createdKeys() {
  if (!createdSource) return [];
  try { const k = createdSource(new Set(), { includeRemoved: true }); return Array.isArray(k) ? k : []; } catch { return []; }
}

/* kosmos#5957: createdKeys, but a source that throws or answers a non-list THROWS instead of reading as "none", so the
   name check refuses rather than passing a stopped agent's name as free. [] when no source is wired. */
function createdKeysStrict() {
  if (!createdSource) return [];
  const k = createdSource(new Set(), { includeRemoved: true, strict: true });
  if (!Array.isArray(k)) throw new Error('the created agents could not be read');
  return k;
}

function listPanes() {
  const out = gathered ? gathered.out : paneSource ? paneSource() : tmuxPanes();   // #7693: the gather's list, so list and text agree
  /**
   * ⚠️ TMUX COULD NOT BE ASKED AT ALL, which is not an empty machine either —
   * and this case was missing while the one below it was carefully handled.
   * `sh` swallows a failed spawn and returns null, so on a machine where tmux
   * is not installed (or not on PATH) `readPanes(null)` produced zero panes and
   * zero rejects, and the board reported a machine with no agents off a look
   * that never happened. That is the exact failure the comment below describes
   * — "a mangled answer and no answer were indistinguishable" — with the third
   * case, NO ANSWER AT ALL, still indistinguishable from an empty fleet.
   *
   * `paneSource` returning null is the same fact from the test seam, so both
   * go through here.
   */
  if (out === null || out === undefined) {
    throw new Error('we could not see what is running on this computer');
  }
  const { panes, rejected, rejectedLines } = readPanes(out);

  /**
   * ⚠️ TMUX SPOKE AND WE UNDERSTOOD NONE OF IT. That is not an empty machine,
   * and the difference is the whole reason this module exists.
   *
   * Refusing here reaches the board as its "we cannot read the agents right
   * now" state, which says plainly that it is not claiming they are fine.
   * Returning an empty list instead would render as a machine with no agents —
   * which is what this board showed for fourteen hours while thirteen were
   * running, because a mangled answer and no answer were indistinguishable.
   */
  if (rejected > 0 && panes.length === 0) {
    /* 🔑 SHOW A LINE OF IT. "We could not make sense of what came back" is
       honest and unactionable; the answer is in the shape of what came back and
       one line of it names the cause outright. Josh's board, 2026-08-22, said
       exactly that sentence for an hour while the mangled line underneath it
       would have read anna_0.0_2.1.237_0___ and pointed straight at the
       missing locale.
       ⚠️ ONE LINE AND BOUNDED. A pane title is arbitrary text somebody's agent
       wrote, and this reaches a screen. */
    /* jargon-ok:tmux — a detail line; see the rule above `tmuxPanes`. */
    LAST_LOOK_PROBLEM = `tmux answered and we could not read it. It came back like this: ${oneLine(String(out).split('\n')[0], 160)}`;
    throw new Error('we could not make sense of what came back');
  }
  // Some read, some did not: the fleet is shown, and the gap is RETURNED
  // alongside it rather than quietly closed, so `snapshot` can put it in the
  // counts. Returned rather than stashed in module state — the first version
  // used a module-level variable and justified it as avoiding a second
  // derivation, which was not true: threading it costs one destructuring and
  // cannot go stale.
  return { panes, rejected, rejectedLines };
}

/**
 * One entry per agent NAME, not per pane and not per session.
 *
 * ⚠️ `list-panes -a` returns every pane, and the roster mapped straight over
 * it. A `*-discord` session with a split window produced two cards with the
 * same name, the same commitment record and the same `data-fresh` value — and
 * both the card click and the action route resolve an agent by `.find()`, which
 * takes whichever sorted first. So the operator could click the card for one
 * pane and have the keystrokes go to the other.
 *
 * ⚠️ Keyed on NAME rather than session, because the roster STRIPS `-discord`
 * without requiring it: `kappa` and `kappa-discord` are two sessions and one
 * agent name, which is the same collision one level up.
 *
 * A name with no agent pane still yields one entry, because the board must show
 * something it cannot read rather than hiding it — but it will be an entry that
 * `isAgentPane` refuses, which is the honest answer for it. See `rank` for
 * which pane represents the name.
 */
/**
 * Does the SESSION NAME say this pane is ours?
 *
 * Separated from `isFleetSession` because the two arms of that function are not
 * equally strong evidence and `rank` has to tell them apart. The name is
 * evidence of WHOSE a pane is. A Claude process is evidence only that SOMEONE's
 * Claude is running there.
 */
function isNamedOurs(pane) {
  if (!pane) return false;

  // ⚠️ THE CLAIM ARM, and it is what makes an agent Kosmos creates recognisable.
  //
  // Before this, the only evidence a pane belonged to the name it is filed under
  // was a `-discord` suffix — so an agent Kosmos created itself came back
  // anonymous and unwritable, because it has no reason to carry a naming
  // convention from our dev environment. The gate was right and its only
  // evidence was wrong.
  //
  // The claim is a tmux user option Kosmos sets on the session at creation, and
  // it beats a file on disk in the way that matters: **it dies with the
  // session**. A stranger opening a session with the same name does not inherit
  // it, and there is no stale record to reconcile — the two failure modes a
  // claims file on disk would have had.
  //
  // ⚠️ It must match the pane's own SESSION, not merely be present. A claim
  // naming a different session is somebody else's claim, and reading "has a
  // claim" as "is ours" would be the borrowed-name hole rebuilt out of new parts.
  //
  // 🔑 #1704: THE SESSION, NOT THE ROSTER NAME. The supervisor stamps
  // @kosmos_agent with its own $SESSION (agent-supervisor.sh sets and re-checks
  // it against `-t "$SESSION"`), which for a named world is the launch KEY
  // `<name>+<world>`. parsePanes now reports `pane.name` as the BARE in-world
  // name (`ava`), so `claim === pane.name` would be `ava+qa === ava` and every
  // named-world agent would come back anonymous. `pane.session` is the raw tmux
  // session, i.e. the same key the claim carries, and it equals the bare name in
  // the default world, so this holds on both.
  //
  // ⚠️ KOSMOS writes this, never the agent, and that is a CONVENTION rather
  // than an enforcement — worth stating precisely, because the sentence used to
  // read as a guarantee the mechanism does not provide. Any local process can
  // run `tmux set-option -t <name> @kosmos_agent <name>` and be treated as
  // ours, exactly as any local process can open a session called
  // `<name>-discord` and be treated as ours by the legacy arm below. So this
  // arm is no weaker than the one it extends, and neither is a defence against
  // a process already running as you — which could rewrite the instruction file
  // directly anyway.
  //
  // What the claim actually buys is that it DIES WITH THE SESSION: there is no
  // stale record for a stranger to inherit later, which is the failure a claims
  // file on disk would have had.
  //
  // The legacy arm: the existing fleet carries the `-discord` suffix and no
  // claim, and must keep working untouched.
  //
  // Both arms are ONE function, launchidentity.paneSessionIsOurs, which the
  // outbox keep also uses to accept a profile-less agent window (#1704 PR2), so
  // the keep and this roster tie cannot drift apart.
  return launchidentity.paneSessionIsOurs(pane.session, pane.claim);
}

/**
 * How much this pane deserves to be the card for its name. Lower wins.
 *
 * ⚠️ FIVE tiers, because two different pairs of cases used to tie here and a tie
 * falls through to pane index — which compares indexes across unrelated sessions,
 * i.e. picks arbitrarily. Both ties were introduced by the commit that removed
 * the Discord coupling from `isFleetSession`, and both were wrong-agent bugs of
 * exactly the kind this branch exists to prevent:
 *
 *   1. `tmux new -s mikey` with Claude running in it now satisfied
 *      `isAgentSession` via the new process arm, so the impostor tied with the
 *      real `mikey-discord` at tier 0. tmux lists `mikey` first, so the impostor
 *      WON: the real agent vanished from the board, and the surviving card read
 *      the real agent's commitments, typed `/clear` into the impostor's pane,
 *      and then tombstoned the real agent's record. One conversation destroyed,
 *      the cost of a different one displayed, and a false claim that the real
 *      agent's holdings were gone while they were intact.
 *   2. Inside a genuine `zeta-discord`, a `node` pane (a build watcher in a
 *      split) tied with the real agent's version-string pane, because
 *      `isAgentSession`'s legacy arm accepts `node` for npm-global installs.
 *      Pane `0.0` won, so `/clear` and a bare Enter were typed into a process
 *      that EXECUTES text rather than reading it as a slash command.
 *
 * ⚠️ CRASHED OUTRANKS LEGACY, and that ordering is deliberately the less
 * convenient one. Inside a real `<agent>-discord` session, a bare `node` pane
 * cannot be told apart from the agent itself: an npm-global Claude install
 * fronts as `node`, and so does a build watcher in a split. Ranking `node`
 * higher meant that when the agent CRASHED to a shell, the watcher won the name
 * — so the board reported "we cannot tell" instead of "not running", hiding the
 * crash on the one card whose Restart button exists for it, and if the
 * watcher's tail ever matched an idle marker, `/clear` plus a bare Enter went
 * into a `node` process, which EXECUTES text rather than reading it.
 *
 * Both readings are wrong in one direction or the other, so the tie is settled
 * on which wrongness is recoverable:
 *
 *   - Picking the shell when `node` was really an npm-global agent: the board
 *     says `stopped` for something that is running, and typing is refused.
 *     **Restart still works** (the session name is still ours), which is the
 *     recovery, and the operator can see the pane themselves.
 *   - Picking `node` when it was really a watcher: the board hides a crash and
 *     may type an executable string into an unrelated process. **Nothing
 *     recovers that.**
 *
 * ⚠️ So the known cost, stated rather than discovered: an npm-global agent that
 * shares its session with any shell pane reads as `stopped` and is
 * restart-only. That is a real regression for that setup and it is the price of
 * not typing into a build watcher.
 *
 * ⚠️ The tier is WIDER than "a shell": `RANK_NAMED_CRASHED` is every named-ours
 * pane that is not native Claude and not one of the legacy names, so `vim`,
 * `ssh`, `python3`, `less` and `man` all land in it and outrank a `node` pane.
 *
 * That used to matter twice over, because `classify` held a SECOND and looser
 * definition of "no Claude here" — a six-name shell denylist — so a winning
 * `vim` pane was not reported as stopped, its screen was scraped instead, and
 * `idle`, `working`, `needs_you` and `rate_limited` were all reachable from
 * arbitrary text. **That is fixed**: `classify` and `isAgentSession` both derive
 * from `isClaudeCommand` now, and `status.test.js`'s "a crashed agent is
 * reported stopped, not scraped off whatever replaced it" pins it for six
 * commands.
 *
 * ⚠️ This note described that gap as OPEN for one commit after the same commit
 * closed it — a comment claiming a defect that no longer exists, which is the
 * inverse of the failure this file keeps warning about and just as costly: the
 * next reader either chases a phantom or "fixes" it by re-loosening `classify`,
 * which is the actual bug.
 *
 * ⚠️ The ordering principle, and the reason a crashed agent outranks a stranger:
 * **the session name is the only evidence of WHOSE a pane is.** A Claude process
 * in a session we cannot name is somebody else's Claude. So every named-ours
 * pane, including one that has crashed to a shell, beats an unnamed one — which
 * is also the case restart exists for.
 *
 * This does NOT re-couple anything to Discord. A non-Discord agent still ranks
 * (tier 3), still appears, and is still typeable. The name only settles a TIE
 * against a same-named session that does carry the suffix.
 */
const RANK_NAMED_RUNNING = 0;   // ours by name, an unambiguous agent process
const RANK_NAMED_CRASHED = 1;   // ours by name, fallen back to a shell
const RANK_NAMED_LEGACY = 2;    // ours by name, AMBIGUOUS process — `node` only
/**
 * ⚠️ Everything ours by CLAIM sits below everything ours by SUFFIX, whatever is
 * running in either.
 *
 * The first version of this tie-break only preferred a suffixed pane that was
 * running unambiguous Claude, which left the hole one step along: a real
 * `angel-discord` CRASHED to a shell ranks `NAMED_CRASHED`, and a claimed
 * impostor running Claude ranks `NAMED_RUNNING`, so the impostor still won the
 * name. Measured — the roster came back with the impostor alone, and the real
 * agent was off the board.
 *
 * That case is the worst one available: the crash is hidden on the very card
 * whose Restart button exists for it, and `knownAgent` is satisfied through the
 * impostor, so a write still reaches the REAL agent's boot file while the
 * screen shows somebody else's pane. Under `main`'s ladder the crashed real
 * agent kept its card; the claim arm is what put it at risk, so the offset is
 * unconditional rather than conditional on what the impostor happens to run.
 *
 * Within either group the order is unchanged, and a claimed agent with no
 * suffixed twin — every agent this product creates — is unaffected, because the
 * offset applies uniformly to every pane in its name group.
 */
const RANK_CLAIM_ONLY = 3;      // added to any named-ours pane with no suffix
const RANK_INFERRED = 7;        // not ours by name; a Claude process says maybe
const RANK_NONE = 8;

function rank(pane) {
  if (isNamedOurs(pane)) {
    /* ⚠️ THE SUFFIXED PANE WINS A TIE, and adding the claim arm is what made
     * that necessary.
     *
     * `onePanePerSession` keys on the board NAME, and `angel` and
     * `angel-discord` are one name. Before the claim existed only the suffixed
     * session could be "ours", so the tie could not arise. Now any local
     * process can run `tmux new -s angel` and `set-option @kosmos_agent angel`,
     * and both panes rank identically at pane 0.0 — so the winner was whichever
     * tmux happened to list first. Measured on this code: the roster came back
     * with ONE entry, the impostor's, and the real agent was not on the board
     * at all. Everything keyed on the name then followed it: the instruction
     * reads and writes, and the name-keyed gates.
     *
     * A claim is set by us but is not unforgeable — any process running as this
     * user can set the same option. The suffix is the fleet's own convention
     * and is the older, established tie. So when both say "ours", the suffixed
     * one is the agent, and the claim is what recognises the agents WE create,
     * which by construction have no suffixed twin.
     */
    // ⚠️ `claude` and `claude.exe` belong UP HERE with the version string, not
    // down with `node`. Demoting the whole legacy set below a crashed shell
    // over-corrected: `node` is ambiguous because a dev server looks identical,
    // but a pane whose command is literally `claude` is not ambiguous at all.
    // Measured after the first version of this swap: `zeta-discord:0.0 zsh`
    // plus `zeta-discord:0.1 claude` picked the SHELL, so a healthy running
    // agent was reported dead and Clear and Compact were refused for it — and
    // `classify` disagreed, reporting `claude` as running. One fact, two
    // answers, in the two functions this file most recently unified.
    // The suffix is the fleet's own convention and cannot be taken by setting
    // an option; a claim can. So a pane claiming a name it does not carry sits
    // below every pane that carries it, whatever either is running.
    const byClaimOnly = /-discord$/.test(String(pane.session || '')) ? 0 : RANK_CLAIM_ONLY;

    // ⚠️ `codex`/`codex.exe` belongs UP HERE with the version string too
    // (#2192): a running native codex agent is unambiguous exactly as `claude`
    // is, so it must outrank a crashed-shell sibling in its own session. Left
    // out, a native codex pane fell to RANK_NAMED_LEGACY (2) and LOST the tie to
    // a shell at RANK_NAMED_CRASHED (1), the identical `zsh` + `claude` bug the
    // comment above measured, reproduced for codex. Reuses the one
    // `isCodexCommand` source rather than a private copy.
    if (isUnambiguousClaude(pane && pane.command) || isCodexCommand(pane && pane.command) || isAntigravityCommand(pane && pane.command)
      || isGrokCommand(pane && pane.command)) return RANK_NAMED_RUNNING + byClaimOnly; // #3568: agy too; #3953: grok
    // `isAgentSession` accepts these too, but they are weaker: `node` is what a
    // dev server looks like, and inside our own session it must not outrank the
    // pane that is unambiguously Claude.
    if (isAgentSession(pane)) return RANK_NAMED_LEGACY + byClaimOnly;
    return RANK_NAMED_CRASHED + byClaimOnly;
  }

  if (isAgentSession(pane)) return RANK_INFERRED;
  return RANK_NONE;
}

/** `<window>.<pane>` as a sortable number pair. */
function paneOrder(id) {
  const [w, p] = String(id || '').split('.');
  return (Number(w) || 0) * 10000 + (Number(p) || 0);
}

/* kosmos#8321: onePanePerSession folds `kappa` and `kappa-discord` into one row, which is right for a stray shell and hides
   a real problem when both sessions are running an agent: two processes working one agent's folder (measured 11-09 with
   a second launch job). Each name running in more than one session -> one other session's name, the one its row does not
   show. Only unambiguous agent processes count (a `node` pane may be a dev server). */
function twinSessions(panes, shown) {
  const running = (c) => isUnambiguousClaude(c) || isCodexCommand(c) || isAntigravityCommand(c) || isGrokCommand(c);
  const out = new Map();
  for (const row of shown) {
    if (!running(row.command)) continue;
    const other = panes.find((p) => p.name === row.name && p.session !== row.session && running(p.command));
    if (other) out.set(row.name, other.session);
  }
  return out;
}

function onePanePerSession(panes) {
  const bySession = new Map();
  for (const pane of panes) {
    // ⚠️ Keyed on NAME, not session. Every consumer identifies an agent by
    // `name` (the session with `-discord` stripped) — `findAgent`, the card's
    // `data-fresh`, `openFresh`, all `.find()` by name — so deduping by session
    // left the one collision this function exists to prevent wide open:
    // `kappa` and `kappa-discord` are two sessions and ONE name.
    //
    // Measured: both survived as two roster entries called `kappa`, and
    // whichever tmux listed first won every lookup. If the impostor sorted
    // first, the REAL agent's dialog rendered all three options refused with
    // "we are not confident that card is one of your agents" — the exact untrue
    // refusal `isFleetSession` was introduced to eliminate. The two cards also
    // shared a `data-fresh` value and an SVG element id.
    //
    // The preference below already resolves it correctly once they collide:
    // the real agent pane wins over the shell.
    const key = pane.name;
    const held = bySession.get(key);
    if (!held) { bySession.set(key, pane); continue; }

    if (rank(pane) < rank(held)
      || (rank(pane) === rank(held) && paneOrder(pane.pane) < paneOrder(held.pane))) {
      bySession.set(key, pane);
    }
  }
  return [...bySession.values()];
}

/**
 * Where a pane's visible text comes from. The companion to `setPaneSource`.
 *
 * ⚠️ Both seams exist for one reason, and it is a coverage reason rather than a
 * convenience one. Every test of this feature's safety surface sourced its
 * agent from the LIVE roster, so on a machine without a running fleet the whole
 * surface skipped and the suite still reported green: measured at 19 skips,
 * including the cross-site guard, the confirmation token, the alias guard, the
 * `mayTypeInto` call site and the tombstone. A suite that passes on a laptop
 * with no agents while testing none of the dangerous paths is worse than one
 * that fails.
 *
 * `setPaneSource` alone was not enough: a synthetic pane has no real tmux
 * session, so `capturePane` returns null and every agent classifies `unknown`,
 * which the action routes correctly refuse. Both halves are needed to describe
 * an agent that is idle and actionable.
 *
 * Read-only, like its companion: this replaces where the TEXT comes from and
 * nothing about what is done with it, so neither seam can reach an agent.
 */
let paneCapture = null;

function setPaneCapture(fn) { paneCapture = typeof fn === 'function' ? fn : null; }

/**
 * #5949: how the capture reached its last answer for `target`, when it can say: the Windows
 * capture (win32capture) answers { held } while a last good reading stands in for a failed look,
 * { unreadable } when it could not read one and is not holding, or null for a fresh look. Null
 * for any capture without a `note` (tmux, and every test seam). Never throws.
 */
function captureNote(target) {
  if (!paneCapture || typeof paneCapture.note !== 'function') return null;
  try {
    const n = paneCapture.note(target);
    return n && typeof n === 'object' ? n : null;
  } catch { return null; }
}

/* kosmos#10375: { olderCode: true } when `name`'s supervisor started on a different Kosmos version than this board
   runs (older, or newer after a rollback; or one from before supervisors recorded theirs), else {}. An update moves
   the board and the supervisors started after it, never a running one, which keeps what it loaded at its start until
   it restarts. No record, or one whose process is gone, is {}. A WORD, never a sentence: the page says it (#3729). Never throws. */
function olderCodeFields(name, read) {
  let v;
  try { v = (read || require('./win32presence').startedOnVersion)(name); } catch { return {}; }
  if (v === undefined) return {};
  let board;
  try { board = require('./win32presence').installedVersion(); } catch { return {}; }
  return board && v !== board ? { olderCode: true } : {};
}

/**
 * #5949: the card's `stateRead` field, as an object to spread into the row: { stateRead:
 * 'remembered' } when the state shown is a held reading, { stateRead: 'unreadable' } when it is
 * unknown and the look failed (a decayed report's unknown included), and {} otherwise (a fresh
 * look, a Mac pane, or a state the agent's own report decided, which no failed look touched).
 * ⚠️ A WORD, NEVER A SENTENCE. The page says it in its own fixed words on hover; why the read
 * failed goes to the agent's log, never to a card (#3729: no diagnostic lines on agent cards).
 * Also { screenRead: 'remembered' } whenever the SCREEN reading was held, even when a report
 * decided the state (the page draws no mark then): a report can carry the screen's reading along
 * (a limit wait's `screenState`), and code that acts on it asks stateIsRemembered. Except a
 * REPORTED idle, which is the agent's own word and not the held screen.
 */
function stateReadFields(note, status, scraped) {
  if (!note || !status) return {};
  const screen = note.held === true ? { screenRead: 'remembered' } : {};
  /* Unknown while the look is failing, whoever decided it: a stale working report falls to "we could not check" when
     the look failed outright, and also over a HELD reading (a held idle cannot end that report: see liveToken in
     snapshot). Either card needs the hover's why as much as any (the #5949 symptom itself). */
  if ((note.unreadable === true || note.held === true) && status.state === STATE.UNKNOWN) return { stateRead: 'unreadable', ...screen };
  /* A report decided the state. An IDLE it decided is the agent's own word (a Stop hook), not the held screen, so code
     that acts on idle may act on it: no screenRead. Any other reported state keeps it, since a report can carry the
     screen's reading along (a limit wait's `screenState`) and the code that acts on that reading must wait. */
  if (status.reported === true) return status.state === STATE.IDLE ? {} : screen;
  /* Only when the card shows the held reading itself: a state something else decided this tick (a
     stop, a sign-in failure, a limit) is not "what it was doing when last seen". */
  if (note.held === true && status.state !== STATE.UNKNOWN && scraped && status.state === scraped.state) return { stateRead: 'remembered', ...screen };
  return screen;
}

/* kosmos#10627: when this board began answering: the moment it started listening (noteBoardListening, from server.js),
   or its process start until then. A session told at its start that the board could not be reached, before this time,
   was told so while no board here was answering. */
const PROCESS_STARTED_MS = Date.now() - process.uptime() * 1000;
let boardListeningMs = null;
function noteBoardListening(ms) { boardListeningMs = ms === null ? null : (Number.isFinite(ms) ? ms : Date.now()); }   // null: back to the process start (tests); no number: now
function boardAnsweringSinceMs() { return boardListeningMs === null ? PROCESS_STARTED_MS : boardListeningMs; }
/* kosmos#10627: a board that has just started listening can still be too busy booting to answer a proof in time, so a
   session that starts then is told it could not reach the board too. Failures this soon after listening count as the
   restart's. The cost: a hook that truly cannot reach the board, failing only in this window, reads as reporting. */
const RESTART_GRACE_MS = 2 * 60 * 1000;
/* kosmos#10627: the restart leftover: a reporting-off mark that says the board could not be reached (line 2), written,
   with any later no-board failure (line 3), before this board began answering plus RESTART_GRACE_MS, for the session the supervisor records as running now (line 1
   against its state file), whose recorded process is alive and whose run began since this computer started.
   A refusal, another session, a dead process or no record keeps "Not reporting". Two limits: "alive" is a process
   number check, so a reused number reads alive; and the boot line is os.uptime(), which on Windows counts from the
   last full boot (Fast Startup skips it, as liveNames in win32streamstate says) and moves with a clock step. The session
   match is what stands against a record left from before a restart. Accepted: nothing here checks the hook can reach
   the board now, so a board restarted alone while an idle agent's hook cannot reach it clears that card until the
   agent's next failed report renews the mark (requiring a recent boot would also stop a Fast Startup power-on). */
function restartLeftover(name, markPath, markMs) {
  const line = boardAnsweringSinceMs() + RESTART_GRACE_MS;
  if (!(markMs < line)) return false;
  try {
    const [session, why, failedAt] = String(fs.readFileSync(markPath, 'utf8')).split('\n').map((x) => x.trim());
    if (why !== 'unreachable' || !session) return false;
    if (failedAt && !(Date.parse(failedAt) < line)) return false;   // a later report found no board too (line 3)
    const ss = require('./win32streamstate');
    const rec = ss.runRecord(name);
    if (!rec || rec.sessionId !== session || !ss.processAlive(rec.pid)) return false;
    return rec.startedAt >= Date.now() - os.uptime() * 1000;
  } catch { return false; }
}
/* kosmos#10422: { reportsOff: true } on a Windows Claude card while the agent's current run (its newest token) holds the
   report hook's reporting-off mark and no report from that run has been recorded since the mark was written, else {}.
   The hook writes the mark when it tells a session at its start that reporting is off (the board could not be reached),
   and removes it at a later startup or at a prompt the board answers (recorded, or skipped over a standing wait on a
   person, kosmos#11603), so a run whose heartbeats and turn ends get
   through again is cleared here by any report of that run recorded since the mark (`report`, selfreport.read's latest
   row, first; then the record's tail, so a later server-written row does not bring it back). The mark is named from the run's agent token (the hook's throttle key),
   which the board holds. A WORD, never a sentence: the page says it in its own words (#3729). Absent on every other
   card, so those rows are byte-identical. */
function reportsOffFields(name, report, throttleDir) {
  let hook;
  try { hook = require('./kosmos-report-hook'); } catch { return {}; }
  const run = sendertoken.newestTokenOf(name);
  if (!run) return {};
  let markMs;
  const markPath = hook.reportOffMarkFor(run.token, throttleDir);
  try { markMs = fs.statSync(markPath).mtimeMs; } catch { return {}; }
  const at = report && report.found === true && typeof report.at === 'string' ? Date.parse(report.at) : NaN;
  if (run.instance && report && report.instance === run.instance && Number.isFinite(at) && at >= markMs) return {};
  /* Not the latest row: a later one with no instance (an operator's clear, a server row) must not bring it back. Only
     reached while a mark stands, so the extra tail read is rare. */
  try { if (require('./selfreport').reportedByRunSince(name, run.instance, markMs)) return {}; } catch { /* unreadable: marked */ }
  if (restartLeftover(name, markPath, markMs)) return {};   // kosmos#10627: idle after a restart, not silent
  return { reportsOff: true };
}

/**
 * #5949: does this card carry a HELD screen reading (stateReadFields' screenRead), not one seen this tick? For the code
 * that ACTS because an agent reads idle (the Assigner handing it work, a limit backlog released to it, the failover
 * tell): a remembered idle is not evidence it is idle now, so those wait for a fresh look, a few seconds at most.
 * Asked with `in`: most cards never carry the field.
 */
function stateIsRemembered(card) {
  return Boolean(card && typeof card === 'object' && 'screenRead' in card && card.screenRead === 'remembered');
}

function capturePane(target, lines = CAPTURE_LINES) {
  if (paneCapture) return paneCapture(target, lines);
  /* 🛑 `-J` JOINS WRAPPED ROWS, AND WITHOUT IT PANE WIDTH IS A HIDDEN INPUT TO
     EVERY RULE IN `classify()` (#1234). `engine/chat.js` and `engine/connect.js`
     already ask for the logical line; this caller was the one that did not, so
     the module that CLASSIFIES a pane and the module that SHOWS it to a person
     read different text off the same screen.
     ⚠️ MEASURED, AND IT IS A REGRESSION #1155 INTRODUCED THAT NOBODY TESTED FOR:
     an option-less prompt -- "Do you want to proceed?", the real observed shape
     at `status.test.js:347` -- classifies `idle` on any pane narrower than the
     question, because that rule needs the marker to OPEN the line and the line
     to CLOSE at the question, and a wrap breaks both.
       20 columns, without -J:  idle        <- benign. The agent waits, the board
       20 columns, with -J:     needs_you      says it is fine.
     Before #1155 the same screen read `needs_you`, because the old rule tested
     the whole tail and did not care where the rows fell.
     📌 LATENT, NOT LIVE, at the time of writing: all 18 panes on this Mac are 80
     columns and the observed prompts are 22-29 chars. It becomes live the moment
     a pane is split or a prompt is longer than its pane. */
  return sh(tmuxBin(), captureArgs(target, lines));
}
/* kosmos#10819: a pane's target exactly as tmux must read it. A row's target is `<session>:<window>.<pane>`, and that
   spelling falls back to a PREFIX match when no session has exactly that name (measured on tmux 3.5a and 3.7c): with
   "sam" just closed, `capture-pane -t sam:0.0` reads "samantha"'s screen, or a window called sam in another session.
   `=` in front makes it exact ("can't find session"), the form engine/chat.js has always sent. A target that is already
   exact (`=...`) or an id (`%pane`, `@window`, `$session`) is left as it is. A bare session name gets `=name:`, since
   pane commands reject `=name` ("can't find pane"). */
function exactPane(target) {
  const t = String(target);
  if (/^=|^[%@$]\d+$/.test(t)) return t;
  return t.includes(':') ? '=' + t : '=' + t + ':';
}
function captureArgs(target, lines) { return ['capture-pane', '-p', '-J', '-t', exactPane(target), '-S', `-${lines}`]; }

/* ── #6249: text left in a Claude Code agent's input box ─────────────────── */
/* kosmos#7693: one blocking capture per agent held the board's only thread for seconds on a busy computer, long enough that
   /api/health went unanswered for 30 s (10-31), and GET /api/status was 521 of 585 slow-request lines. So that route, whose
   answer is a display, gathers its pane list and captures without blocking and builds its snapshot from them. Every other
   snapshot() is as live as it was, because those callers act on what they read. Nothing outlives the one snapshot.
   The rule on a slow computer is that this never falls back to the blocking work it replaced (review 2):
   - the gather waits GATHER_WAIT_MS at most, so one hung pane cannot hold the answer; captures all start together, so they are
     all as young;
   - text older than GATHERED_MAX_AGE_MS when the snapshot is built is used, and marked as a remembered reading (#5949), not
     re-read;
   - GATHER_LIVE_READS is the most live reads one gather pays for, shared by every request using it. They go to a pane mid-restart
     (a disruption record: its card must not go idle off the dead session's screen) and a capture that failed. A pane that has
     not answered does not get one (it is the slowest to read), and past the budget no text is read: a held null reads unknown;
   - a list that could not be read is the board's honest "could not see" error, not the blocking round (review 3). */
const CAPTURE_LINES = 40;
const GATHER_WAIT_MS = 2500;
const GATHERED_MAX_AGE_MS = 3000;
const GATHER_LIVE_READS = 3;
let gathered = null;         // only while snapshotUnheld builds its one snapshot: { out, texts, at, budget, sessions, held }
let gathering = null;
let gatheringAt = 0;   // kosmos#9773: when the shared gather began, so a reader can tell a capture from before an event
const liveCaptureAsync = (target, lines) => shDetailAsync(tmuxBin(), captureArgs(target, lines)).then((got) => (got.ran && got.status === 0 ? got.out : null));
let captureAsync = liveCaptureAsync;
function setCaptureAsync(fn) { captureAsync = typeof fn === 'function' ? fn : liveCaptureAsync; }   // the tests' seam
function gatheredOld() { return !!gathered && Date.now() - gathered.at > GATHERED_MAX_AGE_MS; }
function gatherLiveRead(pane) {
  if (gathered.budget.left > 0) { gathered.budget.left -= 1; return capturePane(pane.target); }
  gathered.held.add(pane.target);
  return null;
}
function snapshotCapture(pane) {
  if (!gathered) return capturePane(pane.target);
  if (disruption.active(pane.name)) return gatherLiveRead(pane);
  const text = gathered.texts.get(pane.target);
  if (text === null) return gatherLiveRead(pane);
  if (text === undefined) { gathered.held.add(pane.target); return null; }
  if (gatheredOld()) gathered.held.add(pane.target);
  return text;
}
function gatheredNote(target) { return gathered && gathered.held.has(target) ? { held: true } : null; }
async function gatherCaptures() {
  const texts = new Map();
  const budget = { left: GATHER_LIVE_READS };
  const out = paneSource ? paneSource() : await tmuxPanesAsync();
  const at = Date.now();   // after the list: a slow list must not make fresh captures read as old (review 4)
  if (out === null || out === undefined) return { out: null, texts, at, budget };
  const panes = onePanePerSession(readPanes(out).panes);
  /* kosmos#9486 slice 3: the session list (a working card's start, for its one-step line) is gathered beside the
     captures, so the snapshot built from this gather asks tmux nothing for it. Not answered within the wait: null, read
     as "not known" (the step is then shown, as for any start that cannot be read), never the blocking read. */
  const gotSessions = { text: null };
  let timer;
  await Promise.race([
    Promise.all(panes.map((pane) => Promise.resolve().then(() => captureAsync(pane.target, CAPTURE_LINES))
      .then((text) => { texts.set(pane.target, text); }, () => {}))
      .concat(Promise.resolve().then(() => (sessionSource ? sessionSource() : sessionsForGather()))
        .then((text) => { gotSessions.text = text === undefined ? null : text; }, () => {}))),
    new Promise((resolve) => { timer = setTimeout(resolve, GATHER_WAIT_MS); }),
  ]);
  clearTimeout(timer);
  return { out, texts, at, budget, sessions: gotSessions.text };
}
const slowSnapshotLine = require('./loopheld').perMinute((line) => console.warn(line));
// #7693: this part holds the board, once per waiting request, and the spawn log cannot see it (file reads).
function timedSnapshot() {
  const began = Date.now();
  try { return snapshot(); } finally {
    const took = Date.now() - began;
    if (took >= 1000) slowSnapshotLine('[slow-snapshot] ' + took + ' ms');
  }
}
/* Review 1: the session list for a gather, from SESSION_CACHE while it is fresh, so a gather spawns at most one
   list-sessions per SESSION_CACHE_MS however many requests gather; a read it makes refreshes the cache. */
/* kosmos#9486 slice 14: `within` is how old a kept list may be and still be used (GET /api/status asks with a margin,
   so the cards it then builds do not find it aged a moment later). Review 1: the list is stamped when the read RETURNS:
   tmux answered at the end of a call that load can slow to seconds, and a start stamp let it land already aged. */
async function sessionsForGather(now = Date.now(), { within = SESSION_CACHE_MS } = {}) {
  if (SESSION_CACHE.text !== null && now - SESSION_CACHE.at >= 0 && now - SESSION_CACHE.at < within) return SESSION_CACHE.text;
  const text = await tmuxSessionsAsync();
  if (text !== null && text !== undefined) SESSION_CACHE = { at: Date.now(), text };
  return text;
}
function failedGather(e) {
  console.error('FAIL snapshotUnheld gather: ' + (e && e.message));   // not only "could not see": a bug here must say so
  return { out: null, texts: new Map(), at: Date.now(), budget: { left: 0 } };
}
/* kosmos#9486: `after` answers from a gather that STARTS after this call, for a caller that must see a pane that appeared
   after a gather under way listed them (an agent reporting the moment it starts). Those gathers run one at a time: a
   caller arriving while one runs waits for the next, which every caller arriving meanwhile shares. So a burst of callers
   costs at most two gathers, not one each, and callers resume in the order they called. That bound is this chain's own:
   an `after` gather never joins the shared one below (GET /api/status's), so the two can run at once. */
let afterTail = Promise.resolve();
let afterNext = null;   // the gather queued to start next, shared by everyone who calls before it starts
/* Review 6: every report waits on this chain, so each gather in it answers within a ceiling whatever happens below it
   (each tmux call is already bounded: list-panes killed at 5 s, captures raced at GATHER_WAIT_MS). Past it the answer is
   the honest "could not see", and the next gather starts; the late one is left to end on its own. The env is the test
   seam only. */
const AFTER_GATHER_CEILING_MS = 15 * 1000;
function gatherWithCeiling() {
  const ms = Number(process.env.AGENT_WORKFORCE_AFTER_GATHER_CEILING_MS) > 0 ? Number(process.env.AGENT_WORKFORCE_AFTER_GATHER_CEILING_MS) : AFTER_GATHER_CEILING_MS;
  let timer;
  const ceiling = new Promise((resolve) => {
    timer = setTimeout(() => resolve(failedGather(new Error('the gather took longer than ' + ms + ' ms'))), ms);
    if (timer.unref) timer.unref();
  });
  return Promise.race([gatherCaptures().catch(failedGather), ceiling]).finally(() => clearTimeout(timer));
}
function gatherStartingAfterNow() {
  if (afterNext) return afterNext;
  const next = afterTail.then(() => { afterNext = null; return gatherWithCeiling(); });
  afterNext = next;
  afterTail = next;
  return next;
}
/* kosmos#9773: the snapshot says when the capture it used began (`gatheredFrom`, ms, not enumerable so no reader of its
   fields sees it): one that joined a gather already running may hold the screen from before an event. */
function markFrom(snap, from) {
  if (snap && typeof snap === 'object') { try { Object.defineProperty(snap, 'gatheredFrom', { value: from, configurable: true }); } catch { /* a frozen value keeps none */ } }
  return snap;
}
async function snapshotUnheld({ after = false } = {}) {
  const asked = Date.now();
  if (paneCapture) return markFrom(await timedSnapshot(), asked);   // a test seam, or a Windows board's own capture
  let got;
  let from = asked;   // a capture begun after this call
  if (after) got = await gatherStartingAfterNow();
  else {
    if (!gathering) { gatheringAt = asked; gathering = gatherCaptures().catch(failedGather).finally(() => { gathering = null; }); }
    from = gatheringAt;
    got = await gathering;
  }
  await new Promise((resolve) => { setImmediate(resolve); });   // requests sharing a gather each take their own turn of the loop
  gathered = { ...got, held: new Set() };
  try { return markFrom(await timedSnapshot(), from); } finally { gathered = null; }
}

/* The reader of the live input box in an ANSI capture (capture-pane -e); engine/chat.js uses it to confirm a line was
   submitted, and the card below to show text left there. The screen it reads is described in chat.js (#6249). */
const COMPOSER_RULE = /^─{10,}/;
/* #6256 item 6: `dimIn` is the dim state the row starts in. tmux's capture writes an escape only where the style
   changes, carried across row ends, so a dim run that wraps onto a second row has no escape of its own there. */
function visibleWithoutDim(line, dimIn = false, state = null) {
  let out = '';
  let dim = dimIn;
  const re = /\x1b\[([0-9;:]*)m/g;   // the colon form (38:5:246) too
  let at = 0;
  let m;
  while ((m = re.exec(line)) !== null) {
    if (!dim) out += line.slice(at, m.index);
    /* ESC[m is a reset. ; separates parameters; : separates a parameter's own sub-parameters (4:2 is an underline
       style, 38:2:...:r:g:b one colour), so a colon group is one parameter and only its first number is the code. */
    const codes = (m[1].match(/[^;]+/g) || ['0']).map((g) => (g.includes(':') ? 'c' + (g.match(/\d+/) || ['0'])[0] : g));
    for (let i = 0; i < codes.length; i += 1) {
      const c = codes[i];
      if (c.startsWith('c')) continue;   // a colon group (one parameter, never dim, never a reset)
      if (c === '38' || c === '48' || c === '58') { i += codes[i + 1] === '5' ? 2 : 4; continue; }   // a colour's own numbers
      if (c === '2') dim = true;
      else if (c === '0' || c === '22') dim = false;
    }
    at = re.lastIndex;
  }
  if (!dim) out += line.slice(at);
  if (state) state.dim = dim;
  return out.replace(/\x1b\[[0-9;:?]*[A-Za-z]/g, '');   // any other escape
}
/* #6256 item 7: the rule under the box is found on the row's raw text (every escape removed, dim kept), so a theme
   that drew the rule dim still ends the box there rather than merging the footer into it. */
const rawRow = (line) => String(line).replace(/\x1b\[[0-9;:?]*[A-Za-z]/g, '');
/* kosmos#11430: where Claude Code draws its own cursor, the first letter of a suggestion in its empty box is drawn inverse,
   with the rest dim right after it. That letter is the suggestion's. Only the box's first letter: further on it can be a
   typed one, with a dim hint after it, and typed text must never be lost. */
const CURSOR_ON_SUGGESTION = /^((?:\x1b\[[0-9;:]*m)*❯[ \u00a0](?:\x1b\[[0-9;:]*m)*\x1b\[(?:0;)?7m(?:\x1b\[[0-9;:]*m)*)[^\x1b](?=\x1b\[(?:0;)?2m)/u;
/* kosmos#6436: { rows: true } also answers how many rows the box draws (a scrolled box draws the pane's most).
   kosmos#11311: a box with an end out of sight answers its visible rows, and "↓ 5 more" for rows hidden below, with `cut: true`. */
function composerText(ansi, opts) {
  if (typeof ansi !== 'string' || !ansi) return { ok: false };
  const lines = ansi.split('\n');
  const raw = lines.map(rawRow);
  const live = claudeBox(raw);
  if (live && live.cut) {   // never a placeholder, so dim is not asked about
    const shown = raw.slice(live.first, live.low);
    const words = (r) => String(r || '').replace(/^❯/, '').replace(/[\s\u00a0─]+/g, ' ').trim();
    const visible = shown.join(' ').replace(/^❯/, '').replace(/[\s\u00a0]+/g, ' ').trim() || words(raw[live.first - 1]);   // blank rows in sight: an edge's words, never ''
    const text = [visible, words(raw[live.low])].filter(Boolean).join(' ');   // "↓ 5 more" stands at the end, so rows hidden below are never taken for nothing
    return { ok: true, text, cut: true, ...(opts && opts.rows ? { rows: shown.length } : {}) };
  }
  const carry = { dim: false };
  /* Review 2: the carry restarts at a row that begins with the box's ❯ (tmux would have written the dim-off before a
     ❯ drawn plain), so a dim run left open higher in the scrollback can never make typed text in the box read as empty
     (the dangerous direction: an empty-looking box is pasted into). */
  const rows = lines.map((line) => visibleWithoutDim(line.replace(CURSOR_ON_SUGGESTION, '$1'), rawRow(line).startsWith('\u276f') ? false : carry.dim, carry));
  let at = -1;
  for (let i = 0; i < rows.length; i += 1) if (rows[i].startsWith('❯ ') || rows[i] === '❯') at = i;
  if (at < 0) return { ok: false };
  const parts = [];
  for (let i = at; i < rows.length && !COMPOSER_RULE.test(rawRow(lines[i])); i += 1) parts.push(rows[i]);
  const text = parts.join(' ').replace(/^❯/, '').replace(/[\s ]+/g, ' ').trim();
  return opts && opts.rows ? { ok: true, text, rows: parts.length } : { ok: true, text };
}
/* kosmos#11311: where Claude Code's live input box is: { first, low, cut }, its first visible text row and the edge under it,
   or null. A box is a full-width rule, a row starting with the box's mark, rows indented by two or empty, and a rule with
   the prompt's footer under it, which a dialog replaces. `cut`: text taller than the box or the pane has an end out of sight.
   Claude Code's full-screen display then says so on that edge ("─── ↑ 20 more ───", "─── ↓ 5 more ───"); in its other
   display the top edge is off the pane, and every row down to the rule is the box's. `rows` carry no escapes. */
const PROMPT_FOOTER = /⏵⏵|⏸ (manual|plan) mode on|\? for shortcuts/;
const BOX_FOOTER_ROWS = 8;   // the rows looked through under the box; a taller footer means no box is found
const BOX_TOP = /^─{10,}|^.* ─\s*$/;   // a named session's name stands at its end; a long one leaves no rule before it
const BOX_TOP_MORE = /^─+ ↑ \d+ more ─*( .* ─)?\s*$/;
const BOX_LOW_MORE = /^─+ ↓ \d+ more ─+\s*$/;
function claudeBox(rows) {
  let end = rows.length - 1;
  while (end >= 0 && !rows[end].trim()) end -= 1;
  let low = -1;
  for (let i = end - 1; i >= Math.max(0, end - BOX_FOOTER_ROWS); i -= 1) if (COMPOSER_RULE.test(rows[i]) || BOX_LOW_MORE.test(rows[i])) { low = i; break; }
  if (low < 0 || !rows.slice(low + 1, end + 1).some((r) => PROMPT_FOOTER.test(r))) return null;
  let first = low - 1;
  while (first >= 0 && (!rows[first].trim() || rows[first].startsWith('  '))) first -= 1;
  if (first < 0) return rows.slice(0, low).some((r) => r.trim()) ? { first: 0, low, cut: true } : null;
  if (BOX_TOP_MORE.test(rows[first])) return first + 1 < low ? { first: first + 1, low, cut: true } : null;
  // The box's own first row can be the first row captured, its top edge just out of reach.
  return /^❯(\s|$)/.test(rows[first]) && (first === 0 || BOX_TOP.test(rows[first - 1])) ? { first, low, cut: BOX_LOW_MORE.test(rows[low]) } : null;
}
/* kosmos#11311: the screen with the text left unsent in Claude Code's input box blanked: that text is not the agent's
   screen state. Rows are blanked, never removed, so no older row moves into a reader's bottom rows. With no box found, or
   a box whose first row is a numbered option, the text is returned as it came. */
function withoutUnsentText(text) {
  if (typeof text !== 'string' || !text) return text;
  const lines = text.split('\n');
  const rows = lines.map(rawRow);
  const box = claudeBox(rows);
  if (!box) return text;
  const marked = rows[box.first].startsWith('❯');
  if (marked && OPTION_LINE.test(rows[box.first])) return text;
  for (let i = box.first; i < box.low; i += 1) lines[i] = '';
  if (marked) lines[box.first] = '❯\u00a0';
  return lines.join('\n');
}
/* kosmos#10797: what stands in the prompt of a provider other than Claude Code, from an ANSI capture. Used only to find a
   line Kosmos itself typed there, never to show a person's text. { ok: false } when no live prompt is drawn (a question
   covers it). `cut`: the prompt shows only the end of a longer text.
   - Gemini 0.61.0: the rows between the last row of lower half blocks and the row of upper ones under it.
   - Codex 0.169.0: from the last row that starts with its mark to the next empty row. Lines sent earlier carry the same
     mark higher up, so nothing but its footer (four rows at most) may stand below.
   - Grok 1.0.41: the last round-cornered box, its first row marked. After a turn it offers a next message of its own in
     there, in italics, which typed text never is. A bar at the right edge means it shows only a part. */
const PROMPT_GHOST = { gemini: 'Type your message or @path/to/file', codex: 'Ask Codex to do anything', grok: '' };
function grokPromptText(lines, raw) {
  let to = raw.length - 1;
  while (to >= 0 && !/^\s*\u2570\u2500.*\u256f\s*$/.test(raw[to])) to -= 1;
  let from = to - 1;
  while (from >= 0 && /^\s*\u2502.*\u2502\s*$/.test(raw[from])) from -= 1;
  if (from < 0 || !/^\s*\u256d\u2500.*\u256e\s*$/.test(raw[from]) || !/^\s*\u2502 \u276f(\s|$)/.test(raw[from + 1])) return { ok: false };
  if (raw.slice(to + 1).filter((r) => r.trim()).length > 2) return { ok: false };
  const bar = /\s[\u2580-\u259f]\s*$/;   // its ends are drawn in eighths of a row
  const rows = lines.slice(from + 1, to).map((l) => rawRow(l.replace(/\x1b\[3m.*?\x1b\[(0|23)?m/g, '')).replace(/^\s*\u2502/, '').replace(/\u2502\s*$/, ''));
  return { ok: true, text: rows.map((r) => r.replace(bar, '')).join(' ').replace(/^\s*\u276f/, '').replace(/\s+/g, ' ').trim(), cut: rows.some((r) => bar.test(r)), rows: rows.length };
}
function promptText(runner, ansi) {
  if (typeof ansi !== 'string' || !ansi || !Object.hasOwn(PROMPT_GHOST, runner)) return { ok: false };
  const lines = ansi.split('\n');
  const raw = lines.map(rawRow);
  if (runner === 'grok') return grokPromptText(lines, raw);
  let from = -1; let to = -1; let cut;   // cut: more of it is above, out of sight
  if (runner === 'gemini') {
    for (let i = raw.length - 1; i >= 0 && to < 0; i -= 1) if (/^\u2580{10,}\s*$/.test(raw[i])) to = i;
    for (let i = to - 1; i >= 0 && from < 0; i -= 1) if (/^\u2584{10,}\s*$/.test(raw[i])) from = i + 1;
    const under = raw.slice(to + 1).filter((r) => r.trim());   // a rule there: what was found is a line it took, its prompt is not drawn
    if (from < 0 || from >= to || under.length > 4 || under.some((r) => /^\u2500{10,}/.test(r))) return { ok: false };
    cut = to - from >= 10;   // Gemini does not say so, but never draws more than 10 rows
  } else {
    for (let i = raw.length - 1; i >= 0 && from < 0; i -= 1) if (/^\u203a(\s|$)/.test(raw[i])) from = i;
    if (from < 0 || /^\u203a \d+\. /.test(raw[from])) return { ok: false };   // a menu's chosen row
    if (raw.slice(from + 1).some((r) => r.trim() && !r.startsWith('  '))) return { ok: false };   // an earlier line, with its answer below
    /* Its own last rows (the model, the folder) are drawn in colour, below an empty row; typed words are plain. All above
       them is the prompt, empty rows too: words added after one are there as well. They are missing only under a prompt
       that is cut. */
    cut = /\s\u2191\s*$/.test(raw[from]);   // Codex draws an arrow
    for (to = raw.length; to > from + 1 && !raw[to - 1].trim(); to -= 1);
    let foot = to;
    while (foot > from + 1 && raw[foot - 1].trim()) foot -= 1;
    const drawn = foot > from + 1 && /\x1b\[/.test(lines[foot]);
    if (drawn ? to - foot > 4 : !cut) return { ok: false };
    if (drawn) for (to = foot; to > from + 1 && !raw[to - 1].trim(); to -= 1);
  }
  const carry = { dim: false };
  const shown = lines.slice(from, to).map((l, i) => visibleWithoutDim(l, i ? carry.dim : false, carry));
  const text = [shown[0].replace(runner === 'gemini' ? /^\s*\S\s?/ : /^\u203a\s?/, ''), ...shown.slice(1)].join(' ').replace(/\s+/g, ' ').trim();
  return { ok: true, text: text === PROMPT_GHOST[runner] ? '' : text, cut, rows: to - from };
}
/* An ANSI capture of one pane (the colours say which text is dim), with its own seam for tests. */
let ansiCapture = null;
function setAnsiCapture(fn) { ansiCapture = typeof fn === 'function' ? fn : null; }
function captureAnsi(target) {
  if (ansiCapture) return ansiCapture(target);
  return sh(tmuxBin(), ['capture-pane', '-e', '-p', '-t', exactPane(target), '-S', '-200']);
}
/* kosmos#9948: the pid of the process a pane runs, '' when it cannot be read. A restart puts a new one there, so a screen
   read under a different pid is the new session's, never the old one's last frame. Same seam as the capture. */
let panePidRead = null;
function setPanePidRead(fn) { panePidRead = typeof fn === 'function' ? fn : null; }
function panePid(target) {
  const got = panePidRead ? panePidRead(target) : sh(tmuxBin(), ['display-message', '-p', '-t', exactPane(target), '#{pane_pid}']);
  const pid = String(got == null ? '' : got).trim();
  return /^\d+$/.test(pid) ? pid : '';
}
/* kosmos#9984: the same two reads without holding the board's thread (execFile, as the move's other pane reads are),
   for the several-agents account move, which watches one new session after another. Same seams as the reads above. */
async function captureAnsiAsync(target) {
  if (ansiCapture) return ansiCapture(target);
  const got = await shDetailAsync(tmuxBin(), ['capture-pane', '-e', '-p', '-t', exactPane(target), '-S', '-200']);
  return got && got.ran && got.status === 0 ? got.out : null;
}
async function panePidAsync(target) {
  let got;
  if (panePidRead) got = panePidRead(target);
  else { const r = await shDetailAsync(tmuxBin(), ['display-message', '-p', '-t', exactPane(target), '#{pane_pid}']); got = r && r.ran && r.status === 0 ? r.out : ''; }
  const pid = String(got == null ? '' : got).trim();
  return /^\d+$/.test(pid) ? pid : '';
}
/* What the plain capture shows after the live ❯ (the box), or '' for nothing, the placeholder or the queued hint:
   those are dim, and dim cannot be seen without colours, so only something else is read again with them. */
const BOX_DIM_ALONE = /^(Try ".*"|Press up to edit queued messages)$/;
function plainBoxText(text) {
  const rows = String(text == null ? '' : text).split('\n');
  const live = claudeBox(rows);
  if (live && live.cut) return composerText(rows.join('\n')).text;   // kosmos#11311
  let at = -1;
  for (let i = 0; i < rows.length; i += 1) if (rows[i].startsWith('\u276f\u00a0')) at = i;
  if (at < 0) return '';
  const parts = [];
  for (let i = at; i < rows.length && !COMPOSER_RULE.test(rows[i]); i += 1) parts.push(rows[i]);
  const t = parts.join(' ').replace(/^\u276f/, '').replace(/[\s\u00a0]+/g, ' ').trim();
  return BOX_DIM_ALONE.test(t) ? '' : t;
}
/* How long text may sit in the box before the card says so: a person typing, or a line just placed and about to be
   submitted, is not a stranded message. */
const UNSENT_SHOW_MS = 3 * 60 * 1000;
const unsentSeen = new Map();   // agent name -> { text, since }
/* Round 1: agent name -> { plain, text }, the last colour read and the plain text it answered for. A box showing the
   same thing as last pass (an idle agent's dim suggestion, say) is not captured again with colours. */
const unsentRead = new Map();
function resetUnsentForTests() { unsentSeen.clear(); unsentRead.clear(); }
/* Round 1: agents no longer on the board lose their records, so one coming back under the name starts over. */
function unsentSweep(names) {
  const present = new Set(Array.from(names || [], String));
  for (const m of [unsentSeen, unsentRead]) for (const k of [...m.keys()]) if (!present.has(k)) m.delete(k);
}
/* #7212 slice 2: the card's deliveryStall (engine/deliverystreak.js), with its limitShownOn rule. Never throws. */
function deliveryStallOf(pane, status) {
  try {
    const st = status || {};
    const ds = require('./deliverystreak');
    /* A read stays a read: the minute sweep starts a stopped or otherwise self-speaking card's streak over
       (deliverystreak.settleFor), never this getter. */
    /* Only a card that reads idle or working: those look fine while nothing reaches them (Josh's read Idle for a
       week). A stopped agent refuses lines by design, and needs_you, a sign-in or a limit already say themselves. */
    if (st.state !== STATE.IDLE && st.state !== STATE.WORKING) return null;
    // The card's own four fields, built as the card builds them.
    const limitShown = ds.limitShownOn({ limitUntil: claudeLimitUntilIso(pane, st), limitFrom: st.limitFrom, quotaUntil: st.quotaUntil, poolUntil: st.poolUntil });
    /* kosmos#7368: a Windows Claude agent on one step with no activity for over an hour and messages queued behind it.
       It comes first: those messages each landed, so the streak below can never see them, and it names the step
       (PigeonPete, m716: when both apply, show this one). kosmos#8951 review 17: ahead of an unstarted report too, since
       while a step is stuck a resend only waits behind it, and the way out is the step. */
    if (st.state === STATE.WORKING && pane && require('./win32roster').isWin32Pane(pane) && (!pane.runner || pane.runner === 'claude')) {
      const turn = ds.turnStuckOf(pane.name, require('./win32streamstate').turnFor(pane.name));
      if (turn) return turn;
    }
    /* kosmos#8951: messages a Windows Claude agent took in and never started on. Nothing else can see them (each one
       landed, and the agent reads idle once its deadline passed). */
    if (pane && require('./win32roster').isWin32Pane(pane) && (!pane.runner || pane.runner === 'claude')) {
      const missed = ds.unstartedOf(pane.name, require('./win32streamstate').unstartedFor(pane.name));
      if (missed) return missed;
    }
    return ds.stallOf(pane && pane.name, { limitShown });
  } catch { return null; }
}
/* kosmos#8979: { at, why } while a Claude agent's process was restarted by its supervisor and no turn on the new process
   has ended well, else null. Windows: engine/win32streamstate.restartedFor. Mac (kosmos#8988): engine/macrestart.js, for
   one of our named panes. Claude panes only: no other runner's supervisor records it. Never throws. */
function restartedOf(pane) {
  try {
    if (!pane || !pane.name || (pane.runner && pane.runner !== 'claude')) return null;
    if (require('./win32roster').isWin32Pane(pane)) return require('./win32streamstate').restartedFor(pane.name);
    if (!isNamedOurs(pane) || cardRunnerOf(pane) !== 'claude') return null;
    return require('./macrestart').restartedFor(pane.name);
  } catch { return null; }
}
/* kosmos#8142: the imports in a Claude agent's instruction files that Claude Code leaves out because they lie outside its
   folder, as { files: [{ as, from }], more }, else null. When it is shown is engine/outsideimports.js leftOutField's call:
   a Windows agent runs headless (never asked), a Mac pane asks in its terminal (#8039 puts that question on the card).
   Claude panes tied to our agents only. Never throws. */
function importsLeftOutOf(pane) {
  try {
    if (!pane || !pane.name || (pane.runner && pane.runner !== 'claude')) return null;
    const headless = require('./win32roster').isWin32Pane(pane);
    if (!headless && (!isNamedOurs(pane) || cardRunnerOf(pane) !== 'claude')) return null;
    const create = require('./create');
    const dir = create.workerDir(pane.name);
    if (!dir) return null;
    /* Asked only when something is left out; trust.importsAnswerOf keeps the parsed answer until the account file
       changes, so a card that keeps saying it reads the job and stats that file, and parses it only after a change. */
    const trust = require('./trust');
    const answerOf = () => {
      /* A folder inside a git checkout: where Claude Code draws "outside" there is not measured (it keeps the answer
         under the checkout's root), so the card makes no claim. Kosmos makes its agent folders outside any checkout. */
      if (!trust.importsAnswerKey(dir).ok) return undefined;
      let job = null;
      try { job = create.readJob(pane.name); } catch { job = null; }
      const configDir = job && typeof job.configDir === 'string' && job.configDir ? job.configDir : null;
      return trust.importsAnswerOf(dir, { configDir, agentDefaultAccount: !configDir });
    };
    return require('./outsideimports').leftOutField(dir, { headless, answerOf });
  } catch { return null; }
}
/* kosmos#8286: one tool call running for minutes ({ tool, since }), from the agent's own transcript (engine/onestep.js).
   Review 1: only for a WORKING card (the only one the page says it for, and the cheap way to skip the transcript lookup on
   most cards), only for a pane tied to one of our agents (as readModel and readContext, which never read another agent's
   transcript for an untied pane), never a Windows pane (its board reads no transcripts), and never a call older than this
   tmux session (left open by a session that was killed mid-call). Review 2: that is the TMUX session's start, not this
   Claude run's: a Claude relaunched inside the same tmux session is guarded only by its new prompt row, which closes old
   calls. A start that cannot be read keeps the step (shows it rather than hides it). Null otherwise, and whenever
   nothing can be read. */
function oneStepOf(pane, status, tied, now = Date.now(), find = transcriptFor, startedAt = sessionStartedAtFromTmux) {
  try {
    if (!status || status.state !== STATE.WORKING) return null;
    const claude = !!pane && (!pane.runner || pane.runner === 'claude')
      && !isCodexCommand(pane.command) && !isGrokCommand(pane.command) && !isAntigravityCommand(pane.command);
    if (!claude || !pane.name || tied !== true || require('./win32roster').isWin32Pane(pane)) return null;
    let notBefore = null;
    try { notBefore = startedAt(pane.session || pane.name, now); } catch { notBefore = null; }
    return require('./onestep').oneStepIn(find(pane.name, pane.session), { now, notBefore: Number.isFinite(notBefore) ? notBefore : undefined });
  } catch { return null; }
}

/* kosmos#8846: how many background shell jobs a Claude Code agent's footer says are running, or 0. Measured on Claude
   Code 2.x, 2026-11-20: with one `run_in_background` command running, the row under the box reads
   "⏵⏵ bypass permissions on · 1 shell · esc to interrupt · ↓ to manage". The usage mover refuses an IDLE agent showing
   one (autobalance.movableFor), because its restart would end the job: #7548's weakest premise. Only rows BELOW the rule
   under the live box are read, so a transcript line quoting the words is never counted. "N background task(s)" (an
   older wording) counts too. ⚠️ A pane whose footer is off screen, or a wording not here, reads 0, which fails toward
   moving, as before this card. A gather with no text keeps the last count (as unsentInputOf). Since kosmos#11999 the
   count includes Monitor watches (see below): the name stays, the meaning is "jobs a restart would end". */
/* kosmos#11999 review 4, measured on Claude Code 2.1 2026-12-30 on a real pane: a Monitor watch reads "· 1 monitor ·",
   and a shell beside one reads "· 1 shell, 1 monitor ·" (a comma, not a dot, inside one segment). The old pattern wanted
   a dot after "shell", so that row read 0 shells, and a monitor alone read 0 as well. Auto-save's restart (and the usage
   mover) end every one of these, so each named item in the segment is counted and summed: shells, background tasks and
   monitors. A cut last item ("1 shell, 1 mon…") counts too, as before; a cut that short ("2 m…") counts whatever the word
   was, which fails toward not restarting and not moving, on purpose. */
const BG_JOB_ITEM = /^(\d+)\s+(?:shells?|background tasks?|monitors?)$/;
/* Review 1 (nit, kosmos#8846): a narrow pane cuts the row with an ellipsis ("· 1 sh…"). A cut count is still counted,
   so an agent whose footer may be saying it has a job is not moved. */
const BG_JOB_CUT = /^(\d+)\s+(?:s|sh|she|shel|shell|shells|b|ba|bac|back\w*(?:\s+t\w*)?|m|mo|mon|moni|monit|monito|monitor|monitors)?\s*…$/;
function backgroundJobsInRow(row) {
  const segs = String(row).split('\u00b7');
  let n = 0;
  segs.forEach((seg, i) => {
    const parts = seg.split(',');
    parts.forEach((part, j) => {
      const t = part.trim();
      const last = i === segs.length - 1 && j === parts.length - 1;
      const m = BG_JOB_ITEM.exec(t) || (last ? BG_JOB_CUT.exec(t) : null);
      if (m) n += Number(m[1]) || 0;
    });
  });
  return n;
}
const shellsSeen = new Map();   // pane name -> the last count read
/* kosmos#11999 review 14: the task list's head row. "⏺" is the macOS glyph and "●" the one drawn elsewhere (see the
   glyph note near the transcript reader); "◯ main" is drawn while a person views a subagent, and "❯ " marks the row a
   person has arrowed onto. Only the "⏺ main" form is measured; the others follow the shapes this file already reads. */
const TASK_LIST_HEAD = /^(?:\u276f\s*)?[\u23fa\u25cf\u25ef]\s+main$/;
const TASK_ROW = /^(?:\u276f\s*)?[\u23fa\u25cf\u25ef]\s+\S/;
/* The rows below the composer's lower rule (the footer and anything drawn under it), or null when there is no composer. */
function rowsUnderComposer(text) {
  const rows = String(text == null ? '' : text).split('\n');
  const box = claudeBox(rows);   // kosmos#11311: a box taller than it shows has its own edges
  let at = -1;
  /* Review 1 (nit): an older Claude Code draws its prompt as `> `, as test-support/fleet.js's idle screen does. */
  for (let i = 0; i < rows.length; i += 1) {
    // Review 17: a long task list pushes the rule past claudeBox's window; a focused task row is still not the prompt.
    if (/^(?:\u276f|>)(?:[\u00a0 ]|$)/.test(rows[i]) && !/^\u276f\s*[\u23fa\u25cf\u25ef]\s/.test(rows[i].replace(/\u00a0/g, ' '))) at = i;
  }
  if (at < 0 && !box) return null;
  let rule = box ? box.low : -1;
  for (let i = at + 1; !box && i < rows.length; i += 1) if (COMPOSER_RULE.test(rows[i])) { rule = i; break; }
  if (rule < 0) return null;
  return rows.slice(rule + 1).map((r) => r.replace(/\u00a0/g, ' ').trim());
}
/* The footer's own count (shells, background tasks, Monitor watches); the task list's rows are skipped (backgroundTasksIn). */
function backgroundShellsIn(text) {
  const rows = rowsUnderComposer(text);
  if (!rows) return 0;
  let n = 0;
  let inList = false;
  let prev = null;   // the row right under the rule has no blank row above it
  for (const row of rows) {
    const was = prev; prev = row;
    if (was === '' && TASK_LIST_HEAD.test(row)) { inList = true; continue; }
    if (inList) { if (row === '') { inList = false; continue; } if (TASK_ROW.test(row)) continue; }
    // Review 17: any other row is still read as a footer item, so a list head mistaken for one cannot hide the footer.
    n = Math.max(n, backgroundJobsInRow(row));
  }
  return n;
}
/* kosmos#11999 review 12, measured on Claude Code 2.1 2026-12-30 on a real pane: while a background helper agent runs,
   the pane draws a task list under the footer, "⏺ main" then one row per running task ("◯ general-purpose <its
   description> 9s · ↓ 103.8k tokens"). When it finishes the list is gone (the footer's "/tasks to see subagents" stays,
   so that hint is no signal). A workflow task is expected to draw the same list (inferred, not measured). Review 13: the
   list's rows are their own count (backgroundTasksIn), never read as footer items, so a description with a comma is
   not counted as shells and the restart confirm words a helper agent as one. Review 15: only rows that start with a task
   glyph count, so a wrapped description or a hint row is not another task. A custom statusline drawing only "● main"
   (a branch) sits right under the rule with no blank row above it, so it never opens the list (review 17). */
function backgroundTasksIn(text) {
  const rows = rowsUnderComposer(text);
  if (!rows) return 0;
  let n = 0;
  let inList = false;
  let prev = null;   // the row right under the rule has no blank row above it
  for (const row of rows) {
    const was = prev; prev = row;
    // Review 17: the list is drawn after a blank row (measured), so a statusline row reading "● main" is not its head.
    if (was === '' && TASK_LIST_HEAD.test(row)) { inList = true; continue; }
    if (inList) { if (row === '') inList = false; else if (TASK_ROW.test(row)) n += 1; }
  }
  return n;
}
/* Review 15: whether the footer could be read at all (a composer with a rule under it); null when there was no capture.
   The restart reads "nothing running" only from a footer it read (server.js autorestartTick's running seam). */
// Review 17: a rule with nothing drawn under it is not a footer read.
function footerReadIn(text) { if (text == null) return null; const r = rowsUnderComposer(text); return !!r && r.some((x) => x !== ''); }
const tasksSeen = new Map();
function backgroundTasksOf(pane, text) {
  try {
    const name = pane && pane.name;
    if (text === null && pane && gatheredNote(pane.target)) return tasksSeen.get(name) || 0;
    const claude = !!pane && (!pane.runner || pane.runner === 'claude')
      && !isCodexCommand(pane.command) && !isGrokCommand(pane.command) && !isAntigravityCommand(pane.command);
    const n = claude ? backgroundTasksIn(text) : 0;
    if (name) { if (n > 0) tasksSeen.set(name, n); else tasksSeen.delete(name); }
    return n;
  } catch { return 0; }
}
function backgroundShellsOf(pane, text) {
  try {
    const name = pane && pane.name;
    if (text === null && pane && gatheredNote(pane.target)) return shellsSeen.get(name) || 0;
    const claude = !!pane && (!pane.runner || pane.runner === 'claude')
      && !isCodexCommand(pane.command) && !isGrokCommand(pane.command) && !isAntigravityCommand(pane.command);
    const n = claude ? backgroundShellsIn(text) : 0;
    if (name) { if (n > 0) shellsSeen.set(name, n); else shellsSeen.delete(name); }
    return n;
  } catch { return 0; }
}
/* #6249: the card's unsentInput, { since } (ISO) once the same text has sat in a Claude agent's box UNSENT_SHOW_MS,
   else null. The plain capture this pass already made decides whether to look; only a pane showing something there
   is captured again with colours, and only when what it shows changed since the last colour read. */
function unsentInputOf(pane, text, now = Date.now()) {
  const name = pane && pane.name;
  /* #7693: a gather with no text for this pane saw nothing, so it keeps what is known: dropping it would re-read every box next
     time and restart the clock. */
  const kept = () => {
    const held = unsentSeen.get(name);
    return held && now - held.since >= UNSENT_SHOW_MS ? { since: new Date(held.since).toISOString() } : null;
  };
  if (text === null && pane && gatheredNote(pane.target)) return kept();
  const claude = !!pane && (!pane.runner || pane.runner === 'claude')
    && !isCodexCommand(pane.command) && !isGrokCommand(pane.command) && !isAntigravityCommand(pane.command);
  const plain = claude ? plainBoxText(text) : '';
  if (!plain) { unsentSeen.delete(name); unsentRead.delete(name); return null; }
  let typed;
  const last = unsentRead.get(name);
  if (last && last.plain === plain) typed = last.text;
  else {
    /* #7693: the colour read blocks, so on the gathered route it spends the same budget, and held text never pairs with a live box. */
    if (gathered) {
      if (gathered.budget.left <= 0 || gatheredNote(pane.target)) return kept();
      gathered.budget.left -= 1;
    }
    let box;
    try { box = composerText(captureAnsi(pane.target)); } catch { box = { ok: false }; }
    typed = box.ok ? box.text : '';
    if (box.ok) unsentRead.set(name, { plain, text: typed }); else unsentRead.delete(name);
  }
  if (!typed) { unsentSeen.delete(name); return null; }
  const box = { text: typed };
  const seen = unsentSeen.get(name);
  if (!seen || seen.text !== box.text) { unsentSeen.set(name, { text: box.text, since: now }); return null; }
  return now - seen.since >= UNSENT_SHOW_MS ? { since: new Date(seen.since).toISOString() } : null;
}

/**
 * Is a Claude process running in this pane at all?
 *
 * pane_current_command reports a version string ("2.1.222") when Claude Code
 * is running, and a shell name when it is not. That distinguishes running from
 * stopped and nothing else -- it cannot tell working from idle from blocked.
 */
// ⚠️ DERIVED, not a second rule. This was a denylist of six shell names, which
// made every editor, REPL and login shell read as a running Claude. See
// `isClaudeCommand` for what that cost.
function isClaudeRunning(command) {
  return isClaudeCommand(command);
}

/**
 * Codex, with no other plausible reading (#249): the binary installs as
 * `codex` and nothing else common shares the name. Kept as strict as
 * `isUnambiguousClaude`, and deliberately NOT folded into isClaudeCommand:
 * the classifier dispatches per runner, it does not pretend one runner is
 * the other.
 */
function isCodexCommand(command) {
  const c = String(command || '').trim();
  return c === 'codex' || c === 'codex.exe';
}

/* #3568: Antigravity (Google's agy), the same strict literal shape as isCodexCommand. */
function isAntigravityCommand(command) {
  return String(command || '').trim() === 'agy';
}

/* #5187: inspect an Antigravity pane for user-queued messages waiting above the composer.
   Returns { n, yours: 0 } if queued messages are found, else null. */
function antigravityQueued(paneText) {
  if (typeof paneText !== 'string' || !paneText) return null;
  const tail = paneText.split('\n').slice(-35).join('\n');
  const hasQueuePrompt = /to edit queued messages/i.test(tail) || /user-queued messages/i.test(tail);
  if (!hasQueuePrompt) return null;
  // kosmos#8883: and a line sent automatically for the person (messages.automaticWake, kosmos#8864), queued the same way.
  const matches = tail.match(/(?:^|\n)\s*▸?\s*\[(?:message from |sent automatically on this computer)[^\n]+/g);
  const n = matches && matches.length > 0 ? matches.length : 1;
  return { n, yours: 0 };
}

/* #3953: Grok Build, the same strict literal shape. It is a native binary. On a Mac the managed
   install is a `grok` symlink to `pkg/bin/grok-native`, and tmux names the pane after the
   symlink's TARGET, so the pane reads `grok-native` (measured on grok 1.0.41, both through the
   managed-style symlink and the npm-global one). `grok` covers a copy or a future rename;
   `grok.exe` is the Windows build. */
function isGrokCommand(command) {
  const c = String(command || '').trim();
  return c === 'grok-native' || c === 'grok' || c === 'grok.exe';
}

/**
 * Braille spinner frames. Claude Code animates these in the pane title while
 * it is actively producing output, so their presence is a live "working"
 * signal. Their absence is NOT evidence of idleness -- we may simply have
 * sampled between frames.
 */
const SPINNER = /[⠀-⣿]/;

// Frozen (round 29): this is exported as the live array the classifier
// itself reads, so a consumer pushing into it would rewrite the board's
// definition of needs_you from outside. Freezing makes the one-derivation
// contract structural instead of conventional.
const NEEDS_YOU_MARKERS = Object.freeze([
  /Do you want to proceed/i,
  /Would you like to/i,
  /\bAllow\b.*\?/,
  /permission to/i,
  /❯\s*1\.\s*Yes/,
]);

/* Companions to NEEDS_YOU_MARKERS, used by `drawsOptionMenu` / `blockingProseAtBottom`
   below (the two halves of the former `asksSomething`, #2456). OPTION_LINE is
   anchored so a quoted glyph mid-sentence is not a prompt; ENDS_AT_QUESTION is what
   separates a question from a sentence that merely contains one. */
/* ❯ ONLY, NOT ›. This qualifies the CLAUDE marker list; Codex's › is owned by
   CODEX_NEEDS_YOU_MARKERS on its own path, and #245 pins that a node-fronted
   pane with NO recorded runner must stay UNKNOWN on the Claude path rather
   than being rescued by a Codex glyph. Including › here made that test fail,
   which is the separation #249/#998 exist to keep. */
const OPTION_LINE = /^\s*❯\s*\d+\.\s/;
const ENDS_AT_QUESTION = /\?\s*(?:(\([yYnN/]+\))\s*)?$/;   // kosmos#10775: one \s* before $, not two in a row (same matches)


/**
 * The selector glyphs a runner draws beside the highlighted option, as a
 * character class two files can share.
 *
 * 🛑 IT LIVES HERE, EXPORTED, BECAUSE TWO PARSERS KEYED ON THIS SEPARATELY
 * AND DISAGREED (#998). This file's markers knew Codex draws › (U+203A) and
 * Claude draws ❯ (U+276F) -- #249 exists entirely because of that difference.
 * `engine/chat.js`'s option parser knew only ❯. So a Codex agent's choice
 * prompt was correctly detected as "waiting on an answer" and then produced
 * NO buttons, because the option lines never matched: the person was told
 * their agent was stuck and given nothing to unstick it with.
 *
 * ⚠️ ADD TO THIS BY OBSERVING, exactly as the marker lists above demand. A
 * guessed glyph is the same 0-for-1 bet as a guessed wording. Plain ASCII `>`
 * is deliberately NOT here: no runner has been observed drawing it.
 */
const SELECTOR_GLYPHS = '❯›';
/* ⚠️ VALIDATED AT LOAD, because this string is interpolated into a CHARACTER
   CLASS in engine/chat.js and the docblock above invites future additions. A
   `^` added here would yield `[^❯›]`, which matches ANY leading character and
   so sets the menu-vs-prose `marked` gate on plain prose -- the parser that
   types into a live terminal, failing OPEN. `]`, `-` and `\` break the class
   the same way. Cheap, load-time, and it turns a silent widening into a crash
   on the line that caused it. */
if (typeof SELECTOR_GLYPHS !== 'string' || !SELECTOR_GLYPHS.length
    || /[\\\]^-]/.test(SELECTOR_GLYPHS)) {
  throw new Error('SELECTOR_GLYPHS must be a non-empty string of plain characters: '
    + 'it is interpolated into a regex character class, where ^ ] - and \\ change its meaning');
}

/**
 * Codex's needs-you shapes (#249). OBSERVED, per this file's own rule that
 * guessed wordings are 0 for 1 against reality: captured from a live
 * codex-cli 0.149.0 pane on this machine, 2026-08-23. Its selection dialog
 * draws
 *
 *   › 1. Yes, continue
 *     2. No, quit
 *
 * and the selector glyph is › (U+203A), NOT Claude's ❯ (U+276F), which is
 * the whole reason this card exists: to a byte-for-byte matcher those are
 * different prompts, so a Codex agent asking a question matched nothing and
 * the board's one red state was structurally unreachable for it.
 *
 * ⚠️ ONE OBSERVED SHAPE, DELIBERATELY. The command-approval dialog could
 * not be observed tonight (this machine's Codex API key answers 401, a
 * finding reported on its own), so it is not guessed at here. Add to this
 * list by OBSERVING, exactly as the rate-limit markers demand.
 */
/**
 * 🛑 ANCHORED, BECAUSE #1178 FIXED THE CLAUDE BRANCH AND LEFT THIS ONE (#1243).
 *
 * Its Claude counterpart three lines up, `OPTION_LINE`, is `/^\s*❯\s*\d+\.\s/`,
 * and #1178's note beside it says why: *"structural options only when the glyph
 * OPENS the line. `and then ❯ 1. Yes underneath it.` is prose about a prompt,
 * not a prompt."* Exactly the same is true of `›`, and this array was tested
 * anywhere in the tail. Measured before the anchor: a codex agent whose screen
 * carried the sentence `The codex marker is the line drawn as › 1. Yes.`
 * classified `needs_you`.
 *
 * The `m` flag matters: the codex classifier tests this against the whole tail
 * rather than per line, so `^` has to mean line-start rather than text-start.
 * `chat.js`'s two consumers (`:930`, `:1270`) already test one line at a time,
 * where the anchor is correct either way.
 *
 * 📌 KEPT NARROW ON THE VOCABULARY ON PURPOSE. `OPTION_LINE` accepts any digit;
 * this stays on the captured `1. Yes` because every Codex shape in this file was
 * captured from a live pane (#249, #998) and a second observed prompt is what
 * would license widening it, not a symmetry argument.
 */
/* 🔑 THE SECOND OBSERVED PROMPT ARRIVED, AND IT IS WHAT LICENSES THE WIDENING
   (#1320). The note above says so in its own words: "a second observed prompt is
   what would license widening it, not a symmetry argument." This is not the
   symmetry argument. PigeonPete captured this off a live pane on 2026-08-28
   while answering #1315, verbatim:

       › 1. Update now (runs `npm install -g @openai/codex`)
         2. Skip
         3. Skip until next version

   ⇒ The old list required the first option to literally say `Yes`, so EVERY
   codex agent stopped here and the board called it `unknown`, the same word it
   uses for an agent that is merely quiet. Nothing escalated. Nobody was told.

   ⚠️ IT MATCHES THE STRUCTURE, NOT THE WORDS, and that is the point of the card:
   a prompt that is not phrased as a question was invisible. `Update now` is not
   a question and neither is `Skip`.

   🛑 BUT IT REQUIRES A SECOND OPTION LINE, which plain OPTION_LINE does not, and
   that is deliberate rather than cautious: codex draws `›` as its COMPOSER
   glyph, so somebody typing `1. fix the bug` into the box would render
   `› 1. fix the bug` and a bare option-line pattern would call that a prompt.
   A real prompt always draws its other choices underneath, unglyphed. Measured
   against both of Pete's captures and against a composer line.

   📌 THE ANCHOR AND THE `m` FLAG SURVIVE UNCHANGED, for #1243's reason stated
   above: `^` has to mean line-start because this is tested against the whole
   tail, or prose describing a prompt classifies as one. */
const CODEX_NEEDS_YOU_MARKERS = Object.freeze([
  /^\s*›\s*1\.\s*Yes/m,
  /^\s*›\s*\d+\.\s.*\n\s*\d+\.\s/m,
]);

/* #4589 (Josh, 2026-09-29 11:42): CODEX'S "HOOKS NEED REVIEW" DIALOG. Codex 0.149.1 stops at startup
   when a hook it has not been told to trust is enabled (the desktop app's bundled plugins, in the shared
   ~/.codex, bring four), and Kosmos typed the person's first message into it: the text vanished and
   Enter opened the review table. Captured off a live pane on this Mac with one project hook
   (test-support/codex-screens/, both screens), in the order a typed message meets them:
     MENU:   "Hooks need review" / "› 1. Review hooks" / "2. Trust all and continue" /
             "3. Continue without trusting (hooks won't run)" / "Press enter to confirm or esc to go back"
     TABLE:  "⚠ N hooks need review before they can run." / the per-event table /
             "Press t to trust all; enter to review hooks; esc to close"  (the words on the card)
   🔑 THE DIALOG IS THE LAST THING ON THE SCREEN, and that is what separates it from the same words in an
   agent's tool output: each screen's own footer must be the last non-blank row. The MENU draws at the
   TOP of the pane with the rest blank, so trailing blank rows are dropped first (a fixed "last 25 rows"
   of the raw capture holds nothing but blanks there). Matched to 0.149.1's layout: a later Codex that draws a row
   below either footer reads as no dialog. Returns { screen: 'menu'|'table', evidence } or null. */
const CODEX_HOOK_MENU_TITLE = /^\s*Hooks need review\s*$/;
const CODEX_HOOK_TABLE_FOOTER = /^\s*Press t to trust all; enter to review hooks; esc to close\s*$/;
const CODEX_HOOK_TABLE_WARNING = /^\s*(?:⚠\s*)?\d+ hooks? needs? review before (?:it|they) can run\.\s*$/;
/* The same two footers matched at the END of a joined run of rows, so a wrapped footer still counts (round 1). */
/* kosmos#10790: Codex 0.169.0 (the version Kosmos installs) words all four footers differently; each pattern holds the
   0.149.1 wording and the 0.169.0 one, both from captures in test-support/codex-screens. A test there ties the captures
   to the installed version, so a new pin without new captures goes red. */
const CODEX_HOOK_MENU_FOOTER_END = /(?:Pressentertoconfirmoresctogoback|enterconfirm·escskip)$/;
const CODEX_HOOK_TABLE_FOOTER_END = /(?:Pressttotrustall;entertoreviewhooks;esctoclose|ttrustall·enterreview·escclose)$/;
/* Round 5: the THIRD screen, one hook's review, reached by Enter on the table ("enter to review hooks"). Captured on a
   live pane (test-support/codex-screens/hook-review-hook-0.149.1.txt): its footer is "Press t to trust; esc to go
   back", so a single "t" typed there trusts that hook. */
const CODEX_HOOK_ONE_FOOTER_END = /(?:Pressttotrust;esctogoback|ttrust·escback)$/;
const CODEX_HOOK_ONE_ROW = /^\s*(?:\[!\]\s*Hook\s+\d+\b|(?:›\s*)?\[!\]\s+\d+\s+\S)/;   // 0.169.0: "› [!]  1  Unnamed hook · new"
/* Round 6: the per-hook screen's constant "Trust ... review required" row sits a few rows above its footer, whatever
   the hook's command length (a long inline script pushed the other anchors above the last 30 rows). */
const CODEX_HOOK_TRUST_ROW = /^\s*Trust\s{2,}.*review required\s*$/;
/* A Codex screen we could not read (round 2): not proof that no dialog is up, so nothing is typed. */
const CODEX_UNSEEN_SENTENCE = 'we could not see its screen just now, so nothing was typed: Codex may be showing a question '
  + 'there that typed text would answer. Send this again in a moment.';
/* A Codex screen that is blank when read: the program is still drawing at startup (round 1). */
const CODEX_STARTING_SENTENCE = 'it is still starting (its screen is blank), so nothing was typed: Codex may be about to ask '
  + 'a question on that screen, and typed text would answer it. Send this again in a moment.';
const CODEX_HOOK_ROWS = 30;
function codexHookReview(paneText) {
  const rows = String(paneText == null ? '' : paneText).split('\n').map((r) => r.trimEnd());
  while (rows.length && !rows[rows.length - 1]) rows.pop();
  if (!rows.length) return null;
  const tail = rows.slice(-CODEX_HOOK_ROWS);
  /* Blind review round 1: on a pane narrower than the footer (about 58 columns: someone attached from a small
     terminal), Codex wraps the footer over two or three rows, and a match on the last row alone missed the dialog
     entirely. So the footer is matched at the END of the last three rows joined, and the heading / warning above it
     is looked for in what precedes those rows. */
  const WRAP = 3;
  /* Whitespace is ignored: a wrap may fall between words or inside one, and a join cannot know which. */
  const lastJoined = tail.slice(-WRAP).join('').replace(/\s+/g, '');
  const above = tail.slice(0, -1);
  if (CODEX_HOOK_MENU_FOOTER_END.test(lastJoined)) {
    const title = above.slice().reverse().find((r) => CODEX_HOOK_MENU_TITLE.test(r));
    return title ? { screen: 'menu', evidence: title.trim() } : null;
  }
  /* kosmos#10790: while 0.169.0 writes the trust down it draws the same menu with no numbers and no footer (from Codex's
     own recorded screen, startup_hooks_picker_progress; too short to catch live). On a second try the reason the first
     one failed stands where "Trusting hooks..." would (its source). Still not a prompt to type into. */
  const working = tail.findIndex((r) => /^\s*(?:Trusting hooks\.\.\.\s*$|Failed to trust hooks:)/.test(r));
  if (working > 0 && tail.slice(0, working).some((r) => CODEX_HOOK_MENU_TITLE.test(r))
    && tail.slice(working + 1).some((r) => /^\s*(?:›\s*)?Review hooks\s*$/.test(r))
    && /Continuewithouttrusting\(hookswon'trun\)$/.test(lastJoined)) {
    return { screen: 'menu', evidence: 'Hooks need review' };
  }
  if (CODEX_HOOK_TABLE_FOOTER_END.test(lastJoined)) {
    const joined = above.map((r) => r.trim()).join(' ');
    const warning = above.slice().reverse().find((r) => CODEX_HOOK_TABLE_WARNING.test(r));
    const wrapped = warning ? null : (joined.match(/(?:⚠\s*)?\d+ hooks? needs? review before (?:it|they) can run\./) || [null])[0];
    return { screen: 'table', evidence: (warning || wrapped || 'Press t to trust all; enter to review hooks; esc to close').trim().replace(/^⚠\s*/, '') };
  }
  if (CODEX_HOOK_ONE_FOOTER_END.test(lastJoined)) {
    /* Its own "N hook(s) need(s) review" line or a "[!] Hook N" row must be above, so the footer words alone are
       not enough. */
    /* Anchors searched over the WHOLE screen (round 6: not only the last CODEX_HOOK_ROWS), plus the Trust row near
       the footer, which a long command cannot push away. */
    const warning = rows.slice().reverse().find((r) => CODEX_HOOK_TABLE_WARNING.test(r));
    const hookRow = rows.some((r) => CODEX_HOOK_ONE_ROW.test(r));
    /* Round 7: the Trust row is matched on the last rows JOINED with whitespace removed, as the footers are, so it is
       found when a narrow pane wraps it (a long command and a narrow pane together hid every anchor). */
    const trustRow = rows.slice(-8).some((r) => CODEX_HOOK_TRUST_ROW.test(r))
      || /Trust[^]{0,40}reviewrequired/.test(rows.slice(-14).join('').replace(/\s+/g, ''));
    if (!warning && !hookRow && !trustRow) return null;
    return { screen: 'hook', evidence: (warning || 'Press t to trust; esc to go back').trim().replace(/^⚠\s*/, '') };
  }
  return null;
}
/* The sentence the delivery refusal gives (engine/chat.js), about the AGENT: what it is stopped on, that typing
   cannot answer it, and what to do. Trusting hooks is the person's call, so it recommends no answer. Plain
   characters: rendered through textContent and as JSON. */
const CODEX_HOOK_DIALOG_SENTENCE = 'it is waiting on a Codex hook approval: Codex found hooks it has not been told to trust '
  + '(often from the Codex desktop app\u2019s plugins) and will not start until someone answers. Typing cannot answer it, '
  + 'so nothing was typed. It is answered on its agent page in Kosmos (the box above the conversation), by the person; then send this again.';
/* #4607 (review round 3): the trusted-but-open list. Its hooks are trusted already; Codex waits for the list to close. */
const CODEX_HOOK_PAGE_EVIDENCE = 'a Codex hook page is open';
const CODEX_HOOK_PAGE_SENTENCE = 'one of Codex\u2019s hook pages is open on its screen, and a message typed there could be taken as keys that change them, so nothing '
  + 'was typed. Press Escape until it closes, in This agent\u2019s Terminal, under AI Settings on its page in Kosmos; then send this again.';
/* The same on a page where hooks still wait for review: closing it all the way means going on without them, so it says so. */
const CODEX_HOOK_PAGE_WAITS_SENTENCE = 'one of Codex\u2019s hook pages is open on its screen with hooks still waiting for review, so nothing '
  + 'was typed. Choose there, in This agent\u2019s Terminal, under AI Settings on its page in Kosmos: Escape goes back a page, and on the list of hooks it goes on without them. Then send this again.';
const CODEX_HOOK_LIST_SENTENCE = 'its Codex hook list is open on its screen, so nothing was typed: Codex waits for it to be '
  + 'closed. It is closed on its agent page in Kosmos (the box above the conversation), by the person; then send this again.';
/* True when a card's evidence is this dialog's. Only the Codex hook branch of classify writes these rows as
   needs_you evidence. Unlike isTrustDialogEvidence, NO production code keys on it (round 4): the delivery floor
   reads the screen fresh. Its callers are the tests that pin what the card shows. */
function isCodexHookEvidence(evidence) {
  return typeof evidence === 'string'
    && (CODEX_HOOK_MENU_TITLE.test(evidence) || CODEX_HOOK_TABLE_WARNING.test(evidence) || CODEX_HOOK_TABLE_FOOTER.test(evidence)
      || /^Press t to trust; esc to go back$/.test(evidence) || evidence === 'Press enter to view hooks; esc to close' || evidence === CODEX_HOOK_PAGE_EVIDENCE);
}

/* #4607: the table AFTER "t" trusted every hook (measured 2026-09-30 on a live pane, Codex 0.149.1,
   test-support/codex-screens/hook-review-table-trusted-0.149.1.txt): the Review column is gone and the footer is
   "Press enter to view hooks; esc to close". Nothing is left to trust; Esc closes it to the prompt. Matched like the
   other footers: at the end of the last rows joined, with its own heading above, so the words in tool output do not
   count. codexHookReview does not return this screen (there is no question on it). */
const CODEX_HOOK_TRUSTED_FOOTER_END = /(?:Pressentertoviewhooks;esctoclose|enterdetails·escclose)$/;
function codexHookTrustedTable(paneText) {
  const rows = String(paneText == null ? '' : paneText).split('\n').map((r) => r.trimEnd());
  while (rows.length && !rows[rows.length - 1]) rows.pop();
  if (!rows.length) return false;
  const tail = rows.slice(-CODEX_HOOK_ROWS);
  if (!CODEX_HOOK_TRUSTED_FOOTER_END.test(tail.slice(-3).join('').replace(/\s+/g, ''))) return false;
  /* Wrap-tolerant, like the footers (review round 7: on a narrow pane the heading wraps and a one-row match missed
     the list, so a Trust read as failed and the open list went unguarded). */
  if (!/Lifecyclehooksfromconfigandenabledplugins\./.test(tail.slice(0, -1).join('').replace(/\s+/g, ''))) return false;
  /* The measured shape (review round 12: a loose match let four printed lines read as this list, draw an Escape, and
     refuse messages): its "Event  Installed  Active  Description" header below the heading, then ONLY event rows up
     to the footer, at least five of them (0.149.1 draws eleven), and at least one ACTIVE hook (review round 3: the
     same viewer with nothing active is Codex's plain /hooks list, where "trusted" would be untrue). */
  const head = tail.findIndex((r) => /^\s*Event\s+(?:Installed\s+Active\s+Description|Active\/Installed)\s*$/.test(r));
  if (head < 0) return false;
  /* 0.169.0 shows eight rows of a longer list, between rows that hold only an arrow, and marks the chosen one with ›. */
  const body = tail.slice(head + 1).filter((r) => r.trim() && !/^\s*[↑↓]\s*$/.test(r));
  const footerRows = body.length - body.findIndex((r) => /Press|\besc close\b/.test(r));
  const events = body.slice(0, body.length - Math.max(footerRows, 1));
  /* The number of active hooks: "Stop  2  2  Right before ..." or, in a narrow window on 0.169.0, "Stop  2/2". */
  const active = (r) => {
    const wide = /^\s*(?:›\s*)?[A-Za-z]+\s+\d+\s+(\d+)\s+\S/.exec(r);
    const narrow = wide ? null : /^\s*(?:›\s*)?[A-Za-z]+\s+(\d+)\/\d+\s*$/.exec(r);
    return wide ? Number(wide[1]) : narrow ? Number(narrow[1]) : null;
  };
  if (events.length < 5 || events.some((r) => active(r) === null)) return false;
  return events.some((r) => active(r) > 0);
}
/* kosmos#10790 (review round 1): ANY page of Codex's hook browser, for refusing to type only. The two readers above know the
   pages that carry a choice; the others took a message as raw keys: one hook's page after its first hook was trusted
   (another may still wait there, and a letter moves, trusts or switches hooks off), the plain list, and the list in a
   window so narrow that Codex cuts its footer. The footers are every one in Codex's own recorded screens, 0.149.1 and
   0.169.0; the page's own line under its heading must be above. No button is drawn for these. */
const CODEX_HOOK_PAGE_FOOTERS = Object.freeze([
  'Pressttotrustall;entertoreviewhooks;esctoclose', 'Pressentertoviewhooks;esctoclose', 'Pressttotrust;esctogoback',
  'Pressspaceorentertotoggle;esctogoback', 'Managedhooksarealwayson;pressesctogoback', 'Pressesctogoback',
  'ttrustall·enterreview·escclose', 'enterdetails·escclose', 'ttrust·escback',
  'space/entertoggle·escback', 'Managed(alwayson)·escback', 'escback',
]);
const CODEX_HOOK_PAGE_LINE = /Lifecyclehooksfromconfig|Turnhooksonoroff\.|\d+hooks?needs?reviewbefore(?:it|they)canrun\./;
function codexHookPageOpen(paneText) {
  const rows = String(paneText == null ? '' : paneText).split('\n').map((r) => r.replace(/\s+/g, '')).filter(Boolean);
  if (!rows.length) return false;
  const last = rows[rows.length - 1];
  // Whole rows only (it may wrap over three): a sentence ending in "... desc back" is not the footer "esc back".
  const ends = [1, 2, 3].map((n) => rows.slice(-n).join(''));
  /* Cut at the window's edge: what is left is still the start of a footer. */
  if (!CODEX_HOOK_PAGE_FOOTERS.some((f) => ends.includes(f) || (last.length >= 8 && f.startsWith(last)))) return false;
  return CODEX_HOOK_PAGE_LINE.test(rows.slice(0, -1).join(''));
}
/* What the person is told about one of those pages with no buttons drawn for it, or null. `waits`: hooks there still need
   review (one hook's page after its first was trusted, or the waiting list cut by a narrow window), and Escape on the
   list means going on without them, so they are told that instead of "until it closes". */
function codexHookPageWords(paneText) {
  if (!codexHookPageOpen(paneText) || codexHookReview(paneText) !== null || codexHookTrustedTable(paneText)) return null;
  const waits = /\d+hooks?needs?review/.test(String(paneText).replace(/\s+/g, ''));
  return { waits, what: waits
    ? ' with hooks still waiting for review; choose in its Terminal, where Escape on the list of hooks goes on without them'
    : '; press Escape in its Terminal until it closes' };
}
/* #4607 (review round 1): the menu key is the number Codex prints beside the exact option, never its position (a
   Codex that reorders the menu would otherwise get "Trust all" when the person chose to continue without). Rows are
   read from the menu's own block, the last rows of the screen, as "› 1. Review hooks" / "2. Trust all and continue" /
   "3. Continue without trusting (hooks won't run)". Returns { trust, skip }, each a digit or null. */
const CODEX_HOOK_MENU_TRUST = /^\s*(?:›\s*)?(\d)\.\s+Trust all and continue\s*$/;
const CODEX_HOOK_MENU_SKIP = /^\s*(?:›\s*)?(\d)\.\s+Continue without trusting\b.*$/;
function codexHookMenuKeys(paneText) {
  if (!codexHookReview(paneText) || codexHookReview(paneText).screen !== 'menu') return { trust: null, skip: null };
  const rows = String(paneText == null ? '' : paneText).split('\n').map((r) => r.trimEnd());
  while (rows.length && !rows[rows.length - 1]) rows.pop();
  /* Only the menu's OWN rows: after its last "Hooks need review" title (review round 3: an option row echoed in the
     transcript above could otherwise supply a digit when Codex rewords both of its own). */
  let from = -1;
  rows.forEach((r, i) => { if (CODEX_HOOK_MENU_TITLE.test(r)) from = i; });
  if (from < 0) return { trust: null, skip: null };
  /* The EXACT measured block, and nothing else (review round 9: a "Hooks need review" line and option rows written by
     an agent, above another popup with the same footer, read as the menu, and Trust pressed "2" there). From the
     title to the end, blank rows aside: the count, the sandbox line, "1. Review hooks", the Trust and Continue rows
     (either order), then only the footer (which may wrap). Any other row between them returns no digit. */
  const block = rows.slice(from + 1).filter((r) => r.trim());
  if (block.length < 6) return { trust: null, skip: null };
  if (!CODEX_HOOK_MENU_COUNT.test(block[0])) return { trust: null, skip: null };
  if (!/^\s*Hooks can run outside the sandbox after you trust them\.\s*$/.test(block[1])) return { trust: null, skip: null };
  /* kosmos#10790: when Codex could not write the trust down it draws the menu again with the reason in between (its own
     recorded screen, both versions). The choices are the same, so the person can still continue without the hooks. */
  let failed = false;
  if (/^\s*Failed to trust hooks:/.test(block[2])) {
    const menuAt = block.findIndex((r) => /^\s*(?:›\s*)?1\.\s+Review hooks\s*$/.test(r));
    if (menuAt < 0) return { trust: null, skip: null };
    block.splice(2, menuAt - 2);
    failed = true;
  }
  if (!/^\s*(?:›\s*)?1\.\s+Review hooks\s*$/.test(block[2])) return { trust: null, skip: null };
  const pair = [block[3], block[4]];
  const t = pair.map((r) => CODEX_HOOK_MENU_TRUST.exec(r)).filter(Boolean);
  const k = pair.map((r) => CODEX_HOOK_MENU_SKIP.exec(r)).filter(Boolean);
  if (t.length !== 1 || k.length !== 1) return { trust: null, skip: null };
  const footer = block.slice(5).join('').replace(/\s+/g, '');
  const newer = footer === 'enterconfirm·escskip';   // kosmos#10790: 0.169.0
  if (!newer && footer !== 'Pressentertoconfirmoresctogoback') return { trust: null, skip: null };
  const trust = t[0][1];
  const skip = k[0][1];
  const keys = { trust, skip: skip !== trust ? skip : null, ...(failed ? { failed: true } : {}) };
  if (!newer) return keys;
  /* kosmos#10790, measured on 0.169.0: the Trust number only moves the mark to that row, and Enter confirms it; the
     Continue number still acts at once. `picked` is the number of the row marked now. */
  const marked = block.slice(2, 5).map((r) => /^\s*›\s*(\d)\./.exec(r)).filter(Boolean);
  return { ...keys, trustNeedsEnter: true, picked: marked.length === 1 ? marked[0][1] : null };
}
/* #4607 (review round 10): the EXACT measured shape of the table and of one hook's page, required before a key is
   pressed on either (codexHookReview stays loose on purpose: for #4589's floor a false positive only refuses typing,
   which is safe; for a key it would press "t" on a bare footer an agent printed). Table: its "N hooks need review"
   warning, the "Event  Installed  Active  Review" header below it, at least one row with a hook to review, and the
   footer last. Hook page: its warning, a "[!] Hook N" row below it, and its footer last. Not every row between those
   anchors is checked: what makes it safe is that Codex's own footer must be the LAST rows, which agent text printed
   above a live Codex screen cannot be. */
function codexHookScreenExact(paneText, screen) {
  const rows = String(paneText == null ? '' : paneText).split('\n').map((r) => r.trimEnd());
  while (rows.length && !rows[rows.length - 1]) rows.pop();
  const last3 = rows.slice(-3).join('').replace(/\s+/g, '');
  const lastIdx = (re) => { let k = -1; rows.forEach((r, i) => { if (re.test(r)) k = i; }); return k; };
  const warn = lastIdx(CODEX_HOOK_TABLE_WARNING);
  if (warn < 0) return false;
  if (screen === 'table') {
    if (!CODEX_HOOK_TABLE_FOOTER_END.test(last3)) return false;
    const head = rows.findIndex((r, i) => i > warn && /^\s*Event\s+Installed\s+Active\s+Review\b/.test(r));
    if (head < 0) return false;
    return rows.slice(head + 1).some((r) => { const m = CODEX_HOOK_TABLE_ROW.exec(r); return !!m && Number(m[4]) > 0; });
  }
  if (screen === 'hook') {
    if (!CODEX_HOOK_ONE_FOOTER_END.test(last3)) return false;
    return rows.some((r, i) => i > warn && CODEX_HOOK_ONE_ROW.test(r));
  }
  return false;
}

/* #4607: what the card shows beside its two buttons. From the MENU, the count ("2 hooks are new or changed."); from
   the TABLE, the events with hooks to review (the Review column); from one HOOK, its event and source. Only what the
   screen says: null fields when it does not say them. */
const CODEX_HOOK_MENU_COUNT = /^\s*(\d+) hooks? (?:is|are) new or changed\.\s*$/;
const CODEX_HOOK_TABLE_ROW = /^\s*(?:›\s*)?([A-Za-z]+)\s+(\d+)\s+(\d+)\s+(\d+)\s+\S.*$/;
function codexHookSummary(paneText) {
  const seen = codexHookReview(paneText);
  if (!seen) return codexHookTrustedTable(paneText) ? { screen: 'trusted', count: null, events: [], source: null, command: null } : null;
  /* Only the dialog's own rows, the last on the screen, and the LAST match (review round 2: an earlier count, event or
     source in scrollback or echoed by the agent must not be shown as this dialog's). */
  const all = String(paneText == null ? '' : paneText).split('\n').map((r) => r.trimEnd());
  while (all.length && !all[all.length - 1]) all.pop();
  const rows = all.slice(-CODEX_HOOK_ROWS);
  let count = null;
  const events = [];
  let source = null;
  let command = null;
  if (seen.screen === 'menu') {
    const m = rows.map((r) => CODEX_HOOK_MENU_COUNT.exec(r)).filter(Boolean).pop();
    if (m) count = Number(m[1]);
  } else if (seen.screen === 'table') {
    /* Only the table's own rows: after its "Event  Installed  Active  Review" header (review round 9: a transcript
       row of the same shape above it added a made-up event). */
    let head = -1;
    rows.forEach((r, i) => { if (/^\s*Event\s+Installed\s+Active\s+Review\b/.test(r)) head = i; });
    for (const r of head >= 0 ? rows.slice(head + 1) : []) {
      const m = CODEX_HOOK_TABLE_ROW.exec(r);
      if (m && Number(m[4]) > 0) events.push({ event: m[1], count: Number(m[4]) });
    }
    if (events.length) count = events.reduce((n, e) => n + e.count, 0);
    /* kosmos#10790: 0.169.0 shows eight rows of a longer list, so the events in view may not be all of them. Codex's own
       warning has the whole number; when the rows do not add up to it, no event is named rather than some of them. */
    const said = rows.map((r) => /^\s*(?:⚠\s*)?(\d+) hooks? needs? review before (?:it|they) can run\.\s*$/.exec(r)).filter(Boolean).pop();
    if (said && Number(said[1]) !== count) { count = Number(said[1]); events.length = 0; }
  } else if (seen.screen === 'hook') {
    /* The page's own block: from its last "[!] Hook N" row (or its "... hooks" heading) to the end, over the whole
       screen, so a long command cannot push its fields out of view (review round 7). Its "N hooks need review" line
       counts only THIS event's hooks (measured: the table said 2, this page 1), so no total is claimed from here. */
    /* The page's own block starts at its "<Event> hooks" heading, found by searching UP from the first "[!] Hook N"
       row (review round 13: a fixed offset missed the heading and warning once an event had three or more hooks). */
    /* Within the dialog's own rows only (review round 14: a "[!] Hook 1" row printed higher up must not start it). */
    const floor = Math.max(0, all.length - 2 * CODEX_HOOK_ROWS);
    const firstHook = all.findIndex((r, i) => i >= floor && CODEX_HOOK_ONE_ROW.test(r));
    let start = firstHook;
    for (let i = firstHook - 1; i >= 0 && i >= firstHook - 12; i -= 1) { if (/^\s*[A-Za-z]+ hooks\s*$/.test(all[i])) { start = i; break; } }
    const block = start >= 0 ? all.slice(start) : rows;
    const ev = block.map((r) => /^\s*Event\s{2,}(\S+)\s*$/.exec(r)).filter(Boolean).pop();
    /* This event's own hook count, from its page's warning (round 13: it was always 1). */
    const evWarn = block.map((r) => /^\s*(?:⚠\s*)?(\d+) hooks? needs? review before (?:it|they) can run\.\s*$/.exec(r)).filter(Boolean)[0];
    if (ev) events.push({ event: ev[1], count: evWarn ? Number(evWarn[1]) : 1 });
    let si = -1;
    block.forEach((r, i) => { if (/^\s*Source\s{2,}\S/.test(r)) si = i; });
    if (si >= 0) {
      /* The source can wrap onto the next row (the captured screen does), which carries no label. */
      const first = block[si].replace(/^\s*Source\s+/, '');
      source = first;
      for (let j = si + 1; j < block.length && /^\s{8,}\S/.test(block[j]) && !/^\s*[A-Z][a-z]+\s{2,}/.test(block[j]); j += 1) {   // kosmos#10790: every row of it
        source += (/[\/\-]$/.test(source) ? '' : ' ') + block[j].trim();
      }
      /* One line, capped: it is shown beside the Trust button, and it is text from the screen, not ours. */
      source = source.replace(/\s+/g, ' ').trim();
      source = (source.length > 160 ? cutUnits(source, 159) + '\u2026' : source) || null;   // #7108; kosmos#10790: a cut one says so
    }
    /* Round 6: the one page that shows what the hook RUNS. Capped and one line, like the source. */
    let ci = -1;
    block.forEach((r, i) => { if (/^\s*Command\s{2,}\S/.test(r)) ci = i; });
    /* A page for an event with more than one hook shows only the selected hook's command (review round 11), so no
       command is claimed for the event then. */
    const pageWarn = block.map((r) => CODEX_HOOK_TABLE_WARNING.exec(r) && /(\d+) hooks? need/.exec(r)).filter(Boolean).pop();
    if (pageWarn && Number(pageWarn[1]) > 1) ci = -1;
    if (ci >= 0) {
      /* Its wrapped rows too (no label, deeper indent), up to the next labelled row; cut at 160 with an ellipsis so a
         shortened command never reads as the whole of it (review round 7). */
      const parts = [block[ci].replace(/^\s*Command\s+/, '')];
      for (let j = ci + 1; j < block.length && /^\s{8,}\S/.test(block[j]) && !/^\s*[A-Z][a-z]+\s{2,}\S/.test(block[j]); j += 1) parts.push(block[j].trim());
      const whole = parts.join(' ').replace(/\s+/g, ' ').trim();
      command = whole ? (whole.length > 160 ? cutUnits(whole, 159) + '\u2026' : whole) : null;   // #7108
    }
  }
  return { screen: seen.screen, count, events, source, command };
}

/* #4004: Gemini CLI (0.61.0, measured 2026-09-26 against a fake 429 in a real tmux pane) on a daily quota.
   While it waits, its quota question is on screen ("Usage limit reached for <model>." over numbered options that
   end in "Stop"), and it waits there forever. After Stop, it is back at its prompt under
   "✕ [API Error: You have exhausted your daily quota on this model.]". Rows may carry the dialog's box border (│),
   stripped before matching the question (the error line is matched on the raw row, round 9). Both rules are anchored to Gemini's own shapes, because an agent can have these words
   on screen in its tool output (a grep, another pane's capture) while it is working. */
const GEMINI_QUOTA_DIALOG = /^Usage limit reached for\b/i;
const GEMINI_QUOTA_OPTION = /^(?:[●○>]\s*)?\d+\.\s+\S.*$/;
const GEMINI_QUOTA_STOP = /^(?:[●○>]\s*)?\d+\.\s+Stop\s*$/i;
const GEMINI_QUOTA_ERROR = /^✕\s*\[API Error:.*exhausted your daily quota\b/i;
/* Review round 8: the same question also comes up for other limits (a model the key has no free quota for, a long
   retry delay), and after Stop those print Google's own message instead, e.g. "You exceeded your current quota ...
   limit: 0". Not a daily limit, so no midnight reset is promised for it. */
const GEMINI_QUOTA_OTHER = /^✕\s*\[API Error:.*(?:exceeded your current quota|RESOURCE_EXHAUSTED|\blimit:\s*0\b)/i;
const GEMINI_BOX_EDGE = /^[╭╮╰╯─]+$/;
const GEMINI_COMPOSER = /Type your message/i;
const GEMINI_LIMIT_ROWS = 14;
/* kosmos#10775: a row with its trailing blanks and right "│" frame cut, as `.replace(/[\s│]+$/, '')` did, in one pass from
   the end. That pattern retries from every blank of a run that is not at the end, so a row with 20,000 spaces before a
   word cost about half a second to read, during which the board answered nobody. */
function trimEndFrame(s) {
  const t = String(s);
  let e = t.length;
  while (e > 0 && (t[e - 1] === '│' || /\s/.test(t[e - 1]))) e -= 1;
  return t.slice(0, e);
}
function geminiRow(r) { return trimEndFrame(String(r).replace(/^[\s│]+/, '')); }
/* The number Gemini printed beside "Stop" in its quota question, or null. The one parser of that row: the reading
   below and chat.answerGeminiQuotaStop both use it. Reads the LAST such row (the dialog is at the bottom). */
function geminiStopKey(paneText) {
  const rows = String(paneText || '').split('\n').map(geminiRow).filter((r) => r).reverse();
  const row = rows.find((r) => GEMINI_QUOTA_STOP.test(r));
  const m = row ? row.match(/(\d+)\./) : null;
  return m ? m[1] : null;
}
/* The question is up: its message, then numbered options ending in Stop, and nothing after them but the box's
   bottom edge (the real dialog replaces the composer; a quoted copy has the agent's own screen below it). Or the
   quota error is Gemini's newest line: nothing after it but its empty composer and footer. */
function geminiQuotaReading(paneText, afterStop) {
  /* Two views of the same rows, kept in step: `rows` with the question box's border stripped (for the question), and
     `raw` with only trailing space removed (for the error line). The border strip would also erase what marks a
     QUOTED error: a working agent's tool output prints it behind a "│", and its own answer indents it under "✦".
     Gemini's own error line starts at the left edge (captured), so it is matched there, on the raw row (round 9). */
  const pairs = String(paneText || '').split('\n').map((line) => ({ row: geminiRow(line), raw: String(line).trimEnd() }))
    .filter((p) => p.row).slice(-GEMINI_LIMIT_ROWS);
  const rows = pairs.map((p) => p.row);
  const raw = pairs.map((p) => p.raw);
  const m = rows.findIndex((r) => GEMINI_QUOTA_DIALOG.test(r));
  if (m >= 0) {
    const after = rows.slice(m + 1);
    const lastOpt = after.reduce((at, r, i) => (GEMINI_QUOTA_OPTION.test(r) ? i : at), -1);
    const hasStop = geminiStopKey(after.join('\n')) !== null;
    if (lastOpt >= 0 && hasStop && after.slice(lastOpt + 1).every((r) => GEMINI_BOX_EDGE.test(r))) {
      return { dialog: true, evidence: rows[m] };
    }
  }
  let at = -1;
  /* `afterStop`: Kosmos answered this agent's usage-limit question Stop a moment ago, so Gemini's own error line in
     this position is that limit whatever Google's words are (review round 11). Still only at the left edge, still
     only with the composer below and nothing working. */
  raw.forEach((r, i) => { if (GEMINI_QUOTA_ERROR.test(r) || GEMINI_QUOTA_OTHER.test(r) || (afterStop === true && /^✕\s*\[API Error:/.test(r))) at = i; });
  if (at < 0) return null;
  const below = rows.slice(at + 1);
  const newer = below.some((r) => (/^>\s+\S/.test(r) && !GEMINI_COMPOSER.test(r)) || /^✦/.test(r));
  if (newer) return null;   // a turn since: the person wrote, or the agent answered
  /* Gemini's own error sits right above its idle prompt: its composer follows, and nothing is working below it
     (a spinner). A copy of the line in a working agent's tool output has a spinner under it. */
  if (!below.some((r) => GEMINI_COMPOSER.test(r))) return null;
  if (below.some((r) => /esc to cancel|[\u2800-\u28FF]/i.test(r))) return null;
  return { dialog: false, daily: GEMINI_QUOTA_ERROR.test(raw[at]), evidence: rows[at].replace(/^✕\s*/, '') };
}

/* #4034: the same question box for other conditions (Gemini CLI 0.61.0). Captured: a model not found draws
   'Model "<model>" was not found or is invalid.' over "1. Keep trying / 2. Stop". From Gemini's source, not captured:
   "We are currently experiencing high demand ..." over the same options, as are a model not available in a region
   and "It seems like you don't have access to ..." (Switch / Upgrade / Stop). So the box is read by its SHAPE (a message
   inside a box top, numbered options one of which is a bare "Stop", nothing after but the box edge), whatever its
   message says. Not read: the credits dialogs, whose option is "Stop - Abort request". Returns the message's first
   sentence (its rows joined, so a narrow pane's wrapping does not cut it) and `from`, the line the box starts on,
   or null. A usage limit is geminiQuotaReading's, which runs first. It reads the same
   GEMINI_LIMIT_ROWS window, so a box whose top is further up than that is not read (as for a usage limit). */
/* Gemini's remedy hints inside the box ("/model to switch models.", "/stats model for usage details"), left out of the
   message so a box of hints alone is not read as a question. */
const GEMINI_HINT = /^\/[a-z]+(?:\s+[a-z]+)?\s+(?:to|for)\s/;
/* kosmos#10792: the question a Gemini agent puts to the person itself (its ask_user tool), which it may do with every tool
   auto-approved. Captured on the real gemini-cli 0.61.0, 2026-12-11 (test-support/gemini-screens); 0.73.0 records the same
   forms. Gemini draws the box only while the question is open, where its prompt would be. So it is the question unless the
   prompt or newer words of the agent stand below it (then it is a copy in a reply); a notice may (an update, a warning).
   `reportedOpen`: Gemini's own report says a question is open. Then the prompt below it is no objection: somebody can have
   turned off the setting that hides it. Its footer is the mark, joined over the rows a narrow window wraps it onto.
   Returns { evidence, from, answers }, or null. `evidence`: the question. `from`: the row its box starts on.
   `answers`: the highest number the person may send as an answer, 0 when a number is not one answer: several choices
   at once, several questions in one form, more questions waiting behind it ("1 of 2": one number answered both), the free
   answer being written, or the top of the box out of sight. Gemini's last row is always its "Enter a custom value", which
   opens a text field, so it is not counted. */
const GEMINI_ASK_FOOTER = /\bEnter to (?:select|submit)\b[^]{0,80}\bEsc to cancel$/;
const GEMINI_ASK_TITLE = /^Answer Questions(?:\s+(\d+) of (\d+))?$/;
function geminiAskReading(paneText, reportedOpen) {
  const lines = String(paneText || '').split('\n');
  let end = lines.length;
  let top = -1;
  let inside = null;
  while (inside === null) {
    end -= 1;
    while (end >= 0 && !/^\s*╰─+╯\s*$/.test(lines[end])) end -= 1;
    if (end < 0) return null;
    top = end - 1;
    while (top >= 0 && /^\s*│.*│\s*$/.test(lines[top])) top -= 1;
    const rows = lines.slice(top + 1, end).map(geminiRow);
    if (GEMINI_ASK_FOOTER.test(rows.filter((r) => r).slice(-3).join(' '))) inside = rows;
  }
  if (reportedOpen !== true && lines.slice(end + 1).some((r) => GEMINI_COMPOSER.test(r) || /^\s*[▄▀]{10,}\s*$/.test(r) || /^\s*✦/.test(r))) return null;
  const whole = top >= 0 && /^\s*╭─+╮\s*$/.test(lines[top]);
  const isOption = (r) => /^(?:●\s*)?\d+\.\s/.test(r);
  // The options are the last run from 1: a question may itself begin "1. ...".
  let firstOption = -1;
  inside.forEach((r, i) => { if (/^(?:●\s*)?1\.\s/.test(r)) firstOption = i; });
  if (firstOption < 0) firstOption = inside.findIndex(isOption);
  const footer = inside.findIndex((r) => /^Enter to (?:select|submit)\b/.test(r));
  const title = inside.map((r) => GEMINI_ASK_TITLE.exec(r)).find((m) => m);
  const several = inside.some((r) => /^←.*→$/.test(r)) || inside.some((r) => /^(?:●\s*)?\d+\.\s+\[[ xX✓]\]/.test(r))
    || !!(title && title[1] && title[1] !== title[2]);
  const prose = inside.slice(0, firstOption >= 0 ? firstOption : Math.max(0, footer))
    .filter((r) => r && !GEMINI_ASK_TITLE.test(r) && !/^[▲▼←>]/.test(r) && r !== '(Select all that apply)');
  const last = inside.filter(isOption).map((r) => Number(/(\d+)\./.exec(r)[1])).pop() || 0;
  const cut = inside.some((r) => r === '▼');   // more rows below: the last one in view is not the last one there is
  const writing = /^Enter to submit\b/.test(inside[footer] || '');   // the keys go into the free answer
  return {
    evidence: (whole && prose.join(' ').replace(/\s+/g, ' ').trim().slice(0, 300)) || 'a question on its screen',
    from: whole ? top : 0,
    answers: !whole || several || cut || writing ? 0 : Math.max(0, last - 1),
  };
}
/* kosmos#10791: the question card of Grok's ask_user_question, which it may draw with every tool approved. Captured on the
   real Grok 1.0.41, which Kosmos installs, and 1.0.106, 2026-12-11 (test-support/grok-screens). It stands where the prompt would be, every row behind a heavy
   bar, with one row of keys under it, so it is only read as the LAST thing on the screen. Grok files no report of it.
   Returns { evidence, from, answers, words, writing, filled }, or null. `answers`: the highest number that is one whole answer, 0 when none
   is (several choices, several questions, or the keys on the conversation instead, as after Escape). `words`: the
   free answer is empty, and open or to be opened with its key, z. `writing`: it is open. `filled`: it holds text. */
const GROK_ASK_ROW = /^\s*┃\s+([1-9a-fz])\s+(?:([(])[ ○●]\)|\[[ xX✓]\])\s/;
function grokAskReading(paneText) {
  const lines = String(paneText || '').split('\n');
  const full = lines.map((r, i) => ({ r, i })).filter((p) => p.r.trim());
  const keys = full.pop();
  if (!keys || /^\s*[┃│╰]/.test(keys.r) || !/\b(?:Tab(?:\/Space)?|Enter|Esc):/.test(keys.r)) return null;
  let n = full.length;
  while (n > 0 && /^\s*┃/.test(full[n - 1].r)) n -= 1;
  const card = full.slice(n);
  const rows = card.map((p) => GROK_ASK_ROW.exec(p.r));
  const first = rows.findIndex((m) => m);
  const nav = card.find((p) => /↑\/↓ navigate/.test(p.r));
  if (first < 0 || !nav) return null;
  const options = rows.filter((m) => m);
  const single = !/\[\d+\/\d+\]/.test(nav.r) && options.every((m) => m[2] === '(') && options[options.length - 1][1] === 'z';
  const listed = single && /\bTab:next answer\b/.test(keys.r);     // the keys go to the list of answers
  const writing = single && /^\s*Enter:submit\b/.test(keys.r);     // they go into the free answer
  const free = card.map((p) => /^\s*┃\s+z\s+\(●\)\s+❯(.*)$/.exec(p.r)).find((m) => m);
  const filled = !!free && free[1].replace(/[▀-▟]\s*$/, '').trim() !== '';   // it holds text, also when left with Escape; the last sign may be the scroll bar
  const evidence = card.slice(0, first).map((p) => p.r.replace(/^\s*┃/, '').trim()).filter((r) => r).join(' ').replace(/\s+/g, ' ').trim();
  return {
    evidence: evidence.slice(0, 300) || 'a question on its screen',
    from: card[0].i,
    answers: listed && options[0][1] === '1' ? options.filter((m) => /\d/.test(m[1])).length : 0,
    words: (listed || writing) && !filled,
    writing,
    filled,
  };
}
/* kosmos#10792: has the question behind Gemini's own report been closed? Its report does not say: Escape fires no hook
   (measured on 0.61.0), and an answer is followed by nothing until the turn ends. Its screen does: Gemini takes its prompt
   away while anything waits for the person, unless somebody turned that off (collapseDrawerDuringApproval), so the prompt
   standing there again with no question above it means nothing is waiting. Returns what the screen says instead,
   or null to leave the report alone. */
function geminiAskEnded(runner, reported, paneText) {
  if (runner !== 'gemini' || !reported || reported.found !== true || reported.state !== 'needs_you' || reported.by !== 'auto') return null;
  const rows = String(paneText || '').split('\n').filter((r) => r.trim()).slice(-GEMINI_LIMIT_ROWS);
  const at = rows.findIndex((r) => /^\s*[>*!]\s+Type your message or @path/.test(r));
  if (at < 0 || geminiAskReading(paneText, true) || geminiQuestionReading(paneText)) return null;
  return rows.some((r) => /\(esc to cancel\b/.test(r))
    ? { state: STATE.WORKING, confidence: CONFIDENCE.SCRAPED, because: 'it is mid-task' }
    : { state: STATE.IDLE, confidence: CONFIDENCE.SCRAPED, because: 'it is sitting at its prompt' };
}
function geminiQuestionReading(paneText) {
  /* Each row keeps its line number in the text, so the caller is told where the box starts (`from`) rather than
     finding it a second way. */
  const pairs = String(paneText || '').split('\n').map((line, i) => ({ row: geminiRow(line), i }))
    .filter((p) => p.row).slice(-GEMINI_LIMIT_ROWS);
  const rows = pairs.map((p) => p.row);
  const lastOpt = rows.reduce((at, r, i) => (GEMINI_QUOTA_OPTION.test(r) ? i : at), -1);
  if (lastOpt < 0 || !rows.slice(lastOpt + 1).every((r) => GEMINI_BOX_EDGE.test(r))) return null;
  let top = -1;
  for (let i = lastOpt; i >= 0; i -= 1) if (/^╭─+╮$/.test(rows[i])) { top = i; break; }
  if (top < 0) return null;
  const inside = rows.slice(top + 1, lastOpt + 1);
  const firstOpt = inside.findIndex((r) => GEMINI_QUOTA_OPTION.test(r));
  /* Stop among the options, wherever it sits: the one parser of that row, as geminiQuotaReading uses (review round 1). */
  if (geminiStopKey(inside.slice(firstOpt).join('\n')) === null) return null;
  const message = inside.slice(0, firstOpt).filter((r) => !GEMINI_HINT.test(r));
  if (!message.length) return null;
  const joined = message.join(' ').replace(/\s+/g, ' ').trim();
  const first = joined.match(/^.*?[.!?](?=\s|$)/);
  return { evidence: first ? first[0] : joined, from: pairs[top].i };
}

/**
 * #3723: Codex's own "you are out of usage or credits" messages. READ FROM CODEX'S PROGRAM TEXT
 * (the installed codex binary, 2026-09-25), not captured from a live pane: nobody here had an
 * exhausted account to capture. The sentences are Codex's own, so they are what its screen prints;
 * how the TUI wraps or prefixes them is unobserved, so each marker is a short unanchored phrase.
 *   "You've hit your usage limit. Visit https://chatgpt.com/codex/settings/usage to purchase more credits"
 *   "You've hit your usage limit. Upgrade to Plus to continue using Codex (https://chatgpt.com/explore/plus)"
 *   "You've hit your usage limit. To get more access now, send a request to your admin"
 *   "You've hit your usage limit for ..." (then "Try again at ...")
 *   "Your workspace is out of credits. Ask your workspace owner to add more."
 *   "You've reached your workspace credit limit"
 */
/* ANCHORED to the start of a row (after only Codex's own lead-in mark), so the sentence has to OPEN
   the row the way Codex prints it. An answer or a tool line that merely mentions the phrase (an agent
   working on this very feature, or a search result) does not count. */
const CODEX_LIMIT_MARKERS = Object.freeze([
  /^\s*(?:[•■]\s*)?You['’]ve hit your usage limit/i,
  /^\s*(?:[•■]\s*)?Your workspace is out of credits/i,
  /^\s*(?:[•■]\s*)?You['’]ve reached your workspace credit limit/i,
]);
/* Only the last rows count, and only while nothing has happened since: Codex redraws its empty
   prompt (and a footer) right under the message, but once a newer turn shows (a message the person
   sent, echoed after `›`, or an answer, drawn after `•`), the limit line is from before it was fixed. */
const CODEX_LIMIT_ROWS = 12;
/* The vendor's message as the person should read it: the LAST limit row plus the rows that continue
   it, stopping at a blank row, the prompt (`›`) or a new answer (`•`), so Codex's prompt and footer
   (model, folder, "context left") are never glued onto it. Read from the raw rows, blanks kept,
   because a blank row is where the message ends. */
function codexLimitMessage(rawRows) {
  let at = -1;
  rawRows.forEach((r, i) => { if (CODEX_LIMIT_MARKERS.some((re) => re.test(r))) at = i; });
  if (at < 0) return null;
  const clean = (r) => r.replace(/^[\s>│├└─*❯›•■●]+/, '').trim();
  let out = clean(rawRows[at]);
  for (let i = at + 1; i < rawRows.length && i <= at + 2; i++) {
    const r = rawRows[i];
    if (!r.trim() || /^\s*[›•■●]/.test(r)) break;
    out += ' ' + r.trim();
  }
  return out.length > 240 ? cutUnits(out, 240) + '…' : out;
}
function codexLimitStillCurrent(rows) {
  let at = -1;
  rows.forEach((r, i) => { if (CODEX_LIMIT_MARKERS.some((re) => re.test(r))) at = i; });
  if (at < 0) return false;
  return !rows.slice(at + 1).some((r) => /^\s*[›•]/.test(r) && !/^\s*›\s*Ask Codex to do anything/.test(r));
}

/**
 * Claude Code's workspace-trust dialog (#1629, point 3). OBSERVED, per this
 * file's rule that a guessed wording is 0 for 1: captured from a live pane on
 * this machine, 2026-09-01, Claude Code 2.1.258, by starting `claude` in a
 * folder it had never seen:
 *
 *    Accessing workspace:
 *    /path/to/the/folder
 *    Quick safety check: Is this a project you created or one you trust? (Like your own code, a well-known open source
 *    project, or work from your team). If not, take a moment to review what's in this folder first.
 *    Claude Code'll be able to read, edit, and execute files here.
 *    Security guide
 *    ❯ No, exit
 *      Yes, I trust this folder
 *    Enter to confirm · Esc to cancel
 *
 * 🛑 THE QUESTION ROW DOES NOT END AT ITS QUESTION MARK. It runs on into a
 * parenthetical, so `blockingProseAtBottom`'s "marker opens the line and the line
 * closes at ?" rule cannot see it -- measured: the shipped classifier read this
 * whole screen as `unknown`. The card's own capture (2026-08-30) was the same
 * dialog abbreviated to its first sentence, which DOES end at `?`; both shapes
 * are in the tests. And the options are NOT numbered, so `optionsIn` cannot
 * offer buttons for it (deliberate: a button types a digit, and nobody has
 * measured what this dialog does with one). What Kosmos can do today is name
 * the state and show the question, which is the half the card asked for: the
 * agent stops reading as idle, and the person sees which answer is highlighted.
 *
 * ⚠️ WHY THIS ONE GETS ITS OWN DETECTOR AND NOT A MARKER ROW: the highlighted
 * answer is `No, exit`, and Enter is the reflex that clears the far more common
 * stuck-composer case. An agent sitting here looks exactly like an agent
 * ignoring you (Splinter, 2026-08-30 17:19, reported unresponsive twice in
 * seven minutes), and the pre-selected answer ends the session. So the
 * question row rides along as evidence, the way `auth_failed` carries its line.
 *
 * 🔑 STRUCTURE, NOT VOCABULARY, separates the dialog from prose about it, and
 * it takes THREE rows, not one: the question row must open a row, one of the
 * two option labels must own a row beneath it within the dialog's height, and
 * NOTHING may follow the dialog. Prose quoting the sentence has something in
 * front of it or nothing beneath it; a mention of the label ("I chose Yes, I
 * trust this folder") is not on a row of its own.
 *
 * 🛑 THE THIRD ROW IS WHAT SEPARATES THE DIALOG FROM A VERBATIM PASTE OF IT.
 * The first two alone are not enough, measured: an agent whose pane shows this
 * dialog inside a tool result (the card that motivates this detector quotes
 * it, so `gh issue view 1629` prints it) satisfies both, because the glyph
 * strip removes the tool-result indentation and the option label then owns a
 * row. That false red would stand over the agent's own fresh `working` report
 * (rule 3), which is the exact harm the `blockingProseAtBottom` docblock names.
 * What a paste cannot do is be the bottom of the screen: a live agent draws
 * its composer footer, a working line or more prose beneath the paste, while
 * the real dialog REPLACES the composer. Observed on the capture above: the
 * confirm row is the last non-blank row of the pane, nothing under it. So the
 * detector also requires the last non-blank row of the tail to be a row of the
 * dialog itself (the confirm row, or an option row on a capture clipped before
 * the confirm row drew). That is the same residual `authFailed` names and
 * trades; here it is closed rather than traded, at the cost of a capture whose
 * dialog is not at the bottom reading `unknown`, which is the honest default.
 * "Closed" means closed on every observed shape: a capture clipped
 * mid-redraw, before the footer repaints under a tool result quoting the
 * dialog, could still put a pasted option row at the bottom. Nobody has seen
 * one; if somebody does, that capture is the next fixture.
 */
const TRUST_PROMPT_QUESTION = /^Quick safety check:/;
const TRUST_PROMPT_OPTIONS = Object.freeze([
  /^No, exit$/,
  /^Yes, I trust this folder$/,
]);
/* The dialog's own last row, observed. Not required (a capture can clip before
   it draws) but when present it is where the dialog, and the screen, end. */
// kosmos#10763: Claude Code 2.1.341 and 2.1.345 write it in lower case ("enter to confirm · esc to cancel").
const TRUST_PROMPT_CONFIRM = /^Enter to confirm/i;
/* How many rows below the question an option row may sit. The observed dialog
   puts the first option five rows down, two of them the question's own wrap.
   That wrap is Claude Code's, drawn at its own layout width with real line
   breaks, so `-J` at the capture (which joins only what the TERMINAL wrapped)
   does not fold it back; a narrower layout wraps more. Twelve is generous and
   still shorter than a tail. Where detection stops, measured: the FIRST
   option row must sit within 12 rows of the question and the screen's last
   row within 13 (the bottom rule allows one row past reach, the second
   option or the confirm row); a layout that wraps the question over about
   nine rows loses the dialog and it reads unknown. Observed layouts wrap it
   over two. */
const TRUST_PROMPT_REACH = 12;

/* Tested on the RAW pane row by `questionIn`, so it carries the same leading
   class the detector strips: the two halves of this feature must agree on
   what a row looks like, or the card says needs_you while the page cannot
   find the question. The class is `authFailed`'s (indentation, tree glyphs,
   a selector glyph, a left frame edge). No box-drawn instance of THIS dialog
   has been observed; the frame tolerance is inherited from that class, not a
   claim about how this dialog is drawn. */
const TRUST_PROMPT_MARKER = /^[\s>│├└─*❯›]*Quick safety check:/;

/**
 * A Claude Code CONSENT / selection dialog (#1919). The one that ships this card is the
 * "Bypass Permissions mode" acceptance a freshly-created agent meets before it starts:
 *
 *   WARNING: Claude Code running in Bypass Permissions mode
 *   ...
 *   ❯ No, exit
 *     Yes, I accept
 *
 *   Enter to confirm · Esc to cancel
 *
 * Like the trust dialog it draws at the TOP of a fresh pane, so `classify` reads it from
 * the same trailing-trimmed tail, and its options are UN-numbered (so `OPTION_LINE`'s
 * `❯ <digit>.` never matched it and the prose check on the untrimmed tail saw only blank
 * padding -> UNKNOWN). This detector keys on the SHARED consent CHROME, not on this one
 * banner, so the NEXT unforeseen confirm dialog reads as needs_you by default rather than
 * unknown; the headings below only LABEL the evidence.
 *
 * 🛑 BOUNDED AWAY FROM THE ORDINARY IDLE COMPOSER, which is also `❯`. The composer's bare
 * `❯` strips to nothing (so it is never the screen's last dialog row), it has no
 * `Enter to confirm` footer, and no `No, exit` option -- so none of the three signals
 * below fire on it. The `⏵⏵ bypass permissions on` MODE FOOTER is likewise not a dialog
 * row and carries no confirm/option pair, so an idle agent in bypass mode stays idle.
 * That negative case is a REQUIRED test, not a hope (see status.test.js #1919).
 */
/* kosmos#10763: "Enter to confirm" is lower case in the newer layout, hence /i.
   kosmos#11698: and the footer Claude Code 2.1.354 draws under its cloud memory question, "enter to select · esc to close".
   Only that exact pair: an "enter to select" footer that ends "esc to cancel" is one of Claude Code's own pickers, which
   their own readers below take. Any other screen drawing this footer over a highlighted row reads as a question too, on
   purpose: needs_you, and nothing typed into it. */
const CONSENT_PROMPT_CONFIRM = /^(?:Enter to confirm|enter to select\s*·\s*esc to close\s*$)/i;
const CONSENT_PROMPT_EXIT = /^No, exit$/;          // the destructive default, shared with trust
const CONSENT_PROMPT_ACCEPT = /^Yes\b/;            // "Yes, I accept" / "Yes, continue" / ...
/* kosmos#9948: the highlighted row of a selection dialog: the selector glyph, a PLAIN space, then the option. Matched on
   the trimmed RAW row (the chrome is still on). The live composer's glyph is followed by a NO-BREAK SPACE (composerText),
   so an idle composer, empty or holding text, is never an option row; a slash menu's glyph is indented and never sits
   over a confirm footer. Shape measured on Claude Code 2.1.337 (2026-12-04): its trust dialog draws "❯ No, exit" this
   way over "Enter to confirm · Esc to cancel". A NUMBERED row (❯ 1. ...) is not one: Claude Code's own pickers draw
   those over a confirm footer too, and drawsOptionMenu below already reads a numbered menu as asking. */
const CONSENT_PROMPT_SELECTED = /^\u276f (?!\d+\.\s)\S/;
/* kosmos#9948: how far above the footer the highlighted row may sit (the auto-compact notice: 2 rows; a few options more). */
const CONSENT_PROMPT_SELECTED_REACH = 8;
/* kosmos#9948: the label for Claude Code's one-time question about its new auto-compact default. Its title row, read
   from the CLI's own strings (2.1.337), not a capture: the rollout that shows it did not reach this Mac's accounts. */
const AUTOCOMPACT_BECAUSE = 'it is asking whether to keep its old setting for when a long conversation is compacted';
/* kosmos#11698: the label for Claude Code's question about moving an account's memories into the account. */
const CLOUD_MEMORY_BECAUSE = 'it is asking whether to move its memories into its Claude account';
/* kosmos#8039: the label for Claude Code's external imports question (in the list below). */
const IMPORTS_BECAUSE = 'it is asking whether its instructions may import files from outside its folder';
/* Headings that LABEL a recognised dialog for evidence + `because`. NOT the detection
   key (the chrome above is); an unlabelled confirm dialog still reads needs_you, generically. */
const CONSENT_PROMPT_HEADINGS = Object.freeze([
  /* #6063: Claude Code's question about instructions that import files from outside the agent's folder. The family
     detector already read it as needs_you; this says WHAT it asks. Two rows must agree, because a label is only
     true for the dialog that is live: the whole heading row, and `accept`, which must be the LAST "Yes ..." row on
     the screen and sit below the heading. So the heading in prose, or an answered copy of this dialog still on
     screen above a different one, labels nothing. No claim about the default: the detector does not read the
     highlight. Kosmos never presses it: the answer is the person's. Screen captured 2026-10-13 on Claude Code
     2.1.296; the same version stores the answer per folder in each account's own config, which is why a move can
     ask again.
     FIRST in the list on purpose (review round 2): the entry below matches its words anywhere on the screen, so
     an old `bypass permissions on` mode footer, or an imported file with those words in its path, used to label
     this dialog as the bypass one. When this entry's two rows agree it is this dialog and nothing else. Its
     limits, all falling back to the generic reason or needing a screen nobody has seen: a heading wrapped by a
     narrow pane; and twelve or more imported files (the heading leaves the 25-row tail).
     kosmos#11061: `reason`, a stable code beside the sentence (as the trust prompt's `trust_prompt`, #9701), so a reader
     such as the promote gate routes on the code, never on the words. With a code to route on, the label must be the
     live dialog's, so `selected` (as the auto-compact entry below): the LIVE highlighted row must be one of this
     question's own two answers. That closes, for the label and the code, the limit this list used to name: an
     answered copy of the question above a live dialog with no "Yes" row of its own kept this label, and would have
     kept the code. `importsDialogIn` below (the page's imports buttons, chat's typing refusal) keys on the answer rows
     and still has that limit, on the safe side (it refuses typing at a dialog); kosmos#11061 review 3 left it. */
  { re: /^Allow external CLAUDE\.md file imports\?$/, accept: /^Yes, allow external imports$/, selected: /^(?:No, disable|Yes, allow) external imports$/, because: IMPORTS_BECAUSE, reason: 'external_imports' },
  /* kosmos#9948: `selected`: the label is this dialog's only while the LIVE highlighted row (the last `❯ ` row above
     the footer) is one of its own answers, so a leftover copy of the heading above any other live dialog labels
     nothing. Before the Bypass entry, whose words can be anywhere on screen. */
  { re: /^Autocompact now defaults to .{1,24} tokens$/, selected: /^(?:Use|Keep) \S/, because: AUTOCOMPACT_BECAUSE },
  /* kosmos#11698: Claude Code 2.1.354's cloud memory question, captured on this Mac 2026-12-21 (an agent restarted onto it).
     `selected` as the auto-compact entry: the label is this dialog's only while the live highlighted row is one of its two
     answers. Kosmos never presses it: the answer is the person's. */
  { re: /^Turn on cloud memory for local sessions\?$/, selected: /^(?:Yes, turn on|Not now)$/, because: CLOUD_MEMORY_BECAUSE },
  /* `family`: only for a dialog let in by its own answer rows (`No, exit` / `Yes, ...`), never by kosmos#9948's generic
     rule alone: its words match anywhere, and a `bypass permissions on` footer or an agent's own sentence above an
     unknown notice would otherwise label it with a default that exits. */
  { family: true, re: /Bypass Permissions/i, because: 'it is asking you to accept Bypass Permissions mode before it can start, and the default answer exits' },
]);
/* No "and the default answer exits" here: that is verified only for the LABELLED
   dialogs (bypass, trust), which default to `No, exit`. An unlabelled confirm dialog the
   family catches may default to something harmless, so the generic reason must not claim
   the default is destructive -- a false claim on the board is the class this file guards. */
const CONSENT_PROMPT_GENERIC_BECAUSE = 'it is waiting for you to answer a prompt';
/* For chat.js's readers of the union (questionIn / optionsIn), tested on the RAW row, so
   it carries the same leading chrome class the detector strips. The exit option is the
   reliable anchor row present in every consent dialog observed. */
const CONSENT_PROMPT_MARKER = /^[\s>│├└─*❯›]*No, exit$/;

/**
 * Every runner's needs-you shapes, for consumers that read a PANE without
 * knowing which runner drew it (chat.js's question finder). The per-runner
 * classifiers keep using their own lists; this union exists so a question
 * on any runner's screen can be found and sliced for display.
 *
 * TRUST_PROMPT_MARKER is here for chat.js's two readers of this union, the
 * question finder (`questionIn`) and the menu parser's newer-question-below-
 * the-run refusal (`optionsIn`): no classifier list holds it, because
 * `classify` reaches the trust dialog through `trustPrompt`, which demands
 * three rows where those readers need one row to anchor on. That asymmetry
 * is safe because both run only once `classify` has said needs_you, and a
 * live prompt is the bottom of the screen, so a pasted copy of the dialog can
 * only sit ABOVE the live question and the finder's last-match rule still
 * lands on the live one (tested in chat.test.js).
 */
const ALL_NEEDS_YOU_MARKERS = Object.freeze([...NEEDS_YOU_MARKERS, ...CODEX_NEEDS_YOU_MARKERS, TRUST_PROMPT_MARKER, CONSENT_PROMPT_MARKER]);

/* #2456: the placeholder `because` for a NEEDS_YOU with no words of its own -
   a scraped question we located on the screen but did not read, or a reported
   needs_you the agent raised without saying why. ONE derivation, exported, for
   the reason `NEEDS_YOU_MARKERS` is exported: the route that decides whether it
   has an actual question to show must compare against the SAME string this
   engine emits, and a second copy in the route would drift the first time this
   wording changes. It is deliberately NOT a real question, so a caller can tell
   "the board is asking, in general" from "the agent told us this". */
const ASKING_GENERIC = 'it is asking you something';
/* #6054: a Claude agent stopped on its permission prompt (claudePermissionPromptKind `wording`). */
const APPROVAL_WAITING = 'it is waiting for your approval';
/* kosmos#9001 (Josh, 11-24 12:44: "I keep getting these"): Claude Code's own safety check on a shell command it cannot
   read the way the shell will ("Dangerous rm operation not ruled out ..."). It asks Yes/No but declines by itself in about
   two minutes ("Claude Code will automatically block this request in 1:59, to avoid holding up an unattended session"),
   and the decline is always the right answer, so it waits for nobody: no push, no "Needs permission", this line instead.
   Measured on Claude Code 2.1.331 (test-support/claude-screens/permission-prompt-self-expiring-2.1.331.txt); a prompt from
   a permission rule, in the same mode, has no such line (permission-prompt-ask-rule-bypass-2.1.331.txt). */
const SELF_EXPIRING_DECLINE = 'Claude Code is declining a shell command it could not read safely, by itself; nothing for you to do';
/* The timed line as Claude Code draws it, whole: its warning mark, its own words and a M:SS countdown. Anchored, so a
   command or a file that merely quotes these words (an agent grepping this very code) is never taken for it. */
const CLAUDE_SELF_EXPIRING = /^\s*⚠\uFE0F?\s*Claude Code will automatically block this request in \d{1,2}:\d{2}\b/;
// The safety reason Claude Code gives above it (2.1.331: "Dangerous rm operation not ruled out — the shell may read this
// command differently than it was parsed"; the report on #9001: "can't rule out a dangerous removal").
const CLAUDE_SAFETY_REASON = /\b(not ruled out|rule out|the shell (may|will) read)\b/i;
const PERMISSION_DASHED_RULE = /^\s*╌{8,}\s*$/;
/** A Claude Code permission prompt on screen that declines by itself (see SELF_EXPIRING_DECLINE). All of it, in the
 *  prompt's own rows: a "Bash command" box, then BELOW the box's closing dashed rule (never inside the box, where the
 *  command is) the safety reason and the timed line. Anything less (another kind of prompt with a timer, a command
 *  quoting the words) is not it, and is treated as a prompt that waits for a person, as before. */
function claudeSelfExpiringPrompt(text) {
  return selfExpiringCommand(text) !== null || selfExpiringCutTail(text) !== null;   // kosmos#9001 1b: a cut box too
}
/** The command in a self-declining safety prompt's box, its lines joined and runs of space folded (so a wrapped or
 *  gutter-drawn command compares as one line); null when the screen is not that prompt (claudeSelfExpiringPrompt). The
 *  report route ties a hook's report to THIS prompt by it, never to whatever else may be on screen. */
function selfExpiringCommand(text) {
  const pp = claudePermissionPrompt(text);
  if (!pp) return null;
  const lines = String(text == null ? '' : text).split('\n');
  let close = -1;
  for (let i = pp.at - 1; i >= 0; i -= 1) if (PERMISSION_DASHED_RULE.test(lines[i])) { close = i; break; }
  if (close < 0) return null;
  let timed = false; let reason = false;
  for (let i = close + 1; i < pp.at; i += 1) {
    if (CLAUDE_SELF_EXPIRING.test(lines[i])) timed = true;
    if (CLAUDE_SAFETY_REASON.test(lines[i])) reason = true;
  }
  if (!timed || !reason) return null;
  let open = -1;
  for (let i = close - 1; i >= 0; i -= 1) if (PERMISSION_DASHED_RULE.test(lines[i])) { open = i; break; }
  for (let i = close - 1; i >= 0; i -= 1) {
    if (/^\s*─{8,}\s*$/.test(lines[i])) {
      if (!/^\s*Bash command\b/.test(lines[i + 1] || '') || open <= i) return null;
      const cmd = lines.slice(open + 1, close).map((l) => l.replace(/^\s*│\s?/, '')).join(' ').replace(/\s+/g, ' ').trim();
      return cmd || null;
    }
    if (/^\s*[⏺⎿✻]/.test(lines[i])) return null;
  }
  return null;
}
/** kosmos#9001 part 1b (Splinter, 22:13): the same self-declining prompt when its box is TALLER than the window. Measured
 *  on Claude Code 2.1.332 at 80x24 (Baron's 21:29 command, a 33-line heredoc): the box's top, with its "Bash command"
 *  header and the command's start, is cut, and Claude Code says so under the options ("↑ 47 more lines"), so
 *  selfExpiringCommand (which needs the header) read null and the phone was pushed. Here: a permission prompt whose rows
 *  carry, below the box's closing dashed rule, the safety reason and Claude Code's own timed line (as there), with every
 *  row above that rule up to the top of the screen a box row (│), and Claude Code's scroll hint below the question.
 *  Returns the visible tail of the command (spacing folded), or null. The report route ties it by length (the hook's
 *  copy hit its 200-byte cap), since the command's start is not on screen. */
function selfExpiringCutTail(text) {
  const pp = claudePermissionPrompt(text);
  if (!pp) return null;
  const lines = String(text == null ? '' : text).split('\n');
  let close = -1;
  for (let i = pp.at - 1; i >= 0; i -= 1) if (PERMISSION_DASHED_RULE.test(lines[i])) { close = i; break; }
  if (close < 1) return null;
  let timed = false; let reason = false;
  for (let i = close + 1; i < pp.at; i += 1) {
    if (CLAUDE_SELF_EXPIRING.test(lines[i])) timed = true;
    if (CLAUDE_SAFETY_REASON.test(lines[i])) reason = true;
  }
  if (!timed || !reason) return null;
  // review round 6: between the rule and the question only the reason, the timer and blank rows (never an agent's
  // output, which would mean the rule belongs to an earlier box and this question to another prompt)
  for (let i = close + 1; i < pp.at; i += 1) if (/^\s*[⏺⎿✻❯]/.test(lines[i])) return null;
  if (!lines.slice(pp.at + 1).some((l) => CLAUDE_SCROLL_HINT.test(l))) return null;
  // Every row above the closing rule, to the top of the screen, is inside the box: the box's top is off screen. A
  // header, another rule, or any row outside the box means it is not a cut box (selfExpiringCommand reads whole ones).
  for (let i = close - 1; i >= 0; i -= 1) if (!/^\s*│/.test(lines[i])) return null;
  const tail = lines.slice(0, close).map((l) => l.replace(/^\s*│\s?/, '')).join(' ').replace(/\s+/g, ' ').trim();
  return tail || null;
}
/* #6091: is this card waiting on its permission prompt? Read from the SCREEN, before the report is reconciled in: the
   PermissionRequest hook (kosmos-report-hook.js) reports the same moment as needs_you by 'auto' with its own words
   ("asking permission to use Bash: ..."), and reconcileReport then carries the report's words as `because`, so the
   screen's APPROVAL_WAITING does not survive to the card. Only while the reconciled state is still needs_you. */
/* kosmos#11183: is this card on Claude Code's own question form (AskUserQuestion: the agent asked the person something,
   on purpose)? Read from the SCREEN, as awaitingApprovalOf: the screen reads it as needs_you "it is asking you something"
   (never a permission prompt, which says APPROVAL_WAITING, nor the safeguards menu, which has its own sentence), and the
   form is up by claudeQuestionMenuUp. The page then calls it a Question, as it does a question the agent reported with
   `kosmos report`; before this, an agent that asked through Claude Code's form read as an Issue, because only a
   self-report carries stateReportedBy 'agent' (#2808 keeps every other scrape red). A separate field, not that one:
   stateReportedBy 'agent' also tells the Recommender the agent reported a decision, which a screen read is not. */
function askingQuestionOf(scraped, status, text) {
  return Boolean(scraped && status) && scraped.state === STATE.NEEDS_YOU && scraped.because === ASKING_GENERIC
    && status.state === STATE.NEEDS_YOU && claudeQuestionMenuUp(text);
}
function awaitingApprovalOf(scraped, status) {
  return Boolean(scraped && status) && scraped.state === STATE.NEEDS_YOU && scraped.because === APPROVAL_WAITING
    && status.state === STATE.NEEDS_YOU;
}

/* #5039: Claude Code's safeguards model-switch menu, which stops a session until the person picks. Observed on Angel's
   pane 2026-10-02 ~11:07 (Claude Code 2.1.287, Opus 5.5):
     ❯ 1. Switch automatically
       2. Stay on Opus 5.5
   The board already read it as needs_you (a drawn menu); this says WHAT it asks, so the person knows it is a model
   choice and not a permission prompt. Keyed on the two option rows, not the sentence above them, which differs
   ("flagged this session" seen live, "flagged this message" in the binary). Only called once a menu is drawn, and
   "1. Switch automatically" must be the LAST "1." row on screen, so it is the live menu: the words in an agent's
   prose, or an old answered menu, above a live permission prompt are not this (review round 1). When it is live it
   carries evidence, so it leads over an agent's own standing question (the agent really is stopped on it). Kosmos
   never presses it: the choice is the person's (#5039). */
/* The live safeguards menu's "1. Switch automatically" row (its index in text.split('\n')) and the model it would
   leave, or null. ONE rule, shared by safeguardsMenu (the board's reason) and chat.questionIn (#5051: where the
   detail page finds the question), so the two cannot disagree about which menu is live. */
function safeguardsMenuAt(text) {
  const rows = String(text == null ? '' : text).split('\n').map((r) => r.replace(/^[\s│❯›>]+/, '').trimEnd());
  const first = rows.findIndex((r) => /^1\. Switch automatically$/.test(r));
  if (first < 0) return null;
  const lastOne = rows.reduce((at, r, i) => (/^1\.\s/.test(r) ? i : at), -1);
  if (lastOne !== first) return null;
  const stay = rows.slice(first + 1, first + 4).map((r) => /^2\. Stay on (\S.{0,40})$/.exec(r)).find(Boolean);
  if (!stay) return null;
  return { at: first, model: stay[1] };
}

/* kosmos#5406 part 2: Claude Code's question menu (its AskUserQuestion tool), when it is the LIVE screen. Measured on
   Claude Code 2.1.29x (Haiku 5.5, 2026-10-09): a "☐ <header>" line, the question, then options "❯ 1. Apple" /
   "  2. Banana", each optionally followed by an indented description line, then "N. Type something." and, under a
   rule line, "N+1. Chat about this", and the footer "Enter to select · ↑/↓ to navigate · Esc to cancel". A bare digit
   key selects at once; pasted text does nothing and a following Enter takes the HIGHLIGHTED option; Escape closes it.
   Returns { at, question, options: [{ n, label }], count } or null. `at` is the header (or question) line; `options`
   are the answers (not "Type something." / "Chat about this"); `count` is every numbered entry. Refused (null), so
   nothing is answered by key on a guess: no footer within the last three non-blank lines, more than one question tab
   (its multi-question form, in this older layout; the newer one's is read step by step, kosmos#10769), a checkbox menu
   (multiSelect), numbering that is not 1..count in order, no highlighted option, a control character in a label, or no
   question line. */
const CLAUDE_QMENU_FOOTER = /Enter to select\s*·.*Esc to cancel\s*$/;
/* kosmos#10763: the layout Claude Code draws since 2.1.341 or a little earlier (captured on 2.1.341 and 2.1.345,
   test-support/claude-screens/*-2.1.345.txt): under a full-width rule a header "Ask · <header>" (a form with several
   questions: "Ask  <header>  <header>  Submit", its ticks after the names), the question (each row behind "│" when it
   wraps), options "  ❯ 1. Red" / "    2. Blue" with descriptions indented seven or more, "    4. Type something else" as
   the only free-answer row, and "↑/↓ to navigate · enter to select · esc to cancel", which a narrow window cuts to
   "enter to select · esc to cancel". With the highlight on the free row the footer says "enter to submit" and a digit
   is typed into that answer, so that screen is never read as answerable. */
/* kosmos#11183: Claude Code 2.1.339 draws this layout with the older capitals ("Enter to select · Esc to cancel", and "Space
   to toggle" / "Enter to confirm" in the tick-several form; captured in test-support/claude-screens/*-2.1.339.txt), so the
   first letter of each key word is read either way. Nothing else in these footers changed between the two. */
const CLAUDE_ASK_FOOTER = /^\s*(?:↑\/↓ to navigate · )?(?:←\/→ to switch · )?[Ee]nter to select · [Ee]sc to cancel\s*$/;
/* kosmos#10769: the same layout's tick-several form (multiSelect), measured on 2.1.345: "Ask · <header>", the question,
   numbered rows "1. [ ] Rye" (a tick is "[✔]"), the free row "N. [ ] Type something else" last, then an unnumbered
   "Submit" row. Its footer says what Enter does where the highlight is: "space to toggle" on a choice, "enter to confirm"
   on Submit, and "enter to confirm · ctrl+g to edit in Vim" on the free row. Measured keys: a digit ticks or unticks its
   row and the highlight stays; Enter on a choice row ALSO toggles it (it never submits there); a digit with the highlight
   on Submit does nothing; Down moves one row and stops at Submit (no wrap); Enter on Submit submits the ticked set at
   once, or, with nothing ticked, opens a review step ("Breads:  Not answered"). A narrow window can cut the footer's
   first hint, as with the other footers. */
/* Inside a form of several questions (one tab per question) the same tick-several tab ends in "Next", not "Submit", and
   its choice rows' footer also says "←/→ to switch" (measured on 2.1.345 by Ice Cream Kitty 12-11, after Mona Lisa found
   no buttons there): Enter on Next opens the next tab (the Submit tab, when it is the last question), a digit on Next does
   nothing, and the free row's and Next's footers are the one-question form's. */
const CLAUDE_ASK_MULTI_FOOTER = /^\s*(?:↑\/↓ to navigate · )?(?:←\/→ to switch · )?([Ss]pace to toggle|[Ee]nter to confirm) · [Ee]sc to cancel\s*$/;
const CLAUDE_ASK_MULTI_FREE_FOOTER = /^\s*(?:↑\/↓ to navigate · )?[Ee]nter to confirm · ctrl\+g to edit in \S.*? · [Ee]sc to cancel\s*$/;   // any editor name, one word or more (review 3)
const CLAUDE_ASK_MULTI_SUBMIT = /^ {2}(❯| ) {4}(Submit|Next)\s*$/;
const CLAUDE_ASK_TICK = /^\[([ ✔])\] (\S.*)$/;
/* kosmos#10769: the same layout's form with several questions, one tab per question and a last "Submit" tab: "Ask  Sign
   colour   Opening day   Submit", a tick after each answered name, and "←/→ to switch" in its footer
   (test-support/claude-screens/question-menu-multiquestion*-2.1.345.txt). A digit answers the open question and opens
   the next; the Submit tab lists the answers over "1. Submit answers" / "2. Cancel". The open tab is drawn in colour
   only, so its name is not read: the form's identity is its header row (which ticks are drawn) with the question. So
   any two tabs with the same words and the same choices, answered or not, read alike (reviews 1 and 5): a press meant
   for one could land on the other (and change an answer already given there) if somebody at the computer switched
   tabs between the page's read and the press. Nothing is final until the Submit tab, which lists every answer under
   its tab's name before "Submit answers" is pressed. */
const CLAUDE_ASK_HEADER_MANY = /^\s*Ask {2,}\S.*\S {2,}Submit\s*$/;
const CLAUDE_ASK_REVIEW_ROW = /^ {2}\S[^:]{0,80}: {1,}\S/;
const CLAUDE_ASK_HEADER_ONE = /^\s*Ask · \S/;
const CLAUDE_ASK_HEADER = /^\s*Ask(?: · | {2,})\S/;
const CLAUDE_ASK_OPTION = /^ {2}(❯| ) (\d{1,2})\. (\S(?:.*\S)?)\s*$/;   // kosmos#10775: the words end at their last non-blank (same capture as \S.*?)
const CLAUDE_ASK_FREE = 'Type something else';
const CLAUDE_FULL_RULE = /^\s*─{8,}\s*$/;
/* kosmos#10763: a screen's rows, with the newer layout's footer on one row (kosmos#10770: and the older question menu's,
   "Enter to select · ... · Esc to" / "cancel", seen on 2.1.337 at widths from 70 down to 26 columns). A narrow window, or an editor with a long name, wraps
   it anywhere ("... · esc to" / "cancel"), measured from 90 to 26 columns: its rows are joined into the first one and the
   others left blank, so every row keeps its number. Only the last rows of the screen, only from a row that starts as one
   of these footers does, and only when the joined row ends as they all do. */
const CLAUDE_FOOTER_START = /^\s*(?:Enter to select\b|↑\/↓ to navigate|←\/→ to switch|(?:[Ee]nter|[Ss]pace) to [a-z]+|[Tt]ab to amend|reported, thanks|(?:ctrl|shift)\+)/;
function claudeRows(text) {
  const lines = String(text == null ? '' : text).split('\n');
  let end = lines.length - 1;
  while (end >= 0 && !lines[end].trim()) end -= 1;
  // The topmost such row: a later one may start as a footer does too ("... ·" / "ctrl+g to edit in Vim · Esc to cancel").
  let first = -1;
  for (let i = end - 1; i >= Math.max(0, end - 5) && lines[i].trim(); i -= 1) if (CLAUDE_FOOTER_START.test(lines[i])) first = i;
  if (first < 0) return lines;
  const joined = lines.slice(first, end + 1).map((l) => l.trim()).join(' ');
  if (!/· [Ee]sc to cancel$/.test(joined)) return lines;
  lines.fill('', first + 1, end + 1);
  lines[first] = '  ' + joined;
  return lines;
}
/* kosmos#10772: a name drawn over more than one row, as one string. Claude Code breaks after a hyphen, or, when a word is
   wider than the window, wherever the row is full (one column short of the `width` of the rules, measured at 44 columns);
   any other break is a space. Approximate: a space that falls just after a hyphen, or at a full row, is drawn the same way
   and is lost ("report- final.txt" reads "report-final.txt"). The whole box is compared before a press, never this. */
function claudeJoinRows(rows, width) {
  const bare = (l) => l.replace(/^\s*│\s?/, '').trim();
  return rows.reduce((whole, l, k) => {
    const prev = k ? rows[k - 1].trimEnd() : '';
    const mid = /\S-$/.test(prev) || (width > 0 && [...prev].length >= width - 1);
    return k ? whole + (mid ? '' : ' ') + bare(l) : bare(l);
  }, '');
}
/* kosmos#10763: how far up this layout's box goes from its footer at row `foot`: to its full-width rule or the transcript
   row above it, at most 60 rows. Words typed into one of its rows can make it taller than any fixed reach. */
function claudeBoxReach(lines, foot) {
  let i = foot - 1;
  while (i > 0 && i > foot - 60 && !CLAUDE_FULL_RULE.test(lines[i]) && !/^\s*[⏺⎿✻]/.test(lines[i])) i -= 1;
  return Math.max(0, i);
}
/* kosmos#10763: the row of that form's header, for a footer at row `foot`: the first non-blank row under the nearest
   full-width rule above it (or at the top of the text: the region chat.questionIn returns starts at the header). -1
   when that row is not a header, such as a form whose top has scrolled out of the capture. A transcript row (a reply, a
   result, the status line) ends the walk: the rule above it belongs to something older (chat.permissionBox does the same). */
function claudeAskHeaderAt(lines, foot, re) {
  let first = -1;
  for (let i = foot - 1; i >= 0; i -= 1) {
    if (CLAUDE_FULL_RULE.test(lines[i])) break;
    if (/^\s*[⏺⎿✻]/.test(lines[i])) return -1;
    if (lines[i].trim()) first = i;
  }
  return first >= 0 && re.test(lines[first]) ? first : -1;
}
/* kosmos#10763: claudeQuestionMenu for that layout, for the footer at row `foot`. Every row from the header to the footer
   must be one this layout draws, else null: one question only, 2 to 9 numbered rows counting 1, 2, 3, exactly one
   highlighted and that one an answer, the free row last and once, no checkbox, nothing cut ("↑ 4 more lines"). A question
   of more than one row is drawn behind "│" (measured with line breaks and a numbered list in it), so a numbered row of the
   question is never mistaken for choice 1; more than one row without it is not this layout. A long label
   is put together by claudeWholeLabel, as with the older layout; two labels that read the same are
   refused, since a person could not tell them apart. The several-question form's header (kosmos#10769) is handed to
   claudeAskManyStep, which reads one step of it by these same rules. */
/* kosmos#10771: a choice too long for its row goes on in the next row, at the same indent its description has, so the
   rows alone do not say which is which. What does: Claude Code wraps at words, so when the next row's first word would have
   fitted on the row above, the row above ended there on purpose. So the label is every row down to the first such end. With
   no such end it cannot be told, and the first row is given with "…", never as if it were whole.
   Not told apart: a whole label that happens to fill its row, above a description with line breaks of its own. The screen is
   then the same as a label of two rows, and the description's first line is read as part of the label.
   How wide a row may be: 3 columns less than the window, whose width is the rule drawn right above the question
   (claudeWindowCols). The page reads the question by itself and the key path reads the whole screen, and the two must give
   the same label or the press is refused, so chat.questionIn hands that width on as `cols`. Without the rule, what the
   question's own rows show: a choice or description row was drawn, so a row that long fits (less 1; less 4 for any other
   row), and at least 32, a 36-column window. All measured on 2.1.337 and 2.1.341 from 36 to 200 columns (some kept as test-support/claude-screens/question-menu-long-choices-*.txt). */
const CLAUDE_WIDE_CHAR = /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6]|\p{Emoji_Presentation}/u;   // not ✔ or ™, which are drawn one column wide
const CLAUDE_NO_SPACES = /^[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff]/;   // kana and Chinese characters
const claudeCells = (t) => [...t].reduce((n, c) => n + (CLAUDE_WIDE_CHAR.test(c) ? 2 : 1), 0);
function claudeWindowCols(lines, at) {
  let i = at - 1;
  while (i >= 0 && !lines[i].trim()) i -= 1;
  return i >= 0 && CLAUDE_FULL_RULE.test(lines[i]) ? lines[i].trim().length : 0;
}
function claudeRowLimit(textRows, otherRows, cols) {
  const longest = (rows) => rows.reduce((n, l) => Math.max(n, claudeCells(l.trimEnd())), 0);
  return cols ? cols - 3 : Math.max(32, longest(textRows) - 1, longest(otherRows) - 4);
}
function claudeWholeLabel(row, label, under, limit) {
  if (!under.length) return label;
  const rows = [row, ...under];
  const cells = rows.map((l) => claudeCells(l.trimEnd()));
  const indent = /^ */.exec(under[0])[0].length;
  const firstWord = (k) => claudeCells(/^\S+/.exec(rows[k].trim())[0]);
  const lastWord = (k) => claudeCells(/\S+$/.exec(rows[k].trimEnd())[0]);
  /* Japanese and Chinese have no spaces, so a whole description is one "word" and would put a "…" on every short choice
     above it: there, a row less than half full has ended. */
  const endsHere = (k) => cells[k] + 1 + firstWord(k + 1) <= limit || (cells[k] * 2 <= limit && CLAUDE_NO_SPACES.test(rows[k + 1].trim()));
  // A break inside a word, not at a space: a full row, and the two pieces are longer than one (a long address, Japanese).
  const glue = (k) => (cells[k - 1] >= limit && indent + lastWord(k - 1) + firstWord(k) > limit ? '' : ' ');
  for (let k = 0; k < rows.length - 1; k += 1) {
    if (endsHere(k)) return rows.slice(1, k + 1).reduce((whole, l, n) => whole + glue(n + 1) + l.trim(), label);
  }
  return label + '…';
}
function claudeAskMenu(lines, foot, given) {
  let at = claudeAskHeaderAt(lines, foot, CLAUDE_ASK_HEADER_ONE);
  if (at < 0) {
    at = claudeAskHeaderAt(lines, foot, CLAUDE_ASK_HEADER_MANY);   // kosmos#10769
    if (at < 0) return null;
    return claudeAskManyStep(lines, at, foot, given);
  }
  const opts = [];
  const asked = [];
  let selected = null;
  for (let i = at + 1; i < foot; i += 1) {
    const l = lines[i];
    if (!l.trim()) continue;
    if (/^\s*[↑↓]\s*\d+\s+more\b/.test(l)) return null;
    const m = CLAUDE_ASK_OPTION.exec(l);
    if (m) {
      // eslint-disable-next-line no-control-regex
      if (/[\u0000-\u001f\u007f]/.test(m[3]) || /^\[[ x✓✔]\]/.test(m[3])) return null;
      opts.push({ n: Number(m[2]), label: m[3], row: l, under: [] });
      if (m[1] === '❯') { if (selected !== null) return null; selected = opts.length; }
    } else if (!opts.length) {
      asked.push(l);
    } else if (!/^ {7,}\S/.test(l)) return null;   // under a choice: its description, or a long label's next row
    else opts[opts.length - 1].under.push(l);
  }
  if (opts.length < 2 || opts.length > 9 || opts.some((o, k) => o.n !== k + 1)) return null;
  const limit = claudeRowLimit(opts.flatMap((o) => [o.row, ...o.under]), [lines[at], ...asked,
    /to navigate/.test(lines[foot]) ? lines[foot] : ''], claudeWindowCols(lines, at) || given || 0);   // that footer is never wrapped: under 53 columns it loses these words instead
  const options = opts.filter((o) => o.label !== CLAUDE_ASK_FREE)
    .map((o) => ({ n: o.n, label: claudeWholeLabel(o.row, o.label, o.under, limit) }));
  if (options.length !== opts.length - 1 || opts[opts.length - 1].label !== CLAUDE_ASK_FREE) return null;
  if (selected === null || selected === opts.length) return null;
  if (new Set(options.map((o) => o.label)).size !== options.length) return null;
  if (asked.length > 1 && !asked.every((l) => /^\s*│/.test(l))) return null;
  const question = asked.map((l) => l.replace(/^\s*│/, '').trim()).filter(Boolean).join(' ');
  return question ? { at, question, options, count: opts.length } : null;
}
/* kosmos#10769: one step of the several-question form, its header at row `at`: a question tab, read by the one-question
   rules, or its Submit tab, whose rows above the choices are the answers ("Sign colour:  Red") and whose only choices
   are "Submit answers" and "Cancel", the first highlighted, one answer row per tab and every tab ticked. `question`
   carries the header row, so the same tab before and after a tick is never one question to the press that checks it
   (two tabs with the same words are: see above). `many` marks it; `answered` counts the ticked tabs. */
function claudeAskManyStep(lines, at, foot, given) {
  const header = lines[at].trim().replace(/\s+/g, ' ');
  const one = lines.slice();
  one[at] = '  Ask · ' + header;   // read the tab by the one-question rules, under a header they accept
  const tab = claudeAskMenu(one, foot, given);   // #10771: the window width, for a long choice
  const ticked = (header.match(/✔/g) || []).length;
  if (tab) return { ...tab, question: tab.question + ' [' + header + ']', many: true, answered: ticked };
  const rows = [];
  const opts = [];
  let selected = null;
  for (let i = at + 1; i < foot; i += 1) {
    const l = lines[i];
    if (!l.trim()) continue;
    const m = CLAUDE_ASK_OPTION.exec(l);
    if (m) {
      opts.push({ n: Number(m[2]), label: m[3] });
      if (m[1] === '❯') { if (selected !== null) return null; selected = opts.length; }
    } else if (!opts.length && CLAUDE_ASK_REVIEW_ROW.test(l)) {
      // eslint-disable-next-line no-control-regex
      if (/[\u0000-\u001f\u007f]/.test(l)) return null;
      rows.push(l.trim().replace(/:\s+/, ': '));
    } else return null;
  }
  if (!rows.length || opts.length !== 2 || opts[0].n !== 1 || opts[0].label !== 'Submit answers'
    || opts[1].n !== 2 || opts[1].label !== 'Cancel' || selected !== 1) return null;
  // Review 1: one answer row per tab, and every tab ticked, so a Submit tab with a question unanswered is not offered.
  const questionTabs = header.replace(/^Ask\s+/, '').replace(/\s+Submit$/, '').split(/\s*✔\s*/).filter(Boolean);
  if (ticked !== rows.length || questionTabs.length !== rows.length) return null;
  /* Review 2: and each answer row names its tab, in order, so a "✔" an agent wrote into a tab's name cannot stand in
     for an answered tab. */
  if (rows.some((r, k) => r.slice(0, r.indexOf(': ')) !== questionTabs[k])) return null;
  /* Review 7: the identity joins the rows with "; ", so an answer that itself holds "; " could make two different sets of
     answers read alike. Such a Submit tab is not offered. */
  if (rows.some((r) => r.slice(r.indexOf(': ') + 2).includes(';'))) return null;
  /* Review 2: "Cancel" throws every answer away, so it is not offered from a page; it stays a choice at the computer.
     `count` is still 2: a press of 2 names no offered option and is refused before any key. */
  return { at, question: 'Submit these answers? ' + rows.join('; ') + ' [' + header + ']', options: [opts[0]], count: 2, many: true, answered: ticked };
}
/* kosmos#10769: the tick-several form (CLAUDE_ASK_MULTI_FOOTER above), its footer at row `foot`; `allowed` names the
   places of the highlight that footer can go with ('choice' for "space to toggle"; 'submit' or 'free' for "enter to
   confirm", since the free row's "ctrl+g to edit" hint is missing when no editor is found; 'free' for the footer with
   that hint). Every row from the header to the footer must be one this form draws, else null: one question only
   ("Ask · ", never a tab of a several-question form, whose keys there are not measured), 2 to 8 numbered rows counting
   1, 2, 3 (the free row among them), each with a box, the free row last and once, then Submit once, and exactly one
   highlight, in a place its footer allows. Nothing cut. Its buttons:
   - with the highlight on a choice: "Tick <label>" or "Untick <label>" for each choice, answered by its digit, and
     "Submit: <ticked labels>" once at least one is ticked (nothing ticked opens a review step instead, so it is not
     offered);
   - with the highlight on Submit, or on the free row (where a digit's effect is not measured; a Submit walk stopped part
     way can leave it there, review 2): only that Submit, so the form is never left without a way to answer it.
   The Submit button's `n` is the number of numbered rows plus one (equal to the returned `count`, which counts Submit
   as a row), a number no row has; it is never typed: `submit` marks it, and
   chat.answerQuestionMenu moves the highlight down to Submit and presses Enter only on a screen that shows it there.
   `question` carries every box, so a press made before somebody ticked or unticked a row is refused; it leaves the
   highlight out, so the Downs that walk to Submit do not change it. `multi` marks the form, `ticked` names its ticks. */
function claudeAskMulti(lines, foot, allowed, walk) {
  let at = claudeAskHeaderAt(lines, foot, CLAUDE_ASK_HEADER_ONE);
  // One question ends in Submit; a tab of several ends in Next (above). Any other pairing is not this form.
  const many = at < 0;
  if (many) at = claudeAskHeaderAt(lines, foot, CLAUDE_ASK_HEADER_MANY);
  if (at < 0) return null;
  const end = many ? 'Next' : 'Submit';
  const opts = [];
  const asked = [];
  let selected = null;
  let submitAt = -1;
  for (let i = at + 1; i < foot; i += 1) {
    const l = lines[i];
    if (!l.trim()) continue;
    if (/^\s*[↑↓]\s*\d+\s+more\b/.test(l)) return null;
    // eslint-disable-next-line no-control-regex
    if (/[\u0000-\u001f\u007f]/.test(l)) return null;
    if (submitAt >= 0) return null;   // nothing is drawn between Submit and the footer
    const sm = CLAUDE_ASK_MULTI_SUBMIT.exec(l);
    if (sm && opts.length) {
      if (sm[2] !== end) return null;
      submitAt = i;
      if (sm[1] === '❯') { if (selected !== null) return null; selected = 'submit'; }
      continue;
    }
    const m = CLAUDE_ASK_OPTION.exec(l);
    if (m) {
      const box = CLAUDE_ASK_TICK.exec(m[3]);
      if (!box) return null;
      opts.push({ n: Number(m[2]), label: box[2], ticked: box[1] === '✔' });
      if (m[1] === '❯') { if (selected !== null) return null; selected = opts.length; }
    } else if (!opts.length) {
      asked.push(l);
    } else if (!/^ {7,}\S/.test(l)) return null;   // under a choice: its description, or a long label's next row
  }
  // At most 8 rows, so Submit's number (the count plus one) is one key wide like every press the route takes.
  if (submitAt < 0 || opts.length < 2 || opts.length > 8 || opts.some((o, k) => o.n !== k + 1)) return null;
  const free = opts[opts.length - 1];
  const choices = opts.slice(0, -1);
  if (free.label !== CLAUDE_ASK_FREE || free.ticked || choices.some((o) => o.label === CLAUDE_ASK_FREE)) return null;
  const where = selected === 'submit' ? 'submit' : selected === opts.length ? 'free' : typeof selected === 'number' ? 'choice' : null;
  // The footer must agree with the highlight; for the walk to Submit (`walk`), the free row's own footer too.
  if (!where || !allowed.includes(where)) return null;
  if (new Set(choices.map((o) => o.label)).size !== choices.length) return null;
  if (asked.length > 1 && !asked.every((l) => /^\s*│/.test(l))) return null;
  const question = asked.map((l) => l.replace(/^\s*│/, '').trim()).filter(Boolean).join(' ');
  if (!question) return null;
  const ticked = choices.filter((o) => o.ticked).map((o) => o.label);
  // The labels are joined with "; " below, so a label holding ";" could make two sets of ticks read alike.
  if (choices.some((o) => o.label.includes(';'))) return null;
  // A tab's identity also carries the tab header ("Ask  Sign colour ✔   Breads ✔   Submit"), so another tab is never it.
  const boxes = choices.map((o) => (o.ticked ? '[✔] ' : '[ ] ') + o.label).join('; ') + (many ? '] [' + lines[at].trim() : '');
  if (walk) return { question: question + ' [' + boxes + ']', where };
  const submit = ticked.length ? [{ n: opts.length + 1, label: end + ': ' + ticked.join('; '), submit: true }] : [];
  const options = where !== 'choice' ? submit : choices.map((o) => ({ n: o.n, label: (o.ticked ? 'Untick ' : 'Tick ') + o.label })).concat(submit);
  if (!options.length) return null;
  return { at, question: question + ' [' + boxes + ']', options, count: opts.length + 1, multi: true, ticked, where };
}
/* kosmos#10769: for chat.answerQuestionMenu's walk down to Submit: where the tick-several form's highlight is ('choice',
   'free' or 'submit', each with a footer it can have: Submit's footer also goes with the free row, see below) and the form's identity (claudeAskMulti's `question`), or null for
   any other screen. The free row is read so the walk can pass it (claudeQuestionMenu offers only Submit there, review 2). Where comes from the
   HIGHLIGHT, never the footer: "enter to confirm" is read as Submit or the free row (the "ctrl+g to edit" hint is not
   drawn when no editor is found, chat.questionIn's #10770 note, and then the free row's footer reads as Submit's), and
   only a highlight on Submit is 'submit'. */
function claudeAskMultiWhere(text) {
  if (safeguardsMenuAt(String(text == null ? '' : text))) return null;
  const lines = claudeRows(text);
  let seen = 0;
  for (let i = lines.length - 1; i >= 0 && seen < 3; i -= 1) {
    if (!lines[i].trim()) continue;
    seen += 1;
    const mf = CLAUDE_ASK_MULTI_FOOTER.exec(lines[i]);
    if (mf) return claudeAskMulti(lines, i, mf[1].toLowerCase() === 'enter to confirm' ? ['submit', 'free'] : ['choice'], true);
    if (CLAUDE_ASK_MULTI_FREE_FOOTER.test(lines[i])) return claudeAskMulti(lines, i, ['free'], true);
  }
  return null;
}
/* kosmos#10763: the same one-question form (a step of several too, kosmos#10769) when the window is too short for it:
   Claude Code leaves choices out ("↓ 4 more") or the top of the form ("↑ 11 more lines"), just above its footer.
   Returns about how many rows are missing (a left-out choice is counted as ASK_CHOICE_ROWS, and then `guess` is true),
   or null for anything else: engine/permgrow.js makes the window taller by it. */
const ASK_CHOICE_ROWS = 6;
function claudeAskCut(text) {
  const lines = claudeRows(text);
  let foot = lines.length - 1;
  while (foot > 0 && !lines[foot].trim()) foot -= 1;
  if (!CLAUDE_ASK_FOOTER.test(lines[foot])) return null;
  const at = claudeAskHeaderAt(lines, foot, CLAUDE_ASK_HEADER);
  // kosmos#10769: one question, or one step of several (it has buttons too); any other header is not this form.
  if (at >= 0 && !CLAUDE_ASK_HEADER_ONE.test(lines[at]) && !CLAUDE_ASK_HEADER_MANY.test(lines[at])) return null;
  let rows = 0;
  let guess = false;
  let choices = 0;
  for (let i = foot - 1; i >= 0 && !CLAUDE_FULL_RULE.test(lines[i]); i -= 1) {
    const hint = foot - i <= 4 && /^\s*([↑↓])\s*(\d{1,4})\s+more(\s+lines?)?\s*$/.exec(lines[i]);
    if (hint) { rows += Number(hint[2]) * (hint[3] ? 1 : ASK_CHOICE_ROWS); if (!hint[3]) guess = true; continue; }
    const m = CLAUDE_ASK_OPTION.exec(lines[i]);
    if (!m) continue;
    /* The tick-several form (kosmos#10769) has buttons only when drawn whole: its footers are not CLAUDE_ASK_FOOTER, so
       a cut one never reaches here and is not grown, and a short window shows it without buttons. */
    if (/^\[[ x✓✔]\]/.test(m[3])) return null;
    choices += 1;
  }
  return rows > 0 && choices > 0 ? { rows, guess } : null;
}
const CLAUDE_QMENU_OPTION = /^\s*(?:([❯›])\s*)?(\d{1,2})\.\s+(\S(?:.*\S)?)\s*$/;   // kosmos#10775: as CLAUDE_ASK_OPTION
/* `given`: the window's width, for a caller that holds only the question's own rows (chat.questionIn's `cols`, #10771). */
function claudeQuestionMenu(text, given) {
  text = withoutUnsentText(text);   // kosmos#11311: this and the two readers below decide which key is pressed
  // Never the safeguards model-switch menu (#5051): it has its own reading and is never answered by a press.
  if (safeguardsMenuAt(String(text == null ? '' : text))) return null;
  const lines = claudeRows(text);
  let foot = -1;
  let seen = 0;
  for (let i = lines.length - 1; i >= 0 && seen < 3; i -= 1) {
    if (!lines[i].trim()) continue;
    seen += 1;
    if (CLAUDE_ASK_FOOTER.test(lines[i])) return claudeAskMenu(lines, i, given);   // kosmos#10763
    { const mf = CLAUDE_ASK_MULTI_FOOTER.exec(lines[i]); if (mf) return claudeAskMulti(lines, i, mf[1].toLowerCase() === 'enter to confirm' ? ['submit', 'free'] : ['choice']); }   // kosmos#10769
    if (CLAUDE_ASK_MULTI_FREE_FOOTER.test(lines[i])) return claudeAskMulti(lines, i, ['free']);   // kosmos#10769 review 2
    if (CLAUDE_QMENU_FOOTER.test(lines[i])) { foot = i; break; }
  }
  if (foot < 0) return null;
  /* kosmos#10770, measured on 2.1.337: with the highlight on the free row a digit is typed into the person's own words
     ("4. 2") and answers nothing. The footer says "ctrl+g to edit in <editor>" only then, empty row or not; it is not
     drawn when no editor is found, so the rows themselves are asked too, below. */
  if (/·\s*\S+ to edit in\b/.test(lines[foot])) return null;
  const opts = [];
  const rules = [];
  let under = [];   // kosmos#10771: the indented rows below the option the walk reaches next
  let firstOpt = -1;
  let selected = 0;
  let chosen = 0;
  for (let i = foot - 1; i >= 0; i -= 1) {
    const l = lines[i];
    if (!l.trim()) continue;
    if (/^\s*[─━-]{3,}\s*$/.test(l)) { rules.push(l); continue; }
    const m = CLAUDE_QMENU_OPTION.exec(l);
    if (m) {
      // eslint-disable-next-line no-control-regex
      if (/[\u0000-\u001f\u007f]/.test(m[3])) return null;
      opts.unshift({ n: Number(m[2]), label: m[3], row: l, under });
      under = [];
      if (m[1]) { selected += 1; chosen = Number(m[2]); }
      firstOpt = i;
      continue;
    }
    if (/^\s{3,}\S/.test(l) && opts.length) { under.unshift(l); continue; }   // an option's indented description line, or its label's next row
    if (/^\s*\[[ x✓✔]\]/.test(l)) return null;         // a checkbox menu (multiSelect)
    break;
  }
  // Review 2: at most 9 entries, so every answer is ONE key (send-keys "10" would type "1", which selects at once).
  if (opts.length < 2 || opts.length > 9 || selected !== 1) return null;
  /* Review 3, measured: the multi-select form draws "❯ 1. [ ] Apple"; a digit there only ticks a box. */
  if (opts.some((o) => /^\[[ x✓✔]\]/.test(o.label))) return null;
  if (opts.some((o, k) => o.n !== k + 1)) return null;
  // kosmos#10770: the highlighted row is the free one: by its label, or, once words are typed over that, by its place.
  const typed = !opts.some((o) => /^Type something\.?$/.test(o.label)) && opts[opts.length - 1].label === 'Chat about this';
  if (/^Type something\.?$/.test(opts[chosen - 1].label) || (typed && chosen === opts.length - 1)) return null;
  /* The question: the run of non-blank lines just above the first option (Claude Code wraps a long question itself,
     so it can be several lines; review round 1), joined; the header ("☐ ...") above it, if any. */
  let q = -1;
  for (let i = firstOpt - 1; i >= Math.max(0, firstOpt - 6); i -= 1) if (lines[i].trim()) { q = i; break; }
  if (q < 0 || CLAUDE_QMENU_OPTION.test(lines[q]) || /^\s*[─━-]{3,}\s*$/.test(lines[q])) return null;   // a rule is no question
  const HEADER = /^\s*[☐☒✔✓]\s/;
  let top = q;
  for (let i = q - 1; i >= Math.max(0, q - 8); i -= 1) {
    if (!lines[i].trim() || HEADER.test(lines[i]) || /^\s*[─━-]{3,}\s*$/.test(lines[i])) break;
    top = i;
  }
  let at = top;
  for (let i = top - 1; i >= Math.max(0, top - 4); i -= 1) {
    if (!lines[i].trim()) continue;
    /* Review 3, measured: the multi-question and multi-select forms draw "←  ☐ Fruit  ☐ Colour  ✔ Submit  →" (arrows
       first). Any header line with two marks or Submit is refused, however it starts: Escape would drop every question. */
    if ((lines[i].match(/[☐☒✔✓]/g) || []).length > 1 || /\bSubmit\b/.test(lines[i])) return null;
    if (HEADER.test(lines[i])) at = i;
    break;
  }
  const FREE = /^(Type something\.?|Chat about this)$/;
  const cols = claudeWindowCols(lines, at) || given || 0;
  const limit = claudeRowLimit(opts.flatMap((o) => [o.row, ...o.under]), rules.concat(lines.slice(top, q + 1)), cols);   // not the footer: claudeRows may have joined two rows of it
  const options = opts.filter((o) => !FREE.test(o.label)).map((o) => ({ n: o.n, label: claudeWholeLabel(o.row, o.label, o.under, limit) }));
  /* Review round 1: the footer alone is not this menu. Its own free-answer entry ("Type something." / "Chat about
     this") is what tells it from a permission prompt drawn with the same footer, where Escape would refuse. */
  if (options.length < 1 || options.length === opts.length) return null;
  const question = lines.slice(top, q + 1).map((l) => l.trim()).join(' ');
  return { at, question, options, count: opts.length };
}

/* #5743: is ANY form of Claude Code's question menu on screen (single-select, multi-select, multi-question)? Wider than
   claudeQuestionMenu, which answers by key the single-select form, a step of several, and the tick-several form drawn
   whole (kosmos#10769): this one
   decides whether a message may be typed at all, and every form takes a pasted line's Enter as a choice. The menu's
   footer within the last three non-blank lines, and its own free-answer entry ("Type something" / "Chat about this")
   among the rows above it, which is what tells it from a permission prompt drawn with the same footer. */
const CLAUDE_QMENU_FREE_ROW = /^\s*(?:[❯›]\s*)?\d{1,2}\.\s+(?:\[[ x✓✔]\]\s+)?(?:Type something(?:\.| else)?|Chat about this)\s*$/;
/* kosmos#10763: any footer of the newer layout (its key hints end in this: lower case from 2.1.341, capitals on 2.1.339,
   kosmos#11183), and its review step's row. The older layout's footers end in it too, so `lower` below is also true on
   an older screen. Three of its checks need a row only the newer layout draws (Submit answers, enter to submit, Ask). The
   free-row check ("Type something.") needs no `lower`, so an older screen with a free row above one of those footers now
   counts as a form that is up: delivery holds, and no button is offered, the safe direction. */
const CLAUDE_LOWER_FOOTER = /(?:^|·)\s*[Ee]sc to cancel\s*$/;   // kosmos#11183: 2.1.339 writes "Esc"
const CLAUDE_ASK_SUBMIT_ROW = /^\s*(?:❯\s*)?\d{1,2}\.\s+Submit answers\s*$/;
function claudeQuestionMenuUp(text) {
  const t = withoutUnsentText(String(text == null ? '' : text));   // kosmos#11311
  if (safeguardsMenuAt(t)) return false;
  const lines = claudeRows(t);
  let seen = 0;
  for (let i = lines.length - 1; i >= 0 && seen < 3; i -= 1) {
    if (!lines[i].trim()) continue;
    seen += 1;
    const lower = CLAUDE_LOWER_FOOTER.test(lines[i]);
    if (!lower && !CLAUDE_QMENU_FOOTER.test(lines[i])) continue;
    /* The free-answer entry is the menu's last numbered row, just above the footer (two rows in every capture): look
       only that close, so an old menu in scrollback above a live permission prompt is not taken for this one. */
    for (let j = i - 1; j >= Math.max(0, i - 6); j -= 1) if (CLAUDE_QMENU_FREE_ROW.test(lines[j]) || (lower && CLAUDE_ASK_SUBMIT_ROW.test(lines[j]))) return true;
    // kosmos#10763: "enter to submit" is drawn while words are typed into the free row, however tall they are.
    if (lower && /\b[Ee]nter to submit\b/.test(lines[i])) return true;
    /* kosmos#10763: the free row shows the person's own words once they type in it, so the form's header says it too. */
    if (lower && claudeAskHeaderAt(lines, i, CLAUDE_ASK_HEADER) >= 0) return true;
    break;   // #5749 review 3: a footer with no free-answer row is not this menu; the review check still gets its look
  }
  return claudeQuestionReviewUp(lines);
}

/* #5749: the multi-select and multi-question forms' review tab ("Review your answers", "Ready to submit your answers?",
   then "1. Submit answers" / "2. Cancel"), measured on 2.1.296. It draws NO footer, so the rule above never sees it,
   and Enter there submits answers nobody chose. Bottom-anchored like the footer rule: the question and its Submit row
   among the last four non-blank lines, so an old review tab in scrollback is not taken for a live one. Captured for a
   single question; the multi-question form's review tab is reasoned to draw the same three lines (the same component,
   one answer row per question), not captured. */
const CLAUDE_QMENU_REVIEW_Q = /^\s*Ready to submit your answers\?\s*$/;
const CLAUDE_QMENU_REVIEW_SUBMIT = /^\s*(?:[❯›]\s*)?\d{1,2}\.\s+Submit answers\s*$/;
const CLAUDE_QMENU_REVIEW_TITLE = /^\s*Review your answers\s*$/;
function claudeQuestionReviewUp(lines) {
  const last = [];
  for (let i = lines.length - 1; i >= 0 && last.length < 4; i -= 1) if (lines[i].trim()) last.push(lines[i]);
  if (!(last.some((l) => CLAUDE_QMENU_REVIEW_Q.test(l)) && last.some((l) => CLAUDE_QMENU_REVIEW_SUBMIT.test(l)))) return false;
  /* Review 1: and the form's own title above them, so the two lines in agent prose are not enough (prose that ends
     with all three lines would still match; a live answer always has the composer below it, which this anchor refuses).
     Review 2: searched upward from the bottom, blank rows skipped (tmux pads a capture to the pane height), and only
     within the form: the search stops at its tab header ("←  ... →") or a rule line, so a long list of answers cannot
     push it out. Review 3: and at most 200 rows up, so a long scrollback is never walked whole. */
  for (let i = lines.length - 1; i >= Math.max(0, lines.length - 200); i -= 1) {
    const l = lines[i];
    if (CLAUDE_QMENU_REVIEW_TITLE.test(l)) return true;
    if (/^\s*←/.test(l) || /^\s*─{8,}\s*$/.test(l)) return false;
  }
  return false;
}

/* #5754: is Claude Code's PERMISSION prompt on screen (it asks "Do you want to proceed?", "Do you want to create x?"
   and the like, its first option usually Yes)? Measured on 2.1.296: a pasted line is ignored there and the Enter after it takes the highlighted
   option, usually Yes, so a typed message approves a command or an edit nobody chose. Its footer ends "Esc to cancel"
   ("Esc to cancel · Tab to amend" on 2.1.296; older builds drew the select footer). Two things together, at the
   bottom: that footer within the last three non-blank lines, and a "Do you want to ..." or "Would you like to ..."
   question within 14 rows above it ("Would you like to proceed?" is the plan-approval prompt's wording, not yet
   captured), or, for any other wording, a highlighted numbered option within 10 rows above it. Not when the question menu's own free-answer row is there: a menu question may begin "Do you want to"
   too, and it has its own detector and sentence. The folder-trust dialog ("Quick safety check") has its own floor. */
/* The whole footer line (review 17): "Esc to cancel" first (2.1.296: "Esc to cancel · Tab to amend"), or the older
   select footer ending in it, so agent prose that merely ends in those words is not a footer. */
const CLAUDE_PERMISSION_FOOTER_OLD = /^\s*(?:Enter to select\s*·.*·\s*)?Esc to cancel(?:\s*·.*)?\s*$/;
/* kosmos#10763: the newer layout (2.1.341, 2.1.345) ends every footer in "esc to cancel", with whatever hints apply before
   it: "tab to amend · ctrl+x r to report unwanted prompt ·" on a command or a file, without "tab to amend" while another
   option is highlighted or its words are being amended, "ctrl+g to edit in <editor> · <plan file> ·" on a plan approval.
   Any such row counts, except a transcript row (a reply, the limit line) and the two footers below. */
/* kosmos#11183: 2.1.339 draws this layout with capitals ("Tab to amend · ctrl+x r to report unwanted prompt · Esc to cancel",
   test-support/claude-screens/permission-prompt-create-2.1.339.txt), so the first letter is read either way here and below.
   The older layout's own footers ("Esc to cancel" alone, or "Enter to select · ↑/↓ to navigate · Esc to cancel") are
   still not this one: the rules this one gates (the "No, and ..." text field, the box's reach) are the newer layout's. */
const CLAUDE_PERMISSION_FOOTER_NEW = /^\s*(?![⏺●∷✻⎿❯\s])(?!Esc to cancel\s*$)(?!Enter to select\s*·)(?:.*·\s*)?[Ee]sc to cancel\s*$/;
/* A web fetch's permission prompt ends "enter to confirm · esc to cancel", as Claude Code's startup dialogs do, so under
   that footer only its own question ("Do you want to allow Claude to fetch this content?") is a permission prompt. Any
   other numbered choice there (a startup dialog may ask "Do you want to use ...?") is held, with no buttons. */
const CLAUDE_CONFIRM_FOOTER = /^\s*[Ee]nter to confirm · [Ee]sc to cancel\s*$/;
const CLAUDE_ALLOW_QUESTION = /^\s*Do you want to allow Claude to\b/;
const CLAUDE_PERMISSION_FOOTER = { test: (l) => CLAUDE_PERMISSION_FOOTER_OLD.test(l) || (CLAUDE_PERMISSION_FOOTER_NEW.test(l) && !CLAUDE_PICKER_FOOTER.test(l)) };
/* kosmos#10763: the footer of the newer layout's other menus (the model picker: "↑/↓ to navigate · s to use this session
   only · enter to save · esc to cancel"). Over a highlighted row it is the 'shape' kind only, never a permission prompt. */
/* kosmos#11183: "Esc" may be a capital (2.1.339), but a footer that STARTS "Enter to select" is the older layout's own
   ("Enter to select · ↑/↓ to navigate · Esc to cancel", on its permission prompts too), so only a lower-case "enter to
   select" starts one; the older layout never starts a footer "Enter to save" or "Enter to submit". A footer that starts
   "↑/↓ to navigate" and ends in a capital "Esc to cancel" is read as a picker too (2.1.339's own footers start that way):
   a picker is the 'shape' kind, which offers no button, so an older screen with that footer gains none. */
const CLAUDE_PICKER_FOOTER = /^\s*(?:↑\/↓ to navigate|enter to select|[Ee]nter to (?:save|submit))\s*·(?:.*·)?\s*[Ee]sc to cancel\s*$/;
const CLAUDE_PERMISSION_QUESTION = /^\s*(?:Do you want to|Would you like to)\b/;
/* kosmos#8952: Claude Code draws "↑ 37 more lines" when a prompt is taller than the window (a long command), and it can
   sit between the options and the footer. It is not part of any option: skipped when the options are read. */
const CLAUDE_SCROLL_HINT = /^\s*[↑↓]\s*\d+\s+more\s+lines?\s*$/;
/* 'wording' (a "Do you want to" / "Would you like to" question: a permission request), 'shape' (only a highlighted
   numbered option over the footer: may be a permission request in other wording, or one of Claude Code's own pickers),
   or null. */
function claudePermissionPromptKind(text) {
  const lines = claudeRows(text);
  let seen = 0;
  for (let i = lines.length - 1; i >= 0 && seen < 3; i -= 1) {
    if (!lines[i].trim()) continue;
    seen += 1;
    if (CLAUDE_PICKER_FOOTER.test(lines[i])) {
      if (claudeQuestionMenuUp(text)) return null;
      for (let j = i - 1; j >= claudeBoxReach(lines, i); j -= 1) if (/^\s*❯ +\S/.test(lines[j])) return 'shape';
      return null;
    }
    if (!CLAUDE_PERMISSION_FOOTER.test(lines[i])) continue;
    if (claudeQuestionMenuUp(text)) return null;   // kosmos#10763: its header, when its free row holds typed words
    if (CLAUDE_CONFIRM_FOOTER.test(lines[i])) {
      const above = lines.slice(claudeBoxReach(lines, i), i);
      if (!above.some((l) => /^\s*❯\s*\d{1,2}\.\s+\S/.test(l))) return null;
      if (above.some((l) => CLAUDE_ALLOW_QUESTION.test(l))) return 'wording';
      /* kosmos#11183: "Enter to confirm · Esc to cancel" with capitals is also 2.1.287's footer under its usage-limit menu
         ("Switch to usage credits") and its startup dialogs, which were never read as a menu to answer; under it only the
         web fetch question is read (2.1.339 writes the capitals; an older fetch prompt under them is read too, as the
         permission prompt it is), and any other menu stays unread as before. */
      return /^\s*enter/.test(lines[i]) ? 'shape' : null;
    }
    for (let j = i - 1; j >= Math.max(0, i - 6); j -= 1) if (CLAUDE_QMENU_FREE_ROW.test(lines[j])) return null;   // the question menu
    const reach = CLAUDE_PERMISSION_FOOTER_NEW.test(lines[i]) ? claudeBoxReach(lines, i) : null;   // kosmos#10763
    for (let j = i - 1; j >= (reach === null ? Math.max(0, i - 14) : reach); j -= 1) if (CLAUDE_PERMISSION_QUESTION.test(lines[j])) return 'wording';
    /* Review 11: or any other wording, by its shape: a highlighted numbered option just above that footer. */
    for (let j = i - 1; j >= (reach === null ? Math.max(0, i - 10) : reach); j -= 1) if (/^\s*❯\s*\d{1,2}\.\s+\S/.test(lines[j])) return 'shape';
    return null;
  }
  return null;
}

/* kosmos#10034: Claude Code's own safety check on a sensitive path (a write under .git or .claude, a shell profile) asks
   EVERY time, whatever rule was saved: measured on 2.1.337 (three `mkdir -p .git/zz-*` in a row, each asked, after
   "Yes, and always allow access to <folder>/.git from this project" was chosen, on the board and on the agent's own
   screen alike, and no settings file written). Its reason is one of two sentences in Claude Code's own code (2.1.337):
   "Claude requested permissions to edit <path> which is a sensitive file." and "Path '<path>' resolves near a sensitive
   file under quote-stripping ...". Read from the whole box (command and description included), never the transcript
   above it: the lines between its top rule (or the agent's last transcript line) and the question, each line's "│"
   frame taken off, joined, so a sentence wrapped across two lines still matches. A false match only leaves an
   always-allow button off a prompt; it never offers one. */
const CLAUDE_SENSITIVE_REASON = /\bwhich is a sensitive file\b|\bresolves near a sensitive file\b/i;
/* The one saved rule measured as ignored on this prompt: "Yes, and always allow access to <folder>". Every other option
   ("don't ask again for <command>", "switch to auto mode", "accept edits") is left as it is: not measured here. */
const CLAUDE_SAVED_RULE_OPTION = /^Yes, and always allow\b/;
function claudeSensitiveFileBox(lines, q) {
  const box = [];
  for (let i = q - 1; i >= 0 && i >= q - 40; i -= 1) {
    if (/^\s*─{8,}\s*$/.test(lines[i]) || /^\s*[⏺⎿✻]/.test(lines[i])) break;   // the box's top, as chat.permissionBox
    box.unshift(trimEndFrame(lines[i].replace(/^\s*│\s?/, '')).trim());   // the box's "│" frame off
  }
  return CLAUDE_SENSITIVE_REASON.test(box.filter(Boolean).join(' ').replace(/\s+/g, ' '));
}
/* #6054: Claude Code's permission prompt, read into the same shape as claudeQuestionMenu, so the agent page can offer
   its options as buttons and answer it by key. Measured on 2.1.296 (2026-10-13, a Write that needed approval):
   "Do you want to create notes-a.txt?", then "❯ 1. Yes" / "  2. Yes, and switch to accept edits (...)" / "  3. No",
   over "Esc to cancel · Tab to amend". A bare digit answers at once: 1 approved the write, 3 rejected it ("User
   rejected write to ...") and the agent went back to its prompt. Only the `wording` kind (claudePermissionPromptKind):
   a highlighted option in other wording may be one of Claude Code's own pickers, which is not pressed on a guess.
   Returns { at, question, options: [{ n, label, lasting?, asksAgain? }], count, permission: true } or null (asksAgain:
   kosmos#10034, a saved rule Claude Code's safety check ignores). Refused (null): no footer within
   the last three non-blank lines, numbering that is not 1..count in order, not exactly one highlighted option, fewer than
   2 or more than 9 options (every answer is ONE key), or a control character in a label. A label wrapped onto
   indented next lines is joined into one whole option (the page shows and the key path checks the whole label). */
function claudePermissionPrompt(text) {
  text = withoutUnsentText(text);   // kosmos#11311
  if (safeguardsMenuAt(String(text == null ? '' : text))) return null;   // never the safeguards menu (#5051), as claudeQuestionMenu
  if (claudePermissionPromptKind(text) !== 'wording') return null;
  const lines = claudeRows(text);
  let foot = -1;
  let seen = 0;
  for (let i = lines.length - 1; i >= 0 && seen < 3; i -= 1) {
    if (!lines[i].trim()) continue;
    seen += 1;
    if (CLAUDE_PERMISSION_FOOTER.test(lines[i])) { foot = i; break; }
  }
  if (foot < 0) return null;
  const opts = [];
  let selected = 0;
  let chosen = '';
  let q = -1;
  /* Walked upward, so a wrapped label's next lines (indented, not an option) are met BEFORE their own option: they
     wait in `wrap` and join that option's label, so the label is the whole option as drawn (review 1: a long Bash
     command wraps option 2, and a first line alone would be a different label from the one the page shows). */
  let wrap = [];
  /* kosmos#10763: a long file name wraps the question itself ("Do you want to create" / " quarterly-...-2028.txt?"). Its
     next rows are met above option 1: at most five, drawn as the question is (one space in), the last one ending in "?". */
  const asked = [];
  for (let i = foot - 1; i >= Math.max(0, foot - 30); i -= 1) {
    const l = lines[i];
    if (!l.trim() || CLAUDE_SCROLL_HINT.test(l)) continue;
    const m = CLAUDE_QMENU_OPTION.exec(l);
    if (m) {
      const label = [m[3], ...wrap.map((w) => w.trim())].join(' ');
      wrap = [];
      // eslint-disable-next-line no-control-regex
      if (/[\u0000-\u001f\u007f]/.test(label)) return null;
      opts.unshift({ n: Number(m[2]), label });
      if (m[1]) { selected += 1; chosen = label; }
      continue;
    }
    if (CLAUDE_PERMISSION_QUESTION.test(l)) { q = i; break; }
    if (opts.length && opts[0].n === 1 && !wrap.length && asked.length < 5 && /^ [^\s⏺●∷✻⎿❯│─╌]/.test(l) && (asked.length || /\?\s*$/.test(l))) { asked.unshift(l.trim()); continue; }
    if (/^\s{3,}\S/.test(l)) { wrap.unshift(l); continue; }   // a wrapped option label's next line
    return null;   // anything else between the options and the question: not the prompt as measured
  }
  if (wrap.length) return null;   // indented text directly under the question, above the first option
  if (q < 0 || opts.length < 2 || opts.length > 9 || selected !== 1) return null;
  // Those rows are the question's own only straight under it, and only when its first row does not end it already.
  if (asked.length && (/\?\s*$/.test(lines[q]) || asked.some((l, k) => lines[q + 1 + k].trim() !== l))) return null;
  // A file may be named "Do you want to ...": with another question start above it, under the same rule, this row is the name
  // and not the question. The file's own text is above that rule and is not looked at; nor is anything when no rule is
  // found before the transcript, since those rows may not be this prompt's.
  let rule = q - 1;
  while (rule >= 0 && !/^\s*[╌─]{8,}\s*$/.test(lines[rule]) && !/^\s*[⏺⎿✻]/.test(lines[rule])) rule -= 1;
  if (rule >= 0 && /^\s*[⏺⎿✻]/.test(lines[rule])) rule = -1;
  // "Do you want to proceed?" names nothing, so words above it (a hook's reason, a tool's argument) are not the question.
  if (rule >= 0 && !/^\s*Do you want to proceed\?\s*$/.test(lines[q]) && lines.slice(rule + 1, q).some((l) => CLAUDE_PERMISSION_QUESTION.test(l))) return null;
  if (opts.some((o, k) => o.n !== k + 1)) return null;
  /* kosmos#10763, measured on 2.1.345: after Tab the highlighted option is a text field ("Yes, and tell Claude what to do
     next", "No, and tell Claude what to do differently", then the words), and a digit is typed into it. Only a web fetch's
     prompt has that No as a plain option. A "Yes, ..." first option is refused below in any layout. */
  if (CLAUDE_PERMISSION_FOOTER_NEW.test(lines[foot]) && !CLAUDE_CONFIRM_FOOTER.test(lines[foot])
    && opts.some((o) => /^No\b/.test(o.label) && o.label !== 'No')) return null;
  /* kosmos#11183: 2.1.339 writes "Esc to cancel" with a capital, and in a narrow window the footer can be only that, which
     is also the older layout's footer. The newer layout's "No, and tell Claude what to do differently" is a text field,
     and words typed into it replace that label ("No, use bye"), highlighted or not, so the label alone cannot say it is
     the field. Under that footer any "No, ..." option is refused unless it ends "(esc)", as the older layout's plain
     option does. Refusing offers no buttons (the prompt is still read as one), the safe side: a button on the field
     would type its digit into it. */
  if (/^\s*Esc to cancel\s*$/.test(lines[foot]) && opts.some((o) => /^No,/.test(o.label) && !/\(esc\)\s*$/.test(o.label))) return null;
  /* Measured on 2.1.345 too: "Yes, and don't ask again for: curl *" is a text field while it is highlighted, so a digit
     there is added to the rule ("curl *4") and answers nothing. Someone moved to it at the terminal; they can finish there.
     Refused in the older layouts as well, where it was not measured: no button is the safe answer. */
  if (/^Yes, and don.t ask again\b/.test(chosen)) return null;
  /* #6172 (a person, via Josh 10-14): every option the prompt lists is answerable, so "Yes, and don't ask again for ..."
     can be chosen from the page. The ones other than "Yes" and the "No" one save a lasting choice in the agent's settings
     or session (an allow rule, auto mode, accept edits), so they are marked `lasting`: the page asks once more before it
     sends one, and the POST refuses one sent without that confirmation (#6054 review 5's mis-tap guard, kept). */
  if (opts[0].label !== 'Yes' || opts.filter((o) => /^No\b/.test(o.label)).length !== 1) return null;
  const sensitive = claudeSensitiveFileBox(lines, q);
  const options = opts.map((o) => (o.label === 'Yes' || /^No\b/.test(o.label) ? o
    : { ...o, lasting: true, ...(sensitive && CLAUDE_SAVED_RULE_OPTION.test(o.label) ? { asksAgain: true } : {}) }));
  return { at: q, question: claudeJoinRows(lines.slice(q, q + 1 + asked.length), rule >= 0 ? lines[rule].trim().length : 0), options, count: opts.length, permission: true,
    ...(asked.length ? { more: asked.length } : {}) };   // how many rows below `at` the question goes on for
}
/* #6054: a menu the agent page may answer by key: the question menu, or a permission prompt. Only for answering by a
   pressed number. Closing with Escape stays the question menu's alone: on a permission prompt Escape means No. */
function claudeAnswerableMenu(text) {
  return claudeQuestionMenu(text) || claudePermissionPrompt(text);
}

/* #5743 review 10: the safeguards model-switch menu (#5051) LIVE at the bottom of the screen. claudeQuestionMenuUp leaves
   it out on purpose (it is never answered by a press); this lets the delivery floor still refuse to type into it, whose
   Enter would switch models for a choice nobody made. Its footer within the last three non-blank lines, so a menu left
   in scrollback is not this. */
function claudeSafeguardsMenuUp(text) {
  const t = String(text == null ? '' : text);
  if (!safeguardsMenuAt(t)) return false;
  const lines = claudeRows(t);
  let seen = 0;
  for (let i = lines.length - 1; i >= 0 && seen < 3; i -= 1) {
    if (!lines[i].trim()) continue;
    seen += 1;
    if (CLAUDE_QMENU_FOOTER.test(lines[i]) || CLAUDE_PICKER_FOOTER.test(lines[i])) return true;   // kosmos#10763: either layout
  }
  return false;
}

function safeguardsMenu(tail) {
  const live = safeguardsMenuAt(tail);
  if (!live) return null;
  const model = live.model;
  return {
    because: `${model}'s safeguards stopped it, and it is asking whether to switch models automatically or stay on ${model}`,
    evidence: `1. Switch automatically / 2. Stay on ${model}`,
  };
}

/**
 * 🛑 THE FIRST FOUR WERE GUESSES AT WORDING AND CLAUDE CODE SAYS SOMETHING ELSE.
 *
 * Josh, 2026-08-21, from the raw window of an agent that could not answer him:
 *
 *   You've reached your Fable 5 limit. Run /usage-credits to continue or
 *   switch models with /model.
 *
 * None of `rate limit`, `usage limit`, `429` or `try again later` appears in
 * that sentence — it says usage-CREDITS, not usage limit — so the agent
 * classified as IDLE. Her card read Idle while she was blocked and could not
 * work, which is the board reporting health it has not verified, the one thing
 * `classify` exists to prevent.
 *
 * ⚠️ THE LAST TWO ARE OBSERVED AND THE FIRST FOUR ARE NOT. Nobody has produced
 * a pane containing "rate limit" or "429"; they are plausible strings somebody
 * wrote down. These two came off a screenshot of the real thing. Add to the
 * observed half by observing — the guesses are 0 for 1 against reality.
 *
 * 📌 Broad on the model name (`reached your … limit`) because the vendor puts
 * the model in the middle of it, and narrow on `/usage-credits`, a literal
 * command string that cannot appear by accident. Neither widens the false
 * positives: a pane merely DISCUSSING rate limits already matched `/rate limit/`
 * before this change, which is why 0.2.20 made the card say what it SAW
 * ("its screen mentions a usage limit") rather than what it concluded.
 *
 * 🛑 `/usage limit/i` REMOVED 2026-08-25. Josh's screenshot of a fresh Mac
 * Mini's very first agent (Casey), healthy account, zero real usage:
 *
 *   Fable 5 is now a standard part of your Max plan
 *   You can use up to 50% of your weekly usage limit on Fable 5. If you hit
 *   your limit, you can continue on Fable 5 with usage credits...
 *
 * This is Claude Code's own benign startup promo banner, not a block. It
 * contains the words "usage limit" describing a FEATURE, so the bare phrase
 * marker fired on a healthy, idle agent and stuck her card on "Paused" —
 * the same class of failure as the 2026-08-21 incident above, mirrored: that
 * one was a real block the markers were too NARROW to see, this one is a
 * non-block the markers were too BROAD to rule out. Safe to drop: the banner
 * matches neither `/reached your .{0,40}limit/i` (no "reached your" phrasing)
 * nor `/\/usage-credits\b/` (says "usage credits", not the "/usage-credits"
 * command), and every genuine block this array exists to catch keeps at
 * least one of the other five markers.
 *
 * 🛑 THE THREE REMAINING GUESSES REMOVED 2026-08-27 (#1180). The paragraph above
 * says the guesses are "0 for 1 against reality" and then keeps them. They were
 * not merely useless: they were the live cause of a FALSE CALM, which is the
 * failure this board keeps paying for.
 *
 * Measured through the real `classify()`, all five rows returning `rate_limited`:
 *
 *   'I hit the rate limit earlier but it cleared. Continuing with the sweep.'
 *   'That endpoint was flaky, so I will try again later in the run.'
 *   'The log shows 429 responses from the API during the burst.'
 *   'I hit the rate limit earlier.'  +  'Do you want to proceed?'
 *
 * ⚠️ THE LAST ROW IS THE EXPENSIVE ONE, AND IT IS NOT A WRONG BADGE. This array
 * is tested BEFORE the needs-you branch, deliberately, so an agent genuinely
 * ASKING A QUESTION with the words "rate limit" anywhere in its last 25 lines
 * was reported rate-limited and ITS QUESTION NEVER SURFACED. The agent waits,
 * and the board shows a plausible, wrong, calm-looking reason for the silence.
 *
 * 📌 PROVENANCE, FROM THE LOG RATHER THAN FROM MEMORY. `git log -S` puts
 * `/rate limit/i`, `/\b429\b/` AND `/try again (later|at)/i` all in `78b6720c`
 * ("Phase 1: read-only status engine", 2026-08-06) -- the scaffolding commit,
 * three weeks before anyone watched a real limit screen. The comment above says
 * so itself ("the first FOUR were guesses"), and deddd811's own test says none
 * of the four appeared in the real sentence. Only the two dated `observed
 * 2026-08-21` came off a screenshot, and both are kept.
 *
 * ⚠️ CARD #1180's provenance table is WRONG on one row: it lists
 * `try again (later|at)` as observed and first added in deddd811. It is not and
 * it was not. Corrected here because the table was about to license keeping it.
 *
 * 🔑 AND THE TWO OBSERVED MARKERS ARE DELIBERATELY NOT NARROWED, though each
 * still matches one piece of prose ("try again later" is gone with the guesses,
 * but 'We reached your context limit discussion...' still trips
 * `reached your .{0,40}limit`). Four narrowings were tested against the real
 * 2026-08-21 screen plus plausible unobserved phrasings, and EVERY ONE that
 * killed the prose also dropped a real limit:
 *
 *   requiring the clause to end at "limit"   -> loses "...limit and cannot continue"
 *   allowing a comma too                     -> loses "...limit for Opus 5"
 *   forbidding a following lowercase word    -> loses both
 *
 * A missed limit is #880's regression and is worse than a rare false pause, so
 * the remaining false positive is LEFT IN and recorded rather than traded for
 * one. Narrowing these two needs a SECOND observed screen, not a cleverer regex.
 *
 * 🛑 #5029, OBSERVED 2026-10-02 on three capped panes and the modal menu:
 *
 *   You've hit your weekly limit · resets Oct 5 at 12am (America/Chicago)
 *
 * "hit your" is not "reached your", so a pane WITHOUT the /usage-credits line
 * (one of the three, and the modal) read idle, and the Guide's hosted fallback
 * (#3660) never switched on. The marker needs the "you've": the #966 promo
 * says "If you hit your limit" on a healthy agent and must stay calm. It
 * allows any word before "limit" for the same reason as its sibling: one plan
 * tier said "weekly", and another may say "session" or "5-hour".
 *
 * ⚠️ ANCHORED, UNLIKE ITS TWO SIBLINGS, because "you've hit your rate limit"
 * is ordinary English and this array outranks needs_you: unanchored, an agent
 * ASKING "Looks like you've hit your GitHub API rate limit. Want me to wait?"
 * read rate_limited and its question was hidden, and a healthy Guide
 * EXPLAINING limits switched itself to the backup (review round 1). Every
 * observed vendor row starts with the sentence, after only spaces or the
 * tool-output glyph ⎿ (the 2026-08-21 screens had no ⎿, so it is optional);
 * agent prose starts with ●. Case-sensitive like /usage-credits: the vendor
 * capitalises it. (The curly ’ is ASSUMED, not observed: every capture has '.) And it counts only with Claude Code's turn footer at column
 * 0 as the first column-0 row after it, within six rows (limitMarkersFor,
 * below), which a tool result that prints the same sentence mid-turn does not
 * have (review rounds 2 and 7).
 *
 * Still read wrong, stated rather than guessed at: an agent's indented SECOND
 * paragraph opening with exactly this sentence AND followed by a footer; a
 * vendor line drawn inside a frame (│ You've...), which reads idle; and a turn
 * that ENDS on a tool call whose result's last row is this sentence: the real
 * footer then lands at column 0 under the tool result and the pane reads
 * rate_limited (review round 3); and a /usage-credits line wrapped onto two
 * rows, which pushes the footer out of the two-row window: the pane still
 * reads rate_limited through /usage-credits, but the evidence loses the reset
 * time (capture-pane -J joins it in practice; review round 4); and a capped
 * pane with Claude Code's showTurnDuration setting OFF, which draws no footer
 * at all and reads idle (review round 5); an agent's WRAPPED prose whose
 * continuation row opens with the sentence (Claude Code hard-breaks its own
 * text, which -J does not rejoin), followed by a footer, which reads
 * rate_limited; and a pane that RECOVERED (the reset passed, the person
 * typed on) while the old vendor row is still in the tail, which stays
 * rate_limited and hides a later question until it scrolls out: #5031 retires
 * a vendor row whose own reset time has passed (both review round 6).
 * Requiring "· resets" would close the prose shape, and is NOT done: Claude
 * Code 2.1.287 also composes reset-less lines ("You've hit your monthly spend
 * limit."), so it would miss a capped pane. "fast limit" is excluded: Fast mode
 * falls back to normal speed, so that agent is not capped. None has been observed on a live pane;
 * narrowing or widening needs another observed screen.
 */
const RATE_LIMIT_MARKERS = [
  /reached your .{0,40}limit/i,   // observed 2026-08-21
  /\/usage-credits\b/,            // observed 2026-08-21
  /^[\s⎿]*You(?:['’]ve hit your (?!fast limit).{0,40}limit|['’]re out of usage credits\b)/, // observed 2026-10-02 (#5029); credits: #5036, see below
];

/* #5029 review 2: the 2026-10-02 sentence sits under ⎿, and so does every tool result, so a healthy agent that
   cats a capture of a capped pane prints exactly the vendor's row. What separates them is the next rows. On all four
   observed screens the vendor line (and its optional /usage-credits line) is followed by Claude Code's own turn footer
   AT COLUMN 0, "✻ Cooked for 0s · done 10:35 PM"; inside a tool result every row is indented, a copied footer too.
   NOT airtight: a turn that ends right after such a tool result puts the REAL footer at column 0 under it, and that
   pane reads rate_limited (the third residual in the doc above, review round 3).
   So that one marker counts only when the FIRST non-blank column-0 row after it is such a footer, within six rows.
   Review round 7: Claude Code 2.1.287 draws up to five rows of its own between the limit line and the footer, all
   indented in the same ⎿ column (a note, "Press ⏎ to continue after reset", "✓ checkpointed — see <path>" and its
   "/rewind" line, then the upsell such as "/upgrade to increase your usage limit."), so a two-row window left those
   capped panes idle. Six = those five + the footer; the cap keeps the residuals above from reaching deep into a long
   indented tool result. NOT "no ● row after it": Claude
   Code's own session survey ("● How is Claude doing this session?") followed the limit on one real capped pane.
   Only that marker: the two 2026-08-21 markers keep their accepted behaviour. Found by its text because the array
   must stay a literal (status.pane-states-1889.test.js lifts it from the source). */
const HIT_YOUR_LIMIT = RATE_LIMIT_MARKERS.find((re) => re.source.includes('hit your'));
// Fail at load, not on every classify: a reworded marker would leave this undefined and TypeError each pane read.
if (!HIT_YOUR_LIMIT) throw new Error('status.js: no "hit your" marker in RATE_LIMIT_MARKERS (#5029); update HIT_YOUR_LIMIT');
/* What Claude Code draws in the turn-footer slot (read from its own render code, 2.1.287, review round 5):
   "✻ <Verb> for <duration>", then optionally " · done <clock>" and further " · " parts (so the clock is NOT required:
   "✻ Cooked for 12s" is a real footer); or, when background agents or workflows are still pending, the
   "✻ Waiting for N background agent(s) ... to finish" row IN THE SAME SLOT, so a capped agent with a pending
   background agent shows that row instead. Taking the waiting row adds no new false positive: a healthy agent only
   gets a column-0 row under a tool result when its turn ends, which is the turn-ends-on-a-tool-call residual above.
   What it must NOT take is the mid-turn spinner, which also uses the ✻ frame ("✻ Improvising… (35s · thought for 8s)"):
   a healthy agent that cats a capture mid-turn has that spinner right under the tool result. */
/* kosmos#5036: and Claude Code's own auto-continue row, which takes the footer slot under a limit when it will resume by
   itself: "⏺ Usage limit reached · continuing automatically at 3am · esc to cancel" (four fleet panes, live 2026-11-30, the
   #9572 capture) and "∷ Usage limit reached · set to continue automatically at 6:04pm" (2.1.341, drawn by the real binary
   against a fake API sending the vendor's rate-limit headers, 2026-12-09). With only the ✻ form, every such screen read
   idle unless the bottom notice carried "/usage-credits" (the 08-21 marker, unanchored), which a team or credits
   account's notice does not. The same gate now also admits "You're out of usage credits" (2.1.341's wording for the card's credits
   case; its "team's shared budget" line is gone from that binary). Weakest premise: headers stand in for a real team
   account; the renderer is real, the account state is not. */
const TURN_FOOTER = /^✻ (?:\S+ for \d[\d.dhms ]*(?: · |\s*$)|Waiting for \d+ .* to finish)/;
/* Review 1 (#5036): the WHOLE row, to its end, so the agent's own prose cannot forge it: ⏺ is also the bullet on every
   reply on macOS, and a reply that only begins "Usage limit reached · continuing automatically at 3am" and goes on is not
   this row. Review 3: ● too, the message dot off macOS (as API_ERROR_ROW pairs them). The reset is kept loose ([^·]{1,48}) because a reset days away has not been seen in this row; the residual is
   a reply that is exactly the vendor row. */
const AUTO_CONTINUE_ROW = /^[∷⏺●] Usage limit reached · (?:set to continue|continuing) automatically at [^·]{1,48}?(?: · [eE]sc to cancel)?\s*$/;
/* The index of the turn footer that makes rows[i] Claude Code's own limit row, or -1: the first non-blank column-0 row
   within six after it (#5029 review 7). Shared by limitMarkersFor and #5031's retireResetLimits so the two cannot
   disagree about which rows are the vendor's. */
function vendorFooterAt(rows, i) {
  for (let k = i + 1; k < Math.min(rows.length, i + 7); k++) {
    if (/^\S/.test(rows[k])) return TURN_FOOTER.test(rows[k]) || AUTO_CONTINUE_ROW.test(rows[k]) ? k : -1;
  }
  return -1;
}
function limitMarkersFor(tail) {
  const rows = String(tail == null ? '' : tail).split('\n');
  const vendor = rows.some((row, i) => {
    if (!HIT_YOUR_LIMIT.test(row)) return false;
    const f = vendorFooterAt(rows, i);
    if (f < 0) return false;
    /* Review 1 (#5036): an auto-continue row says Claude Code will resume by itself. A turn footer or a live spinner
       anywhere below it says it already has, so that limit is over: the agent is working (or done), not capped. The ✻
       footer keeps its old reading, since that agent stopped and waits for a person. */
    if (AUTO_CONTINUE_ROW.test(rows[f])) {
      const after = rows.slice(f + 1);
      /* Review 2: only a finished turn's footer ("✻ <Verb> for <t>") proves it ran on; the "Waiting for N background
         agents" row can sit under a capped agent too, so it does not end the limit. This rests on the captures above (no
         ✻ footer under the auto-continue row while capped); a renderer that drew one there would read idle again. */
      if (after.some((r) => /^✻ (?!Waiting for )\S+ for \d/.test(r)) || hasLiveInterruptLine(after.join('\n'))) return false;
    }
    return true;
  });
  return vendor ? RATE_LIMIT_MARKERS : RATE_LIMIT_MARKERS.filter((re) => re !== HIT_YOUR_LIMIT);
}

/* #5031: when a Claude limit's own line says it has reset. Observed 2026-10-02 (#5029):
     You've hit your weekly limit · resets Oct 5 at 12am (America/Chicago)
   The time is wall-clock in the zone the line names. Claude Code 2.1.287 adds ", <year>" when the reset falls in
   another year, and writes a time with no date when the reset is under a day away (review round 1, from its formatter;
   neither is in a capture). Returns epoch ms, or null for anything it cannot place: a time with no date, an unknown
   zone, no reset at all. Null keeps the pane capped, as before, so an unread wording fails toward Paused, never toward
   a false "answering again". With no year, the reset is the LATEST candidate no more than 35 days ahead: no Claude
   limit resets further out, so a line left on screen for months still reads as passed, and a January reset read in
   late December lands next year. A wall time the fall-back hour repeats resolves to the LATER instant (stay capped). */
const LIMIT_RESET = /\bresets (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (\d{1,2})(?:, (\d{4}))?(?: at|,) (\d{1,2})(?::(\d{2}))? ?(am|pm) \(([A-Za-z_]+(?:\/[A-Za-z0-9_+-]+)*)\)/i;
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const RESET_HORIZON_MS = 35 * 24 * 3600 * 1000;
const RESET_GRACE_MS = 60 * 1000;
function zoneOffsetMs(zone, ms) {
  const at = Math.floor(ms / 1000) * 1000;
  const p = {};
  for (const part of new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric',
    day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(new Date(at))) p[part.type] = part.value;
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - at;
}
function limitResetAt(line, nowMs) {
  const m = LIMIT_RESET.exec(String(line == null ? '' : line));
  if (!m) return null;
  const now = Number.isFinite(nowMs) ? nowMs : Date.now();
  const month = MONTHS.indexOf(m[1].toLowerCase());
  const day = Number(m[2]);
  const hour12 = Number(m[4]);
  const minute = m[5] === undefined ? 0 : Number(m[5]);
  if (day < 1 || day > 31 || hour12 < 1 || hour12 > 12 || minute > 59) return null;
  const hour = (hour12 % 12) + (m[6].toLowerCase() === 'pm' ? 12 : 0);
  const zone = m[7];
  const instant = (y) => {
    const wall = Date.UTC(y, month, day, hour, minute);
    if (new Date(wall).getUTCDate() !== day) return null;   // Feb 30 and the like
    /* Twice: the offset AT the instant, not at the wall time read as UTC (they differ near a DST change). */
    let at = wall - zoneOffsetMs(zone, wall);
    at = wall - zoneOffsetMs(zone, at);
    if (at + 3600000 + zoneOffsetMs(zone, at + 3600000) === wall) at += 3600000;   // the repeated fall-back hour: later
    return at;
  };
  try {
    if (m[3] !== undefined) return instant(Number(m[3]));
    const year = new Date(now).getUTCFullYear();
    let best = null;
    for (const y of [year - 1, year, year + 1]) {
      const at = instant(y);
      if (at !== null && at <= now + RESET_HORIZON_MS && (best === null || at > best)) best = at;
    }
    return best;
  } catch { return null; }   // RangeError: a zone this runtime's Intl does not know
}

/* #5805 slice 3: Claude Code prints a reset with no date ("resets 4pm (America/Chicago)") when it is under a day
   away: the 5-hour session limit, and a weekly limit on its last day. The time alone does not say which day, so it is
   read as its next occurrence after the board FIRST saw the line (the screen pass, noteLimitRows, keeps that time). */
const LIMIT_RESET_TIME_ONLY = /\bresets (\d{1,2})(?::(\d{2}))? ?(am|pm) \(([A-Za-z_]+(?:\/[A-Za-z0-9_+-]+)*)\)/i;
/* How far after it is first seen a dateless reset can be: a session limit resets within five hours of the turn it
   stopped, anything else within a day (Claude Code dates a reset further away). A reading past that means the line
   was first seen late (a board restarted after the reset had passed), so no time is given rather than tomorrow's. */
const SESSION_LIMIT_SPAN_MS = 5 * 3600 * 1000 + 5 * 60 * 1000;
const DAY_LIMIT_SPAN_MS = 24 * 3600 * 1000 + 5 * 60 * 1000;
function limitResetTimeOnlyAt(line, firstSeenMs) {
  const text = String(line == null ? '' : line);
  const m = LIMIT_RESET_TIME_ONLY.exec(text);
  if (!m || !Number.isFinite(firstSeenMs)) return null;
  const hour12 = Number(m[1]);
  const minute = m[2] === undefined ? 0 : Number(m[2]);
  if (hour12 < 1 || hour12 > 12 || minute > 59) return null;
  const hour = (hour12 % 12) + (m[3].toLowerCase() === 'pm' ? 12 : 0);
  const zone = m[4];
  try {
    // The calendar day the line was first seen on, in the reset's own zone, then that day and the next two.
    const local = new Date(firstSeenMs + zoneOffsetMs(zone, firstSeenMs));
    const span = /\bsession limit\b/i.test(text) ? SESSION_LIMIT_SPAN_MS : DAY_LIMIT_SPAN_MS;
    for (let d = 0; d <= 2; d += 1) {
      const wall = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + d, hour, minute);
      let at = wall - zoneOffsetMs(zone, wall);
      at = wall - zoneOffsetMs(zone, at);   // the offset AT the instant (they differ near a DST change)
      if (at + 3600000 + zoneOffsetMs(zone, at + 3600000) === wall) at += 3600000;   // the repeated fall-back hour: later, as limitResetAt
      if (at + RESET_GRACE_MS < firstSeenMs) continue;
      return at - firstSeenMs <= span ? at : null;
    }
    return null;
  } catch { return null; }   // RangeError: a zone this runtime's Intl does not know
}
/* #5805 slice 3b: when each agent's dateless limit rows were first seen ON ITS SCREEN, keyed by agent and the row's
   limit key (its kind and reset phrase). The snapshot's screen pass keeps it (noteLimitRows, every capture), so it
   tracks the line itself rather than how the card was classified: a retired row (retireResetLimits) leaves the card
   idle while the row is still on screen, and its first-seen time must stand then. An entry ends when its row has been
   off the agent's screen for LIMIT_ROW_GONE_MS (a failed capture records nothing and ends nothing). In memory: a board
   restart sees a row again from then, which the span above bounds. This replaces slice 3a's card-state lifecycle. */
const limitFirstSeen = new Map();   // key -> { at, last, count, late, until? }
/* Review 2: a row that left the screen and comes back within the longest its limit could last is the same row again
   (a redraw, a pane relaunched with its scrollback), not a new limit, and its arrival time is unknown: it comes back
   late. key -> until (its first sighting plus its kind's span). */
const limitRowGone = new Map();
const LIMIT_ROW_GONE_MS = 2 * 60 * 1000;
const LIMIT_FIRST_SEEN_KEEP_MS = 2 * DAY_LIMIT_SPAN_MS;   // backstop for an agent that went away
/* Agents the screen pass has captured before (review 1): a row already on screen at the board's FIRST capture of an
   agent arrived at an unknown time (a board restart, an agent first appearing, or a capture after a long gap), so it is
   marked late and given no time and no hold, as before 3b. Only a row the board watched arrive is timed. A late row
   can still be retired once its reset has passed (kosmos#7264, retireResetLimits). */
const limitCapturedAgents = new Map();   // agent -> its last capture time
/* Review 4: a capture after a gap longer than this (a Mac asleep, captures failing) is like a first capture: a row new
   in it may have arrived any time in the gap, so it is late. */
const LIMIT_CAPTURE_GAP_MS = 5 * 60 * 1000;
function limitRowKey(agent, text) {
  const t = String(text == null ? '' : text);
  const m = LIMIT_RESET_TIME_ONLY.exec(t);
  if (!m) return null;
  return String(agent) + '\u0000' + (/\bsession limit\b/i.test(t) ? 'session' : 'day') + '\u0000' + m[0].toLowerCase();
}
/* The screen pass: record each dateless limit row on `agent`'s screen, and end the agent's rows that have been gone for
   LIMIT_ROW_GONE_MS. `text` not a string (the capture failed): nothing recorded, nothing ended. Only Claude Code's own
   limit rows count (reviews 1 and 9): a "hit your ... limit" row with its turn footer below it (vendorFooterAt) and the
   person's prompt as the nearest column-0 row above it (underPromptAt), so a quoted limit line in a tool result never
   sets a time, even when the turn ends on that tool result. More rows with
   one key than at the last capture means a NEW limit printed the same words (review 1: yesterday's retired row still in
   the scrollback above today's): its first-seen time starts again. */
function noteLimitRows(agent, text, nowMs) {
  if (typeof text !== 'string') return;
  const now = Number.isFinite(nowMs) ? nowMs : Date.now();
  const name = String(agent);
  const prefix = name + '\u0000';
  const prevCapture = limitCapturedAgents.get(name);
  const firstCapture = !Number.isFinite(prevCapture) || now - prevCapture > LIMIT_CAPTURE_GAP_MS;
  limitCapturedAgents.set(name, now);
  for (const [k, until] of limitRowGone) if (now > until) limitRowGone.delete(k);
  const rows = text.split('\n');
  const counts = new Map();
  const sample = new Map();
  const footers = new Map();   // key -> the turn footers under its rows this capture
  rows.forEach((row, i) => {
    const f = HIT_YOUR_LIMIT.test(row) ? vendorFooterAt(rows, i) : -1;
    // Review 9: and straight under the person's prompt, so a quoted limit line ending a turn (under a tool call) is
    // never timed, and so never held. A limit hit mid-turn goes untimed too: not held, as before 3b.
    if (f < 0 || !underPromptAt(rows, i)) return;
    const key = limitRowKey(agent, row);
    if (!key) return;
    counts.set(key, (counts.get(key) || 0) + 1);
    sample.set(key, row);
    if (!footers.has(key)) footers.set(key, new Set());
    footers.get(key).add(rows[f].trim());
  });
  for (const [key, count] of counts) {
    const seen = limitFirstSeen.get(key);
    // A row back from the gone list keeps that window (`until`), so returning again never extends it.
    const here = footers.get(key) || new Set();
    if (!seen) { limitFirstSeen.set(key, { at: now, last: now, count, late: firstCapture || limitRowGone.has(key), until: limitRowGone.get(key), footers: here }); continue; }
    seen.last = Math.max(seen.last, now);
    const newFooter = [...here].some((f) => !seen.footers.has(f));
    for (const f of here) seen.footers.add(f);
    /* kosmos#7264 (reviews 2 and 3): a late entry is retired from its own sighting (retireResetLimits), so a NEW limit
       printing the same words must not inherit an old sighting and read as already reset while it binds. A new limit
       ends a new turn, so a turn footer this entry has not seen moves the sighting to now (only ever later; the entry
       stays late, so it never gives the row a time to hold messages on). More rows, or the row coming back after a
       capture without it, move nothing without a new footer (challenge loop): a redraw or a scroll back reprints the
       old block, footer and all, and moving on those re-capped a released row for up to a span. Residual: a new limit
       whose footer text repeats one this entry has seen cannot be told apart. */
    if (seen.late && newFooter) {
      seen.at = now;
      seen.count = count;
      continue;
    }
    /* More rows than before is a NEW limit only when one could have appeared and the new row ended a NEW turn
       (reviews 3 and 5): a SESSION limit, timed, its reset passed (the next day's limit can print the same words), and a
       turn footer under its rows this entry has not seen. A redraw (a resize reprinting the transcript) copies the old
       block, footer and all, so it never re-times, which would otherwise hold a free agent for hours when the next
       occurrence of the printed time falls inside the five-hour span. Never a late row, and never a weekly last-day
       row (a second identical weekly limit within a day cannot happen). */
    if (count > seen.count && !seen.late && newFooter && key.includes('\u0000session\u0000')) {
      const reset = limitResetTimeOnlyAt(sample.get(key), seen.at);
      if (reset !== null && now >= reset + RESET_GRACE_MS) { limitFirstSeen.set(key, { at: now, last: now, count, late: false, footers: new Set(seen.footers) }); continue; }
    }
    seen.count = count;
  }
  for (const [k, v] of limitFirstSeen) {
    if (!k.startsWith(prefix)) { if (now - v.last > LIMIT_FIRST_SEEN_KEEP_MS) limitFirstSeen.delete(k); continue; }
    if (now - v.last > LIMIT_ROW_GONE_MS) {
      limitFirstSeen.delete(k);
      limitRowGone.set(k, Number.isFinite(v.until) ? v.until : v.at + (k.includes('\u0000session\u0000') ? SESSION_LIMIT_SPAN_MS : DAY_LIMIT_SPAN_MS));
    }
  }
}
/* When `agent`'s dateless limit line (a row, or a card's evidence containing it) was first seen on its screen, or null. */
function limitFirstSeenOf(agent, text) {
  const key = limitRowKey(agent, text);
  const seen = key ? limitFirstSeen.get(key) : null;
  return seen && !seen.late ? seen.at : null;   // a row seen late is not timed
}
/* kosmos#7264: when to time `agent`'s dateless limit row from for RETIRING it, or null: as limitFirstSeenOf, except that
   a row seen late (on the board's first capture after a restart, or back after a redraw) is timed from that sighting
   too. The line cannot have appeared after the board first saw it, so the reset read from that sighting is never
   earlier than the true one: the row is retired no sooner than it should be, and at most one span late, where before it
   was never retired and an idle agent read Rate Limit for good. Only retiring uses this: limitUntil, and so the
   delivery hold, keeps limitFirstSeenOf, so a message to such an agent is still typed (it is what clears the line). */
function limitRetireFromOf(agent, text) {
  const key = limitRowKey(agent, text);
  const seen = key ? limitFirstSeen.get(key) : null;
  return seen ? { at: seen.at, late: seen.late === true } : null;
}
/* kosmos#7264: whether a dateless reset line can be read at all (a real clock time, in a zone this runtime knows), so a
   late row given no time because its next reset is beyond the span is told apart from one that cannot be read. */
function limitTimeOnlyReadable(line) {
  const m = LIMIT_RESET_TIME_ONLY.exec(String(line == null ? '' : line));
  if (!m) return false;
  const hour12 = Number(m[1]);
  const minute = m[2] === undefined ? 0 : Number(m[2]);
  if (hour12 < 1 || hour12 > 12 || minute > 59) return false;
  try { zoneOffsetMs(m[4], Date.now()); return true; } catch { return false; }
}
/* #5805 slice 3: the reset a capped Claude card is out of usage until, as epoch ms, or null when its line names none
   this can read. A dated line is read as limitResetAt reads it; a dateless one from when the screen pass first saw it
   (null when it has not: the board saw it late, or it is not on the screen). Retiring a late row is separate
   (kosmos#7264, limitRetireFromOf), so a null here does not keep a row capped. */
function claudeLimitUntil(agent, evidence, nowMs) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now();
  const line = String(evidence == null ? '' : evidence);
  const dated = limitResetAt(line, now);
  if (dated !== null) return dated;
  const first = limitFirstSeenOf(agent, line);
  return first === null ? null : limitResetTimeOnlyAt(line, first);
}
/* The snapshot's agents this pass (review 2): an agent missing from it is no longer captured, so a pane relaunched
   under its name starts over as a first capture (rows on its screen then are late). Never pass an empty list for a
   listing that failed: every agent would lose its rows and its next rows would read late (the caller skips it). */
function limitCaptureSweep(names) {
  const present = new Set(Array.from(names || [], String));
  for (const a of [...limitCapturedAgents.keys()]) {
    if (present.has(a)) continue;
    limitCapturedAgents.delete(a);
    // Review 3: its rows go too, so a row at its first re-capture is late, never timed by an older sighting.
    const prefix = a + '\u0000';
    for (const k of [...limitFirstSeen.keys()]) if (k.startsWith(prefix)) limitFirstSeen.delete(k);
  }
}
function resetLimitFirstSeenForTests() { limitFirstSeen.clear(); limitCapturedAgents.clear(); limitRowGone.clear(); }
/* The card's limitUntil: only for a Claude pane read rate_limited (a Codex or Gemini limit says its own reset). */
function claudeLimitUntilIso(pane, status) {
  if (!pane || !status || status.state !== STATE.RATE_LIMITED) return null;
  if (pane.runner && pane.runner !== 'claude') return null;
  if (isCodexCommand(pane.command) || isGrokCommand(pane.command) || isAntigravityCommand(pane.command)) return null;
  /* #5805: a Windows reading carries the reset its account's stream gave, so it is used as it is. */
  if (typeof status.limitUntil === 'string' && Number.isFinite(Date.parse(status.limitUntil))) return status.limitUntil;
  if (typeof status.evidence !== 'string') return null;
  const at = claudeLimitUntil(pane.name, status.evidence);
  return at === null ? null : new Date(at).toISOString();
}

/* Anchored to the row's start (the menu draws it indented, 3 spaces observed): an agent's own sentence that contains
   the phrase, or a tool result quoting it, is not a menu (review round 4). */
const CLAUDE_LIMIT_MENU_TITLE = /^\s*What do you want to do\?/;
/* #5805: true while Claude Code's limit menu (its title, as above) is on this screen. */
function claudeLimitMenuUp(text) {
  return String(text == null ? '' : text).split('\n').some((row) => CLAUDE_LIMIT_MENU_TITLE.test(row));
}
/* #5805 slice 3b review 8/9: is row i straight under the person's prompt? The nearest column-0 row above it is the
   person's past turn, not a "●" row (the agent's text or a tool call, whose output is indented under it). A limit
   Claude Code printed for a turn the person started sits there; a quoted limit line in a tool result does not.
   Review 11: Claude Code 2.1.29x draws a past turn as "❯ text" (test-support/claude-screens/question-menu-2.1.29x.txt,
   and every live pane on this box, 2026-10-10); "> text" is the older form some fixtures still use. Both count. */
function underPromptAt(rows, i) {
  for (let k = i - 1; k >= 0; k--) {
    if (!rows[k].trim() || /^\s/.test(rows[k])) continue;
    return /^[>❯]\s/.test(rows[k]);
  }
  return false;
}
/* #5031: the screen with every Claude limit block whose own reset has PASSED taken out, so classify reads what is
   left (review round 1: relabelling the whole reading idle read only the OLDEST limit line and hid whatever else the
   screen showed). A limit line stays on screen until the agent gets a new turn, and a capped Guide gets none (the
   bubble is on the backup, #3660), so without this its card read capped forever. Removed: a vendor limit row (the
   #5029 gate: its first column-0 row within six is a turn footer) and Claude Code's own indented rows under it, up
   to that footer. Kept, so the pane stays capped: a row whose reset this cannot read or has not passed, and any row
   with a limit menu still on screen after it, because that menu holds the session until a key is pressed and a
   message sent to it would land in the menu. Keyed on the menu's TITLE, "What do you want to do?" (observed
   2026-10-01), not an option: Claude Code 2.1.287 labels option 1 "Stop and wait for limit to reset" (observed),
   "Stop" (usage-based billing) or "Wait for limit to reset" (the spend-limit menu), all under that one title, which
   it uses only for the limit, spend-limit and trial-ended menus (review round 3). The reset gets a minute's grace:
   the printed time drops seconds (12:00:45 prints "12am"), and the clocks may differ. */
/* kosmos#7358: when the turn whose footer is `footerRow` ended, from its "done <clock>" (Claude Code prints this machine's
   local time with no date: "✻ Sautéed for 0s · done 10:35 PM"), read as the latest such instant at or before `atMs`; null
   when the footer has no done time or one this cannot read for sure. Why a reset timed from it is never early: the limit
   row printed as that turn stopped, so the true done time is at or after the limit, and every reading here errs later: the
   latest day (a footer older than a day reads later), the later of the two instants of a clock time the night the
   clocks go back (as limitResetTimeOnlyAt), and the caller times the reset from the END of the done minute. It rests
   on Claude Code printing the time in the zone this board runs in. */
const TURN_DONE = /· done (\d{1,2}):(\d{2})(?![:\d])(?:\s?([ap])\.?m\b\.?)?/i;   // a clock with seconds is not read: null
function turnDoneAt(footerRow, atMs) {
  const m = TURN_DONE.exec(String(footerRow == null ? '' : footerRow));
  if (!m || !Number.isFinite(atMs)) return null;
  let hour = Number(m[1]);
  const minute = Number(m[2]);
  if (minute > 59) return null;
  if (m[3] !== undefined) {
    if (hour < 1 || hour > 12) return null;
    hour = (hour % 12) + (m[3].toLowerCase() === 'p' ? 12 : 0);
  } else if (hour > 23) return null;
  for (const back of [0, 1]) {
    const d = new Date(atMs);
    d.setDate(d.getDate() - back);
    d.setHours(hour, minute, 0, 0);
    let t = d.getTime();
    // The repeated hour the night the clocks go back: setHours takes the first; the later one, if it is also that clock.
    const later = new Date(t + 3600000);
    if (later.getHours() === hour && later.getMinutes() === minute && later.getTime() <= atMs) t = later.getTime();
    if (t <= atMs) return t;
  }
  return null;
}

function retireResetLimits(text, nowMs, firstSeenOf) {
  const rows = String(text == null ? '' : text).split('\n');
  const now = Number.isFinite(nowMs) ? nowMs : Date.now();
  const lastMenu = rows.reduce((at, row, i) => (CLAUDE_LIMIT_MENU_TITLE.test(row) ? i : at), -1);
  /* #5805 slice 3b review 7: the last "hit your ... limit" row Claude Code printed for a turn the person started (its
     turn footer below it, and the person's prompt the nearest column-0 row above it). Every "hit your" row above that
     has been typed past (a newer turn ended on a newer limit), so it is retired whatever its reset: otherwise an older
     row the board saw late, untimed, stays on screen as the card's evidence (messageAt reads the first from the top)
     and hides the newer limit's reset, so the newer limit is neither held nor ever retired. Review 8: only a row
     straight under a prompt counts as the newer limit; a quoted limit line in a tool result (under a "●" row) that
     happens to end a turn must never retire the real, binding row above it. A limit hit mid-turn (after the agent's
     own text) does not count either, and then the older row stays, as before. */
  let lastLimit = -1;
  rows.forEach((row, i) => { if (HIT_YOUR_LIMIT.test(row) && vendorFooterAt(rows, i) >= 0 && underPromptAt(rows, i)) lastLimit = i; });
  const drop = new Set();
  rows.forEach((row, i) => {
    if (!HIT_YOUR_LIMIT.test(row)) return;
    const footer = vendorFooterAt(rows, i);
    if (footer < 0) return;
    const superseded = i < lastLimit;
    if (!superseded && lastMenu > i) return;
    let resetAt = limitResetAt(row, now);
    /* #5805 slice 3b: a dateless row ("resets 4pm (zone)"), from when the screen pass first saw it. No first-seen time
       (seen late, beyond the span bound): kept, as before. */
    if (resetAt === null && typeof firstSeenOf === 'function') {
      let first = null;
      try { first = firstSeenOf(row); } catch { first = null; }
      // A number, or (limitRetireFromOf) { at, late }.
      const late = first !== null && typeof first === 'object' && first.late === true;
      const at = first !== null && typeof first === 'object' ? first.at : first;
      if (Number.isFinite(at)) {
        resetAt = limitResetTimeOnlyAt(row, at);
        /* kosmos#7358: a row seen late is timed from when its turn ended, when the footer says ("done <clock>"), not from
           the board's sighting: the line printed as that turn stopped, so its reset is the first after that. This is what
           releases a weekly limit on its last day after a restart, whose clock time always comes round again within its
           span after the sighting (before: Rate Limit for up to a day). Without a done time, timed from the sighting. */
        if (late) {
          const done = turnDoneAt(rows[footer], at);
          /* Review 2: the footer gives the minute only, so the turn may have ended anywhere in it; a reset in that same
             minute (a "done 6:00 PM" under "resets 6pm") may already have been before the limit, so it is skipped and the
             next is taken. limitResetTimeOnlyAt keeps a reset up to its grace before the time it is given, hence both. */
          const fromDone = done === null ? null : limitResetTimeOnlyAt(row, done + 60 * 1000 + RESET_GRACE_MS);
          // Review 3: both readings are never early, so the earlier wins (a sighting just after the reset would otherwise
          // be held a day by the done minute's skip). Weakest premise: the agent prints its done time in this board's
          // zone; one started with its own TZ would shift it (the card reads idle early; delivery is not held either way).
          if (fromDone !== null) resetAt = resetAt === null ? fromDone : Math.min(resetAt, fromDone);
        }
        /* kosmos#7264: a row seen late (on screen before the board's sighting) whose clock time does not come round
           again within its span after the sighting cannot still be binding, since no limit outlasts its span: its reset
           was before the sighting, so it is retired at the sighting. Not for a row this cannot read (an unknown zone:
           kept, as before). A new limit with the same words is not this row: when a turn footer the entry has not seen
           arrives, noteLimitRows moves its sighting to that capture, so the reset is read after it. */
        if (resetAt === null && late && limitTimeOnlyReadable(row)) resetAt = at - RESET_GRACE_MS;   // passed long before: no grace owed
      }
    }
    if (!superseded && (resetAt === null || now < resetAt + RESET_GRACE_MS)) return;
    /* Up to the footer, or to the NEXT limit row of any wording if one shares this footer (review rounds 2 and 3): an
       expired row must never take a live one with it. The vendor's own /usage-credits upsell row is part of this
       block, not another limit, so it goes with it. A "hit your" row is judged on its own when the loop reaches it. */
    /* The upsell row STARTS with the command ("     /usage-credits to finish..."); a limit row that merely mentions it
       ("You've reached your Fable 5 limit. Run /usage-credits to continue or", observed 2026-08-21) is another limit
       (review round 5). */
    const anotherLimit = (row) => !/^\s*\/usage-credits\b/.test(row) && RATE_LIMIT_MARKERS.some((re) => re.test(row));
    for (let k = i; k < footer && (k === i || !anotherLimit(rows[k])); k++) drop.add(k);
  });
  return drop.size ? rows.filter((_, k) => !drop.has(k)).join('\n') : text;
}

/**
 * #874. Captured from a live pane, 2026-08-25, an agent whose account's
 * bearer token had been revoked or expired:
 *
 *   401 {"type":"error","error":{"type":"authentication_error","message":
 *   "OAuth access token is invalid."},"request_id":null}
 *   Retrying in 30 seconds… (attempt 7/10)
 *
 * `"OAuth access token is invalid"` is the specific message this exact
 * failure printed; `"type":"authentication_error"` is Anthropic's own
 * error-type field for the whole class (also observed directly in the
 * same capture, not guessed at) -- an expired token or a token from a
 * fully revoked account would carry a different message but the same
 * type, so both are kept rather than only the narrower string.
 *
 * ⚠️ CHECKED IN THE CLAUDE BRANCH OF classify() ONLY. Codex's own
 * 401-in-a-reconnect-loop (#249, this file's own CODEX_WORKING fixture in
 * status.test.js, captured from a live codex-cli pane) is a DIFFERENT
 * shape ("Unexpected status 401 Unauthorized" during a live reconnect,
 * not this Anthropic-specific error envelope) on a completely separate
 * branch of classify() that returns before this module is ever reached --
 * that pinned test is deliberately left as WORKING and this change does
 * not touch it.
 */
/* #7369: the patterns themselves live in engine/claudesignintext.js, so the Windows stream reads the same
   words without loading this file; the reasoning for each stays here. */
const { AUTH_FAILED_MARKERS } = require('./claudesignintext');

/**
 * The envelope the two markers above were captured INSIDE, and the thing that
 * separates a dead token from an agent talking about one (#1233).
 *
 * 🛑 A MARKER IN A SENTENCE IS NOT A DEAD TOKEN. Measured through the shipped
 * classifier, four plausible agent sentences all returned `auth_failed`:
 *
 *   'I narrowed AUTH_FAILED_MARKERS so that "type":"authentication_error" ...'
 *   'The pane said OAuth access token is invalid, which is how #874 was found.'
 *   'The card should carry the captured line verbatim:' + the payload below it
 *   'The marker is "type":"authentication_error" ...' + 'Do you want to proceed?'
 *
 * ⚠️ AND IT IS THE WORST OF THE THREE MARKER SETS TO BE WRONG IN. `auth_failed`
 * is tested BEFORE the needs-you branch, and #966's rule 3b makes a scraped
 * `auth_failed` stand over a fresh self-report, both correct for a real dead
 * token. On a false positive they compose into this, measured:
 *
 *   agent reports  {state: needs_you, because: 'May I merge the PR?'}
 *   board shows    {state: auth_failed, reported: false, conflict: null}
 *
 * The question is gone, the agent's own account of itself is discarded, and no
 * conflict is raised, so nothing on screen hints the two witnesses disagreed.
 * The needs-you path at least surfaces a conflict; this one does not.
 *
 * 🔑 #1180's remedy does not apply: there are no guesses to drop. Both markers
 * were captured 2026-08-25, off the SAME line. What the prose lacks is the rest
 * of that line, so the rest of that line is the discriminator.
 */
const { AUTH_ENVELOPE } = require('./claudesignintext');   // #7369: shared, unchanged

/**
 * #1930: how many real 401 auth-error lines are on this screen right now -- the
 * per-pattern COUNT the freshness guard baselines and compares (engine/activity.js).
 *
 * 🔑 A COUNT OF REAL ENVELOPE LINES, NOT A HASH. A row counts only if it carries
 * an auth marker AND the `"type":"error"` envelope on the SAME row -- the
 * `wholeOnOneRow` half of `authFailed`'s detection -- so prose that merely
 * mentions a marker (#1233) is not counted, and the count tracks actual 401
 * lines. It is a count and not a hash because a live loop redrawing the SAME 401
 * text has a constant hash; what changes when the loop is live is how many 401
 * lines have accumulated (Pete's contract, point 4).
 *
 * 📌 It counts ONLY the single-row form, NOT `authFailed`'s `wrapJoined`
 * (payload split across two wrapped rows) form. A capture clipped mid-redraw
 * that splits a 401 could therefore UNDERCOUNT by one -- which fails toward the
 * base HEALTHY-suppression (the safe direction), so the count is conservative,
 * not wrong. Kept simple deliberately; the escape hatch (newest-line identity)
 * would subsume this too.
 *
 * ⚠️ The friendly non-JSON auth line (#1884) has no envelope and is not counted;
 * that form is a single static login prompt, not a scrolling loop, so counting
 * it would not help, and a miss fails toward the base HEALTHY-suppression (safe).
 * Markers are non-global regexes, so `.test()` here is stateless.
 */
function authErrorLineCount(paneText) {
  const rows = String(paneText == null ? '' : paneText)
    .split('\n')
    .map((line) => line.replace(/^[\s>│├└─*❯›]+/, ''));
  let n = 0;
  for (const row of rows) {
    if (AUTH_FAILED_MARKERS.some((re) => re.test(row)) && AUTH_ENVELOPE.test(row)) n++;
  }
  return n;
}

/* How long a work-activity marker keeps meaning "actively working" before it
   ages out. The report hook throttles working heartbeats to one per 60s, so
   three of those is 180s -- an agent that has not produced a working report in
   that long is not actively working now, whatever it last did. Independent of
   liveness.STALE_AFTER_MS by intent (they coincide today but answer different
   questions: that one is "still alive", this one is "still WORKING"), so tuning
   one never silently moves the other. */
const ACTIVE_WORK_STALE_MS = 180 * 1000;

/**
 * #2146: the freshest evidence this agent was ACTIVELY WORKING, and from where.
 * Report-first (Pete's locked contract): freshest-of { a WORK-ACTIVITY MARKER
 * (engine/activity.js key 'working', written by the report route on a `working`
 * report ONLY -- including a refused auto-working over a standing needs_you, so
 * it fires on any runner), a live pane WORKING_LINE this tick (Mac-only) }.
 * Priority is by RECENCY, so a caller gets one { atMs, source } or null.
 *
 * 🛑 WORK, NOT MERE LIFE. This deliberately does NOT read liveness.js: that beat
 * fires on EVERY report, including the Stop hook's end-of-turn `report idle`, so
 * it would read "still working" on an agent that just finished a turn and went
 * idle (the exact false positive a review caught). Only a `working` report writes
 * the marker this reads, and the marker is FRESHNESS-BOUNDED (ACTIVE_WORK_STALE_MS)
 * so it ages out once the agent stops working -- a stale marker is not activity.
 *
 * 🔑 null-not-false: null means NO fresh work evidence, and a caller must not read
 * that as "not active" for any other purpose. The pane leg exists only on a Mac
 * pane; the marker leg is what makes this work on a Windows/Codex agent that has
 * no pane to read `working` off of -- non-negotiable, or the primitive
 * re-introduces the paneless blind spot it exists to remove.
 */
function freshestActivity(name, opts) {
  const o = opts || {};
  const nowMs = Number.isFinite(o.nowMs) ? o.nowMs : Date.now();
  const workStaleMs = Number.isFinite(o.workStaleMs) ? o.workStaleMs : ACTIVE_WORK_STALE_MS;
  let best = null;
  const consider = (atMs, source) => {
    if (Number.isFinite(atMs) && (best === null || atMs > best.atMs)) best = { atMs, source };
  };
  if (o.paneWorking === true) consider(nowMs, 'pane');
  if (name) {
    const w = activityStore.read(name, 'working');
    if (w && w.found) {
      const at = Date.parse(w.at || '');
      /* Freshness measured against the caller's nowMs (not the store's real-clock
         ageMs) so a test can pin the moment. A stale marker is dropped, never
         considered. */
      if (Number.isFinite(at) && (nowMs - at) <= workStaleMs) consider(at, 'report');
    }
  }
  return best;
}

/**
 * #2146: the COEXISTENCE decision, pure so both card paths (pane + paneless)
 * share ONE rule and a test can pin the dangerous-answer control directly.
 * Returns true only when the reconciled state is a WAITING state (needs_you /
 * blocked) AND there is fresh active-working evidence: a live pane WORKING_LINE
 * this tick (definitionally after any past ask), or a report heartbeat STRICTLY
 * newer than the ask. The strict `>` on the heartbeat leg is what excludes the
 * waiting report's OWN beat (the route pins it to the report's `at`), so a
 * just-filed needs_you never self-triggers a false "still working".
 */
function activeWhileWaitingFrom(state, freshest, askedAtMs) {
  if (state !== STATE.NEEDS_YOU && state !== STATE.BLOCKED) return false;
  if (!freshest) return false;
  if (freshest.source === 'pane') return true;
  return Number.isFinite(askedAtMs) && freshest.atMs > askedAtMs;
}

/**
 * kosmos#5942: when the standing wait began, for the task list's "Waiting on you for 12 days". The self-report's
 * `askedAt` (#5943: the first of the trailing run of identical waiting reports, so re-reporting the same question
 * does not re-date it). Kept only when the report's own state is the card's state, so a question read off the screen
 * over an older blocked report gets no start here (the pane card then dates it from the transcript, kosmos#11534
 * screenWaitStart). A missing, unparseable or future value is null too.
 */
function waitingSinceFrom(waitReport, cardState, nowMs = Date.now()) {
  if (!waitReport || waitReport.found !== true || typeof waitReport.askedAt !== 'string') return null;
  if (waitReport.state !== cardState) return null;
  const at = Date.parse(waitReport.askedAt);
  return Number.isFinite(at) && at <= nowMs ? new Date(at).toISOString() : null;
}

/**
 * kosmos#11534: when a wait read off the SCREEN began, for a Claude agent stopped on a permission or question prompt it
 * never reported (so waitingSinceFrom has no askedAt). Such a prompt belongs to a tool call the main thread made and has
 * no result for yet. The answer is the time of the OLDEST such call in the current turn: every prompt shows at or after
 * its own call, and calls can run side by side, so the oldest pending call is never later than the prompt on screen.
 * Null unless the newest main-thread entry is a tool call or a tool result (a turn that ended in a reply or a prompt
 * from the person has no prompt of its own), and null when nothing is pending, when any pending call's time is
 * unreadable, or when the time is ahead of the clock. Sub-agent (isSidechain) and meta (isMeta) entries are skipped.
 * engine/onestep.js openStep reads the same open call for another purpose; a change to how a turn or a pending call
 * is read belongs in both. `whole` false says
 * the text is the END of a longer file: then the turn's start must be in it, or an older pending call could lie before
 * the cut, and the answer is null. Pure over the text.
 */
function screenWaitStartFrom(tailText, nowMs = Date.now(), whole = true) {
  const lines = String(tailText == null ? '' : tailText).split('\n');
  const answered = new Set();
  let first = true;
  let oldest = null;
  let turnStart = false;
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    if (!lines[i].includes('"assistant"') && !lines[i].includes('"user"')) continue;
    let e;
    try { e = JSON.parse(lines[i]); } catch { continue; }   // the tail's first line can be cut
    if (!e || (e.type !== 'assistant' && e.type !== 'user') || e.isSidechain === true || e.isMeta === true) continue;   // a meta entry is not the person
    const content = e.message && Array.isArray(e.message.content) ? e.message.content : [];
    const calls = e.type === 'assistant' ? content.filter((c) => c && c.type === 'tool_use') : [];
    const results = e.type === 'user' ? content.filter((c) => c && c.type === 'tool_result') : [];
    if (e.type === 'user' && !results.length) { turnStart = true; break; }   // a prompt from the person: the turn began here
    if (first && !calls.length && !results.length) return null;   // the turn ended in a reply
    first = false;
    for (const c of results) answered.add(c.tool_use_id);
    if (calls.some((c) => !answered.has(c.id))) {
      const at = typeof e.timestamp === 'string' ? Date.parse(e.timestamp) : NaN;
      if (!Number.isFinite(at)) return null;
      oldest = at;
    }
  }
  if (!whole && !turnStart) return null;
  return oldest !== null && oldest <= nowMs ? new Date(oldest).toISOString() : null;
}

const SCREEN_WAIT_TAIL_BYTES = 256 * 1024;
const screenWaitRead = new Map();   // transcript path -> { mtimeMs, size, at }: read again only when the file changes
const SCREEN_WAIT_READ_MAX = 200;
const screenWaitPath = new Map();   // agent, session and registry ids -> that session's transcript path (same bound)

/** kosmos#11534: screenWaitStartFrom over the tail of this agent's own transcript (its registry session's file, or with no
 *  registry the folder's), or null. */
function screenWaitStart(agentName, exactSession, nowMs = Date.now()) {
  let file = null;
  /* The registry's own session when it names one: before a new session writes its first entry, the folder fallback
     would hand back the previous session's file. With no registry (an install that keeps none), the folder. A session's
     own file does not move, so where it was found is kept (checked to still exist) rather than searched every tick. */
  try {
    const ids = sessionIdsFor(agentName, exactSession);
    const key = agentName + '\0' + (exactSession || '') + '\0' + ids.join(',');
    file = ids.length === 1 ? screenWaitPath.get(key) || null : null;   // one id: with several, an earlier one may write later
    if (file && !fs.existsSync(file)) file = null;
    if (!file) {
      file = ids.length ? transcriptForSession(agentName, exactSession) : transcriptFor(agentName, exactSession);
      if (file && ids.length === 1) {
        screenWaitPath.set(key, file);
        if (screenWaitPath.size > SCREEN_WAIT_READ_MAX) screenWaitPath.delete(screenWaitPath.keys().next().value);
      }
    }
  } catch { file = null; }
  if (!file) return null;
  let st;
  try { st = fs.statSync(file); } catch { return null; }
  let hit = screenWaitRead.get(file);
  if (!hit || hit.mtimeMs !== st.mtimeMs || hit.size !== st.size) {
    let text = '';
    try {
      const fd = fs.openSync(file, 'r');
      try {
        const len = Math.min(st.size, SCREEN_WAIT_TAIL_BYTES);
        const buf = Buffer.alloc(len);
        const got = fs.readSync(fd, buf, 0, len, st.size - len);
        text = buf.subarray(0, got).toString('utf8');
      } finally { fs.closeSync(fd); }
    } catch { return null; }
    hit = { mtimeMs: st.mtimeMs, size: st.size, at: screenWaitStartFrom(text, Infinity, st.size <= SCREEN_WAIT_TAIL_BYTES) };
    screenWaitRead.delete(file);
    screenWaitRead.set(file, hit);
    if (screenWaitRead.size > SCREEN_WAIT_READ_MAX) screenWaitRead.delete(screenWaitRead.keys().next().value);
  }
  return hit.at !== null && Date.parse(hit.at) <= nowMs ? hit.at : null;
}

/**
 * #1884. Claude Code's FRIENDLY (non-JSON) auth-failure line, the shape a real
 * external tester was stuck on, 2026-09-02. Their pane, verbatim:
 *
 *   ● Please run /login · API Error: 401 OAuth access token has expired.
 *     Re-authenticate to continue.
 *
 * 🛑 THE JSON MARKERS ABOVE COULD NOT SEE THIS, AND IT RENDERED AS "Idle · it is
 * at rest and nothing is needed". `AUTH_ENVELOPE` keys on `"type":"error"`, and
 * this line has no JSON at all -- current Claude Code prints a human-readable
 * error, not the raw envelope #874 was captured from. So `authFailed` returned
 * null, `classify` fell through to idle, and the WORST possible label sat over a
 * blocked agent. (Every message alternative in AUTH_FRIENDLY_MESSAGE but #9031's two, from 2.1.332, is
 * byte-exact from Claude Code 2.1.258's own strings: `OAuth access token has
 * expired.`, `OAuth access token has been revoked.`, `OAuth access token is
 * invalid.`, `API Error: 401 Invalid API key`, `OAuth token revoked`,
 * `Login expired`, and `Your session has expired.` -- each paired in a real line
 * with a remedy directive, e.g. `... · Please run /login`.)
 *
 * 🔑 THE DISCRIMINATOR IS CO-OCCURRENCE ON ONE ROW: an auth MESSAGE together
 * with Claude Code's own REMEDY directive. This is the friendly-form analog of
 * the JSON path's "marker AND envelope on one row" (#1241). Prose about an auth
 * error carries the message but not the runner's remedy on the same line -- the
 * exact property that separated the four #1233 prose rows from a real screen.
 *
 * ⚠️ ONE RESIDUAL, PINNED not traded (the same trade as #1233's whole-payload
 * gap): a card or message that quotes the WHOLE friendly line verbatim -- both
 * message and remedy on one row -- still reads `auth_failed`. This card and its
 * discussion do exactly that, so an agent working #1884 can trip it. It is rare,
 * temporary, and -- crucially -- when the agent is also self-reporting it
 * surfaces as a CONFLICT (rule 3b), visible and recoverable, not the silent
 * false calm that stopped the tester. A missed dead token is worse than a rare false
 * pause; that trade is this file's oldest rule.
 */
const { AUTH_FRIENDLY_MESSAGE, AUTH_FRIENDLY_REMEDY } = require('./claudesignintext');   // #7369: shared; #9031 added two lines

/**
 * #3410. Claude Code's own on-screen text for a TRANSIENT network error --
 * the recoverable class, distinct from the auth failure above and from the
 * SSL/cert class below. BYTE-EXACT, pulled from the installed Claude Code
 * 2.1.280 bundle's error formatter (the `"Connection error."` switch on the
 * network error code): each phrase is a `case` return in that formatter.
 *
 *   ENOTFOUND / EAI_AGAIN / FailedToOpenSocket -> "Can't reach the API server
 *       — check your internet or DNS (ENOTFOUND)"
 *   ENETUNREACH / ENETDOWN / EHOSTUNREACH / EHOSTDOWN -> "No internet route — …"
 *   ECONNREFUSED / ConnectionRefused -> "… a firewall or proxy may be blocking it (…)"
 *   ECONNRESET / EPIPE / ECONNABORTED / ConnectionClosed / … -> "Connection dropped (…)"
 *   ERR_PROXY_TUNNEL -> "Couldn't connect through your proxy (…) — the proxy refused the tunnel: …"
 *   code undefined -> "Unable to connect to API. Check your internet connection"
 *   default coded -> "Unable to connect to API (CODE)"
 *   ETIMEDOUT -> "Request timed out. Check your internet connection and proxy settings"
 *
 * 📌 TWO OTHER FORMATTER OUTPUTS ARE DELIBERATELY NOT matched, so the exclusion
 * accounting is complete against what that error formatter can emit:
 *   - StreamSuspended -> "Connection lost while your computer was asleep": rendered
 *     EARLIER (not by this "Connection error." switch), a sleep/wake artifact with
 *     its OWN recovery path (the session resumes when the Mac wakes), not the
 *     DNS/network-down class #3410 targets. The self-heal nudge (PR 2b) would type a
 *     stray message into a session that resumes on its own.
 *   - StreamNoResponse -> "No response from API": the connection was MADE but no
 *     first byte arrived in the window. The network is not down and the connection
 *     is not lost -- it is a server-side hang, a different symptom from this state,
 *     so labelling it "Connection lost" would be wrong. Left UNKNOWN.
 * Both stay UNKNOWN today (status quo); each is a separate case with its own
 * recovery semantics if it ever proves to need surfacing, not this one.
 *
 * 🔑 KEYED ON SUBSTRINGS FREE OF TYPOGRAPHIC UNICODE so the match is immune to how
 * a capture renders U+2014 (em dash) AND U+2019 (curly apostrophe): the first arm
 * keys on "reach the API server", NOT "Can't reach …", because a straight ASCII
 * apostrophe in the pattern would silently miss a curly one the bundle might render
 * -- the identical fragility the em-dash avoidance guards against, and one a test
 * using the same author-typed apostrophe could not catch. Matched as a SUBSTRING per
 * row. Since #3410 PR 2b the row must be Claude Code's own column-0 "API Error:" row (see
 * connectionLostAtTail below), so the `●`/`⏺` bullet does not matter but the prefix does.
 *
 * 🛑 THE SSL/CERT CLASS IS DELIBERATELY EXCLUDED. Its lines are
 * `Unable to connect to API: SSL certificate …` (a COLON after "API"), which is
 * a CA-trust problem a restart cannot fix (NODE_EXTRA_CA_CERTS / a proxy CA is the
 * remedy, not reconnecting). The two "Unable to connect to API" arms here match
 * only the PERIOD form ("… API. Check your internet connection") and the PAREN
 * form ("… API (CODE)"), never the colon form -- so an SSL error never reads
 * connection_lost and never triggers the self-heal nudge (#3410 PR 2b).
 *
 * ⚠️ THE TRADE MOVED IN #3410 PR 2b, knowingly. Before it, any row containing the phrase
 * counted, so a message quoting it read connection_lost (a rare false pause, accepted as
 * better than a missed wedged agent). PR 2b's sweep TYPES into panes that read
 * connection_lost, so a false read now costs a message typed into a healthy agent. So only
 * Claude Code's own column-0 "API Error:" row counts, and only while nothing newer follows
 * it. The new residual runs the other way: an error drawn indented (for example under a
 * tool's `⎿`, which some older Claude Code builds may have done; every 2.1.281 capture
 * draws it at column 0) reads "Can't tell" instead of connection_lost. That fails safe for
 * the nudge, and reconcileReport's rule 3b still applies to what does match.
 *
 * 📌 SCOPE: CLAUDE CODE ONLY, DELIBERATELY. These are Claude Code's formatter
 * strings and the classify() rule that uses them lives in the Claude branch, so a
 * CODEX pane wedged on the same transient network error still reads UNKNOWN
 * ("Can't tell"). That gap is intentional for this PR: #3410 targets Claude Code
 * (Josh's report), Codex's on-screen vocabulary was not captured, and a Codex
 * WORKING read is already an unreliable signal (#2413). A Codex equivalent is a
 * separate change with its own captured strings, not a silent omission here.
 */
const CONNECTION_LOST_MESSAGE = /reach the API server|No internet route|a firewall or proxy may be blocking it|Connection dropped \(|connect through your proxy|Unable to connect to API\. Check your internet connection|Unable to connect to API \(|Request timed out\. Check your internet connection/i;

/* #3410 PR 2b: the connection error only counts while nothing newer follows it. Measured
   2026-09-24 (2.1.281): an agent nudged after the API came back answered at once ("⏺ PINEAPPLE"),
   but its old "⏺ API Error: …" line stayed on screen above the new turn, and the pane kept
   reading connection_lost (this rule sits above the idle footer rule), so a sweep would nudge an
   agent that had already recovered. So: take the LAST matching row, and if any agent-output row
   ("⏺ " or "● ", the bullets Claude Code puts on what the agent writes) comes after it, the line
   is stale and the rule does not fire. Prompt rows, footers and the status bar are not agent
   output, so a wedged pane (error, footer, empty prompt, status bar) still matches, whatever
   placeholder its prompt shows. Returns the evidence line, or null. */
// Column 0 on purpose: Claude Code draws its own error row at column 0 (every capture), while an
// agent's quoted line or a tool's output is indented. `^\s*` let those read connection_lost.
const API_ERROR_ROW = /^(?:[⏺●]\s+)?API Error:/u;
// How many indented continuation rows under an "API Error:" row are read as part of it. Claude Code
// breaks its own long message text; the longest network message (~140 characters, the proxy
// tunnel one) can take three rows on a narrow pane, so allow four.
const API_ERROR_CONTINUATION_ROWS = 4;
// How Claude Code's network messages END: an error code in parentheses, "Check your internet
// connection" (optionally "and proxy settings"), or the proxy-tunnel message's "allows this host".
// The joined error must end there. An agent's own reply that happens to start with "API Error:"
// is drawn the same way ("⏺ " at column 0) but goes on with prose, so it does not end on one of
// these. Residual: prose that itself ends on "(CODE)" still counts.
// The code is printed as the runtime gave it: Node's ECONNREFUSED style and Bun's mixed-case
// ConnectionRefused / FailedToOpenSocket / ConnectionClosed (read from Claude Code 2.1.282).
const API_ERROR_MESSAGE_END = /(?:\([A-Za-z][A-Za-z0-9_]*\)|internet connection(?: and proxy settings)?|allows this host)\.?$/;
function connectionLostAtTail(tail) {
  const rows = String(tail == null ? '' : tail).split('\n');
  let at = -1;
  let atJoined = '';
  // Only Claude Code's own error row counts ("⏺ API Error: …", or bare "API Error: …", at column 0
  // and ending the way its messages end), never the agent's prose quoting the same words: that would read connection_lost on a healthy agent,
  // and PR 2b's sweep types into panes that read connection_lost.
  // Claude Code breaks its own long error text onto indented continuation rows (not tmux soft
  // wraps, so capture-pane -J does not rejoin them), so the phrase is looked for on the error row
  // joined with the continuation rows under it.
  for (let i = 0; i < rows.length; i += 1) {
    if (!API_ERROR_ROW.test(rows[i])) continue;
    let joined = rows[i];
    for (let k = 1; k <= API_ERROR_CONTINUATION_ROWS && i + k < rows.length && /^\s{2,}\S/.test(rows[i + k]) && !/^\s*[⏺●❯›⎿✻]/.test(rows[i + k]); k += 1) {
      joined += ' ' + rows[i + k].trim();
    }
    if (CONNECTION_LOST_MESSAGE.test(joined) && API_ERROR_MESSAGE_END.test(joined.trim())) { at = i; atJoined = joined; }
  }
  if (at === -1) return null;
  // Newer content supersedes it: agent output, or any later Claude Code error row (bulleted or
  // bare), which means the current error is a different one.
  // A retry line after it (any shape, including ones RETRYING_LINES does not match, such as a
  // minutes countdown) also supersedes it: Claude Code is working on a newer attempt.
  // A person's input also supersedes it: a submitted prompt, which Claude Code echoes as a
  // "❯ text" row above the input box. That covers a person pressing Esc on the retry a nudge
  // started (the nudge's own echo is above the "Interrupted" row), so they are not nudged again.
  // The input box's own prompt row is the LAST prompt row, and text there is a draft or a
  // placeholder, not a submission.
  let lastPrompt = -1;
  for (let i = rows.length - 1; i > at; i -= 1) if (/^\s*[❯›>]\s/.test(rows[i]) || /^\s*[❯›>]\s*$/.test(rows[i])) { lastPrompt = i; break; }
  for (let i = at + 1; i < rows.length; i += 1) {
    if (/^\s*[⏺●]\s/.test(rows[i]) || API_ERROR_ROW.test(rows[i]) || /Retrying in\s+\d/.test(rows[i])) return null;
    if (i !== lastPrompt && /^\s*[❯›>]\s+\S/.test(rows[i])) return null;
  }
  // Evidence without the ⏺/● bullet, so the same error reads the same however it was drawn.
  // The whole message, continuation rows included, so the evidence shows what the screen says.
  const line = atJoined.replace(/^[⏺●]\s+/, '').replace(/\s+/g, ' ').trim();
  return line.length > 240 ? cutUnits(line, 240) + '…' : line;
}

/* #3410: Claude Code's live retry line, anchored at both ends:
   "✻ <error> · Retrying in 5s · attempt 4/10". Measured 2026-09-24 (2.1.281) in all 152
   retrying frames: always the ✻ glyph, always at column 0 (the glyph did not animate).
   Column 0 is required because agent prose continuation rows are indented. The class is
   WORKING_LINE's spinner frames WITHOUT `*`, since this anchor is plain text and a markdown
   "* " bullet ending in the suffix would otherwise match.
   NOT covered, deliberately: #874's "  └ Retrying in 30 seconds… (attempt 7/10)" layout. It was
   only ever seen under a 401 (which authFailed catches), never under a network error, and its
   persistence after the retries end is unmeasured; matching it anywhere in the tail let a stale
   row make a wedged pane read working (a false calm the self-heal would never act on). */
const RETRYING_LINES = [
  /^[·✢✳✶✻✽] .*·\s+Retrying in\s+\d+s\s+·\s+attempt\s+\d+\/\d+\s*$/u,
];

/* #369: the CURRENT mid-turn spinner line, keyed on structure. See the
   comment at its use site in classify(). Module-level like its sibling
   marker sets. Whitespace INSIDE the timer group is \s+ too, so a
   narrow pane wrapping anywhere in the line (gerund-to-paren, or between
   timer units) still classifies; probed at all three wrap points.
   🛑 THE FRAME CLASS IS MEASURED, NOT GUESSED, and it excludes ⏺ on
   purpose: that is the bullet Claude prefixes on every line the AGENT
   writes, so including it (an earlier draft did) turned any echoed
   "⏺ Waiting… (10s)" into a working verdict on a finished pane. */
const WORKING_LINE = /^\s*[·✢✳✶✻✽*] \S+…\s+\((?:\d+h\s+)?(?:\d+m\s+)?\d+s(?:\s*·|\))/mu;

/**
 * The OLD progress line's phrase, and it has to be inside the parentheses
 * the runners draw it in (#1243).
 *
 * 🛑 A SENTENCE CONTAINING THE PHRASE IS NOT A RUNNING TURN, AND THIS ONE FAILS
 * TOWARD CALM. Measured on two panes differing only in one clause, both with
 * the prompt footer on screen, which is what a real waiting agent looks like:
 *
 *   '⏺ Codex draws "(4s esc to interrupt)" the way Claude s older UI did.'
 *      -> working, "it is mid-task"
 *   '⏺ Codex draws its own progress line the way Claude s older UI did.'
 *      -> idle, "it is sitting at its prompt"
 *
 * The agent is waiting for the person and the board says it is busy. This rule
 * is tested above the footer rule, so it wins, and nobody goes to look at an
 * agent that is mid-task. Same shape as #880, arriving through the vocabulary
 * instead of through a missing marker.
 *
 * 🔑 EVERY OBSERVED INSTANCE IS PARENTHESISED, on both runners:
 *
 *   • Reconnecting... 4/5 (4s • esc to interrupt)   <- codex, captured live
 *   · Working (esc to interrupt)                    <- old Claude UI
 *
 * so the parens are structure that is already there rather than a rule imposed
 * on the runners. Prose carries the phrase bare in a sentence.
 *
 * ⚠️ THE RESIDUAL, PINNED AND NOT TRADED AWAY: prose that QUOTES the
 * parenthesised form still matches, the same residual #1233 and #1180 both
 * carry. Killing it would need the timer too, and the old Claude UI's own line
 * has no timer, so that would drop a real working pane.
 */
/* 🛑 NO CALLERS. Superseded by `INTERRUPT_LINE_LIVE` below (kosmos#2378) and kept
   only so this comment has somewhere to live: an unanchored match for the phrase
   anywhere in a 25-row tail is what read a QUOTED `esc to interrupt` as a live
   turn. Do not reintroduce a use of it. Verified dead: the only occurrences of
   this identifier are this definition and prose about it. */
const INTERRUPT_LINE = /\([^)]*esc to interrupt[^)]*\)/i;

/* #2378. The same phrase, required to sit on a row SHAPED like a live status row
   rather than merely to appear somewhere in the 25-row tail.

   🛑 THE DEFECT IT CLOSES: `INTERRUPT_LINE` is unanchored and was tested against
   the whole tail, so an ordinary sentence of transcript containing the phrase in
   parentheses read as a live turn. On this branch that also suppressed #1889's
   `backgroundWait`, so a person messaging a pane at its prompt was told their
   message would go unread. Measured: `he said (press esc to interrupt) earlier`
   forced `mid-task` with no turn in flight.

   🔑 WHY ROW SHAPE RATHER THAN PROXIMITY, WHICH IS WHAT #2378's RULING PROPOSED.
   The ruling's recipe was to bound both call sites to rows within composer reach,
   reusing `BACKGROUND_AGENT_WAIT_REACH`. Measured against the branch's own pinned
   fixture, THAT DOES NOT DISCRIMINATE: the quoted row sits 3 rows above the
   composer, well inside a reach of 8, and tightening the bound until it passes
   would be tuning the constant to one fixture. It also cannot work at all for the
   two real fixtures that reach this code (`CODEX_WORKING`, and `projects`'
   `WORKING_SCREEN`) because both are short panes with NO composer row.
   ⇒ Row shape separates them 7/7 where the current pattern gets 3 wrong, needs no
   new constant, and is independent of pane geometry. The ruling's DECISION (fix
   it, here, not on main) stands; only its mechanism changed, and #2378 says so.

   📌 GLYPH CLASS: `WORKING_LINE`'s, plus `•` for codex's progress line. INCLUDING
   `*`, and an earlier version of this comment excluded it while claiming to be
   "carrying `WORKING_LINE`'s own recorded reason across".
   🛑 THAT CITATION WAS INVERTED, WHICH IS WORSE THAN HAVING NO REASON AT ALL.
   `WORKING_LINE` KEEPS `*`, and says why: "`*` IS a real frame and also a markdown
   bullet; it stays in because an echoed line would need the ellipsis AND a live
   timer to slip through, and dropping it would misread every poll that samples
   that frame." I cited that paragraph as authority for doing the opposite of what
   it says, and a reviewer endorsed the change partly on the strength of the
   citation. A false citation reads as diligence; an absent one at least reads as
   a gap.
   ⇒ MEASURED CONSEQUENCE, and it is the exact inversion this module's own five-row
   table says must never happen: on a `*` frame a LIVE spinner stopped being
   recognised, so the flag survived and a person was told "it can pick this up now"
   about a pane whose turn is in flight and whose composer QUEUES. The spinner
   cycles, so that is roughly one capture in seven of any pane both mid-turn and
   holding a frozen wait row.
   ✅ AND RESTORING IT COSTS NOTHING FOR THE LIVE CASE, but `*` is ALSO the markdown
   bullet, so a real markdown bullet CAN carry the parenthesised phrase
   (`* running the tool (esc to interrupt) to cancel` matched, a false busy that
   drops backgroundWait). An earlier version of this comment claimed the paren
   requirement rejected bullets; it does not, and the old negative fixtures passed
   only incidentally (they put `(` right after `* `, eaten by `\S`). #2378 fix
   (Ice Cream Kitty, verified against every fixture): keep `*` but GATE it. Two
   arms below - the unambiguous glyphs `[·•✢✳✶✻✽]` are unchanged (no timer needed,
   so the old-UI timerless `· Working (esc to interrupt)` still matches), and the
   `*` arm adds `(?=\s*(?:\d+h\s+)?(?:\d+m\s+)?\d+s)` right after the `(` so a
   `*`-led row counts only when a live timer sits at the START of the interrupt
   parenthetical - the SAME shape WORKING_LINE anchors (`\((?:\d+h\s+)?...\d+s`),
   not merely "some \d+s somewhere in the paren" (that looser form read
   `* note (fixed in 5s, see esc to interrupt)` as live - a stray duration
   mention; found by challenge-loop review). A LIVE `*`-frame always carries the
   timer at the paren start; the only observed timerless live shape is the old-UI
   `·` one, on the untouched arm. Would change if a timerless `*`-led row is ever
   observed - none has been.
   📌 THE PHRASE IS `esc\s*to\s*interrupt`, not literal single spaces, so a hard
   wrap that splits it (`... esc\nto interrupt)`, joined with no separator by
   hasLiveInterruptLine) still matches - the false-calm the join otherwise left on
   a narrow pane (also found by review). `esctointerrupt` is not a real token, so
   the tolerance cannot over-match prose. */
const INTERRUPT_LINE_LIVE = /^\s*(?:[·•✢✳✶✻✽]\s*\S[^\n]*\([^)]*esc\s*to\s*interrupt[^)]*\)|\*\s*\S[^\n]*\((?=\s*(?:\d+h\s+)?(?:\d+m\s+)?\d+s)[^)]*esc\s*to\s*interrupt[^)]*\))/i;

/* #2378. True when the tail carries a LIVE interrupt line. Shared by both call
   sites (Claude and codex) so the two cannot drift apart.
   ⚠️ THAT SHARING IS NOT ITSELF COVERAGE, and an earlier version of this comment
   implied it was. Reverting ONLY the codex call site left the whole 5030-test
   suite byte-identical, so the two sites could have drifted with no signal. Both
   are pinned now.

   🛑 WRAP TOLERANCE, AND ITS ABSENCE WAS A REGRESSION AGAINST `origin/main`. Ink
   hard-wraps this row and `-J` does NOT rejoin what Ink split, which is the
   premise the sibling constants state repeatedly. Testing each row in isolation
   therefore missed a wrapped live line: measured, a hard-wrapped codex progress
   row read `working` on main and stopped doing so here. The codex arm is the
   serious one because it has only three checks and no `WORKING_LINE` beneath it,
   so a miss falls straight through to the FALSE CALM.

   🔑 THE JOIN IS GATED ON AN UNCLOSED PARENTHESIS, which is the structural trace a
   hard wrap INSIDE the group leaves on the first row. Joining unconditionally
   would read a settled spinner row plus a following prose row as one live line:
   `· Working (12s)` then `he said (esc to interrupt) yesterday` matches when
   joined and must not. Measured across ten shapes, the gate is right on nine.
   ⚠️ THE TENTH IS AN INHERENT AMBIGUITY, NOT A DEFECT I DECLINED TO FIX. A glyph
   row ending mid-parenthesis whose next row closes it and carries the phrase is
   BYTE-IDENTICAL to a genuine wrapped live spinner. No reader can separate them,
   so this resolves it as live, which is the direction that avoids the codex false
   calm. Recorded so nobody re-derives it as a bug.
   📌 KNOWN LIMIT: the join reconstructs a line split across exactly TWO physical
   rows (`rows[i] + rows[i+1]`). A live line hard-wrapped across THREE or more
   rows (a very long spinner/codex description on a narrow pane) is not rejoined
   and falls through undetected - the codex false-calm direction, same as the
   single-wrap this closed, but for a rarer shape. Stated as a boundary like the
   sibling wait-row constants, not left implicit; widen to an N-row join if such
   a shape is ever observed. */
function hasLiveInterruptLine(text) {
  const rows = String(text == null ? '' : text).split('\n');
  for (let i = 0; i < rows.length; i += 1) {
    if (INTERRUPT_LINE_LIVE.test(rows[i])) return true;
    if (i + 1 < rows.length && hasUnclosedParen(rows[i])
      && INTERRUPT_LINE_LIVE.test(rows[i] + rows[i + 1])) return true;
  }
  return false;
}

/* #2378. Joined with NO separator, the same rule the tail-joining above records:
   a wrap eats the character at the boundary, so any separator leaves a word no
   marker matches. */
function hasUnclosedParen(row) {
  const r = String(row == null ? '' : row);
  return (r.match(/\(/g) || []).length > (r.match(/\)/g) || []).length;
}

/* #1889. A no-timer shape `WORKING_LINE` cannot match:
     * ✻ Waiting for 1 background agent to finish
   (samples `*`-prefixed so this file does not match its own reader)

   🛑 IT IS NOT A MID-TURN LINE, AND CALLING IT ONE MISLEADS THE NEXT EDITOR. The
   vendor draws it from the TurnDuration component, in the slot that otherwise
   holds `Worked for 3m 12s` -- the row THIS MODULE treats as its canonical idle
   marker. The turn has ENDED; what is still running is the background agent, and
   the REPL is at its prompt accepting input.
   ⇒ `working` is still the right verdict, and more truthful than "it finished and
   is waiting for you", because the person cannot act on the result yet. But the
   state being asserted is "a background agent is running", not "this agent is
   mid-turn", and the two differ wherever that distinction matters.

   The vendor composes ONE line from two counters, background agents AND dynamic
   workflows, so `Waiting for 1 background agent and 2 dynamic workflows to
   finish` is a real render and the composed form must match. It does, through the
   `background agents?` phrase.

   🛑 A `dynamic workflows?` ALTERNATIVE WAS REMOVED, AND REMOVING IT IS THE FIX.
   With it, a WORKFLOW-ONLY wait matched and then could never be resolved: the
   resolution check below keys on the vendor's agent-completion notification, and
   nothing the reader knows about could resolve it, so such a pane read `working`
   forever: worse than the state this card set out to fix.

   🛑 AND MY FIRST REASON FOR DELETING IT WAS FALSE. I wrote that no workflow
   completion string exists in the bundle. Both `Dynamic workflow "${name}"
   completed` and `… failed: …` are there, and `local_workflow` tasks carry the
   same notification flag agent tasks do. A workflow arm PLUS its own resolution
   marker is buildable; I closed the question with a sentence one grep refutes.
   ⇒ The deletion stands on the RULE instead: I widened to that phrase from the
   render JSX with NO LIVE CAPTURE, which is exactly what the do-not-widen note
   below forbids. Give it back when someone captures a workflow-only wait, and add
   its completion marker in the same change. The composed form is unaffected; only
   the never-observed workflow-only render is given up.

   🛑 THE `$` IS LOAD-BEARING, BUT IT MUST ALLOW THE VENDOR'S ` · …` SUFFIXES.
   Without any anchor the pattern matches every sentence CONTAINING the phrase,
   including prose about this feature. With a BARE anchor it rejects real renders:
   the wait row is one Ink `<Text>` whose later children are ungated, so a budget
   readout (`· 45.2k / 100k (45%)`), its nudges, and a hidden-message count
   (`· 3 messages hidden (/focus to show)`) all append after `to finish`. Both
   were measured returning `idle`. So the tail is optional but must start with
   ` · `, which the vendor always uses as its separator and prose does not.
   📌 THE ENUMERATION ABOVE IS MISSING A FOURTH CHILD, AND IT IS HARMLESS -- said
   here rather than left for the next reader to find and doubt the rest. Beside
   the budget readout and the hidden-message count the row can append
   `` ` · ${WM} still running` ``, which is ` · `-prefixed like the others and so
   is inside the suffix group anyway. It also cannot co-occur with the wait text:
   its gate `Fw = tl && HM` is true exactly when the `Waiting for …` element is
   the one selected. Complete for this row; a clause, not a rewrite. */
/* (continued)
   🛑 SPACES ARE `\s*`. `capturePane` passes `-J`, which joins a wrapped row with
   NO separator, so a space on the wrap boundary is gone (#1234). All seven are
   optional; two of them were not, and that was a silent `idle` on a narrow pane.
   ⚠️ THAT COVERS ONE WRAP MODE, NOT BOTH, AND THE SIBLING COVERS THE OTHER. `-J`
   rejoins a tmux-wrapped row; it does NOT rejoin a row Ink itself hard-wrapped
   into two physical rows, which this `flexDirection="row" width="100%"` row does
   on a narrow pane. `WORKING_LINE` carries `m` and `\s+` precisely so it still
   matches across that; this reader is applied per row and cannot. Measured:
   a break before `workflows to finish` reads `idle`; a break after `to finish`
   still reads `working` because the suffix group absorbs it. Latent at 80
   columns (the base line tops out near 66 chars) and live the moment a pane is
   narrower or split -- the same latent-not-live caveat `capturePane` carries.
   🛑 THE GLYPH IS THE SINGLE LITERAL `✻`, NOT A CLASS. This row's glyph is a
   FIXED constant in the bundle (`iE="\u273B"`, drawn in its own `<Box
   minWidth={2}>` beside the text); it is NOT the rotating spinner. (U+273B IS a member of
   those frame arrays, which is why the sibling's class carries it; what differs
   is that THIS row draws it from a fixed constant rather than cycling.) An earlier version borrowed
   `WORKING_LINE`'s SEVEN-glyph class `[·✢✳✶✻✽*]`, which accepted the six shapes
   the vendor cannot draw here and opened six prose/quotation entry points for
   nothing. `*` in
   particular made an ordinary markdown bullet read as a working agent.
   📌 NO `m` FLAG -- BUT THAT IS NOT WHAT MAKES THIS PER-ROW, AND THE EARLIER
   VERSION OF THIS NOTE CLAIMED IT WAS. Per-row-ness comes from `backgroundAgentWait`
   splitting on `\n` and testing one row at a time; the flag is inert at the only
   call site, and ADDING `m` leaves the whole suite green. Worse, the stated
   mechanism is false in its own terms: `\s*` matches a newline, so even without
   `m` this pattern spans rows when the row is first in the input --
   `.test("✻\nWaiting for 1 background agent to finish")` returns TRUE (measured).
   ⇒ Keep the flag off, but do not rely on it for anything: if this constant is
   ever tested against a whole pane instead of a single row, the `\s*` is what
   will bite, and no flag setting prevents it. The rule that HOLDS is the split.
   🛑 DO NOT WIDEN TO A BARE `Waiting for …`. The bundle carries many such strings
   and they are NOT one state: permission, authorization, team lead approval and
   browser sign-in all mean BLOCKED ON A HUMAN, and reporting those as busy hides
   an agent that needs you. Widen only with a live capture of the shape you are
   widening to, and route human-blocked shapes to NEEDS_YOU.

   Count of `Waiting for …` strings, stated once with its command because it is
   extraction-dependent:
     grep -ao 'Waiting for [A-Za-z0-9 ._'\''-]\{0,60\}' <bundle> | sort -u  ->  25
   One of the 25 is a Zod `describe()` doc string rather than a screen.

   📌 A STATIC GREP COULD NOT HAVE FOUND THIS LINE: the counts are interpolated,
   so the literal is nowhere in the bundle. Found only by capturing a live pane.
   📌 The workflow counter is NOT handled: its arm was removed (see above). A
   composed `… N background agents and M dynamic workflows …` row still matches,
   through the agent phrase.
   📌 History, corrections, and the measurements behind every number above:
   `.claude/plans/panefixtures-1889.md`. */
/* kosmos#10775: the same matches as `^\s*✻\s*Waiting\s*for\s*.*background\s*agents?.*to\s*finish(?:\s*·[^\n]*)?\s*$`,
   read in one pass. That form let two `.*` runs compete for every agent phrase, so a row repeating it cost the square of
   its length. Here the phrase it uses is the FIRST one with no line end inside it, or else the one whose blanks hold
   the row's first line end (the only other the old form could reach: a later phrase lies past a line end that `.*`
   cannot cross). Checked against the old pattern on 38 million strings of up to 8 tokens (review 3's alphabet) and
   16 million more in review 4, 0 differ; the test repeats a five-token walk. Rows reach it split on \n (backgroundAgentWait). */
const BACKGROUND_AGENT_WAIT =
  /^\s*✻\s*Waiting\s*for(?:\s*[\n\r\u2028\u2029])?(?:(?:(?!background[^\S\n\r\u2028\u2029]*agents?).)*background[^\S\n\r\u2028\u2029]*agents?|[^\n\r\u2028\u2029]*background[^\S\n\r\u2028\u2029]*[\n\r\u2028\u2029]\s*agents?).*to\s*finish(?:\s*·[^\n]*)?\s*$/u;

/* #1889. How far above the COMPOSER ROW the wait line may sit and still be the
   live status line rather than a quotation.

   🛑 WITHOUT THIS THE READER IS A QUOTABLE LITERAL THAT FAILS TOWARD SILENCE.
   Unlike `WORKING_LINE` (which needs a live, changing timer) this line is static
   text, so an agent displaying a document that quotes it verbatim would classify
   `working` while sitting idle at its prompt.
   🛑 DO NOT ASSERT A COUNT HERE. THIS SENTENCE HAS NOW ROTTED TWICE, IN OPPOSITE
   DIRECTIONS, AND EACH TIME IT WAS TRUE WHEN WRITTEN.
     v1 cited the plan as a measured example of a self-match. True under the old
        seven-glyph class; false once the class narrowed.
     v2 said "zero rows in this file, the test or the plan match". True when the
        class narrowed; FALSE again once `\s*` wrap-joining widened the matcher,
        which put two rows of the plan back in scope with nothing to signal it.
   ⇒ It is a count over a MOVING TARGET (this repo's own files) taken with a MOVING
   INSTRUMENT (this regex). Either one changing falsifies it, and the reassuring
   direction is the dangerous one: it tells the next reader the self-match hazard
   is closed.
   ✅ SO THE CONVENTION REPLACES THE COUNT: any sample of this row written into
   this repo gets a `*` prefix so it cannot match, and the check is one command
   rather than a sentence to trust:

     node -e 'const re=/<this constant>/u; ...split by line, print matches'
     with a positive control (`    ✻ Waiting for 2 background agents to finish`)
     and a negative one (`  x Waiting for 2 background agents to finish`)

   ⭐ A sentence that reports a measurement of the repo it lives in cannot stay
   true, because editing the repo is the normal case. State the convention and the
   check; let the reader run it.

   🛑 ANCHORED TO THE COMPOSER, NOT TO THE LAST ROW, AND THE FIRST VERSION HAD
   THIS WRONG IN THE QUIET DIRECTION. Measuring from the screen's last non-empty
   row puts the budget at the mercy of the FOOTER, and the footer grows by one
   `◯ …` row per background agent -- the very quantity this line reports. At
   reach 16 a pane with 9 background agents pushes the line out of budget and the
   reader returns `idle`: it would go quiet at exactly the busiest case, and the
   line it failed to read would have said "Waiting for 9 background agents to
   finish".
   ⇒ The stable anchor is the COMPOSER ROW (`❯`), because everything variable --
   subagent rows, the status line, the hint line -- is drawn BELOW it, while this
   status line is always drawn just above it.
   MEASURED live on 2.1.258: live instances sit 3 to 5 rows above the composer,
   the spread coming from optional rows the vendor inserts (a notification row, a
   tip block). A 7 and a 13 were also observed, both on panes whose wait had
   already RESOLVED, so they are not evidence about the live case and 12 is not
   fitted to them.
   ⚠️ 8 IS THE EXACT LOWER EDGE, NOT A VALUE WITH SLACK BELOW IT. Swept: the
   suite is green only for [8, 14] and reds at 7 and below and at 15 and above.
   An earlier version of this note claimed a green band of [3, 18] and called the
   headroom deliberate slack; both halves were wrong, and the direction of the
   error was reassuring.
   📌 Both directions are pinned by distance fixtures: a live row 7 rows above the
   composer must read `working`, one 14 rows above must not. Measured: 2 and 6 are
   too tight, 18 and 40 too loose. A mid-document
   quotation measured 114 from the end.
   ⚠️ It BOUNDS the quotation residual rather than removing it: a document quoting
   the line within reach of a composer row still matches.
   📌 NOT the same quantity as `TRUST_PROMPT_REACH` (12), which counts rows BELOW
   its marker on a different axis. They are not calibrated together and should not
   be read as a pair. */
const BACKGROUND_AGENT_WAIT_REACH = 8;

/* #1889. A completed background agent, drawn into the transcript:
   *   ⏺ Agent "Blind review" finished · 5m 19s
   If one sits BETWEEN the wait row and the composer, the wait it describes is
   over, whatever the row still says.

   🛑 TWO NOTIFICATION SITES, NOT ONE. `enqueueAgentNotification` writes
   `Agent "x" finished | failed: … | was stopped | stopped at its N-turn limit`.
   The `/kill-agents` chord writes a DIFFERENT shape from a different call site:
   `Background agent "x" was stopped by the user.` and, plural,
   `N background agents were stopped by the user: …`. Neither begins `Agent "`,
   so an earlier version of this pattern missed both and a pane whose agents had
   been KILLED kept reading `working` for as long as the frozen wait row stayed in
   reach. Enumerating one call site and calling it the wording is the same mistake
   as enumerating one `◯` source and calling it liveness.

   🛑 A THIRD SITE ON THE SAME KILL PATH. The `agents_killed` subtype renders
   `⏺ All background agents stopped` (bullet + dimmed text), produced by the
   zero-survivors arm of the SAME handler that also produces the two
   `was stopped by the user` wordings above, so it ACCOMPANIES them rather than
   replacing them. `All …` cannot match a pattern that
   expects a count or `Background` after the bullet, so it was missed. Verified in
   2.1.258 AND 2.1.259.
   ⚠️ AND IT IS THE WORST PLACE TO MISS ONE: after an interrupt nothing further is
   drawn, so the frozen wait row never leaves reach and the pane reads `working`
   FOREVER on an agent sitting free at its prompt.
   ⇒ Three enumerations of this family, three misses. Treat the set as open.

   📌 THE `Remote task "` PREFIX IS NOT A RISK, RESOLVED RATHER THAN CARRIED. A
   task reaches `pendingBackgroundAgentCount` only through a guard requiring
   `type === "local_agent"`, and remote tasks are registered as `remote_agent`, so
   one can never appear in this count and its notification can never need
   matching. Recorded as closed rather than left as a standing worry.
   ⚠️ THE SET IS STILL NOT PROVABLY CLOSED, though. There is a SECOND, currently
   dead renderer that would draw these rows with a different glyph entirely
   (`∷ All background agents stopped`); its gate returns false in 2.1.258, so the
   "verified in 2.1.258 and 2.1.259" above covers the legacy renderer ONLY. If
   that path is ever enabled, every wording here stops matching at once.

   ✅ TWO LIMITS RECORDED HERE ARE NOW CLOSED, AND THEY ARE LEFT WRITTEN DOWN
   RATHER THAN DELETED because the reason they closed is the useful part. Both
   were true, and marked "(measured)", against the PRE-NARROWING pattern:
     `⏺ Agent(Investigate the failed CI run)`            the tool-header row
     `⏺ Agent work finished for the day, still one more running`   narration
   Both resolved a live wait. Neither does now: every arm requires `Agent\s+"`,
   and a tool header has no space and no quote, while narration almost never
   puts a quoted name straight after the bullet. Re-measured against the shipped
   pattern: both false.
   ⚠️ THEY WERE CLOSED AS A SIDE EFFECT, NOT ON PURPOSE. The narrowing was aimed
   at the collapsed Task-group header; these two fell out of it. So do not read
   this as the class being solved: the shape that separates a notification from
   narration is still just "a quoted name after a bullet", and any future
   widening reopens both at once. That is why they stay on the page.

   ⚠️ KNOWN LIMIT, SAME CLASS AS THE WAIT MATCHER'S: no wrap tolerance. Ink
   hard-wraps this row too, and `-J` does not rejoin what Ink already split, so a
   long agent description can push `finished · 5m 19s` onto a second physical row
   carrying neither the bullet nor `Agent`. Both halves then fail and the wait is
   never resolved: `working` on a finished agent. Not fixed here because the
   halves cannot be rejoined from one row, and recorded rather than left to be
   rediscovered.

   🔑 WHY A RESOLVED WAIT ROW PERSISTS AT ALL, which is the premise this check
   rests on. In the bundle the count is read as `let al = NZ ? …pendingBackground
   AgentCount ?? 0 : 0`, where `NZ` comes from `let [UZ] = d(SD)` -- `useState`
   with the setter DISCARDED. So it is computed once at mount and never
   recomputed, and the count is a frozen property of the transcript message. The
   row therefore does NOT stop rendering when the wait ends: it is a frozen
   transcript row that outlives its own wait, and the completion notification is
   appended below it, in exactly the span this check scans. An earlier version of
   this comment argued from a single observed pane; this is the mechanism.

   🛑 THIS REPLACED A `◯`-BASED LIVENESS GATE THAT COULD NOT WORK. Three rounds
   went into enumerating `◯` sources (a live task row, the collapsed
   `◯ N idle agents` summary, a selected `❯ ◯` row, a nested `└ ◯` row, a plugin
   list, a composer with one typed into it) before the ceiling showed up: EVERY
   footer row draws `figures.circle`, and run state is carried in the row's
   COLOUR (`wge = WL(task) ? undefined : Yge(status)`). `capturePane` passes
   `-p -J` and no `-e`, so colour is stripped before this module sees the text.
   The glyph carries NO run-state information, and the gate accepted completed,
   failed, idle, parked and header rows as proof of life. It was not
   under-enumerated; it was unsound, and each round patched one more source of a
   signal that never existed.
   ⇒ Replaced by two things that survive colour-stripping: this positive
   completion marker, and the reach above. */
/* 🛑 IT MUST NOT MATCH THE COLLAPSED TASK-GROUP HEADER, WHICH IS A
   DIFFERENT ROW WITH THE SAME WORDS. The vendor renders a resolved Task group as
   `${l.length} ${L ? L + " agents" : "agents"} finished`, where
   `L = allSameType && type !== "Agent" ? type : null`. So a group of SYNCHRONOUS
   subagents whose types differ, or whose type is the literal `Agent`, draws the
   bare row `⏺ 3 agents finished` -- and an earlier version of this pattern
   matched it through the `\d+\s+` arm, resolving a LIVE background wait on the
   completion of subagents that were never part of it. Measured on the shipped
   code: a pane holding a live wait row plus that header returned `idle`.
   ⭐ Its sibling `⏺ 2 general-purpose agents finished` did NOT match, so two
   spellings of one row behaved oppositely -- the tell that the arm was keyed on
   an accident of wording rather than on the row.
   ⇒ Every arm below now requires something the group header cannot carry: the
   quoted agent NAME that `enqueueAgentNotification` writes
   (`Agent "` + name + `" ` + outcome), or the literal word `background` in the
   two kill-path banners.

   ⚠️ WHAT THIS GIVES UP, STATED RATHER THAN GLOSSED. `O = M.every(a => a.isAsync)`
   selects the `launched` wording, so `N agents finished` is drawn when a
   fully-resolved group is NOT all-async -- which includes a MIXED group holding a
   real background agent. Narrowing therefore trades a false CALM (idle while an
   agent runs) for a possible MISS (working after a mixed group finished), and the
   miss is the direction this module already commits to everywhere else. The
   per-agent notification is a separate render site and still resolves those,
   so the loss is bounded by panes where the header is the only line drawn. */
/* 📌 THE NAME CLASS IS `[^\n]*`, NOT `[^"\n]*`, AND THE DIFFERENCE IS REAL.
   Agent descriptions are MODEL-SUPPLIED, so a name containing a quote is a
   thing that happens: `⏺ Agent "fix the "foo" bug" finished · 1m` could not
   match a class that stops at the first inner quote, and the wait stayed live
   on a finished agent. Greedy to the LAST quote before the verb instead. The
   line-start bullet and the trailing verb list still carry the discrimination;
   the quotes only have to bracket a name, and they no longer have to be the
   only two on the row. */
/* 🛑 EVERY SPACE IS `\s*` HERE AND IN THE BANNER BELOW, FOR THE SAME REASON THE
   WAIT MATCHER USES IT: `capture-pane -J` joins a wrapped row with NO separator.
   These two constants spelled them `\s+` for four rounds after the matcher was
   widened, so THE SAME JOIN THE MATCHER WAS WIDENED TO ACCEPT SILENTLY DISARMED
   RESOLUTION. Measured, with intact rows as controls returning `idle`:
     `⏺ Agent"a" finished`            -> working on a FINISHED agent
     `⏺ Agent "a"finished`            -> working on a FINISHED agent
     `⏺ Allbackground agents stopped` -> working FOREVER after an interrupt
     `⏺ All background agentsstopped` -> same
   ⚠️ REACHABILITY IS HIGHER HERE THAN ON THE WAIT ROW, not lower. These rows carry
   a MODEL-SUPPLIED description, and the plural banner interpolates every one of
   them, so they are the widest rows on screen and the likeliest to wrap.
   ✅ The relaxation costs the narrowing nothing: what excludes the tool header
   `⏺ Agent(Investigate …)` and the group header `⏺ 3 agents finished` is the
   REQUIRED QUOTED NAME and the literal `background`, never the space.
   ⭐ FOURTH ROUND RUNNING THAT A FIX LEFT ITS NEIGHBOUR UNFIXED. The premise is a
   property of the TEXT, so it belongs to every regex that reads that text. When
   one constant's assumption changes, list the others reading the same row and
   change them in the same commit or state why not. */
const AGENT_FINISHED_LINE =
  /^\s*[⏺●]\s*(?:Agent|[Bb]ackground\s*agent)\s*"[^\n]*"\s*(?:finished|failed\b|was\s*stopped|stopped\s*at\s*its)/mu;

/* #1889. The two rows that end EVERY background agent at once, so they resolve a
   wait whatever its count. Kept separate from `AGENT_FINISHED_LINE` above because
   that one is now COUNTED and these must not be: a single `All background agents
   stopped` clears a wait on nine, and counting it as one occurrence would leave
   eight phantom agents keeping a dead pane `working` forever -- the interrupt case,
   which is the worst place to be wrong, since after an interrupt nothing further
   is drawn and the frozen wait row never leaves reach. */
const AGENT_WAIT_CLEARED_BANNER =
  /^\s*[⏺●]\s*(?:All\s*background\s*agents\s*stopped\b|\d+\s*background\s*agents?\s*(?:was|were)\s*stopped\b)/mu;

/* #1889. How many agents a wait row is waiting ON, read off the row itself.
   Returns 1 when no count can be read, which is the pre-existing behaviour: one
   completion resolves the wait. */
/* 📌 ZERO IS NOT A STATE THIS CAN SEE, so the fallback is about an UNREADABLE row,
   never about a drained one. `F1n` emits `pendingBackgroundAgentCount: k>0?k:void 0`
   on the live branch and `void 0` on the drained branch, so the vendor never
   constructs the value `0` (verified verbatim). And at zero the row renders no
   counter at all: `HM=al>0||ll>0` selects the plain duration row, and `nl=al>0&&…`
   means the counter child is `false` rather than an element, so `Waiting for` and
   `background agents` cannot both appear. Nothing to guard; recorded so the next
   reader does not go looking for a "waiting for 0" case that cannot render.
   ✅ THE PROOF IS STRUCTURAL, NOT A SAMPLE. `BACKGROUND_AGENT_WAIT` needs three
   tokens on one row: `Waiting`, `background agents?`, and `to finish`. At a zero
   count the render can emit NONE of them -- the first and third live only inside
   the `jw` element, which is selected only when `HM` is true, and the second lives
   only inside `nl`, which at zero is the boolean `false` rather than an element.
   A drained row cannot carry the phrase whatever else is appended to it.
   📌 A 48-shape sweep of the drained render (8 verbs crossed with the suffix
   forms) matched 0, with a live wait row as the passing positive control. That is
   CORROBORATION, not the argument: the suffix space is composite and 48 samples
   it rather than enumerating it. The structural reading is what holds.
   🔑 SO THE ONE THING TO RE-CHECK AT A VERSION BUMP IS NOT THE SUFFIXES. If this
   ever regresses it will be because a counter child STOPPED BEING GATED ON `> 0`,
   which is a two-line read of the `al`/`nl`/`HM` block. Re-running a shape sweep
   would look like diligence and would be checking the wrong thing. */
function backgroundAgentWaitCount(row) {
  /* 🛑 `\s*`, NOT `\s+`, AND NO `\b` -- THIS REGEX MUST MAKE THE SAME WRAP
     ASSUMPTION AS `BACKGROUND_AGENT_WAIT` OR IT SILENTLY DEGRADES N TO 1.
     That matcher spells every space `\s*` because `capture-pane -J` joins a
     wrapped row with NO separator, and the branch asserts those joins as real
     renders. This one used `\s+`, so on exactly the rows the matcher was widened
     to accept the count fell through to the unreadable-row fallback of 1 and ONE
     completion resolved a wait on N -- the iteration-20 false calm restored, in
     the wrap mode the module already treats as live. Measured on the shipped
     code, each of these reading `working` alone and `idle` with one completion
     below it:
       `✻ Waiting for 2 backgroundagents to finish`
       `✻ Waiting for 2background agents to finish`
       `✻ Waiting for 3 background agentsto finish`   (2 running agents hidden)
     The `\b` goes for the same reason: `agentsto` has no word boundary after
     `agents`, so keeping it would leave the third shape broken.
     ⭐ TWO REGEXES READING ONE ROW MUST SHARE ITS WHITESPACE PREMISE. Neither was
     wrong alone; nothing tested them TOGETHER, because the wrap fixtures assert
     only `.state` on a wait with no completions and the count fixtures use
     unwrapped rows. The crossing row is in `status.test.js` now. */
  const hit = /(\d+)\s*background\s*agents?/u.exec(String(row == null ? '' : row));
  if (hit === null) return 1;
  const n = Number(hit[1]);
  /* 📌 THIS IS NOT A GUARD AND IS NOT LABELLED AS ONE. `(\d+)` cannot produce a
     negative, and the vendor cannot render a zero counter (see the note above),
     so `n > 0` is unreachable in any real render -- perturbing this whole line to
     `return n` leaves the suite green. `isFinite` is reachable only above ~309
     digits, where `Number` overflows to Infinity, which is not a screen anybody
     will see either. Kept because it costs nothing and keeps the function total
     for any caller; written down because an unreachable expression that LOOKS
     like a guard is worse than no expression -- it tells the next reader this
     input is checked when nothing here checks it. */
  return Number.isFinite(n) && n > 0 ? n : 1;
}

/* #1889. The evidence line, trimmed to this module's 240-char screen convention.
   Factored because there are now TWO return paths that produce it, and a second
   inline copy is exactly how one of them quietly stops matching the other. */
function trimWaitEvidence(row) {
  const line = String(row == null ? '' : row).trim();
  return line.length > 240 ? cutUnits(line, 240) + '…' : line;
}

/**
 * The live background-agent wait line, or null.
 *
 * Returns the LINE, not a boolean, so the caller can show what it saw -- the
 * same "evidence, not a paraphrase" rule the rate-limit and trust readers use.
 */
function backgroundAgentWait(text) {
  const rows = String(text == null ? '' : text).split('\n');
  for (let i = 0; i < rows.length; i += 1) {
    if (!BACKGROUND_AGENT_WAIT.test(rows[i])) continue;
    /* The composer row below this line, if there is one. A live status line is
       drawn immediately above the composer; a quotation scrolled up the screen
       is not. With no composer on screen (a dialog replaces it) this returns
       null: a MISS, never a false calm. An earlier version of this sentence
       described a fallback to the last non-empty row; that fallback was removed
       and the sentence was not, so it described the opposite of the code.
       ⚠️ The last-non-empty-row bookkeeping went with it: a whitespace-only row
       can never match the composer pattern, so bounding the scan at it and at
       rows.length were the same scan. Both perturbations were green. */
    /* 🛑 THE LAST `❯`, NOT THE FIRST. The composer is the BOTTOM prompt row, so
       taking the first one below the wait line anchors on any `❯` that happens to
       be in the transcript -- a quoted shell prompt, a pasted terminal session, a
       selector row. Measured with the first-match version: a RESOLVED wait plus a
       quoted `❯` plus a plugin-list `◯` classified `working`, which is exactly the
       finished-agent false calm the liveness gate exists to close, reopened by one
       quoted glyph. Removing the `break` fixes it, and it now has a test row
       whose fixture makes the two anchor choices DIVERGE -- an earlier fixture
       had them agree, so it discriminated nothing.
       🛑 THE EXCLUSION MUST COVER EVERY FOOTER ICON, NOT JUST `◯`. The vendor
       draws a focused footer row as pointer-then-icon with NO space between them
       (`Zp = Rs ? "\u276F" : " "`, children `[Zp, Vp, "  "]`, so the two spaces
       come AFTER the icon; this sentence claimed a separator the bundle does not
       draw, and it had already been corrected once in the other direction). The
       exclusion below spells the gap `*` and so covers both readings, which is
       why nothing broke -- but a sentence that misdescribes the render is how the
       next narrowing gets made confidently and wrongly. It carries that row's icon, and
       the icon is `⏺` (macOS) or `●` for the VIEWED row rather than the main one,
       so `❯ ⏺ main` is a real focused row. Keying on `◯` alone let it become the
       anchor. Residual, named rather than left to be rediscovered: a composer
       whose TYPED TEXT BEGINS with an icon (`❯ ● is the icon`) is still
       disqualified and the pane reads idle. Inherent ambiguity, a miss not a
       false calm, and not worth a heuristic.
       An earlier version of this note wrote the shape without its
       separating space and called `⏺` the main row's icon; both were wrong.
       🛑 AND IT MUST ALLOW THE TREE CONNECTOR. A nested task row is drawn as
       pointer, then `indent + (├|└) + " "`, then the icon, so a focused depth>0
       row reads `❯ └ ◯ general-purpose …`. The class also carries `─`, which the
       bundle does not draw in this connector but which THIS MODULE treats as a
       connector character in eight other prefix-stripping sites: a wrong guess
       here silently turns the feature off, so it follows the module's own
       convention rather than the narrower reading. Keying on `❯` + icon alone let that
       row become the anchor, which pushed the wait row out of reach and turned
       the whole feature OFF on a live pane. This comment already NAMED the nested
       row two paragraphs up while its guard did not cover it: an enumerated shape
       whose guard was never extended. */
    let anchor = -1;
    for (let j = i + 1; j < rows.length; j += 1) {
      /* 🛑 `❯` IS NOT UNIQUE TO THE COMPOSER. The task footer draws its selected
         or hovered row as `figures.pointer + " "` then `figures.circle`, i.e.
         `❯ ◯ general-purpose …`, so a selected background-agent row would become
         the anchor and cut the liveness slice ABOVE the very rows it needs.
         Measured: selected -> `idle`, unselected -> `working` on the same
         fixture. A miss rather than a false calm, but it falsifies the premise
         that everything variable is drawn below the anchor. A composer row never
         carries `◯`. */
      /* Only the FOOTER shape `❯ ◯ …` is disqualified, not any row containing a
         circle. Testing the whole row disqualified a genuine composer whose TYPED
         TEXT held a `◯` -- and an agent working on this reader is exactly who
         types one. Measured: the real composer was skipped, the anchor fell back
         to a quoted `❯` above it, and prose then satisfied liveness. */
      if (/^\s*❯/.test(rows[j]) && !/^\s*❯[\s│├└─]*[◯⏺●]/.test(rows[j])) anchor = j;
    }
    /* No composer row found -> return null. A MISS, never a false calm, pinned by
       its own row.
       📌 "A MISS" HERE MEANS FALLING THROUGH TO `idle`, which this module itself
       calls the false calm nobody investigates. It is no worse than `origin/main`,
       which returns `idle` on these panes too, but it is not free: reach and
       anchor misses are silent, not safe.
       ⚠️ THE POPULATION IS WIDER THAN "A DIALOG REPLACED IT". The vendor composes
       the prompt as `prefix: qe ? "!" : N.pointer`, so BASH MODE draws `!` and one
       state draws no prefix at all. On those ordinary screens this reader simply
       declines. Recorded rather than fixed: keying on `!` as well needs a live
       capture of a bash-mode pane mid-wait, which nobody has. */
    if (anchor === -1) return null;
    if (anchor - i > BACKGROUND_AGENT_WAIT_REACH) continue;
    /* A completed-agent line between the row and the composer means THIS wait is
       over, whatever the row still says.
       🛑 `continue`, NOT `return null`. Returning here let a stale row
       short-circuit the scan so the live row below was never examined: measured
       `idle` on a pane with a running agent. The sibling reach check above
       already continues; this was an asymmetry, not a decision.
       📌 THE PREMISE, CORRECTED, AND IT USED TO OVERSTATE THE CASE. This comment
       said a pane "draws a new wait row each time one finishes". The bundle does
       not support that. `B_t` (the turn_duration constructor) has three call
       sites and only one can leave a stale row:
         CITED BY CONTENT, NOT BY BYTE OFFSET: offsets move with every build and
         are worthless to the next reader. Grep the quoted strings instead.
         · TURN END  APPENDS, does not remove the previous row.
           `updater: nn => [...nn, B_t(...)]`, both pending counts passed.
         · PARK ON KEEPALIVE  REPLACES. Find it by `parked on keepalive`; the
           expression above it reads
             filter((pr)=>!(pr.type==="system"&&pr.subtype==="turn_duration"))
           so it strips EVERY prior turn_duration before appending, recomputing
           the count live from `keepaliveReasons`. That path leaves exactly one
           current row, and passes `dr||void 0`, so a zero count goes as undefined.
         · SWARM END  `_deferSwarmDuration`, called INSTEAD of turn-end whenever a
           task is still running. Three args, so both pending counts are undefined:
           a DURATION row with no wait text at all.
       ⇒ What is true: a new row is appended at every TURN END and the previous
       one is not removed, so the screen CAN hold a stale row above a live one.
       ⇒ And what it is not: NO site appends a row per completion. An agent
       finishing draws a new row only if it makes the parent run and end a turn.
       A parent parked at its prompt keeps ONE frozen row while completions pile
       up beneath it, which is the ordinary case, not an edge case.
       ⚠️ The vendor writes four outcomes, not one -- `finished`, `failed: …`,
       `was stopped`, `stopped at its N-turn limit` -- and draws the bullet as
       `⏺` on macOS and `●` elsewhere. Keying on `finished` and `⏺` alone left
       three wordings and every non-macOS host reading `working` on a dead
       agent, which is worse than `origin/main`. */
    /* 🛑 ONE COMPLETION DOES NOT END A WAIT ON N. The row is frozen at its mount
       count (see the useState note above), so on a pane waiting for 2 a single
       `⏺ Agent "a" finished` used to resolve it and the SECOND agent read `idle`
       while it ran -- a false calm that grows with N, and the exact direction
       this card exists to close.
       ⇒ Count the per-agent completions in the span and require the row's own
       count. The two global banners are exempt and resolve any N.
       🔑 AND THE COUNT IS THE RIGHT POPULATION BY CONSTRUCTION, NOT AN
       APPROXIMATION OF IT. The count on the row is built by
         function gje({tasks:l,queuedCommands:p=[]})
       which counts a task when `M.status==="running"||Fs(M.status)&&!M.notified`
       and admits it to the AGENT set only when `GE(M)&&M.isBackgrounded`.
       🛑 GREP THAT FULL SIGNATURE, NEVER THE BARE NAME. There are TWO functions
       called `gje` in the 2.1.258 bundle and the FIRST is an unrelated string
       helper (`e.replace(S6t,"\n")`). Probing `function gje` and taking the first
       hit dumps the wrong function and reads as a clean REFUTATION of this whole
       paragraph -- which is what happened to me while checking it. Measured: two
       definitions, the counter is the second.
       ⭐ A minified symbol is not unique, so a name-keyed probe into a bundle can
       produce a confident FALSE NEGATIVE about code that is sitting right there.
       So an
       already-NOTIFIED agent has left the count, and its notification row sits
       ABOVE the wait row; every agent still inside the count draws its
       notification BELOW it. That is exactly the population this scan measures:
       completions between the row and the composer, against the row's own N.
       ⇒ This was originally justified only as "safe under both branches of a fact
       I could not measure" -- true, but weaker, and it is worth keeping the
       distinction: that argument makes a change SAFE, this one makes it RIGHT. */
    const span = rows.slice(i + 1, anchor);
    /* 🛑 A COMPOSED WAIT IS NOT RESOLVED BY AGENT COMPLETIONS ALONE. The row can
       read `Waiting for 1 background agent and 3 dynamic workflows to finish`, and
       the branch asserts that shape as WORKING. But the count below reads only the
       AGENT counter and the completions below count only agent lines, so the
       single agent finishing used to clear the whole row: measured `idle` with
       three workflows still running. A false calm, not a miss.
       ⇒ DECLINE rather than guess. The bundle does carry `Dynamic workflow "x"
       completed`, but this branch's own rule is to widen only on a live capture of
       the shape being widened to, and I have no capture of a workflow completion.
       Resolving on a marker I have not seen rendered would be the same mistake in
       the other direction. So a composed row stays `working` until it leaves
       reach, which is the accepted direction and is bounded by the reach itself.
       📌 If someone captures a real workflow-completion row, the fix is to count
       it against the workflow counter here, not to delete this check.
       🛑 THIS MUST PRECEDE THE CLEARED-BANNER CHECK BELOW. The banner reads
       `⏺ All background AGENTS stopped` - it speaks to the AGENT half only. Ordered
       after the banner, it never ran on a composed row and the agents-banner
       cleared the whole wait, workflows and all: the SAME false calm this guard
       exists to prevent, reintroduced one branch over (found by challenge-loop
       review). Declining first keeps a composed wait WORKING until reach, even
       under the agents-stopped banner. A NON-composed row is unaffected - this
       test is false for it, so it falls through to the banner as before. */
    if (/\d+\s*dynamic\s*workflows?/u.test(rows[i])) return trimWaitEvidence(rows[i]);
    /* 🛑 `continue`, NOT `return null`, HERE TOO. A banner clears the row it sits
       under; it does not end the scan. A pane can hold a banner-cleared STALE row
       above a LIVE one, and returning here reads `idle` on the running agent
       below. Same shape as the count check's own asymmetry one branch over -- and
       splitting the two arms into separate constants is exactly what left this
       one unpinned while its sibling was tested. Fixture in `status.test.js`. */
    if (span.some((r) => AGENT_WAIT_CLEARED_BANNER.test(r))) continue;
    const done = span.reduce((n, r) => n + (AGENT_FINISHED_LINE.test(r) ? 1 : 0), 0);
    if (done >= backgroundAgentWaitCount(rows[i])) continue;
    return trimWaitEvidence(rows[i]);
  }
  return null;
}

/**
 * The first line of `text` that any of `markers` matches, or null.
 *
 * ⚠️ RETURNS THE LINE, NOT A BOOLEAN, so a caller can show what it saw rather
 * than assert what it concluded. Trimmed of the tree-drawing glyphs Claude Code
 * prefixes its own notices with, and capped: pane text is arbitrary and this is
 * on its way to a person's screen.
 */
function matchedLine(text, markers) {
  const lines = String(text == null ? '' : text).split('\n');
  for (const raw of lines) {
    if (!markers.some((re) => re.test(raw))) continue;
    /* #887: the class must also cover the two PROMPT glyphs, Claude Code's
       ❯ (U+276F) and Codex's › (U+203A), or evidence captured from the line
       the prompt prefixes renders as "❯ 401 {...}" on a person's screen.
       Observed live on 0.5.31's #880 walk. */
    /* 📌 NOT SELECTOR_GLYPHS, deliberately (#998): this strips FRAME and
       prompt characters as well as selectors, and it includes plain `>`,
       which the glyph class excludes because no runner has been observed
       drawing it as a selector. Two overlapping sets with different jobs;
       collapsing them would widen one of them by accident. */
    const line = raw.replace(/^[\s>│├└─*❯›]+/, '').trim();
    if (!line) continue;
    return line.length > 240 ? cutUnits(line, 240) + '…' : line;
  }
  return null;
}

/**
 * The whole MESSAGE that starts at the first line matching `markers`, not just
 * that line (#1248).
 *
 * 🛑 THE VENDOR WROTE A MESSAGE AND THIS FIELD WAS READING A LINE. The real
 * 2026-08-21 limit screen is two lines:
 *
 *   You've reached your Fable 5 limit. Run /usage-credits to continue or
 *   switch models with /model.
 *
 * `matchedLine` returns the first, so the board showed ONE of the vendor's two
 * remedies and ended the sentence on the word "or", which reads as a truncation
 * without saying what was cut. Measured at every pane width from 40 to 200
 * columns: the second remedy was absent at all 41. It is not a wrapping
 * problem, and `-J` (#1234) does not touch it.
 *
 * ⚠️ THAT FIELD EXISTS FOR EXACTLY THE THING IT WAS DROPPING. Its own comment:
 * "That names the model, carries the vendor's own two remedies, and stays true
 * if the wording changes under us." Josh asked for something that would "prompt
 * a user to know" their usage is full; half a remedy is the part that does that
 * work.
 *
 * 🔑 WHERE IT STOPS, and it is three bounds rather than one:
 *   - a line ending in a sentence terminator ENDS the message. The observed one
 *     ends at "/model." and the first line deliberately does not, because the
 *     vendor's own sentence continues.
 *   - a following line that is not prose ends it too. A limit message with the
 *     prompt footer under it must never paste "⏵⏵ accept edits on…" into a
 *     person's screen, so a continuation has to OPEN with a letter, digit or
 *     slash. Every runner's chrome opens with a glyph.
 *   - at most two extra lines, the same window the working-line evidence
 *     builder uses, and the same 240-character cap as everything else here.
 *
 * 📌 Joining with a single space is correct BECAUSE of #1234: `capture-pane`
 * now passes `-J`, so these are logical lines and a wrapped row can no longer
 * arrive as two. Before that landed this could not have been done safely at all
 * (a wrapped row must be joined with nothing and a real line with a space, and
 * nothing downstream could tell them apart).
 */
function messageAt(text, markers) {
  const rows = String(text == null ? '' : text).split('\n');
  const ENDS = /[.!?]["')\]]?\s*$/;
  const CONTINUES = /^[A-Za-z0-9/]/;
  for (let i = 0; i < rows.length; i += 1) {
    if (!markers.some((re) => re.test(rows[i]))) continue;
    /* ⎿ here and NOT in matchedLine's copy, on purpose (#5029): this one writes a person-facing line, and Claude
       Code prints its limit message under its tool-output glyph. matchedLine's result only answers yes or no. */
    let out = rows[i].replace(/^[\s>│├└─*❯›⎿]+/, '').trim();
    if (!out) continue;
    for (let extra = 0; extra < 2 && !ENDS.test(out); extra += 1) {
      const next = rows[i + 1 + extra];
      if (next === undefined) break;
      const line = next.replace(/^[\s>│├└─*❯›⎿]+/, '').trim();
      if (!line || !CONTINUES.test(line)) break;
      out += ' ' + line;
    }
    return out.length > 240 ? cutUnits(out, 240) + '…' : out;
  }
  return null;
}

/**
 * A dead token, or an agent with the words on its screen? (#1233)
 *
 * 🔑 TESTED AGAINST THE PAYLOAD, NOT AGAINST A SCREEN ROW, and that one change
 * fixes both directions of the same fault.
 *
 * FALSE RED. Prose carries a marker and nothing else; the real screen carries
 * the marker inside Anthropic's error envelope:
 *
 *   401 {"type":"error","error":{"type":"authentication_error","message":
 *   "OAuth access token is invalid."},"request_id":null}
 *   Retrying in 30 seconds… (attempt 7/10)
 *
 * Requiring `AUTH_ENVELOPE` alongside the marker drops all four measured
 * sentences and keeps the captured screen.
 *
 * FALSE CALM, which is the more expensive half and was found by measuring
 * rather than reasoning. `capturePane` does NOT pass `-J`, so the tail is
 * SCREEN ROWS and that ~120-character line wraps. Driven through real tmux
 * panes, one width at a time, the captured #874 screen classified:
 *
 *   width 40..51  ->  unknown        <- a REAL dead token, missed
 *   width 52..200 ->  auth_failed
 *
 * Same screen, same code; the only variable was how wide the window was. That
 * is #880's regression, which this file argues is the worse failure. Joining
 * the rows is exactly what undoes a wrap, so the same join that lets the
 * envelope be seen also restores the narrow pane. (The wider divergence, that
 * this module reads rows while `chat.js` and `connect.js` both read logical
 * lines, is #1234 and is deliberately NOT fixed here: `-J` would change the
 * input to every rule in this function at once.)
 *
 * ⚠️ JOINED WITH NO SEPARATOR, because a wrap eats the character at the
 * boundary: at 100 columns the capture splits `inva|lid`, and any separator
 * would leave a word that no marker matches. The cost is that a space wrapped
 * away is gone too (`"OAuth|access` at 80 columns), which is why the markers
 * spell their spaces `\s*` rather than ' '.
 *
 * ⚠️ AND ONE RESIDUAL IS PINNED RATHER THAN TRADED AWAY: an agent that pastes
 * the WHOLE payload verbatim still reads `auth_failed`. It is a far rarer
 * sentence than the four above, and every narrowing that would kill it also
 * risks a real screen whose envelope is worded differently. A missed dead token
 * is worse than a rare false pause; that trade is this file's oldest rule.
 */
/*
 * kosmos#9083: whether "Not logged in" on this row is what a command or a tool printed, not Claude Code's own refusal.
 * Measured on 2.1.332 (test-support/claude-screens/signin-*): Claude Code draws its own under the person's prompt with the SAME `⎿`
 * that output has, so `⎿` says nothing. While logged out it also draws "Not logged in · run /login" by the box.
 * 🛑 A real refusal dropped is worse than a quoted one kept (#1884), so output is only this sentence, only in the FIRST `⎿` block of a
 * `!` command or of a tool that always draws one (Bash, Monitor, an MCP tool; a tool with no result draws nothing, so a
 * refusal would be its first row), with nothing between (no blank row, no second `⎿`, no row at the left edge), and only with no
 * "run /login" notice anywhere on the screen in any form. Everything else is read as before.
 */
const NOT_LOGGED_IN_ROW = /Not logged in\s+[\u00b7_]\s+Please run \/login/i;
const NOT_LOGGED_IN_NOTICE = /Not logged in\s*(?:[\u00b7_|-](?!\s*Please run)|\u2026|$|run\b)/i;   // cut or whole: Claude Code truncates it in a narrow pane
const OUTPUT_HEAD = /^(?:!\s+\S|[\u23fa\u25cf]\s+(?:Bash|BashOutput|Monitor)\(|[\u23fa\u25cf]\s+\S[^()]{0,70}\(MCP\)\()/;
function quotedNotLoggedIn(drawn, at) {
  if (!NOT_LOGGED_IN_ROW.test(drawn[at]) || drawn.some((r) => NOT_LOGGED_IN_NOTICE.test(r))) return false;
  let marks = 0;
  for (let i = at; i >= 0; i -= 1) {
    const row = drawn[i];
    if (/^\s*$/.test(row)) return false;
    if (/^\s/.test(row)) { if (/^\s+\u23bf/.test(row)) marks += 1; continue; }
    return marks === 1 && OUTPUT_HEAD.test(row);
  }
  return false;
}

/**
 * #1884: the friendly (non-JSON) auth line, or null. `rows` are already
 * left-stripped of indentation and tree glyphs by `authFailed`; this adds the
 * `●` notice bullet Claude Code prefixes such a line with, which is not in that
 * class, so the evidence returned reads as the message rather than a bullet.
 * Detection is one row carrying BOTH an auth message and Claude Code's own
 * remedy directive (see AUTH_FRIENDLY_MESSAGE / _REMEDY for why that pair is the
 * discriminator). Evidence is that line, capped, the same one-line contract the
 * rate-limit and #874 auth cases follow.
 *
 * 📌 KNOWN LIMITATION, and narrow like #1233's: a capture in which the friendly
 * line is split between its message and its remedy across two rows would be
 * missed. This is essentially test-only / mid-redraw-clip, NOT a live-pane
 * residual: `capturePane` passes `-J` (see its call site), which re-joins
 * soft-wrapped rows at capture time, so a real wrapped pane arrives already
 * joined -- the same reason the JSON path's own wrap heuristic is described as
 * unreachable from a live pane. If a split friendly line is ever observed from a
 * live pane anyway (a capture clipped mid-redraw), add the same "ends mid-token"
 * wrap-join `authFailed` uses for the JSON form.
 */
function friendlyAuthLine(rows, drawn = rows) {
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    if (!AUTH_FRIENDLY_MESSAGE.test(row) || !AUTH_FRIENDLY_REMEDY.test(row)) continue;
    if (quotedNotLoggedIn(drawn, i)) continue;
    const line = row.replace(/^[\s>│├└─*❯›●]+/, '').trim();
    if (!line) continue;
    return line.length > 240 ? cutUnits(line, 240) + '…' : line;
  }
  return null;
}

function authFailed(tail) {
  /* Leading indentation and Claude's tree glyphs are stripped per row before
     the join for the same reason `matchedLine` strips them: they are drawing,
     not content. Rows that were NOT wrapped get glued to their neighbour as a
     side effect, which cannot manufacture an envelope out of prose that does
     not already contain one, but is worth knowing when reading a match. */
  const rows = String(tail == null ? '' : tail)
    .split('\n')
    .map((line) => line.replace(/^[\s>│├└─*❯›]+/, ''));
  const joined = rows.join('');
  /* 🛑 THE MARKER AND THE ENVELOPE MUST MEET ON ONE ROW (#1241). This gate used
     to run against `joined`, which was the only way to reassemble a wrapped
     payload while `capture-pane` returned screen rows. `-J` does that job now, at
     the capture, and ONLY for rows that were actually wrapped.
     ⚠️ The blind join's own comment said gluing "cannot manufacture an envelope
     out of prose that does not already contain one". TRUE OF ONE LINE, FALSE OF
     TWO. Measured on the shipped build: a card comment quoting the marker on one
     line and the envelope on the next classified `auth_failed`, and so did prose
     about #874 sitting above a real `overloaded_error` payload -- two TRUE things
     on one screen joined into a third that is false.
     ⭐ The first of those is a comment documenting this very fix: a detector keyed
     on a literal matches the prose that describes it, so prose has to be separable
     from payload, and what separates them is that a real payload is ONE row.
     📌 The EVIDENCE logic below still consults `joined`, deliberately: a capture
     clipped mid-redraw can split a payload that `-J` would otherwise have joined,
     and showing a person a reassembled line beats showing them nothing. Detection
     is the half that must not be fooled; evidence is read only once detection has
     already been satisfied by a single row. */
  /* Detection accepts a payload that is whole on ONE row, or one that is whole
     across rows a terminal WRAPPED. It must not accept one assembled out of two
     rows of prose, which is what gluing every row unconditionally did (#1241).
     🔑 A WRAPPED ROW ENDS MID-TOKEN; A PROSE ROW ENDS IN PUNCTUATION. Measured
     against the verbatim capture fixtures below and the #1241 prose:
       wrap   `...{"type":"authenticat`      ends mid-token
       prose  `...in engine/status.js.`      ends with a full stop
       prose  `...which is how #874 was found.`   ends with a full stop
     ⚠️ THIS IS A HEURISTIC AND IT IS THE WEAKER HALF OF THE FIX. `-J` at the
     capture is the real answer and makes this path unreachable from a live pane;
     it is kept because `classify()` is also called directly, and because a
     capture clipped mid-redraw can still split a payload. If it ever has to be
     tightened, tighten `-J` coverage first. */
  const wholeOnOneRow = rows.some(
    (row) => AUTH_FAILED_MARKERS.some((re) => re.test(row)) && AUTH_ENVELOPE.test(row),
  );
  const wrapJoined = rows
    .map((row, i) => (i + 1 < rows.length && /[A-Za-z0-9_"{,:]$/.test(row) ? row + rows[i + 1] : ''))
    .some((glued) => glued && AUTH_FAILED_MARKERS.some((re) => re.test(glued)) && AUTH_ENVELOPE.test(glued));
  if (!wholeOnOneRow && !wrapJoined) {
    /* #1884: not the JSON-envelope form. Try Claude Code's friendly one-line
       auth-failure format before giving up -- the shape the tester's stuck pane showed,
       which the JSON markers above render as "Idle · nothing is needed". */
    return friendlyAuthLine(rows, String(tail == null ? '' : tail).split('\n'));
  }
  /* Evidence is the payload read WHOLE, from wherever it can be read whole.
     An unwrapped screen keeps today's contract exactly: the matched LINE,
     glyph-stripped and capped, because the entire envelope is on it. A row
     carrying a marker but only PART of the envelope is a wrap fragment, and
     returning it puts a sentence starting mid-token on a person's screen
     (`ion_error","message":"OAuth access token is invalid.` at 52 columns,
     `401 {"type":"error","error":{"type":"authentication_error"` at 62, both
     measured), so those fall through to the joined form. Wholeness is the
     brace closing, not the envelope merely appearing: at 62 columns the row
     has the envelope, a marker, and no close at all. */
  const line = matchedLine(tail, AUTH_FAILED_MARKERS);
  if (line !== null && closedEnvelope(line) !== null) return line;
  const payload = closedEnvelope(joined);
  if (payload !== null) return payload;
  /* No close anywhere: a capture clipped mid-redraw. Show what there is,
     from the same starting point a closed one would use, capped, rather than
     nothing and rather than an unbounded run. */
  const cut = joined.slice(envelopeStart(joined));
  return cut.length > 240 ? cutUnits(cut, 240) + '…' : cut;
}

/**
 * Claude Code's trust dialog on screen (#1629, point 3): the question row, or
 * null. See TRUST_PROMPT_QUESTION for the observed shape and why a marker row
 * was not enough. Leading indentation and tree glyphs come off per row, as in
 * `authFailed`, because they are drawing, not content -- and the selector
 * glyph is among them on purpose: `❯ No, exit` and `  Yes, I trust this folder`
 * must both read as option rows whichever one is highlighted.
 *
 * The left strip is `authFailed`'s class (indentation, tree glyphs, a selector
 * glyph, a left frame edge); the right strip is `optionsIn`'s (`[\s│]+$`), so a
 * row framed on both sides still ends at its label and the `$` anchors hold.
 * Neither is a claim that this dialog is drawn in a box: none has been
 * observed. They are the classes the two neighbours already use, kept equal
 * so the card and the page agree on what a row is.
 *
 * Evidence is the question row alone, trimmed and capped, on its way to a
 * screen: the same one-line rule the rate-limit and auth cases follow.
 */
const TRUST_PROMPT_BECAUSE = 'it is asking whether to trust its folder, and the default answer exits';
function trustPrompt(tail) {
  const raw = String(tail == null ? '' : tail).split('\n').map((line) => line.trim());
  const rows = raw.map((line) => trimEndFrame(line.replace(/^[\s>│├└─*❯›]+/, '')));
  /* The last non-blank row of the screen: a real dialog ends the screen, a
     paste of one does not (see TRUST_PROMPT_QUESTION).
     🛑 FOUND ON THE RAW ROWS, JUDGED ON THE STRIPPED ONE. The strip erases
     composer chrome entirely: a bare composer `❯ `, a rule `────`, an
     old-style `> ` all strip to nothing, so finding the last row on the
     stripped rows walked PAST an idle composer and landed on a pasted confirm
     row above it. Measured: a paste over a bare composer matched. Whitespace
     is the only thing a row may be made of and still not count. */
  let last = raw.length - 1;
  while (last >= 0 && raw[last] === '') last -= 1;
  const isDialogRow = (row) => TRUST_PROMPT_CONFIRM.test(row)
    || TRUST_PROMPT_OPTIONS.some((re) => re.test(row));
  if (last < 0 || !isDialogRow(rows[last])) return null;
  for (let i = 0; i < rows.length; i += 1) {
    if (!TRUST_PROMPT_QUESTION.test(rows[i])) continue;
    const below = rows.slice(i + 1, i + 1 + TRUST_PROMPT_REACH);
    if (!below.some((row) => TRUST_PROMPT_OPTIONS.some((re) => re.test(row)))) continue;
    /* The dialog that ends the screen must be THIS one: its option row has to
       sit at or after the question, and the screen's last row within reach
       of it. A question pasted high on the screen above a live dialog is
       still only one dialog. */
    if (last > i + TRUST_PROMPT_REACH + 1) continue;
    const line = rows[i];
    return line.length > 240 ? cutUnits(line, 240) + '…' : line;
  }
  return null;
}

/**
 * The GENERAL consent / selection-dialog detector (#1919), sibling to `trustPrompt`.
 * `trustPrompt` recognises ONE dialog by its question; this recognises the FAMILY by its
 * shared chrome, so the bypass-mode acceptance -- and any future Claude confirm dialog --
 * reads as needs_you rather than falling through to unknown. Returns `{ because, evidence }`
 * or null, mirroring the shape `classify`'s trust branch consumes.
 *
 * It shares TWO of `trustPrompt`'s guards -- the trailing-trimmed tail and the
 * "the last non-blank row is a dialog row" bottom-of-screen rule (so a PASTE of a dialog
 * higher up, over a live composer whose stripped last row is blank, does not match). It
 * deliberately DROPS the other two, because it recognises a family rather than one dialog:
 * there is NO anchoring question row (trustPrompt requires `Quick safety check:`), and the
 * corroborating signals may sit ANYWHERE in the trimmed tail rather than within a reach of
 * a question. With the loose `CONSENT_PROMPT_ACCEPT` (`/^Yes\b/`), that makes it MORE
 * permissive than trustPrompt: a COMPOSERLESS capture (clipped mid-redraw, or scrolled
 * back) whose last row reads like an option, plus the other signals loose in the tail, can
 * read needs_you. That exposure is deliberate and bounded: a LIVE Claude agent always
 * draws a composer at the bottom, so its stripped last row is blank and this returns null
 * (the STRENGTH-verified negative controls in status.test.js) -- only a composerless
 * capture is exposed, the same residual trustPrompt documents as "nobody has seen one".
 * It is the SAFE direction on purpose (#1919 / Splinter): a false "waiting for you" costs
 * a glance, a false "can't tell" cost a real user an hour, so the family detector defaults
 * TOWARD needs_you rather than tightening back into unknown. Requiring the confirm footer,
 * or a reach constraint, would trade that glance-cost false-positive for an hour-cost
 * false-NEGATIVE on a clipped-footer real dialog -- the wrong trade for this card.
 * kosmos#9948 adds a third way in (`generic`, below) that DOES require the confirm footer as the last row and an
 * un-numbered highlighted row within reach above it. It is an extra way in, not a tightening of the other two.
 */
function consentPrompt(tail) {
  const raw = String(tail == null ? '' : tail).split('\n').map((line) => line.trim());
  const rows = raw.map((line) => trimEndFrame(line.replace(/^[\s>│├└─*❯›]+/, '')));
  /* The last non-blank RAW row must be a dialog row. Found on raw (a blank-padded fresh
     pane), judged on stripped (chrome off), exactly as trustPrompt does -- a bare composer
     `❯ ` / a rule / an old `> ` all strip to nothing and so are never the last dialog row. */
  let last = raw.length - 1;
  while (last >= 0 && raw[last] === '') last -= 1;
  if (last < 0) return null;
  const isDialogRow = (row) => CONSENT_PROMPT_CONFIRM.test(row)
    || CONSENT_PROMPT_EXIT.test(row) || CONSENT_PROMPT_ACCEPT.test(row);
  if (!isDialogRow(rows[last])) return null;
  /* Corroboration: a real dialog carries an OPTION ROW, always. Require the `No, exit` +
     `Yes, ...` pair, OR a confirm footer WITH at least one option. A lone confirm footer,
     or a lone option-shaped row, is not enough -- that shrinks the exposure to a
     no-composer pane whose bottom row merely reads like one signal. Every observed dialog
     (bypass, trust, the generic fixture) carries all three, so this loses none of them. */
  const hasConfirm = rows.some((row) => CONSENT_PROMPT_CONFIRM.test(row));
  const hasExit = rows.some((row) => CONSENT_PROMPT_EXIT.test(row));
  const hasAccept = rows.some((row) => CONSENT_PROMPT_ACCEPT.test(row));
  /* kosmos#9948: or a confirm footer as the LAST row with a highlighted option row above it, whatever the options say.
     A provider's first-run notice (the auto-compact question) offers neither "Yes" nor "No, exit", so it read as
     nothing at all while the agent sat behind it. Both rows are chrome every observed dialog of this family draws, and
     the footer must be the bottom row, so a confirm footer quoted in the agent's own output higher up does not count.
     Like the rest of consentPrompt it runs for every non-Codex pane `classify` reads, not only Claude Code's: another
     runner drawing this shape reads needs_you (the safe side), though only Claude panes get the typing refusal. */
  const generic = CONSENT_PROMPT_CONFIRM.test(rows[last])
    && raw.slice(Math.max(0, last - CONSENT_PROMPT_SELECTED_REACH), last).some((row) => CONSENT_PROMPT_SELECTED.test(row));
  const family = (hasExit && hasAccept) || (hasConfirm && (hasExit || hasAccept));
  if (!(family || generic)) return null;
  /* The live highlighted row, chrome off: the last `❯ ` option row within reach above the bottom row. */
  let liveSelected = null;
  for (let i = last - 1; i >= Math.max(0, last - CONSENT_PROMPT_SELECTED_REACH); i -= 1) {
    if (CONSENT_PROMPT_SELECTED.test(raw[i])) { liveSelected = rows[i]; break; }
  }
  const cap = (s) => (s.length > 240 ? cutUnits(s, 240) + '…' : s);
  let because = CONSENT_PROMPT_GENERIC_BECAUSE;
  let reason = null;   // kosmos#11061: the matched heading's code, if it has one
  let headingRow = null;
  let lastAccept = -1;
  rows.forEach((row, i) => { if (CONSENT_PROMPT_ACCEPT.test(row)) lastAccept = i; });
  for (const h of CONSENT_PROMPT_HEADINGS) {
    /* #6063: a heading that names its own answer row labels only the live dialog (see the list above). */
    let idx;
    if (h.family && !family) idx = -1;
    else if (h.selected && !(liveSelected !== null && h.selected.test(liveSelected))) idx = -1;
    else if (!h.accept) idx = rows.findIndex((row) => h.re.test(row));
    else if (lastAccept !== -1 && h.accept.test(rows[lastAccept])) idx = rows.slice(0, lastAccept).map((row) => h.re.test(row)).lastIndexOf(true);
    else idx = -1;
    if (idx !== -1) { because = h.because; reason = h.reason || null; headingRow = rows[idx]; break; }
  }
  /* Evidence, in preference order: a recognised heading (most informative), else the
     `No, exit` row (shows the destructive default the card is about), else the confirm
     footer, else the screen's last dialog row. */
  const evidence = headingRow
    || rows.find((row) => CONSENT_PROMPT_EXIT.test(row))
    || rows.find((row) => CONSENT_PROMPT_CONFIRM.test(row))
    || rows[last];
  return { because, ...(reason ? { reason } : {}), evidence: cap(evidence) };
}

/* A colour capture's escapes off: OSC (such as hyperlinks) and the CSI forms `tmux capture-pane -e` writes (SGR, with
   digit, `;`, `:` or `?` parameters). Other escapes are left in place. kosmos#9948's dialog reads take plain rows. */
function stripEscapes(text) { return String(text == null ? '' : text).replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '').replace(/\x1b\[[0-9;:?]*[A-Za-z]/g, ''); }

/* kosmos#9948: the consent-family dialog (trust, bypass, imports, the auto-compact notice, or one we have no words for)
   standing at the bottom of a screen, read the way `classify` reads it: trailing padding off, the last 25 rows. For a
   caller holding a raw capture (plain or ANSI) rather than a card. { because, evidence } or null. */
function startupDialogIn(text) {
  const tail = stripEscapes(text).trimEnd().split('\n').slice(-25).join('\n');
  /* The trust dialog first, as `classify` reads it, so its sentence keeps "the default answer exits". */
  const trust = trustPrompt(tail);
  if (trust !== null) return { because: TRUST_PROMPT_BECAUSE, reason: 'trust_prompt', evidence: trust };   // kosmos#11061: as classify
  return consentPrompt(tail);
}

/* kosmos#9948: the raw rows (escapes kept, as composerText reads them) of the last 25 rows that show anything, so an
   input box counts only where it is on screen now, never one left in the capture's scrollback above a dialog. */
function screenTail(text) {
  const raw = String(text == null ? '' : text).split('\n');
  let last = raw.length - 1;
  while (last >= 0 && stripEscapes(raw[last]).trim() === '') last -= 1;
  return raw.slice(Math.max(0, last - 24), last + 1).join('\n');
}

/* kosmos#9948: startupDialogIn, or a numbered menu (`❯ 1. ...`) on a screen with no input box (the
   consent rule leaves numbered rows to drawsOptionMenu). ONE reading shared by the switch's watch and the typing
   refusal on a just-started card, so the two never disagree about a screen. { because, evidence } or null. */
function startupMenuIn(text) {
  const dialog = startupDialogIn(text);
  if (dialog) return dialog;
  if (composerText(screenTail(text)).ok) return null;
  const tail = withoutUnsentText(stripEscapes(text)).trimEnd().split('\n').slice(-25);   // kosmos#11311: a scrolled box
  if (!drawsOptionMenu(tail.join('\n'))) return null;
  return { because: CONSENT_PROMPT_GENERIC_BECAUSE, evidence: String(tail[tail.length - 1] || '').trim() };
}

/* kosmos#8039: whether the live dialog on this screen is Claude Code's external imports question. A live consent dialog
   (consentPrompt) whose LAST "Yes" row is this question's, with its "No" row beside it. Keyed on the two answer rows, not
   the heading: twelve or more imported files, or a narrow pane, push the heading out of the 25-row tail while the answer
   rows stay at the bottom (review 2, W5).
   kosmos#11067: and the LIVE highlighted row (the last row within reach above the bottom row that starts with `❯ `,
   numbered or not, under any left frame) must be one of those two answers. Without it, an answered copy of this
   question still on screen above a different live dialog with no "Yes" row of its own read as this question. */
const IMPORTS_YES_ROW = /^Yes, allow external imports$/;
const IMPORTS_NO_ROW = /^No, disable external imports$/;
function importsDialogIn(tail) {
  if (!consentPrompt(tail)) return false;
  const raw = String(tail == null ? '' : tail).split('\n').map((line) => line.trim());
  const rows = raw.map((line) => trimEndFrame(line.replace(/^[\s>│├└─*❯›]+/, '')));
  let last = raw.length - 1;
  while (last >= 0 && raw[last] === '') last -= 1;
  let live = null;
  for (let i = last - 1; i >= Math.max(0, last - CONSENT_PROMPT_SELECTED_REACH); i -= 1) {
    if (/^❯\s+\S/.test(raw[i].replace(/^[\s│├└─*]+/, ''))) { live = rows[i]; break; }
  }
  if (live === null || !(IMPORTS_YES_ROW.test(live) || IMPORTS_NO_ROW.test(live))) return false;
  let lastAccept = -1;
  rows.forEach((row, i) => { if (CONSENT_PROMPT_ACCEPT.test(row)) lastAccept = i; });
  if (lastAccept === -1 || !IMPORTS_YES_ROW.test(rows[lastAccept])) return false;
  return [lastAccept - 2, lastAccept - 1, lastAccept + 1, lastAccept + 2].some((i) => i >= 0 && i < rows.length && IMPORTS_NO_ROW.test(rows[i]));
}

/**
 * Is this card's `evidence` (`stateEvidence` on the wire) the trust dialog's
 * question row? For callers that hold a ROSTER CARD and no capture, such as
 * `chat.deliver`, which must not type at an agent stopped on that dialog and
 * cannot afford a capture per send. Same anchor as the detector. Evidence is
 * written by several states (a rate limit's line, a dead token's line, a
 * working line), so callers pair this with `state === needs_you`; within that
 * state only `trustPrompt` writes evidence, and it writes the question row,
 * so a match means "the last snapshot saw the dialog", no more and no less.
 */
function isTrustDialogEvidence(evidence) {
  return typeof evidence === 'string' && TRUST_PROMPT_QUESTION.test(evidence);
}

/**
 * THE ONE SENTENCE for "do not type at this dialog", used by the deliver
 * refusal (engine/chat.js), the two typed routes' 409 and the thread page's
 * note (server.js). Written once so the three cannot drift, and written about
 * the AGENT in plain words: what it is stopped on, what Enter would do, and
 * what to do instead. Rendered through `textContent` and as a JSON error, so
 * plain characters, no markup.
 */
const TRUST_DIALOG_SENTENCE = 'it is stopped on Claude Code’s own question about whether to trust its folder, '
  + 'which typing cannot answer: Enter there picks the default answer, “No, exit”, and ends its session. '
  + 'Answer that question in its terminal with the arrow keys first, then send this.';

/**
 * Where the evidence should start: the envelope's opening brace, or the HTTP
 * status when one sits right in front of it, because "401" is the part a
 * person reads first. Bounded, so it cannot pick up prose that happens to end
 * in three digits far from the payload. Returns 0 when there is no envelope,
 * so a caller slicing with it still gets text rather than an exception.
 */
function envelopeStart(text) {
  const at = text.search(AUTH_ENVELOPE);
  if (at === -1) return 0;
  const open = text.lastIndexOf('{', at);
  if (open === -1) return 0;
  const status = text.slice(Math.max(0, open - 5), open).match(/(\d{3})\s*$/);
  return status ? open - status[0].length : open;
}

/**
 * The error envelope in `text`, from its HTTP status (when one is right in
 * front of it) to the brace that CLOSES it, or null if it never closes inside
 * the cap.
 *
 * 🔑 DEPTH-COUNTED, NOT `lastIndexOf('}')`. `authFailed` joins every row, so a
 * brace on an unrelated row downstream would extend the evidence to swallow
 * the retry line, and a person would be shown one unreadable run
 * (`..."request_id":nullRetrying in 30 seconds…`, measured before this).
 * Closing is also what tells a complete row from a wrap fragment, which is the
 * other thing the caller needs.
 */
function closedEnvelope(text) {
  const at = text.search(AUTH_ENVELOPE);
  if (at === -1) return null;
  const open = text.lastIndexOf('{', at);
  if (open === -1) return null;
  let depth = 0;
  for (let i = open; i < text.length && i < open + 240; i += 1) {
    if (text[i] === '{') depth += 1;
    else if (text[i] === '}') {
      depth -= 1;
      if (depth !== 0) continue;
      return text.slice(envelopeStart(text), i + 1);
    }
  }
  return null;
}

/**
 * Classify one pane.
 *
 * Ordered most-certain first. Anything that does not match a rule falls
 * through to UNKNOWN on purpose; that is the honest answer and it is what
 * stops the board reporting health it has not verified.
 */

/**
 * 🛑 A MARKER MATCHING SOMEWHERE IN THE TAIL IS NOT A PROMPT (#1155).
 *
 * `NEEDS_YOU_MARKERS` are phrases, and phrases occur in ordinary agent prose.
 * Measured on the shipped classifier: "I asked Splinter for permission to merge
 * the PR", "Would you like to see the diff before I push it? I can paste it
 * here", "mode 700 so only the owner has permission to read it" and a sentence
 * QUOTING a prompt all classified `needs_you`. Four false REDs from four
 * plausible sentences.
 *
 * ⚠️ AND A FALSE RED IS NOT COSMETIC HERE: `reconcileReport` rule 3 makes a
 * scraped `needs_you` stand OVER a fresh self-report, deliberately, so that a
 * real red is never suppressed. That means a scraped false positive silently
 * overrides an agent's own accurate account of itself.
 *
 * 🔑 WHAT SEPARATES THEM IS STRUCTURE, NOT VOCABULARY OR COARSE POSITION. Both
 * were tried on the card and both fail: requiring a selector glyph anywhere fails
 * on a sentence quoting one, and requiring the match in the last N lines fails
 * whenever the prose IS the newest output, which for a chatty agent is most of
 * the time. A last-N-lines window narrows but does not discriminate.
 *
 * 📌 BUT SEE #2456 (`blockingProseAtBottom` below): the LAST NON-BLANK line is a
 * structural signal, not the coarse last-N-lines position rejected here. A live
 * Claude pane always draws a status line or the composer footer beneath live
 * output, so a prose question that is genuinely the bottom of the screen means
 * the dialog replaced the composer -- i.e. the agent is blocked. That is exactly
 * the "marker opens the line and closes at ?" rule below, applied to the one line
 * that carries structural meaning rather than to any line.
 *
 * A real prompt line is the QUESTION AND NOTHING ELSE: the marker opens the
 * line and the line closes at the question mark (optionally `(y/N)`). Prose
 * either arrives with something in front of the marker ("The card says: Allow
 * ...?", "I asked Splinter for permission to ...") or keeps going after the
 * question ("... push it? I can paste it here."). A runner-drawn option line
 * counts too, and is checked on the RAW line, because the prefix strip below
 * removes the very selector glyph that identifies it.
 *
 * 📌 Structural options only when the glyph OPENS the line. `and then ❯ 1. Yes
 * underneath it.` is prose about a prompt, not a prompt.
 */
/**
 * 🔑 #2456: THE OLD `asksSomething` FUSED TWO SIGNALS OF DIFFERENT RELIABILITY,
 * AND A POSITION SUITED TO ONE IS WRONG FOR THE OTHER. SPLIT INTO TWO CHECKS.
 *
 * The old single function combined a STRUCTURAL signal (a runner DREW a numbered
 * option menu, `OPTION_LINE`) with a LOOSE prose signal (a `NEEDS_YOU_MARKERS`
 * phrase opens a line and the line closes at `?`). Both fed one `needs_you`
 * branch placed ABOVE the working checks, so a prose marker matching ANYWHERE in
 * the tail outranked the working signals:
 *
 *   A freshly-imported / reactivated agent's FIRST-BREATH output is full of
 *   "Would you like to ...?" / "Do you want to proceed ...?" prose while it is
 *   actively producing -- it is thinking out loud, not blocked. With that prose
 *   line anywhere in the tail beating the working checks, every such agent read
 *   `needs_you`. Measured at scale 2026-09-07 (Josh: "a TON of agents" flagged
 *   "needs me" while not waiting); the "we cannot find the question on its
 *   screen" banner is the symptom -- `classify` caught a transient prose line the
 *   pane has since redrawn past, so the route's `questionIn` re-read finds
 *   nothing.
 *
 * The split, and why BOTH halves stay ABOVE the working checks:
 *   - `drawsOptionMenu` (STRUCTURAL): a TUI that draws `❯ 1. …` beneath `2. …`
 *     is genuinely waiting even mid-turn with the spinner line still in the tail
 *     -- pinned by the #1155/#2146 "blocked beats busy" test.
 *   - `blockingProseAtBottom` (LOOSE, but POSITION-GATED): a prose question is a
 *     real blocking prompt only when it is the LAST non-blank line of the tail.
 *     A live blocking prompt is the BOTTOM of the screen -- its dialog has
 *     replaced the composer -- which is the exact premise the idle-footer and
 *     trust/consent rules already rest on. So a prose question with the live
 *     status line, more output, or the composer footer BELOW it is not blocking
 *     (the agent is producing or idle), and only a prose question that nothing
 *     meaningful sits below is `needs_you`.
 *
 * 🛑 WHY BOTTOM-ANCHORED RATHER THAN "BELOW THE WORKING CHECKS" (the first cut of
 * this fix, rejected in review): moving the prose check below the working checks
 * fixed the false RED but opened a false CALM -- a real bottom-anchored prompt
 * that shared its 25-line tail with a STALE work line (a title spinner frame that
 * had not cleared, a status line captured a frame before the redraw) would be
 * outranked by the working check and read `working` over a blocked agent. That is
 * the module's cardinal sin, worse than the annoyance it fixed. Anchoring to the
 * bottom keeps the prose check ABOVE the working checks -- so a real prompt is
 * never suppressed by a stale work line -- while the bottom rule is what stops a
 * mid-stream prose question (which always has the status line or footer beneath
 * it) from firing. A working agent's prose is essentially never the last
 * non-blank line; only a dialog that replaced the composer is.
 *
 * 🔑 WHAT THE "ANY LINE -> LAST LINE" NARROWING GIVES UP, STATED HONESTLY (the
 * old `asksSomething` matched a marker ANYWHERE in the tail, so this is a real
 * scope reduction, not a limit inherited from elsewhere):
 *   - A prose question with the COMPOSER FOOTER or the LIVE STATUS LINE below it
 *     now reads idle/working instead of needs_you. This is the FIX, not a loss:
 *     an agent that asked and returned to its composer is sitting at its prompt,
 *     not blocked in a dialog -- which is exactly the #2456 false positive.
 *   - The one genuine residual is a real, MENU-LESS blocking prompt whose last
 *     non-blank line is a trailing CHROME line rather than the question itself,
 *     e.g. `Do you want to proceed?\nEnter to confirm · Esc to cancel` with no
 *     option rows. That shape has NOT been observed: every observed Claude
 *     blocking dialog draws a numbered/labelled menu (caught by `drawsOptionMenu`
 *     or the trust/consent detectors ABOVE, where the question need not be last),
 *     and the inline `(y/N)` prompt is bottom-anchored. Catching the hypothetical
 *     would mean scanning more than the last line, which re-admits the live status
 *     line sitting ONE line below a mid-stream prose question -- i.e. it reopens
 *     the widespread false positive this fix exists to close. Per this file's
 *     observe-don't-guess rule, it is left uncovered and gets a fixture the day it
 *     is seen, rather than a speculative chrome matcher now.
 *
 * ⚠️ The genuinely INHERITED premise (shared with the idle-footer rule's own
 * docblock, asserted not measured): a blocking prompt REPLACES the composer, so
 * the footer is gone. A future Claude that drew a prompt WITH the footer still
 * beneath it would read idle here, the trap that rule already documents.
 *
 * The #1155 discrimination rules (`hit.index === 0` + `ENDS_AT_QUESTION`) are
 * unchanged; only the "which line" scope narrowed from "any" to "the last".
 */
function drawsOptionMenu(tail) {
  for (const raw of String(tail == null ? '' : tail).split('\n')) {
    if (OPTION_LINE.test(raw)) return true;
  }
  return false;
}

function blockingProseAtBottom(tail) {
  const lines = String(tail == null ? '' : tail).split('\n');
  // The last non-blank line, chrome stripped. A live blocking prompt is the
  // bottom of the screen; a prose question with anything meaningful below it
  // (the live status line, more output, the composer footer) is the agent
  // producing or idle, not blocked.
  let last = -1;
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i].replace(/^[\s>│├└─*❯›]+/, '').trim()) last = i;
  }
  if (last < 0) return false;
  const line = lines[last].replace(/^[\s>│├└─*❯›]+/, '').trim();
  for (const re of NEEDS_YOU_MARKERS) {
    const hit = line.match(re);
    if (hit && hit.index === 0 && ENDS_AT_QUESTION.test(line)) return true;
  }
  return false;
}

function classify(pane, paneText) {
  // ⚠️ A MISSING command is not evidence of anything. A truncated tmux line
  // gave `command: ''`, which fell through to "Claude is not running for this one"
  // — `stopped` at STRUCTURED confidence, i.e. a confident structural claim
  // built from a field that was not there. `unknown` is the honest answer, and
  // it is the rule the rest of this module runs on.
  if (pane && pane.command == null) {
    return {
      state: STATE.UNKNOWN,
      confidence: CONFIDENCE.NONE,
      because: 'we could not tell what it is doing',
    };
  }
  // ⚠️ FIRST, before the screen is read at all. `classify` consulted only
  // `pane.command`, so a session this engine has explicitly rejected still got
  // a scraped state: measured, a lone `devserver` running `node` with
  // "Do you want to proceed? (y/N)" on screen produced
  // `{state:'needs_you', confidence:'scraped'}` and occupied the board's
  // headline needs-you count — a vite dev server rendered as an agent asking
  // for help. With "Worked for 3m" on screen it read `idle`.
  //
  // That is this module's one rule inverted: something we KNOW is not ours,
  // reported as something healthy. Reading a pane's screen is only meaningful
  // once we believe the pane is an agent's.
  if (!isFleetSession(pane)) {
    return {
      state: STATE.UNKNOWN,
      confidence: CONFIDENCE.NONE,
      because: 'this is not one of your agents, so we cannot say what it is doing',
    };
  }
  /**
   * A pane running Codex is a RUNNING agent on another runner, not a
   * stopped one (#249). Before this branch it fell through to STOPPED with
   * "Claude is not running for this one" -- true words assembling a false
   * sentence, about an agent that was up and possibly asking for help. It
   * gets its own classifier, built ONLY from observed shapes; anything its
   * screen shows that we have not observed classifies unknown, because "we
   * could not look" must never render as "nothing is happening". The
   * sentences are shared with the Claude path on purpose: a reason is about
   * the AGENT, never the runtime underneath it (codexsession.js's rule).
   *
   * 🛑 NOT A WIN32 PANE (#3446). This arm scrapes `paneText` as SCREEN TEXT for
   * codex's on-screen markers. A Windows codex agent has NO screen: win32capture
   * supplies its `busy`/`idle` STREAM-STATE token as `paneText` (exactly as it
   * does for a Windows claude agent), and win32roster stamps every Windows row --
   * codex included -- with command `claude.exe` (isWin32Pane). Before this guard,
   * `pane.runner === 'codex'` sent a live, busy Windows codex agent HERE, where
   * `busy` matched no screen marker and fell through to UNKNOWN ("gray / can't
   * tell") until a manual self-report -- the whole of #3446. So a win32 pane is
   * excluded here and handled by the win32 token arm below, whatever its runner.
   * Mac-safe: a Mac codex pane's command is `codex`/`codex.exe`, never
   * `claude.exe`, so isWin32Pane is false and this arm still owns it.
   */
  if ((pane.runner === 'codex' || isCodexCommand(pane.command)) && !require('./win32roster').isWin32Pane(pane)) {
    if (paneText === null) {
      return { state: STATE.UNKNOWN, confidence: CONFIDENCE.NONE, because: 'we could not read its screen' };
    }
    /* #4589: the hook-review dialog first, so the card names it rather than "asking you something" (the
       menu also matches the generic markers) or "unknown" (the table matches nothing: no composer, no
       numbered option). The delivery floor reads the screen fresh (chat.js codexScreenRefusal); this evidence is what the card shows. */
    const hooks = codexHookReview(paneText);
    if (hooks) {
      return { state: STATE.NEEDS_YOU, confidence: CONFIDENCE.SCRAPED, because: 'it is waiting on a Codex hook approval', evidence: hooks.evidence };
    }
    /* #4607 (review round 1): the hooks are trusted but their list is still open (a dropped Escape after "t"). Codex
       waits there for Escape, so the card says so and offers Close, instead of reading as idle. */
    if (codexHookTrustedTable(paneText)) {
      return { state: STATE.NEEDS_YOU, confidence: CONFIDENCE.SCRAPED, because: 'its Codex hooks are trusted and their list is still open', evidence: 'Press enter to view hooks; esc to close' };
    }
    if (codexHookPageOpen(paneText)) {   // kosmos#10790
      return { state: STATE.NEEDS_YOU, confidence: CONFIDENCE.SCRAPED, because: 'one of Codex\u2019s hook pages is open on its screen' + codexHookPageWords(paneText).what, evidence: CODEX_HOOK_PAGE_EVIDENCE };
    }
    const codexTail = paneText.split('\n').slice(-25).join('\n');
    if (CODEX_NEEDS_YOU_MARKERS.some((re) => re.test(codexTail))) {
      return { state: STATE.NEEDS_YOU, confidence: CONFIDENCE.SCRAPED, because: ASKING_GENERIC };
    }
    // Observed: codex draws "(4s • esc to interrupt)" on its live progress
    // line, the same phrase Claude's older UI used. Vocabulary coincidence,
    // matched deliberately: it was captured from a real pane, not assumed.
    if (hasLiveInterruptLine(codexTail)) {   /* #2378: on a row, not anywhere in the tail */
      return { state: STATE.WORKING, confidence: CONFIDENCE.SCRAPED, because: 'it is mid-task' };
    }
    // #3723: out of usage or credits. Below working (a live turn means it is not stopped) and above
    // idle (Codex shows its empty prompt under the message, which would otherwise read as idle).
    const codexRows = codexTail.split('\n').filter((r) => r.trim()).slice(-CODEX_LIMIT_ROWS);
    if (codexLimitStillCurrent(codexRows)) {
      return {
        state: STATE.RATE_LIMITED,
        confidence: CONFIDENCE.SCRAPED,
        because: 'its screen says it is out of usage or credits',
        evidence: codexLimitMessage(codexTail.split('\n')),
        limitFrom: 'codex', // reconcileReport: Codex's automatic end-of-turn idle cannot contradict it
      };
    }
    // Observed: the empty composer, codex's equivalent of sitting at the
    // prompt. Like Claude's footer rule this sits below the checks above:
    // reaching it means nothing said working and nothing said it needs you.
    if (/›\s*Ask Codex to do anything/.test(codexTail)) {
      return { state: STATE.IDLE, confidence: CONFIDENCE.SCRAPED, because: 'it is sitting at its prompt' };
    }
    return { state: STATE.UNKNOWN, confidence: CONFIDENCE.NONE, because: 'nothing on its screen says what it is doing' };
  }
  /**
   * A win32 agent (#570). It has no tmux pane to scrape; its scrape-equivalent is
   * `claude agents --json`'s per-session status, supplied by win32capture as the
   * `paneText` for a win32 pane (command === win32roster.WIN32_COMMAND, "claude.exe",
   * a value tmux never emits on the Mac, so this arm is inert for every Mac pane).
   * Gets its own arm, like the codex arm above, because the runtime beneath
   * it is different and its "screen" is a status token, not lines of text.
   *
   * 🔑 THIS ARM OWNS A WINDOWS CODEX AGENT TOO (#3446). win32roster stamps EVERY
   * Windows row -- claude and codex alike -- with command "claude.exe", and
   * win32capture supplies the same busy/idle stream-state token for both. The
   * codex arm above is guarded with `!isWin32Pane`, so a Windows codex pane
   * (runner "codex", command "claude.exe") reaches HERE and its token is read the
   * same way a Windows claude agent's is, rather than being scraped for codex
   * screen markers that a token never carries.
   *
   * The token comes from `claude agents --json` for an interactive session, and
   * from the agent's own event stream (engine/win32streamstate, #570 7c-5) for a
   * streaming one, whose live row carries no status. Same two tokens either way, plus a third from the stream alone:
   * `limit ...` while the agent's account is out of usage (#5805, read just below).
   *
   * 🔑 THIS IS THE SCRAPE-EQUIVALENT, NOT THE WHOLE STATE. It maps only the coarse
   * working/idle the live list can see; `needs_you`/`blocked` are NOT here and
   * never can be from `agents --json` (measured: a waiting session reads `idle`).
   * They arrive through the SELF-REPORT path and are merged by reconcileReport,
   * which OUTRANKS this scrape when a fresh report exists -- exactly as it does
   * over a Mac pane scrape. So a win32 agent that self-reports needs_you shows red
   * regardless of this arm; this arm only answers for one that is not reporting.
   *
   * STOPPED is deliberately absent: the win32 ROSTER emits a row only for a session
   * that is BOTH recorded AND live in `agents --json`, so a pane reaching classify
   * is live by construction. A gone session simply stops being emitted (absence),
   * which is where "stopped" is decided for win32 -- not here.
   */
  if (require('./win32roster').isWin32Pane(pane)) {
    /* #5805: the agent's own stream said its account refused a request on its usage limit (win32streamstate's
       `limit <until> <since|-> <kind|->[ <line>]`; stateFor returns one only while the reset is ahead). It reads exactly as the Mac's screen reading does (rate_limited, scraped),
       so the card says "Looks like a usage limit until <time>" and the usage-limit holds apply; limitUntil is the reset
       the event gave, and evidence is the refused turn's own sentence when it sent one. */
    const lim = typeof paneText === 'string' ? /^limit (\S+) (\S+) (\S+)(?: ([\s\S]*))?$/.exec(paneText) : null;
    /* A held (remembered) token is not re-read by stateFor, so its reset is checked here too (review 10). */
    const limUntil = lim && lim[1] !== '-' && Number.isFinite(Date.parse(lim[1])) && Date.parse(lim[1]) > Date.now() ? lim[1] : null;
    /* Review 7: no readable reset, no limit (stateFor never writes one; the reader refuses one it did not write). */
    if (lim && limUntil !== null) {
      const until = lim[1] !== '-' && Number.isFinite(Date.parse(lim[1])) ? new Date(Date.parse(lim[1])).toISOString() : null;
      const since = lim[2] !== '-' && Number.isFinite(Date.parse(lim[2])) ? new Date(Date.parse(lim[2])).toISOString() : null;
      /* Evidence is Claude's own sentence or nothing (review 4): it is shown quoted as Claude's words, so a line Kosmos
         wrote must never stand in for one. */
      const line = typeof lim[4] === 'string' && lim[4].trim() ? lim[4].trim() : null;
      /* streamLimit: the account's own refusal, not a screen reading, so reconcileReport lets it stand against a fresh
         AUTOMATIC report, as #3723 does for Codex's and Gemini's limit messages (review 5). */
      return { state: STATE.RATE_LIMITED, confidence: CONFIDENCE.SCRAPED, because: 'its account reported a usage limit', evidence: line, limitUntil: until, streamLimit: true, streamLimitSince: since };
    }
    /* #7369: its last turn was refused for its sign-in (win32streamstate's `auth <since> <busy|idle>[ <line>]`). It reads
       exactly as the Mac's screen reading of a dead token does (auth_failed, scraped, never reported), so the card says
       "Sign-in Issue", the account's live check (authprobe, kicked below for a scraped auth_failed) can clear it, and
       chat.signinHeldVerdict holds messages on it. `underlying` is the plain state the stream read under it: when that
       live check reads the account signed in again, reconcileReport shows this instead of "can't tell" (the Mac has no
       such reading under a stale line, so it never carries one). Evidence is Claude's own sentence or nothing. */
    const authTok = typeof paneText === 'string' ? /^auth (\S+) (busy|idle)(?: ([\s\S]*))?$/.exec(paneText) : null;
    if (authTok && Number.isFinite(Date.parse(authTok[1]))) {
      const line = typeof authTok[3] === 'string' && authTok[3].trim() ? authTok[3].trim() : null;
      const underlying = authTok[2] === 'busy'
        ? { state: STATE.WORKING, because: 'it is working' }
        : { state: STATE.IDLE, because: 'it is idle at its prompt' };
      /* Review 2: the record stands until the agent's next good turn, which may be long after the person signed in again.
         Once the account check has read this refusal (by its own `since`) as stale, it stays cleared, so the idle card
         does not flicker back to "Sign-in Issue" each time the 30 s check is re-asked. A NEW refusal has a new since. */
      const authKey = String((pane && pane.name) || '') + '\u0000' + authTok[1];   // review 4: this agent's refusal, not a same-ms one of another's
      if (WIN32_AUTH_CLEARED.has(authKey)) return { ...underlying, confidence: CONFIDENCE.SCRAPED };
      return { state: STATE.AUTH_FAILED, confidence: CONFIDENCE.SCRAPED, because: 'its Claude sign-in is not working', evidence: line, underlying, authSince: authTok[1], authKey };
    }
    /* The two tokens are win32streamstate's, the one vocabulary win32capture holds by too (#5949). */
    const { BUSY: WIN32_BUSY, IDLE: WIN32_IDLE, isStreamIdleToken, streamIdleSince } = require('./win32streamstate');
    /* 🛑 #7361: AN IDLE FROM THE AGENT'S OWN STREAM IS PROOF ITS TURN ENDED, for a Windows Claude agent as for a per-turn
       runner: its supervisor writes it on the turn's `result` (win32capture asks stateFor for it as `stream-idle
       <since>`). Before this a Windows Claude idle never carried liveToken, on the reading that it came from
       `claude agents --json` (which also reads idle while a session waits); but every agent Kosmos starts is a
       streaming session, whose idle comes from the stream. So a first turn whose Stop hook's idle never landed left
       the card on "working" for the five minutes the automatic report took to decay (the 0.7.71 V2 run). `liveIdleSince`
       is when the file recorded the idle: reconcileReport lets it end only an automatic "working" written BEFORE it. */
    if (isStreamIdleToken(paneText)) {
      const since = streamIdleSince(paneText);
      return { state: STATE.IDLE, confidence: CONFIDENCE.SCRAPED, because: 'it is idle at its prompt', liveToken: true, ...(since ? { liveIdleSince: since } : {}) };
    }
    if (paneText === WIN32_BUSY) {
      return { state: STATE.WORKING, confidence: CONFIDENCE.SCRAPED, because: 'it is working' };
    }
    if (paneText === WIN32_IDLE) {
      /* #5949: `liveToken` marks this idle as the state file a per-turn runner's supervisor (Codex, Gemini, Grok,
         Antigravity) writes when a turn ends: there is no turn running, so it is not a guess. reconcileReport lets it
         end a stale automatic "working" (see there). NOT for a Windows Claude agent's plain `idle`, which comes from
         `claude agents --json` (an interactive session), and that also reads idle while the session waits on something
         (measured, #570). A stream-file idle arrives as `stream-idle` instead (#7361, just above), so a per-turn runner
         reaches here only if a reader hands over the plain token. Set only in this arm, so no Mac pane ever carries it. */
      const perTurn = require('./win32codexlive').PER_TURN.has(pane.runner);
      return { state: STATE.IDLE, confidence: CONFIDENCE.SCRAPED, because: 'it is idle at its prompt', ...(perTurn ? { liveToken: true } : {}) };
    }
    // null (a failed/absent live read) or any status token we do not recognise:
    // refuse honestly rather than assert a state off a look that did not land.
    return { state: STATE.UNKNOWN, confidence: CONFIDENCE.NONE, because: 'we could not read its state' };
  }
  /* #3568 / #5187: an Antigravity pane. agy is a native binary (its pane command is `agy`, never a
     Claude version string or node), so the Claude running check below would call a live agy agent
     stopped. Running-or-not comes from the command; what it is doing is scraped from prompt and footer
     markers (esc to cancel for working, ? for shortcuts for idle, and queued messages above composer). */
  if (pane.runner === 'antigravity' || isAntigravityCommand(pane.command)) {
    if (!isAntigravityCommand(pane.command)) {
      return { state: STATE.STOPPED, confidence: CONFIDENCE.STRUCTURED, because: 'Antigravity is not running for this one' };
    }
    if (paneText === null) {
      return { state: STATE.UNKNOWN, confidence: CONFIDENCE.NONE, because: 'we could not read its screen' };
    }
    const tail = paneText.split('\n').slice(-25).join('\n');
    const waiting = antigravityQueued(paneText);
    if (/esc to cancel/.test(tail) || waiting !== null) {
      return {
        state: STATE.WORKING,
        confidence: CONFIDENCE.SCRAPED,
        because: 'it is mid-task',
        ...(waiting ? { waiting } : {}),
      };
    }
    if (/\? for shortcuts/.test(tail)) {
      return {
        state: STATE.IDLE,
        confidence: CONFIDENCE.SCRAPED,
        because: 'it is sitting at its prompt',
        ...(waiting ? { waiting } : {}),
      };
    }
    return {
      state: STATE.UNKNOWN,
      confidence: CONFIDENCE.NONE,
      because: 'Kosmos cannot read what Antigravity is doing yet',
      ...(waiting ? { waiting } : {}),
    };
  }
  /* #3939 slice 3c-3a: a Meta Muse pane runs Kosmos's own front (engine/musefront.js) under node, so
     only the runner tag says what it is: `node` alone is also an npm-installed Claude. Without this arm
     the pane fell to the Claude screen read below. Running is node in the pane; what it is doing comes
     from the front's own working / idle reports, which outrank this answer (reconcileReport). */
  if (pane.runner === 'muse') {
    if (String(pane.command || '').trim() !== 'node') {
      return { state: STATE.STOPPED, confidence: CONFIDENCE.STRUCTURED, because: 'Muse is not running for this one' };
    }
    return { state: STATE.UNKNOWN, confidence: CONFIDENCE.NONE, because: 'Kosmos reads what Muse is doing from its own reports' };
  }
  /* #3953: a Grok pane. grok is a native binary (`grok-native` on a Mac), so the Claude running
     check below called a live Grok agent stopped, and the creation screen said it had not come up.
     Running-or-not comes from the command; a running one goes on to the screen read below. */
  const grokPane = pane.runner === 'grok' || isGrokCommand(pane.command);
  if (grokPane && !isGrokCommand(pane.command)) {
    return { state: STATE.STOPPED, confidence: CONFIDENCE.STRUCTURED, because: 'Grok is not running for this one' };
  }
  if (!grokPane && !isClaudeRunning(pane.command)) {
    return { state: STATE.STOPPED, confidence: CONFIDENCE.STRUCTURED, because: 'Claude is not running for this one' };
  }
  if (paneText === null) {
    return { state: STATE.UNKNOWN, confidence: CONFIDENCE.NONE, because: 'we could not read its screen' };
  }
  /* #4004: a Gemini agent on its daily quota, waiting on its quota question or back at its prompt under the quota
     error. Firm (Gemini's own words), like Codex's limit line. `quotaDialog` rides onto the card (snapshot), and
     it is what engine/geminiquota.js answers Stop for. */
  if (pane.runner === 'gemini') {
    const q = geminiQuotaReading(paneText, require('./geminiquota').answeredRecently(pane.name));
    if (q) {
      return {
        state: STATE.RATE_LIMITED,
        confidence: CONFIDENCE.SCRAPED,
        because: q.dialog ? 'its screen says it has reached a Google usage limit, and it is waiting on a question about it'
          : q.daily ? 'its screen says its Google daily limit is used up' : 'its screen says it has reached a Google usage limit',
        evidence: q.evidence,
        limitFrom: 'gemini',
        quotaDialog: q.dialog,
        quotaDaily: q.daily === true,
      };
    }
    /* #4034: any other question in that box (a model not found, high demand) waits for a person. No key is
       pressed: Keep trying cannot find a missing model, and Stop would hide the reason behind an error line. */
    const ask = geminiAskReading(paneText);   // kosmos#10792
    if (ask) {
      return { state: STATE.NEEDS_YOU, confidence: CONFIDENCE.SCRAPED, because: 'Gemini is asking you: ' + ask.evidence, evidence: ask.evidence };
    }
    const other = geminiQuestionReading(paneText);
    if (other) {
      return {
        state: STATE.NEEDS_YOU,
        confidence: CONFIDENCE.SCRAPED,
        because: 'Gemini is waiting on a question: ' + other.evidence,
        evidence: other.evidence,
      };
    }
  }

  paneText = withoutUnsentText(paneText);   // kosmos#11311

  if (grokPane) {
    const ask = grokAskReading(paneText);   // kosmos#10791
    if (ask) {
      return { state: STATE.NEEDS_YOU, confidence: CONFIDENCE.SCRAPED, because: 'Grok is asking you: ' + ask.evidence, evidence: ask.evidence };
    }
  }

  const tail = paneText.split('\n').slice(-25).join('\n');

  const limitMarkers = limitMarkersFor(tail);
  const limitLine = matchedLine(tail, limitMarkers);
  if (limitLine !== null) {
    /**
     * 🔑 THE LINE ITSELF RIDES ALONG, and it is the difference between a claim
     * and evidence. Josh, 2026-08-21: *"is there any way we could show that her
     * usage is full or something, or something that would prompt a user to know
     * that"*. We cannot know his account is spent — all we saw is a sentence on
     * a screen — but we can show him the sentence:
     *
     *   You've reached your Fable 5 limit. Run /usage-credits to continue or
     *   switch models with /model.
     *
     * That names the model, carries the vendor's own two remedies, and stays
     * true if the wording changes under us. Anything we wrote instead would be
     * our paraphrase of somebody else's message, going stale silently.
     *
     * ⚠️ ONE LINE, TRIMMED AND CAPPED. This is pane text on its way to a screen:
     * unbounded, it is a paste of somebody's terminal into a product surface.
     */
    return {
      state: STATE.RATE_LIMITED,
      confidence: CONFIDENCE.SCRAPED,
      because: 'its screen mentions a usage limit',
      /* The whole message, not its first line (#1248). See `messageAt`: the
         vendor's second remedy lives on the line after the marker. */
      evidence: messageAt(tail, limitMarkers),
    };
  }
  /**
   * #874. Checked before NEEDS_YOU/WORKING for the same reason the
   * rate-limit check above is: an agent stuck retrying a rejected token
   * still draws "esc to interrupt"-shaped chrome (the checks below would
   * classify it WORKING forever), and this is a more certain, more
   * specific read of the same lines. Kosmos cannot know the account is
   * fully dead -- a person could reconnect it a second after this reads --
   * but it can show what the screen actually says, the same "line rides
   * along as evidence, not a paraphrase" rule the rate-limit case uses.
   */
  const authLine = authFailed(tail);
  if (authLine !== null) {
    return {
      state: STATE.AUTH_FAILED,
      confidence: CONFIDENCE.SCRAPED,
      because: 'its Claude sign-in is not working',
      evidence: authLine,
    };
  }
  /**
   * #1629 point 3. Before the prose check (`blockingProseAtBottom`), because that rule cannot see this
   * dialog (its question row runs past the `?`), and because the reason has to
   * say WHICH question: an agent stopped here reads as ignoring you, and the
   * DEFAULT answer ends the session. Same state as any other question --
   * the person is the one who can answer it -- with the row as evidence, the
   * way `auth_failed` carries its line. `reconcileReport` rule 3 then keeps
   * this over a stale self-report, which is what the card asked for: an agent
   * that said "working" and then met this prompt is not working.
   *
   * 📌 "Default", not "highlighted": the detector strips the selector glyph
   * and accepts either label, so it does not know which option the caret is
   * on (a person may have pressed Down and not Enter). The default is a fact
   * about the dialog; the highlight is a fact about this moment, and the
   * question text `questionIn` shows carries the glyph for whoever looks.
   */
  /**
   * 🛑 ITS OWN TAIL, WITH THE PANE'S PADDING REMOVED. MEASURED 2026-09-01 on a
   * real 60-row pane: the raw `capture-pane` carried the dialog in rows 8 to
   * 17 and 43 BLANK rows under it (tmux pads a capture to the pane height),
   * so the shared 25-row `tail` above was entirely blank and this screen read
   * `unknown`. The dialog is the one screen that sits at the TOP of a fresh
   * pane, which is why no other detector has met this. Trimming the shared
   * tail for everyone would pull older scrollback into the other rules'
   * windows (an answered question higher up could then read as live), so
   * only this detector trims, and only trailing whitespace: its own
   * bottom-of-screen rule then still holds against the last real row.
   */
  const trustTail = paneText.trimEnd().split('\n').slice(-25).join('\n');
  const trustLine = trustPrompt(trustTail);
  if (trustLine !== null) {
    return {
      state: STATE.NEEDS_YOU,
      confidence: CONFIDENCE.SCRAPED,
      because: TRUST_PROMPT_BECAUSE,
      reason: 'trust_prompt',   // #9701: a stable code beside the sentence, so a reader routes on it, not on the words
      evidence: trustLine,
    };
  }
  /* #1919: the bypass-permissions acceptance (and any other Claude consent dialog) sits at
     the TOP of a fresh pane like the trust dialog, so it reads from the same trimmed tail
     and BEFORE the prose check (`blockingProseAtBottom`), whose untrimmed tail sees only the
     blank padding beneath it.
     An agent parked here is waiting on the person, exactly like any other prompt -- the one
     thing the board must never render as "can't tell" for a state it can see. */
  const consent = consentPrompt(trustTail);
  if (consent !== null) {
    return {
      state: STATE.NEEDS_YOU,
      confidence: CONFIDENCE.SCRAPED,
      because: consent.because,
      ...(consent.reason ? { reason: consent.reason } : {}),   // kosmos#11061: e.g. 'external_imports', as the trust prompt's above
      evidence: consent.evidence,
    };
  }
  /* #2456: the STRUCTURAL half of the old `asksSomething` -- a runner DREW a
     numbered `❯ 1. …` menu. A menu on screen means the agent is genuinely
     waiting even mid-turn (the spinner line can still be in the tail), so it
     stays ABOVE the working checks. The #1155/#2146 "blocked beats busy" test
     pins this precedence. */
  if (drawsOptionMenu(tail)) {
    const flagged = safeguardsMenu(tail);
    if (flagged) return { state: STATE.NEEDS_YOU, confidence: CONFIDENCE.SCRAPED, ...flagged };
    /* #6054: Claude Code's permission prompt says what it is waiting for, so the card and page do not read it as an open
       question: the person answers it with its buttons on the agent page. */
    // kosmos#9001: Claude Code's self-declining safety check waits for nobody: the agent is working, and the card says why.
    if (claudeSelfExpiringPrompt(paneText)) return { state: STATE.WORKING, confidence: CONFIDENCE.SCRAPED, because: SELF_EXPIRING_DECLINE };
    if (claudePermissionPromptKind(paneText) === 'wording') return { state: STATE.NEEDS_YOU, confidence: CONFIDENCE.SCRAPED, because: APPROVAL_WAITING };
    return { state: STATE.NEEDS_YOU, confidence: CONFIDENCE.SCRAPED, because: ASKING_GENERIC };
  }
  /* #5749: Claude Code's question menu with NO numbered highlighted row in the tail: the highlight on the multi-select
     form's unnumbered Submit row, or an AskUserQuestion menu so tall that the highlighted row is above the last 25 rows
     (not the safeguards menu, which claudeQuestionMenuUp leaves to its own rule). Its footer and free-answer row
     (bottom-anchored on the whole screen) still say it is asking. ABOVE the working checks on purpose (review 1): a menu
     blocks even while the title still spins, which is the defect this card closes. */
  if (claudeQuestionMenuUp(paneText)) {
    return { state: STATE.NEEDS_YOU, confidence: CONFIDENCE.SCRAPED, because: ASKING_GENERIC };
  }
  /* #2456: the PROSE half, position-gated to the BOTTOM of the screen. A prose
     question is a real blocking prompt only when it is the last non-blank line
     (its dialog replaced the composer); with the live status line, more output,
     or the footer beneath it, the agent is producing or idle, not blocked. It
     stays ABOVE the working checks so a real bottom-anchored prompt is never
     suppressed by a STALE work line above it (the false-CALM a below-working
     placement would open); the bottom rule is what keeps a mid-stream prose
     question -- which always has the status line or footer below it -- from
     firing. See the `blockingProseAtBottom` docblock for the full rationale. */
  if (blockingProseAtBottom(tail)) {
    return { state: STATE.NEEDS_YOU, confidence: CONFIDENCE.SCRAPED, because: ASKING_GENERIC };
  }
  if (SPINNER.test(pane.title)) {
    return { state: STATE.WORKING, confidence: CONFIDENCE.SCRAPED, because: 'it is producing output right now' };
  }
  if (hasLiveInterruptLine(tail)) {   /* #2378: on a row, not anywhere in the tail */
    return { state: STATE.WORKING, confidence: CONFIDENCE.SCRAPED, because: 'it is mid-task' };
  }
  /**
   * #1889. A no-timer shape `WORKING_LINE` cannot match:
   *
   *   ✻ Waiting for 1 background agent to finish
   *
   * CAPTURED VERBATIM from a live pane (icecreamkitty-discord:0.0, Claude Code
   * 2.1.258, 2026-09-02), not composed here. Measured on that capture: with the
   * scrapers alone `classify()` returned `idle`, "it is sitting at its prompt",
   * while a background agent was genuinely running. (Not "mid-turn": this row
   * replaces `Worked for …`, so the turn has ended and the REPL is at its
   * prompt. See the constant's comment.)
   *
   * 🛑 CORRECTED, AND THE FIRST VERSION OF THIS COMMENT UNDERSTATED THE DEFECT.
   * It said a "process read" caught these panes. THERE IS NO PROCESS-READ ARM in
   * this module; that instrument does not exist. What actually masked it is the
   * agent's OWN SELF-REPORT: `install/kosmos-report-hook.sh` fires
   * `report working --auto "running <tool>"` on PreToolUse, throttled to one
   * line per 60s. So the board was NOT independently right -- it was right only
   * where the agent happened to be reporting.
   * ⇒ Any agent whose report hook is absent, failing, or merely between
   * heartbeats reads IDLE while mid-turn. Measured 2026-09-02 16:24 CDT, stated
   * with its timestamp because the fleet moves: of four panes carrying the shape,
   * `origin/main` returned `idle` for three and `working` for the fourth, which
   * also carried a live spinner line that `WORKING_LINE` covered. An earlier
   * version of this sentence said "EVERY ONE", the kind of absolute this
   * branch's own plan warns against.
   *
   * 🔑 AND A STATIC GREP COULD NOT HAVE FOUND IT. The count is interpolated, so
   * the literal line is nowhere in the bundle -- the card's own point that
   * dynamically-composed lines are invisible to a string search, demonstrated
   * against the very reader it was filed about.
   *
   * ⚠️ DELIBERATELY NARROW, AND THE WIDER RULE WOULD BE A REGRESSION. The 2.1.258
   * bundle carries many distinct `Waiting for …` strings (counted where
   * `BACKGROUND_AGENT_WAIT` is defined, with the command, because the number is
   * extraction-dependent) and they are NOT one state. Some are autonomous waits (API response, CI, findings, server, task);
   * others are blocked ON A HUMAN (`Waiting for permission`, `Waiting for
   * authorization`, `Waiting for team lead approval`, `Waiting for sign-in to
   * complete in your browser`). A blanket `Waiting for …` -> WORKING would report
   * every one of those second group as busy and hide an agent that needs you,
   * which is the false-calm direction this card exists to close and the exact
   * "the fix for a finding introduces a worse finding" shape `status.test.js`
   * warns about above its footer row.
   *
   * 📌 THE STRONGEST NAMED RISK IS NOT IN THAT LIST AND IS WORTH STATING FIRST.
   * The vendor's own `turn_duration` schema carries `pendingBackgroundAgentCount`
   * AND `pendingWorkflowCount` side by side, with a `describe()` saying the REPL
   * renders one line from them. A workflow-ONLY row is deliberately NOT handled:
   * see the constant's own comment for why the arm was added from JSX and then
   * removed.
   *
   * 🛑 THIS KEYS ON ONE COUNTER PHRASE, `background agents?`, and nothing else.
   * The composed two-counter row matches through it. Every OTHER `Waiting for …`
   * string is a NAMED, UNRESOLVED RISK rather than a handled case: none has been seen
   * rendered, and this repo's standard is that a static string is a screen and
   * not the truth. Do not widen this without a live capture of the shape you are
   * widening it to, and route the human-blocked ones to NEEDS_YOU, never here.
   */
  /* ⚠️ THIS READER SITS BELOW `hasLiveInterruptLine`, AND THAT ORDER IS CORRECT.
     A live spinner carrying a parenthesised `esc to interrupt` means a turn really
     is in flight, so the composer QUEUES a message rather than reading it, and
     `it is mid-task` is the true sentence. The flag is deliberately NOT carried
     there; carrying it would produce the false sentence in the other direction.
     Every spinner frame is pinned in `status.test.js`, both ways.

     📌 THE PARAGRAPH THAT USED TO SIT HERE IS DELETED, AND ITS ABSENCE IS THE
     POINT. It carried a five-row table, a statement that a quoted
     `esc to interrupt` was a REAL DEFECT NOT TAKEN HERE, and an argument for why
     narrowing must not be done fleet-wide. All of that was true when written and
     ALL OF IT WAS FALSE THREE COMMITS LATER, because kosmos#2378 took exactly that
     narrowing. It named `INTERRUPT_LINE` as tested two checks above (it has no
     callers left at all now), and its row 5 asserted `bgWait=undefined` where the
     tree returns `true`.
     🛑 A READER TRUSTING IT WOULD EITHER REDO WORK ALREADY DONE, OR REVERT #2378 ON
     THE STRENGTH OF A STANDING OBJECTION TO IT. The test that replaced that row
     carried the instruction to delete this paragraph when the narrowing landed. I
     flipped the expectation one step later and left the paragraph, so my own note
     was addressed to me and I did not read it.
     ⭐ A COMMENT ARGUING AGAINST A CHANGE THAT SHIPPED IS WORSE THAN A STALE
     MEASUREMENT: a stale number misleads about the past, a standing objection
     misleads about what should be done next. */
  const bgWaitLine = backgroundAgentWait(tail);
  if (bgWaitLine !== null) {
    return {
      state: STATE.WORKING,
      confidence: CONFIDENCE.SCRAPED,
      /* ⚠️ KNOWN INTERACTION WITH `reconcileReport`, shipped deliberately.
         `REPORT_WORKING_DECAY_MS` is 5 minutes and a background-agent wait
         can run longer: the durations I sampled live were 4m 2s, 3m 57s and
         3m 48s, all still running and therefore all LOWER BOUNDS rather than
         evidence of crossing 5 minutes; a resolved wait observed separately read
         `Agent … finished · 8m 49s`, which does cross it. A decayed `working`
         report plus this scraped `working` reaches `reconcileReport`'s rule 5.
         Under `origin/main` the same pane scraped `idle` and took the `unknown`
         branch instead.
         ⚠️ THIS IS THE NORMAL CASE FOR A LONG WAIT, NOT AN EDGE CASE. The report
         hook fires on PreToolUse; while the turn is over and only a background
         agent runs, NO TOOLS FIRE, so a healthy agent's report decays on any wait
         past the 5-minute window. An 8m 49s wait was observed.
         ⚠️ #3529 (Josh, 2026-09-23): rule 5 USED TO attach a "reporter may be
         broken" sentence here, which labelled a healthy agent on a long wait with
         a reporter fault. Josh removed that sentence app-wide as user-facing
         staleness hedging, so rule 5 now returns `conflict: null` for every
         decayed working scrape and this arm no longer feeds a false accusation.
         The STATE is unchanged (still `working`, more truthful than `idle`); only
         the sentence is gone. Recorded here so the next person changing the decay
         window knows this arm feeds rule 5. */
      because: 'it is waiting on a background agent',
      /* Structural, so `reconcileReport` does not have to match on prose. An
         earlier version keyed that gate on this `because` STRING across 1,700
         lines: rewording either end left the suite green while the gate silently
         stopped firing, in the direction that restores a false accusation. */
      backgroundWait: true,
      evidence: bgWaitLine,
    };
  }
  /**
   * The CURRENT spinner line, keyed on structure rather than vocabulary
   * (#369). Newer Claude Code draws its mid-turn line as a bullet, one
   * gerund ending in an ellipsis, and a LIVE elapsed timer opening the
   * parens:
   *
   *   · Improvising… (35s · ↓ 1.5k tokens · thought for 8s)
   *   · Canoodling… (4h 39m 45s · ↓ 673.5k tokens)
   *
   * MEASURED 2026-08-23 on two live Fable sessions mid-turn. Neither line
   * contains "esc to interrupt" (the old UI's phrase, which the rule above
   * keys on), and the gerund is drawn from a large rotating vocabulary, so
   * a word list would be stale on arrival: the finished-line list below
   * already misses "Cooked for" and "Crunched for" for exactly that
   * reason. The stable parts are the ellipsis and the timer, so that is
   * the key. The finished line ("✳ Cooked for 1m 33s", U+2733 as measured,
   * not the U+2731 the enumerated idle list keys on, so those lines reach
   * idle only via the footer rule below) has no parens and cannot match; a
   * person's own text could echo the shape, which is true of every scraped
   * marker in this function and no worse here. The glyph class excludes
   * word and numeral prefixes, so an agent NARRATING its own progress
   * ("1. Deploying… (30s)") does not read as the UI's spinner.
   * ⚠️ ASSUMED: the timer always renders a seconds field. Every observed
   * variant does; if the UI ever drops seconds at large elapsed values
   * this goes false negative and the tile undercounts again.
   *
   * ⚠️ This sits ABOVE the prompt-footer idle rule by necessity, not
   * taste: the ⏵⏵ footer stays on screen DURING a Fable turn, so footer
   * evidence cannot separate working from waiting, and before this rule
   * a fleet mid-turn read "0 Working" on the headline tile.
   */
  /* The glyph class is the OBSERVED spinner frames, enumerated, not "any
     punctuation": a bare punctuation class let markdown bullets and
     box-drawing wrap ("- Deploying… (30s)", "> Fetching… (12s)",
     "│ Improvising… (35s)") read as the UI's spinner, and Claude panes are
     full of exactly those shapes. `*` IS a real frame and also a markdown
     bullet; it stays in because an echoed line would need the ellipsis AND
     a live timer to slip through, and dropping it would misread every poll
     that samples that frame. Word and numeral prefixes stay excluded.
     ⚠️ Further assumed false-negative shapes, beside the seconds field
     noted above: a days unit ("(2d 4h…") and a multi-word verb
     ("· Reticulating splines…") do not match; neither has been observed. */
  const m = tail.match(WORKING_LINE);
  if (m) {
    return { state: STATE.WORKING, confidence: CONFIDENCE.SCRAPED, because: 'it is mid-task',
             /* The whole line via the module's own convention (glyph-strip,
                240 cap), not the regex fragment. A narrow pane can hard-wrap
                the spinner line between gerund and timer: the classification
                still fires (\s+ crosses the wrap) but no single raw line
                matches, so the per-line reader comes back empty and the
                match itself, whitespace-normalised, keeps the contract that
                evidence shows what the board saw. (matchedLine's strip class
                takes the leading glyph off a *-frame line; cosmetic, and the
                fallback path keeps its glyph.) */
             evidence: (() => {
               /* ONE evidence path, this builder, on every match (wrapped
                  or not): start of the match's own line through the end of
                  the line the TIMER'S close paren sits on. The close is
                  searched from the timer's OWN opening paren (a gerund may
                  legally contain parens), and only inside a two-extra-line
                  window, because a capture clipped mid-redraw has no close
                  at all and an unbounded scan pastes whatever later line
                  happens to carry one (the prompt footer does) into a
                  product surface. A close that is absent or out of window
                  yields the match's own line with the truncation marker,
                  so a cut is visibly a cut. matchedLine is not used here:
                  a wrapped line's first fragment satisfies the regex alone
                  (a trailing separator doubles as the close), so the
                  per-line reader would return exactly the dangling cut
                  this contract forbids. Glyphs are kept as captured. */
               const from = tail.lastIndexOf('\n', m.index) + 1;
               const open = m.index + m[0].lastIndexOf('(');
               let win = tail.indexOf('\n', m.index + m[0].length);
               if (win !== -1) win = tail.indexOf('\n', win + 1);
               const bound = win === -1 ? tail.length : win;
               const paren = tail.indexOf(')', open);
               const closed = paren !== -1 && paren < bound;
               const at = closed
                 ? tail.indexOf('\n', paren)
                 : tail.indexOf('\n', m.index + m[0].length);
               const line = tail.slice(from, at === -1 ? tail.length : at)
                 .replace(/\s+/g, ' ').trim();
               if (line.length > 240) return cutUnits(line, 240) + '…';
               return closed ? line : line + '…';
             })() };
  }
  /* #3410: Claude Code's LIVE retry line. Measured 2026-09-24 (Claude Code 2.1.281,
     API pointed at a closed port): for all 152 seconds of retrying the pane drew
     "✻ Connection refused — … (ECONNREFUSED) · Retrying in 5s · attempt 4/10", which
     has no ellipsis and no "(Ns" timer, so WORKING_LINE never matched and every one of
     those frames read connection_lost. Only after attempt 10/10 did the line become
     "⏺ API Error: …" with no retry suffix. At 80 columns (measured) Claude Code truncates the
     error text with "…" and keeps the suffix on the same row, so it did not wrap there;
     the board's capture-pane -J would also rejoin a wrapped row. An agent that is retrying is mid-turn, so it
     reads WORKING, which the #3410 self-heal does not act on. Keyed on the retry suffix,
     not the error wording, so any error Claude Code retries this way matches (the
     evidence line names the actual error). */
  const retryLine = matchedLine(tail, RETRYING_LINES);
  if (retryLine !== null) {
    return { state: STATE.WORKING, confidence: CONFIDENCE.SCRAPED,
             because: 'it is retrying a failed request to the API', evidence: retryLine };
  }
  /**
   * #3410. A TRANSIENT network error, sitting on the pane with no live activity.
   *
   * 🔑 PLACEMENT IS THE SAFETY. This sits BELOW every working check
   * (`hasLiveInterruptLine`, `backgroundAgentWait`, `WORKING_LINE`, and the
   * `RETRYING_LINES` rule just above) on purpose: Claude Code retries a network
   * error internally and draws a live "· Retrying in Ns · attempt K/N" line while
   * it does, so an agent that is ACTIVELY RETRYING classifies WORKING and is never
   * touched by the self-heal nudge (#3410 PR 2b). Only once the retries are exhausted and the
   * error line is sitting on a pane with no live spinner do we reach here -- the
   * exact "wedged, will not recover on its own" state Josh hit, which used to
   * fall through to the idle footer rule or to UNKNOWN ("Can't tell"). It sits
   * ABOVE the idle/footer fallbacks so that wedged pane reads connection_lost,
   * not "sitting at its prompt".
   *
   * The line rides along as evidence (the rate-limit / auth rule): we cannot
   * know the network is down, only that Claude Code SAID it could not reach the
   * API, so we show what the screen actually says.
   *
   * ✅ THE PRECEDENCE PREMISE WAS MEASURED (2026-09-24, Claude Code 2.1.281, a real
   * captured retry sequence) AND WAS FALSE AS FIRST WRITTEN: the retry line has no
   * ellipsis and no "(Ns" timer, so WORKING_LINE missed it and all 152 retrying
   * seconds read connection_lost. RETRYING_LINES now catches it
   * (status.connlost-retry-3410.test.js, built from those frames). A future Claude Code
   * that draws its retry differently would reopen this, and the self-heal nudges on
   * this state, so re-measure after a Claude Code UI change.
   *
   * ✅ THE STALE READ IS BOUNDED (PR 2b, measured 2026-09-24): an agent that recovered kept its
   * old error line on screen above its new turn and read connection_lost, which the auto-recovery
   * sweep (engine/connlost-heal.js, a nudge, not a restart) would have acted on. connectionLostAtTail
   * now takes the LAST Claude Code "API Error:" row and ignores it once an agent-output row follows.
   */
  const connLine = connectionLostAtTail(tail);
  if (connLine !== null) {
    return {
      state: STATE.CONNECTION_LOST,
      confidence: CONFIDENCE.SCRAPED,
      because: 'it lost its connection to the API',
      evidence: connLine,
    };
  }
  if (/✱|Worked for|Brewed for|Baked for|to save .* tokens/i.test(tail)) {
    return { state: STATE.IDLE, confidence: CONFIDENCE.SCRAPED, because: 'it finished and is waiting for you' };
  }
  /**
   * ⚠️ THE INPUT BOX ITSELF, and it has to be last.
   *
   * Every marker above is a trace of something the agent DID, and traces scroll
   * away. An agent that has been sitting at its prompt long enough fell through
   * to `unknown` — so the board told the operator "we cannot see this one, so we
   * are not telling you it is fine" about an agent that was plainly waiting for
   * them, and a person who had just created their first agent landed on exactly
   * that card. Measured on a real created agent, and on the fleet: the footer is
   * frequently the only marker left in the last twenty-five lines.
   *
   * The footer is drawn by Claude's own interactive UI, so it is evidence that
   * Claude is running AND rendering a prompt. It is present while working too,
   * which is why this sits BELOW every working check rather than above them:
   * reaching here means nothing said working, nothing said it needs you, and
   * the prompt is on screen. That is waiting for you.
   *
   * ⚠️ Weigh this before extending it, because it moves the board's headline
   * count: with the footer on almost every live Claude pane, `unknown` stops
   * being reachable for a RUNNING agent, and this codebase's whole rule is that
   * "I cannot see it" must never be reported as something healthy. Two things
   * make it a fair trade rather than a green light. The state it produces is
   * "waiting for you", not "fine" — the card says which, and the `because` line
   * names the evidence. And an agent stuck on a question does not show this
   * footer at all: the dialog replaces the input box, so it is caught above by
   * `NEEDS_YOU_MARKERS` rather than swallowed here. If a future Claude draws a
   * blocking prompt WITH the footer still on screen, this becomes the trap the
   * module exists to prevent, and it has to be revisited.
   *
   * ⚠️ And that premise is ASSERTED, not measured. It is a claim about a user
   * interface this repo does not control, so no test here can hold it: the
   * ordering below is pinned, the premise is not, and nothing would notice the
   * day it stops being true. Said plainly rather than left for a reader to
   * assume the tests cover it.
   */
  if (/⏵⏵|\? for shortcuts/.test(tail)) {
    return { state: STATE.IDLE, confidence: CONFIDENCE.SCRAPED, because: 'it is sitting at its prompt' };
  }

  return { state: STATE.UNKNOWN, confidence: CONFIDENCE.NONE, because: 'nothing on its screen says what it is doing' };
}

/** The task line Claude Code keeps in the pane title, stripped of glyphs. */
function taskLine(title) {
  const cleaned = (title || '').replace(SPINNER, '').replace(/^[✀-➿\s]+/, '').trim();
  return cleaned || null;
}

/**
 * Current context-window fill, from the session transcript.
 *
 * Deliberately NOT the pane's "/clear to save Nk tokens" figure. That one is
 * cumulative session tokens: it only ever grows, so a ring driven by it would
 * fill once and never empty, and could never show the reset that is the entire
 * point of showing it. This is per-turn window occupancy, which oscillates and
 * therefore actually predicts a reset.
 */
/**
 * Per-model context limits, in tokens.
 *
 * Evidenced, not assumed. Across eight separate opus-4-8 sessions on this
 * machine the window peaks at 999,173 / 999,076 / 998,545 / 998,022 and so on,
 * clustering just under 1,000,000 and never crossing it. That is a 1M window
 * showing itself repeatedly.
 *
 * An earlier version of this file hardcoded 200,000, which was inferred from
 * the largest number seen at the time rather than from evidence. A ring
 * calibrated to it would have put a real agent at 406% and pegged it full
 * forever.
 *
 * A second attempt tried to learn each agent's ceiling from its own history.
 * That was worse and it was visibly worse: for a session still growing, the
 * highest value it has reached IS roughly its current value, so every agent
 * rendered at 100%. Cleverness that produces a uniformly wrong answer is just
 * a slower way to be wrong.
 *
 * Limits are per-model and must stay that way. A Haiku agent genuinely does
 * have a 200k window, so a single global constant would be wrong again in the
 * other direction.
 */
const CONTEXT_LIMITS = {
  'claude-opus-4-8': 1000000, // observed: 8 sessions peaking 996k-999k
};

/**
 * Models we have not directly watched hit their ceiling.
 *
 * Every current-generation model observed here is consistent with 1M and none
 * contradicts it, so this is applied as a labelled assumption rather than
 * withheld. The UI marks it: an assumed denominator is fine to show as long as
 * nobody is told it was measured.
 */
const ASSUMED_LIMIT = 1000000;
const ASSUMED_LIMIT_MODELS = /^claude-(opus|sonnet|fable)-/;

/**
 * 🛑 HAIKU IS NOT 1M, AND SWEEPING IT INTO THE RULE ABOVE WOULD HAVE BEEN THE
 * DANGEROUS KIND OF WRONG.
 *
 * Josh, 2026-08-21: two of his eight agents read "Unknown" after the memory fix
 * landed, and they were the only two Haiku agents on the board. `limitFor`
 * returns null for `claude-haiku-4-5-20251001` — not in `CONTEXT_LIMITS`, its
 * undated form is not either, and the regex above omits haiku — so `noCeiling`
 * is set, `percent` stays null, and the badge falls back to Unknown. Their
 * memory was being read the whole time; only the denominator was missing.
 *
 * ⚠️ THE COMMENT ON THE RULE ABOVE ARGUES FROM OBSERVATION — "every
 * current-generation model observed here is consistent with 1M and none
 * contradicts it" — and nobody has observed a Haiku agent's ceiling. Being
 * current-generation makes Haiku eligible for that reasoning, not covered by
 * its evidence. Adding it there would have given every Haiku agent a
 * five-times-too-large denominator: one at 80% would draw at 16%, and a person
 * would not know it was nearly full. A vague "Unknown" is a bad reading; a
 * confident 16% for 80% is a wrong one, and this file's whole posture is that
 * the second is worse.
 *
 * 📌 So it gets its own assumed figure, carried as an assumption exactly as the
 * others are, and the UI marks it. Replace this with a measurement the day one
 * exists — `CONTEXT_LIMITS` is where an observed ceiling belongs.
 */
const HAIKU_ASSUMED_LIMIT = 200000;
/* #5626: the Haiku models that are NOT the 200K Haiku above. Anthropic's models page (2026-10-08) lists Haiku 5.5's
   context window as 1M, like the current Opus, Sonnet and Fable, so it takes the same 1M, still marked an assumption
   until one is watched. The next 1M Haiku is added here. Matched against the undated id. */
const HAIKU_1M_MODELS = /^claude-haiku-5-5$/;
const HAIKU_MODELS = /^claude-haiku-/;

/* #9760: a Bedrock inference-profile id (us.anthropic.claude-sonnet-5-5) is the Claude model behind a geography prefix,
   and its -v1:0 version suffix. Group 1 is that Claude model's own id. */
const BEDROCK_MODEL_ID = /^(?:us|eu|apac|global)\.anthropic\.(claude-[a-z0-9.-]+?)(?:-v\d+(?::\d+)?)?$/;

/* kosmos#11873: where Claude Code compacts by itself is the ceiling that matters. Each automatic compaction writes a
   `compact_boundary` row whose compactMetadata carries `trigger: "auto"` and `preTokens`, the context size it compacted
   at. Auto-save (and the #11532 room note) must ask for a handoff BEFORE that point. Measured on the fleet Mac 12-26:
   Opus 5.5 agents compacted at 355K to 413K against the 1M assumed above, so a full agent read about 40% and
   auto-save's 85% was never reached.
   The row is not in the 256 KB tail readContext reads: Claude Code writes about 1.6 MB of summary and attachments after
   it before the next turn (measured 12-26). So each transcript is scanned on its own, forward, from where its last scan
   stopped; the first scan starts autoCompactSeen.scanBytes before its end. Each transcript keeps its own last
   `trigger: "auto"` point (except as the #11874 note below says), for the model of the last main-chain turn before it (none when no turn before it was
   scanned). A point is not lent to another transcript: agents on one model can run different windows. A reading past
   the point drops it (kosmos#12051): Claude Code's automatic compaction size varies between compactions of one agent
   (one agent 12-31: 220,057, 200,669, then 201,491 and still running at 216,339), so a reading past the last point
   shows the point was not where it compacts this time, and is not "full". */
const COMPACT_FILES_KEPT = 500;
/* kosmos#11874: a row under COMPACT_FLOOR of its model's limitFor limit does not become the point (1976 automatic
   rows on the fleet Mac 12-26: smallest 200,074 against 1M). A scan reads chunkBytes at a time. A line longer than
   longLineBytes (or chunkBytes, if larger) is never parsed, finished or not. A row whose model is not known does not
   replace a point whose model is. */
const COMPACT_FLOOR = 0.02;
const autoCompactSeen = { scans: new Map(), scanBytes: 8 * 1024 * 1024, chunkBytes: 1024 * 1024, longLineBytes: 4 * 1024 * 1024 };
function scanCompactLine(scan, line) {
  if (line.includes('"compact_boundary"')) {
    let row = null;
    try { row = JSON.parse(line); } catch { row = null; }
    const meta = row && row.type === 'system' && row.subtype === 'compact_boundary' ? row.compactMetadata : null;
    const pre = meta ? Number(meta.preTokens) : 0;
    const limit = meta && scan.model ? limitFor(scan.model) : null;
    const low = limit ? pre < limit.limit * COMPACT_FLOOR : false;
    if (meta && meta.trigger === 'auto' && pre > 0 && !low && (scan.model || !scan.point)) scan.point = { pre, model: scan.model };
    if (meta) return;
  }
  if (!line.includes('"usage":{') || line.includes('"isSidechain":true')) return;
  const m = /"model":"([^"<][^"]*)"/.exec(line);
  if (m) scan.model = m[1];
}
/* This transcript's scan, brought up to date with what was appended since the last one, or null when it cannot be
   read: { scannedTo, model, point, partial }. `partial`: the bytes at scannedTo are the middle of a line to skip.
   A file shorter than what was scanned is scanned again from scanBytes
   before its end; so is one grown by more than scanBytes since, keeping its point. */
function compactionScan(file) {
  if (!file) return null;
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const size = fs.fstatSync(fd).size;
    let scan = autoCompactSeen.scans.get(file);
    if (!scan || size < scan.scannedTo || size - scan.scannedTo > autoCompactSeen.scanBytes) {
      const from = Math.max(0, size - autoCompactSeen.scanBytes);
      const kept = scan && size >= scan.scannedTo ? scan.point : null;
      scan = { scannedTo: from, model: null, point: kept, partial: from > 0 };
    }
    if (size > scan.scannedTo) {
      const buf = Buffer.allocUnsafe(Math.min(autoCompactSeen.chunkBytes, size - scan.scannedTo));
      let at = scan.scannedTo;
      const longLine = Math.max(autoCompactSeen.longLineBytes, autoCompactSeen.chunkBytes);
      let pieces = [];
      let pending = 0;
      while (at < size) {
        const n = fs.readSync(fd, buf, 0, Math.min(buf.length, size - at), at);
        if (n <= 0) break;
        at += n;
        const view = buf.subarray(0, n);
        const end = view.lastIndexOf(10);
        if (end < 0) {
          if (scan.partial) { scan.scannedTo = at; continue; }
          pending += n;
          if (pending > longLine) {
            scan.partial = true;
            scan.scannedTo = at;
            pieces = [];
            pending = 0;
          } else pieces.push(Buffer.from(view));
          continue;
        }
        const skipFirst = scan.partial || pending + view.indexOf(10) > longLine;
        const head = skipFirst ? [] : pieces;
        const text = head.length ? Buffer.concat([...head, view.subarray(0, end)]) : view.subarray(0, end);
        const lines = text.toString('utf8').split('\n');
        for (let i = skipFirst ? 1 : 0; i < lines.length; i++) scanCompactLine(scan, lines[i]);
        scan.partial = false;
        scan.scannedTo = at - n + end + 1;
        pieces = end + 1 < n ? [Buffer.from(view.subarray(end + 1))] : [];
        pending = n - end - 1;
      }
    }
    autoCompactSeen.scans.delete(file);
    autoCompactSeen.scans.set(file, scan);
    if (autoCompactSeen.scans.size > COMPACT_FILES_KEPT) autoCompactSeen.scans.delete(autoCompactSeen.scans.keys().next().value);
    return scan;
  } catch {
    return null;
  } finally {
    if (fd !== undefined) try { fs.closeSync(fd); } catch { /* ignore */ }
  }
}
/* The ceiling a fill of `tokens` in `file` is measured against: limitFor's, or this transcript's lower automatic
   compaction point. Never higher than limitFor's. Up to the point, it was watched, so it is not assumed (kosmos#11874,
   Mona Lisa 12-26: the "assumed rather than watched" note is not true of it); a reading past it drops it, and is
   measured against limitFor's figure with its assumed flag (kosmos#12051). */
function ceilingFor(model, file, tokens) {
  const found = limitFor(model);
  if (!found) return null;
  const scan = compactionScan(file);
  const own = scan && scan.point && scan.point.model === model ? scan.point : null;
  if (!own) return found;
  if (tokens > own.pre) {
    scan.point = null;
    return found;
  }
  return own.pre < found.limit ? { limit: own.pre, assumed: false } : found;
}
function limitFor(model) {
  if (!model) return null;
  const bedrock = BEDROCK_MODEL_ID.exec(model);
  if (bedrock) return limitFor(bedrock[1]);   // #9760: its memory is the Claude model's
  if (CONTEXT_LIMITS[model]) return { limit: CONTEXT_LIMITS[model], assumed: false };
  const undated = model.replace(/-\d{8}$/, '');
  if (CONTEXT_LIMITS[undated]) return { limit: CONTEXT_LIMITS[undated], assumed: false };
  if (ASSUMED_LIMIT_MODELS.test(model)) return { limit: ASSUMED_LIMIT, assumed: true };
  if (HAIKU_1M_MODELS.test(undated)) return { limit: ASSUMED_LIMIT, assumed: true };
  // Its own figure, for the reason above: the 1M assumption is not Haiku's.
  if (HAIKU_MODELS.test(model)) return { limit: HAIKU_ASSUMED_LIMIT, assumed: true };
  return null;
}



/**
 * Find the transcript belonging to an agent's CURRENT session.
 *
 * The obvious approach -- guess a project directory from the agent's name --
 * silently reads the wrong file. Claude Code creates a project directory per
 * working directory, agents move between directories, and one agent can
 * therefore own transcripts in several places while another agent's directory
 * looks like a plausible match for a name it does not own. That failure is the
 * dangerous kind: it finds *a* transcript, so it looks like it worked, and
 * reports confident numbers from the wrong session.
 *
 * The registry records each agent's live `session_id`, and a transcript is
 * named for its session id. That is an exact identity, not a resemblance, so
 * we resolve by it and search every project directory for the file.
 */
/**
 * ⚠️ The registry is keyed on the SESSION name, and this function used to
 * reconstruct that name by appending `-discord`.
 *
 * For the existing fleet the two are the same string — the session really is
 * `angel-discord` — so nothing looked wrong. For an agent Kosmos creates, whose
 * session is simply `kosmos-demo`, the reconstruction asks for
 * `kosmos-demo-discord_0.0.json`, which never exists. The entry sitting right
 * beside it is called `kosmos-demo_0.0.json`.
 *
 * The consequence was the last piece of Discord coupling still visible to a
 * user: a created agent showed on the board with its name and its role and then
 * `model unknown` and a dashed, unknowable memory ring, permanently, because no
 * transcript could be found for it. Measured on a real agent created through
 * the product on 2026-08-10.
 *
 * ⚠️ And an entry that says whose it is is CHECKED rather than trusted by its
 * filename. It records its own `session_name`, so we confirm the file belongs to
 * the agent we asked about instead of inferring it from what it is called. An
 * entry with no `session_name` at all cannot be checked and is still taken on
 * its filename, which is the pre-existing behaviour and is said here so the
 * guarantee is not read as broader than it is — a file
 * named for one agent holding another's session id would otherwise produce
 * confident numbers about the wrong conversation, which is the exact failure
 * this whole resolution path was written to avoid.
 */
/**
 * ⚠️ A NAME THAT CANNOT WALK OUT OF THE REGISTRY DIRECTORY.
 *
 * Both arguments below are joined into a filename, and both arrive from tmux —
 * which accepts a `/` in a session name (measured: `tmux new -s 'a/b'`
 * succeeds). So a local session called `../../something-discord` is tied by the
 * legacy suffix arm and would have this function read a JSON file outside the
 * root and take a session id from it.
 *
 * `instructions.registryKey` exists to refuse exactly that, and threading the
 * real session through here routed around it. Rather than import across
 * modules for four lines, the same rule is applied at the point the value
 * becomes a path, which is where it can be checked against what it is about to
 * do.
 */
function registrySafe(value) {
  const name = String(value == null ? '' : value);
  if (!name || name === '.' || name === '..') return null;
  if (/[/\\\0]/.test(name) || name.includes('..')) return null;
  return name;
}

/**
 * ⚠️ AN EMPTY LIST HAS SEVERAL CAUSES AND NOTHING HERE SEPARATES THEM: no
 * entry anywhere, a corrupt entry, an entry with no session id, a name we
 * refuse to build a path from, an entry belonging to a DIFFERENT agent. Some of
 * those mean nothing has ever been registered; others mean we could not or
 * would not look.
 *
 * ⚠️ AND "NO ENTRY ANYWHERE" IS NOT THE CLEAN ABSENCE IT READS AS. The key is
 * `<session>_<window>.<pane>` and this only ever builds `_0.0`, so an agent in
 * pane 0.1 has an entry we never look for; a config root with no
 * `agent-registry` directory has none to find; entries get rotated away.
 *
 * 🔑 SO THE CALLER MUST NOT READ AN EMPTY LIST AS "this agent has never
 * started". An earlier version of this comment asserted exactly that, and the
 * claim is what let a running agent be reported as one that had never run.
 * A previous attempt returned a flag saying WHICH kind of empty this was; it
 * did not help, because the kinds it could tell apart were not the kinds that
 * matter, and it cost a second read of every registry file on every poll.
 */
function sessionIdsFor(sessionName, exactSession) {
  // ⚠️ When the caller knows the REAL session name, only that spelling is
  // tried. The board's name is the session with `-discord` stripped, so `foo`
  // and `foo-discord` are one name and two sessions — and trying both spellings
  // for a name means the surviving card of that collision can show the OTHER
  // agent's model and memory at structured confidence. `snapshot` holds the
  // pane, so it passes the session itself and this ambiguity never arises
  // there; the fallback below is for callers that have only a name.
  // ⚠️ The fallback tries the SUFFIXED spelling FIRST. Callers that hold only a
  // name (`instructions.sessionStartedAt`) used to try that spelling and no
  // other, so leading with the un-suffixed one silently changed which session
  // they resolve when a machine has both — the staleness verdict would then be
  // computed from the wrong agent's transcript. New capability, same order of
  // preference as before.
  const safeExact = exactSession === undefined ? undefined : registrySafe(exactSession);
  const safeName = registrySafe(sessionName);
  // A name we would refuse to build a path from resolves to nothing at all,
  // rather than to a path we then hope is harmless.
  // ⚠️ A REFUSAL, NOT AN ABSENCE. We can see there is a name and are declining
  // to build a path from it — the same shape as the identity refusal further
  // down, and the opposite of "nothing has ever been registered here".
  if (exactSession !== undefined && !safeExact) return [];
  if (!safeName) return [];
  const candidates = safeExact
    ? [`${safeExact}_0.0.json`]
    : [`${safeName}-discord_0.0.json`, `${safeName}_0.0.json`];
  const found = [];
  // ⚠️ CANDIDATE-major, not root-major. The comment above promises the suffixed
  // spelling is preferred, and root-major iteration silently broke that promise
  // on any machine with more than one config root (this one has two): root 1's
  // un-suffixed entry would outrank root 2's suffixed one. A stated order of
  // preference that the loop does not implement is the same class of defect as
  // a safety comment that overstates its guard.
  const roots = configRoots();
  for (const candidate of candidates) {
    for (const root of roots) {
      try {
        const entry = JSON.parse(fs.readFileSync(path.join(root, 'agent-registry', candidate), 'utf8'));
        const owner = String(entry.session_name || '');
        const wanted = exactSession
          ? [exactSession]
          : [sessionName, `${sessionName}-discord`];
        // A registry entry that names a DIFFERENT agent is a collision we
        // deliberately refuse to read across.
        if (owner && !wanted.includes(owner)) continue;
        if (entry.session_id) found.push(entry.session_id);
      } catch { /* try the next candidate */ }
    }
  }
  // ⚠️ ALL of them, in preference order, rather than the first one found.
  // Returning the first meant a caller with only a name (the staleness check)
  // could be handed a session id whose transcript no longer exists, and stop —
  // reporting "no transcript" for an agent whose own transcript was sitting
  // under the other spelling. Registry entries outlive their sessions, so the
  // first match is not necessarily the live one.
  return found;
}

/**
 * The Claude account folder an agent runs on (#3946): its launch job's configDir, or
 * the default ~/.claude when that is null. Null for a non-Claude runner or an agent
 * with no readable job: only Claude accounts have a weekly figure to read.
 */
function claudeAccountDirOf(agentName) {
  let job = null;
  try { job = require('./create').readJob(agentName); } catch { job = null; }
  if (!job) return null;
  if (job.runner && job.runner !== 'claude') return null;
  if (typeof job.configDir === 'string' && job.configDir) return job.configDir;
  try { return path.join(require('./accounts').homeDir(), '.claude'); } catch { return null; }
}

/* #3564: the card's `swarm` field. The transcript is resolved only for a swarm. `owns` tells
   the meter whether a session file in the lead's folder is this agent's: two workdirs can
   flatten to one folder (see byWorkdirDetailed). */
function swarmField(profile, agentName, exactSession) {
  try {
    const swarm = require('./swarm');
    if (!swarm.settingsOf(profile)) return null;
    let calibration = null;
    try { calibration = require('./allowance').readCalibration(claudeAccountDirOf(agentName)); } catch { calibration = null; }
    return swarm.cardField(profile, () => transcriptFor(agentName, exactSession), undefined, ownsFor(agentName), calibration);
  } catch { return null; }
}

/** The meter's `owns` for an agent: whether a session file in its folder is this agent's (see swarmField). */
function ownsFor(agentName) {
  const belongs = workdirBelongs(agentName);
  return (file) => {
    const cwd = transcriptCwd(file);
    return belongs && cwd != null ? belongs(cwd) : null;
  };
}

/**
 * The transcript belonging to THIS session, with no folder fallback.
 *
 * 🛑 SPLIT OUT BECAUSE ONE CALLER MUST NOT TAKE THE FALLBACK. Reading a
 * transcript to show what an agent has been doing is happy with the newest file
 * in its folder. Reading one to establish when the CURRENT session started is
 * not: after a restart the new session has no file yet, so the fallback hands
 * back the previous session's, and its birth time is older than the edit that
 * prompted the restart. The verdict then stays "running on older instructions"
 * forever, with a button that cannot clear it -- only speaking to the agent
 * could, because that is what creates the new file. Josh pressed it three times
 * on 2026-08-22; the restart had worked every time (found by Splinter).
 */
function transcriptForSession(agentName, exactSession) {
  for (const sessionId of sessionIdsFor(agentName, exactSession)) {
    for (const root of configRoots()) {
      const projects = path.join(root, 'projects');
      let dirs;
      try { dirs = fs.readdirSync(projects); } catch { continue; }
      for (const d of dirs) {
        const candidate = path.join(projects, d, `${sessionId}.jsonl`);
        if (fs.existsSync(candidate)) return candidate;
      }
    }
  }
  return null;
}

function transcriptFor(agentName, exactSession) {
  const sessionIds = sessionIdsFor(agentName, exactSession);
  /* 🛑 NO EARLY RETURN HERE ANY MORE, and the early return was the whole bug on
     a clean install. `sessionIdsFor` comes back EMPTY when there is no registry
     to read — which is every machine that is not the fleet's — so returning
     null here made `byWorkdir` below unreachable in exactly the case it exists
     for. Caught by its own test, which is the only reason it is not shipping
     dead: the fix was wired in behind a guard that skipped it. */

  for (const sessionId of sessionIds) {
    for (const root of configRoots()) {
      const projects = path.join(root, 'projects');
      let dirs;
      try {
        dirs = fs.readdirSync(projects);
      } catch {
        continue;
      }
      for (const d of dirs) {
        const candidate = path.join(projects, d, `${sessionId}.jsonl`);
        if (fs.existsSync(candidate)) return candidate;
      }
    }
  }

  // No registry entry, or its session has gone. We deliberately do NOT fall
  // back to guessing by NAME: a wrong transcript produces confident numbers
  // about the wrong conversation, which is worse than no numbers at all.
  // 📌 `byWorkdir` below is not that. It keys on the folder Kosmos itself
  // launched the agent in, and then VERIFIES the transcript says the same
  // folder before using it. See its own note.
  return byWorkdir(agentName);
}

/**
 * The transcript found from the folder Kosmos launched the agent in.
 *
 * 🛑 THE REGISTRY THIS FILE READS IS NOT WRITTEN BY CLAUDE CODE, AND NOT BY
 * KOSMOS. On the fleet machine where every one of these code paths was built,
 * `~/.claude/agent-registry/` is written by `~/.claude/scripts/lib/session-recovery.sh`
 * — local tooling that has nothing to do with this product. Kosmos only ever
 * READ that folder; nothing in this repo writes it.
 *
 * ⚠️ SO MEMORY HAS NEVER WORKED FOR ANYBODY WHO IS NOT US. Josh, 2026-08-21, on
 * a clean install: `ls: /Users/<user>/.claude/agent-registry/: No such file or
 * directory`, and every agent on his board reading "Unknown". Not four agents
 * misbehaving — the normal case, on a machine without our fleet's scripts. The
 * development machine had a file the product depended on and did not create,
 * which is why the gap survived every test: they all ran here.
 *
 * 🔑 WHAT THIS USES INSTEAD IS SOMETHING KOSMOS ALREADY KNOWS. Claude Code
 * writes each transcript to `<root>/projects/<the-launch-directory>/<id>.jsonl`,
 * with the directory's path flattened — every character that is not a letter or
 * a digit becomes a dash. For example `/Users/example/.openclaw-workspace`
 * is stored as `-Users-example--openclaw-workspace`, and the naive
 * `[^A-Za-z0-9] -> -` reproduces it exactly, double dash and all. And the
 * supervisor launches every agent with `-c "$WORKDIR"`, one folder per agent,
 * created by `create.js`. So the folder is derivable from the agent's name.
 *
 * ⚠️ AND THE GUESS IS VERIFIED RATHER THAN TRUSTED, which is what makes this
 * different from the name-guessing the comment above refuses. Two paths CAN
 * flatten to one directory (`a.b` and `a-b` both become `a-b`), so the chosen
 * transcript is opened and its own `cwd` compared against the folder we meant.
 * A mismatch is refused, not used. A wrong reading is the one outcome worth
 * more than a missing one.
 */
function byWorkdir(agentName) {
  return byWorkdirDetailed(agentName).file;
}

/**
 * The same search, keeping WHICH of two worlds it found.
 *
 * 🛑 IT RETURNED ONE NULL FOR TWO OPPOSITE FACTS, which is the third instance of
 * that shape tonight after `because` and `ceilingAssumed`:
 *
 *   no folder, or no transcripts in it   Claude Code has never written there
 *   transcripts, none whose cwd matches  something IS wrong
 *
 * The first is an agent that has not started a session. The second is a fault.
 * Collapsed into `null`, the caller could only ever say the second, so a
 * brand-new agent that has never spoken was greeted with "could not be read" —
 * Josh's Ava, minutes old and sitting at her prompt, 2026-08-21.
 */
function byWorkdirDetailed(agentName) {
  const nothing = { file: null, sawTranscripts: false };
  const belongs = workdirBelongs(agentName);
  if (!belongs) return nothing;
  const { dir, canon } = belongs;

  /* 🔑 #2406: FLATTEN AND COMPARE THE ON-DISK CANONICAL SPELLING, NOT THE RAW
     RECORDED PATH. The agent is launched through the launchd `WorkingDirectory =
     workerDir(name)` key (create.js), and Claude Code writes its transcript under
     `projects/<flatten(process.cwd())>/` -- and process.cwd() is the path getcwd
     hands back, which resolves CASE and SYMLINKS. So a folder recorded as
     `.../work` but stored on disk as `.../Work` (exactly Josh's imported seed
     agents, 2026-09-07, whose "Work" folder he named himself) has its transcript
     under `projects/<flatten("...Work...")>/`, while this reader used
     `flatten("...work...")` -- a DIFFERENT directory, because flatten is
     case-sensitive -- and found nothing, so a running agent read as "we cannot
     find a transcript". It is a property of the PATH, not the runtime, which is
     why the Claude and OpenAI context rings broke together.

     This is the SAME divergence already fixed for the codex trust key in #2129/#5
     (create.js trustCodexFolder), so it reuses the SAME helper rather than growing
     a second answer. `canonicalOnDisk` recovers the stored case, resolves symlinks
     and the macOS `/private` twin, and falls back to path.resolve when the folder
     is gone. Strictly additive: with no divergence canon is the resolved raw path,
     flatten(canon) === flatten(dir), and nothing changes for the common case. */
  const flatten = (p) => String(p).replace(/[^A-Za-z0-9]/g, '-');
  // Both spellings, deduped: the canonical folder the runner actually wrote into,
  // and the raw recorded one (identical when there is no case/symlink divergence).
  const flats = [...new Set([flatten(canon), flatten(dir)])];
  let sawTranscripts = false;

  // Gather candidates from EVERY searched folder first, then rank globally.
  // ⚠️ Collecting across the (canon, raw) folders before sorting keeps the
  // "newest first" invariant honest: were both folders populated, a per-folder
  // return would hand back the first folder's newest rather than the newest
  // overall. In practice getcwd canonicalizes, so real transcripts only land in
  // `flatten(canon)` and the two folders do not both fill -- but the ranking
  // must not depend on that being true.
  const candidates = [];
  for (const root of configRoots()) {
    for (const flat of flats) {
      const projects = path.join(root, 'projects', flat);
      let names;
      try { names = fs.readdirSync(projects); } catch { continue; }
      const jsonl = names.filter((n) => n.endsWith('.jsonl'));
      if (!jsonl.length) continue;
      // Something has been written for this agent, whether or not it turns out to
      // be readable. That fact is what separates "has not started" from "broken".
      sawTranscripts = true;
      for (const n of jsonl) {
        const full = path.join(projects, n);
        let mtime = 0;
        try { mtime = fs.statSync(full).mtimeMs; } catch { continue; }
        if (mtime > 0) candidates.push({ full, mtime });
      }
    }
  }
  // Newest first ACROSS every candidate folder: a running agent is writing to
  // its current session, and a restarted one has older ones beside it.
  candidates.sort((a, b) => b.mtime - a.mtime);
  for (const f of candidates) {
    if (belongs(transcriptCwd(f.full))) return { file: f.full, sawTranscripts };
  }
  return { file: null, sawTranscripts };
}

/**
 * Whether a transcript's recorded cwd is this agent's folder: a predicate over the cwd,
 * carrying `dir` (the recorded workdir) and `canon` (its on-disk spelling), or null when
 * the agent has no workdir we can read.
 *
 * Lazily, and from create.js rather than re-derived here: the workers directory is that
 * module's fact, and a second copy of it would drift the first time somebody moves it.
 * The two-paths-flatten-to-one collision guard: distinct real paths stay distinct under
 * canonicalOnDisk. The direct `=== dir`/`=== canon` arms short-circuit the common case
 * before any per-candidate realpath syscall.
 */
function workdirBelongs(agentName) {
  let dir;
  try { dir = require('./create').workerDir(agentName); } catch { return null; }
  if (!dir) return null;
  const trust = require('./trust');
  const canon = trust.canonicalOnDisk(dir);
  const belongs = (cwd) => cwd != null
    && (cwd === dir || cwd === canon || trust.canonicalOnDisk(cwd) === canon);
  belongs.dir = dir;
  belongs.canon = canon;
  return belongs;
}

/**
 * The working directory a transcript says it belongs to, or null.
 *
 * ⚠️ NOT ON THE FIRST LINE. Measured on a real transcript: line 1 carries only
 * `type`, `mode` and `sessionId`, and the first `cwd` appeared on line 5. So a
 * few lines are read rather than one, and a file that never says is refused
 * rather than assumed to match.
 */
/**
 * Has Kosmos launched this agent somewhere nothing has yet been written?
 *
 * ⚠️ TRUE ONLY WHEN BOTH HALVES HOLD — see the long note at the caller. The
 * JOB is the half that makes the folder's emptiness mean anything: without
 * it, an empty folder says only that the agent did not run HERE.
 *
 * 🛑 AND "THE JOB" WAS SPELLED "a .plist" (#570, roadmap §3b), so on Windows —
 * where the job is a Scheduled Task and no plist is ever written — this half
 * was false for every agent, and a Windows agent Kosmos had just made fell
 * through to `neverRecorded`'s "made before Kosmos recorded this". False, about
 * the one thing Kosmos is certain of. `create.hasJob` is the shared answer now;
 * `platform` is injected so a Mac can drive the win32 arm, and defaults to the
 * real one.
 *
 * 📌 Any error reading either fact answers FALSE, so an unreadable machine
 * falls back to the admission rather than to a claim about the agent's life.
 */
function notYetStarted(agentName, platform) {
  let managed = false;
  try { managed = require('./create').hasJob(agentName, platform); } catch { return false; }
  if (!managed) return false;
  try { return byWorkdirDetailed(agentName).sawTranscripts === false; } catch { return false; }
}

/**
 * No launch job at all: made (or hand-started) before Kosmos recorded how it
 * starts. The same job gate `notYetStarted` trusts, inverted, and it FAILS
 * TOWARD FALSE: a wrong "never recorded" asserts provenance about an agent we
 * could not check, while a wrong false only leaves the ordinary admission,
 * which is vague but not a claim. Which is why this is create.jobMissing and
 * not a negated existence check: only a PROVEN absence counts, and a look that
 * failed answers "could not check" and stays false. Callers must apply it only
 * to a pane tied to the name (`isNamedOurs`); this function knows jobs, not panes.
 *
 * 📌 On win32 the proof is `schtasks` saying there is no such task, not a
 * missing file — see create.jobPresence. `platform` is injected for the same
 * reason it is above.
 */
function neverRecorded(agentName, platform) {
  // require at CALL time: create.js requires status.js at load, so a
  // top-level require here would be a cycle landing half-initialized.
  try { return require('./create').jobMissing(agentName, platform) === true; } catch { return false; }
}

function transcriptCwd(file) {
  const text = headBytes(file, 65536);
  if (text === null) return null;
  const lines = text.split('\n');
  // Bounded: this runs per agent per snapshot, and the answer is at the top.
  for (const line of lines.slice(0, 40)) {
    if (!line || line.charAt(0) !== '{') continue;
    let row;
    try { row = JSON.parse(line); } catch { continue; }
    if (row && typeof row.cwd === 'string' && row.cwd) return row.cwd;
  }
  return null;
}

/**
 * Read the tail of a file without loading all of it. Transcripts reach 8MB+.
 *
 * ⚠️ IT ALSO REPORTS WHETHER IT SAW THE WHOLE FILE, and that is not a detail.
 * A caller that concludes "there is no usage data here" from a 256KB WINDOW is
 * making a claim about a file it did not read: one oversized tool result at the
 * end of an 8MB transcript pushes every usage row out of view, and a heavily
 * used agent then reports as one that has never used any memory. Truncation is
 * knowable — `size > bytes` — so it is answered rather than assumed.
 */
function tailBytes(file, bytes = 262144) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const size = fs.fstatSync(fd).size;
    const start = Math.max(0, size - bytes);
    const buf = Buffer.alloc(Math.min(bytes, size));
    fs.readSync(fd, buf, 0, buf.length, start);
    // ⚠️ RETURNED, not stashed in a module variable. The first version of this
    // set a shared flag that the caller read on the next line, which works and
    // is one interleaved call away from a verdict computed about a different
    // file. The fact belongs to the read.
    return { text: buf.toString('utf8'), whole: size <= bytes };
  } catch {
    return { text: null, whole: false };
  } finally {
    if (fd !== undefined) try { fs.closeSync(fd); } catch { /* ignore */ }
  }
}

/**
 * The FIRST bytes of a file, which is the opposite of its sibling above.
 *
 * ⚠️ `tailBytes` READS THE END, and the first version of `transcriptCwd` used
 * it and then took `slice(0, 40)` — which on any transcript over 64KB is forty
 * lines from the middle of the file, not the top, dressed as the top. The
 * verification would still usually have worked, because `cwd` repeats on most
 * rows, and "usually works for a reason you did not intend" is how a check
 * stops being one.
 */
function headBytes(file, bytes) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(bytes);
    const read = fs.readSync(fd, buf, 0, bytes, 0);
    return buf.slice(0, read).toString('utf8');
  } catch {
    return null;
  } finally {
    if (fd !== undefined) try { fs.closeSync(fd); } catch { /* ignore */ }
  }
}

/**
 * ⚠️ TWO DIFFERENT ANSWERS WERE SHARING ONE WORD, and the card said the one
 * that is a CLAIM.
 *
 *     nothing has been recorded yet   an admission: we looked, there is
 *                                     nothing there to look at
 *     we could not read it            a claim: something exists and we failed
 *
 * A thirty-second-old agent is the first. The card said "Unknown" and the ring
 * said "Memory could not be read", so a brand-new agent read as a fault — which
 * is why Josh screenshotted a working agent and asked how to stop it.
 *
 * 🔑 Mona Lisa's rule, and the reason the split resolves the way it does:
 * WHEN A CASE CANNOT BE ASSIGNED WITHOUT A THRESHOLD, IT GOES TO UNKNOWN.
 * "Not yet" is a claim about where an agent is in its life; "unknown" is an
 * admission about what we can see, and a wrong claim is worse than a vague
 * admission. So ambiguity resolves toward the admission every time.
 *
 * ⚠️ AND `notYet` IS DECIDED ON WHAT THE CODE ALREADY DISTINGUISHES, never on
 * the agent's age. Age would have been a threshold wearing a dimension's
 * clothes: it looks principled, and the number is somebody's guess.
 */

/**
 * #2257: the context-ring result SHAPES, shared by the Claude reader
 * (`readContext`) and the Codex reader (`readCodexContext`) so both providers say
 * the SAME sentence about the same condition -- the `NO_READING` principle,
 * extended to the not-started / never-recorded / measured / unscaled cases. A
 * single source is also what the memory-panel wording pins protect: a second
 * inline copy of a sentence drifts, and the pin fires precisely to stop that.
 */
const NONE_BASE = { tokens: null, percent: null, confidence: CONFIDENCE.NONE };
function notYetResult() {
  /* ⚠️ NOT "it has not started a session yet" -- "session" is agent vocabulary;
     this sentence is read by the person on the Memory panel (Mona Lisa's jargon
     rule). Nobody needs to know a session exists to understand nothing has
     happened yet. */
  return { ...NONE_BASE, notYet: true, because: 'it has not done anything yet' };
}
function neverRecordedResult() {
  return { ...NONE_BASE, notYet: false, neverRecorded: true,
           because: 'made before Kosmos recorded this, so there is no record to read' };
}
function measuredResult(tokens, ceiling, assumed) {
  const percent = Math.round((tokens / ceiling) * 100);
  return {
    tokens,
    percent: Math.min(100, percent),
    overCeiling: percent > 100,
    notYet: false,
    ceiling,
    ceilingAssumed: assumed,
    confidence: CONFIDENCE.STRUCTURED,
    because: assumed
      ? 'measured, against a limit we have assumed rather than watched'
      : 'measured, against a limit we have watched it hit',
  };
}
function noCeilingResult(tokens, model) {
  /* ⚠️ `noCeiling` is an EXPLICIT flag, not a null the UI has to infer: the
     surfaces need to tell "we read it and cannot scale it" from "we could not
     read it", and every other shape leaves `ceiling` undefined rather than null. */
  return {
    tokens,
    percent: null,
    ceiling: null,
    ceilingSource: null,
    notYet: false,
    noCeiling: true,
    confidence: CONFIDENCE.STRUCTURED,
    because: `measured, but we do not know how much ${model || 'this model'} can hold`,
  };
}

function readContext(agentName, model, exactSession) {
  const file = transcriptFor(agentName, exactSession);
  if (!file) {
    // ⚠️ TWO STATES COLLAPSED INTO ONE `null` HERE. No registry entry means
    // Claude Code has never registered a session for this agent, so there has
    // never been anywhere to look. An entry whose file is GONE is the other
    // thing entirely: it was read once and is not there now, and calling that
    // "not yet" would be false in a specific way rather than merely vague.
    // 🛑 NO TRANSCRIPT IS ALWAYS THE ADMISSION, and three attempts at being
    // cleverer than that were all wrong in the same direction.
    //
    // "No entry" reads like a clean absence and is not one. The registry key is
    // <session>_<window>.<pane> and we only ever build `_0.0`, so an agent in
    // pane 0.1 has one we never look for; a config root with no agent-registry
    // directory has none to find; an entry can be rotated away; the file can be
    // unreadable. Some of those mean the agent never started and some mean it
    // has been running for hours, and NOTHING HERE SEPARATES THEM.
    //
    // ⚠️ I TRIED TO SEPARATE THEM WITH "IS THE PANE RUNNING CLAUDE", which is a
    // fact the caller holds, and it was wrong three ways: `node` is a real
    // Claude install (npm-global fronts as node) and reads as not-running; a
    // truncated tmux line has no command at all and reads as not-running, while
    // `classify` two hundred lines up refuses that same input as "we could not
    // tell what it is doing"; and a crashed agent's pane is a shell, which is a
    // first-class state in this file. Each one produced "it has not started a
    // session yet" on an agent that plainly had.
    //
    // 🔑 The rule was there the whole time: a case that cannot be separated
    // WITHOUT A THRESHOLD resolves to the admission. This one cannot be
    // separated at all, so it resolves there unconditionally, and the two extra
    // registry reads I added to try go with it.
    /**
     * 🔑 AND ONE OF THOSE CASES CAN NOW BE SEPARATED, WHICH THE PARAGRAPH ABOVE
     * COULD NOT DO WHEN IT WAS WRITTEN.
     *
     * Every reason it lists is a REGISTRY reason — a key we never build, a
     * missing agent-registry directory, a rotated entry, an unreadable file —
     * and it is right that none of them separates "never started" from "running
     * for hours". 0.2.21 stopped depending on that registry, and the signal it
     * replaced it with is a different fact: the agent's OWN folder, the one
     * Kosmos created and launched it in.
     *
     * ⚠️ TWO CONDITIONS, AND NEITHER IS SUFFICIENT ALONE:
     *
     *   we wrote its plist AND nothing has been written at its folder
     *       -> Kosmos launched it there, so there is nowhere else it could
     *          have written. It has not started a session.  -> notYet
     *   we wrote its plist AND transcripts exist but none match
     *       -> something IS wrong.                          -> the admission
     *   we did not write its plist
     *       -> we cannot say where it ran.                  -> the admission
     *
     * 🛑 THE PLIST GATE IS LOAD-BEARING AND THE FOLDER CHECK ALONE IS A LIE.
     * Rick, 2026-08-21, diagnosed his own case: no plist at all, never launched
     * by our supervisor, running for hours. His expected folder is empty, so the
     * folder check on its own would announce that a working agent had never
     * started — the wrong-claim direction this file refuses. The gate is a fact
     * about OUR bookkeeping rather than a threshold, which is why it survives
     * the rule that killed the age heuristic.
     *
     * 📌 Mona Lisa ruled this shape and corrected two attempts at the
     * discriminator on the way, including one that 0.2.21 had invalidated
     * ninety minutes earlier: `sessionIdsFor` returning nothing used to mean
     * "never registered" and now means "this is a normal machine".
     */
    if (notYetStarted(agentName)) return notYetResult();
    /* #149/#150: the no-plist case CAN be separated, by the same bookkeeping
       fact the notYet gate above trusts. "We cannot find a transcript" reads
       as a fault somebody should fix; for an agent Kosmos never recorded a
       launch file for, the truth is there was never anywhere to look, and no
       amount of restarting fills it in. Only reached for a TIED pane: the
       untied refusal returns before readContext is called. */
    if (neverRecorded(agentName)) return neverRecordedResult();
    return { ...NONE_BASE, notYet: false, because: NO_READING.NO_TRANSCRIPT };
  }
  const { text, whole } = tailBytes(file);
  // ⚠️ `text === null` AND `text === ''` ARE NOT THE SAME ANSWER, and `if
  // (!text)` treated them as one. tailBytes returns null when the read threw
  // and '' when the file is there and empty — which is exactly the state a
  // transcript is in the instant Claude Code opens it. So the newest agent on
  // the machine was reported as one we could not read.
  if (text === null) {
    return { tokens: null, percent: null, confidence: CONFIDENCE.NONE, notYet: false, because: NO_READING.UNREADABLE };
  }
  if (text === '') {
    // ⚠️ AN EMPTY FILE IS NOT EVIDENCE THE AGENT IS NEW. It is evidence about
    // the FILE: a write that failed, a file truncated to zero, a path we
    // resolved to the wrong place, or a session whose first line has not landed
    // yet. Only the last of those is "nothing recorded yet", and nothing here
    // separates them, so the admission.
    //
    // ⚠️ AN EARLIER VERSION OF THIS COMMENT SAID "Claude Code opens a FRESH file
    // when it compacts", and that is FALSE on this machine — compact summaries
    // are appended mid-file (measured: `isCompactSummary` rows at lines 3682 and
    // 7579 of a 9575-line transcript). The verdict was right and the reason was
    // invented, which is worse than a wrong verdict: it would have been believed
    // and reused.
    /* ⚠️ THE COMMENT THIS REPLACES SAID AN EMPTY FILE "tells us about the file
       rather than the agent", and that was right when nothing could tell the
       two apart. For an agent KOSMOS STARTED we now can: it was launched in a
       folder we made, so an empty transcript there is an agent that has not
       spoken, not a file we failed to read. Anything we did not start keeps the
       admission, because it could have run anywhere. Same gate as the
       no-transcript branch above, same reason. */
    return notYetStarted(agentName)
      ? notYetResult()
      : { ...NONE_BASE, notYet: false,
          because: 'its transcript is empty, which tells us about the file rather than the agent' };
  }

  /**
   * 🔑 A SYNTHETIC ROW'S USAGE IS NOT THE AGENT'S USAGE. Claude Code stamps
   * `"model":"<synthetic>"` on rows it writes itself — a usage-limit notice
   * among them — and those rows can carry a `usage` object of their own. Scanned
   * flat, one of them is the agent's memory reading.
   *
   * ⚠️ THIS IS WHAT JOSH ACTUALLY HIT, 2026-08-21. Ava, seconds after a restart:
   * *"Ava's memory could not be read. Usage data was empty."* She had taken no
   * turns; the only usage in her transcript belonged to a row Claude Code had
   * written. Excluding it leaves NO usage at all, and the branch below already
   * reasons that case correctly — read the whole file and find none, and the
   * agent has not used any memory.
   *
   * 📌 SO THE FIX IS AN EXCLUSION, NOT A NEW RULE. I first tried to make a
   * zero-sum usage mean "nothing yet" and that was wrong: a zero sum is either
   * a fresh agent or bad data, the only separator is age, and that threshold is
   * the thing this split refused. Its test says so by name. This changes what
   * COUNTS as a reading rather than what a reading means.
   *
   * ⚠️ Line by line, because a row is the unit that has a model: JSONL puts one
   * object per line, so a line carrying the placeholder is a row we skip whole.
   */
  const usages = text.split('\n')
    .filter((line) => line && !/"model":"<[^"]*>"/.test(line))
    .flatMap((line) => [...line.matchAll(/"usage":\{([^}]*)\}/g)]);
  if (!usages.length) {
    // 🛑 AND ONLY IF WE READ THE WHOLE FILE. `tailBytes` returns the last 256KB
    // of a transcript that can reach 8MB, so "no usage rows" from a truncated
    // window means "none in the part we looked at" — one oversized tool result
    // at the end is enough. Claiming "not yet" there would put "nothing has
    // been recorded, that is normal for a new agent" on the card of an agent
    // sitting at 95%, which is this whole change's bug with the sign flipped.
    // ⚠️ It is separable WITHOUT A THRESHOLD, which is why it is separated:
    // whether the read covered the file is a fact the read already has.
    return whole
      ? { tokens: null, percent: null, confidence: CONFIDENCE.NONE, notYet: true, because: 'it has not used any memory yet' }
      : { tokens: null, percent: null, confidence: CONFIDENCE.NONE, notYet: false, because: 'we could not find a memory reading in the part of the transcript we read' };
  }

  const num = (blob, key) => {
    const m = blob.match(new RegExp(`"${key}":(\\d+)`));
    return m ? Number(m[1]) : 0;
  };
  const last = usages[usages.length - 1][1];
  const tokens = num(last, 'input_tokens') +
                 num(last, 'cache_creation_input_tokens') +
                 num(last, 'cache_read_input_tokens');

  if (!tokens) {
    // ⚠️ UNKNOWN, NOT "not yet", and this is the tie-breaker doing its work.
    // A usage record that sums to zero could be a session that has genuinely
    // done nothing, or data that is wrong. Separating those needs the agent's
    // age, which is the threshold we refused, so it goes to the admission.
    /* ⚠️ STAYS THE ADMISSION, and I tried to change it and was wrong. A usage
       record summing to zero is either an agent that has done nothing or data
       that is wrong, and the only separator anyone has proposed is the agent's
       AGE — the threshold this whole split refused. Its test says so by name.
       📌 What DID fix Josh's case is one branch up: a synthetic row's usage is
       not the agent's usage, so it is not counted at all, and the no-usage
       branch's existing `whole` reasoning takes over. */
    return { tokens: null, percent: null, confidence: CONFIDENCE.NONE, notYet: false, because: 'usage data was empty' };
  }

  const found = ceilingFor(model, file, tokens);   // kosmos#11873
  const ceiling = found && found.limit;

  if (!ceiling) {
    // ⚠️ A SEVENTH CASE, and it is neither of the two the split is about: we
    // READ the memory and cannot express it as a percentage, because we do not
    // know what this model holds. `notYet` is false because something was read;
    // the card still shows the unknown badge, since pctOf is null. Whether
    // Unknown is the right WORD for a measured-but-unscaled agent is a
    // separate question and belongs with the unknown-model cards (#149/#150).
    return noCeilingResult(tokens, model);
  }

  return measuredResult(tokens, ceiling, found.assumed);
}

/**
 * The context ring for a Codex (OpenAI) agent (#2257).
 *
 * 🔑 A DIFFERENT SOURCE, THE SAME SHAPE. `readContext` reads a Claude `.jsonl`
 * transcript; a Codex agent does not write one, so that path returned
 * NO_TRANSCRIPT for every OpenAI agent and the ring read "Not yet read" forever
 * regardless of activity. Codex writes a JSONL ROLLOUT instead, and
 * `codexsession.read`, keyed on the launch folder, returns both halves of the
 * ring: the window (the tool states it on `task_started`) and the used tokens
 * (the last `token_count` event's `last_token_usage.input_tokens` -- the last
 * prompt, i.e. current window occupancy; see codexsession.js's note on why the
 * cumulative total is the wrong number).
 *
 * ⭐ THE CEILING IS MEASURED, NOT ASSUMED. Claude's limit is a number we guess
 * ("against a limit we have assumed"); Codex states its own window, so
 * `ceilingAssumed` is false and this ring rests on a firmer footing.
 *
 * ⚠️ THE not-yet / admission SPLIT IS THE SAME as `readContext`'s, and reuses the
 * same provider-agnostic bookkeeping (`notYetStarted`/`neverRecorded`): a Codex
 * agent Kosmos launched (plist) with no rollout has not started; anything else
 * with no reading is the admission. The reasons come from the shared `NO_READING`,
 * so a person cannot tell which provider an agent runs on from the words.
 *
 * 📌 SCOPE: this reads the fill from a MATCHED rollout. `codexsession.forWorkdir`
 * now matches on `trust.canonicalOnDisk` (realpathSync.native -- folds the `/private`
 * twin AND case, exactly as codex's std::fs::canonicalize wrote `meta.cwd`), so a
 * case-divergent launch folder matches its rollout. That door -- the #2406 class --
 * was closed by the #2417 canonicalOnDisk sweep.
 */
/* Where a Codex agent's session files are: its launch folder and its own Codex home, or null when it has none to
   read (not a Codex agent, or its job cannot be read). Shared by readCodexSession and codexAnswerTo (kosmos#9496). */
function codexSessionPlace(agentName) {
  const create = require('./create');
  let dir;
  try { dir = create.workerDir(agentName); } catch { dir = null; }
  /* #2906: read the TARGET agent's OWN Codex account home, not the board process's.
     The status reader runs under the board's CODEX_HOME; a multi-account agent records
     its rollout under its own account home (the launch job's CODEX_HOME, surfaced as
     job.configDir), so reading the board's home returned found:false ("Not yet read")
     for a live agent on another account. Resolve the agent's launch job and read its
     home. FAIL CLOSED -- never fall back to the board's account -- when the job is
     missing, malformed, or not a codex runner; a null configDir is a DEFAULT-account
     codex agent, which resolves through defaultAgentCodexHome() (never the board's). */
  let job;
  try { job = create.readJob(agentName); } catch { job = null; }
  if (!dir || !job || job.runner !== 'codex') return null;
  /* #4592: launched agents now write rollouts into a private runtime home, not
     the selected account home. Fall back to the account home only until an
     existing agent has been relaunched and its runtime directory exists. Once
     it exists, an empty sessions tree is truthful: that launch has not turned. */
  const runtimeHome = require('./codexruntime').forAgent(agentName);
  const home = fs.existsSync(runtimeHome)
    ? runtimeHome
    : (job.configDir || create.defaultAgentCodexHome());
  return { dir, home };
}

/* #2413: resolve a codex agent's launch folder to its rollout session, ONCE. Both the
   OpenAI liveness overlay (codexCompletionAt) and the context ring (readCodexContext)
   need it, and codexsession.read WALKS THE SESSIONS TREE (rollouts() + a metaOf on each
   file) to match by workdir -- so deriving it twice per codex pane per sweep is real
   avoidable work. snapshot() reads it once and threads it into both. Mirrors the read
   readCodexContext used to do inline, including the {found:false} fallbacks for an
   unresolvable folder or a read that throws. */
function readCodexSession(agentName) {
  const at = codexSessionPlace(agentName);
  if (!at) return { found: false };
  let sess;
  try { sess = require('./codexsession').read(at.dir, at.home); }
  catch { return { found: false }; }
  return withoutModelFromBeforeJob(sess, agentName);
}

/* kosmos#9496: whether a Codex agent took in the message holding `needle` and finished a turn after it, read from
   the same folder and Codex home as readCodexSession (codexsession.answerTo, which may read a few of its sessions). { found: false } for an agent that is not a
   Codex one, or whose file cannot be read. */
function codexAnswerTo(agentName, needle, since) {
  const at = codexSessionPlace(agentName);
  if (!at) return { found: false };
  try { return require('./codexsession').answerTo(at.dir, at.home, needle, undefined, since); }
  catch { return { found: false }; }
}

/* #4416 (iteration 5): codex creates its rollout LAZILY, on the first turn, not at launch (measured 2026-09-28,
   codex-cli 0.149.1: idle at its prompt for 30 s, no rollout). So right after Kosmos switches a Codex agent's model
   (setModel rewrites the job, then restarts it), the newest rollout for the folder is still the OLD session's, and its
   turn_context names the OLD model: the card would say it confidently until the first turn. A rollout last written
   BEFORE the job file was cannot speak for the job that is running now, so its model is dropped and the card falls
   back to the job's planned model (server.js plannedFor), exactly as for an agent with no turn yet. Only the model:
   the context ring and the rest still read the rollout. On any stat failure the reading is left as it was. Also drops
   it after an account change (the job is rewritten too), which costs at most "OpenAI" until the next turn, never
   a wrong name.
   kosmos#8466: on Windows the job's file is the one Task Scheduler keeps the task in (win32job.taskFilePath, kosmos#8454);
   this used to return early there, so after a model change a Windows card named the OLD model until the first turn.
   When the reading is dropped the card shows the job's planned model. That is wrong only when a session is still
   running a model other than the job's while its reading is dropped: a model change whose restart failed (as on
   macOS), or a model changed inside the Codex session. On Windows the task file also moves when a world switch or a
   removal switches the task off but cannot stop it (/Change /DISABLE and /ENABLE rewrite the file, measured), which
   drops the reading of a session still running. */
function withoutModelFromBeforeJob(sess, agentName) {
  if (!sess || !sess.found || !sess.model || !sess.file) return sess;
  if (writtenBeforeJob(sess.file, agentName)) return { ...sess, model: null };
  return sess;
}

/* Whether `file` (a session record) was last written before the agent's job file was: only that the job was rewritten
   after the record, NOT that its model changed. A model change rewrites the job, but so do an account move and a
   provider switch, and on Windows /Change /DISABLE and /ENABLE (a stop and start, a world switch, a removal that cannot
   stop it) move the task file's time; a plain Kosmos restart does not (measured 11-16 on the Windows box: the task file
   kept its time through POST /restart). Each caller decides what a rewrite means: the Codex rule
   (withoutModelFromBeforeJob) stays on the time alone, on purpose, since its cost is the job's model until the next
   turn; the Claude rule (readModel, kosmos#8601) also needs the job to name another model, because there `model` feeds
   the context ring and whoami as well. One job-file lookup for both, so the platforms cannot drift. Any stat that
   fails (no job: a fleet agent, an untied pane) is "no", which changes nothing. */
function writtenBeforeJob(file, agentName) {
  const jobAt = jobMtime(agentName);
  return jobAt !== null && fileBefore(file, jobAt);
}

/* Whether `file` was last written before `jobAt` (ms). A stat that fails is "no", in one place for both rules. */
function fileBefore(file, jobAt) {
  try { return jobAt > fs.statSync(file).mtimeMs; } catch { return false; }
}

/* The agent's job file's time (ms), or null when it has none or it cannot be read: the one job-file lookup the Codex
   rule (writtenBeforeJob) and the Claude rule (readBeforeJob) share, one stat per call.
   kosmos#8605: no worldId is passed, so each lookup (plistPath, unitPath, taskFilePath) falls back to THIS process's
   own jobs, never another world's: plistPath through create.launchScope (its world, or on a live macOS throwaway
   board its job folder's scope, kosmos#8860), unitPath and taskFilePath through launchidentity.currentWorldId.
   readModel's own-session test (kosmos#8610) takes the bare name or this world's launch key, the two shapes this
   world's own agents' sessions come in (Windows rows are the bare name in every world); another world's sessions are
   filtered out before readModel (parsePanes). */
function jobMtime(agentName) {
  try {
    // #4918 review 11: on Linux the job file is the agent's systemd unit, not a plist (which never exists there).
    // kosmos#8466: on Windows it is the Scheduled Task's own file, not a plist (which never exists there either).
    const jobFile = process.platform === 'linux' ? require('./linuxjob').unitPath(agentName)
      : process.platform === 'win32' ? require('./win32job').taskFilePath(agentName)
        : require('./create').plistPath(agentName);
    return fs.statSync(jobFile).mtimeMs;
  } catch { return null; }
}

/* kosmos#8601 review 4: whether the agent has replied at all since its job was written: timed by the newest reply in
   `text` (the transcript tail), else by `file`'s own time. kosmos#8605: the job is stat'd ONCE, first, so an agent with
   no job file (a fleet agent, an untied pane) costs one stat and no tail scan, and one with a job costs one job stat,
   plus a stat of the transcript only when no reply timestamp is in the tail.
   Known gap (kosmos#8605): when the newest reply is the tail's cut first line (the last 64 KB is mostly one large
   tool result or paste), its timestamp cannot be read, the file's time decides, and a prompt sent after the change
   brings the old model back until the next reply, as before #8601 review 4. Narrow; bounded by that reply. */
function readBeforeJob(file, text, agentName) {
  const jobAt = jobMtime(agentName);
  if (jobAt === null) return false;   // nothing to compare with
  const at = newestReplyAt(text);
  return at !== null ? jobAt > at : fileBefore(file, jobAt);
}

/* kosmos#8601: when the agent last replied, read from the newest assistant row's own `timestamp` in the transcript tail.
   Review 4: not the file's own time, because Claude Code appends the person's prompt row as soon as it is sent (and tool
   rows during the turn), so after a model change the first message made the file newer than the job and the OLD model
   read as current again before any reply. Review 6: the newest reply on ANY model, not the row that named the model
   read: modelInText prefers an id the name table knows over a newer one it does not, so after a change to a model not
   yet in the table the read model stays the old one, and timing that old row kept the reading "earlier" through every
   reply on the new model. A reply after the job means the agent has answered since the change, whatever its id; then
   the reading stands, as modelInText chose it. A reply here is hasReplied's test (isReplyLine: not an API error, and
   some real model value on the line) PLUS the row's own model being real, so every reply here is one to hasReplied
   too (not the reverse: a `<synthetic>` row carrying another real model field is a reply only to hasReplied).
   null when no such row with a readable timestamp is in the tail (the caller then uses the file's time). */
function newestReplyAt(text) {
  const s = String(text || '');
  let end = s.length;
  while (end > 0) {
    const start = s.lastIndexOf('\n', end - 1) + 1;
    const line = s.slice(start, end);
    end = start - 1;
    if (!line || !isReplyLine(line)) continue;
    let row;
    try { row = JSON.parse(line); } catch { continue; }   // the tail's first line can be cut
    // isReplyLine (hasReplied's test) rejects API errors and passes a line if ANY "model" value on it does not start with
    // "<", so the row's own model is checked here too: a `<synthetic>` row is never a reply (kosmos#8605 review 2).
    if (!row || row.type !== 'assistant' || !row.message || typeof row.message.model !== 'string') continue;
    if (row.message.model.startsWith('<')) continue;
    const at = Date.parse(row.timestamp);
    return Number.isFinite(at) ? at : null;
  }
  return null;
}

/* kosmos#9965 review 3: the config folder a process reads, from its `ps eww` text: its CLAUDE_CONFIG_DIR, or ~/.claude
   when that is unset. "Unset" only when the text shows the environment at all (a HOME= entry, which the supervisor
   always passes): text with no environment in it is unreadable, null, never the default folder. */
function rootFromPsEnv(text) {
  const t = String(text || '');
  const ccd = require('./loginexpiry').ccdFromPsEnv(t);
  if (ccd) return ccd;
  return /(^|\s)HOME=\S/.test(t) ? path.join(os.homedir(), '.claude') : null;
}
/* kosmos#9965 review 4: the conversation a pane's claude holds, from Claude Code's own record of its process,
   `<config>/sessions/<pid>.json`: { root, sessionId }, or null when it cannot be read. The record follows the
   conversation the process holds, whatever led to it (measured 12-04 on 2.1.337: `/clear` gave it a new id, an
   in-session `/resume` put the resumed id back, and `--resume` starts with that id). The claude is the pane's first
   process (the supervisor execs it) or, when that process has no record, a child of it (/recover-sessions types
   `claude --resume` into a shell). A record counts only when it is an interactive session's, names this process and
   this pane (its `tmux` ends in the pane's id), and was written within two minutes of the process's start. */
async function paneSessionReadAsync(target) {
  try {
    const d = await shDetailAsync(tmuxBin(), ['display-message', '-p', '-t', exactPane(target), '#{pane_pid} #{pane_id}']);
    if (!d.ran || d.status !== 0) return null;
    const [pid, paneId] = String(d.out).trim().split(/\s+/);
    if (!/^\d+$/.test(pid || '') || !/^%\d+$/.test(paneId || '')) return null;
    const kids = await shDetailAsync('pgrep', ['-P', pid]);
    const pids = [pid].concat(kids.ran && kids.status === 0 ? String(kids.out).split(/\s+/).filter((p) => /^\d+$/.test(p)) : []);
    for (const p of pids) {
      const e = await shDetailAsync('ps', ['eww', p]);
      if (!e.ran || e.status !== 0) continue;
      const root = rootFromPsEnv(e.out);
      if (!root) continue;   // a shell: macOS shows no environment for /bin/zsh, so its children are searched
      const recFile = path.join(root, 'sessions', p + '.json');
      /* Review 6: when the pane's own process has a record, it decides alone: its children can be a nested `claude -p`
         a tool started, which inherits the pane and has a conversation of its own. Children are searched only when
         the pane's process has none (a shell, as /recover-sessions leaves). */
      const decides = p === pid && fs.existsSync(recFile);
      let rec;
      try { rec = JSON.parse(fs.readFileSync(recFile, 'utf8')); } catch { if (decides) return null; continue; }   // review 7
      const ok = rec && String(rec.pid) === p && rec.kind === 'interactive' && typeof rec.sessionId === 'string' && /^[A-Za-z0-9-]+$/.test(rec.sessionId)
        && String(rec.tmux || '').endsWith('.' + paneId);
      if (!ok) { if (decides) return null; continue; }
      /* Review 5: a record left by a dead process can name a reused pid (and pane ids restart with the tmux server):
         it counts only when it was written by THIS process, its startedAt within two minutes after the process's own
         start (measured: 1.5 s on this Mac). */
      const ls = await shDetailAsync('ps', ['-o', 'lstart=', '-p', p]);
      const procStartMs = ls.ran && ls.status === 0 ? Date.parse(String(ls.out).trim()) : NaN;
      if (!Number.isFinite(procStartMs) || !Number.isFinite(rec.startedAt)
        || rec.startedAt < procStartMs - 1000 || rec.startedAt - procStartMs > 120000) { if (decides) return null; continue; }
      /* Review 7: the command line, so the caller can see a fork (`--fork-session` starts a NEW conversation id that
         holds the parent's whole context and has no transcript until its first message: measured 12-04, its record
         is shaped exactly like a fresh session's). */
      const c = await shDetailAsync('ps', ['-o', 'command=', '-p', p]);
      const cmd = c.ran && c.status === 0 && String(c.out).trim() ? String(c.out).trim() : null;
      return { root, sessionId: rec.sessionId, procStartMs, cmd };
    }
    return null;
  } catch { return null; }
}
/* kosmos#9965: whether the conversation `sessionId` has begun: false when it has no transcript under `root`'s projects
   (Claude Code writes none before the first message), the folder holds other conversations' transcripts, and the
   process started within a week (an older one may have had its transcript removed by Claude Code's 30-day cleanup);
   true when it has a real reply (hasReplied: not an API error
   or a `<synthetic>` row; a resumed conversation's old replies count); null for everything else, including a
   transcript with no reply yet (review 6: it holds the person's first message). Never throws. */
const NO_FILE_TRUSTED_MS = 7 * 24 * 3600 * 1000;   // well inside Claude Code's 30-day transcript cleanup
function conversationReplied(root, sessionId, opts = {}) {
  if (typeof root !== 'string' || !root || typeof sessionId !== 'string' || !/^[A-Za-z0-9-]+$/.test(sessionId)) return null;
  try {
    const projects = path.join(root, 'projects');
    const found = [];
    for (const dir of fs.readdirSync(projects)) {
      const f = path.join(projects, dir, sessionId + '.jsonl');
      if (fs.existsSync(f)) found.push(f);
    }
    /* Review 5: no file is "never sent anything" only for a process started within a week; an older one may have had
       its transcript removed by Claude Code's cleanup, and then it cannot be told. */
    if (found.length === 0) {
      const age = Date.now() - Number(opts.procStartMs);
      if (!(Number.isFinite(age) && age >= 0 && age < NO_FILE_TRUSTED_MS)) return null;
      /* Review 7: "no transcript" means "not begun" only where this folder records transcripts at all: some other
         conversation's must be there (a folder that keeps none, or a link to a missing volume, cannot be told). */
      for (const dir of fs.readdirSync(projects)) {
        let names = [];
        try { names = fs.readdirSync(path.join(projects, dir)); } catch { continue; }
        if (names.some((n) => n.endsWith('.jsonl'))) return false;
      }
      return null;
    }
    if (found.length > 1) return null;
    /* Review 6: a transcript with no reply still holds the person's first message, which the session knows and the
       next one would not: only no transcript at all is "nothing to hand over". */
    return hasReplied(found[0], '', false) ? true : null;
  } catch { return null; }
}

/* kosmos#8601 review 1: whether the agent's job names a Claude model other than `readId` (the transcript's). Only a
   full id the job names itself counts (`claude-...`, which is what the model picker writes): a job with no model, or a
   short name like "opus", cannot be compared with a transcript's full id, so it is "no" and the reading stands, as
   before. Two ids are the same model when they match once a "[1m]"-style suffix and a snapshot date ("-20251001", or
   "@20251001") are set aside (review 5: a model the name table does not know yet still matches its dated form), or
   when they are shown under the same name. A job that cannot be read is "no".
   kosmos#8605: on Windows plannedModelOf reads the task through win32job.cachedTaskSpec, which this process refreshes
   only on its own install, remove, disable or enable (#2717, #3013). That is right here because every job rewrite
   (create.rewriteAgentJob, behind setModel, setProvider and the account setters) runs in the board process from its
   own routes in server.js and goes through win32job's install or installSteps, whose shared installPlan forgets the
   cached task first; so the board process that reads this has already refreshed it. A rewrite from another process
   would leave the cache on the old model and this would answer "same" (the old bug, silently): a new path that
   changes a model outside the board must forget the cached task. */
function jobNamesAnotherModel(agentName, readId) {
  let planned = null;
  try { planned = require('./create').plannedModelOf(agentName); } catch { planned = null; }
  if (!planned || planned.isDefault || typeof planned.id !== 'string') return false;
  const norm = (id) => String(id).trim().toLowerCase().replace(/\[[^\]]*\]$/, '').replace(/[-@]\d{8}$/, '');
  const job = norm(planned.id);
  const read = norm(readId);
  if (!/^claude-/.test(job)) return false;
  return job !== read && modelDisplayName(job) !== modelDisplayName(read);
}

function readCodexContext(agentName, sess) {
  // `sess` is the pre-read session snapshot() already holds for this pane; read it here
  // only when a direct caller (or a test) did not supply one, so the tick never reads the
  // rollout twice. `undefined` means "not supplied" -- a supplied {found:false} is honoured.
  if (sess === undefined) sess = readCodexSession(agentName);

  // A rollout that EXISTS but could not be read is a genuine read failure, not a
  // fresh agent -- keep that admission rather than collapsing it into "not yet".
  if (!sess.found && sess.because === NO_READING.UNREADABLE) {
    return { ...NONE_BASE, notYet: false, because: NO_READING.UNREADABLE };
  }

  // No rollout matched this folder (`!sess.found`): the same not-started /
  // never-recorded / admission split `readContext` makes for a missing Claude
  // transcript, via the shared result builders. (A rollout that WAS matched but
  // has reported no usage yet is the #2803 guard below, not this ladder.)
  //
  // 🛑 RESIDUAL, STATED RATHER THAN HIDDEN (#2257 scope): `notYetStarted` reads
  // `byWorkdirDetailed`, which looks for a Claude `.jsonl` -- a Codex agent never
  // writes one, so `sawTranscripts` is always false and, for a Kosmos-managed
  // (plist) Codex agent, this resolves to `notYet` before the admissions are
  // reached. So a Codex agent that HAS run but whose rollout `forWorkdir` fails to
  // MATCH re-presents "Not yet read" rather than admitting a fault. It fails SOFT
  // (never a wrong number). The case-divergent match-miss (the #2406 class) that
  // used to be the dominant cause here is now CLOSED -- #2417 switched
  // `forWorkdir` to `trust.canonicalOnDisk`, which folds case; a match-miss now
  // needs some OTHER divergence, which this still soft-handles.
  //
  // #2803: a rollout that WAS matched and read (`sess.found`) but has reported no
  // usage yet (`contextUsed == null`) is a working agent early in its first turn,
  // NOT a missing transcript -- Josh saw a running ChatGPT-subscription agent's
  // Memory tab say "we cannot find a transcript for it". Holding the read session
  // is positive proof the transcript exists, so the notYetStarted / neverRecorded
  // / NO_TRANSCRIPT ladder below -- which can answer "we cannot find a transcript
  // for it" or "made before Kosmos recorded this" -- would be provably false here.
  // Answer `notYet` directly. This guard fires ONLY when the rollout was found, so
  // it leaves the `!sess.found` match-miss path (the #2257 residual above) and its
  // gates completely unchanged.
  if (sess.found && sess.contextUsed == null) return notYetResult();
  if (!sess.found) {
    if (notYetStarted(agentName)) return notYetResult();
    if (neverRecorded(agentName)) return neverRecordedResult();
    return { ...NONE_BASE, notYet: false, because: NO_READING.NO_TRANSCRIPT };
  }

  const tokens = sess.contextUsed;
  // No window means task_started carried none: measured usage, no percentage --
  // the same seventh case readContext has. `model` is null here (the Codex model
  // id is out of scope, #12), which the shared builder renders as "this model".
  if (!sess.contextWindow) return noCeilingResult(tokens, null);
  // The Codex window is MEASURED (task_started), not assumed like Claude's -- so
  // `assumed` is false and the ring rests on a firmer footing.
  return measuredResult(tokens, sess.contextWindow, false);
}

/**
 * #2413: WHEN this Codex agent last completed a real turn, as epoch ms, or null.
 *
 * The OpenAI liveness overlay greens an account row from a WITNESSED completion -- a
 * `token_count` carrying a real `last_token_usage`, which a dead-credential 401
 * reconnect loop never emits (#2790 fixture). This returns that completion's timestamp
 * so the sweep can record an observed `ok` stamped at the moment auth was proven,
 * NEVER off a pane merely scraping WORKING (which a 401 loop also does).
 *
 * 🔑 PURE: derives the timestamp from an ALREADY-READ session, so the caller controls
 * when the rollout is read. snapshot() reads the session once (readCodexSession) and
 * hands the same object to this AND readCodexContext, so the rollout is not walked twice
 * per pane per tick. Best-effort: null on a missing/unread session or an absent
 * completion, which keeps the badge grey (the safe direction) rather than asserting a
 * green it cannot support.
 */
function codexCompletionAt(sess) {
  return sess && sess.found && typeof sess.contextUsedAt === 'number' ? sess.contextUsedAt : null;
}

/* Convenience for a direct caller/test: read the session and derive the completion time
   in one call. snapshot() does NOT use this -- it reads the session once and passes it to
   codexCompletionAt and readCodexContext, so the rollout is read a single time per tick. */
function codexLastCompletionAt(agentName) {
  return codexCompletionAt(readCodexSession(agentName));
}

/* ------------------------------------------------------------------------- *
 * #3296: the GEMINI context ring, the exact sibling of the Codex arm above.
 * A launched Gemini agent does not write a Claude `.jsonl`, so `readContext`
 * returned NO_TRANSCRIPT for it and the ring read "Not yet read" forever -- the
 * #2257 symptom, third provider. `geminisession.read` reads the Gemini session
 * transcript instead and returns codexsession.read's exact contract, which
 * `readGeminiContext` maps into the standard ring shape. Classify (busy/idle
 * pane markers) and the account-badge overlay are DEFERRED to the launcher slice
 * (classify needs a live pane to validate; the badge needs a GOOGLE provider in
 * observed.js) -- the context ring is independent of both.
 * ------------------------------------------------------------------------- */

/* Resolve a Gemini agent's launch folder to its session and read it, ONCE.
   Mirrors readCodexSession: workerDir + readJob, gate on runner 'gemini', read
   the agent's OWN account home (job.configDir), FAIL CLOSED to the default-account
   home only when configDir is null (never the board's). #2906 discipline. */
function readGeminiSession(agentName) {
  const create = require('./create');
  let dir;
  try { dir = create.workerDir(agentName); } catch { dir = null; }
  let job;
  try { job = create.readJob(agentName); } catch { job = null; }
  if (!dir || !job || job.runner !== 'gemini') return { found: false };
  /* #3296 accounts slice: geminiStorageHome, not `job.configDir ||
     defaultAgentGeminiHome()` -- a PER-ACCOUNT gemini agent's configDir is the account
     ROOT (== GEMINI_CLI_HOME); the CLI writes its session data into the `.gemini` subdir
     below it, so the reader home is <configDir>/.gemini. The default (configDir null) is
     unchanged (~/.gemini). This is the SAME helper the birth write uses, so the write
     and the read cannot target different dirs. See create.geminiStorageHome. */
  const home = create.geminiStorageHome(job.configDir);
  let sess;
  try { sess = require('./geminisession').read(dir, home); }
  catch { return { found: false }; }
  /* #5811: the model this job is SET to, from the job already read above (every caller gets it), so the #5804
     "(set to X)" decision (engine/geminimodelswitch.js) needs no second job read per poll. */
  if (sess && sess.found) {
    let planned = null;
    try { planned = create.plannedModelOfJob(job); } catch { planned = null; }
    return { ...sess, planned };
  }
  return sess;
}

/* #4039: the windows of Gemini models, for a transcript that does not state one (neither the Gemini
   CLI nor agy records it). An ASSUMED ceiling, marked assumed (the detail page's Memory box says so,
   assumedCeilingNote, exactly as for Claude's assumed ceiling; the card ring shows the percent).
   Google publishes 1,048,576 for the 2.0 Flash, 2.5 and 3 text models. ⚠️ Any LATER 3.x text model
   (3.8 on agy today) is ASSUMED to keep that window; that is a guess about Google, not a published
   figure, which is why it is only ever an assumed ceiling. 2.0 Pro is left out (its preview had
   2M), and so are the SPECIAL variants (image, tts, native-audio, live, thinking, exp,
   computer-use), some far smaller, rather than drawn at a falsely low percentage. A model this
   does not know keeps the honest no-ceiling reading. */
/* The published window of Google's current Gemini text models, in tokens. */
const GEMINI_TEXT_WINDOW = 1048576;
const GEMINI_WINDOWS = [
  { match: /^gemini-(2\.0-(flash|flash-lite)|2\.5-(pro|flash|flash-lite)|3(\.\d+)?-(pro|flash|flash-lite))(-(preview|latest|high|medium|low|\d{3}|\d{2}-\d{2}|\d{2}-\d{4}))*$/i, window: GEMINI_TEXT_WINDOW },
  // Google's un-versioned aliases, which point at the current 2.5/3.x text models.
  { match: /^gemini-(pro|flash|flash-lite)-latest$/i, window: GEMINI_TEXT_WINDOW },
];
function assumedGeminiWindow(model) {
  if (typeof model !== 'string') return null;
  const hit = GEMINI_WINDOWS.find((w) => w.match.test(model.trim()));
  return hit ? hit.window : null;
}

/* #4039: resolve an Antigravity agent's launch folder to its agy conversation and read it, ONCE.
   Mirrors readGeminiSession: workerDir + readJob, gated on runner 'antigravity'. agy keeps its data
   under ~/.gemini/antigravity-cli (agysession.HOME); a per-account agy home is not a thing yet. */
function readAgySession(agentName) {
  const create = require('./create');
  let dir;
  try { dir = create.workerDir(agentName); } catch { dir = null; }
  let job;
  try { job = create.readJob(agentName); } catch { job = null; }
  if (!dir || !job || job.runner !== 'antigravity') return { found: false };
  try { return require('./agysession').read(dir); }
  catch { return { found: false }; }
}

/* #4039: the ring for an Antigravity agent, the Gemini arm's shape. agy records no window, so the
   percentage is against the model's window, ASSUMED and marked so (assumedGeminiWindow);
   the stated-window branch is for a future agy that records one. */
function readAgyContext(agentName, sess) {
  if (sess === undefined) sess = readAgySession(agentName);
  if (!sess.found && sess.because === NO_READING.UNREADABLE) {
    return { ...NONE_BASE, notYet: false, because: NO_READING.UNREADABLE };
  }
  if (sess.found && sess.contextUsed == null) return notYetResult();
  if (!sess.found) {
    /* ⚠️ The Gemini and Codex arms' residual, the same here: notYetStarted/neverRecorded key off a
       Claude-only `.jsonl` signal, so an agy agent that has run but whose folder is not in agy's
       map can read "not yet" rather than a fault. It fails SOFT (never a wrong number). */
    if (notYetStarted(agentName)) return notYetResult();
    if (neverRecorded(agentName)) return neverRecordedResult();
    return { ...NONE_BASE, notYet: false, because: NO_READING.NO_TRANSCRIPT };
  }
  if (sess.contextWindow) return measuredResult(sess.contextUsed, sess.contextWindow, false);
  const assumed = assumedGeminiWindow(sess.model);
  if (assumed) return measuredResult(sess.contextUsed, assumed, true);
  return noCeilingResult(sess.contextUsed, sess.model || null);
}

function readGeminiContext(agentName, sess) {
  // Same pre-read-once contract as readCodexContext: `undefined` means "not
  // supplied" (read it here); a supplied {found:false} is honoured.
  if (sess === undefined) sess = readGeminiSession(agentName);

  // A transcript that EXISTS but could not be read is a genuine read failure,
  // not a fresh agent -- keep that admission (mirrors readCodexContext).
  if (!sess.found && sess.because === NO_READING.UNREADABLE) {
    return { ...NONE_BASE, notYet: false, because: NO_READING.UNREADABLE };
  }

  // #2803-analog: a transcript that WAS matched and read (`sess.found`) but has
  // reported no usage yet (`contextUsed == null`) is a working agent early in
  // its first turn, NOT a missing transcript -- answer `notYet` directly rather
  // than walking the notYetStarted/neverRecorded/NO_TRANSCRIPT ladder (which
  // would be provably false here, holding the read session is proof it exists).
  if (sess.found && sess.contextUsed == null) return notYetResult();
  if (!sess.found) {
    /* ⚠️ SAME PRE-EXISTING RESIDUAL as the Codex arm (see readCodexContext's note):
       notYetStarted/neverRecorded key off a Claude-only `.jsonl` signal, so a Gemini
       agent that HAS run but whose session forWorkdir fails to MATCH can re-present
       "not yet" rather than an honest fault admission. It fails SOFT (never a wrong
       number). Identical, already-analyzed behavior; noted here so a reader of the
       Gemini arm alone learns it too. */
    if (notYetStarted(agentName)) return notYetResult();
    if (neverRecorded(agentName)) return neverRecordedResult();
    return { ...NONE_BASE, notYet: false, because: NO_READING.NO_TRANSCRIPT };
  }

  const tokens = sess.contextUsed;
  // Gemini's transcript never states its window (contextWindow is structurally
  // null -- the Claude "assumed ceiling" case). Unlike Codex, Gemini names the
  // model, so the window can be assumed from it (below) and the ring can show it.
  // #4039: that left the ring with nothing to draw for every Gemini agent, so a known model's
  // published window is used as an ASSUMED ceiling (the detail page's Memory box says so); an unknown model keeps
  // the no-ceiling reading.
  if (!sess.contextWindow) {
    const assumed = assumedGeminiWindow(sess.model);
    return assumed ? measuredResult(tokens, assumed, true) : noCeilingResult(tokens, sess.model || null);
  }
  // A Gemini that stated its window would render measured, not-assumed, like Codex. No Gemini
  // CLI does today (geminisession.read returns contextWindow null), so this is the future case.
  return measuredResult(tokens, sess.contextWindow, false);
}

/* #3296 observability follow-on: the completion-time helpers, the siblings of
   codexCompletionAt / codexLastCompletionAt (4854/4861). A witnessed Gemini turn completion
   is `sess.contextUsedAt` (geminisession.read sets it from the newest token-reporting turn),
   the same signal codex keys on. snapshot()'s GOOGLE observation arm consumes the pure
   `geminiCompletionAt` (session passed in, read once per tick); `geminiLastCompletionAt` is
   the read-and-derive convenience for a direct caller/test, exported below and reached by
   the gemini-observed test (its export is what the #265 dead-code guard checks -- same
   test-only status as codexLastCompletionAt). Best-effort: null on a missing/unread session
   keeps the badge grey, the safe direction. */
function geminiCompletionAt(sess) {
  return sess && sess.found && typeof sess.contextUsedAt === 'number' ? sess.contextUsedAt : null;
}
function geminiLastCompletionAt(agentName) {
  return geminiCompletionAt(readGeminiSession(agentName));
}

/* ------------------------------------------------------------------------- *
 * #3391: the GROK (xAI) context ring, the exact sibling of the Gemini arm
 * above. A launched Grok agent does not write a Claude `.jsonl`, so `readContext`
 * returns NO_TRANSCRIPT for it and the ring reads "Not yet read" forever -- the
 * #2257 symptom, fourth provider. `groksession.read` reads the Grok Build session
 * (summary.json + signals.json) instead and returns codexsession.read's exact
 * contract, which `readGrokContext` maps into the standard ring shape. Classify
 * (busy/idle pane markers) and the account-badge overlay are DEFERRED to the
 * launcher slice (classify needs a live pane to validate; the badge needs an XAI
 * provider in observed.js) -- the context ring is independent of both, exactly as
 * the Gemini ring landed before the Gemini launcher.
 * ------------------------------------------------------------------------- */

/* #4603 N12: a Muse (Meta) agent's model, as its front kept it from the latest turn to name one (engine/musefront.js
   keepModel, `.kosmos/muse-model` in its folder). { found, model }; never throws. Read through readWorkerFile (review
   1): the agent can write that file, so a fifo, a link or a huge file must not hang or flood the board's tick. */
function readMuseSession(agentName) {
  const create = require('./create');
  let dir;
  try { dir = create.workerDir(agentName); } catch { dir = null; }
  let job;
  try { job = create.readJob(agentName); } catch { job = null; }
  if (!dir || !job || job.runner !== 'muse') return { found: false };
  try {
    const got = readWorkerFile(require('./musefront').modelFile(dir), dir);
    if (!got || !got.ok) return { found: false };
    const model = got.buf.toString('utf8').trim();
    return /^[A-Za-z0-9._:/-]{1,120}$/.test(model) ? { found: true, model } : { found: false };
  } catch { return { found: false }; }
}

/* Resolve a Grok agent's launch folder to its session and read it, ONCE.
   Mirrors readGeminiSession: workerDir + readJob, gate on runner 'grok', read the
   agent's OWN account home (job.configDir), FAIL CLOSED to the default-account home
   only when configDir is null (never the board's). #2906 discipline. */
function readGrokSession(agentName) {
  const create = require('./create');
  let dir;
  try { dir = create.workerDir(agentName); } catch { dir = null; }
  let job;
  try { job = create.readJob(agentName); } catch { job = null; }
  if (!dir || !job || job.runner !== 'grok') return { found: false };
  const home = job.configDir || create.defaultAgentGrokHome();
  try { return require('./groksession').read(dir, home); }
  catch { return { found: false }; }
}

function readGrokContext(agentName, sess) {
  // Same pre-read-once contract as readGeminiContext: `undefined` means "not
  // supplied" (read it here); a supplied {found:false} is honoured.
  if (sess === undefined) sess = readGrokSession(agentName);

  /* A transcript that EXISTS but could not be read is a genuine read failure, not a
     fresh agent -- kept for exact sibling-symmetry with the codex/gemini arms.
     ⚠️ UNREACHABLE FOR GROK TODAY, deliberately: groksession.read never returns
     NO_READING.UNREADABLE (its own header explains why -- forWorkdir must PARSE
     summary.json to match by info.cwd, so an unparseable summary is simply not
     matched and surfaces as NO_TRANSCRIPT, and a bad signals.json degrades to null
     halves, not UNREADABLE). This branch is defensive scaffolding: it keeps the
     four provider arms structurally identical and would fire for free if a future
     groksession gained an UNREADABLE path. Same idea as the gemini arm's
     "future window" defensive branch below. */
  if (!sess.found && sess.because === NO_READING.UNREADABLE) {
    return { ...NONE_BASE, notYet: false, because: NO_READING.UNREADABLE };
  }

  // #2803-analog: a transcript that WAS matched and read (`sess.found`) but has
  // reported no usage yet (`contextUsed == null`) is a working agent early in its
  // first turn, NOT a missing transcript -- answer `notYet` directly. For Grok this
  // also covers the signals.json-absent case (a session created but not yet through
  // a completed turn writes summary.json but no signals.json), which read() maps to
  // contextUsed == null, not {found:false}.
  if (sess.found && sess.contextUsed == null) return notYetResult();
  if (!sess.found) {
    /* ⚠️ SAME PRE-EXISTING RESIDUAL as the codex/gemini arms (see readCodexContext's
       note): notYetStarted/neverRecorded key off a Claude-only `.jsonl` signal, so a
       Grok agent that HAS run but whose session forWorkdir fails to MATCH can
       re-present "not yet" rather than an honest fault admission. It fails SOFT (never
       a wrong number). Identical, already-analyzed behavior; noted here so a reader of
       the Grok arm alone learns it too. */
    if (notYetStarted(agentName)) return notYetResult();
    if (neverRecorded(agentName)) return neverRecordedResult();
    return { ...NONE_BASE, notYet: false, because: NO_READING.NO_TRANSCRIPT };
  }

  const tokens = sess.contextUsed;
  // Unlike Gemini (whose contextWindow is structurally null), Grok's signals.json
  // CAN state contextWindowTokens, so the measured-with-percentage path below is
  // genuinely reachable for Grok. When signals.json carried a window, render a real
  // percentage (not-assumed, exactly like Codex -- measuredResult's `because` names
  // no model, matching Codex); when it did not, render measured usage with no
  // percentage and, since Grok names the model, pass sess.model to noCeilingResult
  // (like Gemini) so that branch's `because` can show the real model.
  if (!sess.contextWindow) return noCeilingResult(tokens, sess.model || null);
  return measuredResult(tokens, sess.contextWindow, false);
}

/* #3391 observability follow-on: the completion-time helpers, the siblings of
   codexCompletionAt / geminiCompletionAt (4854/4948). A witnessed Grok turn completion is
   `sess.contextUsedAt` (groksession.read anchors it on signals.json's mtime -- WHEN the
   usage was written, one write per completed turn). snapshot()'s XAI observation arm consumes
   the pure `grokCompletionAt` (session read once per tick); `grokLastCompletionAt` is the
   read-and-derive convenience for a direct caller/test, exported below and reached by the
   grok-observed test (its export is what the #265 dead-code guard checks -- same test-only
   status as codexLastCompletionAt/geminiLastCompletionAt). Best-effort: null on a
   missing/unread session keeps the badge grey, the safe direction. */
function grokCompletionAt(sess) {
  return sess && sess.found && typeof sess.contextUsedAt === 'number' ? sess.contextUsedAt : null;
}
function grokLastCompletionAt(agentName) {
  return grokCompletionAt(readGrokSession(agentName));
}

/**
 * Model IDs as a person should read them.
 *
 * An explicit table, not a transform. A dash-to-space rule looks fine on
 * `claude-opus-5` and then ships a visible bug on `claude-haiku-4-5`, which
 * would render "Haiku 4 5" when the last two segments are a decimal. Version
 * numbers are not word separators.
 *
 * We deliberately do not ask the Models API for display names, even though it
 * has this exact field: that call needs an API key, and the rule the whole cost
 * model rests on is that this platform never talks to the API directly. Not
 * worth breaking for a label.
 *
 * An ID this table does not know is read into words by readableModelId below,
 * or shown raw when reading it could mis-say its version (#4416). New models
 * ship often, and an unfamiliar accurate name beats a confident wrong one.
 */
const MODEL_NAMES = {
  'claude-opus-5-6': 'Claude Opus 5.6', // #9793: added to the picker; named here so a running 5.6 agent is not shown its raw id
  'claude-sonnet-5-6': 'Claude Sonnet 5.6', // #9793: the same, for Sonnet 5.6
  'claude-opus-5-5': 'Claude Opus 5.5', // #3459: added to the picker; name it here too so a running 5.5 agent is not shown its raw id
  'claude-opus-5': 'Claude Opus 5',
  'claude-sonnet-5-5': 'Claude Sonnet 5.5', // #4439: added to the picker; named here so a running 5.5 agent is not shown its raw id
  'claude-sonnet-5': 'Claude Sonnet 5',
  'claude-fable-5': 'Claude Fable 5',
  'claude-fable-5-2': 'Claude Fable 5.2', // #8461: named here too, so a running 5.2 agent is not shown its raw id
  'claude-fable-5-1': 'Claude Fable 5.1', // #1356: added to the picker; name it here too so a running 5.1 agent is not shown its raw id
  'claude-opus-4-8': 'Claude Opus 4.8',
  'claude-haiku-5-5': 'Claude Haiku 5.5', // #5626: added to the picker; named here so a running 5.5 agent is not shown its raw id
  'claude-haiku-4-5': 'Claude Haiku 4.5',
};

/* #4416 (Josh, 2026-09-28 15:17: "instead of having it all lowercase that says gemini-3.8-flash, could we have
   this in a little more natural language"): an id the table does not know is READ, not shown raw, when reading it
   cannot mis-say a version. The hazard the table exists for is a version written with a dash (claude-haiku-4-5,
   "Haiku 4 5"); so an id with two number-only parts side by side, or a date part, stays raw, and only then. Ids that
   write their version with a dot (gemini-3.8-flash, grok-4.6, gpt-5.6-sol) read cleanly: "Gemini 3.8 Flash",
   "Grok 4.6", "GPT 5.6 Sol". PURE; exported for its test. */
const MODEL_WORDS = { gpt: 'GPT', gemini: 'Gemini', grok: 'Grok', claude: 'Claude', codex: 'Codex', llama: 'Llama', qwen: 'Qwen', deepseek: 'DeepSeek', glm: 'GLM', minimax: 'MiniMax', kimi: 'Kimi', mistral: 'Mistral', muse: 'Muse', mini: 'mini', nano: 'nano',
  oss: 'OSS', vl: 'VL', hd: 'HD', tts: 'TTS', ai: 'AI' };   // acronyms, so they are not read as words ("Oss")
function readableModelId(id) {
  const parts = String(id || '').split('-');
  if (!parts.length || parts.some((p) => !/^[A-Za-z0-9.]+$/.test(p))) return null;   // anything but plain words and numbers
  const num = (p) => /^\d+(?:\.\d+)*$/.test(p);
  for (let i = 1; i < parts.length; i++) if (num(parts[i]) && num(parts[i - 1])) return null;   // a dashed version (4-5, 4.6-1)
  if (parts.some((p) => /^\d{6,}$/.test(p))) return null;   // a date or snapshot number
  if (!/^[a-z]/i.test(parts[0])) return null;
  return parts.map((p) => MODEL_WORDS[p.toLowerCase()]
    || (/^[a-z]+$/i.test(p) ? p.charAt(0).toUpperCase() + p.slice(1).toLowerCase() : p)).join(' ');
}

function modelDisplayName(id) {
  if (!id) return null;
  if (MODEL_NAMES[id]) return MODEL_NAMES[id];
  const bedrock = BEDROCK_MODEL_ID.exec(id);   // #9760
  if (bedrock) return modelDisplayName(bedrock[1]);
  // Dated IDs (…-20251001) are the same model with a snapshot suffix.
  const undated = id.replace(/-\d{8}$/, '');
  if (MODEL_NAMES[undated]) return MODEL_NAMES[undated];
  return readableModelId(id) || id;   // #4416: raw only when reading it could mis-say the version
}

/** #6716 review 10: whether a transcript holds a REAL reply: an assistant row naming a model. Review 11: a failed sign-in,
    a usage limit or a lost connection leaves an assistant row too, with "model":"<synthetic>" and isApiErrorMessage,
    and that session has not replied (it is Renet's case exactly), so a bracketed model is not a reply. Read line by
    line: the tail already read answers it when it is the whole file; otherwise the file is scanned in chunks (only on
    this rare no-model path), stopping at the first reply. */
const REPLY_ROW = /"type":"assistant"/;
const REAL_MODEL = /"model":"(?!<)[^"]/;
const isReplyLine = (line) => REPLY_ROW.test(line) && REAL_MODEL.test(line) && !line.includes('"isApiErrorMessage":true');
function hasReplied(file, tailText, whole) {
  if (whole) return !!tailText && tailText.split('\n').some(isReplyLine);
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(1 << 20);
    let pos = 0; let rest = '';
    for (;;) {
      const n = fs.readSync(fd, buf, 0, buf.length, pos);
      if (n <= 0) return isReplyLine(rest);
      const lines = (rest + buf.toString('utf8', 0, n)).split('\n');
      rest = lines.pop();   // a line cut by the chunk's end waits for the rest of it
      if (lines.some(isReplyLine)) return true;
      pos += n;
    }
  } catch {
    return true;   // unreadable: fail closed, borrow nothing
  } finally {
    if (fd !== undefined) try { fs.closeSync(fd); } catch { /* ignore */ }
  }
}

function readModel(agentName, exactSession) {
  const file = transcriptFor(agentName, exactSession);
  if (!file) return { model: null, confidence: CONFIDENCE.NONE };
  const { text, whole } = tailBytes(file, 65536);
  const now = text ? modelInText(text) : null;
  /* kosmos#8601: a model change rewrites the job and restarts the agent, and until its next reply the newest transcript
     still names the OLD model (on Windows the supervisor resumes the same conversation). So the reading is from before
     the change when BOTH hold: the agent has not replied since the job was written (readBeforeJob: the newest reply
     row's own timestamp, reviews 4 and 6, since a prompt sent to the agent writes to the file before any reply does),
     AND the job names a different model. Then it travels as an earlier reading (the #6716 shape), `model` stays null, and the card shows the
     job's model (server.js plannedFor reads the job whenever modelName is null).
     Review 1: the file time alone is not a model change (see writtenBeforeJob: an account move or a provider switch
     rewrites the job on every platform, and on Windows a stop and start moves the task file's time), all while the
     conversation and its model go on; blanking the model then also blanked the context ring and the agent's own "which
     model am I". The age check runs first (readBeforeJob: a stat of the job, then the newest reply's timestamp in the
     tail already read), so the job itself is read only after a rewrite with no reply since.
     Review 2: while the reading is earlier (a real model change, until the next reply), `model` is null on purpose for
     every consumer: the context ring's ceiling is unknown (the new model's may differ) and whoami answers from the
     process's own --model where it can read one, or with no model. That is not a regression to "fix" by passing the
     old model through.
     Review 7: only for the agent's OWN session. The job is filed under the board name, and a session read by
     `exactSession` that is not that name (the foo / foo-discord collision server.js documents: one name, two sessions,
     two models) is not the session the job starts, so its reading is never judged against that job.
     kosmos#8605: "no session given" also counts as the agent's own, though server.js measured readModel('foo') can land
     on foo-discord. That is safe only for today's no-session callers: repair's modelFor acts only on agents with no job
     (so readBeforeJob is "no"), and for whoami without a card (or with a card that has no session) a rule that fires
     drops the reading in favour of the process's own --model (server.js skips an earlierSession record), never the
     job's model. A new caller that reads a running agent with no session should pass the session.
     kosmos#8610: "the agent's own session" is the bare name OR its launch key in this process's world
     (launchidentity.launchKey: `name+world`, `ava+qa`, on a board running in a named world). Both shapes reach here
     for a named-world board's own agents: a macOS or Linux pane's session is the launch key, while a Windows row's is
     the plain name in every world (win32roster lists only this world's store, see parsePanes). Neither shape can
     belong to another world here: parsePanes drops another world's macOS or Linux session before the snapshot reads
     it, and the Windows roster holds this world's agents only. So the job jobMtime reads (this world's) is the one
     that session runs. */
  const ownKey = launchidentity.launchKey(agentName, launchidentity.currentWorldId()).toLowerCase();
  const asked = exactSession === undefined || exactSession === null ? null : String(exactSession).toLowerCase();
  const ownSession = asked === null || asked === String(agentName).toLowerCase() || asked === ownKey;
  if (now && ownSession && readBeforeJob(file, text, agentName) && jobNamesAnotherModel(agentName, now)) {
    return { model: now, confidence: CONFIDENCE.STRUCTURED, earlierSession: true };
  }
  if (now) return { model: now, confidence: CONFIDENCE.STRUCTURED };
  // Review 10: only a session that has had NO reply borrows. One that replied but whose last 64 KB is a large paste or
  // tool result names no model in the tail, and must stay unnamed (the card's no-model line) rather than take another session's.
  if (hasReplied(file, text, whole)) return { model: null, confidence: CONFIDENCE.NONE };
  /**
   * #6716 (Josh, 2026-10-20: "I am not sure why it doesnt recognize Renet's model"). A session that has not had a reply
   * yet holds no model line: Renet's account move started a new session at 08:37, its sign-in was failing, and the
   * file had nothing to read, so her card fell back to "Made before Kosmos recorded this". Her previous session, in
   * the same folder, said claude-opus-5-5. So: the newest earlier session (within two days) that names one, flagged
   * `earlierSession`. Only the tile shows it, and only where it would otherwise say "Made before Kosmos recorded this"
   * or "Unknown Model": an agent with no planned model, which is the fleet's agents and any Kosmos agent whose job
   * names no --model. The card prefers the model it is SET to run on whenever there is one.
   * `exactSession` is the tmux session that picks the registry entry, not a transcript, so it does not opt out.
   */
  const before = modelInEarlierSession(file, agentName);
  return before
    ? { model: before, confidence: CONFIDENCE.STRUCTURED, earlierSession: true }
    : { model: null, confidence: CONFIDENCE.NONE };
}

/** #6716: a reading's model as the snapshot carries it. A model borrowed from an EARLIER session is not what this one
    runs, so it stays out of `model` (context sizing, the model panel, a switch, the server's checks read that) and
    travels as `earlierModelName`, for the tile only. */
function splitModelReading(reading) {
  const r = reading || {};
  if (r.earlierSession === true) return { model: null, earlierModelName: r.model ? modelDisplayName(r.model) : null };
  return { model: r.model || null, earlierModelName: null };
}

/** The model a transcript tail names, or null (the rules below are readModel's, unchanged). */
function modelInText(text) {
  /**
   * 🛑 `<synthetic>` IS NOT A MODEL, AND IT IS THE LAST ONE IN THE FILE EXACTLY
   * WHEN SOMEBODY IS LOOKING.
   *
   * Claude Code writes `"model":"<synthetic>"` on rows it generates itself, and
   * taking the last match blindly rendered that straight onto the page. Josh,
   * 2026-08-21, seconds after switching an agent from Fable to Opus: **"Right
   * now: Claude <synthetic>"**. The restart had worked — her window said
   * `Opus 5 · Claude Max` — and the panel reported a model that does not exist,
   * at the one moment the person is checking whether the change took.
   *
   * ⚠️ MEASURED, NOT GUESSED, across the real transcript tree on this machine:
   *   claude-opus-5   19500     claude-fable-5   18413
   *   claude-opus-4-8   520     opus                45
   *   <synthetic>        45     (109 across all projects)
   * `<synthetic>` is the ONLY bracketed value that occurs. The bracket shape is
   * the rule rather than the literal string, because a sentinel written that way
   * is a placeholder by construction and a model id never is — but the literal
   * is what was observed, and if a second sentinel ever appears it should be
   * added here with its own count rather than assumed to match.
   *
   * 📌 SKIPS BACKWARDS RATHER THAN FILTERING FORWARDS: the most recent REAL
   * model is what the agent is running, and synthetic rows sit on top of it.
   */
  const matches = [...text.matchAll(/"model":"([^"]+)"/g)]
    .map((m) => m[1])
    .filter((v) => !/^<.*>$/.test(v));
  if (!matches.length) return null;
  /**
   * 🔑 A RECOGNISED ID WINS OVER A MERELY RECENT ONE, which is Mona Lisa's
   * point on this defect and is worth more than the bracket rule above.
   *
   * Last-match is the fragile part: the tail also carries `"model":"opus"`
   * (45 occurrences on this machine against 19500 `claude-opus-5`), a bare
   * short form somebody passed to `--model`. Taking it verbatim renders
   * "Claude opus" — true, ugly, and avoidable when a full id for the same
   * session is sitting a few lines up.
   *
   * ⚠️ AND THE FALLBACK IS DELIBERATELY NOT "REFUSE THE UNRECOGNISED". Mona
   * proposed accepting only ids `MODEL_NAMES` knows; that would report "we
   * could not tell" the day a genuinely new model ships, which is exactly what
   * `modelDisplayName`'s fall-through (read or raw, never refused) avoids. A future
   * `claude-opus-6` looks like a model and should be shown; `<synthetic>` does
   * not and is dropped above. The two questions are separated rather than
   * merged: BRACKETS decide "is this an id at all", the table decides "do we
   * have a nicer name for it".
   */
  const known = matches.filter((v) => MODEL_NAMES[v] || MODEL_NAMES[v.replace(/-\d{8}$/, '')]);
  const chosen = known.length ? known[known.length - 1] : matches[matches.length - 1];
  return chosen;
}

/** The model the newest earlier session beside `file` names, or null. Five sessions at most, newest first, and only a
    session recorded in this agent's own folder (the same check transcriptFor's workdir arm makes). Remembered per
    new-session file for a minute: the board polls every few seconds, and a folder can hold hundreds of sessions. */
const EARLIER_MODEL_TTL_MS = 60 * 1000;
const EARLIER_MODEL_MAX_AGE_MS = 2 * 24 * 60 * 60 * 1000;
const earlierModelSeen = new Map();
function modelInEarlierSession(file, agentName) {
  const key = agentName + '\0' + file;
  const memo = earlierModelSeen.get(key);
  if (memo && Date.now() - memo.at < EARLIER_MODEL_TTL_MS) return memo.model;
  const model = modelInEarlierSessionUncached(file, agentName);
  if (earlierModelSeen.size > 200) earlierModelSeen.clear();
  earlierModelSeen.set(key, { at: Date.now(), model });
  return model;
}
function modelInEarlierSessionUncached(file, agentName) {
  const belongs = workdirBelongs(agentName);
  if (!belongs) return null;
  let siblings;
  let mine;
  try { mine = fs.statSync(file).mtimeMs; } catch { return null; }   // cannot tell what is earlier: lend nothing (review 6)
  try {
    const dir = path.dirname(file);
    siblings = fs.readdirSync(dir)
      .filter((f) => f.endsWith('.jsonl') && path.join(dir, f) !== file)
      .map((f) => { const full = path.join(dir, f); let m = null; try { m = fs.statSync(full).mtimeMs; } catch { m = null; } return { full, m }; })
      /* EARLIER only (review 5), readable only (review 7), and recent (review 7): within two days before this session,
         so a model from long ago (another account, another runner) never reads as today's. */
      .filter((x) => x.m !== null && x.m <= mine && mine - x.m <= EARLIER_MODEL_MAX_AGE_MS)
      .sort((x, y) => y.m - x.m)
      .slice(0, 5);
  } catch { return null; }
  for (const s of siblings) {
    if (!belongs(transcriptCwd(s.full))) continue;
    let text = '';
    try { text = tailBytes(s.full, 65536).text; } catch { text = ''; }
    const m = text ? modelInText(text) : null;
    if (m) return m;
  }
  return null;
}

/**
 * Who the agent actually is, as opposed to what the machine calls it.
 *
 * `claudebot` is Splinter. `angel` is Angel Bridge. The tmux session name is an
 * infrastructure identifier and showing it to a person is a small lie of
 * omission -- it is the name of a process, not the name of a colleague.
 *
 * On this fleet the real name lives in the agent's own instruction file, which
 * is fitting: that file is the source of truth for who the agent is, and it is
 * the same file the agent-detail screen is built around. In the product proper
 * this is just a field somebody typed when they created the agent.
 *
 * Where it cannot be derived we show the raw session name and say so, rather
 * than inventing something friendlier.
 */
/**
 * Where worker directories live.
 *
 * ⚠️ Honours `AGENT_WORKFORCE_WORKERS` because `engine/instructions.js` does,
 * and these two must be the SAME root. They were not: this one was hardcoded,
 * so relocating the variable moved the instruction READ and WRITE while leaving
 * `readIdentity` pointed at the operator's live `~/work/workers`. A test suite
 * that believed it was sandboxed was still reading real agents' files, and the
 * sandbox comment in server.test.js said so in good faith while being wrong.
 *
 * ⚠️ The ROOT is now shared. The per-agent SEGMENT still is not: `readIdentity`
 * below joins the verbatim `sessionName`, while `instructions.fileFor` joins
 * `safeKey(sessionName)`. For any agent whose session name is not already its
 * own sanitised form, those two resolve to different directories, so the board
 * can show a derived name and role read from one file while staleness reports
 * on another.
 *
 * ⚠️ An earlier version of this said "it fails safe in both directions". That
 * is false, and the correction matters because the unsafe direction is a
 * CROSS-AGENT WRITE. Measured with two agents whose names collide under
 * `safeKey` (`mybot` and `my.bot`), each with its own worker directory:
 * `readIdentity('my.bot')` read `my.bot`'s file, while `fileFor('my.bot')`
 * resolved to `mybot`'s, `read` returned `mybot`'s text and `staleness`
 * returned a confident `current` computed from it. `knownAgent` compares
 * `sessionName === safeKey(name)`, so `PUT /api/agent/my.bot/instructions`
 * passes the gate and rewrites `mybot`'s boot file.
 *
 * There are no such collisions on this machine, checked rather than assumed,
 * and `server.js` states the same risk accurately at `knownAgent`. The real fix
 * is one identity per agent instead of a name sanitised in one place and taken
 * verbatim in another, which reaches the avatar and profile stores too.
 *
 * ⚠️ AND THE DISPLAY NAME IS NOW ON THAT LIST. `readIdentity` reads
 * `store.readProfile(sessionName)` for the name a person typed at creation, and
 * `readProfile` resolves through `safeKey` — while the file read three lines
 * below it joins the session name VERBATIM. So the same split runs through this
 * one function: for a colliding pair, the recorded display name comes from one
 * agent's profile and the instruction file from the other's, and the card would
 * show `mybot`'s name over `my.bot`'s role. It is the mildest consumer of the
 * collision (a wrong label, not a cross-agent write) and it is named here
 * because the list of things this defect reaches is the whole argument for
 * fixing it properly, and a list that quietly stops being complete stops making
 * that argument.
 */
/* 🛑 A FUNCTION (#1432). As a const this CALLED `homeDir()` at require
   time, so making homeDir() lazy moved the freeze up one level rather
   than removing it: measured, `create.workerDir()` still returned the
   real machine with the seam set after require. */
function workersDir() { return process.env.AGENT_WORKFORCE_WORKERS || path.join(homeDir(), 'work', 'workers'); }

/**
 * Explicit overrides for agents whose identity is not derivable.
 *
 * Convention holds for twelve of the thirteen here. The thirteenth predates the
 * convention and is inconsistent at every layer: tmux says `claudebot-discord`,
 * its launch script is `launch-discord-bot.sh`, its config dir is
 * `channels/discord`, its launchd job is `com.claudebot.discord`, and the person
 * using it calls it Splinter. Five identifiers, none of them "splinter".
 *
 * Deriving from any single layer produces a confident wrong answer -- the config
 * dir would name it "discord". So exceptions are listed, not inferred. In the
 * product proper this whole file collapses into a field somebody typed.
 */
const IDENTITY_OVERRIDES = {
  claudebot: { displayName: 'Splinter', role: 'Project Manager' },
};

function readIdentity(sessionName) {
  const override = IDENTITY_OVERRIDES[sessionName];
  if (override) return { ...override, derived: true };

  /**
   * ⚠️ THE RECORD BEFORE THE FILE, and the order is the point.
   *
   * An agent created as `Casey` runs as `casey` everywhere the machine looks —
   * session, launchd label, folder — and is called Casey everywhere a person
   * looks. `create` writes the display name here as well as into the first line
   * of the instruction file, and this prefers the record because the file
   * belongs to the PERSON: they can rewrite that line, and a display name that
   * vanishes when somebody edits their own instructions is not a name.
   *
   * ⚠️ It cannot make an agent anonymous. A profile with no `displayName` — every
   * agent that existed before this was written — falls straight through to the
   * file exactly as before, which is how `claudebot` still reads `Splinter`.
   * `role` deliberately still comes from the file below: the profile's own
   * `role` field is what a person types into the detail panel, and the board
   * already prefers that separately, one level up.
   */
  /* ⚠️ Known limit, recorded rather than fixed (round 40): readProfile
     swallows read errors and answers as if no record exists, so an
     UNREADABLE profile is indistinguishable from an absent one and the
     name silently falls back to the instruction file's identity line for
     as long as the blip lasts. Accepted because the fallback is the
     agent's own boot name (never an invented one), the record wins again
     on the next poll, and a per-card hedge sentence for a transient read
     failure would flap on and off every five seconds. If profiles ever
     carry state whose stale reading is dangerous rather than cosmetic,
     readProfile needs a third answer before that lands. */
  const remembered = store.readProfile(sessionName);
  const recorded = remembered && typeof remembered.displayName === 'string'
    ? remembered.displayName.trim() : '';

  /* ⚠️ THROUGH `create.workerDir`, NOT `workersDir()` + name. This module and
     `instructions.js` are the two readers of one file, and they diverged once
     before -- one refused a linked worker folder and the other followed it. A
     connected agent's folder is recorded rather than derived, so a second
     derivation here would find nothing for exactly the agents this change
     exists to support, while the instructions route found it.
     ⚠️ Required lazily: `create` requires `store`, and requiring it at the top
     of this file makes a cycle. */
  /* #2245: runner-aware, matching instructions.fileFor -- a codex agent's brief
     is AGENTS.md, a claude agent's is CLAUDE.md, by the recorded runner. Reading
     the hardcoded CLAUDE.md here would miss a codex agent's real brief. #2250:
     through the SHARED `create.recordedRunner` (plist first, profile `provider`
     as the fallback) so a CONNECTED codex agent whose name fails NAME_RE -- which
     `readJob` refuses, since its arg is a plist path -- has its identity read
     from AGENTS.md, not a CLAUDE.md it never wrote. */
  const create = require('./create');
  const file = path.join(create.workerDir(sessionName), create.briefFilename(create.recordedRunner(sessionName)));

  // ⚠️ Through the SHARED reader, not a local `readFileSync`.
  //
  // This was the sixth instance of one defect on this branch: a second reader
  // of the workers directory with fewer guards than the first. It followed a
  // symlinked worker folder, then, once that was fixed, still followed a
  // symlinked CLAUDE.md and served a name parsed out of a file outside the
  // root, while the instructions route for the same agent correctly refused.
  // It also blocked FOREVER on a fifo, and because `knownAgent` calls
  // `snapshot()`, that wedged every route on the server with no crash to say
  // why. Both measured, not theorised.
  //
  // The guards are no longer duplicated here, because duplicating them is what
  // kept going wrong. `engine/workerfile.js` sits below both modules on purpose:
  // `instructions.js` already requires this one, so anything shared has to live
  // underneath or the require becomes a cycle.
  /* The agent's own folder as the root, matching `instructions.fileFor`: two
     readers of one file, one rule about where that file may be. */
  const got = readWorkerFile(file, path.dirname(file));
  // ⚠️ `derived: true` when we have a recorded name even though the file is
  // unreadable, because `derived` answers "did we find a real name for this
  // one, or is this the machine name?" — and a recorded name IS a real name.
  // Answering false would put the card's "machine name" flag on an agent whose
  // name the person themselves typed.
  if (!got.ok) {
    return recorded
      ? { displayName: recorded, role: null, derived: true }
      : { displayName: sessionName, role: null, derived: false };
  }
  const text = got.buf.toString('utf8').slice(0, 4000);

  const parsed = identityFromText(text);
  if (!parsed) {
    return recorded
      ? { displayName: recorded, role: null, derived: true }
      : { displayName: sessionName, role: null, derived: false };
  }

  const displayName = recorded || parsed.displayName;
  const role = parsed.role;

  // No `source` field (round 22): it had no consumer anywhere -- snapshot
  // builds the card from displayName/derived/role, the page never read it,
  // no test pinned it -- and its justifying comment claimed an every-branch
  // completeness two fallbacks did not have. Unread API surface is the same
  // thing round 19 removed from the thread payload; where a name came from
  // is answered by `derived` for the one question the page asks.
  return { displayName, role: role || null, derived: true };
}

/**
 * The name and role an instruction file states about itself.
 *
 * 🔑 EXTRACTED FROM `readIdentity` RATHER THAN COPIED, because a second reader of
 * this sentence is two derivations of one fact and they drift the first time
 * either is edited -- the habit this file pays for most. `readIdentity` answers
 * for an agent Kosmos knows by session name; discovery has to ask the same
 * question of a folder it has never seen, and both now ask it here.
 *
 * ⚠️ IT KNOWS NOTHING ABOUT PROFILES. The record's display name WINS over the
 * file for an agent that has one, and that precedence belongs to the caller:
 * this reads what the file says and stops.
 *
 * Returns null when the file does not introduce an agent at all, which is the
 * honest answer for a CLAUDE.md that is project notes rather than an identity.
 */
/**
 * 🛑 TWO ALTERNATIVES, AND THE BOLD ONE IS UNCHANGED ON PURPOSE (kosmos#1078).
 * Josh asked for the exact `You are **Name**` requirement dropped, because a
 * person hand-writing an instruction file has no way to know the asterisks are
 * load-bearing. Import exists FOR that person: every file Kosmos writes gets the
 * bold line from `engine/create.js`, so the parser has only ever read files its
 * own generator wrote, which is why nobody has hit this.
 *
 * ⚠️ THE OBVIOUS LOOSENING IS DANGEROUS AND WAS MEASURED, NOT ARGUED. Accepting
 * "what a person plausibly writes" -- anything up to the comma -- takes
 * "You are talking to a person running a business, not an engineer.", which is
 * in THIS REPO at engine/defaults.js:179, in the working-rules block Kosmos
 * writes into agent instructions. That parser would find a false agent inside
 * our own defaults, on every machine where they have been applied.
 * ⭐ A WRONG LIST IS USED; AN EMPTY ONE IS QUESTIONED.
 *
 * 🔑 SO THE PLAIN-PROSE ARM IS ANCHORED ON CAPITALISATION: one to three
 * Capitalised words. "Nevaeh" and "Mona Lisa" pass; "talking to a person",
 * "an expert in Rust", "the assistant", "working in a monorepo" and "not alone"
 * do not, because none of them starts with a capital.
 *
 * 🛑 AND THE BOLD ARM KEEPS TAKING ANYTHING, which is not laziness: existing
 * agents are named `rep-own` and `side-quests`, and a template writes
 * `You are **{{NAME}}**`. Requiring a capital in the bold arm would have
 * un-found agents that are found today. Only the UNBOLD case is new.
 *
 * ⚠️ MEASURED ON 92 REAL CLAUDE.md FILES: strict finds 13, this finds the same
 * 13, zero new and zero false. It adds nothing ON THIS MACHINE, and it cannot,
 * because every file here came from one generator. Its value is only visible on
 * a machine with a hand-written file, which is exactly the machine import is for.
 */
/**
 * 🛑 THE NON-BOLD ARM MUST NOT CROSS A SENTENCE BOUNDARY (#1168).
 *
 * The arm exists for a person hand-writing a `CLAUDE.md` in plain prose, and
 * the most natural plain prose was the shape it got wrong. Measured through
 * `identityFromText` on the shipped parser:
 *
 *   You are Bob.                  ->  name "Bob."          a full stop welded on
 *   You are Mary Anne Smith.      ->  name "Mary Anne Smith."
 *   You are Bob. He writes copy.  ->  name "Bob. He", role "writes copy"
 *   You are J.R.                  ->  name "J.R."          CORRECT, must stay
 *
 * The second row is the expensive one: it reads past the full stop and INVENTS
 * A ROLE out of the next sentence. A fabricated role on a card is worse than a
 * missing one, because nothing on the screen says where it came from.
 *
 * 🔑 `(?<!\.)` IS THE WHOLE REGEX CHANGE: a following capitalised word joins
 * the name only when the word before it did NOT end in a period. `Bob. He`
 * stops at `Bob.`; `Mary Anne Smith` still joins; `J.R.` has no space in it and
 * is untouched.
 *
 * ⚠️ THE `.` STAYS IN THE CHARACTER CLASS ON PURPOSE. Removing it, or stripping
 * every trailing stop, breaks `You are J.R.`, which is correct today. The trim
 * is done below where an initial can be told from a word.
 */
/**
 * 🛑 A PERIOD ENDS A SENTENCE OR ABBREVIATES A WORD, AND #1168 TREATED BOTH THE
 * SAME. Regression I shipped and then found by spot-checking my own merge:
 *
 *   You are Dr. Smith, a copywriter.   was "Dr. Smith"/copywriter, became "Dr"
 *   You are J. R. Tolkien, a writer.   was "J. R. Tolkien"/writer, became "J."
 *   You are Mr. Wolf.                                              became "Mr"
 *
 * The lookbehind stopped the name at ANY word ending in a stop, which is right
 * for `Bob. He writes copy.` and wrong for every title and every spaced
 * initial. A person hand-writing this file is exactly who writes `Dr.`, and the
 * non-bold arm exists for that person.
 *
 * 🔑 THE DISCRIMINATOR IS WHAT PRECEDES THE STOP, not the stop itself: a single
 * letter is an initial (`J.`), a known title is an abbreviation (`Dr.`), and
 * anything else ends a sentence. `Bob. He` still stops at Bob.
 *
 * ⚠️ AND THE TAIL TRIM NEEDS THE SAME TEST, or `Mr. Wolf.` loses its Wolf.
 */
/**
 * 🔑 ONLY THE TITLES THAT COME BEFORE A NAME. `Jr` and `Sr` are trailing
 * abbreviations, and letting the name CROSS one reintroduces the fabricated
 * role #1168 exists to kill: measured, with them in this list
 * `You are Bob Jr. He writes copy.` gave name "Bob Jr. He" and role
 * "writes copy". No real name continues `Jr. <Given>`, so they buy nothing
 * here and cost the sentence boundary.
 *
 * 📌 THAT MEASUREMENT WAS AGAINST AN EARLIER FORM OF THIS FIX, whose lookbehind
 * had no prefix anchor. With the anchor below, adding `Jr` back is inert FOR A
 * NAME THAT CROSSES ONE, because the anchor already refuses it: `Bob` is not a
 * title or an initial. ⚠️ It is NOT inert at FIRST position, where the anchor
 * does not apply: `You are Jr. Smith, a clerk.` would go from `"Jr"`/null to
 * `"Jr. Smith"`/`"clerk"`. The exclusion stays, and this note says which half
 * of the claim reproduces so nobody re-adds them on a false promise.
 *
 * 🔑 AND A TITLE MAY ONLY BE CROSSED AS THE FIRST WORD, which is what makes
 * `St` safe to keep. It is a prefix in `St. John Rivers` and a SURNAME in
 * `Anna St. He writes copy.`, and only the position tells them apart: measured,
 * without the anchor the second gives name "Anna St. He" rather than "Anna St".
 *
 * ⚠️ THIS PARAGRAPH USED TO CLAIM THE ROLE TOO - "and role 'writes copy', the
 * same fabricated role one word later" - AND THAT IS FALSE. Re-measured:
 *
 *     without the anchor, no comma   name "Anna St. He"   role NULL
 *     without the anchor, comma      name "Anna St. He"   role "writes copy"
 *
 * ⇒ On the NO-COMMA spelling the COMMA RULE kills the role, not the anchor. The
 * anchor's role-protection shows only on the comma spelling, which is exactly
 * what the block below this one says at length.
 *
 * 🛑 THE TWO PARAGRAPHS CONTRADICTED EACH OTHER, TWENTY LINES APART, IN THIS
 * FILE, ON MAIN. I corrected the conclusion below and left the argument for it
 * standing up here. A stale DESCRIPTION misinforms; a stale JUSTIFICATION
 * RECRUITS - it argues the reader toward a refuted position in the author's own
 * confident voice, and the reader who stops at the first one never reaches the
 * retraction. Found by grepping for a premise I had disproved, not by re-reading:
 * re-reading gives you back your intention, and both paragraphs were mine.
 */
const NAME_JOIN_TITLES = 'Dr|Mr|Mrs|Ms|Prof|Rev|Hon|St';
/**
 * 🔑 A STOP MAY BE CROSSED ONLY WHILE THE NAME IS STILL ITS OWN PREFIX. Every
 * token from `You are ` up to that stop must be a title or an initial, which is
 * what separates the two shapes that both end a word in a stop:
 *
 *   You are J. R. Tolkien, a writer.   J. and R. are initials  ->  crosses
 *   You are Dr. J. R. Tolkien          a title then initials    ->  crosses
 *   You are Mary J. She writes copy.   `Mary` is neither        ->  STOPS at J.
 *   You are Bob Jr. He writes copy.    `Bob` is neither         ->  STOPS at Jr
 *   You are Anna St. He writes copy.   `St` is a SURNAME here   ->  STOPS at St
 *
 * ⚠️ The last three are the fabricated-role defect #1168 exists to kill, and a
 * bare-initial version of it (`Mary J. She`) survived the first two attempts at
 * this fix. Position is the only thing in the text that separates a prefix
 * abbreviation from a trailing one.
 *
 * 📌 WHAT THIS ANCHOR ACTUALLY BUYS, measured rather than assumed, because an
 * earlier version of this comment over-credited it. Removing the anchor from
 * HEAD leaves `You are Anna St. He writes copy.` with role NULL: the COMMA RULE
 * kills that one, not the anchor. The anchor's surviving role-protection is on
 * the comma spelling, `You are Anna St. He, writes copy.`, which without it
 * reads "Anna St. He" / "writes copy". The NAME is the anchor's work in both.
 * ⇒ Two rules protect overlapping ground here, and whoever changes either one
 * should know which half they are holding.
 *
 * ⚠️ AND IT CANNOT SEPARATE A TITLE FROM A PRONOUN AFTER IT: `You are Dr. He
 * writes copy.` reads `Dr. He` as the name, which is worse than main's `Dr`.
 * The comma rule refuses a role for that spelling.
 * 🛑 IT DOES NOT REFUSE ONE FOR THE COMMA SPELLING, and an earlier version of
 * this comment claimed it did: `You are Dr. He, writes copy.` yields
 * "Dr. He" / "writes copy" where main gave "Dr" / null.
 * ⭐ AND THAT IS PROBABLY RIGHT RATHER THAN WRONG, which is why it stays: `He`
 * is a real surname, so `You are Dr. He, a cardiologist.` is the realistic
 * reading of that shape and the new output is correct there. The objection was
 * to the absolute claim, not the behaviour. Both spellings are pinned now.
 */
const NAME_PREFIX_RUN = "(?<=You are (?:(?:" + NAME_JOIN_TITLES + "|[A-Z])\\. )*(?:" + NAME_JOIN_TITLES + "|[A-Z])\\.)";
/**
 * {0,4}. ⚠️ THIS WAS {0,2} FOR THREE REVIEW ITERATIONS AND THE ARGUMENT FOR
 * KEEPING IT WAS WRONG, in a way worth recording because it was a SCOPE call
 * rather than a measurement.
 *
 * I held it at the pre-#1168 value on the grounds that name length is a
 * separate decision. But a title consumes one of the slots, so at {0,2} a
 * perfectly ordinary name truncates:
 *
 *   You are Dr. J. R. R. Tolkien, a writer.   {0,2} "Dr. J. R." / null
 *                                             {0,4} whole, with its role
 *
 * ⚠️ AND IT DOES NOT FIX EVERYTHING, WHICH I CHECKED RATHER THAN ASSUMED. The
 * review offered `You are Dr. John Q. Smith, a writer.` as a second row the
 * bound would fix. It does not: the PREFIX RUN refuses the crossing after `Q.`
 * because `John` is neither a title nor an initial, so it stays "Dr. John Q.".
 * That shape is text-identical to `Mary J. She writes copy.`, which must stop,
 * so it is undecidable here rather than unfixed. The role is null either way,
 * and `main` gave "Dr", so both readings are wrong names and neither invents a
 * job. Pinned in the test as a known limit.
 *
 * 🛑 AND `"Dr. John Q."` IS THE SHAPE THIS CARD IS ABOUT. `main` produced `"Dr"`,
 * which is self-evidently broken; a truncation that still looks like a name is
 * the invisible version of the same defect, and nothing on the screen says
 * where it came from. Keeping the old bound traded a visible defect for a
 * quiet one.
 *
 * 🔑 THE NEGATIVES HOLD, measured independently by two reviewers at {0,3},
 * {0,4}, {0,5} and {0,10}: every prose row in this suite, including the
 * working-rules text read out of `defaults.js`, still returns null.
 *
 * ⚠️ THE COST, and it is not a new class: the Title-Case prose canary captures
 * one word further per step (`You are The Owner Of This Machine.`). That string
 * was already captured as a name at {0,2}; widening makes an existing false
 * positive longer rather than creating one. It is pinned in the test at this
 * bound so the next change to it is deliberate.
 */
const IDENTITY_RE = new RegExp(
  "You are (?:\\*\\*([^*]+)\\*\\*|([A-Z][\\w.'-]*"
  + "(?:(?:(?<!\\.)|" + NAME_PREFIX_RUN + ") [A-Z][\\w.'-]*){0,4}"
  + "))(?:\\s*\\(([^)]+)\\))?\\s*(,)?\\s*([^.\\n]*)",
);

/**
 * A trailing full stop that ENDED THE SENTENCE, as opposed to one that belongs
 * to an initial (#1168).
 *
 * `Bob.` ends a sentence. `J.R.` does not: its last stop follows a single
 * letter which itself opens the name or follows another stop. That is the only
 * distinction available in the text, and it is the one the card asked for.
 */
const NAME_ENDS_SENTENCE = /[\w'-]{2,}\.$/;

function identityFromText(text) {
  const m = String(text || '').match(IDENTITY_RE);
  if (!m) return null;
  let name = m[1] !== undefined ? m[1] : m[2];
  /* #1168. Only the prose arm can carry a sentence-ending stop: the bold arm is
     delimited by its own asterisks, and `**side-quests**.` already comes back
     clean. */
  const endedSentence = m[1] === undefined && NAME_ENDS_SENTENCE.test(name);
  /**
   * 🛑 IN THE PROSE ARM, A ROLE MUST FOLLOW A COMMA. Nothing else may become one.
   *
   * Three separate defects on this branch were all one rule missing:
   *
   *   You are Dr. J. R. R. Tolkien, a writer.  role "Tolkien"      a surname, as a job
   *   You are Dr. He writes copy.              role "writes copy"  main gave none
   *   You are Ms. Understood by all.           role "by all"       main gave none
   *
   * ⚠️ TWO NARROWER RULES WERE TRIED FIRST AND BOTH LEAKED. "the tail starts with
   * a capital" also deleted every real capitalised role
   * (`You are Nevaeh, Chief Engineer.`), and gating on the repetition bound
   * actually being hit misses the cases above, where the name is one token and
   * did not run out of room at all.
   *
   * 🔑 The comma is what a person puts between a name and a role, and it is the
   * only mark in the text that says "what follows describes the one before it".
   *
   * ⚠️ THE COST, PINNED IN THE TEST RATHER THAN LEFT TO BE FOUND: a role written
   * WITHOUT a comma is dropped, and `main` kept it. That is deliberate under this
   * card's own standard, which is that **a fabricated role is worse than a
   * missing one**, and it was measured on 84 real instruction files on this
   * machine: identity detection is unchanged, 17 found before and after, while
   * four files lose a fabricated role built out of a sentence.
   *
   * 📌 The bold arm is untouched, and the honest reason is narrower than "it is
   * unambiguous": the asterisks settle where the NAME ends, not whether what
   * follows is a role. `You are **Anna**\n\nYour job is to help everyone.` still
   * yields a role of "Your job is to help everyone", exactly as it did on main.
   * Left alone because it is not a regression and every generated template writes
   * `You are **{{NAME}}**, <a role>.` with the comma.
   */
  const roleUnmarked = m[1] === undefined && m[4] === undefined;
  if (endedSentence) name = name.slice(0, -1);
  let role = (endedSentence || roleUnmarked ? '' : m[5] || '')
    .replace(/\*\*/g, '')          // instruction files are markdown; strip emphasis
    .replace(/^(the|a|an)\s+/i, '')
    .replace(/^Josh Stone's\s+/i, '')
    .split(/\s+in the\s+|,/)[0]
    .trim();
  if (role.length > 60) role = cutUnits(role, 60).trim();   // #7108
  /* 🔑 AND THE ROLE IS DROPPED WHEN THE NAME ENDED THE SENTENCE, which is the
     other half of #1168 and the half that was inventing things. If the name
     closed a sentence, whatever follows is a DIFFERENT sentence, and a role
     lives in the same sentence as the name it describes. `You are Bob. He
     writes copy.` yields Bob with no role rather than Bob with a role read off
     a sentence about somebody else.
     ⚠️ The cost, stated rather than discovered later: `You are Bob. A
     copywriter.` also yields no role, and a person may have meant one. Guessing
     across a full stop is exactly what produced the defect, so this declines to
     guess in both directions. */
  return { displayName: String(name).trim(), role: role || null };
}

function safeAvatar(name) {
  try { return store.avatarPath(name); } catch { return null; }
}

/**
 * Just who is on the board and whether each is tied to its name — no captures.
 *
 * ⚠️ Exists because the gate checks were calling `snapshot()`, which is a
 * synchronous fan-out: one `list-panes` plus one `capture-pane` PER AGENT plus
 * transcript reads, measured at 43-60ms of blocked event loop for thirteen
 * agents. On the avatar route that landed on a polling path — the board
 * refetches every card's picture every five seconds — costing roughly 0.65s of
 * blocked loop and ~170 extra `capture-pane` calls against live agents per tick.
 *
 * A gate needs the NAME and whether it is tied. Both come from the pane list
 * alone, which is ONE tmux call and no captures. Memoising `snapshot()` was the
 * other option and it was wrong: it makes a gate answer from a stale roster,
 * which is exactly the wrong direction for a check that decides whose data to
 * hand out.
 */
function paneRoster() {
  // ⚠️ THROWS when tmux could not be asked, rather than answering "nothing".
  //
  // `sh()` swallows every failure and returns `null`, and `parsePanes(null)`
  // returns `[]` — so tmux dead, tmux missing, or the five-second timeout
  // expiring all arrived at a caller as an empty roster, indistinguishable from
  // a machine with no agents. `borrowedName`'s catch is written to fail CLOSED
  // and its comment says so, but the only input that reached it was an injected
  // throw from a test: **the realistic failure failed open and served the
  // record.** A guard whose closed path production cannot take is not a guard.
  //
  // ⚠️ AND `snapshot()` REFUSES THE SAME WAY NOW, through `listPanes`. This
  // note used to say the opposite at length — that snapshot stayed lenient, so
  // `/api/status` answered 200 with zero agents and a fresh `checkedAt` and the
  // board painted "0 agents, checked just now" — and that it was being left
  // that way deliberately because changing it was a product decision. The
  // product decision was made one round later, in `listPanes`, and this
  // paragraph was not re-read: `/api/status` now 500s with the reason and the
  // board says it cannot read the agents. The sentence outlived the behaviour
  // it described, which is this module's own recurring defect pointed at its
  // own documentation. Both refusals are asserted together in
  // `fixture-discipline.test.js`, so the pair cannot drift silently again.
  //
  // The two functions still are not one, because this one is deliberately
  // stricter about a PARTIAL answer: see the note below.
  return paneRosterFrom(paneSource ? paneSource() : tmuxPanes());
}
/* kosmos#8719: the same look as paneRoster (the test seam honoured, throwing when tmux could not be asked), EVERY pane
   with every field readPanes keeps (command, claim, runner): linkwindow.js checks each pane carrying a name for a mark,
   then picks one with onePanePerSession. */
function panesWithCommands() {
  const out = paneSource ? paneSource() : tmuxPanes();
  if (out === null || out === undefined) throw new Error('we could not see what is running on this computer');
  const { panes, rejected } = readPanes(out);
  // Fails closed on an answer nobody can read, as paneRosterFrom does: never "there is no window".
  if (rejected > 0 && panes.length === 0) throw new Error('we could not make sense of what came back');
  return panes;
}
/* #6173: the same roster from a tmux look that does not block the board's thread (an account move's restarts). */
async function paneRosterAsync() {
  return paneRosterFrom(paneSource ? paneSource() : await tmuxPanesAsync());
}
/* kosmos#8640: one listing read two ways: the roster (as paneRoster) and each pane's `@kosmos_agent` claim with its
   session, as { claim, session }. The supervisor stamps the claim with the session's own name, so the claim differs
   from the session only after a session is renamed; that is the case this lets a caller see. The claims come from
   panes readPanes kept, so in a named world a session renamed without its `+world` suffix is not among them, and an
   unreadable line is a missed claim. The folder read (paneFolders) refuses on one it cannot attribute (kosmos#8644), and covers both gaps
   while the pane works in the agent's folder. It THROWS as paneRoster
   does when the listing could not be read. paneRoster's rows stay as they are: their shape is pinned in
   fixture-discipline.test.js. */
function paneLook() {
  const out = paneSource ? paneSource() : tmuxPanes();
  const roster = paneRosterFrom(out);
  const claims = readPanes(out).panes.filter((p) => typeof p.claim === 'string' && p.claim).map((p) => ({ claim: p.claim, session: p.session }));
  return { roster, claims };
}
/* kosmos#8640: every pane's session and the folder it is in now, as { session, folder }. The question it answers is
   "is anything running inside this agent's folder", which needs neither the session name nor a claim: an agent a
   person's own tooling relaunched carries neither, and was offered for deletion while running. A second listing (the
   folder is not one of PANE_COLUMNS). THROWS when it could not be read, or on a line it cannot attribute to a pane, so a
   delete check fails closed; [] when no tmux server is running. An injected folder source (tests) always wins;
   otherwise, on Windows the process list when setWin32FolderSource is on (kosmos#8640 Windows); otherwise, with a pane
   source set it never asks tmux and answers []. It asks the default tmux server only, as the roster does. */
let paneFolderSource = null;
function setPaneFolderSource(fn) { paneFolderSource = typeof fn === 'function' ? fn : null; }
/* kosmos#8640 (Windows): the folder check's source on Windows. `true` reads the live process list (server.js turns it
   on beside the Windows roster); a function returns that read's text (tests); null is off (the default, so a suite
   never reads this computer's processes).
   WHAT IT SEES: every process's program folder, and every Windows path its command line names, so an agent or a tool
   started with the agent's folder in its arguments, or from a program inside it, counts as working there.
   NOT COVERED: a process whose only tie to the folder is its WORKING folder. Windows does not let one process read
   another's working folder without native code, so a tool started from inside the folder with no path in its arguments
   is not seen. A process this board may not read (an elevated or another user's) has no path to compare. A path named
   in its UNC spelling (a share's \\server\share form) is not read as one, so a workers folder on a mapped drive named that way is
   not matched. A path glued straight after a letter (a short option such as -o followed by the path) is not read as one.
   kosmos#8685: nor a path a command line names through an environment variable (%USERPROFILE%\...) or as a relative
   path: only an absolute drive path is compared.
   And "off the board's thread" means the process listing: its parse, and the 8.3 lookups (kept to the agents' drive,
   cached per prefix), run on the thread that resumes the read. */
let win32FolderSource = null;
function setWin32FolderSource(src) { win32FolderSource = src === true || typeof src === 'function' ? src : null; }
const WIN32_FOLDERS_OK = 'KOSMOS-FOLDERS-READ-OK';
/* Whole command lines, not cut: a path can come after thousands of characters of flags, and a cut there would hide a
   running process. A Windows command line is at most 32767 characters; the drivers take 32 MiB of output (this box:
   ~110 KB for 425 processes). A listing past that limit fails, and fails closed (the delete is refused). */
const WIN32_FOLDER_SCRIPT = '[Console]::OutputEncoding = [Text.Encoding]::UTF8; '
  + 'Get-CimInstance Win32_Process -ErrorAction Stop | ForEach-Object { '
  + '[Console]::Out.WriteLine(([string]$_.ProcessId) + "`t" + ([string]$_.Name -replace "[\\r\\n\\t]", " ") + "`t" '
  + '+ ([string]$_.ExecutablePath -replace "[\\r\\n\\t]", " ") + "`t" + ([string]$_.CommandLine -replace "[\\r\\n\\t]", " ")) }; '
  + `[Console]::Out.WriteLine('${WIN32_FOLDERS_OK}')`;
/** A Windows read's text: a string as given (a test source), the output of a driver answer that ran and exited 0, else
    null (not run, killed at its limit, a non-zero exit), which refuses the delete. Pure. */
function win32ReadText(got) {
  if (typeof got === 'string') return got;
  return got && got.ran === true && got.status === 0 && typeof got.out === 'string' ? got.out : null;
}
/** The Windows PowerShell every Kosmos Windows read runs (one copy: delete-leftover.js asks this too). */
function win32Powershell() {
  return path.win32.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
}
/* Every Windows path a command line names: each piece that starts at a drive letter, up to a quote. Where an unquoted
   path ends cannot be known (a path may hold a space, and an argument may follow it), so the piece is given whole AND
   cut at every space, `;`, `,` and `'` in it: `--dir C:\w\agent1 --verbose` gives `C:\w\agent1 --verbose` and
   `C:\w\agent1` both. The folder test is by whole folder (the agent's folder or one inside it), so a candidate that is
   not a real path only fails to match; extra candidates can only make the check refuse more, the safe side. */
function win32PathsIn(cmd) {
  const out = [];
  const s = String(cmd || '');
  // Not after a letter: the "p:/" inside http:// or https:// is not a drive (so a path glued to a short option, -oC:\x,
  // is not read either; named under NOT COVERED).
  const starts = [...s.matchAll(/(?<![A-Za-z])[A-Za-z]:[\\/]/g)].map((m) => m.index);
  starts.forEach((at, k) => {
    const piece = s.slice(at, k + 1 < starts.length ? starts[k + 1] : s.length);
    const p = piece.split('"')[0].trimEnd();
    if (p.length <= 3) return;
    /* A QUOTED path ("C:\...") ends at its closing quote, which is known: no cuts. Only an unquoted one is cut.
       Bounded: cuts only within the first 1024 characters (a real folder path is far shorter), 64 at most, so a command
       line of thousands of characters cannot make the candidates grow with its square. */
    if (s[at - 1] !== '"') {
      for (let i = 3, cuts = 0; i < Math.min(p.length, 1024) && cuts < 64; i++) {
        if (/[\s;,']/.test(p[i])) { const cut = p.slice(0, i).replace(/[\s;,']+$/, ''); if (cut.length > 3) { out.push(cut); cuts += 1; } }
      }
    }
    out.push(p);
  });
  return [...new Set(out)];
}
/* An 8.3 short spelling (JOSHU~1) never matches a folder compared by its long name; resolved by its longest part that
   exists, so a tool started through the short name still counts. ONLY on the drive Kosmos keeps its agents on (the
   workers folder's, else the home folder's): a disk look runs on the board's thread, and a path on a network drive that
   has gone away would hold it for the whole SMB timeout (kosmos#7835 fixed that stall for the drive probe). A short
   spelling on any other drive cannot be inside the agent's folder anyway. */
function win32HomeDrive() {
  // The workers folder as create.js keeps it (one rule, there), lazily: create.js is a peer module of this one.
  let d = '';
  try { d = String(require('./create').WORKERS_DIR || ''); } catch { d = ''; }
  if (!d) d = String(process.env.AGENT_WORKFORCE_WORKERS || require('node:os').homedir() || '');
  return /^[A-Za-z]:/.test(d) ? d.slice(0, 2).toLowerCase() : null;
}
function win32LongForm(p, cache) {
  if (!p.includes('~')) return null;
  const drive = win32HomeDrive();
  if (!drive || String(p).slice(0, 2).toLowerCase() !== drive) return null;
  let head = p, tail = '';
  // Up to 32 levels of a missing tail (a path inside the 1024-character cut window has fewer than that in practice).
  for (let i = 0; i < 32 && head.length > 3; i++) {
    let real;
    if (cache && cache.has(head)) real = cache.get(head);
    else { try { real = fs.realpathSync.native(head); } catch { real = null; } if (cache) cache.set(head, real); }   // one look per prefix per read
    if (real) return tail ? path.win32.join(real, tail) : real;
    const cut = Math.max(head.lastIndexOf('\\'), head.lastIndexOf('/'));
    if (cut < 3) break;
    tail = tail ? path.win32.join(head.slice(cut + 1), tail) : head.slice(cut + 1);
    head = head.slice(0, cut);
  }
  return null;
}
/** The Windows read -> rows { session, folder } as readPaneFolders gives, or null with no sentinel (fails closed). */
function readWin32ProcessFolders(out) {
  if (typeof out !== 'string') return null;
  const lines = out.split(/\r?\n/);
  if (!lines.some((l) => l.trim() === WIN32_FOLDERS_OK)) return null;
  const rows = [];
  const realCache = new Map();
  for (const line of lines) {
    const f = line.split('\t');
    if (f.length < 4) continue;
    const [pid, name, exe] = f;
    const session = `${name || 'a program'} (process ${pid})`;
    const folders = [];
    if (/^[A-Za-z]:[\\/]/.test(exe)) folders.push(path.win32.dirname(exe));
    folders.push(...win32PathsIn(f.slice(3).join(' ')));
    for (const folder of folders) {
      rows.push({ session, folder });
      const long = win32LongForm(folder, realCache);
      if (long) rows.push({ session, folder: long });
    }
  }
  return rows;
}
/* Each line is `%<pane id>\t<session>\t<folder>`. A line that does not start with a pane id is a fragment (a folder
   whose name holds a newline splits its line). Since kosmos#8644 such a fragment is the rest of the pane before it
   (marked cut, below); only a line nothing can be attributed to refuses the whole answer. An EMPTY
   folder is well-formed: tmux prints none for a dead pane or one whose program it may not look into (a root
   process). Such a pane is taken to be in no agent's folder; that is a premise, not a measurement. */
/* kosmos#8644 item 2: a folder whose name holds a newline splits its pane's line in two: a head that reads (the pane id,
   the session, the folder up to the newline) and a tail that does not. One such pane, anyone's, used to refuse every
   delete on the computer. Now the head keeps `cut: true` (its folder is only the start of the real one), and the caller
   decides whether the real folder could be inside the agent it asks about. Still THROWN, so every delete still fails
   closed: a line that starts a pane and does not read (a newline in the session name), and a tail with no pane before it. */
function readPaneFolders(out) {
  const lines = String(out || '').split('\n').filter(Boolean);
  const rows = [];
  let last = null;
  for (const line of lines) {
    const m = /^%\d+\t([^\t]*)\t(.*)$/.exec(line);
    // Review 1: a folder that is not an absolute path is not one tmux printed (an older tmux's raw tab in a session
    // name shifts the fields): unreadable, so every delete still fails closed rather than resolve it against the board.
    if (m && m[2] && !m[2].startsWith('/')) throw new Error('we could not make sense of what came back');
    if (m) { last = { session: m[1], folder: m[2] }; rows.push(last); continue; }
    if (/^%\d+\t/.test(line) || !last) throw new Error('we could not make sense of what came back');
    last.cut = true;   // the rest of last's folder, after a newline in its name
  }
  return rows.filter((r) => r.folder);
}
/* kosmos#8644 item 1: one body, two drivers (as tmuxPanesSteps), so the board's synchronous read and the delete plan's
   async one can never read the folders differently, and both fail closed the same way. */
function* paneFoldersSteps() {
  if (paneFolderSource) return readPaneFolders(paneFolderSource());
  /* kosmos#8640 (Windows): Windows has no panes; the folder check reads what PROCESSES are working in (see
     WIN32_FOLDER_SCRIPT). On before the roster's `return []` below, which on Windows (paneSource is win32roster) used
     to leave the delete guard checking names only. */
  if (win32FolderSource) {
    const out = typeof win32FolderSource === 'function' ? win32FolderSource()
      : (yield [win32Powershell(), ['-NoProfile', '-NonInteractive', '-Command', WIN32_FOLDER_SCRIPT], 15000]);
    const rows = readWin32ProcessFolders(win32ReadText(out));
    if (!rows) throw new Error('we could not see what is running on this computer');
    return rows;
  }
  if (paneSource) return [];
  // The tmux that last LISTED panes (tmuxPanesSteps sets it, after any re-pick past a version wall), else the default.
  // `-u`: without a UTF-8 locale tmux writes the tabs as `_`, every line would be unreadable, and every delete refused.
  const got = yield [TMUX_READ_BY || tmuxBin(), ['-u', 'list-panes', '-a', '-F', '#{pane_id}\t#{session_name}\t#{pane_current_path}']];
  if (got.ran && got.status === 0) return readPaneFolders(got.out);
  if (tmuxSaidNoServer(got)) return [];
  throw new Error('we could not see what is running on this computer');
}
function paneFolders() { return driveShSync(paneFoldersSteps()); }
// kosmos#8644 item 1: the same read off the board's thread, for planAsync (a wedged tmux waits there, not on the board).
function paneFoldersAsync() { return driveShAsync(paneFoldersSteps()); }
function paneRosterFrom(out) {
  if (out === null || out === undefined) {
    throw new Error('we could not see what is running on this computer');
  }
  /**
   * ⚠️ AND THE SAME POSTURE FOR AN ANSWER WE CANNOT READ.
   *
   * "We could not ask" and "we asked and understood none of it" are the same
   * thing to a gate: in both, the roster is not evidence that a name is free or
   * that a pane is a stranger's. This function is what decides whether a write
   * reaches an agent, so an unreadable answer has to fail CLOSED here rather
   * than become an empty roster — which every caller reads as "nobody is
   * claiming this name".
   *
   * `listPanes` refuses on the same condition for the board. Two readers, one
   * rule, and the reason they are not one function is that this one is
   * deliberately stricter than `snapshot` about being asked at all.
   *
   * ⚠️ A PARTIAL answer does NOT refuse here, and that is a decision rather
   * than an omission. Refusing on any unreadable line would take every
   * name-keyed read and write away from the whole fleet because one pane's line
   * was mangled — a machine-wide outage caused by a cosmetic fault in one line.
   * The gates this feeds are already conservative about a name they cannot
   * find: `knownAgent` answers false, which fails closed.
   *
   * ⚠️ What it costs, said plainly: `borrowedName` also answers false, so a
   * record stays readable on the strength of a roster this module has just
   * admitted was incomplete. That is the weaker half of the trade, and it is
   * bounded — the alternative is refusing every route on the machine for one
   * bad line, which is a worse failure with a wider blast radius.
   */
  const { panes, rejected } = readPanes(out);
  if (rejected > 0 && panes.length === 0) {
    /* The same sample as `listPanes`, because this refusal reaches a person too
       (every name-keyed route fails closed through here) and a caller cannot
       tell which of the two threw. */
    /* jargon-ok:tmux — a detail line; see the rule above `tmuxPanes`. */
    LAST_LOOK_PROBLEM = `tmux answered and we could not read it. It came back like this: ${oneLine(String(out).split('\n')[0], 160)}`;
    throw new Error('we could not make sense of what came back');
  }
  return onePanePerSession(panes).map((pane) => ({
    sessionName: pane.name,
    // The real tmux session beside the board name, for the same reason
    // `snapshot` publishes it: anything that resolves a per-session artifact
    // needs the name tmux knows, not the one we display.
    session: pane.session,
    isNamedOurs: isNamedOurs(pane),
  }));
}

/**
 * #5333: has this RUNNING agent lost its link to Kosmos? True only when Kosmos launched the session (it is ours by
 * name, and carries the run's token instance) and this board's token file for the agent is there without that run's
 * token: every whoami, inbox, reply, msg, post and report the agent runs is then refused, and nothing else would say
 * so. A missing or unreadable file ('unknown') is never read as lost: a revoke or a wiped store goes unflagged rather
 * than a second board's store flagging every healthy agent.
 */
function linkLostFor(pane) {
  if (!pane || !pane.tokenInstance || !isNamedOurs(pane)) return false;
  try { return sendertoken.instanceState(pane.name, pane.tokenInstance) === 'gone'; } catch { return false; }
}

/* Five minutes. A genuinely working agent heartbeats through its tool calls,
   so a `working` older than this is a claim nobody is standing behind. */
const REPORT_WORKING_DECAY_MS = 5 * 60 * 1000;

/* kosmos#9011: how long the card says what ended the agent's own wait (selfreport's waitCleared). Long enough to be seen
   after an evening away, short enough not to explain yesterday's question forever. */
const WAIT_CLEARED_SHOW_MS = 12 * 60 * 60 * 1000;
/* kosmos#9011: { at, by, state, held } when the agent's own needs_you or blocked was ended within WAIT_CLEARED_SHOW_MS by
   the agent's own clear or other report, a person, leaving the project, a new run or the session ending
   (selfreport.latestOf), else null.
   The page says it only while the card reads idle or working (a new wait, a stop or a limit say themselves). */
function waitClearedOf(report, nowMs) {
  const w = report && report.found === true ? report.waitCleared : null;
  if (!w || typeof w.at !== 'string' || typeof w.by !== 'string') return null;
  const at = Date.parse(w.at);
  const now = Number.isFinite(nowMs) ? nowMs : Date.now();
  if (!Number.isFinite(at) || at > now + 60 * 1000 || now - at > WAIT_CLEARED_SHOW_MS) return null;
  return { at: w.at, by: w.by, state: w.state === 'blocked' ? 'blocked' : 'needs_you', held: w.held === true };
}

/* #1930: the verdict value from engine/authprobe that means the account's sign-in was just
   confirmed LIVE. Only this positive evidence suppresses a scraped auth_failed. Imported from
   authprobe so there is ONE copy of the string, not two that can drift. (status -> authprobe ->
   subscription has no back-edge, so the top-level require is cycle-safe.) */
const LIVE_AUTH_HEALTHY = require('./authprobe').HEALTHY;
/* #2093: the verdict value from engine/codexauthprobe that means the codex account's sign-in is
   POSITIVELY dead (checkLive NONE). Imported here so there is ONE copy of the string, the same
   discipline LIVE_AUTH_HEALTHY above follows. */
const CODEX_AUTH_EXPIRED = require('./codexauthprobe').EXPIRED;

/**
 * One state from two witnesses: the agent's own report and the pane reader.
 * A fresh report is authoritative; the reader stays as corroboration and
 * audit (#188, and the architecture note on #253: reports as truth, readers
 * as evidence -- both, never a choice between them).
 *
 * The precedence, in order, and each line is a rule rather than a tiebreak:
 *
 *   1. No report -> the scraped verdict, untouched. An agent that never
 *      adopted the verb renders exactly as today.
 *   2. STRUCTURE OUTRANKS ANY CLAIM ABOUT LIVENESS, both directions. A pane
 *      whose process is gone (`stopped` at STRUCTURED confidence) is stopped
 *      whatever the record's last line says -- an agent cannot report its own
 *      death, so a crash's last word is `working` forever and must not win.
 *      And a live process that reported `stopped` is running, whatever it
 *      said: the scraped state stands, with the contradiction SURFACED.
 *   3. THE RED IS NEVER SUPPRESSED BY A REPORT. A scraped `needs_you` beside
 *      a report that says otherwise renders `needs_you`, with the conflict
 *      surfaced. This is deliberate asymmetry for the interface's one known
 *      hole (a question asked through the runtime's question tool fires no
 *      hook, so the reporter can honestly not know) -- and false calm is the
 *      failure that ships, four times now on this fleet.
 *   3b. NOR IS A DEAD TOKEN (#886). A scraped `auth_failed` stands over any
 *      report: no hook fires once the request itself is refused, so the
 *      reporter cannot know, and an idle report never decays (rule 6), which
 *      would render a 401 loop as "at rest" forever.
 *   3c. A SCRAPED RATE LIMIT IS A WARNING, NOT A VERDICT (#966). It used to
 *      share 3b, on 3b's reasoning -- but that reasoning is about a REFUSED
 *      REQUEST, and a usage limit refuses the model, not the credential. The
 *      hook still fires, so the reporter still knows. Josh watched an agent
 *      answer two messages and report `done` while a promotional banner had
 *      its card reading "Paused". A FRESH report therefore wins and the screen
 *      is surfaced as the conflict; stale or absent, 3b's treatment stands,
 *      because then the screen is the only witness there is.
 *   4. A fresh reported `working` is working, in the agent's own words.
 *   5. A STALE `working` DECAYS TO UNKNOWN, NEVER TO IDLE. A report that
 *      stopped arriving says the REPORTER stopped, not that the agent
 *      finished; an agent mid-task rendered "resting quietly" is the
 *      false-negative this board has paid for repeatedly, because nobody
 *      investigates calm. Before decaying, the pane gets its say: a screen
 *      still visibly mid-task means the agent is alive, so that renders as
 *      the scraped working rather than collapsing to unknown before the
 *      comparison can happen. (Until #3529 this case ALSO surfaced a
 *      "reporter may be broken" contradiction sentence; Josh removed that
 *      sentence app-wide as user-facing staleness hedging, so the state is
 *      unchanged but `conflict` is now null here. See the rule-5 return, and
 *      the deliberate exception noted under the general `conflict` rule.)
 *   6. `idle`, `needs_you` and `blocked` do NOT decay: an idle agent has no
 *      execution to heartbeat with, and a question keeps standing until it
 *      is answered. Their liveness guard is rule 2, not a clock.
 *
 * `conflict` on the answer is a sentence when the two witnesses materially
 * disagree, null otherwise. Surfaced, never silently resolved: a silent
 * override is how two sources of truth become one confident lie.
 * ⚠️ ONE DELIBERATE EXCEPTION (#3529, Josh 2026-09-23): rule 5's
 * reporter-broken case IS a material disagreement (a stale report against a
 * live-working screen) yet now returns `conflict: null`. That is a product
 * decision, not a silent override: Josh ruled the "reporter may be broken"
 * sentence out as user-facing staleness hedging. The state still reflects the
 * live screen; only the sentence is withheld. The sign-in-loop and
 * reported-stopping-but-running conflicts still surface.
 */
/**
 * What the agent SAID, as a clause to hang off a conflict sentence (#1259).
 *
 * 🛑 WINNING THE PRECEDENCE WAS DELETING THE LOSER'S EVIDENCE. Measured:
 *
 *   reported needs_you "May I merge the PR?"  vs scraped rate_limited
 *      -> needs_you, because = "May I merge the PR?"      the question survives
 *   the same report                           vs scraped auth_failed
 *      -> auth_failed, and the string "May I merge the PR?" appears NOWHERE
 *
 * The precedence itself is right and is not touched here: a dead token is
 * exactly the thing a reporter cannot know (#966 rule 3b). But it is also the
 * one case where the LOSING witness knew something the winner cannot, because a
 * screen cannot show what an agent is waiting to be told. So the person fixes
 * the sign-in, is never told a question was asked, and the record no longer
 * holds it to tell them later. Agents do not ask twice.
 *
 * 🔑 ONLY FROM A FRESH REPORT, the same decay rule 3 and rule 5 already use. A
 * two-day-old question carried onto today's screen is a different lie, and the
 * stale rate-limit branch below is stale BY CONSTRUCTION, so this returns null
 * there without needing to know that.
 *
 * ⚠️ CAPPED. `because` and `on` are agent-authored text on its way to a
 * person's card, the same posture as every evidence line in this module.
 */
function saidWords(reported, nowMs) {
  if (!reported || reported.found !== true) return '';
  const at = Date.parse(reported.at || '');
  if (!Number.isFinite(at) || (nowMs - at) > REPORT_WORKING_DECAY_MS) return '';
  const trim = (v, n) => {
    const t = String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
    if (!t) return '';
    return t.length > n ? t.slice(0, n) + '…' : t;
  };
  if (reported.state === 'needs_you') {
    const q = trim(reported.because, 120);
    return q ? `, and it had asked: ${q}` : '';
  }
  if (reported.state === 'blocked') {
    const on = trim(reported.on, 80);
    if (!on) return '';
    const owner = trim(reported.owner, 60);
    return owner ? `, and it reported being blocked on ${on}, owned by ${owner}` : `, and it reported being blocked on ${on}`;
  }
  return '';
}

/* #4588: Google's shared Antigravity quota. bin/agy-report-bridge.js reports it as an AUTOMATIC idle (the loop has
   ended) whose `because` starts with QUOTA_REPORT_PREFIX and whose `until` is the reset as a strict ISO time. All three
   are required (review 3): any agent's hook can pass an `until` through, and Date.parse reads "5" as a date, so the
   bridge's own sentence is what makes it this. quotaResetOf returns the reset in epoch ms for such a report,
   quotaPauseUntil only while it is still ahead of nowMs. QUOTA_RESUME_WINDOW_MS is how long after the reset the resume
   sweep (engine/agyquota.js) acts and the card says the quota reset, one constant for both. */
const QUOTA_REPORT_PREFIX = "Paused: this Google account's shared Antigravity quota ran out.";
const QUOTA_RESUME_WINDOW_MS = 6 * 60 * 60 * 1000;
function quotaResetOf(reported) {
  if (!reported || reported.found !== true || reported.state !== 'idle' || reported.by !== 'auto') return null;
  if (typeof reported.because !== 'string' || !reported.because.startsWith(QUOTA_REPORT_PREFIX)) return null;
  if (typeof reported.until !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/.test(reported.until)) return null;
  const at = Date.parse(reported.until);
  return Number.isFinite(at) ? at : null;
}
function quotaPauseUntil(reported, nowMs) {
  const at = quotaResetOf(reported);
  if (at === null) return null;
  return at > (Number.isFinite(nowMs) ? nowMs : Date.now()) ? at : null;
}

/* #5805: Claude Code's StopFailure self-report for a usage limit (kosmos-report-hook.js: an automatic blocked on
   "provider api (rate_limit)"). */
function providerLimitReport(reported) {
  return !!reported && reported.state === 'blocked' && reported.by === 'auto'
    && /^provider api \(rate_limit\)$/.test(String(reported.on || ''));
}
/* The runner a pane's card shows (#5948: one derivation, read by the card and by reconcileReport's sign-in rule). */
function cardRunnerOf(pane) {
  return (pane.runner === 'codex' || (!pane.runner && isCodexCommand(pane.command))) ? 'codex' : pane.runner === 'gemini' ? 'gemini' : (pane.runner === 'grok' || isGrokCommand(pane.command)) ? 'grok' : (pane.runner === 'antigravity' || isAntigravityCommand(pane.command)) ? 'antigravity' : pane.runner === 'muse' ? 'muse' : 'claude';
}
/* Which runner a pane is, as the observation arms in snapshot read it: a tag, or (codex, grok, agy) a command before its
   tag lands (#3953). #5959 slice 2 reads the provider from this too, so an observation is read back under the provider
   it was filed under. */
function paneObservedKinds(pane) {
  return {
    codex: pane.runner === 'codex' || isCodexCommand(pane.command),
    gemini: pane.runner === 'gemini',
    grok: pane.runner === 'grok' || isGrokCommand(pane.command),   // #3953: before its tag lands too
    agy: pane.runner === 'antigravity' || isAntigravityCommand(pane.command),
    muse: pane.runner === 'muse',   // #3939: kept out of the Claude arm, like agy
  };
}
/* #5959 slice 2: the provider whose observations speak for this pane, in the arms' order (codex, gemini, grok, then
   Claude for a pane that is none of them). Null for Antigravity and Muse: nothing is recorded for them. It can differ
   from the card's runner (cardRunnerOf) for a tag and a command that disagree. */
function observedProviderOf(pane) {
  const k = paneObservedKinds(pane);
  if (k.codex) return observed.PROVIDER.OPENAI;
  if (k.gemini) return observed.PROVIDER.GOOGLE;
  if (k.grok) return observed.PROVIDER.XAI;
  if (k.agy || k.muse) return null;
  return observed.PROVIDER.ANTHROPIC;
}
/* #5959 slice 2: when this agent was last seen working, for its page's health line. { at: ISO, why: null } when Kosmos
   saw it; { at: null, why: 'not_seen' } when its provider is observed but nothing was seen since the board started (the
   record is in memory); { at: null, why: 'no_source' } for Antigravity and Muse. Null for a pane that is not ours,
   which is never observed. */
function lastWorkedOf(pane) {
  if (!isNamedOurs(pane)) return null;
  const provider = observedProviderOf(pane);
  if (!provider) return { at: null, why: 'no_source' };
  const at = observed.lastOk(provider, pane.name);
  return at === null ? { at: null, why: 'not_seen' } : { at: new Date(at).toISOString(), why: null };
}
/* #7786: true when this card reads idle and its agent has never taken a turn (selfreport.turnTakenOf), so the card can
   say "Not started yet" rather than the "Idle" of an agent resting after work. Only for Claude Code and Grok: both
   report through the one hook (engine/kosmos-report-hook.js), which writes `started` at launch and a row on every
   prompt (UserPromptSubmit) and finished answer (Stop), so a record holding only starts means no turn. Gemini, Codex,
   Antigravity and Muse report through other events, where a turn may write nothing; for them the card keeps its word
   rather than call a working agent not started. False when the record cannot say (turnTakenOf null): the old word.
   A turn whose report never reached the board (it was down or restarting) leaves no row, so that agent reads "Not
   started yet" until its next turn writes one. */
const NEVER_TURNED_RUNNERS = new Set(['claude', 'grok']);
function neverTurnedOf(pane, status) {
  if (!status || status.state !== STATE.IDLE || !isNamedOurs(pane)) return false;
  if (!NEVER_TURNED_RUNNERS.has(cardRunnerOf(pane))) return false;
  if (reportsMissingOf(pane, status)) return false;   // kosmos#9422: it has worked; its turns' reports did not arrive
  try { return selfreport.turnTakenOf(pane.name) === false; } catch { return false; }
}
/* kosmos#9422 item 1 slice 3: a Claude Code agent whose own record holds a launch and no turn (selfreport.turnTakenOf
   false) while this board has itself seen it working (observed.lastOk, set by this sweep when the pane shows a turn in
   progress, kept in memory and forgotten when an agent is created or removed under the name). Its hook writes a row on
   every prompt, so a turn seen with no row means its reports are not reaching the board: the card says so, instead of
   "Not started yet". Claude Code only: the only runner whose working is both
   reported by that hook and observed here (Grok's hook reports turns, but this board records no Grok observation).
   Not seen: a record with no launch row at all (turnTakenOf null), so an agent whose reports never reached the board
   even at launch keeps its old word; and anything before this board started, since the observation is in memory.
   Review 1: only on an IDLE card, the one "Not started yet" is said on. Idle means the turn seen has ended, so its
   prompt's report (sent in the background at UserPromptSubmit) has had its time to land: a snapshot taken while a first
   turn is starting never reads it. And a card in any other state keeps that state's word (a permission prompt, a
   sign-in problem, a rate limit, a restart), which says more than this would. */
function reportsMissingOf(pane, status) {
  if (!status || status.state !== STATE.IDLE) return false;
  if (!isNamedOurs(pane) || cardRunnerOf(pane) !== 'claude') return false;
  let taken;
  try { taken = selfreport.turnTakenOf(pane.name); } catch { return false; }
  if (taken !== false) return false;
  return observed.lastOk(observed.PROVIDER.ANTHROPIC, pane.name) !== null;
}
/* kosmos#9539: reports this agent's hook lost to the board in the last day (engine/selfreport.js lostReportsOf, which reads
   a record again only when it changed), for a line on its card. Any card of ours with a pane; a failed read is null. */
function lostReportsCard(pane, nowMs) {
  if (!pane || !isNamedOurs(pane)) return null;
  try { return selfreport.lostReportsOf(pane.name, Number.isFinite(nowMs) ? nowMs : Date.now()); } catch { return null; }
}
/* #5948: the automatic report of a turn its provider refused for the sign-in (see the blocked rule in reconcileReport). */
function providerAuthReport(reported) {
  return !!reported && reported.state === 'blocked' && reported.by === 'auto'
    && /^provider api \(authentication_failed\)$/.test(String(reported.on || ''));
}

/* kosmos#9817: the Muse front's automatic report that Meta refused the agent's conversation for good
   (bin/agy-report-bridge.js CONVERSATION_REFUSED_ON). Only the automatic one: an agent's own words never offer the button. */
function conversationRefusedReport(reported) {
  return !!reported && reported.state === 'blocked' && reported.by === 'auto'
    && /^provider api \(conversation_refused\)$/.test(String(reported.on || ''));
}

/* kosmos#9880: Codex calls nobody when a turn fails (its notify program fires only for a turn that completes), so a
   Codex agent whose provider refused it read Idle. Its session file does say so (engine/codexsession.js turnFailedAt:
   the last turn ended in an error and nothing has happened since), and this sweep already reads that file once a tick.
   So the failure stands in for the report the agent could not send: the same automatic "blocked on the provider"
   line the Claude, Grok and Gemini hooks file (a kind selfreport TRANSIENT_PROVIDER_BLOCK names), with the same
   words. Nothing is written: it is read again every tick, and it ends by itself when the session file shows a new
   turn (codexsession clears it at task_started). A report the record holds that is as new as the failure, or newer,
   stands instead: the agent or the person has spoken since. The same residual as those hooks: it replaces an older
   wait the agent filed on purpose, until the next turn. A record whose time cannot be read is left alone.
   Review 1: only while the run that failed is the one still running. Codex writes its session file at the first turn,
   not at launch, so after a restart the newest file is still the old run's, failure and all, and nothing would end the
   block: a restarted Codex agent sends no report until a turn completes, and automatic work is not handed to a
   blocked card. So the failure is dropped when the agent's run started after it (`runStartedMs`, the tmux session's
   creation, which a restart renews) or when its job was rewritten after the session file was last written
   (`jobIsNewer`: an account reconnect or move, a model or provider change). Where the start cannot be read (no tmux:
   Windows) and the job was not rewritten, a restarted agent keeps the block until its next turn. */
const CODEX_FAILED_TURN_ON = 'provider api (api_error)';
const CODEX_FAILED_TURN_WORDS = 'Its last turn failed, so it is not answering';
function codexFailedTurnReport(reported, codexSess, { runStartedMs = null, jobIsNewer = false } = {}) {
  if (!codexSess || codexSess.found !== true || typeof codexSess.turnFailedAt !== 'string') return reported;
  const failedMs = Date.parse(codexSess.turnFailedAt);
  if (!Number.isFinite(failedMs)) return reported;
  if (jobIsNewer === true) return reported;
  if (typeof runStartedMs === 'number' && Number.isFinite(runStartedMs) && runStartedMs > failedMs) return reported;
  if (reported && reported.found === true) {
    const saidMs = Date.parse(reported.at);
    if (!Number.isFinite(saidMs) || saidMs >= failedMs) return reported;
  }
  const code = typeof codexSess.turnFailedCode === 'string' && /^[a-z0-9_ ]{1,60}$/.test(codexSess.turnFailedCode) ? codexSess.turnFailedCode : '';
  return {
    found: true, state: 'blocked', at: codexSess.turnFailedAt, by: 'auto',
    on: CODEX_FAILED_TURN_ON, owner: 'provider',
    because: CODEX_FAILED_TURN_WORDS + (code ? ': ' + code : ''),
  };
}

/* The sweep's call of it: when this agent's run started and whether its job is newer than the session file are read
   only for a session that holds a failure (one cached list of sessions, one stat), so a healthy agent costs nothing. */
function codexFailedTurnOf(pane, reported, codexSess, now) {
  if (!codexSess || codexSess.found !== true || typeof codexSess.turnFailedAt !== 'string') return reported;
  let runStartedMs = null;
  let jobIsNewer = false;
  /* Review 2: by the SESSION's own name (pane.session), which is not the card's name for an agent whose session carries
     a world key or a suffix (most of them): by the card's name the lookup found nothing and a restart never ended the
     block. Never for a Windows agent: it has no tmux session, and asking would run tmux on the board's thread each
     tick (oneStepOf returns early for the same reason). */
  let win = false;
  try { win = require('./win32roster').isWin32Pane(pane) === true; } catch { win = false; }
  if (!win) { try { runStartedMs = sessionStartedAtFromTmux(pane.session || pane.name, now); } catch { runStartedMs = null; } }
  try { jobIsNewer = !!codexSess.file && writtenBeforeJob(codexSess.file, pane.name) === true; } catch { jobIsNewer = false; }
  return codexFailedTurnReport(reported, codexSess, { runStartedMs, jobIsNewer });
}

/* kosmos#11375: no turn is running. The screen says so (idle), or, for an agent whose resting screen nothing here can
   read, its own turn-end report does (`turnOver`, set by the snapshot from turnOverSince). */
function atRest(scraped) {
  return scraped.state === STATE.IDLE || (scraped.state === STATE.UNKNOWN && scraped.turnOver === true);
}

/* kosmos#11375: the agents whose resting screen reads `unknown`: Muse always (Kosmos draws that screen and reads its
   reports), Grok always, Gemini in a tall window. Antigravity is left out: its resting screen is read, so `unknown`
   there can be a question in front of the person. */
const TURN_END_RUNNERS = new Set(['grok', 'muse', 'gemini']);

/**
 * kosmos#11375: did this agent's last turn end after it said it was waiting, with no work reported since? Its program
 * reports both edges of a turn by itself, and the report route keeps the two times even where the wait stands and the
 * report is refused (engine/activity.js, 'working' and 'turnend'). Both tests are needed: the end must be newer than the
 * question (asked during a turn), and newer than the last sign of work (a later turn). Either time missing is no.
 */
function turnOverSince(name, runner, reported) {
  if (!TURN_END_RUNNERS.has(runner) || !reported || (reported.state !== 'needs_you' && reported.state !== 'blocked')) return false;
  const end = activityStore.read(name, 'turnend');
  const ended = end && end.found ? Date.parse(end.at) : NaN;
  if (!(ended > Date.parse(reported.at))) return false;
  const work = activityStore.read(name, 'working');
  return Boolean(work && work.found) && ended > Date.parse(work.at);
}

/* kosmos#11375: nothing but its prompt is in front of a typed line. A menu, a sign-in page or an empty screen also reads
   `unknown`, so Grok's and Gemini's prompt must be drawn, with no question or running turn of Gemini's above it (it can
   draw both; geminiAskEnded's reading).
   Muse's screen is Kosmos's own and has nothing else to show. */
function promptIsClear(runner, text) {
  if (typeof text !== 'string') return false;
  if (runner === 'muse') return true;
  if (runner === 'gemini' && (geminiAskReading(text, true) || /\(esc to cancel\b/.test(text.split('\n').filter((r) => r.trim()).slice(-GEMINI_LIMIT_ROWS).join('\n')))) return false;
  return promptText(runner, text).ok === true;
}

// #4588 part 3: not pure for an Antigravity quota report: it also reads agyquota's pool memory (see the quota block).
function reconcileReport(reported, scraped, nowMs, liveAuth, disruptionRec, codexLiveAuth, activity, runner) {
  /* #1930: a live-HEALTHY account means a scraped auth_failed is STALE, whether or not the
     agent has reported. Handle it HERE, above the no-report early return below, so a
     never-reported agent -- one that hit a 401 on launch and sits idle at a prompt after an
     off-pane repair -- is not left reading auth_failed forever, which is the exact haunt this
     card targets. Re-enter with the auth signal removed so the report rules (or the no-report
     handling) produce the underlying state, with the staleness surfaced. ONLY positive
     live-HEALTHY evidence reaches this branch; every other verdict falls through to rule 3b
     and auth_failed stands (no false calm). The re-entry's scraped state is UNKNOWN, so this
     cannot recurse. */
  if (scraped.state === STATE.AUTH_FAILED && liveAuth === LIVE_AUTH_HEALTHY) {
    /* #1930 ONE-DIRECTIONAL FRESHNESS GUARD. The base behaviour (below) SUPPRESSES a
       scraped auth_failed under a live-HEALTHY probe -- the rejection is stale
       scrollback from before the account was repaired. The guard WITHHOLDS that
       suppression (shows the red) on ONE condition only: POSITIVE evidence that the
       auth-error region is still producing NEW lines since the account went healthy
       (activity.newErrorsSinceHealthy === true) -- a live 401 loop under a probe that
       cached healthy a moment ago (sub-case-2). It never ADDS suppression of its own,
       and unknown / no-sample activity (activity null or newErrorsSinceHealthy false)
       leaves the base suppression standing, so control (b) -- HEALTHY + no-new-errors
       -- stays SUPPRESSED and there is NO regression. The guard STRICTLY REDUCES
       false-calm, never increases it. (The other false-calm source -- a healthy report
       that has actually gone quiet/stuck -- is #2019's bounded timeout's job, not this
       guard's; this one is additive/positive-only so it never false-alarms an idle-but-
       healthy agent.) */
    if (activity && activity.newErrorsSinceHealthy === true) {
      /* Handled explicitly here, NOT by falling through to rule 3b below: rule 3b's
         invariant is "reaching here means liveAuth is NOT HEALTHY", and this case is
         HEALTHY. Show the scraped auth_failed with its evidence line and an honest
         conflict naming the split (probe healthy, screen still rejecting). */
      return {
        ...scraped,
        reported: false,
        conflict: 'the account sign-in currently reads valid, but its screen is still producing new Claude sign-in rejections, so a live rejection loop is running' + saidWords(reported, nowMs),
      };
    }
    /* #7369: a Windows stream reading carries the plain state under the refusal (`underlying`), so a re-signed-in
       Windows agent reads idle or working again rather than "can't tell" until its next turn (which a held queue
       would never give it). A Mac screen has no such reading: UNKNOWN, as before. Neither is AUTH_FAILED, so this
       still cannot recurse. */
    const under = scraped.underlying && typeof scraped.underlying === 'object' && typeof scraped.underlying.state === 'string'
      && scraped.underlying.state !== STATE.AUTH_FAILED ? scraped.underlying : null;
    /* Review 2: stays cleared. Review 3: only when the HEALTHY check began after this refusal: a cached HEALTHY from
       before it (another agent on the account, or this one's earlier clear) shows the plain state for this tick only,
       and the next check, asked after the refusal, decides. */
    if (under && typeof scraped.authSince === 'string' && Number(scraped.authCheckStartedAt) > Date.parse(scraped.authSince)) {
      if (typeof scraped.authKey === 'string') noteWin32AuthCleared(scraped.authKey);
    }
    const reentry = under
      ? { state: under.state, confidence: CONFIDENCE.SCRAPED, because: under.because }
      : { ...scraped, state: STATE.UNKNOWN, confidence: CONFIDENCE.NONE, reason: null };   // #9701: no screen code on an unknown
    const answer = reconcileReport(reported, reentry, nowMs, liveAuth, disruptionRec, codexLiveAuth, activity, runner);
    return { ...answer, conflict: 'its screen shows an old Claude sign-in rejection, but the account sign-in is currently valid, so the rejection is stale' };
  }
  /* #4006: a restart that did NOT come back (disruption.fail). Not "restarting" and not a quiet
     "not running": the person has to act, so it reads as needs_you (red on the board; not a phone
     notification, which only a REPORTED needs_you sends).
     Josh's Grok agent sat dead for 23 minutes behind a plain stopped card before this. Only while
     nothing is running (the scrape is STOPPED); the agent coming back ends it, and status clears
     the record then. */
  if (disruptionRec && disruptionRec.failed === true
      && scraped.state === STATE.STOPPED && scraped.confidence === CONFIDENCE.STRUCTURED) {
    return {
      state: STATE.NEEDS_YOU,
      confidence: CONFIDENCE.STRUCTURED,
      because: 'Kosmos restarted this agent and it did not come back. Restart it to bring it back',
      disruption: { cause: disruptionRec.cause, startedAt: disruptionRec.startedAt, timedOut: true, failed: true },
      reported: false,
      conflict: null,
    };
  }
  /* #2019: a dead pane is "gone" UNLESS we are the ones who just took it out. If
     a fresh disruption record is on file (a restart / model / provider /
     account / instructions change we initiated, still inside its window) and the
     pane reads structured-STOPPED, the honest reading is RESTARTING, not
     absence -- the person who clicked the button must never be told the agent
     does not exist. Checked HERE, at the very top and ABOVE the no-report early
     return below, on purpose: a just-restarted agent usually has NO fresh
     self-report (the funnel is the restart, not a hook), so a check buried in
     the report rules would miss the exact case this card is about. It also
     outranks a reported "stopping": an agent that said it was stopping and was
     then restarted by us is mid-restart, and the cause we recorded is the truer
     thing to show. The signal is resolved by the caller (like liveAuth) so this
     stays pure. It self-heals both ways with NO cleanup: the instant the pane
     has a Claude process again, scraped is no longer STOPPED and this is
     skipped; and once the window elapses, disruptionRec is null and a restart
     that never came back falls through to the honest STOPPED readings below --
     never a spinner that lies forever. */
  if (disruptionRec && disruptionRec.cause
      && scraped.state === STATE.STOPPED && scraped.confidence === CONFIDENCE.STRUCTURED) {
    const timedOut = disruptionRec.timedOut === true;
    return {
      state: STATE.RESTARTING,
      confidence: CONFIDENCE.STRUCTURED,
      /* A plain fallback sentence for non-frontend consumers and tests; the
         board renders the real copy ("Restarting agent" / "Switching to
         <model>") from `disruption.cause` + the card's model field. On timeout
         the copy is the honest "not back yet", and `timedOut` tells the render to
         STOP the animated K (it is no longer in-progress, it has overrun) and show
         that message rather than a spinner that lies forever (#920). We stay in
         the RESTARTING FAMILY -- never a bare STOPPED that reads as "this agent
         doesn't exist", which is the whole point of the card. */
      because: timedOut
        ? 'we restarted this agent and it has not come back yet'
        : 'we are restarting this agent, so it is briefly out of view',
      disruption: { cause: disruptionRec.cause, startedAt: disruptionRec.startedAt, timedOut },
      reported: false,
      conflict: null,
    };
  }
  /* #2093: a running codex agent whose screen says nothing we recognise (UNKNOWN) but whose
     OpenAI sign-in is POSITIVELY dead (codexauthprobe verdict EXPIRED, from a checkLive NONE) is
     the #1906 fail-open residual surfacing on turn 1: an unreachable-at-create-but-actually-dead
     key that create.accountConnectable let through, now 401ing raw. Surface it as auth_failed
     with a re-auth remedy instead of leaving the raw 401 unclassified, so the person gets an
     action rather than a mystery. This is the codex analog of the CLAUDE `authFailed(tail)`
     scrape (classify() ~2418) which the codex classify branch has no equivalent of.

     Placed HERE at the top, above the no-report early return, for the SAME reason the disruption
     branch is: a turn-1-401 codex agent usually has NO fresh self-report (the request 401s
     before any hook can fire), so a check buried in the report rules would miss the exact case.
     And a dead credential outranks any report the same way a scraped Claude auth_failed does
     (#886/#874): once the token is rejected no hook fires, so the reporter's last word cannot
     know it is stale.

     🛑 codexLiveAuth is resolved by the caller ONLY for a codex pane whose scrape was UNKNOWN
     (snapshot()), and the probe returns EXPIRED ONLY on a POSITIVE checkLive NONE -- unreachable
     / unchecked / stale / connected never reach here, so a good or unverifiable account never
     reddens. The `scraped.state === STATE.UNKNOWN` guard is belt-and-braces: it keeps this from
     ever overriding a screen that DID say something (a real WORKING/NEEDS_YOU codex pane), even
     if a future caller resolved the signal more broadly. */
  if (scraped.state === STATE.UNKNOWN && codexLiveAuth === CODEX_AUTH_EXPIRED) {
    return {
      state: STATE.AUTH_FAILED,
      confidence: CONFIDENCE.SCRAPED,
      because: 'its OpenAI sign-in is not working',
      /* No pane line to ride along (the whole point is the screen said nothing usable); a fixed
         remedy sentence, the codex analog of the friendly Claude line's "Please run /login". */
      evidence: 'Its OpenAI sign-in is not working. Reconnect the account to continue.',
      reported: false,
      conflict: reported && reported.found === true
        ? 'its OpenAI sign-in is being rejected, which its reports cannot know about' + saidWords(reported, nowMs)
        : null,
    };
  }
  if (!reported || reported.found !== true) {
    /* 🔑 "IT HAS NEVER SAID ANYTHING" IS A DIFFERENT FACT FROM "WE COULD NOT TELL",
       and only one of them is actionable (#1315). `selfreport.read` already
       separates NEVER_REPORTED from UNREADABLE and NOTHING HAS EVER CONSUMED THE
       DISTINCTION - it was defined, returned, and read by no caller outside its
       own module.

       🛑 THE CASE IT WAS WRITTEN FOR, measured 2026-08-28: a codex agent stops at
       a first-run prompt before it can do anything. `classify` reads that pane as
       `unknown` - the same word it uses for an agent that is merely quiet -
       because the codex markers are question-shaped and the prompt is not a
       question. So the board said the same thing about a blocked agent and a busy
       one, and nobody could tell them apart.

       ⭐ AN AGENT THAT HAS NEVER REPORTED HAS AN EMPTY REPORT HISTORY, AND THAT IS
       MACHINE-CHECKABLE WITHOUT READING ITS SCREEN. It is the one fact about a
       stuck first launch that does not depend on guessing what a pane says.

       ⚠️ ONLY WHEN THE SCRAPE ALREADY SAYS UNKNOWN. If the screen told us
       something, that answer stands - a never-reported agent whose pane clearly
       shows it working is working, and overriding that would trade a true reading
       for a bookkeeping fact.
       ⚠️ AND IT CHANGES NO STATE. `unknown` stays `unknown` and the confidence is
       untouched; only the sentence gets truer. A state change here would put a
       new light on the board for every agent that has not spoken yet, which is
       most of them on any machine that predates self-reporting. */
    /* 🛑 selfreport's NO_READING, NOT THIS MODULE'S. Both files export a constant of
       that name and they hold DIFFERENT keys: status.js has NO_TRANSCRIPT and
       UNREADABLE only. Written against the local one, this compared
       `reported.because` to `undefined` and would have fired on every report
       whose `because` was absent - the wrong agents, silently. Caught before it
       ran; same shape as two delimited blocks with near-identical names. */
    const neverSpoke = !!(reported && reported.because === selfreport.NO_READING.NEVER_REPORTED);
    if (neverSpoke && scraped && scraped.state === STATE.UNKNOWN) {
      return {
        ...scraped,
        because: 'it has never reported anything, so we cannot tell what it is doing',
        reported: false,
        conflict: null,
      };
    }
    return { ...scraped, reported: false, conflict: null };
  }

  const said = (fallback) => reported.because || fallback;

  // Rule 2: the process is gone. Agreement is a clean goodbye; anything
  // else is a crash, which is rule 2's whole reason to exist -- not a
  // contradiction to flag but the honest reading of a dead process.
  if (scraped.state === STATE.STOPPED && scraped.confidence === CONFIDENCE.STRUCTURED) {
    if (reported.state === 'stopped') {
      return { state: STATE.STOPPED, confidence: CONFIDENCE.STRUCTURED, because: 'it said it was stopping', reported: true, conflict: null };
    }
    return { ...scraped, reported: false, conflict: null };
  }
  // Rule 2, the other direction: it said goodbye and is visibly still here.
  if (reported.state === 'stopped') {
    return { ...scraped, reported: false, conflict: 'it reported stopping, but it is still running' };
  }
  /* #4588: paused on the account's shared Google quota until its reset (see quotaPauseUntil). The existing
     rate_limited state, which the board already shows as Paused; the resume sweep (engine/agyquota.js) types a
     carry-on line into the agent after the reset, and its next automatic working clears this. */
  /* Kosmos's own sentences, never the report's text (Google's raw error, and a relative "Resets in" that goes stale,
     #215): the detail header quotes `because`. */
  /* Only over a screen that says nothing (agy's is never read, so always for agy): a question, work or a lost
     connection read off a screen outranks this report (review 2). */
  const quotaAt = (scraped.state === STATE.UNKNOWN || scraped.state === STATE.IDLE) ? quotaResetOf(reported) : null;
  if (quotaAt !== null) {
    const now = Number.isFinite(nowMs) ? nowMs : Date.now();
    const hhmm = require('./quotawords').quotaResetWords(quotaAt, now);
    if (quotaPauseUntil(reported, now) !== null) {
      return { state: STATE.RATE_LIMITED, confidence: CONFIDENCE.STRUCTURED, because: "its Google account's shared Antigravity quota ran out; it resets at " + hhmm, evidence: null, reported: true, conflict: null, quotaUntil: new Date(quotaAt).toISOString() };
    }
    /* #4588 part 3: its own reset has passed, but its Google account's shared quota (one per account) is still paused, and
       the board holds this one with it: agyquota.heldBackBy, the resume's own rule (a pause first seen inside this
       agent's own six hours), so the card says Paused while the pause the resume is waiting on still stands, and never
       for an old stop the resume will not pick up. For the grace and stagger after that reset it shows the line below,
       which is true until the carry-on line lands (PR A's own call). The card says the pool holds it, not that "the quota
       reset". The pool's time rides in poolUntil, never quotaUntil: quotaUntil feeds the pool memory, and a card that
       echoed the pool's reset back into it would keep the pool held after the colleague's reset was corrected. The memory
       is fed by the resume sweep and by automatic sends to agy agents; with the resume switched off it may be empty,
       and this falls to the line below. It is a reported time, held to on purpose, so it is said as reported; the card
       does not say how long Kosmos holds its messages (the hold runs by its own rule and release steps, agyquota.js). */
    let poolAt = null;
    /* With the quota-hold brake on (AGENT_WORKFORCE_AGY_QUOTA_HOLD_OFF=1) the resume restarts each agent on its own reset
       and nothing is held, so the card must not say the pool holds it. */
    try {
      const agy = require('./agyquota');
      poolAt = agy.quotaHoldOff(process.env) ? null : agy.heldBackBy(quotaAt);
    } catch { poolAt = null; }
    if (poolAt !== null && poolAt > now) {
      const poolHhmm = require('./quotawords').quotaResetWords(poolAt, now);
      return { state: STATE.RATE_LIMITED, confidence: CONFIDENCE.STRUCTURED, because: 'the reset it was given (' + hhmm + ") has passed, but its Google account's shared quota was reported paused until " + poolHhmm, evidence: null, reported: true, conflict: null, poolUntil: new Date(poolAt).toISOString() };
    }
    /* Past the reset, while this is still its latest report: its turn was cut off and nothing has started it again
       (the resume may be switched off, have given up, or not have landed). Said as such, never "nothing is needed"
       (review 5), and never the report's own text. */
    return { state: STATE.IDLE, confidence: CONFIDENCE.STRUCTURED, because: 'its turn stopped when its Google quota ran out and has not picked up again (the quota reset at ' + hhmm + ')', reported: true, conflict: null };
  }
  // Rule 3b (#886): a DEAD TOKEN or a RATE LIMIT read off the screen stands
  // over ANY report. Once the token is rejected no hook fires, so the
  // reporter's last word (an idle that never decays, rule 6, or a fresh
  // working) is precisely the thing it cannot know is stale; rendering
  // "at rest and nothing is needed" over a 401 retry loop is the same false
  // calm rule 3 exists for, one state over. Observed live on 0.5.31 (#880).
  if (scraped.state === STATE.AUTH_FAILED) {
    /* Rule 3b (#886) + #1930: the live-HEALTHY case was already suppressed at the TOP of this
       function (it applies with or without a report). Reaching here means liveAuth is NOT
       HEALTHY -- expired / unknown / unchecked / absent -- so the scraped sign-in rejection
       stands: a report cannot know about a dead token (the hook cannot fire once the request
       is refused), and an idle report never decays (rule 6), which would render a 401 retry
       loop "at rest" forever. Report freshness cannot rescue it either (#966): a fresh report
       is necessarily from BEFORE a current failure and vouches for nothing now. */
    return { ...scraped, reported: false, conflict: 'its screen shows its Claude sign-in is being rejected, which its reports cannot know about' + saidWords(reported, nowMs) };
  }
  /* Rule 3b, connection-lost half (#3410). Same reasoning as the dead-token
     half above, and DELIBERATELY NOT the rate-limit half below: a transient
     network error read off the screen stands over ANY report. This state is only
     reached once the WORKING checks (live spinner / retry chrome) have already
     failed in classify(), so the agent has NO live activity -- its last report is
     necessarily from BEFORE the connection died (the tool call that triggered the
     error, or the Stop hook's end-of-turn `report idle`), and an idle report never
     decays (rule 6), which would render a wedged agent "at rest and nothing is
     needed" forever -- the exact false calm #3410 exists to remove for the very
     population it targets (a Kosmos-managed agent runs the report hook, so it
     almost always HAS a recent report). Report freshness cannot rescue it (#966):
     a fresh `working` report predates the failure and vouches for nothing now.
     Unlike a rate limit, a wedged agent is not still working and reporting to
     localhost, so the "a fresh report wins" exception does not carry here. */
  if (scraped.state === STATE.CONNECTION_LOST) {
    return { ...scraped, reported: false, conflict: 'its screen shows it lost its connection to the API, which its reports cannot know about' + saidWords(reported, nowMs) };
  }
  /* Rule 3b, rate-limit half (#966). The rule above states its own
     justification -- "no hook fires once the request itself is refused" -- and
     that is TRUE OF A DEAD TOKEN AND NOT OF A USAGE LIMIT. A limit does not
     revoke the credential, and the reporting path is a shell hook posting to
     localhost rather than a model call, so a rate-limited agent CAN still
     report. Josh watched one do it: a promotional banner matched the markers,
     the card read "Paused", and the agent answered two messages and reported
     `done` while it said so.
     => So for this half there IS evidence that can contradict the screen, and
     standing over it unconditionally discarded the better witness. A FRESH
     report now wins and the screen becomes a WARNING; a stale or missing report
     changes nothing, because then the screen is the only thing that knows.
     The reconcile is re-entered with the rate-limit signal removed rather than
     the report rules being copied, so this branch cannot drift from them. */
  if (scraped.state === STATE.RATE_LIMITED) {
    /* #4004: Gemini's quota question on screen blocks its turn, so no report can say it is working through it. */
    if (scraped.quotaDialog === true) {
      return { ...scraped, reported: false, conflict: 'its screen shows it is waiting on a question about its usage limit' + saidWords(reported, nowMs) };
    }
    const atRl = Date.parse(reported.at || '');
    const freshRl = Number.isFinite(atRl) && (nowMs - atRl) <= REPORT_WORKING_DECAY_MS;
    /* #3723: except Codex's own limit message against an AUTOMATIC report. Codex's bridge reports
       idle at the end of every turn, and a turn that failed on the limit still ends, so that report
       is the machine noticing the turn ended, not evidence the account works. */
    /* #5805 review 5: a Windows agent's limit comes from its account's own rate_limit_event, not a screen; its hooks'
       automatic working (a message typed in) and idle (the refused turn ending) are the machine noticing turns, not
       evidence the account has room, so they cannot outrank it. Its own report still can. */
    const autoOverCodexLimit = ((scraped.limitFrom === 'codex' || scraped.limitFrom === 'gemini') && reported.by === 'auto')
      /* #5805: a Windows agent's limit is its account's own refusal. Only the AGENT's own report can outrank it (an
         automatic hook noticing a turn, or an operator clear, says nothing about the account; reviews 5 and 7), and only
         one newer than the latest refusal: a capped session cannot write a new one, so an older report is from before
         the cap (review 6). */
      || (scraped.streamLimit === true && (reported.by !== 'agent'
        || (typeof scraped.streamLimitSince === 'string' && Number.isFinite(atRl) && atRl <= Date.parse(scraped.streamLimitSince))));
    /* #5805: Claude Code's StopFailure hook reports the same failed turn as an automatic blocked "provider api
       (rate_limit)", the #3723 case in Claude's words: it says the turn hit the limit, so it cannot outrank the screen
       that says so, and the card keeps its dated limit line (the usage-limit hold reads it). */
    if (freshRl && !autoOverCodexLimit && !providerLimitReport(reported)) {
      const answer = reconcileReport(reported, { ...scraped, state: STATE.UNKNOWN, confidence: CONFIDENCE.NONE }, nowMs, liveAuth, disruptionRec, codexLiveAuth, activity, runner);
      return { ...answer, conflict: 'its screen shows a usage limit, but it is still reporting, so it may be working through it' };
    }
    /* kosmos#5036 review 1: and kosmos#8877's field, when the report beside the limit line is Claude Code's own
       StopFailure limit report. #8877 read that field only on the blocked card, because this screen used to read idle
       under the auto-continue row; it now reads rate_limited, and the usage mover's at-limit rescue must still see it. */
    return { ...scraped, reported: false, ...(providerLimitReport(reported) ? { limitReported: true } : {}), conflict: 'its screen shows it has hit a usage limit, which its reports cannot know about' + saidWords(reported, nowMs) };
  }
  // Rule 3: the red stands.
  if (scraped.state === STATE.NEEDS_YOU && reported.state !== 'needs_you') {
    /* #763: a question read off the screen beside a report that named a
       project (or inherited one) is about that project as far as anyone can
       tell: the same inference the hook's project-less needs_you gets, and
       marked as one. Null project when the reports named none. */
    // Only from a report young enough to still describe what the agent is doing
    // (the same decay rule 5 applies to a working report): a two-day-old naming
    // must not attribute today's question. Fewer false lights.
    const at3 = Date.parse(reported.at || '');
    const fresh3 = Number.isFinite(at3) && (nowMs - at3) <= REPORT_WORKING_DECAY_MS;
    const p = (fresh3 && typeof reported.project === 'string' && reported.project) ? reported.project : null;
    return { ...scraped, reported: false, conflict: 'its screen shows a question its reports do not mention', project: p, projectInferred: p !== null };
  }

  /* #2837: a WORKING state carries the project the report attributes it to, the
     same way #763 (above) does for needs_you, so the project overview can light
     only the project a working agent is working in rather than every project it
     belongs to. Freshness-gated exactly like #763 -- a stale naming (a report
     older than the working-decay window) must not attribute today's work, so a
     stale report yields a null project and the overview falls back to
     sole-membership. Null when the report named none.
     ONE derivation, not two (two derivations of one fact is this codebase's
     most-shipped defect): `screenLed` selects the ONLY difference, which is in
     `projectInferred`. When the WORKING state comes from the report itself, the
     report's own flag decides whether the naming was inherited. When it comes
     from the SCREEN beside an idle/started report (the scraped-WORKING fallback),
     the project is carried from a separate report, so attributing it to this
     state is always an inference -- matching rule 3's scraped-needs_you shape. */
  const workingProject = (screenLed) => {
    const atP = Date.parse(reported.at || '');
    const freshP = Number.isFinite(atP) && (nowMs - atP) <= REPORT_WORKING_DECAY_MS;
    const p = (freshP && typeof reported.project === 'string' && reported.project) ? reported.project : null;
    return { project: p, projectInferred: p !== null && (screenLed || reported.projectInferred === true) };
  };

  if (reported.state === 'working') {
    const at = Date.parse(reported.at || '');
    const stale = !Number.isFinite(at) || (nowMs - at) > REPORT_WORKING_DECAY_MS;
    /* 🛑 #7361: A FRESH AUTOMATIC "WORKING" FROM A TURN THAT HAS SINCE ENDED IS IDLE. The hook's `working --auto` at a
       turn's start normally meets the Stop hook's `idle --auto` at its end; when that idle never lands (a new Windows
       agent's first turn, 0.7.71 V2: the agent answered, the card said "working" for five minutes), the stream's own
       idle is the record that the turn ended. Only when the idle was recorded AFTER the report (`liveIdleSince`, the
       stream file's time, on this box's one clock): an automatic "working" written later is a new turn the capture has
       not seen yet (the 1.5 s memo), or a background agent's heartbeat after the turn's result (#1889), and stands. Only
       an automatic report (the agent's own words outrank the screen, rule 6), and only a liveToken idle read this tick
       (a held one is stripped in snapshot). With no time on the idle, the fresh report stands, as before. */
    const liveIdleAt = scraped && scraped.state === STATE.IDLE && scraped.liveToken === true && typeof scraped.liveIdleSince === 'string'
      ? Date.parse(scraped.liveIdleSince) : NaN;
    if (!stale && reported.by === 'auto' && Number.isFinite(liveIdleAt) && at < liveIdleAt) {
      const { liveToken: _liveToken, liveIdleSince: _liveIdleSince, ...screen } = scraped;
      return { ...screen, reported: false, conflict: null };
    }
    if (!stale) {
      /* 🛑 CARRY `backgroundWait` THROUGH. This branch builds a FRESH object rather
         than spreading `scraped`, so every scraped-only field is dropped -- and the
         one that matters is a fact about the SCREEN, which a self-report cannot
         contradict and does not replace. The report says "I am working"; the screen
         independently says "and the work is a background agent". Both are true.
         🛑 AND THIS IS THE STEADY STATE OF A REAL WAIT, NOT AN EDGE CASE, which is
         what made it worth a BLOCKER. `install/kosmos-report-hook.sh` fires
         `report working --auto` on PreToolUse throttled to one line per 60s, and a
         background agent's own tool calls re-heartbeat the parent. A 60s heartbeat
         against a 300s decay window means the report is FRESH for the whole wait,
         so this arm is where a live background wait actually lives.
         ⇒ Dropping the flag here sent `chat.waitingNote` the false sentence ("it
         will not read this until it finishes") on a pane whose REPL is at its
         prompt -- the exact sentence this branch's chat half exists to remove,
         reappearing in the one arm the feature is for. Measured across all five
         report arms; this was the only one that lost it. */
      return { state: STATE.WORKING, confidence: CONFIDENCE.STRUCTURED, because: said('it says it is working'), reported: true, conflict: null, backgroundWait: scraped.backgroundWait === true,
        waiting: reported.waiting || (scraped && scraped.waiting) || null,   // #4569 fix 4: Muse queue; #5187: Antigravity pane queue
        ...workingProject(false) };
    }
    // Rule 5: the comparison happens BEFORE the decay.
    if (scraped.state === STATE.WORKING) {
      /* 🛑 SUBSUMED BY #3529 (Josh, 2026-09-23): the reporter-broken accusation
         this exemption used to withhold has now been removed for EVERY decayed
         working scrape (see the collapsed return below), so the special-case
         branch is gone. The rationale is kept because it explains why the
         exemption ever existed and why dropping the accusation outright is safe
         rather than a regression -- accusing a background wait was always false.
         🛑 EXCEPT WHEN THE SCREEN SAYS IT IS WAITING ON A BACKGROUND AGENT, where
         a decayed report is CORRECT rather than suspicious (#1889). The report
         hook fires on PreToolUse; while the turn is over and only a background
         agent runs, no tools fire, so a healthy reporter cannot heartbeat and any
         wait past REPORT_WORKING_DECAY_MS decays by construction. Accusing it
         then is not an edge case, it is the normal case for a long wait, and it
         is the one field where reading this row made the board LESS truthful than
         not reading it. The state stays `working`; only the false sentence goes.
         🔑 AND THERE IS A SECOND, INDEPENDENT REASON, FOUND IN THE BUNDLE AFTER
         THIS RULE WAS WRITTEN. When the wait DRAINS, the replacing row's duration
         is measured from the start of the WAIT, not from the start of the turn:
           function F1n({... backgroundWaitStartTime:M})   ->  drained branch:
           durationMs: M!==null ? y-M : g,  backgroundWaitStartTime: null
         So the row reports the WHOLE wait (verified verbatim; single definition,
         no name collision). That is why a real capture shows `finished · 8m 49s`
         while ordinary turn durations do not approach five minutes: the durations
         on these rows are drawn from a clock that runs across the entire wait, so
         exceeding `REPORT_WORKING_DECAY_MS` is what these rows DO, not a symptom.
         ⇒ The exemption is not a convenience for a case that happens to decay. It
         is the only reading consistent with how the vendor measures the row. */
      /* 🛑 THE NEIGHBOURING RULE CAN VOID THIS WHOLE READER, AND THAT IS NOT
         FIXED HERE. Rule 6 below gives a FRESH report precedence over the scrape,
         and `install/kosmos-report-hook.sh` maps `Stop -> report idle --auto`.
         Stop fires at end of turn, which is EXACTLY when this wait row is drawn
         (the row replaces `Worked for …`). So an agent whose hook is installed
         reports `idle` at the same moment its screen starts saying it is waiting,
         and the board returns IDLE with this verdict discarded and no conflict
         surfaced.
         🛑 THIS PARAGRAPH USED TO CITE THREE MEASUREMENTS AND TWO WERE FALSE, so
         it is restated with the date it was taken and what changed underneath it.
         It read "fresh idle report -> idle; fresh working report -> working; no
         report -> working", and that was true when written. RE-MEASURED
         2026-09-06 on this tree, all five arms:
           no report                 -> working, flag kept, no conflict
           FRESH working report      -> working, flag kept, no conflict
           STALE working report      -> working, flag kept, no conflict
           FRESH idle report         -> working, flag kept, no conflict
           STALE idle report         -> working, flag kept, no conflict
         ⇒ **`-> idle` no longer happens on any arm.** Upstream #1995 landed while
         this branch was open and made a scraped WORKING outrank a reported idle,
         which closes the voiding this paragraph was written to describe. The two
         remaining differences are handled above: the fresh-working branch had to
         be taught to CARRY the flag, and #1995's conflict is exempted for this
         screen because the report and the screen are both true.
         ⭐ THE GENERAL POINT, WHICH IS WHY THE OLD TEXT IS QUOTED RATHER THAN
         DELETED: a comment citing a measurement is the kind most likely to go
         stale, because the citation is exactly what stops the next reader
         re-taking it. This one described a defect that upstream had already fixed,
         and it would have sent someone to build a workaround for it.
         📌 Arguably rule 6 is wrong here rather than this reader: the Stop hook
         asserts THE TURN ENDED, which is true and is not in conflict with "a
         background agent is still running" -- the board conflates the two. That
         is a fleet-wide precedence change affecting every agent, so it is NOT
         made unilaterally from this card. Raised rather than taken. */
      /* #2837: `workingProject(true)` here resolves to a NULL project by
         construction -- this branch is reached only when the working report is
         already `stale`, and the helper's freshness gate is that same staleness,
         so a stale naming never attributes (which is the correct behaviour: a
         stale report must not attribute today's work). Kept as `workingProject`
         rather than a bare literal so all working returns share one shape. */
      /* #3529 (Josh, 2026-09-23): this return once carried the "its reports
         stopped arriving while its screen still shows work, so the reporter may
         be broken" note. It is internal telemetry-staleness hedging that reads as
         broken/uncertain to a user, and Josh asked for it gone from the app on
         BOTH Mac and Windows. Removed at the SOURCE (conflict: null) rather than
         suppressed per-string in the render (the card and agent-page slots it
         would have filled are gone since #3729 anyway). The verdict is unchanged
         (still reported:false, working); only the display sentence is dropped.
         #3729 (Josh, 2026-09-25): the other stateConflict sentences went too ("it
         reported stopping, but it is still running", "its screen shows a question
         its reports do not mention", the sign-in variants). The engine still
         computes `conflict`, but the board payload always carries stateConflict:
         null, and the page has no slot for it.
         🔑 This collapses the #1889 background-wait branch documented above. That
         branch existed ONLY to withhold this one accusation on a wait a healthy
         reporter cannot heartbeat through; with the accusation gone for every
         decayed working scrape, the two returns were byte-identical, so they are
         now one. `backgroundWait` still rides out on `...scraped` for any
         downstream reader (e.g. chat.waitingNote). */
      return { ...scraped, reported: false, conflict: null, ...workingProject(true) };
    }
    /* 🛑 #5949: A WINDOWS AGENT THAT HAS FINISHED ITS TURN IS IDLE, NOT "CAN'T TELL". Every Codex, Grok, Gemini and
       Antigravity agent on Windows fell here five minutes after each turn: its last report was the automatic
       "working" from the turn's start, and its supervisor wrote idle to its state file when the turn ended, which the
       board read (scraped IDLE) and then ignored for "we could not check". That idle is the supervisor's own record
       that no turn is running (`liveToken`, set only by classify's win32 arm for a per-turn runner or, #7361, any
       stream-file idle), so it decides once the working report has gone stale. A Mac screen, or a Windows Claude
       agent's `agents --json` idle, that merely reads idle still falls through to the honest unknown below. */
    if (scraped.state === STATE.IDLE && scraped.liveToken === true) {
      const { liveToken: _liveToken, liveIdleSince: _liveIdleSince, ...screen } = scraped;
      return { ...screen, reported: false, conflict: null };
    }
    return {
      state: STATE.UNKNOWN, confidence: CONFIDENCE.NONE,
      because: 'it said it was working and has not said anything since; we could not check',
      reported: true, conflict: null,
    };
  }
  if (reported.state === 'needs_you') {
    /* #763: the question's project rides on the state, so a project tile can
       light for its own question only. Null when the agent named none. */
    /* #1629: a scraped needs_you can carry the question row as `evidence` (the
       trust dialog). A reported needs_you never decays (rule 6), so an agent
       whose last report was an earlier question and then met the dialog would
       otherwise render the OLD question with no evidence. The report keeps the
       state and its words; the screen's row rides along when it has one. */
    const project = { project: (typeof reported.project === 'string' && reported.project) ? reported.project : null, projectInferred: reported.projectInferred === true };
    if (scraped.state === STATE.NEEDS_YOU && scraped.evidence) {
      /* The screen carries a question row (the trust dialog and the consent
         dialogs set one; kosmos#11061) while the report is prose about a question. The inference, not
         a measurement: a report never mentions that dialog, because an agent
         cannot report from inside it, so the two are different questions.
         The screen's reason and row lead, since that is the question standing
         in front of the person and the one whose default answer exits. Rule 3
         shape: `reported: false`, so the page does not render the screen's
         sentence in quotes as words the agent said itself, and the report's
         words are the conflict rather than dropped. The project the report
         named still rides along (#763). */
      const asked = reported.because ? ' Its last report asked: ' + reported.because : '';
      return { state: STATE.NEEDS_YOU, confidence: CONFIDENCE.SCRAPED, because: scraped.because, reason: scraped.reason || null, evidence: scraped.evidence, reported: false, conflict: 'its screen shows a question its last report did not mention.' + asked, ...project };
    }
    /* #2808 class 2: carry the self-report's `by` through, so the board can tell a
       DELIBERATE agent question (by:'agent') from the technical permission/trust junk
       (by:'auto', class 1). Only the KNOWN 'agent' case is de-alarmed downstream; 'auto',
       'operator' and null (legacy, provenance unknown -- selfreport.js:389) stay red, which
       is the safe direction. Read-only passthrough: it changes no state decision here. */
    /* #7915: `held` (the agent holds this question until the person is back) rides along; the card's label reads it. */
    /* kosmos#11374: the agent's OWN question over a screen at its prompt: no turn is running and nothing is open there to
       type into, so a reminder it set can reach it (reminders.sweep). blockedAtPrompt's rule below, for a question.
       Never an automatic needs_you (a permission prompt), where typing would answer the prompt. */
    const askingAtPrompt = reported.by === 'agent' && atRest(scraped) ? { askingAtPrompt: true } : {};
    return { state: STATE.NEEDS_YOU, confidence: CONFIDENCE.STRUCTURED, because: said(ASKING_GENERIC), reported: true, conflict: null, by: reported.by || null, held: reported.held === true, ...project, ...askingAtPrompt };
  }
  if (reported.state === 'blocked') {
    /* #5948: on a non-Claude card, the automatic sign-in line reads auth_failed, so accountProblemOf and
       chat.signinHeldVerdict see it. A Claude card's line stays blocked. Pinned by engine/signedout-5948.test.js. */
    if (runner && runner !== 'claude' && providerAuthReport(reported)) {
      const said0 = typeof reported.because === 'string' && reported.because.trim() ? reported.because.trim() : null;
      return {
        state: STATE.AUTH_FAILED, confidence: CONFIDENCE.STRUCTURED, because: 'its sign-in is not working',
        ...(said0 ? { evidence: said0 } : {}), reported: true, conflict: null,
      };
    }
    const what = reported.on ? 'it is waiting on ' + reported.on + (reported.owner ? ', which ' + reported.owner + ' owns' : '')
      : 'it is waiting on something that is not you';
    /* #5805: for the StopFailure limit report only, what the screen reads under it: the report stands until the agent's
       next turn, so after the reset only the screen says the session is back (chat.limitReleased reads it). */
    /* kosmos#8877: and that this block IS Claude Code's own usage-limit report, as a field, so the usage mover can act on
       it without reading the sentence above. */
    const screen = providerLimitReport(reported) ? { screenState: scraped.state, limitReported: true } : {};
    /* kosmos#9817: the Muse front's report that Meta will not continue this agent's conversation, as a field, so the
       agent's page can offer "Start a new conversation" without reading the sentence. */
    const refusedConv = conversationRefusedReport(reported) ? { conversationRefused: true } : {};
    /* kosmos#8669 follow-up: the agent's OWN blocked report (`kosmos report blocked`, by 'agent') over a screen at its
       prompt: the agent is waiting on something and no turn is running, so a task wake it set can be told to it
       (taskwake.sweep). Not the hook's automatic reports (by 'auto': the usage limit, a sign-in), whose agent cannot
       answer, nor an old line with no recorded author (by null), which stays held as before. Its own field, not
       screenState: chat.limitReleased reads blocked plus screenState as a usage limit's release. The limit and
       refusal tests below repeat what by 'agent' already rules out (both reports are automatic): kept so the field
       stays off those cards if either report is ever sent another way. */
    const atPrompt = reported.by === 'agent' && !screen.limitReported && !refusedConv.conversationRefused
      && atRest(scraped) ? { blockedAtPrompt: true } : {};
    return { state: STATE.BLOCKED, confidence: CONFIDENCE.STRUCTURED, because: said(what), reported: true, conflict: null, ...screen, ...refusedConv, ...atPrompt };
  }
  /* #1995: a reported idle/started must not read "at rest and nothing is needed"
     when the screen shows a working spinner. classify reads WORKING from a spinner
     shape in the CURRENT captured frame (gerund + timer, or "esc to interrupt"),
     never from the idle footer. It is a single-frame heuristic with no cross-poll
     liveness check, so just after a turn ends a not-yet-redrawn frame can read
     WORKING for one sweep and self-heals on the next (the same trust of a single
     frame rules 3b/5 already make; see the note near the tmux-liveness sweep below).
     Every OTHER scraped non-idle state already outranks a reported idle -- stopped
     (rule 2), auth_failed/rate_limited (rule 3b), needs_you (rule 3); WORKING was
     the one gap. One honest asymmetry from those: stopped/auth/rate/needs_you all
     describe the AGENT itself, whereas a spinner can in principle belong to a
     background subprocess while the agent's own turn has ended and it is free for a
     new prompt -- so this is the one case where the idle report is arguably right
     about the agent. The call is still to lead with the screen, because the
     alternative is the #1965 error (a live-working screen rendered as "at rest and
     nothing is needed", which hides active work behind the calmest possible label),
     and here the report is not dropped: it rides along as a surfaced conflict, so the
     operator sees both and can act. Reversible if we later decide the free-agent
     reading matters more. Scoped to the fallback (idle/started) on purpose: a
     reported working keeps its own branch above, and a reported needs_you/blocked
     must still outrank a working screen, so this sits below those branches and
     cannot capture them. */
  if (scraped.state === STATE.WORKING) {
    /* 🛑 #1889 TAKES UP THE ASYMMETRY THE COMMENT ABOVE NAMES AND LEAVES OPEN.
       That paragraph says the one honest weakness of leading with the screen is
       that "a spinner can IN PRINCIPLE belong to a background subprocess while the
       agent's own turn has ended", and marks it reversible if the free-agent
       reading ever matters more. `backgroundWait` makes that case DETECTABLE
       rather than in-principle: the screen is saying, in its own words, that the
       work is a background agent and the parent's turn is over.
       ⇒ The STATE is unchanged, deliberately. #1995's call to lead with the screen
       stands, and this does not reopen #1965. What goes is the CONFLICT, because
       on this one screen there is nothing to be in conflict about: the report says
       the TURN ENDED and the screen says A BACKGROUND AGENT IS RUNNING, and both
       are true at once. Surfacing them as a disagreement tells an operator to go
       and resolve a contradiction that does not exist.
       📌 Identical reasoning to rule 5's exemption above, one branch over, and the
       same structural flag rather than a sentence match so the two cannot drift. */
    if (scraped.backgroundWait === true) {
      return { ...scraped, reported: false, conflict: null, ...workingProject(true) };
    }
    return { ...scraped, reported: false, conflict: 'its screen shows it is working while its last report said it was at rest', ...workingProject(true) };
  }
  // `idle`, and `started` with nothing after it: at rest either way.
  return { state: STATE.IDLE, confidence: CONFIDENCE.STRUCTURED, because: said('it is at rest and nothing is needed'), reported: true, conflict: null };
}

/**
 * A card for an agent that has NO PANE AT ALL.
 *
 * 🛑 WHAT THIS IS AND IS NOT. A tmux pane does two jobs at once: it says WHICH
 * agent this is, and it says the agent is STILL RUNNING. Every agent on a
 * machine without tmux has neither. The launch token replaces the first and
 * the liveness beat replaces the second, and this function is what turns that
 * pair into a row the board can hold. It invents no third source of truth: the
 * caller decides who qualifies, this only shapes the answer.
 *
 * 🔑 `target: null`, AND IT IS THE LOAD-BEARING FIELD ON THIS CARD. There is
 * no pane, so there is nowhere to type, and every consumer that types or reads
 * a screen already refuses a card with no target (`chat.deliver`,
 * `chat.screen`, `messages`). Measured: those guards are `if (!card.target)`,
 * so a paneless card takes the refusal path they already had rather than
 * needing a new branch anywhere.
 *
 * ⚠️ NULL, NEVER THE EMPTY STRING, and that is not fussiness. Two routes match
 * a reporting process to its card with `roster.find((c) => c.target ===
 * body.from_pane)` behind a `typeof body.from_pane === 'string'` gate, so a
 * card carrying `''` would be matched by a request sending `from_pane: ""`.
 * `null` cannot be reached that way.
 *
 * ⚠️ WHAT WE DO NOT KNOW IS NULL, NOT A DEFAULT. No transcript for a process
 * on another machine, so no context and no model; no launch record here, so
 * `neverRecorded` is false rather than a true that would render "made before
 * Kosmos kept records" about an agent this Mac never made. `runner` is null
 * because the token store does not record one -- the screen's fallback will
 * read that as Anthropic, which is a display default we inherit and not a
 * claim this card makes.
 *
 * 📌 THE NAME IS THE SAFEKEY'D ONE. `mint` files a token under
 * `store.safeKey(sessionName)`, so that is the only spelling this store knows.
 * For every name that survives safeKey unchanged the two are the same string.
 */
/* The reconcile default for a beat-known paneless agent (win32/remote): it holds a
   token so it MAY speak, but has said nothing yet on this board. */
const PANELESS_DEFAULT = { state: STATE.UNKNOWN, confidence: CONFIDENCE.NONE, because: 'it has no window on this computer to read, and it has not said anything yet' };
/* #1078: the reconcile default for a Kosmos-created agent that is not on the board
   (no pane, no live beat). STOPPED, not UNKNOWN: we KNOW it exists (a launchd job we
   wrote) and KNOW it is not running, which is exactly classify()'s own
   STOPPED/STRUCTURED reading ("Claude is not running for this one"), not the "we
   could not read it" of UNKNOWN.
   🛑 reconcileReport RULE 2 SHORT-CIRCUITS on a STOPPED/STRUCTURED default (the
   `scraped.state === STOPPED && confidence === STRUCTURED` branch below), ABOVE the
   working/needs_you/blocked report rules -- so a card built on this default is
   ALWAYS STOPPED: a stale self-report from a prior run is NOT surfaced (a clean
   "stopped" report only changes the copy to "it said it was stopping", still
   STOPPED). That is deliberate, not a gap: this source lists an agent with NO pane
   and NO live beat, so any report it still holds is from a dead session and stale,
   and STOPPED is the honest reading -- the same false-calm reasoning Rule 3 applies
   one state over. The copy therefore asserts only what is certainly true of every
   card here -- created, and not running -- and NOT "never started", because this
   source cannot distinguish a truly never-run agent from one that ran once and went
   cold (both are a job + worker dir with no pane and no beat). */
const NEVER_RUN_DEFAULT = { state: STATE.STOPPED, confidence: CONFIDENCE.STRUCTURED, because: 'it was created on this computer and is not running right now' };

function panelessCard(key, nowMs, defaultStatus, disruptionRec) {
  const identity = readIdentity(key);
  /* The agent's own account, reconciled against a scrape that could not
     happen. Passing a default rather than skipping `reconcileReport` is
     deliberate: the report rules -- a stale `working` decaying, `blocked` and
     `needs_you` never decaying -- are the same rules for an agent with no
     screen, and copying them here is how two readings of one report start to
     disagree. The default is the baseline this card kind reconciles a report
     against -- NOT necessarily "nothing said yet": PANELESS_DEFAULT (UNKNOWN,
     "nothing said yet") for a beat-known agent, NEVER_RUN_DEFAULT (STOPPED, a
     positive "created and not running") for a created agent with no pane/beat
     (#1078). */
  const reportNow = selfreport.read(key);   // kosmos#9011: read once, for the state and for waitCleared
  const status = reconcileReport(
    reportNow,
    defaultStatus || PANELESS_DEFAULT,
    nowMs, undefined, disruptionRec || null);
  /* #2146 for a PANELESS agent (the case this whole role exists for). No pane, so
     the ONLY active-while-waiting signal is the report heartbeat leg -- a beat
     newer than the standing needs_you/blocked report. This is why the report route
     beats liveness even on a refused auto-working: a Windows/Codex agent working
     under a sticky needs_you has nothing else to show it is alive AND active. */
  let activeWhileWaiting = false;
  let waitingSince = null;   // kosmos#5942: when this wait began (selfreport's askedAt, #5943), else null
  if (status.state === STATE.NEEDS_YOU || status.state === STATE.BLOCKED) {
    const waitReport = selfreport.read(key);
    const fresh = freshestActivity(key, { nowMs, paneWorking: false });
    activeWhileWaiting = activeWhileWaitingFrom(status.state, fresh, waitReport.found === true ? Date.parse(waitReport.at || '') : NaN);
    waitingSince = waitingSinceFrom(waitReport, status.state, nowMs);
  }
  return {
    name: identity.displayName,
    sessionName: key,
    session: null,
    nameDerived: identity.derived,
    role: identity.role,
    target: null,
    isAgentPane: false,
    isAgentSession: false,
    isFleetSession: false,
    /* The tie is the TOKEN, which is stronger evidence than a session name:
       we minted it, and `retire`/`revoke` take it back. A stranger cannot
       arrive on this list by naming a tmux session after one of ours. */
    isNamedOurs: true,
    /* #5333: a paneless card has no session to carry a run's instance, so nothing to compare. Carried so every card
       answers the question. */
    linkLost: false,
    /* ⭐ The one field that tells a consumer this card has no pane behind it.
       Only paneless cards carry it, so a pane card is untouched and every
       existing reader sees exactly what it saw before. Test `=== true`. */
    paneless: true,
    /* #570 7c-4: no pane and no supervisor pipe behind it, so nothing is reached
       through a channel. Carried so every card answers the question. */
    reachedByChannel: false,
    runner: null,
    lastWorked: null,   // #5959 slice 2: no pane, nothing observed; its page shows no health line
    oneStep: null,   // kosmos#8286: no pane, so no Claude Code transcript is tied to it here
    neverTurned: false,   // #7786: a paneless card has no runner whose hook vouches for its record (see neverTurnedOf)
    reportsMissing: false,   // kosmos#9422: nor a pane this board can see working (see reportsMissingOf)
    lostReports: null,   // kosmos#9539: no pane, no report hook (see lostReportsCard)
    deliveryStall: null,   // #7212 slice 2: carried only while a pane card reads idle or working
    restarted: null,   // kosmos#8979: no pane, no supervised process to have restarted
    waitCleared: waitClearedOf(reportNow, nowMs),   // kosmos#9011: what ended its own wait, recently
    task: null,
    state: status.state,
    stateConfidence: status.confidence,
    stateProject: (typeof status.project === 'string' && status.project) ? status.project : null,
    stateProjectInferred: status.projectInferred === true,
    stateEvidence: status.evidence || null,
    because: status.because,
    reason: status.reason || null,   // #9701: the same key a pane card carries (see the comment there)
    /* #2019: the field a pane card carries for a deliberate restart. A paneless
       agent has no STOPPED pane to misread, so it never reaches the RESTARTING
       branch; the one exception is a FAILED restart (#4006), passed in for a
       created agent with no pane, which reads needs_you and carries it here. Carried so both card kinds
       have one shape. Surfacing RESTARTING for a PANELESS agent mid-restart --
       keeping its card on the board through the disruption window instead of
       dropping it -- is a delineated follow-up, and it covers TWO cases, not
       one: (a) a Windows / non-tmux agent that never had a pane, and (b) the
       brief interval on a Mac between `kill-session` (which removes the whole
       pane) and launchd recreating the session -- during which even a normal
       tmux restart is momentarily fully paneless. The Mac gap is short (restart
       does bootout+bootstrap immediately rather than waiting on the ~30s
       KeepAlive throttle) and the more visible Claude-booting interval AFTER the
       pane is recreated IS covered by the pane path above; but the fully-paneless
       gap is real and not yet covered here (challenge iter 1). */
    disruption: status.disruption || null,
    /* #2146: additive coexistence flag; on a paneless card it can only be set by
       the heartbeat leg (there is no pane to read working off of). */
    activeWhileWaiting,
    waitingSince,   // kosmos#5942
    stateReported: status.reported === true,
    waiting: status.waiting || null,   // #4569 fix 4
    /* #2808 class 2: same field as the pane card carries, for shape parity, so a consumer reads
       one card shape. panelessCard reconciles through the SAME reconcileReport as the pane path,
       so a paneless agent that self-reports needs_you with by:'agent' DOES carry 'agent' here and
       IS calmed to "has a question" like the pane card -- the de-alarm is not pane-only. Null only
       when the report carried no `by` (legacy/unknown provenance, which stays alarmed and is by
       definition not a class-2 question). See the pane card below (the #188 stateReported field). */
    stateReportedBy: status.by || null,
    stateHeld: status.held === true,   // #7915: a question held until the person is back
    awaitingApproval: false,   // #6091: no screen, so no permission prompt to read; carried for one card shape
    askingQuestion: false,   // kosmos#11183: no screen, so no question form to read
    /* 📌 ALWAYS `false` HERE, AND SAYING SO IS THE POINT. `panelessCard` reconciles
       against `PANELESS_DEFAULT` / `NEVER_RUN_DEFAULT`, neither of which carries
       `backgroundWait`, and there is no pane to scrape, so nothing can ever set it.
       Deleting this line leaves every suite green, which is what a reviewer
       measured. It is kept for SHAPE PARITY with the pane card, so a consumer sees
       one card shape rather than two, and labelled because this module's own
       convention two functions away says an unreachable expression that LOOKS like
       a guard is worse than no expression: it tells the next reader this input is
       checked when nothing here checks it. Same sentence, same reason, applied to
       my own line after somebody pointed at it. */
    stateBackgroundWait: status.backgroundWait === true,
    /* #3729 (Josh, 2026-09-25 07:32): no agent-status diagnostic sentence reaches a person, ever.
       `status.conflict` is still computed (the engine's own record of two witnesses disagreeing)
       but the board is always sent null, so no surface on Mac or Windows, including an older page
       still open, has anything to show. */
    stateConflict: null,
    context: {
      tokens: null, percent: null, confidence: CONFIDENCE.NONE, notYet: false,
      because: 'it is not running on this computer, so there is no transcript here to measure',
    },
    model: null,
    modelName: null,
    geminiSeen: null,   // #5811: no pane, no session read
    neverRecorded: false,
    hasAvatar: Boolean(safeAvatar(key)),
    // #2698: the avatar version travels with hasAvatar so a changed picture
    // changes the org node's URL and defeats its identical-repaint skip.
    avatarVer: store.avatarVersion(key),
    ...(() => {
      const profile = store.readProfile(key);
      /* kosmos#5957 slice 2: as the pane row (one profile read), so a paneless card can say its rules are far behind. */
      return { profile, rulesBehind: require('./doctrine').rulesBehind(key, profile),
        team: profile ? require('./teamseed').teamOfKey(profile.fromTeam) : null };   // kosmos#11188
    })(),
  };
}

/**
 * Which token-known agents have no pane and are beating right now.
 *
 * 🛑 BOTH CONDITIONS, AND NEITHER ALONE IS ENOUGH. A held token says an agent
 * MAY speak; a fresh beat says something holding it IS RUNNING. A token on its
 * own would put a card on the board for an agent that exited hours ago, which
 * is precisely the failure the pane never had -- a dead pane disappears.
 * kosmos#8372: the beat itself can now come from one more place, a LOCAL run's
 * own `started` report on its token (server.js resolveAgentSender path 2b), so a
 * session that has not registered yet is not invisible; it ages out like any beat.
 *
 * 🔑 `alive()` RETURNS null FOR "NO RECORD", AND null IS NOT true. Every Mac
 * agent has no liveness record, so no Mac agent can arrive here even if this
 * ran with an empty pane list. That is what makes the whole change additive.
 *
 * ⚠️ A REVOKED AGENT DISAPPEARS, because `sendertoken.keys()` lists held
 * tokens only. The credential is the off switch on this path exactly as it is
 * on the reporting path, rather than this list needing its own idea of gone.
 */
function panelessKeys(paneKeys) {
  const out = [];
  for (const key of sendertoken.keys()) {
    if (paneKeys.has(key)) continue;
    if (liveness.alive(key) !== true) continue;
    out.push(key);
  }
  return out;
}

/* #1930: the per-account live-auth verdict for a scraped auth_failed agent. Probe ONLY a
   POSITIVELY-resolved job. An unresolvable job (readJobFn returns null or throws) returns
   undefined so the caller leaves auth_failed standing -- it must NOT fall back to the DEFAULT
   account, or a named agent on a NON-default account whose job is unreadable, with a genuinely
   expired token, would be judged by the (possibly healthy) default account and its real 401
   suppressed: false calm, the one direction this whole card forbids. A resolved job with no
   configDir IS the default account, so probing it (verdictFn(null)) is then correct. */
function liveAuthForAuthFailed(name, readJobFn, verdictFn) {
  let job;
  try { job = readJobFn(name); } catch { return undefined; }
  if (!job) return undefined;
  // A present-but-EMPTY configDir is a malformed job, not the default account; probing the
  // default for it is the same misattribution the null-job guard above refuses, so return
  // undefined (auth_failed stands). Unreachable via create.readJob today (it yields a non-empty
  // string or null); a defensive guard so a future malformed source cannot reintroduce it.
  if (job.configDir === '') return undefined;
  // #5977 review 2: a Qwen agent's home holds an endpoint, not a Claude sign-in; asking the Claude check about it could
  // only be wrong, and a HEALTHY answer would hide the endpoint's real refusal. auth_failed stands.
  if (job.configDir && require('./qwenaccounts').isQwenHome(job.configDir)) return undefined;
  // #7206: nor a vendor account (~/.kosmos-deepseek-<label>): a claude agent there holds the vendor's key, not a Claude
  // sign-in, so `claude auth status` on it could only be wrong, and a HEALTHY answer would hide the vendor's refusal.
  if (job.configDir && require('./anthropiccompat').isCompatHome(job.configDir)) return undefined;
  /* #7369 review 4: nor an API-key account (#2420: a key file and an apiKeyHelper in the folder). `claude auth status`
     reads it logged in whenever a key is THERE, revoked or not (measured), so a HEALTHY answer could only hide the key's
     real refusal. auth_failed stands: the card says Sign-in Issue, and nothing is held (nothing could release it). */
  try {
    // Review 5: the default account too (no configDir: CLAUDE_CONFIG_DIR, else ~/.claude), which may hold a key.
    const dir = job.configDir || process.env.CLAUDE_CONFIG_DIR || require('node:path').join(require('node:os').homedir(), '.claude');
    if (require('node:fs').existsSync(require('./claudeaccounts').keyFile(dir))) return undefined;
  } catch { return undefined; }
  // verdictFn is throw-safe by contract (authprobe.verdict), but wrap it too so the safety is
  // LOCAL: a future change that threw must leave auth_failed standing, never crash the tick.
  try { return verdictFn(job.configDir || null); } catch { return undefined; }
}

/* #7369: whether a scraped auth_failed on this agent is one authprobe can check, and so can clear (the HEALTHY drop in
   reconcileReport). The SAME guards as liveAuthForAuthFailed (it is asked, with a verdict that only says "asked"), so
   the two can never disagree: no job, a Qwen home or a vendor home is not checkable. chat.signinHeldVerdict holds a
   Claude agent only when this is true, because a hold nothing can release would keep its messages for a day. */
/* #7369 review 2: the Windows sign-in refusals (by the `since` win32streamstate stamped) the account check has read as
   stale. Bounded: refusals are rare, and the oldest are dropped past 200. In memory only, accepted: after a board
   restart a cleared record reads "Sign-in Issue" once, until the first check answers HEALTHY again (a check in flight
   holds nothing, so it is a label for a few seconds, never a hold). */
const WIN32_AUTH_CLEARED = new Set();
function noteWin32AuthCleared(since) {
  WIN32_AUTH_CLEARED.add(since);
  if (WIN32_AUTH_CLEARED.size > 200) WIN32_AUTH_CLEARED.delete(WIN32_AUTH_CLEARED.values().next().value);
}

/* #7369 review 1: whether this agent's own account check (the same guards as liveAuthForAuthFailed) POSITIVELY reads
   signed out right now: authprobe EXPIRED, fresh from its cache. chat.signinHeldVerdict holds a Claude agent only on this,
   never on the card's label alone: a stale HEALTHY being re-checked reads UNCHECKED for a few seconds every 30 s, and an
   agent printing live 401s keeps its auth_failed label over a HEALTHY account, and neither may hold a healthy agent's
   messages. Asking also keeps the check fresh (authprobe kicks a re-check when its entry is old). */
function claudeSignedOutConfirmed(name, readJobFn, verdictFn) {
  const ap = require('./authprobe');
  try {
    return liveAuthForAuthFailed(name, readJobFn || ((n) => require('./create').readJob(n)), verdictFn || ap.verdict) === ap.EXPIRED;
  } catch { return false; }
}

/* #2093: the per-account live-auth verdict for a running codex agent whose screen said nothing
   usable (UNKNOWN). Resolve the agent's OWN codex home from its job and probe that account only.
   Mirrors liveAuthForAuthFailed's discipline exactly: an unresolvable job returns undefined so
   the caller leaves UNKNOWN standing (never a produce off a guess), and a job whose runner is not
   codex returns undefined -- an OpenAI check must never judge a Claude agent (the same
   cross-provider misattribution the #1921 badge comment guards against, one layer up). A codex
   job with no configDir IS the default codex home; the probe resolves null to defaultDir(). */
function codexLiveAuthFor(name, readJobFn, verdictFn) {
  let job;
  try { job = readJobFn(name); } catch { return undefined; }
  if (!job) return undefined;
  if (job.runner !== 'codex') return undefined;
  if (job.configDir === '') return undefined; // malformed job, same guard as liveAuthForAuthFailed
  // #5977: a Qwen agent (an endpoint home) has no OpenAI sign-in to judge; UNKNOWN stands rather than a false sign-out.
  if (job.configDir && require('./qwenaccounts').isQwenHome(job.configDir)) return undefined;
  try { return verdictFn(job.configDir || null); } catch { return undefined; }
}

/* #3532: per-account login-expiry advisories, computed from each agent's LIVE process CCD.
 * Cached with a short TTL -- the refresh-token expiry is stable for weeks, so a few-minute-stale
 * read is safe and keeps snapshot() off tmux/ps/security on every tick. Fail soft throughout: an
 * unresolvable pane is skipped, and any error keeps the last good value, never breaking snapshot. */
const LOGIN_ADV_TTL_MS = 5 * 60 * 1000;
const loginAdvCache = { at: 0, value: [] }; // mutated in place by loginexpiry.cachedAdvisories
/* kosmos#10251: the login notices the last snapshot read, for the board's sign-in phone notice (engine/signinnotice.js),
   or null when none was read within two TTLs (an empty list from an old read must not stand for "no sign-in ends soon"
   either: null makes the sweep do nothing), or when a sign-in has happened since it was read (the cache's own
   staleness rule, loginexpiry.cachedAdvisories). The list is a copy; its notices are the cache's own. */
function loginAdvisoriesKept(nowMs = Date.now()) {
  if (!loginAdvCache.at || nowMs - loginAdvCache.at < 0 || nowMs - loginAdvCache.at >= 2 * LOGIN_ADV_TTL_MS) return null;
  if (loginAdvCache.gen !== require('./loginexpiry').loginGeneration()) return null;
  return Array.isArray(loginAdvCache.value) ? loginAdvCache.value.slice() : null;
}

/* #9038: whether the refusal this agent is stopped on is from before its account's last sign-in (oldsigninline), and the
   account's last settled check said HEALTHY. `dir` is the account the check probes (null: the default). The tick waits on
   no process: the date and the pane's process are asked for here and answered on a later tick. */
function signInLineOld(pane, dir, now, liveAuth) {
  const after = require('./claudeloginlive').signedInAfter({ isDefault: dir === null, dir }, now);
  const proc = paneLogin(pane, now);
  if (liveAuth !== require('./authprobe').UNCHECKED) return false;   // the two reads above are kept warm; nothing else to decide
  if (after === null || !proc || !require('./authprobe').lastSettledHealthy(dir, now)) return false;
  const le = require('./loginexpiry');
  if (le.serviceNameFor(proc.ccd) !== le.serviceNameFor(dir)) return false;   // #2129, #6095: it reads another login
  const at = require('./oldsigninline').refusedAt(proc);
  return at !== null && at < after;
}
/* kosmos#11433: the same moment (a re-check of a HEALTHY account under way) for an agent that has answered since: the last
   thing its Stop hook said is that a turn ended, and a refused turn ends in StopFailure instead (measured, 2.1.351). So the
   refusal still on its screen is from before that answer. A turn now under way says nothing, and the line stands. Nor does
   a Stop count unless its transcript still ends in an answer: the report of a later refusal may have been lost. Which login
   the process reads does not matter here: it has answered with it. */
function answeredSinceRefusal(pane, dir, now, liveAuth) {
  if (liveAuth !== require('./authprobe').UNCHECKED || String(pane.runner || 'claude') !== 'claude') return false;
  if (!require('./authprobe').lastSettledHealthy(dir, now)) return false;
  const last = selfreport.read(pane.name);
  if (!(last.found === true && last.state === 'idle' && last.by === 'auto' && last.because === selfreport.TURN_END_TEXT)) return false;
  const proc = paneLogin(pane, now);
  return !!proc && require('./oldsigninline').answeredLast(proc);
}
/* The Claude process in this pane and the login it uses, { pid, ccd }, or null until known. Asked once per run of the agent
   (the instance the supervisor stamps on its session; none: never), one ask at a time, and again after PANE_LOGIN_RETRY_MS
   when it could not be told. */
const PANE_LOGIN_RETRY_MS = 60 * 1000;
const paneLogins = new Map();   // agent -> { run, target, at, asking, got }
let paneLoginReader = null;
function setPaneLoginReaderForTests(fn) { paneLoginReader = typeof fn === 'function' ? fn : null; paneLogins.clear(); }
function paneLogin(pane, now) {
  const run = pane.tokenInstance;
  if (!run) return null;
  let e = paneLogins.get(pane.name);
  if (!e || e.run !== run || e.target !== pane.target) { e = { run, target: pane.target, at: -Infinity, asking: false, got: null }; paneLogins.set(pane.name, e); }
  if (!e.got && !e.asking && now - e.at >= PANE_LOGIN_RETRY_MS) {
    e.asking = true; e.at = now;
    Promise.resolve().then(() => (paneLoginReader || readPaneLogin)(pane.target)).then((got) => { e.got = got || null; }, () => {}).then(() => { e.asking = false; });
  }
  return e.got;
}
async function readPaneLogin(target) {
  if (paneSource || process.platform === 'win32') return null;   // an injected roster has no real pane behind it
  const d = await shDetailAsync(tmuxBin(), ['display-message', '-p', '-t', exactPane(target), '#{pane_pid}']);
  const pid = d.ran && d.status === 0 ? String(d.out).trim() : '';
  if (!/^\d+$/.test(pid)) return null;
  const args = await shDetailAsync('ps', ['ww', '-o', 'command=', '-p', pid]);
  const all = await shDetailAsync('ps', ['eww', '-o', 'command=', '-p', pid]);
  const login = args.ran && args.status === 0 && all.ran && all.status === 0 ? require('./oldsigninline').loginOfPs(args.out, all.out) : null;
  return login ? { pid, ccd: login.ccd } : null;
}

/* kosmos#8048: the account a pane's Claude is on, for an agent Kosmos did not start (engine/outsideagents.js), whose launcher
   may leave a shell as the pane's own process: the Claude process is looked for under it (runningas.agentUnder), never
   assumed to be the pane's. { pid, ccd } (ccd undefined: none set), { none: true } when it was read and is not on a login
   (another credential outranks it, or it is not Claude), or null when it could not be looked at. */
async function paneAccountRead(target) {
  if (paneSource || process.platform === 'win32') return { none: true };   // no real pane behind it
  const ok = (d) => d.ran && d.status === 0;
  const d = await shDetailAsync(tmuxBin(), ['display-message', '-p', '-t', exactPane(target), '#{pane_pid}']);
  const panePid = ok(d) ? String(d.out).trim() : '';
  if (!/^\d+$/.test(panePid)) return null;
  const table = await shDetailAsync('ps', ['-eo', 'pid=,ppid=,command=']);   // runningas.js's own read
  if (!ok(table)) return null;
  const procs = new Map();
  for (const line of String(table.out).split('\n')) {
    const m = line.match(/^\s*(\d+)\s+(\d+)\s+(.*)$/);
    if (m) procs.set(Number(m[1]), { ppid: Number(m[2]), command: m[3] });
  }
  if (!procs.has(Number(panePid))) return null;   // gone between the two looks
  const found = require('./runningas').agentUnder(Number(panePid), procs);
  if (!found) return null;   // Claude is not up yet, or is between two runs
  if (found.runner !== 'claude') return { none: true };
  const pid = String(found.pid);
  const args = await shDetailAsync('ps', ['ww', '-o', 'command=', '-p', pid]);
  const all = await shDetailAsync('ps', ['eww', '-o', 'command=', '-p', pid]);
  if (!ok(args) || !ok(all)) return null;
  const { loginOfPs, OTHER_CREDENTIAL } = require('./oldsigninline');
  const login = loginOfPs(args.out, all.out);
  if (login) return { pid, ccd: login.ccd };
  /* Review 3: "none" only when its environment was read whole and another credential outranks the login. Anything else
     loginOfPs refused (two CLAUDE_CONFIG_DIR, an empty one, the process changing between the two reads, no environment
     shown) is a look that settled nothing: null, which the caller counts toward its three failed looks. */
  const a = String(args.out).trim(), e = String(all.out).trim();
  const env = a && e.startsWith(a) ? e.slice(a.length) : '';
  return /\sPATH=\S/.test(env) && OTHER_CREDENTIAL.test(env) ? { none: true } : null;
}

/* Resolve the CCD an agent's claude process actually reads. pane_pid IS the claude process (tmux
 * runs it as the pane leader -- measured), so `ps eww <pane_pid>` carries its env. Returns { ccd, pid, cmd }: ccd is
 * the CCD string, null (env read, genuinely unset), or undefined (could not resolve -> caller SKIPS it, never guesses
 * the bare account). See loginexpiry.ccdFromPsEnv for why the job's configDir cannot be used here (it is null for the
 * default account even when CCD is set: the #2129 class). kosmos#7194: pid says which process was read, for the
 * board log; the program's name is read from that pid only when a line is written (paneProgOf). */
function paneCcdRead(target) {
  const d = shDetail(tmuxBin(), ['display-message', '-p', '-t', exactPane(target), '#{pane_pid}']);
  if (!d.ran || d.status !== 0) return { ccd: undefined, pid: null };
  const pid = String(d.out).trim();
  if (!/^\d+$/.test(pid)) return { ccd: undefined, pid: null };
  let env;
  try {
    env = execFileSync('ps', ['eww', pid], { encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] });
  } catch { return { ccd: undefined, pid }; }
  return paneReadOfPs(env, pid);
}

/* The pane leader's `ps eww` text as both pane readers hand it on: its CLAUDE_CONFIG_DIR (null when absent), its pid,
   and (kosmos#11388) whether the text speaks for the agent's environment at all. That needs two things: a HOME= entry,
   which the supervisor always passes (rootFromPsEnv's rule; a shell started by login(1) shows no environment), and a
   leader that is not a shell. A shell's environment is the shell's, and a shell that then ran
   `CLAUDE_CONFIG_DIR=x claude` shows none of x, so "absent" there is not "unset". Known limit: a leader that is
   neither a shell nor claude (a wrapper such as `env` or a script runner) passes, though its child may hold another
   value; Kosmos starts claude itself as the pane's leader, so no such pane exists today. */
const PANE_SHELLS = new Set(['sh', 'bash', 'zsh', 'fish', 'dash', 'ksh', 'tcsh', 'csh']);
function paneReadOfPs(text, pid) {
  return { ccd: require('./loginexpiry').ccdFromPsEnv(text), pid, envSeen: envSeenInPs(text) };
}
function envSeenInPs(text) {
  const t = String(text || '');
  if (!/(^|\s)HOME=\S/.test(t)) return false;
  // `ps eww <pid>`: a header, then PID TT STAT TIME COMMAND...; the command is the fifth field (a command path holding a
  // space is cut there, so a shell installed under such a path reads as not a shell: none is, on either platform).
  const row = t.split('\n').map((l) => l.trim()).filter(Boolean).find((l) => /^\d+\s/.test(l));
  const cmd = row ? row.split(/\s+/)[4] : '';
  if (!cmd) return false;
  return !PANE_SHELLS.has(path.basename(cmd).replace(/^-/, ''));
}

/* kosmos#9486 slice 3: the same read without holding the board, for GET /api/status's snapshot (12-01: a login-expiry
   display-message held it 1.3 s inside that snapshot). Same answers as paneCcdRead. */
async function paneCcdReadAsync(target) {
  const d = await shDetailAsync(tmuxBin(), ['display-message', '-p', '-t', exactPane(target), '#{pane_pid}']);
  if (!d.ran || d.status !== 0) return { ccd: undefined, pid: null };
  const pid = String(d.out).trim();
  if (!/^\d+$/.test(pid)) return { ccd: undefined, pid: null };
  const env = await shDetailAsync('ps', ['eww', pid]);
  if (!env.ran || env.status !== 0) return { ccd: undefined, pid };
  return paneReadOfPs(env.out, pid);
}
/* Each pane's last read, kept warm off the thread (the pattern of paneLogin above): a gathered snapshot answers from it and
   never waits. Until a read has landed, the pane reads as "could not resolve" (undefined), which the advisory already
   skips; a landed read that changed what was known clears the advisory's cache, so the next poll shows it. Read again
   after LOGIN_ADV_TTL_MS, or after PANE_LOGIN_RETRY_MS when the last read settled nothing. */
const paneCcdWarm = new Map();   // target -> { at, asking, have, got, gen, seen, whole, wholeAt }
/* Splinter's review: a sign-in that completes bumps loginexpiry's generation, which already clears the advisory's own
   cache; a pane read under an older generation is read again on the next poll too (served as it was until the new read
   lands), so a sign-in never waits on this cache's TTL. Entries no poll has asked about for two TTLs are dropped (review
   2: dead panes). */
function paneCcdReadWarm(target, now = Date.now()) {
  const gen = require('./loginexpiry').loginGeneration();
  for (const [t, old] of paneCcdWarm) if (!old.asking && now - old.seen > 2 * LOGIN_ADV_TTL_MS) paneCcdWarm.delete(t);
  let e = paneCcdWarm.get(target);
  if (!e) { e = { at: -Infinity, asking: false, have: false, got: null, gen, seen: now }; paneCcdWarm.set(target, e); }
  e.seen = now;
  const fresh = e.have && e.got && e.got.ccd !== undefined ? LOGIN_ADV_TTL_MS : PANE_LOGIN_RETRY_MS;
  if (!e.asking && (now - e.at >= fresh || e.gen !== gen)) {
    e.asking = true; e.at = now; e.gen = gen;
    const began = now;
    Promise.resolve().then(() => paneCcdReadAsync(target)).then((got) => {
      const next = got || { ccd: undefined, pid: null };
      const changed = !e.have || !e.got || e.got.ccd !== next.ccd;
      e.got = next; e.have = true;
      // kosmos#11388: the last whole reading and when it was taken, kept through a read that failed, so the account
      // notice does not blink off for one bad ps; its process must still be alive for it to count.
      if (next.ccd !== undefined && /^\d+$/.test(String(next.pid || ''))) { e.whole = next; e.wholeAt = began; }
      if (changed) loginAdvCache.at = 0;
    }, () => {}).then(() => { e.asking = false; });
  }
  return e.have ? e.got : { ccd: undefined, pid: null };
}

/* kosmos#9977 slice 3: a reading the held snapshot path made (paneCcdRead, the same answers as the warm read) is kept
   in the warm map too, so the agent list's update notice has a pid on a board nobody has open in a browser, where only
   that path runs. Only a whole reading (its pid AND its Claude folder) is kept, so a held read that failed never replaces a warm one the
   login notice is using; and never while a warm read is in flight (replacing that entry would let its answer reset
   the login notice's cache and start a second read of the same pane). Pruned the way paneCcdReadWarm prunes. */
function notePaneRead(target, got, now) {
  for (const [t, old] of paneCcdWarm) if (!old.asking && now - old.seen > 2 * LOGIN_ADV_TTL_MS) paneCcdWarm.delete(t);
  const e = paneCcdWarm.get(target);
  if (e) e.seen = now;   // the pane is still there, whatever this read found: its kept reading is not pruned as gone
  if (!got || !/^\d+$/.test(String(got.pid || '')) || got.ccd === undefined) return got;   // only a whole reading
  if (e && e.asking) return got;
  paneCcdWarm.set(target, { at: now, asking: false, have: true, got, gen: require('./loginexpiry').loginGeneration(), seen: now, whole: got, wholeAt: now });
  return got;
}

/* kosmos#7194 review 3: the program a pid runs, by a second `ps` of that pid, for the board log only (null when it
   cannot be read). Never its arguments or environment. A pid that exits and is reused between the two reads names the
   new program; accepted for a log line, which also records the pid. */
function paneProgOf(pid) {
  if (!/^\d+$/.test(String(pid || ''))) return null;
  try {
    return cmdFromPsComm(execFileSync('ps', ['-o', 'comm=', '-p', String(pid)], { encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] }));
  } catch { return null; }
}

/* kosmos#7194 review 2: the program's base name, from `ps -o comm=` (the executable's path, alone on its line, so a
   space in it is kept). null when there is none. */
function cmdFromPsComm(text) {
  const first = String(text == null ? '' : text).split('\n')[0].trim();
  return (first ? path.basename(first).replace(/[^\w.@+-]/g, '').slice(0, 64) : '') || null;
}

/* kosmos#7194: Josh's board once named eight agents on a login they had left the evening before, and nothing recorded
   what it had read, so the cause could not be found. When the notices change (raised, changed, or cleared), the board
   log gets one line per named agent: the folder read, from which process (pid and program), in which pane. Only on a
   change; a notice's days left are part of it, so a standing notice writes its lines once a day as it counts down
   (the stable case). Each agent's pid is in the change key too, so a pane whose agent keeps restarting writes at each
   recompute (every 5 minutes); kept, since a restart is what a later reader needs on record. `state` holds the last
   notices logged, set after its lines are written. The lines hold the login's email and folder paths; a diagnostics
   export masks the email and the home folder (engine/diagredact). */
const LOGIN_ADV_LOGGED = { sig: '' };
function logLoginAdvReads(out, reads, log, state = LOGIN_ADV_LOGGED, progOf = paneProgOf) {
  const list = Array.isArray(out) ? out : [];
  /* A key, not a path list: joined with control characters, which no service name, day count or agent name holds.
     Review 3: each named agent's folder and pid are in it, so a notice that reads the same while what was read
     changed (an agent moved logins, or restarted) still writes. */
  const readKey = (name) => { const r = reads.get(name) || {}; return name + '=' + String(r.ccd) + '@' + String(r.pid || ''); };
  const sig = list.map((a) => [a.service || '', a.email || '', a.expired ? 'x' : a.daysLeft, (a.agents || []).slice().sort().map(readKey).join('\u0000')].join('\u0001')).sort().join('\u0002');
  if (sig === state.sig) return 0;
  const had = state.sig !== '';
  const say = typeof log === 'function' ? log : (line) => { try { console.error(line); } catch { /* no console */ } };
  if (!list.length) { if (had) say('[loginadv] #7194: no login notice now'); state.sig = sig; return 0; }
  let n = 0;
  for (const a of list) {
    const when = a.expired ? 'expired' : a.daysLeft <= 0 ? 'expires today' : 'expires in ' + a.daysLeft + (a.daysLeft === 1 ? ' day' : ' days');
    for (const name of a.agents || []) {
      const r = reads.get(name) || {};
      const dir = r.ccd == null ? 'no CLAUDE_CONFIG_DIR (the default login)' : 'CLAUDE_CONFIG_DIR=' + r.ccd;
      const cmd = r.cmd !== undefined ? r.cmd : (r.pid ? progOf(r.pid) : null);
      const email = typeof a.email === 'string' ? a.email : '';
      /* Review 3 and 4: the email, folder, service and pane come from files and the process table; a control character
         in any of them must not split or forge a log line, so the whole assembled line is cleaned, in one place. */
      say(('[loginadv] #7194: ' + name + ' read ' + dir + (cmd === 'launch job' ? ' from its launch job' : ' from ps eww of pid ' + (r.pid || 'unknown') + (cmd ? ' (' + cmd + ')' : '')) + ' (pane '
        + (r.target || 'unknown') + '), in the notice for ' + (email || 'an unread email') + ' (' + (a.service || '') + '), ' + when)
        .replace(/[\u0000-\u001f\u007f]/g, ''));
      n += 1;
    }
  }
  state.sig = sig;
  return n;
}

/* opts is a TEST SEAM (production passes none): opts.readCcd replaces the impure
 * tmux+ps pane->CCD resolver, opts.readCred is threaded to the keychain read, and opts.cache
 * replaces the module TTL cache so a test starts cold. The pane-filter (isNamedOurs) + wiring
 * are exercised for real with either. */
/* kosmos#9097: on Windows there is no tmux pane or `ps eww` to read an agent's live CLAUDE_CONFIG_DIR, so paneCcdRead
 * answers undefined for every agent and the login warning stayed empty. There, the folder is the agent's launch job's
 * configDir (null for a default-account agent). On macOS the job cannot be trusted for this (the #2129 class: the
 * Keychain entry's NAME depends on whether the variable is set at all), but off macOS the credential is a FILE in the
 * folder Claude Code uses, which the unset and the explicit default both resolve to. Returns { ccd, pid }: the folder,
 * null for the default account, or undefined (skipped, never guessed) when there is no readable Claude job. cmd is
 * 'launch job', which the [loginadv] board log line names as the source. */
function win32JobCcd(name, readJob) {
  let job = null;
  try { job = (readJob || require('./create').readJob)(name); } catch { job = null; }
  if (!job || (job.runner && job.runner !== 'claude')) return { ccd: undefined, pid: null, cmd: 'launch job' };
  // cmd names the source for the [loginadv] board log line (review 4: no ps ran here).
  return { ccd: typeof job.configDir === 'string' && job.configDir ? job.configDir : null, pid: null, cmd: 'launch job' };
}

/* kosmos#9977 slice 3: agents whose Claude Code was updated on disk and still run the old version until they restart
   (engine/clientupdate.js, macOS only). A pane's leader is its Claude process, and the login notice's read already has
   its pid, on either snapshot path (paneCcdReadWarm, or paneCcdRead through notePaneRead), so this asks tmux nothing of
   its own. Each reading is tied to the pid it was
   read from: when the pane's pid changes (a restart, which is how an update is taken) or cannot be read, the line goes
   at once and a fresh read starts, and a read that lands for a pid no longer the pane's is dropped. The warm pid can
   be one login TTL (5 min) plus a snapshot old (that read runs at most once a TTL, on whichever snapshot comes first), so a pid that no longer exists (signal 0, which sends nothing) counts as
   unread too, which clears the line the moment the restarted agent's old process is gone. An agent just started or
   restarted says nothing until the login notice next reads its pane, up to one login TTL (5 min), and then until this
   read lands: silence, never a false line. Also silent, by design: an agent started through a versioned path itself,
   and one whose running binary the installer already deleted (lsof names no version). At most
   CLIENT_UPDATE_MAX_READS run at once, so a large board's reads are spread over snapshots instead of all starting
   together; a read that could not run (ps or lsof failed) is asked again after CLIENT_UPDATE_RETRY_MS, doubling up to the TTL. A pid given to another process
   is caught by its start time before any line is shown (below). The installed version is read again (the launcher's link) each time a line is shown.
   Read off the thread and kept warm the same way: a snapshot never waits on ps or lsof. Read again after
   CLIENT_UPDATE_TTL_MS. Only our own Claude agents, the same filter as the login notice. */
const CLIENT_UPDATE_TTL_MS = 10 * 60 * 1000;
const CLIENT_UPDATE_RETRY_MS = 60 * 1000;
const CLIENT_UPDATE_MAX_READS = 4;
let clientUpdateReads = new Set();    // reads actually running (an entry can have an old pid's read still out beside a new one)
const clientUpdateWarm = new Map();   // target -> { at, asking, got, pid, seen }
let clientUpdateSeams = null;         // tests: { platform, pidOf(target) -> pid | null, alive(pid) -> bool, read(pid) -> Promise<update | null> }; any left out is the real one
function warmPaneLeaderPid(target) {
  const w = paneCcdWarm.get(target);
  return w && w.got && /^\d+$/.test(String(w.got.pid || '')) ? String(w.got.pid) : null;
}
/* A reading carries its process's start time, read before and after the version reads: a pid given to another process
   between them gives two different times, and so no reading (undefined: asked again). */
async function readWithStart(pid, deps = {}) {
  const cu = require('./clientupdate');
  const startOf = deps.startOf || (async (p) => { const d = await shDetailAsync('/bin/ps', ['-o', 'pid=,lstart=', '-p', String(p)]); return d && d.ran && d.status === 0 ? cu.parseStarts(d.out).get(String(p)) : undefined; });
  const readProcess = deps.readProcess || ((p) => cu.readProcess(p, (c, a) => shDetailAsync(c, a)));
  const before = await startOf(pid);
  if (!before) return undefined;
  const got = await readProcess(pid);
  if (!got) return got;
  return before === await startOf(pid) ? { ...got, start: before } : undefined;
}
/* The start time of each pid now: Map, or null when ps could not run. One ps for all of them, run only while some agent
   has a line, and kept for CLIENT_UPDATE_STARTS_MS so a board polled many times a second does not run it each time (a
   pid would have to die and be given to another process inside that window, and pass the signal-0 check, to slip by).
   A pid ps does not list (gone) is simply absent. */
const CLIENT_UPDATE_STARTS_MS = 2000;
let clientUpdateStarts = { key: '', at: -Infinity, map: null };
function startsOfPids(pids, nowMs = Date.now(), run = shDetail) {
  const key = [...pids].sort().join(',');
  if (clientUpdateStarts.key === key && clientUpdateStarts.map && nowMs - clientUpdateStarts.at < CLIENT_UPDATE_STARTS_MS) return clientUpdateStarts.map;
  const d = run('/bin/ps', ['-o', 'pid=,lstart=', '-p', pids.join(',')], 2000);
  const map = d && d.ran ? require('./clientupdate').parseStarts(d.out) : null;
  clientUpdateStarts = { key, at: nowMs, map };
  return map;
}

function computeClientUpdates(panes, nowMs, opts = {}) {
  const seams = clientUpdateSeams;
  if (!seams && paneSource) return [];
  if ((opts.platform || (seams && seams.platform) || process.platform) !== 'darwin') return [];   // the reader is macOS only
  const pidOf = seams && seams.pidOf ? seams.pidOf : warmPaneLeaderPid;
  const alive = seams && seams.alive ? seams.alive : (pid) => { try { process.kill(Number(pid), 0); return true; } catch (e) { return Boolean(e && e.code === 'EPERM'); } };
  const cu = require('./clientupdate');
  const read = seams && seams.read ? seams.read : (pid) => readWithStart(pid);
  const startsNow = seams && seams.startsNow ? seams.startsNow : (pids) => startsOfPids(pids, nowMs);
  const nonClaude = require('./create').isNonClaudeRunner;
  const ours = (Array.isArray(panes) ? panes : []).filter((p) => isNamedOurs(p) && !nonClaude(p.runner)
    && !isAntigravityCommand(p.command) && !isCodexCommand(p.command) && !isGrokCommand(p.command) && p.target);
  for (const [t, old] of clientUpdateWarm) if (!old.asking && nowMs - old.seen > 2 * CLIENT_UPDATE_TTL_MS) clientUpdateWarm.delete(t);
  const readings = [];
  for (const p of ours) {
    const raw = pidOf(p.target);
    const pid = /^[1-9]\d*$/.test(String(raw || '')) && alive(String(raw)) ? String(raw) : null;   // 0 would signal a group
    let e = clientUpdateWarm.get(p.target);
    if (!e) { e = { at: -Infinity, asking: false, got: null, pid, seen: nowMs }; clientUpdateWarm.set(p.target, e); }
    e.seen = nowMs;
    if (e.pid !== pid) { e.pid = pid; e.got = null; e.at = -Infinity; e.misses = 0; }   // restarted, or unread: nothing is known now
    // A read still out for an OLD pid does not hold up the new pid's (its answer is dropped anyway).
    if (pid && e.asking !== pid && nowMs - e.at >= CLIENT_UPDATE_TTL_MS && clientUpdateReads.size < CLIENT_UPDATE_MAX_READS) {
      const token = {}; clientUpdateReads.add(token);
      e.asking = pid; e.at = nowMs;
      const forPid = pid, started = nowMs;
      // Asked again after a minute, then 2, 4, 8, up to the TTL: a process that can never be read stops taking slots.
      const unread = () => { if (e.pid === forPid) { e.got = null; e.misses = (e.misses || 0) + 1; e.at = started - CLIENT_UPDATE_TTL_MS + Math.min(CLIENT_UPDATE_TTL_MS, CLIENT_UPDATE_RETRY_MS * 2 ** (e.misses - 1)); } };
      Promise.resolve().then(() => read(forPid))
        .then((got) => { if (got === undefined) unread(); else if (e.pid === forPid) { e.got = got || null; e.misses = 0; } }, unread)
        .then(() => { clientUpdateReads.delete(token); if (e.asking === forPid) e.asking = false; });
    }
    readings.push([p.name, e]);
  }
  /* A pid can die and be given to another process between two snapshots (they run only when something asks for one),
     and the signal-0 check then says alive. So before a line is shown, the pid must still be
     the process that was read: the same start time. A different one drops the reading and reads again; when ps cannot
     run, nothing is shown this time. See startsOfPids. A process read as current is read again only after the TTL, so a version installed meanwhile
     shows up to ten minutes late (silence, not a false line). */
  const shown = readings.filter(([, e]) => e.got && e.got.start);
  const starts = shown.length ? startsNow(shown.map(([, e]) => e.pid)) : null;
  return cu.groupUpdates(readings.map(([name, e]) => {
    if (!e.got || !e.got.start) return [name, e.got];
    if (!starts) return [name, null];
    if (starts.get(String(e.pid)) !== e.got.start) { e.got = null; e.at = -Infinity; return [name, null]; }
    return [name, cu.currentUpdate(e.got)];
  }));
}

/* The email a Claude config folder is signed in to, or null when it cannot be read (#5018; kosmos#11388 moved it out of
   computeLoginAdvisories so the account-drift notice reads the same answer). */
function claudeEmailOf(ccd) {
  const accounts = require('./accounts');
  try {
    const set = ccd == null ? '' : String(ccd).replace(/[\r\n]+$/, '');
    /* Unset or empty: the default account's record (~/.claude.json, accounts.identityOf). Set to any value,
       even ~/.claude itself: Claude Code reads <that folder>/.claude.json, the same set-vs-unset split as the
       keychain entry (loginexpiry.serviceNameFor), so that file is read directly. */
    if (!set) {
      const id = accounts.identityOf(path.join(accounts.homeDir(), '.claude'));
      return id && typeof id.email === 'string' && id.email ? id.email : null;
    }
    const acct = JSON.parse(fs.readFileSync(path.join(set, '.claude.json'), 'utf8')).oauthAccount;
    const email = acct && (typeof acct.emailAddress === 'string' ? acct.emailAddress : acct.email);
    return typeof email === 'string' && email ? email : null;
  } catch { return null; }
}

/* kosmos#11388: agents running on another AI account than their launch file names (engine/accountdrift.js says which two
   values and why). The running account is the reading the login notice keeps in the warm map, looked at and never
   asked for (no read, no entry and no cache reset of its own; until the login notice holds a reading, nothing is
   said), and only while the process it read is alive and started before the reading was taken (else the reading is
   an earlier process's with the same pid; the start is read once per pid, so a reuse after that read is not caught). The launch file is
   read for each process and again each login TTL (at once when the read's pid changes). A
   difference counts only when that process started after the launch file last changed: one started before was
   launched from an earlier version, so its difference may be a restart still to come (a move writes the new file,
   then restarts the agent). The file changes on any rewrite (a model change too), so a real difference can also wait
   for the next restart to show: the error is toward silence. Unknown start or change time: nothing is said. Two
   folders signed in to the same email are one account to a person, so that pair is not shown. The start times of
   all the processes that differ are read in one ps, in the background (nothing is said until it lands), only when
   they differ, once per process; one that could not be read is asked again after a login TTL.
   Claude agents only; never on Windows, where no pane environment can be read. */
let accountDriftSeams = null;   // tests: { platform, read(target) -> { ccd, envSeen, pid, readAt }, launch(name), alive(pid), startsOf(pids), home, displayName(n), emailOf(ccd) }
const accountDriftLaunch = new Map();   // name -> { pid, got, at, start, startAt, asking }
const accountDriftLook = new Map();     // 'e:' + ccd or 'n:' + name -> { at, v }: emails and names, once a login TTL
function accountDriftLabel(ccd, home) {
  if (ccd == null) return null;   // the default account
  const ad = require('./accountdrift');
  const f = ad.folderOf(ccd, home);
  return ad.sameAccount(f, home, home) ? '' : (path.posix.basename(f) || f);   // '' = the home folder itself, never its name
}
function computeAccountDrifts(panes, nowMs, opts = {}) {
  const seams = accountDriftSeams;
  if (!seams && paneSource) return [];
  const platform = opts.platform || (seams && seams.platform) || process.platform;
  if (platform === 'win32') return [];
  const ad = require('./accountdrift');
  const home = (seams && seams.home) || require('node:os').homedir();
  const read = seams && seams.read ? seams.read : (target) => {
    const w = paneCcdWarm.get(target);
    return w && w.whole ? { ...w.whole, readAt: Number.isFinite(w.wholeAt) ? w.wholeAt : null } : null;
  };
  const alive = seams && seams.alive ? seams.alive : (pid) => { try { process.kill(Number(pid), 0); return true; } catch (e) { return !!e && e.code === 'EPERM'; } };
  const launchOf = seams && seams.launch ? seams.launch : (name) => ad.launchCcd(name, { platform });
  const startsOf = seams && seams.startsOf ? seams.startsOf : (pids) => ad.startsOf(pids);
  // The launch file is read again each login TTL for the same process (a file fixed by hand is seen, and its new
  // mtime then says the fix waits for a restart); a new process reads it at once. The start stays with the process.
  const entry = (name, pid) => {
    const e = accountDriftLaunch.get(name);
    if (e && e.pid === pid) {
      if (nowMs - e.at >= LOGIN_ADV_TTL_MS) { e.got = launchOf(name); e.at = nowMs; }
      return e;
    }
    const fresh = { pid, got: launchOf(name), at: nowMs, start: undefined, startAt: 0, asking: false };
    accountDriftLaunch.set(name, fresh);
    return fresh;
  };
  /* ps gives the start to the whole second, rounded down, and on Linux works it out from the boot time, which can move
     by a second (tmuxsignin's START_SLACK_MS). A restart right after the file is written (#11382: it is that restart
     that comes up on the wrong account) can share the file's second, so that slack counts as after. */
  const START_SLACK_MS = 2000;
  const afterFile = (e) => e.start != null && e.got.mtimeMs != null && e.start + START_SLACK_MS > e.got.mtimeMs;
  const nonClaude = require('./create').isNonClaudeRunner;
  const ours = (Array.isArray(panes) ? panes : []).filter((p) => isNamedOurs(p) && !nonClaude(p.runner)
    && !isAntigravityCommand(p.command) && !isCodexCommand(p.command) && !isGrokCommand(p.command) && p.target);
  const seen = new Set(ours.map((p) => p.name));
  for (const n of [...accountDriftLaunch.keys()]) if (!seen.has(n)) accountDriftLaunch.delete(n);
  const found = [];
  for (const p of ours) {
    const r = read(p.target);
    // Not read yet, no environment seen, or the process read is gone: nothing to judge, and no launch file read.
    if (!r || r.envSeen !== true || r.ccd === undefined || !/^\d+$/.test(String(r.pid || '')) || !alive(String(r.pid))) continue;
    const e = entry(p.name, String(r.pid));
    const d = ad.driftOf(r, e.got, home);
    if (d) found.push([p.name, d, e, Number.isFinite(r.readAt) ? r.readAt : null]);
  }
  // A pid's start never changes: read once (a failed read again after a login TTL), all of them in one ps.
  const ask = found.filter(([, , e]) => !e.asking && (e.start === undefined || (e.start === null && nowMs - e.startAt >= LOGIN_ADV_TTL_MS))).map(([, , e]) => e);
  if (ask.length) {
    for (const e of ask) e.asking = true;
    const land = (got) => { for (const e of ask) { e.start = got && got.has(e.pid) ? got.get(e.pid) : null; e.startAt = nowMs; e.asking = false; } };
    Promise.resolve().then(() => startsOf(ask.map((e) => e.pid))).then(land, () => land(null));
  }
  // A reading taken before its process started belongs to an earlier process with the same pid (start is whole seconds,
  // rounded down, so a start after the reading is certain); an unknown reading time says nothing.
  const readHere = (e, readAt) => readAt != null && e.start != null && e.start <= readAt;
  const groups = ad.groupDrifts(found.map(([n, d, e, readAt]) => [n, afterFile(e) && readHere(e, readAt) ? d : null]));
  /* The names the person gave them, and each account's email (null when unreadable: the page then names the folder),
     as the login notice does; both kept a login TTL, so a notice that stands is not a file read per poll. */
  for (const [k, e] of accountDriftLook) if (nowMs - e.at >= LOGIN_ADV_TTL_MS) accountDriftLook.delete(k);
  if (!groups.length) return groups;
  const look = (key, f) => {   // an entry still here is inside its TTL (pruned just above)
    if (accountDriftLook.has(key)) return accountDriftLook.get(key).v;
    const v = f();
    accountDriftLook.set(key, { at: nowMs, v });
    return v;
  };
  const nameOf = seams && seams.displayName ? seams.displayName : (n) => { try { return readIdentity(n).displayName || n; } catch { return n; } };
  // A set value is read as the folder Claude Code opens (a leading ~ expanded), the same folder the compare used.
  const emailRead = seams && seams.emailOf ? seams.emailOf : claudeEmailOf;
  const emailOf = (ccd) => emailRead(ccd == null ? null : ad.folderOf(ccd, home));
  // The page gets each account's email and folder name, never a full path (it holds the home folder's name); the root
  // folder is sent as '/', which names nobody. Two accounts that would read alike (one email in two spellings, or the
  // same folder name with no email) are not shown: a line naming the same account twice tells the person nothing.
  return groups.map((g) => ({ agents: g.agents, names: g.agents.map((n) => look('n:' + n, () => nameOf(n))),
    running: accountDriftLabel(g.running, home), launched: accountDriftLabel(g.launched, home),
    runningEmail: look('e:' + JSON.stringify(g.running), () => emailOf(g.running)), launchedEmail: look('e:' + JSON.stringify(g.launched), () => emailOf(g.launched)) }))
    .filter((g) => {
      const re = g.runningEmail ? g.runningEmail.toLowerCase() : null, le = g.launchedEmail ? g.launchedEmail.toLowerCase() : null;
      if (re && re === le) return false;
      return !(!re && !le && g.running === g.launched);
    });
}

// A fault in this notice costs the notice, never the snapshot.
function safeAccountDrifts(panes, nowMs) {
  try { return computeAccountDrifts(panes, nowMs); } catch { return []; }
}

function computeLoginAdvisories(panes, nowMs, opts = {}) {
  const le = require('./loginexpiry');
  /* kosmos#7194: every read is kept with its process, for the board log when the notices change (logLoginAdvReads). */
  const reads = new Map();
  const readDetail = opts.readCcd ? ((a) => ({ ccd: opts.readCcd(a), pid: null }))
    : (opts.readDetail || ((opts.platform || process.platform) === 'win32' ? ((a) => win32JobCcd(a.name, opts.readJob))
      : gathered ? ((a) => paneCcdReadWarm(a.target)) : ((a) => notePaneRead(a.target, paneCcdRead(a.target), nowMs))));   // kosmos#9486: the status page's snapshot never waits on it
  const readCcd = (a) => { const r = readDetail(a) || {}; reads.set(a.name, { ccd: r.ccd, pid: r.pid || null, cmd: r.cmd, target: a.target }); return r.ccd; };
  // The TTL + last-good-on-failure logic lives in loginexpiry.cachedAdvisories (unit-tested);
  // here we supply the impure compute: filter to our named panes, resolve each one's live CCD.
  return le.cachedAdvisories({
    cache: opts.cache || loginAdvCache, now: nowMs, ttlMs: LOGIN_ADV_TTL_MS,
    compute: () => {
      /* #3568: only an agent that runs on Claude can be in a Claude login warning. A codex, gemini,
         grok or antigravity pane reads no Claude credential; filed under the bare Claude account's
         keychain service (its pane has no CLAUDE_CONFIG_DIR), it would be named in a warning about a
         sign-in it does not use. */
      const nonClaude = require('./create').isNonClaudeRunner;   // the one list (review round 5)
      const onClaude = (p) => !nonClaude(p.runner)
        && !isAntigravityCommand(p.command) && !isCodexCommand(p.command) && !isGrokCommand(p.command);   // a pane not yet tagged: its command says
      const agents = panes.filter((p) => isNamedOurs(p) && onClaude(p)).map((p) => ({ name: p.name, target: p.target }));
      /* #5018 (Josh): say which provider and email account the agents are signed in under, and name them the way he
         named them. Every agent here runs on Claude (filtered above). The email is the account the credential's config
         folder is signed in to (unset or empty: the default ~/.claude); null when it cannot be read, and the page then
         names no email rather than a guess. */
      const accounts = require('./accounts');
      const nameOf = opts.displayName || ((n) => { try { return readIdentity(n).displayName || n; } catch { return n; } });
      const emailOf = opts.emailOf || claudeEmailOf;   // kosmos#11388: one reader, shared with the account-drift notice
      // The folders AI Models lists (accounts.list, read from disk; no live check), less API-key rows, which have no
      // sign-in to redo (#2433). Unreadable: no notice names a row.
      let rowDirs = null;
      try { rowDirs = opts.rowDirs instanceof Set ? opts.rowDirs : new Set(accounts.list().filter((a) => a && !a.apiKey).map((a) => a.dir).filter(Boolean)); } catch { rowDirs = null; }
      /* #5407: the account's folder as Settings > AI Models names its row (accounts.list: the default is
         ~/.claude, any other the folder itself), so the notice's Refresh login can sign in again as that account.
         Review 5: ONLY when that row reads the same login. The row's login is the keychain entry for its folder
         (claudeloginlive: the default reads the bare entry, any other its folder's own); the notice's is a.service,
         from the agents' exact CLAUDE_CONFIG_DIR. An explicit ~/.claude, or a folder with a trailing slash, reads a
         different entry from the row of that folder, so it names no row (null): Refresh login then opens AI Models,
         and the notice stays up there. */
      const dirOf = (adv) => {
        const set = adv.ccd == null ? '' : String(adv.ccd).replace(/[\r\n]+$/, '');
        const def = path.join(accounts.homeDir(), '.claude');
        const dir = set ? path.resolve(set) : def;
        const rowReads = le.serviceNameFor(dir === def ? undefined : dir);
        /* kosmos#7198: and only a folder AI Models lists as an account: the notice's Refresh login opens Sign in again
           for this folder in place, which must never be a folder with no account row (removed, or never listed). */
        return rowReads === adv.service && rowDirs && rowDirs.has(dir) ? dir : null;
      };
      const out = le.agentAdvisories({ agents, readCcd, now: nowMs, readCred: opts.readCred, ...(opts.platform ? { platform: opts.platform } : {}), ...(opts.userHome ? { userHome: opts.userHome } : {}) })
        .map((a) => ({ ...a, provider: 'Claude', email: emailOf(a.ccd), names: a.agents.map(nameOf), dir: dirOf(a) }));
      // A run through the readCcd seam (a test) writes nothing unless it asks for the lines with opts.log (review 3).
      const log = opts.log || (opts.readCcd ? () => {} : undefined);
      try { logLoginAdvReads(out, reads, log, opts.logState, opts.progOf); } catch { /* a log line never costs the notice */ }
      return out;
    },
  });
}

function snapshot() {
  const { panes: read, rejected: unreadableLines, rejectedLines: unreadableSamples } = listPanes();
  const panes = onePanePerSession(read);
  const twins = twinSessions(read, panes);   // kosmos#8321
  // #5805 3b review 2: agents gone from this pass are no longer captured (not on an empty read: a failed listing must
  // not make every limit row read late).
  // #7693: not on a gathered list that has gone old: a pane since started would lose its row.
  if (panes.length && !gatheredOld()) limitCaptureSweep(panes.map((pane) => pane.name));
  if (panes.length && !gatheredOld()) unsentSweep(panes.map((pane) => pane.name));   // #6249 round 1 (not on an empty read, as above)
  const agents = panes.map((pane) => {
    const text = snapshotCapture(pane);
    /* #5949: a Windows agent's state can be its LAST GOOD reading, held through a short gap in
       `claude agents --json` (win32capture). The capture says so here, so the card is marked as
       remembered and a held "working" is never counted as a witnessed live turn below. Asked
       only for a Windows row; a Mac pane never reaches it, so the Mac card is unchanged. */
    const readNote = (require('./win32roster').isWin32Pane(pane) ? captureNote(pane.target) : null) || gatheredNote(pane.target);
    /* One fact, read at both places that ask whether the pane is working NOW (#1921's account badge and #2146's
       'Working now' beside a wait): a held reading is a memory, not a turn seen this tick. */
    const scrapedNow = !(readNote && readNote.held);
    noteLimitRows(pane.name, text, Date.now());   // #5805 slice 3b: before retiring, so a first sighting never retires
    let scrapedStatus = classify(pane, retireResetLimits(text, Date.now(), (row) => limitRetireFromOf(pane.name, row)));   // #5031; kosmos#7264: a late row too
    /* #5949: a HELD idle is a memory of an earlier look, not the per-turn supervisor's state file read this tick, so it
       never carries classify's `liveToken` (which lets an idle end a stale automatic "working" in reconcileReport). */
    /* #7361: and the stream idle's time with it, so a held reading can end no report, fresh or stale. */
    if (!scrapedNow && scrapedStatus.liveToken === true) {
      const { liveToken: _heldLiveToken, liveIdleSince: _heldLiveIdleSince, ...heldScrape } = scrapedStatus;
      scrapedStatus = heldScrape;
    }
    /* The agent's own account outranks the scrape when fresh (#188); only a
       pane TIED to the name may read that name's record, the same gate every
       name-keyed read below honours. */
    const now = Date.now();
    /* #1930: when the screen shows a Claude sign-in rejection, ask the actual auth CONDITION
       whether it is stale -- a per-account, cached, ASYNC live check (engine/authprobe) that
       never blocks this tick. Only for a scraped auth_failed on one of our named panes (we
       need the name to resolve the account config dir); no probe for a healthy agent. */
    let liveAuth;
    if (scrapedStatus.state === STATE.AUTH_FAILED && isNamedOurs(pane)) {
      let probedDir;
      liveAuth = liveAuthForAuthFailed(
        pane.name,
        (n) => require('./create').readJob(n),
        (d) => { probedDir = d; return require('./authprobe').verdict(d, now); });
      /* #9038: a line from before the account's last sign-in (oldsigninline: its login date moved later since) is not
         evidence about the login now, so while a re-check of a HEALTHY account is under way (UNCHECKED) it stays cleared: no
         card flicker, no refusal recorded. A check that says signed out, or could not tell, is the last one settled then,
         and stands. */
      try { if (probedDir !== undefined && (signInLineOld(pane, probedDir, now, liveAuth) || answeredSinceRefusal(pane, probedDir, now, liveAuth))) liveAuth = LIVE_AUTH_HEALTHY; } catch { /* the check's own answer stands: never the tick */ }
      /* #7369 review 3: a Windows refusal is remembered as cleared only by a HEALTHY check that BEGAN after it (a cached
         HEALTHY from before a new sign-out must not hide it for good); reconcileReport reads this. */
      if (typeof scrapedStatus.authSince === 'string' && probedDir !== undefined) {
        scrapedStatus = { ...scrapedStatus, authCheckStartedAt: require('./authprobe').startedAt(probedDir) };
      }
    }
    /* #2019: is this pane's agent one we are deliberately restarting right now?
       Only for a pane TIED to the name -- the same identity gate every
       name-keyed read here honours -- because the disruption record is filed
       under the agent's name, and a pane merely borrowing the name is not ours
       to narrate a restart for. `active` folds in the freshness window, so a
       stale record reads as null and the pane's normal STOPPED stands.
       ⚠️ Resolved for EVERY owned pane, not gated on scraped STOPPED the way
       `liveAuth` is gated on AUTH_FAILED (challenge iter 2 NIT): the forward
       self-heal below needs to detect an active record on a pane that has come
       back ALIVE (state != STOPPED) in order to clear it, so gating the read on
       STOPPED would defeat that and reinstate the residual it removes. The read
       is one ENOENT stat per owned pane per tick for every agent NOT mid-restart
       -- negligible, and only agents actually being restarted have a file.

       #2019 HONEST TIMEOUT: `active` returns null past the window, and the OLD
       behaviour then let the pane's normal STOPPED stand -- a SILENT window-elapse
       that reads to the person as "this agent doesn't exist", the exact message
       this card removes. So when `active` is null we ALSO read the raw record: if
       one is still on file (a restart that has NOT visibly come back), we carry it
       forward with `timedOut:true` so reconcileReport can show an HONEST "we
       restarted it and it has not come back yet", never a silent absence. This is
       NOT the #920 spinner trap: the timeout produces an honest MESSAGE (the render
       stops the animation on `timedOut`), not a spinner that lies forever, and it
       self-heals the instant the pane comes back live (the forward heal below
       clears any record -- fresh or aged -- once the state is a definite live one;
       a FAILED record (#4006) once anything but the failure is read, UNKNOWN included). */
    let disruptionRec = null;
    if (isNamedOurs(pane)) {
      const fresh = disruption.active(pane.name);
      if (fresh) {
        disruptionRec = fresh;
      } else {
        const full = disruption.read(pane.name);
        if (full.found) {
          disruptionRec = { cause: full.cause, startedAt: full.startedAt, ageMs: full.ageMs, timedOut: true, failed: full.failed === true };
        }
      }
    }
    /* #2093: a RUNNING codex agent whose screen says nothing we recognise (UNKNOWN) may be one
       whose credential died on turn 1 (the #1906 fail-open residual). Ask the actual OpenAI auth
       CONDITION -- a per-account, cached, ASYNC live check (engine/codexauthprobe) that never
       blocks this tick. Gated tightly: only a codex pane, only when the scrape was UNKNOWN (so
       it can never override a screen that DID say something), and only on one of our named panes
       (we need the name to resolve the account home). No probe for a Claude pane, a healthy read,
       or a codex pane the scrape already classified. */
    let codexLiveAuth;
    if ((pane.runner === 'codex' || isCodexCommand(pane.command))
        && scrapedStatus.state === STATE.UNKNOWN && isNamedOurs(pane)) {
      codexLiveAuth = codexLiveAuthFor(
        pane.name,
        (n) => require('./create').readJob(n),
        (d) => require('./codexauthprobe').verdict(d, now));
    }
    /* #1930 freshness verdict: is a scraped auth_failed under a live-HEALTHY
       probe STALE scrollback, or a live 401 loop still producing new lines? This
       caller owns the baseline-vs-compare state machine (the disruption
       begin/clear split) so reconcileReport stays a pure function of its inputs.
       Only meaningful for a scraped auth_failed on one of our named panes, which
       is exactly the case `liveAuth` was resolved for above.
         - probe HEALTHY, no baseline yet -> record the current auth-error line
           count as the baseline (the healthy transition) and report no evidence.
         - probe HEALTHY, baseline on file -> newErrorsSinceHealthy = count grew.
         - probe resolved-but-NOT-healthy -> the account left healthy; clear so the
           next healthy transition re-baselines against a fresh count.
       A single object `{ newErrorsSinceHealthy }` so the signature stays stable as
       #2146 (activeWhileWaiting) and #2019 land more fields on it (Pete). */
    let activityFresh;
    if (isNamedOurs(pane)) {
      if (scrapedStatus.state === STATE.AUTH_FAILED) {
        if (liveAuth === LIVE_AUTH_HEALTHY) {
          /* PER-TICK DELTA, not since-a-fixed-baseline. The verdict is "is the
             auth-error region producing new lines RIGHT NOW", so we compare the
             current 401-line count against the count on the PREVIOUS tick and
             then store the current count for the next one. A count that GREW
             since last tick means the loop is live now (fire the red); a count
             that is static -- even if elevated -- means the loop has stopped and
             its lines are merely lingering in the captured tail, so we do NOT
             fire and the base HEALTHY-suppression resumes. That last case is the
             one a fixed-baseline compare got wrong: `count > baseline` kept
             showing "a live rejection loop is running" on a recovered-but-idle
             agent until the old lines scrolled off -- the exact haunt #1930
             removes. Per-tick delta's only failure is UNDER-firing a very slow
             loop (one that adds a line less often than we sample), which falls to
             the base suppression -- the already-accepted #1930-first-half
             residual, the SAFE direction.

             🛑 TAIL SATURATION, the residual this deliberately accepts (Pete,
             2026-09-04). currentCount is a count over the BOUNDED capture-pane
             tail, not a monotonic session total, so a FAST loop that fills the
             tail sits at the ceiling every tick (new 401 in, old 401 out) and the
             delta reads ~0 -> a MISS on a hot loop. This cannot be closed by
             OR-ing an absolute-ceiling arm: a recovered-IDLE agent produces no new
             output, so ITS saturated 401 lines never scroll off either -- the two
             states are INDISTINGUISHABLE by any bounded-tail count. It is a forced
             choice, and #1930's doctrine decides it: #1930 is additive/positive-
             only and must NEVER false-alarm a healthy-but-idle agent (went-quiet
             is #2019's timeout's job). A ceiling arm would put a PERMANENT false
             red on a recovered-idle healthy agent -- the named haunt. Per-tick
             delta instead misses a hot loop ONLY in the narrow window before
             authprobe's cached HEALTHY catches up.
             ⏱ THE BOUND, STATED SO IT IS CHECKABLE, NOT ASSERTED (Pete,
             2026-09-04): the false-calm window is exactly the auth-probe cache
             TTL -- authprobe.TTL_MS, 30s today -- because a real hot loop means
             the account IS being rejected, so within one TTL the cached HEALTHY
             expires to EXPIRED/UNCHECKED (both non-HEALTHY) and this branch no
             longer applies; rule 3b (`scraped.state === AUTH_FAILED`, below) then
             shows the auth_failed DIRECTLY. rule 3b is the closer; the probe TTL
             is the bound. ⚠️ If that TTL is ever lengthened, this false-calm
             window lengthens with it -- reconsider this residual then. So the miss
             is transient + probe-backstopped; the haunt would be permanent. The only
             true discriminator is NOT a count -- it is the newest-401-line
             IDENTITY (a new distinct newest line = new content = live), the
             documented escape hatch if the race window ever proves to matter. */
          const currentCount = authErrorLineCount(text);
          const prev = activityStore.read(pane.name, 'auth-error');
          activityFresh = { newErrorsSinceHealthy: prev.found ? (currentCount > prev.count) : false };
          activityStore.record(pane.name, 'auth-error', currentCount);
        } else if (liveAuth !== undefined) {
          /* A definite non-healthy verdict (expired / unknown / unchecked). An
             UNRESOLVABLE probe (undefined) means we cannot tell, so we leave any
             baseline untouched rather than clearing on no information. */
          activityStore.clear(pane.name, 'auth-error');
        }
      } else {
        /* The 401 is NO LONGER on screen, so the auth_failed episode is over.
           Clear the baseline so a LATER stale 401 (under a still-cached-HEALTHY
           probe, with no intervening non-healthy tick to clear it) re-baselines
           against its OWN count instead of comparing to a PRIOR episode's
           baseline -- which could compute a false increase and un-suppress a
           stale rejection (a re-haunt). The baseline must mean "count since THIS
           episode's healthy transition", not an older one. Fails toward
           suppression, the safe direction. Not run mid-episode (the scrape is
           auth_failed every tick then), so it never drops a live baseline. */
        activityStore.clear(pane.name, 'auth-error');
      }
    }
    const reportNow = isNamedOurs(pane) ? selfreport.read(pane.name) : { found: false };
    const kinds = paneObservedKinds(pane);   // #5959 slice 2: one derivation, shared with observedProviderOf
    const isCodexPane = kinds.codex;
    const codexSess = (isNamedOurs(pane) && isCodexPane) ? readCodexSession(pane.name) : null;
    /* kosmos#9880: a Codex agent whose last turn ended in an error reads as blocked on its provider. The card's state
       is reconciled from this; `reportNow` itself stays what the agent's record holds (waitCleared reads that). */
    const askEnded = scrapedNow ? geminiAskEnded(cardRunnerOf(pane), reportNow, text) : null;   // kosmos#10792
    if (askEnded && scrapedStatus.state === STATE.UNKNOWN) scrapedStatus = askEnded;
    // kosmos#11375: a screen looked at now that says nothing either way; the agent's own turn end can say it is at rest.
    if (scrapedNow && scrapedStatus.state === STATE.UNKNOWN && turnOverSince(pane.name, cardRunnerOf(pane), reportNow) && promptIsClear(cardRunnerOf(pane), text)) {
      scrapedStatus = { ...scrapedStatus, turnOver: true };
    }
    const reportForCard = askEnded ? { found: false } : codexFailedTurnOf(pane, reportNow, codexSess, now);
    const reconcileWith = (scrape) => reconcileReport(reportForCard, scrape, now, liveAuth, disruptionRec, codexLiveAuth, activityFresh, cardRunnerOf(pane));   // #5948: the card's own runner
    /* #5949: A HELD READING IS A MEMORY, SO IT NEVER OUTRANKS A REPORT. reconcileReport lets a screen lead a report (a
       working screen over an idle report, #188), which is right for a look taken this tick and wrong for a remembered
       one: an agent whose Stop hook just said idle would read working off a look from before it stopped. So a held
       reading is first left out (as the failed look it stands in for), and stands in only when nothing else decides. */
    /* #5805 review 9: EXCEPT a held Windows usage limit. It is the account's own refusal, not a remembered screen, so a
       hook's automatic idle after the refused turn must not lift it on a failed look (that released the held backlog
       into a capped session); reconcileReport still lets the agent's own newer report outrank it. The hold is ~15 s,
       classify drops a held token whose reset has passed, and a restart on record keeps the #2019 rule below. */
    const heldLimit = !scrapedNow && scrapedStatus.streamLimit === true && !disruptionRec;
    let status = reconcileWith((scrapedNow || heldLimit) ? scrapedStatus
      : { ...scrapedStatus, state: STATE.UNKNOWN, confidence: CONFIDENCE.NONE, because: 'we could not read its state', reason: null });   // #9701: no held code on an unread state
    /* Nor while a restart is on record (#2019): the held reading is from before the restart, and the self-heal below
       would take it as the restart having come back and clear the record (or a shown failure, #4006). */
    if (!scrapedNow && status.state === STATE.UNKNOWN && !disruptionRec) status = reconcileWith(scrapedStatus);
    /* #2019 forward self-heal (challenge iter 2): a disruption record on file
       but a reconciled state that is a confident LIVE reading means the restart
       COMPLETED -- drop the record now rather than waiting out the window. This
       tightens "restarting" to the actual boot interval and removes the residual
       where a restarted agent that then genuinely crashes within the window
       would read restarting instead of stopped. Guarded to a definite live state
       -- NOT RESTARTING (that is scraped-STOPPED-with-record, still restarting)
       and NOT UNKNOWN (a mid-boot pane we cannot read yet, so the restart may
       still be in progress) -- so a restart still underway keeps its record.
       Safe against a first-tick race: begin() and the kill are synchronous
       within restartInner, so no snapshot can observe the pre-kill live pane
       after begin(). Clear never throws; the write fits the snapshot's existing
       best-effort writes (wouldping/observed). */
    /* #4006: a FAILED record is kept while the failure is what the card shows (clearing it would put the card
       back to a quiet "not running" next tick), and cleared as soon as anything else is read, UNKNOWN included:
       an unknown reading means the pane is running something, so the restart did come back after all. */
    const showingFailure = !!(status.disruption && status.disruption.failed === true);
    if (disruptionRec && disruptionRec.failed === true) {
      /* UNKNOWN clears it only with an agent process in the pane: a board that could not read the pane at all
         also says UNKNOWN, and one bad read must not erase the failure. */
      if (!showingFailure && (status.state !== STATE.UNKNOWN || isAgentSession(pane))) disruption.clear(pane.name);
    } else if (disruptionRec && status.state !== STATE.RESTARTING && status.state !== STATE.UNKNOWN) {
      disruption.clear(pane.name);
    }
    /* 🔑 WHAT A PING WOULD HAVE BEEN, AND NOBODY IS PINGED (#1494). The phone
       seam's automatic trigger cannot fire for a Kosmos agent: it hangs off
       `PermissionRequest` and every supervisor launch path passes
       `--dangerously-skip-permissions`. So the board's red state reaches nobody's
       phone, and whether it SHOULD is a product decision that cannot be made
       without knowing how often it would happen.
       ⇒ This writes that number and sends nothing. No endpoint, no receiver, no
       switch, and it cannot wake anybody.
       ⚠️ `reported` is passed so an already-covered event is not counted: a
       REPORTED needs_you does reach the seam today, and logging it here would
       inflate the very number this exists to measure. */
    wouldping.saw(pane.name, status.state, {
      reported: status.reported === true,
      confidence: status.confidence,
      because: status.because,
    });
    /* #1921: record the LAST OBSERVED real-call outcome per agent, so the Settings
       account badge can render what actually happened to a real request rather than
       what `claude auth status` predicts (which is loggedIn:true even for a token
       being rejected 401 -- #874). The mapping STATE->outcome lives HERE, the one
       place STATE is defined, so engine/observed.js stays dependency-free and this
       module can require it without a load-order cycle.
       🔑 THE TWO ARMS READ DIFFERENT SIGNALS, on purpose, because green and
       not-connected want opposite guarantees:
       - OK comes from scrapedStatus.state === WORKING: a WITNESSED live streaming
         turn, direct evidence the token was just accepted for a real request. NOT
         status.state === WORKING, which reconcile ALSO produces from a fresh
         SELF-REPORT (the agent's own claim, not a witnessed outcome, status.js:4229).
         Green ("a real request succeeded, observed") must mean we saw one succeed --
         and, decisively, a self-reported WORKING can sit over a checkLive === none
         (no login), so recording OK from it would paint green over a hard negative,
         the exact false-green this feature removes.
         ⚠️ The one asymmetry: OK reads the RAW scrape, so unlike REJECTED it does not
         inherit #1930's stale-scrollback suppression -- a stale "esc to interrupt"
         line could record a brief OK. Accepted: a WORKING scrape still reflects a
         token that was accepted for an in-flight request, the next ~60s sweep re-reads
         the pane (a finished turn scrapes as idle, not streaming), and the freshness
         window caps any stale green. A false GREEN self-heals; a false 401 would tell
         a paying customer they are disconnected, which is why only REJECTED is suppressed.
       - REJECTED comes from status.state === AUTH_FAILED (POST-reconcile): a scraped
         401 that #1930's authprobe judged stale scrollback is no longer AUTH_FAILED
         here, so we never record "rejected" for a repaired account (accounts.js:297 --
         telling a paying customer they are disconnected is a failure to prevent).
       🔑 isNamedOurs gate: only a pane genuinely TIED to its name may attribute an
       outcome to that name's account, the same identity discipline every name-keyed
       write in this function honours.
       🛑 CLAUDE PANES ONLY, and this gate is load-bearing: a codex agent also
       classifies WORKING / AUTH_FAILED, but the badge this feeds is the CLAUDE
       account badge. A codex agent on the DEFAULT codex home records configDir=null,
       which accountForAgent (server.js) USED to map to the DEFAULT CLAUDE account
       (#2811 provider-gated that dir-less match, so against the CLAUDE list it now
       maps to nothing) -- so a
       working codex agent would green (or a codex 401 would redden) a Claude account
       it has nothing to do with, the exact cross-provider false-green this feature
       exists to remove. The store is Claude-only; the same codex test classify() uses
       (status.js:2326) keeps it that way.
       Best-effort: a badge signal must never break the tick. */
    // #2413: read this codex pane's rollout ONCE per tick and share it between the OpenAI
    // observation arm below and the context ring (readCodexContext, further down).
    // codexsession.read WALKS THE SESSIONS TREE to match by workdir, so a second
    // derivation per pane per sweep is avoidable duplicate work. null for a non-codex or
    // untied pane (neither consumer reads a rollout for it).
    // kosmos#9880: `kinds`, `isCodexPane` and `codexSess` are now read above, before the report is reconciled.
    /* #3296: the Gemini arm. TAG-ONLY recognition -- a Gemini agent runs as
       `node <bundle>/gemini.js`, so its pane command is `node` (the dev-server
       ambiguity isCodexCommand exists to avoid), never a distinguishing binary.
       So key ONLY on the @kosmos_runner tag the supervisor records, never on the
       command. Read the session once for the context ring below (no observation
       arm yet -- the account badge's GOOGLE provider is the launcher slice). */
    const isGeminiPane = kinds.gemini;
    const geminiSess = (isNamedOurs(pane) && isGeminiPane) ? readGeminiSession(pane.name) : null;
    /* #3391: the Grok arm, keyed on the @kosmos_runner tag the supervisor records.
       Read the session once for the context ring below (no observation arm yet --
       the account badge's XAI provider is the launcher slice). */
    const isGrokPane = kinds.grok;
    /* #3568: an Antigravity pane is not a Claude pane either; kept out of the ANTHROPIC
       observation arm below so it can never record a false Claude-account reading. */
    const isAgyPane = kinds.agy;
    const isMusePane = kinds.muse;
    // #4039: the agy conversation, read once per tick (the ring and the model both use it).
    const agySess = (isNamedOurs(pane) && isAgyPane) ? readAgySession(pane.name) : null;
    const grokSess = (isNamedOurs(pane) && isGrokPane) ? readGrokSession(pane.name) : null;
    const museSess = (isNamedOurs(pane) && isMusePane) ? readMuseSession(pane.name) : null;   // #4603 N12
    try {
      /* #3296: EXCLUDE a gemini pane from the ANTHROPIC observation arm. Without
         `!isGeminiPane`, a gemini agent scraping WORKING would record a false
         observed.saw(PROVIDER.ANTHROPIC, ok) -- the exact cross-provider false-green
         the #1889/#2413 split exists to prevent -- because it is not a codex pane.
         Gemini's own observation (a GOOGLE-provider witnessed completion, from the
         sess.contextUsedAt geminisession.read already returns) is the launcher slice;
         until then gemini takes NEITHER arm, only the context ring below.
         #3391: `!isGrokPane` for the identical reason -- a Grok pane scraping WORKING
         would otherwise record a false observed.saw(PROVIDER.ANTHROPIC, ok). Grok's
         own XAI-provider observation is likewise the launcher slice; until then a grok
         pane takes NEITHER arm, only the context ring below. */
      if (isNamedOurs(pane) && !isCodexPane && !isGeminiPane && !isGrokPane && !isAgyPane && !isMusePane) {
        /* 🛑 #1889 EXCLUSION, AND IT IS NOT A TWEAK TO THE RULE ABOVE, IT IS THE
           RULE ABOVE HOLDING. The OK arm's whole justification is that a scraped
           WORKING is a WITNESSED live streaming turn. #1889 added one scraped
           WORKING for which that is false by construction: the parent's turn has
           ENDED and the row is a frozen transcript line left by a wait, with no
           request in flight from this pane at all.
           ⚠️ The stale-scrollback asymmetry this comment already accepts does NOT
           cover it. That accepts a brief false green because "a finished turn
           scrapes as idle, not streaming" on the next sweep. A wait row does not:
           it is frozen, it outlives its own wait, and every sweep re-reads it as
           WORKING while it stays in reach. The green does not self-heal, so the
           bound the acceptance rests on is removed, not merely tested.
           📌 Keyed on the STRUCTURAL flag the classifier sets, never on the
           sentence, so the two cannot drift apart. Pinned by
           `status.observed-1921.test.js`, whose row was confirmed to FAIL against
           this line before the guard was added. */
        /* #5949: nor a HELD Windows reading: it is what we saw before the read failed, not a turn seen now. */
        const outcome = (scrapedStatus.state === STATE.WORKING
          && scrapedStatus.backgroundWait !== true && scrapedNow) ? observed.OUTCOME.OK
          : status.state === STATE.AUTH_FAILED ? observed.OUTCOME.REJECTED
          : null;
        if (outcome) observed.saw(observed.PROVIDER.ANTHROPIC, pane.name, outcome, now);
      } else if (isNamedOurs(pane) && isCodexPane) {
        /* 🛑 #2413 -- the OpenAI/Codex observation arm, and it is DELIBERATELY NOT the
           Claude arm above. A codex pane classifies WORKING the same way, but WORKING is
           NOT a reliable auth-success signal here: a dead-credential 401 reconnect loop
           scrapes as WORKING too (status.test.js CODEX_WORKING, #249) and a scraper
           cannot tell that 401 from a transient reconnect 401 (codexauthprobe.js:16).
           Recording WORKING as an `ok` would false-green exactly a dead sign-in -- the
           #874 harm, and the #2790 case this feature exists to catch. Confirmed by the
           #2790 weakest-premise fixture (answered from in-tree evidence).
           ✅ THE SIGNAL THAT GUARANTEES A TURN AUTHENTICATED is a WITNESSED ROLLOUT
           COMPLETION: a `token_count` carrying a real `last_token_usage.input_tokens`.
           A 401 loop never completes a turn, so it never writes one. `codexLastCompletionAt`
           returns WHEN that last completion happened; recording `ok` stamped at that time,
           gated on freshness, means a live sign-in greens from real traffic and a sign-in
           whose last real turn is old greys again on its own (verdict's freshness window,
           one place). POSITIVE-ONLY in Phase 1: no rejected/red for codex until an OBSERVED
           on-pane auth-failure signal exists (#2790 Phase 2) -- a positive-only overlay can
           never produce a false "not connected". */
        const at = codexCompletionAt(codexSess);
        /* #5977 review 2: a Qwen agent's turns never touch OpenAI, so they are no evidence of an OpenAI sign-in. */
        if (typeof at === 'number' && now - at >= 0 && now - at <= observed.freshMs()
          && require('./create').agentProvider(pane.name, 'codex') !== 'alibaba') {
          observed.saw(observed.PROVIDER.OPENAI, pane.name, observed.OUTCOME.OK, at);
        }
      } else if (isNamedOurs(pane) && isGeminiPane) {
        /* #3296 observability follow-on -- the GOOGLE/Gemini arm, the exact sibling of the
           codex arm above and positive-only for the same reason. A gemini pane also scrapes
           WORKING during a dead-credential reconnect, so WORKING is not an auth-success
           signal; the signal that GUARANTEES a turn authenticated is a WITNESSED SESSION
           COMPLETION (`sess.contextUsedAt`, set from the newest token-reporting turn -- the
           analog of codex's rollout token_count). geminiCompletionAt returns when it
           happened; recording `ok` stamped at that time, freshness-gated, greens a live
           sign-in from real traffic and greys again on its own. POSITIVE-ONLY: no
           rejected/red until an observed on-pane gemini auth-failure signal exists, so the
           overlay can never produce a false "not connected". The `!isGeminiPane` guard on
           the Claude arm above keeps this pane out of a false ANTHROPIC ok. */
        const at = geminiCompletionAt(geminiSess);
        if (typeof at === 'number' && now - at >= 0 && now - at <= observed.freshMs()) {
          observed.saw(observed.PROVIDER.GOOGLE, pane.name, observed.OUTCOME.OK, at);
        }
      } else if (isNamedOurs(pane) && isGrokPane) {
        /* #3391 observability follow-on -- the XAI/Grok arm, the exact sibling of the codex
           and gemini arms above and positive-only for the same reason. A grok pane also
           scrapes WORKING during a dead-credential reconnect, so WORKING is not an
           auth-success signal; the signal that GUARANTEES a turn authenticated is a WITNESSED
           SESSION COMPLETION (`sess.contextUsedAt`, anchored on signals.json's mtime, written
           once per completed turn). grokCompletionAt returns when it happened; recording `ok`
           stamped at that time, freshness-gated, greens a live sign-in from real traffic and
           greys again on its own. POSITIVE-ONLY: no rejected/red until an observed on-pane
           grok auth-failure signal exists. The `!isGrokPane` guard on the Claude arm above
           keeps this pane out of a false ANTHROPIC ok. */
        const at = grokCompletionAt(grokSess);
        if (typeof at === 'number' && now - at >= 0 && now - at <= observed.freshMs()) {
          observed.saw(observed.PROVIDER.XAI, pane.name, observed.OUTCOME.OK, at);
        }
      }
    } catch { /* observation is best-effort; never sink the snapshot */ }
    // ⚠️ Identity, model and context are all filed under the NAME, and only a
    // pane whose SESSION NAME says it is ours has been tied to that name.
    //
    // Measured with the real `claudebot-discord` absent and a stranger's
    // `tmux new -s claudebot` running Claude: the card came back named
    // "Splinter", role "Project Manager", model `claude-opus-4-8`, context ring
    // 24% at STRUCTURED confidence — all the REAL agent's, read out of its
    // registry file — while the state and the target were the stranger's. An
    // operator would be looking at a card that is Splinter in every respect
    // except the one that decides what a destructive action reaches.
    //
    // Publishing `isNamedOurs` and leaving another branch to honour it is not
    // enough: this module is what asserts the identity, so this module has to
    // stop asserting it. An inferred pane keeps its raw session name, is marked
    // underived, and carries no model and no context — which is the honest
    // answer, because we do not know whose conversation it is.
    const tied = isNamedOurs(pane);
    // #3568: not for an agy pane: readModel is the Claude transcript lookup, same as the context ring.
    // #4039: an agy pane's model comes from its own conversation (agysession, gen_metadata 1.19).
    // #3939: nor a Muse pane, which has no Claude transcript; Muse picks its own model and says it per turn only, so its
    // front keeps the last one named (#4603 N12, readMuseSession).
    /* #4416 (Josh 15:18: "it'd be the same as the Claude Sonnet ones just saying Claude"): every runner's ACTUAL
       model, read from the record its own CLI keeps, never asked of the agent: Gemini's session names the model per
       message, Grok's names current_model_id, Codex's rollout names it on each turn_context. A runner whose record
       names none yet (no turn since it started) falls back to the job's planned model (server.js plannedFor). */
    const sessModel = (x) => (x && x.found && typeof x.model === 'string' && x.model) || null;   // found, as the agy line always required
    const { model: modelRead, earlierSession } = !tied ? { model: null }
      : isAgyPane ? { model: sessModel(agySess) }
      : isMusePane ? { model: sessModel(museSess) }   // #4603 N12: the model its last turn named
      : isGeminiPane ? { model: sessModel(geminiSess) }
      : isGrokPane ? { model: sessModel(grokSess) }
      : isCodexPane ? { model: sessModel(codexSess) }
      : readModel(pane.name, pane.session);
    /* #6716 review 2: a model borrowed from an EARLIER session (a new one that has not replied yet) is NOT this session's
       model: it stays out of `model` (context sizing, the model panel's "Right now", a switch's label, the server's
       checks all read that) and travels as `earlierModelName`, which only the card's model line uses, last. */
    const { model, earlierModelName } = splitModelReading({ model: modelRead, earlierSession });
    /* #2257: a Codex (OpenAI) agent does not write a Claude `.jsonl`, so
       `readContext` returned NO_TRANSCRIPT for every OpenAI agent and the ring
       read "Not yet read" forever. Its context lives in the Codex rollout, which
       `readCodexContext` reads instead. Same `isCodexPane` discriminator the
       account-badge gate above uses -- now literally the SAME variable, hoisted above the
       observation arm along with `codexSess` (the pane's rollout, read once per tick). */
    const context = tied
      // #2413: pass the PRE-READ `codexSess` so the rollout is not walked a second time
      // this tick (the observation arm above already read it).
      ? (isCodexPane ? readCodexContext(pane.name, codexSess)
        // #3296: a Gemini pane's context lives in its Gemini session, read by
        // readGeminiContext (same pre-read-once contract as the codex arm).
        : isGeminiPane ? readGeminiContext(pane.name, geminiSess)
        // #3391: a Grok pane's context lives in its Grok Build session, read by
        // readGrokContext (same pre-read-once contract as the codex/gemini arms).
        : isGrokPane ? readGrokContext(pane.name, grokSess)
        // #4039: an agy pane's context lives in its agy conversation db (agysession). The Claude
        // reader below must still never read an agy agent's folder (#3568).
        : isAgyPane ? readAgyContext(pane.name, agySess)
        // #3939: a Muse agent's context is Muse's own, which Kosmos does not read yet. Never the Claude reader.
        : isMusePane ? { tokens: null, percent: null, confidence: CONFIDENCE.NONE, notYet: false, because: 'Kosmos does not read how full Muse\u2019s memory is yet' }
        : readContext(pane.name, model, pane.session))
      // ⚠️ Unknown, and not because it is ambiguous: this one is a REFUSAL. We
      // can see there is something to read and are declining to read it, so
      // 'not yet' would be false about us as well as about the agent.
      : { tokens: null, percent: null, confidence: CONFIDENCE.NONE, notYet: false, because: 'we cannot tell which agent this is, so we will not read another agent\u2019s transcript for it' };
    const identity = tied
      ? readIdentity(pane.name)
      : { displayName: pane.name, role: null, derived: false };
    /* #2146: COEXISTENCE flag. A sticky needs_you/blocked REPORT wins over the
       transient working state (rule 6 -- needs_you never decays), which HIDES an
       agent that is actively working while a real needs_you pends. This surfaces
       that -- ADDITIVE, never a state or count change (needs_you stays counted;
       our doctrine has agents work the next card WHILE a needs_you pends). Angel's
       render paints the working animation alongside the pending needs_you.
       Evidence = freshestActivity STRICTLY NEWER than the waiting report's own
       `at` (Pete's dangerous-answer control): the report route pins the report's
       own liveness beat to that `at`, so `>` excludes it and a just-filed needs_you
       does NOT self-trigger; a pane WORKING_LINE this tick is definitionally after
       any past ask, so it always counts. Mutually exclusive with an in-flight
       disruption (that lives on RESTARTING); a failed one reads needs_you (#4006). */
    let activeWhileWaiting = false;
    let waitingSince = null;   // kosmos#5942: when this wait began (selfreport's askedAt, #5943), else null
    if (status.state === STATE.NEEDS_YOU || status.state === STATE.BLOCKED) {
      const waitReport = tied ? selfreport.read(pane.name) : { found: false };
      const fresh = freshestActivity(tied ? pane.name : null, {
        nowMs: now,
        paneWorking: scrapedStatus.state === STATE.WORKING && scrapedNow,   // #5949: not a held reading
      });
      activeWhileWaiting = activeWhileWaitingFrom(status.state, fresh, waitReport.found === true ? Date.parse(waitReport.at || '') : NaN);
      waitingSince = waitingSinceFrom(waitReport, status.state, now);
      /* kosmos#11534: a prompt on the screen now that the agent never reported is dated from its Claude transcript
         (screenWaitStart, which answers only while a tool call is pending), so it shows how long it has waited. Only
         the screens worded as a question or an approval; the trust and consent dialogs have their own words. The age
         shows only on a tick whose screen was read, not on a held reading. */
      /* Both halves: the tag, so a runner tag this file does not know stays out; cardRunnerOf, so an untagged pane
         whose command is another runner's stays out. */
      if (waitingSince === null && tied && (!pane.runner || pane.runner === 'claude') && cardRunnerOf(pane) === 'claude'
        && status.state === STATE.NEEDS_YOU && scrapedStatus.state === STATE.NEEDS_YOU && scrapedNow
        && (scrapedStatus.because === APPROVAL_WAITING || scrapedStatus.because === ASKING_GENERIC)) {
        waitingSince = screenWaitStart(pane.name, pane.session, now);
      }
    }
    /* Read once: the card carries it, and #3564's swarm field is computed from it. */
    const rowProfile = tied ? store.readProfile(pane.name) : null;
    return {
      name: identity.displayName,
      sessionName: pane.name,
      // ⚠️ The REAL tmux session, beside the board name it is filed under. They
      // differ for every legacy agent (`angel-discord` vs `angel`), and any
      // reader that resolves a per-session artifact -- a transcript, a registry
      // entry -- needs the one tmux knows, not the one we display. Publishing
      // it is what lets a consumer stop guessing between the two spellings.
      session: pane.session,
      twinSession: twins.get(pane.name) || null,   // kosmos#8321: a second session is running this agent
      nameDerived: identity.derived,
      role: identity.role,
      target: pane.target,
      // ⚠️ Whether this pane is one an action may be typed into. `list-panes -a`
      // returns every pane on the machine, so the roster alone is not evidence
      // that a pane holds an agent, and `/clear` typed into a shell is executed
      // rather than read as a command.
      isAgentPane: isAgentPane(pane),
      // Restart needs this one, not the copy-mode-sensitive one above.
      isAgentSession: isAgentSession(pane),
      // ⚠️ NOT "the suffix alone", and NOT what restart asks — this comment said
      // both and neither is true. It is suffix OR a live Claude process, and
      // restart's effective gate is `isNamedOurs` below, because restart reaches
      // the launchd service rather than the pane. This is kept because the UI
      // distinguishes "one of ours" from "an agent we inferred".
      isFleetSession: isFleetSession(pane),
      // ⚠️ Whether the SESSION NAME ties this pane to the fleet's record for
      // this name — as opposed to us having merely inferred an agent from a
      // Claude process. The distinction exists because a card's name addresses
      // THREE different objects: the tmux pane, the launchd service
      // (`com.<name>.discord`, what restart acts on), and the commitment record.
      // Only the suffixed session name is evidence that all three are the same
      // agent. Without it we may still show the pane and type into it — it is
      // the pane the operator clicked — but we must not act on the service or
      // claim to have destroyed the record, because those belong to whoever
      // owns the NAME and this pane has not proven it is them.
      isNamedOurs: isNamedOurs(pane),
      linkLost: linkLostFor(pane),   // #5333
      /* ⭐ This card HAS a pane, and saying so is not redundant (#1112 phase 1).
         The board now also holds cards for agents with no pane at all, and the
         fixture's own rule is that a field only some cards carry is read as
         `undefined` in production while nothing fails. So both kinds answer
         this, and a consumer branches on a fact rather than on absence. */
      paneless: false,
      /* #570 7c-4: a message to this agent goes down its supervisor's pipe, not
         into a pane. True exactly for the rows win32roster emits; the roster owns
         the one test for its own mark (`isWin32Pane`), which classify's win32
         arm uses too, so chat.js reads a fact about the card rather than
         re-deciding what platform it is on. */
      reachedByChannel: require('./win32roster').isWin32Pane(pane),
      /* #5949: only on a Windows card whose state did not come from a fresh look (see
         stateReadFields); absent everywhere else, so a Mac card is byte-identical. */
      ...stateReadFields(readNote, status, scrapedStatus),
      // kosmos#10422: only on a Windows Claude card (see reportsOffFields).
      ...((isNamedOurs(pane) && require('./win32roster').isWin32Pane(pane) && cardRunnerOf(pane) === 'claude') ? reportsOffFields(pane.name, reportNow) : {}),
      /* kosmos#10375: a Windows agent whose supervisor started on another Kosmos version than the board runs. */
      ...((isNamedOurs(pane) && require('./win32roster').isWin32Pane(pane)) ? olderCodeFields(pane.name) : {}),
      /* Which runner this pane RECORDED at launch (#245/#246): 'codex',
         'gemini', 'grok', 'antigravity' or 'claude', with empty meaning claude the way it does
         everywhere the option is absent. The switch screen keys on this, and it is
         the supervisor's record; only an UNTAGGED pane is inferred from its command (agy, grok, native codex). */
      // #3568: an agy pane read before its runner tag lands is still antigravity (as isAgyPane says).
      // #4589 round 2: and an UNTAGGED native codex pane is codex (the startup window the hook dialog lives in); a pane
      // whose tag says otherwise keeps its tag (round 3).
      runner: cardRunnerOf(pane),
      task: taskLine(pane.title),
      state: status.state,
      stateConfidence: status.confidence,
      /* #763/#2837: which project the state is about -- a reported needs_you
         question (#763), or, since #2837, a working state (so the project
         overview lights only the project a working agent is working in). Null
         for a scraped question and for a state that named no project. */
      stateProject: (typeof status.project === 'string' && status.project) ? status.project : null,
      /* true when no report attributed THIS question to that project: the
         project came from an earlier report (the hook's question, or a
         question read off the screen). A lit tile that rests on an inference. */
      stateProjectInferred: status.projectInferred === true,
      /* The line the classifier actually matched, when it has one. Null for
         every state that did not read a sentence off the screen. */
      stateEvidence: status.evidence || null,
      /* #4004: Gemini's quota question is on screen (engine/geminiquota.js answers Stop for it). */
      quotaDialog: status.quotaDialog === true,
      quotaDaily: status.quotaDaily === true,   // #4004 round 8: only Gemini's daily line promises the midnight reset
      /* #4004: whose own words set a limit reading ('codex' / 'gemini'), so the wording keys on a field, not a sentence. */
      limitFrom: typeof status.limitFrom === 'string' ? status.limitFrom : null,
      /* #4588: the reset an agy agent is paused until (its account's shared Google quota), an ISO time, else null.
         Pane cards only: panelessCard carries neither this nor a runner, and an agy agent always has a pane. */
      quotaUntil: typeof status.quotaUntil === 'string' ? status.quotaUntil : null,
      /* #4588 part 3: its own reset passed but the shared pool is still paused by a colleague until this ISO time. */
      poolUntil: typeof status.poolUntil === 'string' ? status.poolUntil : null,
      /* #5805: under Claude Code's StopFailure limit report only (a blocked card), what the screen reads, so the
         usage-limit hold can release once the screen is back at its prompt (chat.limitReleased). Null otherwise. */
      screenState: typeof status.screenState === 'string' ? status.screenState : null,
      /* kosmos#8877: true when the card is blocked by Claude Code's own usage-limit report (StopFailure, rate_limit). */
      limitReported: status.limitReported === true,
      /* kosmos#8669 follow-up: blocked by the agent's own report while its screen is at the prompt (reconcileReport). */
      blockedAtPrompt: status.blockedAtPrompt === true,
      /* kosmos#11374: needs_you by the agent's own report while its screen is at the prompt (reconcileReport). */
      askingAtPrompt: status.askingAtPrompt === true,
      /* kosmos#9817: blocked because Meta will not continue this Muse agent's conversation; its page offers a new one. */
      conversationRefused: status.conversationRefused === true,
      /* #5805 slice 3: the reset a capped Claude agent is out of usage until (an ISO time, dated or dateless, see
         claudeLimitUntil, or on Windows the reset its account's stream gave), so the card can say when: "Looks like a usage limit until <time>" (every Claude card is a
         screen reading today; a reported one would say "Out of usage until"). Null for any other card or an unread line. */
      limitUntil: claudeLimitUntilIso(pane, status),
      /* #6249: text has sat unsent in its input box for a few minutes ({ since }), else null. */
      unsentInput: unsentInputOf(pane, text),
      /* kosmos#8846: background shell jobs its footer says are running (0 when none or unread); see backgroundShellsOf. */
      backgroundShells: backgroundShellsOf(pane, text),
      /* kosmos#11999 review 13: helper agents running in the background, from the task list under its footer. */
      backgroundTasks: backgroundTasksOf(pane, text),
      footerRead: footerReadIn(text),   // kosmos#11999 review 15
      /* #7212 slice 2: no message has been seen to reach it for half an hour, whatever the cause ({ since, count,
         lastWhy }), else null. A run of usage-limit holds alone is not said while the card shows the limit itself. */
      deliveryStall: deliveryStallOf(pane, status),
      /* kosmos#8979: its process ended and the supervisor started it again ({ at, why }), until a turn ends well; else null. */
      restarted: restartedOf(pane),
      /* kosmos#8142: imports in its instruction files that Claude Code leaves out (outside its folder, never allowed), as
         { files: [{ as, from }], more }, else null. See importsLeftOutOf. */
      importsLeftOut: importsLeftOutOf(pane),
      /* kosmos#9011: what ended the agent's own needs_you or blocked, recently ({ at, by, state, held }), else null. */
      waitCleared: waitClearedOf(reportNow, now),
      /* #5959 slice 2: when it was last seen working, for the health line on its page (see lastWorkedOf). */
      lastWorked: lastWorkedOf(pane),
      /* kosmos#8286: one tool call running for minutes ({ tool, since }), from its transcript, else null (see oneStepOf). */
      oneStep: oneStepOf(pane, status, tied),
      /* #7786: an idle card whose agent launched and has never taken a turn (see neverTurnedOf). */
      neverTurned: neverTurnedOf(pane, status),
      /* kosmos#9422: it has been seen working and its record holds no turn, so its reports are not arriving. */
      reportsMissing: reportsMissingOf(pane, status),
      /* kosmos#9539: 2 or more of its reports were lost in the last day ({ count, last }), else null (see lostReportsCard). */
      lostReports: lostReportsCard(pane, now),
      because: status.because,
      /* #9701: a stable code for WHY, beside the sentence for a person ('trust_prompt'; kosmos#11061 'external_imports'). Always present, null
         when there is none, so a reader can tell a board that sends codes from an older one that does not. Route on
         this, never on `because`: the sentence is reworded for people, and a release gate that matches its words would
         read a rewording as a different reason (the 0.8.42 tunnel hold was a log-wording gate of the same class). */
      reason: status.reason || null,
      /* #2019: present while state === 'restarting' -- {cause, startedAt}
         for the deliberate disruption in flight -- and (#4006) on the needs_you of a
         restart that did not come back, with `failed`. Null otherwise, so the board
         reads a fact rather than an absence, and the frontend renders the copy
         (cause + the model field above) and the animated K from it. */
      disruption: status.disruption || null,
      /* #2146: true when the reconciled state is a sticky needs_you/blocked but
         the agent is ALSO actively working (fresh activity newer than the ask).
         ADDITIVE: the state and its count are unchanged; the render shows the
         working animation alongside the pending needs_you. False for every other
         state and whenever there is no fresh post-ask activity. */
      activeWhileWaiting,
      waitingSince,   // kosmos#5942
      /* Whether the state above is the agent's own account (#188's third
         verb) rather than a pane reading. */
      stateReported: status.reported === true,
      waiting: status.waiting || null,   // #4569 fix 4: messages waiting behind a busy Muse turn ({ n, yours })
      /* #2808 class 2: 'auto' = a technical permission/trust prompt (class 1, PigeonPete's
         invisible supervision handle), 'agent' = the agent's own deliberate question (class 2,
         de-alarmed to a calm "has a question" rather than the red "Needs you" that reads as
         "app broken"), 'operator'/null = unknown provenance, left alarmed. Null for a scraped
         (not self-reported) state, so a scrape stays red. */
      stateReportedBy: status.by || null,
      stateHeld: status.held === true,   // #7915: a question held until the person is back (engine/cardlabel.js)
      awaitingApproval: awaitingApprovalOf(scrapedStatus, status),   // #6091: the page's "Needs permission" (#6727)
      askingQuestion: askingQuestionOf(scrapedStatus, status, text),   // kosmos#11183: Claude Code's own question form
      /* #1889. `working` because the screen says the agent is waiting on a
         BACKGROUND agent, which is a different fact from `working` mid-turn: the
         parent's own turn has ENDED and its REPL is at its prompt. Published
         because consumers act on the difference and cannot otherwise see it --
         `chat.waitingNote` was telling a person their message "will not be read
         until it finishes" about a pane that reads it immediately. Explicit
         boolean, never undefined, so a consumer branching on it gets `false`
         rather than absence on every other state. */
      stateBackgroundWait: status.backgroundWait === true,
      /* #3729: always null. The engine still computes `conflict` (its own record of the agent's
         report and the pane reader disagreeing), but Josh ruled that no such sentence reaches a
         person, so it is never put on the card (see the other card builder). */
      stateConflict: null,
      context,
      model,
      modelName: modelDisplayName(model),
      earlierModelName,   // #6716: the card's last resort, never what the session is running
      /* #5811: what the #5804 "(set to X)" decision needs, all from this tick's ONE session read (geminiSess above), so
         server.js decides it without reading the job or the session again. Gemini panes only; null when the session
         was not found. server.js takes it off the row before the page gets it. */
      geminiSeen: (tied && isGeminiPane && geminiSess && geminiSess.found)
        ? { model: sessModel(geminiSess), modelAt: Number.isFinite(geminiSess.modelAt) ? geminiSess.modelAt : null, planned: geminiSess.planned || null }
        : null,
      /* #149/#150: no launch file for a pane TIED to the name. The screen's
         wording branches on this rather than re-deriving it, so the card, the
         detail panel and the memory panel cannot disagree about which state
         the agent is in. Never computed for an untied pane: answering "was
         this made before Kosmos kept records" about a stranger's session is
         answering for a stranger. */
      neverRecorded: tied ? neverRecorded(pane.name) : false,
      // Things a person set, which the machine cannot derive. Role in
      // particular: nothing on this machine records what an agent *is*.
      // ⚠️ These two are keyed on the NAME as well, and gating identity, model
      // and context while leaving them open made the first fix incomplete on
      // its own terms. `hasAvatar` renders the real agent's PHOTOGRAPH on the
      // stranger's card, and the detail panel reads `profile.role || role` — so
      // the `role: null` above is only the fallback, and the operator-set role
      // came straight back through the profile store.
      //
      // Every read in this function keyed on `pane.name` needs the same gate.
      // Fixing four of six is not a partial fix, it is the same defect with a
      // smaller surface.
      hasAvatar: tied ? Boolean(safeAvatar(pane.name)) : false,
      // #2698: keyed on pane.name and gated on `tied`, exactly like hasAvatar
      // above -- the same "every read keyed on the name needs the same gate"
      // rule this block already states. Untied -> 0, the no-picture value.
      avatarVer: tied ? store.avatarVersion(pane.name) : 0,
      team: tied && rowProfile ? require('./teamseed').teamOfKey(rowProfile.fromTeam) : null,   // kosmos#11188: the team it came with
      profile: rowProfile,
      /* kosmos#5957 slice 2: how far behind its working rules are, for the card; null unless far behind and its own page
         would offer the update. Required here, not at the top: doctrine's requires reach back to this module. */
      rulesBehind: tied ? require('./doctrine').rulesBehind(pane.name, rowProfile) : null,
      /* #3564: null for an ordinary agent; for a swarm, its helpers and today's tokens,
         read from the lead's transcripts (engine/swarm.js). Same `tied` gate as every
         other read keyed on the name. The contract with the UI is on #3564. */
      swarm: tied ? swarmField(rowProfile, pane.name, pane.session) : null,
    };
  });

  /* ⭐ THE ROSTER CAN NOW HOLD AN AGENT WITH NO PANE (#1112 phase 1).
     Merged HERE, in the one function that derives the fleet, rather than in
     the server: `safeRoster()` is `snapshot()` plus a removal filter, and the
     counts on the summary line are computed from this same array. A second
     place that adds paneless rows would be two derivations of "the fleet",
     which this file's own comments call its worst habit.

     ⚠️ THE PANE WINS ON A TIE. An agent that has a pane AND a beat is one
     agent, and its pane card is the richer one -- it carries a target, a
     model and a context. Deduping on the safeKey'd name is what makes the
     beat harmless for a Mac agent that later gets one. */
  const paneKeys = new Set();
  for (const a of agents) {
    try { paneKeys.add(store.safeKey(a.sessionName)); } catch { /* a name we cannot key cannot collide */ }
  }
  const nowMs = Date.now();
  /* The keys already on the board (pane cards + the paneless-beat cards pushed
     just below). Both the panelessKeys path and the created source dedup against
     this set, so a live pane / beat always wins over a created-never-run row. */
  const boardKeys = new Set(paneKeys);
  for (const key of panelessKeys(paneKeys)) {
    /* 🛑 ONE BAD KEY MUST NOT COST THE WHOLE BOARD, and this is structure
       rather than an argument. Every read inside `panelessCard` is throw-safe
       by inspection today -- `readProfile`, `safeAvatar`, `selfreport.read`
       and `liveness.read` all catch and answer -- but "additive" is the entire
       claim of this change, and an argument that holds today is not the same
       as a shape that cannot fail. Losing a paneless row costs a row that did
       not exist last week; letting it throw costs every Mac agent their card. */
    try { agents.push(panelessCard(key, nowMs)); boardKeys.add(key); } catch { /* that one agent is not listable */ }
  }

  /* #1078: Kosmos agents created but NEVER RUN -- a launchd job + worker dir on
     disk, no pane, no live beat, so invisible to both sources above (panelessKeys
     requires a live beat). Additive and off by default (createdSource is null
     until server wires it), so `snapshot()` is byte-identical for every existing
     test. Deduped against boardKeys so a live pane/beat for the same agent wins;
     rendered STOPPED via NEVER_RUN_DEFAULT ("created, not started yet"). Same
     one-bad-key-must-not-cost-the-board discipline as the loop above. */
  if (createdSource) {
    let createdKeys = [];
    try { createdKeys = createdSource(boardKeys) || []; } catch { createdKeys = []; }
    for (const key of createdKeys) {
      if (boardKeys.has(key)) continue;   // belt-and-braces: the source excludes these, re-checked here
      /* #4006: a created agent with no pane may be one whose restart did not come back (Josh's Elon: no
         session, no loaded job). Only a FAILED record is passed: a fresh in-flight one would change the
         paneless-restart reading, which is its own follow-up (see the disruption note in panelessCard). */
      let failedRec = null;
      try { const d = disruption.read(key); if (d.found && d.failed) failedRec = { cause: d.cause, startedAt: d.startedAt, failed: true, timedOut: true }; } catch { failedRec = null; }
      try { agents.push(panelessCard(key, nowMs, NEVER_RUN_DEFAULT, failedRec)); boardKeys.add(key); } catch { /* that one agent is not listable */ }
    }
  }

  agents.sort((a, b) => a.name.localeCompare(b.name));
  /* #5154 slice A: every row states crashLoop. The snapshot cannot know about runs (the supervisor's run file is
     read by the route, engine/crashloop.js), so it says null; /api/status fills the real value for agents we started.
     #5154 slice C: stuckError is deliberately NOT normalised here. Adding it to snapshot()'s emitted shape would
     drift the golden card fixture (render-talk-goldencard-2519) and force a live re-capture, for a field that is
     always null in snapshot() anyway. safeRoster attaches the real stuckError (via peek) for the agents we started
     -- the only rows where "stuck" can be true. A consumer reading stuckError over a BARE snapshot row (needsPerson,
     reached via waitingOnPerson in tasks.js and via projects.js) therefore GUARDS the read on presence
     (hasOwnProperty): a bare read of an absent field is the silent-`undefined` defect that test-support/fleet.js's
     strict proxy throws on, so the absence is handled explicitly rather than by `undefined` coercion. The weak point
     of this choice is the asymmetry with crashLoop (which IS normalised and so is read unguarded); it is accepted
     because normalising stuckError buys nothing but a hazardous re-capture, the field being null here regardless. */
  for (const a of agents) if (a && !Object.prototype.hasOwnProperty.call(a, 'crashLoop')) a.crashLoop = null;

  return {
    // Freshness is not decoration. An ambient display gets trusted passively,
    // and silence from it reads as "all fine". If this poller dies, the UI can
    // show the stamp going stale instead of freezing on a happy picture.
    checkedAt: new Date().toISOString(),
    counts: countAgents(agents, unreadableLines, unreadableSamples),
    agents,
    // #3532: per-account login-expiry advisories (advisory overlay, not a per-agent state).
    loginAdvisories: computeLoginAdvisories(panes, nowMs),
    // kosmos#9977 slice 3: agents still running an older Claude Code than the one installed, until they restart.
    clientUpdates: computeClientUpdates(panes, nowMs),
    // kosmos#11388: agents on another AI account than their launch file names: [{ agents, names, running, launched,
    // runningEmail, launchedEmail }]; running/launched are a folder's last part, '' for the home folder, null for default.
    accountDrifts: safeAccountDrifts(panes, nowMs),
  };
}

/* #3410/#3718 (Mona Lisa, 2026-09-25): the Issue tile and filter mean "needs the person":
   needs_you, needs_trust, a connection Kosmos has given up reconnecting, and (#5154) a crash loop. The page's data-attn
   inlines the same rule (its painters stay self-contained), and the route counts with this. */
function needsPerson(a) {
  return Boolean(a) && (a.state === STATE.NEEDS_YOU || a.state === 'needs_trust'
    || (a.state === STATE.CONNECTION_LOST && Boolean(a.reconnect) && a.reconnect.phase === 'gave_up')
    // #5154 slice A: an agent Kosmos keeps restarting and that keeps stopping within minutes.
    || (Boolean(a.crashLoop) && a.crashLoop.looping === true)
    // #5154 slice C: an agent stuck past the threshold on the same terminal error (auth_failed / rate_limited).
    // Behaviourally aligned with web/index.html agentNeedsAttention (the crashloop-5154 parity harness pins them
    // equal). UNLIKE crashLoop, stuckError is NOT normalised into snapshot()'s shape: server.js attaches it (via
    // peek) only to the /api/status rows, where "stuck" can be true. needsPerson ALSO runs over BARE snapshot().agents
    // rows (waitingOnPerson in tasks.js, projects.js), which omit it -- so the read is GUARDED on presence. A bare read
    // of an absent field is the silent-`undefined` defect that test-support/fleet.js's strict proxy throws on; the
    // hasOwnProperty check handles the absence explicitly instead of relying on `undefined` coercion. (agentNeedsAttention
    // needs no guard: it runs over wire rows that always carry stuckError, never bare snapshot rows.)
    || (Object.prototype.hasOwnProperty.call(a, 'stuckError') && Boolean(a.stuckError) && a.stuckError.stuck === true)
    // #5154 slice B: a Kosmos helper (quota resume / idle nudge / first-reply nudge) gave up on this agent and
    // said so only in a log -- now it counts as needing the person. Like stuckError, ownBound is NOT normalised
    // into snapshot()'s shape (server.js attaches it via ownbounds.peek only to the /api/status rows, where
    // `raised` can be true), so the read is GUARDED on presence for the same bare-snapshot-row reason.
    || (Object.prototype.hasOwnProperty.call(a, 'ownBound') && Boolean(a.ownBound) && a.ownBound.raised === true)
    // #7212 slice 2: no message has been seen to reach it for half an hour (only ever set on an idle or working card).
    // Guarded on presence like the two above: bare rows built elsewhere may omit it.
    || (Object.prototype.hasOwnProperty.call(a, 'deliveryStall') && Boolean(a.deliveryStall)));
}
/**
 * The numbers on the summary line, for a given set of cards.
 *
 * ⚠️ EXPORTED, and it is exported for one reason: the server FILTERS this
 * board — removed agents come off it — and counts computed over the unfiltered
 * set put "12 agents" above 11 cards. The fix is one definition used twice, not
 * a second copy in the server that starts identical and drifts the first time a
 * count is added here.
 *
 * `unreadableLines` is passed in rather than derived: it is a fact about what
 * tmux returned, not about the cards, and it survives filtering unchanged.
 */
function countAgents(agents, unreadableLines, unreadableSamples) {
  return {
    total: agents.length,
    /* #2808 class 2, FIRST-CUT SCOPE: this count is UNCHANGED. The de-alarm ships as the calm
       CARD treatment only (cardStOf/STATE_COPY route a by:'agent' needs_you to a calm "has a
       question", not the red card). Whether the "Needs you" TILE and the project pill should
       ALSO drop a class-2 question from their red count is a real-money-of-the-board question
       (#763 project attribution + #1253's needs_you measurement), and the honest reading of
       Josh's ruling on THAT is ambiguous (calm the card vs. calm every fleet surface). Deferred
       to a follow-up with Josh's call + Mona (design) + PigeonPete (#1253 owner) rather than
       reshaped unilaterally here. The card is the surface a QA tester reads as "app broken";
       calming it is the confident, low-blast-radius half. */
    /* #3410/#3718: needsPerson, the Issue tile's rule. A given-up connection only counts where
       `reconnect` is set (the /api/status route; snapshot()'s own counts never see one), and
       needs_trust rows are built by the route after this, so it adds those itself. */
    needsYou: agents.filter(needsPerson).length,
    /* #6180 (Josh, 10-14): no fleet count of needs-you agents that named no project. Its only reader was the Agents
       board's "No project" chip, removed because an agent need not be on a project; the per-project
       `needsYouUnattributed` in engine/projects.js stays. */
    unknown: agents.filter((a) => a.state === STATE.UNKNOWN).length,
    /* ⚠️ "we tried to read a transcript and could not", which is why a
       paneless agent is not counted here. Its context is absent by
       construction -- the process is on another machine and there is no
       transcript on this one -- and folding that into a number that means
       "something went wrong reading" would make the number quietly false the
       first time a Windows agent appears. */
    unreadableTokens: agents.filter((a) => a.paneless !== true && a.context.tokens === null).length,
    /* ⚠️ EXCLUDED FOR THE SAME REASON AS `unreadableTokens` DIRECTLY ABOVE,
       and they have to move together: they are two readings of one absent
       context, so excluding a paneless row from one and not the other would
       have the same board answering "we could not read it" and "there was
       nothing to read" about the same card. */
    unknownFullness: agents.filter((a) => a.paneless !== true && a.context.percent === null).length,
    // ⚠️ Lines tmux gave us that were not panes. Zero is the normal answer;
    // anything else means part of the fleet is missing from this board and the
    // board has to say so rather than presenting what is left as all of it.
    unreadableLines,
    // #734: the lines behind that count, so a screen can show which pane.
    unreadableSamples: Array.isArray(unreadableSamples) ? unreadableSamples : [],
  };
}

/* #3216: the RAW total of project DM-unread across ACTIVE (non-archived) projects, for the
   always-polled /api/status so a cross-tab Projects nav badge stays fresh without the
   visibility-gated projects poll. ONE derivation with the client's pjDmTotal (web/index.html):
   both sum the SAME `messages.unreadAll()` map over the SAME active set. `projects` is
   projects.readAll() (list() is readAll().map(describe), a 1:1 map, so readAll's non-archived
   rows are exactly the client's `active` rows, sub-projects included); `unreadMap` is
   messages.unreadAll() (id -> n, or null when the record/cursor is unreadable). Pure and total.

   RAW, deliberately: the client's pjDmTotal EXCLUDES the open project (PJ_CURRENT), but the
   server cannot know which project is open (client UI state), so it sends the honest raw total
   and the client subtracts the open room's unread in tick() (clamped >= 0) for exact parity.
   Unknown -> 0: a null unreadMap (unreadable messages) sums to 0, matching pjDmTotal's
   `Number.isFinite(v) && v>0 ? v : 0`, so a missing bubble never shows a phantom badge. */
function projectsUnreadTotal(projects, unreadMap) {
  if (!unreadMap || typeof unreadMap !== 'object') return 0;
  if (!Array.isArray(projects)) return 0;
  let total = 0;
  for (const p of projects) {
    if (!p || p.archived === true) continue;
    /* kosmos#7210: a project on Mentions only or Muted keeps its own row's count but adds nothing to the Dock badge or
       the Projects badge, as a muted conversation does in a messaging app. The page's pjDmTotal leaves it out too. */
    if (p.notify === 'mentions' || p.notify === 'muted') continue;
    const v = Number(unreadMap[p.id]);
    if (Number.isFinite(v) && v > 0) total += v;
  }
  return total;
}

/* #3996 (Josh, 2026-09-26: a count on the Dock icon "like Messages"): the ONE number for what is
   waiting on the person, so the Dock badge (and the Windows taskbar's) agree with the page. It is
   the counters the page already shows for what waits on the person, added: the Needs you tile
   (counts.needsYou, the needsPerson rule) and the Messages tile (each agent's dmUnread).
   kosmos#9745 (Splinter's call 12-05 07:31, Josh may overrule): NOT the Projects badge
   (counts.projectsUnread). Unread room posts stay in the app (the Projects tab and its rows); on
   the icon they were thousands (3,444 of 3,447 on 12-05), which drowned the few that wait on the
   person. Every icon reads this one number: the Dock, the taskbar and each phone push
   (phonenotice.badgeOf). The guide's row is left out, as the tiles leave it out, and an unknown
   part counts 0 as it does on the tiles: a badge never shows a guess.
   Not added: tasks that need the person's decision because an agent on them needs the person
   (#3949, tasks.waitingOnPerson): that agent is already in needsYou, so the task would count one
   question twice. Added: tasks an agent held for the person (kosmos#7788, counts.heldForYou,
   tasks.heldForPersonCount), which no agent's needsYou carries, and (kosmos#10146) repeating tasks waiting on the
   person for a missed run (counts.missedForYou, missedtell.missedForPersonCount), which none carries either.
   RAW: the page's tiles leave out the thread open on screen, which only the page knows. */
function waitingTotal(counts, agents) {
  const n = (v) => { const x = Number(v); return Number.isFinite(x) && x > 0 ? Math.floor(x) : 0; };
  const dms = (Array.isArray(agents) ? agents : [])
    .filter((a) => a && a.isGuide !== true)
    .reduce((t, a) => t + n(a.dmUnread), 0);
  return n(counts && counts.needsYou) + dms + n(counts && counts.heldForYou) + n(counts && counts.missedForYou);
}

/* #4025: the person's switch for that count on the app icon (Settings > Computer > App icon). On
   unless the stored settings say exactly false: a missing or unreadable setting is the default, on.
   Off, the board serves counts.waiting as null, which clears the Mac Dock badge (it reads null as
   "no count"); a Windows taskbar count, when it ships, reads the same field. */
function waitingBadgeOn(stored) {
  return !(stored && typeof stored === 'object' && stored.waitingBadge === false);
}

// `transcriptFor` is exported for the instructions module, which needs a
// session start time. It resolves by session id rather than by guessing a
// directory from the agent's name, for the reason its own comment gives: a
// guess finds *a* transcript every time, so it looks like it worked while
// reporting from the wrong session. One derivation, shared, rather than a
// second copy that can drift.
/**
 * When tmux says this session started, in milliseconds, or null.
 *
 * 🛑 THIS IS A READING, NOT AN INFERENCE, and that is the whole point of it.
 * The staleness verdict used to date an agent's start from the birth time of
 * its transcript, which does not exist until the agent has been spoken to --
 * so a restarted agent kept reporting the PREVIOUS session's start and stayed
 * "running on older instructions" no matter how many times it was restarted.
 * tmux has always known when the session began.
 *
 * ⚠️ NULL IS "WE COULD NOT LOOK", and callers must treat it as not-knowing
 * rather than as not-started. A board that cannot reach tmux at all is a state
 * this codebase already renders honestly everywhere else.
 */
/**
 * ⚠️ A SEPARATE TMUX QUESTION, NOT A NEW PANE COLUMN, and the reason is worth
 * stating. `PANE_COLUMNS` is positional: every field is found by its index in a
 * tab-separated line, so inserting one shifts every field after it, and the
 * suite hand-writes sixty-odd of those lines. Sessions are a different list
 * from panes anyway -- `#{session_created}` is a property of the session, and
 * asking `list-sessions` for it is one small read rather than a change to the
 * shape every other reading in this file depends on.
 */
const SESSION_FORMAT = '#{session_name}\t#{session_created}';

let sessionSource = null;

/** The test seam, same contract as `setPaneSource`: replaces WHERE the text
 *  comes from, never what is done with it. */
function setSessionSource(fn) { sessionSource = typeof fn === 'function' ? fn : null; }

function tmuxSessions() {
  /* jargon-ok:tmux — a detail path; see the rule above `tmuxPanes`. */
  const got = shDetail(tmuxBin(), ['list-sessions', '-F', SESSION_FORMAT]);
  if (got.ran && got.status === 0) return got.out;
  // No server is no sessions, which is a real and ordinary answer.
  if (tmuxSaidNoServer(got)) return '';
  return null;
}

/**
 * ⚠️ CACHED FOR A MOMENT, because staleness is computed once per agent and the
 * board polls every five seconds: without this, a fourteen-agent fleet would
 * ask the same question fourteen times a tick. Two seconds is shorter than the
 * poll, so no reading is ever carried across one. (kosmos#9486 slice 14: a list
 * read off the thread is stamped when its read returns, so its content can be
 * that read's time older again; under load that can approach a poll.)
 */
let SESSION_CACHE = { at: 0, text: null };
const SESSION_CACHE_MS = 2000;
const SESSION_REFILL_WITHIN_MS = SESSION_CACHE_MS - 1000;   // kosmos#9486 slice 14: the margin GET /api/status refills with
/* kosmos#9486 slice 14: GET /api/status's refill. Review 2: behind the same test seam the gather uses, so a test that
   sets the session source never spawns a list-sessions here (sessionText reads the source first anyway).
   Review 3: the route waits at most SESSION_REFILL_WAIT_MS for it. A wedged tmux would otherwise hold every status
   reply for list-sessions' own 5 s limit and then refill synchronously anyway; past the bound the cards read as before,
   and a read that lands later still fills the list for the next poll. Requests arriving while a refill reads share it
   (one list-sessions, not one each). */
const SESSION_REFILL_WAIT_MS = 1000;
let sessionsRefilling = null;
async function sessionsRefill(waitMs = SESSION_REFILL_WAIT_MS) {
  if (sessionSource) return null;
  if (!sessionsRefilling) {
    sessionsRefilling = sessionsForGather(Date.now(), { within: SESSION_REFILL_WITHIN_MS })
      .catch(() => null)
      .finally(() => { sessionsRefilling = null; });
  }
  let timer = null;
  try {
    return await Promise.race([sessionsRefilling, new Promise((resolve) => { timer = setTimeout(() => resolve(null), waitMs); })]);
  } finally { if (timer) clearTimeout(timer); }
}

function sessionText(now) {
  /* 🛑 THE SEAM IS NEVER CACHED. A test that swaps the source and asks again
     within the window would be answered from the previous swap -- so the cache
     would be supplying the fixture, and a test could pass while measuring the
     wrong world. The cache exists for the poll, and the poll never uses the
     seam. */
  if (gathered) return gathered.sessions === undefined ? null : gathered.sessions;   // kosmos#9486: the gather's list, never a blocking read (ahead of the seam, so a test can count it)
  if (sessionSource) return sessionSource();
  if (SESSION_CACHE.text !== null && now - SESSION_CACHE.at < SESSION_CACHE_MS) return SESSION_CACHE.text;
  const text = tmuxSessions();
  SESSION_CACHE = { at: now, text: text === undefined ? null : text };
  return SESSION_CACHE.text;
}

function sessionStartedAtFromTmux(sessionName, now = Date.now(), opts = {}) {
  const want = String(sessionName == null ? '' : sessionName);
  if (!want) return null;
  let text;
  /* #6174: `fresh` reads tmux now and neither uses nor writes the two-second cache, for a caller that must see the
     session as it is after an action it just took (the account move), without handing other readers its moment. */
  try { text = opts && opts.fresh === true ? (sessionSource ? sessionSource() : tmuxSessions()) : sessionText(now); } catch { return null; }
  return sessionStartIn(text, want);
}
/* #6173: the fresh read without blocking the board's thread, for the several-agents move (Liu Kang m5607): the same
   list-sessions through execFile, parsed by the same lines. */
async function tmuxSessionsAsync() {
  const got = await shDetailAsync(tmuxBin(), ['list-sessions', '-F', SESSION_FORMAT]);
  if (got.ran && got.status === 0) return got.out;
  if (tmuxSaidNoServer(got)) return '';
  return null;
}
async function sessionStartedAtFromTmuxAsync(sessionName) {
  const want = String(sessionName == null ? '' : sessionName);
  if (!want) return null;
  let text;
  try { text = sessionSource ? sessionSource() : await tmuxSessionsAsync(); } catch { return null; }
  return sessionStartIn(text, want);
}
/* kosmos#7411: every session's start in ONE read without blocking the board's thread, for the restart line, which asks
   about every running agent at once (one list-sessions, not one per agent). A Map of session name to ms; null when tmux
   could not be read (not-knowing, as above), an empty Map when there is no server. */
async function sessionStartsAsync() {
  let text;
  try { text = sessionSource ? sessionSource() : await tmuxSessionsAsync(); } catch { return null; }
  if (text === null || text === undefined) return null;
  const out = new Map();
  for (const line of String(text).split('\n')) {
    const tab = line.indexOf('\t');
    if (tab <= 0 || out.has(line.slice(0, tab))) continue;
    const at = sessionStartIn(line, line.slice(0, tab));
    if (at !== null) out.set(line.slice(0, tab), at);
  }
  return out;
}
function sessionStartIn(text, want) {
  if (text === null || text === undefined) return null;
  for (const line of String(text).split('\n')) {
    if (!line) continue;
    const tab = line.indexOf('\t');
    if (tab < 0) continue;
    if (line.slice(0, tab) !== want) continue;
    const secs = Number(line.slice(tab + 1).trim());
    /* ⚠️ A NUMBER OR NULL, never 0. tmux answers seconds since the epoch, and a
       zero would be 1970 -- which every edit is newer than, so an unreadable
       field would make every agent look like it had never restarted. That is
       the exact direction of error this whole change exists to remove. */
    return Number.isFinite(secs) && secs > 0 ? secs * 1000 : null;
  }
  return null;
}

/* kosmos#9087: the card a message needs for ONE supervised Windows agent while `claude agents --json` cannot be read,
   so the roster refuses. Built from the row win32roster would have emitted for it (rowLine, the same bytes), parsed by
   the roster's own parser, and with each field a delivery reads (target, isAgentPane, isNamedOurs, reachedByChannel,
   runner) decided by the same predicate snapshot uses for it. Its state is UNKNOWN: nobody looked. Only the send
   route builds it, and only for a name whose supervisor is up and whose ownership record files it (server.js
   outageChannelCard); it never joins the roster, which stays refused for remove, restart and create (#9085's first
   design was rejected for that). null when the row does not parse as a Windows agent of ours. */
function channelCardFor(name, runner) {
  const win32roster = require('./win32roster');
  let pane = null;
  try { pane = readPanes(win32roster.rowLine(name, runner || '') + '\n').panes[0] || null; } catch { pane = null; }
  if (!pane || !win32roster.isWin32Pane(pane) || !isNamedOurs(pane) || pane.name !== name) return null;
  return {
    name: readIdentity(pane.name).displayName,
    sessionName: pane.name,
    session: pane.session,
    target: pane.target,
    isAgentPane: isAgentPane(pane),
    isAgentSession: isAgentSession(pane),
    isFleetSession: isFleetSession(pane),
    isNamedOurs: true,
    paneless: false,
    reachedByChannel: true,
    runner: cardRunnerOf(pane),
    state: STATE.UNKNOWN,
    stateConfidence: CONFIDENCE.NONE,
    stateEvidence: null,
    because: 'the running agents could not be read, so what it is doing is not known',
    reason: null,   // #9701: the same key every card carries
    /* kosmos#9090 review 1: the swarm field as snapshot builds it (it comes from the profile, not from the failing
       read), so a PAUSED swarm lead is refused through the pipe as on a good read (chat.js typingGate). Without it a
       handoff prompt, a pickup or a DM would be typed into a paused swarm during the outage. */
    swarm: swarmField(store.readProfile(pane.name), pane.name, pane.session),
    /* The one field that says this card was not read off the roster. Test `=== true`. */
    outageCard: true,
  };
}

module.exports = { noteBoardListening /* kosmos#10627 */, identityOverride: (name) => (Object.hasOwn(IDENTITY_OVERRIDES, name) ? IDENTITY_OVERRIDES[name] : null) /* kosmos#9874 */, _loginAdvCacheForTests: () => loginAdvCache /* kosmos#9486 */, loginAdvisoriesKept /* kosmos#10251 */, sessionsForGather /* kosmos#9486 slice 14 */, sessionsRefill, SESSION_REFILL_WITHIN_MS, setPaneLoginReaderForTests, importsLeftOutOf /* kosmos#8142 */, channelCardFor /* kosmos#9087 */, readPaneLogin /* kosmos#9038 */, panesWithCommands /* kosmos#8719 */, boardTmux /* kosmos#8719 */, isClaudeCommand /* kosmos#8719 */, paneLook /* kosmos#8640 */, paneFolders /* kosmos#8640 */, paneFoldersAsync /* kosmos#8644 */, setPaneFolderSource /* kosmos#8640, tests */, setWin32FolderSource /* kosmos#8640 Windows */, readWin32ProcessFolders, win32PathsIn, win32ReadText, win32LongForm, win32Powershell, twinSessions /* #8321 */, tailBytes /* #8293 */, oneStepOf /* kosmos#8286 */, neverTurnedOf /* #7786 */, olderCodeFields /* kosmos#10375 */, reportsMissingOf /* kosmos#9422 */, reportsOffFields /* kosmos#10422 */, lostReportsCard /* kosmos#9539 */, cmdFromPsComm, logLoginAdvReads, modelInEarlierSession, splitModelReading,
  backgroundShellsIn, backgroundShellsOf /* kosmos#8846 */, backgroundTasksIn, backgroundTasksOf, footerReadIn /* kosmos#11999 */, composerText, promptText /* kosmos#10797 */, unsentInputOf, deliveryStallOf, restartedOf /* kosmos#8979 */, unsentSweep, setAnsiCapture, resetUnsentForTests, UNSENT_SHOW_MS,   // #6249
  BACKGROUND_AGENT_WAIT,   // kosmos#10775: its test checks it matches what the old two-run form matched
  trimEndFrame,   // kosmos#10775: its test checks it cuts what `[\s│]+$` cut
  autoCompactSeenForTests: () => autoCompactSeen,   // kosmos#11873
  limitFor,   // kosmos#6051: the product shots read a Claude model's memory limit from here, not a typed copy
  waitingSinceFrom,   // kosmos#5942: a card's waitingSince from the self-report's askedAt (#5943)
  screenWaitStartFrom, screenWaitStart,   // kosmos#11534: a screen-read question's start, from the transcript
  waitingTotal,   // #3996: the Dock badge's number
  waitingBadgeOn, // #4025: the switch for it
  /* #1500: exported so discover.foundCodex can honour the same refusal.
     The Codex walk reaches ~/.codex without ever calling configRoots. */
  sandboxIsInconsistent,
  NO_READING,
  sessionStartedAtFromTmux, transcriptForSession, setSessionSource,
  identityFromText, configRoots, transcriptCwd,
  swarmField,   // #3564: exported so the meter's owner test is tested through the real folder search
  paneAccountRead, countAgents, needsPerson, projectsUnreadTotal, snapshot, snapshotUnheld, setCaptureAsync, paneRoster, paneRosterAsync, sessionStartedAtFromTmuxAsync, sessionStartsAsync, readPanes, isParseable, classify, isNamedOurs,
  /* #3532: exported so the pane-filter + advisory wiring is testable with injected deps. */
  computeLoginAdvisories,
  computeClientUpdates,
  computeAccountDrifts,   // kosmos#11388
  safeAccountDrifts,
  setAccountDriftSeamsForTests: (seams) => { accountDriftSeams = seams || null; accountDriftLaunch.clear(); accountDriftLook.clear(); },
  paneReadOfPs,
  envSeenInPs,
  warmPaneLeaderPid,
  paneCcdWarmForTests: () => paneCcdWarm,
  notePaneReadForTests: notePaneRead,   // kosmos#11388: the held path's writer of the warm map's whole reading
  setClientUpdateSeamsForTests: (seams) => { clientUpdateSeams = seams || null; clientUpdateWarm.clear(); clientUpdateReads = new Set(); clientUpdateStarts = { key: '', at: -Infinity, map: null }; },
  readWithStart,
  startsOfPids,
  rank, paneOrder, modelDisplayName, readGeminiSession, readIdentity, transcriptFor, readCodexContext, readCodexSession, codexAnswerTo, claudeAccountDirOf, ownsFor,
  codexLastCompletionAt,
  // #3296 observability follow-on: the Gemini completion-time helper (wired into
  // snapshot's GOOGLE observation arm; exported for the direct-caller/test path).
  geminiLastCompletionAt,
  // #3296: the Gemini context-ring reader (wired into snapshot's context ring).
  readGeminiContext,
  // #3391 observability follow-on: the Grok completion-time helper (wired into snapshot's
  // XAI observation arm; exported for the direct-caller/test path).
  grokLastCompletionAt,
  // #3391: the Grok context-ring reader (wired into snapshot's context ring).
  readGrokContext,
  readAgyContext,
  assumedGeminiWindow,
  /* ⚠️ Exported so the ROUTE can say what tmux said. The alternative is a
     second caller of `list-panes` asking the same question a second time,
     which would report a different moment from the one that failed. */
  lastLookProblem,
  isAgentPane, isAgentSession, isFleetSession, parsePanes, onePanePerSession,
  setPaneSource, setPaneCapture, stateIsRemembered, setCreatedSource, createdKeys, createdKeysStrict, tmuxSaidNoServer, lookProblemFor, homeAsTilde /* kosmos#9343, tests */,
  // #2955: the version-wall switch, and its test seams (excused by name in engine.reachable.test.js).
  _tmuxPanesStepsForTests: tmuxPanesSteps,   // #6190: lets a test interleave another look between two steps
  tmuxRepick, tmuxPanes, launcherTmux, readerTmux, attachTmux, ownTmux, setOwnTmux: (p) => { TMUX_OWN_SEAM = p; }, setTmuxCandidates: (c) => { TMUX_CANDIDATES_SEAM = c; TMUX_REPICK_MISSED_AT = 0; TMUX_LAST_SEARCH = 'none'; }, setLauncherTmux: (v) => { TMUX_LAUNCHER_SEAM = v; TMUX_SWITCHED_TO = null; TMUX_LAST_SEARCH = 'none'; TMUX_READ_BY = null; }, shDetail,
  /* #188's third verb: one state from two witnesses. Exported so the suite
     can pin every precedence rule without standing up a fleet. */
  reconcileReport, codexFailedTurnReport /* kosmos#9880 */, codexFailedTurnOf /* kosmos#9880 */, waitClearedOf, WAIT_CLEARED_SHOW_MS, limitResetAt, limitResetTimeOnlyAt, claudeLimitUntil, noteLimitRows, limitFirstSeenOf, limitCaptureSweep, resetLimitFirstSeenForTests, retireResetLimits, turnDoneAt, claudeLimitMenuUp, providerLimitReport, quotaPauseUntil, quotaResetOf, QUOTA_REPORT_PREFIX, QUOTA_RESUME_WINDOW_MS, REPORT_WORKING_DECAY_MS, liveAuthForAuthFailed, claudeSignedOutConfirmed, codexLiveAuthFor,
  freshestActivity, activeWhileWaitingFrom, authErrorLineCount,
  PANE_FORMAT, PANE_COLUMNS, STATE, CONFIDENCE, CONTEXT_LIMITS,
  /* ⚠️ EXPORTED for the restart-survival repair, which has to put the model an
     agent LAST RAN AS into a job that never recorded a choice. Exported rather
     than copied for the reason `countAgents` is: a private second reader of a
     transcript is the most-shipped defect in this codebase, and the two would
     disagree the first time the synthetic-row rule below moves. */
  readModel,
  paneSessionReadAsync, conversationReplied, rootFromPsEnv, // kosmos#9965
  // ⚠️ EXPORTED so `engine/chat.js` can show the person the part of the screen
  // that produced the NEEDS_YOU verdict. It is exported rather than copied for
  // the reason `countAgents` is: a private second copy is two derivations of
  // one question, this codebase's worst habit, and the copy would drift the
  // first time a marker is added here. The card that says "Needs you" and the
  // thread that shows the question must never be able to disagree.
  NEEDS_YOU_MARKERS,
  CODEX_NEEDS_YOU_MARKERS, CODEX_LIMIT_MARKERS, geminiQuotaReading, geminiStopKey, capturePane,   // #4004: chat re-reads a pane before a key
  geminiAskReading, geminiAskEnded,   // kosmos#10792
  grokAskReading,   // kosmos#10791
  geminiQuestionReading,   // #4034: chat finds Gemini's question box for the agent page
  ALL_NEEDS_YOU_MARKERS,
  /* #2456: the placeholder `because` string, so the routes can tell a real
     reported question from the board's generic "asking" and never render the
     placeholder as if the agent had said it. */
  claudeAskCut /* kosmos#10763: engine/permgrow.js */, CLAUDE_SCROLL_HINT /* kosmos#8952 slice (d): chat.permissionAnswerable */, ASKING_GENERIC, APPROVAL_WAITING, SELF_EXPIRING_DECLINE /* kosmos#9001 */, claudeSelfExpiringPrompt /* kosmos#9001 */, selfExpiringCommand /* kosmos#9001 */, selfExpiringCutTail /* kosmos#9001 1b */, awaitingApprovalOf, askingQuestionOf /* kosmos#11183 */, safeguardsMenuAt, claudeWindowCols, claudeQuestionMenu, claudeAskMultiWhere /* kosmos#10769: chat.answerQuestionMenu */, claudeQuestionMenuUp, claudeJoinRows, claudePermissionPromptKind, claudePermissionPrompt, claudeAnswerableMenu, claudeSafeguardsMenuUp,
  trustPrompt,
  consentPrompt,
  startupDialogIn, startupMenuIn, withoutUnsentText, screenTail, stripEscapes, AUTOCOMPACT_BECAUSE, CLOUD_MEMORY_BECAUSE /* kosmos#11698 */, captureAnsi, panePid, setPanePidRead, captureAnsiAsync, panePidAsync /* kosmos#9984 */, drawsOptionMenu, CONSENT_PROMPT_GENERIC_BECAUSE,   // kosmos#9948
  isTrustDialogEvidence,
  importsDialogIn, IMPORTS_BECAUSE,
  TRUST_DIALOG_SENTENCE,
  codexHookReview, // #4589
  codexHookTrustedTable, codexHookSummary, codexHookMenuKeys, codexHookScreenExact, // #4607
  isCodexHookEvidence,
  CODEX_HOOK_DIALOG_SENTENCE,
  CODEX_HOOK_LIST_SENTENCE, // #4607
  codexHookPageOpen, codexHookPageWords, CODEX_HOOK_PAGE_SENTENCE, CODEX_HOOK_PAGE_WAITS_SENTENCE, // kosmos#10790
  CODEX_STARTING_SENTENCE,
  CODEX_UNSEEN_SENTENCE,
  SELECTOR_GLYPHS,
  isCodexCommand,
  readableModelId, // #4416
  isAntigravityCommand, // #3568
  antigravityQueued, // #5187
  isGrokCommand, // #3953
  /* #570: exported so the two job gates can be asserted for BOTH platforms from
     either one. They read `create.hasJob`/`create.jobMissing`, which used to be
     a plist stat -- the reason a freshly made Windows agent was told it was
     "made before Kosmos recorded this". */
  notYetStarted, neverRecorded,
};

if (require.main === module) {
  process.stdout.write(JSON.stringify(snapshot(), null, 2) + '\n');
}
