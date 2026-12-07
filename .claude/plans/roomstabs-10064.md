# roomstabs-10064: no tab bar under an open room, and a Projects press while a page loads (kosmos#10064 piece 4 of 4)

Card: kosmos#10064 (claimed:scorpion). Stacked on roomsworking-10064 (#10307, piece 3b); rebased onto
android-shell-8046 once that merges, and opened as its own PR only then (one PR at a time).

## Finished looks like

1. An open room on a phone has no tab bar, as on the iPhone (RoomView's hidesTabBarInOneColumn, #7847), by the same
   rule the native chat already uses (Agents.tabBarShown). Back leaves the room. The list, another tab, and a board
   page over the room keep the bar.
2. A tab press that has to move the board off a page opened from Projects (a tapped notification's page, or the
   list's Board button) while that page is still loading waits for the page to finish, then runs the board's door on
   the page that arrived. Its answer decides whether the reload under the list is owed, so the arriving page never
   sits hidden under the list with nothing owed (the gap rooms-8046's plan deferred to this card).

RoomsPollerTest pins the first rule and PressHoldTest the second; Gradle green through the queue.

## Design

- RoomsHost: `roomDrawn(projectsTab, mac, list, boardOver, room)`: the list shown, a room open, its project on the
  list and not archived (the host's own condition for drawing RoomScreen, which now checks archived too, so the two
  never disagree for the frame before an archived room closes). `roomsTabBarShown` is its negation.
- MainActivity `bottomBar`: one early return on `roomsTabBarShown`, after the chat's (agreed with Sub-Zero, m8512:
  nothing of his in flight on those lines). `roomsRoom` collected beside `roomsShown`.
- rooms/PressHold.kt, pure: the press's state machine over the WebView's events. `requested` (our own loadUrl: a
  board page, a tapped notification, the reload under the list) drops a held press, since the page it waited for
  will not arrive; `started`; `finished` (ignored before our own newer load has started: the replaced load's finish
  arriving late, which Android delivers, as BoardTextSizeScript guards); `failed`; `pressed` (an owed press waits while
  a load is on its way or the coordinator's front door (its host with an `open` parameter, and not failed) has yet to
  send the WebView on to the computer; pressing the held tab again runs it at once, so a hung load or a hand-off that
  never comes is ended by the person's second press; a different tab replaces the held one; a press made while our own
  reload under the list is on its way is owed too); `release` (once nothing is on its way: run the held press if
  its tab is still selected, otherwise owe the reload under the list). A released press asks the door up to four times, 250 ms apart,
  while the arrived board has yet to set it up; "opened" pays the reload owed at the press, anything else leaves it
  owed. A press while our own reload is on its way owes no second one, and a
  refusal on the page that reload brought owes none either (reloading it would bring the same page).
- MainActivity: `pressHold` fed by the WebView client's start, finish (with whether the page is the front door) and
  failure, and by our own loadUrl calls; one effect runs the release; the press handler goes through `pressed`. A
  press is owed when a Projects page was over, the reload is owed, a press is already held, or our own reload is on
  its way. An owed press made while the page is on its way also owes the reload under the list, held or run: on
  Projects the list covers at once, so the reload replaces whatever was coming (a front door that opens nothing, a
  hung load); on another tab the held press runs on the page that arrives.

Rejected: owing the reload on every press during a load and skipping the door (it would reload the Projects page on
a press to Settings, whose section the door would have opened). Rejected: a timeout instead of the finish signal
(guesses at a slow computer). What would change my mind: a load that never reports finish or failure on some
WebView, which would hold a press until the next load; the failure hook clears it too, so only a load that reports
neither stays held.

Weakest part, first: late events are told apart only for our own loads (awaitingStart). A late finish or error from a
page's own navigation (the front door's hand-off, the board navigating itself) can release a held press onto the page
being replaced. On Projects the reload owed at the press covers it; on another tab the arriving page can show under that
tab until the next press. Telling those apart would need the WebView to say which navigation an event belongs to.

Also not told apart: a late error (onReceivedError) from the replaced load, which clears the wait the way a finish
from our own load would not; and a front door answered with an HTTP error, which Android reports as a finished page,
so it counts as still handing off until a second press. Both are narrow; both end at the next press.

A front door that never hands off (a notice for another account) keeps every owed press on a tab other than Projects
waiting until it is pressed a second time, and each such press owes the reload; a visit to Projects pays it and clears
the front door.

The held press's door retries stop when a new page is asked for or a newer press comes (heldJob is cancelled at both,
and each retry checks PressHold.stillMine again after the board answers); a page the WebView loads by itself between
two retries is not a page asked for: the retries stop on it and the press is held again for that page (reheld). If the
reload under the list has no page to load (no computer chosen), nothing is asked for and a held press stays held and
runs on whatever arrives next.

The held tab pressed again runs at once and stays held while the page is on its way, so it runs again on the page
that arrives. A released press asks the board's door four times, 250 ms apart (about 750 ms; a call unanswered for a second ends the asking); a board slower than that to answer, or
one that refuses (not ready), leaves the reload owed, and on a tab with no list over the WebView (Settings) the arrived page shows under it
until a list covers or the tab is pressed again.

A door call unanswered for a second (the WebView drops its callback when the page navigates, or the board is busy): the
press is held again if a page is on its way; otherwise it is not sent again (the unanswered call stays queued in the
page and may still run, and sending more would press the section several times when the board wakes), so the reload
stays owed. A door that opened pays the reload owed even if a page
started loading as it ran (its own click), but not once the person chose another tab or pressed again
(PressHold.afterAnswer, tested); the answer carries no generation otherwise, as below. The error pane's Retry counts as a page asked for only when a page is
committed (a reload() with none starts nothing). A press's door answer carries no generation, so an older
press's late answer can owe one needless reload after a newer press paid it (as before this change).

Weakest part, second: the WebView side is not unit-testable here, so the state machine is pure and every order of its events
is tested; the wiring (which callback feeds which event) is read, not tested. A front door that hands off to the
computer by a script holds one press until the computer's page finishes; if the hand-off never comes, or a load hangs,
the tab opens on its second press, not by itself (no timer, by choice: see Rejected).

## Tests

- RoomsPollerTest: anOpenRoomHidesTheTabBarAsTheIPhone (drawn room, no room, board page over, another tab, another
  computer, never read, a project gone, an archived project).
- PressHoldTest: nothing owed, nothing on its way, a load, before the start, a late finish, a page asked for after
  the press, the front door (with and without a hand-off, failed, by its address), a later press of another tab, the
  held tab pressed again during a hung load, another tab chosen meanwhile, a tab with no door passing by, a failure
  and a failure before the start, the reload owed by a press on its way (held, run, a front door that opens nothing),
  none during our own reload, and the door asked again until the board has it.

## Not checked

On a device: the bar's going and coming with the room, and the held press after a slow notification page. Both are
Compose and WebView behaviour no unit test here observes.
