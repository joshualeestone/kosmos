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
JQ_DIR="$(dirname "$(command -v jq)")"   # last on the stub's PATH, so a jq outside /usr/bin is found too

J="ui tests (sample board) 1/3"   # kosmos#11896: three parts; the halves' names stay below, for runs before it
mkdir -p "$T/bin" "$T/w"
# The runs GitHub holds: id, branch, event, status.
cat > "$T/w/runs.tsv" <<'RUNS'
1	main	push	completed
2	main	push	completed
11	feature-a	pull_request	completed
12	feature-b	pull_request	completed
13	feature-c	pull_request	in_progress
RUNS
# One job of attempt 1 that ran: run id, job id, name, conclusion. A run's every job is in jobs-<run>.json, as GitHub's filter=all lists them.
jobs() { printf '{"jobs":[{"id":%s,"name":"%s","conclusion":%s,"runner_name":"GitHub Actions %s","started_at":"2026-12-06T0%s:00:00Z","run_attempt":1}]}\n' "$2" "$3" "$4" "$2" "${1: -1}" > "$T/w/jobs-$1.json"; }
jobs 1 101 "route" '"success"'; jobs 2 102 "route" '"success"'
jobs 11 111 "$J" '"success"'; jobs 12 112 "$J" '"failure"'; jobs 13 113 "$J" null
printf '%s\n' "2026-12-06T00:00:00Z ui-sample: UI-NOTE kosmos#9095 a note" "2026-12-06T00:00:01Z PASS  ui-sample: 70 of 70 UI checks passed" \
  "2026-12-06T00:00:02Z FLAKY OnlyOnPulls.testFlaky: failed once" > "$T/w/log-111"
printf '%s\n' "2026-12-06T00:00:01Z FAIL  ui-sample: 70 of 70 ran, 1 failed" "2026-12-06T00:00:02Z FLAKY OnlyOnPulls.testFlaky: failed once" \
  "2026-12-06T00:00:03Z STILLRED OnlyOnPulls.testRed" "2026-12-06T00:00:04Z RELAUNCHED OnlyOnPulls.testLaunch: the app did not launch" > "$T/w/log-112"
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
shift; [ "$1" = --paginate ] && shift; set -- api "$@"
case "$2" in
  # filter=latest keeps the newest attempt only, as GitHub does.
  repos/joshualeestone/kosmos/actions/runs/*/jobs\?filter=all\&per_page=100) id="${2#*/runs/}"; id="${id%%/*}"; jq -r "$4" "$WORLD/jobs-$id.json" ;;
  repos/joshualeestone/kosmos/actions/runs/*/jobs\?filter=latest\&per_page=100) id="${2#*/runs/}"; id="${id%%/*}"
    jq '(.jobs | map(.run_attempt) | max) as $m | .jobs |= map(select(.run_attempt == $m))' "$WORLD/jobs-$id.json" | jq -r "$4" ;;
  # kosmos#11527: as GitHub and gh 2.100 answer. A log that is not there is a 404. gh refuses to print one with colour
  # codes unless --allow-escape-sequences is given; an older gh (OLD_GH) has no such check and does not know the flag.
  repos/joshualeestone/kosmos/actions/jobs/*/logs) id="${2#*/jobs/}"; id="${id%%/*}"; f="$WORLD/log-$id"
    printf '%s\n' "${@:3}" | grep -q -- '--allow-escape-sequences' && esc=1 || esc=0
    [ "$esc" = 1 ] && [ -n "${OLD_GH:-}" ] && { echo "unknown flag: --allow-escape-sequences" >&2; exit 1; }
    [ -e "$f" ] || { echo "HTTP 404: Not Found (https://api.github.com/$2)" >&2; exit 1; }
    if [ "$esc" = 0 ] && [ -z "${OLD_GH:-}" ] && grep -q "$(printf '\033')" "$f"; then
      echo "the response contains terminal escape sequences; pass --allow-escape-sequences to output it anyway" >&2; exit 1
    fi
    cat "$f" ;;
  *) exit 1 ;;
esac
STUB
chmod +x "$T/bin/gh"
count() { : > "$T/w/calls"; WORLD="$T/w" PATH="$T/bin:/usr/bin:/bin:$JQ_DIR" bash --noprofile --norc "$SCRIPT" "$@" > "$T/out" 2> "$T/err"; echo $?; }
has() { grep -q -E -- "$1" "$T/out"; }

# The control: main's runs alone cannot show what only a pull request run holds.
[ "$(count 10 "$J" main)" = 0 ] && ! has 'OnlyOnPulls' && has '^main, every attempt: asked 10, read 2 runs; 0 jobs that ran: 0 with a verdict' && has '^2 of 2 runs had no job named' \
  && pass "control: reading main alone, the FLAKY test of the pull request runs is not seen (main ran no UI job)" || fail "main alone: $(cat "$T/out" "$T/err")"
# The change: the default reads pull request runs too.
[ "$(count 10 "$J")" = 0 ] && has '^ +2 FLAKY OnlyOnPulls\.testFlaky \(on 2 branches\)$' && has '^ +1 STILLRED OnlyOnPulls\.testRed \(on 1 branch\)$' && has '^ +1 NOTE kosmos#9095 \(on 1 branch\)$' && has '^ +1 RELAUNCHED OnlyOnPulls\.testLaunch \(on 1 branch\)$' \
  && pass "default (all): a FLAKY line main never ran is counted, with the branches it was seen on" || fail "default: $(cat "$T/out" "$T/err")"
has '^all, every attempt: asked 10, read 4 runs; 2 jobs that ran: 2 with a verdict, 1 red' && has '^2 of 4 runs had no job named' && pass "default (all): four finished runs read, two with a verdict, one red, main's two with no UI job" || fail "the summary: $(cat "$T/out")"
! has 'StillRunning' && pass "a run still going is not read: its half-written log is not counted" || fail "a running run was counted: $(cat "$T/out")"
grep -q -- '--status completed' "$T/w/calls" && pass "only finished runs are asked for" || fail "the list was asked without --status completed: $(cat "$T/w/calls")"
[ "$(count 10 "$J" prs)" = 0 ] && has '^prs, every attempt: asked 10, read 2 runs; 2 jobs that ran: 2 with a verdict, 1 red' && has '^ +2 FLAKY OnlyOnPulls\.testFlaky \(on 2 branches\)$' && ! has 'no job named' \
  && pass "prs: pull request runs only" || fail "prs: $(cat "$T/out" "$T/err")"
[ "$(count 1 "$J" prs)" = 0 ] && has '^prs, every attempt: asked 1, read 1 runs; 1 jobs that ran: 1 with a verdict, 1 red' && has '^ +1 FLAKY OnlyOnPulls\.testFlaky \(on 1 branch\)$' && pass "the limit is the number of runs, newest first" || fail "limit 1: $(cat "$T/out")"
# The same test twice on ONE branch is one branch.
printf '14\tfeature-b\tpull_request\tcompleted\n' >> "$T/w/runs.tsv"; jobs 14 114 "$J" '"failure"'; cp "$T/w/log-112" "$T/w/log-114"
[ "$(count 10 "$J" prs)" = 0 ] && has '^ +3 FLAKY OnlyOnPulls\.testFlaky \(on 2 branches\)$' && has '^ +2 STILLRED OnlyOnPulls\.testRed \(on 1 branch\)$' \
  && pass "two runs of one branch count twice and are one branch" || fail "branches: $(cat "$T/out")"
[ "$(count 10 "$J" nope)" = 2 ] && grep -q 'all, prs or main' "$T/err" && [ ! -s "$T/w/calls" ] && pass "an unknown third word is refused before GitHub is asked" || fail "an unknown word: rc and $(cat "$T/err")"
: > "$T/w/list-fails"
[ "$(count 10 "$J")" = 1 ] && grep -q 'could not be read' "$T/err" && pass "a list that cannot be read ends 1 and says so (never an empty count that reads as no flakes)" || fail "a failed list: $(cat "$T/out" "$T/err")"
rm -f "$T/w/list-fails"
[ "$(count 10)" = 0 ] && has '^all, every attempt: asked 10' && has 'OnlyOnPulls' && pass "with no job named, the default job and the default runs" || fail "defaults: $(cat "$T/out" "$T/err")"
# kosmos#11896: all-ui's own words name no count of jobs (four until the halves became three parts each).
[ "$(count 10 all-ui)" = 0 ] && ! grep -q 'four' "$T/out" && has ' runs had none of the UI jobs \(' \
  && pass "all-ui's summary names no count of jobs (kosmos#11896)" || fail "all-ui words: $(cat "$T/out" "$T/err")"

# The recount (#10311): a rerun. Run 21's attempt 1 had half 1 fail on Rerun.testGreenLater; attempt 2 reran it green.
# Half 2 ran once and GitHub lists it again under attempt 2 with a new id and the same start time. A third job of
# attempt 1 was cancelled in the queue (no runner). Every attempt reads the red; the latest alone cannot see it.
# kosmos#11896: J and J2 carry the parts' names, U1 and U2 the halves' (a run from before #11896), so all-ui is seen reading both.
J2="ui tests (sample board) 2/3"; U2="uikit list (sample board) 2/2"; U1="uikit list (sample board) 1/2"
mkdir -p "$T/r"; cp "$T/w/runs.tsv" "$T/r/"; printf '21\trerun-branch\tpull_request\tcompleted\n' > "$T/r/runs.tsv"
cat > "$T/r/jobs-21.json" <<JSON
{"jobs":[
 {"id":201,"name":"$J","conclusion":"failure","runner_name":"r1","started_at":"2026-12-06T01:00:00Z","run_attempt":1},
 {"id":202,"name":"$J2","conclusion":"success","runner_name":"r2","started_at":"2026-12-06T01:00:05Z","run_attempt":1},
 {"id":203,"name":"$U2","conclusion":"cancelled","runner_name":null,"started_at":"2026-12-06T01:00:07Z","run_attempt":1},
 {"id":204,"name":"$U1","conclusion":"cancelled","runner_name":"","started_at":null,"run_attempt":1},
 {"id":304,"name":"$U1","conclusion":"cancelled","runner_name":null,"started_at":null,"run_attempt":2},
 {"id":301,"name":"$J","conclusion":"success","runner_name":"r3","started_at":"2026-12-06T03:00:00Z","run_attempt":2},
 {"id":302,"name":"$J2","conclusion":"success","runner_name":"r2","started_at":"2026-12-06T01:00:05Z","run_attempt":2},
 {"id":303,"name":"$U2","conclusion":"success","runner_name":"r4","started_at":"2026-12-06T03:00:09Z","run_attempt":2}]}
JSON
printf '%s\n' "2026-12-06T01:00:01Z FAIL  ui-sample: 70 of 70 ran, 1 failed" "2026-12-06T01:00:02Z STILLRED Rerun.testGreenLater" > "$T/r/log-201"
printf '%s\n' "2026-12-06T01:00:01Z PASS  ui-sample: 70 of 70 UI checks passed" "2026-12-06T01:00:02Z FLAKY HalfTwo.testOnce: failed once" > "$T/r/log-202"
cp "$T/r/log-202" "$T/r/log-302"
printf '%s\n' "2026-12-06T03:00:01Z PASS  ui-sample: 70 of 70 UI checks passed" > "$T/r/log-301"
printf '%s\n' "2026-12-06T03:00:10Z PASS  ui-sample: 40 of 40 UI checks passed" "2026-12-06T03:00:11Z FLAKY ListOnly.testList: failed once" > "$T/r/log-303"
rcount() { : > "$T/r/calls"; WORLD="$T/r" PATH="$T/bin:/usr/bin:/bin:$JQ_DIR" bash --noprofile --norc "$SCRIPT" "$@" > "$T/out" 2> "$T/err"; echo $?; }
[ "$(rcount 10 "$J" all latest)" = 0 ] && ! has 'Rerun\.testGreenLater' && has '^all, latest attempt: asked 10, read 1 runs; 1 jobs that ran: 1 with a verdict, 0 red' \
  && pass "control: the latest attempt alone cannot see a job that failed and was rerun green" || fail "latest: $(cat "$T/out" "$T/err")"
[ "$(rcount 10 "$J")" = 0 ] && has '^ +1 STILLRED Rerun\.testGreenLater \(on 1 branch\)$' && has '2 jobs that ran: 2 with a verdict, 1 red' \
  && pass "every attempt (the default): the failed attempt and its green rerun are two jobs, the red is counted" || fail "every: $(cat "$T/out" "$T/err")"
[ "$(rcount 10 "$J2")" = 0 ] && has '^ +1 FLAKY HalfTwo\.testOnce \(on 1 branch\)$' && has '1 jobs that ran' && ! grep -q 'jobs/302/logs' "$T/r/calls" \
  && pass "a job GitHub lists again under the rerun is counted once, by its first id" || fail "carried job: $(cat "$T/out") calls: $(cat "$T/r/calls")"
[ "$(rcount 10 "$U2")" = 0 ] && has '^1 jobs never started' && has '1 jobs that ran: 1 with a verdict' && ! grep -q 'jobs/203/logs' "$T/r/calls" \
  && pass "a job with no runner is said and not read, even when GitHub gave it a start time" || fail "never ran: $(cat "$T/out") calls: $(cat "$T/r/calls")"
[ "$(rcount 10 "$U1")" = 0 ] && has '^2 jobs never started' && has '0 jobs that ran' && ! grep -q 'logs' "$T/r/calls" \
  && pass "two jobs of one name that never started are two, not one" || fail "two never-started: $(cat "$T/out") calls: $(cat "$T/r/calls")"
grep -q -- '--paginate' "$T/r/calls" && pass "every page of a run's jobs is asked for" || fail "no --paginate: $(cat "$T/r/calls")"
[ "$(rcount 10 all-ui)" = 0 ] && has 'Rerun\.testGreenLater' && has 'HalfTwo\.testOnce' && has 'ListOnly\.testList' && has '4 jobs that ran: 4 with a verdict, 1 red' && has '^3 jobs never started' \
  && pass "all-ui reads the UI jobs together, each job once, parts and older halves alike (kosmos#11896)" || fail "all-ui: $(cat "$T/out" "$T/err")"
[ "$(rcount 10 "$J" all nope)" = 2 ] && grep -q 'every or latest' "$T/err" && [ ! -s "$T/r/calls" ] && pass "an unknown fourth word is refused before GitHub is asked" || fail "fourth word: $(cat "$T/err")"

# Review 4: the shapes that shift columns or defeat the order. Run 31: a job carried into attempt 2 under a LOWER id
# than its first (the oldest attempt must be read, so the order is by attempt, not id); a runner that is an empty
# string with a start time; a runner with no start time; empty strings, not nulls, in the other fields.
mkdir -p "$T/q"; printf '31\tshapes\tpull_request\tcompleted\n' > "$T/q/runs.tsv"
cat > "$T/q/jobs-31.json" <<JSON
{"jobs":[
 {"id":90,"name":"$J","conclusion":"success","runner_name":"r9","started_at":"2026-12-06T01:00:00Z","run_attempt":1},
 {"id":50,"name":"$J","conclusion":"success","runner_name":"r9","started_at":"2026-12-06T01:00:00Z","run_attempt":2},
 {"id":91,"name":"$J","conclusion":"cancelled","runner_name":"","started_at":"2026-12-06T01:00:03Z","run_attempt":1},
 {"id":92,"name":"$J","conclusion":"cancelled","runner_name":"r8","started_at":null,"run_attempt":1},
 {"id":93,"name":"$J","conclusion":"","runner_name":"r7","started_at":"","run_attempt":1}]}
JSON
printf '%s\n' "2026-12-06T01:00:01Z PASS  ui-sample: 70 of 70 UI checks passed" "2026-12-06T01:00:02Z FLAKY Carried.first: failed once" > "$T/q/log-90"
printf '%s\n' "2026-12-06T01:00:01Z PASS  ui-sample: 70 of 70 UI checks passed" "2026-12-06T01:00:02Z FLAKY WrongCopy.read: failed once" > "$T/q/log-50"
qcount() { : > "$T/q/calls"; WORLD="$T/q" PATH="$T/bin:/usr/bin:/bin:$JQ_DIR" bash --noprofile --norc "$SCRIPT" "$@" > "$T/out" 2> "$T/err"; echo $?; }
[ "$(qcount 10 "$J")" = 0 ] && has 'Carried\.first' && ! has 'WrongCopy' && pass "a carried job is read by its oldest attempt's id, even when that id is the higher one" || fail "order: $(cat "$T/out")"
has '1 jobs that ran: 1 with a verdict' && has '^3 jobs never started' && ! grep -q -E 'jobs/9[123]/logs' "$T/q/calls" \
  && pass "an empty-string runner, a missing start time, and empty strings elsewhere: never started, not read" || fail "shapes: $(cat "$T/out") calls: $(cat "$T/q/calls")"

# Review (rebased branch): the jobs that end with no test result, one run each. 41 skipped, 42 a job list that cannot be
# read (no file), 43 a log with no verdict line (a failed build), 44 a log that cannot be fetched, 45 a simulator that
# never started (a red, no test named).
mkdir -p "$T/n"; printf '4%s\tnoresult\tpull_request\tcompleted\n' 1 2 3 4 5 > "$T/n/runs.tsv"
njob() { printf '{"jobs":[{"id":%s,"name":"%s","conclusion":"%s","runner_name":"r1","started_at":"2026-12-06T01:00:00Z","run_attempt":1}]}\n' "$2" "$J" "$3" > "$T/n/jobs-$1.json"; }
njob 41 411 skipped; njob 43 431 failure; njob 44 441 failure; njob 45 451 failure
printf '%s\n' "2026-12-06T01:00:01Z FAIL  ui-sample build: xcodebuild build-for-testing failed; its last lines:" > "$T/n/log-431"
printf '%s\n' "2026-12-06T01:00:01Z FAIL  ui-sample: the simulator did not boot" > "$T/n/log-451"
ncount() { : > "$T/n/calls"; WORLD="$T/n" PATH="$T/bin:/usr/bin:/bin:$JQ_DIR" bash --noprofile --norc "$SCRIPT" "$@" > "$T/out" 2> "$T/err"; echo $?; }
[ "$(ncount 10 "$J")" = 0 ] && has '^all, every attempt: asked 10, read 4 runs; 3 jobs that ran: 1 with a verdict, 1 red; 1 with no verdict .*; 1 whose log could not be read$' \
  && grep -q '^ui-flaky-count: 1 of 3 job logs could not be read' "$T/err" && pass "a failed build is no verdict, a simulator that never started is a red, an unreadable log is neither" || fail "no result: $(cat "$T/out" "$T/err")"
has '^1 jobs in 5 runs skipped ' && ! grep -q 'jobs/411/logs' "$T/n/calls" && pass "a skipped job is said and not read" || fail "skipped: $(cat "$T/out")"
has '^1 of 5 runs: their job list could not be read$' && grep -q '^ui-flaky-count: 1 of 5 runs: their job list could not be read' "$T/err" && pass "a run whose job list cannot be read is said, on stdout and stderr" || fail "job list: $(cat "$T/out")"

# kosmos#11527: gh 2.100 refuses every UI job log (they carry colour codes), and each refusal was skipped unsaid: 82 jobs,
# 0 verdicts, exit 0. Run 61's log has colour codes and a FLAKY line; run 62's has neither.
mkdir -p "$T/e"; printf '61\tcolour\tpull_request\tcompleted\n62\tplain\tpull_request\tcompleted\n' > "$T/e/runs.tsv"
ejob() { printf '{"jobs":[{"id":%s,"name":"%s","conclusion":"success","runner_name":"r1","started_at":"2026-12-06T01:00:00Z","run_attempt":1}]}\n' "$2" "$J" > "$T/e/jobs-$1.json"; }
ejob 61 611; ejob 62 621
printf '%s\n' "2026-12-06T01:00:00Z $(printf '\033')[36;1mecho the step's script$(printf '\033')[0m" "2026-12-06T01:00:01Z PASS  ui-sample: 70 of 70 UI checks passed" \
  "2026-12-06T01:00:02Z FLAKY Coloured.testOnce: failed once" > "$T/e/log-611"
printf '%s\n' "2026-12-06T01:00:01Z PASS  ui-sample: 70 of 70 UI checks passed" "2026-12-06T01:00:02Z FLAKY Plain.testOnce: failed once" > "$T/e/log-621"
ecount() { : > "$T/e/calls"; WORLD="$T/e" PATH="$T/bin:/usr/bin:/bin:$JQ_DIR" bash --noprofile --norc "$SCRIPT" "$@" > "$T/out" 2> "$T/err"; echo $?; }
[ "$(ecount 10 "$J")" = 0 ] && has '^ +1 FLAKY Coloured\.testOnce \(on 1 branch\)$' && has '^ +1 FLAKY Plain\.testOnce \(on 1 branch\)$' \
  && has '2 jobs that ran: 2 with a verdict, 0 red; 0 with no verdict .*; 0 whose log could not be read$' && [ ! -s "$T/err" ] \
  && pass "a log with colour codes is read: gh is asked again with --allow-escape-sequences, as its error says" || fail "colour: rc and $(cat "$T/out" "$T/err")"
grep -q -E 'jobs/611/logs --allow-escape-sequences' "$T/e/calls" && ! grep -q -E 'jobs/621/logs --allow-escape-sequences' "$T/e/calls" \
  && pass "the flag is passed only after gh asked for it, never on a log gh printed" || fail "flag use: $(cat "$T/e/calls")"
[ "$(OLD_GH=1 ecount 10 "$J")" = 0 ] && has 'Coloured\.testOnce' && has 'Plain\.testOnce' && ! grep -q -- '--allow-escape-sequences' "$T/e/calls" \
  && pass "an older gh that prints every log and does not know the flag is never given it" || fail "old gh: $(cat "$T/out" "$T/err") calls: $(cat "$T/e/calls")"
# Once gh has asked for the flag, every later log of the count is asked for with it: downloaded once, not twice.
# Runs 72 and 71 (read in that order) both have colour codes.
mkdir -p "$T/s"; printf '72\tcolour\tpull_request\tcompleted\n71\tcolour\tpull_request\tcompleted\n' > "$T/s/runs.tsv"
for r in 71 72; do printf '{"jobs":[{"id":%s1,"name":"%s","conclusion":"success","runner_name":"r1","started_at":"2026-12-06T01:00:00Z","run_attempt":1}]}\n' "$r" "$J" > "$T/s/jobs-$r.json"
  printf '%s\n' "2026-12-06T01:00:00Z $(printf '\033')[36;1mecho$(printf '\033')[0m" "2026-12-06T01:00:01Z PASS  ui-sample: 70 of 70 UI checks passed" "2026-12-06T01:00:02Z FLAKY Run$r.testOnce: failed once" > "$T/s/log-${r}1"; done
: > "$T/s/calls"; WORLD="$T/s" PATH="$T/bin:/usr/bin:/bin:$JQ_DIR" bash --noprofile --norc "$SCRIPT" 10 "$J" > "$T/out" 2> "$T/err"; src=$?
[ "$src" = 0 ] && has 'Run72\.testOnce' && has 'Run71\.testOnce' && [ "$(grep -c 'jobs/721/logs' "$T/s/calls")" = 2 ] \
  && [ "$(grep -c 'jobs/711/logs' "$T/s/calls")" = 1 ] && grep -q 'jobs/711/logs --allow-escape-sequences' "$T/s/calls" \
  && pass "after gh first asks for the flag, the next log is asked for once, with it" || fail "sticky flag: rc $src $(cat "$T/out" "$T/err") calls: $(cat "$T/s/calls")"
# No log at all can be read: two jobs ran, both logs 404. The lines would count nothing, so it ends 3 and says why.
rm -f "$T/e/log-611" "$T/e/log-621"
[ "$(ecount 10 "$J")" = 3 ] && has '2 jobs that ran: 0 with a verdict, 0 red; 0 with no verdict .*; 2 whose log could not be read$' \
  && grep -q '^ui-flaky-count: 2 of 2 job logs could not be read, so this count leaves them out; gh said, for the first: HTTP 404: Not Found' "$T/err" \
  && grep -q '^ui-flaky-count: no job log could be read, so there is no count$' "$T/err" \
  && pass "no log readable: ends 3 and names gh's error (never a 0 that reads as no flakes)" || fail "none readable: $(cat "$T/out" "$T/err")"
# Every run's job list unreadable: nothing was read, so it ends 3, as with no log readable.
mkdir -p "$T/a"; printf '81\tlists\tpull_request\tcompleted\n82\tlists\tpull_request\tcompleted\n' > "$T/a/runs.tsv"
: > "$T/a/calls"; WORLD="$T/a" PATH="$T/bin:/usr/bin:/bin:$JQ_DIR" bash --noprofile --norc "$SCRIPT" 10 "$J" > "$T/out" 2> "$T/err"; arc=$?
[ "$arc" = 3 ] && has '^2 of 2 runs: their job list could not be read$' && grep -q '^ui-flaky-count: no run.s job list could be read, so there is no count$' "$T/err" \
  && grep -q '^ui-flaky-count: 2 of 2 runs: their job list could not be read, so this count leaves them out$' "$T/err" \
  && pass "no job list readable: ends 3 and says so" || fail "no job list: rc $arc $(cat "$T/out" "$T/err")"
# The flag already asked for, a later log still fails (a 404 with the flag): counted unread, gh's error said, the flag kept.
rm -f "$T/s/log-711"
: > "$T/s/calls"; WORLD="$T/s" PATH="$T/bin:/usr/bin:/bin:$JQ_DIR" bash --noprofile --norc "$SCRIPT" 10 "$J" > "$T/out" 2> "$T/err"; src=$?
[ "$src" = 0 ] && has 'Run72\.testOnce' && has '1 whose log could not be read$' && grep -q '^ui-flaky-count: 1 of 2 job logs could not be read.*HTTP 404' "$T/err" \
  && [ "$(grep -c 'jobs/711/logs' "$T/s/calls")" = 1 ] && grep -q 'jobs/711/logs --allow-escape-sequences' "$T/s/calls" \
  && pass "a read that fails after the flag was asked for is counted unread, not retried" || fail "flag then 404: rc $src $(cat "$T/out" "$T/err") calls: $(cat "$T/s/calls")"
# One of two unreadable: still a count, ends 0, and says how many it left out. log-611 is still gone (removed above).
printf '%s\n' "2026-12-06T01:00:01Z PASS  ui-sample: 70 of 70 UI checks passed" > "$T/e/log-621"
[ "$(ecount 10 "$J")" = 0 ] && has '2 jobs that ran: 1 with a verdict, 0 red; 0 with no verdict .*; 1 whose log could not be read$' \
  && grep -q '^ui-flaky-count: 1 of 2 job logs could not be read' "$T/err" && ! grep -q 'there is no count' "$T/err" \
  && pass "one log of two unreadable: the count stands, ends 0, and says the one it left out" || fail "one unreadable: $(cat "$T/out" "$T/err")"

[ "$fails" = 0 ] && { echo "all passed"; exit 0; }
echo "$fails failed"; exit 1
