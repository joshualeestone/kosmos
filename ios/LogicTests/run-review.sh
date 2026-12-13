#!/bin/bash
# kosmos#10691: the App Store rating ask (ReviewAskLogic.swift), compiled for macOS and run, as run-orb.sh does. Pass a directory to compile
# the app sources from somewhere else (to run against a broken copy); it must hold ReviewAskLogic.swift and ReviewAsk.swift (kosmos#10703's
# source check reads the second).
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
. "$here/../../tools/ios-logic-build-cache.sh"   # kosmos#9574: reuses an unchanged build
src="${1:-$here/../Kosmos}"
out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT
xcrun swiftc -Onone -o "$out/review-logic-tests" "$src/ReviewAskLogic.swift" "$here/review/main.swift"
KOSMOS_REVIEW_SRC="$src" "$out/review-logic-tests"   # kosmos#10703: the source check reads the folder given, too
