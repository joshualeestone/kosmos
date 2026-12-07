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
  c = wf["concurrency"]
  raise "a group of its own, so it never cancels an ios run" unless c["group"].start_with?("ios-ui-label-") && c["group"] != ios["concurrency"]["group"]
  raise "a second label event waits, it is never cancelled" unless c["cancel-in-progress"] == false
  raise "one job" unless wf["jobs"].keys == ["start"]
  j = wf["jobs"]["start"]
  names = ios["jobs"].map { |k, v| v["name"] || k } + ios["jobs"].keys
  raise "a job name of its own, so its skipped line hides no ios result" if names.include?(j["name"]) || names.include?("start")
  i = j["if"]
  raise "only the label ui-ready" unless i.include?("github.event.label.name == '"'"'ui-ready'"'"'")
  raise "only with the switch on" unless i.include?("vars.KOSMOS_IOS_UI_WHEN_READY == '"'"'on'"'"'")
  raise "only this repo'"'"'s own code" unless i.include?("github.event.pull_request.head.repo.full_name == github.repository")
  raise "the three conditions are all required" unless i.scan("&&").size == 2 && !i.include?("||")
  raise "it may stop and start runs, and nothing more" unless j["permissions"] == { "contents" => "read", "actions" => "write" }
  raise "a Linux job with a short limit" unless j["runs-on"] == "ubuntu-latest" && j["timeout-minutes"] == 10
  raise "one step" unless j["steps"].size == 1
  s = j["steps"][0]
  raise "the step never pastes a value into its script" if s["run"].include?("${{")
  raise "bash, and a failure is a red job (no continue-on-error)" unless s["shell"] == "bash" && !s.key?("continue-on-error") && !j.key?("continue-on-error")
  raise "the head comes from the event" unless s["env"]["HEAD_SHA"] == "${{ github.event.pull_request.head.sha }}"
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
world() { rm -f "$S"/*.json "$S"/*.json.* "$S"/*.count "$S"/*-fails "$S/posted" "$S/calls"; : > "$S/calls"; }
run_is() { printf '{"workflow_runs":[{"id":501,"status":"%s","head_sha":"%s"}]}\n' "$1" "${2:-$HEAD}" > "$S/runs.json"; }   # <status> [head]
uibuild() { # <conclusion or status word> [file suffix]: the UI build job as GitHub lists it; "absent" lists none
  local f="$S/jobs.json${2:+.$2}"
  case "$1" in
    absent) echo '{"jobs":[{"name":"route","status":"in_progress","conclusion":null}]}' > "$f" ;;
    queued|in_progress) printf '{"jobs":[{"name":"ui build (sample board)","status":"%s","conclusion":null}]}\n' "$1" > "$f" ;;
    *) printf '{"jobs":[{"name":"ui build (sample board) x","status":"completed","conclusion":"success"},{"name":"ui build (sample board)","status":"completed","conclusion":"%s"}]}\n' "$1" > "$f" ;;
  esac
}
status_then() { local n=0 s; for s in "$@"; do n=$((n + 1)); printf '{"id":501,"status":"%s"}\n' "$s" > "$S/run.json.$n"; done; }   # the run's status, call by call
start() { # [head] -> exit code; log in $T/log
  (cd "$T/cwd" && STUB="$S" HEAD_SHA="${1-$HEAD}" WAIT_TRIES=3 WAIT_SLEEP=0 GITHUB_REPOSITORY=owner/kosmos GH_TOKEN=x GITHUB_STEP_SUMMARY="$T/summary" \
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
is "the head's run ended with its UI build skipped: it is started again, nothing is stopped" 0 "$RERUN" "^started: the ios run for this head (501) runs again"
grep -q -- '-f event=pull_request -f head_sha='"$HEAD"' ' "$S/calls" && pass "it asks for ios.yml's pull_request runs on exactly this head" || fail "it asked otherwise: $(cat "$S/calls")"
grep -q -- '-f filter=latest ' "$S/calls" && pass "it reads the run's LATEST attempt's jobs" || fail "it read other jobs: $(cat "$S/calls")"
grep -q '^started: ' "$T/summary" 2>/dev/null && pass "what it did is in the run's summary too" || fail "nothing in the summary"

world; run_is in_progress; uibuild skipped; status_then in_progress completed
is "the head's run is still going with its UI build skipped: stopped, waited for, then started again" 0 "$CANCEL $RERUN" "^started: "

world; run_is in_progress; uibuild skipped; status_then in_progress in_progress in_progress in_progress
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

world; run_is in_progress; uibuild absent 1; uibuild skipped 2; status_then in_progress in_progress completed
is "a run whose route has not answered yet is waited for; it then skips the UI build: stopped and started again" 0 "$CANCEL $RERUN" "^started: "

world; run_is in_progress; uibuild absent 1; uibuild queued 2; status_then in_progress
is "a run whose route has not answered yet is waited for; it then takes the UI build: nothing to start" 0 "" "^nothing to start: "

world; run_is in_progress; uibuild absent; status_then in_progress in_progress in_progress
is "a run that never says whether its UI jobs run: red, nothing stopped or started" 1 "" "^::error::UI JOBS NOT STARTED: .* has not said in time"

world; echo '{"workflow_runs":[]}' > "$S/runs.json"
is "GitHub lists no ios run for this head: red, with what to do" 1 "" "^::error::UI JOBS NOT STARTED: GitHub lists no ios run for this head"
world; run_is completed "$OTHER"; uibuild skipped
is "a run GitHub lists for ANOTHER head is not this head's: red, nothing started" 1 "" "^::error::UI JOBS NOT STARTED: GitHub lists no ios run for this head"
world
is "the runs cannot be read: red, by hand" 1 "" "^::error::UI JOBS NOT STARTED: the ios run for this head could not be read. By hand: "
world; echo 'not json' > "$S/runs.json"
is "the runs answer oddly: red" 1 "" "^::error::UI JOBS NOT STARTED: "
world; echo '{"workflow_runs":[{"id":"50 1","status":"completed","head_sha":"'"$HEAD"'"}]}' > "$S/runs.json"
is "a run id that is not a number is never put in an address: red, nothing asked with it" 1 "" "^::error::UI JOBS NOT STARTED: "
world; run_is completed
is "the run's jobs cannot be read: red, nothing started (never a blind start)" 1 "" "^::error::UI JOBS NOT STARTED: the jobs of the ios run"
world; run_is completed; uibuild skipped; : > "$S/rerun-fails"
is "the start is refused: red, and it says so (never green for a start it did not make)" 1 "$RERUN" "^::error::UI JOBS NOT STARTED: .* could not be started again. By hand: "

world; run_is completed; uibuild skipped
got="$(start "")"; [ "$got" = 1 ] && [ ! -s "$S/calls" ] && pass "no head on the event: red, and GitHub is asked nothing" || fail "no head: exit $got, calls: $(cat "$S/calls")"
got="$(start "bbbb")"; [ "$got" = 1 ] && [ ! -s "$S/calls" ] && pass "a head that is not 40 hex characters: red, and GitHub is asked nothing" || fail "short head: exit $got, calls: $(cat "$S/calls")"
got="$(start "${HEAD%b}/")"; [ "$got" = 1 ] && [ ! -s "$S/calls" ] && pass "a head with another character in it: red, and GitHub is asked nothing" || fail "odd head: exit $got, calls: $(cat "$S/calls")"

[ "$fails" = 0 ] && { echo "all passed"; exit 0; }
echo "$fails failed"; exit 1
