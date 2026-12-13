#!/usr/bin/env bash
# kosmos#8993: ios.yml's route job sends `build` (logic tests + simulator build) to the self-hosted Mac ONLY when the repo
# variable KOSMOS_CI_IOS_JOBS names "build", test.yml's kill switch KOSMOS_CI_RUNNER is exactly `on`, and the code is this
# repo's own (a push, or a PR whose head repo is this repo). Everything else is macos-latest, as before. This runs the
# REAL decide step body, taken from the parsed workflow, under GitHub's own shell flags, with each input; and pins the
# wiring: route on ubuntu, build needing route and taking its choice, the UI jobs still on macos-latest.
# Modelled on tools/test-ci-runner-route-5488.sh (test.yml's routing).
set -u
HERE="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
WF="$HERE/../.github/workflows/ios.yml"
T="$(mktemp -d "${TMPDIR:-/tmp}/test-ci-ios-route-8993.XXXXXXXXXX")"; trap 'rm -rf "$T"' EXIT
fails=0
pass() { printf 'ok   %s\n' "$1"; }
fail() { printf 'FAIL %s\n' "$1"; fails=$((fails + 1)); }

if ! command -v ruby >/dev/null 2>&1; then
  echo "skip test-ci-ios-route-8993: no ruby to parse YAML (test-ci-runner-route-5488 skips the same way)"; exit 0
fi
if ! ruby -ryaml -e '
  j = YAML.load_file(ARGV[0])["jobs"]
  r = j["route"] or raise "a route job"
  raise "route runs on ubuntu" unless r["runs-on"] == "ubuntu-latest"
  raise "route outputs build_runner" unless r["outputs"]["build_runner"] == "${{ steps.decide.outputs.build_runner }}"
  d = r["steps"].find { |x| x["id"] == "decide" } or raise "a decide step"
  {"CI_RUNNER" => "${{ vars.KOSMOS_CI_RUNNER }}", "CI_IOS_JOBS" => "${{ vars.KOSMOS_CI_IOS_JOBS }}",
   "CI_IOS_LABEL" => "${{ vars.KOSMOS_CI_IOS_LABEL }}",
   "EVENT_NAME" => "${{ github.event_name }}", "HEAD_REPO" => "${{ github.event.pull_request.head.repo.full_name }}",
   "THIS_REPO" => "${{ github.repository }}"}.each { |k, v| raise "decide reads #{k} from #{v}" unless d["env"][k] == v }
  raise "decide never pastes a variable into its script" if d["run"].include?("${{")
  b = j["build"]
  raise "build needs route" unless Array(b["needs"]) == ["route"]
  raise "build takes route'"'"'s choice, macos-latest if route gave none" unless b["runs-on"] == %q{${{ fromJSON(needs.route.outputs.build_runner || '"'"'"macos-latest"'"'"') }}}
  raise "build runs even when route failed (it then falls back), never when the run is cancelled, and not when route found the tree already tested (kosmos#9889)" unless b["if"] == "${{ !cancelled() && needs.route.outputs.skip != '"'"'true'"'"' }}"
  pre = b["steps"].find { |x| x["name"].to_s.include?("self-hosted Mac can build") } or raise "a self-hosted preflight step"
  raise "the preflight runs only on a self-hosted runner" unless pre["if"] == "${{ runner.environment == '"'"'self-hosted'"'"' }}"
  %w[xcodebuild\ -version -checkFirstLaunchStatus simctl\ list\ runtimes KOSMOS_CI_IOS_JOBS].each { |w| raise "the preflight checks #{w}" unless pre["run"].include?(w.delete("\\")) }
  raise "build state of the archive stays in RUNNER_TEMP" unless b["steps"].any? { |x| x["run"].to_s.include?("archive") && x["run"].to_s.include?(%q{-derivedDataPath "$RUNNER_TEMP/archive-dd"}) }
  raise "uibuild stays on macos-latest" unless j["uibuild"]["runs-on"] == "macos-latest"
  # kosmos#11018: each UI half takes route'"'"'s choice for that half, macos-latest if route gave none (route failed).
  { "ui" => %w[ui1_runner ui2_runner], "uikit" => %w[uikit1_runner uikit2_runner] }.each { |n, (a, b)|
    raise "route outputs #{a} and #{b}" unless r["outputs"][a] == "${{ steps.decide.outputs.#{a} }}" && r["outputs"][b] == "${{ steps.decide.outputs.#{b} }}"
    raise "#{n} needs route (for where) and uibuild" unless Array(j[n]["needs"]) == ["route", "uibuild"]
    want = %Q{${{ fromJSON(matrix.shard == '"'"'1/2'"'"' && (needs.route.outputs.#{a} || '"'"'"macos-latest"'"'"') || (needs.route.outputs.#{b} || '"'"'"macos-latest"'"'"')) }}}
    raise "#{n} runs each half where route said, macos-latest if route gave none" unless j[n]["runs-on"] == want
    raise "#{n}'"'"'s if never reads route, so a failed route skips no half" if j[n]["if"].include?("needs.route")
    raise "#{n} has its shards 1/2 and 2/2" unless j[n]["strategy"]["matrix"]["shard"] == ["1/2", "2/2"]
    pf = j[n]["steps"].find { |x| x["name"].to_s.include?("self-hosted Mac can run the UI tests") } or raise "#{n} has a self-hosted preflight"
    raise "#{n}'"'"'s preflight runs only on a self-hosted runner" unless pf["if"] == "${{ runner.environment == '"'"'self-hosted'"'"' }}"
    %w[xcodebuild\ -version -checkFirstLaunchStatus simctl\ list\ runtimes KOSMOS_CI_IOS_JOBS].each { |w| raise "#{n}'"'"'s preflight checks #{w}" unless pf["run"].include?(w.delete("\\")) }
  }
  File.write(ARGV[1], d["run"])
' "$WF" "$T/decide.sh" 2>"$T/rb.err"; then
  fail "ios.yml wiring: $(head -2 "$T/rb.err")"
else
  pass "ios.yml wiring (parsed): route on ubuntu reads both variables and the head repo through env; build needs it and takes its choice; uibuild stays on macos-latest; each ui and uikit half takes route's choice for it (kosmos#11018)"
fi

SELF='["self-hosted","macOS","arm64","kosmos-ci"]'
HOSTED='"macos-latest"'
route() { # <CI_RUNNER> <CI_IOS_JOBS> <EVENT_NAME> <HEAD_REPO> [CI_IOS_LABEL] -> build_runner, as the REAL body wrote it
  : > "$T/out"; : > "$T/log"; mkdir -p "$T/cwd"
  # LC_ALL is pinned to a UTF-8 locale (review round 1): there the range a-z also takes capitals, so the kosmos-ci-IOS
  # case below can fail wherever that locale is installed (every Mac; measured in review rounds 1 and 2). Where it is
  # not, bash falls back to C and that one case cannot fail there.
  (cd "$T/cwd" && LC_ALL=en_US.UTF-8 CI_RUNNER="$1" CI_IOS_JOBS="$2" CI_IOS_LABEL="${5-}" EVENT_NAME="$3" HEAD_REPO="$4" THIS_REPO=owner/kosmos \
    GITHUB_OUTPUT="$T/out" PATH="/usr/bin:/bin" bash --noprofile --norc -eo pipefail "$T/decide.sh" >"$T/log" 2>&1) || echo "EXIT $?" >> "$T/out"
  sed -n 's/^build_runner=//p' "$T/out"; grep '^EXIT' "$T/out" || true
}
expect() { # <label> <want> <CI_RUNNER> <CI_IOS_JOBS> <EVENT_NAME> <HEAD_REPO> [CI_IOS_LABEL]
  local got; got="$(route "$3" "$4" "$5" "$6" "${7-}")"
  if [ "$got" = "$2" ]; then pass "$1"; else fail "$1: got [$got], want [$2]"; fi
}
OWN=owner/kosmos
expect "a push to main, both switches on: the self-hosted Mac"                   "$SELF"   on build   push         ""
expect "this repo's own PR, both on: the self-hosted Mac"                        "$SELF"   on build   pull_request "$OWN"
expect "a fork's PR, both on: macos-latest (the job guard backs this)"           "$HOSTED" on build   pull_request someone/kosmos
expect "a PR with no head repo (deleted fork): macos-latest"                     "$HOSTED" on build   pull_request ""
expect "KOSMOS_CI_IOS_JOBS unset: macos-latest, as before"                       "$HOSTED" on ""      push         ""
expect "the kill switch off: macos-latest even when build is named"              "$HOSTED" off build  push         ""
expect "the kill switch unset: macos-latest"                                     "$HOSTED" ""  build  push         ""
expect "the kill switch spelled On: macos-latest (exactly on)"                   "$HOSTED" On  build  push         ""
expect "a list naming build among others: the self-hosted Mac"                   "$SELF"   on "uibuild, build" push    ""
expect "a comma list with no space: the self-hosted Mac"                         "$SELF"   on "uibuild,build"  push    ""
expect "whole tokens only: builds names nothing"                                 "$HOSTED" on builds  push         ""
expect "whole tokens only: xbuild names nothing"                                 "$HOSTED" on xbuild  push         ""
touch "$T/cwd/build"   # a file named build where the body runs: an unquoted * would expand to it without set -f
expect "a glob is kept literal (set -f), even beside a file named build"          "$HOSTED" on '*'     push         ""
rm -f "$T/cwd/build"
expect "another event (workflow_dispatch): macos-latest"                         "$HOSTED" on build   workflow_dispatch ""
expect "shell syntax in the list runs nothing: macos-latest"                     "$HOSTED" on '$(touch pwned);build;x' push ""
[ -e "$T/cwd/pwned" ] && fail "the list's text was run as a command" || pass "the list's text is never run"

# One logic build at a time: KOSMOS_CI_IOS_LABEL names the label asked for instead of kosmos-ci.
ONE='["self-hosted","macOS","arm64","kosmos-ci-ios"]'
expect "a label named: the routed build asks for it instead of kosmos-ci"         "$ONE"    on build   push         ""      kosmos-ci-ios
expect "a label named, this repo's own PR: the same"                              "$ONE"    on build   pull_request "$OWN"  kosmos-ci-ios
expect "a label with digits and dashes counts"       '["self-hosted","macOS","arm64","kosmos-ci-mac-2"]' on build push ""   kosmos-ci-mac-2
expect "a label named but build not named: macos-latest (the label routes nothing)" "$HOSTED" on ""     push         ""      kosmos-ci-ios
expect "a label named, the kill switch off: macos-latest"                         "$HOSTED" off build  push         ""      kosmos-ci-ios
expect "a label named, a fork's PR: macos-latest"                                 "$HOSTED" on build   pull_request someone/kosmos kosmos-ci-ios
for bad in macos-latest kosmos-ci- kosmos-ci-IOS 'kosmos-ci-a","ubuntu-latest' 'kosmos-ci-a b' 'kosmos-ci-$(touch pwned2)' ubuntu-latest 'kosmos-ci-a
"x'; do
  expect "a label that is not kosmos-ci-<lower-case letters, digits, dashes> is not used: kosmos-ci" "$SELF" on build push "" "$bad"
done
[ -e "$T/cwd/pwned2" ] && fail "the label's text was run as a command" || pass "the label's text is never run"
# Review round 2: a value saved with a trailing newline is the same label (the runner check reads it that way too).
expect "a label with a trailing newline is that label"                             "$ONE"    on build   push         ""      "kosmos-ci-ios
"
expect "a label with two trailing newlines is that label"                          "$ONE"    on build   push         ""      "kosmos-ci-ios

"
# The warning is said when a refused value matters (the build is routed) and not otherwise.
route on build push "" macos-latest >/dev/null; grep -q '^::warning::KOSMOS_CI_IOS_LABEL is set but is not' "$T/log" && pass "a refused label on a routed build is a warning on the run" || fail "no warning for a refused label on a routed build: $(head -3 "$T/log")"
route off build push "" macos-latest >/dev/null; grep -q '::warning::' "$T/log" && fail "a refused label warned on a build that is not routed (kill switch off)" || pass "a refused label on a build that is not routed says nothing"
route on build push "" kosmos-ci-ios >/dev/null; grep -q '::warning::' "$T/log" && fail "an accepted label warned" || pass "an accepted label says nothing"
# CONTROL for the label cases: the body with its label line taken out gives kosmos-ci for a named label, so they can fail.
cp "$T/decide.sh" "$T/decide.real"; grep -v 'label="\$CI_IOS_LABEL"' "$T/decide.real" > "$T/decide.sh"
if cmp -s "$T/decide.sh" "$T/decide.real"; then fail "CONTROL: the label line was not found in the body, so the control changed nothing"
elif [ "$(route on build push "" kosmos-ci-ios)" = "$SELF" ]; then pass "CONTROL: without the label line a named label is ignored (kosmos-ci), so the label cases can fail"
else fail "CONTROL: without the label line the named label was still used"; fi
cp "$T/decide.real" "$T/decide.sh"

# CONTROL: a body that never routes makes each self-hosted case above give the wrong answer, so they can fail.
printf 'echo "build_runner=\\"macos-latest\\"" >> "$GITHUB_OUTPUT"\n' > "$T/decide.sh"
wrong=0
for args in "on build push x" "on build pull_request owner/kosmos" "on uibuild,build push x"; do
  set -- $args; [ "$4" = x ] && h="" || h="$4"
  [ "$(route "$1" "$2" "$3" "$h")" = "$SELF" ] || wrong=$((wrong + 1))
done
[ "$wrong" = 3 ] && pass "CONTROL: with a body that never routes, all 3 self-hosted cases come out wrong" \
  || fail "CONTROL: a never-routing body still passed $((3 - wrong)) of the 3 self-hosted cases"

# CONTROL, the dangerous direction (review round 2): a body that ALWAYS routes to the self-hosted Mac makes every
# macos-latest case wrong, so the cases that keep a fork, a switched-off machine or another event off it can fail.
printf '%s\n' "echo 'build_runner=$SELF' >> \"\$GITHUB_OUTPUT\"" > "$T/decide.sh"
wrong=0
for args in "on build pull_request someone/kosmos" "on build pull_request x" "off build push x" "x build push x" "on x push x" "on build workflow_dispatch x"; do
  set -- $args; c="$1"; [ "$c" = x ] && c=""; j="$2"; [ "$j" = x ] && j=""; h="$4"; [ "$h" = x ] && h=""
  [ "$(route "$c" "$j" "$3" "$h")" = "$HOSTED" ] || wrong=$((wrong + 1))
done
[ "$wrong" = 6 ] && pass "CONTROL: with a body that always routes, all 6 macos-latest cases (fork, no head, off, unset, no list, dispatch) come out wrong" \
  || fail "CONTROL: an always-routing body still passed $((6 - wrong)) of the 6 macos-latest cases"

cp "$T/decide.real" "$T/decide.sh"   # the real body again: the controls above left a stand-in here
# kosmos#11018: each UI half, one token each. shards <CI_RUNNER> <CI_IOS_JOBS> <EVENT_NAME> <HEAD_REPO> [CI_IOS_LABEL] prints
# "build ui1 ui2 uikit1 uikit2", each S (self-hosted) or H (macos-latest), as the REAL body wrote them.
shards() {
  : > "$T/out"; mkdir -p "$T/cwd"
  (cd "$T/cwd" && LC_ALL=en_US.UTF-8 CI_RUNNER="$1" CI_IOS_JOBS="$2" CI_IOS_LABEL="${5-}" EVENT_NAME="$3" HEAD_REPO="$4" THIS_REPO=owner/kosmos \
    GITHUB_OUTPUT="$T/out" PATH="/usr/bin:/bin" bash --noprofile --norc -eo pipefail "$T/decide.sh" >"$T/log" 2>&1) || { echo "EXIT $?"; return; }
  local o="" k v
  for k in build ui1 ui2 uikit1 uikit2; do
    v="$(sed -n "s/^${k}_runner=//p" "$T/out")"
    case "$v" in '"macos-latest"') o="$o H" ;; '["self-hosted","macOS","arm64","kosmos-ci"]'|'["self-hosted","macOS","arm64","kosmos-ci-ios"]') o="$o S" ;; *) o="$o ?[$v]" ;; esac
  done
  echo "${o# }"
}
sexpect() { # <label> <want> <args for shards>
  local label="$1" want="$2" got; shift 2; got="$(shards "$@")"
  if [ "$got" = "$want" ]; then pass "$label"; else fail "$label: got [$got], want [$want]"; fi
}
sexpect "kosmos#11018 nothing named: every half on macos-latest"                     "H H H H H" on ""                push ""
sexpect "kosmos#11018 build alone (today's value): no UI half moves"                  "S H H H H" on build             push ""
sexpect "kosmos#11018 uikit-1 alone: only that half on the self-hosted Mac"           "H H H S H" on uikit-1           push ""
sexpect "kosmos#11018 build,uikit-1 on this repo's own PR: those two"                 "S H H S H" on "build,uikit-1"   pull_request "$OWN"
sexpect "kosmos#11018 every half named: all five"                                     "S S S S S" on "build ui-1 ui-2 uikit-1 uikit-2" push ""
sexpect "kosmos#11018 ui-2 alone: only that half"                                     "H H S H H" on ui-2              push ""
sexpect "kosmos#11018 a bare job name names no half (uikit, ui)"                      "H H H H H" on "uikit,ui"        push ""
sexpect "kosmos#11018 whole tokens only: uikit-12 and xuikit-1 name nothing"           "H H H H H" on "uikit-12,xuikit-1" push ""
sexpect "kosmos#11018 a fork's PR: no half moves"                                     "H H H H H" on "uikit-1,ui-1"    pull_request someone/kosmos
sexpect "kosmos#11018 the kill switch off: no half moves"                             "H H H H H" off "uikit-1,ui-1"   push ""
sexpect "kosmos#11018 a routed half asks for the named label too"                     "H H H S H" on uikit-1           push "" kosmos-ci-ios
grep -q '^UI shards run on: ' "$T/log" && pass "kosmos#11018 the log names where each UI half runs" || fail "kosmos#11018 no 'UI shards run on' line: $(head -2 "$T/log")"
shards on "uikit-1" push "" macos-latest >/dev/null; grep -q '^::warning::KOSMOS_CI_IOS_LABEL is set but is not' "$T/log" && pass "kosmos#11018 a refused label warns when only a UI half is routed" || fail "kosmos#11018 no warning for a refused label on a routed UI half"
# CONTROL: the body with its uikit-1 line taken out leaves that half on macos-latest, so the cases above can fail.
grep -v 'uikit-1) uikit1=' "$T/decide.real" > "$T/decide.sh"
if cmp -s "$T/decide.sh" "$T/decide.real"; then fail "kosmos#11018 CONTROL: the uikit-1 line was not found, so the control changed nothing"
elif [ "$(shards on uikit-1 push "")" = "H H H H H" ]; then pass "kosmos#11018 CONTROL: without its line, uikit-1 moves nothing, so the half cases can fail"
else fail "kosmos#11018 CONTROL: without its line uikit-1 still moved a half"; fi
cp "$T/decide.real" "$T/decide.sh"

if [ "$fails" -ne 0 ]; then echo "test-ci-ios-route-8993: $fails failed"; exit 1; fi
echo "test-ci-ios-route-8993: all passed"
