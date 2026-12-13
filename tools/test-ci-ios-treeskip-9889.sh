#!/usr/bin/env bash
# kosmos#9889 (lever 4, C): ios.yml skips every Mac job of a push run on main ONLY when the commit came from a merged
# pull request whose green pull_request run recorded exactly main's key (the tree of ios/ plus the blob of ios.yml), and
# a green pull_request run records that key on the pull request's head. Everything else tests, as before. This runs the
# REAL bodies of both steps, taken from the parsed workflow, under the shell flags GitHub uses for `shell: bash` (pinned below), against a stub `gh` that
# answers with JSON shaped as GitHub's and runs the step's OWN --jq filter on it (a stub that handed back the
# reduced value never ran a filter); and pins the wiring: which jobs the skip reaches, and what the record needs.
# Modelled on tools/test-ci-ios-route-8993.sh and the relay's deploy/test-ci-treeskip-8827.sh.
set -u
HERE="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
WF="$HERE/../.github/workflows/ios.yml"
T="$(mktemp -d "${TMPDIR:-/tmp}/test-ci-ios-treeskip-9889.XXXXXXXXXX")"; trap 'rm -rf "$T"' EXIT
fails=0
pass() { printf 'ok   %s\n' "$1"; }
fail() { printf 'FAIL %s\n' "$1"; fails=$((fails + 1)); }

if ! command -v ruby >/dev/null 2>&1 || ! command -v jq >/dev/null 2>&1; then
  echo "skip test-ci-ios-treeskip-9889: NOT CHECKED HERE, no ruby to parse YAML or no jq to run the filters (test-ci-ios-route-8993 skips the same way)"; exit 0
fi
if ! ruby -ryaml -e '
  wf = YAML.load_file(ARGV[0])
  raise "the workflow itself grants contents: read and nothing more (a job that sets no permissions, as build and uibuild do, inherits this)" unless wf["permissions"] == {"contents" => "read"}
  j = wf["jobs"]
  r = j["route"] or raise "a route job"
  raise "route outputs skip from the tested step" unless r["outputs"]["skip"] == "${{ steps.tested.outputs.skip }}"
  raise "route may read statuses and pull requests, and write nothing" unless r["permissions"] == {"contents" => "read", "statuses" => "read", "actions" => "read", "pull-requests" => "read"}
  t = r["steps"].find { |x| x["id"] == "tested" } or raise "a tested step"
  raise "the tested step never pastes a value into its script" if t["run"].include?("${{")
  raise "a lookup that hangs or dies gives up in two minutes and fails nothing: the run then tests" unless t["timeout-minutes"] == 2 && t["continue-on-error"] == true
  # The class, not the names of today: every job on a Mac is skipped on the word of route or follows one that is, and
  # the record needs every one of them and is told the result of each. A Mac job added later must join all three.
  mac = j.select { |n, x| x["runs-on"].to_s !~ /\Aubuntu/ }.keys.sort
  raise "the Mac jobs are build, ui, uibuild, uikit (a new one must be gated, needed by the record and in RESULTS; then add it here): #{mac}" unless mac == %w[build ui uibuild uikit]
  mac.each { |n| raise "#{n} must not be continue-on-error: its failure would read as success to the record" if j[n]["continue-on-error"] }
  mac.each { |n| raise "#{n} is in the record'"'"'s needs and its RESULTS" unless Array(j["tested"]["needs"]).include?(n) && j["tested"]["steps"][0]["env"]["RESULTS"].include?("needs.#{n}.result") }
  raise "the tested step reads the default branch through env" unless t["env"]["DEFAULT_BRANCH"] == "${{ github.event.repository.default_branch }}"
  want = "${{ !cancelled() && needs.route.outputs.skip != '"'"'true'"'"' }}"
  wantui = "${{ !cancelled() && needs.route.outputs.skip != '"'"'true'"'"' && needs.route.outputs.ui != '"'"'false'"'"' }}"
  { "build" => want, "uibuild" => wantui }.each { |n, w| raise "#{n} needs route and is skipped only on its word (uibuild also on the ui step'"'"'s, kosmos#9889 fix 5)" unless Array(j[n]["needs"]) == ["route"] && j[n]["if"] == w }
  # kosmos#11018: ui and uikit need route too, only for where each half runs; their if reads uibuild alone.
  %w[ui uikit].each { |n| raise "#{n} follows uibuild alone: skipped with it, run when it passed even if route failed" unless Array(j[n]["needs"]) == ["route", "uibuild"] && j[n]["if"] == "${{ !cancelled() && needs.uibuild.result == '"'"'success'"'"' }}" }
  nt = j["nottested"] or raise "a nottested job"
  raise "nottested runs only on a skip, on ubuntu, and its name says NOT TESTED IN THIS RUN" unless Array(nt["needs"]) == ["route"] && nt["if"] == "${{ needs.route.outputs.skip == '"'"'true'"'"' }}" && nt["runs-on"] == "ubuntu-latest" && nt["name"].start_with?("NOT TESTED IN THIS RUN")
  rec = j["tested"] or raise "a tested job"
  raise "the record needs every Mac job, and route for the key" unless Array(rec["needs"]).sort == %w[build route ui uibuild uikit]
  raise "route hands on the key it read" unless r["outputs"]["key"] == "${{ steps.tested.outputs.key }}"
  raise "both steps say shell: bash, so GitHub runs them with -eo pipefail as this test does" unless t["shell"] == "bash" && rec["steps"][0]["shell"] == "bash"
  raise "the record is written at the end of every own-repo pull_request run, green or not, never for Dependabot" unless rec["if"] == "${{ always() && github.event_name == '"'"'pull_request'"'"' && github.event.pull_request.head.repo.full_name == github.repository && github.actor != '"'"'dependabot[bot]'"'"' }}"
  raise "a failed record fails nothing" unless rec["continue-on-error"] == true
  raise "only the record job may write statuses" unless rec["permissions"] == {"contents" => "read", "statuses" => "write"}
  raise "no other job may write statuses" if j.any? { |n, x| n != "tested" && x["permissions"].to_s.include?("write") }
  s = rec["steps"][0]
  raise "the record step never pastes a value into its script" if s["run"].include?("${{")
  raise "the record goes on the pull request head" unless s["env"]["HEAD_SHA"] == "${{ github.event.pull_request.head.sha }}"
  raise "the record step takes the key route read at the start" unless s["env"]["KEY"] == "${{ needs.route.outputs.key }}"
  raise "the record step is told all four results, in order" unless s["env"]["RESULTS"] == "${{ needs.build.result }} ${{ needs.uibuild.result }} ${{ needs.ui.result }} ${{ needs.uikit.result }}"
  File.write(ARGV[1], t["run"]); File.write(ARGV[2], s["run"])
' "$WF" "$T/tested.sh" "$T/record.sh" 2>"$T/rb.err"; then
  fail "ios.yml wiring: $(head -2 "$T/rb.err")"
else
  pass "ios.yml wiring (parsed): build and uibuild skip only on route's word, ui and uikit follow uibuild alone, a skip has a job named NOT TESTED, the record needs all four and is the only job that may write a status"
fi

# A stub gh. `gh api <path> --jq <filter>` answers from the JSON file $STUB/<path with / ? = turned to _>, run through
# the step's own filter with jq -r (gh prints strings raw too); a missing file is a failed call, which prints GitHub's
# error body to stdout and exits 1, as gh does. A POST is appended to $STUB/posted.
mkdir -p "$T/bin" "$T/cwd"
cat > "$T/bin/gh" <<'STUB'
#!/bin/bash
[ "$1" = api ] || exit 2
shift
if [ "$1" = -X ]; then
  shift 2; where="$1"; shift
  printf '%s' "$where" >> "$STUB/posted"; for a in "$@"; do printf ' %s' "$a" >> "$STUB/posted"; done; printf '\n' >> "$STUB/posted"
  [ -e "$STUB/post-fails" ] && { echo '{"message":"Resource not accessible by integration"}'; exit 1; }
  exit 0
fi
f="$STUB/$(printf '%s' "$1" | tr '/?=' '___')"; filter=.
[ "${2:-}" = --jq ] && filter="$3"
[ -f "$f" ] || { echo '{"message":"Not Found","status":"404"}'; exit 1; }
jq -r "$filter" "$f"
STUB
chmod +x "$T/bin/gh"

IOS=1111111111111111111111111111111111111111
WFB=2222222222222222222222222222222222222222
MAIN=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
HEAD=bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb
HEAD2=cccccccccccccccccccccccccccccccccccccccc
RUN_URL=https://github.com/owner/kosmos/actions/runs/77
stub() { # <path> <json>: what GitHub answers for `gh api <path>`
  printf '%s\n' "$2" > "$S/$(printf '%s' "$1" | tr '/?=' '___')"
}
status() { # <head> <state> <description> [<context>] [<url or null>]: one status on a head
  local url="\"${5:-$RUN_URL}\""; [ "${5:-}" = null ] && url=null
  stub "repos/owner/kosmos/commits/$1/status" "{\"state\":\"$2\",\"statuses\":[{\"context\":\"other-check\",\"state\":\"success\",\"description\":\"$IOS.$WFB\",\"target_url\":\"x\"},{\"context\":\"${4:-ios-tested-tree}\",\"state\":\"$2\",\"description\":\"$3\",\"target_url\":$url}]}"
}
pulls() { # <head> <merged_at or null> [<head> <merged_at or null>]
  local a="{\"number\":1,\"merged_at\":$2,\"head\":{\"sha\":\"$1\"}}"
  [ $# -gt 2 ] && a="$a,{\"number\":2,\"merged_at\":$4,\"head\":{\"sha\":\"$3\"}}"
  stub "repos/owner/kosmos/commits/$MAIN/pulls" "[$a]"
}
tree() { # <type of the ios entry> <its sha>
  stub "repos/owner/kosmos/git/trees/$MAIN" "{\"sha\":\"$MAIN\",\"tree\":[{\"path\":\".github\",\"type\":\"tree\",\"sha\":\"9999999999999999999999999999999999999999\"},{\"path\":\"ios.board-parity-7084.test.js\",\"type\":\"blob\",\"sha\":\"8888888888888888888888888888888888888888\"},{\"path\":\"ios\",\"type\":\"$1\",\"sha\":\"$2\"},{\"path\":\"iosx\",\"type\":\"tree\",\"sha\":\"6666666666666666666666666666666666666666\"}]}"
}
MERGED='"2026-12-04T10:00:00Z"'
world() { # a fresh stub world where main's commit came from one merged pull request whose record matches
  S="$T/stub.$RANDOM$RANDOM"; mkdir -p "$S"
  tree tree "$IOS"
  stub "repos/owner/kosmos/contents/.github/workflows/ios.yml?ref=$MAIN" "{\"sha\":\"$WFB\",\"path\":\".github/workflows/ios.yml\"}"
  pulls "$HEAD" "$MERGED"
  status "$HEAD" success "$IOS.$WFB"
  run 77 completed success pull_request "$HEAD"
}
run() { # <id> <status> <conclusion or null> <event> <head sha> [<workflow path>]: what GitHub says of that run now
  local c="\"$3\""; [ "$3" = null ] && c=null
  stub "repos/owner/kosmos/actions/runs/$1" "{\"id\":$1,\"status\":\"$2\",\"conclusion\":$c,\"event\":\"$4\",\"head_sha\":\"$5\",\"path\":\"${6:-.github/workflows/ios.yml}\",\"run_attempt\":1}"
}
ATTEMPT=1
decide() { # <event> <ref name> -> "skip=<x>" as the REAL body wrote it (its key line goes to $T/key), its log in $T/log
  : > "$T/out"; : > "$T/summary"
  (cd "$T/cwd" && STUB="$S" GITHUB_EVENT_NAME="$1" GITHUB_REF_NAME="$2" DEFAULT_BRANCH=main GITHUB_REPOSITORY=owner/kosmos \
    GITHUB_SHA="$MAIN" GITHUB_SERVER_URL=https://github.com GITHUB_RUN_ATTEMPT="$ATTEMPT" GITHUB_OUTPUT="$T/out" GITHUB_STEP_SUMMARY="$T/summary" GH_TOKEN=x PATH="$T/bin:/usr/bin:/bin" \
    bash --noprofile --norc -eo pipefail "$T/tested.sh" > "$T/log" 2>&1) || echo "EXIT $?" >> "$T/out"
  grep '^key=' "$T/out" > "$T/key"; grep -v '^key=' "$T/out" | tr '\n' ' ' | sed 's/ $//'
}
expect() { # <label> <want> <event> <ref>
  local got; got="$(decide "$3" "$4")"
  if [ "$got" = "$2" ]; then pass "$1"; else fail "$1: got [$got], want [$2]; log: $(head -3 "$T/log" | tr '\n' ' ')"; fi
}

world
expect "main, the merged pull request recorded exactly this key: skip" "skip=true" push main
grep -q "SKIPPED, NOT TESTED IN THIS RUN" "$T/log" && grep -q "$RUN_URL" "$T/log" && grep -q '^::notice::' "$T/log" && grep -q "NOT TESTED IN THIS RUN.*$RUN_URL" "$T/summary" \
  && pass "the skip is said as a notice and in the run's summary, in the words NOT TESTED IN THIS RUN, with the run it relied on" \
  || fail "the skip did not name itself and the run it relied on: $(cat "$T/log")"
world; expect "a pull_request run never skips" "skip=false" pull_request 9845/merge
[ "$(cat "$T/key")" = "key=$IOS.$WFB" ] && pass "a pull_request run hands on the key of the merge it tests" || fail "a pull_request run's key: $(cat "$T/key")"
world; rm -f "$S/repos_owner_kosmos_git_trees_${MAIN}"; expect "a pull_request run whose tree cannot be read still tests" "skip=false" pull_request 9845/merge
[ "$(cat "$T/key")" = "key=" ] && grep -q '^::warning::' "$T/log" && pass "and hands on no key, with a warning" || fail "an unreadable tree on a pull request: $(cat "$T/key") $(cat "$T/log")"
world; decide push main > /dev/null; [ "$(cat "$T/key")" = "key=" ] && pass "a push run hands on no key (only a pull_request run records)" || fail "a push run's key: $(cat "$T/key")"
world; expect "a push to another branch never skips" "skip=false" push somebranch
world; expect "another event (workflow_dispatch) never skips" "skip=false" workflow_dispatch main
world; ATTEMPT=2; expect "a second attempt of main's run (Re-run all jobs) tests, even with a matching record" "skip=false" push main; ATTEMPT=1
grep -q "attempt 2" "$T/log" && pass "a later attempt says why it tests" || fail "a later attempt did not say why: $(cat "$T/log")"
world; status "$HEAD" success "3333333333333333333333333333333333333333.$WFB"
expect "the record holds another ios tree (a second iPhone change merged in between): tests" "skip=false" push main
world; status "$HEAD" success "$IOS.4444444444444444444444444444444444444444"
expect "the record holds another ios.yml: tests" "skip=false" push main
world; status "$HEAD" failure "$IOS.$WFB"
expect "the latest record on the head is a failure holding the very key (a later red run): tests" "skip=false" push main
world; status "$HEAD" pending "$IOS.$WFB"
expect "a pending record holding the key: tests" "skip=false" push main
world; status "$HEAD" success "$IOS.$WFB" some-other-context
expect "the key is on the head under another context only: tests" "skip=false" push main
world; stub "repos/owner/kosmos/commits/$HEAD/status" '{"state":"pending","statuses":[]}'
expect "the pull request has no record (a fork's, or its run never finished): tests" "skip=false" push main
world; rm -f "$S/repos_owner_kosmos_commits_${HEAD}_status"
expect "the record cannot be read: tests" "skip=false" push main
world; stub "repos/owner/kosmos/commits/$MAIN/pulls" "[]"
expect "the commit came from no pull request (a direct push): tests" "skip=false" push main
world; pulls "$HEAD" null
expect "the only pull request holding the commit is not merged (it merely contains it): tests" "skip=false" push main
world; rm -f "$S/repos_owner_kosmos_commits_${MAIN}_pulls"
expect "the pull request lookup fails: tests" "skip=false" push main
world; rm -f "$S/repos_owner_kosmos_git_trees_${MAIN}"
expect "main's ios tree cannot be read: tests" "skip=false" push main
grep -q '^::warning::' "$T/log" && pass "an unreadable tree is said as a warning" || fail "an unreadable tree was not said: $(cat "$T/log")"
world; tree blob "$IOS"
expect "ios is a file, not a folder: tests" "skip=false" push main
world; stub "repos/owner/kosmos/git/trees/$MAIN" '{"tree":[{"path":"web","type":"tree","sha":"7777777777777777777777777777777777777777"}]}'
status "$HEAD" success ".$WFB"
expect "no ios folder at all, and a record with an empty tree: tests (an empty key matches nothing)" "skip=false" push main
world; tree tree 'not-a-sha'
expect "a tree answer that is not a sha: tests" "skip=false" push main
world; stub "repos/owner/kosmos/contents/.github/workflows/ios.yml?ref=$MAIN" '{"message":"odd"}'
expect "the workflow file's answer holds no sha: tests" "skip=false" push main
world; pulls "$HEAD2" "$MERGED" "$HEAD" "$MERGED"
status "$HEAD2" success "5555555555555555555555555555555555555555.$WFB"
expect "two merged pull requests name the commit, the second one's record matches: skip" "skip=true" push main
world; pulls "$HEAD2" "$MERGED" "$HEAD" "$MERGED"
status "$HEAD2" success "$IOS.$WFB"; run 77 completed success pull_request "$HEAD"
expect "two merged pull requests, the first one's record names a run of the OTHER head, the second is right: skip on the second" "skip=true" push main
grep -q "record on $HEAD;" "$T/log" && pass "and the notice names the head whose own run it relied on" || fail "the notice named the wrong head: $(cat "$T/log")"
world; pulls "$HEAD2" "$MERGED" "$HEAD" "$MERGED"
expect "two merged pull requests, the first one's record cannot be read, the second matches: skip (the loop goes on)" "skip=true" push main
world; pulls "$HEAD2" null "$HEAD" "$MERGED"; status "$HEAD2" success "$IOS.$WFB"; status "$HEAD" failure "x"
expect "the matching record is on an UNMERGED pull request, the merged one's is red: tests" "skip=false" push main
world; status "$HEAD" success "$IOS.$WFB" ios-tested-tree null
expect "a matching record that names no run: tests (nothing to ask)" "skip=false" push main
world; run 77 in_progress null pull_request "$HEAD"
expect "the record's run is going again (Re-run all jobs on the pull request): tests" "skip=false" push main
grep -q "not finished and green now (in_progress" "$T/log" && pass "and says the run is not finished and green now" || fail "an in-flight run was not said: $(cat "$T/log")"
world; run 77 completed failure pull_request "$HEAD"
expect "the record's run now reads failure (its later attempt went red and wrote nothing): tests" "skip=false" push main
world; run 77 completed cancelled pull_request "$HEAD"
expect "the record's run now reads cancelled: tests" "skip=false" push main
world; run 77 completed success push "$HEAD"
expect "the record names a green run that was not a pull_request run: tests" "skip=false" push main
world; run 77 completed success pull_request "$HEAD2"
expect "the record names a green run of another head: tests" "skip=false" push main
world; run 77 completed success pull_request "$HEAD" .github/workflows/test.yml
expect "the record names a green pull_request run of that head by ANOTHER workflow: tests" "skip=false" push main
world; rm -f "$S/repos_owner_kosmos_actions_runs_77"
expect "the record's run cannot be read: tests" "skip=false" push main
world; status "$HEAD" success "$IOS.$WFB" ios-tested-tree "https://github.com/other/repo/actions/runs/77"
expect "the record names a run in another repository: tests" "skip=false" push main
world; status "$HEAD" success "$IOS.$WFB" ios-tested-tree "https://github.com/owner/kosmos/actions/runs/77/job/5"
run 5 completed success pull_request "$HEAD"
expect "the record's address is not a run's own address: tests" "skip=false" push main
world; status "$HEAD" success "$IOS.$WFB" ios-tested-tree "https://github.com/owner/kosmos/actions/runs/77%0A::stop-commands::x"
expect "an address carrying anything after the run's number: tests, and it is never printed" "skip=false" push main
grep -q "stop-commands" "$T/log" && fail "text from a status was printed: $(cat "$T/log")" || pass "no text from a status reaches the log unless it is this repo's own run address"
world; status "$HEAD" success "$IOS.${WFB}0"
expect "a record one character longer than the key: tests (whole key only)" "skip=false" push main

# The record step: what the end of a pull_request run writes.
record() { # <head> <results> [<key>] -> exit code; what it posted is in $S/posted
  (cd "$T/cwd" && STUB="$S" GITHUB_REPOSITORY=owner/kosmos GITHUB_SHA="$MAIN" HEAD_SHA="$1" RESULTS="$2" KEY="${3-$IOS.$WFB}" GITHUB_SERVER_URL=https://github.com \
    GITHUB_RUN_ID=77 GH_TOKEN=x PATH="$T/bin:/usr/bin:/bin" bash --noprofile --norc -eo pipefail "$T/record.sh" > "$T/log" 2>&1); echo $?
}
GREEN="success success success success"
world
[ "$(record "$HEAD" "$GREEN")" = 0 ] && grep -q "^repos/owner/kosmos/statuses/$HEAD -f state=success -f context=ios-tested-tree -f description=$IOS.$WFB -f target_url=$RUN_URL " "$S/posted" \
  && pass "an all-green pull_request run records success, the key and its own run on the pull request's head" \
  || fail "the record was not written as main reads it: post: $(cat "$S/posted" 2>/dev/null) log: $(cat "$T/log")"
# The two halves agree: what the record step wrote is what the tested step accepts.
desc="$(sed -n 's/.* -f description=\([^ ]*\) .*/\1/p' "$S/posted")"; url="$(sed -n 's/.* -f target_url=\([^ ]*\) .*/\1/p' "$S/posted")"
status "$HEAD" success "$desc" ios-tested-tree "$url"
expect "what the record step wrote is what main's step accepts" "skip=true" push main
for r in "failure success success success" "success success failure success" "success success success failure" "success failure skipped skipped" "success success cancelled success" "success success success" ""; do
  world
  if [ "$(record "$HEAD" "$r")" = 0 ] && grep -q "^repos/owner/kosmos/statuses/$HEAD -f state=failure -f context=ios-tested-tree .* -f target_url=$RUN_URL " "$S/posted" && ! grep -q "state=success" "$S/posted" && ! grep -q "$IOS" "$S/posted"; then
    pass "results [$r]: a failure is recorded over any earlier green, with no key in it"
  else fail "results [$r]: not recorded as a failure: $(cat "$S/posted" 2>/dev/null) log: $(cat "$T/log")"; fi
done
for k in "" "$IOS" "$IOS." ".$WFB" "$IOS.${WFB}0" "$IOS.$WFB.x" "not a key"; do
  world
  [ "$(record "$HEAD" "$GREEN" "$k")" = 0 ] && [ ! -e "$S/posted" ] && grep -q '^::warning::' "$T/log" && pass "all green but the key is [$k]: nothing is recorded, with a warning, and the job stays green" \
    || fail "key [$k] still recorded: $(cat "$S/posted" 2>/dev/null)"
done
world; rm -rf "$S"/repos_*
[ "$(record "$HEAD" "$GREEN")" = 0 ] && grep -q "description=$IOS.$WFB " "$S/posted" && pass "the record step reads nothing from GitHub: it writes the key route handed it" || fail "the record step needed a lookup: $(cat "$T/log")"
world
[ "$(record "not-a-sha" "$GREEN")" = 0 ] && [ ! -e "$S/posted" ] && grep -q '^::warning::' "$T/log" && pass "a head that is not a sha records nothing, with a warning" || fail "a bad head still recorded"
world; : > "$S/post-fails"
[ "$(record "$HEAD" "$GREEN")" = 0 ] && grep -q '^::warning::' "$T/log" && pass "a refused write is a warning, not a red job on a green pull request" \
  || fail "a refused write was not reported: $(cat "$T/log")"

# CONTROL: a body that never skips makes every skip case above wrong, so they can fail.
cp "$T/tested.sh" "$T/tested.real"
printf 'echo "skip=false" >> "$GITHUB_OUTPUT"\n' > "$T/tested.sh"
world; [ "$(decide push main)" = "skip=false" ] && pass "CONTROL: with a body that never skips, the skip case comes out wrong" || fail "CONTROL: a never-skipping body still skipped"
# CONTROL, the dangerous direction: a body that ALWAYS skips makes every tests case wrong.
printf 'echo "skip=true" >> "$GITHUB_OUTPUT"\n' > "$T/tested.sh"
wrong=0
world; [ "$(decide pull_request x)" = "skip=false" ] || wrong=$((wrong + 1))
world; status "$HEAD" failure "$IOS.$WFB"; [ "$(decide push main)" = "skip=false" ] || wrong=$((wrong + 1))
world; stub "repos/owner/kosmos/commits/$MAIN/pulls" "[]"; [ "$(decide push main)" = "skip=false" ] || wrong=$((wrong + 1))
[ "$wrong" = 3 ] && pass "CONTROL: with a body that always skips, 3 of the cases that must test come out wrong" \
  || fail "CONTROL: an always-skipping body still passed $((3 - wrong)) of 3 cases that must test"
# CONTROL: the real body with its key comparison loosened to a prefix match accepts the longer record.
sed 's/\[ "\${rec%% \*}" = "\$key" \] || continue/case "${rec%% *}" in "$key"*) ;; *) continue ;; esac/' "$T/tested.real" > "$T/tested.sh"
if cmp -s "$T/tested.real" "$T/tested.sh"; then fail "CONTROL: the loosened body is the real one (the comparison line moved); this control proves nothing"
else world; status "$HEAD" success "$IOS.${WFB}0"
  [ "$(decide push main)" = "skip=true" ] && pass "CONTROL: with the comparison loosened to a prefix, the longer record is accepted, so that case can fail" \
    || fail "CONTROL: a prefix comparison still refused the longer record"
fi

# CONTROL: the real body with its status filter no longer asking for success accepts the red record.
sed 's/ and \.state == "success")/)/' "$T/tested.real" > "$T/tested.sh"
if cmp -s "$T/tested.real" "$T/tested.sh"; then fail "CONTROL: the filter without its state test is the real one (the filter moved); this control proves nothing"
else world; status "$HEAD" failure "$IOS.$WFB"
  [ "$(decide push main)" = "skip=true" ] && pass "CONTROL: with the state test taken out of the filter, a red record is accepted, so that case can fail" \
    || fail "CONTROL: a filter with no state test still refused the red record"
fi
# CONTROL: the real body with the merged test taken out accepts a record on an unmerged pull request.
sed 's/select(\.merged_at != null) | //' "$T/tested.real" > "$T/tested.sh"
if cmp -s "$T/tested.real" "$T/tested.sh"; then fail "CONTROL: the filter without its merged test is the real one; this control proves nothing"
else world; pulls "$HEAD" null
  [ "$(decide push main)" = "skip=true" ] && pass "CONTROL: with the merged test taken out, an unmerged pull request's record is accepted, so that case can fail" \
    || fail "CONTROL: a filter with no merged test still refused the unmerged pull request"
fi
# CONTROL: the real body no longer asking the run itself accepts a record whose run is going again.
sed 's/if \[ "\$now" = "completed success pull_request \$h \.github\/workflows\/ios\.yml" \]; then hit/if true; then hit/' "$T/tested.real" > "$T/tested.sh"
if cmp -s "$T/tested.real" "$T/tested.sh"; then fail "CONTROL: the body without its run check is the real one; this control proves nothing"
else world; run 77 in_progress null pull_request "$HEAD"
  [ "$(decide push main)" = "skip=true" ] && pass "CONTROL: with the run check taken out, a record whose run is going again is accepted, so that case can fail" \
    || fail "CONTROL: a body with no run check still refused the in-flight run"
fi
cp "$T/tested.real" "$T/tested.sh"

if [ "$fails" -ne 0 ]; then echo "test-ci-ios-treeskip-9889: $fails failed"; exit 1; fi
echo "test-ci-ios-treeskip-9889: all passed"
