#!/bin/bash
# kosmos#11095: the Home Screen widget's team, compiled for macOS and run: the app's writer (WidgetSnapshot.swift) with
# the widget's reader (KosmosWidget/TeamWidgetLogic.swift), so a form one side writes and the other cannot read fails.
# The app files are run.sh's (BoardLogic needs them; BoardClient.swift proves its widget hook compiles without the
# writer). Pass a directory to compile the app sources from somewhere else (to run against a broken copy).
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
. "$here/../../tools/ios-logic-build-cache.sh"   # kosmos#9574: reuses an unchanged build
src="${1:-$here/../Kosmos}"
out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT
xcrun swiftc -Onone -o "$out/widget-logic-tests" \
  "$src/PushBridgeLogic.swift" "$src/PushRegistrar.swift" "$src/ShellLogic.swift" \
  "$src/NotificationCategories.swift" "$src/BoardLogic.swift" "$src/TodayLogic.swift" "$src/TasksLogic.swift" "$src/BoardClient.swift" "$src/SessionKeychain.swift" "$src/SignInLogic.swift" "$src/DownloadLogic.swift" \
  "$src/WidgetSnapshot.swift" "$src/../KosmosWidget/TeamWidgetLogic.swift" "$here/widget/main.swift"
"$out/widget-logic-tests"
