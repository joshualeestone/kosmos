#!/bin/bash
# kosmos#7352: App Review's way in, walked as the reviewer on a fresh simulator and timed: "Sign in with password" with
# the review account (secrets map target kosmos-review-door), then the wait for the Review Mac's approver, then the
# Agents list. Prints the TIMING line and PASS, or FAIL with the reason. The same shape as ui-signin.sh.
#
#   ios/tools/ui-review-signin.sh [--keep]
#
# The password goes to the test as a 0600 file in the run's own folder, not in the environment, the repo or the command
# line. XCTest records typed text, so the run's test log and result bundle hold it too: never copy them out of the
# folder. The simulator is new for each run and always deleted at the end; the folder is deleted too, unless --keep.
# A run killed outright (kill -9, power loss) cannot clean up: its $TMPDIR/kosmos-ui-review.* folder keeps the password.
set -u
here="$(cd "$(dirname "$0")" && pwd)"
keep=0
while [ $# -gt 0 ]; do
  case "$1" in
    --keep) keep=1; shift ;;
    -h|--help) awk 'NR > 1 && /^#/ { print; next } NR > 1 { exit }' "$0"; exit 0 ;;
    *) echo "ui-review-signin: unknown argument $1" >&2; exit 2 ;;
  esac
done

email="$(secrets-map.sh value kosmos-review-door KOSMOS_REVIEW_ACCOUNT 2>/dev/null)" || email=""
[ -n "$email" ] || { echo "FAIL  ui-review-signin: no review account in the secrets map (kosmos-review-door)" >&2; exit 1; }

work="$(mktemp -d "${TMPDIR:-/tmp}/kosmos-ui-review.XXXXXXXXXX")"; chmod 700 "$work"
udid=""
cleanup() {
  [ -n "$udid" ] && { xcrun simctl shutdown "$udid" >/dev/null 2>&1; xcrun simctl delete "$udid" >/dev/null 2>&1; }
  if [ "$keep" = 1 ]; then echo "kept: $work (it holds the review password: delete it when done)"; else rm -rf "${work:?}"; fi
}
trap cleanup EXIT
trap 'exit 143' TERM; trap 'exit 130' INT HUP

passfile="$work/password"
# One line with no trailing newline: the file is also the pattern list for the output filter below.
( umask 077; pw="$(secrets-map.sh value kosmos-review-door KOSMOS_REVIEW_DOOR_PASSWORD 2>/dev/null)" && [ -n "$pw" ] \
    && printf '%s' "${pw%%$'\n'*}" > "$passfile" ) || { echo "FAIL  ui-review-signin: no review password in the secrets map" >&2; exit 1; }
[ -s "$passfile" ] || { echo "FAIL  ui-review-signin: the review password read empty" >&2; exit 1; }

# The newest available runtime the selected Xcode's simulator SDK can run (the same pick as ui-sample.sh).
sdk="$(xcrun --sdk iphonesimulator --show-sdk-version 2>/dev/null)"
[ -n "$sdk" ] || echo "ui-review-signin: no iOS simulator SDK found; the runtime is not capped" >&2
cap="$(printf '%s' "${sdk:-999}" | tr . -)"
runtime="$(xcrun simctl list runtimes available | sed -n 's/.*\(com\.apple\.CoreSimulator\.SimRuntime\.iOS-[0-9-]*\).*/\1/p' \
  | sort -V | awk -v cap="$cap" '{ v = $0; sub(/.*iOS-/, "", v); if (cmp(v, cap) <= 0) last = $0 }
      function cmp(a, b,   x, y, i, n) { n = split(a, x, "-"); split(b, y, "-"); for (i = 1; i <= 3; i++) { if (x[i] + 0 < y[i] + 0) return -1; if (x[i] + 0 > y[i] + 0) return 1 } return 0 }
      END { print last }')"
[ -n "$runtime" ] || { echo "FAIL  ui-review-signin: no iOS simulator runtime at or below the iphonesimulator SDK ${sdk:-?}" >&2; exit 1; }
udid="$(xcrun simctl create "kosmos-ui-review-$$" com.apple.CoreSimulator.SimDeviceType.iPhone-17-Pro "$runtime")" || { echo "FAIL  ui-review-signin: no simulator could be made" >&2; exit 1; }
xcrun simctl boot "$udid" && xcrun simctl bootstatus "$udid" -b >/dev/null || { echo "FAIL  ui-review-signin: the simulator did not boot" >&2; exit 1; }

( cd "$here/.." && xcodebuild build-for-testing -project Kosmos.xcodeproj -scheme Kosmos -destination "id=$udid" \
    -derivedDataPath "$work/dd" > "$work/build.log" 2>&1 ) || { echo "FAIL  ui-review-signin: the app and its UI tests did not build ($(grep -m1 ' error:' "$work/build.log" | cut -c1-160))"; exit 1; }

log="$work/xcodebuild.log"
( cd "$here/.." && TEST_RUNNER_KOSMOS_UI_REVIEW_EMAIL="$email" TEST_RUNNER_KOSMOS_UI_REVIEW_PASSWORD_FILE="$passfile" \
  xcodebuild test-without-building -project Kosmos.xcodeproj -scheme Kosmos -destination "id=$udid" \
    -only-testing:KosmosUITests/ReviewSignInUITests/testReviewPasswordSignInReachesTheAgentsList \
    -derivedDataPath "$work/dd" -resultBundlePath "$work/result.xcresult" > "$log" 2>&1 )
rc=$?
# Nothing read from the log is printed if it holds the password (the log has the typed text).
grep -o 'TIMING .*' "$log" | awk '!seen[$0]++' | grep -vF -f "$passfile" | grep . || echo "TIMING none printed"
if [ "$rc" -eq 0 ] && grep -q "Test Case .*testReviewPasswordSignInReachesTheAgentsList.* passed" "$log"; then
  echo "PASS  ui-review-signin: the review account signed in with its password on a fresh simulator and the Agents list loaded"
  exit 0
fi
if grep -q "Test Case .*testReviewPasswordSignInReachesTheAgentsList.* skipped" "$log"; then
  echo "FAIL  ui-review-signin: the test skipped (it did not get the account)"; exit 1
fi
why="$(sed -n 's/.*error: -\[KosmosUITests\.[A-Za-z]* [A-Za-z]*\] : //p' "$log" | head -1)"
printf '%s\n' "$why" | grep -qF -f "$passfile" && why="(withheld: the reason held the review password)"
echo "FAIL  ui-review-signin: ${why:-xcodebuild test exited $rc}"
[ "$keep" = 1 ] || echo "  (run again with --keep to keep the log and result)"
exit 1
