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

# ---- Expiry: a past-expiry claim proceeds AND is self-cleaned ----------------
reset
write_claim "foreign-cookie-exp" "$$" "$(( $(now) - 5 ))" "somehost" "release old"
if kosmos_refuse_if_machine_claimed 'this test run' >/dev/null 2>&1; then ok "an EXPIRED claim does not refuse (fail-safe)"; else bad "an expired claim still refused -- a hung cut would park the fleet"; fi
[ ! -f "$CLAIM_FILE" ] && ok "an expired claim is self-cleaned" || bad "an expired claim was not cleaned up"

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

# ---- kosmos#11851: a marked cut running while no release claim is live is said ------------------------------------------
# A stand-in cut: a live process (perl after exec, so its pid is the process itself, with no child to orphan) and a run
# marker in the shape kosmos_mark_run writes (cookie line, then the marking process's own command line).
( exec perl -e 'select(undef, undef, undef, 600)' ) </dev/null >/dev/null 2>&1 & cutpid=$!
trap 'kill "$cutpid" 2>/dev/null; rm -rf "$TMP" 2>/dev/null' EXIT
i=0; while [ $i -lt 100 ]; do case "$(ps -ww -o command= -p "$cutpid" 2>/dev/null)" in perl*) break ;; esac; sleep 0.1; i=$((i+1)); done
[ $i -lt 100 ] || bad "#11851: the stand-in cut did not show up as perl in 10s (the arms below then measure nothing)"
mark_cut() { printf '%s\n%s\n' "${2:-FOREIGN}" "${3:-$(ps -ww -o command= -p "$1" 2>/dev/null)}" > "$KOSMOS_RUN_MARKER_DIR/cut.$1"; }
unmark_cuts() { rm -f "$KOSMOS_RUN_MARKER_DIR"/cut.* 2>/dev/null; }
# The card's case: the cut's reservation ran out while it still runs (also the window before it claims, after it releases, and a step-8 rerun, which never claims).
reset; unmark_cuts
write_claim "cut-cookie" "$cutpid" "$(( $(now) - 5 ))" "somehost" "release 9.9.9"
mark_cut "$cutpid"
st="$(kosmos_machine_claim_status 2>&1)"
[ ! -f "$CLAIM_FILE" ] && ok "#11851: the expired claim is still swept (no gate refuses on it; a hung cut frees the fleet)" || bad "#11851: the expired claim was kept"
case "$st" in "a release cut is running (pid $cutpid)."*) ok "#11851: a running cut whose reservation ran out is said, with its pid" ;; *) bad "#11851: status for a running cut with no reservation: $st" ;; esac
case "$st" in *"no release holds"*) bad "#11851: a running cut read as free: $st" ;; *) ok "#11851: a running cut with no reservation does not read as free" ;; esac
case "$st" in *"reserved for a release"*) bad "#11851: the line says reserved for a release, which queued-heavy's _qh_cut_holds matches: $st" ;; *) ok "#11851: the line leaves queued-heavy's cut check unchanged" ;; esac
whb="$(bash "$REPO/tools/who-has-the-box.sh" 2>&1)"
[ "$whb" = "$st" ] && ok "#11851: who-has-the-box.sh prints the same line" || bad "#11851: who-has-the-box.sh printed: $whb"
# The box handed to an ordinary queued turn while the cut runs: both are said.
reset; unmark_cuts; mark_cut "$cutpid"
write_claim "queued-cookie" "$$" "$(( $(now) + 600 ))" "somehost" "queued run (not a cut): x"
st="$(kosmos_machine_claim_status 2>&1)"
case "$st" in *"ordinary queued turn"*"a release cut is running (pid $cutpid)"*) ok "#11851: a queued turn holding the box while a cut runs says both" ;; *) bad "#11851: queued turn plus running cut: $st" ;; esac
# A release claim that names the cut: said once, as before.
reset; unmark_cuts; mark_cut "$cutpid"
write_claim "cut-cookie" "$cutpid" "$(( $(now) + 600 ))" "somehost" "release 9.9.9"
st="$(kosmos_machine_claim_status 2>&1)"
case "$st" in *"reserved for a release"*) case "$st" in *"release cut is running"*) bad "#11851: a live release claim also said a cut runs unreserved: $st" ;; *) ok "#11851: a live release claim reads as before, with no second cut line" ;; esac ;; *) bad "#11851: a live release claim: $st" ;; esac
# Controls, each must read free: a marker whose process is gone, a marker whose stored command is not the live one (a
# reused pid), the cut's own steps asking (their cookie), and no marker at all.
sh -c 'exit 0' & deadcut=$!; wait "$deadcut" 2>/dev/null
for arm in dead recycled own none; do
  reset; unmark_cuts
  write_claim "cut-cookie" "$cutpid" "$(( $(now) - 5 ))" "somehost" "release 9.9.9"
  case "$arm" in
    dead) mark_cut "$deadcut" FOREIGN "perl -e select(undef, undef, undef, 600)" ;;
    recycled) mark_cut "$cutpid" FOREIGN "not-the-command-that-marked-this" ;;
    own) mark_cut "$cutpid" MINE ;;
    none) : ;;
  esac
  if [ "$arm" = own ]; then st="$(KOSMOS_RUN_COOKIE_CUT=MINE kosmos_machine_claim_status 2>&1)"; else st="$(kosmos_machine_claim_status 2>&1)"; fi
  case "$st" in *"no release holds"*) ok "#11851 control ($arm marker): reads free" ;; *) bad "#11851 control ($arm marker) did not read free: $st" ;; esac
  if [ "$arm" = dead ]; then [ -f "$KOSMOS_RUN_MARKER_DIR/cut.$deadcut" ] && ok "#11851: the status leaves a dead holder's marker in place" || bad "#11851: the status deleted a dead holder's marker"; fi
done
# The status never deletes a marker, even one it does not count (a sandbox with ps denied must not erase a live cut's).
reset; unmark_cuts; mark_cut "$cutpid" FOREIGN "not-the-command-that-marked-this"
kosmos_machine_claim_status >/dev/null 2>&1
[ -f "$KOSMOS_RUN_MARKER_DIR/cut.$cutpid" ] && ok "#11851: the status leaves a marker it does not count in place" || bad "#11851: the status deleted a cut marker"
# A light run's side turn alongside a cut with no reservation: both lines.
reset; unmark_cuts; mark_cut "$cutpid"
printf 's-%s-1 %s %s one check\n' "$(now)" "$$" "$(( $(now) + 600 ))" > "$KOSMOS_RUN_MARKER_DIR/light-side-claim"
st="$(kosmos_machine_claim_status 2>&1)"
case "$st" in "a release cut is running (pid $cutpid)"*"a light run has a side turn"*) ok "#11851: a cut with no reservation and a side turn says both" ;; *) bad "#11851: cut plus side turn: $st" ;; esac
rm -f "$KOSMOS_RUN_MARKER_DIR/light-side-claim"
unmark_cuts; kill "$cutpid" 2>/dev/null; wait "$cutpid" 2>/dev/null
trap 'rm -rf "$TMP" 2>/dev/null' EXIT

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
