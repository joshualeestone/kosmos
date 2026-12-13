#!/usr/bin/env bash
# kosmos#9889 (fix 5, the middle form): with the repository variable KOSMOS_IOS_UI_WHEN_READY "on", ios.yml runs the UI
# jobs on a pull request's first run and on a push while it carries the label ui-ready, and skips them on a push in
# between; the record then marks the head FAILURE with words that say why, never success and never pending. Off (unset), every run tests the UI as before. This
# runs the REAL bodies of route's ui step and of the record step, taken from the parsed workflow, under the shell flags
# GitHub uses for `shell: bash`, against a stub gh that runs the step's own --jq filter on JSON shaped as GitHub's; and
# pins the wiring. Modelled on tools/test-ci-ios-treeskip-9889.sh.
set -u
HERE="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
WF="$HERE/../.github/workflows/ios.yml"
T="$(mktemp -d "${TMPDIR:-/tmp}/test-ci-ios-uiready-9889.XXXXXXXXXX")"; trap 'rm -rf "$T"' EXIT
fails=0
pass() { printf 'ok   %s\n' "$1"; }
fail() { printf 'FAIL %s\n' "$1"; fails=$((fails + 1)); }

if ! command -v ruby >/dev/null 2>&1 || ! command -v jq >/dev/null 2>&1; then
  echo "skip test-ci-ios-uiready-9889: NOT CHECKED HERE, no ruby to parse YAML or no jq to run the filters"; exit 0
fi
if ! ruby -ryaml -e '
  wf = YAML.load_file(ARGV[0]); j = wf["jobs"]; r = j["route"]
  on = wf[true] || wf["on"]
  raise "the workflow does not start on a label: pull_request keeps its default types" if on["pull_request"].key?("types")
  raise "route outputs ui from the ui step" unless r["outputs"]["ui"] == "${{ steps.ui.outputs.run }}"
  u = r["steps"].find { |x| x["id"] == "ui" } or raise "a ui step"
  raise "the ui step never pastes a value into its script" if u["run"].include?("${{")
  raise "a lookup that hangs or dies gives up in two minutes and fails nothing: the run then tests the UI" unless u["timeout-minutes"] == 2 && u["continue-on-error"] == true && u["shell"] == "bash"
  raise "the switch is the repository variable" unless u["env"]["WHEN_READY"] == "${{ vars.KOSMOS_IOS_UI_WHEN_READY }}"
  raise "ready is the ui-ready label on the event" unless u["env"]["READY"] == "${{ github.event_name == '"'"'pull_request'"'"' && contains(github.event.pull_request.labels.*.name, '"'"'ui-ready'"'"') }}"
  raise "uibuild is skipped only on the word false, so an empty output tests" unless j["uibuild"]["if"].include?("needs.route.outputs.ui != '"'"'false'"'"'")
  raise "build never looks at the ui output: logic tests and the simulator build run on every push" if j["build"]["if"].include?("outputs.ui")
  %w[ui uikit].each { |n| raise "#{n} follows uibuild alone (route only says where it runs, kosmos#11018)" unless Array(j[n]["needs"]) == ["route", "uibuild"] && !j[n]["if"].include?("needs.route") }
  s = j["tested"]["steps"][0]
  raise "the record step is told whether the UI was skipped on purpose" unless s["env"]["UI"] == "${{ needs.route.outputs.ui }}"
  File.write(ARGV[1], u["run"]); File.write(ARGV[2], s["run"])
' "$WF" "$T/ui.sh" "$T/record.sh" 2>"$T/rb.err"; then
  fail "ios.yml wiring: $(head -2 "$T/rb.err")"; echo "$fails failed"; exit 1
else
  pass "ios.yml wiring (parsed): no start on a label, uibuild skipped only on the word false, build untouched, the record is told"
fi

# A stub gh: `gh api -X GET <path> -f k=v ... --jq <filter>` answers from $STUB/runs.json through the step's own filter;
# no such file is a failed call. `gh api -X POST <path> ...` is appended to $STUB/posted. Every call is logged.
mkdir -p "$T/bin" "$T/cwd" "$T/stub"; S="$T/stub"
cat > "$T/bin/gh" <<'STUB'
#!/bin/bash
printf '%s\n' "$*" >> "$STUB/calls"
[ "$1" = api ] || exit 2
if [ "$2" = -X ] && [ "$3" = POST ]; then shift 3; printf '%s\n' "$*" >> "$STUB/posted"; [ -e "$STUB/post-fails" ] && exit 1; exit 0; fi
f="$STUB/none"
case " $* " in
  *" -X GET repos/owner/kosmos/actions/workflows/ios.yml/runs "*) f="$STUB/runs.json" ;;
  *" repos/owner/kosmos/commits/"*"/status "*) f="$STUB/status.json" ;;
  *" -X GET repos/owner/kosmos/pulls/41 "*) f="$STUB/pull.json" ;;
esac
filter=.; while [ $# -gt 0 ]; do [ "$1" = --jq ] && filter="$2"; shift; done
[ -f "$f" ] || { echo '{"message":"Not Found","status":"404"}'; exit 1; }
jq -r "$filter" "$f"
STUB
chmod +x "$T/bin/gh"
runs() { # <id>[:<status>:<conclusion>] ...: the runs GitHub lists, finished and green unless said
  local out="" r id st co
  for r in "$@"; do
    id="${r%%:*}"; st=completed; co='"success"'
    case "$r" in *:*:*) st="${r#*:}"; st="${st%%:*}"; co="${r##*:}"; [ "$co" = null ] || co="\"$co\"" ;; esac
    out="$out{\"id\":$id,\"status\":\"$st\",\"conclusion\":$co},"
  done
  printf '{"total_count":%s,"workflow_runs":[%s]}\n' "$#" "${out%,}" > "$S/runs.json"
}
decide() { # <switch> <event> <head repo> <ready> -> "run=<x>" as the REAL body wrote it; its log in $T/log
  : > "$T/out"; : > "$S/calls"
  (cd "$T/cwd" && STUB="$S" WHEN_READY="$1" GITHUB_EVENT_NAME="$2" HEAD_REPO="$3" READY="$4" PR_NUMBER="${PRN-41}" HEAD_REF=mybranch PR_CREATED=2026-12-01T00:00:00Z \
    GITHUB_REPOSITORY=owner/kosmos GITHUB_RUN_ID=77 GITHUB_OUTPUT="$T/out" GH_TOKEN=x PATH="$T/bin:/usr/bin:/bin" \
    bash --noprofile --norc -eo pipefail "$T/ui.sh" > "$T/log" 2>&1) || echo "EXIT $?" >> "$T/out"
  tr '\n' ' ' < "$T/out" | sed 's/ $//'
}
expect() { # <label> <want> <decide args...>
  local label="$1" want="$2" got; shift 2; got="$(decide "$@")"
  [ "$got" = "$want" ] && pass "$label" || fail "$label: wanted '$want', got '$got'; log: $(cat "$T/log")"
}
quiet() { [ ! -s "$S/calls" ] && pass "$1" || fail "$1: GitHub was asked: $(cat "$S/calls")"; }

labels() { local l=''; [ $# = 0 ] || l=$(printf '{"name":"%s"},' "$@" | sed 's/,$//'); printf '{"number":41,"labels":[%s]}\n' "$l" > "$S/pull.json"; }   # the labels GitHub holds NOW
runs 70 77   # a world where the switch, if on, WOULD skip: an earlier run exists and there is no label
labels bug   # ...on the event or on GitHub now
expect "switch unset: the UI runs, as before" "run=true" "" pull_request owner/kosmos false
quiet "switch unset: nothing is asked of GitHub"
expect "switch set to something else (ON, true, 1): the UI runs" "run=true" ON pull_request owner/kosmos false
expect "switch on, a push to main: the UI runs" "run=true" on push "" false
expect "switch on, a pull request from a fork: the UI runs" "run=true" on pull_request someone/kosmos false
expect "switch on, no head repository on the event: the UI runs" "run=true" on pull_request "" false
expect "switch on, the label ui-ready: the UI runs" "run=true" on pull_request owner/kosmos true
quiet "the label alone decides: nothing is asked of GitHub"
expect "switch on, no label, an earlier run of this workflow on the pull request finished green: the UI is SKIPPED" "run=false" on pull_request owner/kosmos false
grep -q '^::notice::UI JOBS SKIPPED, NOT TESTED ON THIS PUSH' "$T/log" && pass "a skip says NOT TESTED ON THIS PUSH and how to get the UI run" || fail "the skip did not say so: $(cat "$T/log")"
grep -q 'Put the label ui-ready on when it is ready to merge (or take it off and put it back): that starts the UI jobs on this head, no push needed' "$T/log" && pass "the skip says the label needs no push" || fail "the skip still asks for a push: $(cat "$T/log")"
grep -q -- '-X GET repos/owner/kosmos/pulls/41 ' "$S/calls" && pass "the label is also read from GitHub as it is now, for this pull request" || fail "the labels were not asked for: $(cat "$S/calls")"
# kosmos#9889, the label half: a run started again by ios-ui-label.yml carries its FIRST event (no label on it).
labels bug ui-ready
expect "no label on the event, ui-ready on GitHub now (a run started again): the UI runs" "run=true" on pull_request owner/kosmos false
grep -q 'carries ui-ready now' "$T/log" && pass "and it says the label was read now" || fail "it did not say why: $(cat "$T/log")"
labels UI-Ready
expect "GitHub's label names ignore case, and so does this read: UI-Ready is the label, the UI runs" "run=true" on pull_request owner/kosmos false
labels ui-ready-later not-ui-ready
expect "a label whose name only contains ui-ready is not the label: SKIPPED" "run=false" on pull_request owner/kosmos false
labels
expect "no labels at all on GitHub now: SKIPPED" "run=false" on pull_request owner/kosmos false
rm -f "$S/pull.json"
expect "the labels cannot be read: unsure, so the UI runs" "run=true" on pull_request owner/kosmos false
grep -q "labels could not be read" "$T/log" && pass "and it says the labels could not be read" || fail "it did not say why: $(cat "$T/log")"
echo 'not json' > "$S/pull.json"
expect "the labels answer oddly: the UI runs" "run=true" on pull_request owner/kosmos false
labels bug
PRN="" expect "no pull request number on the event: unsure, so the UI runs" "run=true" on pull_request owner/kosmos false
PRN="41/../../x" expect "a number that is not a number is never put in an address: the UI runs" "run=true" on pull_request owner/kosmos false
grep -q 'pulls/41/' "$S/calls" && fail "an odd number reached an address: $(cat "$S/calls")" || pass "and GitHub is not asked with it"
grep -q -- '-f event=pull_request -f branch=mybranch -f created=>=2026-12-01T00:00:00Z' "$S/calls" && pass "earlier runs are counted for this branch, since the pull request opened, pull_request runs only" || fail "the count asked something else: $(cat "$S/calls")"
grep -q -- '-F per_page=30 ' "$S/calls" && pass "the count reads 30 runs, so a few cancelled ones do not hide a finished one" || fail "the count asked for another page size: $(cat "$S/calls")"
grep -q -- '-X GET repos/owner/kosmos/actions/workflows/ios.yml/runs ' "$S/calls" && pass "the count asks for THIS workflow's runs, not every workflow's" || fail "the count asked another address: $(cat "$S/calls")"
runs 70:completed:failure 77
expect "an earlier run finished red: a verdict was given, the UI is SKIPPED" "run=false" on pull_request owner/kosmos false
runs 70:completed:cancelled 71:in_progress:null 72:queued:null 73:completed:skipped 77
expect "earlier runs only cancelled (the next push stopped them), still going, queued or skipped: no verdict yet, the UI runs" "run=true" on pull_request owner/kosmos false
runs 77
expect "switch on, no label, this run is the only one listed: the first run, the UI runs" "run=true" on pull_request owner/kosmos false
runs
expect "switch on, no label, GitHub lists no run yet (this one not shown): the first run, the UI runs" "run=true" on pull_request owner/kosmos false
runs 770
expect "a run whose id only starts with this run's id is another run: SKIPPED" "run=false" on pull_request owner/kosmos false
rm -f "$S/runs.json"
expect "switch on, the count fails: the UI runs" "run=true" on pull_request owner/kosmos false
echo 'not json' > "$S/runs.json"
expect "switch on, the count answers oddly: the UI runs" "run=true" on pull_request owner/kosmos false

# The record step: a purposeful skip is a red status with its own words (UI NOT TESTED), never success, never pending
# (a pending status makes every watcher wait for ever), and not the words of a real "not all green".
HEAD=bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb; KEY=1111111111111111111111111111111111111111.2222222222222222222222222222222222222222
record() { # <ui> <results> -> exit code; what it posted is in $S/posted
  rm -f "$S/posted"
  (cd "$T/cwd" && STUB="$S" GITHUB_REPOSITORY=owner/kosmos HEAD_SHA="$HEAD" RESULTS="$2" UI="$1" KEY="$KEY" GITHUB_SERVER_URL=https://github.com \
    GITHUB_RUN_ID=77 GH_TOKEN=x PATH="$T/bin:/usr/bin:/bin" bash --noprofile --norc -eo pipefail "$T/record.sh" > "$T/log" 2>&1); echo $?
}
state() { # "skipped" for the purposeful-skip status, else the state posted
  if grep -q -- '-f state=failure .*-f description=UI NOT TESTED on this push (not a test failure): put the label ui-ready on (or off and on again), no push needed' "$S/posted" 2>/dev/null; then echo skipped; return; fi
  sed -n 's/.* -f state=\([a-z]*\) .*/\1/p' "$S/posted" 2>/dev/null | tr '\n' ' ' | sed 's/ $//'
}
[ "$(record false "success skipped skipped skipped")" = 0 ] && [ "$(state)" = skipped ] && grep -q "statuses/$HEAD .*context=ios-tested-tree" "$S/posted" \
  && pass "UI skipped on purpose, the rest green: the head is marked ios-tested-tree red with the words UI NOT TESTED" || fail "not so marked: $(cat "$S/posted" 2>/dev/null) $(cat "$T/log")"
printf '{"statuses":[{"context":"ios-tested-tree","state":"success","description":"%s"}]}\n' "$KEY" > "$S/status.json"
[ "$(record false "success skipped skipped skipped")" = 0 ] && [ ! -e "$S/posted" ] && pass "the same head already holds a green record of this very key (closed and opened again): kept, nothing written" || fail "a green record of this key was written over: $(cat "$S/posted" 2>/dev/null)"
printf '{"statuses":[{"context":"ios-tested-tree","state":"success","description":"%s"}]}\n' "${KEY}0" > "$S/status.json"
[ "$(record false "success skipped skipped skipped")" = 0 ] && [ "$(state)" = skipped ] && pass "a green record of ANOTHER key on the head does not stand: marked UI NOT TESTED" || fail "another key's record was kept: $(state)"
printf '{"statuses":[{"context":"ios-tested-tree","state":"failure","description":"%s"}]}\n' "$KEY" > "$S/status.json"
[ "$(record false "success skipped skipped skipped")" = 0 ] && [ "$(state)" = skipped ] && pass "a red record on the head is not kept: marked UI NOT TESTED" || fail "a red record was kept: $(state)"
rm -f "$S/status.json"
grep -q -- '-f state=pending' "$S/posted" && fail "a pending status was written: every watcher would wait on it" || pass "no pending status is ever written for a skip"
[ "$(record false "failure skipped skipped skipped")" = 0 ] && [ "$(state)" = failure ] && pass "UI skipped on purpose but the build failed: failure, as before" || fail "a failed build was not recorded as failure: $(state)"
[ "$(record "" "success skipped skipped skipped")" = 0 ] && [ "$(state)" = failure ] && pass "UI jobs skipped with no word from route (the switch off, or uibuild never ran): failure, as before" || fail "an unexplained skip was not a failure: $(state)"
[ "$(record true "success success success success")" = 0 ] && [ "$(state)" = success ] && grep -q "description=$KEY " "$S/posted" && pass "the UI ran and all is green: success with the key, as before" || fail "a green run was not recorded: $(cat "$S/posted" 2>/dev/null)"
[ "$(record false "success success success success")" = 0 ] && [ "$(state)" = success ] && pass "all four green whatever route said: success (the results decide)" || fail "four greens were not success: $(state)"
# kosmos#9889, the label half: a run the label started again goes all green, but route read no key (its merge commit is
# no longer served). The head's red "UI NOT TESTED" must not stay: only a push could clear it.
GOODKEY="$KEY"; NOTTESTED='UI NOT TESTED on this push (not a test failure): put the label ui-ready on (or off and on again), no push needed (kosmos#9889)'
st_is() { printf '{"statuses":[{"context":"other","state":"failure","description":"UI NOT TESTED x"},{"context":"ios-tested-tree","state":"%s","description":"%s"}]}\n' "$1" "$2" > "$S/status.json"; }
KEY=""; st_is failure "$NOTTESTED"
[ "$(record true "success success success success")" = 0 ] && [ "$(state)" = success ] && grep -q -- '-f description=UI tested green on this head; no ios tree key was read' "$S/posted" \
  && pass "all green, no key, the head red UI NOT TESTED: the red is replaced by a green that holds no key" || fail "the red UI NOT TESTED stayed: $(cat "$S/posted" 2>/dev/null) $(cat "$T/log")"
d=$(sed -n 's/.*-f description=\(.*\) -f target_url=.*/\1/p' "$S/posted"); [ "${#d}" -le 140 ] && [ "${d%% *}" = UI ] && pass "its words fit a status (${#d} of 140) and their first word is no key, so main matches nothing" || fail "the words: '$d'"
: > "$S/post-fails"
[ "$(record true "success success success success")" = 0 ] && grep -q "^::warning::this head's red ios-tested-tree could not be replaced" "$T/log" && pass "and if that cannot be written: a warning that says to push" || fail "no warning: $(cat "$T/log")"
rm -f "$S/post-fails"
st_is failure "not recorded as tested: not all green in this run (kosmos#9889)"
[ "$(record true "success success success success")" = 0 ] && [ "$(state)" = success ] && grep -q -- '-f description=UI tested green on this head; no ios tree key was read' "$S/posted" && pass "all green, no key, another red on the head (a stopped attempt's): replaced the same way" || fail "that red stayed: $(cat "$S/posted" 2>/dev/null)"
st_is success "$GOODKEY"
[ "$(record true "success success success success")" = 0 ] && [ ! -e "$S/posted" ] && pass "all green, no key, an earlier green record on the head: nothing written over it, as before" || fail "written: $(cat "$S/posted" 2>/dev/null)"
rm -f "$S/status.json"
[ "$(record true "success success success success")" = 0 ] && [ ! -e "$S/posted" ] && pass "all green, no key, the head's status unreadable: nothing written" || fail "written: $(cat "$S/posted" 2>/dev/null)"
st_is failure "$NOTTESTED"; KEY="$GOODKEY"
[ "$(record true "success success success success")" = 0 ] && [ "$(state)" = success ] && grep -q "description=$KEY " "$S/posted" && pass "all green WITH a key over a red UI NOT TESTED: the key is recorded, as before" || fail "not the key: $(cat "$S/posted" 2>/dev/null)"
rm -f "$S/status.json"
: > "$S/post-fails"
[ "$(record false "success skipped skipped skipped")" = 0 ] && grep -q '^::warning::' "$T/log" && pass "the mark cannot be written: a warning, and the job still ends green" || fail "a failed post was not a warning: $(cat "$T/log")"
rm -f "$S/post-fails"

[ "$fails" = 0 ] && { echo "all passed"; exit 0; }
echo "$fails failed"; exit 1
