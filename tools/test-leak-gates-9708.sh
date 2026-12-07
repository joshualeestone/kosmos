#!/usr/bin/env bash
# kosmos#9708: run-tests.sh's two post-node leak guards (#3011 LaunchAgent, #4273 test leaks) fold a red into the exit
# only when node was green, so it records each red beside the cut's failures report (<report>.gates) for the cut's
# rerun guard. This runs that block of run-tests.sh itself, cut out between its first line and the next section, with
# both guards stubbed, and reads what it writes. Hermetic: no suite runs, nothing outside a temp dir is touched.
set -uo pipefail
REPO="$(cd "$(dirname "$0")/.." && pwd)"
RT="$REPO/tools/run-tests.sh"
fails=0
pass() { echo "  PASS  $1"; }
bad()  { echo "  FAIL  $1"; fails=$((fails + 1)); }
T="$(mktemp -d "${TMPDIR:-/tmp}/test-leak-gates-9708.XXXXXXXXXX")"
trap 'rm -rf "$T"' EXIT

# The block: from the record's first line to the line before the browser-check gate's section.
awk '/^_rt_red_gates=""$/ {on=1} /^# --- #1720/ {on=0} on' "$RT" > "$T/block.sh"
n="$(grep -c . "$T/block.sh")"
{ [ "$n" -gt 20 ] && grep -q 'launchagent_leak_check' "$T/block.sh" && grep -q 'leak_guard_after_suite' "$T/block.sh" \
  && grep -q '\.gates' "$T/block.sh" && ! grep -q 'browser-check-gate\|exit "\$NODE_STATUS"' "$T/block.sh"; } && pass "CONTROL: the block holds both guards and the record ($n lines)" \
  || { bad "could not cut the leak-guard block out of run-tests.sh ($n lines)"; echo "test-leak-gates-9708: $fails FAILED"; exit 1; }

# run <node status> <3011 red: 0|1> <4273 red: 0|1> <report exists: 0|1> [part: all|node|shell, default all]: prints
# NODE_STATUS=<n>, then the record or NONE.
run() {
  ( cd "$T" || exit 9
    NODE_STATUS="$1"; LA_RED="$2"; TL_RED="$3"; KOSMOS_TEST_PART="${5:-all}"   # run-tests.sh always sets the part
    _RT_FAILURES_REPORT="$T/log.failures.json"; rm -f "$_RT_FAILURES_REPORT" "$_RT_FAILURES_REPORT.gates"
    [ "$4" = 1 ] && echo '{}' > "$_RT_FAILURES_REPORT"
    _la_guard_dir="$T"; _la_guard_before="$T/la-before"; : > "$_la_guard_before"
    KOSMOS_RUN_TMPDIR="$T/run"; mkdir -p "$KOSMOS_RUN_TMPDIR"; TMPDIR="$KOSMOS_RUN_TMPDIR"
    _tl_labels_before=""
    # A sixth argument takes one guard's arming away, as a run that could not make its snapshot or its temp root.
    case "${6:-}" in la) _la_guard_before="" ;; tl) TMPDIR="$T/elsewhere" ;; esac
    launchagent_leak_check() { [ "$LA_RED" = 1 ] && { echo "$T/com.kosmos.agent.x.plist"; return 1; }; return 0; }
    launchagent_leak_origin() { echo "$T"; }
    launchagent_live_notes_report() { :; }
    leak_guard_after_suite() { [ "$TL_RED" = 1 ] && { echo "a process"; return 1; }; return 0; }
    . "$T/block.sh" 2>/dev/null
    echo "NODE_STATUS=$NODE_STATUS"
    if [ -f "$_RT_FAILURES_REPORT.gates" ]; then cat "$_RT_FAILURES_REPORT.gates"; else echo NONE; fi )
}

out="$(run 0 0 0 1)"
[ "$out" = "NODE_STATUS=0
checked" ] && pass "both guards green: the record says checked and nothing else" || bad "both green: [$out]"

# Node's status is 3, not the 1 a guard folds in, so this arm sees an overwrite.
out="$(run 3 1 0 1)"
case "$out" in "NODE_STATUS=3
checked
red #3011 "*) pass "node red AND #3011 red: the exit stays node's, and the record names #3011" ;; *) bad "node red + #3011: [$out]" ;; esac

out="$(run 1 0 1 1)"
case "$out" in "NODE_STATUS=1
checked
red #4273 "*) pass "node red AND #4273 red: the record names #4273" ;; *) bad "node red + #4273: [$out]" ;; esac

out="$(run 0 1 1 1)"
{ [ "$(grep -c '^red ' <<< "$out")" = 2 ] && [ "$(grep -c '^NODE_STATUS=1$' <<< "$out")" = 1 ]; } \
  && pass "both guards red, node green: the exit is red and the record names both" || bad "both red: [$out]"

out="$(run 1 1 0 0)"
[ "$out" = "NODE_STATUS=1
NONE" ] && pass "no failures report (node did not finish): no record is written, so the guard reads it as unchecked" \
  || bad "no report: [$out]"

# kosmos#10331: a shell-only run has no node report to pair the record with, and writes it all the same: the cut reads
# it before it gives a red shell part a second run. A run of the node part alone with no report still writes none.
out="$(run 0 0 0 0 shell)"
[ "$out" = "NODE_STATUS=0
checked" ] && pass "#10331 shell-only run, no report, guards clean: the record is written (checked)" || bad "#10331 shell-only clean: [$out]"
out="$(run 0 0 1 0 shell)"
case "$out" in "NODE_STATUS=1
checked
red #4273 "*) pass "#10331 shell-only run with a #4273 leak: the exit is red and the record names it" ;; *) bad "#10331 shell-only leak: [$out]" ;; esac
# Review round 2: in a shell-only run the record means "no leak, a second run is safe", so a run that could not arm
# one of the guards writes none (the cut then reads it as unchecked). With a node report the #9708 meaning stays.
out="$(run 0 0 0 0 shell la)"
[ "$out" = "NODE_STATUS=0
NONE" ] && pass "#10331 shell-only run that could not arm #3011: no record, so no second run" || bad "#10331 shell-only, #3011 unarmed: [$out]"
out="$(run 0 0 0 0 shell tl)"
[ "$out" = "NODE_STATUS=0
NONE" ] && pass "#10331 shell-only run that could not arm #4273: no record, so no second run" || bad "#10331 shell-only, #4273 unarmed: [$out]"
out="$(run 0 0 0 1 all tl)"
[ "$out" = "NODE_STATUS=0
checked" ] && pass "CONTROL: with a node report the record is still written when a guard was not armed (#9708 unchanged)" || bad "#9708 with a guard unarmed: [$out]"
out="$(run 1 0 0 0 node)"
[ "$out" = "NODE_STATUS=1
NONE" ] && pass "#10331 control: a node-only run with no report still writes no record" || bad "#10331 node-only no report: [$out]"

# The record a red writes is the one the cut's guard reads as red (the two sides agree on the format).
. "$REPO/tools/lib/cut-rerun-guard.sh"
run 1 1 1 1 > /dev/null
got="$(kosmos_red_gates_read "$T/log")"
case "$got" in "red #3011 "*"; #4273 "*) pass "the cut's guard reads that record as red, naming both" ;; *) bad "guard read the record as [$got]" ;; esac

echo ""
if [ "$fails" -eq 0 ]; then echo "test-leak-gates-9708: ALL PASS"; exit 0; else echo "test-leak-gates-9708: $fails FAILED"; exit 1; fi
