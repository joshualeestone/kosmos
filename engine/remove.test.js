'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');

// ⚠️ SANDBOX BEFORE REQUIRING, all four roots. This module STOPS agents, and on
// the machine it was written on the board includes the ones the operator is
// talking to. An unsandboxed run does not litter anything — it takes somebody's
// project manager off the air.
//
// `AGENT_WORKFORCE_DATA` matters twice: `create` installs the shared supervisor
// under it, and this module keeps its removed-list there.
const SANDBOX = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'remove-test-'));
process.env.AGENT_WORKFORCE_WORKERS = nodePath.join(SANDBOX, 'workers');
// ⚠️ AND THE CONFIG ROOT. `createAgent` now answers Claude Code's trust
// question for the folder it makes, which is a write into ~/.claude.json. A
// blind review measured the cost of leaving this out: 93 entries for temp
// directories, in the operator's own live config, from this suite alone.
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = nodePath.join(SANDBOX, 'claude.json');
// kosmos#10803: the bypass consent's settings file too, or create aims it at this computer's own ~/.claude/settings.json.
process.env.AGENT_WORKFORCE_CLAUDE_SETTINGS = nodePath.join(SANDBOX, 'claude-settings.json');
process.env.AGENT_WORKFORCE_LAUNCH = nodePath.join(SANDBOX, 'LaunchAgents');
process.env.AGENT_WORKFORCE_DATA = nodePath.join(SANDBOX, 'support');
process.on('exit', () => {
  try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ }
});

function caseInsensitiveFS() {
  const probe = nodePath.join(SANDBOX, 'CaseProbe');
  try { fs.mkdirSync(probe, { recursive: true }); } catch { /* exists */ }
  const ci = fs.existsSync(nodePath.join(SANDBOX, 'caseprobe'));
  try { fs.rmSync(probe, { recursive: true, force: true }); } catch { /* best effort */ }
  return ci;
}

const remove = require('./remove');
process.env.AGENT_WORKFORCE_RELAUNCH_RETRY_MS = '0';   // #4006: no real wait before the second try, in tests
const create = require('./create');
const status = require('./status');
/* #2615: the shared, both-directions-tested comment stripper (#1080), so the
   source-shape arms below judge CODE rather than the prose describing it. */
const { codeOnly } = require('../test-support/code-only');
const disruption = require('./disruption');
const fleet = require('../test-support/fleet');

/* ── #570: this suite describes a Mac, from either kind of box ───────────────
 *
 * 🛑 WHY THIS BLOCK EXISTS. Everything below asserts a launchd + tmux world:
 * plists on disk, `launchctl bootout`, `tmux kill-session`. That is the world
 * `remove.js` has to get right, and none of these assertions is being softened.
 * What was wrong is that the FIXTURE read the host — `/bin/echo` for both
 * binaries, and `process.platform` for every dispatch — so a Windows box could
 * not build the world the assertions are about and 49 of 61 tests failed for a
 * reason that had nothing to do with removal. `remove.win32-job-570.test.js`
 * had to pin the win32 arms separately because of it.
 *
 * 🔑 THE FIX IS INJECTION, NOT SKIPPING, which is this lane's standing answer:
 * the platform is stated (`MAC`) instead of inherited, and the two binaries are
 * whatever the HOST can actually stat and run. On a Mac both values are exactly
 * what they were, so the suite is byte-equivalent there; on Windows the same
 * launchd/tmux assertions now run, driven rather than skipped.
 *
 * ⚠️ FORWARD SLASHES IN THE WINDOWS PATH ON PURPOSE. `create.unusablePath`
 * rejects a backslash when the job platform is darwin, so a native
 * `C:\Windows\...` would be refused as an injection attempt by the very arm we
 * are trying to exercise. The path only has to be a real, runnable file — it is
 * never spawned, because `create.setRunner` is stubbed for every fixture.
 */
/* 📌 AND EVERY createAgent BELOW HAS TO STATE IT. Two of the three did not, and
   on a Windows host they therefore inherited win32 and ran the real substrate --
   which, until 7c-2, "succeeded" by spawning `cmd /c start` on a stand-in binary
   and never checking that an agent came out of it. The moment the win32 create
   started verifying its own result, those two went red: the fixture had been
   asserting a launchd world through the Windows arm, and getting away with it
   because the Windows arm did not look. Named here because a THIRD such call is
   the easy mistake, and it fails in a way that reads as a product bug. */
const MAC = 'darwin';
const HOST_BIN = process.platform === 'win32' ? 'C:/Windows/System32/cmd.exe' : '/bin/echo';
const BINS = { claudeBin: HOST_BIN, tmuxBin: HOST_BIN };

/* ⚠️ `process.getuid` DOES NOT EXIST ON WIN32, and the darwin arm of `jobOps`
   builds a `gui/<uid>/...` label out of it. Stub it for the whole file rather
   than skipping the tests that reach it — same trade `remove.win32-job-570.test.js`
   makes in its darwin control arm, and for the same reason: a Mac assertion that
   disappears on half the fleet is how every defect in this lane survived. The
   value is arbitrary; only the label's shape is ever asserted. */
if (typeof process.getuid !== 'function') process.getuid = () => 501;

/**
 * The module's platform-taking entry points, with the platform already stated.
 *
 * ⚠️ EVERY ONE OF THESE ALREADY TOOK A PLATFORM — `remove.js` was built that way
 * so its win32 branch could be asserted from a Mac. The suite simply never
 * passed one, which left it reading `process.platform` and therefore Mac-only.
 * Going through `mac.*` is what makes each call site say which world it means.
 */
const mac = {
  remove: (name, opts) => remove.remove(name, { platform: MAC, ...opts }),
  restore: (name, opts) => remove.restore(name, { platform: MAC, ...opts }),
  restart: (name, cause, opts) => remove.restart(name, cause, { platform: MAC, ...opts }),
  restartAsync: (name, cause, opts) => remove.restartAsync(name, cause, { platform: MAC, ...opts }),   // #6173
  plan: (name) => remove.plan(name, MAC),
  jobFor: (name) => remove.jobFor(name, MAC),
};

// Arm dry-run at load, before any test can run.
remove.setRunner(null);
create.setRunner(null);

/**
 * A launchd and tmux world, described rather than assumed.
 *
 * ⚠️ Every command's answer is stated, because the module reads exit codes and
 * treats "already gone" differently from "it failed". A recorder that answered
 * everything with success would describe a world that cannot occur.
 */
/**
 * ⚠️ TWO INDEPENDENT KNOBS, and collapsing them into one made a whole guard
 * untestable.
 *
 * `killWorks` used to control BOTH the kill's exit code and the look-again's
 * answer, so the only two worlds it could describe were "kill succeeded and the
 * session is gone" and "kill failed". The case the look-again exists for --
 * **the kill reported success and the session is still there** -- could not be
 * expressed at all: with `killWorks: false` the caller short-circuits on the
 * kill's own exit code one line earlier, so the `has-session` arm never ran.
 * Proven by collapsing that arm to a constant, with nothing failing.
 *
 * That is the arm that stops a removal being reported over a live agent, which
 * is the single worst thing this module can do.
 */
function world({ killWorks = true, sessionSurvives = false } = {}) {
  const calls = [];
  remove.setRunner((file, args) => {
    calls.push([file, args]);
    const cmd = args && args[0];
    // ⚠️ `has-session` here is the LOOK-AGAIN after the kill, and only that.
    // Whether a session exists at all is answered by the ROSTER, through
    // `status.setPaneSource` — the module asks the board which pane is this
    // agent rather than asking tmux twice. An earlier version of this helper
    // modelled a pre-kill probe that does not exist, so the first answer landed
    // on the post-kill check and every removal read as "still running".
    //
    // Exit 1 from `has-session` means "no such session", i.e. the kill worked.
    // Exit 0 means it is still there.
    if (cmd === 'has-session') {
      return sessionSurvives ? { ok: true, stdout: '' } : { ok: false, code: 1 };
    }
    if (cmd === 'kill-session') return killWorks ? { ok: true, stdout: '' } : { ok: false, code: 2 };
    return { ok: true, stdout: '' };
  });
  return calls;
}

/** An agent that really exists in the sandbox, made the way the product makes them. */
function madeAgent(name) {
  create.setRunner(() => ({ ok: true, stdout: '' }));
  create.setDryRun(false);
  status.setPaneSource(() => '');
  /* #570: the same statement the removals make. Without it `createAgent` takes
     its win32 arm on a Windows box -- which registers a Scheduled Task and
     writes no plist, so every assertion below about the job file would be about
     a world the fixture never built. */
  const r = create.createAgent({ ...BINS, name, role: 'pm', platform: MAC });
  assert.equal(r.outcome, create.OUTCOME.CREATED, `fixture ${name} was not created: ${r.because}`);
  create.setRunner(null);
  /* #1794: leave an EMPTY board armed, not null. Resetting to null pointed the
     next paneRoster read at a live tmux, which throws on a boardless CI runner,
     so a plan/remove after madeAgent failed with "could not check which agent".
     A freshly made fixture is never actually running, so an empty board gives
     the same answer the live board did on a dev machine -- now hermetically. */
  status.setPaneSource(() => '');
  return name;
}

/** An agent another tool created: a worker folder and a `com.<name>.discord` job. */
function foreignAgent(name) {
  fs.mkdirSync(create.workerDir(name), { recursive: true });
  fs.writeFileSync(nodePath.join(create.workerDir(name), 'CLAUDE.md'), `You are **${name}**.\n`, 'utf8');
  const dir = nodePath.dirname(create.plistPath(name));
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(nodePath.join(dir, `com.${name}.discord.plist`), '<plist/>', 'utf8');
  return name;
}

/** The board sees this agent running in this session. */
function boardShows(name, session) {
  const claim = session.endsWith('-discord') ? '' : name;
  status.setPaneSource(() => fleet.line({ session, claim, title: '✳ Claude Code' }));
}

/* ── #570: a removed list that cannot be written, from either kind of box ─────
 *
 * 🛑 `fs.chmodSync(dir, 0o500)` IS A NO-OP ON WINDOWS. Node documents chmod
 * there as toggling the read-only bit on FILES only; a directory's write access
 * is an ACL, which chmod does not touch. So the five fixtures below built a
 * perfectly writable directory, the write they exist to fail succeeded, and the
 * tests failed on their own controls -- loudly, which is the one good thing
 * about how they were written.
 *
 * ⚠️ THE SUBSTITUTE HAS TO BLOCK THE MODULE'S REAL WRITE, NOT A NEIGHBOURING
 * ONE. `writeRemoved` does not write `removed.json` directly: it writes a
 * sibling temp and renames, because a half-written list read as "nothing is
 * removed" would put every stopped agent back on screen. Blocking the final
 * path would therefore block nothing. Putting a DIRECTORY at the temp path
 * makes the write throw EISDIR -- on the exact call the containment is around,
 * and while the list itself stays readable, which is the whole distinction
 * these tests draw against the read-refusal path.
 *
 * 📌 IT COUPLES TO writeRemoved's TEMP NAME SHAPE (#5434 slice 17: securewrite's `.kosmos-` temp), and that is the safe direction: if
 * the scheme changes, the block stops blocking, and `assertBlocked` -- which
 * probes the module's own path rather than a stand-in -- goes red rather than
 * silently passing. The old `probe.tmp` control could not have said that.
 *
 * 🔑 POSIX KEEPS chmod. The Mac's behaviour here is not being re-derived on a
 * box that cannot run it; the mode bits stay exactly what they were, and only
 * the arm that never worked is new.
 */
const WIN32 = process.platform === 'win32';
function blockListWrites() {
  const dir = nodePath.dirname(remove.REMOVED_FILE);
  fs.mkdirSync(dir, { recursive: true });
  // The temp `writeRemoved` writes beside the list before renaming it into place. #5434 slice 17: it is now
  // securewrite's unique `<list>.kosmos-<pid>-...tmp` (store.saveFlushed), so no directory can be planted at it in
  // advance. On Windows the block is the module's own temp-name SHAPE refused at open, with EISDIR as the planted
  // directory used to give; the probe below goes through the same shape, so a scheme change still turns it red.
  const moduleTmpPrefix = `${remove.REMOVED_FILE}.kosmos-`;
  const probe = `${moduleTmpPrefix}${process.pid}-probe.tmp`;
  const realOpen = fs.openSync;
  if (WIN32) {
    fs.openSync = (p, ...rest) => {
      if (String(p).startsWith(moduleTmpPrefix)) { const e = new Error("EISDIR: illegal operation on a directory, open '" + p + "'"); e.code = 'EISDIR'; throw e; }
      return realOpen.call(fs, p, ...rest);
    };
  } else fs.chmodSync(dir, 0o500);   // r-x: readable, not writable
  return {
    /* ⚠️ CONTROL: the write really is impossible. On a machine running as root
       chmod 500 does not deny the owner, and on either host a fixture that fails
       to fail is how the previous version of this looked like coverage. */
    assertBlocked() {
      assert.throws(() => { const fd = fs.openSync(probe, 'wx'); fs.closeSync(fd); fs.rmSync(probe, { force: true }); },
        'the removed list is still writable, so the containment is never tested');
    },
    undo() {
      if (WIN32) fs.openSync = realOpen;
      else fs.chmodSync(dir, 0o700);
      fs.rmSync(remove.REMOVED_FILE, { force: true });
    },
  };
}

/* And the other half: a list that is THERE and cannot be READ, which is a
 * different refusal (`readRemovedForWrite` returns UNREADABLE rather than []).
 * `chmodSync(file, 0o000)` does deny reads on POSIX; on Windows the read-only
 * bit is all chmod can set and reading stays allowed, so the file is moved aside
 * and a directory left in its place -- readFileSync then throws EISDIR, which is
 * the same "there is a file here and I could not read it" the module branches on.
 * The content is restored byte-for-byte because the caller asserts on it after. */
function blockListRead() {
  const file = remove.REMOVED_FILE;
  const aside = `${file}.aside`;
  if (WIN32) {
    fs.renameSync(file, aside);
    fs.mkdirSync(file);
  } else {
    fs.chmodSync(file, 0o000);
  }
  return {
    undo() {
      if (WIN32) { fs.rmSync(file, { recursive: true, force: true }); fs.renameSync(aside, file); }
      else fs.chmodSync(file, 0o600);
    },
  };
}

/* #1794: default every test to an empty, readable board through BOTH existing
   seams -- the roster (setPaneSource) AND the pane-text capture (setPaneCapture).
   status.js:1229 documents that the source seam alone is not enough: capturePane
   shells out to a live tmux, which throws on a boardless CI runner, so a test
   that classifies an agent fails even with a synthetic roster. An empty readable
   board is the right default here; the tests that need a populated or throwing
   board set their own seams in-body (running after this), and the afterEach resets.
   #7000: and the session list (setSessionSource). A restart tells the agent its community block, which read when
   its session started from a real `tmux list-sessions` (5 s timeout, a failed read not cached); since kosmos#6183 that
   write asks for no staleness, so the seam is kept for any other session read. On a Mac with a
   live board that tmux can be slow, and the #4964 tests that bound a restart's time then measured tmux, not the
   restart: 5651 ms in a full Mortals run, and which test paid depended on order (a 2 s cache). */
test.beforeEach(() => {
  status.setPaneSource(() => '');
  status.setPaneCapture(() => '');
  status.setSessionSource(() => '');
});
test.afterEach(() => {
  remove.setRunner(null);
  create.setRunner(null);
  status.setPaneSource(null);
  status.setPaneCapture(null);
  status.setSessionSource(null);
  try { fs.rmSync(remove.REMOVED_FILE, { force: true }); } catch { /* best effort */ }
});

// ─────────────────────────────────────────────────────────────────────────────
// Remove is not delete
// ─────────────────────────────────────────────────────────────────────────────

test('removing an agent deletes nothing at all', () => {
  // ⚠️ THE RULE THE WHOLE MODULE IS SHAPED BY. Remove means: stop it, do not let
  // it come back, take it off the board. The folder, the instructions somebody
  // wrote, the log — none of it is touched, which is what makes the action
  // reversible and the confirmation light rather than frightening.
  const name = madeAgent('keeps-everything');
  const folderBefore = fs.readdirSync(create.workerDir(name)).sort();
  const instructions = fs.readFileSync(create.instructionFile(name), 'utf8');

  boardShows(name, name);
  world();
  remove.setDryRun(false);
  const r = mac.remove(name);

  assert.equal(r.outcome, remove.OUTCOME.REMOVED, r.because);
  assert.deepEqual(fs.readdirSync(create.workerDir(name)).sort(), folderBefore,
    'removing an agent changed what is in its folder');
  assert.equal(fs.readFileSync(create.instructionFile(name), 'utf8'), instructions,
    'the instructions somebody wrote were altered by a removal');
  assert.ok(fs.existsSync(create.plistPath(name)),
    'the startup job file was deleted, which makes restoring it guesswork');
  assert.match(r.because, /still on your computer/);
});

// ─────────────────────────────────────────────────────────────────────────────
// It manages the whole fleet, not only what it made
// ─────────────────────────────────────────────────────────────────────────────

test('an agent another tool created can be removed, and ITS job is the one stopped', () => {
  // ⚠️ Reversed from an earlier design that refused these. Kosmos manages a
  // fleet; a fleet agent it cannot manage is a hole rather than a safeguard.
  // What it must not do is destroy anything of theirs — so the job is DISABLED,
  // never deleted, and the exact label is recorded so Restore can undo it.
  const name = foreignAgent('legacy-bot');
  boardShows(name, `${name}-discord`);
  const calls = world();
  remove.setDryRun(false);

  const r = mac.remove(name);
  assert.equal(r.outcome, remove.OUTCOME.REMOVED, r.because);

  const disable = calls.find(([, a]) => a && a[0] === 'disable');
  assert.ok(disable, 'nothing was disabled, so it comes back at the next login');
  assert.match(disable[1][1], /com\.legacy-bot\.discord$/,
    'it disabled the wrong job — ours rather than the one that actually starts this agent');
  assert.ok(fs.existsSync(nodePath.join(nodePath.dirname(create.plistPath(name)), `com.${name}.discord.plist`)),
    "another tool's job file was deleted rather than disabled");

  // The kill targets the session the BOARD ties to this agent, which for a
  // legacy agent is the `-discord` one and not the bare name.
  const kill = calls.find(([, a]) => a && a[0] === 'kill-session');
  assert.ok(kill, 'the session was never ended');
  assert.equal(kill[1][2], `=${name}-discord`,
    'it killed the wrong session, or fell back to the board name');
});

test('the job label is recorded at removal, so restoring cannot guess wrong', () => {
  const name = foreignAgent('recorded-label');
  boardShows(name, `${name}-discord`);
  world();
  remove.setDryRun(false);
  mac.remove(name);

  const [record] = remove.removedAgents().filter((r) => r.name === name);
  assert.ok(record, 'nothing was recorded, so the agent is stopped and invisible with no way back');
  assert.equal(record.label, `com.${name}.discord`, 'the recorded label is not the one that was disabled');
  assert.equal(record.ours, false, 'a foreign agent was recorded as one of ours');
  assert.ok(record.removedAt, 'no time was recorded, so the removed list cannot be ordered');
});

test('#4475: a removal ends the agent in the history sendertoken.revoke keeps, and a restore does not erase it', () => {
  const sendertoken = require('./sendertoken');
  const name = foreignAgent('history-kept');
  boardShows(name, `${name}-discord`);
  const before = new Date(Date.now() - 1000).toISOString();
  assert.equal(sendertoken.endedSince([name], before), false, 'CONTROL: the history already named it before any removal');
  world();
  remove.setDryRun(false);
  assert.equal(mac.remove(name).outcome, remove.OUTCOME.REMOVED);
  assert.equal(sendertoken.endedSince([name], before), true, 'the removal was not added to the history');
  assert.equal(sendertoken.endedSince([name], new Date(Date.now() + 60000).toISOString()), false, 'a removal was read as later than it was');
  world();
  remove.setDryRun(false);
  assert.equal(mac.restore(name).outcome, remove.OUTCOME.RESTORED);
  assert.equal(sendertoken.endedSince([name], before), true, 'the restore erased the history, so ownership would come back');
  assert.equal(sendertoken.endedSince([], before), null, 'asked about no name at all, it answered "nothing ended" instead of refusing');
});

test('#5957 slice 3: a removal takes the agent\'s last report with it, so a recreate never says "has not run"', () => {
  const liveness = require('./liveness');
  const name = foreignAgent('lastreport');
  boardShows(name, `${name}-discord`);
  world();
  remove.setDryRun(false);
  liveness.seen(name, new Date(Date.now() - 40 * 86400000).toISOString());
  assert.equal(liveness.read(name).found, true, 'precondition: a report is on file');
  assert.equal(mac.remove(name).outcome, remove.OUTCOME.REMOVED);
  assert.equal(liveness.read(name).found, false, 'the last report outlived the removal');
});

/* kosmos#8916 item 4: and the .changes sidecar beside its seen copy (the hash and number of what Kosmos last wrote to its
   changes file), so a recreate of the name starts at Notice 1. */
test('kosmos#8916: a removal takes the changes-file sidecar with it', () => {
  const ir = require('./instructionreread');
  const name = foreignAgent('sidecar');
  boardShows(name, `${name}-discord`);
  world();
  remove.setDryRun(false);
  // The sidecar sits beside the seen copy, under the same hashed name (instructionreread.bodyFile).
  assert.equal(ir.remember(name, '# You are ' + name + '\n'), true, 'precondition: no seen copy was kept');
  const seenDir = nodePath.join(require('./store').ROOT, 'instruction-reread-seen');
  const copy = fs.readdirSync(seenDir).find((n) => n.startsWith(name + '-') && n.endsWith('.md'));
  assert.ok(copy, 'precondition: the seen copy is not where the sidecar is kept beside');
  const sidecar = nodePath.join(seenDir, copy.replace(/\.md$/, '.changes'));
  fs.writeFileSync(sidecar, 'abc\n3\n');
  assert.equal(fs.existsSync(sidecar), true, 'precondition: a sidecar is on file');
  assert.equal(mac.remove(name).outcome, remove.OUTCOME.REMOVED);
  assert.equal(fs.existsSync(sidecar), false, 'the changes-file sidecar outlived the removal');
});

// ─────────────────────────────────────────────────────────────────────────────
// The round trip
// ─────────────────────────────────────────────────────────────────────────────

test('restore re-enables exactly the job that was disabled, and puts the agent back', () => {
  // ⚠️ "Reversible by design" is only true if the implementation reverses. This
  // is the assertion that makes the claim honest, and it matters most for an
  // agent another tool created, where getting it wrong leaves somebody's real
  // bot disabled with no sign of why.
  const name = foreignAgent('round-trip');
  boardShows(name, `${name}-discord`);
  world();
  remove.setDryRun(false);
  assert.equal(mac.remove(name).outcome, remove.OUTCOME.REMOVED);
  assert.equal(remove.isRemoved(name), true, 'it was not recorded as removed');

  const back = world();
  remove.setDryRun(false);
  const r = mac.restore(name);

  assert.equal(r.outcome, remove.OUTCOME.RESTORED, r.because);
  assert.equal(remove.isRemoved(name), false, 'it is still hidden after being restored');
  const enable = back.find(([, a]) => a && a[0] === 'enable');
  assert.ok(enable, 'nothing was re-enabled, so it stays disabled at the next login');
  assert.match(enable[1][1], /com\.round-trip\.discord$/, 'it re-enabled the wrong job');
  assert.ok(back.some(([, a]) => a && a[0] === 'bootstrap'),
    'the job was enabled but never started, so the agent does not come back until a reboot');
});

test('restoring something that was never removed is refused', () => {
  const r = mac.restore('never-removed');
  assert.equal(r.outcome, remove.OUTCOME.REFUSED);
  assert.match(r.because, /not on the removed list/);
});

test('a removed agent is refused a second removal, and says why', () => {
  const name = madeAgent('twice-removed');
  boardShows(name, name);
  world();
  remove.setDryRun(false);
  assert.equal(mac.remove(name).outcome, remove.OUTCOME.REMOVED);

  const again = mac.plan(name);
  assert.equal(again.ok, false);
  assert.match(again.because, /already been removed/);
});

// ─────────────────────────────────────────────────────────────────────────────
// What the person is asked
// ─────────────────────────────────────────────────────────────────────────────

test('the confirmation names the agent, and answers the only fear it should', () => {
  // ⚠️ NOT a list of consequences. An earlier version enumerated the job, the
  // session and the startup entry; every line of that describes our
  // implementation rather than their decision.
  //
  // ⚠️ And it NAMES the agent, because this board includes the ones the operator
  // is talking to. An unnamed "are you sure?" is the same dialog for a demo
  // agent and for their project manager.
  const name = madeAgent('asked-about');
  const p = mac.plan(name);

  assert.equal(p.ok, true, p.because);
  assert.match(p.question, new RegExp(`remove ${name} from Kosmos`),
    'the question does not name the agent, so every agent gets the same dialog');
  assert.match(p.reassurance, /will not be deleted/,
    'the one thing a person might fear is not answered');
  assert.ok(!/startup job|tmux|session|launchd/i.test(`${p.question} ${p.reassurance}`),
    'the confirmation describes our implementation rather than their decision');
});

// ─────────────────────────────────────────────────────────────────────────────
// Failing honestly
// ─────────────────────────────────────────────────────────────────────────────

test('a job that will not stop leaves everything alone', () => {
  const name = madeAgent('wont-stop');
  boardShows(name, name);
  const calls = [];
  remove.setRunner((file, args) => {
    calls.push([file, args]);
    if (args && args[0] === 'disable') return { ok: false, code: 1 };
    return { ok: true, stdout: '' };
  });
  remove.setDryRun(false);

  const r = mac.remove(name);
  assert.equal(r.outcome, remove.OUTCOME.PARTIAL, 'a job that could not be stopped was reported as removed');
  assert.match(r.because, /Nothing has changed/);
  assert.ok(!calls.some(([, a]) => a && a[0] === 'kill-session'),
    'it ended the session anyway, which KeepAlive would immediately undo');
  assert.equal(remove.isRemoved(name), false,
    'it was hidden from the board while still running and still able to restart');
});

test('a tmux we cannot ask stops the removal, rather than reading as "nothing is running"', () => {
  // ⚠️ THE INVERSION THIS CODEBASE IS WRITTEN AGAINST, in the one place that
  // stops things. "Nothing running", "not this agent's session" and "we could
  // not ask" are three different answers; treating the third as the first
  // reports a removal over an agent that is still going.
  const name = madeAgent('tmux-missing');
  status.setPaneSource(() => { throw new Error('tmux is not where we thought'); });
  const calls = world();
  remove.setDryRun(false);

  /**
   * ⚠️ REFUSED OUTRIGHT NOW, and NOTHING RAN — which is stronger than the
   * partial this used to assert.
   *
   * "I could not check which agent this name refers to" is not permission to
   * disable a launchd job. The tie is asked before the first command rather
   * than after `disable` and `bootout`, so an unaskable tmux costs the person a
   * retry instead of leaving an agent half-removed.
   */
  const r = mac.remove(name);
  assert.equal(r.outcome, remove.OUTCOME.REFUSED, 'a removal ran commands without knowing whose name it was acting on');
  assert.match(r.because, /could not check which agent/);
  assert.match(r.because, /Try again in a moment/, 'it does not tell them this is retryable');
  assert.deepEqual(calls, [], 'it disabled or stopped something while unable to say what');
  assert.equal(remove.isRemoved(name), false, 'it recorded a removal it never performed');

  // THE CONTROL: "nothing is running" IS an answer, and proceeds.
  status.setPaneSource(() => '');
  remove.setRunner(() => ({ ok: true, stdout: '' }));
  remove.setDryRun(false);
  assert.equal(mac.remove(name).outcome, remove.OUTCOME.REMOVED,
    'an agent that is not running cannot be removed at all');
});

test('a session that survives the kill is not reported as removed', () => {
  const name = madeAgent('survives');
  boardShows(name, name);
  world({ killWorks: false });
  remove.setDryRun(false);

  const r = mac.remove(name);
  assert.equal(r.outcome, remove.OUTCOME.PARTIAL, 'a surviving session was reported as removed');
  assert.match(r.because, /still going/);
  assert.equal(remove.isHidden(name), false, 'it was taken off the board while still running');
  assert.equal(remove.isRemoved(name), true,
    'the agent is stopped from restarting with no way to undo it');
});

test('a session the board does not tie to this agent is left alone', () => {
  // Owning the job is a fact about disk. It does not say the session holding
  // that name right now is this agent, and `bin/agent-supervisor.sh` already
  // refuses to touch a session it cannot tie to us.
  const name = madeAgent('name-taken');
  status.setPaneSource(() => fleet.line({ session: name, claim: 'somebody-else', title: '✳ Claude Code' }));
  const calls = world();
  remove.setDryRun(false);

  /**
   * ⚠️ AND THE JOB IS NOT TOUCHED EITHER, which is the half that used to be
   * missing.
   *
   * Leaving the session alone was always right. But the tie was not consulted
   * until AFTER `disable` and `bootout`, so this case still disabled a launchd
   * job on the strength of a name that the board itself would not vouch for.
   * On this fleet that is not theoretical: with the real `claudebot-discord`
   * down and a bystander's `tmux new -s claudebot` up, the untied card offers a
   * live Remove button and `jobFor('claudebot')` resolves to the REAL agent's
   * plist. The gate now runs before the first command.
   */
  const r = mac.remove(name);
  assert.deepEqual(calls, [],
    'it disabled, stopped or killed something on the strength of a name the board will not vouch for');

  assert.equal(r.outcome, remove.OUTCOME.REFUSED, r.because);
  assert.match(r.because, /cannot confirm it is this agent/,
    'the reason does not say WHY it refused, so it reads as an unexplained failure');
  assert.match(r.because, /stop the wrong thing/,
    'it does not say what the refusal is protecting them from');
  assert.equal(remove.isRemoved(name), false, 'it recorded a removal it never performed');
});

test('#2651: a user-FORCED remove of an untied card clears the card and STILL leaves the session alone', () => {
  // The residual/auto-imported card case (a teammate's session on a shared Mac):
  // the default refusal is right, but the person must be able to clear it off
  // their board. `force` records the removal (hides the card) and revokes any
  // token, and touches NO tmux/launchd -- so the untied session keeps running.
  const name = madeAgent('force-untied');
  status.setPaneSource(() => fleet.line({ session: name, claim: 'somebody-else', title: '✳ Claude Code' }));
  const calls = world();
  remove.setDryRun(false);

  // Default (no force) is unchanged: refused, nothing touched, not recorded.
  const refused = mac.remove(name);
  assert.equal(refused.outcome, remove.OUTCOME.REFUSED, refused.because);
  assert.equal(remove.isRemoved(name), false, 'the default refusal recorded a removal');
  assert.deepEqual(calls, [], 'the default refusal disabled/stopped/killed something');

  // force:true clears the CARD (recorded/hidden) and STILL runs no commands.
  const forced = mac.remove(name, { force: true });
  assert.equal(forced.outcome, remove.OUTCOME.REMOVED, forced.because);
  assert.equal(remove.isRemoved(name), true, 'the forced clear did not record the removal');
  /* 🛑 THE POINT OF THE FEATURE: the card must actually LEAVE the board, which
     is a different question from being on the removed list. The record carries
     stopped:false (the session genuinely is not stopped), and isHidden's old
     `stopped !== false` test read that as "keep the card", so the clear recorded
     a removal that never hid anything -- the card sat on the board forever. This
     asserts board-visibility, not just list-membership. */
  assert.equal(remove.isHidden(name), true,
    'the forced clear recorded a removal but the card is STILL on the board (stopped:false was read as visible)');
  assert.match(forced.because, /left its terminal session running/i,
    'it did not tell the person the session was left running');
  assert.deepEqual(calls, [],
    'the forced clear DISABLED, STOPPED or KILLED something -- it must ONLY record/hide the card, never touch the untied session');
});

test('#2651: force is INERT on a refusal that is not the untied case (it can never hide the wrong thing)', () => {
  // The "we could not check which agent" refusal is NOT untied, so force must
  // not reach it: the card stays, nothing is recorded, nothing runs.
  const name = madeAgent('force-inert');
  status.setPaneSource(() => { throw new Error('tmux is not where we thought'); });
  const calls = world();
  remove.setDryRun(false);

  const r = mac.remove(name, { force: true });
  assert.equal(r.outcome, remove.OUTCOME.REFUSED, 'force overrode a refusal that is not the untied case');
  assert.match(r.because, /could not check which agent/);
  assert.equal(remove.isRemoved(name), false, 'force hid a card on a refusal that was not untied');
  assert.deepEqual(calls, [], 'force ran commands on a non-untied refusal');
});

test('#2651: force is INERT on a NOT-THERE refusal (nothing to clear -> nothing recorded, nothing run)', () => {
  // A name that was never an agent: exists() is false, so plan() refuses with
  // "cannot find an agent". intent.ok is false and intent.untied is unset, so
  // force has nothing to clear -- it must record no removal and run no command.
  const calls = world();
  remove.setDryRun(false);

  const r = mac.remove('ghost-forced', { force: true });
  assert.equal(r.outcome, remove.OUTCOME.REFUSED, 'force cleared a card for a name that was never an agent');
  assert.match(r.because, /cannot find an agent/);
  assert.equal(remove.isRemoved('ghost-forced'), false, 'force filed a removal record for a non-existent agent');
  assert.deepEqual(calls, [], 'force ran commands on a not-there refusal');
});

test('#2651: force NEVER stops a session -- on a now-TIED agent (an untied->tied race between offer and click) it still clears the card and leaves the session running', () => {
  // The override is offered on a GET plan() and acted on later on the DELETE. If
  // the session becomes TIED in that window, plan() now returns ok:true -- and
  // the old structure fell through to the normal STOPPING removal, silently
  // turning the button's promise ("leaves the terminal session running") into a
  // kill. force must clear the CARD and leave the session alone whether the
  // agent is untied or (now) tied: it stops nothing, ever.
  const name = madeAgent('force-raced-tied');
  boardShows(name, name);   // claim === name -> isNamedOurs, so plan() returns ok (tied)
  const calls = world();
  remove.setDryRun(false);

  // Precondition: this agent is TIED/removable, so the race case is exercised.
  assert.equal(mac.plan(name).ok, true, 'the fixture is not tied, so this does not test the race');

  const forced = mac.remove(name, { force: true });
  assert.equal(forced.outcome, remove.OUTCOME.REMOVED, forced.because);
  assert.equal(remove.isHidden(name), true, 'the forced clear did not take the card off the board');
  const rec = remove.removedAgents().find((x) => x.name === create.cleanName(name));
  assert.equal(rec && rec.leftRunningByChoice, true,
    'a forced clear of a tied agent must take the leave-running path, not the normal stop path');
  assert.deepEqual(calls, [],
    'force STOPPED/DISABLED/KILLED a tied session -- it must NEVER stop anything, tied or untied');
  assert.doesNotMatch(forced.because, /cannot confirm it is this agent/i,
    'the now-tied message must not claim Kosmos cannot confirm the agent -- by now it can');
  assert.match(forced.because, /left its terminal session running/i,
    'it did not tell the person the session was left running');
});

test('the untied check is still made at the session step, for a roster that changes mid-removal', () => {
  /**
   * ⚠️ THE GATE IS NOT A REPLACEMENT FOR THE LATER CHECK, and this pins the
   * later one so nobody deletes it as unreachable.
   *
   * `plan` asks the tie before the first command; `sessionFor` asks again
   * before the kill. Between them the roster can change — somebody opens a
   * session under this name in the second it takes launchctl to answer — and
   * the kill is the irreversible half. Two asks, deliberately.
   */
  const name = madeAgent('roster-moved');
  let asked = 0;
  status.setPaneSource(() => {
    asked += 1;
    // Tied when `plan` looks, untied by the time the session is about to be
    // ended. `world()` is installed after this, so the count starts at the
    // plan's own lookup.
    return asked <= 1
      ? fleet.line({ session: name, claim: name, title: '✳ Claude Code' })
      : fleet.line({ session: name, claim: 'somebody-else', title: '✳ Claude Code' });
  });
  const calls = world();
  remove.setDryRun(false);

  const r = mac.remove(name);
  assert.ok(asked > 1, 'the roster was only consulted once, so the second check does not exist');
  assert.ok(!calls.some(([, a]) => a && a[0] === 'kill-session'),
    'it killed a session that stopped being this agent between the two checks');
  assert.equal(r.outcome, remove.OUTCOME.PARTIAL, r.because);
  assert.match(r.because, /cannot confirm it is this agent/,
    'the untied partial no longer says why it left the session alone');
});

test('dry-run cannot be left without a runner, and is not the default', () => {
  remove.setRunner(null);
  assert.throws(() => remove.setDryRun(false), /refusing to leave dry-run/);
  remove.setRunner(() => ({ ok: true, stdout: '' }));
  remove.setDryRun(false);
  assert.equal(remove.DRY_RUN, false);
  remove.setRunner(null);
  assert.equal(remove.DRY_RUN, true, 'clearing the runner left the real one armed');

  // ⚠️ And the module does NOT start in dry-run. Defaulting it on made the
  // server silently do nothing while reporting success — an invisible default,
  // not a safe one. Asked of a fresh process, because this file arms it at load.
  const { execFileSync } = require('node:child_process');
  const out = execFileSync(process.execPath, ['-e', "console.log(require('./engine/remove').DRY_RUN)"],
    { cwd: nodePath.join(__dirname, '..'), encoding: 'utf8', env: { ...process.env, AGENT_WORKFORCE_DRY_RUN: '' } });
  assert.equal(out.trim(), 'false', 'the module starts inert, so the product removes nothing and says it did');
});

test('a name that could escape a path is refused before anything runs', () => {
  const calls = [];
  remove.setRunner((f, a) => { calls.push([f, a]); return { ok: true, stdout: '' }; });
  remove.setDryRun(false);
  for (const [bad, why] of [
    ['', /no name to look up/],
    ['../../etc', /not a name we can act on safely/],
    ['a/b', /not a name we can act on safely/],
    ['..', /not a name we can act on safely/],
    ['-rf', /not a name we can act on safely/],
    ['x'.repeat(400), /too long/],
  ]) {
    const r = mac.remove(bad);
    assert.equal(r.outcome, remove.OUTCOME.REFUSED, `'${bad}' was accepted`);
    // ⚠️ The REASON, not just the enum: every one of these would also be refused
    // for having no job, so asserting the outcome alone leaves the name rule
    // free to be deleted.
    assert.match(r.because, why, `'${bad}' was refused for the wrong reason`);
  }
  assert.equal(calls.length, 0, 'a refused name still ran a command');
});

test('a session the product did not name is still removable', () => {
  /**
   * ⚠️ THE OTHER HALF, and without it the test above passes against a rule that
   * refuses everything.
   *
   * Removal acts on names nobody chose: the roster admits any tmux session
   * running Claude. Running those through the CREATION rule refused `Notes`,
   * `orch.main`, a default session called `0`, and anything capitalised —
   * printing "use lower case, so the name is the same everywhere it appears"
   * under "Remove this agent", about an agent nobody is naming. The README
   * promises the opposite: the board shows every agent on this machine and
   * managing the ones you already have is the point.
   */
  for (const odd of ['Notes', 'orch.main', '0', 'UPPER', 'has space']) {
    fs.mkdirSync(create.workerDir(odd), { recursive: true });
    fs.writeFileSync(nodePath.join(create.workerDir(odd), 'CLAUDE.md'), `You are **${odd}**.\n`, 'utf8');
    status.setPaneSource(() => fleet.line({ session: odd, claim: odd, title: '✳ Claude Code' }));
    const ask = mac.plan(odd);
    assert.equal(ask.ok, true, `'${odd}' cannot be removed: ${ask.because}`);
    assert.match(ask.question, new RegExp(odd.replace('.', '\\.')), `'${odd}' is not named in its own confirmation`);
  }
});

test('an unreadable removed-list hides nothing, rather than hiding everything', () => {
  // A list we cannot read must not become a board that hides agents for reasons
  // nobody can inspect. The honest answer to "which agents are removed" when
  // the record is unreadable is "none that we can tell you about".
  fs.mkdirSync(nodePath.dirname(remove.REMOVED_FILE), { recursive: true });
  fs.writeFileSync(remove.REMOVED_FILE, 'not json at all', 'utf8');
  assert.deepEqual(remove.removedAgents(), []);
  assert.equal(remove.isRemoved('anything'), false);
});

test('a name that was never an agent cannot be removed', () => {
  /**
   * ⚠️ THE RECORD OUTLIVES THE MISTAKE, which is what makes this worth
   * refusing rather than allowing harmlessly.
   *
   * Any name at all used to produce a completed removal: no folder, no job,
   * nothing running, and a record written anyway. Nothing prunes that record
   * and the board FILTERS on it — so a name removed by mistake, or typed into
   * the address bar, silently hid a real agent created under that name later,
   * showing no card and nothing on screen to explain where it went.
   */
  status.setPaneSource(() => '');
  const p = mac.plan('never-existed');
  assert.equal(p.ok, false, 'a name with no folder, no job and no session was offered a removal');
  assert.match(p.because, /cannot find an agent/);

  world();
  remove.setDryRun(false);
  const r = mac.remove('never-existed');
  assert.equal(r.outcome, remove.OUTCOME.REFUSED, r.because);
  assert.ok(!remove.removedAgents().some((x) => x.name === 'never-existed'),
    'a name that was never an agent is now on the removed list, where it will hide a real one later');

  // ⚠️ THE CONTROL. A real agent must still pass the same gate, or this test
  // would be satisfied by a guard that refuses everything.
  const real = madeAgent('really-here');
  assert.equal(mac.plan(real).ok, true, 'the guard refuses agents that do exist');
});

test('a half-removed agent is recoverable, retryable, and still visible', () => {
  /**
   * ⚠️ THE STATE WITH NO WAY OUT, which is what this test exists to prevent.
   *
   * When the job is disabled but the session survives, three things all have to
   * be true at once, and each was false at some point in this feature's life:
   *
   *   it is RECORDED   — or there is no Restore button, and the only route back
   *                      is the manual launchctl recipe;
   *   it is VISIBLE    — or a possibly-running agent has been hidden, which is
   *                      the one thing this board must never do;
   *   it is RETRYABLE  — or the person is looking at an agent that did not stop,
   *                      under a button answering "it has already been removed".
   */
  const name = madeAgent('stuck-halfway');
  boardShows(name, name);
  world({ killWorks: false });
  remove.setDryRun(false);

  const first = mac.remove(name);
  assert.equal(first.outcome, remove.OUTCOME.PARTIAL, first.because);
  assert.equal(remove.isRemoved(name), true, 'not recorded: there is no way to put it back');
  assert.equal(remove.isHidden(name), false, 'hidden while it may still be running');
  assert.match(first.because, /put it back from the removed list/,
    'nothing tells the person there is a way back');

  // RETRYABLE: the same removal, offered again rather than refused.
  const again = mac.plan(name);
  assert.equal(again.ok, true, 'a half-removed agent cannot be removed again, so it is stuck: ' + again.because);

  // And when the kill works the second time, it completes and goes.
  world({ killWorks: true });
  remove.setDryRun(false);
  const second = mac.remove(name);
  assert.equal(second.outcome, remove.OUTCOME.REMOVED, second.because);
  assert.equal(remove.isHidden(name), true, 'a completed retry still leaves it on the board');

  // ⚠️ AND RESTORE WORKS FROM THE HALF STATE TOO — the record was written by
  // the partial, so this is the path a person actually reaches from that row.
  const back = mac.restore(name);
  assert.equal(back.outcome, remove.OUTCOME.RESTORED, back.because);
  assert.equal(remove.isRemoved(name), false, 'restoring left the record behind');
});

test('a removed name cannot be created into invisibility', () => {
  /**
   * ⚠️ THE TRAP WITH NO TELL, which is why this is refused rather than allowed.
   *
   * The board hides removed agents BY NAME, nothing prunes the list, and a
   * removal deletes nothing — so creating a fresh agent under a removed name
   * used to succeed and then be filtered off the board on every poll. No card,
   * no error, nothing on screen to explain it. Somebody hitting that has no
   * route to the answer at all.
   */
  const name = madeAgent('reused-name');
  boardShows(name, name);
  world();
  remove.setDryRun(false);
  assert.equal(mac.remove(name).outcome, remove.OUTCOME.REMOVED);
  assert.equal(remove.isHidden(name), true, 'the fixture is not hidden, so nothing below can fail');

  create.setRunner(() => ({ ok: true, stdout: '' }));
  create.setDryRun(false);
  status.setPaneSource(() => '');
  try {
    const again = create.createAgent({ ...BINS, name, role: 'pm', platform: MAC });
    assert.equal(again.outcome, create.OUTCOME.REFUSED,
      'a new agent was created under a removed name, so it exists and the board will never show it');
    assert.match(again.because, /removed list/,
      'the refusal does not mention the removed list, so the person cannot act on it');
    assert.match(again.because, /Show removed agents/,
      'it refuses without pointing at Restore, which is what they almost certainly want');
  } finally {
    create.setRunner(null);
    status.setPaneSource(null);
  }

  // ⚠️ THE CONTROL. Putting it back frees the name, or this refusal would be a
  // permanent tax on every name ever removed.
  assert.equal(mac.restore(name).outcome, remove.OUTCOME.RESTORED);
  create.setRunner(() => ({ ok: true, stdout: '' }));
  create.setDryRun(false);
  status.setPaneSource(() => '');
  try {
    const after = create.createAgent({ ...BINS, name: 'reused-name-2', role: 'pm', platform: MAC });
    assert.equal(after.outcome, create.OUTCOME.CREATED, after.because);
  } finally {
    create.setRunner(null);
    status.setPaneSource(null);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// Act on the session name, SPEAK the display name
//
// ⚠️ These two names are the same string for every agent Kosmos creates -- the
// only kind most of the fixtures above use -- and differ for exactly the
// pre-existing agents this feature was rebuilt to support. On the real fleet
// the pair is `claudebot` / `Splinter`. The split has now produced a defect
// pointing EACH way: the board once filtered on the display name while a
// removal recorded the session name, and later the confirmation asked about the
// session name on a screen showing the display name. Every test below uses a
// fixture where the two genuinely differ, because one where they agree passes
// against code that has the rule backwards.
// ─────────────────────────────────────────────────────────────────────────────

/** A pre-existing agent whose card says one thing and whose session says another. */
function twoNamedAgent(session, shown) {
  foreignAgent(session);
  fs.writeFileSync(
    nodePath.join(create.workerDir(session), 'CLAUDE.md'),
    `You are **${shown}**, a project manager.\n`,
    'utf8',
  );
  return session;
}

test('every sentence about a removal speaks the name on the card, not the one on the machine', () => {
  const name = twoNamedAgent('spoken-session', 'Spoken');
  // ⚠️ THE CONTROL: prove the fixture actually has two different names before
  // asserting anything about which one is used. Without this the whole test
  // passes against an agent whose names agree, which is every other fixture here.
  assert.equal(status.readIdentity(name).displayName, 'Spoken', 'the fixture does not have two names');
  assert.notEqual(status.readIdentity(name).displayName, name);

  boardShows(name, `${name}-discord`);
  world();
  remove.setDryRun(false);

  const ask = mac.plan(name);
  assert.match(ask.question, /Spoken/, 'the question does not use the name on the card');
  assert.doesNotMatch(ask.question, /spoken-session/, 'the question uses the machine name');
  assert.equal(ask.label, 'Spoken', 'the buttons have nothing to name the agent with');
  assert.equal(ask.name, 'spoken-session', 'the machine name did not reach the field the removal acts on');

  const gone = mac.remove(name);
  assert.equal(gone.outcome, remove.OUTCOME.REMOVED, gone.because);
  // ⚠️ The ANSWER, not just the question. This is the half that was missed: the
  // confirmation said "Remove Spoken" and the outcome came back about
  // `spoken-session`, so one dialog showed two names for one agent.
  assert.match(gone.because, /Spoken/, 'the outcome message uses the machine name');
  assert.doesNotMatch(gone.because, /spoken-session/, 'the outcome message uses the machine name');

  // ⚠️ And the record carries it, so the removed LIST can show a recognisable
  // row. That list is the one screen where the agent has no card to read it off.
  const rec = remove.removedAgents().find((r) => r.name === name);
  assert.equal(rec.shownAs, 'Spoken', 'the removed list has nothing recognisable to show');
  assert.equal(rec.name, 'spoken-session', 'the record lost the name Restore has to act on');

  const back = mac.restore(name);
  assert.equal(back.outcome, remove.OUTCOME.RESTORED, back.because);
  assert.match(back.because, /Spoken/, 'the restore message uses the machine name');
  assert.doesNotMatch(back.because, /spoken-session/, 'the restore message uses the machine name');
});

test('a removed agent is still named recognisably after its instruction file changes', () => {
  // ⚠️ Why `shownAs` is CAPTURED at removal rather than re-derived when the list
  // is drawn. The agent is off the board for as long as somebody leaves it
  // there, and its folder stays editable the whole time -- so re-deriving would
  // silently rename the row, or fall back to the machine name, in exactly the
  // situation where the person is trying to recognise something they removed.
  const name = twoNamedAgent('drifted-session', 'Drifted');
  boardShows(name, `${name}-discord`);
  world();
  remove.setDryRun(false);
  assert.equal(mac.remove(name).outcome, remove.OUTCOME.REMOVED);

  fs.writeFileSync(nodePath.join(create.workerDir(name), 'CLAUDE.md'), 'no name line at all\n', 'utf8');
  assert.equal(status.readIdentity(name).displayName, name,
    'the control failed: re-deriving still finds the old name, so this test proves nothing');

  const rec = remove.removedAgents().find((r) => r.name === name);
  assert.equal(rec.shownAs, 'Drifted', 'the row would now show a name the person never saw');
});

// ─────────────────────────────────────────────────────────────────────────────
// The paths that leave an agent stopped
// ─────────────────────────────────────────────────────────────────────────────

test('a removed list that cannot be written reports a partial rather than crashing', () => {
  /**
   * ⚠️ THE ONE STATE WITH NO WAY BACK, reached by an exception rather than by a
   * decision. By the time the record is written the job is already disabled and
   * booted out, so a throw escaping here leaves the agent stopped, disabled and
   * on no removed list: no Restore button, and the only route back is the
   * manual launchctl recipe this product exists to spare people.
   *
   * ⚠️ IT HAS TO BE A **PARTIAL** PATH, and the first version of this test was
   * not. It removed cleanly, so the only `recordRemoval` it reached was the one
   * already inside `step()` -- which catches throws by construction. The test
   * passed identically with the fix reverted: it proved that `step` works,
   * which nobody doubted, while the four calls the fix is about sit OUTSIDE it.
   * Caught by reverting the fix and watching nothing fail.
   *
   * So: `bootout` refuses. That is the earliest partial, it is reached with the
   * job already disabled, and its `recordRemoval` is one of the bare four.
   */
  const name = madeAgent('unwritable-record');
  boardShows(name, name);
  remove.setRunner((file, args) => (args && args[0] === 'bootout'
    ? { ok: false, code: 2 }
    : { ok: true, stdout: '' }));
  remove.setDryRun(false);

  /**
   * ⚠️ THIS FIXTURE EXERCISES THE **READ** REFUSAL, not the write. A directory
   * where the file goes makes `readFileSync` throw EISDIR, so
   * `readRemovedForWrite` answers UNREADABLE and the write is never attempted.
   * That is worth pinning on its own -- refusing beats overwriting every other
   * agent's record -- but the docblock here used to claim it covered the throw
   * containment around `writeRemoved`, and it did not. The test below this one
   * does.
   */
  fs.rmSync(remove.REMOVED_FILE, { force: true });
  fs.mkdirSync(remove.REMOVED_FILE, { recursive: true });
  try {
    // ⚠️ CONTROL: prove the read really is impossible before believing the
    // outcome. A misjudged fixture makes a crashing path look handled.
    assert.throws(() => fs.readFileSync(remove.REMOVED_FILE, 'utf8'),
      'the fixture did not actually block the read, so this proves nothing');

    const gone = mac.remove(name);
    assert.equal(gone.outcome, remove.OUTCOME.PARTIAL,
      'an unwritable removed list crashed the removal instead of reporting it');

    // ⚠️ And it must NOT promise a Restore button that will not be there. A
    // contained failure still telling somebody to "put it back from the removed
    // list" is the same lie in a quieter voice.
    assert.doesNotMatch(gone.because, /put it back from the removed list/,
      'it sends them to a list that has no row for this agent');
    assert.match(gone.because, /will not appear there/,
      'it does not say the agent is missing from the removed list');
    assert.match(gone.because, /com\.kosmos\.agent\.unwritable-record/,
      'it does not name the startup job, which is the only remaining way back');
  } finally {
    fs.rmSync(remove.REMOVED_FILE, { recursive: true, force: true });
  }
});

test('a partial that DID record still points at the removed list', () => {
  // ⚠️ The control for the test above. "It does not promise Restore" passes
  // just as well against code that never promises it, so the ordinary partial
  // has to be shown still saying the helpful thing.
  const name = madeAgent('recorded-partial');
  boardShows(name, name);
  remove.setRunner((file, args) => (args && args[0] === 'bootout'
    ? { ok: false, code: 2 }
    : { ok: true, stdout: '' }));
  remove.setDryRun(false);

  const gone = mac.remove(name);
  assert.equal(gone.outcome, remove.OUTCOME.PARTIAL);
  assert.match(gone.because, /put it back from the removed list/,
    'an ordinary partial stopped telling people how to undo it');
  assert.equal(remove.isRemoved(name), true, 'the partial was not recorded at all');
  assert.equal(remove.removedAgents().find((r) => r.name === name).stopped, false,
    'a half-removed agent was recorded as stopped, which takes a possibly-running agent off the board');
});

// ─────────────────────────────────────────────────────────────────────────────
// Restore, on the paths that are not the happy one
//
// Restore is what makes a single light confirmation honest, so its failures
// matter more than most. Only its success and its refusal were covered.
// ─────────────────────────────────────────────────────────────────────────────

test('restore says so when the startup file has gone, rather than claiming it started it', () => {
  // Somebody deleted the plist by hand while the agent was off the board. The
  // `enable` still stands, so their own tooling can start it -- but bootstrap
  // has nothing to load, and saying "it is back" would assert something nobody
  // checked.
  const name = foreignAgent('plist-vanished');
  boardShows(name, `${name}-discord`);
  world();
  remove.setDryRun(false);
  assert.equal(mac.remove(name).outcome, remove.OUTCOME.REMOVED);

  const plist = remove.removedAgents().find((r) => r.name === name).plist;
  assert.ok(fs.existsSync(plist), 'the control failed: the fixture never had a plist to delete');
  fs.rmSync(plist, { force: true });

  const calls = world();
  remove.setDryRun(false);
  const r = mac.restore(name);

  assert.equal(r.outcome, remove.OUTCOME.RESTORED, r.because);
  assert.ok(calls.some(([, a]) => a && a[0] === 'enable'),
    'it did not re-enable the job, which is the half that still works');
  assert.ok(!calls.some(([, a]) => a && a[0] === 'bootstrap'),
    'it tried to load a startup file that is not there');
  /**
   * ⚠️ AND THE SENTENCE, which is what this test was missing. Asserting the
   * outcome and the absent `bootstrap` passed against a message reading
   * "<name> is back on the board and set to start again" -- an assertion that
   * launchd will start something it has nothing to load. The behaviour was
   * right and the words were wrong, and only the words reach the person.
   */
  assert.match(r.because, /will not start on its own/,
    'it promises the agent is set to start again when there is no file left to start it');
  assert.doesNotMatch(r.because, /set to start again\./,
    'it still claims the startup job will bring the agent back');
});

/* #2609: the launch file names the agent's account dir by absolute path
   (CLAUDE_CONFIG_DIR). Delete that account after the agent is removed -- which
   #2570 turned into one guided click -- and Restore used to re-enable a launchd
   job pointing at a directory that is gone (the #1659 "blank agent" state), with
   nothing checking. `restoreInner` now REFUSES that case with an actionable
   sentence, and -- crucially -- runs NOTHING, so the job is not re-pointed at a
   deleted dir. Fixtures build a plist that names the account dir (madeAgent is a
   default-account agent with no configDir, foreignAgent writes a stub plist, so
   neither exercises this on its own). */
function acctAgent(name) {
  foreignAgent(name);
  // Under SANDBOX (not os.tmpdir) so it is co-located with the test's other
  // sandbox files; the CONTROL leaves it in place, so this keeps the leak inside
  // the test's own tree rather than scattering one /tmp dir per run.
  const acctDir = fs.mkdtempSync(nodePath.join(SANDBOX, 'kosmos-acct-2609-'));
  fs.writeFileSync(create.plistPath(name),
    create.plistFor(name, BINS.claudeBin, BINS.tmuxBin, null, acctDir, 'claude'), 'utf8');
  /* MAC, like every act in this file: readJob follows the platform, so on a Windows
     host an uninjected read asks Task Scheduler instead of this plist. */
  assert.equal(create.readJob(name, undefined, MAC).configDir, acctDir,
    'the fixture plist must name the account dir, or this tests the wrong thing');
  return acctDir;
}

test('#2609 restore REFUSES when the account directory the agent ran on is gone, and runs nothing', () => {
  const name = 'acct-deleted';
  const acctDir = acctAgent(name);
  boardShows(name, `${name}-discord`);
  world();
  remove.setDryRun(false);
  assert.equal(mac.remove(name).outcome, remove.OUTCOME.REMOVED);

  // The account is deleted while the agent is off the board (#2570's delete-for-good).
  fs.rmSync(acctDir, { recursive: true, force: true });
  assert.ok(!fs.existsSync(acctDir), 'control: the account dir must actually be gone');

  const calls = world();
  remove.setDryRun(false);
  const r = mac.restore(name);

  assert.equal(r.outcome, remove.OUTCOME.REFUSED, r.because);
  assert.match(r.because, /folder is gone/, 'the refusal must name the gone-account cause');
  assert.match(r.because, /Add that account back under the same name first/,
    'the refusal must say what makes it work, not just that it failed');
  // ⚠️ THE STRONGER HALF: nothing ran. A re-enable here re-points a launchd job at a
  // deleted directory -- the #1659 blank-agent state this refusal exists to prevent.
  assert.ok(!calls.some(([, a]) => a && a[0] === 'enable'),
    'it re-enabled a job pointing at a deleted account instead of refusing');
  assert.equal(remove.isRemoved(name), true, 'a refused restore must leave it on the removed list');
});

/* ─────────────────────────────────────────────────────────────────────────────
 * #2615: the predicate the SCREEN reads is the predicate the REFUSAL uses.
 *
 * #2609 kept this test inline in restoreInner, which was right while the
 * refusal was its only consumer. The removed-list now needs the same answer
 * BEFORE the click, to grey the Restore control out, and a browser cannot stat
 * a filesystem. The tempting shape was four lines of readJob + existsSync
 * copied into the route; these arms exist because that copy would have been
 * green on the day it was written and is the thing that drifts.
 *
 * ⭐ Each arm below is one of #2609's OWN scope bullets, turned from a comment
 * into an assertion. A scope stated only in prose is a scope nobody can see
 * break, and widening this predicate is the specific way this card could make
 * things worse: a control greyed out where the engine would have said YES is
 * worse than the click-then-refuse it replaces, because it looks like a
 * decision rather than a bug and nobody reports it.
 * ───────────────────────────────────────────────────────────────────────────*/
test('#2615 the exported predicate and the refusal agree, both ways', () => {
  const name = 'pred-gone';
  const acctDir = acctAgent(name);
  boardShows(name, `${name}-discord`);
  world();
  remove.setDryRun(false);
  assert.equal(mac.remove(name).outcome, remove.OUTCOME.REMOVED);

  /* 🛑 MEASURED IN BOTH STATES, AND THE FIRST VERSION OF THIS ARM WAS A
     TAUTOLOGY. It ended by comparing `!!pred(...)` against
     `r.outcome === REFUSED` after two preceding asserts had already pinned both
     sides to `true`, so no mutation could red it that did not already red one
     of those. `true === true` proves nothing about a relationship.
     ⇒ Each state is measured independently, then the PAIR is compared. A change
     that breaks the correspondence in either direction reds this. */
  const observe = () => {
    const blocked = remove.restoreBlockedByMissingAccountDir(name, 'darwin');
    world();
    remove.setDryRun(false);
    const refused = mac.restore(name).outcome === remove.OUTCOME.REFUSED;
    return { blocked: !!blocked, refused, dir: blocked };
  };

  const present = observe();
  assert.equal(present.blocked, false, 'the predicate blocks while the account dir still exists');
  assert.equal(present.refused, false, 'the refusal fired while the account dir still exists');

  // Put it back on the removed list so the second observation restores again.
  world();
  remove.setDryRun(false);
  assert.equal(mac.remove(name).outcome, remove.OUTCOME.REMOVED);
  fs.rmSync(acctDir, { recursive: true, force: true });
  assert.ok(!fs.existsSync(acctDir), 'control: the account dir must actually be gone');

  const gone = observe();
  assert.equal(gone.dir, acctDir, 'the predicate does not name the gone account dir');
  assert.equal(gone.refused, true, 'the refusal did not fire on a gone account dir');

  /* The correspondence itself, across two INDEPENDENTLY measured states. */
  assert.deepEqual([present.blocked, gone.blocked], [present.refused, gone.refused],
    'the predicate and the refusal disagree in at least one state, so the unavailable control and '
    + 'the engine answer have drifted');
});

/* 🛑 THE REFUSAL READS THE EXPORT, ASSERTED ON THE SOURCE, because nothing
 * behavioural can see this. Re-inlining a byte-identical `readJob` + `existsSync`
 * copy in `restoreInner` leaves every behavioural arm in this file green: the two
 * would agree perfectly on the day the copy was written, which is exactly when
 * they always agree. The drift is the whole risk and it is invisible to outcomes.
 *
 * ⚠️ A SOURCE-SHAPE ASSERTION IS A WEAKER INSTRUMENT THAN IT LOOKS, and the file
 * already says so about its siblings: it pins the shape, not the behaviour, and a
 * rewrite that keeps the shape and loses the meaning passes. It is here because
 * the alternative was a comment claiming a guarantee the suite did not have,
 * which is worse: that comment is now this test.
 * 📌 The honest scope: this catches a SECOND COPY appearing, which is the
 * observed failure mode on this codebase. It does not catch the exported
 * function being changed to do something else, which the behavioural arms above
 * do catch.
 */
test('#2615 restore() calls the exported predicate rather than carrying its own copy', () => {
  const src = fs.readFileSync(nodePath.join(__dirname, 'remove.js'), 'utf8');
  const at = src.indexOf('function restoreInner(');
  assert.notEqual(at, -1, 'restoreInner is gone; re-anchor this test');
  let d = 0; let i = src.indexOf('{', at); let end = -1;
  for (let j = i; j < src.length; j += 1) {
    if (src[j] === '{') d += 1;
    else if (src[j] === '}') { d -= 1; if (d === 0) { end = j + 1; break; } }
  }
  /* 🛑 COMMENTS STRIPPED FIRST, AND BOTH ARMS NEEDED IT FOR OPPOSITE REASONS.
     `restoreInner` carries a prose block that NAMES the mechanism, so the raw
     text was the wrong subject for either assertion:
       - the doesNotMatch arm was anchored ENTIRELY on prose. Measured: the only
         `readJob(` left in this function is inside that comment (0 occurrences
         in code), so a purely cosmetic edit to that sentence, in this file's own
         explanatory style, flips it red on unchanged behaviour. That is the
         "guard reds on something other than the regression it claims to catch"
         shape, and it costs a real investigation.
       - the match arm is the DANGEROUS direction: a comment mentioning the
         exported name would satisfy it while the code beneath inlined a copy.
         It happens to be honest today (1 occurrence, in code) and nothing kept
         it that way.
     🔑 `codeOnly` is the SHARED, both-directions-tested stripper (#1080), not a
     local regex. Writing a second one here would be the exact defect this test
     exists to prevent, committed inside the test that prevents it. */
  const body = codeOnly(src.slice(at, end));
  assert.match(body, /restoreBlockedByMissingAccountDir\(/,
    'restoreInner no longer calls the exported predicate, so the screen and the refusal are two '
    + 'implementations of one fact and will drift');
  /* CONTROL that this can FAIL: the same body must NOT contain the inlined
     shape. Without this the assertion above is satisfied by a body that both
     calls the export AND keeps a copy, which is the realistic way a copy comes
     back (added beside the call, not instead of it). */
  assert.doesNotMatch(body, /readJob\([^)]*\)[\s\S]{0,200}?existsSync\(/,
    'restoreInner carries an inlined readJob + existsSync copy again, beside or instead of the '
    + 'exported predicate');
});

test('#2615 SCOPE: a default-account agent is never blocked (configDir is null)', () => {
  /* madeAgent is a default-account agent: no CLAUDE_CONFIG_DIR in its plist, so
     readJob gives configDir null and ~/.claude always exists. Greying its
     Restore out would disable a control that works. */
  const name = 'pred-default';
  madeAgent(name);
  assert.equal(create.readJob(name) && create.readJob(name).configDir, null,
    'the fixture must have no configDir, or this arm tests the wrong thing');
  assert.equal(remove.restoreBlockedByMissingAccountDir(name, 'darwin'), null,
    'a default-account agent was blocked, so a working Restore is greyed out');
});

test('#2615 SCOPE: win32 is never blocked, and that is a KNOWN GAP not a pass', () => {
  /* The account dir rides the launchd plist and a win32 agent has none, so this
     cannot fire there. #2609 named it as a follow-up and it is still open: a
     Windows agent whose account was deleted restores unchecked.
     ⚠️ This arm pins the CURRENT behaviour so the gap is visible in the suite
     rather than only in a comment. It is not an assertion that the behaviour is
     right. Whoever closes the win32 half should expect to change this line. */
  const name = 'pred-win32';
  const acctDir = acctAgent(name);
  fs.rmSync(acctDir, { recursive: true, force: true });
  assert.equal(remove.restoreBlockedByMissingAccountDir(name, 'darwin'), acctDir,
    'control: on darwin this same agent IS blocked, or the win32 arm below proves nothing');
  assert.equal(remove.restoreBlockedByMissingAccountDir(name, 'win32'), null,
    'win32 now blocks; if that is deliberate, this arm and #2609 follow-up need updating together');
});

test('#2615 SCOPE: a gone plist is the plistGone case, not this one', () => {
  /* readJob returns null with no plist, so this predicate must stay silent and
     leave that case to the separate startableGone reporting. */
  const name = 'pred-noplist';
  const acctDir = acctAgent(name);
  fs.rmSync(acctDir, { recursive: true, force: true });
  assert.equal(remove.restoreBlockedByMissingAccountDir(name, 'darwin'), acctDir,
    'control: with the plist present this agent IS blocked');
  fs.rmSync(create.plistPath(name), { force: true });
  assert.equal(remove.restoreBlockedByMissingAccountDir(name, 'darwin'), null,
    'a missing plist was reported as a gone account folder, which is a different cause');
});

test('#2609 CONTROL: restore proceeds normally when the account directory still EXISTS', () => {
  // The check must not over-refuse: a removed agent whose account is still there
  // restores exactly as before. This is what makes the REFUSE above mean something.
  const name = 'acct-present';
  acctAgent(name);   // acctDir left in place
  boardShows(name, `${name}-discord`);
  world();
  remove.setDryRun(false);
  assert.equal(mac.remove(name).outcome, remove.OUTCOME.REMOVED);

  const calls = world();
  remove.setDryRun(false);
  const r = mac.restore(name);

  assert.equal(r.outcome, remove.OUTCOME.RESTORED, r.because);
  assert.ok(calls.some(([, a]) => a && a[0] === 'enable'),
    'the present-account restore must actually re-enable the job (the check must not fire)');
});

test('a job that will not re-enable is reported, not reported as restored', () => {
  const name = madeAgent('stuck-enable');
  boardShows(name, name);
  world();
  remove.setDryRun(false);
  assert.equal(mac.remove(name).outcome, remove.OUTCOME.REMOVED);

  // launchctl refuses the enable. The record still has to come off the list --
  // leaving it would hide an agent nobody is hiding -- but the person must be
  // told it may need starting by hand.
  remove.setRunner((file, args) => (args && args[0] === 'enable'
    ? { ok: false, code: 2 }
    : { ok: true, stdout: '' }));
  remove.setDryRun(false);
  const r = mac.restore(name);

  assert.equal(r.outcome, remove.OUTCOME.PARTIAL,
    'a failed re-enable was reported as a completed restore');
  assert.match(r.because, /back on the board/);
  assert.match(r.because, /starting by hand/,
    'it does not tell them the agent may not come back on its own');
  assert.equal(remove.isRemoved(name), false,
    'it stayed on the removed list, so the board hides an agent Kosmos is no longer hiding');
});

test('an already-loaded job is a success, not a failure', () => {
  // launchctl answers 5 for "already loaded", which is the end state wanted.
  // Reading it as a failure would report a PARTIAL over a working restore.
  const name = madeAgent('already-loaded');
  boardShows(name, name);
  world();
  remove.setDryRun(false);
  assert.equal(mac.remove(name).outcome, remove.OUTCOME.REMOVED);

  remove.setRunner((file, args) => (args && args[0] === 'bootstrap'
    ? { ok: false, code: 5 }
    : { ok: true, stdout: '' }));
  remove.setDryRun(false);
  assert.equal(mac.restore(name).outcome, remove.OUTCOME.RESTORED,
    'launchd saying the job is already loaded was read as a failure to load it');
});

test('an agent that had no startup job is not told one was turned back on', () => {
  // ⚠️ Two sentences exist for this. Telling somebody an agent is "set to start
  // again" when there is no job to start is a claim about something that does
  // not exist -- the same shape as every other unchecked assertion this
  // codebase catalogues, in the one message meant to reassure them.
  const name = 'jobless';
  fs.mkdirSync(create.workerDir(name), { recursive: true });
  fs.writeFileSync(nodePath.join(create.workerDir(name), 'CLAUDE.md'), `You are **${name}**.\n`, 'utf8');
  assert.equal(mac.jobFor(name), null, 'the control failed: the fixture has a job after all');

  boardShows(name, name);
  world();
  remove.setDryRun(false);
  assert.equal(mac.remove(name).outcome, remove.OUTCOME.REMOVED);

  const calls = world();
  remove.setDryRun(false);
  const r = mac.restore(name);
  assert.equal(r.outcome, remove.OUTCOME.RESTORED, r.because);
  assert.match(r.because, /nothing to turn back on/,
    'it claims a startup job was re-enabled for an agent that never had one');
  assert.ok(!calls.some(([, a]) => a && a[0] === 'enable'),
    'it tried to enable a job that does not exist');
});

test('an env-driven dry run cannot pass itself off as a real removal', () => {
  /**
   * ⚠️ The failure this module already shipped once, still reachable through
   * `AGENT_WORKFORCE_DRY_RUN=1`. Every command answers success and every write
   * short-circuits, so the removal reports REMOVED having done nothing — the
   * exact "silently do nothing while claiming success" the default was moved
   * out of the module to prevent. The env var stays, because it is a real dev
   * affordance; what it must not do is look identical to work.
   */
  const name = madeAgent('dry-marker');
  boardShows(name, name);
  remove.setRunner(null);   // re-arms dry-run, with no runner installed
  const r = mac.remove(name);

  /**
   * ⚠️ CONTROL: it took a path that DESCRIBES WORK, or "it is marked" is true of
   * a refusal and proves nothing. It lands on a partial rather than a full
   * removal, and that is itself worth pinning: every command answers success in
   * this mode, including the look-again after the kill, so the engine reads the
   * session as still running.
   */
  assert.notEqual(r.outcome, remove.OUTCOME.REFUSED, r.because);

  assert.equal(r.dryRun, true, 'a dry run is indistinguishable from a real removal to any caller');
  assert.match(r.because, /Nothing actually happened/,
    'the sentence a person reads claims the agent was removed when nothing was touched');
});

test('a removed list that reads but cannot be WRITTEN is a partial, not a crash', () => {
  /**
   * ⚠️ THE PATH THE SIBLING TEST ABOVE DOES NOT REACH, and the one the longest
   * comment in the module is about.
   *
   * `recordRemoval` reads first and refuses on an unreadable list, so a fixture
   * that blocks the READ never gets as far as `writeRemoved`. To reach the
   * write the read has to SUCCEED and the write has to fail — so: a perfectly
   * valid `removed.json` inside a directory with the write bit off. Verified
   * both ways in the controls below, because a fixture that fails to fail is
   * how the previous version of this looked like coverage for a year.
   *
   * Without the try/catch, this throws out of `remove()`, out of the route and
   * out of the process — with the agent already disabled and booted out.
   */
  const name = madeAgent('unwritable-dir');
  boardShows(name, name);
  remove.setRunner((file, args) => (args && args[0] === 'bootout'
    ? { ok: false, code: 2 }
    : { ok: true, stdout: '' }));
  remove.setDryRun(false);

  fs.mkdirSync(nodePath.dirname(remove.REMOVED_FILE), { recursive: true });
  fs.rmSync(remove.REMOVED_FILE, { recursive: true, force: true });
  fs.writeFileSync(remove.REMOVED_FILE, '[]\n', 'utf8');
  const blocked = blockListWrites();
  try {
    // ⚠️ CONTROL 1: the list really is still readable, or this is the sibling
    // test in disguise and proves nothing new.
    assert.equal(fs.readFileSync(remove.REMOVED_FILE, 'utf8'), '[]\n',
      'the fixture blocked the read too, so this exercises the wrong branch');
    // ⚠️ CONTROL 2: and the write really is impossible.
    blocked.assertBlocked();

    const gone = mac.remove(name);
    assert.equal(gone.outcome, remove.OUTCOME.PARTIAL,
      'a write that threw escaped the removal and would take the process with it');
    assert.match(gone.because, /will not appear there/,
      'it does not say the agent is missing from the removed list');
    assert.match(gone.because, /com\.kosmos\.agent\.unwritable-dir/,
      'it does not name the startup job, which is the only remaining way back');
  } finally {
    blocked.undo();
  }
});

test('an agent stopped but never recorded is told where its way back is', () => {
  /**
   * ⚠️ THE LAST STATE WITH NO WAY BACK, and until this test nothing reached it.
   *
   * Everything worked — disabled, booted out, session ended — and only the
   * record failed. The agent is now stopped, disabled, on no removed list, and
   * with no card either, because the board is built from live tmux panes and
   * the session is gone. Invisible in every direction.
   *
   * The sentence here used to say it "will still appear on the board", which is
   * the opposite of true, and it named no way back at all — while every other
   * partial hands over the launchd label. This is the one path where the person
   * has nothing else to go on.
   *
   * ⚠️ And it is not an exotic path: `readRemoved` fails open, so a `removed.json`
   * that is corrupt rather than absent sends every otherwise-successful removal
   * straight here.
   */
  const name = madeAgent('stopped-unrecorded');
  boardShows(name, name);
  // Everything succeeds; only the record will fail.
  remove.setRunner((file, args) => (args && args[0] === 'has-session'
    ? { ok: false, code: 1 }
    : { ok: true, stdout: '' }));
  remove.setDryRun(false);

  fs.mkdirSync(nodePath.dirname(remove.REMOVED_FILE), { recursive: true });
  fs.rmSync(remove.REMOVED_FILE, { recursive: true, force: true });
  fs.writeFileSync(remove.REMOVED_FILE, '[]\n', 'utf8');
  const blocked = blockListWrites();
  try {
    blocked.assertBlocked();
    const gone = mac.remove(name);

    // ⚠️ CONTROL: it really did get all the way to the record, or this is one
    // of the earlier partials wearing the same outcome.
    const labels = gone.steps.map((s) => s.label);
    assert.ok(labels.includes('closed its window'),
      'it never reached the session step, so this is an earlier partial and proves nothing');
    assert.equal(gone.outcome, remove.OUTCOME.PARTIAL, gone.because);

    assert.doesNotMatch(gone.because, /still appear on the board/,
      'it says the agent is still on the board, and the board is built from sessions it just killed');
    assert.match(gone.because, /com\.kosmos\.agent\.stopped-unrecorded/,
      'the one path where the person has nothing else to go on does not name the startup job');
    assert.match(gone.because, /turning that back on is what undoes this/,
      'it names the job without saying what to do with it');
    // ⚠️ THE PRESENCE HALF of the no-job test's `doesNotMatch(/set to start on
    // its own as/)`. Absence proves nothing unless the same phrase is shown to
    // appear when it should, and this pin used to assert only the TAIL, so the
    // two tests were about different strings while a comment said otherwise.
    assert.match(gone.because, /set to start on its own as/,
      'the job-carrying recovery route no longer names the job at all');
  } finally {
    blocked.undo();
  }
});

test('a case-variant spelling cannot report a live agent removed while touching nothing', { skip: !caseInsensitiveFS() && 'requires case-insensitive filesystem (macOS/Windows)' }, () => {
  /**
   * ⚠️ macOS VOLUMES ARE CASE-INSENSITIVE BY DEFAULT, so `fs.existsSync` on a
   * path built from `CASEY` resolves `casey`'s real plist and real folder --
   * while every step after the probe keys on the exact string. Measured before
   * the fix, in a sandbox, against a real agent running in tmux:
   *
   *     remove('CASEY') -> removed | "casey has been removed from Kosmos."
   *     commands run:      disable gui/501/com.kosmos.agent.CASEY
   *                        bootout gui/501/com.kosmos.agent.CASEY
   *     isHidden('casey') = false
   *
   * Three separate harms from one probe: the screen names a LIVE agent as
   * removed; nothing is done to that agent; and a persistent disabled override
   * is written into launchd's per-user database under a label that has never
   * existed, with no file anywhere recording it. That last one is exactly the
   * invisible state the README's `enable` paragraph warns about.
   *
   * ⚠️ Every other fixture in both test files uses the exact spelling, which is
   * why nothing saw this. The whole point of this test is the spelling.
   */
  const name = madeAgent('cased');
  boardShows(name, name);
  const calls = world();
  remove.setDryRun(false);

  /**
   * ⚠️ CONTROL: the platform really does behave this way, or the test passes
   * for the wrong reason on a case-SENSITIVE volume and silently stops covering
   * anything the day the code regresses.
   */
  assert.ok(fs.existsSync(create.workerDir('CASED')),
    'this volume is case-sensitive, so this test is not exercising the hazard it was written for');

  const r = mac.remove('CASED');

  assert.equal(r.outcome, remove.OUTCOME.REFUSED, `an alias spelling was accepted: ${r.because}`);
  assert.match(r.because, /cannot find an agent called CASED/,
    'the refusal names a different, living agent than the one that was asked about');
  assert.deepEqual(calls, [],
    'it ran launchctl against a label that does not exist, leaving a disabled override nothing records');
  assert.equal(remove.isRemoved('CASED'), false, 'it filed a removal record for an agent that does not exist');
  assert.equal(remove.isHidden(name), false, 'the real agent was hidden by a request that never named it');
  assert.equal(remove.isRemoved(name), false, 'the real agent was recorded as removed');
});

test('a restore that cannot clear the removed list says so, and says which half failed', () => {
  /**
   * ⚠️ THIS BRANCH WAS DEAD TO THE SUITE. Short-circuiting it — so a failed
   * list-write reported RESTORED — left all 331 tests green, and neither of its
   * two sentences appeared anywhere in either test file.
   *
   * It matters because of what the SCREEN does with the answer: the record is
   * still on the list, so `/api/removed` is unchanged, so the row's markup is
   * unchanged, so the poll's change-guard correctly declines to repaint — and
   * the row keeps the disabled "Restoring…" the click handler set. A restore
   * reported as successful there is an undo button that is now dead.
   */
  const name = madeAgent('stuck-forget');
  boardShows(name, name);
  world();
  remove.setDryRun(false);
  assert.equal(mac.remove(name).outcome, remove.OUTCOME.REMOVED);

  remove.setRunner(() => ({ ok: true, stdout: '' }));   // the enable succeeds
  remove.setDryRun(false);
  const blocked = blockListWrites();
  try {
    // ⚠️ CONTROL: the list really cannot be rewritten, and it really is still
    // readable — or this is the read-refusal path in disguise.
    assert.ok(fs.readFileSync(remove.REMOVED_FILE, 'utf8').includes(name),
      'the record is not there to be cleared, so this proves nothing');
    blocked.assertBlocked();

    const r = mac.restore(name);
    assert.equal(r.outcome, remove.OUTCOME.PARTIAL,
      'a restore that could not clear the removed list reported success, leaving a dead undo button');
    assert.match(r.because, /may still be hidden/,
      'it does not say the agent is still hidden, which is the visible symptom');
    assert.equal(remove.isRemoved(name), true, 'the control failed: the record went away after all');
  } finally {
    blocked.undo();
  }
});

test('when BOTH halves of a restore fail, it does not claim the agent was started', () => {
  // ⚠️ The two failures are independent and this branch used to speak for one:
  // it opened with "we started <name> again" while the enable had just been
  // watched to fail, and the "may need starting by hand" sentence never
  // rendered because this return came first.
  const name = madeAgent('both-failed');
  boardShows(name, name);
  world();
  remove.setDryRun(false);
  assert.equal(mac.remove(name).outcome, remove.OUTCOME.REMOVED);

  remove.setRunner((file, args) => (args && args[0] === 'enable'
    ? { ok: false, code: 2 }
    : { ok: true, stdout: '' }));
  remove.setDryRun(false);
  const blocked = blockListWrites();
  try {
    blocked.assertBlocked();
    const r = mac.restore(name);
    assert.equal(r.outcome, remove.OUTCOME.PARTIAL, r.because);
    assert.doesNotMatch(r.because, /we started .* again/,
      'it claims the agent was started by code that had just watched the start fail');
    assert.match(r.because, /could not start/, 'it does not say the start failed');
    assert.match(r.because, /stays hidden and stopped/, 'it does not say what state the agent is left in');
  } finally {
    blocked.undo();
  }
});

test('the env var alone arms dry-run, not just a cleared runner', () => {
  // ⚠️ The sibling test reaches the same `DRY_RUN && !runner` predicate through
  // `setRunner(null)`, so the ENV arm — `process.env.AGENT_WORKFORCE_DRY_RUN
  // === '1'` at module load — was never itself exercised. It is the arm an
  // operator actually uses, and the one that can make the product report work
  // it did not do.
  const { execFileSync } = require('node:child_process');
  const probe = 'const r = require(process.argv[1]); console.log(JSON.stringify(r.DRY_RUN));';
  const withEnv = execFileSync(process.execPath, ['-e', probe, nodePath.join(__dirname, 'remove.js')],
    { encoding: 'utf8', env: { ...process.env, AGENT_WORKFORCE_DRY_RUN: '1' } }).trim();
  const without = execFileSync(process.execPath, ['-e', probe, nodePath.join(__dirname, 'remove.js')],
    { encoding: 'utf8', env: { ...process.env, AGENT_WORKFORCE_DRY_RUN: '' } }).trim();

  // ⚠️ Both directions in a FRESH process, because this file has already armed
  // dry-run by the time any test in it runs.
  assert.equal(withEnv, 'true', 'AGENT_WORKFORCE_DRY_RUN=1 does not arm dry-run, so a dev run does real work');
  assert.equal(without, 'false', 'dry-run is the default, which makes the product silently do nothing');
});

test('an unreadable removed list is refused, not used as an empty starting point', () => {
  /**
   * ⚠️ THE INVARIANT WITH THE LONGEST COMMENT IN THE MODULE, AND NOTHING HELD
   * IT. Reverting `if (existing === UNREADABLE) return false;` to fall back to
   * `[]` left the whole suite green.
   *
   * What that revert actually costs, measured rather than argued: with a
   * transiently unreadable `removed.json`, a removal of ONE agent rewrites the
   * list from an empty base and **destroys every other removed agent's
   * `label`, `plist` and `shownAs`** -- the three fields that are the entire
   * reason Restore can work. The fail-open read then hides the damage by
   * putting them all back on the board as though nothing happened.
   *
   * `readRemoved` failing open is right for the QUERY (a list we cannot read
   * must not become a board that hides agents for reasons nobody can inspect)
   * and wrong as the base of a read-modify-write. This test is the difference.
   */
  const keep = madeAgent('keep-me');
  const other = madeAgent('remove-me');
  boardShows(keep, keep);
  world();
  remove.setDryRun(false);
  assert.equal(mac.remove(keep).outcome, remove.OUTCOME.REMOVED);

  // ⚠️ CONTROL: the record we are protecting is really there, with the fields
  // that make Restore possible, before anything is made unreadable.
  const before = remove.removedAgents().find((r) => r.name === keep);
  assert.ok(before && before.label && before.shownAs,
    'the control failed: there is no populated record to lose, so this proves nothing');

  const raw = fs.readFileSync(remove.REMOVED_FILE, 'utf8');
  const unreadable = blockListRead();
  try {
    // ⚠️ CONTROL: it really is unreadable now. On a machine running as root
    // chmod 000 does not deny the owner, and this test would silently stop
    // covering anything.
    let readable = true;
    try { fs.readFileSync(remove.REMOVED_FILE, 'utf8'); } catch { readable = false; }
    assert.equal(readable, false, 'the list is still readable, so the refusal under test cannot fire');

    boardShows(other, other);
    world();
    remove.setDryRun(false);
    const second = mac.remove(other);
    assert.equal(second.outcome, remove.OUTCOME.PARTIAL,
      'it removed an agent while unable to read the list, so it was about to rewrite the list from nothing');
    assert.match(second.because, /will not appear there/);
  } finally {
    unreadable.undo();
  }

  // ⚠️ THE ASSERTION THAT MATTERS: the other agent's way back is still intact.
  assert.equal(fs.readFileSync(remove.REMOVED_FILE, 'utf8'), raw,
    'the removed list was rewritten from an unreadable base, destroying every other agent\'s label and plist');
  const after = remove.removedAgents().find((r) => r.name === keep);
  assert.equal(after.label, before.label, 'the surviving record lost the label Restore has to re-enable');
  assert.equal(after.shownAs, before.shownAs, 'the surviving record lost the name the removed list shows');
});

test('a removed list that parses to something that is not a list is corrupt, not empty', () => {
  // ⚠️ The sibling of the guard above, and equally unheld: `if
  // (!Array.isArray(parsed)) return UNREADABLE`. A file that parses to an
  // object is not an empty list, and treating it as one is the same overwrite
  // by another route. The existing "unreadable removed-list hides nothing"
  // test asserts only the READ side, which fails open by design.
  const name = madeAgent('corrupt-base');
  boardShows(name, name);
  world();
  remove.setDryRun(false);

  fs.mkdirSync(nodePath.dirname(remove.REMOVED_FILE), { recursive: true });
  fs.writeFileSync(remove.REMOVED_FILE, '{"not":"a list"}\n', 'utf8');
  // ⚠️ CONTROL: it really does parse. A file that fails JSON.parse would take
  // the other branch and this would prove nothing about the Array check.
  assert.doesNotThrow(() => JSON.parse(fs.readFileSync(remove.REMOVED_FILE, 'utf8')),
    'the fixture is unparseable, so it exercises the wrong branch');

  const r = mac.remove(name);
  assert.equal(r.outcome, remove.OUTCOME.PARTIAL,
    'it overwrote a file it could not understand, which is how a corrupt list becomes a silent data loss');
  assert.equal(fs.readFileSync(remove.REMOVED_FILE, 'utf8').trim(), '{"not":"a list"}',
    'the corrupt file was replaced rather than left for somebody to look at');
});

test('a kill that reports success over a session that is STILL THERE is not a removal', () => {
  /**
   * ⚠️ THE WORST THING THIS MODULE CAN DO, and until now no fixture could even
   * describe it.
   *
   * `kill-session` answering 0 is not evidence the session has gone -- that is
   * the entire reason the look-again exists. Replacing the look-again with
   * `return true` left the suite green, because the only "kill" failure the old
   * fixture could model was the kill command itself failing, which
   * short-circuits one line earlier and never reaches this check.
   *
   * The case that matters is the quiet one: tmux says fine, the session is
   * still running, and without this the board reports an agent removed while it
   * is still working.
   */
  const name = madeAgent('kill-lied');
  boardShows(name, name);
  const calls = world({ killWorks: true, sessionSurvives: true });
  remove.setDryRun(false);

  const r = mac.remove(name);

  // ⚠️ CONTROL: the kill really was attempted and really did report success,
  // or this is the kill-failed path in disguise.
  const kill = calls.find(([, a]) => a && a[0] === 'kill-session');
  assert.ok(kill, 'no kill was attempted, so the look-again was never reached');
  assert.ok(calls.some(([, a]) => a && a[0] === 'has-session'),
    'it never looked again, so it took the kill command at its word');

  assert.equal(r.outcome, remove.OUTCOME.PARTIAL,
    'a session that outlived a successful-looking kill was reported as removed');
  assert.match(r.because, /could not shut it down, so it is still going/);
  assert.equal(remove.isHidden(name), false,
    'the agent was hidden from the board while still running, which is the one thing it must never do');
  assert.equal(remove.isRemoved(name), true,
    'it is on no removed list, so a half-removal has no Restore button');
});

test('bootout answering "no such service" is the end state we wanted, not a failure', () => {
  // ⚠️ launchd answers 3 for a job that is not loaded. Reading that as a
  // failure reports a PARTIAL over a removal that fully worked, and sends
  // somebody to the manual recipe for nothing. Its counterpart --
  // `bootstrap`'s code 5 on restore -- has a test; this one did not.
  const name = madeAgent('already-unloaded');
  boardShows(name, name);
  remove.setRunner((file, args) => {
    if (args && args[0] === 'bootout') return { ok: false, code: 3 };
    if (args && args[0] === 'has-session') return { ok: false, code: 1 };
    return { ok: true, stdout: '' };
  });
  remove.setDryRun(false);

  const r = mac.remove(name);
  assert.equal(r.outcome, remove.OUTCOME.REMOVED,
    'a job that was already unloaded was treated as a job that would not unload');
  assert.equal(remove.isHidden(name), true);
});

test('what the detail screen is told about removing an agent comes from here, and fits the agent', () => {
  /**
   * ⚠️ `plan().hint` HAD NO TEST AT ALL -- grepping either test file for `hint`
   * returned nothing, so the whole field could be deleted or made wrong for
   * free. It was moved into the engine precisely because the browser composing
   * it produced a sentence that was false for a jobless agent, and then the fix
   * shipped without the coverage its siblings got.
   */
  const withJob = madeAgent('has-a-job');
  boardShows(withJob, withJob);
  // ⚠️ CONTROL: the two fixtures really do differ in the property under test.
  assert.ok(mac.jobFor(withJob), 'the control failed: the with-job fixture has no job');
  const jobless = 'no-job-at-all';
  fs.mkdirSync(create.workerDir(jobless), { recursive: true });
  fs.writeFileSync(nodePath.join(create.workerDir(jobless), 'CLAUDE.md'), 'You are **Jobless**.\n', 'utf8');
  assert.equal(mac.jobFor(jobless), null, 'the control failed: the jobless fixture has a job');

  const a = mac.plan(withJob);
  assert.ok(a.hint, 'the detail screen is given nothing to say about what removing does');
  assert.match(a.hint, /stops it starting again/);
  assert.match(a.hint, /Removing is not deleting/,
    'it does not answer the one thing they might fear');

  boardShows(jobless, jobless);
  const b = mac.plan(jobless);
  assert.match(b.hint, /not set to start on its own/,
    'it promises to stop something starting again for an agent that nothing was going to start');
  assert.doesNotMatch(b.hint, /stops it starting again/,
    'the jobless hint still describes work that will not happen');
});

test('a partial about an agent with no startup job does not claim one was turned off', () => {
  // ⚠️ `didToJob`'s jobless arm was untested, so the sentence it exists to
  // prevent -- "we stopped X from starting again" about an agent that has
  // nothing to stop -- could come back for free.
  const name = 'jobless-partial';
  fs.mkdirSync(create.workerDir(name), { recursive: true });
  fs.writeFileSync(nodePath.join(create.workerDir(name), 'CLAUDE.md'), `You are **${name}**.\n`, 'utf8');
  assert.equal(mac.jobFor(name), null, 'the control failed: this fixture has a startup job');

  boardShows(name, name);
  // The kill reports success and the session is still there: a partial, reached
  // with no job in the picture at all.
  world({ killWorks: true, sessionSurvives: true });
  remove.setDryRun(false);

  const r = mac.remove(name);
  assert.equal(r.outcome, remove.OUTCOME.PARTIAL, r.because);
  assert.doesNotMatch(r.because, /we stopped .* from starting again/,
    'it reported stopping a startup job that does not exist');
  assert.match(r.because, /was not set to start on its own/,
    'it does not say what was actually true of the job');
});

test('an agent with no folder is not reassured about a folder', () => {
  // ⚠️ The success sentence's folder branch was the one sibling missed when the
  // other three were fixed, and its own comment says so. `exists()` admits an
  // agent on a startup job alone, so this is reachable.
  const name = 'plist-only';
  fs.mkdirSync(nodePath.dirname(create.plistPath(name)), { recursive: true });
  fs.writeFileSync(create.plistPath(name), '<plist/>', 'utf8');
  // ⚠️ CONTROL: no folder, and there IS something to remove.
  assert.equal(fs.existsSync(create.workerDir(name)), false, 'the control failed: this fixture has a folder');
  assert.ok(mac.jobFor(name), 'the control failed: nothing exists to remove');

  status.setPaneSource(() => '');
  world();
  remove.setDryRun(false);

  const r = mac.remove(name);
  assert.equal(r.outcome, remove.OUTCOME.REMOVED, r.because);
  assert.doesNotMatch(r.because, /Its folder/,
    'it reassured somebody about a folder the agent never had');
  assert.match(r.because, /Nothing on your computer was deleted/);
});

test('the two partials a person actually hits still record, so Restore is there', () => {
  /**
   * ⚠️ NEITHER OF THESE WAS HELD. Deleting `recordAndSay(false)` from the
   * unreachable-tmux partial or from the untied-session partial left all 344
   * tests green -- and those are the two the module's own comment singles out:
   * *"these three returns were left behind, and they are the ones a person
   * actually hits, because an unreachable tmux and an untied session are
   * ordinary."*
   *
   * Losing the record on either one puts the agent back in the state this whole
   * module is shaped around avoiding: job disabled and booted out, no row on the
   * removed list, no Restore button, and only the manual launchctl recipe left.
   * Their kill-failed sibling had a test; these did not.
   */

  // (1) tmux cannot be asked at all, AFTER the job work has happened.
  const a = madeAgent('tmux-gone-midway');
  boardShows(a, a);
  world();
  remove.setDryRun(false);
  // ⚠️ Tied when `plan` looks, unaskable by the time the session is checked --
  // the only way to reach this partial, since `plan` refuses up front otherwise.
  let asked = 0;
  status.setPaneSource(() => {
    asked += 1;
    if (asked <= 1) return fleet.line({ session: a, claim: a, title: '✳ Claude Code' });
    throw new Error('tmux went away');
  });
  const r1 = mac.remove(a);
  assert.equal(r1.outcome, remove.OUTCOME.PARTIAL, r1.because);
  assert.match(r1.because, /could not check whether it is still running/, 'this is a different partial than the one under test');
  assert.equal(remove.isRemoved(a), true,
    'it disabled and stopped the job and then filed no record, so there is no Restore button');
  assert.equal(remove.isHidden(a), false,
    'it hid an agent it could not confirm had stopped');
  assert.match(r1.because, /put it back from the removed list/,
    'it does not tell them the undo exists');

  // (2) something is running under this name that the board will not vouch for,
  // discovered after the job work.
  const b = madeAgent('untied-midway');
  let asked2 = 0;
  status.setPaneSource(() => {
    asked2 += 1;
    return asked2 <= 1
      ? fleet.line({ session: b, claim: b, title: '✳ Claude Code' })
      : fleet.line({ session: b, claim: 'somebody-else', title: '✳ Claude Code' });
  });
  world();
  remove.setDryRun(false);
  const r2 = mac.remove(b);
  assert.equal(r2.outcome, remove.OUTCOME.PARTIAL, r2.because);
  assert.match(r2.because, /cannot confirm it is this agent/, 'this is a different partial than the one under test');
  assert.equal(remove.isRemoved(b), true,
    'it disabled and stopped the job and then filed no record, so there is no Restore button');
  assert.equal(remove.isHidden(b), false, 'it hid an agent that may still be running');
});

test('the startup job is disabled BEFORE it is booted out', () => {
  /**
   * ⚠️ LOAD-BEARING ORDER, DOCUMENTED AND UNHELD. Swapping the two -- with both
   * still checked -- left the suite green.
   *
   * The reason is in the module: between `bootout` and `disable` there is a
   * window where the job is unloaded but still enabled, and a login in that
   * window brings the agent straight back. Disabling first closes it. An
   * ordering whose only defence is a comment is an ordering somebody will
   * tidy.
   */
  const name = madeAgent('order-matters');
  boardShows(name, name);
  const calls = world();
  remove.setDryRun(false);
  assert.equal(mac.remove(name).outcome, remove.OUTCOME.REMOVED);

  const seq = calls.map(([, a]) => a && a[0]);
  const iDisable = seq.indexOf('disable');
  const iBootout = seq.indexOf('bootout');
  // ⚠️ CONTROL: both really ran, or "disable came first" is true of a run that
  // never booted anything out.
  assert.ok(iDisable !== -1, 'nothing was disabled, so the order proves nothing');
  assert.ok(iBootout !== -1, 'nothing was booted out, so the order proves nothing');
  assert.ok(iDisable < iBootout,
    'it unloaded the job before disabling it, leaving a window where a login brings the agent back');
});

test('a partial for an agent with no startup job does not name a job that is not there', () => {
  /**
   * ⚠️ `recoveryRoute`'s no-job branch was unheld. Replacing the whole function
   * with the unconditional job sentence left the suite at 346 green -- so the
   * suite could not see the product telling somebody *"It was set to start on
   * its own as null, and turning that back on is what undoes this."*
   *
   * Its three named siblings (`hint`, `didToJob`, restore's endings) are all
   * held. This one is the same family and was not on the plan's list of
   * deliberately-unheld guards either, which is the part worth fixing rather
   * than documenting.
   */
  const name = 'no-job-recovery';
  fs.mkdirSync(create.workerDir(name), { recursive: true });
  fs.writeFileSync(nodePath.join(create.workerDir(name), 'CLAUDE.md'), `You are **${name}**.\n`, 'utf8');
  assert.equal(mac.jobFor(name), null, 'the control failed: this fixture has a startup job');

  boardShows(name, name);
  world({ killWorks: true, sessionSurvives: true });
  remove.setDryRun(false);

  // Make the record fail, so the recovery sentence is the one that renders.
  fs.mkdirSync(nodePath.dirname(remove.REMOVED_FILE), { recursive: true });
  fs.rmSync(remove.REMOVED_FILE, { recursive: true, force: true });
  fs.writeFileSync(remove.REMOVED_FILE, '[]\n', 'utf8');
  const blocked = blockListWrites();
  try {
    blocked.assertBlocked();
    const r = mac.remove(name);
    assert.equal(r.outcome, remove.OUTCOME.PARTIAL, r.because);
    // ⚠️ CONTROL: it really is the recovery sentence being rendered.
    assert.match(r.because, /will not appear there/, 'the record succeeded, so no recovery route is offered');

    // ⚠️ RE-AIMED. This read /Its startup job is/ after the copy sweep
    // renamed that sentence, so it was matching a string that exists
    // nowhere in the source -- a guard that cannot fail. The mutation its
    // docblock describes now prints "It was set to start on its own as
    // null". The presence half is pinned at the job-carrying partial above,
    // which asserts this same phrase DOES appear when there is a job.
    assert.doesNotMatch(r.because, /set to start on its own as/,
      'it named a startup job for an agent that has none');
    assert.doesNotMatch(r.because, /null|undefined/,
      'it printed a missing value straight onto the screen');
    assert.match(r.because, /Nothing will start it again on its own/,
      'it does not say what is actually true, which is that nothing will bring it back');
  } finally {
    blocked.undo();
  }
});

test('the steps report what was done, including when nothing was', () => {
  // ⚠️ The no-startup-job step label was unheld: mutating it back to "stopped
  // it starting again" -- the exact wrong label its own comment names -- kept
  // the suite green. The browser ignores `steps`, but the route ships them, so
  // it is a sentence on the wire asserting work nobody did.
  const name = 'jobless-steps';
  fs.mkdirSync(create.workerDir(name), { recursive: true });
  fs.writeFileSync(nodePath.join(create.workerDir(name), 'CLAUDE.md'), `You are **${name}**.\n`, 'utf8');
  assert.equal(mac.jobFor(name), null, 'the control failed: this fixture has a startup job');

  boardShows(name, name);
  world();
  remove.setDryRun(false);
  const r = mac.remove(name);
  assert.equal(r.outcome, remove.OUTCOME.REMOVED, r.because);

  const labels = r.steps.map((s) => s.label);
  // ⚠️ CONTROL: there really are steps to inspect.
  assert.ok(labels.length > 0, 'no steps were reported at all, so this asserts nothing');
  assert.ok(!labels.includes('stopped it starting again'),
    'it reported stopping a startup job for an agent that never had one');
  /* Back to naming the JOB, which is what this assertion's own message says it
     checks. The alternation that briefly replaced it matched a label about the
     SESSION, so the test certified a step list that contradicted itself. */
  assert.ok(labels.some((l) => /not set to start on its own/.test(l)),
    'it does not say what was actually true of the job');
});

test('the removed list is newest first, so the thing you just removed is at the top', () => {
  /**
   * ⚠️ Unheld: removing the sort passed. Small, but it is the ordering somebody
   * relies on the moment they have removed two agents and want the recent one.
   *
   * ⚠️ Seeded directly rather than by removing two agents, because two real
   * removals land in the same MILLISECOND and get identical ISO timestamps --
   * so the first version of this test could not distinguish any ordering at
   * all. Its own control caught that, which is the only reason this is a
   * fixture change rather than a test that passes for no reason.
   */
  fs.mkdirSync(nodePath.dirname(remove.REMOVED_FILE), { recursive: true });
  fs.writeFileSync(remove.REMOVED_FILE, JSON.stringify([
    { name: 'seeded-oldest', removedAt: '2026-08-09T10:00:00.000Z', stopped: true },
    { name: 'seeded-newest', removedAt: '2026-08-11T10:00:00.000Z', stopped: true },
    { name: 'seeded-middle', removedAt: '2026-08-10T10:00:00.000Z', stopped: true },
  ]), 'utf8');

  const list = remove.removedAgents();
  // ⚠️ CONTROL: the file really is in a different order than the answer, or
  // "it sorts" is true of a function that returns its input untouched.
  assert.equal(JSON.parse(fs.readFileSync(remove.REMOVED_FILE, 'utf8'))[0].name, 'seeded-oldest',
    'the fixture is already sorted, so this proves nothing');

  assert.deepEqual(list.map((r) => r.name), ['seeded-newest', 'seeded-middle', 'seeded-oldest'],
    'the undo list is not newest-first, so the agent somebody just removed is not where they look');
});

test('the success sentence checks the folder by its exact spelling', { skip: !caseInsensitiveFS() && 'requires case-insensitive filesystem (macOS/Windows)' }, () => {
  /**
   * ⚠️ Unheld until now: swapping `existsExactly` back to `fs.existsSync` here
   * left all 351 tests green, despite the comment above it explaining the
   * hazard and despite two sibling sites already being fixed for it.
   *
   * On a case-insensitive volume, removing `PLISTCASE` -- which has its own
   * exact plist and no folder of its own -- resolves the REAL `plistcase`
   * folder and promises "its folder is still on your computer" about a folder
   * that agent never had.
   */
  const real = 'plistcase';
  fs.mkdirSync(create.workerDir(real), { recursive: true });
  fs.writeFileSync(nodePath.join(create.workerDir(real), 'CLAUDE.md'), `You are **${real}**.\n`, 'utf8');

  const asked = 'PLISTCASE';
  fs.mkdirSync(nodePath.dirname(create.plistPath(asked)), { recursive: true });
  fs.writeFileSync(create.plistPath(asked), '<plist/>', 'utf8');

  // ⚠️ CONTROLS: the volume really is case-insensitive, the asked-for agent has
  // no folder of its own, and there IS something to remove. Without all three
  // this passes for the wrong reason.
  assert.ok(fs.existsSync(create.workerDir(asked)),
    'this volume is case-sensitive, so the hazard under test cannot occur here');
  assert.ok(!fs.readdirSync(nodePath.dirname(create.workerDir(asked))).includes(asked),
    'the fixture accidentally has a folder under the asked-for spelling');
  assert.ok(mac.jobFor(asked), 'the control failed: nothing exists to remove');

  status.setPaneSource(() => '');
  world();
  remove.setDryRun(false);

  const r = mac.remove(asked);
  assert.equal(r.outcome, remove.OUTCOME.REMOVED, r.because);
  assert.doesNotMatch(r.because, /Its folder/,
    'it promised a folder that belongs to a different agent with a similar name');
  assert.match(r.because, /Nothing on your computer was deleted/);
});

test('an agent Kosmos cannot restart is not promised that Kosmos will put it back', () => {
  /**
   * ⚠️ Restore re-enables a launchd job; it does not start a tmux session. For
   * an agent WITH a job those are the same thing. For one without -- a
   * hand-started session, which `isNamedOurs` admits -- there is nothing to
   * re-enable, so the record comes off the list and no card appears, and
   * nothing will make one.
   *
   * Both sentences claimed otherwise: the confirmation said "you can put it
   * back", and restore said "is back on the board". That is the branch's own
   * rule slipping on the exact reassurance that makes a single light
   * confirmation honest.
   */
  const name = 'handstarted';
  fs.mkdirSync(create.workerDir(name), { recursive: true });
  fs.writeFileSync(nodePath.join(create.workerDir(name), 'CLAUDE.md'), `You are **${name}**.\n`, 'utf8');
  // ⚠️ CONTROL: it really has no job, and it really is removable.
  assert.equal(mac.jobFor(name), null, 'the control failed: this fixture has a startup job');
  boardShows(name, name);
  const ask = mac.plan(name);
  assert.equal(ask.ok, true, `it cannot be removed at all: ${ask.because}`);

  assert.doesNotMatch(ask.hint, /you can put it back/,
    'it promises an undo that Kosmos cannot perform for this agent');
  assert.match(ask.hint, /cannot start it again for you/,
    'it does not say who has to start it');

  world();
  remove.setDryRun(false);
  assert.equal(mac.remove(name).outcome, remove.OUTCOME.REMOVED);
  const back = mac.restore(name);
  assert.equal(back.outcome, remove.OUTCOME.RESTORED, back.because);
  assert.doesNotMatch(back.because, /is back on the board/,
    'it says the agent is back on a board that will not show it until something starts it');
  assert.match(back.because, /no longer removed from Kosmos/);
  assert.match(back.because, /start it again the way you did before/,
    'it does not tell them what actually has to happen next');
});

test('#4289: a restart adds the community block while the switch is ON, and removes it after OFF', () => {
  const sw = require('./communityswitch');
  const communityblock = require('./communityblock');
  const projects = require('./projects');
  try {
    assert.deepEqual(sw.setOn(false), { ok: true });
    const name = madeAgent('restartcommunity');
    const file = create.instructionFile(name);
    assert.equal(projects.findBlock(fs.readFileSync(file, 'utf8'), communityblock.START, communityblock.END), null, 'CONTROL: made with the switch OFF, it has no block yet');
    boardShows(name, name);
    world();
    assert.deepEqual(sw.setOn(true), { ok: true });
    const on = mac.restart(name);
    assert.equal(on.outcome, remove.OUTCOME.RESTARTED, on.because);
    const withBlock = fs.readFileSync(file, 'utf8');
    const found = projects.findBlock(withBlock, communityblock.START, communityblock.END);
    assert.ok(found && !found.ambiguous, 'a restart with the switch ON did not add the community block');
    assert.ok(!on.steps.some((st) => /community/i.test(st.label || '')), 'a restart that worked reported a community step');
    assert.deepEqual(sw.setOn(false), { ok: true });
    boardShows(name, name);
    world();
    const off = mac.restart(name);
    assert.equal(off.outcome, remove.OUTCOME.RESTARTED, off.because);
    assert.equal(projects.findBlock(fs.readFileSync(file, 'utf8'), communityblock.START, communityblock.END), null, 'a restart after OFF did not remove the community block');
  } finally {
    fs.rmSync(sw.FILE, { force: true });
  }
});

test('restart closes the window and lets launchd bring the agent back', () => {
  /**
   * 🛑 KILLING THE WINDOW IS THE MECHANISM, NOT A SIDE EFFECT. `plistFor` sets
   * `KeepAlive` true, and `agent-supervisor.sh` ADOPTS an existing session
   * rather than replacing it. So bouncing the launchd job alone would restart
   * the supervisor, which would find the old session, adopt it, and change
   * nothing — a Restart button that reports success and restarts nothing.
   *
   * Josh needs this for two things at once: an agent running on instructions it
   * read before he added it to a project, and an agent that has hit a model
   * limit and needs moving to another model.
   */
  const name = madeAgent('restartme');
  boardShows(name, name);
  const calls = world();
  try {
    const out = mac.restart(name);
    assert.equal(out.outcome, remove.OUTCOME.RESTARTED, out.because);

    const killed = calls.find((c) => c[1][0] === 'kill-session');
    assert.ok(killed, 'nothing closed the window, so the supervisor would adopt the old one');
    assert.equal(killed[1][2], `=${name}`,
      'the target is not anchored, so a longer-named stranger could be killed by prefix');

    /* 🛑 BOOTOUT THEN BOOTSTRAP, not kickstart. launchd holds a job's arguments
       from the moment it was bootstrapped, so a kickstart after `setModel` has
       rewritten the plist would start the OLD model. Asserted as the pair, in
       order, because either alone is the bug.
       #3418: `print` follows, confirming the job actually LOADED (bootstrap
       returning 0 is not the same as loaded -- that gap is where Nora vanished).
       The bootout-then-bootstrap premise that KeepAlive would revive her on its
       own was false: bootout unloads the job, so a failed bootstrap leaves nothing
       to revive, which is why the verdict now gates on this `print`. */
    const lc = calls.filter((c) => c[0] === '/bin/launchctl').map((c) => c[1][0]);
    assert.deepEqual(lc, ['bootout', 'bootstrap', 'print'],
      'a changed startup file would not take effect, or a silently-unloaded job would report as restarted');

    /* ⚠️ IT MUST NOT CLAIM THE AGENT IS BACK. The new window appears when
       launchd re-runs the supervisor, up to the throttle interval later. */
    assert.match(out.because, /starting again/);
    assert.doesNotMatch(out.because, /is running|has restarted|is back\b/,
      'the verdict claims something that has not happened yet');
  } finally {
    remove.setRunner(null);
    status.setPaneSource(null);
  }
});

test('restart reports PARTIAL when the launch job fails to reload, not a false RESTARTED (#3418)', () => {
  /* 🛑 THE BUG THAT MADE NORA VANISH. bootout unloads the job; if bootstrap then fails there
     is no loaded job for KeepAlive to revive, so the agent is DOWN. The old code returned the
     bootstrap step's result unchecked and always reported RESTARTED, so a dead relaunch read as
     success -- the class-1 auto-handler logged "handled" and the agent disappeared with no
     error, no card, no needs_you. */
  const name = madeAgent('bootstrapfails');
  boardShows(name, name);
  remove.setRunner((file, args) => {
    const cmd = args && args[0];
    if (cmd === 'has-session') return { ok: false, code: 1 };   // the kill worked
    if (cmd === 'bootstrap') return { ok: false, code: 5000 };  // the relaunch fails
    return { ok: true, stdout: '' };
  });
  try {
    const out = mac.restart(name);
    assert.equal(out.outcome, remove.OUTCOME.PARTIAL, out.because);
    assert.match(out.because, /not running|did not reload|could not start/,
      'a failed relaunch was not reported as a failure');
    assert.doesNotMatch(out.because, /starting again|is back\b/,
      'it claims the agent is coming back when its job never reloaded');
    /* #2019 seam: a down agent must not be left marked restarting. A regression that dropped
       the new PARTIAL branch's disruption.clear would otherwise pass the whole suite. */
    { const a = disruption.active(name); const d = disruption.read(name); assert.ok((!a || a.failed === true) && d.found && d.failed === true, 'a failed relaunch left the agent marked restarting' + ' (#4006: the record stays, marked failed, so the card says it did not come back): ' + JSON.stringify(d)); }
  } finally {
    remove.setRunner(null);
    status.setPaneSource(null);
  }
});

test("restart reports PARTIAL when bootstrap returns 0 but the job never loads -- Nora's exact case (#3418)", () => {
  /* 🛑 bootstrap can exit 0 without the job actually loading (Nora: "registered on disk but
     never loaded"). Trusting the OS call is what let a vanished agent read as restarted, so the
     verdict now CONFIRMS the job is loaded (`launchctl print`) rather than that bootstrap
     returned. The `print` assertion below keeps this from passing for the wrong reason. */
  const name = madeAgent('loadsilentfail');
  boardShows(name, name);
  const calls = [];
  remove.setRunner((file, args) => {
    calls.push([file, args]);
    const cmd = args && args[0];
    if (cmd === 'has-session') return { ok: false, code: 1 };   // the kill worked
    if (cmd === 'bootstrap') return { ok: true, stdout: '' };    // bootstrap "succeeds"...
    if (cmd === 'print') return { ok: false, code: 1 };          // ...but the job is NOT loaded
    return { ok: true, stdout: '' };
  });
  try {
    const out = mac.restart(name);
    assert.equal(out.outcome, remove.OUTCOME.PARTIAL, out.because);
    const printed = calls.find((c) => c[0] === '/bin/launchctl' && c[1][0] === 'print');
    assert.ok(printed, 'the restart never confirmed the job was loaded, so a silent no-load is invisible');
    assert.doesNotMatch(out.because, /starting again|is back\b/,
      'it claims the agent is coming back when its job never loaded');
    /* #2019 seam: a silently-unloaded agent must not be left marked restarting. */
    { const a = disruption.active(name); const d = disruption.read(name); assert.ok((!a || a.failed === true) && d.found && d.failed === true, 'a silently-unloaded relaunch left the agent marked restarting' + ' (#4006: the record stays, marked failed, so the card says it did not come back): ' + JSON.stringify(d)); }
  } finally {
    remove.setRunner(null);
    status.setPaneSource(null);
  }
});

test('restart refuses on a window it cannot tie to the agent, but STARTS one that is not running (#3410)', () => {
  /**
   * 🛑 THE SAME RULE AS REMOVAL for an UNTIED window, and for the same reason: killing a window
   * that merely borrows an agent's name is the most destructive thing this product can do to
   * somebody else's work. But a FULLY-DEAD agent (no session at all, FOUND.NONE) is a different
   * case: #3410 STARTS it (bootstraps the launchd job) instead of refusing, because that is the
   * state Nora and the never-connected agents are in and the "Start this agent" button drives it.
   */
  const name = madeAgent('restartsafe');
  status.setPaneSource(() => fleet.line({ session: name, claim: '', title: '✳ Claude Code' }));
  const calls = world();
  try {
    // FOUND.UNTIED: a window we cannot tie to this agent is a bystander's -- still refuse, no kill.
    const out = mac.restart(name);
    assert.equal(out.outcome, remove.OUTCOME.REFUSED, 'an untied window was restarted anyway');
    assert.match(out.because, /cannot confirm it is this agent/);
    assert.equal(calls.filter((c) => c[1][0] === 'kill-session').length, 0,
      'it killed a window it had just refused to act on');

    /* #3410: nothing running at all (FOUND.NONE). WITHOUT opting in (a config-switch caller), it
       STILL refuses -- the switch-route behavior is preserved, so a switch never starts a dead
       agent as a side effect nor shows "starting again" to a never-run one. */
    status.setPaneSource(() => '');
    const noFlag = mac.restart(name);
    assert.equal(noFlag.outcome, remove.OUTCOME.REFUSED, 'a dead agent was started without opting in (startIfDead)');
    assert.match(noFlag.because, /nothing to restart/);

    /* WITH startIfDead (the /restart and /trust-and-restart buttons), it STARTS the dead agent:
       bootstraps the launch job and never claims a false "starting again" for one that may never
       have run, and never tries to close a window that does not exist. */
    const none = mac.restart(name, 'restart', { startIfDead: true });
    assert.equal(none.outcome, remove.OUTCOME.RESTARTED, none.because);
    assert.match(none.because, /starting/);
    assert.doesNotMatch(none.because, /nothing to restart|starting again/,
      'it refused a dead agent, or claimed a re-start for one that may never have run');
    assert.ok(calls.some((c) => c[0] === '/bin/launchctl' && c[1][0] === 'bootstrap'),
      'it did not bootstrap the dead agent launch job');
    assert.equal(calls.filter((c) => c[1] && c[1][0] === 'kill-session').length, 0,
      'it tried to close a window that does not exist');
    /* #2019 seam for the fromDead path: a successful start records the disruption, so the board
       shows the dead agent as "starting" rather than "doesn't exist" while its window comes up. */
    assert.ok(disruption.active(name),
      'a dead-agent start left no disruption record, so the board would read it as gone mid-start');
  } finally {
    remove.setRunner(null);
    status.setPaneSource(null);
    disruption.clear(name);
  }
});

test('restart of a fully-dead agent reports PARTIAL when the launch job fails to bootstrap (#3410)', () => {
  /* The honest failure the "Start this agent" button relies on: if bootstrapping a dead agent's
     job fails, say so plainly (not a false "starting"), with no window-closing language since
     there was no session, and do not leave it marked restarting. */
  const name = madeAgent('deadbootfail');
  status.setPaneSource(() => '');   // FOUND.NONE: a job (plist) but no session
  remove.setRunner((file, args) => {
    const cmd = args && args[0];
    if (cmd === 'bootstrap') return { ok: false, code: 5000 };   // the start fails
    return { ok: true, stdout: '' };
  });
  try {
    const out = mac.restart(name, 'restart', { startIfDead: true });
    assert.equal(out.outcome, remove.OUTCOME.PARTIAL, out.because);
    assert.match(out.because, /could not start|did not load/);
    assert.doesNotMatch(out.because, /closed .*window|starting\b/,
      'it claims a window close or a start that did not happen for a dead agent');
    assert.ok(!disruption.active(name) && !disruption.read(name).found, 'a dead agent that failed to start was left marked restarting (#4006: a failed START is not a failed restart, so its record is cleared)');
  } finally {
    remove.setRunner(null);
    status.setPaneSource(null);
    disruption.clear(name);
  }
});

test('restart of a fully-dead agent reports PARTIAL when bootstrap returns 0 but the job never loads (#3410)', () => {
  /* The dead-path equivalent of the #3418 loaded-verify: bootstrap can exit 0 without the job
     actually loading (Nora's exact symptom). The verify must catch it on the fromDead path too,
     not just FOUND.OURS. bootstrap ok:true, but `launchctl print` (the loaded check) fails. */
  const name = madeAgent('deadnoload');
  status.setPaneSource(() => '');   // FOUND.NONE
  const calls = [];
  remove.setRunner((file, args) => {
    calls.push([file, args]);
    const cmd = args && args[0];
    if (cmd === 'bootstrap') return { ok: true, stdout: '' };   // bootstrap "succeeds"...
    if (cmd === 'print') return { ok: false, code: 1 };          // ...but the job is NOT loaded
    return { ok: true, stdout: '' };
  });
  try {
    const out = mac.restart(name, 'restart', { startIfDead: true });
    assert.equal(out.outcome, remove.OUTCOME.PARTIAL, out.because);
    // The loaded-verify actually ran on the dead path (guards against it being skipped).
    assert.ok(calls.some((c) => c[0] === '/bin/launchctl' && c[1][0] === 'print'),
      'the dead-start never confirmed the job was loaded, so a silent no-load is invisible');
    assert.doesNotMatch(out.because, /starting\b/, 'it claims a start that did not take');
    assert.ok(!disruption.active(name) && !disruption.read(name).found, 'a silently-unloaded dead start was left marked restarting (#4006: a failed START is not a failed restart, so its record is cleared)');
  } finally {
    remove.setRunner(null);
    status.setPaneSource(null);
    disruption.clear(name);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// #2019: restart records the deliberate-disruption signal (and clears it if the
// kill fails). This is the ONE integration seam the isolated disruption.test.js
// and status.disruption-2019.test.js cannot see -- the production PRODUCER of the
// signal. Without these, a regression in the begin/clear placement passes the
// whole suite (challenge iter 1).
// ─────────────────────────────────────────────────────────────────────────────

test('#2019: a successful restart records a fresh disruption carrying the cause', () => {
  const name = madeAgent('disrupted');
  boardShows(name, name);
  const calls = world();
  try {
    disruption.clear(name); // start from a known-empty state
    const out = mac.restart(name, 'model');
    assert.equal(out.outcome, remove.OUTCOME.RESTARTED, out.because);
    // The board would misread the dead pane as "gone" without this record.
    const rec = disruption.active(name);
    assert.ok(rec, 'a successful restart left no disruption record');
    assert.equal(rec.cause, 'model');
    assert.ok(calls.find((c) => c[1][0] === 'kill-session'), 'sanity: the kill ran');
  } finally {
    remove.setRunner(null);
    status.setPaneSource(null);
    disruption.clear(name);
  }
});

test('#2019: a restart that defaults its cause records "restart"', () => {
  const name = madeAgent('disrupted-default');
  boardShows(name, name);
  world();
  try {
    disruption.clear(name);
    const out = mac.restart(name); // no cause -> the generic
    assert.equal(out.outcome, remove.OUTCOME.RESTARTED, out.because);
    assert.equal(disruption.active(name).cause, 'restart');
  } finally {
    remove.setRunner(null);
    status.setPaneSource(null);
    disruption.clear(name);
  }
});

test('#2019: a restart whose kill FAILS (PARTIAL) leaves NO record -- a still-live agent is never marked restarting', () => {
  const name = madeAgent('disrupted-partial');
  boardShows(name, name);
  // sessionSurvives: the look-again after the kill still finds the session, so
  // `ended` is false and restartInner returns PARTIAL. The agent is still
  // running the old instructions -- it must NOT read as restarting.
  world({ sessionSurvives: true });
  try {
    disruption.clear(name);
    const out = mac.restart(name, 'provider');
    assert.equal(out.outcome, remove.OUTCOME.PARTIAL, out.because);
    assert.equal(disruption.active(name), null, 'a failed kill left a stale disruption record');
    assert.equal(disruption.read(name).found, false, 'the record was written but not cleared');
  } finally {
    remove.setRunner(null);
    status.setPaneSource(null);
    disruption.clear(name);
  }
});

test('#2019: a restart REFUSED on an untied window records nothing (never reaches begin)', () => {
  const name = madeAgent('disrupted-untied');
  // A window that borrows the name but carries no matching claim: FOUND, not OURS.
  status.setPaneSource(() => fleet.line({ session: name, claim: '', title: '✳ Claude Code' }));
  world();
  try {
    disruption.clear(name);
    const out = mac.restart(name, 'restart');
    assert.equal(out.outcome, remove.OUTCOME.REFUSED, out.because);
    assert.equal(disruption.active(name), null, 'a refused restart wrote a disruption record');
  } finally {
    remove.setRunner(null);
    status.setPaneSource(null);
    disruption.clear(name);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// #169: removal takes back exactly the trust line creation recorded as ours
// ─────────────────────────────────────────────────────────────────────────────

const trust = require('./trust');
const CLAUDE_CONFIG = process.env.AGENT_WORKFORCE_CLAUDE_CONFIG;
/* trustFolder refuses on an absent config by design (a machine that never
   ran Claude Code must not have one fabricated), so each fixture seeds the
   minimal real shape first. */
const seedClaudeConfig = () => fs.writeFileSync(CLAUDE_CONFIG, JSON.stringify({ projects: {} }));
const readTrustValue = (name) => {
  const data = JSON.parse(fs.readFileSync(CLAUDE_CONFIG, 'utf8'));
  const key = Object.keys(data.projects || {}).find((k) => k.endsWith('/' + name));
  return key === undefined ? undefined
    : (data.projects[key] && data.projects[key][trust.KEY]);
};

test('removal restores the trust line creation wrote, and drops the record (#169)', () => {
  seedClaudeConfig();
  const name = madeAgent('trusted-gone');
  assert.equal(readTrustValue(name), true, 'the fixture creation did not write the trust line at all');
  assert.ok(trust.recordedWrite(name), 'creation did not record its write, so removal has nothing to act on');

  boardShows(name, name);
  world();
  remove.setDryRun(false);
  const r = mac.remove(name);
  assert.equal(r.outcome, remove.OUTCOME.REMOVED, r.because);
  assert.ok(r.steps.some((s) => s.label === 'took back the folder trust' && s.ok === true),
    'the take-back is not in the steps, so nobody can see it happened');
  /* The folder had no prior entry, so the restore is a delete: no key, and
     the whole entry gone with it. */
  assert.equal(readTrustValue(name), undefined,
    'the line we wrote survived its own removal, the exact stale line #169 documents');
  assert.equal(trust.recordedWrite(name), null, 'the record outlived the line it described');
});

test('no record means the line is left alone, which is the person-owned direction (#169)', () => {
  seedClaudeConfig();
  const name = madeAgent('trusted-stays');
  trust.dropRecord(name);   // an agent from before the record existed
  boardShows(name, name);
  world();
  remove.setDryRun(false);
  const r = mac.remove(name);
  assert.equal(r.outcome, remove.OUTCOME.REMOVED, r.because);
  assert.ok(!r.steps.some((s) => s.label === 'took back the folder trust'),
    'a removal with no record still touched another tool’s config');
  assert.equal(readTrustValue(name), true,
    'a line nothing recorded as ours was deleted; that is somebody’s answer');
});

test('a dry-run removal leaves the line AND the record exactly as found (#169)', () => {
  /* The first draft really edited claude.json and really burned the retry
     record during a dry run, while reporting nothing was touched. The pin
     is the pair: both artifacts byte-identical after a dry remove. */
  seedClaudeConfig();
  const name = madeAgent('trusted-dry');
  boardShows(name, name);
  /* NO runner: dry-run is only dry when nothing injected a runner (the
     module's own markDryRun gate), and world() installs one. */
  remove.setRunner(null);
  remove.setDryRun(true);
  const before = fs.readFileSync(CLAUDE_CONFIG, 'utf8');
  const r = mac.remove(name);
  assert.equal(r.dryRun, true, 'the fixture did not actually dry-run');
  assert.equal(fs.readFileSync(CLAUDE_CONFIG, 'utf8'), before,
    'a dry-run removal edited another tool\u2019s config for real');
  assert.ok(trust.recordedWrite(name), 'a dry-run removal burned the retry record for real');
  /* Leaving dry-run demands a runner (the module refuses otherwise, so a
     test cannot strand the suite pointing live); reinstall one first. */
  world();
  remove.setDryRun(false);
});

/* kosmos#8322: the second trust key a launch wrote while the main key was already true (an 8.3 or subst spelling on
   Windows) is on its own record, and a removal takes back only it. The key here is any other absolute path: the
   removal acts on what the record names, so these arms hold on every host, not only one that makes short names. */
const alsoKey = (name) => nodePath.resolve(process.env.AGENT_WORKFORCE_WORKERS, '..', 'SHORT~1', name).split(nodePath.sep).join('/');
function seedAlsoLine(name) {
  const data = JSON.parse(fs.readFileSync(CLAUDE_CONFIG, 'utf8'));
  data.projects[alsoKey(name)] = { [trust.KEY]: true };
  fs.writeFileSync(CLAUDE_CONFIG, JSON.stringify(data));
  trust.dropAlsoRecord(name);
  assert.equal(trust.recordAlsoWrite(name, { ok: true, already: true, also: { key: alsoKey(name), madeEntry: true, forgettable: true } }), true,
    'the fixture also-record did not take');
}

test('kosmos#8322 a removal takes back the recorded second key, and only then drops its record', () => {
  seedClaudeConfig();
  const name = madeAgent('trusted-also');
  trust.dropRecord(name);   // the main key is the person's: no main record, so the main line must survive
  seedAlsoLine(name);
  boardShows(name, name);
  world();
  remove.setDryRun(false);
  const r = mac.remove(name);
  assert.equal(r.outcome, remove.OUTCOME.REMOVED, r.because);
  assert.ok(r.steps.some((s) => s.label === 'took back the folder trust for its short path' && s.ok === true),
    'the take-back is not in the steps: ' + r.steps.map((s) => s.label).join(' | '));
  assert.ok(!r.steps.some((s) => s.label === 'took back the folder trust'), 'no main record, so no main take-back');
  const projects = JSON.parse(fs.readFileSync(CLAUDE_CONFIG, 'utf8')).projects;
  assert.equal(alsoKey(name) in projects, false, 'the short line we made outlived its removal');
  assert.equal(readTrustValue(name), true, 'the main line, the person\'s, was taken');
  assert.equal(trust.recordedAlsoWrite(name), null, 'the record outlived the line it described');
});

test('kosmos#8322 a second key recorded against ANOTHER config file (the launch task\'s) is taken back there, never in the board\'s', () => {
  /* On Windows the record is written by the agent's own task, whose CONFIG() can be another file than the board's (a
     board that inherited CLAUDE_CONFIG_DIR). The removal edits the file the record names. */
  seedClaudeConfig();
  const name = madeAgent('trusted-also-file');
  trust.dropRecord(name);
  const other = nodePath.join(nodePath.dirname(CLAUDE_CONFIG), 'task-own.claude.json');
  fs.writeFileSync(other, JSON.stringify({ projects: { [alsoKey(name)]: { [trust.KEY]: true } } }));
  const board = JSON.parse(fs.readFileSync(CLAUDE_CONFIG, 'utf8'));
  board.projects[alsoKey(name)] = { [trust.KEY]: true };   // a same-spelled line in the board's file: not ours
  fs.writeFileSync(CLAUDE_CONFIG, JSON.stringify(board));
  const prev = process.env.AGENT_WORKFORCE_CLAUDE_CONFIG;
  process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = other;   // the task's view, while it records
  try {
    trust.dropAlsoRecord(name);
    assert.equal(trust.recordAlsoWrite(name, { ok: true, already: true, also: { key: alsoKey(name), madeEntry: true, forgettable: true } }), true);
  } finally { process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = prev; }
  assert.equal(trust.recordedAlsoWrite(name).config, other);
  boardShows(name, name);
  world();
  remove.setDryRun(false);
  const r = mac.remove(name);
  assert.equal(r.outcome, remove.OUTCOME.REMOVED, r.because);
  assert.ok(r.steps.some((s) => s.label === 'took back the folder trust for its short path' && s.ok === true));
  assert.equal(alsoKey(name) in JSON.parse(fs.readFileSync(other, 'utf8')).projects, false, 'the line in the recorded file outlived its removal');
  assert.equal(JSON.parse(fs.readFileSync(CLAUDE_CONFIG, 'utf8')).projects[alsoKey(name)][trust.KEY], true,
    'the same-spelled line in the board\'s own config was taken: that file was never written by this launch');
  assert.equal(trust.recordedAlsoWrite(name), null);
  fs.rmSync(other, { force: true });
});

test('kosmos#8322 a dry-run removal leaves the second key AND its record exactly as found; no record, no step', () => {
  seedClaudeConfig();
  const name = madeAgent('trusted-also-dry');
  seedAlsoLine(name);
  boardShows(name, name);
  remove.setRunner(null);
  remove.setDryRun(true);
  const before = fs.readFileSync(CLAUDE_CONFIG, 'utf8');
  const r = mac.remove(name);
  assert.equal(r.dryRun, true, 'the fixture did not actually dry-run');
  assert.equal(fs.readFileSync(CLAUDE_CONFIG, 'utf8'), before, 'a dry-run removal edited another tool\u2019s config for real');
  assert.ok(trust.recordedAlsoWrite(name), 'a dry-run removal burned the also-record for real');
  world();
  remove.setDryRun(false);

  trust.dropAlsoRecord(name);
  const r2 = mac.remove(name);
  assert.equal(r2.outcome, remove.OUTCOME.REMOVED, r2.because);
  assert.ok(!r2.steps.some((s) => s.label === 'took back the folder trust for its short path'), 'a removal with no also-record showed the step');
  assert.equal(JSON.parse(fs.readFileSync(CLAUDE_CONFIG, 'utf8')).projects[alsoKey(name)][trust.KEY], true,
    'a line nothing recorded as ours was deleted');
});

test('a creation that did not record drops a stale record for its name (#169)', () => {
  /* The stale-record exposure: a record from a previous incarnation, plus
     a fresh creation whose trust write records nothing because the person
     already answered the prompt for that folder themselves (already=true).
     The old record must not survive to delete THEIR answer at removal. */
  const name = 'trusted-reborn';
  /* The folder must NOT pre-exist (creation refuses a leftover folder),
     so the key is predicted: the workers root's realpath plus the name is
     exactly what trustFolder will resolve once creation makes the folder. */
  fs.mkdirSync(process.env.AGENT_WORKFORCE_WORKERS, { recursive: true });
  /* #570: ...spelled the way `trustFolder` spells it. Its key is FORWARD-SLASHED
     on every host, deliberately -- Claude Code writes its own project keys that
     way and does not read a backslashed one (trust.js measures this on Windows,
     both arms). A fixture that predicts `C:\...\name` seeds an answer under a key
     nothing looks up, so creation finds no prior answer, writes its own, and the
     ghost record correctly survives -- the test fails describing a defect that is
     in the fixture. Inert on POSIX, where sep is already '/'.
     #4269: and resolved with `realpathSync.native`, the call `trustFolder` makes.
     On Windows the JS `realpathSync` keeps an 8.3 short name as given
     (C:/Users/RUNNER~1/...) while the native call expands it (runneradmin), so
     the JS spelling seeds the answer under a key creation never looks up: the
     same fixture defect as the separator, one step further along. The same
     answer as the JS call on macOS for this temp root. */
  const wdKey = nodePath.join(fs.realpathSync.native(process.env.AGENT_WORKFORCE_WORKERS), name)
    .split(nodePath.sep).join('/');
  /* The person's own answer, in place BEFORE the creation, and the ghost
     of an earlier incarnation's record. */
  fs.writeFileSync(CLAUDE_CONFIG, JSON.stringify({
    projects: { [wdKey]: { [trust.KEY]: true } },
  }));
  trust.recordWrite(name, { key: wdKey, madeEntry: true });
  assert.ok(trust.recordedWrite(name), 'the fixture ghost record did not take');

  madeAgent(name);
  assert.equal(trust.recordedWrite(name), null,
    'a stale record survived a creation that did not write, and would delete the person\u2019s own answer at the next removal');
  assert.equal(readTrustValue(name), true, 'the person\u2019s own answer did not survive the creation');
});

test('a value the person changed in the gap is left, and the record retires (#169)', () => {
  seedClaudeConfig();
  const name = madeAgent('trusted-changed');
  /* The person answered the prompt themselves after us: the line is no
     longer purely ours, and forgetFolder’s only-if-it-still-says-yes
     guard is what this pins at the removal distance. */
  const data = JSON.parse(fs.readFileSync(CLAUDE_CONFIG, 'utf8'));
  const key = Object.keys(data.projects).find((k) => k.endsWith('/' + name));
  data.projects[key][trust.KEY] = false;
  fs.writeFileSync(CLAUDE_CONFIG, JSON.stringify(data));

  boardShows(name, name);
  world();
  remove.setDryRun(false);
  const r = mac.remove(name);
  assert.equal(r.outcome, remove.OUTCOME.REMOVED, r.because);
  assert.equal(readTrustValue(name), false, 'the person’s own later answer was overwritten');
  assert.equal(trust.recordedWrite(name), null,
    'the record survived although nothing ours remains, so a future removal would act again');
});

// ─────────────────────────────────────────────────────────────────────────────
// #2323: removing an agent must REVOKE its sender token, so a removed agent that
// is still beating (guaranteed for a REMOTE agent, whose process removal cannot
// stop) can no longer authenticate via resolveAgentSender's paneless arm.
// End-to-end so it proves the revoke keys on the SAME name the token is minted
// under (a key mismatch would silently leave the token live).
// ─────────────────────────────────────────────────────────────────────────────
const sendertoken = require('./sendertoken');

test('#2323: removing an agent revokes its sender token (a removed agent stops resolving)', () => {
  const name = madeAgent('revoke-on-remove');
  boardShows(name, name);
  const minted = sendertoken.mint(name);
  assert.equal(minted.ok, true, 'precondition: token minted');
  assert.equal(sendertoken.resolveName(minted.token).ok, true,
    'precondition: the token resolves to the agent before removal');

  world();
  remove.setDryRun(false);
  assert.equal(mac.remove(name).outcome, remove.OUTCOME.REMOVED, 'precondition: the agent was removed');

  // The fix: the token no longer resolves. If removal did not revoke it (or
  // revoked the wrong key), resolveName would still return ok:true here.
  assert.equal(sendertoken.resolveName(minted.token).ok, false,
    'the removed agent\'s token still resolves -- removal did not revoke it, or revoked the wrong key');
});

test('#2323: restoring after removal is unaffected (a fresh token is minted on relaunch; revoke-on-remove does not break reversibility)', () => {
  const name = madeAgent('revoke-then-restore');
  boardShows(name, name);
  const minted = sendertoken.mint(name);
  world();
  remove.setDryRun(false);
  assert.equal(mac.remove(name).outcome, remove.OUTCOME.REMOVED);
  assert.equal(sendertoken.resolveName(minted.token).ok, false, 'the old token was revoked on removal');

  const back = world();
  remove.setDryRun(false);
  assert.equal(mac.restore(name).outcome, remove.OUTCOME.RESTORED, 'restore still works after a revoking removal');
  assert.equal(remove.isRemoved(name), false, 'the agent is back');
  // A fresh mint (what a relaunch does) resolves; the revoked one stays dead.
  const fresh = sendertoken.mint(name);
  assert.equal(sendertoken.resolveName(fresh.token).ok, true, 'a freshly minted token resolves after restore');
  assert.equal(sendertoken.resolveName(minted.token).ok, false, 'the pre-removal token stays revoked');
});

test('#4006: a job that did not load on the first bootstrap is tried once more, and a second-try load is a real RESTARTED', () => {
  /* Josh's Grok agent (2026-09-26), the second #3418-class case: bootout, bootstrap, and the job not loaded,
     while a bootstrap by hand minutes later worked at once. The restart now tries once more before giving up. */
  const name = madeAgent('secondtry');
  boardShows(name, name);
  let bootstraps = 0;
  let prints = 0;
  remove.setRunner((file, args) => {
    const cmd = args && args[0];
    if (cmd === 'has-session') return { ok: false, code: 1 };
    if (cmd === 'bootstrap') { bootstraps += 1; return { ok: true, stdout: '' }; }
    if (cmd === 'print') { prints += 1; return prints === 1 ? { ok: false, code: 113 } : { ok: true, stdout: 'state = running' }; }
    return { ok: true, stdout: '' };
  });
  try {
    const out = mac.restart(name);
    assert.equal(out.outcome, remove.OUTCOME.RESTARTED, out.because);
    assert.equal(bootstraps, 2, 'the job was not bootstrapped a second time');
    assert.equal(disruption.read(name).failed, undefined, 'a restart that came back on the second try was marked failed');
  } finally {
    remove.setRunner(null);
    status.setPaneSource(null);
    disruption.clear(name);
  }
});

test('#4006: a burst of failing restarts waits once, not once each (the wait blocks the whole board)', () => {
  const a = madeAgent('burstone');
  const b = madeAgent('bursttwo');
  boardShows(a, a);
  remove.setRunner((file, args) => {
    const cmd = args && args[0];
    if (cmd === 'has-session') return { ok: false, code: 1 };
    if (cmd === 'bootstrap') return { ok: true, stdout: '' };
    if (cmd === 'print') return { ok: false, code: 113 };
    return { ok: true, stdout: '' };
  });
  const was = process.env.AGENT_WORKFORCE_RELAUNCH_RETRY_MS;
  process.env.AGENT_WORKFORCE_RELAUNCH_RETRY_MS = '1500';
  try {
    mac.restart(a);                       // may wait (or not, if another failure waited moments ago)
    boardShows(b, b);
    const t0 = Date.now();
    const out = mac.restart(b);           // the second failure in the burst must not wait again
    const took = Date.now() - t0;
    assert.equal(out.outcome, remove.OUTCOME.PARTIAL, out.because);
    assert.ok(took < 700, `the second failing restart in a burst waited again (${took}ms)`);
  } finally {
    if (was === undefined) delete process.env.AGENT_WORKFORCE_RELAUNCH_RETRY_MS; else process.env.AGENT_WORKFORCE_RELAUNCH_RETRY_MS = was;
    remove.setRunner(null);
    status.setPaneSource(null);
    disruption.clear(a); disruption.clear(b);
  }
});

test('#4006: when both tries fail, what launchd said (bootstrap code and stderr, and print) is kept in the failed record', () => {
  const name = madeAgent('bothfail');
  boardShows(name, name);
  let bootstraps = 0;
  remove.setRunner((file, args) => {
    const cmd = args && args[0];
    if (cmd === 'has-session') return { ok: false, code: 1 };
    if (cmd === 'bootstrap') { bootstraps += 1; return { ok: false, code: 5, stderr: 'Bootstrap failed: 5: Input/output error', stdout: '' }; }
    if (cmd === 'print') return { ok: false, code: 113, stderr: 'Could not find service in domain for port', stdout: '' };
    return { ok: true, stdout: '' };
  });
  try {
    const out = mac.restart(name);
    assert.equal(out.outcome, remove.OUTCOME.PARTIAL, out.because);
    assert.equal(bootstraps, 2, 'the second try did not happen');
    const rec = JSON.parse(fs.readFileSync(disruption.fileFor(name), 'utf8'));
    assert.ok(rec.failedAt, 'the record is not marked failed: ' + JSON.stringify(rec));
    assert.equal(rec.diagnostics.bootstrap.code, 5);
    assert.match(rec.diagnostics.bootstrap.stderr, /Input\/output error/);
    assert.equal(rec.diagnostics.print.code, 113);
    assert.match(rec.diagnostics.print.text, /Could not find service/);
  } finally {
    remove.setRunner(null);
    status.setPaneSource(null);
    disruption.clear(name);
  }
});

test('#4006: removing an agent clears a failed-restart record, so it never shows on a later agent of that name', () => {
  const name = madeAgent('failedthenremoved');
  disruption.begin(name, 'restart');
  disruption.fail(name, null);
  assert.equal(disruption.read(name).failed, true, 'precondition: the failed record is on file');
  boardShows(name, name);
  world();
  remove.setDryRun(false);
  const r = mac.remove(name);
  assert.equal(r.outcome, remove.OUTCOME.REMOVED, r.because);
  assert.equal(disruption.read(name).found, false, 'the failed record outlived the removal');
});

test('#4006: the person\'s own Restart of a no-pane agent that fails again keeps the failure on its card', () => {
  const name = madeAgent('retryfails');
  status.setPaneSource(() => '');   // no session: the restart is a fromDead start
  remove.setRunner((file, args) => {
    const cmd = args && args[0];
    if (cmd === 'bootstrap') return { ok: true, stdout: '' };
    if (cmd === 'print') return { ok: false, code: 113 };
    return { ok: true, stdout: '' };
  });
  try {
    disruption.begin(name, 'restart');
    disruption.fail(name, null);   // the automatic restart already failed
    const out = mac.restart(name, 'restart', { startIfDead: true });
    assert.equal(out.outcome, remove.OUTCOME.PARTIAL, out.because);
    assert.equal(disruption.read(name).failed, true, 'a second failure wiped the failed record');
    // CONTROL: a never-failed agent whose start fails keeps the ordinary clear.
    disruption.clear(name);
    const again = mac.restart(name, 'restart', { startIfDead: true });
    assert.equal(again.outcome, remove.OUTCOME.PARTIAL, again.because);
    assert.equal(disruption.read(name).found, false, 'a failed plain START was marked as a failed restart');
  } finally {
    remove.setRunner(null);
    status.setPaneSource(null);
    disruption.clear(name);
  }
});

// #4624: room posts held for a member are forgotten when it is removed, so a later agent created under the
// same name is never told about a room it was not in.
test('#4624: removing an agent forgets the room posts held for it', () => {
  const roomhold = require('./roomhold');
  const name = madeAgent('held-on-remove');
  boardShows(name, name);
  assert.equal(roomhold.hold(name, 'lease', 'm4'), true, 'precondition: a post was held');
  assert.deepEqual(roomhold.heldIn(name, 'lease'), ['m4']);
  world();
  remove.setDryRun(false);
  assert.equal(mac.remove(name).outcome, remove.OUTCOME.REMOVED, 'precondition: the agent was removed');
  assert.deepEqual(roomhold.heldProjects(name), [], 'removal left the held posts for whoever takes the name next');
});

/* #4964: launchd as MEASURED on Agent1s (0.7.16): bootout returns at once, the job then stays loaded (state =
   SIGTERMed, print still answers) while its supervisor shuts down, and only then is gone. A bootstrap in that gap
   answers 5 ("already loaded") and changes nothing. Modelled here on the clock, so the restart meets it as it did:
   Josh's "Switch & Restart to Gemini" agents ran on unsupervised, with no job, unreachable from the page. */
function dyingLaunchd(dieMs, opts = {}) {
  const m = { state: 'loaded', goneAt: 0, bootstraps: 0, prints: 0 };
  const tick = () => { if (m.state === 'dying' && Date.now() >= m.goneAt) m.state = 'gone'; };
  m.runner = (file, args) => {
    const cmd = args && args[0];
    tick();
    if (cmd === 'has-session') return { ok: false, code: 1 };
    if (file !== '/bin/launchctl') return { ok: true, stdout: '' };
    if (cmd === 'bootout') {
      if (opts.bootoutFails) return { ok: false, code: 1, stderr: 'Boot-out failed: 1: Operation not permitted' };
      if (m.state === 'loaded') { m.state = 'dying'; m.goneAt = Date.now() + dieMs; }
      return { ok: true, stdout: '' };
    }
    if (cmd === 'print') {
      m.prints += 1;
      if (m.state === 'gone') return { ok: false, code: 113, stderr: 'Could not find service' };
      // opts.printHiccup: the first print after a bootstrap that loaded fails once (a timeout), though the job runs
      if (opts.printHiccup && m.bootstraps === 1 && m.state === 'loaded' && !m.hiccuped) { m.hiccuped = true; return { ok: false, code: null, stderr: '' }; }
      // opts.flaky: print itself fails (a timeout) while the job is dying, which says nothing about the job
      if (m.state === 'dying' && opts.flaky) return { ok: false, code: null, stderr: '' };
      return { ok: true, stdout: m.state === 'dying' ? 'state = SIGTERMed' : 'state = running' };
    }
    if (cmd === 'bootstrap') { m.bootstraps += 1; if (m.state !== 'gone') return { ok: false, code: 5, stderr: 'Bootstrap failed: 5: Input/output error' }; m.state = 'loaded'; return { ok: true, stdout: '' }; }
    return { ok: true, stdout: '' };
  };
  m.settle = () => { const until = m.goneAt + 50; while (Date.now() < until) { /* let the old job finish going */ } tick(); };
  return m;
}
function withUnloadWait(ms, fn, burstMs) {
  const keys = ['AGENT_WORKFORCE_UNLOAD_WAIT_MS', 'AGENT_WORKFORCE_RELAUNCH_RETRY_MS', 'AGENT_WORKFORCE_UNLOAD_BURST_MS'];
  const was = keys.map((k) => process.env[k]);
  process.env.AGENT_WORKFORCE_UNLOAD_WAIT_MS = String(ms);
  process.env.AGENT_WORKFORCE_RELAUNCH_RETRY_MS = '0';   // the #4006 second try, at once: it is not what is tested
  if (burstMs !== undefined) process.env.AGENT_WORKFORCE_UNLOAD_BURST_MS = String(burstMs);
  try { return fn(); } finally {
    keys.forEach((k, i) => { if (was[i] === undefined) delete process.env[k]; else process.env[k] = was[i]; });
  }
}

test('#4964: a restart waits for launchd to finish unloading the old job, so the new one is really loaded afterwards', () => {
  const name = madeAgent('unloadwait');
  boardShows(name, name);
  const m = dyingLaunchd(300);
  remove.setRunner(m.runner);
  try {
    const out = withUnloadWait(3000, () => mac.restart(name, 'provider'));
    assert.equal(out.outcome, remove.OUTCOME.RESTARTED, out.because);
    m.settle();
    assert.equal(m.state, 'loaded', 'the restart said RESTARTED and the agent was left with no launchd job');
    assert.equal(m.bootstraps, 1, 'the bootstrap was not sent once, after the old job had gone');
  } finally {
    remove.setRunner(null);
    status.setPaneSource(null);
    disruption.clear(name);
  }
});

test('#4964 CONTROL: without the wait, the same launchd leaves the agent with no job while the restart says RESTARTED', () => {
  const name = madeAgent('unloadnowait');
  boardShows(name, name);
  const m = dyingLaunchd(300);
  remove.setRunner(m.runner);
  try {
    const out = withUnloadWait(0, () => mac.restart(name, 'provider'));
    m.settle();
    assert.equal(out.outcome, remove.OUTCOME.RESTARTED, 'CONTROL: the model no longer reproduces the measured lie');
    assert.equal(m.state, 'gone', 'CONTROL: the model no longer reproduces the measured race');
  } finally {
    remove.setRunner(null);
    status.setPaneSource(null);
    disruption.clear(name);
  }
});

test('#4964: a job still held when the wait runs out is bootstrapped anyway, and its "already loaded" is not taken as a restart', () => {
  const name = madeAgent('unloadstuck');
  boardShows(name, name);
  const m = dyingLaunchd(60 * 60 * 1000);   // never gone within the test
  remove.setRunner(m.runner);
  try {
    const t0 = Date.now();
    const out = withUnloadWait(200, () => mac.restart(name, 'provider'));
    assert.ok(Date.now() - t0 < 5000, 'the wait was not bounded');
    assert.ok(m.bootstraps >= 1, 'it never tried to start the agent');
    assert.equal(out.outcome, remove.OUTCOME.PARTIAL, 'a restart whose only answer was the dying job said it restarted');
    assert.equal(m.bootstraps, 2, 'the #4006 second try did not run');
  } finally {
    remove.setRunner(null);
    status.setPaneSource(null);
    disruption.clear(name);
  }
});

test('#4964: a job still held when its launch file is gone is not taken as restarted (no bootstrap was ever sent)', () => {
  const name = madeAgent('unloadnoplist');
  boardShows(name, name);
  const m = dyingLaunchd(60 * 60 * 1000);
  remove.setRunner(m.runner);
  try {
    const job = mac.jobFor(name);
    assert.ok(job && job.plist, 'precondition: the fixture has a launch file');
    const real = m.runner;
    // the launch file goes once the old job is booted out (removed by hand while it shuts down)
    remove.setRunner((file, args) => { if (args && args[0] === 'bootout' && fs.existsSync(job.plist)) fs.rmSync(job.plist); return real(file, args); });
    const out = withUnloadWait(200, () => mac.restart(name, 'provider'));
    assert.equal(m.bootstraps, 0, 'precondition: a launch file that is gone is never bootstrapped');
    assert.equal(out.outcome, remove.OUTCOME.PARTIAL, 'the dying job\'s print read as the agent restarted');
  } finally {
    remove.setRunner(null);
    status.setPaneSource(null);
    disruption.clear(name);
  }
});

test('#4964: a restart whose new job loaded is not turned into a failure by one print that failed (no second wait on our own job)', () => {
  const name = madeAgent('unloadhiccup');
  boardShows(name, name);
  const m = dyingLaunchd(100, { printHiccup: true });
  remove.setRunner(m.runner);
  try {
    remove.resetUnloadWaitsForTests();
    const t0 = Date.now();
    const out = withUnloadWait(3000, () => mac.restart(name, 'provider'));
    assert.ok(m.hiccuped, 'precondition: the confirming print never failed');
    assert.equal(out.outcome, remove.OUTCOME.RESTARTED, 'a running agent was put on the failed card: ' + out.because);
    assert.ok(Date.now() - t0 < 1500, `the second try waited ${Date.now() - t0} ms on the agent's own new job`);
  } finally {
    remove.setRunner(null);
    status.setPaneSource(null);
    disruption.clear(name);
  }
});

test('#4964: a bootout that failed is not waited on, and the old job\'s "already loaded" is not a restart', () => {
  const name = madeAgent('unloadbootoutfail');
  boardShows(name, name);
  const m = dyingLaunchd(100, { bootoutFails: true });
  remove.setRunner(m.runner);
  try {
    remove.resetUnloadWaitsForTests();
    const t0 = Date.now();
    const out = withUnloadWait(3000, () => mac.restart(name, 'provider'));
    assert.ok(Date.now() - t0 < 1500, `it waited ${Date.now() - t0} ms on a job nothing asked to stop`);
    assert.ok(m.bootstraps >= 1, 'it never tried to start the agent');
    assert.equal(out.outcome, remove.OUTCOME.PARTIAL, 'the old job, never stopped, read as the agent restarted');
    assert.match(out.because, /macOS would not stop its launch job, so the restart did not take effect/, 'told the agent is not running while its old job runs on');
  } finally {
    remove.setRunner(null);
    status.setPaneSource(null);
    disruption.clear(name);
  }
});

test('#4964: a print that fails for another reason (a timeout) is not read as the job being gone', () => {
  const name = madeAgent('unloadflaky');
  boardShows(name, name);
  const m = dyingLaunchd(300, { flaky: true });
  remove.setRunner(m.runner);
  try {
    const out = withUnloadWait(3000, () => mac.restart(name, 'provider'));
    assert.equal(out.outcome, remove.OUTCOME.RESTARTED, out.because);
    m.settle();
    assert.equal(m.state, 'loaded', 'a failed print ended the wait and the bootstrap met the dying job');
    assert.equal(m.bootstraps, 1, 'the bootstrap was not sent once, after the old job had gone');
  } finally {
    remove.setRunner(null);
    status.setPaneSource(null);
    disruption.clear(name);
  }
});

test('#4964: a burst of restarts waits at most the burst allowance; the rest end PARTIAL, never a RESTARTED with no job', () => {
  const a = madeAgent('unloadbursta');
  const b = madeAgent('unloadburstb');
  boardShows(a, a);
  const ma = dyingLaunchd(60 * 60 * 1000);
  const mb = dyingLaunchd(60 * 60 * 1000);
  try {
    remove.resetUnloadWaitsForTests();   // earlier tests' waits must not have spent this test's allowance
    remove.setRunner(ma.runner);
    const tA = Date.now();
    const outA = withUnloadWait(2000, () => mac.restart(a, 'provider'), 2500);
    assert.ok(Date.now() - tA >= 2400, `precondition: the first restart did not wait (${Date.now() - tA} ms)`);
    assert.equal(outA.outcome, remove.OUTCOME.PARTIAL, outA.because);
    boardShows(b, b);
    remove.setRunner(mb.runner);
    const t0 = Date.now();
    const outB = withUnloadWait(2000, () => mac.restart(b, 'provider'), 2500);
    assert.ok(Date.now() - t0 < 1200, `the second restart waited ${Date.now() - t0} ms past the spent allowance`);
    assert.equal(outB.outcome, remove.OUTCOME.PARTIAL, 'past the allowance, the dying job read as a restart');
  } finally {
    remove.setRunner(null);
    status.setPaneSource(null);
    disruption.clear(a);
    disruption.clear(b);
  }
});

test('#4964: a board whose commands are not real (dry run, no runner) does not wait for an unload', () => {
  /* No pane: the restart goes straight to the relaunch (a dry-run board cannot close a window, so an agent with one
     never reaches it). This is the browser checks' Restart on a stopped agent (render-start-agent-3410). */
  const name = madeAgent('unloaddry');
  remove.setRunner(null);   // dry run: every print answers "loaded"
  const was = process.env.AGENT_WORKFORCE_UNLOAD_WAIT_MS;
  delete process.env.AGENT_WORKFORCE_UNLOAD_WAIT_MS;
  try {
    const t0 = Date.now();
    const out = mac.restart(name, 'restart', { startIfDead: true });
    assert.ok(Date.now() - t0 < 3000, `a dry-run restart froze the board for ${Date.now() - t0} ms`);
    assert.ok(out.steps.some((st) => st.label === 'asked it to start again now'), `precondition: the restart never reached the relaunch: ${out.because}`);
  } finally {
    if (was !== undefined) process.env.AGENT_WORKFORCE_UNLOAD_WAIT_MS = was;
    status.setPaneSource(null);
    disruption.clear(name);
  }
});

/* ── #6173: the async restart (an account move's), without blocking the board's thread ──────────────────────────────────────────
 *
 * One restart body, two drivers. These pin the async one: every launchctl and tmux call goes to the async runner
 * (none to the sync one), every wait is a timer (the board's thread keeps turning through it), and its outcome is
 * the sync one's. A sync restart is the control: during it, no timer can fire at all. */
function scriptedLaunchd() {
  /* A job that is held for two prints after bootout, then gone; loaded after its bootstrap; the first loaded check
     fails once, so the #4006 retry wait runs too. */
  const s = { phase: 'up', held: 2, loadedFails: 1 };
  return (file, args) => {
    const cmd = args && args[0];
    if (cmd === 'has-session') return { ok: false, code: 1 };
    if (cmd === 'kill-session') return { ok: true, stdout: '' };
    if (file !== '/bin/launchctl') return { ok: true, stdout: '' };
    if (cmd === 'bootout') { s.phase = 'leaving'; return { ok: true, stdout: '' }; }
    if (cmd === 'bootstrap') { s.phase = 'loaded'; return { ok: true, stdout: '' }; }
    if (cmd === 'print') {
      if (s.phase === 'leaving') { if (s.held-- > 0) return { ok: true, stdout: 'state = SIGTERMed' }; s.phase = 'gone'; }
      if (s.phase === 'gone') return { ok: false, code: 113, stderr: 'Could not find service' };
      if (s.loadedFails-- > 0) return { ok: false, code: 113, stderr: 'Could not find service' };
      return { ok: true, stdout: 'state = running' };
    }
    return { ok: true, stdout: '' };
  };
}
function withWaits(fn) {
  const keys = ['AGENT_WORKFORCE_UNLOAD_WAIT_MS', 'AGENT_WORKFORCE_RELAUNCH_RETRY_MS'];
  const was = keys.map((k) => process.env[k]);
  process.env.AGENT_WORKFORCE_UNLOAD_WAIT_MS = '5000';
  process.env.AGENT_WORKFORCE_RELAUNCH_RETRY_MS = '1500';   // long enough that a blocking wait could not hide, even on a loaded box
  const done = () => keys.forEach((k, i) => { if (was[i] === undefined) delete process.env[k]; else process.env[k] = was[i]; });
  try { const r = fn(); return r && typeof r.then === 'function' ? r.finally(done) : (done(), r); } catch (e) { done(); throw e; }
}
/* The longest stretch the board's thread went without turning, measured by an interval: a blocking call shows as a gap. */
function watchTurns() {
  let last = Date.now(), maxGap = 0, turns = 0;
  const iv = setInterval(() => { const t = Date.now(); maxGap = Math.max(maxGap, t - last); last = t; turns++; }, 5);
  return { stop: () => { clearInterval(iv); maxGap = Math.max(maxGap, Date.now() - last); return { maxGap, turns }; } };
}

test('#6173: an async restart sends every launchctl and tmux call to the async runner and keeps the board turning', async () => {
  const name = madeAgent('asyncrestart');
  boardShows(name, name);
  const sync = [], calls = [];
  remove.setRunner((file, args) => { sync.push([file, args]); return { ok: false, code: 99 }; });   // must never be asked
  const answer = scriptedLaunchd();
  remove.setAsyncRunner(async (file, args) => {
    calls.push([file, args]);
    await new Promise((r) => setTimeout(r, 15));
    return answer(file, args);
  });
  try {
    await withWaits(async () => {
      const w = watchTurns();
      const out = await mac.restartAsync(name);
      const { maxGap, turns } = w.stop();
      assert.equal(out.outcome, remove.OUTCOME.RESTARTED, out.because);
      assert.deepEqual(sync, [], 'a command went through the blocking runner');
      assert.deepEqual(calls.filter((c) => c[0] !== '/bin/launchctl').map((c) => c[1][0]), ['kill-session', 'has-session']);
      assert.deepEqual(calls.filter((c) => c[0] === '/bin/launchctl').map((c) => c[1][0]),
        ['bootout', 'print', 'print', 'print', 'bootstrap', 'print', 'bootstrap', 'print'],
        'the unload wait, the first loaded check, the #4006 retry and the second check, all through the async runner');
      /* The 1.5 s retry wait and the 100 ms unload polls are on timers: a blocking retry would show as a gap that long.
         The bound is well under it and well over a scheduling hiccup on a shared box (review 1). */
      assert.ok(turns > 10, `the board's thread barely turned during the restart (${turns})`);
      assert.ok(maxGap < 1000, `the board's thread was held for ${maxGap} ms in one go`);
    });
  } finally {
    remove.setRunner(null);
    remove.setAsyncRunner(null);
    status.setPaneSource(null);
    disruption.clear(name);
  }
});

test('#6173 control: a sync restart of the same world holds the board for its whole wait (what the async one avoids)', () => {
  const name = madeAgent('syncrestart');
  boardShows(name, name);
  remove.resetForTests();   // an earlier test's retry wait would let this one's skip it (one wait per 10 s burst)
  remove.setRunner(scriptedLaunchd());
  try {
    withWaits(() => {
      let fired = 0;
      const iv = setInterval(() => { fired++; }, 5);
      const started = Date.now();
      const out = mac.restart(name);
      const took = Date.now() - started;
      clearInterval(iv);
      assert.equal(out.outcome, remove.OUTCOME.RESTARTED, out.because);
      assert.equal(fired, 0, 'a timer fired during a synchronous restart');
      assert.ok(took >= 1500, `the sync restart took ${took} ms, less than its own retry wait: the control measures nothing`);
    });
  } finally {
    remove.setRunner(null);
    status.setPaneSource(null);
    disruption.clear(name);
  }
});

test('#6173: a sync restart of an agent an account move is restarting is refused, never run beside it', async () => {
  const name = madeAgent('clashing');
  boardShows(name, name);
  const answer = scriptedLaunchd();
  let release;
  const gate = new Promise((r) => { release = r; });
  remove.setRunner(() => ({ ok: true, stdout: '' }));
  remove.setAsyncRunner(async (file, args) => {
    if (args[0] === 'bootout') await gate;   // hold the async restart mid-way
    return answer(file, args);
  });
  try {
    await withWaits(async () => {
      const running = mac.restartAsync(name);
      await new Promise((r) => setImmediate(r));
      const clash = mac.restart(name);
      assert.equal(clash.outcome, remove.OUTCOME.REFUSED);
      assert.match(clash.because, /is part of an account move that has not finished with it yet, so we left it alone/);
      const removing = mac.remove(name);
      assert.equal(removing.outcome, remove.OUTCOME.REFUSED, 'a removal ran beside an account move\'s restart');
      assert.equal(remove.isRemoved(name), false, 'a refused removal left a removal record');
      const twice = await mac.restartAsync(name);
      assert.equal(twice.outcome, remove.OUTCOME.REFUSED, 'a second async restart of the same agent ran beside the first');
      release();
      const out = await running;
      assert.equal(out.outcome, remove.OUTCOME.RESTARTED, out.because);
      remove.setRunner(scriptedLaunchd());
      assert.notEqual(mac.restart(name).outcome, remove.OUTCOME.REFUSED, 'the agent stayed refused after the move ended');
    });
  } finally {
    remove.setRunner(null);
    remove.setAsyncRunner(null);
    status.setPaneSource(null);
    disruption.clear(name);
  }
});

test('#6173 review 1: an agent a move has not reached yet is held: its own sync restart is refused, the move\'s is not', async () => {
  const name = madeAgent('heldformove');
  boardShows(name, name);
  remove.setRunner(scriptedLaunchd());
  remove.setAsyncRunner(scriptedLaunchd());
  try {
    await withWaits(async () => {
      remove.holdForMove([name]);
      const own = mac.restart(name);
      assert.equal(own.outcome, remove.OUTCOME.REFUSED, 'a held agent was restarted by its own page');
      assert.match(own.because, /is part of an account move that has not finished with it yet, so we left it alone/);
      const moves = await mac.restartAsync(name);
      assert.equal(moves.outcome, remove.OUTCOME.RESTARTED, moves.because);
      remove.releaseFromMove(name);
      remove.setRunner(scriptedLaunchd());
      assert.notEqual(mac.restart(name).outcome, remove.OUTCOME.REFUSED, 'the agent stayed held after its release');
    });
  } finally {
    remove.releaseFromMove(name);
    remove.setRunner(null);
    remove.setAsyncRunner(null);
    status.setPaneSource(null);
    disruption.clear(name);
  }
});

test('#6173 review 1: the real execFile half of the async driver keeps the exit code and output launchctl callers read', async () => {
  const exec = remove._execAsyncForTests;
  /* node itself as the real process (review 2): it is on every runner, Windows included, where there is no /bin/sh. */
  const node = (code) => [process.execPath, ['-e', code]];
  assert.deepEqual(await exec(...node('process.stdout.write("up")')), { ok: true, stdout: 'up' });
  /* bootout answers 3 for a job that is not loaded, kill-session 1 for no session: the code is how they are told apart. */
  assert.deepEqual(await exec(...node('process.stdout.write("said"); process.stderr.write("why"); process.exit(3)')),
    { ok: false, code: 3, stdout: 'said', stderr: 'why' });
  const missing = await exec(nodePath.join(os.tmpdir(), 'no-such-launchctl-6173'), []);
  assert.equal(missing.ok, false);
  assert.equal(missing.code, null, 'a command that is not there has no exit code');
  /* Review 5: a process that ignores SIGTERM still ends at its limit (SIGKILL), so a hold waiting on it ends too. */
  const t0 = Date.now();
  const stubborn = await exec(...node('process.on("SIGTERM", () => {}); setTimeout(() => {}, 30000)'), { timeout: 300 });
  assert.ok(Date.now() - t0 < 6000, `a command that ignored SIGTERM ran ${Date.now() - t0} ms past a 300 ms limit`);
  assert.equal(stubborn.ok, false);
  assert.equal(stubborn.code, null, 'a command that ignored SIGTERM was not ended at its limit');
  const slow = await exec(...node('setTimeout(() => {}, 5000)'), { timeout: 200 });
  assert.equal(slow.ok, false);
  assert.equal(slow.code, null, 'a command killed at its time limit has no exit code');
});

test('#6173 Liu Kang m5486: removing an agent a move still holds is refused before any command runs, and released it is not', async () => {
  const name = madeAgent('removeinmove');
  boardShows(name, name);
  const calls = [];
  remove.setRunner((file, args) => { calls.push([file, args]); return { ok: true, stdout: '' }; });
  try {
    remove.holdForMove([name]);
    const out = mac.remove(name);
    assert.equal(out.outcome, remove.OUTCOME.REFUSED);
    assert.match(out.because, /is part of an account move that has not finished with it yet, so we left it alone/);
    assert.deepEqual(calls, [], 'a refused removal still ran a command');
    assert.equal(remove.isRemoved(name), false);
    remove.releaseFromMove(name);
    assert.doesNotMatch(String(mac.remove(name).because || ''), /moved to another account/, 'still refused after its release');
  } finally {
    remove.releaseFromMove(name);
    remove.setRunner(null);
    status.setPaneSource(null);
    disruption.clear(name);
  }
});

test('#6173 Liu Kang m5486: an agent that stops while queued in a move is not started again when the move reaches it, and is not said as moved', async () => {
  const accountmove = require('./accountmove');
  const first = madeAgent('moveahead');
  const name = madeAgent('stopsinqueue');
  let running = new Set([first, name]);
  status.setPaneSource(() => [...running].map((n) => fleet.line({ session: n, claim: n, title: '✳ Claude Code' })).join('\n'));
  const calls = [];
  remove.setRunner(() => ({ ok: false, code: 99 }));
  remove.setAsyncRunner(async (file, args) => { calls.push(args[0]); return { ok: true, stdout: '' }; });
  let letFirstFinish;
  const firstDone = new Promise((r) => { letFirstFinish = r; });
  try {
    const out = accountmove.start({ dir: '/acct/spare', names: [first, name] }, {
      moveRefusal: () => null,   // #6190: the move now refuses an agent when no hold check is given
      setAccount: () => ({ outcome: 'changed', account: { email: 'spare@example.com' } }),
      REFUSED: remove.OUTCOME.REFUSED,
      forget: () => {},
      restartAsync: (n, cause) => (n === first ? firstDone : mac.restartAsync(n, cause)),
      RESTARTED: remove.OUTCOME.RESTARTED,
      hold: (names) => remove.holdForMove(names),
      release: (n) => remove.releaseFromMove(n),
    });
    /* The person's agent stops while the move is still on the first one. */
    running = new Set([first]);
    letFirstFinish({ outcome: remove.OUTCOME.RESTARTED, steps: [] });
    await out.done;
    const end = accountmove.read(out.body.id);
    const it = end.agents.find((a) => a.name === name);
    assert.equal(it.outcome, 'partial', 'a stopped agent was said as moved');
    assert.match(it.because, /is not running, so there is nothing to restart/);
    assert.deepEqual(calls.filter((c) => c === 'bootstrap' || c === 'bootout' || c === 'kickstart'), [],
      'the move asked launchd to start (or stop) an agent the person had stopped');
    assert.deepEqual(calls.filter((c) => c === 'kill-session'), [], 'and there was no session of it to close');
  } finally {
    accountmove.resetForTests();
    remove.setRunner(null);
    remove.setAsyncRunner(null);
    status.setPaneSource(null);
    disruption.clear(first);
    disruption.clear(name);
  }
});

test('#6173 Liu Kang m5496: an async restart whose command never answers is given up at its cap, sends nothing after, and stays held until its last command ends', async () => {
  const name = madeAgent('neveranswers');
  boardShows(name, name);
  const was = process.env.AGENT_WORKFORCE_ASYNC_RESTART_CAP_MS;
  process.env.AGENT_WORKFORCE_ASYNC_RESTART_CAP_MS = '2000';
  const answer = scriptedLaunchd();
  const calls = [];
  let lateAnswer;
  remove.setRunner(scriptedLaunchd());
  remove.setAsyncRunner((file, args) => {
    calls.push(args[0]);
    if (args[0] === 'bootout') return new Promise((r) => { lateAnswer = () => r(answer(file, args)); });   // stuck
    return Promise.resolve(answer(file, args));
  });
  try {
    await withWaits(async () => {
      const t0 = Date.now();
      const out = await mac.restartAsync(name, 'account');
      assert.ok(Date.now() - t0 < 4000, 'the cap did not end the restart');
      assert.equal(out.outcome, remove.OUTCOME.PARTIAL, 'a restart given up on was not said as partial');
      assert.match(out.because, /did not finish within 2 seconds, so we stopped waiting for it/);
      assert.equal(disruption.read(name).failed, true, 'the card was not told the restart did not come back');
      /* Review 4: the stuck bootout is still running, so the agent stays held until it ends. */
      assert.equal(remove.heldByMove(name), true, 'the agent was let go while its last command was still running');
      assert.equal(remove.restartingNow(), true, 'a board restart would not wait for the command still running');
      remove.setRunner(scriptedLaunchd());
      assert.equal(mac.restart(name).outcome, remove.OUTCOME.REFUSED, 'a sync restart ran beside the stuck bootout');
      const before = calls.length;
      lateAnswer();   // the stuck bootout answers after all
      await new Promise((r) => setTimeout(r, 50));
      assert.deepEqual(calls.slice(before), [], 'a restart given up on went on to send commands (a bootstrap after its release)');
      assert.equal(remove.heldByMove(name), false, 'the agent stayed held after its last command ended');
    });
  } finally {
    if (was === undefined) delete process.env.AGENT_WORKFORCE_ASYNC_RESTART_CAP_MS; else process.env.AGENT_WORKFORCE_ASYNC_RESTART_CAP_MS = was;
    remove.setRunner(null);
    remove.setAsyncRunner(null);
    status.setPaneSource(null);
    disruption.clear(name);
  }
});

test('#6173 review 3: a command that FAILS after the cap (a rejection, not an answer) is not acted on either: nothing is sent after', async () => {
  const name = madeAgent('failsaftercap');
  boardShows(name, name);
  const was = process.env.AGENT_WORKFORCE_ASYNC_RESTART_CAP_MS;
  process.env.AGENT_WORKFORCE_ASYNC_RESTART_CAP_MS = '2000';
  const answer = scriptedLaunchd();
  const calls = [];
  let lateFailure;
  remove.setRunner(scriptedLaunchd());
  remove.setAsyncRunner((file, args) => {
    calls.push(args[0]);
    if (args[0] === 'bootout') return new Promise((_, reject) => { lateFailure = () => reject(new Error('launchctl went away')); });
    return Promise.resolve(answer(file, args));
  });
  try {
    await withWaits(async () => {
      const out = await mac.restartAsync(name, 'account');
      assert.equal(out.outcome, remove.OUTCOME.PARTIAL);
      const before = calls.length;
      lateFailure();
      await new Promise((r) => setTimeout(r, 50));
      assert.deepEqual(calls.slice(before), [], 'a restart given up on went on after a late failure (the throw path skipped the check)');
    });
  } finally {
    if (was === undefined) delete process.env.AGENT_WORKFORCE_ASYNC_RESTART_CAP_MS; else process.env.AGENT_WORKFORCE_ASYNC_RESTART_CAP_MS = was;
    remove.setRunner(null);
    remove.setAsyncRunner(null);
    status.setPaneSource(null);
    disruption.clear(name);
  }
});

test('#6173 review 4: a restart given up on DURING its unload wait sends no further print or bootstrap', async () => {
  const name = madeAgent('stuckinunload');
  boardShows(name, name);
  const was = process.env.AGENT_WORKFORCE_ASYNC_RESTART_CAP_MS;
  process.env.AGENT_WORKFORCE_ASYNC_RESTART_CAP_MS = '2000';
  let unloadWas;
  const calls = [];
  remove.setRunner(scriptedLaunchd());
  remove.setAsyncRunner(async (file, args) => {
    calls.push(args[0]);
    if (args[0] === 'has-session') return { ok: false, code: 1 };
    if (args[0] === 'print') return { ok: true, stdout: 'state = SIGTERMed' };   // launchd never lets the old job go
    return { ok: true, stdout: '' };
  });
  try {
    unloadWas = process.env.AGENT_WORKFORCE_UNLOAD_WAIT_MS;
    process.env.AGENT_WORKFORCE_UNLOAD_WAIT_MS = '20000';   // a wait far longer than the cap
    const out = await mac.restartAsync(name, 'account');
    assert.equal(out.outcome, remove.OUTCOME.PARTIAL);
    assert.ok(calls.includes('print'), 'the control: the restart never reached its unload wait');
    await new Promise((r) => setTimeout(r, 300));   // past an unload poll (100 ms) or two
    const before = calls.length;
    await new Promise((r) => setTimeout(r, 400));
    assert.deepEqual(calls.slice(before), [], 'the unload wait kept polling launchd after its restart was given up');
    assert.ok(!calls.includes('bootstrap'), 'a restart given up on in its unload wait went on to bootstrap');
    assert.equal(remove.heldByMove(name), false, 'the agent stayed held after its unload wait stopped');
  } finally {
    if (unloadWas === undefined) delete process.env.AGENT_WORKFORCE_UNLOAD_WAIT_MS; else process.env.AGENT_WORKFORCE_UNLOAD_WAIT_MS = unloadWas;
    if (was === undefined) delete process.env.AGENT_WORKFORCE_ASYNC_RESTART_CAP_MS; else process.env.AGENT_WORKFORCE_ASYNC_RESTART_CAP_MS = was;
    remove.setRunner(null);
    remove.setAsyncRunner(null);
    status.setPaneSource(null);
    disruption.clear(name);
  }
});

/* ── kosmos#8109: Remove takes the name `kosmos agent list` prints ────────────────────────────────────────────────
 * `agent list` prints the display name (Cai); the folder, and so the engine, knows the machine name (cai). Agents
 * here are a folder and an instruction file only (no job, an empty board), so the result is the same on a
 * case-insensitive Mac disk and on Linux, where the card was found. */
function folderAgent(dir, displayName) {
  fs.mkdirSync(create.workerDir(dir), { recursive: true });
  fs.writeFileSync(nodePath.join(create.workerDir(dir), 'CLAUDE.md'), `You are **${displayName}**.\n`, 'utf8');
  return dir;
}
/* The cards the route hands resolve (server.js cardsForResolve), for these folder agents: machine name and the name the
   card shows. kosmos#8113: resolve takes only these, so a test lists exactly the agents its board would print. */
function listedOf(...dirs) { return dirs.map((d) => ({ name: d, shown: status.readIdentity(d).displayName })); }

test('#8109 a display name copied from agent list resolves to the one agent it names, and Remove finds it', () => {
  remove.setRunner(() => ({ ok: true, stdout: '' }));
  status.setPaneSource(() => '');
  folderAgent('kcai8109', 'Kcai8109');
  // CONTROL: the bug is real in this fixture. The display name, as given, finds nothing.
  const before = remove.plan('Kcai8109', MAC);
  assert.equal(before.ok, false, 'CONTROL: the display name as given already plans; this fixture cannot show the bug');
  assert.match(before.because, /cannot find an agent called Kcai8109/, 'CONTROL: refused for another reason: ' + before.because);
  const L = listedOf('kcai8109');
  assert.equal(remove.resolve('Kcai8109', MAC, L).name, 'kcai8109', 'the listed display name did not resolve to its agent');
  const after = remove.plan(remove.resolve('Kcai8109', MAC, L).name, MAC);
  assert.equal(after.ok, true, 'Remove still refused the listed name after resolving it: ' + after.because);
  assert.equal(remove.resolve('kcai8109', MAC, L).name, 'kcai8109', 'an exact machine name was changed');
  // kosmos#8113: with no cards at all, nothing resolves (no folder scan to fall back to).
  assert.equal(remove.resolve('Kcai8109', MAC).name, 'Kcai8109', 'a name was resolved without the board\'s cards');
});

test('#8109 a folder name in other letter case resolves too (the display name differs)', () => {
  remove.setRunner(() => ({ ok: true, stdout: '' }));
  status.setPaneSource(() => '');
  folderAgent('kbo8109', 'Bo Smith 8109');
  assert.equal(remove.resolve('KBO8109', MAC, listedOf('kbo8109')).name, 'kbo8109');
  assert.equal(remove.resolve('bo smith 8109', MAC, listedOf('kbo8109')).name, 'kbo8109', 'a display name in other case did not resolve');
});

test('#8109 a name that matches two agents resolves to nothing, and the refusal still names what was asked', () => {
  remove.setRunner(() => ({ ok: true, stdout: '' }));
  status.setPaneSource(() => '');
  folderAgent('kana8109', 'Kana Twin 8109');
  folderAgent('kana8109b', 'Kana Twin 8109');
  const r = remove.resolve('Kana Twin 8109', MAC, listedOf('kana8109', 'kana8109b'));
  assert.equal(r.name, 'Kana Twin 8109', 'an ambiguous name was resolved to one of two agents');
  assert.deepEqual(r.ambiguous, ['kana8109', 'kana8109b'], 'the two agents it matches were not reported');
  const said = remove.ambiguousRefusal('Kana Twin 8109', r.ambiguous, r.shown);
  assert.equal(said.ok, false);
  assert.match(said.because, /more than one agent is called Kana Twin 8109 \(kana8109, shown as Kana Twin 8109; kana8109b, shown as Kana Twin 8109\)/,
    'the refusal does not say which agent each folder is: ' + said.because);
  // A folder whose shown name is its own folder name is not repeated.
  assert.match(remove.ambiguousRefusal('X', ['a', 'b'], { a: 'a', b: 'Bob' }).because, /\(a; b, shown as Bob\)/);
});

/* kosmos#8113: "a removed agent is not a second match" and "an unreadable candidate resolves nothing" were folder-scan
   tests. Removed agents are now left out by the route's cards (server.agent-remove-name-8109.test.js: "a removed
   agent"), and cards that cannot be read are `null` (below: "could not read the cards"). */

test('#8109 when the board cannot be read, the name is left as given (no guessing)', () => {
  remove.setRunner(() => ({ ok: true, stdout: '' }));
  folderAgent('kdee8109', 'Kdee8109');
  status.setPaneSource(() => { throw new Error('tmux is not answering'); });
  try {
    assert.equal(remove.resolve('Kdee8109', MAC, listedOf('kdee8109')).name, 'Kdee8109', 'a name was resolved while the board could not be read');
  } finally { status.setPaneSource(() => ''); }
});

test('#8109 the plan route resolves the name before it plans; the remove route acts on the exact name only', () => {
  const src = codeOnly(fs.readFileSync(nodePath.join(__dirname, '..', 'server.js'), 'utf8'));
  const route = src.slice(src.indexOf('/^\\/api\\/agent\\/([^/]+)\\/removal$/'));
  const getAt = route.indexOf("req.method === 'GET'");
  const delAt = route.indexOf("req.method === 'DELETE'");
  assert.ok(getAt >= 0 && delAt > getAt, 'CONTROL: the removal route shape moved');
  const getPart = route.slice(getAt, delAt);
  const delPart = route.slice(delAt, route.indexOf('removal.remove(name', delAt));
  const r = getPart.indexOf('removal.resolve(asked, process.platform, listed)');
  assert.ok(r >= 0 && getPart.indexOf('removal.plan(name') > r, 'the plan route does not resolve before it plans');
  assert.ok(delPart.length > 0 && !/removal\.resolve/.test(delPart),
    'the remove route resolves the name, which can redirect a removal whose agent went away to another agent');
});

test('#8109 an exact folder name wins over another agent\'s display name (no ambiguity, no redirect)', () => {
  remove.setRunner(() => ({ ok: true, stdout: '' }));
  status.setPaneSource(() => '');
  folderAgent('kprec8109', 'Kprec8109');
  folderAgent('kprec8109x', 'kprec8109');   // another agent displayed as the first one's machine name
  const r = remove.resolve('kprec8109', MAC, listedOf('kprec8109', 'kprec8109x'));
  assert.equal(r.name, 'kprec8109', 'an exact folder name was resolved to another agent');
  assert.deepEqual(r.ambiguous, [], 'an exact folder name was reported as ambiguous');
});

test('#8109 a name that is a live session exactly is not redirected to another agent with that display name', () => {
  remove.setRunner(() => ({ ok: true, stdout: '' }));
  folderAgent('kshown8109', 'Kses8109');           // another agent, displayed as the session's name
  boardShows('Kses8109', 'Kses8109');              // a live session named exactly Kses8109, no folder
  try {
    // The live session is on the board's cards too, as it would be (shown by its own name).
    const r = remove.resolve('Kses8109', MAC, [...listedOf('kshown8109'), { name: 'Kses8109', shown: 'Kses8109' }]);
    assert.equal(r.name, 'Kses8109', 'a live session\'s exact name was redirected to another agent');
    assert.deepEqual(r.ambiguous, []);
  } finally { status.setPaneSource(() => ''); }
  // CONTROL: with the session gone, the same name does resolve to the other agent, so the test can see a redirect.
  assert.equal(remove.resolve('Kses8109', MAC, listedOf('kshown8109')).name, 'kshown8109', 'CONTROL: the name does not resolve without the session');
});

test('#8109 a card outside the folder: a listed agent with no folder here makes a shared name ambiguous', () => {
  remove.setRunner(() => ({ ok: true, stdout: '' }));
  status.setPaneSource(() => '');
  folderAgent('kout8109', 'Kout8109');
  // A connected agent the board lists as "Kout8109" whose folder is not in the workers folder.
  const listed = [{ name: 'kout8109', shown: 'Kout8109' }, { name: 'kout8109mac', shown: 'Kout8109' }];
  const r = remove.resolve('Kout8109', MAC, listed);
  assert.equal(r.name, 'Kout8109', 'a name two listed agents answer to was resolved to the folder one');
  assert.deepEqual(r.ambiguous, ['kout8109', 'kout8109mac'], 'the card outside the folder was not counted');
  // CONTROL: without that card, the same name resolves to the folder, so the test can see the miss.
  assert.equal(remove.resolve('Kout8109', MAC, [{ name: 'kout8109', shown: 'Kout8109' }]).name, 'kout8109');
});

test('#8109 a card outside the folder resolves by itself when it is the only match', () => {
  remove.setRunner(() => ({ ok: true, stdout: '' }));
  status.setPaneSource(() => '');
  const r = remove.resolve('Konly 8109', MAC, [{ name: 'konly8109', shown: 'Konly 8109' }]);
  assert.equal(r.name, 'konly8109', 'the one listed agent with that name was not found');
});

test('#8109 when the route could not read the cards (null), nothing is resolved', () => {
  remove.setRunner(() => ({ ok: true, stdout: '' }));
  status.setPaneSource(() => '');
  folderAgent('knull8109', 'Knull8109');
  assert.equal(remove.resolve('Knull8109', MAC, null).name, 'Knull8109', 'a name was resolved without the board\'s cards');
  assert.equal(remove.resolve('Knull8109', MAC, [{ name: 'knull8109', shown: 'Knull8109' }]).name, 'knull8109', 'CONTROL: with the cards read, it resolves');
});

test('#8113 the hidden setup guide: with the cards given, a folder the list does not show is not a candidate', () => {
  remove.setRunner(() => ({ ok: true, stdout: '' }));
  status.setPaneSource(() => '');
  folderAgent('kseen8113', 'Kguide 8113');
  folderAgent('kguide8113', 'Kguide 8113');   // the guide: a folder the list hides
  const listed = [{ name: 'kseen8113', shown: 'Kguide 8113' }];
  const r = remove.resolve('Kguide 8113', MAC, listed);
  assert.equal(r.name, 'kseen8113', 'a folder the list does not show made a listed name ambiguous');
  assert.deepEqual(r.ambiguous, []);
  // Typing only the hidden one's display name reaches nothing when the list does not show it.
  folderAgent('konlyguide8113', 'Konlyguide 8113');
  assert.equal(remove.resolve('Konlyguide 8113', MAC, listed).name, 'Konlyguide 8113', 'a hidden folder was reached by its display name');
  // CONTROL: listed, the same folder makes the name ambiguous, so the test can see that leaving it out is what decides.
  assert.deepEqual(remove.resolve('Kguide 8113', MAC, listedOf('kguide8113', 'kseen8113')).ambiguous, ['kguide8113', 'kseen8113'],
    'CONTROL: listed, the two do not make the name ambiguous');
});

test('#8113 a hidden agent\'s exact name is one more match: a listed card with that name makes it ambiguous', () => {
  remove.setRunner(() => ({ ok: true, stdout: '' }));
  status.setPaneSource(() => '');
  folderAgent('Jhide8113', 'Jhide8113');       // the seeded guide's shape: folder name and display name are one string
  folderAgent('jsmith8113', 'Jhide8113');      // a listed agent shown by that same name
  const listed = listedOf('jsmith8113');        // the list hides the first one
  const r = remove.resolve('Jhide8113', MAC, listed);
  assert.equal(r.name, 'Jhide8113', 'a name two agents answer to was acted on');
  assert.deepEqual(r.ambiguous, ['Jhide8113', 'jsmith8113'], 'the hidden exact agent was acted on with no refusal');
  // Alone, the hidden exact agent is acted on by its exact name, as before #8109.
  const alone = remove.resolve('Jhide8113', MAC, []);
  assert.equal(alone.name, 'Jhide8113');
  assert.deepEqual(alone.ambiguous, []);
  // CONTROL: on the cards, the exact name wins over the other card (the decided rule), so the refusal comes from hiding.
  assert.deepEqual(remove.resolve('Jhide8113', MAC, listedOf('Jhide8113', 'jsmith8113')).ambiguous, [], 'CONTROL: listed, the exact name should win');
});

/* ── kosmos#8112: a profile-recorded agent's name in other letter case is not its exact name ─────────────────────────
 * A connected agent's folder is recorded in its profile, and the profile is keyed on store.safeKey (lowercased), so
 * create.workerDir('Kcrec8112') finds kcrec8112's recorded folder. That folder carries no spelling, so it must not prove
 * the exact name: plan('Kcrec8112') used to answer ok under a name with no job and no session, and remove then wrote a
 * removed record for it and said "removed" while the real agent ran on (a false success). */
function recordedAgent(name) {
  const dir = nodePath.join(SANDBOX, 'elsewhere-8112', 'Folder-' + name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(nodePath.join(dir, 'CLAUDE.md'), `You are **${name}**.\n`, 'utf8');
  require('./store').writeProfile(name, { dir });
  const jobs = nodePath.dirname(create.plistPath(name));
  fs.mkdirSync(jobs, { recursive: true });
  fs.writeFileSync(nodePath.join(jobs, `com.${name}.discord.plist`), '<plist/>', 'utf8');
  return dir;
}

test('#8112 a profile-recorded agent is found by its exact name, and a case variant is refused, not planned', () => {
  remove.setRunner(() => ({ ok: true, stdout: '' }));
  status.setPaneSource(() => '');
  const dir = recordedAgent('kcrec8112');
  // CONTROL: the fixture is what the card describes: the variant reaches the recorded folder.
  assert.equal(create.workerDir('Kcrec8112'), dir, 'CONTROL: the variant does not reach the recorded folder; this fixture cannot show the bug');
  const exact = remove.plan('kcrec8112', MAC);
  assert.equal(exact.ok, true, 'the exact name no longer plans: ' + exact.because);
  const variant = remove.plan('Kcrec8112', MAC);
  assert.equal(variant.ok, false, 'a case variant of a profile-recorded agent planned as if it were the agent (the false success)');
  assert.match(variant.because, /cannot find an agent called Kcrec8112/, 'refused for another reason: ' + variant.because);
});

test('#8112 the CLI path resolves the variant to the one listed agent, never "more than one agent" with a phantom', () => {
  remove.setRunner(() => ({ ok: true, stdout: '' }));
  status.setPaneSource(() => '');
  recordedAgent('kres8112');
  const listed = [{ name: 'kres8112', shown: 'kres8112' }];
  const r = remove.resolve('Kres8112', MAC, listed);
  assert.deepEqual(r.ambiguous, [], 'a phantom "Kres8112" made the name ambiguous: ' + JSON.stringify(r));
  assert.equal(r.name, 'kres8112', 'the variant did not resolve to the listed agent');
  assert.equal(remove.resolve('kres8112', MAC, listed).name, 'kres8112', 'CONTROL: the exact name changed');
});

/* kosmos#8112 review 1: a register-only connect (discover.registerOnly) records a folder and NO job, starts nothing,
   and writes the typed name as displayName. It must still be removable by that exact name, and only by it. */
function registeredOnly(name) {
  const dir = nodePath.join(SANDBOX, 'elsewhere-8112', 'Reg-' + name);
  fs.mkdirSync(dir, { recursive: true });
  require('./store').writeProfile(name, { dir, displayName: name, connectedAs: name });   // as discover.registerOnly writes it
  return dir;
}

test('#8112 review 1: a register-only agent (no job, no session) plans by its exact name; a case variant does not', () => {
  remove.setRunner(() => ({ ok: true, stdout: '' }));
  status.setPaneSource(() => '');
  registeredOnly('kreg8112');
  assert.equal(fs.existsSync(nodePath.join(nodePath.dirname(create.plistPath('kreg8112')), 'com.kreg8112.discord.plist')), false, 'CONTROL: the fixture has a job, so the folder is not what is tested');
  const exact = remove.plan('kreg8112', MAC);
  assert.equal(exact.ok, true, 'a register-only agent can no longer be removed by its own name: ' + exact.because);
  const variant = remove.plan('Kreg8112', MAC);
  assert.equal(variant.ok, false, 'a case variant of a register-only agent planned');
});

test('#8112 review 1: register-only under an UPPERCASE name (nameUsable allows it) plans by that name, not the lowercase one', () => {
  remove.setRunner(() => ({ ok: true, stdout: '' }));
  status.setPaneSource(() => '');
  registeredOnly('KUp8112');
  const exact = remove.plan('KUp8112', MAC);
  assert.equal(exact.ok, true, 'the typed uppercase name no longer plans: ' + exact.because);
  assert.equal(remove.plan('kup8112', MAC).ok, false, 'the lowercase variant planned as if it were the agent');
});

test('#8112 review 1: an adopted agent shown as a case variant of its machine name: the variant is refused', () => {
  remove.setRunner(() => ({ ok: true, stdout: '' }));
  status.setPaneSource(() => '');
  const dir = recordedAgent('kad8112');   // a job under kad8112
  require('./store').writeProfile('kad8112', { dir, displayName: 'Kad8112' });
  assert.equal(remove.plan('kad8112', MAC).ok, true, 'the machine name no longer plans');
  const v = remove.plan('Kad8112', MAC);
  assert.equal(v.ok, false, 'the display-name spelling planned under a name with no job (the #8109 false success)');
});

test('#8112 review 2: a register-only agent renamed later (displayName rewritten) is still removable by its exact name', () => {
  remove.setRunner(() => ({ ok: true, stdout: '' }));
  status.setPaneSource(() => '');
  registeredOnly('kren8112');
  require('./store').writeProfile('kren8112', { displayName: 'Scarlet Ren' });   // the profile route / "You are" follow
  assert.equal(remove.plan('kren8112', MAC).ok, true, 'a rename made a register-only agent unremovable');
  assert.equal(remove.plan('Kren8112', MAC).ok, false, 'a case variant planned after the rename');
});

test('#8112 review 2/6: a profile written before connectedAs falls back to displayName (an uppercase name, so the key-form arm cannot pass it)', () => {
  remove.setRunner(() => ({ ok: true, stdout: '' }));
  status.setPaneSource(() => '');
  const dir = nodePath.join(SANDBOX, 'elsewhere-8112', 'Old-KOld8112');
  fs.mkdirSync(dir, { recursive: true });
  require('./store').writeProfile('KOld8112', { dir, displayName: 'KOld8112' });
  assert.equal(remove.plan('KOld8112', MAC).ok, true, 'an older register-only profile became unremovable by its displayName');
  assert.equal(remove.plan('Kold8112', MAC).ok, false, 'another spelling of the same key planned');
});

/* kosmos#8112 review 3: the register-only connect itself (discover.connect on a folder with no instructions), not a
   hand-written profile, so dropping connectedAs from discover.js is caught; then a rename, then plan. */
test('#8112 review 3: a register-only connect made by discover keeps its exact name through a rename', () => {
  remove.setRunner(() => ({ ok: true, stdout: '' }));
  status.setPaneSource(() => '');
  const dir = nodePath.join(SANDBOX, 'elsewhere-8112', 'bare-kdr8112');
  fs.mkdirSync(dir, { recursive: true });   // no instructions file: connect takes the register-only path
  const out = require('./discover').connect(dir, { name: 'kdr8112' });
  assert.equal(out.ok, true, 'CONTROL: the register-only connect itself failed: ' + out.because);
  assert.equal(out.registered, true, 'CONTROL: connect did not take the register-only path');
  require('./store').writeProfile('kdr8112', { displayName: 'Renamed Kdr' });
  assert.equal(remove.plan('kdr8112', MAC).ok, true, 'after a rename the register-only agent is not removable by its name');
  assert.equal(remove.plan('Kdr8112', MAC).ok, false, 'a case variant planned');
  // Undo clears the spelling with the folder (review 3 nit).
  require('./discover').disconnect('kdr8112');
  assert.equal(require('./store').readProfile('kdr8112').connectedAs ?? null, null, 'Undo left the spelling behind');
});

test('#8112 review 3: a full connect that fails over a register-only agent puts its spelling back', () => {
  remove.setRunner(() => ({ ok: true, stdout: '' }));
  create.setRunner(() => ({ ok: true, stdout: '' }));
  status.setPaneSource(() => '');
  try {
    const dir = nodePath.join(SANDBOX, 'elsewhere-8112', 'bare-kfl8112');
    fs.mkdirSync(dir, { recursive: true });
    const reg = require('./discover').connect(dir, { name: 'kfl8112' });
    assert.equal(reg.registered, true, 'CONTROL: not a register-only connect: ' + reg.because);
    fs.writeFileSync(nodePath.join(dir, 'CLAUDE.md'), 'You are **Kfl8112**.\n', 'utf8');
    const again = require('./discover').connect(dir, { name: 'Kfl8112' });
    assert.equal(again.ok, false, 'CONTROL: the uppercase full connect succeeded, so no rollback ran: ' + JSON.stringify(again));
    assert.equal(require('./store').readProfile('kfl8112').connectedAs, 'kfl8112', 'the failed connect left its own spelling behind');
    assert.equal(remove.plan('kfl8112', MAC).ok, true, 'the register-only agent lost its name to a failed connect');
    assert.equal(remove.plan('Kfl8112', MAC).ok, false, 'the failed spelling plans (the #8112 false success, back)');
  } finally { create.setRunner(null); }
});

test('#8112 review 4: an agent connected before connectedAs (display name from its instructions) is still found by its name', () => {
  remove.setRunner(() => ({ ok: true, stdout: '' }));
  status.setPaneSource(() => '');
  const dir = nodePath.join(SANDBOX, 'elsewhere-8112', 'old-kcj8112');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(nodePath.join(dir, 'CLAUDE.md'), 'You are **Casey Jones 8112**.\n', 'utf8');
  require('./store').writeProfile('kcj8112', { dir, displayName: 'Casey Jones 8112' });   // the shape main's connect wrote
  assert.equal(require('./store').readProfile('kcj8112').connectedAs, undefined, 'CONTROL: the fixture is not an old profile');
  assert.equal(remove.plan('kcj8112', MAC).ok, true, 'an agent connected before this change is not found by its own name');
  assert.equal(remove.plan('Kcj8112', MAC).ok, false, 'a case variant of an old full-connect agent planned');
  const done = mac.remove('kcj8112');
  assert.match(String(done.because), /Its folder and everything in it is still on your computer/, 'the removal no longer says the folder is kept: ' + done.because);
});

test('#8112 review 4: an old register-only profile whose name is not lowercase does not prove the lowercase spelling', () => {
  remove.setRunner(() => ({ ok: true, stdout: '' }));
  status.setPaneSource(() => '');
  const dir = nodePath.join(SANDBOX, 'elsewhere-8112', 'old-KOr8112');
  fs.mkdirSync(dir, { recursive: true });
  require('./store').writeProfile('KOr8112', { dir, displayName: 'KOr8112' });   // main's register-only, no connectedAs
  assert.equal(remove.plan('KOr8112', MAC).ok, true, 'the typed name no longer plans');
  assert.equal(remove.plan('kor8112', MAC).ok, false, 'the lowercase key form planned for an agent named KOr8112');
});

test('#8112 review 5: an old full-connect agent shown as its own name capitalised ("Kap8112" for kap8112) keeps its folder', () => {
  remove.setRunner(() => ({ ok: true, stdout: '' }));
  status.setPaneSource(() => '');
  const dir = recordedAgent('kap8112');   // a job under kap8112, as a full connect installs
  require('./store').writeProfile('kap8112', { dir, displayName: 'Kap8112' });   // main's shape: no connectedAs
  assert.equal(remove.plan('Kap8112', MAC).ok, false, 'the capitalised spelling planned (no job of its own)');
  const done = mac.remove('kap8112');
  assert.match(String(done.because), /Its folder and everything in it is still on your computer/,
    'an old agent proven only by its job was told nothing was kept (decided after the job went): ' + done.because);
});

test('#8112 review 5: an old register-only name with punctuation ("kor.d8112") does not let its key form ("kord8112") plan', () => {
  remove.setRunner(() => ({ ok: true, stdout: '' }));
  status.setPaneSource(() => '');
  const dir = nodePath.join(SANDBOX, 'elsewhere-8112', 'old-kord8112');
  fs.mkdirSync(dir, { recursive: true });
  require('./store').writeProfile('kor.d8112', { dir, displayName: 'kor.d8112' });
  assert.equal(require('./store').readProfile('kord8112').dir, dir, 'CONTROL: the two spellings do not share one profile');
  assert.equal(remove.plan('kor.d8112', MAC).ok, true, 'the typed name no longer plans');
  assert.equal(remove.plan('kord8112', MAC).ok, false, 'the key form planned for an agent named kor.d8112 (a false success)');
});
