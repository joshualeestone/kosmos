#!/bin/bash
# #5134: the cut's machine claim must outlive a step longer than the claim.
#
# WHY: release.sh renewed the claim only at step boundaries. Step 3+3b runs about 67 minutes and the claim lasts 30,
# so in the 0.7.20 cut (2026-10-03) the claim lapsed about 04:50, the next consult deleted it, and a queued suite
# started beside the cut. Each step now runs a background renewer. This test lifts the REAL step/record block from
# release.sh and drives it against the REAL tools/lib/cut-guard.sh in a sandboxed marker dir, with a 1-second renew
# interval so a "long step" takes seconds. Arm 1 is red without the renewer (measured: remove the
# `_cut_renew_start` call in step()).
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$HERE/.." && pwd)"
fails=0
pass() { echo "PASS  $1"; }
fail() { echo "FAIL  $1"; fails=$((fails + 1)); }

SRC="$HERE/release.sh"
blk="$(awk '/^_STEP="before step 1"$/{g=1} g{print} /^cut_record_done\(\)/{r=1} r&&/^}$/{exit}' "$SRC")"
for need in '_cut_renew_start() {' '_cut_renew_stop() {' 'step() {' '_cut_renew_restart_if_ours() {' 'cut_record_done() {'; do
  printf '%s\n' "$blk" | grep -qF "$need" || { echo "FAIL  the lifted block has no '$need'; this test would check nothing"; exit 1; }
done

T="$(mktemp -d "${TMPDIR:-/tmp}/cutrenew5134.XXXXXX")"
trap 'rm -rf "$T"' EXIT
mkdir -p "$T/home/.claude/logs" "$T/markers"
CLAIM="$T/markers/machine-claim"
exp_of() { awk '{print $3}' "$CLAIM" 2>/dev/null; }

# One cut, as a child bash under release.sh's own shell options. $1 = what to do after the block is defined.
# It writes its pid to $T/cut.pid and the renewer's pid to $T/renewer.pid when asked.
cut_run() {
  HOME="$T/home" KOSMOS_RUN_MARKER_DIR="$T/markers" KOSMOS_CUT_RENEW_SECS="${RENEW_SECS:-1}" \
    KOSMOS_CUT_RENEW_MAX="${RENEW_MAX:-12}" bash -c "
    set -euo pipefail
    . '$REPO/tools/lib/cut-guard.sh'
    _CUT_DONE_WRITTEN=0
    V=9.9.9
    $blk
    echo \$\$ > '$T/cut.pid'
    kosmos_claim_machine >/dev/null 2>&1 || true
    $1
  " >/dev/null 2>&1
}

# Arm 1 (the defect) and arm 2: during ONE step that lasts longer than several renew intervals, the claim's expiry
# moves forward, and the renewal is still the cut's own (same cookie, same pid).
rm -f "$CLAIM"
cut_run '
  step "== 3+3b. long =="
  e0=$(awk "{print \$3}" "'"$CLAIM"'"); c0=$(awk "{print \$1}" "'"$CLAIM"'")
  sleep 3.5
  e1=$(awk "{print \$3}" "'"$CLAIM"'"); c1=$(awk "{print \$1}" "'"$CLAIM"'"); p1=$(awk "{print \$2}" "'"$CLAIM"'")
  echo "$e0 $e1 $c0 $c1 $p1 $$" > "'"$T"'/arm1"
  cut_record_done 0
  kosmos_release_machine
'
read -r e0 e1 c0 c1 p1 cutpid < "$T/arm1" 2>/dev/null || true
# Review 2: one renewal proves it, and a loaded box may manage only one.
if [ -n "${e1:-}" ] && [ "${e1:-0}" -gt "${e0:-0}" ]; then pass "a claim is renewed DURING a long step (expiry $e0 -> $e1)"
else fail "the claim was not renewed during a long step (expiry ${e0:-none} -> ${e1:-none}): it would lapse mid-step"; fi
if [ -n "${c1:-}" ] && [ "$c0" = "$c1" ] && [ "$p1" = "$cutpid" ]; then pass "the renewal is the cut's own claim (same cookie, pid $p1)"
else fail "the renewal is not the cut's claim (cookie ${c0:-?} -> ${c1:-?}, pid ${p1:-?} vs cut ${cutpid:-?})"; fi

# Arm 3: the next step REPLACES the renewer (one at a time; the old one is gone).
rm -f "$CLAIM"
cut_run '
  step "== A =="
  a=$_CUT_RENEWER
  step "== B =="
  b=$_CUT_RENEWER
  kill -0 "$a" 2>/dev/null && olda=alive || olda=gone
  kill -0 "$b" 2>/dev/null && newb=alive || newb=gone
  echo "$a $b $olda $newb" > "'"$T"'/arm3"
  cut_record_done 0
  kosmos_release_machine
'
read -r ra rb olda newb < "$T/arm3" 2>/dev/null || true
if [ -n "${ra:-}" ] && [ "$ra" != "$rb" ] && [ "$olda" = gone ] && [ "$newb" = alive ]; then pass "each step replaces the renewer (old $ra gone, new $rb alive)"
else fail "renewers are not replaced per step (old ${ra:-?} ${olda:-?}, new ${rb:-?} ${newb:-?})"; fi

# Arm 4: at exit the renewer is stopped BEFORE the release, so nothing re-creates the claim afterwards.
rm -f "$CLAIM"
cut_run '
  step "== last =="
  sleep 1.5
  cut_record_done 0
  kosmos_release_machine
  echo "$_CUT_RENEWER" > "'"$T"'/arm4"
  sleep 3   # review 1: the cut stays ALIVE after its release, so the renewer'"'"'s own cut-alive check cannot hide a missing stop
  [ -f "'"$CLAIM"'" ] && echo back > "'"$T"'/arm4b" || true
'
if [ ! -f "$CLAIM" ] && [ ! -f "$T/arm4b" ]; then pass "after the cut ends and releases, no renewal brings the claim back (the cut alive 3 s more)"
else fail "the claim came back after the release: $(cat "$CLAIM")"; fi
if [ -z "$(cat "$T/arm4" 2>/dev/null)" ]; then pass "cut_record_done clears the renewer"
else fail "cut_record_done left a renewer recorded: $(cat "$T/arm4")"; fi

# Arm 5: a hung step still frees the fleet: renewals stop after KOSMOS_CUT_RENEW_MAX in one step.
rm -f "$CLAIM"
RENEW_MAX=2 cut_run '
  step "== hung =="
  # Review 2: wait for the renewer to give up on its own (bounded), not a fixed sleep, so a loaded box cannot read
  # a renewal that is merely late as one past the cap.
  for _ in $(seq 1 100); do kill -0 "$_CUT_RENEWER" 2>/dev/null || break; sleep 0.2; done
  kill -0 "$_CUT_RENEWER" 2>/dev/null && echo still > "'"$T"'/arm5r" || true
  e2=$(awk "{print \$3}" "'"$CLAIM"'")
  sleep 2
  e3=$(awk "{print \$3}" "'"$CLAIM"'")
  echo "$e2 $e3" > "'"$T"'/arm5"
  cut_record_done 0
  kosmos_release_machine
'
read -r e2 e3 < "$T/arm5" 2>/dev/null || true
if [ -n "${e3:-}" ] && [ "$e2" = "$e3" ] && [ ! -f "$T/arm5r" ]; then pass "renewals stop after KOSMOS_CUT_RENEW_MAX in one step (the renewer exits; expiry held at $e3)"
else fail "renewals did not stop at the cap (expiry ${e2:-?} -> ${e3:-?}): a hung step would hold the box for ever"; fi

# Arm 6: the cut process dies without its traps (kill -9): the renewer sees it gone and stops renewing.
rm -f "$CLAIM"
( cut_run '
  step "== killed =="
  echo "$_CUT_RENEWER" > "'"$T"'/arm6r"
  perl -e "select(undef, undef, undef, 30)" & echo $! > "'"$T"'/arm6s"; wait
' ) 2>/dev/null &
for _ in 1 2 3 4 5 6 7 8 9 10; do [ -s "$T/arm6r" ] && break; sleep 0.3; done
kill -9 "$(cat "$T/cut.pid")" 2>/dev/null || true
sleep 1.5
e4=$(exp_of)
sleep 2.5
e5=$(exp_of)
r6="$(cat "$T/arm6r" 2>/dev/null)"
if [ -n "${e4:-}" ] && [ "$e4" = "$e5" ]; then pass "a killed cut's renewer stops renewing (expiry held at $e5)"
else fail "the renewer kept renewing after its cut was killed (expiry ${e4:-?} -> ${e5:-?})"; fi
if [ -n "$r6" ] && ! kill -0 "$r6" 2>/dev/null; then pass "and the renewer process is gone"
else fail "the renewer ${r6:-?} is still running after its cut was killed"; kill "$r6" 2>/dev/null || true; fi
kill "$(cat "$T/arm6s" 2>/dev/null)" 2>/dev/null || true   # the killed cut's own wait, orphaned by the kill -9
wait 2>/dev/null || true

# Arm 7 (review 1): someone else's claim is never written over. Mid-step, a foreign claim replaces ours (as when ours
# lapsed across a sleep and a queued run took the box); the renewer must leave it and stop.
rm -f "$CLAIM"
cut_run '
  step "== foreign =="
  sleep 0.3
  printf "%s %s %s %s %s\n" "foreign-cookie" "$$" "$(( $(date +%s) + 1800 ))" "$(hostname -s)" "queued run (not a cut): someone" > "'"$CLAIM"'"
  sleep 3
  awk "{print \$1}" "'"$CLAIM"'" > "'"$T"'/arm7"
  w=0; while kill -0 "$_CUT_RENEWER" 2>/dev/null && [ "$w" -lt 75 ]; do sleep 0.2; w=$((w+1)); done   # #8965: up to 15 s
  kill -0 "$_CUT_RENEWER" 2>/dev/null && echo alive >> "'"$T"'/arm7" || echo gone >> "'"$T"'/arm7"
  cut_record_done 0
  kosmos_release_machine
'
c7="$(sed -n 1p "$T/arm7" 2>/dev/null)"; s7="$(sed -n 2p "$T/arm7" 2>/dev/null)"
if [ "$c7" = foreign-cookie ]; then pass "a foreign claim is left alone (still foreign-cookie after 3 renew intervals)"
else fail "the renewer wrote over someone else's claim (cookie now ${c7:-none})"; fi
if [ "$s7" = gone ]; then pass "and the renewer stops once it sees the claim is not ours"
else fail "the renewer kept running beside a foreign claim for 15 s (${s7:-?})"; fi
if [ -f "$CLAIM" ] && [ "$(awk '{print $1}' "$CLAIM")" = foreign-cookie ]; then pass "and the cut's release does not remove the foreign claim"
else fail "the foreign claim did not survive the cut's release"; fi

# Arm 8 (review 1): a renewal IN FLIGHT when the step ends is reaped before the release, so it cannot land after it.
# A slow claim that ignores TERM (a marker, then 1.5 s) holds the renewer inside a renewal; the cut waits for the marker and
# then ends. Without the wait in _cut_renew_stop the renewal lands after the release and the claim is back.
rm -f "$CLAIM" "$T/inclaim"
cut_run '
  eval "$(declare -f kosmos_claim_machine | sed "1s/kosmos_claim_machine/_real_claim_machine/")"
  # The renewal runs in a subshell that ignores TERM: a renewal the stop cannot cut short (as when the claim'"'"'s own mv is
  # already under way). The renewer'"'"'s TERM trap then runs only after it, so only the wait can order it before the release.
  kosmos_claim_machine() { if [ "${KOSMOS_CLAIM_KEEP_LABEL:-0}" = 1 ]; then ( trap "" TERM; : > "'"$T"'/inclaim"; sleep 1.5; _real_claim_machine "$@" ); else _real_claim_machine "$@"; fi; }
  step "== inflight =="
  for _ in $(seq 1 50); do [ -f "'"$T"'/inclaim" ] && break; sleep 0.1; done
  cut_record_done 0
  kosmos_release_machine
  sleep 2.5
  [ -f "'"$CLAIM"'" ] && echo back > "'"$T"'/arm8" || echo gone > "'"$T"'/arm8"
'
r8="$(cat "$T/arm8" 2>/dev/null)"
if [ -f "$T/inclaim" ] && [ "$r8" = gone ]; then pass "a renewal in flight at the end is reaped before the release (the claim stays gone)"
elif [ ! -f "$T/inclaim" ]; then fail "arm 8 never caught the renewer inside a renewal; it checked nothing"
else fail "a renewal in flight landed after the release: the claim came back"; fi
rm -f "$CLAIM"

# Arm 9 (kosmos#9713): a mid-step restart with the claim still ours re-claims, replaces the renewer and keeps renewing.
rm -f "$CLAIM"
cut_run '
  step "== 3+3b =="
  a=$_CUT_RENEWER; c0=$(awk "{print \$1}" "'"$CLAIM"'")
  _cut_renew_restart_if_ours
  b=$_CUT_RENEWER; e0=$(awk "{print \$3}" "'"$CLAIM"'")
  sleep 2.5
  e1=$(awk "{print \$3}" "'"$CLAIM"'"); c1=$(awk "{print \$1}" "'"$CLAIM"'")
  kill -0 "$a" 2>/dev/null && olda=alive || olda=gone
  kill -0 "$b" 2>/dev/null && newb=alive || newb=gone
  echo "$olda $newb $c0 $c1 $e0 $e1 ${b:-none}" > "'"$T"'/arm9"
  cut_record_done 0
  kosmos_release_machine
'
read -r olda9 newb9 c09 c19 e09 e19 b9 < "$T/arm9" 2>/dev/null || true
if [ "${olda9:-}" = gone ] && [ "${newb9:-}" = alive ] && [ "${c09:-x}" = "${c19:-y}" ] && [ "${e19:-0}" -gt "${e09:-0}" ]; then
  pass "#9713 a mid-step restart of our claim replaces the renewer, which keeps renewing (expiry $e09 -> $e19)"
else fail "#9713 mid-step restart wrong (old ${olda9:-?}, new ${newb9:-?}, cookie ${c09:-?}->${c19:-?}, expiry ${e09:-?}->${e19:-?})"; fi

# Arm 9b (kosmos#9713): the restart claims AT ONCE, not one renew interval later (in a cut that interval is 10 min), and
# an EMPTY slot (ours lapsed) is taken back as ours. The renew interval is long here, so only the restart can write.
rm -f "$CLAIM"
RENEW_SECS=600 cut_run '
  step "== 3+3b =="
  c0=$(awk "{print \$1}" "'"$CLAIM"'"); e0=$(awk "{print \$3}" "'"$CLAIM"'")
  sleep 1.2
  _cut_renew_restart_if_ours
  e1=$(awk "{print \$3}" "'"$CLAIM"'")
  rm -f "'"$CLAIM"'"
  _cut_renew_restart_if_ours
  c2=$(awk "{print \$1}" "'"$CLAIM"'" 2>/dev/null)
  echo "$c0 $e0 $e1 ${c2:-none}" > "'"$T"'/arm9b"
  cut_record_done 0
  kosmos_release_machine
'
read -r c09b e09b e19b c29b < "$T/arm9b" 2>/dev/null || true
if [ -n "${e19b:-}" ] && [ "${e19b:-0}" -gt "${e09b:-0}" ]; then pass "#9713 the restart re-claims at once (expiry $e09b -> $e19b with a 600 s renew interval)"
else fail "#9713 the restart did not re-claim at once (expiry ${e09b:-?} -> ${e19b:-?})"; fi
if [ -n "${c09b:-}" ] && [ "${c29b:-}" = "$c09b" ]; then pass "#9713 an empty slot (ours lapsed) is taken back as ours ($c29b)"
else fail "#9713 an empty slot was not taken back as ours (cookie ${c09b:-?}, after ${c29b:-?})"; fi

# Arm 9c (kosmos#10344): the restart's renewer gets its own, larger number of renewals, since the rerun stretch can hold
# the node file reruns and two runs of the shell part. The step's number is 2 here and the restart's is 6: with a 1 s
# interval the expiry must still move between 3.5 s and 6 s after the restart (a renewer on the step's 2 stops at 2 s).
# CONTROL, same arm: it does stop, after its 6 (the expiry holds between 12 s and 14 s), so the number is a limit.
# The gaps are wide on purpose: a renewal is a fork and runs late on a loaded machine.
rm -f "$CLAIM"
KOSMOS_CUT_RERUN_RENEW_MAX=6 RENEW_MAX=2 cut_run '
  step "== 3+3b =="
  _cut_renew_restart_if_ours
  sleep 3.5; e3=$(awk "{print \$3}" "'"$CLAIM"'")
  sleep 2.5; e5=$(awk "{print \$3}" "'"$CLAIM"'")
  sleep 6;   e8=$(awk "{print \$3}" "'"$CLAIM"'")
  sleep 2;   e10=$(awk "{print \$3}" "'"$CLAIM"'")
  echo "$e3 $e5 $e8 $e10" > "'"$T"'/arm9c"
  cut_record_done 0
  kosmos_release_machine
'
read -r e39c e59c e89c e109c < "$T/arm9c" 2>/dev/null || true
if [ -n "${e59c:-}" ] && [ "${e59c:-0}" -gt "${e39c:-0}" ]; then pass "#10344 the restart renews past the step's own limit (expiry $e39c -> $e59c at 3.5 s and 6 s, step limit 2)"
else fail "#10344 the restart stopped renewing at the step's limit (expiry ${e39c:-?} -> ${e59c:-?})"; fi
if [ -n "${e109c:-}" ] && [ "${e89c:-x}" = "${e109c:-y}" ]; then pass "#10344 CONTROL: the restart's renewer stops after its own limit (expiry held at $e109c)"
else fail "#10344 the restart's renewer did not stop after its limit (expiry ${e89c:-?} -> ${e109c:-?})"; fi
# A restart's number below the step's is raised to the step's (never fewer renewals than a plain step gets). The reads
# are 2.5 s apart so a late renewal still lands between them; with the 1 asked for, the expiry holds from about 1 s on.
# A number too long to be one is read as the default, not as zero renewals.
rm -f "$CLAIM"
KOSMOS_CUT_RERUN_RENEW_MAX=1 RENEW_MAX=4 cut_run '
  step "== 3+3b =="
  _cut_renew_restart_if_ours
  sleep 2.5; e2=$(awk "{print \$3}" "'"$CLAIM"'")
  sleep 2.5; e3=$(awk "{print \$3}" "'"$CLAIM"'")
  echo "$e2 $e3" > "'"$T"'/arm9d"
  cut_record_done 0
  kosmos_release_machine
'
read -r e29d e39d < "$T/arm9d" 2>/dev/null || true
if [ -n "${e39d:-}" ] && [ "${e39d:-0}" -gt "${e29d:-0}" ]; then pass "#10344 a restart number below the step's is raised to the step's (expiry $e29d -> $e39d)"
else fail "#10344 a restart number below the step's cut the renewals short (expiry ${e29d:-?} -> ${e39d:-?})"; fi
rm -f "$CLAIM"
KOSMOS_CUT_RERUN_RENEW_MAX=99999999999999999999 RENEW_MAX=1 cut_run '
  step "== 3+3b =="
  _cut_renew_restart_if_ours
  sleep 2.5; e2=$(awk "{print \$3}" "'"$CLAIM"'")
  sleep 2.5; e3=$(awk "{print \$3}" "'"$CLAIM"'")
  echo "$e2 $e3" > "'"$T"'/arm9e"
  cut_record_done 0
  kosmos_release_machine
'
read -r e29e e39e < "$T/arm9e" 2>/dev/null || true
if [ -n "${e39e:-}" ] && [ "${e39e:-0}" -gt "${e29e:-0}" ]; then pass "#10344 a restart number too long to be one is read as the default and still renews (expiry $e29e -> $e39e)"
else fail "#10344 a restart number too long to be one gave no renewals (expiry ${e29e:-?} -> ${e39e:-?})"; fi

# Arm 10 (kosmos#9713): a foreign claim at the restart is left alone, and no renewer is started beside it.
rm -f "$CLAIM"
cut_run '
  step "== 3+3b =="
  printf "%s %s %s %s %s\n" "foreign-cookie" "$$" "$(( $(date +%s) + 1800 ))" "$(hostname -s)" "queued run (not a cut): someone" > "'"$CLAIM"'"
  _cut_renew_restart_if_ours > "'"$T"'/arm10o"
  sleep 2
  echo "$(awk "{print \$1}" "'"$CLAIM"'") ${_CUT_RENEWER:-none}" > "'"$T"'/arm10"
  cut_record_done 0
  kosmos_release_machine
'
read -r c10 r10 < "$T/arm10" 2>/dev/null || true
if [ "${c10:-}" = foreign-cookie ] && [ "${r10:-}" = none ] && grep -q "held by someone else" "$T/arm10o" 2>/dev/null; then
  pass "#9713 a mid-step restart leaves a foreign claim alone, starts no renewer, and says so"
else fail "#9713 mid-step restart over a foreign claim (cookie ${c10:-?}, renewer ${r10:-?}, said: $(cat "$T/arm10o" 2>/dev/null))"; fi
rm -f "$CLAIM"

# Arm 11 (kosmos#12042): with no KOSMOS_CUT_RENEW_MAX set, a step gets 18 renewals, not 12. Step 3+3b ran 9,311 to
# 9,643 s on the 0.8.78 to 0.8.83 cuts, past 12 renewals and the claim (9,000 s), so the claim lapsed for its last
# minutes. Counted, not timed (review 1: a loaded box delays each renewal, so a timed window read 12 as more): every
# renewal appends a line, and the step waits for the renewer to give up on its own. 11b: a mid-step rerun with
# KOSMOS_CUT_RERUN_RENEW_MAX below the step's default gets the step's 18 (plus its own one re-claim). 11c: the CONTROL,
# an explicit KOSMOS_CUT_RENEW_MAX=12 gives 12, so the count reads the setting.
renew_count() {   # $1 = what to do after the step starts; prints the renewals counted
  rm -f "$CLAIM" "$T/renewals" "$T/arm11r"
  RENEW_MAX="${2:-}" cut_run '
    [ -n "'"${2:-}"'" ] || unset KOSMOS_CUT_RENEW_MAX
    eval "$(declare -f kosmos_claim_machine | sed "1s/kosmos_claim_machine/_real_claim_machine/")"
    kosmos_claim_machine() { [ "${KOSMOS_CLAIM_KEEP_LABEL:-0}" = 1 ] && echo r >> "'"$T"'/renewals"; _real_claim_machine "$@"; }
    step "== 3+3b =="
    '"$1"'
    for _ in $(seq 1 1500); do kill -0 "$_CUT_RENEWER" 2>/dev/null || break; sleep 0.2; done   # 300 s at most; ends at once on success
    kill -0 "$_CUT_RENEWER" 2>/dev/null && echo still > "'"$T"'/arm11r" || true
    cut_record_done 0
    kosmos_release_machine
  '
  [ -e "$T/arm11r" ] && echo "still-running" && return
  wc -l < "$T/renewals" 2>/dev/null | tr -d ' ' || echo 0
}
n11="$(renew_count ':' '')"
[ "$n11" = 18 ] && pass "#12042 the default gives a step 18 renewals" || fail "#12042 the default gave ${n11:-none} renewals, not 18"
# Review 3: a separator before the restart, so the step renewer's own renewals (timing-dependent) are not counted.
KOSMOS_CUT_RERUN_RENEW_MAX=5 renew_count '_cut_renew_stop; echo -- >> "'"$T"'/renewals"; _cut_renew_restart_if_ours >/dev/null' '' >/dev/null
n11b="$(awk 'f{n++} /^--$/{f=1} END{print n+0}' "$T/renewals" 2>/dev/null)"
[ "$n11b" = 19 ] && pass "#12042 a rerun below the step default gets the step's 18 (and its one re-claim)" || fail "#12042 the rerun floor gave ${n11b:-none} renewals, not 19"
n11c="$(renew_count ':' 12)"
[ "$n11c" = 12 ] && pass "#12042 CONTROL: KOSMOS_CUT_RENEW_MAX=12 gives 12" || fail "#12042 CONTROL: KOSMOS_CUT_RENEW_MAX=12 gave ${n11c:-none}"

# Arm 12 (kosmos#12042): step() and each renewal touch the cut's marker, which is the queue's sign that the cut still
# renews (queued-heavy.sh _qh_cut_fresh). The marker is set 10 minutes old before each look; the renewal's look
# polls up to 60 s, so it fails only when no renewal ever touches it. CONTROL: touching never
# creates a marker the cut did not write.
rm -f "$CLAIM"
cut_run '
  kosmos_mark_run cut
  mf="$(_kosmos_marker_dir)/cut.$$"
  old() { perl -e "\$t = time - 600; utime \$t, \$t, shift" "$mf"; }
  age() { echo $(( $(date +%s) - $(perl -e "print((stat shift)[9])" "$mf") )); }   # review 3: perl, as GNU stat -f is not mtime
  old; step "== 1 =="; a1=$(age)
  # Review 2: polled, not timed (a loaded box can take seconds over a renewal); 60 s at most.
  old; a2=$(age); for _ in $(seq 1 300); do [ "$a2" -le 5 ] && break; sleep 0.2; a2=$(age); done
  rm -f "$mf"; _cut_marker_touch; [ -e "$mf" ] && c=created || c=none
  echo "$a1 $a2 $c" > "'"$T"'/arm12"
  cut_record_done 0
  kosmos_release_machine
'
read -r a1 a2 c12 < "$T/arm12" 2>/dev/null || true
[ -n "${a1:-}" ] && [ "$a1" -le 5 ] && pass "#12042 step() touches the cut's marker" || fail "#12042 step() left the marker ${a1:-?} s old"
[ -n "${a2:-}" ] && [ "$a2" -le 5 ] && pass "#12042 a renewal touches the cut's marker" || fail "#12042 the renewals left the marker ${a2:-?} s old"
[ "${c12:-}" = none ] && pass "#12042 CONTROL: touching creates no marker" || fail "#12042 touching created a marker (${c12:-?})"
rm -f "$CLAIM"

if [ "$fails" -eq 0 ]; then echo "test-cut-claim-renew-5134: all passed"; else echo "test-cut-claim-renew-5134: $fails failed"; fi
[ "$fails" -eq 0 ]
