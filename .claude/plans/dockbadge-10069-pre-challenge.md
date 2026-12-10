---
pre_challenge: true
method: challenge-loop
branch: dockbadge-10069
diff_hash: 846462b21d5348918cc1c4316f26fecbaf3555500111eed9cf5f69a6fc476ad0
validation: targeted, not the full suite (the full suite runs in CI on the PR). swiftc build of native-app/main.swift (macOS floor target, CommandLineTools) 0 errors; --kosmos-app-badge-selftest 24 rows all good. Unit: the 55 test files that read native-app/main.swift, 681 tests, 664 pass, 0 fail, 17 skipped. The new pins were shown to fail with the log line removed and with one connect-mode note removed. Browser checks: bc-pr-select picks none (no web/ change).
subdir_audit: not run (no CLAUDE.md in the diff)
timestamp: 2026-12-10T06:06:56Z
iterations: 2
converged: true
---

## [CHALLENGE-LOOP] Summary
Two blind rounds. Round 1 (opus): two [SHOULD-FIX] (a failing read read as nothing waiting; connect mode clearing the Dock unsaid), both fixed, and two [NIT]s recorded. Round 2 (sonnet), whole branch: CLEAN.

#### Iteration 1
Blind review (opus): two [SHOULD-FIX], both taken. (1) After three failed reads the log said "no number (nothing
waiting...)" while the line naming the failure went only to the test log: the failing and recovered read lines (fixed
words and an HTTP code) now go through logToSystem. (2) Connect mode cleared the Dock in showBadge's guard and in
switchToConnect without a line, leaving "shows N" as the last word over an empty Dock: both now go through a new
noteBadgeState, which is the one place a state is logged once per change; a test counts that every
`NSApp.dockTile.badgeLabel = nil` has its note (shown to fail with one removed). [NIT] wording "badges are off for Kosmos
in System Settings" for allowed == false: kept, that is the switch to turn back on whatever set it. [NIT] volume: the
helper's comment says what bounds it. applog-5481 pins 16 callers, each new one exactly; computer-mode-4356's guard pin
allows the note. swiftc build 0 errors, badge selftest 24 rows all good; the 55 files reading main.swift 681 tests,
664 pass, 0 fail, 17 skipped.

#### Iteration 2
Blind review (sonnet), whole branch: CLEAN, no [BLOCKER] or [SHOULD-FIX]. It checked every new logToSystem caller (the state
line through badgeStateWords' digit-only filter, the HTTP-code failing line, two fixed recovered lines; 16 pinned), that
badgeLabel is assigned in exactly three places and each notes, run to connect and back (the first run-mode state after
connect always differs and logs), stale callbacks returning before the note with the Dock unchanged, and main-thread use.
[NIT]s, recorded, not changed: (1) a Mac launched already in connect mode never sets a badge, so it writes no line; nothing
was on the Dock to explain. (2) after three missed reads the "no number" line follows the failing-read line, which names
the cause.
