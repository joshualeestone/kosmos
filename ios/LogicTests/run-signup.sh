#!/bin/bash
# Build and run the iPhone sign-up logic tests (kosmos#9615 (b) slice 1) on this Mac, as run.sh does for the rest of the
# app: the UIKit-free files compile for macOS unchanged. Pass a directory to compile the app sources from somewhere else
# (a deliberately broken copy, to prove the suite can fail). KOSMOS_RELAY names a kosmos-relay checkout to compare the
# terms version with (empty: not compared, as on CI).
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
. "$here/../../tools/ios-logic-build-cache.sh"   # kosmos#9574: reuses an unchanged build
src="${1:-$here/../Kosmos}"
out="$(mktemp -d)"
trap 'rm -rf "${out:?}"' EXIT
xcrun swiftc -Onone -o "$out/signup-logic-tests" \
  "$src/SignInLogic.swift" "$src/SignUpLogic.swift" "$here/signup/main.swift"
KOSMOS_SIGNUP_VIEW="$src/SignInView.swift" "$out/signup-logic-tests"
