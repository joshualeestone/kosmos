# rotate-8046: the Android chat keeps its earlier pages and the reader's place across a rotation (kosmos#10334)

Stacked on older-8046 (#8046 slice B). Addresses #10334.

## Finished looks like

- After a rotation, the earlier pages loaded before it are still shown and the reader is at the same message.
- Closing and opening the chat still starts with no earlier pages, at the newest message.
- Checked on the emulator at a rotation, with a page loaded (the debug fixture's `--es show earlier`).

## Decisions

- A rotation is told from an opening by the opening's id saved with the screen (`rememberChatOpening`): only a restore
  that brings back the poller's own current `chatOpening` is a recreation; anything else runs `reopen()`. Rejected: a
  bare saved marker, since a restored value nobody drew (a restored chat refused under a board page) would be taken by
  the next chat opened, of any agent. The id also makes a poller made again after the process ended an opening.
- Nothing of the poller is reset on a rotation: the earlier pages, an armed choice, the unsure mark and the press line all
  stay, as the iPhone's view outlives a rotation. Slice A1 cleared the armed choice on a rotation only because a rotation
  was an opening; rejected: keeping that, since it is the same gap this card closes.
- The reader's place is the list's own saved state (`rememberLazyListState` is saveable: index and offset), which is
  right because the lines are the same after a rotation. The screen's `opened` and `unseen` are saved too, keyed on the
  poller's opening id (`State.chatOpening`, a new UUID on each `reopen()` and on a new poller), so a process started
  again (a new poller, nothing kept) opens at the newest message rather than at a saved index into other lines.
- The follow-down's first run after a rotation only counts what is shown (its bookkeeping is not saved) and scrolls
  nothing.
- The place is also saved by the key of the first message on screen (read from the layout when the state is saved) and
  put back on the first composition after a restore: an earlier page goes on across a rotation (the poller's scope) and
  can land meanwhile, which would move the list's saved index under the reader.
- A reader at the newest message when the state is saved is followed back to it after the restore (the other shape can
  cut the lines differently); a message that came during the rotation is offered with the capsule (the newest shown is
  saved too). Rejected: the first message's place alone, which leaves a reader who was at the end above the newest
  lines with nothing saying so.
- The capsule's clearing waits for a layout: before the first one after a restore, the list reads as "at the end" for
  want of lines and would clear a saved capsule.
- The debug fixture runs its pages in a scope kept with its poller, as the app's run in `ChatPollers.scope`, so a
  rotation with a page in the air is the app's case.

## Weakest part

The Compose side (the marker, the saved keys, the first follow-down run) has no automated test: the build has no
Compose UI test support. The poller side is tested (`eachOpeningHasItsOwnIdAndPagesStayUntilOne`); the rest is checked
on the emulator, a page in the air across a rotation included. A restored value left unused (a restored chat that was
not drawn) stays in the saved state; the opening id keeps it from passing for another chat's, but the same chat opened
again later, its poller not reopened since, would take it for a recreation and keep its last place.
