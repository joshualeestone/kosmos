# dockbadge-10069: what the Dock carries, readable on any Mac (kosmos#10069)

## Finished means
On any Mac, `log show --predicate 'process == "Kosmos"'` says what the Kosmos Dock icon carries: "dock badge: shows N",
"dock badge: hidden, N waiting (badges are off for Kosmos in System Settings)", or "dock badge: no number (...)",
written once per change. With it, the card's question (an empty Dock while counts.waiting is 232) is answered by reading,
with no relaunch, no test log and no accessibility access.

## Measured
Mortals (read-only, cleared through Splinter): the app is now 0.8.55 from /Applications/Kosmos.app, the old deleted-bundle
process is gone, counts.waiting = 232, no app log. The Dock's label is Liu Kang's read. Code on main sets the label from
the page or its own poll correctly as read.

## The call
Add the log line rather than build a throwaway app here to watch the Dock: watching the Dock needs System Events, which
can prompt on screen. Rejected: logging only when the label changes (a badge hidden by the setting never changes the
empty label, so that case, the one most worth seeing, would never be written).

Weakest premise: that one line per change is enough. A badge that flickers would write a line per flicker; the poll is
every 10 s at most, so at worst 360 short lines an hour, in a log macOS keeps for days.

## Iterations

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
