#!/usr/bin/env bash
# kosmos#10839: a throwaway board (tools/lib/throwaway-board.sh) registers its agents in the account's REAL launchd
# under com.kosmos.agent.<name>+launch-<8 hex>. tb_stop must unload this run's jobs by exact label, and tb_init must
# unload the jobs a KILLED run left (no EXIT trap ran), while never touching a real board's job (a bare
# com.kosmos.agent.<name>, a named world's +<world>, com.kosmos.board) or a live run's.
#
# Every arm that calls launchctl, but the last, drives a fake one (TB_LAUNCHCTL_SEAM) whose loaded jobs are files in a folder, so the suite
# never reaches launchd. The last arm is opt-in (KOSMOS_TB_LIVE_10839=1, macOS): it loads ONE job under one exact test
# label into the real gui/<uid> domain, kills its owner, and checks the next tb_init unloads it. TB_SWEEP_MATCH keeps
# that sweep to the test's own label.
set -u
fails=0; arms=0
ok() { arms=$((arms + 1)); echo "ok - $1"; }
bad() { arms=$((arms + 1)); fails=$((fails + 1)); echo "FAIL - $1"; }
check() { if eval "$2"; then ok "$1"; else bad "$1"; fi; }

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
LIB="$ROOT/tools/lib/throwaway-board.sh"
SANDBOX="$(mktemp -d "${TMPDIR:-/tmp}/tb10839.XXXXXX")"
SANDBOX="$(cd "$SANDBOX" && pwd -P)"
BG=""
LL=""
# The live arm's real job is booted out here too, so an interrupted run never leaves the leak this card is about.
cleanup() { for p in $BG; do kill "$p" 2>/dev/null; done; [ -n "$LL" ] && /bin/launchctl bootout "gui/$(id -u)/$LL" >/dev/null 2>&1; rm -rf "${SANDBOX:?}"; }
trap cleanup EXIT

FAKE="$SANDBOX/fake"; mkdir -p "$FAKE/loaded"
cat > "$FAKE/launchctl" <<'EOF'
#!/bin/sh
# Loaded jobs are files: $FAKE_DIR/loaded/<label> holds the job file's path. Every call is logged.
echo "$*" >> "$FAKE_DIR/calls"
case "$1" in
  print)
    case "$2" in
      gui/*/*) ;;
      gui/*)   # the domain: its services block, one job per line, label after the last tab (as macOS prints it)
        [ -f "$FAKE_DIR/list-fails" ] && exit 5
        printf 'gui/501 = {\n\ttype = gui\n\tservices = {\n'
        for f in "$FAKE_DIR/loaded"/*; do [ -e "$f" ] && printf '\t\t       0      (pe) \t%s\n' "$(basename "$f")"; done
        printf '\t}\n\tendpoints = {\n\t\t0x0 M   A   com.kosmos.agent.decoy+launch-99999999\n\t}\n}\n'
        exit 0 ;;
    esac
    l="${2##*/}"; [ -f "$FAKE_DIR/loaded/$l" ] || exit 113
    # One look that fails for a reason of launchctl's own (not 113), and is no answer about the job.
    [ -f "$FAKE_DIR/glitch-$l" ] && { rm -f "$FAKE_DIR/glitch-$l"; exit 1; }
    # kosmos#11155: a booted-out job that is still finishing stays listed for this many more looks, then is gone.
    if [ -f "$FAKE_DIR/finishing-$l" ]; then
      n="$(cat "$FAKE_DIR/finishing-$l")"
      [ "$n" -gt 0 ] || { rm -f "$FAKE_DIR/finishing-$l" "$FAKE_DIR/loaded/$l"; exit 113; }
      echo $((n - 1)) > "$FAKE_DIR/finishing-$l"
    fi
    [ -f "$FAKE_DIR/nopath-$l" ] && { printf '%s = {\n\ttype = LaunchAgent\n}\n' "$2"; exit 0; }
    printf '%s = {\n\tendpoints = {\n\t\tpath = /nested/not/this\n\t}\n\tpath = %s\n\ttype = LaunchAgent\n}\n' "$2" "$(cat "$FAKE_DIR/loaded/$l")"
    exit 0 ;;
  bootout)
    l="${2##*/}"; [ -f "$FAKE_DIR/loaded/$l" ] || exit 3
    [ -f "$FAKE_DIR/stuck-$l" ] && exit 5
    [ -f "$FAKE_DIR/late-$l" ] && { mv "$FAKE_DIR/late-$l" "$FAKE_DIR/finishing-$l"; exit 0; }
    # Order probes. A label named in wait-kill-<label> is booted out only after its run's supervisor logged its death
    # (up to 3 s): with the kill sent after the bootout, that never comes, and the call says so.
    if [ -f "$FAKE_DIR/wait-kill-$l" ]; then
      i=0; until grep -q '^killed' "$FAKE_DIR/calls" || [ "$i" -ge 30 ]; do sleep 0.1; i=$((i + 1)); done
      grep -q '^killed' "$FAKE_DIR/calls" && echo "order: $l after kill" >> "$FAKE_DIR/calls" || echo "order: $l BEFORE kill" >> "$FAKE_DIR/calls"
    fi
    grep -q '^killed' "$FAKE_DIR/calls" && echo "order: $l bootout after a kill" >> "$FAKE_DIR/calls"
    rm -f "$FAKE_DIR/loaded/$l"; exit 0 ;;
esac
exit 0
EOF
chmod +x "$FAKE/launchctl"
mkdir -p "$FAKE/bin"
printf '#!/bin/sh\necho "tmux $*" >> "$FAKE_DIR/calls"\nexit 0\n' > "$FAKE/bin/tmux"; chmod +x "$FAKE/bin/tmux"
# A supervisor stand-in: dies at once on TERM (wait is interruptible, a foreground pause is not) and logs it.
# The pause is perl's select, not sleep: the #6710 guard refuses a backgrounded sleep in a test.
sup() { printf 'trap "echo killed %s >> \\"\\$FAKE_DIR/calls\\"; exit 0" TERM\nwhile :; do perl -e "select(undef, undef, undef, 1)" & wait $!; done\n' "$2" > "$1"; }
export -f sup
export FAKE_DIR="$FAKE"

load() { printf '%s' "$2" > "$FAKE/loaded/$1"; }          # load <label> <job file path>
loaded() { [ -f "$FAKE/loaded/$1" ]; }
booted() { grep -Fqx "bootout gui/$(id -u)/$1" "$FAKE/calls" 2>/dev/null; }
reset_fake() { rm -rf "${FAKE:?}/loaded" "$FAKE/calls" "$FAKE"/stuck-* "$FAKE"/wait-kill-* "$FAKE"/nopath-* "$FAKE"/late-* "$FAKE"/finishing-* "$FAKE"/glitch-* "$FAKE/list-fails"; mkdir -p "$FAKE/loaded"; }

# The lib, sourced in a subshell per arm so each starts clean. say() goes to a log the arms read.
run_lib() {  # run_lib <log> <commands...>
  local log="$1"; shift
  ( PATH="$FAKE/bin:$PATH" TMPDIR="$SANDBOX/tmp/" TB_LABEL=tbtest TB_LAUNCHCTL_SEAM="$FAKE/launchctl" TB_TEST_UNAME="${UNAME_AS:-Darwin}" \
      TB_UNLOAD_S="${UNLOAD_S-3}" \
      KEEP=0 bash -c '
    say() { echo "$*"; }; die() { echo "DIE: $*"; exit 2; }
    . "$1"; shift; eval "$*"' _ "$LIB" "$@" ) > "$log" 2>&1
}
mkdir -p "$SANDBOX/tmp"

# --- 1. tb_stop unloads this run's own jobs by exact label, and only those ------------------------------------------
reset_fake
# The label hash is the engine's for this folder: sha256 of the canonical job folder, 8 hex (create.js launchScopeFor).
run_lib "$SANDBOX/a1.log" '
  tb_init
  mkdir -p "$WORK/launch"
  H=$(printf %s "$(cd "$WORK/launch" && pwd -P)" | shasum -a 256 | cut -c1-8); echo "H=$H"
  for l in com.kosmos.agent.alpha+launch-$H com.kosmos.agent.beta+launch-$H; do
    : > "$WORK/launch/$l.plist"; printf %s "$WORK/launch/$l.plist" > "$FAKE_DIR/loaded/$l"; done
  : > "$WORK/launch/com.kosmos.agent.gamma.plist"; printf x > "$FAKE_DIR/loaded/com.kosmos.agent.gamma"
  : > "$WORK/launch/com.kosmos.agent.other+launch-0123abcd.plist"; printf x > "$FAKE_DIR/loaded/com.kosmos.agent.other+launch-0123abcd"
  : > "$WORK/launch/notes.txt"
  printf %s "$WORK/launch/gone" > "$FAKE_DIR/loaded/com.kosmos.agent.fileless+launch-$H"   # loaded, its file gone
  mkdir -p "$WORK/bin"; sup "$WORK/bin/sup.sh" own; sh "$WORK/bin/sup.sh" & echo "SUP=$!"
  tb_stop; echo "WORK=$WORK"'
BG="$BG $(sed -n 's/^SUP=//p' "$SANDBOX/a1.log")"
H1="$(sed -n 's/^H=//p' "$SANDBOX/a1.log")"
check "tb_stop unloads its scoped job alpha" '[ -n "$H1" ] && ! loaded com.kosmos.agent.alpha+launch-$H1 && booted com.kosmos.agent.alpha+launch-$H1'
check "tb_stop unloads its scoped job beta" '! loaded com.kosmos.agent.beta+launch-$H1'
check "tb_stop leaves a bare-labelled job file alone (could be a real agent), and says so" 'loaded com.kosmos.agent.gamma && ! booted com.kosmos.agent.gamma && grep -q "left .*com.kosmos.agent.gamma.plist alone" "$SANDBOX/a1.log"'
check "tb_stop leaves a job file whose hash is another folder's, and says so" 'loaded com.kosmos.agent.other+launch-0123abcd && ! booted com.kosmos.agent.other+launch-0123abcd && grep -q "its label is not this folder.s" "$SANDBOX/a1.log"'
check "tb_stop unloads a job of its own hash still loaded whose file is gone" '! loaded com.kosmos.agent.fileless+launch-$H1'
check "tb_stop boots out nothing but its three labels" '[ "$(grep -c "^bootout " "$FAKE/calls")" = 3 ]'
check "tb_stop boots out before its process sweep (launchd cannot restart what the sweep stops)" 'grep -q "^killed own" "$FAKE/calls" && ! grep -q "bootout after a kill" "$FAKE/calls"'
check "tb_stop marks its folder swept, so a kept folder is never taken for a killed run's" 'W=$(sed -n "s/^WORK=//p" "$SANDBOX/a1.log"); [ -e "$W/tb.swept" ]'
check "tb_init wrote the owner record (pid, start, sock)" 'W=$(sed -n "s/^WORK=//p" "$SANDBOX/a1.log"); grep -q "^pid=[0-9]" "$W/tb.owner" && grep -q "^start=." "$W/tb.owner" && grep -q "^sock=tbtest-" "$W/tb.owner"'

# --- 1b. a stop that cannot read the job list does not mark its folder swept, so the next sweep looks again ---------
reset_fake
run_lib "$SANDBOX/a1b.log" '
  tb_init
  mkdir -p "$WORK/launch"
  : > "$FAKE_DIR/list-fails"
  tb_stop; echo "WORK=$WORK"'
check "a stop whose job list cannot be read leaves its folder unmarked, and says so" 'W=$(sed -n "s/^WORK=//p" "$SANDBOX/a1b.log"); [ -n "$W" ] && [ ! -e "$W/tb.swept" ] && grep -q "could not list this account.s launchd jobs" "$SANDBOX/a1b.log"'

# --- 2. a job that will not unload is reported, not hidden ---------------------------------------------------------
reset_fake
run_lib "$SANDBOX/a2.log" '
  tb_init; mkdir -p "$WORK/launch"
  l=com.kosmos.agent.stuck+launch-$(printf %s "$(cd "$WORK/launch" && pwd -P)" | shasum -a 256 | cut -c1-8)
  : > "$WORK/launch/$l.plist"; printf %s "$WORK/launch/$l.plist" > "$FAKE_DIR/loaded/$l"; : > "$FAKE_DIR/stuck-$l"; : > "$FAKE_DIR/glitch-$l"
  tb_stop; echo "WORK=$WORK"'
# Its first look fails without saying the job is gone: one failed look must not read as unloaded.
check "a job still loaded after bootout is named in a WARNING, though one look at it failed" 'grep -q "WARNING: launchd job com.kosmos.agent.stuck+launch-[0-9a-f]* is still loaded" "$SANDBOX/a2.log"'
check "with a job still loaded, tb_stop does not mark its folder swept (the next sweep retries it)" 'W=$(sed -n "s/^WORK=//p" "$SANDBOX/a2.log"); [ -n "$W" ] && [ ! -e "$W/tb.swept" ]'

check "the job was looked at for the whole wait before it was called stuck (7 looks in 3 s)" '[ "$(grep -c "^print gui/[0-9]*/com.kosmos.agent.stuck+launch-" "$FAKE/calls")" = 7 ]'

# --- 2b. kosmos#11155: a job that is only slow to finish is not called stuck ----------------------------------------
# Counted in looks, not seconds, so a busy machine cannot change the answer: each job stays listed for three looks
# after its bootout. A lib that looks once fails every late-job check of this part.
reset_fake
run_lib "$SANDBOX/a2b.log" '
  tb_init; mkdir -p "$WORK/launch"
  H=$(printf %s "$(cd "$WORK/launch" && pwd -P)" | shasum -a 256 | cut -c1-8); echo "H=$H"
  for n in slow slowfileless; do l=com.kosmos.agent.$n+launch-$H
    printf %s "$WORK/launch/$l.plist" > "$FAKE_DIR/loaded/$l"; echo 3 > "$FAKE_DIR/late-$l"; done
  : > "$WORK/launch/com.kosmos.agent.slow+launch-$H.plist"
  tb_stop; echo "WORK=$WORK"'
H2B="$(sed -n 's/^H=//p' "$SANDBOX/a2b.log")"
check "tb_stop waits for its own job that unloads late, and does not warn" '[ -n "$H2B" ] && booted com.kosmos.agent.slow+launch-$H2B && ! loaded com.kosmos.agent.slow+launch-$H2B && ! grep -q "WARNING.*agent.slow+" "$SANDBOX/a2b.log"'
check "tb_stop waits for a late job whose file is gone too" 'booted com.kosmos.agent.slowfileless+launch-$H2B && ! loaded com.kosmos.agent.slowfileless+launch-$H2B && ! grep -q "WARNING.*slowfileless" "$SANDBOX/a2b.log"'
check "with only late jobs, tb_stop marks its folder swept (a kept board is not stopped by the next run)" 'W=$(sed -n "s/^WORK=//p" "$SANDBOX/a2b.log"); [ -n "$W" ] && [ -e "$W/tb.swept" ]'

reset_fake
sh -c 'exit 0' & LATEPID=$!; wait "$LATEPID"
LATEROOT="$SANDBOX/tmp/tblate.Ab12Cn"; mkdir -p "$LATEROOT/launch"
printf 'pid=%s\nstart=x\nsock=tblate-%s\n' "$LATEPID" "$LATEPID" > "$LATEROOT/tb.owner"
LATEH="$(printf %s "$(cd "$LATEROOT/launch" && pwd -P)" | shasum -a 256 | cut -c1-8)"
# One the sweep reads the job file of, and one it can only reach through the folder's own hash.
for n in lateswept latehash; do l="com.kosmos.agent.$n+launch-$LATEH"; load "$l" "$LATEROOT/launch/$l.plist"; : > "$LATEROOT/launch/$l.plist"; echo 3 > "$FAKE/late-$l"; done
: > "$FAKE/nopath-com.kosmos.agent.latehash+launch-$LATEH"
run_lib "$SANDBOX/a2c.log" 'tb_init'
check "the sweep waits for a dead run's late job, and says it unloaded it" 'grep -q "^unloaded leftover launchd job com.kosmos.agent.lateswept+launch-$LATEH" "$SANDBOX/a2c.log" && ! grep -q "could not unload" "$SANDBOX/a2c.log"'
check "the sweep waits for a late job it reaches through the folder's hash" 'grep -q "^unloaded leftover launchd job com.kosmos.agent.latehash+launch-$LATEH (its run folder.s own hash)" "$SANDBOX/a2c.log" && ! grep -q "still loaded" "$SANDBOX/a2c.log"'
check "a dead run with only late jobs is marked swept, so it is visited once" '[ -e "$LATEROOT/tb.swept" ]'
# Two jobs that never unload, in one dead run's folder: both bootouts go out before either is looked at again, they share
# one wait, and the folder's own-hash pass does not boot them out or wait for them a second time.
reset_fake
NEVERROOT="$SANDBOX/tmp/tbnever.Ab12Cp"; mkdir -p "$NEVERROOT/launch"
printf 'pid=%s\nstart=x\nsock=tbnever-%s\n' "$LATEPID" "$LATEPID" > "$NEVERROOT/tb.owner"
NEVERH="$(printf %s "$(cd "$NEVERROOT/launch" && pwd -P)" | shasum -a 256 | cut -c1-8)"
for n in never1 never2; do l="com.kosmos.agent.$n+launch-$NEVERH"; load "$l" "$NEVERROOT/launch/$l.plist"; : > "$NEVERROOT/launch/$l.plist"; : > "$FAKE/stuck-$l"; done
run_lib "$SANDBOX/a2e.log" 'tb_init'
check "jobs that never unload share one wait, each booted out and waited for once in a sweep" '[ "$(grep -c "^bootout " "$FAKE/calls")" = 2 ] && [ "$(grep -A1 "^bootout .*never1" "$FAKE/calls" | grep -c "^bootout ")" = 2 ] && [ "$(sed -n "/^bootout/,\$p" "$FAKE/calls" | grep -c "^print gui/[0-9]*/com.kosmos.agent.never1+")" = 7 ]'
check "both are named, and their folder is left unmarked for the next sweep" '[ "$(grep -c "could not unload leftover launchd job com.kosmos.agent.never[12]+launch-$NEVERH" "$SANDBOX/a2e.log")" = 2 ] && [ ! -e "$NEVERROOT/tb.swept" ]'
check "a wait of more than a moment is said while it runs" 'grep -q "^waiting up to 3s for launchd to let go of: com.kosmos.agent.never1" "$SANDBOX/a2e.log"'
rm -rf "${NEVERROOT:?}"
UNLOAD_S="1.5x" run_lib "$SANDBOX/a2f.log" 'echo "S=$TB_UNLOAD_S"'
check "a wait that is not a whole number falls back to the default" 'grep -qx "S=25" "$SANDBOX/a2f.log"'
UNLOAD_S="" run_lib "$SANDBOX/a2d.log" 'echo "S=$TB_UNLOAD_S"'
check "the wait a gate gets by default is longer than the 4.5 s the engine measured" '[ "$(sed -n "s/^S=//p" "$SANDBOX/a2d.log")" -ge 10 ]'

# --- 3. the sweep a new run makes: orphans out, everything else stays -----------------------------------------------
reset_fake
mk_w() { mkdir -p "$SANDBOX/$1/launch"; : > "$SANDBOX/$1/launch/$2.plist"; load "$2" "$SANDBOX/$1/launch/$2.plist"; }
# The socket name ends in the owner's pid, as tb_init writes it (<label>-$$ of the run).
owner() { printf 'pid=%s\nstart=%s\nsock=%s\n' "$2" "$3" "tbsweep_${1//\//_}-$2" > "$SANDBOX/$1/tb.owner"; }
# A pid that is certainly dead: a finished child's.
sh -c 'exit 0' & DEADPID=$!; wait "$DEADPID"
MYSTART="$(TZ=UTC0 LC_ALL=C ps -o lstart= -p $$)"
load com.kosmos.agent.real "$SANDBOX/home/Library/LaunchAgents/com.kosmos.agent.real.plist"
load com.kosmos.board "$SANDBOX/home/Library/LaunchAgents/com.kosmos.board.plist"
load com.kosmos.agent.ann+myworld "$SANDBOX/worlds/launch/com.kosmos.agent.ann+myworld.plist"
load com.kosmos.agent.gone+launch-aaaaaaaa "$SANDBOX/tmp/tbold.Ab12Cd/launch/com.kosmos.agent.gone+launch-aaaaaaaa.plist"
mkdir -p "$SANDBOX/tmp/tblive.Ab12Ce/launch"; owner tmp/tblive.Ab12Ce $$ "$MYSTART"
mkdir -p "$SANDBOX/tmp/tbkept.Ab12Ch/bin"; owner tmp/tbkept.Ab12Ch "$DEADPID" "$MYSTART"; : > "$SANDBOX/tmp/tbkept.Ab12Ch/tb.swept"
sup "$SANDBOX/tmp/tbkept.Ab12Ch/bin/loop.sh" kept; sh "$SANDBOX/tmp/tbkept.Ab12Ch/bin/loop.sh" & SUP5=$!; BG="$BG $SUP5"
mk_w tmp/tbnostart.Ab12Ci com.kosmos.agent.nostart+launch-afafafaf; owner tmp/tbnostart.Ab12Ci $$ ""
mk_w tmp/tbkeptjob.Ab12Cj com.kosmos.agent.keptjob+launch-a0a0a0a0; owner tmp/tbkeptjob.Ab12Cj "$DEADPID" "$MYSTART"; : > "$SANDBOX/tmp/tbkeptjob.Ab12Cj/tb.swept"
mkdir -p "$SANDBOX/tmp/tbkeptjob.Ab12Cj/bin"; sup "$SANDBOX/tmp/tbkeptjob.Ab12Cj/bin/loop.sh" keptjob; sh "$SANDBOX/tmp/tbkeptjob.Ab12Cj/bin/loop.sh" & SUP6=$!; BG="$BG $SUP6"
mk_w tmp/tbstuck.Ab12Ck com.kosmos.agent.stuckdead+launch-a1a1a1a1; owner tmp/tbstuck.Ab12Ck "$DEADPID" "$MYSTART"; : > "$FAKE/stuck-com.kosmos.agent.stuckdead+launch-a1a1a1a1"
# A dead run whose socket's pid is in use again (here, this shell's): its tmux server name may now be a live run's.
mkdir -p "$SANDBOX/tmp/tbreuse.Ab12Cm/launch"; printf 'pid=%s\nstart=%s\nsock=%s\n' "$DEADPID" "$MYSTART" "tbsweep_reuse-$$" > "$SANDBOX/tmp/tbreuse.Ab12Cm/tb.owner"
mkdir -p "$SANDBOX/tmp/tbmiss.Ab12Cl/launch"; owner tmp/tbmiss.Ab12Cl "$DEADPID" "$MYSTART"
MISS="com.kosmos.agent.miss+launch-$(printf %s "$(cd "$SANDBOX/tmp/tbmiss.Ab12Cl/launch" && pwd -P)" | shasum -a 256 | cut -c1-8)"
load "$MISS" "$SANDBOX/tmp/tbmiss.Ab12Cl/launch/$MISS.plist"; : > "$FAKE/nopath-$MISS"
mkdir -p "$SANDBOX/tmp/tbnojob.Ab12Cg/bin"; owner tmp/tbnojob.Ab12Cg "$DEADPID" "$MYSTART"
sup "$SANDBOX/tmp/tbnojob.Ab12Cg/bin/loop.sh" nojob; sh "$SANDBOX/tmp/tbnojob.Ab12Cg/bin/loop.sh" & SUP4=$!; BG="$BG $SUP4"
mkdir -p "$SANDBOX/tmp/tbdead.Ab12Cf/launch" "$SANDBOX/tmp/tbdead.Ab12Cf/bin"; owner tmp/tbdead.Ab12Cf "$DEADPID" "$MYSTART"
load com.kosmos.agent.deadgone+launch-aeaeaeae "$SANDBOX/tmp/tbdead.Ab12Cf/launch/com.kosmos.agent.deadgone+launch-aeaeaeae.plist"
sup "$SANDBOX/tmp/tbdead.Ab12Cf/bin/loop.sh" deadgone; sh "$SANDBOX/tmp/tbdead.Ab12Cf/bin/loop.sh" & SUP3=$!; BG="$BG $SUP3"
load com.kosmos.agent.livegone+launch-adadadad "$SANDBOX/tmp/tblive.Ab12Ce/launch/com.kosmos.agent.livegone+launch-adadadad.plist"
load com.kosmos.agent.away+launch-abababab "$SANDBOX/elsewhere-gone.Ab12Cd/launch/com.kosmos.agent.away+launch-abababab.plist"
load com.kosmos.agent.deep+launch-acacacac "$SANDBOX/tmp/x/tbold.Ab12Cd/launch/com.kosmos.agent.deep+launch-acacacac.plist"
mk_w w1 com.kosmos.agent.dead+launch-bbbbbbbb; owner w1 "$DEADPID" "$MYSTART"
mk_w w2 com.kosmos.agent.alive+launch-cccccccc; owner w2 $$ "$MYSTART"
mk_w w3 com.kosmos.agent.noowner+launch-dddddddd
mk_w w4 com.kosmos.agent.reused+launch-eeeeeeee; owner w4 $$ "Thu Jan  1 00:00:00 1970"
printf 'pid=%s\nstart=%s\nsock=default\n' $$ "Thu Jan  1 00:00:00 1970" > "$SANDBOX/w4/tb.owner"   # a damaged socket name
mkdir -p "$SANDBOX/elsewhere"; : > "$SANDBOX/elsewhere/odd.plist"; load com.kosmos.agent.odd+launch-ffffffff "$SANDBOX/elsewhere/odd.plist"
mkdir -p "$SANDBOX/w1/bin" "$SANDBOX/w2/bin"; sup "$SANDBOX/w1/bin/loop.sh" w1; sup "$SANDBOX/w2/bin/loop.sh" w2
sh "$SANDBOX/w1/bin/loop.sh" & SUP1=$!; BG="$BG $SUP1"
sh "$SANDBOX/w2/bin/loop.sh" & SUP2=$!; BG="$BG $SUP2"
: > "$FAKE/wait-kill-com.kosmos.agent.dead+launch-bbbbbbbb"
# The sweeping run has another TZ than the one that wrote the live owner's start time: it must still read as alive.
TZ=Asia/Tokyo run_lib "$SANDBOX/a3.log" 'tb_init'
check "a scoped job whose job file is gone is unloaded" '! loaded com.kosmos.agent.gone+launch-aaaaaaaa && grep -q "unloaded leftover launchd job com.kosmos.agent.gone+launch-aaaaaaaa (its job file" "$SANDBOX/a3.log"'
check "a gone job file outside TMPDIR (another harness's folder) is left, and named" 'loaded com.kosmos.agent.away+launch-abababab && grep -q "left launchd job com.kosmos.agent.away+launch-abababab: its job file" "$SANDBOX/a3.log"'
check "a job file gone from a LIVE run's folder: the job stays (it is that run's)" 'loaded com.kosmos.agent.livegone+launch-adadadad'
check "a job file gone from a DEAD run's folder: unloaded, and that run's supervisor and tmux server are stopped" '! loaded com.kosmos.agent.deadgone+launch-aeaeaeae && ! kill -0 $SUP3 2>/dev/null && grep -qx "tmux -L tbsweep_tmp_tbdead.Ab12Cf-$DEADPID kill-server" "$FAKE/calls"'
check "a killed run with no job loaded still has its processes stopped and is marked swept" 'for _ in 1 2 3 4 5; do kill -0 $SUP4 2>/dev/null || break; sleep 1; done; ! kill -0 $SUP4 2>/dev/null && [ -e "$SANDBOX/tmp/tbnojob.Ab12Cg/tb.swept" ]'
check "a run stopped cleanly and kept (tb.swept) is not taken for a killed one: what runs on its folder stays" 'kill -0 $SUP5 2>/dev/null && ! grep -q "tbkept.Ab12Ch" "$SANDBOX/a3.log"'
check "a job launchctl names no file for is named, and still unloaded through its dead run folder's own hash" '! loaded "$MISS" && grep -q "left launchd job $MISS: launchctl print named no job file" "$SANDBOX/a3.log" && grep -q "unloaded leftover launchd job $MISS (its run folder.s own hash)" "$SANDBOX/a3.log"'
check "a kept (swept) folder with a loaded job, owner dead: job and processes are left, and it is named" 'loaded com.kosmos.agent.keptjob+launch-a0a0a0a0 && kill -0 $SUP6 2>/dev/null && grep -q "left launchd job com.kosmos.agent.keptjob+launch-a0a0a0a0: .* was stopped cleanly" "$SANDBOX/a3.log"'
check "an owner record with no start time and a live pid reads as alive: its job stays" 'loaded com.kosmos.agent.nostart+launch-afafafaf'
check "a gone job file not directly in a TMPDIR run folder is left" 'loaded com.kosmos.agent.deep+launch-acacacac'
check "the decoy in the domain's endpoints block is never read as a job" '! booted com.kosmos.agent.decoy+launch-99999999'
check "the killed run's work folder is named as left on disk" 'grep -q "left the killed run.s work folder $SANDBOX/w1 on disk" "$SANDBOX/a3.log"'
check "a scoped job whose owner run is dead is unloaded" '! loaded com.kosmos.agent.dead+launch-bbbbbbbb'
check "the dead run's supervisor (named by its work folder) is stopped" 'for _ in 1 2 3 4 5; do kill -0 $SUP1 2>/dev/null || break; sleep 1; done; ! kill -0 $SUP1 2>/dev/null'
check "a dead run's processes are stopped BEFORE its jobs are booted out (its board could load them again)" 'grep -q "order: com.kosmos.agent.dead+launch-bbbbbbbb after kill" "$FAKE/calls"'
check "the dead run's tmux server is stopped through its recorded socket" 'grep -qx "tmux -L tbsweep_w1-$DEADPID kill-server" "$FAKE/calls"'
check "a dead run's socket whose pid is in use again is left (it may be a newer run's), and said" '! grep -q "tmux -L tbsweep_reuse-" "$FAKE/calls" && grep -q "left tmux server tbsweep_reuse-$$: its pid is in use again" "$SANDBOX/a3.log"'
check "a live run's tmux server is left" '! grep -q "tmux -L tbsweep_w2-" "$FAKE/calls"'
check "a damaged socket name in a dead run's record is never handed to tmux" '! grep -q "tmux -L default" "$FAKE/calls"'
check "a pid reused by a live process (start time differs) counts as dead" '! loaded com.kosmos.agent.reused+launch-eeeeeeee'
check "a live run's job stays loaded" 'loaded com.kosmos.agent.alive+launch-cccccccc && ! booted com.kosmos.agent.alive+launch-cccccccc'
check "a live run's supervisor is left running" 'kill -0 $SUP2 2>/dev/null'
check "a scoped job with no owner record stays, and is named" 'loaded com.kosmos.agent.noowner+launch-dddddddd && grep -q "left launchd job com.kosmos.agent.noowner+launch-dddddddd" "$SANDBOX/a3.log"'
check "a scoped job whose existing file is not <folder>/launch/<label>.plist stays" 'loaded com.kosmos.agent.odd+launch-ffffffff'
check "the real board's bare agent job is never booted out" 'loaded com.kosmos.agent.real && ! booted com.kosmos.agent.real'
check "com.kosmos.board is never booted out" 'loaded com.kosmos.board && ! booted com.kosmos.board'
check "a named world's job is never booted out" 'loaded com.kosmos.agent.ann+myworld && ! booted com.kosmos.agent.ann+myworld'
check "the sweep reads the job's own path line, not a nested one" '! grep -q "/nested/not/this" "$SANDBOX/a3.log"'
check "exactly six bootouts in the sweep" '[ "$(grep -c "^bootout " "$FAKE/calls")" = 6 ]'

run_lib "$SANDBOX/a3b.log" 'tb_init'
check "a second sweep does not name an already swept folder again" '! grep -q "tbnojob.Ab12Cg" "$SANDBOX/a3b.log"'
check "a dead run's job that would not unload: its folder is not marked swept, and the next sweep tries again" '[ ! -e "$SANDBOX/tmp/tbstuck.Ab12Ck/tb.swept" ] && [ "$(grep -c "^bootout gui/[0-9]*/com.kosmos.agent.stuckdead+launch-a1a1a1a1$" "$FAKE/calls")" = 2 ]'

# --- 4. TB_SWEEP_MATCH keeps the sweep to one exact label ----------------------------------------------------------
reset_fake
load com.kosmos.agent.one+launch-11111111 "$SANDBOX/tmp/tbg.Ab12C1/launch/com.kosmos.agent.one+launch-11111111.plist"
load com.kosmos.agent.two+launch-22222222 "$SANDBOX/tmp/tbg.Ab12C2/launch/com.kosmos.agent.two+launch-22222222.plist"
TB_SWEEP_MATCH=com.kosmos.agent.two+launch-22222222 run_lib "$SANDBOX/a4.log" 'TB_SWEEP_MATCH=com.kosmos.agent.two+launch-22222222; tb_init'
check "with TB_SWEEP_MATCH only that label is unloaded" '! loaded com.kosmos.agent.two+launch-22222222 && loaded com.kosmos.agent.one+launch-11111111'

# --- 5. no answer from launchctl list: nothing is booted out, and it is said -------------------------------------
reset_fake; : > "$FAKE/list-fails"
load com.kosmos.agent.gone+launch-aaaaaaaa "$SANDBOX/tmp/tbg.Ab12C3/launch/com.kosmos.agent.gone+launch-aaaaaaaa.plist"
run_lib "$SANDBOX/a5.log" 'tb_init'
check "no answer for the gui domain: nothing is booted out, and it is said" '! grep -q "^bootout" "$FAKE/calls" && grep -q "launchctl print gui/[0-9]* gave no answer" "$SANDBOX/a5.log"'

reset_fake
run_lib "$SANDBOX/a5b.log" 'tb_init'
check "a domain that lists no jobs at all is said, not read as a clean sweep" 'grep -q "read no jobs at all from launchctl print gui/" "$SANDBOX/a5b.log"'

# --- 6. not a Mac: launchctl is never called ----------------------------------------------------------------------
reset_fake
load com.kosmos.agent.gone+launch-aaaaaaaa "$SANDBOX/tmp/tbg.Ab12C4/launch/com.kosmos.agent.gone+launch-aaaaaaaa.plist"
UNAME_AS=Linux run_lib "$SANDBOX/a6.log" 'tb_init; mkdir -p "$WORK/launch"; : > "$WORK/launch/com.kosmos.agent.z+launch-0123abcd.plist"; tb_stop'
# The fake tmux logs to the same file (tb_stop stops the tmux server on every platform), so look for launchctl calls.
check "off a Mac neither the sweep nor tb_stop calls launchctl" '[ -z "$(grep -v "^tmux " "$FAKE/calls" 2>/dev/null)" ] && loaded com.kosmos.agent.gone+launch-aaaaaaaa'
check "the seam note is said when a test seam is set" 'grep -q "note: throwaway board test seams are set" "$SANDBOX/a6.log"'

# --- 7. the label shape: only +launch-<8 hex> --------------------------------------------------------------------
run_lib "$SANDBOX/a7.log" 'for l in com.kosmos.agent.a+launch-0123abcd com.kosmos.agent.a com.kosmos.board com.kosmos.agent.a+world com.kosmos.agent.a+launch-0123abc com.kosmos.agent.a+launch-0123ABCD com.kosmos.agent.a+launch-0123abcd0 com.kosmos.agent.+launch-0123abcd "com.kosmos.agent.a b+launch-0123abcd" com.kosmos.agent.a+b+launch-0123abcd; do tb_is_scoped_label "$l" && echo "YES $l" || echo "NO $l"; done'
check "only com.kosmos.agent.<name>+launch-<8 lower hex> is a throwaway label" '[ "$(grep -c "^YES" "$SANDBOX/a7.log")" = 1 ] && grep -qx "YES com.kosmos.agent.a+launch-0123abcd" "$SANDBOX/a7.log"'

# --- 8. the header no longer promises the board cannot arm launchd ------------------------------------------------
# Every file under tools/ (this test excluded, since it names the phrase), not a list, so a copy elsewhere is caught.
check "control: the same search finds a phrase known to be under tools/ (so the absence below is a real search)" '[ -n "$(grep -rl --include=*.sh --include=*.js "launch-<8 hex>" "$ROOT/tools" | grep -v "test-throwaway-board-launchd-10839.sh")" ]'
check "nothing under tools/ still says the board cannot arm launchd" '[ -z "$(grep -rl --include=*.sh --include=*.js "arm launchd" "$ROOT/tools" | grep -v "test-throwaway-board-launchd-10839.sh")" ]'

# --- 9. opt-in: the real launchd, one exact test label, owner killed -----------------------------------------------
if [ "${KOSMOS_TB_LIVE_10839:-}" = 1 ] && [ "$(uname -s)" = Darwin ]; then
  LW="$SANDBOX/live"; mkdir -p "$LW/launch"
  LL="com.kosmos.agent.tbtest10839+launch-$(printf %s "$(cd "$LW/launch" && pwd -P)" | shasum -a 256 | cut -c1-8)"
  cat > "$LW/launch/$LL.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>Label</key><string>$LL</string>
<key>ProgramArguments</key><array><string>/bin/sleep</string><string>600</string></array>
<key>KeepAlive</key><true/></dict></plist>
EOF
  sh -c 'sleep 600' & OWNER=$!; BG="$BG $OWNER"
  printf 'pid=%s\nstart=%s\nsock=tblive-10839\n' "$OWNER" "$(TZ=UTC0 LC_ALL=C ps -o lstart= -p "$OWNER")" > "$LW/tb.owner"
  /bin/launchctl bootstrap "gui/$(id -u)" "$LW/launch/$LL.plist"
  check "live: the test job loaded into the real gui domain" '/bin/launchctl print "gui/$(id -u)/$LL" >/dev/null 2>&1'
  ( TMPDIR="$SANDBOX/tmp/" TB_LABEL=tblive KEEP=0 TB_SWEEP_MATCH="$LL" bash -c 'say() { echo "$*"; }; die() { exit 2; }; . "$1"; tb_init' _ "$LIB" ) > "$SANDBOX/a9a.log" 2>&1
  check "live: while its owner runs, the job stays" '/bin/launchctl print "gui/$(id -u)/$LL" >/dev/null 2>&1'
  kill -9 "$OWNER"; wait "$OWNER" 2>/dev/null
  ( TMPDIR="$SANDBOX/tmp/" TB_LABEL=tblive KEEP=0 TB_SWEEP_MATCH="$LL" bash -c 'say() { echo "$*"; }; die() { exit 2; }; . "$1"; tb_init' _ "$LIB" ) > "$SANDBOX/a9b.log" 2>&1
  check "live: after the owner is killed, the next tb_init unloads it" '! /bin/launchctl print "gui/$(id -u)/$LL" >/dev/null 2>&1 && grep -q "unloaded leftover launchd job $LL" "$SANDBOX/a9b.log"'
  /bin/launchctl bootout "gui/$(id -u)/$LL" >/dev/null 2>&1
else
  echo "skip - live launchd arm (set KOSMOS_TB_LIVE_10839=1 on a Mac)"
fi

# Every arm must have run: an arm skipped by a refactor or an early exit would otherwise read green.
EXPECTED=63; [ "${KOSMOS_TB_LIVE_10839:-}" = 1 ] && [ "$(uname -s)" = Darwin ] && EXPECTED=66
echo "arms=$arms fails=$fails expected=$EXPECTED"
[ "$fails" = 0 ] && [ "$arms" = "$EXPECTED" ]
