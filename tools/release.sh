#!/bin/bash
# Cut a release: bump, test, build, publish, and verify what is SERVED.
#
#   bash tools/release.sh 0.2.12
#
# ⚠️ THIS SCRIPT LIVED IN A SCRATCHPAD FOR THREE RELEASES. Every improvement it
# gained - including the step that copies `/setup`, added after the installer
# served on the site was found a whole change stale - would have died with the
# session that wrote it. A release procedure that is not in the repo is a
# procedure the next person reconstructs from memory, which is how the same step
# goes missing twice.
#
# ⚠️ IT DOES NOT VERIFY ANYTHING ITSELF. `tools/verify-served.sh` does that, and
# it derives the artifact list from the code that FETCHES each one. Two
# derivations of "what a user receives" is this codebase's worst habit, and the
# first one is what missed `/setup`.
set -euo pipefail
V="${1:-}"
[ -n "$V" ] || { echo "usage: bash tools/release.sh <version>   e.g. 0.2.12"; exit 1; }
# kosmos#10368: everything this cut starts knows it belongs to a cut (tools/lib/pool-wait.sh reads it), so the cut's
# own suite is not refused while the merge pool waits.
export KOSMOS_RELEASE_CUT_PID=$$
# #2036: which channel this cut publishes to.
#   staging -> writes the STAGING pointer (dist/latest-staging.json), leaves prod
#              (dist/latest.json) untouched; a build reaches users only via an explicit
#              fresh-user-verified promote (promote-channel.sh). This is the card's goal.
#   prod    -> writes latest.json directly (today's behavior).
#
# 🛑 DEFAULT IS PROD, DELIBERATELY, UNTIL THE FULL LOOP IS PROVEN (Splinter's invariant,
# 2026-09-04). The staging loop's consume side is the update.js/setup.sh change that lets a
# fresh machine FETCH latest-staging.json; that bootstrap cannot be protected by the very
# pipeline it introduces (chicken-and-egg), and a client-update-path bug IS the 0.6.25 class.
# So the whole mechanism ships OPT-IN (KOSMOS_CUT_CHANNEL=staging) and the default flips to
# staging only in a separate, proof-gated step AFTER the loop is demonstrated end-to-end on a
# REAL fresh machine (staging cut -> fresh no-token pull -> experience verify -> pointer promote).
CUT_CHANNEL="${KOSMOS_CUT_CHANNEL:-prod}"
# #5032: the installer is channelled like the pointer. A staging cut publishes /setup-staging and
# leaves /setup (what prod installs and prod updates run) at the prior prod installer; the promote
# copies one onto the other (tools/promote-channel.sh). Before #5032 every cut wrote /setup, so a
# staging cut's untested installer ran on every prod box against the OLD prod tarball.
case "$CUT_CHANNEL" in
  staging) POINTER_FILE="latest-staging.json"; SETUP_FILE="setup-staging" ;;
  prod)    POINTER_FILE="latest.json"; SETUP_FILE="setup" ;;
  *) echo "release: KOSMOS_CUT_CHANNEL must be 'staging' or 'prod' (got '$CUT_CHANNEL')" >&2; exit 1 ;;
esac
# The cut's first line in the record, written the moment the version is known
# and before ANY check can refuse (Shredder, 2026-08-25; hoisted above the
# node read and the site-checkout check after two controls died silently in
# front of them): "no lines at all" now means no cut was attempted, never
# "an environment refused one". This names the
# checkout HEAD at launch, BEFORE the version bump, so it is NOT the cut's sha
# and is named pre_bump_head so nobody quotes it as one (the 545dd7e mistake,
# Shredder 2026-08-25); step 3's line names the FROZEN sha (frozen_sha=), which
# is the cut. A "started" with no matching step-3 line is a cut that died early.
mkdir -p "$HOME/.claude/logs" 2>/dev/null || true
# ⚠️ DELIBERATE, NOT UNTIDY: $REPO is not defined yet this early, so the repo is
# resolved as this script's parent dir. Do not "simplify" it to $REPO; that
# blanks pre_bump_head= on every cut (it did, once, until a control caught it).
printf '%s version=%s started pre_bump_head=%s\n' "$(date -u +%FT%TZ)" "$V" "$(git -C "$(cd "$(dirname "$0")/.." && pwd)" rev-parse --short HEAD 2>/dev/null || echo unknown)" >> "$HOME/.claude/logs/cut-suite-runs.log" 2>/dev/null || true
# The tail of the record, mirror of the head (Shredder, 2026-08-25): without a
# completion line, "still running steps 4-9d" and "died at 4b, 8 or 9d" read
# identically at the end. Written once, from the EXIT trap, with the exit
# status, so a cut that dies anywhere after the started line still says so.
_CUT_DONE_WRITTEN=0
# ⭐ WHICH STEP DIED, because three cuts died on 2026-08-26 and the record could
# not tell anyone which phase any of them fell in. `completed exit=1` names the
# fact and none of the cause, so every death cost a fresh investigation that
# started by guessing the phase from elapsed time.
# `step` replaces the bare `echo` on each phase header: same line on screen,
# and the last one reached is what the completion line reports.
_STEP="before step 1"
# Per-step wall-time, so a cut SELF-REPORTS where its minutes go (the serial
# suite/render/build were tuned by guessing before this). step() runs at each phase
# header, so the moment a new step begins is also the moment the previous one ended;
# emit that duration here and let cut_record_done emit the last step's plus the total.
# 🛑 MEASUREMENT ONLY, AND FAIL-SAFE BY CONSTRUCTION. A clock that cannot be read
# leaves _STEP_START empty, and every consumer below returns before it can fault, so a
# broken `date` NEVER breaks a step, the machine claim, or the cut. The emitted lines
# are prefixed "   (step wall-time" so no existing log parser (which keys on "== ",
# CUT_EXIT, duration_ms, PASS/FAIL/✖) can match them.
_STEP_START=""
_step_now() { date +%s 2>/dev/null; }
# Every capture AND emit in the timing code is errexit-guarded, LOAD-BEARING not tidiness:
# release.sh runs under `set -euo pipefail` (line 17), so under errexit ANY component that
# exits non-zero aborts the whole script. Two failure modes are covered: (1) a clock that
# fails NON-ZERO (a missing/erroring `date`) would abort a `$(_step_now)` capture -- so each
# capture is `|| true`, succeeding with an empty value the guards then handle; (2) a broken
# STDOUT (a dropped terminal / dead pipe reader on a long cut) would make an `echo` exit
# non-zero -- so every emitting `echo`, and every bare `_step_emit_duration` call, is `|| true`
# too. Without this, a step would skip its machine-claim renewal and cut_record_done would
# abort before the #1388 completion line. This is the errexit-safe pattern
# tools/lib/cut-rerun-guard.sh already mandates.
_CUT_START=$(_step_now) || true
_step_emit_duration() {
  # Prints "<label>: <n>s" for the step that just ended. Silent unless both the start
  # stamp and a fresh stamp are readable AND both are pure integers (so the $(( ))
  # below can never fault on garbage). Self-fail-safe: every path returns 0 (the echo is
  # `|| true`'d), so a bare call cannot abort its caller even on a broken stdout.
  local _end _d
  [ -n "$_STEP_START" ] || return 0
  _end=$(_step_now) || true; [ -n "$_end" ] || return 0
  case "$_STEP_START" in *[!0-9]*|'') return 0 ;; esac
  case "$_end" in *[!0-9]*|'') return 0 ;; esac
  _d=$((10#$_end - 10#$_STEP_START)); [ "$_d" -ge 0 ] || _d=0   # 10# forces base-10 so a leading-zero stamp cannot read as octal and fault; clamp a backward clock (NTP/manual)
  echo "   (step wall-time -- ${1:-unknown}: ${_d}s)" || true
}
# #1962: each phase also RENEWS the machine claim, so a healthy cut of any length
# keeps the box reserved (no single step approaches the window) while a genuinely
# stuck step lets the claim lapse and frees the fleet. Guarded so an exit before
# cut-guard.sh is sourced (there are no `step` calls that early today, but the
# guard costs nothing) cannot fault.
# #5134: renewing only at step boundaries was not enough. Step 3+3b (the suite and the page layer) runs about 67
# minutes and the claim lasts 30, so it lapsed halfway through every cut, the next consult deleted it, and a queued
# suite started beside the cut (0.7.20, 2026-10-03 ~04:50). So each step also starts a background renewer that
# re-claims every KOSMOS_CUT_RENEW_SECS (default 600) while the step runs, the pattern queued-heavy.sh uses for its
# turn. The renewer stops: at the next step (step() replaces it), at exit (cut_record_done, before the EXIT traps
# release the claim), when this cut's process is gone (checked before every renewal), and after
# KOSMOS_CUT_RENEW_MAX renewals in one step (default 18, 3 h). So a hung step still frees the fleet: the claim
# lapses one claim length after the renewer gives up. kosmos#12042: it was 12 (2 h, then the 30 min claim, 2 h 30 min),
# sized when step 3+3b ran about 67 minutes; by 0.8.78 to 0.8.83 that step took 9,311 to 9,643 s, so the claim lapsed for
# its last 5 to 11 minutes on every cut. 18 gives 3 h 30 min of cover against 2 h 41 min measured; a hung step frees the
# claim an hour later than before (3 h 30 min, not 2 h 30 min) and the queue 2 h later (4 h 30 min: the margin below). The queue also waits out a cut with no claim now (queued-heavy.sh _qh_cut_fresh), but
# only while the cut's marker is fresh: step(), every renewal and the prepush wait touch it (_cut_marker_touch), and the
# queue honours it for one claim length plus KOSMOS_CUT_FRESH_MARGIN_MIN (60) after the last touch.
_CUT_RENEWER=""
# kosmos#12042: mark this cut as alive now. Only a marker kosmos_mark_run wrote is touched (touch never creates one).
_cut_marker_touch() {
  command -v _kosmos_marker_dir >/dev/null 2>&1 || return 0
  local _cmt_f; _cmt_f="$(_kosmos_marker_dir)/cut.${1:-$$}"
  [ -f "$_cmt_f" ] && touch "$_cmt_f" 2>/dev/null
  return 0
}
_cut_renew_stop() {
  if [ -n "$_CUT_RENEWER" ]; then
    kill "$_CUT_RENEWER" 2>/dev/null || true
    wait "$_CUT_RENEWER" 2>/dev/null || true   # reaped before any release, so a renewal in flight cannot re-create the claim after it
    _CUT_RENEWER=""
  fi
}
_cut_renew_start() {
  command -v kosmos_claim_machine >/dev/null 2>&1 || return 0
  local _crs_every="${KOSMOS_CUT_RENEW_SECS:-600}" _crs_max="${KOSMOS_CUT_RENEW_MAX:-18}" _crs_cut=$$ _crs_cap
  case "$_crs_every" in ''|*[!0-9]*) _crs_every=600 ;; esac
  case "$_crs_max" in ''|*[!0-9]*) _crs_max=18 ;; esac
  # Review 1: never let the claim run out between renewals. At most a third of the claim's length (30 min -> 600 s).
  _crs_cap="${KOSMOS_MACHINE_CLAIM_MINUTES:-30}"; case "$_crs_cap" in ''|*[!0-9]*) _crs_cap=30 ;; esac
  _crs_cap=$(( 10#$_crs_cap * 60 / 3 )); [ "$_crs_cap" -ge 1 ] || _crs_cap=1
  _crs_every=$(( 10#$_crs_every )); [ "$_crs_every" -ge 1 ] || _crs_every=1
  [ "$_crs_every" -le "$_crs_cap" ] || _crs_every=$_crs_cap
  (
    trap - EXIT
    _crs_sp=""
    trap '[ -n "$_crs_sp" ] && kill "$_crs_sp" 2>/dev/null; exit 0' TERM INT
    _crs_n=0
    while [ "$_crs_n" -lt "$_crs_max" ]; do
      # Review 1: sleep in slices of at most 30 s and look for the cut after each, so a cut killed with -9 leaves a
      # renewer for seconds, not ten minutes (it carries release.sh's command line, which the cut-live guard reads).
      _crs_waited=0
      while [ "$_crs_waited" -lt "$_crs_every" ]; do
        _crs_slice=$(( _crs_every - _crs_waited )); [ "$_crs_slice" -le 30 ] || _crs_slice=30
        sleep "$_crs_slice" & _crs_sp=$!
        wait "$_crs_sp" || true; _crs_sp=""
        kill -0 "$_crs_cut" 2>/dev/null || exit 0
        _crs_waited=$(( _crs_waited + _crs_slice ))
      done
      # Review 1: renew only OUR claim, or an empty slot (ours lapsed, for example across a sleep). A claim with
      # another cookie belongs to whoever took the box meanwhile; writing over it would hide them from the queue.
      _crs_cur="$(_kosmos_machine_claim_active 2>/dev/null || true)"
      if [ -n "$_crs_cur" ] && [ "$(printf '%s' "$_crs_cur" | awk '{print $1}')" != "${KOSMOS_MACHINE_CLAIM_COOKIE:-}" ]; then
        echo "   (#5134: the machine claim is held by someone else now, so this cut stops renewing it: $_crs_cur)" >&2 || true
        exit 0
      fi
      # The temp file kosmos_claim_machine writes is named for $$, the same as the cut's; safe because step() and
      # cut_record_done stop and reap this renewer before the cut itself claims or releases.
      KOSMOS_CLAIM_KEEP_LABEL=1 kosmos_claim_machine >/dev/null 2>&1 || true
      _cut_marker_touch "$_crs_cut" || true   # kosmos#12042: the queue's own sign that this cut still renews
      _crs_n=$((_crs_n + 1))
    done
  ) &
  _CUT_RENEWER=$!
}
step() {
  _step_emit_duration "$_STEP" || true  # the step that was running has just ended (|| true: a broken stdout must not abort the renewal below)
  _STEP="$1"; _STEP_START=$(_step_now) || true
  echo "$1" || true                     # || true so a broken stdout cannot abort before the machine-claim renewal (the same gap the timing echoes guard)
  _cut_renew_stop
  command -v kosmos_claim_machine >/dev/null 2>&1 && kosmos_claim_machine >/dev/null 2>&1 || true
  _cut_marker_touch || true             # kosmos#12042
  _cut_renew_start || true              # #5134: and keep it renewed while this step runs
}
# kosmos#9713: a fresh set of renewals in the MIDDLE of a step (step 3's isolation rerun, which can add a shell part of
# up to a suite's length after a parallel 3+3b step has used much of its 2 h). Unlike step(), it re-claims only a claim
# that is still ours or none (ours lapsed), as the renewer and the prepush wait do: one with another cookie belongs to
# whoever took the box, so it is left alone and no renewer is started (the rerun's run-tests.sh then queues, the safe
# side). Prints what it did. The check and the claim are two steps, so a claim published in the milliseconds between them
# can be written over; the renewer and the prepush wait share that window (#5134).
_cut_renew_restart_if_ours() {
  local cur
  _cut_renew_stop || true
  command -v kosmos_claim_machine >/dev/null 2>&1 || return 0
  cur="$(_kosmos_machine_claim_active 2>/dev/null || true)"
  if [ -n "$cur" ] && [ "$(printf '%s' "$cur" | awk '{print $1}')" != "${KOSMOS_MACHINE_CLAIM_COOKIE:-}" ]; then
    echo "   (#9713: the machine claim is held by someone else now, so the rerun does not take it back: $cur)" || true
    return 0
  fi
  KOSMOS_CLAIM_KEEP_LABEL=1 kosmos_claim_machine >/dev/null 2>&1 || true
  # kosmos#10344: this stretch holds the node file reruns AND up to two runs of the shell part (most of an hour each on a
  # quiet night, more under the load that caused the red), so a step's renewals (12 then, 2 h and the 30 min claim; 18 since kosmos#12042) can run out
  # while the second run still works, and the cut then carries on unclaimed. It gets KOSMOS_CUT_RERUN_RENEW_MAX
  # renewals (default 24: 4 h, then the claim), or the step's own number when that is larger. The cost: a hang anywhere
  # from here to the next step() (the rerun, then the short verdict handling) frees the machine after about 4 h 30 min,
  # not 3 h 30 min (the step's own figure since kosmos#12042); the queue, about 5 h 30 min (claim plus margin). Set here, in the cut's own shell, because the rerun
  # runs in a command substitution, where a renewer could not be stopped by the next step or at exit.
  local _rr_max="${KOSMOS_CUT_RERUN_RENEW_MAX:-24}" _rr_step="${KOSMOS_CUT_RENEW_MAX:-18}"
  # More than 4 digits is read as the default: a number too long for the shell's arithmetic would give NO renewals.
  case "$_rr_max" in ''|*[!0-9]*|?????*) _rr_max=24 ;; esac
  case "$_rr_step" in ''|*[!0-9]*|?????*) _rr_step=18 ;; esac
  _rr_max=$((10#$_rr_max)); _rr_step=$((10#$_rr_step))   # plain decimals from here: "0024" is 24
  [ "$_rr_max" -ge "$_rr_step" ] || _rr_max=$_rr_step
  KOSMOS_CUT_RENEW_MAX="$_rr_max" _cut_renew_start || true
}
cut_record_done() {
  _cut_renew_stop   # #5134: before the guard, and before the EXIT traps that call this go on to release the claim
  [ "$_CUT_DONE_WRITTEN" = 1 ] && return 0
  _CUT_DONE_WRITTEN=1
  # The final step just ended (this runs on exit), so emit its wall-time and the
  # whole-cut total. Same fail-safe contract as step(): unreadable clocks OR a broken
  # stdout stay silent and never affect the completion line written below (`|| true` on
  # the bare call and the echo; if/then rather than `&& echo` so a failed echo cannot
  # abort the trap before the completion printf).
  _step_emit_duration "$_STEP" || true
  if [ -n "$_CUT_START" ]; then
    local _crd_end _crd_d; _crd_end=$(_step_now) || true
    case "$_CUT_START" in *[!0-9]*|'') _crd_end="" ;; esac
    case "$_crd_end" in *[!0-9]*|'') _crd_end="" ;; esac
    if [ -n "$_crd_end" ]; then
      _crd_d=$((10#$_crd_end - 10#$_CUT_START)); [ "$_crd_d" -ge 0 ] || _crd_d=0   # 10#: base-10, never octal
      echo "   (cut wall-time total: ${_crd_d}s)" || true
    fi
  fi
  # #1388: decode the exit so a KILLED step is a different row from a FAILED one.
  # A browser gate SIGTERM'd by another cut killed release.sh with exit 143, the
  # trap logged a bare `exit=143`, and it read as a red, sending readers to hunt
  # a product defect on a cut that had nothing wrong.
  #
  # 🛑 THE SIGNAL NAME IS RESOLVED FIRST, AND `killed` IS ONLY CLAIMED IF IT
  # RESOLVES. A first version treated every status over 128 as 128+signal
  # unconditionally, which FABRICATED names: exit 255 became
  # `outcome=killed signal=SIG127`, 192 became SIG64, 160 became SIG32, and this
  # bash has no such signals (`kill -l 32` exits 1, control `kill -l 15` prints
  # TERM). That is this card's own defect INVERTED and worse: a bare exit=143
  # sent a reader hunting a defect that was not there, while a fabricated
  # `signal=SIG127` tells a reader to STOP looking for one that IS.
  #
  # ⚠️ AND THE CLASSIFICATION IS A HEURISTIC EVEN WHEN IT RESOLVES, which the
  # first version stated as a fact. 128+n is a CONVENTION, not a guarantee, and
  # the ambiguity is live here: git exits 129 for any usage error (measured:
  # `git commit --bogus` -> 129, control `git status` -> 0), and this script
  # makes several unguarded git calls, so a genuine git usage error decodes as
  # SIGHUP. Nothing can separate those two from the status alone.
  #
  # 🛑 SO THE HEDGE IS IN THE ROW, NOT ONLY HERE. `basis=exit-status` says the
  # kill was INFERRED from the status rather than observed, which is the whole
  # truth available. A comment cannot help the person reading the log, and
  # `signal=SIGHUP` alone positively asserts that something signalled the cut.
  local _crd_rc="$1" _outcome _sig=""
  if [ "$_crd_rc" -eq 0 ]; then _outcome=ok
  elif [ "$_crd_rc" -gt 128 ] && _sig="$(kill -l "$((_crd_rc - 128))" 2>/dev/null)"; then _outcome=killed
  else _outcome=failed
  fi
  printf '%s version=%s completed exit=%s outcome=%s%s served=%s step=%s\n' \
    "$(date -u +%FT%TZ)" "$V" "$_crd_rc" "$_outcome" \
    "$([ -n "$_sig" ] && printf ' signal=SIG%s basis=exit-status' "$_sig")" \
    "${DEPLOYED:-0}" "$(printf '%s' "${_STEP:-unknown}" | tr -d '=' | tr ' ' '_')" \
    >> "$HOME/.claude/logs/cut-suite-runs.log" 2>/dev/null || true
}
# Installed HERE, before step 1 can refuse: the full trap below (site restore,
# thaw) only exists after the freeze, so a death at step 1 or 2 would leave the
# started line with no completion. The full trap replaces this one and calls
# the same once-only writer, so exactly one completed line is written per cut.
# #1962: also FREE the machine claim on any exit (guarded: the claim is not made
# until after cut-guard.sh is sourced below, and an exit before then has nothing
# to free). Expiry + dead-pid cleanup are the backstops if this ever misses.
# kosmos#6831: on bash 3.2 a cut that dies on an unset variable or a failed `.` reaches this trap with $? already
# 0, and it would then be recorded and exit as a success. A 0 is the cut's own only when the last line set
# _REL_FINISHED=1; any other 0 is recorded and exits as 1. (Same rule in the full trap below.)
_REL_FINISHED=0
trap '_rc=$?; [ "$_rc" != 0 ] || [ "${_REL_FINISHED:-0}" = 1 ] || { _rc=1; echo "release: the cut stopped before finishing; the cause is above. Treat the cut as FAILED (kosmos#6831)" >&2 || true; }; cut_record_done "$_rc"; command -v kosmos_release_machine >/dev/null 2>&1 && kosmos_release_machine || true; [ "$_rc" = 0 ] || exit "$_rc"' EXIT
# #610 nit 2: make teardown robust against Ctrl-C / kill, not just a normal exit.
# These convert the signal into a normal `exit`, which runs whichever EXIT trap is
# current (this one, or the full site-restore/thaw trap that REPLACES it after the
# freeze) exactly once, AND actually stops the cut. Do NOT instead add `INT TERM`
# to the EXIT trap line: a signal trap that RETURNS does not exit - bash resumes
# where it was - so an `EXIT INT TERM` trap would run the cleanup on Ctrl-C and then
# carry the cut on regardless, which is worse than the EXIT-only status quo. The
# INT/TERM traps are separate from the EXIT trap, so they survive its later
# replacement by the full site-restore/thaw trap and cover the whole run from here
# on. 130 = 128+SIGINT, 143 = 128+SIGTERM.
trap 'exit 130' INT
trap 'exit 143' TERM

# 🔑 AFTER 0.2.99 COMES 0.3.0, and this refuses anything else. Josh, 2026-08-22:
# *"since we are getting close, when we get to 0.2.99 then lets roll to 0.3.00"*.
#
# ⚠️ A RULE IN A CARD DEPENDS ON WHOEVER IS AWAKE AT 0.2.99 HAVING READ IT, and
# at the current rate that is three weeks and several people from now. The
# version is a bare argument to this script, so nothing otherwise stops
# `0.2.100` being typed at exactly the moment nobody is thinking about it - and
# by then it is published, polled by every install, and in the versions page.
# Mona Lisa's call, and it is the same argument as baking the version rather
# than fetching it: answer it once instead of asking every future author.
#
# ⚠️ IT REFUSES RATHER THAN CORRECTS. Silently shipping 0.3.0 when somebody
# asked for 0.2.100 would be a release nobody named, and the entry they wrote on
# the versions page is stamped with the version they typed.
_prev="$(node -e "console.log(JSON.parse(require('fs').readFileSync('$(cd "$(dirname "$0")/.." && pwd)/package.json','utf8')).version)")"
if [ "$_prev" = "0.2.99" ] && [ "$V" != "0.3.0" ]; then
  echo "0.2.99 is the last of the 0.2 line: the next version is 0.3.0, not $V."
  echo "(Josh's ruling, 2026-08-22. If that has changed, this guard is in tools/release.sh.)"
  exit 1
fi
case "$V" in
  0.2.1[0-9][0-9]*)
    echo "$V is past the end of the 0.2 line. 0.2.99 is the last one; after it comes 0.3.0."
    exit 1 ;;
esac
# 🔑 FROM THE 0.6 LINE ON, THE PATCH IS TWO DIGITS AND THE LINE ENDS AT 99.
# Josh, 2026-08-28: he did not want 0.5.100 and up, he wanted "0.6.00 and then
# 0.6.01". Same reasoning as the 0.2 guard above and it is stated there: a rule
# in a card depends on whoever is awake having read it, and the version is a
# bare argument to this script.
#
# ⚠️ THIS FILE ALREADY ARGUED THE OPPOSITE AND BOTH ARGUMENTS ARE RIGHT. The
# 0.2.99 arm refuses "0.3.00" because engine/update.js parses a version into
# three NUMBERS, so "0.3.0" and "0.3.00" are the SAME version to every install
# and publishing both is an update no machine ever sees. That is a SECOND
# SPELLING hazard, not a padding hazard.
#
# ⇒ Josh's scheme is safe for exactly the reason the other was unsafe: the
# padded form is the ONLY form. The rule is "one spelling per line", and from
# 0.6 on the one spelling is padded. So this guard is not bookkeeping: without
# it, publishing 0.6.0 after 0.6.00 ships an update no install can see, which
# is the silent-no-update failure this project has already shipped once.
#
# 📌 It refuses rather than corrects, like the guard above, because the entry on
# the versions page is stamped with the version the author typed.
_v_major="${V%%.*}"
_v_rest="${V#*.}"
_v_minor="${_v_rest%%.*}"
_v_patch="${V##*.}"
case "$_v_major.$_v_minor" in
  0.[6-9]|0.[1-9][0-9]*)
    case "$_v_patch" in
      [0-9][0-9]) ;;
      [0-9])
        echo "from the 0.$_v_minor line on the patch is two digits: you asked for $V, which is spelled $_v_major.$_v_minor.0$_v_patch."
        echo "(Josh's ruling, 2026-08-28. $V and $_v_major.$_v_minor.0$_v_patch are the SAME version to every install,"
        echo " so only one spelling may ever be published. If that has changed, this guard is in tools/release.sh.)"
        exit 1 ;;
      *)
        echo "$V is past the end of the 0.$_v_minor line. 0.$_v_minor.99 is the last one; after it comes the 0.$((_v_minor + 1)) line (0.$((_v_minor + 1)).00, or its next free number)."
        exit 1 ;;
    esac
    # Standing at the end of a line, only STAYING on it is refused. Nothing here checks that V is on the
    # next line or moves forward at all (0.8.00 or 0.5.50 would get past this guard): it only insists on
    # leaving the finished line. On the next line, any number may be taken, not only its first (.00):
    # Mac and Windows each take the next free number (#4046, Baron 2026-09-26), so when Windows has taken
    # 0.7.00 the Mac opens the line at 0.7.01.
    # Except a RE-CUT of that same .99: a cut that aborted after its step-2 bump leaves main at
    # 0.x.99, and the retry asks for 0.x.99 again. That is not staying on the line, it is finishing
    # the same release (2026-09-26: the 0.6.99 re-cut was refused here). This only brings .99 in line
    # with every other version: nothing in this script refuses V equal to the current version.
    # ⚠️ Nothing here checks whether V is ALREADY SERVED. What stands in the way of re-cutting a
    # published version is step 1b's versions-entry stamp window (an entry already on the page carries
    # its old publish stamp) and the byte compare against a local dist/kosmos-$V-arm64.tar.gz after
    # step 4b (only on a box that has that file). Neither is a served-version check.
    _p_rest="${_prev#*.}"
    _p_minor="${_p_rest%%.*}"
    if [ "${_prev##*.}" = "99" ] && [ "$_p_minor" = "$_v_minor" ] && [ "$V" != "$_prev" ]; then
      echo "0.$_p_minor.99 is the last of the 0.$_p_minor line: the next version is on the 0.$((_p_minor + 1)) line (0.$((_p_minor + 1)).00, or its next free number), not $V."
      echo "(Josh's ruling, 2026-08-28; the next free number per #4046, 2026-09-26. If that has changed, this guard is in tools/release.sh.)"
      exit 1
    fi ;;
esac
# #4075: a cut moves FORWARD, and by at most one line. The guards above refuse a wrong SPELLING
# and staying on a finished line; nothing compared V with the version this checkout is at, so a
# typo such as 0.5.01 for 0.7.01 (backwards) or 0.8.00 from 0.6.x (a whole line skipped) got past
# them. Equal is allowed: a re-cut of a version whose cut aborted after its bump (see above).
# Skipping patch numbers within a line is allowed (an aborted cut can burn one). A deliberate
# jump (a new major, say) is KOSMOS_ALLOW_VERSION_JUMP=1, like KOSMOS_ALLOW_STALE_TUNNEL below.
# Compared as three NUMBERS, the way engine/update.js compares them for every install.
# The override is read once and UNSET here, so nothing this cut runs inherits it: step 3 runs the test
# suite, whose release-gate tests spawn copies of this script and must still see their refusals (review r1).
# Defence in depth: the test sandbox also strips it, and that strip is what its tests exercise.
_allow_jump="${KOSMOS_ALLOW_VERSION_JUMP:-}"
unset KOSMOS_ALLOW_VERSION_JUMP
# A version is three numbers, always (the override does not waive this), with no leading zero on the major or
# the minor: 0.07.00 is 0.7.00 to every install, a second spelling (see the 0.6 guard above). The patch keeps its
# padding. Checked in bash before node sees it, so "--version" or "-p" can never be read as node's own option.
_VER_RE='^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.[0-9]+$'
if ! [[ "$V" =~ $_VER_RE ]]; then
  echo "$V is not three numbers in this repo's spelling: a version here is 0.x.yy (no leading zero before x)."
  exit 1
fi
# _prev is this checkout's package.json, read before step 1 fetches. A checkout behind origin makes the backwards
# arm more lenient, but can make the skip and major arms refuse a version that is right for origin; their
# messages say to pull first.
if [ "$_allow_jump" != "1" ] && ! [[ "$_prev" =~ $_VER_RE ]]; then
  # Fail closed: if this checkout's own version is not three numbers, nothing can say V moves forward.
  echo "this checkout is at \"$_prev\", which is not three numbers, so $V cannot be checked as moving forward."
  echo "(#4075. Fix package.json's version, or KOSMOS_ALLOW_VERSION_JUMP=1 if you mean to cut anyway.)"
  exit 1
fi
if [ "$_allow_jump" != "1" ]; then
  _fwd="$(node -e '
    const [v, c] = [process.argv[1], process.argv[2]].map((s) => s.split(".").map(Number));
    const cmp = (v[0] - c[0]) || (v[1] - c[1]) || (v[2] - c[2]);
    console.log(cmp < 0 ? "backwards" : v[0] !== c[0] ? "major" : v[1] > c[1] + 1 ? "skip" : "ok");' -- "$V" "$_prev")"
  case "$_fwd" in
    ok) ;;
    backwards)
      echo "$V is older than $_prev, the version this checkout is at: a cut only moves forward."
      echo "(#4075. If you really mean to publish an older number: KOSMOS_ALLOW_VERSION_JUMP=1.)"
      exit 1 ;;
    skip)
      _c_rest="${_prev#*.}"; _c_minor="${_c_rest%%.*}"
      echo "$V skips a line: this checkout is at $_prev, so the next line is ${_prev%%.*}.$((10#$_c_minor + 1)), not $_v_major.$_v_minor."
      echo "(#4075. If this checkout is behind origin, pull first. If you really mean to skip it: KOSMOS_ALLOW_VERSION_JUMP=1.)"
      exit 1 ;;
    major)
      echo "$V changes the major version from $_prev. That is a deliberate step, not a typo to let through."
      echo "(#4075. If this checkout is behind origin, pull first. If you mean it: KOSMOS_ALLOW_VERSION_JUMP=1.)"
      exit 1 ;;
    *)
      echo "the version check could not compare $V with $_prev ($_fwd): refusing rather than guessing."
      exit 1 ;;
  esac
fi

REPO="$(cd "$(dirname "$0")/.." && pwd)"
SITE="${KOSMOS_SITE:-$HOME/work/chaoskosmos-site}"
[ -d "$SITE/dist" ] || { echo "no site checkout at $SITE (set KOSMOS_SITE)"; exit 1; }
# ⚠️ THIS SITS AFTER THE SITE CHECK ON PURPOSE, and the ordering is pinned by a
# test rather than by this comment. tools.release-gate.test.js builds a sandbox
# holding ONLY tools/release.sh, and its positive control asserts that a valid
# version reaches the site check -- that is its definition of "got through the
# gate". Sourcing a sibling lib ABOVE that line made the script die on a missing
# file instead, so BOTH positive controls went red while every refusal test
# stayed green: the gate looked stricter, which is the comfortable direction and
# the one nobody questions. Found by Mona Lisa, 14 minutes after I shipped it.
# Nothing here mutates anything, so refusing a second cut one line later costs
# nothing and keeps the harness able to reach the check it exists to make.
# 🛑 TWO CUTS ON ONE MAC DESTROY EACH OTHER, and it has already happened: the
# 18:28 attempt at 0.5.73 died because a fixture server was SIGTERM'd by the
# other cut's teardown (#1050). They share the install gate's port range (probed from 4460), the
# real ~/Applications and /Applications fingerprints and the gui launchd
# domain, so either one's result can be the other's.
# ⭐ THE GUARD FOR EXACTLY THIS EXISTED AND NOTHING CALLED IT. tools/lib/
# cut-guard.sh was written for #708 and wired only into test-install.sh, so
# the one script that STARTS a cut never asked. A fix that reaches the artifact
# but not the running system is not delivered.
# ⚠️ Placed AFTER the started line on purpose: line 33's contract is that a
# refusal is recorded, so "no lines at all" keeps meaning "no cut attempted".
# ⚠️ And the guard asks whether a `bash tools/release.sh` is running, which is
# what THIS is: it excludes the caller's own pid, and tools/test-cut-guard.sh
# runs a real `bash tools/release.sh` to prove it does not refuse itself.
. "$REPO/tools/lib/cut-guard.sh"
# #2006: the isolation-rerun discriminator for step 3's suite gate. Sourced
# UNguarded and under set -e like cut-guard.sh above: a lib the cut cannot load
# should abort the cut, not silently skip the guard.
. "$REPO/tools/lib/cut-rerun-guard.sh"
# #2017: the load guard for the gated steps (3, 3b). Sourced UNguarded under
# set -e like the libs above: a lib the cut cannot load should abort, not skip.
. "$REPO/tools/lib/cut-load-guard.sh"
# kosmos#9785: the page layer's failed checks, read from the runner's FAILED-LIST line, so the cut log names every one
# (a search for one per-check phrase found two of four and cost a cut). Sourced UNguarded under set -e, as above.
. "$REPO/tools/lib/page-failed-list.sh"
# kosmos#9878: the shell part's own count, printed beside the node tally in step 3.
. "$REPO/tools/lib/shell-tally.sh"
# #2860: the ONE board deploy-shape classifier, shared with tools/restart-local-board.sh
# so the cut's step-10a refresh decision and the restart's decision cannot drift. Sourced
# HERE (before the freeze), so the functions are in memory and unaffected if the shared
# checkout is fast-forwarded past this cut's sha mid-run.
. "$REPO/tools/lib/board-shape.sh"
. "$REPO/tools/lib/whats-new-optout.sh"   # kosmos#10252: the opt-out says why, and the last line says what ships
# #3579: the signing preflight run at step 1c. Sourced with the other libs, before the
# freeze, for the same reason: loaded from the checkout the operator launched.
. "$REPO/tools/lib/cut-sign-preflight.sh"
. "$REPO/tools/lib/notarize-binaries.sh"   # #5137: step 1c probes the notary key, step 4 notarises
# #3884: the connector-currency check run at step 1d (with the provenance reader it
# builds on). Sourced here, before the freeze, like the libs above.
. "$REPO/tools/lib/connector-provenance.sh"
. "$REPO/tools/lib/connector-currency.sh"
. "$REPO/tools/lib/release-linux.sh"   # kosmos#7281: the Linux x86_64 family, in lockstep with the Mac pointer
. "$REPO/tools/lib/coordinator-floor.sh"
. "$REPO/tools/lib/service-keys-live.sh"   # kosmos#7568: step 1d3
# kosmos#6620: a cut moves a release pointer, so none starts while the site is frozen (tools/pointer-freeze.sh, the
# incident pin). Before the cut marks itself, so a frozen site refuses without registering a cut.
. "$REPO/tools/lib/pointer-freeze.sh"
pointer_freeze_refuse "$SITE" release.sh || exit 1
# kosmos#7349: step 1b-ii's two What's New checks, in one function so the early run below and 1b-ii cannot drift.
# 0 goes on; 1 stops (the tools say why on stderr). prod-check's 4 (prod could not be read) goes on; $1 = note says so,
# and $1 = quiet keeps prod-check's reason for a 4 to itself too (it would read as an error with no "goes on" beside it).
_whats_new_check() { node "$REPO/tools/whats-new-check.js" "$V" "$REPO/web/whats-new.json" --platform=mac; }
_whats_new_prod_check() { node "$REPO/tools/whats-new-pool.js" prod-check --pool="$REPO/release/whats-new-pool.json"; }
# kosmos#7617: the committed list must still be what the pool builds for $V. A list built early (#7615: each cut builds
# its own first) misses a pool item merged after it, and both checks above stay green. Offline is right: it compares the
# list with the pool in the same tree, which does not depend on prod (in whats_new_gate prod-check has just run; at
# 2b-ii it has not, on the frozen tree, and need not). Only the highlights are compared (key order aside):
# whats-new-check has already said the file is for $V, by "version" or by "also" (#4928), and a rebuild always writes
# "version": $V. $1 is the tree (default $REPO; 2b-ii passes the frozen $BUILD). $2 = note prints the pass.
_whats_new_fresh_check() {
  local dir="${1:-$REPO}" tmp berr rc=0
  tmp="$(mktemp)" || { echo "release: the What's New freshness check (kosmos#7617) could not make a temp file" >&2; return 1; }
  berr="$(node "$dir/tools/whats-new-pool.js" build "$V" --offline --pool="$dir/release/whats-new-pool.json" --out="$tmp" 2>&1 >/dev/null)" || rc=$?
  if [ "$rc" != 0 ]; then
    rm -f "$tmp"
    printf '%s\n' "$berr" >&2
    echo "release: the What's New pool does not build a list for $V (kosmos#7617, build exit $rc, its reason above), so web/whats-new.json cannot be checked against it. Fix release/whats-new-pool.json, then node tools/whats-new-pool.js build $V on a branch, merged to main." >&2
    return 1
  fi
  # 1 = they differ; 2 = a list could not be read or parsed (its own reason, never reported as a stale list).
  node -e 'const fs = require("fs");
    const s = (v) => Array.isArray(v) ? v.map(s) : (v && typeof v === "object") ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, s(v[k])])) : v;
    const f = (p) => JSON.stringify(s(JSON.parse(fs.readFileSync(p, "utf8")).highlights));
    let a, b;
    try { a = f(process.argv[1]); b = f(process.argv[2]); } catch (e) { process.stderr.write(String(e && e.message || e) + "\n"); process.exit(2); }
    process.exit(a === b ? 0 : 1);' "$tmp" "$dir/web/whats-new.json" || rc=$?
  rm -f "$tmp"
  if [ "$rc" = 2 ]; then
    echo "release: the What's New freshness check (kosmos#7617) could not compare web/whats-new.json with what the pool builds for $V (the reason above), so the cut stops." >&2
    return 1
  elif [ "$rc" != 0 ]; then
    echo "release: web/whats-new.json is not what release/whats-new-pool.json builds for $V now (kosmos#7617: a pool item changed after the list was built). node tools/whats-new-pool.js build $V on a branch, merged to main, then cut again." >&2
    return 1
  fi
  [ "${2:-}" != note ] || echo "web/whats-new.json is what release/whats-new-pool.json builds for $V (kosmos#7617)."
}
whats_new_gate() {
  local pc=0 err
  if [ "$1" = quiet ]; then   # the check's stderr only on a refusal: a pass can carry a note 1b-ii prints anyway
    err="$(_whats_new_check 2>&1 >/dev/null)" || { printf '%s\n' "$err" >&2; return 1; }
  else
    _whats_new_check || return 1
  fi
  if [ "$1" = quiet ]; then
    err="$(_whats_new_prod_check 2>&1 >/dev/null)" || pc=$?
    [ "$pc" = 0 ] || [ "$pc" = 4 ] || printf '%s\n' "$err" >&2
  else
    _whats_new_prod_check || pc=$?
  fi
  case "$pc" in
    0) ;;
    4) [ "$1" != note ] || echo "NOTE: could not read what prod (Mac or Windows) serves, so the What's New pool was not checked against it; the cut goes on." ;;
    *) return 1 ;;   # 3: prod is newer than the pool records; anything else: the pool or the tool is broken (#5713 review 2)
  esac
  _whats_new_fresh_check "$REPO" "$1"
}
# kosmos#7349: the same checks once more HERE, before the cut marks itself, claims the machine or waits on a pre-push
# build (up to 100 minutes below). A prod promote leaves the pool behind until someone builds it again, and 1b-ii used
# to be where that was found, with the machine claimed. Quiet when it passes (1b-ii prints the result); 1b-ii still runs,
# since the checkout can move during the waits. KOSMOS_CUT_NO_WHATS_NEW=1 skips both, as before.
# kosmos#10252: the opt-out is refused without its reason, here, before the cut marks itself or claims anything.
if kosmos_whats_new_optout_reason_missing; then
  echo "release: KOSMOS_CUT_NO_WHATS_NEW=1 needs its reason (kosmos#10252). A release cut with it shows nobody what changed, and four in a row went out that way unnoticed. Say why this one must, in a sentence: KOSMOS_CUT_NO_WHATS_NEW_WHY=\"<why $V ships with no What's New>\". Or build the list (node tools/whats-new-pool.js build $V, on a branch, merged to main) and cut without the opt-out. Stopped before marking the cut or claiming the machine." >&2
  exit 1
fi
if [ "${KOSMOS_CUT_NO_WHATS_NEW:-}" != "1" ] && ! whats_new_gate quiet >/dev/null; then
  echo "release: stopped before marking the cut or claiming the machine (kosmos#7349): step 1b-ii's What's New check refuses $V (above). If it says prod, or Windows prod, serves a newer version than the pool records (a prod promote since the last build, kosmos#8924 for Windows): node tools/whats-new-pool.js build $V on a branch, merged to main, then cut again (if that build is already on origin/main, fast-forward this checkout instead). Otherwise fix what it names, and check this checkout is an up-to-date main (step 1, which says so, comes after this check). Nothing was claimed, bumped or built." >&2
  exit 1
fi
# #1796: declare THIS run a cut before the checks below, so the cut-check excludes
# our own marker by cookie (not a live-tree walk) and a harness/second-cut starting
# later can see us. A crash leaves a dead-pid marker the next reader cleans.
kosmos_mark_run cut
if [ "${KOSMOS_HARNESS_IGNORE_CUT:-0}" != 1 ]; then
  kosmos_refuse_if_cut_live "a second cut" || exit 1
fi
# The mirror (#1713): a cut started while an install HARNESS was ALREADY running
# was unprotected -- the harness's own start-check cannot help once it has run,
# and the two share the install gate's port range and boot real boards on it, so the collision fails a
# release step and the failure lands on the cut rather than the harness. Ask
# here, at the cut's start, where the decision to cut is made, rather than four
# steps in at 4b's port bind. KOSMOS_CUT_IGNORE_HARNESS=1 cuts anyway.
if [ "${KOSMOS_CUT_IGNORE_HARNESS:-0}" != 1 ]; then
  kosmos_refuse_if_harness_live "this cut" || exit 1
fi

# #1962: CLAIM the machine for the cut. The guards above make a second cut/harness
# refuse; this makes an agent's ordinary `yarn test` (tools/run-tests.sh) refuse
# too, so the cut gets the quiet box it needs without anyone asking agents to stop
# one at a time. Held with an EXPIRING window (renewed each step; freed by the EXIT
# trap, by a dead pid, or by expiry -- all safe directions). The exported cookie is
# inherited by this cut's OWN gate subprocesses (step 3's `yarn test`, 3b's page
# layer, 4b's harness), so they self-exclude and are never refused by their own cut.
kosmos_claim_machine >/dev/null 2>&1 || true
# #4911: a light run may hold a SIDE turn beside a heavy one (kosmos_light_side_clear). The claim above already stops a
# new one (a side turn is never taken beside a cut); one that is running ends in minutes, so wait for it here rather
# than share the box with it. KOSMOS_CUT_IGNORE_SIDE=1 cuts anyway.
if [ "${KOSMOS_CUT_IGNORE_SIDE:-0}" != 1 ] && command -v kosmos_refuse_if_light_side_live >/dev/null 2>&1; then
  _rel_side() { kosmos_refuse_if_light_side_live "this cut"; }
  kosmos_wait_until_clear "this cut" _rel_side || exit 1
fi
# kosmos#6756: a relay pre-push build running here (kosmos_refuse_if_prepush_build_live in tools/lib/cut-guard.sh). The
# claim above stops it starting another step (the card: it reads the claim before each one); the step running ends on
# its own, so wait for it rather than cut beside it. #7674: a build between two steps is waited for too, until its
# next step starts and, reading the claim, stops (which ends its turn). Bounded at 100 minutes, past the card's longest
# step, then the wait says it gave up and the cut stops. The claim lasts 30 minutes and step() is what renews it, so
# each poll of this wait (every 30 s) renews it first: a claim that lapsed mid-wait would let the build start its next
# step beside the cut. Only a claim that is still ours, or none (ours lapsed), is renewed, as the cut's renewer does
# (#5134); one with another cookie belongs to whoever took the box and is left alone.
# KOSMOS_CUT_IGNORE_PREPUSH=1 cuts anyway; KOSMOS_CUT_PREPUSH_WAIT_S sets the bound.
if [ "${KOSMOS_CUT_IGNORE_PREPUSH:-0}" != 1 ] && command -v kosmos_refuse_if_prepush_build_live >/dev/null 2>&1; then
  _rel_prepush() {
    local cur
    cur="$(_kosmos_machine_claim_active 2>/dev/null || true)"
    if [ -z "$cur" ] || [ "$(printf '%s' "$cur" | awk '{print $1}')" = "${KOSMOS_MACHINE_CLAIM_COOKIE:-}" ]; then
      KOSMOS_CLAIM_KEEP_LABEL=1 kosmos_claim_machine >/dev/null 2>&1 || true
      _cut_marker_touch || true   # kosmos#12042 review 2: this wait can last 100 minutes
    else
      echo "   (#6756: the machine claim is held by someone else now, so this cut is not renewing it: $cur)" >&2
    fi
    kosmos_refuse_if_prepush_build_live "this cut" "KOSMOS_CUT_IGNORE_PREPUSH=1 cuts anyway"
  }
  KOSMOS_WAIT_MAX_S="${KOSMOS_CUT_PREPUSH_WAIT_S:-6000}" kosmos_wait_until_clear "this cut" _rel_prepush || exit 1
fi

# #2724: GIVE THE CUT AN EMPTY HOME, so its gates stop reading the operator's STORE
# and ACCOUNTS.
#
# ⚠️ NOT "stop reading the live fleet", which is what this comment said first and is an
# OVERCLAIM. What moves is the data store, the workers root, the Claude accounts and the
# LaunchAgents WRITES (all of which resolve through AGENT_WORKFORCE_HOME). What does NOT
# move: the projects root (projects.js:1384, os.homedir), the LaunchAgents READS
# (machine.js:52 and boardrestart.js:69 use $HOME), the config-root scan (status.js:46
# has its OWN homeDir() that never consults the variable), and the agent roster, which
# comes from tmux and is redirected only by AGENT_WORKFORCE_TMUX_BIN. So a cut-time gate
# can STILL enumerate the live fleet by name. The class is narrowed, not closed.
#
# 🛑 AND THAT LIST IS NOT EXHAUSTIVE. Treating it as a closed set is how the next gap
# gets missed. Two more that ARE measured and are easy to overlook because they are not
# data roots at all:
#   openaiaccounts.list()               1 -> 0   (the same shape as the Claude accounts,
#                                                 and the step-3b argument below rested
#                                                 only on the Claude half)
#   runners.resolveBin('claude').present true -> FALSE
#                                                (BINARY DISCOVERY: under the cut home the
#                                                 product believes the Claude CLI is not
#                                                 installed on this machine)
# Others that resolve through the same seam and were not individually measured:
# trust.js, subscription.js, codexupdate.js + create.js (.codex), geminisession.js,
# boardauth.js, runningas.js, worlds.js, delete-leftover.js, connect.js, discover.js.
# ⇒ ANYTHING resolving a path through AGENT_WORKFORCE_HOME changes during a cut. Ask
# that question of a gate rather than consulting the table above.
#
# 🔑 THE CLASS, not one flaky test. `tools/release.sh` runs on a box that is also
# running real agents and carrying a live board, roster and data root. Several
# cut-time gates read that live state instead of the tree they froze, so a cut
# reds on what the machine happens to be doing. Each instance was fixed as a
# one-off (the block-delivery harness reading the real you.json #2259; the
# install-gate running-app dedup #2124; the fleet.install created-agents leak
# near #2696; the paneless-beat leak #2718) and they keep arriving, because the
# list is open-ended: ANY new gate that reads the store is a new instance, and it
# only shows up on the box that carries live state, never on a quiet dev box.
#
# 🛑 WHY `AGENT_WORKFORCE_HOME` AND NOT `AGENT_WORKFORCE_DATA`, WHICH IS THE
# OBVIOUS ONE AND IS WRONG. Measured, whole suite, empty root:
#   AGENT_WORKFORCE_DATA=<empty>   -> RED, and two of the failures are
#                                     engine/sandbox.js refusing BY NAME:
#                                     "Kosmos will not start half-sandboxed".
#   AGENT_WORKFORCE_HOME=<empty>   -> far fewer, and none of them that refusal.
# `DATA` is one of the four dirs in sandbox.js's #634 all-or-nothing rule (DATA,
# PROJECTS, WORKERS, LAUNCH, plus an inert tmux): setting ONE of them is the exact
# half-sandboxed shape that card was filed about, after a fixture board with two
# of five knobs set typed into two real agents' terminals. `HOME` is not one of
# the four, so it cannot trip that rule.
# ⚠️ AND `DATA` BREAKS TESTS THAT WERE ALREADY ISOLATING CORRECTLY: a large group
# of discovery tests (#1159, #2243) sandbox themselves THROUGH `AGENT_WORKFORCE_HOME`
# and derive their data root from it, and an ambient `DATA` overrides that
# derivation (DATA beats HOME by design in store.dataRootFor), handing them a root
# inconsistent with their own fixture.
#
# ✅ `HOME` is the seam the repo already built for this (store.js #1780): "one var
# (HOME) isolates BOTH this store and the workers root (create.homeDir)". It sits
# BELOW `DATA` in precedence, so a test that sets its own `DATA` still wins -- this
# changes the ambient default without overriding anybody's deliberate sandbox.
#
# ⚠️ WHAT THIS DOES NOT ISOLATE, stated so nobody reads it as whole-box isolation:
# `projectsRoot` has its own var (AGENT_WORKFORCE_PROJECTS) and launchd has
# AGENT_WORKFORCE_LAUNCH, and BOTH are in the #634 four. Setting either without the
# other two would be refused, so closing that gap means the full four-plus-tmux
# sandbox, which is a larger change and needs its own measurement. Named here
# rather than implied away.
#
# The dir is recreated EMPTY at the start of every cut rather than cleaned on exit,
# so "empty when the gates run" holds without depending on a trap, and a failed
# cut leaves it behind to inspect. Every gate subprocess inherits it, INCLUDING
# kosmos_isolation_rerun_verdict -- which matters: the contention rerun must
# adjudicate the same world the gate ran in, or it is comparing two machines.
if [ "${KOSMOS_CUT_LIVE_HOME:-0}" != 1 ]; then
  # 🛑 GUARD THE INPUT, NOT THE DERIVED PATH. An earlier version of this checked
  # whether "$_cut_home" was `/`, `/tmp` or `$HOME`, which it can NEVER be: the leaf
  # is always appended, so the case could not fire on any value of TMPDIR and read as
  # protection while providing none. The shape that actually hurts is a TMPDIR that is
  # a real directory (TMPDIR=$HOME makes this `rm -rf ~/kosmos-cut-home`), so that is
  # what is asked about here.
  _cut_tmp="${TMPDIR:-/tmp}"
  # Strip EVERY trailing slash, not one: `${x%/}` removes a single one, so `$HOME//`
  # survived the literal comparison below and reached the `rm -rf`.
  while [ "$_cut_tmp" != "/" ] && [ "${_cut_tmp%/}" != "$_cut_tmp" ]; do _cut_tmp="${_cut_tmp%/}"; done
  case "$_cut_tmp" in
    ''|/) echo "refusing to derive the cut-only home from TMPDIR=$_cut_tmp: this step removes and recreates a leaf inside it. Point TMPDIR at a scratch directory."; exit 1 ;;
    # A RELATIVE TMPDIR would make AGENT_WORKFORCE_HOME relative, which each gate
    # subprocess then resolves against its OWN cwd; engine/accounts.js:99 already names
    # that as a hazard, and store.dataRootFor throws on a non-absolute root part-way
    # through the cut. Refuse it here, where the message can say why.
    [!/]*) echo "refusing to derive the cut-only home from a RELATIVE TMPDIR=$_cut_tmp: the exported AGENT_WORKFORCE_HOME would resolve against each gate's own working directory. Point TMPDIR at an absolute scratch directory."; exit 1 ;;
  esac
  # 🔑 `-ef` (same file), NOT a string compare. `$HOME` has more than one spelling on
  # macOS: the firmlink path /System/Volumes/Data/Users/<u> names the same directory as
  # /Users/<u>, and a literal `case "$HOME"` pattern misses it. tools/lib/board-origin.sh
  # hit exactly this and uses -ef for the same reason.
  if [ -e "$_cut_tmp" ] && [ "$_cut_tmp" -ef "$HOME" ]; then
    echo "refusing to derive the cut-only home from TMPDIR=$_cut_tmp: it is the operator's home directory, and this step removes and recreates a leaf inside it. Point TMPDIR at a scratch directory."; exit 1
  fi
  _cut_home="$_cut_tmp/kosmos-cut-home"
  rm -rf "$_cut_home" && mkdir -p "$_cut_home" || { echo "could not create the cut-only home at $_cut_home"; exit 1; }
  export AGENT_WORKFORCE_HOME="$_cut_home"
  # ⚠️ THE EMITTED LINE IS THE ONE A PERSON READS, AND IT IS THE ONE THE FIRST ROUND OF
  # CORRECTIONS MISSED. The comment fifty lines above was fixed to stop saying "the live
  # fleet"; this string, which is what actually reaches the operator at cut time, still
  # said it. Say what moves, and do not imply the roster is isolated: it is not.
  echo "cut-only home: $AGENT_WORKFORCE_HOME (empty: the store, the accounts and the runner-binary lookup below read no operator state. The agent roster and the config-root scan are NOT isolated by this. KOSMOS_CUT_LIVE_HOME=1 opts out)"
fi

step "== 1. main, clean, and carrying what you mean to ship =="
# #5471: refuse a mistyped step-8 landed-check override NOW, before anything is built, signed or pushed
# (step 8 checks again, as a backstop, before it deploys).
. "$REPO/tools/lib/site-deploy.sh"
site_deploy_landed_args_ok "${KOSMOS_DEPLOY_LANDED_TRIES:-24}" "${KOSMOS_DEPLOY_LANDED_WAIT_S:-15}" || { echo "nothing was built"; exit 1; }
git -C "$REPO" fetch origin -q
[ "$(git -C "$REPO" rev-parse --abbrev-ref HEAD)" = main ] || { echo "not on main"; exit 1; }
[ -z "$(git -C "$REPO" status --porcelain)" ] || { echo "main is dirty"; exit 1; }

# 🛑 A FAILED BUMP PUSH IS SAFE FOR ONE CUT AND UNSAFE FOR TWO (kosmos#1335).
# Step 2 pushes the version bump and, if that push fails, says so and CONTINUES
# on purpose: the artifact it builds is still correct, and refusing a good
# release over a push failure would be worse.
#
# ⚠️ THE HAZARD IS ENTIRELY IN THE SECOND CUT, AND NOTHING IN THE FIRST
# WARNING'S TEXT SAYS SO. The unpushed bump leaves local `main` on a line that
# has diverged from origin, so the NEXT cut freezes a tree that is missing
# whatever landed on origin meanwhile, while its notes claim it. 0.5.101 was cut
# from a line with no #1332 in it and its notes promised #1332: a release served
# to the one person waiting for that fix, with the fix absent. That does not just
# ship nothing, it spends the credibility of every future release note.
#
# 🔑 SO THE CHECK IS ON THE DIVERGENCE, NOT ON THE PUSH. The failed push is only
# dangerous because of the state it leaves, and that state is directly
# observable, so this cannot go stale the way a remembered incident does.
#
#   local == origin           ancestor      -> cut
#   local BEHIND origin       ancestor      -> cut, because cutting an older
#                                              tree on purpose is a real thing
#                                              to want and this must not block it
#   local has what origin has not           -> REFUSE. This is the 0.5.100 and
#                                              0.6.00 shape, twice in one week.
#
# It refuses rather than reconciling, like the version guard above: silently
# rebasing somebody's tree during a release is a worse surprise than stopping.
#
# ⚠️ GUARDED ON `origin/main` RESOLVING, AND THAT IS NOT DEFENSIVE PADDING. The
# gate's own tests run this script in a sandbox that is not a git repo, where
# `git status` errors and prints nothing so the dirty check above passes by
# accident. An unguarded ancestry check would REFUSE there and turn the suite
# red for a reason that has nothing to do with releases.
if git -C "$REPO" rev-parse --verify --quiet origin/main >/dev/null 2>&1; then
  if ! git -C "$REPO" merge-base --is-ancestor HEAD origin/main 2>/dev/null; then
    echo "local main has commits origin/main does not, so this cut would freeze a diverged tree."
    echo "The usual cause is a previous cut printing 'COULD NOT PUSH THE BUMP' (kosmos#1335)."
    echo
    echo "   only here:  $(git -C "$REPO" log --oneline origin/main..HEAD | tr '\n' ' ')"
    echo "   only there: $(git -C "$REPO" log --oneline HEAD..origin/main | tr '\n' ' ')"
    echo
    echo "Reconcile first, then cut. If the local commits are a stranded version bump that belongs on main:"
    echo "   git -C $REPO reset --hard origin/main && git -C $REPO cherry-pick <bump> && git -C $REPO push origin main"
    # kosmos#10232: a bump from a cut made behind main does NOT belong on main; step 2 keeps it on the remote under
    # an archive tag, and for that one the reset alone is right. Nothing is read from the remote here (a refusal
    # must not wait on the network): the check is printed for the person to run, and only when exactly one commit
    # is stranded and its subject is the one step 2 writes, since the reset drops everything under "only here".
    _STRANDED="$(git -C "$REPO" rev-list origin/main..HEAD 2>/dev/null || true)"
    case "$_STRANDED" in ''|*[!0-9a-f]*) _STRANDED="" ;; esac
    _STRANDED_SUBJECT=""
    [ -z "$_STRANDED" ] || _STRANDED_SUBJECT="$(git -C "$REPO" log -1 --format=%s "$_STRANDED" 2>/dev/null || true)"
    if [[ "$_STRANDED_SUBJECT" =~ ^v[0-9]+\ --\ version$ ]]; then
      echo "OR, if that one commit is the bump of a cut made from a commit BEHIND main (kosmos#10232), it does not belong"
      echo "on main, and the line above is wrong for it. First see that the remote kept it:"
      echo "   git -C $REPO ls-remote origin 'refs/tags/archive/*' | grep $_STRANDED"
      echo "A line printed: it is kept under that tag, so do only the reset (no cherry-pick, no push)."
      echo "A tag does not say which kind of cut it was: an ordinary cut whose push failed is kept the same way,"
      echo "and its bump DOES belong on main. If you do not know the cut was made behind main, use the line above."
      echo "Nothing printed (and no error from git): no archive tag holds it. Do not reset. Keep it first, then check again:"
      echo "   git -C $REPO push origin $_STRANDED:refs/tags/archive/stranded-bump-${_STRANDED:0:12}"
      echo "An error from git is not an answer: the remote was not read. Run the check again before anything else."
    fi
    exit 1
  fi
fi
git -C "$REPO" log --oneline -8 | cat

step "== 1a-floor. the setup floor on the pair this cut re-publishes untouched (kosmos#6149) =="
# A cut's site deploy (step 8) re-publishes the OTHER channel's pointer and installer as the site holds them. This is a
# fail-fast, seconds in, on the site's origin/main (fetched; the checkout if the fetch fails), so a site below the floor
# refuses before anything is built; the export check before the deploy reads the bytes actually published and is the
# authority. Every floor refusal here (the knob, the override-only version check, the own installer, the untouched
# pair) ends in exit 1, and
# tools/test-setup-floor-6149.sh pins each by source.
. "$REPO/tools/lib/setup-floor.sh" || { echo "could not load tools/lib/setup-floor.sh"; exit 1; }
_floor_knob="KOSMOS_SETUP_FLOOR_TEST / KOSMOS_SETUP_FLOOR_LOWER are set: they lower the setup floor for test fixtures and must never reach a cut -- refusing"
[ -z "${KOSMOS_SETUP_FLOOR_TEST:-}${KOSMOS_SETUP_FLOOR_LOWER:-}" ] || { echo "$_floor_knob"; exit 1; }
# This cut's OWN version: #4075's forward-only rule refuses a cut older than this checkout's package.json, which is
# ASSUMED past 0.7.45 wherever this step exists (only a hand revert of package.json breaks that; the export check
# before vercel still refuses then, a stated limit), so only its override can name a version below the floor. Check that case
# (the release-gate fixtures cut 0.6.x without the override, on purpose). What reaches users is checked below too: the
# installer, the untouched pair, and the export before vercel.
[ "$_allow_jump" != 1 ] || kosmos_setup_floor_ok "this cut's version (KOSMOS_ALLOW_VERSION_JUMP is set)" "$V" || exit 1
kosmos_setup_floor_installer_ok "this cut's install/setup.sh" "$REPO/install/setup.sh" || exit 1
# Read origin/main's copies (what the cut's fresh-main site commit will carry), not a checkout that may be behind:
# fetch, then lay the four files out in a scratch dir (removed after). If the fetch fails, check the checkout, and say so.
_floor_site="$SITE"; _floor_tmp=""
if git -C "$SITE" fetch -q origin 2>/dev/null && git -C "$SITE" rev-parse -q --verify origin/main >/dev/null; then
  _floor_tmp="$(mktemp -d "${TMPDIR:-/tmp}/kosmos-floor-site.XXXXXX")" || { echo "could not make a scratch dir for the setup floor check"; exit 1; }
  mkdir -p "$_floor_tmp/dist" || { echo "could not make a scratch dir for the setup floor check"; rm -rf "$_floor_tmp"; exit 1; }
  for _f in dist/latest.json dist/latest-staging.json setup setup-staging; do
    if git -C "$SITE" cat-file -e "origin/main:$_f" 2>/dev/null; then   # present: it must read, or the cut refuses
      git -C "$SITE" show "origin/main:$_f" > "$_floor_tmp/$_f" 2>/dev/null || { echo "the site's origin/main has $_f but it could not be read -- refusing (setup floor, kosmos#6149)"; rm -rf "$_floor_tmp"; exit 1; }
    else
      echo "(the site's origin/main has no $_f: nothing to check for it here)"
    fi
  done
  _floor_site="$_floor_tmp"
else
  echo "(could not fetch the site's origin/main; checking the checkout at $SITE as it is)"
fi
_floor_hint="(fix what it named as docs/staging-channel.md, 'Repairing a site the floor refuses', says, then commit and push the site: this step reads its origin/main)"
kosmos_setup_floor_site_untouched_ok "the site (origin/main, or the checkout if it could not be fetched)" "$_floor_site" "$CUT_CHANNEL" || { echo "$_floor_hint"; [ -z "$_floor_tmp" ] || rm -rf "$_floor_tmp"; exit 1; }
[ -z "$_floor_tmp" ] || rm -rf "$_floor_tmp"
# ---- (end of step 1a-floor's checks; the lines down to step 1b's banner still log under the 1a-floor label) ----
# ⚠️ LAST IN STEP 1, NOT FIRST, AND THE ORDER IS LOAD-BEARING. Placed before
# the divergence guard this pre-empts it, and a cut from a diverged tree then
# refuses with "no versions entry" instead of naming the stranded commits --
# measured, it turned three release-gate arms red. Every git-integrity refusal
# in this step keeps its precedence; this one only has to beat the BUILD.
# 🛑 THE VERSIONS ENTRY IS A PRECONDITION AND IT USED TO BE ASKED ABOUT ONLY AT
# STEP 7, AFTER THE SUITE, THE BROWSER GATE, THE INSTALL GATE AND THE BUILD
# (#1463). Four cuts died there -- 0.5.80, 0.5.90, 0.5.91, 0.6.06 -- each
# paying about fifteen minutes of machine time to learn something knowable in
# three seconds from `$V` and `$SITE`, both of which exist by now.
#
# 🔑 THE STEP 7 CALL IS KEPT AND THE TWO ARE NOT REDUNDANT: this one asks "can
# this cut finish?", that one asks "is the page right at the moment we deploy?"
# The rationale and the two windows are in the lib. They are NOT the same
# window: step 1 is stricter on the past side, because it can see that an
# already-stale entry is doomed once the cut adds its own fifteen minutes.
. "$REPO/tools/lib/versions-entry.sh"
# 🛑 ITS OWN STEP LABEL, AND THAT IS NOT COSMETIC. `cut_record_done` writes
# `$_STEP` into ~/.claude/logs/cut-suite-runs.log, and that log is the ONLY
# instrument that can count how a cut died. Left under step 1's banner, a
# versions-entry refusal records as `step=_1._main,_clean,...`, which is
# indistinguishable from "main is dirty" and from the divergence refusal.
#
# ⚠️ THE CASE FOR THIS WHOLE CHANGE WAS BUILT BY COUNTING THAT LOG: four lines
# read `step=_7._the_versions_page_needs_its_entry_BEFORE_you_deploy_`, against
# a fabricated-label control of zero. Moving the check earlier without moving
# its label would have made the next four uncountable -- the change would have
# destroyed the measurement that justified it, and nobody would notice, because
# the failures would simply blend into a busier bucket.
step "== 1b. the versions entry, before anything is built =="
# #1455: where a PENDING entry file may be left instead of hand-stamping the page.
# Overridable, and defaulted into $REPO rather than $SITE so a stray file can never
# be picked up by the site deploy and published as a page.
# 🛑 EXPANDED HERE, WHILE $REPO IS STILL THE MAIN CHECKOUT. $REPO is reassigned to the
# frozen build worktree further down, so this default MUST be taken now: the operator
# writes their entry in their own checkout, not in a worktree the cut creates. The
# value is absolute from this point on and does not follow the reassignment.
KOSMOS_ENTRY_FILE="${KOSMOS_ENTRY_FILE:-$REPO/.release-entry.html}"
kosmos_versions_entry_gate_or_pending "$V" "$SITE/versions.html" "Nothing has been built yet." \
  "Stamp it for when you expect to PUBLISH, about 15 minutes out -- a stamp written now, or already minutes old, is stale by step 7. Or leave it as an entry file carrying TIMESTAMP (see docs/releasing.md) and the deploy stamps it for you." \
  "$KOSMOS_STEP1_PAST_BOUND" "$KOSMOS_ENTRY_FILE" || exit 1

step "== 1b-ii. the What's new highlights are for this version (#3955) =="
# The "Kosmos has been updated" window shows web/whats-new.json's highlights, built
# from release/whats-new-pool.json (tools/whats-new-pool.js, #5711) and committed to
# main before the cut, beside the versions entry (agreed with Baron, #3955). A file
# left from the last release would show nothing (the board serves it only for its own version), so a
# cut whose file is not for $V stops HERE, before anything is built or bumped.
# KOSMOS_CUT_NO_WHATS_NEW=1 is the hotfix opt-out: the check is not enforced. With no highlights file for
# $V the release shows no window (the version is recorded quietly); the message says which is true
# (round 11: an opt-out left exported from a last hotfix must not claim "no window" over a real file for
# $V; round 12: a check that could not run is said as such, not as "no highlights").
whats_new_optout_note() {   # $1: the tree to read. Informs, never refuses.
  local rc=0
  node "$1/tools/whats-new-check.js" "$V" "$1/web/whats-new.json" --platform=mac >/dev/null 2>&1 || rc=$?
  case "$rc" in
    0) echo "KOSMOS_CUT_NO_WHATS_NEW=1: the highlights check is not enforced; web/whats-new.json is for $V, so the \"Kosmos has been updated\" window will show on the Mac." ;;
    3) echo "KOSMOS_CUT_NO_WHATS_NEW=1: $V ships with no highlights for the Mac (the file is missing, for another version, not one the window can draw, or every highlight in it is tagged for Windows), so there will be no \"Kosmos has been updated\" window for it." ;;
    *) echo "KOSMOS_CUT_NO_WHATS_NEW=1: the highlights check could not run (exit $rc), so whether $V shows a \"Kosmos has been updated\" window is not known." ;;
  esac
}
if [ "${KOSMOS_CUT_NO_WHATS_NEW:-}" = "1" ]; then
  whats_new_optout_note "$REPO"
  kosmos_whats_new_optout_reason_line   # kosmos#10252: on record in this cut's log, whatever happens later
else
  # #5713: the pool must record what Mac PROD serves, or this What's New can re-offer highlights prod already showed (a
  # promote since the last build, or a build made --offline). Read-only; refused when prod is newer, told (never
  # refused) when prod cannot be read, as a cut that cannot reach the site has bigger problems later anyway. A broken
  # pool or tool refuses. The checks are whats_new_gate (kosmos#7349; three since #7617), which also ran before the machine claim.
  whats_new_gate note || exit 1
fi

step "== 1c. the signing key answers, before anything is bumped or built (#3579) =="
# Step 4 signs Developer ID. A locked login keychain (any plain SSH session, or a cut
# detached from the session that unlocked it) made 0.6.91's first cuts die THERE, after
# ~22 minutes of suite and page layer, and a cut does not resume. One throwaway test-sign
# here costs about a second and mutates nothing, so a refusal leaves no pushed bump. It also
# checks the Installer identity and the notary key that 3c's pkg rebuild needs (#3647).
kosmos_sign_preflight || exit 1
# #5137: step 4 notarises kosmos-app, kosmos-tunnel, kosmos-se (#7116) and kosmos-kc (#10228). The local-test opt-out and the test seams for
# notarytool and codesign must not reach a cut: a leftover export would ship binaries Gatekeeper
# rejects, or "notarise" through a stub that never contacted Apple, and print one line about it.
# KOSMOS_NOTARY_PROBE_BIN is deliberately NOT refused: like KOSMOS_CODESIGN_BIN it replaces only
# the 1c probe below, says "not probed" when set, and tools.release-gate.test.js needs it.
for _nv in KOSMOS_NOTARIZE KOSMOS_NOTARYTOOL_CMD KOSMOS_NOTARY_CODESIGN_CMD KOSMOS_NOTARY_LIPO_CMD KOSMOS_NOTARY_RETRY_DELAYS KOSMOS_STAPLER_CMD KOSMOS_STAPLER_RETRY_DELAYS KOSMOS_NOTARY_SPCTL_CMD KOSMOS_NOTARY_XATTR_CMD; do
  if [ -n "${!_nv+x}" ]; then
    echo "$_nv is set in this shell (even an empty value counts). A cut always notarises the app binaries for real (#5137): unset it and run again."; exit 1
  fi
done
# #5932: KOSMOS_SUITE_RERUN_CMD is cut-rerun-guard.sh's test seam for the command a contention rerun runs. A
# green from it dismisses a fail-0 red and the cut goes on, so a leftover export (`=true`, say) would ship a real
# shell-stage or browser-check-gate failure. Refused like the notarise seams, an empty
# value included. KOSMOS_SUITE_RERUN_SLEEP stays allowed (it only paces the reruns), and so does KOSMOS_SUITE_RERUN_MAX,
# #5907's operator setting for how many attempts that rerun gets.
if [ -n "${KOSMOS_SUITE_RERUN_CMD+x}" ]; then
  echo "KOSMOS_SUITE_RERUN_CMD is set in this shell (even an empty value counts). A cut's contention rerun always runs the real suite (#5932): unset it and run again."; exit 1
fi
# kosmos#9713: KOSMOS_SHELL_RERUN_CMD is the same kind of seam for the shell-part run that follows a dismissed node
# red. A green from it lets the cut go on with test:shell never run, so it is refused the same way.
if [ -n "${KOSMOS_SHELL_RERUN_CMD+x}" ]; then
  echo "KOSMOS_SHELL_RERUN_CMD is set in this shell (even an empty value counts). A cut runs the real shell part after a dismissed node red (#9713): unset it and run again."; exit 1
fi
# #5934: run-tests.sh runs only the node or shell part when KOSMOS_TEST_PART says so, honoured outside CI only with
# KOSMOS_TEST_PART_LOCAL=1 (#4317). Step 3's `yarn test` inherits this shell, so both left exported (or KOSMOS_TEST_PART
# alone beside a leftover GITHUB_ACTIONS=true) would let a cut pass on half a suite, said only on stderr in a log
# nobody reads while the cut is green. KOSMOS_TEST_PART=all (the whole suite) is allowed; anything else, an empty
# value included, is refused, and so is KOSMOS_TEST_PART_LOCAL. So are KOSMOS_SHELL_SHARD and KOSMOS_NODE_SHARD (#9526),
# CI's shards of the two parts:
# run-tests.sh refuses a non-empty one beside a whole suite, so a leftover one would stop the cut at step 3, after the
# bump. An empty one is refused too, as the other two are, though run-tests.sh would ignore it. #6791: and so is
# KOSMOS_SHELL_PLATFORM (CI's linux or mac share of the shell part), which run-tests.sh refuses without a shard.
# kosmos#10135: and KOSMOS_NODE_PLATFORM (CI's linux or mac share of the node part), refused the same way.
# #7100: and KOSMOS_SHELL_PARALLEL other than 1: an invalid value would stop the cut at step 3 after the bump, and a
# valid one would run the cut's shell part as shards at once, which a cut does not do.
if { [ -n "${KOSMOS_TEST_PART+x}" ] && [ "$KOSMOS_TEST_PART" != all ]; } || [ -n "${KOSMOS_TEST_PART_LOCAL+x}" ] || [ -n "${KOSMOS_SHELL_SHARD+x}" ] || [ -n "${KOSMOS_NODE_SHARD+x}" ] || [ -n "${KOSMOS_NODE_PLATFORM+x}" ] || [ -n "${KOSMOS_SHELL_PLATFORM+x}" ] || { [ -n "${KOSMOS_SHELL_PARALLEL+x}" ] && [ "$KOSMOS_SHELL_PARALLEL" != 1 ]; }; then
  echo "KOSMOS_TEST_PART, KOSMOS_TEST_PART_LOCAL, KOSMOS_SHELL_SHARD, KOSMOS_NODE_SHARD, KOSMOS_NODE_PLATFORM, KOSMOS_SHELL_PLATFORM or KOSMOS_SHELL_PARALLEL is set in this shell (parallel '${KOSMOS_SHELL_PARALLEL-}', part '${KOSMOS_TEST_PART-}', local '${KOSMOS_TEST_PART_LOCAL-}', shard '${KOSMOS_SHELL_SHARD-}', node shard '${KOSMOS_NODE_SHARD-}', node platform '${KOSMOS_NODE_PLATFORM-}', platform '${KOSMOS_SHELL_PLATFORM-}'). A cut always tests the whole suite (#5934): unset them and run again."; exit 1
fi
# #7100: a plain local run-tests.sh now defaults to 4 shards at once; a cut's step 3 stays one at a time. Changing
# that is the release gate's own decision, so the cut says 1 for every gate run it starts.
export KOSMOS_SHELL_PARALLEL=1
# One authenticated request to Apple with the notary key, so a bad key or an outage refuses here,
# before the bump is pushed. Step 4 can still fail at Apple after the bump (a notary outage that
# starts mid-cut, or a submission still unfinished after its two 30-minute waits), the same exposure
# the build already has.
notarize_probe_credentials || exit 1
# #6468 ask 2: step 4b signs the release manifest; every install from this release on refuses an update whose
# manifest is not signed by a key engine/manifest-verify.js pins. So the key must resolve AND be pinned, here,
# before the bump. Resolved through the secrets map (kosmos-manifest-signing), never printed. Checked against the
# checkout's pinned list; step 2b freezes the shipping tree from this same commit, and the sign step checks again.
KOSMOS_MANIFEST_KEY="$("${KOSMOS_SECRETS_MAP_BIN:-$HOME/.claude/scripts/secrets-map.sh}" path kosmos-manifest-signing 2>/dev/null)" || KOSMOS_MANIFEST_KEY=""
# KOSMOS_MANIFEST_KEY_PROBE_BIN (tests only, like KOSMOS_NOTARY_PROBE_BIN): replaces this check and says it did. Step 4b
# still signs with the resolved key, so a cut with it set cannot publish without a real one.
if [ -n "${KOSMOS_MANIFEST_KEY_PROBE_BIN:-}" ]; then
  echo "manifest-signing key PASSED THROUGH KOSMOS_MANIFEST_KEY_PROBE_BIN, NOT probed. Unset it for a real cut."
  "$KOSMOS_MANIFEST_KEY_PROBE_BIN" || exit 1
elif [ -z "$KOSMOS_MANIFEST_KEY" ] || ! node "$REPO/tools/lib/manifest-sign.js" check "$KOSMOS_MANIFEST_KEY"; then
  echo "the release manifest-signing key (secrets map target kosmos-manifest-signing) is missing or not pinned (#6468). A release cut without it would be refused by every install."; exit 1
fi
# #6468 round 7: the checkout's KEYS say what the NEXT release accepts. What decides whether this release installs is
# what the releases already out there accept: each signed manifest records its pinned_keys. So the key must be one
# that BOTH channels' currently served release pins (when that release checks signatures at all). Read from the site's
# origin/main, which is what is served.
if [ -z "${KOSMOS_MANIFEST_KEY_PROBE_BIN:-}" ]; then
  _srv_dir="$(mktemp -d)"; _srv=()
  git -C "$SITE" fetch -q origin main 2>/dev/null || { echo "could not fetch the site to read what is served (#6468)"; rm -rf "$_srv_dir"; exit 1; }
  for _ptr in latest.json latest-staging.json; do
    _pm="$(git -C "$SITE" show "origin/main:dist/$_ptr" 2>/dev/null | sed -n 's/.*"manifest"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' | head -1)" || _pm=""
    [ -n "$_pm" ] || continue
    case "$_pm" in */*|*..*) echo "the served $_ptr names an odd manifest '$_pm' (#6468)"; rm -rf "$_srv_dir"; exit 1 ;; esac
    git -C "$SITE" show "origin/main:dist/$_pm" > "$_srv_dir/$_ptr.manifest.json" 2>/dev/null \
      || { echo "the served $_ptr names $_pm, which the site does not hold (#6468)"; rm -rf "$_srv_dir"; exit 1; }
    _srv+=("$_srv_dir/$_ptr.manifest.json")
  done
  if [ "${#_srv[@]}" -gt 0 ] && ! node "$REPO/tools/lib/manifest-sign.js" check-served "$KOSMOS_MANIFEST_KEY" "${_srv[@]}"; then
    echo "the manifest-signing key is not one the releases now served accept (#6468): installs would refuse this cut. Ship a release that pins it first."; rm -rf "$_srv_dir"; exit 1
  fi
  # #6609 phase 2c: with a recovery key pinned in the checkout, installs take the release key list the site serves before
  # they check an update, so this cut's signing key must be on that list. Read from the site's origin/main, as above. A
  # list the site does not hold is left absent here and refused by check-list. Off (no recovery key): it says so and passes.
  git -C "$SITE" show "origin/main:dist/release-keys.json" > "$_srv_dir/release-keys.json" 2>/dev/null || rm -f "$_srv_dir/release-keys.json"
  git -C "$SITE" show "origin/main:dist/release-keys.json.sig" > "$_srv_dir/release-keys.json.sig" 2>/dev/null || rm -f "$_srv_dir/release-keys.json.sig"
  if ! node "$REPO/tools/lib/manifest-sign.js" check-list "$KOSMOS_MANIFEST_KEY" "$_srv_dir/release-keys.json" "$_srv_dir/release-keys.json.sig"; then
    echo "the release key list check failed (the line above says why) (#6609): installs with the recovery key check on would refuse this cut. Fix the served list first."; rm -rf "$_srv_dir"; exit 1
  fi
  rm -rf "$_srv_dir"
fi

step "== 1d. the Plus connector is current with kosmos-relay main (#3884) =="
# 0.6.95 bundled a prebuilt kosmos-tunnel from 19:00 and missed relay #145 (the #3832 HSTS
# fix), merged at 21:06: nothing compared the prebuilt with relay main. Refused here,
# before the bump, so a stale connector costs a rebuild and not a cut. The same path
# build-kosmos-bundle.sh reads at step 4. KOSMOS_ALLOW_STALE_TUNNEL=1 ships it on purpose.
# Relay main must also hold tools/build-tunnel-release.sh: without it the answer is unknown, and that is refused even
# with the override (#6628).
connector_currency_check "${KOSMOS_TUNNEL_BIN:-$HOME/work/kosmos-relay/dist/kosmos-tunnel}" \
  "${KOSMOS_RELAY_REPO:-$HOME/work/kosmos-relay}" || exit 1

step "== 1d-linux. the Linux family: cut in lockstep, with a current Linux connector (kosmos#7281) =="
# Before the bump, like 1d: a channel that already publishes a Linux pointer refuses a cut without the Linux family,
# and the Linux connector (kosmos-relay's, built by tools/build-tunnel-release-linux.sh) must be current with relay
# main by the same rule as the Mac one.
release_linux_decide "$SITE" "$CUT_CHANNEL" || exit 1
# 0.7.71 cut, 2026-10-27: the decision is CUT_LINUX from here on. Exported, the variable reached step 3's suite, and
# every test that runs a nested release.sh tried to cut the Linux family there and stopped at 1d-linux (9 reds).
unset KOSMOS_CUT_LINUX
# kosmos#7363 cut_suite helpers START (lifted verbatim between these markers by tools/test-cut-suite-env-7363.sh and
# tools/test-cut-parallel-region.sh, whose step-3 region calls them)
# Step 3's suite runs with EVERY KOSMOS_CUT_* removed, not one variable at a time per incident. They are this cut's own
# overrides (KOSMOS_CUT_CHANNEL at 0.7.25 and KOSMOS_CUT_LINUX at 0.7.71 each reached the suite, where tests that run a
# nested release.sh obeyed them and the cut aborted); the suite must test the tree, not this cut's settings. Every
# exported name with the prefix, so one added later is covered too. NOT covered: overrides without the prefix
# (KOSMOS_ALLOW_VERSION_JUMP is unset above; KOSMOS_ALLOW_STALE_TUNNEL, KOSMOS_SETUP_FLOOR_TEST, KOSMOS_TUNNEL_BIN and
# others still reach the suite, and the tests that run a nested release.sh drop them by name). ${a[@]+...}: bash 3.2.
cut_suite_env() {
  local v strip=()
  for v in $(compgen -e); do case "$v" in KOSMOS_CUT_*) strip+=(-u "$v") ;; esac; done
  env ${strip[@]+"${strip[@]}"} "$@"
}
# The same, for a subshell that runs shell functions rather than one command (step 3's isolation rerun, #2006, which
# decides whether a red suite stops the cut): unsets them in THAT subshell only; the cut's own shell keeps them. For an
# ordinary exported name: a readonly one, or one no shell can name, survives `unset` (env -u above has no such limit).
cut_suite_unset() {
  local v
  for v in $(compgen -e); do case "$v" in KOSMOS_CUT_*) unset "$v" ;; esac; done
}
# kosmos#7363 cut_suite helpers END
LINUX_TUNNEL_BIN="${KOSMOS_TUNNEL_LINUX_BIN:-$HOME/work/kosmos-relay/dist/kosmos-tunnel-linux-x86_64}"
LINUX_CONNECTOR_COMMIT=""
if [ "$CUT_LINUX" = yes ]; then
  [ "${KOSMOS_ALLOW_STALE_TUNNEL:-}" != 1 ] || echo "   NOTE: KOSMOS_ALLOW_STALE_TUNNEL=1 covers the Linux connector too"
  connector_currency_check "$LINUX_TUNNEL_BIN" "${KOSMOS_RELAY_REPO:-$HOME/work/kosmos-relay}" tools/build-tunnel-release-linux.sh || exit 1
  LINUX_CONNECTOR_COMMIT="$CONNECTOR_COMMIT"
fi

step "== 1d2. the coordinator serving traffic carries what that connector needs (#5037) =="
# Some relay changes need the coordinator deployed BEFORE a connector carrying them ships, and never
# rolled back below them (#4869, 534f36980, is the first). 1d makes the connector match relay main, so
# without this the cut would ship such a connector while the coordinator lagged. tools/coordinator-floor
# lists those commits; refused here, before the bump. KOSMOS_ALLOW_COORDINATOR_BEHIND=1 ships anyway.
coordinator_floor_check "${KOSMOS_TUNNEL_BIN:-$HOME/work/kosmos-relay/dist/kosmos-tunnel}" \
  "${KOSMOS_RELAY_REPO:-$HOME/work/kosmos-relay}" "$REPO/tools/coordinator-floor" || exit 1

step "== 1d3. the service key set this cut ships lists the live coordinator key (kosmos#7568) =="
# Cloud boxes pin the shipped set (#7561) and Macs hand it to the connector, so a set without the key the coordinator
# answers with stops every new box and every sign-in. No set ships: nothing asked. No override (tools/lib/service-keys-live.sh).
# Fingerprinted BEFORE the check: a fast-forward during it then makes the frozen set differ, and it is asked again.
_SK_PRINT="$(service_keys_fingerprint "$REPO")" || _SK_PRINT=""   # the frozen tree is asked again only if its set differs
service_keys_live_check "$REPO" || exit 1

step "== 1e. no browser-check quarantine expires at $V (#4160) =="
# A quarantine marked `until=<version>` goes red once package.json reaches it, and main's
# package.json only reaches $V at step 2's pushed bump. Checked here against $V instead, so an
# expiring quarantine refuses before the bump rather than aborting the cut after it.
# Captured once, and the assignment carries its status through `&& ||`, so `set -e` cannot end
# the script before the message below prints (review round 4).
# #9120: strip NODE_TEST_CONTEXT for this node --test child. node --test sets it in each per-file
# child, so when release.sh runs under node --test (its release-gate arms spawn it, and step 3's yarn
# test reaches those arms) step 1e's own node --test child would inherit it -- and a node --test whose
# file throws at LOAD prints nothing and EXITS 0, so step 1e read green while checking nothing (the
# masking #9104's review measured). `env -u` clears it for this invocation, so a load failure is rc 1
# and step 1e refuses. Scoped to this invocation, not unset script-wide, so every other node child
# keeps the test-process marker engine/store.js reads. A real cut runs from an ordinary shell and
# never has the var set, so this is a no-op there.
_q_out="$( cd "$REPO" && KOSMOS_QUARANTINE_AT_VERSION="$V" env -u NODE_TEST_CONTEXT node --test "$REPO/browser-checks-quarantine-guard.test.js" 2>&1 )" && _q_rc=0 || _q_rc=$?
if [ "$_q_rc" -ne 0 ]; then
  echo "a browser-check quarantine expires at $V, or a check says PASS and exits before its browser starts:"
  # The failing tests by name (a node --test ✖ line) and the problems they report, so a failure
  # for any other reason (a control, a syntax error) names itself rather than printing a pass line.
  printf '%s\n' "$_q_out" | grep -E "^✖ |says PASS|expired|print QUARANTINED|wrong place|Error|not found" | grep -v "^✖ failing tests" | head -12 || true
  echo "fix the check (see browser-checks-quarantine-guard.test.js) before cutting $V."
  exit 1
fi

step "== 1f. the site serves /setup-staging uncached (#5032) =="
# A staging cut publishes its installer as /setup-staging, which must be served like /setup (text/plain,
# Cache-Control: no-store) or an edge can hand a staging box the previous installer (the 0.5.13 wedge shape).
# Those headers live in the SITE's vercel.json, so a staging cut refuses until the site carries them. Here,
# before the bump, so a refusal leaves nothing pushed.
# Read from the site's origin/main, the tree 7b commits onto and step 8 deploys, never the local checkout (behind
# would refuse falsely; ahead or dirty would pass falsely).
if [ "$CUT_CHANNEL" = staging ]; then
  git -C "$SITE" fetch -q origin || { echo "could not fetch the site's origin to check its vercel.json"; exit 1; }
  # Captured, then matched: `git show | grep -q` can SIGPIPE-abort under pipefail once the file outgrows a pipe buffer.
  _vj="$(git -C "$SITE" show origin/main:vercel.json 2>/dev/null)" || _vj=""
  [[ "$_vj" =~ \"source\"[[:space:]]*:[[:space:]]*\"/setup-staging\" ]] || { echo "the site's origin/main vercel.json has no /setup-staging headers (no-store, text/plain): merge the site half of #5032 first"; exit 1; }
  [[ "$_vj" =~ \"source\"[[:space:]]*:[[:space:]]*\"/setup-staging\.sha256\" ]] || { echo "the site's origin/main vercel.json has no /setup-staging.sha256 headers: merge the site half of #5032 first"; exit 1; }
fi

step "== 1g. no files left in the site checkout by an earlier, aborted cut of $V (kosmos#8562) =="
# The versioned files are gitignored, and the trap below moves them out of the site (kosmos#9685) only when THIS cut wrote them and had not finished
# step 8, so they outlive a cut killed before its trap ran, and they outlived the 0.8.05 attempt of 11-13 (before
# kosmos#8494 made step 8 finish only on a served build); step 4b would then refuse two hours in. Here, before
# anything is built: a marker step 8 writes once a cut of $V is seen served, else the served host with a control
# either way, says whether those bytes were ever served. Never served: moved aside beside the site checkout, nothing
# deleted. Served or unknown: refused, with the way on. Only the families this cut builds are checked.
# Before the trap's _pair_had / _linux_pair_had are read, so a cut that then aborts still cleans up what IT wrote.
. "$REPO/tools/lib/release-leftovers.sh"
_lo_fams="arm64"; [ "$CUT_LINUX" = yes ] && _lo_fams="arm64 linux-x64"
# shellcheck disable=SC2086   # the family list is split on purpose
release_leftovers_clear "$SITE" "$V" "${HOST:-https://installkosmos.com}" $_lo_fams || { echo "nothing was built"; exit 1; }

step "== 1g-ii. every file the bundle must carry is made by a build line (kosmos#10534) =="
# The cheap half of step 4b, asked before anything is bumped or built. 0.8.53's first cut ran its suite and page
# layer for about two hours and was then refused at 4b for app/bin/kosmos-kc, a file the engine named and no build
# line made; that had been readable from two files since the pull request merged. The same check runs on every
# pull request (tools/test-bundle-names-10534.sh), so reaching a refusal here means main went red or was not read.
# Any answer but 0 refuses: 2 means the question could not be asked, which is not a pass.
# It reads this checkout, not the frozen tree (that is made at step 2b, after the bump): step 1 has already refused
# a checkout with uncommitted changes (and, where origin/main resolves, one holding commits it lacks), and the frozen
# tree is this checkout's HEAD plus the version bump, which changes no file name. One difference is left: a file git
# ignores is in this checkout and not in the frozen tree, so an ignored engine file could refuse a cut here that 4b
# would pass. That is the loud side. Nothing is written in the checkout.
_bn_out="$(bash "$REPO/tools/check-bundle-names.sh" "$REPO" 2>&1)" && _bn_rc=0 || _bn_rc=$?
printf '%s\n' "$_bn_out"
if [ "$_bn_rc" -ne 0 ]; then
  echo "the bundle this cut would build is missing a file the app needs (or the check could not run, rc $_bn_rc). Fix main before cutting $V: step 4b would refuse the same thing after the suite."
  exit 1
fi

step "== 1h. when each Claude sign-in on this machine ends, for the promote's agent gate (kosmos#10086), informational =="
# The promote's agent-online gate runs on this machine hours from now, and it held on 0.8.48, 0.8.51 and 0.8.52 because
# a Claude sign-in here had ended, a date readable days ahead. Printed here so the person cutting can act before then.
# NEVER refuses or stalls the cut (bounded, every exit swallowed), and reads ONLY in a real cut: never under CI or
# GITHUB_ACTIONS (kosmos's Actions logs are public), a node --test or run-tests.sh run, or a sandbox HOME, where it
# prints only why. Its lines stay in this terminal and the local cut log (Splinter's ruling on #10086, 12-07 21:37).
# This file is the one place outside the reader and its tests allowed to name the reader (tools.signin-dates-9977.test.js).
# The CI and test markers are checked HERE, before the lib is consulted, so a broken lib can never open the read in a
# public log (review 3; tested by the "review 3: when the skip check ..." arms, whose lib has no working check).
# Everything else runs in a subshell, because at the top level a failed `.` (a missing file, a parse error) or an unset
# variable ends the cut even inside an `if` (measured on bash 3.2). Inside `( ... ) ||`, set -e is off and whatever
# fails ends at most the subshell, which the `||` turns into one line. What keeps it CLOSED is not set -e: it is that
# the reader runs only on the check's exact answer (rc 1, nothing printed). release.sh sets no ERR trap or errtrace.
_sd_why=""
[ -z "${GITHUB_ACTIONS:-}" ] || _sd_why="GITHUB_ACTIONS is set"
[ -n "$_sd_why" ] || [ -z "${CI:-}" ] || _sd_why="CI is set"
[ -n "$_sd_why" ] || [ -z "${NODE_TEST_CONTEXT:-}" ] || _sd_why="this is a node --test run"
[ -n "$_sd_why" ] || [ -z "${KOSMOS_TEST_RUN:-}" ] || _sd_why="this is a run-tests.sh run"
if [ -n "$_sd_why" ]; then
  echo "sign-in dates: not read here ($_sd_why). They are read only in a real cut, so they never reach a CI log."
else
  (
    . "$REPO/tools/lib/cut-signin-ends.sh"
    # Read ONLY on the check's exact "real cut" answer (1, nothing printed); anything else, a crash included, skips.
    _sd_rc=0; _sd_skip="$(cut_signin_dates_skip_reason)" || _sd_rc=$?
    if [ "$_sd_rc" != 1 ] || [ -n "$_sd_skip" ]; then
      echo "sign-in dates: not read here (${_sd_skip:-the check could not say this is a real cut}). They are read only in a real cut, so they never reach a CI log."
    else
      # Without the cut's own AGENT_WORKFORCE_HOME (an empty cut-only home, above), as step 3b's browser checks run:
      # the reader lists the accounts AI Models knows from the person's real home, and the cut's home knows none.
      # --warn-days 2: the promote can come more than a day after this step.
      cut_signin_dates 90 sh -c 'unset AGENT_WORKFORCE_HOME; exec node "$@"' sh "$REPO/tools/signin-dates.js" --warn-days 2
    fi
  ) || echo "sign-in dates: not read (step 1h could not finish, rc $?). Informational only: the cut goes on."
fi

step "== 2. the version, in one place =="
node -e "
const fs=require('fs'),p='$REPO/package.json';
const j=JSON.parse(fs.readFileSync(p,'utf8'));
if(j.version!=='$V'){ j.version='$V'; fs.writeFileSync(p, JSON.stringify(j,null,2)+'\n'); console.log('   bumped to $V'); }
else console.log('   already $V');"

# 🛑 AND THE BUMP IS COMMITTED BEFORE ANYTHING IS BUILT, because otherwise THE
# GUARD IN STEP 1 IS DEFEATED BY STEP 2. It checks a clean tree, then this makes
# the tree dirty, and the bundle is stamped `<sha>-DIRTY` by
# `git describe --dirty` - which is honest and means the artifact people are
# running is not checkoutable. 0.2.11 and 0.2.12 both shipped that way, and both
# times somebody had to hash the bundle against a commit to establish that
# nothing unexpected was in it.
#
# ⚠️ THE POINT IS NOT TIDINESS. A version stamp that cannot be resolved to a
# commit means "what is this person running" is answerable only by comparison,
# which is exactly the question a release exists to make cheap.
if ! git -C "$REPO" diff --quiet -- package.json; then
  git -C "$REPO" add package.json
  # kosmos#615: put a file/area-level summary of what changed since the PRIOR release
  # into the bump commit's BODY, so a drive-by fix that rode inside another PR with no
  # card and no message line still SURFACES -- `git log --grep '<path>'` (the exact
  # instrument #615 found blind: --grep matches the whole message, but the bump body
  # was EMPTY, so an uncarded fix had nothing there to match) now finds it via its
  # file. Best-effort and NON-FATAL: it must never dirty the tree (the -DIRTY guard
  # below aborts the cut on a dirty tree) or fail the commit, so it only adds a `-m`
  # body and only when it can compute one. It writes NO file (no clean-tree risk, no
  # dist/ deploy-exposure) and stays internal to this private repo (never the tweet,
  # never the public versions.html note). The range is prior-shipped .. pre-bump HEAD:
  # the pointer (latest.json) is version-only and records no sha, so the prior version's
  # sha is derived from release.sh's own distinctive `v<ver> -- version` bump subject.
  # See tools/lib/release-diff-summary.sh and its test.
  _RDS_BODY=""
  if [ -r "$REPO/tools/lib/release-diff-summary.sh" ]; then
    # shellcheck disable=SC1090
    . "$REPO/tools/lib/release-diff-summary.sh" 2>/dev/null || true
    if command -v kosmos_release_bump_sha >/dev/null 2>&1 && command -v kosmos_release_diff_summary >/dev/null 2>&1; then
      _RDS_PREV_SHA="$(kosmos_release_bump_sha "$REPO" "$_prev" 2>/dev/null || true)"
      if [ -n "${_RDS_PREV_SHA:-}" ]; then
        _RDS_BODY="$(kosmos_release_diff_summary "$REPO" "$_RDS_PREV_SHA" HEAD 2>/dev/null || true)"
      fi
    fi
  fi
  if [ -n "$_RDS_BODY" ]; then
    git -C "$REPO" commit -q -m "v${V//./} -- version" \
      -m "Changed since $_prev (file/area-level; #615, so an uncarded drive-by fix surfaces):" \
      -m "$_RDS_BODY"
  else
    git -C "$REPO" commit -q -m "v${V//./} -- version"
  fi
  echo "   committed the bump, so the build is stamped at a real commit"
  # 🛑 AND PUSHED, BECAUSE A COMMIT THAT NEVER LEAVES IS NOT A STAMP. This
  # script committed the bump and stopped, so every release left its version
  # commit on one machine. Nothing looked wrong: the bundle carried the right
  # version, the site served it, and `verify-served.sh` passed, because every
  # check here measures the ARTIFACT and none of them asks whether the commit
  # the artifact is stamped at exists anywhere else.
  #
  # ⚠️ The whole reason for the paragraph above is that a version resolves to a
  # commit. A commit only this machine has does not resolve for anybody, so the
  # unpushed state defeats the stated purpose rather than merely being untidy.
  #
  # 📌 A failure here is REPORTED AND NOT FATAL. The release is about what the
  # site serves; being unable to reach the remote is a real thing to say and a
  # bad reason to refuse to ship. Step 9 still proves what a user receives.
  if git -C "$REPO" push -q origin HEAD 2>/dev/null; then
    echo "   pushed it, so the stamp resolves somewhere other than this machine"
  else
    # kosmos#10232: a cut from a pin behind main can NEVER push its bump to main (main has moved on), so for
    # that cut the warning below was certain and the stamp stayed on one disk until somebody pushed a tag by
    # hand (0.7.20, 0.8.50). The bump is offered to the remote under the name those hand pushes already used,
    # refs/tags/archive/<version>-app-commit. Never forced: a tag of that name on another commit is somebody's
    # record of an earlier cut of this version, and it is said, not replaced; this cut's commit then goes under
    # a second name that ends in its own first twelve characters, so a second cut of one version is kept too.
    # Each name is read back from the remote, so "kept" is what the remote answers and not what the push
    # printed. Main is left alone either way.
    # With no commit id nothing is pushed at all: an empty source in a refspec DELETES the name on the remote.
    # The read asks for the tag and for what it points at (the ^{} line, which sorts last and is there only for
    # an annotated tag), so an annotated tag is compared by its commit.
    # A tag is somewhere the commit can be fetched from. It is NOT a statement of what shipped: a cut that
    # stopped after this step leaves one too, and only the release's signed manifest names the commit.
    _BUMP_SHA="$(git -C "$REPO" rev-parse HEAD 2>/dev/null || true)"
    _BUMP_KEPT=""; _BUMP_OTHER=""
    if [ -n "$_BUMP_SHA" ]; then
      for _BUMP_TAG in "refs/tags/archive/$V-app-commit" "refs/tags/archive/$V-app-commit-${_BUMP_SHA:0:12}"; do
        git -C "$REPO" push -q origin "$_BUMP_SHA:$_BUMP_TAG" 2>/dev/null || true
        _BUMP_THERE="$(git -C "$REPO" ls-remote origin "$_BUMP_TAG" "$_BUMP_TAG^{}" 2>/dev/null | tail -n 1 | cut -f1 || true)"   # a failed read is an empty answer (pipefail), which is the old warning
        if [ "$_BUMP_THERE" = "$_BUMP_SHA" ]; then _BUMP_KEPT="${_BUMP_TAG#refs/tags/}"; break; fi
        [ "$_BUMP_TAG" != "refs/tags/archive/$V-app-commit" ] || _BUMP_OTHER="$_BUMP_THERE"   # only the first name's holder is ever named
      done
    fi
    if [ -n "$_BUMP_KEPT" ]; then
      echo "   ⚠️  COULD NOT PUSH THE BUMP TO MAIN. It is kept on the remote as the tag"
      echo "      $_BUMP_KEPT ($_BUMP_SHA), so the stamp resolves there."
      [ -z "$_BUMP_OTHER" ] || echo "      The tag archive/$V-app-commit names an earlier commit of this version ($_BUMP_OTHER) and was left as it is: THIS cut's commit is the one under the longer name."
      [ -z "$_BUMP_OTHER" ] || echo "      Anyone told to fetch archive/$V-app-commit (the Windows signer is) gets that earlier commit: give them the longer name."
      echo "      Main does NOT hold this release's commit. A cut from a commit behind main"
      echo "      never can put it there; any other cut should still get it onto main."
      echo "      This machine's main still holds the commit, so the next cut here refuses"
      echo "      (step 1, a diverged main) until main is put back on origin/main."
    else
      echo "   ⚠️  COULD NOT PUSH THE BUMP. The release continues, and the version"
      echo "      stamp resolves to a commit only this machine has until you do."
      [ -z "$_BUMP_OTHER" ] || echo "      The remote's tag archive/$V-app-commit names another commit ($_BUMP_OTHER); it was left as it is."
    fi
  fi
fi
[ -z "$(git -C "$REPO" status --porcelain)" ] || {
  echo "the tree is dirty after the bump; the bundle would ship as -DIRTY"; exit 1; }
# ⚠️ CAPTURED HERE, the instant the tree is known clean, so the frozen sha is
# HEAD-with-the-bump and everything downstream (tested == built == served ==
# named) keys off this one value. It is HEAD, not literally the bump commit:
# a fast-forward pull between the bump and this line would fold other agents'
# commits in, and that is fine -- the bump cannot be lost (a failed push
# leaves the pull non-ff, so HEAD never moves past the local bump), and the
# invariant holds whatever HEAD is. Reading it INSIDE 2b, later, was the only
# real hazard: a pull there could move the tree after some steps had run.
SHA="$(git -C "$REPO" rev-parse HEAD)"

step "== 2b. the tree that ships, frozen at one sha (#597) =="
# 🛑 FROM HERE ON, $REPO IS A DETACHED WORKTREE AT THE BUMP SHA, NOT THE
# SHARED CHECKOUT. The checkout this script lives in is pulled by every agent
# on the Mac; on 2026-08-24 two cuts in a row were fast-forwarded mid-run, so
# the suite and the page gate ran on one sha and the bundle shipped another.
# Steps 3 through 6 (3c's pkg build and 4b's install gate included) run in the frozen tree, and so does step 9:
# verify-served.sh reads $REPO/install/setup.sh and $REPO/package.json, and
# its baked-in default REPO is the shared checkout, so the REPO="$REPO" pass
# below is load-bearing, not redundant. Step 9b compares what is SERVED
# against the frozen tree; only step 10 (the board on this Mac runs from the
# shared checkout) goes back to MAIN_REPO. The worktree is removed on every exit.
. "$REPO/tools/lib/release-freeze.sh"
MAIN_REPO="$REPO"
BUILD_ROOT="$(mktemp -d "${TMPDIR:-/tmp}/kosmos-release.XXXXXX")" || { echo "no temp dir for the frozen tree"; exit 1; }
BUILD="$(release_freeze "$MAIN_REPO" "$SHA" "$BUILD_ROOT")" || { rm -rf "$BUILD_ROOT"; echo "could not freeze the tree at $SHA"; exit 1; }
# The versioned pair's presence BEFORE this cut, so a failure removes only what
# this cut created (a pair from an earlier, served cut is not ours to touch).
_pair_had=0; [ -f "$SITE/dist/kosmos-$V-arm64.tar.gz" ] && _pair_had=1
# kosmos#7281 review 1 (W3): the Linux pair's own record, so an aborted re-cut never removes a served Linux tarball on
# the strength of a missing Mac one.
_linux_pair_had=0; [ -f "$SITE/dist/kosmos-$V-linux-x64.tar.gz" ] && _linux_pair_had=1
# #1548: whether the UNVERSIONED pointer (kosmos-arm64.tar.gz) existed before this
# cut. Unlike the versioned pair, the pointer is overwritten just before the deploy and
# must keep pointing at the SERVED version, so a failure restores the pre-cut copy
# (backed up under BUILD_ROOT, not in the site checkout, just before the overwrite)
# rather than removing it.
# had_ptr=0 means a fresh site clone: then the pointer this cut created is removed.
_ptr_had=0; [ -f "$SITE/dist/kosmos-arm64.tar.gz" ] && _ptr_had=1
# #2036: whether the STAGING pointer existed before this cut. A staging cut writes
# dist/latest-staging.json just before the deploy; on an abort before step 8, restore the
# prior committed staging pointer if it was tracked, or remove it if THIS cut created it
# (_staging_ptr_had=0), mirroring the _ptr_had handling above. A prod-channel cut never
# writes it, so this stays 0 and the restore arm is a no-op.
_staging_ptr_had=0; [ -f "$SITE/dist/latest-staging.json" ] && _staging_ptr_had=1
DEPLOYED=0
# On any exit before step 8 finished, the site checkout stops claiming $V
# (#609 review, Splinter 23:05: a failed cut left latest.json and setup.sha256
# uncommitted at the new version, and the pair that made cut 5 refuse).
# kosmos#10252: the LAST line of a finished cut says whether what it shipped shows a What's New window, read from the
# frozen tree before it is thawed, after cut_record_done's wall-time lines. Whoever gives the promote its go reads it.
trap '_rc=$?; [ "$_rc" != 0 ] || [ "${_REL_FINISHED:-0}" = 1 ] || { _rc=1; echo "release: the cut stopped before finishing; the cause is above. Treat the cut as FAILED (kosmos#6831)" >&2 || true; }; cut_record_done "$_rc"; [ "$_rc" != 0 ] || kosmos_whats_new_last_line "$BUILD" "$V" || true; command -v kosmos_release_machine >/dev/null 2>&1 && kosmos_release_machine || true; [ "$DEPLOYED" = 1 ] || release_site_restore "$SITE" "$V" "$_pair_had" "$_ptr_had" "$BUILD_ROOT" "$_staging_ptr_had" "$_linux_pair_had"; release_thaw "$MAIN_REPO" "$BUILD"; rm -rf "$BUILD_ROOT"; [ "$_rc" = 0 ] || exit "$_rc"' EXIT
REPO="$BUILD"
release_freeze_notice "$SHA" "$BUILD" "$V" "$CUT_CHANNEL"
# kosmos#6149: the installer this cut publishes is the FROZEN tree's. Step 1a-floor checked the checkout's copy, and the
# shared checkout can be fast-forwarded between step 1 and the sha capture (see above), so check it here too, after
# the freeze and before the build and the site push.
# Step 2's version-bump push comes BEFORE this (the freeze follows it): a refusal here, after a fast-forward brought
# in an installer without the marker, leaves the bump on origin (a stated limit).
kosmos_setup_floor_installer_ok "the frozen install/setup.sh this cut publishes" "$BUILD/install/setup.sh" || exit 1
# kosmos#7568: the same for the service key set step 1d3 checked in the checkout: a fast-forward can bring in a set, or
# change one, after 1d3. Asked again of the FROZEN tree when its set differs, with the same stated limit (the bump is
# already pushed).
service_keys_live_recheck "$BUILD" "$_SK_PRINT" || { echo "release: the version bump to $V is already committed (and pushed, unless step 2 said it could not be); fix the set in the tree and cut again." >&2; exit 1; }
step "== 2b-ii. the What's new highlights, again, in the tree that ships (#3955) =="
# The shared checkout can move between step 1 and the freeze (two cuts in a row were fast-forwarded
# mid-run on 2026-08-24, per step 2b), so the file 1b-ii read is checked again as FROZEN. A refusal here
# leaves the bump already pushed, as a step 7 versions-entry refusal would; it means the file changed
# under the cut, which is worth stopping for.
if [ "${KOSMOS_CUT_NO_WHATS_NEW:-}" != "1" ]; then
  node "$BUILD/tools/whats-new-check.js" "$V" "$BUILD/web/whats-new.json" --platform=mac || exit 1
  # kosmos#7617: and still what the frozen pool builds (a pool item merged without its rebuilt list in that window).
  _whats_new_fresh_check "$BUILD" note || { echo "release: the version bump to $V is already committed (and pushed, unless step 2 said it could not be); rebuild the list on main and cut again." >&2; exit 1; }
else
  whats_new_optout_note "$BUILD"   # round 12: what actually ships is said again, from the frozen tree
fi

# #2017: do not run the gated steps (the suite here AND the browser layer at 3b)
# into a box some OTHER heavy job is saturating. #1962 reserves the box against
# agent SUITES but not arbitrary background load, and a gate on a loaded box
# false-reds (an isolation-rerun, #2006, still runs inside the same starved box).
# Wait for a quiet box HERE, at the ENTRY to the gated phase: a quiet box plus the
# held reservation covers both step 3 and 3b, and this is where the leftover load
# that starved the 0.6.25 cut (#1988's mktemp loops; #2018) is present -- from the
# start. On a persistent-saturation timeout, gate_or_abort stops with the LOAD
# named, never a phantom test-red. NOT re-checked before 3b on purpose: the 1-min
# load there is still inflated by this suite's own just-finished processes, so a
# second wait would stall on the cut's own residual rather than external load.
kosmos_gate_or_abort "the gated steps (the suite and the headless page layer)" || exit 1
# #2760 P1: overlap the node suite (step 3) with the headless render checks (step
# 3b) when the box has spare cycles, running the suite at LOW priority so the
# render checks keep scheduling priority and their flake-rate stays near-serial.
# The two steps are logically independent (the suite needs no browser; the render
# checks need no suite) and both run on the already-frozen tree, so overlapping
# them hides the ~277s suite inside the ~949s render window (the measured
# bottleneck, #2760). DEFAULT SERIAL, OPT-IN via KOSMOS_CUT_PARALLEL=1: with the
# flag unset -- the default, always, until the render flake-rate has been measured
# under the overlap -- the cut takes the current serial path and this feature
# changes NO real cut. The decision lives in tools/lib/cut-load-guard.sh
# (kosmos_cut_parallel_ok) so it is unit-tested, and is read HERE, right after the
# entry gate above waited for a quiet box, so the load it reads is of a known-quiet
# box.
# 🛑 BOTH GATES STILL RUN AND STILL ABORT ON RED IN BOTH MODES. Only the two RUN
# commands move; the suite analysis (#2006) and the page analysis below are
# unchanged and run in the same order (suite first, then page). In parallel mode
# the #2006 isolation-rerun -- if the concurrently-run suite reds -- runs AFTER
# both the foreground render and the backgrounded suite finish (a quiet box), so
# its guarantee (contention makes false reds, never false greens) holds exactly as
# in serial mode.
# >>> #2760-P1 gated-steps region START (extracted verbatim by tools/test-cut-parallel-region.sh, which drives it under stubs to prove a red suite or red page still aborts in BOTH modes) >>>
# (kosmos#7363: it calls cut_suite_env and cut_suite_unset, defined above between the cut_suite helpers markers.)
_cut_parallel=0
if kosmos_cut_parallel_ok; then _cut_parallel=1; fi
if [ "$_cut_parallel" = 1 ]; then
  step "== 3+3b. the suite (nice, overlapped) and the page layer, headless (#2760 P1) =="
  echo "   #2760 P1: KOSMOS_CUT_PARALLEL=1 and the box has spare cycles -- running the node suite at low priority (nice) CONCURRENTLY with the render checks, which keep scheduling priority. Both gates still run and still abort on red below."
  _suite_log="$(mktemp)"
  _suite_exit=0
  # kosmos#10327: by name under TMPDIR (a bare mktemp ignores TMPDIR on a Mac), so the step's test can stand a folder
  # where the watch's stop file goes. Same name family and, with TMPDIR unset or the default, the same place as before.
  _page_log="$(mktemp "${TMPDIR:-/tmp}/tmp.XXXXXXXXXX")"
  _page_exit=0
  # The node suite, backgrounded at the lowest user priority. A `( ... ) &` job
  # never trips errexit; its exit is reaped by `wait` below. nice -n 19 means the
  # foreground render checks always win the scheduler, so their timing -- and thus
  # their flake-rate -- stays near-serial.
  # kosmos#9703: KOSMOS_TEST_FAILURES_REPORT makes run-tests.sh also write which files failed, from node's reporter
  # events, beside the log; the isolation rerun reads that, not the spec wording. Given to this command only.
  ( cd "$REPO" && cut_suite_env KOSMOS_TEST_FAILURES_REPORT="$_suite_log.failures.json" nice -n 19 yarn test >"$_suite_log" 2>&1 ) &   # #7363
  _suite_bg_pid=$!
  # The render checks, foreground at NORMAL priority: the SAME command, env
  # exclusion (#2724) and strict version pin (#1708) as the serial step 3b below.
  # kosmos#10327: while both run, say a page check that has failed for good as soon as the runner writes it. The
  # suite beside it takes about two hours, and until this the cut said nothing of a red page layer before then.
  _page_watch_stop="$_page_log.watch-stop"
  # It also posts each one to Fleet Releases through this computer's kosmos (posts nothing where there is none, as
  # under a test's own HOME). KOSMOS_PAGE_RED_NOTICE set, even empty, replaces that.
  KOSMOS_PAGE_RED_NOTICE="${KOSMOS_PAGE_RED_NOTICE-$HOME/.local/share/kosmos/bin/kosmos notice --from page-red-watch --stdin fleetreleases}" \
    kosmos_page_red_watch "$_page_log" "$V" "$_page_watch_stop" "${KOSMOS_CUT_PAGE_WATCH_SECS:-20}" &
  _page_watch_pid=$!
  ( cd "$REPO" && env -u AGENT_WORKFORCE_HOME -u KOSMOS_BC_SEED_HOME KOSMOS_IGNORE_MACHINE_CLAIM=1 KOSMOS_PW_STRICT_VERSION=1 bash tools/browser-checks.sh >"$_page_log" 2>&1 ) || _page_exit=$?   # #1398: the cut owns the box; its page layer is never refused by the claim
  # kosmos#10327: its last read, then gone. A stop file that cannot be written must neither end the cut here (the
  # suite is still running behind it and nothing would reap it) nor leave the wait below without an end, so the
  # watch is then ended by its pid.
  { : > "$_page_watch_stop"; } 2>/dev/null || kill "$_page_watch_pid" 2>/dev/null || true
  wait "$_page_watch_pid" 2>/dev/null || true
  rm -f "$_page_watch_stop" 2>/dev/null || true
  # Reap the backgrounded suite; `|| _suite_exit=$?` captures its exit without
  # tripping errexit, exactly as the serial `( ... ) || _suite_exit=$?` does.
  wait "$_suite_bg_pid" || _suite_exit=$?
fi
if [ "$_cut_parallel" != 1 ]; then
step "== 3. the whole suite, on the tree that ships =="
# 🔑 WHY THE CUT RUNS THE WHOLE SUITE ON MAIN ITSELF, and does not trust the green
# PR checks of what it bundles (kosmos#1934). A green PR check is a statement about
# that BRANCH, measured against its own merge base -- NOT about the trunk it is
# landing on. In #1934 a red `engine.reachable.test.js` sat on main under four
# merges, every one with an honestly green PR check, because each ran against a base
# that predated the red seam. The trunk moves independently of any branch, so the
# only place that can vouch for the trunk is a run OF the trunk: this step, `yarn
# test` on `main` at cut time. That is also why `yarn test` (tools/run-tests.sh) now
# carries a coverage assertion that refuses to run a subset -- a cut that gated on a
# fraction of the suite would be a green that never looked at the red file.
# ⚠️ CORRECTED CLAIM: the old `yarn test | grep` gate DID refuse a red
# suite (pipefail makes the pipeline's status yarn's, and errexit
# stops the script), measured by the PM against my first reading of it,
# which said otherwise from the shape alone. What the old gate did
# wrong was refuse SILENTLY, with the reason invisible. This form
# captures the exit before errexit can eat it, prints the suite's own
# summary lines, and names the log a red run's detail lives in.
_suite_log="$(mktemp)"
_suite_exit=0
# kosmos#9703: as in the parallel arm above, the suite also writes its failing files beside the log for the rerun guard.
( cd "$REPO" && cut_suite_env KOSMOS_TEST_FAILURES_REPORT="$_suite_log.failures.json" yarn test >"$_suite_log" 2>&1 ) || _suite_exit=$?   # #7363
fi
grep -E '^ℹ (tests|pass|fail)' "$_suite_log" || true
# kosmos#9878: and the shell part's own count beside it, on both arms (they meet here), so whether test:shell ran and
# passed is read from a line, not reasoned from the source. It reports only; the exit and the rerun below decide.
_shell_line="$(kosmos_shell_tally "$_suite_log" "$REPO")" || true
printf '%s\n' "$_shell_line"
# yarn test stops before test:shell when the node part is red (or the run could not start), so "did not start" after a
# non-zero exit says so (126/127 has its own line just below). A shell part that started and did not finish, or was RED or short, stands as it is.
case "$_shell_line" in
  "shell part: did not start:"*) [ "$_suite_exit" -eq 0 ] || [ "$_suite_exit" -eq 126 ] || [ "$_suite_exit" -eq 127 ] || echo "  (the suite exited $_suite_exit before test:shell started: a red node part, or a run that could not start, stops the suite there; the rerun below decides)" ;;
esac
# 📌 AN AUDIT TRAIL, NOT A GUARD (Splinter, 2026-08-25 05:30; the guard reading
# was withdrawn: this step cannot be skipped, it refuses a red on its own).
# One line per cut naming the frozen sha and the exit, appended BEFORE the
# refusal, because a red cut otherwise leaves only a temp log that is
# cleaned up: the reds were the least-recorded events in the pipeline. A
# green is a fact about one sha and expires on the next merge; the record
# says which. At many small cuts a day, "which sha did we ship and was it
# green" lives in one file rather than in chat.
mkdir -p "$HOME/.claude/logs" 2>/dev/null || true
printf '%s version=%s frozen_sha=%s suite_exit=%s\n' "$(date -u +%FT%TZ)" "$V" "$(git -C "$REPO" rev-parse --short HEAD 2>/dev/null || echo unknown)" "$_suite_exit" >> "$HOME/.claude/logs/cut-suite-runs.log" 2>/dev/null || true
# ⚠️ 126/127 IS NOT A RED SUITE. It means the suite could not be run at all
# (yarn or node missing or not executable), and saying "red" about it sends
# the person to read assertions that never ran (#785, three flavours of this
# in one day). Refuse either way, with the true sentence.
if [ "$_suite_exit" -eq 126 ] || [ "$_suite_exit" -eq 127 ]; then echo "the suite COULD NOT RUN (exit $_suite_exit: yarn, node or a program a shell test calls is missing or not executable); this is not a failing test. Full output: $_suite_log"; exit 1; fi
if [ "$_suite_exit" -ne 0 ]; then
  echo "the suite is red (exit $_suite_exit); full output: $_suite_log"
  # kosmos#9785: the failing files, from the failures report the suite already writes, so the cut log names them.
  _suite_failed="$(kosmos_failures_report_read "$_suite_log" "$REPO")" || true
  case "$_suite_failed" in
    "ok 0"|"ok 0"$'\n'*)
      # No file named. Not proof node passed (cut-rerun-guard.sh: node can exit red naming no test, and then the
      # later stages never ran), so the line names all three places rather than guessing one.
      echo "no failing test file was named: the red is node's own exit (no test named), a later stage of the suite, or a leak guard (leak guards: $(kosmos_red_gates_read "$_suite_log")); see the full output (the isolation rerun below decides whether it stops the cut)" ;;
    "ok "*) _suite_first="${_suite_failed%%$'\n'*}"
            echo "failing tests: ${_suite_first#ok }, in these files (from the suite's failures report; the isolation rerun below decides whether they stop the cut):"
            # Not "FAILED": the isolation rerun can still dismiss these, and a scan for FAILED must not count them.
            printf '%s\n' "$_suite_failed" | sed -n '2,$p' | sed 's/^/  failing in the first pass  /' ;;
    *) echo "which test files failed cannot be read: ${_suite_failed#bad } (the isolation rerun below decides whether the red stops the cut)" ;;
  esac
  # #2006: a cut runs the suite under the load the cut itself creates, so a
  # load-sensitive concurrency test can red a release for a reason unrelated to
  # the change. Before aborting, apply run-tests.sh:190's own discriminator
  # AUTOMATICALLY. Two red shapes: a failing NODE test file (rerun each FAILING
  # FILE alone) and a fail-0 red that is NOT an isolable node file (node's tally is
  # 0 -- a post-node stage red, most often the browser-run-guard SHELL tests going
  # red under an unrelated agent's live page layer, the most contention-sensitive
  # tests in the suite; but a 0 tally is not proof node passed, so re-run the WHOLE
  # `yarn test` gate alone, which reproduces a real red in any stage, #2006 post-node
  # extension). Either way: green alone was starvation, not the change (contention
  # makes false reds, never false greens); a red that stays red alone, or a failure
  # that cannot be isolated, is real and aborts. When the node files are dismissed,
  # the shell part (which node's red kept from running) then runs once, and the cut
  # goes on only on its green (kosmos#9713).
  # SCOPE: this guards the step-3 suite (`yarn test`: the node suite AND the shell
  # stage). It does NOT cover step 3b, the headless browser checks below (a
  # separate runner), and it does NOT shed EXTERNAL box load: a heavy background
  # job saturating the box starves the alone-rerun too, so this aborts (safe) but
  # the cut still stalls. That load-shedding fix, for both runners, is carded as
  # #2017.
  # `if VAR=$(...)` captures the verdict's exit WITHOUT tripping errexit and
  # WITHOUT a pipe -- a pipe would let a downstream exit mask the verdict's.
  echo "--- #2006: re-running the failing file(s) / the whole gate in isolation before deciding (if node files are dismissed, the shell part then runs, up to a suite's length, and once more if it is red with clean leak guards, #10331; its output grows in $_suite_log.shell-part.log, #9713) ---"
  # kosmos#9713: the rerun can now add a shell part of up to a suite's length, after a step that may already have used
  # much of its #5134 renewals (3+3b runs as one step in a parallel cut). Give this stretch its own renewals, taking
  # back only a claim that is still ours (see _cut_renew_restart_if_ours).
  _cut_renew_restart_if_ours || true
  if _rr_out="$(cut_suite_unset; kosmos_isolation_rerun_verdict "$_suite_log" "$REPO" 2>&1)"; then _rr_rc=0; else _rr_rc=$?; fi   # #7363
  printf '%s\n' "$_rr_out"
  if [ "$_rr_rc" -eq 0 ]; then _rr_word=contention_dismissed; else _rr_word=real_red; fi
  _rr_route="$(kosmos_isolation_rerun_route "$_rr_out" "$_rr_rc")" || _rr_route=other   # kosmos#9713
  {
    printf '%s\n' "$_rr_out"
    printf '%s version=%s isolation_rerun=%s suite_exit=%s route=%s\n' "$(date -u +%FT%TZ)" "$V" "$_rr_word" "$_suite_exit" "$_rr_route"
  } >> "$HOME/.claude/logs/cut-suite-runs.log" 2>/dev/null || true
  if [ "$_rr_rc" -ne 0 ]; then
    echo "the suite is genuinely red: a failing file (or the whole gate) stayed red when re-run alone, the shell part, run after the node files were dismissed, was red twice, red with a leak or with a leak record that could not be read, or never started (#9713, #10331; its output, if it ran: $_suite_log.shell-part.log), or the failure could not be isolated. Aborting the cut. Full output: $_suite_log"
    exit 1
  fi
  # kosmos#9878: when the shell part ran here for the first time (#9713), its count is in its own log; read its last
  # attempt, the one the verdict above rests on.
  if [ -s "$_suite_log.shell-part.log" ]; then
    if awk '/^=== shell part, attempt /{n=0} {l[++n]=$0} END{for(i=1;i<=n;i++) print l[i]}' "$_suite_log.shell-part.log" > "$_suite_log.shell-last.log" 2>/dev/null; then
      # Labelled: this is the rerun's run of the shell part, which can differ from the first run's line above.
      _shell_line="$(kosmos_shell_tally "$_suite_log.shell-last.log" "$REPO")" || true
      printf '(isolation rerun) %s\n' "$_shell_line"
    else
      echo "(isolation rerun) shell part: its log could not be read"
    fi
    rm -f "$_suite_log.shell-last.log"
  else
    # The whole-gate route (cut-rerun-guard.sh) keeps no output, so there is no count to read; say what it does show.
    case "$_rr_out" in *"whole suite: PASSED alone"*) echo "(isolation rerun) shell part: no count from the whole-suite rerun (it keeps no output); its exit 0 covers test:shell with the node part" ;; esac
  fi
  echo "the suite red was CONTENTION, not the change: every failing file passed alone and the shell part was then green (#9713), or the whole gate passed alone. Continuing the cut (#2006)."
fi
rm -f "$_suite_log" "$_suite_log.failures.json" "$_suite_log.shell-part.log"
rm -f "$_suite_log.failures.json.gates"   # kosmos#9708: the leak guards' record

if [ "$_cut_parallel" != 1 ]; then
step "== 3b. the page layer, headless (#39) =="
# ⚠️ THE PAGE IS PART OF WHAT SHIPS, and `node --test` cannot see it: round
# 16 of the project-chat review put 18 page mutations through the whole
# suite and 16 survived. The browser checks CAN see it and now gate the
# release the same way the suite does: exit code, printed reason, named
# log. The harness fails LOUD when no Playwright is on the machine
# (KOSMOS_SKIP_BROWSER_CHECKS=1 is the explicit, printed opt-out), so a
# release machine without a browser says so rather than shipping an
# unchecked page.
_page_log="$(mktemp)"
_page_exit=0
# ENFORCE the Playwright version pin in the cut (#1708): the gate WARNS by
# default (a developer running it by hand should not be hard-blocked over
# drift), but a RELEASE must not ship a page-gate result rendered by a runtime
# that has drifted off tools/provision-pw.sh's pin. A drifted build changes what
# the checks see, so a green from it is a lie. KOSMOS_PW_STRICT_VERSION=1 turns
# drift -- and an unverifiable version, which is not verified-pinned -- into a
# hard stop: the gate exits 2 and the red-gate check below fails the cut.
# Recover by re-provisioning: bash tools/provision-pw.sh.
# 🛑 STEP 3b DELIBERATELY DOES NOT INHERIT THE CUT HOME (#2724), and this line is the
# exclusion. `env -u` drops it for this gate only, so the page layer runs exactly as it
# did before that change.
#
# (kosmos#4909: every board browser-checks.sh boots now names its own home; the history below
# is why the cut also removes AGENT_WORKFORCE_HOME, and it removes KOSMOS_BC_SEED_HOME so a cut is
# never a seeded run.)
# WHY, measured rather than assumed: `AGENT_WORKFORCE_HOME=` appears at exactly two
# places in tools/browser-checks.sh (the sb4 board, and the #1573 site that runs twice),
# so THREE boards set it and SIX do not. (An earlier version of this comment said "seven
# of nine", which was a bad count off a sloppy parse; the direction of the argument is
# unchanged, the number was simply wrong.) Those six resolve the operator's home, and on
# this box an empty home takes `accounts.list()` from 5 to 0, `openaiaccounts.list()`
# from 1 to 0, and `runners.resolveBin('claude').present` from true to FALSE, so the
# product also stops believing the Claude CLI is installed. engine/create.js refuses a
# Claude create outright when there is no default account.
# That would change the behaviour of roughly 25 checks, and the page gate aborts the cut
# on any red.
#
# (Everything from the count above to the end of this block is the pre-#4909 history; since kosmos#4909 every board
# browser-checks.sh boots names its own home, so the exclusion now only keeps the cut home out of the page layer.)
# ⚠️ SO THE CLASS THIS CARD IS ABOUT IS STILL OPEN HERE. It is excluded because it is
# UNMEASURED, not because it is clean: the gate needs a real browser, which this change's
# author could not run. Closing it means giving those boards their own sandbox home with
# a seeded account, the same shape server.projects.test.js already uses, and then RUNNING
# the page gate. Carded rather than done, and named here so the exclusion cannot be
# mistaken for coverage.
( cd "$REPO" && env -u AGENT_WORKFORCE_HOME -u KOSMOS_BC_SEED_HOME KOSMOS_IGNORE_MACHINE_CLAIM=1 KOSMOS_PW_STRICT_VERSION=1 bash tools/browser-checks.sh >"$_page_log" 2>&1 ) || _page_exit=$?   # #1398: the cut owns the box; its page layer is never refused by the claim
fi
# #4160: QUARANTINED lines too, so a cut refused for a quarantine says so here.
# kosmos#9785: and the runner's 🛑 refusals (no Playwright, a drifted pin, an engine that cannot launch), which stop it
# before any check runs, so a red that is a refusal says so in the cut log.
grep -E '^PASS |^FAIL |^COULD NOT RUN|^‼️|^🛑|^QUARANTINED|^quarantined|retried:|all page|every page check' "$_page_log" || true
if [ "$_page_exit" -eq 126 ] || [ "$_page_exit" -eq 127 ]; then echo "the page gate COULD NOT RUN (exit $_page_exit: bash, node or a program it needs is missing or not executable); this is not a red check. Full output: $_page_log"; exit 1; fi
if [ "$_page_exit" -ne 0 ]; then
  # kosmos#9785: name every failed check here, from the runner's own list, so nobody counts them by searching the full
  # output (which is on this machine only). A red run whose list cannot be read says so, never "none".
  _page_rc=0; _page_failed="$(kosmos_page_failed_list "$_page_log" 2>"$_page_log.why")" || _page_rc=$?
  if [ "$_page_rc" -eq 0 ]; then
    echo "the page checks are red (exit $_page_exit): $(printf '%s\n' "$_page_failed" | grep -c .) failed, from the runner's FAILED-LIST:"
    # "red", not FAILED: the runner's own FAIL lines are echoed above, and a scan for FAIL must not count one twice.
    printf '%s\n' "$_page_failed" | sed 's/^/  red  /'
  else
    # The reader's own reason, not a guessed cause: a refusal to start, a run cut short and a changed summary all
    # land here, and the 🛑 lines above say which. Exit 1 (its last summary is a pass) on a red exit lands here too.
    _page_why="$(cat "$_page_log.why" 2>/dev/null)" || _page_why="page-failed-list: no reason recorded"
    [ "$_page_rc" -eq 1 ] && _page_why="page-failed-list: the runner's last summary says every check passed, yet it exited $_page_exit"
    echo "the page checks are red (exit $_page_exit), and WHICH checks failed cannot be read (${_page_why#page-failed-list: }). Any 🛑 lines above say why the runner stopped; do not count failures from the full output by a phrase."
  fi
  rm -f "$_page_log.why"
  echo "full output: $_page_log"
  exit 1
fi
rm -f "$_page_log"
# <<< #2760-P1 gated-steps region END <<<

step "== 3c. the installer .pkg, rebuilt and published only when its inputs changed (#555, #638 B) =="
# 🛑 THE DOWNLOAD BUTTON SERVES THIS FILE AND NO RELEASE STEP EVER TOUCHED IT.
# Baron built and hand-copied the first Kosmos.pkg (2026-08-24); every
# installer fix after that reached nobody until someone remembered, and the
# same afternoon a hand republish went live beside the previous build's
# .sha256. This step is the remembering. It is NOT a rebuild every cut: the pkg is payload-free
# (a postinstall that runs the served /setup), so it changes only when its
# INPUTS change (pkg-scripts, pkg-resources, the build script (which carries the identifier), the
# signing identity, and the release check in install/pkg-verify; tools/lib/pkg-inputs.sh is the one definition). A rebuild
# costs a sign + notarise round trip, minutes, and only when one of those
# moved. It sits BEFORE step 4 on purpose: step 4 copies the cache-immutable
# versioned tarball into the site dist, and a notarisation flake after that
# would make the re-run refuse at the versioned name and cost a version bump.
# Here a flake aborts a cut nothing has been copied for, and a successful
# build leaves the triple in the site's working tree, so a later abort (the
# versions page, say) costs nothing on the re-run: 3c finds it current.
# ⚠️ AND IF THERE IS NO RE-RUN: the triple sits in the site's working tree,
# built from the pushed bump sha (not stale), and the next site deploy by
# anyone publishes it with no 9c behind it. verify-served.sh is the check
# that then applies; run it after any site deploy that follows an abandoned
# cut.
# ⚠️ NOT COMMITTED, CARRIED BY NAME: the site gitignores dist/*.pkg,
# dist/*.pkg.sha256 and dist/*.pkg.inputs (build output), so the triple has
# no commit behind it; step 8's export carries it as a named artifact class
# (tools/lib/site-deploy.sh), which is how #649's working-tree accident became
# a decision. Step 9c and verify-served.sh check what is actually served, and
# this step says out loud whether it published, so a stale pkg is a red line,
# never a quiet skip.
. "$REPO/tools/lib/pkg-inputs.sh"
# The upload filter must carry the triple, or 9c reds after a ten-minute wait
# for a reason a read can give now, BEFORE any sign + notarise minutes are
# spent (it depends on nothing the build produces). Evaluated by git on the filter's own
# patterns (the same semantics Vercel applies), and a MISSING filter is a
# refusal: without one Vercel falls back to the site's .gitignore, which
# excludes dist/*.pkg, which is the exact hole the site's .gitignore warns of.
# The COMMITTED filter, because the deploy ships the export of HEAD (#649),
# not the working tree: an uncommitted edit to .vercelignore is not what the
# deploy applies, so it is not what this guard may vouch for.
_vi_tmp="$(mktemp "$BUILD_ROOT/vercelignore.XXXXXX")"
if git -C "$SITE" show HEAD:.vercelignore > "$_vi_tmp" 2>/dev/null; then :; else rm -f "$_vi_tmp"; _vi_tmp="$BUILD_ROOT/no-such-vercelignore"; fi
set +e; _pkg_dropped="$(pkg_upload_filter_excludes "$_vi_tmp")"; _pkg_frc=$?; set -e
if [ "$_pkg_frc" = 1 ]; then
  echo "no committed .vercelignore at the site's HEAD (the export ships the committed one); Vercel would fall back to .gitignore and drop dist/Kosmos.pkg from the upload"; exit 1
elif [ "$_pkg_frc" != 0 ]; then
  echo "could not evaluate the site's .vercelignore (rc=$_pkg_frc); refusing to assume the deploy carries the pkg"; exit 1
elif [ -n "$_pkg_dropped" ]; then
  echo "the site's .vercelignore excludes $_pkg_dropped; the deploy would not carry the pkg triple"; exit 1
fi
echo "   .vercelignore carries the Kosmos.pkg and Kosmos-staging.pkg triples (evaluated by git)"
_pkg_want="$(pkg_input_sha "$REPO")" || { echo "could not compute the pkg input sha from the frozen tree"; exit 1; }
# ⚠️ THE VERDICT IS THE EXIT CODE (0 needed, 2 current), read under set +e so
# an ERROR inside the decision (exit 1, or anything else) stops the cut instead
# of reading as "current" and skipping the publish: fail closed.
# kosmos#8167: the NAME follows the channel. /dist/Kosmos.pkg is the one file the public Download
# button links, so a STAGING cut must not write it: it writes Kosmos-staging.pkg, and promote copies
# that onto Kosmos.pkg. A prod cut writes both. Each name is decided on its own, the build runs at
# most once, and a name whose inputs another name in the site dist already has current is a COPY of
# that triple (same bytes, no second sign + notarise). PKG_NAMES_PUBLISHED lists what this step wrote.
PKG_NAMES="$(pkg_names_for_channel "$CUT_CHANNEL")" || { echo "could not work out the pkg names for channel $CUT_CHANNEL"; exit 1; }
PKG_PUBLISHED=0; PKG_NAMES_PUBLISHED=""; _pkg_built=0; PKG_PROD_SERVED_SHA=""
# A staging cut deploys whatever Kosmos.pkg sits in the site dist, and never rebuilds it, so that file must BE the
# served one: a prior prod cut that aborted after 3c leaves its own pkg there, and the deploy would ship it to the
# Download button. So the served Kosmos.pkg's sha is recorded here (9c holds the served file to it after the deploy),
# and a site dist copy that is missing or differs is replaced by the served triple, fetched and checked. Only a 200
# counts as served; a 404 or any other answer stops the cut, because there is no Download button pkg to keep.
if [ "$CUT_CHANNEL" = staging ]; then
  _pkg_srv="$(mktemp -d "$BUILD_ROOT/pkgsrv.XXXXXX")"
  _pkg_code="$(curl -sS -L -m 30 -o "$_pkg_srv/sha256" -w '%{http_code}' -H 'Cache-Control: no-cache' "${HOST:-https://installkosmos.com}/dist/$PKG_PROD_NAME.sha256" 2>/dev/null)" || _pkg_code="${_pkg_code:-000}"
  [ "$_pkg_code" = 200 ] || { echo "could not read the served $PKG_PROD_NAME.sha256 (HTTP ${_pkg_code:-none}); a staging cut must know which installer the Download button serves before it deploys (kosmos#8167)"; exit 1; }
  PKG_PROD_SERVED_SHA="$(awk '{print $1; exit}' "$_pkg_srv/sha256")"
  case "$PKG_PROD_SERVED_SHA" in ""|*[!0-9a-f]*) _pkg_shaok=0 ;; *) _pkg_shaok=1 ;; esac
  [ "$_pkg_shaok" = 1 ] && [ "${#PKG_PROD_SERVED_SHA}" = 64 ] \
    || { echo "the served $PKG_PROD_NAME.sha256 names no sha256 (read '${PKG_PROD_SERVED_SHA:0:20}'); refusing to guess which installer the Download button serves"; exit 1; }
  _pkg_local=""
  [ -f "$SITE/dist/$PKG_PROD_NAME" ] && _pkg_local="$(_pkg_hash < "$SITE/dist/$PKG_PROD_NAME" | awk '{print $1}')"
  if [ "$_pkg_local" = "$PKG_PROD_SERVED_SHA" ] && pkg_triple_check "$SITE/dist" "$PKG_PROD_NAME" >/dev/null 2>&1; then
    echo "   $PKG_PROD_NAME in the site dist is the served one (${PKG_PROD_SERVED_SHA:0:12})"
  else
    echo "   $PKG_PROD_NAME in the site dist (${_pkg_local:-absent}) is not a whole copy of the served one (${PKG_PROD_SERVED_SHA:0:12}); putting the served triple back so this staging cut cannot ship another"
    if [ -n "$_pkg_local" ] && [ -f "$SITE/dist/$PKG_STAGING_NAME" ] && cmp -s "$SITE/dist/$PKG_PROD_NAME" "$SITE/dist/$PKG_STAGING_NAME"; then
      echo "   WARNING: that local $PKG_PROD_NAME is a copy of the local $PKG_STAGING_NAME, so it looks like a promote's copy that was never deployed. This staging cut drops it; the promote's move of the installer has NOT happened. Deploy a promote before cutting, or promote again after this cut."
    fi
    for _f in "$PKG_PROD_NAME" "$PKG_PROD_NAME.inputs"; do
      curl -fsSL -m 120 -H 'Cache-Control: no-cache' "${HOST:-https://installkosmos.com}/dist/$_f" -o "$_pkg_srv/$_f" || { echo "could not fetch the served $_f"; exit 1; }
    done
    cp "$_pkg_srv/sha256" "$_pkg_srv/$PKG_PROD_NAME.sha256"
    _pkg_got="$(pkg_triple_check "$_pkg_srv" "$PKG_PROD_NAME")" && [ "$_pkg_got" = "$PKG_PROD_SERVED_SHA" ] \
      || { echo "the served $PKG_PROD_NAME triple is not whole and self-consistent (above); refusing to deploy beside it"; exit 1; }
    pkg_triple_copy "$_pkg_srv" "$PKG_PROD_NAME" "$SITE/dist" "$PKG_PROD_NAME" || { echo "could not put the served $PKG_PROD_NAME back in the site dist"; exit 1; }
    echo "   $PKG_PROD_NAME in the site dist is now the served one (${PKG_PROD_SERVED_SHA:0:12})"
  fi
  rm -rf "$_pkg_srv"
fi
for _pkg_name in $PKG_NAMES; do
  set +e; _pkg_why="$(pkg_publish_needed "$SITE/dist" "$_pkg_want" "$_pkg_name")"; _pkg_rc=$?; set -e
  if [ "$_pkg_rc" = 2 ] && case "$_pkg_why" in current:*) true;; *) false;; esac; then
    echo "   $_pkg_name not rebuilt: $_pkg_why"
    continue
  elif [ "$_pkg_rc" != 0 ]; then
    echo "could not decide whether $_pkg_name needs publishing (rc=$_pkg_rc: ${_pkg_why:-no reason printed}); refusing to guess"; exit 1
  fi
  # Needed. A current triple under another name in the site dist is the same build: copy it.
  _pkg_from_dir=""; _pkg_from_name=""
  for _pkg_other in $PKG_ALL_NAMES; do
    [ "$_pkg_other" = "$_pkg_name" ] && continue
    set +e; _pkg_owhy="$(pkg_publish_needed "$SITE/dist" "$_pkg_want" "$_pkg_other")"; _pkg_orc=$?; set -e
    if [ "$_pkg_orc" = 2 ] && case "$_pkg_owhy" in current:*) true;; *) false;; esac; then
      _pkg_from_dir="$SITE/dist"; _pkg_from_name="$_pkg_other"; break
    fi
  done
  if [ -z "$_pkg_from_name" ]; then
    if [ "$_pkg_built" = 0 ]; then
      echo "   rebuilding the pkg for $_pkg_name: $_pkg_why"
      # Built FROM THE FROZEN TREE (REPO is the detached worktree from 2b), signed,
      # notarised, stapled; the script refuses to build unsigned. It writes
      # Kosmos.pkg + .sha256 + .inputs into $REPO/dist.
      ( cd "$REPO" && OUT_DIR="$REPO/dist" bash tools/build-installer-pkg.sh "$V" )
      [ "$(pkg_sidecar_inputs "$REPO/dist/Kosmos.pkg.inputs")" = "$_pkg_want" ] || { echo "the built pkg's input sidecar is not the sha this step computed; the build script and the guard disagree"; exit 1; }
      _pkg_built=1
    fi
    _pkg_from_dir="$REPO/dist"; _pkg_from_name="Kosmos.pkg"
  else
    echo "   $_pkg_name needs publishing ($_pkg_why); copying the current $_pkg_from_name triple, the same build"
  fi
  pkg_triple_copy "$_pkg_from_dir" "$_pkg_from_name" "$SITE/dist" "$_pkg_name" || { echo "could not publish $_pkg_name into the site dist"; exit 1; }
  PKG_PUBLISHED=1; PKG_NAMES_PUBLISHED="$PKG_NAMES_PUBLISHED $_pkg_name"
  echo "   published to the site dist: $_pkg_name $(awk '{print substr($1,1,12)}' < "$SITE/dist/$_pkg_name.sha256"), inputs ${_pkg_want:0:12}"
done
if [ "$CUT_CHANNEL" = staging ]; then
  echo "   $PKG_PROD_NAME left as it is: a staging cut does not touch the file the Download button serves (kosmos#8167)"
fi


step "== 4. build =="
# #6473: the served tmux pair goes into dist BEFORE the build, so the manifest the build writes (and this cut signs)
# records its sha256 and installs can hold tmux to it. A tmux rebuild must therefore ride with a cut: republishing the
# pair between cuts makes every checking install refuse updates until the next one.
[ -f "$SITE/dist/tmux-arm64.tar.gz" ] && [ -f "$SITE/dist/tmux-arm64.tar.gz.sha256" ] || { echo "no tmux bundle pair in $SITE/dist (a fresh site checkout has none: fetch the served pair from ${HOST:-https://installkosmos.com}/dist/tmux-arm64.tar.gz and .sha256 into $SITE/dist, or build one with tools/build-tmux-bundle.sh); the build cannot record it"; exit 1; }
mkdir -p "$REPO/dist" && cp "$SITE/dist/tmux-arm64.tar.gz" "$SITE/dist/tmux-arm64.tar.gz.sha256" "$REPO/dist/"
# Round 1 (#6473): the tmux pair has ONE served path for prod and staging, while each manifest records the tmux of
# its own cut. So a cut that brings a DIFFERENT tmux makes every checking install on the other channel (and any
# pointer rolled back) refuse updates until it catches up. Refuse that unless it is meant: KOSMOS_CUT_NEW_TMUX=1,
# and then move the other channel to this cut soon.
_tm_served="$(curl -fsSL -m 20 "${HOST:-https://installkosmos.com}/dist/tmux-arm64.tar.gz.sha256" 2>/dev/null | awk 'NR==1{print $1}')" || _tm_served=""
_tm_local="$(awk 'NR==1{print $1}' "$REPO/dist/tmux-arm64.tar.gz.sha256")"
if [ -z "$_tm_served" ]; then
  echo "could not read the served tmux pair to compare with this cut's (#6473); not cutting blind"; exit 1
elif [ "$_tm_served" != "$_tm_local" ]; then
  if [ "${KOSMOS_CUT_NEW_TMUX:-}" = 1 ]; then
    echo "   NOTE: this cut serves a NEW tmux bundle ($_tm_local, served now $_tm_served). Installs on the other channel refuse updates until it is promoted to the same cut (#6473)."
  else
    echo "this cut would serve a different tmux bundle ($_tm_local) from the one served now ($_tm_served). Installs on the other channel would refuse updates until they reach this cut (#6473). Set KOSMOS_CUT_NEW_TMUX=1 to cut it on purpose."; exit 1
  fi
fi
( cd "$REPO" && bash tools/build-kosmos-bundle.sh dist )
_tm_want="$(awk 'NR==1{print $1}' "$REPO/dist/tmux-arm64.tar.gz.sha256")"
_tm_got="$(node -p 'JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).tmux_sha256 || ""' "$REPO/dist/kosmos-arm64.manifest.json")"
[ -n "$_tm_want" ] && [ "$_tm_want" = "$_tm_got" ] && [ "$(shasum -a 256 < "$REPO/dist/tmux-arm64.tar.gz" | awk '{print $1}')" = "$_tm_want" ] \
  || { echo "the build's manifest does not record the tmux bundle this cut serves (#6473): manifest '${_tm_got}', pair '${_tm_want}'"; exit 1; }
if [ "$CUT_LINUX" = yes ]; then
  # kosmos#7281: the Linux bundle, from the same frozen tree, beside the Mac one. Its builder checks the connector
  # (ELF x86-64, glibc's loader, the 2.35 floor, no cargo home) and node (nodejs.org's SHASUMS256); the release then
  # refuses anything only a test build may carry, and a connector other than the one 1d-linux found current.
  ( cd "$REPO" && KOSMOS_TUNNEL_LINUX_BIN="$LINUX_TUNNEL_BIN" bash tools/build-kosmos-linux.sh dist ) || { echo "the Linux build failed (kosmos#7281); nothing is published"; exit 1; }
  release_linux_check_manifest "$REPO/dist/kosmos-linux-x64.manifest.json" "$LINUX_CONNECTOR_COMMIT" "$V" || exit 1
fi

step "== 4b. a real install from the bundle just built, sandboxed, before anything is served (#624) =="
# 🛑 EVERY EARLIER CHECK MEASURED THE BYTES. Step 3 ran the suite, 9b proves
# served == built file by file, and neither ever INSTALLED the thing: a
# change to the bundle's SHAPE (a file the installer's post-extract check
# expects, a changed extract) passed all of them and could still fail on a
# stranger's Mac. tools/test-install.sh is that install, sandboxed in every
# root, run by hand before #583's cut and by nothing since; this runs it in
# gate mode (the install, update, uninstall and download-path passes, then
# the "nothing leaked" checks) on THIS build, and a red stops the cut here.
# The kosmos bundle is the one step 4 just packed. The tmux bundle is the
# site working tree's copy of the served pair (step 4 does not build it; the
# wire is what 9 verifies), extracted into the frozen dist the way the harness expects.
# 🛑 BEFORE ANY COPY INTO THE SITE DIST. The first placement of this step was
# after step 4's copies, so a bundle that failed to install already sat under
# the plain name in the site tree (the export carries dist/*.tar.gz by name,
# so the next site deploy by anyone would have shipped it), and the re-run
# after the fix hit the versioned-name refusal and cost a version bump.
[ -f "$SITE/dist/tmux-arm64.tar.gz" ] && [ -f "$SITE/dist/tmux-arm64.tar.gz.sha256" ] || { echo "no tmux bundle pair in $SITE/dist (a fresh site checkout has none: fetch the served pair from ${HOST:-https://installkosmos.com}/dist/tmux-arm64.tar.gz and .sha256 into $SITE/dist, or build one with tools/build-tmux-bundle.sh); the install gate cannot run"; exit 1; }
cp "$SITE/dist/tmux-arm64.tar.gz" "$SITE/dist/tmux-arm64.tar.gz.sha256" "$REPO/dist/"
rm -rf "$REPO/dist/tmux-bundle"; mkdir -p "$REPO/dist/tmux-bundle"
tar -xzf "$REPO/dist/tmux-arm64.tar.gz" -C "$REPO/dist/tmux-bundle" || { echo "the served tmux bundle does not extract"; exit 1; }
# A bare mktemp, like step 3's suite log: the red branch exits, the 2b trap
# removes BUILD_ROOT, and a log under it would be gone before anyone read it.
# ⚠️ DISK, SAID BY NAME. A gate run uses ~300 MB transiently (measured
# 2026-08-24: 277 MB peak, returned on exit; gate mode never reaches the
# probe blocks whose fresh homes each pull a 345 MB Claude Code install),
# but this Mac reached 288 MB free tonight, and an install failing on a
# full disk reads as a broken bundle, not as a full disk. Refuse below 2 GB
# and name the disk, so the red says what it is.
. "$REPO/tools/lib/disk-guard.sh"
kosmos_require_free_mb 2048 "${TMPDIR:-/tmp}" "the install gate (~300 MB transient)" || exit 1
_gate_log="$(mktemp "${TMPDIR:-/tmp}/kosmos-install-gate.XXXXXX")"
if ( cd "$REPO" && KOSMOS_INSTALL_GATE=1 bash tools/test-install.sh ) > "$_gate_log" 2>&1; then
  echo "   $(grep -E ' passed, ' "$_gate_log" | tail -1 || true): the bundle installs, updates, uninstalls and downloads-and-installs in a sandbox"
  rm -f "$_gate_log"
else
  echo "THE BUNDLE JUST BUILT DOES NOT INSTALL. No bundle was copied to the site. The gate said:"
  # The fallback: under set -e a log with no FAIL, summary or SKIP line (the
  # harness died before its first check, or refused at its staged-trees line)
  # would abort here with the headline and no reason; print its tail instead.
  grep -E '^FAIL|^   |passed, |SKIP' "$_gate_log" | sed 's/^/   /' || tail -15 "$_gate_log" | sed 's/^/   /'
  [ "${PKG_PUBLISHED:-0}" = 1 ] && echo "   (3c already put the${PKG_NAMES_PUBLISHED} pkg triple in $SITE/dist; a site deploy before the next cut would carry it; verify-served.sh is the check that applies)"
  echo "   (full log: $_gate_log)"; exit 1
fi

# The connector's checksum, from the tarball THIS build just produced, so step
# 9b can prove the SERVED tunnel is byte-for-byte the one tested here (#583).
# The connector is not a tree file (kosmos-relay builds it), so this is its
# source of truth, the analog of the app/ files' tree comparison.
# ⚠️ `tar | shasum` in a pipeline: under set -o pipefail a member-absent tar
# would abort the assignment before the guard below could name the cause, so
# extract to a file first (tar's own non-zero is captured, not fatal here) and
# let the guard speak.
_tunnel_tmp="$(mktemp)"
if tar -xzOf "$REPO/dist/kosmos-arm64.tar.gz" app/bin/kosmos-tunnel > "$_tunnel_tmp" 2>/dev/null && [ -s "$_tunnel_tmp" ]; then
  TUNNEL_SHA="$(shasum -a 256 "$_tunnel_tmp" | awk '{print $1}')"
else
  rm -f "$_tunnel_tmp"; echo "the built bundle carries no Plus connector (app/bin/kosmos-tunnel); build-kosmos-bundle.sh should have refused"; exit 1
fi
rm -f "$_tunnel_tmp"
echo "   connector: kosmos-tunnel $TUNNEL_SHA"

# The native launcher's checksum (#677), same shape and same reason as the
# connector's above: it is compiled from a tree file (native-app/main.swift)
# but codesigning changes its bytes on every build, so the plain tree
# comparison that works for a .js file cannot apply to it -- this checksum,
# from the tarball THIS build just produced, is its source of truth instead.
_native_app_tmp="$(mktemp)"
if tar -xzOf "$REPO/dist/kosmos-arm64.tar.gz" app/bin/kosmos-app > "$_native_app_tmp" 2>/dev/null && [ -s "$_native_app_tmp" ]; then
  NATIVE_APP_SHA="$(shasum -a 256 "$_native_app_tmp" | awk '{print $1}')"
else
  rm -f "$_native_app_tmp"; echo "the built bundle carries no native app (app/bin/kosmos-app); build-kosmos-bundle.sh should have refused"; exit 1
fi
rm -f "$_native_app_tmp"
echo "   native app: kosmos-app $NATIVE_APP_SHA"
# kosmos#7116: kosmos-se's checksum, the same way and for the same reason (compiled from native-se/main.swift and signed
# by this build). Empty when the bundle carries none: the comparator then refuses a sealed bundle from a tree that has
# native-se/main.swift, so a missing helper still stops the cut.
_se_tmp="$(mktemp)"
if tar -xzOf "$REPO/dist/kosmos-arm64.tar.gz" app/bin/kosmos-se > "$_se_tmp" 2>/dev/null && [ -s "$_se_tmp" ]; then
  SE_SHA="$(shasum -a 256 "$_se_tmp" | awk '{print $1}')"
  echo "   Secure Enclave admin signer: kosmos-se $SE_SHA"
else
  SE_SHA=""
fi
rm -f "$_se_tmp"
# kosmos#10228: kosmos-kc's checksum, the same way. Empty when the bundle carries none: the comparator's demanded set
# then names it missing whenever the tree's build script builds it.
_kc_tmp="$(mktemp)"
if tar -xzOf "$REPO/dist/kosmos-arm64.tar.gz" app/bin/kosmos-kc > "$_kc_tmp" 2>/dev/null && [ -s "$_kc_tmp" ]; then
  KC_SHA="$(shasum -a 256 "$_kc_tmp" | awk '{print $1}')"
  echo "   keychain lock check: kosmos-kc $KC_SHA"
else
  KC_SHA=""
fi
rm -f "$_kc_tmp"
# 🛑 BEFORE THE FIRST COPY TOWARD THE SITE (#609): the bundle just built carries
# every file the tree and the app need, and each present file equals the
# tree's. The same comparator runs at 9b on the SERVED bytes; here it runs on
# the built ones, so a file the build forgot (#731: the codex bridge, absent
# from every served bundle for ten versions) stops the cut with nothing
# published, instead of being caught after step 8 has deployed it.
_cmp_rc=0; release_bundle_matches_tree "$REPO/dist/kosmos-arm64.tar.gz" "$BUILD" "$TUNNEL_SHA" "$NATIVE_APP_SHA" sealed "anchor apple generic and certificate 1[field.1.2.840.113635.100.6.2.6] and certificate leaf[subject.OU] = \"${KOSMOS_SIGN_TEAM_ID:?signing-identity.sh was not sourced}\"" "$SE_SHA" "$KC_SHA" || _cmp_rc=$?   # sealed: #5896; a cut is Developer ID signed by construction (step 1c's preflight)
if [ "$_cmp_rc" -eq 0 ]; then
  echo "   the built bundle carries everything the tree and the app need, and every file in it is the tree's"
else
  if [ "$_cmp_rc" -eq 2 ]; then echo "THE BUNDLE JUST BUILT COULD NOT BE CHECKED AGAINST THE TREE (the lines above say why). No bundle was copied to the site."
  else echo "THE BUNDLE JUST BUILT IS NOT THE TREE THAT WAS TESTED, OR LACKS A FILE THE APP NEEDS (the lines above name it). No bundle was copied to the site."; fi
  [ "${PKG_PUBLISHED:-0}" = 1 ] && echo "   (3c already put the${PKG_NAMES_PUBLISHED} pkg triple in $SITE/dist; a site deploy before the next cut would carry it; verify-served.sh is the check that applies)"
  exit 1
fi
# #1548: this overwrites the served unversioned pointer. Back the pre-cut copy up
# FIRST -- under BUILD_ROOT, NOT beside the served file -- so an abort before step 8
# restores it (release_site_restore) instead of leaving the abandoned build for the
# next deploy to publish against the stale committed latest.json, exactly how 0.6.06
# shipped mislabelled (#1565). The backup lives under BUILD_ROOT, which the EXIT trap
# removes on every path, so it never sits untracked in the SHARED site checkout where
# a stray `git add -A` by another agent could stage it into a deploy.
# #2036: the unversioned alias (kosmos-arm64.tar.gz) is the PROD download fallback and must serve
# the current PROD bytes. ONLY a prod cut (or a promote) updates it; a STAGING cut leaves it
# pointing at prod, so staging bytes never reach this prod-reachable URL. Without this gate a
# staging cut would overwrite the served alias with staging bytes (an old installer that fetches
# the alias directly would get unpromoted staging code, and a modern fallback would hit the
# landed-version guard and refuse) -- the exact "a staging cut must not touch prod" violation this
# card exists to prevent. promote-channel.sh refreshes the alias to the promoted bytes on promote.
if [ "$CUT_CHANNEL" = prod ]; then
  mkdir -p "$BUILD_ROOT/precut"
  for _u in kosmos-arm64.tar.gz kosmos-arm64.tar.gz.sha256; do
    [ -f "$SITE/dist/$_u" ] && cp -p "$SITE/dist/$_u" "$BUILD_ROOT/precut/$_u"
  done
  cp "$REPO/dist/kosmos-arm64.tar.gz" "$REPO/dist/kosmos-arm64.tar.gz.sha256" "$SITE/dist/"
else
  echo "   (staging cut: prod alias kosmos-arm64.tar.gz left untouched; promote refreshes it)"
fi
# The release manifest (#776) rides beside the versioned tarball, TRACKED: a
# few KB per release that says what produced the served bytes. The tarballs
# themselves stay untracked (48 MB each, and they prove only that bytes existed).
cp "$REPO/dist/kosmos-arm64.manifest.json" "$SITE/dist/kosmos-$V-arm64.manifest.json"
# #6468 ask 2: its signature, over the exact bytes served, beside it and committed with it. Installs check it with the
# copy of engine/manifest-verify.js they already have before anything in an update runs.
node "$REPO/tools/lib/manifest-sign.js" sign "$KOSMOS_MANIFEST_KEY" "$SITE/dist/kosmos-$V-arm64.manifest.json" "$SITE/dist/kosmos-$V-arm64.manifest.json.sig" || {
  echo "could not sign the release manifest (#6468); nothing is published"; exit 1; }
# ⚠️ THE VERSIONED NAME IS THE ONE A CACHE CANNOT LIE ABOUT. The plain
# name is one URL across every release, and an edge cache satisfied an
# update from it with the PRIOR release's bytes and matching checksum
# (Josh's machine, 2026-08-24). The installer prefers this name; the
# plain pair stays for installers older than this change.
# 🛑 A VERSIONED NAME IS A PROMISE OF IMMUTABILITY. Republishing the
# same version with different bytes recreates the incident one level
# up: an edge cache holding the first attempt serves an internally
# consistent old pair that passes every new guard. Bump instead.
if [ -f "$SITE/dist/kosmos-$V-arm64.tar.gz" ] && ! cmp -s "$REPO/dist/kosmos-arm64.tar.gz" "$SITE/dist/kosmos-$V-arm64.tar.gz"; then
  echo "refusing to republish $V with different bytes (the versioned name is cache-immutable); bump the version"; exit 1
fi
cp "$REPO/dist/kosmos-arm64.tar.gz" "$SITE/dist/kosmos-$V-arm64.tar.gz"
# The versioned .sha256 NAMES THE VERSIONED FILE (#930): a copy of the build's
# checksum carried the build-local name, so `shasum -c` on the served pair
# failed on good bytes for 35 releases. sha256_publish_as rewrites the name
# and proves the pair with shasum -c in place; a pair that cannot verify
# itself is a refusal, not a publish.
. "$(dirname "${BASH_SOURCE[0]}")/lib/sha256-name.sh"
sha256_publish_as "$REPO/dist/kosmos-arm64.tar.gz.sha256" "$SITE/dist/kosmos-$V-arm64.tar.gz.sha256" || exit 1
(cd "$SITE/dist" && shasum -a 256 --status -c kosmos-arm64.tar.gz.sha256) || { echo "the plain pair in $SITE/dist does not verify with shasum -c" >&2; exit 1; }
echo "   kosmos-$V-arm64.tar.gz.sha256 names its file and verifies in place (shasum -c)"
# #1920: latest.json now carries the artifact sha256 and pointers to the versioned
# tarball and manifest, not the version alone. A version-only pointer left a receiving
# machine with NO way -- online or offline -- to check that what it is running matches
# what was published: nothing on disk to hash against, and (without a pointer) no way to
# discover the served manifest either. The whole-artifact sha256 lets a client verify what
# it DOWNLOADED; the manifest pointer makes the already-served per-file manifest
# (kosmos-$V-arm64.manifest.json, committed in _site_paths below) DISCOVERABLE, so a
# running machine can fetch it and verify what it is STILL running (engine/selfcheck.js).
# The sha is read from the .sha256 sidecar that was just verified in place with `shasum -c`
# above, so latest.json cannot advertise a digest the served pair does not agree with.
# (arm64 is the only arch released today; a multi-arch release would carry per-arch entries.)
KM_ARTIFACT_SHA="$(awk '{print $1}' "$REPO/dist/kosmos-arm64.tar.gz.sha256")"
[ -n "$KM_ARTIFACT_SHA" ] || { echo "could not read the artifact sha256 for latest.json" >&2; exit 1; }
# #2036: the cut writes the CHANNEL pointer ($POINTER_FILE) -- by default the STAGING
# pointer (dist/latest-staging.json), leaving prod (dist/latest.json) untouched at its
# prior version. The pointer SHAPE comes from the ONE shared writer
# (tools/lib/write-latest-pointer.js), the same writer publish-staging-pointer.sh uses, so
# the staging and prod pointers cannot diverge in shape -- promote-channel.sh copies the
# staging pointer verbatim onto latest.json. With KOSMOS_CUT_CHANNEL=prod, $POINTER_FILE is
# latest.json and this is the old direct-to-prod behavior (escape hatch).
# #5032: the pointer names the installer this build was cut with (setup_sha256), the bytes step 5
# publishes as /$SETUP_FILE. Read from the build's own sidecar, checked against the bytes beside it.
KM_SETUP_SHA="$(awk 'NR==1{print $1}' "$REPO/dist/setup.sha256")"
[ -n "$KM_SETUP_SHA" ] && [ "$KM_SETUP_SHA" = "$(shasum -a 256 < "$REPO/dist/setup" | awk '{print $1}')" ] \
  || { echo "dist/setup.sha256 does not name dist/setup's bytes" >&2; exit 1; }
# kosmos#8172: and the installer pkg it leaves for its channel (pkg_sha256): Kosmos-staging.pkg on a staging cut,
# Kosmos.pkg on a prod cut, as step 3c published or kept it. Read through pkg_triple_check, so a broken triple stops
# the cut here instead of being named.
if [ "$CUT_CHANNEL" = staging ]; then KM_PKG_NAME="$PKG_STAGING_NAME"; else KM_PKG_NAME="$PKG_PROD_NAME"; fi
KM_PKG_SHA="$(pkg_triple_check "$SITE/dist" "$KM_PKG_NAME")" || { echo "the site dist's $KM_PKG_NAME is not a whole triple (above); the pointer cannot name its installer pkg" >&2; exit 1; }
KM_LJ_VERSION="$V" KM_LJ_SHA="$KM_ARTIFACT_SHA" KM_LJ_SETUP_SHA="$KM_SETUP_SHA" KM_LJ_PKG_SHA="$KM_PKG_SHA" \
KM_LJ_ARTIFACT="kosmos-$V-arm64.tar.gz" KM_LJ_MANIFEST="kosmos-$V-arm64.manifest.json" \
  node "$(cd "$(dirname "$0")" && pwd)/lib/write-latest-pointer.js" "$SITE/dist/$POINTER_FILE"
echo "   $POINTER_FILE ($CUT_CHANNEL) -> $(cat "$SITE/dist/$POINTER_FILE")"
# kosmos#7281: the Linux family's versioned files and its channel pointer, at the same version (lockstep).
if [ "$CUT_LINUX" = yes ]; then
  release_linux_publish "$REPO/dist" "$SITE" "$V" "$KM_SETUP_SHA" "$KOSMOS_MANIFEST_KEY" || exit 1
fi

# 🛑 THE INSTALLER, SERVED FROM THE SITE ROOT AND NOT FROM dist/. Copying the
# bundle does not carry it, and BOTH paths run it: a new install (`curl … /setup
# | sh`) and an existing one updating itself (engine/update.js re-runs
# `setupUrl()`). It was stale on the site by a whole change before this step
# existed, while three correct checks of the bundle passed.
step "== 5. the installer =="
# #5032: to $SETUP_FILE, the CHANNEL's installer (/setup-staging on a staging cut, /setup on a prod
# one). The .sha256 is copied verbatim (its name field reads "setup" in both): every reader takes
# only its first field, and the promote copies the pair onto /setup unchanged.
cp "$REPO/dist/setup" "$SITE/$SETUP_FILE"
cp "$REPO/dist/setup.sha256" "$SITE/$SETUP_FILE.sha256"
diff -q "$SITE/$SETUP_FILE" "$REPO/install/setup.sh" >/dev/null || { echo "the emitted installer is not install/setup.sh"; exit 1; }
sh -n "$SITE/$SETUP_FILE" || { echo "the installer about to be published does not parse"; exit 1; }
echo "   /$SETUP_FILE copied and parses ($CUT_CHANNEL)"

step "== 6. what we are about to publish says $V =="
# Read the VERSIONED artifact the channel pointer names (kosmos-$V-arm64.tar.gz), NOT the
# unversioned alias kosmos-arm64.tar.gz. On a STAGING cut the alias is deliberately left at the
# prior PROD version (#2036: only a prod cut refreshes the alias; the promote refreshes it later),
# so reading the alias here would check the prod bytes and refuse a correct staging build. The
# versioned artifact carries $V's bytes for BOTH channels, so it is the channel-correct check.
tar -xzOf "$SITE/dist/kosmos-$V-arm64.tar.gz" app/package.json | node -e "
let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{
  const v=JSON.parse(s).version;
  console.log('   bundled version:', v);
  if(v!=='$V'){ console.error('   THE BUNDLE IS NOT $V'); process.exit(1); }
});"
if [ "$CUT_LINUX" = yes ]; then   # kosmos#7281: the Linux tarball too, read from the versioned name its pointer names
  _lv="$(tar -xzOf "$SITE/dist/kosmos-$V-linux-x64.tar.gz" app/package.json | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>process.stdout.write(String(JSON.parse(s).version)))')" || _lv=""
  echo "   Linux bundled version: $_lv"
  [ "$_lv" = "$V" ] || { echo "   THE LINUX BUNDLE IS NOT $V"; exit 1; }
fi

step "== 7. the versions page needs its entry BEFORE you deploy =="
# 🛑 DELIBERATELY NOT RE-SOURCED HERE, AND AN EARLIER VERSION OF THIS BRANCH DID.
# The functions defined at step 1 persist for the life of the script; I confirmed
# it. What the re-source added was harm:
#
#   `$REPO` is reassigned to `$BUILD` above, so a `.` here reads the lib out of
#   the FROZEN WORKTREE, not the tree this script is running from.
#
# ⚠️ (a) This script deliberately permits cutting a tree that is BEHIND origin.
# For any frozen sha predating this commit the lib does not exist there, and a
# failed `source` under `set -euo pipefail` aborts with a bare "No such file or
# directory" -- AFTER the suite, the browser gate, the install gate and the
# build. That is precisely the expensive late failure this whole change exists
# to remove, reintroduced by the fix for it.
# ⚠️ (b) When the shared checkout HAS moved mid-cut, which is the one case the
# freeze exists for, step 1 and step 7 would then run two DIFFERENT definitions
# of this gate and its three bounds. That is the "two copies of a window" shape
# the lib argues against, arrived at by sourcing rather than by copying.
#
# 📌 The comment that used to sit here said the reassignment was the REASON to
# re-source. It is the reason not to. I noticed the right fact and drew the
# opposite conclusion from it.
# ⚠️ Step 1 already ran this gate, and this is NOT a leftover. The site
# checkout can change under a cut that takes fifteen minutes, and a stamp that
# agreed with the clock at step 1 can be twenty minutes stale by the time we
# deploy. Step 1 asks whether the cut can finish; this asks whether the page is
# right at the moment it ships.
#
# 📌 WHY THE STAMP MUST BE THE CLOCK, WHICH USED TO BE WRITTEN OUT HERE AND NOW
# LIVES IN THE LIB. On the night of 2026-08-21 every entry from 0.2.38 to 0.2.57
# was written by adding a plausible gap to the entry above it instead of reading
# a clock, so the error COMPOUNDED: 16 minutes wrong at 0.2.38, 137 minutes at
# 0.2.57, and the four newest claimed release times that had not happened yet.
# A guess cannot satisfy a comparison against `date` at the moment of release,
# which is the one thing an estimate cannot agree with by accident.
#
# ⚠️ Moving the CHECK into tools/lib/versions-entry.sh moved its RATIONALE too,
# and a reader of release.sh was left with a bare call. This paragraph is the
# pointer back. The windows, the asymmetry and the six fail-open instances are
# documented in the lib.
# 🛑 #1455: STAMP IT HERE, AND ONLY HERE. tools/insert-release-entry.js stamps with
# the minute it runs, and its own header says that is correct ONLY immediately before
# the deploy: run at step 1 it would produce exactly the aged stamp the gate below
# exists to reject. This is the last moment before publication.
#
# ⭐ SAFE ON THE OLD FLOW BY THE TOOL'S OWN CONTRACT: when the version is already on
# the page it prints "nothing written" and exits 0, so a hand-stamped cut reaches this
# line and passes straight through it unchanged.
#
# ⚠️ AND THE GATE BELOW STAYS AS THE BACKSTOP. If this insert does not happen, or
# happens wrongly, the entry is missing or misstamped and step 7 refuses exactly as it
# does today. Nothing here can turn a bad stamp into a shipped one; it can only remove
# the operator's need to have guessed the minute right.
if kosmos_versions_entry_pending_ok "$V" "$KOSMOS_ENTRY_FILE"; then
  # 7a, not 6b: this runs INSIDE step 7, after its banner and before its gate. An
  # earlier draft numbered it 6b, which would have printed a step that reads as
  # belonging before step 6 while executing after step 7 -- the cut record is read
  # top to bottom by whoever is diagnosing a failed cut.
  # 🛑 SAVE THE STEP LABEL AND PUT IT BACK. `step` overwrites $_STEP, and the EXIT
  # trap records the LAST value into cut-suite-runs.log. Without the restore below, a
  # step 7 GATE refusal on the pending flow is filed under `step=_7a._stamp_...`, and
  # that log is the only instrument that counted versions-entry deaths -- the four rows
  # that justified #1463, and the same bucket #1455's effect would be read from. A fix
  # that corrupts the measurement of the thing it fixes is worse than no fix.
  _step_before_7a="$_STEP"
  _step_start_before_7a="$_STEP_START"   # save the timing anchor (restored below)
  # 7a is a SUB-step of step 7, so its time folds into step 7's single wall-time line. Clear
  # the anchor here so the 7a `step` call below emits NO partial "step 7" duration; restoring
  # it below then makes the post-7a `step` emit step 7's ONE full duration (start..next step),
  # rather than the confusing partial-then-full double-line an un-cleared anchor would produce.
  _STEP_START=""
  step "== 7a. stamp the pending release entry with the minute it goes out (#1455) =="
  # 🛑 THE TOOL COMES FROM THE FROZEN TREE, THE ENTRY FILE FROM THE MAIN CHECKOUT, AND
  # THAT SPLIT IS DELIBERATE. $REPO is $BUILD by now, so this runs the tool as it exists
  # at the sha being cut -- the same house pattern step 9 uses for verify-served.sh, and
  # the right one: a cut publishes what it froze, including the code that does the
  # publishing. $KOSMOS_ENTRY_FILE was expanded at step 1 against the main checkout,
  # which is where the operator wrote it.
  # ⚠️ CONSEQUENCE, STATED RATHER THAN DISCOVERED: a sha whose tree has no readable
  # copy of the tool reaches here with nothing to run, and release.sh deliberately
  # permits cutting a sha behind origin. Refuse with a sentence rather than let node
  # emit a module-not-found stack into the cut record.
  # 📌 NOT "older than #1455", which an earlier version of this comment claimed and
  # which is false: `git log --follow` puts the tool in the tree from 2026-08-21, well
  # before this branch. The existence check is still the right check -- it is keyed on
  # what is actually there rather than on a date -- but a sha in that window DOES have
  # a tool, one without this branch's every-occurrence stamp fix.
  if [ ! -r "$REPO/tools/insert-release-entry.js" ]; then
    echo "   the sha being cut has no readable tools/insert-release-entry.js, so it"
    echo "   cannot stamp a pending entry. Either cut a sha that carries it, or put the"
    echo "   entry on the page by hand and stamp it yourself (docs/releasing.md)."
    exit 1
  fi
  # 🛑 AND THE PAGE, NOT ONLY THE TOOL. The site checkout can change under a cut that
  # takes fifteen minutes, which is the whole reason step 7 re-gates at all. If
  # versions.html has gone by now, node's readFileSync throws and the cut record gets a
  # raw ENOENT stack instead of the gate's "cannot read ... That is the site checkout's
  # versions page" sentence. That is the same shape as the step 1 blocker this branch
  # already fixed in the wrapper, one step later.
  if [ ! -r "$SITE/versions.html" ]; then
    echo "   cannot read $SITE/versions.html, so there is nothing to insert the entry"
    echo "   into. That is the site checkout's versions page. Check the path, not the copy."
    exit 1
  fi
  node "$REPO/tools/insert-release-entry.js" "$KOSMOS_ENTRY_FILE" --site "$SITE" || exit 1
  # Back to step 7's label AND its timing anchor, so the gate below reports under the step
  # it belongs to and the next step's duration is step 7's, not 7a's.
  _STEP="$_step_before_7a"
  _STEP_START="$_step_start_before_7a"
fi

kosmos_versions_entry_gate "$V" "$SITE/versions.html" "The build is done; only the deploy is unspent." \
  "Paste the clock line above into the entry's rel-d and re-run, or leave the entry as a file carrying TIMESTAMP and let the deploy stamp it (#1455)." \
  "$KOSMOS_LATE_PAST_BOUND" || exit 1

step "== 7b. the site's release files are committed and pushed BEFORE they deploy =="
# 🛑 SERVED FROM THE WORKING TREE MEANS SERVED FROM NOBODY'S HISTORY. This
# script committed and pushed $REPO but only COPIED into $SITE, and the deploy
# then shipped the working tree, so eleven releases' installers went live with
# no commit behind them (#568; step 8 now deploys an export of HEAD, so what
# is committed here is what ships): the swap-proof installer that ended the
# 0.5.13 wedge was serving and unrecorded, and the "error line numbers
# match no revision" tell that diagnosed that wedge is confounded while
# the served script matches no revision at all. Named paths only, never
# add -A: the site checkout carries other people's in-progress page work.
[ "$(git -C "$SITE" rev-parse --abbrev-ref HEAD)" = main ] || { echo "the site checkout is not on main"; exit 1; }
# #2036: the CHANNEL pointer ($POINTER_FILE). In the default staging channel this
# is dist/latest-staging.json; dist/latest.json (prod) is deliberately NOT in the set,
# so prod stays at its prior version until promote-channel.sh flips it.
_site_paths="dist/$POINTER_FILE dist/kosmos-$V-arm64.manifest.json dist/kosmos-$V-arm64.manifest.json.sig $SETUP_FILE $SETUP_FILE.sha256 versions.html"
[ "$CUT_LINUX" != yes ] || _site_paths="$_site_paths $(release_linux_site_paths "$V")"   # kosmos#7281
_site_commit_msg="$V: the $CUT_CHANNEL pointer ($POINTER_FILE), installer and versions entry"
# 🛑 #2276/#2278/#2286: BUILD THE RELEASE COMMIT ON THE FRESHLY-FETCHED origin/main,
# never on the shared local main. Agents merge chaoskosmos-site PRs through GitHub
# while a cut runs, so origin/main moves mid-cut. The pre-#2286 path committed on
# local main and pushed that: after any race it left local main DIVERGED (every
# later cut's first push then rejected) and it OVERLAID a concurrent versions.html
# edit (that edit lost from the served tree). site_commit_on_fresh_main instead
# stages the release files from the WORKING TREE into a TEMPORARY index over the
# fetched tip, RE-INSERTS our versions entry into the fresh page (so a concurrent
# versions.html edit survives), commit-trees onto that tip and pushes, retrying
# only a genuine non-ff. It never touches the working tree, the real index, or
# local main. The pushed sha is what step 8 archives, so capture it back into
# SITE_SHA. Named paths only; versions.html must be in the set. See
# tools/lib/site-push.sh.
. "$REPO/tools/lib/site-push.sh"
# kosmos#8562: step 1g read the host hours ago and reads nothing when nothing of $V is here. Before this commit replaces
# $V's committed manifest and pointer, ask: if ANOTHER build of $V is served (a deploy that landed after its cut cleaned
# up, or one still in flight when 1g looked), stop here, with origin/main untouched. Step 8 asks again before vercel.
# It narrows the window to the deploy itself; it does not close it. $1 is the stage (7b or 8), kosmos#8563.
_vdep_served_check() {
  release_leftovers_guard_deploy "${HOST:-https://installkosmos.com}" "$V" arm64 \
    "$(awk 'NR==1 {print $1}' "$SITE/dist/kosmos-$V-arm64.tar.gz.sha256" 2>/dev/null || true)" "${1:-8}" || exit 1
  if [ "${CUT_LINUX:-}" = yes ]; then
    release_leftovers_guard_deploy "${HOST:-https://installkosmos.com}" "$V" linux-x64 \
      "$(awk 'NR==1 {print $1}' "$SITE/dist/kosmos-$V-linux-x64.tar.gz.sha256" 2>/dev/null || true)" "${1:-8}" || exit 1
  fi
}
_vdep_served_check 7b
# The `|| exit 1` is load-bearing under this script's `set -e`: calling the function
# in a tested context (the `|| ...`) suspends errexit for its whole body, so its
# internal non-ff retry loop runs all attempts instead of aborting the cut on the
# first rejected push. Do NOT change this to a bare `SITE_SHA="$(...)"`.
SITE_SHA="$(site_commit_on_fresh_main "$SITE" "$_site_commit_msg" "$BUILD_ROOT" 5 "$_site_paths" "$V" "$REPO")" || exit 1
# Verify the pushed commit actually carries every release file, and that our
# versions entry landed on the FRESH page (the re-insert worked): a content check
# on the sha that will deploy, not on the shared working tree.
# shellcheck disable=SC2086
for _p in $_site_paths; do
  git -C "$SITE" cat-file -e "$SITE_SHA:$_p" 2>/dev/null || { echo "the pushed release commit $SITE_SHA is missing '$_p'"; exit 1; }
done
# release_versions_entry_present (tools/lib/site-push.sh) captures + case-matches,
# with NO pipe: `git show | grep -q` would SIGPIPE-abort under this script's pipefail
# on the ~269KB versions.html (the entry is at the top, grep -q exits early). The
# `if !` context also suspends set -e inside the function so its own read-guard works.
if ! release_versions_entry_present "$SITE" "$SITE_SHA" "$V"; then
  echo "the pushed versions.html has no entry for $V; the re-insert did not land"; exit 1
fi
# Best-effort: bring the shared checkout back toward clean + current. The release
# files are safely on origin/main now, so discard our working-tree copies of the
# STRICTLY cut-owned artifacts (the channel pointer, the manifest, the channel's
# installer pair $SETUP_FILE and $SETUP_FILE.sha256) -- those are generated only by the cut, so discarding them cannot
# lose anyone's work -- then fast-forward local main to the pushed tip. NEVER abort
# the cut on a cleanup miss: the release is already pushed and step 8 deploys from
# SITE_SHA.
#
# 🛑 WHY A LEFT-BEHIND CHECKOUT IS HARMLESS, stated precisely (there is NO
# `reset --hard` in this script -- do not add a comment claiming one). If colleague
# work or the deliberately-kept dirty versions.html blocks the ff below, the checkout
# is left BEHIND origin/main -- NOT diverged. That never breaks a future cut, because
# site_commit_on_fresh_main ALWAYS fetches origin/main fresh and rebuilds the release
# commit on it (it never pushes local main), and the cut regenerates the cut-owned
# files every run, so working-tree drift never reaches origin. Getting the checkout
# itself current again is the OPERATOR's job before the next cut (the runbook's site
# `pull --rebase` step), not this script's.
#
# 🛑 versions.html is DELIBERATELY EXCLUDED from the discard. It is the ONE release
# path colleagues also edit (that contention is the whole premise of #2286's
# re-insert), so `git checkout -- versions.html` here could throw away an uncommitted
# colleague edit. Leaving it dirty is the safe choice: our entry is already on
# origin/main. (It does mean the operator clears versions.html when refreshing the
# site checkout before the next cut, which they do anyway to add the next entry.)
# Per-path (not `checkout -- $_site_paths`): the new versioned manifest is UNTRACKED
# in the local index (it only reaches origin/main via the temp index), and git
# refuses an ENTIRE multi-path checkout when any one pathspec matches no tracked
# file -- which would restore NOTHING and leave the tracked files dirty.
# shellcheck disable=SC2086
for _p in $_site_paths; do
  [ "$_p" = versions.html ] && continue
  git -C "$SITE" checkout -- "$_p" 2>/dev/null || true
done
rm -f "$SITE/dist/kosmos-$V-arm64.manifest.json" "$SITE/dist/kosmos-$V-arm64.manifest.json.sig"
# kosmos#7281 review 1 (W1): and the Linux family's committed paths, untracked locally until the checkout catches up,
# or the next pull refuses to overwrite them.
if [ "$CUT_LINUX" = yes ]; then
  for _p in $(release_linux_site_paths "$V"); do
    git -C "$SITE" ls-files --error-unmatch "$_p" >/dev/null 2>&1 || rm -f "$SITE/$_p"
  done
fi
# #5032: likewise a first staging cut's /setup-staging pair, untracked locally until the checkout catches up.
for _p in "$SETUP_FILE" "$SETUP_FILE.sha256"; do
  git -C "$SITE" ls-files --error-unmatch "$_p" >/dev/null 2>&1 || rm -f "$SITE/$_p"
done
# The kept-dirty versions.html will usually make this ff decline -- expected and safe
# (BEHIND, not diverged; the operator refreshes the checkout before the next cut).
git -C "$SITE" merge --ff-only "$SITE_SHA" >/dev/null 2>&1 \
  || echo "   note: left the site checkout BEHIND origin/main (a dirty versions.html or colleague work); it is not diverged, does not affect the next cut (which fetches fresh), and the operator refreshes it before the next cut"
echo "   site release commit pushed: $(git -C "$SITE" log --oneline -1 "$SITE_SHA")"

step "== 8. deploy, from an export of the COMMITTED site plus the named artifacts (#649) =="
# 🛑 NEVER THE WORKING TREE. This deployed $SITE itself, so a cut published
# whatever anybody had uncommitted in the shared checkout (a half-edited
# homepage twice during the 0.5.22 cut, caught by hand), and the gitignored
# release artifacts reached production only through that accident. The
# export is `git archive` of the sha 7b pushed (the pages as committed)
# plus each artifact class by name (tools/lib/site-deploy.sh says which and
# why), and it prints what the working tree holds that does NOT ship. It
# lives under BUILD_ROOT so the 2b trap removes it.
# ⚠️ The export has no .git, so the Vercel dashboard shows no commit for these
# deploys (the CLI reads <cwd>/.git for that); the manifest's "pages: commit"
# line below is the link from a deployment to its commit.
. "$REPO/tools/lib/site-deploy.sh"
_site_export="$BUILD_ROOT/site-export"
# 🔑 #1664: WHAT THIS SHIPS, stated HERE because the name does not say it and an
# experienced reader inferred the opposite from this line alone, filed a card,
# and proposed a fix that would have broken every install.
#
#   PAGES AND EVERYTHING TRACKED  come from the COMMIT ($SITE_SHA), via
#   `git archive`. A half-edited or uncommitted page in the shared site
#   checkout CANNOT ship. This is not a hazard; it is the guarantee.
#
#   dist/*.tar.gz AND dist/*.tar.gz.sha256  come from the WORKING TREE, on
#   purpose, because the release writes them there and git does not carry them.
#   `_site_carry_allowed` REFUSES any such file that is tracked, so the carry is
#   untracked-only, and `_site_left_behind` then prints everything the working
#   tree held that did not ship.
#
# 🛑 SO DO NOT "FIX" THIS INTO A COMMIT-ONLY DEPLOY. That removes the only path
# by which release artifacts reach the site.
# ✅ You would not get far: tools/test-site-deploy-export.sh already asserts BOTH
# halves, with controls -- "the versioned bundle pair ships" (the carry) and "the
# untracked stray does not ship" (the archive). A commit-only change reds there.
# This comment exists to stop the change being STARTED; that test exists to stop
# it LANDING. The card that prompted both was filed by a careful reader who had
# only this line to go on.
site_deploy_export "$SITE" "$_site_export" "$SITE_SHA" || { echo "could not export the site for deploy; nothing was deployed"; exit 1; }
# kosmos#8167: what deploys is the export, and the site checkout is shared, so a promote or a hand copy between 3c and
# here can change dist/Kosmos.pkg. On a staging cut the export's Kosmos.pkg must still be exactly the one served before
# this cut (3c recorded it), or nothing deploys. 9c then confirms the result on the wire.
if [ "$CUT_CHANNEL" = staging ]; then
  # The served Kosmos.pkg is read AGAIN here: a promote deployed from another box during this cut's long gates moves
  # it, and an export pinned to the 3c reading would then roll the Download button BACK to the older installer.
  # kosmos#9685: a function, because step 8 asks again before each retry of the deploy.
  # An UNREADABLE answer is asked again (3 reads, 10 s apart: a retry follows a network error); a different sha refuses at once.
  _vdep_pkg_check() {
    local _pkg_now="" _pkg_i
    for _pkg_i in 1 2 3; do
      _pkg_now="$(curl -fsSL -m 30 -H 'Cache-Control: no-cache' "${HOST:-https://installkosmos.com}/dist/$PKG_PROD_NAME.sha256" 2>/dev/null)" || _pkg_now=""
      _pkg_now="${_pkg_now%%[[:space:]]*}"
      [ -z "$_pkg_now" ] && [ "$_pkg_i" -lt 3 ] && { sleep 10; continue; }
      break
    done
    [ "$_pkg_now" = "$PKG_PROD_SERVED_SHA" ] \
      || { echo "the served $PKG_PROD_NAME is now ${_pkg_now:-unreadable} (${PKG_PROD_SERVED_SHA:0:12} at step 3c): it moved during this cut, a promote deployed elsewhere, or it could not be read. Deploying now would put the older one back; nothing was deployed. Re-run the cut (kosmos#8167)"; exit 1; }
  }
  _vdep_pkg_check
  _pkg_exp="$(pkg_triple_check "$_site_export/dist" "$PKG_PROD_NAME")" \
    || { echo "the site export has no whole $PKG_PROD_NAME triple (above), so this staging cut would drop or break the Download button's installer; nothing was deployed (kosmos#8167)"; exit 1; }
  [ "$_pkg_exp" = "$PKG_PROD_SERVED_SHA" ] \
    || { echo "the site export's $PKG_PROD_NAME (${_pkg_exp:0:12}) is not the one served before this cut (${PKG_PROD_SERVED_SHA:0:12}): something changed the site dist after step 3c (a promote, or a hand copy). A staging cut must not change the Download button's installer; nothing was deployed (kosmos#8167)"; exit 1; }
  echo "   the export's $PKG_PROD_NAME is the one served before this cut (${PKG_PROD_SERVED_SHA:0:12})"
fi
# kosmos#7281 review 1 (W2): the Linux pointer is committed, its tarball is carried from the working tree; a deploy
# without the tarball would serve a pointer that 404s. The pair must be in the export and verify there.
if [ "$CUT_LINUX" = yes ]; then
  release_linux_export_ok "$_site_export" "$V" || { echo "nothing was deployed"; exit 1; }
fi
# kosmos#6149: this deploy publishes BOTH pointers and BOTH installers at the site commit, including the prod ones a
# staging cut does not touch: none of them may be older than the setup floor.
# (setup-floor.sh was loaded at step 1a-floor and is not sourced again: its functions are already defined, and REPO
# is the frozen tree now.)
kosmos_setup_floor_tree_ok "the release's site export" "$_site_export" || { echo "nothing was deployed"; exit 1; }
# The filter that ACTUALLY ships is the export's; 3c read HEAD's early, and
# the sha can have moved since. Same evaluator, same refusal, on the real file.
set +e; _dep_dropped="$(pkg_upload_filter_excludes "$_site_export/.vercelignore")"; _dep_frc=$?; set -e
if [ "$_dep_frc" = 1 ]; then echo "the export has no .vercelignore; nothing was deployed"; exit 1
elif [ "$_dep_frc" != 0 ]; then echo "could not evaluate the export's .vercelignore (rc=$_dep_frc); nothing was deployed"; exit 1
elif [ -n "$_dep_dropped" ]; then echo "the export's .vercelignore would drop $_dep_dropped; nothing was deployed"; exit 1
fi
# #5471: refuse a mistyped landed-check override now, while nothing has been deployed.
site_deploy_landed_args_ok "${KOSMOS_DEPLOY_LANDED_TRIES:-24}" "${KOSMOS_DEPLOY_LANDED_WAIT_S:-15}" || { echo "nothing was deployed"; exit 1; }
# #5471: the record, BEFORE deploying, so it is in the log on every path (a Ctrl-C reaches this shell's
# own INT trap as well as vercel, and the trap moves the local copy out of the site, kosmos#9685).
_my_sha="$(awk 'NR==1 {print $1}' "$SITE/dist/kosmos-$V-arm64.tar.gz.sha256" 2>/dev/null || true)"   # set -e: a missing file must not end the cut here
echo "   (#5471 record) THIS cut's build is sha256 ${_my_sha:-<unreadable>}; once deployed it is served as ${HOST:-https://installkosmos.com}/dist/kosmos-$V-arm64.tar.gz.sha256 (equal: this cut landed; different: another build of $V is served)."
# kosmos#6620: the push itself refused a frozen tip; this asks origin/main again, just before vercel, so a freeze pushed
# from any machine since the site push stops the deploy. It narrows the window to the deploy itself and does not close
# it: a freeze (and its pin deploy) landing while vercel uploads is not seen here. A fetch that fails here is said and
# the cut goes on: the push-time check ran on a tip fetched moments ago. #7711: it runs again before each retry.
_vdep_freeze_check() {
  if pointer_freeze_fetch "$SITE"; then
    if git -C "$SITE" cat-file -e "origin/main:dist/POINTER_FROZEN" 2>/dev/null; then
      echo "the site's origin/main is FROZEN now (dist/POINTER_FROZEN, kosmos#6620), so this cut does not deploy; nothing was deployed. Its site commit is on origin/main: tools/pointer-freeze.sh status says what is frozen."
      exit 1
    fi
  else
    echo "   (#6620) could not fetch origin/main to re-check the pointer freeze before deploying; going on (the site push checked it moments ago)"
  fi
}
_vdep_freeze_check
# kosmos#8562: and again here, just before vercel (and before each retry, below): a build of $V that went live since 7b
# asked is not published over. Defined at 7b.
_vdep_served_check 8
# kosmos#9685: before a retry the helper runs these in a subshell, so a refusal there ends the retries, not the cut: its
# exit 1 comes back and the #5471 landed check below still asks whether the failed try went live late. And the
# helper first asks _vdep_landed_now, so a failed try that is already served is never deployed again.
# ⚠️ In that subshell set -e is off (it is the left side of a ||), so every refusal in these checks must be an explicit exit.
_vdep_before_retry() { _vdep_freeze_check; _vdep_served_check 8; [ "$CUT_CHANNEL" != staging ] || _vdep_pkg_check; }
_vdep_landed_now() { [ -n "$_my_sha" ] && site_deploy_serves_this_build "${HOST:-https://installkosmos.com}" "$SITE/dist/kosmos-$V-arm64.tar.gz.sha256" "kosmos-$V-arm64.tar.gz"; }
_vdep_rc=0
_vdep_once() { ( cd "$_site_export" && vercel deploy --prod --yes ); }
KOSMOS_VERCEL_BEFORE_RETRY=_vdep_before_retry KOSMOS_VERCEL_LANDED_IF=_vdep_landed_now KOSMOS_VERCEL_RETRY_FETCH_FAILED=1 KOSMOS_VERCEL_TMP="${BUILD_ROOT:-}" site_vercel_deploy "$_site_export" _vdep_once || _vdep_rc=$?
if [ "$_vdep_rc" != 0 ]; then
  # #5471: the CLI's own failure is not the answer; what is served is. LANDED means the served
  # kosmos-$V-arm64.tar.gz.sha256 is the one this cut wrote. Only a deploy carrying this cut's files can serve it: an
  # earlier attempt at $V passes a pointer check but not this, because no two bundles share bytes (see
  # site_deploy_serves_this_build). One Vercel deploy goes live as a whole (pages, pointer, installer and
  # artifacts together), so this cut's .sha256 being served means its deploy is live. That is the position a CLI
  # success must also reach since kosmos#8494 (the else branch below), so DEPLOYED=1 follows and
  # step 9 verifies everything a user receives, with its own retries. One host serves every channel (a
  # staging cut differs only in its pointer file), so this reads the HOST step 9 reads. Asked up to
  # KOSMOS_DEPLOY_LANDED_TRIES times, KOSMOS_DEPLOY_LANDED_WAIT_S apart (default 24 x 15 s: about 6 min,
  # up to about 18 min if every fetch times out at -m 30). Not seen landing: DEPLOYED stays unset and the
  # trap restores, exactly as before.
  echo "   vercel deploy exited $_vdep_rc (#5471). Before any revert or re-cut, compare the served .sha256 with this cut's sha, printed above."
  # An interrupt or terminate that reached vercel alone (130/143): somebody meant to stop, so do not wait.
  # A terminal Ctrl-C usually also reaches this script's own INT trap, which ends the cut before this line.
  # 137 (KILL, often out of memory) is NOT here: a vercel killed after its upload is the case this card
  # is about, so it is polled like any other failure.
  case "$_vdep_rc" in
    130|143) echo "vercel deploy was stopped by a signal (exit $_vdep_rc); not waiting to see whether it landed"; exit "$_vdep_rc" ;;
  esac
  [ -n "$_my_sha" ] || { echo "this cut's own kosmos-$V-arm64.tar.gz.sha256 cannot be read, so whether it landed cannot be checked"; exit "$_vdep_rc"; }
  echo "   checking whether this cut's build is served anyway before calling it a failure (up to about $((10#${KOSMOS_DEPLOY_LANDED_TRIES:-24} * 10#${KOSMOS_DEPLOY_LANDED_WAIT_S:-15}))s of waiting plus each check's fetch; a failure before any upload waits too, and Ctrl-C ends the wait safely: the trap restores as on any failure)"
  if site_deploy_landed "${KOSMOS_DEPLOY_LANDED_TRIES:-24}" "${KOSMOS_DEPLOY_LANDED_WAIT_S:-15}" \
       site_deploy_serves_this_build "${HOST:-https://installkosmos.com}" "$SITE/dist/kosmos-$V-arm64.tar.gz.sha256" "kosmos-$V-arm64.tar.gz"; then
    echo "   THE DEPLOY LANDED although vercel deploy exited $_vdep_rc: the served kosmos-$V-arm64.tar.gz.sha256 is this cut's. Continuing as a successful deploy; step 9 verifies the rest (#5471)."
  else
    # 10# is safe here only because step 1 and step 8 validated the value (site_deploy_landed_args_ok).
    echo "vercel deploy exited $_vdep_rc and this cut's $V build was not seen served after $((10#${KOSMOS_DEPLOY_LANDED_TRIES:-24})) checks. It may still land."
    [ -z "${SITE_VERCEL_RETRY_REFUSED:-}" ] || echo "   The cause: a check before the retry refused, printed above, so no retry was made (kosmos#9685)."
    echo "   Before any revert or re-cut: compare the served .sha256 with this cut's sha, printed above ($_my_sha). The local copy is about to be moved aside, out of the site (kosmos#9685)."
    echo "   If it did land: do not revert or re-cut; before any promote, fast-forward $SITE to origin and fetch the served tarball pair back into its dist (docs/releasing.md, after a failed cut)."
    echo "   This cut now restores the site checkout and moves its local tarball aside if it created it, as on any failure before step 8 finished; its \"moved aside: ... (this cut created it and never served it ...)\" lines (or \"removed: ...\", when the move failed) mean \"not seen served\". A build kept there is the one this cut tested (kosmos#9685)."
    exit "$_vdep_rc"
  fi
else
  # kosmos#8494: an exit 0 is not a deployment either. On the 0.8.05 cut (2026-11-13) the CLI uploaded 83.5 of 111.3
  # MB over a slow uplink and returned 0 with no deployment made; step 8 set DEPLOYED=1 on the exit code alone and
  # step 9 found the old pointer six times. So a CLI success is checked the same way a failure is (#5471): this cut's
  # own .sha256 served. A real deploy goes live as a whole when the CLI returns, so this is usually one fetch.
  [ -n "$_my_sha" ] || { echo "vercel deploy exited 0, but this cut's own kosmos-$V-arm64.tar.gz.sha256 cannot be read, so whether it was deployed cannot be checked (kosmos#8494)"; exit 1; }
  echo "   vercel deploy exited 0; checking that this cut's build is served before calling it deployed (kosmos#8494; usually one check, at most about $((10#${KOSMOS_DEPLOY_LANDED_TRIES:-24} * 10#${KOSMOS_DEPLOY_LANDED_WAIT_S:-15}))s of waiting plus each check's fetch; Ctrl-C ends the wait safely: the trap restores as on any failure)"
  if site_deploy_landed "${KOSMOS_DEPLOY_LANDED_TRIES:-24}" "${KOSMOS_DEPLOY_LANDED_WAIT_S:-15}" \
       site_deploy_serves_this_build "${HOST:-https://installkosmos.com}" "$SITE/dist/kosmos-$V-arm64.tar.gz.sha256" "kosmos-$V-arm64.tar.gz"; then
    echo "   vercel deploy exited 0 and this cut's build is served (kosmos#8494): the served kosmos-$V-arm64.tar.gz.sha256 is this cut's."
  else
    echo "vercel deploy exited 0, but no deployment of this cut's $V build was seen served after $((10#${KOSMOS_DEPLOY_LANDED_TRIES:-24})) checks (kosmos#8494): the upload may not have become a deployment, or it may still land."
    echo "   Before any revert or re-cut: compare the served .sha256 with this cut's sha, printed above ($_my_sha). The local copy is about to be moved aside, out of the site, if this cut created it (kosmos#9685)."
    echo "   If it did land: do not revert or re-cut; before any promote, fast-forward $SITE to origin and fetch the served tarball pair back into its dist (docs/releasing.md, after a failed cut)."
    echo "   This cut now restores the site checkout and moves its local tarball aside if it created it, as on any failure before step 8 finished; its \"moved aside: ... (this cut created it and never served it ...)\" lines (or \"removed: ...\", when the move failed) mean \"not seen served\". A build kept there is the one this cut tested (kosmos#9685)."
    exit 1
  fi
fi
# kosmos#8562: step 8 has SEEN this cut's build served (kosmos#8494), so from here a re-cut of $V must bump: recorded in
# the site's .git, where step 1g of a later cut reads it.
release_leftovers_mark_served "$SITE" "$V"
DEPLOYED=1   # step 8 finished: the site checkout now claims what is served, so the trap leaves it
# #1548: the pre-cut pointer backup lives under BUILD_ROOT, which the EXIT trap removes
# on every path, so there is nothing to clean up in the site checkout here. (On a
# failure before this line, the trap's release_site_restore reads it first.)
step "== 9. verify what is SERVED, from the code that fetches it =="
# ⚠️ Retried, because a deploy is live before every edge has it, and a single
# read cannot tell "not published" from "not yet".
SERVED_OK=0
for i in 1 2 3 4 5 6; do
  # #2036: verify the CHANNEL pointer ($POINTER_FILE) names this version. In the default
  # staging channel this checks dist/latest-staging.json; the versioned-artifact, sha,
  # setup and tmux checks in verify-served.sh are pointer-independent and unchanged.
  # #5032: and the channel's installer (KOSMOS_VERIFY_SETUP), /setup-staging on a staging cut.
  if KOSMOS_VERIFY_POINTER="$POINTER_FILE" KOSMOS_VERIFY_SETUP="$SETUP_FILE" SITE="$SITE" REPO="$REPO" bash "$REPO/tools/verify-served.sh"; then SERVED_OK=1; break; fi
  echo "   (attempt $i did not match; waiting)"
  sleep 10
done
if [ "$SERVED_OK" != 1 ]; then
  echo "SOMETHING A USER RECEIVES IS STILL WRONG AFTER SIX READS"
  exit 1
fi
# #2036: a STAGING cut must NOT have moved prod. Assert the prod pointer (latest.json) does
# NOT name this version -- it still serves the prior release until an explicit promote. This
# is the guard that prevents the 0.6.25 class (a cut reaching every user directly). The prod
# escape hatch (KOSMOS_CUT_CHANNEL=prod) writes latest.json itself, so it is exempt.
if [ "$CUT_CHANNEL" = staging ]; then
  _prod_ptr="$(curl -fsS -H 'Cache-Control: no-cache' "${HOST:-https://installkosmos.com}/dist/latest.json" 2>/dev/null || true)"
  if [ -z "$_prod_ptr" ]; then
    # Not fail-open: say the read was inconclusive rather than letting an empty body pass as
    # "unchanged". The real guarantee is structural -- a staging cut never writes or commits
    # dist/latest.json (the pointer write and _site_paths are gated to the channel pointer) -- so
    # this network read is a belt-and-suspenders confirmation, and its absence is not a failure.
    echo "   (could not read the served prod latest.json to confirm; the structural guarantee still holds -- a staging cut never writes or commits latest.json)"
  elif printf '%s' "$_prod_ptr" | grep -q "\"$V\""; then
    echo "   PROD POINTER latest.json ALREADY NAMES $V after a STAGING cut -- prod should be untouched. Refusing." >&2
    exit 1
  else
    echo "   prod pointer (latest.json) unchanged -- $V is on staging only, awaiting promote"
  fi
fi

step "== 9b. the served bundle is the frozen tree, file by file (#597) =="
# The log's "built <sha>" is measured here rather than remembered: every
# tree-derived file in the versioned tarball people download (app/ and the
# top-level bin/kosmos) equals the frozen tree, web/index.html after the one
# substitution the build makes.
# ⚠️ RETRIED like step 9, and for the same reason: step 9 hit one edge; the
# edge THIS fetch lands on can still be a beat behind, and a single try would
# raise "not the tree that was tested" as a false alarm on cache lag rather
# than a real mismatch. Six reads, then it is real.
_served_tgz="$(mktemp)"
_bundle_ok=0
# #610 nit 1: the loop reaches its failure for THREE distinct causes, and the old
# single message ("not the tree that was tested") named only the last one, so a
# corrupt download or a persistent curl failure read as a content mismatch. Split
# the combined condition so each attempt records which cause it hit, and name it in
# the final message. release_bundle_matches_tree returns 0 = match, 1 = per-file
# content mismatch (it prints the per-file diffs), 2 = unreadable/malformed/missing
# app|bin member, or a broken derivation (it prints its own reason). curl failing at
# all is the third, separate cause.
_bundle_cause="no attempt ran"
for i in 1 2 3 4 5 6; do
  if ! curl -fsSL -m 120 "${HOST:-https://installkosmos.com}/dist/kosmos-$V-arm64.tar.gz" -o "$_served_tgz"; then
    _bundle_cause="the served tarball could not be downloaded (curl failed) - a network/host problem, not a bundle mismatch"
    echo "   (attempt $i: $_bundle_cause; waiting)"; sleep 10; continue
  fi
  # `|| _m=$?` keeps this set -e safe AND captures the code the combined `&&` threw away.
  _m=0; release_bundle_matches_tree "$_served_tgz" "$BUILD" "$TUNNEL_SHA" "$NATIVE_APP_SHA" sealed "anchor apple generic and certificate 1[field.1.2.840.113635.100.6.2.6] and certificate leaf[subject.OU] = \"${KOSMOS_SIGN_TEAM_ID:?signing-identity.sh was not sourced}\"" "$SE_SHA" "$KC_SHA" || _m=$?   # #5896, as at step 4b
  if [ "$_m" = 0 ]; then _bundle_ok=1; break; fi
  if [ "$_m" = 2 ]; then _bundle_cause="the served tarball is unreadable, malformed, or missing an app/ or bin/ member (see the reason above) - NOT a per-file content mismatch"
  else _bundle_cause="the served bundle's contents differ from the frozen tree (see the per-file diffs above)"; fi
  echo "   (attempt $i: $_bundle_cause; waiting)"; sleep 10
done
rm -f "$_served_tgz"
if [ "$_bundle_ok" = 1 ]; then
  echo "   the served kosmos-$V-arm64.tar.gz is ${SHA:0:12}: every tree file (app/ and bin/kosmos) matches, the connector is ${TUNNEL_SHA:0:12}, and the native app is ${NATIVE_APP_SHA:0:12}${SE_SHA:+, and the Secure Enclave admin signer is ${SE_SHA:0:12}}${KC_SHA:+, and the keychain lock check is ${KC_SHA:0:12}}"
else
  echo "THE SERVED BUNDLE DID NOT VERIFY AGAINST THE TREE THAT WAS TESTED (${SHA:0:12}) AFTER SIX READS: $_bundle_cause"; exit 1
fi

step "== 9c. the served installer .pkg is the one step 3c left in the site dist (#638, B guard) =="
# Step 3c decided from the site's working copy; this reads the SERVED host,
# because the deploy carries the pkg by name from an export (step 8) and an
# edge can serve the prior pair (Kosmos.pkg and its .sha256 share one cache).
# Four facts, all from the wire, and the red names the one that failed: the
# served inputs sidecar is the source's, the served pkg's bytes are the served
# checksum's, the sidecar vouches for those bytes, and those bytes are the
# site dist's. Retried like 9 and 9b: cache lag is not staleness until six
# reads agree. ⚠️ NO BARE `x="$(curl ...)"` CAPTURES: under set -e a 404 on
# the first read (a path that has never existed on the edge, exactly this
# step's first run) would kill the script before the loop retried, and the
# six-read message would never print. Every fetch lands in a file inside the
# if chain, the same shape as step 4's tar guard and step 9b. The temp dir
# lives under BUILD_ROOT so the EXIT trap from 2b removes it if the cut dies
# before the function's own rm runs.
# kosmos#8167: checked PER NAME. Each name 3c manages for this channel must serve the SOURCE's inputs.
# On a staging cut, Kosmos.pkg (the Download button's file) is also read: it must be the bytes the
# export carried AND hash to PKG_PROD_SERVED_SHA, the served sha 3c recorded before this cut deployed.
# The export alone is not enough, because the export copies whatever the site dist held.
# _pkg_served_check <name> <source|unchanged>: 0 = the six-read loop agreed, 1 = it did not; the
# failing fact is left in _pkg_fact.
_pkg_served_check() {
  local name="$1" mode="$2" i real
  _pkg_ok=0; _pkg_fact=""
  _pkg_dir="$(mktemp -d "$BUILD_ROOT/pkg9c.XXXXXX")" || { _pkg_fact="could not make a temp dir under $BUILD_ROOT"; return 1; }
  for i in 1 2 3 4 5 6; do
    _pkg_fact="the served $name inputs sidecar could not be fetched"
    if curl -fsSL -m 30 -H 'Cache-Control: no-cache' "${HOST:-https://installkosmos.com}/dist/$name.inputs" -o "$_pkg_dir/inputs"; then
      _pkg_fact="the served $name inputs ($(pkg_sidecar_inputs "$_pkg_dir/inputs" | cut -c1-12)) are not the source's (${_pkg_want:0:12})"
      if [ "$mode" = unchanged ] || [ "$(pkg_sidecar_inputs "$_pkg_dir/inputs")" = "$_pkg_want" ]; then
        _pkg_fact="the served $name or its .sha256 could not be fetched"
        if curl -fsSL -m 120 "${HOST:-https://installkosmos.com}/dist/$name" -o "$_pkg_dir/pkg" \
           && curl -fsSL -m 30 "${HOST:-https://installkosmos.com}/dist/$name.sha256" -o "$_pkg_dir/sha256"; then
          real="$(_pkg_hash < "$_pkg_dir/pkg" | awk '{print $1}')"
          _pkg_fact="the served $name's bytes (${real:0:12}) are not its served checksum's ($(awk '{print substr($1,1,12)}' "$_pkg_dir/sha256"))"
          if [ "$real" = "$(awk '{print $1}' "$_pkg_dir/sha256")" ]; then
            _pkg_fact="the served $name sidecar vouches for other bytes ($(pkg_sidecar_pkgsha "$_pkg_dir/inputs" | cut -c1-12)) than the served pkg's (${real:0:12})"
            if [ "$(pkg_sidecar_pkgsha "$_pkg_dir/inputs")" = "$real" ]; then
              _pkg_fact="the served $name is not the one the export deployed (an edge is holding the prior pair, or this cut changed a file it must not)"
              # Against the EXPORT's copy (the file that deployed; a real copy
              # under BUILD_ROOT, not a link), not the shared working tree, which
              # can be replaced in place during the ten-minute wait.
              if cmp -s "$_pkg_dir/pkg" "$_site_export/dist/$name"; then
                _pkg_fact="the served $name (${real:0:12}) is not the one served before this cut (${PKG_PROD_SERVED_SHA:0:12})"
                if [ "$mode" != unchanged ] || [ "$real" = "$PKG_PROD_SERVED_SHA" ]; then _pkg_ok=1; break; fi
              fi
            fi
          fi
        fi
      fi
    fi
    echo "   (attempt $i, $name: $_pkg_fact; waiting)"
    sleep 10
  done
  rm -rf "$_pkg_dir"
  [ "$_pkg_ok" = 1 ]
}
for _pkg_name in $PKG_NAMES; do
  if _pkg_served_check "$_pkg_name" source; then
    case " $PKG_NAMES_PUBLISHED " in
      *" $_pkg_name "*) echo "   the served $_pkg_name is the one published in 3c: inputs ${_pkg_want:0:12}, checksum agrees, sidecar vouches for these bytes" ;;
      *) echo "   the served $_pkg_name is current: inputs ${_pkg_want:0:12} match source, checksum agrees, sidecar vouches for these bytes" ;;
    esac
  else
    case " $PKG_NAMES_PUBLISHED " in
      *" $_pkg_name "*) echo "THE SERVED INSTALLER $_pkg_name IS NOT THE ONE 3c PUBLISHED, AFTER SIX READS: $_pkg_fact." ;;
      *) echo "THE SERVED INSTALLER $_pkg_name IS NOT THE SITE DIST'S (3c did not rebuild it), AFTER SIX READS: $_pkg_fact." ;;
    esac
    echo "   Either the deploy did not carry dist/$_pkg_name* or an edge is holding the prior pair."; exit 1
  fi
done
if [ "$CUT_CHANNEL" = staging ]; then
  if _pkg_served_check "$PKG_PROD_NAME" unchanged; then
    echo "   the served $PKG_PROD_NAME is the one this staging cut left alone: the Download button's installer did not move (kosmos#8167)"
  else
    echo "THE SERVED $PKG_PROD_NAME IS NOT THE ONE THIS STAGING CUT LEFT IN THE SITE DIST, AFTER SIX READS: $_pkg_fact."
    echo "   A staging cut must not change the installer the Download button serves (kosmos#8167)."; exit 1
  fi
fi

step "== 9d. the served manifest answers for the served bytes (#776) =="
# The manifest the build wrote (step 4) was committed beside the pointer (7b)
# and deployed (8); this reads BOTH back from the wire and checks the
# artifact's sha and every file's sha against it. Not a volunteer's check
# after the fact: a cut is not done until the served bytes are the ones the
# build recorded. Small cuts, many times a day (Josh, 2026-08-25), is exactly
# when a check that depends on someone being awake stops happening.
if ! KOSMOS_REQUIRE_SIG=1 bash "$REPO/tools/verify-manifest.sh" "$V"; then
  echo "THE SERVED MANIFEST DOES NOT ANSWER FOR THE SERVED BYTES. The pointer is live; what it points at is not what the build recorded. Do not announce this cut; read the mismatch above."
  exit 1
fi

step "== 9e. the served artifact, audited from OUTSIDE the build (Splinter's check, owned by the cut since 2026-08-26) =="
# Every check above ran inside the build or read back what the build recorded.
# #927 is what that blind spot costs: a dead Applications icon shipped for
# eighteen releases because the build's own selftest ran on a macOS 26 host
# and could not see a macOS 26 floor. This fetches the SERVED pointer, tarball
# and installer and asks the bytes: floor on every Mach-O it finds (discovers,
# never enumerates), signatures, the .sha256's name, /setup against the site,
# known-prefix credentials, with its own controls. 0.5.47 through 0.5.60
# shipped with nobody running it; a step nobody has to remember is the fix.
# It runs AFTER the flip, against what is served, never the staged tree; a red
# here leaves the pointer live and the record line reads served=1 exit=1,
# which is the honest state: served, and failed the outside audit.
# --repo is the SHARED checkout (MAIN_REPO), not the frozen build tree: the
# check compares served /setup against ../chaoskosmos-site beside the repo,
# and the build tree has no site beside it. 0.5.65's 9e reported that check
# UNPROVEN and failed the cut on a sound artifact for exactly this reason.
# #5032: and the channel's installer, /setup-staging on a staging cut (its floor is this tree's).
# #12037: and the tarball of the version THIS cut served. Without --version the check reads latest.json, the prod
# pointer, so a staging cut audited the previous prod build (0.8.81's 9e failed on 0.8.80's bytes; 0.8.82's passed on
# 0.8.81's). Both channels serve dist/kosmos-$V-arm64.tar.gz, so the version alone names the right bytes.
if ! KOSMOS_VERIFY_SETUP="$SETUP_FILE" bash "$REPO/tools/kosmos-artifact-check.sh" --repo "$MAIN_REPO" --version "$V"; then
  echo "THE SERVED ARTIFACT FAILED THE OUTSIDE AUDIT (the lines above say which check). The pointer is live. Do not announce this cut as verified; read the red, and bump rather than republish if bytes must change."
  exit 1
fi

step "== 10. the board on THIS Mac, if it runs from this repo or the libexec deploy (#1164) =="
# 🛑 Installs update themselves from what step 9 verified; the developer's own
# board runs the repo under launchd and never did, so every release left it
# serving the previous code until somebody noticed (#360). Gated on the job
# existing AND running from this repo; it says which case it found.
# ⚠️ #2087: a generous deadline HERE, because this runs on a LOADED release machine
# (the full suite + a full build + a sandboxed install just ran). restart-local-board.sh
# already passes a slow-but-healthy board that flips late (exit 0) and only reds a board
# that NEVER serves the new version -- but its 45s default was measured too short under a
# cut's load: 0.6.27's board flipped at ~50s and read as "never served", failing a cut
# whose bytes had already shipped and verified at steps 8-9. 120s keeps the #360 catch
# (a genuinely stale board still reds, just later) while a slow-but-fine board no longer
# false-reds. Costs nothing on a healthy cut (the check exits the instant the board flips),
# and an operator env override still wins.
#
# 🔑 #1164: BEFORE the restart, if THIS Mac's board runs from the LIBEXEC DEPLOY
# (shape (b) -- WD == install-board.sh's DEST), refresh that deployed copy from THIS
# cut's tree, so the restart below brings the board back on the code this cut just
# published rather than the previously deployed version. Three board shapes exist
# across the fleet and this step must act on ONLY one of them:
#   (a) repo working tree -- WD == the shared checkout. No deploy: the board already
#       runs the tree; restart-local-board.sh restarts it (the #360 path). Untouched here.
#   (b) libexec deploy    -- WD == the DEST below. THIS is the only case that deploys.
#   (c) end-user bundle    -- runs `/bin/bash .../.local/share/kosmos/bin/kosmos start`;
#       its launchd job has NO working-directory line, so WD parses EMPTY. Untouched.
# 🛑 FAIL SAFE: we deploy ONLY when the live job's working directory is EXACTLY the
# DEST -- any empty/foreign/unrecognised WD (which is what shape (c) and a bundle box
# like a normal user's Mac present) is left completely alone. We NEVER repoint a
# repo-tree or bundle board to libexec as a side effect of a cut; an (a)->(b) cutover
# is a deliberate human step. The shape signal is read the SAME way
# restart-local-board.sh reads it (launchctl print -> `working directory = `).
# ⚠️ IF THE DEPLOY FAILS THE CUT REDS (set -e), on purpose: a failed deploy leaves DEST
# stale, and the restart below verifies the board against DEST's OWN version -- so it
# would pass a stale board green. Reding here is the only place a failed libexec deploy
# is caught, exactly as step 11 reds a stale CLI it cannot refresh.
# 🔑 SOURCE IS THE FROZEN TREE ($REPO == $BUILD here), not $MAIN_REPO: the shared
# checkout can be fast-forwarded past this cut's sha mid-run (the freeze notice warns of
# it), which would deploy a version OTHER than the one steps 8-9 just verified -- the
# same reasoning step 11 uses to source the CLI from the frozen tree.
_board_libexec="$(board_shape_libexec_default)"
_board_info="$(launchctl print "gui/$(id -u)/com.kosmos.board" 2>/dev/null || true)"
_board_wd="$(board_shape_working_dir "$_board_info")"
# #2860: this cut acts on shape (b) ONLY. Pass an empty repo-tree arg so board_shape_of
# can only return `libexec` (WD == the DEST) or `other` -- an (a) repo-tree board is left
# for restart-local-board.sh, exactly as before. Same classifier restart uses.
if [ "$(board_shape_of "$_board_wd" "" "$_board_libexec")" = libexec ]; then
  step "== 10a. refresh the libexec-deployed board from this cut (#1164) =="
  echo "   com.kosmos.board runs from the libexec deploy ($_board_libexec); refreshing it from the frozen tree before the restart"
  bash "$REPO/deploy/install-board.sh" --refresh-only
fi
KOSMOS_BOARD_WAIT_SECS="${KOSMOS_BOARD_WAIT_SECS:-120}" bash "$MAIN_REPO/tools/restart-local-board.sh"

step "== 11. the installed kosmos CLI on THIS Mac =="
# 🛑 Same #360 shape as step 10, for the COMMAND rather than the board (#1758).
# An in-app update swaps app/, never bin/, so the `kosmos` an agent runs stays
# whatever the first install put there: #1674 (`kosmos reply --help` sent as a
# message) merged, shipped in the bundle the comparator above already verifies,
# and still bit an agent the next day, because agents run that binary, not the
# repo or the bundle. This refreshes an installed CLI to install/kosmos and
# byte-verifies it; it leaves the repo's own copy and a CLI-less Mac alone, and
# REFUSES (reds the cut under set -e) if it finds a stale install it cannot
# refresh -- a silent skip here is the exact defect. tools/test-refresh-local-cli.sh
# proves both the refresh and the refusal arm.
# 🔑 SOURCE IS THE FROZEN TREE, not the shared checkout. $BUILD is what step 7's
# comparator verified the served bundle against, so sourcing from $BUILD/install/
# kosmos makes the installed CLI byte-identical to what this cut published; a
# shared-checkout source ($MAIN_REPO) could have been fast-forwarded past $SHA
# mid-run (the freeze notice warns of exactly this) and install a CLI that does
# not match the served bundle. The script still runs from $MAIN_REPO so its
# repo-copy gate protects a dev whose `kosmos` is the shared checkout's own copy.
REFRESH_CLI_SOURCE="$BUILD/install/kosmos" bash "$MAIN_REPO/tools/refresh-local-cli.sh"

# #2036: in the staging channel the build is NOT live to users -- it is on latest-staging.json,
# held for a fresh-user verify + an explicit promote. Print the exact hand-off so this is never
# silent. A prod-channel cut (the current default) skips this: it already moved prod.
if [ "$CUT_CHANNEL" = staging ]; then
  echo ""
  echo "== $V is on STAGING, NOT prod =="
  echo "   Prod (latest.json, and the /setup installer) still serves the prior release; nothing users have updates to $V yet."
  echo "   To take $V to prod, on a FRESH (no-token) machine or account -- NOT this build machine,"
  echo "   which holds a board token and so is blind to the no-token failure class that killed 0.6.25:"
  echo "     1. install/update it on the staging channel:"
  echo "          fresh install:  curl -fsSL ${HOST:-https://installkosmos.com}/setup-staging | KOSMOS_UPDATE_CHANNEL=staging sh"
  echo "                          (the var goes on the sh, NOT on curl: an env prefix binds to the LEFT of a pipe,"
  echo "                           so putting it before curl sets it for curl and setup then installs PROD)"
  echo "          existing box:   set AGENT_WORKFORCE_UPDATE_CHANNEL=staging for its auto-updater"
  echo "     2. exercise it: open the board and click (a person, or an agent driving a browser)"
  echo "     3. Linux (kosmos#7942): run both, from main, and wait for green; promote refuses without them:"
  echo "          gh workflow run linux-family-install-7281.yml -f channel=staging"
  echo "          gh workflow run linux-promote-check-7933.yml"
  echo "     4. promote:  tools/promote-channel.sh \"$SITE\" <that-board's-port>"
  echo "        (promote-channel HOLDS unless a FRESH session can use the board -- the #2063 gate)"
  echo "   Rollback is a pointer flip, no rebuild: restore the prior pointer AND the installer it names, by hand"
  echo "   (#5032: deploy-site.sh refuses a /setup that does not hash to the pointer's setup_sha256; the prior"
  echo "   installer is the setup pair committed with that pointer, docs/staging-channel.md step 5). Promoting a"
  echo "   PRIOR staging pointer refuses once a newer staging cut replaced setup-staging; restore by hand instead."
  echo "   (#5032 transition: staging boxes still on a build before #5032 update with /setup, prod's installer,"
  echo "   until they run a build carrying it, so test THIS cut's installer with a FRESH install from /setup-staging.)"
fi

# #2159: on a PROD cut the build is now live to users, so generate the release-notes social posts.
# post-release-notes.sh is DRY-RUN by default and CANNOT auto-publish without a deliberate
# multi-gate enable (KOSMOS_SOCIAL_AUTOPOST=1 + live creds + a one-time approval marker), so a prod
# cut previews the notes and a bad note can never auto-publish. A staging cut does not call it (not
# live). Best-effort: the release already shipped, so a hook non-zero must not fail the cut.
if [ "$CUT_CHANNEL" = prod ]; then
  echo ""
  # kosmos#7349: a prod cut moves prod as a promote does, so the What's New pool is now behind what prod serves, and
  # the next cut stops at its first What's New check until a fresh build merges. Said where the operator can act.
  echo "NEXT: prod serves $V now, so node tools/whats-new-pool.js build <the next cut's version> on a branch, merged to main. It records $V's highlights as shown; until it merges, the next cut stops at its What's New check (kosmos#7349)."
  # kosmos#9779: an opt-out cut that shipped no What's New, and is the very next version after the pool's lastProd,
  # does not stop the next cut: its prod-check lets it through and its build records it, both read at $V's own commit.
  [ "${KOSMOS_CUT_NO_WHATS_NEW:-}" != "1" ] || echo "      (this cut ran with KOSMOS_CUT_NO_WHATS_NEW=1: if web/whats-new.json at this cut's commit is missing, or for another version with no \"also\" naming $V (so the app showed no window), and $V is the very next version after the pool's lastProd, the next cut lets it through, but still run the build above before the cut after that (another such cut first would leave two versions to record by hand); if its file names $V but the window could not draw it, record it with node tools/whats-new-pool.js shown $V --promoted --none; otherwise (a file for $V that the window draws, or whose highlights are all Windows-only) build as above, kosmos#9779)"
  KOSMOS_RELEASE_IS_PROD=1 KOSMOS_SITE="$SITE" bash "$MAIN_REPO/tools/post-release-notes.sh" "$V" --publish \
    || echo "post-release-notes: hook returned non-zero (the release still shipped; this is best-effort)"
fi
# kosmos#6831: the cut reached its end; the EXIT trap reads this to tell a finished cut from one that died.
_REL_FINISHED=1
