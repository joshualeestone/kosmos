#!/usr/bin/env bash
# kosmos#1962: the machine-reservation claim in tools/lib/cut-guard.sh.
#
# The load-bearing arm is THE CONTROL that returns the dangerous answer: with a
# live foreign claim held, kosmos_refuse_if_machine_claimed must actually REFUSE
# (today nothing refuses). The rest prove the safe directions: our own run is
# never refused, a dead/expired/malformed claim never refuses (fail-open), and
# the override works.
set -uo pipefail
REPO="$(cd "$(dirname "$0")/.." && pwd)"

# Isolate every marker/claim under a throwaway dir so the test never reads or
# writes the real ~/.cache/kosmos-run-markers.
TMP="$(mktemp -d "${TMPDIR:-/tmp}/kosmos-claim-test.XXXXXX")"
export KOSMOS_RUN_MARKER_DIR="$TMP/markers"
trap 'rm -rf "$TMP" 2>/dev/null' EXIT

. "$REPO/tools/lib/cut-guard.sh"
unset KOSMOS_CLAIM_BOARD_LABEL   # kosmos#9978: an inherited value must not reach a real kosmos from the arms below

CLAIM_FILE="$KOSMOS_RUN_MARKER_DIR/machine-claim"
PASS=0; FAIL=0
ok()   { PASS=$((PASS+1)); printf 'PASS  %s\n' "$1"; }
bad()  { FAIL=$((FAIL+1)); printf 'FAIL  %s\n' "$1"; }

# Reset state between arms: drop any claim file and clear the self-cookie so each
# arm starts as a fresh, un-claiming caller.
reset() { rm -f "$CLAIM_FILE" 2>/dev/null; unset KOSMOS_MACHINE_CLAIM_COOKIE KOSMOS_IGNORE_MACHINE_CLAIM; mkdir -p "$KOSMOS_RUN_MARKER_DIR"; }

# Write a claim file directly (bypassing kosmos_claim_machine) so an arm can
# forge a foreign / dead / expired / malformed claim.
write_claim() { printf '%s %s %s %s %s\n' "$1" "$2" "$3" "$4" "$5" > "$CLAIM_FILE"; }
now() { date +%s; }

# ---- THE CONTROL: a live FOREIGN claim must REFUSE, naming holder + until -----
reset
# A real, alive, foreign holder: use THIS test's pid (alive) with a cookie that
# is NOT our self-cookie (we have none set), unexpired.
write_claim "foreign-cookie-abc" "$$" "$(( $(now) + 600 ))" "somehost" "release 9.9.9"
msg="$(kosmos_refuse_if_machine_claimed 'this test run' 2>&1)"; rc=$?
if [ "$rc" -ne 0 ]; then ok "a live foreign claim REFUSES (the #1962 control: today nothing refuses)"; else bad "a live foreign claim did NOT refuse -- the whole point of the card"; fi
case "$msg" in *"pid $$"*) ok "the refusal names the holder pid" ;; *) bad "refusal did not name the holder pid: $msg" ;; esac
case "$msg" in *until*) ok "the refusal names an 'until' time" ;; *) bad "refusal did not name an until time: $msg" ;; esac
case "$msg" in *"9.9.9"*) ok "the refusal names the release label" ;; *) bad "refusal did not name the label: $msg" ;; esac

# ---- Positive control: OUR OWN claim never refuses (self-exclusion) -----------
reset
kosmos_claim_machine 30   # sets + exports KOSMOS_MACHINE_CLAIM_COOKIE, writes the file
if kosmos_refuse_if_machine_claimed 'the holder itself' >/dev/null 2>&1; then ok "our own claim does NOT refuse us (a release's own gates run)"; else bad "our own claim refused the holder -- release.sh would refuse its own suite"; fi
# And the file is a single well-formed line.
lines="$(wc -l < "$CLAIM_FILE" | tr -d ' ')"
if [ "$lines" = "1" ] && [ "$(awk 'NF>=4{print "ok"}' "$CLAIM_FILE")" = "ok" ]; then ok "kosmos_claim_machine writes one well-formed line"; else bad "claim file is not one well-formed line ($lines lines)"; fi

# ---- Expiry: a past-expiry claim proceeds; a RELEASE's whose holder still runs is kept as overrunning (kosmos#11851) --
# A stand-in holder whose command line names release.sh, as a real cut's does (its claim carries release.sh's own pid).
printf 'sleep 60\n' > "$TMP/release.sh"
bash "$TMP/release.sh" </dev/null >/dev/null 2>&1 & relpid=$!
reset
write_claim "foreign-cookie-exp" "$relpid" "$(( $(now) - 5 ))" "somehost" "release old"
if kosmos_refuse_if_machine_claimed 'this test run' >/dev/null 2>&1; then ok "an EXPIRED claim does not refuse (fail-safe)"; else bad "an expired claim still refused -- a hung cut would park the fleet"; fi
[ -f "$CLAIM_FILE" ] && ok "a release's expired claim whose release.sh is alive is kept (#11851)" || bad "a release's expired claim with a live release.sh was swept, so who-has-the-box says free while it runs (#11851)"
st="$(kosmos_machine_claim_status 2>&1)"
case "$st" in *"pid $relpid"*"overran, still running"*) ok "status says the release overran, still running, naming its pid (#11851)" ;; *) bad "status for an overrunning release: $st" ;; esac
case "$st" in *"no release holds"*) bad "status read an overrunning release as free (#11851): $st" ;; *) ok "status does not read an overrunning release as free (#11851)" ;; esac
case "$st" in *"reserved for a release"*) bad "the overrun line says reserved for a release, which queued-heavy's _qh_cut_holds matches: $st" ;; *) ok "the overrun line does not change queued-heavy's cut check (#11851)" ;; esac
whb="$(bash "$REPO/tools/who-has-the-box.sh" 2>&1)"
[ "$whb" = "$st" ] && ok "who-has-the-box.sh prints the same overrun line (#11851)" || bad "who-has-the-box.sh did not print the overrun line: $whb"
# Controls, each the same expired release claim with one thing changed, each must read free and be swept (#11851):
# a dead holder; a live holder that is not running release.sh or queued-heavy.sh (a reused pid, or a shell that
# claimed by hand); an ordinary queued turn's label (queued-heavy stops renewing on purpose so a hung turn lapses);
# and a claim past KOSMOS_CLAIM_OVERRUN_MAX_S.
expired_reads_free() {   # <what> <pid> <label> [VAR=value]: the claim reads free and is swept
  reset
  write_claim "foreign-cookie-ctl" "$2" "$(( $(now) - 120 ))" "somehost" "$3"
  if [ -n "${4:-}" ]; then st="$(export "$4"; kosmos_machine_claim_status 2>&1)"; else st="$(kosmos_machine_claim_status 2>&1)"; fi
  case "$st" in *"no release holds"*) ok "$1 reads free (#11851)" ;; *) bad "$1 did not read free: $st" ;; esac
  [ ! -f "$CLAIM_FILE" ] && ok "$1 is swept (#11851)" || bad "$1 was kept"
}
sh -c 'exit 0' & deadexp=$!; wait "$deadexp" 2>/dev/null
expired_reads_free "an expired release claim with a DEAD holder" "$deadexp" "release old"
expired_reads_free "an expired release claim whose live holder is not release.sh" "$$" "release old"
expired_reads_free "an expired queued turn's claim, even with a live release.sh holder" "$relpid" "queued run (not a cut): x"
expired_reads_free "an expired release claim past KOSMOS_CLAIM_OVERRUN_MAX_S" "$relpid" "release old" "KOSMOS_CLAIM_OVERRUN_MAX_S=60"
kill "$relpid" 2>/dev/null; wait "$relpid" 2>/dev/null

# ---- Dead holder: a dead-pid claim proceeds AND is self-cleaned --------------
reset
# A pid that is definitely dead: spawn a trivial child, reap it, reuse its pid.
sh -c 'exit 0' & deadpid=$!; wait "$deadpid" 2>/dev/null
write_claim "foreign-cookie-dead" "$deadpid" "$(( $(now) + 600 ))" "somehost" "release crashed"
if kosmos_refuse_if_machine_claimed 'this test run' >/dev/null 2>&1; then ok "a DEAD-holder claim does not refuse (a crashed cut cannot hold the box)"; else bad "a dead-holder claim still refused"; fi
[ ! -f "$CLAIM_FILE" ] && ok "a dead-holder claim is self-cleaned" || bad "a dead-holder claim was not cleaned up"

# ---- Fail-open: malformed / empty / missing claim proceeds -------------------
reset
printf 'garbage-not-a-claim\n' > "$CLAIM_FILE"
if kosmos_refuse_if_machine_claimed 'this test run' >/dev/null 2>&1; then ok "a MALFORMED claim does not refuse (FAIL-OPEN)"; else bad "a malformed claim refused -- a broken file would wedge the fleet"; fi
[ -f "$CLAIM_FILE" ] && ok "a malformed claim is left in place (a mid-write publisher will overwrite)" || bad "a malformed claim was deleted -- could race a concurrent writer"
# A PARTIAL line (fewer than 5 fields) with a coincidentally-live pid must fail
# open, not refuse -- the exact direction the field-count guard defends.
reset
printf 'part-cookie %s %s\n' "$$" "$(( $(now) + 600 ))" > "$CLAIM_FILE"   # 3 fields, live pid, unexpired
if kosmos_refuse_if_machine_claimed 'this test run' >/dev/null 2>&1; then ok "a 3-field partial line (live pid) does NOT refuse (FAIL-OPEN)"; else bad "a partial line refused -- corruption + a live pid would wedge the fleet"; fi
reset
printf 'part4-cookie %s %s host\n' "$$" "$(( $(now) + 600 ))" > "$CLAIM_FILE"   # 4 fields (no label)
if kosmos_refuse_if_machine_claimed 'this test run' >/dev/null 2>&1; then ok "a 4-field partial line (no label) does NOT refuse (FAIL-OPEN)"; else bad "a 4-field line refused"; fi
reset
: > "$CLAIM_FILE"   # empty
kosmos_refuse_if_machine_claimed 'this test run' >/dev/null 2>&1 && ok "an EMPTY claim file does not refuse" || bad "an empty claim file refused"
reset   # no file at all
kosmos_refuse_if_machine_claimed 'this test run' >/dev/null 2>&1 && ok "no claim file at all does not refuse" || bad "a missing claim file refused"

# ---- Override: KOSMOS_IGNORE_MACHINE_CLAIM runs under a live foreign claim ----
reset
write_claim "foreign-cookie-ovr" "$$" "$(( $(now) + 600 ))" "somehost" "release 9.9.9"
KOSMOS_IGNORE_MACHINE_CLAIM=1 kosmos_refuse_if_machine_claimed 'this test run' >/dev/null 2>&1 && ok "KOSMOS_IGNORE_MACHINE_CLAIM=1 runs anyway" || bad "the override did not let the run through"

# ---- Release removes OUR claim, never a foreign one --------------------------
reset
kosmos_claim_machine 30
[ -f "$CLAIM_FILE" ] && ok "kosmos_claim_machine created the claim file" || bad "claim file was not created"
kosmos_release_machine
[ ! -f "$CLAIM_FILE" ] && ok "kosmos_release_machine removes OUR claim" || bad "release did not remove our claim"
# A foreign claim must survive our release (we hold a different cookie).
reset
export KOSMOS_MACHINE_CLAIM_COOKIE="mine-not-theirs"
write_claim "foreign-cookie-xyz" "$$" "$(( $(now) + 600 ))" "somehost" "release theirs"
kosmos_release_machine
[ -f "$CLAIM_FILE" ] && ok "kosmos_release_machine does NOT remove a foreign claim" || bad "release clobbered a foreign claim"

# ---- Status: names the holder for an active claim, all-clear otherwise --------
reset
write_claim "foreign-cookie-st" "$$" "$(( $(now) + 600 ))" "somehost" "release 1.2.3"
st="$(kosmos_machine_claim_status 2>&1)"
case "$st" in *"pid $$"*until*) ok "kosmos_machine_claim_status names holder + until for an active claim" ;; *) bad "status did not name holder/until: $st" ;; esac
reset
st="$(kosmos_machine_claim_status 2>&1)"
case "$st" in *"no release holds"*) ok "kosmos_machine_claim_status says the box is free when it is" ;; *) bad "status did not report a free box: $st" ;; esac

# ---- kosmos#9978: a claim tells the board what holds the machine, and at least until when ----------------------------
# A stand-in kosmos on PATH records its arguments, one call per line. The board call is detached, so each arm waits
# (bounded) for the line before judging; a "nothing asked" arm waits the same time first, so its zero is not early.
mkdir -p "$TMP/bin"
printf '#!/bin/sh\nprintf "%%s\\n" "$*" >> "%s/calls"\n' "$TMP" > "$TMP/bin/kosmos"; chmod +x "$TMP/bin/kosmos"
OLD_PATH="$PATH"; PATH="$TMP/bin:$PATH"
calls_after() { local i=0; while [ $i -lt 100 ] && [ ! -s "$TMP/calls" ]; do sleep 0.1; i=$((i+1)); done; }   # a call expected: up to 10 s
calls_settle() { sleep 1; }   # none expected: the stand-in writes in milliseconds; the CONTROL arm shows a child's call does land
UT9978=' \(held at least until [0-9]{2}:[0-9]{2} [A-Za-z0-9+:-]+\)'
reset; rm -f "$TMP/calls"; unset KOSMOS_CLAIM_BOARD_LABEL
TMUX_PANE=%9 kosmos_claim_machine 30; calls_settle
[ ! -e "$TMP/calls" ] && ok "#9978: with no board words set, a claim asks the board nothing" || bad "#9978: a claim asked the board with no words set: $(cat "$TMP/calls")"
reset; rm -f "$TMP/calls"
KOSMOS_CLAIM_BOARD_LABEL="cut 9978 words"; export -n KOSMOS_CLAIM_BOARD_LABEL
TMUX_PANE=%9 kosmos_claim_machine 30; calls_after; sleep 1   # review 7: a second, late call would show by now
if grep -qxE "heavy start cut 9978 words$UT9978 --pid $$" "$TMP/calls" 2>/dev/null && [ "$(wc -l < "$TMP/calls" | tr -d ' ')" = 1 ]; then
  ok "#9978: with board words set (unexported), a claim tells the board once: the words, held at least until when, the holder's pid"
else bad "#9978: the board call was not the words, the until and the pid: $(cat "$TMP/calls" 2>/dev/null)"; fi
# The until is the claim's own expiry, in the claim's own clock words.
exp9978="$(awk '{print $3}' "$CLAIM_FILE")"
grep -qF "held at least until $(_kosmos_epoch_hhmm "$exp9978"))" "$TMP/calls" 2>/dev/null \
  && ok "#9978: the until shown is the claim's expiry" || bad "#9978: the until is not the claim's expiry ($(_kosmos_epoch_hhmm "$exp9978")): $(cat "$TMP/calls")"
reset; rm -f "$TMP/calls"
TMUX_PANE=%9 bash -c '. "$1/tools/lib/cut-guard.sh"; kosmos_claim_machine 30' _ "$REPO"; calls_settle
[ ! -e "$TMP/calls" ] && ok "#9978: a command run under the claim (a child) does not inherit the unexported words, so asks nothing" || bad "#9978: a child inherited the board words: $(cat "$TMP/calls")"
reset; rm -f "$TMP/calls"
TMUX_PANE=%9 bash -c '. "$1/tools/lib/cut-guard.sh"; KOSMOS_CLAIM_BOARD_LABEL="own words"; kosmos_claim_machine 30' _ "$REPO"; calls_after
[ -s "$TMP/calls" ] && ok "#9978 CONTROL: the same child setting its own words (unexported) does ask (so the arm above can fail)" || bad "#9978 CONTROL: a child with its own words asked nothing, so the arm above proves nothing"
reset; rm -f "$TMP/calls"
( export KOSMOS_CLAIM_BOARD_LABEL; TMUX_PANE=%9 kosmos_claim_machine 30 ); calls_settle
[ ! -e "$TMP/calls" ] && ok "#9978: EXPORTED words ask nothing (they would reach every suite that claims the machine)" || bad "#9978: exported words reached the board: $(cat "$TMP/calls")"
reset; rm -f "$TMP/calls"
( unset KOSMOS_CLAIM_BOARD_LABEL; declare -tx KOSMOS_CLAIM_BOARD_LABEL="traced words"; TMUX_PANE=%9 kosmos_claim_machine 30 ); calls_settle
[ ! -e "$TMP/calls" ] && ok "#9978: exported with another attribute too (declare -tx) asks nothing" || bad "#9978: a -tx export reached the board: $(cat "$TMP/calls")"
reset; rm -f "$TMP/calls"
( KOSMOS_CLAIM_BOARD_LABEL="  -x words"; export -n KOSMOS_CLAIM_BOARD_LABEL; TMUX_PANE=%9 kosmos_claim_machine 30 ); calls_settle
[ ! -e "$TMP/calls" ] && ok "#9978: words that start with - (after spaces) ask nothing: never a label the CLI reads as a flag" || bad "#9978: a leading-dash label was sent: $(cat "$TMP/calls")"
reset; rm -f "$TMP/calls"
( unset TMUX_PANE KOSMOS_AGENT_TOKEN; kosmos_claim_machine 30 ); calls_settle
[ ! -e "$TMP/calls" ] && ok "#9978: with no agent token and no pane, nothing is asked" || bad "#9978: asked with nothing naming the agent: $(cat "$TMP/calls")"
reset; rm -f "$TMP/calls"
KOSMOS_CLAIM_BOARD_LABEL="$(printf 'W%.0s' $(seq 1 100))"; export -n KOSMOS_CLAIM_BOARD_LABEL
TMUX_PANE=%9 kosmos_claim_machine 30; calls_after
l9978="$(sed -n 's/^heavy start \(.*\) --pid [0-9]*$/\1/p' "$TMP/calls" 2>/dev/null)"
if [ -n "$l9978" ] && [ "${#l9978}" -le 80 ] && printf '%s\n' "$l9978" | grep -cxE "W+$UT9978" >/dev/null; then ok "#9978: long words are cut so the label, until included, is 80 characters at most (${#l9978})"
else bad "#9978: the long label is not cut to 80 with its until whole: $l9978"; fi
reset; rm -f "$TMP/calls"
KOSMOS_CLAIM_BOARD_LABEL="$(printf ' %.0s' $(seq 1 60))"; export -n KOSMOS_CLAIM_BOARD_LABEL
TMUX_PANE=%9 kosmos_claim_machine 30; calls_settle
[ ! -e "$TMP/calls" ] && ok "#9978: words that are only spaces ask nothing (no bare time on the board)" || bad "#9978: spaces-only words were sent: $(cat "$TMP/calls")"
reset; rm -f "$TMP/calls"
KOSMOS_CLAIM_BOARD_LABEL="$(printf ' %.0s' $(seq 1 60))tail words"; export -n KOSMOS_CLAIM_BOARD_LABEL
TMUX_PANE=%9 kosmos_claim_machine 30; calls_after
grep -qxE "heavy start tail words$UT9978 --pid $$" "$TMP/calls" 2>/dev/null && ok "#9978: leading spaces are dropped before the cut, so the words still show" || bad "#9978: words after leading spaces were lost: $(cat "$TMP/calls" 2>/dev/null)"
reset; rm -f "$TMP/calls"
# Under a C locale the cut counts bytes: 47 ASCII then two-byte letters puts the cut inside a letter.
KOSMOS_CLAIM_BOARD_LABEL="$(printf 'a%.0s' $(seq 1 47))$(printf '\303\251%.0s' $(seq 1 20))"; export -n KOSMOS_CLAIM_BOARD_LABEL
( LC_ALL=C; export TZ=UTC; TMUX_PANE=%9 kosmos_claim_machine 30 ); calls_after   # review 2: UTC, a 3-letter zone, so the cut is mid-letter
if [ -s "$TMP/calls" ] && LC_ALL=C iconv -f UTF-8 -t UTF-8 < "$TMP/calls" >/dev/null 2>&1; then ok "#9978: a cut inside a letter (C locale) leaves no broken letter in the label"
else bad "#9978: the label sent under a C locale is not valid UTF-8 (or nothing was sent): $(od -c "$TMP/calls" 2>/dev/null | head -3)"; fi
unset KOSMOS_CLAIM_BOARD_LABEL; PATH="$OLD_PATH"; reset

echo
if [ "$FAIL" -eq 0 ]; then echo "ALL PASS ($PASS arms)"; exit 0; else echo "$FAIL FAILED, $PASS passed"; exit 1; fi
