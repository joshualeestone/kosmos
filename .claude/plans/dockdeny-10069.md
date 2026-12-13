# dockdeny-10069 (kosmos#10069)

**Finished looks like:** on a Mac where macOS refuses Kosmos's notifications, the app no longer logs "dock badge: shows N" over a Dock with no number, and Settings > App icon tells the person why the count is missing and how to bring it back.

## The call
macOS draws no Dock number for an app whose notifications are refused. kosmos#9827 kept the count after a refusal (`badgesAllowed` read `.denied` as allowed), on the premise that it showed before Kosmos asked. On the fleet Mac the app logged "shows 133" while the Dock's AXStatusLabel for Kosmos was empty (Discord's read 10 in the same read).

**Weakest premise:** that a refusal is what hides it. Inferred from (a) a throwaway app that never asked drawing its badge, read the same way, (b) macOS's per-app notification record: Kosmos lacks the bit Discord has (25, "allow notifications" per public notes), with auth 7 like other refused apps. Not shown directly (that needs a person to press Don't Allow).

## The change
- native-app/main.swift `badgesAllowed`: `allowed = settings.badgeSetting != .disabled` (a refusal reads .disabled). The log's hidden words name notifications too. The comment above it now says a refusal hides it.
- web/index.html, Settings > App icon: a hidden line `#wb-refused`, shown only when the Mac app reports a refusal AND the count's own switch reads On (`wbRefusedPaint`, repainted after every paint of `wb-toggle`).

## Tests
- native-app.macnotice-9827.test.js: the rule (doesNotMatch the old `.denied ||`), and the line's states (refused with notifications off here, allowed, not a real true, count switched off, unread, switched back on), plus every `wb-toggle` paint followed by `wbRefusedPaint()`.
- native-app.dock-badge-3996.test.js: the selftest row's words.
- Mutations: the old rule, the line without the switch condition, and one dropped repaint each fail a test.

## Measured
- Both test files: 33 of 33.
- Browser checks selected by tools/bc-pr-select.js (19): the 10 that run without a booted board pass, among them render-waiting-badge-4025 (8). The other 9 need the boards tools/browser-checks.sh boots; CI's browser-checks job runs them on the PR.
