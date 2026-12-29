#!/usr/bin/env bash
# kosmos#9726: a test that fails and then passes on its retry leaves only its FLAKY line, because ui-sample.sh deletes the
# log with the run. The line was cut at 200 characters, before the "events" that A11yScrollUITests' message ends with.
# This lifts flaky_report out of the script and runs it on a log whose message is as long as ChatList's can be.
# UI_SAMPLE: another copy of the script to judge (the control in the PR ran main's copy, which fails).
set -u
HERE="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
SCRIPT="${UI_SAMPLE:-$HERE/../ios/tools/ui-sample.sh}"
T="$(mktemp -d "${TMPDIR:-/tmp}/test-ui-flaky-words-9726.XXXXXXXXXX")"; trap 'rm -rf "$T"' EXIT
fails=0
pass() { printf 'ok   %s\n' "$1"; }
fail() { printf 'FAIL %s\n' "$1"; fails=$((fails + 1)); }

sed -n '/^flaky_report() {$/,/^}$/p' "$SCRIPT" > "$T/fn"
grep -q 'FLAKY' "$T/fn" || { echo "FAIL flaky_report was not found in $SCRIPT"; exit 1; }

# The log holds at most 24 events and then "more" (debugDrag in ChatList.swift). 45 characters is longer than any it writes.
events=""; i=0
while [ "$i" -lt 24 ]; do events="${events}end:a-long-reason-for-ending:kept:person@12345/"; i=$((i + 1)); done
words="XCTAssertTrue failed - CONTROL: the person's-scroll window never opened: sample a11y scroll pins 10, at end false, moved -11186, window false, dragged false, short 11186, graced false, y0 11186.5, target 10669.5, height 1000.5, content 11186.5, onscreen true, moves 1000, up 11186.5, content2 11186.5, onscreen2 true, lastpin 123456, pinaftergrace false, below 11186, events ${events}more, newest shown false, from the end false"
log="$T/log"
{ echo "Test Case '-[KosmosUITests.A11yScrollUITests testASlowScroll]' started (Iteration 1 of 2)."
  echo "/w/A11yScrollUITests.swift:96: error: -[KosmosUITests.A11yScrollUITests testASlowScroll] : $words"
  echo "/w/A11yScrollUITests.swift:97: error: -[KosmosUITests.A11yScrollUITests testASlowScroll] : a second failure"; } > "$log"
flaky="A11yScrollUITests.testASlowScroll"; relaunch_passed=""
# shellcheck disable=SC1091
. "$T/fn"
GITHUB_ACTIONS="" flaky_report > "$T/out"
[ "$(cat "$T/out")" = "FLAKY $flaky: $words" ] && pass "a flake's first words are whole, its events and what follows them included (${#words} characters)" \
  || fail "the FLAKY line lost part of the message: $(cut -c1-400 "$T/out")"

# The line still has a limit, so a runaway message cannot flood the job's log.
words="$(printf 'x%.0s' $(seq 1 5000))"
echo "/w/A.swift:1: error: -[KosmosUITests.A11yScrollUITests testASlowScroll] : $words" > "$log"
GITHUB_ACTIONS="" flaky_report > "$T/out"
[ "$(wc -c < "$T/out")" -lt 2100 ] && pass "a runaway message is still cut" || fail "a 5000 character message was printed whole"

[ "$fails" = 0 ] && { echo "all passed"; exit 0; }
echo "$fails failed"; exit 1
