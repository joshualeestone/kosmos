#!/usr/bin/env bash
# kosmos#10311: ios/tools/ui-flaky-count.sh reads pull request runs as well as main's. Main skips a tree its pull request
# already tested, so a FLAKY line can exist only in a pull request run. This runs the REAL script against a stub gh whose
# world is exactly that: main's two runs have no UI job; two pull request runs on two branches have one, with FLAKY and
# STILLRED lines; a third is listed only when the script forgets to ask for finished runs. The script's own --jq filters
# run on JSON shaped as GitHub's.
set -u
HERE="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
SCRIPT="$HERE/../ios/tools/ui-flaky-count.sh"
T="$(mktemp -d "${TMPDIR:-/tmp}/test-ui-flaky-count-10311.XXXXXXXXXX")"; trap 'rm -rf "$T"' EXIT
fails=0
pass() { printf 'ok   %s\n' "$1"; }
fail() { printf 'FAIL %s\n' "$1"; fails=$((fails + 1)); }
command -v jq >/dev/null 2>&1 || { echo "skip test-ui-flaky-count-10311: NOT CHECKED HERE, no jq to run the script's filters"; exit 0; }

J="ui tests (sample board) 1/2"
mkdir -p "$T/bin" "$T/w"
# The runs GitHub holds: id, branch, event, status.
cat > "$T/w/runs.tsv" <<'RUNS'
1	main	push	completed
2	main	push	completed
11	feature-a	pull_request	completed
12	feature-b	pull_request	completed
13	feature-c	pull_request	in_progress
RUNS
jobs() { printf '{"jobs":[{"id":%s,"name":"%s","conclusion":%s}]}\n' "$2" "$3" "$4" > "$T/w/jobs-$1.json"; }
jobs 1 101 "route" '"success"'; jobs 2 102 "route" '"success"'
jobs 11 111 "$J" '"success"'; jobs 12 112 "$J" '"failure"'; jobs 13 113 "$J" null
printf '%s\n' "2026-12-06T00:00:00Z ui-sample: UI-NOTE kosmos#9095 a note" "2026-12-06T00:00:01Z PASS  ui-sample: 70 of 70 UI checks passed" \
  "2026-12-06T00:00:02Z FLAKY OnlyOnPulls.testFlaky: failed once" > "$T/w/log-111"
printf '%s\n' "2026-12-06T00:00:01Z FAIL  ui-sample: 70 of 70 ran, 1 failed" "2026-12-06T00:00:02Z FLAKY OnlyOnPulls.testFlaky: failed once" \
  "2026-12-06T00:00:03Z STILLRED OnlyOnPulls.testRed" > "$T/w/log-112"
printf '%s\n' "2026-12-06T00:00:01Z PASS  ui-sample: 70 of 70 UI checks passed" "2026-12-06T00:00:02Z FLAKY StillRunning.testNotYet: failed once" > "$T/w/log-113"
cat > "$T/bin/gh" <<'STUB'
#!/bin/bash
printf '%s\n' "$*" >> "$WORLD/calls"
if [ "$1" = run ] && [ "$2" = list ]; then
  [ -e "$WORLD/list-fails" ] && exit 1
  branch=""; event=""; status=""; limit=1000; filter=.
  while [ $# -gt 0 ]; do
    case "$1" in --branch) branch="$2" ;; --event) event="$2" ;; --status) status="$2" ;; --limit) limit="$2" ;; --jq) filter="$2" ;; esac
    shift
  done
  # Newest first, as GitHub lists them.
  sort -t "$(printf '\t')" -k1,1nr "$WORLD/runs.tsv" | B="$branch" E="$event" S="$status" awk -F'\t' '(ENVIRON["B"] == "" || $2 == ENVIRON["B"]) && (ENVIRON["E"] == "" || $3 == ENVIRON["E"]) && (ENVIRON["S"] == "" || $4 == ENVIRON["S"])' \
    | head -n "$limit" | jq -R -s '[split("\n")[] | select(. != "") | split("\t") | {databaseId: (.[0] | tonumber), headBranch: .[1]}]' | jq -r "$filter"
  exit 0
fi
[ "$1" = api ] || exit 2
case "$2" in
  repos/joshualeestone/kosmos/actions/runs/*/jobs\?per_page=50) id="${2#*/runs/}"; id="${id%%/*}"; jq -r "$4" "$WORLD/jobs-$id.json" ;;
  repos/joshualeestone/kosmos/actions/jobs/*/logs) id="${2#*/jobs/}"; id="${id%%/*}"; cat "$WORLD/log-$id" ;;
  *) exit 1 ;;
esac
STUB
chmod +x "$T/bin/gh"
count() { : > "$T/w/calls"; WORLD="$T/w" PATH="$T/bin:/usr/bin:/bin" bash --noprofile --norc "$SCRIPT" "$@" > "$T/out" 2> "$T/err"; echo $?; }
has() { grep -q -E -- "$1" "$T/out"; }

# The control: main's runs alone cannot show what only a pull request run holds.
[ "$(count 10 "$J" main)" = 0 ] && ! has 'OnlyOnPulls' && has '^main: asked 10, read 2: 0 with a verdict' && has '^2 of 2 runs had no job named' \
  && pass "control: reading main alone, the FLAKY test of the pull request runs is not seen (main ran no UI job)" || fail "main alone: $(cat "$T/out" "$T/err")"
# The change: the default reads pull request runs too.
[ "$(count 10 "$J")" = 0 ] && has '^ +2 FLAKY OnlyOnPulls\.testFlaky \(on 2 branches\)$' && has '^ +1 STILLRED OnlyOnPulls\.testRed \(on 1 branch\)$' && has '^ +1 NOTE kosmos#9095 \(on 1 branch\)$' \
  && pass "default (all): a FLAKY line main never ran is counted, with the branches it was seen on" || fail "default: $(cat "$T/out" "$T/err")"
has '^all: asked 10, read 4: 2 with a verdict, 1 red' && has '^2 of 4 runs had no job named' && pass "default (all): four finished runs read, two with a verdict, one red, main's two with no UI job" || fail "the summary: $(cat "$T/out")"
! has 'StillRunning' && pass "a run still going is not read: its half-written log is not counted" || fail "a running run was counted: $(cat "$T/out")"
grep -q -- '--status completed' "$T/w/calls" && pass "only finished runs are asked for" || fail "the list was asked without --status completed: $(cat "$T/w/calls")"
[ "$(count 10 "$J" prs)" = 0 ] && has '^prs: asked 10, read 2: 2 with a verdict, 1 red' && has '^ +2 FLAKY OnlyOnPulls\.testFlaky \(on 2 branches\)$' && ! has 'no job named' \
  && pass "prs: pull request runs only" || fail "prs: $(cat "$T/out" "$T/err")"
[ "$(count 1 "$J" prs)" = 0 ] && has '^prs: asked 1, read 1: 1 with a verdict, 1 red' && has '^ +1 FLAKY OnlyOnPulls\.testFlaky \(on 1 branch\)$' && pass "the limit is the number of runs, newest first" || fail "limit 1: $(cat "$T/out")"
# The same test twice on ONE branch is one branch.
printf '14\tfeature-b\tpull_request\tcompleted\n' >> "$T/w/runs.tsv"; jobs 14 114 "$J" '"failure"'; cp "$T/w/log-112" "$T/w/log-114"
[ "$(count 10 "$J" prs)" = 0 ] && has '^ +3 FLAKY OnlyOnPulls\.testFlaky \(on 2 branches\)$' && has '^ +2 STILLRED OnlyOnPulls\.testRed \(on 1 branch\)$' \
  && pass "two runs of one branch count twice and are one branch" || fail "branches: $(cat "$T/out")"
[ "$(count 10 "$J" nope)" = 2 ] && grep -q 'all, prs or main' "$T/err" && [ ! -s "$T/w/calls" ] && pass "an unknown third word is refused before GitHub is asked" || fail "an unknown word: rc and $(cat "$T/err")"
: > "$T/w/list-fails"
[ "$(count 10 "$J")" = 1 ] && grep -q 'could not be read' "$T/err" && pass "a list that cannot be read ends 1 and says so (never an empty count that reads as no flakes)" || fail "a failed list: $(cat "$T/out" "$T/err")"
rm -f "$T/w/list-fails"
[ "$(count 10)" = 0 ] && has '^all: asked 10' && has 'OnlyOnPulls' && pass "with no job named, the default job and the default runs" || fail "defaults: $(cat "$T/out" "$T/err")"

[ "$fails" = 0 ] && { echo "all passed"; exit 0; }
echo "$fails failed"; exit 1
