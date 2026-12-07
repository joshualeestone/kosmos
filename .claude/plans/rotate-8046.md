# rotate-8046: the Android chat keeps its earlier pages and the reader's place across a rotation (kosmos#10334)

Stacked on older-8046 (#8046 slice B). Addresses #10334.

## Finished looks like

- After a rotation, the earlier pages loaded before it are still shown and the reader is at the same message.
- Closing and opening the chat still starts with no earlier pages, at the newest message.
- Checked on the emulator at a rotation, with a page loaded (the debug fixture's `--es show earlier`).

## Decisions

- A rotation is told from an opening by a saved marker (`rememberChatOpening`, a `rememberSaveable` whose initializer
  runs only when nothing was saved): the chat's host is in an `if`, so closing the chat drops the marker and opening it
  again runs `reopen()`; a recreation with the chat still open brings it back, so no `reopen()`.
- Nothing of the poller is reset on a rotation: the earlier pages, an armed choice, the unsure mark and the press line all
  stay, as the iPhone's view outlives a rotation. Slice A1 cleared the armed choice on a rotation only because a rotation
  was an opening; rejected: keeping that, since it is the same gap this card closes.
- The reader's place is the list's own saved state (`rememberLazyListState` is saveable: index and offset), which is
  right because the lines are the same after a rotation. The screen's `opened` and `unseen` are saved too, keyed on the
  poller's opening id (`State.chatOpening`, a new UUID on each `reopen()` and on a new poller), so a process started
  again (a new poller, nothing kept) opens at the newest message rather than at a saved index into other lines.
- The follow-down's first run after a rotation only counts what is shown (its bookkeeping is not saved) and scrolls
  nothing.

## Weakest part

The Compose side (the marker, the saved keys, the first follow-down run) has no automated test: the build has no
Compose UI test support. The poller side is tested (`eachOpeningHasItsOwnIdAndPagesStayUntilOne`); the rest is checked
on the emulator. A rotation while a page is in the air keeps the request going (the poller outlives the activity); its
landing is anchored by a fresh `Seen` only from the second layout on, which is not measured.
