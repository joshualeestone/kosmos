#!/bin/bash
# The live-cut guard shown red, green and unable to answer (#708).
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
. "$HERE/lib/cut-guard.sh"
# #4609: this file tests the waits and the queue, so it starts from none of their controls, however it is run (under
# run-tests.sh, which also drops them, or directly, as `yarn test:shell` does). An inherited KOSMOS_NO_WAIT alone reds
# 19 arms; an inherited KOSMOS_TESTS_IGNORE_SUITE reds the #4498 queue arms. Each arm sets what it needs. The lib's own
# list, plus the other guards' overrides this file also exercises.
unset $KOSMOS_WAIT_CONTROL_VARS KOSMOS_HARNESS_IGNORE_SUITE KOSMOS_CUT_IGNORE_HARNESS KOSMOS_HARNESS_IGNORE_CUT
T="$(mktemp -d "${TMPDIR:-/tmp}/test-cut-guard.XXXXXXXXXX")"; trap 'kill "${SUITE:-}" 2>/dev/null; rm -rf "$T"' EXIT
# A pid proven dead at runtime (#4206 review 11). The guards now run a real lsof and ancestry walk on
# every candidate, so a fixed probe pid is only safe where it cannot be handed out: 99999 holds on
# macOS (pids stop at 99998) but not on Linux (pid_max is often 4194304). A reused pid would need the
# counter to wrap within this run.
( : ) & DEAD=$!; wait "$DEAD"
# #4609: a stand-in for a RUNNING suite must be a live process, because the suite check now drops a candidate that is
# gone (ESRCH): a waiter's subshell that exited between pgrep and the walk was counted as a live suite. $DEAD stays the
# stand-in for the release, browser and harness arms, which do not check that a candidate exists.
# #6710: the long-lived stand-in controls in this file are bounded waits (perl select), not `sleep N`, so a
# stray `pkill -f sleep` (which matches any command line that contains "sleep") cannot end one mid-test; a
# perl select still ends by itself if cleanup never runs. q_ready's default glob (in q_ready itself) is `perl*` to match.
# NOT converted (documented on #6710): the `--sleep N` seams of the fixture test-install.sh / run-tests.sh
# (the real installer CLI, matched by script name, degrading to a SKIP if killed) and the fake run-tests.sh
# busy-loop `while :; do sleep 1`.
perl -e 'select(undef, undef, undef, 3600)' </dev/null >/dev/null 2>&1 & SUITE=$!
# #1796: isolate the run-marker dir so the always-on marker arm reads THIS test's
# fixtures, never a real marker a live run on this box may have left in the default
# /tmp dir. The existing arms below get an empty dir (marker arm inert); the marker
# arms at the end point it at populated fixtures.
export KOSMOS_RUN_MARKER_DIR="$T/markers-empty"; mkdir -p "$KOSMOS_RUN_MARKER_DIR"
fails=0
pass() { echo "PASS  $1"; }
fail() { echo "FAIL  $1"; fails=$((fails+1)); }
has() { case "$1" in *"$2"*) return 0;; *) return 1;; esac; }
# q_ready <pid> [glob]: waits (up to 3 s) until <pid> has exec'd its bounded wait (a perl select, #6710; or a command matching [glob]). Between the fork and the exec, ps shows the forking
# shell's command (this script's). A marker that records that command reads as stale once the exec has happened, so the
# guard deletes it and the arm tests a box with no waiter (#5914: measured 1 read in 600 on a loaded box, and one red
# on CI). So a stand-in whose command goes into a marker is waited for first, and one that never gets there FAILS by
# name instead. The check at the end of this file sees only some shapes of a missing wait (it says which).
q_ready() { local j g="${2:-perl*}"; for j in $(seq 1 30); do case "$(ps -ww -o command= -p "$1")" in $g) return 0 ;; esac; sleep 0.1; done
  fail "FIXTURE: stand-in process $1 never showed as ${2:-perl}, so the arms after it cannot be trusted"; return 1; }
# A pid named in OUT as a whole number: plain has() would pass if pid 123 were only a substring of a
# sibling pid 91234 printed there instead (#4206 review 8).
has_pid() { case " $1 " in *[!0-9]"$2"[!0-9]*) return 0;; *) return 1;; esac; }
printf '#!/bin/sh\nprintf "'"$DEAD"' bash tools/release.sh 0.5.54\\n"\n' > "$T/probe-live"; chmod +x "$T/probe-live"
printf '#!/bin/sh\nexit 1\n' > "$T/probe-quiet"; chmod +x "$T/probe-quiet"
printf '#!/bin/sh\nexit 3\n' > "$T/probe-dead"; chmod +x "$T/probe-dead"
printf '#!/bin/sh\n{ [ "$1" = '"$DEAD"' ] || [ "$1" = '"$SUITE"' ]; } && printf "node --test tools.release-gate.test.js\\nbash tools/run-tests.sh\\n"\n' > "$T/ancestor-fixture"; chmod +x "$T/ancestor-fixture"
printf '#!/bin/sh\nexit 0\n' > "$T/ancestor-none"; chmod +x "$T/ancestor-none"

out="$(KOSMOS_CUT_PROBE="$T/probe-live" kosmos_refuse_if_cut_live "a full run" 2>&1)"; rc=$?
if [ "$rc" -eq 1 ]; then pass "refuses while a cut is running"; else fail "refuses while a cut is running (rc=$rc)"; fi
if has "$out" "release.sh 0.5.54" && has "$out" "cut-suite-runs.log"; then pass "and names the cut and where its end is recorded"; else fail "and names the cut: $out"; fi
if has "$out" "KOSMOS_HARNESS_IGNORE_CUT=1"; then pass "and names the override"; else fail "and names the override: $out"; fi

# #4206: release-gate tests execute a real release.sh fixture. The process name
# is deliberately identical to a cut, so only its real node --test ancestry can
# distinguish the fixture. The same candidate without that ancestry remains the
# positive control for the load-bearing second-cut refusal.
out="$(KOSMOS_PROCESS_ANCESTOR_PROBE="$T/ancestor-fixture" KOSMOS_CUT_PROBE="$T/probe-live" kosmos_refuse_if_cut_live "a full run" 2>&1)"; rc=$?
[ "$rc" -eq 0 ] && pass "a release.sh fixture beneath node --test does not impersonate a concurrent cut" \
  || fail "a node --test release fixture false-refused the cut (rc=$rc, out=$out)"
out="$(KOSMOS_PROCESS_ANCESTOR_PROBE="$T/ancestor-none" KOSMOS_CUT_PROBE="$T/probe-live" kosmos_refuse_if_cut_live "a full run" 2>&1)"; rc=$?
[ "$rc" -ne 0 ] && pass "the same release.sh without node --test ancestry still refuses as a real cut" \
  || fail "fixture filtering also hid a real concurrent cut (rc=$rc, out=$out)"

out="$(KOSMOS_CUT_PROBE="$T/probe-quiet" kosmos_refuse_if_cut_live "a full run" 2>&1)"; rc=$?
if [ "$rc" -eq 0 ] && [ -z "$out" ]; then pass "passes silently when no cut is running"; else fail "passes when no cut is running (rc=$rc, out=$out)"; fi

out="$(KOSMOS_CUT_PROBE="$T/probe-dead" kosmos_refuse_if_cut_live "a full run" 2>&1)"; rc=$?
if [ "$rc" -eq 1 ] && has "$out" "could not tell"; then pass "a probe that cannot answer is a refusal, not a pass"; else fail "a probe that cannot answer is a refusal (rc=$rc, out=$out)"; fi


# --- self-exclusion (#1050): the guard is about to be wired into release.sh,
# --- and release.sh IS a `bash tools/release.sh`. Without these, the wiring
# --- refuses every cut on an idle Mac and reads as the guard working.
# ⚠️ The pid is baked into the probe, not passed as `FAKE_SELF=… func`: that
# form sets the variable for a FUNCTION, and does not export it to the probe
# the function then runs, so the fixture emitted a LINE WITH NO PID and the
# exclusion had nothing to match. The test failed while the code was correct.
printf '#!/bin/sh\nprintf "4242 bash tools/release.sh 0.5.99\\n"\n' > "$T/probe-self"; chmod +x "$T/probe-self"
out="$(KOSMOS_CUT_SELF_PID=4242 KOSMOS_CUT_PROBE="$T/probe-self" kosmos_refuse_if_cut_live "a cut" 2>&1)"; rc=$?
[ "$rc" -eq 0 ] && pass "the caller's own release.sh is not a reason to refuse itself" \
  || fail "the caller's own release.sh is not a reason to refuse itself (rc=$rc, $out)"

printf '#!/bin/sh\nprintf "4242 bash tools/release.sh 0.5.99\\n'"$DEAD"' bash tools/release.sh 0.5.98\\n"\n' > "$T/probe-two"; chmod +x "$T/probe-two"
out="$(KOSMOS_CUT_SELF_PID=4242 KOSMOS_PROCESS_ANCESTOR_PROBE="$T/ancestor-none" KOSMOS_CUT_PROBE="$T/probe-two" kosmos_refuse_if_cut_live "a cut" 2>&1)"; rc=$?
[ "$rc" -ne 0 ] && pass "ANOTHER cut still refuses once self is excluded" \
  || fail "excluding self also excluded a real second cut, so the guard cannot fire (rc=$rc)"
has_pid "$out" "$DEAD" && pass "and it names the OTHER cut, not itself" || fail "it named the wrong process: $out"

# Use ordinary live pids through the probe seam. A test process genuinely named
# tools/release.sh would be visible to every agent's pgrep and could block a real
# cut, recreating #4206 merely by testing its fix.
( cd / && exec perl -e 'select(undef, undef, undef, 30)' ) & cut_self=$!
( cd / && exec perl -e 'select(undef, undef, undef, 30)' ) & cut_other=$!
printf '#!/bin/sh\nprintf "%s bash tools/release.sh 0.5.99\\n"\n' "$cut_self" > "$T/probe-real-self"; chmod +x "$T/probe-real-self"
printf '#!/bin/sh\nprintf "%s bash tools/release.sh 0.5.99\\n%s bash tools/release.sh 0.5.98\\n"\n' "$cut_self" "$cut_other" > "$T/probe-real-two"; chmod +x "$T/probe-real-two"
out="$(KOSMOS_CUT_SELF_PID="$cut_self" KOSMOS_CUT_PROBE="$T/probe-real-self" kosmos_refuse_if_cut_live "a cut" 2>&1)"; rc=$?
[ "$rc" -eq 0 ] && pass "a live caller pid presented as release.sh does not refuse ITSELF" \
  || fail "a live caller pid refused itself: rc=$rc out=$out"
out="$(KOSMOS_CUT_SELF_PID="$cut_self" KOSMOS_CUT_PROBE="$T/probe-real-two" kosmos_refuse_if_cut_live "a cut" 2>&1)"; rc=$?
{ [ "$rc" -ne 0 ] && has_pid "$out" "$cut_other"; } && pass "but a SECOND live pid presented as release.sh is refused and named" \
  || fail "a second live cut candidate proceeded: rc=$rc out=$out"
kill "$cut_self" "$cut_other" 2>/dev/null; wait "$cut_self" "$cut_other" 2>/dev/null

# A missing classifier must keep every candidate. browser-checks.sh does not
# enable set -e, so a bare failed source followed by an undefined pipeline
# function could otherwise empty `out` and fail open.
mkdir -p "$T/lone-lib"
cp "$HERE/lib/cut-guard.sh" "$T/lone-lib/cut-guard.sh"
out="$(KOSMOS_RUN_MARKER_DIR="$T/markers-empty" KOSMOS_CUT_PROBE="$T/probe-live" bash -c '. "$1" 2>/dev/null; kosmos_refuse_if_cut_live "a cut"' _ "$T/lone-lib/cut-guard.sh" 2>&1)"; rc=$?
[ "$rc" -ne 0 ] && has_pid "$out" "$DEAD" && pass "a missing fixture classifier keeps the candidate and refuses" \
  || fail "a missing fixture classifier failed open (rc=$rc, out=$out)"

# #4206 follow-up: the run-tests.sh sandbox rule (heavy-gate's) now reaches the cut guard too. A
# fixture that detached from node --test is marked by its cwd in a kt<digits> folder. Live sleeps
# through the probe seam, never a pgrep-visible release.sh. The negative control runs from / so it
# cannot land in a kt folder even where TMPDIR itself is one (run-tests.sh on Linux).
if ! command -v lsof >/dev/null 2>&1; then
  echo "SKIP  #4206 follow-up sandbox arms: lsof is not on this machine, so no live cwd can be read (a skip, NOT a pass)"
else
mkdir -p "$T/tmp/kt4206"
# Waits until PID's cwd is DIR (up to 3s), so an arm never reads a process that has not moved yet:
# a late cd would leave the test's own cwd, and a control could then pass for the wrong reason.
wait_cwd() { local i=0; while [ "$i" -lt 30 ]; do [ "$(lsof -a -p "$1" -d cwd -Fn 2>/dev/null | sed -n '/^n/{s/^n//p;q;}')" = "$2" ] && return 0; sleep 0.1; i=$((i+1)); done; return 1; }
( cd "$T/tmp/kt4206" && exec perl -e 'select(undef, undef, undef, 30)' ) & kt_fx=$!
( cd / && exec perl -e 'select(undef, undef, undef, 30)' ) & kt_real=$!
wait_cwd "$kt_fx" "$(cd "$T/tmp/kt4206" && pwd -P)" || fail "the kt fixture wait never reached its cwd, so its arms cannot answer"
wait_cwd "$kt_real" "/" || fail "the / control wait never reached its cwd, so its arms cannot answer"
printf '#!/bin/sh\nprintf "%s bash tools/release.sh 0.5.99\\n"\n' "$kt_fx" > "$T/probe-kt-fixture"; chmod +x "$T/probe-kt-fixture"
printf '#!/bin/sh\nprintf "%s bash tools/release.sh 0.5.99\\n"\n' "$kt_real" > "$T/probe-kt-real"; chmod +x "$T/probe-kt-real"
out="$(KOSMOS_PROCESS_ANCESTOR_PROBE="$T/ancestor-none" KOSMOS_CUT_PROBE="$T/probe-kt-fixture" kosmos_refuse_if_cut_live "a cut" 2>&1)"; rc=$?
[ "$rc" -eq 0 ] && pass "a release.sh fixture running in the run-tests.sh sandbox (no node ancestor) is not a cut" \
  || fail "a kt-sandbox fixture refused the cut (rc=$rc, out=$out)"
out="$(KOSMOS_PROCESS_ANCESTOR_PROBE="$T/ancestor-none" KOSMOS_CUT_PROBE="$T/probe-kt-real" kosmos_refuse_if_cut_live "a cut" 2>&1)"; rc=$?
{ [ "$rc" -ne 0 ] && has_pid "$out" "$kt_real"; } && pass "but the same candidate outside any sandbox still refuses, and is named" \
  || fail "the sandbox rule also hid a real cut (rc=$rc, out=$out)"

# #4206 follow-up: the browser-run guard reads the same fixture rule. Its self pid is one that does
# not exist, so the self-subtree exclusion cannot be what drops a candidate here.
printf '#!/bin/sh\nprintf "'"$DEAD"' bash tools/browser-checks.sh\\n"\n' > "$T/bprobe-live"; chmod +x "$T/bprobe-live"
out="$(KOSMOS_BC_SELF_PID=999999 KOSMOS_PROCESS_ANCESTOR_PROBE="$T/ancestor-fixture" KOSMOS_BC_PROBE="$T/bprobe-live" kosmos_refuse_if_browser_run_live "a run" 2>&1)"; rc=$?
[ "$rc" -eq 0 ] && pass "a browser-checks.sh fixture beneath node --test is not a browser run" \
  || fail "a node --test browser-checks fixture refused the run (rc=$rc, out=$out)"
out="$(KOSMOS_BC_SELF_PID=999999 KOSMOS_PROCESS_ANCESTOR_PROBE="$T/ancestor-none" KOSMOS_BC_PROBE="$T/bprobe-live" kosmos_refuse_if_browser_run_live "a run" 2>&1)"; rc=$?
{ [ "$rc" -ne 0 ] && has_pid "$out" "$DEAD"; } && pass "the same browser-checks.sh without node --test ancestry still refuses, and is named" \
  || fail "the browser guard's fixture filter hid a real run (rc=$rc, out=$out)"
printf '#!/bin/sh\nprintf "%s bash tools/browser-checks.sh\\n"\n' "$kt_fx" > "$T/bprobe-kt"; chmod +x "$T/bprobe-kt"
out="$(KOSMOS_BC_SELF_PID=999999 KOSMOS_PROCESS_ANCESTOR_PROBE="$T/ancestor-none" KOSMOS_BC_PROBE="$T/bprobe-kt" kosmos_refuse_if_browser_run_live "a run" 2>&1)"; rc=$?
[ "$rc" -eq 0 ] && pass "a browser-checks.sh fixture in the run-tests.sh sandbox is not a browser run" \
  || fail "a kt-sandbox browser-checks fixture refused the run (rc=$rc, out=$out)"
printf '#!/bin/sh\nprintf "%s bash tools/browser-checks.sh\\n"\n' "$kt_real" > "$T/bprobe-real"; chmod +x "$T/bprobe-real"
out="$(KOSMOS_BC_SELF_PID=999999 KOSMOS_PROCESS_ANCESTOR_PROBE="$T/ancestor-none" KOSMOS_BC_PROBE="$T/bprobe-real" kosmos_refuse_if_browser_run_live "a run" 2>&1)"; rc=$?
{ [ "$rc" -ne 0 ] && has_pid "$out" "$kt_real"; } && pass "but the same live browser run outside any sandbox still refuses, and is named" \
  || fail "the browser guard's sandbox rule hid a real run (rc=$rc, out=$out)"
kill "$kt_fx" "$kt_real" 2>/dev/null; wait "$kt_fx" "$kt_real" 2>/dev/null

# The SCRIPT half of the sandbox rule: cwd /, but the script it runs sits in a kt folder. Its
# control is the same line with a script path outside any sandbox.
( cd / && exec perl -e 'select(undef, undef, undef, 30)' ) & kt_script=$!
wait_cwd "$kt_script" "/" || fail "the kt-script wait never reached /, so its arms cannot answer"
printf '#!/bin/sh\nprintf "%s bash %s/tools/release.sh 0.5.99\\n"\n' "$kt_script" "$T/tmp/kt4206" > "$T/probe-kt-script"; chmod +x "$T/probe-kt-script"
printf '#!/bin/sh\nprintf "%s bash /opt/kosmos/tools/release.sh 0.5.99\\n"\n' "$kt_script" > "$T/probe-plain-script"; chmod +x "$T/probe-plain-script"
out="$(KOSMOS_PROCESS_ANCESTOR_PROBE="$T/ancestor-none" KOSMOS_CUT_PROBE="$T/probe-kt-script" kosmos_refuse_if_cut_live "a cut" 2>&1)"; rc=$?
[ "$rc" -eq 0 ] && pass "a release.sh whose SCRIPT is in the run-tests.sh sandbox (cwd /) is not a cut" \
  || fail "a kt-script fixture refused the cut (rc=$rc, out=$out)"
out="$(KOSMOS_PROCESS_ANCESTOR_PROBE="$T/ancestor-none" KOSMOS_CUT_PROBE="$T/probe-plain-script" kosmos_refuse_if_cut_live "a cut" 2>&1)"; rc=$?
{ [ "$rc" -ne 0 ] && has_pid "$out" "$kt_script"; } && pass "but the same pid running a script outside any sandbox still refuses" \
  || fail "the script rule also hid a real cut (rc=$rc, out=$out)"
# Only the script word is read: a real cut whose ARGUMENT names a sandbox path (release notes kept in a
# kt folder, say) is still a cut. Matching the whole line instead would drop it (#4206 review 9).
printf '#!/bin/sh\nprintf "%s bash /opt/kosmos/tools/release.sh 0.5.99 --notes %s/notes.md\\n"\n' "$kt_script" "$T/tmp/kt4206" > "$T/probe-kt-arg"; chmod +x "$T/probe-kt-arg"
out="$(KOSMOS_PROCESS_ANCESTOR_PROBE="$T/ancestor-none" KOSMOS_CUT_PROBE="$T/probe-kt-arg" kosmos_refuse_if_cut_live "a cut" 2>&1)"; rc=$?
{ [ "$rc" -ne 0 ] && has_pid "$out" "$kt_script"; } && pass "a cut whose argument, not its script, is in the sandbox still refuses, and is named" \
  || fail "a sandbox path in a real cut's ARGUMENTS dropped it as a fixture (rc=$rc, out=$out)"
# The browser guard reads the same script word (#4206 review 10): the three script arms again, for
# browser-checks.sh.
printf '#!/bin/sh\nprintf "%s bash %s/tools/browser-checks.sh\\n"\n' "$kt_script" "$T/tmp/kt4206" > "$T/bprobe-kt-script"; chmod +x "$T/bprobe-kt-script"
out="$(KOSMOS_BC_SELF_PID=999999 KOSMOS_PROCESS_ANCESTOR_PROBE="$T/ancestor-none" KOSMOS_BC_PROBE="$T/bprobe-kt-script" kosmos_refuse_if_browser_run_live "a run" 2>&1)"; rc=$?
[ "$rc" -eq 0 ] && pass "a browser-checks.sh fixture whose script is in the sandbox is not a browser run, whatever its cwd" \
  || fail "a kt-sandbox browser-checks script was not recognised (rc=$rc, out=$out)"
printf '#!/bin/sh\nprintf "%s bash /opt/kosmos/tools/browser-checks.sh\\n"\n' "$kt_script" > "$T/bprobe-plain-script"; chmod +x "$T/bprobe-plain-script"
out="$(KOSMOS_BC_SELF_PID=999999 KOSMOS_PROCESS_ANCESTOR_PROBE="$T/ancestor-none" KOSMOS_BC_PROBE="$T/bprobe-plain-script" kosmos_refuse_if_browser_run_live "a run" 2>&1)"; rc=$?
{ [ "$rc" -ne 0 ] && has_pid "$out" "$kt_script"; } && pass "but the same pid running browser-checks.sh outside any sandbox still refuses, and is named" \
  || fail "the browser guard's script rule hid a real run (rc=$rc, out=$out)"
printf '#!/bin/sh\nprintf "%s bash /opt/kosmos/tools/browser-checks.sh --out %s/report\\n"\n' "$kt_script" "$T/tmp/kt4206" > "$T/bprobe-kt-arg"; chmod +x "$T/bprobe-kt-arg"
out="$(KOSMOS_BC_SELF_PID=999999 KOSMOS_PROCESS_ANCESTOR_PROBE="$T/ancestor-none" KOSMOS_BC_PROBE="$T/bprobe-kt-arg" kosmos_refuse_if_browser_run_live "a run" 2>&1)"; rc=$?
{ [ "$rc" -ne 0 ] && has_pid "$out" "$kt_script"; } && pass "a browser run whose argument, not its script, is in the sandbox still refuses, and is named" \
  || fail "a sandbox path in a real browser run's ARGUMENTS dropped it as a fixture (rc=$rc, out=$out)"
kill "$kt_script" 2>/dev/null; wait "$kt_script" 2>/dev/null

# #4206 follow-up (Baron): a REAL cut runs from its frozen build tree under TMPDIR,
# ${TMPDIR}/kosmos-release.<X>/kosmos-<sha> (measured on a 0.7.03 cut). That cwd and that script path
# must never read as a sandbox fixture. TMPDIR is set to its parent, so a "directly under this shell's
# TMPDIR" branch widened past kt<digits> would take it: that widening is what these arms catch. The double slash in the directory is only how it was
# made: lsof and pwd -P both normalize it, so the matcher sees a single-slash path.
# Rooted under /tmp BY NAME, not under $T: where mktemp honours TMPDIR (Linux, under run-tests.sh)
# $T sits inside a kt<digits> folder, and a frozen tree built there would rightly read as a fixture.
FR="$(mktemp -d /tmp/cutguard-frozen.XXXXXX)" && [ -n "$FR" ] || { echo "FAIL  no frozen root (mktemp failed), so the frozen-tree arms cannot run"; exit 1; }
trap 'kill "${SUITE:-}" 2>/dev/null; rm -rf "$T" "$FR"' EXIT
FROZEN="$FR/T//kosmos-release.msHOlx/kosmos-aad0d84cd3e8"
mkdir -p "$FROZEN/tools"
( cd "$FROZEN" && exec perl -e 'select(undef, undef, undef, 30)' ) & frozen=$!
wait_cwd "$frozen" "$(cd "$FROZEN" && pwd -P)" || fail "the frozen-tree wait never reached its cwd, so its arm cannot answer"
printf '#!/bin/sh\nprintf "%s bash %s/tools/release.sh 0.7.03\\n"\n' "$frozen" "$(cd "$FROZEN" && pwd -P)" > "$T/probe-frozen"; chmod +x "$T/probe-frozen"
FRT="$(cd "$FR/T" && pwd -P)/"
out="$(TMPDIR="$FRT" KOSMOS_PROCESS_ANCESTOR_PROBE="$T/ancestor-none" KOSMOS_CUT_PROBE="$T/probe-frozen" kosmos_refuse_if_cut_live "a cut" 2>&1)"; rc=$?
{ [ "$rc" -ne 0 ] && has_pid "$out" "$frozen"; } && pass "a real cut running from its frozen build tree under TMPDIR still refuses, and is named" \
  || fail "a REAL cut's frozen build tree was dropped as a fixture (rc=$rc, out=$out)"
kill "$frozen" 2>/dev/null; wait "$frozen" 2>/dev/null

# The same for the browser guard: a REAL browser-checks.sh runs from its own frozen tree,
# ${TMPDIR}/kosmos-bc-freeze.<X>/kosmos-<sha> (tools/browser-checks.sh, via release_freeze), and must
# still refuse through both halves of the sandbox rule.
BCFROZEN="$FR/T//kosmos-bc-freeze.sfQH4q/kosmos-71d1f796503531bea19198c04b5768f25f7c998e"
mkdir -p "$BCFROZEN/tools"
( cd "$BCFROZEN" && exec perl -e 'select(undef, undef, undef, 30)' ) & bcfrozen=$!
wait_cwd "$bcfrozen" "$(cd "$BCFROZEN" && pwd -P)" || fail "the browser frozen-tree wait never reached its cwd, so its arm cannot answer"
printf '#!/bin/sh\nprintf "%s bash %s/tools/browser-checks.sh\\n"\n' "$bcfrozen" "$(cd "$BCFROZEN" && pwd -P)" > "$T/bprobe-frozen"; chmod +x "$T/bprobe-frozen"
out="$(TMPDIR="$FRT" KOSMOS_BC_SELF_PID=999999 KOSMOS_PROCESS_ANCESTOR_PROBE="$T/ancestor-none" KOSMOS_BC_PROBE="$T/bprobe-frozen" kosmos_refuse_if_browser_run_live "a run" 2>&1)"; rc=$?
{ [ "$rc" -ne 0 ] && has_pid "$out" "$bcfrozen"; } && pass "a real browser run from its frozen tree under TMPDIR still refuses, and is named" \
  || fail "a REAL browser run's frozen tree was dropped as a fixture (rc=$rc, out=$out)"
kill "$bcfrozen" 2>/dev/null; wait "$bcfrozen" 2>/dev/null
fi

# --- #1713: the MIRROR guard, kosmos_refuse_if_harness_live, shown red, green,
# --- and unable to answer via its own KOSMOS_HARNESS_PROBE seam. Reuses the
# --- probe-quiet/probe-dead fixtures above (exit 1 / exit 3 are guard-agnostic).
mkdir -p "$T/tools"
printf '#!/bin/sh\nprintf "77123 bash tools/test-install.sh\\n"\n' > "$T/hprobe-live"; chmod +x "$T/hprobe-live"
out="$(KOSMOS_HARNESS_PROBE="$T/hprobe-live" kosmos_refuse_if_harness_live "this cut" 2>&1)"; rc=$?
if [ "$rc" -eq 1 ]; then pass "the cut refuses while an install harness is running"; else fail "the cut refuses while a harness runs (rc=$rc)"; fi
if has "$out" "test-install.sh" && has "$out" "test ports"; then pass "and names the harness and why they collide"; else fail "and names the harness: $out"; fi
if has "$out" "KOSMOS_CUT_IGNORE_HARNESS=1"; then pass "and names the harness override"; else fail "and names the override: $out"; fi

out="$(KOSMOS_HARNESS_PROBE="$T/probe-quiet" kosmos_refuse_if_harness_live "this cut" 2>&1)"; rc=$?
if [ "$rc" -eq 0 ] && [ -z "$out" ]; then pass "the cut passes silently when no harness is running"; else fail "the cut passes when no harness (rc=$rc, out=$out)"; fi

out="$(KOSMOS_HARNESS_PROBE="$T/probe-dead" kosmos_refuse_if_harness_live "this cut" 2>&1)"; rc=$?
if [ "$rc" -eq 1 ] && has "$out" "could not tell"; then pass "a harness probe that cannot answer is a refusal, not a pass"; else fail "a harness probe that cannot answer is a refusal (rc=$rc, out=$out)"; fi

# self-exclusion: a caller that is ITSELF a test-install.sh (a future caller,
# or this test) is not a reason to refuse.
printf '#!/bin/sh\nprintf "5252 bash tools/test-install.sh\\n"\n' > "$T/hprobe-self"; chmod +x "$T/hprobe-self"
out="$(KOSMOS_HARNESS_SELF_PID=5252 KOSMOS_HARNESS_PROBE="$T/hprobe-self" kosmos_refuse_if_harness_live "this cut" 2>&1)"; rc=$?
[ "$rc" -eq 0 ] && pass "the caller's own test-install.sh is not a reason to refuse itself" \
  || fail "the caller's own harness refused itself (rc=$rc, $out)"

# --- END TO END through the real pgrep, with a script genuinely named
# --- tools/test-install.sh. The probe seam cannot prove the robust filter (a
# --- MENTION must not match) nor the live detection: both live in what pgrep
# --- really reports.
# 🛑 CRITICAL: the guard is called from a SEPARATE process ($E2E/tools/cut-start.sh,
# standing in for the cut that calls it), so a harness/mention this test spawns is
# a SIBLING of that caller, not its descendant. Called directly from this test,
# _kosmos_drop_self_subtree would drop the spawned processes as "self's subtree"
# and both arms would pass for the WRONG reason (self-exclusion, not the filter or
# detection). Measured: the direct form silently dropped the real harness.
# #4410: the stand-in harness below is a REAL `bash tools/test-install.sh` for 8 seconds, and every
# suite runs this file. Outside the fixture sandbox, every other guard on the Mac saw it: a cut
# starting then refused (#3619 measured 12 of 26 release-gate arms red on it), and since #4410
# heavy-gate and any other agent's run-tests.sh would read it as a live harness too. So the
# stand-ins live in a kt<digits> folder under a T folder, which the shared fixture rule drops
# everywhere, and cut-start.sh sets KOSMOS_HARNESS_KEEP_FIXTURES=1 so THIS test's own guard call
# still sees it and the detection arm below is real. cut-start-plain.sh, without the seam, is the
# arm showing what every other caller sees.
E2E="$T/T/kt$$"; mkdir -p "$E2E/tools" || { fail "#4410 could not make the stand-in folder $E2E"; E2E="$T"; }
_kosmos_path_in_kt_sandbox "$E2E/tools/test-install.sh" \
  && pass "#4410 the end-to-end stand-ins sit in the fixture sandbox, so no other guard on the Mac counts them" \
  || fail "#4410 the end-to-end stand-ins sit outside the fixture sandbox, so other agents' gates would count them ($E2E)"
cat > "$E2E/tools/test-install.sh" <<SH
#!/bin/bash
if [ "\${1:-}" = "--sleep" ]; then sleep "\$2"; exit 0; fi
exit 0
SH
chmod +x "$E2E/tools/test-install.sh"
cat > "$E2E/tools/cut-start.sh" <<SH
#!/bin/bash
. "$HERE/lib/cut-guard.sh"
KOSMOS_HARNESS_KEEP_FIXTURES=1 kosmos_refuse_if_harness_live "this cut" || exit 1
echo CUT-PROCEEDS
SH
chmod +x "$E2E/tools/cut-start.sh"
cat > "$E2E/tools/cut-start-plain.sh" <<SH
#!/bin/bash
. "$HERE/lib/cut-guard.sh"
kosmos_refuse_if_harness_live "this cut" || exit 1
echo CUT-PROCEEDS
SH
chmod +x "$E2E/tools/cut-start-plain.sh"
# #4410: fixtures dropped, so another agent's sandboxed stand-in (this same test, running in their
# suite) neither skips this section nor reaches the plain guard calls below.
live_harness="$({ kosmos_running_lines tools/test-install.sh || true; } | _kosmos_drop_test_fixtures || true)"
if [ -n "$live_harness" ]; then
  _fh="${live_harness%%$'\n'*}"
  echo "SKIP  harness end-to-end: a real harness is live on this Mac, so this arm cannot answer"
  echo "      (that is a skip, NOT a pass: ${_fh:0:60})"
else
  # #1967: this "cut proceeds" arm is the same CLASS as the mention arm below (a
  # concurrent run's real harness would make cut-start.sh refuse and red it), but
  # it runs on a FRESH pre-flight -- the only gap is a `bash` fork plus a
  # `source lib/cut-guard.sh` (a few milliseconds), with no `sleep` between --
  # whereas the mention arm asserts across the `sleep 1` at step 4, so its
  # pre-flight is over a second stale. The re-check is placed at the mention arm,
  # the one with real exposure; this arm is left to the fresh pre-flight
  # deliberately, not by oversight.
  out="$(bash "$E2E/tools/cut-start-plain.sh" 2>&1)"; rc=$?
  { [ "$rc" -eq 0 ] && has "$out" "CUT-PROCEEDS"; } \
    && pass "no harness running: the cut proceeds through the real pgrep" \
    || fail "the cut refused with no harness running: rc=$rc out=$out"

  # A MENTION: a shell whose argv CONTAINS tools/test-install.sh but is NOT a
  # `bash tools/test-install.sh`, so only the robust filter can exclude it.
  # 🛑 The mention must SURVIVE in argv. `bash -c 'sleep 4' tools/test-install.sh`
  # does NOT: bash's single-command exec optimization replaces the shell with
  # `sleep 4`, dropping the string entirely, so pgrep finds nothing and the arm
  # would pass on an empty process table rather than by the filter -- vacuous. A
  # compound `-c` body defeats that optimization, so bash stays alive with the
  # string in its own command line for pgrep to find and the filter to exclude.
  ( bash -c 'perl -e "select(undef, undef, undef, 4)"; : tools/test-install.sh' ) & mention=$!
  sleep 1
  # Prove the mention is actually VISIBLE to pgrep (else this arm is vacuous):
  # Anchor the pid at line start (_kosmos_pgrep_cmdlines prints '<pid> <cmdline>' on macOS and Linux, #6799), so a
  # pid that is a SUBSTRING of another process's pid cannot false-satisfy the very
  # check that exists to prove this arm is not vacuous.
  _kosmos_pgrep_cmdlines 'test-install\.sh' 2>/dev/null | grep -qE "^$mention " \
    && pass "the mention is present in the process table (the filter arm is not vacuous)" \
    || fail "the mention did not survive in argv, so the filter arm below proves nothing"
  # #1967: RE-CHECK for a foreign live harness immediately before this assertion,
  # exactly as the section's pre-flight above does. Two suites run this test at
  # once, and one run's REAL step-7 harness landing inside another run's step-5
  # window makes cut-start.sh correctly refuse -- reddening THIS arm for a reason
  # external to the branch (a DESIGNED-IN cross-run collision). The filter is the
  # pre-flight's exact one: it matches only a real `bash tools/test-install.sh`,
  # so it excludes our own `bash -c` MENTION, and our own step-7 harness is not
  # spawned until AFTER this arm -- so a match here can only be a CONCURRENT run,
  # never this test's own process. SKIP rather than FAIL, as step 1 does. This
  # narrows the collision window to the moment before the assertion; it cannot
  # close it (an 8 s harness can still appear in the gap), and re-running alone is
  # what settles a genuine red -- but it removes the DESIGNED-IN case where our
  # own paired step 7 is another run's live harness.
  _foreign_harness="$({ kosmos_running_lines tools/test-install.sh || true; } | _kosmos_drop_test_fixtures || true)"
  if [ -n "$_foreign_harness" ]; then
    _fh5="${_foreign_harness%%$'\n'*}"
    echo "SKIP  a mere MENTION does not count: a real harness is live (a concurrent run), so this arm cannot answer"
    echo "      (that is a skip, NOT a pass: ${_fh5:0:60})"
  else
    out="$(bash "$E2E/tools/cut-start-plain.sh" 2>&1)"; rc=$?
    { [ "$rc" -eq 0 ] && has "$out" "CUT-PROCEEDS"; } \
      && pass "a mere MENTION of test-install.sh in a command line does not count" \
      || fail "a mention was mistaken for a live harness: rc=$rc out=$out"
  fi
  kill "$mention" 2>/dev/null; wait "$mention" 2>/dev/null

  # #4410: started by its absolute path, so the SCRIPT path proves the sandbox to every other guard
  # on the Mac: its cwd is this test's, never in the sandbox, so the path is the only proof. Both guard calls run while it is still alive,
  # and the kill -0 after them says so: a stand-in that already exited would let the "dropped" arm
  # pass on an empty process table, so that is a SKIP, never a pass.
  bash "$E2E/tools/test-install.sh" --sleep 8 & harness=$!
  sleep 1
  out_plain="$(bash "$E2E/tools/cut-start-plain.sh" 2>&1)"; rc_plain=$?
  out="$(bash "$E2E/tools/cut-start.sh" 2>&1)"; rc=$?
  if kill -0 "$harness" 2>/dev/null; then
    # #4410: another agent's sandboxed stand-in would also refuse cut-start.sh (it keeps fixtures),
    # so the pass also needs OUR stand-in in the name arm's own candidate lines.
    ours="$( { kosmos_running_lines tools/test-install.sh || true; } | grep -E "^$harness " || true)"
    { [ "$rc" -ne 0 ] && [ -n "$ours" ]; } && pass "a real bash tools/test-install.sh IS detected and refuses the cut" \
      || fail "a live harness was not detected: rc=$rc ours='$ours' out=$out"
    # A REAL harness another agent started after the pre-flight would refuse the plain caller too;
    # re-check it (fixtures dropped, as the mention arm does) so that reads as a SKIP, not a FAIL.
    _late_harness="$({ kosmos_running_lines tools/test-install.sh || true; } | _kosmos_drop_test_fixtures || true)"
    if [ -n "$_late_harness" ] && [ "$rc_plain" -ne 0 ]; then
      echo "SKIP  the plain-caller arm: a real harness started meanwhile, so it cannot answer (${_late_harness:0:60})"
    else
    { [ "$rc_plain" -eq 0 ] && has "$out_plain" "CUT-PROCEEDS"; } \
      && pass "#4410 the same live stand-in, in the fixture sandbox, is dropped by the harness guard without the test seam" \
      || fail "#4410 a sandboxed stand-in refused the harness guard without the seam, so other agents' runs would too: rc=$rc_plain out=$out_plain"
    fi
  else
    echo "SKIP  harness detection: the stand-in exited before both guard calls finished (a loaded Mac), so neither arm can answer"
  fi
  kill "$harness" 2>/dev/null; wait "$harness" 2>/dev/null
fi

# --- #1796: the marker arm, driven by KOSMOS_RUN_MARKER_DIR. Each arm uses a fresh
# --- dir and probe-quiet (the NAME arm clean), so ONLY the marker arm can fire --
# --- proving it works independently of the pgrep detection.
# A live foreign-cookie marker refuses even when the name arm is clean.
M1="$T/m1"; mkdir -p "$M1"; ( exec perl -e 'select(undef, undef, undef, 30)' ) & p1=$!; q_ready "$p1"; printf 'FOREIGN\n%s\n' "$(ps -ww -o command= -p "$p1" 2>/dev/null)" > "$M1/cut.$p1"
out="$(KOSMOS_RUN_MARKER_DIR="$M1" KOSMOS_CUT_PROBE="$T/probe-quiet" kosmos_refuse_if_cut_live "a cut" 2>&1)"; rc=$?
[ "$rc" -ne 0 ] && pass "#1796 a live marked cut (foreign cookie) refuses with the name arm clean" \
  || fail "#1796 marked cut did not refuse (rc=$rc, $out)"
has_pid "$out" "$p1" && pass "#1796 and it names the marked run's pid" || fail "#1796 did not name the marked pid: $out"
kill "$p1" 2>/dev/null; wait "$p1" 2>/dev/null

# The caller's OWN marker (matching cookie) is excluded -- the self-refuse outage.
M2="$T/m2"; mkdir -p "$M2"; ( exec perl -e 'select(undef, undef, undef, 30)' ) & p2=$!; q_ready "$p2"; printf 'MINE\n%s\n' "$(ps -ww -o command= -p "$p2" 2>/dev/null)" > "$M2/cut.$p2"
out="$(KOSMOS_RUN_MARKER_DIR="$M2" KOSMOS_RUN_COOKIE_CUT=MINE KOSMOS_CUT_PROBE="$T/probe-quiet" kosmos_refuse_if_cut_live "a cut" 2>&1)"; rc=$?
[ "$rc" -eq 0 ] && pass "#1796 the caller's OWN marker (matching cookie) is not a reason to refuse" \
  || fail "#1796 own marker refused itself (rc=$rc, $out)"
kill "$p2" 2>/dev/null; wait "$p2" 2>/dev/null

# A stale (dead-pid) marker does not refuse, and is cleaned.
M3="$T/m3"; mkdir -p "$M3"; ( exit 0 ) & p3=$!; wait "$p3" 2>/dev/null; printf 'FOREIGN\n' > "$M3/cut.$p3"
out="$(KOSMOS_RUN_MARKER_DIR="$M3" KOSMOS_CUT_PROBE="$T/probe-quiet" kosmos_refuse_if_cut_live "a cut" 2>&1)"; rc=$?
[ "$rc" -eq 0 ] && pass "#1796 a stale (dead-pid) marker does not refuse -- a crash cannot brick the guard" \
  || fail "#1796 stale marker refused (rc=$rc, $out)"
[ ! -e "$M3/cut.$p3" ] && pass "#1796 and the stale marker was cleaned" || fail "#1796 stale marker not cleaned"

# Working on the script (no marker at all) does not refuse.
M4="$T/m4"; mkdir -p "$M4"
out="$(KOSMOS_RUN_MARKER_DIR="$M4" KOSMOS_CUT_PROBE="$T/probe-quiet" kosmos_refuse_if_cut_live "a cut" 2>&1)"; rc=$?
[ "$rc" -eq 0 ] && pass "#1796 no marker (working on the script, not running it) does not refuse" \
  || fail "#1796 empty marker dir refused (rc=$rc, $out)"

# #2215: a live pid whose recorded command does NOT match the live process is a
# RECYCLED pid, not the marking run -- treated stale and unlinked, so the guard does
# not false-refuse. The pid is genuinely alive (kill -0 succeeds), so ONLY the
# command mismatch prevents the refuse: the old kill-0-only check refused here, which
# is exactly the false-positive that aborted the 6.32 cut against a system daemon.
MR="$T/mr"; mkdir -p "$MR"; ( perl -e 'select(undef, undef, undef, 30)' ) & pR=$!; printf 'FOREIGN\nnot-the-command-that-marked-this recycled pid\n' > "$MR/cut.$pR"
out="$(KOSMOS_RUN_MARKER_DIR="$MR" KOSMOS_CUT_PROBE="$T/probe-quiet" kosmos_refuse_if_cut_live "a cut" 2>&1)"; rc=$?
[ "$rc" -eq 0 ] && pass "#2215 a live pid whose command does not match (recycled pid) does not refuse" \
  || fail "#2215 a recycled-pid marker false-refused (rc=$rc, $out)"
[ ! -e "$MR/cut.$pR" ] && pass "#2215 and the recycled-pid marker was cleaned" || fail "#2215 recycled-pid marker not cleaned"
kill "$pR" 2>/dev/null; wait "$pR" 2>/dev/null

# #2215: a pre-fix marker (cookie only, no recorded command) on a live pid cannot be
# verified, so it is treated stale and unlinked rather than trusted -- clearing the
# accumulation the old kill-0-only check could never remove. A genuine foreign run is
# still caught by the name arm each guard OR's with this one.
MC="$T/mc"; mkdir -p "$MC"; ( perl -e 'select(undef, undef, undef, 30)' ) & pC=$!; printf 'FOREIGN\n' > "$MC/cut.$pC"
out="$(KOSMOS_RUN_MARKER_DIR="$MC" KOSMOS_CUT_PROBE="$T/probe-quiet" kosmos_refuse_if_cut_live "a cut" 2>&1)"; rc=$?
[ "$rc" -eq 0 ] && pass "#2215 a command-less (pre-fix) marker on a live pid does not refuse" \
  || fail "#2215 a command-less marker false-refused (rc=$rc, $out)"
[ ! -e "$MC/cut.$pC" ] && pass "#2215 and the command-less marker was cleaned" || fail "#2215 command-less marker not cleaned"
kill "$pC" 2>/dev/null; wait "$pC" 2>/dev/null

# 🛑 THE RELEASE-OUTAGE PATH: a run that marks ITSELF and then checks its own type
# must NOT refuse itself. If kosmos_mark_run's exported cookie did not reach the
# guard in the SAME process, release.sh would mark 'cut', then see its own marker as
# a foreign cut, and refuse EVERY cut forever. Run in a bash -c so the export does
# not leak into later arms; probe-quiet keeps the name arm clean.
M6="$T/m6"
out="$(KOSMOS_RUN_MARKER_DIR="$M6" KOSMOS_CUT_PROBE="$T/probe-quiet" bash -c '. "'"$HERE"'/lib/cut-guard.sh"; kosmos_mark_run cut; kosmos_refuse_if_cut_live "a cut"' 2>&1)"; rc=$?
[ "$rc" -eq 0 ] && pass "#1796 a run that marks itself then checks its own type does NOT refuse itself" \
  || fail "#1796 self-mark then check refused ITSELF (rc=$rc, $out) -- this would be a total release outage"

# END-TO-END: kosmos_mark_run makes a real run detectable by a separate guard call.
M5="$T/m5"
cat > "$T/mark-harness.sh" <<SH
#!/bin/bash
. "$HERE/lib/cut-guard.sh"
kosmos_mark_run harness
perl -e 'select(undef, undef, undef, 30)'
SH
chmod +x "$T/mark-harness.sh"
KOSMOS_RUN_MARKER_DIR="$M5" bash "$T/mark-harness.sh" & p5=$!
sleep 1
out="$(KOSMOS_RUN_MARKER_DIR="$M5" KOSMOS_HARNESS_PROBE="$T/probe-quiet" kosmos_refuse_if_harness_live "a cut" 2>&1)"; rc=$?
[ "$rc" -ne 0 ] && pass "#1796 kosmos_mark_run harness makes a real run detectable by the guard (marker written, pid $p5)" \
  || fail "#1796 a kosmos_mark_run harness was not detected (rc=$rc, $out)"
# and that same run, checking for ITS OWN type, does not refuse itself (cookie set in-process).
kill "$p5" 2>/dev/null; wait "$p5" 2>/dev/null

# --- #4410: the harness guard follows the shared fixture rule, and its mirror (a harness asking
# --- about a live suite) is shown red, green and unable to answer. Each drop arm has a control that
# --- differs only in the deciding detail, so no pass comes from a guard that cannot refuse.
KTD="$T/T/kt4410"; mkdir -p "$KTD/tools"
printf '#!/bin/sh\nprintf "%s bash %s/tools/test-install.sh\\n"\n' "$DEAD" "$KTD" > "$T/hprobe-kt"; chmod +x "$T/hprobe-kt"
printf '#!/bin/sh\nprintf "%s bash /Users/someone/work/kosmos/tools/test-install.sh\\n"\n' "$DEAD" > "$T/hprobe-real"; chmod +x "$T/hprobe-real"
out="$(KOSMOS_PROCESS_ANCESTOR_PROBE="$T/ancestor-none" KOSMOS_HARNESS_SELF_PID=999999 KOSMOS_HARNESS_PROBE="$T/hprobe-kt" kosmos_refuse_if_harness_live "a cut" 2>&1)"; rc=$?
[ "$rc" -eq 0 ] && pass "#4410 a harness whose script sits in the kt<digits> sandbox is a fixture, not a harness" \
  || fail "#4410 a sandboxed harness fixture refused (rc=$rc, $out)"
printf '#!/bin/sh\nprintf "%s bash tools/test-install.sh\\n"\n' "$DEAD" > "$T/hprobe-dead-pid"; chmod +x "$T/hprobe-dead-pid"
out="$(KOSMOS_PROCESS_ANCESTOR_PROBE="$T/ancestor-fixture" KOSMOS_HARNESS_SELF_PID=999999 KOSMOS_HARNESS_PROBE="$T/hprobe-dead-pid" kosmos_refuse_if_harness_live "a cut" 2>&1)"; rc=$?
[ "$rc" -eq 0 ] && pass "#4410 a harness with a node --test ancestor is a fixture, not a harness" \
  || fail "#4410 a node --test harness fixture refused (rc=$rc, $out)"
out="$(KOSMOS_PROCESS_ANCESTOR_PROBE="$T/ancestor-none" KOSMOS_HARNESS_SELF_PID=999999 KOSMOS_HARNESS_PROBE="$T/hprobe-real" kosmos_refuse_if_harness_live "a cut" 2>&1)"; rc=$?
[ "$rc" -eq 1 ] && pass "#4410 CONTROL: the same harness in a checkout, with no test ancestor, refuses" \
  || fail "#4410 CONTROL: a real harness did not refuse (rc=$rc, $out)"
out="$(KOSMOS_PROCESS_ANCESTOR_PROBE="$T/ancestor-none" KOSMOS_HARNESS_SELF_PID=999999 KOSMOS_HARNESS_PROBE="$T/hprobe-real" kosmos_refuse_if_harness_live "this test run" "KOSMOS_TESTS_IGNORE_HARNESS=1 runs anyway" 2>&1)"; rc=$?
{ [ "$rc" -eq 1 ] && has "$out" "KOSMOS_TESTS_IGNORE_HARNESS=1 runs anyway" && ! has "$out" "KOSMOS_CUT_IGNORE_HARNESS"; } \
  && pass "#4410 run-tests.sh's refusal names its own override, not the cut's" \
  || fail "#4410 the caller's override was not the one named (rc=$rc, $out)"
out="$(KOSMOS_PROCESS_ANCESTOR_PROBE="$T/ancestor-none" KOSMOS_HARNESS_SELF_PID=999999 KOSMOS_HARNESS_PROBE="$T/hprobe-real" kosmos_refuse_if_harness_live "a cut" 2>&1)"
has "$out" "KOSMOS_CUT_IGNORE_HARNESS=1 cuts anyway" && pass "#4410 CONTROL: with no second argument the cut's override is still the one named" \
  || fail "#4410 the cut's default override text changed: $out"

# The mirror: kosmos_refuse_if_suite_live, through its KOSMOS_SUITE_PROBE seam.
printf '#!/bin/sh\nprintf "%s bash tools/run-tests.sh\\n"\n' "$SUITE" > "$T/sprobe-live"; chmod +x "$T/sprobe-live"
printf '#!/bin/sh\nprintf "%s bash %s/tools/run-tests.sh\\n"\n' "$SUITE" "$KTD" > "$T/sprobe-kt"; chmod +x "$T/sprobe-kt"
# The caller's own pid must be LIVE ($SUITE): a pid that does not exist is dropped as gone (#4609), which would pass this
# arm without the self-drop.
printf '#!/bin/sh\nprintf "%s bash tools/run-tests.sh\\n"\n' "$SUITE" > "$T/sprobe-self"; chmod +x "$T/sprobe-self"
out="$(KOSMOS_PROCESS_ANCESTOR_PROBE="$T/ancestor-none" KOSMOS_SUITE_SELF_PID=999999 KOSMOS_SUITE_PROBE="$T/sprobe-live" kosmos_refuse_if_suite_live "a full install-harness run" 2>&1)"; rc=$?
{ [ "$rc" -eq 1 ] && has "$out" "tools/run-tests.sh" && has "$out" "KOSMOS_HARNESS_IGNORE_SUITE=1"; } \
  && pass "#4410 a harness refuses to start while a test suite is running, and names the override" \
  || fail "#4410 a live suite did not refuse the harness (rc=$rc, $out)"
out="$(KOSMOS_SUITE_PROBE="$T/probe-quiet" kosmos_refuse_if_suite_live "a full install-harness run" 2>&1)"; rc=$?
[ "$rc" -eq 0 ] && pass "#4410 CONTROL: no suite running, the harness proceeds" || fail "#4410 the harness refused with no suite (rc=$rc, $out)"
out="$(KOSMOS_SUITE_PROBE="$T/probe-dead" kosmos_refuse_if_suite_live "a full install-harness run" 2>&1)"; rc=$?
{ [ "$rc" -eq 1 ] && has "$out" "could not tell"; } && pass "#4410 a suite probe that cannot answer is a refusal, not a guess" \
  || fail "#4410 an unanswerable suite probe did not refuse (rc=$rc, $out)"
out="$(KOSMOS_PROCESS_ANCESTOR_PROBE="$T/ancestor-none" KOSMOS_SUITE_SELF_PID=999999 KOSMOS_SUITE_PROBE="$T/sprobe-kt" kosmos_refuse_if_suite_live "a full install-harness run" 2>&1)"; rc=$?
[ "$rc" -eq 0 ] && pass "#4410 a run-tests.sh fixture in the kt<digits> sandbox is not a live suite (control: the live arm above)" \
  || fail "#4410 a sandboxed run-tests.sh fixture refused the harness (rc=$rc, $out)"
printf '#!/bin/sh\nprintf "%s /opt/homebrew/bin/bash %s/tools/run-tests.sh\\n"\n' "$SUITE" "$KTD" > "$T/sprobe-kt-brew"; chmod +x "$T/sprobe-kt-brew"
out="$(KOSMOS_PROCESS_ANCESTOR_PROBE="$T/ancestor-none" KOSMOS_SUITE_SELF_PID=999999 KOSMOS_SUITE_PROBE="$T/sprobe-kt-brew" kosmos_refuse_if_suite_live "a full install-harness run" 2>&1)"; rc=$?
[ "$rc" -eq 0 ] && pass "#4410 a sandboxed run-tests.sh fixture started by a Homebrew bash is dropped too (the fixture rule's interpreter is as wide as the suite arm's)" \
  || fail "#4410 a Homebrew-bash sandboxed fixture refused the harness (rc=$rc, $out)"
out="$(KOSMOS_PROCESS_ANCESTOR_PROBE="$T/ancestor-fixture" KOSMOS_SUITE_SELF_PID=999999 KOSMOS_SUITE_PROBE="$T/sprobe-live" kosmos_refuse_if_suite_live "a full install-harness run" 2>&1)"; rc=$?
[ "$rc" -eq 0 ] && pass "#4410 a run-tests.sh with a node --test ancestor is not a live suite (control: the live arm above)" \
  || fail "#4410 a node --test run-tests.sh fixture refused the harness (rc=$rc, $out)"
out="$(KOSMOS_PROCESS_ANCESTOR_PROBE="$T/ancestor-none" KOSMOS_SUITE_SELF_PID="$SUITE" KOSMOS_SUITE_PROBE="$T/sprobe-self" kosmos_refuse_if_suite_live "a full install-harness run" 2>&1)"; rc=$?
[ "$rc" -eq 0 ] && pass "#4410 the caller's own pid is not a separate suite" || fail "#4410 the guard refused its own caller (rc=$rc, $out)"

# #6334: run-tests.sh may start beside KOSMOS_SUITE_MAX - 1 other suites (the third argument). Two more live stand-ins:
# SUITE2, a second, separate suite; PAIRP with its child PAIRC, ONE suite seen twice (a bash subshell keeps its parent's
# command line, so a real suite can show as several candidates).
perl -e 'select(undef, undef, undef, 3600)' </dev/null >/dev/null 2>&1 & SUITE2=$!
bash -c 'perl -e "select(undef, undef, undef, 3600)" </dev/null >/dev/null 2>&1 & wait' </dev/null >/dev/null 2>&1 & PAIRP=$!
trap 'kill "${SUITE:-}" "${SUITE2:-}" "${PAIRP:-}" "${PAIRC:-}" ${WP_LIVE:-} 2>/dev/null; rm -rf "$T" "$FR"' EXIT
q_ready "$SUITE2"; q_ready "$PAIRP" 'bash*'
PAIRC=""; for _i in $(seq 1 30); do PAIRC="$(pgrep -P "$PAIRP" | head -1)"; [ -n "$PAIRC" ] && break; sleep 0.1; done
[ -n "$PAIRC" ] || { fail "FIXTURE: the #6334 parent stand-in never started its child"; kill $(pgrep -P "$PAIRP") 2>/dev/null; }
printf '#!/bin/sh\nprintf "%s bash tools/run-tests.sh\\n%s bash tools/run-tests.sh\\n"\n' "$SUITE" "$SUITE2" > "$T/sprobe-two"; chmod +x "$T/sprobe-two"
printf '#!/bin/sh\nprintf "%s bash tools/run-tests.sh\\n%s bash tools/run-tests.sh\\n"\n' "$PAIRP" "$PAIRC" > "$T/sprobe-onetree"; chmod +x "$T/sprobe-onetree"
sg() { KOSMOS_PROCESS_ANCESTOR_PROBE="$T/ancestor-none" KOSMOS_SUITE_SELF_PID=999999 KOSMOS_SUITE_PROBE="$T/$1" kosmos_refuse_if_suite_live "this test run" "the override" ${2+"$2"} 2>&1; }
out="$(sg sprobe-live 1)"; rc=$?
[ "$rc" -eq 0 ] && pass "#6334 with one other suite allowed, a run starts beside one live suite" \
  || fail "#6334 one allowed, one live: refused (rc=$rc, $out)"
out="$(sg sprobe-live)"; rc=$?
{ [ "$rc" -eq 1 ] && has "$out" "a test suite (tools/run-tests.sh) is already running"; } \
  && pass "#6334 CONTROL: with no third argument (the harness, queued-heavy, a cut) one live suite still refuses" \
  || fail "#6334 the default no longer refuses beside one suite (rc=$rc, $out)"
out="$(sg sprobe-two 1)"; rc=$?
{ [ "$rc" -eq 1 ] && has "$out" "2 test suites (tools/run-tests.sh) are already running" && has "$out" "a limit of 2; for tools/run-tests.sh it comes from KOSMOS_SUITE_MAX or the suite-max file" && has "$out" "the override"; } \
  && pass "#6334 with one other allowed, a third suite waits for one of two, naming the limit and the override" \
  || fail "#6334 two live suites did not hold a third (rc=$rc, $out)"
out="$(sg sprobe-two 2)"; rc=$?
[ "$rc" -eq 0 ] && pass "#6334 CONTROL: with two others allowed, the same two live suites let it start" \
  || fail "#6334 two allowed, two live: refused (rc=$rc, $out)"
out="$(sg sprobe-onetree 1)"; rc=$?
[ "$rc" -eq 0 ] && pass "#6334 one suite seen as a parent and its child counts once" \
  || fail "#6334 one suite's subshell was counted as a second suite (rc=$rc, $out)"
out="$(sg sprobe-onetree)"; rc=$?
[ "$rc" -eq 1 ] && pass "#6334 CONTROL: the same one tree with no others allowed refuses (it is counted, not dropped)" \
  || fail "#6334 the one-tree stand-in was not counted at all (rc=$rc, $out)"
out="$(printf '%s bash tools/run-tests.sh\n%s bash tools/run-tests.sh\n' "$PAIRP" "$PAIRC" | _kosmos_suite_roots)"
{ has_pid "$out" "$PAIRP" && ! has_pid "$out" "$PAIRC"; } && pass "#6334 the root of a suite's tree is the one kept" \
  || fail "#6334 _kosmos_suite_roots kept the wrong line ($out)"
out="$(printf '%s bash tools/run-tests.sh\n%s bash tools/run-tests.sh\n' "$SUITE" "$SUITE2" | _kosmos_suite_roots)"
{ has_pid "$out" "$SUITE" && has_pid "$out" "$SUITE2"; } && pass "#6334 CONTROL: two separate suites both stay roots" \
  || fail "#6334 _kosmos_suite_roots merged two separate suites ($out)"
out="$(sg sprobe-live junk)"; rc=$?
[ "$rc" -eq 1 ] && pass "#6334 a third argument that is not a number allows no other suite" \
  || fail "#6334 a junk allowance let a run start beside a suite (rc=$rc, $out)"
out="$( _kosmos_suite_roots() { cat >/dev/null; }; sg sprobe-two 1 )"; rc=$?
[ "$rc" -eq 1 ] && pass "#6334 a roots walk that returns nothing counts every candidate (two live, one allowed: refused)" \
  || fail "#6334 an empty roots walk let a run start beside two suites (rc=$rc, $out)"
out="$(printf '%s bash tools/run-tests.sh\n%s bash tools/run-tests.sh\n' "$DEAD" "$SUITE" | _kosmos_suite_roots)"
{ has_pid "$out" "$SUITE" && ! has_pid "$out" "$DEAD"; } && pass "#6334 a candidate gone by the roots walk is not counted as a suite of its own" \
  || fail "#6334 _kosmos_suite_roots counted a gone pid ($out)"
# The one-tree stand-ins are stopped here, not left to a trap: a later trap below replaces the one above. SUITE2 stays
# for the run-tests.sh arms further down and is stopped after them (and by that later trap).
kill "$PAIRC" "$PAIRP" 2>/dev/null; wait "$PAIRP" 2>/dev/null; PAIRC=""; PAIRP=""   # cleared: a reused pid is not ours

# The suite guard's REAL name arm (pgrep plus the filter), through _kosmos_suite_candidates. Other
# agents' real suites may be live, so a refusal would prove nothing; instead this looks for its OWN
# stand-in's pid in the candidates, then shows the fixture rule drops exactly that line. Started by
# pid and stopped by pid (never by pattern).
cat > "$E2E/tools/run-tests.sh" <<'SH'
#!/bin/bash
if [ "${1:-}" = "--sleep" ]; then sleep "$2"; exit 0; fi
exit 0
SH
chmod +x "$E2E/tools/run-tests.sh"
bash "$E2E/tools/run-tests.sh" --sleep 8 & suite_sp=$!
sleep 1
cands="$(_kosmos_suite_candidates)"; crc=$?
kept="$(printf '%s\n' "$cands" | _kosmos_drop_test_fixtures || true)"
if kill -0 "$suite_sp" 2>/dev/null; then
  printf '%s\n' "$cands" | grep -qE "^$suite_sp " \
    && pass "#4410 the suite guard's real pgrep and filter see a live bash .../tools/run-tests.sh (rc=$crc)" \
    || fail "#4410 the suite guard's real name arm missed a live run-tests.sh stand-in (pid $suite_sp): $cands"
  printf '%s\n' "$kept" | grep -qE "^$suite_sp " \
    && fail "#4410 the sandboxed run-tests.sh stand-in survived the fixture rule, so it would refuse other agents' harnesses" \
    || pass "#4410 the same stand-in, in the fixture sandbox, is dropped by the fixture rule"
else
  echo "SKIP  suite name arm: the stand-in exited before the read (a loaded Mac), so neither arm can answer"
fi
kill "$suite_sp" 2>/dev/null; wait "$suite_sp" 2>/dev/null

# Wired, not only defined: each script asks the other's question on a line that is not a comment,
# and test-install.sh skips it only in a cut's own gate run or on its named override.
_wired() { grep -vE '^[[:space:]]*#' "$1" | grep -q "$2"; }
RT="$HERE/run-tests.sh"; TI="$HERE/test-install.sh"
_wired "$RT" 'kosmos_refuse_if_harness_live "this test run" "KOSMOS_TESTS_IGNORE_HARNESS=1 runs anyway"' \
  && pass "#4410 run-tests.sh asks whether an install harness is live, naming its own override" \
  || fail "#4410 run-tests.sh does NOT call kosmos_refuse_if_harness_live with its own override -- a suite can start beside a harness, or names the cut's override"
_wired "$TI" 'kosmos_refuse_if_suite_live "a full install-harness run"' \
  && pass "#4410 test-install.sh asks whether a test suite is live" \
  || fail "#4410 test-install.sh does NOT call kosmos_refuse_if_suite_live -- a harness can start beside a suite"
_wired "$TI" 'KOSMOS_HARNESS_IGNORE_SUITE:-0}" != 1 \] && ! kosmos_holds_machine_claim; then' \
  && pass "#4410 the harness's suite check stands down only for the claim holder (a cut) or on its override" \
  || fail "#4410 the harness's suite check is not scoped to the claim holder"
_wired "$TI" 'if ! kosmos_holds_machine_claim && \[ "${KOSMOS_HARNESS_IGNORE_CUT' \
  && pass "#4410 the harness's cut check is skipped only for the claim holder, not for KOSMOS_INSTALL_GATE=1 alone" \
  || fail "#4410 the harness's cut check is skipped for yarn test:install-gate outside a cut"
_wired "$RT" '&& ! kosmos_holds_machine_claim; then' \
  && pass "#4410 run-tests.sh's harness check stands down only for the claim holder (a cut's own suite)" \
  || fail "#4410 run-tests.sh's harness check is not scoped to the claim holder"

# kosmos_holds_machine_claim: our live claim yes; a foreign one, none, or no cookie of ours, no.
MCD="$T/mc4410"; mkdir -p "$MCD"; perl -e 'select(undef, undef, undef, 30)' & mcp=$!
printf 'MINE %s %s host release x\n' "$mcp" "$(( $(date +%s) + 600 ))" > "$MCD/machine-claim"
KOSMOS_RUN_MARKER_DIR="$MCD" KOSMOS_MACHINE_CLAIM_COOKIE=MINE bash -c '. "$1"; kosmos_holds_machine_claim' _ "$HERE/lib/cut-guard.sh" \
  && pass "#4410 the run holding the live claim is recognised as the claim holder" \
  || fail "#4410 the claim holder was not recognised, so a cut's own runs would refuse each other"
KOSMOS_RUN_MARKER_DIR="$MCD" KOSMOS_MACHINE_CLAIM_COOKIE=OTHER bash -c '. "$1"; kosmos_holds_machine_claim' _ "$HERE/lib/cut-guard.sh" \
  && fail "#4410 a foreign cookie read as the claim holder" || pass "#4410 CONTROL: a run with another cookie is not the holder"
KOSMOS_RUN_MARKER_DIR="$MCD" bash -c 'unset KOSMOS_MACHINE_CLAIM_COOKIE; . "$1"; kosmos_holds_machine_claim' _ "$HERE/lib/cut-guard.sh" \
  && fail "#4410 a run with no cookie read as the claim holder" || pass "#4410 CONTROL: a run with no cookie (yarn test:install-gate outside a cut) is not the holder"
kill "$mcp" 2>/dev/null; wait "$mcp" 2>/dev/null
KOSMOS_RUN_MARKER_DIR="$MCD" KOSMOS_MACHINE_CLAIM_COOKIE=MINE bash -c '. "$1"; kosmos_holds_machine_claim' _ "$HERE/lib/cut-guard.sh" \
  && fail "#4410 a claim whose holder is dead still read as held" || pass "#4410 CONTROL: a dead holder's claim is not held"

# --- #4498: waiting instead of refusing, and the suite queue ------------------------------------
W="$T/w4498"; mkdir -p "$W/markers"
export KOSMOS_RUN_MARKER_DIR="$W/markers"
# A check that refuses its first N calls, then passes; each call is logged.
wcheck() { local n; n=$(( $(cat "$W/calls" 2>/dev/null || echo 0) + 1 )); echo "$n" > "$W/calls"; [ "$n" -gt "${WPASS_AFTER:-0}" ] && return 0; echo "busy: stand-in run $n" >&2; return 1; }
rm -f "$W/calls"
out="$(WPASS_AFTER=2 KOSMOS_WAIT_SLEEP=: kosmos_wait_until_clear "a test run" wcheck 2>&1)"; rc=$?
{ [ "$rc" -eq 0 ] && [ "$(cat "$W/calls")" = 3 ] && has "$out" "waiting for it" && has "$out" "clear after waiting 60s"; } \
  && pass "#4498 a busy box is asked again every 30 s and the run starts when it clears" \
  || fail "#4498 the wait did not end in a start (rc=$rc, calls=$(cat "$W/calls"), $out)"
rm -f "$W/calls"
out="$(WPASS_AFTER=99 KOSMOS_WAIT_MAX_S=60 KOSMOS_WAIT_SLEEP=: kosmos_wait_until_clear "a test run" wcheck 2>&1)"; rc=$?
{ [ "$rc" -eq 1 ] && [ "$(cat "$W/calls")" = 3 ] && has "$out" "gave up after waiting 60s" && has "$out" "busy: stand-in run 3"; } \
  && pass "#4498 at the bound the wait refuses, with the check's latest reason" \
  || fail "#4498 the bound did not end in a refusal (rc=$rc, calls=$(cat "$W/calls"), $out)"
rm -f "$W/calls"
out="$(WPASS_AFTER=99 KOSMOS_NO_WAIT=1 KOSMOS_WAIT_SLEEP=: kosmos_wait_until_clear "a test run" wcheck 2>&1)"; rc=$?
{ [ "$rc" -eq 1 ] && [ "$(cat "$W/calls")" = 1 ] && ! has "$out" "waiting for it"; } \
  && pass "#4498 KOSMOS_NO_WAIT=1 refuses at once, asking once" \
  || fail "#4498 no-wait still waited (rc=$rc, calls=$(cat "$W/calls"), $out)"
rm -f "$W/calls"
out="$(KOSMOS_WAIT_SLEEP=false kosmos_wait_until_clear "a test run" wcheck 2>&1)"; rc=$?
{ [ "$rc" -eq 0 ] && [ -z "$out" ]; } && pass "#4498 CONTROL: a clear box starts at once and says nothing" \
  || fail "#4498 a clear box did not start quietly (rc=$rc, $out)"

# A waiting suite is not a live suite. The stand-in waiter is a real process of ours, stopped by pid.
# #5914: it is the waiter for every arm from here to its kill below that reads it (#4498, #4609, #4911, #5272, #7512).
# With a 60 s life it could exit mid-section on a loaded box: the lib then dropped its marker as stale and the order
# arms went red together. It lives 600 s, and the #5914 FIXTURE arm before its kill also fails if it did not last.
# WP_LIVE holds it for the EXIT trap only while it is ours, emptied at its kill (as RP_LIVE is below).
perl -e 'select(undef, undef, undef, 600)' & wp=$!; WP_LIVE="$wp"
q_ready "$wp"
printf '100 %s\n%s\n%s\n%s\n' "$wp" "$(ps -ww -o command= -p "$wp")" "$(_kosmos_pid_started_local "$wp")" "$(_kosmos_pid_started "$wp")" > "$W/markers/suitewait.$wp"
printf '#!/bin/sh\nprintf "%s bash tools/run-tests.sh\\n"\n' "$wp" > "$T/sprobe-waiter"; chmod +x "$T/sprobe-waiter"
out="$(KOSMOS_PROCESS_ANCESTOR_PROBE="$T/ancestor-none" KOSMOS_SUITE_SELF_PID=999999 KOSMOS_SUITE_PROBE="$T/sprobe-waiter" kosmos_refuse_if_suite_live "this test run" 2>&1)"; rc=$?
[ "$rc" -eq 0 ] && pass "#4498 a suite that is only waiting for the box does not count as running" \
  || fail "#4498 a waiting suite was counted as running (rc=$rc, $out)"
mv "$W/markers/suitewait.$wp" "$W/held"
out="$(KOSMOS_PROCESS_ANCESTOR_PROBE="$T/ancestor-none" KOSMOS_SUITE_SELF_PID=999999 KOSMOS_SUITE_PROBE="$T/sprobe-waiter" kosmos_refuse_if_suite_live "this test run" 2>&1)"; rc=$?
[ "$rc" -eq 1 ] && pass "#4498 CONTROL: the same process with no waiting marker is a running suite" \
  || fail "#4498 CONTROL: an unmarked suite did not refuse (rc=$rc, $out)"
# #7512: the cut's quiet-box wait (kosmos_cut_quiet_box_busy, which the per-cut wrapper sources) does not count a
# suite that is only waiting, so a suite waiting on the cut's own claim cannot hold the cut. The other four checks are
# stubbed quiet in a subshell, so only the suite arm decides each answer.
cutbusy() (
  kosmos_prepush_build_live() { return 1; }
  _kosmos_shell_shards_live() { return 1; }
  kosmos_running_lines() { return 1; }
  KOSMOS_PROCESS_ANCESTOR_PROBE="$T/ancestor-none" KOSMOS_SUITE_SELF_PID=999999 KOSMOS_SUITE_PROBE="$1" kosmos_cut_quiet_box_busy
)
out="$(cutbusy "$T/sprobe-waiter" 2>&1)"; rc=$?
[ "$rc" -eq 0 ] && has "$out" "suite $wp" && pass "#7512 CONTROL: the cut's quiet-box wait counts an unmarked suite as running, by its pid" \
  || fail "#7512 CONTROL: an unmarked suite did not hold the cut (rc=$rc, $out)"
mv "$W/held" "$W/markers/suitewait.$wp"
out="$(cutbusy "$T/sprobe-waiter" 2>&1)"; rc=$?
[ "$rc" -eq 1 ] && [ -z "$out" ] && pass "#7512 the cut's quiet-box wait does not count a suite that is only waiting (the 0.7.73 deadlock)" \
  || fail "#7512 a waiting suite held the cut (rc=$rc, $out)"
printf '#!/bin/sh\nprintf "%s bash tools/run-tests.sh\\n%s bash tools/run-tests.sh\\n"\n' "$wp" "$$" > "$T/sprobe-both"; chmod +x "$T/sprobe-both"
out="$(cutbusy "$T/sprobe-both" 2>&1)"; rc=$?
[ "$rc" -eq 0 ] && [ "$out" = "suite $$" ] && pass "#7512 beside a waiting suite, a running one still holds the cut, named by its pid" \
  || fail "#7512 a running suite beside a waiter did not hold the cut (rc=$rc, $out)"
printf '#!/bin/sh\nexit 3\n' > "$T/sprobe-broken"; chmod +x "$T/sprobe-broken"
out="$(cutbusy "$T/sprobe-broken" 2>&1)"; rc=$?
[ "$rc" -eq 0 ] && has "$out" "could not tell whether a test suite runs" && pass "#7512 a suite read that fails holds the cut (busy, the safe side)" \
  || fail "#7512 a failed suite read let the cut go (rc=$rc, $out)"
out="$( kosmos_running_lines() { [ "$1" = tools/browser-checks.sh ] && { echo "1 bash tools/browser-checks.sh"; return 0; }; return 1; }
        kosmos_prepush_build_live() { return 1; }; _kosmos_shell_shards_live() { return 1; }
        KOSMOS_SUITE_PROBE="$T/sprobe-waiter" KOSMOS_PROCESS_ANCESTOR_PROBE="$T/ancestor-none" KOSMOS_SUITE_SELF_PID=999999 kosmos_cut_quiet_box_busy 2>&1 )"; rc=$?
[ "$rc" -eq 0 ] && has "$out" "running: tools/browser-checks.sh" && pass "#7512 a browser-checks run still holds the cut while a suite only waits" \
  || fail "#7512 a browser-checks run did not hold the cut (rc=$rc, $out)"
mv "$W/markers/suitewait.$wp" "$W/held"
# #7512 review 1: the real chain, not a hand-written marker. A suite queued behind a FOREIGN machine claim (the real
# kosmos_refuse_if_machine_claimed, inside the real kosmos_wait_until_clear --suite-queue) holds a verified waiting marker
# while it sleeps, and the cut's quiet-box wait then reads that suite as not running. The sleep seam asks both.
_rm_claim() { rm -f "$(_kosmos_machine_claim_file)"; }
(
  KOSMOS_MACHINE_CLAIM_COOKIE="cut-7512-stand-in"; export KOSMOS_MACHINE_CLAIM_COOKIE
  kosmos_claim_machine 30
)
claimcheck() { kosmos_refuse_if_machine_claimed "this test run"; }
printf '#!/bin/sh\nprintf "%s bash tools/run-tests.sh\\n"\n' "$$" > "$T/sprobe-self"; chmod +x "$T/sprobe-self"
cutsleep() {
  [ -f "$W/markers/suitewait.$$" ] && echo marked >> "$W/chain" || echo unmarked >> "$W/chain"
  if cutbusy "$T/sprobe-self" >/dev/null 2>&1; then echo busy >> "$W/chain"; else echo quiet >> "$W/chain"; fi
}
rm -f "$W/chain"
out="$(unset KOSMOS_MACHINE_CLAIM_COOKIE; KOSMOS_WAIT_MAX_S=60 KOSMOS_WAIT_EVERY_S=30 KOSMOS_WAIT_QUEUE_CEIL_S=60 KOSMOS_WAIT_SLEEP=cutsleep \
  kosmos_wait_until_clear "this test run" --suite-queue claimcheck 2>&1)"; rc=$?
chain="$(tr '\n' ' ' < "$W/chain" 2>/dev/null)"
{ [ "$rc" -eq 1 ] && has "$out" "reserved for a release" && has "$chain" "marked quiet" && ! has "$chain" "unmarked"; } \
  && pass "#7512 a suite queued behind a foreign claim is marked waiting while it sleeps, and the cut's wait reads it as not running" \
  || fail "#7512 the claim-to-marker chain broke (rc=$rc, chain: $chain, $out)"
[ ! -e "$W/markers/suitewait.$$" ] && pass "#7512 the waiter's marker is gone once its wait gives up" \
  || fail "#7512 a given-up wait left its marker"
_rm_claim; rm -f "$W/chain"
out="$(cutbusy "$T/sprobe-self" 2>&1)"; rc=$?
[ "$rc" -eq 0 ] && [ "$out" = "suite $$" ] && pass "#7512 CONTROL: the same suite with no wait running reads as a running suite" \
  || fail "#7512 CONTROL: an unmarked suite read as quiet (rc=$rc, $out)"
# #7512 review 3: each of the other four checks holds the cut on its own (busy, and unreadable), with no suite at all.
printf '#!/bin/sh\nexit 1\n' > "$T/sprobe-none"; chmod +x "$T/sprobe-none"
cutonly() (   # <which check is busy> ; every other check quiet
  kosmos_prepush_build_live() { [ "$CUTONLY" = prepush ]; }
  pgrep() { case "$CUTONLY" in shards) return 0 ;; shards-unreadable) return 2 ;; *) return 1 ;; esac; }
  kosmos_running_lines() {
    case "$CUTONLY:$1" in install:tools/test-install.sh) echo "1 bash tools/test-install.sh"; return 0 ;;
      install-unreadable:tools/test-install.sh) return 2 ;; esac
    return 1
  }
  KOSMOS_PROCESS_ANCESTOR_PROBE="$T/ancestor-none" KOSMOS_SUITE_SELF_PID=999999 KOSMOS_SUITE_PROBE="$T/sprobe-none" kosmos_cut_quiet_box_busy
)
for c in "prepush:relay pre-push build" "shards:shell shards running" "shards-unreadable:could not tell whether shell shards run" \
         "install:running: tools/test-install.sh" "install-unreadable:could not tell whether tools/test-install.sh runs"; do
  out="$(CUTONLY="${c%%:*}" cutonly 2>&1)"; rc=$?
  { [ "$rc" -eq 0 ] && has "$out" "${c#*:}"; } && pass "#7512 ${c%%:*} alone holds the cut ($out)" \
    || fail "#7512 ${c%%:*} alone did not hold the cut (rc=$rc, $out)"
done
out="$(CUTONLY=none cutonly 2>&1)"; rc=$?
{ [ "$rc" -eq 1 ] && [ -z "$out" ]; } && pass "#7512 CONTROL: with every check quiet the box reads quiet (rc 1, nothing said)" \
  || fail "#7512 CONTROL: an all-quiet box did not read quiet (rc=$rc, $out)"
# #7512 review 4: the path the real wrapper takes, with NO probe: the suite list comes from _kosmos_suite_candidates (its
# real pgrep match is tested on its own above; here it is stubbed so another agent's live suite cannot change the answer).
nprobe() (
  kosmos_prepush_build_live() { return 1; }; _kosmos_shell_shards_live() { return 1; }; kosmos_running_lines() { return 1; }
  _kosmos_suite_candidates() { printf '%s bash tools/run-tests.sh\n' "$wp"; }
  unset KOSMOS_SUITE_PROBE
  KOSMOS_PROCESS_ANCESTOR_PROBE="$T/ancestor-none" KOSMOS_SUITE_SELF_PID=999999 kosmos_cut_quiet_box_busy
)
out="$(nprobe 2>&1)"; rc=$?
[ "$rc" -eq 0 ] && [ "$out" = "suite $wp" ] && pass "#7512 with no probe (the wrapper's path) an unmarked suite holds the cut" \
  || fail "#7512 with no probe an unmarked suite did not hold the cut (rc=$rc, $out)"
mv "$W/held" "$W/markers/suitewait.$wp"
out="$(nprobe 2>&1)"; rc=$?
[ "$rc" -eq 1 ] && [ -z "$out" ] && pass "#7512 with no probe a waiting suite does not hold the cut" \
  || fail "#7512 with no probe a waiting suite held the cut (rc=$rc, $out)"
# #7512 review 4: a waiter whose marker says it ignores the machine claim (line 7) can start while the cut's claim
# stands, so it still holds the cut.
printf 'heavy\n\nignores-claim\n' >> "$W/markers/suitewait.$wp"   # lines 5, 6 and 7 (the file ends in a newline)
[ "$(sed -n '7p' "$W/markers/suitewait.$wp")" = ignores-claim ] || fail "#7512 the fixture's line 7 is not ignores-claim"
out="$(cutbusy "$T/sprobe-waiter" 2>&1)"; rc=$?
[ "$rc" -eq 0 ] && [ "$out" = "suite $wp" ] && pass "#7512 a waiter that ignores the machine claim still holds the cut" \
  || fail "#7512 a claim-ignoring waiter let the cut go (rc=$rc, $out)"
mv "$W/markers/suitewait.$wp" "$W/held"
# And the writer: a real queued wait with KOSMOS_IGNORE_MACHINE_CLAIM set writes line 7, and the cut counts it.
rm -f "$W/chain"
alwaysbusy() { echo "busy: a stand-in blocker"; return 1; }
out="$(KOSMOS_IGNORE_MACHINE_CLAIM=1 KOSMOS_WAIT_MAX_S=60 KOSMOS_WAIT_EVERY_S=30 KOSMOS_WAIT_QUEUE_CEIL_S=60 KOSMOS_WAIT_SLEEP=cutsleep \
  kosmos_wait_until_clear "this test run" --suite-queue alwaysbusy 2>&1)"; rc=$?
chain="$(tr '\n' ' ' < "$W/chain" 2>/dev/null)"
{ [ "$rc" -eq 1 ] && has "$chain" "marked busy" && ! has "$chain" "quiet"; } \
  && pass "#7512 a queued wait that ignores the machine claim is marked so, and holds the cut while it waits" \
  || fail "#7512 a claim-ignoring queued wait read as not running (rc=$rc, chain: $chain)"
rm -f "$W/chain"
# #7512 review 5: the waiter unmarks (its wait passed) between being confirmed and its marker being read: busy, never
# read as claim-bound. The liveness check is stubbed to confirm and then remove the marker, as the waiter's unmark would.
mv "$W/held" "$W/markers/suitewait.$wp"
out="$( _kosmos_suite_waiter_live() { [ "$1" = "$wp" ] || return 1; rm -f "$W/markers/suitewait.$wp"; return 0; }
        cutbusy "$T/sprobe-waiter" 2>&1 )"; rc=$?
[ "$rc" -eq 0 ] && [ "$out" = "suite $wp" ] && pass "#7512 a waiter that unmarks between its check and its marker's read holds the cut" \
  || fail "#7512 a waiter unmarking mid-read let the cut go (rc=$rc, $out)"
[ -e "$W/markers/suitewait.$wp" ] || printf '100 %s\n%s\n%s\n%s\n' "$wp" "$(ps -ww -o command= -p "$wp")" "$(_kosmos_pid_started_local "$wp")" "$(_kosmos_pid_started "$wp")" > "$W/markers/suitewait.$wp"
mv "$W/markers/suitewait.$wp" "$W/held"
# #7512 review 5: a process DESCENDED from a waiter (its $( ) subshells carry the suite's command line) is the waiter's,
# so it does not hold the cut; the same child with its parent unmarked does.
bash -c 'perl -e "select(undef, undef, undef, 60)" & wait' </dev/null >/dev/null 2>&1 & wpar=$!
q_ready "$wpar" 'bash -c*'
wchild=""; for _i in 1 2 3 4 5 6 7 8 9 10; do wchild="$(pgrep -P "$wpar" perl 2>/dev/null | head -1)"; [ -n "$wchild" ] && break; sleep 0.2; done
printf '#!/bin/sh\nprintf "%s bash tools/run-tests.sh\\n"\n' "$wchild" > "$T/sprobe-child"; chmod +x "$T/sprobe-child"
# kosmos#9362: the pipe-status lint flagged this line for the pgrep pipe above (it is out of its range now); rc here
# reads cutbusy's own status.
out="$(cutbusy "$T/sprobe-child" 2>&1)"; rc=$?   # pipe-status-ok
{ [ -n "$wchild" ] && [ "$rc" -eq 0 ] && [ "$out" = "suite $wchild" ]; } && pass "#7512 CONTROL: a child of an unmarked parent holds the cut" \
  || fail "#7512 CONTROL: a child of an unmarked parent did not hold the cut (child=$wchild rc=$rc, $out)"
printf '100 %s\n%s\n%s\n%s\n' "$wpar" "$(ps -ww -o command= -p "$wpar")" "$(_kosmos_pid_started_local "$wpar")" "$(_kosmos_pid_started "$wpar")" > "$W/markers/suitewait.$wpar"
out="$(cutbusy "$T/sprobe-child" 2>&1)"; rc=$?
{ [ -n "$wchild" ] && [ "$rc" -eq 1 ] && [ -z "$out" ]; } && pass "#7512 a child of a waiting suite does not hold the cut (the ancestor walk)" \
  || fail "#7512 a waiter's child held the cut (child=$wchild rc=$rc, $out)"
rm -f "$W/markers/suitewait.$wpar"; kill "$wchild" "$wpar" 2>/dev/null; wait "$wpar" 2>/dev/null
# And the wiring the chain leans on: run-tests.sh asks about the claim inside the box check, and waits for that check in
# the suite queue (which is what writes the marker).
_wired "$RT" '^_rt_box_clear() {' && grep -A1 '^_rt_box_clear() {' "$RT" | grep -q 'kosmos_refuse_if_machine_claimed "this test run" || return 1' \
  && pass "#7512 run-tests.sh's box check asks about the machine claim first" \
  || fail "#7512 run-tests.sh's box check no longer asks about the machine claim on its first line"
_wired "$RT" 'kosmos_wait_until_clear "this test run" --suite-queue _rt_box_clear' \
  && pass "#7512 run-tests.sh waits for its box check in the suite queue (the queue writes the waiting marker)" \
  || fail "#7512 run-tests.sh no longer waits in the suite queue, so a suite held by a claim waits unmarked"
# The right start time with the wrong command, so ONLY the command check can call it stale (Kano's review: with no
# start time the start-time check caught it first, and removing the command check left this green).
printf '100 %s\nnot its command\n%s\n%s\n' "$wp" "$(_kosmos_pid_started_local "$wp")" "$(_kosmos_pid_started "$wp")" > "$W/markers/suitewait.$wp"
out="$(KOSMOS_PROCESS_ANCESTOR_PROBE="$T/ancestor-none" KOSMOS_SUITE_SELF_PID=999999 KOSMOS_SUITE_PROBE="$T/sprobe-waiter" kosmos_refuse_if_suite_live "this test run" 2>&1)"; rc=$?
{ [ "$rc" -eq 1 ] && [ ! -e "$W/markers/suitewait.$wp" ]; } && pass "#4498 a waiting marker whose pid now runs another command is stale: counted as running and removed" \
  || fail "#4498 a recycled-pid waiting marker was trusted (rc=$rc, $out)"
# Same command, different start time: a new suite that inherited a dead waiter's pid (review 1). Every suite's command
# is the same, so the command alone cannot tell them apart.
printf '100 %s\n%s\nMon Jan  1 00:00:00 2001\n' "$wp" "$(ps -ww -o command= -p "$wp")" > "$W/markers/suitewait.$wp"
out="$(KOSMOS_PROCESS_ANCESTOR_PROBE="$T/ancestor-none" KOSMOS_SUITE_SELF_PID=999999 KOSMOS_SUITE_PROBE="$T/sprobe-waiter" kosmos_refuse_if_suite_live "this test run" 2>&1)"; rc=$?
{ [ "$rc" -eq 1 ] && [ ! -e "$W/markers/suitewait.$wp" ]; } && pass "#4498 a waiting marker with the same command but another start time is stale: counted as running" \
  || fail "#4498 a recycled pid running the same command was taken for the waiter (rc=$rc, $out)"

# A waiter's own subshells, several levels down, are part of the waiter (review 1): a candidate two levels below the
# waiter is dropped. A real process tree of ours: sh -> sh -> perl, all stopped by pid below.
# Each level runs a second command, so no shell execs straight into its child.
sh -c 'sh -c "perl -e \"select(undef, undef, undef, 60)\"; :" & wait; :' & deep=$!
q_ready "$deep" 'sh -c*'
sleep 1; mid="$(pgrep -P "$deep" | head -1)"; leaf="$(pgrep -P "$mid" 2>/dev/null | head -1)"
printf '100 %s\n%s\n%s\n%s\n' "$deep" "$(ps -ww -o command= -p "$deep")" "$(_kosmos_pid_started_local "$deep")" "$(_kosmos_pid_started "$deep")" > "$W/markers/suitewait.$deep"
if [ -n "$leaf" ]; then
  out="$(printf '%s bash tools/run-tests.sh\n' "$leaf" | _kosmos_drop_suite_waiters)"
  [ -z "$out" ] && pass "#4498 a subshell two levels below a waiter is part of the waiter" \
    || fail "#4498 a waiter's grandchild was counted as a separate suite ($out)"
  rm -f "$W/markers/suitewait.$deep"
  out="$(printf '%s bash tools/run-tests.sh\n' "$leaf" | _kosmos_drop_suite_waiters)"
  [ -n "$out" ] && pass "#4498 CONTROL: the same process with no waiter above it is kept" || fail "#4498 CONTROL: an unrelated process was dropped"
else
  fail "#4498 could not build the three-level process tree for the walk test"
fi
for p in $leaf $mid $deep; do kill "$p" 2>/dev/null; done; wait "$deep" 2>/dev/null
rm -f "$W/markers/suitewait.$deep"

# #4609: a candidate that is gone is not a running suite. The real case is a waiter's $( ) subshell that was in pgrep's
# snapshot and exited before the walk read its parent: the walk ends on an empty ppid, and before this fix the dead
# subshell was counted as live, so with a dozen waiters polling the front one never started. $DEAD is exactly that: a
# `bash tools/run-tests.sh` line whose pid no longer exists.
out="$(printf '%s bash tools/run-tests.sh\n' "$DEAD" | _kosmos_drop_suite_waiters)"
[ -z "$out" ] && pass "#4609 a suite candidate that exited before the walk is not a live suite" \
  || fail "#4609 an exited candidate was counted as a live suite ($out)"
printf '#!/bin/sh\nprintf "%s bash tools/run-tests.sh\\n"\n' "$DEAD" > "$T/sprobe-gone"; chmod +x "$T/sprobe-gone"
out="$(KOSMOS_PROCESS_ANCESTOR_PROBE="$T/ancestor-none" KOSMOS_SUITE_SELF_PID=999999 KOSMOS_SUITE_PROBE="$T/sprobe-gone" kosmos_refuse_if_suite_live "this test run" 2>&1)"; rc=$?
[ "$rc" -eq 0 ] && pass "#4609 and the suite check lets a run start past it" \
  || fail "#4609 an exited candidate still refused a run (rc=$rc, $out)"
# CONTROL: the same line for a live process with no waiter above it is kept, so the drop is about existence, not the line.
out="$(printf '%s bash tools/run-tests.sh\n' "$SUITE" | _kosmos_drop_suite_waiters)"
has_pid "$out" "$SUITE" && pass "#4609 CONTROL: a live candidate with no waiter above it is kept" \
  || fail "#4609 CONTROL: a live suite candidate was dropped ($out)"
# Only ESRCH is gone. A pid we may not signal (pid 1 as a normal user: EPERM) still exists and stays counted; run as root
# the signal succeeds, which keeps it too.
out="$(printf '1 bash tools/run-tests.sh\n' | _kosmos_drop_suite_waiters)"
has_pid "$out" 1 && pass "#4609 a pid that cannot be signalled (EPERM) is not taken for gone" \
  || fail "#4609 an EPERM pid was dropped as gone ($out)"

# The queue: the oldest waiter goes first; a run with no marker is behind every waiter.
rm -f "$W/held"; printf '100 %s\n%s\n%s\n%s\n' "$wp" "$(ps -ww -o command= -p "$wp")" "$(_kosmos_pid_started_local "$wp")" "$(_kosmos_pid_started "$wp")" > "$W/markers/suitewait.$wp"
out="$(kosmos_refuse_if_earlier_suite_waiter "this test run" 2>&1)"; rc=$?
{ [ "$rc" -eq 1 ] && has_pid "$out" "$wp"; } && pass "#4498 a run that is not yet queued waits behind a queued suite" \
  || fail "#4498 an unqueued run jumped the queue (rc=$rc, $out)"
kosmos_mark_suite_waiting 200
out="$(kosmos_refuse_if_earlier_suite_waiter "this test run" 2>&1)"; rc=$?
[ "$rc" -eq 1 ] && pass "#4498 a later waiter waits for the earlier one" || fail "#4498 a later waiter went first (rc=$rc, $out)"
kosmos_mark_suite_waiting 50
out="$(kosmos_refuse_if_earlier_suite_waiter "this test run" 2>&1)"; rc=$?
[ "$rc" -eq 0 ] && pass "#4498 CONTROL: the earliest waiter goes" || fail "#4498 the earliest waiter was held (rc=$rc, $out)"
kosmos_unmark_suite_waiting

# --- #4609 light lane: a light run goes ahead of heavy waiters, one at a time; a heavy one past the starve line goes first --
# lwait <queue time> [class]: rewrite the stand-in waiter's marker (class on line 5, none for an older lib's marker).
lwait() { { printf '%s %s\n%s\n%s\n%s\n' "$1" "$wp" "$(ps -ww -o command= -p "$wp")" "$(_kosmos_pid_started_local "$wp")" "$(_kosmos_pid_started "$wp")"; [ -n "${2:-}" ] && printf '%s\n' "$2"; } > "$W/markers/suitewait.$wp"; }
NOW="$(date +%s)"
lwait $((NOW - 60)) heavy                             # a #4609-lib heavy waiter (class on line 5)
KOSMOS_QUEUE_CLASS=light kosmos_mark_suite_waiting $((NOW - 30))
out="$(kosmos_refuse_if_earlier_suite_waiter "this test run" 2>&1)"; rc=$?
[ "$rc" -eq 0 ] && pass "#4609 a light run goes ahead of an older heavy waiter" \
  || fail "#4609 a light run waited behind a heavy one (rc=$rc, $out)"
[ "$(sed -n '5p' "$W/markers/suitewait.$$")" = light ] && pass "#4609 the marker records the class on line 5" \
  || fail "#4609 the marker's line 5 is not the class ($(sed -n '5p' "$W/markers/suitewait.$$"))"
kosmos_mark_suite_waiting $((NOW - 30))                # CONTROL: the same place, heavy
out="$(kosmos_refuse_if_earlier_suite_waiter "this test run" 2>&1)"; rc=$?
{ [ "$rc" -eq 1 ] && has "$out" "is ahead of" && has_pid "$out" "$wp"; } && pass "#4609 CONTROL: a heavy run in the same place waits behind the older heavy one" \
  || fail "#4609 CONTROL: a heavy run jumped an older heavy waiter (rc=$rc, $out)"
lwait $((NOW - 3000)) heavy                           # heavy, past the default starve line (2700 s)
KOSMOS_QUEUE_CLASS=light kosmos_mark_suite_waiting $((NOW - 30))
out="$(kosmos_refuse_if_earlier_suite_waiter "this test run" 2>&1)"; rc=$?
{ [ "$rc" -eq 1 ] && has_pid "$out" "$wp"; } && pass "#4609 a heavy waiter past the starve line goes ahead of a light run" \
  || fail "#4609 a starving heavy waiter was passed by a light run (rc=$rc, $out)"
out="$(KOSMOS_QUEUE_STARVE_S=4000 kosmos_refuse_if_earlier_suite_waiter "this test run" 2>&1)"; rc=$?
[ "$rc" -eq 0 ] && pass "#4609 CONTROL: under a longer starve line the same heavy waiter does not" \
  || fail "#4609 CONTROL: KOSMOS_QUEUE_STARVE_S did not move the starve line (rc=$rc, $out)"
# #4911 reviews 12 and 13: a marker with NO class line is a lib from before #4609 (oldest-first). While one is live,
# another waiter is ahead of this one only when it is ahead by BOTH older rules (oldest-first and #4609's rank), so no
# two waiters can each name the other (tools/test-light-side-4911.sh runs three generations live). An older pre-#4609
# waiter that #4609's rank puts BEHIND a light run is not ahead of it; the same waiter starving (past the line) is.
lwait $((NOW - 60))
KOSMOS_QUEUE_CLASS=light kosmos_mark_suite_waiting $((NOW - 30))
out="$(kosmos_refuse_if_earlier_suite_waiter "this test run" 2>&1)"; rc=$?
[ "$rc" -eq 0 ] && pass "#4911 with a pre-#4609 waiter live: an older one that #4609's rank puts behind a light run is not ahead" \
  || fail "#4911 a pre-#4609 waiter behind by #4609's rank was counted ahead (rc=$rc, $out)"
lwait $((NOW - 3000))
out="$(kosmos_refuse_if_earlier_suite_waiter "this test run" 2>&1)"; rc=$?
{ [ "$rc" -eq 1 ] && has_pid "$out" "$wp"; } && pass "#4911 CONTROL: the same pre-#4609 waiter, starving, is ahead by both rules" \
  || fail "#4911 CONTROL: a starving older pre-#4609 waiter was not ahead (rc=$rc, $out)"
lwait $((NOW - 60)) light                             # two light runs: oldest first between them
KOSMOS_QUEUE_CLASS=light kosmos_mark_suite_waiting $((NOW - 30))
out="$(kosmos_refuse_if_earlier_suite_waiter "this test run" 2>&1)"; rc=$?
{ [ "$rc" -eq 1 ] && has_pid "$out" "$wp"; } && pass "#4609 two light runs keep oldest-first order between them" \
  || fail "#4609 a later light run went ahead of an earlier one (rc=$rc, $out)"
# --- #5272 the main canary waits first among waiters, one canary at a time, and only a REAL main canary ---
# cw <pid> <queue time> <class>: a CURRENT-lib marker (6 lines: line 5 the class, line 6 the side flag, empty here).
# lwait above writes 5 lines, which every reader takes as an older lib and switches to the legacy order (no canary),
# so these arms need the 6-line shape; the legacy arm below uses lwait on purpose.
cw() { printf '%s %s\n%s\n%s\n%s\n%s\n\n' "$2" "$1" "$(ps -ww -o command= -p "$1")" "$(_kosmos_pid_started_local "$1")" "$(_kosmos_pid_started "$1")" "$3" > "$W/markers/suitewait.$1"; }
# A canary is honoured only when it IS one: `bash <absolute tree>/tools/run-tests.sh` on a commit already on that tree's
# origin/main (_kosmos_canary_genuine). Stand-ins: the same fake run-tests.sh in a tree ON main and one OFF it.
CT="$(mktemp -d /tmp/canary5272.XXXXXX)"
ctree() {   # <dir> <on|off>: a git tree whose HEAD is (on) or is not (off) an ancestor of refs/remotes/origin/main
  mkdir -p "$1/tools"; printf '#!/bin/bash\nwhile :; do sleep 1; done\n' > "$1/tools/run-tests.sh"
  git -C "$1" init -q && git -C "$1" -c user.email=t@t -c user.name=t commit -q --allow-empty -m one || return 1
  if [ "$2" = on ]; then git -C "$1" update-ref refs/remotes/origin/main HEAD
  else git -C "$1" update-ref refs/remotes/origin/main HEAD; git -C "$1" -c user.email=t@t -c user.name=t commit -q --allow-empty -m two; fi
}
ctree "$CT/main" on; ctree "$CT/branch" off
# The light arms above leave the stand-in's marker in the 5-line (older-lib) shape, which switches every reader to the
# legacy order where a canary is heavy. Clear it, or these arms test the legacy path while their names say otherwise.
rm -f "$W/markers/suitewait.$wp"
bash "$CT/main/tools/run-tests.sh" & g1=$!
bash "$CT/main/tools/run-tests.sh" & g2=$!
bash "$CT/branch/tools/run-tests.sh" & g3=$!
# Each stand-in's command line must read as its run-tests.sh before cw records it (bash stays the process once it has
# exec'd). The glob needs the absolute tree, so it cannot match this script's own command, which is what ps shows
# between the fork and the exec.
for g in "$g1" "$g2" "$g3"; do q_ready "$g" 'bash /*/tools/run-tests.sh*'; done
NOW="$(date +%s)"
cw "$g1" $((NOW - 10)) canary                         # a real main canary, newest of all
kosmos_mark_suite_waiting $((NOW - 3000))              # this run: heavy, STARVING
ahead="$(_kosmos_suite_waiters_ahead | tr '\n' ' ')"
has_pid "$ahead" "$g1" && pass "#5272 a real main canary goes ahead of an older STARVING heavy run" \
  || fail "#5272 a real main canary waited behind a starving heavy run (ahead: $ahead)"
cw "$g1" $((NOW - 10)) heavy                          # CONTROL: the same waiter, heavy
ahead="$(_kosmos_suite_waiters_ahead | tr '\n' ' ')"
! has_pid "$ahead" "$g1" && pass "#5272 CONTROL: the same waiter queued heavy is behind the starving run" \
  || fail "#5272 CONTROL: a newer heavy waiter was ahead of a starving one (ahead: $ahead)"
rm -f "$W/markers/suitewait.$g1"
cw "$wp" $((NOW - 10)) canary                         # a run that only SAYS canary (not a main suite)
ahead="$(_kosmos_suite_waiters_ahead | tr '\n' ' ')"
! has_pid "$ahead" "$wp" && pass "#5272 a run that only names itself canary (not a main suite) is read as heavy" \
  || fail "#5272 a self-declared canary jumped the queue (ahead: $ahead)"
cw "$g3" $((NOW - 10)) canary                         # a full suite, but on a commit NOT on origin/main
ahead="$(_kosmos_suite_waiters_ahead | tr '\n' ' ')"
! has_pid "$ahead" "$g3" && pass "#5272 a suite of a commit not on origin/main is read as heavy, though it claims canary" \
  || fail "#5272 a branch suite claiming canary jumped the queue (ahead: $ahead)"
rm -f "$W/markers/suitewait.$wp" "$W/markers/suitewait.$g3"
# One canary at a time: of two real canaries only the older ranks as canary.
cw "$g1" $((NOW - 100)) canary; cw "$g2" $((NOW - 10)) canary
kosmos_mark_suite_waiting $((NOW - 50))                # this run: heavy, between them
ahead="$(_kosmos_suite_waiters_ahead | tr '\n' ' ')"
{ has_pid "$ahead" "$g1" && ! has_pid "$ahead" "$g2"; } && pass "#5272 of two canaries only the older ranks as canary; the newer waits as heavy" \
  || fail "#5272 two canaries were both ahead, or neither (ahead: $ahead)"
cw "$g1" $((NOW - 10)) canary                         # equal queue times: the lower pid is the canary
lo="$g1"; hi="$g2"; [ "$g2" -lt "$g1" ] && { lo="$g2"; hi="$g1"; }
ahead="$(_kosmos_suite_waiters_ahead | tr '\n' ' ')"
{ has_pid "$ahead" "$lo" && ! has_pid "$ahead" "$hi"; } && pass "#5272 two canaries queued in the same second: the lower pid is the canary" \
  || fail "#5272 the equal-time canary tie went the wrong way (lo $lo, hi $hi, ahead: $ahead)"
rm -f "$W/markers/suitewait.$g2"
# Mixed generations: while a waiter from an older lib is live (a 5-line marker), every reader uses the older order,
# which has no canary, so the canary is heavy there and all readers still agree.
cw "$g1" $((NOW - 10)) canary; lwait $((NOW - 200)) heavy
ahead="$(_kosmos_suite_waiters_ahead | tr '\n' ' ')"
! has_pid "$ahead" "$g1" && pass "#5272 with an older-lib waiter live, a canary is heavy (the older order has none)" \
  || fail "#5272 a canary used its rank under an older lib's order (ahead: $ahead)"
rm -f "$W/markers/suitewait.$g1" "$W/markers/suitewait.$wp"
# This run asks for canary but is not a main suite: the marker records the ask, the order reads heavy, and it is told.
cw "$wp" $((NOW - 100)) heavy
KOSMOS_QUEUE_CLASS=canary kosmos_mark_suite_waiting $((NOW - 30))
[ "$(sed -n '5p' "$W/markers/suitewait.$$")" = canary ] && pass "#5272 the marker records the canary ask on line 5" \
  || fail "#5272 the marker's line 5 is $(sed -n '5p' "$W/markers/suitewait.$$"), not canary"
out="$(kosmos_refuse_if_earlier_suite_waiter "this test run" 2>&1)"; rc=$?
{ [ "$rc" -eq 1 ] && has_pid "$out" "$wp" && has "$out" "#5272" && has "$out" "read as heavy"; } \
  && pass "#5272 a run that asks for canary but is not one waits as heavy, and its refusal says why" \
  || fail "#5272 a non-canary asking for canary was not held or not told (rc=$rc, $out)"
kill "$g1" "$g2" "$g3" 2>/dev/null; wait "$g1" "$g2" "$g3" 2>/dev/null; rm -f "$W/markers/suitewait.$wp"; rm -rf "$CT"
KOSMOS_QUEUE_CLASS=bogus kosmos_mark_suite_waiting $((NOW - 30))
[ "$(sed -n '5p' "$W/markers/suitewait.$$")" = heavy ] && pass "#4609 an unknown class is recorded as heavy" \
  || fail "#4609 an unknown class was recorded as $(sed -n '5p' "$W/markers/suitewait.$$")"
kosmos_unmark_suite_waiting
lwait 100
case "$(ps -ww -o command= -p "$wp" 2>/dev/null)" in perl*) true ;; *) false ;; esac && pass "#5914 FIXTURE: the stand-in waiter is still alive after the last arm that read it" \
  || fail "#5914 FIXTURE: the stand-in waiter $wp exited before the arms that read it finished, so their reds above may be the fixture, not the queue"
kill "$wp" 2>/dev/null; wait "$wp" 2>/dev/null; WP_LIVE=""
out="$(kosmos_refuse_if_earlier_suite_waiter "this test run" 2>&1)"; rc=$?
{ [ "$rc" -eq 0 ] && [ ! -e "$W/markers/suitewait.$wp" ]; } && pass "#4498 a dead waiter holds no place and its marker is removed" \
  || fail "#4498 a dead waiter still held the queue (rc=$rc, $out)"

# The second ask: clear once, but something started while this run was still marked, so it goes
# back to waiting in its OLD place, then starts. The check logs the queue time it sees each call.
qcheck() { local n; n=$(( $(cat "$W/calls" 2>/dev/null || echo 0) + 1 )); echo "$n" > "$W/calls"
  sed -n '1p' "$W/markers/suitewait.$$" 2>/dev/null | cut -d' ' -f1 >> "$W/seen"
  case "$n" in 1|3) echo "busy: call $n" >&2; return 1 ;; esac; return 0; }
rm -f "$W/calls" "$W/seen"
# Real one-second sleeps (review 1): with no sleep every mark lands in the same second, and a re-mark that took a
# NEW time would look the same as one that kept the old place.
out="$(KOSMOS_WAIT_EVERY_S=1 kosmos_wait_until_clear "this test run" --suite-queue qcheck 2>&1)"; rc=$?
seen="$(sort -u "$W/seen" | grep -c .)"
{ [ "$rc" -eq 0 ] && [ "$(cat "$W/calls")" = 5 ] && [ "$seen" = 1 ] && [ ! -e "$W/markers/suitewait.$$" ]; } \
  && pass "#4498 a harness that appears as the suite unqueues sends it back to waiting in its old place" \
  || fail "#4498 the second ask misbehaved (rc=$rc, calls=$(cat "$W/calls"), queue times seen=$seen, $out)"
rm -f "$W/calls"
# #4574: wsame refuses with the same words every call; the give-up arms use it so nothing in them varies but the queue.
wsame() { local n; n=$(( $(cat "$W/calls" 2>/dev/null || echo 0) + 1 )); echo "$n" > "$W/calls"; [ "$n" -gt "${WPASS_AFTER:-0}" ] && return 0; echo "busy: stand-in run" >&2; return 1; }
out="$(WPASS_AFTER=99 KOSMOS_WAIT_MAX_S=30 KOSMOS_WAIT_SLEEP=: kosmos_wait_until_clear "this test run" --suite-queue wsame 2>&1)"; rc=$?
{ [ "$rc" -eq 1 ] && [ ! -e "$W/markers/suitewait.$$" ]; } && pass "#4498 a suite that gives up leaves the queue" \
  || fail "#4498 a suite that gave up left its marker (rc=$rc, $out)"

# --- #4574: in the queue the bound counts from the last time a waiter AHEAD left ------------------
# Three live stand-in waiters with earlier queue times sit ahead of this run. A waiter leaves the queue by removing its
# marker (what a waiter that starts does), and the stand-in sleeper removes one on chosen calls. A fake clock
# (KOSMOS_WAIT_NOW) moves by QSTEP per sleep, so the wall-clock arm of the bound is exercised as well as the sleep count.
# (q_ready, used below, is defined at the top of this file.)
q_ahead() { local i; : > "$W/ahead"; for i in $(seq 1 "${1:-3}"); do perl -e 'select(undef, undef, undef, 300)' & echo "$!" >> "$W/ahead"
  q_ready "$!"
  printf '%s %s\n%s\n%s\n%s\n' "$((10 + i))" "$!" "$(ps -ww -o command= -p "$!")" "$(_kosmos_pid_started_local "$!")" "$(_kosmos_pid_started "$!")" > "$W/markers/suitewait.$!"; done; }
q_clear() { local p; for p in $(cat "$W/ahead" 2>/dev/null); do rm -f "$W/markers/suitewait.$p"; kill "$p" 2>/dev/null; wait "$p" 2>/dev/null; done; rm -f "$W/ahead" "$W/calls" "$W/clock" "$W/sleeps"; }
qnow() { cat "$W/clock" 2>/dev/null || echo 0; }
# Sleeps: advance the clock by QSTEP; on every QLEAVE-th sleep (0 = never) the first waiter still marked leaves.
qsleep() { local n p; n=$(( $(cat "$W/sleeps" 2>/dev/null || echo 0) + 1 )); echo "$n" > "$W/sleeps"
  echo $(( $(qnow) + ${QSTEP:-30} )) > "$W/clock"
  [ "${QLEAVE:-0}" -gt 0 ] && [ $((n % QLEAVE)) -eq 0 ] || return 0
  for p in $(cat "$W/ahead"); do [ -e "$W/markers/suitewait.$p" ] && { rm -f "$W/markers/suitewait.$p"; return 0; }; done; }
q_clear; q_ahead
out="$(QLEAVE=2 WPASS_AFTER=8 KOSMOS_WAIT_MAX_S=60 KOSMOS_WAIT_QUEUE_CEIL_S=100000 KOSMOS_WAIT_NOW=qnow KOSMOS_WAIT_SLEEP=qsleep kosmos_wait_until_clear "this test run" --suite-queue wsame 2>&1)"; rc=$?
# 10 calls: 8 refusals, the clear one, and the #4498 second ask after leaving the queue; 240 s on a 60 s bound.
{ [ "$rc" -eq 0 ] && [ "$(cat "$W/calls")" = 10 ] && [ ! -e "$W/markers/suitewait.$$" ]; } \
  && pass "#4574 a queue that keeps moving is waited through past the bound (240 s on a 60 s bound), then the run starts" \
  || fail "#4574 a moving queue gave up at the bound (rc=$rc, calls=$(cat "$W/calls"), $out)"
q_clear; q_ahead
out="$(QLEAVE=0 WPASS_AFTER=8 KOSMOS_WAIT_MAX_S=60 KOSMOS_WAIT_QUEUE_CEIL_S=100000 KOSMOS_WAIT_NOW=qnow KOSMOS_WAIT_SLEEP=qsleep kosmos_wait_until_clear "this test run" --suite-queue wsame 2>&1)"; rc=$?
{ [ "$rc" -eq 1 ] && [ "$(cat "$W/calls")" = 3 ] && has "$out" "since this run joined the queue or a waiter ahead last left it" && [ ! -e "$W/markers/suitewait.$$" ]; } \
  && pass "#4574 CONTROL: a queue where nobody ahead leaves still gives up at the bound, and says how the bound is counted" \
  || fail "#4574 a stuck queue was waited on past the bound (rc=$rc, calls=$(cat "$W/calls"), $out)"
q_clear; q_ahead
# The wall-clock arm: 100 s pass per sleep but only 30 s is counted asleep, so only the clock can reach a 60 s bound.
out="$(QSTEP=100 QLEAVE=1 WPASS_AFTER=4 KOSMOS_WAIT_MAX_S=60 KOSMOS_WAIT_QUEUE_CEIL_S=100000 KOSMOS_WAIT_NOW=qnow KOSMOS_WAIT_SLEEP=qsleep kosmos_wait_until_clear "this test run" --suite-queue wsame 2>&1)"; rc=$?
{ [ "$rc" -eq 0 ] && [ "$(cat "$W/calls")" = 6 ]; } \
  && pass "#4574 the wall-clock arm restarts too: three waiters leaving 100 s apart keep a 60 s bound from firing" \
  || fail "#4574 the wall clock gave up on a moving queue (rc=$rc, calls=$(cat "$W/calls"), $out)"
q_clear; q_ahead
out="$(QSTEP=100 QLEAVE=0 WPASS_AFTER=4 KOSMOS_WAIT_MAX_S=60 KOSMOS_WAIT_QUEUE_CEIL_S=100000 KOSMOS_WAIT_NOW=qnow KOSMOS_WAIT_SLEEP=qsleep kosmos_wait_until_clear "this test run" --suite-queue wsame 2>&1)"; rc=$?
{ [ "$rc" -eq 1 ] && [ "$(cat "$W/calls")" = 2 ]; } \
  && pass "#4574 CONTROL: with nobody leaving, the wall clock alone ends the wait at the bound (one 100 s sleep)" \
  || fail "#4574 the wall-clock arm did not fire (rc=$rc, calls=$(cat "$W/calls"), $out)"
q_clear
# A queued run whose own marker vanished (what a failed ps does) writes it again, with its old queue time.
wmark() { local n; n=$(( $(cat "$W/calls" 2>/dev/null || echo 0) + 1 )); echo "$n" > "$W/calls"
  sed -n '1p' "$W/markers/suitewait.$$" 2>/dev/null | cut -d' ' -f1 >> "$W/marks"
  [ "$n" -gt 3 ] && return 0; echo "busy: stand-in run" >&2; return 1; }
# Real one-second sleeps, as the #4498 second-ask arm uses: with no sleep every mark lands in the same second, and a
# re-mark that took a NEW time would look the same as one that kept the old place.
wlose() { sleep 1; [ "$(cat "$W/calls")" = 2 ] && rm -f "$W/markers/suitewait.$$"; return 0; }
rm -f "$W/calls" "$W/marks"
out="$(KOSMOS_WAIT_MAX_S=600 KOSMOS_WAIT_SLEEP=wlose kosmos_wait_until_clear "this test run" --suite-queue wmark 2>&1)"; rc=$?
# Calls 2, 3 and 4 see the marker (3 because the loop re-marked it before asking), with ONE queue time throughout.
{ [ "$rc" -eq 0 ] && [ "$(grep -c . "$W/marks")" -ge 3 ] && [ "$(sort -u "$W/marks" | grep -c .)" = 1 ]; } \
  && pass "#4574 a queued run whose marker vanished writes it again with its old queue time" \
  || fail "#4574 a lost marker was not restored in place (rc=$rc, marks=$(tr '\n' ' ' < "$W/marks"), $out)"
rm -f "$W/calls" "$W/marks"
qbad() { echo "not a time"; }
rm -f "$W/calls"
out="$(WPASS_AFTER=2 KOSMOS_WAIT_NOW=qbad KOSMOS_WAIT_SLEEP=: kosmos_wait_until_clear "this test run" --suite-queue wsame 2>&1)"; rc=$?
{ [ "$rc" -eq 0 ] && ! has "$out" "syntax error"; } && pass "#4574 a clock seam that prints no number falls back to the real clock" \
  || fail "#4574 a non-numeric KOSMOS_WAIT_NOW broke the wait (rc=$rc, $out)"
qfail() { return 3; }
rm -f "$W/calls"
# Called directly: the wait only calls it inside $( ), where bash (outside POSIX mode) does not inherit set -e, so a
# wait-level arm could not see this. The helper's own contract is that it never fails.
out="$( set -e; KOSMOS_WAIT_NOW=qfail _kosmos_wait_now; echo "survived" )"; rc=$?
{ [ "$rc" -eq 0 ] && has "$out" "survived" && printf '%s\n' "$out" | head -1 | grep -Eq '^[0-9]+$'; } && pass "#4574 a clock seam that fails falls back to the real clock, even called under set -e" \
  || fail "#4574 a failing KOSMOS_WAIT_NOW killed a set -e caller (rc=$rc, $out)"
rm -f "$W/calls"
# Churn BEHIND this run never restarts its bound: one waiter ahead that never leaves, and one waiter with a LATER queue
# time whose marker comes and goes every call (arriving, then starting or giving up). Same as the stuck control: call 3.
q_clear; q_ahead
for p in $(sed -n '2,3p' "$W/ahead"); do rm -f "$W/markers/suitewait.$p"; done
qb=$(sed -n '3p' "$W/ahead")
qflip() { if [ -e "$W/markers/suitewait.$qb" ]; then rm -f "$W/markers/suitewait.$qb"
  else printf '%s %s\n%s\n%s\n%s\n' "$(( $(date +%s) + 100000 ))" "$qb" "$(ps -ww -o command= -p "$qb")" "$(_kosmos_pid_started_local "$qb")" "$(_kosmos_pid_started "$qb")" > "$W/markers/suitewait.$qb"; fi; }
out="$(WPASS_AFTER=8 KOSMOS_WAIT_MAX_S=60 KOSMOS_WAIT_SLEEP=qflip kosmos_wait_until_clear "this test run" --suite-queue wsame 2>&1)"; rc=$?
{ [ "$rc" -eq 1 ] && [ "$(cat "$W/calls")" = 3 ]; } \
  && pass "#4574 a waiter behind this run coming and going does not restart its bound" \
  || fail "#4574 churn behind this run restarted its bound (rc=$rc, calls=$(cat "$W/calls"), $out)"
q_clear
# The ceiling: a queue that is still moving (a waiter ahead leaves every 60 s) is still ended at the ceiling, so ending a
# queued wait never rests on the restart heuristic. Control: the same queue with a high ceiling starts (the arm above).
q_clear; q_ahead
out="$(QLEAVE=2 WPASS_AFTER=8 KOSMOS_WAIT_MAX_S=60 KOSMOS_WAIT_QUEUE_CEIL_S=120 KOSMOS_WAIT_NOW=qnow KOSMOS_WAIT_SLEEP=qsleep kosmos_wait_until_clear "this test run" --suite-queue wsame 2>&1)"; rc=$?
{ [ "$rc" -eq 1 ] && [ "$(cat "$W/calls")" = 5 ] && has "$out" "ceiling" && [ ! -e "$W/markers/suitewait.$$" ]; } \
  && pass "#4574 the queue's ceiling ends a wait even while the queue keeps moving" \
  || fail "#4574 a moving queue outlived the ceiling (rc=$rc, calls=$(cat "$W/calls"), $out)"
q_clear
# The default ceiling scales with the queue at entry (four bounds plus one per waiter ahead), so a HEALTHY deep queue
# is never ended by it: six waiters ahead leave every 60 s (360 s in all, past four 60 s bounds) and the run starts.
q_clear; q_ahead 6
out="$(unset KOSMOS_WAIT_QUEUE_CEIL_S; QLEAVE=2 WPASS_AFTER=12 KOSMOS_WAIT_MAX_S=60 KOSMOS_WAIT_NOW=qnow KOSMOS_WAIT_SLEEP=qsleep kosmos_wait_until_clear "this test run" --suite-queue wsame 2>&1)"; rc=$?
{ [ "$rc" -eq 0 ] && [ "$(cat "$W/calls")" = 14 ]; } \
  && pass "#4574 the default ceiling does not end a healthy deep queue (six ahead, 360 s on a 60 s bound)" \
  || fail "#4574 the default ceiling ended a healthy deep queue (rc=$rc, calls=$(cat "$W/calls"), $out)"
q_clear
# ...but a restart signal that never settles (one waiter ahead whose marker comes and goes every call, forever) is
# ended by it: (4 + 1 ahead at entry) x 60 s = 300 s.
q_clear; q_ahead 1
qa=$(sed -n '1p' "$W/ahead")
qflap() { echo $(( $(qnow) + 30 )) > "$W/clock"
  if [ -e "$W/markers/suitewait.$qa" ]; then rm -f "$W/markers/suitewait.$qa"
  else printf '%s %s\n%s\n%s\n%s\n' 11 "$qa" "$(ps -ww -o command= -p "$qa")" "$(_kosmos_pid_started_local "$qa")" "$(_kosmos_pid_started "$qa")" > "$W/markers/suitewait.$qa"; fi; }
out="$(unset KOSMOS_WAIT_QUEUE_CEIL_S; WPASS_AFTER=999 KOSMOS_WAIT_MAX_S=60 KOSMOS_WAIT_NOW=qnow KOSMOS_WAIT_SLEEP=qflap kosmos_wait_until_clear "this test run" --suite-queue wsame 2>&1)"; rc=$?
{ [ "$rc" -eq 1 ] && has "$out" "ceiling (300s, four bounds plus one per waiter ahead"; } \
  && pass "#4574 a restart signal that never settles is ended by the default ceiling, four bounds plus one per waiter ahead" \
  || fail "#4574 the default ceiling did not end a flapping wait at (4+1) bounds (rc=$rc, calls=$(cat "$W/calls"), $(printf '%s' "$out" | tail -1))"
q_clear
# The start time a marker records does not depend on the reader's zone or locale, and a marker written the older way
# (the writer's own zone and locale) still reads as live.
perl -e 'select(undef, undef, undef, 300)' & zp=$!
q_ready "$zp"
# The writer runs in Tokyo and the reader in Chicago. With the pin, both compute the same UTC form; without it (the
# mutation) they print different local times and the live waiter reads as stale. Line 3 holds the Tokyo local form,
# which a Chicago reader cannot match, so only line 4 can pass this.
# The writer also uses a French locale where the box has one (macOS does), so the locale half of the pin is guarded too.
printf '100 %s\n%s\n%s\n%s\n' "$zp" "$(ps -ww -o command= -p "$zp")" "$(TZ=Asia/Tokyo LC_ALL=fr_FR.UTF-8 _kosmos_pid_started_local "$zp")" "$(TZ=Asia/Tokyo LC_ALL=fr_FR.UTF-8 _kosmos_pid_started "$zp")" > "$W/markers/suitewait.$zp"
( export TZ=America/Chicago LC_ALL=C; _kosmos_suite_waiter_live "$zp" ) && pass "#4574 a marker written in one time zone is live to a reader in another" \
  || fail "#4574 a reader in another time zone called a live waiter stale"
printf '100 %s\n%s\n%s\n' "$zp" "$(ps -ww -o command= -p "$zp")" "$(_kosmos_pid_started_local "$zp")" > "$W/markers/suitewait.$zp"
_kosmos_suite_waiter_live "$zp" && pass "#4574 a marker written the older way (local start time) is still live" \
  || fail "#4574 an older-format marker was called stale"
printf '100 %s\n%s\nMon Jan  1 00:00:00 2001\n' "$zp" "$(ps -ww -o command= -p "$zp")" > "$W/markers/suitewait.$zp"
{ ! _kosmos_suite_waiter_live "$zp" && [ ! -e "$W/markers/suitewait.$zp" ]; } && pass "#4574 CONTROL: a start time that matches neither form is still stale" \
  || fail "#4574 a wrong start time was accepted"
# ps that cannot say when the process started (an empty start time) is stale too, even on an older 3-line marker.
printf '100 %s\n%s\n\n' "$zp" "$(ps -ww -o command= -p "$zp")" > "$W/markers/suitewait.$zp"
( _kosmos_pid_started() { :; }; _kosmos_pid_started_local() { :; }; ! _kosmos_suite_waiter_live "$zp" ) \
  && pass "#4574 an empty start time from ps reads as stale, not as a match for an empty line" \
  || fail "#4574 an empty start time was taken for a live waiter"
# A half-answering ps (the UTC reading empty, the local one fine and matching line 3) is stale too: -z "$want" alone
# decides it, so this arm pins that term (review 20).
printf '100 %s\n%s\n%s\n' "$zp" "$(ps -ww -o command= -p "$zp")" "$(_kosmos_pid_started_local "$zp")" > "$W/markers/suitewait.$zp"
( _kosmos_pid_started() { :; }; ! _kosmos_suite_waiter_live "$zp" ) \
  && pass "#4574 an empty UTC reading is stale even when the local one matches" \
  || fail "#4574 a half-answering ps kept a marker live"
rm -f "$W/markers/suitewait.$zp"
kill "$zp" 2>/dev/null; wait "$zp" 2>/dev/null
# What this lib writes, an older copy reads: line 3 is the writer's local form, the one an older reader compares.
kosmos_mark_suite_waiting 500
{ [ "$(sed -n '3p' "$W/markers/suitewait.$$")" = "$(_kosmos_pid_started_local "$$")" ] && [ "$(sed -n '4p' "$W/markers/suitewait.$$")" = "$(_kosmos_pid_started "$$")" ]; } \
  && pass "#4574 a marker keeps the local start time on line 3 (older readers) and the UTC one on line 4" \
  || fail "#4574 the marker's start-time lines are not local then UTC ($(sed -n '3,4p' "$W/markers/suitewait.$$" | tr '\n' '|'))"
kosmos_unmark_suite_waiting
# A marker half-written (its .tmp, before the mv) is not a waiter of its own (review 19).
perl -e 'select(undef, undef, undef, 300)' & zt=$!
q_ready "$zt"
# The shape that matters: the real marker AND its .tmp present at once (a re-mark in flight). Counted, the one waiter
# would read as two, and the drop back to one as a fall.
for mf in "$W/markers/suitewait.$zt" "$W/markers/suitewait.$zt.tmp.$zt"; do
  printf '1 %s\n%s\n%s\n%s\n' "$zt" "$(ps -ww -o command= -p "$zt")" "$(_kosmos_pid_started_local "$zt")" "$(_kosmos_pid_started "$zt")" > "$mf"
done
[ "$(_kosmos_suite_waiters_ahead | grep -c .)" = 1 ] && pass "#4574 a waiter whose re-mark is in flight (marker + .tmp) counts once" \
  || fail "#4574 a waiter with a .tmp beside its marker was counted more than once ($(_kosmos_suite_waiters_ahead | tr '\n' ' '))"
rm -f "$W/markers/suitewait.$zt" "$W/markers/suitewait.$zt.tmp.$zt"; kill "$zt" 2>/dev/null; wait "$zt" 2>/dev/null
# The .tmp filter reads the file NAME: a marker dir whose own path holds ".tmp." still counts its waiters (review 21).
D21="$T/x.tmp.y/markers"; mkdir -p "$D21"
perl -e 'select(undef, undef, undef, 300)' & zd=$!
q_ready "$zd"
printf '1 %s\n%s\n%s\n%s\n' "$zd" "$(ps -ww -o command= -p "$zd")" "$(_kosmos_pid_started_local "$zd")" "$(_kosmos_pid_started "$zd")" > "$D21/suitewait.$zd"
[ "$(KOSMOS_RUN_MARKER_DIR="$D21" _kosmos_suite_waiters_ahead | grep -c .)" = 1 ] && pass "#4574 a marker dir whose path holds .tmp. still counts its waiters" \
  || fail "#4574 the .tmp filter skipped real markers because of the directory's name"
kill "$zd" 2>/dev/null; wait "$zd" 2>/dev/null
# A dead run's marker under THIS run's pid (a recycled pid) is cleared on entry, not taken as this run's place.
rm -f "$W/calls"
printf '1 %s\n%s\nMon Jan  1 00:00:00 2001\n' "$$" "$(ps -ww -o command= -p "$$")" > "$W/markers/suitewait.$$"
out="$(WPASS_AFTER=0 KOSMOS_WAIT_SLEEP=: kosmos_wait_until_clear "this test run" --suite-queue wsame 2>&1)"; rc=$?
{ [ "$rc" -eq 0 ] && [ ! -e "$W/markers/suitewait.$$" ]; } && pass "#4574 a dead run's marker under this run's pid is cleared on entry" \
  || fail "#4574 a recycled-pid marker survived entry (rc=$rc, $out)"
rm -f "$W/calls" "$W/markers/suitewait.$$"
# A pass on which this run's own marker is gone (another reader's failed ps removed it during the check) takes no
# count: the check deletes it on every even call, with one waiter ahead and one behind that never move. Counted, those
# passes would include the waiter behind and every odd pass would read as a fall. After the one first-pass restart
# (the first count is taken before this run is marked), the bound runs out at call 5.
q_clear; q_ahead 2
qbehind=$(sed -n '2p' "$W/ahead")
printf '%s %s\n%s\n%s\n%s\n' "$(( $(date +%s) + 100000 ))" "$qbehind" "$(ps -ww -o command= -p "$qbehind")" "$(_kosmos_pid_started_local "$qbehind")" "$(_kosmos_pid_started "$qbehind")" > "$W/markers/suitewait.$qbehind"
wsnatch() { local n; n=$(( $(cat "$W/calls" 2>/dev/null || echo 0) + 1 )); echo "$n" > "$W/calls"
  [ $((n % 2)) -eq 0 ] && rm -f "$W/markers/suitewait.$$"; echo "busy: stand-in run" >&2; return 1; }
out="$(KOSMOS_WAIT_QUEUE_CEIL_S=100000 KOSMOS_WAIT_MAX_S=60 KOSMOS_WAIT_SLEEP=: kosmos_wait_until_clear "this test run" --suite-queue wsnatch 2>&1)"; rc=$?
{ [ "$rc" -eq 1 ] && [ "$(cat "$W/calls")" = 5 ] && has "$out" "since this run joined the queue or a waiter ahead last left it"; } \
  && pass "#4574 a pass whose own marker was just removed takes no count, so waiters behind never restart the bound" \
  || fail "#4574 a missing own marker let waiters behind restart the bound (rc=$rc, calls=$(cat "$W/calls"), $(printf '%s' "$out" | tail -1))"
q_clear
# A refusal whose words change every call (wcheck) is not the queue moving: a new pid in a message is no signal.
out="$(WPASS_AFTER=10 KOSMOS_WAIT_MAX_S=60 KOSMOS_WAIT_SLEEP=: kosmos_wait_until_clear "this test run" --suite-queue wcheck 2>&1)"; rc=$?
{ [ "$rc" -eq 1 ] && [ "$(cat "$W/calls")" = 3 ]; } \
  && pass "#4574 a refusal that only changes its wording does not restart the bound" \
  || fail "#4574 a changing refusal was read as the queue moving (rc=$rc, calls=$(cat "$W/calls"), $out)"
rm -f "$W/calls"
out="$(WPASS_AFTER=10 KOSMOS_WAIT_MAX_S=60 KOSMOS_WAIT_SLEEP=: kosmos_wait_until_clear "a test run" wcheck 2>&1)"; rc=$?
{ [ "$rc" -eq 1 ] && [ "$(cat "$W/calls")" = 3 ]; } \
  && pass "#4574 outside the queue the bound is unchanged" \
  || fail "#4574 a non-queue wait was stretched (rc=$rc, calls=$(cat "$W/calls"), $out)"
rm -f "$W/calls"
out="$(unset KOSMOS_WAIT_MAX_S KOSMOS_WAIT_EVERY_S; WPASS_AFTER=999 KOSMOS_WAIT_SLEEP=: kosmos_wait_until_clear "this test run" --suite-queue wsame 2>&1)"; rc=$?
{ [ "$rc" -eq 1 ] && [ "$(cat "$W/calls")" = 211 ]; } \
  && pass "#5907 the queue's default bound is 105 minutes (210 waits of 30 s)" \
  || fail "#5907 the queue default bound is not 6300 s (rc=$rc, calls=$(cat "$W/calls"))"
rm -f "$W/calls"
out="$(unset KOSMOS_WAIT_MAX_S KOSMOS_WAIT_EVERY_S; WPASS_AFTER=999 KOSMOS_WAIT_SLEEP=: kosmos_wait_until_clear "a test run" wsame 2>&1)"; rc=$?
{ [ "$rc" -eq 1 ] && [ "$(cat "$W/calls")" = 41 ]; } \
  && pass "#4574 CONTROL: outside the queue the default bound stays 20 minutes (40 waits)" \
  || fail "#4574 the non-queue default bound moved (rc=$rc, calls=$(cat "$W/calls"))"
rm -f "$W/calls"

# The loop itself honours the queue: the box is clear, but an older suite is waiting, so this one waits.
perl -e 'select(undef, undef, undef, 60)' & wp=$!
q_ready "$wp"
printf '100 %s\n%s\n%s\n%s\n' "$wp" "$(ps -ww -o command= -p "$wp")" "$(_kosmos_pid_started_local "$wp")" "$(_kosmos_pid_started "$wp")" > "$W/markers/suitewait.$wp"
rm -f "$W/calls"
out="$(KOSMOS_NO_WAIT=1 KOSMOS_WAIT_SLEEP=: kosmos_wait_until_clear "this test run" --suite-queue wcheck 2>&1)"; rc=$?
{ [ "$rc" -eq 1 ] && has "$out" "is ahead of" && has_pid "$out" "$wp"; } \
  && pass "#4498 a clear box still waits behind an older waiting suite" \
  || fail "#4498 the wait jumped an older waiting suite (rc=$rc, $out)"
kill "$wp" 2>/dev/null; wait "$wp" 2>/dev/null
rm -f "$W/calls"
out="$(KOSMOS_NO_WAIT=1 KOSMOS_WAIT_SLEEP=: kosmos_wait_until_clear "this test run" --suite-queue wcheck 2>&1)"; rc=$?
[ "$rc" -eq 0 ] && pass "#4498 CONTROL: once that waiter is gone the same run starts" || fail "#4498 a dead waiter still held the run (rc=$rc, $out)"

# The override and the inside-a-test rule skip the queue as well as the suite check (review 1). A copy of the real
# run-tests.sh in a scratch tree with one stray test file stops at its coverage check, the first thing after the
# guard, so "COVERAGE MISMATCH" means the guard let it through and nothing ran. The tree is rooted under /tmp by
# name (not $T, which may sit in the kt sandbox and would make every run here a fixture).
RT="$(mktemp -d /tmp/rt4498.XXXXXX)"; RT2=""; RP_LIVE=""; trap 'kill "${SUITE:-}" "${SUITE2:-}" "${PAIRP:-}" "${PAIRC:-}" ${RP_LIVE:-} ${WP_LIVE:-} 2>/dev/null; type q_clear >/dev/null 2>&1 && q_clear; rm -rf "$T" "$FR" "$RT" ${RT2:+"$RT2"}' EXIT
mkdir -p "$RT/tools/lib" "$RT/sub"; cp "$HERE/run-tests.sh" "$RT/tools/"; cp "$HERE"/lib/*.sh "$RT/tools/lib/"
: > "$RT/sub/stray.test.js"
# #5914: the waiter the run-tests.sh arms below queue behind, to its kill after them. It lives 600 s and is checked
# alive before its kill: dead early, the last arm would go green for the wrong reason (nothing to queue behind).
perl -e 'select(undef, undef, undef, 600)' & wp=$!; WP_LIVE="$wp"
q_ready "$wp"
printf '100 %s\n%s\n%s\n%s\n' "$wp" "$(ps -ww -o command= -p "$wp")" "$(_kosmos_pid_started_local "$wp")" "$(_kosmos_pid_started "$wp")" > "$W/markers/suitewait.$wp"
# The caller reads as a fixture (a node --test ancestor), except the stand-in pids $DEAD and $SUITE (see the wiring test below).
printf '#!/bin/sh\n{ [ "$1" = '"$DEAD"' ] || [ "$1" = '"$SUITE"' ]; } || printf "node --test tools.x.test.js\\n"\n' > "$T/ancestor-all"; chmod +x "$T/ancestor-all"
rt_run() { (cd "$RT" && env KOSMOS_NO_WAIT=1 KOSMOS_WAIT_MAX_S=0 KOSMOS_HARNESS_PROBE="$T/probe-quiet" KOSMOS_SUITE_PROBE="$T/probe-quiet" \
  KOSMOS_TEST_PART=all KOSMOS_SHELL_SHARD= KOSMOS_SHELL_PLATFORM= "$@" bash tools/run-tests.sh 2>&1); }
out="$(rt_run KOSMOS_PROCESS_ANCESTOR_PROBE="$T/ancestor-none")"
has "$out" "is ahead of" && pass "#4498 CONTROL: a plain run waits behind an older waiting suite" \
  || fail "#4498 CONTROL: a plain run did not queue ($(printf '%s' "$out" | tail -2))"
out="$(rt_run KOSMOS_PROCESS_ANCESTOR_PROBE="$T/ancestor-none" KOSMOS_TESTS_IGNORE_SUITE=1)"
{ has "$out" "COVERAGE MISMATCH" && ! has "$out" "waiting for the box longer"; } \
  && pass "#4498 KOSMOS_TESTS_IGNORE_SUITE=1 runs past the queue too, as its message says" \
  || fail "#4498 the override still queued ($(printf '%s' "$out" | tail -2))"
# #4609: the overrides are for THIS run's wait and are not handed to the tests it runs. A test that runs its own
# run-tests.sh (the #4498 queue arms above) would otherwise inherit them and skip the queue it is testing. RT stops at
# the coverage gate on purpose, so this uses a second copy with no stray test file: the gate passes (1 == 1) and the
# run reaches its `node --test` line, where a stand-in node first on PATH reports what it inherited. KOSMOS_TEST_PART=node
# keeps it from going on to the shell part. While it runs, this copy is a real, non-fixture run-tests.sh to other agents'
# suite guards (like RT, but for a few seconds longer, through node and the gates after it): a poll landing then waits.
RT2="$(mktemp -d /tmp/rt4609.XXXXXX)"; mkdir -p "$RT2/tools/lib" "$T/fakebin"
cp "$HERE/run-tests.sh" "$RT2/tools/"; cp "$HERE"/lib/*.sh "$RT2/tools/lib/"
: > "$RT2/one.test.js"   # one root test file: the gate's two counts agree (1 == 1) and the list is not empty
# The stand-in node reports EVERY name in the lib's list, so the assertion follows the list (review 20).
{ printf '#!/bin/sh\n'; for v in $KOSMOS_WAIT_CONTROL_VARS; do printf 'echo "SEEN %s=${%s:-unset}"\n' "$v" "$v"; done; printf 'exit 0\n'; } > "$T/fakebin/node"
chmod +x "$T/fakebin/node"
# Every other listed name set to 1, built here: a case pattern's ")" inside a nested $( ) ends the substitution on bash 3.2.
_ovr=""; for v in $KOSMOS_WAIT_CONTROL_VARS; do [ "$v" = KOSMOS_NO_WAIT ] || [ "$v" = KOSMOS_WAIT_MAX_S ] || _ovr="$_ovr $v=1"; done
out="$(cd "$RT2" && env KOSMOS_NO_WAIT=1 KOSMOS_WAIT_MAX_S=0 KOSMOS_HARNESS_PROBE="$T/probe-quiet" KOSMOS_SUITE_PROBE="$T/probe-quiet" \
  KOSMOS_PROCESS_ANCESTOR_PROBE="$T/ancestor-none" KOSMOS_TEST_PART=node KOSMOS_TEST_PART_LOCAL=1 KOSMOS_SHELL_SHARD= KOSMOS_SHELL_PLATFORM= \
  $_ovr PATH="$T/fakebin:$PATH" bash tools/run-tests.sh 2>&1)"
rm -rf "$RT2"
# One list: run-tests.sh unsets the lib's list, not its own copy (review 19).
grep -q '^unset ${KOSMOS_WAIT_CONTROL_VARS:-}$' "$HERE/run-tests.sh" && pass "#4609 run-tests.sh unsets the lib's one list of wait controls" \
  || fail "#4609 run-tests.sh does not unset KOSMOS_WAIT_CONTROL_VARS"
_seen_all=1; for v in $KOSMOS_WAIT_CONTROL_VARS; do has "$out" "SEEN $v=unset" || _seen_all=0; done
{ [ "$_seen_all" = 1 ] && [ -n "$KOSMOS_WAIT_CONTROL_VARS" ]; } \
  && pass "#4609 the queue overrides and wait controls are not inherited by the suite's own processes" \
  || fail "#4609 a node the suite ran inherited an override, or never ran ($(printf '%s' "$out" | tail -6 | tr '\n' '|'))"
# Review rounds 1-2: a full suite queues HEAVY whatever class it inherited. Driven, not grepped: a real copy of
# run-tests.sh started with KOSMOS_QUEUE_CLASS=light queues behind a waiter, and the class line (5) of the marker it
# writes is read. CONTROL: the same copy with the assignment removed writes "light", so the arm can see the danger.
_rt_marker_class() {   # <tree> [class]: start its run-tests.sh (class light by default) queued behind a waiter, print its marker's line 5, stop it
  local tree="$1" qc="${2:-light}" rp i cls="" wq
  perl -e 'select(undef, undef, undef, 60)' & wq=$!
  q_ready "$wq"
  printf '100 %s\n%s\n%s\n%s\n' "$wq" "$(ps -ww -o command= -p "$wq")" "$(_kosmos_pid_started_local "$wq")" "$(_kosmos_pid_started "$wq")" > "$(_kosmos_marker_dir)/suitewait.$wq"
  (cd "$tree" && exec env KOSMOS_QUEUE_CLASS="$qc" KOSMOS_HARNESS_PROBE="$T/probe-quiet" KOSMOS_SUITE_PROBE="$T/probe-quiet" \
    KOSMOS_PROCESS_ANCESTOR_PROBE="$T/ancestor-none" KOSMOS_TEST_PART=all KOSMOS_SHELL_SHARD= KOSMOS_SHELL_PLATFORM= bash tools/run-tests.sh) >/dev/null 2>&1 &
  rp=$!; RP_LIVE="$rp $wq"   # stopped by the EXIT trap too, if this test is interrupted before the cleanup below
  for i in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20; do
    [ -s "$(_kosmos_marker_dir)/suitewait.$rp" ] && { cls="$(sed -n '5p' "$(_kosmos_marker_dir)/suitewait.$rp")" || cls=""; break; }
    sleep 0.5
  done
  # The run first, so its wait loop cannot start a new sleep after its children are stopped (round 3); then any child
  # still there, by its parent pid.
  kill "$rp" "$wq" 2>/dev/null; pkill -P "$rp" 2>/dev/null; wait "$rp" "$wq" 2>/dev/null; RP_LIVE=""
  rm -f "$(_kosmos_marker_dir)/suitewait.$rp" "$(_kosmos_marker_dir)/suitewait.$wq"
  printf '%s' "${cls:-none}"
}
_cls_real="$(_rt_marker_class "$RT")"
RT3="$(mktemp -d /tmp/rt4609c.XXXXXX)"; mkdir -p "$RT3/tools/lib" "$RT3/sub"
grep -v '^KOSMOS_QUEUE_CLASS=heavy$' "$HERE/run-tests.sh" > "$RT3/tools/run-tests.sh"; cp "$HERE"/lib/*.sh "$RT3/tools/lib/"
: > "$RT3/sub/stray.test.js"
_cls_ctl="$(_rt_marker_class "$RT3")"; rm -rf "$RT3"
[ "$_cls_ctl" = light ] && pass "#4609 CONTROL: a run-tests.sh without the heavy line queues as light (the arm can see it)" \
  || fail "#4609 CONTROL: the copy without the heavy line queued as '$_cls_ctl', so the arm below proves nothing"
[ "$_cls_real" = heavy ] && pass "#4609 run-tests.sh queues heavy even with KOSMOS_QUEUE_CLASS=light inherited" \
  || fail "#4609 run-tests.sh queued as '$_cls_real' with KOSMOS_QUEUE_CLASS=light inherited"
# #5272: the one exception is the canary. The light arm above is its control: the same run-tests.sh still forces light
# to heavy, so the canary line lets through canary only.
_cls_can="$(_rt_marker_class "$RT" canary)"
[ "$_cls_can" = canary ] && pass "#5272 run-tests.sh queues as canary when started with KOSMOS_QUEUE_CLASS=canary" \
  || fail "#5272 run-tests.sh queued as '$_cls_can' with KOSMOS_QUEUE_CLASS=canary"
out="$(rt_run KOSMOS_PROCESS_ANCESTOR_PROBE="$T/ancestor-all")"
{ has "$out" "COVERAGE MISMATCH" && ! has "$out" "waiting for the box longer"; } \
  && pass "#4498 a run-tests.sh inside a test does not queue behind a waiting suite" \
  || fail "#4498 a run-tests.sh fixture queued ($(printf '%s' "$out" | tail -2))"
{ case "$(ps -ww -o command= -p "$wp" 2>/dev/null)" in perl*) true ;; *) false ;; esac && [ -e "$W/markers/suitewait.$wp" ]; } \
  && pass "#5914 FIXTURE: the run-tests.sh arms' stand-in waiter and its marker are still there after the last of them" \
  || fail "#5914 FIXTURE: the stand-in waiter $wp or its marker was gone before the run-tests.sh arms finished, so a green above may mean there was nothing to queue behind"
kill "$wp" 2>/dev/null; wait "$wp" 2>/dev/null; WP_LIVE=""; rm -f "$W/markers/suitewait.$wp"

# A cut that claims the box while a suite waits holds it (Kano's review, Liu Kang m3015): the stand-in suite is live
# on the first ask, and that ask also writes a foreign, live, unexpired claim; after it the suite is gone. A run that
# asked the claim only once, before waiting, would now start inside the cut (COVERAGE MISMATCH); this one keeps
# waiting, names the release, and refuses at its short bound. KOSMOS_SUITE_MAX=1 (#6334): the first ask must be a
# reason to wait, which one live suite is only at one suite at a time.
perl -e 'select(undef, undef, undef, 60)' & holder=$!
cat > "$T/sprobe-then-cut" <<SH
#!/bin/sh
n=\$(cat "$W/cutcalls" 2>/dev/null || echo 0); n=\$((n + 1)); echo "\$n" > "$W/cutcalls"
if [ "\$n" -eq 1 ]; then
  printf 'OTHER %s %s mortals release 0.9.99\\n' "$holder" "\$((\$(date +%s) + 600))" > "$W/markers/machine-claim"
  printf '%s bash tools/run-tests.sh\\n' "$SUITE"; exit 0
fi
exit 1
SH
chmod +x "$T/sprobe-then-cut"; rm -f "$W/cutcalls" "$W/markers/machine-claim"
out="$(cd "$RT" && env KOSMOS_SUITE_MAX=1 KOSMOS_WAIT_EVERY_S=1 KOSMOS_WAIT_MAX_S=3 KOSMOS_PROCESS_ANCESTOR_PROBE="$T/ancestor-none" \
  KOSMOS_HARNESS_PROBE="$T/probe-quiet" KOSMOS_SUITE_PROBE="$T/sprobe-then-cut" KOSMOS_TEST_PART=all KOSMOS_SHELL_SHARD= KOSMOS_SHELL_PLATFORM= bash tools/run-tests.sh 2>&1)"; rc=$?
# It began waiting on the suite (the first ask), then the claim held it to the bound. After the claim appears the claim
# is asked first and refuses, so the suite probe is asked only once.
{ [ "$rc" -eq 1 ] && has "$out" "a test suite (tools/run-tests.sh) is already running" && has "$out" "release 0.9.99" \
  && has "$out" "gave up after waiting" && ! has "$out" "COVERAGE MISMATCH"; } \
  && pass "#4498 a cut that claims the box while a suite waits holds the suite, and the wait names the release" \
  || fail "#4498 a waiting suite started inside a cut (rc=$rc, asks=$(cat "$W/cutcalls" 2>/dev/null), $(printf '%s' "$out" | tail -2))"
kill "$holder" 2>/dev/null; wait "$holder" 2>/dev/null; rm -f "$W/markers/machine-claim" "$W/cutcalls"

# The wiring, end to end: a real run-tests.sh beside a stand-in suite refuses at once under
# KOSMOS_NO_WAIT=1 (and KOSMOS_WAIT_MAX_S=0, so even a build that ignores it cannot wait) and names the suite, before it runs a test. (A green end-to-end would run the whole
# suite; the go paths are shown above.) test-install.sh refuses an unknown argument.
out="$(cd "$HERE/.." && KOSMOS_SUITE_MAX=1 KOSMOS_NO_WAIT=1 KOSMOS_WAIT_MAX_S=0 KOSMOS_PROCESS_ANCESTOR_PROBE="$T/ancestor-none" KOSMOS_HARNESS_PROBE="$T/probe-quiet" KOSMOS_SUITE_PROBE="$T/sprobe-live" \
  KOSMOS_TEST_PART=all KOSMOS_SHELL_SHARD= KOSMOS_SHELL_PLATFORM= bash tools/run-tests.sh 2>&1)"; rc=$?
{ [ "$rc" -eq 1 ] && has "$out" "a test suite (tools/run-tests.sh) is already running" && has "$out" "KOSMOS_TESTS_IGNORE_SUITE=1"; } \
  && pass "#4498 run-tests.sh refuses beside another live suite at KOSMOS_SUITE_MAX=1 (KOSMOS_NO_WAIT=1), naming its override" \
  || fail "#4498 run-tests.sh did not refuse beside a live suite (rc=$rc, $(printf '%s' "$out" | tail -3))"
# #6334, the wiring: by default run-tests.sh starts beside ONE live suite and waits for a second. Every arm here is a
# refusal, so none can start a real suite. Beside one suite the refusal must come from the stand-in HARNESS (fixtures
# kept, a probe line), which is asked after the suite check: that the suite check passed is shown by reaching it. They run
# in the $RT scratch tree, so a run that got past both checks would stop at its coverage check, never start a suite.
rt_e2e() { (cd "$RT" && env KOSMOS_NO_WAIT=1 KOSMOS_WAIT_MAX_S=0 KOSMOS_PROCESS_ANCESTOR_PROBE="$T/ancestor-none" KOSMOS_HARNESS_KEEP_FIXTURES=1 \
  KOSMOS_HARNESS_SELF_PID=999999 KOSMOS_HARNESS_PROBE="$T/hprobe-real" KOSMOS_SUITE_PROBE="$T/$1" KOSMOS_TEST_PART=all KOSMOS_SHELL_SHARD= KOSMOS_SHELL_PLATFORM= "${@:2}" bash tools/run-tests.sh 2>&1); }
out="$(rt_e2e sprobe-live)"; rc=$?
{ [ "$rc" -eq 1 ] && has "$out" "an install harness" && ! has "$out" "test suite (tools/run-tests.sh) is already running" && ! has "$out" "test suites (tools/run-tests.sh) are"; } \
  && pass "#6334 run-tests.sh by default passes the suite check beside one live suite (it reached the harness check)" \
  || fail "#6334 run-tests.sh did not start beside one suite by default (rc=$rc, $(printf '%s' "$out" | tail -3))"
out="$(rt_e2e sprobe-two)"; rc=$?
{ [ "$rc" -eq 1 ] && has "$out" "2 test suites (tools/run-tests.sh) are already running" && has "$out" "KOSMOS_TESTS_IGNORE_SUITE=1"; } \
  && pass "#6334 run-tests.sh by default waits beside two live suites, naming its override" \
  || fail "#6334 run-tests.sh did not hold a third suite (rc=$rc, $(printf '%s' "$out" | tail -3))"
for _m in 1 0 x 1000 0003; do
  out="$(rt_e2e sprobe-live KOSMOS_SUITE_MAX="$_m")"; rc=$?
  { [ "$rc" -eq 1 ] && has "$out" "a test suite (tools/run-tests.sh) is already running"; } \
    && pass "#6334 KOSMOS_SUITE_MAX='$_m' reads as one at a time" \
    || fail "#6334 KOSMOS_SUITE_MAX='$_m' let run-tests.sh start beside a suite (rc=$rc, $(printf '%s' "$out" | tail -3))"
done
out="$(rt_e2e sprobe-two KOSMOS_SUITE_MAX=08)"; rc=$?
{ [ "$rc" -eq 1 ] && has "$out" "an install harness" && ! has "$out" "test suites (tools/run-tests.sh) are"; } \
  && pass "#6334 KOSMOS_SUITE_MAX=08 is eight, not an octal error" \
  || fail "#6334 KOSMOS_SUITE_MAX=08 did not allow two others (rc=$rc, $(printf '%s' "$out" | tail -3))"
# #6334: a run already waiting obeys a cap file written while it waits (the file is read on every poll). Ask 1 sees two
# live suites (it waits) and writes suite-max 1; ask 2 on sees one. Read once, the run would start at ask 2 and stop at
# the stand-in harness; read on every poll, it keeps waiting and gives up at its bound naming the one suite.
SMAXW="$T/smaxw"; mkdir -p "$SMAXW"
cat > "$T/sprobe-capwhile" <<SH
#!/bin/sh
n=\$(cat "$SMAXW/asks" 2>/dev/null || echo 0); n=\$((n + 1)); echo "\$n" > "$SMAXW/asks"
if [ "\$n" -eq 1 ]; then printf '1\\n' > "$SMAXW/suite-max"; printf '%s bash tools/run-tests.sh\\n%s bash tools/run-tests.sh\\n' "$SUITE" "$SUITE2"; exit 0; fi
printf '%s bash tools/run-tests.sh\\n' "$SUITE"
SH
chmod +x "$T/sprobe-capwhile"
out="$(rt_e2e sprobe-capwhile KOSMOS_RUN_MARKER_DIR="$SMAXW" KOSMOS_NO_WAIT=0 KOSMOS_WAIT_EVERY_S=1 KOSMOS_WAIT_MAX_S=3 KOSMOS_WAIT_QUEUE_CEIL_S=6)"; rc=$?
{ [ "$rc" -eq 1 ] && [ "$(cat "$SMAXW/asks" 2>/dev/null || echo 0)" -ge 2 ] && has "$out" "a test suite (tools/run-tests.sh) is already running" && ! has "$out" "an install harness"; } \
  && pass "#6334 a run already waiting obeys a suite-max written while it waits" \
  || fail "#6334 a waiting run ignored a suite-max written while it waited (rc=$rc, asks=$(cat "$SMAXW/asks" 2>/dev/null), $(printf '%s' "$out" | tail -2))"
# kosmos#8870: suite-turns.log. CONTROL first: with no suite live and a cap of 1, a run takes its turn at once (no
# wait), writes a took line, and its exit trap writes an ended line for the same pid (it stops at the coverage check in
# this scratch tree). Then, beside one live suite under a cap of 1, a refused run writes no took line.
printf '#!/bin/sh\nexit 1\n' > "$T/sprobe-none"; chmod +x "$T/sprobe-none"
printf '#!/bin/sh\nexit 1\n' > "$T/hprobe-none"; chmod +x "$T/hprobe-none"
TL="$T/turnlog"; mkdir -p "$TL"
out="$(rt_e2e sprobe-none KOSMOS_HARNESS_PROBE="$T/hprobe-none" KOSMOS_RUN_MARKER_DIR="$TL" KOSMOS_SUITE_MAX=1)"; rc=$?
_tk="$(grep -c ' took pid=' "$TL/suite-turns.log" 2>/dev/null || true)"; _en="$(grep -c ' ended pid=' "$TL/suite-turns.log" 2>/dev/null || true)"
_tp="$(sed -n 's/.* took pid=\([0-9]*\) .*/\1/p' "$TL/suite-turns.log" 2>/dev/null | head -1)"; _ep="$(sed -n 's/.* ended pid=\([0-9]*\) .*/\1/p' "$TL/suite-turns.log" 2>/dev/null | head -1)"
{ [ "$rc" -ne 0 ] && [ "$_tk" = 1 ] && [ "$_en" = 1 ] && [ -n "$_tp" ] && [ "$_tp" = "$_ep" ] \
    && grep -q ' took pid=[0-9]* cap=1 head=' "$TL/suite-turns.log" && grep -q " ended pid=$_tp exit $rc\$" "$TL/suite-turns.log"; } \
  && pass "#8870 CONTROL: alone under a cap of 1 a run takes its turn and logs its took and ended lines" \
  || fail "#8870 a lone run did not log one took and one ended line for itself (rc=$rc, log: $(cat "$TL/suite-turns.log" 2>/dev/null | tr '\n' '|'), $(printf '%s' "$out" | tail -2))"
: > "$TL/suite-turns.log"
out="$(rt_e2e sprobe-live KOSMOS_HARNESS_PROBE="$T/hprobe-none" KOSMOS_RUN_MARKER_DIR="$TL" KOSMOS_SUITE_MAX=1)"; rc=$?
{ [ "$rc" -eq 1 ] && has "$out" "a test suite (tools/run-tests.sh) is already running" && ! grep -q ' took ' "$TL/suite-turns.log"; } \
  && pass "#8870 beside one live suite under a cap of 1 a run is held and logs no turn" \
  || fail "#8870 a held run logged a turn or was not held (rc=$rc, log: $(cat "$TL/suite-turns.log" 2>/dev/null | tr '\n' '|'))"
# A release cut's own suite (it holds the machine claim, so it takes no queue turn) is logged as cap=claim, even beside
# a live suite: it is the one full suite that may run beside others, so its overlap must show in the log.
: > "$TL/suite-turns.log"
printf 'CUT8870 %s %s host release x\n' "$$" "$(( $(date +%s) + 600 ))" > "$TL/machine-claim"
out="$(rt_e2e sprobe-live KOSMOS_HARNESS_PROBE="$T/hprobe-none" KOSMOS_RUN_MARKER_DIR="$TL" KOSMOS_SUITE_MAX=1 KOSMOS_MACHINE_CLAIM_COOKIE=CUT8870)"; rc=$?
{ grep -q ' took pid=[0-9]* cap=claim head=' "$TL/suite-turns.log" && grep -q ' ended pid=[0-9]* exit ' "$TL/suite-turns.log"; } \
  && pass "#8870 a cut's own suite, holding the claim, logs its took (cap=claim) and ended lines" \
  || fail "#8870 a claim-holding suite logged no turn (rc=$rc, log: $(cat "$TL/suite-turns.log" 2>/dev/null | tr '\n' '|'), $(printf '%s' "$out" | tail -2))"
rm -f "$TL/machine-claim"
kill "$SUITE2" 2>/dev/null; wait "$SUITE2" 2>/dev/null; SUITE2=""
# #6334: the Mac-wide cap file lowers the limit for every run; junk in it reads as 1; it never raises the limit.
SMAX="$T/smax"; mkdir -p "$SMAX"
printf '1\n' > "$SMAX/suite-max"
out="$(rt_e2e sprobe-live KOSMOS_RUN_MARKER_DIR="$SMAX")"; rc=$?
{ [ "$rc" -eq 1 ] && has "$out" "a test suite (tools/run-tests.sh) is already running"; } \
  && pass "#6334 a suite-max file of 1 puts a default run back to one at a time" \
  || fail "#6334 the suite-max file did not lower the limit (rc=$rc, $(printf '%s' "$out" | tail -3))"
printf 'lots\n' > "$SMAX/suite-max"
out="$(rt_e2e sprobe-live KOSMOS_RUN_MARKER_DIR="$SMAX")"; rc=$?
{ [ "$rc" -eq 1 ] && has "$out" "a test suite (tools/run-tests.sh) is already running"; } \
  && pass "#6334 junk in the suite-max file reads as 1" \
  || fail "#6334 junk in the suite-max file did not read as 1 (rc=$rc, $(printf '%s' "$out" | tail -3))"
: > "$SMAX/suite-max"
out="$(rt_e2e sprobe-live KOSMOS_RUN_MARKER_DIR="$SMAX")"; rc=$?
{ [ "$rc" -eq 1 ] && has "$out" "a test suite (tools/run-tests.sh) is already running"; } \
  && pass "#6334 an empty suite-max file reads as 1" \
  || fail "#6334 an empty suite-max file did not read as 1 (rc=$rc, $(printf '%s' "$out" | tail -3))"
SMAXD="$T/smaxd"; mkdir -p "$SMAXD/suite-max"
out="$(rt_e2e sprobe-live KOSMOS_RUN_MARKER_DIR="$SMAXD")"; rc=$?
{ [ "$rc" -eq 1 ] && has "$out" "a test suite (tools/run-tests.sh) is already running"; } \
  && pass "#6334 a suite-max that is a directory reads as 1" \
  || fail "#6334 a suite-max directory did not read as 1 (rc=$rc, $(printf '%s' "$out" | tail -3))"
printf '5\n' > "$SMAX/suite-max"
out="$(rt_e2e sprobe-live KOSMOS_RUN_MARKER_DIR="$SMAX" KOSMOS_SUITE_MAX=1)"; rc=$?
{ [ "$rc" -eq 1 ] && has "$out" "a test suite (tools/run-tests.sh) is already running"; } \
  && pass "#6334 a suite-max file never raises a run's own limit" \
  || fail "#6334 the suite-max file raised the limit past KOSMOS_SUITE_MAX=1 (rc=$rc, $(printf '%s' "$out" | tail -3))"
out="$(rt_e2e sprobe-live KOSMOS_RUN_MARKER_DIR="$SMAX")"; rc=$?
{ [ "$rc" -eq 1 ] && has "$out" "an install harness" && ! has "$out" "test suite (tools/run-tests.sh) is already running"; } \
  && pass "#6334 CONTROL: a suite-max file above the default leaves the default (beside one live suite it reaches the harness check)" \
  || fail "#6334 a suite-max of 5 changed the default (rc=$rc, $(printf '%s' "$out" | tail -3))"
# A run-tests.sh inside a test (here: every pid has a node --test ancestor) is part of the suite that
# started it, so it skips the suite check. The live stand-in harness (fixtures kept) is what refuses
# it instead; the suite check comes first, so a missing skip would print the suite refusal.
# The stand-in suite's own pid ($SUITE; $DEAD for the harness) is exempt, so only the CALLER reads as a fixture.
printf '#!/bin/sh\n{ [ "$1" = '"$DEAD"' ] || [ "$1" = '"$SUITE"' ]; } || printf "node --test tools.x.test.js\\n"\n' > "$T/ancestor-all"; chmod +x "$T/ancestor-all"
# #6334: KOSMOS_SUITE_MAX=1, or a broken skip would pass the suite check beside one suite and print the same harness line.
out="$(cd "$HERE/.." && KOSMOS_SUITE_MAX=1 KOSMOS_NO_WAIT=1 KOSMOS_WAIT_MAX_S=0 KOSMOS_PROCESS_ANCESTOR_PROBE="$T/ancestor-all" KOSMOS_HARNESS_KEEP_FIXTURES=1 KOSMOS_HARNESS_SELF_PID=999999 \
  KOSMOS_HARNESS_PROBE="$T/hprobe-real" KOSMOS_SUITE_PROBE="$T/sprobe-live" KOSMOS_TEST_PART=all KOSMOS_SHELL_SHARD= KOSMOS_SHELL_PLATFORM= bash tools/run-tests.sh 2>&1)"; rc=$?
{ [ "$rc" -eq 1 ] && has "$out" "an install harness" && ! has "$out" "a test suite (tools/run-tests.sh) is already running"; } \
  && pass "#4498 a run-tests.sh inside a test does not wait on the suite that started it" \
  || fail "#4498 a run-tests.sh fixture checked for other suites (rc=$rc, $(printf '%s' "$out" | tail -3))"
# Bounded as if the parse were broken: a 999999999 MB disk floor and no waiting, so this can never start a harness.
out="$(cd "$HERE/.." && KOSMOS_HARNESS_MIN_FREE_MB=999999999 KOSMOS_NO_WAIT=1 KOSMOS_WAIT_MAX_S=0 bash tools/test-install.sh --nowait 2>&1)"; rc=$?
{ [ "$rc" -eq 2 ] && has "$out" "unknown argument '--nowait'"; } && pass "#4498 test-install.sh refuses a mistyped --no-wait instead of waiting" \
  || fail "#4498 test-install.sh took an unknown argument (rc=$rc, $out)"

# kosmos#9139: a run that goes beside a holder on purpose says so (kosmos_note_beside_run), and a suite's red summary
# names it (kosmos_beside_runs_since the moment the suite took its turn). The holder's red then reads as contention.
MB="$T/markers-beside"; mkdir -p "$MB"; nw=$(date +%s); bt0=$((nw - 100))
printf 'S pre %s ran before and ended during\nE pre %s\n' $((nw - 300)) $((nw - 50)) >> "$MB/beside-runs.log"
printf 'S old %s an old run\nE old %s\n' $((nw - 900)) $((nw - 600)) >> "$MB/beside-runs.log"
printf 'S edge %s ended on the start\nE edge %s\n' $((nw - 200)) "$bt0" >> "$MB/beside-runs.log"
printf 'S stale %s cancelled long ago\n' $((nw - 9000)) >> "$MB/beside-runs.log"
printf 'S bad\nS worse notanumber x\n' >> "$MB/beside-runs.log"
KOSMOS_RUN_MARKER_DIR="$MB" kosmos_note_beside_run start ci-a "relay CI shell tests"
KOSMOS_RUN_MARKER_DIR="$MB" kosmos_note_beside_run start ci-b "relay CI cargo test"; KOSMOS_RUN_MARKER_DIR="$MB" kosmos_note_beside_run end ci-b
KOSMOS_RUN_MARKER_DIR="$MB" kosmos_note_beside_run start "id with space" "spaced"
out="$(KOSMOS_RUN_MARKER_DIR="$MB" kosmos_beside_runs_since "$bt0")"
line() { printf '%s\n' "$out" | grep -F "($1)"; }
line ci-a | grep -qF "to still going" && pass "#9139 a run still going beside this one is named, as still going" || fail "#9139 a still-going beside run was not named ($out)"
{ line ci-b | grep -qF "relay CI cargo test (ci-b), from" && ! line ci-b | grep -qF "still going"; } \
  && pass "#9139 a run that started and ended inside the window is named with its end" || fail "#9139 an ended beside run was not named with its end ($out)"
line pre | grep -qF "ran before and ended during" && pass "#9139 a run that began BEFORE the window and ended inside it is named" || fail "#9139 a run overlapping the window's start was missed ($out)"
line edge | grep -qF "ended on the start" && pass "#9139 a run that ended exactly at the window's start counts (the boundary is inclusive)" || fail "#9139 the boundary run was dropped ($out)"
! line old >/dev/null && pass "#9139 CONTROL: a run that ended before this one started is not named" || fail "#9139 an earlier run was named ($out)"
! line stale >/dev/null && pass "#9139 an open run older than KOSMOS_BESIDE_OPEN_MAX_S (a cancelled job) is not still going" || fail "#9139 a stale open run was named ($out)"
# Review 2: with the stale-open limit out of the way, so only the format check can drop these (their start reads as 0).
out2="$(KOSMOS_RUN_MARKER_DIR="$MB" KOSMOS_BESIDE_OPEN_MAX_S=99999999999 kosmos_beside_runs_since "$bt0")"
{ ! printf '%s\n' "$out2" | grep -qF "(bad)" && ! printf '%s\n' "$out2" | grep -qF "(worse)"; } && pass "#9139 a malformed line is skipped" || fail "#9139 a malformed line was printed ($out2)"
line id_with_space | grep -qF "spaced (id_with_space)" && pass "#9139 an id with spaces is kept as one field" || fail "#9139 an id with spaces was lost ($out)"
printf '%s\n' "$out" | grep -qE 'from [0-9]{2}-[0-9]{2} [0-9]{2}:[0-9]{2}:[0-9]{2}' && pass "#9139 the date is printed with the time" || fail "#9139 no date in the times ($out)"
for _i in $(seq 1 520); do printf 'E x%s 1\n' "$_i" >> "$MB/beside-runs.log"; done   # past 500, so the next note trims
KOSMOS_RUN_MARKER_DIR="$MB" kosmos_note_beside_run end ci-a
# Besidefix review 3: plus an earlier line whose id is among the 400 (here ci-a's start, kept with its end).
{ [ "$(wc -l < "$MB/beside-runs.log" | tr -d ' ')" = 401 ] && tail -1 "$MB/beside-runs.log" | grep -q '^E ci-a ' && grep -q '^S ci-a ' "$MB/beside-runs.log" && ! grep -q '^E x1 ' "$MB/beside-runs.log"; } \
  && pass "#9139 the beside log is trimmed back to its last 400 lines past 500 (and ci-a's kept start), the newest last" || fail "#9139 the beside log trim is wrong ($(wc -l < "$MB/beside-runs.log") lines, last: $(tail -1 "$MB/beside-runs.log"))"
# Review 1: many writers at once lose no line (the append and the trim share a lock). 20 writers x 15 lines, from 490,
# so the 300 lines cross the trim (past 500, back to 400) twice or more. A writer that gives up the lock (100 polls,
# which load reaches) writes a pending file, which the last locked write below folds in (a pending-tmp file left by a
# failed rename is folded only past 60 s, so it would read as "seen but not in the log" in the failure line).
: > "$MB/beside-runs.log"; for _i in $(seq 1 490); do echo "E pad$_i 1" >> "$MB/beside-runs.log"; done
bwp=""; for _w in $(seq 1 20); do ( for _j in $(seq 1 15); do KOSMOS_RUN_MARKER_DIR="$MB" kosmos_note_beside_run end "w${_w}x${_j}"; done ) & bwp="$bwp $!"; done
# kosmos#9362: each writer's exit, so a failure can tell a writer that DIED (a failed fork ends a bash shell: its later
# lines are never written) from a line the lock lost.
dead9139=""; _n=0; for _p in $bwp; do _n=$((_n + 1)); wait "$_p" || dead9139="$dead9139 w$_n(rc $?)"; done   # the writers only: a bare wait would also wait for this file's hour-long stand-ins
# Review 1 (besidefix): a writer that gave up near the end left its line pending, not lost; a last locked write folds it
# before counting, so a give-up under load cannot read as a loss here.
KOSMOS_RUN_MARKER_DIR="$MB" kosmos_note_beside_run end fold-before-count
# kosmos#9362 review 1: distinct writer ids, so a line folded twice cannot hide a line lost.
nl9139="$(wc -l < "$MB/beside-runs.log" | tr -d ' ')"; nw9139="$(awk '$1 == "E" && $2 ~ /^w[0-9]+x[0-9]+$/ { s[$2] = 1 } END { n = 0; for (k in s) n++; print n }' "$MB/beside-runs.log")"
# kosmos#9362 (CI 11-29 04:12 UTC: 298 of 300, not reproduced in 100 runs on ubuntu-latest, 50 of them with every CPU
# busy): the reader (kosmos_beside_runs_since) reads the log AND the pending-tmp, pending and folding files, so a line
# still pending is not lost to it. Count the writer ids present in the files it reads (a copy of its file list, not
# its output: it prints only runs with a start line), and on a failure say what was left, so
# the next failure names what kind of red it is (lost, still pending, or a lock left standing) instead of a number.
nr9139="$(cat "$MB/beside-runs.log" "$MB"/beside-runs.log.pending-tmp.* "$MB"/beside-runs.log.pending.* "$MB"/beside-runs.log.folding.* 2>/dev/null | awk '$1 == "E" && $2 ~ /^w[0-9]+x[0-9]+$/ && $3 ~ /^[0-9]+$/ { s[$2] = 1 } END { n = 0; for (k in s) n++; print n }')"
if [ "$nl9139" -ge 400 ] && [ "$nl9139" -le 500 ] && [ "$nw9139" = 300 ]; then
  pass "#9139 twenty writers at once lose no line across the trim"
else
  m9139=""; for _w in $(seq 1 20); do for _j in $(seq 1 15); do grep -q "^E w${_w}x${_j} " "$MB/beside-runs.log" || m9139="$m9139 w${_w}x${_j}"; done; done
  left9139="$(cd "$MB" && for _f in beside-runs.log?*; do [ -e "$_f" ] || continue; if [ -d "$_f" ]; then printf '%s(dir, pid %s) ' "$_f" "$(cat "$_f/pid" 2>/dev/null)"; else printf '%s(%s) ' "$_f" "$(wc -l < "$_f" 2>/dev/null | tr -d ' ')"; fi; done)"
  fail "#9139 concurrent writers lost lines ($nl9139 lines, $nw9139 of 300 writer lines in the log, $nr9139 of 300 seen by the reader (seen but not in the log = still pending, not lost); not in the log:${m9139:- none}; writers that died:${dead9139:- none}; left beside it: ${left9139:-nothing})"
fi
[ ! -e "$MB/beside-runs.log.lock.break" ] && pass "#9300 no break dir is left after the first twenty-writer run" || fail "#9300 a break dir was left after the first twenty-writer run"; rm -rf "$MB/beside-runs.log.lock.break"
# #9139 follow-up (CI 11-26 19:06 UTC lost 1 of 300 above): a writer that cannot get the lock gives up after a COUNT of
# polls, which load reaches; it then appended unlocked and a trim's rename could drop the line. Now its line goes to a
# pending file, read by readers and folded in by the next writer that holds the lock.
: > "$MB/beside-runs.log"; rm -f "$MB"/beside-runs.log.pending.* 2>/dev/null; mkdir "$MB/beside-runs.log.lock"
KOSMOS_RUN_MARKER_DIR="$MB" KOSMOS_BESIDE_LOCK_TRIES=2 kosmos_note_beside_run start gaveup "the gave-up run"
np9139=$(ls "$MB" | grep -c '^beside-runs\.log\.pending\.')
{ [ "$np9139" = 1 ] && ! grep -q gaveup "$MB/beside-runs.log" && KOSMOS_RUN_MARKER_DIR="$MB" kosmos_beside_runs_since 0 | grep -qF "the gave-up run (gaveup)"; } \
  && pass "#9139 a writer that cannot get the lock writes a pending file, and the reader still names its run" || fail "#9139 a gave-up writer's line: pending files $np9139, reader: $(KOSMOS_RUN_MARKER_DIR="$MB" kosmos_beside_runs_since 0)"
rmdir "$MB/beside-runs.log.lock"; KOSMOS_RUN_MARKER_DIR="$MB" kosmos_note_beside_run end gaveup
{ [ -z "$(ls "$MB" | grep '^beside-runs\.log\.pending')" ] && grep -q '^S gaveup ' "$MB/beside-runs.log" && KOSMOS_RUN_MARKER_DIR="$MB" kosmos_beside_runs_since 0 | grep -F "(gaveup)" | grep -vq "still going"; } \
  && pass "#9139 the next writer with the lock folds the pending line in, and the run reads as ended" || fail "#9139 the fold: $(ls "$MB" | grep pending) / $(KOSMOS_RUN_MARKER_DIR="$MB" kosmos_beside_runs_since 0)"
# The same 20 writers with 2 polls each, so giving up is the common case across the trims: still no line lost once a
# last writer with the lock has folded what was pending.
: > "$MB/beside-runs.log"; for _i in $(seq 1 490); do echo "E pad$_i 1" >> "$MB/beside-runs.log"; done
# The lock is held for the first 1.5 s, so the early writers must give up (counted just before it is let go) while
# later ones fold and trim beside them.
mkdir "$MB/beside-runs.log.lock"
bwp=""; for _w in $(seq 1 20); do ( for _j in $(seq 1 15); do KOSMOS_RUN_MARKER_DIR="$MB" KOSMOS_BESIDE_LOCK_TRIES=2 kosmos_note_beside_run end "g${_w}x${_j}"; done ) & bwp="$bwp $!"; done
sleep 1.5; ng9139=$(ls "$MB" | grep -c '^beside-runs\.log\.pending\.'); rmdir "$MB/beside-runs.log.lock"
for _p in $bwp; do wait "$_p"; done
KOSMOS_RUN_MARKER_DIR="$MB" kosmos_note_beside_run end last-fold
nw9139="$(grep -c '^E g' "$MB/beside-runs.log")"
{ [ "$ng9139" -ge 1 ] && [ "$nw9139" = 300 ] && [ -z "$(ls "$MB" | grep '^beside-runs\.log\.pending')" ]; } && pass "#9139 twenty writers that mostly give up lose no line once folded ($ng9139 had given up while the lock was held)" || fail "#9139 writers that give up lost lines ($nw9139 of 300, $ng9139 were pending)"
# #9300: and no break dir outlives them. A taker that backed off used to leave it empty, which held off every break for
# 60 s and failed the dead-holder, 400 s and pid-0 checks below together; this names that state where it starts.
[ ! -e "$MB/beside-runs.log.lock.break" ] && pass "#9300 no break dir is left after the second twenty-writer run" || fail "#9300 a break dir was left after the second twenty-writer run ($(ls -a "$MB/beside-runs.log.lock.break" 2>/dev/null | tr '\n' ' '))"
# kosmos#9362: a writer without the lock never writes the log, even when its mktemp fails and returns (a full disk, too
# many open files) or its rename into place fails. Both used to append to the log unlocked, which a trim's rename could drop.
: > "$MB/beside-runs.log"; rm -f "$MB"/beside-runs.log.pending* 2>/dev/null; rm -rf "$MB/beside-runs.log.lock"; mkdir "$MB/beside-runs.log.lock"; echo $$ > "$MB/beside-runs.log.lock/pid"
# A mktemp that fails, as a stub first on PATH (a shell function here reads as a bare mktemp call to #4298's check).
mkdir -p "$T/nomktemp-bin" && printf '#!/bin/sh\nexit 1\n' > "$T/nomktemp-bin/mktemp" && chmod +x "$T/nomktemp-bin/mktemp"
( PATH="$T/nomktemp-bin:$PATH"; KOSMOS_RUN_MARKER_DIR="$MB" KOSMOS_BESIDE_LOCK_TRIES=2 kosmos_note_beside_run end nomktemp )
{ [ ! -s "$MB/beside-runs.log" ] && cat "$MB"/beside-runs.log.pending.* 2>/dev/null | grep -q '^E nomktemp '; } \
  && pass "#9362 a writer whose mktemp fails writes its own pending file, never the log" \
  || fail "#9362 a mktemp failure reached the log or lost the line (log: $(wc -l < "$MB/beside-runs.log" | tr -d ' ') lines; files: $(ls "$MB" | tr '\n' ' '))"
rm -f "$MB"/beside-runs.log.pending* 2>/dev/null
( mv() { return 1; }; KOSMOS_RUN_MARKER_DIR="$MB" KOSMOS_BESIDE_LOCK_TRIES=2 kosmos_note_beside_run start nomv "left in pending-tmp" )
{ [ ! -s "$MB/beside-runs.log" ] && cat "$MB"/beside-runs.log.pending-tmp.* 2>/dev/null | grep -q '^S nomv '; } \
  && pass "#9362 a writer whose rename fails leaves its temp file for the fold, never the log" \
  || fail "#9362 a rename failure reached the log or lost the line (log: $(wc -l < "$MB/beside-runs.log" | tr -d ' ') lines; files: $(ls "$MB" | tr '\n' ' '))"
# Review 2: the reader sees that line meanwhile, and a writer that holds the lock folds it once it is past 60 s.
[ ! -s "$MB/beside-runs.log" ] && KOSMOS_RUN_MARKER_DIR="$MB" KOSMOS_BESIDE_OPEN_MAX_S=99999999999 kosmos_beside_runs_since 0 | grep -qF "left in pending-tmp (nomv)" \
  && pass "#9362 the reader sees a line left in a pending-tmp file" || fail "#9362 the reader missed a pending-tmp line"
# Review 6: and with no log at all, only that pending-tmp file (the reader's early return must not skip it).
mv "$MB/beside-runs.log" "$MB/log.aside"
KOSMOS_RUN_MARKER_DIR="$MB" KOSMOS_BESIDE_OPEN_MAX_S=99999999999 kosmos_beside_runs_since 0 | grep -qF "left in pending-tmp (nomv)" \
  && pass "#9362 with no log yet, the reader still sees a pending-tmp line" || fail "#9362 with no log, the reader returned before the pending-tmp line"
mv "$MB/log.aside" "$MB/beside-runs.log"
for _f in "$MB"/beside-runs.log.pending-tmp.*; do [ -e "$_f" ] && touch -t 202001010000 "$_f"; done   # past 60 s
rm -rf "$MB/beside-runs.log.lock"; KOSMOS_RUN_MARKER_DIR="$MB" kosmos_note_beside_run end after-nomv
{ grep -q '^S nomv ' "$MB/beside-runs.log" && ! ls "$MB" | grep -q '^beside-runs\.log\.pending-tmp\.'; } \
  && pass "#9362 the next writer with the lock folds a pending-tmp line left past 60 s" \
  || fail "#9362 a pending-tmp line past 60 s was not folded (log: $(grep -c . "$MB/beside-runs.log"); files: $(ls "$MB" | tr '\n' ' '))"
rm -f "$MB"/beside-runs.log.pending* 2>/dev/null; rm -rf "$MB/beside-runs.log.lock"
rm -rf "$MB/beside-runs.log.lock.break"
# kosmos#9362: Ubuntu 26.04's mkdir (uutils coreutils 0.10.0) answers success to a loser of the race. A stand-in that
# answers success for a dir that is already there (the same answer, every time) must not give out a held lock.
rm -rf "$MB/uu.lock" "$MB/uubin"; mkdir "$MB/uubin" "$MB/uu.lock"; : > "$MB/uu.lock/own"; echo $$ > "$MB/uu.lock/pid"
printf '#!/bin/sh\nfor a in "$@"; do :; done\n[ -d "$a" ] && exit 0\nexec /bin/mkdir "$@"\n' > "$MB/uubin/mkdir"; chmod +x "$MB/uubin/mkdir"
uu9362="$( ( PATH="$MB/uubin:$PATH"; mkdir "$MB/uu.lock" && printf 'stand-in '; if KOSMOS_BESIDE_LOCK_TRIES=2 _kosmos_beside_lock "$MB/uu.lock"; then printf two-holders; else printf refused; fi ) 2>/dev/null )"
{ [ "$uu9362" = "stand-in refused" ] && [ "$(cat "$MB/uu.lock/pid")" = $$ ] && [ -e "$MB/uu.lock/own" ]; } \
  && pass "#9362 a mkdir that says success for a lock already there does not give it out, and the holder's pid stands" || fail "#9362 two holders under a mkdir that says success for a dir already there ($uu9362, pid $(cat "$MB/uu.lock/pid" 2>/dev/null))"
rm -rf "$MB/uu.lock" "$MB/uu.won"; mkdir "$MB/uu.lock" "$MB/uu.won"; uwp=""
for _w in 1 2 3 4 5 6 7 8; do ( PATH="$MB/uubin:$PATH"; _kosmos_beside_take "$MB/uu.lock" && : > "$MB/uu.won/$_w" ) 2>/dev/null & uwp="$uwp $!"; done
for _p in $uwp; do wait "$_p" || true; done
[ "$(ls "$MB/uu.won" | wc -l | tr -d ' ')" = 1 ] && pass "#9362 of eight that mkdir told they made the lock, one holds it" || fail "#9362 $(ls "$MB/uu.won" | wc -l | tr -d ' ') of eight hold one lock"
rm -rf "$MB/uu.lock"; uf9362="$( ( PATH="$MB/uubin:$PATH"; _kosmos_beside_lock "$MB/uu.lock" && printf took; [ -e "$MB/uu.lock/own" ] && printf +own; _kosmos_beside_unlock "$MB/uu.lock"; [ -e "$MB/uu.lock" ] || printf +gone ) 2>/dev/null )"
[ "$uf9362" = took+own+gone ] && pass "#9362 CONTROL: under the same mkdir a free lock is taken, claimed and released whole" || fail "#9362 a free lock was not taken and released ($uf9362)"
rm -rf "$MB/uu.lock"; mkdir "$MB/uu.lock"; : > "$MB/uu.lock/own"; echo "$DEAD" > "$MB/uu.lock/pid"
ub9362="$( ( KOSMOS_BESIDE_LOCK_TRIES=3 _kosmos_beside_lock "$MB/uu.lock" && printf took ) 2>/dev/null )"
[ "$ub9362" = took ] && pass "#9362 a claimed lock whose holder is gone is broken, claim and all" || fail "#9362 a claimed lock of a dead holder was not broken ($ub9362; left: $(ls "$MB/uu.lock" | tr '\n' ' '))"
rm -rf "$MB/uu.lock" "$MB/uubin" "$MB/uu.won"
# Review 6 (besidefix): a lock just taken names a LIVE holder, the one the release checks, and does not read as stale.
# Taking the pid inside $( ) named the substitution's own subshell, gone at once, so the next writer broke a held lock
# (measured: 299 of 300). Run in a ( ) subshell, as the writers are, where $$ is not the holder either.
rm -rf "$MB/own.lock"; own9139="$( ( _kosmos_beside_lock "$MB/own.lock" || exit 1; h="$(cat "$MB/own.lock/pid")"
  kill -0 "$h" 2>/dev/null && [ "$h" = "$_KOSMOS_BESIDE_OWN" ] && [ "$h" != "$$" ] && ! _kosmos_beside_stale "$MB/own.lock" && echo live ) 2>/dev/null )"
rm -rf "$MB/own.lock"
[ "$own9139" = live ] && pass "#9139 a lock just taken names its live holder and is not stale" || fail "#9139 a fresh lock names a gone or other pid (got '$own9139')"
# Review 6 (besidefix): the reviewer's interleaving, driven by hooks on cat and kill in a subshell. A breaker judges
# holder X; X releases and Z takes the lock (no pid yet) just as the breaker reads it empty; Z writes its pid, releases,
# and Y takes it (no pid yet). Comparing the two EMPTY reads broke Y's live lock: two holders. It must not get the lock.
rm -rf "$MB/aba.lock"; aba9139="$( (
  d="$MB/aba.lock"; perl -e 'select(undef, undef, undef, 300)' < /dev/null > /dev/null 2>&1 & X=$!; perl -e 'select(undef, undef, undef, 300)' < /dev/null > /dev/null 2>&1 & Z=$!; mkdir "$d"; echo "$X" > "$d/pid"; nk=0; : > "$MB/aba.nc"
  # The lib reads the pid inside $( ), a subshell, so the read count is kept in a file: a variable would stay at 1.
  cat() { echo x >> "$MB/aba.nc"; [ "$(wc -l < "$MB/aba.nc" | tr -d ' ')" = 3 ] && echo "$Z" > "$d/pid"; command cat "$@"; }
  kill() {
    if [ "$1" = -0 ]; then nk=$((nk + 1))
      [ "$nk" = 1 ] && { rm -f "$d/pid"; rmdir "$d"; command kill "$X"; wait "$X" 2>/dev/null; mkdir "$d"; }
      [ "$nk" = 2 ] && { rm -f "$d/pid"; rmdir "$d"; command kill "$Z"; wait "$Z" 2>/dev/null; mkdir "$d"; }
    fi
    command kill "$@"
  }
  if KOSMOS_BESIDE_LOCK_TRIES=5 _kosmos_beside_lock "$d"; then echo two-holders; else echo refused; fi
  unset -f cat kill; command kill "$X" "$Z" 2>/dev/null; true ) 2>/dev/null )"
rm -rf "$MB/aba.lock" "$MB/aba.nc"
[ "$aba9139" = refused ] && pass "#9139 a breaker does not break a lock that changed hands between two empty reads" || fail "#9139 two holders through two empty pid reads (got '$aba9139')"
# Review 7: a lock with no pid under 300 s old is not broken (a holder slowed between its mkdir and its pid write).
rm -rf "$MB/np.lock"; mkdir "$MB/np.lock"; TZ=UTC touch -t "$(TZ=UTC date -r $(( $(date +%s) - 60 )) +%Y%m%d%H%M.%S 2>/dev/null || TZ=UTC date -d "@$(( $(date +%s) - 60 ))" +%Y%m%d%H%M.%S)" "$MB/np.lock"
np9139="$( ( if KOSMOS_BESIDE_LOCK_TRIES=2 _kosmos_beside_lock "$MB/np.lock"; then echo broken; else echo kept; fi ) 2>/dev/null )"
rm -rf "$MB/np.lock"
[ "$np9139" = kept ] && pass "#9139 a lock with no pid under 300 s old is not broken" || fail "#9139 a 60 s old lock with no pid was broken (got '$np9139')"
# Review 7: an OLD pid-less lock replaced by a fresh one between the breaker's two reads is not broken (the age is judged
# again after the second read). The hook swaps the dir on the third read of the pid.
rm -rf "$MB/sw.lock"; mkdir "$MB/sw.lock"; TZ=UTC touch -t "$(TZ=UTC date -r $(( $(date +%s) - 400 )) +%Y%m%d%H%M.%S 2>/dev/null || TZ=UTC date -d "@$(( $(date +%s) - 400 ))" +%Y%m%d%H%M.%S)" "$MB/sw.lock"
sw9139="$( ( d="$MB/sw.lock"; : > "$MB/sw.nc"
  cat() { echo x >> "$MB/sw.nc"; [ "$(wc -l < "$MB/sw.nc" | tr -d ' ')" = 3 ] && { rmdir "$d"; mkdir "$d"; }; command cat "$@"; }
  if KOSMOS_BESIDE_LOCK_TRIES=3 _kosmos_beside_lock "$d"; then echo two-holders; else echo refused; fi
  unset -f cat; true ) 2>/dev/null )"
rm -rf "$MB/sw.lock" "$MB/sw.nc"
[ "$sw9139" = refused ] && pass "#9139 an old pid-less lock swapped for a fresh one between the two reads is not broken" || fail "#9139 a fresh pid-less lock was broken (got '$sw9139')"
# Review 7: a waiter that judged an OLD break lock does not remove a FRESH one taken meanwhile (reviewer's interleaving:
# the hook swaps in a fresh break lock, with its taker's token, just after the old one's age is read).
rm -rf "$MB/bk.lock" "$MB/bk.lock.break"; mkdir "$MB/bk.lock"; echo 999999 > "$MB/bk.lock/pid"; mkdir "$MB/bk.lock.break"; : > "$MB/bk.lock.break/old.1"
TZ=UTC touch -t "$(TZ=UTC date -r $(( $(date +%s) - 400 )) +%Y%m%d%H%M.%S 2>/dev/null || TZ=UTC date -d "@$(( $(date +%s) - 400 ))" +%Y%m%d%H%M.%S)" "$MB/bk.lock.break"
# The hook uses an if, not a case: a case pattern ends in a bare paren, which bash 3.2 can read as the end of the
# substitution. No apostrophe in a comment inside the substitution either: bash reads it as a quote.
bk9139="$( ( d="$MB/bk.lock"; : > "$MB/bk.n"; eval "orig9139$(declare -f _kosmos_beside_mtime)"
  _kosmos_beside_mtime() { if [ "${1%.break}" != "$1" ]; then echo x >> "$MB/bk.n"
      if [ "$(wc -l < "$MB/bk.n" | tr -d ' ')" = 1 ]; then orig9139_kosmos_beside_mtime "$1"
        rm -f "$d.break/old.1"; rmdir "$d.break"; mkdir "$d.break"; : > "$d.break/W.2"; return; fi; fi
    orig9139_kosmos_beside_mtime "$1"; }
  KOSMOS_BESIDE_LOCK_TRIES=2 _kosmos_beside_lock "$d" >/dev/null 2>&1
  [ -e "$d.break/W.2" ] && echo survived || echo removed; true ) 2>/dev/null )"
rm -rf "$MB/bk.lock" "$MB/bk.lock.break" "$MB/bk.n"
[ "$bk9139" = survived ] && pass "#9139 a fresh break lock survives a waiter that judged the old one" || fail "#9139 a fresh break lock was removed (got '$bk9139')"
# Review 8: a non-empty pid that changes between the first read and the second is not broken. The first pid is dead,
# so the outer check calls the lock stale; under the break lock live A is read; A releases and live C takes the lock.
rm -rf "$MB/eq.lock"; eq9139="$( ( d="$MB/eq.lock"; perl -e 'select(undef, undef, undef, 300)' < /dev/null > /dev/null 2>&1 & A=$!; perl -e 'select(undef, undef, undef, 300)' < /dev/null > /dev/null 2>&1 & C=$!; mkdir "$d"; echo 99998 > "$d/pid"
  : > "$MB/eq.nc"; nk=0
  cat() { echo x >> "$MB/eq.nc"; [ "$(wc -l < "$MB/eq.nc" | tr -d ' ')" = 2 ] && echo "$A" > "$d/pid"; command cat "$@"; }
  kill() { if [ "$1" = -0 ]; then nk=$((nk + 1)); [ "$nk" = 2 ] && { rm -f "$d/pid"; rmdir "$d"; command kill "$A"; wait "$A" 2>/dev/null; mkdir "$d"; echo "$C" > "$d/pid"; }; fi; command kill "$@"; }
  if KOSMOS_BESIDE_LOCK_TRIES=2 _kosmos_beside_lock "$d"; then echo two-holders; else echo refused; fi
  unset -f cat kill; command kill "$A" "$C" 2>/dev/null; true ) 2>/dev/null )"
rm -rf "$MB/eq.lock" "$MB/eq.nc"
[ "$eq9139" = refused ] && pass "#9139 a pid that changes between the two reads is not broken" || fail "#9139 a lock was broken on a pid it no longer held (got '$eq9139')"
# Review 8: an OLD break lock left by a killed breaker is taken over, and the dead lock under it is then broken (without
# this, one leftover break lock stops every break for good and nothing is folded again).
rm -rf "$MB/to.lock" "$MB/to.lock.break"; mkdir "$MB/to.lock"; echo 99998 > "$MB/to.lock/pid"; mkdir "$MB/to.lock.break"; : > "$MB/to.lock.break/old.1"
TZ=UTC touch -t "$(TZ=UTC date -r $(( $(date +%s) - 400 )) +%Y%m%d%H%M.%S 2>/dev/null || TZ=UTC date -d "@$(( $(date +%s) - 400 ))" +%Y%m%d%H%M.%S)" "$MB/to.lock.break"
to9139="$( ( if KOSMOS_BESIDE_LOCK_TRIES=5 _kosmos_beside_lock "$MB/to.lock"; then echo got; else echo stuck; fi ) 2>/dev/null )"
rm -rf "$MB/to.lock" "$MB/to.lock.break"
[ "$to9139" = got ] && pass "#9139 an old break lock is taken over and the dead lock under it broken" || fail "#9139 an old break lock blocked the break (got '$to9139')"
# Review 8: a taker that finds a second token in its fresh break dir (the dir was removed and made again by another
# taker) does not break, and removes only its own token. The hook drops that other token in just after mkdir.
rm -rf "$MB/tw.lock" "$MB/tw.lock.break"; mkdir "$MB/tw.lock"; echo 99998 > "$MB/tw.lock/pid"
tw9139="$( ( d="$MB/tw.lock"
  mkdir() { command mkdir "$@" || return 1; [ "$1" = "$d.break" ] && : > "$d.break/other.1"; return 0; }
  if KOSMOS_BESIDE_LOCK_TRIES=2 _kosmos_beside_lock "$d"; then printf took; else printf refused; fi
  unset -f mkdir; [ "$(ls "$d.break" 2>/dev/null)" = other.1 ] && printf '+left'; true ) 2>/dev/null )"
rm -rf "$MB/tw.lock" "$MB/tw.lock.break"
[ "$tw9139" = refused+left ] && pass "#9139 two tokens in one break dir: the taker backs off and leaves the other" || fail "#9139 two takers in one break dir (got '$tw9139')"
# Review 6: the release removes the lock only while it carries this writer's pid (a ceiling break may have handed it on).
rm -rf "$MB/rel.lock"; rel9139="$( ( _KOSMOS_BESIDE_OWN=424242; mkdir "$MB/rel.lock"; echo 999999 > "$MB/rel.lock/pid"
  _kosmos_beside_unlock "$MB/rel.lock"; [ -d "$MB/rel.lock" ] && printf kept; echo 424242 > "$MB/rel.lock/pid"
  _kosmos_beside_unlock "$MB/rel.lock"; [ -e "$MB/rel.lock" ] || printf '+gone' ) 2>/dev/null )"
rm -rf "$MB/rel.lock"
[ "$rel9139" = kept+gone ] && pass "#9139 the release removes only a lock that carries its own pid" || fail "#9139 the release (got '$rel9139')"
# Review 1 (besidefix): the reader's first stage cannot fail (cat of an unmatched pending glob exits 1, which under the
# caller's errexit and pipefail ended the caller). Pinned in the SOURCE, not run: this file may not turn pipefail on
# (the #8195 ratchet would then count every pipeline in it as new).
awk '/^kosmos_beside_runs_since\(\)/{p=1} p{print} p&&/^}/{exit}' "$HERE/lib/cut-guard.sh" | grep -qF '{ { cat "$f".pending-tmp.* 2>/dev/null || true; }; { cat "$f".pending.* 2>/dev/null || true; }; { cat "$f".folding.* 2>/dev/null || true; }; { cat "$f" 2>/dev/null || true; }; } | awk' \
  && pass "#9139 the reader's cat stage cannot fail its pipeline (source pin)" || fail "#9139 the reader's cat stage is no longer guarded with || true"
# Review 1 (besidefix): an older end folded after a newer start of the same id does not end the newer run. The marker
# dir is made here: an earlier arm removes it, and these two write their lines by hand (not through the writer).
mkdir -p "$MB"; now9139=$(date +%s); printf 'S r9 %s reused\n' $((now9139 - 100)) > "$MB/beside-runs.log"; printf 'E r9 %s\n' $((now9139 - 1000)) > "$MB/beside-runs.log.pending.test1"
KOSMOS_RUN_MARKER_DIR="$MB" kosmos_beside_runs_since $((now9139 - 200)) | grep -qF "reused (r9), from" && pass "#9139 an older end folded late does not end a newer run of the same id" || fail "#9139 a reused id was ended by an older end ($(KOSMOS_RUN_MARKER_DIR="$MB" kosmos_beside_runs_since $((now9139 - 200))))"
# Review 2 (besidefix): an OLDER start folded after a newer start of the same id does not replace it (two give-ups of
# run one, then run two's locked start, then the fold), in either order of the folded pair.
printf 'S r8 %s run-two\nS r8 %s run-one\nE r8 %s\n' $((now9139 - 100)) $((now9139 - 1000)) $((now9139 - 900)) > "$MB/beside-runs.log"
o1=$(KOSMOS_RUN_MARKER_DIR="$MB" kosmos_beside_runs_since $((now9139 - 200)))
printf 'S r8 %s run-two\nE r8 %s\nS r8 %s run-one\n' $((now9139 - 100)) $((now9139 - 900)) $((now9139 - 1000)) > "$MB/beside-runs.log"
o2=$(KOSMOS_RUN_MARKER_DIR="$MB" kosmos_beside_runs_since $((now9139 - 200)))
{ printf '%s' "$o1" | grep -qF "run-two (r8), from" && printf '%s' "$o1" | grep -q "still going" && printf '%s' "$o2" | grep -qF "run-two (r8), from" && printf '%s' "$o2" | grep -q "still going"; } \
  && pass "#9139 an older start folded late does not replace a newer run of the same id (both orders)" || fail "#9139 an older start replaced a newer run ($o1 / $o2)"
# Review 2 (besidefix): a pending-tmp file left by a writer killed before its rename is folded once it is 60 s old.
: > "$MB/beside-runs.log"; printf 'S k8 %s killed-writer\n' "$now9139" > "$MB/beside-runs.log.pending-tmp.TESTKILL"
TZ=UTC touch -t "$(TZ=UTC date -r $(( now9139 - 120 )) +%Y%m%d%H%M.%S 2>/dev/null || TZ=UTC date -d "@$(( now9139 - 120 ))" +%Y%m%d%H%M.%S)" "$MB/beside-runs.log.pending-tmp.TESTKILL"
KOSMOS_RUN_MARKER_DIR="$MB" kosmos_note_beside_run end fold-tmp
{ [ ! -e "$MB/beside-runs.log.pending-tmp.TESTKILL" ] && grep -q '^S k8 ' "$MB/beside-runs.log"; } && pass "#9139 an orphaned pending-tmp file is folded in once it is 60 s old" || fail "#9139 an orphaned pending-tmp file was not folded"
# Review 3 (besidefix): the reader does not depend on line order: a reused id's run two (S300..E400) with run one's
# lines folded around it (S100, E400, E200, S300) reads as ENDED at 400, not still going.
printf 'S rx %s two\nE rx %s\nE rx %s\nS rx %s two\n' $((now9139 - 400)) $((now9139 - 100)) $((now9139 - 300)) $((now9139 - 200)) > "$MB/beside-runs.log"
o3=$(KOSMOS_RUN_MARKER_DIR="$MB" kosmos_beside_runs_since $((now9139 - 1000)))
{ printf '%s' "$o3" | grep -qF "two (rx), from" && ! printf '%s' "$o3" | grep -q "still going"; } && pass "#9139 a reused id's last run reads as ended whatever order its lines were folded in" || fail "#9139 a reused id read wrong: $o3"
# Review 3 (besidefix): the trim keeps a start and its end together when a fold put the end above the start at the cut.
: > "$MB/beside-runs.log"; for _i in $(seq 1 100); do echo "E tpad$_i 1" >> "$MB/beside-runs.log"; done
printf 'E split %s\nS split %s the split run\n' $((now9139 - 10)) $((now9139 - 20)) >> "$MB/beside-runs.log"
for _i in $(seq 1 398); do echo "E tpad2x$_i 1" >> "$MB/beside-runs.log"; done
KOSMOS_RUN_MARKER_DIR="$MB" kosmos_note_beside_run end trim-now
o4=$(KOSMOS_RUN_MARKER_DIR="$MB" kosmos_beside_runs_since $((now9139 - 100)))
{ grep -q '^E split ' "$MB/beside-runs.log" && printf '%s' "$o4" | grep -qF "the split run (split)" && ! printf '%s' "$o4" | grep -F "(split)" | grep -q "still going"; } \
  && pass "#9139 the trim does not split a start from its end at the cut" || fail "#9139 the trim split a pair: $(printf '%s' "$o4" | grep split)"
# Review 3 (besidefix): an epoch more than a day ahead is malformed and skipped (it printed "to " with no time).
printf 'S h1 %s huge\nE h1 99999999999999999999\nS h2 99999999999999999999 huger\n' $((now9139 - 10)) > "$MB/beside-runs.log"
o5=$(KOSMOS_RUN_MARKER_DIR="$MB" kosmos_beside_runs_since 0)
{ printf '%s' "$o5" | grep -qF "huge (h1), from" && printf '%s' "$o5" | grep -F "(h1)" | grep -q "still going" && ! printf '%s' "$o5" | grep -qF "(h2)"; } && pass "#9139 an epoch more than a day ahead is skipped" || fail "#9139 a huge epoch was read: $o5"
# Review 3 (besidefix): a gave-up writer whose temp file a fold took first (its mv fails) does not end an errexit caller.
mkdir -p "$MB/mvbin"; printf '%s\n' '#!/bin/sh' 'case "$*" in *pending-tmp*) for a in "$@"; do case "$a" in *pending-tmp*) rm -f "$a" ;; esac; done; exit 1 ;; esac' 'exec /bin/mv "$@"' > "$MB/mvbin/mv"; chmod +x "$MB/mvbin/mv"
mkdir "$MB/beside-runs.log.lock"
o6=$( set -e; PATH="$MB/mvbin:$PATH" KOSMOS_RUN_MARKER_DIR="$MB" KOSMOS_BESIDE_LOCK_TRIES=2 kosmos_note_beside_run start mvrace "a race"; echo CALLER-SURVIVED )
rmdir "$MB/beside-runs.log.lock"; rm -rf "$MB/mvbin"
[ "$o6" = CALLER-SURVIVED ] && pass "#9139 a gave-up writer whose temp file was taken by a fold does not end an errexit caller" || fail "#9139 a racing fold ended the errexit caller ($o6)"
# Review 4 (besidefix): a repeated id keeps only its newest start and largest end from before the cut, so the log
# still shrinks (every line of it was kept, and 700 lines of one id never went).
: > "$MB/beside-runs.log"; for _i in $(seq 1 450); do echo "S same $_i rep" >> "$MB/beside-runs.log"; echo "E u$_i 1" >> "$MB/beside-runs.log"; done
KOSMOS_RUN_MARKER_DIR="$MB" kosmos_note_beside_run start same "rep"
nr9139="$(wc -l < "$MB/beside-runs.log" | tr -d ' ')"
[ "$nr9139" -le 402 ] && pass "#9139 a repeated id does not keep the log from shrinking ($nr9139 lines after the trim)" || fail "#9139 a repeated id kept the log at $nr9139 lines"
# Review 5 (besidefix): the trim keeps an id's NEWEST start and LARGEST end from before the cut (not just some line),
# and never a future-dated line in their place.
: > "$MB/beside-runs.log"
printf 'S keep %s old\nS keep %s new\nE keep %s\nE keep %s\nE keep 99999999999999999999\n' $((now9139 - 900)) $((now9139 - 500)) $((now9139 - 800)) $((now9139 - 100)) >> "$MB/beside-runs.log"
for _i in $(seq 1 399); do echo "E kpad$_i 1" >> "$MB/beside-runs.log"; done
echo "E keep $((now9139 - 300))" >> "$MB/beside-runs.log"
for _i in $(seq 1 100); do echo "E kpadb$_i 1" >> "$MB/beside-runs.log"; done
KOSMOS_RUN_MARKER_DIR="$MB" kosmos_note_beside_run end keep-trim
{ grep -q "^S keep $((now9139 - 500)) new" "$MB/beside-runs.log" && grep -q "^E keep $((now9139 - 100))$" "$MB/beside-runs.log" && ! grep -q "^S keep $((now9139 - 900))" "$MB/beside-runs.log" && ! grep -q '^E keep 99999' "$MB/beside-runs.log"; } \
  && pass "#9139 the trim keeps an id's newest start and largest end, never a future-dated line" || fail "#9139 the trim kept the wrong partners: $(grep '^[SE] keep ' "$MB/beside-runs.log" | tr '\n' '|')"
# #9139 follow-up (CI 11-26 16:4x, Ubuntu: the log cut to 188 lines): a trim whose result is short (two trims at once
# wrote one shared temp file) is NOT installed. Played by an awk stand-in that answers the trim with 10 lines only.
: > "$MB/beside-runs.log"; for _i in $(seq 1 520); do echo "E short$_i 1" >> "$MB/beside-runs.log"; done
mkdir -p "$MB/awkbin"; RA=$(command -v awk); printf '%s\n' '#!/bin/sh' 'case "$*" in *keep=400*) i=0; while [ $i -lt 10 ]; do echo "E bogus$i 1"; i=$((i+1)); done; exit 0 ;; esac' "exec '$RA' \"\$@\"" > "$MB/awkbin/awk"; chmod +x "$MB/awkbin/awk"
PATH="$MB/awkbin:$PATH" KOSMOS_RUN_MARKER_DIR="$MB" kosmos_note_beside_run end short-trim
ns9139="$(wc -l < "$MB/beside-runs.log" | tr -d ' ')"; rm -rf "$MB/awkbin"
{ [ "$ns9139" -ge 520 ] && ! grep -q '^E bogus' "$MB/beside-runs.log" && [ -z "$(ls "$MB" | grep '\.trim\.')" ]; } \
  && pass "#9139 a trim whose result is short is not installed, and leaves no temp file ($ns9139 lines kept)" || fail "#9139 a short trim was installed or left behind ($ns9139 lines)"
# #9139 follow-up: the lock names its holder. A lock whose HOLDER IS ALIVE is never broken, however old (a slowed holder
# was broken at 10 s, and two holders at once cut the log short); a lock whose holder is gone is broken at once.
: > "$MB/beside-runs.log"; rm -f "$MB"/beside-runs.log.pending.* 2>/dev/null
rm -rf "$MB/beside-runs.log.lock.break"   # #9300: these checks test only the rule they name
mkdir -p "$MB/beside-runs.log.lock"; perl -e 'select(undef, undef, undef, 300)' < /dev/null > /dev/null 2>&1 & LH9139=$!; echo "$LH9139" > "$MB/beside-runs.log.lock/pid"
TZ=UTC touch -t "$(TZ=UTC date -r $(( $(date +%s) - 120 )) +%Y%m%d%H%M.%S 2>/dev/null || TZ=UTC date -d "@$(( $(date +%s) - 120 ))" +%Y%m%d%H%M.%S)" "$MB/beside-runs.log.lock"
KOSMOS_RUN_MARKER_DIR="$MB" KOSMOS_BESIDE_LOCK_TRIES=3 kosmos_note_beside_run start live-held "live holder"
{ [ "$(cat "$MB/beside-runs.log.lock/pid" 2>/dev/null)" = "$LH9139" ] && ! grep -q live-held "$MB/beside-runs.log" && [ -n "$(ls "$MB" | grep '^beside-runs\.log\.pending\.')" ]; } \
  && pass "#9139 a lock whose holder is alive is not broken, however old (the writer leaves a pending file)" || fail "#9139 a live holder's lock was broken"
kill "$LH9139" 2>/dev/null; wait "$LH9139" 2>/dev/null
touch "$MB/beside-runs.log.lock"   # review: FRESH, so only the dead-holder rule can break it (not the 10 s age rule)
KOSMOS_RUN_MARKER_DIR="$MB" kosmos_note_beside_run end live-held
{ [ ! -e "$MB/beside-runs.log.lock" ] && grep -q '^E live-held ' "$MB/beside-runs.log" && grep -q '^S live-held ' "$MB/beside-runs.log"; } \
  && pass "#9139 once that holder is gone its lock is broken at once, and the pending line is folded in" || fail "#9139 a dead holder's lock was not broken ($(ls "$MB" | grep lock))"
rm -f "$MB"/beside-runs.log.pending.* 2>/dev/null
# Review: a pid that names an unrelated LIVE process (reuse) holds the lock for 300 s at most, and a pid of 0 never.
mkdir -p "$MB/beside-runs.log.lock"; echo "$$" > "$MB/beside-runs.log.lock/pid"
TZ=UTC touch -t "$(TZ=UTC date -r $(( $(date +%s) - 400 )) +%Y%m%d%H%M.%S 2>/dev/null || TZ=UTC date -d "@$(( $(date +%s) - 400 ))" +%Y%m%d%H%M.%S)" "$MB/beside-runs.log.lock"
KOSMOS_RUN_MARKER_DIR="$MB" kosmos_note_beside_run end reused-pid
{ [ ! -e "$MB/beside-runs.log.lock" ] && grep -q '^E reused-pid ' "$MB/beside-runs.log"; } && pass "#9139 a lock past 300 s is broken even with a live pid (a reused pid cannot hold it for ever)" || fail "#9139 a 400 s old lock with a live pid was not broken"
mkdir -p "$MB/beside-runs.log.lock"; echo 0 > "$MB/beside-runs.log.lock/pid"
KOSMOS_RUN_MARKER_DIR="$MB" kosmos_note_beside_run end pid-zero
{ [ ! -e "$MB/beside-runs.log.lock" ] && grep -q '^E pid-zero ' "$MB/beside-runs.log"; } && pass "#9139 a lock naming pid 0 is broken at once" || fail "#9139 a lock naming pid 0 was kept"
# #9300 (CI 11-28 09:59 UTC, the three checks above failed together, beside-runs.log.lock.break left behind): two
# takers that saw each other's token both backed off, each removing only its own token, so the EMPTY break dir stayed
# and no writer could break a stale lock until it was 60 s old. Forced here: the first ownership check says "not only
# me" (as when another taker's token landed), then the real check runs. The writer must break the lock on its next
# poll and leave no break dir.
eval "$(declare -f _kosmos_beside_break_mine | sed '1s/_kosmos_beside_break_mine/_bm9300_real/')"
_bm9300_n=0
_kosmos_beside_break_mine() { _bm9300_n=$((_bm9300_n + 1)); [ "$_bm9300_n" = 1 ] && return 1; _bm9300_real "$@"; }
rm -rf "$MB/beside-runs.log.lock.break"; mkdir -p "$MB/beside-runs.log.lock"; echo 0 > "$MB/beside-runs.log.lock/pid"
KOSMOS_RUN_MARKER_DIR="$MB" KOSMOS_BESIDE_LOCK_TRIES=5 kosmos_note_beside_run end backoff-9300
{ [ "$_bm9300_n" -ge 2 ] && [ ! -e "$MB/beside-runs.log.lock" ] && [ ! -e "$MB/beside-runs.log.lock.break" ] && grep -q '^E backoff-9300 ' "$MB/beside-runs.log"; } \
  && pass "#9300 a taker that backs off removes the empty break dir, so the next poll breaks the stale lock" \
  || fail "#9300 a backed-off taker left the break dir (checks $_bm9300_n; left: $(ls "$MB" | grep lock | tr '\n' ' '))"
eval "$(declare -f _bm9300_real | sed '1s/_bm9300_real/_kosmos_beside_break_mine/')"; unset -f _bm9300_real; unset _bm9300_n
rm -rf "$MB/beside-runs.log.lock" "$MB/beside-runs.log.lock.break"; rm -f "$MB"/beside-runs.log.pending.* 2>/dev/null
# A .folding. file (a fold claimed it and was killed before reading it) is read by the reader and folded once 60 s old.
: > "$MB/beside-runs.log"; printf 'S fz %s claimed-run\n' "$now9139" > "$MB/beside-runs.log.folding.TESTCLAIM"
KOSMOS_RUN_MARKER_DIR="$MB" kosmos_beside_runs_since 0 | grep -qF "claimed-run (fz)" && pass "#9139 the reader names a line in a .folding. file" || fail "#9139 a .folding. line was not read"
TZ=UTC touch -t "$(TZ=UTC date -r $(( now9139 - 120 )) +%Y%m%d%H%M.%S 2>/dev/null || TZ=UTC date -d "@$(( now9139 - 120 ))" +%Y%m%d%H%M.%S)" "$MB/beside-runs.log.folding.TESTCLAIM"
KOSMOS_RUN_MARKER_DIR="$MB" kosmos_note_beside_run end fold-claim
{ [ ! -e "$MB/beside-runs.log.folding.TESTCLAIM" ] && grep -q '^S fz ' "$MB/beside-runs.log"; } && pass "#9139 an orphaned .folding. file is folded in once it is 60 s old" || fail "#9139 an orphaned .folding. file was not folded"
# Review 1 (besidefix): a pending line is read while the log does not exist yet.
rm -f "$MB/beside-runs.log" "$MB"/beside-runs.log.pending.*; printf 'S p9 %s only-pending\n' "$now9139" > "$MB/beside-runs.log.pending.test2"
KOSMOS_RUN_MARKER_DIR="$MB" kosmos_beside_runs_since 0 | grep -qF "only-pending (p9)" && pass "#9139 a pending line is named while the log does not exist yet" || fail "#9139 a pending line with no log was not named"
rm -f "$MB"/beside-runs.log.pending.*
# Review 2: a lock left by a writer killed while holding it (no pid) is broken once it is older than 300 s (review 7).
mkdir "$MB/beside-runs.log.lock"; TZ=UTC touch -t "$(TZ=UTC date -r $(( $(date +%s) - 400 )) +%Y%m%d%H%M.%S 2>/dev/null || TZ=UTC date -d "@$(( $(date +%s) - 400 ))" +%Y%m%d%H%M.%S)" "$MB/beside-runs.log.lock"   # UTC both sides (#7725)
st9139=$(date +%s); KOSMOS_RUN_MARKER_DIR="$MB" kosmos_note_beside_run end after-stale; el9139=$(( $(date +%s) - st9139 ))
{ [ ! -e "$MB/beside-runs.log.lock" ] && tail -1 "$MB/beside-runs.log" | grep -q '^E after-stale ' && [ "$el9139" -lt 5 ]; } \
  && pass "#9139 a stale lock (a writer killed holding it) is broken at once and the line is written" || fail "#9139 a stale lock was not broken (elapsed ${el9139}s, lock $( [ -e "$MB/beside-runs.log.lock" ] && echo present || echo gone))"
# Review 4: the writer keeps going under set -e (GitHub Actions runs bash steps with errexit on), even with a marker dir
# it cannot write. CONTROL: the same with a writable dir. errexit alone: the writer's only pipelines (printf into tr, and
# a line count inside an if test) cannot fail, and turning pipefail on here would put this whole file under the #8195
# pipefail ratchet, which reads such a line as this file's own setting.
mkdir -p "$T/ro9139"; chmod 500 "$T/ro9139"
if [ -w "$T/ro9139" ]; then
  pass "#9139 (skipped: a dir of mode 500 is still writable here, as for root, so the unwritable path cannot be reached)"
else
  o9=$(bash -c 'set -e; . "$1"; KOSMOS_RUN_MARKER_DIR="$2/m" kosmos_note_beside_run start x y; echo AFTER' _ "$HERE/lib/cut-guard.sh" "$T/ro9139" 2>&1); r9=$?
  { [ "$r9" = 0 ] && has "$o9" AFTER; } && pass "#9139 under set -e the writer returns 0 with an unwritable marker dir, and the caller goes on" || fail "#9139 the writer ended a set -e caller (rc=$r9, $o9)"
fi
chmod 700 "$T/ro9139"
o9=$(bash -c 'set -e; . "$1"; KOSMOS_RUN_MARKER_DIR="$2" kosmos_note_beside_run stop x; echo AFTER' _ "$HERE/lib/cut-guard.sh" "$T/ro9139" 2>&1); r9=$?
{ [ "$r9" = 0 ] && has "$o9" AFTER && has "$o9" "unknown verb"; } && pass "#9139 under set -e a misspelled verb warns, returns 0, and the caller goes on" || fail "#9139 a misspelled verb ended a set -e caller (rc=$r9, $o9)"
o9=$(bash -c 'set -e; . "$1"; KOSMOS_RUN_MARKER_DIR="$2" kosmos_note_beside_run start x y; echo AFTER' _ "$HERE/lib/cut-guard.sh" "$MB" 2>&1); r9=$?
{ [ "$r9" = 0 ] && has "$o9" AFTER && tail -1 "$MB/beside-runs.log" | grep -q '^S x '; } && pass "#9139 CONTROL: under set -e with a writable dir the line is written and the caller goes on" || fail "#9139 CONTROL: set -e writer failed (rc=$r9, $o9)"
_wired "$HERE/run-tests.sh" '^_rt_t0="$(date +%s)"' && _wired "$HERE/run-tests.sh" 'kosmos_beside_runs_since "$_rt_t0"' \
  && pass "#9139 run-tests.sh records its turn's start and names the beside runs in its red summary" \
  || fail "#9139 run-tests.sh no longer records its start or no longer names the beside runs"
awk '/kosmos_wait_until_clear "this test run" --suite-queue _rt_box_clear/ { w = NR } /^_rt_t0="\$\(date \+%s\)"/ { t = NR } END { exit !(w && t > w) }' "$HERE/run-tests.sh" \
  && pass "#9139 the window starts after the queue wait (the last _rt_t0 comes after it)" || fail "#9139 the beside window starts before the queue wait"
rm -rf "$MB"
# #5914: a tripwire for the shape that went red, not a proof that no marker can be written early. It reads this file
# and fails when a process started with `& name=$!` has its command read (ps with `command= -p` and that name, quoted) on that line or one
# of the next eight with no q_ready "$name" before the read. Its limits, decided once (#5914 review 2): it sees the
# first such start on a line and only a read written that way; a later start ends its watch on the one before; the
# text q_ready "$name" counts wherever it stands, a comment included; and a read inside a helper (cw "$g1") or further
# than eight lines on is not seen.
unready() { awk '
  function chk(s,   r, p) { if (!v) return; r = index(s, "q_ready \"$" v "\""); p = index(s, "command= -p \"$" v "\"")
    if (p && (!r || r > p)) { print at ": " v; v = "" } else if (r) v = "" }
  match($0, /& *[A-Za-z_][A-Za-z0-9_]*=\$!/) { v = substr($0, RSTART, RLENGTH); sub(/^& */, "", v); sub(/=.*/, "", v); at = NR; chk(substr($0, RSTART + RLENGTH)); next }
  v && NR <= at + 8 { chk($0) }
' "$1"; }
bad="$(unready "$0")"
[ -z "$bad" ] && pass "#5914 no marker here reads a stand-in command within eight lines of its start without waiting for it" \
  || fail "#5914 a marker is written from a process that may not have exec'd yet (line: name): $bad"
# CONTROL, two mutations: the waits on their own line removed (every q_ready "$wp" line), and a wait on the same line
# as the read removed (p1). The check must name each site.
sed '/^q_ready "\$wp"$/d' "$0" > "$T/unready-mut.sh"
nwp="$(grep -c '^q_ready "\$wp"$' "$0")"
{ [ "$nwp" -ge 3 ] && [ "$(unready "$T/unready-mut.sh" | grep -c ': wp$')" = "$nwp" ]; } && pass "#5914 CONTROL: with the waits removed the check names every such site" \
  || fail "#5914 CONTROL: the check did not see the waits removed ($nwp waits; $(unready "$T/unready-mut.sh" | tr '\n' ' '))"
sed 's/ q_ready "\$p1";//' "$0" > "$T/unready-mut.sh"
[ "$(unready "$T/unready-mut.sh" | grep -c ': p1$')" = 1 ] && pass "#5914 CONTROL: a wait removed from the line of the read is named too" \
  || fail "#5914 CONTROL: the check did not see a same-line wait removed ($(unready "$T/unready-mut.sh" | tr '\n' ' '))"
echo "cut guard: $fails failures"; [ "$fails" -eq 0 ]
