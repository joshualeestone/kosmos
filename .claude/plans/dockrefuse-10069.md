# dockrefuse-10069 (kosmos#10069)

**Finished looks like:** on a Mac where macOS refuses Kosmos's notifications, the app's log says the Dock number is hidden, and says what macOS answered.

## Why again
#11031 (in 0.8.62) hid the number only when macOS's badge setting read `.disabled`, expecting a refusal to turn it off. On the fleet Mac, 0.8.62 carries that change, the last notice state the board was told is "denied", and the app logged "dock badge: shows N" 58 times after it started.

**Weakest premise:** that macOS really draws no number under a refusal. It was read once on this Mac, through the Dock's own label, on an earlier version. If that was wrong, this takes away a number that worked. **Also not certain:** that the refusal still stands in the running app. The "denied" report came 12 seconds before the app started, and the board logs only changes; no change was logged since. The new log line settles it on any Mac.

## The change
- `badgeAllowed(status:badge:)` (pure): hidden when notifications are refused OR badges are off. Never asked still shows it.
- `badgeAnswerWords(status:badge:)` (pure): one log line when macOS's answer changes, in fixed words ("notifications refused, badges on").
- An answer to macOS's question drops the answer kept for five minutes, so the Dock follows it at the next count.
- Nothing on the page changes. Settings > App icon already says why the number is missing, from the refusal itself.

Rejected: reading the Dock's own label again to check. The one read on the card was made through macOS's accessibility labels; doing it from a process that has not been allowed can raise a permission prompt on the person's screen.

Left as it is: an answer already being fetched in the same few milliseconds as the person's own answer can put the old value back, for at most five minutes. Before this change every answer waited that long. A counter would close it, for more code than the case is worth.

## Tests
- Eight new rows in `--kosmos-app-badge-selftest` (24 to 32), which the bundle build runs. Compiled and run on Mortals: 32 of 32. With the old rule put back, the rows for a refusal whose badge setting is not off fail.
- `native-app*.test.js`: the rule, the log line, and the count of lines that may reach macOS's log (17).

## Closes when
A release with this is on a Mac that refuses the notifications, and its log reads "hidden, N waiting" beside "macOS says notifications refused".
