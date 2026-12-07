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
  raise "it may stop and start runs, and nothing more" unless j["permissions"] == { "contents" => "read", "actions" => "write", "pull-requests" => "read" }
  raise "a Linux job with a short limit" unless j["runs-on"] == "ubuntu-latest" && j["timeout-minutes"] == 15
  raise "one step" unless j["steps"].size == 1
  s = j["steps"][0]
  raise "the step never pastes a value into its script" if s["run"].include?("${{")
  raise "bash, and a failure is a red job (no continue-on-error)" unless s["shell"] == "bash" && !s.key?("continue-on-error") && !j.key?("continue-on-error")
  raise "the head comes from the event" unless s["env"]["HEAD_SHA"] == "${{ github.event.pull_request.head.sha }}"
  raise "so does the pull request number" unless s["env"]["PR_NUMBER"] == "${{ github.event.pull_request.number }}"
  raise "route is found by its real name" unless (ios["jobs"]["route"]["name"] || "route") == "route" && s["run"].include?(%q(select(.name == "route")))
  raise "the job it looks for is ios.yml'"'"'s UI build, by its real name" unless ios["jobs"]["uibuild"]["name"] == "ui build (sample board)" && s["run"].include?(%q(select(.name == "ui build (sample board)")))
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
if [ "$3" = POST ]; then printf '%s\n' "$addr" >> "$STUB/posted"; [ -e "$STUB/${addr##*/}-fails" ] && exit 1; exit 0; fi
case "$addr" in
  repos/owner/kosmos/actions/workflows/ios.yml/runs) f=runs ;;
  repos/owner/kosmos/actions/runs/501/jobs) f=jobs ;;
  repos/owner/kosmos/actions/runs/501) f=run ;;
  repos/owner/kosmos/pulls/41) f=pull ;;
  *) f=none ;;
esac
n=$(cat "$STUB/$f.count" 2>/dev/null || echo 0); n=$((n + 1)); echo "$n" > "$STUB/$f.count"
file="$STUB/$f.json"; [ -f "$file.$n" ] && file="$file.$n"
filter=.; while [ $# -gt 0 ]; do [ "$1" = --jq ] && filter="$2"; shift; done
[ -f "$file" ] || { echo '{"message":"Not Found","status":"404"}'; exit 1; }
jq -r "$filter" "$file"
STUB
chmod +x "$T/bin/gh"
HEAD=bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb; OTHER=cccccccccccccccccccccccccccccccccccccccc
world() { rm -f "$S"/*.json "$S"/*.json.* "$S"/*.count "$S"/*-fails "$S/posted" "$S/calls"; : > "$S/calls"; : > "$T/summary"; head_is "$HEAD"; }
run_is() { printf '{"workflow_runs":[{"id":501,"status":"%s","head_sha":"%s"}]}\n' "$1" "${2:-$HEAD}" > "$S/runs.json"; }   # <status> [head]
uibuild() { # <UI build word> [file suffix] [route word]: the jobs as GitHub lists them. Route ended green unless said.
  # Before route ends GitHub lists the UI build as queued whether or not it will run; "absent" lists no UI build.
  local f="$S/jobs.json${2:+.$2}" r="${3:-success}" rj uj
  case "$r" in queued|in_progress) rj="{\"name\":\"route\",\"status\":\"$r\",\"conclusion\":null}" ;; *) rj="{\"name\":\"route\",\"status\":\"completed\",\"conclusion\":\"$r\"}" ;; esac
  case "$1" in
    absent) uj='' ;;
    queued|in_progress) uj=",{\"name\":\"ui build (sample board)\",\"status\":\"$1\",\"conclusion\":null}" ;;
    *) uj=",{\"name\":\"ui build (sample board) x\",\"status\":\"completed\",\"conclusion\":\"success\"},{\"name\":\"ui build (sample board)\",\"status\":\"completed\",\"conclusion\":\"$1\"}" ;;
  esac
  printf '{"jobs":[{"name":"route x","status":"completed","conclusion":"success"},%s%s]}\n' "$rj" "$uj" > "$f"
}
head_is() { local n=0 h; for h in "$@"; do n=$((n + 1)); printf '{"number":41,"state":"open","head":{"sha":"%s"}}\n' "$h" > "$S/pull.json.$n"; done; printf '{"number":41,"state":"open","head":{"sha":"%s"}}\n' "$h" > "$S/pull.json"; }   # the pull request's head, call by call
status_then() { local n=0 s; for s in "$@"; do n=$((n + 1)); printf '{"id":501,"status":"%s"}\n' "$s" > "$S/run.json.$n"; done; }   # the run's status, call by call
start() { # [head] -> exit code; log in $T/log
  (cd "$T/cwd" && STUB="$S" HEAD_SHA="${1-$HEAD}" PR_NUMBER="${PRN-41}" WAIT_TRIES="${WT-5}" SETTLE_TRIES=2 NONE_TRIES=2 WAIT_SLEEP=0 GITHUB_REPOSITORY=owner/kosmos GH_TOKEN=x GITHUB_STEP_SUMMARY="$T/summary" \
    PATH="$T/bin:/usr/bin:/bin" bash --noprofile --norc -eo pipefail "$T/start.sh" > "$T/log" 2>&1); echo $?
}
posted() { [ -f "$S/posted" ] || return 0; tr '\n' ' ' < "$S/posted" | sed 's/ $//'; }
CANCEL=repos/owner/kosmos/actions/runs/501/cancel; RERUN=repos/owner/kosmos/actions/runs/501/rerun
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

for w in success failure queued in_progress; do
  world; run_is "$([ "$w" = queued ] || [ "$w" = in_progress ] && echo in_progress || echo completed)"; uibuild "$w"
  is "the head's run has its UI build already ($w): nothing is stopped or started, and the job is green" 0 "" "^nothing to start: .*($w)"
done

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
