#!/bin/bash
# Build and run the account screen's passkeys and new-places logic tests (kosmos#8959 slice B1c) on this Mac, as run.sh does for the
# rest of the app: the UIKit-free files compile for macOS unchanged. Pass a directory to compile the app sources from
# somewhere else (a deliberately broken copy, to prove the suite can fail).
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
. "$here/../../tools/ios-logic-build-cache.sh"   # kosmos#9574: reuses an unchanged build
src="${1:-$here/../Kosmos}"
out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT
xcrun swiftc -Onone -o "$out/accountsecurity-logic-tests" \
  "$src/SignInLogic.swift" "$src/AccountSecurityLogic.swift" "$here/accountsecurity/main.swift"
"$out/accountsecurity-logic-tests"
