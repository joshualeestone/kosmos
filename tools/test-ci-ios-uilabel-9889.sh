#!/usr/bin/env bash
# kosmos#9889 (fix 5, the label half): putting the label ui-ready on an iPhone pull request starts the UI jobs on the
# head as it stands, with no push. .github/workflows/ios-ui-label.yml hears the label and runs ios.yml's run for that
# head again; ios.yml itself never starts on a label. This runs the REAL body of the label job's step, taken from
# the parsed workflow, under the shell flags GitHub uses for `shell: bash`, against a stub gh that answers from files
# through the step's own --jq filters; and pins the wiring. Modelled on tools/test-ci-ios-uiready-9889.sh.
set -u
HERE="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
WF="$HERE/../.github/workflows/ios-ui-label.yml"
IOS="$HERE/../.github/workflows/ios.yml"
T="$(mktemp -d "${TMPDIR:-/tmp}/test-ci-ios-uilabel-9889.XXXXXXXXXX")"; trap 'rm -rf "$T"' EXIT
fails=0
pass() { printf 'ok   %s\n' "$1"; }
fail() { printf 'FAIL %s\n' "$1"; fails=$((fails + 1)); }

if ! command -v ruby >/dev/null 2>&1 || ! command -v jq >/dev/null 2>&1; then
  echo "skip test-ci-ios-uilabel-9889: NOT CHECKED HERE, no ruby to parse YAML or no jq to run the filters"; exit 0
fi
if ! ruby -ryaml -e '
  wf = YAML.load_file(ARGV[0]); ios = YAML.load_file(ARGV[1])
  on = wf[true] || wf["on"]; ion = ios[true] || ios["on"]
  raise "it starts on a label being put on, and on nothing else" unless on.keys == ["pull_request"] && on["pull_request"]["types"] == ["labeled"]
  raise "only for pull requests ios.yml runs for: the same paths" unless on["pull_request"]["paths"] == ion["pull_request"]["paths"]
  raise "ios.yml itself does not start on a label" if ion["pull_request"].key?("types")
  raise "the workflow holds no write permission; only the job does" unless wf["permissions"] == { "contents" => "read" }
  raise "no group on the WORKFLOW: every label would take a place in it and could push a waiting ui-ready run out" if wf.key?("concurrency")
  raise "one job" unless wf["jobs"].keys == ["start"]
  j = wf["jobs"]["start"]
  c = j["concurrency"] or raise "the group is on the job, so only a ui-ready event enters it"
  raise "a group of its own, so it never cancels an ios run" unless c["group"].start_with?("ios-ui-label-") && c["group"] != ios["concurrency"]["group"]
  raise "a second ui-ready event waits, it is never cancelled" unless c["cancel-in-progress"] == false
  names = ios["jobs"].map { |k, v| v["name"] || k } + ios["jobs"].keys
  raise "a job name of its own, so its skipped line hides no ios result" if names.include?(j["name"]) || names.include?("start")
  i = j["if"]
  raise "only the label ui-ready" unless i.include?("github.event.label.name == '"'"'ui-ready'"'"'")
  raise "only with the switch on" unless i.include?("vars.KOSMOS_IOS_UI_WHEN_READY == '"'"'on'"'"'")
  raise "only this repo'"'"'s own code" unless i.include?("github.event.pull_request.head.repo.full_name == github.repository")
  raise "the three conditions are all required" unless i.scan("&&").size == 2 && !i.include?("||")
  raise "it may stop and start runs, and nothing more" unless j["permissions"] == { "contents" => "read", "actions" => "write", "pull-requests" => "read", "checks" => "read" }
  raise "a Linux job with a short limit" unless j["runs-on"] == "ubuntu-latest" && j["timeout-minutes"] == 20
  raise "one step" unless j["steps"].size == 1
  s = j["steps"][0]
  raise "the step never pastes a value into its script" if s["run"].include?("${{")
  raise "bash, and a failure is a red job (no continue-on-error)" unless s["shell"] == "bash" && !s.key?("continue-on-error") && !j.key?("continue-on-error")
  raise "the head comes from the event" unless s["env"]["HEAD_SHA"] == "${{ github.event.pull_request.head.sha }}"
  raise "so does the pull request number" unless s["env"]["PR_NUMBER"] == "${{ github.event.pull_request.number }}"
  raise "route is found by its real name" unless (ios["jobs"]["route"]["name"] || "route") == "route" && s["run"].include?(%q(select(.name == "route")))
  raise "the job it looks for is ios.yml'"'"'s UI build, by its real name" unless ios["jobs"]["uibuild"]["name"] == "ui build (sample board)" && s["run"].include?(%q(select(.name == "ui build (sample board)")))
  raise "the notice it looks for is the one ios.yml'"'"'s route writes" unless s["run"].include?("UI JOBS SKIPPED, NOT TESTED ON THIS PUSH") && ios["jobs"]["route"]["steps"].any? { |x| x["id"] == "ui" && x["run"].include?(%q(why="UI JOBS SKIPPED, NOT TESTED ON THIS PUSH)) && x["run"].include?(%q(echo "::notice::$why")) }
  File.write(ARGV[2], s["run"])
' "$WF" "$IOS" "$T/start.sh" 2>"$T/rb.err"; then
  fail "ios-ui-label.yml wiring: $(head -2 "$T/rb.err")"; echo "$fails failed"; exit 1
else
  pass "wiring (parsed): starts only on a label, same paths as ios.yml, its own group and job name, three conditions, actions write on the job alone"
fi

# A stub gh. GET answers from a file through the step's own --jq filter; "<file>.<n>" answers the n-th call to that
# address, so an answer can change between calls. No file is a failed call. POST is appended to $STUB/posted, and
# fails when "$STUB/<last word of the address>-fails" exists. Every call is logged.
mkdir -p "$T/bin" "$T/cwd" "$T/stub"; S="$T/stub"
cat > "$T/bin/gh" <<'STUB'
#!/bin/bash
printf '%s\n' "$*" >> "$STUB/calls"
[ "$1" = api ] && [ "$2" = -X ] || exit 2
addr="$4"
if [ "$3" = POST ]; then printf '%s\n' "$addr" >> "$STUB/posted"; [ -e "$STUB/${addr##*/}-fails" ] && exit 1; case "${addr##*/}" in rerun|rerun-failed-jobs) : > "$STUB/again" ;; esac; exit 0; fi
case "$addr" in
  repos/owner/kosmos/check-runs/900/annotations) f=ann ;;
  repos/owner/kosmos/actions/workflows/ios.yml/runs) f=runs ;;
  repos/owner/kosmos/actions/runs/501/jobs) f=jobs ;;
  repos/owner/kosmos/actions/runs/501) f=run ;;
  repos/owner/kosmos/pulls/41) f=pull ;;
  *) f=none ;;
esac
n=$(cat "$STUB/$f.count" 2>/dev/null || echo 0); n=$((n + 1)); echo "$n" > "$STUB/$f.count"
file="$STUB/$f.json"; [ -f "$file.$n" ] && file="$file.$n"
if [ -e "$STUB/again" ]; then   # once the run has been started again, only the "-again" answers, call by call
  m=$(cat "$STUB/$f-again.count" 2>/dev/null || echo 0); m=$((m + 1)); echo "$m" > "$STUB/$f-again.count"
  file="$STUB/$f-again.json"; [ -f "$file.$m" ] && file="$file.$m"
fi
filter=.; while [ $# -gt 0 ]; do [ "$1" = --jq ] && filter="$2"; shift; done
# The run's attempt number is asked for at the same address as its status; before the run is started again it is
# answered from a file of its own, so the call-by-call status answers keep their order.
case "$f:$filter" in run:*run_attempt*) [ -e "$STUB/again" ] || file="$STUB/attempt.json" ;; esac
[ -f "$file" ] || { echo '{"message":"Not Found","status":"404"}'; exit 1; }
jq -r "$filter" "$file"
STUB
chmod +x "$T/bin/gh"
HEAD=bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb; OTHER=cccccccccccccccccccccccccccccccccccccccc
world0() { rm -f "$S"/*.json "$S"/*.json.* "$S"/*.count "$S"/*-fails "$S/posted" "$S/calls" "$S/again" "$S"/*.tmp "$S"/*-again.count; : > "$S/calls"; : > "$T/summary"; head_is "$HEAD"; }
world() { world0; echo '{"id":501,"run_attempt":1}' > "$S/attempt.json"; }   # the attempt before any start
run_is() { printf '{"workflow_runs":[{"id":501,"status":"%s","head_sha":"%s"}]}\n' "$1" "${2:-$HEAD}" > "$S/runs.json"; }   # <status> [head]
uibuild() { # <UI build word> [file suffix] [route word]: the jobs as GitHub lists them. Route ended green unless said.
  # Before route ends GitHub lists the UI build as queued whether or not it will run; "absent" lists no UI build.
  local f="$S/jobs.json${2:+.$2}" r="${3:-success}" rj uj
  case "$r" in queued|in_progress) rj="{\"name\":\"route\",\"id\":900,\"status\":\"$r\",\"conclusion\":null}" ;; *) rj="{\"name\":\"route\",\"id\":900,\"status\":\"completed\",\"conclusion\":\"$r\"}" ;; esac
  case "$1" in
    absent) uj='' ;;
    queued|in_progress) uj=",{\"name\":\"ui build (sample board)\",\"status\":\"$1\",\"conclusion\":null}" ;;
    *) uj=",{\"name\":\"ui build (sample board) x\",\"status\":\"completed\",\"conclusion\":\"success\"},{\"name\":\"ui build (sample board)\",\"status\":\"completed\",\"conclusion\":\"$1\"}" ;;
  esac
  printf '{"jobs":[{"name":"route x","id":7,"status":"completed","conclusion":"success"},%s%s]}\n' "$rj" "$uj" > "$f"
}
ann() { # <file suffix or ""> <yes|no|other>: route's annotations; "yes" holds its notice that the UI jobs are skipped
  local f="$S/ann${1:+-$1}.json"
  case "$2" in
    yes) echo '[{"annotation_level":"warning","message":"x"},{"annotation_level":"notice","message":"UI JOBS SKIPPED, NOT TESTED ON THIS PUSH: an earlier run on this pull request finished"}]' > "$f" ;;
    other) echo '[{"annotation_level":"notice","message":"the pull request carries ui-ready now"}]' > "$f" ;;
    *) echo '[]' > "$f" ;;
  esac
}
again() { # <attempt> <UI build word> [route word] [the attempt the jobs belong to] [answer number]: GitHub once the run has been started again
  printf '{"id":501,"status":"in_progress","run_attempt":%s}\n' "$1" > "$S/run-again.json"
  uibuild "$2" tmp "${3:-success}"
  jq -c --argjson a "${4:-$1}" '.jobs |= map(. + {run_attempt: $a})' "$S/jobs.json.tmp" > "$S/jobs-again.json${5:+.$5}"
}
head_is() { local n=0 h; for h in "$@"; do n=$((n + 1)); printf '{"number":41,"state":"open","head":{"sha":"%s"}}\n' "$h" > "$S/pull.json.$n"; done; printf '{"number":41,"state":"open","head":{"sha":"%s"}}\n' "$h" > "$S/pull.json"; }   # the pull request's head, call by call
status_then() { local n=0 s; for s in "$@"; do n=$((n + 1)); printf '{"id":501,"status":"%s","run_attempt":1}\n' "$s" > "$S/run.json.$n"; done; }   # the run's status, call by call
start() { # [head] -> exit code; log in $T/log
  (cd "$T/cwd" && STUB="$S" HEAD_SHA="${1-$HEAD}" PR_NUMBER="${PRN-41}" WAIT_TRIES="${WT-5}" SETTLE_TRIES=2 NONE_TRIES=2 WAIT_SLEEP=0 GITHUB_REPOSITORY=owner/kosmos GH_TOKEN=x GITHUB_STEP_SUMMARY="$T/summary" \
    PATH="$T/bin:/usr/bin:/bin" bash --noprofile --norc -eo pipefail "$T/start.sh" > "$T/log" 2>&1); echo $?
}
posted() { [ -f "$S/posted" ] || return 0; tr '\n' ' ' < "$S/posted" | sed 's/ $//'; }
CANCEL=repos/owner/kosmos/actions/runs/501/cancel; RERUN=repos/owner/kosmos/actions/runs/501/rerun
RERUNFAILED=repos/owner/kosmos/actions/runs/501/rerun-failed-jobs
tests_are() { # <one word per UI test job, or "none"> [file suffix, or "again" for the jobs once the run is started again]
  local f="$S/jobs.json${2:+.$2}" names='["ui tests (sample board) 1/2","ui tests (sample board) 2/2","uikit list (sample board) 1/2","uikit list (sample board) 2/2"]'
  [ "${2:-}" != again ] || f="$S/jobs-again.json"
  [ "$1" != none ] || return 0
  jq -c --argjson names "$names" --arg words "$1" '($words | split(" ")) as $w | .jobs += [range(0; $w | length) as $i | {name: $names[$i]} + (if ($w[$i] == "queued" or $w[$i] == "in_progress") then {status: $w[$i], conclusion: null} else {status: "completed", conclusion: $w[$i]} end)]' "$f" > "$f.new" && mv "$f.new" "$f"
}
is() { # <label> <want exit> <want posted> [words the log must hold]
  local got; got="$(start)"
  if [ "$got" = "$2" ] && [ "$(posted)" = "$3" ] && { [ -z "${4:-}" ] || grep -q -- "$4" "$T/log"; }; then pass "$1"
  else fail "$1: exit $got (wanted $2), posted '$(posted)' (wanted '$3'); log: $(cat "$T/log")"; fi
}

world; run_is completed; uibuild skipped
is "the head's run ended with its UI build skipped: it is started again, nothing is stopped" 0 "$RERUN" "^started: the ios run for this head (501) was asked to run again"
grep -q -- '-f event=pull_request -f head_sha='"$HEAD"' ' "$S/calls" && pass "it asks for ios.yml's pull_request runs on exactly this head" || fail "it asked otherwise: $(cat "$S/calls")"
grep -q -- '-f filter=latest ' "$S/calls" && pass "it reads the run's LATEST attempt's jobs" || fail "it read other jobs: $(cat "$S/calls")"
grep -q '^started: ' "$T/summary" 2>/dev/null && pass "what it did is in the run's summary too" || fail "nothing in the summary"

world; run_is in_progress; uibuild skipped; status_then in_progress completed
is "the head's run is still going with its UI build skipped: stopped, waited for, then started again" 0 "$CANCEL $RERUN" "^started: "

world; run_is in_progress; uibuild skipped; status_then in_progress in_progress in_progress in_progress in_progress in_progress
is "a run asked to stop that does not end in time: NOT started again, red, and it says what to do by hand" 1 "$CANCEL" "^::error::UI JOBS NOT STARTED: .* had not ended in time. By hand: "

world; run_is in_progress; uibuild skipped; status_then completed; : > "$S/cancel-fails"
is "the stop is refused because the run just ended: the wait decides, and it is started again" 0 "$CANCEL $RERUN" "^started: "

for w in failure queued in_progress; do
  world; run_is "$([ "$w" = queued ] || [ "$w" = in_progress ] && echo in_progress || echo completed)"; uibuild "$w"
  is "the head's run has its UI build already ($w): nothing is stopped or started, and the job is green" 0 "" "^nothing to start: .*($w)"
done

# A green UI build says only that the tests could start: the UI test jobs are read (kosmos#9889, 2026-12-08: three
# runs stopped after a green build, and this job said "nothing to start" for each).
world; run_is completed; uibuild success; tests_are "success success success success"
is "a green UI build whose four test jobs ran green: nothing is started, and the job is green" 0 "" "^nothing to start: .*(UI build success, UI tests ran)"
world; run_is completed; uibuild success; tests_are "success failure success success"
is "a green UI build with a test job that ran RED: a real verdict, nothing is started" 0 "" "^nothing to start: .*UI tests ran)"
world; run_is in_progress; uibuild success; tests_are "queued in_progress success queued"
is "a green UI build whose test jobs are queued or running: nothing is started" 0 "" "^nothing to start: .*UI tests going)"
# A job still listed beside cancelled ones is a run in the middle of being stopped: waited for, never "being tested".
# (Jobs call 1 is the UI build, call 2 the first read of the tests, call 3 the read after the first wait.)
world; run_is in_progress; uibuild success; tests_are "cancelled in_progress cancelled cancelled"; uibuild success 3; tests_are "cancelled cancelled cancelled cancelled" 3; status_then completed; again 2 success; tests_are "queued queued queued queued" again
is "the label lands while a run is being stopped (one test job still listed running beside cancelled ones): waited for, then the stopped jobs are run again" 0 "$RERUNFAILED" "^started: the stopped UI test jobs"
world; run_is in_progress; uibuild success; tests_are "cancelled in_progress cancelled cancelled"; status_then in_progress in_progress in_progress in_progress in_progress in_progress in_progress
is "a run being stopped whose last test job never ends in time: red, never 'nothing to start'" 1 "" "^::error::UI JOBS NOT STARTED: .* has a UI test job still going beside cancelled ones"
grep -q 'nothing to start' "$T/log" && fail "it said nothing to start for a run being stopped: $(cat "$T/log")" || pass "and it does not say nothing to start"
world; run_is completed; uibuild success; tests_are "cancelled queued cancelled cancelled"
is "a FINISHED run listing a test job queued beside cancelled ones is not a list to act on: red" 1 "" "^::error::UI JOBS NOT STARTED: the jobs of the ios run .* could not be read"
for w in waiting pending requested; do
  world; run_is in_progress; uibuild success; tests_are "success success success success"; jq -c --arg w "$w" '(.jobs[] | select(.name == "uikit list (sample board) 2/2")) |= (.status = $w | .conclusion = null)' "$S/jobs.json" > "$S/jobs.json.new" && mv "$S/jobs.json.new" "$S/jobs.json"
  is "a test job listed as $w is going: nothing is started" 0 "" "^nothing to start: .*UI tests going)"
done
# The jobs address is read once for the UI build, then for the tests: call 2 is the first read of the tests.
world; run_is in_progress; uibuild success; uibuild success 2; uibuild success 3; tests_are "queued queued queued queued" 3; status_then in_progress in_progress
is "the everyday window: the UI build just went green and no test job is listed yet, then they are: waited for, nothing is started" 0 "" "^nothing to start: .*UI tests going)"
[ "$(cat "$S/jobs.count")" = 3 ] && pass "and the tests were read twice (once with none listed), so the wait was taken" || fail "the jobs were read $(cat "$S/jobs.count") times, not 3: the wait was not taken"
world; run_is in_progress; uibuild success; status_then in_progress in_progress in_progress in_progress in_progress in_progress in_progress
is "no test job is ever listed and the run does not end in time: red, nothing started" 1 "" "^::error::UI JOBS NOT STARTED: .* the run had not ended in time"
world; run_is completed; uibuild success; tests_are "success timed_out success success"
is "a test job with a conclusion this does not know (timed_out): never read as tested; red, nothing started" 1 "" "^::error::UI JOBS NOT STARTED: a UI test job .* ended in a way this job does not know"
world; run_is completed; uibuild success; tests_are "success queued success success"
is "a FINISHED run that lists a test job still queued is not a list to act on: red, never green" 1 "" "^::error::UI JOBS NOT STARTED: the jobs of the ios run .* could not be read"
world; run_is completed; uibuild success; tests_are "failure skipped skipped skipped"
is "a test job that ran RED beside skipped ones (nothing cancelled): a verdict, nothing is started" 0 "" "^nothing to start: .*UI tests ran)"
world; run_is completed; uibuild success; uibuild success 2; echo 'not json' > "$S/jobs.json.2"
is "the test jobs cannot be read (the second read of the jobs fails): red, nothing started" 1 "" "^::error::UI JOBS NOT STARTED: the jobs of the ios run .* could not be read"

# Stopped (cancelled) test jobs: only they are run again, and "started" needs one of them SEEN queued or running.
world; run_is completed; uibuild success; tests_are "cancelled cancelled cancelled cancelled"; again 2 success; tests_are "queued queued queued queued" again
is "THE CASE SEEN: a green UI build, all four test jobs cancelled: the stopped jobs are run again, not the whole run" 0 "$RERUNFAILED" "^started: the stopped UI test jobs of the ios run for this head (501) run again (attempt 2)"
grep -q '^started: ' "$T/summary" 2>/dev/null && pass "and that is in the run's summary" || fail "nothing in the summary"
world; run_is completed; uibuild success; tests_are "success cancelled success success"; again 2 success; tests_are "success in_progress success success" again
is "one test job cancelled beside three green: the stopped one is run again" 0 "$RERUNFAILED" "^started: the stopped UI test jobs"
world; run_is completed; uibuild success; tests_are "failure cancelled skipped success"; again 2 success; tests_are "queued queued queued success" again
is "a red, a cancelled, a skipped and a green test job: the stopped ones are run again (the red one with them)" 0 "$RERUNFAILED" "^started: the stopped UI test jobs"
world; run_is completed; uibuild success; tests_are "cancelled cancelled cancelled cancelled"; again 2 success; tests_are "cancelled cancelled cancelled cancelled" again
is "a new attempt is made but NO test job of it is seen queued or running: red, never 'started'" 1 "$RERUNFAILED" "^::error::UI JOBS NOT STARTED: the stopped UI test jobs .* were not seen to start. By hand: .*Re-run all jobs"
grep -q '^started: ' "$T/log" && fail "it said started for jobs it did not see start: $(cat "$T/log")" || pass "and it does not say started"
world; run_is completed; uibuild success; tests_are "cancelled cancelled cancelled cancelled"; again 2 success
is "a new attempt that lists no test job at all: red, never 'started'" 1 "$RERUNFAILED" "^::error::UI JOBS NOT STARTED: the stopped UI test jobs .* were not seen to start"
world; run_is completed; uibuild success; tests_are "cancelled cancelled cancelled cancelled"; : > "$S/rerun-failed-jobs-fails"
is "the start of the stopped test jobs is refused: red, and it says what to press by hand" 1 "$RERUNFAILED" "^::error::UI JOBS NOT STARTED: the stopped UI test jobs .* could not be started again. By hand: .*Re-run failed jobs"
world; run_is completed; uibuild success; tests_are "cancelled cancelled cancelled cancelled"; head_is "$OTHER"
is "stopped test jobs, but the pull request's head has moved on: nothing is started" 0 "" "^nothing to start: the pull request's head has moved on"
world; run_is completed; uibuild success; tests_are "cancelled cancelled cancelled cancelled"; printf '{"number":41,"state":"closed","head":{"sha":"%s"}}\n' "$HEAD" > "$S/pull.json"; rm -f "$S"/pull.json.*
is "stopped test jobs on a pull request that is not open: nothing is started" 0 "" "^nothing to start: the pull request is not open"
world; run_is completed; uibuild success; tests_are "cancelled cancelled cancelled cancelled"; again 1 success; tests_are "queued queued queued queued" again
is "the stopped jobs were asked for and test jobs are listed queued, but the attempt number has NOT moved: red, never 'started' (only a NEW attempt's jobs count)" 1 "$RERUNFAILED" "^::error::UI JOBS NOT STARTED: the stopped UI test jobs .* were not seen to start"
grep -q '^started: ' "$T/log" && fail "it said started on the old attempt's number: $(cat "$T/log")" || pass "and it does not say started"
world; run_is completed; uibuild success; tests_are "cancelled cancelled cancelled cancelled"; again 2 success; tests_are "queued cancelled cancelled cancelled" again
is "a new attempt that lists one test job queued beside others still cancelled: not yet 'going'; red at the end of the wait, never 'started'" 1 "$RERUNFAILED" "^::error::UI JOBS NOT STARTED: the stopped UI test jobs .* were not seen to start"
world; run_is completed; uibuild success; tests_are "cancelled cancelled cancelled cancelled"; rm -f "$S/attempt.json"; again 2 success; tests_are "queued queued queued queued" again
is "the attempt number cannot be read before the start (the call fails): asked for, then red, never 'started'" 1 "$RERUNFAILED" "^::error::UI JOBS NOT STARTED: the stopped UI test jobs .* were not seen to start"
world; run_is in_progress; uibuild success; tests_are "cancelled cancelled cancelled cancelled"; status_then in_progress completed; again 2 success; tests_are "queued queued queued queued" again
is "a run still being stopped (tests already cancelled): waited for, then the stopped jobs are run again, with no second stop" 0 "$RERUNFAILED" "^started: the stopped UI test jobs"
world; run_is in_progress; uibuild success; tests_are "cancelled cancelled cancelled cancelled"; status_then in_progress in_progress in_progress in_progress in_progress in_progress in_progress
is "a run being stopped that does not end in time: red, nothing started" 1 "" "^::error::UI JOBS NOT STARTED: .* the run had not ended in time"

# Test jobs that were never made (skipped, or not listed) under a green UI build: "Re-run failed jobs" is not known to
# make them, so they take the whole "Re-run all jobs" path, which looks at the UI build of the new attempt.
world; run_is completed; uibuild success; tests_are "skipped skipped skipped skipped"; again 2 in_progress
is "four test jobs skipped under a green UI build (the run was stopped before they began): the WHOLE run is started again" 0 "$RERUN" "^started: the ios run for this head (501) runs again (attempt 2), and its route took the UI jobs"
world; run_is completed; uibuild success; again 2 in_progress
is "a finished run with a green UI build that lists NO test job: never green on that; the whole run is started again" 0 "$RERUN" "^started: the ios run for this head (501) runs again (attempt 2)"
# GitHub lists a matrix job that was never made under its name as written, the matrix part not filled in, and as
# cancelled (measured on runs stopped before their UI build ended; a net under a green one). "Re-run failed jobs" is not known to make it: the whole run.
world; run_is completed; uibuild success; jq -c '.jobs += [{name: "ui tests (sample board) ${{ matrix.shard }}", status: "completed", conclusion: "cancelled"}, {name: "uikit list (sample board) ${{ matrix.shard }}", status: "completed", conclusion: "cancelled"}]' "$S/jobs.json" > "$S/jobs.json.new" && mv "$S/jobs.json.new" "$S/jobs.json"; again 2 in_progress
is "test jobs listed under their unfilled matrix name (never made), though cancelled: the WHOLE run is started again, not the failed jobs" 0 "$RERUN" "^started: the ios run for this head (501) runs again (attempt 2)"
world; run_is in_progress; uibuild success; status_then in_progress completed; again 2 in_progress
is "no test job listed on a run that then ends: waited for, then the whole run is started again, with no stop" 0 "$RERUN" "^started: the ios run for this head (501) runs again (attempt 2)"

# CONTROL: the step as it was (it never read the test jobs) says "nothing to start" for the case seen, so the case above can fail.
sed -e 's/^\( *\)tests=\$(teststate) || tests=.*$/\1tests=ran/' "$T/start.sh" > "$T/start-old.sh"
world; run_is completed; uibuild success; tests_are "cancelled cancelled cancelled cancelled"; again 2 success; tests_are "queued queued queued queued" again
old="$( (cd "$T/cwd" && STUB="$S" HEAD_SHA="$HEAD" PR_NUMBER=41 WAIT_TRIES=5 SETTLE_TRIES=2 NONE_TRIES=2 WAIT_SLEEP=0 GITHUB_REPOSITORY=owner/kosmos GH_TOKEN=x GITHUB_STEP_SUMMARY="$T/summary" PATH="$T/bin:/usr/bin:/bin" bash --noprofile --norc -eo pipefail "$T/start-old.sh" 2>&1); echo "rc=$?")"
case "$old" in *"nothing to start"*"rc=0") [ -z "$(posted)" ] && pass "CONTROL: with the test jobs not read, the case seen ends green having started nothing, so that case can fail" || fail "CONTROL: the unread step posted: $(posted)" ;; *) fail "CONTROL: the step without the read did not say nothing to start: $old" ;; esac
[ "$(grep -c '^ *tests=ran$' "$T/start-old.sh")" = 3 ] && ! grep -q 'tests=\$(teststate)' "$T/start-old.sh" && pass "CONTROL premise: every read was taken out of the copy" || fail "CONTROL premise: the sed did not take out the three reads, so the control ran the real step"

world; run_is completed; uibuild cancelled
is "a UI build that was cancelled tested nothing: started again" 0 "$RERUN" "^started: "

world; run_is completed; uibuild absent
is "a finished run that lists no UI build at all: started again" 0 "$RERUN" "^started: "

# Before route has ended the UI build is listed as queued whether or not it will run: nothing is read from it then.
world; run_is in_progress; uibuild queued 1 in_progress; uibuild skipped 2; status_then in_progress in_progress completed
is "route still going, UI build listed queued: waited for; route then skips the UI build: stopped and started again" 0 "$CANCEL $RERUN" "^started: "
world; run_is in_progress; uibuild in_progress ""; uibuild queued 1 queued; uibuild queued 2 in_progress; status_then in_progress in_progress
is "route still going, then ended with the UI build running: nothing to start" 0 "" "^nothing to start: .*(in_progress)"
# Route has just ended: GitHub may not have marked the UI build skipped yet, so "queued" is asked about again.
world; run_is in_progress; uibuild skipped ""; uibuild queued 1; status_then in_progress completed
is "route just ended and the UI build is still listed queued; a moment later it is skipped: stopped and started again" 0 "$CANCEL $RERUN" "^started: "
world; run_is in_progress; uibuild skipped ""; uibuild queued 1 in_progress; uibuild queued 2; status_then in_progress in_progress completed
WT=1 is "route ends on the LAST read the wait allows, UI build still queued: the settle reads are made all the same; it is then skipped: stopped and started again" 0 "$CANCEL $RERUN" "^started: "
world; run_is in_progress; uibuild queued ""
is "route ended and the UI build stays queued (waiting for a Mac): nothing to start" 0 "" "^nothing to start: .*(queued)"
[ "$(cat "$S/jobs.count")" = 3 ] && pass "and it was asked about twice more before that was believed" || fail "the jobs were read $(cat "$S/jobs.count") times, wanted 3"
world; run_is in_progress; uibuild absent ""
is "route ended, the run still going, and no UI build is ever listed: red, nothing stopped or started" 1 "" "^::error::UI JOBS NOT STARTED: .* has not said in time"
world; run_is completed; echo '{"jobs":[]}' > "$S/jobs.json"
is "a finished run whose jobs come back as an empty list is NOT run again whole: red" 1 "" "^::error::UI JOBS NOT STARTED: the jobs of the ios run"
world; run_is in_progress; uibuild queued "" in_progress; status_then in_progress in_progress in_progress in_progress in_progress
is "a run whose route never ends in time: red, nothing stopped or started (a queued UI build is not taken for a UI run)" 1 "" "^::error::UI JOBS NOT STARTED: .* has not said in time"
world; run_is in_progress; uibuild absent 1 queued; uibuild skipped 2; status_then in_progress completed
is "a run that lists no UI build yet is waited for the same way" 0 "$CANCEL $RERUN" "^started: "
world; run_is in_progress; uibuild queued "" failure
is "route FAILED, so the UI build runs (ios.yml tests when unsure): nothing to start" 0 "" "^nothing to start: "

# Still the head? A run started again joins ios.yml's group, and would cancel a newer push's run.
world; run_is completed; uibuild skipped; head_is "$OTHER"
is "the pull request's head has moved on: nothing is started, green, and it says the newer push sees the label" 0 "" "^nothing to start: the pull request's head has moved on"
world; run_is in_progress; uibuild skipped; status_then in_progress completed; head_is "$HEAD" "$OTHER"
is "the head moves while the stopped run is waited for: stopped, but NOT started again" 0 "$CANCEL" "^nothing to start: the pull request's head has moved on"
world; run_is completed; uibuild skipped; printf '{"number":41,"state":"closed","head":{"sha":"%s"}}\n' "$HEAD" > "$S/pull.json"; rm -f "$S/pull.json.1"
is "the pull request is closed or merged: nothing is started, green" 0 "" "^nothing to start: the pull request is not open"
world; run_is completed; uibuild in_progress
is "a FINISHED run that lists its UI build as still going is not a list to act on: red" 1 "" "^::error::UI JOBS NOT STARTED: the jobs of the ios run"
world; run_is completed; uibuild skipped "" in_progress
is "a finished run whose route is listed as still going, UI build skipped: the run has ended, so it is started again" 0 "$RERUN" "^started: "
world; run_is completed; uibuild skipped; rm -f "$S"/pull.json "$S"/pull.json.1
is "the pull request's head cannot be read: red, nothing stopped or started" 1 "" "^::error::UI JOBS NOT STARTED: the pull request's head could not be read"
grep -q -- '-X GET repos/owner/kosmos/pulls/41 ' "$S/calls" && pass "the head is asked for this pull request" || fail "the head was not asked for: $(cat "$S/calls")"

# After the start: did the run started again TAKE the UI jobs?
world; run_is completed; uibuild skipped; again 2 in_progress; ann again no
is "the run started again has its UI build going: green, and it says its route took them" 0 "$RERUN" "^started: the ios run for this head (501) runs again (attempt 2), and its route took the UI jobs"
world; run_is completed; uibuild skipped; again 2 skipped
is "the run started again SKIPS its UI jobs again (a run from before the live label read, or the label taken off): RED, push" 1 "$RERUN" "^::error::UI JOBS STILL NOT TESTED: .*Push an empty commit"
world; run_is completed; uibuild skipped; again 2 queued; ann again yes
is "the run started again lists its UI build queued but its route SAID it skips: RED" 1 "$RERUN" "^::error::UI JOBS STILL NOT TESTED: "
world; run_is completed; uibuild skipped; again 2 queued; ann again no
is "the run started again lists its UI build queued and stays so: NOT taken for a UI run; a warning, no verdict" 0 "$RERUN" "^started: .*not seen in time"
grep -q ', and its route took the UI jobs' "$T/log" && fail "a queued UI build was called taken: $(cat "$T/log")" || pass "and it never says its route took them"
world; run_is completed; uibuild skipped; again 2 queued
is "the same with route's notices unreadable" 0 "$RERUN" "^::warning::.*not seen in time"
world; run_is completed; uibuild skipped; again 2 skipped; again 2 queued "" "" 1; ann again no
is "queued just after route ends, then marked skipped: RED (the first read is not believed)" 1 "$RERUN" "^::error::UI JOBS STILL NOT TESTED: "
world; run_is completed; uibuild skipped; again 2 success; again 2 queued "" "" 1; ann again other
is "queued, another notice on route, then the UI build runs: green" 0 "$RERUN" "^started: .*its route took the UI jobs"
world; run_is completed; uibuild skipped; again 2 absent; ann again no
is "the run started again never lists a UI build: a warning, no verdict" 0 "$RERUN" "^::warning::.*not seen in time"
world; run_is completed; uibuild skipped; again 2 skipped cancelled
is "the run started again was itself stopped (a newer push): its skipped UI build is no answer; a warning, not red" 0 "$RERUN" "^::warning::.*not seen in time"
world; run_is completed; uibuild skipped; again 2 cancelled
is "a UI build stopped in the run started again: no verdict" 0 "$RERUN" "^::warning::.*not seen in time"
world; run_is completed; uibuild skipped; again 2 skipped success 1
is "the run says attempt 2 but the jobs listed are still attempt 1's: the OLD skipped job is not read as the new one's" 0 "$RERUN" "^::warning::.*not seen in time"
world; run_is completed; uibuild skipped; again 1 skipped
is "the attempt has not moved on yet: a warning, not red" 0 "$RERUN" "^::warning::.*not seen in time"
world; run_is completed; uibuild skipped; again 2 in_progress in_progress
is "the run started again never gets its route done in time: a warning, green, and it says to look" 0 "$RERUN" "^started: .*not seen in time"
world; run_is completed; uibuild skipped; rm -f "$S/attempt.json"; again 2 skipped
is "the attempt before the start could not be read: nothing to compare with, so a warning and no verdict" 0 "$RERUN" "^::warning::.*not seen in time"

# Route's own notice settles a UI build still listed queued, however long GitHub takes to mark it.
world; run_is in_progress; uibuild queued ""; ann "" yes; status_then completed
is "route ended, the UI build stays queued, and route SAID it skips: stopped and started again at once" 0 "$CANCEL $RERUN" "^started: "
[ "$(cat "$S/jobs.count")" = 1 ] && pass "and the jobs were not asked about again first" || fail "the jobs were read $(cat "$S/jobs.count") times, wanted 1"
world; run_is in_progress; uibuild queued ""; ann "" other
is "route ended, the UI build stays queued, and route said something else: nothing to start" 0 "" "^nothing to start: .*(queued)"
world; run_is in_progress; uibuild skipped ""; uibuild absent 1; status_then in_progress completed
is "route ended and the UI build is not listed yet; a moment later it is skipped: stopped and started again" 0 "$CANCEL $RERUN" "^started: "

world; echo '{"workflow_runs":[]}' > "$S/runs.json"
is "GitHub lists no ios run for this head: red, with what to do" 1 "" "^::error::UI JOBS NOT STARTED: GitHub lists no ios run for this head"
world; run_is completed "$OTHER"; uibuild skipped
is "a run GitHub lists for ANOTHER head is not this head's: red, nothing started" 1 "" "^::error::UI JOBS NOT STARTED: GitHub lists no ios run for this head"
world
is "the runs cannot be read: red, by hand" 1 "" "^::error::UI JOBS NOT STARTED: the ios run for this head could not be read. By hand: "
world; echo 'not json' > "$S/runs.json"
is "the runs answer oddly: red" 1 "" "^::error::UI JOBS NOT STARTED: "
world; echo '{"workflow_runs":[{"id":"5x1","status":"completed","head_sha":"'"$HEAD"'"}]}' > "$S/runs.json"
is "a run id that is not a number: red" 1 "" "^::error::UI JOBS NOT STARTED: the ios run for this head could not be read"
grep -q 'runs/5x1' "$S/calls" && fail "an odd run id reached an address: $(cat "$S/calls")" || pass "and it is never put in an address"
world; run_is completed; uibuild skipped; echo '{"workflow_runs":[]}' > "$S/runs.json.1"
is "the head's run is not listed at first (a label seconds after a push), then is: started" 0 "$RERUN" "^started: "
world; run_is completed
is "the run's jobs cannot be read: red, nothing started (never a blind start)" 1 "" "^::error::UI JOBS NOT STARTED: the jobs of the ios run"
world; run_is completed; uibuild skipped; : > "$S/rerun-fails"
is "the start is refused: red, and it says so (never green for a start it did not make)" 1 "$RERUN" "^::error::UI JOBS NOT STARTED: .* could not be started again. By hand: "

world; run_is completed; uibuild skipped
got="$(start "")"; [ "$got" = 1 ] && [ ! -s "$S/calls" ] && pass "no head on the event: red, and GitHub is asked nothing" || fail "no head: exit $got, calls: $(cat "$S/calls")"
got="$(start "bbbb")"; [ "$got" = 1 ] && [ ! -s "$S/calls" ] && pass "a head that is not 40 hex characters: red, and GitHub is asked nothing" || fail "short head: exit $got, calls: $(cat "$S/calls")"
got="$(start "${HEAD%b}/")"; [ "$got" = 1 ] && [ ! -s "$S/calls" ] && pass "a head with another character in it: red, and GitHub is asked nothing" || fail "odd head: exit $got, calls: $(cat "$S/calls")"
got="$(PRN="" start)"; [ "$got" = 1 ] && [ ! -s "$S/calls" ] && pass "no pull request number: red, and GitHub is asked nothing" || fail "no number: exit $got, calls: $(cat "$S/calls")"
got="$(PRN="41/x" start)"; [ "$got" = 1 ] && [ ! -s "$S/calls" ] && pass "a number that is not a number: red, and GitHub is asked nothing" || fail "odd number: exit $got, calls: $(cat "$S/calls")"

[ "$fails" = 0 ] && { echo "all passed"; exit 0; }
echo "$fails failed"; exit 1
