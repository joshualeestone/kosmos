#!/bin/bash
# kosmos#12042: an ordinary queue TAKE waits out a release cut whose machine claim has lapsed, while the cut still
# renews, and a run the cut itself started is never held back by its own cut.
#
# WHY: release.sh's step renewer ran out inside step 3+3b on every cut from 0.8.78 to 0.8.83 (the step took 9,311 to
# 9,643 s against 9,000 s of cover), so for 5 to 11 minutes the claim file was gone while release.sh ran. queued-heavy.sh
# honoured a live cut only before going BESIDE a holder; an ordinary take on a box with no claim did not ask, so a queued
# full suite could start beside the cut's own suite. _qh_clear now asks _qh_cut_fresh: a cut marker that is not this
# run's own (by cookie), whose pid still runs the recorded command, touched within one claim length plus a margin
# (release.sh touches it at each step and renewal, so a step that outruns its renewals is still covered, and a hung cut
# frees the queue a bounded time after its last renewal).
#
# Everything runs against a private marker dir and HOME inside this test's folder, with a stand-in process for the cut,
# so no real cut is needed and a real one is never seen. Every wrapper run has a deadline, so a hang reads BAD.
unset KOSMOS_MACHINE_CLAIM_COOKIE KOSMOS_LIGHT_SIDE_COOKIE KOSMOS_ANNOUNCED_RUN KOSMOS_QUEUE_CLASS KOSMOS_NO_WAIT \
  KOSMOS_WAIT_MAX_S KOSMOS_SIDE_AWARE KOSMOS_SIDE_CAPABLE KOSMOS_RUN_COOKIE_CUT QUEUED_HEAVY_CLAIM_MIN \
  KOSMOS_MACHINE_CLAIM_MINUTES KOSMOS_CUT_FRESH_MARGIN_MIN KOSMOS_IGNORE_MACHINE_CLAIM 2>/dev/null
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(dirname "$HERE")"
REAL_QH="$HERE/queued-heavy.sh"
S=$(mktemp -d "${TMPDIR:-/tmp}/qhcutlapse-12042.XXXXXX") || exit 1
OTHER=""; ENDER=""
cleanup() {
  [ -n "$ENDER" ] && { kill "$ENDER" 2>/dev/null; wait "$ENDER" 2>/dev/null; }
  [ -n "$OTHER" ] && { kill "$OTHER" 2>/dev/null; wait "$OTHER" 2>/dev/null; }
  rm -rf "${S:?}"
}
trap cleanup EXIT
mkdir -p "$S/m" "$S/home" "$S/cwd" "$S/bin"
for t in yarn npm pnpm node npx; do printf '#!/bin/sh\necho "FAKE-%s $*"\n' "$t" > "$S/bin/$t"; chmod +x "$S/bin/$t"; done
export PATH="$S/bin:$PATH" HOME="$S/home" KOSMOS_RUN_MARKER_DIR="$S/m" QUEUED_HEAVY_LIB="$ROOT" KOSMOS_DISK_MIN_GB=0
printf '#!/bin/sh\nexit 1\n' > "$S/quiet"; chmod +x "$S/quiet"
export KOSMOS_HARNESS_PROBE="$S/quiet" KOSMOS_BC_PROBE="$S/quiet" KOSMOS_SUITE_PROBE="$S/quiet" KOSMOS_CUT_PROBE="$S/quiet" \
  KOSMOS_PW_PROBE="$S/quiet" KOSMOS_WAIT_EVERY_S=1 QUEUED_HEAVY_NEEDS_CALLER=0 QUEUED_HEAVY_ANNOUNCE=0 \
  KOSMOS_PREPUSH_MACHINE_LOCK="$S/no-prepush-lock"
cd "$S/cwd" || { echo "FAIL  tools/test-qh-cut-lapse-12042.sh: cannot enter $S/cwd"; exit 1; }
oks=0; bads=0
ok() { if eval "$2"; then echo "OK   $1"; oks=$((oks+1)); else echo "BAD  $1"; bads=$((bads+1)); printf '%s\n' "${o:-}" | tail -5 | sed 's/^/      | /'; fi; }
qh() { perl -e 'alarm(shift); exec @ARGV or die' 60 /bin/bash "$REAL_QH" "$@"; }
age() { perl -e '$t = time - shift; utime $t, $t, shift' "$1" "$2"; }   # <seconds ago> <file>: set its mtime

# A live process standing in for the cut, and its marker as kosmos_mark_run writes it (cookie, then its command).
perl -e 'select(undef, undef, undef, 600)' </dev/null >/dev/null 2>&1 & OTHER=$!
COOKIE="$OTHER-$(date +%s)-4242"
mark() { printf '%s\n%s\n' "$COOKIE" "$(ps -ww -o command= -p "$OTHER")" > "$S/m/cut.$OTHER"; }
mark

# 1. The defect: a renewing cut, no claim on the box, an ordinary run. It is held (KOSMOS_NO_WAIT=1 gives up at once),
#    its command never runs and it leaves no claim. Before kosmos#12042 it ran.
rm -f "$S/ran"; o=$(KOSMOS_NO_WAIT=1 qh "plain run" touch "$S/ran" 2>&1); rc=$?
ok "an ordinary run is held by a renewing cut with no claim (rc=$rc), and says so" '[ "$rc" != 0 ] && [ ! -e "$S/ran" ] && grep -qF "a release cut is running on this Mac (pid $OTHER)" <<<"$o"'
# 1b. The claim's own override passes this hold too, as the claim's refusal says (review 2).
rm -f "$S/ran"; o=$(KOSMOS_IGNORE_MACHINE_CLAIM=1 KOSMOS_NO_WAIT=1 qh "override" touch "$S/ran" 2>&1); rc=$?
ok "KOSMOS_IGNORE_MACHINE_CLAIM=1 runs anyway (rc=$rc)" '[ "$rc" = 0 ] && [ -e "$S/ran" ]'
rm -f "$S/m/machine-claim"

# 2. The cut's own run carries its cookie, so its own cut does not hold it.
rm -f "$S/ran"; o=$(KOSMOS_RUN_COOKIE_CUT="$COOKIE" KOSMOS_NO_WAIT=1 qh "the cut's suite" touch "$S/ran" 2>&1); rc=$?
ok "a run the cut started goes (rc=$rc)" '[ "$rc" = 0 ] && [ -e "$S/ran" ]'

# 3. Another cookie (a stale export, or a dead cut's) is not the live cut's, so it is held.
rm -f "$S/ran"; o=$(KOSMOS_RUN_COOKIE_CUT="not-the-cut" KOSMOS_NO_WAIT=1 qh "stale cookie" touch "$S/ran" 2>&1); rc=$?
ok "a cookie that is not the live cut's is held (rc=$rc)" '[ "$rc" != 0 ] && [ ! -e "$S/ran" ]'

# 4. The bound, with a one-minute claim and a one-minute margin (two minutes in all): a cut last renewed 90 s ago, past
#    its claim (the card's case: a step that outran its renewals), still holds the queue; one last renewed 150 s ago (a
#    hung step whose renewer gave up) does not. The CONTROL is the 90 s arm: without the margin it would not hold.
age 90 "$S/m/cut.$OTHER"
rm -f "$S/ran"; o=$(KOSMOS_MACHINE_CLAIM_MINUTES=1 KOSMOS_CUT_FRESH_MARGIN_MIN=1 KOSMOS_NO_WAIT=1 qh "plain run" touch "$S/ran" 2>&1); rc=$?
ok "a cut renewed 90 s ago, past its one-minute claim, still holds (rc=$rc)" '[ "$rc" != 0 ] && [ ! -e "$S/ran" ]'
age 150 "$S/m/cut.$OTHER"
rm -f "$S/ran"; o=$(KOSMOS_MACHINE_CLAIM_MINUTES=1 KOSMOS_CUT_FRESH_MARGIN_MIN=1 KOSMOS_NO_WAIT=1 qh "plain run" touch "$S/ran" 2>&1); rc=$?
ok "a cut not renewed for 150 s no longer holds a two-minute window (rc=$rc)" '[ "$rc" = 0 ] && [ -e "$S/ran" ]'
rm -f "$S/m/machine-claim"; mark

# 5. A marker whose pid now runs another command (a recycled pid) is no cut.
printf '%s\n%s\n' "$COOKIE" "bash tools/release.sh 9.9.9" > "$S/m/cut.$OTHER"
rm -f "$S/ran"; o=$(KOSMOS_NO_WAIT=1 qh "plain run" touch "$S/ran" 2>&1); rc=$?
ok "a marker whose pid runs another command does not hold (rc=$rc)" '[ "$rc" = 0 ] && [ -e "$S/ran" ]'
rm -f "$S/m/machine-claim"

# 6. CONTROL: with no marker the same run goes. And the process name is not asked: a cut probe that names a live
#    release.sh (as a real cut would show from inside the cut's own suite) holds nothing without a marker here.
rm -f "$S/m/cut.$OTHER"
printf '#!/bin/sh\necho "%s bash tools/release.sh 9.9.9"\nexit 0\n' "$OTHER" > "$S/cutlive"; chmod +x "$S/cutlive"
rm -f "$S/ran"; o=$(KOSMOS_CUT_PROBE="$S/cutlive" KOSMOS_NO_WAIT=1 qh "plain run" touch "$S/ran" 2>&1); rc=$?
ok "CONTROL: with no cut marker the run goes, even with release.sh named live (rc=$rc)" '[ "$rc" = 0 ] && [ -e "$S/ran" ]'
rm -f "$S/m/machine-claim"

# 7. A held run goes once the cut ends (it waits; it does not give up): the marker goes after 3 s.
mark; ( perl -e 'select(undef, undef, undef, 3)'; rm -f "$S/m/cut.$OTHER" ) & ENDER=$!
rm -f "$S/ran"; t0=$(date +%s); o=$(qh "waiting run" touch "$S/ran" 2>&1); rc=$?; t1=$(date +%s)
ok "a waiting run starts after the cut ends, not before (rc=$rc, waited $((t1 - t0)) s)" '[ "$rc" = 0 ] && [ -e "$S/ran" ] && [ $((t1 - t0)) -ge 2 ]'

# 8. A step-8 rerun (release-step8-rerun.sh) marks itself a cut; its step() touches that marker, so it holds the queue
#    the same bounded way (review 3). Its step() is lifted from the script and run against a marker 10 minutes old.
S8="$(awk '/^step\(\) \{/{f=1} f{print} f&&/^\}/{exit}' "$HERE/release-step8-rerun.sh")"
o=$(bash -c '. "$1/lib/cut-guard.sh"; eval "$2"; f="$(_kosmos_marker_dir)/cut.$$"; printf "c\nx\n" > "$f"
  perl -e "\$t = time - 600; utime \$t, \$t, shift" "$f"; step "== 8r. x ==" >/dev/null
  echo $(( $(date +%s) - $(perl -e "print((stat shift)[9])" "$f") )); rm -f "$f"' _ "$HERE" "$S8" 2>&1)
ok "a step-8 rerun's step() touches its cut marker (age after: ${o:-?} s)" '[ -n "$S8" ] && [ "${o:-999}" -le 5 ] 2>/dev/null'

echo "test-qh-cut-lapse-12042: $oks ok, $bads bad"
[ "$bads" -eq 0 ]
