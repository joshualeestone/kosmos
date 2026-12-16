# roomcursor-11153: iPhone, earlier messages keep loading after the post their place names is deleted

Addresses kosmos#11153 and kosmos#10673 (same function). Follows #10664 (PR #10672, merged). Android: #11154.

## Why

The place for earlier messages names one row ("<at>|<k>", server.js room route). When that row goes, the computer answers
400, and "Try again" sent the same refused place until the room was reopened. Found by reading both sides (Kano, on
Android); not reproduced on an iPhone.

## What changes (ios/ only)

1. `Board.refreshRoom`, merge path: the newest page's own count and place are taken when the page is the whole live room,
   or when rows went and the page carries every row that stayed. Otherwise the older place is kept.
2. `RoomRow.place`: the computer's `key` for the row, on every kind.
3. `Board.placeAfter` / `Board.olderRefused`: after a 400, the place steps to the oldest row shown with a later stored time,
   compared as text. Every refusal moves it, the last one too; at most 5 more reads in one pull, then Try again. The count
   of earlier rows is not touched. The rule agreed with Kano on #11153.
4. `RoomStore.loadOlder` and `loadArchiveOlder` use it. Only a 400 steps; any other failure keeps the place.
5. `RoomStore.refusedPlace`: no row shown is later. The next newest page's own place is taken.
6. `loadOlderUIKit`: a read dropped because a re-read moved the place does not use up the list's one extra ask.
7. #10673: `Board.pageReplaces`, the one place the replace rule is written; `refreshRoom` and `roomRowsDropped` call it.

## Why a later place is always safe

The page before it holds every row sorting before it, so nothing unread is skipped; rows already shown come again and the
merge is by id. A higher number at the refused time is never tried: the computer refuses "<at>|<k>" when it has no more
than k rows of that time, so it refuses those too.

## archiveMoved

It calls `refreshRoom` with a count or place it worked out itself. Taking the page's own there is the computer's word
for the same thing, read later, so it replaces the estimate and does not undo it. The existing archive checks are unchanged.

## Not done

- The deleted post itself stays on screen until the room is reopened (#10664's gap, agreed with Kano).
- The archive view with no later row shown keeps Try again: its newest page is read again when the archive's count moves or
  when it is opened again.
- The route gives no code for this 400, so any 400 steps: up to 5 extra reads.
- A row written later at exactly a shown row's stored time, ahead of it, makes that row's old key name the new row. Every
  cursor has this limit; stepping meets it a little more often (Kano, #11154).

## Weakest part

`RoomStore` and `RoomView` are not in the LogicTests build. The stepping rule is run there against a copy of the computer's
paging, but the loops that call it, and the list's extra ask, are pinned by their text only. Not seen on a device.

## Done when

- The card's cases pass in the room LogicTests, and fail with the rule removed.
- The existing archive-move and #10664 checks pass.
- Room, files, newtask, taskpage and models LogicTests pass; the iOS 16.0 typecheck has no errors.
