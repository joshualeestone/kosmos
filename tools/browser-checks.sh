#!/usr/bin/env bash
#
# The page-layer gate (#39).
#
# 🛑 SWEEPING FOR A BROWSER-CHECK ASSERTION? IT IS NOT IN THIS FILE (#1720). This
# driver only NAMES and runs the checks; every assertion lives in the scripts under
# docs/browser-checks/ (63 checks). A grep of THIS file returns hits and looks
# thorough while missing every assertion that matters -- and that gap killed a cut:
# a rendered-markup change (#1702) was swept against this driver, but the assertion
# it broke was in docs/browser-checks/render-accounts-openai.js, so 3b red'd from
# the moment it landed. Before you change rendered markup, sweep docs/browser-checks/
# for the id, class or text you are moving, and read what each hit ASSERTS.
#
# 🛑 DO NOT RUN THIS, OR ANY BROWSER CHECK, WHILE A RELEASE CUT IS RUNNING.
# Measured 2026-08-26, and it cost a cut. Four concurrent Playwright boards
# during a cut's page layer starved it of CPU, and render-github-door failed
# six arms with three HARD errors -- `settingsGo is not defined`, `null.click`,
# a control stuck on "Checking..." -- every one of which reads like missing
# code. On the SAME SHA with nothing else running, that check passes and so do
# the other 36: 869 assertions, zero failures.
# ⭐ The symptom is indistinguishable from a real defect, which is why this is a
# rule and not a preference: three people had a confident, coherent, WRONG
# explanation available before anyone re-ran it alone.
# 📌 Counting `Chromium` processes is NOT how you tell whether the field is
# clear. This spawns one per check and exits it, so a point sample reads zero
# at a trough and dozens at a peak, and misleads in both directions. Count the
# `browser-checks.sh` PARENTS instead -- but note (#1818) that a direct freeze
# run now shows TWO `browser-checks.sh` processes for ONE logical run (the parent
# that froze + the re-exec child that runs the checks from the frozen copy); the
# cut path is a single process (detached HEAD, no re-exec). The cookie-based cut
# guard is unaffected either way; this only skews a by-eye process count, in the
# safe over-count direction.
#
# `node --test` reads source; it cannot see the page. The scripts under
# docs/browser-checks/ can, but they lived outside every automated run, so a
# page-layer regression reached main uncaught: round 16 of the project-chat
# review ran 18 page mutations and 16 survived the whole suite. This harness
# runs the load-bearing ones headless, on a sandboxed fixture server per check,
# so the release gate covers the page the way the suite covers the engine.
#
# 🔑 THE BROWSER LIVES IN THE JOB, NEVER IN package.json. A clean clone still
# runs with zero dependencies and `yarn test` still needs no browser: the
# README's promise stays literally true. This harness borrows Playwright from a
# NODE_PATH the machine already has (the exact pattern the checks document), and
# fails loud rather than silently skipping if it cannot find one.
#
#   Playwright is resolved from, in order:
#     $KOSMOS_PW_NODE_PATH           (a node_modules dir containing playwright)
#     ~/work/pw-runtime/node_modules
#     ~/.npm/_npx/*/node_modules     (an npx cache, where `npx playwright` lands)
#   To provision one (pinned + persistent, #1594):  bash tools/provision-pw.sh
#   That writes a PINNED playwright (exact version + both browser builds) to
#   ~/work/pw-runtime, the second candidate above, which the gate then finds
#   with no KOSMOS_PW_NODE_PATH needed. The old provision left the runtime in a
#   throwaway temp dir that was gone by the time the gate ran, and did not pin
#   the browser build -- see #1594.
#
# ⚠️ HEADLESS on purpose. A CI or release machine has no console, and every
# check the MVP runs asserts COMPUTED STATE (aria-checked, which container is
# hidden, derived text), which software rendering reproduces faithfully. Paint
# and geometry are weaker headless; a check that leans on them belongs in a
# headed run, not this gate, and the MVP set is chosen accordingly.
#
# Exit status: 0 iff every selected check passed (after at most one retry).
#
set -uo pipefail
# kosmos#4909: the run's own folders are marked below only when THIS run makes them, so an inherited marker can never
# match a caller's home (review 3). And a seed path is made absolute here, before the cd to the repo and before any
# re-exec, so a relative one means where the operator typed it, at both copy sites.
unset KOSMOS_BC_RUN_HOME KOSMOS_BC_RUN_SKILLS
if [ -n "${KOSMOS_BC_SEED_HOME:-}" ] && [ -d "$KOSMOS_BC_SEED_HOME" ]; then
  # Review 4: a folder that exists but cannot be entered must refuse, never become an empty (unseeded) value.
  _seed_abs="$(CDPATH= cd -- "$KOSMOS_BC_SEED_HOME" && pwd -P)" || { echo "browser-checks: KOSMOS_BC_SEED_HOME=$KOSMOS_BC_SEED_HOME cannot be entered; refusing a run that would only look seeded" >&2; exit 1; }
  KOSMOS_BC_SEED_HOME="$_seed_abs"; export KOSMOS_BC_SEED_HOME
fi
# #3633: no board this script boots may download the agents' browser into the real
# runners folder (engine/agentbrowser.js); the #1573 pair below does not set
# AGENT_WORKFORCE_DRY_RUN, so this covers every boot site.
export KOSMOS_AGENT_BROWSER=off
# kosmos#8050: no board this script boots may read this Mac's keychain itself. A default Claude row asked it for the login
# date of whoever is really signed in, so a real sign-in going stale redded render-accounts-openai 106 minutes into a cut.
# Those reads now answer this fixed date (engine/loginexpiry.js, noon UTC on 2100-01-01, the same day across the fleet's
# timezones). Checks that test dates inject their own. A real `claude` run by a board still reads its own login.
export KOSMOS_BC_LOGIN_UNTIL_MS=4102488000000
# #4253: no board this script boots may phone home. A sandboxed board mints a fresh install id,
# so each boot sent installkosmos.com a new install (count 0, darwin) and inflated the
# public install count by thousands a day. The beacon itself is untouched (Josh's 09-14
# ruling: the real install ping is never removed or made opt-out-able); only this
# harness points it, and the daily report, at a dead local port.
export AGENT_WORKFORCE_CREATED_URL=http://127.0.0.1:9/api/created
export AGENT_WORKFORCE_FEEDBACK_URL=http://127.0.0.1:9/api/feedback
export AGENT_WORKFORCE_COMMUNITY_URL=http://127.0.0.1:9/
# kosmos#11627: every board this script starts, from the shell or from a check, settles the irreversible hold off.
export KOSMOS_IRREVERSIBLE_HOLD_DEFAULT=off
export AGENT_WORKFORCE_PERSON_LOCALE=en   # #5050: a test that inherits this env writes no language block, whatever this Mac's language is

log()  { printf '%s\n' "$*"; }
sec()  { printf '\n=== %s ===\n' "$*"; }

REPO="$(cd "$(dirname "$0")/.." && pwd)"
cd "$REPO"

# 🛑 REFUSE A SECOND CONCURRENT PAGE LAYER. The header above blames "a release
# cut", but re-read what it measured: FOUR CONCURRENT PLAYWRIGHT BOARDS starved
# the run of CPU. The cut was how a second run came to exist, not the thing that
# broke it. Measured 2026-08-27 13:17Z: a hand-run `bash tools/browser-checks.sh`
# had been live 8m29s, there was NO cut, `pgrep release.sh` correctly returned
# nothing, and the cut guard said clear -- so nothing on this Mac would have
# stopped a second run from starting. This asks about the thing that breaks.
# The escape hatch is the one the cut guard already uses, deliberately: an
# operator who has decided to override does not want to learn a second name.
# ✅ RE-ARMED 2026-08-29 (#1391), AFTER REPRODUCING THE FALSE POSITIVE THE
# DISARM NOTE ASKED FOR. It had refused Baron's 0.5.80 at step 3b reporting
# "1 live" while nothing else ran. The named cause ("$$ does not change in a
# subshell") was true and NOT the cause. The real cause, reproduced
# deterministically: macOS `pgrep -f` never lists its own ANCESTOR, so the
# caller was invisible to its own pid exclusion; and this script forks bash
# subshells that inherit its command line with fresh pids, which pgrep DOES
# list and a single-pid exclusion could not drop -- so the gate matched its own
# page-layer subtree and refused itself. The fix (tools/lib/cut-guard.sh)
# excludes the caller's whole SUBTREE, not one pid; the guard's tests cover both
# a descendant (stays green) and an out-of-subtree run (refuses). The escape
# hatch is the one the cut guard already uses, deliberately: an operator who has
# decided to override does not want to learn a second name.
. "$REPO/tools/lib/cut-guard.sh"
# #1398: a GATE started while a release holds the machine had nothing to stop it, so a gate started during a
# cut's steps 1 to 3 made the cut's own step 3b refuse it later and abort (0.7.08's re-cut #1, 2026-09-29).
# release.sh asks at its start only whether another CUT or an install harness is live (kosmos_refuse_if_cut_live,
# kosmos_refuse_if_harness_live), not whether a gate is. So this gate consults the machine claim, as run-tests.sh
# does, and REFUSES AT ONCE under a live FOREIGN claim.
# ⚠️ REFUSE, NOT WAIT, AND BEFORE kosmos_mark_run (review 2). A waiting gate is still a live browser run (its
# marker and its command line), so a cut's 3b starting during the wait would refuse it: waiting re-opened the very
# abort this card closes, for the whole 20-minute bound. Refusing before the run is marked leaves nothing a cut can
# see. A waiting gate would also start in step with the next queued-heavy turn; to wait your turn, launch the gate
# through queued-heavy.sh, which waits for the claim and then holds it.
# Exit 75 is a distinct code for a person reading it ("did not run, the box is reserved"), not 1 ("a check
# failed"); no wrapper in this repo treats 75 specially.
# Not stopped by it: a cut's own page layer (release.sh passes KOSMOS_IGNORE_MACHINE_CLAIM=1 on both 3b launches:
# the cut owns the box, and an overlapping queued-heavy renewer can briefly overwrite the claim file, so the cut
# must not depend on reading its own cookie back); a run whose queue turn holds the claim (it carries the cookie,
# and kosmos_refuse_if_machine_claimed self-excludes); and an operator's KOSMOS_IGNORE_MACHINE_CLAIM=1.
# NOT a promise for the whole cut: the cut renews its claim only at step boundaries (30-minute window), so a step
# longer than that can let it lapse, and a gate started then is not stopped.
# The frozen-runner child asks again, on purpose (a claim taken in the seconds between parent and child stops it;
# the parent thaws). `command -v` keeps a lib that failed to load fail-open, as in run-tests.sh.
if command -v kosmos_refuse_if_machine_claimed >/dev/null 2>&1; then
  kosmos_refuse_if_machine_claimed "this page layer" || exit 75
fi
# #1796: declare THIS a browser run before the check below, so it excludes its own
# marker by cookie (this script forks subshells that inherit its command line -- the
# real self-match the live-tree walk raced on) and another browser run can see it.
kosmos_mark_run browser
# #1079: a durable record of every run, so a retry no longer depends on a person
# reading scrollback. It can never fail a run; see the lib's header.
. "$REPO/tools/lib/browser-run-log.sh"
. "$REPO/tools/lib/bc-quarantine.sh"
# #4160: fail CLOSED without it. run_one reads `bc_quarantine_note ... || log PASS`, so a
# missing function (exit 127) would print PASS, which is the exact failure the lib exists to stop.
declare -F bc_quarantine_note >/dev/null && declare -F bc_quarantine_verdict >/dev/null \
  || { echo "browser-checks: tools/lib/bc-quarantine.sh did not load; refusing to run (a quarantined check would read as PASS)" >&2; exit 1; }
# #1818: the frozen-runner child (the re-exec in the freeze block below) runs the
# checks while the PARENT stays alive as a live page layer that has ALREADY passed
# this guard. Parent and child are one logical run, but they carry different run
# cookies (each calls kosmos_mark_run), so the child would see the parent's marker
# and refuse ITSELF. Skip the guard in the child -- the parent cleared the field
# once, for both.
if [ "${KOSMOS_HARNESS_IGNORE_CUT:-0}" != 1 ] && [ -z "${KOSMOS_BC_FROZEN_RUNNER:-}" ]; then
  # #4911: a light run's SIDE turn (beside a heavy run, kosmos_light_side_clear) ends in minutes (queued-heavy.sh stops
  # it at its cap, inside this wait's 20-minute bound). When one is live, WAIT for it rather than refuse: this page
  # layer is likely the heavy holder's own, and refusing would turn its run red for a neighbour it was promised. Then
  # the browser-run check is not WAITED on, as before (it is asked before and after this wait): waiting on it too made two page layers that both met a side turn wait
  # on each other's markers until the bound (review 2). A side turn's own page layer carries its cookie, so it is not
  # foreign to itself.
  if ! kosmos_refuse_if_light_side_live "this page layer" 2>/dev/null; then
    # Review 4: first refuse beside another browser run, as before #4911, so a page layer that arrives while one is
    # already waiting out the side turn refuses at once. Asked only after the wait, the two met when it ended and
    # either could lose (reproduced: the heavy holder's own lost). Review 5: but NOT for the side turn's own page
    # layer (its process group, published beside the side claim): that one is what this waits out, and refusing on
    # it turned the heavy holder red. The check after the wait excludes nothing.
    KOSMOS_EXCLUDE_PGID="$(_kosmos_light_side_pgid)" kosmos_refuse_if_browser_run_live "this page layer" || exit 1
    _bc_side() { kosmos_refuse_if_light_side_live "this page layer"; }
    kosmos_wait_until_clear "this page layer" _bc_side || exit 1
  fi
  kosmos_refuse_if_browser_run_live "this page layer" || exit 1
fi

# --- freeze against a concurrent merge (#758) --------------------------------
# Every check below reads CODE straight from $REPO (boot_board only sandboxes
# DATA dirs), so a merge landing in a shared, mutable checkout WHILE this runs
# can flip a booted board's self-reported freshness underneath every check
# that shares it -- this is what broke render-reload-toast (kosmos#813).
#
# A real release cut already avoids this: tools/release.sh freezes a detached
# worktree at the bump sha and reassigns REPO to it (tools/lib/release-freeze.sh,
# #597/#611) BEFORE invoking this script (`REPO="$BUILD"`, then `cd "$REPO" &&
# bash tools/browser-checks.sh`) -- so a DETACHED HEAD here is the signature of
# already being isolated. Freezing again would cost a second worktree on the
# one path that is already time-pressured (a 25-minute cut), for no isolation
# gained. A normal branch checkout -- a direct `bash tools/browser-checks.sh`,
# the path that bit Mona Lisa -- is the vulnerable case, and gets frozen here.
SOURCE_REPO="$REPO"
FREEZE_BUILD=""
FREEZE_ROOT=""
if [ -n "${KOSMOS_BC_FROZEN_RUNNER:-}" ]; then
  # #1818: this process IS the frozen re-exec spawned by a parent run below. Our
  # own $0 lives in the parent's frozen worktree -- an immutable path nobody
  # edits -- so bash's incremental read of THIS script cannot be corrupted by a
  # mid-run edit to the source tools/browser-checks.sh, which is the whole bug.
  # REPO is already $0's frozen root (set at the top) and this worktree is
  # detached, so the checks read frozen code too. Do not freeze or re-exec again;
  # fall through and run the checks in-process. The parent owns the thaw.
  log "Running from the frozen runner copy ($REPO) -- #1818: a mid-run edit to the source tools/browser-checks.sh cannot reach this run."
elif git -C "$REPO" symbolic-ref -q HEAD >/dev/null 2>&1; then
  # Loud, not silent, about the one real behaviour change: before this, a
  # direct run always saw uncommitted edits; a frozen worktree is checked out
  # from the last COMMIT, so it will not.
  if [ -n "$(git -C "$REPO" status --porcelain)" ]; then
    log "‼️  $REPO has uncommitted changes. This run freezes a detached copy of the LAST COMMIT (#758) -- uncommitted edits will not be reflected. Commit first to check them."
  fi
  # shellcheck source=lib/release-freeze.sh
  . "$REPO/tools/lib/release-freeze.sh"
  FREEZE_ROOT="$(mktemp -d "${TMPDIR:-/tmp}/kosmos-bc-freeze.XXXXXX")" || { log "no temp dir for the frozen tree"; exit 1; }
  FREEZE_BUILD="$(release_freeze "$REPO" "$(git -C "$REPO" rev-parse HEAD)" "$FREEZE_ROOT")" || { rm -rf "$FREEZE_ROOT"; log "could not freeze the tree (#758)"; exit 1; }
  log "Frozen at $(git -C "$FREEZE_BUILD" rev-parse --short HEAD) ($FREEZE_BUILD) -- a concurrent merge into $SOURCE_REPO cannot move this run."
  # #1818: RE-EXEC THE RUNNER ITSELF FROM THE FROZEN COPY. Until now the freeze
  # moved only where the CHECKS read code from (REPO := the frozen worktree);
  # bash kept reading THIS script from the mutable $0, so editing
  # tools/browser-checks.sh mid-run corrupted the read and died with a syntax
  # error on an innocent line -- and, because it died before the summary, left
  # no FAILED line and no run-log entry, so a reader grepping for FAIL saw the
  # dead run as green. Running the checks in a child whose $0 is the frozen copy
  # removes the class: the file bash reads there is immutable.
  #
  # This must NOT be `exec` -- this process has to survive to thaw the worktree.
  # So the child is a subprocess and the trailing `exit` is wrapped in a function
  # ON PURPOSE: bash parses a function body in full (here, before the call is
  # made), then runs it from memory. Once the long child run is underway this
  # parent reads NOTHING further from the mutable source script, so its trailing
  # `exit $?` cannot itself be corrupted by a mid-run edit. Inlining it would
  # reintroduce the very bug.
  #
  # THE THAW IS ON A TRAP, NOT STRAIGHT-LINE CODE. The parent blocks in the
  # function for the whole child run, and the only `trap cleanup EXIT` is in the
  # RUN_DIR block far below -- which the parent never reaches (it exits inside the
  # function). So until the trap here, a SIGTERM/SIGINT to the parent while it
  # waited ran no thaw and leaked the frozen worktree + FREEZE_ROOT -- a
  # regression the old single-process path did NOT have (its EXIT trap covered
  # SIGTERM). Thaw on EXIT (idempotent), and turn INT/TERM into an exit so that
  # trap fires. The traps and _parent_thaw are parsed into memory here, before
  # the child run, so a mid-run edit cannot corrupt them either. The child is a
  # separate bash process and does NOT inherit these traps (it sets its own).
  #
  # WHY THIS IS SAFE against a mid-run thaw, INT and TERM alike. The child below
  # runs as a SYNCHRONOUS FOREGROUND command, and bash defers a trapped signal
  # until the foreground command it is waiting on returns (verified: a `kill
  # -TERM <parent>` fired mid-child does not run the trap until the child
  # finishes). So _parent_thaw NEVER runs while the child is still reading from
  # the frozen tree -- the child completes (or is itself signalled and dies),
  # THEN the deferred INT/TERM trap fires -> exit -> thaw. Ctrl-C is the same:
  # SIGINT hits the whole process group, the foreground child dies first, the
  # parent's deferred INT trap then thaws a tree nobody is reading.
  # The only uncatchable case is SIGKILL to the parent: no trap runs, so the
  # frozen worktree leaks (a disk cost, cleaned by later sweeps) and the orphaned
  # child keeps reading an intact tree nobody thawed -- benign, and exactly the
  # leak the old single-process path also had under SIGKILL. Not a regression.
  _parent_thaw() {
    [ -n "${FREEZE_BUILD:-}" ] && release_thaw "$SOURCE_REPO" "$FREEZE_BUILD"
    [ -n "${FREEZE_ROOT:-}" ] && rm -rf "$FREEZE_ROOT"
    FREEZE_BUILD=""; FREEZE_ROOT=""     # idempotent: a second call is a no-op
  }
  trap '_parent_thaw' EXIT
  trap 'exit 130' INT
  trap 'exit 143' TERM
  run_frozen_runner_then_thaw() {
    export KOSMOS_BC_FROZEN_RUNNER=1
    bash "$FREEZE_BUILD/tools/browser-checks.sh" "$@"
    exit $?     # the EXIT trap (_parent_thaw) does the thaw, robustly
  }
  run_frozen_runner_then_thaw "$@"
  # not reached: run_frozen_runner_then_thaw always exits (EXIT trap thaws).
else
  # ⚠️ KNOWN LIMITATION, narrow: detached HEAD is release.sh's freeze in
  # practice (its only automated caller), but is not UNIQUE to it -- a
  # developer mid-rebase, mid-bisect, or who manually checked out a sha in
  # an ordinary worktree also detaches, and would silently skip both the
  # freeze AND the uncommitted-changes warning above. Accepted for now: the
  # false-negative only fires on a deliberately unusual local git state, not
  # on the normal "commit, then run" workflow this fix targets.
  log "Already on a detached HEAD ($REPO) -- isolated by the caller (release.sh's own freeze, #597/#611, or a CI checkout, #2518); not freezing again."
fi

# --- cleanup, registered THE MOMENT there is anything to clean up -----------
# ⚠️ MUST be set up before any code that can exit early (the Playwright
# resolution block right below does, at KOSMOS_SKIP_BROWSER_CHECKS=1 and at
# "no Playwright found"). A first version of the #758 freeze registered this
# trap later, alongside RUN_DIR -- so a machine with no Playwright (a normal
# CI/release-machine case this same file's own header names) froze a
# worktree, then exited before the trap that would have thawed it existed,
# leaking a phantom `.git/worktrees` entry and a temp dir on every such run.
# ⚠️ ONE RUN DIRECTORY, REMOVED WHOLE. The first version kept an array of
# sandboxes and removed each on exit, and it never removed one: new_sandbox
# is called as `sb="$(new_sandbox)"`, a subshell, so the append to the array
# happened in a copy and cleanup saw an empty list. 200 leaked sandboxes,
# 131 MB, in TMPDIR by 2026-08-24 18:20, and a "gates running" signal in
# tools/run-tests.sh that counted them as 200 live gates (#708). Every sandbox
# now lives under one per-run directory, and cleanup removes that directory.
# Servers were never affected: boot_board appends to SERVER_PIDS directly.
# kosmos#4909's control: KOSMOS_BC_SEED_HOME names a prepared home (an OpenAI-only account, say) copied into each home
# board_home gives a board and each fresh home lib-sandbox-home.js gives a self-booting check, so a whole run can be
# compared with a clean one: any check whose result differs reads state it never set. (Boards that name their own
# home, sb1/sb4/sb8 and the walk pair, are not seeded.) Loud and strict, and checked BEFORE the run folder exists, so a
# refusal leaves nothing behind (review 2): refused when it is not a folder, when it is the real home, and when the
# caller set their own home (then nothing would be seeded). release.sh clears it, so a cut is never a seeded run.
if [ -n "${KOSMOS_BC_SEED_HOME:-}" ]; then
  if [ ! -d "$KOSMOS_BC_SEED_HOME" ]; then echo "browser-checks: KOSMOS_BC_SEED_HOME=$KOSMOS_BC_SEED_HOME is not a folder; refusing a run that would only look seeded" >&2; exit 1; fi
  if [ "$KOSMOS_BC_SEED_HOME" -ef "$HOME" ]; then echo "browser-checks: KOSMOS_BC_SEED_HOME is the real home; refusing to copy it" >&2; exit 1; fi
  if [ -n "${AGENT_WORKFORCE_HOME:-}" ] && [ "${AGENT_WORKFORCE_HOME%/}" != "${HOME%/}" ]; then
    echo "browser-checks: KOSMOS_BC_SEED_HOME needs the run's own home, but AGENT_WORKFORCE_HOME is set; nothing would be seeded, so refusing" >&2; exit 1
  fi
  echo "browser-checks: SEEDED RUN from $KOSMOS_BC_SEED_HOME (kosmos#4909 control): each board's own home and each self-booting check's fresh home start with it (a board or check that names its own home is not seeded)"
fi
RUN_DIR="$(mktemp -d "${TMPDIR:-/tmp}/kosmos-bc.XXXXXX")"
SERVER_PIDS=()
# #3675: no fixture board in this run may read the host Mac's real accounts. The
# account modules look under AGENT_WORKFORCE_HOME || the real home, so this run makes a
# sandbox home inside RUN_DIR (removed by cleanup). Since #4909 nothing shares it: each
# board this script boots gets its own (board_home) and each check that boots its own
# board gets a fresh one (docs/browser-checks/lib-sandbox-home.js). A caller that
# already pointed it somewhere other than the real home keeps theirs.
if [ -z "${AGENT_WORKFORCE_HOME:-}" ] || [ "${AGENT_WORKFORCE_HOME%/}" = "${HOME%/}" ]; then
  export AGENT_WORKFORCE_HOME="$RUN_DIR/home"
  mkdir -p "$AGENT_WORKFORCE_HOME"
  # kosmos#4909: this home is the RUN's, shared by every board this script boots. Marked, so
  # lib-sandbox-home.js gives each check that boots its own board a fresh home instead of this one:
  # a check that left an account here (an OpenAI-only one aborted the 0.7.16 cut) changed what every
  # later check saw. A home the caller set (not marked) is kept as before.
  export KOSMOS_BC_RUN_HOME="$AGENT_WORKFORCE_HOME"
fi
# #3801: the global skills folder is AGENT_WORKFORCE_SKILLS_DIR || the REAL ~/.claude/skills
# (not the home above), and a board can add to it and delete from it. Its own empty one.
if [ -z "${AGENT_WORKFORCE_SKILLS_DIR:-}" ] || [ "${AGENT_WORKFORCE_SKILLS_DIR%/}" = "${HOME%/}/.claude/skills" ]; then
  export AGENT_WORKFORCE_SKILLS_DIR="$RUN_DIR/skills"
  mkdir -p "$AGENT_WORKFORCE_SKILLS_DIR"
  export KOSMOS_BC_RUN_SKILLS="$AGENT_WORKFORCE_SKILLS_DIR"   # kosmos#4909: the same, for the skills folder
fi
# The OpenAI default resolves AGENT_WORKFORCE_CODEX_HOME || CODEX_HOME before the home seam
# (codexupdate.js), and the Gemini/Grok/Claude session readers read GEMINI_CLI_HOME, GROK_HOME
# and CLAUDE_CONFIG_DIR first, so an exported one would still reach the real home. Sealed by
# REMOVAL, as tools/run-tests.sh does (#2858): naming a codex home instead would put every
# board into the #1488 "operator named a codex home" mode, which is not the ordinary product.
unset CODEX_HOME AGENT_WORKFORCE_CODEX_HOME GEMINI_CLI_HOME GROK_HOME CLAUDE_CONFIG_DIR
# Since #4909 no board or self-booting check shares a home: each board has its own (board_home)
# and each such check a fresh one, so no check's premise depends on which other check ran first.
# Checks run in position against ONE board still share that board's home, as they share its data.
# #1818: a run that dies AFTER the checks begin but BEFORE the summary (a kill, an
# OOM, or -- pre-fix -- a mid-run edit) otherwise leaves no FAILED line and no
# run-log entry, so a reader grepping for FAIL reads the dead run as green (the
# a-killed-suite-prints-a-passing-tally shape). CHECKS_STARTED gates the cleanup
# banner so a LEGITIMATE early skip (no Playwright, an engine that cannot launch,
# KOSMOS_SKIP_BROWSER_CHECKS) -- all of which exit before the checks -- is not
# reported as an abnormal cut-short. RUN_COMPLETED is set once the run reaches its
# summary; a FAILED-but-complete run is complete, not cut short.
CHECKS_STARTED=0
RUN_COMPLETED=0
cleanup() {
  local rc=$?
  # #1818: make an abnormal cut-short LOUD instead of silently green -- only when
  # the checks had started and the run never reached its summary. A legit early
  # skip never sets CHECKS_STARTED, so it stays quiet. browser_run_log_append is
  # defined (tools/lib/browser-run-log.sh is sourced near the top) and can never
  # fail a run; guarded with `|| true` regardless.
  if [ "${CHECKS_STARTED:-0}" = 1 ] && [ "${RUN_COMPLETED:-0}" != 1 ]; then
    log "‼️  browser-checks did NOT complete (exit $rc before the summary). This is NOT a pass: the run was cut short (a kill, an OOM, or a mid-run edit to this script (#1818)), so the absence of a FAILED line above means the run ended early, not that every check passed."
    browser_run_log_append \
      "$(git -C "${SOURCE_REPO:-$REPO}" rev-parse --short HEAD 2>/dev/null || echo unknown)" \
      "${#RAN[@]}" "${#RETRIED[@]}" "incomplete-exit$rc" "${RICH_BOOTED:-0}" 2>/dev/null || true
  fi
  local pid
  for pid in "${SERVER_PIDS[@]:-}"; do [ -n "$pid" ] && kill "$pid" 2>/dev/null; done
  rm -rf "$RUN_DIR"
  # #758: thaw the frozen worktree, if this run made one. release_thaw is
  # defined only when FREEZE_BUILD was set (the freeze block sourced
  # release-freeze.sh), so the guard also protects against calling an
  # undefined function on the already-detached (no freeze needed) path.
  if [ -n "$FREEZE_BUILD" ]; then
    release_thaw "$SOURCE_REPO" "$FREEZE_BUILD"
    rm -rf "$FREEZE_ROOT"
  fi
}
trap cleanup EXIT

FAKE_TMUX="$REPO/test-support/fake-tmux.sh"
FAILED=()
RAN=()
RETRIED=()
# #2445: the CI allowlist bookkeeping. SKIPPED = checks run_one was asked to run
# but skipped because KOSMOS_BC_CI_ALLOWLIST was set and did not name them.
# CI_MATCHED = allowlisted names that actually reached run_one and ran, so the
# summary can HARD-FAIL if an allowlisted name never ran (a typo, or a check
# gated out behind a board that did not boot) -- a filter that matches nothing
# must not exit 0 green (test-filter-matching-nothing-exits-zero).
SKIPPED=()
CI_MATCHED=()
# #4160: checks that exited 0 but said they were QUARANTINED, i.e. did not run their
# assertions. regress-a-night did exactly that for twelve days (#1079) and every run
# counted it as a pass, because run_one only saw exit 0. A quarantined check is listed
# here, never under PASS (it still counts in `ran:`, which is what was attempted), and the
# summary refuses the run unless the operator sets
# KOSMOS_BC_ALLOW_QUARANTINE=1, which is printed. So a green run means every check ran.
QUARANTINED=()
# #1079: how many RICH boards booted this run. The card's hypothesis is that this
# fifth concurrent server is what makes the heaviest check retry, so it is the
# one variable the run log has to carry.
RICH_BOOTED=0

# #1818 TEST SEAM (browser-free), off by default; set ONLY by
# tools/test-runner-reexec-1818.sh. It simulates a run KILLED after the checks
# phase begins but before the summary, so the cut-short banner in cleanup() can be
# exercised without launching a browser. It is placed here -- after RAN/RETRIED/
# RICH_BOOTED and the `trap cleanup EXIT` above are all in place -- so cleanup's
# `${#RAN[@]}`/`${RICH_BOOTED}` refs are set -u safe, exactly as they are at the
# real CHECKS_STARTED=1 below (which is past engine launch and so needs a browser
# to reach). Setting CHECKS_STARTED=1 + exit is precisely the state a real kill
# leaves; the seam only lets a test reach it without a Playwright build present.
if [ "${KOSMOS_BC_TEST_CUTSHORT:-0}" = 1 ]; then CHECKS_STARTED=1; RAN+=("test-seam-cutshort"); exit 137; fi

# --- Playwright, borrowed not depended-on -----------------------------------
resolve_pw() {
  if [ -n "${KOSMOS_PW_NODE_PATH:-}" ]; then
    [ -d "$KOSMOS_PW_NODE_PATH/playwright" ] && { printf '%s' "$KOSMOS_PW_NODE_PATH"; return 0; }
    log "KOSMOS_PW_NODE_PATH=$KOSMOS_PW_NODE_PATH has no playwright in it." >&2
    return 1
  fi
  local c
  # #1594: honour KOSMOS_PW_RUNTIME_DIR here too, so a box that relocated the
  # pinned runtime (the override provision-pw.sh accepts) is found by the gate
  # rather than falling through to the npx cache. Default is unchanged.
  for c in "${KOSMOS_PW_RUNTIME_DIR:-$HOME/work/pw-runtime}/node_modules" "$HOME"/.npm/_npx/*/node_modules; do
    if [ -d "$c/playwright" ]; then
      # #1594: resolving from the npx cache means the gate is about to run the
      # MCP's OWN unpinned Playwright, whose browser build is whatever the MCP
      # installed -- the exact skew this card is about. It works, so we use it,
      # but we say so LOUDLY (never silent), on stderr so the captured path is
      # unaffected. The pinned runtime (tools/provision-pw.sh) avoids it.
      case "$c" in
        "$HOME"/.npm/_npx/*)
          log "‼️  Playwright resolved from the npx cache, which is UNPINNED (the MCP's build): $c" >&2
          log "‼️  The gate's browser build is not pinned. Provision the pinned runtime: bash tools/provision-pw.sh (#1594)." >&2
          ;;
      esac
      printf '%s' "$c"; return 0
    fi
  done
  return 1
}

PW_NODE_PATH="$(resolve_pw || true)"
if [ -z "$PW_NODE_PATH" ]; then
  # 🛑 LOUD, NEVER SILENT. A page gate that cannot find a browser and passes
  # anyway is the exact "a check that cannot report its own weakness is not
  # reporting" failure. Block by default; an operator who means to skip must
  # say so, and even then it is said out loud.
  if [ "${KOSMOS_SKIP_BROWSER_CHECKS:-0}" = "1" ]; then
    log "‼️  BROWSER CHECKS SKIPPED: no Playwright found and KOSMOS_SKIP_BROWSER_CHECKS=1."
    log "‼️  The page layer is NOT covered by this run. This is a deliberate opt-out, printed so it is never mistaken for a pass."
    exit 0
  fi
  log "🛑 No Playwright found, so the page layer cannot be checked."
  log "   Provision one and re-run:"
  log "     bash tools/provision-pw.sh   (pins playwright + both browsers to ~/work/pw-runtime, #1594)"
  log "     then re-run: $0"
  log "   Or, to run the rest of the release without page coverage (said out loud): KOSMOS_SKIP_BROWSER_CHECKS=1"
  exit 2
fi
log "Playwright: $PW_NODE_PATH"

# --- Is it the PINNED version? (#1708) --------------------------------------
# 🛑 RESOLVING IS NOT PINNING. resolve_pw accepts ANY node_modules that has a
# `playwright`, and the launch check below proves it can START a browser -- but
# neither proves it is the version tools/provision-pw.sh pinned. A drifted
# pw-runtime (a bare `npm i` there resolves a newer 1.6x) launches fine and
# SILENTLY changes the browser build: the exact #1594 skew, one layer up (#1594
# stopped the PROVISION drifting with --save-exact; the gate never re-checked at
# run time). So read the pin from its single source of truth and compare.
#
# ⚠️ WARN by default, do not block: the launch check below still gates on a
# working browser, and a mismatch during an intentional pin bump (PW_VERSION
# updated, runtime not yet re-provisioned, or vice versa) should be VISIBLE, not
# a hard stop. The whole defect this fixes is that drift was SILENT; a loud warn
# cures that. KOSMOS_PW_STRICT_VERSION=1 makes it a hard stop -- and, because
# "cannot verify the pin" is not "verified pinned", STRICT hard-stops on an
# UNREADABLE version too, not only on a detected mismatch (a fail-closed flag
# must not fail open).
# Read the pin from its single source of truth via the freeze-aware $REPO (not a
# re-derivation from $0, which a bare-basename invocation would misresolve), and
# read the resolved version by PARSING its package.json with node (a greedy sed
# would grab the last "version" in a minified file); PW_PKG is passed in env so a
# path with odd characters cannot break the node expression.
# 📌 playwright's package.json .version is a PROXY for the browser build, which
# is actually pinned by playwright-core. A hand-mismatched runtime (playwright
# 1.62.1 wrapping a different playwright-core) would pass this compare, but
# provision-pw.sh installs them together with --save-exact, and the launch check
# below is the backstop: it starts the browser build this Playwright wants.
_pw_pin="$(sed -n 's/^PW_VERSION="\([^"]*\)".*/\1/p' "$REPO/tools/provision-pw.sh" 2>/dev/null | head -1)"
_pw_got="$(PW_PKG="$PW_NODE_PATH/playwright/package.json" node -e "try{process.stdout.write(String(require(require('path').resolve(process.env.PW_PKG)).version||''))}catch(e){}" 2>/dev/null)"
if [ -z "$_pw_pin" ] || [ -z "$_pw_got" ]; then
  # Cannot VERIFY the pin. Loud, and under STRICT a hard stop (unverified is not pinned).
  if [ -z "$_pw_pin" ]; then _why="could not read PW_VERSION from tools/provision-pw.sh"; else _why="could not read the resolved Playwright's version"; fi
  log "‼️  Could not VERIFY the Playwright version pin: $_why (#1708). The launch check still runs."
  if [ "${KOSMOS_PW_STRICT_VERSION:-0}" = "1" ]; then
    log "🛑 KOSMOS_PW_STRICT_VERSION=1: cannot verify the pin, which is not the same as verified-pinned; refusing to run the page gate."
    exit 2
  fi
elif [ "$_pw_got" != "$_pw_pin" ]; then
  log "‼️  Playwright version DRIFT: resolved $_pw_got, but the pin (tools/provision-pw.sh) is $_pw_pin."
  log "‼️  A drifted runtime changes the browser build silently (#1594/#1708). Re-provision: bash tools/provision-pw.sh"
  if [ "${KOSMOS_PW_STRICT_VERSION:-0}" = "1" ]; then
    log "🛑 KOSMOS_PW_STRICT_VERSION=1: refusing to run the page gate on an unpinned build."
    exit 2
  fi
else
  log "Playwright version: $_pw_got (matches the pin)"
fi

# --- Can it actually LAUNCH? (#1594) ----------------------------------------
# 🛑 A DIRECTORY IS A PROXY; A LAUNCH IS THE THING. `resolve_pw` above accepts any
# node_modules containing a `playwright` directory, and browser builds live in a
# SHARED cache keyed by build number. So a machine can hold two Playwrights
# pinning different builds (measured during the 0.6.14 cut: 1.63.0-alpha wanting
# webkit-2342, 1.62.1 wanting webkit-2336), and the presence of *a* `webkit-*`
# directory is not evidence THIS Playwright can start it.
#
# ⚠️ WITHOUT THIS, THE FIRST NEWS ARRIVES MINUTES IN AND NAMES THE WRONG THING.
# The checks are multi-engine, so a missing webkit reds a check whose chromium
# half was fine, and the step summary collapses it to "the page checks are red".
# The 0.6.14 cut failed step 3b twice on two DIFFERENT missing browsers, and from
# the summary alone you would chase chromium a second time.
#
# 📌 THE ENGINE SET IS DERIVED FROM THE CHECKS, not hardcoded: they differ
# (`['chromium','webkit']` in some, `['chromium']` in others) and a hardcoded list
# is one new check away from being wrong. Union of what the checks name.
PW_ENGINES="$(grep -ho "ENGINES *= *\[[^]]*\]" docs/browser-checks/*.js 2>/dev/null \
  | grep -o "'[a-z]*'" | tr -d "'" | sort -u | tr '\n' ' ')"
[ -n "$PW_ENGINES" ] || PW_ENGINES="chromium"
log "engines the checks ask for: $PW_ENGINES"

pw_launch_failures=""
for _eng in $PW_ENGINES; do
  # Launch and close. Anything else - a version probe, a directory listing - is
  # another proxy, and proxies are what this block exists to replace.
  _err="$(NODE_PATH="$PW_NODE_PATH" node -e "
    const pw = require('playwright');
    (async () => { const b = await pw['$_eng'].launch({ headless: true }); await b.close(); })()
      .catch(e => {
        // The first line carries \"Executable doesn't exist at <path>/<engine>-<build>\",
        // which is the whole diagnostic. Everything after it is Playwright's ASCII
        // install banner, and printing it buries the one fact that matters.
        const first = String((e && e.message) || e).split('\n')[0].split('\u2554')[0].trim();
        console.error(first); process.exit(1);
      });
  " 2>&1)" && { log "  ✅ $_eng launches"; continue; }
  log "  🛑 $_eng CANNOT LAUNCH: $_err"
  pw_launch_failures="$pw_launch_failures $_eng"
done

if [ -n "$pw_launch_failures" ]; then
  # Same posture as the no-Playwright branch above: loud, blocking, and skippable
  # only by an operator who says so out loud.
  if [ "${KOSMOS_SKIP_BROWSER_CHECKS:-0}" = "1" ]; then
    log "‼️  BROWSER CHECKS SKIPPED: these engines cannot launch:$pw_launch_failures"
    log "‼️  The page layer is NOT covered by this run. Deliberate opt-out, printed so it is never mistaken for a pass."
    exit 0
  fi
  log "🛑 The page layer cannot be checked: these engines cannot launch:$pw_launch_failures"
  log "   The error above carries the build number this Playwright wants. Install it FOR THIS"
  log "   Playwright, or point the gate at one whose browsers are present:"
  log "     NODE_PATH=\"$PW_NODE_PATH\" npx playwright install$pw_launch_failures"
  log "     # or: KOSMOS_PW_NODE_PATH=<a self-consistent playwright's node_modules> $0"
  log "   Refusing here rather than mid-run, so the failure names the ENGINE rather than"
  log "   arriving as \"the page checks are red\" after several minutes (#1594)."
  exit 2
fi

# #1818: every engine launches and setup is done -- from here the run WILL boot
# boards and run checks, so any exit past this point that is not the summary is
# an abnormal cut-short the cleanup banner should report (every legit early skip
# above exits before this line).
CHECKS_STARTED=1

new_sandbox() {
  local sb; sb="$(mktemp -d "$RUN_DIR/sb.XXXXXX")"
  printf '%s' "$sb"
}

# Write a list-panes fixture so the board reports a fixture fleet (april,
# mikey), which the project and composition checks need on screen.
write_fleet() {
  local sb="$1"
  node -e "const f=require('./test-support/fleet');process.stdout.write([f.line({session:'april-discord'}),f.line({session:'mikey-discord'})].join('\n')+'\n')" \
    > "$sb/panes.txt"
}

# Every fixture server below is started as `node ./server.js`, never
# `node server.js`. `pkill -f "node server.js"` is a substring match on the
# command line, and agents on the build Mac run it to restart the board; at
# 11:42 on 2026-08-25 one such sweep took seven fixture servers with it and
# killed cut 0.5.28's page checks (11 checks refused, one cut lost). The
# board itself survived because launchd starts it by absolute path, so the
# string never occurs in its argv. `./` is the same protection here. It does
# not protect against `pkill -f node` or `pkill -f server.js`; nothing can.
# (Shredder's diagnosis; server.js reads no argv and resolves every path from
# __dirname, so the form of the invocation changes nothing it does.)
# Boot ./server.js sandboxed on $port with the fixture fleet. Echoes nothing;
# records the pid. Waits until /api/status answers.
# ⭐ THE FIXTURE FOUR CHECKS WERE BLOCKED ON (#1072). write_fleet seeds TWO
# running agents and nothing else, which is all most checks need. Four of the
# ten unwired checks are unwired for want of a richer board, and NONE of them
# was a product defect -- they were never run because the shared boards cannot
# show them their subject:
#   render-org-chart    wants FOUR or more agents (measured: it fails at 3)
#   render-not-running  wants an agent that EXISTS and is NOT running
#   render-survival     wants the same
#   render-list-row     wants BOTH, so it can compare the two row kinds
# An agent that exists and is not running is a PROFILE with no pane. That is
# the whole trick, and it is why a roster-only fixture cannot produce one.
write_fleet_rich() {
  local sb="$1"
  # 🛑 THREE RUNNING, AND THE COUNT IS LOAD-BEARING. With the two not-running
  # agents below this board holds FIVE agents, and render-org-chart asserts the
  # drawing fills more than a third of its canvas, which is a function of how
  # many nodes there are. MEASURED across sizes against this exact check:
  #     3 agents  fail        4 agents  59%  pass
  #     5 agents  59%  pass   6 agents  53%  FAIL
  # So it passes in a BAND, not above a floor. Adding an agent here to make
  # some future check happy will take org-chart red, and it will look like a
  # layout regression rather than a fixture change.
  node -e "const f=require('./test-support/fleet');process.stdout.write(['april','mikey','donnie'].map((n)=>f.line({session:n+'-discord'})).join('\n')+'\n')" \
    > "$sb/panes.txt"
  # The not-running ones: a profile and a worker dir, and deliberately NO pane.
  # ⚠️ TWO OF THEM, AND THE NAMES ARE NOT INTERCHANGEABLE. render-not-running
  # matches /ghosty/ and render-survival matches /brigitte/, each hardcoded in
  # the check. Seeding only one made render-survival fail IN THE RUNNER after
  # passing on a board booted by hand: the exact fresh-board-versus-in-sequence
  # gap this whole card is about, reproduced in the fix for it.
  mkdir -p "$sb/data/Kosmos/profiles" "$sb/workers/ghosty" "$sb/workers/brigitte"
  printf '%s\n' '{"role":"Copywriter","displayName":"Ghosty"}' \
    > "$sb/data/Kosmos/profiles/ghosty.json"
  printf '%s\n' '{"role":"helper"}' \
    > "$sb/data/Kosmos/profiles/brigitte.json"
}
# #6714: render-survival's own agents, added to the rich board just before it runs (it runs last there, so no earlier
# check sees them: render-org-chart passes only in a 4-5 agent band, and a restart notice would sit on screen during
# the others). The notice names only an agent that has RUN here (a liveness record), so brigitte and marilyn carry one
# and leftover, a folder that never ran, does not. The board's survey runs on every poll, so they show without a restart.
seed_survival_rich() {
  local sb="$1" n
  mkdir -p "$sb/data/Kosmos/liveness" "$sb/data/Kosmos/profiles" "$sb/workers/marilyn" "$sb/workers/leftover"
  printf '%s\n' '{"role":"helper"}' > "$sb/data/Kosmos/profiles/marilyn.json"
  printf '%s\n' '{"role":"helper"}' > "$sb/data/Kosmos/profiles/leftover.json"
  for n in brigitte marilyn; do printf '%s\n' '{"at":"2026-10-20T00:00:00Z"}' > "$sb/data/Kosmos/liveness/$n.json"; done
}
# 🛑 THE BOARD SCANS THE OPERATOR'S REAL $HOME UNLESS THIS IS SET.
# `status.configRoots()` (engine/status.js:56) returns [CONFIG_ROOT] when the
# variable is set and otherwise walks $HOME for `.claude*`. This harness set it
# NOWHERE, so every board booted here has been reading whatever agents happen to
# live on the machine running the checks.
# ⭐ IT IS A FALSE-GREEN MACHINE, NOT JUST NOISE: the first-run create ending
# calls frFindAgents() and paints the FOUND screen instead whenever that scan
# returns anything, so a check asserting the create ending passes or fails on
# how many agents the operator happens to have. Mine passed on my own sandboxed
# board and failed in the suite for exactly this reason, and the difference was
# invisible in both transcripts.
# 📌 Same defect as #1134, which fixed only docs/browser-checks/thread-server.js.
# The default is per-sandbox so each board is isolated; a caller may override.
boot_board_rich() {
  local sb="$1" port="$2"
  write_fleet_rich "$sb"
  AGENT_WORKFORCE_HOME="$(board_home "$sb")" AGENT_WORKFORCE_SKILLS_DIR="$(board_skills "$sb")" \
  AGENT_WORKFORCE_DATA="$sb/data" AGENT_WORKFORCE_WORKERS="$sb/workers" \
    AGENT_WORKFORCE_LAUNCH="$sb/launch" AGENT_WORKFORCE_PROJECTS="$sb/projects" \
    AGENT_WORKFORCE_TMUX_BIN="$FAKE_TMUX" AGENT_WORKFORCE_FAKE_PANES="$sb/panes.txt" \
    AGENT_WORKFORCE_RELEASE_BASE="http://127.0.0.1:9/dist" AGENT_WORKFORCE_DRY_RUN=1 \
    AGENT_WORKFORCE_CONFIG_ROOT="${AGENT_WORKFORCE_CONFIG_ROOT:-$sb/config}" \
    AGENT_WORKFORCE_CLAUDE_CONFIG="${AGENT_WORKFORCE_CLAUDE_CONFIG:-$sb/config/.claude.json}" \
    PORT="$port" node ./server.js > "$sb/server.log" 2>&1 &
  SERVER_PIDS+=("$!")
  # #1079: counted HERE rather than at the call sites. There are two today, and a
  # counter maintained per caller is one new caller away from being wrong.
  if wait_up "$port" "$sb/server.log"; then
    RICH_BOOTED=$((RICH_BOOTED+1)); return 0
  fi
  return 1
}
# #1870: a DENSE, DEEP org-chart board whose STATIC orgPlace overlaps, so the
# reduced-motion settle is load-bearing. render-org-reduced-motion asserts no two
# discs overlap after the synchronous settle; on the flat write_fleet_rich board
# static orgPlace is already 0 overlaps, so that arm would be vacuous there. This
# was a manager (boss) with EIGHT direct reports -- which orgPlace packed into a
# ~69deg arc so the discs sat ~33px apart, inside their 44px diameter -- plus two
# second-level reports for depth. #4434: a tree is now laid out with no faces
# touching, so render-org-reduced-motion boots this board with ORG_FLAT_DENSE
# (below) and this default tree is unused. Every agent RUNNING (a pane) so it enters the
# roster; the tree is expressed by reportsTo in each profile. Seeded in node,
# not bash: macOS bash is 3.2 and has no associative arrays.
# 🛑 NOT write_fleet_rich with more agents: render-org-chart's fill-band
# assertion is keyed to node count (see write_fleet_rich), so a denser shared
# board would take that check red. This board is separate for that reason.
# #4434: an optional second argument is the tree as JSON ([[name, reportsTo], ...]); without it, the
# dense #1870 tree above.
write_fleet_org() {
  local sb="$1"
  mkdir -p "$sb/data/Kosmos/profiles" "$sb/workers"
  SB_ORG="$sb" ORG_TREE="${2:-}" node -e '
    const f = require("./test-support/fleet");
    const fs = require("fs");
    const sb = process.env.SB_ORG;
    const tree = process.env.ORG_TREE ? JSON.parse(process.env.ORG_TREE)
      : [["boss",""],["c1","boss"],["c2","boss"],["c3","boss"],["c4","boss"],
         ["c5","boss"],["c6","boss"],["c7","boss"],["c8","boss"],["g1","c1"],["g2","c1"]];
    const lines = [];
    for (const [a, to] of tree) {
      lines.push(f.line({ session: a + "-discord" }));
      fs.mkdirSync(sb + "/workers/" + a, { recursive: true });
      fs.writeFileSync(sb + "/data/Kosmos/profiles/" + a + ".json",
        JSON.stringify({ role: "Worker", reportsTo: to, dir: sb + "/workers/" + a }, null, 2) + "\n");
    }
    fs.writeFileSync(sb + "/panes.txt", lines.join("\n") + "\n");
  '
}
# kosmos#4909: a board this script boots gets its OWN home and skills folder (under its sandbox) when it would
# otherwise inherit the RUN's (KOSMOS_BC_RUN_HOME / KOSMOS_BC_RUN_SKILLS), so what one board's checks leave
# there (an account, a CLAUDE.md, a skill) never reaches another board's. A home the caller set for this board
# (AGENT_WORKFORCE_HOME="$sbN/home" boot_board ...) is kept.
board_home() {
  local sb="$1"
  if [ -n "${KOSMOS_BC_RUN_HOME:-}" ] && [ "${AGENT_WORKFORCE_HOME:-}" = "$KOSMOS_BC_RUN_HOME" ]; then
    mkdir -p "$sb/home"
    # The control's seed reaches the board's own home (review 1: in the run home alone nothing read it), once: a board
    # booted again on the same sandbox keeps what its first life wrote (review 2).
    if [ -n "${KOSMOS_BC_SEED_HOME:-}" ] && [ ! -e "$sb/.seeded" ]; then
      # Inside $(...), so an exit would end only the subshell and hand the board an EMPTY home (the real one):
      # the failure is recorded instead and fails the run at its summary, and the board keeps its own folder.
      # Its stderr goes to the board's own log (the redirect on the boot line applies first), which cleanup removes, so
      # the sandbox is recorded in the marker for the summary to print (review 3). A sentinel, not emptiness, says
      # "seeded once", so a board that empties its own home is not seeded again.
      if cp -R "$KOSMOS_BC_SEED_HOME/." "$sb/home/" 2>/dev/null; then : > "$sb/.seeded"
      else printf '%s\n' "$sb/home" >> "$RUN_DIR/seed-failed"; fi
    fi
    printf '%s' "$sb/home"
  else printf '%s' "${AGENT_WORKFORCE_HOME:-}"; fi
}
board_skills() {
  local sb="$1"
  if [ -n "${KOSMOS_BC_RUN_SKILLS:-}" ] && [ "${AGENT_WORKFORCE_SKILLS_DIR:-}" = "$KOSMOS_BC_RUN_SKILLS" ]; then
    mkdir -p "$sb/skills"; printf '%s' "$sb/skills"
  else printf '%s' "${AGENT_WORKFORCE_SKILLS_DIR:-}"; fi
}
boot_board_org() {
  local sb="$1" port="$2"
  write_fleet_org "$sb" "${3:-}"
  AGENT_WORKFORCE_HOME="$(board_home "$sb")" AGENT_WORKFORCE_SKILLS_DIR="$(board_skills "$sb")" \
  AGENT_WORKFORCE_DATA="$sb/data" AGENT_WORKFORCE_WORKERS="$sb/workers" \
    AGENT_WORKFORCE_LAUNCH="$sb/launch" AGENT_WORKFORCE_PROJECTS="$sb/projects" \
    AGENT_WORKFORCE_TMUX_BIN="$FAKE_TMUX" AGENT_WORKFORCE_FAKE_PANES="$sb/panes.txt" \
    AGENT_WORKFORCE_RELEASE_BASE="http://127.0.0.1:9/dist" AGENT_WORKFORCE_DRY_RUN=1 \
    AGENT_WORKFORCE_CONFIG_ROOT="${AGENT_WORKFORCE_CONFIG_ROOT:-$sb/config}" \
    AGENT_WORKFORCE_CLAUDE_CONFIG="${AGENT_WORKFORCE_CLAUDE_CONFIG:-$sb/config/.claude.json}" \
    PORT="$port" node ./server.js > "$sb/server.log" 2>&1 &
  SERVER_PIDS+=("$!")
  wait_up "$port" "$sb/server.log"
}
boot_board() {
  local sb="$1" port="$2"
  write_fleet "$sb"
  AGENT_WORKFORCE_HOME="$(board_home "$sb")" AGENT_WORKFORCE_SKILLS_DIR="$(board_skills "$sb")" \
  AGENT_WORKFORCE_DATA="$sb/data" AGENT_WORKFORCE_WORKERS="$sb/workers" \
    AGENT_WORKFORCE_LAUNCH="$sb/launch" AGENT_WORKFORCE_PROJECTS="$sb/projects" \
    AGENT_WORKFORCE_TMUX_BIN="$FAKE_TMUX" AGENT_WORKFORCE_FAKE_PANES="$sb/panes.txt" \
    AGENT_WORKFORCE_RELEASE_BASE="http://127.0.0.1:9/dist" AGENT_WORKFORCE_DRY_RUN=1 \
    AGENT_WORKFORCE_CONFIG_ROOT="${AGENT_WORKFORCE_CONFIG_ROOT:-$sb/config}" \
    AGENT_WORKFORCE_CLAUDE_CONFIG="${AGENT_WORKFORCE_CLAUDE_CONFIG:-$sb/config/.claude.json}" \
    PORT="$port" node ./server.js > "$sb/server.log" 2>&1 &
  SERVER_PIDS+=("$!")
  wait_up "$port" "$sb/server.log"
}

# Boot the thread fixture server (self-sandboxing, its own fleet).
boot_thread_server() {
  local sb="$1" port="$2"
  AGENT_WORKFORCE_DATA="$sb/data" AGENT_WORKFORCE_WORKERS="$sb/workers" \
    AGENT_WORKFORCE_LAUNCH="$sb/launch" AGENT_WORKFORCE_PROJECTS="$sb/projects" \
    PORT="$port" node docs/browser-checks/thread-server.js > "$sb/server.log" 2>&1 &
  SERVER_PIDS+=("$!")
  wait_up "$port" "$sb/server.log"
}

wait_up() {
  local port="$1" logf="$2" i
  # kosmos#5231: which log belongs to the board on which port, so a check that later finds that board gone
  # (ECONNREFUSED) can print what its server said before cleanup removes the sandbox (board_log_tail).
  [ -n "${RUN_DIR:-}" ] && printf '%s\t%s\n' "$port" "$logf" >> "$RUN_DIR/board-logs.tsv" 2>/dev/null
  # KOSMOS_BC_WAIT_TRIES only exists so the #1073 test can exercise the timeout
  # arm without waiting the real 30s (60 * 0.5s). Unset in every real run.
  for i in $(seq 1 "${KOSMOS_BC_WAIT_TRIES:-60}"); do
    curl -s "http://127.0.0.1:$port/api/status" >/dev/null 2>&1 && return 0
    # #1073: a port picked up front but bound minutes later can be taken by
    # another run in the interim. The server then fails to bind and exits, so
    # polling the full 30s only delays a red whose cause is already sitting in
    # the log. Read the collision from the server's own log and report it BY
    # NAME, turning an unattributable flaky red into an attributable one.
    #
    # Two shapes reach the log and the pattern must match BOTH. The board server
    # (server.js, run by boot_board/boot_board_org and every inline `node
    # ./server.js` boot) catches EADDRINUSE and writes a friendly "port <N> is already in
    # use. Is a board already running?" (server.js ~9345) - no "EADDRINUSE", no
    # "address". A server without that graceful path (thread-server.js, or any
    # bare node default) emits a raw "listen EADDRINUSE: address already in use".
    # The raw shape is caught by EADDRINUSE; the board shape by the phrase
    # "is already in use". Preferring "is already in use" over a bare
    # "already in use" excludes the realistic benign boot diagnostic ("name
    # already in use", a coordinator 409) - it matters because this grep only
    # runs when /api/status has NOT answered, so a benign match would abort an
    # otherwise-healthy boot. (curl-first each iteration already means a server
    # that DOES come up returns 0 before this grep ever runs.) It is a substring
    # match, not a word-boundary guard, so a contrived token ending in "is"
    # ("...analysis already in use") would still match; no such string is emitted
    # to a server log today, and #1073 tracks tightening if one ever appears.
    if [ -f "$logf" ] && grep -qiE 'EADDRINUSE|is already in use' "$logf" 2>/dev/null; then
      log "port :$port was already in use when the server tried to bind it (#1073 pick-to-bind collision, NOT a flaky check). server log tail:"
      tail -5 "$logf" 2>/dev/null
      return 1
    fi
    sleep 0.5
  done
  log "server on :$port never answered; log tail:"; tail -5 "$logf" 2>/dev/null
  return 1
}

# kosmos#5231: board_log_tail <capture>: when a failed attempt's output shows a board refusing connections
# (node's ECONNREFUSED, or Playwright's net::ERR_CONNECTION_REFUSED, at 127.0.0.1:<port>), print the tail of THAT board's server.log, found through the port->log map
# wait_up keeps. The sandbox is removed at cleanup, so this is the only moment its server's last words exist
# (#5231: an org board died between a check's two attempts on a loaded Mortals run, and nobody saw why). It also
# says whether the server is still answering. Prints nothing when no refused board is named or none is known.
board_log_tail() {
  local cap="$1" port logf
  [ -f "$cap" ] && [ -n "${RUN_DIR:-}" ] && [ -f "$RUN_DIR/board-logs.tsv" ] || return 0
  for port in $(grep -oE '(ECONNREFUSED|ERR_CONNECTION_REFUSED)[^0-9]*127\.0\.0\.1:[0-9]+' "$cap" | grep -oE '[0-9]+$' | sort -u); do
    logf="$(awk -F '\t' -v p="$port" '$1 == p { f = $2 } END { print f }' "$RUN_DIR/board-logs.tsv")"
    if [ -n "$logf" ] && [ -f "$logf" ]; then
      if curl -s -m 2 "http://127.0.0.1:$port/api/status" >/dev/null 2>&1; then
        log "the board on :$port refused a connection but answers now; the last 20 lines of its server log:"
      else
        log "the board on :$port is GONE (refuses connections); the last 20 lines of its server log ($logf):"
      fi
      tail -20 "$logf" 2>/dev/null | cut -c1-300 | sed 's/^/    | /'   # review: one huge line (a heap dump) stays readable
    else
      log "port :$port refused connections; it is not a board this run booted, so there is no server log to show"
    fi
  done
  return 0
}

# run_one <label> <cmd...>: run a check headless, retry ONCE on failure, and say
# out loud when it retried. A green that quietly retried is indistinguishable
# from a clean green, so the retry is always printed.
# A red must say WHY in the summary, or it gets re-run instead of read (#616:
# the gate now asks 28 checks, and a label alone is a coin to flip). Each
# attempt's output is captured as well as streamed, and on the final failure
# the check's own FAIL and error lines are kept and printed under its label.
REASONS=()
# kosmos#10327: every final failure, as one machine line, the moment the runner is next between two checks. The
# list is added to in two dozen places, and only three of them print a line of their own (kosmos#9785), so nothing
# outside could tell a final red from a first attempt before the summary. A cut that runs the suite beside this
# reads these lines and says the red hours before the suite ends (tools/lib/page-failed-list.sh,
# kosmos_page_red_watch). Called where every check starts and once before the summary, so each entry is printed
# exactly once. A check's own failure is said when the next check starts; one added between checks (a board that
# did not boot) waits for the next check too, which can follow another board's boot. It changes no verdict: the
# summary and the exit are as they were.
SAID_FAILED=0
bc_say_new_failures() {
  while [ "$SAID_FAILED" -lt "${#FAILED[@]}" ]; do
    log "FAILED-NOW:  ${FAILED[$SAID_FAILED]}"
    SAID_FAILED=$((SAID_FAILED + 1))
  done
}
run_one() {
  bc_say_new_failures
  local label="$1"; shift
  # #2445: CI ALLOWLIST. When KOSMOS_BC_CI_ALLOWLIST is set (a space- or comma-
  # separated list of check names), run ONLY the named checks and skip the rest.
  # It exists so the per-PR CI gate runs the timing-INSENSITIVE DOM-state class
  # (the #2085 gate class: element present / hidden / clickable / labeled) and
  # leaves the timing/animation/paint checks -- which on the slow, headless
  # runner are both fragile (a "within 20s" assertion flakes) and low-confidence
  # (SwiftShader software rendering) -- to the cut-time 3b on a dev Mac (headless
  # too, but on a faster, quieter machine, where they are measured reliable). A green under this env is the DOM-state gate,
  # NOT full 3b coverage. #4119: the PR job's list also carries the checks its page diff
  # selects (tools/bc-pr-select.js), which can be timing or paint checks.
  # Unset (the release cut, a dev run) => every check runs,
  # exactly as before. The case pattern is unquoted on purpose so the globs bind;
  # the label is wrapped in literal spaces for a whole-word match.
  #
  # SCOPE (#2445): this gates run_one ONLY, not the board boots above each check
  # group. So in CI mode a board is still booted for a group even when only some of
  # its checks are allowlisted (cheap: an idle node HTTP server), and on the FAILURE
  # path a board that does not boot still appends its WHOLE group to FAILED,
  # off-allowlist names included. That is a safe false-RED, not a scope hole: an
  # allowlisted check that could not run is independently caught by the summary's
  # never-ran guard, so the run reds correctly; the extra names are noise on an
  # already-failing run. Gating the ~12 board-boot branches too would cut that noise
  # but is not worth the risk on this cut-critical driver -- boards boot on a clean
  # runner and the direction is safe.
  if [ -n "${KOSMOS_BC_CI_ALLOWLIST:-}" ]; then
    case " ${KOSMOS_BC_CI_ALLOWLIST//,/ } " in
      *" $label "*) CI_MATCHED+=("$label") ;;   # allowlisted -- fall through and run it
      *) SKIPPED+=("$label"); log "SKIP  $label (not in KOSMOS_BC_CI_ALLOWLIST)"; return 0 ;;
    esac
  fi
  local cap; cap="$(mktemp "${TMPDIR:-/tmp}/kosmos-bc-out.XXXXXX")"
  RAN+=("$label")
  sec "$label"
  HEADED=0 NODE_PATH="$PW_NODE_PATH" "$@" 2>&1 | tee "$cap"; local rc="${PIPESTATUS[0]}"
  if [ "$rc" -eq 0 ]; then
    bc_quarantine_note "$label" "$cap" || log "PASS  $label"
    rm -f "$cap"
    return 0
  fi
  # ⚠️ 126 AND 127 ARE NOT ASSERTIONS. They mean the thing could not be run
  # at all (a binary missing, like `timeout` on macOS, or not executable),
  # and they were read as four failed checks on 2026-08-24 by the person who
  # wrote this line. A gate must still refuse on them, and it must not retry
  # them (the binary will not appear), and it must say what they are.
  if [ "$rc" -eq 126 ] || [ "$rc" -eq 127 ]; then
    log "COULD NOT RUN  $label (exit $rc: a program it needs is missing or not executable; this is not an assertion failing)"
    FAILED+=("$label")
    REASONS+=("$label:"$'\n'"           exit $rc: could not run, a program it needs is missing or not executable. Read the line above the exit, not the assertions.")
    rm -f "$cap"
    return 1
  fi
  # kosmos#4909: 97 is lib-sandbox-home.js saying the control's SEED could not be copied into this check's home. Not
  # the check: no retry, and named as the seed, so a control run never reads it as "this check reads unset state".
  if [ "$rc" -eq 97 ] && [ -n "${KOSMOS_BC_SEED_HOME:-}" ]; then   # review 5: only in a seeded run
    log "SEED NOT COPIED  $label (exit 97: the kosmos#4909 control's seed could not be copied into its home; not the check)"
    FAILED+=("kosmos-4909-seed-copy:$label")
    REASONS+=("kosmos-4909-seed-copy:$label:"$'\n'"           exit 97: the seed could not be copied into this check's own home; the check itself did not run.")
    rm -f "$cap"
    return 1
  fi
  board_log_tail "$cap"   # kosmos#5231: a board that died says why, before the retry overwrites this attempt
  log "⚠️  $label failed once, retrying (flaky-timeout guard). A retried pass is reported, not hidden."
  RETRIED+=("$label")
  if HEADED=0 NODE_PATH="$PW_NODE_PATH" "$@" 2>&1 | tee "$cap"; [ "${PIPESTATUS[0]}" -eq 0 ]; then
    bc_quarantine_note "$label" "$cap" || log "PASS  $label (on retry: treat repeated retries as a finding, not noise)"
    rm -f "$cap"
    return 0
  fi
  board_log_tail "$cap"   # kosmos#5231
  log "FAIL  $label (failed twice)"
  FAILED+=("$label")
  local why; why="$(grep -E '^\s*(FAIL|✖)|Error|Timeout|REFUS|refus' "$cap" | grep -vE '^\s*at ' | head -3 | cut -c1-200 | sed 's/^/           /')"
  REASONS+=("$label:"$'\n'"${why:-           (no FAIL or error line in its output; read the full log)}")
  rm -f "$cap"
  return 1
}

# free-ish ports, distinct per check
# Ports come from the OS, one per boot, chosen at the moment this run starts
# (#633). They used to be fixed (17341 to 17347), and two runs of this script
# on one Mac, the release gate and a person's own check, talked to each
# other's boards and then lost them when the other run ended: a red that read
# as a flaky check and was a collision. A port the kernel just handed out is
# free for this run alone.
#
# #1073, honest about the window: #633's "a few milliseconds between picking and
# binding" holds only for the FIRST port bound. pick_ports takes all 16 up front
# (below), but the servers bind them across the whole run, so a port bound late
# (minutes into the run) has a pick-to-bind window of MINUTES, not milliseconds.
# It is still a NARROW race, not an inevitability: free_port binds :0 and the
# kernel hands out ephemeral ports monotonically, so two runs minutes apart land
# in well-separated blocks and only collide if the ephemeral counter wraps or a
# run reuses a just-freed block. When it does fire, the loser's server fails to
# bind and exits: the board server (server.js) writes a friendly "port <N> is
# already in use" line, a bare node server a raw EADDRINUSE. wait_up matches
# either from the server log and names the collision (#1073) rather than a
# generic 30s flaky timeout, so it is attributable, not a flaky check. Closing
# the race fully (re-picking a port when its bind loses) is a larger change
# tracked on #1073.
# The chosen ports are printed so a log can be read back against a boot.
free_port() {
  node -e 'const s=require("node:net").createServer();s.listen(0,"127.0.0.1",()=>{process.stdout.write(String(s.address().port));s.close()})'
}
pick_ports() {
  local picked=() p n
  while [ "${#picked[@]}" -lt 21 ]; do
    p="$(free_port)"
    for n in ${picked[@]+"${picked[@]}"}; do [ "$n" = "$p" ] && p=""; done
    [ -n "$p" ] && picked+=("$p")
  done
  P1="${picked[0]}"; P2="${picked[1]}"; P3="${picked[2]}"; P4="${picked[3]}"; P5="${picked[4]}"; P6="${picked[5]}"; P7="${picked[6]}"; P8="${picked[7]}"; P9="${picked[8]}"; P10="${picked[9]}"; P11="${picked[10]}"; P12="${picked[11]}"; P13="${picked[12]}"; P14="${picked[13]}"; P15="${picked[14]}"; P16="${picked[15]}"; P17="${picked[16]}"; P18="${picked[17]}"; P19="${picked[18]}"; P20="${picked[19]}"; P_CAT="${picked[20]}"
}
pick_ports
log "ports for this run: $P1 $P2 $P3 $P4 $P5 $P6 $P7 $P8 $P9 $P10 $P11 $P12 $P13 $P14 $P15 $P16 $P17 $P18 $P19 $P20, catalogue $P_CAT (chosen by the OS, #633)"

# #4632: the roles and teams catalogue a board downloads when the role picker opens. Every board
# here gets it from this local server, which serves the genuine published files (signed with the
# catalogue repo's key, test-support/catalogue-published/), so no board asks installkosmos.com
# (#4253) and every picker sees the same catalogue whatever the network does. Only the two file
# names are served; anything else is a 404.
node -e '
  const http = require("node:http"), fs = require("node:fs"), path = require("node:path");
  const dir = path.join(process.cwd(), "test-support", "catalogue-published");
  http.createServer((q, r) => {
    const name = String(q.url).split("?")[0].replace(/^\//, "");
    if (!["catalogue.json", "catalogue.json.sig"].includes(name)) { r.writeHead(404); r.end(); return; }
    r.writeHead(200); r.end(fs.readFileSync(path.join(dir, name)));
  }).listen(Number(process.argv[1]), "127.0.0.1");
' "$P_CAT" > "$RUN_DIR/catalogue-server.log" 2>&1 &
SERVER_PIDS+=("$!")
# Up before any board boots: a server that lost its port would otherwise read as a missing catalogue.
for _i in $(seq 1 40); do curl -fsS -o /dev/null "http://127.0.0.1:$P_CAT/catalogue.json" 2>/dev/null && break; sleep 0.25; done
curl -fsS -o /dev/null "http://127.0.0.1:$P_CAT/catalogue.json" 2>/dev/null \
  || log "the local catalogue server on $P_CAT did not answer (see $RUN_DIR/catalogue-server.log): picker checks will see no catalogue"
export KOSMOS_CATALOGUE_BASE="http://127.0.0.1:$P_CAT/"
log "catalogue for every board: $KOSMOS_CATALOGUE_BASE (the published files, served locally)"

# --- 1. regress-a-night: a night's releases still COMPOSE --------------------
# The one check that asserts the whole board still hangs together (three
# layouts, the switches, accounts, delete history, a task page with parts).
# Computed-state only, so headless is sound.
sb1="$(new_sandbox)"
# #1079: regress-a-night asserts the Settings accounts list draws a row. Since #3675 every fixture board
# reads a sandboxed home, so this board used to pass only by listing the host Mac's own accounts, and
# with the sandbox it had none. It gets its own home with one known example.com default account (the
# shape sb4 seeds for render-accounts-openai, and a projects dir so it is a real install's state),
# rather than seeding the run-wide home that other checks expect to hold no accounts.
mkdir -p "$sb1/home/.claude/projects"
printf '{"oauthAccount":{"emailAddress":"night@example.com"}}' > "$sb1/home/.claude.json"
if AGENT_WORKFORCE_HOME="$sb1/home" boot_board "$sb1" "$P1"; then
  # ⚠️ NODE_PATH on the --seed extraction too: regress-a-night.js requires
  # playwright at module load, BEFORE it reaches the --seed branch, so pulling
  # the seed lines out needs the browser resolvable even though the seed itself
  # never launches one. Without it the extraction printed nothing and the board
  # came up with no project, and the task-page click just timed out.
  seed_js="$(NODE_PATH="$PW_NODE_PATH" node docs/browser-checks/regress-a-night.js --seed)"
  AGENT_WORKFORCE_DATA="$sb1/data" AGENT_WORKFORCE_WORKERS="$sb1/workers" \
    AGENT_WORKFORCE_LAUNCH="$sb1/launch" AGENT_WORKFORCE_PROJECTS="$sb1/projects" \
    AGENT_WORKFORCE_TMUX_BIN="$FAKE_TMUX" AGENT_WORKFORCE_FAKE_PANES="$sb1/panes.txt" \
    node -e "$seed_js"
  run_one "regress-a-night" env KOSMOS_URL="http://127.0.0.1:$P1" node docs/browser-checks/regress-a-night.js
else
  FAILED+=("regress-a-night (server did not boot)")
fi

# 🛑 THE FIVE POSTING CHECKS ARE HANDED THIS HARNESS'S OWN SANDBOX ROOT.
#
# kosmos#1156 made those five refuse to run unless AGENT_WORKFORCE_DATA sits
# under a temp root, so a check that creates projects or completes first run
# cannot be pointed at somebody's real board. The guard was right and its
# PREMISE WAS FALSE: this script boots a sandboxed BOARD, then ran each check
# with only KOSMOS_URL passed through. The sandbox was real and the check could
# not see it, so all five refused and the 0.5.90 cut aborted at the page checks.
#
# ⚠️ WHAT THE GUARD CAN AND CANNOT KNOW, stated so nobody widens it wrongly: it
# answers "am I running in a sandboxed context", NOT "is the board I am about to
# POST to a fixture". A check cannot learn the second from its own environment.
# Passing this harness's sandbox root is therefore honest rather than a
# loophole: inside here, the first question's answer really is yes.
#
# ⇒ Each check gets the root of the board IT targets, not a nearby one, so the
#   variable also says something true about which fixture it is talking to.
# --- 2. render-projects: the project page's honesty rules -------------------
sb2="$(new_sandbox)"
if boot_board "$sb2" "$P2"; then
  run_one "render-projects" env AGENT_WORKFORCE_DATA="$sb2/data" node docs/browser-checks/render-projects.js \
    "http://127.0.0.1:$P2" "$sb2/shots" "$sb2"
  # #774: the consolidated view under each Agents layout, on the same board.
  # It seeds its own project inside $sb2 (and proves the server writes there),
  # so it stands alone if render-projects fails; puts the layout back after.
  run_one "render-consolidated-layouts" env AGENT_WORKFORCE_DATA="$sb2/data" node docs/browser-checks/render-consolidated-layouts.js \
    "http://127.0.0.1:$P2" "$sb2"
  # #2154: the board-view toggle in the header (tabbed) and the agents rail
  # (consolidated). It only PUTs /api/style and restores the saved layout after,
  # seeding no project, so it is safe on this shared board and above the
  # width check below. Same <url> <sandbox> args as the consolidated check.
  run_one "render-viewtoggle-header-2154" env AGENT_WORKFORCE_DATA="$sb2/data" node docs/browser-checks/render-viewtoggle-header-2154.js \
    "http://127.0.0.1:$P2" "$sb2"
  # #1310 item 2: the projects grid card matches the agents board width, and a
  # long title truncates instead of widening the card.
  # ⚠️ LAST IN THIS BLOCK ON PURPOSE. It POSTs a long-titled project to seed
  # itself, and this board is shared with the two checks above; running it
  # after them means its fixture cannot reach their assertions. Anything added
  # here later should go ABOVE it, not below.
  run_one "render-grid-card-width" env AGENT_WORKFORCE_DATA="$sb2/data" KOSMOS_URL="http://127.0.0.1:$P2" \
    node docs/browser-checks/render-grid-card-width.js "$sb2/shots-gridwidth"
else
  FAILED+=("render-projects (server did not boot)")
fi

# #1303 H item 3: the member dialog. Self-contained -- it builds its own fixture
# fleet and runs the server in-process, so it needs no board from this harness
# and stands alone if the block above fails.
#
# 🛑 IT SHIPPED UNWIRED. The commit that added it (7b4e8a91) put the file in
# docs/browser-checks/ and never referenced it here, so it has never run once.
# The dialog it covers is Josh's own request, and on the day it landed the ONLY
# gate coverage of that area was render-projects still asserting the design it
# replaced: one check red for the wrong reason and its replacement not running.
# That is #812's "a check that is never run catches nothing at all", on a
# check one day old.
run_one "render-member-modal" node docs/browser-checks/render-member-modal.js

# --- #4885: an agent's picture fits the Kosmos+ community -------------------
# Needs no board: it lifts fitPicture out of web/index.html and runs it in both engines (WebKit cannot write WebP,
# so it is the engine that exercises the JPEG fallback).
run_one "render-picture-fit-4885" env ENGINES=chromium,webkit node docs/browser-checks/render-picture-fit-4885.js

# --- 11-06: message line spacing 1.6 in the project room (Josh) --------------
# Needs no board: it draws a real room row from pjRoomRow over file:// and measures the drawn line height.
# Its own run_one line, not a gated.txt entry (#3929), because it passes ENGINES=chromium,webkit.
run_one "render-msg-linespacing-1106" env ENGINES=chromium,webkit node docs/browser-checks/render-msg-linespacing-1106.js

# --- #4930: click a file a message carries to see it full page ---------------
# Needs no board: it serves the real page with every /api call stubbed and draws real attachment cards.
# Its own run_one line, not a gated.txt entry (#3929), because it passes ENGINES=chromium,webkit: gated.txt
# lines run with the default engine only.
run_one "render-file-preview-4930" env ENGINES=chromium,webkit node docs/browser-checks/render-file-preview-4930.js

# --- #11094: a late picture must not move the reader off their message ------
# Needs no board: it serves the real page with every /api call stubbed and paints real DM and room rows.
# Its own run_one line, not a gated.txt entry (#3929), because it passes ENGINES=chromium,webkit: the Mac app
# Josh reported this in runs on WebKit.
run_one "render-dm-picture-hold-11094" env ENGINES=chromium,webkit node docs/browser-checks/render-dm-picture-hold-11094.js

# --- #11480: a reaction on the newest message stays above the composer ------
# Needs no board, like #11094 above, and for the same reason runs both engines: the Mac app runs on WebKit.
run_one "render-reactpin-11480" env ENGINES=chromium,webkit node docs/browser-checks/render-reactpin-11480.js

# --- #4997: the same preview from the three Files lists ----------------------
# Boots its OWN sandboxed board (temp data roots; the reveal/open runner and the PDF renderer stubbed in-process, so
# nothing opens on the machine) because what it proves is the board's Files routes, which a stub cannot. Chromium
# and WebKit inside the check itself.
run_one "render-files-preview-4997" node docs/browser-checks/render-files-preview-4997.js

# --- #10049: nothing the board page loads reaches another port on this computer over plain http ---
# Boots its OWN sandboxed board and a second listener on another port; Chromium and WebKit inside the check itself.
run_one "render-pageports-10049" node docs/browser-checks/render-pageports-10049.js

# --- #9470: the preview's click-to-zoom (no board: the page with its API stubbed) ---
run_one "render-preview-zoom-9470" env ENGINES=chromium,webkit node docs/browser-checks/render-preview-zoom-9470.js
# --- #9855: the viewer's X and page arrows are drawn icons centred in their circles (no board: the page with its API stubbed) ---
run_one "render-viewer-buttons-9855" env ENGINES=chromium,webkit node docs/browser-checks/render-viewer-buttons-9855.js

# --- #9499: the agent page's icon rail at narrow widths (no board: the page with its API stubbed) ---
run_one "render-agent-rail-9499" env ENGINES=chromium,webkit node docs/browser-checks/render-agent-rail-9499.js

# --- #718: the phone screenshot harness -----------------------------------
# It boots its OWN throwaway board (temp HOME and data roots, fake tmux), so no
# board above is needed. The slice is the frame, the accounts page and the
# allow card at the smallest phone and at the desktop size, both engines; nav-menu and agents-list fail if their control
# is gone, and --strict makes horizontal overflow on these screens red. The
# desktop size (claude-setup#100, /design-shots) rides the same arm: its shots
# must be taken, and nav-menu, a phone-only screen, must be skipped there
# rather than error. allow-card fails unless its Allow button is what sits at its own centre
# (kosmos#4524) and its code boxes sit inside their card (kosmos#4568). cons-agents (kosmos#4594) is the desktop-only mirror of nav-menu:
# shot at desktop through its /api/style read stub, skipped at se. The full sweep (16 shots per screen) is a by-hand tool.
run_one "mobile-shots" node docs/browser-checks/mobile-shots.js --out "$RUN_DIR/mobile-shots" \
  --screens home,nav-menu,agents-list,settings-accounts,allow-card,cons-agents --sizes se,desktop --themes light --strict
# The leak guard's two arms, each of which MUST stop the run with exit 3 AND
# with its own arm's message: a signed-in account planted in the sandboxed home
# must be stopped by the accounts preflight ("the throwaway board lists"), and
# an address planted in an agent's role by the page scan ("this screen shows
# real data"). Exit 3 alone is not enough: the preflight firing first would
# pass the page arm without the page scan ever running.
# kosmos#5135: when an arm passes, the one FAIL line its guard was planted to
# produce prints as "CONTROL (expected): ", so a person scanning the cut log for
# reds is not sent after it. Any other FAIL line, and all output of an arm that
# does not pass, prints untouched. The cover arms below do the same for their
# single summary line. tools.control-arms-expected-5135.test.js runs these bodies.
for _arm in account:'the throwaway board lists' page:'this screen shows real data'; do
  run_one "mobile-shots-leak-${_arm%%:*}" bash -c 'out=$(MSHOTS_LEAK_CONTROL="$1" node docs/browser-checks/mobile-shots.js --out "$3" \
      --screens home --sizes se --themes light --engines chromium 2>&1); rc=$?
    case "$rc:$out" in
      3:*"$2"*) while IFS= read -r l; do case "$l" in
          "FAIL  mobile-shots: LEAK GUARD: "*"$2"*) printf "CONTROL (expected): %s\n" "${l#FAIL  }" ;;
          *) printf "%s\n" "$l" ;;
        esac; done <<<"$out"
        echo "leak control $1: stopped with exit 3 by its own guard, as it must"; exit 0 ;;
    esac
    printf "%s\n" "$out"
    echo "FAIL  leak control $1: exit $rc, expected 3 with \"$2\": its guard did not fire"; exit 1' \
    _ "${_arm%%:*}" "${_arm#*:}" "$RUN_DIR/mobile-shots-leak-${_arm%%:*}"
done
# kosmos#4524, #4568: the controls for two checks, control:screen:message (split on the first two colons
# only, so a message may contain colons). Each run MUST fail its shot
# with exit 2 AND its own message; a clean exit means that check did not fire.
# (kosmos#4820 removed the third, cmnotice: the Community notice and its COVERED check are gone.)
#   overlay:  a layer is planted over allow-card's Allow button (the allow-card hit-test).
#   spill:    allow-card's request carries a code with no break point, wider than its card (the code fit check,
#             #4568; #4893: the old seven-box code fits the one-line code of #4637). At se only: the smallest phone.
# The run labels keep the mobile-shots-cover- prefix for both: browser-checks-pr-select-4119.test.js
# pins that built label.
for _arm in overlay:allow-card:'the Allow button is not seen: covered by div#cover-control' spill:allow-card:'the code does not fit its card'; do
  _rest="${_arm#*:}"
  run_one "mobile-shots-cover-${_arm%%:*}" bash -c 'out=$(MSHOTS_COVER_CONTROL="$1" node docs/browser-checks/mobile-shots.js --out "$4" \
      --screens "$2" --sizes se --themes light --engines chromium 2>&1); rc=$?
    case "$rc:$out" in
      2:*"$3"*) while IFS= read -r l; do case "$l" in
          "FAIL  mobile-shots: "[0-9]*" shot(s) could not be taken; see the ERROR lines above") printf "CONTROL (expected): %s\n" "${l#FAIL  }" ;;
          *) printf "%s\n" "$l" ;;
        esac; done <<<"$out"
        echo "control $1: its shot failed with exit 2, as it must"; exit 0 ;;
    esac
    printf "%s\n" "$out"
    echo "FAIL  control $1: exit $rc, expected 2 with \"$3\": its check did not fire"; exit 1' \
    _ "${_arm%%:*}" "${_rest%%:*}" "${_rest#*:}" "$RUN_DIR/mobile-shots-cover-${_arm%%:*}"
done

# --- 3. render-thread: the send-capable thread, on the fixture server --------
# #540: a board with a stand-in codex, so the add-an-OpenAI-account flow can
# run for real with no real key. HOME is the sandbox too, so the account it
# makes lands under $sb4/home/.codex-<label>, never beside the operator's.
sb4="$(new_sandbox)"
mkdir -p "$sb4/home"
cat > "$sb4/fake-codex" <<'FAKE'
#!/bin/bash
[ "$1" = login ] && [ "$2" = --with-api-key ] || exit 2
key=$(cat); mkdir -p "$CODEX_HOME"; printf '{"auth_mode":"apikey","OPENAI_API_KEY":"%s"}' "$key" > "$CODEX_HOME/auth.json"
FAKE
chmod +x "$sb4/fake-codex"
# #979: a stand-in Claude Code, for the same reason fake-codex exists.
# Until #979 the board's claudeBin ignored AGENT_WORKFORCE_HOME and so found
# the REAL claude on the operator's machine -- a sandbox reaching outside
# itself, which happened to make Claude read present here. The resolver now
# honours the sandbox home, so without this the check would silently start
# asserting against an absent Claude. Sealing the sandbox is the fix; making
# the resolver reach out again is not.
cat > "$sb4/fake-claude" <<'FAKE'
#!/bin/bash
# ⚠️ TWO ARMS, because TWO callers reach this stub now. `--version` is the
# runner probe. `auth status --json` is engine/subscription.js's live account
# check, which reaches this binary for the first time on this branch:
# claudeBinPath() was repointed at the resolver, which honours
# AGENT_WORKFORCE_HOME, so sandbox 4's check lands here instead of on the
# operator's real Claude. Answering with an explicit "not signed in" is the
# honest fixture for a sandbox that has no account; an empty answer would
# make the sandbox's verdict depend on how the parser treats silence.
[ "$1" = --version ] && { echo "claude 0.0.0-fake"; exit 0; }
# ⚠️ THE EXACT SHAPE, CAPTURED, NOT A PLAUSIBLE ONE. engine/subscription.js
# gates on `typeof parsed.loggedIn === 'boolean'` -- camelCase -- so a
# snake_case key falls through to "we could not make sense of the answer",
# which is the ambiguous verdict this fixture exists to avoid. The real
# command answers {"loggedIn": false, "authMethod": "none"} and exits 1;
# both halves are copied here, per the repo's fixture-discipline rule that a
# fixture is a capture and not a guess.
# 🛑 SIGNED IN FOR THE SEEDED ACCOUNTS, NOT SIGNED IN FOR ANYTHING ELSE (#1659).
# This answered "not signed in" unconditionally, which was the honest fixture
# WHILE this sandbox had no Claude account. It now seeds two, and an
# unconditional false renders "Anthropic says this account is not signed in"
# in their badges -- lowercase "signed in", which the case-sensitive /Signed in/
# arm does NOT match. Seeding an account would then have turned a passing check
# red for a reason having nothing to do with what that arm tests.
# ⚠️ THE DEFAULT ACCOUNT ARRIVES WITH CLAUDE_CONFIG_DIR UNSET. So "unset" IS the
# default row, and it is answered signed-in on purpose rather than by omission.
# 🛑 AND THE MECHANISM IS `engine/subscription.js:338`, NOT create.js. Nothing
# reaches this stub through a launch file. `engine/accounts.js` listLiveNow calls
# `checkLive()` with NO configDir for the default row, and subscription's
# `else delete env.CLAUDE_CONFIG_DIR` is what actually leaves it unset.
# This comment used to cite create.js (`acct.isDefault ? null : acct.dir`). That
# code exists and reads as quoted, and it governs the AGENT-LAUNCH path, which
# this stub is not on. Both mechanisms independently produce "unset", so the
# fixture was correct and its stated reason was not the one operating here.
# The cost is directional and worth naming: anyone changing subscription.js:338
# breaks this stub's DEFAULT arm and every "Signed in" assertion in
# render-accounts-openai.js, and the old comment sent them to a different file.
[ "$1" = auth ] && [ "$2" = status ] && {
  case "${CLAUDE_CONFIG_DIR:-DEFAULT}" in
    # ⚠️ `authMethod` HERE IS A GUESS AND THE FALSE ARM ABOVE IS A CAPTURE. It is
    # inert (checkLive reads only `loggedIn`), but the fixture-discipline comment
    # at the top of this stub claims capture for the whole thing, so this says
    # which half it does not cover rather than letting the claim stand.
    DEFAULT|*/.claude-walk) echo '{"loggedIn": true, "authMethod": "claudeai"}'; exit 0;;
    *) echo '{"loggedIn": false, "authMethod": "none"}'; exit 1;;
  esac
}
exit 0
FAKE
chmod +x "$sb4/fake-claude"
# #3972: fake gemini and grok tools, so the board's REAL runner detection (engine/runners.js, the
# AGENT_WORKFORCE_GEMINI_BIN / _GROK_BIN overrides) reports them present on any Mac, with or without
# the real tools installed. render-accounts-openai's Gemini/Grok API-key step shows only where the tool
# is present; this replaces the /api/runners answer it used to pin in the browser. Nothing runs them:
# the check stubs the key-save route, so presence (an executable file) is all they need.
# Control arm: KOSMOS_BC_KEYED_STUBS_ABSENT=1 points both at a path that does not exist, so the tools
# read as missing on every machine and the key step must fail.
for _t in gemini grok; do printf '#!/bin/sh\nexit 0\n' > "$sb4/fake-$_t"; chmod +x "$sb4/fake-$_t"; done
if [ "${KOSMOS_BC_KEYED_STUBS_ABSENT:-}" = 1 ]; then
  KEYED_GEMINI="$sb4/no-such-gemini"; KEYED_GROK="$sb4/no-such-grok"
  log "NOTE  KOSMOS_BC_KEYED_STUBS_ABSENT=1: gemini and grok read as missing, so render-accounts-openai's key step is expected to fail"
else
  KEYED_GEMINI="$sb4/fake-gemini"; KEYED_GROK="$sb4/fake-grok"
fi
write_fleet "$sb4"
# #1659: a NON-DEFAULT Claude account, so the Claude Disconnect arm in
# render-accounts-openai is EXERCISED rather than skipped. Before this the
# sandbox held only OpenAI accounts, `otherDoors` was empty, and that arm
# printed a NOTE and asserted nothing -- which is how its assertion sat stale
# and green across two changes that contradicted it. A non-default label on
# purpose: the default row's button is deliberately disabled (the engine
# refuses to move ~/.claude), so seeding only the default would leave the live
# control untested for a second time.
# The DEFAULT account too, so the row every user sees is rendered and its
# deliberately-disabled Disconnect is exercised. list() emits the default from
# home/.claude.json, which is where configFile() puts it.
printf '{"oauthAccount":{"emailAddress":"main@example.com"}}' > "$sb4/home/.claude.json"
# The directory too, not only the config beside it: list() renders the row from
# ~/.claude.json alone, but a real machine always has ~/.claude/projects, and a
# fixture that is the MINIMUM which renders leaves memoryReadable false, a state
# no real install reaches. A fixture is a capture, not the least that passes.
mkdir -p "$sb4/home/.claude/projects"
mkdir -p "$sb4/home/.claude-walk"
printf '{"oauthAccount":{"emailAddress":"walk@example.com"}}' > "$sb4/home/.claude-walk/.claude.json"
# ...and its projects symlinked into the primary tree, which is what prepare()
# does for every account Kosmos makes. Without it sharesMemory() is false and the
# row renders "An agent moved here would start with no history. Fix this" -- a
# state no Kosmos-created account reaches. The capture-not-minimum standard two
# lines above was applied to the default row and not to this one.
ln -s "$sb4/home/.claude/projects" "$sb4/home/.claude-walk/projects"
# A stand-in for api.openai.com/v1/models (#962): the badge now checks a key
# live, and a page gate must not send a fake key to OpenAI, nor depend on
# OpenAI answering. The stub accepts exactly the walk's key and refuses any
# other with OpenAI's own invalid_api_key shape, so both badge states are
# reachable from the check without a network.
P_OAI="$(free_port)"
AGENT_WORKFORCE_OPENAI_WALK_KEY="sk-proj-walkwalkwalkwalkwalkWALK" PORT="$P_OAI" node -e '
  const ok = "Bearer " + process.env.AGENT_WORKFORCE_OPENAI_WALK_KEY;
  require("node:http").createServer((q, r) => {
    const good = q.url === "/v1/models" && q.headers.authorization === ok;
    r.writeHead(good ? 200 : 401, { "content-type": "application/json" });
    r.end(JSON.stringify(good ? { data: [{ id: "gpt-4o" }] } : { error: { code: "invalid_api_key", message: "Incorrect API key provided" } }));
  }).listen(Number(process.env.PORT), "127.0.0.1");
' > "$sb4/openai-stub.log" 2>&1 &
SERVER_PIDS+=("$!")
AGENT_WORKFORCE_SKILLS_DIR="$(board_skills "$sb4")" \
AGENT_WORKFORCE_HOME="$sb4/home" AGENT_WORKFORCE_CODEX_BIN="$sb4/fake-codex" \
  AGENT_WORKFORCE_CLAUDE_BIN="$sb4/fake-claude" \
  AGENT_WORKFORCE_GEMINI_BIN="$KEYED_GEMINI" AGENT_WORKFORCE_GROK_BIN="$KEYED_GROK" \
  AGENT_WORKFORCE_OPENAI_MODELS_URL="http://127.0.0.1:$P_OAI/v1/models" \
  AGENT_WORKFORCE_DATA="$sb4/data" AGENT_WORKFORCE_WORKERS="$sb4/workers" \
  AGENT_WORKFORCE_LAUNCH="$sb4/launch" AGENT_WORKFORCE_PROJECTS="$sb4/projects" \
  AGENT_WORKFORCE_TMUX_BIN="$FAKE_TMUX" AGENT_WORKFORCE_FAKE_PANES="$sb4/panes.txt" \
  AGENT_WORKFORCE_RELEASE_BASE="http://127.0.0.1:9/dist" AGENT_WORKFORCE_DRY_RUN=1 \
  AGENT_WORKFORCE_CLAUDE_CONFIG="$sb4/config/.claude.json" \
  PORT="$P4" node ./server.js > "$sb4/server.log" 2>&1 &
SERVER_PIDS+=("$!")
if wait_up "$P4" "$sb4/server.log"; then
  run_one "render-accounts-openai" env AGENT_WORKFORCE_DATA="$sb4/data" node docs/browser-checks/render-accounts-openai.js "http://127.0.0.1:$P4"
else
  FAILED+=("render-accounts-openai (server did not boot)")
fi
# #529/#620: the doors, on two boards: gh absent (the no-install road, against a stub GitHub), and a stand-in gh that
# signs in when a marker file appears. No real gh and no real GitHub.
sb5="$(new_sandbox)"; sb6="$(new_sandbox)"
cat > "$sb6/fake-gh" <<'FAKE'
#!/bin/bash
M="${FAKE_GH_MARK:-/tmp/fake-gh-mark}"
if [ "$1" = auth ] && [ "$2" = status ]; then [ -f "$M" ] && { echo "github.com"; echo "  ✓ Logged in to github.com account walker (keyring)"; exit 0; } || { echo "not logged in" >&2; exit 1; }; fi
if [ "$1" = auth ] && [ "$2" = login ]; then echo "! First copy your one-time code: WALK-1234" >&2; echo "Open this URL to continue in your web browser: https://github.com/login/device" >&2; for i in $(seq 1 60); do [ -f "$M" ] && exit 0; sleep 0.5; done; exit 1; fi
exit 2
FAKE
chmod +x "$sb6/fake-gh"; rm -f "$sb6/mark"
cat > "$sb6/fake-vercel" <<'FAKE'
#!/bin/bash
M="${FAKE_VERCEL_MARK:-/tmp/fake-vercel-mark}"
if [ "$1" = whoami ]; then [ -f "$M" ] && { echo "vwalker"; exit 0; } || { echo "Error: not signed in" >&2; exit 1; }; fi
if [ "$1" = login ]; then echo "  Visit https://vercel.com/oauth/device?user_code=VRCL-5678" >&2; echo "Waiting for authentication..." >&2; for i in $(seq 1 60); do [ -f "$M" ] && exit 0; sleep 0.5; done; exit 1; fi
exit 2
FAKE
chmod +x "$sb6/fake-vercel"; rm -f "$sb6/vmark"
write_fleet "$sb5"; write_fleet "$sb6"
AGENT_WORKFORCE_HOME="$(board_home "$sb5")" AGENT_WORKFORCE_SKILLS_DIR="$(board_skills "$sb5")" \
AGENT_WORKFORCE_GH_BIN=/nonexistent/gh AGENT_WORKFORCE_VERCEL_BIN=/nonexistent/vercel AGENT_WORKFORCE_GITHUB_DEVICE_URL="http://127.0.0.1:$P9/device" AGENT_WORKFORCE_GITHUB_TOKEN_URL="http://127.0.0.1:$P9/token" AGENT_WORKFORCE_GITHUB_VERIFY_URL="http://127.0.0.1:$P9/user" AGENT_WORKFORCE_DATA="$sb5/data" AGENT_WORKFORCE_WORKERS="$sb5/workers" AGENT_WORKFORCE_LAUNCH="$sb5/launch" AGENT_WORKFORCE_PROJECTS="$sb5/projects" AGENT_WORKFORCE_TMUX_BIN="$FAKE_TMUX" AGENT_WORKFORCE_FAKE_PANES="$sb5/panes.txt" AGENT_WORKFORCE_RELEASE_BASE="http://127.0.0.1:9/dist" AGENT_WORKFORCE_DRY_RUN=1 AGENT_WORKFORCE_CLAUDE_CONFIG="$sb5/config/.claude.json" PORT="$P5" node ./server.js > "$sb5/server.log" 2>&1 &
SERVER_PIDS+=("$!")
AGENT_WORKFORCE_HOME="$(board_home "$sb6")" AGENT_WORKFORCE_SKILLS_DIR="$(board_skills "$sb6")" \
FAKE_GH_MARK="$sb6/mark" AGENT_WORKFORCE_GH_BIN="$sb6/fake-gh" FAKE_VERCEL_MARK="$sb6/vmark" AGENT_WORKFORCE_VERCEL_BIN="$sb6/fake-vercel" AGENT_WORKFORCE_CLOUDFLARE_VERIFY_URL="http://127.0.0.1:$P7/verify" AGENT_WORKFORCE_DATA="$sb6/data" AGENT_WORKFORCE_WORKERS="$sb6/workers" AGENT_WORKFORCE_LAUNCH="$sb6/launch" AGENT_WORKFORCE_PROJECTS="$sb6/projects" AGENT_WORKFORCE_TMUX_BIN="$FAKE_TMUX" AGENT_WORKFORCE_FAKE_PANES="$sb6/panes.txt" AGENT_WORKFORCE_RELEASE_BASE="http://127.0.0.1:9/dist" AGENT_WORKFORCE_DRY_RUN=1 AGENT_WORKFORCE_CLAUDE_CONFIG="$sb6/config/.claude.json" PORT="$P6" node ./server.js > "$sb6/server.log" 2>&1 &
SERVER_PIDS+=("$!")
if wait_up "$P5" "$sb5/server.log" && wait_up "$P6" "$sb6/server.log"; then
  curl -s -X POST "http://127.0.0.1:$P5/api/first-run/complete" >/dev/null; curl -s -X POST "http://127.0.0.1:$P6/api/first-run/complete" >/dev/null
  run_one "render-github-door" env AGENT_WORKFORCE_DATA="$sb6/data" node docs/browser-checks/render-github-door.js "http://127.0.0.1:$P5" "http://127.0.0.1:$P6" "$sb6/mark" "$sb6/vmark" "$P7" "$P9"
else
  FAILED+=("render-github-door (a server did not boot)")
fi
# #812: render-create-made presses the real Create button, so it refuses to
# run without both a dry-run server (nothing is actually started or written)
# and an explicit --yes-dry-run flag of its own -- neither is optional. It runs
# on its own board below.
#
# B8 also runs under dry-run: it is booted by the `boot_board "$sb7" "$P8"`
# call further down, and boot_board sets AGENT_WORKFORCE_DRY_RUN=1, as does
# every `node ./server.js` boot site in this script EXCEPT the two #1573 boards
# at the end, which omit it deliberately so a real subprocess probe is
# observable. `tools.browser-checks-wired.test.js` asserts exactly that split,
# so this sentence cannot rot silently the way its predecessor did. An earlier version of this
# comment stated the opposite and misled the review of #1573; corrected under
# #1575. The only reason ever recorded for the split was that false one, so no
# TRUE reason is recorded here or in this file's git history, which is as far as
# #1575 looked.
#
# render-create-made was restated against 4bf7d95's real
# ending by Ice Cream Kitty (#826) before #812's PR wired it in; proven
# standalone (18/18) before the run_one line below was written, with exactly the env vars
# below -- no tmux/fake-panes vars, because dry run never reaches tmux and
# the standalone proof ran clean without them. P10 comes from pick_ports's
# own dedup, not a standalone free_port() call: at this point in the script
# P3 and P8 are already-picked but not-yet-bound "live reservations" with no
# socket behind them, so a lone free_port() here could collide with either
# and strand an unrelated check's boot later in the run (#633's own class).
sb8="$(new_sandbox)"
# #3675: render-create-made makes an agent, so this board needs a Claude account and a
# Claude Code binary. Before #3675 it silently used the host Mac's real ones (measured:
# with an empty sandbox home it fails). Its own home carries a FIXTURE default account
# (the address is .invalid on purpose: nothing real can answer to it), and a stand-in
# Claude Code that answers --version and exits non-zero otherwise, as sb4's fake-claude
# does, so the create liveness probe fails open instead of running the host's real
# Claude Code against a real account.
mkdir -p "$sb8/home/.claude"
printf '%s\n' '{"oauthAccount":{"emailAddress":"fixture@example.invalid","organizationName":"Kosmos browser checks"}}' \
  > "$sb8/home/.claude.json"
printf '#!/bin/sh\n[ "$1" = --version ] && { echo "2.1.282 (Claude Code)"; exit 0; }\nexit 1\n' > "$sb8/fake-claude"
chmod +x "$sb8/fake-claude"
AGENT_WORKFORCE_SKILLS_DIR="$(board_skills "$sb8")" \
AGENT_WORKFORCE_HOME="$sb8/home" AGENT_WORKFORCE_CLAUDE_BIN="$sb8/fake-claude" \
  AGENT_WORKFORCE_DATA="$sb8/data" AGENT_WORKFORCE_WORKERS="$sb8/workers" \
  AGENT_WORKFORCE_LAUNCH="$sb8/launch" AGENT_WORKFORCE_PROJECTS="$sb8/projects" \
  AGENT_WORKFORCE_RELEASE_BASE="http://127.0.0.1:9/dist" AGENT_WORKFORCE_DRY_RUN=1 \
  AGENT_WORKFORCE_TMUX_BIN="$FAKE_TMUX" \
  AGENT_WORKFORCE_CLAUDE_CONFIG="$sb8/config/.claude.json" \
  PORT="$P10" node ./server.js > "$sb8/server.log" 2>&1 &
SERVER_PIDS+=("$!")
if wait_up "$P10" "$sb8/server.log"; then
  curl -s -X POST "http://127.0.0.1:$P10/api/first-run/complete" >/dev/null
  run_one "render-create-made" node docs/browser-checks/render-create-made.js "http://127.0.0.1:$P10" --yes-dry-run
else
  FAILED+=("render-create-made (a server did not boot)")
fi
# #616: every check that was green on a clean main in #545's count, and was
# not wired, now runs here. Two groups. The first shares one board with
# first run completed through the product's own route (on a fresh board the
# first-run pane sits on top of Settings and a check clicks a paragraph).
# render-offline-note goes LAST on that board on purpose: it kills the server
# it loads from, and anything scheduled after it on the same board reads as
# a dead check. The second group boots its own fixture server in-process
# and runs bare. A check nobody asks a question of is a script; these are
# now asked one every release.
sb7="$(new_sandbox)"
if boot_board "$sb7" "$P8"; then
  curl -s -X POST "http://127.0.0.1:$P8/api/first-run/complete" >/dev/null
  B8="http://127.0.0.1:$P8"
  B8_PID="${SERVER_PIDS[${#SERVER_PIDS[@]}-1]}"   # the board just booted, for render-offline-note to take away by pid (#708)
  run_one "contrast"            env KOSMOS_URL="$B8" node docs/browser-checks/contrast.js
  run_one "named-controls"      env KOSMOS_URL="$B8" node docs/browser-checks/named-controls.js
  # #718: PWA installability (the home-screen-icon third). Read-only -- HTTP GETs
  # the manifest + icons and reads the head wiring, POSTs nothing -- so it runs on
  # this shared board like contrast/named-controls above.
  run_one "render-pwa-installable-718" env KOSMOS_URL="$B8" node docs/browser-checks/render-pwa-installable-718.js
  run_one "render-create-form"  node docs/browser-checks/render-create-form.js "$B8"
  # #2164: the add-a-provider OpenAI key step is formatted like the Claude
  # callout, not flat grey. Read-only (forces the modal visible to read computed
  # colours, never POSTs), so it runs on this shared board like contrast above.
  run_one "render-openai-key-callout-2164" node docs/browser-checks/render-openai-key-callout-2164.js "$B8"
  # #4450: the light-gold "Ask your agent" note at the top of Global Skills. Read-only (navigates
  # within Settings, reads computed styles, never POSTs), so it runs on this shared board.
  run_one "render-gskills-ask-4450" node docs/browser-checks/render-gskills-ask-4450.js "$B8"
  # #2019: a timed-out (overrun) restart stops the animated K and tells the truth
  # without dropping to "gone". Read-only (drives card() with fixture agents shaped
  # to the engine contract, reads computed styles), so it runs on this board.
  run_one "render-restart-timedout-2019" node docs/browser-checks/render-restart-timedout-2019.js "$B8"
  # kosmos#8667: the no-model line's AI Settings link opens that agent's AI Settings from the grid, a card with a
  # question and the list view; My Agents draws no model line. Read-only (draws fixture agents with card() and lrow(),
  # stubs openDetail/pjAnswerFrom to record, never POSTs), so it runs on this board.
  run_one "render-nomodel-8667" node docs/browser-checks/render-nomodel-8667.js "$B8"
  # #5154 slice C: an agent stuck past the threshold on a terminal error (expired login / rate limit that has
  # not lifted) names what is wrong + what to do and counts as an Issue; a brief one does not. Read-only (drives
  # card() + agentNeedsAttention() with fixture agents carrying stuckError, reads the DOM), so it runs on this board.
  run_one "render-stuck-terminal-5154" node docs/browser-checks/render-stuck-terminal-5154.js "$B8"
  # #5154 slice B: a Kosmos helper (quota resume / idle nudge / first-reply nudge) that gave up on an agent
  # names what it tried on the card and counts as an Issue; an agent with no raised give-up does not. Read-only
  # (drives card() + agentNeedsAttention() with fixture agents carrying ownBound, reads the DOM), runs on this board.
  run_one "render-own-bounds-5154" node docs/browser-checks/render-own-bounds-5154.js "$B8"
  # #1652: the import-my-existing-agent walk. A create-flow check like
  # render-create-form (fills the form, never presses Create, so it persists
  # nothing on this shared board). It POSTs /api/first-run/complete itself, so
  # like render-accounts-openai it calls requireSandbox() and is handed THIS
  # harness's sandbox root -- $sb7 is the board it targets. First run is already
  # complete on B8 (the curl above); the check's own POST is idempotent
  # (firstrun.complete() re-marks and returns done:true).
  run_one "import-agent-flow"   env AGENT_WORKFORCE_DATA="$sb7/data" node docs/browser-checks/import-agent-flow.js "$B8"
  run_one "render-found-undo"   node docs/browser-checks/render-found-undo.js "$B8"
  # #3048: render-scan-board.js was removed with the home disk-scan panel it tested.
  # #1280: the org-chart import (fifth create option). Same first-run board as the
  # create-flow checks above; it navigates to /?tab=create and mocks its own
  # /api/team route, so it creates nothing real on this shared board.
  # kosmos#11116: both org-chart checks save the marketplace off in B8's own data root (put back on exit), so they
  # are handed it, as import-agent-flow is.
  run_one "render-orgchart-import-1280" env AGENT_WORKFORCE_DATA="$sb7/data" node docs/browser-checks/render-orgchart-import-1280.js "$B8"
  # #4559: the org chart FILE (CSV and XLSX read for real; the picture read and the team create answered at the
  # browser, so nothing reaches a provider and nothing is created).
  run_one "render-orgchart-file-4559" env AGENT_WORKFORCE_DATA="$sb7/data" SHOT_DIR="$RUN_DIR/shots-orgchart-file" node docs/browser-checks/render-orgchart-file-4559.js "$B8"
  # #1531: the adopt prompt. Same first-run board as render-found-undo; it mocks its
  # own /api/found-agents (adoptable folder), /api/connect-agent and decline routes,
  # so it registers and declines without touching the machine. Proven green + reds on
  # the right arm under a forced-refusal perturbation before wiring (the #812 rule).
  run_one "render-adopt-1531"   node docs/browser-checks/render-adopt-1531.js "$B8"
  run_one "render-made-endings" node docs/browser-checks/render-made-endings.js "$B8"
  run_one "render-rename-say"   node docs/browser-checks/render-rename-say.js "$B8"
  run_one "render-role-limit"   node docs/browser-checks/render-role-limit.js "$B8"
  # #4632: opening the picker downloads the catalogue; its roles reach the picker.
  run_one "render-catalogue-fetch-4632" node docs/browser-checks/render-catalogue-fetch-4632.js "$B8"
  run_one "render-role-order"   node docs/browser-checks/render-role-order.js "$B8"
  # #718: the PWA service worker registers, controls the page, and a real push
  # delivered through its own handler (via CDP) shows a notification. Chromium-only
  # by design (Web Push + the deliverPushMessage CDP verb are Chromium's); the
  # check's header says why. Runs on the first-run-complete $B8 board.
  run_one "render-push-718"     node docs/browser-checks/render-push-718.js "$B8"
  run_one "render-reload-toast"  env KOSMOS_URL="$B8" node docs/browser-checks/render-reload-toast.js "$sb7/shots-reload"
  # #4347: a page in front of the person reloads itself after an update only when nothing could be lost (real reloads).
  run_one "render-calmreload-4347" env KOSMOS_URL="$B8" node docs/browser-checks/render-calmreload-4347.js "$sb7/shots-calmreload"
  # #4408: the stale-engine toast in plain words and its one Restart Kosmos button (both routes answered at the browser).
  run_one "render-engine-restart-4408" env KOSMOS_URL="$B8" node docs/browser-checks/render-engine-restart-4408.js "$sb7/shots-engine-restart"
  run_one "render-updates-stale" env KOSMOS_URL="$B8" node docs/browser-checks/render-updates-stale.js "$sb7/shots-updates"
  # win32-update-check: the Windows manual offer, the staging tag and the could-not-check states on
  # the same Settings card. It stubs every update answer at the network edge, so any board serves.
  run_one "render-update-win32-manual" env KOSMOS_URL="$B8" node docs/browser-checks/render-update-win32-manual.js "$sb7/shots-updates"
  # #3532: the login-expiry advisory pill. Stubs data.loginAdvisories at the network
  # edge (warn/urgent/expired + an empty control), so any board serves; headless-fine.
  run_one "render-login-expiry-3532" env KOSMOS_URL="$B8" node docs/browser-checks/render-login-expiry-3532.js "$sb7/shots-login-expiry"
  # #5359: the note that this computer restarted under a running Kosmos. Stubs GET /api/board/restart-note at the
  # network edge (today, yesterday, older, an empty control, and the dismiss), so any board serves; headless-fine.
  run_one "render-reboot-note-5359" env KOSMOS_URL="$B8" node docs/browser-checks/render-reboot-note-5359.js "$sb7/shots-reboot-note"
  # kosmos#7411: the restart line. Stubs GET /api/restart-line, its Not now and the per-agent restart at the network
  # edge (and shortens the wake wait), so any board serves and nothing is restarted; headless-fine.
  run_one "render-restart-line-7411" env KOSMOS_URL="$B8" node docs/browser-checks/render-restart-line-7411.js "$sb7/shots-restart-line"
  # #6160: the streak by the K mark. Stubs POST /api/streak at the network edge (a note, its control, day 1, none, a
  # long press, midnight), so any board serves; headless-fine.
  run_one "render-streak-6160" env KOSMOS_URL="$B8" node docs/browser-checks/render-streak-6160.js "$sb7/shots-streak"
  # #6192: a refused read's body is read, so no request stays open. Every GET under /api/ goes on to this board at a
  # path it does not have (its own 404, over the real network), so any board serves; headless-fine.
  run_one "render-refusedbody-6192" env KOSMOS_URL="$B8" node docs/browser-checks/render-refusedbody-6192.js
  run_one "render-stepupask-6616" env KOSMOS_URL="$B8" node docs/browser-checks/render-stepupask-6616.js
  # kosmos#8728: the second step asked where a remote action was refused (refusals and code routes answered at the
  # browser), so any board serves; headless-fine.
  run_one "render-stepuphere-8728" env KOSMOS_URL="$B8" node docs/browser-checks/render-stepuphere-8728.js
  run_one "render-switch-states" env KOSMOS_URL="$B8" node docs/browser-checks/render-switch-states.js
  # #2020/#2047: the two restored telemetry opt-out switches are 403-safe (a gated
  # read draws could-not-read, never a false Off). The 403 arm is simulated with
  # page.route, so a non-enforcing board is fine.
  run_one "render-optout-403-2020" env KOSMOS_URL="$B8" node docs/browser-checks/render-optout-403-2020.js
  # #4288: the Kosmos Community switch (default ON, OFF note, 403 could-not-read, the share line,
  # a click). Every /api/community-setting request is answered at the browser, except the REARM arm.
  # #3485: its REARM arm is real (writes and restores community.json), so it is given B8's data root
  # (B8 is booted from sb7 by boot_board, not from sb8).
  run_one "render-community-switch-4288" env KOSMOS_URL="$B8" AGENT_WORKFORCE_DATA="$sb7/data" node docs/browser-checks/render-community-switch-4288.js
  # #4313: your agents' posts in the community, each with Delete (empty, rows, ask, keep, delete,
  # reopen, a refused delete, 403). /api/community/mine and /delete are answered at the browser, so it writes nothing.
  run_one "render-community-delete-4313" env KOSMOS_URL="$B8" node docs/browser-checks/render-community-delete-4313.js
  # #7211: Settings shows a count and each agent's community page instead of every row; the rows sit in a fold, closed
  # by default (closed, open, unread comments, no links, empty, an older board's answer). /api/community/mine is
  # answered at the browser, so it writes nothing.
  run_one "render-community-index-7211" env KOSMOS_URL="$B8" node docs/browser-checks/render-community-index-7211.js
  # #5958: where each agent stands, below that list (rows, open, keys, times in the page's zone, kept open across a
  # repaint, markup shown as text, empty, 503, 403, rows it cannot paint, a phone). /api/community/ready is answered at
  # the browser, so it writes nothing.
  run_one "render-community-ready-5958" env KOSMOS_URL="$B8" node docs/browser-checks/render-community-ready-5958.js
  # #4375: the owner's industry picker under the Community switch (the board's list, set, could-not-read with None
  # still pickable, change, clear, a refused save). /api/community-industry writes are answered at the browser.
  run_one "render-community-industry-4375" env KOSMOS_URL="$B8" node docs/browser-checks/render-community-industry-4375.js
  # #2047: the auto-update, engineering-mode and run-limits switches are 403-safe
  # (a gated read draws could-not-read, never a false Off). The 403 arm is simulated
  # with page.route, so a non-enforcing board is fine -- same shape as the opt-out
  # check above.
  run_one "render-settings-403-2047" env KOSMOS_URL="$B8" node docs/browser-checks/render-settings-403-2047.js
  # #5534 slice 4: Settings > AI Policies shows the company's AI policy first, read-only (no button), with a control
  # arm without one. The policy read is answered with page.route, so this board needs no company enrollment.
  run_one "render-policy-company-5534" env KOSMOS_URL="$B8" node docs/browser-checks/render-policy-company-5534.js
  # ⚠️ THE FIRST-RUN FLOW WAS NOT COVERED BY THIS RUNNER AT ALL. render-first-run
  # exists, renders every step in both schemes and carries its own planted-failure
  # control, but it hardcoded port 4399 so it could never take the runner's
  # kernel-chosen one. It is the path every new person walks; it now runs here.
  run_one "render-first-run"    env KOSMOS_URL="$B8" node docs/browser-checks/render-first-run.js "$sb7/shots-firstrun"
  # install-flow-9screen: the S2/S3 permission gates, driven for real (subsumes the
  # retired render-a11y-gate-2125 tmux gate + render-sleep-button sleep gate). Mocks
  # only the status endpoints, so a non-native board is fine.
  run_one "render-gated-next"   env KOSMOS_URL="$B8" node docs/browser-checks/render-gated-next.js
  # #2620: the S3 mock permission switch mirrors the real gate (gray+hint when not
  # granted, blue when granted) and carries a real focusable overlay button that opens
  # the macOS pane. Same first-run board + mocked status endpoints as render-gated-next.
  run_one "render-permission-slider-2620" env KOSMOS_URL="$B8" node docs/browser-checks/render-permission-slider-2620.js
  # #2617: the Token Usage page is the graphical value view (four class cards, a
  # shared-axis trend chart, an output-derived money box, the table), not a plain
  # white box. /api/usage is mocked to a fixed two-day response, so the rendered
  # structure is deterministic on any board -- same page.route shape as the checks above.
  run_one "render-token-usage-2617" env KOSMOS_URL="$B8" node docs/browser-checks/render-token-usage-2617.js
  # #1553: the launch must not flash the agents view before the first-run gate
  # resolves. Proven green + fails-without-the-cover before wiring (the #812 rule).
  run_one "render-boot-no-flash" env KOSMOS_URL="$B8" node docs/browser-checks/render-boot-no-flash.js
  run_one "render-theme-toggle"  env KOSMOS_URL="$B8" node docs/browser-checks/render-theme-toggle.js "$sb7/shots-toggle"
  # #812: 15 checks were green on a clean main but never asked. render-full-width
  # first (#778 restated it, Ice Cream Kitty, #814; ready now); more join in
  # later batches as each is proven, not all at once (#812's own reasoning:
  # adding checks to a gate a concurrent merge can flip is a real cost, not
  # only a benefit -- see tools/browser-checks-freeze-758's #824 freeze, which
  # this batching relies on to make a red here mean something).
  run_one "render-full-width"   env KOSMOS_URL="$B8" node docs/browser-checks/render-full-width.js "$sb7/shots-fullwidth"
  run_one "render-offline-note"  env KOSMOS_URL="$B8" node docs/browser-checks/render-offline-note.js "$sb7/shots-offline" "$B8_PID"
else
  # kosmos#3987: the names live in docs/browser-checks/b8-board.txt, one per line, sorted (they
  # were one line here, which drifted from the run_one calls above and conflicted on every add).
  B8_CHECKS=()
  while IFS= read -r n || [ -n "$n" ]; do
    case "$n" in ''|'#'*) continue ;; esac
    B8_CHECKS+=("$n")
  done < "$REPO/docs/browser-checks/b8-board.txt"
  if [ "${#B8_CHECKS[@]}" -eq 0 ]; then
    FAILED+=("docs/browser-checks/b8-board.txt missing or named no checks (server did not boot)")
  fi
  for n in ${B8_CHECKS[@]+"${B8_CHECKS[@]}"}; do FAILED+=("$n (server did not boot)"); done
fi
# #812 batch 2 (retried after the first attempt found four checks that
# assumed compatibility with B8's fixture instead of verifying it -- those
# stay unwired until their own fixture needs are met). render-memory-controls
# is genuinely self-contained (its own mktemp sandbox, its own fleet.install,
# requires server.js in-process) and was proven standalone before being added
# here, matching this loop's existing "boots its own fixture server, runs
# bare" shape exactly.
# render-model-change joins the same way: Ice Cream Kitty's #832 seeded its
# own launch file under the sandboxed launch dir (#619) and set its own
# AGENT_WORKFORCE_DRY_RUN=1, so it is genuinely self-contained the same as
# render-memory-controls. Proven standalone (9/9, matching #832's own proof)
# before being added here.
# render-head-row joins the same way (#1043): its own mktemp roots, its own
# OS-chosen port, server.js in-process, runs bare. Proven standalone 9/9 --
# including its 700px negative control, which is the arm that makes the other
# eight mean anything: a row check that cannot report "not one row" is
# decoration, and this one was MEASURED reporting it.
# render-room-scroll joins the same way (#1037, the resize trigger): own mktemp
# roots, own OS-chosen port, server.js in-process, runs bare. Proven standalone
# 15/15, and proven RED with the fix disabled -- the arm that matters reports
# Josh's own symptom, 46px of the newest messages under the fold.
# #1440: three of the four checks that guard Josh's own 0.5.97 review items had
# NEVER RUN ONCE. They read as coverage on a directory listing and provided none.
# All three join the same way as the batch above: own mktemp roots, own OS-chosen
# port, server.js in-process, runs bare.
#
# 🛑 EACH WAS PROVEN GREEN STANDALONE **AND PROVEN RED WITH ITS OWN FIX DISABLED**,
# because the debt list's own warning is the real risk rather than caution: a check
# that has never run is as likely to be wrong as the code it guards.
#
#   render-agent-lines  (#1303 A item 3)  9/9 green; RED at line-height 1.6 on
#     .ltitle/.lstate, reporting Josh's symptom as uneven leading, 3.5px vs 5.3px.
#     ⚠️ Worth knowing before anyone edits it: with the fix disabled its FIRST arm
#     still PASSES, at exactly its own <= 3.5 threshold. The evenness arm is what
#     caught the regression. One assertion there is a rounding from being unable to
#     see what it guards, and only running the red arm reveals that.
#   render-long-title   (#1303 F)         8/8 green; RED SEPARATELY ON BOTH of the
#     two rules its fix comment says are needed, with DISJOINT failure sets:
#     dropping `flex-shrink: 0` gives 137px -> 119px, dropping the .dname
#     nowrap/ellipsis takes the header 20px -> 40px. Both numbers are the ones that
#     fix's own comment recorded when it was written.
#   render-project-rows (#3105)          all green; the consolidated rail row is
#     TITLE ONLY. RED on origin/main, where the status pill / agent count /
#     sub-project count still render VISIBLE in the rail instead of being hidden
#     (the fixture gives Henderson agents + a sub-project so all three are exercised).
#
# 📌 render-found-count, the fourth on #1440, is NOT here and stays in NOT_WIRED.
# Its own header says an in-process srv.start(0) cannot reach ?fr-step=6; it needs
# a boot_board sandbox block, which is a different piece of work.
# render-detail-header-1841 joins the same way (#1841, the detail-header redesign):
# own mktemp roots, own OS-chosen port via srv.start(0), server.js in-process,
# fleet.install, runs bare. Proven standalone 25/25 green, and proven RED against
# the pre-#1841 page (the doctrine prompt in the header not the tab, no bold role,
# no #d-instr-reports element), which is the arm that makes the 25 mean anything.
# render-start-agent-3410 joins the same way (#3410, the "Start this agent" affordance
# in the detail identity column): own mktemp roots, OS-chosen port via srv.start(0),
# server.js in-process, fleet.install (a stopped agent + an idle one), runs bare.
# Proven standalone green across all arms: visibility on/off, refused-with-detail,
# refused-no-reason, #3418-never-ready, reopen-epoch guard, in-flight guard,
# real-route FOUND.NONE refusal, and the success path (hello placed + button hide).
# The visibility arms RED on a page without the
# affordance (stopped shows nothing, or the running agent shows it), and the click
# arm RED if Start does not POST /restart or claims success on a refused outcome.
# render-agentpage-fullwidth-2012 joins the same way (#2012, the full-width agent
# page): own mktemp roots, OS-chosen port via srv.start(0), server.js in-process,
# fleet.install, runs bare. Proven standalone 5/5 green, and proven RED against the
# pre-#2012 page (content column 544px not full-width, header max-width calc(...34rem)
# not none, #d-window 560px not viewport-relative, no message-body measure), which is
# the arm that makes the 5 mean anything.
# render-talk-fill-2622 joins the same way (#2622 part 2, the Talk dialog box fills to
# the bottom of the window): own mktemp roots, OS-chosen port via srv.start(0),
# server.js in-process, fleet.install, runs bare. It measures the Talk box bottom
# against the viewport bottom at THREE window sizes -- 1100 and 700 tall (two-column),
# and 500x900 narrow (single-column, below the 56rem breakpoint) -- and the fill arms
# are written to RED on the pre-change page (where #d-talk-box was content-height and
# sat hundreds of px above the window bottom -- the "big empty gap"). It also asserts
# the thread scrolls INTERNALLY on a long conversation AND grows past the old 15rem cap
# (A5a/A5b), the composer pins near the bottom, the wrapped nav row does not balloon at
# narrow width (A2c, guarding the grid-template-rows fix), and -- the scoping arm -- that
# a non-Talk section (Model) stays content-height, which is what makes the :has()-gated
# fill safe.
# render-firstrun-namestep-1994wiz joins the same way (#1994, Josh's live name-step
# fixes): own mktemp roots, OS-chosen port via srv.start(0), server.js in-process,
# fleet.install, runs bare. Proven standalone 12/12 green, and proven RED against the
# pre-#1994 page (10 of 12 arms red: tz select absent, name box full-width, reach copy
# present, Continue POSTs no timezone), which is the arm that makes the 12 mean anything.
# render-firstrun-enter-2186 joins the same way (#2186, Enter/Return activates
# Continue on a wizard step when the step is valid): own mktemp roots, OS-chosen
# port via srv.start(0), server.js in-process, fleet.install, runs bare. It drives
# a REAL keydown on the focused About-you name field and proves both arms off that
# one gated step -- empty fields (Continue disabled) => Enter does not advance;
# filled fields (Continue enabled) => Enter fires the PUT /api/you and advances --
# so the contrast is the discriminator. Reds against a page with no frEnterSubmit
# handler (the valid-step arm never advances), which is what makes the green mean
# anything.
# render-detail-ring-1915 joins the same way (#1915, the memory ring on the detail
# avatar): own mktemp roots, OS-chosen port via srv.start(0), server.js in-process,
# fleet.install, runs bare. It sets a known reading on the open agent's LAST entry
# and re-drives the real openDetail wire, then reads the rendered #d-ring. Proven RED
# by dropping the one openDetail wire line (all eight "a reading renders a ring" arms
# fail -- the exact #1915 regression class, detailRing intact but nothing reaching the
# page); a fixed non-reading arc reds the "arc changes with the reading" arm. That is
# what makes the green mean anything.
# render-org-rings-2576 joins the same way (#2576/#2577, the org-chart node ring):
# own mktemp roots, OS-chosen port via srv.start(0), server.js in-process, fleet.install
# (one needs_you agent + two others), runs bare. It sets known readings on each agent's
# LAST entry and re-drives the real paintOrg, then reads every #orgmap .onode: a context
# gauge on EVERY node with an arc tracking its reading, a corner badge on the needs-you
# node ONLY, and NO ::after state arc on any node. Proven RED by reverting the node
# render to the old `class="onode' + ring` + `.onode.attn::after` (the badge-only and
# no-::after arms fail); a fixed non-reading arc reds the arc-tracks-reading arm.
# render-dm-badges-2863 joins the same way (#2863, the unread-DM bubble on the LIST
# row and the ORG node -- the follow-up to the grid-card badge #2885): own mktemp
# roots, OS-chosen port via srv.start(0), server.js in-process, fleet.install (one
# needs_you agent + two others), runs bare across both themes. It seeds a.dmUnread on
# LAST, re-drives the real list (alist = LAST.map(lrow)) and paintOrg, and asserts the
# badge renders + is laid out (not clipped by the overflow:hidden list avatar), sits at
# the avatar corner on the list and TOP-LEFT on the org node (opposite the top-right
# needs-you badge so they never collide), with a no-unread negative control on each.
# render-worlds-switcher-1704 joins the same way (#1704 slice-3, the multiple-Kosmos
# switcher): own mktemp roots, OS-chosen port via srv.start(0), server.js in-process,
# fleet.install, runs bare. It drives GET /api/worlds (the switcher lists worlds, one
# marked active) and POST /api/worlds (the create modal validates, then creates a
# Kosmos that appears in the list on refetch) against its OWN throwaway registry.
# Proven RED against the pre-#1704 page: the switcher markup is absent, so arm 1's
# "#worldsw not hidden" wait times out and the run exits 1.
# render-firstrun-connect-box-2187 (#2187, the Claude connect output on step 3
# sits in a light-gold box) is HERMETIC like the file:// members of this loop
# (e.g. render-firstrun-model-continue-2134): it loads web/index.html over
# file://, boots no server, and takes no URL -- everything it drives is
# client-side (frPaintSubscription/frPaintConnect read FR + the DOM) and
# everything it asserts is computed style, so no /api is needed. It unhides the
# first-run chain, drives those painters into #fr-sub, and reads computed style:
# both the "... is connected" checkrow and the "Setting Claude up..." setup
# notification land in a gold-wash box; the empty control (an empty #fr-sub is
# display:none) is the discriminator that reds if the :empty guard is dropped. The
# checkrow's real size is asserted first, so no style arm is vacuous.
# render-observed-consumers-1959 is HERMETIC (loads web/index.html over file://, boots no server):
# it extends the #1921 observed-liveness badge into the OTHER /api/accounts-fed consumers. Four
# arms -- the shared helper matrix (acctUsableLogin/acctUnknownLive/acctOfferableTarget across every
# badge + the badge-less fallback), the paintConnLive summary via a fetch stub (counts usable logins,
# EXCLUDES rejected -- the #874 defect), the paintAccountPicker eligibility via a seeded ACCOUNTS
# global (a rejected current account is signed out and offers the working target; a working one is
# the control), and the fillCreateAccounts create picker via a seeded CREATE_ACCOUNTS global (a
# rejected account is excluded as a run target, an unchecked one stays offered+labelled). Proven RED
# on the pre-fix page by observed behavior ("3 accounts connected", no move prompt for a rejected
# account, rejected offered at create); no server, so it sits in this no-URL loop.
# render-openai-devicecode-3436 is HERMETIC (file://, fetch stubbed): #3436, the Windows OpenAI
# subscription sign-in by device code. On win32 the poll paints the link and the code (with Copy)
# in first run and Settings, falls back to codex's own words, and a Mac browser sign-in is unchanged.
# render-plus-bar-3837 boots its OWN board (#3837 F, the Kosmos+ remote bar): it reaches it through 127.0.0.1 (no bar)
# and through remote.test, which Chromium maps to loopback and the board is told to accept (AGENT_WORKFORCE_ALLOWED_HOSTS).
# render-phone-offline-718 boots its OWN board the same way (#718 state 1): through remote.test at phone width, taken
# offline by network emulation, it must say "You are offline"; the Mac's own window offline keeps the Mac's copy.
# kosmos#3929: the list lives in docs/browser-checks/gated.txt, one name per line, sorted (it was
# ONE ~4 KB line here, so every PR adding a check conflicted with every other). Read into an
# array FIRST, so no check's node process can consume the list from stdin mid-loop.
GATED_CHECKS=()
while IFS= read -r n || [ -n "$n" ]; do
  case "$n" in ''|'#'*) continue ;; esac
  GATED_CHECKS+=("$n")
done < "$REPO/docs/browser-checks/gated.txt"
[ "${#GATED_CHECKS[@]}" -gt 0 ] || { echo "browser-checks: docs/browser-checks/gated.txt named no checks; refusing to report a gate that ran nothing" >&2; exit 1; }
for n in ${GATED_CHECKS[@]+"${GATED_CHECKS[@]}"}; do
  run_one "$n" node "docs/browser-checks/$n.js"
done
# --- the rich board: four checks that could not be wired for want of a fixture
# --- (#1072). Each was verified green against this exact shape by hand first;
# --- what none of them had was a board in the RUNNER that could show them
# --- their subject. A fresh-board green and an in-sequence green are different
# --- claims, so these run here, in position, and not on my word.
sbr="$(new_sandbox)"
if boot_board_rich "$sbr" "$P11"; then
  # kosmos#8694: first run completed HERE, as the P5, P6, P8, P10 and P18 boards do, and as the checks below say they
  # expect ("same first-run-complete board"). Before this, its screen stayed up until some check closed it, so a
  # check selection changed what the rest saw: #8691 went red that way. Not inside boot_board_rich, because P12's
  # click-first-run walks first run from a clean start, and completing it leaves a welcome project and a setup-guide
  # arm file behind that its fresh() does not clear.
  # ⚠️ Completing it does more than close the screen: the board seeds its welcome project and arms the setup guide.
  # No agent is made only because boot_board_rich sets AGENT_WORKFORCE_DRY_RUN=1, which switches the guide off
  # (engine/setup-assistant.js ensureGuide), not because no model is connected. render-org-chart passes only with
  # 4 or 5 agents (write_fleet_rich), so dropping dry run, or AGENT_WORKFORCE_SETUP_GUIDE=on, on this board would turn
  # it red as if the layout had regressed.
  # A refused POST is a failure of the run, not a silent return to the order-dependent board.
  if ! curl -sf --max-time 30 -X POST "http://127.0.0.1:$P11/api/first-run/complete" >/dev/null; then
    FAILED+=("rich board: POST /api/first-run/complete failed, so its checks ran with first run open (#8694)")
  fi
  run_one "render-org-chart"   env KOSMOS_URL="http://127.0.0.1:$P11" node docs/browser-checks/render-org-chart.js
  run_one "render-not-running" env KOSMOS_URL="http://127.0.0.1:$P11" node docs/browser-checks/render-not-running.js
  run_one "render-list-row"    env KOSMOS_URL="http://127.0.0.1:$P11" node docs/browser-checks/render-list-row.js
  # ⚠️ TAKES ITS BASE AS AN ARGUMENT, not KOSMOS_URL, unlike its neighbours.
  # And it belongs on the RICH board specifically: it fails loudly when the
  # unknown-memory badge or the list row's unknown cell is absent, and those
  # need the not-running profiles this fixture carries. It only reads computed
  # style, so running it in position after three checks that have touched the
  # board is sound, and in-sequence is the claim worth having (#1072).
  run_one "render-fields"      node docs/browser-checks/render-fields.js "http://127.0.0.1:$P11"
  # #3048: render-found-board.js was removed with the home found panel it tested.
  # #2023: a protected-read 403 must render as not-signed-in, not "cannot read".
  # Same first-run-complete board; the check mocks its own /api/status+/api/projects
  # to 403 (and a 200 + a 500 control), so it needs no token and no enforcing board.
  run_one "render-board-signin-403-2023" env HEADED=0 node docs/browser-checks/render-board-signin-403-2023.js "http://127.0.0.1:$P11"
  # #718 state 3: the relay's signed-out 401 renders "Sign in again" with a button that
  # reloads (the relay answers a navigation with its sign-in page). Stubs its own routes,
  # like the 403 check above; controls: a bare 401, the board's 403, a normal board.
  run_one "render-device-signed-out-401-718" env HEADED=0 node docs/browser-checks/render-device-signed-out-401-718.js "http://127.0.0.1:$P11"
  # kosmos#8662: an agent page open when the tab is signed out says so and pauses its Model section, in both looks, with
  # the relay's wording, an outage that clears it, focus moves, and the link to the steps. Stubs its own routes.
  run_one "render-detail-signedout-8662" env HEADED=0 node docs/browser-checks/render-detail-signedout-8662.js "http://127.0.0.1:$P11"
  run_one "render-update-abort-2055" env HEADED=0 node docs/browser-checks/render-update-abort-2055.js "http://127.0.0.1:$P11"
  # kosmos#9217/#9543: a heavy job injected into the real /api/status draws nothing over any view, and one hidden-when-empty
  # line in Settings, Computer names who and since when; control: none running hides the line.
  run_one "render-heavy-9217" env HEADED=0 node docs/browser-checks/render-heavy-9217.js "http://127.0.0.1:$P11"
  # kosmos#10618: Settings, Notifications: the moved boxes, and each project's level with a Change that opens its settings.
  # Injects its own /api/projects list into the board's real answer, so the board's projects do not matter.
  run_one "render-notifysec-10618" env HEADED=0 node docs/browser-checks/render-notifysec-10618.js "http://127.0.0.1:$P11"
  seed_survival_rich "$sbr"   # #6714: last on this board, so nothing above sees these agents
  run_one "render-survival"    env KOSMOS_URL="http://127.0.0.1:$P11" node docs/browser-checks/render-survival.js "$sbr/shots-survival"
else
  FAILED+=("render-org-chart render-not-running render-list-row render-fields render-board-signin-403-2023 render-device-signed-out-401-718 render-detail-signedout-8662 render-update-abort-2055 render-heavy-9217 render-notifysec-10618 render-survival (rich board did not boot)")
fi

# --- the dense org board (#1870): its OWN board, because it needs a static
# --- orgPlace that overlaps, which the flat rich board above does not have and
# --- a denser rich board would break (render-org-chart's fill-band is keyed to
# --- node count). render-org-reduced-motion asserts no two discs overlap after
# --- the synchronous reduced-motion settle #1738 added; it reds on a revert of
# --- that settle (measured on the PR: 7 overlapping pairs, 33px).
# --- #4434: the board is now thirty FLAT agents (the check runs at 375px). A tree
# --- is laid out without overlaps and painted without a settle, so the old
# --- manager-and-eight tree no longer exercised it; a flat fleet always settles
# --- (reverted: 12 pairs, 43px). The default tree of write_fleet_org is unused.
ORG_FLAT_DENSE="$(node -e 'process.stdout.write(JSON.stringify(Array.from({ length: 30 }, (_, i) => ["f" + i, ""])))')"
sbo="$(new_sandbox)"
if boot_board_org "$sbo" "$P16" "$ORG_FLAT_DENSE"; then
  run_one "render-org-reduced-motion" env KOSMOS_URL="http://127.0.0.1:$P16" node docs/browser-checks/render-org-reduced-motion.js
else
  FAILED+=("render-org-reduced-motion (dense org board did not boot)")
fi

# --- kosmos#4434: an UNEVEN org board: fifteen agents, five of them managers with different team sizes and
# --- depths, leaves between them. render-org-sectors-4434 counts crossings among the wires as drawn,
# --- animated and reduced-motion. It is RED on main on this board even after the chart settles (measured:
# --- n4 x n5); a tidier tree that only crosses before settling was tried first and was green on main, so
# --- it could not guard anything. Its own board: the dense #1870 board has one manager.
ORG_UNEVEN_TREE='[["n0",""],["n1",""],["n2",""],["n3",""],["n4","n2"],["n5","n3"],["n6","n3"],["n7",""],["n8","n1"],["n9","n4"],["n10","n2"],["n11","n4"],["n12","n8"],["n13",""],["n14",""]]'
sbu="$(new_sandbox)"
if boot_board_org "$sbu" "$P17" "$ORG_UNEVEN_TREE"; then
  run_one "render-org-sectors-4434" env KOSMOS_URL="http://127.0.0.1:$P17" SHOT_DIR="$RUN_DIR/shots-org-sectors" node docs/browser-checks/render-org-sectors-4434.js
else
  FAILED+=("render-org-sectors-4434 (uneven org board did not boot)")
fi

# --- #4525: the "Waiting for you" list (held community posts, Release and Discard). Its own board
# --- because its REAL arm writes a held post into this sandbox's store and releases it for real, so
# --- the check is given the sandbox's data folder. The send sweep of every board in this run already
# --- points at a dead address (AGENT_WORKFORCE_COMMUNITY_URL, exported at the top), and the check
# --- also turns the community switch off before it seeds anything.
sbh="$(new_sandbox)"
if boot_board "$sbh" "$P18"; then
  curl -s -X POST "http://127.0.0.1:$P18/api/first-run/complete" >/dev/null
  run_one "render-community-held-4525" env KOSMOS_URL="http://127.0.0.1:$P18" AGENT_WORKFORCE_DATA="$sbh/data" SHOT_DIR="$RUN_DIR/shots-community-held" node docs/browser-checks/render-community-held-4525.js
else
  FAILED+=("render-community-held-4525 (its board did not boot)")
fi

# --- kosmos#4472: a CEO over three managers of fourteen reports each: every team takes two staggered rings.
# --- render-org-lanes-4472 checks the two rings are drawn, and that no wire crosses another or runs through a
# --- face, at a desktop and a phone width. Its own board: neither org board above has a team big enough.
ORG_LANES_TREE="$(node -e 'const t = [["ceo", ""]]; for (let j = 0; j < 3; j += 1) { t.push(["m" + j, "ceo"]); for (let i = 0; i < 14; i += 1) t.push(["m" + j + "r" + i, "m" + j]); } process.stdout.write(JSON.stringify(t))')"
sbl="$(new_sandbox)"
if boot_board_org "$sbl" "$P19" "$ORG_LANES_TREE"; then
  run_one "render-org-lanes-4472" env KOSMOS_URL="http://127.0.0.1:$P19" SHOT_DIR="$RUN_DIR/shots-org-lanes" node docs/browser-checks/render-org-lanes-4472.js
else
  FAILED+=("render-org-lanes-4472 (lanes org board did not boot)")
fi

# --- kosmos#6196: ONE heavy root (r0, 100 reports) plus 19 light roots. r0's leaf count gives it a huge angular
# --- slice, so the 19 light roots cram into near-equal slices and bump to outer lanes (r = 120, 178, ...), where a
# --- light root's hub line grazes an inner light root's face -- the #4499 bug. (An even 14-root board does NOT
# --- cluster: equal slices leave 52px of clearance, so it stayed green pre-#4499 and was vacuous -- measured
# --- 2026-10-15, hence this heavy-root shape.) render-org-first-ring-6196 checks every first-ring hub line clears
# --- every face by the 12px rule AS DRAWN (ORG_LINE_CLEAR x the drawn radius scale k, floored at 8.4px), at a desktop and a phone width: the in-browser guard for the
# --- #4499 fix. Its own board: no org board above has a wide-enough first ring (lanes has one root). Pre-#4499 the
# --- ungated placement grazes ~6.3px (measured via the page's own orgPlace), and a tree's settle preserves that (no
# --- flat-only clearance force), so the check reds pre-#4499 and greens once orgPlaceGated floors it to ~18px.
ORG_WIDE_TREE="$(node -e 'const t = []; for (let i = 0; i < 20; i += 1) t.push(["r" + i, ""]); for (let j = 0; j < 100; j += 1) t.push(["h" + j, "r0"]); process.stdout.write(JSON.stringify(t))')"
sbw="$(new_sandbox)"
if boot_board_org "$sbw" "$P20" "$ORG_WIDE_TREE"; then
  run_one "render-org-first-ring-6196" env KOSMOS_URL="http://127.0.0.1:$P20" SHOT_DIR="$RUN_DIR/shots-org-first-ring" node docs/browser-checks/render-org-first-ring-6196.js
else
  FAILED+=("render-org-first-ring-6196 (wide org board did not boot)")
fi

# --- render-update-toast: SELF-CONTAINED, so it sits outside the board groups.
# It picks its own free ports and spawns its own board and release host, which
# is why it needs no $Pn and no sandbox from this script. Verified standalone on
# 2026-08-27 (exit 0, "TOAST DRIVE OK"); wired here so it runs in position like
# everything else rather than only when somebody remembers it (#1072).
run_one "render-update-toast" env SHOT_DIR="$RUN_DIR/shots-toast" node docs/browser-checks/render-update-toast.js

# --- click-first-run: the whole wizard, clicked like a person -------------
# 🛑 ITS OWN BOARD, NOT THE SHARED RICH ONE. `fresh()` deletes the first-run
# flag and the you.json before EVERY section, and the walk completes onboarding
# and opens the create panel. On a board its siblings also use, that is a check
# rewriting the fixture underneath them.
# ⚠️ AND IT NEEDS A FLEET: the step-6 ending is chosen by fleetCount, so on an
# empty board it takes the neutral two-action arm and the adopt assertions fail
# for a reason that is about the fixture. boot_board_rich supplies one.
# The FLAG argument is the sandboxed first-run.json, so nothing touches the
# operator's own.
sbc="$(new_sandbox)"
if boot_board_rich "$sbc" "$P12"; then
  run_one "click-first-run" env KOSMOS_URL="http://127.0.0.1:$P12" HEADED=0 \
    node docs/browser-checks/click-first-run.js "$sbc/data/Kosmos/first-run.json"
else
  FAILED+=("click-first-run (board did not boot)")
fi

# #1440, the fourth of the four checks guarding Josh's 0.5.97 review items, and
# the one that could not join the stem loop. Its own header says why and it is
# right: an in-process `srv.start(0)` renders "Create your first agent" at
# `?fr-step=6`, so a check built that way times out on a screen that is fine.
# It takes a BOARD, so it gets one here.
#
# 🔑 IT SHARES NOTHING AND MUTATES NOTHING, which is why a plain board is enough.
# Every API it needs is stubbed with `page.route` (`/api/found-agents`,
# `/api/first-run`, `/api/connect-agent`), and its single click lands on an
# intercepted route, so the request never reaches the server. It cannot disturb a
# sibling and a sibling cannot disturb it.
#
# 🛑 PROVEN GREEN 16/16 AND PROVEN RED ON THE #1346 FIX ITSELF: scoping removed
# from `document.querySelectorAll('#firstrun .fr-foundrow')`, the trailing line
# reads "60 agents" under a screen showing 30. That is Josh's own picture, N above
# and 2N below, reproduced by the check on demand.
#
# ⭐ Its twelfth assertion is the one that makes the rest mean anything, and it is
# worth not breaking: it asserts the DOCUMENT holds more rows than the SCREEN (60
# vs 30). Without that arm a scoped count and an unscoped count agree, and the
# whole check passes on the broken page.
sbfc="$(new_sandbox)"
if boot_board "$sbfc" "$P13"; then
  run_one "render-found-count" env HEADED=0 node docs/browser-checks/render-found-count.js "http://127.0.0.1:$P13"
else
  FAILED+=("render-found-count (board did not boot)")
fi

sb3="$(new_sandbox)"
if boot_thread_server "$sb3" "$P3"; then
  run_one "render-thread" env AGENT_WORKFORCE_DATA="$sb3/data" node docs/browser-checks/render-thread.js \
    "http://127.0.0.1:$P3" "$sb3/shots" "$sb3/server.log"
else
  FAILED+=("render-thread (server did not boot)")
fi

# --- report -----------------------------------------------------------------
# ── #1573: the ONE PAIR OF BOARDS THAT DO NOT SET AGENT_WORKFORCE_DRY_RUN ────────
#
# 🛑 EVERY OTHER `node ./server.js` BOOT SITE IN THIS FILE SETS IT, AND THAT IS WHY
# THE GATE COULD NOT SEE THE ONE USER-VISIBLE THING #1556 SHIPPED. (Scoped to that
# invocation deliberately: `boot_thread_server` boots a different script and sets no
# dry-run, so the looser "every board" would be false.) A dry-run probe returns
# {ok:true, dryRun:true} WITHOUT EXECUTING, and #1556 correctly scores that as "we did
# not check", so `willInstall` is unconditionally true on a dry-run board and the
# confirm-skip path is unreachable BY CONSTRUCTION.
#
# ⭐ THE STUB'S --version ARM WAS ALREADY HERE AND COULD NOT BE REACHED. (Its `auth
# status` arm IS reached, through subscription.checkLive's own seam, which is not
# dry-run gated. Only the probe arm was dead.) sb4 boots with a `fake-claude`
# whose --version exits 0, written deliberately for this, in an env block that also sets
# AGENT_WORKFORCE_DRY_RUN=1. Two correct mechanisms cancelling: the stub answers a
# question nothing asks, the flag ensures nothing asks it.
#
# ⇒ DRY-RUN NEUTRALISES A SUBPROCESS BY FAKING SUCCESS, WHICH IS EXACTLY WHAT MAKES A
# PROBE UNOBSERVABLE. A stub neutralises it by being HARMLESS, costs the same, and
# leaves the probe visible.
#
# 🛑 THESE TWO BOARDS ARE FOR READ-ONLY CHECKS. ANYTHING THAT PRESSES A BUTTON BELONGS
# ON A DRY-RUN BOARD. Without dry-run, `engine/create.js`'s `run()` no longer
# short-circuits, so a create action here would really execute `launchctl bootstrap`
# and `launchctl enable` against the OPERATOR'S REAL LOGIN SESSION. The plist PATH is
# sandboxed by AGENT_WORKFORCE_LAUNCH; the launchd REGISTRATION is not, which is #1539.
#
# ⚠️ AND BE PRECISE ABOUT WHAT "READ-ONLY" BUYS, BECAUSE AN EARLIER VERSION OF THIS
# COMMENT OVERSTATED IT. REAL launchctl READS HAPPEN ON THESE BOARDS WITH NOTHING
# CLICKED: `/api/status` calls create.disabledJobs() and runningJobs(), which run
# `/bin/launchctl print-disabled gui/<uid>` and `/bin/launchctl list` against the
# operator's real session, and `wait_up` curls that route before any check starts.
# ⚠️ AND THAT LIST WAS TWO OF SIX. `/api/machine` runs more, and THE CHECK ITSELF
# TRIGGERS IT: page.goto on a fresh sandbox answers done:false, so firstRunBoot opens
# the flow and frPaintReturn fetches /api/machine, whose own run() has NO dry-run seam:
#     /usr/bin/pmset -g custom
#     /bin/launchctl print gui/<uid>            and once per label
#     /usr/bin/defaults read <SystemExtensions>/Info   once per .appex
# 🛑 AN EARLIER CLOSING CLAUSE HERE READ "all equally true of the six dry-run boards, so
# this is not a regression". THAT WAS FALSE FOR THE TWO ITEMS THIS PARAGRAPH LEADS WITH,
# and the closing clause is the part a reader carries away. Measured at both seams:
#     create.js:239   `if (DRY_RUN) return { ok: true, stdout: '', dryRun: true }` returns
#                     BEFORE execFile, so on the six dry-run boards print-disabled and
#                     list DO NOT EXECUTE AT ALL. They are NEW on this pair.
#     machine.js      zero AGENT_WORKFORCE_DRY_RUN references. CONTROL, and note the
#                     control must count the SAME STRING as the subject or it proves
#                     nothing: create.js has 2 AGENT_WORKFORCE_DRY_RUN and 25 bare
#                     DRY_RUN. An earlier version of this line read "create.js has 25"
#                     while labelling it AGENT_WORKFORCE_DRY_RUN - the number was right
#                     for the OTHER string, so it compared 0 of one thing against 25 of
#                     another and read as overwhelming evidence.
#                     so the /api/machine three genuinely ARE equal across every board.
# ⇒ The /api/machine three are not a regression. The two launchctl reads ARE newly
# executing here, and they are acceptable because they are READ-ONLY AND FAIL-SOFT, not
# because they were already happening. Those are different reasons and only one is true.
# 📌 `launchctl print gui/<uid>` is listed as "once per label", but a sandboxed
# AGENT_WORKFORCE_LAUNCH holds no plists, so that clause OVER-states what runs here.
# The enumeration is kept complete anyway: one that stops early is the same shape as the
# sentence #1575 removed from this file, complete-looking and incomplete.
#
# 🛑 AND THE ENUMERATION ABOVE NAMED ONE MODULE OF FOUR. Measured: every engine module
# holding an env-derived DRY_RUN seam, with its bare-DRY_RUN count.
#     create.js   25   named above
#     connect.js   7   NOT named
#     remove.js   14   NOT named   <- the one that matters
#     chat.js      9   NOT named
# ⇒ `remove.js:97` is `if (DRY_RUN) return ...` and then a bare `execFileSync`, so on
# THESE boards it is un-gated like every other seam. Its own doc block names
# `bootout gui/<uid>/com.kosmos.agent.<NAME>`, which STOPS A RUNNING AGENT on the
# operator's real session - a strictly worse verb than the `bootstrap`/`enable` the
# paragraph above names, and it was not in the list.
# ✅ LATENT, NOT LIVE, and the reason is structural rather than lucky: the wired guard
# holds this pair to ONE read-only check, so nothing here presses a button that reaches
# remove.js. That is a property somebody must keep true, which is why it is asserted in
# `tools.browser-checks-wired.test.js` rather than promised here.
# ⚠️ An enumeration that stops early is the shape #1575 removed from this file. This one
# stopped at one of four while claiming to be complete, in the same paragraph that says so.
#
# ⚠️ THE DOWNLOAD BASE IS BLACKHOLED TOO, AND THAT MATTERS MORE THAN THE STUBS.
# `connect.download()` is NOT dry-run gated at all, so the vendor fetch already happens on
# every board including the six dry-run ones. What dry-run WAS preventing here is the next
# line: `run(downloaded.path, ['install'])` really EXECUTES the freshly downloaded binary.
# Connect is the exact button these boards exist to reason about, so it is the likeliest
# thing a future author clicks. A dead port costs nothing (willInstall never touches it)
# and removes both the egress and the thing that would be executed. sb5/sb6 pin theirs.
#
# ⚠️ AND CODEX IS PINNED FOR A REASON DRY-RUN NEVER COVERED: without it `runners.js`
# resolves a REAL /opt/homebrew/bin/codex, which `openaiaccounts.js` spawnSyncs on an
# add-account click with no dry-run gate at all. sb4 pins it; these boards now do too.
#
# ⇒ SO THE GUARANTEE IS "NO MUTATION", NOT "NOTHING REAL EXECUTES". Do not read the
# first as the second: `render-connect-skip` only reads, and a future check that
# clicks would mutate the operator's launchd, which the sandbox roots will not stop.
#
# ⇒ #634's argument, pointed at these boards: a half-sandboxed board is more dangerous
# than an obviously live one, because it looks ordinary.
#
# ⚠️ TWO BOARDS, NOT ONE. A check that only asserts the confirm is SKIPPED would pass
# on a build where the confirm can never open at all. The second board's launcher exists
# and exits non-zero, which is the case a file-presence test gets wrong.
sb_ok="$(new_sandbox)"; sb_bad="$(new_sandbox)"
# ⚠️ TWO ARMS EACH, NOT ONE, AND THE SECOND IS NOT DECORATION. `/api/first-run`
# also awaits `subscription.checkLive()`, which execFiles this same binary with
# `auth status --json`. A stub that answers only `--version` falls through with
# empty stdout, and checkLive's `!parsed` branch yields UNKNOWN: the ambiguous
# verdict sb4's stub was explicitly written to avoid, in a comment saying an empty
# answer makes the sandbox's verdict depend on how the parser treats silence.
# The shape below is copied from that stub, which captured it from the real
# command, per this repo's rule that a fixture is a capture and not a guess.
cat > "$sb_ok/fake-claude" <<'STUBOK'
#!/bin/sh
# 1573-pair stub. This marker exists so a block-scoped mutation can anchor here:
# the sb4 stub earlier in this file was byte-identical without it until #1659
# gave sb4 a per-account case (it now answers signed-in for its two seeded
# accounts), so compare by PURPOSE rather than by bytes, and two blind
# reviewers independently anchored on the shared text and mutated the wrong one.
[ "$1" = --version ] && { echo "claude 0.0.0-fake"; exit 0; }
[ "$1" = auth ] && [ "$2" = status ] && { echo '{"loggedIn": false, "authMethod": "none"}'; exit 1; }
exit 0
STUBOK
# ⚠️ THIS ONE MUST FAIL `--version` AND STILL ANSWER `auth status` HONESTLY. The
# card's whole point is a launcher that EXISTS and does not RUN, so the file is
# executable and the version probe is what fails.
cat > "$sb_bad/fake-claude" <<'STUBBAD'
#!/bin/sh
# 1573-pair stub. This marker exists so a block-scoped mutation can anchor here:
# the sb4 stub earlier in this file was byte-identical without it until #1659
# gave sb4 a per-account case (it now answers signed-in for its two seeded
# accounts), so compare by PURPOSE rather than by bytes, and two blind
# reviewers independently anchored on the shared text and mutated the wrong one.
[ "$1" = auth ] && [ "$2" = status ] && { echo '{"loggedIn": false, "authMethod": "none"}'; exit 1; }
exit 1
STUBBAD
printf '#!/bin/sh\nexit 0\n' > "$sb_ok/fake-codex"
printf '#!/bin/sh\nexit 0\n' > "$sb_bad/fake-codex"
chmod +x "$sb_ok/fake-claude" "$sb_bad/fake-claude" "$sb_ok/fake-codex" "$sb_bad/fake-codex"
mkdir -p "$sb_ok/home" "$sb_bad/home"   # sb4 does this; AGENT_WORKFORCE_HOME is set below
write_fleet "$sb_ok"; write_fleet "$sb_bad"
for _pair in "$sb_ok:$P14" "$sb_bad:$P15"; do
  _sb="${_pair%%:*}"; _port="${_pair##*:}"
  # the sibling boards at :208 and :246 create this; without it the fake tmux
  # answers list-panes from a file that is not there, which is an empty board by
  # accident rather than by intent.
  : > "$_sb/panes.txt"
  AGENT_WORKFORCE_SKILLS_DIR="$(board_skills "$_sb")" \
  AGENT_WORKFORCE_DATA="$_sb/data" AGENT_WORKFORCE_WORKERS="$_sb/workers" \
    AGENT_WORKFORCE_LAUNCH="$_sb/launch" AGENT_WORKFORCE_PROJECTS="$_sb/projects" \
    AGENT_WORKFORCE_CONFIG_ROOT="$_sb/config" AGENT_WORKFORCE_HOME="$_sb/home" \
    AGENT_WORKFORCE_TMUX_BIN="$FAKE_TMUX" AGENT_WORKFORCE_FAKE_PANES="$_sb/panes.txt" \
    AGENT_WORKFORCE_RELEASE_BASE="http://127.0.0.1:9/dist" \
    AGENT_WORKFORCE_CLAUDE_CONFIG="$_sb/config/.claude.json" \
    AGENT_WORKFORCE_CLAUDE_BIN="$_sb/fake-claude" \
    AGENT_WORKFORCE_CODEX_BIN="$_sb/fake-codex" \
    AGENT_WORKFORCE_CLAUDE_DOWNLOAD_BASE="http://127.0.0.1:9/" \
    AGENT_WORKFORCE_GH_BIN="/nonexistent/gh" AGENT_WORKFORCE_VERCEL_BIN="/nonexistent/vercel" \
    AGENT_WORKFORCE_GH_CONFIG_DIR="$_sb/gh-config" \
    AGENT_WORKFORCE_OPENAI_MODELS_URL="http://127.0.0.1:9/models" \
    AGENT_WORKFORCE_GITHUB_DEVICE_URL="http://127.0.0.1:9/device" \
    AGENT_WORKFORCE_GITHUB_TOKEN_URL="http://127.0.0.1:9/token" \
    AGENT_WORKFORCE_GITHUB_VERIFY_URL="http://127.0.0.1:9/user" \
    AGENT_WORKFORCE_CLOUDFLARE_VERIFY_URL="http://127.0.0.1:9/verify" \
    AGENT_WORKFORCE_OPENAI_WALK_KEY="sk-not-a-real-key-1573" \
    PORT="$_port" node ./server.js > "$_sb/server.log" 2>&1 &
  SERVER_PIDS+=("$!")
  wait_up "$_port" "$_sb/server.log" || true
done
if curl -sf "http://127.0.0.1:$P14/api/first-run" -o /dev/null 2>/dev/null \
   && curl -sf "http://127.0.0.1:$P15/api/first-run" -o /dev/null 2>/dev/null; then
  run_one "render-connect-skip" node docs/browser-checks/render-connect-skip.js \
    "http://127.0.0.1:$P14" "http://127.0.0.1:$P15"
else
  FAILED+=("render-connect-skip (a server did not boot)")
fi

sec "browser checks summary"
# #4160: a quarantined check did not run, so it fails the run unless overridden
# (tools/lib/bc-quarantine.sh). Before the run log and the FAILED gate, so a refusal lands in
# FAILED and the log counts it. Under the override it is not a failure and the log's failed
# count does not include it; the printed override line is the record of that run.
bc_quarantine_verdict
# #1079: recorded BEFORE the exit paths below, so a FAILED run lands in the log
# too. A log that only captures successful runs cannot answer a question about
# when things go wrong.
# kosmos#4909: a seeded run whose seed did not reach every board's home is not the run it claims to be. Before the
# log line (review 3), so the durable log counts it too; the homes it missed are named.
if [ -e "$RUN_DIR/seed-failed" ]; then
  FAILED+=("kosmos-4909-seed-copy")
  REASONS+=("kosmos-4909-seed-copy:"$'\n'"           the seed could not be copied into: $(tr '\n' ' ' < "$RUN_DIR/seed-failed")")
fi
browser_run_log_append \
  "$(git -C "$REPO" rev-parse --short HEAD 2>/dev/null || echo unknown)" \
  "${#RAN[@]}" "${#RETRIED[@]}" "${#FAILED[@]}" "$RICH_BOOTED" ${RETRIED[@]+"${RETRIED[@]}"}
# #1818: the run reached its summary -- every selected check ran to completion.
# A FAILED result below is a COMPLETE run that found failures, not a cut-short
# one, so the cleanup banner must not fire for it.
RUN_COMPLETED=1
# kosmos#10327: the last check's own, and any the quarantine verdict added. The allowlist arms below add to the
# list after this and are said only in the summary; a cut sets no allowlist, so its watch misses nothing by that.
bc_say_new_failures
log "ran:     ${RAN[*]:-none}"
[ "${#RETRIED[@]}" -gt 0 ] && log "retried: ${RETRIED[*]}  (repeated retries are a flake to fix, not to accept)"

# #2445: in CI allowlist mode, verify the allowlist actually selected checks.
# An allowlisted name that never ran is a HARD failure, not a silent coverage
# gap: it means the name is misspelled or its check was gated out behind a board
# that failed to boot, so the gate would go green having asserted LESS than it
# was told to. A filter that matches nothing must never exit 0 green
# (test-filter-matching-nothing-exits-zero; a-guard-that-only-checks-too-many
# -cannot-see-zero). This runs BEFORE the FAILED gate below so a bad allowlist
# lands in FAILED and reddens the run.
if [ -n "${KOSMOS_BC_CI_ALLOWLIST:-}" ]; then
  [ "${#SKIPPED[@]}" -gt 0 ] && log "skipped: ${#SKIPPED[@]} checks not in KOSMOS_BC_CI_ALLOWLIST (they run at the cut's 3b and nightly)"
  for _want in ${KOSMOS_BC_CI_ALLOWLIST//,/ }; do
    _seen=0
    for _m in ${CI_MATCHED[@]+"${CI_MATCHED[@]}"}; do [ "$_m" = "$_want" ] && { _seen=1; break; }; done
    [ "$_seen" = 0 ] && FAILED+=("$_want (in KOSMOS_BC_CI_ALLOWLIST but never ran -- misspelled name, or its check was gated out behind a board that did not boot)")
  done
  if [ "${#CI_MATCHED[@]}" -eq 0 ]; then
    FAILED+=("KOSMOS_BC_CI_ALLOWLIST matched no checks at all -- refusing to report a green from zero checks")
  fi
fi

if [ "${#FAILED[@]}" -gt 0 ]; then
  log "FAILED:  ${FAILED[*]}"
  # #2518: the same list, one entry per "|", for machines. Entries can contain spaces
  # ("regress-a-night (server did not boot)"), so the line above cannot be re-split.
  log "FAILED-LIST:  $(IFS='|'; printf '%s' "${FAILED[*]}")"
  log "why, from each check's own output (the full log has the rest):"
  for r in ${REASONS[@]+"${REASONS[@]}"}; do log "  $r"; done
  exit 1
fi
if [ "${#QUARANTINED[@]}" -gt 0 ]; then
  log "every page check that ran passed; ${#QUARANTINED[@]} quarantined and did not run (override above)"
else
  log "all page checks passed"
fi
exit 0
