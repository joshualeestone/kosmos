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
# The wiring check, kept in RB so the mutants below can run the same check on a changed copy.
RB='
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
  # kosmos#11018: each UI part takes route'"'"'s choice for that part, macos-latest if route gave none (route failed).
  # kosmos#11896: three parts per arm, 1/3 2/3 3/3 (halves before).
  { "ui" => %w[ui1_runner ui2_runner ui3_runner], "uikit" => %w[uikit1_runner uikit2_runner uikit3_runner] }.each { |n, (a, b, c)|
    raise "route outputs #{a}, #{b} and #{c}" unless [a, b, c].all? { |o| r["outputs"][o] == "${{ steps.decide.outputs.#{o} }}" }
    raise "#{n} needs route (for where) and uibuild" unless Array(j[n]["needs"]) == ["route", "uibuild"]
    want = %Q{${{ fromJSON(matrix.shard == '"'"'1/3'"'"' && (needs.route.outputs.#{a} || '"'"'"macos-latest"'"'"') || matrix.shard == '"'"'2/3'"'"' && (needs.route.outputs.#{b} || '"'"'"macos-latest"'"'"') || (needs.route.outputs.#{c} || '"'"'"macos-latest"'"'"')) }}}
    raise "#{n} runs each part where route said, macos-latest if route gave none" unless j[n]["runs-on"] == want
    raise "#{n}'"'"'s if never reads route, so a failed route skips no half" if j[n]["if"].include?("needs.route")
    raise "#{n} has its shards 1/3, 2/3 and 3/3" unless j[n]["strategy"]["matrix"]["shard"] == ["1/3", "2/3", "3/3"]
    pf = j[n]["steps"].find { |x| x["name"].to_s.include?("self-hosted Mac can run the UI tests") } or raise "#{n} has a self-hosted preflight"
    raise "#{n}'"'"'s preflight runs only on a self-hosted runner" unless pf["if"] == "${{ runner.environment == '"'"'self-hosted'"'"' }}"
    %w[xcodebuild\ -version -checkFirstLaunchStatus simctl\ list\ runtimes KOSMOS_CI_IOS_JOBS ConnectHardwareKeyboard kosmos-ui-sample- ps\ -p].each { |w| raise "#{n}'"'"'s preflight checks #{w}" unless pf["run"].include?(w.delete("\\")) }
  }
  File.write(ARGV[1], d["run"])
  raise "ui and uikit run the same preflight (only ui'"'"'s copy is run below)" unless j["uikit"]["steps"][1]["run"] == j["ui"]["steps"][1]["run"] && j["uikit"]["steps"][1]["name"] == j["ui"]["steps"][1]["name"]
  File.write(ARGV[2], j["ui"]["steps"][1]["run"]) if ARGV[2]
'
if ! ruby -ryaml -e "$RB" "$WF" "$T/decide.sh" "$T/preflight.sh" 2>"$T/rb.err"; then
  fail "ios.yml wiring: $(head -2 "$T/rb.err")"
else
  pass "ios.yml wiring (parsed): route on ubuntu reads both variables and the head repo through env; build needs it and takes its choice; uibuild stays on macos-latest; each ui and uikit part takes route's choice for it (kosmos#11018, #11896)"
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
# kosmos#11018: each UI part, one token each. shards <CI_RUNNER> <CI_IOS_JOBS> <EVENT_NAME> <HEAD_REPO> [CI_IOS_LABEL] prints
# "build ui1 ui2 ui3 uikit1 uikit2 uikit3" (three parts per arm since kosmos#11896), each S (self-hosted) or H
# (macos-latest), as the REAL body wrote them.
shards() {
  : > "$T/out"; mkdir -p "$T/cwd"
  (cd "$T/cwd" && LC_ALL=en_US.UTF-8 CI_RUNNER="$1" CI_IOS_JOBS="$2" CI_IOS_LABEL="${5-}" EVENT_NAME="$3" HEAD_REPO="$4" THIS_REPO=owner/kosmos \
    GITHUB_OUTPUT="$T/out" PATH="/usr/bin:/bin" bash --noprofile --norc -eo pipefail "$T/decide.sh" >"$T/log" 2>&1) || { echo "EXIT $?"; return; }
  local o="" k v
  for k in build ui1 ui2 ui3 uikit1 uikit2 uikit3; do
    v="$(sed -n "s/^${k}_runner=//p" "$T/out")"
    case "$v" in '"macos-latest"') o="$o H" ;; '["self-hosted","macOS","arm64","kosmos-ci"]') o="$o S" ;; '["self-hosted","macOS","arm64","kosmos-ci-ios"]') o="$o L" ;; *) o="$o ?[$v]" ;; esac
  done
  echo "${o# }"
}
sexpect() { # <label> <want> <args for shards>
  local label="$1" want="$2" got; shift 2; got="$(shards "$@")"
  if [ "$got" = "$want" ]; then pass "$label"; else fail "$label: got [$got], want [$want]"; fi
}
sexpect "kosmos#11018 nothing named: every part on macos-latest"                     "H H H H H H H" on ""                push ""
sexpect "kosmos#11018 build alone (today's value): no UI part moves"                  "S H H H H H H" on build             push ""
sexpect "kosmos#11018 uikit-1 alone: only that part on the self-hosted Mac"           "H H H H S H H" on uikit-1           push ""
sexpect "kosmos#11018 build,uikit-1 on this repo's own PR: those two"                 "S H H H S H H" on "build,uikit-1"   pull_request "$OWN"
sexpect "kosmos#11018 every part named: all seven"                                    "S S S S S S S" on "build ui-1 ui-2 ui-3 uikit-1 uikit-2 uikit-3" push ""
sexpect "kosmos#11018 ui-2 alone: only that part"                                     "H H S H H H H" on ui-2              push ""
sexpect "kosmos#11018 a bare job name names no part (uikit, ui)"                      "H H H H H H H" on "uikit,ui"        push ""
sexpect "kosmos#11018 whole tokens only: uikit-12 and xuikit-1 name nothing"           "H H H H H H H" on "uikit-12,xuikit-1" push ""
sexpect "kosmos#11018 a fork's PR: no part moves"                                     "H H H H H H H" on "uikit-1,ui-1"    pull_request someone/kosmos
sexpect "kosmos#11018 the kill switch off: no part moves"                             "H H H H H H H" off "uikit-1,ui-1"   push ""
sexpect "kosmos#11018 a routed part asks for the named label too (L, not kosmos-ci)"   "H H H H L H H" on uikit-1           push "" kosmos-ci-ios
sexpect "kosmos#11018 build and a part with the label: both ask for it"               "L H H H L H H" on "build uikit-1"   push "" kosmos-ci-ios
sexpect "kosmos#11896 ui-3 alone: only the plain arm's third part"                   "H H H S H H H" on ui-3              push ""
sexpect "kosmos#11896 uikit-3 alone: only the UIKit arm's third part"                 "H H H H H H S" on uikit-3           push ""
sexpect "kosmos#11896 a third part's token on a fork's PR: nothing moves"            "H H H H H H H" on "ui-3,uikit-3"    pull_request someone/kosmos
grep -q '^UI shards run on: ' "$T/log" && pass "kosmos#11018 the log names where each UI part runs" || fail "kosmos#11018 no 'UI shards run on' line: $(head -2 "$T/log")"
shards on "uikit-1" push "" macos-latest >/dev/null; grep -q '^::warning::KOSMOS_CI_IOS_LABEL is set but is not' "$T/log" && pass "kosmos#11018 a refused label warns when only a UI part is routed" || fail "kosmos#11018 no warning for a refused label on a routed UI half"
# kosmos#11896: a third part counts in that warning too (its variables are in the comparison).
shards on "ui-3" push "" macos-latest >/dev/null; grep -q '^::warning::KOSMOS_CI_IOS_LABEL is set but is not' "$T/log" && pass "kosmos#11896 a refused label warns when only ui-3 is routed" || fail "kosmos#11896 no warning for a refused label with only ui-3 routed: $(head -2 "$T/log")"
shards on "uikit-3" push "" macos-latest >/dev/null; grep -q '^::warning::KOSMOS_CI_IOS_LABEL is set but is not' "$T/log" && pass "kosmos#11896 a refused label warns when only uikit-3 is routed" || fail "kosmos#11896 no warning for a refused label with only uikit-3 routed: $(head -2 "$T/log")"
# CONTROL: the body with its uikit-1 line taken out leaves that half on macos-latest, so the cases above can fail.
grep -v 'uikit-1) uikit1=' "$T/decide.real" > "$T/decide.sh"
if cmp -s "$T/decide.sh" "$T/decide.real"; then fail "kosmos#11018 CONTROL: the uikit-1 line was not found, so the control changed nothing"
elif [ "$(shards on uikit-1 push "")" = "H H H H H H H" ]; then pass "kosmos#11018 CONTROL: without its line, uikit-1 moves nothing, so the half cases can fail"
else fail "kosmos#11018 CONTROL: without its line uikit-1 still moved a half"; fi
# kosmos#11896 CONTROL: the body without the line that writes ui3_runner leaves the third part with no runner, so the
# ui-3 case above can fail.
sed 's/echo "ui3_runner=$ui3" >> "$GITHUB_OUTPUT"; //' "$T/decide.real" > "$T/decide.sh"
if cmp -s "$T/decide.sh" "$T/decide.real"; then fail "kosmos#11896 CONTROL: the ui3_runner line was not found, so the control changed nothing"
elif [ "$(shards on ui-3 push "")" != "H H H S H H H" ]; then pass "kosmos#11896 CONTROL: without its output line, ui-3's case reads differently, so it can fail"
else fail "kosmos#11896 CONTROL: without its output line ui-3 still read as routed"; fi
cp "$T/decide.real" "$T/decide.sh"

# kosmos#11018: the wiring check can fail. Each mutant is a copy of ios.yml with one change the check must refuse.
wmut() { # <label> <python replace: old> <new> <words the check must refuse it with>
  python3 -c 'import sys; s=open(sys.argv[1]).read(); assert s.count(sys.argv[2]) >= 1; open(sys.argv[3], "w").write(s.replace(sys.argv[2], sys.argv[4], 1))' "$WF" "$2" "$T/mut.yml" "$3" 2>/dev/null \
    || { fail "$1: the mutant text was not found in ios.yml, so it tests nothing"; return; }
  if ruby -ryaml -e "$RB" "$T/mut.yml" "$T/mut-decide.sh" 2>"$T/mut.err"; then fail "$1: the wiring check passed a broken workflow"
  elif grep -qF "$4" "$T/mut.err"; then pass "$1: the wiring check refuses it, for that reason"
  else fail "$1: refused, but not for the change made: $(head -1 "$T/mut.err")"; fi
}
wmut "kosmos#11018 MUTANT uikit's halves swapped" "(needs.route.outputs.uikit1_runner || " "(needs.route.outputs.uikit2_runner || " "uikit runs each part where route said"
wmut "kosmos#11896 MUTANT uikit's third part takes the second's runner" "(needs.route.outputs.uikit3_runner || " "(needs.route.outputs.uikit2_runner || " "uikit runs each part where route said"
wmut "kosmos#11896 MUTANT ui back in two halves" 'shard: ["1/3", "2/3", "3/3"]' 'shard: ["1/2", "2/2"]' "ui has its shards 1/3, 2/3 and 3/3"
wmut "kosmos#11018 MUTANT ui's if reads route" "    needs: [route, uibuild]
    if: \${{ !cancelled() && needs.uibuild.result == 'success' }}" "    needs: [route, uibuild]
    if: \${{ !cancelled() && needs.uibuild.result == 'success' && needs.route.result == 'success' }}" "ui's if never reads route"
wmut "kosmos#11018 MUTANT a half with no macos-latest fallback" "(needs.route.outputs.ui2_runner || '\"macos-latest\"')" "(needs.route.outputs.ui2_runner)" "ui runs each part where route said"

# kosmos#11018: the self-hosted preflight, run for real with a stand-in xcrun, xcodebuild and defaults.
mkdir -p "$T/bin"
cat > "$T/bin/xcrun" <<'STUB'
#!/bin/bash
case "$1 $2 $3" in
  "simctl list runtimes") echo "iOS 26.5 (26.5 - 23F77) - com.apple.CoreSimulator.SimRuntime.iOS-26-5" ;;
  "simctl list devices") printf '%s\n' "== Devices ==" "-- iOS 26.5 --" \
      "    kosmos-ui-sample-999999-again (AAAAAAAA-1111-2222-3333-444444444444) (Booted) " \
      "    kosmos-ui-sample-$LIVEPID (DDDDDDDD-1111-2222-3333-444444444444) (Booted) " \
      "    kosmos-ui-sample-999998-warm (EEEEEEEE-1111-2222-3333-444444444444) (Shutdown) " \
      "    kosmos-ui-sample-$REUSEDPID (FFFFFFFF-1111-2222-3333-444444444444) (Shutdown) " \
      "    iPhone 17 (BBBBBBBB-1111-2222-3333-444444444444) (Shutdown) " \
      "    my-kosmos-ui-sample-1 (CCCCCCCC-1111-2222-3333-444444444444) (Shutdown) " ;;
  "simctl shutdown EEEEEEEE"*) echo "$2 $3" >> "$STUBLOG"; echo "Unable to shutdown device in current state: Shutdown" >&2; exit 149 ;;
  "simctl delete "*|"simctl shutdown "*) echo "$2 $3" >> "$STUBLOG" ;;
esac
exit 0
STUB
printf '#!/bin/bash\nexit 0\n' > "$T/bin/xcodebuild"
printf '#!/bin/bash\n[ "$3" = ConnectHardwareKeyboard ] && [ -n "${KBD:-}" ] && echo "$KBD" && exit 0\nexit 1\n' > "$T/bin/defaults"
chmod +x "$T/bin/xcrun" "$T/bin/xcodebuild" "$T/bin/defaults"
# A live UI test script (its command line names ui-sample), blocked on a fifo until the end of the file; and this
# test's own shell, a live process that is NOT the script (a reused pid).
mkfifo "$T/hold"; printf 'read -r _ < "%s"\n' "$T/hold" > "$T/ui-sample.sh"
bash "$T/ui-sample.sh" & UIPID=$!
trap 'echo > "$T/hold" 2>/dev/null; wait "$UIPID" 2>/dev/null; rm -rf "$T"' EXIT
pre() { : > "$T/stub.log"; (cd "$T/cwd" && KBD="${1-}" STUBLOG="$T/stub.log" LIVEPID=$UIPID REUSEDPID=$$ RUNNER_NAME=r1 PATH="$T/bin:/usr/bin:/bin" bash --noprofile --norc -e "$T/preflight.sh" >"$T/log" 2>&1); echo $?; }
rc="$(pre)"
if [ "$rc" = 0 ] && [ "$(sort -u "$T/stub.log")" = "delete AAAAAAAA-1111-2222-3333-444444444444
delete EEEEEEEE-1111-2222-3333-444444444444
delete FFFFFFFF-1111-2222-3333-444444444444
shutdown AAAAAAAA-1111-2222-3333-444444444444
shutdown EEEEEEEE-1111-2222-3333-444444444444
shutdown FFFFFFFF-1111-2222-3333-444444444444" ]; then pass "kosmos#11018 the preflight deletes the leftover kosmos-ui-sample simulators (pid gone, or reused by another process; booted, and shut down where shutdown fails as simctl's does), rc 0, and no other device (a live UI test script's, iPhone 17 and my-kosmos-ui-sample-1 kept)"
else fail "kosmos#11018 preflight sweep: rc $rc, touched: $(tr '\n' ' ' < "$T/stub.log")"; fi
# CONTROL: without its sweep loop the preflight touches nothing, so the case above can fail.
cp "$T/preflight.sh" "$T/preflight.real"; awk '/simctl list devices/ {skip=1} !skip {print} skip && /^ *done$/ {skip=0}' "$T/preflight.real" > "$T/preflight.sh"
if cmp -s "$T/preflight.sh" "$T/preflight.real"; then fail "kosmos#11018 CONTROL: the sweep line was not found"
else rc="$(pre)"; [ ! -s "$T/stub.log" ] && pass "kosmos#11018 CONTROL: without the sweep line no simulator is deleted (rc $rc)" || fail "kosmos#11018 CONTROL: a simulator was deleted without the sweep line"; fi
# CONTROL: without its live-run check the sweep also deletes the running half's simulator, so the keep case can fail.
grep -v 'ps -p "$pid"' "$T/preflight.real" > "$T/preflight.sh"
if cmp -s "$T/preflight.sh" "$T/preflight.real"; then fail "kosmos#11018 CONTROL: the live-run line was not found"
else pre >/dev/null; grep -q "delete DDDDDDDD" "$T/stub.log" && pass "kosmos#11018 CONTROL: without the live-run check the running half's simulator is deleted" || fail "kosmos#11018 CONTROL: the running half's simulator survived without the live-run check"; fi
# CONTROL: with a check that the pid merely exists, the reused pid keeps its leftover, so the reuse arm can fail.
python3 -c 'import sys; s=open(sys.argv[1]).read(); a="ps -p \"$pid\" -o command= 2>/dev/null | grep -q '"'"'ui-sample'"'"'"; assert s.count(a)==1; open(sys.argv[2],"w").write(s.replace(a,"ps -p \"$pid\" >/dev/null 2>&1"))' "$T/preflight.real" "$T/preflight.sh" 2>/dev/null \
  || fail "kosmos#11018 CONTROL: the command check was not found"
if ! cmp -s "$T/preflight.sh" "$T/preflight.real"; then pre >/dev/null; grep -q "delete FFFFFFFF" "$T/stub.log" && fail "kosmos#11018 CONTROL: the reused pid's leftover went even without the command check" || pass "kosmos#11018 CONTROL: without the command check a reused pid keeps its leftover"; fi
cp "$T/preflight.real" "$T/preflight.sh"
rc="$(pre 1)"
[ "$rc" = 1 ] && grep -q "hardware keyboard is on" "$T/log" && pass "kosmos#11018 the preflight refuses a runner whose Simulator hardware keyboard is on" || fail "kosmos#11018 keyboard on: rc $rc, $(head -2 "$T/log")"

if [ "$fails" -ne 0 ]; then echo "test-ci-ios-route-8993: $fails failed"; exit 1; fi
echo "test-ci-ios-route-8993: all passed"
