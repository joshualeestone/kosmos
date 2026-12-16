# roomolder-11154: Android, earlier messages keep loading after the post their place names is deleted

## Why

kosmos#11154. The place for earlier messages names one row ("<at>|<k>"). When that row goes, the Mac's room route answers
400, and "Try again" repeated the same refused place until the room was reopened. #11152 fixed the case the newest page
can show. This is the other one: earlier pages are loaded and the oldest post shown goes. Same rule as the iPhone's
#11153, agreed there with Sonya Blade. Built on roomdropand-10664 (PR #11152), and opened only once that is on main.

## What changes (android/ only)

1. `Rooms.Row.place`: the Mac's `key` for the row, on every kind.
2. `Rooms.placeAfter`: the oldest shown row with a later stored time, compared as text. A higher number at the same time is
   never tried: the Mac refuses "<at>|<k>" when it has no more than k rows of that time, so it refuses those too. The Mac's own `key` is used, never a place built from a time ("<at>|0"), which
   could name a row earlier than the one shown and so skip rows between them.
3. `Rooms.olderAfterRead`: a 400 moves the place and keeps the count. `RoomsPoller.loadOlder` reads again, at most 5 reads
   after the refused one, then Try again. The last refusal moves the place too, so Try again starts at a new one.
4. `RoomState.placeLost`: no shown row is after the refused place. The next newest page's own count and place are taken.
5. A refresh that moved the place meanwhile stops the steps (the check `olderAfterRead` already had).
6. `RoomScreen`: the read that starts by itself at the top is also keyed on `loadingOlder`. Without it, a refresh that moved
   the place during a read left the reader at the top with no spinner, no Try again and no further read.

A place further on re-reads rows already shown, and merging by id removes the repeats. One exception is under Not done.

## Not done

- The route gives no code for this 400, so any 400 steps: up to 5 extra reads.
- A row's `key` is numbered when it is read. If a row lands later at exactly the same stored time, ahead of a shown one,
  the shown row's old key names the new row, and reading from it passes the new row over until the room is reopened. Every
  cursor has this limit already; stepping uses older keys, so it can meet it a little more often.
- The deleted post stays on screen until the room is reopened: the 400 carries no code, so the app cannot be sure it means that row (#10664's gap).
- A refused place that is not plain ISO in Z is not compared; the next newest page's place is taken.
- No archive piece: Android has no archive view.
- Android remembers only that a place was refused (`placeLost`), where the iPhone remembers which one. So after a page the
  Mac could not read whole, Android may read again rows already shown. It never skips any.
- When an earlier page holds a row already shown, the copy shown stays, so a "Replaced by a later message" mark (#11180) that
  came since is not drawn. That is the Android half of kosmos#11248.

## Weakest part

It steps on any 400, as the route gives no code to tell this one apart (above). If the route ever answered 400 for another
reason, a pull would cost up to 5 extra reads and the place would move to a row further on, re-reading rows already shown.

## Done when

- The card's cases pass in `RoomsPollerTest` and fail with the rule removed; the whole Android suite passes.
