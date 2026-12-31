#!/bin/bash
# kosmos#6756: a cut and a queued heavy turn wait for a relay pre-push build (its kernel lock on
# ~/.cache/prepush/machine.lock), bounded and said, and a lock nobody holds any more blocks nothing.
# The lock arms use a real /usr/bin/lockf on a temporary file and are skipped (said, not passed) where it does not exist.
# Every stand-in holder is long and is let go by this test at a known point, so no arm races a timer against a loaded box.
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$HERE/.." && pwd)"
. "$HERE/lib/cut-guard.sh"
unset $KOSMOS_WAIT_CONTROL_VARS KOSMOS_CUT_LOCKF_BIN KOSMOS_PREPUSH_RECHECK_S KOSMOS_CUT_IGNORE_PREPUSH KOSMOS_CUT_PREPUSH_WAIT_S
unset KOSMOS_PREPUSH_TURN_LIVE_S KOSMOS_PREPUSH_TURN_GRACE KOSMOS_PREPUSH_MAX_STEP   # #7674: the turn window's and the gate bound's inputs
unset KOSMOS_MACHINE_CLAIM_COOKIE KOSMOS_MACHINE_CLAIM_MINUTES KOSMOS_CLAIM_LABEL KOSMOS_CLAIM_KEEP_LABEL
T="$(mktemp -d "${TMPDIR:-/tmp}/test-prepush-wait-6756.XXXXXXXXXX")"
HOLDERS=""
# Stops only this test's own holders, by the pids it started (and each one's children).
cleanup() { local h c; for h in $HOLDERS; do for c in $(pgrep -P "$h" 2>/dev/null); do kill "$c" 2>/dev/null; done; kill "$h" 2>/dev/null; done; rm -rf "$T"; }
trap cleanup EXIT
export KOSMOS_RUN_MARKER_DIR="$T/markers"; mkdir -p "$KOSMOS_RUN_MARKER_DIR"
export KOSMOS_PREPUSH_MACHINE_LOCK="$T/prepush/machine.lock"
fails=0
pass() { echo "PASS  $1"; }
fail() { echo "FAIL  $1"; fails=$((fails+1)); }
has() { case "$1" in *"$2"*) return 0;; *) return 1;; esac; }
rel="$REPO/tools/release.sh"
qhs="$REPO/tools/queued-heavy.sh"

# 9. Wiring, read from the scripts (they claim the real machine, so they are not run whole here). Text only, so these
# run on any machine, before the lock arms that need a Mac.
lc="$(grep -n '^kosmos_claim_machine ' "$rel" | head -1 | cut -d: -f1)"
lw="$(grep -n 'kosmos_wait_until_clear "this cut" _rel_prepush || exit 1' "$rel" | head -1 | cut -d: -f1)"
[ -n "$lc" ] && [ -n "$lw" ] && [ "$lc" -lt "$lw" ] && pass "9 release.sh waits AFTER it claims the machine (so the build starts no further step)" || fail "9 release.sh: claim line ${lc:-none}, wait line ${lw:-none}"
grep -q 'KOSMOS_WAIT_MAX_S="${KOSMOS_CUT_PREPUSH_WAIT_S:-6000}" kosmos_wait_until_clear "this cut" _rel_prepush || exit 1' "$rel" \
  && pass "9 release.sh's wait is bounded (100 minutes by default) and stops the cut when it gives up" || fail "9 release.sh's wait is not the bounded prepush wait"
grep -q 'if \[ "${KOSMOS_CUT_IGNORE_PREPUSH:-0}" != 1 \] && command -v kosmos_refuse_if_prepush_build_live' "$rel" \
  && pass "9 release.sh skips the wait only for KOSMOS_CUT_IGNORE_PREPUSH=1" || fail "9 release.sh's override guard is not the one its refusal names"
# The two functions, as the scripts define them, run below against this test's own marker dir and lock.
RELFN="$(awk '/^  _rel_prepush\(\) \{/{f=1} f{print} f&&/^  \}$/{exit}' "$rel")"
QHFN="$(awk '/^_qh_clear\(\) \{/{f=1} f{print} f&&/^\}/{exit}' "$qhs")"
[ -n "$RELFN" ] && pass "9 release.sh defines _rel_prepush" || fail "9 release.sh has no _rel_prepush to run"
[ -n "$QHFN" ] && pass "9 queued-heavy.sh defines _qh_clear" || fail "9 queued-heavy.sh has no _qh_clear to run"
eval "$RELFN"; eval "$QHFN"

# 11. kosmos-relay#721: the relay's .githooks/pre-push loads functions from this lib by name, in a /bin/bash of its own.
# Without one of the first six (its QFNS list) it reads the queue as unreadable and refuses the pushes it should queue.
# The last two it calls only when they are defined, so without one it skips that check and says nothing. A rename here
# must therefore fail a kosmos test. Each name is looked up in a new /bin/bash, which inherits no function from this
# file (neither the lib it sourced above nor the stubs below), after loading the lib with set +u as the hook does.
# declare -F counts only a function, where the hook's type would also take a command of that name. The list is a copy
# (that repo is not in this CI): keep it in step with the hook's QFNS= line and the names its qbusy checks with
# command -v. This arm sits before the lockf SKIP below so it runs on Linux too.
QFNS="kosmos_mark_suite_waiting _kosmos_suite_waiters_ahead _kosmos_suite_waiter_file _kosmos_suite_waiter_live kosmos_refuse_if_suite_live kosmos_refuse_if_harness_live kosmos_refuse_if_cut_live kosmos_refuse_if_light_side_live"
qfn_in_lib() { /bin/bash -c 'set +u; . "$1" >/dev/null 2>&1 || exit 3; declare -F "$2" >/dev/null' _ "$1" "$2"; }
/bin/bash -c 'set +u; . "$1" >/dev/null 2>&1' _ "$HERE/lib/cut-guard.sh" && pass "11 the lib loads in a fresh /bin/bash, as the hook loads it" \
  || fail "11 tools/lib/cut-guard.sh does not load in /bin/bash (so every name below fails with it, not because it was renamed)"
for fn in $QFNS; do
  qfn_in_lib "$HERE/lib/cut-guard.sh" "$fn" && pass "11 the relay hook's lib function $fn is in the lib" \
    || fail "11 $fn is gone from tools/lib/cut-guard.sh, and kosmos-relay's .githooks/pre-push loads it by name"
done
# CONTROL: a copy with two of the names renamed (one the hook needs, one it skips without) fails for exactly those two.
sed -e 's/^kosmos_refuse_if_harness_live() {/kosmos_refuse_if_harness_live_x() {/' \
    -e 's/^kosmos_refuse_if_light_side_live() {/kosmos_refuse_if_light_side_live_x() {/' "$HERE/lib/cut-guard.sh" > "$T/cut-guard-renamed.sh"
cp "$HERE/lib/process-fixture.sh" "$T/process-fixture.sh"   # the lib loads it from its own folder
missing=""; for fn in $QFNS; do qfn_in_lib "$T/cut-guard-renamed.sh" "$fn" || missing="$missing $fn"; done
[ "$missing" = " kosmos_refuse_if_harness_live kosmos_refuse_if_light_side_live" ] \
  && pass "11 CONTROL: a lib with two of the names renamed fails for those two only" || fail "11 CONTROL: the renamed copy was missing:${missing:- nothing}"
# The other checks _qh_clear makes read the real box (its suites, harnesses, claim); this file tests only its new
# check, so they answer go here.
kosmos_refuse_if_machine_claimed() { return 0; }; kosmos_refuse_if_light_side_live() { return 0; }
kosmos_refuse_if_suite_live() { return 0; }; kosmos_refuse_if_harness_live() { return 0; }
# kosmos#12042: _qh_clear asks for a renewing cut too (from markers only, so this test's private dir never sees a real
# cut). Stubbed like the rest; this file lifts _qh_clear alone, and an undefined helper would pass by failing.
_qh_cut_fresh() { return 1; }

LOCKF=/usr/bin/lockf
if [ ! -x "$LOCKF" ]; then
  [ "$fails" = 0 ] || { echo "test-prepush-wait-6756: $fails FAILED"; exit 1; }
  echo "SKIP  test-prepush-wait-6756: no $LOCKF on this machine (not a Mac), the lock arms were not run (the wiring arms above were)"; exit 0
fi
# hold: a stand-in for one build step, holding the lock with lockf until this test lets it go.
# Waits until the lock reads held, or fails by name, so no arm runs against a holder that has not taken it yet.
hold() {
  mkdir -p "$(dirname "$KOSMOS_PREPUSH_MACHINE_LOCK")"; : >> "$KOSMOS_PREPUSH_MACHINE_LOCK"
  "$LOCKF" -k -s -t 5 "$KOSMOS_PREPUSH_MACHINE_LOCK" perl -e 'select(undef, undef, undef, 600)' & H=$!; HOLDERS="$HOLDERS $H"
  local j rc; for j in $(seq 1 100); do rc=0; "$LOCKF" -k -s -t 0 "$KOSMOS_PREPUSH_MACHINE_LOCK" true 2>/dev/null || rc=$?; [ "$rc" = 75 ] && return 0; sleep 0.1; done
  fail "FIXTURE: the stand-in holder $H never took the lock, so the arms after it cannot be trusted"; return 1
}
# finish: the step ends normally (its command exits, lockf exits after it). kill_holder: the build is killed outright.
finish() { local c; for c in $(pgrep -P "$H" 2>/dev/null); do kill "$c" 2>/dev/null; done; wait "$H" 2>/dev/null; }
kill_holder() { local c; for c in $(pgrep -P "$H" 2>/dev/null); do kill -KILL "$c" 2>/dev/null; done; kill -KILL "$H" 2>/dev/null; wait "$H" 2>/dev/null; }

# 1. No file: not a build, and asking never creates it.
kosmos_prepush_build_live && fail "1 no lock file reads as a build" || pass "1 no lock file is not a build"
out="$(kosmos_refuse_if_prepush_build_live "this cut" 2>&1)"; rc=$?
[ "$rc" = 0 ] && [ -z "$out" ] && pass "1 nothing refused, nothing said" || fail "1 refused with no lock file: rc=$rc $out"
[ ! -e "$KOSMOS_PREPUSH_MACHINE_LOCK" ] && pass "1 asking did not create the file" || fail "1 asking created $KOSMOS_PREPUSH_MACHINE_LOCK"

# 2. A build holds it: live, refused, holder named by pid and program only.
hold || exit 1
kosmos_prepush_build_live && pass "2 a held lock is a build" || fail "2 a held lock reads as no build"
out="$(kosmos_refuse_if_prepush_build_live "this cut" "KOSMOS_CUT_IGNORE_PREPUSH=1 cuts anyway" 2>&1)"; rc=$?
[ "$rc" = 1 ] && pass "2 refused while held" || fail "2 not refused while held: rc=$rc"
has "$out" "a relay pre-push build is running on this machine" && has "$out" "this cut would share the box" \
  && pass "2 the refusal says what and who waits" || fail "2 refusal wording: $out"
has "$out" "pid $H: lockf" && pass "2 it names the holder (lsof): pid $H, lockf" || fail "2 holder not named: $out"
has "$out" "select(undef" && fail "2 the message prints the holder's command line (a command line does not belong in logs)" || pass "2 the message names the program, never its command line"
has "$out" "KOSMOS_CUT_IGNORE_PREPUSH=1 cuts anyway." && pass "2 it names the override" || fail "2 override not named: $out"
kill -0 "$H" 2>/dev/null && pass "2 asking did not disturb the holder" || fail "2 the holder died while being asked"

# 2b. The new checks in the scripts' own functions, against the held lock.
out="$(WHAT="a heavy run" KOSMOS_QUEUE_CLASS=heavy _qh_clear 2>&1)"; rc=$?
[ "$rc" = 1 ] && has "$out" "a heavy run would share the box" && pass "2b queued-heavy: a heavy turn waits while a build holds the lock" || fail "2b queued-heavy heavy turn: rc=$rc $out"
out="$(WHAT="a light run" KOSMOS_QUEUE_CLASS=light _qh_clear 2>&1)"; rc=$?
[ "$rc" = 0 ] && pass "2b queued-heavy: a light turn is not held back" || fail "2b queued-heavy light turn refused: rc=$rc $out"
out="$(_rel_prepush 2>&1)"; rc=$?
[ "$rc" = 1 ] && has "$out" "this cut would share the box" && has "$out" "KOSMOS_CUT_IGNORE_PREPUSH=1 cuts anyway" \
  && pass "2b release.sh's check refuses while held, naming its override" || fail "2b release.sh's check: rc=$rc $out"

# 2c. Each poll of the cut's wait renews a claim that is still the cut's (it lasts 30 minutes; the wait can last 100),
# and never one with another cookie.
cf="$(_kosmos_machine_claim_file)"
( KOSMOS_MACHINE_CLAIM_MINUTES=1 kosmos_claim_machine ) >/dev/null 2>&1   # a claim one minute from lapsing, the cut's
ck=""; exp1=0; read -r ck _ exp1 _ < "$cf" 2>/dev/null
[ -n "$ck" ] && [ "$exp1" -gt 0 ] && pass "2c CONTROL: the cut's claim is written" || fail "2c FIXTURE: no claim written, so the renewal arms prove nothing"
# kosmos#12042 review 2: the poll that renews the claim also touches the cut's marker (the queue's sign that this cut
# still renews), never creating one. _cut_marker_touch is lifted from release.sh, like _rel_prepush.
eval "$(awk '/^_cut_marker_touch\(\) \{/{f=1} f{print} f&&/^\}/{exit}' "$rel")"
command -v _cut_marker_touch >/dev/null 2>&1 && pass "2c release.sh defines _cut_marker_touch" || fail "2c release.sh has no _cut_marker_touch to run"
mf="$KOSMOS_RUN_MARKER_DIR/cut.$$"; printf 'c\nx\n' > "$mf"; perl -e '$t = time - 600; utime $t, $t, shift' "$mf"
out="$(KOSMOS_MACHINE_CLAIM_COOKIE="$ck" _rel_prepush 2>&1)"
exp2=0; read -r _ _ exp2 _ < "$cf" 2>/dev/null
mage=$(( $(date +%s) - $(perl -e 'print((stat shift)[9])' "$mf") ))   # review 3: perl, not BSD stat (GNU stat -f prints filesystem info)
[ "$mage" -le 5 ] && pass "2c a poll that renews also touches the cut's marker" || fail "2c the cut's marker was left $mage s old"
rm -f "$mf"
[ "$exp2" -ge $(( $(date +%s) + 25 * 60 )) ] && pass "2c a poll renews the cut's own claim to 30 minutes (it was a minute from lapsing)" || fail "2c not renewed: expiry $exp2, before $exp1"
printf 'someone-else %s %s otherhost queued run (not a cut): theirs\n' "$$" "$(( $(date +%s) + 120 ))" > "$cf"
before="$(cat "$cf")"
out="$(KOSMOS_MACHINE_CLAIM_COOKIE="$ck" _rel_prepush 2>&1)"
[ "$(cat "$cf")" = "$before" ] && pass "2c a claim with another cookie is left alone" || fail "2c another holder's claim was overwritten: $(cat "$cf")"
has "$out" "the machine claim is held by someone else now, so this cut is not renewing it" && pass "2c and the cut says it lost its claim" || fail "2c a cut that lost its claim says nothing: $out"
rm -f "$cf"

# 3. The holder is KILLED (a crashed build): the same file stays and blocks nothing.
kill_holder
[ -e "$KOSMOS_PREPUSH_MACHINE_LOCK" ] && pass "3 the file is left behind (-k)" || fail "3 FIXTURE: the file went with its holder, so this arm proves nothing"
kosmos_prepush_build_live && fail "3 a file whose holder was killed still reads as a build" || pass "3 a killed holder's file is not a build"
kosmos_refuse_if_prepush_build_live "this cut" 2>/dev/null && pass "3 nothing refused behind a dead holder" || fail "3 refused behind a dead holder"

# 4. The step FINISHES: the same.
hold || exit 1
kosmos_prepush_build_live && pass "4 CONTROL: held while it runs" || fail "4 CONTROL: not held while it runs"
finish
kosmos_prepush_build_live && fail "4 a finished step's file still reads as a build" || pass "4 a finished step's file is not a build"

# 5. A free lock: the probe holds it only for the instant `true` runs; another lockf -t 0 right after gets it.
"$LOCKF" -k -s -t 0 "$KOSMOS_PREPUSH_MACHINE_LOCK" true 2>/dev/null && pass "5 a free lock is free again after the probe" || fail "5 the probe left the lock held"

# 5b. A lock let go between the two looks (another probe's instant hold) is not a build.
hold || exit 1
rc=0; "$LOCKF" -k -s -t 0 "$KOSMOS_PREPUSH_MACHINE_LOCK" true 2>/dev/null || rc=$?
[ "$rc" = 75 ] && pass "5b CONTROL: the first look finds it held" || fail "5b CONTROL: not held at the first look (rc $rc), so this arm proves nothing"
( sleep 0.5; for c in $(pgrep -P "$H" 2>/dev/null); do kill "$c" 2>/dev/null; done ) & R=$!
KOSMOS_PREPUSH_RECHECK_S=3 kosmos_prepush_build_live && fail "5b a lock let go between the looks reads as a build" || pass "5b a lock let go between the looks is not a build"
wait "$R" 2>/dev/null; wait "$H" 2>/dev/null

# 6. No lockf (another OS, a broken path): not a build, even while held.
KOSMOS_CUT_LOCKF_BIN="$T/no-such-lockf" kosmos_prepush_build_live && fail "6 a missing lockf reads as a build" || pass "6 a missing lockf is not a build"
hold || exit 1
KOSMOS_CUT_LOCKF_BIN="$T/no-such-lockf" kosmos_prepush_build_live && fail "6 a missing lockf reads as a build while held" || pass "6 a missing lockf is not a build, even while held"

# 7. A cut WAITS for a step to end, then starts (the wait release.sh makes, through its own check).
( perl -e 'select(undef, undef, undef, 3)'; for c in $(pgrep -P "$H" 2>/dev/null); do kill "$c" 2>/dev/null; done ) & R=$!
start=$(date +%s)
out="$(KOSMOS_WAIT_EVERY_S=1 KOSMOS_WAIT_MAX_S=300 kosmos_wait_until_clear "this cut" _rel_prepush 2>&1)"; rc=$?
took=$(( $(date +%s) - start ))
[ "$rc" = 0 ] && pass "7 the cut starts once the step ends (rc 0)" || fail "7 the cut did not start after the step ended: rc=$rc $out"
[ "$took" -ge 2 ] && pass "7 it waited (${took}s), not started beside the step" || fail "7 it did not wait: ${took}s"
has "$out" "a relay pre-push build is running" && has "$out" "starts now" && pass "7 the wait says why and when it starts" || fail "7 wait wording: $out"
wait "$R" 2>/dev/null; wait "$H" 2>/dev/null
rm -f "$(_kosmos_machine_claim_file)"

# 8. The bound: a step that outlasts it makes the cut give up, said, never silently. On a test clock that moves 10 s a
# look, so the bound is reached on a known pass however loaded the box is.
hold || exit 1
printf '%s\n' "$(date +%s)" > "$T/clock"
printf '#!/bin/sh\nt=$(cat "%s"); t=$((t + 10)); echo "$t" > "%s"; echo "$t"\n' "$T/clock" "$T/clock" > "$T/clock.sh"; chmod +x "$T/clock.sh"
out="$(KOSMOS_WAIT_NOW="$T/clock.sh" KOSMOS_WAIT_SLEEP=true KOSMOS_WAIT_EVERY_S=10 KOSMOS_WAIT_MAX_S=35 kosmos_wait_until_clear "this cut" _rel_prepush 2>&1)"; rc=$?
[ "$rc" = 1 ] && pass "8 past the bound the cut refuses (rc 1)" || fail "8 past the bound: rc=$rc"
has "$out" "gave up after waiting" && has "$out" "a relay pre-push build is running" && pass "8 it says it gave up, and why" || fail "8 bound wording: $out"
finish

# 10. kosmos#7674: a build BETWEEN two of its steps holds no lock, only its gate turn (beside the lock, as the hook
# writes it). A turn touched within the window is a build; an old, empty or missing one is not.
TURNF="$(dirname "$KOSMOS_PREPUSH_MACHINE_LOCK")/prepush.gate.turn"
[ "$(_kosmos_prepush_turn_file)" = "$TURNF" ] && pass "10 the turn is read beside the lock (one seam moves both)" || fail "10 turn path: $(_kosmos_prepush_turn_file)"
rm -f "$TURNF"
kosmos_prepush_build_live && fail "10 CONTROL: no lock held and no turn reads as a build" || pass "10 CONTROL: no lock held and no turn is not a build"
printf 'abc123.4567.1793450000\n' > "$TURNF"
kosmos_prepush_build_live && pass "10 a fresh turn with no lock held is a build (between steps)" || fail "10 a fresh turn reads as no build"
out="$(kosmos_refuse_if_prepush_build_live "a heavy run" "KOSMOS_CUT_IGNORE_PREPUSH=1 cuts anyway" 2>&1)"; rc=$?
[ "$rc" = 1 ] && has "$out" "between two of its steps" && has "$out" "s ago" && has "$out" "(window 180s)" && has "$out" "KOSMOS_CUT_IGNORE_PREPUSH=1 cuts anyway." \
  && pass "10 refused between steps, saying so, how long ago the turn was used, the window, and the override" || fail "10 between-steps refusal: rc=$rc $out"
for bad in abc 0 007 ""; do
  out="$(KOSMOS_PREPUSH_TURN_LIVE_S="$bad" kosmos_refuse_if_prepush_build_live "a heavy run" 2>&1)"; rc=$?
  [ "$rc" = 1 ] && has "$out" "(window 180s)" && pass "10 a window of '$bad' falls back to 180 s (the turn still counts, and the message says 180)" || fail "10 window '$bad': rc=$rc $out"
done
# The build lock held AND a fresh turn: the lock's own message (a cargo step), not the between-steps one.
hold || exit 1
out="$(kosmos_refuse_if_prepush_build_live "a heavy run" 2>&1)"; rc=$?
[ "$rc" = 1 ] && has "$out" "for one long cargo step" && ! has "$out" "between two of its steps" && pass "10 with the lock held too, the refusal names the cargo step, not the gap" || fail "10 lock+turn: rc=$rc $out"
finish
# The GATE lock held (a checkout: pruning, the target cap, git), no build lock and an OLD turn: still a build.
touch -A -0400 "$TURNF"
GL="$(dirname "$KOSMOS_PREPUSH_MACHINE_LOCK")/prepush.gate.lock"; : >> "$GL"
"$LOCKF" -k -s -t 5 "$GL" perl -e 'select(undef, undef, undef, 600)' & G=$!; HOLDERS="$HOLDERS $G"
for j in $(seq 1 100); do rc=0; "$LOCKF" -k -s -t 0 "$GL" true 2>/dev/null || rc=$?; [ "$rc" = 75 ] && break; sleep 0.1; done
kosmos_prepush_build_live && pass "10 a held gate lock (a long checkout, its turn old) is a build" || fail "10 a held gate lock reads as no build"
out="$(kosmos_refuse_if_prepush_build_live "a heavy run" 2>&1)"; rc=$?
[ "$rc" = 1 ] && has "$out" "running a step" && has "$out" "prepush.gate.lock" && has "$out" "pid " && pass "10 the gate-lock refusal names the step, its lock and its holder" || fail "10 gate-lock refusal: rc=$rc $out"
# The same held gate lock with NO turn on file: a queued push answering "wait" holds it like this, and that is no build.
mv "$TURNF" "$TURNF.aside"
kosmos_prepush_build_live && fail "10 a gate lock held with no turn (a queued push's wait) reads as a build" || pass "10 a gate lock held with no turn on file is not a build (a queued push answering wait)"
mv "$TURNF.aside" "$TURNF"
# The same held gate lock beside a turn FAR older than any step (3 h: past the hook's 2400 s step limit plus the window):
# a build that died left it, and the gate lock's holder is then a waiter, not a build.
touch -A -030000 "$TURNF"   # BSD touch -A: 3 hours earlier (the fleet's Macs; this file's lock arms are Mac-only)
kosmos_prepush_build_live && fail "10 a gate lock beside a turn older than any step reads as a build" || pass "10 a gate lock beside a turn older than any step (a dead build's) is not a build"
KOSMOS_PREPUSH_MAX_STEP=20000 kosmos_prepush_build_live && pass "10 CONTROL: a raised hook step limit (20000 s) counts that same gate lock and turn as a build" || fail "10 KOSMOS_PREPUSH_MAX_STEP=20000 did not widen the gate lock's bound"
# The same held gate lock with a FRESH turn: a step is running, so the refusal names the step, not a gap between steps.
printf 'abc123.4567.1793450000\n' > "$TURNF"
out="$(kosmos_refuse_if_prepush_build_live "a heavy run" 2>&1)"; rc=$?
[ "$rc" = 1 ] && has "$out" "running a step" && ! has "$out" "between two of its steps" && pass "10 gate lock held with a fresh turn: the refusal names the step, not the gap" || fail "10 gate lock + fresh turn: rc=$rc $out"
touch -A -0400 "$TURNF"
for c in $(pgrep -P "$G" 2>/dev/null); do kill "$c" 2>/dev/null; done; wait "$G" 2>/dev/null
kosmos_prepush_build_live && fail "10 CONTROL: the gate lock let go and the turn old still reads as a build" || pass "10 CONTROL: gate lock let go and the turn old: no build"
printf 'abc123.4567.1793450000\n' > "$TURNF"
out="$(WHAT="a heavy run" KOSMOS_QUEUE_CLASS=heavy _qh_clear 2>&1)"; rc=$?
[ "$rc" != 0 ] && pass "10 queued-heavy's own check waits between a build's steps" || fail "10 _qh_clear let a heavy run in between steps: rc=$rc $out"
out="$(_rel_prepush 2>&1)"; rc=$?
rm -f "$(_kosmos_machine_claim_file)"
[ "$rc" != 0 ] && has "$out" "between two of its steps" && pass "10 release.sh's own wait sees a build between steps, and says so" || fail "10 _rel_prepush between steps: rc=$rc $out"
KOSMOS_PREPUSH_TURN_LIVE_S=123456789012345678901234 kosmos_prepush_build_live && pass "10 an over-long window value falls back to 180 s (no arithmetic overflow reading as no build)" || fail "10 an over-long window read as no build"
touch -A -0400 "$TURNF"   # used 4 minutes ago: past the 180 s window
kosmos_prepush_build_live && fail "10 a turn unused past the window still reads as a build" || pass "10 a turn unused past the window is not a build (a build that went away)"
for bad in 0 007 abc 123456789; do
  KOSMOS_PREPUSH_TURN_GRACE="$bad" kosmos_prepush_build_live && fail "10 a hook grace of '$bad' widened the window (the 4-minute turn read as live)" || pass "10 a hook grace of '$bad' is ignored: the window stays 180 s, so the 4-minute turn is no build"
done
KOSMOS_PREPUSH_TURN_GRACE=300 kosmos_prepush_build_live && pass "10 a raised hook grace (300 s) widens the window with it (360 s)" || fail "10 KOSMOS_PREPUSH_TURN_GRACE=300 did not widen the window"
KOSMOS_PREPUSH_TURN_GRACE=300 KOSMOS_PREPUSH_TURN_LIVE_S=100 kosmos_prepush_build_live && fail "10 an explicit window lost to the grace" || pass "10 an explicit KOSMOS_PREPUSH_TURN_LIVE_S wins over the grace"
KOSMOS_PREPUSH_TURN_LIVE_S=600 kosmos_prepush_build_live && pass "10 CONTROL: the same turn within a wider window is a build (the age, not the file, decides)" || fail "10 CONTROL: a wider window did not count it"
: > "$TURNF"
kosmos_prepush_build_live && fail "10 an empty turn reads as a build" || pass "10 an empty turn is not a build"
printf 'abc\n' > "$TURNF"; touch -t 203001010000 "$TURNF"
kosmos_prepush_build_live && fail "10 a turn dated years ahead reads as live for ever" || pass "10 a turn dated years ahead is not trusted as live"
# The tolerance's other side: a turn dated 30 s ahead (a clock a little off) is live, and the message says 0 s ago.
printf 'abc\n' > "$TURNF"; touch -A 30 "$TURNF"   # BSD touch -A: 30 s later
out="$(kosmos_refuse_if_prepush_build_live "a heavy run" 2>&1)"; rc=$?
[ "$rc" = 1 ] && has "$out" "was used 0s ago" && pass "10 a turn dated 30 s ahead is live, and its age is shown as 0 s, not negative" || fail "10 a turn 30 s ahead: rc=$rc $out"
rm -f "$TURNF"
# A lock seam with no folder: the gate lock and the turn are read from a folder that cannot exist, never the real box's.
[ "$(KOSMOS_PREPUSH_MACHINE_LOCK=machine.lock _kosmos_prepush_turn_file)" = /dev/null/kosmos-no-prepush-dir/prepush.gate.turn ] \
  && pass "10 a lock seam with no folder sends the turn nowhere (not the real ~/.cache/prepush)" || fail "10 slashless seam turn: $(KOSMOS_PREPUSH_MACHINE_LOCK=machine.lock _kosmos_prepush_turn_file)"
KOSMOS_PREPUSH_MACHINE_LOCK=/dev/null/kosmos-tests-no-prepush-lock kosmos_prepush_build_live && fail "10 run-tests.sh's /dev/null lock seam reads a turn" || pass "10 run-tests.sh's /dev/null lock seam reads no turn either"

echo
[ "$fails" = 0 ] && { echo "test-prepush-wait-6756: all passed"; exit 0; }
echo "test-prepush-wait-6756: $fails FAILED"; exit 1
