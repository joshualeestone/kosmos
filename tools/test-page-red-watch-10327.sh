#!/usr/bin/env bash
# kosmos#10327: the page runner writes one machine line per final failure while it is still running, and
# kosmos_page_red_watch (tools/lib/page-failed-list.sh) says each one once. The 0.8.51 cut's page layer was red in its
# first minutes and the cut said so 2 h 19 min later; this is the pair that says it at once.
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="$(cd "$HERE/.." && pwd)"
LIB="$REPO_ROOT/tools/lib/page-failed-list.sh"
RUNNER="$REPO_ROOT/tools/browser-checks.sh"

fails=0
ok()  { echo "  PASS  $1"; }
bad() { echo "  FAIL  $1"; fails=$((fails + 1)); }

WORK="$(mktemp -d "${TMPDIR:-/tmp}/test-page-red-watch.XXXXXXXXXX")"
trap 'rm -rf "$WORK"' EXIT

echo "--- the runner's side: bc_say_new_failures, lifted from browser-checks.sh as it is ---"
FN="$WORK/fn.sh"
sed -n '/^SAID_FAILED=0$/,/^}$/p' "$RUNNER" > "$FN"
_fl="$(wc -l < "$FN" | tr -d ' ')"
if [ "${_fl:-0}" -lt 5 ] || [ "$_fl" -gt 12 ] || ! grep -q '^bc_say_new_failures() {$' "$FN"; then
  bad "could not lift bc_say_new_failures from browser-checks.sh (${_fl:-0} lines)"; echo "FAILS: $fails"; exit 1
fi
ok "lifted bc_say_new_failures ($_fl lines)"
got="$(bash -c '
  log() { printf "%s\n" "$*"; }
  FAILED=()
  . "$1"
  bc_say_new_failures; echo "--1"
  FAILED+=("chk-a"); FAILED+=("render-b (server did not boot)")
  bc_say_new_failures; echo "--2"
  bc_say_new_failures; echo "--3"
  FAILED+=("chk-c (QUARANTINED: exited 0 without running its assertions)")
  bc_say_new_failures; echo "--4"
' _ "$FN" 2>&1)"
want='--1
FAILED-NOW:  chk-a
FAILED-NOW:  render-b (server did not boot)
--2
--3
FAILED-NOW:  chk-c (QUARANTINED: exited 0 without running its assertions)
--4'
[ "$got" = "$want" ] && ok "nothing for an empty list, each entry once, in order, whatever added it" || { bad "bc_say_new_failures printed:"; printf '%s\n' "$got" | sed 's/^/         | /'; }

# Where it is called. Every check starts in run_one, so a failure added anywhere (the two dozen FAILED+= sites, the
# quarantine lib) is said when the next check starts; the call before the summary says the last ones.
first="$(awk '/^run_one\(\) \{$/ { getline; print; exit }' "$RUNNER")"
[ "$first" = "  bc_say_new_failures" ] && ok "run_one begins by saying the new failures" || bad "run_one no longer begins with bc_say_new_failures (its first line: [$first])"
before="$(awk '/^log "ran:     / { print prev } { prev = $0 }' "$RUNNER")"
case "$before" in "bc_say_new_failures"*) ok "the summary is preceded by one last call" ;; *) bad "no bc_say_new_failures call right before the summary's ran: line (found: [$before])" ;; esac
calls="$(grep -cE '^[[:space:]]*bc_say_new_failures([[:space:]]|$)' "$RUNNER")"
[ "$calls" -eq 2 ] && ok "called in exactly those two places" || bad "expected 2 calls of bc_say_new_failures, found $calls"
# The writer and the reader share one string.
grep -qF 'log "FAILED-NOW:  ${FAILED[$SAID_FAILED]}"' "$RUNNER" && ok "the runner writes 'FAILED-NOW:  <entry>'" || bad "the runner no longer writes the FAILED-NOW line"
grep -qF "grep '^FAILED-NOW:  '" "$LIB" && ok "the watch reads the same line" || bad "the watch no longer reads '^FAILED-NOW:  '"

echo "--- the cut's side: kosmos_page_red_watch ---"
# shellcheck source=/dev/null
. "$LIB"
D="$WORK/w"; mkdir -p "$D"; : > "$D/log"; : > "$D/rec"
kosmos_page_red_watch "$D/log" 9.9.9 "$D/stop" 1 "$D/rec" > "$D/out" 2>&1 &
wp=$!
wait_lines() { local want="$1" i=0; while [ "$i" -lt 100 ] && [ "$(grep -c . "$D/out")" -lt "$want" ]; do sleep 0.1; i=$((i + 1)); done; }
printf '%s\n' "PASS  a" "FAIL  render-y (first attempt)" "⚠️  render-y failed once, retrying" >> "$D/log"
sleep 2
[ "$(grep -c . "$D/out")" -eq 0 ] && ok "a pass, a first-attempt FAIL and a retry line say nothing" || bad "the watch spoke with no final failure in the log: $(cat "$D/out")"
echo "FAILED-NOW:  render-x (server did not boot)" >> "$D/log"
wait_lines 1
kill -0 "$wp" 2>/dev/null && ok "the watch is still running while the page layer is" || bad "the watch ended before its stop file appeared"
[ "$(grep -c . "$D/out")" -eq 1 ] && grep -qF 'ALREADY RED' "$D/out" && grep -qF 'render-x (server did not boot). It failed for good' "$D/out" \
  && ok "a final failure is said while the run goes on, with its whole entry" || bad "the final failure was not said once: $(cat "$D/out")"
echo "PASS  b" >> "$D/log"; sleep 2
[ "$(grep -c . "$D/out")" -eq 1 ] && ok "it is said once, not again on the next read" || bad "an entry was repeated: $(cat "$D/out")"
echo "FAILED-NOW:  render-z" >> "$D/log"; : > "$D/stop"
wait "$wp"; wrc=$?
[ "$wrc" -eq 0 ] && ok "the watch ends by itself once the stop file appears" || bad "the watch exited $wrc"
[ "$(grep -c 'ALREADY RED' "$D/out")" -eq 2 ] && grep -qF 'render-z. It failed for good' "$D/out" && ok "a failure written just before the stop is still said (the last read)" || bad "the last read missed an entry: $(cat "$D/out")"
[ "$(grep -c . "$D/rec")" -eq 2 ] && grep -q ' version=9.9.9 page_red_now=render-x_(server_did_not_boot)$' "$D/rec" && grep -q ' version=9.9.9 page_red_now=render-z$' "$D/rec" \
  && ok "each is one line in the record of cuts, with the version" || { bad "the record holds:"; sed 's/^/         | /' "$D/rec"; }

# A log that does not exist yet (the page layer has not written) is waited for, not an error.
D2="$WORK/w2"; mkdir -p "$D2"
kosmos_page_red_watch "$D2/log" 9.9.9 "$D2/stop" 1 "$D2/rec" > "$D2/out" 2>&1 &
wp=$!
sleep 1; echo "FAILED-NOW:  late" > "$D2/log"; : > "$D2/stop"; wait "$wp"
grep -qF 'late. It failed for good' "$D2/out" && ok "a log that appears later is read" || bad "a log created after the watch started was not read: $(cat "$D2/out")"
# A watch whose owner is gone ends by itself: a cut killed during the overlap never writes the stop file, and a watch
# left behind would hold the cut's output open. The owner here is a shell that starts the watch and exits at once.
D3="$WORK/w3"; mkdir -p "$D3"; : > "$D3/log"
cat > "$D3/owner.sh" <<'OWNER'
. "$1"
kosmos_page_red_watch "$2/log" 9.9.9 "$2/stop" 30 "$2/rec" > "$2/out" 2>&1 &
echo $! > "$2/pid"
OWNER
bash "$D3/owner.sh" "$LIB" "$D3"
orphan="$(cat "$D3/pid" 2>/dev/null)"
case "$orphan" in ''|*[!0-9]*) bad "the owner arm could not read the watch's pid" ;; *)
  i=0; while [ "$i" -lt 80 ] && kill -0 "$orphan" 2>/dev/null; do sleep 0.1; i=$((i + 1)); done
  if kill -0 "$orphan" 2>/dev/null; then bad "the watch outlived its owner by 8 s with no stop file (a 30 s interval): it would hold a dead cut's output open"; kill "$orphan" 2>/dev/null
  else ok "the watch ends by itself once its owner is gone, with no stop file"; fi ;;
esac
# Review round 4: an owner that has exited but has not been collected is gone too. kill -0 still succeeds on it, and
# a cut whose starter reads its output to the end before collecting it would then wait on the watch for ever. The
# owner here is a child that perl forks and never collects; perl itself stays for 12 s so the state holds.
D5="$WORK/w5"; mkdir -p "$D5"; : > "$D5/log"
if command -v perl >/dev/null 2>&1; then
  perl -e 'my $p = fork; if (!$p) { exit 0 } open(my $f, ">", $ARGV[0]) or exit 1; print $f "$p\n"; close $f; sleep 12' "$D5/zpid" &
  holder=$!
  i=0; while [ "$i" -lt 30 ] && [ ! -s "$D5/zpid" ]; do sleep 0.1; i=$((i + 1)); done
  sleep 0.3
  zp="$(cat "$D5/zpid" 2>/dev/null)"
  zstat="$(ps -o stat= -p "${zp:-0}" 2>/dev/null)"
  # CONTROL: the state is the one this arm is about, or the arm proves nothing.
  if ! kill -0 "${zp:-0}" 2>/dev/null; then bad "CONTROL: kill -0 does not succeed on the uncollected owner here, so this arm cannot show the fault"
  else case "$zstat" in Z*) ok "CONTROL: the owner is exited and uncollected ($(printf '%s' "$zstat" | tr -d ' ')), and kill -0 still succeeds on it" ;; *) bad "CONTROL: the owner's state is '$zstat', not an uncollected one" ;; esac; fi
  kosmos_page_red_watch "$D5/log" 9.9.9 "$D5/stop" 30 "$D5/rec" "$zp" > "$D5/out" 2>&1 &
  wp=$!
  i=0; while [ "$i" -lt 50 ] && kill -0 "$wp" 2>/dev/null; do sleep 0.1; i=$((i + 1)); done
  if kill -0 "$wp" 2>/dev/null; then bad "the watch went on for 5 s behind an owner that had exited and was not collected (a 30 s interval, no stop file)"; kill "$wp" 2>/dev/null
  else ok "the watch ends when its owner has exited and is not yet collected"; fi
  wait "$wp" 2>/dev/null
  kill "$holder" 2>/dev/null; wait "$holder" 2>/dev/null
else
  echo "  SKIP  no perl here to hold an uncollected owner"
fi
# A bad interval falls back to the default and the watch still speaks.
D4="$WORK/w4"; mkdir -p "$D4"; echo "FAILED-NOW:  early" > "$D4/log"
kosmos_page_red_watch "$D4/log" 9.9.9 "$D4/stop" soon "$D4/rec" > "$D4/out" 2>&1 &
wp=$!
i=0; while [ "$i" -lt 50 ] && ! grep -qF 'early. It failed for good' "$D4/out" 2>/dev/null; do sleep 0.1; i=$((i + 1)); done
: > "$D4/stop"; wait "$wp"; wrc=$?
[ "$wrc" -eq 0 ] && grep -qF 'early. It failed for good' "$D4/out" && ok "a bad interval does not silence the watch" || bad "a non-numeric interval ended the watch (exit $wrc): $(cat "$D4/out")"
# Unrepaired, the wait between reads fails its own comparison: the watch then reads without pause and writes the
# shell's complaint into the cut's output each time.
[ "$(grep -c . "$D4/out")" -eq 1 ] && ok "and writes nothing but the one line (no shell complaint, no spin)" || bad "a non-numeric interval made the watch write $(grep -c . "$D4/out") lines: $(sed -n '1,3p' "$D4/out")"
# A record that cannot be written, and an interval too large to compare, cost the line in the record and nothing
# else: the red is still said, and the shell's own complaint does not reach the cut's output.
D6="$WORK/w6"; mkdir -p "$D6"; echo "FAILED-NOW:  norec" > "$D6/log"; : > "$D6/stop"
kosmos_page_red_watch "$D6/log" 9.9.9 "$D6/stop" 99999999999999999999 "$D6/no-such-folder/rec" > "$D6/out" 2>&1
[ "$(grep -c . "$D6/out")" -eq 1 ] && grep -qF 'norec. It failed for good' "$D6/out" && ok "an unwritable record and an oversized interval add no line to the cut's output" || { bad "the watch wrote more than its one line:"; sed 's/^/         | /' "$D6/out"; }
# A zero interval is the default too: unrepaired, the watch reads without pause.
D5="$WORK/w5"; mkdir -p "$D5"; : > "$D5/log"
cat > "$D5/count.sh" <<'COUNT'
. "$1"
D="$2"; n=0; sleep() { n=$((n + 1)); echo "$n" > "$D/sleeps"; command sleep "$@"; }
( command sleep 2; : > "$D/stop" ) &
kosmos_page_red_watch "$2/log" 9.9.9 "$2/stop" "$3" "$2/rec" > "$2/out" 2>&1
wait
COUNT
bash "$D5/count.sh" "$LIB" "$D5" 0
[ "$(cat "$D5/sleeps" 2>/dev/null || echo 0)" -ge 1 ] && ok "a zero interval still waits between reads" || bad "with interval 0 the watch never waited between reads (it would spin beside the page checks)"
# No stop file and no log name is refused, not looped on.
out="$(kosmos_page_red_watch "" "" "" 2>&1)"; rc=$?
[ "$rc" -eq 2 ] && ok "missing arguments are refused (exit 2)" || bad "missing arguments gave exit $rc: $out"

echo "--- the post to Fleet Releases (Baron 12-19): only when asked, once per final failure ---"
# A fake poster: records its words and what it reads. Never the real kosmos: KOSMOS_PAGE_RED_NOTICE names this file.
P="$WORK/post"; mkdir -p "$P"
cat > "$P/fake-kosmos" <<'FAKE'
#!/usr/bin/env bash
d="$(dirname "$0")"; n=$(ls "$d" | grep -c '^got\.' || true)
{ printf 'ARGS:'; printf ' %s' "$@"; printf '\n'; cat; } > "$d/got.$n"
FAKE
chmod +x "$P/fake-kosmos"
post_run() {   # <dir> [notice command]: one final failure, then stop; the notice set only when given
  local d="$1"; mkdir -p "$d"; : > "$d/log"; : > "$d/rec"
  echo "FAILED-NOW:  render-q (server did not boot)" >> "$d/log"; : > "$d/stop"
  if [ "$#" -ge 2 ]; then KOSMOS_PAGE_RED_NOTICE="$2" kosmos_page_red_watch "$d/log" 9.9.9 "$d/stop" 1 "$d/rec" > "$d/out" 2>&1
  else ( unset KOSMOS_PAGE_RED_NOTICE; kosmos_page_red_watch "$d/log" 9.9.9 "$d/stop" 1 "$d/rec" > "$d/out" 2>&1 ); fi
  local i=0; while [ "$i" -lt 30 ] && [ -z "$(find "$P" -maxdepth 1 -name 'got.*' 2>/dev/null)" ]; do sleep 0.1; i=$((i + 1)); done
}
post_run "$WORK/p1" "$P/fake-kosmos notice --from page-red-watch --stdin fleetreleases"
got="$(cat "$P"/got.* 2>/dev/null)"
[ "$(ls "$P" | grep -c '^got\.')" -eq 1 ] && ok "one final failure, one post" || bad "posts made: $(ls "$P" | grep -c '^got\.')"
grep -qxF 'ARGS: notice --from page-red-watch --stdin fleetreleases' <<< "$got" && ok "the poster is given its own words, in order" || bad "the poster's words: $got"
grep -qF "the 9.9.9 cut's page layer is already red: render-q (server did not boot). It failed for good" <<< "$got" \
  && ok "the post names the cut and the whole entry" || bad "the post says: $got"
grep -qF 'ALREADY RED' "$WORK/p1/out" && [ "$(grep -c . "$WORK/p1/rec")" -eq 1 ] && ok "the line and the record are unchanged beside the post" || bad "the post changed what the cut prints or records"
rm -f "$P"/got.*
# CONTROLS, each of which must post nothing: no notice set (a test or monitor that only sources this file); a notice
# whose program is a relative name (a PATH lookup could find the real kosmos); one that is not there.
# p2 runs under a HOME that holds a fake kosmos where this computer's would be, so a watch that fell back to it
# would be seen posting.
mkdir -p "$P/home/.local/share/kosmos/bin"
cat > "$P/home/.local/share/kosmos/bin/kosmos" <<FAKE2
#!/usr/bin/env bash
cat > /dev/null; : > "$P/got.home"
FAKE2
chmod +x "$P/home/.local/share/kosmos/bin/kosmos"
HOME="$P/home" post_run "$WORK/p2"
( cd "$P" && PATH="$P:$PATH" post_run "$WORK/p3" "fake-kosmos notice --from page-red-watch --stdin fleetreleases" )   # where the name WOULD resolve
post_run "$WORK/p4" "$P/no-such-kosmos notice --stdin fleetreleases"
sleep 1
[ "$(ls "$P" | grep -c '^got\.')" -eq 0 ] && ok "CONTROL: unset, relative or missing, nothing is posted" || bad "a post was made where none may be: $(cat "$P"/got.*)"
for d in p2 p3 p4; do grep -qF 'ALREADY RED' "$WORK/$d/out" || bad "CONTROL $d: the watch did not even say the line, so the control proves nothing"; done
# The region test boots the cut's region under a fake HOME, so release.sh's default poster is not there; this proves
# the default is a path under HOME, never a PATH lookup.
REL="$REPO_ROOT/tools/release.sh"
grep -qF 'KOSMOS_PAGE_RED_NOTICE="${KOSMOS_PAGE_RED_NOTICE-$HOME/.local/share/kosmos/bin/kosmos notice --from page-red-watch --stdin fleetreleases}"' "$REL" \
  && ok "release.sh posts through the kosmos under HOME, to Fleet Releases" || bad "release.sh no longer sets the notice as this test expects"

echo "FAILS: $fails"
[ "$fails" -eq 0 ]
