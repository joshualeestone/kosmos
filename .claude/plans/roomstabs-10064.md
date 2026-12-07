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

RoomsPollerTest pins both rules; Gradle green through the queue.

## Design

- RoomsHost: `roomDrawn(projectsTab, mac, list, boardOver, room)`: the list shown, a room open, its project on the
  list and not archived (the host's own condition for drawing RoomScreen, which now checks archived too, so the two
  never disagree for the frame before an archived room closes). `roomsTabBarShown` is its negation.
- MainActivity `bottomBar`: one early return on `roomsTabBarShown`, after the chat's (agreed with Sub-Zero, m8512:
  nothing of his in flight on those lines). `roomsRoom` collected beside `roomsShown`.
- RoomsHost: `roomsPressWaitsForLoad(owed, pageLoading)` and `roomsHeldPressRuns(held, selected)`.
- MainActivity: `pageLoading`, set at our own loadUrl calls (onPageStarted comes later) and on a main frame's start,
  cleared on its finish or failure; `pressAfterLoad`, the held tab. A press that owes the move (a Projects page was
  over, a reload is owed, or a press is already held) waits while a load is on its way; when the load ends, the held
  press runs if its tab is still selected, otherwise the reload under the list is owed and paid when a list covers.

Rejected: owing the reload on every press during a load and skipping the door (it would reload the Projects page on
a press to Settings, whose section the door would have opened). Rejected: a timeout instead of the finish signal
(guesses at a slow computer). What would change my mind: a load that never reports finish or failure on some
WebView, which would hold a press until the next load; the failure hook clears it too, so only a load that reports
neither stays held.

Weakest part: the WebView side (the order of onPageStarted, a JS redirect's gap between the front door's finish and
the computer page's start) is not unit-testable here. A press in that gap runs on the front door's page, where the
board's door is absent, so its answer owes the reload: the arriving page is still moved off once a list covers.

## Tests

- RoomsPollerTest: anOpenRoomHidesTheTabBarAsTheIPhone (drawn room, no room, board page over, another tab, another
  computer, never read, a project gone, an archived project); aPressThatOwesTheMoveWaitsForAPageOnItsWay.

## Not checked

On a device: the bar's going and coming with the room, and the held press after a slow notification page. Both are
Compose and WebView behaviour no unit test here observes.
