#!/bin/bash
# kosmos#10865: the queue's drain, so the shared lib checkout ($HOME/work/kosmos-bc-main-4610) can move to origin/main
# on a busy Mac. Its own file: tools/test-queued-heavy-4977.sh was already close to its 900 s watchdog. Same fixture as
# that file's #5923 arms: a repo whose origin/main changed cut-guard.sh, checked out detached one commit behind, under a
# HOME in this test's own temp dir; QH_TEST_PS / QH_TEST_CWD stand in for ps and lsof, so a real waiter on this box
# cannot sway an arm. Every run of the wrapper has KOSMOS_RUN_MARKER_DIR inside this test's dir and a perl deadline.
# Processes this test starts are stopped by pid (never a pattern).
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/.." && pwd)"
REAL_QH="$HERE/queued-heavy.sh"
S=$(mktemp -d "/tmp/test-qh-libdrain-10865.XXXXXXXXXX"); mkdir -p "$S/tmp"   # a literal /tmp, as test-queued-heavy-4977.sh says why
export TMPDIR=$S/tmp
BG=""
trap 'for p in $BG; do kill "$p" 2>/dev/null; done; [ -n "${WD:-}" ] && kill "$WD" 2>/dev/null; rm -rf "${S:?}"' EXIT
trap 'exit 124' TERM
# The file's own bound: it stops itself at QH_FILE_DEADLINE (default 600 s) rather than hang a suite.
me=$$; ( trap - EXIT TERM; sleep "${QH_FILE_DEADLINE:-600}" </dev/null >/dev/null 2>&1
  case "$(ps -o command= -p "$me" 2>/dev/null)" in *test-queued-heavy-libdrain-10865*) echo "FAIL  tools/test-queued-heavy-libdrain-10865.sh: still running after ${QH_FILE_DEADLINE:-600}s, stopped"; kill -TERM "$me" 2>/dev/null ;; esac ) & WD=$!
# Every run below passes QH_TEST_NO_ANCESTOR=1 (this file may itself run inside a queued-heavy.sh turn, which a join
# would find above it and so never drain), except the two parent arms, which start detached (double fork, so their
# parent chain ends at launchd whatever runs this file).
# The queue's own settings from the shell that runs this must not change the outcome (as test-queued-heavy-4977.sh).
KOSMOS_WAIT_CONTROL_VARS="$(bash -c '. "$1" && printf %s "${KOSMOS_WAIT_CONTROL_VARS:-}"' _ "$HERE/lib/cut-guard.sh")"
unset $KOSMOS_WAIT_CONTROL_VARS KOSMOS_SIDE_LANE KOSMOS_SIDE_MAX_LOAD KOSMOS_SIDE_MIN_HOLD_S KOSMOS_LIGHT_SIDE_COOKIE \
  KOSMOS_MACHINE_CLAIM_COOKIE KOSMOS_QUEUE_CLASS KOSMOS_QUEUE_STARVE_S KOSMOS_NO_WAIT KOSMOS_WAIT_MAX_S KOSMOS_SIDE_AWARE \
  KOSMOS_ANNOUNCED_RUN KOSMOS_IGNORE_MACHINE_CLAIM GITHUB_ACTIONS QUEUED_HEAVY_NEEDS_CALLER QUEUED_HEAVY_CAP_S QUEUED_HEAVY_LIB_DRAIN_S QUEUED_HEAVY_LIB_DRAIN_MAX_S QUEUED_HEAVY_LIB_DRAIN_POLL_S 2>/dev/null
export QUEUED_HEAVY_ANNOUNCE=0
QH_DEADLINE="${QH_DEADLINE:-120}"
oks=0; bads=0
ok() { if eval "$2"; then echo "OK   $1"; oks=$((oks+1)); else echo "BAD  $1"; bads=$((bads+1)); printf '%s\n' "${o:-}" | tail -6 | sed 's/^/      | /'; fi; }
until_true() { local end=$(( $(date +%s) + $1 )); while ! eval "$2"; do [ "$(date +%s)" -ge "$end" ] && return 1; sleep 0.3; done; return 0; }
GE="env -u GIT_DIR -u GIT_WORK_TREE -u GIT_INDEX_FILE -u GIT_COMMON_DIR"
qh_lib5923() {   # qh_lib5923 <home>: the fixture checkout under <home>/work/kosmos-bc-main-4610, one commit behind origin/main
  local d="$1/work/kosmos-bc-main-4610" c="-c user.name=t -c user.email=t@t -c commit.gpgsign=false"
  mkdir -p "$d/tools/lib" && $GE git -C "$d" init -q && cp "$ROOT"/tools/lib/*.sh "$d/tools/lib/"
  $GE git -C "$d" add -A && $GE git -C "$d" $c commit -qm old
  echo '# a later main' >> "$d/tools/lib/cut-guard.sh"; $GE git -C "$d" $c commit -qam new
  $GE git -C "$d" update-ref refs/remotes/origin/main HEAD && $GE git -C "$d" checkout -q --detach HEAD~1
}
run5923() {   # run5923 <name> [env assignments...]: the real wrapper with QUEUED_HEAVY_LIB unset and HOME=$S/l5923-<name>
  local n="$1"; shift; mkdir -p $S/ml5923-$n
  o=$(env -u QUEUED_HEAVY_LIB HOME=$S/l5923-$n KOSMOS_RUN_MARKER_DIR=$S/ml5923-$n QH_TEST_PS="cat $S/ps5923-$n" QH_TEST_CWD="cat $S/cwd5923" QH_TEST_NO_ANCESTOR=1 "$@" perl -e 'alarm(shift); exec @ARGV or die' "$QH_DEADLINE" /bin/bash "$REAL_QH" "lib-$n" touch $S/l5923-$n-ran 2>&1); rc=$?
}
lh5923() { $GE git -C $S/l5923-$1/work/kosmos-bc-main-4610 rev-parse HEAD; }
lm5923() { $GE git -C $S/l5923-$1/work/kosmos-bc-main-4610 rev-parse origin/main; }
printf 'p1\nn/\n' > $S/cwd5923
for n in capset gha tflip mkdead dy dr peer peerno peerbad cap term qref qtr light nowait anc ancsh stale; do qh_lib5923 $S/l5923-$n; printf '1 0 /sbin/launchd\n' > $S/ps5923-$n; done
sh -c 'exit 0' & DEADW10865=$!; wait $DEADW10865
mkdir -p $S/ml5923-mkdead && : > $S/ml5923-mkdead/suitewait.$DEADW10865 && : > $S/ml5923-mkdead/suitewait.$$.tmp.$$ && : > $S/ml5923-mkdead/suitewait.$DEADW10865.tmp.$DEADW10865
run5923 mkdead
ok "#10865: the marker of a waiter whose pid is gone does not block, nor does a half-written one whose writer is gone; a half-written one of a live writer does" '[ "$rc" = 0 ] && ! kill -0 $DEADW10865 2>/dev/null && [ "$(lh5923 mkdead)" != "$(lm5923 mkdead)" ] && [[ "$o" == *"not moved (a queue marker is present (suitewait.$$.tmp.$$))"* ]]'
rm -f $S/ml5923-mkdead/suitewait.$$.tmp.$$; run5923 mkdead
ok "#10865: ... and with only the dead writers' markers left, the lib moves" '[ "$rc" = 0 ] && [ "$(lh5923 mkdead)" = "$(lm5923 mkdead)" ] && [[ "$o" == *moved* ]]'
# #10865: the queue busy on every join. Under the drain bound the join goes on as before, its line naming the drift's
# age, and the drift's first sighting is kept in qh-libdrift.
printf '4242 1 /bin/bash /x/queued-heavy.sh --queued-args /tmp/queued-heavy-args.x\n' > $S/ps5923-dy
run5923 dy
ok "#10865: busy, drift under the bound: not moved, runs, the line gives the age and the bound, qh-libdrift written, no error for its first sighting" '[ "$rc" = 0 ] && [[ "$o" != *"No such file"* ]] && [ -e $S/l5923-dy-ran ] && [ "$(lh5923 dy)" != "$(lm5923 dy)" ] && [[ "$o" == *"not moved (another queued-heavy.sh is live (pid 4242)); it has differed for 0 min, and past 30 min joins wait outside the queue"* ]] && [ "$(wc -w < $S/ml5923-dy/qh-libdrift | tr -d " ")" = 2 ]'
DY_T=$(awk '{print $2}' $S/ml5923-dy/qh-libdrift)
read -r DY_K _ < $S/ml5923-dy/qh-libdrift; echo "$DY_K $((DY_T - 120))" > $S/ml5923-dy/qh-libdrift; run5923 dy
ok "#10865: a later busy join keeps the first sighting (2 min old here), so the age grows" '[ "$rc" = 0 ] && [[ "$o" == *"it has differed for 2 min"* ]] && [ "$(awk "{print \$2}" $S/ml5923-dy/qh-libdrift)" = "$((DY_T - 120))" ]'
echo "otherkey $((DY_T - 120))" > $S/ml5923-dy/qh-libdrift; run5923 dy
ok "#10865 CONTROL: a sighting of another lib state (key) restarts the clock" '[ "$rc" = 0 ] && [[ "$o" == *"it has differed for 0 min"* ]] && [ "$(awk "{print \$1}" $S/ml5923-dy/qh-libdrift)" = "$DY_K" ]'
key10865() { local d=$S/l5923-$1/work/kosmos-bc-main-4610 f k=""; for f in cut-guard.sh process-fixture.sh; do k="${k:+$k,}$($GE git -C $d rev-parse HEAD:tools/lib/$f | cut -c1-12)"; done; printf '%s' "$k"; }
# Past the bound (0 here) the join drains: it waits outside the queue, registered, its command not run and the lib not
# moved while the old run is listed; once that run is gone from the process list it moves the lib and runs.
printf '4242 1 /bin/bash /x/queued-heavy.sh --queued-args /tmp/queued-heavy-args.x\n' > $S/ps5923-dr; DR_OLD=$(lh5923 dr)
( run5923 dr QUEUED_HEAVY_LIB_DRAIN_S=0 QUEUED_HEAVY_LIB_DRAIN_POLL_S=1; printf '%s\n' "$o" > $S/dr10865.out; echo "$rc" > $S/dr10865.rc ) &
DRR10865=$!; BG="$BG $DRR10865"
until_true 30 'ls $S/ml5923-dr/qh-drain.* >/dev/null 2>&1'; dr_in=$?
sleep 3   # three polls while the old run is listed
if [ "$dr_in" = 0 ] && [ ! -e $S/l5923-dr-ran ] && [ "$(lh5923 dr)" = "$DR_OLD" ]; then dr_held=held; else dr_held="in=$dr_in ran=$([ -e $S/l5923-dr-ran ] && echo y)"; fi
o=$(KOSMOS_RUN_MARKER_DIR=$S/ml5923-dr HOME=$S/l5923-dr perl -e 'alarm(shift); exec @ARGV or die' 30 /bin/bash "$REAL_QH" --status 2>&1); rc=$?
ok "#10865: --status counts a run waiting outside the queue, and exits 1" '[ "$rc" = 1 ] && [[ "$o" == *"1 waiting outside it for the lib to move"* ]]'
printf '1 0 /sbin/launchd\n' > $S/ps5923-dr
wait $DRR10865; o="$(cat $S/dr10865.out)"
ok "#10865: drift past the bound: waits outside the queue while the old run lives, then moves the lib and runs; registration and qh-libdrift gone, said once" '[ "$dr_held" = held ] && [ "$(cat $S/dr10865.rc)" = 0 ] && [ -e $S/l5923-dr-ran ] && [ "$(lh5923 dr)" = "$(lm5923 dr)" ] && ! ls $S/ml5923-dr/qh-drain.* >/dev/null 2>&1 && [ ! -e $S/ml5923-dr/qh-libdrift ] && [ "$(grep -c "waits OUTSIDE the queue" $S/dr10865.out)" = 1 ] && [[ "$o" == *moved* ]]'
# A run draining is not "another queued-heavy.sh" for the next joiner: its registration names its pid and start time.
# A real process stands in for it (listed as a queued-heavy.sh by the fake ps), and so does a subshell of it (ppid).
perl -e 'select(undef, undef, undef, 600)' & PEER10865=$!; BG="$BG $PEER10865"   # #6710: a bounded wait, killed by pid below
for n in peer peerno peerbad; do printf '%s 1 /bin/bash /x/queued-heavy.sh --queued-args /tmp/queued-heavy-args.p\n%s %s /bin/bash /x/queued-heavy.sh --queued-args /tmp/queued-heavy-args.p\n' $PEER10865 77001 $PEER10865 > $S/ps5923-$n; mkdir -p $S/ml5923-$n; done
PEER_ST=$(TZ=UTC LC_ALL=C ps -o lstart= -p $PEER10865 | tr -s ' ' | sed 's/^ //; s/ $//')
[ -r /proc/$PEER10865/stat ] && PEER_ST=$(sed 's/.*) //' /proc/$PEER10865/stat | awk '{print "t" $20}')
echo "$PEER_ST" > $S/ml5923-peer/qh-drain.$PEER10865; echo "Mon Jan  1 00:00:00 2001" > $S/ml5923-peerbad/qh-drain.$PEER10865
run5923 peer
ok "#10865: a joiner draining (valid qh-drain.<pid>), and its subshell, do not block the move" '[ "$rc" = 0 ] && [ -n "$PEER_ST" ] && [ "$(lh5923 peer)" = "$(lm5923 peer)" ] && [[ "$o" == *moved* ]]'
run5923 peerno
ok "#10865 CONTROL: the same process with no registration blocks it" '[ "$rc" = 0 ] && [ "$(lh5923 peerno)" != "$(lm5923 peerno)" ] && [[ "$o" == *"another queued-heavy.sh is live (pid $PEER10865)"* ]]'
run5923 peerbad
ok "#10865 CONTROL: a registration whose start time is not that process's (a reused pid) blocks it too" '[ "$rc" = 0 ] && [ "$(lh5923 peerbad)" != "$(lm5923 peerbad)" ] && [[ "$o" == *"another queued-heavy.sh is live (pid $PEER10865)"* ]]'
kill $PEER10865 2>/dev/null; wait $PEER10865 2>/dev/null
# A TERM while draining ends the run at once (143), its registration removed and its command not run.
printf '4242 1 /bin/bash /x/queued-heavy.sh --queued-args /tmp/queued-heavy-args.x\n' > $S/ps5923-term
( run5923 term QUEUED_HEAVY_LIB_DRAIN_S=0 QUEUED_HEAVY_LIB_DRAIN_POLL_S=30; echo "$rc" > $S/term10865.rc ) &
TRR10865=$!; BG="$BG $TRR10865"
until_true 30 'ls $S/ml5923-term/qh-drain.* >/dev/null 2>&1'
TERMPID10865="$(ls $S/ml5923-term/ 2>/dev/null | sed -n 's/^qh-drain\.//p' | head -1)"
T0_10865=$(date +%s)
[ -n "$TERMPID10865" ] && [ "$(ps -o ppid= -p "$TERMPID10865" 2>/dev/null | tr -d ' ')" != "" ] && kill -TERM "$TERMPID10865" 2>/dev/null
wait $TRR10865; T_10865=$(( $(date +%s) - T0_10865 ))
ok "#10865: a TERM while draining exits 143 within seconds (${T_10865} s), registration removed, command not run" '[ -n "$TERMPID10865" ] && [ "$(cat $S/term10865.rc)" = 143 ] && [ "$T_10865" -lt 15 ] && ! ls $S/ml5923-term/qh-drain.* >/dev/null 2>&1 && [ ! -e $S/l5923-term-ran ]'
# The queue busy AND another reason not to move (a process inside the checkout): no drain, since an empty queue could
# not end in a move; the drift clock starts again, so the next busy join does not drain either.
printf '4242 1 /bin/bash /x/queued-heavy.sh --queued-args /tmp/queued-heavy-args.x\n' > $S/ps5923-qref
printf 'p1\nn/\np4247\nn%s/tools\n' "$(cd $S/l5923-qref/work/kosmos-bc-main-4610 && pwd -P)" > $S/cwd5923-qref
mkdir -p $S/ml5923-qref; echo "$(key10865 qref) $(( $(date +%s) - 3600 ))" > $S/ml5923-qref/qh-libdrift; QREF_K=$(key10865 qref)
run5923 qref QH_TEST_CWD="cat $S/cwd5923-qref"
ok "#10865: busy plus a process inside the checkout: does not drain, runs, names the other reason, restarts the drift clock" '[ -n "$QREF_K" ] && [ "$rc" = 0 ] && [ -e $S/l5923-qref-ran ] && [[ "$o" != *"waits OUTSIDE"* ]] && [[ "$o" == *"not moved (a process is working inside it (pid 4247))"* ]] && [ "$(awk "{print \$2}" $S/ml5923-qref/qh-libdrift)" -ge "$(( $(date +%s) - 60 ))" ]'
run5923 qref
ok "#10865: ... and the next join, busy only, finds the drift young and does not drain" '[ "$rc" = 0 ] && [[ "$o" != *"waits OUTSIDE"* ]] && [[ "$o" == *"it has differed for 0 min"* ]]'
# A failed probe (working directories) on a busy join: no drain, and the drift clock is NOT restarted (a lasting reason
# would restart it; a probe that failed once must not end every drain on the Mac).
printf '4242 1 /bin/bash /x/queued-heavy.sh --queued-args /tmp/queued-heavy-args.x\n' > $S/ps5923-qtr
mkdir -p $S/ml5923-qtr; QTR_T=$(( $(date +%s) - 3600 )); echo "$(key10865 qtr) $QTR_T" > $S/ml5923-qtr/qh-libdrift
run5923 qtr QH_TEST_CWD=false
ok "#10865: busy plus a failed working-directory probe: does not drain, runs, the drift clock keeps its first sighting" '[ "$rc" = 0 ] && [ -e $S/l5923-qtr-ran ] && [[ "$o" != *"waits OUTSIDE"* ]] && [[ "$o" == *"not moved (could not list working directories)"* ]] && [ "$(awk "{print \$2}" $S/ml5923-qtr/qh-libdrift)" = "$QTR_T" ]'
# A light run past the bound drains like any other (a stream of side turns would keep the queue busy for good).
printf '4242 1 /bin/bash /x/queued-heavy.sh --queued-args /tmp/queued-heavy-args.x\n' > $S/ps5923-light; mkdir -p $S/ml5923-light
o=$(env -u QUEUED_HEAVY_LIB HOME=$S/l5923-light KOSMOS_RUN_MARKER_DIR=$S/ml5923-light QH_TEST_PS="cat $S/ps5923-light" QH_TEST_CWD="cat $S/cwd5923" QH_TEST_NO_ANCESTOR=1 QUEUED_HEAVY_LIB_DRAIN_S=0 QUEUED_HEAVY_LIB_DRAIN_MAX_S=2 QUEUED_HEAVY_LIB_DRAIN_POLL_S=1 perl -e 'alarm(shift); exec @ARGV or die' "$QH_DEADLINE" /bin/bash "$REAL_QH" --light "lib-light" touch $S/l5923-light-ran 2>&1); rc=$?
ok "#10865: a light run past the bound waits outside the queue too (here to its 2 s cap), then runs" '[ "$rc" = 0 ] && [ -e $S/l5923-light-ran ] && [[ "$o" == *"waits OUTSIDE"* ]] && [[ "$o" == *"never did"* ]]'
# Runs that cannot wait for the queue to empty never drain: one asked not to wait, and one with a queued-heavy.sh above
# it (it would wait on its own parent's turn, as tools/pre-pr.sh runs it). Control: a caller's sh -c naming the script.
printf '4242 1 /bin/bash /x/queued-heavy.sh --queued-args /tmp/queued-heavy-args.x\n' | tee $S/ps5923-nowait $S/ps5923-anc > $S/ps5923-ancsh
run5923 nowait QUEUED_HEAVY_LIB_DRAIN_S=0 KOSMOS_NO_WAIT=1
ok "#10865: KOSMOS_NO_WAIT past the bound does not drain, and says why" '[ "$rc" = 0 ] && [ -e $S/l5923-nowait-ran ] && [[ "$o" != *"waits OUTSIDE"* ]] && [[ "$o" == *"this run does not wait for the lib to move (it was asked not to wait)"* ]]'
# A caller that bounds its own wait (kosmos-relay's CI step sets QUEUED_HEAVY_CAP_S=900) or is watched (GitHub Actions)
# never drains: the drain would run ahead of that clock, and a CI job would reach its own limit outside the queue.
printf '4242 1 /bin/bash /x/queued-heavy.sh --queued-args /tmp/queued-heavy-args.x\n' | tee $S/ps5923-capset > $S/ps5923-gha
run5923 capset QUEUED_HEAVY_LIB_DRAIN_S=0 QUEUED_HEAVY_CAP_S=900 KOSMOS_IGNORE_MACHINE_CLAIM=
ok "#10865: QUEUED_HEAVY_CAP_S past the bound does not drain, runs, and says why" '[ "$rc" = 0 ] && [ -e $S/l5923-capset-ran ] && [[ "$o" != *"waits OUTSIDE"* ]] && [[ "$o" == *"(its caller bounds its wait)"* ]]'
run5923 gha QUEUED_HEAVY_LIB_DRAIN_S=0 GITHUB_ACTIONS=true
ok "#10865: under GitHub Actions (caller watched) past the bound: no drain, runs, says why" '[ "$rc" = 0 ] && [ -e $S/l5923-gha-ran ] && [[ "$o" != *"waits OUTSIDE"* ]] && [[ "$o" == *"(its caller is watched)"* ]]'
mkdir -p $S/anc10865 $S/ml5923-anc $S/ml5923-ancsh; printf '#!/bin/bash\n"$@"\n' > $S/anc10865/queued-heavy.sh
# Detached, a run is no longer inside the suite that runs this file (CI's run-tests.sh), so the wrapper's suite check
# would read that suite as another one and wait for it to end; these arms test the parent walk, so a quiet suite probe.
printf '#!/bin/sh\nexit 0\n' > $S/sprobe-quiet10865; chmod +x $S/sprobe-quiet10865
detached10865() {   # detached10865 <name> <command...>: runs it with launchd as its grandparent; output in $o, rc in $rc
  local n="$1"; shift; rm -f $S/det-$n.out $S/det-$n.rc
  ( ( "$@" > $S/det-$n.out 2>&1; echo $? > $S/det-$n.rc ) & )
  until_true "$QH_DEADLINE" '[ -s $S/det-'"$n"'.rc ]'; o="$(cat $S/det-$n.out 2>/dev/null)"; rc="$(cat $S/det-$n.rc 2>/dev/null)"
}
detached10865 anc env -u QUEUED_HEAVY_LIB KOSMOS_SUITE_PROBE=$S/sprobe-quiet10865 HOME=$S/l5923-anc KOSMOS_RUN_MARKER_DIR=$S/ml5923-anc QH_TEST_PS="cat $S/ps5923-anc" QH_TEST_CWD="cat $S/cwd5923" QUEUED_HEAVY_LIB_DRAIN_S=0 perl -e 'alarm(shift); exec @ARGV or die' "$QH_DEADLINE" /bin/bash $S/anc10865/queued-heavy.sh /bin/bash "$REAL_QH" "lib-anc" touch $S/l5923-anc-ran
ok "#10865: a run with a queued-heavy.sh above it does not drain, runs, and names that parent" '[ "$rc" = 0 ] && [ -e $S/l5923-anc-ran ] && [[ "$o" != *"waits OUTSIDE"* ]] && [[ "$o" == *"a queued-heavy.sh runs above it (pid "* ]]'
detached10865 ancsh env -u QUEUED_HEAVY_LIB KOSMOS_SUITE_PROBE=$S/sprobe-quiet10865 HOME=$S/l5923-ancsh KOSMOS_RUN_MARKER_DIR=$S/ml5923-ancsh QH_TEST_PS="cat $S/ps5923-ancsh" QH_TEST_CWD="cat $S/cwd5923" QUEUED_HEAVY_LIB_DRAIN_S=0 QUEUED_HEAVY_LIB_DRAIN_MAX_S=2 QUEUED_HEAVY_LIB_DRAIN_POLL_S=1 perl -e 'alarm(shift); exec @ARGV or die' "$QH_DEADLINE" /bin/sh -c "/bin/bash $REAL_QH lib-ancsh touch $S/l5923-ancsh-ran; true"
ok "#10865 CONTROL: a caller's sh -c naming queued-heavy.sh is not a parent run: that join drains" '[ "$rc" = 0 ] && [ -e $S/l5923-ancsh-ran ] && [[ "$o" == *"waits OUTSIDE"* ]] && [[ "$o" != *"runs above it"* ]]'
# A parent whose path holds a space splits into words; it is still found by its re-exec's internal flag.
qh_lib5923 $S/l5923-ancsp; cp $S/ps5923-anc $S/ps5923-ancsp; mkdir -p "$S/sp ace" $S/ml5923-ancsp
printf '#!/bin/bash\nshift 2\n"$@"\n' > "$S/sp ace/queued-heavy.sh"
detached10865 ancsp env -u QUEUED_HEAVY_LIB KOSMOS_SUITE_PROBE=$S/sprobe-quiet10865 HOME=$S/l5923-ancsp KOSMOS_RUN_MARKER_DIR=$S/ml5923-ancsp QH_TEST_PS="cat $S/ps5923-ancsp" QH_TEST_CWD="cat $S/cwd5923" QUEUED_HEAVY_LIB_DRAIN_S=0 perl -e 'alarm(shift); exec @ARGV or die' "$QH_DEADLINE" /bin/bash "$S/sp ace/queued-heavy.sh" "--queued""-args" /x/args /bin/bash "$REAL_QH" "lib-ancsp" touch $S/l5923-ancsp-ran
ok "#10865: a queued-heavy.sh parent whose path holds a space is found too: no drain" '[ "$rc" = 0 ] && [ -e $S/l5923-ancsp-ran ] && [[ "$o" != *"waits OUTSIDE"* ]] && [[ "$o" == *"a queued-heavy.sh runs above it (pid "* ]]'
# A claim the lib reads as none does not block the move: a holder gone, an expiry passed, too few fields, a
# non-numeric expiry. A live one does.
mkdir -p $S/ml5923-stale; sh -c 'exit 0' & DEADC10865=$!; wait $DEADC10865
echo "c $DEADC10865 $(( $(date +%s) + 3600 )) host gone holder" > $S/ml5923-stale/machine-claim
echo "c $$ $(( $(date +%s) + 3600 ))" > $S/ml5923-stale/light-side-claim
run5923 stale KOSMOS_IGNORE_MACHINE_CLAIM=1
ok "#10865 CONTROL: a live light-side claim blocks the move (the dead machine claim beside it does not decide it)" '[ "$(lh5923 stale)" != "$(lm5923 stale)" ] && [[ "$o" == *"not moved (a queue marker is present (light-side-claim))"* ]]'
echo "c $$ $(( $(date +%s) - 10 ))" > $S/ml5923-stale/light-side-claim; echo "c $DEADC10865 $(( $(date +%s) + 3600 )) host gone holder" > $S/ml5923-stale/machine-claim
run5923 stale KOSMOS_IGNORE_MACHINE_CLAIM=1
ok "#10865: a machine claim whose holder is gone and a light-side claim whose expiry passed do not block: moved" '[ "$(lh5923 stale)" = "$(lm5923 stale)" ] && [[ "$o" == *moved* ]]'
for v in short expired nonnum; do qh_lib5923 $S/l5923-st$v; printf '1 0 /sbin/launchd\n' > $S/ps5923-st$v; mkdir -p $S/ml5923-st$v; done
echo "c $$ $(( $(date +%s) + 3600 )) host" > $S/ml5923-stshort/machine-claim   # four fields: the lib reads no claim
echo "c $$ $(( $(date +%s) - 10 )) host old claim" > $S/ml5923-stexpired/machine-claim
echo "c $$ soon host odd claim" > $S/ml5923-stnonnum/machine-claim
st_moved=""; for v in short expired nonnum; do run5923 st$v KOSMOS_IGNORE_MACHINE_CLAIM=1; [ "$(lh5923 st$v)" = "$(lm5923 st$v)" ] && st_moved="$st_moved $v"; done
ok "#10865: a machine claim of four fields, one expired and one with a non-numeric expiry (all live holders) do not block: each moved (moved:$st_moved)" '[ "$st_moved" = " short expired nonnum" ]'
# Already draining, one poll's working-directory probe fails: the run keeps draining (it does not join on the old lib),
# and once the old run is gone it moves the lib. The probe stand-in answers on calls 1 and 3+, fails on call 2.
printf '4242 1 /bin/bash /x/queued-heavy.sh --queued-args /tmp/queued-heavy-args.x\n' > $S/ps5923-tflip
printf '#!/bin/sh\nn=$(cat %s/tflip.n 2>/dev/null || echo 0); n=$((n + 1)); echo $n > %s/tflip.n\n[ "$n" = 2 ] && exit 1\nprintf "p1\\nn/\\n"\n[ "$n" -ge 3 ] && printf "1 0 /sbin/launchd\\n" > %s/ps5923-tflip\nexit 0\n' "$S" "$S" "$S" > $S/tflip.sh; chmod +x $S/tflip.sh
run5923 tflip QUEUED_HEAVY_LIB_DRAIN_S=0 QUEUED_HEAVY_LIB_DRAIN_POLL_S=1 QH_TEST_CWD="$S/tflip.sh"
ok "#10865: a failed probe while draining polls again (no join on the old lib), then the lib moves and the run runs" '[ "$rc" = 0 ] && [ -e $S/l5923-tflip-ran ] && [ "$(cat $S/tflip.n)" -ge 3 ] && [[ "$o" == *"waits OUTSIDE"* ]] && [[ "$o" != *"could not list working directories), so this run joins"* ]] && [ "$(lh5923 tflip)" = "$(lm5923 tflip)" ]'
# The cap: a queue that never empties. The drain gives up at QUEUED_HEAVY_LIB_DRAIN_MAX_S, restarts the drift clock, and
# the run joins on the old lib.
printf '4242 1 /bin/bash /x/queued-heavy.sh --queued-args /tmp/queued-heavy-args.x\n' > $S/ps5923-cap
mkdir -p $S/ml5923-cap; echo "$(key10865 cap) $(( $(date +%s) - 3600 ))" > $S/ml5923-cap/qh-libdrift   # the right key, an hour old: only the cap path can bring it to now
run5923 cap QUEUED_HEAVY_LIB_DRAIN_S=60 QUEUED_HEAVY_LIB_DRAIN_MAX_S=2 QUEUED_HEAVY_LIB_DRAIN_POLL_S=1
CAP_T=$(awk '{print $2}' $S/ml5923-cap/qh-libdrift 2>/dev/null)
ok "#10865: a drain that never empties gives up at its cap, says so, marks this lib state given up and runs on the old lib" '[ "$rc" = 0 ] && [ -e $S/l5923-cap-ran ] && [ "$(lh5923 cap)" != "$(lm5923 cap)" ] && [[ "$o" == *"waits OUTSIDE the queue"* ]] && [[ "$o" == *"no join waits for this lib state again"* ]] && ! ls $S/ml5923-cap/qh-drain.* >/dev/null 2>&1 && [ "$(awk "{print \$3}" $S/ml5923-cap/qh-libdrift)" = gaveup ]'
run5923 cap QUEUED_HEAVY_LIB_DRAIN_S=60 QUEUED_HEAVY_LIB_DRAIN_MAX_S=2 QUEUED_HEAVY_LIB_DRAIN_POLL_S=1
ok "#10865: after a give-up the next busy join (drift past the bound) does not drain again for the same lib state, and says so" '[ "$rc" = 0 ] && [[ "$o" != *"waits OUTSIDE"* ]] && [[ "$o" == *"already reached its cap, so joins no longer wait for it"* ]] && [ "$(awk "{print \$2}" $S/ml5923-cap/qh-libdrift)" = "$CAP_T" ]'
# A new queue merge (origin/main's queue files change) clears the give-up: that lib state gets its own drain clock.
dcap10865=$S/l5923-cap/work/kosmos-bc-main-4610
# a real change to a queue file on the newer main: a tree with cut-guard.sh edited, built without touching the checkout
cgb10865=$(printf '# a newer main\n' | cat "$dcap10865/tools/lib/cut-guard.sh" - | $GE git -C $dcap10865 hash-object -w --stdin)
$GE git -C $dcap10865 read-tree --index-output=$S/cap.idx refs/remotes/origin/main 2>/dev/null
GIT_INDEX_FILE=$S/cap.idx git -C $dcap10865 update-index --cacheinfo 100644,$cgb10865,tools/lib/cut-guard.sh
ntree10865=$(GIT_INDEX_FILE=$S/cap.idx git -C $dcap10865 write-tree)
ncommit10865=$($GE git -C $dcap10865 -c user.name=t -c user.email=t@t -c commit.gpgsign=false commit-tree -p refs/remotes/origin/main -m newer $ntree10865)
$GE git -C $dcap10865 update-ref refs/remotes/origin/main $ncommit10865
run5923 cap QUEUED_HEAVY_LIB_DRAIN_S=60 QUEUED_HEAVY_LIB_DRAIN_MAX_S=2 QUEUED_HEAVY_LIB_DRAIN_POLL_S=1
ok "#10865: a new origin/main (a later queue merge) clears the give-up: the clock starts again for it" '[ -n "$ncommit10865" ] && [ "$rc" = 0 ] && [[ "$o" == *"it has differed for 0 min"* ]] && [ -z "$(awk "{print \$3}" $S/ml5923-cap/qh-libdrift)" ]'
EXPECTED=28
echo "queued-heavy-libdrain-10865: $oks OK, $bads BAD (expected $EXPECTED OK)"
[ "$bads" = 0 ] && [ "$oks" = "$EXPECTED" ] || { echo "FAIL  tools/test-queued-heavy-libdrain-10865.sh"; exit 1; }
echo "PASS  tools/test-queued-heavy-libdrain-10865.sh"
