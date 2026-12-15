# roomolder-11154: Android, earlier messages keep loading after the post their place names is deleted

## Why

kosmos#11154. The place for earlier messages names one row ("<at>|<k>"). When that row goes, the Mac's room route answers
400, and "Try again" repeated the same refused place until the room was reopened. #11152 fixed the case the newest page
can show. This is the other one: earlier pages are loaded and the oldest post shown goes. Same rule as the iPhone's
#11153, agreed there with Sonya Blade. Built on roomdropand-10664 (PR #11152), and opened only once that is on main.

## What changes (android/ only)

1. `Rooms.Row.place`: the Mac's `key` for the row, on every kind.
2. `Rooms.placeAfter`: the oldest shown row after the refused place. After is the Mac's order: stored time as text, then
   the number. Time alone is not enough: rows can share one, and a row never shown would be passed over.
3. `Rooms.olderAfterRead`: a 400 moves the place and keeps the count. `RoomsPoller.loadOlder` reads again, at most 5 reads
   after the refused one, then Try again. The last refusal moves the place too, so Try again starts at a new one.
4. `RoomState.placeLost`: no shown row is after the refused place. The next newest page's own count and place are taken.
5. A refresh that moved the place meanwhile stops the steps (the check `olderAfterRead` already had).

A place further on only re-reads rows already shown, and merging by id removes the repeats.

## Not done

- The route gives no code for this 400, so any 400 steps: up to 5 extra reads.
- The deleted post stays on screen until the room is reopened: the answer does not say which row went (#10664's gap).
- A refused place that is not plain ISO in Z is not compared; the next newest page's place is taken.
- No archive piece: Android has no archive view.

## Weakest part

It trusts the shown rows to be one unbroken run from the oldest one on. If a live row between two shown ones had never
been shown, stepping past it would hide it until the room is reopened. Pages and the replace rule in `refresh` keep the
run unbroken today.

## Done when

- The card's seven cases pass in `RoomsPollerTest` and fail with the rule removed; the whole Android suite passes.
