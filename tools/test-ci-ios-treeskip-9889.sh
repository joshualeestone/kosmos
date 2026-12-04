#!/usr/bin/env bash
# kosmos#9889 (lever 4, C): ios.yml skips every Mac job of a push run on main ONLY when the commit came from a merged
# pull request whose green pull_request run recorded exactly main's key (the tree of ios/ plus the blob of ios.yml), and
# a green pull_request run records that key on the pull request's head. Everything else tests, as before. This runs the
# REAL bodies of both steps, taken from the parsed workflow, under GitHub's own shell flags, against a stub `gh` that
# answers from files; and pins the wiring: which jobs the skip reaches, and that the record needs every job green.
# Modelled on tools/test-ci-ios-route-8993.sh and the relay's deploy/test-ci-treeskip-8827.sh.
set -u
HERE="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
WF="$HERE/../.github/workflows/ios.yml"
T="$(mktemp -d "${TMPDIR:-/tmp}/test-ci-ios-treeskip-9889.XXXXXXXXXX")"; trap 'rm -rf "$T"' EXIT
fails=0
pass() { printf 'ok   %s\n' "$1"; }
fail() { printf 'FAIL %s\n' "$1"; fails=$((fails + 1)); }

if ! command -v ruby >/dev/null 2>&1; then
  echo "skip test-ci-ios-treeskip-9889: no ruby to parse YAML (test-ci-ios-route-8993 skips the same way)"; exit 0
fi
if ! ruby -ryaml -e '
  j = YAML.load_file(ARGV[0])["jobs"]
  r = j["route"] or raise "a route job"
  raise "route outputs skip from the tested step" unless r["outputs"]["skip"] == "${{ steps.tested.outputs.skip }}"
  raise "route may read statuses and pull requests, and write nothing" unless r["permissions"] == {"contents" => "read", "statuses" => "read", "pull-requests" => "read"}
  t = r["steps"].find { |x| x["id"] == "tested" } or raise "a tested step"
  raise "the tested step never pastes a value into its script" if t["run"].include?("${{")
  raise "the tested step reads the default branch through env" unless t["env"]["DEFAULT_BRANCH"] == "${{ github.event.repository.default_branch }}"
  want = "${{ !cancelled() && needs.route.outputs.skip != '"'"'true'"'"' }}"
  %w[build uibuild].each { |n| raise "#{n} needs route and is skipped only on its word" unless Array(j[n]["needs"]) == ["route"] && j[n]["if"] == want }
  %w[ui uikit].each { |n| raise "#{n} needs uibuild, so it is skipped with it, and has no condition of its own" unless Array(j[n]["needs"]) == ["uibuild"] && j[n]["if"].nil? }
  rec = j["tested"] or raise "a tested job"
  raise "the record needs every Mac job" unless Array(rec["needs"]).sort == %w[build ui uibuild uikit]
  raise "the record is written only by this repo'"'"'s own pull_request run, and only when its needs passed (no status function in its condition)" unless rec["if"] == "${{ github.event_name == '"'"'pull_request'"'"' && github.event.pull_request.head.repo.full_name == github.repository }}"
  raise "a failed record fails nothing" unless rec["continue-on-error"] == true
  raise "only the record job may write statuses" unless rec["permissions"] == {"contents" => "read", "statuses" => "write"}
  raise "no other job may write statuses" if j.any? { |n, x| n != "tested" && x["permissions"].to_s.include?("write") }
  s = rec["steps"][0]
  raise "the record step never pastes a value into its script" if s["run"].include?("${{")
  raise "the record goes on the pull request head" unless s["env"]["HEAD_SHA"] == "${{ github.event.pull_request.head.sha }}"
  File.write(ARGV[1], t["run"]); File.write(ARGV[2], s["run"])
' "$WF" "$T/tested.sh" "$T/record.sh" 2>"$T/rb.err"; then
  fail "ios.yml wiring: $(head -2 "$T/rb.err")"
else
  pass "ios.yml wiring (parsed): build and uibuild skip only on route's word, ui and uikit follow uibuild, the record needs all four and is the only job that may write a status"
fi

# A stub gh: answers `gh api <path> ...` from $STUB/<path with / and ? turned to _>; a missing file is a failed call.
# A POST is appended to $STUB/posted and answers its description.
mkdir -p "$T/bin" "$T/cwd"
cat > "$T/bin/gh" <<'STUB'
#!/bin/bash
[ "$1" = api ] || exit 2
shift
if [ "$1" = -X ]; then
  shift 2; path="$1"; shift
  printf '%s' "$path" >> "$STUB/posted"; for a in "$@"; do printf ' %s' "$a" >> "$STUB/posted"; done; printf '\n' >> "$STUB/posted"
  [ -e "$STUB/post-fails" ] && exit 1
  exit 0
fi
f="$STUB/$(printf '%s' "$1" | tr '/?=' '___')"
[ -f "$f" ] || exit 1
cat "$f"
STUB
chmod +x "$T/bin/gh"

IOS=1111111111111111111111111111111111111111
WFB=2222222222222222222222222222222222222222
MAIN=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
HEAD=bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb
HEAD2=cccccccccccccccccccccccccccccccccccccccc
RUN_URL=https://github.com/owner/kosmos/actions/runs/77
stub() { # <path> <answer>: what `gh api <path>` prints, already reduced as the step's --jq would
  printf '%s\n' "$2" > "$S/$(printf '%s' "$1" | tr '/?=' '___')"
}
world() { # a fresh stub world where main's commit came from one merged pull request whose record matches
  S="$T/stub.$RANDOM$RANDOM"; mkdir -p "$S"
  stub "repos/owner/kosmos/git/trees/$MAIN" "$IOS"
  stub "repos/owner/kosmos/contents/.github/workflows/ios.yml?ref=$MAIN" "$WFB"
  stub "repos/owner/kosmos/commits/$MAIN/pulls" "$HEAD"
  stub "repos/owner/kosmos/commits/$HEAD/status" "$IOS.$WFB $RUN_URL"
}
decide() { # <event> <ref name> -> "skip=<x>" as the REAL body wrote it, then its log in $T/log
  : > "$T/out"
  (cd "$T/cwd" && STUB="$S" GITHUB_EVENT_NAME="$1" GITHUB_REF_NAME="$2" DEFAULT_BRANCH=main GITHUB_REPOSITORY=owner/kosmos \
    GITHUB_SHA="$MAIN" GITHUB_OUTPUT="$T/out" GH_TOKEN=x PATH="$T/bin:/usr/bin:/bin" \
    bash --noprofile --norc -eo pipefail "$T/tested.sh" > "$T/log" 2>&1) || echo "EXIT $?" >> "$T/out"
  tr '\n' ' ' < "$T/out" | sed 's/ $//'
}
expect() { # <label> <want> <event> <ref>
  local got; got="$(decide "$3" "$4")"
  if [ "$got" = "$2" ]; then pass "$1"; else fail "$1: got [$got], want [$2]; log: $(head -3 "$T/log" | tr '\n' ' ')"; fi
}

world
expect "main, the merged pull request recorded exactly this key: skip" "skip=true" push main
grep -q "SKIPPED, NOT TESTED IN THIS RUN" "$T/log" && grep -q "$RUN_URL" "$T/log" && grep -q '^::notice::' "$T/log" \
  && pass "the skip is said as a notice, in the words NOT TESTED IN THIS RUN, with the run it relied on" \
  || fail "the skip did not name itself and the run it relied on: $(cat "$T/log")"
world; expect "a pull_request run never skips" "skip=false" pull_request 9845/merge
world; expect "a push to another branch never skips" "skip=false" push somebranch
world; expect "another event (workflow_dispatch) never skips" "skip=false" workflow_dispatch main
world; stub "repos/owner/kosmos/commits/$HEAD/status" "3333333333333333333333333333333333333333.$WFB $RUN_URL"
expect "the record holds another ios tree (a second iPhone change merged in between): tests" "skip=false" push main
world; stub "repos/owner/kosmos/commits/$HEAD/status" "$IOS.4444444444444444444444444444444444444444 $RUN_URL"
expect "the record holds another ios.yml: tests" "skip=false" push main
world; stub "repos/owner/kosmos/commits/$HEAD/status" ""
expect "the pull request has no record (its run was red, or a fork's): tests" "skip=false" push main
world; rm -f "$S/repos_owner_kosmos_commits_${HEAD}_status"
expect "the record cannot be read: tests" "skip=false" push main
world; stub "repos/owner/kosmos/commits/$MAIN/pulls" ""
expect "the commit came from no pull request (a direct push): tests" "skip=false" push main
world; rm -f "$S/repos_owner_kosmos_commits_${MAIN}_pulls"
expect "the pull request lookup fails: tests" "skip=false" push main
world; rm -f "$S/repos_owner_kosmos_git_trees_${MAIN}"
expect "main's ios tree cannot be read: tests" "skip=false" push main
grep -q '^::warning::' "$T/log" && pass "an unreadable tree is said as a warning" || fail "an unreadable tree was not said: $(cat "$T/log")"
world; stub "repos/owner/kosmos/git/trees/$MAIN" ""
stub "repos/owner/kosmos/commits/$HEAD/status" ".$WFB $RUN_URL"
expect "no ios folder at all, and a record with an empty tree: tests (an empty key matches nothing)" "skip=false" push main
world; stub "repos/owner/kosmos/git/trees/$MAIN" 'not-a-sha; touch pwned'
expect "a tree answer that is not a sha: tests, and nothing in it runs" "skip=false" push main
[ -e "$T/cwd/pwned" ] && fail "an answer's text was run as a command" || pass "an answer's text is never run"
world; stub "repos/owner/kosmos/contents/.github/workflows/ios.yml?ref=$MAIN" ""
expect "the workflow file cannot be read: tests" "skip=false" push main
world; stub "repos/owner/kosmos/commits/$MAIN/pulls" "$HEAD2
$HEAD"
stub "repos/owner/kosmos/commits/$HEAD2/status" "5555555555555555555555555555555555555555.$WFB $RUN_URL"
expect "two pull requests name the commit, the second one's record matches: skip" "skip=true" push main
world; stub "repos/owner/kosmos/commits/$HEAD/status" "$IOS.$WFB"
expect "a matching record with no run in it: skip, and the notice says the run was not recorded" "skip=true" push main
grep -q "that run: not recorded" "$T/log" && pass "a record with no run in it says the run was not recorded" || fail "a record with no run did not say so: $(cat "$T/log")"
world; stub "repos/owner/kosmos/commits/$HEAD/status" "$IOS.${WFB}0 $RUN_URL"
expect "a record one character longer than the key: tests (whole key only)" "skip=false" push main

# The record step: what a green pull_request run writes.
record() { # -> exit code; what it posted is in $S/posted
  (cd "$T/cwd" && STUB="$S" GITHUB_REPOSITORY=owner/kosmos GITHUB_SHA="$MAIN" HEAD_SHA="$1" GITHUB_SERVER_URL=https://github.com \
    GITHUB_RUN_ID=77 GH_TOKEN=x PATH="$T/bin:/usr/bin:/bin" bash --noprofile --norc -eo pipefail "$T/record.sh" > "$T/log" 2>&1); echo $?
}
world
[ "$(record "$HEAD")" = 0 ] && grep -q "^repos/owner/kosmos/statuses/$HEAD -f state=success -f context=ios-tested-tree -f description=$IOS.$WFB -f target_url=$RUN_URL " "$S/posted" \
  && pass "a green pull_request run records the key and its own run on the pull request's head" \
  || fail "the record was not written as main reads it: rc and post: $(cat "$S/posted" 2>/dev/null) log: $(cat "$T/log")"
# The two halves agree: what the record step wrote is what the tested step accepts.
desc="$(sed -n 's/.* -f description=\([^ ]*\) .*/\1/p' "$S/posted")"; url="$(sed -n 's/.* -f target_url=\([^ ]*\) .*/\1/p' "$S/posted")"
stub "repos/owner/kosmos/commits/$HEAD/status" "$desc $url"
expect "what the record step wrote is what main's step accepts" "skip=true" push main
world; rm -f "$S/repos_owner_kosmos_git_trees_${MAIN}"
[ "$(record "$HEAD")" != 0 ] && [ ! -e "$S/posted" ] && pass "a tree that cannot be read records nothing and says so" || fail "an unreadable tree still recorded: $(cat "$S/posted" 2>/dev/null)"
world
[ "$(record "not-a-sha")" != 0 ] && [ ! -e "$S/posted" ] && pass "a head that is not a sha records nothing" || fail "a bad head still recorded"
world; : > "$S/post-fails"
[ "$(record "$HEAD")" != 0 ] && grep -q '^::warning::' "$T/log" && pass "a refused write (a fork's token) ends non-zero with a warning; the job's continue-on-error keeps the run green" \
  || fail "a refused write was not reported: $(cat "$T/log")"

# CONTROL: a body that never skips makes every skip case above wrong, so they can fail.
cp "$T/tested.sh" "$T/tested.real"
printf 'echo "skip=false" >> "$GITHUB_OUTPUT"\n' > "$T/tested.sh"
world; [ "$(decide push main)" = "skip=false" ] && pass "CONTROL: with a body that never skips, the skip case comes out wrong" || fail "CONTROL: a never-skipping body still skipped"
# CONTROL, the dangerous direction: a body that ALWAYS skips makes every tests case wrong.
printf 'echo "skip=true" >> "$GITHUB_OUTPUT"\n' > "$T/tested.sh"
wrong=0
world; [ "$(decide pull_request x)" = "skip=false" ] || wrong=$((wrong + 1))
world; stub "repos/owner/kosmos/commits/$HEAD/status" ""; [ "$(decide push main)" = "skip=false" ] || wrong=$((wrong + 1))
world; stub "repos/owner/kosmos/commits/$MAIN/pulls" ""; [ "$(decide push main)" = "skip=false" ] || wrong=$((wrong + 1))
[ "$wrong" = 3 ] && pass "CONTROL: with a body that always skips, 3 of the cases that must test come out wrong" \
  || fail "CONTROL: an always-skipping body still passed $((3 - wrong)) of 3 cases that must test"
# CONTROL: the real body with its key comparison loosened to a prefix match accepts the longer record.
sed 's/if \[ "\${rec%% \*}" = "\$key" \]; then hit/if case "${rec%% *}" in "$key"*) true ;; *) false ;; esac; then hit/' "$T/tested.real" > "$T/tested.sh"
if cmp -s "$T/tested.real" "$T/tested.sh"; then fail "CONTROL: the loosened body is the real one (the comparison line moved); this control proves nothing"
else world; stub "repos/owner/kosmos/commits/$HEAD/status" "$IOS.${WFB}0 $RUN_URL"
  [ "$(decide push main)" = "skip=true" ] && pass "CONTROL: with the comparison loosened to a prefix, the longer record is accepted, so that case can fail" \
    || fail "CONTROL: a prefix comparison still refused the longer record"
fi

if [ "$fails" -ne 0 ]; then echo "test-ci-ios-treeskip-9889: $fails failed"; exit 1; fi
echo "test-ci-ios-treeskip-9889: all passed"
