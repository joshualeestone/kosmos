#!/bin/bash
# #4977: tools/queued-heavy.sh, the queue wrapper every heavy one-off on a fleet Mac runs through, pinned by a test that
# CI runs (it used to live only in ~/.cache, covered by a dry harness run by hand). Seeded from PigeonPete's #4911 dry
# harness (74 arms). Every run of the wrapper goes through a shim that REFUSES unless KOSMOS_RUN_MARKER_DIR is inside
# this test's own temp dir, or is unset with HOME this test's own $S/home (kosmos#9217: the guards then fall back to a
# private $HOME/.cache): a reviewer's sandbox once lost that variable and three copies waited in the real queue.
# (The six #5446 arms run a copy in a throwaway git repo or outside any repo instead, with the same two protections set
# by hand, an in-test KOSMOS_RUN_MARKER_DIR and the perl deadline, plus the probe stubs and fake PATH exported above.)
# Processes this test starts are stopped by exact match on a sleep length unique to this run (never a broad pattern).
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/.." && pwd)"
U=$((1000000 + $$ * 10))   # sleep lengths U+1..U+9 belong to this run alone: live pids are unique, so two copies differ by >= 10
REAL_QH="$HERE/queued-heavy.sh"
SELF="$HERE/$(basename "$0")"   # kosmos#9191: this file by an absolute path ($0 can be relative, and the file cds away)
# #4298 exception, same mechanism as test-light-side-4911: root $S in a literal /tmp, not ${TMPDIR}.
# In the suite TMPDIR is run-tests.sh's kt<digits> sandbox; rooting the wrapper tree inside it makes
# cut-guard/process-fixture's kt-sandbox cwd rule (_kosmos_path_in_kt_sandbox) misfire and hangs the
# side-turn poller past this file's 900s watchdog (measured: templated 918s exit 137 with 2 BADs vs a
# literal-/tmp 501s PASS, under the same kt-shaped TMPDIR). A literal /tmp escapes the sandbox rule as
# main's bare mktemp -d did by landing in the real root. /tmp is outside the leak guard's per-run-root
# scan; the EXIT trap below removes $S. bash runs the EXIT trap on a normal exit and on any catchable
# signal (measured), so only an uncatchable SIGKILL (the watchdog's second stage) or a signal arriving
# mid-trap can leave $S behind. The `trap 'exit 124' TERM` only sets the exit code for the watchdog's stop.
S=$(mktemp -d "/tmp/test-queued-heavy-4977.XXXXXXXXXX"); mkdir -p $S/m $S/tmp
export TMPDIR=$S/tmp   # review 2: the wrapper's own mktemp files stay inside this test's dir
BG=""   # every background wrapper this test starts, stopped by pid on exit
# Review 2: a pid in BG is stopped only while it still runs this test's shim or wrapper (a pid reused by another agent's
# process since is left alone), and the sleeps by KILL (two arms make them ignore TERM).
# Review 3: by PARENTAGE (a reused pid cannot be this shell's child unless this shell made it) and by THIS tree's path.
ours() { [ "$(ps -o ppid= -p "$1" 2>/dev/null | tr -d ' ')" = "$$" ] || return 1
  case "$(ps -o command= -p "$1" 2>/dev/null)" in *"$S/qh"*|*"$REAL_QH"*) return 0;; *) return 1;; esac; }
# kosmos#9191: this run's --queued-args waiters, wherever they were reparented: a wrapper killed mid-arm leaves its
# re-exec'd waiter alive with ppid 1, where BG and ours() cannot see it. Two kinds: one whose arguments file is in this
# run's $S (TMPDIR is $S/tmp, and the arms that set their own TMPDIR keep it under $S), matched byte-wise (LC_ALL=C);
# and one an arm lists in $S/own-waiters while it runs, because its arguments file is outside $S (the stale-TMPDIR arm,
# whose wrapper falls back to /tmp). Each kind is KILLed only when its command line has a waiter's shape: a bash running
# a script with --queued-args, or for a listed pid also the forms it has before its re-exec (perl about to run this
# tree's wrapper, or that wrapper with its first arguments, or the forked copy of this file before its exec), since a
# pid is listed only while its own arm runs, and is KILLed only while it is still this shell's own child (its parent
# is $$, as ours() checks), so a pid reused by anything else is never reached, whatever its command line.
# The list is a file so the watchdog, forked before any arm, reads it as it is now.
kill_waiters() { local p
  for p in $(LC_ALL=C pgrep -f -- "--queued-args $S/" 2>/dev/null); do case "$(ps -ww -o command= -p "$p" 2>/dev/null)" in "/bin/bash "*" --queued-args $S/"*) kill -KILL "$p" 2>/dev/null;; esac; done
  for p in $(cat "$S/own-waiters" 2>/dev/null); do [ "$(ps -o ppid= -p "$p" 2>/dev/null | tr -d ' ')" = "$$" ] || continue
    case "$(ps -ww -o command= -p "$p" 2>/dev/null)" in "/bin/bash $REAL_QH "*|"perl -e alarm"*" /bin/bash $REAL_QH "*|*test-queued-heavy-4977.sh*) kill -KILL "$p" 2>/dev/null;; esac; done; }
# own_waiter <pid> lists a pid for kill_waiters, unown_waiter <pid> takes it off again: an arm lists its waiter only
# while that arm runs (kill_waiters also accepts its pre-exec forms, which is safe only for a pid still its own), so
# every arm that lists one must unlist it when its wait returns. Only that pid's line goes; others stay. unown_waiter
# rewrites the file, which is safe because arms run one at a time and the watchdog only reads it.
own_waiter() { echo "$1" >> "$S/own-waiters"; }
unown_waiter() { { grep -vx -- "$1" "$S/own-waiters" 2>/dev/null || true; } > "$S/own-waiters.n" && mv "$S/own-waiters.n" "$S/own-waiters"; }
trap 'w=""; for p in $BG; do ours $p && kill $p 2>/dev/null && w="$w $p"; done; for p in $w; do reap $p 40; done; kill ${H:-} 2>/dev/null; wait ${H:-} 2>/dev/null; kill_waiters; for n in 1 2 3 4 5 6 7 8 9; do for p in $(pgrep -f "^sleep $((U+n))$"); do kill -KILL $p 2>/dev/null; done; done; rm -rf "${S:?}"; [ -n "${WD:-}" ] && { pkill -KILL -P $WD 2>/dev/null; kill -KILL $WD 2>/dev/null; }' EXIT   # #5331: every wait in this trap is bounded, and the watchdog goes last
# #5331: a whole-file deadline that outlives anything this file runs: past it the file stops itself and FAILS, so a hang
# in here can never hold the canary, a full validation or CI that runs it (one held Agent1s 1 h 43 min on 10-05).
QH_FILE_DEADLINE="${QH_FILE_DEADLINE:-900}"
trap 'exit 124' TERM
# It checks every 5 s that this file is still running (its pid, its own command line) and ends with it, so it never
# signals a pid reused after the file was killed from outside. A TERM reaches the file only between foreground commands;
# when one is hung, the KILL 15 s later stops the file's children, this run's waiters (kill_waiters) and sleeps, and then
# the file (its EXIT trap does not run then, so $S can be left behind: the limit).
( trap - EXIT TERM; me=$$; t0=$(date +%s); wd=$(exec sh -c 'echo $PPID')   # kosmos#9191: this watchdog's own pid ($$ is the file's here, and bash 3.2 has no BASHPID)
  alive() { case "$(ps -o command= -p "$me" 2>/dev/null)" in *test-queued-heavy-4977*) return 0;; *) return 1;; esac; }
  while [ $(( $(date +%s) - t0 )) -lt "$QH_FILE_DEADLINE" ]; do sleep 5 </dev/null >/dev/null 2>&1; alive || exit 0; done
  echo "FAIL  tools/test-queued-heavy-4977.sh: still running after ${QH_FILE_DEADLINE}s (#5331), stopped"
  kill -TERM "$me" 2>/dev/null; sleep 15; alive || exit 0
  # kosmos#9191: the file's children first, one by one, leaving out this watchdog (also its child), so the KILL of the
  # file below still runs (a `pkill -P` may match the watchdog itself where pkill does not leave out its caller's parent);
  # then this run's waiters; then its sleeps, last (the file itself is still alive then, but its children are gone, and
  # the TERM sent above makes it exit as soon as its foreground command does), then the file.
  for p in $(pgrep -P "$me" 2>/dev/null); do [ "$p" = "$wd" ] || kill -KILL "$p" 2>/dev/null; done
  kill_waiters; for n in 1 2 3 4 5 6 7 8 9; do for p in $(pgrep -f "^sleep $((U+n))$"); do kill -KILL $p 2>/dev/null; done; done
  kill -KILL "$me" 2>/dev/null ) & WD=$!
# Review 1: the queue's own settings from the shell that runs this must not change the outcome (as test-light-side-4911).
KOSMOS_WAIT_CONTROL_VARS="$(bash -c '. "$1" && printf %s "${KOSMOS_WAIT_CONTROL_VARS:-}"' _ "$HERE/lib/cut-guard.sh")"
unset $KOSMOS_WAIT_CONTROL_VARS KOSMOS_SIDE_LANE KOSMOS_SIDE_MAX_LOAD KOSMOS_SIDE_MIN_HOLD_S KOSMOS_LIGHT_SIDE_COOKIE \
  KOSMOS_MACHINE_CLAIM_COOKIE KOSMOS_QUEUE_CLASS KOSMOS_QUEUE_STARVE_S KOSMOS_NO_WAIT KOSMOS_WAIT_MAX_S KOSMOS_SIDE_AWARE \
  QUEUED_HEAVY_SIDE_MIN QUEUED_HEAVY_SIDE_POLL_S QUEUED_HEAVY_RENEW_SEC QUEUED_HEAVY_MAX_RENEWALS QUEUED_HEAVY_CLAIM_MIN QUEUED_HEAVY_STOP_GRACE_S \
  KOSMOS_CLAIM_KEEP_LABEL 2>/dev/null
QH_DEADLINE="${QH_DEADLINE:-240}"   # review 1: no wrapper run in this test outlives this; a hang reads BAD, never a stuck job
# The shim: the only way this test runs the wrapper.
cat > $S/qh <<SHIM
#!/bin/bash
# kosmos#9217: unset markers too, but only with this test's HOME: the guards then fall back to \$HOME/.cache, private
# here, so the default that unset markers choose can be tested.
ours=""
if [ -n "\${KOSMOS_RUN_MARKER_DIR:-}" ]; then case "\$KOSMOS_RUN_MARKER_DIR" in "$S"/*) ours=1 ;; esac
else case "\${HOME:-}" in "$S"/home) ours=1 ;; esac; fi
[ -n "\$ours" ] && exec perl -e 'alarm(shift); exec @ARGV or die' "$QH_DEADLINE" /bin/bash "$REAL_QH" "\$@"
echo "TEST-REFUSED: KOSMOS_RUN_MARKER_DIR (\${KOSMOS_RUN_MARKER_DIR:-unset}) is not this test's private dir, and HOME (\${HOME:-unset}) is not $S/home" >&2; exit 99
SHIM
chmod +x $S/qh
QH=$S/qh
# Fake package managers first on PATH: the test cases spell real `yarn test` commands, and none may ever reach the
# real suite (a stray one joined the real queue once, from an unquoted heredoc that built the harness).
REAL_NODE="$(command -v node)"   # kosmos#9246: the real one, before the stand-in below shadows it (the board-text arm needs it)
mkdir -p $S/bin; for t in yarn npm pnpm bun deno npm-run-all run-s run-p node npx; do printf '#!/bin/sh\necho "FAKE-%s $*"\n' "$t" > $S/bin/$t; chmod +x $S/bin/$t; done
export PATH="$S/bin:$PATH"
# kosmos#9217: no case here may announce to a real board; the arms that test the announcement turn it on, with a
# stand-in `kosmos` in $S/bin that records its arguments (and, when $S/kosmos-noisy exists, prints and fails).
export QUEUED_HEAVY_ANNOUNCE=0
printf '#!/bin/sh\nprintf "%%s\\n" "$*" >> "%s/kosmos-calls"\nprintf "%%s %%s\\n" "$(date +%%s)" "$*" >> "%s/kosmos-calls-t"\n[ -e "%s/kosmos-noisy" ] && { echo KOSMOS-STUB-OUT; echo KOSMOS-STUB-ERR >&2; exit 1; }\ni=0; while [ -e "%s/kosmos-slow" ] && [ $i -lt 150 ]; do perl -e "select(undef,undef,undef,0.2)"; i=$((i+1)); done\nexit 0\n' "$S" "$S" "$S" "$S" > $S/bin/kosmos; chmod +x $S/bin/kosmos
# The cases also spell real scripts by relative path (`bash tools/test-install.sh`): run from an empty dir, where no such
# path exists, so a refusal that ever lapsed could not start the real install harness.
mkdir -p $S/cwd && cd $S/cwd || { echo "FAIL  tools/test-queued-heavy-4977.sh: cannot enter $S/cwd"; exit 1; }
printf '#!/bin/sh\nexit 1\n' > $S/quiet; printf '#!/bin/sh\necho "2.0 10"\n' > $S/load; chmod +x $S/quiet $S/load
# The guards are this tree's own (tools/lib/cut-guard.sh beside this file), so the test pins the pair as committed.
export KOSMOS_RUN_MARKER_DIR=$S/m QUEUED_HEAVY_LIB=$ROOT KOSMOS_CUT_PROBE=$S/quiet KOSMOS_HARNESS_PROBE=$S/quiet \
  KOSMOS_BC_PROBE=$S/quiet KOSMOS_SUITE_PROBE=$S/quiet KOSMOS_PW_PROBE=$S/quiet KOSMOS_LOAD_PROBE=$S/load KOSMOS_WAIT_EVERY_S=1
# kosmos#10196: this file runs under GitHub Actions too, where a waiter watches its caller by default. Off for every
# case here but the #10196 arms, which set it themselves: several cases end a waiter's starter on purpose.
export QUEUED_HEAVY_NEEDS_CALLER=0
export KOSMOS_PREPUSH_MACHINE_LOCK=$S/no-prepush-lock   # kosmos#6756: never the real build lock, however this file is run
oks=0; bads=0
sleep $((U+9)) & H=$!; NOW=$(date +%s)   # the fake heavy holder: lives as long as this test (review 1: was a 15-min fuse)
hold() { printf '%s-%s-1 %s %s host queued run (not a cut): fake heavy\n' $H $((NOW-300)) $H $((NOW+1800)) > $S/m/machine-claim; }
ok() { if eval "$2"; then echo "OK   $1"; oks=$((oks+1)); else echo "BAD  $1"; bads=$((bads+1)); printf '%s\n' "${o:-}" | tail -"${OTAIL:-6}" | sed 's/^/      | /'; fi; }   # OTAIL: kosmos#6048, a longer tail for one arm
# until_true <seconds> <condition>: poll instead of a fixed sleep (review 1); returns 1 at the deadline.
until_true() { local end=$(( $(date +%s) + $1 )); while ! eval "$2"; do [ "$(date +%s)" -ge "$end" ] && return 1; sleep 0.3; done; return 0; }
gone() { ! pgrep -f "^sleep $1$" >/dev/null; }
# kosmos#9191: the --queued-args waiter descended from <pid> (an arm's own background job), or nothing. Picking "the
# oldest process running this path" (pgrep -o) took a waiter an earlier, killed run had left behind, and the arm then
# watched the wrong process. Walks at most 8 levels of children. [prefix]: the command line to find (the test arm below
# names a fake script, so no real queue scan on this Mac sees its stand-ins).
joiner_under() { local lv p kids="$1" want="${2:-/bin/bash $REAL_QH --queued-args }" next; for lv in 1 2 3 4 5 6 7 8; do next=""; for p in $kids; do case "$(ps -ww -o command= -p "$p" 2>/dev/null)" in "$want"*) echo "$p"; return 0;; esac; next="$next $(pgrep -P "$p" 2>/dev/null | tr '\n' ' ')"; done; kids="$next"; [ -n "${kids// /}" ] || return 1; done; return 1; }
# #5331: wait for a wrapper this file stopped, but never without a bound: 0 when it exited within $2 quarter-seconds,
# 1 (and KILLed, so nothing is left holding a claim) when it did not.
# kosmos#6048: REAP_HOW says which way it decided (notours: ps did not name this shell as the parent, which an empty ps
# answer also reads as; exited; killed) and REAP_RC the wrapper's exit status where wait got one, so a red can say.
# The stat is read once, trimmed. The notours branch waits only when the process is gone (kill -0 fails), which is bounded and gives a dead child's
# status (137 for a KILL); while it is alive it does not wait, since that wait would have no bound.
reap() { local p=$1 i=0 pp st; REAP_HOW=""; REAP_RC=""; while [ "$i" -lt "${2:-40}" ]; do pp="$(ps -o ppid= -p "$p" 2>/dev/null)"; pp="${pp// /}"; [ "$pp" = "$$" ] || { if kill -0 "$p" 2>/dev/null; then REAP_HOW="notours(ppid='$pp', alive)"; else wait "$p" 2>/dev/null; REAP_RC=$?; REAP_HOW="notours(ppid='$pp', gone)"; fi; return 0; }; st="$(ps -o stat= -p "$p" 2>/dev/null)"; st="${st// /}"; case "$st" in ''|Z*) wait "$p" 2>/dev/null; REAP_RC=$?; REAP_HOW="exited(stat='$st')"; return 0;; esac; sleep 0.25; i=$((i+1)); done; if ours "$p"; then kill -KILL "$p" 2>/dev/null; REAP_HOW=killed; else REAP_HOW="bound, not ours"; fi; wait "$p" 2>/dev/null; REAP_RC=$?; return 1; }
hold
o=$(/bin/bash $QH --light "a" sh -c 'cut -d" " -f4- $KOSMOS_RUN_MARKER_DIR/light-side-claim' 2>&1)
o2=$(cd /tmp && QUEUED_HEAVY_LIB=$QUEUED_HEAVY_LIB KOSMOS_RUN_MARKER_DIR=$S/mlab /bin/bash $QH "lab" sh -c 'cat $KOSMOS_RUN_MARKER_DIR/machine-claim; echo "CL=${KOSMOS_CLAIM_LABEL:-unset}"' 2>&1)
o4=$(cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/mrel QUEUED_HEAVY_RENEW_SEC=1 /bin/bash $QH "rel" bash -c '. "$1"; V=0.9.99 kosmos_claim_machine 30; sleep 3; cat $KOSMOS_RUN_MARKER_DIR/machine-claim' _ "$QUEUED_HEAVY_LIB/tools/lib/cut-guard.sh" 2>&1)
# Review 12: a queued-heavy run nested inside a main turn runs under it and leaves the outer claim in place.
o5=$(cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/mnest /bin/bash $QH "outer" bash -c "/bin/bash $QH inner true; [ -e $S/mnest/machine-claim ] && echo OUTER-CLAIM-KEPT || echo OUTER-CLAIM-GONE" 2>&1)
ok "a nested run leaves the outer turn's claim in place" '[[ "$o5" == *"inside the turn that already holds the box"* && "$o5" == *OUTER-CLAIM-KEPT* ]]'
o6=$(cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/mstale KOSMOS_MACHINE_CLAIM_COOKIE=stale-cookie /bin/bash $QH "stale" true 2>&1)
ok "an inherited cookie whose claim is gone takes an ordinary turn" '[[ "$o6" == *"TURN: running stale"* && "$o6" == *"END rc=0"* ]]'
ok "a cut that relabels its turn's claim keeps that label through the turn's renewals" '[[ "$o4" == *"release 0.9.99"* && "$o4" != *"queued run (not a cut): rel"* ]]'
ok "an ordinary turn's claim is labelled a queued run, not a release, and the command does not inherit the label" '[[ "$o2" == *"queued run (not a cut): lab"* && "$o2" != *"release (not a cut)"* && "$o2" == *"CL=unset"* ]]'
hold
o3=$(printf 'echo FROM-STDIN
' | /bin/bash $QH --light "stdin" sh 2>&1)
ok "a side turn keeps the command's stdin" '[[ "$o3" == *"SIDE TURN"* && "$o3" == *FROM-STDIN* ]]'
ok "no bash trap warnings on a side turn" '[[ "$o3" != *run_pending_traps* && "$o3" != *"resending 15"* ]]'
ok "side turn runs beside a heavy holder and releases" '[[ "$o" == *"SIDE TURN"* && "$o" == *"END rc=0"* && ! -e $S/m/light-side-claim ]]'
/bin/bash $QH --light "b-side" sleep $((U+8)) > $S/b.log 2>&1 & B=$!; BG="$BG $B"
# Review 3: the side turn is running only once it holds its claim AND has left the queue (its marker gone): between the
# two, a heavy run reads it as a waiter ahead, not as a side turn.
until_true 30 '[ -e $S/m/light-side-claim ] && [ ! -e $S/m/suitewait.$B ] && grep -q "SIDE TURN: running" $S/b.log'; b_started=$?; rm -f $S/m/machine-claim
o=$(KOSMOS_NO_WAIT=1 /bin/bash $QH "b-heavy" true 2>&1)
ok "heavy main turn refused beside a live side turn" '[ "$b_started" = 0 ] && [[ "$o" == *"side turn beside the heavy one"* && "$o" == *REFUSED* ]]'
for p in $(pgrep -f "^sleep $((U+8))$"); do kill -KILL $p; done; kill $B 2>/dev/null; reap $B 80; b_reaped=$?   # review 4: no 6-second race; review 5: fail fast; #5331: bounded
ok "#5331: a stopped side turn's wrapper exits within 20 s (its teardown never blocks)" '[ "$b_reaped" = 0 ]'
o=$(QUEUED_HEAVY_RENEW_SEC=1 /bin/bash $QH "d" sleep 3 2>&1); until_true 20 '[ ! -e $S/m/machine-claim ]'
ok "main turn: renewer stops, no claim after release" '[[ "$o" == *"claim released"* && ! -e $S/m/machine-claim ]]'
hold
/bin/bash $QH --light "e" sh -c "trap '' TERM; sleep $((U+1)) & wait" > $S/e.log 2>&1 & Q=$!; BG="$BG $Q"
until_true 60 'grep -q "SIDE TURN: running" $S/e.log && ! gone $((U+1))'; e_started=$?
kill -TERM $Q; until_true 40 'gone $((U+1)) && ! kill -0 $Q 2>/dev/null && [ ! -e $S/m/light-side-claim ]'
ok "TERM to a side run stops its group, its capper, and releases" '[ "$e_started" = 0 ] && gone $((U+1)) && ! kill -0 $Q 2>/dev/null && [ ! -e $S/m/light-side-claim ]'
# a new-script heavy waiter (aware) does not hold side turns off
/bin/bash $QH "f-heavy-wait" true > $S/f.log 2>&1 & F=$!; BG="$BG $F"; until_true 30 '[ -e $S/m/suitewait.$F ]'
o=$(/bin/bash $QH --light "f-light" true 2>&1)
ok "a waiting side-aware heavy run does not hold side turns off" '[[ "$o" == *"SIDE TURN"* ]]'
ok "the aware waiter marker says aware" 'grep -qx aware $S/m/suitewait.$F'
kill $F 2>/dev/null; wait $F 2>/dev/null   # review 6: no job notice in the output
# inherited cookie is not ours
o=$(KOSMOS_LIGHT_SIDE_COOKIE=inherited /bin/bash $QH --light "g" true 2>&1)
ok "an inherited side cookie is cleared" '[[ "$o" == *"SIDE TURN"* ]]'
# double TERM during cleanup: the command group must still be stopped and the claim released
/bin/bash $QH --light "h" sh -c "trap '' TERM; sleep $((U+2)) & wait" > $S/h.log 2>&1 & Q2=$!; BG="$BG $Q2"
until_true 60 'grep -q "SIDE TURN: running" $S/h.log && ! gone $((U+2))'; h_started=$?
kill -TERM $Q2; sleep 0.7; kill -TERM $Q2 2>/dev/null; until_true 40 'gone $((U+2)) && [ ! -e $S/m/light-side-claim ]'
ok "a second TERM during cleanup does not abandon it" '[ "$h_started" = 0 ] && gone $((U+2)) && [ ! -e $S/m/light-side-claim ]'
o=$(QUEUED_HEAVY_SIDE_MIN=08 /bin/bash $QH --light "i" true 2>&1)
ok "SIDE_MIN=08 is decimal" '[[ "$o" == *"past 8 min"* && "$o" == *"END rc=0"* ]]'
o=$(/bin/bash $QH --light "j-outer" /bin/bash $QH --light "j-inner" true 2>&1)
ok "a queued-heavy inside a side turn refuses at once" '[[ "$o" == *"started inside a light run"* ]]'
mkdir -p $S/m2; o=$(KOSMOS_RUN_MARKER_DIR=$S/m2 KOSMOS_NO_WAIT=1 /bin/bash $QH --light "k" sh -c 'echo "NW=${KOSMOS_NO_WAIT:-unset}"' 2>&1)
ok "the queue's wait settings do not reach the command" '[[ "$o" == *"NW=unset"* ]]'
# yield: a foreign Playwright browser appears mid side turn; the side command is stopped and its claim released
# Review 1 (round 2 of the fix): one browser flag and probe PER ARM. With one shared flag, an earlier arm's late
# watcher made the browser appear while the next arm was starting, and that arm then waited instead of yielding.
mkflip() { printf '#!/bin/sh\n[ -e "%s/pw-on-%s" ] && { echo "%s /x/ms-playwright/chrome"; exit 0; }\nexit 1\n' "$S" "$1" "$H" > "$S/pwflip-$1"; chmod +x "$S/pwflip-$1"; }
for n in 3 4 5 6; do mkflip $n; done
mkdir -p $S/m3; cp $S/m/machine-claim $S/m3/ 2>/dev/null || { NOW=$(date +%s); printf "%s-%s-1 %s %s host queued run (not a cut): fake heavy\n" $H $((NOW-300)) $H $((NOW+1800)) > $S/m3/machine-claim; }
# Review 1: the browser appears only once the side COMMAND runs (its unique sleep is up). A fixed 3 s raced the start gate,
# and so did "the side claim exists": the wrapper re-checks for browsers after taking the claim, and backs off.
o=$( ( until_true 60 '! gone $((U+3))' && touch $S/pw-on-3 ) & KOSMOS_RUN_MARKER_DIR=$S/m3 KOSMOS_WAIT_MAX_S=120 KOSMOS_PW_PROBE=$S/pwflip-3 QUEUED_HEAVY_SIDE_POLL_S=1 /bin/bash $QH --light "y" sleep $((U+3)) 2>&1)
ok "a side turn yields when a foreign browser starts, exit 75" '[[ "$o" == *"SIDE TURN YIELDED"* && "$o" == *"END rc=75"* ]] && gone $((U+3)) && [ ! -e $S/m3/light-side-claim ]'
# SIGPIPE: the output piped into a reader that has gone (head -2); the yield must still stop the command.
mkdir -p $S/m4; cp $S/m3/machine-claim $S/m4/ 2>/dev/null || cp $S/m/machine-claim $S/m4/
( until_true 60 '! gone $((U+4))' && touch $S/pw-on-4 ) &
# Review 2: the reader goes only once the side turn runs (head -2 left at the first two queue lines, so the wrapper
# died of SIGPIPE before the command ever started and the arm passed on a sleep that never existed).
KOSMOS_RUN_MARKER_DIR=$S/m4 KOSMOS_WAIT_MAX_S=120 KOSMOS_PW_PROBE=$S/pwflip-4 QUEUED_HEAVY_SIDE_POLL_S=1 /bin/bash $QH --light "z" sleep $((U+4)) 2>&1 | sed '/SIDE TURN: running/q' >/dev/null
until_true 30 'gone $((U+4))'
ok "a yield still stops the command when the output reader has gone (SIGPIPE)" '[ -e $S/pw-on-4 ] && gone $((U+4))'   # pw-on-4: the command did run
hold
o=$(KOSMOS_NO_WAIT=1 /bin/bash $QH --light "bc" true tools/browser-checks.sh 2>&1)
ok "a light run of browser-checks.sh takes an ordinary turn, never a side turn" '[[ "$o" == *"takes an ordinary turn"* && "$o" != *"SIDE TURN"* && "$o" == *REFUSED* ]]'
o=$(KOSMOS_NO_WAIT=1 /bin/bash $QH --light "rt" yarn test engine/x.test.js 2>&1)
ok "a light yarn test takes an ordinary turn" '[[ "$o" == *"takes an ordinary turn"* && "$o" != *"SIDE TURN"* ]]'
for form in "sh -c 'cd /x && yarn test a.test.js'" "sh -c 'npm run test'" "sh -c 'yarn run test b'" "npm test a.test.js" "npm run test a" "yarn run test a" "yarn -s test a" "/usr/local/bin/yarn --silent test a" "bash tools/test-install.sh" "yarn test:install" "npm run test:install-gate" "npm t" "pnpm test x" "yarn release 0.9.99" "npm run release" "sh -c 'cd /x && npm t '" "sh -c 'npm t'" "sh -c 'yarn -s test a'" "sh -c 'npm run-script test'" "sh -c 'yarn  test'" "sh -c 'yarn run release 1.2.3'" "sh -c 'yarn test; echo done'" "sh -c 'yarn test&&echo ok'" "sh -c 'cd /x&&yarn test'" "sh -c 'yarn release; true'" "sh -c '(cd /x && yarn test)'" "sh -c 'yarn \"test\"'" "sh -c 'echo \$(yarn test)'" "sh -c 'yarn test>/dev/null'" "npm tst" "npm it" "npm cit" "npm install-test"; do
  o=$(eval "KOSMOS_NO_WAIT=1 /bin/bash $QH --light rt2 $form" 2>&1)
  ok "an ordinary turn for: $form" '[[ "$o" == *"takes an ordinary turn"* && "$o" != *"SIDE TURN"* ]]'
done
o=$(KOSMOS_NO_WAIT=1 /bin/bash $QH --light rt9 bash tools/test-install-gate-control.sh 2>&1)
ok "round 19: an install-harness control script takes an ordinary turn" '[[ "$o" == *"takes an ordinary turn"* && "$o" != *"SIDE TURN"* ]]'
for form in "node --run test" "/usr/local/bin/node --run test:install" "sh -c 'node --run test'" "bun run test" "bun test" "deno task test" "npx npm-run-all test" "run-s test" "run-p release" "corepack yarn@1 test" "node /x/yarn.js test" "node /x/.yarn/releases/yarn-3.cjs test" "yarn.cmd test"; do
  o=$(eval "KOSMOS_NO_WAIT=1 /bin/bash $QH --light rt3 $form" 2>&1)
  ok "round 16: an ordinary turn for: $form" '[[ "$o" == *"takes an ordinary turn"* && "$o" != *"SIDE TURN"* ]]'
done
o=$(/bin/bash $QH --light "ctl2" node tools/x.js test 2>&1)
ok "CONTROL: node <script> test (no --run) still gets its side turn" '[[ "$o" == *"SIDE TURN"* ]]'
# Round 16 (Opus): a descendant that left the command's group (setsid, as Playwright starts a browser) is stopped at a yield.
mkdir -p $S/m5; NOW=$(date +%s); printf "%s-%s-1 %s %s host queued run (not a cut): fake heavy\n" $H $((NOW-300)) $H $((NOW+1800)) > $S/m5/machine-claim
o=$( ( until_true 60 '! gone $((U+5))' && touch $S/pw-on-5 ) & KOSMOS_RUN_MARKER_DIR=$S/m5 KOSMOS_WAIT_MAX_S=120 KOSMOS_PW_PROBE=$S/pwflip-5 QUEUED_HEAVY_SIDE_POLL_S=1 /bin/bash $QH --light "det" perl -e 'use POSIX; if (fork() == 0) { POSIX::setsid(); open(STDOUT, ">/dev/null"); open(STDERR, ">/dev/null"); exec "sleep", $ARGV[0] } sleep 600' $((U+5)) 2>&1)
sleep 1
ok "round 16: a yield stops a detached descendant too" '[[ "$o" == *"SIDE TURN YIELDED"* ]] && gone $((U+5))'
for p in $(pgrep -f "^sleep $((U+5))$"); do kill -KILL $p; done   # a survivor (the failing case) is not left running
o=$(/bin/bash $QH --light "ctl" sh -c 'node --test engine/x.test.js' 2>&1)
ok "CONTROL: a direct node --test still gets its side turn" '[[ "$o" == *"SIDE TURN"* ]]'
# Round 18 (Opus): a command that traps TERM and exits 0 after a yield is a stop (75), not a pass.
mkdir -p $S/m6; NOW=$(date +%s); printf "%s-%s-1 %s %s host queued run (not a cut): fake heavy\n" $H $((NOW-300)) $H $((NOW+1800)) > $S/m6/machine-claim
o=$( ( until_true 60 '! gone $((U+6))' && touch $S/pw-on-6 ) & KOSMOS_RUN_MARKER_DIR=$S/m6 KOSMOS_WAIT_MAX_S=120 KOSMOS_PW_PROBE=$S/pwflip-6 QUEUED_HEAVY_SIDE_POLL_S=1 /bin/bash $QH --light "trap0" bash -c "trap 'echo CLEANED; exit 0' TERM; sleep $((U+6)) & wait \$!; echo FINISHED-ALL" 2>&1)
ok "round 18: a command that exits 0 on the yield's TERM reads 75, not a pass" '[[ "$o" == *"SIDE TURN YIELDED"* && "$o" == *"END rc=75"* && "$o" != *FINISHED-ALL* ]]'
for p in $(pgrep -f "^sleep $((U+6))$"); do kill -KILL $p; done
# Round 18 (Opus): a wrapper killed with SIGKILL (no EXIT trap) does not leave its side command running unclaimed.
mkdir -p $S/m7; NOW=$(date +%s); printf "%s-%s-1 %s %s host queued run (not a cut): fake heavy\n" $H $((NOW-300)) $H $((NOW+1800)) > $S/m7/machine-claim
KOSMOS_RUN_MARKER_DIR=$S/m7 KOSMOS_WAIT_MAX_S=120 KOSMOS_PW_PROBE=$S/quiet QUEUED_HEAVY_SIDE_POLL_S=1 /bin/bash $QH --light "k9" sleep $((U+7)) > $S/k9.out 2>&1 &
K=$!; BG="$BG $K"
until_true 60 'grep -q "SIDE TURN: running" $S/k9.out 2>/dev/null && ! gone $((U+7))'
ok "round 18 (fixture): the wrapper took its side turn, its temp files in this test's TMPDIR" 'grep -q "SIDE TURN: running" $S/k9.out && pgrep -f "^sleep $((U+7))$" >/dev/null && ls $S/tmp/qh-stopped.* $S/tmp/qh-desc.* >/dev/null 2>&1'
kill -9 $K; wait $K 2>/dev/null; until_true 30 'gone $((U+7))'
ok "round 18: a SIGKILLed wrapper's side command is stopped by its capper, not left to the cap" 'gone $((U+7))'
# #4977 review 3: and its capper removes the wrapper's temp files (in this test's TMPDIR) once it has stopped it.
until_true 30 '[ -z "$(ls -A $S/tmp 2>/dev/null)" ]'
ok "#4977: a SIGKILLed wrapper's temp files are removed by its capper" '[ -z "$(ls -A $S/tmp 2>/dev/null)" ]'
for p in $(pgrep -f "^sleep $((U+7))$"); do kill -KILL $p; done


# The default lib checkout is a path nothing in the repo creates: a checkout without cut-guard.sh stops the wrapper with
# exit 3 and the variable to set, before anything runs.
o=$(QUEUED_HEAVY_LIB=$S/cwd /bin/bash $QH "nolib" touch $S/nolib-ran 2>&1); rc=$?
ok "#4977: a lib checkout without cut-guard.sh exits 3, names QUEUED_HEAVY_LIB, runs nothing" '[ "$rc" = 3 ] && [[ "$o" == *"could not load cut-guard.sh"*QUEUED_HEAVY_LIB* ]] && [ ! -e $S/nolib-ran ]'
# And a checkout whose cut-guard.sh lacks a function the wrapper calls (an old lib) stops the same way, not by waiting.
mkdir -p $S/oldlib/tools/lib && { cat $ROOT/tools/lib/cut-guard.sh; echo 'unset -f kosmos_release_machine'; } > $S/oldlib/tools/lib/cut-guard.sh
o=$(QUEUED_HEAVY_LIB=$S/oldlib /bin/bash $QH "oldlib" touch $S/oldlib-ran 2>&1); rc=$?
ok "#4977: a lib missing kosmos_release_machine exits 3 and names it, runs nothing" '[ "$rc" = 3 ] && [[ "$o" == *"has no kosmos_release_machine"* ]] && [ ! -e $S/oldlib-ran ]'
# A lib with the side lane's gate (kosmos_light_side_clear) but not its release stops too, rather than failing in the trap.
mkdir -p $S/halflib/tools/lib && { cat $ROOT/tools/lib/cut-guard.sh; echo 'unset -f kosmos_release_light_side'; } > $S/halflib/tools/lib/cut-guard.sh
o=$(QUEUED_HEAVY_LIB=$S/halflib /bin/bash $QH --light "halflib" touch $S/halflib-ran 2>&1); rc=$?
ok "#4977: a lib with the side gate but no kosmos_release_light_side exits 3 and names it, runs nothing" '[ "$rc" = 3 ] && [[ "$o" == *"has no kosmos_release_light_side"* ]] && [ ! -e $S/halflib-ran ]'
# #5446: with QUEUED_HEAVY_LIB unset and the default folder missing (HOME points where none exists), the wrapper uses the
# main checkout of the repo it sits in, says so, and runs. A throwaway repo stands in for that checkout; the run keeps
# the shim's two protections (a marker dir inside this test, a deadline). Control: the same repo without cut-guard.sh
# still exits 3 and runs nothing.
qh_repo() {   # qh_repo <dir> <with lib: 1|0>
  mkdir -p "$1/tools/lib" "$1/h" && env -u GIT_DIR -u GIT_WORK_TREE -u GIT_INDEX_FILE -u GIT_COMMON_DIR git -C "$1" init -q && cp "$REAL_QH" "$1/tools/queued-heavy.sh"
  [ "$2" = 1 ] && cp "$ROOT"/tools/lib/*.sh "$1/tools/lib/"
  env -u GIT_DIR -u GIT_WORK_TREE -u GIT_INDEX_FILE -u GIT_COMMON_DIR git -C "$1" add -A && env -u GIT_DIR -u GIT_WORK_TREE -u GIT_INDEX_FILE -u GIT_COMMON_DIR git -C "$1" -c user.name=t -c user.email=t@t -c commit.gpgsign=false commit -qm fixture   # a commit, so the line can name it
  return 0
}
qh_repo $S/fbrepo 1; qh_repo $S/fbnolib 0
o=$(env -u QUEUED_HEAVY_LIB HOME=$S/fbrepo/h KOSMOS_RUN_MARKER_DIR=$S/mfb perl -e 'alarm(shift); exec @ARGV or die' "$QH_DEADLINE" /bin/bash $S/fbrepo/tools/queued-heavy.sh "fallback" touch $S/fb-ran 2>&1); rc=$?
ok "#5446: no QUEUED_HEAVY_LIB and no default folder: the repo's main checkout supplies the guards, it says so, and runs" '[ "$rc" = 0 ] && [ -e $S/fb-ran ] && [[ "$o" =~ main\ checkout\ [^\ ]*/fbrepo\ at\ [0-9a-f]{7,}\ on\ [^\ ]+\ for\ the\ queue ]] && [[ "$o" != *"No such file"* ]]'
o=$(env -u QUEUED_HEAVY_LIB HOME=$S/fbnolib/h KOSMOS_RUN_MARKER_DIR=$S/mfbn perl -e 'alarm(shift); exec @ARGV or die' "$QH_DEADLINE" /bin/bash $S/fbnolib/tools/queued-heavy.sh "fallback-nolib" touch $S/fbn-ran 2>&1); rc=$?
ok "#5446 CONTROL: the same with no cut-guard.sh in that checkout still exits 3 and runs nothing" '[ "$rc" = 3 ] && [ ! -e $S/fbn-ran ] && [[ "$o" == *"could not load cut-guard.sh"* ]]'
ok "#5923: a run that cannot load the lib (exit 3) still releases the lib lock" '[ -d $S/mfbn ] && [ ! -e $S/mfbn/queued-heavy-lib.lock ]'
qh_repo $S/fbold 1; echo 'unset -f kosmos_release_machine' >> $S/fbold/tools/lib/cut-guard.sh
o=$(env -u QUEUED_HEAVY_LIB HOME=$S/fbold/h KOSMOS_RUN_MARKER_DIR=$S/mfbo perl -e 'alarm(shift); exec @ARGV or die' "$QH_DEADLINE" /bin/bash $S/fbold/tools/queued-heavy.sh "fallback-old" touch $S/fbo-ran 2>&1); rc=$?
ok "#5446: a fallen-back main checkout with an old lib exits 3, names the missing function and the pull that fixes it" '[ "$rc" = 3 ] && [ ! -e $S/fbo-ran ] && [[ "$o" == *"has no kosmos_release_machine"* ]] && [[ "$o" == *"pull --ff-only"* ]]'
mkdir -p $S/fbout && cp "$REAL_QH" $S/fbout/queued-heavy.sh   # a copy outside any repo, as the installed one is
o=$(env -u QUEUED_HEAVY_LIB HOME=$S/fbout KOSMOS_RUN_MARKER_DIR=$S/mfbx perl -e 'alarm(shift); exec @ARGV or die' "$QH_DEADLINE" /bin/bash $S/fbout/queued-heavy.sh "outside" touch $S/fbx-ran 2>&1); rc=$?
ok "#5446: a copy outside any git repo (the installed one) has no fallback and still exits 3" '[ "$rc" = 3 ] && [ ! -e $S/fbx-ran ] && [[ "$o" == *"could not load cut-guard.sh"* ]] && [[ "$o" != *"main checkout"* ]]'
GE="env -u GIT_DIR -u GIT_WORK_TREE -u GIT_INDEX_FILE -u GIT_COMMON_DIR"
$GE git -C $S/fbrepo worktree add -q $S/fbwt 2>/dev/null
o=$(env -u QUEUED_HEAVY_LIB HOME=$S/fbrepo/h KOSMOS_RUN_MARKER_DIR=$S/mfbw perl -e 'alarm(shift); exec @ARGV or die' "$QH_DEADLINE" /bin/bash $S/fbwt/tools/queued-heavy.sh "fallback-wt" touch $S/fbw-ran 2>&1); rc=$?
ok "#5446: a worktree's copy falls back to its MAIN checkout, not its own tree" '[ "$rc" = 0 ] && [ -e $S/fbw-ran ] && [[ "$o" =~ main\ checkout\ [^\ ]*/fbrepo\ at ]] && [[ "$o" != *"/fbwt at"* ]]'
qh_repo $S/fbnone 0; mkdir -p $S/fbnone/x && cp "$REAL_QH" $S/fbnone/x/queued-heavy.sh
o=$(env -u QUEUED_HEAVY_LIB HOME=$S/fbnone/h KOSMOS_RUN_MARKER_DIR=$S/mfbz perl -e 'alarm(shift); exec @ARGV or die' "$QH_DEADLINE" /bin/bash $S/fbnone/x/queued-heavy.sh "fallback-none" touch $S/fbz-ran 2>&1); rc=$?
ok "#5446: a main checkout with no lib at all: exits 3, names that checkout and the pull" '[ "$rc" = 3 ] && [ ! -e $S/fbz-ran ] && [[ "$o" == *"/fbnone has none either"* ]] && [[ "$o" == *"pull --ff-only"* ]]'
# #5923: the DEFAULT shared lib checkout ($HOME/work/kosmos-bc-main-4610) is compared with origin/main by the blobs of
# the two files the queue loads, and moved there only when no queue run could hold the old lib. Fixture: a repo whose
# origin/main changed cut-guard.sh, checked out detached one commit behind. QH_TEST_PS stands in for ps, so a real
# waiter on this box cannot sway an arm. Each arm: its own HOME, marker dir and deadline.
qh_lib5923() {   # qh_lib5923 <home>: the fixture checkout under <home>/work/kosmos-bc-main-4610, one commit behind origin/main
  local d="$1/work/kosmos-bc-main-4610" c="-c user.name=t -c user.email=t@t -c commit.gpgsign=false"
  mkdir -p "$d/tools/lib" && $GE git -C "$d" init -q && cp "$ROOT"/tools/lib/*.sh "$d/tools/lib/"
  $GE git -C "$d" add -A && $GE git -C "$d" $c commit -qm old
  echo '# a later main' >> "$d/tools/lib/cut-guard.sh"; $GE git -C "$d" $c commit -qam new
  $GE git -C "$d" update-ref refs/remotes/origin/main HEAD && $GE git -C "$d" checkout -q --detach HEAD~1
}
run5923() {   # run5923 <name> [env assignments...]: runs the real wrapper with QUEUED_HEAVY_LIB unset and HOME=$S/l5923-<name>
  local n="$1"; shift; mkdir -p $S/ml5923-$n
  o=$(env -u QUEUED_HEAVY_LIB HOME=$S/l5923-$n KOSMOS_RUN_MARKER_DIR=$S/ml5923-$n QH_TEST_PS="cat $S/ps5923-$n" QH_TEST_CWD="cat $S/cwd5923" "$@" perl -e 'alarm(shift); exec @ARGV or die' "$QH_DEADLINE" /bin/bash "$REAL_QH" "lib-$n" touch $S/l5923-$n-ran 2>&1); rc=$?
}
lh5923() { $GE git -C $S/l5923-$1/work/kosmos-bc-main-4610 rev-parse HEAD; }
lm5923() { $GE git -C $S/l5923-$1/work/kosmos-bc-main-4610 rev-parse origin/main; }
# Iteration 18: a lib folder that has LOST its .git, inside an enclosing repo that is itself detached and behind its
# origin/main. git must not walk up and move the enclosing repo as if it were the lib.
qh_nogit5923() {
  local w="$1/work" c="-c user.name=t -c user.email=t@t -c commit.gpgsign=false"
  mkdir -p "$w/kosmos-bc-main-4610/tools/lib" && $GE git -C "$w" init -q && cp "$ROOT"/tools/lib/*.sh "$w/kosmos-bc-main-4610/tools/lib/"
  $GE git -C "$w" add -A && $GE git -C "$w" $c commit -qm old
  echo '# a later main' >> "$w/kosmos-bc-main-4610/tools/lib/cut-guard.sh"; $GE git -C "$w" $c commit -qam new
  $GE git -C "$w" update-ref refs/remotes/origin/main HEAD && $GE git -C "$w" checkout -q --detach HEAD~1
}
printf 'p1\nn/\n' > $S/cwd5923
for n in mv mk mkdead dy dr peer peerno peerbad cap term qref light ps sh set dirty nops cwd nocwd reuse dead gitlive idxlock gitreuse ahead same branch claim need psx nopid live mvfail mvkeep mvmix noorig unw sideneed; do qh_lib5923 $S/l5923-$n; printf '1 0 /sbin/launchd\n' > $S/ps5923-$n; done
run5923 mv
ok "#5923: the default lib checkout behind origin/main, nothing live: moved to origin/main, said so, run runs, lock gone" '[ "$rc" = 0 ] && [ -e $S/l5923-mv-ran ] && [ "$(lh5923 mv)" = "$(lm5923 mv)" ] && [[ "$o" == *"moved"*"-> origin/main"*"cut-guard.sh differed"* ]] && [ ! -e $S/ml5923-mv/queued-heavy-lib.lock ]'
run5923 mv
ok "#5923: once at origin/main the next join says the queue files match and moves nothing" '[ "$rc" = 0 ] && [[ "$o" == *"files match origin/main"* ]] && [[ "$o" != *moved* ]]'
# #10628: the DEFAULT checkout fetches origin/main before comparing, so one nobody else fetches (Mortals' sat at 12-01)
# catches up on its next quiet join. Fixture: the #5923 checkout, with an origin remote (a bare repo whose main is the
# newer commit) and its own origin/main ref put back to the commit it sits on, so only a fetch can show it is behind.
qh_fetch10628() {   # qh_fetch10628 <name> <origin-url>: l5923-<name>, behind a bare origin, its origin/main ref stale
  local d=$S/l5923-$1/work/kosmos-bc-main-4610 new
  qh_lib5923 $S/l5923-$1; printf '1 0 /sbin/launchd\n' > $S/ps5923-$1
  new=$($GE git -C "$d" rev-parse refs/remotes/origin/main)
  [ -d $S/o10628.git ] || { $GE git clone -q --bare "$d" $S/o10628.git && $GE git -C $S/o10628.git update-ref refs/heads/main "$new"; }
  $GE git -C "$d" remote add origin "$2" && $GE git -C "$d" update-ref refs/remotes/origin/main HEAD
}
qh_fetch10628 fetch $S/o10628.git
O10628_MAIN=$($GE git -C $S/o10628.git rev-parse refs/heads/main)
run5923 fetch
ok "#10628: a checkout whose own origin/main is stale fetches on a quiet join, finds it is behind and moves to the fetched main" '[ "$rc" = 0 ] && [ -e $S/l5923-fetch-ran ] && [ "$(lm5923 fetch)" = "$O10628_MAIN" ] && [ "$(lh5923 fetch)" = "$O10628_MAIN" ] && [[ "$o" == *"moved"*"-> origin/main"* ]] && [[ "$o" != *"could not fetch"* ]]'
qh_fetch10628 fetchset $S/o10628.git; FETCHSET_BEFORE=$(lm5923 fetchset)
mkdir -p $S/ml5923-fetchset; o=$(HOME=$S/nowhere KOSMOS_RUN_MARKER_DIR=$S/ml5923-fetchset QH_TEST_PS="cat $S/ps5923-fetchset" QUEUED_HEAVY_LIB=$S/l5923-fetchset/work/kosmos-bc-main-4610 perl -e 'alarm(shift); exec @ARGV or die' "$QH_DEADLINE" /bin/bash "$REAL_QH" "lib-fetchset" true 2>&1); rc=$?
ok "#10628 CONTROL: a checkout named by QUEUED_HEAVY_LIB is not fetched (its origin/main stays where it was) and not moved" '[ "$rc" = 0 ] && [ "$(lm5923 fetchset)" = "$FETCHSET_BEFORE" ] && [ "$FETCHSET_BEFORE" != "$O10628_MAIN" ] && [ "$(lh5923 fetchset)" = "$FETCHSET_BEFORE" ]'
qh_fetch10628 fetchfail $S/no-such-origin.git; FETCHFAIL_HEAD=$(lh5923 fetchfail)
run5923 fetchfail
ok "#10628: a fetch that fails is said, and the join goes on with the origin/main it already had (here: files match, nothing moved)" '[ "$rc" = 0 ] && [ -e $S/l5923-fetchfail-ran ] && [[ "$o" == *"could not fetch origin/main (git exit "* ]] && [[ "$o" == *"files match origin/main"* ]] && [ "$(lh5923 fetchfail)" = "$FETCHFAIL_HEAD" ]'
# A fetch that never answers: the origin's upload-pack is a stand-in that waits 20 s whatever happens to git, with
# git's stderr still open (as a stalled git-remote-https or ssh would be). Only killing git's whole group ends it.
HANG10628="hang10628marker-${S##*/}"   # this run's own, so another run of this suite on the machine is not counted
left10628() {   # stand-ins of this run still alive, after up to 2 s for a killed one to be reaped (not this awk: its argv names the marker too)
  local i=0 n; while :; do
    n=$(ps -axww -o command= | awk -v m="$HANG10628" '$1 == "perl" && index($0, m) { n++ } END { print n + 0 }')
    [ "$n" = 0 ] || [ "$i" -ge 10 ] && { echo "$n"; return; }; i=$((i + 1)); perl -e 'select(undef, undef, undef, 0.2)'
  done; }
printf '#!/bin/sh\nexec perl -e '"'"'select(undef,undef,undef,20)'"'"' %s\n' "$HANG10628" > $S/hang10628.sh; chmod +x $S/hang10628.sh
qh_fetch10628 fetchhang $S/o10628.git; $GE git -C $S/l5923-fetchhang/work/kosmos-bc-main-4610 config remote.origin.uploadpack $S/hang10628.sh
FH_T0=$(date +%s); run5923 fetchhang QH_TEST_FETCH_SECS=2; FH_T=$(( $(date +%s) - FH_T0 )); FH_LEFT=$(left10628)
ok "#10628: a fetch that never answers is cut off at its bound with its helpers, said, and the run still runs (took ${FH_T} s, ${FH_LEFT} left)" '[ "$rc" = 0 ] && [ -e $S/l5923-fetchhang-ran ] && [[ "$o" == *"could not fetch origin/main (cut off at the 2 s bound"* ]] && [ "$FH_T" -lt 15 ] && [ "$FH_LEFT" = 0 ]'
# A Ctrl-C while the fetch waits stops the run, as it did before the fetch: the terminal's INT reaches the wrapper and
# the fetch's perl (one process group, made here), perl kills git's own group and dies by INT, and so does the run.
qh_fetch10628 fetchint $S/o10628.git; $GE git -C $S/l5923-fetchint/work/kosmos-bc-main-4610 config remote.origin.uploadpack $S/hang10628.sh; mkdir -p $S/ml5923-fetchint
FI_T0=$(date +%s)
o=$(env -u QUEUED_HEAVY_LIB HOME=$S/l5923-fetchint KOSMOS_RUN_MARKER_DIR=$S/ml5923-fetchint QH_TEST_PS="cat $S/ps5923-fetchint" QH_TEST_CWD="cat $S/cwd5923" \
  perl -e '$SIG{INT} = "DEFAULT"; my $st = shift; alarm shift; my $p = fork; if (!$p) { setpgrp(0, 0); exec @ARGV; exit 127 }
    for (1..100) { last if -e $st; select(undef, undef, undef, 0.1) } select(undef, undef, undef, 0.5);   # the fetch has begun
    kill "INT", -$p; waitpid($p, 0); exit($? & 127 ? 128 + ($? & 127) : $? >> 8)' $S/l5923-fetchint/work/kosmos-bc-main-4610/.git/queued-heavy-fetch-tried "$QH_DEADLINE" \
  /bin/bash "$REAL_QH" lib-fetchint touch $S/l5923-fetchint-ran 2>&1); rc=$?; FI_T=$(( $(date +%s) - FI_T0 )); FI_LEFT=$(left10628)
ok "#10628: a Ctrl-C while the fetch waits stops the run (rc $rc, ${FI_T} s, ${FI_LEFT} left): the fetch had begun, not run, nothing joined" '[ "$rc" = 130 ] && [ -e $S/l5923-fetchint/work/kosmos-bc-main-4610/.git/queued-heavy-fetch-tried ] && [ ! -e $S/l5923-fetchint-ran ] && [ "$FI_T" -lt 15 ] && [ "$FI_LEFT" = 0 ] && [[ "$o" != *"waiting for a turn"* ]]'
# At most one attempt per 10 min, by the check's own stamp: one younger than that skips the fetch; one older does not;
# a failed attempt counts too. An unrelated fetch (FETCH_HEAD written by someone else) does not.
qh_fetch10628 fetchrate $S/o10628.git; FR_BEFORE=$(lm5923 fetchrate); : > $S/l5923-fetchrate/work/kosmos-bc-main-4610/.git/queued-heavy-fetch-tried
run5923 fetchrate
ok "#10628: an attempt under 10 min ago skips the fetch: origin/main stays where it was" '[ "$rc" = 0 ] && [ "$(lm5923 fetchrate)" = "$FR_BEFORE" ] && [ "$FR_BEFORE" != "$O10628_MAIN" ]'
qh_fetch10628 fetchold $S/o10628.git; : > $S/l5923-fetchold/work/kosmos-bc-main-4610/.git/queued-heavy-fetch-tried; : > $S/l5923-fetchold/work/kosmos-bc-main-4610/.git/FETCH_HEAD
perl -e 'my $t = time - 660; utime $t, $t, shift' $S/l5923-fetchold/work/kosmos-bc-main-4610/.git/queued-heavy-fetch-tried
run5923 fetchold
ok "#10628 CONTROL: an attempt 11 min ago does not, nor does a FETCH_HEAD written just now by someone else: origin/main is fetched (whether it is then moved depends on the fixture's history, so that is not asserted)" '[ "$rc" = 0 ] && [ "$(lm5923 fetchold)" = "$O10628_MAIN" ] && [[ "$o" != *"could not fetch"* ]]'
FF_STAMP=$S/l5923-fetchfail/work/kosmos-bc-main-4610/.git/queued-heavy-fetch-tried; FF_M0=$(perl -e 'print +(stat shift)[9] // "none"' $FF_STAMP)
run5923 fetchfail; FF_M1=$(perl -e 'print +(stat shift)[9] // "none"' $FF_STAMP)
ok "#10628: a failed attempt counts: the next join within 10 min does not try again (its stamp untouched: $FF_M0 $FF_M1)" '[ "$rc" = 0 ] && [ "$FF_M0" != none ] && [ "$FF_M0" = "$FF_M1" ] && [[ "$o" != *"could not fetch"* ]] && [[ "$o" == *"files match origin/main"* ]]'
qh_lib5923 $S/l5923-fetchnone; printf '1 0 /sbin/launchd\n' > $S/ps5923-fetchnone
run5923 fetchnone
ok "#10628: a checkout with no origin remote says so, and the check goes on with the origin/main ref it has (here: moved to it)" '[ "$rc" = 0 ] && [[ "$o" == *"has no remote named origin, so origin/main is not fetched"* ]] && [ "$(lh5923 fetchnone)" = "$(lm5923 fetchnone)" ]'
run5923 fetchnone
ok "#10628: within 10 min the next join does not say it again" '[ "$rc" = 0 ] && [[ "$o" != *"has no remote named origin"* ]] && [[ "$o" == *"files match origin/main"* ]]'
# #10676: the INSTALLED copy brings itself up to origin/main's tools/queued-heavy.sh on a quiet join. Fixture: the #5923
# checkout whose origin/main also carries tools/queued-heavy.sh in two versions, this file (V1) and V1 plus a line (V2).
# The installed copy under the HOME's .cache is V1 unless an arm says otherwise, and it is what runs.
qh_self10676() {   # qh_self10676 <name> [v2-file]: l5923-<name> with V1 then V2 (or the given file) of the script on origin/main
  local d=$S/l5923-$1/work/kosmos-bc-main-4610 c="-c user.name=t -c user.email=t@t -c commit.gpgsign=false" old
  qh_lib5923 $S/l5923-$1; printf '1 0 /sbin/launchd\n' > $S/ps5923-$1; old=$($GE git -C "$d" rev-parse HEAD)
  $GE git -C "$d" checkout -q --detach refs/remotes/origin/main && cp "$REAL_QH" "$d/tools/queued-heavy.sh"
  $GE git -C "$d" add tools/queued-heavy.sh && $GE git -C "$d" $c commit -qm v1
  if [ -n "${2:-}" ]; then cp "$2" "$d/tools/queued-heavy.sh"; else { cat "$REAL_QH"; echo '# a later queue copy (#10676)'; } > "$d/tools/queued-heavy.sh"; fi
  $GE git -C "$d" $c commit -qam v2 && $GE git -C "$d" update-ref refs/remotes/origin/main HEAD && $GE git -C "$d" checkout -q --detach "$old"
  mkdir -p $S/l5923-$1/.cache/claude-handoffs && cp "$REAL_QH" $S/l5923-$1/.cache/claude-handoffs/queued-heavy.sh && chmod 555 $S/l5923-$1/.cache/claude-handoffs/queued-heavy.sh
}
run10676() {   # run10676 <name> [env...]: as run5923, but runs the INSTALLED copy in that HOME
  local n="$1"; shift; mkdir -p $S/ml5923-$n
  o=$(env -u QUEUED_HEAVY_LIB HOME=$S/l5923-$n KOSMOS_RUN_MARKER_DIR=$S/ml5923-$n QH_TEST_PS="cat $S/ps5923-$n" QH_TEST_CWD="cat $S/cwd5923" "$@" perl -e 'alarm(shift); exec @ARGV or die' "$QH_DEADLINE" /bin/bash $S/l5923-$n/.cache/claude-handoffs/queued-heavy.sh "lib-$n" touch $S/l5923-$n-ran 2>&1); rc=$?
}
ib10676() { $GE git hash-object --no-filters -- $S/l5923-$1/.cache/claude-handoffs/queued-heavy.sh; }
mb10676() { $GE git -C $S/l5923-$1/work/kosmos-bc-main-4610 rev-parse refs/remotes/origin/main:tools/queued-heavy.sh; }
V1_10676=$($GE git hash-object --no-filters -- "$REAL_QH")
qh_self10676 self
run10676 self
ok "#10676: the installed copy at an older origin/main version, lib moved to origin/main: replaced by origin/main's, said, the run runs" '[ "$rc" = 0 ] && [ -e $S/l5923-self-ran ] && [ "$(lh5923 self)" = "$(lm5923 self)" ] && [ "$(ib10676 self)" = "$(mb10676 self)" ] && [[ "$o" == *"installed copy"*"updated to origin/main"* ]]'
ok "#10676: the old copy is kept as .bak, the new one keeps the old mode, and no temp file is left" '[ "$($GE git hash-object --no-filters -- $S/l5923-self/.cache/claude-handoffs/queued-heavy.sh.bak)" = "$V1_10676" ] && [ "$(perl -e "printf q(%o), (stat shift)[2] & 07777" $S/l5923-self/.cache/claude-handoffs/queued-heavy.sh)" = 555 ] && [ -z "$(ls $S/l5923-self/.cache/claude-handoffs | grep "\.new\.\|\.bak\.")" ]'
rm -f $S/l5923-self-ran; run10676 self
ok "#10676: the next run is the new copy, already origin/main's: it says nothing about the installed copy" '[ "$rc" = 0 ] && [ -e $S/l5923-self-ran ] && [[ "$o" != *"installed copy"* ]]'
# A later merge that changes ONLY the script: the lib's queue files still match origin/main's, so the check does not
# move the lib, yet the copy must still update. It is also the second update in a row, over the read-only .bak the
# first one left (cp cannot write over it).
d10676=$S/l5923-self/work/kosmos-bc-main-4610; h10676=$($GE git -C $d10676 rev-parse HEAD)
echo '# a third queue copy (#10676)' >> $d10676/tools/queued-heavy.sh && $GE git -C $d10676 -c user.name=t -c user.email=t@t -c commit.gpgsign=false commit -qam v3 && $GE git -C $d10676 update-ref refs/remotes/origin/main HEAD && $GE git -C $d10676 checkout -q --detach $h10676
V2_10676=$(ib10676 self); rm -f $S/l5923-self-ran; run10676 self
ok "#10676: a script-only merge (lib behind, its queue files matching) updates the copy again, over a read-only .bak, keeping 555" '[ "$rc" = 0 ] && [ -e $S/l5923-self-ran ] && [ "$(lh5923 self)" != "$(lm5923 self)" ] && [ "$(ib10676 self)" = "$(mb10676 self)" ] && [ "$($GE git hash-object --no-filters -- $S/l5923-self/.cache/claude-handoffs/queued-heavy.sh.bak)" = "$V2_10676" ] && [ "$(perl -e "printf q(%o), (stat shift)[2] & 07777" $S/l5923-self/.cache/claude-handoffs/queued-heavy.sh)" = 555 ] && [[ "$o" == *"updated to origin/main"* ]]'
# Control: the REPO copy runs (not the installed one) on the same setup: the installed copy is not touched.
qh_self10676 selfrepo
run5923 selfrepo
ok "#10676 control: a run of any copy other than the installed one never writes the installed copy" '[ "$rc" = 0 ] && [ "$(lh5923 selfrepo)" = "$(lm5923 selfrepo)" ] && [ "$(ib10676 selfrepo)" = "$V1_10676" ] && [ ! -e $S/l5923-selfrepo/.cache/claude-handoffs/queued-heavy.sh.bak ]'
# A newer main copy whose QH_QUEUE_FILES names a lib file the lib checkout does not have at origin/main's version:
# not installed, though this copy's own two files match (the lib is not moved, its cut-guard.sh being main's).
d10676=$S/l5923-self/work/kosmos-bc-main-4610; h10676=$($GE git -C $d10676 rev-parse HEAD); $GE git -C $d10676 checkout -q --detach refs/remotes/origin/main
sed 's#^QH_QUEUE_FILES="\(.*\)"$#QH_QUEUE_FILES="\1 tools/lib/extra10676.sh"#' $d10676/tools/queued-heavy.sh > $S/v4-10676.sh && cp $S/v4-10676.sh $d10676/tools/queued-heavy.sh && echo '# extra lib file (#10676)' > $d10676/tools/lib/extra10676.sh
$GE git -C $d10676 add -A && $GE git -C $d10676 -c user.name=t -c user.email=t@t -c commit.gpgsign=false commit -qm v4 && $GE git -C $d10676 update-ref refs/remotes/origin/main HEAD && $GE git -C $d10676 checkout -q --detach $h10676
V3_10676=$(ib10676 self); rm -f $S/l5923-self-ran; run10676 self
ok "#10676: a newer copy that loads a lib file the lib does not have at main's version is not installed (its own list is read from its blob)" '[ "$rc" = 0 ] && [ -e $S/l5923-self-ran ] && grep -q "extra10676" $S/v4-10676.sh && [ "$(ib10676 self)" = "$V3_10676" ] && [[ "$o" == *"not updated (its lib"*"does not have origin/main'"'"'s queue files)"* ]]'
# QUEUED_HEAVY_LIB names the lib (here the same fixture checkout): not the default shared checkout, so the copy is
# never written.
qh_self10676 selfset; SET10676=$S/l5923-selfset/work/kosmos-bc-main-4610
run10676 selfset QUEUED_HEAVY_LIB=$SET10676
ok "#10676: with QUEUED_HEAVY_LIB set, the installed copy is never written" '[ "$rc" = 0 ] && [ -e $S/l5923-selfset-ran ] && [ "$(ib10676 selfset)" = "$V1_10676" ] && [ ! -e $S/l5923-selfset/.cache/claude-handoffs/queued-heavy.sh.bak ] && [[ "$o" != *"installed copy"* ]]'
# A hold file beside the copy keeps it as it is (the way to stay on an older copy); without it the next join updates.
qh_self10676 selfhold; : > $S/l5923-selfhold/.cache/claude-handoffs/queued-heavy.sh.hold
run10676 selfhold
ok "#10676: a queued-heavy.sh.hold file beside the copy stops the update, and the line names it" '[ "$rc" = 0 ] && [ -e $S/l5923-selfhold-ran ] && [ "$(ib10676 selfhold)" = "$V1_10676" ] && [[ "$o" == *"not updated"*".hold exists"* ]]'
rm -f $S/l5923-selfhold/.cache/claude-handoffs/queued-heavy.sh.hold; run10676 selfhold
ok "#10676 control: with the hold file gone, the next join updates the copy" '[ "$rc" = 0 ] && [ "$(ib10676 selfhold)" = "$(mb10676 selfhold)" ] && [[ "$o" == *"updated to origin/main"* ]]'
# An installed copy origin/main never had (installed from a branch, or edited by hand): said, left alone.
qh_self10676 selfhand; chmod 755 $S/l5923-selfhand/.cache/claude-handoffs/queued-heavy.sh; echo '# a hand edit' >> $S/l5923-selfhand/.cache/claude-handoffs/queued-heavy.sh; HAND10676=$(ib10676 selfhand)
run10676 selfhand
ok "#10676: an installed copy that is no version origin/main had is left alone, and the line says why" '[ "$rc" = 0 ] && [ "$(ib10676 selfhand)" = "$HAND10676" ] && [[ "$o" == *"not updated"*"installed from elsewhere"* ]] && [ ! -e $S/l5923-selfhand/.cache/claude-handoffs/queued-heavy.sh.bak ]'
run10676 selfhand
ok "#10676: the same refusal is not said again within 10 min, and the stamp keeps the history verdict with the origin/main commit" '[ "$rc" = 0 ] && [[ "$o" != *"installed copy"* ]] && [ "$(ib10676 selfhand)" = "$HAND10676" ] && [[ "$(cat $S/l5923-selfhand/.cache/claude-handoffs/.queued-heavy-update-said)" == *" history $($GE git -C $S/l5923-selfhand/work/kosmos-bc-main-4610 rev-parse refs/remotes/origin/main)" ]]'
perl -e '$t = time - 660; utime $t, $t, shift' $S/l5923-selfhand/.cache/claude-handoffs/.queued-heavy-update-said
run10676 selfhand
ok "#10676 control: an 11-minute-old refusal is said again" '[ "$rc" = 0 ] && [[ "$o" == *"not updated"*"installed from elsewhere"* ]]'
# The lib check did not move the lib (a machine claim is present): the copy stays with the lib it was written for.
qh_self10676 selfstay; mkdir -p $S/ml5923-selfstay && : > $S/ml5923-selfstay/machine-claim
run10676 selfstay KOSMOS_IGNORE_MACHINE_CLAIM=1
ok "#10676: a lib whose queue files differ from origin/main's (the check did not move it) leaves the installed copy as it is, says why, and the run runs" '[ "$rc" = 0 ] && [ -e $S/l5923-selfstay-ran ] && [ "$(lh5923 selfstay)" != "$(lm5923 selfstay)" ] && [ "$(ib10676 selfstay)" = "$V1_10676" ] && [[ "$o" == *"not updated (its lib"*"does not have origin/main'"'"'s queue files)"* ]]'
# The claim is gone a minute later: the next join moves the lib and updates the copy, though the refusal above was
# said under 10 min ago (the stamp limits the line, never the retry).
rm -f $S/ml5923-selfstay/machine-claim $S/l5923-selfstay-ran; run10676 selfstay
ok "#10676: a refusal said under 10 min ago does not stop the next join from updating once the lib has main's files" '[ "$rc" = 0 ] && [ -e $S/l5923-selfstay-ran ] && [ "$(lh5923 selfstay)" = "$(lm5923 selfstay)" ] && [ "$(ib10676 selfstay)" = "$(mb10676 selfstay)" ] && [[ "$o" == *"updated to origin/main"* ]]'
# origin/main's copy does not parse: never installed.
printf '#!/bin/bash\nQH_QUEUE_FILES="tools/lib/cut-guard.sh tools/lib/process-fixture.sh"\nif then fi (\n' > $S/bad10676.sh; qh_self10676 selfbad $S/bad10676.sh
run10676 selfbad
ok "#10676: origin/main's copy that does not parse is not installed, and nothing is left beside the copy" '[ "$rc" = 0 ] && [ "$(ib10676 selfbad)" = "$V1_10676" ] && [[ "$o" == *"does not parse"* ]] && [ -z "$(ls $S/l5923-selfbad/.cache/claude-handoffs | grep "\.new\.\|\.bak")" ]'
# origin/main's copy whose QH_QUEUE_FILES line cannot be read (renamed here): not installed, rather than checking
# only this copy's list.
sed 's/^QH_QUEUE_FILES=/QH_LIB_FILES=/' "$REAL_QH" > $S/noqf10676.sh; qh_self10676 selfnoqf $S/noqf10676.sh
run10676 selfnoqf
ok "#10676: origin/main's copy whose QH_QUEUE_FILES line cannot be read is not installed" '[ "$rc" = 0 ] && ! grep -q "^QH_QUEUE_FILES=" $S/noqf10676.sh && [ "$(ib10676 selfnoqf)" = "$V1_10676" ] && [[ "$o" == *"could not read origin/main'"'"'s QH_QUEUE_FILES line"* ]]'
# origin/main's QH_QUEUE_FILES names a glob: not installed (the lists are split unquoted into pathspecs).
sed 's#^QH_QUEUE_FILES="\(.*\)"$#QH_QUEUE_FILES="\1 tools/lib/*.sh"#' "$REAL_QH" > $S/glob10676.sh; qh_self10676 selfglob $S/glob10676.sh
run10676 selfglob
ok "#10676: origin/main's copy whose QH_QUEUE_FILES holds a glob character is not installed" '[ "$rc" = 0 ] && grep -q "^QH_QUEUE_FILES=.*tools/lib/\*\.sh" $S/glob10676.sh && [ "$(ib10676 selfglob)" = "$V1_10676" ] && [[ "$o" == *"holds a glob character"* ]]'
# The copy changes between the checks and the swap (a cp on PATH that alters the copy it keeps aside stands in for a
# hand install in that moment): refused, the copy left as it is. A chmod that fails on the new file: refused too.
mkdir -p $S/shim10676 $S/shimc10676
printf '#!/bin/bash\ncase "$*" in *.bak.*) /bin/cp "$@" && /bin/chmod u+w "${@: -1}" && echo "# changed by hand" >> "${@: -1}" ;; *) exec /bin/cp "$@" ;; esac\n' > $S/shim10676/cp
printf '#!/bin/bash\ncase "$*" in *.new.*) exit 1 ;; *) exec /bin/chmod "$@" ;; esac\n' > $S/shimc10676/chmod
chmod +x $S/shim10676/cp $S/shimc10676/chmod
qh_self10676 selfchg; run10676 selfchg PATH=$S/shim10676:$PATH
ok "#10676: a copy that changes while it is being updated is refused and left as it is, with nothing left beside it" '[ "$rc" = 0 ] && [ "$(ib10676 selfchg)" = "$V1_10676" ] && [[ "$o" == *"it changed while being updated"* ]] && [ -z "$(ls $S/l5923-selfchg/.cache/claude-handoffs | grep "\.new\.\|\.bak")" ]'
qh_self10676 selfmode; run10676 selfmode PATH=$S/shimc10676:$PATH
ok "#10676: a chmod that fails on the new copy refuses the update" '[ "$rc" = 0 ] && [ "$(ib10676 selfmode)" = "$V1_10676" ] && [[ "$o" == *"could not set mode 555"* ]] && [ -z "$(ls $S/l5923-selfmode/.cache/claude-handoffs | grep "\.new\.\|\.bak")" ]'
# The installed path is a link to a copy elsewhere: left alone (the link is someone's choice of what to run).
qh_self10676 selflink; mv $S/l5923-selflink/.cache/claude-handoffs/queued-heavy.sh $S/selflink10676.sh && ln -s $S/selflink10676.sh $S/l5923-selflink/.cache/claude-handoffs/queued-heavy.sh
run10676 selflink
ok "#10676: an installed path that is a link is not replaced, and the line says so" '[ "$rc" = 0 ] && [ -L $S/l5923-selflink/.cache/claude-handoffs/queued-heavy.sh ] && [ "$($GE git hash-object --no-filters -- $S/selflink10676.sh)" = "$V1_10676" ] && [[ "$o" == *"not updated (it is a link)"* ]]'
qh_nogit5923 $S/l5923-nogit; printf '1 0 /sbin/launchd\n' > $S/ps5923-nogit
NOGIT_BEFORE=$($GE git -C $S/l5923-nogit/work rev-parse HEAD)
run5923 nogit
ok "#5923: a lib folder with no .git inside a behind, detached repo: that ENCLOSING repo is never moved, and the run runs" '[ "$rc" = 0 ] && [ -e $S/l5923-nogit-ran ] && [ "$($GE git -C $S/l5923-nogit/work rev-parse HEAD)" = "$NOGIT_BEFORE" ] && [[ "$o" != *moved* ]]'
# Iteration 19: the same, but the lib folder has a .git that is not a repo (an empty directory), so the guard above
# does not apply and only the git ceiling keeps git from walking up. Red without GIT_CEILING_DIRECTORIES.
qh_nogit5923 $S/l5923-emptygit; mkdir $S/l5923-emptygit/work/kosmos-bc-main-4610/.git; printf '1 0 /sbin/launchd\n' > $S/ps5923-emptygit
EMPTYGIT_BEFORE=$($GE git -C $S/l5923-emptygit/work rev-parse HEAD)
run5923 emptygit
ok "#5923: a lib whose .git is not a repo: git does not walk up, the enclosing repo is never moved, the line says git could not read it" '[ "$rc" = 0 ] && [ -e $S/l5923-emptygit-ran ] && [ "$($GE git -C $S/l5923-emptygit/work rev-parse HEAD)" = "$EMPTYGIT_BEFORE" ] && [[ "$o" != *moved* ]] && [[ "$o" == *"git could not read this checkout"* ]]'
# #10865: the marker's pid must be live (this test's own shell): a dead waiter's marker no longer blocks (arm mkdead).
mkdir -p $S/ml5923-mk && : > $S/ml5923-mk/suitewait.$$
run5923 mk
ok "#5923: a queue marker present: NOT moved, says which, joins on the old lib and runs" '[ "$rc" = 0 ] && [ -e $S/l5923-mk-ran ] && [ "$(lh5923 mk)" != "$(lm5923 mk)" ] && [[ "$o" == *"DIFFERS"*"not moved (a queue marker is present (suitewait.$$))"* ]]'
sh -c 'exit 0' & DEADW10865=$!; wait $DEADW10865
mkdir -p $S/ml5923-mkdead && : > $S/ml5923-mkdead/suitewait.$DEADW10865 && : > $S/ml5923-mkdead/suitewait.$$.tmp.1
run5923 mkdead
ok "#10865: the marker of a waiter whose pid is gone does not block, a half-written one (.tmp.) still does" '[ "$rc" = 0 ] && ! kill -0 $DEADW10865 2>/dev/null && [ "$(lh5923 mkdead)" != "$(lm5923 mkdead)" ] && [[ "$o" == *"not moved (a queue marker is present (suitewait.$$.tmp.1))"* ]]'
rm -f $S/ml5923-mkdead/suitewait.$$.tmp.1; run5923 mkdead
ok "#10865: ... and with only the dead waiter's marker left, the lib moves" '[ "$rc" = 0 ] && [ "$(lh5923 mkdead)" = "$(lm5923 mkdead)" ] && [[ "$o" == *moved* ]]'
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
# Past the bound (0 here) the join drains: it waits outside the queue, registered, its command not run and the lib not
# moved while the old run is listed; once that run is gone from the process list it moves the lib and runs.
printf '4242 1 /bin/bash /x/queued-heavy.sh --queued-args /tmp/queued-heavy-args.x\n' > $S/ps5923-dr; DR_OLD=$(lh5923 dr)
( run5923 dr QUEUED_HEAVY_LIB_DRAIN_S=0 QUEUED_HEAVY_LIB_DRAIN_POLL_S=1; printf '%s\n' "$o" > $S/dr10865.out; echo "$rc" > $S/dr10865.rc ) &
DRR10865=$!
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
perl -e 'select(undef, undef, undef, 600)' & PEER10865=$!   # #6710: a bounded wait, killed by pid below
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
TRR10865=$!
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
mkdir -p $S/ml5923-qref; echo "$(key10865 qref) $(( $(date +%s) - 3600 ))" > $S/ml5923-qref/qh-libdrift
run5923 qref QH_TEST_CWD="cat $S/cwd5923-qref"
ok "#10865: busy plus a process inside the checkout: does not drain, runs, names the other reason, restarts the drift clock" '[ "$rc" = 0 ] && [ -e $S/l5923-qref-ran ] && [[ "$o" != *"waits OUTSIDE"* ]] && [[ "$o" == *"not moved (a process is working inside it (pid 4247))"* ]] && [ "$(awk "{print \$2}" $S/ml5923-qref/qh-libdrift)" -ge "$(( $(date +%s) - 60 ))" ]'
run5923 qref
ok "#10865: ... and the next join, busy only, finds the drift young and does not drain" '[ "$rc" = 0 ] && [[ "$o" != *"waits OUTSIDE"* ]] && [[ "$o" == *"it has differed for 0 min"* ]]'
# A light run past the bound joins as before.
printf '4242 1 /bin/bash /x/queued-heavy.sh --queued-args /tmp/queued-heavy-args.x\n' > $S/ps5923-light; mkdir -p $S/ml5923-light
o=$(env -u QUEUED_HEAVY_LIB HOME=$S/l5923-light KOSMOS_RUN_MARKER_DIR=$S/ml5923-light QH_TEST_PS="cat $S/ps5923-light" QH_TEST_CWD="cat $S/cwd5923" QUEUED_HEAVY_LIB_DRAIN_S=0 perl -e 'alarm(shift); exec @ARGV or die' "$QH_DEADLINE" /bin/bash "$REAL_QH" --light "lib-light" touch $S/l5923-light-ran 2>&1); rc=$?
ok "#10865: a light run past the bound does not wait outside the queue, says so, and runs" '[ "$rc" = 0 ] && [ -e $S/l5923-light-ran ] && [[ "$o" != *"waits OUTSIDE"* ]] && [[ "$o" == *"a light run does not wait for the lib to move"* ]] && ! ls $S/ml5923-light/qh-drain.* >/dev/null 2>&1'
# The cap: a queue that never empties. The drain gives up at QUEUED_HEAVY_LIB_DRAIN_MAX_S, restarts the drift clock, and
# the run joins on the old lib.
key10865() { local d=$S/l5923-$1/work/kosmos-bc-main-4610 f k=""; for f in cut-guard.sh process-fixture.sh; do k="${k:+$k,}$($GE git -C $d rev-parse HEAD:tools/lib/$f | cut -c1-12)"; done; printf '%s' "$k"; }
printf '4242 1 /bin/bash /x/queued-heavy.sh --queued-args /tmp/queued-heavy-args.x\n' > $S/ps5923-cap
mkdir -p $S/ml5923-cap; echo "$(key10865 cap) $(( $(date +%s) - 3600 ))" > $S/ml5923-cap/qh-libdrift   # the right key, an hour old: only the cap path can bring it to now
run5923 cap QUEUED_HEAVY_LIB_DRAIN_S=60 QUEUED_HEAVY_LIB_DRAIN_MAX_S=2 QUEUED_HEAVY_LIB_DRAIN_POLL_S=1
ok "#10865: a drain that never empties gives up at its cap, says so, restarts the clock and runs on the old lib" '[ "$rc" = 0 ] && [ -e $S/l5923-cap-ran ] && [ "$(lh5923 cap)" != "$(lm5923 cap)" ] && [[ "$o" == *"waits OUTSIDE the queue"* ]] && [[ "$o" == *"never did, so the drift clock starts again"* ]] && ! ls $S/ml5923-cap/qh-drain.* >/dev/null 2>&1 && [ "$(awk "{print \$2}" $S/ml5923-cap/qh-libdrift)" -ge "$(( $(date +%s) - 60 ))" ]'
printf '4242 1 /bin/bash /x/queued-heavy.sh --queued-args /tmp/queued-heavy-args.x\n' > $S/ps5923-ps
run5923 ps
ok "#5923: another queued-heavy.sh live (a waiter after its re-exec): NOT moved, names its pid" '[ "$rc" = 0 ] && [ "$(lh5923 ps)" != "$(lm5923 ps)" ] && [[ "$o" == *"another queued-heavy.sh is live (pid 4242)"* ]]'
printf '4243 1 zsh -c bash /x/queued-heavy.sh "x" true\n4244 1 grep queued-heavy.sh\n4245 1 /bin/bash /x/not-queued-heavy.sh\n' > $S/ps5923-sh
run5923 sh
ok "#5923 CONTROL: a shell of the CALLER or a grep naming queued-heavy.sh is not a waiter, so the move happens" '[ "$rc" = 0 ] && [ "$(lh5923 sh)" = "$(lm5923 sh)" ] && [[ "$o" == *moved* ]]'
mkdir -p $S/ml5923-set; o=$(HOME=$S/nowhere KOSMOS_RUN_MARKER_DIR=$S/ml5923-set QH_TEST_PS="cat $S/ps5923-set" QUEUED_HEAVY_LIB=$S/l5923-set/work/kosmos-bc-main-4610 perl -e 'alarm(shift); exec @ARGV or die' "$QH_DEADLINE" /bin/bash "$REAL_QH" "lib-set" true 2>&1); rc=$?
ok "#5923: a checkout named by QUEUED_HEAVY_LIB is reported, never moved" '[ "$rc" = 0 ] && [ "$(lh5923 set)" != "$(lm5923 set)" ] && [[ "$o" == *"not moved (it is not the default shared checkout)"* ]]'
echo '# local' >> $S/l5923-dirty/work/kosmos-bc-main-4610/tools/lib/process-fixture.sh
run5923 dirty
ok "#5923: a checkout with local changes is not moved and keeps them" '[ "$rc" = 0 ] && [ "$(lh5923 dirty)" != "$(lm5923 dirty)" ] && [[ "$o" == *"not moved (it has local changes)"* ]] && tail -1 $S/l5923-dirty/work/kosmos-bc-main-4610/tools/lib/process-fixture.sh | grep -q local'
run5923 nops QH_TEST_PS=false
ok "#5923: a process list that fails is not read as nothing live: NOT moved, says so" '[ "$rc" = 0 ] && [ "$(lh5923 nops)" != "$(lm5923 nops)" ] && [[ "$o" == *"not moved (could not list processes)"* ]]'
printf 'p1\nn/\np4246\nn%s/tools\n' "$(cd $S/l5923-cwd/work/kosmos-bc-main-4610 && pwd -P)" > $S/cwd5923-in   # lsof prints the resolved path
run5923 cwd QH_TEST_CWD="cat $S/cwd5923-in"
ok "#5923: a process working inside the checkout blocks the move (a move replaces the whole tree)" '[ "$rc" = 0 ] && [ "$(lh5923 cwd)" != "$(lm5923 cwd)" ] && [[ "$o" == *"not moved (a process is working inside it (pid 4246))"* ]]'
run5923 nocwd QH_TEST_CWD=false
ok "#5923: a working-directory probe that fails blocks the move and says so" '[ "$rc" = 0 ] && [ "$(lh5923 nocwd)" != "$(lm5923 nocwd)" ] && [[ "$o" == *"not moved (could not list working directories)"* ]]'
# A lib lock left by a holder whose pid now runs another command (here the test's own live holder H) is taken over at once.
mkdir -p $S/ml5923-reuse/queued-heavy-lib.lock && echo $H > $S/ml5923-reuse/queued-heavy-lib.lock/pid && echo "a holder long gone" > $S/ml5923-reuse/queued-heavy-lib.lock/cmd
run5923 reuse
ok "#5923: a lib lock whose pid was reused by another command is taken over, and the run moves the lib" '[ "$rc" = 0 ] && [ "$(lh5923 reuse)" = "$(lm5923 reuse)" ] && [[ "$o" == *moved* ]] && [[ "$o" != *"stayed taken"* ]] && kill -0 $H'
# A lib lock whose holder has died is taken over at once.
sh -c 'exit 0' & DEAD5923=$!; wait $DEAD5923
mkdir -p $S/ml5923-dead/queued-heavy-lib.lock && echo $DEAD5923 > $S/ml5923-dead/queued-heavy-lib.lock/pid
run5923 dead
ok "#5923: a lib lock whose holder has died is taken over, and the run moves the lib" '[ "$rc" = 0 ] && [ "$(lh5923 dead)" = "$(lm5923 dead)" ] && [[ "$o" != *"stayed taken"* ]] && ! kill -0 $DEAD5923 2>/dev/null'
# Iteration 19: the holder died but the git it started is still checking out (git runs in its own group). The lock is
# NOT taken over until that git exits, so no joiner loads a half-written lib. A sleep stands in for the live git and
# ends after 3 s; the joiner must wait for it, then take over and move.
sh -c 'exit 0' & DEADG5923=$!; wait $DEADG5923
perl -e 'select(undef, undef, undef, 60)' & GIT5923=$!   # #6710: a bounded wait, not a `sleep`, so a stray `pkill -f sleep` cannot end this live-git stand-in (killed by pid at the held check below)
# Iteration 25: the shape production writes, gitcmd (what that pid runs) before gitpid, so the matching-command branch
# is the one exercised; with no gitcmd the arm would only reach the ps-failed branch.
mkdir -p $S/ml5923-gitlive/queued-heavy-lib.lock && echo $DEADG5923 > $S/ml5923-gitlive/queued-heavy-lib.lock/pid \
  && ps -ww -o command= -p $GIT5923 > $S/ml5923-gitlive/queued-heavy-lib.lock/gitcmd && echo $GIT5923 > $S/ml5923-gitlive/queued-heavy-lib.lock/gitpid
GL_OLD5923=$(lh5923 gitlive)
( run5923 gitlive; printf '%s\n' "$o" > $S/gitlive5923.out; echo "$rc" > $S/gitlive5923.rc ) &
GLR5923=$!
# Checked once the joiner is IN its lock loop (as the live arm does), never on a timer a slow box could beat: past
# perl and the re-exec, then sleeping between lock reads, which it only does while it has NOT taken the lock.
until_true 30 'glw5923="$(joiner_under $GLR5923)"'   # kosmos#9191: this arm's own joiner, not the oldest of the path
until_true 30 '[ -n "$glw5923" ] && pgrep -P "$glw5923" -x sleep >/dev/null'; gl_inloop5923=$?
if [ "$gl_inloop5923" = 0 ] && [ "$(cat $S/ml5923-gitlive/queued-heavy-lib.lock/pid 2>/dev/null)" = "$DEADG5923" ] && [ "$(lh5923 gitlive)" = "$GL_OLD5923" ]; then gl_held5923=held; else gl_held5923=taken; fi
kill $GIT5923 2>/dev/null; wait $GIT5923 2>/dev/null; wait $GLR5923
ok "#5923: a dead holder whose git is still checking out keeps the lock while that git lives, then the run takes over and moves" '[ "$gl_held5923" = held ] && [ "$(cat $S/gitlive5923.rc)" = 0 ] && [ "$(lh5923 gitlive)" = "$(lm5923 gitlive)" ] && ! grep -q "stayed taken" $S/gitlive5923.out'
# Iteration 21: the instant before the pid reaches the lock (or a reused gitpid): no gitpid at all, but the lib's
# index.lock exists, as it does for any running checkout. Not taken over until it is gone (removed here after 6 s).
sh -c 'exit 0' & DEADI5923=$!; wait $DEADI5923
mkdir -p $S/ml5923-idxlock/queued-heavy-lib.lock && echo $DEADI5923 > $S/ml5923-idxlock/queued-heavy-lib.lock/pid
IDX5923="$($GE git -C $S/l5923-idxlock/work/kosmos-bc-main-4610 rev-parse --absolute-git-dir)/index.lock"; : > "$IDX5923"
IL_OLD5923=$(lh5923 idxlock)
( run5923 idxlock; printf '%s\n' "$o" > $S/idxlock5923.out; echo "$rc" > $S/idxlock5923.rc ) &
ILR5923=$!
until_true 30 'ilw5923="$(joiner_under $ILR5923)"'   # kosmos#9191: this arm's own joiner
until_true 30 '[ -n "$ilw5923" ] && pgrep -P "$ilw5923" -x sleep >/dev/null'; il_inloop5923=$?
if [ "$il_inloop5923" = 0 ] && [ "$(cat $S/ml5923-idxlock/queued-heavy-lib.lock/pid 2>/dev/null)" = "$DEADI5923" ] && [ "$(lh5923 idxlock)" = "$IL_OLD5923" ]; then il_held5923=held; else il_held5923=taken; fi
rm -f "$IDX5923"; wait $ILR5923
ok "#5923: a dead holder with no gitpid but a live index.lock keeps the lock until index.lock is gone, then the run takes over and moves" '[ "$il_held5923" = held ] && [ "$(cat $S/idxlock5923.rc)" = 0 ] && [ "$(lh5923 idxlock)" = "$(lm5923 idxlock)" ] && ! grep -q "stayed taken" $S/idxlock5923.out'
# Iteration 23: the dead holder's gitpid now names an UNRELATED live process (a reused pid): its recorded gitcmd does not
# match what that pid runs, so it is not that git, and the run takes the lock over at once instead of waiting 5 minutes.
sh -c 'exit 0' & DEADR5923=$!; wait $DEADR5923
perl -e 'select(undef, undef, undef, 600)' & OTHER5923=$!   # #6710: a 600 s bounded wait, not a `sleep` (stray `pkill -f sleep`); iteration 25: outlives the run's deadline, so a wrong hold cannot end by itself and pass
mkdir -p $S/ml5923-gitreuse/queued-heavy-lib.lock && echo $DEADR5923 > $S/ml5923-gitreuse/queued-heavy-lib.lock/pid \
  && echo $OTHER5923 > $S/ml5923-gitreuse/queued-heavy-lib.lock/gitpid && echo "/bin/bash /x/queued-heavy.sh lib-gone" > $S/ml5923-gitreuse/queued-heavy-lib.lock/gitcmd
gr_t0_5923=$(date +%s)
run5923 gitreuse
gr_secs5923=$(( $(date +%s) - gr_t0_5923 ))
kill $OTHER5923 2>/dev/null; wait $OTHER5923 2>/dev/null
ok "#5923: a dead holder's gitpid reused by an unrelated live process does not hold the lock; the run takes over at once and moves" '[ "$rc" = 0 ] && [ "$gr_secs5923" -lt 60 ] && [ "$(lh5923 gitreuse)" = "$(lm5923 gitreuse)" ] && [[ "$o" != *"stayed taken"* ]] && [ ! -e $S/ml5923-gitreuse/queued-heavy-lib.lock ]'
# A checkout AHEAD of origin/main (a lib fix not merged yet) differs too, and is never moved back.
d5923=$S/l5923-ahead/work/kosmos-bc-main-4610; $GE git -C $d5923 checkout -q --detach origin/main && echo '# ahead' >> $d5923/tools/lib/cut-guard.sh && $GE git -C $d5923 -c user.name=t -c user.email=t@t -c commit.gpgsign=false commit -qam ahead
run5923 ahead
ok "#5923: a checkout ahead of origin/main is not moved back, and the line says so" '[ "$rc" = 0 ] && [ "$(lh5923 ahead)" != "$(lm5923 ahead)" ] && [[ "$o" == *"not moved (its commit is not behind origin/main (ahead or diverged))"* ]]'
GC5923="-c user.name=t -c user.email=t@t -c commit.gpgsign=false"
# Behind origin/main by a commit that leaves both queue files alone: the files match, so nothing moves (the measure is
# the files, not commit distance).
d5923=$S/l5923-same/work/kosmos-bc-main-4610; $GE git -C $d5923 checkout -q --detach origin/main && echo x > $d5923/README && $GE git -C $d5923 add README && $GE git -C $d5923 $GC5923 commit -qm readme && $GE git -C $d5923 update-ref refs/remotes/origin/main HEAD && $GE git -C $d5923 checkout -q --detach HEAD~1
run5923 same
ok "#5923: behind origin/main but with both queue files identical: says they match, moves nothing" '[ "$rc" = 0 ] && [ "$(lh5923 same)" != "$(lm5923 same)" ] && [[ "$o" == *"files match origin/main"* ]] && [[ "$o" != *moved* ]]'
$GE git -C $S/l5923-branch/work/kosmos-bc-main-4610 checkout -q -b side5923
run5923 branch
ok "#5923: a checkout on a branch is not moved" '[ "$rc" = 0 ] && [ "$(lh5923 branch)" != "$(lm5923 branch)" ] && [[ "$o" == *"not moved (it is on a branch, not detached)"* ]]'
mkdir -p $S/ml5923-claim && : > $S/ml5923-claim/machine-claim
run5923 claim KOSMOS_IGNORE_MACHINE_CLAIM=1
ok "#5923: a machine claim blocks the move like a waiter marker" '[ "$(lh5923 claim)" != "$(lm5923 claim)" ] && [[ "$o" == *"not moved (a queue marker is present (machine-claim))"* ]]'
# The INSTALLED copy (in this HOME's .cache) names a function origin/main's lib lacks: no move, and the line names it.
for n in inst instold; do qh_lib5923 $S/l5923-$n; printf '1 0 /sbin/launchd\n' > $S/ps5923-$n; mkdir -p $S/l5923-$n/.cache/claude-handoffs; done
printf '#!/bin/bash\nQH_NEED_BASE="kosmos_wait_until_clear kosmos_gone_fn5923"\n' > $S/l5923-inst/.cache/claude-handoffs/queued-heavy.sh
run5923 inst
ok "#5923: the installed copy needs a function origin/main's lib lacks: not moved, names it, the run runs" '[ "$rc" = 0 ] && [ -e $S/l5923-inst-ran ] && [ "$(lh5923 inst)" != "$(lm5923 inst)" ] && [[ "$o" == *"has no kosmos_gone_fn5923, which the installed copy"* ]]'
# An installed copy older than this check (no QH_NEED_BASE line): its needs are unknown, so no move.
printf '#!/bin/bash\necho old\n' > $S/l5923-instold/.cache/claude-handoffs/queued-heavy.sh
run5923 instold
ok "#5923: an installed copy that predates the check blocks the move until it is reinstalled" '[ "$rc" = 0 ] && [ "$(lh5923 instold)" != "$(lm5923 instold)" ] && [[ "$o" == *"predates this check"* ]]'
# origin/main's lib dropped a function this copy calls: moving would make every later join exit 3, so it does not move.
d5923=$S/l5923-need/work/kosmos-bc-main-4610; $GE git -C $d5923 checkout -q --detach origin/main && sed -i.bak 's/^kosmos_release_machine()/kosmos_release_machine_gone()/' $d5923/tools/lib/cut-guard.sh && rm -f $d5923/tools/lib/cut-guard.sh.bak && $GE git -C $d5923 $GC5923 commit -qam drop && $GE git -C $d5923 update-ref refs/remotes/origin/main HEAD && $GE git -C $d5923 checkout -q --detach HEAD~2
run5923 need
ok "#5923: origin/main's lib lacks a function this copy calls: not moved, names it, and the run still runs" '[ "$rc" = 0 ] && [ -e $S/l5923-need-ran ] && [ "$(lh5923 need)" != "$(lm5923 need)" ] && [[ "$o" == *"has no kosmos_release_machine, which this copy calls"* ]]'
printf '1 0 /sbin/launchd\n4247 1 /x/queued-heavy.sh --queued-args /tmp/queued-heavy-args.y\n' > $S/ps5923-psx
run5923 psx
ok "#5923: a waiter run directly as its own command (argv[0] is the script) also blocks the move" '[ "$(lh5923 psx)" != "$(lm5923 psx)" ] && [[ "$o" == *"another queued-heavy.sh is live (pid 4247)"* ]]'
# A lock with no pid file at all (a holder killed between its mkdir and its pid write) is taken over after 20 reads.
mkdir -p $S/ml5923-nopid/queued-heavy-lib.lock
run5923 nopid
ok "#5923: a lib lock with no pid is taken over after its consecutive empty reads, and the run moves the lib" '[ "$rc" = 0 ] && [ "$(lh5923 nopid)" = "$(lm5923 nopid)" ] && [[ "$o" != *"stayed taken"* ]]'
# A lock held by a LIVE holder (this test's H, its command recorded) is respected: the run waits, moves nothing while
# it is held, and goes on once it is released. The arm that proves the takeovers above are not unconditional.
mkdir -p $S/ml5923-live/queued-heavy-lib.lock && ps -ww -o command= -p $H > $S/ml5923-live/queued-heavy-lib.lock/cmd && echo $H > $S/ml5923-live/queued-heavy-lib.lock/pid
( run5923 live; printf '%s\n' "$o" > $S/live5923.out; echo "$rc" > $S/live5923.rc ) &
LIVE5923=$!
# Wait until the wrapper itself is running (re-exec'd, so past perl and its start-up), then give it time to reach the lock.
until_true 30 'wp5923="$(joiner_under $LIVE5923)"'   # kosmos#9191: this arm's own joiner
# Then until it is IN the lock loop: its first sleep (0.5 s between lock reads) is the only one before the lib loads.
until_true 30 '[ -n "$wp5923" ] && pgrep -P "$wp5923" -x sleep >/dev/null'
live_held5923="$(lh5923 live)"; live_waiting5923=0; kill -0 $LIVE5923 2>/dev/null && live_waiting5923=1   # still waiting, not finished
rm -rf $S/ml5923-live/queued-heavy-lib.lock
wait $LIVE5923
ok "#5923: a lib lock held by a live holder is respected (nothing moves while held), and the run moves once it is released" '[ "$live_waiting5923" = 1 ] && [ "$live_held5923" != "$(lm5923 live)" ] && [ "$(cat $S/live5923.rc)" = 0 ] && [ "$(lh5923 live)" = "$(lm5923 live)" ] && grep -q moved $S/live5923.out'
# A default folder that is a git checkout but has no cut-guard.sh does not fall back to the repo's main checkout (a
# move there recreates the file, and a run reading in that instant must not load another lib): it exits 3 at the load.
mkdir -p $S/l5923-nolib/h/work/kosmos-bc-main-4610 && $GE git -C $S/l5923-nolib/h/work/kosmos-bc-main-4610 init -q
qh_repo $S/l5923-nolib/repo 1
o=$(env -u QUEUED_HEAVY_LIB HOME=$S/l5923-nolib/h KOSMOS_RUN_MARKER_DIR=$S/ml5923-nolib perl -e 'alarm(shift); exec @ARGV or die' "$QH_DEADLINE" /bin/bash $S/l5923-nolib/repo/tools/queued-heavy.sh "lib-nolib" touch $S/l5923-nolib-ran 2>&1); rc=$?
ok "#5923: a default folder that is a git checkout without cut-guard.sh exits 3 and does not fall back to the repo's main checkout" '[ "$rc" = 3 ] && [ ! -e $S/l5923-nolib-ran ] && [[ "$o" == *"could not load cut-guard.sh"* ]] && [[ "$o" != *"main checkout"* ]] && [[ "$o" == *"is a git checkout, so the fallback"*"is off for it (#5923)"* ]]'
# A checkout stopped part way (seam: one file changed, rc 1) is put back at the old commit by force, and the line says so.
run5923 mvfail QH_TEST_MOVE_FAIL=1
ok "#5923: a move stopped part way is put back at the old commit, clean, and the line says so" '[ "$rc" = 0 ] && [ "$(lh5923 mvfail)" != "$(lm5923 mvfail)" ] && [ -z "$($GE git -C $S/l5923-mvfail/work/kosmos-bc-main-4610 status --porcelain --untracked-files=no)" ] && [[ "$o" == *"git checkout failed (rc 1) and the checkout was put back at"* ]]'
# A checkout that failed before changing anything, and whose checkout back failed too, is NOT reported as mixed.
run5923 mvkeep QH_TEST_MOVE_FAIL=nochange QH_TEST_RESTORE_FAIL=1
ok "#5923: a failed move that changed nothing, with the checkout back failing too, says unchanged, not MIXED" '[ "$rc" = 0 ] && [ -e $S/l5923-mvkeep-ran ] && [ "$(lh5923 mvkeep)" != "$(lm5923 mvkeep)" ] && [[ "$o" == *"(rc 128) and left the checkout unchanged at"* ]] && [[ "$o" != *MIXED* ]]'
# Its control: a move stopped part way whose checkout back fails is reported MIXED, with the repair command.
run5923 mvmix QH_TEST_MOVE_FAIL=1 QH_TEST_RESTORE_FAIL=1
ok "#5923 CONTROL: a move stopped part way that cannot be put back says FAILED PART WAY, MIXED, and the repair" '[ "$rc" = 0 ] && [[ "$o" == *"FAILED PART WAY (rc 1)"*"may be MIXED; repair with: git -C"*"checkout -f --detach"* ]]'
# No origin/main to compare with: says so, moves nothing, and the run runs.
$GE git -C $S/l5923-noorig/work/kosmos-bc-main-4610 update-ref -d refs/remotes/origin/main
run5923 noorig
ok "#5923: a checkout with no origin/main says so, is not moved, and the run runs" '[ "$rc" = 0 ] && [ -e $S/l5923-noorig-ran ] && [[ "$o" == *"has no origin/main to compare with (#5923)"* ]] && [[ "$o" != *moved* ]]'
# An unwritable marker dir: no lock can be taken there, so the check is skipped, the line says so, and nothing moves.
mkdir -p $S/ml5923-unw && chmod 555 $S/ml5923-unw
# #7086: the wrapper then waits for a turn it cannot take in that dir, so the run ends only at the deadline. The line
# this arm reads is printed before the wait, and the default 240 s cost every validation four minutes.
QH_DEADLINE=15 run5923 unw
chmod 755 $S/ml5923-unw
ok "#5923: an unwritable marker dir skips the check, says the lib is loaded unchecked, and moves nothing" '[ "$(lh5923 unw)" != "$(lm5923 unw)" ] && [[ "$o" == *"is not writable, so the lib is loaded unchecked (#5923)"* ]]'
# Origin/main's lib offers side turns (kosmos_light_side_clear) but lacks a side-lane function this copy then calls.
d5923=$S/l5923-sideneed/work/kosmos-bc-main-4610; $GE git -C $d5923 checkout -q --detach origin/main && sed -i.bak 's/^kosmos_release_light_side()/kosmos_release_light_side_gone()/' $d5923/tools/lib/cut-guard.sh && rm -f $d5923/tools/lib/cut-guard.sh.bak && $GE git -C $d5923 $GC5923 commit -qam drop && $GE git -C $d5923 update-ref refs/remotes/origin/main HEAD && $GE git -C $d5923 checkout -q --detach HEAD~2
run5923 sideneed
ok "#5923: origin/main's lib offers side turns but lacks a side-lane function: not moved, names it, the run runs" '[ "$rc" = 0 ] && [ -e $S/l5923-sideneed-ran ] && [ "$(lh5923 sideneed)" != "$(lm5923 sideneed)" ] && [[ "$o" == *"has no kosmos_release_light_side, which this copy calls"* ]]'
# The REAL ps (no QH_TEST_PS): the run's own pipeline subshell keeps this script's argv and must not read as a waiter.
# QH_TEST_PS_NAME gives the script a name no real waiter on this box carries. Control: a live process of that name blocks.
for n in rp rpc; do qh_lib5923 $S/l5923-$n; mkdir -p $S/ml5923-$n $S/rp5923-$n; cp "$REAL_QH" $S/rp5923-$n/qh5923self-$U.sh; done
o=$(env -u QUEUED_HEAVY_LIB -u QH_TEST_PS HOME=$S/l5923-rp KOSMOS_RUN_MARKER_DIR=$S/ml5923-rp QH_TEST_PS_NAME=qh5923self-$U.sh perl -e 'alarm(shift); exec @ARGV or die' "$QH_DEADLINE" /bin/bash $S/rp5923-rp/qh5923self-$U.sh "lib-rp" true 2>&1); rc=$?
ok "#5923: with the real ps, the run does not count itself or its own subshell, so the move happens" '[ "$rc" = 0 ] && [ "$(lh5923 rp)" = "$(lm5923 rp)" ] && [[ "$o" == *moved* ]]'
mkdir -p $S/rp5923-other && printf '#!/bin/bash\nfor i in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20 21 22 23 24 25 26 27 28 29 30 31 32 33 34 35 36 37 38 39 40 41 42 43 44 45 46 47 48 49 50 51 52 53 54 55 56 57 58 59 60; do sleep 1; done\n' > $S/rp5923-other/qh5923self-$U.sh   # ends by itself within a minute
/bin/bash $S/rp5923-other/qh5923self-$U.sh </dev/null >/dev/null 2>&1 & RP5923=$!
until_true 5 '[[ "$(ps -ww -o command= -p $RP5923)" == *qh5923self-$U.sh* ]]'
o=$(env -u QUEUED_HEAVY_LIB -u QH_TEST_PS HOME=$S/l5923-rpc KOSMOS_RUN_MARKER_DIR=$S/ml5923-rpc QH_TEST_PS_NAME=qh5923self-$U.sh perl -e 'alarm(shift); exec @ARGV or die' "$QH_DEADLINE" /bin/bash $S/rp5923-rpc/qh5923self-$U.sh "lib-rpc" true 2>&1); rc=$?
kill $RP5923 2>/dev/null   # stops the loop; the one-second sleep it is in then ends on its own
ok "#5923 CONTROL: with the real ps, another live process of that name blocks the move and is named" '[ "$rc" = 0 ] && [ "$(lh5923 rpc)" != "$(lm5923 rpc)" ] && [[ "$o" == *"another queued-heavy.sh is live (pid $RP5923)"* ]]'
# The shim itself can fail: a run with the marker dir outside this test's dir is refused before the wrapper starts.
o=$(KOSMOS_RUN_MARKER_DIR=/tmp/not-this-test /bin/bash $QH "escape" true 2>&1); rc=$?
ok "CONTROL: the shim refuses a marker dir outside this test" '[ "$rc" = 99 ] && [[ "$o" == *TEST-REFUSED* ]]'
# kosmos#9217: and the case the header's incident was, markers lost under a HOME that is not this test's.
o=$(unset KOSMOS_RUN_MARKER_DIR; HOME=$S/elsewhere /bin/bash $QH "escape2" true 2>&1); rc=$?
ok "CONTROL: the shim refuses unset markers when HOME is not this test's own" '[ "$rc" = 99 ] && [[ "$o" == *TEST-REFUSED* && "$o" == *HOME* ]]'
# #5064: a MAIN-lane waiter that loses its take keeps its place. A joins first and is made to lose its first take
# (QH_TEST_LOSE_TAKES=1); B joins after it; the box then clears. A must run first. Each scenario has its own marker dir
# under this test's dir, held by the test's fake holder H until it is released.
run5064() {   # run5064 <wrapper> <marker dir>: prints the order the two commands ran in, then A's log
  local q="$1" m="$2"; mkdir -p "$m"; : > "$m.order"
  printf '%s-%s-1 %s %s host queued run (not a cut): fake heavy\n' $H $((NOW-300)) $H $((NOW+1800)) > "$m/machine-claim"
  # #5332: A pauses 5 s after its lost take (QH_TEST_LOST_PAUSE_S), so B's 1 s polls are sure to land while A holds
  # only the place it kept. Without the pause the CONTROL (old code, no kept place) was itself a race and could end
  # "A B" (Angel, 10-05 13:39 and 21:19).
  ( cd /tmp && KOSMOS_RUN_MARKER_DIR="$m" QH_TEST_LOSE_TAKES=1 QH_TEST_LOST_PAUSE_S=5 perl -e 'alarm(shift); exec @ARGV or die' "$QH_DEADLINE" /bin/bash "$q" "A-5064" sh -c "echo A >> $m.order; ls $m | grep -c '^suitewait\.[0-9]*\$' > $m.amarks; sleep 2" > "$m.a" 2>&1 ) & local pa=$!
  until_true 20 "[ -n \"\$(ls $m 2>/dev/null | grep '^suitewait\.[0-9]*$')\" ]" || echo "RUN5064-TIMEOUT: A never queued" >> "$m.order"; sleep 1
  ( cd /tmp && KOSMOS_RUN_MARKER_DIR="$m" perl -e 'alarm(shift); exec @ARGV or die' "$QH_DEADLINE" /bin/bash "$q" "B-5064" sh -c "echo B >> $m.order" > "$m.b" 2>&1 ) & local pb=$!
  # Release the box only once BOTH waiters are queued (review 1: a fixed sleep let a slow B miss its place on a loaded
  # Mac, turning the CONTROL red for the wrong reason).
  # A timeout is written into the order, so the ORDER= arms go red rather than pass on a run that never raced (review 2).
  until_true 20 "[ \$(ls $m 2>/dev/null | grep -c '^suitewait\.[0-9]*$') -ge 2 ]" || echo "RUN5064-TIMEOUT: both waiters never queued" >> "$m.order"; rm -f "$m/machine-claim"
  wait $pa $pb
  printf 'ORDER=%s\n' "$(tr '\n' ' ' < "$m.order")"; cat "$m.a"
}
o=$(run5064 "$REAL_QH" $S/m5064)
ok "#5064: the lost take was really lost (the test seam fired), so the order below means something" '[[ "$o" == *"did not get the turn"* ]]'
ok "#5064: a main-lane waiter that lost its take kept its place and ran before the later joiner" '[[ "$o" == *"ORDER=A B "*  && "$o" != *"re-marked its place"* ]]'
# #5332: a won take gives the place up. While A's command runs only B is queued, so one waiting marker, not two (A's
# own left behind would read as a waiter ahead of everyone who joins after).
ok "#5332: once A's take is won its own queue marker is gone while its command runs (B's alone is left)" '[ "$(cat $S/m5064.amarks 2>/dev/null)" = 1 ]'
# The same scenario on a copy of the wrapper with NEITHER way of keeping the place: no re-mark (#5064) and no kept
# marker through the take (#5332). The later joiner goes first, so the arm above can fail. Since #5332 either one alone
# keeps A's place, so removing only one would leave the order right and prove nothing.
sed -e '/kosmos_mark_suite_waiting "\$QH_JOINED"/d' -e '/export KOSMOS_WAIT_KEEP_MARK=1/d' "$REAL_QH" > $S/qh-no5064.sh
o=$(run5064 $S/qh-no5064.sh $S/m5064n)
ok "#5064 CONTROL: without the re-mark and the kept marker the later joiner runs first (the arm above is not vacuous)" '[[ "$o" == *"ORDER=B A "* ]] && ! grep -q "kosmos_mark_suite_waiting \"\$QH_JOINED\"" $S/qh-no5064.sh && ! grep -q "export KOSMOS_WAIT_KEEP_MARK=1" $S/qh-no5064.sh'
# #5332: the kept marker ALONE keeps the place: the re-mark removed, the order still holds.
sed '/kosmos_mark_suite_waiting "\$QH_JOINED"/d' "$REAL_QH" > $S/qh-keeponly.sh
o=$(run5064 $S/qh-keeponly.sh $S/m5064k)
ok "#5332: with the re-mark removed, the kept marker alone keeps A ahead of the later joiner" '[[ "$o" == *"ORDER=A B "* ]] && grep -q "export KOSMOS_WAIT_KEEP_MARK=1" $S/qh-keeponly.sh && ! grep -q "kosmos_mark_suite_waiting \"\$QH_JOINED\"" $S/qh-keeponly.sh'
# #5331: the teardown never blocks on its capper, even one that is not a group leader AND is stopped (the shape of the
# canary hang: the group kill missed it and an unbounded wait held the claim). Both copies drop the capper's own `set -m`
# so it is not a group leader; the control also keeps the old teardown (group kill, then wait), which hangs.
sed 's/^  set -m$/  :/' "$REAL_QH" > $S/qh-nojc5331.sh
sed -e 's/^  set -m$/  :/' -e 's/^  _qh_stop_capper$/  if [ -n "$CAPPER" ]; then kill -KILL -- "-$CAPPER" 2>\/dev\/null; wait "$CAPPER" 2>\/dev\/null; fi/' "$REAL_QH" > $S/qh-old5331.sh
# The capper is the wrapper's only child with a `sleep 7` of its own (QUEUED_HEAVY_SIDE_POLL_S=7 below): the short-lived
# $(...) subshells the wrapper forks carry the same command line, so a match on that alone could stop the wrong one.
capper_of() { local c k; for c in $(pgrep -P "$1"); do for k in $(pgrep -P "$c"); do [ "$(ps -o command= -p "$k" 2>/dev/null)" = "sleep 7" ] && { echo "$c"; return 0; }; done; done; return 1; }
side5331() {   # $1 the copy, $2 its marker dir, $3 the reap bound in 0.25 s polls: writes 0 (reaped in time), 1 (hung, KILLed)
  # or 2 (never started) to $2.r, and the teardown's seconds to $2.t
  local q="$1" m="$2" w cap r t0 cst
  mkdir -p "$m"; printf '%s-%s-1 %s %s host queued run (not a cut): fake heavy\n' $H $((NOW-300)) $H $((NOW+1800)) > "$m/machine-claim"
  ( cd /tmp && KOSMOS_RUN_MARKER_DIR="$m" QUEUED_HEAVY_SIDE_POLL_S=7 exec /bin/bash "$q" --light "c5331" sleep $((U+3)) ) > "$m.log" 2>&1 & w=$!; BG="$BG $w"
  # kosmos#5839: the capper is taken from the SAME look that found it. A second capper_of could land between its
  # `sleep 7`s (its poll body runs ps and pgrep), come back empty, stop nothing, and let the old teardown release: the
  # control's two CI reds on 2026-10-11 (got 0, by the code: review 1 of #5839). An empty pid, or a stop that did not
  # take, is a run that never raced: 2, which is tried again below.
  echo "attempt (wrapper $w)" >> "$m.why"   # kosmos#6048: kept across a retry (the caller removes only $m and $m.log)
  until_true 40 "grep -q 'SIDE TURN: running' '$m.log' && cap=\$(capper_of $w)" || { kill -KILL $w 2>/dev/null; echo "never started: no side turn or no capper in 40 s" >> "$m.why"; echo 2 > "$m.r"; return; }
  [ -n "$cap" ] || { kill -KILL $w 2>/dev/null; echo "never started: the capper look came back empty" >> "$m.why"; echo 2 > "$m.r"; return; }
  kill -STOP "$cap" 2>/dev/null
  cst="$(ps -o stat= -p "$cap" 2>/dev/null | tr -d ' ')"   # kosmos#6048 review 5: read once, the value that failed is the one recorded
  case "$cst" in T*) ;; *) kill -CONT "$cap" 2>/dev/null; kill -KILL $w 2>/dev/null; echo "never started: the STOP did not show (stat '$cst')" >> "$m.why"; echo 2 > "$m.r"; return ;; esac
  echo "capper $cap stat $(ps -o stat= -p "$cap" 2>/dev/null | tr -d ' '), wrapper $w stat $(ps -o stat= -p "$w" 2>/dev/null | tr -d ' ') before the TERM" >> "$m.why"   # kosmos#6048
  for p in $(pgrep -f "^sleep $((U+3))$"); do kill -KILL $p; done
  kill $w 2>/dev/null; t0=$(date +%s); reap $w "$3"; r=$?; echo $(( $(date +%s) - t0 )) > "$m.t"   # pipe-status-ok
  echo "reap: $REAP_HOW, wrapper exit ${REAP_RC:-?}$([ "${REAP_RC:-}" = 127 ] && echo ' (not this shell'"'"'s child)'), 'claim released' lines by then: $(if [ -f "$m.log" ]; then grep -c 'claim released' "$m.log"; else echo 'no log'; fi)" >> "$m.why"
  # The control's capper is left stopped: KILLed here, only while it is still the copy's subshell (a pid can be reused).
  case "$(ps -o command= -p "$cap" 2>/dev/null)" in *qh-*5331.sh*) kill -KILL "$cap" 2>/dev/null;; esac
  echo $r > "$m.r"
}
# kosmos#6048: the copy under test gets B5331 polls (30 s). A healthy teardown takes about 1 s. When the KILL misses,
# _qh_stop_capper waits out its 10 s loop (longer if this test's TERM lands mid-teardown), then says "did not stop" and
# releases; with 15 s the arm could be cut off before that line, so a red did not say which. With 30 s a missed KILL
# is caught by "did not stop", not by the clock, and a slow release shows its time. The control keeps 15 s: its old
# teardown waits for ever, so a longer bound would only make every run slower.
B5331=120
side5331 $S/qh-nojc5331.sh $S/m5331 $B5331; side5331 $S/qh-old5331.sh $S/m5331c 60
r5331="$(cat $S/m5331.r)"; c5331="$(cat $S/m5331c.r)"
# kosmos#5839: a 2 is a run that never reached its side turn (a busy runner past the 40 s setup), not a teardown that
# released: one more try before judging, for either copy. A 0 or 1 is judged as it came.
if [ "$r5331" = 2 ]; then rm -rf $S/m5331 $S/m5331.log; side5331 $S/qh-nojc5331.sh $S/m5331 $B5331; r5331="$(cat $S/m5331.r)"; fi
if [ "$c5331" = 2 ]; then rm -rf $S/m5331c $S/m5331c.log; side5331 $S/qh-old5331.sh $S/m5331c 60; c5331="$(cat $S/m5331c.r)"; fi
o="$(tail -6 $S/m5331.log 2>/dev/null)"; t5331="$(cat $S/m5331.t 2>/dev/null)"
ok "#5331: a capper that is not a group leader and is stopped is KILLed by pid, so the teardown releases at once (got $r5331: 0 reaped, 1 hung, 2 never started; $(case "$r5331" in (1) echo "not done after";; (2) echo "no teardown, bound";; (*) echo "teardown";; esac) ${t5331:-?} s of $((B5331 / 4)))" '[ "$r5331" = 0 ] && [ ! -e $S/m5331/light-side-claim ] && grep -q "claim released" $S/m5331.log && ! grep -q "did not stop" $S/m5331.log'
# kosmos#5839: the value and the control's own log are printed on a BAD, so a red says which shape it was.
# kosmos#6048: on a BAD the control's whole log and its record (attempts, the capper's state, how reap decided, the wrapper's
# exit status) are printed, and whether the teardown said "claim released": a 0 without that line is a wrapper that died
# (or a reap that misread it), not the old teardown releasing.
o="$(cat $S/m5331c.log 2>/dev/null; echo "teardown said claim released: $(grep -q 'claim released' $S/m5331c.log 2>/dev/null && echo yes || echo no)"; cat $S/m5331c.why 2>/dev/null)"
OTAIL=200   # review 2 of #6048: ok() prints only the last 6 lines otherwise; the record is last, so a cut drops log lines first
ok "#5331 CONTROL: with the old teardown the same capper holds it (the arm above is not vacuous) (got $c5331: 0 reaped, 1 hung, 2 never started)" '[ "$c5331" = 1 ] && grep -q "SIDE TURN: running" $S/m5331c.log'
o=""; OTAIL=""   # kosmos#5839 review 1: a later arm's BAD must not print this control's log (nor take its long tail)
# #5467: a WAITING run must not carry its wrapped command in its own command line (a `pgrep -f browser-checks.sh` in a
# release read a waiter as a running check and waited on it while the waiter waited on the release, 0.7.27). The real
# run, once its turn comes, IS matched. The control runs a copy without the re-exec: there the waiter is matched, so the
# first arm can fail. The pattern names this test's own fake script, so nothing outside this run can match it.
mkdir -p $S/fakebc/tools; printf '#!/bin/bash\nsleep %s\n' $((U+8)) > $S/fakebc/tools/browser-checks.sh; chmod +x $S/fakebc/tools/browser-checks.sh
sed '/^# #5467: while it waits/,/^fi$/d' "$REAL_QH" > $S/qh-no5467.sh
hide5467() {   # $1 the wrapper (or a copy), $2 its marker dir: writes "<waiter matched> <run matched> <args file named>" to $2.r
  local q="$1" m="$2" w wm=n rm=n fm=n
  mkdir -p "$m"; printf '%s-%s-1 %s %s host queued run (not a cut): fake heavy\n' $H $((NOW-300)) $H $((NOW+1800)) > "$m/machine-claim"
  ( cd /tmp && KOSMOS_RUN_MARKER_DIR="$m" exec /bin/bash "$q" "w5467" /bin/bash $S/fakebc/tools/browser-checks.sh ) > "$m.log" 2>&1 & w=$!; BG="$BG $w"
  until_true 30 "[ -e '$m/suitewait.$w' ]" || { kill $w 2>/dev/null; reap $w 40; echo "x x" > "$m.r"; return; }
  pgrep -f "$S/fakebc/tools/browser-checks.sh" >/dev/null && wm=y
  case "$(ps -ww -o command= -p $w 2>/dev/null)" in *"--queued-args $TMPDIR/queued-heavy-args."*) fm=y;; esac   # the file was here (presence control)
  rm -f "$m/machine-claim"
  until_true 30 '! gone $((U+8))' && pgrep -f "$S/fakebc/tools/browser-checks.sh" >/dev/null && rm=y
  for p in $(pgrep -f "^sleep $((U+8))$"); do kill -KILL $p; done; reap $w 60
  echo "$wm $rm $fm" > "$m.r"
}
hide5467 "$REAL_QH" $S/m5467; hide5467 $S/qh-no5467.sh $S/m5467c
r5467="$(cat $S/m5467.r)"; c5467="$(cat $S/m5467c.r)"
ok "#5467: a waiting run's command line does not carry its command, and the real run's does" '[ "${r5467% *}" = "n y" ]'
ok "#5467 CONTROL: without the re-exec the waiter IS matched (the arm above is not vacuous)" '[ "${c5467% *}" = "y y" ] && ! grep -q "queued-args" $S/qh-no5467.sh'
# Review 1: the file is gone once read, and it WAS in this test's TMPDIR (the waiter named it), so "gone" is not "never here".
ok "#5467: the arguments file was written in TMPDIR and is gone once read" '[ "${r5467##* }" = y ] && [ -z "$(ls "$TMPDIR" | grep queued-heavy-args)" ]'
# Review 1: a stale TMPDIR (removed since) falls back to /tmp instead of stopping the run before it waits.
# kosmos#6337: the output goes to a FILE, not $(...): a command substitution waits for every process holding its pipe,
# so a child the wrapper left behind evidently kept it open after the shim's alarm had fired (8 minutes to the 900 s
# cap; inferred from the timing and a standalone reproduction, not seen on the CI run itself). Its own
# 60 s bound (the turn in an empty private marker dir is immediate) says so by name when it trips. It runs $REAL_QH, not
# the $QH shim: the shim execs its own alarm($QH_DEADLINE), and an alarm set after exec REPLACES the pending one, so
# through the shim the 60 s became 240 s (measured). A child the wrapper leaves behind after a trip is not reaped here,
# and may still write to the file after it is read; the arm has already failed by then.
mkdir -p $S/mstale5467; ( cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/mstale5467 TMPDIR=$S/gone-tmpdir exec perl -e 'alarm(shift); exec @ARGV or die' 60 /bin/bash "$REAL_QH" "stale-tmpdir" true > $S/stale5467.out 2>&1 ) & ST5467=$!; own_waiter $ST5467; wait $ST5467; stale5467_rc=$?; unown_waiter $ST5467   # kosmos#9191: listed while it runs (its arguments file is in /tmp; the pid is the waiter's through both execs). As a background job its stdin is now /dev/null and it starts with INT and QUIT ignored; its command is `true`, nothing reads stdin, the wrapper's own terminal check falls back to /dev/tty, and this arm sends no INT, so its outcome is unchanged. Its own marker dir: the fake holder above holds $S/m
o=$(cat $S/stale5467.out); [ "$stale5467_rc" -eq 142 ] && o="$o
TIMED OUT: the stale-TMPDIR run did not take its turn within 60 s (kosmos#6337)"; [ "$stale5467_rc" -ne 0 ] && o="$o
(the stale-TMPDIR run exited $stale5467_rc)"
ok "#5467: a stale TMPDIR falls back to /tmp and the run still takes its turn" '[[ "$o" == *"TURN: running stale-tmpdir"* && "$o" == *"END rc=0"* ]]'
o=$(KOSMOS_RUN_MARKER_DIR=$S/mref5467 perl -e "alarm(20); exec @ARGV" /bin/bash "$REAL_QH" --queued-args "$TMPDIR/queued-heavy-args.x/../escape" 2>&1); r=$?
ok "#5467: --queued-args refuses a path that continues past its own file name" '[ "$r" = 2 ] && [[ "$o" == *"is internal"* ]]'
# Review 3: these refusal arms run the wrapper itself, so each has its own unheld marker dir and a 20 s alarm: a
# regression that accepted the file would run (or wait) and read BAD, never hang the file.
mkdir -p $S/mref5467
# Review 2: and a file that is not there, and one outside TMPDIR and /tmp (each refused before anything runs).
o=$(KOSMOS_RUN_MARKER_DIR=$S/mref5467 perl -e "alarm(20); exec @ARGV" /bin/bash "$REAL_QH" --queued-args "$TMPDIR/queued-heavy-args.missing" 2>&1); r=$?
ok "#5467: --queued-args refuses a file that is not there" '[ "$r" = 2 ] && [[ "$o" == *"missing or not ours"* ]]'
printf 'x\0true\0' > $S/queued-heavy-args.outside
o=$(KOSMOS_RUN_MARKER_DIR=$S/mref5467 perl -e "alarm(20); exec @ARGV" /bin/bash "$REAL_QH" --queued-args "$S/queued-heavy-args.outside" 2>&1); r=$?
ok "#5467: --queued-args refuses a file outside TMPDIR and /tmp" '[ "$r" = 2 ] && [[ "$o" == *"is internal"* ]] && [ -e $S/queued-heavy-args.outside ]'
# Review 4: a symlink named like its own file is refused (it could point at any file of ours), the target kept.
ln -s $S/queued-heavy-args.outside "$TMPDIR/queued-heavy-args.link"
o=$(KOSMOS_RUN_MARKER_DIR=$S/mref5467 perl -e "alarm(20); exec @ARGV" /bin/bash "$REAL_QH" --queued-args "$TMPDIR/queued-heavy-args.link" 2>&1); r=$?
ok "#5467: --queued-args refuses a symlink, and the file it points at is left alone" '[ "$r" = 2 ] && [[ "$o" == *"missing or not ours"* ]] && [ -e $S/queued-heavy-args.outside ]'
rm -f "$TMPDIR/queued-heavy-args.link"
# Review 7: nothing after the file name on the command line, and a script fed on stdin (no file to restart from).
printf 'x\0true\0' > "$TMPDIR/queued-heavy-args.extra"
o=$(KOSMOS_RUN_MARKER_DIR=$S/mref5467 perl -e "alarm(20); exec @ARGV" /bin/bash "$REAL_QH" --queued-args "$TMPDIR/queued-heavy-args.extra" more 2>&1); r=$?
ok "#5467: --queued-args refuses anything after the file name" '[ "$r" = 2 ] && [[ "$o" == *"is internal"* ]] && [ -e "$TMPDIR/queued-heavy-args.extra" ]'
rm -f "$TMPDIR/queued-heavy-args.extra"
mkdir -p $S/tmpstdin; o=$(TMPDIR=$S/tmpstdin KOSMOS_RUN_MARKER_DIR=$S/mref5467 perl -e "alarm(20); exec @ARGV" /bin/bash -s "x" true < "$REAL_QH" 2>&1); r=$?
ok "#5467: a script fed on stdin refuses (exit 3) and leaves no arguments file" '[ "$r" = 3 ] && [[ "$o" == *"run it as a file"* ]] && [ -z "$(ls $S/tmpstdin)" ]'
# Review 6: the round trip itself, pinned: awkward arguments, stdin and the exit code reach the command unchanged.
printf '#!/bin/bash\nfor a in "$@"; do printf "[%%s]" "$a"; done; echo; read -r line; echo "IN=$line"; exit 7\n' > $S/show5467; chmod +x $S/show5467
mkdir -p $S/mrt5467; o=$(printf 'from-stdin\n' | (cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/mrt5467 /bin/bash $QH "rt" $S/show5467 "a b" "" $'x\ny' -n '*' 2>&1)); r=$?
ok "#5467: arguments (a space, an empty one, a newline, -n, *), stdin and the exit code survive the re-exec" '[[ "$o" == *"[a b][][x"$'"'"'\n'"'"'"y][-n][*]"* && "$o" == *"IN=from-stdin"* && "$o" == *"END rc=7"* ]]'
# Review 5: a failed re-exec says so, exits 3 and leaves no arguments file (bash clears the EXIT trap while it tries).
sed 's|  exec /bin/bash "${BASH_SOURCE\[0\]}" --queued-args "$_qh_af"|  exec /nonexistent/bash "${BASH_SOURCE[0]}" --queued-args "$_qh_af"|' "$REAL_QH" > $S/qh-noexec.sh
mkdir -p $S/tmpx; o=$(TMPDIR=$S/tmpx KOSMOS_RUN_MARKER_DIR=$S/mref5467 perl -e "alarm(20); exec @ARGV" /bin/bash $S/qh-noexec.sh "noexec" true 2>&1); r=$?
ok "#5467: a failed re-exec exits 3, says so, and leaves no arguments file" '[ "$r" = 3 ] && [[ "$o" == *"could not restart itself"* ]] && [ -z "$(ls $S/tmpx)" ] && grep -q /nonexistent/bash $S/qh-noexec.sh'

# kosmos#9118: a TERM to a MAIN turn's wrapper stops its whole command and releases the claim. Before, the command ran in
# the foreground with no trap: a killed wrapper left it running unclaimed (two validations' suites, about 70 minutes,
# 11-25). Four arms: a grandchild in the command's group; a run-tests.sh-shaped command whose own TERM trap stops a child
# it put in ANOTHER group (only a forwarded TERM reaches it); a command's cleanup is given its grace; KILL after the grace.
qh9118() {   # qh9118 <tag> <grace s> <cmd...>: a main turn in its own marker dir, in the background; sets Q9 and L9
  mkdir -p $S/m9118-$1; L9=$S/9118-$1.log
  # No terminal on stdin, stdout or stderr and (review 2) no controlling terminal (setsid), so the turn takes the
  # background path whoever runs this file. RS9118 sets the renewal period (the sigkill arm, so its renewer ends soon).
  ( cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/m9118-$1 QUEUED_HEAVY_STOP_GRACE_S=$2 QUEUED_HEAVY_RENEW_SEC=${RS9118:-600} QUEUED_HEAVY_CLAIM_MIN=${CL9118:-30} exec perl -MPOSIX -e 'POSIX::setsid(); exec @ARGV or die' /bin/bash $QH "t9118-$1" "${@:3}" ) </dev/null > $L9 2>&1 & Q9=$!; BG="$BG $Q9"; }
nocty() { perl -MPOSIX -e 'POSIX::setsid(); exec @ARGV or die' "$@"; }   # review 2: run with no controlling terminal
free9118() { gone $((U+5)) && gone $((U+6)); }   # review 1: each arm starts with this run's two sleep lengths free
pre9118=0; free9118 || pre9118=1
qh9118 grp 60 sh -c "sleep $((U+5)) & wait"
until_true 30 'grep -q "TURN: running t9118-grp" $L9 && ! gone $((U+5))'; s1=$?
kill -TERM $Q9; until_true 40 'gone $((U+5)) && ! kill -0 $Q9 2>/dev/null'; r1=$?; o=$(cat $L9)
ok "#9118: TERM to a main turn's wrapper stops a grandchild in its command's group, and releases the claim" '[ "$pre9118" = 0 ] && [ "$s1" = 0 ] && [ "$r1" = 0 ] && [[ "$o" == *"STOPPING: t9118-grp"* && "$o" == *"claim released"* ]] && [ ! -e $S/m9118-grp/machine-claim ]'
printf '#!/bin/bash\ntrap '"'"'kill -- -$c 2>/dev/null; exit 143'"'"' TERM\nset -m; sleep %s & c=$!; set +m\nwait $c\n' $((U+6)) > $S/rt9118; chmod +x $S/rt9118   # review 6: the trap BEFORE the fork
pre9118=0; free9118 || pre9118=1
qh9118 rt 60 $S/rt9118
until_true 30 'grep -q "TURN: running t9118-rt" $L9 && ! gone $((U+6))'; s2=$?
kill -TERM $Q9; until_true 40 'gone $((U+6)) && ! kill -0 $Q9 2>/dev/null'; r2=$?; o=$(cat $L9)
ok "#9118: TERM to a main turn's wrapper reaches a run-tests.sh-shaped command, whose trap stops a child in another group" '[ "$pre9118" = 0 ] && [ "$s2" = 0 ] && [ "$r2" = 0 ] && [ ! -e $S/m9118-rt/machine-claim ]'
pre9118=0; free9118 || pre9118=1
qh9118 grace 60 bash -c "trap 'sleep 8; echo CLEANED > $S/9118-cleaned; exit 0' TERM; sleep $((U+5)) & wait"
until_true 30 'grep -q "TURN: running t9118-grace" $L9 && ! gone $((U+5))'; s3=$?
# Review 4: the claim is still held while the command cleans up (released AFTER the stop, never before it).
kill -TERM $Q9; until_true 10 'grep -q "STOPPING: t9118-grace" $L9'; sleep 0.5
held3=1; [ -e $S/m9118-grace/machine-claim ] && [ ! -e $S/9118-cleaned ] && ! grep -q "claim released" $L9 && held3=0
until_true 40 '! kill -0 $Q9 2>/dev/null'; r3=$?; o=$(cat $L9)
ok "#9118: a main command's own TERM cleanup is given its grace before any KILL, with the claim held until it ends" '[ "$pre9118" = 0 ] && [ "$held3" = 0 ] && [ "$s3" = 0 ] && [ "$r3" = 0 ] && [ "$(cat $S/9118-cleaned 2>/dev/null)" = CLEANED ] && gone $((U+5))'
pre9118=0; free9118 || pre9118=1
qh9118 kill 1 sh -c "trap '' TERM; sleep $((U+6)) & wait"
until_true 30 'grep -q "TURN: running t9118-kill" $L9 && ! gone $((U+6))'; s4=$?
kill -TERM $Q9; until_true 40 'gone $((U+6)) && ! kill -0 $Q9 2>/dev/null'; r4=$?; o=$(cat $L9)
ok "#9118: a main command that ignores TERM is KILLed after the grace (QUEUED_HEAVY_STOP_GRACE_S), and the claim released" '[ "$pre9118" = 0 ] && [ "$s4" = 0 ] && [ "$r4" = 0 ] && [[ "$o" == *"KILL after 1s"* ]] && [ ! -e $S/m9118-kill/machine-claim ]'

# #9118 review 1: a SIGKILLed wrapper (no trap runs) still has its command stopped, by the watcher, within about 5 s.
pre9118=0; free9118 || pre9118=1
RS9118=2 qh9118 sigkill 60 sh -c "sleep $((U+5)) & wait"
# Review 6: KILL only once the watcher exists (two group-leading children of the wrapper: the command and the watcher).
wl9118() { local n=0 c; for c in $(pgrep -P $Q9); do [ "$(ps -o pgid= -p $c 2>/dev/null | tr -d ' ')" = "$c" ] && n=$((n+1)); done; [ "$n" -ge 2 ]; }
until_true 30 'grep -q "TURN: running t9118-sigkill" $L9 && ! gone $((U+5)) && wl9118'; s5=$?   # pipe-status-ok
kill -KILL $Q9; until_true 40 'gone $((U+5))'; r5=$?; reap $Q9 40 2>/dev/null
ok "#9118: a SIGKILLed main turn's command is stopped by its watcher" '[ "$pre9118" = 0 ] && [ "$s5" = 0 ] && [ "$r5" = 0 ]'
for p in $(pgrep -f "^sleep $((U+5))$"); do kill -KILL $p 2>/dev/null; done; until_true 10 'gone $((U+5))'   # so a red here cannot cascade
# #9118 review 1: a command that ENDS ON ITS OWN keeps what it left in its group running (as before), with no stop line.
pre9118=0; free9118 || pre9118=1
qh9118 linger 60 sh -c "sleep $((U+6)) </dev/null >/dev/null 2>&1 & exit 0"
until_true 30 '! kill -0 $Q9 2>/dev/null'; s6=$?; reap $Q9 40; o=$(cat $L9)
sleep 7   # review 4: past one 5 s watcher poll, so a watcher left running after a normal exit would have killed the leftover
ok "#9118: a main command that ends on its own is not stopped: its leftover runs on and no STOPPING line is printed" '[ "$pre9118" = 0 ] && [ "$s6" = 0 ] && [[ "$o" == *"END rc=0"* && "$o" != *STOPPING* ]] && ! gone $((U+6)) && [ ! -e $S/m9118-linger/machine-claim ]'
for p in $(pgrep -f "^sleep $((U+6))$"); do kill -KILL $p 2>/dev/null; done; until_true 10 'gone $((U+6))'
# #9118 review 1: the DEFAULT grace (nothing set) outlasts a 12 s cleanup, longer than a side turn's 10 s stop.
pre9118=0; free9118 || pre9118=1; rm -f $S/9118-cleaned
qh9118 default "" bash -c "trap 'sleep 12; echo CLEANED > $S/9118-cleaned; exit 0' TERM; sleep $((U+5)) & wait"
until_true 30 'grep -q "TURN: running t9118-default" $L9 && ! gone $((U+5))'; s7=$?
kill -TERM $Q9; until_true 60 '! kill -0 $Q9 2>/dev/null'; r7=$?; o=$(cat $L9)
ok "#9118: the default grace (60 s) gives a command's 12 s TERM cleanup its time" '[ "$pre9118" = 0 ] && [ "$s7" = 0 ] && [ "$r7" = 0 ] && [ "$(cat $S/9118-cleaned 2>/dev/null)" = CLEANED ] && [[ "$o" == *"KILL after 60s"* ]]'
for p in $(pgrep -f "^sleep $((U+5))$"); do kill -KILL $p 2>/dev/null; done; until_true 10 'gone $((U+5))'
# #9118 review 1: a grace written 08 is 8 s (base 10), not an arithmetic error inside the EXIT trap.
pre9118=0; free9118 || pre9118=1
qh9118 octal 08 sh -c "sleep $((U+6)) & wait"
until_true 30 'grep -q "TURN: running t9118-octal" $L9 && ! gone $((U+6))'; s8=$?
kill -TERM $Q9; until_true 40 'gone $((U+6)) && ! kill -0 $Q9 2>/dev/null'; r8=$?; o=$(cat $L9)
ok "#9118: QUEUED_HEAVY_STOP_GRACE_S=08 is 8 s and the stop completes" '[ "$pre9118" = 0 ] && [ "$s8" = 0 ] && [ "$r8" = 0 ] && [[ "$o" == *"KILL after 8s"* && "$o" != *"value too great"* ]] && [ ! -e $S/m9118-octal/machine-claim ]'
# #9118 review 1: with a terminal, the command stays in the wrapper's own process group (the foreground path). Control:
# the same command without a terminal runs in a group of its own.
printf '#!/bin/sh\necho "PG $(ps -o pgid= -p $$ | tr -d " ") $(ps -o pgid= -p $PPID | tr -d " ")"\n' > $S/pg9118; chmod +x $S/pg9118
# Review 8: run a command on a pseudo-terminal on both systems this file runs on. BSD script (macOS) takes the command
# after the log file; util-linux script (CI's Linux shards) takes it only through -c, as one shell string.
cat > $S/ttyrun <<'TTYRUN'
#!/bin/bash
if [ "$(uname)" = Darwin ]; then exec script -q /dev/null "$@"; fi
exec script -qec "$(printf '%q ' "$@")" /dev/null
TTYRUN
chmod +x $S/ttyrun
mkdir -p $S/m9118-tty $S/m9118-notty
o=$(cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/m9118-tty perl -e 'alarm(60); exec @ARGV' $S/ttyrun /bin/bash $QH "t9118-tty" $S/pg9118 </dev/null 2>&1 | tr -d '\r\004\010')   # script's own stdin /dev/null: on a socket it fails (tcgetattr)
o2=$(cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/m9118-notty nocty /bin/bash $QH "t9118-notty" $S/pg9118 </dev/null 2>&1)
pg1=$(printf '%s\n' "$o" | sed -n 's/^PG //p'); pg2=$(printf '%s\n' "$o2" | sed -n 's/^PG //p')
ok "#9118: with a terminal the command shares the wrapper's group (foreground); without one it has its own" '[ -n "$pg1" ] && [ "${pg1% *}" = "${pg1#* }" ] && [ -n "$pg2" ] && [ "${pg2% *}" != "${pg2#* }" ]'

# #9118 review 2: the watcher watches the command's GROUP. The leader exits on a TERM, a member ignores it, and the
# wrapper is KILLed during the grace: the watcher must still stop the member (it stopped watching when the leader left).
pre9118=0; free9118 || pre9118=1
RS9118=2 qh9118 member 15 sh -c "( trap '' TERM; exec sleep $((U+5)) ) & wait"
until_true 30 'grep -q "TURN: running t9118-member" $L9 && ! gone $((U+5))'; s9=$?
# 8 s, past one 5 s watcher poll: an earlier KILL is seen by a leader-only watcher too, so the arm would prove nothing.
kill -TERM $Q9; sleep 8; kill -KILL $Q9 2>/dev/null; until_true 45 'gone $((U+5))'; r9=$?; reap $Q9 40 2>/dev/null
ok "#9118: a member left in the group after its leader exits is stopped by the watcher when the wrapper is KILLed in the grace" '[ "$pre9118" = 0 ] && [ "$s9" = 0 ] && [ "$r9" = 0 ]'
for p in $(pgrep -f "^sleep $((U+5))$"); do kill -KILL $p 2>/dev/null; done; until_true 10 'gone $((U+5))'
# #9118 review 2: a main turn's log carries no job report for its watcher.
mkdir -p $S/m9118-quiet; o=$(cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/m9118-quiet nocty /bin/bash $QH "t9118-quiet" sleep 1 </dev/null 2>&1)
ok "#9118: a main turn on the background path prints no 'Killed' job report" '[[ "$o" == *"END rc=0"* && "$o" != *Killed* && "$o" != *Terminated* ]]'
# #9118 review 2: stdin and the exit code reach a command on the background path.
mkdir -p $S/m9118-in; o=$(printf 'hello-9118\n' | (cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/m9118-in nocty /bin/bash $QH "t9118-in" sh -c 'read l; echo "GOT=$l"; exit 7' 2>&1)); r=$?
ok "#9118: a background-path main turn keeps the command's stdin and exit code" '[ "$r" = 7 ] && [[ "$o" == *"GOT=hello-9118"* && "$o" == *"END rc=7"* ]]'
# #9118 review 2: a controlling terminal with all three redirected still keeps the foreground (no background /dev/tty stop).
mkdir -p $S/m9118-ctty; ( cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/m9118-ctty perl -e 'alarm(60); exec @ARGV' $S/ttyrun /bin/bash -c "/bin/bash $QH t9118-ctty $S/pg9118 </dev/null >$S/9118-ctty.log 2>&1" </dev/null >/dev/null 2>&1 )
pg3=$(sed -n 's/^PG //p' $S/9118-ctty.log 2>/dev/null); o=$(cat $S/9118-ctty.log 2>/dev/null)
ok "#9118: a controlling terminal with stdio redirected keeps the command in the wrapper's group" '[ -n "$pg3" ] && [ "${pg3% *}" = "${pg3#* }" ]'

# #9118 review 3: any fatal signal, not only TERM/INT/HUP: an ALRM (a perl alarm deadline) to the wrapper stops its command.
pre9118=0; free9118 || pre9118=1
# Review 5: a 5 s grace (a 20 s one ran past this arm's bound once under load), a generous wait for the wrapper to exit,
# and "claim released" asserted on its own, so a red says whether the wrapper was slow or died before its release.
qh9118 alrm 5 sh -c "trap '' TERM; sleep $((U+6)) & wait"
until_true 30 'grep -q "TURN: running t9118-alrm" $L9 && ! gone $((U+6))'; s10=$?
kill -ALRM $Q9; until_true 90 '! kill -0 $Q9 2>/dev/null'; r10=$?; o=$(cat $L9)
ok "#9118: an ALRM to a main turn's wrapper stops its command (KILL after the grace)" '[ "$pre9118" = 0 ] && [ "$s10" = 0 ] && [ "$r10" = 0 ] && [[ "$o" == *"STOPPING: t9118-alrm"* ]] && gone $((U+6))'
ok "#9118: ... and the wrapper reaches its release (the claim line printed, the claim gone)" '[ "$r10" = 0 ] && [[ "$o" == *"claim released"* ]] && [ ! -e $S/m9118-alrm/machine-claim ]'
for p in $(pgrep -f "^sleep $((U+6))$"); do kill -KILL $p 2>/dev/null; done; until_true 10 'gone $((U+6))'
# Review 5: USR1 and HUP too (the background path's other fatal and trapped signals).
for sg in USR1 HUP; do
  pre9118=0; free9118 || pre9118=1
  qh9118 $sg 5 sh -c "sleep $((U+5)) & wait"
  until_true 30 'grep -q "TURN: running t9118-'$sg'" $L9 && ! gone $((U+5))'; sx=$?
  kill -$sg $Q9; until_true 60 'gone $((U+5)) && ! kill -0 $Q9 2>/dev/null'; rx=$?; o=$(cat $L9)
  ok "#9118: a $sg to a main turn's wrapper stops its command and releases the claim" '[ "$pre9118" = 0 ] && [ "$sx" = 0 ] && [ "$rx" = 0 ] && [[ "$o" == *"claim released"* ]] && [ ! -e $S/m9118-'$sg'/machine-claim ]'
  for p in $(pgrep -f "^sleep $((U+5))$"); do kill -KILL $p 2>/dev/null; done; until_true 10 'gone $((U+5))'
done
for p in $(pgrep -f "^sleep $((U+6))$"); do kill -KILL $p 2>/dev/null; done; until_true 10 'gone $((U+6))'
# #9118 review 3: in posix mode the /dev/tty probe must not end the wrapper (a failed redirection on `:` does there).
mkdir -p $S/m9118-posix; o=$(cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/m9118-posix POSIXLY_CORRECT=1 nocty /bin/bash $QH "t9118-posix" sh -c 'echo RAN-9118' </dev/null 2>&1); r=$?
ok "#9118: with POSIXLY_CORRECT set and no terminal, the command still runs" '[ "$r" = 0 ] && [[ "$o" == *RAN-9118* && "$o" == *"END rc=0"* ]]'

# #9118 review 6: the grace is cut to what the claim is sure to outlive (CLAIM_MIN*60 - RENEW_SEC): 1 min and 30 s -> 30 s.
pre9118=0; free9118 || pre9118=1
CL9118=1 RS9118=30 qh9118 clamp 60 sh -c "sleep $((U+6)) & wait"
until_true 30 'grep -q "TURN: running t9118-clamp" $L9 && ! gone $((U+6))'; s11=$?
kill -TERM $Q9; until_true 40 'gone $((U+6)) && ! kill -0 $Q9 2>/dev/null'; r11=$?; o=$(cat $L9)
ok "#9118: a grace longer than the claim is sure to last is cut to fit (KILL after 30s)" '[ "$pre9118" = 0 ] && [ "$s11" = 0 ] && [ "$r11" = 0 ] && [[ "$o" == *"KILL after 30s"* ]]'

# #9118 review 7: a renewal period written 08 still runs (the grace clamp's arithmetic must read it in base 10).
mkdir -p $S/m9118-r08; o=$(cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/m9118-r08 QUEUED_HEAVY_RENEW_SEC=08 nocty /bin/bash $QH "t9118-r08" sh -c 'echo RAN-R08' </dev/null 2>&1); r=$?
ok "#9118: QUEUED_HEAVY_RENEW_SEC=08 still runs the command (no octal error)" '[ "$r" = 0 ] && [[ "$o" == *RAN-R08* && "$o" == *"END rc=0"* && "$o" != *"value too great"* ]]'

# kosmos#9118 item 1: --withdraw "<what>" takes a run out by its label. A waiter (held back by a fake heavy holder in its
# own marker dir) leaves the queue and its command never starts; the control label beside it stays queued.
mkdir -p $S/mwd; printf '%s-%s-1 %s %s host queued run (not a cut): fake heavy\n' $H $((NOW-300)) $H $((NOW+1800)) > $S/mwd/machine-claim
pre9118=0; free9118 || pre9118=1
( cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/mwd exec perl -MPOSIX -e 'POSIX::setsid(); exec @ARGV or die' /bin/bash $QH "wd" sh -c "echo STARTED-WD; sleep $((U+5))" ) </dev/null > $S/wd.log 2>&1 & W1=$!; BG="$BG $W1"
( cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/mwd exec perl -MPOSIX -e 'POSIX::setsid(); exec @ARGV or die' /bin/bash $QH "wd-other" true ) </dev/null > $S/wd2.log 2>&1 & W2=$!; BG="$BG $W2"
# Review 1: its queue place must exist first, or "it left the queue" below proves nothing.
until_true 30 'grep -q "waiting for a turn: wd " $S/wd.log && grep -q "waiting for a turn: wd-other" $S/wd2.log && [ -e $S/mwd/qh-label.$W1 ] && [ -e $S/mwd/qh-label.$W2 ] && [ -e $S/mwd/suitewait.$W1 ]'; sw=$?
o=$(cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/mwd /bin/bash $QH --withdraw "wd" 2>&1); rw=$?
ok "#9118: --withdraw takes a WAITING run out by its exact label (it ends, leaves the queue, its command never starts)" '[ "$pre9118" = 0 ] && [ "$sw" = 0 ] && [ "$rw" = 0 ] && [[ "$o" == *"withdrew 1 run"* ]] && ! kill -0 $W1 2>/dev/null && [ ! -e $S/mwd/suitewait.$W1 ] && [ ! -e $S/mwd/qh-label.$W1 ] && ! grep -q STARTED-WD $S/wd.log'
ok "#9118: --withdraw matches the label exactly: \"wd-other\" is still queued" 'kill -0 $W2 2>/dev/null && [ -e $S/mwd/qh-label.$W2 ]'
kill $W2 2>/dev/null; reap $W2 40 2>/dev/null; rm -f $S/mwd/machine-claim
# A stale label file (its pid gone) is removed, and with nothing live it says so and exits 1.
sleep 0 & DW=$!; wait $DW; echo wd > $S/mwd/qh-label.$DW
o=$(cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/mwd /bin/bash $QH --withdraw "wd" 2>&1); rw=$?
ok "#9118: --withdraw with no live run of that label exits 1, says so, and removes a stale label file" '[ "$rw" = 1 ] && [[ "$o" == *"no live run labelled"* ]] && [ ! -e $S/mwd/qh-label.$DW ]'
# A HOLDER: --withdraw stops its whole command (the #9118 stop) and the claim is released.
pre9118=0; free9118 || pre9118=1
qh9118 wdrun 5 sh -c "sleep $((U+6)) & wait"
until_true 30 'grep -q "TURN: running t9118-wdrun" $L9 && ! gone $((U+6)) && [ -e $S/m9118-wdrun/qh-label.$Q9 ]'; sh9=$?
o=$(cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/m9118-wdrun /bin/bash $QH --withdraw "t9118-wdrun" 2>&1); rw=$?
ok "#9118: --withdraw stops a HOLDING run's command and its claim is released" '[ "$pre9118" = 0 ] && [ "$sh9" = 0 ] && [ "$rw" = 0 ] && gone $((U+6)) && ! kill -0 $Q9 2>/dev/null && [ ! -e $S/m9118-wdrun/machine-claim ] && [ ! -e $S/m9118-wdrun/qh-label.$Q9 ]'
for p in $(pgrep -f "^sleep $((U+6))$"); do kill -KILL $p 2>/dev/null; done; for p in $(pgrep -f "^sleep $((U+5))$"); do kill -KILL $p 2>/dev/null; done

# #9118 A2 review 1: a pid is signalled only when its start time matches the one its label recorded. A live process
# whose command line names queued-heavy.sh (a reused pid, another run's renewer) with a WRONG start time is left alone;
# control: the same process with its real start time is withdrawn.
bash -c "exec -a 'bash /x/queued-heavy.sh --queued-args y' sleep $((U+5))" & RP=$!; BG="$BG $RP"
until_true 10 '[ "$(ps -o command= -p $RP 2>/dev/null | cut -c1-12)" = "bash /x/queu" ]'
printf 'rp\nbg\nMon Jan  1 00:00:00 2001\n' > $S/mwd/qh-label.$RP
o=$(cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/mwd /bin/bash $QH --withdraw "rp" 2>&1); rw=$?   # pipe-status-ok
ok "#9118: --withdraw does not signal a pid whose start time is not the one its label recorded (a reused pid)" '[ "$rw" = 1 ] && [[ "$o" == *"no live run labelled"* ]] && kill -0 $RP 2>/dev/null'
# The same reading queued-heavy.sh's _qh_pid_start makes (/proc on Linux, ps lstart elsewhere).
pstart9118() { if [ -r "/proc/$1/stat" ]; then sed 's/.*) //' "/proc/$1/stat" | awk '{print "t" $20}'; else TZ=UTC LC_ALL=C ps -o lstart= -p "$1" | tr -s ' ' | sed 's/^ //; s/ $//'; fi; }
printf 'rp\nbg\n%s\n' "$(pstart9118 $RP)" > $S/mwd/qh-label.$RP
o=$(cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/mwd /bin/bash $QH --withdraw "rp" 2>&1); rw=$?   # pipe-status-ok
ok "#9118: control: the same process with its real start time is withdrawn" '[ "$rw" = 0 ] && ! kill -0 $RP 2>/dev/null'
reap $RP 20 2>/dev/null; rm -f $S/mwd/qh-label.$RP
# #9118 A2 review 1: a holder on a terminal (foreground) is NOT signalled: a TERM there releases the claim and leaves the
# command running. It says so and exits 4; the command and the claim are untouched.
pre9118=0; free9118 || pre9118=1; mkdir -p $S/mfg
( cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/mfg exec $S/ttyrun /bin/bash $QH "t9118-fg" sh -c "sleep $((U+6))" ) </dev/null > $S/fg.log 2>&1 & FGP=$!; BG="$BG $FGP"
fgl9118() { local f; for f in $S/mfg/qh-label.*; do [ "$(sed -n 2p "$f" 2>/dev/null)" = fg ] && return 0; done; return 1; }
until_true 30 '! gone $((U+6)) && fgl9118'; sf=$?
o=$(cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/mfg /bin/bash $QH --withdraw "t9118-fg" 2>&1); rw=$?
ok "#9118: --withdraw refuses a foreground holder (exit 4, says why), leaving its command and claim alone" '[ "$pre9118" = 0 ] && [ "$sf" = 0 ] && [ "$rw" = 4 ] && [[ "$o" == *"NOT withdrawn"* ]] && ! gone $((U+6)) && [ -e $S/mfg/machine-claim ]'
for p in $(pgrep -f "^sleep $((U+6))$"); do kill -KILL $p 2>/dev/null; done; until_true 20 '! kill -0 $FGP 2>/dev/null'; reap $FGP 20 2>/dev/null

# #9118 A2 review 2: a TERM straight to a FOREGROUND holder (as a --withdraw that read "waiting" a moment before the run
# took its turn would send) does not release the claim while the command runs; the claim goes once the command ends.
pre9118=0; free9118 || pre9118=1; mkdir -p $S/mfg2
( cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/mfg2 exec $S/ttyrun /bin/bash $QH "t9118-fg2" sh -c "sleep $((U+5))" ) </dev/null > $S/fg2.log 2>&1 & FG2=$!; BG="$BG $FG2"
fgp9118() { local f; for f in $S/mfg2/qh-label.*; do [ "$(sed -n 2p "$f" 2>/dev/null)" = fg ] && { echo "${f##*.}"; return 0; }; done; return 1; }
until_true 30 '! gone $((U+5)) && fgp9118 >/dev/null'; sg=$?; WP=$(fgp9118)
kill -TERM "$WP" 2>/dev/null; sleep 2
held2=1; [ -e $S/mfg2/machine-claim ] && ! gone $((U+5)) && kill -0 "$WP" 2>/dev/null && held2=0
for p in $(pgrep -f "^sleep $((U+5))$"); do kill -KILL $p 2>/dev/null; done
until_true 30 '[ ! -e $S/mfg2/machine-claim ] && ! kill -0 "$WP" 2>/dev/null'; rl2=$?
ok "#9118: a TERM to a foreground holder keeps its claim while its command runs, and releases it when the command ends" '[ "$pre9118" = 0 ] && [ "$sg" = 0 ] && [ -n "$WP" ] && [ "$held2" = 0 ] && [ "$rl2" = 0 ]'
until_true 20 '! kill -0 $FG2 2>/dev/null'   # review 4: script relays the pty; let it finish writing the log first
ok "#9118: ... and says a TERM came, with the run's own END line (not an exit 143 in its place)" 'tr -d "\r" < $S/fg2.log | grep -q "a TERM came while t9118-fg2" && tr -d "\r" < $S/fg2.log | grep -q "END rc="'
until_true 20 '! kill -0 $FG2 2>/dev/null'; reap $FG2 20 2>/dev/null

# #9118 A2 review 3: two live runs with ONE label are not withdrawn without --all (labels are free text on a shared Mac):
# exit 6, both listed, neither signalled. With --all, both go.
mkdir -p $S/mdup; printf '%s-%s-1 %s %s host queued run (not a cut): fake heavy\n' $H $((NOW-300)) $H $((NOW+1800)) > $S/mdup/machine-claim
( cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/mdup exec perl -MPOSIX -e 'POSIX::setsid(); exec @ARGV or die' /bin/bash $QH "dup" true ) </dev/null > $S/dup1.log 2>&1 & D1=$!; BG="$BG $D1"
( cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/mdup exec perl -MPOSIX -e 'POSIX::setsid(); exec @ARGV or die' /bin/bash $QH "dup" true ) </dev/null > $S/dup2.log 2>&1 & D2=$!; BG="$BG $D2"
until_true 30 '[ -e $S/mdup/qh-label.$D1 ] && [ -e $S/mdup/qh-label.$D2 ] && [ -e $S/mdup/suitewait.$D1 ] && [ -e $S/mdup/suitewait.$D2 ]'; sd=$?
o=$(cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/mdup /bin/bash $QH --withdraw "dup" 2>&1); rw=$?
ok "#9118: two live runs with one label: --withdraw lists them, signals neither, exits 6" '[ "$sd" = 0 ] && [ "$rw" = 6 ] && [[ "$o" == *"pid $D1:"* && "$o" == *"pid $D2:"* ]] && kill -0 $D1 2>/dev/null && kill -0 $D2 2>/dev/null'
o=$(cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/mdup /bin/bash $QH --withdraw "dup" --all 2>&1); rw=$?
ok "#9118: --withdraw \"<what>\" --all withdraws every run with that label" '[ "$rw" = 0 ] && [[ "$o" == *"withdrew 2 run"* ]] && ! kill -0 $D1 2>/dev/null && ! kill -0 $D2 2>/dev/null'
reap $D1 20 2>/dev/null; reap $D2 20 2>/dev/null; rm -f $S/mdup/machine-claim

# #9118 A2 review 4: a FOREGROUND twin counts too. One fg and one bg run with one label: exit 6, neither signalled (the
# bg one was withdrawn before, because the count left the fg one out).
bash -c "exec -a 'bash /x/queued-heavy.sh --queued-args f' sleep $((U+5))" & TF=$!; BG="$BG $TF"
bash -c "exec -a 'bash /x/queued-heavy.sh --queued-args b' sleep $((U+6))" & TB=$!; BG="$BG $TB"
tftb_up() { [ "$(ps -o command= -p $TF 2>/dev/null | cut -c1-12)" = "bash /x/queu" ] && [ "$(ps -o command= -p $TB 2>/dev/null | cut -c1-12)" = "bash /x/queu" ]; }
until_true 10 tftb_up; st=$?   # pipe-status-ok
mkdir -p $S/mtwin; printf 'twin\nfg\n%s\n60\n' "$(pstart9118 $TF)" > $S/mtwin/qh-label.$TF; printf 'twin\nbg\n%s\n60\n' "$(pstart9118 $TB)" > $S/mtwin/qh-label.$TB
o=$(cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/mtwin /bin/bash $QH --withdraw "twin" 2>&1); rw=$?
ok "#9118: a foreground and a background run with one label: --withdraw refuses both without --all (exit 6)" '[ "$st" = 0 ] && [ "$rw" = 6 ] && kill -0 $TF 2>/dev/null && kill -0 $TB 2>/dev/null'
kill $TF $TB 2>/dev/null; reap $TF 20 2>/dev/null; reap $TB 20 2>/dev/null
# #9118 A2 review 4: a dead run's leftover qh-label.<pid>.tmp is removed by any --withdraw.
sleep 0 & DT=$!; wait $DT; echo x > $S/mtwin/qh-label.$DT.tmp
o=$(cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/mtwin /bin/bash $QH --withdraw "nothing-9118" 2>&1); rw=$?
ok "#9118: a dead run's leftover label .tmp file is removed" '[ "$rw" = 1 ] && [ ! -e $S/mtwin/qh-label.$DT.tmp ]'

# kosmos#9191: kill_waiters ends this run's waiters (an arguments file in $S, or a pid listed in $S/own-waiters) and leaves
# anything else alone. The arm runs it against its own sub-root ($K, as $S for the call), so the run's real waiters are
# out of its reach wherever this arm sits. Stand-ins are named after a fake path, so no real queue scan matches them.
K=$S/k9191; mkdir -p $K/tmp
bash -c 'exec -a "/bin/bash $1/fakeqh9191.sh --queued-args $1/tmp/queued-heavy-args.in9191" sleep 60' _ "$K" & KA9191=$!
bash -c 'exec -a "/bin/bash $1/fakeqh9191.sh --queued-args /tmp/queued-heavy-args.own9191-$2" sleep 60' _ "$K" "$$" & KB9191=$!
bash -c 'exec -a "/bin/bash /nowhere/fakeqh9191.sh --queued-args /tmp/queued-heavy-args.other9191-$1" sleep 60' _ "$$" & KC9191=$!   # listed, not a waiter's shape: must survive
bash -c 'exec -a "/bin/bash $1/fakeqh9191.sh --queued-args /tmp/queued-heavy-args.unlisted9191-$2" sleep 60' _ "$K" "$$" & KF9191=$!   # not listed, arguments outside $K: must survive
# The listed-pid forms the real stale-TMPDIR waiter has: the wrapper before its re-exec, perl before it execs the
# wrapper, and the forked copy of this file before its own exec (KG). KH has KG's command line but is not this
# shell's child (its parent exits at once): listed, it must survive.
bash -c 'exec -a "/bin/bash $1/fakeqh9191.sh stale-tmpdir true" sleep 60' _ "$K" & KD9191=$!
bash -c 'exec -a "perl -e alarm(shift); exec @ARGV or die 60 /bin/bash $1/fakeqh9191.sh stale-tmpdir true" sleep 60' _ "$K" & KE9191=$!
bash -c 'exec -a "bash tools/test-queued-heavy-4977.sh kg9191" sleep 60' & KG9191=$!
( bash -c 'exec -a "bash tools/test-queued-heavy-4977.sh kh9191" sleep 60' & echo $! > $K/kh.pid ); KH9191=$(cat $K/kh.pid)
# Ready once each has exec'd: before that its bash -c line already holds the words it will take, unexpanded.
cmd9191() { ps -ww -o command= -p "$1" 2>/dev/null; }
k9191_ready() { cmd9191 $KA9191 | grep -q "^/bin/bash $K/fakeqh9191.sh" && cmd9191 $KB9191 | grep -q "^/bin/bash $K/fakeqh9191.sh" && cmd9191 $KC9191 | grep -q "^/bin/bash /nowhere/fakeqh9191.sh" && cmd9191 $KF9191 | grep -q "^/bin/bash $K/fakeqh9191.sh --queued-args /tmp/" && cmd9191 $KD9191 | grep -q "^/bin/bash $K/fakeqh9191.sh stale" && cmd9191 $KE9191 | grep -q "^perl -e alarm" && cmd9191 $KG9191 | grep -q "^bash tools/test-queued-heavy-4977.sh kg9191" && cmd9191 $KH9191 | grep -q "^bash tools/test-queued-heavy-4977.sh kh9191" && [ "$(ps -o ppid= -p $KH9191 | tr -d " ")" != "$$" ]; }
until_true 10 k9191_ready; k9191_up=$?   # pipe-status-ok
for p in $KB9191 $KC9191 $KD9191 $KE9191 $KG9191 $KH9191; do S="$K" own_waiter $p; done
S="$K" REAL_QH="$K/fakeqh9191.sh" kill_waiters   # temporary assignments on a function call, restored after it (bash, not posix mode)
dead9191() { local st; st="$(ps -o stat= -p "$1" 2>/dev/null)"; st="${st// /}"; [ -z "$st" ] || [ "${st#Z}" != "$st" ]; }   # gone, or a zombie not yet reaped (kill -0 succeeds on those)
until_true 10 'dead9191 $KA9191 && dead9191 $KB9191 && dead9191 $KD9191 && dead9191 $KE9191 && dead9191 $KG9191'
ok "#9191: kill_waiters ends a waiter whose arguments file is in its dir and the listed ones in each form (re-exec'd, before it, perl, a fork of this file), and leaves alone a listed pid not shaped like a waiter, a listed pid that is not its child, and an unlisted waiter outside its dir" '[ "$k9191_up" = 0 ] && dead9191 $KA9191 && dead9191 $KB9191 && dead9191 $KD9191 && dead9191 $KE9191 && dead9191 $KG9191 && ! dead9191 $KC9191 && ! dead9191 $KF9191 && ! dead9191 $KH9191'
kill -KILL $KA9191 $KB9191 $KC9191 $KD9191 $KE9191 $KF9191 $KG9191 2>/dev/null
case "$(cmd9191 $KH9191)" in *kh9191*) kill -KILL $KH9191 2>/dev/null;; esac   # not this shell's child, so only while it is still KH
wait $KA9191 $KB9191 $KC9191 $KD9191 $KE9191 $KF9191 $KG9191 2>/dev/null
# kosmos#9191: joiner_under finds the waiter under the pid it is given, not an OLDER process with the same command line
# (the stray a killed earlier run left behind, which `pgrep -o` picked). This guards the helper; the three #5923 arms
# that call it are not run here with a stray beside them (that needs a real-path stand-in, which other agents' queue
# scans on the Mac would see), so a call site reverted to pgrep -o would still pass.
JW9191="/bin/bash $S/fakeqh9191.sh --queued-args "
bash -c 'exec -a "$1$2/tmp/queued-heavy-args.stray9191" sleep 60' _ "$JW9191" "$S" & JD9191=$!
until_true 10 'ps -ww -o command= -p $JD9191 | grep -q "^$JW9191"'; sleep 1.2   # pgrep -o orders by start time, to the second
( bash -c 'exec -a "$1$2/tmp/queued-heavy-args.mine9191" sleep 60' _ "$JW9191" "$S"; true ) & JP9191=$!
until_true 10 'jw9191="$(joiner_under $JP9191 "$JW9191")"'; j9191=$?   # pipe-status-ok
jo9191="$(LC_ALL=C pgrep -o -f -- "^$JW9191")"   # the old pick, as a CONTROL: it must name the stray
ok "#9191: joiner_under finds the arm's own waiter, not an older one with the same command line (pgrep -o picks the older)" '[ "$j9191" = 0 ] && [ -n "$jw9191" ] && [ "$jw9191" != "$JD9191" ] && [[ "$(ps -ww -o command= -p $jw9191)" == *mine9191* ]] && [ "$jo9191" = "$JD9191" ] && ! joiner_under $$ "/bin/bash /nowhere9191 --queued-args " >/dev/null'
kill -KILL $JD9191 $jw9191 2>/dev/null; pkill -KILL -P $JP9191 2>/dev/null; wait $JD9191 $JP9191 2>/dev/null

# kosmos#9191: the three #5923 lock-loop arms find their joiner with joiner_under, and no pick of "the oldest process
# running this path" is left. A source check: running those arms with a stray beside them would need a real-path
# stand-in, which other agents' queue scans on this Mac would see.
cs9191=0; for pr in glw:GLR ilw:ILR wp:LIVE; do   # each arm passes its OWN background pid
  grep -qE "^until_true 30 .${pr%%:*}5923=\"[\$][(]joiner_under [\$]${pr##*:}5923[)]\"" "$SELF" && cs9191=$((cs9191+1)); done
po9191=$(grep -c 'pgrep -o -f "^/bin/bash [$]REAL_QH' "$SELF")
ok "#9191: the three #5923 lock-loop arms call joiner_under, and none picks the oldest process of the path" '[ -r "$SELF" ] && [ "$cs9191" = 3 ] && [ "$po9191" = 0 ]'

# --- kosmos#9139: QUEUED_HEAVY_CAP_S. A holder is a claim file naming the live fake holder $H, labelled as an ordinary
# turn or as a release cut; each arm has its own marker dir.
cap_hold() { mkdir -p "$1"; printf '%s-%s-1 %s %s host %s\n' $H $((NOW-300)) $H $((NOW+1800)) "$2" > "$1/machine-claim"; }
cap_hold $S/mcap1 "queued run (not a cut): fake heavy"
o=$(cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/mcap1 QUEUED_HEAVY_CAP_S=2 perl -e 'alarm(shift); exec @ARGV or die' 60 /bin/bash $QH "cap-beside" sh -c 'echo CAP-RAN; exit 7' 2>&1); r=$?
ok "#9139: past the cap beside an ordinary holder it runs, says so, and keeps the command's exit code" '[ "$r" = 7 ] && [[ "$o" == *"waits at most 2s"* && "$o" == *"RUNNING BESIDE"* && "$o" == *CAP-RAN* && "$o" == *"END (ran beside the queue) rc=7"* ]]'
ok "#9139: the beside run is noted, start (with its label) and end, where the holder's summary reads it" 'grep -qE "^S queued-heavy-[0-9]+-[0-9]+ [0-9]+ cap-beside$" $S/mcap1/beside-runs.log && grep -qE "^E queued-heavy-[0-9]+-[0-9]+ [0-9]+$" $S/mcap1/beside-runs.log'
ok "#9139: the beside run takes no claim (the holder's is untouched) and leaves no place in the queue" 'grep -q "fake heavy" $S/mcap1/machine-claim && [ -z "$(ls $S/mcap1 | grep "^suitewait\.")" ]'
cap_hold $S/mcap2 "release 0.9.99"
# Review 1: the cut ends only once the run says it is waiting past the cap (a fixed sleep raced a loaded box).
( cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/mcap2 QUEUED_HEAVY_CAP_S=2 exec perl -e 'alarm(shift); exec @ARGV or die' 60 /bin/bash $QH "cap-cut" sh -c 'cut -d" " -f5- $KOSMOS_RUN_MARKER_DIR/machine-claim' ) > $S/mcap2.out 2>&1 & CUTP=$!
until_true 40 'grep -q "waiting past the cap" $S/mcap2.out'; rm -f $S/mcap2/machine-claim
wait "$CUTP"; r=$?; o=$(cat $S/mcap2.out)
ok "#9139: a release cut is waited out past the cap, and the run then takes an ordinary turn of its own" '[ "$r" = 0 ] && [[ "$o" == *"waiting past the cap"* && "$o" != *"RUNNING BESIDE"* && "$o" == *"queued run (not a cut): cap-cut"* ]] && [ ! -e $S/mcap2/beside-runs.log ]'
cap_hold $S/mcap5 "release 0.9.99"
( cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/mcap5 QUEUED_HEAVY_CAP_S=0 exec perl -e 'alarm(shift); exec @ARGV or die' 60 /bin/bash $QH "cap-zero" true ) > $S/mcap5.out 2>&1 & ZP=$!
until_true 40 'grep -q "waiting past the cap" $S/mcap5.out'; sleep 4; rm -f $S/mcap5/machine-claim; wait "$ZP"; r=$?; o=$(cat $S/mcap5.out)
n=$(sed -n 's/.*waiting past the cap (pass \([0-9]*\),.*/\1/p' $S/mcap5.out | tail -1); n=${n:-0}   # review 3: the pass number (said every tenth)
ok "#9139: a cap of 0 beside a cut sleeps between passes instead of spinning (last pass said: $n; a spin says 11 or more)" '[ "$r" = 0 ] && [ "$n" -ge 1 ] && [ "$n" -le 9 ] && [[ "$o" != *"RUNNING BESIDE"* ]]'
cap_hold $S/mcap6 "queued run (not a cut): fake heavy"
o=$(cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/mcap6 QUEUED_HEAVY_CAP_S=2 perl -e 'alarm(shift); exec @ARGV or die' 60 /bin/bash $QH "cap-env" sh -c 'echo "ENV CEIL=${KOSMOS_WAIT_QUEUE_CEIL_S:-unset} KEEP=${KOSMOS_WAIT_KEEP_MARK:-unset} AWARE=${KOSMOS_SIDE_AWARE:-unset} CAP=${QUEUED_HEAVY_CAP_S:-unset}"' 2>&1)
ok "#9139: a beside command gets a main turn's environment (no ceiling, kept mark, side flag or cap)" '[[ "$o" == *"RUNNING BESIDE"* && "$o" == *"ENV CEIL=unset KEEP=unset AWARE=unset CAP=unset"* ]]'
# Review 2: an earlier waiter on a free box, with a cap of 0: the capped run does not take the turn ahead of it, does not
# spin, and goes beside after at most one lost take. The waiter is a live shell marked 100 s ago.
mkdir -p $S/mcap7; ( KOSMOS_RUN_MARKER_DIR=$S/mcap7 exec bash -c '. "$1/tools/lib/cut-guard.sh"; kosmos_mark_suite_waiting $(( $(date +%s) - 100 )); while :; do sleep 1; done' _ "$ROOT" ) & EWP=$!
until_true 10 '[ -n "$(ls $S/mcap7 | grep "^suitewait\.")" ]'
o=$(cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/mcap7 QUEUED_HEAVY_CAP_S=0 perl -e 'alarm(shift); exec @ARGV or die' 30 /bin/bash $QH "cap-order" sh -c 'echo ORDER-RAN' 2>&1); r=$?   # pipe-status-ok
n=$(printf '%s\n' "$o" | grep -c "did not get the turn"); kill "$EWP" 2>/dev/null; wait "$EWP" 2>/dev/null
ok "#9139: behind an earlier waiter, a capped run does not take the turn or spin; it goes beside after at most one lost take (lost: $n)" '[ "$r" = 0 ] && [ "$n" -le 1 ] && [[ "$o" == *"RUNNING BESIDE"* && "$o" == *ORDER-RAN* && "$o" != *"TURN: running"* ]]'
# Review 2: a cut with no claim (the cut probe sees release.sh) is waited out too, then the run goes beside.
cap_hold $S/mcap8 "queued run (not a cut): fake heavy"
printf '#!/bin/sh\n[ -e %s/cut-on ] && { echo "%s bash tools/release.sh 9.9.9"; exit 0; }\nexit 1\n' $S/mcap8 $H > $S/cutprobe8; chmod +x $S/cutprobe8; touch $S/mcap8/cut-on
( cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/mcap8 KOSMOS_CUT_PROBE=$S/cutprobe8 QUEUED_HEAVY_CAP_S=2 exec perl -e 'alarm(shift); exec @ARGV or die' 60 /bin/bash $QH "cap-claimless" sh -c 'echo CL-RAN' ) > $S/mcap8.out 2>&1 & CLP=$!
until_true 40 'grep -q "waiting past the cap" $S/mcap8.out'; b8=$(grep -c "RUNNING BESIDE" $S/mcap8.out); rm -f $S/mcap8/cut-on
wait "$CLP"; r=$?; o=$(cat $S/mcap8.out)
ok "#9139: a cut with no claim is waited out past the cap, and only then does the run go beside" '[ "$r" = 0 ] && [ "$b8" = 0 ] && [[ "$o" == *"waiting past the cap"* && "$o" == *"RUNNING BESIDE"* && "$o" == *CL-RAN* ]]'
# Review 2: KOSMOS_NO_WAIT=1 still refuses at once with a cap (it used to run beside and blame the cap).
cap_hold $S/mcap9 "queued run (not a cut): fake heavy"
o=$(cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/mcap9 QUEUED_HEAVY_CAP_S=900 KOSMOS_NO_WAIT=1 perl -e 'alarm(shift); exec @ARGV or die' 30 /bin/bash $QH "cap-nowait" touch $S/nowait-ran 2>&1); r=$?
ok "#9139: KOSMOS_NO_WAIT=1 with a cap refuses at once (exit 4), nothing run beside" '[ "$r" = 4 ] && [ ! -e $S/nowait-ran ] && [[ "$o" != *"RUNNING BESIDE"* && "$o" != *"waits at most"* ]]'
# Review 2: the cap is a deadline: beside an ordinary holder, a cap of 3 runs beside within the cap and a little.
cap_hold $S/mcap10 "queued run (not a cut): fake heavy"
t0=$(date +%s); o=$(cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/mcap10 QUEUED_HEAVY_CAP_S=3 perl -e 'alarm(shift); exec @ARGV or die' 60 /bin/bash $QH "cap-deadline" true 2>&1); el=$(( $(date +%s) - t0 ))
ok "#9139: a cap of 3 beside an ordinary holder runs beside in ${el}s (at most 15)" '[[ "$o" == *"RUNNING BESIDE"* ]] && [ "$el" -ge 3 ] && [ "$el" -le 15 ]'
# Review 3: the deadline on the LOST-TAKE path: behind an earlier waiter, a cap of 6 goes beside at about 6 s (a fresh
# cap per wait, as before review 2, took about 12).
mkdir -p $S/mcap11; ( KOSMOS_RUN_MARKER_DIR=$S/mcap11 exec bash -c '. "$1/tools/lib/cut-guard.sh"; kosmos_mark_suite_waiting $(( $(date +%s) - 100 )); while :; do sleep 1; done' _ "$ROOT" ) & EWP2=$!
until_true 10 '[ -n "$(ls $S/mcap11 | grep "^suitewait\.")" ]'
t0=$(date +%s); o=$(cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/mcap11 QUEUED_HEAVY_CAP_S=6 perl -e 'alarm(shift); exec @ARGV or die' 60 /bin/bash $QH "cap-deadline2" true 2>&1); el=$(( $(date +%s) - t0 )); kill "$EWP2" 2>/dev/null; wait "$EWP2" 2>/dev/null
ok "#9139: behind an earlier waiter a cap of 6 goes beside in ${el}s (6 to 11; a cap per wait takes 12 or more)" '[[ "$o" == *"RUNNING BESIDE"* ]] && [ "$el" -ge 6 ] && [ "$el" -le 11 ]'
# Review 3: a beside run is withdrawn like a main turn: --withdraw stops its command now (it used to run to its end).
cap_hold $S/mcap12 "queued run (not a cut): fake heavy"
( cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/mcap12 QUEUED_HEAVY_CAP_S=1 QUEUED_HEAVY_STOP_GRACE_S=2 exec perl -MPOSIX -e 'POSIX::setsid(); alarm(shift); exec @ARGV or die' 90 /bin/bash $QH "cap-withdraw" sh -c 'sleep 40; echo WD-FINISHED' ) </dev/null > $S/mcap12.out 2>&1 & WDP=$!
until_true 40 'grep -q "RUNNING BESIDE" $S/mcap12.out'; t0=$(date +%s)
ow=$(cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/mcap12 perl -e 'alarm(shift); exec @ARGV or die' 60 /bin/bash $QH --withdraw "cap-withdraw" 2>&1); rw=$?
wait "$WDP"; r=$?; el=$(( $(date +%s) - t0 )); o=$(cat $S/mcap12.out)
ok "#9139: --withdraw stops a beside run in ${el}s (its command is stopped, the end is noted, the slot is freed)" '[ "$rw" = 0 ] && [ "$el" -le 25 ] && [[ "$o" != *WD-FINISHED* ]] && grep -qE "^E queued-heavy-" $S/mcap12/beside-runs.log && [ ! -e $S/mcap12/queued-heavy-beside.slot ]'
# Review 4: a capped run keeps its place through a cut wait: one that joins DURING the cut does not take the turn ahead
# of it when the cut ends (before, the capped run's place was dropped every pass and it went beside the later one).
cap_hold $S/mcap13 "release 0.9.99"
# The capped run polls every 8 s and the later one every 1 s, so without the kept place the later one would reach the
# free box first (with both at 1 s the capped one's own re-mark won the race either way, and the arm proved nothing).
( cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/mcap13 QUEUED_HEAVY_CAP_S=0 KOSMOS_WAIT_EVERY_S=8 exec perl -e 'alarm(shift); exec @ARGV or die' 90 /bin/bash $QH "cap-first" sh -c 'echo FIRST-RAN; sleep 3' ) > $S/mcap13a.out 2>&1 & PA=$!
until_true 40 'grep -q "waiting past the cap" $S/mcap13a.out'
( cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/mcap13 exec perl -e 'alarm(shift); exec @ARGV or die' 90 /bin/bash $QH "later" sh -c 'echo LATER-RAN; sleep 4' ) > $S/mcap13b.out 2>&1 & PB=$!
sleep 3; rm -f $S/mcap13/machine-claim; wait "$PA"; ra=$?; wait "$PB"; rb=$?
# The ORDER is the claim (review 4's mutant still gave both a turn, the later one first): the capped run's TURN time
# is not after the later one's.
ta13=$(sed -n 's/^QUEUED-HEAVY \([0-9:]*\) TURN: running cap-first.*/\1/p' $S/mcap13a.out); tb13=$(sed -n 's/^QUEUED-HEAVY \([0-9:]*\) TURN: running later.*/\1/p' $S/mcap13b.out)
ok "#9139: a capped run keeps its place through a cut wait; a run that joined during the cut goes after it (turns at ${ta13:-none} and ${tb13:-none})" '[ "$ra" = 0 ] && [ "$rb" = 0 ] && [ -n "$ta13" ] && [ -n "$tb13" ] && ! [[ "$ta13" > "$tb13" ]] && ! grep -q "RUNNING BESIDE" $S/mcap13a.out'
# Review 4: a beside run's wrapper SIGKILLed: its watcher stops the command and writes the end the wrapper could not.
# kosmos#5727: the command ignores TERM, so it lives through the watcher's whole 6 s grace, until its KILL.
cap_hold $S/mcap14 "queued run (not a cut): fake heavy"
( cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/mcap14 QUEUED_HEAVY_CAP_S=1 QUEUED_HEAVY_STOP_GRACE_S=6 exec perl -MPOSIX -e 'POSIX::setsid(); exec @ARGV or die' /bin/bash $QH "cap-killed" sh -c 'trap "" TERM; sleep 60' ) </dev/null > $S/mcap14.out 2>&1 & PK=$!
# kosmos#5727: KILL only once the watcher exists. "RUNNING BESIDE" is printed before the command and its watcher start,
# and a KILL in that gap leaves no watcher, so no end note ever comes, however long the wait below (two CI reds of
# 2026-12-14). The watcher is told by its own `sleep 5`, not by counting group leaders as wl9118 does: a beside run
# records its slot between the two, with job control on, so the ps pipeline it runs there leads a group too.
watched14() { local c k; for c in $(pgrep -P "$PK"); do for k in $(pgrep -P "$c"); do [ "$(ps -o command= -p "$k" 2>/dev/null)" = "sleep 5" ] && return 0; done; done; return 1; }
until_true 40 'grep -q "RUNNING BESIDE" $S/mcap14.out && watched14'; s14=$?   # pipe-status-ok
# Review 6: the slot names the command's group too, so a second capped run waits while the killed wrapper's command
# still runs, and goes beside only once the watcher has stopped it.
# kosmos#5727: it is seen waiting BEFORE the KILL. Started after it, a slow machine could use up the few seconds until
# the watcher acted, and the second run then never met the held slot.
( cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/mcap14 QUEUED_HEAVY_CAP_S=1 KOSMOS_WAIT_EVERY_S=1 exec perl -e 'alarm(shift); exec @ARGV or die' 90 /bin/bash $QH "cap-after-kill" sh -c 'echo AK-RAN' ) > $S/mcap14b.out 2>&1 & PK2=$!
until_true 30 'grep -q "another run is already beside the holder" $S/mcap14b.out'; h14=$?   # pipe-status-ok
kill -KILL "$PK" 2>/dev/null; wait "$PK" 2>/dev/null
# kosmos#5727: the KILLED run's own end line, not any end line, and in the log or a pending file (a writer that loses
# the lock writes one, folded in later). "Any E line" passed without the watcher's note: with the watcher slow, the
# second capped run broke the dead run's slot, ran, and wrote an E of its own (measured: a 35 s sleep before the note
# left this arm green). And not 30 s of wall clock from the KILL (run 48761259977: the note came the second that ran
# out): the wait starts once the second run has ended (its own alarm, 90 s, bounds that), and 30 s more is what bounds
# the note. Review 1: the second run's end is only where the wait starts, not proof the note is written.
# Every file the reader reads, in its order (kosmos_beside_runs_since): pending-tmp, pending, folding, then the log, each
# glob expanded only after the one before was read, so a line folded in during the read is still met (review 2).
bl14() { local f=$S/mcap14/beside-runs.log; cat "$f".pending-tmp.* 2>/dev/null; cat "$f".pending.* 2>/dev/null; cat "$f".folding.* 2>/dev/null; cat "$f" 2>/dev/null; true; }
id14of() { bl14 | sed -n "s/^S \([^ ]*\) [0-9]* cap-killed.*/\1/p" | head -1; }   # the killed run's id, from its start line
end14() { [ -n "$id14" ] && bl14 | grep -q "^E $id14 "; }   # that run's end line, in any of the files
id14=""; until_true 5 'id14=$(id14of); [ -n "$id14" ]'
wait "$PK2"; rk2=$?   # pipe-status-ok
until_true 30 end14; e14=$?   # pipe-status-ok
ok "#9139: a SIGKILLed beside wrapper's watcher writes ITS end note (${id14:-no start line found}; watcher seen before the KILL rc $s14, note found rc $e14; the holder's summary does not read it as still going)" '[ "$s14" = 0 ] && [ "$e14" = 0 ]'
# Review 1: the killed run's own end too, wherever it is: the first E in the log can be the second run's own whenever the
# watcher's note went to a pending file (a writer that loses the lock writes one). Review 2: and the second run's start
# from every file too (its S can go to a pending file the same way), both read with a retry like the arm above.
ea14of() { [ -n "$id14" ] && bl14 | sed -n "s/^E $id14 \([0-9]*\)\$/\1/p" | head -1; }
sb14of() { bl14 | sed -n 's/^S queued-heavy-[0-9]*-[0-9]* \([0-9]*\) cap-after-kill$/\1/p' | tail -1; }
ea14=""; sb14=""; until_true 5 'ea14=$(ea14of); sb14=$(sb14of); [ -n "$ea14" ] && [ -n "$sb14" ]'
# Review 3: the slot is free from the moment the command's leader went, and the note's time is read just after (the lock
# does not move it: kosmos_note_beside_run reads the time first), so the next run can start in that gap and read a
# second before the note across a second boundary. 2 s of slack, as timestamps are whole seconds. A next run that did
# not wait starts at least the 6 s grace before the note, so the slack does not hide it.
ea14s=$(( ${ea14:-0} - 2 ))
ok "#9139: after a SIGKILLed wrapper, the next capped run waits for its command to stop (end ${ea14:-?}, next start ${sb14:-?}; seen waiting before the KILL rc $h14) and the slot is freed" '[ "$s14" = 0 ] && [ "$h14" = 0 ] && [ "$rk2" = 0 ] && [ -n "$ea14" ] && [ -n "$sb14" ] && [ "$sb14" -ge "$ea14s" ] && grep -q AK-RAN $S/mcap14b.out && [ ! -e $S/mcap14/queued-heavy-beside.slot ]'
# Review 5: ONE beside run at a time. A second capped run waits while the first is beside the holder and goes beside
# only after the first ends (both used to go at once: three heavy runs on the box).
cap_hold $S/mcap15 "queued run (not a cut): fake heavy"
( cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/mcap15 QUEUED_HEAVY_CAP_S=1 exec perl -e 'alarm(shift); exec @ARGV or die' 90 /bin/bash $QH "beside-a" sh -c 'sleep 8' ) > $S/mcap15a.out 2>&1 & PA15=$!
until_true 40 'grep -q "RUNNING BESIDE" $S/mcap15a.out'
( cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/mcap15 QUEUED_HEAVY_CAP_S=1 KOSMOS_WAIT_EVERY_S=1 exec perl -e 'alarm(shift); exec @ARGV or die' 90 /bin/bash $QH "beside-b" sh -c 'echo B-RAN' ) > $S/mcap15b.out 2>&1 & PB15=$!
wait "$PA15"; ra=$?; wait "$PB15"; rb=$?
id15a=$(sed -n 's/^S \(queued-heavy-[0-9]*-[0-9]*\) [0-9]* beside-a$/\1/p' $S/mcap15/beside-runs.log | tail -1)
ea15=$(sed -n "s/^E ${id15a:-none} \([0-9]*\)$/\1/p" $S/mcap15/beside-runs.log | tail -1); sb15=$(sed -n 's/^S queued-heavy-[0-9]*-[0-9]* \([0-9]*\) beside-b$/\1/p' $S/mcap15/beside-runs.log | tail -1)
ok "#9139: a second capped run waits while another is beside the holder, then goes beside (a ends ${ea15:-?}, b starts ${sb15:-?})" '[ "$ra" = 0 ] && [ "$rb" = 0 ] && [ -n "$ea15" ] && [ -n "$sb15" ] && [ "$sb15" -ge "$ea15" ] && grep -q "another run is already beside the holder" $S/mcap15b.out && grep -q B-RAN $S/mcap15b.out'
# Review 5: a claimless cut, a free box and an earlier waiter: the take is lost every time, and each lost take must sleep
# (it looped 22 times in 12 s, probing ps and taking the take lock beside a cut).
mkdir -p $S/mcap16; ( KOSMOS_RUN_MARKER_DIR=$S/mcap16 exec bash -c '. "$1/tools/lib/cut-guard.sh"; kosmos_mark_suite_waiting $(( $(date +%s) - 100 )); while :; do sleep 1; done' _ "$ROOT" ) & EWP16=$!
until_true 10 '[ -n "$(ls $S/mcap16 | grep "^suitewait\.")" ]'
printf '#!/bin/sh\n[ -e %s/cut-on ] && { echo "%s bash tools/release.sh 9.9.9"; exit 0; }\nexit 1\n' $S/mcap16 $H > $S/cutprobe16; chmod +x $S/cutprobe16; touch $S/mcap16/cut-on
# Not bounded by an alarm: a foreground run traps ALRM (review 5 of #9118) and runs on. It runs 12 s, then the earlier
# waiter and the cut are taken away, so it gets its turn and ends; only lost takes in those 12 s are counted.
( cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/mcap16 KOSMOS_CUT_PROBE=$S/cutprobe16 QUEUED_HEAVY_CAP_S=0 KOSMOS_WAIT_EVERY_S=4 exec perl -e 'alarm(shift); exec @ARGV or die' 120 /bin/bash $QH "cap-nospin" true ) > $S/mcap16.out 2>&1 & NP16=$!
perl -e 'select(undef, undef, undef, 12)'; n16=$(grep -c "did not get the turn" $S/mcap16.out)
kill "$EWP16" 2>/dev/null; wait "$EWP16" 2>/dev/null; rm -f $S/mcap16/cut-on; wait "$NP16"; r16=$?
p16=$(grep -c "waiting past the cap (pass 1," $S/mcap16.out)
ok "#9139: a take lost beside a claimless cut sleeps before the next ($n16 lost takes in 12 s, pass 1 said $p16 times, rc $r16)" '[ "$n16" -ge 1 ] && [ "$n16" -le 5 ] && [ "$p16" -le 1 ] && [ "$r16" = 0 ]'
# Review 5: a beside slot left by a run that is gone is broken, the run goes beside, and its own slot goes at its end.
sleep 0 & DEAD17=$!; wait "$DEAD17"   # review 6: a pid known to be gone (a literal one can be live on macOS)
cap_hold $S/mcap17 "queued run (not a cut): fake heavy"; mkdir -p $S/mcap17/queued-heavy-beside.slot; echo "$DEAD17" > $S/mcap17/queued-heavy-beside.slot/pid
o=$(cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/mcap17 QUEUED_HEAVY_CAP_S=1 perl -e 'alarm(shift); exec @ARGV or die' 60 /bin/bash $QH "cap-deadslot" sh -c 'echo DS-RAN' 2>&1)
ok "#9139: a beside slot whose run is gone is broken, and the run's own slot is released at its end" '[[ "$o" == *"RUNNING BESIDE"* && "$o" == *DS-RAN* ]] && [ ! -e $S/mcap17/queued-heavy-beside.slot ]'
# Review 7: KOSMOS_WAIT_MAX_S=0 with a cap gives up before it sleeps; each early give-up now waits one poll (it spun:
# 113 rounds in 10 s before the deadline).
cap_hold $S/mcap18 "queued run (not a cut): fake heavy"
o=$(cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/mcap18 QUEUED_HEAVY_CAP_S=6 KOSMOS_WAIT_MAX_S=0 KOSMOS_WAIT_EVERY_S=2 perl -e 'alarm(shift); exec @ARGV or die' 60 /bin/bash $QH "cap-max0" sh -c 'echo M0-RAN' 2>&1)
n18=$(printf '%s\n' "$o" | grep -c "did not get the turn")
ok "#9139: a cap with KOSMOS_WAIT_MAX_S=0 waits a poll between give-ups ($n18 rounds in 6 s), then runs beside" '[ "$n18" -le 5 ] && [[ "$o" == *"RUNNING BESIDE"* && "$o" == *M0-RAN* ]]'
# Review 7: a slot whose pid now belongs to an UNRELATED live process (its start differs from the one recorded) is a
# left-behind slot: broken, and the run goes beside (it waited past its cap for ever).
cap_hold $S/mcap19 "queued run (not a cut): fake heavy"
perl -e 'select(undef, undef, undef, 60)' < /dev/null > /dev/null 2>&1 & LIVE19=$!
mkdir -p $S/mcap19/queued-heavy-beside.slot; echo "Mon Jan  1 00:00:00 2001" > $S/mcap19/queued-heavy-beside.slot/pstart; echo "$LIVE19" > $S/mcap19/queued-heavy-beside.slot/pid
TZ=UTC touch -t "$(TZ=UTC date -r $(( $(date +%s) - 400 )) +%Y%m%d%H%M.%S 2>/dev/null || TZ=UTC date -d "@$(( $(date +%s) - 400 ))" +%Y%m%d%H%M.%S)" $S/mcap19/queued-heavy-beside.slot
o=$(cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/mcap19 QUEUED_HEAVY_CAP_S=1 perl -e 'alarm(shift); exec @ARGV or die' 40 /bin/bash $QH "cap-reused" sh -c 'echo RU-RAN' 2>&1)
kill "$LIVE19" 2>/dev/null; wait "$LIVE19" 2>/dev/null
# It must go beside AT ONCE: never wait on that slot. (A run that waited for the stand-in to exit also went beside in the
# end, which is how this arm first passed with the start check removed.)
ok "#9139: a slot whose pid was reused by an unrelated live process is broken at once, and the run goes beside" '[[ "$o" == *"RUNNING BESIDE"* && "$o" == *RU-RAN* && "$o" != *"another run is already beside"* ]] && [ ! -e $S/mcap19/queued-heavy-beside.slot ]'
# Review 8: a slot whose command group number was taken by an UNRELATED group whose own leader then exited (its child
# lives on in it) is a left-behind slot: broken at once. (It read live, start unreadable, and held every capped run.)
sleep 0 & DEAD20=$!; wait "$DEAD20"
perl -MPOSIX -e 'POSIX::setsid(); exit 0 if fork(); select(undef, undef, undef, 60)' < /dev/null > /dev/null 2>&1 & G20=$!
until_true 10 'LC_ALL=C pgrep -g "$G20" >/dev/null'
cap_hold $S/mcap20 "queued run (not a cut): fake heavy"; mkdir -p $S/mcap20/queued-heavy-beside.slot
echo "Mon Jan  1 00:00:00 2001" > $S/mcap20/queued-heavy-beside.slot/gstart; echo "$DEAD20 $G20" > $S/mcap20/queued-heavy-beside.slot/pid
TZ=UTC touch -t "$(TZ=UTC date -r $(( $(date +%s) - 400 )) +%Y%m%d%H%M.%S 2>/dev/null || TZ=UTC date -d "@$(( $(date +%s) - 400 ))" +%Y%m%d%H%M.%S)" $S/mcap20/queued-heavy-beside.slot
o=$(cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/mcap20 QUEUED_HEAVY_CAP_S=1 perl -e 'alarm(shift); exec @ARGV or die' 40 /bin/bash $QH "cap-orphgroup" sh -c 'echo OG-RAN' 2>&1)
kill -- "-$G20" 2>/dev/null
ok "#9139: a slot whose group number was taken by an unrelated group with no leader is broken at once" '[[ "$o" == *"RUNNING BESIDE"* && "$o" == *OG-RAN* && "$o" != *"another run is already beside"* ]] && [ ! -e $S/mcap20/queued-heavy-beside.slot ]'
# Review 8: a holder this run cannot signal (EPERM: pid 1 here, as a sandbox or another user sees a live run) is ALIVE,
# so its slot holds: the capped run waits and does not go beside. Skipped as root (pid 1 could then be signalled).
if ! kill -0 1 2>/dev/null; then
  if [ -r /proc/1/stat ]; then P1="$(sed 's/.*) //' /proc/1/stat | awk '{print "t" $20}')"; else P1="$(TZ=UTC LC_ALL=C ps -o lstart= -p 1 | tr -s ' ' | sed 's/^ //; s/ $//')"; fi
  cap_hold $S/mcap21 "queued run (not a cut): fake heavy"; mkdir -p $S/mcap21/queued-heavy-beside.slot
  printf '%s\n' "$P1" > $S/mcap21/queued-heavy-beside.slot/pstart; echo 1 > $S/mcap21/queued-heavy-beside.slot/pid
  ( cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/mcap21 QUEUED_HEAVY_CAP_S=1 KOSMOS_WAIT_EVERY_S=1 exec /bin/bash $QH "cap-eperm" sh -c 'echo EP-RAN' ) > $S/mcap21.out 2>&1 & P21=$!
  until_true 20 'grep -q "another run is already beside" $S/mcap21.out'; w21=$?
  kill "$P21" 2>/dev/null; wait "$P21" 2>/dev/null
  ok "#9139: a slot whose holder cannot be signalled (EPERM) still holds: the capped run waits, not beside" '[ "$w21" = 0 ] && ! grep -q "RUNNING BESIDE" $S/mcap21.out'
else ok "#9139: (skipped as root) the EPERM slot arm" true; fi
cap_hold $S/mcap3 "queued run (not a cut): fake heavy"
o=$(cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/mcap3 KOSMOS_WAIT_QUEUE_CEIL_S=2 perl -e 'alarm(shift); exec @ARGV or die' 60 /bin/bash $QH "nocap" touch $S/nocap-ran 2>&1); r=$?
ok "#9139 CONTROL: with no cap, a run that cannot get a turn is still refused (exit 4) and runs nothing" '[ "$r" = 4 ] && [[ "$o" == *REFUSED* ]] && [ ! -e $S/nocap-ran ] && [ ! -e $S/mcap3/beside-runs.log ]'
cap_hold $S/mcap4 "queued run (not a cut): fake heavy"
o=$(cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/mcap4 QUEUED_HEAVY_CAP_S=15m KOSMOS_WAIT_QUEUE_CEIL_S=2 perl -e 'alarm(shift); exec @ARGV or die' 60 /bin/bash $QH "badcap" touch $S/badcap-ran 2>&1); r=$?
ok "#9139: a cap that is not a number is no cap (refused, nothing run beside)" '[ "$r" = 4 ] && [ ! -e $S/badcap-ran ] && [[ "$o" != *"waits at most"* ]]'

# kosmos#9217: a main turn tells the board (kosmos heavy start) with this script's own pid, detached, so the run never
# waits on the board and the line clears itself when the script exits; off (this file's default, and run-tests.sh's) it
# asks nothing; a light run does not, unless it runs a suite; a beside run does; a long name is cut to 80 characters; a
# failing, noisy kosmos changes nothing about the run. $S/bin/kosmos is the stand-in.
calls() { until_true 10 '[ -s $S/kosmos-calls ]'; }
# kosmos#9978: a main turn's label ends with until when its claim holds the machine at least (cut-guard.sh).
UT=' \(held at least until [0-9]{2}:[0-9]{2} [A-Za-z0-9+:-]+\)'
rm -f $S/kosmos-calls
o=$(cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/mann QUEUED_HEAVY_ANNOUNCE=1 TMUX_PANE=%42 /bin/bash $QH "ann job" sh -c 'echo "HOLDER $(cut -d- -f1 $KOSMOS_RUN_MARKER_DIR/machine-claim)"' 2>&1); calls
hp=$(printf '%s\n' "$o" | sed -n 's/^HOLDER \([0-9]*\)$/\1/p')
ok "#9217: a main turn asks the board, with the wrapper's own pid, says so, and the run still goes" '[[ "$o" == *"END rc=0"* && "$o" == *"asked the board to show this run"* ]] && [ -n "$hp" ] && grep -qxE "heavy start ann job$UT --pid $hp" $S/kosmos-calls'
rm -f $S/kosmos-calls
# kosmos#9978: each renewal of the claim says it again, for the same pid, with the claim's new expiry (the board keeps
# the first "since" for that pid). Renewals every second. (The time is to the minute, so this
# arm shows it is said again each renewal, not that it moves: test-machine-claim-1962.sh pins it to the claim's expiry.)
o=$(cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/mannrenew QUEUED_HEAVY_ANNOUNCE=1 QUEUED_HEAVY_RENEW_SEC=1 TMUX_PANE=%42 /bin/bash $QH "renew job" sh -c 'echo "HOLDER $(cut -d- -f1 $KOSMOS_RUN_MARKER_DIR/machine-claim)"; sleep 10' 2>&1); calls
until_true 10 '[ "$(grep -c "held at least" $S/kosmos-calls 2>/dev/null)" -ge 3 ]'   # review 5: detached calls may still be landing
hp=$(printf '%s\n' "$o" | sed -n 's/^HOLDER \([0-9]*\)$/\1/p')
ok "#9978: every renewal of the claim tells the board again, for the same pid, with the until" '[[ "$o" == *"END rc=0"* ]] && [ -n "$hp" ] && [ "$(grep -cxE "heavy start renew job$UT --pid $hp" $S/kosmos-calls)" -ge 3 ] && [ "$(grep -cvxE "heavy start renew job$UT --pid $hp" $S/kosmos-calls)" = 0 ]'
rm -f $S/kosmos-calls
# Review 1: once the renewer stops (QUEUED_HEAVY_MAX_RENEWALS), the board is told once more with no time, so a lapsed
# claim is not shown as holding the machine; the run itself is still shown. Review 4/5: not while a claim under the
# run's cookie is live, including one the COMMAND keeps renewing past the renewer's cap (as a cut run through a turn
# does): here a one-minute claim the command renews once at about 30 s, so the last word waits for that later expiry.
# Review 7: the command's renewal is said again with its time (three timed lines: the turn, the renewal, the command's
# renewal seen by the waiting renewer). The arm takes about 2 minutes; the stand-in notes each call's time.
rm -f $S/kosmos-calls-t
o=$(cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/mannstop QUEUED_HEAVY_ANNOUNCE=1 QUEUED_HEAVY_RENEW_SEC=1 QUEUED_HEAVY_MAX_RENEWALS=1 QUEUED_HEAVY_CLAIM_MIN=1 TMUX_PANE=%42 /bin/bash $QH "stop job" bash -c 'echo "HOLDER $(cut -d- -f1 $KOSMOS_RUN_MARKER_DIR/machine-claim)"; sleep 30; . "$1"; KOSMOS_CLAIM_KEEP_LABEL=1 kosmos_claim_machine 1; echo "EXP $(cut -d" " -f3 $KOSMOS_RUN_MARKER_DIR/machine-claim)"; sleep 85' _ "$QUEUED_HEAVY_LIB/tools/lib/cut-guard.sh" 2>&1); calls; sleep 3
hp=$(printf '%s\n' "$o" | sed -n 's/^HOLDER \([0-9]*\)$/\1/p'); ce=$(printf '%s\n' "$o" | sed -n 's/^EXP \([0-9]*\)$/\1/p')
pt=$(sed -n "s/^\([0-9]*\) heavy start stop job --pid $hp\$/\1/p" $S/kosmos-calls-t 2>/dev/null | head -1)
ok "#9978: when the renewer stops, the last word has no until, and comes only once the run's claim has lapsed, a renewal by the command included" '[[ "$o" == *"STOPPED RENEWING"* && "$o" == *"END rc=0"* ]] && [ -n "$hp" ] && [ -n "$ce" ] && [ -n "$pt" ] && [ "$pt" -ge "$ce" ] && [ "$(grep -cxE "heavy start stop job$UT --pid $hp" $S/kosmos-calls)" -ge 3 ] && [ "$(tail -1 $S/kosmos-calls)" = "heavy start stop job --pid $hp" ]'
rm -f $S/kosmos-calls
o=$(cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/mann0 /bin/bash $QH "quiet job" true 2>&1); sleep 3
ok "#9217: under private markers with QUEUED_HEAVY_ANNOUNCE=0, nothing is asked and nothing is said" '[[ "$o" == *"END rc=0"* && "$o" != *"the board"* ]] && [ ! -e $S/kosmos-calls ]'
rm -f $S/kosmos-calls
o=$(cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/manndef QUEUED_HEAVY_ANNOUNCE= /bin/bash $QH "default job" true 2>&1); sleep 3
ok "#9217: left unset, a run whose markers are a private folder (a test's) asks nothing" '[[ "$o" == *"END rc=0"* && "$o" != *"the board"* ]] && [ ! -e $S/kosmos-calls ]'
rm -f $S/kosmos-calls
o=$(cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/mannside QUEUED_HEAVY_ANNOUNCE=1 TMUX_PANE=%42 /bin/bash $QH --light "light job" true 2>&1); sleep 3
ok "#9217: a --light run, given an ordinary turn on a free machine, announces nothing" '[[ "$o" == *"TURN: running light job"* && "$o" == *"END rc=0"* ]] && [ ! -e $S/kosmos-calls ]'
o=$(cd $S/cwd && KOSMOS_RUN_MARKER_DIR=$S/mannbc QUEUED_HEAVY_ANNOUNCE=1 TMUX_PANE=%42 /bin/bash $QH --light "light suite" bash tools/run-tests.sh 2>&1); calls
ok "#9217: a --light run that runs a suite takes an ordinary turn, and announces" 'grep -qE "^heavy start light suite$UT --pid [0-9]+$" $S/kosmos-calls'
rm -f $S/kosmos-calls
long=$(printf 'L%.0s' $(seq 1 100))
o=$(cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/mannlong QUEUED_HEAVY_ANNOUNCE=1 TMUX_PANE=%42 /bin/bash $QH "$long" true 2>&1); calls
ok "#9217 (#9978): a long run name is cut so the whole label, its until included, is 80 characters at most" 'll=$(sed -n "s/^heavy start \(L.*)\) --pid [0-9]*$/\1/p" $S/kosmos-calls | head -1); [ -n "$ll" ] && [ "${#ll}" -le 80 ] && [ "${#ll}" -ge 70 ] && printf "%s\n" "$ll" | grep -qxE "L+$UT"'
rm -f $S/kosmos-calls; : > $S/kosmos-noisy
o=$(cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/mannnoisy QUEUED_HEAVY_ANNOUNCE=1 TMUX_PANE=%42 /bin/bash $QH "noisy" sh -c 'exit 3' 2>&1); r=$?; calls; sleep 1
rm -f $S/kosmos-noisy
ok "#9217: a kosmos that fails and prints changes nothing: the run keeps its own exit code, and none of its words show" '[ "$r" = 3 ] && [[ "$o" == *"END rc=3"* && "$o" != *KOSMOS-STUB* ]] && [ -s $S/kosmos-calls ]'
rm -f $S/kosmos-calls; : > $S/kosmos-slow
t0=$(date +%s); o=$(cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/mannslow QUEUED_HEAVY_ANNOUNCE=1 TMUX_PANE=%42 /bin/bash $QH "slow board" true 2>&1); t1=$(date +%s); calls
rm -f $S/kosmos-slow
ok "#9217: the call is detached: a board that waits until this arm is done (30 s at most) does not hold the run (it took $((t1-t0)) s)" '[[ "$o" == *"END rc=0"* ]] && [ $((t1-t0)) -lt 20 ] && [ -s $S/kosmos-calls ]'
rm -f $S/kosmos-calls
o=$(cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/mannpath QUEUED_HEAVY_ANNOUNCE=1 TMUX_PANE=%42 /bin/bash $QH "cut 0.9 tools/release.sh after run-tests" true 2>&1); calls
ok "#9217: no word of the label can read as a script in argv (#5467): /, .sh and run-tests are broken up" 'grep -qxE "heavy start cut 0.9 tools release sh after run tests$UT --pid [0-9]+" $S/kosmos-calls'
rm -f $S/kosmos-calls; mkdir -p $S/home
o=$(cd /tmp && unset KOSMOS_RUN_MARKER_DIR QUEUED_HEAVY_ANNOUNCE; HOME=$S/home TMUX_PANE=%42 /bin/bash $QH "real markers" true 2>&1); calls
ok "#9217: with the real markers (unset) and nothing else said, a run announces: the fleet's default" '[[ "$o" == *"END rc=0"* && "$o" == *"asked the board"* ]] && grep -qE "^heavy start real markers$UT --pid [0-9]+$" $S/kosmos-calls'
rm -f $S/kosmos-calls
o=$(cd /tmp && unset KOSMOS_RUN_MARKER_DIR; HOME=$S/home TMUX_PANE=%42 QUEUED_HEAVY_ANNOUNCE=0 /bin/bash $QH "opted out" true 2>&1); sleep 3
ok "#9217: with the real markers, QUEUED_HEAVY_ANNOUNCE=0 still asks nothing" '[[ "$o" == *"END rc=0"* && "$o" != *"the board"* ]] && [ ! -e $S/kosmos-calls ]'
o=$(cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/mannnobody QUEUED_HEAVY_ANNOUNCE=1 TMUX_PANE= KOSMOS_AGENT_TOKEN= /bin/bash $QH "nobody" true 2>&1); sleep 3
ok "#9217: with no agent token and no pane, nothing is asked, and the line says why" '[[ "$o" == *"nothing here names the agent"* && "$o" == *"END rc=0"* ]] && [ ! -e $S/kosmos-calls ]'
o=$(cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/manndash QUEUED_HEAVY_ANNOUNCE=1 TMUX_PANE=%42 /bin/bash $QH " -x" true 2>&1); sleep 3
ok "#9217: a name that starts with - (after its spaces) is not sent, and the line says why" '[[ "$o" == *"a name starting with - cannot be a label"* ]] && [ ! -e $S/kosmos-calls ]'
rm -f $S/kosmos-calls
cap_hold $S/mannbeside "queued run (not a cut): fake heavy"
o=$(cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/mannbeside QUEUED_HEAVY_CAP_S=2 QUEUED_HEAVY_ANNOUNCE=1 TMUX_PANE=%42 perl -e 'alarm(shift); exec @ARGV or die' 60 /bin/bash $QH "beside job" true 2>&1); calls
ok "#9217: a beside run (past the cap) announces too" '[[ "$o" == *"RUNNING BESIDE"* ]] && grep -qE "^heavy start beside job --pid [0-9]+$" $S/kosmos-calls'
rm -f $S/kosmos-calls

# kosmos#9246: a caller that names the real marker folder itself is on the real markers, so it announces (trailing
# slash and a symlink to it alike); control characters in the name become spaces, so the board does not refuse it.
mkdir -p $S/home/.cache/kosmos-run-markers; ln -sfn $S/home/.cache/kosmos-run-markers $S/markers-link
o=$(cd /tmp && unset QUEUED_HEAVY_ANNOUNCE; HOME=$S/home KOSMOS_RUN_MARKER_DIR=$S/home/.cache/kosmos-run-markers/ TMUX_PANE=%42 /bin/bash $QH "named real" true 2>&1); calls
ok "#9246: the real marker folder named explicitly (with a trailing slash) announces, as unset does" '[[ "$o" == *"END rc=0"* && "$o" == *"asked the board"* ]] && grep -qE "^heavy start named real$UT --pid [0-9]+$" $S/kosmos-calls'
rm -f $S/kosmos-calls
o=$(cd /tmp && unset QUEUED_HEAVY_ANNOUNCE; HOME=$S/home KOSMOS_RUN_MARKER_DIR=$S/markers-link TMUX_PANE=%42 /bin/bash $QH "linked real" true 2>&1); calls
ok "#9246: a symlink to the real marker folder announces too" '[[ "$o" == *"asked the board"* ]] && grep -qE "^heavy start linked real$UT --pid [0-9]+$" $S/kosmos-calls'
rm -f $S/kosmos-calls
# Round 7: the negative, where the real folder exists (so both physical paths resolve): another folder named under the
# same HOME stays quiet, whatever this computer's own ~/.cache holds.
o=$(cd /tmp && unset QUEUED_HEAVY_ANNOUNCE; HOME=$S/home KOSMOS_RUN_MARKER_DIR=$S/mannother TMUX_PANE=%42 /bin/bash $QH "other folder" true 2>&1); sleep 3
ok "#9246: with the real folder present, another folder named explicitly still asks nothing and says nothing" '[[ "$o" == *"END rc=0"* && "$o" != *"the board"* ]] && [ ! -e $S/kosmos-calls ]'
rm -f $S/kosmos-calls
# Round 8: end to end, a non-ASCII space reaches the leading-dash check as a space (under a C locale, where bash's
# [[:space:]] would not see an NBSP), so the name is not sent and the line says why.
o=$(cd /tmp && LC_ALL=C KOSMOS_RUN_MARKER_DIR=$S/mannnbsp QUEUED_HEAVY_ANNOUNCE=1 TMUX_PANE=%42 /bin/bash $QH "$(printf '\302\240-x')" true 2>&1); sleep 3
ok "#9246: under a C locale, a name of an NBSP then -x is not sent, and the line says why" '[[ "$o" == *"a name starting with - cannot be a label"* ]] && [ ! -e $S/kosmos-calls ]'
rm -f $S/kosmos-calls
o=$(cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/mannctl QUEUED_HEAVY_ANNOUNCE=1 TMUX_PANE=%42 /bin/bash $QH "$(printf 'ctl\tjob\nx\033y')" true 2>&1); calls
ok "#9246: a tab, a newline and an escape in the name are sent as spaces, on one line" '[ "$(wc -l < $S/kosmos-calls | tr -d " ")" = 1 ] && grep -qxE "heavy start ctl job x y$UT --pid [0-9]+" $S/kosmos-calls'
rm -f $S/kosmos-calls
o=$(cd /tmp && LC_ALL=C KOSMOS_RUN_MARKER_DIR=$S/mannsep QUEUED_HEAVY_ANNOUNCE=1 TMUX_PANE=%42 /bin/bash $QH "$(printf 'sep\342\200\250rlo\342\200\256c1\302\205end')" true 2>&1); calls
ok "#9246: under a C locale, a line separator, a direction mark and a C1 control are sent as spaces too" 'grep -qxE "heavy start sep rlo c1 end$UT --pid [0-9]+" $S/kosmos-calls'
rm -f $S/kosmos-calls
# kosmos#9246 round 2: every BMP character the board's own normalizeLabel refuses inside a label, or reads as a space,
# comes out of queued-heavy's _qh_board_text as exactly a space, in a C locale and in this computer's UTF-8 one. The list
# is the board's, not a copy of the script's, so a character missing from the script reds here. (Round 3: the function
# is read from the real script, not the shim; node is the real one; and LC_ALL is exported in the subshell, as bash 3.2
# ignores a temporary LC_ALL on a function call. A UTF-8 locale is where [[:cntrl:]] already catches most of the list,
# so the C pass is the one that pins it.)
sed -n '/^_qh_board_text() {$/,/^}$/p' "$REAL_QH" > $S/boardtext.sh
btutf=$(locale -a 2>/dev/null | grep -ixE 'en_US\.utf-?8' | head -n 1)
[ -n "$btutf" ] || btutf=$(locale -a 2>/dev/null | grep -iE '\.utf-?8$' | head -n 1)
"$REAL_NODE" - "$ROOT/engine/heavyjobs.js" > $S/bt-chars <<'JS'
const hj = require(process.argv[2]);
for (let cp = 0x01; cp <= 0xffff; cp++) {   // NUL cannot be in a bash string; round 6: the ASCII controls and DEL too
  if (cp >= 0xd800 && cp <= 0xdfff) continue;
  const c = String.fromCodePoint(cp);
  let kind = null;
  try { hj.normalizeLabel('a' + c + 'b'); } catch { kind = 'refused'; }
  if (!kind && /\s/.test(c)) kind = 'space';
  if (kind) console.log(Buffer.from(c).toString('hex') + ' ' + kind);
}
JS
for loc in C ${btutf:-}; do
  ( export LC_ALL=$loc; . $S/boardtext.sh
    while read -r hex kind; do
      in=$(printf "a$(printf '%s' "$hex" | sed 's/../\\x&/g')b")
      printf '%s %s %s\n' "$loc" "$kind" "$(_qh_board_text "$in" | od -An -tx1 | tr -d ' \n')"
    done < $S/bt-chars )
done > $S/bt-out
btbad=$("$REAL_NODE" - "$ROOT/engine/heavyjobs.js" "$S/bt-out" "$(wc -l < $S/bt-chars | tr -d ' ')" "C ${btutf:-}" <<'JS'
const hj = require(process.argv[2]);
const rows = require('fs').readFileSync(process.argv[3], 'utf8').split('\n').filter(Boolean);
const want = Number(process.argv[4]), locs = process.argv[5].trim().split(/\s+/);
let bad = 0;
for (const loc of locs) if (rows.filter((r) => r.startsWith(loc + ' ')).length !== want) { bad++; console.error('BAD board text: ' + loc + ' has the wrong number of rows'); }
for (const r of rows) {
  const [loc, kind, hex] = r.split(' ');
  const out = Buffer.from(hex || '', 'hex').toString('utf8');
  let ok = out === 'a b';
  try { hj.normalizeLabel(out); } catch { ok = false; }
  if (!ok) { bad++; if (bad <= 5) console.error('BAD board text: ' + loc + ' ' + kind + ' ' + hex); }
}
console.log(rows.length + ' ' + bad);
JS
)
# A computer with no UTF-8 locale (a minimal Linux image) runs the C pass alone and says so: that pass is the one that
# pins the list (round 4), and the node check above still holds each pass that ran to the full count of characters.
btnote=" and $btutf"; [ -n "$btutf" ] || btnote=" (UTF-8 pass skipped: no UTF-8 locale on this computer)"
ok "#9246: every character the board refuses or trims becomes a space, in C$btnote ($btbad: rows, bad)" '[ -s $S/boardtext.sh ] && [ "${btbad#* }" = 0 ] && [ "${btbad% *}" -ge 60 ]'

# kosmos#10196: a waiter whose caller has gone leaves the queue and runs nothing. Each arm: a starter shell (its own
# session, so killing it signals nothing else) starts a waiter behind a fake heavy holder, then the starter is KILLED,
# as a cancelled CI job's step shell is. orph10196 <name> <env assignments...>: prints nothing, sets OS (starter) OW (waiter).
# Review 7: a pid from an arm is signalled only while it is still this test's (its command line names this run's
# folder, or the script under test); a pid that has ended may belong to anyone by now.
mine10196() { local c; c="$(ps -ww -o command= -p "${1:-0}" 2>/dev/null)"; case "$c" in *"$S"*|*"$REAL_QH"*) return 0 ;; esac; return 1; }
end10196() { local q; for q in "$@"; do case "$q" in ''|*[!0-9]*|0|1) continue ;; esac; mine10196 "$q" && kill -KILL "$q" 2>/dev/null; done; return 0; }
orph10196() {
  local n=$1; shift
  mkdir -p $S/m10196-$n; [ -e $S/m10196-$n/machine-claim ] || printf '%s-%s-1 %s %s host queued run (not a cut): fake heavy\n' $H $((NOW-300)) $H $((NOW+1800)) > $S/m10196-$n/machine-claim
  rm -f $S/o10196-$n.pid $S/o10196-$n.log $S/o10196-$n.spid
  # ORPH_NOREAP: the starter is a CHILD of a process that never reaps it (bash reaps its own at once), so a killed
  # starter stays a zombie. Its pid is written to o10196-<name>.spid; OS is then the parent that holds it.
  local pl='POSIX::setsid(); exec @ARGV or die'
  [ -z "${ORPH_NOREAP:-}" ] || pl='POSIX::setsid(); my $p=fork; if(!$p){exec @ARGV or die} open(F,">",$ENV{ORPH_SPID}); print F $p; close F; sleep 300'
  ( cd /tmp && export KOSMOS_RUN_MARKER_DIR=$S/m10196-$n "$@" ORPH_SPID=$S/o10196-$n.spid && exec perl -MPOSIX -e "$pl" /bin/sh -c '[ -z "$ORPH_IGN_TERM" ] || trap "" TERM; /bin/bash "$1" "$4" sh -c "echo STARTED-$4" > "$2" 2>&1 & echo $! > "$3"; wait' x $QH $S/o10196-$n.log $S/o10196-$n.pid "o10196-$n" ) </dev/null >/dev/null 2>&1 & OS=$!; BG="$BG $OS"
  # ORPH_EARLY: the waiter may be gone before its place can be seen (the reused arm); wait for its pid only.
  if [ -n "${ORPH_EARLY:-}" ]; then until_true 30 '[ -s $S/o10196-'$n'.pid ]'; OQ=$?
  else until_true 30 '[ -s $S/o10196-'$n'.pid ] && grep -q "waiting for a turn: o10196-'$n' " $S/o10196-'$n'.log && [ -e $S/m10196-'$n'/suitewait.$(cat $S/o10196-'$n'.pid) ] && [ -e $S/m10196-'$n'/qh-label.$(cat $S/o10196-'$n'.pid) ]'; OQ=$?; fi
  OW=$(cat $S/o10196-$n.pid 2>/dev/null); BG="$BG $OW"
}
orph10196 on QUEUED_HEAVY_NEEDS_CALLER=1
kill -KILL $OS 2>/dev/null; wait $OS 2>/dev/null
until_true 30 '! kill -0 $OW 2>/dev/null'; og=$?
o="$(cat $S/o10196-on.log)"
ok "#10196: a waiter whose caller is gone leaves the queue within a poll: it ends, says so, keeps no place and no label, and its command never starts" '[ "$OQ" = 0 ] && [ "$og" = 0 ] && [[ "$o" == *"has gone while it waited; leaving the queue, nothing was run (kosmos#10196): o10196-on"* ]] && [ ! -e $S/m10196-on/suitewait.$OW ] && [ ! -e $S/m10196-on/qh-label.$OW ] && [[ "$o" != *STARTED-o10196-on* && "$o" != *"TURN: running"* ]]'
# Review 1: the dangerous case is a FREE box at the moment the caller dies (any look may be the one that stops it
# here; the take's and the last look are each shown alone below) (the cut had just ended on Mortals). The
# starter is stopped first, then the box is freed: the orphan is alive and waiting at that moment.
orph10196 free QUEUED_HEAVY_NEEDS_CALLER=1 QH_TEST_CALLER_BLIND=poll   # review 8: the poll's look is blind, so an ordinary poll cannot be what ends it
kill -KILL $OS 2>/dev/null; wait $OS 2>/dev/null; rm -f $S/m10196-free/machine-claim
until_true 30 '! kill -0 $OW 2>/dev/null'; og=$?; sleep 1
o="$(cat $S/o10196-free.log)"
ok "#10196: an orphan on a box that has just come free takes no claim and runs nothing" '[ "$OQ" = 0 ] && [ "$og" = 0 ] && [ ! -e $S/m10196-free/machine-claim ] && [[ "$o" == *"has gone while it waited"* && "$o" != *STARTED-o10196-free* && "$o" != *"TURN: running"* ]]'
# Review 1 and 2: the two later looks, each shown ALONE by blinding the other two (test seam). Poll and after blind:
# the orphan stays while the box is held, and only its TAKE can stop it when the box frees (were that look gone, it
# would run its command, and STARTED would show).
orph10196 take QUEUED_HEAVY_NEEDS_CALLER=1 QH_TEST_CALLER_BLIND=poll,after
kill -KILL $OS 2>/dev/null; wait $OS 2>/dev/null; sleep 4
ot1=1; kill -0 $OW 2>/dev/null && [[ "$(cat $S/o10196-take.log)" != *"has gone while it waited"* ]] && ot1=0
rm -f $S/m10196-take/machine-claim; until_true 30 '! kill -0 $OW 2>/dev/null'; og=$?; sleep 1
o="$(cat $S/o10196-take.log)"
ok "#10196: with the poll's look blinded, the look before the take lock stops the orphan: no claim, no lock left, nothing run" '[ "$OQ" = 0 ] && [ "$ot1" = 0 ] && [ "$og" = 0 ] && [ ! -e $S/m10196-take/machine-claim ] && [ ! -e $S/m10196-take/queued-heavy-take.lock ] && [[ "$o" == *"has gone while it waited"* && "$o" != *STARTED-o10196-take* ]]'
# Poll and take both blind: it WINS the claim, and the look after the wait loop ends it; the EXIT trap frees the claim.
orph10196 after QUEUED_HEAVY_NEEDS_CALLER=1 QH_TEST_CALLER_BLIND=poll,take
kill -KILL $OS 2>/dev/null; wait $OS 2>/dev/null; sleep 2
rm -f $S/m10196-after/machine-claim; until_true 30 '! kill -0 $OW 2>/dev/null'; og=$?; sleep 1
o="$(cat $S/o10196-after.log)"
ok "#10196: with both earlier looks blinded, the look after the wait ends an orphan that had won the claim, and the claim is released" '[ "$OQ" = 0 ] && [ "$og" = 0 ] && [ ! -e $S/m10196-after/machine-claim ] && [ ! -e $S/m10196-after/suitewait.$OW ] && [ ! -e $S/m10196-after/qh-label.$OW ] && [[ "$o" == *"has gone while it waited"* && "$o" != *STARTED-o10196-after* && "$o" != *"TURN: running"* ]]'
# Review 2: a TERM the starter had ignored stays ignored in the waiter. The orphan still leaves, by a plain exit,
# while the box is HELD (review 3: so only the poll's look can be what ended it), and a seam value that names no look
# ("polls") blinds nothing.
orph10196 ign QUEUED_HEAVY_NEEDS_CALLER=1 ORPH_IGN_TERM=1 QH_TEST_CALLER_BLIND=polls
kill -KILL $OS 2>/dev/null; wait $OS 2>/dev/null
until_true 30 '! kill -0 $OW 2>/dev/null'; og=$?
o="$(cat $S/o10196-ign.log)"
ok "#10196: an orphan whose starter had ignored TERM leaves within a poll on a held box (a plain exit, no signal), and a seam value that only contains a look's name (polls) blinds nothing" '[ "$OQ" = 0 ] && [ "$og" = 0 ] && grep -q "fake heavy" $S/m10196-ign/machine-claim && [ ! -e $S/m10196-ign/suitewait.$OW ] && [ ! -e $S/m10196-ign/qh-label.$OW ] && [[ "$o" == *"has gone while it waited"* && "$o" != *STARTED-o10196-ign* ]]'
# Review 3: the card's own run. Capped, behind a CUT: past the cap it waits in another loop (no library wait). The
# orphan must leave there too, while the cut still holds the box.
cap_hold $S/m10196-cut "release 0.9.99"
orph10196 cut QUEUED_HEAVY_NEEDS_CALLER=1 QUEUED_HEAVY_CAP_S=1 QH_TEST_CALLER_BLIND=poll,cap
until_true 40 'grep -q "waiting past the cap" $S/o10196-cut.log'; oc=$?; sleep 3
oa=1; kill -0 $OW 2>/dev/null && oa=0
kill -KILL $OS 2>/dev/null; wait $OS 2>/dev/null
until_true 30 '! kill -0 $OW 2>/dev/null'; og=$?
o="$(cat $S/o10196-cut.log)"
ok "#10196: a capped orphan waiting past its cap behind a cut leaves while the cut still holds the box" '[ "$OQ" = 0 ] && [ "$oc" = 0 ] && [ "$oa" = 0 ] && [ "$og" = 0 ] && grep -q "release 0.9.99" $S/m10196-cut/machine-claim && [ ! -e $S/m10196-cut/suitewait.$OW ] && [ ! -e $S/m10196-cut/qh-label.$OW ] && [[ "$o" == *"has gone while it waited"* && "$o" != *STARTED-o10196-cut* ]]'
# Review 4: a capped run whose library wait gives up early sleeps on its own until the cap. That sleep's look, alone
# (the wait's own is blind): the orphan leaves while the box is held and the cap has minutes left.
ORPH_EARLY=1 orph10196 cap QUEUED_HEAVY_NEEDS_CALLER=1 QUEUED_HEAVY_CAP_S=600 KOSMOS_WAIT_MAX_S=0 QH_TEST_CALLER_BLIND=poll   # its place comes and goes each cycle: wait for the pid only
sleep 3; oa=1; kill -0 $OW 2>/dev/null && oa=0
kill -KILL $OS 2>/dev/null; wait $OS 2>/dev/null
until_true 30 '! kill -0 $OW 2>/dev/null'; og=$?
o="$(cat $S/o10196-cap.log)"
ok "#10196: a capped orphan whose wait gave up early leaves from the capped wait's own sleep, the box still held" '[ "$OQ" = 0 ] && [ "$oa" = 0 ] && [ "$og" = 0 ] && grep -q "fake heavy" $S/m10196-cap/machine-claim && [[ "$o" == *"has gone while it waited"* && "$o" != *STARTED-o10196-cap* && "$o" != *"waiting past the cap"* ]]'
# A REUSED pid: the caller is alive, but its start time is not the one noted (test seam sets the noted one). The
# starter is never killed here; it waits on the waiter and ends only after it, so it was alive when the waiter left.
ORPH_EARLY=1 orph10196 reused QUEUED_HEAVY_NEEDS_CALLER=1 "QH_TEST_CALLER_START=Mon Jan 1 00:00:00 2001"
until_true 30 '! kill -0 $OW 2>/dev/null'; og=$?
o="$(cat $S/o10196-reused.log)"
ok "#10196: a caller pid that is alive under ANOTHER start time is a reused pid: the waiter leaves" '[ "$OQ" = 0 ] && [ "$og" = 0 ] && [[ "$o" == *"has gone while it waited"* && "$o" != *STARTED-o10196-reused* ]]'
wait $OS 2>/dev/null   # it ended with the waiter; nothing to signal
# Review 5: the other three proofs of "gone", each ALONE (test seam blinds the rest), on a held box.
# The starter is killed and NOT reaped (its parent never waits): a zombie, whose pid still answers. Only the zombie
# proof is left.
ORPH_NOREAP=1 orph10196 pz QUEUED_HEAVY_NEEDS_CALLER=1 QH_TEST_GONE_BLIND=nsp,start,parent
# Review 6: never a kill with an empty pid (pid 0 is this whole process group). No pid, no kill, and the arm fails.
until_true 10 '[ -s $S/o10196-pz.spid ]'; OZ="$(cat $S/o10196-pz.spid 2>/dev/null)"; OZ="${OZ//[!0-9]/}"; og=1; oz=""
if [ -n "$OZ" ] && [ "$OZ" -gt 1 ]; then
  kill -KILL "$OZ" 2>/dev/null
  until_true 30 '! kill -0 $OW 2>/dev/null'; og=$?; oz="$(ps -o stat= -p "$OZ" 2>/dev/null)"
fi
kill -KILL $OS 2>/dev/null
ok "#10196: a ZOMBIE caller alone proves gone (state ${oz:-none})" '[ "$OQ" = 0 ] && [ "$og" = 0 ] && [[ "$oz" == Z* ]] && grep -q "has gone while it waited" $S/o10196-pz.log'
wait $OS 2>/dev/null
# Killed and reaped: "No such process" alone.
orph10196 pn QUEUED_HEAVY_NEEDS_CALLER=1 QH_TEST_GONE_BLIND=zombie,start,parent
kill -KILL $OS 2>/dev/null; wait $OS 2>/dev/null
until_true 30 '! kill -0 $OW 2>/dev/null'; og=$?
ok "#10196: No such process alone proves gone" '[ "$OQ" = 0 ] && [ "$og" = 0 ] && grep -q "has gone while it waited" $S/o10196-pn.log'
# Killed and reaped: this run's NEW PARENT alone.
orph10196 pp QUEUED_HEAVY_NEEDS_CALLER=1 QH_TEST_GONE_BLIND=nsp,zombie,start
kill -KILL $OS 2>/dev/null; wait $OS 2>/dev/null
until_true 30 '! kill -0 $OW 2>/dev/null'; og=$?
ok "#10196: another parent alone proves gone" '[ "$OQ" = 0 ] && [ "$og" = 0 ] && grep -q "has gone while it waited" $S/o10196-pp.log'
# CONTROL: all four blinded, the same death: nothing proves it, and the waiter stays.
orph10196 pc QUEUED_HEAVY_NEEDS_CALLER=1 QH_TEST_GONE_BLIND=nsp,zombie,start,parent
kill -KILL $OS 2>/dev/null; wait $OS 2>/dev/null; sleep 4
ok "#10196 CONTROL: with all four proofs blinded the same death proves nothing (the seam works, and the arms above rest on one proof each)" '[ "$OQ" = 0 ] && kill -0 $OW 2>/dev/null && ! grep -q "has gone while it waited" $S/o10196-pc.log'
end10196 $OW
# CONTROL: the same death with the watch off. The waiter keeps its place (a detached run's starter is meant to go).
orph10196 off QUEUED_HEAVY_NEEDS_CALLER=0
kill -KILL $OS 2>/dev/null; wait $OS 2>/dev/null; sleep 4
o="$(cat $S/o10196-off.log)"
ok "#10196 CONTROL: with the watch off (the default outside CI) a waiter outlives its starter and keeps its place" '[ "$OQ" = 0 ] && kill -0 $OW 2>/dev/null && [ -e $S/m10196-off/suitewait.$OW ] && [[ "$o" != *"has gone while it waited"* ]]'
# The turn comes to it and it still runs: the control can tell "kept waiting" from "stuck".
rm -f $S/m10196-off/machine-claim; until_true 30 'grep -q "STARTED-o10196-off" $S/o10196-off.log'; oc=$?
ok "#10196 CONTROL: that waiter takes its turn when the holder ends and runs its command" '[ "$oc" = 0 ]'
until_true 30 '! kill -0 $OW 2>/dev/null'   # not reap: its starter was killed, so it is no longer this shell's child
# Unset means: on under GitHub Actions, off anywhere else.
orph10196 gha QUEUED_HEAVY_NEEDS_CALLER= GITHUB_ACTIONS=true
kill -KILL $OS 2>/dev/null; wait $OS 2>/dev/null
until_true 30 '! kill -0 $OW 2>/dev/null'; og=$?
o="$(cat $S/o10196-gha.log)"
ok "#10196: under GitHub Actions the watch is on with nothing set" '[ "$OQ" = 0 ] && [ "$og" = 0 ] && [[ "$o" == *"has gone while it waited"* && "$o" != *STARTED-o10196-gha* ]]'
orph10196 nogha QUEUED_HEAVY_NEEDS_CALLER= GITHUB_ACTIONS=
kill -KILL $OS 2>/dev/null; wait $OS 2>/dev/null; sleep 4
ok "#10196 CONTROL: with nothing set and no GitHub Actions the watch is off" '[ "$OQ" = 0 ] && kill -0 $OW 2>/dev/null && [ -e $S/m10196-nogha/suitewait.$OW ]'
# A caller that is ALIVE is never "gone": the waiter stays through several polls, then goes when the caller does.
orph10196 alive QUEUED_HEAVY_NEEDS_CALLER=1
sleep 4
ok "#10196 CONTROL: with the watch on and its caller alive, a waiter keeps waiting" '[ "$OQ" = 0 ] && kill -0 $OW 2>/dev/null && kill -0 $OS 2>/dev/null && [ -e $S/m10196-alive/suitewait.$OW ]'
# kosmos#10196: --withdraw with a label that misses by a word names the labels that ARE live, and signals nothing.
o=$(cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/m10196-alive /bin/bash $QH --withdraw "o10196-aliv" 2>&1); rw=$?
ok "#10196: a --withdraw that matches nothing lists the live labels (pid, state, label), exits 1 and signals nothing" '[ "$rw" = 1 ] && [[ "$o" == *"no live run labelled \"o10196-aliv\""* && "$o" == *"Live labelled runs here (the label must match exactly):"* && "$o" == *"pid $OW (waiting): \"o10196-alive\""* ]] && kill -0 $OW 2>/dev/null'
o=$(cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/m10196-alive /bin/bash $QH --withdraw "o10196-alive" 2>&1); rw=$?
ok "#10196 CONTROL: the exact label withdraws it" '[ "$rw" = 0 ] && [[ "$o" == *"withdrew 1 run"* ]] && ! kill -0 $OW 2>/dev/null'
mkdir -p $S/m10196-empty; o=$(cd /tmp && KOSMOS_RUN_MARKER_DIR=$S/m10196-empty /bin/bash $QH --withdraw "nobody" 2>&1); rw=$?
ok "#10196: with no labelled run at all it says so" '[ "$rw" = 1 ] && [[ "$o" == *"No other labelled run could be confirmed live here."* ]]'
end10196 $OS $(cat $S/o10196-nogha.pid 2>/dev/null); wait $OS 2>/dev/null

# kosmos#10906: the RUN, not only the wait. A starter (its own session) starts a main turn on a FREE box whose command
# runs on (it writes its pid, says STARTED, then sleeps); once the turn holds the claim and the command runs, the
# starter is KILLED, as a cancelled CI run's worker is. run10906 <name> <env...>: sets RS (starter) RW (the turn's
# script) RC (the command) and RQ (0 once the command runs and the claim is held).
run10906() {
  local n=$1; shift
  mkdir -p $S/m10906-$n; rm -f $S/r10906-$n.pid $S/r10906-$n.log $S/r10906-$n.cmd
  ( cd /tmp && export KOSMOS_RUN_MARKER_DIR=$S/m10906-$n "$@" && exec perl -MPOSIX -e 'POSIX::setsid(); exec @ARGV or die' /bin/sh -c '/bin/bash "$1" "$4" sh -c "echo \$\$ > $5; echo STARTED-$4; exec perl -e select\(undef,undef,undef,120\)" > "$2" 2>&1 & echo $! > "$3"; wait' x $QH $S/r10906-$n.log $S/r10906-$n.pid "r10906-$n" $S/r10906-$n.cmd ) </dev/null >/dev/null 2>&1 & RS=$!; BG="$BG $RS"
  until_true 30 '[ -s $S/r10906-'$n'.cmd ] && grep -q "STARTED-r10906-'$n'" $S/r10906-'$n'.log && [ -e $S/m10906-'$n'/machine-claim ]'; RQ=$?
  RW=$(cat $S/r10906-$n.pid 2>/dev/null); RC=$(cat $S/r10906-$n.cmd 2>/dev/null); BG="$BG $RW"
  RL=1; [ -e $S/m10906-$n/qh-label.$RW ] && RL=0   # review 1: the label was there, so its absence later means something
}
run10906 on QUEUED_HEAVY_NEEDS_CALLER=1
kill -KILL $RS 2>/dev/null; wait $RS 2>/dev/null
until_true 30 '! kill -0 $RC 2>/dev/null && ! kill -0 $RW 2>/dev/null'; rg=$?
o="$(cat $S/r10906-on.log)"
ok "#10906: a turn whose caller goes while its command runs stops the command, says so, and releases the claim and the label" '[ "$RQ" = 0 ] && [ "$RL" = 0 ] && [ "$rg" = 0 ] && [[ "$o" == *"has gone while its command ran; stopping it and releasing the turn (kosmos#10906): r10906-on"* ]] && [ ! -e $S/m10906-on/machine-claim ] && [ ! -e $S/m10906-on/qh-label.$RW ]'
# The new look ALONE is what stops it: blinded (test seam), the turn and its command live on past two watcher polls.
run10906 blind QUEUED_HEAVY_NEEDS_CALLER=1 QH_TEST_CALLER_BLIND=run
kill -KILL $RS 2>/dev/null; wait $RS 2>/dev/null; sleep 12
rb=1; [ "$RQ" = 0 ] && kill -0 $RC 2>/dev/null && kill -0 $RW 2>/dev/null && [ -e $S/m10906-blind/machine-claim ] && rb=0
end10196 $RW; until_true 30 '! kill -0 $RC 2>/dev/null'; rbe=$?
ok "#10906 CONTROL: with the run's look blinded the orphaned turn runs on (so the look is what stops it); its watcher still ends the command once the script is killed" '[ "$rb" = 0 ] && [ "$rbe" = 0 ]'
# Watch off (an agent's own run, whose starter may go on purpose): nothing changes.
run10906 off QUEUED_HEAVY_NEEDS_CALLER=0
kill -KILL $RS 2>/dev/null; wait $RS 2>/dev/null; sleep 12
ro=1; [ "$RQ" = 0 ] && kill -0 $RC 2>/dev/null && kill -0 $RW 2>/dev/null && ro=0
end10196 $RW; until_true 30 '! kill -0 $RC 2>/dev/null'; roe=$?
ok "#10906: with the watch off a turn whose starter went runs on, as before" '[ "$ro" = 0 ] && [ "$roe" = 0 ]'

EXPECTED=294   # fifteen #10865 drain arms (a TERM while draining; busy plus another reason neither drains nor lets the next join drain, two arms; a light run joins; a dead waiter's marker does not block, a half-written one does; the drift age in the line, kept across joins, restarted for another lib state; --status counts a drain waiter; a drain that waits for the old run then moves; a drain waiter and its subshell do not block, with two controls; the cap gives up and restarts the clock); three #10906 arms (a turn whose caller goes while its command runs is stopped and released; blinded, it runs on; with the watch off, as before), two #9978 arms (every renewal tells the board again, same pid, with the until; the renewer stopping says it once more with no until), twenty #10676 arms (a glob in a QH_QUEUE_FILES list refuses; an unreadable QH_QUEUE_FILES line, a copy changed mid-update and a failing chmod all refuse; a newer copy loading a lib file the lib lacks at main's version is not installed; the installed copy updates itself to origin/main's, keeps .bak and its mode, is quiet once current, updates again on a script-only merge over a read-only .bak; a repo copy, or a run with QUEUED_HEAVY_LIB set, never writes it; a .hold file keeps it (with a control); a hand-installed copy (said once per 10 min, with a control), a lib without main's queue files (updated on the next join once it has them, despite the 10-min line limit), an unparsable main copy and a link are each left alone and said); ten #10628 arms (the no-origin line said once per 10 min, a Ctrl-C during the fetch stops the run, a stale origin/main fetched and moved to, a QUEUED_HEAVY_LIB control not fetched, a failed fetch, a fetch cut off at its bound with its helpers, a recent attempt skipping the fetch and an old one not, a failed attempt not retried, no origin remote); twenty #10196 arms (each proof of a gone caller alone, with a control; a capped orphan in the capped wait's own sleep; a capped orphan past its cap behind a cut; an orphan that ignores TERM; a waiter whose caller is gone leaves; on a box just freed it takes no claim; the take's look and the look after the wait, each alone; a reused caller pid; the controls with the watch off, unset outside CI and with a live caller; --withdraw lists the live labels on a miss), seven #9246 arms (an NBSP before -x under a C locale is refused as a leading -, the real marker folder named with a trailing slash, a symlink to it, another folder under the same HOME stays quiet, control characters in a name, separators and marks under a C locale, every character the board refuses or trims); one #9217 shim control (unset markers under a HOME not this test's); fourteen #9217 announce arms (a main turn and its pid, off, unset under private markers, real markers on, real markers opted out, no agent named, a leading dash, a light run, a light suite run, a long name, a noisy failing kosmos, a slow board, a script path in the name, a beside run); three #9191 arms (kill_waiters, joiner_under, the #5923 call sites); two #9139 review-8 arms (an unrelated leaderless group, an EPERM holder); two #9139 review-7 arms (no spin at KOSMOS_WAIT_MAX_S=0, a reused slot pid); one #9139 review-6 arm (the next run waits for a SIGKILLed wrapper's command); three #9139 review-5 arms (one beside run at a time, no spin beside a cut, a dead slot), 74 arms seeded from #4911's dry harness, the shim control, the killed wrapper's temp files, three lib arms, six #5446 lib-fallback arms, three #5064 arms, three #5331 arms, two #5332 arms, twelve #5467 arms, thirty-seven #5923 lib-drift arms, twenty #9118 main-turn stop arms, thirteen #9118 withdraw arms, sixteen #9139 cap arms
echo "queued-heavy-4977: $oks OK, $bads BAD (expected $EXPECTED OK)"
[ "$bads" = 0 ] && [ "$oks" = "$EXPECTED" ] || { echo "FAIL  tools/test-queued-heavy-4977.sh"; exit 1; }
echo "PASS  tools/test-queued-heavy-4977.sh"
