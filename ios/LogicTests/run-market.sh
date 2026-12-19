#!/bin/bash
# Build and run the marketplace's logic tests (kosmos#11471) on a Mac, as run-models.sh does: the UIKit-free files
# compile for macOS unchanged. Pass a directory to compile the app sources from somewhere else (a deliberately broken
# copy, to prove the suite can fail).
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
. "$here/../../tools/ios-logic-build-cache.sh"   # kosmos#9574: reuses an unchanged build
src="${1:-$here/../Kosmos}"
out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT
xcrun swiftc -Onone -o "$out/market-logic-tests" \
  "$src/PushBridgeLogic.swift" "$src/PushRegistrar.swift" "$src/ShellLogic.swift" \
  "$src/NotificationCategories.swift" "$src/BoardLogic.swift" "$src/SignInLogic.swift" "$src/TodayLogic.swift" "$src/TasksLogic.swift" "$src/BoardClient.swift" "$src/SessionKeychain.swift" \
  "$src/BoardRoom.swift" "$src/NewAgentLogic.swift" "$src/AgentMarkLogic.swift" "$src/NewAgentPicker.swift" \
  "$src/MarketLogic.swift" "$here/market/main.swift"
# The repo root, so the suite reads the board's own layout file (web/market-layout.json).
KOSMOS_REPO="$here/../.." "$out/market-logic-tests"
