#!/bin/bash
# kosmos#12042: an ordinary queue TAKE waits out a release cut whose machine claim has lapsed, and a run the cut itself
# started is never held back by its own cut.
#
# WHY: release.sh's step renewer ran out inside step 3+3b on every cut from 0.8.78 to 0.8.83 (the step took 9,311 to
# 9,643 s against 9,000 s of cover), so for 5 to 11 minutes the claim file was gone while release.sh ran. queued-heavy.sh
# honoured a live cut only before going BESIDE a holder; an ordinary take on a box with no claim did not ask, so a queued
# full suite could start beside the cut's own suite. _qh_clear now asks kosmos_refuse_if_cut_live, unless this run
# carries the cut's marker cookie and that marker's pid is alive (_qh_own_cut).
#
# Everything runs against a private marker dir and HOME inside this test's folder, with the cut probe as a seam
# (KOSMOS_CUT_PROBE), so no real cut is needed. Every wrapper run has a deadline, so a hang reads BAD, never a stuck job.
unset KOSMOS_MACHINE_CLAIM_COOKIE KOSMOS_LIGHT_SIDE_COOKIE KOSMOS_ANNOUNCED_RUN KOSMOS_QUEUE_CLASS KOSMOS_NO_WAIT \
  KOSMOS_WAIT_MAX_S KOSMOS_SIDE_AWARE KOSMOS_SIDE_CAPABLE KOSMOS_RUN_COOKIE_CUT 2>/dev/null
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(dirname "$HERE")"
REAL_QH="$HERE/queued-heavy.sh"
S=$(mktemp -d "${TMPDIR:-/tmp}/qhcutlapse-12042.XXXXXX") || exit 1
OTHER=""
cleanup() { [ -n "$OTHER" ] && { kill "$OTHER" 2>/dev/null; wait "$OTHER" 2>/dev/null; }; rm -rf "${S:?}"; }
trap cleanup EXIT
mkdir -p "$S/m" "$S/home" "$S/cwd" "$S/bin"
for t in yarn npm pnpm node npx; do printf '#!/bin/sh\necho "FAKE-%s $*"\n' "$t" > "$S/bin/$t"; chmod +x "$S/bin/$t"; done
export PATH="$S/bin:$PATH" HOME="$S/home" KOSMOS_RUN_MARKER_DIR="$S/m" QUEUED_HEAVY_LIB="$ROOT"
printf '#!/bin/sh\nexit 1\n' > "$S/quiet"; chmod +x "$S/quiet"
export KOSMOS_HARNESS_PROBE="$S/quiet" KOSMOS_BC_PROBE="$S/quiet" KOSMOS_SUITE_PROBE="$S/quiet" \
  KOSMOS_PW_PROBE="$S/quiet" KOSMOS_WAIT_EVERY_S=1 QUEUED_HEAVY_NEEDS_CALLER=0 QUEUED_HEAVY_ANNOUNCE=0 \
  KOSMOS_PREPUSH_MACHINE_LOCK="$S/no-prepush-lock"
cd "$S/cwd" || { echo "FAIL  tools/test-qh-cut-lapse-12042.sh: cannot enter $S/cwd"; exit 1; }
oks=0; bads=0
ok() { if eval "$2"; then echo "OK   $1"; oks=$((oks+1)); else echo "BAD  $1"; bads=$((bads+1)); printf '%s\n' "${o:-}" | tail -5 | sed 's/^/      | /'; fi; }
qh() { perl -e 'alarm(shift); exec @ARGV or die' 60 /bin/bash "$REAL_QH" "$@"; }

# A live process standing in for the cut: the probe names it as `bash tools/release.sh`, and its pid is the marker's.
perl -e 'select(undef, undef, undef, 600)' </dev/null >/dev/null 2>&1 & OTHER=$!
printf '#!/bin/sh\necho "%s bash tools/release.sh 9.9.9"\nexit 0\n' "$OTHER" > "$S/cutlive"; chmod +x "$S/cutlive"
COOKIE="$OTHER-$(date +%s)-4242"
printf '%s\n%s\n' "$COOKIE" "$(ps -ww -o command= -p "$OTHER")" > "$S/m/cut.$OTHER"

# 1. The defect: a live cut, no claim on the box, an ordinary run. It is held (KOSMOS_NO_WAIT=1 gives up at once) and
#    its command never runs. Before kosmos#12042 it ran.
rm -f "$S/ran"; o=$(KOSMOS_CUT_PROBE="$S/cutlive" KOSMOS_NO_WAIT=1 qh "plain run" touch "$S/ran" 2>&1); rc=$?
ok "an ordinary run is held by a live cut with no claim (rc=$rc), and says a cut runs" '[ "$rc" != 0 ] && [ ! -e "$S/ran" ] && printf "%s" "$o" | grep -qi "cut"'
[ -e "$S/m/machine-claim" ] && echo "BAD  the held run left a machine claim" && bads=$((bads+1))

# 2. The cut's own run: it carries the cut's cookie and the marker's pid is alive, so its own cut does not hold it.
rm -f "$S/ran"; o=$(KOSMOS_CUT_PROBE="$S/cutlive" KOSMOS_RUN_COOKIE_CUT="$COOKIE" KOSMOS_NO_WAIT=1 qh "the cut's suite" touch "$S/ran" 2>&1); rc=$?
ok "a run the cut started goes (rc=$rc)" '[ "$rc" = 0 ] && [ -e "$S/ran" ]'

# 3. A cookie that names no live marker (a stale export) is not enough: another cookie, then a dead pid.
rm -f "$S/ran"; o=$(KOSMOS_CUT_PROBE="$S/cutlive" KOSMOS_RUN_COOKIE_CUT="not-the-cut" KOSMOS_NO_WAIT=1 qh "stale cookie" touch "$S/ran" 2>&1); rc=$?
ok "a cookie that is not the live cut's is held (rc=$rc)" '[ "$rc" != 0 ] && [ ! -e "$S/ran" ]'
perl -e 'exit 0' & DEAD=$!; wait "$DEAD" 2>/dev/null
printf '%s\n%s\n' "dead-cookie" "bash tools/release.sh 9.9.9" > "$S/m/cut.$DEAD"
rm -f "$S/ran"; o=$(KOSMOS_CUT_PROBE="$S/cutlive" KOSMOS_RUN_COOKIE_CUT="dead-cookie" KOSMOS_NO_WAIT=1 qh "dead marker" touch "$S/ran" 2>&1); rc=$?
ok "a cookie whose marker pid is gone is held (rc=$rc)" '[ "$rc" != 0 ] && [ ! -e "$S/ran" ]'
rm -f "$S/m/cut.$DEAD"

# 4. CONTROL: with no cut live, the same ordinary run goes, so the refusal in 1 was the cut. The marker goes too: the
#    guard's marker arm sees a live marked cut by itself, whatever the probe says.
rm -f "$S/m/cut.$OTHER"
rm -f "$S/ran"; o=$(KOSMOS_CUT_PROBE="$S/quiet" KOSMOS_NO_WAIT=1 qh "plain run" touch "$S/ran" 2>&1); rc=$?
ok "CONTROL: with no cut live the ordinary run goes (rc=$rc)" '[ "$rc" = 0 ] && [ -e "$S/ran" ]'

# 5. And a held run goes once the cut ends (it waits; it does not give up): the cut probe turns quiet after 3 s.
printf '#!/bin/sh\n[ -e "%s/cut-on" ] && { echo "%s bash tools/release.sh 9.9.9"; exit 0; }\nexit 1\n' "$S" "$OTHER" > "$S/cutends"; chmod +x "$S/cutends"
touch "$S/cut-on"; ( sleep 3; rm -f "$S/cut-on" ) &
rm -f "$S/ran"; t0=$(date +%s); o=$(KOSMOS_CUT_PROBE="$S/cutends" qh "waiting run" touch "$S/ran" 2>&1); rc=$?; t1=$(date +%s)
ok "a waiting run starts after the cut ends, not before (rc=$rc, waited $((t1 - t0)) s)" '[ "$rc" = 0 ] && [ -e "$S/ran" ] && [ $((t1 - t0)) -ge 2 ]'

echo "test-qh-cut-lapse-12042: $oks ok, $bads bad"
[ "$bads" -eq 0 ]
