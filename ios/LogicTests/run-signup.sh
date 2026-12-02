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
# The coordinator's signin.rs as kosmos-relay's origin/main has it (as fresh as that clone's last fetch), never its
# working tree, which can sit weeks behind.
relay="${KOSMOS_RELAY-$HOME/work/kosmos-relay}"; signin=""
if [ -n "$relay" ] && git -C "$relay" show origin/main:coordinator/src/signin.rs > "$out/signin.rs" 2>/dev/null; then
  signin="$out/signin.rs"
  echo "NOTE: terms compared with kosmos-relay origin/main $(git -C "$relay" rev-parse --short=10 origin/main)"
fi
KOSMOS_SIGNUP_VIEW="$src/SignInView.swift" KOSMOS_RELAY_SIGNIN="$signin" "$out/signup-logic-tests"
