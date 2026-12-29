#!/bin/bash
# kosmos#10628: an announced cut or promote holds ordinary queue runs behind it, and `queued-heavy.sh --where` says
# where a run is. Everything runs against a private marker dir and HOME inside this test's folder, so nothing here can
# reach the marker dir every agent on the Mac shares. Every wrapper run has a deadline, so a hang reads BAD, never a
# stuck job.
unset KOSMOS_MACHINE_CLAIM_COOKIE KOSMOS_LIGHT_SIDE_COOKIE KOSMOS_ANNOUNCED_RUN KOSMOS_QUEUE_CLASS KOSMOS_NO_WAIT \
  KOSMOS_WAIT_MAX_S KOSMOS_SIDE_AWARE KOSMOS_SIDE_CAPABLE 2>/dev/null
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(dirname "$HERE")"
REAL_QH="$HERE/queued-heavy.sh"; LIB="$HERE/lib/cut-guard.sh"
S=$(mktemp -d "${TMPDIR:-/tmp}/relhold-10628.XXXXXX") || exit 1
KIDS=""
# Kill each background arm's whole tree (review 1: its perl/queued-heavy children outlive a KILL of the subshell alone).
killtree() { local c; for c in $(pgrep -P "$1" 2>/dev/null); do killtree "$c"; done; kill -KILL "$1" 2>/dev/null; }
cleanup() { for p in $KIDS; do killtree "$p"; done; rm -rf "${S:?}"; }
trap cleanup EXIT
mkdir -p "$S/m" "$S/home" "$S/cwd" "$S/bin"
for t in yarn npm pnpm node npx; do printf '#!/bin/sh\necho "FAKE-%s $*"\n' "$t" > "$S/bin/$t"; chmod +x "$S/bin/$t"; done
export PATH="$S/bin:$PATH" HOME="$S/home" KOSMOS_RUN_MARKER_DIR="$S/m" QUEUED_HEAVY_LIB="$ROOT"
printf '#!/bin/sh\nexit 1\n' > "$S/quiet"; chmod +x "$S/quiet"
export KOSMOS_CUT_PROBE="$S/quiet" KOSMOS_HARNESS_PROBE="$S/quiet" KOSMOS_BC_PROBE="$S/quiet" KOSMOS_SUITE_PROBE="$S/quiet" \
  KOSMOS_PW_PROBE="$S/quiet" KOSMOS_WAIT_EVERY_S=1 QUEUED_HEAVY_NEEDS_CALLER=0 QUEUED_HEAVY_ANNOUNCE=0 \
  KOSMOS_PREPUSH_MACHINE_LOCK="$S/no-prepush-lock"
cd "$S/cwd" || { echo "FAIL  tools/test-relhold-10628.sh: cannot enter $S/cwd"; exit 1; }
oks=0; bads=0
ok() { if eval "$2"; then echo "OK   $1"; oks=$((oks+1)); else echo "BAD  $1"; bads=$((bads+1)); printf '%s\n' "${o:-}" | tail -5 | sed 's/^/      | /'; fi; }
qh() { perl -e 'alarm(shift); exec @ARGV or die' 120 /bin/bash "$REAL_QH" "$@"; }
AF="$S/m/release-announce"
# lib <code>: runs <code> in a fresh bash with this tree's lib loaded (KOSMOS_ANNOUNCED_RUN as the caller sets it).
lib() { bash -c '. "$1" || exit 99; shift; eval "$1"' _ "$LIB" "$1"; }

# 1. No announcement: the check passes.
o=$(lib 'kosmos_refuse_if_release_announced "t1" 2>&1'); rc=$?
ok "with no announcement the hold passes (rc=$rc)" '[ "$rc" = 0 ] && [ -z "$o" ]'

# 2. --announce writes it; the hold then refuses a plain run and names the label and the way to end it.
o=$(qh --announce "promote 9.9.9" 2>&1); rc=$?
ok "--announce exits 0 and says so, 50 min by default (rc=$rc)" '[ "$rc" = 0 ] && printf "%s" "$o" | grep -q "announced \"promote 9.9.9\" for 50 min"'
ok "the file has the label and two epochs, 50 min apart, and no lock is left" '[ "$(sed -n 1p "$AF")" = "promote 9.9.9" ] && [ "$(sed -n "\$=" "$AF")" = 3 ] && [ $(( $(sed -n 3p "$AF") - $(sed -n 2p "$AF") )) = 3000 ] && [ ! -e "$AF.lock" ]'
o=$(lib 'kosmos_refuse_if_release_announced "t2" 2>&1'); rc=$?  # pipe-status-ok
ok "a plain run is held while it is live (rc=$rc)" '[ "$rc" = 1 ]'
ok "the hold names the label, keeping its place, and who ends it" 'printf "%s" "$o" | grep -q "\"promote 9.9.9\" is announced" && printf "%s" "$o" | grep -q "keeps its place" && printf "%s" "$o" | grep -q "the owner of \"promote 9.9.9\" ends"'
ok "the hold says the clock time it expires at, with its zone" 'printf "%s" "$o" | grep -Eq "expires at [0-9]{2}:[0-9]{2} [A-Z+0-9-]+ \(in [0-9]+ min\)"'
# 3. The announced run's own processes are not held; another label in the env is.
o=$(KOSMOS_ANNOUNCED_RUN="promote 9.9.9" lib 'kosmos_refuse_if_release_announced "t3" 2>&1'); rc=$?  # pipe-status-ok
ok "KOSMOS_ANNOUNCED_RUN equal to the label passes (rc=$rc)" '[ "$rc" = 0 ]'
o=$(KOSMOS_ANNOUNCED_RUN="promote 9.9.8" lib 'kosmos_refuse_if_release_announced "t3b" 2>&1'); rc=$?
ok "KOSMOS_ANNOUNCED_RUN naming another label is held (rc=$rc)" '[ "$rc" = 1 ]'

# 3b. A run holding the live machine claim (a cut's own step) is not held; the same process without the claim is.
o=$(lib 'kosmos_claim_machine >/dev/null 2>&1 || exit 98; kosmos_refuse_if_release_announced "t3c" 2>&1; echo "rc=$?"; kosmos_release_machine >/dev/null 2>&1')
ok "the machine-claim holder passes while announced" 'printf "%s" "$o" | grep -q "^rc=0"'
o=$(lib 'kosmos_refuse_if_release_announced "t3d" 2>&1; echo "rc=$?"')  # pipe-status-ok
ok "CONTROL: the same check without the claim is held" 'printf "%s" "$o" | grep -q "^rc=1"'
# 3c. A lock left by a dead announcer is taken over; one held by a live process makes --announce wait, then refuse.
printf '%s\n' 999999 > "$AF.lock"
o=$(qh --announce "promote 9.9.9" 2>&1); rc=$?
ok "a lock whose pid is gone is taken over (rc=$rc)" '[ "$rc" = 0 ] && [ ! -e "$AF.lock" ]'
printf '%s\n' "$$" > "$AF.lock"
o=$(QUEUED_HEAVY_ANNOUNCE_LOCK_TRIES=3 qh --announce "promote 9.9.9" 2>&1); rc=$?
ok "a lock held by a live process refuses with exit 5 and is left alone (rc=$rc)" '[ "$rc" = 5 ] && [ "$(cat "$AF.lock")" = "$$" ] && printf "%s" "$o" | grep -q "held by a live process"'
rm -f "$AF.lock"

# 3d. --announce warns when the lib queued runs load does not know announcements (an old checkout), and not otherwise.
o=$(qh --announce "promote 9.9.9" 2>&1)
ok "no warning when QUEUED_HEAVY_LIB knows announcements" 'printf "%s" "$o" | grep -q "announced \"promote 9.9.9\"" && ! printf "%s" "$o" | grep -q WARNING'
mkdir -p "$S/oldlib/tools/lib" && printf '%s\n' '# an old lib' > "$S/oldlib/tools/lib/cut-guard.sh"
o=$(QUEUED_HEAVY_LIB="$S/oldlib" qh --announce "promote 9.9.9" 2>&1)
ok "a warning naming the old lib when it does not" 'printf "%s" "$o" | grep -q "WARNING: $S/oldlib/tools/lib/cut-guard.sh does not know announcements"'

# 4. A second label is refused while the first is live (exit 6, names it); the same label extends it.
o=$(qh --announce "cut 9.9.10" 2>&1); rc=$?
ok "a second label is refused with exit 6 and names the live one (rc=$rc)" '[ "$rc" = 6 ] && printf "%s" "$o" | grep -q "\"promote 9.9.9\" is announced" && [ "$(sed -n 1p "$AF")" = "promote 9.9.9" ]'
o=$(qh --announce "promote 9.9.9" --for 30 2>&1); rc=$?  # pipe-status-ok
ok "the same label is extended (rc=$rc)" '[ "$rc" = 0 ] && printf "%s" "$o" | grep -q "(extended)" && [ $(( $(sed -n 3p "$AF") - $(sed -n 2p "$AF") )) = 1800 ]'

# 5. --announce-end: the wrong label is refused and changes nothing; the right one removes it and the hold lifts.
o=$(qh --announce-end "cut 9.9.10" 2>&1); rc=$?
ok "--announce-end with another label exits 1 and leaves it (rc=$rc)" '[ "$rc" = 1 ] && [ -f "$AF" ] && printf "%s" "$o" | grep -q "\"promote 9.9.9\" is live"'
o=$(qh --announce-end "promote 9.9.9" 2>&1); rc=$?  # pipe-status-ok
ok "--announce-end with its label removes it (rc=$rc)" '[ "$rc" = 0 ] && [ ! -e "$AF" ]'
o=$(lib 'kosmos_refuse_if_release_announced "t5" 2>&1'); rc=$?
ok "after it ends the hold passes (rc=$rc)" '[ "$rc" = 0 ]'

# 6. An expired or malformed announcement holds nothing, and a new label may replace an expired one.
now=$(date +%s); printf 'old cut\n%s\n%s\nx\n' $((now-7200)) $((now-60)) > "$AF"
o=$(lib 'kosmos_refuse_if_release_announced "t6" 2>&1'); rc=$?
ok "an expired announcement holds nothing (rc=$rc)" '[ "$rc" = 0 ]'
o=$(qh --announce "promote 9.9.11" --for 5 2>&1); rc=$?
ok "a new label replaces an expired one (rc=$rc)" '[ "$rc" = 0 ] && [ "$(sed -n 1p "$AF")" = "promote 9.9.11" ] && ! printf "%s" "$o" | grep -q extended'
printf 'bad\n%s\nsoon\nx\n' "$now" > "$AF"
o=$(lib 'kosmos_refuse_if_release_announced "t6b" 2>&1'); rc=$?  # pipe-status-ok
ok "a malformed expiry holds nothing (rc=$rc)" '[ "$rc" = 0 ]'
rm -f "$AF"

# 7. Usage errors exit 2 and write nothing.
for args in '--announce' '--announce ""' '--announce "x" --for' '--announce "x" --for abc' '--announce "x" --for 12345' '--announce "x" extra' '--announce-end' '--where' '--where "a" "b"' '--status x'; do
  o=$(eval "qh $args" 2>&1); rc=$?
  ok "usage: queued-heavy.sh $args exits 2 (rc=$rc)" '[ "$rc" = 2 ] && [ ! -e "$AF" ]'
done
o=$(qh --announce "$(printf 'two\nlines')" 2>&1); rc=$?
ok "a label with a newline is a usage error (rc=$rc)" '[ "$rc" = 2 ] && [ ! -e "$AF" ]'
o=$(qh --announce "x" --for 9999 2>&1); rc=$?
ok "--for is capped at 720 min (rc=$rc)" '[ "$rc" = 0 ] && [ $(( $(sed -n 3p "$AF") - $(sed -n 2p "$AF") )) = 43200 ]'
qh --announce-end "x" >/dev/null 2>&1

# 8. run-tests.sh's _rt_box_clear holds too (the function body as committed, lifted out and run).
RT="$(sed -n '/^_rt_box_clear() {/,/^}/p' "$ROOT/tools/run-tests.sh")"
ok "run-tests.sh has an _rt_box_clear to lift" '[ -n "$RT" ]'
qh --announce "promote rt" >/dev/null 2>&1
o=$(lib "_rt_suite_check=0; _rt_harness_check=0; $RT"'
_rt_box_clear 2>&1'); rc=$?
ok "_rt_box_clear is held by a live announcement (rc=$rc)" '[ "$rc" = 1 ] && printf "%s" "$o" | grep -q "this test run waits behind it"'
o=$(KOSMOS_ANNOUNCED_RUN="promote rt" lib "_rt_suite_check=0; _rt_harness_check=0; $RT"'
_rt_box_clear 2>&1'); rc=$?  # pipe-status-ok
ok "and passes the announced run (rc=$rc)" '[ "$rc" = 0 ]'
qh --announce-end "promote rt" >/dev/null 2>&1
o=$(lib "_rt_suite_check=0; _rt_harness_check=0; $RT"'
_rt_box_clear 2>&1'); rc=$?
ok "CONTROL: with no announcement _rt_box_clear passes (rc=$rc)" '[ "$rc" = 0 ]'

# 9. The light side lane is held too (kosmos_light_side_clear refuses before any of its load or holder checks).
qh --announce "promote side" >/dev/null 2>&1
o=$(KOSMOS_QUEUE_CLASS=light lib 'kosmos_light_side_clear "t9" 2>&1'); rc=$?
ok "a light run's side turn is refused while announced (rc=$rc)" '[ "$rc" = 1 ] && printf "%s" "$o" | grep -q "is announced"'
qh --announce-end "promote side" >/dev/null 2>&1

# 10. End to end through queued-heavy.sh: held with KOSMOS_NO_WAIT=1 (it says why and the command never runs), the
# announced run goes, and with nothing announced a plain run goes (the control that the first refusal was the hold).
qh --announce "promote e2e" >/dev/null 2>&1
rm -f "$S/ran"; o=$(KOSMOS_NO_WAIT=1 qh "plain run" touch "$S/ran" 2>&1); rc=$?
ok "queued-heavy.sh refuses a plain run while announced (rc=$rc), naming the announcement" '[ "$rc" != 0 ] && [ ! -e "$S/ran" ] && printf "%s" "$o" | grep -q "\"promote e2e\" is announced"'
rm -f "$S/ran"; o=$(KOSMOS_NO_WAIT=1 KOSMOS_ANNOUNCED_RUN="promote e2e" qh "the promote gate" touch "$S/ran" 2>&1); rc=$?  # pipe-status-ok
ok "the announced run's own queued step goes (rc=$rc)" '[ "$rc" = 0 ] && [ -e "$S/ran" ]'
qh --announce-end "promote e2e" >/dev/null 2>&1
rm -f "$S/ran"; o=$(KOSMOS_NO_WAIT=1 qh "plain run" touch "$S/ran" 2>&1); rc=$?
ok "CONTROL: with nothing announced the plain run goes (rc=$rc)" '[ "$rc" = 0 ] && [ -e "$S/ran" ]'

# 10b. Review 1's blocker: an ordinary waiter that joined BEFORE the announced run must not hold it. The announced run,
# with no KOSMOS_NO_WAIT, goes at once while the earlier waiter is still held; the waiter starts after the end.
qh --announce "promote order" >/dev/null 2>&1
rm -f "$S/w-ran" "$S/gate-ran"; ( qh "early waiter" touch "$S/w-ran" > "$S/early.out" 2>&1; echo "rc=$?" >> "$S/early.out" ) & KIDS="$KIDS $!"
for i in $(seq 1 40); do ls "$S/m"/suitewait.* >/dev/null 2>&1 && break; sleep 0.5; done
ok "the early waiter holds a queue place" 'ls "$S/m"/suitewait.* >/dev/null 2>&1'
o=$(KOSMOS_ANNOUNCED_RUN="promote order" KOSMOS_WAIT_MAX_S=60 qh "the promote gate" touch "$S/gate-ran" 2>&1); rc=$?
ok "the announced run goes ahead of the earlier held waiter (rc=$rc)" '[ "$rc" = 0 ] && [ -e "$S/gate-ran" ] && [ ! -e "$S/w-ran" ]'
qh --announce-end "promote order" >/dev/null 2>&1
for i in $(seq 1 40); do grep -q '^rc=' "$S/early.out" 2>/dev/null && break; sleep 0.5; done
ok "after the end the early waiter ran and ended 0" '[ -e "$S/w-ran" ] && grep -q "^rc=0" "$S/early.out"'

# 10c. Review 3's blocker: a run with a wait cap (relay CI sets one) does not go beside the announcement when its cap
# runs out; it waits past the cap and starts after the end. Control: with no announcement the same cap does not hold it.
qh --announce "promote cap" >/dev/null 2>&1
rm -f "$S/cap-ran"; ( QUEUED_HEAVY_CAP_S=2 KOSMOS_WAIT_EVERY_S=1 qh "capped run" touch "$S/cap-ran" > "$S/cap.out" 2>&1; echo "rc=$?" >> "$S/cap.out" ) & KIDS="$KIDS $!"
# Review 5: wait for the wrapper's own line saying its cap ran out under the announcement, not a fixed sleep (a loaded
# machine could still be starting it), then a little more for a beside start to have shown.
for i in $(seq 1 60); do grep -q "the cap (2s) ran out while a promote or cut is announced" "$S/cap.out" 2>/dev/null && break; sleep 0.5; done
ok "the capped run reached its cap under the announcement" 'grep -q "the cap (2s) ran out while a promote or cut is announced" "$S/cap.out"'
sleep 2
ok "a capped run is still held 4 s past its cap, not beside" '[ ! -e "$S/cap-ran" ] && ! grep -q "RUNNING BESIDE" "$S/cap.out"'
qh --announce-end "promote cap" >/dev/null 2>&1
for i in $(seq 1 40); do grep -q '^rc=' "$S/cap.out" 2>/dev/null && break; sleep 0.5; done
ok "after the end the capped run ran and ended 0" '[ -e "$S/cap-ran" ] && grep -q "^rc=0" "$S/cap.out"'

# 11. A held waiter keeps its place and starts once the announcement ends, with no withdraw.
qh --announce "promote wait" >/dev/null 2>&1
rm -f "$S/ran"; ( qh "held waiter" touch "$S/ran" > "$S/held.out" 2>&1; echo "rc=$?" >> "$S/held.out" ) & KIDS="$KIDS $!"
for i in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20; do ls "$S/m"/suitewait.* >/dev/null 2>&1 && break; sleep 0.5; done
sleep 2
ok "the waiter is held while announced (it has a queue place, the command has not run)" 'ls "$S/m"/suitewait.* >/dev/null 2>&1 && [ ! -e "$S/ran" ]'
# 12. --where on the held waiter: waiting, with its place, and the announcement named.
o=$(qh --where "held waiter" 2>&1); rc=$?
ok "--where finds the held waiter as waiting with 0 ahead (rc=$rc)" '[ "$rc" = 0 ] && printf "%s" "$o" | grep -q "\"held waiter\": waiting, 0 ahead of it"'
ok "--where names the live announcement" 'printf "%s" "$o" | grep -q "announced: \"promote wait\""'
# Review 2: asked from inside the announced run (its label inherited), the position is still the waiter's real one.
o=$(KOSMOS_ANNOUNCED_RUN="promote wait" qh --where "held waiter" 2>&1)
ok "--where from inside the announced run still reports the waiter's own place" 'printf "%s" "$o" | grep -q "\"held waiter\": waiting, 0 ahead of it"'
o=$(qh --where "no such run" 2>&1); rc=$?  # pipe-status-ok
ok "--where with no live run of that label exits 1 (rc=$rc)" '[ "$rc" = 1 ] && printf "%s" "$o" | grep -q "no live run with that label"'
# 12b. --status, the one check before acting (12-21 feedback): the announcement with its end time, and the waiter.
o=$(qh --status 2>&1); rc=$?  # pipe-status-ok
ok "--status while announced exits 1 (rc=$rc)" '[ "$rc" = 1 ]'
ok "--status names the announcement, its end time with zone, and minutes left" 'printf "%s" "$o" | grep -Eq "^announced: \"promote wait\" until [0-9]{2}:[0-9]{2} [A-Z+0-9-]+ \([0-9]+ min left"'
ok "--status counts the held waiter" 'printf "%s" "$o" | grep -q "^queue: 0 running, 1 waiting"'
ok "--status reads the box (the free line, nothing claims it)" 'printf "%s" "$o" | grep -qx "box: no release holds the machine right now."'
o=$(KOSMOS_ANNOUNCED_RUN="promote wait" qh --status 2>&1); rc=$?  # pipe-status-ok
ok "--status from inside the announced run still reports it (rc=$rc)" '[ "$rc" = 1 ] && printf "%s" "$o" | grep -q "^announced: \"promote wait\""'
qh --announce-end "promote wait" >/dev/null 2>&1
for i in $(seq 1 40); do [ -e "$S/ran" ] && grep -q '^rc=' "$S/held.out" 2>/dev/null && break; sleep 0.5; done
ok "after --announce-end the waiter ran and ended 0" '[ -e "$S/ran" ] && grep -q "^rc=0" "$S/held.out"'
o=$(qh --status 2>&1); rc=$?
ok "CONTROL: --status with nothing announced and the box free exits 0 (rc=$rc)" '[ "$rc" = 0 ] && printf "%s" "$o" | grep -qx "announced: nothing; ordinary runs go in their queue order" && printf "%s" "$o" | grep -q "^queue: 0 running, 0 waiting"'
o=$(qh --status extra 2>&1); rc=$?  # pipe-status-ok
ok "--status with an argument is usage, exit 2 (rc=$rc)" '[ "$rc" = 2 ]'
# Review 2: the announcement alone (no waiter, free box) exits 1; and with no lib it is still 1, never 3.
qh --announce "promote alone" >/dev/null 2>&1
o=$(qh --status 2>&1); rc=$?  # pipe-status-ok
ok "--status with only a live announcement exits 1 (rc=$rc)" '[ "$rc" = 1 ] && printf "%s" "$o" | grep -q "^queue: 0 running, 0 waiting" && printf "%s" "$o" | grep -qx "box: no release holds the machine right now."'
mkdir -p "$S/solo2/tools" "$S/nolib2"; cp "$REAL_QH" "$S/solo2/tools/queued-heavy.sh"
o=$(QUEUED_HEAVY_LIB="$S/nolib2" perl -e 'alarm(60); exec @ARGV or die' /bin/bash "$S/solo2/tools/queued-heavy.sh" --status 2>&1); rc=$?  # pipe-status-ok
ok "--status with no lib and a live announcement exits 1, not 3 (rc=$rc)" '[ "$rc" = 1 ] && printf "%s" "$o" | grep -q "^box: could not be read"'
qh --announce-end "promote alone" >/dev/null 2>&1
# Review 1: an expired or malformed announcement holds nothing (--status reads the file itself, not through the lib).
printf '%s\n%s\n%s\n' "promote old" "$(( $(date +%s) - 7200 ))" "$(( $(date +%s) - 60 ))" > "$AF"
o=$(qh --status 2>&1); rc=$?  # pipe-status-ok
ok "--status with an expired announcement exits 0 and names none (rc=$rc)" '[ "$rc" = 0 ] && printf "%s" "$o" | grep -qx "announced: nothing; ordinary runs go in their queue order"'
printf '%s\n%s\n%s\n' "promote bad" "1" "soon" > "$AF"
o=$(qh --status 2>&1); rc=$?  # pipe-status-ok
ok "--status with a malformed expiry exits 0 (rc=$rc)" '[ "$rc" = 0 ]'
rm -f "$AF"
# Review 1: a label whose pid is gone, or whose start time is empty, is not counted.
printf '%s\n%s\n%s\n' "dead one" waiting "Mon Jan  1 00:00:00 2001" > "$S/m/qh-label.999998"
printf '%s\n%s\n%s\n' "dead two" waiting "" > "$S/m/qh-label.999999"
o=$(qh --status 2>&1); rc=$?  # pipe-status-ok
ok "--status counts no dead label, the empty start time included (rc=$rc)" '[ "$rc" = 0 ] && printf "%s" "$o" | grep -q "^queue: 0 running, 0 waiting"'
rm -f "$S/m/qh-label.999998" "$S/m/qh-label.999999"
# Review 1: a release claim holding the box, with nothing announced, is a hold (read from inside the claimer, so its
# pid is live; a fresh process so the claimer's cookie is not inherited).
o=$(lib 'kosmos_claim_machine 5 >/dev/null 2>&1 || exit 98; KOSMOS_MACHINE_CLAIM_COOKIE= perl -e "alarm(60); exec @ARGV or die" /bin/bash "'"$REAL_QH"'" --status 2>&1; echo "rc=$?"; kosmos_release_machine >/dev/null 2>&1')
ok "--status with a release claim and nothing announced exits 1 and says so" 'printf "%s" "$o" | grep -q "^rc=1" && printf "%s" "$o" | grep -q "^box: the machine is reserved for a release"'
# A copy with no lib beside it and none at QUEUED_HEAVY_LIB cannot read the box: exit 3, never a false clear.
mkdir -p "$S/solo/tools" "$S/nolib"; cp "$REAL_QH" "$S/solo/tools/queued-heavy.sh"
o=$(QUEUED_HEAVY_LIB="$S/nolib" perl -e 'alarm(60); exec @ARGV or die' /bin/bash "$S/solo/tools/queued-heavy.sh" --status 2>&1); rc=$?
ok "--status with no lib exits 3 and says the box could not be read (rc=$rc)" '[ "$rc" = 3 ] && printf "%s" "$o" | grep -q "^box: could not be read"'

# 13. --where on a running run: a second label whose command blocks until released.
rm -f "$S/go"; ( qh "busy run" sh -c 'while [ ! -e "$1" ]; do sleep 0.3; done' _ "$S/go" > "$S/busy.out" 2>&1 ) & KIDS="$KIDS $!"
for i in $(seq 1 40); do grep -qs '^bg$' "$S/m"/qh-label.* && break; sleep 0.5; done
o=$(qh --where "busy run" 2>&1); rc=$?
ok "--where finds a running run as running (rc=$rc)" '[ "$rc" = 0 ] && printf "%s" "$o" | grep -q "\"busy run\": running (bg, pid"'
# Review 2: a run that outlived its claim (the renewer stops after its renewals) still holds: drop the claim file and
# --status still exits 1 on the running run alone. CONTROL first: with the claim, the box line holds it.
o=$(qh --status 2>&1); rc=$?  # pipe-status-ok
ok "--status with a queued run holding the box exits 1 (rc=$rc)" '[ "$rc" = 1 ] && printf "%s" "$o" | grep -q "^queue: 1 running" && printf "%s" "$o" | grep -q "^box: the machine is held by an ordinary queued turn" && [ -f "$S/m/machine-claim" ]'
mv "$S/m/machine-claim" "$S/m/machine-claim.aside" 2>/dev/null
o=$(qh --status 2>&1); rc=$?  # pipe-status-ok
ok "--status with a running run and no claim still exits 1 (rc=$rc)" '[ "$rc" = 1 ] && printf "%s" "$o" | grep -qx "box: no release holds the machine right now." && printf "%s" "$o" | grep -q "^queue: 1 running, 0 waiting"'
mv "$S/m/machine-claim.aside" "$S/m/machine-claim" 2>/dev/null
: > "$S/go"
# Review 1: wait until the busy run has left (its label file gone), so the next arm's wait cannot match it.
for i in $(seq 1 40); do grep -qsx 'busy run' "$S/m"/qh-label.* || break; sleep 0.5; done

# 14. Two waiters: the later one is told one run is ahead of it.
rm -f "$S/go2"; ( qh "first holder" sh -c 'while [ ! -e "$1" ]; do sleep 0.3; done' _ "$S/go2" >/dev/null 2>&1 ) & KIDS="$KIDS $!"
# Wait on THIS run's own label file being "bg" (review 1: any bg file could be an earlier arm's).
holder_bg() { local f; for f in "$S/m"/qh-label.*; do [ -e "$f" ] || continue; [ "$(sed -n 1p "$f")" = "first holder" ] && [ "$(sed -n 2p "$f")" = bg ] && return 0; done; return 1; }
for i in $(seq 1 40); do holder_bg && break; sleep 0.5; done
ok "the first holder holds the box" 'holder_bg'
o=$(qh --status 2>&1); rc=$?
ok "--status with an ordinary turn holding the box and nothing announced exits 1 (rc=$rc)" '[ "$rc" = 1 ] && printf "%s" "$o" | grep -q "^box: the machine is held by an ordinary queued turn" && printf "%s" "$o" | grep -q "^queue: 1 running, 0 waiting"'
# Review 5: each waiter starts only once the one before it has its queue marker (and a second has passed, since queue
# times are whole seconds), so their order cannot swap on a busy machine.
nmarks() { ls "$S/m"/suitewait.* 2>/dev/null | wc -l | tr -d ' '; }
( qh "waiter one" true >/dev/null 2>&1 ) & KIDS="$KIDS $!"
for i in $(seq 1 40); do [ "$(nmarks)" -ge 1 ] && break; sleep 0.5; done; sleep 1.2
( qh "waiter two" true >/dev/null 2>&1 ) & KIDS="$KIDS $!"
for i in $(seq 1 40); do [ "$(nmarks)" -ge 2 ] && break; sleep 0.5; done; sleep 1.2
# A light waiter, newest of the three, with no side turn: it ranks ahead of both heavy ones (#4609), so --where must read
# ITS class from ITS marker, not the asking process's (which has none and is heavy).
( KOSMOS_SIDE_LANE=0 qh --light "waiter light" true >/dev/null 2>&1 ) & KIDS="$KIDS $!"
for i in $(seq 1 40); do [ "$(ls "$S/m"/suitewait.* 2>/dev/null | wc -l | tr -d ' ')" -ge 3 ] && break; sleep 0.5; done
o=$(qh --where "waiter light" 2>&1)
ok "the light waiter, newest, has 0 ahead of it (its own class is read)" 'printf "%s" "$o" | grep -q "\"waiter light\": waiting, 0 ahead of it"'
o=$(qh --where "waiter one" 2>&1)
ok "the first heavy waiter has 1 ahead of it (the light one)" 'printf "%s" "$o" | grep -q "\"waiter one\": waiting, 1 ahead of it"'
o=$(qh --where "waiter two" 2>&1)
ok "the second heavy waiter has 2 ahead of it" 'printf "%s" "$o" | grep -q "\"waiter two\": waiting, 2 ahead of it"'
: > "$S/go2"
for i in $(seq 1 40); do ls "$S/m"/suitewait.* >/dev/null 2>&1 || break; sleep 0.5; done

# kosmos#10628 slice 2: an unknown --option is refused (exit 2) and never queued as "<what>" with a command after it.
o=$(qh --frobnicate "x" touch "$S/ran-unknown" 2>&1); rc=$?
ok "unknown --option: exit 2, nothing run" '[ "$rc" = 2 ] && [ ! -e "$S/ran-unknown" ] && printf "%s" "$o" | grep -q "unknown option --frobnicate"'
o=$(qh "--" touch "$S/ran-dashdash" 2>&1); rc=$?  # pipe-status-ok
ok "a bare -- is refused the same way" '[ "$rc" = 2 ] && [ ! -e "$S/ran-dashdash" ]'

echo "relhold-10628: $oks ok, $bads bad"
[ "$bads" = 0 ] && [ "$oks" -gt 0 ]
