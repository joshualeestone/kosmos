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
