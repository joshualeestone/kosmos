#!/bin/bash
# Build and run Talk mode's logic tests (kosmos#11644, slice 1 of kosmos#11642) on this Mac, as the other suites do.
# Pass a directory to compile the app sources from somewhere else (a broken copy, to prove it can fail).
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
. "$here/../../tools/ios-logic-build-cache.sh"   # kosmos#9574: reuses an unchanged build
src="${1:-$here/../Kosmos}"
out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT
xcrun swiftc -Onone -o "$out/talk-logic-tests" "$src/TalkLogic.swift" "$here/talk/main.swift"
"$out/talk-logic-tests"
