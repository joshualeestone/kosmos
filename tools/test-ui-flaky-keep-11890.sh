#!/usr/bin/env bash
# kosmos#11890: a check that fails its first try and passes its retry leaves the job green, and a green job's result bundle
# went with the run, so nobody could open the first try's failure screenshot. flaky_keep copies the bundle beside the
# failed-run path (CI uploads <path>-flaky-* from a green job). This lifts flaky_keep out of the script and runs it.
# UI_SAMPLE: another copy of the script to judge (the control in the PR ran main's copy, which has no flaky_keep).
set -u
HERE="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
SCRIPT="${UI_SAMPLE:-$HERE/../ios/tools/ui-sample.sh}"
T="$(mktemp -d "${TMPDIR:-/tmp}/test-ui-flaky-keep-11890.XXXXXXXXXX")"; trap 'rm -rf "$T"' EXIT
fails=0
pass() { printf 'ok   %s\n' "$1"; }
fail() { printf 'FAIL %s\n' "$1"; fails=$((fails + 1)); }

sed -n '/^flaky_keep() {$/,/^}$/p' "$SCRIPT" > "$T/fn"
grep -q 'flaky-' "$T/fn" || { echo "FAIL flaky_keep was not found in $SCRIPT"; exit 1; }
# It must run on the green path, after the PASS line, or it is a function nothing calls.
sed -n '/^  echo "PASS  ui-sample: \$ran of/,/^  exit 0$/p' "$SCRIPT" | grep -qx '  flaky_keep' \
  && pass "the green path calls flaky_keep" || fail "the green path (PASS line to exit 0) does not call flaky_keep"
# shellcheck disable=SC1091
. "$T/fn"

fresh() { rm -rf "$T/work" "$T/out"; mkdir -p "$T/work" "$T/out"; work="$T/work"; }
bundle() { mkdir -p "$work/$1/Data"; printf '%s' "$2" > "$work/$1/Data/shot.png"; }

# A flaky check and one bundle: kept, contents whole.
fresh; bundle result.xcresult first-try
flaky="RoomListUITests.testRoomOnTheNewListShowsEachPost"
UI_SAMPLE_FAILED_RESULT="$T/out/uikit-result.xcresult" flaky_keep > "$T/said"; rc=$?
k="$T/out/uikit-result-flaky-result.xcresult"
[ "$rc" = 0 ] && [ "$(cat "$k/Data/shot.png" 2>/dev/null)" = first-try ] \
  && pass "a flaky run's bundle is kept whole at $(basename "$k")" || fail "the bundle was not kept (rc $rc): $(cat "$T/said")"
# The name must match the green upload's glob (<prefix>-flaky-*).
case "$(basename "$k")" in uikit-result-flaky-*) pass "the kept name matches the green upload's glob" ;; *) fail "kept name off the glob" ;; esac

# After a relaunch (kosmos#10478) both bundles are kept, under different names.
fresh; bundle result-launch1.xcresult launch1; bundle result.xcresult launch2
UI_SAMPLE_FAILED_RESULT="$T/out/ui-result.xcresult" flaky_keep > /dev/null
[ "$(cat "$T/out/ui-result-flaky-result-launch1.xcresult/Data/shot.png" 2>/dev/null)" = launch1 ] \
  && [ "$(cat "$T/out/ui-result-flaky-result.xcresult/Data/shot.png" 2>/dev/null)" = launch2 ] \
  && pass "after a relaunch both bundles are kept apart" || fail "a relaunched run's bundles were not both kept"

# A kept folder left from an earlier run is replaced, not copied into (cp -R into an existing folder nests the copy).
fresh; bundle result.xcresult new; flaky="A.b"
mkdir -p "$T/out/ui-result-flaky-result.xcresult/Data"; printf old > "$T/out/ui-result-flaky-result.xcresult/Data/shot.png"
UI_SAMPLE_FAILED_RESULT="$T/out/ui-result.xcresult" flaky_keep > /dev/null
[ "$(cat "$T/out/ui-result-flaky-result.xcresult/Data/shot.png")" = new ] && [ ! -e "$T/out/ui-result-flaky-result.xcresult/result.xcresult" ] \
  && pass "an earlier kept folder is replaced" || fail "an earlier kept folder was not replaced (the copy nested or kept the old shot)"

# Controls: nothing kept with no flaky check, and nothing with the variable unset (a local run).
fresh; bundle result.xcresult x; flaky=""
UI_SAMPLE_FAILED_RESULT="$T/out/ui-result.xcresult" flaky_keep > /dev/null
[ -z "$(ls -A "$T/out")" ] && pass "a run with no flaky check keeps nothing" || fail "kept a bundle with no flaky check"
fresh; bundle result.xcresult x; flaky="A.b"
( unset UI_SAMPLE_FAILED_RESULT; flaky_keep ) > /dev/null
[ -z "$(ls -A "$T/out")" ] && pass "with no result path set it keeps nothing" || fail "kept a bundle with no path set"

# A copy that fails is said, and the function still returns 0 (a pass is never turned red by it).
fresh; bundle result.xcresult x; flaky="A.b"
UI_SAMPLE_FAILED_RESULT="$T/no-such-dir/ui-result.xcresult" flaky_keep > "$T/said" 2>/dev/null; rc=$?
[ "$rc" = 0 ] && grep -q 'could not keep' "$T/said" && pass "a failed copy is said and returns 0" \
  || fail "a failed copy returned $rc or said nothing: $(cat "$T/said")"

[ "$fails" = 0 ] && { echo "all passed"; exit 0; }
echo "$fails failed"; exit 1
